-- Stickybuns Cafe — trusted server-side functions (ordering, tracking, status, payments)

create or replace function public.sb_ensure_customer_profile(p_full_name text, p_phone text default null)
returns public.sb_profiles language plpgsql security definer set search_path = public as $$
declare v public.sb_profiles; v_email text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into v from public.sb_profiles where id = auth.uid();
  if found then return v; end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.sb_profiles(id, full_name, email, phone, role)
  values (auth.uid(), left(coalesce(trim(p_full_name),''),120), v_email, nullif(left(trim(coalesce(p_phone,'')),30),''), 'customer')
  returning * into v;
  return v;
end $$;

-- Prices and totals are always computed here. Client-sent prices are ignored.
create or replace function public.sb_place_order(
  p_items jsonb, p_customer_name text, p_customer_phone text, p_order_type text,
  p_table_number text default null, p_payment_method text default 'cash', p_instructions text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  s public.sb_business_settings; it jsonb; p public.sb_products; v public.sb_product_variants;
  v_qty int; v_price numeric; v_sub numeric := 0; v_fee numeric; v_order_id uuid; v_num text;
  v_token text; v_customer uuid; v_name text; v_phone text; v_lines jsonb := '[]'::jsonb; v_recent int;
begin
  select * into s from public.sb_business_settings where id = 1;
  if not found or not s.accepting_orders then raise exception 'The cafe is not accepting online orders right now'; end if;
  v_name := trim(coalesce(p_customer_name,''));
  v_phone := regexp_replace(coalesce(p_customer_phone,''), '[^0-9+]', '', 'g');
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Please enter your name'; end if;
  if v_phone !~ '^\+?[0-9]{7,15}$' then raise exception 'Please enter a valid contact number'; end if;
  if p_order_type is null or not (p_order_type = any(s.enabled_order_types)) then raise exception 'That order type is not available'; end if;
  if p_order_type = 'dine_in' and coalesce(trim(p_table_number),'') = '' then raise exception 'Please enter your table number'; end if;
  if p_payment_method is null or not (p_payment_method = any(s.enabled_payment_methods)) then raise exception 'That payment method is not available'; end if;
  if p_instructions is not null and char_length(p_instructions) > 500 then raise exception 'Instructions are too long'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Your cart is empty'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Too many different items in one order'; end if;

  select count(*) into v_recent from public.sb_orders where customer_phone = v_phone and created_at > now() - interval '15 minutes';
  if v_recent >= 5 then raise exception 'Too many orders from this number. Please wait a few minutes or call the cafe.'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    begin v_qty := (it->>'quantity')::int; exception when others then raise exception 'Invalid quantity'; end;
    if v_qty is null or v_qty < 1 or v_qty > 50 then raise exception 'Quantity must be between 1 and 50'; end if;
    select * into p from public.sb_products where id = (it->>'product_id')::uuid;
    if not found or not p.is_published or not p.price_approved or p.archived_at is not null then
      raise exception 'An item in your cart is no longer on the menu'; end if;
    if not p.is_available then raise exception '% is currently unavailable', p.name; end if;
    v := null;
    if nullif(it->>'variant_id','') is not null then
      select * into v from public.sb_product_variants where id = (it->>'variant_id')::uuid and product_id = p.id and is_active;
      if not found then raise exception 'Selected option for % is not available', p.name; end if;
      v_price := v.price;
    else
      if exists(select 1 from public.sb_product_variants where product_id = p.id and is_active) then
        raise exception 'Please choose an option for %', p.name; end if;
      if p.base_price is null then raise exception '% has no price yet', p.name; end if;
      v_price := p.base_price;
    end if;
    if it->>'instructions' is not null and char_length(it->>'instructions') > 200 then raise exception 'Item note is too long'; end if;
    v_sub := v_sub + v_price * v_qty;
    v_lines := v_lines || jsonb_build_object('product_id', p.id, 'variant_id', v.id, 'name', p.name,
      'variant', v.variant_name, 'price', v_price, 'qty', v_qty, 'note', nullif(trim(it->>'instructions'),''));
  end loop;

  v_fee := coalesce(s.service_fee, 0);
  if exists(select 1 from public.sb_profiles where id = auth.uid() and role = 'customer' and is_active) then
    v_customer := auth.uid();
  end if;
  v_token := encode(gen_random_bytes(18), 'hex');
  loop
    v_num := 'SB-' || to_char(now() at time zone 'Asia/Manila', 'YYMMDD') || '-' ||
             upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 5));
    exit when not exists(select 1 from public.sb_orders where order_number = v_num);
  end loop;

  insert into public.sb_orders(order_number, customer_id, customer_name, customer_phone, guest_tracking_token_hash,
    order_type, table_number, payment_method, subtotal, fees, total, special_instructions)
  values (v_num, v_customer, v_name, v_phone, encode(digest(v_token, 'sha256'), 'hex'),
    p_order_type, case when p_order_type = 'dine_in' then left(trim(p_table_number),10) end,
    p_payment_method, v_sub, v_fee, v_sub + v_fee, nullif(trim(p_instructions),''))
  returning id into v_order_id;

  insert into public.sb_order_items(order_id, product_id, variant_id, product_name_snapshot, variant_name_snapshot,
    unit_price_snapshot, quantity, subtotal, instructions)
  select v_order_id, (l->>'product_id')::uuid, nullif(l->>'variant_id','')::uuid, l->>'name', l->>'variant',
    (l->>'price')::numeric, (l->>'qty')::int, (l->>'price')::numeric * (l->>'qty')::int, l->>'note'
  from jsonb_array_elements(v_lines) l;

  insert into public.sb_order_status_history(order_id, previous_status, new_status, changed_by, reason)
  values (v_order_id, null, 'pending', auth.uid(), 'Order placed');

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_num, 'tracking_token', v_token,
    'subtotal', v_sub, 'fees', v_fee, 'total', v_sub + v_fee);
