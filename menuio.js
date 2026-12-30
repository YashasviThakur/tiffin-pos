// The menu as a spreadsheet. An import is planned first, and applied only if the menu has not moved since that plan.
import { createHash } from 'node:crypto';
import { bad, tx, audit, text } from './core.js';
import { toCsv, fromCsv, serial } from './public/csv.js';

const HEAD = ['id', 'serial', 'section', 'name', 'description', 'price', 'tax_rate', 'veg', 'on_menu'];
const rupees = paise => (paise / 100).toFixed(2);
const items = db => db.prepare('SELECT i.*, c.name section, c.sort FROM items i JOIN categories c ON c.id=i.category_id ORDER BY c.sort, c.name, i.name').all();

export const exportMenu = db => '\uFEFF' + toCsv([HEAD, ...items(db).map(i =>
  [i.id, serial(i.id), i.section, i.name, i.description, rupees(i.price), i.tax_rate, i.veg ? 'yes' : 'no', i.active ? 'yes' : 'no'])]);

const flag = v => (/^(yes|y|true|1)$/i.test(v) ? 1 : /^(no|n|false|0)$/i.test(v) ? 0 : null);

/** Reads only. A blank cell leaves that value as it is, and a dish missing from the file is left alone. */
export function planImport(db, file) {
  const [head, ...rows] = fromCsv(file);
  const col = Object.fromEntries((head || []).map((h, i) => [h.trim().toLowerCase(), i]));
  if (col.name === undefined || col.price === undefined) bad('The first line must name the columns, including name and price');
  if (!rows.length) bad('The file has no dishes');
  if (rows.length > 5000) bad('That file is too long');

  const have = items(db);
  const byId = new Map(have.map(i => [String(i.id), i]));
  const sections = new Map(db.prepare('SELECT id, name FROM categories').all().map(c => [c.name.trim().toLowerCase(), c.name]));
  const seen = new Set(), adding = new Set();
  const changes = [], errors = [], newSections = new Map();
  rows.forEach((row, n) => {
    const line = n + 2;
    const cell = key => String(row[col[key]] ?? '').trim();
    const wrong = message => errors.push({ line, message });
    const id = cell('id');
    const old = id ? byId.get(id) : null;
    if (id && !old) return wrong(`No dish has id ${id}. Leave the id empty to add a new one.`);
    if (id && seen.has(id)) return wrong(`Id ${id} is in the file twice`);
    seen.add(id);
    const name = text(cell('name'), 300), section = text(cell('section'), 300), description = text(cell('description'), 300);
    const price = cell('price'), tax = cell('tax_rate');
    if (price && !/^\d{1,7}(\.\d{1,2})?$/.test(price)) return wrong(`Price “${price}” is not a plain amount such as 120 or 120.50`);
    if (tax && !(/^\d{1,3}(\.\d+)?$/.test(tax) && Number(tax) <= 100)) return wrong(`Tax rate “${tax}” is not a number from 0 to 100`);
    for (const key of ['veg', 'on_menu']) if (cell(key) && flag(cell(key)) === null) return wrong(`${key} must be yes or no`);
    if (!old && (!name || !price || !section)) return wrong('A new dish needs a section, a name and a price');
    const known = section && sections.get(section.toLowerCase());
    if (!old && have.some(i => i.name.toLowerCase() === name.toLowerCase() && i.section === known)) return wrong(`${name} is already in ${known}. Give its id to change it.`);
    if (!old) {
      const dish = `${name}\n${section}`.toLowerCase();
      if (adding.has(dish)) return wrong(`${name} is in the file twice`);
      adding.add(dish);
    }

    const next = {
      section: section ? known || newSections.get(section.toLowerCase()) || section : old.section,
      name: name || old.name,
      description: description || old?.description || '',
      price: price ? Math.round(Number(price) * 100) : old.price,
      tax_rate: tax ? Number(tax) : old?.tax_rate ?? 5,
      veg: cell('veg') ? flag(cell('veg')) : old?.veg ?? 1,
      active: cell('on_menu') ? flag(cell('on_menu')) : old?.active ?? 1,
    };
    if (section && !known) newSections.set(section.toLowerCase(), next.section);
    const fields = {};
    for (const [key, value] of Object.entries(next)) if (!old || old[key] !== value) fields[key] = [old ? old[key] : null, value];
    if (!Object.keys(fields).length) return;
    changes.push({ line, id: old?.id ?? null, name: next.name, isNew: !old, fields,
      renamedFrom: old && old.name !== next.name ? old.name : null,
      big: !!old && !!old.price && Math.abs(next.price - old.price) > old.price / 4 });
  });
  const version = createHash('sha256').update(JSON.stringify(changes)).digest('hex').slice(0, 16);
  return { changes, errors, newSections: [...newSections.values()], version };
}

export function importMenu(db, body, user) {
  const file = String(body.text ?? '');
  if (!body.apply) return planImport(db, file);
  return tx(db, () => {
    const plan = planImport(db, file);
    if (plan.errors.length) bad('Fix the lines with errors first');
    if (body.apply !== plan.version) bad('The menu or the file changed since the preview. Preview it again.', 409);
    const ticked = new Set((body.renames || []).map(Number));
    if (plan.changes.some(c => c.renamedFrom && !ticked.has(c.id))) bad('Tick each renamed dish to confirm it');
    const sectionId = name => {
      const found = db.prepare('SELECT id FROM categories WHERE lower(trim(name))=lower(?)').get(name);
      return found ? found.id : db.prepare('INSERT INTO categories (name,sort) VALUES (?, (SELECT COALESCE(MAX(sort),0)+1 FROM categories))').run(name).lastInsertRowid;
    };
    for (const c of plan.changes) {
      const row = Object.fromEntries(Object.entries(c.fields).map(([key, [, value]]) => [key, value]));
      if (row.section) { row.category_id = sectionId(row.section); delete row.section; }
      const cols = Object.keys(row);
      if (c.isNew) db.prepare(`INSERT INTO items (${cols.join()}) VALUES (${cols.map(() => '?').join()})`).run(...Object.values(row));
      else db.prepare(`UPDATE items SET ${cols.map(k => `${k}=?`).join()} WHERE id=?`).run(...Object.values(row), c.id);
    }
    audit(db, user.name, 'menu_import', { changes: plan.changes.map(({ id, name, fields }) => ({ id, name, fields })) });
    return { applied: plan.changes.length };
  });
}
