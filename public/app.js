// Staff screens: sell, kitchen, bills, stock, customers, bookings, reports, manage, settings.
import { $, h, api as send, screenReads, rs, paise, qr, toast, run, ask, chooseItem, printNode, receipt, newId, freshness, paid } from './common.js';

let me, poll;
const { api, leave } = screenReads(send);
const main = h('main');
const opts = (rows, label = r => r.name) => rows.map(r => ({ value: r.id, label: label(r) }));
const table = (head, rows) => h('div', { class: 'scroll' }, h('table', {},
  h('thead', {}, h('tr', {}, head.map(c => h('th', {}, c)))),
  h('tbody', {}, rows.length ? rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))) : h('tr', {}, h('td', { colspan: head.length, class: 'muted' }, 'Nothing here yet')))));
const today = () => new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const show = (...nodes) => {
  const list = nodes.flat(9).filter(Boolean);
  if (list[0]?.tagName === 'H1') list[0] = h('div', { class: 'heading' }, list[0], h('span', { class: 'datestamp' }, icon('Date'), today()));
  main.replaceChildren(...list);
};
// a failed refresh is shown on screen; an ended session goes back to sign-in instead of showing old orders
const every = (ms, fn) => {
  poll = setInterval(() => !document.querySelector('dialog') && !document.hidden && fn().then(() => freshness(true), e => (e.status === 401 ? signIn() : freshness(false))), ms);
};
const MONEY_MODE = { name: 'mode', label: 'Paid by', type: 'select', value: 'cash', options: [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }] };
const day = (offset = 0) => new Date(Date.now() + offset * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
// QR codes and e-bill links are opened on other phones, where "localhost" means the phone itself
const linkBase = () => (me.settings.public_url || (/^(localhost|127\.|\[::1\])/.test(location.hostname) && me.lan) || location.origin).replace(/\/$/, '');
const eBill = uid => `${linkBase()}/bill/${uid}`;
const whatsapp = (phone, message) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(message)}`;

/* ---------- sign in ---------- */
async function signIn() {
  clearInterval(poll);
  freshness(true);
  const boot = await send('/api/boot'); // sign-in is not a screen that can be left
  const fields = boot.setup
    ? [['restaurant', 'Restaurant name'], ['name', 'Your name'], ['pin', 'Choose a PIN (4 to 8 digits)', 'password']]
    : [['pin', 'PIN', 'password']];
  const inputs = fields.map(([name, label, type]) => h('label', {}, label, h('input', { name, type: type || 'text', required: true,
    inputmode: type ? 'numeric' : null, maxlength: type ? 8 : null, value: name === 'restaurant' && boot.name !== 'Tiffin' ? boot.name : '' })));
  const pin = inputs.at(-1).querySelector('input');
  document.body.classList.remove('crew');
  pin.placeholder = '○○○○';
  // one button per person; the chosen id travels in the hidden field
  const who = h('input', { type: 'hidden', name: 'user_id', value: boot.users[0]?.id ?? '' });
  const people = boot.users.map((u, i) => h('button', { type: 'button', 'aria-pressed': String(!i), onclick: e => {
    who.value = u.id; pin.value = '';
    for (const b of people) b.setAttribute('aria-pressed', String(b === e.currentTarget));
  } }, u.name));
  const key = (text, label, press) => h('button', { type: 'button', 'aria-label': label, onclick: () => { pin.value = press(pin.value).slice(0, 8); } }, text);
  const keypad = h('div', { class: 'keypad' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => key(n, `${n}`, v => v + n)),
    key('Clear', 'Clear', () => ''), key(0, '0', v => `${v}0`), key('⌫', 'Delete last digit', v => v.slice(0, -1)));
  document.body.replaceChildren(h('main', { class: 'login' },
    h('div', { class: 'art' },
      h('div', { class: 'brand' }, h('img', { src: '/bean.svg', alt: '' }), boot.name),
      h('img', { class: 'poster', src: '/cafe-art.svg', alt: '' })),
    h('form', { class: 'entry', onsubmit: run(async e => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      if (boot.setup) await api('/api/setup', body);
      else await api('/api/login', body);
      boot.setup ? signIn() : start();
    }) },
      h('span', { class: 'kicker' }, boot.setup ? 'First run' : 'Café workspace'),
      h('h1', {}, boot.setup ? 'Set up your restaurant' : 'Welcome back'),
      !boot.setup && [h('p', { class: 'muted' }, 'Choose who you are and enter your PIN.'), who, h('div', { class: 'people' }, people)],
      inputs, !boot.setup && keypad,
      h('button', { class: 'primary' }, boot.setup ? 'Create owner account' : 'Sign in'))));
}

/* ---------- kitchen slips ---------- */
// printed from the counter; a waiter's phone has no printer, so its orders show on the kitchen screen
function slip(title, order, lines) {
  if (!lines.length || me.role === 'captain') return;
  printNode(h('div', { class: 'receipt' }, h('h3', {}, title),
    h('p', {}, order.table_name ? `Table ${order.table_name}` : `${order.type} · token ${order.token}`),
    order.note && h('p', {}, h('b', {}, order.note)),
    h('table', {}, lines.map(l => h('tr', {}, h('td', {}, `${l.qty} × ${l.name}`, l.note && h('div', {}, l.note)))))));
}
const printKot = (order, kot) => kot?.kot && slip(`KOT ${kot.kot}`, order, kot.lines);

/* ---------- table board ---------- */
let pick = null; // the table or order that Sell should open on
const openSell = choice => { pick = choice; location.hash = '#sell'; };
const STATUS = { waiting: 'Needs approval', ready: 'Ready', new: 'Not sent', preparing: 'Preparing', served: 'To pay', seated: 'Seated' };
const place = c => (c.table_name ? `Table ${c.table_name}` : `${c.type === 'delivery' ? 'Delivery' : 'Token'} ${c.token}`);
// a screen that redraws itself must not throw the keyboard user back to the top
const keepFocus = draw => { const id = document.activeElement?.id; draw(); if (id) document.getElementById(id)?.focus(); };

function shiftBar(shift, after) {
  const gap = s => (s.counted === s.expected ? 'matched' : `${rs(Math.abs(s.counted - s.expected))} ${s.counted < s.expected ? 'short' : 'over'}`);
  const start = run(async () => {
    const v = await ask('Open a shift', [{ name: 'opening', label: 'Cash in the drawer now ₹', type: 'number', required: true }], 'Open shift');
    if (v) { await api('/api/shift/open', { opening: paise(v.opening) }); await after(); }
  });
  const close = run(async () => {
    const v = await ask('Close the shift', [{ name: 'counted', label: 'Cash counted in the drawer ₹', type: 'number', required: true }, { name: 'note', label: 'Note (optional)' }], 'Close shift',
      h('p', { class: 'muted' }, 'Count first. What should be there is shown after you save.'));
    if (!v) return;
    const { last } = await api('/api/shift/close', { counted: paise(v.counted), note: v.note });
    toast(`Drawer ${gap(last)}: ${rs(last.counted)} counted, ${rs(last.expected)} expected`, last.counted !== last.expected);
    await after();
  });
  const { open, last } = shift;
  return h('div', { class: 'card row' },
    h('div', { class: 'grow' }, h('b', {}, open ? `Shift open since ${open.opened_at.slice(11, 16)}` : 'No shift open'),
      h('div', { class: 'muted' }, open ? `${open.opened_by} started with ${rs(open.opening)}`
        : last ? `Last count by ${last.closed_by}: ${rs(last.counted)} counted, ${rs(last.expected)} expected, ${gap(last)}${last.note ? `. Note: ${last.note}` : ''}`
        : 'Open a shift to check the drawer at the end of the day.')),
    h('button', { id: 'shift', class: open ? '' : 'primary', onclick: open ? close : start }, open ? 'Close shift' : 'Open shift'));
}

async function floorPage() {
  let filter = 'all', data, seen = '';
  let tab = 'tables';
  const paint = () => keepFocus(() => {
    const [{ tables, queue }, calls, shift] = data;
    const occupied = tables.filter(t => t.order).length;
    const jobs = queue.filter(c => filter === 'all' || c.status === filter);
    const ready = queue.filter(c => c.status === 'ready').length;
    show(h('h1', {}, 'Table service'),
      calls.length > 0 && h('div', { class: 'row' }, calls.map(c => h('button', { id: `call-${c.id}`, class: 'on', onclick: run(async () => { await api(`/api/calls/${c.id}/done`, {}); await draw(); }) }, `Table ${c.table_name}: ${c.reason} ✓`))),
      h('div', { class: 'boardTabs' }, [['tables', 'Tables'], ['queue', `Queue · ${ready} ready`]].map(([k, label]) =>
        h('button', { id: `tab-${k}`, class: tab === k ? 'on' : '', 'aria-pressed': String(tab === k), onclick: () => { tab = k; paint(); } }, label))),
      h('div', { class: `serviceLayout show-${tab}` },
        h('section', {},
          h('div', { class: 'boardLead' }, h('div', { class: 'grow' }, h('h2', {}, 'Dining room'), h('small', {}, `${occupied} occupied · ${tables.length - occupied} available`)),
            h('button', { id: 'takeaway', class: 'primary', onclick: () => openSell({ type: 'takeaway' }) }, icon('Bag'), 'New takeaway')),
          h('div', { class: 'seatGrid' }, tables.map(t => {
            const status = t.order?.status || (t.waiting ? 'waiting' : 'free');
            return h('button', { id: `seat-${t.id}`, class: 'seat', 'data-status': status, onclick: () => openSell({ type: 'dine', table_id: t.id }) },
              h('span', { class: 'top' }, h('span', { class: 'tableNo' }, `Table ${t.name}`), h('span', { class: 'elapsed' }, t.order ? `${t.order.minutes} min` : icon('Plus'))),
              h('span', { class: 'midSeat' }, t.order ? [h('strong', {}, rs(t.order.total)), h('small', {}, `${t.order.items} ${t.order.items === 1 ? 'item' : 'items'}`)] : [icon('Tables'), h('small', {}, `${t.seats} seats`)]),
              h('span', { class: 'state' }, h('i'), status === 'free' ? 'Available' : STATUS[status]));
          })),
          !tables.length && h('p', { class: 'muted' }, 'No tables yet. Add them under Manage.'),
          shift && shiftBar(shift, draw),
          me.role === 'cashier' && h('div', { class: 'row' }, h('button', { id: 'spend', class: 'soft', onclick: newExpense(draw) }, 'Add expense'),
            h('a', { id: 'to-dues', class: 'soft', href: '#dues' }, 'Customer dues'), h('a', { id: 'to-bills', class: 'soft', href: '#bills' }, 'Recent bills'))),
        h('aside', { class: 'card', 'aria-label': 'Service queue' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Service queue'), h('span', { class: 'badge' }, `${ready} ready`)),
          h('div', { class: 'row' }, ['all', 'waiting', 'ready', 'new', 'preparing'].map(k => h('button', { id: `filter-${k}`, class: filter === k ? 'on' : '', 'aria-pressed': String(filter === k), onclick: () => { filter = k; paint(); } },
            `${k === 'all' ? 'All' : STATUS[k]} (${k === 'all' ? queue.length : queue.filter(c => c.status === k).length})`))),
          jobs.map(c => h('div', { class: 'job', 'data-status': c.status },
            h('div', { class: 'top' }, h('b', {}, place(c), c.customer && ` · ${c.customer}`), h('span', { class: 'state' }, h('i'), STATUS[c.status]), h('small', {}, `${c.minutes} min`)),
            h('p', {}, c.dishes.join(' · ')), c.note && h('p', { class: 'hint' }, c.note),
            h('div', { class: 'row end' },
              h('button', { id: `open-${c.order_id}`, class: 'soft', onclick: () => openSell(c) }, c.status === 'waiting' ? 'Review' : 'Open order'),
              c.status === 'ready' && h('button', { id: `served-${c.order_id}`, class: 'go', onclick: run(async () => { for (const id of c.ready) await api(`/api/lines/${id}/status`, { status: 'served' }); await draw(); }) }, 'Mark served')))),
          !jobs.length && h('p', { class: 'muted' }, 'Nothing here.'))));
  });
  const draw = async () => {
    data = await Promise.all([api('/api/floor'), api('/api/calls'), me.role === 'captain' ? null : api('/api/shift')]);
    const next = JSON.stringify(data);
    if (next !== seen) { seen = next; paint(); }
  };
  await draw();
  every(5000, draw);
}

/* ---------- owner overview ---------- */
const newExpense = after => run(async () => {
  const v = await ask('New expense', [{ name: 'note', label: 'What for', required: true }, { name: 'amount', label: 'Amount ₹', type: 'number', required: true }]);
  if (v) { await api('/api/expenses', { note: v.note, amount: paise(v.amount) }); await after(); }
});

/* ---------- icons, drawn as in prototypes/cn-360b ---------- */
const ICONS = {
  'Bars': 'M3 6h18M3 12h18M3 18h18',
  'Overview': 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  'Tables': 'M2 9h20v3H2zM5 12l-1 9M19 12l1 9M7 9V5q0-2 2-2h6q2 0 2 2v4M6 16h12',
  'Kitchen': 'M7 14a5 5 0 0 1 0-10 6 6 0 0 1 10 0 5 5 0 0 1 0 10v7H7zM7 17h10',
  'Orders': 'M5 3h14v19l-3.5-2-3.5 2-3.5-2L5 22zM9 8h6M9 12h6M9 16h3',
  'Customers': 'M14 20v-2a6 5 0 0 0-12 0v2M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4a4 4 0 0 1 0 7M17 14q5 0 5 6',
  'Customer Dues': 'M16 21H2v-2a7 6 0 0 1 14 0zM13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 5h6M16 8h6M17 5q7 3 0 6l4 4',
  'Inventory': 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5V13',
  'Reports': 'M3 3v18h18M8 16v-5M13 16V5M18 16V8',
  'Menu': 'M3 8h14v5q0 5-5 5H8q-5 0-5-5zM17 9h2a3 3 0 0 1 0 6h-2M2 21h17M7 2v2M12 2v2',
  'Settings': 'M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  'Bag': 'M5 7h14l2 14H3zM9 10V5a3 3 0 0 1 6 0v5',
  'Date': 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  'Time': 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  'Sales': 'M6 4h12M6 9h12M6 4h4a5 5 0 0 1 0 10H6l8 7',
  'Expenses': 'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12q0 2 2 2h15V8M21 12h-5a2 2 0 0 0 0 4h5z',
  'Spark': 'M10 4q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9M19 1v6m-3-3h6',
  'Arrow': 'M5 19 19 5M6 5h13v13',
  'Plus': 'M5 12h14M12 5v14',
  'Back': 'M20 12H4m7-7-7 7 7 7',
  'Home': 'M3 10l9-8 9 8v11h-6v-7H9v7H3z',
  'Lock': 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
};
const icon = name => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
};

/* ---------- menu drawings, copied from prototypes/cn-360b ---------- */
const DRINKS = ['Black coffee', 'Hot white', 'Latte', 'Vietnamese', 'Too Ice', 'Teas', 'Juice', 'Manual brews', 'Creamy soda', 'Tonics', 'Mojito', 'Cold brew', 'Iced tea', 'Frappes', 'Basil & sea seed', 'Fruit popup', 'Mocktails', 'Boba', 'Shakes', 'Hot chocolate', 'Affogato', 'Drink extras'];
const HOT = ['Black coffee', 'Hot white', 'Latte', 'Manual brews', 'Teas', 'Hot chocolate'];
const drawing = (group, i) => group==='Coffee'?`<ellipse cx="50" cy="64" rx="40" ry="8" fill="#fff9e9"/><path d="M73 28q28-6 15 14-7 8-18 5" stroke="#fff9e9" stroke-width="7" fill="none"/><path fill="#fff9e9" d="M18 24q0 40 30 40t30-40z"/><ellipse cx="48" cy="24" rx="30" ry="10" fill="white"/><ellipse cx="48" cy="24" rx="26" ry="8" fill="${['#592918','#7b4024','#a25736','#c17b3e'][i]}"/><path d="M48 29q-24-11-7-9l7 3 8-3q15-1-8 9" fill="#ffefcf"/>`:group==='Cold'?`<path d="M51 28l9-24h21" fill="none" stroke="#584366" stroke-width="4"/><path d="M26 18h48l-7 55H33z" fill="white"/><path d="M30 27h40l-6 43H36z" fill="${['#8f4a29','#cb8d5b','#ffb530','#29967b'][i]}"/><path fill="#ffffff80" d="M36 30h12v12H36zM50 44h12v12H50zM53 29h11v11H53z"/>`:group==='Kitchen'?`<path d="M8 50l53-26 32 22-52 25Z" fill="#ac5124"/><path d="M8 43l53-26 32 22-52 25Z" fill="#67a648"/><path d="M8 37l53-26 32 22-52 25Z" fill="#f49c35"/><path d="M8 32l53-26 32 22-52 25Z" fill="#ffe5a7"/>`:group==='Bakery'?`<path d="M10 29l51-17 29 13v26L36 69 10 55Z" fill="#a55c34"/><path d="M10 29l51-17 29 13-54 18Z" fill="${i===1?'#723427':'#ffc578'}"/><path d="M36 43v26L10 55V29Z" fill="#7c3826"/><path d="M27 26l39 6m-23-12 34 6" stroke="#ffe9ae" stroke-width="3"/>`:null;
const art = (item, category) => {
  if (item.photo) return h('span', { class: `itemArt tone${item.id % 4}` }, h('img', { src: item.photo, alt: '' }));
  const group = DRINKS.includes(category) ? (HOT.includes(category) ? 'Coffee' : 'Cold') : ['Pancakes', 'Bun'].includes(category) ? 'Bakery' : 'Kitchen';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">${drawing(group, item.id % 4)}</svg>`;
  return h('span', { class: `itemArt tone${item.id % 4}` }, h('img', { src: `data:image/svg+xml,${encodeURIComponent(svg)}`, alt: '' }));
};

