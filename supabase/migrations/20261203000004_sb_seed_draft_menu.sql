-- Stickybuns Cafe — business info and DRAFT menu.
-- Prices were transcribed from a publicly uploaded menu photo and may be outdated.
-- Nothing here is published: the owner must approve each product in the Owner Dashboard.
-- Variant names are neutral ("Option 1/2/3") because cup sizes were not confirmed.

insert into public.sb_business_settings(id, business_name, address, phone, instagram_url, maps_url, opening_hours,
  accepting_orders, enabled_order_types, enabled_payment_methods, tagline, intro_text, about_text, philosophy_text, background_text)
values (1, 'Stickybuns Cafe Guindulman', '84 San Antonio, Canhaway, Guindulman, Bohol 6310, Philippines', '+63 920 487 1079',
 'https://www.instagram.com/stickybuns_cafe/',
 'https://www.google.com/maps/search/?api=1&query=Stickybuns+Cafe+Guindulman+Bohol',
 '[{"day":"Monday","closed":true},{"day":"Tuesday","open":"08:00","close":"18:00"},{"day":"Wednesday","open":"08:00","close":"18:00"},{"day":"Thursday","open":"08:00","close":"18:00"},{"day":"Friday","open":"08:00","close":"18:00"},{"day":"Saturday","open":"08:00","close":"18:00"},{"day":"Sunday","open":"08:00","close":"18:00"}]'::jsonb,
 true, array['pickup','dine_in'], array['cash'],
 'Coffee, pastries and slow afternoons in Guindulman.',
 'A neighbourhood coffee shop and bakery in Guindulman, Bohol, serving espresso drinks, frappes, barista specials and baked goods.',
 'Stickybuns Cafe serves coffee, pastries, baked goods, desserts and refreshments in Guindulman, Bohol.',
 'Good coffee, freshly baked treats, and a calm place to stay a while.',
 'Sticky Buns began as a cake shop and later grew into Stickybuns Cafe.')
on conflict (id) do nothing;

insert into public.sb_categories(name, display_order) values
 ('Espresso – Black Coffee',1),('Espresso – White Coffee',2),('Something Special',3),
 ('Coffee Frappe',4),('Barista Drinks',5),('Pastries and Food',6)
on conflict (name) do nothing;

with src(cat, name, prices, ord, note) as (values
 ('Espresso – Black Coffee','Espresso','{120,140}',1,null),
 ('Espresso – Black Coffee','Americano','{120,160}',2,'Menu photo lists a range ₱120–₱160; confirm the actual options.'),
 ('Espresso – White Coffee','Classic Latte','{130,150,170}',1,null),
 ('Espresso – White Coffee','Flat White','{130,150}',2,null),
 ('Espresso – White Coffee','Cappuccino','{130}',3,null),
 ('Espresso – White Coffee','Spanish Latte','{130,150}',4,null),
 ('Espresso – White Coffee','Caramel Latte','{140,160}',5,null),
 ('Espresso – White Coffee','Mocha Latte','{140,160}',6,null),
 ('Espresso – White Coffee','Vanilla Latte','{140,160}',7,null),
 ('Espresso – White Coffee','Salted Caramel','{140,160}',8,null),
 ('Espresso – White Coffee','Oat Milk Latte','{180,200}',9,null),
 ('Something Special','Honey Americano','{160}',1,null),
 ('Something Special','Tropical Island','{180}',2,null),
 ('Something Special','Yellow Citrus','{180}',3,null),
 ('Something Special','Tonic Coffee','{170,210}',4,null),
 ('Something Special','Espresso Martini','{170}',5,null),
 ('Something Special','Edelflowericano','{180}',6,'Check spelling and availability with the owner.'),
 ('Coffee Frappe','Mocha Frappe','{190}',1,null),
 ('Coffee Frappe','Vanilla Frappe','{190}',2,null),
 ('Coffee Frappe','Caramel Frappe','{190}',3,null),
 ('Coffee Frappe','Salted Caramel Frappe','{190}',4,null),
 ('Barista Drinks','White Mocha','{190}',1,null),
 ('Barista Drinks','Americano Breve','{190}',2,null),
 ('Barista Drinks','Sea Salt Cream','{150,190}',3,null),
 ('Barista Drinks','Caramel Macchiato','{150,190}',4,null),
 ('Barista Drinks','Brown Sugar Latte','{150}',5,null),
 ('Barista Drinks','Rose Latte','{150,190}',6,null),
 ('Barista Drinks','Butterscotch Latte','{190}',7,null),
 ('Barista Drinks','Ube Latte','{150,190}',8,null),
 ('Barista Drinks','White Citrus','{150}',9,null),
 ('Barista Drinks','Dirty Matcha','{150,190}',10,null),
 ('Barista Drinks','Brown Sugar Shaken Espresso','{200}',11,null),
 ('Barista Drinks','Caramel Ginger Mocha','{210}',12,null),
 ('Barista Drinks','Chocostachio Latte','{250}',13,null),
 ('Pastries and Food','Croissants',null,1,'Mentioned in public listings; no price found.'),
 ('Pastries and Food','Banana Loaf',null,2,'Mentioned in public listings; no price found.'),
 ('Pastries and Food','Sandwiches',null,3,'Mentioned in public listings; no price found.'),
 ('Pastries and Food','Pastries',null,4,'Mentioned in public listings; no price found.'),
 ('Pastries and Food','Chocolate Custard',null,5,'Mentioned in reviews; no price found.')
), ins as (
  insert into public.sb_products(category_id, name, base_price, display_order, is_published, price_approved, price_status, verification_note)
  select c.id, s.name, case when array_length(s.prices::int[],1) = 1 then (s.prices::int[])[1] end, s.ord, false, false, 'unverified',
    coalesce(s.note, 'Price transcribed from a public menu photo; may be outdated.')
  from src s join public.sb_categories c on c.name = s.cat
  on conflict (category_id, name) do nothing
  returning id, name
)
insert into public.sb_product_variants(product_id, variant_name, price, display_order)
select ins.id, 'Option ' || g.i, (s.prices::int[])[g.i], g.i
from ins join src s on s.name = ins.name
cross join lateral generate_subscripts(s.prices::int[], 1) g(i)
where array_length(s.prices::int[],1) > 1;
