import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_URL = 'https://sorcerytcg.com/codex';
const ROOT = fileURLToPath(new URL('../', import.meta.url));

// The official site publishes the complete Codex and FAQ datasets in its public
// Next.js page payload. Decode JSON only; never evaluate downloaded scripts.
export function readOfficialPayload(html) {
  const chunks = [];
  for (const match of html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) {
    const tuple = JSON.parse(match[1]);
    if (tuple[0] === 1 && typeof tuple[1] === 'string') chunks.push(tuple[1]);
  }
  const flight = chunks.join('');
  const bytes = Buffer.from(flight, 'utf8');
  const textReferences = new Map();
  for (const match of flight.matchAll(/([0-9a-f]+):T([0-9a-f]+),/g)) {
    const start = Buffer.byteLength(flight.slice(0, match.index + match[0].length), 'utf8');
    textReferences.set(match[1], bytes.subarray(start, start + parseInt(match[2], 16)).toString('utf8'));
  }

  const datasets = [];
  for (const match of flight.matchAll(/(?:^|\n|.)([0-9a-f]+):\{"json":\[/g)) {
    const start = match.index + match[0].indexOf('{');
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let end = start; end < flight.length; end += 1) {
      const char = flight[end];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') inString = true;
      else if (char === '{' || char === '[') depth += 1;
      else if (char === '}' || char === ']') depth -= 1;
      if (depth === 0) {
        datasets.push(JSON.parse(flight.slice(start, end + 1)).json);
        break;
      }
    }
  }
  const codex = datasets.find((items) => items.length && items.every((item) => item._type === 'codex'));
  const faqs = datasets.find((items) => items.length && items.every((item) => item._type === 'faq'));
  if (!codex || codex.length < 200 || !faqs || faqs.length < 700) {
    throw new Error('Official Codex payload is missing or unexpectedly incomplete; existing files were not changed.');
  }
  const resolveText = (value) => {
    if (typeof value !== 'string') return value;
    const match = value.match(/^\$([0-9a-f]+)$/);
    if (!match) return value;
    if (!textReferences.has(match[1])) throw new Error(`Unresolved official text reference: ${value}`);
    return textReferences.get(match[1]);
  };
  return { codex, faqs, resolveText };
}

export function plainBlocks(blocks, resolveText = (value) => value) {
  return (blocks ?? []).map((block) => {
    if (block._type === 'damageGrid') {
      const rows = (block.grid?.rows ?? []).map((row) => `[${row.cells.map((cell) => cell || '·').join(' | ')}]`);
      return rows.length ? `Grid, row by row: ${rows.join('; ')}` : '';
    }
    return (block.children ?? []).map((child) => resolveText(child.text) ?? '').join('');
  }).map((text) => text
    .replace(/\(\((.*?)\)\)/g, '$1')
    .replace(/\)\)(.*?)\(\(/g, '$1')
    .replace(/\r\n/g, '\n')
    .trim())
    .filter(Boolean).join('\n\n');
}

function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function buildCsv({ codex, faqs, resolveText }, cards) {
  const names = new Map();
  for (const card of cards) {
    const slug = card.slug ?? card.name.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '_');
    names.set(slug, card.name);
  }
  const fallbackName = (slug) => slug.split('_').map((word) => `${word[0]?.toUpperCase() ?? ''}${word.slice(1)}`).join(' ');
  const rows = codex.map((entry) => [
    entry.title,
    plainBlocks(entry.content, resolveText),
    (entry.subcodexes ?? []).map((sub) => `${sub.title}: ${plainBlocks(sub.content, resolveText).replace(/\n+/g, ' ')}`).join('\n\n'),
  ]);
  const byCard = new Map();
  for (const faq of faqs) {
    for (const card of faq.cards ?? []) {
      const name = names.get(card) ?? fallbackName(card);
      if (!byCard.has(name)) byCard.set(name, []);
      byCard.get(name).push(faq);
    }
  }
  for (const [name, entries] of [...byCard.entries()].sort(([left], [right]) => left.localeCompare(right, 'en'))) {
    rows.push([
      `${name} — Card FAQ`,
      `Official rulings for [[${name}]].`,
      entries.map((entry, index) => `Question ${index + 1}: ${plainBlocks(entry.question, resolveText).replace(/\n+/g, ' ')} Answer: ${plainBlocks(entry.answer, resolveText).replace(/\n+/g, ' ')}`).join('\n\n'),
    ]);
  }
  return { csv: `title,content,subcodexes\n${rows.map((row) => row.map(csvCell).join(',')).join('\n')}\n`, faqCards: byCard.size };
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const htmlPath = option('--html');
  const cardsPath = option('--cards') ?? resolve(ROOT, 'public/cards.sorcery.pool.json');
  const retrievedOn = option('--as-of') ?? new Date().toISOString().slice(0, 10);
  const html = htmlPath ? await readFile(htmlPath, 'utf8') : await (async () => {
    const response = await fetch(SOURCE_URL);
    if (!response.ok) throw new Error(`Official Codex request failed: ${response.status}`);
    return response.text();
  })();
  const payload = readOfficialPayload(html);
  const cards = JSON.parse(await readFile(cardsPath, 'utf8'));
  const { csv, faqCards } = buildCsv(payload, cards);
  const sources = {
    retrievedOn,
    source: SOURCE_URL,
    changelog: 'https://sorcerytcg.com/codex/changelog',
    officialUpdate: 'https://sorcerytcg.com/news/sorcery-contested-realm-october-2026-rules-update',
    rulebook: 'https://drive.google.com/file/d/1sgQo0xf0N2teIR0zlyl91g9j6LVncZnr/view',
    annotatedRulebook: 'https://drive.google.com/file/d/1O4D5lL9gvPhARQQb3qlO37VJzWenJsX-/view',
    sourceSha256: createHash('sha256').update(html).digest('hex'),
    codexEntries: payload.codex.length,
    subcodexEntries: payload.codex.reduce((sum, entry) => sum + (entry.subcodexes?.length ?? 0), 0),
    cardFaqEntries: payload.faqs.length,
    cardsWithFaqs: faqCards,
    mostRecentSourceUpdate: [...payload.codex, ...payload.faqs].map((entry) => entry._updatedAt).sort().at(-1),
    discord: 'No authenticated Discord access was available. This snapshot uses official public Sorcery sources only.',
  };
  // Validate the complete new snapshot before touching either generated file.
  for (const title of ['Trap', 'Mana', 'Silenced', 'Stealth', 'Ward', 'Lance', 'Outerbound', 'Protected from X']) {
    if (!payload.codex.some((entry) => entry.title === title)) throw new Error(`Required official Codex entry is missing: ${title}`);
  }
  await writeFile(resolve(ROOT, 'public/sorcery_codex.csv'), csv);
  await writeFile(resolve(ROOT, 'public/sorcery_rules.sources.json'), `${JSON.stringify(sources, null, 2)}\n`);
  console.log(`Updated ${payload.codex.length} Codex entries, ${sources.subcodexEntries} subentries, and ${payload.faqs.length} FAQs covering ${faqCards} cards.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
