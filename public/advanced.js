// The owner's Advanced view, laid out as in prototypes/cn-360b and filled from the records.
import { h, rs } from './common.js';
import { CHARTS, debrief } from './widgets.js';

export const RANGES = [['today', 'Today'], ['week', '7 days'], ['days30', '30 days'], ['month', 'This month']];
const open = new Set(); // the sections being read stay open through refreshes

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...children) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children.flat(3).filter(c => c != null && c !== false));
  return el;
};
const when = (date, options = { day: 'numeric', month: 'short' }) => new Date(`${date.slice(0, 10)}T12:00`).toLocaleDateString('en-IN', options);
const at = stamp => `${when(stamp)}, ${stamp.slice(11, 16)}`;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// one line with the ground under it shaded; control points sit level with each end, so the curve never overshoots
function line(data) {
  const W = 600, H = 190, left = 72, base = 162;
  const top = Math.max(1, ...data.map(d => d.value)), step = (W - left - 14) / Math.max(1, data.length - 1);
  const xy = data.map((d, i) => [left + i * step, base - (d.value / top) * (base - 28)]);
  const peak = data.findIndex(d => d.value === top); // the best point says its figure
  const path = xy.map(([x, y], i) => (i ? `C${x - step / 2} ${xy[i - 1][1]} ${x - step / 2} ${y} ${x} ${y}` : `M${x} ${y}`)).join(' ');
  const skip = Math.ceil(data.length / (matchMedia('(max-width: 850px)').matches ? 4 : 7));
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'line', role: 'img', 'aria-label': data.map(d => `${d.label} ${d.text}`).join(', ') },
    [0, 0.25, 0.5, 0.75, 1].map(f => { const y = base - f * (base - 28); return [svg('line', { x1: left, x2: W - 8, y1: y, y2: y, class: 'gridline' }), svg('text', { x: left - 8, y: y + 4, 'text-anchor': 'end' }, `₹${Math.round((top * f) / 100).toLocaleString('en-IN')}`)]; }),
    data.length > 1 && svg('path', { d: `${path} L${xy.at(-1)[0]} ${base} L${left} ${base} Z`, class: 'area' }),
    svg('path', { d: path, class: 'stroke' }),
    xy.map(([x, y], i) => svg('circle', { cx: x, cy: y, r: i === peak ? 6 : data.length > 14 ? 2.5 : 4.5, class: i === peak ? 'peak' : '' }, svg('title', {}, `${data[i].label}: ${data[i].text}`))),
    peak >= 0 && svg('text', { x: xy[peak][0], y: xy[peak][1] - 12, class: 'peak', 'text-anchor': peak === 0 ? 'start' : peak === data.length - 1 ? 'end' : 'middle' }, data[peak].text),
    data.map((d, i) => (i % skip === 0 ? svg('text', { x: xy[i][0], y: H - 8, 'text-anchor': i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle' }, d.label) : null)));
}

const chartCard = (title, note, chart, rows, empty) => h('div', { class: 'card chartCard' },
  h('div', { class: 'row' }, h('h2', { class: 'grow' }, title), h('small', { class: 'muted' }, note)),
  rows.some(r => r.value) ? chart : h('p', { class: 'muted' }, empty));

export function advancedView(a, icon, ask) {
  const points = a.points.map(p => ({ label: p.date ? when(p.date) : p.at, value: p.amount, text: rs(p.amount) }));
  const mix = a.mix.map(m => ({ label: { upi: 'UPI', cash: 'Cash', card: 'Card' }[m.mode], value: Math.max(0, m.amount), text: rs(m.amount) }));
  const hours = a.byTime.map((n, i) => ({ label: `${String(i * 4).padStart(2, '0')}h`, value: n, text: String(n), mark: n === Math.max(...a.byTime) && n > 0 }));
  const top = a.top.map(t => ({ label: t.name, value: t.qty, text: String(t.qty) }));
  const days = a.span === 1 ? 'today' : `${a.span} days`;
  const change = a.previous ? Math.round(((a.collections.amount - a.previous) / a.previous) * 1000) / 10 : null;
  const versus = change === null ? 'Nothing was collected in the period before.'
    : `${Math.abs(change)}% ${change < 0 ? 'below' : 'above'} the ${a.span === 1 ? 'day' : `${a.span} days`} before (${rs(a.previous)}). Today is still in progress.`;

  const tile = (tone, ico, label, value, note, href) => h(href ? 'a' : 'div', { class: `dailyMetric tone${tone}`, href, id: `adv-${tone}` },
    h('span', {}, h('i', {}, icon(ico)), label, href && icon('Arrow')), h('strong', {}, value), h('small', {}, note));
  const point = (ico, title, text, href) => h('a', { class: 'point', href }, icon(ico), h('span', {}, h('b', {}, title), h('small', {}, text)), icon('Arrow'));
  const body = h('div', { class: 'points' },
    h('p', { class: 'kicker' }, `${days} · collections`), h('strong', {}, rs(a.collections.amount)), h('p', {}, versus),
    point('Orders', 'Sales & expenses', `${rs(a.billed)} billed, ${rs(a.spent)} spent.`, '#reports'),
    point('Customer Dues', 'Open balances · now', a.due.bills ? `${rs(a.due.amount)} across ${count(a.due.bills, 'bill')}. Oldest from ${when(a.due.oldest)}.` : 'Nothing is owed.', '#dues'),
    point('Inventory', 'Stock · now', a.low.length ? `${a.low[0].name} is the lowest. ${a.low.length - 1} more below the warning level.` : 'Nothing is below its warning level.', '#stock'),
    point('Reports', 'Review activity', a.reversed ? `${count(a.reversed, 'reversal or cancelled bill', 'reversals or cancelled bills')} in this period.` : 'No reversals or cancelled bills.', '#bills'),
    point('Customers', 'Returning guests', a.guests.identified ? `${a.guests.returning} of ${a.guests.identified} named customers came back more than once.` : 'No named customers in this period.', '#customers'));

  const section = (id, title, badge, ...content) => h('details', { id: `sec-${id}`, class: 'card more', open: open.has(id), ontoggle: e => open[e.target.open ? 'add' : 'delete'](id) },
    h('summary', {}, h('b', {}, title), h('span', { class: 'badge' }, badge)), content);
  const rows = (list, empty) => (list.length ? h('ul', { class: 'lines' }, list.map(([name, note, value]) => h('li', {}, h('span', {}, h('b', {}, name), note && h('small', {}, note)), h('strong', {}, value)))) : h('p', { class: 'muted' }, empty));
  const p = a.pnl;

  return [
    h('div', { class: 'row ranges' },
      h('div', { class: 'segments', role: 'group', 'aria-label': 'Period' }, RANGES.map(([key, label]) => h('button', { id: `range-${key}`, 'aria-pressed': String(a.range === key), class: a.range === key ? 'on' : '', onclick: () => ask.range(key) }, label))),
      h('span', { class: 'grow' }), h('span', { class: 'datestamp' }, icon('Date'), when(a.to, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))),
    h('div', { class: 'daily four' },
      tile(0, 'Sales', 'Collections', rs(a.collections.amount), count(a.collections.receipts, 'receipt'), '#reports'),
      tile(1, 'Orders', 'Billed orders', String(a.orders), `${count(a.items, 'item')} sold`, '#bills'),
      tile(2, 'Expenses', 'Expenses', rs(a.spent), 'View expense log', '#expenses'),
      tile(3, 'Time', 'Seat to bill', `${a.seat.minutes} min`, count(a.seat.orders, 'dine-in order'))),
    h('div', { class: 'advancedGrid' },
      h('section', {},
        chartCard('Collections', a.span === 1 ? 'Hourly · ₹' : 'Daily · ₹', line(points), points, 'Nothing collected in this period.'),
        h('div', { class: 'pair' },
          chartCard('Payment mix', count(a.mix.reduce((s, m) => s + m.count, 0), 'payment'), CHARTS.ring(mix, rs(a.collections.amount)), mix, 'No payments yet.'),
          chartCard('Orders by time', 'Four-hour intervals', CHARTS.bars(hours), hours, 'No bills yet.')),
        chartCard('Top sellers', 'Units', CHARTS.ranks(top), top, 'Nothing sold yet.')),
      debrief([], ask.claude, { mark: icon('Spark'), body })),
    h('div', { class: 'row chips' }, [['#expenses', 'Expenses'], ['#dues', 'Customer dues'], ['#reports', 'Books and reports'], ['#bills', 'Cancelled bills']].map(([href, label]) => h('a', { class: 'soft', href }, label))),
    section('pnl', 'Profit & loss', `${rs(p.profit)} net`,
      rows([['Sales before tax', 'Billed in this period, credit included, no-charge left out', rs(p.revenue)], ['Expenses', 'Paid from the drawer', rs(p.spent)], ['Stock bought', 'Paid to vendors', rs(p.bought)], ['Provisional profit', null, rs(p.profit)]]),
      h('p', { class: 'muted' }, 'Money paid out is what is recorded here. No inventory adjustment, wages not entered as expenses, depreciation or income tax.')),
    section('turnover', 'Table turnover', `${a.seat.minutes} min`,
      rows(a.turnover.tables.map(t => [`Table ${t.name}`, count(t.orders, 'order'), `${t.minutes} min`]), 'No dine-in bills in this period.'),
      a.turnover.recent.length > 0 && [h('h3', {}, 'Latest'), rows(a.turnover.recent.map(r => [`Table ${r.table} · ${at(r.at)}`, r.dishes, `${r.minutes} min`]), '')]),
    section('menu', 'Menu performance', count(a.menu.length, 'item'), rows(a.menu.map(m => [m.name, null, `${m.qty} sold`]), 'Nothing sold in this period.')),
    section('visits', 'Customer visits', `${a.guests.returning} returning`, rows(a.visits.map(v => [v.name, null, count(v.visits, 'visit')]), 'No customer came back in this period.')),
    section('stock', 'Stock reminders', `${a.low.length} low`,
      rows(a.low.map(i => [i.name, `Warns at ${i.low_at} ${i.unit}`, `${Math.round(i.stock * 1000) / 1000} ${i.unit}`]), 'Nothing is running low.'),
      h('a', { class: 'soft', href: '#stock' }, 'Open the pantry')),
    section('fixes', 'Corrections & cancellations', count(a.cancelled.length + a.removed.length, 'entry', 'entries'),
      rows([...a.cancelled.map(c => [`Bill ${c.fy}/${c.number} cancelled`, `${at(c.created_at)} · ${c.user} · ${c.reason}`, rs(c.total)]),
        ...a.removed.map(r => [`${r.qty} × ${r.line} taken off`, `${at(r.created_at)} · ${r.user}${r.reason ? ` · ${r.reason}` : ''}`, ''])], 'Nothing was cancelled.')),
    section('shifts', 'Shift history', count(a.shifts.length, 'shift'),
      rows(a.shifts.map(s => [`${at(s.closed_at)} · ${s.closed_by}`, s.note, s.counted === s.expected ? `${rs(s.counted)} matched` : `${rs(Math.abs(s.counted - s.expected))} ${s.counted < s.expected ? 'short' : 'over'}`]), 'No shift closed in this period.')),
  ];
}
