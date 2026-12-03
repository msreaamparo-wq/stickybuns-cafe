# Stickybuns Cafe: website and café management system

**Live:** https://msreaamparo-wq.github.io/stickybuns-cafe/

A full-stack site for Stickybuns Cafe in Guindulman, Bohol. It has four parts:

- **Public website.** It opens with an interactive 3D scene: water fills a garden channel and a reflecting pool, and the café rises as the water passes.
- **Ordering for customers.** Guests or account holders can order, check out and track their order.
- **Owner dashboard.** Sales, menu and prices, staff, transactions, reports, gallery, settings and audit log.
- **Staff dashboard.** Orders arrive in real time, staff move them through each status, record payments, and use a kitchen/bar display.

Supabase is the backend: PostgreSQL, Auth, Storage, Realtime, an Edge Function, and Row Level Security on every table.

> The 3D café is a **conceptual illustration**. The site says so on screen, and it does not claim to show the real premises.

## Stack

| Part | Choice | Why |
|---|---|---|
| Frontend | Plain HTML, CSS and ES modules, with no build step | Runs on any static host. Libraries load from jsDelivr through an import map. |
| 3D | Three.js 0.170 with custom GLSL water shader, GSAP 3.12 and ScrollTrigger | Real-time scene rather than a video. Includes adaptive quality, a WebGL fallback and reduced-motion support. |
| Backend | Supabase project `okkftsurstnouvjvygre` (shared with the coffee and restaurant apps) | All Stickybuns objects use the `sb_` prefix so they cannot collide with the other apps' `products`, `orders` and `profiles` tables. |
| Trusted server logic | Postgres `SECURITY DEFINER` functions and the Edge Function `sb-staff-admin` | Order totals, prices, status changes, payments, refunds and staff accounts are all handled on the server. |

## Project layout

```
index.html                 App shell, import map, header and footer
assets/css/site.css        Public site styles
assets/css/app.css         Dashboard styles
js/config.js               Supabase URL and publishable key (browser-safe)
js/main.js                 Router (hash routes) and global UI
js/lib/                    Supabase client, cart, auth, menu helpers
js/three/experience.js     The 3D water and café scene
js/pages/                  Home, menu, about, gallery, contact/location, checkout, tracking, customer account
js/dash/                   Staff and owner sign-in, staff board, kitchen display, owner dashboard
supabase/migrations/       SQL: schema, security, functions, draft menu seed
supabase/functions/sb-staff-admin/   Owner-only staff account management
docs/                      Setup guide and test checklist
```

## Routes

The site uses hash routes (`/#/menu`) so it runs on any static host without rewrite rules.

- Public: `/` `/menu` `/about` `/gallery` `/contact` `/location` `/checkout` `/order-tracking`
- Customer: `/customer/login` `/customer/register` `/customer/dashboard` `/customer/orders` `/customer/profile`
- Staff: `/staff/login` `/staff/dashboard` `/staff/orders` `/staff/kitchen` `/staff/order-history`
- Owner: `/owner/login` `/owner/dashboard` `/owner/orders` `/owner/menu` `/owner/categories` `/owner/staff` `/owner/customers` `/owner/transactions` `/owner/reports` `/owner/gallery` `/owner/settings` `/owner/audit-logs` `/owner/inquiries`

The database protects every route (RLS and server functions). Hiding a button in the page is never the security.

## Run it locally

You need any static file server, because ES modules do not load from `file://`.

```bash
cd stickybuns-cafe
python3 -m http.server 5173      # or: npx serve .
# open http://localhost:5173
```

Then add `http://localhost:5173` and `https://msreaamparo-wq.github.io/stickybuns-cafe/` under **Supabase → Authentication → URL Configuration → Redirect URLs** so sign-up, invite and password-reset emails return to your site. Do the same with your real domain once it is live.

## Deploy

Upload the folder as-is to Netlify, Vercel, Cloudflare Pages or GitHub Pages. There is no build command, and the publish directory is the project root.

See **[docs/SETUP.md](docs/SETUP.md)** for the full Supabase setup, the first owner account, staff invitations, and password and customer management.
See **[docs/TESTING.md](docs/TESTING.md)** for what was tested and how to test each role.