end $$;

create or replace function public.sb_track_order(p_order_number text, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare o public.sb_orders;
begin
  select * into o from public.sb_orders where order_number = upper(trim(p_order_number));
  if not found then raise exception 'Order not found'; end if;
  if not ((p_token is not null and o.guest_tracking_token_hash = encode(digest(p_token, 'sha256'), 'hex'))
          or (auth.uid() is not null and o.customer_id = auth.uid())
          or public.sb_is_staff_or_owner()) then
    raise exception 'Order not found';
  end if;
  return jsonb_build_object(
    'order_number', o.order_number, 'customer_name', o.customer_name, 'order_type', o.order_type,
    'table_number', o.table_number, 'status', o.status, 'payment_status', o.payment_status,
    'payment_method', o.payment_method, 'subtotal', o.subtotal, 'fees', o.fees, 'total', o.total,
    'special_instructions', o.special_instructions, 'cancel_reason', o.cancel_reason,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', product_name_snapshot, 'variant', variant_name_snapshot,
       'price', unit_price_snapshot, 'quantity', quantity, 'subtotal', subtotal, 'instructions', instructions)), '[]')
       from public.sb_order_items where order_id = o.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('status', new_status, 'at', created_at, 'reason', reason) order by created_at), '[]')
       from public.sb_order_status_history where order_id = o.id));
end $$;

create or replace function public.sb_update_order_status(p_order_id uuid, p_new_status text, p_reason text default null)
returns public.sb_orders language plpgsql security definer set search_path = public as $$
declare o public.sb_orders; v_prev text; ok boolean;
begin
  if not public.sb_is_staff_or_owner() then raise exception 'Not authorized'; end if;
  select * into o from public.sb_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  v_prev := o.status;
  ok := (o.status, p_new_status) in (('pending','confirmed'),('pending','cancelled'),('confirmed','preparing'),
        ('confirmed','cancelled'),('preparing','ready'),('preparing','cancelled'),('ready','completed'),('ready','cancelled'));
  if not ok then raise exception 'Cannot change status from % to %', o.status, p_new_status; end if;
  if p_new_status = 'cancelled' and char_length(trim(coalesce(p_reason,''))) < 3 then
    raise exception 'Please give a reason for cancelling or rejecting'; end if;
  if p_new_status = 'cancelled' and o.payment_status = 'paid' and not public.sb_is_owner() then
    raise exception 'This order is already paid. Ask the owner to cancel and refund it.'; end if;
  if p_new_status = 'completed' and o.payment_status <> 'paid' then
    raise exception 'Record the payment before completing the order'; end if;
  update public.sb_orders set status = p_new_status,
    cancel_reason = case when p_new_status = 'cancelled' then trim(p_reason) else cancel_reason end
  where id = p_order_id returning * into o;
  insert into public.sb_order_status_history(order_id, previous_status, new_status, changed_by, reason)
  values (p_order_id, v_prev, p_new_status, auth.uid(), nullif(trim(coalesce(p_reason,'')),''));
  perform public.sb_audit('status:' || p_new_status, 'sb_orders', p_order_id::text, jsonb_build_object('order_number', o.order_number, 'reason', p_reason));
  return o;
end $$;

create or replace function public.sb_record_payment(p_order_id uuid, p_method text, p_amount_received numeric default null, p_reference text default null)
returns public.sb_payments language plpgsql security definer set search_path = public as $$
declare o public.sb_orders; pay public.sb_payments;
begin
  if not public.sb_can_record_payments() then raise exception 'You are not allowed to record payments'; end if;
  select * into o from public.sb_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status = 'cancelled' then raise exception 'Order is cancelled'; end if;
  if o.payment_status <> 'unpaid' then raise exception 'Order is already %', o.payment_status; end if;
  if p_method not in ('cash','gcash') then raise exception 'Unknown payment method'; end if;
  if p_method = 'cash' then
    if p_amount_received is null or p_amount_received < o.total then raise exception 'Amount received is less than the total'; end if;
  else
    if char_length(trim(coalesce(p_reference,''))) < 4 then raise exception 'Enter the GCash reference number you verified'; end if;
  end if;
  insert into public.sb_payments(order_id, payment_method, amount, amount_received, change_given, payment_status, transaction_reference, received_by)
  values (o.id, p_method, o.total, case when p_method='cash' then p_amount_received end,
          case when p_method='cash' then p_amount_received - o.total end, 'paid', nullif(trim(coalesce(p_reference,'')),''), auth.uid())
  returning * into pay;
  update public.sb_orders set payment_status = 'paid', payment_method = p_method where id = o.id;
  perform public.sb_audit('payment:recorded', 'sb_orders', o.id::text, jsonb_build_object('order_number', o.order_number, 'amount', o.total, 'method', p_method));
  return pay;
