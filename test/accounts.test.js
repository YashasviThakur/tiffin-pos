import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../db.js';
import { configureServiceAccounts } from '../accounts.js';
import { hashPin, checkPin } from '../core.js';
import { createApp } from '../server.js';

test('two-account migration retains old operator IDs and is applied only once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tiffin-accounts-'));
  const file = join(dir, 'old.db');
  let db = new DatabaseSync(file);
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('owner','cashier','captain','kitchen')), pin_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)");
  const insert = db.prepare('INSERT INTO users (id,name,role,pin_hash) VALUES (?,?,?,?)');
  insert.run(3, 'Old owner', 'owner', hashPin('1111'));
  insert.run(7, 'Captain', 'captain', hashPin('3333'));
  db.close();
  db = openDb(file);
  try {
    db.prepare("INSERT INTO orders (type,status,user_id,created_at) VALUES ('takeaway','void',7,'2026-12-29T12:00:00')").run();
    db.prepare("INSERT INTO sessions VALUES ('old',7,9999999999999)").run();
    configureServiceAccounts(db, { owner: '1212', staff: '0000' });
    assert.deepEqual(db.prepare('SELECT name,role FROM users WHERE active=1 ORDER BY name').all().map(x => ({ ...x })), [{ name: 'Owner', role: 'owner' }, { name: 'Staff', role: 'staff' }]);
    assert.equal(db.prepare('SELECT id FROM users WHERE name=?').get('Owner').id, 3);
    assert.equal(db.prepare('SELECT active FROM users WHERE id=7').get().active, 0);
    assert.equal(db.prepare('SELECT user_id FROM orders').get().user_id, 7);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0);
    for (const [name, pin] of [['Owner', '1212'], ['Staff', '0000']]) assert.ok(checkPin(pin, db.prepare('SELECT pin_hash FROM users WHERE name=?').get(name).pin_hash));
    db.prepare("INSERT INTO sessions VALUES ('new',3,9999999999999)").run();
    const hash = db.prepare('SELECT pin_hash FROM users WHERE id=3').get().pin_hash;
    configureServiceAccounts(db);
    assert.equal(db.prepare('SELECT pin_hash FROM users WHERE id=3').get().pin_hash, hash);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 1);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('configured server exposes only Owner and Staff, validates PINs and protects owner tools', async () => {
  const app = createApp(':memory:', { serviceAccounts: { owner: '1212', staff: '0000' } });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const call = (path, body, cookie = '') => fetch(url + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    const boot = await (await call('/api/boot')).json();
    assert.equal(boot.setup, false);
    assert.deepEqual(boot.users.map(u => u.name), ['Owner', 'Staff']);
    const staff = boot.users.find(u => u.role === 'staff');
    assert.equal((await call('/api/login', { user_id: staff.id, pin: '0001' })).status, 401);
    const login = await call('/api/login', { user_id: staff.id, pin: '0000' });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    for (const path of ['/api/floor', '/api/kitchen', '/api/shift', '/api/dues']) assert.equal((await call(path, null, cookie)).status, 200, path);
    for (const path of ['/api/overview', '/api/advanced', '/api/report/summary', '/api/e/users', '/api/settings', '/api/audit']) assert.equal((await call(path, null, cookie)).status, 403, path);
    const owner = boot.users.find(u => u.role === 'owner');
    const ownerLogin = await call('/api/login', { user_id: owner.id, pin: '1212' });
    assert.equal(ownerLogin.status, 200);
    const ownerCookie = ownerLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await call('/api/overview', null, ownerCookie)).status, 200);
    assert.equal((await call('/api/e/users', { name: 'Third user', role: 'staff', pin: '4444' }, ownerCookie)).status, 400);
    assert.equal((await call(`/api/e/users/${staff.id}`, { active: false }, ownerCookie)).status, 400);
  } finally { app.server.closeAllConnections(); await new Promise(resolve => app.server.close(resolve)); app.db.close(); }
});
