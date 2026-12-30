// One server for the whole restaurant: every screen is a web page talking to this over the local network.
import http from 'node:http';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, resolve, sep } from 'node:path';
import qrcode from 'qrcode-generator';
import { openDb, backup } from './db.js';
import { configureServiceAccounts } from './accounts.js';
import * as core from './core.js';
import * as books from './books.js';
import { floor, overview, popular, debrief, expenseTotals } from './views.js';
import { advanced, insights } from './insights.js';
import { exportMenu, importMenu } from './menuio.js';
import { report, csv, tallyXml } from './reports.js';
import { ask, writeDebrief } from './ai.js';

const { HttpError, bad, int, text, tx, audit, now, setting } = core;
const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8' };
const PAGES = { '/': 'index.html', '/order': 'order.html', '/kiosk': 'order.html', '/tokens': 'screen.html', '/board': 'screen.html', '/site': 'site.html' };

const PUBLIC_SETTINGS = ['name', 'address', 'phone', 'gstin', 'upi_id', 'bill_footer', 'google_review_url', 'about', 'public_url'];
const SETTINGS = [...PUBLIC_SETTINGS, 'loyalty_percent', 'point_value', 'outlet_code', 'hq_url', 'hq_key', 'hq_receive_key', 'api_key', 'report_key'];

// Simple entities: column -> type. Anything not listed here cannot be written.
const MONEY = 'money', INT = 'int', NUM = 'num', STR = 'str', BOOL = 'bool', PHOTO = 'photo';
const ENTITIES = {
  categories: { name: STR, sort: INT, active: BOOL },
  items: { category_id: INT, name: STR, description: STR, price: MONEY, tax_rate: NUM, veg: BOOL, active: BOOL, photo: PHOTO },
  variations: { item_id: INT, name: STR, price: MONEY, active: BOOL },
  addons: { item_id: INT, name: STR, price: MONEY, active: BOOL },
  tables: { name: STR, seats: INT, active: BOOL },
  customers: { name: STR, phone: STR, email: STR, address: STR, birthday: STR, notes: STR, active: BOOL },
  vendors: { name: STR, phone: STR, active: BOOL },
  ingredients: { name: STR, unit: STR, low_at: NUM, cost: MONEY, active: BOOL },
  recipes: { item_id: INT, ingredient_id: INT, qty: NUM, active: BOOL },
  users: { name: STR, role: STR, active: BOOL },
};

function clean(entity, body, creating) {
  const out = {};
  for (const [col, type] of Object.entries(ENTITIES[entity])) {
    if (!(col in body)) continue;
    const v = body[col];
    if (type === PHOTO) {
      const p = String(v ?? '');
      if (p && !(p.length <= 60000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(p))) bad('Photo must be a small JPEG, PNG or WebP image');
      out[col] = p;
    } else if (type === STR) out[col] = entity === 'customers' && col === 'phone' ? core.phoneOf(v) : text(v, 300);
    else if (type === BOOL) out[col] = v ? 1 : 0;
    else if (type === NUM) { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e7) bad(`${col} is invalid`); out[col] = n; }
    else out[col] = int(v, col, 0, 1e9);
  }
  if (out.name === '') bad('Name is required');
  if (creating && !out.name && entity !== 'recipes') bad('Name is required');
  if (entity === 'users' && body.pin) out.pin_hash = core.hashPin(body.pin);
  if (entity === 'users' && creating && !out.pin_hash) bad('A PIN is required');
  if (entity === 'tables' && creating) out.key = randomBytes(9).toString('base64url');
  return out;
}

function save(db, entity, id, body, user) {
  return tx(db, () => {
    if (entity === 'users' && setting(db, 'service_accounts')) bad('Access is managed through the Owner and Staff accounts only');
    const row = clean(entity, body, !id);
    const cols = Object.keys(row);
    if (!cols.length) bad('Nothing to save');
    if (entity === 'tables' && id && row.active === 0 && db.prepare("SELECT 1 FROM orders WHERE table_id=? AND status IN ('open','pending')").get(Number(id)))
      bad('That table has an order. Bill or void it first.', 409);
    if (id) {
      db.prepare(`UPDATE ${entity} SET ${cols.map(c => `${c}=?`).join()} WHERE id=?`).run(...Object.values(row), int(id, 'id'));
      if (entity === 'users') {
        if (!db.prepare("SELECT 1 FROM users WHERE role='owner' AND active=1").get()) bad('There must be one active owner');
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(Number(id)); // a changed role or PIN signs that person out
      }
    } else id = Number(db.prepare(`INSERT INTO ${entity} (${cols.join()}) VALUES (${cols.map(() => '?').join()})`).run(...Object.values(row)).lastInsertRowid);
    if (['items', 'variations', 'addons', 'users', 'customers'].includes(entity)) audit(db, user.name, `${entity}_save`, { id: Number(id), ...row, pin_hash: undefined, photo: undefined });
    return { id: Number(id) };
  });
}

const list = (db, entity) => entity === 'users'
  ? db.prepare('SELECT id,name,role,active FROM users ORDER BY name').all()
  : db.prepare(`SELECT * FROM ${entity} ORDER BY id DESC LIMIT 2000`).all();

