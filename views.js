// What the table board and the owner's overview show. Reads only.
import { getOrder, stock, today } from './core.js';
import { calcBill } from './money.js';
import { moneyEntries, sumOf, shiftState } from './books.js';

const URGENCY = ['waiting', 'ready', 'new', 'preparing', 'served', 'seated'];

function card(db, id) {
  const o = getOrder(db, id);
  const dishes = o.lines.filter(l => l.kot !== 0); // ticket 0 is a charge, the kitchen never sees it
  const status = o.status === 'pending' ? 'waiting'
    : dishes.some(l => l.kitchen === 'ready') ? 'ready'
    : dishes.some(l => l.kot == null) ? 'new'
    : dishes.some(l => l.kitchen !== 'served') ? 'preparing'
    : dishes.length ? 'served' : 'seated';
  return {
    order_id: o.id, type: o.type, table_id: o.table_id, table_name: o.table_name, token: o.token, customer: o.customer_name || '', note: o.note, status,
    total: calcBill(o.lines).total, items: dishes.reduce((s, l) => s + l.qty, 0),
    minutes: Math.max(0, Math.floor((Date.now() - new Date(o.created_at)) / 60000)),
    dishes: (status === 'ready' ? dishes.filter(l => l.kitchen === 'ready') : dishes).map(l => `${l.qty} × ${l.name}`),
    ready: dishes.filter(l => l.kitchen === 'ready').map(l => l.id),
  };
}

export function floor(db) {
  const cards = db.prepare("SELECT id FROM orders WHERE status IN ('open','pending') ORDER BY id").all().map(o => card(db, o.id));
  const tables = db.prepare('SELECT id, name, seats FROM tables WHERE active=1 ORDER BY length(name), name').all().map(t => ({
    ...t, order: cards.find(c => c.table_id === t.id && c.status !== 'waiting') || null, waiting: cards.some(c => c.table_id === t.id && c.status === 'waiting'),
  }));
  return { tables, queue: cards.sort((a, b) => URGENCY.indexOf(a.status) - URGENCY.indexOf(b.status) || b.minutes - a.minutes) };
}

// the eight items ordered most across the last 80 bills that stand
export function popular(db) {
  const sold = new Map();
  for (const b of db.prepare('SELECT lines FROM bills WHERE uid NOT IN (SELECT bill_uid FROM bill_cancels) ORDER BY id DESC LIMIT 80').all())
    for (const l of JSON.parse(b.lines)) if (l.item_id) sold.set(l.item_id, (sold.get(l.item_id) || 0) + l.qty);
  return [...sold].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id);
}

export function overview(db) {
  const date = today(), from = `${date}T00:00:00`, to = `${date}T23:59:59`;
  const bills = db.prepare(`SELECT total, discount, subtotal, lines, payments FROM bills WHERE created_at BETWEEN ? AND ?
    AND uid NOT IN (SELECT bill_uid FROM bill_cancels)`).all(from, to).map(b => ({ ...b, lines: JSON.parse(b.lines), payments: JSON.parse(b.payments) }));
  const free = bills.filter(b => b.payments.some(p => p.mode === 'nc'));
  const paying = bills.length - free.length;
  const sales = bills.reduce((s, b) => s + b.total, 0);
  const entries = moneyEntries(db, from, to);
  const money = entries.filter(e => !['expense', 'vendor'].includes(e.kind));
  const week = [...Array(7)].map((_, i) => {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() - (6 - i));
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const row = db.prepare(`SELECT COALESCE(SUM(total),0) total, COUNT(*) bills FROM bills WHERE created_at BETWEEN ? AND ?
      AND uid NOT IN (SELECT bill_uid FROM bill_cancels)`).get(`${day}T00:00:00`, `${day}T23:59:59`);
    return { date: day, ...row };
  });
  const sold = new Map();
  for (const l of bills.flatMap(b => b.lines)) if (l.item_id) sold.set(l.name, (sold.get(l.name) || 0) + l.qty);
  const owing = db.prepare('SELECT COALESCE(SUM(amount),0) n FROM dues GROUP BY customer_id HAVING SUM(amount)>0').all();
  const { tables, queue } = floor(db);
  return {
    sales, bills: paying, average: paying ? Math.round(sales / paying) : 0,
    received: Object.fromEntries(['cash', 'upi', 'card'].map(m => [m, sumOf(money, m)])),
    spent: -entries.filter(e => e.kind === 'expense').reduce((s, e) => s + e.amount, 0),
    week, top: [...sold].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, qty]) => ({ name, qty })),
    floor: { occupied: tables.filter(t => t.order).length, tables: tables.length, ready: queue.filter(c => c.status === 'ready').length, waiting: queue.filter(c => c.status === 'waiting').length },
    low: stock(db).filter(i => i.low).map(i => i.name),
    dues: { customers: owing.length, amount: owing.reduce((s, r) => s + r.n, 0) },
    discounts: bills.filter(b => !free.includes(b)).reduce((s, b) => s + b.discount, 0),
    free: { bills: free.length, value: free.reduce((s, b) => s + b.subtotal, 0) },
    cancelled: db.prepare('SELECT COUNT(*) n FROM bill_cancels WHERE created_at BETWEEN ? AND ?').get(from, to).n,
    shift: shiftState(db),
  };
}
