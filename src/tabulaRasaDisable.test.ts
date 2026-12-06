import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { beginTurnForTest, beginCastFromHand, buildPlayablePoolRows, destroyArtifact, disableUnitUntilNextTurn,
  isMinionDisabledHere, mapRowToCard, normalizePoolRows, resolvePendingPlayOnCell, startGameForTest, summonUnitCardAt,
  unitIsSilenced, withModalQueueForTest, type Card } from './App';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(
  new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8',
))));
const card = (name: string): Card => mapRowToCard(rows.find(entry => entry.name === name)!)!;

it.each([false, true])('suppresses an existing Disable without resetting its duration (expired: %s)', async expired => {
  const av = card('Sorcerer') as Extract<Card, { kind: 'Avatar' }>;
  const g = startGameForTest({ avatars: { 1: { card: av }, 2: { card: av } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (const [y, row] of g.board.entries()) for (const [x, square] of row.entries()) {
    square.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: y>=2?1:2, elements: ['Earth'], isWater: false };
  }
  const minion = summonUnitCardAt(g,2,card('Castle Servants') as Extract<Card,{kind:'Unit'}>,1,1,'surface',{setupOnly:true})!;
  expect(disableUnitUntilNextTurn(g,minion,1,'prior disable')).toBe(true);
  expect(isMinionDisabledHere(g,minion)).toBe(true);
  const tablet = card('Tabula Rasa');
  g.handSpells[1].push(tablet);
  await beginCastFromHand(g,1,tablet.id);
  await withModalQueueForTest(prompt=>{
    if(prompt.kind!=='confirm') throw new Error(prompt.title);
    prompt.resolve(true);
  },()=>resolvePendingPlayOnCell(g,1,1));
  const relic = g.artifacts.find(a=>a.name===tablet.name)!;
  expect(relic.carriedBy).toBe(minion.id);
  expect(unitIsSilenced(g,minion)).toBe(true);
  expect(isMinionDisabledHere(g,minion)).toBe(false);
  if(expired){g.turnNumber+=1;beginTurnForTest(g);}
  expect(destroyArtifact(g,relic)).toBe(true);
  expect(isMinionDisabledHere(g,minion)).toBe(!expired);
  expect(unitIsSilenced(g,minion)).toBe(false);
});
