// End to end over HTTP, the way the screens use it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, pushToHq, lanAddress } from '../server.js';
import { calcBill, financialYear } from '../money.js';
import { runSelect, runSelectGuarded } from '../ai.js';
import { backup } from '../db.js';
import { since } from '../core.js';
import { run, paid } from '../public/common.js';
import { csv } from '../reports.js';
import { toCsv, fromCsv } from '../public/csv.js';

const dir = mkdtempSync(join(tmpdir(), 'tiffin-'));
const apps = [];
async function start(name) {
  const app = createApp(join(dir, `${name}.db`), { serviceAccounts: false });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  app.url = `http://127.0.0.1:${app.server.address().port}`;
  apps.push(app);
  return app;
}
/** A browser-like client that keeps its cookie. */
function client(app) {
  let cookie = '';
  return async (path, body, headers = {}) => {
    const res = await fetch(app.url + path, body === undefined ? { headers: { cookie, ...headers } }
      : { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const type = res.headers.get('content-type');
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
}
const ok = async promise => { const r = await promise; assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };

let shop, owner, cashier, captain, ids = {};
before(async () => {
  shop = await start('shop');
  owner = client(shop); cashier = client(shop); captain = client(shop);
  await ok(owner('/api/setup', { restaurant: 'Test Cafe', name: 'Asha', pin: '1357' }));
  const boot = await ok(owner('/api/boot'));
  await ok(owner('/api/login', { user_id: boot.users[0].id, pin: '1357' }));
  const add = async (entity, row) => (await ok(owner(`/api/e/${entity}`, row))).id;
  const cashierId = await add('users', { name: 'Ravi', role: 'cashier', pin: '2468' });
  const captainId = await add('users', { name: 'Meena', role: 'captain', pin: '3579' });
  await ok(cashier('/api/login', { user_id: cashierId, pin: '2468' }));
  await ok(captain('/api/login', { user_id: captainId, pin: '3579' }));
  ids.category = await add('categories', { name: 'Food' });
  ids.dosa = await add('items', { category_id: ids.category, name: 'Dosa', price: 10000, tax_rate: 5 });
  ids.coffee = await add('items', { category_id: ids.category, name: 'Coffee', price: 4000, tax_rate: 18 });
  ids.large = await add('variations', { item_id: ids.coffee, name: 'Large', price: 5000 });
  ids.table = await add('tables', { name: 'T1' });
  ids.batter = await add('ingredients', { name: 'Batter', unit: 'kg', low_at: 1 });
  await add('recipes', { item_id: ids.dosa, ingredient_id: ids.batter, qty: 0.2 });
  await ok(cashier('/api/stock/move', { ingredient_id: ids.batter, reason: 'purchase', qty: 5, cost: 40000 }));
  await ok(owner('/api/settings', { loyalty_percent: '10', point_value: '100' }));
});
after(() => {
  for (const a of apps) { a.server.closeAllConnections(); a.server.close(); a.db.close(); }
  rmSync(dir, { recursive: true, force: true });
});

test('bill maths: discount is spread across tax rates and nothing is lost to rounding', () => {
  const sum = calcBill([{ price: 10000, qty: 1, tax_rate: 5 }, { price: 3333, qty: 3, tax_rate: 18 }], 1001);
  assert.equal(sum.taxes.reduce((s, t) => s + t.taxable, 0), 19999 - 1001);
  assert.equal(sum.total, sum.subtotal - sum.discount + sum.tax + sum.round_off);
  assert.equal(sum.total % 100, 0);
  assert.throws(() => calcBill([{ price: 100, qty: 1, tax_rate: 5 }], 101));
  assert.equal(financialYear(new Date(2027, 2, 31)), '26-27');
  assert.equal(financialYear(new Date(2027, 3, 1)), '27-28');
});

test('order, kitchen, bill, cancel, rebill and reports agree', async () => {
  // the price sent by the client is ignored
  const order = await ok(captain('/api/orders', { type: 'dine', table_id: ids.table, lines: [{ item_id: ids.dosa, qty: 2, price: 1 }] }));
  assert.equal(order.lines[0].price, 10000);
  assert.equal((await captain('/api/orders', { type: 'dine', table_id: ids.table, lines: [{ item_id: ids.coffee, qty: 1 }] })).status, 400, 'a size must be chosen');
  const same = await ok(captain('/api/orders', { type: 'dine', table_id: ids.table, lines: [{ item_id: ids.coffee, variation_id: ids.large, qty: 1 }] }));
  assert.equal(same.id, order.id, 'second round joins the running table');

  const kot = await ok(captain(`/api/orders/${order.id}/kot`, {}));
  assert.equal(kot.lines.length, 2);
  assert.equal((await ok(captain(`/api/orders/${order.id}/kot`, {}))).kot, null, 'no double ticket');
  assert.equal((await captain(`/api/orders/${order.id}/lines/${same.lines[0].id}/cancel`, { reason: 'x' })).status, 403);
  const kitchen = await ok(captain('/api/kitchen'));
  await ok(captain(`/api/lines/${kitchen[0].id}/status`, { status: 'ready' }));

  // subtotal 250.00; tax 5% of 200 + 18% of 50 = 19.00; total 269
  assert.equal((await captain(`/api/orders/${order.id}/bill`, { payments: [] })).status, 403, 'captain cannot bill');
  assert.equal((await cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'cash', amount: 100 }] })).status, 400);
  const bill = await ok(cashier(`/api/orders/${order.id}/bill`, { phone: '9876543210', name: 'Kiran', payments: [{ mode: 'cash', amount: 20000 }, { mode: 'upi', amount: 6900 }] }));
  assert.equal(bill.total, 26900);
  assert.equal(bill.number, 1);
  assert.equal((await cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'cash', amount: 26900 }] })).status, 409, 'cannot bill twice');

  const stock = async () => (await ok(cashier('/api/stock')))[0].stock;
  const points = async () => (await ok(cashier('/api/customer?phone=9876543210'))).points;
  assert.equal(Math.round((await stock()) * 10), 46);
  assert.equal(await points(), 26);

  assert.throws(() => shop.db.prepare('UPDATE bills SET total=0').run(), /append-only/);
  assert.throws(() => shop.db.prepare('DELETE FROM bills').run(), /append-only/);
  assert.equal((await cashier(`/api/bills/${bill.uid}/cancel`, { reason: 'wrong' })).status, 403, 'only the owner cancels');
  assert.equal((await owner(`/api/bills/${bill.uid}/cancel`, {})).status, 400, 'a reason is required');
  const cancelled = await ok(owner(`/api/bills/${bill.uid}/cancel`, { reason: 'Wrong table' }));
  assert.equal(cancelled.cancelled_by, 'Asha');
  assert.equal(Math.round((await stock()) * 10), 50, 'stock returned');
  assert.equal(await points(), 0, 'points taken back');

  const again = await ok(cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'card', amount: 26900 }] }));
  assert.equal(again.number, 2, 'numbers are never reused');

  const summary = Object.fromEntries((await ok(owner('/api/report/summary'))).rows);
  assert.equal(summary.Bills, 1);
  assert.equal(summary['Sales (with tax)'], '269.00');
  assert.equal(summary['Paid by card'], '269.00');
  assert.equal(summary['Cancelled bills'], 1);
  const gst = (await ok(owner('/api/report/gst'))).rows;
  assert.deepEqual(gst, [[5, '200.00', '5.00', '5.00'], [18, '50.00', '4.50', '4.50']]);
  for (const name of ['bills', 'items', 'categories', 'daily', 'hourly', 'staff', 'types', 'sources', 'stock', 'customers', 'outlets']) await ok(owner(`/api/report/${name}`));
  assert.match((await ok(owner('/api/report/tally'))), /<VOUCHERNUMBER>.*<AMOUNT>-269\.00</s);
  assert.match((await ok(owner('/api/report/items?format=csv'))), /"Dosa","2","200\.00"/);
});

