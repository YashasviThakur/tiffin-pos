// Wall screens: order tokens (/tokens) and the menu board (/board).
import { h, api, rs, freshness } from './common.js';

let turn = 0, info;
async function tokens() {
  const list = await api('/api/public/tokens');
  const column = (title, ready) => h('section', {}, h('h1', {}, title), h('div', { class: ready ? 'ready' : '' }, list.filter(t => !!t.ready === ready).map(t => h('span', {}, t.token))));
  document.body.replaceChildren(h('div', { class: 'tokens' }, column('Preparing', false), column('Ready', true)));
}
async function board() {
  if (turn % 8 === 0) info = await api('/api/public/info'); // about once a minute: photos make this answer large
  const { menu, name } = info;
  const categories = menu.categories.filter(c => menu.items.some(i => i.category_id === c.id));
  if (!categories.length) return document.body.replaceChildren(h('h1', {}, name));
  const c = categories[turn++ % categories.length];
  document.body.replaceChildren(h('div', { class: 'board' }, h('p', {}, name), h('h1', {}, c.name),
    menu.items.filter(i => i.category_id === c.id).map(i => h('p', {}, h('span', {}, i.name), h('b', {}, i.variations.length ? i.variations.map(v => `${v.name} ${rs(v.price)}`).join(' · ') : rs(i.price))))));
}
const [show, ms] = location.pathname === '/board' ? [board, 8000] : [tokens, 3000];
show();
setInterval(() => show().then(() => freshness(true), () => freshness(false)), ms);
