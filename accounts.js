import { hashPin, tx, audit, setting } from './core.js';

/** Switch sign-in to two shared service accounts without losing old operators or their records. */
export function configureServiceAccounts(db, { owner = process.env.TIFFIN_OWNER_PIN, staff = process.env.TIFFIN_STAFF_PIN } = {}) {
  if (setting(db, 'service_accounts') === 'two-v1') return;
  if (![owner, staff].every(pin => typeof pin === 'string' && /^\d{4}$/.test(pin)) || owner === staff) {
    throw new Error('Set separate four-digit TIFFIN_OWNER_PIN and TIFFIN_STAFF_PIN values for initial setup.');
  }
  tx(db, () => {
    const used = new Set();
    for (const [name, role, pin] of [['Owner', 'owner', owner], ['Staff', 'staff', staff]]) {
      const current = db.prepare('SELECT id FROM users WHERE name=?').get(name)
        || db.prepare('SELECT id FROM users WHERE role=? ORDER BY active DESC,id LIMIT 1').get(role);
      let id;
      if (current) {
        id = current.id;
        db.prepare('UPDATE users SET name=?,role=?,pin_hash=?,active=1 WHERE id=?').run(name, role, hashPin(pin), id);
      } else id = Number(db.prepare('INSERT INTO users (name,role,pin_hash) VALUES (?,?,?)').run(name, role, hashPin(pin)).lastInsertRowid);
      used.add(id);
    }
    db.prepare('UPDATE users SET active=0 WHERE id NOT IN (?,?)').run(...used);
    db.prepare('DELETE FROM sessions').run();
    db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('service_accounts','two-v1')").run();
    audit(db, 'System', 'service_accounts', { active: ['Owner', 'Staff'], previousAccounts: 'retained inactive' });
  });
}
