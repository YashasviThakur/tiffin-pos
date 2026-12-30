// The owner's Advanced view and the charts on Tables and Kitchen. Reads only.
import { bad, now, today, stock } from './core.js';
import { moneyEntries, dues } from './books.js';

const day = back => {
  const d = new Date(`${today()}T12:00:00`);
  d.setDate(d.getDate() - back);
  return now(d).slice(0, 10);
};
const between = (a, b) => [`${a}T00:00:00`, `${b}T23:59:59`];
const minutes = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000));
const sum = (list, value) => list.reduce((s, x) => s + value(x), 0);
const mean = list => (list.length ? Math.round(sum(list, x => x) / list.length) : 0);
const tally = (rows, key, amount) => {
  const out = new Map();
  for (const r of rows) out.set(key(r), (out.get(key(r)) || 0) + amount(r));
  return [...out].sort((a, b) => b[1] - a[1]);
};

/** Bills that stand, with the table and the moment the guests sat down. */
const billsIn = (db, from, to) => db.prepare(`SELECT b.uid, b.fy, b.number, b.type, b.total, b.subtotal, b.discount, b.tax, b.lines, b.payments, b.customer_id, b.customer, b.created_at, t.name table_name, o.created_at opened_at
  FROM bills b LEFT JOIN orders o ON o.id=b.order_id LEFT JOIN tables t ON t.id=o.table_id
  WHERE b.created_at BETWEEN ? AND ? AND b.uid NOT IN (SELECT bill_uid FROM bill_cancels) ORDER BY b.id`).all(...between(from, to))
  .map(b => ({ ...b, lines: JSON.parse(b.lines), payments: JSON.parse(b.payments) }));

// money that came in: sales paid there and then, dues collected, wallet top-ups, less anything handed back
const received = entries => entries.filter(e => ['cash', 'upi', 'card'].includes(e.account) && e.kind !== 'expense' && e.kind !== 'vendor');

const RANGES = { today: () => 0, week: () => 6, days30: () => 29, month: () => Number(today().slice(8)) - 1 };

