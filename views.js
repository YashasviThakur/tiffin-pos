// What the table board and the owner's overview show. Reads only.
import { getOrder, stock, today, since } from './core.js';
import { calcBill } from './money.js';
import { moneyEntries, sumOf, shiftState, dues } from './books.js';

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

const rupees = p => `₹${Math.round(p / 100).toLocaleString('en-IN')}`;

const TONES = ['urgent', 'warn', 'good']; // now, today, how the day is going
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const at = c => (c.table_name ? `Table ${c.table_name}` : `Token ${c.token}`);

/** What needs doing and how the day is going, from the records, most urgent first. A cashier is not told sales or drawer figures. */
export function debrief(db, role) {
  const o = overview(db);
  const items = stock(db);
  const owing = dues(db);
  const { queue } = floor(db);
  const rows = (sql, ...args) => db.prepare(sql).all(...args);
  const out = [];
  const add = (area, tone, title, detail, href) => out.push({ area, tone, title, detail, href });
  const names = list => list.slice(0, 4).join(', ') + (list.length > 4 ? ` and ${list.length - 4} more` : '');

  const ready = queue.filter(c => c.status === 'ready');
  if (ready.length) add('orders', 'urgent', `${count(ready.length, 'order is', 'orders are')} ready to serve`, `Hot food waits at the counter: ${names(ready.map(at))}.`, '#floor');
  const waiting = queue.filter(c => c.status === 'waiting');
  if (waiting.length) add('orders', 'urgent', `${count(waiting.length, 'QR order needs', 'QR orders need')} approval`, `Guests are waiting for a yes: ${names(waiting.map(at))}.`, '#floor');
  for (const c of rows('SELECT c.reason, t.name FROM calls c JOIN tables t ON t.id=c.table_id WHERE done=0 ORDER BY c.id'))
    add('floor', 'urgent', `Table ${c.name} is asking for ${{ Bill: 'the bill', Water: 'water' }[c.reason] || 'a waiter'}`, 'Mark it done on Tables once someone has gone.', '#floor');
  const late = rows(`SELECT o.token, t.name table_name FROM order_lines l JOIN orders o ON o.id=l.order_id LEFT JOIN tables t ON t.id=o.table_id
    WHERE l.sent_at BETWEEN ? AND ? AND l.cancelled=0 AND l.kitchen IN ('new','preparing') AND o.status<>'void' GROUP BY o.id ORDER BY MIN(l.sent_at)`, since(18), since(0.25));
  if (late.length) add('floor', 'urgent', `${count(late.length, 'order has', 'orders have')} been in the kitchen over 15 minutes`, names(late.map(at)), '#kitchen');
  const unridden = rows("SELECT token FROM orders WHERE type='delivery' AND status IN ('open','billed') AND rider='' AND delivery<>'delivered' AND created_at>=?", since(18));
  if (unridden.length) add('delivery', 'urgent', `${count(unridden.length, 'delivery has', 'deliveries have')} no rider`, names(unridden.map(at)), '#delivery');

  const minute = hours => since(hours).slice(0, 16);
  for (const r of rows("SELECT name, party, at, status FROM reservations WHERE status IN ('requested','confirmed') AND at BETWEEN ? AND ? ORDER BY at", minute(0.25), minute(-1)))
    add('bookings', 'urgent', `${r.name}, ${count(r.party, 'guest', 'guests')} at ${r.at.slice(11, 16)}`, r.status === 'requested' ? 'Booking not confirmed yet.' : 'Keep a table ready.', '#bookings');
  const asked = rows("SELECT name FROM reservations WHERE status='requested' AND at>?", minute(-1));
  if (asked.length) add('bookings', 'warn', `${count(asked.length, 'booking request', 'booking requests')} to confirm`, names(asked.map(r => r.name)), '#bookings');

  const coming = new Set(rows("SELECT lines FROM purchases WHERE status='ordered'").flatMap(p => JSON.parse(p.lines).map(l => l.ingredient_id)));
  const stockNote = i => `${i.name}${coming.has(i.id) ? ' (on order)' : i.days_left ? ` (about ${count(i.days_left, 'day', 'days')})` : ''}`;
  const gone = items.filter(i => i.low && i.stock <= 0), low = items.filter(i => i.low && i.stock > 0).sort((a, b) => (a.days_left ?? 1e9) - (b.days_left ?? 1e9));
  if (gone.length) add('stock', 'urgent', `${count(gone.length, 'ingredient has', 'ingredients have')} run out`, names(gone.map(stockNote)), '#stock');
  if (low.length) add('stock', 'warn', `Buy soon: ${count(low.length, 'ingredient', 'ingredients')}`, names(low.map(stockNote)), '#stock');
  const unpaid = rows("SELECT v.name, p.amount-p.paid owed FROM purchases p JOIN vendors v ON v.id=p.vendor_id WHERE p.status='received' AND p.amount>p.paid ORDER BY p.id");
  if (unpaid.length) add('vendors', 'warn', `${rupees(unpaid.reduce((s, p) => s + p.owed, 0))} owed to vendors`, names([...new Set(unpaid.map(p => p.name))]), '#stock');

  const unhappy = rows('SELECT comment FROM feedback WHERE rating<=2 AND created_at>=? ORDER BY id DESC', since(24));
  if (unhappy.length) add('guests', 'warn', `${count(unhappy.length, 'unhappy guest', 'unhappy guests')} in the last day`, unhappy.find(f => f.comment)?.comment || 'No comment left.', '#customers');
  const backup = JSON.parse(rows("SELECT value FROM settings WHERE key='backup_status'")[0]?.value || 'null');
  if (backup?.error) add('system', 'urgent', 'The last backup failed', backup.error, '#settings');
  const short = o.shift.last ? o.shift.last.counted - o.shift.last.expected : 0;
  if (short < 0) add('money', 'warn', `The last drawer count was ${rupees(-short)} short`, o.shift.last.note || 'No note was left.', '#reports');
  if (owing.owed) add('dues', 'warn', `${rupees(owing.owed)} is still to be collected`, `${count(owing.bills.length, 'open bill', 'open bills')}, the oldest from ${owing.bills[0].created_at.slice(0, 10)}.`, '#dues');

  const average = o.week.slice(0, 6).reduce((s, d) => s + d.total, 0) / 6;
  add('sales', 'good', `${rupees(o.sales)} billed today`, average ? `The six days before averaged ${rupees(average)} a day.` : 'No earlier days to compare with yet.', '#bills');
  if (o.top[0]) add('sales', 'good', `${o.top[0].name} leads today`, `${o.top[0].qty} sold.`, '#reports');
  if (o.free.bills || o.discounts || o.cancelled) add('money', 'good', 'Given away today', `Discounts ${rupees(o.discounts)}, ${o.free.bills} no-charge (${rupees(o.free.value)}), ${o.cancelled} cancelled.`, '#reports');
  if (o.spent) add('money', 'good', `${rupees(o.spent)} spent from the drawer`, 'See what it went on.', '#expenses');
  if (!owing.owed) add('dues', 'good', 'Nobody owes anything', 'Every bill is paid.', '#dues');

  out.sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone));
  return role === 'owner' ? out : out.filter(f => !['sales', 'money', 'system'].includes(f.area));
}

export function expenseTotals(db) {
  const days = db.prepare('SELECT substr(created_at,1,10) day, SUM(amount) total FROM expenses GROUP BY day ORDER BY day DESC LIMIT 400').all();
  const back = n => { const d = new Date(`${today()}T12:00:00`); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const since = from => days.filter(d => d.day >= from).reduce((s, d) => s + d.total, 0);
  return { today: since(today()), week: since(back(6)), month: since(back(29)), days: days.slice(0, 60) };
}
