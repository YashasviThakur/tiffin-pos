// Staff screens: sell, kitchen, bills, stock, customers, bookings, reports, manage, settings.
import { $, h, api as send, screenReads, rs, paise, qr, toast, run, ask, chooseItem, printNode, receipt, newId, freshness, paid } from './common.js';
import { debrief, rotator } from './widgets.js';
import { advancedView } from './advanced.js';
import { staffFloor, staffKitchen, staffNav, staffSale, assign, recipes, tableName, chips as instructionChips } from './staff.js';
import { serial } from './csv.js';

let me, poll;
// marks what was just saved or has just changed, so the eye finds it
const changed = id => {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('changed');
  el.scrollIntoView({ block: 'nearest' });
  setTimeout(() => el.classList.remove('changed'), 2000);
};
const jumpTo = selector => () => document.querySelector(selector)?.scrollIntoView({ block: 'start' });
// one request id for each set of values, so pressing Save again after a lost reply records it once
const attempt = () => { const ids = {}; return values => (ids[JSON.stringify(values)] ||= newId()); };
const LOST = 'No reply from the server. Press again: it will not be recorded twice.';
// a save that worked is not reported as failed because the redraw after it did not
const saved = async (redraw, message) => {
  try { await redraw(); } catch { return toast('Saved, but the screen could not refresh. Check the Wi-Fi.', true); }
  if (message) toast(message);
};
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
  const id = document.activeElement?.id;
  main.replaceChildren(...list);
  if (id) document.getElementById(id)?.focus({ preventScroll: true });
};
// a failed refresh is shown on screen; an ended session goes back to sign-in instead of showing old orders
const every = (ms, fn) => {
  let busy = false; // a slow reply must not be overtaken by the next refresh
  poll = setInterval(() => {
    if (busy || document.hidden || document.querySelector('dialog[open]')) return;
    busy = true;
    fn().then(() => freshness(true), e => (e.status === 401 ? signIn() : freshness(false))).finally(() => { busy = false; });
  }, ms);
};
const MONEY_MODE = { name: 'mode', label: 'Paid by', type: 'select', value: 'cash', options: [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }] };
const day = (offset = 0) => new Date(Date.now() + offset * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
// QR codes and e-bill links are opened on other phones, where "localhost" means the phone itself
const linkBase = () => (me.settings.public_url || (/^(localhost|127\.|\[::1\])/.test(location.hostname) && me.lan) || location.origin).replace(/\/$/, '');
const eBill = uid => `${linkBase()}/bill/${uid}`;
const whatsapp = (phone, message) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(message)}`;

/* ---------- sign in ---------- */
async function signIn() {
  delete document.body.dataset.staffView;
  delete document.body.dataset.staffPage;
  clearInterval(poll);
  freshness(true);
  const boot = await send('/api/boot'); // sign-in is not a screen that can be left
  const fields = boot.setup
    ? [['restaurant', 'Restaurant name'], ['name', 'Your name'], ['pin', 'Choose a four-digit PIN', 'password']]
    : [['pin', 'PIN', 'password']];
  const inputs = fields.map(([name, label, type]) => h('label', {}, label, h('input', { name, type: type || 'text', required: true,
    inputmode: type ? 'numeric' : null, minlength: type ? 4 : null, maxlength: type ? 4 : null, pattern: type ? '[0-9]{4}' : null, autocomplete: type ? 'current-password' : null, value: name === 'restaurant' && boot.name !== 'Tiffin' ? boot.name : '' })));
  const pin = inputs.at(-1).querySelector('input');
  document.body.classList.remove('crew', 'staff-phone', 'staff-desktop');
  pin.placeholder = '○○○○';
  const progress = h('p', { class: 'pinProgress', 'aria-live': 'polite' }, 'Enter your four-digit PIN');
  const updatePin = value => {
    pin.value = value.replace(/\D/g, '').slice(0, 4);
    progress.textContent = pin.value.length ? `${pin.value.length} of 4 digits entered` : 'Enter your four-digit PIN';
  };
  pin.addEventListener('input', () => updatePin(pin.value));
  // one button per person; the chosen id travels in the hidden field
  const who = h('input', { type: 'hidden', name: 'user_id', value: boot.users[0]?.id ?? '' });
  const people = boot.users.map((u, i) => h('button', { type: 'button', 'aria-pressed': String(!i), onclick: e => {
    who.value = u.id; updatePin('');
    for (const b of people) b.setAttribute('aria-pressed', String(b === e.currentTarget));
  } }, h('strong', {}, u.role === 'owner' || u.name === 'Owner' ? 'Owner' : 'Staff'),
    h('small', {}, u.role === 'owner' || u.name === 'Owner' ? 'Daily overview' : 'Tables & service')));
  const key = (text, label, press) => h('button', { type: 'button', 'aria-label': label, onclick: () => updatePin(press(pin.value)) }, text);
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
      !boot.setup && [h('p', { class: 'muted' }, 'Choose your workspace and enter your PIN.'), who, h('div', { class: 'people' }, people)],
      inputs, !boot.setup && progress, !boot.setup && keypad,
      h('button', { class: 'primary' }, boot.setup ? 'Create owner account' : 'Sign in'))));
}

/* ---------- kitchen slips ---------- */
// printed from the counter; a waiter's phone has no printer, so its orders show on the kitchen screen
function slip(title, order, lines) {
  if (!lines.length || (me.role === 'staff' && document.body.dataset.staffView === 'phone')) return;
  printNode(h('div', { class: 'receipt' }, h('h3', {}, title),
    h('p', {}, order.table_name ? `Table ${order.table_name}` : `${order.type} · token ${order.token}`),
    order.note && h('p', {}, h('b', {}, order.note)),
    h('table', {}, lines.map(l => h('tr', {}, h('td', {}, `${l.qty} × ${l.name}`, l.note && h('div', {}, l.note)))))));
}
const printKot = (order, kot) => kot?.kot && slip(`KOT ${kot.kot}`, order, kot.lines);

/* ---------- table board ---------- */
let pick = null; // the table or order that Sell should open on
const openSell = choice => { pick = choice; location.hash = '#sell'; };
const STATUS = { waiting: 'Needs approval', ready: 'Ready', new: 'New items', preparing: 'Preparing', served: 'To pay', seated: 'Seated' };
const place = c => me.role === 'staff' ? (c.table_name ? tableName(c.table_name) : (c.type==='delivery'?'Delivery':'Takeaway')+' #'+c.token) : (c.table_name ? `Table ${c.table_name}` : `${c.type === 'delivery' ? 'Delivery' : 'Token'} ${c.token}`);
// a screen that redraws itself must not throw the keyboard user back to the top

function shiftBar(shift, after) {
  const gap = s => (s.counted === s.expected ? 'matched' : `${rs(Math.abs(s.counted - s.expected))} ${s.counted < s.expected ? 'short' : 'over'}`);
  const start = run(async () => {
    const v = await ask('Open a shift', [{ name: 'opening', label: 'Cash in the drawer now ₹', type: 'number', required: true }],
      { label: 'Open shift', save: async v => { await api('/api/shift/open', { opening: paise(v.opening) }); } });
    if (v) await saved(after);
  });
  const close = run(async () => {
    let last;
    const v = await ask('Close the shift', [{ name: 'counted', label: 'Cash counted in the drawer ₹', type: 'number', required: true }, { name: 'note', label: 'Note (optional)' }],
      { label: 'Close shift', save: async v => { ({ last } = await api('/api/shift/close', { counted: paise(v.counted), note: v.note })); } },
      h('p', { class: 'muted' }, 'Count first. What should be there is shown after you save.'));
    if (!v) return;
    await saved(after);
    toast(`Drawer ${gap(last)}: ${rs(last.counted)} counted, ${rs(last.expected)} expected`, last.counted !== last.expected);
  });
  const { open, last } = shift;
  return h('div', { class: 'card row' },
    h('div', { class: 'grow' }, h('b', {}, open ? `Shift open since ${open.opened_at.slice(11, 16)}` : 'No shift open'),
      h('div', { class: 'muted' }, open ? `${open.opened_by} started with ${rs(open.opening)}`
        : last ? `Last count by ${last.closed_by}: ${rs(last.counted)} counted, ${rs(last.expected)} expected, ${gap(last)}${last.note ? `. Note: ${last.note}` : ''}`
        : 'Open a shift to check the drawer at the end of the day.')),
    h('button', { id: 'shift', class: open ? '' : 'primary', onclick: open ? close : start }, open ? 'Close shift' : 'Open shift'));
}

const statusOf = t => t.order?.status || (t.waiting ? 'waiting' : 'free');
/** Remembers each table's status; returns the tables that have newly become ready or waiting. */
const turnedOf = () => {
  const before = new Map();
  return tables => {
    const turned = tables.filter(t => before.has(t.id) && before.get(t.id) !== statusOf(t) && ['ready', 'waiting'].includes(statusOf(t))).map(t => t.id);
    for (const t of tables) before.set(t.id, statusOf(t));
    return turned;
  };
};
const turnedOnFloor = turnedOf(), turnedOnOverview = turnedOf();

/** Waits read as hours once they pass one: 170 min is 2h 50m. */
const ago = m => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`);

/** One open order: used by the service queue and the takeaway counter. */
const jobCard = (c, draw, ...more) => {
  const mark = async status => { for (const id of c.ready) await api(`/api/lines/${id}/status`, { status }); await draw(); };
  return h('div', { class: 'job', 'data-status': c.status },
    h('div', { class: 'top' }, h('b', {}, place(c), c.customer && ` · ${c.customer}`), h('span', { class: 'state' }, h('i'), STATUS[c.status]), h('small', {}, ago(c.minutes))),
    h('ul', { class: 'dishes' }, c.dishes.map(d => { const [qty, ...name] = d.split(' × '); return h('li', {}, h('b', {}, `${qty}×`), h('span', {}, name.join(' × '))); })),
    c.note && (me.role==='staff' ? instructionChips(c.note) : h('p', { class: 'hint' }, c.note)),
    h('div', { class: 'row end' },
      h('button', { id: `open-${c.order_id}`, class: 'soft', onclick: () => openSell(c) }, c.status === 'waiting' ? 'Review' : 'Open order'),
      more,
      c.status === 'ready' && h('button', { id: `served-${c.order_id}`, class: 'go', onclick: run(async () => {
        await mark('served');
        toast(`${place(c)} served`, false, { label: 'Undo', run: run(() => mark('ready')) });
      }) }, 'Mark served')));
};

// an open takeaway order as one line above the tables
const takeCard = c => h('button', { id: `take-${c.order_id}`, class: 'takeCard', 'data-status': c.status, onclick: () => openSell(c) },
  h('i', { class: 'takeIcon' }, icon('Bag')), h('span', { class: 'grow' }, h('b', {}, `Takeaway · ${c.customer || `Token ${c.token}`}`), h('small', {}, `${count(c.items, 'item')} · ${ago(c.minutes)}`)),
  h('span', { class: 'side' }, h('strong', {}, rs(c.total)), h('span', { class: 'state' }, h('i'), STATUS[c.status])));

// the owner's charts under the tables: the room now, then what each table has done today
const tableCharts = (tables, today) => {
  const states = Object.entries(Object.groupBy(tables, statusOf)).map(([k, list]) => ({ label: k === 'free' ? 'Available' : STATUS[k], value: list.length, text: String(list.length) }));
  const per = (value, text) => today.map(t => ({ label: `Table ${t.name}`, value: value(t), text: text(t) }));
  return rotator('tables', [
    { tab: 'Now', title: 'The room right now', note: `${rs(tables.reduce((s, t) => s + (t.order?.total || 0), 0))} open on the tables`, kind: 'ranks', data: states, empty: 'No tables yet.' },
    { tab: 'Takings', title: 'Takings by table today', note: 'Paid bills', kind: 'ranks', data: per(t => t.total, t => rs(t.total)), empty: 'No table has paid yet today.' },
    { tab: 'Turns', title: 'Bills by table today', note: 'How often each table was used', kind: 'bars', data: per(t => t.bills, t => String(t.bills)), empty: 'No table has paid yet today.' },
    { tab: 'Time', title: 'Minutes from seating to bill', note: 'Average today', kind: 'bars', data: per(t => t.minutes, t => `${t.minutes}`), empty: 'No table has paid yet today.' },
  ]);
};

