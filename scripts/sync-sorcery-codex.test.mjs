import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'vitest';
import { plainBlocks, readOfficialPayload } from './sync-sorcery-codex.mjs';

const script = (chunk) => `<script>self.__next_f.push(${JSON.stringify([1, chunk])})</script>`;
const block = (text) => ({ _type: 'block', children: [{ _type: 'span', text }] });

test('decodes split public JSON payloads without executing downloaded code', () => {
  const codex = Array.from({ length: 216 }, (_, index) => ({ _type: 'codex', title: `Term ${index}`, content: [block('Example')] }));
  const faqs = Array.from({ length: 753 }, (_, index) => ({ _type: 'faq', cards: [`card_${index}`] }));
  const records = `17:${JSON.stringify({ json: codex })}\n18:${JSON.stringify({ json: faqs })}\n`;
  const middle = Math.floor(records.length / 2);
  const html = `<script>throw new Error('Never evaluate remote scripts')</script>${script(records.slice(0, middle))}${script(records.slice(middle))}`;
  const result = readOfficialPayload(html);
  assert.equal(result.codex.length, 216);
  assert.equal(result.faqs.length, 753);
});

test('long text references use UTF-8 byte lengths and cannot absorb following records', () => {
  const longText = 'Destroyed → cemetery. Élan, water 💧.';
  const codex = Array.from({ length: 216 }, (_, index) => ({ _type: 'codex', title: `Term ${index}`, content: [block('$44')] }));
  const faqs = Array.from({ length: 753 }, () => ({ _type: 'faq', cards: ['example'] }));
  const flight = `44:T${Buffer.byteLength(longText, 'utf8').toString(16)},${longText}17:${JSON.stringify({ json: codex })}\n18:${JSON.stringify({ json: faqs })}\n`;
  const result = readOfficialPayload(script(flight));
  assert.equal(plainBlocks(result.codex[0].content, result.resolveText), longText);
  assert.throws(() => result.resolveText('$999'), /Unresolved/);
});

test('retains card references and grid contents while removing official term markup', () => {
  const result = plainBlocks([
    block('[[Mirage]] can ))return(( a ((site)).'),
    { _type: 'damageGrid', grid: { rows: [{ cells: ['1', '', '3'] }, { cells: ['', 'M', ''] }] } },
  ]);
  assert.equal(result, '[[Mirage]] can return a site.\n\nGrid, row by row: [1 | · | 3]; [· | M | ·]');
});

test('incomplete or unrelated HTML fails instead of replacing the current reference', () => {
  assert.throws(() => readOfficialPayload('<html>Service unavailable</html>'), /incomplete/);
  assert.throws(() => readOfficialPayload(script('17:{"json":[]}\n')), /incomplete/);
});

test('bundled official snapshot includes new mechanics, current mana/silence rules and card FAQs', async () => {
  const csv = await readFile(new URL('../public/sorcery_codex.csv', import.meta.url), 'utf8');
  const sources = JSON.parse(await readFile(new URL('../public/sorcery_rules.sources.json', import.meta.url), 'utf8'));
  assert.ok(csv.includes('"Trap",'));
  assert.ok(csv.includes('subtract how much you’ve already spent this turn'));
  assert.ok(csv.includes('loses its printed abilities and cannot cast spells'));
  assert.ok(csv.includes('"Smokestacks of Gnaak — Card FAQ",'));
  assert.ok(csv.includes('treat this as “Other nearby sites are silenced.”'));
  assert.ok(sources.codexEntries >= 216);
  assert.ok(sources.cardFaqEntries >= 753);
});
