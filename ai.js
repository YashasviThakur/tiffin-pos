// "Ask your data": Claude writes one SELECT, which runs on a read-only connection. Only the question and the schema are sent.
import { DatabaseSync } from 'node:sqlite';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { bad, today, HttpError } from './core.js';

const PRIVATE = /\b(users|sessions|settings|pin_hash|sqlite_)/i;
const TABLES = ['categories', 'items', 'orders', 'order_lines', 'bills', 'bill_cancels', 'ingredients', 'stock_moves', 'customers', 'expenses', 'feedback', 'reservations'];

export function runSelect(file, sql) {
  if (!/^\s*(select|with)\b/i.test(sql) || PRIVATE.test(sql)) bad('That query is not allowed');
  const ro = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = [];
    for (const row of ro.prepare(sql).iterate()) if (rows.push(row) === 200) break;
    return rows;
  } finally { ro.close(); }
}

/** The query runs off the main thread, so a heavy one cannot stop billing. */
export function runSelectGuarded(file, sql, ms = 5000) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { file, sql } });
    // shortcut: a single endless step inside SQLite keeps its thread until restart; billing carries on
    const timer = setTimeout(() => { worker.terminate(); reject(new HttpError(400, 'That question takes too long to answer. Try a narrower one.')); }, ms);
    worker.once('message', ({ rows, status, error }) => { clearTimeout(timer); if (error) reject(status ? new HttpError(status, error) : new Error(error)); else resolve(rows); });
    worker.once('error', e => { clearTimeout(timer); reject(e); });
  });
}

if (!isMainThread && workerData?.sql) {
  try { parentPort.postMessage({ rows: runSelect(workerData.file, workerData.sql) }); }
  catch (e) { parentPort.postMessage({ status: e.status, error: e.message }); }
}

export async function ask(db, file, question) {
  const schema = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name IN (${TABLES.map(() => '?').join()})`).all(...TABLES).map(r => r.sql).join('\n');
  // loaded only here: billing must start even if this package is missing
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  let reply;
  try {
    // the SDK finds the sign-in itself: ANTHROPIC_API_KEY or an `ant auth login` profile
    reply = await new Anthropic().beta.messages.create({
      model: 'claude-opus-5-6',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: `Write one SQLite SELECT that answers a restaurant owner's question. Money columns are integer paise: divide by 100.0 and name the column in rupees. Times are local ISO text. Exclude bills listed in bill_cancels unless asked about cancellations. bills.lines is a JSON array of {item_id,name,qty,price,tax_rate}; use json_each. Today is ${today()}.\n\nSchema:\n${schema}`,
      messages: [{ role: 'user', content: question }],
      output_config: {
        effort: 'low',
        format: { type: 'json_schema', schema: { type: 'object', properties: { sql: { type: 'string' }, explanation: { type: 'string' } }, required: ['sql', 'explanation'], additionalProperties: false } },
      },
    });
  } catch (e) {
    console.error('Ask:', e.message);
    bad('Could not reach Claude. Check the internet connection and the Anthropic sign-in on the server.', 503);
  }
  if (reply.stop_reason !== 'end_turn') bad('The assistant could not answer that', 502);
  const out = JSON.parse(reply.content.find(b => b.type === 'text').text);
  return { explanation: out.explanation, sql: out.sql, rows: await runSelectGuarded(file, out.sql) };
}
