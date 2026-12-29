// Ordering by the customer: a table QR code (/order?t=&k=) or the self-order kiosk (/kiosk).
import { h, api, rs, toast, run, ask, chooseItem, newId } from './common.js';

const params = new URLSearchParams(location.search);
const kiosk = location.pathname === '/kiosk';
const table = !kiosk && params.get('t') ? { table_id: Number(params.get('t')), key: params.get('k') } : null;
let info, cart = [], sent = {};

function draw() {
  const total = cart.reduce((s, l) => s + l.price * l.qty, 0);
  document.body.replaceChildren(...[
    h('main', { class: 'narrow' },
      h('h1', {}, info.name),
      table && h('div', { class: 'row' }, ['Waiter', 'Water', 'Bill'].map(reason => h('button', { onclick: run(async () => { await api('/api/public/call', { ...table, reason }); toast('Staff have been told'); }) }, reason === 'Waiter' ? 'Call waiter' : `Ask for ${reason.toLowerCase()}`))),
      !table && !kiosk && h('p', {}, 'Takeaway order. To order at a table, scan the QR code on it.'),
      info.menu.categories.map(c => h('section', { class: 'card' }, h('h2', {}, c.name), info.menu.items.filter(i => i.category_id === c.id).map(i => h('div', { class: 'row' },
        i.photo && h('img', { class: 'thumb', src: i.photo, alt: '' }),
        h('div', { class: 'grow' }, h('span', { class: `badge ${i.veg ? 'good' : 'bad'}` }, i.veg ? 'veg' : 'non-veg'), ' ', i.name, i.description && h('div', { class: 'muted' }, i.description)),
        h('b', {}, i.variations.length ? `from ${rs(Math.min(...i.variations.map(v => v.price)))}` : rs(i.price)),
        h('button', { 'aria-label': `Add ${i.name}`, onclick: async () => { const l = await chooseItem(i); if (l) { cart.push(l); draw(); } } }, 'Add')))))),
    cart.length ? h('div', { class: 'cartbar' }, h('div', { class: 'narrow' },
      h('div', { class: 'cartlines' }, cart.map((l, n) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `${l.qty} × ${l.name}`), rs(l.qty * l.price), h('button', { 'aria-label': `Remove ${l.name}`, onclick: () => { cart.splice(n, 1); draw(); } }, '×')))),
      h('button', { class: 'primary', onclick: place }, `Place order · ${rs(total)} + tax`))) : null,
  ].filter(Boolean)); // replaceChildren would print a null as the word "null"
}

const place = run(async () => {
  const who = await ask('Place your order', [
    { name: 'name', label: 'Your name', required: !table },
    { name: 'phone', label: 'Phone (for your e-bill and points)', type: 'tel' },
    { name: 'note', label: 'Anything we should know?' },
  ], 'Order');
  if (!who) return;
  const signature = JSON.stringify(cart);
  if (sent.signature !== signature) sent = { signature, request: newId() }; // a retry after a lost reply reuses the id
  const { token } = await api('/api/public/order', { ...table, ...who, lines: cart, request: sent.request });
  cart = [];
  sent = {};
  draw();
  await ask('Order sent', [], null, h('p', {}, token ? `Your token number is ${token}. Please pay at the counter.` : 'Our staff will confirm it in a moment.'));
});

info = await api('/api/public/info');
draw();