async function overviewPage() {
  let seen = '';
  const paint = (o, floor) => keepFocus(() => {
    const max = Math.max(1, ...o.week.map(d => d.total));
    const average = Math.round(o.week.slice(0, 6).reduce((s, d) => s + d.total, 0) / 6);
    const date = (d, options) => new Date(`${d}T12:00`).toLocaleDateString('en-IN', options);
    const { cash, upi, card } = o.received;
    const metric = (n, ico, label, value, note, href) => h('a', { id: `metric-${n}`, class: `dailyMetric dm${n}`, href },
      h('span', {}, icon(ico), label, icon('Arrow')), h('strong', {}, value), h('small', {}, note));
    const review = (ico, title, text, mark, href) => h('a', { id: `to-${title}`, class: 'priority', href },
      h('i', {}, icon(ico)), h('span', {}, h('b', {}, title), h('small', {}, text)), mark && h('span', { class: 'badge' }, mark), icon('Arrow'));
    const gap = o.shift.last ? o.shift.last.counted - o.shift.last.expected : 0;
    const drawer = o.shift.open ? `Open since ${o.shift.open.opened_at.slice(11, 16)}` : o.shift.last
      ? `Last count ${gap ? `was ${rs(Math.abs(gap))} ${gap < 0 ? 'short' : 'over'}` : 'matched'}${o.shift.last.note ? `. Note: ${o.shift.last.note}` : ''}` : 'No shift opened yet';
    const top = o.top[0];
    show(h('div', { class: 'todayHead' },
        h('div', {}, h('span', { class: 'kicker' }, `Owner workspace / ${date(o.week[6].date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`), h('h1', {}, `Today at ${me.settings.name}`)),
        h('div', { class: 'row' }, h('button', { id: 'spend', class: 'soft', onclick: newExpense(draw) }, icon('Expenses'), 'Add expense'),
          h('button', { id: 'sell-new', class: 'primary', onclick: () => openSell({ type: 'dine' }) }, icon('Plus'), 'New order'))),
      h('div', { class: 'daily' },
        metric(0, 'Sales', 'Billed sales', rs(o.sales), (o.bills ? `${o.bills} paid ${o.bills === 1 ? 'bill' : 'bills'} · ${rs(o.average)} average` : 'No paid bills yet') + (o.free.bills ? ` · ${o.free.bills} no-charge` : ''), '#bills'),
        metric(1, 'Orders', 'Payments received', rs(cash + upi + card), `Cash ${rs(cash)} · UPI ${rs(upi)} · Card ${rs(card)}`, '#reports'),
        metric(2, 'Expenses', 'Expenses paid', rs(o.spent), 'Paid from the drawer', '#stock')),
      h('div', { class: 'managerGrid' },
        h('section', {},
          h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h2', {}, 'Seven days of sales'), h('small', { class: 'muted' }, 'Bill totals · today is in progress')), h('a', { id: 'to-week', class: 'soft', href: '#reports' }, 'Reports', icon('Arrow'))),
            h('div', { class: 'weekChart', 'aria-hidden': 'true' }, o.week.map((d, i) => h('div', { title: `${d.date}: ${rs(d.total)}, ${d.bills} bills` },
              h('b', {}, rs(d.total)), h('i', { style: `height:${Math.round((d.total / max) * 130)}px` }), h('span', {}, i === 6 ? 'Today' : date(d.date, { weekday: 'short' }))))),
            h('p', { class: 'weekNote' }, 'Previous six days averaged ', h('b', {}, rs(average)), ' per day.'),
            h('details', {}, h('summary', { id: 'week-table' }, 'Show as a table'), table(['Date', 'Bills', 'Sales'], o.week.map(d => [d.date, d.bills, rs(d.total)])))),
          h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h2', {}, 'On the floor'), h('small', { class: 'muted' }, `${o.floor.occupied} of ${o.floor.tables} occupied · ${o.floor.ready} ready · ${o.floor.waiting} waiting for approval`)), h('a', { id: 'to-floor', class: 'soft', href: '#floor' }, 'Open tables')),
            h('div', { class: 'roomStrip' }, floor.tables.map(t => {
              const status = t.order?.status || (t.waiting ? 'waiting' : 'free');
              return h('button', { id: `room-${t.id}`, 'data-status': status, onclick: () => openSell({ type: 'dine', table_id: t.id }) },
                h('b', {}, t.name), h('small', {}, status === 'free' ? 'Free' : STATUS[status]));
            }))),
          h('div', { class: 'card' }, h('h2', {}, 'Selling today'), o.top.length ? table(['Item', 'Sold'], o.top.map(i => [i.name, i.qty])) : h('p', { class: 'muted' }, 'Nothing billed yet today.'))),
        h('section', {},
          h('div', { class: 'card ownerFocus' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Owner debrief'), icon('Spark')),
            h('p', {}, top ? [h('b', {}, top.name), ` leads today with ${top.qty} sold. `] : 'Nothing billed yet today. ', `${o.floor.ready} ${o.floor.ready === 1 ? 'order is' : 'orders are'} ready to serve.`),
            h('small', {}, 'Worked out from today’s records')),
          h('div', { class: 'card attention' }, h('h2', {}, 'Review now'),
            review('Inventory', 'Stock levels', o.low.length ? `Low: ${o.low.join(', ')}` : 'Nothing marked low', o.low.length ? `${o.low.length} low` : '', '#stock'),
            review('Customer Dues', 'Customer dues', o.dues.customers ? `Owed by ${o.dues.customers} ${o.dues.customers === 1 ? 'customer' : 'customers'}` : 'Nothing owed', o.dues.customers ? rs(o.dues.amount) : '', '#dues'),
            review('Sales', 'Cash drawer', drawer, '', '#floor'),
            review('Reports', 'Given away today', `Discounts ${rs(o.discounts)} · ${o.free.bills} no-charge (${rs(o.free.value)}) · ${o.cancelled} cancelled`, '', '#reports')))));
  });
  const draw = async () => {
    const [o, floor] = await Promise.all([api('/api/overview'), api('/api/floor')]);
    const next = JSON.stringify([o, floor.tables.map(t => [t.id, t.order?.status, t.waiting])]);
    if (next !== seen) { seen = next; paint(o, floor); }
  };
  await draw();
  every(15000, draw);
}

