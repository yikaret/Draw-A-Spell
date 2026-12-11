import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromAlgorHand, buildPlayablePoolRows, grantWard,
  mapRowToCard, normalizePoolRows, startGameForTest, summonUnitCardAt,
  wardCount, withModalQueueForTest, type Artifact, type Card, type Game, type Region,
} from './App';
import { runSpell } from './abilities/spells';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(
  new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8',
))));

function card<K extends Card['kind']>(name: string, kind: K): Extract<Card, { kind: K }> {
  const row = rows.find(entry => entry.name === name);
  const result = row && mapRowToCard(row);
  if (!result || result.kind !== kind) throw new Error(`Missing ${kind} card: ${name}`);
  return result as Extract<Card, { kind: K }>;
}

function realm(): Game {
  const avatar = card('Sorcerer', 'Avatar');
  const g = startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  Object.assign(g, { turn: 1, turnNumber: 3, phase: 'Main', firstTurnSiteLock: { 1: false, 2: false }, viewRegion: 'surface' });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Fire site', controller: 1,
      elements: ['Fire'], isWater: false };
  }
  return g;
}

function minion(g: Game, name: string, player: 1 | 2, x: number, y: number, region: Region = 'surface') {
  const body = summonUnitCardAt(g, player, card(name, 'Unit'), x, y, region, { setupOnly: true, bypassPlacement: true });
  if (!body) throw new Error(`Could not stage ${name}`);
  return body;
}

function placeArtifact(g: Game, name: string, x: number, y: number, region: Region, hand: Card[] = []) {
  const art: Artifact = { id: `artifact-${name}`, name, x, y, region, kind: 'Artifact', owner: 1, player: 1, carriedBy: null };
  Object.assign(art, { _algorHand: hand });
  g.artifacts.push(art);
  g.board[y][x].artifacts.push(art);
  return art;
}

describe('Poison Nova starts at its actual caster’s location', () => {
  it('casts from a buried Omphalos and leaves nearby minions in other regions unharmed', async () => {
    const g = realm(), spell = card('Poison Nova', 'Spell');
    const omphalos = placeArtifact(g, 'Torrid Omphalos', 1, 1, 'underground', [spell]);
    const atSource = minion(g, 'Root Spider', 2, 1, 1, 'underground');
    const nearby = minion(g, 'Root Spider', 2, 2, 2, 'underground');
    const surface = minion(g, 'Apprentice Wizard', 2, 1, 2); // Also near the Avatar: the previous resolver killed it here.
    g.board[1][2].site = { ...g.board[1][2].site!, elements: ['Water'], isWater: true };
    const underwater = minion(g, 'Tufted Turtles', 2, 2, 1, 'underwater');
    const distant = minion(g, 'Root Spider', 2, 4, 0, 'underground');
    const before = availableMana(g, 1);

    await withModalQueueForTest(request => {
      if (request.kind !== 'confirm' || request.title !== 'Confirm Spell Cast') throw new Error(request.title);
      request.resolve(true);
    }, () => beginCastFromAlgorHand(g, 1, omphalos, spell.id));

    expect(g.board[1][1].units).not.toContain(atSource);
    expect(g.board[2][2].units).not.toContain(nearby);
    expect(g.board[2][1].units).toContain(surface);
    expect(g.board[1][2].units).toContain(underwater);
    expect(g.board[0][4].units).toContain(distant);
    expect(availableMana(g, 1)).toBe(before - spell.cost);
    expect(omphalos).toHaveProperty('_algorHand', []);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ id: spell.id }));
    expect(g.log).toContain('Poison Nova envenoms 2 nearby minion(s).');
  });

  it.each([false, true])('uses genuinely connected nearby squares (Magellan Globe active: %s)', async globe => {
    const g = realm(), target = minion(g, 'Apprentice Wizard', 2, 2, 0);
    if (globe) placeArtifact(g, 'Magellan Globe', 3, 3, 'surface');

    expect(await runSpell(g, 1, card('Poison Nova', 'Spell'), { kind: 'immediate' })).toBe(true);

    expect(g.board[0][2].units.includes(target)).toBe(!globe);
  });

  it('hits an oversized minion only once and excludes its own spellcasting minion', async () => {
    const g = realm(), caster = minion(g, 'Apprentice Wizard', 1, 2, 2);
    const giant = minion(g, 'Mountain Giant', 2, 1, 1);
    expect(grantWard(giant, 1, g)).toBe(1);

    expect(await runSpell(g, 1, card('Poison Nova', 'Spell'), { kind: 'immediate', casterId: caster.id })).toBe(true);

    expect(g.board[caster.y][caster.x].units).toContain(caster);
    expect(g.board[giant.y][giant.x].units).toContain(giant);
    expect(wardCount(giant)).toBe(0);
    expect(g.log).toContain('Poison Nova envenoms 1 nearby minion(s).');
  });
});
