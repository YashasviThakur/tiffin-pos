// Blocks shared by several screens: the AI debrief and the chart with several views.
import { h, run } from './common.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...children) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  el.append(...children.flat().filter(c => c != null));
  return el;
};
// checked for colour-blind separation and 3:1 contrast on white
const SERIES = ['#9a4f2a', '#168f80', '#b9800f'];

/* ---------- AI debrief ---------- */
// what Claude wrote last, and the question still out, kept through refreshes of the screen
let written = null, asking = null;

/**
 * findings: [{ tone: 'urgent' | 'warn' | 'good', title, detail, href, act }], most urgent first.
 * act: what to do instead of following href, for a finding about the screen already open.
 * ask: present only for an owner on the overview; resolves to { text }.
 * brief: the overview's short card instead of the list, { mark, text }, or { mark, body } for the Advanced view.
 */
export function debrief(findings, ask, brief) {
  const [first, ...rest] = findings;
  const box = h('div', { class: brief ? 'card debrief ownerFocus' : 'card debrief' });
  const link = f => ({ href: f.href, onclick: f.act && (e => { e.preventDefault(); f.act(); }) });
  const paint = () => box.replaceChildren(...[
    brief ? h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'AI debrief'), brief.mark) : h('h2', {}, 'AI debrief'),
    ...(brief ? [brief.body || h('p', {}, brief.text)] : [
      first ? h('a', { class: `lead ${first.tone}`, ...link(first) }, h('b', {}, first.title), h('small', {}, first.detail)) : h('p', {}, 'Nothing to report yet.'),
      h('ul', {}, rest.slice(0, 4).map(f => h('li', { class: f.tone }, h('a', link(f), h('b', {}, f.title), h('small', {}, f.detail))))),
    ]),
    ask && written && h('blockquote', {}, written.text),
    h('div', { class: 'row source' },
      h('small', { class: 'grow' }, ask && written ? `Written by Claude at ${written.at}. The list above is worked out without AI.` : brief?.body ? 'Worked out from your records. No AI used.' : 'Worked out from today’s records. No AI used.'),
      ask && h('button', { id: 'ask-claude', disabled: !!asking, onclick: run(async () => {
        asking ||= ask().then(({ text }) => { written = { text, at: new Date().toTimeString().slice(0, 5) }; }).finally(() => { asking = null; });
        const answer = asking;
        paint();
        try { await answer; } finally { paint(); }
      }) }, asking ? 'Claude is reading…' : written ? 'Ask again' : 'Ask Claude'))].filter(Boolean)); // replaceChildren would print "null"
  paint();
  if (ask) asking?.finally(paint).catch(() => {});
  return box;
}

/* ---------- charts ---------- */
const bars = data => {
  const max = Math.max(1, ...data.map(d => d.value));
  return h('div', { class: 'bars', 'aria-hidden': 'true', style: `--n:${data.length}` }, data.map((d, i) =>
    h('div', { title: `${d.label}: ${d.text}`, class: !d.value ? 'none' : d.mark || (d.value === max && !data.some(x => x.mark)) ? 'mark' : '' },
      h('b', {}, data.length > 9 && d.value !== max && !d.mark ? '' : d.text),
      h('i', { style: `height:${Math.round((d.value / max) * 130)}px` }), h('span', {}, d.label))));
};

const ranks = data => {
  const max = Math.max(1, ...data.map(d => d.value));
  return h('div', { class: 'ranks', 'aria-hidden': 'true' }, data.map((d, i) =>
    h('div', { class: !d.value ? 'none' : d.value === max ? 'mark' : '' }, h('span', {}, d.label), h('i', { style: `width:${d.value ? Math.max(2, Math.round((d.value / max) * 100)) : 0}%` }), h('b', {}, d.text))));
};

const ring = (data, centre) => {
  const total = data.reduce((s, d) => s + d.value, 0);
  let from = 0;
  const arcs = data.map((d, i) => {
    if (!d.value) return null;
    const share = (d.value / total) * 100;
    const arc = svg('circle', { cx: 60, cy: 60, r: 46, pathLength: 100, stroke: SERIES[i % 3], 'stroke-dasharray': `${Math.max(0.5, share - 1)} ${100 - Math.max(0.5, share - 1)}`, 'stroke-dashoffset': -from });
    from += share;
    return arc;
  });
  return h('div', { class: 'ring', 'aria-hidden': 'true' },
    // the drawing is turned a quarter so arcs start at the top; the figure in the middle is turned back
    svg('svg', { viewBox: '0 0 120 120' }, arcs, centre ? svg('text', { x: 60, y: 64, 'text-anchor': 'middle', transform: 'rotate(90 60 60)' }, centre) : null),
    h('ul', {}, data.map((d, i) => h('li', { class: d.value ? '' : 'none' }, h('i', { style: `background:${SERIES[i % 3]}` }), h('span', {}, d.label), h('b', {}, d.text), h('small', {}, total ? `${Math.round((d.value / total) * 100)}%` : '')))));
};

export const CHARTS = { bars, ranks, ring };
const chosen = {}; // id -> { at }, so a refresh keeps the view being read

/**
 * slides: [{ tab, title, note, kind: 'bars' | 'ranks' | 'ring', data: [{ label, value, text, mark }], empty }].
 * The reader picks the view; it never moves on by itself.
 */
export function rotator(id, slides, link) {
  const state = (chosen[id] ||= { at: 0 });
  state.at %= slides.length;
  const title = h('h2', {}), note = h('small', { class: 'muted' }), stage = h('div', { class: 'stage' }), foot = h('p', { class: 'weekNote' }), rows = h('tbody', {});
  const tabs = slides.map((s, i) => h('button', { type: 'button', id: `${id}-view-${i}`, onclick: () => go(i) }, s.tab));
  const box = h('div', { class: 'card rotator' },
    h('div', { class: 'row' }, h('div', { class: 'grow' }, title, note), link),
    h('div', { class: 'chartTabs' }, tabs),
    stage, foot,
    h('details', {}, h('summary', {}, 'Show as a table'), h('table', {}, rows)));
  const go = i => {
    state.at = i;
    const s = slides[i];
    title.textContent = s.title;
    note.textContent = s.note || '';
    foot.hidden = !s.foot;
    foot.replaceChildren(...(s.foot || []));
    stage.replaceChildren(s.data.some(d => d.value) ? CHARTS[s.kind](s.data) : h('p', { class: 'muted empty' }, s.empty || 'Nothing to show yet.'));
    rows.replaceChildren(...s.data.map(d => h('tr', {}, h('td', {}, d.label), h('td', { class: 'num' }, d.text))));
    tabs.forEach((tab, n) => tab.setAttribute('aria-pressed', String(n === i)));
  };
  go(state.at);
  return box;
}