/* ---------- sell ---------- */
async function sell() {
  const floor = me.role !== 'captain';
  let menu = await api('/api/menu'), tables = [], orders = [], calls = [];
  let section = '', cat = 0, search = '', type = pick?.type || 'dine', tableId = pick?.table_id || null, orderId = pick?.order_id || null, cart = [], guests = '', byPhone = false;
  pick = null;
  const guest = { name: '', phone: '', address: '' };

  const current = () => orders.find(o => o.status === 'open' && (type === 'dine' ? !!tableId && o.table_id === tableId : o.id === orderId));
  const reload = async () => { [tables, orders, calls] = await Promise.all([api('/api/tables'), api('/api/orders'), api('/api/calls')]); draw(); };

  // whatever was typed about one customer must not carry over to another table or order
  const forget = () => { guests = ''; byPhone = false; Object.assign(guest, { name: '', phone: '', address: '' }); };

  let saving = null, sent = {};
  const send = async () => {
    const existing = current();
    if (!cart.length) return existing;
    if (type === 'dine' && !tableId) throw new Error('Pick a table first');
    const lines = cart.slice();
    const signature = JSON.stringify([type, tableId, orderId, lines]);
    if (sent.signature !== signature) sent = { signature, request: newId() }; // a retry after a lost reply reuses the id
    const order = existing
      ? await api(`/api/orders/${existing.id}/lines`, { lines, request: sent.request })
      : await api('/api/orders', { type, table_id: tableId, ...guest, guests, source: byPhone ? 'phone' : undefined, lines, request: sent.request });
    cart = cart.filter(l => !lines.includes(l));
    sent = {};
    forget();
    orderId = order.id;
    return order;
  };
  // "Send to kitchen", "Bill" and "+ Charge" all save first: they share one save
  const save = () => (saving ||= send().finally(() => { saving = null; }));

  const kitchen = run(async () => {
    const order = await save();
    if (!order) return toast('Add items first', true);
    const kot = await api(`/api/orders/${order.id}/kot`, {});
    toast(kot.kot ? `Sent to kitchen, KOT ${kot.kot}` : 'Nothing new to send');
    printKot(order, kot);
    await reload();
  });

  const pay = run(async () => {
    const order = await save();
    if (!order) return toast('Add items first', true);
    await reload();
    const done = await payDialog(order.id);
    if (done) { orderId = null; tableId = null; }
    await reload();
  });

  const reason = async title => (await ask(title, [{ name: 'reason', label: 'Reason', required: true }], 'Confirm'))?.reason;

  function draw() {
    const order = current();
    const lines = [...(order?.lines || []), ...cart];
    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const categoryOf = new Map(menu.categories.map(c => [c.id, c.name]));
    const drink = i => DRINKS.includes(categoryOf.get(i.category_id));
    const found = menu.items.filter(i => (!section || drink(i) === (section === 'Drinks')) && (!cat || i.category_id === cat) && i.name.toLowerCase().includes(search.toLowerCase()));
    const picks = !section && !cat && !search ? menu.popular.map(id => menu.items.find(i => i.id === id)).filter(Boolean) : [];
    const add = async i => { const l = await chooseItem(i); if (l) { cart.push(l); draw(); } };
    const price = i => (i.variations.length ? `from ${rs(Math.min(...i.variations.map(v => v.price)))}` : rs(i.price));
    const table_ = type === 'dine' && tables.find(t => t.id === tableId);
    const title = type === 'dine' ? (table_ ? `Table ${table_.name}` : 'New order') : type === 'delivery' ? 'Delivery order' : order ? `Takeaway #${order.token}` : 'Takeaway';

    const pending = orders.filter(o => o.status === 'pending').map(o => h('div', { class: 'card' },
      h('b', {}, `${o.source.toUpperCase()} order · ${o.table_name ? `table ${o.table_name}` : `token ${o.token}`}`), ' ', o.customer_name,
      h('div', {}, o.lines.map(l => `${l.qty} × ${l.name}`).join(', ')), o.note && h('div', { class: 'muted' }, o.note),
      h('div', { class: 'row end' },
        h('button', { class: 'danger', onclick: run(async () => { await api(`/api/orders/${o.id}/void`, { reason: 'Rejected' }); await reload(); }) }, 'Reject'),
        h('button', { class: 'primary', onclick: run(async () => {
          const a = await api(`/api/orders/${o.id}/accept`, { lines: o.lines.length }).catch(async e => { await reload(); throw e; });
          printKot(a, a.kot); toast(`Accepted, order ${a.id} sent to kitchen`); await reload();
        }) }, 'Accept'))));
    const called = calls.map(c => h('button', { class: 'on', onclick: run(async () => { await api(`/api/calls/${c.id}/done`, {}); await reload(); }) }, `Table ${c.table_name}: ${c.reason} ✓`));

    const guestField = (key, label) => h('input', { placeholder: label, 'aria-label': label, value: guest[key], oninput: e => { guest[key] = e.target.value; }, onchange: key === 'phone' ? run(async () => {
      const c = await api(`/api/customer?phone=${encodeURIComponent(guest.phone)}`);
      if (c.found) { Object.assign(guest, { name: c.name, address: c.address }); toast(`${c.name}: ${c.points} points, ${rs(c.wallet)} in wallet`); draw(); }
    }) : null });

    const count = lines.reduce((s, l) => s + (l.kot === 0 ? 0 : l.qty), 0);
    const ticket = h('aside', { class: 'card ticket' },
      h('div', { class: 'pick' },
        h('div', { class: 'row' }, ['dine', 'takeaway', 'delivery'].map(t => h('button', { class: type === t ? 'on' : '', onclick: () => { type = t; tableId = orderId = null; forget(); draw(); } }, { dine: 'Dine in', takeaway: 'Takeaway', delivery: 'Delivery' }[t]))),
        type === 'dine'
          ? h('div', {}, h('div', { class: 'tables' }, tables.map(t => h('button', { class: t.id === tableId ? 'on' : t.order_id ? 'busy' : '', onclick: () => { if (tableId && tableId !== t.id) { cart = []; forget(); } tableId = t.id; draw(); } }, t.name))),
            tableId && !order && h('div', { class: 'row' }, h('input', { type: 'number', min: 1, max: 200, placeholder: 'Guests', 'aria-label': 'Number of guests', value: guests, oninput: e => { guests = e.target.value; } })))
          : h('div', {},
            h('div', { class: 'row' }, orders.filter(o => o.type === type && o.status === 'open').map(o => h('button', { class: o.id === orderId ? 'on' : '', onclick: () => { orderId = o.id; cart = []; forget(); draw(); } }, `#${o.token} ${o.customer_name || ''}`)),
              h('button', { onclick: () => { orderId = null; cart = []; forget(); draw(); } }, '+ New')),
            !order && h('div', { class: 'row' }, h('button', { class: byPhone ? 'on' : '', 'aria-pressed': String(byPhone), onclick: () => { byPhone = !byPhone; draw(); } }, 'Phone order'), guestField('phone', 'Phone'), guestField('name', 'Name'), type === 'delivery' && guestField('address', 'Delivery address')))),
      h('h2', {}, 'Order'),
      order?.note && h('p', { class: 'note' }, order.note),
      h('table', {},
        (order?.lines || []).map(l => h('tr', {}, h('td', {}, `${l.qty} × ${l.name}`, ' ', l.kot && floor
          ? h('button', { class: 'badge', 'aria-label': `Print KOT ${l.kot} again`, title: 'Print this kitchen ticket again', onclick: () => slip(`KOT ${l.kot} (copy)`, order, order.lines.filter(x => x.kot === l.kot)) }, `KOT ${l.kot} ⎙`)
          : h('span', { class: 'badge' }, l.kot ? `KOT ${l.kot}` : l.kot === 0 ? 'charge' : 'not sent'), l.note && h('div', { class: 'muted' }, l.note)),
          h('td', { class: 'num' }, rs(l.price * l.qty)),
          h('td', { class: 'num' }, h('button', { class: 'danger', 'aria-label': `Remove ${l.name}`, onclick: run(async () => {
            const why = l.kot != null ? await reason(`Cancel ${l.name}`) : '';
            if (why === undefined) return;
            await api(`/api/orders/${order.id}/lines/${l.id}/cancel`, { reason: why });
            if (l.kot) slip('CANCEL', order, [l]);
            await reload();
          }) }, '×')))),
        cart.map((l, i) => h('tr', {}, h('td', {}, h('b', {}, `${l.qty} × ${l.name}`), l.note && h('div', { class: 'muted' }, l.note)), h('td', { class: 'num' }, rs(l.price * l.qty)),
          h('td', { class: 'num' }, h('button', { 'aria-label': `Remove ${l.name}`, onclick: () => { cart.splice(i, 1); draw(); } }, '×'))))),
      !lines.length && h('p', { class: 'muted' }, 'Tap an item to add it'),
      h('div', { class: 'foot' },
        h('div', { class: 'total' }, h('span', {}, count === 1 ? '1 item · before tax' : `${count} items · before tax`), h('span', {}, rs(subtotal))),
        h('div', { class: 'row' },
          order && h('button', { class: 'danger', onclick: run(async () => {
            const why = await reason('Void this whole order');
            if (!why) return;
            await api(`/api/orders/${order.id}/void`, { reason: why }); slip('CANCEL', order, order.lines.filter(l => l.kot)); cart = []; orderId = null; await reload();
          }) }, 'Void'),
          floor && (order || cart.length > 0) && h('button', { onclick: run(async () => {
            const target = await save();
            const v = await ask('Add a charge', [{ name: 'label', label: 'Charge for', value: type === 'delivery' ? 'Delivery charge' : 'Packing charge', required: true },
              { name: 'amount', label: 'Amount before tax ₹', type: 'number', required: true }, { name: 'tax_rate', label: 'GST %', type: 'number', value: 5, required: true }], 'Add');
            if (v) await api(`/api/orders/${target.id}/charge`, { label: v.label, amount: paise(v.amount), tax_rate: Number(v.tax_rate) });
            await reload();
          }) }, '+ Charge'),
          h('button', { class: 'grow', onclick: kitchen }, 'Send to kitchen'),
          floor && h('button', { class: 'primary wide', onclick: pay }, 'Create bill'))));

    const focus = document.activeElement?.id;
    const chips = menu.items.some(drink) && menu.items.some(i => !drink(i));
    const categories = menu.categories.filter(c => !section || DRINKS.includes(c.name) === (section === 'Drinks'));
    show(h('h1', {}, title), called.length ? h('div', { class: 'row' }, called) : null, pending,
      h('div', { class: 'sell' },
        h('section', {},
          h('div', { class: 'row searchDock' },
            chips && ['', 'Drinks', 'Food'].map(s => h('button', { id: `section-${s || 'all'}`, class: section === s ? 'on' : '', 'aria-pressed': String(section === s), onclick: () => { section = s; cat = 0; draw(); } }, s || 'All')),
            // past a dozen categories, buttons push the menu off the screen
            menu.categories.length > 12
              ? h('select', { id: 'category', class: 'grow', 'aria-label': 'Menu category', value: cat, onchange: e => { cat = Number(e.target.value); draw(); } },
                [{ id: 0, name: `All categories · ${menu.items.length}` }, ...categories].map(c => h('option', { value: c.id }, c.name)))
              : [{ id: 0, name: 'All items' }, ...categories].map(c => h('button', { class: cat === c.id ? 'on' : '', onclick: () => { cat = c.id; draw(); } }, c.name)),
            h('input', { id: 'search', class: 'wide', placeholder: 'Search menu', 'aria-label': 'Search the menu', value: search, oninput: e => { search = e.target.value; draw(); } })),
          picks.length > 0 && h('div', { class: 'fastItems' }, h('b', {}, 'Quick picks'), h('small', {}, 'Most ordered in the last 80 bills'),
            h('div', { class: 'fastGrid' }, picks.map(i => h('button', { onclick: () => add(i) }, i.name, h('small', {}, price(i)))))),
          h('div', { class: 'items' }, found.map(i => h('button', { class: `item${i.veg ? '' : ' nonveg'}`, onclick: () => add(i) },
            art(i, categoryOf.get(i.category_id)), h('span', {}, i.name), h('b', {}, price(i))))),
          !menu.items.length && h('p', { class: 'muted' }, 'The menu is empty. Add categories and items under Manage.')),
        ticket));
    if (focus === 'search') { const s = $('#search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    if (focus === 'category' || focus?.startsWith('section-')) document.getElementById(focus)?.focus();
  }

  await reload();
  // redraw only when something arrived from elsewhere, so typing is never interrupted
  let seen = '';
  every(5000, async () => {
    const [t, o, c] = await Promise.all([api('/api/tables'), api('/api/orders'), api('/api/calls')]);
    const next = JSON.stringify([t, o, c]);
    const el = document.activeElement; // draw() keeps the search box focused, so only other fields hold it back
    if (next !== seen && (['search', 'category'].includes(el?.id) || !['INPUT', 'SELECT'].includes(el?.tagName))) { seen = next; [tables, orders, calls] = [t, o, c]; draw(); }
  });
}

// after a refusal the same dialog comes back with what was typed, not an empty screen
const alert = message => h('p', { class: 'note', role: 'alert' }, message);
const kept = (fields, typed) => fields.map(f => ({ ...f, value: typed?.[f.name] ?? f.value }));
const fixable = e => { if (![400, 403, 429].includes(e.status)) throw e; return alert(e.message); };

async function payDialog(orderId) {
  let { order, subtotal, total } = await api(`/api/orders/${orderId}`);
  let first, discount = 0, refused = null;
  for (;;) {
    first = await ask(`Bill · ${rs(total)}`, kept([
      { name: 'discount', label: `Discount in ₹ (before tax, up to ${rs(subtotal)})`, type: 'number', value: 0 },
      { name: 'phone', label: 'Customer phone (for loyalty, e-bill and pay later)', value: order.customer_phone || '' }, { name: 'name', label: 'Customer name', value: order.customer_name || '' },
      { name: 'nc', label: 'No charge (complimentary)', type: 'checkbox' },
    ], first), 'Next', refused);
    if (!first) return null;
    if (first.nc) break;
    discount = paise(first.discount);
    try {
      const after = (await api(`/api/orders/${orderId}?discount=${discount}`)).total;
      if (!discount || after) { total = after; break; }
      refused = alert('To give it free, tick No charge.');
    } catch (e) { refused = fixable(e); }
  }
  const save = body => api(`/api/orders/${orderId}/bill`, { ...body, phone: first.phone, name: first.name });
  const done = async (bill, note = '') => {
    printKot(order, bill.kot);
    await billDialog(bill.uid, note, first.phone || order.customer_phone);
    return bill;
  };
  if (first.nc) {
    let why = null;
    for (refused = null; ;) {
      why = await ask('No charge bill', [{ name: 'reason', label: 'Why is there no charge?', required: true, value: why?.reason },
        ...(me.role === 'owner' ? [] : [{ name: 'owner_pin', label: 'Owner’s PIN', type: 'password', required: true }])], 'Save bill', refused);
      if (!why) return null;
      try { return done(await save({ nc: true, ...why })); } catch (e) { refused = fixable(e); }
    }
  }
  const phone = first.phone || order.customer_phone;
  const customer = phone ? await api(`/api/customer?phone=${encodeURIComponent(phone)}`) : {};
  const modes = ['cash', 'card', 'upi', ...(customer.wallet ? ['wallet'] : []), ...(customer.points ? ['points'] : []), ...(phone ? ['due'] : [])];
  const upi = me.settings.upi_id && `upi://pay?pa=${encodeURIComponent(me.settings.upi_id)}&pn=${encodeURIComponent(me.settings.name)}&am=${(total / 100).toFixed(2)}&cu=INR`;
  const fields = [
    { name: 'full', label: `Paid ${rs(total)} exactly by`, type: 'select', options: [{ value: '', label: 'Choose…' }, { value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, ...(phone ? [{ value: 'due', label: 'On account, pays later' }] : [])] },
    ...modes.map(m => ({
      name: m, type: 'number',
      label: m === 'due' ? 'Put on account ₹ (pays later)' : m === 'cash' ? 'Cash received' : m === 'wallet' ? `Wallet (has ${rs(customer.wallet)})` : m === 'points' ? `Points in ₹ (has ${rs(customer.points * me.point_value)})` : m.toUpperCase(),
    })),
  ];
  let values, missing = null;
  for (;;) {
    values = await ask(`Take ${rs(total)}`, kept(fields, values), 'Save bill', missing,
      (customer.wallet || customer.points) && ['qr', 'kiosk'].includes(order.source) ? h('p', { class: 'note' }, `The customer typed the number ${phone} themselves. Check it is theirs before using the wallet or points.`) : null,
      h('p', { class: 'muted' }, 'For an exact payment, choose how they paid. For change or a split, fill in the boxes instead.'),
      !phone && h('p', { class: 'muted' }, 'To pay later, press Close, then Bill, and enter the customer’s phone.'),
      upi && h('div', { class: 'center' }, qr(upi), h('div', { class: 'muted' }, 'UPI: check your phone for the money before saving')));
    if (!values) return null;
    const payments = paid(values, modes, total);
    if (!payments) { missing = alert('Not saved. Choose how they paid, or fill in a box.'); continue; }
    const extra = payments.reduce((s, p) => s + p.amount, 0) - total;
    // change handed back while the rest goes on account would leave a debt that was already paid
    if (extra > 0 && payments.some(p => p.mode === 'due')) { missing = alert('Not saved. Together these come to more than the bill. Put only the unpaid part on account.'); continue; }
    const cash = payments.find(p => p.mode === 'cash');
    if (extra > 0 && cash && cash.amount >= extra) cash.amount -= extra;
    try { return done(await save({ discount, payments: payments.filter(p => p.amount > 0) }), extra > 0 ? `Change to give: ${rs(extra)}` : ''); } catch (e) { missing = fixable(e); }
  }
}

async function billDialog(uid, note = '', phone = '') {
  const bill = await api(`/api/public/bill/${uid}`);
  const link = eBill(uid);
  const go = await ask(`Bill ${bill.fy}/${bill.number}`, [], 'Print', note && h('p', { class: 'total' }, note), receipt(bill, bill.restaurant),
    h('p', { class: 'center' }, h('a', { href: link, target: '_blank', rel: 'noopener' }, 'Open e-bill'), ' · ',
      phone && h('a', { href: whatsapp(phone, `Your bill from ${bill.restaurant.name}: ${link}`), target: '_blank', rel: 'noopener' }, 'Send on WhatsApp')));
  if (go) printNode(receipt(bill, bill.restaurant, link));
}

/* ---------- kitchen ---------- */
async function kitchen() {
  const next = { new: 'preparing', preparing: 'ready', ready: 'served' };
  const draw = async () => {
    const lines = await api('/api/kitchen');
    const tickets = Object.values(Object.groupBy(lines, l => `${l.order_id}:${l.kot}`)); // ticket numbers restart each morning
    show(h('h1', {}, 'Kitchen tickets'), h('p', { class: 'muted' }, 'Tap a dish to move it: new → preparing → ready → served.'),
      h('div', { class: 'cards' }, tickets.map(t => {
        const status = t.every(l => l.kitchen === 'ready') ? 'ready' : t.some(l => l.kitchen !== 'new') ? 'preparing' : 'new';
        return h('div', { class: 'job', 'data-status': status },
          h('div', { class: 'top' }, h('b', {}, t[0].table_name ? `Table ${t[0].table_name}` : `Token ${t[0].token}`), h('span', { class: 'state' }, h('i'), { new: 'New', preparing: 'Preparing', ready: 'Ready' }[status])),
          h('small', { class: 'muted' }, `KOT ${t[0].kot} · ${t[0].sent_at.slice(11, 16)} · ${t[0].type}`), t[0].order_note && h('p', { class: 'hint' }, t[0].order_note),
          t.map(l => h('button', { class: `kline ${l.kitchen}`, onclick: run(async () => { await api(`/api/lines/${l.id}/status`, { status: next[l.kitchen] }); await draw(); }) },
            h('b', {}, `${l.qty} × ${l.name}`), l.note && h('div', {}, l.note), h('div', { class: 'muted' }, l.kitchen))));
      })),
      !tickets.length && h('p', {}, 'No tickets waiting.'));
  };
  await draw();
  every(3000, draw);
}

/* ---------- deliveries ---------- */
async function deliveries() {
  const set = (o, status) => run(async () => {
    let rider;
    if (status === 'assigned') {
      const v = await ask(`Rider for token ${o.token}`, [{ name: 'rider', label: 'Rider name', value: o.rider, required: true }], 'Assign');
      if (!v) return;
      rider = v.rider;
    }
    await api(`/api/orders/${o.id}/delivery`, { rider, status });
    await draw();
  });
  const draw = async () => {
    const rows = await api('/api/deliveries');
    show(h('h1', {}, 'Deliveries'), h('div', { class: 'card' }, table(['Token', 'Customer', 'Address', 'Bill', 'Rider', 'Status', ''], rows.map(o => [o.token, `${o.customer_name || ''} ${o.customer_phone || ''}`, o.address,
      o.total == null ? 'not billed' : rs(o.total), o.rider || '—', o.delivery || 'waiting',
      h('div', { class: 'row' }, h('button', { onclick: set(o, 'assigned') }, 'Rider'), h('button', { onclick: set(o, 'out') }, 'Out'), h('button', { onclick: set(o, 'delivered') }, 'Delivered'),
        o.customer_phone && h('a', { href: whatsapp(o.customer_phone, `${me.settings.name}: your order (token ${o.token}) is on the way${o.rider ? ` with ${o.rider}` : ''}.`), target: '_blank', rel: 'noopener' }, 'WhatsApp'))]))));
  };
  await draw();
  every(5000, draw);
}

/* ---------- bills ---------- */
async function bills(date = day()) {
  const rows = await api(`/api/bills?date=${date}`);
  const cancel = b => run(async () => {
    const v = await ask(`Cancel bill ${b.fy}/${b.number}`, [{ name: 'reason', label: 'Reason', required: true }], 'Cancel the bill',
      h('p', { class: 'muted' }, 'The bill stays on record. Its order reopens so you can bill it again.'));
    if (v) { await api(`/api/bills/${b.uid}/cancel`, v); await bills(date); }
  });
  const find = e => { const q = e.target.value.toLowerCase(); for (const r of main.querySelectorAll('.billRow')) r.hidden = !r.firstChild.textContent.toLowerCase().includes(q); };
  show(h('h1', {}, 'Bills'),
    h('div', { class: 'row' }, h('input', { type: 'date', value: date, 'aria-label': 'Date', onchange: e => bills(e.target.value) }),
      h('input', { class: 'grow', placeholder: 'Find bill, customer, table or payment', 'aria-label': 'Find a bill', oninput: find })),
    h('div', { class: 'card' }, rows.map(b => h('div', { class: 'review billRow' },
      h('div', { class: 'grow' }, h('b', {}, [`${b.fy}/${b.number}`, b.table_name ? `Table ${b.table_name}` : b.type, b.customer].filter(Boolean).join(' · ')),
        h('div', { class: 'muted' }, `${b.created_at.slice(11, 16)} · ${b.user} · ${JSON.parse(b.payments).map(p => ({ nc: 'no charge', due: 'on account' })[p.mode] || p.mode).join(', ')}`),
        b.cancel_reason && h('span', { class: 'badge bad' }, `cancelled: ${b.cancel_reason}`)),
      h('b', {}, rs(b.total)),
      h('button', { onclick: run(() => billDialog(b.uid)) }, 'View'),
      me.role === 'owner' && !b.cancel_reason && h('button', { class: 'danger', onclick: cancel(b) }, 'Cancel'))),
    !rows.length && h('p', { class: 'muted' }, 'No bills on this day.')));
}

/* ---------- customer dues ---------- */
const retries = {}; // one id per collection until it is saved, so a lost reply cannot count the money twice

async function duesPage() {
  const { owed, bills, collections } = await api('/api/dues');
  for (const k of Object.keys(retries)) delete retries[k]; // the page now shows what was saved, so anything typed next is new
  const collect = b => run(async () => {
    const v = await ask(`Collect from ${b.name || b.phone}`, [{ name: 'amount', label: `Amount ₹ (owes ${rs(b.owed)})`, type: 'number', value: b.owed / 100, required: true }, MONEY_MODE], 'Record');
    if (!v) return;
    const key = `${b.uid}:${b.owed}:${v.amount}:${v.mode}`;
    await api(`/api/dues/${b.uid}/collect`, { amount: paise(v.amount), mode: v.mode, request: (retries[key] ||= newId()) });
    delete retries[key];
    await duesPage();
  });
  const reverse = c => run(async () => {
    const v = await ask(`Reverse ${rs(c.amount)} from ${c.name}`, [{ name: 'reason', label: 'Reason', required: true }], 'Reverse',
      h('p', { class: 'muted' }, 'Both entries stay on record, and the amount is owed again.'));
    if (v) { await api(`/api/collections/${c.id}/reverse`, v); await duesPage(); }
  });
  show(h('h1', {}, 'Customer Dues'),
      h('div', { class: 'card outstanding' }, h('small', {}, `Outstanding · ${bills.length} open ${bills.length === 1 ? 'bill' : 'bills'}`), h('b', {}, rs(owed))),
    h('div', { class: 'card' }, bills.length ? bills.map(b => h('div', { class: 'review' },
      h('div', { class: 'grow' }, h('b', {}, `${b.name} ${b.phone}`), h('div', { class: 'muted' }, `Bill ${b.fy}/${b.number} · ${b.created_at.slice(0, 10)} · total ${rs(b.total)}`)),
      h('strong', {}, `Owes ${rs(b.owed)}`),
      h('button', { onclick: collect(b) }, 'Collect'), h('button', { onclick: run(() => billDialog(b.uid)) }, 'View'),
      h('a', { href: whatsapp(b.phone, `${me.settings.name}: ${rs(b.owed)} is pending on bill ${b.fy}/${b.number}.`), target: '_blank', rel: 'noopener' }, 'WhatsApp')))
      : h('p', { class: 'muted' }, 'Nobody owes anything. To put a bill on account, give the customer’s phone number when billing.')),
    collections.length > 0 && h('div', { class: 'card' }, h('h2', {}, 'Recent collections'), collections.map(c => h('div', { class: 'review' },
      h('div', { class: 'grow' }, h('b', {}, c.name), h('div', { class: 'muted' }, `Bill ${c.fy}/${c.number} · ${c.created_at.slice(0, 16).replace('T', ' ')} · ${c.mode} · by ${c.user}`)),
      h('strong', {}, rs(c.amount)),
      c.reversed ? h('span', { class: 'badge bad' }, 'reversed') : me.role === 'owner' && h('button', { class: 'danger', onclick: reverse(c) }, 'Reverse')))));
}

/* ---------- stock and expenses ---------- */
async function stockPage() {
  const [items, vendors, expenses, purchases] = await Promise.all([api('/api/stock'), api('/api/e/vendors'), api('/api/expenses'), api('/api/purchases')]);
  const after = fn => run(async () => { if (await fn() !== false) await stockPage(); });
  const goods = p => p.lines.map(l => `${l.qty} ${l.unit} ${l.name}`).join(', ');
  const newOrder = after(async () => {
    const usable = vendors.filter(v => v.active);
    if (!usable.length) { toast('Add a vendor under Manage first', true); return false; }
    const v = await ask('New purchase order', [{ name: 'vendor_id', label: 'Vendor', type: 'select', value: usable[0].id, options: opts(usable) },
      ...items.map(i => ({ name: `q${i.id}`, label: `${i.name} (${i.unit})${i.low ? ', low' : ''}`, type: 'number' }))], 'Create');
    if (!v) return false;
    await api('/api/purchases', { vendor_id: v.vendor_id, lines: items.filter(i => Number(v[`q${i.id}`]) > 0).map(i => ({ ingredient_id: i.id, qty: Number(v[`q${i.id}`]) })) });
  });
  const receive = p => after(async () => {
    const v = await ask(`Received from ${p.vendor}`, [{ name: 'bill_no', label: 'Vendor bill number' }, ...p.lines.map(l => ({ name: `c${l.ingredient_id}`, label: `Amount for ${l.qty} ${l.unit} ${l.name} ₹`, type: 'number' }))], 'Add to stock',
      h('p', { class: 'muted' }, 'No bill yet? Leave the amounts empty and use Enter bill later.'));
    if (!v) return false;
    await api(`/api/purchases/${p.id}/receive`, { bill_no: v.bill_no, costs: Object.fromEntries(p.lines.map(l => [l.ingredient_id, paise(v[`c${l.ingredient_id}`])])) });
  });
  const payVendor = p => after(async () => {
    const v = await ask(`Pay ${p.vendor}`, [{ name: 'amount', label: 'Amount paid ₹', type: 'number', value: (p.amount - p.paid) / 100, required: true }, MONEY_MODE], 'Record');
    if (!v) return false;
    await api(`/api/purchases/${p.id}/pay`, { amount: paise(v.amount), mode: v.mode });
  });
  const enterBill = p => after(async () => {
    const v = await ask(`Bill from ${p.vendor}`, [{ name: 'bill_no', label: 'Vendor bill number', value: p.bill_no }, { name: 'amount', label: 'Bill amount ₹', type: 'number', value: p.amount ? p.amount / 100 : '', required: true }], 'Save');
    if (!v) return false;
    await api(`/api/purchases/${p.id}/bill`, { bill_no: v.bill_no, amount: paise(v.amount) });
  });
  const move = (i, reason) => run(async () => {
    const v = await ask(`${{ purchase: 'Purchase', wastage: 'Wastage', adjust: 'Correction' }[reason]}: ${i.name}`, [
      { name: 'qty', label: `Quantity (${i.unit})${reason === 'adjust' ? ', negative to reduce' : ''}`, type: 'number', required: true },
      ...(reason === 'purchase' ? [{ name: 'cost', label: 'Amount paid in cash ₹', type: 'number' }, { name: 'vendor_id', label: 'Vendor', type: 'select', options: [{ value: '', label: 'None' }, ...opts(vendors)] }] : []),
    ]);
    if (v) { await api('/api/stock/move', { ingredient_id: i.id, reason, qty: Number(v.qty), cost: paise(v.cost), vendor_id: v.vendor_id }); await stockPage(); }
  });
  const low = items.filter(i => i.low);
  show(h('h1', {}, 'Stock'),
    low.length ? h('div', { class: 'card' }, h('b', {}, 'Buy soon: '), low.map(i => i.name).join(', '),
      vendors.filter(v => v.phone).map(v => h('div', {}, h('a', { href: whatsapp(v.phone, `Hello ${v.name}, we need: ${low.map(i => i.name).join(', ')}`), target: '_blank', rel: 'noopener' }, `Order from ${v.name} on WhatsApp`)))) : null,
    h('div', { class: 'card' }, table(['Ingredient', 'In stock', 'Lasts', ''], items.map(i => [i.name,
      h('span', {}, `${Math.round(i.stock * 1000) / 1000} ${i.unit} `, i.low && h('span', { class: 'badge bad' }, 'low')),
      i.days_left == null ? '—' : `about ${i.days_left} days`,
      h('div', { class: 'row' }, h('button', { onclick: move(i, 'purchase') }, 'Purchase'), h('button', { onclick: move(i, 'wastage') }, 'Wastage'), h('button', { onclick: move(i, 'adjust') }, 'Correct'))])),
    h('p', { class: 'muted' }, 'Add ingredients and recipes under Manage. Selling an item deducts its recipe.')),
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Purchase orders'), h('button', { onclick: newOrder }, 'New purchase order')),
      table(['When', 'Vendor', 'Goods', 'Status', 'Bill', 'Amount', 'Still to pay', ''], purchases.map(p => [p.created_at.slice(0, 10), p.vendor, goods(p), p.status, p.bill_no, p.amount ? rs(p.amount) : p.status === 'received' ? h('span', { class: 'badge bad' }, 'bill not entered') : '', p.amount > p.paid ? rs(p.amount - p.paid) : '',
        h('div', { class: 'row' },
          p.status === 'ordered' && p.vendor_phone && h('a', { href: whatsapp(p.vendor_phone, `Order from ${me.settings.name}: ${goods(p)}`), target: '_blank', rel: 'noopener' }, 'WhatsApp'),
          p.status === 'ordered' && h('button', { onclick: receive(p) }, 'Received'),
          p.status === 'ordered' && h('button', { class: 'danger', onclick: after(() => api(`/api/purchases/${p.id}/cancel`, {})) }, 'Cancel'),
          p.status === 'received' && !p.paid && h('button', { onclick: enterBill(p) }, p.amount ? 'Change bill' : 'Enter bill'),
          p.amount > p.paid && h('button', { onclick: payVendor(p) }, 'Pay'))]))),
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Expenses'), h('button', { onclick: newExpense(stockPage) }, 'Add expense')), table(['When', 'What', 'By', 'Amount'], expenses.map(e => [e.created_at.replace('T', ' '), e.note, e.user, rs(e.amount)]))));
}

/* ---------- customers, loyalty, marketing, feedback ---------- */
async function customers(filter = 'all', message = `Hello {name}, we miss you at ${me.settings.name}!`) {
  const [all, feedback] = await Promise.all([api('/api/customers'), api('/api/feedback')]);
  const month = day().slice(5, 7);
  const rows = all.filter(c => filter === 'all' || (filter === 'quiet' ? !c.last_visit || c.last_visit.slice(0, 10) < day(-30) : c.birthday.split('-').at(-2) === month));
  const average = feedback.length ? (feedback.reduce((s, f) => s + f.rating, 0) / feedback.length).toFixed(1) : '—';
  show(h('h1', {}, 'Customers'),
    h('div', { class: 'card' },
      h('div', { class: 'row' }, [['all', 'Everyone'], ['quiet', 'Not seen in 30 days'], ['birthday', 'Birthday this month']].map(([k, l]) => h('button', { class: filter === k ? 'on' : '', onclick: () => customers(k, $('#msg').value) }, l))),
      h('label', {}, 'WhatsApp message ({name} is replaced)', h('input', { id: 'msg', value: message })),
      table(['Name', 'Phone', 'Visits', 'Points', 'Wallet', 'Owes', ''], rows.map(c => [c.name, c.phone, c.visits, c.points, rs(c.wallet), c.owes ? rs(c.owes) : '—',
        h('div', { class: 'row' },
          h('button', { onclick: () => window.open(whatsapp(c.phone, $('#msg').value.replaceAll('{name}', c.name)), '_blank', 'noopener') }, 'WhatsApp'),
          h('button', { onclick: run(async () => {
            const v = await ask(`Add to ${c.name}'s wallet`, [{ name: 'amount', label: 'Amount received ₹', type: 'number', required: true }, MONEY_MODE]);
            if (v) { await api('/api/wallet', { customer_id: c.id, amount: paise(v.amount), mode: v.mode }); await customers(filter, $('#msg').value); }
          }) }, 'Top up'))]))),
    h('div', { class: 'card' }, h('h2', {}, `Feedback · average ${average} of 5`), table(['When', 'Bill', 'Rating', 'Comment'], feedback.map(f => [f.created_at.replace('T', ' '), `${f.fy}/${f.number}`, '★'.repeat(f.rating), f.comment]))));
}

/* ---------- table bookings ---------- */
async function bookings() {
  const [rows, tables] = await Promise.all([api('/api/reservations'), api('/api/tables')]);
  const set = (r, status) => run(async () => {
    let table_id = r.table_id;
    if (status === 'confirmed') {
      const v = await ask('Confirm booking', [{ name: 'table_id', label: 'Table', type: 'select', options: opts(tables, t => `${t.name} (${t.seats} seats)`) }], 'Confirm');
      if (!v) return;
      table_id = v.table_id;
    }
    await api(`/api/reservations/${r.id}`, { status, table_id });
    await bookings();
  });
  show(h('h1', {}, 'Bookings'), h('p', { class: 'muted' }, 'Guests book from your website page at /site.'),
    h('div', { class: 'card' }, table(['When', 'Name', 'Phone', 'Guests', 'Pre-order or request', 'Table', 'Status', ''], rows.map(r => [r.at.replace('T', ' '), r.name, r.phone, r.party, r.note, tables.find(t => t.id === r.table_id)?.name || '—', r.status,
      h('div', { class: 'row' }, h('button', { onclick: set(r, 'confirmed') }, 'Confirm'), h('button', { onclick: set(r, 'seated') }, 'Seated'), h('button', { class: 'danger', onclick: set(r, 'cancelled') }, 'Cancel'),
        h('a', { href: whatsapp(r.phone, `${me.settings.name}: your table for ${r.party} on ${r.at.replace('T', ' at ')} is confirmed.`), target: '_blank', rel: 'noopener' }, 'WhatsApp'))]))));
}

/* ---------- reports ---------- */
async function reports(name = 'summary', from = day(), to = day()) {
  const names = { summary: 'Day summary', bills: 'All bills', items: 'Items sold', categories: 'Categories', daily: 'By date', hourly: 'By hour', staff: 'By staff', types: 'By order type', sources: 'By source', gst: 'GST', ledger_cash: 'Ledger: cash', ledger_upi: 'Ledger: UPI', ledger_card: 'Ledger: card', ledger_due: 'Ledger: customer dues', stock: 'Stock movement', customers: 'Top customers', outlets: 'Outlets (head office)' };
  const data = await api(`/api/report/${name}?from=${from}&to=${to}`);
  const link = q => `/api/report/${q}${q.includes('?') ? '&' : '?'}from=${from}&to=${to}`;
  const answer = h('div');
  show(h('h1', {}, 'Reports'),
    h('div', { class: 'row' },
      h('select', { value: name, 'aria-label': 'Report', onchange: e => reports(e.target.value, from, to) }, Object.entries(names).map(([v, l]) => h('option', { value: v }, l))),
      h('input', { type: 'date', value: from, 'aria-label': 'From', onchange: e => reports(name, e.target.value, to) }),
      h('input', { type: 'date', value: to, 'aria-label': 'To', onchange: e => reports(name, from, e.target.value) }),
      h('a', { href: link(`${name}?format=csv`) }, 'Download CSV'), h('a', { href: link('tally') }, 'Tally XML')),
    h('div', { class: 'card' }, table(data.columns, data.rows)),
    me.role === 'owner' && h('form', { class: 'card', onsubmit: run(async e => {
      e.preventDefault();
      answer.replaceChildren('Thinking…');
      try {
        const r = await api('/api/ask', { question: e.target.q.value });
        const cols = Object.keys(r.rows[0] || {});
        answer.replaceChildren(h('p', {}, r.explanation), table(cols, r.rows.map(row => cols.map(c => row[c]))), h('p', { class: 'muted' }, r.sql));
      } catch (err) { answer.replaceChildren(''); throw err; }
    }) }, h('h2', {}, 'Ask your data'), h('div', { class: 'row' }, h('input', { name: 'q', class: 'grow', required: true, 'aria-label': 'Question', placeholder: 'Which dish sold most on weekends last month?' }), h('button', { class: 'primary' }, 'Ask')), answer));
}

/* ---------- manage menu, tables, staff ---------- */
async function manage(entity = 'items') {
  const [rows, categories, items, ingredients] = await Promise.all([api(`/api/e/${entity}`), api('/api/e/categories'), api('/api/e/items'), api('/api/e/ingredients')]);
  const name = (list, id) => list.find(x => x.id === id)?.name || '—';
  const text = (n, label, extra = {}) => ({ name: n, label, ...extra });
  const money = (n, label) => ({ name: n, label: `${label} ₹`, type: 'number', money: true, required: true });
  const num = (n, label, value = 0) => ({ name: n, label, type: 'number', value, required: true });
  const pick = (n, label, list) => ({ name: n, label, type: 'select', options: opts(list), required: true });
  const active = { name: 'active', label: 'In use', type: 'checkbox', value: 1 };
  const FIELDS = {
    categories: [text('name', 'Name', { required: true }), num('sort', 'Order on screen'), active],
    items: [text('name', 'Name', { required: true }), pick('category_id', 'Category', categories), money('price', 'Price before tax'), num('tax_rate', 'GST %', 5), text('description', 'Description'), { name: 'photo', label: 'Photo', type: 'photo' }, { name: 'remove_photo', label: 'Remove the photo', type: 'checkbox', formOnly: true }, { name: 'veg', label: 'Vegetarian', type: 'checkbox', value: 1 }, active],
    variations: [pick('item_id', 'Item', items), text('name', 'Size name', { required: true }), money('price', 'Price'), active],
    addons: [pick('item_id', 'Item', items), text('name', 'Add-on', { required: true }), money('price', 'Extra price'), active],
    tables: [text('name', 'Table name', { required: true }), num('seats', 'Seats', 4), active],
    ingredients: [text('name', 'Name', { required: true }), text('unit', 'Unit (kg, l, pc)', { required: true }), num('low_at', 'Warn when stock is at or below'), money('cost', 'Cost per unit'), active],
    recipes: [pick('item_id', 'Item', items), pick('ingredient_id', 'Ingredient', ingredients), num('qty', 'Quantity used per item', ''), active],
    vendors: [text('name', 'Name', { required: true }), text('phone', 'Phone'), active],
    customers: [text('name', 'Name', { required: true }), text('phone', 'Phone', { required: true }), text('email', 'Email'), text('address', 'Address'), text('birthday', 'Birthday', { type: 'date' }), text('notes', 'Notes'), active],
    users: [text('name', 'Name', { required: true }), { name: 'role', label: 'Role', type: 'select', value: 'cashier', options: ['owner', 'cashier', 'captain', 'kitchen'].map(v => ({ value: v, label: v })) }, text('pin', 'PIN (leave empty to keep)', { type: 'password' }), active],
  };
  const fields = FIELDS[entity];
  const edit = row => run(async () => {
    const v = await ask(row ? 'Edit' : 'Add', fields.map(f => ({ ...f, value: row && f.name !== 'pin' ? (f.money ? row[f.name] / 100 : row[f.name]) : f.value })));
    if (!v) return;
    for (const f of fields) if (f.money) v[f.name] = paise(v[f.name]);
    if (v.remove_photo) v.photo = '';
    delete v.remove_photo;
    if (!v.pin) delete v.pin;
    await api(row ? `/api/e/${entity}/${row.id}` : `/api/e/${entity}`, v);
    await manage(entity);
  });
  const cell = (row, f) => f.type === 'photo' ? (row[f.name] ? h('img', { class: 'thumb', src: row[f.name], alt: '' }) : '') : f.money ? rs(row[f.name]) : f.type === 'checkbox' ? (row[f.name] ? 'Yes' : 'No')
    : f.name === 'category_id' ? name(categories, row[f.name]) : f.name === 'item_id' ? name(items, row[f.name]) : f.name === 'ingredient_id' ? name(ingredients, row[f.name]) : row[f.name];
  const tableQr = row => {
    const url = `${linkBase()}/order?t=${row.id}&k=${row.key}`;
    return h('button', { onclick: run(async () => {
      const card = () => h('div', { class: 'center' }, h('h2', {}, `Table ${row.name}`), qr(url), h('p', {}, 'Scan to order'));
      if (await ask('Table QR code', [], 'Print', card(), h('p', { class: 'muted' }, url))) printNode(card());
    }) }, 'QR');
  };
  const shown = fields.filter(f => f.name !== 'pin' && !f.formOnly);
  show(h('h1', {}, 'Manage'),
    h('div', { class: 'row' }, Object.keys(FIELDS).map(k => h('button', { class: k === entity ? 'on' : '', onclick: () => manage(k) }, { categories: 'Categories', items: 'Items', variations: 'Sizes', addons: 'Add-ons', tables: 'Tables', ingredients: 'Ingredients', recipes: 'Recipes', vendors: 'Vendors', customers: 'Customers', users: 'Staff' }[k]))),
    h('div', { class: 'card' }, h('div', { class: 'row end' }, h('button', { class: 'primary', onclick: edit(null) }, 'Add')),
      table([...shown.map(f => f.label), ''], rows.map(row => [...shown.map(f => cell(row, f)), h('div', { class: 'row' }, h('button', { onclick: edit(row) }, 'Edit'), entity === 'tables' && tableQr(row), entity === 'tables' && h('button', { onclick: run(async () => {
        if (!await ask(`New QR code for table ${row.name}?`, [], 'Replace it', h('p', {}, 'The printed code on that table stops working. Print the new one.'))) return;
        await api(`/api/tables/${row.id}/newkey`, {});
        await manage(entity);
      }) }, 'New code'))]))));
}

/* ---------- settings ---------- */
async function settings() {
  const [values, log, status] = await Promise.all([api('/api/settings'), api('/api/audit'), api('/api/status')]);
  const when = x => x.at.replace('T', ' ');
  const fields = [['name', 'Restaurant name'], ['address', 'Address'], ['phone', 'Phone'], ['gstin', 'GSTIN'], ['bill_footer', 'Line at the bottom of bills'], ['about', 'About (website)'], ['upi_id', 'UPI ID for payment QR'], ['google_review_url', 'Google review link'], ['public_url', 'Address phones use for QR codes and e-bills (empty = this computer’s Wi-Fi address)'],
    ['loyalty_percent', 'Loyalty: % of each bill given back as points'], ['point_value', 'Value of one point in paise (100 = ₹1)'],
    ['outlet_code', 'Multi-outlet: this outlet’s code'], ['hq_url', 'Multi-outlet: head office address'], ['hq_key', 'Multi-outlet: key to send to head office'], ['hq_receive_key', 'Head office only: key outlets must send'], ['api_key', 'API key for software that sends orders'], ['report_key', 'API key for software that reads reports']];
  show(h('h1', {}, 'Settings'),
    h('form', { class: 'card', onsubmit: run(async e => { e.preventDefault(); await api('/api/settings', Object.fromEntries(new FormData(e.target))); me = await api('/api/me'); toast('Saved'); }) },
      fields.map(([k, l]) => h('label', {}, l, h('input', { name: k, value: values[k], autocomplete: 'off' }))), h('button', { class: 'primary' }, 'Save')),
    h('div', { class: 'card' }, h('h2', {}, 'Backup and head office'),
      h('p', {}, !status.backup ? 'No backup has run yet.' : status.backup.error ? `Backup FAILED on ${when(status.backup)}: ${status.backup.error}` : `Last backup check: ${when(status.backup)}, fine.`),
      status.unsent != null && h('p', {}, `Head office: ${status.unsent} bills waiting to be sent.`, status.sync?.error ? ` Last try ${when(status.sync)} failed: ${status.sync.error}` : status.sync ? ` Last sent ${when(status.sync)}.` : '')),
    h('div', { class: 'card' }, h('h2', {}, 'Screens for other devices'), ['/kiosk|Self-order kiosk', '/tokens|Token display', '/board|Menu board', '/site|Website and booking'].map(x => x.split('|')).map(([url, l]) => h('div', {}, h('a', { href: url, target: '_blank' }, `${l}: ${linkBase()}${url}`)))),
    h('div', { class: 'card' }, h('h2', {}, 'Audit log'), table(['When', 'Who', 'Action', 'Detail'], log.map(a => [a.created_at.replace('T', ' '), a.user, a.action, a.detail]))));
}

/* ---------- shell ---------- */
const PAGES = {
  overview: ['Overview', overviewPage, ['owner'], 'Overview', 'Workspace'], floor: ['Tables', floorPage, ['owner', 'cashier', 'captain'], 'Tables', 'Workspace'],
  sell: ['Sell', sell, ['owner', 'cashier', 'captain'], 'Bag', 'Workspace'], kitchen: ['Kitchen', kitchen, ['owner', 'cashier', 'captain', 'kitchen'], 'Kitchen', 'Workspace'],
  bills: ['Bills', bills, ['owner', 'cashier'], 'Orders', 'Workspace'], customers: ['Customers', customers, ['owner', 'cashier'], 'Customers', 'Workspace'],
  stock: ['Stock', stockPage, ['owner', 'cashier'], 'Inventory', 'Operations'], dues: ['Dues', duesPage, ['owner', 'cashier'], 'Customer Dues', 'Operations'],
  bookings: ['Bookings', bookings, ['owner', 'cashier', 'captain'], 'Date', 'Operations'], delivery: ['Delivery', deliveries, ['owner', 'cashier', 'captain'], 'Time', 'Operations'],
  reports: ['Reports', reports, ['owner', 'cashier'], 'Reports', 'Operations'],
  manage: ['Manage', manage, ['owner'], 'Menu', 'Manage'], settings: ['Settings', settings, ['owner'], 'Settings', 'Manage'],
};

async function route() {
  if (!me) return;
  leave();
  clearInterval(poll);
  freshness(true);
  const allowed = Object.entries(PAGES).filter(([, p]) => p[2].includes(me.role));
  const key = allowed.find(([k]) => `#${k}` === location.hash)?.[0] || allowed[0][0];
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('on', a.hash === `#${key}`);
  for (const p of document.querySelectorAll('[popover]:popover-open')) p.hidePopover();
  document.querySelector('nav a.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); // on a phone the menu scrolls sideways
  show(h('p', { class: 'muted' }, 'Loading…'));
  await run(PAGES[key][1])();
}

async function start() {
  try { me = await api('/api/me'); } catch { return signIn(); }
  const crew = me.role !== 'owner';
  const mine = Object.entries(PAGES).filter(([, p]) => p[2].includes(me.role));
  const link = ([k, [label, , , ico]]) => h('a', { href: `#${k}` }, icon(ico), label);
  let group;
  const links = crew
    ? [mine.slice(0, 4).map(link), mine.length > 4 && [h('button', { popovertarget: 'more', class: 'moreButton' }, icon('Bars'), 'More'), h('div', { id: 'more', popover: 'auto' }, mine.slice(4).map(link))]]
    : mine.map(entry => { const section = entry[1][4]; return [section !== group && h('span', { class: 'kicker' }, (group = section)), link(entry)]; });
  const bar = (ico, label, onclick) => h('button', { onclick }, icon(ico), label);
  const actions = [bar('Back', 'Back', () => history.back()), bar('Home', 'Home', () => { location.hash = ''; }), h('span', { class: 'grow' }),
    h('span', { class: 'avatar', 'aria-hidden': 'true' }, me.name[0]), h('b', { class: 'who' }, me.name),
    bar('Lock', 'Lock', run(async () => { await api('/api/logout', {}); me = null; await signIn(); }))];
  const brand = [h('img', { src: '/bean.svg', alt: '' }), me.settings.name];
  document.body.classList.toggle('crew', crew);
  document.body.replaceChildren(...(crew
    ? [h('div', { class: 'page' }, h('header', {}, h('b', { class: 'crewBrand' }, brand), h('nav', {}, links), actions), main)]
    : [h('nav', { id: 'side', popover: 'auto' }, h('b', {}, brand), links),
      h('div', { class: 'page' }, h('header', {}, h('button', { class: 'menuButton', popovertarget: 'side' }, icon('Bars'), 'Menu'), actions), main)]));
  await route();
}
addEventListener('hashchange', route);
start();