test('wallet and points cannot be overspent', async () => {
  const order = await ok(cashier('/api/orders', { type: 'takeaway', phone: '9000011111', name: 'Sam', lines: [{ item_id: ids.dosa, qty: 1 }] }));
  const customer = (await ok(cashier('/api/customer?phone=9000011111'))).id;
  assert.equal((await cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'wallet', amount: 10500 }] })).status, 400);
  await ok(cashier('/api/wallet', { customer_id: customer, amount: 50000 }));
  await ok(cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'wallet', amount: 10500 }] }));
  assert.equal((await ok(cashier('/api/customer?phone=9000011111'))).wallet, 39500);
});

test('QR and kiosk orders wait for staff, and the public side stays limited', async () => {
  const phone = client(shop);
  const table = (await ok(owner('/api/e/tables')))[0];
  assert.equal((await phone('/api/public/order', { table_id: table.id, key: 'guess', lines: [{ item_id: ids.dosa, qty: 1 }] })).status, 403);
  const cooking = async () => (await ok(captain('/api/kitchen'))).length;
  const before = await cooking();
  const placed = await ok(phone('/api/public/order', { table_id: table.id, key: table.key, lines: [{ item_id: ids.dosa, qty: 1 }] }));
  assert.equal(await cooking(), before, 'not cooked before acceptance');
  await ok(captain(`/api/orders/${placed.id}/accept`, {}));
  assert.equal(await cooking(), before + 1);

  const kiosk = await ok(phone('/api/public/order', { name: 'Walk in', lines: [{ item_id: ids.dosa, qty: 1 }] }));
  assert.match((await ok(captain('/api/orders'))).find(o => o.id === kiosk.id).note, /Walk in/, 'staff can see who ordered');
  await ok(captain(`/api/orders/${kiosk.id}/accept`, {}));
  assert.equal((await ok(phone('/api/public/tokens'))).some(t => t.token === kiosk.token && !t.ready), true);

  await ok(phone('/api/public/call', { table_id: table.id, key: table.key, reason: 'Water' }));
  assert.equal((await ok(captain('/api/calls')))[0].reason, 'Water');
  await ok(phone('/api/public/reserve', { name: 'Lee', phone: '9123456789', party: 4, at: '2099-01-01T19:00' }));
  assert.equal((await phone('/api/public/reserve', { name: 'Lee', phone: '9123456789', party: 4, at: '2000-01-01T19:00' })).status, 400);

  for (const path of ['/api/settings', '/api/orders', '/api/report/summary', '/api/customers', '/api/e/users']) assert.equal((await phone(path)).status, 401, path);
  assert.equal((await captain('/api/report/summary')).status, 403);
  const info = await ok(phone('/api/public/info'));
  assert.equal(info.hq_key, undefined);
  assert.equal(info.api_key, undefined);
  const bills = await ok(owner('/api/bills'));
  const shown = await ok(phone(`/api/public/bill/${bills[0].uid}`));
  assert.equal(shown.customer, undefined);
  await ok(phone('/api/public/feedback', { uid: bills[0].uid, rating: 5, comment: '<b>good</b>' }));
  assert.equal((await ok(owner('/api/feedback'))).length, 1);
  assert.match((await ok(phone('/api/qr?text=hello'))), /<svg/);
  for (const page of ['/', '/order', '/kiosk', '/tokens', '/board', '/site', '/bill/x', '/app.js', '/common.js', '/app.css']) assert.equal((await phone(page)).status, 200, page);
  assert.equal((await phone('/..%2fserver.js')).status, 404);
  assert.equal((await phone('/api/public/order', {}, { 'content-type': 'text/plain' })).status, 415);
});

test('wrong PINs are throttled and the last owner cannot be removed', async () => {
  const stranger = client(shop);
  const statuses = [];
  for (let i = 0; i < 8; i++) statuses.push((await stranger('/api/login', { user_id: 1, pin: '0000' })).status);
  assert.deepEqual(statuses.slice(-2), [429, 429]);
  for (const variant of ['1.0', '1.00', ' 1', '0x1']) assert.equal((await stranger('/api/login', { user_id: variant, pin: '0000' })).status, 429, `the same account written as ${variant}`);
  assert.equal((await captain('/api/e/customers')).status, 403, 'a waiter cannot download the customer list');
  assert.equal((await owner('/api/e/users/1', { active: false })).status, 400);
  assert.equal((await stranger('/api/setup', { pin: '9999' })).status, 409);
});

test('partner API needs its key', async () => {
  const other = client(shop);
  assert.equal((await other('/api/v1/menu')).status, 401);
  await ok(owner('/api/settings', { api_key: 'k'.repeat(24) }));
  const key = { 'x-api-key': 'k'.repeat(24) };
  assert.equal((await ok(other('/api/v1/menu', undefined, key))).items.length, 2);
  await ok(other('/api/v1/orders', { name: 'Web', lines: [{ item_id: ids.dosa, qty: 1 }] }, key));
  assert.equal((await other('/api/v1/report/customers', undefined, key)).status, 401, 'the ordering key cannot read reports');
  await ok(owner('/api/settings', { report_key: 'r'.repeat(24) }));
  await ok(other('/api/v1/report/summary', undefined, { 'x-api-key': 'r'.repeat(24) }));
});

test('an outlet pushes its bills to head office once', async () => {
  const hq = await start('hq');
  const boss = client(hq);
  await ok(boss('/api/setup', { name: 'Boss', pin: '1122' }));
  await ok(boss('/api/login', { user_id: 1, pin: '1122' }));
  await ok(boss('/api/settings', { hq_receive_key: 'shared-secret-key-123' }));
  await ok(owner('/api/settings', { hq_url: hq.url, hq_key: 'shared-secret-key-123', outlet_code: 'north' }));
  assert.ok((await pushToHq(shop.db)).sent >= 3);
  assert.equal((await pushToHq(shop.db)).sent, 0);
  const today = (await ok(owner('/api/bills')))[0].created_at.slice(0, 10);
  const rows = (await ok(boss(`/api/report/outlets?from=${today}&to=${today}`))).rows;
  assert.equal(rows[0][0], 'north');
  assert.equal(rows[0][1], 2, 'the cancelled bill is not counted');
});

test('ask-your-data can read sales but not secrets, and cannot write', () => {
  const file = join(dir, 'shop.db');
  assert.ok(runSelect(file, 'SELECT COUNT(*) n FROM bills')[0].n > 0);
  for (const sql of ['SELECT pin_hash FROM users', 'SELECT * FROM settings', 'DELETE FROM bills', 'SELECT * FROM sessions']) assert.throws(() => runSelect(file, sql), /not allowed/, sql);
  assert.throws(() => runSelect(file, 'WITH x AS (SELECT 1) DELETE FROM items'), /readonly/);
});

