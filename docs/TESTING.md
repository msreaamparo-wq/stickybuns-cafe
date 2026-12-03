# Testing

## What was tested on 3 Dec 2026, and how

### Database security
Tested by running SQL as `anon`, a customer, a second customer, staff and owner. Every test ran inside a transaction that was rolled back, so no test data was left behind.

| Check | Result |
|---|---|
| Anonymous visitors see only published, price-verified products | Pass (seeded drafts are hidden) |
| Anonymous visitors cannot read orders | Pass |
| A guest order ignores the client's `unit_price` and the server recalculates the total | Pass (₱390 = 2 × ₱130 + ₱130) |
| Guest tracking with the right token works; a wrong token returns "not found" | Pass |
| Ordering an unpublished product is refused | Pass |
| Delivery is refused while disabled | Pass |
| Anonymous users cannot change order status | Pass |
| Customers see only their own orders; a second customer sees none | Pass |
| Customer cannot change own role, cannot edit prices, cannot see payments, cannot insert profiles | Pass |
| Staff see guest orders | Pass |
| Invalid status jumps (confirmed → completed) are refused | Pass |
| An unpaid order cannot be completed; after a cash payment it can | Pass |
| Staff cannot change settings, cannot escalate role or permissions, cannot refund, cannot see the audit log, cannot delete payments, cannot edit prices without permission | Pass |
| Owner can grant a staff permission; staff with that permission can then edit the menu | Pass |
| Nobody, the owner included, can promote someone to owner or change their own role | Pass |
| Owner refund marks the order refunded, and the audit log records each action | Pass |

The first test run found a real bug. The profile guard was skipped inside security-definer context, which would have allowed self-promotion. It was fixed (`sb_fix_profiles_guard`) and the tests were run again.

### Live site in a browser
Tested on https://msreaamparo-wq.github.io/stickybuns-cafe/ in the built-in browser:

- **3D scene.** Rendered at four intro stages (dry channel → water front with foam → pool filling → café revealed) and four scroll viewpoints. Two problems found and fixed: the ground covered the channel, and a palm stood in the camera's path. Skip, scroll unlock and the journey panels work.
- **Pages.** All public routes render with live data from Supabase: menu (empty state while prices are unverified), about, gallery (empty state), contact/location with hours and "open now", checkout (empty cart), tracking (bad code shows a clear message), customer sign-in and registration, staff and owner sign-in, unknown route (404 page).
- **Wrong password.** Shows "Email or password is incorrect."
- **Direct REST calls with the public key.** Reading orders → 401. Inserting an order → 401. Patching a price → 0 rows. Calling `sb_bootstrap_owner` → 401. `sb_place_order` with a product that is not on the menu → refused.

### Not yet tested in the browser
Creating test login accounts in your live Supabase project was blocked by a permission check, so these flows were **not** clicked through in a browser:

- owner and staff dashboards after sign-in, including real-time order arrival, the kitchen display, staff invitations and report exports
- a full guest checkout, which needs at least one published product

The database functions behind these flows passed the role tests above. The screens themselves still need one manual pass. Use the checklist below once the first owner exists.

## Manual checklist

The same person can do all of this with two browsers, or one normal window and one private window.

1. **Owner.** Sign in at `/#/owner/login`. Go to **Menu → Price not verified**, then click **Verify price** on two drinks, with **Also publish** ticked.
2. **Guest.** In a private window, open `/#/menu`. Open one product, choose an option, add it to the cart, change the quantity in the checkout, choose Pickup and Cash, and place the order. You should get an order number and a tracking page.
3. **Staff.** In another window, the new order should appear under **Pending** without a refresh, with a sound and a toast. Then:
   1. Click **Accept**, **Start preparing** and **Mark ready**.
   2. Click **Record payment** and enter cash of ₱500. The change is shown.
   3. Click **Complete**.

   The guest's tracking page updates within about 10 seconds.
4. **Kitchen.** On `/#/staff/kitchen`, confirmed orders show a **Start** button, then **Ready**.
5. **Reject.** Place another order and click **Reject** with a reason. The guest sees the reason.
6. **Owner checks.**
   1. **Overview.** Today's sales should match.
   2. **Transactions.** Export CSV and PDF.
   3. **Reports.** Change the period and grouping.
   4. **Audit log.** Shows each change.
7. **Customer.** Register at `/#/customer/register`, order while signed in, and find the order under **Order history**.
8. **Access.** While signed in as staff, open `/#/owner/settings`. You should see "No access". While signed in as a customer, open `/#/staff/orders`. You should be sent to staff sign-in or see no access.
9. **Fallback.** Turn on reduced motion in the OS. The intro is skipped, and scrolling still moves the camera. In a browser without WebGL, a static hero shows instead.
