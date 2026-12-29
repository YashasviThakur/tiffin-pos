// Demo data for trying the app. Refuses to run on a database that already has users.
// Demo PINs (never use these in a real restaurant): owner 1111, cashier 2222, captain 3333, kitchen 4444.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openDb } from './db.js';
import { hashPin, tx } from './core.js';

// its own folder, so demo accounts and demo backups never mix with the real ones
const db = openDb(process.env.TIFFIN_DB || join(dirname(fileURLToPath(import.meta.url)), 'data', 'demo', 'demo.db'));
if (db.prepare('SELECT 1 FROM users').get()) console.log('This database is already in use, demo data not added.');
else tx(db, () => {
  const put = (table, row) => Number(db.prepare(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).run(...Object.values(row)).lastInsertRowid);
  for (const [name, role, pin] of [['Owner', 'owner', 1111], ['Cashier', 'cashier', 2222], ['Captain', 'captain', 3333], ['Kitchen', 'kitchen', 4444]])
    put('users', { name, role, pin_hash: hashPin(pin) });
  for (const [key, value] of Object.entries({ name: 'Demo Tiffin House', address: '12 Market Road', phone: '9000000000', bill_footer: 'Thank you, come again', loyalty_percent: '5', point_value: '100', about: 'South Indian breakfast and meals.' }))
    put('settings', { key, value });
  const flour = put('ingredients', { name: 'Dosa batter', unit: 'kg', low_at: 3, cost: 8000 });
  const milk = put('ingredients', { name: 'Milk', unit: 'l', low_at: 5, cost: 6000 });
  for (const [ingredient_id, qty] of [[flour, 12], [milk, 4]])
    put('stock_moves', { ingredient_id, qty, reason: 'purchase', user: 'Owner', created_at: new Date().toISOString().slice(0, 19) });
  const menu = { Tiffin: [['Masala Dosa', 9000, flour, 0.2], ['Plain Dosa', 7000, flour, 0.18], ['Idli (2 pc)', 5000], ['Medu Vada', 6000]], Meals: [['South Indian Thali', 18000], ['Curd Rice', 9000]], Drinks: [['Filter Coffee', 4000, milk, 0.12], ['Buttermilk', 3000, milk, 0.1]] };
  let sort = 0;
  for (const [category, items] of Object.entries(menu)) {
    const category_id = put('categories', { name: category, sort: sort++ });
    for (const [name, price, ingredient_id, qty] of items) {
      const item_id = put('items', { category_id, name, price });
      if (ingredient_id) put('recipes', { item_id, ingredient_id, qty });
      if (name === 'Masala Dosa') put('addons', { item_id, name: 'Extra butter', price: 2000 });
      if (name === 'Filter Coffee') for (const [n, p] of [['Small', 3000], ['Large', 5000]]) put('variations', { item_id, name: n, price: p });
    }
  }
  for (let i = 1; i <= 8; i++) put('tables', { name: `T${i}`, seats: i > 6 ? 6 : 4, key: `demo-table-key-${i}-change` });
  console.log('Demo data added. PINs are listed at the top of seed.js.');
});
db.close();
