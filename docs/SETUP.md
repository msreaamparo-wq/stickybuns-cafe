# Setup guide

## 1. Database (already applied)

The four migrations in `supabase/migrations/` are **already applied** to the existing Supabase project `okkftsurstnouvjvygre`. Nothing else in that project was changed.

To set up a **fresh** project instead:

1. Create the project. Copy its URL and publishable key into `js/config.js`.
2. Run the migrations in this order:
   - with the Supabase CLI: `supabase link --project-ref <ref>`, then `supabase db push`
   - or paste each file into the SQL editor:
     1. `..._sb_schema.sql`: tables, constraints, indexes, `updated_at` triggers
     2. `..._sb_security.sql`: role helpers, RLS policies, audit triggers, profile guard, storage bucket `stickybuns-media`, realtime publication
     3. `..._sb_functions.sql`: `sb_place_order`, `sb_track_order`, `sb_update_order_status`, `sb_record_payment`, `sb_refund_order`, `sb_submit_inquiry`, `sb_ensure_customer_profile`, `sb_bootstrap_owner`
     4. `..._sb_seed_draft_menu.sql`: business info and the **draft** menu
3. Deploy the Edge Function with `supabase functions deploy sb-staff-admin --no-verify-jwt`. The function checks the caller's JWT and owner role itself. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

## 2. Create the first owner

There is no public owner sign-up, and no page lets anyone choose the owner role.

1. Go to **Supabase dashboard → Authentication → Users → Add user → Create new user**. Enter the owner's email and a strong password, and tick **Auto Confirm User**.
2. Go to **SQL Editor** and run:
   ```sql
   select public.sb_bootstrap_owner('owner@example.com', 'Owner name');
   ```
   This only runs from the SQL editor. The function is revoked from the public API. It refuses to run if an owner already exists.
3. Sign in at `/#/owner/login`.

## 3. Verify the menu and go live

All 39 products are seeded as drafts. The prices were transcribed from a public menu photo and are **not** shown to customers.

1. Go to **Owner → Menu → Price not verified**.
2. Check each price with the café, then press **Verify price**. Tick **Also publish it** to put the product on the menu.
3. Price options are named "Option 1", "Option 2" and so on, because cup sizes were never confirmed. Click **Edit** to rename them the way the café does (for example "Hot / Iced" or "12 oz / 16 oz"). If an item has only one price, remove its options.
4. The food items (Croissants, Banana Loaf, Sandwiches, Pastries, Chocolate Custard) have no prices. Add a price first, then verify it.
5. Check that **Edelflowericano** is spelled correctly and still sold.

## 4. Invite staff

Go to **Owner → Staff → Add staff member** and choose one of two ways:

- **Leave the password empty.** Supabase emails an invitation. The staff member opens the link, sets a password, and lands on the staff dashboard.
- **Set a temporary password** of at least 10 characters. Give it to them in person and ask them to change it later with **Forgot password** on the sign-in page.

Per staff member you can choose **Can record payments** (on by default) and **Can edit menu and prices** (off by default).

On the same page you can:
- **Deactivate or reactivate** a staff member. Deactivating blocks sign-in at the Auth level and removes access in the database.
- **Remove access**: they become a disabled customer account, and their history stays.
- **Send password reset**: emails a reset link.

Staff can never make themselves an owner. Owners cannot be demoted or created from the app. A database trigger enforces both rules.

## 5. Customer accounts

Customers can order as guests or register (optional). Under **Owner → Customers** you can see registered and guest customers, and disable or enable accounts. To delete an account completely, use **Supabase → Authentication → Users**. Their orders stay; the customer link is set to null.

## 6. Email settings (recommended)

Supabase's built-in email sender has a low hourly limit. For real invitations and password resets, add SMTP under **Authentication → Emails → SMTP Settings**. Also enable **Leaked password protection** under **Authentication → Providers → Email**; the security advisor currently flags it as off.

## 7. Payments

- **Cash** is on. Staff record the amount received, the change is calculated, and the staff member and time are saved.
- **GCash** is off and wired up as follows. Turn it on in **Settings** only after you enter the café's own **verified** GCash name and number. Customers see these details at checkout. A GCash order stays **unpaid** until a staff member checks the transfer in the GCash app and records the reference number. Uploading a screenshot never marks anything paid.
- No payment gateway is connected. Adding one needs the café's merchant credentials.

## 8. Things only the café can confirm

- Current prices, size or option names, and which items are sold today
- Prices for the food and pastry items
- The spelling of "Edelflowericano"
- Real photos for the gallery and products (the gallery is empty until the owner uploads some)
- A GCash account, if they want to take GCash
- Whether to offer delivery (it stays off until enabled in Settings)
- A more exact Google Maps pin (the current link searches the business name)
