-- Stickybuns Cafe — core schema
-- All objects are prefixed with sb_ because this Supabase project is shared with other apps.

create table if not exists public.sb_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  email text,
  phone text check (phone is null or char_length(phone) <= 30),
  role text not null default 'customer' check (role in ('owner','staff','customer')),
  is_active boolean not null default true,
  can_record_payments boolean not null default true,
  can_edit_menu boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sb_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  display_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.sb_products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.sb_categories(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 120),
  description text check (description is null or char_length(description) <= 1000),
  image_url text,
  base_price numeric(10,2) check (base_price is null or base_price >= 0),
  is_available boolean not null default true,
  is_published boolean not null default false,
  is_featured boolean not null default false,
  price_approved boolean not null default false,
  price_status text not null default 'unverified' check (price_status in ('unverified','approved','needs_review')),
  verification_note text,
  display_order int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category_id, name)
);
create index if not exists sb_products_category_idx on public.sb_products(category_id);

create table if not exists public.sb_product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.sb_products(id) on delete cascade,
  variant_name text not null check (char_length(variant_name) between 1 and 60),
  price numeric(10,2) not null check (price >= 0),
  display_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sb_variants_product_idx on public.sb_product_variants(product_id);

create table if not exists public.sb_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid references auth.users(id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_phone text not null check (char_length(customer_phone) between 7 and 30),
  guest_tracking_token_hash text,
  order_type text not null check (order_type in ('pickup','dine_in','delivery')),
  table_number text check (table_number is null or char_length(table_number) <= 10),
  status text not null default 'pending' check (status in ('pending','confirmed','preparing','ready','completed','cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded')),
  payment_method text not null check (payment_method in ('cash','gcash')),
  subtotal numeric(10,2) not null check (subtotal >= 0),
  fees numeric(10,2) not null default 0 check (fees >= 0),
  total numeric(10,2) not null check (total >= 0),
  special_instructions text check (special_instructions is null or char_length(special_instructions) <= 500),
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sb_orders_created_idx on public.sb_orders(created_at desc);
create index if not exists sb_orders_status_idx on public.sb_orders(status);
create index if not exists sb_orders_customer_idx on public.sb_orders(customer_id);
create index if not exists sb_orders_phone_idx on public.sb_orders(customer_phone, created_at);

create table if not exists public.sb_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sb_orders(id) on delete restrict,
  product_id uuid references public.sb_products(id) on delete set null,
  variant_id uuid references public.sb_product_variants(id) on delete set null,
  product_name_snapshot text not null,
  variant_name_snapshot text,
  unit_price_snapshot numeric(10,2) not null check (unit_price_snapshot >= 0),
  quantity int not null check (quantity between 1 and 50),
  subtotal numeric(10,2) not null check (subtotal >= 0),
  instructions text check (instructions is null or char_length(instructions) <= 200)
);
create index if not exists sb_order_items_order_idx on public.sb_order_items(order_id);

create table if not exists public.sb_order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sb_orders(id) on delete restrict,
  previous_status text,
  new_status text not null,
  changed_by uuid references auth.users(id) on delete set null,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists sb_history_order_idx on public.sb_order_status_history(order_id);

create table if not exists public.sb_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sb_orders(id) on delete restrict,
  payment_method text not null check (payment_method in ('cash','gcash')),
  amount numeric(10,2) not null check (amount >= 0),
  amount_received numeric(10,2),
  change_given numeric(10,2),
  payment_status text not null check (payment_status in ('paid','refunded','pending_verification')),
  transaction_reference text check (transaction_reference is null or char_length(transaction_reference) <= 100),
  note text,
  received_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists sb_payments_order_idx on public.sb_payments(order_id);
create index if not exists sb_payments_created_idx on public.sb_payments(created_at desc);

create table if not exists public.sb_business_settings (
  id int primary key default 1 check (id = 1),
  business_name text not null,
  address text,
  phone text,
  instagram_url text,
  maps_url text,
  opening_hours jsonb not null default '[]'::jsonb,
  accepting_orders boolean not null default true,
  enabled_order_types text[] not null default array['pickup','dine_in'],
  enabled_payment_methods text[] not null default array['cash'],
  gcash_account_name text,
  gcash_number text,
  service_fee numeric(10,2) not null default 0 check (service_fee >= 0),
  tagline text,
  intro_text text,
  about_text text,
  philosophy_text text,
  background_text text,
  updated_at timestamptz not null default now()
);

create table if not exists public.sb_gallery_images (
  id uuid primary key default gen_random_uuid(),
  image_url text not null,
  storage_path text,
  caption text check (caption is null or char_length(caption) <= 200),
  category text,
  is_actual_photo boolean not null default true,
  display_order int not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.sb_customer_inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  email text check (email is null or char_length(email) <= 200),
  phone text check (phone is null or char_length(phone) <= 30),
  subject text check (subject is null or char_length(subject) <= 150),
  message text not null check (char_length(message) between 1 and 2000),
  status text not null default 'new' check (status in ('new','read','resolved')),
  created_at timestamptz not null default now()
);

create table if not exists public.sb_audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists sb_audit_created_idx on public.sb_audit_logs(created_at desc);

-- updated_at helper
create or replace function public.sb_touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['sb_profiles','sb_products','sb_product_variants','sb_orders','sb_business_settings'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.sb_touch_updated_at()', t, t);
  end loop;
end $$;
