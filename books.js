// Money that is not the bill itself: every rupee in and out, customer dues, and the cash drawer count.
import { bad, int, text, tx, audit, now } from './core.js';

const MODES = ['cash', 'card', 'upi'];
const mode = m => (MODES.includes(m) ? m : bad('Unknown payment mode'));

/**
 * One list for the ledger, the day summary and the drawer count, so the three cannot disagree.
 * amount: in is positive, out is negative. For the 'due' account, positive is money newly owed.
 */
export function moneyEntries(db, from = '0', to = '9999') {
  const out = [];
  const add = (at, account, amount, kind, what) => amount && out.push({ at, account, amount, kind, what });
  const rows = sql => db.prepare(sql).all(from, to);
  for (const b of rows('SELECT fy, number, payments, created_at FROM bills WHERE created_at BETWEEN ? AND ? ORDER BY id'))
    for (const p of JSON.parse(b.payments)) add(b.created_at, p.mode, p.amount, 'bill', `Bill ${b.fy}/${b.number}`);
  // a cancelled bill's money goes back on the day it is cancelled
  for (const b of rows('SELECT b.fy, b.number, b.payments, c.created_at FROM bill_cancels c JOIN bills b ON b.uid=c.bill_uid WHERE c.created_at BETWEEN ? AND ?'))
    for (const p of JSON.parse(b.payments)) add(b.created_at, p.mode, -p.amount, 'cancel', `Cancelled bill ${b.fy}/${b.number}`);
  for (const d of rows(`SELECT d.amount, d.mode, d.reverses, d.created_at, b.fy, b.number FROM dues d JOIN bills b ON b.uid=d.bill_uid
    WHERE d.mode<>'' AND d.created_at BETWEEN ? AND ? ORDER BY d.id`)) {
    const what = `${d.reverses ? 'Reversed collection' : 'Collected'} for bill ${d.fy}/${d.number}`;
    add(d.created_at, d.mode, -d.amount, 'collection', what);
    add(d.created_at, 'due', d.amount, 'collection', what);
  }
  for (const t of rows("SELECT ref, amount, created_at FROM ledger WHERE ref LIKE 'topup:%' AND created_at BETWEEN ? AND ?"))
    add(t.created_at, t.ref.slice(6), t.amount, 'topup', 'Wallet top-up');
  for (const e of rows('SELECT note, amount, created_at FROM expenses WHERE created_at BETWEEN ? AND ?'))
    add(e.created_at, 'cash', -e.amount, 'expense', e.note);
  for (const a of rows("SELECT detail, created_at FROM audit WHERE action='vendor_payment' AND created_at BETWEEN ? AND ?")) {
    const d = JSON.parse(a.detail);
    add(a.created_at, d.mode, -d.amount, 'vendor', `Paid vendor, purchase order ${d.purchase}`);
  }
  for (const m of rows("SELECT cost, created_at FROM stock_moves WHERE reason='purchase' AND ref='' AND created_at BETWEEN ? AND ?"))
    add(m.created_at, 'cash', -m.cost, 'vendor', 'Stock bought');
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

export const sumOf = (entries, account) => entries.reduce((s, e) => s + (e.account === account ? e.amount : 0), 0);

/* ---------- customer dues ---------- */
export const owedOnBill = (db, uid) => db.prepare('SELECT COALESCE(SUM(amount),0) n FROM dues WHERE bill_uid=?').get(uid).n;

export function dues(db) {
  const bills = db.prepare(`SELECT b.uid, b.fy, b.number, b.total, b.created_at, c.id customer_id, c.name, c.phone, SUM(d.amount) owed
    FROM dues d JOIN bills b ON b.uid=d.bill_uid JOIN customers c ON c.id=d.customer_id GROUP BY b.uid HAVING SUM(d.amount)>0 ORDER BY b.id`).all();
  const collections = db.prepare(`SELECT d.id, -d.amount amount, d.mode, d.user, d.created_at, b.fy, b.number, c.name,
      EXISTS (SELECT 1 FROM dues r WHERE r.reverses=d.id) reversed
    FROM dues d JOIN bills b ON b.uid=d.bill_uid JOIN customers c ON c.id=d.customer_id WHERE d.mode<>'' AND d.reverses IS NULL ORDER BY d.id DESC LIMIT 200`).all(); // shortcut: older ones cannot be reversed from the screen
  return { owed: bills.reduce((s, b) => s + b.owed, 0), bills, collections };
}

const addDue = (db, row) => db.prepare('INSERT INTO dues (customer_id,bill_uid,amount,mode,reverses,request,user,created_at) VALUES (?,?,?,?,?,?,?,?)')
  .run(row.customer_id, row.bill_uid, row.amount, row.mode || '', row.reverses ?? null, row.request || null, row.user, now());

export const putOnAccount = (db, customerId, uid, amount, user) => addDue(db, { customer_id: customerId, bill_uid: uid, amount, user: user.name });

export function collectDue(db, uid, body, user) {
  return tx(db, () => {
    const request = text(body.request, 60);
    // a screen that lost the reply asks again; the money must not be counted twice
    const saved = request && db.prepare('SELECT EXISTS (SELECT 1 FROM dues r WHERE r.reverses=d.id) reversed FROM dues d WHERE d.request=?').get(request);
    if (saved?.reversed) bad('That collection was reversed. Reload this page and record it again.', 409);
    if (saved) return { owed: owedOnBill(db, String(uid)) };
    const bill = db.prepare('SELECT customer_id, fy, number FROM bills WHERE uid=?').get(String(uid)) || bad('No such bill', 404);
    const owed = owedOnBill(db, String(uid));
    if (!owed) bad('Nothing is owed on this bill', 409);
    const amount = int(body.amount, 'Amount', 1, owed);
    addDue(db, { customer_id: bill.customer_id, bill_uid: String(uid), amount: -amount, mode: mode(body.mode), request, user: user.name });
    audit(db, user.name, 'due_collected', { bill: `${bill.fy}/${bill.number}`, amount, mode: body.mode });
    return { owed: owed - amount };
  });
}

/** One payment against everything a customer owes, oldest bill first, all or nothing. */
export function collectFromCustomer(db, customerId, body, user) {
  return tx(db, () => {
    const id = int(customerId, 'Customer');
    const request = text(body.request, 60) || bad('Reload this page and record it again');
    const owing = () => db.prepare(`SELECT d.bill_uid uid, b.fy, b.number, SUM(d.amount) owed FROM dues d JOIN bills b ON b.uid=d.bill_uid
      WHERE d.customer_id=? GROUP BY d.bill_uid HAVING SUM(d.amount)>0 ORDER BY b.id`).all(id);
    const total = () => owing().reduce((s, b) => s + b.owed, 0);
    // a screen that lost the reply asks again; the money must not be counted twice
    const saved = db.prepare("SELECT EXISTS (SELECT 1 FROM dues r WHERE r.reverses=d.id) reversed FROM dues d WHERE substr(d.request,1,?)=?").all(request.length + 1, `${request}:`);
    if (saved.some(s => s.reversed)) bad('That collection was reversed. Reload this page and record it again.', 409);
    if (saved.length) return { owed: total(), cleared: [] };
    const bills = owing();
    const owed = total();
    if (!owed) bad('Nothing is owed', 409);
    let left = int(body.amount, 'Amount', 1, owed);
    const paidBy = mode(body.mode);
    const cleared = [];
    for (const b of bills) {
      if (!left) break;
      const amount = Math.min(left, b.owed);
      addDue(db, { customer_id: id, bill_uid: b.uid, amount: -amount, mode: paidBy, request: `${request}:${b.uid}`, user: user.name });
      audit(db, user.name, 'due_collected', { bill: `${b.fy}/${b.number}`, amount, mode: paidBy });
      cleared.push({ bill: `${b.fy}/${b.number}`, amount });
      left -= amount;
    }
    return { owed: total(), cleared };
  });
}

/** A collection entered by mistake is never edited: a second entry undoes it. */
export function reverseCollection(db, id, reason, user) {
  return tx(db, () => {
    const d = db.prepare("SELECT * FROM dues WHERE id=? AND mode<>'' AND reverses IS NULL").get(int(id, 'Collection')) || bad('No such collection', 404);
    if (!text(reason)) bad('Give a reason');
    if (db.prepare('SELECT 1 FROM dues WHERE reverses=?').get(d.id)) bad('Already reversed', 409);
    addDue(db, { customer_id: d.customer_id, bill_uid: d.bill_uid, amount: -d.amount, mode: d.mode, reverses: d.id, user: user.name });
    audit(db, user.name, 'due_reversed', { collection: d.id, amount: -d.amount, reason: text(reason) });
  });
}

/** Called inside cancelBill's transaction. Money already taken against the bill has to be reversed first. */
export function cancelDue(db, uid, user) {
  const row = db.prepare("SELECT MAX(customer_id) customer_id, COALESCE(SUM(amount),0) owed, COALESCE(SUM(CASE WHEN mode<>'' THEN amount END),0) collected FROM dues WHERE bill_uid=?").get(uid);
  if (row.collected) bad('Money has been collected against this bill. Reverse that collection first.', 409);
  if (row.owed) addDue(db, { customer_id: row.customer_id, bill_uid: uid, amount: -row.owed, user: user.name });
}

/* ---------- cash drawer count ---------- */
const drawer = db => sumOf(moneyEntries(db), 'cash');
const openRow = db => db.prepare('SELECT * FROM shifts WHERE closed_at IS NULL').get();

/** The close form does not show what to expect, so the count comes first. Reports can still be used to work it out. */
export function shiftState(db) {
  const open = openRow(db);
  return {
    open: open ? { opened_at: open.opened_at, opened_by: open.opened_by, opening: open.opening } : null,
    last: db.prepare('SELECT opened_at, closed_at, closed_by, opening, expected, counted, note FROM shifts WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT 1').get() || null,
  };
}

export function openShift(db, body, user) {
  return tx(db, () => {
    if (openRow(db)) bad('A shift is already open', 409);
    db.prepare('INSERT INTO shifts (opened_at,opened_by,opening,baseline) VALUES (?,?,?,?)')
      .run(now(), user.name, int(body.opening, 'Opening cash', 0, 1e9), drawer(db));
    return shiftState(db);
  });
}

export function closeShift(db, body, user) {
  return tx(db, () => {
    const s = openRow(db) || bad('No shift is open', 409);
    const counted = int(body.counted, 'Counted cash', 0, 1e9);
    const expected = s.opening + drawer(db) - s.baseline;
    db.prepare('UPDATE shifts SET closed_at=?, closed_by=?, counted=?, expected=?, note=? WHERE id=?')
      .run(now(), user.name, counted, expected, text(body.note), s.id);
    audit(db, user.name, 'shift_closed', { expected, counted, difference: counted - expected });
    return shiftState(db);
  });
}
