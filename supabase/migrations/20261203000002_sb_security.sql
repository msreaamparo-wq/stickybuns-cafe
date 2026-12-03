-- Stickybuns Cafe — roles, RLS, audit, storage, realtime

create or replace function public.sb_current_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.sb_profiles where id = auth.uid() and is_active
$$;
create or replace function public.sb_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.sb_current_role() = 'owner', false)
$$;
create or replace function public.sb_is_staff_or_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.sb_current_role() in ('owner','staff'), false)
$$;
create or replace function public.sb_can_edit_menu() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.sb_profiles where id = auth.uid() and is_active
    and (role = 'owner' or (role = 'staff' and can_edit_menu)))
$$;
create or replace function public.sb_can_record_payments() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.sb_profiles where id = auth.uid() and is_active
    and (role = 'owner' or (role = 'staff' and can_record_payments)))
$$;

create or replace function public.sb_audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.sb_audit_logs(user_id, action, entity_type, entity_id, details)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_details)
$$;
revoke all on function public.sb_audit(text,text,text,jsonb) from public, anon, authenticated;

create or replace function public.sb_audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id text; v_details jsonb;
begin
  if tg_op = 'DELETE' then v_id := (to_jsonb(old)->>'id'); v_details := to_jsonb(old);
  elsif tg_op = 'INSERT' then v_id := (to_jsonb(new)->>'id'); v_details := to_jsonb(new);
  else v_id := (to_jsonb(new)->>'id');
    select jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value)) into v_details
    from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
    where n.value is distinct from o.value and n.key not in ('updated_at');
    if v_details is null then return new; end if;
  end if;
  insert into public.sb_audit_logs(user_id, action, entity_type, entity_id, details)
  values (auth.uid(), lower(tg_op), tg_table_name, v_id, v_details);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['sb_profiles','sb_categories','sb_products','sb_product_variants','sb_business_settings','sb_gallery_images'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.sb_audit_trigger()', t, t);
  end loop;
end $$;

-- Profile guard. API users (anon/authenticated) can never create profiles directly,
-- never change their own role/access, and never create owners. Trusted server code passes.
create or replace function public.sb_profiles_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user not in ('anon','authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    raise exception 'Profiles are created by the system';
  end if;
  if (new.role, new.is_active, new.can_record_payments, new.can_edit_menu, new.id, new.email)
     is distinct from (old.role, old.is_active, old.can_record_payments, old.can_edit_menu, old.id, old.email) then
    if not public.sb_is_owner() then raise exception 'Only the owner can change roles or permissions'; end if;
    if old.id = auth.uid() then raise exception 'You cannot change your own role or access'; end if;
    if new.role = 'owner' and old.role <> 'owner' then raise exception 'Owner accounts can only be created by the setup procedure'; end if;
    if old.role = 'owner' then raise exception 'Owner accounts cannot be modified here'; end if;
  end if;
  return new;
end $$;
drop trigger if exists sb_profiles_guard on public.sb_profiles;
create trigger sb_profiles_guard before insert or update on public.sb_profiles
for each row execute function public.sb_profiles_guard();

alter table public.sb_profiles enable row level security;
alter table public.sb_categories enable row level security;
alter table public.sb_products enable row level security;
alter table public.sb_product_variants enable row level security;
alter table public.sb_orders enable row level security;
alter table public.sb_order_items enable row level security;
alter table public.sb_order_status_history enable row level security;
alter table public.sb_payments enable row level security;
alter table public.sb_business_settings enable row level security;
alter table public.sb_gallery_images enable row level security;
alter table public.sb_customer_inquiries enable row level security;
alter table public.sb_audit_logs enable row level security;

create policy sb_profiles_select_self on public.sb_profiles for select to authenticated
  using (id = (select auth.uid()) or public.sb_is_owner());
create policy sb_profiles_update_self on public.sb_profiles for update to authenticated
  using (id = (select auth.uid()) or public.sb_is_owner())
  with check (id = (select auth.uid()) or public.sb_is_owner());

create policy sb_categories_public_read on public.sb_categories for select to anon, authenticated
  using (is_active or public.sb_is_staff_or_owner());
create policy sb_categories_owner_write on public.sb_categories for all to authenticated
  using (public.sb_is_owner()) with check (public.sb_is_owner());

create policy sb_products_public_read on public.sb_products for select to anon, authenticated
  using ((is_published and price_approved and archived_at is null) or public.sb_is_staff_or_owner());
create policy sb_products_owner_insert on public.sb_products for insert to authenticated
  with check (public.sb_is_owner());
create policy sb_products_menu_update on public.sb_products for update to authenticated
  using (public.sb_can_edit_menu()) with check (public.sb_can_edit_menu());
create policy sb_products_owner_delete on public.sb_products for delete to authenticated
  using (public.sb_is_owner());

create policy sb_variants_public_read on public.sb_product_variants for select to anon, authenticated
  using (public.sb_is_staff_or_owner() or (is_active and exists(select 1 from public.sb_products p
    where p.id = product_id and p.is_published and p.price_approved and p.archived_at is null)));
create policy sb_variants_menu_write on public.sb_product_variants for all to authenticated
  using (public.sb_can_edit_menu()) with check (public.sb_can_edit_menu());

-- Orders and payments: read via RLS, written only through security-definer RPCs.
create policy sb_orders_read on public.sb_orders for select to authenticated
  using (public.sb_is_staff_or_owner() or customer_id = (select auth.uid()));
create policy sb_order_items_read on public.sb_order_items for select to authenticated
  using (public.sb_is_staff_or_owner() or exists(select 1 from public.sb_orders o where o.id = order_id and o.customer_id = (select auth.uid())));
create policy sb_history_read on public.sb_order_status_history for select to authenticated
  using (public.sb_is_staff_or_owner() or exists(select 1 from public.sb_orders o where o.id = order_id and o.customer_id = (select auth.uid())));
create policy sb_payments_read on public.sb_payments for select to authenticated
  using (public.sb_is_staff_or_owner());

create policy sb_settings_public_read on public.sb_business_settings for select to anon, authenticated using (true);
create policy sb_settings_owner_update on public.sb_business_settings for update to authenticated
  using (public.sb_is_owner()) with check (public.sb_is_owner());

create policy sb_gallery_public_read on public.sb_gallery_images for select to anon, authenticated
  using (is_published or public.sb_is_owner());
create policy sb_gallery_owner_write on public.sb_gallery_images for all to authenticated
  using (public.sb_is_owner()) with check (public.sb_is_owner());

create policy sb_inquiries_owner_read on public.sb_customer_inquiries for select to authenticated using (public.sb_is_owner());
create policy sb_inquiries_owner_update on public.sb_customer_inquiries for update to authenticated
  using (public.sb_is_owner()) with check (public.sb_is_owner());

create policy sb_audit_owner_read on public.sb_audit_logs for select to authenticated using (public.sb_is_owner());

revoke insert, update, delete on public.sb_orders, public.sb_order_items, public.sb_order_status_history,
  public.sb_payments, public.sb_audit_logs from anon, authenticated;
revoke insert, delete on public.sb_customer_inquiries from anon, authenticated;
revoke all on public.sb_profiles, public.sb_orders, public.sb_order_items, public.sb_order_status_history,
  public.sb_payments, public.sb_customer_inquiries, public.sb_audit_logs from anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stickybuns-media','stickybuns-media', true, 5242880, array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do nothing;
create policy sb_media_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'stickybuns-media' and public.sb_is_owner());
create policy sb_media_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'stickybuns-media' and public.sb_is_owner());
create policy sb_media_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'stickybuns-media' and public.sb_is_owner());

alter publication supabase_realtime add table public.sb_orders;
alter publication supabase_realtime add table public.sb_order_status_history;