export function advanced(db, range = 'week') {
  const back = (RANGES[range] || bad('Unknown range'))();
  const from = day(back), to = day(0), span = back + 1;
  const bills = billsIn(db, from, to);
  const paying = bills.filter(b => !b.payments.some(p => p.mode === 'nc'));
  const entries = moneyEntries(db, ...between(from, to));
  const money = received(entries);
  const out = kind => -sum(entries.filter(e => e.kind === kind), e => e.amount);
  const receipts = money.filter(e => e.amount > 0);

  // one point a day, or one an hour when the range is only today
  const points = span === 1
    ? [...new Set(money.map(e => e.at.slice(11, 13)))].sort().map(hh => ({ at: `${hh}:00`, amount: sum(money.filter(e => e.at.slice(11, 13) === hh), e => e.amount) }))
    : [...Array(span)].map((_, i) => { const d = day(back - i); return { date: d, amount: sum(money.filter(e => e.at.startsWith(d)), e => e.amount) }; });

  const sold = tally(bills.flatMap(b => b.lines).filter(l => l.item_id), l => l.name, l => l.qty);
  const seated = paying.filter(b => b.type === 'dine' && b.opened_at).map(b => ({ ...b, minutes: minutes(b.opened_at, b.created_at) }));
  const owing = dues(db);
  const low = stock(db).filter(i => i.low).sort((a, b) => a.stock / (a.low_at || 1) - b.stock / (b.low_at || 1));
  const visits = tally(bills.filter(b => b.customer_id), b => b.customer_id, () => 1);
  const nameOf = id => bills.findLast(b => b.customer_id === id).customer;

  const cancelled = db.prepare(`SELECT b.uid, b.fy, b.number, b.total, c.reason, c.user, c.created_at FROM bill_cancels c JOIN bills b ON b.uid=c.bill_uid
    WHERE c.created_at BETWEEN ? AND ? ORDER BY c.created_at DESC`).all(...between(from, to));
  const removed = db.prepare("SELECT user, detail, created_at FROM audit WHERE action='line_cancel' AND created_at BETWEEN ? AND ? ORDER BY id DESC").all(...between(from, to))
    .map(r => ({ ...JSON.parse(r.detail), user: r.user, created_at: r.created_at }));
  const reversed = db.prepare("SELECT COUNT(*) n FROM dues WHERE reverses IS NOT NULL AND created_at BETWEEN ? AND ?").get(...between(from, to)).n;

  // tax is collected for the government, so it is not revenue; money is counted out on the day it was paid
  const revenue = sum(paying, b => b.subtotal - b.discount), spent = out('expense'), bought = out('vendor');

  return {
    range, from, to, span,
    collections: { amount: sum(money, e => e.amount), receipts: receipts.length },
    previous: sum(received(moneyEntries(db, ...between(day(back + span), day(back + 1)))), e => e.amount),
    points,
    mix: ['upi', 'cash', 'card'].map(mode => ({ mode, amount: sum(money.filter(e => e.account === mode), e => e.amount), count: receipts.filter(e => e.account === mode).length })),
    orders: paying.length,
    items: sum(paying.flatMap(b => b.lines).filter(l => l.item_id), l => l.qty),
    billed: sum(paying, b => b.total),
    spent,
    byTime: [0, 4, 8, 12, 16, 20].map(h => paying.filter(b => { const x = Number(b.created_at.slice(11, 13)); return x >= h && x < h + 4; }).length),
    seat: { minutes: mean(seated.map(b => b.minutes)), orders: seated.length },
    top: sold.slice(0, 4).map(([name, qty]) => ({ name, qty })),
    due: { amount: owing.owed, bills: owing.bills.length, oldest: owing.bills[0]?.created_at.slice(0, 10) || '' },
    low: low.map(i => ({ name: i.name, unit: i.unit, stock: i.stock, low_at: i.low_at })),
    reversed: reversed + cancelled.length,
    guests: { identified: visits.length, returning: visits.filter(([, n]) => n > 1).length },
    pnl: { revenue, spent, bought, profit: revenue - spent - bought },
    turnover: {
      tables: [...Map.groupBy(seated, b => b.table_name)].map(([name, list]) => ({ name, minutes: mean(list.map(b => b.minutes)), orders: list.length }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
      recent: seated.slice(-8).reverse().map(b => ({ table: b.table_name, at: b.created_at, minutes: b.minutes, dishes: b.lines.filter(l => l.item_id).map(l => `${l.qty} × ${l.name}`).join(', ') })),
    },
    menu: sold.map(([name, qty]) => ({ name, qty })),
    visits: visits.filter(([, n]) => n > 1).map(([id, n]) => ({ name: nameOf(id), visits: n })),
    cancelled, removed,
    shifts: db.prepare('SELECT closed_at, closed_by, counted, expected, note FROM shifts WHERE closed_at BETWEEN ? AND ? ORDER BY id DESC').all(...between(from, to)),
  };
}

/** Today at the tables and in the kitchen. */
export function insights(db) {
  const [from, to] = between(today(), today());
  const seated = billsIn(db, today(), today()).filter(b => b.type === 'dine' && b.table_name);
  const lines = db.prepare(`SELECT l.order_id, l.kot, l.name, l.qty, l.sent_at FROM order_lines l JOIN orders o ON o.id=l.order_id
    WHERE l.sent_at BETWEEN ? AND ? AND l.cancelled=0 AND l.kot>0 AND o.status<>'void'`).all(from, to);
  const tickets = [...new Map(lines.map(l => [`${l.order_id}:${l.kot}`, l.sent_at.slice(11, 13)])).values()];
  return {
    tables: [...Map.groupBy(seated, b => b.table_name)].map(([name, list]) => ({ name, bills: list.length, total: sum(list, b => b.total), minutes: mean(list.filter(b => b.opened_at).map(b => minutes(b.opened_at, b.created_at))) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
    kitchen: {
      tickets: tickets.length,
      dishes: sum(lines, l => l.qty),
      hours: tally(tickets, h => h, () => 1).sort((a, b) => a[0].localeCompare(b[0])).map(([hour, n]) => ({ hour: `${hour}:00`, n })),
      top: tally(lines, l => l.name, l => l.qty).slice(0, 5).map(([name, qty]) => ({ name, qty })),
    },
  };
}
