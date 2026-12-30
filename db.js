// SQLite schema. Money is integer paise everywhere. Bills, cancellations, ledgers and the audit log are append-only.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readdirSync, rmSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { today, tx } from './core.js';

const APPEND_ONLY = ['bills', 'bill_cancels', 'audit', 'stock_moves', 'ledger', 'dues'];

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('owner','staff','cashier','captain','kitchen')), pin_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES categories(id), name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL CHECK (price >= 0), tax_rate REAL NOT NULL DEFAULT 5, veg INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, photo TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS variations (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id), name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 0), active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS addons (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id), name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 0), active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS tables (id INTEGER PRIMARY KEY, name TEXT NOT NULL, seats INTEGER NOT NULL DEFAULT 4, key TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', birthday TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, type TEXT NOT NULL CHECK (type IN ('dine','takeaway','delivery')), source TEXT NOT NULL DEFAULT 'pos', status TEXT NOT NULL CHECK (status IN ('pending','open','billed','void')), table_id INTEGER REFERENCES tables(id), customer_id INTEGER REFERENCES customers(id), token INTEGER, note TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', user_id INTEGER, created_at TEXT NOT NULL, guests INTEGER NOT NULL DEFAULT 0, rider TEXT NOT NULL DEFAULT '', delivery TEXT NOT NULL DEFAULT '', guest_name TEXT NOT NULL DEFAULT '', guest_phone TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS table_service (order_id INTEGER PRIMARY KEY REFERENCES orders(id), server TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS order_lines (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER REFERENCES items(id), name TEXT NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0), price INTEGER NOT NULL, tax_rate REAL NOT NULL, note TEXT NOT NULL DEFAULT '', kot INTEGER, kitchen TEXT NOT NULL DEFAULT 'new' CHECK (kitchen IN ('new','preparing','ready','served')), cancelled INTEGER NOT NULL DEFAULT 0, sent_at TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS order_lines_order ON order_lines(order_id);
    CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, order_id INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS bills (id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, fy TEXT NOT NULL, number INTEGER NOT NULL, order_id INTEGER NOT NULL, type TEXT NOT NULL, source TEXT NOT NULL, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, tax INTEGER NOT NULL, round_off INTEGER NOT NULL, total INTEGER NOT NULL, lines TEXT NOT NULL, payments TEXT NOT NULL, customer_id INTEGER, customer TEXT NOT NULL DEFAULT '', user TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (fy, number));
    CREATE TABLE IF NOT EXISTS bill_cancels (bill_uid TEXT PRIMARY KEY REFERENCES bills(uid), reason TEXT NOT NULL, user TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, user TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ingredients (id INTEGER PRIMARY KEY, name TEXT NOT NULL, unit TEXT NOT NULL, low_at REAL NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS recipes (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id), ingredient_id INTEGER NOT NULL REFERENCES ingredients(id), qty REAL NOT NULL CHECK (qty > 0), active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS vendors (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS stock_moves (id INTEGER PRIMARY KEY, ingredient_id INTEGER NOT NULL REFERENCES ingredients(id), qty REAL NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', vendor_id INTEGER, cost INTEGER NOT NULL DEFAULT 0, user TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), kind TEXT NOT NULL CHECK (kind IN ('points','wallet')), amount INTEGER NOT NULL, ref TEXT NOT NULL DEFAULT '', user TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, note TEXT NOT NULL, amount INTEGER NOT NULL, user TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reservations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, party INTEGER NOT NULL, at TEXT NOT NULL, table_id INTEGER, status TEXT NOT NULL DEFAULT 'requested', created_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY, vendor_id INTEGER NOT NULL REFERENCES vendors(id), lines TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','received','cancelled')), bill_no TEXT NOT NULL DEFAULT '', amount INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL DEFAULT 0, user TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY, bill_uid TEXT UNIQUE, rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY, table_id INTEGER NOT NULL, reason TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS dues (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), bill_uid TEXT NOT NULL REFERENCES bills(uid), amount INTEGER NOT NULL, mode TEXT NOT NULL DEFAULT '', reverses INTEGER UNIQUE, request TEXT UNIQUE, user TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS shifts (id INTEGER PRIMARY KEY, opened_at TEXT NOT NULL, opened_by TEXT NOT NULL, opening INTEGER NOT NULL, baseline INTEGER NOT NULL, closed_at TEXT, closed_by TEXT, counted INTEGER, expected INTEGER, note TEXT NOT NULL DEFAULT '');
    CREATE TRIGGER IF NOT EXISTS shifts_closed_no_update BEFORE UPDATE ON shifts WHEN OLD.closed_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'a closed shift cannot change'); END;
    CREATE TRIGGER IF NOT EXISTS shifts_no_delete BEFORE DELETE ON shifts BEGIN SELECT RAISE(ABORT, 'shifts are kept'); END;
    CREATE TABLE IF NOT EXISTS synced (what TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS hq_bills (uid TEXT PRIMARY KEY, outlet TEXT NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
  `);
  // SQLite cannot alter a CHECK constraint. Copy every operator with the same ID;
  // historical orders and sessions continue referring to the same records.
  if (!db.prepare("SELECT sql FROM sqlite_master WHERE name='users'").get().sql.includes("'staff'")) {
    tx(db, () => db.exec(`
      CREATE TABLE users_next (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('owner','staff','cashier','captain','kitchen')), pin_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
      INSERT INTO users_next SELECT * FROM users;
      DROP TABLE users;
      ALTER TABLE users_next RENAME TO users;`));
  }
  for (const t of APPEND_ONLY) for (const op of ['UPDATE', 'DELETE'])
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${t}_no_${op.toLowerCase()} BEFORE ${op} ON ${t} BEGIN SELECT RAISE(ABORT, '${t} is append-only'); END;`);
  return db;
}

/** One dated copy per day, newest 14 kept. */
export function backup(db, dir) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${today()}.db`);
  if (!existsSync(file)) {
    const half = `${file}.tmp`; // a disk that fills up must not leave something that looks like today's backup
    rmSync(half, { force: true });
    db.prepare('VACUUM INTO ?').run(half);
    renameSync(half, file);
  }
  for (const old of readdirSync(dir).filter(f => f.endsWith('.db')).sort().slice(0, -14)) rmSync(join(dir, old));
}