test('a question is sent with the schema only, and the answer comes from the local database', async () => {
  const { createServer } = await import('node:http');
  let sent, stop = 'end_turn';
  const fake = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    sent = JSON.parse(raw);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 },
      content: [{ type: 'text', text: JSON.stringify({ sql: 'SELECT COUNT(*) AS bills FROM bills', explanation: 'Counts bills' }) }] }));
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.ANTHROPIC_API_KEY = 'test-key-for-the-local-stand-in';
  try {
    const out = await ok(owner('/api/ask', { question: 'How many bills?' }));
    assert.ok(out.rows[0].bills > 0);
    assert.equal(sent.messages[0].content, 'How many bills?');
    assert.match(sent.system, /CREATE TABLE bills/);
    assert.doesNotMatch(sent.system, /pin_hash|CREATE TABLE settings|Kiran|9876543210/);
    stop = 'refusal';
    assert.equal((await owner('/api/ask', { question: 'x' })).status, 502);
    assert.equal((await captain('/api/ask', { question: 'x' })).status, 403);
  } finally {
    delete process.env.ANTHROPIC_BASE_URL;
    delete process.env.ANTHROPIC_API_KEY;
    fake.closeAllConnections();
    fake.close();
  }
});

test('CSV cells cannot run as spreadsheet formulas', () => {
  assert.equal(csv({ columns: ['a'], rows: [['=HYPERLINK("x")'], ['-12.50']] }), '"a"\r\n"\'=HYPERLINK(""x"")"\r\n"-12.50"');
});

// the tests below add bills, so they run after the head-office count above
test('item and category reports take the discount off, like the day summary does', async () => {
  const order = await ok(cashier('/api/orders', { type: 'takeaway', lines: [{ item_id: ids.dosa, qty: 1 }, { item_id: ids.coffee, variation_id: ids.large, qty: 1 }] }));
  const { total } = await ok(cashier(`/api/orders/${order.id}?discount=3333`));
  const bill = await ok(cashier(`/api/orders/${order.id}/bill`, { discount: 3333, payments: [{ mode: 'cash', amount: total }] }));
  assert.equal(bill.kot.lines.length, 2, 'billing unsent food hands the screen a kitchen ticket to print');
  const before = Number(Object.fromEntries((await ok(owner('/api/report/summary'))).rows)['Before tax']);
  for (const name of ['items', 'categories']) {
    const sum = (await ok(owner(`/api/report/${name}`))).rows.reduce((s, r) => s + Number(r[2]), 0);
    assert.equal(sum.toFixed(2), before.toFixed(2), name);
  }
});

test('a bill cannot be cancelled into a table that is already serving again', async () => {
  const seat = () => ok(cashier('/api/orders', { type: 'dine', table_id: ids.table, lines: [{ item_id: ids.dosa, qty: 1 }] }));
  for (const o of await ok(cashier('/api/orders'))) await ok(owner(`/api/orders/${o.id}/void`, { reason: 'clear for test' }));
  const first = await seat();
  const bill = await ok(cashier(`/api/orders/${first.id}/bill`, { payments: [{ mode: 'cash', amount: 10500 }] }));
  const second = await seat();
  assert.equal((await owner(`/api/bills/${bill.uid}/cancel`, { reason: 'mistake' })).status, 409);
  await ok(owner(`/api/orders/${second.id}/void`, { reason: 'left' }));
  await ok(owner(`/api/bills/${bill.uid}/cancel`, { reason: 'mistake' }));
  await ok(owner(`/api/orders/${first.id}/void`, { reason: 'done' }));
});

test('links for customers use an address their phones can open', async () => {
  const me = await ok(owner('/api/me'));
  assert.doesNotMatch(me.lan, /localhost|127\.0\.0\.1/);
  await ok(owner('/api/settings', { public_url: 'https://pos.example.test' }));
  assert.equal((await ok(owner('/api/me'))).settings.public_url, 'https://pos.example.test');
});

test('delivery and packing charges are taxed and billed but never reach the kitchen', async () => {
  const order = await ok(cashier('/api/orders', { type: 'takeaway', lines: [{ item_id: ids.dosa, qty: 1 }] }));
  assert.equal((await captain(`/api/orders/${order.id}/charge`, { label: 'Packing', amount: 1000 })).status, 403);
  await ok(cashier(`/api/orders/${order.id}/charge`, { label: 'Packing', amount: 1000, tax_rate: 5 }));
  assert.equal((await ok(cashier(`/api/orders/${order.id}/kot`, {}))).lines.length, 1);
  assert.equal((await ok(captain('/api/kitchen'))).some(l => l.name === 'Packing'), false);
  const { total } = await ok(cashier(`/api/orders/${order.id}`));
  assert.equal(total, 11600);
  await ok(cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'cash', amount: total }] }));
  assert.ok((await ok(owner('/api/report/categories'))).rows.some(r => r[0] === 'Charges' && r[2] === '10.00'));
});

test('a phone delivery order gets a rider and a status, and guests are counted', async () => {
  const order = await ok(cashier('/api/orders', { type: 'delivery', source: 'phone', phone: '9000022222', name: 'Dev', address: '4 Lake Road', lines: [{ item_id: ids.dosa, qty: 1 }] }));
  await ok(cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'upi', amount: 10500 }] }));
  await ok(captain(`/api/orders/${order.id}/delivery`, { rider: 'Sunil', status: 'out' }));
  assert.equal((await captain(`/api/orders/${order.id}/delivery`, { rider: 'Sunil', status: 'lost' })).status, 400);
  const row = (await ok(captain('/api/deliveries'))).find(o => o.id === order.id);
  assert.deepEqual([row.rider, row.delivery, row.total, row.source], ['Sunil', 'out', 10500, 'phone']);
  const dine = await ok(captain('/api/orders', { type: 'dine', table_id: ids.table, guests: 4, lines: [{ item_id: ids.dosa, qty: 1 }] }));
  await ok(cashier(`/api/orders/${dine.id}/bill`, { payments: [{ mode: 'cash', amount: 10500 }] }));
  assert.equal(Object.fromEntries((await ok(owner('/api/report/summary'))).rows)['Guests served'], 4);
});

test('a purchase order is received into stock and paid off', async () => {
  const vendor = (await ok(owner('/api/e/vendors', { name: 'Mill', phone: '9000033333' }))).id;
  const stockNow = async () => (await ok(cashier('/api/stock'))).find(i => i.id === ids.batter).stock;
  const before = await stockNow();
  assert.equal((await captain('/api/purchases', { vendor_id: vendor, lines: [{ ingredient_id: ids.batter, qty: 10 }] })).status, 403);
  const { id } = await ok(cashier('/api/purchases', { vendor_id: vendor, lines: [{ ingredient_id: ids.batter, qty: 10 }] }));
  assert.equal(await stockNow(), before, 'ordering is not receiving');
  await ok(cashier(`/api/purchases/${id}/receive`, { bill_no: 'M-7', costs: { [ids.batter]: 90000 } }));
  assert.equal(Math.round((await stockNow()) - before), 10);
  assert.equal((await cashier(`/api/purchases/${id}/receive`, {})).status, 409, 'not received twice');
  assert.equal((await cashier(`/api/purchases/${id}/pay`, { amount: 90001 })).status, 400);
  await ok(cashier(`/api/purchases/${id}/pay`, { amount: 40000 }));
  const [row] = await ok(cashier('/api/purchases'));
  assert.deepEqual([row.vendor, row.bill_no, row.amount, row.paid], ['Mill', 'M-7', 90000, 40000]);
});