async function floorPage() {
  let filter = 'all', data, seen = '', turned = [];
  let tab = 'tables';
  const paint = () => {
    const [{ tables, queue }, calls, shift, stats] = data;
    const parcels = queue.filter(c => c.type === 'takeaway');
    const occupied = tables.filter(t => t.order).length;
    const jobs = queue.filter(c => filter === 'all' || c.status === filter);
    const ready = queue.filter(c => c.status === 'ready').length;
    updateKitchenBadge(ready);
    if (me.role==='staff') return show(staffFloor({tables,queue,bookings:data[4],calls,shift,operator:me.name,api,draw,
      tab,setTab:k=>{tab=k;paint();},filter,setFilter:k=>{filter=k;paint();},openSell,icon,jobCard,status:STATUS,shiftBar,drafts}));
    show(h('h1', {}, 'Table service'),
      h('p', { class: 'serviceIntro' }, ready ? `${count(ready, 'order')} ready to serve. Open a table to continue its order.` : 'Your floor at a glance. Open a table to start or continue an order.'),
      calls.length > 0 && h('div', { class: 'row' }, calls.map(c => h('button', { id: `call-${c.id}`, class: 'on', onclick: run(async () => { await api(`/api/calls/${c.id}/done`, {}); await draw(); }) }, `Table ${c.table_name}: ${c.reason} ✓`))),
      h('div', { class: 'boardTabs' }, [['tables', 'Tables'], ['queue', `Queue · ${ready} ready`]].map(([k, label]) =>
        h('button', { id: `tab-${k}`, class: tab === k ? 'on' : '', 'aria-pressed': String(tab === k), onclick: () => { tab = k; paint(); } }, label))),
      h('div', { class: `serviceLayout show-${tab}` },
        h('section', {},
          h('div', { class: 'boardLead' }, h('div', { class: 'grow' }, h('h2', {}, 'Dining room'), h('small', {}, `${occupied} occupied · ${tables.length - occupied} available`)),
            h('span', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: `width:${tables.length ? Math.round((occupied / tables.length) * 100) : 0}%` })),
            h('button', { id: 'takeaway', class: 'primary', onclick: () => openSell({ type: 'takeaway' }) }, icon('Bag'), 'New takeaway')),
          parcels.map(takeCard),
          h('div', { class: 'seatGrid' }, tables.map(t => {
            const status = statusOf(t);
            return h('button', { id: `seat-${t.id}`, class: turned.includes(t.id) ? 'seat changed' : 'seat', 'data-status': status, onclick: () => openSell({ type: 'dine', table_id: t.id }) },
              h('span', { class: 'top' }, h('span', { class: 'tableNo' }, `Table ${t.name}`), h('span', { class: 'elapsed' }, t.order ? ago(t.order.minutes) : icon('Plus'))),
              h('span', { class: 'midSeat' }, t.order ? [h('strong', {}, rs(t.order.total)), h('small', {}, [count(t.order.items, 'item'), t.order.customer].filter(Boolean).join(' · '))] : [icon('Tables'), h('small', {}, `${t.seats} seats`)]),
              h('span', { class: 'state' }, h('i'), status === 'free' ? 'Available' : STATUS[status]));
          })),
          !tables.length && h('p', { class: 'muted' }, 'No tables yet. Add them under Manage.'),
          stats && tableCharts(tables, stats.tables),
          shift && shiftBar(shift, draw),
          me.role === 'owner' && h('div', { class: 'row' }, h('button', { id: 'spend', class: 'soft', onclick: newExpense(draw) }, 'Add expense'),
            h('a', { id: 'to-dues', class: 'soft', href: '#dues' }, 'Customer dues'), h('a', { id: 'to-bills', class: 'soft', href: '#bills' }, 'Recent orders'))),
        h('aside', { class: 'card', 'aria-label': 'Service queue' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Service queue'), h('span', { class: 'badge' }, `${ready} ready`)),
          h('div', { class: 'row' }, ['all', 'waiting', 'ready', 'new', 'preparing'].map(k => h('button', { id: `filter-${k}`, class: filter === k ? 'on' : '', 'aria-pressed': String(filter === k), onclick: () => { filter = k; paint(); } },
            `${k === 'all' ? 'All' : STATUS[k]} (${k === 'all' ? queue.length : queue.filter(c => c.status === k).length})`))),
          jobs.map(c => jobCard(c, draw)),
          !jobs.length && h('p', { class: 'muted' }, 'Nothing here.'))));
  };
  const draw = async () => {
    data = await Promise.all([api('/api/floor'), api('/api/calls'), api('/api/shift'), me.role === 'owner' ? api('/api/insights') : null, me.role === 'staff' ? api('/api/reservations') : null]);
    const next = JSON.stringify(data);
    if (next !== seen) { seen = next; turned = turnedOnFloor(data[0].tables); paint(); }
  };
  await draw();
  every(5000, draw);
}

