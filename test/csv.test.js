import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCsv, fromCsv } from '../public/csv.js';

test('CSV round trip keeps commas, quotes and new lines, and defuses spreadsheet formulas', () => {
  const rows = [['name', 'price'], ['Pasta, "house"\nspecial', '-5'], ['=HYPERLINK("x")', '+1']];
  const text = toCsv(rows);
  assert.match(text, /"'=HYPERLINK/); // a spreadsheet must not run a dish name
  assert.deepEqual(fromCsv(text), rows);
  assert.deepEqual(fromCsv('\uFEFFa,b\r\n1,2\r\n\r\n'), [['a', 'b'], ['1', '2']]);
});
