import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenReads } from '../public/common.js';

test('a read for a screen that was left never comes back, a save still does', async () => {
  const answer = [];
  const { api, leave } = screenReads(() => new Promise(ok => answer.push(ok)));
  let slow = 'waiting', save = 'waiting', next = 'waiting';
  api('/api/floor').then(v => { slow = v; });
  api('/api/bills', {}).then(v => { save = v; });
  leave();
  api('/api/kitchen').then(v => { next = v; });
  answer.forEach((ok, i) => ok(i));
  await new Promise(setImmediate);
  assert.deepEqual([slow, save, next], ['waiting', 1, 2]);
});