/** At most `max` calls per key per minute. */
function limiter() {
  const hits = new Map();
  return (key, max) => {
    const t = Date.now();
    if (hits.size > 5000) hits.clear();
    const recent = (hits.get(key) || []).filter(x => t - x < 60e3);
    if (recent.length >= max) bad('Too many requests, wait a minute', 429);
    hits.set(key, [...recent, t]);
  };
}

/** Wrong PINs lock out: 1 minute after `limit` misses, doubling up to an hour. fail() is true when a lock starts. */
function lockout(limit) {
  const failed = new Map();
  return {
    check(key) { if (failed.get(key)?.until > Date.now()) bad('Too many wrong PINs. Try again later.', 429); },
    fail(key) { const n = (failed.get(key)?.n || 0) + 1; failed.set(key, { n, until: n < limit ? 0 : Date.now() + Math.min(2 ** (n - limit), 60) * 60e3 }); return n === limit; },
    clear(key) { failed.delete(key); },
  };
}

const isLocal = ip => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
/** Behind your own HTTPS proxy (TRUST_PROXY=1) every request arrives from this computer, so the proxy's header says who sent it. */
function clientIp(req) {
  const peer = req.socket.remoteAddress;
  const forwarded = process.env.TRUST_PROXY && isLocal(peer) && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return forwarded || peer;
}

/** The address other devices on the Wi-Fi can open. "localhost" only works on this computer. */
export function lanAddress(port, adapters = networkInterfaces()) {
  // VirtualBox, Hyper-V/WSL and VMware add adapters that no phone can reach
  const virtual = (name, a) => /virtual|vethernet|vmware|vbox|docker/i.test(name) || /^(0a:00:27|00:15:5d|00:50:56|00:0c:29)/i.test(a.mac);
  const found = Object.entries(adapters).flatMap(([name, list]) => list.filter(a => a.family === 'IPv4' && !a.internal && !virtual(name, a)).map(a => ({ name, ip: a.address })));
  const best = found.find(a => /wi-?fi|wlan/i.test(a.name)) || found[0];
  return best ? `http://${best.ip}:${port}` : '';
}

const sameKey = (given, real) => !!real && !!given && Buffer.byteLength(given) === Buffer.byteLength(real) && timingSafeEqual(Buffer.from(given), Buffer.from(real));
const publicSettings = db => Object.fromEntries(PUBLIC_SETTINGS.map(k => [k, setting(db, k)]));

function qrSvg(value) {
  const q = qrcode(0, 'M');
  q.addData(value);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
}

/** Only a table's own QR key lets a phone order for that table. */
function tableFor(db, b) {
  const t = db.prepare('SELECT * FROM tables WHERE id=? AND active=1').get(int(b.table_id, 'Table'));
  if (!t || !sameKey(String(b.key || ''), t.key)) bad('Scan the QR code on your table again', 403);
  return t;
}

function placePending(db, b, source) {
  if (b.lines?.length > 30) bad('That is too much for one order. Please order at the counter.');
  if (db.prepare("SELECT COUNT(*) n FROM orders WHERE status='pending'").get().n >= 30) bad('Many orders are waiting. Please order at the counter.', 429);
  const table = b.table_id ? tableFor(db, b) : null;
  // no phone number means no customer record, so the name travels with the order note
  const note = [!b.phone && text(b.name, 60), text(b.note, 200)].filter(Boolean).join(' · ');
  const id = core.createOrder(db, { type: table ? 'dine' : 'takeaway', table_id: table?.id, name: b.name, phone: b.phone, note, lines: b.lines, request: b.request }, { source, status: 'pending' });
  return { id, token: core.getOrder(db, id).token };
}

/** Sends bills and cancellations to head office. Safe to repeat: head office keys them by uid. */
export async function pushToHq(db) {
  const url = setting(db, 'hq_url');
  if (!url) return { sent: 0 };
  const bills = db.prepare("SELECT * FROM bills WHERE 'b:'||uid NOT IN (SELECT what FROM synced) ORDER BY id LIMIT 200").all();
  // a cancellation goes only once head office has its bill, or it would be dropped there and marked sent here
  const going = new Set(bills.map(b => b.uid)), has = db.prepare('SELECT 1 FROM synced WHERE what=?');
  const cancels = db.prepare("SELECT * FROM bill_cancels WHERE 'c:'||bill_uid NOT IN (SELECT what FROM synced)").all()
    .filter(c => going.has(c.bill_uid) || has.get(`b:${c.bill_uid}`)).slice(0, 200);
  if (!bills.length && !cancels.length) return { sent: 0 };
  const status = error => db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').run('sync_status', JSON.stringify({ at: now(), error }));
  try {
    const res = await fetch(new URL('/api/hq/push', url), {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'content-type': 'application/json', 'x-hq-key': setting(db, 'hq_key') },
      body: JSON.stringify({ outlet: setting(db, 'outlet_code', 'outlet'), bills, cancels: cancels.map(c => c.bill_uid) }),
    });
    if (!res.ok) throw new Error(`Head office answered ${res.status}`);
    // a Wi-Fi sign-in page also answers 200
    if (!(await res.json().catch(() => null))?.ok) throw new Error('That address did not answer like head office');
  } catch (e) { status(e.message); throw e; }
  const mark = db.prepare('INSERT OR IGNORE INTO synced (what) VALUES (?)');
  for (const b of bills) mark.run(`b:${b.uid}`);
  for (const c of cancels) mark.run(`c:${c.bill_uid}`);
  status('');
  return { sent: bills.length + cancels.length };
}

