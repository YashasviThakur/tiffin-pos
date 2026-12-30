// Standalone practice data from the Staff 09 floor. Never seed the restaurant database.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../db.js';
import { installKaffa } from './setup.js';
import { configureServiceAccounts } from '../accounts.js';
import { createOrder, sendKot, now, createBill, preview } from '../core.js';

const db = openDb(join(dirname(fileURLToPath(import.meta.url)), '../data/kaffa-preview/service.db'));
function seedPractice() {
  if (db.prepare('SELECT 1 FROM items').get()) { console.log('Keeping the existing practice menu and orders.'); return; }
  installKaffa(db);
  configureServiceAccounts(db, { owner: '1212', staff: '0000' });
  const staff = db.prepare("SELECT id,name,role FROM users WHERE role='staff'").get();
  const ago = minutes => now(new Date(Date.now() - minutes * 60000));
  for (const [mode, itemIds] of [['upi', [1, 13]], ['cash', [2, 3, 14]], ['card', [5, 13]]]) {
    const lines = itemIds.map(item_id => ({ item_id, qty: 1 }));
    const id = createOrder(db, { type:'takeaway', lines }, { status:'open', source:'pos', userId:staff.id });
    createBill(db, id, { payments: [{ mode, amount:preview(db, id).total }] }, staff);
    db.prepare("UPDATE order_lines SET kitchen='served',sent_at=? WHERE order_id=?").run(ago(35), id);
  }
  // Menu array positions in CN-360B are zero based.
  for (const [table, age, ids, stage, name] of [
    [2, 17, [0, 12], 'ready', 'Aditi'], [3, 8, [13, 177], 'preparing', 'Kabir'],
    [5, 31, [22, 21], 'served', 'Ira'], [7, 3, [2], 'new', 'Naman'],
    [0, 6, [4, 5], 'preparing', 'Riya'],
  ]) {
    const lines = ids.map((i, n) => ({ item_id: i + 1, qty: table === 2 && !n ? 2 : 1,
      note: i === 0 ? 'One without sugar' : i === 13 ? 'No sugar' : '' }));
    const id = createOrder(db, { type: table ? 'dine' : 'takeaway', table_id: table, name, lines,
      note: table === 3 ? 'Less spicy, No onion' : '' }, { status: 'open', source: 'pos', userId: staff.id });
    db.prepare('UPDATE orders SET created_at=?, guest_name=? WHERE id=?').run(ago(age), name, id);
    if (stage !== 'new') {
      sendKot(db, id);
      db.prepare('UPDATE order_lines SET kitchen=?,sent_at=? WHERE order_id=?').run(stage, ago(age-1), id);
    }
  }
  console.log('Kaffa House practice menu, eight tables and five open orders are ready.');
}
try { seedPractice(); } finally { db.close(); }
