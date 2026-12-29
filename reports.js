// Reports over bills (cancelled ones excluded from money totals), CSV and Tally export.
import { bad } from './core.js';
import { calcBill, discountShares } from './money.js';

const calcTaxes = b => calcBill(b.lines, b.discount).taxes;

const bills = (db, from, to) => db.prepare(`SELECT b.*, c.reason cancel_reason, c.user cancelled_by FROM bills b LEFT JOIN bill_cancels c ON c.bill_uid=b.uid
  WHERE substr(b.created_at,1,10) BETWEEN ? AND ? ORDER BY b.id`).all(from, to)
  .map(b => ({ ...b, lines: JSON.parse(b.lines), payments: JSON.parse(b.payments) }));

const rupees = p => (p / 100).toFixed(2);

function group(rows, key, add) {
  const map = new Map();
  for (const r of rows) add(map.get(key(r)) || map.set(key(r), {}).get(key(r)), r);
  return [...map];
}
const plus = (o, k, v) => { o[k] = (o[k] || 0) + v; };

export function report(db, name, from, to) {
  if (![from, to].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d))) bad('Dates must be YYYY-MM-DD');
  const all = bills(db, from, to);
  const live = all.filter(b => !b.cancel_reason);
  const table = (columns, rows) => ({ columns, rows });
  const sumBy = (label, key) => table([label, 'Bills', 'Amount'], group(live, key, (o, b) => { plus(o, 'n', 1); plus(o, 't', b.total); })
    .map(([k, o]) => [k, o.n, rupees(o.t)]));
  const soldLines = live.flatMap(b => {
    const shares = discountShares(b.lines, b.discount);
    return b.lines.map((l, i) => ({ ...l, net: l.qty * l.price - shares[i] }));
  });

  switch (name) {
    case 'summary': {
      const total = f => live.reduce((s, b) => s + f(b), 0);
      const paid = mode => total(b => b.payments.filter(p => p.mode === mode).reduce((s, p) => s + p.amount, 0));
      const spent = db.prepare('SELECT COALESCE(SUM(amount),0) n FROM expenses WHERE substr(created_at,1,10) BETWEEN ? AND ?').get(from, to).n;
      const guests = db.prepare(`SELECT COALESCE(SUM(guests),0) n FROM orders WHERE id IN (SELECT order_id FROM bills
        WHERE substr(created_at,1,10) BETWEEN ? AND ? AND uid NOT IN (SELECT bill_uid FROM bill_cancels))`).get(from, to).n;
      // money that moved through the till without being a sale
      const moved = sql => db.prepare(`SELECT COALESCE(SUM(${sql} AND substr(created_at,1,10) BETWEEN ? AND ?`).get(from, to).n;
      const topups = moved("amount),0) n FROM ledger WHERE ref='topup:cash'");
      const vendors = moved("json_extract(detail,'$.amount')),0) n FROM audit WHERE action='vendor_payment' AND json_extract(detail,'$.mode')='cash'")
        + moved("cost),0) n FROM stock_moves WHERE reason='purchase' AND ref=''");
      return table(['Measure', 'Value'], [
        ['Bills', live.length], ['Guests served', guests], ['Sales (with tax)', rupees(total(b => b.total))], ['Before tax', rupees(total(b => b.subtotal - b.discount))],
        ['Tax', rupees(total(b => b.tax))], ['Discounts', rupees(total(b => b.discount))],
        ...['cash', 'card', 'upi', 'wallet', 'points'].map(m => [`Paid by ${m}`, rupees(paid(m))]),
        ['Expenses', rupees(spent)], ['Wallet top-ups in cash', rupees(topups)], ['Paid to vendors in cash', rupees(vendors)],
        ['Cash expected in drawer', rupees(paid('cash') + topups - spent - vendors)],
        ['Cancelled bills', all.length - live.length], ['Cancelled amount', rupees(all.filter(b => b.cancel_reason).reduce((s, b) => s + b.total, 0))],
      ]);
    }
    case 'items': return table(['Item', 'Qty', 'Amount before tax'], group(soldLines, l => l.name, (o, l) => { plus(o, 'q', l.qty); plus(o, 't', l.net); })
      .sort((a, b) => b[1].q - a[1].q).map(([k, o]) => [k, o.q, rupees(o.t)]));
    case 'categories': {
      const of = new Map(db.prepare('SELECT i.id, c.name FROM items i JOIN categories c ON c.id=i.category_id').all().map(r => [r.id, r.name]));
      return table(['Category', 'Qty', 'Amount before tax'], group(soldLines, l => of.get(l.item_id) || 'Charges', (o, l) => { plus(o, 'q', l.qty); plus(o, 't', l.net); })
        .map(([k, o]) => [k, o.q, rupees(o.t)]));
    }
    case 'daily': return sumBy('Date', b => b.created_at.slice(0, 10));
    case 'hourly': return sumBy('Hour', b => `${b.created_at.slice(11, 13)}:00`);
    case 'staff': return sumBy('Staff', b => b.user);
    case 'types': return sumBy('Order type', b => b.type);
    case 'sources': return sumBy('Source', b => b.source);
    case 'gst': {
      const rows = live.flatMap(calcTaxes);
      return table(['GST rate %', 'Taxable', 'CGST', 'SGST'], group(rows, t => t.rate, (o, t) => { plus(o, 'x', t.taxable); plus(o, 'c', t.cgst); plus(o, 's', t.sgst); })
        .map(([k, o]) => [k, rupees(o.x), rupees(o.c), rupees(o.s)]));
    }
    case 'bills': return table(['Bill', 'Date', 'Type', 'Total', 'Paid by', 'Staff', 'Cancelled by', 'Reason'], all.map(b => [`${b.fy}/${b.number}`, b.created_at.replace('T', ' '), b.type,
      rupees(b.total), b.payments.map(p => p.mode).join('+'), b.user, b.cancelled_by || '', b.cancel_reason || '']));
    case 'stock': return table(['Ingredient', 'Reason', 'Quantity', 'Unit', 'Cost'], db.prepare(`SELECT i.name, m.reason, SUM(m.qty) q, i.unit, SUM(m.cost) c FROM stock_moves m
      JOIN ingredients i ON i.id=m.ingredient_id WHERE substr(m.created_at,1,10) BETWEEN ? AND ? GROUP BY i.id, m.reason ORDER BY i.name`).all(from, to)
      .map(r => [r.name, r.reason, Math.round(r.q * 1000) / 1000, r.unit, rupees(r.c)]));
    case 'customers': return table(['Customer', 'Bills', 'Amount'], group(live.filter(b => b.customer), b => b.customer, (o, b) => { plus(o, 'n', 1); plus(o, 't', b.total); })
      .sort((a, b) => b[1].t - a[1].t).map(([k, o]) => [k, o.n, rupees(o.t)]));
    case 'outlets': return table(['Outlet', 'Bills', 'Amount'], db.prepare(`SELECT outlet, COUNT(*) n, SUM(total) t FROM hq_bills
      WHERE cancelled=0 AND substr(created_at,1,10) BETWEEN ? AND ? GROUP BY outlet`).all(from, to).map(r => [r.outlet, r.n, rupees(r.t)]));
    default: return bad('Unknown report', 404);
  }
}

