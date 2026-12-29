// Loads Kaffa House's details, menu and 8 tables into a new database. Adds no user accounts:
// the first visit to the app still asks the owner to create one.
//   node kaffa/setup.js            (the real database, data/tiffin.db)
// Prices are loaded with 0% GST, as the café's prototype charges menu prices only. Confirm that before billing.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { openDb } from '../db.js';
import { tx } from '../core.js';

const HERE = dirname(fileURLToPath(import.meta.url));

export function installKaffa(db) {
  if (db.prepare('SELECT 1 FROM items').get() || db.prepare('SELECT 1 FROM tables').get()) throw new Error('This database already has a menu or tables, nothing was changed.');
  const menu = JSON.parse(readFileSync(join(HERE, 'menu.json'), 'utf8'));
  return tx(db, () => {
    const put = (table, row) => Number(db.prepare(`INSERT OR REPLACE INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).run(...Object.values(row)).lastInsertRowid);
    for (const [key, value] of Object.entries({
      name: 'Kaffa House', address: '245 Patliputra Colony, Patna, Bihar 800013', phone: '+91 92055 12510',
      bill_footer: 'Thank you for visiting Kaffa House', about: 'Mon–Fri 8am–10pm · Sat–Sun 9am–11pm',
    })) put('settings', { key, value });
    const categories = new Map();
    for (const [category, name, price, veg] of menu) {
      if (!categories.has(category)) categories.set(category, put('categories', { name: category, sort: categories.size }));
      put('items', { category_id: categories.get(category), name, price: price * 100, tax_rate: 0, veg });
    }
    for (let i = 1; i <= 8; i++) put('tables', { name: `T${i}`, seats: 4, key: randomBytes(12).toString('hex') });
    return { items: menu.length, categories: categories.size };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const db = openDb(process.env.TIFFIN_DB || join(HERE, '..', 'data', 'tiffin.db'));
  const done = installKaffa(db);
  console.log(`Kaffa House added: ${done.items} items in ${done.categories} categories, 8 tables. Start with: npm start`);
  db.close();
}
