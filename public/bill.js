// E-bill and feedback, opened from the QR code on a printed receipt.
import { h, api, run, receipt } from './common.js';

const uid = location.pathname.split('/').pop();
const show = (...nodes) => document.body.replaceChildren(h('main', { class: 'narrow' }, nodes));

await run(async () => {
  const bill = await api(`/api/public/bill/${uid}`);
  const review = bill.restaurant.google_review_url;
  const thanks = rating => h('div', { class: 'card' }, h('p', {}, 'Thank you for telling us.'),
    rating >= 4 && review && h('p', {}, h('a', { href: review, target: '_blank', rel: 'noopener' }, 'Would you leave us a Google review?')));
  const form = h('form', { class: 'card', onsubmit: run(async e => {
    e.preventDefault();
    const rating = Number(e.target.rating.value);
    await api('/api/public/feedback', { uid, rating, comment: e.target.comment.value });
    form.replaceWith(thanks(rating));
  }) }, h('h2', {}, 'How was it?'),
    h('label', {}, 'Rating', h('select', { name: 'rating' }, [5, 4, 3, 2, 1].map(n => h('option', { value: n }, '★'.repeat(n))))),
    h('label', {}, 'Comment', h('input', { name: 'comment', maxlength: 500 })), h('button', { class: 'primary' }, 'Send'));
  show(h('div', { class: 'card' }, receipt(bill, bill.restaurant)), bill.cancelled_at ? null : bill.rated ? thanks(0) : form);
})();
if (!document.body.children.length) show(h('p', {}, 'We could not find this bill.'));