end $$;

create or replace function public.sb_refund_order(p_order_id uuid, p_reason text)
returns public.sb_payments language plpgsql security definer set search_path = public as $$
declare o public.sb_orders; pay public.sb_payments;
begin
  if not public.sb_is_owner() then raise exception 'Only the owner can refund'; end if;
  if char_length(trim(coalesce(p_reason,''))) < 3 then raise exception 'Please give a refund reason'; end if;
  select * into o from public.sb_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if o.payment_status <> 'paid' then raise exception 'Only paid orders can be refunded'; end if;
  insert into public.sb_payments(order_id, payment_method, amount, payment_status, note, received_by)
  values (o.id, o.payment_method, o.total, 'refunded', trim(p_reason), auth.uid()) returning * into pay;
  update public.sb_orders set payment_status = 'refunded' where id = o.id;
  perform public.sb_audit('payment:refunded', 'sb_orders', o.id::text, jsonb_build_object('order_number', o.order_number, 'reason', p_reason));
  return pay;
end $$;

create or replace function public.sb_submit_inquiry(p_name text, p_email text, p_phone text, p_subject text, p_message text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_recent int;
begin
  if char_length(trim(coalesce(p_name,''))) < 2 then raise exception 'Please enter your name'; end if;
  if char_length(trim(coalesce(p_message,''))) < 5 then raise exception 'Please write a message'; end if;
  if coalesce(trim(p_email),'') = '' and coalesce(trim(p_phone),'') = '' then raise exception 'Please give an email or phone number'; end if;
  if coalesce(trim(p_email),'') <> '' and p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please enter a valid email'; end if;
  select count(*) into v_recent from public.sb_customer_inquiries where created_at > now() - interval '10 minutes'
    and (lower(email) = lower(nullif(trim(p_email),'')) or phone = nullif(trim(p_phone),''));
  if v_recent >= 3 then raise exception 'You have sent several messages already. Please wait a little.'; end if;
  insert into public.sb_customer_inquiries(name, email, phone, subject, message)
  values (left(trim(p_name),120), nullif(left(trim(p_email),200),''), nullif(left(trim(p_phone),30),''),
          nullif(left(trim(p_subject),150),''), left(trim(p_message),2000)) returning id into v_id;
  return v_id;
end $$;

-- First-owner setup. Not callable from the API; run it in the Supabase SQL editor.
create or replace function public.sb_bootstrap_owner(p_email text, p_full_name text default 'Owner')
returns text language plpgsql security definer set search_path = public as $$
declare v_uid uuid;
begin
  if exists(select 1 from public.sb_profiles where role = 'owner') then
    raise exception 'An owner already exists. Add more owners manually only if you are sure.'; end if;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email));
  if v_uid is null then raise exception 'No auth user with that email. Create the user in Authentication first.'; end if;
  insert into public.sb_profiles(id, full_name, email, role, is_active, can_record_payments, can_edit_menu)
  values (v_uid, p_full_name, lower(trim(p_email)), 'owner', true, true, true)
  on conflict (id) do update set role = 'owner', is_active = true, can_record_payments = true, can_edit_menu = true;
  insert into public.sb_audit_logs(user_id, action, entity_type, entity_id) values (v_uid, 'owner:bootstrap', 'sb_profiles', v_uid::text);
  return 'Owner set for ' || p_email;
end $$;

revoke all on function public.sb_bootstrap_owner(text,text) from public, anon, authenticated;
revoke all on function public.sb_update_order_status(uuid,text,text), public.sb_record_payment(uuid,text,numeric,text),
  public.sb_refund_order(uuid,text), public.sb_ensure_customer_profile(text,text) from public, anon;
grant execute on function public.sb_update_order_status(uuid,text,text), public.sb_record_payment(uuid,text,numeric,text),
  public.sb_refund_order(uuid,text), public.sb_ensure_customer_profile(text,text) to authenticated;
grant execute on function public.sb_place_order(jsonb,text,text,text,text,text,text), public.sb_track_order(text,text),
  public.sb_submit_inquiry(text,text,text,text,text) to anon, authenticated;
revoke all on function public.sb_audit_trigger(), public.sb_profiles_guard() from public, anon, authenticated;
