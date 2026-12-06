import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  availableMana, buildPlayablePoolRows, grantWard, handleUnitSummoned, mapRowToCard, normalizePoolRows,
  prepareRelicCollectionCast, settleTriggeredWork, startGameForTest, unitIsSilenced, wardCount, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Token,
} from './App';

const catalog = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'))));
function card(name: string): Card {
  const row = catalog.find(entry => entry.name === name);
  const c = row && mapRowToCard(row);
  if (!c) throw new Error(`Missing card: ${name}`);
  return c;
}
function board(): Game {
  const avatar = card('Sorcerer') as Extract<Card, { kind: 'Avatar' }>;
  const g = startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, name: 'Fertile Earth', type: 'Site', isWater: false, elements: ['Earth'], controller: 1 };
  }
  g.phase = 'Main'; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  return g;
}
function add(g: Game, name: string, player: PlayerId, x: number, y: number): Token {
  const c = card(name) as Extract<Card, { kind: 'Unit' }>;
  const u: Token = { id: `${name}:${x}:${y}`, name, kind: 'Token', player, x, y, region: 'surface', element: c.element, power: c.power,
    spellcaster: c.spellcaster, subTypes: c.subTypes, tapped: false, carrying: [] };
  Object.assign(u, { _srcCard: c });
  g.board[y][x].units.push(u);
  return u;
}

describe('Discord October 13: granted permission vs printed entry abilities', () => {
  it.each([true, false])('Silence prevents Toolbox casting without sacrificing or spending (already silenced=%s)', async already => {
    const g = board(), u = add(g, 'Apprentice Wizard', 1, 1, 1), spell = { ...card('Common Cottagers'), rarity: 'Ordinary' as const };
    const a: Artifact = { id: 'toolbox', name: 'Toolbox', kind: 'Artifact', owner: 1, player: 1, x: u.x, y: u.y, region: 'surface', carriedBy: u.id };
    g.artifacts.push(a); u.carrying.push(a.id); g.decks[1].collection = [spell];
    const silence = () => add(g, 'Sister Stefánia', 2, 2, 1);
    if (already) silence();
    const before = availableMana(g, 1);
    let prompts = 0;
    await withModalQueueForTest(request => {
      prompts++;
      if (request.kind !== 'single' || already) throw new Error(`Unexpected prompt: ${request.title}`);
      silence(); request.resolve(spell.id);
    }, async () => expect(await prepareRelicCollectionCast(g, 1, u.id, a.id)).toBe(false));
    expect(prompts).toBe(already ? 0 : 1);
    expect(unitIsSilenced(g, u)).toBe(true);
    expect(g.artifacts).toContain(a);
    expect(g.decks[1].collection).toContain(spell);
    expect(availableMana(g, 1)).toBe(before);
  });

  it.each(['printed Ward', 'grant only', 'silenced Vivien'] as const)('Vivien only enters with a copied printed Ward trigger: %s', async setting => {
    const g = board();
    const source = add(g, setting === 'grant only' ? 'Apprentice Wizard' : 'Paladins of Bazia', 2, 0, 0);
    if (setting === 'grant only') expect(grantWard(source, 1, g)).toBe(1);
    else expect(wardCount(source)).toBe(0); // The printed ability is still copyable after its mark is lost.
    const vivien = add(g, 'Vivien the Enchantress', 1, 3, 2);
    if (setting === 'silenced Vivien') add(g, 'Sister Stefánia', 2, 3, 1);
    await settleTriggeredWork(g, () => handleUnitSummoned(g, 1, vivien, card(vivien.name) as Extract<Card, { kind: 'Unit' }>));
    expect(wardCount(vivien)).toBe(setting === 'printed Ward' ? 1 : 0);
    expect(wardCount(source)).toBe(setting === 'grant only' ? 1 : 0);
  });
});