/* ---------- owner overview ---------- */
const newExpense = after => run(async () => {
  const id = attempt();
  const v = await ask('New expense', [{ name: 'note', label: 'What for', required: true }, { name: 'amount', label: 'Amount ₹', type: 'number', required: true }],
    { label: 'Save', lost: LOST, save: async v => { await api('/api/expenses', { note: v.note, amount: paise(v.amount), request: id(v) }); } });
  if (v) await saved(after, `${rs(paise(v.amount))} for ${v.note} recorded`);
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

// Simple or Advanced, and the period picked there, kept while the screen is left and come back to
let advanced = false, period = 'week';
async function advancedPage() {
  let seen = '';
  const draw = async () => {
    const data = await api(`/api/advanced?range=${period}`);
    const next = JSON.stringify(data);
    if (next === seen) return;
    seen = next;
    show(h('div', { class: 'todayHead' }, h('h1', {}, 'Overview'),
        h('div', { class: 'row' }, h('button', { id: 'view', class: 'soft', onclick: () => { advanced = false; route(); } }, icon('Settings'), 'Simple view'),
          h('button', { id: 'sell-new', class: 'primary', onclick: () => openSell({ type: 'dine' }) }, icon('Plus'), 'New order'))),
      advancedView(data, icon, { claude: () => api('/api/debrief/ai', {}), range: run(key => { period = key; return draw(); }) }));
  };
  await draw();
  every(15000, draw);
}

async function overviewPage() {
  if (advanced) return advancedPage();
  let seen = '';
  const paint = (o, floor, findings, hours) => {
    const average = Math.round(o.week.slice(0, 6).reduce((s, d) => s + d.total, 0) / 6);
    const date = (d, options) => new Date(`${d}T12:00`).toLocaleDateString('en-IN', options);
    const { cash, upi, card } = o.received;
    const metric = (n, ico, label, value, note, href) => h('a', { id: `metric-${n}`, class: `dailyMetric dm${n}`, href },
      h('span', {}, icon(ico), label, icon('Arrow')), h('strong', {}, value), h('small', {}, note));
    const review = (ico, title, text, mark, href, pressing) => h('a', { id: `to-${title}`, class: 'priority', href },
      h('i', {}, icon(ico)), h('span', {}, h('b', {}, title), h('small', {}, text)), mark && h('span', { class: pressing ? 'badge bad' : 'badge' }, mark), icon('Arrow'));
    const gap = o.shift.last ? o.shift.last.counted - o.shift.last.expected : 0;
    const drawer = o.shift.open ? `Open since ${o.shift.open.opened_at.slice(11, 16)}` : o.shift.last
      ? `Last count ${gap ? `was ${rs(Math.abs(gap))} ${gap < 0 ? 'short' : 'over'}` : 'matched'}${o.shift.last.note ? `. Note: ${o.shift.last.note}` : ''}` : 'No shift opened yet';
    const top = o.top[0];
    // what waits on someone and has no card of its own here; stock, dues, the drawer and the floor do
    const PLACES = { '#floor': 'Tables', '#kitchen': 'Kitchen', '#delivery': 'Time', '#bookings': 'Date', '#customers': 'Customers', '#settings': 'Settings', '#stock': 'Inventory' };
    const also = findings.filter(f => f.tone !== 'good' && ['floor', 'delivery', 'bookings', 'guests', 'system', 'vendors'].includes(f.area));
    const slides = [
      { tab: 'Week', title: 'Seven days of sales', note: 'Bill totals · today is in progress', kind: 'bars', empty: 'No bills in the last seven days.',
        foot: average ? ['Previous six days averaged ', h('b', {}, rs(average)), ' per day.'] : ['No sales in the previous six days.'],
        data: o.week.map((d, i) => ({ label: i === 6 ? 'Today' : date(d.date, { weekday: 'short' }), value: d.total, text: rs(d.total), mark: i === 6 })) },
      { tab: 'Payments', title: 'How people paid today', note: `${rs(cash + upi + card)} received`, kind: 'ring', empty: 'No payments yet today.',
        data: [['Cash', cash], ['UPI', upi], ['Card', card]].map(([label, value]) => ({ label, value, text: rs(value) })) },
      { tab: 'By hour', title: 'Today, hour by hour', note: 'Billed sales by the hour', kind: 'bars', empty: 'Nothing billed yet today.',
        data: hours.map(([hour, , amount]) => ({ label: hour, value: Math.round(Number(amount) * 100), text: rs(Math.round(Number(amount) * 100)) })) },
    ];
    const turned = turnedOnOverview(floor.tables);
    show(h('div', { class: 'todayHead' },
        h('div', {}, h('span', { class: 'kicker' }, `Owner workspace / ${date(o.week[6].date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`), h('h1', {}, `Today at ${me.settings.name}`)),
        h('div', { class: 'row' }, h('button', { id: 'view', class: 'soft', onclick: () => { advanced = true; route(); } }, icon('Reports'), 'Advanced view'),
          h('button', { id: 'spend', class: 'soft', onclick: newExpense(draw) }, icon('Expenses'), 'Add expense'),
          h('button', { id: 'sell-new', class: 'primary', onclick: () => openSell({ type: 'dine' }) }, icon('Plus'), 'New order'))),
      h('div', { class: 'daily' },
        metric(0, 'Sales', 'Billed sales', rs(o.sales), (o.bills ? `${o.bills} ${o.bills === 1 ? 'bill' : 'bills'} · ${rs(o.average)} average` : 'No bills yet') + (o.free.bills ? ` · ${o.free.bills} no-charge` : ''), '#bills'),
        metric(1, 'Orders', 'Payments received', rs(cash + upi + card), `Cash ${rs(cash)} · UPI ${rs(upi)} · Card ${rs(card)}`, '#reports'),
        metric(2, 'Expenses', 'Expenses paid', rs(o.spent), 'Paid from the drawer', '#expenses')),
      h('div', { class: 'ownerActions', 'aria-label': 'Needs attention now' },
        h('span', { class: 'kicker' }, 'Needs attention'),
        h('a', { href: '#floor', class: o.floor.ready ? 'urgentAction readyAction' : '' }, icon('Kitchen'), h('b', {}, `${o.floor.ready} ready to serve`), icon('Arrow')),
        h('a', { href: '#dues', class: o.dues.amount ? 'urgentAction' : '' }, icon('Customer Dues'), h('b', {}, `${rs(o.dues.amount)} customer dues`), icon('Arrow')),
        h('a', { href: '#stock', class: o.low.length ? 'urgentAction' : '' }, icon('Inventory'), h('b', {}, `${o.low.length} low-stock ${o.low.length === 1 ? 'item' : 'items'}`), icon('Arrow'))),
      h('div', { class: 'quickActions', role: 'group', 'aria-label': 'Quick actions' },
        h('span', { class: 'kicker' }, 'Quick actions'),
        [['#bills', 'Orders', 'Recent orders'], ['#dues', 'Customer Dues', 'Collect dues'], ['#stock', 'Inventory', 'Review pantry'], ['#reports', 'Reports', 'View reports']].map(([href, ico, label]) => h('a', { href }, icon(ico), label))),
      h('div', { class: 'managerGrid' },
        h('section', {},
          rotator('today', slides, h('a', { id: 'to-week', class: 'soft', href: '#reports' }, 'Reports', icon('Arrow'))),
          h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h2', {}, 'On the floor'), h('small', { class: 'muted' }, `${o.floor.occupied} of ${o.floor.tables} occupied · ${o.floor.ready} ready · ${o.floor.waiting} waiting for approval`)), h('a', { id: 'to-floor', class: 'soft', href: '#floor' }, 'Open tables')),
            h('div', { class: 'roomStrip' }, floor.tables.map(t => h('button', { id: `room-${t.id}`, class: turned.includes(t.id) ? 'changed' : null, 'data-status': statusOf(t), onclick: () => openSell({ type: 'dine', table_id: t.id }) },
              h('b', {}, t.name), h('small', {}, statusOf(t) === 'free' ? 'Free' : STATUS[statusOf(t)]))))),
          h('div', { class: 'card' }, h('h2', {}, 'Selling today'), o.top.length ? table(['Item', 'Sold'], o.top.map(i => [i.name, i.qty])) : h('p', { class: 'muted' }, 'Nothing billed yet today.'))),
        h('section', {},
          debrief(findings, () => api('/api/debrief/ai', {}), { mark: icon('Spark'), text: [top ? [h('b', {}, top.name), ` leads today with ${top.qty} sold. `] : 'Nothing billed yet today. ', `${o.floor.ready} ${o.floor.ready === 1 ? 'order is' : 'orders are'} ready to serve.`].flat() }),
          h('div', { class: 'card attention' }, h('h2', {}, 'Review now'),
            o.low.length ? review('Inventory', 'Buy soon', o.low.join(', '), `${o.low.length} low`, '#stock', true) : review('Inventory', 'Stock levels', 'Nothing marked low', '', '#stock'),
            also.map(f => review(PLACES[f.href], f.title, f.detail, f.tone === 'urgent' ? 'Now' : '', f.href, true)),
            review('Customer Dues', 'Customer dues', o.dues.customers ? `Owed by ${o.dues.customers} ${o.dues.customers === 1 ? 'customer' : 'customers'}` : 'Nothing owed', o.dues.customers ? rs(o.dues.amount) : '', '#dues'),
            review('Sales', 'Cash drawer', drawer, '', '#floor'),
            review('Reports', 'Given away today', `Discounts ${rs(o.discounts)} · ${o.free.bills} no-charge (${rs(o.free.value)}) · ${o.cancelled} cancelled`, '', '#reports')))));
  };
  const draw = async () => {
    const [o, floor, findings, hourly] = await Promise.all([api('/api/overview'), api('/api/floor'), api('/api/debrief'), api(`/api/report/hourly?from=${day()}&to=${day()}`)]);
    const next = JSON.stringify([o, floor.tables.map(t => [t.id, t.order?.status, t.waiting]), findings, hourly.rows]);
    if (next !== seen) { seen = next; paint(o, floor, findings, hourly.rows); }
  };
  await draw();
  every(15000, draw);
}

/* ---------- sell ---------- */
const drafts = new Map(); // what was typed for a table or order and not yet sent
async function sell() {
  const floor = true; // both workspaces can complete service and billing
  let menu = await api('/api/menu'), tables = [], orders = [], calls = [];
  let section = '', cat = 0, search = '', type = pick?.type || 'dine', tableId = pick?.table_id || null, orderId = pick?.order_id || null, cart = [], guests = '', byPhone = false;
  const staff=me.role==='staff', initial=pick;
  const filters={search:'',section:'All',cat:0};
  pick = null;
  const guest = { name: '', phone: '', address: '' };

  const current = () => orders.find(o => o.status === 'open' && (type === 'dine' ? !!tableId && o.table_id === tableId : o.id === orderId));
  const reload = async () => { [tables, orders, calls] = await Promise.all([api('/api/tables'), api('/api/orders'), api('/api/calls')]); draw(); };
  let { rev } = await api('/api/menu/rev');

  // whatever was typed about one customer must not carry over to another table or order
  const forget = () => { guests = ''; byPhone = false; Object.assign(guest, { name: '', phone: '', address: '', note: undefined, server: undefined }); };

  const draftKey = () => (type === 'dine' ? `dine:${tableId}` : `${type}:${orderId || 'new'}`);
  const stash = () => { if (cart.length) drafts.set(draftKey(), { cart, guests, byPhone, guest: { ...guest } }); else drafts.delete(draftKey()); };
  const restore = (carried = []) => {
    const draft = drafts.get(draftKey());
    forget();
    cart = [...(draft?.cart || []), ...carried];
    if (draft) { ({ guests, byPhone } = draft); Object.assign(guest, draft.guest); }
  };
  // moving to another table or order keeps what was typed here for coming back to
  const switchTo = change => {
    const carried = type === 'dine' && !tableId ? cart : []; // rung up before a table was picked: it goes with the table
    if (carried.length) drafts.delete(draftKey()); else stash();
    change();
    restore(carried);
    draw();
  };
  restore();
  if(staff && initial?.server) {
    guest.server=initial.server;
    const booking=initial.reservation;
    if(booking) {guest.name=booking.name;guest.phone=booking.phone;guests=booking.party;}
  }
  const exit=()=>{ location.hash=type==='takeaway'?'takeaway':'floor'; };
  const transfer=async target=>{
    const o=current();
    if(o) await api('/api/orders/'+o.id+'/transfer',{from:tableId,table_id:target});
    drafts.delete(draftKey());tableId=target;stash();await reload();
    toast('Moved to '+tableName(tables.find(t=>t.id===target).name));
  };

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
    drafts.delete(draftKey()); // a new takeaway gets its own key from here on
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
    if(staff && kot.kot) exit();
  });

  const pay = run(async () => {
    const order = await save();
    if (!order) return toast('Add items first', true);
    await reload();
    const done = await payDialog(order.id);
    if (done && staff) return exit();
    if (done) switchTo(() => { orderId = null; tableId = null; });
    await reload();
  });

  const reason = async title => (await ask(title, [{ name: 'reason', label: 'Reason', required: true }], 'Confirm'))?.reason;

  function draw() {
    stash();
    const order = current();
    const lines = [...(order?.lines || []), ...cart];
    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const categoryOf = new Map(menu.categories.map(c => [c.id, c.name]));
    const drink = i => DRINKS.includes(categoryOf.get(i.category_id));
    const found = menu.items.filter(i => (!section || drink(i) === (section === 'Drinks')) && (!cat || i.category_id === cat) && `${serial(i.id)} ${i.name}`.toLowerCase().includes(search.toLowerCase()));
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
    if(staff && (tableId || type!=='dine')) {
      const undoSaved=async l=>{
            const why = l.kot != null ? await reason(`Cancel ${l.name}`) : '';
            if (why === undefined) return;
            await api(`/api/orders/${order.id}/lines/${l.id}/cancel`, { reason: why });
            if (l.kot) slip('CANCEL', order, [l]);
            await reload();
      };
      const voidOrder=async()=>{
            const why = await reason('Void this whole order');
            if (!why) return;
            await api(`/api/orders/${order.id}/void`, { reason: why }); slip('CANCEL', order, order.lines.filter(l => l.kot)); cart = []; drafts.delete(draftKey());exit();
      };
      const addCharge=run(async()=>{
            const target = await save();
            const v = await ask('Add a charge', [{ name: 'label', label: 'Charge for', value: type === 'delivery' ? 'Delivery charge' : 'Packing charge', required: true },
              { name: 'amount', label: 'Amount before tax ₹', type: 'number', required: true }, { name: 'tax_rate', label: 'GST %', type: 'number', value: 5, required: true }], 'Add');
            if (v) await api(`/api/orders/${target.id}/charge`, { label: v.label, amount: paise(v.amount), tax_rate: Number(v.tax_rate) });
            await reload();
      });
      return staffSale({menu,cart,order,tableId,type,tables,titleText:title,lines,guest,server:order?.server||guest.server||me.name,
        operator:me.name,api,draw,stash,filter:filters,art,categoryOf,drinks:DRINKS,kitchen,pay,transfer,undoSaved,addCharge,voidOrder,
        print:l=>slip('KOT '+l.kot+' (copy)',order,order.lines.filter(x=>x.kot===l.kot)),show,extra:[called,pending],exit,
        hasDraft:id=>drafts.has('dine:'+id)});
    }
    const ticket = h('aside', { class: 'card ticket' },
      h('div', { class: 'pick' },
        h('div', { class: 'row' }, ['dine', 'takeaway', 'delivery'].map(t => h('button', { class: type === t ? 'on' : '', onclick: () => switchTo(() => { type = t; tableId = orderId = null; }) }, { dine: 'Dine in', takeaway: 'Takeaway', delivery: 'Delivery' }[t]))),
        type === 'dine'
          ? h('div', {}, h('div', { class: 'tables' }, tables.map(t => {
              const unsent = t.id !== tableId && drafts.has(`dine:${t.id}`);
              return h('button', { id: `table-${t.id}`, class: t.id === tableId ? 'on' : t.order_id ? 'busy' : '', 'aria-label': unsent ? `${t.name}, items not sent yet` : null, onclick: () => switchTo(() => { tableId = t.id; }) }, t.name, unsent && ' •');
            })),
            tableId && !order && h('div', { class: 'row' }, h('input', { type: 'number', min: 1, max: 200, placeholder: 'Guests', 'aria-label': 'Number of guests', value: guests, oninput: e => { guests = e.target.value; } })))
          : h('div', {},
            h('div', { class: 'row' }, orders.filter(o => o.type === type && o.status === 'open').map(o => h('button', { class: o.id === orderId ? 'on' : '', onclick: () => switchTo(() => { orderId = o.id; }) }, `#${o.token} ${o.customer_name || ''}`)),
              h('button', { onclick: () => switchTo(() => { orderId = null; }) }, '+ New')),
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
          h('td', { class: 'num' }, h('button', { 'aria-label': `Remove ${l.name}`, onclick: () => {
            const from = draftKey();
            cart.splice(i, 1);
            draw();
            toast(`${l.name} removed`, false, { label: 'Undo', run: () => { if (draftKey() === from) { cart.splice(i, 0, l); draw(); } } });
          } }, '×'))))),
      !lines.length && h('p', { class: 'muted' }, 'Tap an item to add it'),
      h('div', { class: 'foot' },
        h('div', { class: 'total' }, h('span', {}, count === 1 ? '1 item · before tax' : `${count} items · before tax`), h('span', {}, rs(subtotal))),
        h('div', { class: 'row' },
          order && h('button', { class: 'danger', onclick: run(async () => {
            const why = await reason('Void this whole order');
            if (!why) return;
            await api(`/api/orders/${order.id}/void`, { reason: why }); slip('CANCEL', order, order.lines.filter(l => l.kot)); cart = []; switchTo(() => { orderId = null; }); await reload();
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

    const focus = document.activeElement?.id, caret = document.activeElement?.selectionStart;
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
    if (focus === 'search') $('#search').setSelectionRange(caret, caret);
  }

  await reload();
  // redraw only when something arrived from elsewhere, so typing is never interrupted
  let seen = '';
  every(5000, async () => {
    const [t, o, c, m] = await Promise.all([api('/api/tables'), api('/api/orders'), api('/api/calls'), api('/api/menu/rev')]);
    if (m.rev !== rev) { rev = m.rev; menu = await api('/api/menu'); seen = ''; } // a price or a dish was changed elsewhere
    const next = JSON.stringify([t, o, c]);
    const el = document.activeElement; // draw() keeps the search box focused, so only other fields hold it back
    if (next !== seen && (['search', 'category'].includes(el?.id) || !['INPUT', 'SELECT'].includes(el?.tagName))) { seen = next; [tables, orders, calls] = [t, o, c]; draw(); }
  });
}

const kept = (fields, typed) => fields.map(f => ({ ...f, value: typed?.[f.name] ?? f.value }));
const CHECK_BILLS = 'No reply from the server. Check Orders before trying again.';
async function payDialog(orderId) {
  let { order, subtotal, total } = await api(`/api/orders/${orderId}`);
  const post = body => api(`/api/orders/${orderId}/bill`, body);
  let first;
  for (;;) {
    let discount = 0, due = total;
    first = await ask(`Bill · ${rs(total)}`, kept([
      { name: 'discount', label: `Discount in ₹ (before tax, up to ${rs(subtotal)})`, type: 'number', value: 0 },
      { name: 'phone', label: 'Customer phone (for loyalty, e-bill and pay later)', value: order.customer_phone || '' }, { name: 'name', label: 'Customer name', value: order.customer_name || '' },
      { name: 'nc', label: 'No charge (complimentary)', type: 'checkbox' },
    ], first), { label: 'Next', busy: 'Checking…', lost: 'No reply from the server. Check the Wi-Fi and try again.', save: async v => {
      if (v.nc) return;
      discount = paise(v.discount);
      due = (await api(`/api/orders/${orderId}?discount=${discount}`)).total;
      if (discount && !due) throw new Error('To give it free, tick No charge.');
    } });
    if (!first) return null;
    const who = { phone: first.phone, name: first.name };
    const done = async (bill, note = '') => {
      printKot(order, bill.kot);
      await billDialog(bill.uid, note, first.phone || order.customer_phone);
      return bill;
    };
    let bill;
    if (first.nc) {
      const why = await ask('No charge bill', [{ name: 'reason', label: 'Why is there no charge?', required: true },
        ...(me.role === 'owner' ? [] : [{ name: 'owner_pin', label: 'Owner’s PIN', type: 'password', required: true }])],
      { label: 'Save bill', back: true, lost: CHECK_BILLS, save: async v => { bill = await post({ ...who, nc: true, ...v }); } });
      if (why === 'back') continue;
      return why ? done(bill) : null;
    }
    const phone = first.phone || order.customer_phone;
    const customer = phone ? await api(`/api/customer?phone=${encodeURIComponent(phone)}`) : {};
    const modes = ['cash', 'card', 'upi', ...(customer.wallet ? ['wallet'] : []), ...(customer.points ? ['points'] : []), ...(phone ? ['due'] : [])];
    const upi = me.settings.upi_id && `upi://pay?pa=${encodeURIComponent(me.settings.upi_id)}&pn=${encodeURIComponent(me.settings.name)}&am=${(due / 100).toFixed(2)}&cu=INR`;
    const fields = [
      { name: 'full', label: `Paid ${rs(due)} exactly by`, type: 'choice', options: [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, ...(phone ? [{ value: 'due', label: 'On account' }] : [])] },
      ...modes.map(m => ({
        name: m, type: 'number',
        label: m === 'due' ? 'Put on account ₹ (pays later)' : m === 'cash' ? 'Cash received' : m === 'wallet' ? `Wallet (has ${rs(customer.wallet)})` : m === 'points' ? `Points in ₹ (has ${rs(customer.points * me.point_value)})` : m.toUpperCase(),
      })),
    ];
    const tally = h('p', { class: 'total', 'aria-live': 'polite' });
    // one way of saying how they paid at a time, with what is left or owed back shown as it is typed
    const wire = form => {
      const boxes = modes.map(m => form.elements[m]), choices = [...form.querySelectorAll('input[name=full]')];
      const tell = () => {
        const given = boxes.reduce((sum, b) => sum + paise(b.value), 0);
        tally.textContent = given > due ? `Change to give: ${rs(given - due)}` : given === due || choices.some(c => c.checked) ? 'Paid in full' : `Still to pay: ${rs(due - given)}`;
      };
      form.addEventListener('input', e => {
        if (e.target.name === 'full') for (const b of boxes) b.value = '';
        else if (modes.includes(e.target.name) && e.target.value) for (const c of choices) c.checked = false;
        tell();
      });
      tell();
    };
    let note = '';
    const values = await ask(`Take ${rs(due)}`, fields, { label: 'Save bill', back: true, lost: CHECK_BILLS, wire, foot: tally, save: async v => {
      const payments = paid(v, modes, due);
      if (!payments) throw new Error('Not saved. Choose how they paid, or fill in a box.');
      const extra = payments.reduce((s, p) => s + p.amount, 0) - due;
      // change handed back while the rest goes on account would leave a debt that was already paid
      if (extra > 0 && payments.some(p => p.mode === 'due')) throw new Error('Not saved. Together these come to more than the bill. Put only the unpaid part on account.');
      const cash = payments.find(p => p.mode === 'cash');
      if (extra > 0 && cash && cash.amount >= extra) cash.amount -= extra;
      bill = await post({ ...who, discount, payments: payments.filter(p => p.amount > 0) });
      note = extra > 0 ? `Change to give: ${rs(extra)}` : '';
    } },
    (customer.wallet || customer.points) && ['qr', 'kiosk'].includes(order.source) ? h('p', { class: 'note' }, `The customer typed the number ${phone} themselves. Check it is theirs before using the wallet or points.`) : null,
    h('p', { class: 'muted' }, 'For an exact payment, choose how they paid. For change or a split, fill in the boxes instead.'),
    !phone && h('p', { class: 'muted' }, 'To pay later, press Back and enter the customer’s phone.'),
    upi && h('div', { class: 'center' }, qr(upi), h('div', { class: 'muted' }, 'UPI: check your phone for the money before saving')));
    if (values === 'back') continue;
    return values ? done(bill, note) : null;
  }
}

async function billDialog(uid, note = '', phone = '') {
  const bill = await api(`/api/public/bill/${uid}`);
  const link = eBill(uid);
  const go = await ask(`Bill ${bill.fy}/${bill.number}`, [], { label: 'Print', focus: true }, note && h('p', { class: 'total' }, note), receipt(bill, bill.restaurant),
    h('p', { class: 'center' }, h('a', { href: link, target: '_blank', rel: 'noopener' }, 'Open e-bill'), ' · ',
      phone && h('a', { href: whatsapp(phone, `Your bill from ${bill.restaurant.name}: ${link}`), target: '_blank', rel: 'noopener' }, 'Send on WhatsApp')));
  if (go) printNode(receipt(bill, bill.restaurant, link));
}

/* ---------- takeaway counter ---------- */
async function takeawayPage() {
  let seen = '';
  const draw = async () => {
    const { queue } = await api('/api/floor');
    updateKitchenBadge(queue.filter(c => c.status === 'ready').length);
    const list = queue.filter(c => c.type === 'takeaway');
    const next = JSON.stringify(list);
    if (next === seen) return;
    seen = next;
    const readyUp = c => ['preparing', 'new'].includes(c.status) && h('button', { id: `ready-${c.order_id}`, class: 'go', onclick: run(async () => {
      const lines = (await api('/api/kitchen')).filter(l => l.order_id === c.order_id && l.kitchen !== 'ready');
      if (!lines.length) return toast('Send it to the kitchen first', true);
      for (const l of lines) await api(`/api/lines/${l.id}/status`, { status: 'ready' });
      await draw();
    }) }, 'Mark ready');
    if(me.role==='staff') return show(h('h1',{},'Takeaway'),h('section',{class:'card pickup'},
      h('h2',{},'Pickup counter'),h('p',{class:'muted'},'Orders packed to go, without a dining table.'),
      h('button',{class:'primary',onclick:()=>assign('Takeaway',me.name,server=>openSell({type:'takeaway',server}))},'New takeaway'),
      h('div',{class:'counter'},list.map(c=>h('div',{},h('div',{class:'splitLine'},h('b',{},c.customer || 'Token '+c.token,' · ',rs(c.total)),h('span',{class:'state','data-status':c.status},STATUS[c.status])),jobCard(c,draw,readyUp(c))))),
      !list.length && h('p',{class:'muted'},'No pickups waiting.')));
    show(h('h1', {}, 'Takeaway'),
      h('div', { class: 'boardLead' }, h('div', { class: 'grow' }, h('h2', {}, 'Pickup counter'), h('small', {}, `${count(list.length, 'order')} open · ${rs(list.reduce((s, c) => s + c.total, 0))}`)),
        h('button', { id: 'takeaway', class: 'primary', onclick: () => openSell({ type: 'takeaway' }) }, icon('Bag'), 'New takeaway')),
      h('div', { class: 'counter' }, list.map(c => jobCard(c, draw, readyUp(c)))),
      !list.length && h('p', { class: 'muted' }, 'No takeaway orders waiting.'));
  };
  await draw();
  every(5000, draw);
}

/* ---------- kitchen ---------- */
const clock = since => {
  const s = Math.max(0, Math.floor((Date.now() - new Date(since)) / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
async function kitchen() {
  const next = { new: 'preparing', preparing: 'ready', ready: 'served' };
  let seen = '', history = false, data;
  const mark = async (lines, status) => { for (const l of lines) await api(`/api/lines/${l.id}/status`, { status }); await draw(); };
  // ticket numbers restart each morning, so the order is part of the key
  const group = lines => Object.values(Object.groupBy(lines, l => `${l.order_id}:${l.kot}`));
  const where = t => (t[0].table_name ? `Table ${t[0].table_name}` : `${t[0].type === 'delivery' ? 'Delivery' : 'Token'} ${t[0].token}`);
  const ticket = t => {
    const status = history ? 'served' : t.every(l => l.kitchen === 'ready') ? 'ready' : t.some(l => l.kitchen !== 'new') ? 'preparing' : 'new';
    // the same 15 minutes the overview calls late
    const late = !history && status !== 'ready' && Date.now() - new Date(t[0].sent_at) >= 15 * 60000;
    const whole = to => run(async () => {
      const before = t.map(l => ({ ...l }));
      await mark(to === 'ready' && !history ? t.filter(l => l.kitchen !== 'ready') : t, to);
      toast(`${where(t)}: ${to}`, false, { label: 'Undo', run: run(async () => { for (const l of before) await api(`/api/lines/${l.id}/status`, { status: l.kitchen }); await draw(); }) });
    });
    return h('article', { class: late ? 'ticket late' : 'ticket', 'data-status': status },
      h('div', { class: 'top' }, h('b', {}, where(t)), history ? h('span', { class: 'timer' }, 'Served') : h('span', { class: 'timer', 'data-since': t[0].sent_at, title: late ? 'Over 15 minutes' : 'Time since sent' }, clock(t[0].sent_at))),
      h('small', { class: 'meta' }, `KOT ${t[0].kot} · ${t[0].sent_at.slice(11, 16)} · ${t[0].type}${late ? ' · late' : ''}`),
      t[0].order_note && h('p', { class: 'hint' }, t[0].order_note),
      h('ul', {}, t.map(l => h('li', {}, h(history ? 'span' : 'button', { id: `kline-${l.id}`, class: `kline ${l.kitchen}`, onclick: !history && run(async () => {
        const to = next[l.kitchen], from = l.kitchen;
        await mark([l], to);
        if (to === 'served') toast(`Served: ${l.qty} × ${l.name}`, false, { label: 'Undo', run: run(() => mark([l], from)) });
      }) }, h('b', {}, `${l.qty}×`), h('span', {}, l.name, l.note && h('em', {}, l.note), !history && h('small', {}, l.kitchen)))))),
      h('button', { id: `whole-${t[0].order_id}-${t[0].kot}`, class: history ? 'soft' : 'go', onclick: whole(history ? 'ready' : status === 'ready' ? 'served' : 'ready') },
        history ? 'Bring back' : status === 'ready' ? 'All served' : 'All ready'));
  };
  const paint = () => {
    const [live, served, stats] = data;
    updateKitchenBadge(new Set(group(live).filter(lines => lines.every(l => l.kitchen === 'ready')).map(lines => lines[0].order_id)).size);
    const tickets = group(history ? served : live);
    if (history) tickets.reverse();
    const waiting = group(live).filter(t => t.some(l => l.kitchen !== 'ready'));
    const longest = Math.max(0, ...waiting.map(t => Math.floor((Date.now() - new Date(t[0].sent_at)) / 60000)));
    if(me.role==='staff') return show(staffKitchen({live,served,history,view:v=>{history=v;paint();},paint,mark,clock}));
    show(h('h1', {}, 'Kitchen tickets'),
      tabs([['live', `Live · ${group(live).length}`], ['history', `History · ${group(served).length}`]], history ? 'history' : 'live', k => { history = k === 'history'; paint(); }),
      h('p', { class: 'muted' }, history ? 'Served today, newest first.' : 'Tap a dish to move it on: new, preparing, ready, served.'),
      stats && h('div', { class: 'daily compact' },
        tile(0, 'Kitchen', 'Waiting now', String(waiting.length), `${count(waiting.flat().filter(l => l.kitchen !== 'ready').length, 'line')} to make`),
        tile(longest >= 15 ? 'Alert' : 1, 'Time', 'Longest wait', ago(longest), 'Late after 15 minutes'),
        tile(2, 'Orders', 'Sent today', String(stats.kitchen.dishes), `dishes on ${count(stats.kitchen.tickets, 'ticket')}`)),
      h('div', { class: 'tickets' }, tickets.map(ticket)),
      !tickets.length && h('p', {}, history ? 'Nothing served yet today.' : 'No tickets waiting.'),
      stats && rotator('kitchen', [
        { tab: 'By hour', title: 'Tickets by hour today', note: 'When the kitchen is busy', kind: 'bars', empty: 'No tickets yet today.', data: stats.kitchen.hours.map(x => ({ label: x.hour, value: x.n, text: String(x.n) })) },
        { tab: 'Most made', title: 'Most made today', note: 'Dishes sent to the kitchen', kind: 'ranks', empty: 'Nothing made yet today.', data: stats.kitchen.top.map(x => ({ label: x.name, value: x.qty, text: String(x.qty) })) },
      ]));
  };
  const draw = async () => {
    const fresh = await Promise.all([api('/api/kitchen'), api('/api/kitchen?served'), me.role === 'owner' ? api('/api/insights') : null]);
    const state = JSON.stringify([fresh, Math.floor(Date.now() / 60000)]);
    if (state === seen) return;
    seen = state;
    data = fresh;
    paint();
  };
  await draw();
  every(3000, draw);
  const tick = setInterval(() => {
    if (!main.querySelector('.tickets')) return clearInterval(tick); // the screen was left
    for (const el of main.querySelectorAll('[data-since]')) {
      el.textContent=clock(el.dataset.since);
      el.closest('.kitchenCard')?.classList.toggle('overdue',Date.now()-new Date(el.dataset.since)>=900000);
    }
  }, 1000);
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
  let seen = '';
  const draw = async () => {
    const rows = await api('/api/deliveries');
    if (JSON.stringify(rows) === seen) return;
    seen = JSON.stringify(rows);
    show(h('h1', {}, 'Deliveries'), h('div', { class: 'card' }, table(['Token', 'Customer', 'Address', 'Bill', 'Rider', 'Status', ''], rows.map(o => [o.token, `${o.customer_name || ''} ${o.customer_phone || ''}`, o.address,
      o.total == null ? 'not billed' : rs(o.total), o.rider || '—', o.delivery || 'waiting',
      h('div', { class: 'row' }, h('button', { id: `rider-${o.id}`, onclick: set(o, 'assigned') }, 'Rider'), h('button', { id: `out-${o.id}`, onclick: set(o, 'out') }, 'Out'), h('button', { id: `delivered-${o.id}`, onclick: set(o, 'delivered') }, 'Delivered'),
        o.customer_phone && h('a', { href: whatsapp(o.customer_phone, `${me.settings.name}: your order (token ${o.token}) is on the way${o.rider ? ` with ${o.rider}` : ''}.`), target: '_blank', rel: 'noopener' }, 'WhatsApp'))]))));
  };
  await draw();
  every(5000, draw);
}

/* ---------- orders: every bill of a day ---------- */
const PAY = { cash: 'Cash', upi: 'UPI', card: 'Card', wallet: 'Wallet', points: 'Points', due: 'Due', nc: 'No charge' };
async function bills(date = day(), only = 'all') {
  const [rows, floorNow] = await Promise.all([api(`/api/bills?date=${date}`), date === day() ? api('/api/floor') : null]);
  const modes = b => JSON.parse(b.payments).map(p => p.mode);
  const kept = rows.filter(b => !b.cancel_reason);
  const cancel = b => run(async () => {
    const v = await ask(`Cancel bill ${b.fy}/${b.number}`, [{ name: 'reason', label: 'Reason', required: true }], 'Cancel the bill',
      h('p', { class: 'muted' }, 'The bill stays on record. Its order reopens so you can bill it again.'));
    if (v) { await api(`/api/bills/${b.uid}/cancel`, v); await bills(date, only); }
  });
  const find = e => { const q = e.target.value.toLowerCase(); for (const r of main.querySelectorAll('.orderRow')) r.hidden = !r.firstChild.textContent.toLowerCase().includes(q); };
  const filters = [['all', `All · ${rows.length}`], ...Object.entries(PAY).map(([k, label]) => [k, label, rows.filter(b => !b.cancel_reason && modes(b).includes(k)).length]).filter(f => f[2]).map(([k, label, n]) => [k, `${label} · ${n}`]),
    ...(rows.length > kept.length ? [['cancelled', `Cancelled · ${rows.length - kept.length}`]] : [])];
  const shown = rows.filter(b => only === 'all' || (only === 'cancelled' ? b.cancel_reason : !b.cancel_reason && modes(b).includes(only)));
  const total = kept.filter(b => !modes(b).includes('nc')).reduce((s, b) => s + b.total, 0), paying = kept.filter(b => !modes(b).includes('nc')).length;
  const pending = floorNow?.queue || [];
  const card = b => {
    const pay = b.cancel_reason ? 'cancelled' : modes(b)[0];
    const where = b.table_name ? (/^\d+$/.test(b.table_name) ? `T${b.table_name}` : b.table_name) : b.type === 'delivery' ? 'DL' : 'TK';
    const minutes = b.opened_at ? Math.max(0, Math.round((new Date(b.created_at) - new Date(b.opened_at)) / 60000)) : null;
    return h('div', { class: 'orderRow' },
      h('button', { id: `bill-${b.uid}`, class: 'orderCard', 'data-pay': pay, onclick: run(() => billDialog(b.uid)) },
        h('span', { class: 'where' }, where),
        h('span', { class: 'grow' }, h('b', {}, b.customer || (b.table_name ? `Table ${b.table_name}` : b.type[0].toUpperCase() + b.type.slice(1))),
          h('small', {}, [`${b.fy}/${b.number}`, b.created_at.slice(11, 16), minutes != null && ago(minutes), b.user].filter(Boolean).join(' · ')),
          b.cancel_reason && h('small', {}, `Cancelled: ${b.cancel_reason}`)),
        h('span', { class: 'side' }, h('strong', {}, rs(b.total)), h('em', {}, b.cancel_reason ? 'Cancelled' : modes(b).map(m => PAY[m] || m).join(' + ')))),
      me.role === 'owner' && !b.cancel_reason && h('button', { class: 'danger', 'aria-label': `Cancel bill ${b.fy}/${b.number}`, onclick: cancel(b) }, 'Cancel'));
  };
  const amounts = Object.entries(PAY).map(([k, label]) => ({ label, value: kept.flatMap(b => JSON.parse(b.payments)).filter(p => p.mode === k).reduce((s, p) => s + p.amount, 0) })).filter(x => x.value).map(x => ({ ...x, text: rs(x.value) }));
  const hourly = Object.entries(Object.groupBy(kept, b => b.created_at.slice(11, 13))).sort().map(([hour, list]) => ({ label: `${hour}:00`, value: list.length, text: String(list.length) }));
  const kinds = Object.entries(Object.groupBy(kept, b => b.type)).map(([type, list]) => ({ label: { dine: 'Dine in', takeaway: 'Takeaway', delivery: 'Delivery' }[type], value: list.reduce((s, b) => s + b.total, 0), text: `${rs(list.reduce((s, b) => s + b.total, 0))} · ${list.length}` }));
  if(me.role==='staff') return show(h('h1',{},'Orders'),
    h('div',{class:'splitLine'},h('h2',{},date===day()?'Today':date),h('b',{},count(kept.length,'bill'),' · ',rs(total))),
    h('div',{class:'orderSearch'},h('input',{type:'search',placeholder:'Find bill, customer, table or payment','aria-label':'Search orders',oninput:find}),
      h('input',{type:'date',value:date,'aria-label':'Date',onchange:e=>bills(e.target.value)})),
    h('div',{class:'orderList'},shown.map(card)), !rows.length && h('p',{class:'muted'},'No bills on this day.'));
  show(h('h1', {}, 'Orders'),
    h('div', { class: 'row' }, h('input', { type: 'date', value: date, 'aria-label': 'Date', onchange: e => bills(e.target.value) }),
      h('input', { class: 'grow', placeholder: 'Find bill, customer, table or payment', 'aria-label': 'Find a bill', oninput: find })),
    me.role === 'owner' && h('div', { class: 'daily compact' },
      tile(0, 'Sales', 'Billed', rs(total), count(paying, 'paid bill')),
      tile(1, 'Orders', 'Average bill', rs(paying ? Math.round(total / paying) : 0), 'No-charge left out'),
      tile(2, 'Customer Dues', 'On account', rs(amounts.find(x => x.label === 'Due')?.value || 0), 'Put on credit that day. Dues has what is still owed')),
    me.role === 'owner' && kept.length > 0 && rotator('orders', [
      { tab: 'Paid by', title: 'How it was paid', note: `${count(kept.length, 'bill')}`, kind: 'ranks', data: amounts },
      { tab: 'By hour', title: 'Bills by hour', note: 'When the day was busy', kind: 'bars', data: hourly },
      { tab: 'Order type', title: 'Where it was eaten', note: 'Amount and number of bills', kind: 'ranks', data: kinds },
    ]),
    pending.length > 0 && h('a', { id: 'still-open', class: 'takeCard', href: '#floor', 'data-status': 'preparing' },
      h('i', { class: 'takeIcon' }, icon('Time')), h('span', { class: 'grow' }, h('b', {}, `${count(pending.length, 'order')} still open`), h('small', {}, 'Not billed yet. See them on Tables.')),
      h('span', { class: 'side' }, h('strong', {}, rs(pending.reduce((s, c) => s + c.total, 0))))),
    rows.length > 0 && tabs(filters, only, k => run(() => bills(date, k))()),
    h('div', { class: 'orderList' }, shown.map(card)),
    !rows.length && h('p', { class: 'muted' }, 'No bills on this day.'));
}

/* ---------- customer dues ---------- */
const retries = {}; // one id per collection until it is saved, so a lost reply cannot count the money twice

const METHODS = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }];
const ageOf = at => Math.max(0, Math.round((new Date(`${day()}T12:00`) - new Date(`${at.slice(0, 10)}T12:00`)) / 864e5));
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const tabs = (list, current, pick) => h('div', { class: 'tabs' }, list.map(([k, label]) =>
  h('button', { id: `tab-${k}`, 'aria-pressed': String(k === current), class: k === current ? 'on' : '', onclick: () => pick(k) }, label)));
const tile = (tone, ico, label, value, note, onclick) => h(onclick ? 'button' : 'div', { class: `dailyMetric dm${tone}`, onclick },
  h('span', {}, icon(ico), label, onclick && icon('Arrow')), h('strong', {}, value), h('small', {}, note));
const duesPage = () => customers({ tab: 'dues' });

async function customers({ tab = 'dashboard', filter = 'all', message = `Hello {name}, we miss you at ${me.settings.name}!`, heading } = {}) {
  if(me.role==='staff' && tab==='dashboard') tab='people';
  const [all, { owed, bills, collections }, feedback] = await Promise.all([api('/api/customers'), api('/api/dues'), api('/api/feedback')]);
  for (const k of Object.keys(retries)) delete retries[k]; // the page now shows what was saved, so anything typed next is new
  heading ||= tab === 'dues' ? 'Customer Dues' : 'Customers';
  const go = next => run(() => customers({ tab, filter, message, heading, ...next }))();
  const again = () => customers({ tab, filter, message: $('#msg')?.value ?? message, heading });

  // one card per person: what they owe across all their bills
  const debtors = [...bills.reduce((m, b) => m.set(b.customer_id, [...(m.get(b.customer_id) || []), b]), new Map()).values()]
    .map(list => ({ id: list[0].customer_id, name: list[0].name || list[0].phone, phone: list[0].phone, bills: list, owed: list.reduce((s, b) => s + b.owed, 0), age: ageOf(list[0].created_at) }))
    .sort((x, y) => y.age - x.age || y.owed - x.owed);
  const quiet = all.filter(c => !c.last_visit || c.last_visit.slice(0, 10) < day(-30));
  const month = day().slice(5, 7);
  const birthdays = all.filter(c => c.birthday.split('-').at(-2) === month);
  const average = feedback.length ? (feedback.reduce((s, f) => s + f.rating, 0) / feedback.length).toFixed(1) : '—';

  const collect = d => run(async () => {
    const clears = amount => {
      let left = paise(amount);
      if (!(left > 0)) return 'Enter the amount received.';
      if (left > d.owed) return `That is more than the ${rs(d.owed)} owed.`;
      const parts = [];
      for (const b of d.bills) { if (!left) break; const take = Math.min(left, b.owed); left -= take; parts.push(`bill ${b.fy}/${b.number} ${take === b.owed ? 'paid off' : `down by ${rs(take)}`}`); }
      return `Oldest first: ${parts.join(', ')}. Still owed: ${rs(d.owed - paise(amount))}.`;
    };
    let left;
    const v = await ask(`Collect from ${d.name}`, [{ name: 'amount', label: `Amount ₹ (owes ${rs(d.owed)})`, type: 'number', value: d.owed / 100, required: true, preview: clears },
      { name: 'mode', label: 'Paid by', type: 'choice', value: 'cash', options: METHODS }], { label: 'Record', lost: LOST, save: async v => {
      const key = `${d.id}:${d.owed}:${v.amount}:${v.mode}`;
      ({ owed: left } = await api(`/api/dues/customer/${d.id}/collect`, { amount: paise(v.amount), mode: v.mode, request: (retries[key] ||= newId()) }));
      delete retries[key];
    } });
    if (!v) return;
    await saved(again, `Collected ${rs(paise(v.amount))} from ${d.name}. ${left ? `${rs(left)} still owed.` : 'Nothing more owed.'}`);
    changed(`person-${d.id}`);
  });
  const reverse = c => run(async () => {
    const v = await ask(`Reverse ${rs(c.amount)} from ${c.name}`, [{ name: 'reason', label: 'Reason', required: true }], 'Reverse',
      h('p', { class: 'muted' }, 'Both entries stay on record, and the amount is owed again.'));
    if (v) { await api(`/api/collections/${c.id}/reverse`, v); await again(); }
  });
  const topUp = c => run(async () => {
    const id = attempt();
    const v = await ask(`Add to ${c.name}'s wallet`, [{ name: 'amount', label: 'Amount received ₹', type: 'number', required: true }, MONEY_MODE],
      { label: 'Save', lost: LOST, save: async v => { await api('/api/wallet', { customer_id: c.id, amount: paise(v.amount), mode: v.mode, request: id(v) }); } });
    if (v) await saved(again, `${rs(paise(v.amount))} added to ${c.name}'s wallet`);
  });

  const dashboard = () => {
    const band = (from, to) => debtors.flatMap(d => d.bills).filter(b => ageOf(b.created_at) >= from && ageOf(b.created_at) <= to).reduce((s, b) => s + b.owed, 0);
    const group = test => all.filter(test).length;
    const findings = [
      debtors.length && { tone: debtors[0].age > 30 ? 'urgent' : 'warn', title: `${debtors[0].name} has owed longest`, detail: `${rs(debtors[0].owed)}, oldest bill ${debtors[0].age ? `${count(debtors[0].age, 'day')} old` : 'from today'}.`, href: '#dues', act: () => go({ tab: 'dues' }) },
      { tone: owed ? 'warn' : 'good', title: owed ? `${rs(owed)} to collect` : 'Nobody owes anything', detail: owed ? `From ${count(debtors.length, 'customer')}.` : 'Every bill is paid.', href: '#dues', act: () => go({ tab: 'dues' }) },
      quiet.length && { tone: 'warn', title: `${count(quiet.length, 'customer')} not seen in 30 days`, detail: 'A WhatsApp note from the People tab may bring some back.', href: '#customers', act: () => go({ tab: 'people', filter: 'quiet' }) },
      birthdays.length && { tone: 'good', title: `${count(birthdays.length, 'birthday')} this month`, detail: birthdays.slice(0, 3).map(c => c.name || c.phone).join(', '), href: '#customers', act: () => go({ tab: 'people', filter: 'birthday' }) },
      feedback.length && { tone: 'good', title: `Feedback averages ${average} of 5`, detail: count(feedback.length, 'rating'), href: '#customers', act: () => go({ tab: 'feedback' }) },
    ].filter(Boolean);
    const slides = [
      { tab: 'Age of dues', title: 'How old the dues are', note: 'Money still to collect, by the age of the bill', kind: 'bars', empty: 'Nothing is owed.',
        data: [['0 to 7 days', 0, 7], ['8 to 30 days', 8, 30], ['Over 30 days', 31, 1e6]].map(([label, from, to]) => ({ label, value: band(from, to), text: rs(band(from, to)), mark: from > 30 })) },
      { tab: 'Visits', title: 'How often people come', note: 'By number of bills', kind: 'ring', empty: 'No visits yet.',
        data: [['Once', c => c.visits === 1], ['2 to 4', c => c.visits > 1 && c.visits < 5], ['5 or more', c => c.visits >= 5]].map(([label, test]) => ({ label, value: group(test), text: String(group(test)) })) },
      { tab: 'Owes most', title: 'Who owes the most', note: 'Across all their open bills', kind: 'ranks', empty: 'Nothing is owed.',
        data: [...debtors].sort((x, y) => y.owed - x.owed).slice(0, 5).map(d => ({ label: d.name, value: d.owed, text: rs(d.owed) })) },
      { tab: 'Seen lately', title: 'Seen lately', note: 'Customers who came in the last 30 days', kind: 'ring', empty: 'No customers yet.',
        data: [{ label: 'Seen', value: all.length - quiet.length, text: String(all.length - quiet.length) }, { label: 'Quiet', value: quiet.length, text: String(quiet.length) }] },
    ];
    return [h('div', { class: 'daily' },
      tile(0, 'Customer Dues', 'To collect', rs(owed), count(debtors.length, 'customer'), () => go({ tab: 'dues' })),
      tile(1, 'Customers', 'Customers', String(all.length), `${rs(all.reduce((s, c) => s + c.wallet, 0))} held in wallets`, () => go({ tab: 'people', filter: 'all' })),
      tile(2, 'Time', 'Quiet for 30 days', String(quiet.length), 'Send them a note', () => go({ tab: 'people', filter: 'quiet' }))),
    h('div', { class: 'managerGrid' }, h('section', {}, rotator('customers', slides)), h('section', {}, debrief(findings)))];
  };

  const duesTab = () => [
    h('div', { class: 'card outstanding' }, h('small', {}, `Outstanding · ${count(bills.length, 'open bill')}`), h('b', {}, rs(owed))),
    debtors.length ? h('div', { class: 'people-grid' }, debtors.map(d => h('div', { id: `person-${d.id}`, class: `card person ${d.age > 30 ? 'old' : d.age > 7 ? 'ageing' : ''}` },
      h('div', { class: 'row' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, d.name[0].toUpperCase()), h('div', { class: 'grow' }, h('h3', {}, d.name), h('small', { class: 'muted' }, d.phone)),
        h('span', { class: 'badge' }, d.age ? `${count(d.age, 'day')} old` : 'today')),
      h('strong', { class: 'amount' }, rs(d.owed)),
      // the longer it has waited, the further round the dial
      h('div', { class: 'age', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.min(100, Math.max(4, (d.age / 45) * 100))}%` })),
      h('details', {}, h('summary', {}, count(d.bills.length, 'bill')), d.bills.map(b => h('div', { class: 'review' },
        h('div', { class: 'grow' }, h('b', {}, `Bill ${b.fy}/${b.number}`), h('div', { class: 'muted' }, `${b.created_at.slice(0, 10)} · total ${rs(b.total)} · owes ${rs(b.owed)}`)),
        h('button', { onclick: run(() => billDialog(b.uid)) }, 'View')))),
      h('div', { class: 'row end' },
        h('a', { class: 'soft', 'aria-label': `WhatsApp ${d.name}`, href: whatsapp(d.phone, `${me.settings.name}: ${rs(d.owed)} is pending on your account.`), target: '_blank', rel: 'noopener' }, 'WhatsApp'),
        h('button', { id: `collect-${d.id}`, class: 'primary', 'aria-label': `Collect from ${d.name}`, onclick: collect(d) }, 'Collect')))))
      : h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Nobody owes anything. To put a bill on account, give the customer’s phone number when billing.')),
    collections.length > 0 && h('div', { class: 'card' }, h('h2', {}, 'Recent collections'), collections.map(c => h('div', { class: 'review' },
      h('div', { class: 'grow' }, h('b', {}, c.name), h('div', { class: 'muted' }, `Bill ${c.fy}/${c.number} · ${c.created_at.slice(0, 16).replace('T', ' ')} · ${c.mode} · by ${c.user}`)),
      h('strong', {}, rs(c.amount)),
      c.reversed ? h('span', { class: 'badge bad' }, 'reversed') : me.role === 'owner' && h('button', { class: 'danger', onclick: reverse(c) }, 'Reverse'))))];

  const peopleTab = () => {
    const rows = { all, quiet, birthday: birthdays }[filter];
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, [['all', 'Everyone'], ['quiet', 'Not seen in 30 days'], ['birthday', 'Birthday this month']].map(([k, l]) => h('button', { class: filter === k ? 'on' : '', onclick: () => go({ filter: k, message: $('#msg').value }) }, l))),
      h('label', {}, 'WhatsApp message ({name} is replaced)', h('input', { id: 'msg', value: message })),
      table(['Name', 'Phone', 'Visits', 'Points', 'Wallet', 'Owes', ''], rows.map(c => [c.name, c.phone, c.visits, c.points, rs(c.wallet), c.owes ? rs(c.owes) : '—',
        h('div', { class: 'row' },
          h('button', { 'aria-label': `WhatsApp ${c.name}`, onclick: () => window.open(whatsapp(c.phone, $('#msg').value.replaceAll('{name}', c.name)), '_blank', 'noopener') }, 'WhatsApp'),
          h('button', { id: `topup-${c.id}`, 'aria-label': `Top up ${c.name}'s wallet`, onclick: topUp(c) }, 'Top up'))])));
  };
  const feedbackTab = () => h('div', { class: 'card' }, h('h2', {}, `Feedback · average ${average} of 5`),
    table(['When', 'Bill', 'Rating', 'Comment'], feedback.map(f => [f.created_at.replace('T', ' '), `${f.fy}/${f.number}`, '★'.repeat(f.rating), f.comment])));

  show(h('h1', {}, heading),
    tabs([['dashboard', 'Dashboard'], ['dues', `Dues${debtors.length ? ` · ${debtors.length}` : ''}`], ['people', 'People'], ['feedback', 'Feedback']].filter(([k])=>me.role==='owner'||k!=='dashboard'), tab, k => go({ tab: k })),
    { dashboard, dues: duesTab, people: peopleTab, feedback: feedbackTab }[tab]());
}

/* ---------- stock and expenses ---------- */
const qtyText = (q, unit) => `${Math.round(q * 1000) / 1000} ${unit}`;
const basket = new Map(); // ingredient id -> quantity to order, kept while moving between screens

async function stockPage(tab = 'shelf') {
  const [items, vendors, purchases, recipes] = await Promise.all([api('/api/stock'), api('/api/e/vendors'), api('/api/purchases'), me.role === 'owner' ? api('/api/e/recipes') : []]);
  const owner = me.role === 'owner';
  const after = fn => run(async () => { if (await fn() !== false) await saved(() => stockPage(tab)); });
  const goods = p => p.lines.map(l => `${l.qty} ${l.unit} ${l.name}`).join(', ');
  const newOrder = after(async () => {
    const usable = vendors.filter(v => v.active);
    if (!usable.length) { toast('Add a vendor first', true); return false; }
    const v = await ask('New purchase order', [{ name: 'vendor_id', label: 'Vendor', type: 'select', value: usable[0].id, options: opts(usable) },
      ...items.map(i => ({ name: `q${i.id}`, label: `${i.name} (${i.unit})${i.low ? ', low' : ''}`, type: 'number', value: basket.get(i.id) ?? '' }))],
    { label: 'Create', save: async v => { await api('/api/purchases', { vendor_id: v.vendor_id, lines: items.filter(i => Number(v[`q${i.id}`]) > 0).map(i => ({ ingredient_id: i.id, qty: Number(v[`q${i.id}`]) })) }); } });
    if (!v) return false;
    basket.clear();
    tab = 'orders';
  });
  const receive = p => after(async () => {
    const v = await ask(`Received from ${p.vendor}`, [{ name: 'bill_no', label: 'Vendor bill number' }, ...p.lines.map(l => ({ name: `c${l.ingredient_id}`, label: `Amount for ${l.qty} ${l.unit} ${l.name} ₹`, type: 'number' }))],
      { label: 'Add to stock', save: async v => { await api(`/api/purchases/${p.id}/receive`, { bill_no: v.bill_no, costs: Object.fromEntries(p.lines.map(l => [l.ingredient_id, paise(v[`c${l.ingredient_id}`])])) }); } },
      h('p', { class: 'muted' }, 'No bill yet? Leave the amounts empty and use Enter bill later.'));
    if (!v) return false;
  });
  const payVendor = p => after(async () => {
    const id = attempt();
    const v = await ask(`Pay ${p.vendor}`, [{ name: 'amount', label: 'Amount paid ₹', type: 'number', value: (p.amount - p.paid) / 100, required: true }, MONEY_MODE],
      { label: 'Record', lost: LOST, save: async v => { await api(`/api/purchases/${p.id}/pay`, { amount: paise(v.amount), mode: v.mode, request: id(v) }); } });
    if (!v) return false;
  });
  const enterBill = p => after(async () => {
    const v = await ask(`Bill from ${p.vendor}`, [{ name: 'bill_no', label: 'Vendor bill number', value: p.bill_no }, { name: 'amount', label: 'Bill amount ₹', type: 'number', value: p.amount ? p.amount / 100 : '', required: true }],
      { label: 'Save', save: async v => { await api(`/api/purchases/${p.id}/bill`, { bill_no: v.bill_no, amount: paise(v.amount) }); } });
    if (!v) return false;
  });
  const move = (i, reason) => run(async () => {
    const id = attempt();
    const v = await ask(`${{ purchase: 'Purchase', wastage: 'Wastage', adjust: 'Correction' }[reason]}: ${i.name}`, [
      { name: 'qty', label: `Quantity (${i.unit})${reason === 'adjust' ? ', negative to reduce' : ''}`, type: 'number', required: true },
      ...(reason === 'purchase' ? [{ name: 'cost', label: 'Amount paid in cash ₹', type: 'number' }, { name: 'vendor_id', label: 'Vendor', type: 'select', options: [{ value: '', label: 'None' }, ...opts(vendors)] }] : []),
    ], { label: 'Save', lost: LOST, save: async v => { await api('/api/stock/move', { ingredient_id: i.id, reason, qty: Number(v.qty), cost: paise(v.cost), vendor_id: v.vendor_id, request: id(v) }); } });
    if (!v) return;
    await saved(() => stockPage(tab), `${i.name} updated`);
    changed(`ing-${i.id}`);
  });
  const FIELDS = fieldsFor({ items: [], ingredients: items });
  const add = entity => run(async () => {
    const fields = entity === 'recipes' ? fieldsFor({ items: await api('/api/e/items'), ingredients: items }).recipes : FIELDS[entity];
    if (await editRow(entity, null, fields)) await stockPage(tab);
  });
  // what a week would use, less what is there; with no sales yet, back up to four times the warning level
  const suggest = i => Math.max(1, Math.ceil((i.per_day ? i.per_day * 7 : i.low_at * 4) - i.stock));
  const shelf = [...items].sort((a, b) => b.low - a.low || (a.days_left ?? 1e9) - (b.days_left ?? 1e9) || a.name.localeCompare(b.name));
  const coming = new Set(purchases.filter(p => p.status === 'ordered').flatMap(p => p.lines.map(l => l.ingredient_id)));
  const low = shelf.filter(i => i.low && !coming.has(i.id)); // what still has to be ordered
  // most pressing first; something already ordered is not asked for twice
  const groups = [
    ['out', 'Run out', low.filter(i => i.stock <= 0)],
    ['soon', 'Buy soon', low.filter(i => i.stock > 0)],
    ['coming', 'On the way', shelf.filter(i => i.low && coming.has(i.id))],
    ['fine', 'Enough for now', shelf.filter(i => !i.low)],
  ];

  // counting: type what is on the shelf, Enter moves to the next one
  const saveCount = run(async () => {
    const counted = [...document.querySelectorAll('input[data-count-of]')].filter(x => x.value !== '');
    if (!counted.length) return toast('Type a count first', true);
    const button = document.getElementById('save-count');
    let fixed = 0, done = 0;
    try {
      for (const x of counted) {
        button.textContent = `Saving ${done + 1} of ${counted.length}`;
        if ((await api('/api/stock/count', { ingredient_id: Number(x.dataset.countOf), counted: x.value, seen: await x.level, request: x.dataset.request })).change) fixed++;
        done++;
      }
    } catch (e) {
      // the typed counts stay in their boxes, and saving one twice changes nothing
      button.textContent = 'Save count';
      throw new Error(`${done} of ${counted.length} saved. ${e.message}. Press Save count again.`);
    }
    await saved(() => stockPage('shelf'), fixed ? `${count(fixed, 'level')} corrected` : 'The shelf matches the records');
  });
  const nextBox = e => {
    if (e.key !== 'Enter') return;
    const boxes = [...document.querySelectorAll('input[data-count-of]')];
    (boxes[boxes.indexOf(e.target) + 1] || document.getElementById('save-count')).focus();
  };

  // the bar is full at three times the warning level, or at what is there if that is more; the mark is the warning level
  const level = i => {
    const full = Math.max(i.stock, i.low_at * 3, 1e-9);
    return h('span', { class: 'level', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(0, Math.round((i.stock / full) * 100))}%` }), i.low_at > 0 && h('u', { style: `left:${Math.round((i.low_at / full) * 100)}%` }));
  };
  const chip = i => (!i.low ? 'In stock' : coming.has(i.id) ? 'On order' : i.stock <= 0 ? 'Run out' : 'Reorder');
  const row = i => h('li', { id: `ing-${i.id}`, class: basket.has(i.id) ? 'picked' : null },
    h('span', { class: 'head' }, h('b', {}, i.name), h('em', {}, chip(i))),
    h('strong', {}, i.stock < 0 ? 'Recount' : qtyText(i.stock, i.unit)),
    level(i),
    h('small', {}, [i.low_at > 0 && (i.stock < i.low_at ? `${qtyText(Math.round((i.low_at - i.stock) * 1000) / 1000, i.unit)} under the ${qtyText(i.low_at, i.unit)} minimum` : `Alert at or below ${qtyText(i.low_at, i.unit)}`), i.days_left == null ? 'No recent use' : `about ${count(i.days_left, 'day')} left`].filter(Boolean).join(' · ')),
    tab === 'count'
      ? h('input', { type: 'number', step: 'any', min: 0, inputmode: 'decimal', 'data-count-of': i.id, 'aria-label': `Counted ${i.name} in ${i.unit}`, placeholder: `count (${i.unit})`, onkeydown: nextBox, onchange: e => {
          e.target.dataset.request = newId();
          e.target.level = api('/api/stock').then(rows => rows.find(r => r.id === i.id).stock);
        } })
      : h('div', { class: 'stockActions' }, [['Buy', 'purchase'], ['Waste', 'wastage'], ['Fix', 'adjust']].map(([label, reason]) => h('button', { id: `${reason}-${i.id}`, 'aria-label': `${label} ${i.name}`, onclick: move(i, reason) }, label)),
        h('button', { id: `pick-${i.id}`, class: basket.has(i.id) ? 'on' : '', 'aria-pressed': String(basket.has(i.id)), 'aria-label': `Add ${i.name} to the order`, onclick: run(() => { basket.has(i.id) ? basket.delete(i.id) : basket.set(i.id, suggest(i)); return stockPage(tab); }) }, basket.has(i.id) ? '✓' : '+')));

  const toArrive = purchases.filter(p => p.status === 'ordered').length;
  const shelfView = () => [
    h('div', { class: 'row' },
      low.length > 0 && tab !== 'count' && h('button', { id: 'add-low', class: 'primary', onclick: run(() => { for (const i of low) basket.set(i.id, suggest(i)); return stockPage(tab); }) }, 'Add all low to the order'),
      low.length > 0 && tab !== 'count' && vendors.filter(v => v.active && v.phone).map(v => h('a', { class: 'soft', href: whatsapp(v.phone, `Hello ${v.name}, we need: ${low.map(i => i.name).join(', ')}`), target: '_blank', rel: 'noopener' }, `WhatsApp ${v.name}`)),
      items.length > 0 && h('button', { id: 'count-shelf', onclick: run(async () => {
        await stockPage(tab === 'count' ? 'shelf' : 'count');
        document.querySelector('input[data-count-of]')?.focus();
      }) }, tab === 'count' ? 'Stop counting' : 'Count the shelf'),
      tab === 'count' && h('button', { id: 'save-count', class: 'primary', onclick: saveCount }, 'Save count'),
      h('span', { class: 'grow' }),
      owner && h('button', { onclick: add('ingredients') }, 'Add ingredient'),
      owner && items.length > 0 && h('button', { onclick: add('recipes') }, 'Add recipe')),
    toArrive > 0 && h('p', { class: 'hint' }, `${count(toArrive, 'order')} still to arrive. `, h('button', { onclick: run(() => stockPage('orders')) }, 'Mark received')),
    owner && items.length > 0 && !recipes.length && h('p', { class: 'hint' }, 'No recipes yet, so stock does not fall on its own when a dish is sold.'),
    owner && items.length > 0 && tab !== 'count' && h('div', { class: 'card shelfShare' },
      h('h2', {}, 'The shelf at a glance'),
      h('div', { class: 'share', 'aria-hidden': 'true' }, groups.filter(([, , list]) => list.length).map(([key, , list]) => h('i', { class: key, style: `flex:${list.length}` }))),
      h('ul', {}, groups.map(([key, label, list]) => h('li', {}, h('i', { class: key }), `${label} `, h('b', {}, list.length))))),
    ...(items.length ? groups.filter(([, , list]) => list.length).map(([key, label, list]) => h('section', { class: `stockGroup ${key}` }, h('h2', {}, `${label} · ${list.length}`), h('ul', { class: 'stockCards' }, list.map(row))))
      : [h('div', { class: 'card' }, h('h2', {}, 'The shelf is empty'), h('p', { class: 'muted' }, 'Add your ingredients, then a recipe for each dish. Every sale then lowers the stock on its own.'))]),
    basket.size > 0 && tab !== 'count' && h('div', { class: 'basket' }, h('span', { class: 'grow' }, `${count(basket.size, 'ingredient')} picked: ${items.filter(i => basket.has(i.id)).map(i => `${basket.get(i.id)} ${i.unit} ${i.name}`).join(', ')}`), h('button', { class: 'primary', onclick: newOrder }, 'Make purchase order'))];

  const ordersView = () => h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Purchase orders'), h('button', { onclick: newOrder }, 'New purchase order')),
      table(['When', 'Vendor', 'Goods', 'Status', 'Bill', 'Amount', 'Still to pay', ''], purchases.map(p => [p.created_at.slice(0, 10), p.vendor, goods(p), p.status, p.bill_no, p.amount ? rs(p.amount) : p.status === 'received' ? h('span', { class: 'badge bad' }, 'bill not entered') : '', p.amount > p.paid ? rs(p.amount - p.paid) : '',
        h('div', { class: 'row' },
          p.status === 'ordered' && p.vendor_phone && h('a', { href: whatsapp(p.vendor_phone, `Order from ${me.settings.name}: ${goods(p)}`), target: '_blank', rel: 'noopener' }, 'WhatsApp'),
          p.status === 'ordered' && h('button', { onclick: receive(p) }, 'Received'),
          p.status === 'ordered' && h('button', { class: 'danger', onclick: after(() => api(`/api/purchases/${p.id}/cancel`, {})) }, 'Cancel'),
          p.status === 'received' && !p.paid && h('button', { onclick: enterBill(p) }, p.amount ? 'Change bill' : 'Enter bill'),
          p.amount > p.paid && h('button', { onclick: payVendor(p) }, 'Pay'))])));
  const vendorsView = () => h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Vendors'), owner && h('button', { onclick: add('vendors') }, 'Add vendor')),
    table(['Name', 'Phone', ''], vendors.filter(v => v.active).map(v => [v.name, v.phone, owner && h('button', { onclick: run(async () => { if (await editRow('vendors', v, FIELDS.vendors)) await stockPage(tab); }) }, 'Edit')])));

  show(h('h1', {}, 'Pantry'),
    tabs([['shelf', 'Shelf'], ['orders', 'Purchase orders'], ['vendors', 'Vendors']], tab === 'count' ? 'shelf' : tab, k => run(() => stockPage(k))()),
    tab === 'orders' ? ordersView() : tab === 'vendors' ? vendorsView() : shelfView());
}

/* ---------- expenses: one torn receipt each ---------- */
async function expensesPage() {
  const [rows, totals] = await Promise.all([api('/api/expenses'), api('/api/expenses/totals')]);
  const nice = d => new Date(`${d}T12:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const perDay = new Map(totals.days.map(d => [d.day, d.total]));
  if (me.role==='staff') {
    const paint = days => {
      const list=rows.filter(r=>!days||r.created_at.slice(0,10)>=day(1-days));
      show(h('h1',{},'Expenses'),h('div',{class:'splitLine'},h('b',{},rs(list.reduce((sum,r)=>sum+r.amount,0)),' spent'),
        h('button',{class:'go',onclick:newExpense(expensesPage)},'+ Expense')),
        h('select',{'aria-label':'Date range',value:days,onchange:e=>paint(Number(e.target.value))},[[1,'Today'],[7,'7 days'],[30,'30 days'],[0,'All dates']].map(([value,label])=>h('option',{value},label))),
        list.map(e=>h('div',{class:'splitLine card'},h('div',{},h('b',{},e.note),h('small',{},nice(e.created_at.slice(0,10)),' · ',e.user)),h('strong',{},rs(e.amount)))),
        !list.length&&h('p',{class:'muted'},'No expenses recorded.'));
    };
    return paint(1);
  }
  const week = [...Array(7)].map((_, i) => day(i - 6));
  const biggest = [...rows].filter(e => e.created_at.slice(0, 10) >= day(-29)).sort((a, b) => b.amount - a.amount);
  const usual = week.slice(0, 6).reduce((s, d) => s + (perDay.get(d) || 0), 0) / 6;
  const findings = [
    { tone: usual && totals.today > usual * 1.5 ? 'warn' : 'good', title: totals.today ? `${rs(totals.today)} spent today` : 'Nothing spent today', detail: usual ? `The six days before averaged ${rs(Math.round(usual))}.` : 'No spending in the six days before.', href: '#expenses', act: jumpTo('.billDay') },
    biggest[0] && { tone: 'good', title: `Largest in 30 days: ${biggest[0].note}`, detail: `${rs(biggest[0].amount)} on ${nice(biggest[0].created_at.slice(0, 10))}, by ${biggest[0].user}.`, href: '#expenses', act: jumpTo('.billDay') },
  ].filter(Boolean);
  const added = newExpense(expensesPage);
  const days = [...new Set(rows.map(e => e.created_at.slice(0, 10)))];
  show(h('h1', {}, 'Expenses'),
    h('div', { class: 'daily' },
      tile(0, 'Expenses', 'Today', rs(totals.today), 'Cash from the drawer'),
      tile(1, 'Date', 'Last 7 days', rs(totals.week), 'Cash from the drawer'),
      tile(2, 'Reports', 'Last 30 days', rs(totals.month), 'Vendor payments are counted under Pantry')),
    h('div', { class: 'managerGrid' },
      h('section', {}, rotator('spend', [
        { tab: 'Daily', title: 'Spent each day', note: 'The last seven days', kind: 'bars', empty: 'Nothing spent in the last seven days.',
          data: week.map((d, i) => ({ label: i === 6 ? 'Today' : nice(d).split(',')[0], value: perDay.get(d) || 0, text: rs(perDay.get(d) || 0), mark: i === 6 })) },
        { tab: 'Largest', title: 'Where it went', note: 'Largest entries of the last 30 days', kind: 'ranks', empty: 'Nothing spent in 30 days.',
          data: biggest.slice(0, 5).map(e => ({ label: e.note, value: e.amount, text: rs(e.amount) })) }])),
      h('section', {}, debrief(findings))),
    h('button', { class: 'addBill', onclick: added }, icon('Plus'), 'Add an expense'),
    days.length ? days.map(d => h('section', { class: 'billDay' },
      h('h2', {}, nice(d), h('span', {}, rs(perDay.get(d) ?? rows.filter(e => e.created_at.startsWith(d)).reduce((s, e) => s + e.amount, 0)))),
      h('div', { class: 'bills' }, rows.filter(e => e.created_at.startsWith(d)).map(e => h('div', { class: 'bill' },
        h('strong', {}, rs(e.amount)), h('p', {}, e.note), h('small', {}, `${e.created_at.slice(11, 16)} · ${e.user}`))))))
      : h('p', { class: 'muted' }, 'No expenses recorded yet.'));
}

/* ---------- customers, loyalty, marketing, feedback ---------- */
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
const ENTITY_NAMES = { categories: 'section', items: 'item', variations: 'size', addons: 'add-on', tables: 'table', ingredients: 'ingredient', recipes: 'recipe', vendors: 'vendor', customers: 'customer', users: 'person' };
function fieldsFor({ categories = [], items = [], ingredients = [] }) {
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
    users: [text('name', 'Name', { required: true }), { name: 'role', label: 'Role', type: 'select', value: 'staff', options: ['owner', 'staff'].map(v => ({ value: v, label: v })) }, text('pin', 'PIN (leave empty to keep)', { type: 'password' }), active],
  };
  return FIELDS;
}
/** Adds a row, or changes one. Resolves true if something was saved. */
async function editRow(entity, row, fields, defaults = {}) {
  let id;
  const done = await ask(`${row ? 'Edit' : 'Add'} ${ENTITY_NAMES[entity]}`, fields.map(f => ({ ...f, value: row && f.name !== 'pin' ? (f.money ? row[f.name] / 100 : row[f.name]) : defaults[f.name] ?? f.value })), { label: 'Save', save: async typed => {
    const v = { ...typed };
    for (const f of fields) if (f.money) v[f.name] = paise(v[f.name]);
    if (v.remove_photo) v.photo = '';
    delete v.remove_photo;
    if (!v.pin) delete v.pin;
    ({ id } = await api(row ? `/api/e/${entity}/${row.id}` : `/api/e/${entity}`, v));
  } });
  if (!done) return false;
  toast(`${done.name || ENTITY_NAMES[entity]} saved`);
  return row?.id || id;
}

async function manage(entity = 'variations') {
  const [rows, categories, items, ingredients] = await Promise.all([api(`/api/e/${entity}`), api('/api/e/categories'), api('/api/e/items'), api('/api/e/ingredients')]);
  const name = (list, id) => list.find(x => x.id === id)?.name || '—';
  const FIELDS = fieldsFor({ categories, items, ingredients });
  const fields = FIELDS[entity];
  const edit = row => run(async () => { if (await editRow(entity, row, fields)) await manage(entity); });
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
    h('p', { class: 'muted' }, 'Items and sections are under Menu.'),
    h('div', { class: 'row' }, Object.keys(FIELDS).filter(k => k !== 'items' && k !== 'categories').map(k => h('button', { class: k === entity ? 'on' : '', onclick: () => manage(k) }, { categories: 'Categories', items: 'Items', variations: 'Sizes', addons: 'Add-ons', tables: 'Tables', ingredients: 'Ingredients', recipes: 'Recipes', vendors: 'Vendors', customers: 'Customers', users: 'Access' }[k]))),
    h('div', { class: 'card' }, entity === 'users' ? h('p', { class: 'muted' }, 'Two workspaces: Owner manages the café; Staff runs service. Previous accounts remain inactive to preserve their records.') : h('div', { class: 'row end' }, h('button', { class: 'primary', onclick: edit(null) }, 'Add')),
      table([...shown.map(f => f.label), ''], rows.map(row => [...shown.map(f => cell(row, f)), h('div', { class: 'row' }, entity !== 'users' && h('button', { onclick: edit(row) }, 'Edit'), entity === 'tables' && tableQr(row), entity === 'tables' && h('button', { onclick: run(async () => {
        if (!await ask(`New QR code for table ${row.name}?`, [], 'Replace it', h('p', {}, 'The printed code on that table stops working. Print the new one.'))) return;
        await api(`/api/tables/${row.id}/newkey`, {});
        await manage(entity);
      }) }, 'New code'))]))));
}

/* ---------- menu ---------- */
const toggle = (on, label, change) => h('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(on), 'aria-label': label, onclick: run(async e => {
  const button = e.currentTarget, next = button.getAttribute('aria-checked') !== 'true';
  button.setAttribute('aria-checked', String(next)); // shown at once, put back if the save fails
  try { await change(next); } catch (error) { button.setAttribute('aria-checked', String(!next)); throw error; }
}) }, h('i', {}));

async function menuPage(section = 0, search = '') {
  const [categories, items] = await Promise.all([api('/api/e/categories'), api('/api/e/items')]);
  categories.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  items.sort((a, b) => a.name.localeCompare(b.name));
  const FIELDS = fieldsFor({ categories, items });
  const chosen = categories.find(c => c.id === section);
  const inside = id => items.filter(i => i.category_id === id);
  const on = list => list.filter(i => i.active).length;
  const code = c => `S${String(c.id).padStart(2, '0')}`;
  const edit = (entity, row, defaults) => run(async () => { const id = await editRow(entity, row, FIELDS[entity], defaults); if (!id) return; await menuPage(section, search); changed(`${entity === 'items' ? 'dish' : 'section'}-${id}`); });
  const counts = () => {
    for (const el of document.querySelectorAll('[data-count]')) {
      const list = Number(el.dataset.count) ? inside(Number(el.dataset.count)) : items;
      el.textContent = `${on(list)} of ${list.length} on`;
    }
  };
  const setItem = async (item, active) => { await api(`/api/e/items/${item.id}`, { active }); item.active = active ? 1 : 0; counts(); document.getElementById(`dish-${item.id}`).classList.toggle('off', !active); };
  const setAll = active => run(async () => {
    const list = (chosen ? inside(chosen.id) : items).filter(i => !!i.active !== active);
    if (!list.length) return toast(`Everything here is already ${active ? 'on' : 'off'}`);
    if (!await ask(`Turn ${count(list.length, 'item')} ${active ? 'on' : 'off'}?`, [], 'Yes, do it', h('p', {}, chosen ? `In ${chosen.name}.` : 'Across the whole menu.'))) return;
    await setMany(list, active);
    toast(`${count(list.length, 'item')} turned ${active ? 'on' : 'off'}`, false, { label: 'Undo', run: run(async () => { await setMany(list, !active); toast('Put back as before'); }) });
  });
  const setMany = async (list, active) => {
    let done = 0;
    try {
      for (const item of list) {
        if (list.length > 10 && done % 10 === 0) toast(`Updating ${done} of ${list.length}…`);
        await api(`/api/e/items/${item.id}`, { active });
        done++;
      }
    } catch (e) { throw new Error(`${done} of ${list.length} changed. ${e.message}. Press the button again for the rest.`); } finally { await menuPage(section, search); }
  };

  const importFile = run(async e => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = ''; // the same file can be picked again after fixing it
    const plan = await api('/api/menu/import', { text });
    const renames = plan.changes.filter(c => c.renamedFrom);
    // every value that will change, as it is now and as it will be
    const LABELS = { tax_rate: 'GST', active: 'on menu', veg: 'type' };
    const shown = (key, v) => (key === 'price' ? rs(v) : key === 'tax_rate' ? `${v}%` : key === 'veg' ? (v ? 'veg' : 'non-veg') : key === 'active' ? (v ? 'yes' : 'no') : `“${v}”`);
    const detail = c => (c.isNew ? `new in ${c.fields.section[1]}, ${rs(c.fields.price[1])}, GST ${c.fields.tax_rate[1]}%, ${shown('veg', c.fields.veg[1])}`
      : Object.entries(c.fields).map(([key, [from, to]]) => `${LABELS[key] || key} ${shown(key, from)} → ${shown(key, to)}`).join(', '));
    const summary = h('div', { class: 'importPlan' },
      h('p', {}, `${count(plan.changes.filter(c => c.isNew).length, 'new item')}, ${count(plan.changes.filter(c => !c.isNew).length, 'change')}, ${count(plan.errors.length, 'line')} with errors.`),
      plan.newSections.length > 0 && h('p', { class: 'note' }, `New sections: ${plan.newSections.join(', ')}. Check the spelling.`),
      plan.errors.length > 0 && h('ul', { class: 'bad' }, plan.errors.map(x => h('li', {}, `Line ${x.line}: ${x.message}`))),
      h('ul', {}, plan.changes.map(c => h('li', { class: c.big ? 'big' : '' }, h('b', {}, c.name), ' ', detail(c), c.big ? ' · price more than 25% different' : ''))),
      h('p', { class: 'muted' }, 'Items left out of the file stay as they are. Sizes and add-ons are not in the file.'));
    const ready = !plan.errors.length && plan.changes.length;
    const v = await ask('Check before importing', ready ? renames.map(c => ({ name: `r${c.id}`, label: `Yes, rename ${c.renamedFrom} to ${c.name}`, type: 'checkbox' })) : [], ready ? 'Apply changes' : '', summary);
    if (!v) return;
    const { applied } = await api('/api/menu/import', { text, apply: plan.version, renames: renames.filter(c => v[`r${c.id}`]).map(c => c.id) });
    toast(`${count(applied, 'item')} updated`);
    await menuPage(section, search);
  });

  const card = i => h('div', { id: `dish-${i.id}`, class: `dish${i.active ? '' : ' off'}${i.veg ? '' : ' nonveg'}`, 'data-find': `${serial(i.id)} ${i.name}`.toLowerCase() },
    h('div', { class: 'row' }, h('span', { class: 'serial' }, serial(i.id)), h('span', { class: 'grow' }), toggle(!!i.active, `${i.name} on menu`, next => setItem(i, next))),
    h('b', {}, i.name),
    h('small', { class: 'muted' }, `${categories.find(c => c.id === i.category_id)?.name || '—'} · ${i.veg ? 'veg' : 'non-veg'} · GST ${i.tax_rate}%`),
    h('div', { class: 'row' }, h('strong', { class: 'grow' }, rs(i.price)), h('button', { id: `edit-${i.id}`, class: 'soft', 'aria-label': `Edit ${i.name}`, onclick: edit('items', i) }, 'Edit')));
  const sectionTab = (id, codeText, name, list) => h('button', { id: `section-${id}`, class: `sectionTab${id === (chosen?.id || 0) ? ' on' : ''}`, 'aria-pressed': String(id === (chosen?.id || 0)), onclick: run(() => menuPage(id, '')) },
    h('span', { class: 'serial' }, codeText), h('b', {}, name), h('small', { 'data-count': id }, `${on(list)} of ${list.length} on`));

  const shown = chosen ? inside(chosen.id) : items;
  const grid = h('div', { class: 'dishes' }, shown.map(card));
  const nothing = h('p', { class: 'muted', hidden: shown.length > 0 }, 'No items here.');
  const filter = value => {
    search = value;
    let visible = 0;
    for (const el of grid.children) { el.hidden = !el.dataset.find.includes(value.trim().toLowerCase()); if (!el.hidden) visible++; }
    nothing.hidden = visible > 0;
  };
  show(h('h1', {}, 'Menu'),
    h('div', { class: 'row tools' },
      h('input', { id: 'dish-search', class: 'grow', type: 'search', placeholder: 'Find by name or serial, such as K0012', 'aria-label': 'Find an item', value: search, oninput: e => filter(e.target.value) }),
      h('a', { class: 'soft', href: '/api/menu/export', download: 'menu.csv' }, 'Export CSV'),
      h('label', { class: 'soft fileButton' }, 'Import CSV', h('input', { type: 'file', accept: '.csv,text/csv', onchange: importFile })),
      h('button', { onclick: edit('categories', null) }, 'Add section'),
      h('button', { class: 'primary', onclick: edit('items', null, chosen ? { category_id: chosen.id } : {}) }, 'Add item')),
    h('div', { class: 'sectionTabs' }, sectionTab(0, 'ALL', 'Everything', items), categories.map(c => sectionTab(c.id, code(c), c.name, inside(c.id)))),
    h('div', { class: 'row sectionHead' },
      h('h2', { class: 'grow' }, chosen ? chosen.name : 'Everything'),
      chosen && h('span', { class: 'switchRow' }, 'Section on menu', toggle(!!chosen.active, `${chosen.name} section on menu`, async next => { await api(`/api/e/categories/${chosen.id}`, { active: next }); chosen.active = next ? 1 : 0; })),
      chosen && h('button', { onclick: edit('categories', chosen) }, 'Edit section'),
      h('button', { onclick: setAll(true) }, 'All on'), h('button', { onclick: setAll(false) }, 'All off')),
    grid, nothing);
  filter(search);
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
  overview: ['Overview', overviewPage, ['owner'], 'Overview', 'Workspace'], floor: ['Tables', floorPage, ['owner', 'staff'], 'Tables', 'Workspace'],
  sell: ['Sell', sell, ['owner', 'staff'], 'Plus', 'Workspace'], kitchen: ['Kitchen', kitchen, ['owner', 'staff'], 'Kitchen', 'Workspace'],
  bills: ['Orders', () => bills(), ['owner', 'staff'], 'Orders', 'Workspace'], takeaway: ['Takeaway', takeawayPage, ['owner', 'staff'], 'Bag', 'Workspace'],
  customers: ['Customers', customers, ['owner', 'staff'], 'Customers', 'Workspace'],
  recipes: ['Recipes', async()=>{await floorPage();await recipes(api,await api('/api/menu'));}, ['staff'], 'Orders', 'Operations'],
  stock: ['Pantry', () => stockPage(), ['owner', 'staff'], 'Inventory', 'Operations'], dues: ['Dues', duesPage, ['owner', 'staff'], 'Customer Dues', 'Operations'],
  expenses: ['Expenses', expensesPage, ['owner', 'staff'], 'Expenses', 'Operations'],
  bookings: ['Bookings', bookings, ['owner', 'staff'], 'Date', 'Operations'], delivery: ['Delivery', deliveries, ['owner', 'staff'], 'Time', 'Operations'],
  reports: ['Reports', reports, ['owner'], 'Reports', 'Operations'],
  menu: ['Menu', menuPage, ['owner'], 'Menu', 'Manage'], manage: ['Manage', manage, ['owner'], 'Bars', 'Manage'], settings: ['Settings', settings, ['owner'], 'Settings', 'Manage'],
};

function updateKitchenBadge(ready) {
  const badge = document.getElementById('kitchen-ready');
  if (!badge) return;
  badge.textContent = String(ready);
  badge.hidden = !ready;
  badge.setAttribute('aria-label', `${ready} ready to serve`);
}

function staffViewControl() {
  let view;
  try { view = localStorage.getItem('tiffin-staff-view'); } catch { /* use the device size */ }
  if (!['phone', 'desktop'].includes(view)) view = matchMedia('(max-width: 850px)').matches ? 'phone' : 'desktop';
  const buttons = ['phone', 'desktop'].map(mode => h('button', { type: 'button', 'aria-pressed': String(view === mode), onclick: () => {
    document.body.dataset.staffView = mode;
    try { localStorage.setItem('tiffin-staff-view', mode); } catch { /* the view still works without persistence */ }
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(['phone', 'desktop'][i] === mode)));
  } }, mode === 'phone' ? 'Phone' : 'Desktop'));
  document.body.dataset.staffView = view;
  return h('div', { class: 'viewToggle', role: 'group', 'aria-label': 'Staff view' }, buttons);
}

async function route() {
  if (!me) return;
  leave();
  clearInterval(poll);
  freshness(true);
  const allowed = Object.entries(PAGES).filter(([, p]) => p[2].includes(me.role));
  let key = allowed.find(([k]) => `#${k}` === location.hash)?.[0] || allowed[0][0];
  if(me.role==='staff'){
    if(key==='sell'&&!pick) { key='floor'; history.replaceState(null,'','#floor'); }
    document.getElementById('more')?.close();
    document.body.dataset.staffPage=key;
    window.scrollTo(0,0);
    const more=document.querySelector('.moreButton');
    more?.classList.toggle('on',!['floor','kitchen','bills','takeaway','sell'].includes(key));
  }
  for (const a of document.querySelectorAll('nav a, #more a')) a.classList.toggle('on', a.hash === `#${key}`);
  for (const p of document.querySelectorAll('[popover]:popover-open')) p.hidePopover();
  document.querySelector('nav a.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); // on a phone the menu scrolls sideways
  for (const old of document.querySelectorAll('.toast.bad, .toast.undo')) old.remove(); // they belong to the screen being left
  show(h('p', { class: 'muted' }, 'Loading…'));
  try { await PAGES[key][1](); } catch (e) {
    if (e.status === 401) return signIn();
    show(h('h1', {}, PAGES[key][0]), h('div', { class: 'card', role: 'alert' }, h('p', {}, `This screen did not load. ${e instanceof TypeError ? 'Check the Wi-Fi.' : e.message}`), h('button', { class: 'primary', onclick: route }, 'Try again')));
  }
}

async function start() {
  try { me = await api('/api/me'); } catch { return signIn(); }
  const crew = me.role !== 'owner';
  const mine = Object.entries(PAGES).filter(([, p]) => p[2].includes(me.role));
  const lock=run(async()=>{await api('/api/logout',{});me=null;drafts.clear();pick=null;
    history.replaceState(null,'',location.pathname);await signIn();});
  document.body.classList.toggle('crew', crew);
  delete document.body.dataset.staffPage;
  if(crew) {
    const back=()=>{ if(location.hash==='#sell' && main.querySelector('.orderDock')) history.back(); else location.hash='floor'; };
    const shell=staffNav({mine,icon,me,lock,toggle:staffViewControl(),back});
    document.body.replaceChildren(h('div',{class:'page'},shell,main));
    return route();
  }
  const link = ([k, [label, , , ico]]) => h('a', { href: '#'+k }, icon(ico), label);
  let group;
  const links=mine.map(entry => { const section = entry[1][4]; return [section !== group && h('span', { class: 'kicker' }, (group = section)), link(entry)]; });
  const bar = (ico, label, onclick) => h('button', { onclick }, icon(ico), label);
  const actions = [bar('Back','Back',()=>history.back()),bar('Home','Home',()=>{location.hash='';}),h('span',{class:'grow'}),
    h('span',{class:'avatar','aria-hidden':'true'},me.name[0]),h('b',{class:'who'},me.name),bar('Lock','Lock',lock)];
  const brand = [h('img',{src:'/bean.svg',alt:''}),me.settings.name];
  document.body.replaceChildren(h('nav',{id:'side',popover:'auto'},h('b',{},brand),links),
    h('div',{class:'page'},h('header',{},h('button',{class:'menuButton',popovertarget:'side'},icon('Bars'),'Menu'),actions),main));
  await route();
}
addEventListener('hashchange', route);
start();
