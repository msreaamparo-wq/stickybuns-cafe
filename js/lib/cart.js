// Cart lives in the browser. It stores only product/variant IDs and quantities;
// displayed prices are a preview — the server recalculates everything at checkout.
const KEY = 'stickybuns-cart-v1';
const listeners = new Set();

function read() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return memory; } }
let memory = [];
function write(items) {
  memory = items;
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage unavailable: keep in memory */ }
  listeners.forEach((fn) => fn(items));
}

export const cart = {
  items: () => read(),
  count: () => read().reduce((n, i) => n + i.quantity, 0),
  subtotal: () => read().reduce((n, i) => n + i.price * i.quantity, 0),
  add(item) {
    const items = read();
    const key = `${item.product_id}|${item.variant_id || ''}|${item.instructions || ''}`;
    const found = items.find((i) => i.key === key);
    if (found) found.quantity = Math.min(50, found.quantity + (item.quantity || 1));
    else items.push({ ...item, key, quantity: Math.min(50, item.quantity || 1) });
    write(items);
  },
  setQty(key, q) {
    let items = read();
    if (q <= 0) items = items.filter((i) => i.key !== key);
    else items.forEach((i) => { if (i.key === key) i.quantity = Math.min(50, q); });
    write(items);
  },
  setPrice(key, price) { const items = read(); items.forEach((i) => { if (i.key === key) i.price = price; }); write(items); },
  remove(key) { write(read().filter((i) => i.key !== key)); },
  clear() { write([]); },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