/** Cells that a spreadsheet would run as a formula are prefixed with a quote. */
export function csv({ columns, rows }) {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  return [columns, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
}

const xml = s => String(s).replace(/[<>&'"]/g, c => `&#${c.charCodeAt(0)};`);

/** Sales vouchers for Tally import. Ledger names: Cash, Card, UPI, Wallet, Points, Sales, CGST, SGST, Round Off. */
export function tallyXml(db, from, to) {
  const names = { cash: 'Cash', card: 'Card', upi: 'UPI', wallet: 'Wallet', points: 'Points' };
  const entry = (ledger, paise, debit) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${ledger}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${rupees(debit ? -paise : paise)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
  const vouchers = bills(db, from, to).filter(b => !b.cancel_reason).map(b => {
    const taxes = calcTaxes(b);
    const sum = k => taxes.reduce((s, t) => s + t[k], 0);
    return `<TALLYMESSAGE><VOUCHER VCHTYPE="Sales" ACTION="Create"><DATE>${b.created_at.slice(0, 10).replaceAll('-', '')}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(`${b.fy}/${b.number}`)}</VOUCHERNUMBER>`
      + b.payments.map(p => entry(names[p.mode], p.amount, true)).join('')
      + entry('Sales', sum('taxable'), false) + entry('CGST', sum('cgst'), false) + entry('SGST', sum('sgst'), false)
      + (b.round_off ? entry('Round Off', b.round_off, false) : '')
      + '</VOUCHER></TALLYMESSAGE>';
  });
  return `<?xml version="1.0" encoding="UTF-8"?><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>${vouchers.join('')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}