test('item photos are small images only, and a booking can carry a pre-order', async () => {
  const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  await ok(owner(`/api/e/items/${ids.dosa}`, { photo }));
  assert.equal((await ok(owner('/api/public/info'))).menu.items.find(i => i.id === ids.dosa).photo, photo);
  for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', `data:image/png;base64,${'A'.repeat(70000)}`])
    assert.equal((await owner(`/api/e/items/${ids.dosa}`, { photo: bad })).status, 400);
  assert.doesNotMatch(JSON.stringify(await ok(owner('/api/audit'))), /base64/);
  await ok(owner('/api/public/reserve', { name: 'Noor', phone: '9123400000', party: 2, at: '2099-02-01T20:00', note: '2 thalis ready' }));
  assert.ok((await ok(owner('/api/reservations'))).some(r => r.note === '2 thalis ready'));
});

test('virtual machine adapters are not offered to phones', () => {
  const v4 = (address, mac) => [{ family: 'IPv4', internal: false, address, mac }];
  const adapters = {
    'vEthernet (WSL (Hyper-V firewall))': v4('172.22.144.1', '00:15:5d:00:00:01'),
    'Ethernet 3': v4('192.168.56.1', '0a:00:27:00:00:01'), // VirtualBox, with an ordinary-looking name
    'Wi-Fi': v4('172.20.10.2', '2c:9c:58:00:00:01'),
  };
  assert.equal(lanAddress(4790, adapters), 'http://172.20.10.2:4790');
  assert.equal(lanAddress(4790, {}), '');
});

const dosaLine = () => ({ item_id: ids.dosa, qty: 1 });
const takeaway = (extra = {}) => ok(cashier('/api/orders', { type: 'takeaway', lines: [dosaLine()], ...extra }));
const seated = () => ok(cashier('/api/orders', { type: 'dine', table_id: ids.table, lines: [dosaLine()] }));
const clear = async () => { for (const o of await ok(cashier('/api/orders'))) await ok(owner(`/api/orders/${o.id}/void`, { reason: 'clear for test' })); };
const summary = async () => Object.fromEntries((await ok(owner('/api/report/summary'))).rows);
const payCash = async order => ok(cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'cash', amount: (await ok(cashier(`/api/orders/${order.id}`))).total }] }));

test('a double tap runs an action once', async () => {
  let calls = 0, release;
  const action = run(() => { calls++; return new Promise(r => { release = r; }); });
  const first = action();
  action();
  release();
  await first;
  assert.equal(calls, 1);
  const again = action();
  release();
  await again;
  assert.equal(calls, 2);
});

test('a repeated request after a lost reply does not order the food twice', async () => {
  const body = { type: 'takeaway', request: 'req-1', lines: [dosaLine()] };
  const a = await ok(cashier('/api/orders', body)), b = await ok(cashier('/api/orders', body));
  assert.deepEqual([b.id, b.lines.length], [a.id, 1]);
  const more = { request: 'req-2', lines: [dosaLine()] };
  await ok(cashier(`/api/orders/${a.id}/lines`, more));
  assert.equal((await ok(cashier(`/api/orders/${a.id}/lines`, more))).lines.length, 2);
});

test('a table opened before midnight still reaches the kitchen after it', async () => {
  await clear();
  const order = await seated();
  shop.db.prepare("UPDATE orders SET created_at='2020-01-01T23:50:00' WHERE id=?").run(order.id);
  const { kot } = await ok(cashier(`/api/orders/${order.id}/kot`, {}));
  assert.ok((await ok(captain('/api/kitchen'))).some(l => l.kot === kot && l.table_name === 'T1'));
});

test('what a customer asks for reaches the kitchen, and staff accept only what they saw', async () => {
  await clear();
  const t = (await ok(owner('/api/e/tables')))[0];
  const running = await seated();
  const phone = client(shop);
  const qr = extra => ok(phone('/api/public/order', { table_id: t.id, key: t.key, lines: [dosaLine()], ...extra }));
  const first = await qr({ note: 'No peanuts', name: 'Isha', phone: '90000 55555' });
  await qr({ note: 'No egg' });
  assert.equal((await ok(cashier('/api/customer?phone=9000055555'))).found, false, 'an order nobody accepted creates no customer');
  assert.equal((await cashier(`/api/orders/${first.id}/accept`, { lines: 1 })).status, 409, 'a line arrived after the screen was drawn');
  const merged = await ok(cashier(`/api/orders/${first.id}/accept`, { lines: 2 }));
  assert.equal(merged.id, running.id);
  assert.match(merged.note, /No peanuts.*No egg/);
  assert.equal(merged.customer_phone, '9000055555');
  assert.ok((await ok(captain('/api/kitchen'))).some(l => /No peanuts/.test(l.order_note)));
});

test('a serving table cannot be switched off, and only the owner sees or replaces its QR key', async () => {
  await clear();
  await seated();
  assert.equal((await owner(`/api/e/tables/${ids.table}`, { active: false })).status, 409);
  assert.equal((await ok(captain('/api/tables')))[0].key, undefined);
  const key = async () => (await ok(owner('/api/e/tables')))[0].key;
  const old = await key();
  assert.equal((await captain(`/api/tables/${ids.table}/newkey`, {})).status, 403);
  await ok(owner(`/api/tables/${ids.table}/newkey`, {}));
  assert.notEqual(await key(), old);
});

test('one phone number is one customer however it is typed', async () => {
  const { id } = await ok(owner('/api/e/customers', { name: 'Devi', phone: '98765 11111' }));
  assert.equal((await takeaway({ phone: '+91 98765-11111' })).customer_id, id);
  assert.equal((await ok(cashier('/api/customer?phone=098765%2011111'))).id, id);
});

test('a wrong customer is corrected at rebilling, and wallet spends are logged', async () => {
  const order = await takeaway({ phone: '9000066666' });
  const bill = await payCash(order);
  await ok(owner(`/api/bills/${bill.uid}/cancel`, { reason: 'wrong number' }));
  const again = await ok(cashier(`/api/orders/${order.id}/bill`, { phone: '9000077777', payments: [{ mode: 'cash', amount: bill.total }] }));
  assert.match(again.customer, /9000077777/);
  const list = await ok(cashier('/api/customers'));
  assert.equal(list.find(c => c.phone === '9000066666').visits, 0, 'a cancelled bill is not a visit');
  await ok(cashier('/api/wallet', { customer_id: again.customer_id, amount: 20000 }));
  const next = await takeaway({ phone: '9000077777' });
  await ok(cashier(`/api/orders/${next.id}/bill`, { payments: [{ mode: 'wallet', amount: 10500 }] }));
  assert.ok((await ok(owner('/api/audit'))).some(a => a.action === 'wallet_spend'));
  const big = await takeaway();
  assert.equal((await cashier(`/api/orders/${big.id}?discount=99999999`)).status, 400, 'says what is wrong, not a server error');
});

test('the day summary follows cash into and out of the drawer', async () => {
  const drawer = async () => { const n = Number((await summary())['Cash in less cash out']); assert.ok(Number.isFinite(n), 'the summary has a drawer line'); return n; };
  const start = await drawer();
  const customer = (await ok(cashier('/api/customer?phone=9000077777'))).id;
  await ok(cashier('/api/wallet', { customer_id: customer, amount: 100000, mode: 'cash' }));
  await ok(cashier('/api/wallet', { customer_id: customer, amount: 5000, mode: 'upi' }));
  const vendor = (await ok(owner('/api/e/vendors', { name: 'Dairy' }))).id;
  const { id } = await ok(cashier('/api/purchases', { vendor_id: vendor, lines: [{ ingredient_id: ids.batter, qty: 1 }] }));
  await ok(cashier(`/api/purchases/${id}/receive`, { costs: { [ids.batter]: 30000 } }));
  await ok(cashier(`/api/purchases/${id}/pay`, { amount: 30000, mode: 'cash' }));
  await ok(cashier('/api/stock/move', { ingredient_id: ids.batter, reason: 'purchase', qty: 1, cost: 20000 }));
  assert.equal((await drawer()).toFixed(2), (start + 1000 - 300 - 200).toFixed(2));
});