const OWNER = ['owner'], CASH = ['owner', 'staff', 'cashier'], FLOOR = ['owner', 'staff', 'cashier', 'captain'], ANY = ['owner', 'staff', 'cashier', 'captain', 'kitchen'];

function routes(db, file) {
  const r = [], limit = limiter(), pins = lockout(5), accounts = lockout(20);
  const add = (method, path, roles, fn) => r.push({ method, re: new RegExp(`^${path.replace(/:\w+/g, '([\\w-]+)')}$`), roles, fn });
  const get = (path, roles, fn) => add('GET', path, roles, fn);
  const post = (path, roles, fn) => add('POST', path, roles, fn);

  // sign-in
  get('/api/boot', null, () => ({ setup: !db.prepare('SELECT 1 FROM users').get(), users: db.prepare('SELECT id,name,role FROM users WHERE active=1 ORDER BY name').all(), name: setting(db, 'name', 'Tiffin') }));
  post('/api/setup', null, ({ body, req }) => tx(db, () => {
    if (db.prepare('SELECT 1 FROM users').get()) bad('Already set up', 409);
    if (!isLocal(req.socket.remoteAddress) || req.headers['x-forwarded-for']) bad('Do first-time setup on the server computer itself', 403);
    db.prepare("INSERT INTO users (name,role,pin_hash) VALUES (?,'owner',?)").run(text(body.name, 60) || 'Owner', core.hashPin(body.pin));
    db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').run('name', text(body.restaurant, 80) || 'My Restaurant');
    return { ok: true };
  }));
  post('/api/login', null, ({ body, req, res }) => {
    const id = int(body.user_id, 'User'), ip = clientIp(req), key = `${ip}:${id}`;
    // per device, and per account across devices; the counter computer can always get in
    pins.check(key);
    if (!isLocal(ip)) accounts.check(id);
    const user = db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(id) || bad('Wrong PIN', 401);
    if (!core.checkPin(body.pin, user.pin_hash)) {
      const device = pins.fail(key), everywhere = !isLocal(ip) && accounts.fail(id);
      if (device || everywhere) audit(db, user.name, 'pin_lock', { from: ip, everywhere });
      bad('Wrong PIN', 401);
    }
    pins.clear(key);
    accounts.clear(id);
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
    db.prepare('INSERT INTO sessions (token,user_id,expires) VALUES (?,?,?)').run(token, user.id, Date.now() + 16 * 3600e3);
    res.setHeader('set-cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=57600`);
    return { name: user.name, role: user.role };
  });
  post('/api/logout', ANY, ({ sid, res }) => { db.prepare('DELETE FROM sessions WHERE token=?').run(sid); res.setHeader('set-cookie', 'sid=; Path=/; Max-Age=0'); return { ok: true }; });
  get('/api/me', ANY, ({ user, req }) => ({ name: user.name, role: user.role, settings: publicSettings(db), point_value: Number(setting(db, 'point_value', '100')), lan: lanAddress(req.socket.localPort) }));

  // menu and simple records
  get('/api/menu', ANY, () => ({ ...core.menu(db), popular: popular(db) }));
  get('/api/tables', ANY, () => db.prepare(`SELECT t.id, t.name, t.seats, t.active, o.id order_id, o.status order_status FROM tables t
    LEFT JOIN orders o ON o.table_id=t.id AND o.status IN ('open','pending') WHERE t.active=1 GROUP BY t.id ORDER BY t.name`).all());
  for (const entity of Object.keys(ENTITIES)) {
    const read = entity === 'users' ? OWNER : CASH;
    const write = entity === 'customers' ? CASH : OWNER;
    get(`/api/e/${entity}`, read, () => list(db, entity));
    post(`/api/e/${entity}`, write, ({ body, user }) => save(db, entity, null, body, user));
    post(`/api/e/${entity}/:id`, write, ({ params: [id], body, user }) => save(db, entity, id, body, user));
  }

  post('/api/tables/:id/newkey', OWNER, ({ params: [id], user }) => {
    db.prepare('UPDATE tables SET key=? WHERE id=?').run(randomBytes(9).toString('base64url'), int(id, 'Table'));
    audit(db, user.name, 'table_new_qr', { table: Number(id) });
    return { ok: true };
  });

  // orders and kitchen
  get('/api/orders', FLOOR, () => db.prepare("SELECT id FROM orders WHERE status IN ('open','pending') ORDER BY id").all().map(o => core.getOrder(db, o.id)));
  get('/api/orders/:id', FLOOR, ({ params: [id], query }) => core.preview(db, id, Number(query.get('discount') || 0)));
  post('/api/orders', FLOOR, ({ body, user }) => core.getOrder(db, core.createOrder(db, body, { source: user.role === 'captain' ? 'captain' : body.source === 'phone' ? 'phone' : 'pos', status: 'open', userId: user.id })));
  post('/api/orders/:id/lines', FLOOR, ({ params: [id], body }) => core.appendLines(db, id, body.lines, body.request));
  post('/api/orders/:id/kot', FLOOR, ({ params: [id] }) => core.sendKot(db, id));
  post('/api/orders/:id/accept', FLOOR, ({ params: [id], body }) => core.acceptOrder(db, id, body.lines));
  post('/api/orders/:id/void', FLOOR, ({ params: [id], body, user }) => { core.voidOrder(db, id, body.reason, user); return { ok: true }; });
  post('/api/orders/:id/lines/:line/cancel', FLOOR, ({ params: [id, line], body, user }) => core.cancelLine(db, id, line, body.reason, user));
  post('/api/orders/:id/charge', CASH, ({ params: [id], body }) => core.addCharge(db, id, body));
  post('/api/orders/:id/delivery', FLOOR, ({ params: [id], body }) => { core.setDelivery(db, id, body); return { ok: true }; });
  get('/api/deliveries', FLOOR, () => db.prepare(`SELECT o.id, o.token, o.source, o.status, o.address, o.rider, o.delivery, o.created_at, c.name customer_name, c.phone customer_phone,
    (SELECT total FROM bills b WHERE b.order_id=o.id AND b.uid NOT IN (SELECT bill_uid FROM bill_cancels) ORDER BY b.id DESC LIMIT 1) total
    FROM orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.type='delivery' AND o.status IN ('open','billed') AND o.created_at>=? ORDER BY o.id DESC`).all(core.since(18)));
  // The floor can re-seat a party without copying or recreating its tickets.
  post('/api/orders/:id/transfer', FLOOR, ({ params: [id], body, user }) => tx(db, () => {
    const order = core.getOrder(db, id), target = int(body.table_id, 'Table');
    if (order.type !== 'dine' || order.status !== 'open' || order.table_id !== Number(body.from)) bad('This table changed. Refresh the floor.', 409);
    if (!db.prepare('SELECT 1 FROM tables WHERE active=1 AND id=?').get(target)) bad('Unknown table');
    if (db.prepare("SELECT 1 FROM orders WHERE table_id=? AND status IN ('open','pending')").get(target)) bad('Table is already in use', 409);
    db.prepare('UPDATE orders SET table_id=? WHERE id=?').run(target, order.id);
    audit(db, user.name, 'transfer', { order: order.id, from: order.table_id, to: target });
    return core.getOrder(db, id);
  }));
  post('/api/orders/:id/service', FLOOR, ({ params: [id], body, user }) => tx(db, () => {
    const order = core.getOrder(db, id);
    if (order.status !== 'open') bad('Order is no longer open', 409);
    if (body.note !== undefined && body.previous !== order.note) bad('Instructions changed. Reopen the order to review them.', 409);
    const note = body.note === undefined ? order.note : text(body.note, 600);
    const name = order.customer_id || body.name === undefined ? order.guest_name : text(body.name, 80);
    const phone = order.customer_id || body.phone === undefined ? order.guest_phone : text(body.phone, 24);
    if (phone && !/^[+0-9 ()-]{7,24}$/.test(phone)) bad('Check the phone number');
    db.prepare('UPDATE orders SET note=?,guest_name=?,guest_phone=? WHERE id=?').run(note, name, phone, order.id);
    if (body.server) db.prepare('INSERT OR REPLACE INTO table_service(order_id,server) VALUES (?,?)').run(order.id, text(body.server,45));
    audit(db, user.name, 'service_details', { order: order.id });
    return core.getOrder(db, id);
  }));
  post('/api/reservations', FLOOR, ({ body, user }) => tx(db, () => {
    const table = int(body.table_id, 'Table'), at = text(body.at, 16), name = text(body.name, 80);
    if (!name || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at) || !Number.isFinite(Date.parse(at)) || at < now().slice(0,16)) bad('Choose a guest and an upcoming time');
    if (!db.prepare('SELECT 1 FROM tables WHERE active=1 AND id=?').get(table)) bad('Unknown table');
    if (db.prepare("SELECT 1 FROM reservations WHERE table_id=? AND status='confirmed' AND substr(at,1,16)=?").get(table,at)) bad('This slot is already booked',409);
    const r = db.prepare("INSERT INTO reservations (name,phone,party,at,table_id,status,created_at) VALUES (?,?,?,?,?,'confirmed',?)")
      .run(name,text(body.phone,24),int(body.party,'Guests',1,100),at,table,now());
    audit(db,user.name,'reservation',{ id: Number(r.lastInsertRowid), table, at });
    return { ok:true };
  }));

  get('/api/kitchen', ANY, ({ query }) => db.prepare(`SELECT l.id, l.order_id, l.name, l.qty, l.note, l.kot, l.sent_at, l.kitchen, o.type, o.token, o.note order_note, t.name table_name, COALESCE(c.name,o.guest_name) customer, i.veg FROM order_lines l
    JOIN orders o ON o.id=l.order_id LEFT JOIN tables t ON t.id=o.table_id
    LEFT JOIN customers c ON c.id=o.customer_id LEFT JOIN items i ON i.id=l.item_id
    WHERE l.sent_at>=? AND l.cancelled=0 AND (l.kitchen='served')=? AND o.status<>'void' ORDER BY l.sent_at, l.id`).all(core.since(18), query.has('served') ? 1 : 0));
  post('/api/lines/:id/status', ANY, ({ params: [id], body }) => {
    if (!['new', 'preparing', 'ready', 'served'].includes(body.status)) bad('Unknown status');
    db.prepare('UPDATE order_lines SET kitchen=? WHERE id=?').run(body.status, int(id, 'Line'));
    return { ok: true };
  });
  get('/api/calls', FLOOR, () => db.prepare('SELECT c.*, t.name table_name FROM calls c JOIN tables t ON t.id=c.table_id WHERE done=0 ORDER BY c.id').all());
  post('/api/calls/:id/done', FLOOR, ({ params: [id] }) => { db.prepare('UPDATE calls SET done=1 WHERE id=?').run(int(id, 'Call')); return { ok: true }; });

  // bills
  // the owner's PIN typed at the counter counts as the owner; guesses are limited like sign-in, with their own count
  const approver = (user, pin, req) => {
    if (user.role === 'owner') return user.name;
    if (!pin) return null;
    const ip = clientIp(req), key = `${ip}:owner`;
    pins.check(key);
    if (!isLocal(ip)) accounts.check('owner');
    const owner = db.prepare("SELECT name, pin_hash FROM users WHERE role='owner' AND active=1").all().find(o => core.checkPin(pin, o.pin_hash));
    if (!owner) {
      const device = pins.fail(key), everywhere = !isLocal(ip) && accounts.fail('owner');
      if (device || everywhere) audit(db, user.name, 'pin_lock', { from: ip, everywhere, owner: true });
      bad('Wrong owner PIN', 403);
    }
    pins.clear(key);
    accounts.clear('owner');
    return owner.name;
  };
  post('/api/orders/:id/bill', CASH, ({ params: [id], body, user, req }) => core.createBill(db, id, body, user, approver(user, body.owner_pin, req)));

  // table board and owner overview
  get('/api/floor', FLOOR, () => floor(db));
  get('/api/overview', OWNER, () => overview(db));
  get('/api/advanced', OWNER, ({ query }) => advanced(db, query.get('range') || 'week'));
  get('/api/insights', OWNER, () => insights(db));
  get('/api/debrief', CASH, ({ user }) => debrief(db, user.role));
  post('/api/debrief/ai', OWNER, () => writeDebrief(overview(db)));
  // changes when anything the Sell screen shows about the menu changes
  get('/api/menu/rev', FLOOR, () => ({ rev: createHash('sha1').update(JSON.stringify(['categories', 'items', 'variations', 'addons'].map(t =>
    db.prepare(`SELECT ${t === 'items' ? 'id,category_id,name,description,price,tax_rate,veg,active,length(photo)' : '*'} FROM ${t}`).all()))).digest('hex') }));
  get('/api/menu/export', OWNER, () => ({ download: 'menu.csv', type: 'text/csv; charset=utf-8', body: exportMenu(db) }));
  post('/api/menu/import', OWNER, ({ body, user }) => importMenu(db, body, user));
  post('/api/dues/customer/:id/collect', CASH, ({ params: [id], body, user }) => books.collectFromCustomer(db, id, body, user));
  post('/api/stock/count', CASH, ({ body, user }) => core.countStock(db, body, user));
  get('/api/expenses/totals', CASH, () => expenseTotals(db));

  // customer dues and the cash drawer count
  get('/api/dues', CASH, () => books.dues(db));
  post('/api/dues/:uid/collect', CASH, ({ params: [uid], body, user }) => books.collectDue(db, uid, body, user));
  post('/api/collections/:id/reverse', OWNER, ({ params: [id], body, user }) => { books.reverseCollection(db, id, body.reason, user); return { ok: true }; });
  get('/api/shift', CASH, () => books.shiftState(db));
  post('/api/shift/open', CASH, ({ body, user }) => books.openShift(db, body, user));
  post('/api/shift/close', CASH, ({ body, user }) => books.closeShift(db, body, user));
  get('/api/bills', CASH, ({ query }) => db.prepare(`SELECT b.uid, b.fy, b.number, b.total, b.type, b.user, b.created_at, b.payments, b.customer, t.name table_name, c.reason cancel_reason, o.created_at opened_at FROM bills b
    LEFT JOIN orders o ON o.id=b.order_id LEFT JOIN tables t ON t.id=o.table_id LEFT JOIN bill_cancels c ON c.bill_uid=b.uid WHERE substr(b.created_at,1,10)=? ORDER BY b.id DESC`).all(query.get('date') || core.today()));
  post('/api/bills/:uid/cancel', OWNER, ({ params: [uid], body, user }) => core.cancelBill(db, uid, body.reason, user));

  // customers, stock, money
  get('/api/customer', FLOOR, ({ query }) => {
    const c = db.prepare('SELECT * FROM customers WHERE phone=?').get(core.phoneOf(query.get('phone')));
    if (!c) return { found: false };
    return { found: true, ...c, points: core.balance(db, c.id, 'points'), wallet: core.balance(db, c.id, 'wallet'),
      history: db.prepare('SELECT uid,fy,number,total,created_at FROM bills WHERE customer_id=? ORDER BY id DESC LIMIT 10').all(c.id) };
  });
  get('/api/customers', CASH, () => db.prepare(`SELECT c.*, (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE customer_id=c.id AND kind='points') points,
    (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE customer_id=c.id AND kind='wallet') wallet,
    (SELECT COALESCE(SUM(amount),0) FROM dues WHERE customer_id=c.id) owes,
    (SELECT COUNT(*) FROM bills b WHERE b.customer_id=c.id AND b.uid NOT IN (SELECT bill_uid FROM bill_cancels)) visits,
    (SELECT MAX(created_at) FROM bills b WHERE b.customer_id=c.id AND b.uid NOT IN (SELECT bill_uid FROM bill_cancels)) last_visit
    FROM customers c WHERE active=1 ORDER BY c.id DESC LIMIT 2000`).all());
  post('/api/wallet', CASH, ({ body, user }) => ({ wallet: core.topUp(db, body.customer_id, body.amount, user, body.mode, body.request) }));
  get('/api/stock', CASH, () => core.stock(db));
  post('/api/stock/move', CASH, ({ body, user }) => { core.moveStock(db, body, user); return { ok: true }; });
  // the newest hundred, and anything still open however old
  get('/api/purchases', CASH, () => db.prepare(`SELECT p.*, v.name vendor, v.phone vendor_phone FROM purchases p JOIN vendors v ON v.id=p.vendor_id
    WHERE p.status='ordered' OR (p.status='received' AND (p.amount=0 OR p.amount>p.paid)) OR p.id IN (SELECT id FROM purchases ORDER BY id DESC LIMIT 100)
    ORDER BY p.id DESC`).all().map(p => ({ ...p, lines: JSON.parse(p.lines) })));
  post('/api/purchases', CASH, ({ body, user }) => core.createPurchase(db, body, user));
  post('/api/purchases/:id/receive', CASH, ({ params: [id], body, user }) => core.receivePurchase(db, id, body, user));
  post('/api/purchases/:id/pay', CASH, ({ params: [id], body, user }) => { core.payPurchase(db, id, body.amount, user, body.mode, body.request); return { ok: true }; });
  post('/api/purchases/:id/bill', CASH, ({ params: [id], body, user }) => { core.billPurchase(db, id, body, user); return { ok: true }; });
  post('/api/purchases/:id/cancel', CASH, ({ params: [id] }) => { core.cancelPurchase(db, id); return { ok: true }; });
  get('/api/expenses', CASH, () => db.prepare('SELECT * FROM expenses ORDER BY id DESC LIMIT 200').all());
  post('/api/expenses', CASH, ({ body, user }) => {
    if (!text(body.note)) bad('Say what it was for');
    core.tx(db, () => core.once(db, body.request, () => {
      db.prepare('INSERT INTO expenses (note,amount,user,created_at) VALUES (?,?,?,?)').run(text(body.note), int(body.amount, 'Amount', 1), user.name, now());
      return 0;
    }));
    return { ok: true };
  });
  get('/api/reservations', FLOOR, () => db.prepare('SELECT * FROM reservations WHERE substr(at,1,10)>=? ORDER BY at').all(core.today()));
  post('/api/reservations/:id', FLOOR, ({ params: [id], body }) => {
    if (!['requested', 'confirmed', 'seated', 'cancelled'].includes(body.status)) bad('Unknown status');
    db.prepare('UPDATE reservations SET status=?, table_id=? WHERE id=?').run(body.status, body.table_id ? int(body.table_id, 'Table') : null, int(id, 'Reservation'));
    return { ok: true };
  });
  get('/api/feedback', CASH, () => db.prepare('SELECT f.*, b.fy, b.number FROM feedback f LEFT JOIN bills b ON b.uid=f.bill_uid ORDER BY f.id DESC LIMIT 200').all());

  // reports, audit, settings, ask
  get('/api/report/:name', ['owner', 'cashier'], ({ params: [name], query }) => {
    const [from, to] = [query.get('from') || core.today(), query.get('to') || core.today()];
    if (name === 'tally') return { download: `tally-${from}-${to}.xml`, type: 'application/xml', body: tallyXml(db, from, to) };
    const data = report(db, name, from, to);
    return query.get('format') === 'csv' ? { download: `${name}-${from}-${to}.csv`, type: 'text/csv; charset=utf-8', body: csv(data) } : data;
  });
  get('/api/audit', OWNER, () => db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 300').all());
  get('/api/settings', OWNER, () => Object.fromEntries(SETTINGS.map(k => [k, setting(db, k)])));
  post('/api/settings', OWNER, ({ body, user }) => tx(db, () => {
    const set = db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)');
    const changed = SETTINGS.filter(k => k in body);
    for (const k of changed) {
      const v = text(body[k], 600);
      if (k.endsWith('_url') && v && !/^https?:\/\//.test(v)) bad('Links must start with http:// or https://');
      if (k === 'point_value' && !(Number.isInteger(Number(v)) && Number(v) > 0)) bad('Point value must be a positive whole number of paise');
      if (k === 'loyalty_percent' && !(Number(v) >= 0 && Number(v) <= 100)) bad('Loyalty percent must be 0 to 100');
      if (k.endsWith('_key') && v && v.length < 16) bad('Keys must be at least 16 characters');
      set.run(k, v);
    }
    audit(db, user.name, 'settings', { changed });
    return { ok: true };
  }));
  get('/api/status', OWNER, () => ({
    backup: JSON.parse(setting(db, 'backup_status', 'null')),
    sync: JSON.parse(setting(db, 'sync_status', 'null')),
    unsent: setting(db, 'hq_url') ? db.prepare("SELECT COUNT(*) n FROM bills WHERE 'b:'||uid NOT IN (SELECT what FROM synced)").get().n : null,
  }));
  post('/api/ask', OWNER, ({ body }) => ask(db, file, text(body.question, 500)));
  post('/api/sync', OWNER, () => pushToHq(db).catch(e => bad(e.message, 502)));

  // customers' phones, the kiosk and wall screens: no sign-in, so rate limited and never trusted
  get('/api/public/info', null, ({ req }) => { limit(`info:${clientIp(req)}`, 60); return { ...publicSettings(db), menu: core.menu(db) }; });
  get('/api/public/tokens', null, () => db.prepare(`SELECT o.token, MIN(CASE WHEN l.kitchen IN ('ready','served') THEN 1 ELSE 0 END) ready,
    MIN(CASE WHEN l.kitchen='served' THEN 1 ELSE 0 END) served FROM orders o JOIN order_lines l ON l.order_id=o.id AND l.cancelled=0 AND l.kot IS NOT NULL
    WHERE o.token IS NOT NULL AND o.status<>'void' AND o.created_at>=? GROUP BY o.id`).all(core.since(18)).filter(t => !t.served));
  post('/api/public/order', null, ({ body, req }) => { limit(`order:${clientIp(req)}`, 6); return placePending(db, body, body.table_id ? 'qr' : 'kiosk'); });
  post('/api/public/call', null, ({ body, req }) => {
    limit(`call:${clientIp(req)}`, 6);
    const t = tableFor(db, body);
    const reason = ['Waiter', 'Water', 'Bill'].includes(body.reason) ? body.reason : 'Waiter';
    if (!db.prepare('SELECT 1 FROM calls WHERE table_id=? AND reason=? AND done=0').get(t.id, reason))
      db.prepare('INSERT INTO calls (table_id,reason,created_at) VALUES (?,?,?)').run(t.id, reason, now());
    return { ok: true };
  });
  post('/api/public/reserve', null, ({ body, req }) => {
    limit(`reserve:${clientIp(req)}`, 4);
    const at = text(body.at, 16);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at) || Number.isNaN(Date.parse(at)) || at < now().slice(0, 16)) bad('Pick a time in the future');
    const phone = core.phoneOf(body.phone);
    if (!text(body.name) || !/^\+?\d{8,15}$/.test(phone)) bad('Name and phone number are required');
    db.prepare('INSERT INTO reservations (name,phone,party,at,created_at,note) VALUES (?,?,?,?,?,?)').run(text(body.name, 80), phone, int(body.party, 'Guests', 1, 100), at, now(), text(body.note, 300));
    return { ok: true };
  });
  // the uid is random and only printed on that customer's bill, so it works as the link's password
  get('/api/public/bill/:uid', null, ({ params: [uid] }) => {
    const b = core.getBill(db, uid);
    const { customer, user, customer_id, order_id, source, id, table_id, address, cancel_reason, cancelled_by, ...shown } = b;
    return { ...shown, restaurant: publicSettings(db), rated: !!db.prepare('SELECT 1 FROM feedback WHERE bill_uid=?').get(uid) };
  });
  post('/api/public/feedback', null, ({ body, req }) => {
    limit(`feedback:${clientIp(req)}`, 6);
    core.getBill(db, body.uid);
    db.prepare('INSERT OR IGNORE INTO feedback (bill_uid,rating,comment,created_at) VALUES (?,?,?,?)').run(String(body.uid), int(body.rating, 'Rating', 1, 5), text(body.comment, 500), now());
    return { ok: true };
  });
  get('/api/qr', null, ({ query, req }) => {
    limit(`qr:${clientIp(req)}`, 120);
    const value = query.get('text') || '';
    if (!value || value.length > 400) bad('Nothing to encode');
    return { raw: qrSvg(value), type: 'image/svg+xml' };
  });

  // for other software (the owner's own website, accounting): needs the API key from settings
  // two keys: the one on a website that sends orders must not be able to read sales or customers
  const keyed = (req, name = 'api_key') => { limit(`api:${clientIp(req)}`, 120); if (!sameKey(req.headers['x-api-key'], setting(db, name))) bad('Bad API key', 401); };
  get('/api/v1/menu', null, ({ req }) => { keyed(req); return core.menu(db); });
  post('/api/v1/orders', null, ({ req, body }) => { keyed(req); const id = core.createOrder(db, { ...body, type: body.type === 'delivery' ? 'delivery' : 'takeaway' }, { source: 'api', status: 'pending' }); return { id }; });
  get('/api/v1/report/:name', null, ({ req, params: [name], query }) => { keyed(req, 'report_key'); return report(db, name, query.get('from') || core.today(), query.get('to') || core.today()); });

  // head office: receives bills from other outlets
  post('/api/hq/push', null, ({ req, body }) => {
    limit(`hq:${clientIp(req)}`, 120);
    if (!sameKey(req.headers['x-hq-key'], setting(db, 'hq_receive_key'))) bad('Bad head office key', 401);
    return tx(db, () => {
      const put = db.prepare('INSERT OR IGNORE INTO hq_bills (uid,outlet,total,created_at,data) VALUES (?,?,?,?,?)');
      for (const b of body.bills || []) put.run(String(b.uid), text(body.outlet, 40), int(b.total, 'total'), text(b.created_at, 19), JSON.stringify(b));
      for (const uid of body.cancels || []) db.prepare('UPDATE hq_bills SET cancelled=1 WHERE uid=?').run(String(uid));
      return { ok: true };
    });
  });
  return r;
}

