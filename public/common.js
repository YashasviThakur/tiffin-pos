// Shared by every screen. h() only ever sets text nodes and attributes, so names typed by customers cannot inject markup.
export const $ = s => document.querySelector(s);

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = true;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter(c => c != null && c !== false).map(c => (c instanceof Node ? c : String(c))));
  if (tag === 'select' && attrs?.value != null) el.value = attrs.value;
  return el;
}

export async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: 'No answer from the server' }));
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status });
  return data;
}

// A screen loads, draws and only then starts its refresh timer. Holding back the answer to a read for a
// screen since left stops a slow one drawing over the new one. Saves always come back.
export function screenReads(send) {
  let visit = 0;
  return {
    leave: () => { visit++; },
    api: async (path, body) => {
      const mine = visit;
      try { return await send(path, body); }
      finally { if (body === undefined && mine !== visit) await new Promise(() => {}); }
    },
  };
}

export const rs = p => `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const paise = v => Math.round(Number(v || 0) * 100);
/** What was paid, from the amount boxes or the "paid in full by" choice. Null when neither says: never assume cash. */
export function paid(values, modes, total) {
  const payments = modes.map(mode => ({ mode, amount: paise(values[mode]) })).filter(p => p.amount > 0);
  if (payments.length || !total) return payments;
  return values.full ? [{ mode: values.full, amount: total }] : null;
}
export const qr = text => h('img', { class: 'qr', alt: 'QR code', src: `/api/qr?text=${encodeURIComponent(text)}` });

export function toast(message, bad = false) {
  const el = h('div', { class: `toast${bad ? ' bad' : ''}`, role: 'status' }, message);
  // inside an open dialog, or the message would sit behind it
  (document.querySelector('dialog[open]:last-of-type') || document.body).append(el);
  setTimeout(() => el.remove(), 3500);
}
/** Runs an action and shows its error instead of losing it. A second tap while it is still working does nothing. */
export const run = fn => {
  let busy = false;
  return async (...args) => {
    if (busy) return args[0]?.preventDefault?.(); // or a repeated form submit would reload the page
    busy = true;
    try { return await fn(...args); } catch (e) { toast(e.message, true); } finally { busy = false; }
  };
};

/** Id for one attempt at sending an order. randomUUID() needs HTTPS, this does not. */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

/** A screen that stopped updating must say so: a quiet kitchen screen looks the same as a dead one. */
export function freshness(working) {
  const bar = document.getElementById('stale');
  if (working) return bar?.remove();
  if (!bar) document.body.append(h('div', { id: 'stale', role: 'alert' }, `Not updating since ${new Date().toTimeString().slice(0, 5)}. Check the Wi-Fi.`));
}

/** Shrinks a chosen picture in the browser, so the menu stays light on every phone. */
async function smallPhoto(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 320 / Math.max(image.width, image.height));
  const canvas = h('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

/** A form in a modal. Resolves to the values, or null if closed. */
export function ask(title, fields, submit = 'Save', ...extra) {
  return new Promise(done => {
    const controls = fields.map(f => {
      const common = { name: f.name, required: f.required };
      const input = f.type === 'select'
        ? h('select', { ...common, value: f.value ?? '' }, f.options.map(o => h('option', { value: o.value }, o.label)))
        : f.type === 'checkbox' ? h('input', { ...common, required: false, type: 'checkbox', checked: !!f.value })
        : f.type === 'photo' ? h('input', { name: f.name, type: 'file', accept: 'image/*', onchange: async e => { if (e.target.files[0]) e.target.dataset.photo = await smallPhoto(e.target.files[0]); } })
        : h('input', { ...common, type: f.type || 'text', value: f.value ?? '', step: f.type === 'number' ? 'any' : null, inputmode: f.type === 'password' ? 'numeric' : null, autocomplete: 'off' });
      return { f, input };
    });
    const dialog = h('dialog', {},
      h('form', { method: 'dialog', onsubmit: e => {
        e.preventDefault();
        finish(Object.fromEntries(controls.map(({ f, input }) => [f.name, f.type === 'checkbox' ? input.checked : f.type === 'photo' ? input.dataset.photo : input.value])));
      } },
        h('h2', {}, title), extra,
        controls.map(({ f, input }) => h('label', { class: f.type === 'checkbox' ? 'check' : '' }, h('span', {}, f.label), input)),
        h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => finish(null) }, 'Close'), submit && h('button', { class: 'primary' }, submit))));
    const finish = v => { dialog.close(); dialog.remove(); done(v); }; // close() hands focus back to where it was
    dialog.addEventListener('cancel', () => finish(null));
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Size, add-ons, quantity and note for one menu item. Resolves to an order line, or null. */
export async function chooseItem(item) {
  const line = (variationId, addonIds, qty, note) => {
    const v = item.variations.find(x => x.id === variationId);
    const addons = item.addons.filter(a => addonIds.includes(a.id));
    return { item_id: item.id, variation_id: v?.id, addon_ids: addonIds, qty, note, tax_rate: item.tax_rate,
      name: item.name + (v ? ` (${v.name})` : '') + addons.map(a => ` + ${a.name}`).join(''),
      price: (v ? v.price : item.price) + addons.reduce((s, a) => s + a.price, 0) };
  };
  if (!item.variations.length && !item.addons.length) return line(null, [], 1, '');
  const values = await ask(item.name, [
    ...(item.variations.length ? [{ name: 'variation', label: 'Size', type: 'select', value: item.variations[0].id, options: item.variations.map(v => ({ value: v.id, label: `${v.name} ${rs(v.price)}` })) }] : []),
    ...item.addons.map(a => ({ name: `a${a.id}`, label: `${a.name} +${rs(a.price)}`, type: 'checkbox' })),
    { name: 'qty', label: 'Quantity', type: 'number', value: 1, required: true },
    { name: 'note', label: 'Note for the kitchen' },
  ], 'Add');
  if (!values) return null;
  return line(Number(values.variation) || null, item.addons.filter(a => values[`a${a.id}`]).map(a => a.id), Math.max(1, Math.trunc(Number(values.qty)) || 1), values.note);
}

export function printNode(node) {
  document.querySelector('#print')?.remove();
  const box = h('div', { id: 'print' }, node);
  document.body.append(box);
  const images = [...box.querySelectorAll('img')].map(i => i.decode().catch(() => {}));
  Promise.all(images).then(() => window.print());
}

export function receipt(bill, shop, link) {
  const row = (a, b, cls = '') => h('tr', { class: cls }, h('td', {}, a), h('td', { class: 'num' }, b));
  return h('div', { class: 'receipt' },
    h('h3', {}, shop.name), h('p', {}, shop.address), h('p', {}, [shop.phone, shop.gstin && `GSTIN ${shop.gstin}`].filter(Boolean).join(' · ')),
    h('p', {}, `Bill ${bill.fy}/${bill.number} · ${bill.created_at.replace('T', ' ')}`),
    h('p', {}, bill.token ? `Token ${bill.token}` : ''),
    bill.cancelled_at && h('p', { class: 'cancelled' }, 'CANCELLED'),
    h('table', {}, bill.lines.map(l => row(`${l.qty} × ${l.name}`, rs(l.qty * l.price)))),
    h('table', { class: 'totals' },
      row('Subtotal', rs(bill.subtotal)),
      bill.discount ? row('Discount', `−${rs(bill.discount)}`) : null,
      bill.taxes.filter(t => t.rate).flatMap(t => [row(`CGST ${t.rate / 2}%`, rs(t.cgst)), row(`SGST ${t.rate / 2}%`, rs(t.sgst))]),
      bill.round_off ? row('Round off', rs(bill.round_off)) : null,
      row('Total', rs(bill.total), 'grand'),
      bill.payments.map(p => p.mode === 'nc' ? row('No charge', 'complimentary') : row(p.mode === 'due' ? 'To be paid later' : `Paid by ${p.mode}`, rs(p.amount)))),
    h('p', {}, shop.bill_footer),
    link && h('div', { class: 'center' }, qr(link), h('p', {}, 'Scan for your e-bill and feedback')));
}