test('goods can arrive before the bill, and unpaid orders never drop off the list', async () => {
  const vendor = (await ok(owner('/api/e/vendors', { name: 'Grocer' }))).id;
  const { id } = await ok(cashier('/api/purchases', { vendor_id: vendor, lines: [{ ingredient_id: ids.batter, qty: 2 }] }));
  await ok(cashier(`/api/purchases/${id}/receive`, {}));
  await ok(cashier(`/api/purchases/${id}/bill`, { bill_no: 'B1', amount: 50000 }));
  const filler = shop.db.prepare("INSERT INTO purchases (vendor_id,lines,status,user,created_at) VALUES (?,'[]','cancelled','x','2026-01-01T00:00:00')");
  for (let i = 0; i < 101; i++) filler.run(vendor);
  assert.ok((await ok(cashier('/api/purchases'))).some(p => p.id === id && p.amount === 50000));
  await ok(cashier(`/api/purchases/${id}/pay`, { amount: 100 }));
  assert.equal((await cashier(`/api/purchases/${id}/bill`, { amount: 1 })).status, 409, 'fixed once money has moved');
});

test('a second device cannot wipe the rider', async () => {
  const order = await ok(cashier('/api/orders', { type: 'delivery', phone: '9000088888', address: '1 Hill Road', lines: [dosaLine()] }));
  await ok(captain(`/api/orders/${order.id}/delivery`, { rider: 'Ramu', status: 'assigned' }));
  await ok(captain(`/api/orders/${order.id}/delivery`, { rider: '', status: 'out' }));
  assert.equal((await ok(captain('/api/deliveries'))).find(o => o.id === order.id).rider, 'Ramu');
});

test('head office never counts a cancelled bill, and only its real answer marks bills sent', async () => {
  const outlet = await start('outlet'), head = await start('head');
  const set = (app, key, value) => app.db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').run(key, value);
  const put = outlet.db.prepare("INSERT INTO bills (uid,fy,number,order_id,type,source,subtotal,discount,tax,round_off,total,lines,payments,user,created_at) VALUES (?,'26-27',?,1,'takeaway','pos',100,0,0,0,100,'[]','[]','x','2026-01-01T10:00:00')");
  for (let i = 1; i <= 201; i++) put.run(`u${i}`, i);
  outlet.db.prepare("INSERT INTO bill_cancels (bill_uid,reason,user,created_at) VALUES ('u201','x','x','2026-01-01T11:00:00')").run();
  const { createServer } = await import('node:http');
  const portal = createServer((req, res) => res.end('<html>Sign in to this Wi-Fi</html>'));
  await new Promise(r => portal.listen(0, '127.0.0.1', r));
  set(outlet, 'hq_url', `http://127.0.0.1:${portal.address().port}`);
  set(outlet, 'hq_key', 'shared-secret-key-456');
  await assert.rejects(pushToHq(outlet.db));
  assert.equal(outlet.db.prepare('SELECT COUNT(*) n FROM synced').get().n, 0);
  portal.closeAllConnections();
  portal.close();
  set(head, 'hq_receive_key', 'shared-secret-key-456');
  set(outlet, 'hq_url', head.url);
  await pushToHq(outlet.db);
  await pushToHq(outlet.db);
  assert.deepEqual({ ...head.db.prepare('SELECT COUNT(*) n, SUM(cancelled) c FROM hq_bills').get() }, { n: 201, c: 1 });
});

test('guessing a PIN from many addresses is stopped, and a proxy does not hide who is asking', async () => {
  const app = await start('proxy');
  process.env.TRUST_PROXY = '1';
  try {
    const stranger = client(app), counter = client(app);
    assert.equal((await stranger('/api/setup', { pin: '4321' }, { 'x-forwarded-for': '10.0.0.9' })).status, 403);
    await ok(counter('/api/setup', { name: 'O', pin: '4321' }));
    const guess = (ip, pin = '0000') => stranger('/api/login', { user_id: 1, pin }, { 'x-forwarded-for': ip });
    for (let i = 0; i < 20; i++) await guess(`10.0.0.${i}`);
    assert.equal((await guess('10.0.1.1', '4321')).status, 429);
    await ok(counter('/api/login', { user_id: 1, pin: '4321' })); // the counter computer is never shut out
    assert.ok((await ok(counter('/api/audit'))).some(a => a.action === 'pin_lock'));
  } finally { delete process.env.TRUST_PROXY; }
});

test('the public side cannot flood the counter', async () => {
  const app = await start('flood');
  const phone = client(app);
  assert.equal((await phone('/api/public/order', { lines: Array(31).fill({ item_id: 1, qty: 1 }) })).status, 400);
  const pending = app.db.prepare("INSERT INTO orders (type,status,created_at) VALUES ('takeaway','pending','2026-01-01T00:00:00')");
  for (let i = 0; i < 30; i++) pending.run();
  assert.equal((await phone('/api/public/order', { lines: [{ item_id: 1, qty: 1 }] })).status, 429);
  assert.equal((await phone('/api/public/reserve', { name: 'x', phone: '9123400000', party: 2, at: '9999-99-99T99:99' })).status, 400);
  let last;
  for (let i = 0; i < 61; i++) last = await phone('/api/public/info');
  assert.equal(last.status, 429);
  assert.ok(app.db.prepare('EXPLAIN QUERY PLAN SELECT * FROM order_lines WHERE order_id=1').all().some(r => /order_lines_order/.test(r.detail)));
});

test('a backup is written whole, under its final name only', () => {
  const folder = join(dir, 'backups');
  backup(shop.db, folder);
  assert.deepEqual(readdirSync(folder).map(f => f.replace(/^\d{4}-\d\d-\d\d/, 'day')), ['day.db']);
});

test('a runaway question is cut off instead of freezing billing', async () => {
  const slow = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<3000000) SELECT COUNT(*) FROM n';
  await assert.rejects(runSelectGuarded(join(dir, 'shop.db'), slow, 20), /too long/);
  assert.equal((await runSelectGuarded(join(dir, 'shop.db'), 'SELECT 1 n'))[0].n, 1);
});

test('empty payment boxes are never taken to mean cash', () => {
  const modes = ['cash', 'card', 'upi'];
  assert.equal(paid({ cash: '', card: '', upi: '', full: '' }, modes, 10500), null);
  assert.deepEqual(paid({ full: 'upi' }, modes, 10500), [{ mode: 'upi', amount: 10500 }]);
  assert.deepEqual(paid({ cash: '200', full: 'upi' }, modes, 10500), [{ mode: 'cash', amount: 20000 }], 'a filled box wins');
  assert.deepEqual(paid({}, modes, 0), [], 'nothing to collect');
});

/* ---------- money that is not the bill itself ---------- */
let extra = 0;
const phone = () => `91${String(10000000 + ++extra)}`;
const dishOrder = async (qty = 1) => (await ok(cashier('/api/orders', { type: 'takeaway', lines: [{ item_id: ids.dosa, qty }] }))).id;
const billAs = (who, id, body) => who(`/api/orders/${id}/bill`, body);
const today = async () => Object.fromEntries((await ok(owner('/api/report/summary'))).rows);