async function readBody(req, max) {
  if (!String(req.headers['content-type']).startsWith('application/json')) bad('Send JSON', 415); // also blocks cross-site form posts
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > max) bad('Request is too large', 413); chunks.push(c); }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (body && typeof body === 'object') return body;
  } catch { /* handled below */ }
  return bad('Request is not valid JSON');
}

export function createApp(file, { serviceAccounts = true } = {}) {
  const db = openDb(file);
  if (serviceAccounts) {
    try { configureServiceAccounts(db, serviceAccounts === true ? undefined : serviceAccounts); }
    catch (error) { db.close(); throw error; }
  }
  const table = routes(db, file);
  const server = http.createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");
    // fonts never change under one name; everything else must not be kept on a shared screen
    const send = (status, type, body) => { res.writeHead(status, { 'content-type': type, 'cache-control': type.startsWith('font/') ? 'public, max-age=31536000' : 'no-store' }); res.end(body); };
    const json = (status, data) => send(status, 'application/json', JSON.stringify(data));
    try {
      const url = new URL(req.url, 'http://local');
      if (!url.pathname.startsWith('/api/')) {
        const name = PAGES[url.pathname] || (url.pathname.startsWith('/bill/') ? 'bill.html' : url.pathname.slice(1));
        const path = resolve(PUBLIC, name);
        if (req.method !== 'GET' || !path.startsWith(PUBLIC + sep)) return send(404, 'text/plain', 'Not found');
        const body = await readFile(path).catch(() => null);
        return body ? send(200, TYPES[extname(path)] || 'application/octet-stream', body) : send(404, 'text/plain', 'Not found');
      }
      let params;
      const route = table.find(r => r.method === req.method && (params = r.re.exec(url.pathname)));
      if (!route) return json(404, { error: 'Not found' });
      const sid = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
      let user = null;
      if (route.roles) {
        user = sid && db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1').get(sid, Date.now());
        if (!user) return json(401, { error: 'Sign in first' });
        if (!route.roles.includes(user.role)) return json(403, { error: 'Your role cannot do this' });
      }
      const body = req.method === 'POST' ? await readBody(req, url.pathname === '/api/hq/push' ? 2e6 : url.pathname === '/api/menu/import' ? 1e6 : 1e5) : {};
      const out = await route.fn({ req, res, body, user, sid, query: url.searchParams, params: params.slice(1) });
      if (out?.download) { res.setHeader('content-disposition', `attachment; filename="${out.download}"`); return send(200, out.type, out.body); }
      if (out?.raw) return send(200, out.type, out.raw);
      return json(200, out);
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message });
      if (e.code === 'ERR_SQLITE_ERROR' && /constraint/i.test(e.message)) return json(400, { error: 'That conflicts with an existing record' });
      console.error(e);
      return json(500, { error: 'Something went wrong on the server' });
    }
  });
  return { server, db };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = resolve(process.argv[2] || process.env.TIFFIN_DB || join(HERE, 'data', 'tiffin.db'));
  const port = Number(process.env.PORT || 4790);
  const { server, db } = createApp(file);
  const daily = () => {
    let error = '';
    try { backup(db, join(dirname(file), 'backups')); } catch (e) { error = e.message; console.error('Backup failed:', error); }
    db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)').run('backup_status', JSON.stringify({ at: now(), error }));
  };
  daily();
  setInterval(daily, 3600e3).unref();
  setInterval(() => pushToHq(db).catch(e => console.error('Sync:', e.message)), 60e3).unref();
  server.listen(port, '0.0.0.0', () => console.log(`Tiffin POS on http://localhost:${port}`));
}
