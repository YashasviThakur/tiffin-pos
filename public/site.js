// The restaurant's own page: menu, contact and table booking.
import { h, api, rs, run, toast } from './common.js';

const info = await api('/api/public/info');
document.title = info.name;
const field = (name, label, type = 'text', extra = {}) => h('label', {}, label, h('input', { name, type, required: true, ...extra }));
document.body.replaceChildren(h('main', { class: 'narrow' },
  h('h1', {}, info.name), h('p', {}, info.about), h('p', { class: 'muted' }, info.address, ' ', info.phone && h('a', { href: `tel:${info.phone}` }, info.phone)),
  h('p', {}, h('a', { href: '/order' }, 'Order a takeaway')),
  h('form', { class: 'card', onsubmit: run(async e => {
    e.preventDefault();
    await api('/api/public/reserve', Object.fromEntries(new FormData(e.target)));
    e.target.reset();
    toast('Request sent. We will confirm it.');
  }) }, h('h2', {}, 'Book a table'), field('name', 'Name'), field('phone', 'Phone', 'tel'), field('party', 'Guests', 'number', { min: 1, max: 100 }), field('at', 'Date and time', 'datetime-local'),
    field('note', 'Pre-order or request (optional)', 'text', { required: false, maxlength: 300 }), h('button', { class: 'primary' }, 'Request booking')),
  info.menu.categories.map(c => h('section', { class: 'card' }, h('h2', {}, c.name), info.menu.items.filter(i => i.category_id === c.id).map(i => h('div', { class: 'row' },
    h('div', { class: 'grow' }, i.name, i.description && h('div', { class: 'muted' }, i.description)), h('b', {}, i.variations.length ? `from ${rs(Math.min(...i.variations.map(v => v.price)))}` : rs(i.price))))))));