test('a due bill is collected once, reversed by a second entry, and only then cancellable', async () => {
  const before = await today();
  const number = phone();
  const id = await dishOrder(2); // 210.00
  assert.equal((await billAs(cashier, id, { payments: [{ mode: 'due', amount: 21000 }] })).status, 400, 'money cannot be owed by nobody');
  const bill = await ok(billAs(cashier, id, { phone: number, name: 'Asha', payments: [{ mode: 'cash', amount: 1000 }, { mode: 'due', amount: 20000 }] }));
  const find = async () => (await ok(cashier('/api/customers'))).find(c => c.phone === number);
  const customer = await find();
  assert.equal(customer.owes, 20000);
  assert.equal(customer.points, 1, 'points only for the money paid');
  const collect = body => cashier(`/api/dues/${bill.uid}/collect`, body);
  assert.equal((await collect({ amount: 20001, mode: 'cash' })).status, 400);
  assert.equal((await collect({ amount: 100, mode: 'wallet' })).status, 400);
  assert.equal((await ok(collect({ amount: 5000, mode: 'upi', request: 'r1' }))).owed, 15000);
  assert.equal((await ok(collect({ amount: 5000, mode: 'upi', request: 'r1' }))).owed, 15000, 'a repeated request is not counted twice');
  const dues = await ok(cashier('/api/dues'));
  assert.equal(dues.owed, 15000);
  assert.equal(dues.collections.length, 1);
  assert.equal((await owner(`/api/bills/${bill.uid}/cancel`, { reason: 'wrong' })).status, 409, 'money was taken against it');
  const reverse = who => who(`/api/collections/${dues.collections[0].id}/reverse`, { reason: 'typed twice' });
  assert.equal((await reverse(cashier)).status, 403);
  await ok(reverse(owner));
  assert.equal((await reverse(owner)).status, 409);
  assert.equal((await collect({ amount: 5000, mode: 'upi', request: 'r1' })).status, 409, 'a reversed collection must not answer as saved');
  const ledger = await ok(owner('/api/report/ledger_due'));
  assert.equal(ledger.rows.at(-1)[4], '200.00', 'the ledger ends at what is owed');
  await ok(owner(`/api/bills/${bill.uid}/cancel`, { reason: 'wrong table' }));
  assert.equal((await find()).owes, 0);
  assert.equal((await ok(owner('/api/report/ledger_due'))).rows.at(-1)[4], '0.00');
  assert.equal((await today())['Cash in less cash out'], before['Cash in less cash out'], 'the cash part went back');
  assert.throws(() => shop.db.prepare('DELETE FROM dues').run(), /append-only/);
});

