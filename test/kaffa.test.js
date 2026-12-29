import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../db.js';
import { installKaffa } from '../kaffa/setup.js';

test('Kaffa setup loads the menu at menu prices, adds no accounts and runs only once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kaffa-'));
  const db = openDb(join(dir, 'k.db'));
  try {
    installKaffa(db);
    const one = sql => db.prepare(sql).get();
    assert.equal(one('SELECT COUNT(*) n FROM items').n, 403);
    assert.equal(one("SELECT price FROM items WHERE name='Espresso'").price, 19900);
    assert.equal(one('SELECT MAX(tax_rate) t FROM items').t, 0);
    assert.equal(one("SELECT veg FROM items WHERE name='Truffle Sandwich · Non-veg'").veg, 0);
    assert.equal(one("SELECT veg FROM items WHERE name='Spanish Omelette'").veg, 0);
    assert.equal(one('SELECT COUNT(*) n FROM tables').n, 8);
    assert.equal(one('SELECT COUNT(*) n FROM users').n, 0);
    assert.throws(() => installKaffa(db), /already has/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
