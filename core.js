// Business rules: orders, kitchen tickets, bills, stock, loyalty. Every write that must be all-or-nothing runs in tx().
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { calcBill, financialYear } from './money.js';
import { putOnAccount, cancelDue } from './books.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (message, status = 400) => { throw new HttpError(status, message); };

const pad = n => String(n).padStart(2, '0');
/** Restaurant-local time, so "today" in reports matches the clock on the wall. */
export const now = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export const today = () => now().slice(0, 10);
/** Live screens look back by hours, not by date: a table seated before midnight is still eating after it. */
export const since = hours => now(new Date(Date.now() - hours * 36e5));

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const audit = (db, user, action, detail) =>
  db.prepare('INSERT INTO audit (created_at, user, action, detail) VALUES (?,?,?,?)').run(now(), user, action, JSON.stringify(detail));

export const setting = (db, key, fallback = '') => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? fallback;

export function hashPin(pin) {
  if (!/^\d{4,8}$/.test(String(pin))) bad('PIN must be 4 to 8 digits');
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(String(pin), salt, 32).toString('hex')}`;
}
export function checkPin(pin, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(String(pin), Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}

export const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
export function int(v, name, min = 0, max = 1e9) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) bad(`${name} is invalid`);
  return n;
}

export function menu(db) {
  const variations = db.prepare('SELECT * FROM variations WHERE active=1').all();
  const addons = db.prepare('SELECT * FROM addons WHERE active=1').all();
  return {
    categories: db.prepare('SELECT * FROM categories WHERE active=1 ORDER BY sort, name').all(),
    items: db.prepare('SELECT * FROM items WHERE active=1 AND category_id IN (SELECT id FROM categories WHERE active=1) ORDER BY name').all().map(i => ({
      ...i, variations: variations.filter(v => v.item_id === i.id), addons: addons.filter(a => a.item_id === i.id),
    })),
  };
}

/** Lines are priced from the menu here. A price sent by a client is never read. */
function addLines(db, orderId, lines) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 100) bad('An order needs 1 to 100 lines');
  const insert = db.prepare('INSERT INTO order_lines (order_id,item_id,name,qty,price,tax_rate,note) VALUES (?,?,?,?,?,?,?)');
  for (const l of lines) {
    const item = db.prepare('SELECT * FROM items WHERE id=? AND active=1 AND category_id IN (SELECT id FROM categories WHERE active=1)').get(int(l.item_id, 'Item')) || bad('Item is not on the menu');
    let { name, price } = item;
    const variations = db.prepare('SELECT * FROM variations WHERE item_id=? AND active=1').all(item.id);
    if (l.variation_id) {
      const v = variations.find(x => x.id === Number(l.variation_id)) || bad('Unknown variation');
      name += ` (${v.name})`; price = v.price;
    } else if (variations.length) bad(`Choose a size for ${item.name}`);
    const addons = db.prepare('SELECT * FROM addons WHERE item_id=? AND active=1').all(item.id);
    for (const id of new Set(l.addon_ids || [])) {
      const a = addons.find(x => x.id === Number(id)) || bad('Unknown add-on');
      name += ` + ${a.name}`; price += a.price;
    }
    insert.run(orderId, item.id, name, int(l.qty, 'Quantity', 1, 999), price, item.tax_rate, text(l.note, 120));
  }
}

/** "+91 98765-43210", "098765 43210" and "9876543210" are one customer. */
export const phoneOf = v => text(v, 30).replace(/[^\d+]/g, '').replace(/^(?:\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '');

export function findCustomer(db, phone, name, address = '', create = true) {
  phone = phoneOf(phone);
  if (!phone) return null;
  if (!/^\+?\d{8,15}$/.test(phone)) bad('Phone number is invalid');
  const row = db.prepare('SELECT id FROM customers WHERE phone=?').get(phone);
  if (row) return row.id;
  if (!create) return null;
  return Number(db.prepare('INSERT INTO customers (name,phone,address) VALUES (?,?,?)').run(text(name, 80) || 'Guest', phone, text(address)).lastInsertRowid);
}

/** A screen that lost the reply sends the same request id again; it must not be saved twice. */
export function once(db, request, fn) {
  const key = text(request, 60);
  const seen = key && db.prepare('SELECT order_id FROM requests WHERE id=?').get(key);
  if (seen) return seen.order_id;
  const id = fn();
  if (key) db.prepare('INSERT INTO requests (id,order_id) VALUES (?,?)').run(key, id);
  return id;
}

/** A second request for a table joins the first; what the guest asked for and who they are come along. */
const join = (db, id, note, customer, phone = '', name = '') => db.prepare(`UPDATE orders SET customer_id=COALESCE(customer_id,?),
  guest_phone=CASE WHEN guest_phone='' THEN ? ELSE guest_phone END, guest_name=CASE WHEN guest_phone='' THEN ? ELSE guest_name END,
  note=substr(note || CASE WHEN note<>'' AND ?<>'' THEN ' · ' ELSE '' END || ?, 1, 600) WHERE id=?`).run(customer, phone, name, note, note, id);

// numbering restarts at 4 a.m., after the last table of the night, not at midnight
const BUSINESS_DAY = column => `date(${column},'-4 hours')=date(?,'-4 hours')`;

export function createOrder(db, o, { source, status, userId = null }) {
  return tx(db, () => once(db, o.request, () => {
    const type = ['dine', 'takeaway', 'delivery'].includes(o.type) ? o.type : bad('Order type is invalid');
    let tableId = null, running = null;
    if (type === 'dine') {
      tableId = db.prepare('SELECT id FROM tables WHERE id=? AND active=1').get(int(o.table_id, 'Table'))?.id || bad('Unknown table');
      // One running order per table: a second round joins it.
      running = db.prepare('SELECT id FROM orders WHERE table_id=? AND status=?').get(tableId, status);
    }
    if (type === 'delivery' && (!text(o.phone) || !text(o.address))) bad('Delivery needs a phone number and an address');
    // an order nobody has accepted yet must not add to the customer list
    const waiting = status === 'pending';
    const customer = findCustomer(db, o.phone, o.name, o.address, !waiting);
    const phone = waiting ? phoneOf(o.phone) : '', name = waiting || !customer ? text(o.name, 80) : '';
    if (running) {
      if (o.guests) db.prepare('UPDATE orders SET guests=? WHERE id=?').run(int(o.guests, 'Guests', 0, 200), running.id);
      join(db, running.id, text(o.note), customer, phone, name);
      addLines(db, running.id, o.lines);
      return running.id;
    }
    const token = type === 'dine' ? null : db.prepare(`SELECT COALESCE(MAX(token),0)+1 n FROM orders WHERE ${BUSINESS_DAY('created_at')}`).get(now()).n;
    const id = Number(db.prepare('INSERT INTO orders (type,source,status,table_id,customer_id,token,note,address,user_id,created_at,guests,guest_name,guest_phone) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(type, source, status, tableId, customer, token, text(o.note), text(o.address), userId, now(), int(o.guests || 0, 'Guests', 0, 200), name, phone).lastInsertRowid);
    if (!waiting && text(o.server)) db.prepare('INSERT INTO table_service(order_id,server) VALUES (?,?)').run(id, text(o.server,45));
    addLines(db, id, o.lines);
    return id;
  }));
}

export function getOrder(db, id) {
  const order = db.prepare(`SELECT o.*, (SELECT server FROM table_service WHERE order_id=o.id) server, t.name table_name, COALESCE(c.name, NULLIF(o.guest_name,'')) customer_name, COALESCE(c.phone, NULLIF(o.guest_phone,'')) customer_phone FROM orders o
    LEFT JOIN tables t ON t.id=o.table_id LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=?`).get(int(id, 'Order')) || bad('No such order', 404);
  order.lines = db.prepare('SELECT * FROM order_lines WHERE order_id=? AND cancelled=0 ORDER BY id').all(order.id);
  return order;
}

const openOrder = (db, id) => {
  const order = getOrder(db, id);
  if (order.status !== 'open') bad(`This order is ${order.status}`, 409);
  return order;
};

export function appendLines(db, id, lines, request) {
  return tx(db, () => getOrder(db, once(db, request, () => { openOrder(db, id); addLines(db, Number(id), lines); return Number(id); })));
}

/** Delivery, packing or service charge: billed and taxed like a dish, but the kitchen never sees it (ticket 0). */
export function addCharge(db, id, c) {
  return tx(db, () => {
    openOrder(db, id);
    const rate = Number(c.tax_rate ?? 5);
    if (!(rate >= 0 && rate <= 40)) bad('GST rate is invalid');
    db.prepare("INSERT INTO order_lines (order_id,name,qty,price,tax_rate,kot,kitchen) VALUES (?,?,1,?,?,0,'served')")
      .run(Number(id), text(c.label, 60) || 'Charge', int(c.amount, 'Amount', 1, 1e7), rate);
    return getOrder(db, id);
  });
}

export function setDelivery(db, id, d) {
  const order = getOrder(db, id);
  if (order.type !== 'delivery' || !['open', 'billed'].includes(order.status)) bad('This is not a delivery in progress', 409);
  if (!['assigned', 'out', 'delivered'].includes(d.status)) bad('Unknown status');
  db.prepare('UPDATE orders SET rider=?, delivery=? WHERE id=?').run(text(d.rider, 60) || order.rider, d.status, order.id);
}

/** Sends the not-yet-sent lines to the kitchen as one ticket. Runs inside the caller's transaction. */
function ticket(db, orderId) {
  const lines = db.prepare('SELECT * FROM order_lines WHERE order_id=? AND kot IS NULL AND cancelled=0').all(orderId);
  if (!lines.length) return { kot: null, lines };
  const kot = db.prepare(`SELECT COALESCE(MAX(kot),0)+1 n FROM order_lines WHERE ${BUSINESS_DAY('sent_at')}`).get(now()).n;
  db.prepare('UPDATE order_lines SET kot=?, sent_at=? WHERE order_id=? AND kot IS NULL AND cancelled=0').run(kot, now(), orderId);
  return { kot, lines };
}
export const sendKot = (db, id) => tx(db, () => { openOrder(db, id); return ticket(db, Number(id)); });

export function cancelLine(db, orderId, lineId, reason, user) {
  return tx(db, () => {
    const line = openOrder(db, orderId).lines.find(l => l.id === Number(lineId)) || bad('No such line', 404);
    if (line.kot != null) {
      if (!['owner', 'cashier'].includes(user.role)) bad('Only a cashier or the owner can cancel after the kitchen has the ticket', 403);
      if (!text(reason)) bad('Give a reason');
    }
    db.prepare('UPDATE order_lines SET cancelled=1 WHERE id=?').run(line.id);
    audit(db, user.name, 'line_cancel', { order: Number(orderId), line: line.name, qty: line.qty, kot: line.kot, reason: text(reason) });
    return getOrder(db, orderId);
  });
}

export function voidOrder(db, id, reason, user) {
  return tx(db, () => {
    const order = getOrder(db, id);
    if (!['open', 'pending'].includes(order.status)) bad(`This order is ${order.status}`, 409);
    if (order.lines.some(l => l.kot) && (!['owner', 'cashier'].includes(user.role) || !text(reason))) bad('The kitchen has this order: a cashier or owner must give a reason', 403);
    db.prepare("UPDATE orders SET status='void' WHERE id=?").run(order.id);
    audit(db, user.name, 'order_void', { order: order.id, lines: order.lines.map(l => `${l.qty} x ${l.name}`), reason: text(reason) });
  });
}

/** `seen` is how many lines the person accepting had on screen. */
export function acceptOrder(db, id, seen) {
  return tx(db, () => {
    const order = getOrder(db, id);
    if (order.status !== 'pending') bad(`This order is ${order.status}`, 409);
    if (seen != null && Number(seen) !== order.lines.length) bad('This order changed. Check it again, then accept.', 409);
    const customer = order.customer_id || findCustomer(db, order.guest_phone, order.guest_name, order.address);
    const running = order.table_id && db.prepare("SELECT id FROM orders WHERE table_id=? AND status='open'").get(order.table_id);
    if (running) {
      db.prepare('UPDATE order_lines SET order_id=? WHERE order_id=?').run(running.id, order.id);
      join(db, running.id, order.note, customer);
      db.prepare("UPDATE orders SET status='void' WHERE id=?").run(order.id);
    } else db.prepare("UPDATE orders SET status='open', customer_id=? WHERE id=?").run(customer, order.id);
    const target = running?.id ?? order.id;
    const kot = ticket(db, target);
    return { ...getOrder(db, target), kot };
  });
}

export const balance = (db, customerId, kind) =>
  db.prepare('SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE customer_id=? AND kind=?').get(customerId, kind).n;

const addLedger = (db, customerId, kind, amount, ref, user) =>
  db.prepare('INSERT INTO ledger (customer_id,kind,amount,ref,user,created_at) VALUES (?,?,?,?,?,?)').run(customerId, kind, amount, ref, user, now());

const paidBy = mode => (['cash', 'card', 'upi'].includes(mode) ? mode : bad('Unknown payment mode'));

export function topUp(db, customerId, amount, user, mode = 'cash', request) {
  return tx(db, () => {
    db.prepare('SELECT 1 FROM customers WHERE id=?').get(int(customerId, 'Customer')) || bad('No such customer', 404);
    once(db, request, () => {
      addLedger(db, Number(customerId), 'wallet', int(amount, 'Amount', 100, 1e7), `topup:${paidBy(mode)}`, user.name);
      audit(db, user.name, 'wallet_topup', { customer: Number(customerId), amount: Number(amount), mode });
      return 0;
    });
    return balance(db, Number(customerId), 'wallet');
  });
}

export const PAY_MODES = ['cash', 'card', 'upi', 'wallet', 'points', 'due'];

const billFor = (lines, discount) => { try { return calcBill(lines, discount); } catch (e) { return bad(e.message); } };

export function preview(db, id, discount = 0) {
  const order = getOrder(db, id);
  return { order, ...billFor(order.lines, discount) };
}

/** `approvedBy` is the owner who allowed a bill that takes no money: the signed-in owner, or one whose PIN was entered. */
export function createBill(db, orderId, body, user, approvedBy = user.role === 'owner' ? user.name : null) {
  return tx(db, () => {
    const order = openOrder(db, orderId);
    if (!order.lines.length) bad('Nothing to bill');
    const free = body.nc === true;
    if (free && !text(body.reason)) bad('Say why there is no charge');
    const sum = billFor(order.lines, free ? order.lines.reduce((s, l) => s + l.price * l.qty, 0) : int(body.discount ?? 0, 'Discount'));
    // one way to give a bill free, so there is always a reason and an approver on record
    if (!free && sum.discount && !sum.total) bad('Use No charge for a free bill');
    if (free && !approvedBy) bad('A bill with no charge needs the owner', 403);
    const payments = free ? [{ mode: 'nc', amount: 0 }] : (body.payments || []).map(p => ({
      mode: PAY_MODES.includes(p.mode) ? p.mode : bad('Unknown payment mode'),
      amount: int(p.amount, 'Payment', 1, 1e9),
    }));
    if (payments.reduce((s, p) => s + p.amount, 0) !== sum.total) bad('Payments must add up to the bill total');
    const customerId = findCustomer(db, body.phone, body.name) || order.customer_id; // a number entered now corrects the earlier one
    const customer = customerId ? db.prepare('SELECT name, phone FROM customers WHERE id=?').get(customerId) : null;

    const uid = randomUUID();
    const pointValue = Number(setting(db, 'point_value', '100'));
    let earning = sum.total;
    for (const mode of ['wallet', 'points']) {
      const amount = payments.filter(p => p.mode === mode).reduce((s, p) => s + p.amount, 0);
      if (!amount) continue;
      if (!customerId) bad(`Add the customer's phone number to pay by ${mode}`);
      if (mode === 'points' && amount % pointValue) bad('Points pay in whole points only');
      const units = mode === 'points' ? amount / pointValue : amount;
      if (balance(db, customerId, mode) < units) bad(`Not enough ${mode}`);
      addLedger(db, customerId, mode, -units, uid, user.name);
      audit(db, user.name, 'wallet_spend', { customer: customerId, mode, amount, uid });
      earning -= amount;
    }
    const onAccount = payments.filter(p => p.mode === 'due').reduce((s, p) => s + p.amount, 0);
    if (onAccount && !customerId) bad("Add the customer's phone number to put this on account");
    earning -= onAccount; // no points for money not yet paid
    const earned = customerId ? Math.floor((earning * Number(setting(db, 'loyalty_percent', '0'))) / 100 / pointValue) : 0;
    if (earned > 0) addLedger(db, customerId, 'points', earned, uid, user.name);

    const kot = ticket(db, order.id); // counter sale billed straight away still reaches the kitchen
    const date = new Date();
    const fy = financialYear(date);
    const number = db.prepare('SELECT COALESCE(MAX(number),0)+1 n FROM bills WHERE fy=?').get(fy).n;
    const lines = order.lines.map(l => ({ item_id: l.item_id, name: l.name, qty: l.qty, price: l.price, tax_rate: l.tax_rate }));
    db.prepare(`INSERT INTO bills (uid,fy,number,order_id,type,source,subtotal,discount,tax,round_off,total,lines,payments,customer_id,customer,user,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(uid, fy, number, order.id, order.type, order.source, sum.subtotal, sum.discount, sum.tax, sum.round_off, sum.total,
      JSON.stringify(lines), JSON.stringify(payments), customerId, customer ? `${customer.name} ${customer.phone}` : '', user.name, now(date));
    db.prepare("UPDATE orders SET status='billed', customer_id=? WHERE id=?").run(customerId, order.id);
    if (onAccount) {
      putOnAccount(db, customerId, uid, onAccount, user);
      audit(db, user.name, 'on_account', { bill: `${fy}/${number}`, customer: customerId, amount: onAccount });
    }

    // shortcut: a recipe is per item, so a large size uses the same stock as a small one; add recipes per variation if that matters.
    const move = db.prepare("INSERT INTO stock_moves (ingredient_id,qty,reason,ref,user,created_at) VALUES (?,?,'sale',?,?,?)");
    for (const l of order.lines)
      for (const r of db.prepare('SELECT * FROM recipes WHERE item_id=? AND active=1').all(l.item_id))
        move.run(r.ingredient_id, -r.qty * l.qty, uid, user.name, now());
    if (free) audit(db, user.name, 'no_charge', { bill: `${fy}/${number}`, value: sum.subtotal, reason: text(body.reason), approved_by: approvedBy });
    else if (sum.discount) audit(db, user.name, 'discount', { bill: `${fy}/${number}`, discount: sum.discount });
    return { ...getBill(db, uid), kot };
  });
}

export function getBill(db, uid) {
  const bill = db.prepare(`SELECT b.*, c.reason cancel_reason, c.user cancelled_by, c.created_at cancelled_at, o.table_id, o.token, o.address
    FROM bills b LEFT JOIN bill_cancels c ON c.bill_uid=b.uid LEFT JOIN orders o ON o.id=b.order_id WHERE b.uid=?`).get(String(uid)) || bad('No such bill', 404);
  bill.lines = JSON.parse(bill.lines);
  bill.payments = JSON.parse(bill.payments);
  bill.taxes = calcBill(bill.lines, bill.discount).taxes;
  return bill;
}

/** A bill is never edited. Cancelling adds a record, undoes stock and points, and reopens the order to be billed again. */
export function cancelBill(db, uid, reason, user) {
  return tx(db, () => {
    const bill = getBill(db, uid);
    if (bill.cancelled_at) bad('Already cancelled', 409);
    if (!text(reason)) bad('Give a reason');
    // reopening would give the table two running orders and the screen shows only one
    const { table_id } = db.prepare('SELECT table_id FROM orders WHERE id=?').get(bill.order_id);
    if (table_id && db.prepare("SELECT 1 FROM orders WHERE table_id=? AND status='open'").get(table_id))
      bad('That table has a running order. Bill or void it first, then cancel this bill.', 409);
    cancelDue(db, bill.uid, user);
    db.prepare('INSERT INTO bill_cancels (bill_uid,reason,user,created_at) VALUES (?,?,?,?)').run(bill.uid, text(reason), user.name, now());
    db.prepare(`INSERT INTO stock_moves (ingredient_id,qty,reason,ref,user,created_at)
      SELECT ingredient_id,-qty,'bill_cancel',ref,?,? FROM stock_moves WHERE ref=? AND reason='sale'`).run(user.name, now(), bill.uid);
    db.prepare(`INSERT INTO ledger (customer_id,kind,amount,ref,user,created_at)
      SELECT customer_id,kind,-amount,ref,?,? FROM ledger WHERE ref=?`).run(user.name, now(), bill.uid);
    db.prepare("UPDATE orders SET status='open' WHERE id=?").run(bill.order_id);
    audit(db, user.name, 'bill_cancel', { bill: `${bill.fy}/${bill.number}`, total: bill.total, reason: text(reason) });
    return getBill(db, uid);
  });
}

export const stock = db => db.prepare(`SELECT i.*, COALESCE(SUM(m.qty),0) stock,
    COALESCE(-SUM(CASE WHEN m.reason IN ('sale','bill_cancel') AND m.created_at >= ? THEN m.qty END),0)/7.0 per_day
  FROM ingredients i LEFT JOIN stock_moves m ON m.ingredient_id=i.id WHERE i.active=1 GROUP BY i.id ORDER BY i.name`)
  .all(now(new Date(Date.now() - 7 * 864e5)))
  .map(i => ({ ...i, low: i.stock <= i.low_at, days_left: i.per_day > 0 ? Math.max(0, Math.floor(i.stock / i.per_day)) : null }));

export function moveStock(db, m, user) {
  return tx(db, () => once(db, m.request, () => {
    db.prepare('SELECT 1 FROM ingredients WHERE id=?').get(int(m.ingredient_id, 'Ingredient')) || bad('No such ingredient', 404);
    const reason = ['purchase', 'wastage', 'adjust'].includes(m.reason) ? m.reason : bad('Reason is invalid');
    let qty = Number(m.qty);
    if (!Number.isFinite(qty) || !qty || Math.abs(qty) > 1e7) bad('Quantity is invalid');
    if (reason === 'purchase') qty = Math.abs(qty);
    if (reason === 'wastage') qty = -Math.abs(qty);
    db.prepare('INSERT INTO stock_moves (ingredient_id,qty,reason,vendor_id,cost,user,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(Number(m.ingredient_id), qty, reason, m.vendor_id ? int(m.vendor_id, 'Vendor') : null, int(m.cost ?? 0, 'Cost'), user.name, now());
    return 0;
  }));
}

/** What is on the shelf, as counted. seen is the recorded level when it was counted, so sales made since still come off. */
export function countStock(db, body, user) {
  return tx(db, () => {
    const id = int(body.ingredient_id, 'Ingredient');
    db.prepare('SELECT 1 FROM ingredients WHERE id=?').get(id) || bad('No such ingredient', 404);
    const counted = String(body.counted ?? '').trim() === '' ? NaN : Number(body.counted);
    if (!Number.isFinite(counted) || counted < 0 || counted > 1e7) bad('Count is invalid');
    const seen = body.seen == null ? db.prepare('SELECT COALESCE(SUM(qty),0) n FROM stock_moves WHERE ingredient_id=?').get(id).n : Number(body.seen);
    if (!Number.isFinite(seen) || Math.abs(seen) > 1e9) bad('Count is invalid');
    let change = 0;
    once(db, body.request, () => {
      change = Math.round((counted - seen) * 1000) / 1000;
      if (change) db.prepare("INSERT INTO stock_moves (ingredient_id,qty,reason,cost,user,created_at) VALUES (?,?,'adjust',0,?,?)").run(id, change, user.name, now());
      return 0;
    });
    return { change };
  });
}

/* ---------- buying from vendors ---------- */
const purchase = (db, id, status) => {
  const p = db.prepare('SELECT * FROM purchases WHERE id=?').get(int(id, 'Purchase')) || bad('No such purchase order', 404);
  if (p.status !== status) bad(`This purchase order is ${p.status}`, 409);
  return { ...p, lines: JSON.parse(p.lines) };
};

export function createPurchase(db, body, user) {
  db.prepare('SELECT 1 FROM vendors WHERE id=?').get(int(body.vendor_id, 'Vendor')) || bad('No such vendor', 404);
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 200) bad('Enter a quantity for at least one ingredient');
  const lines = body.lines.map(l => {
    const i = db.prepare('SELECT * FROM ingredients WHERE id=?').get(int(l.ingredient_id, 'Ingredient')) || bad('No such ingredient', 404);
    const qty = Number(l.qty);
    if (!(qty > 0 && qty <= 1e7)) bad('Quantity is invalid');
    return { ingredient_id: i.id, name: i.name, unit: i.unit, qty };
  });
  return { id: Number(db.prepare('INSERT INTO purchases (vendor_id,lines,user,created_at) VALUES (?,?,?,?)').run(Number(body.vendor_id), JSON.stringify(lines), user.name, now()).lastInsertRowid) };
}

/** Goods arrived: they go into stock, and the vendor's bill amount becomes money owed. */
export function receivePurchase(db, id, body, user) {
  return tx(db, () => {
    const p = purchase(db, id, 'ordered');
    let amount = 0;
    for (const l of p.lines) {
      const cost = int(body.costs?.[l.ingredient_id] ?? 0, 'Amount');
      amount += cost;
      db.prepare("INSERT INTO stock_moves (ingredient_id,qty,reason,ref,vendor_id,cost,user,created_at) VALUES (?,?,'purchase',?,?,?,?,?)")
        .run(l.ingredient_id, l.qty, `po:${p.id}`, p.vendor_id, cost, user.name, now());
    }
    db.prepare("UPDATE purchases SET status='received', bill_no=?, amount=? WHERE id=?").run(text(body.bill_no, 40), amount, p.id);
    return { amount };
  });
}

/** The vendor's bill often comes after the goods. It can be entered or corrected until money is paid against it. */
export function billPurchase(db, id, body, user) {
  return tx(db, () => {
    const p = purchase(db, id, 'received');
    if (p.paid) bad('Money has been paid against this bill, so it cannot change', 409);
    const amount = int(body.amount, 'Amount', 1, 1e9);
    // shortcut: stock movements are append-only, so the stock report shows no cost for a bill entered later
    db.prepare('UPDATE purchases SET amount=?, bill_no=? WHERE id=?').run(amount, text(body.bill_no, 40) || p.bill_no, p.id);
    audit(db, user.name, 'vendor_bill', { purchase: p.id, amount });
  });
}

export function payPurchase(db, id, amount, user, mode = 'cash', request) {
  return tx(db, () => once(db, request, () => {
    const p = purchase(db, id, 'received');
    db.prepare('UPDATE purchases SET paid=paid+? WHERE id=?').run(int(amount, 'Amount', 1, p.amount - p.paid), p.id);
    audit(db, user.name, 'vendor_payment', { purchase: p.id, amount: Number(amount), mode: paidBy(mode) });
    return 0;
  }));
}

export function cancelPurchase(db, id) {
  db.prepare("UPDATE purchases SET status='cancelled' WHERE id=?").run(purchase(db, id, 'ordered').id);
}