test('a bill with no charge needs the owner and a reason', async () => {
  const id = await dishOrder(); // 100.00 before tax
  const nc = { nc: true, reason: 'staff meal' };
  assert.equal((await billAs(captain, id, nc)).status, 403);
  assert.equal((await billAs(cashier, id, nc)).status, 403);
  assert.equal((await billAs(cashier, id, { ...nc, owner_pin: '0000' })).status, 403);
  assert.equal((await billAs(owner, id, { discount: 10000, payments: [] })).status, 400, 'a full discount goes through No charge, which records who and why');
  assert.equal((await billAs(owner, id, { nc: true })).status, 400);
  const before = await today();
  const bill = await ok(billAs(cashier, id, { ...nc, owner_pin: '1357' }));
  const saved = await ok(cashier(`/api/public/bill/${bill.uid}`));
  assert.equal(saved.total, 0);
  assert.deepEqual(saved.payments, [{ mode: 'nc', amount: 0 }]);
  const after = await today();
  assert.equal(after['No-charge bills'], before['No-charge bills'] + 1);
  assert.equal(after.Discounts, before.Discounts, 'not counted as a discount');
  const log = (await ok(owner('/api/audit'))).find(a => a.action === 'no_charge');
  assert.match(log.detail, /"approved_by":"(?!Ravi)/);
  const tally = await ok(owner('/api/report/tally'));
  assert.ok(!tally.includes(`>${bill.number}<`) || !tally.includes('<AMOUNT>0.00</AMOUNT>'), 'no empty voucher');
});

test('the shift count compares the drawer with what should be there, once', async () => {
  const shift = body => cashier('/api/shift/close', body);
  assert.equal((await shift({ counted: 0 })).status, 409);
  assert.equal((await captain('/api/shift')).status, 403);
  await ok(cashier('/api/shift/open', { opening: 50000 }));
  assert.equal((await cashier('/api/shift/open', { opening: 1 })).status, 409);
  await ok(billAs(cashier, await dishOrder(), { payments: [{ mode: 'cash', amount: 10500 }] }));
  await ok(billAs(cashier, await dishOrder(), { payments: [{ mode: 'upi', amount: 10500 }] }));
  await ok(cashier('/api/expenses', { note: 'milk', amount: 3000 }));
  const open = await ok(cashier('/api/shift'));
  assert.ok(!('expected' in open.open), 'the answer is not shown before counting');
  const closed = await ok(shift({ counted: 57000, note: 'short' }));
  assert.equal(closed.open, null);
  assert.equal(closed.last.expected, 57500);
  assert.equal(closed.last.counted - closed.last.expected, -500);
  assert.throws(() => shop.db.prepare('UPDATE shifts SET counted=1').run(), /cannot change/);
  const cash = (await ok(owner('/api/report/ledger_cash'))).rows;
  assert.equal(Number(cash.at(-1)[4]).toFixed(2), Number((await today())['Cash in less cash out']).toFixed(2), 'ledger and summary agree');
});

test('the table board follows the kitchen and the overview is for the owner', async () => {
  const table = await (async () => (await ok(owner('/api/e/tables', { name: 'T9' }))).id)();
  const seat = async () => (await ok(captain('/api/floor'))).tables.find(t => t.id === table).order;
  assert.equal(await seat(), null);
  const order = await ok(captain('/api/orders', { type: 'dine', table_id: table, lines: [{ item_id: ids.dosa, qty: 2 }] }));
  assert.equal((await seat()).status, 'new');
  assert.equal((await seat()).total, 21000);
  await ok(captain(`/api/orders/${order.id}/kot`, {}));
  assert.equal((await seat()).status, 'preparing');
  const line = (await ok(captain('/api/kitchen'))).find(l => l.order_id === order.id).id;
  await ok(captain(`/api/lines/${line}/status`, { status: 'preparing' }));
  await ok(captain(`/api/lines/${line}/status`, { status: 'ready' }));
  assert.equal((await seat()).status, 'ready');
  assert.deepEqual((await seat()).ready, [line]);
  await ok(captain(`/api/lines/${line}/status`, { status: 'served' }));
  assert.equal((await seat()).status, 'served');
  assert.equal((await cashier('/api/overview')).status, 403);
  const before = await ok(owner('/api/overview'));
  await ok(billAs(cashier, order.id, { payments: [{ mode: 'card', amount: 21000 }] }));
  const after = await ok(owner('/api/overview'));
  assert.equal(after.sales, before.sales + 21000);
  assert.equal(after.received.card, before.received.card + 21000);
  assert.equal(after.week.length, 7);
  assert.equal(after.week.at(-1).total, after.sales);
  assert.equal(after.floor.occupied, before.floor.occupied - 1);
  assert.ok((await ok(cashier('/api/bills'))).some(b => b.table_name === 'T9'));
  // quick picks on the billing screen: what sells, for anyone who takes orders
  assert.ok((await ok(captain('/api/menu'))).popular.includes(ids.dosa));
});

test('mistyping the owner PIN now and then never locks approval out', async () => {
  const app = await start('approve');
  process.env.TRUST_PROXY = '1'; // so the counter phone counts as another device
  try {
    const boss = client(app), till = client(app), from = { 'x-forwarded-for': '10.0.0.5' };
    await ok(boss('/api/setup', { name: 'O', pin: '4321' }));
    await ok(boss('/api/login', { user_id: 1, pin: '4321' }));
    const cashierId = (await ok(boss('/api/e/users', { name: 'C', role: 'cashier', pin: '2468' }))).id;
    const category_id = (await ok(boss('/api/e/categories', { name: 'Food' }))).id;
    const item_id = (await ok(boss('/api/e/items', { category_id, name: 'Tea', price: 1000, tax_rate: 0 }))).id;
    await ok(till('/api/login', { user_id: cashierId, pin: '2468' }, from));
    for (let i = 0; i < 21; i++) {
      const { id } = await ok(till('/api/orders', { type: 'takeaway', lines: [{ item_id, qty: 1 }] }, from));
      const give = owner_pin => till(`/api/orders/${id}/bill`, { nc: true, reason: 'staff', owner_pin }, from);
      assert.equal((await give('0000')).status, 403);
      await ok(give('4321'));
    }
  } finally { delete process.env.TRUST_PROXY; }
});

test('one payment clears a customer’s bills oldest first, and a retry is not counted twice', async () => {
  const number = phone();
  const owe = async qty => {
    const id = await dishOrder(qty);
    return ok(billAs(cashier, id, { phone: number, name: 'Kiran', payments: [{ mode: 'due', amount: 10500 * qty }] }));
  };
  const first = await owe(1), second = await owe(1);
  const mine = async () => (await ok(cashier('/api/dues'))).bills.filter(b => b.phone === number);
  const customer = (await mine())[0].customer_id;
  const collect = body => cashier(`/api/dues/customer/${customer}/collect`, body);
  assert.equal((await captain(`/api/dues/customer/${customer}/collect`, { amount: 100, mode: 'cash', request: 'c0' })).status, 403);
  assert.equal((await collect({ amount: 21001, mode: 'cash', request: 'c1' })).status, 400, 'more than is owed');
  assert.equal((await collect({ amount: 15000, mode: 'cash' })).status, 400, 'no request id, no safe retry');
  assert.equal((await ok(collect({ amount: 15000, mode: 'cash', request: 'c2' }))).owed, 6000);
  assert.equal((await ok(collect({ amount: 15000, mode: 'cash', request: 'c2' }))).owed, 6000);
  assert.deepEqual((await mine()).map(b => [b.uid, b.owed]), [[second.uid, 6000]]);
  assert.ok(first.uid);
});

test('a shelf count writes the difference, once', async () => {
  const id = (await ok(owner('/api/e/ingredients', { name: 'Beans', unit: 'kg', low_at: 1, cost: 0 }))).id;
  await ok(owner('/api/stock/move', { ingredient_id: id, reason: 'purchase', qty: 5 }));
  const count = counted => cashier('/api/stock/count', { ingredient_id: id, counted });
  const now = async () => (await ok(cashier('/api/stock'))).find(i => i.id === id).stock;
  assert.equal((await count(-1)).status, 400);
  assert.equal((await count('')).status, 400, 'an empty box is not a count of nothing');
  assert.equal((await captain('/api/stock/count', { ingredient_id: id, counted: 1 })).status, 403);
  assert.equal((await ok(count(3.2))).change, -1.8);
  assert.equal((await ok(count(3.2))).change, 0);
  assert.equal(await now(), 3.2);
});

test('a menu file is previewed before it changes a price', async () => {
  assert.equal((await cashier('/api/menu/export')).status, 403);
  const file = await ok(owner('/api/menu/export'));
  const rows = fromCsv(file);
  assert.deepEqual(rows[0], ['id', 'serial', 'section', 'name', 'description', 'price', 'tax_rate', 'veg', 'on_menu']);
  const at = name => rows.findIndex(r => r[3] === name);
  const dosa = [...rows[at('Dosa')]];
  assert.equal(dosa[5], '100.00');
  dosa[5] = '120';
  const send = (list, extra = {}) => owner('/api/menu/import', { text: toCsv([rows[0], ...list]), ...extra });
  const price = async () => (await ok(owner('/api/menu'))).items.find(i => i.id === ids.dosa).price;

  const plan = await ok(send([dosa, ['', '', 'Sweets', 'Kulfi', '', '60', '5', 'yes', 'yes']]));
  assert.deepEqual(plan.changes.map(c => [c.name, c.isNew]), [['Dosa', false], ['Kulfi', true]]);
  assert.deepEqual(plan.changes[0].fields.price, [10000, 12000]);
  assert.deepEqual(plan.newSections, ['Sweets']);
  assert.equal(await price(), 10000, 'a preview changes nothing');

  const broken = await ok(send([dosa, ['', '', 'Sweets', 'Jalebi', '', '1,000', '', '', '']]));
  assert.equal(broken.errors.length, 1);
  assert.equal((await send([dosa, ['', '', 'Sweets', 'Jalebi', '', '1,000', '', '', '']], { apply: broken.version })).status, 400);
  assert.equal(await price(), 10000);

  const renamed = [...dosa]; renamed[3] = 'Ghee Dosa';
  const ask = await ok(send([renamed]));
  assert.equal(ask.changes[0].renamedFrom, 'Dosa');
  assert.equal((await send([renamed], { apply: ask.version })).status, 400, 'a rename needs a tick');

  assert.equal((await send([dosa], { apply: 'stale' })).status, 409);
  const one = await ok(send([dosa]));
  assert.equal((await ok(send([dosa], { apply: one.version }))).applied, 1);
  assert.equal(await price(), 12000);
  dosa[5] = '100';
  const back = await ok(send([dosa]));
  await ok(send([dosa], { apply: back.version }));
});

test('the debrief keeps sales figures from a cashier', async () => {
  const mine = await ok(owner('/api/debrief'));
  assert.ok(mine.some(f => f.area === 'sales'));
  assert.ok((await ok(cashier('/api/debrief'))).every(f => !['sales', 'money'].includes(f.area)));
  assert.equal((await captain('/api/debrief')).status, 403);
  assert.equal((await cashier('/api/debrief/ai', {})).status, 403);
  const spent = await ok(cashier('/api/expenses/totals'));
  assert.ok(spent.month >= spent.week && spent.week >= spent.today);
});

test('a money or stock save that is retried after a lost reply is recorded once', async () => {
  const twice = async (path, body) => { await ok(cashier(path, body)); await ok(cashier(path, body)); };
  const total = async () => (await ok(cashier('/api/expenses'))).filter(e => e.note === 'Gas').length;
  await twice('/api/expenses', { note: 'Gas', amount: 90000, request: 'retry-expense' });
  assert.equal(await total(), 1);
  const beans = (await ok(owner('/api/e/ingredients', { name: 'Sugar', unit: 'kg', low_at: 1, cost: 0 }))).id;
  await twice('/api/stock/move', { ingredient_id: beans, reason: 'purchase', qty: 4, request: 'retry-stock' });
  assert.equal((await ok(cashier('/api/stock'))).find(i => i.id === beans).stock, 4);
  const number = phone();
  await ok(billAs(cashier, await dishOrder(1), { phone: number, name: 'Meera', payments: [{ mode: 'cash', amount: 10500 }] }));
  const customer = (await ok(cashier(`/api/customer?phone=${number}`))).id;
  await twice('/api/wallet', { customer_id: customer, amount: 5000, mode: 'cash', request: 'retry-wallet' });
  assert.equal((await ok(cashier(`/api/customer?phone=${number}`))).wallet, 5000);
  const vendor = (await ok(owner('/api/e/vendors', { name: 'Retry Traders' }))).id;
  await ok(cashier('/api/purchases', { vendor_id: vendor, lines: [{ ingredient_id: beans, qty: 2 }] }));
  const po = async () => (await ok(cashier('/api/purchases'))).find(x => x.vendor === 'Retry Traders');
  await ok(cashier(`/api/purchases/${(await po()).id}/receive`, { costs: { [beans]: 8000 } }));
  await twice(`/api/purchases/${(await po()).id}/pay`, { amount: 3000, mode: 'cash', request: 'retry-pay' });
  assert.equal((await po()).paid, 3000);
});

test('a section switched off takes its dishes off sale', async () => {
  const section = (await ok(owner('/api/e/categories', { name: 'Seasonal' }))).id;
  const dish = (await ok(owner('/api/e/items', { category_id: section, name: 'Mango Lassi', price: 9000, tax_rate: 5 }))).id;
  const listed = async () => (await ok(owner('/api/menu'))).items.some(i => i.id === dish);
  const order = () => owner('/api/orders', { type: 'takeaway', lines: [{ item_id: dish, qty: 1 }] });
  assert.equal(await listed(), true);
  await ok(owner(`/api/e/categories/${section}`, { active: false }));
  assert.equal(await listed(), false);
  assert.equal((await order()).status, 400);
  await ok(owner(`/api/e/categories/${section}`, { active: true }));
  await ok(order());
});

test('a sale made after a jar was counted is not lost, and a resent count is applied once', async () => {
  const id = (await ok(owner('/api/e/ingredients', { name: 'Paneer', unit: 'kg', low_at: 1, cost: 0 }))).id;
  await ok(owner('/api/stock/move', { ingredient_id: id, reason: 'purchase', qty: 10 }));
  await ok(owner('/api/stock/move', { ingredient_id: id, reason: 'wastage', qty: 1 })); // stands in for a sale made after the count
  const save = () => ok(cashier('/api/stock/count', { ingredient_id: id, counted: 8, seen: 10, request: 'count-1' }));
  await save(); await save();
  assert.equal((await ok(cashier('/api/stock'))).find(i => i.id === id).stock, 7, '2 were missing at the count, then 1 was used');
});

test('a menu preview refuses the same new dish twice', async () => {
  const head = ['id', 'serial', 'section', 'name', 'description', 'price', 'tax_rate', 'veg', 'on_menu'];
  const row = ['', '', 'Seasonal', 'Cortado', '', '150', '5', 'yes', 'yes'];
  const plan = await ok(owner('/api/menu/import', { text: toCsv([head, row, row]) }));
  assert.deepEqual(plan.errors.map(e => e.line), [3]);
});

test('the debrief puts what cannot wait first', async () => {
  const db = shop.db;
  const cream = (await ok(owner('/api/e/ingredients', { name: 'Cream', unit: 'l', low_at: 2, cost: 0 }))).id;
  const order = await ok(owner('/api/orders', { type: 'takeaway', lines: [{ item_id: ids.dosa, qty: 1 }] }));
  await ok(owner(`/api/orders/${order.id}/kot`, {}));
  db.prepare('UPDATE order_lines SET sent_at=? WHERE order_id=?').run(since(1), order.id);
  db.prepare("INSERT INTO calls (table_id,reason,created_at) VALUES (?, 'Bill', ?)").run(ids.table, since(0));
  db.prepare("INSERT INTO reservations (name,phone,party,at,created_at) VALUES ('Rao', '9000000000', 4, ?, ?)").run(since(-0.5).slice(0, 16), since(0));
  const vendor = (await ok(owner('/api/e/vendors', { name: 'Dairy Co' }))).id;
  db.prepare("INSERT INTO purchases (vendor_id,lines,status,amount,user,created_at) VALUES (?, '[]', 'received', 50000, 'Asha', ?)").run(vendor, since(0));

  const list = await ok(owner('/api/debrief'));
  const find = text => list.find(f => `${f.title} ${f.detail}`.includes(text));
  assert.equal(find('Cream').tone, 'urgent', 'nothing left is urgent');
  assert.equal(find('T1').tone, 'urgent', 'a table is calling');
  assert.equal(find('Rao').tone, 'urgent', 'a booking within the hour');
  assert.equal(find('15 minutes').tone, 'urgent');
  assert.equal(find('Dairy Co').tone, 'warn');
  const ranks = list.map(f => ['urgent', 'warn', 'good'].indexOf(f.tone));
  assert.deepEqual(ranks, [...ranks].sort(), 'urgent, then warn, then good');

  db.prepare('UPDATE calls SET done=1').run();
  db.prepare("UPDATE reservations SET status='cancelled' WHERE name='Rao'").run();
  db.prepare("DELETE FROM purchases WHERE vendor_id=?").run(vendor);
  await ok(owner(`/api/orders/${order.id}/void`, { reason: 'test' }));
  await ok(owner(`/api/e/ingredients/${cream}`, { active: false }));
});

test('the advanced view agrees with the bills, and only the owner sees it', async () => {
  const before = await ok(owner('/api/advanced?range=week'));
  const order = await ok(cashier('/api/orders', { type: 'dine', table_id: ids.table, lines: [{ item_id: ids.dosa, qty: 2 }] }));
  await ok(cashier(`/api/orders/${order.id}/kot`, {}));
  assert.ok((await ok(owner('/api/insights'))).kitchen.dishes >= 2);
  const { total } = (await ok(owner('/api/floor'))).queue.find(c => c.order_id === order.id);
  await ok(cashier(`/api/orders/${order.id}/bill`, { payments: [{ mode: 'upi', amount: total }] }));
  const after = await ok(owner('/api/advanced?range=week'));
  assert.equal(after.orders, before.orders + 1);
  assert.equal(after.collections.amount, before.collections.amount + total);
  assert.equal(after.collections.amount, after.points.reduce((s, p) => s + p.amount, 0));
  assert.equal(after.collections.amount, after.mix.reduce((s, m) => s + m.amount, 0));
  assert.ok(after.pnl.revenue > before.pnl.revenue && after.pnl.revenue - before.pnl.revenue < total); // tax is not revenue
  assert.equal(after.pnl.profit, after.pnl.revenue - after.pnl.spent - after.pnl.bought);
  assert.equal(after.byTime.reduce((s, n) => s + n, 0), after.orders);
  assert.ok((await ok(owner('/api/insights'))).tables.find(t => t.name === 'T1').bills >= 1);
  for (const range of ['today', 'days30', 'month']) await ok(owner(`/api/advanced?range=${range}`));
  assert.equal((await owner('/api/advanced?range=year')).status, 400);
  assert.equal((await cashier('/api/advanced')).status, 403);
  assert.equal((await cashier('/api/insights')).status, 403);
  // what has been served leaves the live kitchen list and shows under History
  const served = (await ok(owner('/api/kitchen'))).filter(l => l.order_id === order.id);
  assert.ok(served.length >= 1);
  await ok(owner(`/api/lines/${served[0].id}/status`, { status: 'served' }));
  assert.ok(!(await ok(owner('/api/kitchen'))).some(l => l.id === served[0].id));
  assert.ok((await ok(owner('/api/kitchen?served'))).some(l => l.id === served[0].id));
  assert.ok((await ok(owner('/api/bills'))).every(b => b.opened_at));
});

