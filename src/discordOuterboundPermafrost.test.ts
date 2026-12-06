import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activateRiderAction, beginCastFromHand, buildPlayablePoolRows, destroyArtifact, disableUnitUntilNextTurn,
  isMinionDisabledHere, mapRowToCard, moveUnitTo, normalizePoolRows, resolvePendingPlayOnCell, settleTriggeredWork,
  startGameForTest, withModalQueueForTest, type Card, type Game, type PlayerId, type Token,
} from './App';

const catalog = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'))));
function card(name: string): Card {
  const row = catalog.find(entry => entry.name === name);
  const c = row && mapRowToCard(row);
  if (!c) throw new Error(`Missing card: ${name}`);
  return c;
}
function realm(): Game {
  const av = card('Sorcerer') as Extract<Card, { kind: 'Avatar' }>;
  const g = startGameForTest({ avatars: { 1: { card: av }, 2: { card: av } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, name: 'Mountain Peaks', type: 'Site', controller: 1, elements: ['Air'], isWater: false };
  }
  g.phase = 'Main'; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  return g;
}
function minion(g: Game, name: string, player: PlayerId, x: number, y: number, extra: Partial<Token> = {}): Token {
  const source = card(name) as Extract<Card, { kind: 'Unit' }>;
  const u: Token = { id: `${name}-${x}-${y}`, kind: 'Token', name, x, y, region: 'surface', player, element: source.element, power: source.power, tapped: false, carrying: [], ...extra };
  Object.assign(u, { _srcCard: source });
  g.board[y][x].units.push(u);
  return u;
}
async function conjure(g: Game, name: string) {
  const spell = card(name);
  g.handSpells[1].push(spell);
  await beginCastFromHand(g, 1, spell.id);
  await withModalQueueForTest(request => {
    if (request.kind !== 'confirm') throw new Error(`Unexpected conjure prompt: ${request.title}`);
    request.resolve(true);
  }, () => resolvePendingPlayOnCell(g, 2, 1));
  const artifact = g.artifacts.find(object => object.name === name);
  if (!artifact) throw new Error(`Could not conjure ${name}`);
  return artifact;
}

describe('Discord November 13: Outerbound and lasting Disable', () => {
  it('Outerbound uses the actual square neighbors with Magellan Globe and does not regain lost Stealth', async () => {
    const g = realm(), edge = minion(g, 'A Yeti So Shy', 1, 4, 1, { stealth: true });
    const center = minion(g, 'A Yeti So Shy', 2, 1, 1);
    expect(isMinionDisabledHere(g, edge)).toBe(false);
    expect(isMinionDisabledHere(g, center)).toBe(true);
    const globe = await conjure(g, 'Magellan Globe');
    expect(isMinionDisabledHere(g, edge)).toBe(true);
    expect(isMinionDisabledHere(g, center)).toBe(true);
    expect(edge.stealth).toBe(false);

    await settleTriggeredWork(g, () => destroyArtifact(g, globe));
    expect(isMinionDisabledHere(g, edge)).toBe(false);
    expect(edge.stealth).toBe(false);
    expect(isMinionDisabledHere(g, center)).toBe(true);
  });

  it('a live Flat Realm Society prevents the Globe from disabling an edge minion', async () => {
    const g = realm(), edge = minion(g, 'A Yeti So Shy', 1, 4, 1);
    const society = minion(g, 'Flat Realm Society', 2, 3, 1);
    await conjure(g, 'Magellan Globe');
    expect(isMinionDisabledHere(g, edge)).toBe(false);
    expect(disableUnitUntilNextTurn(g, society, 1, 'Frost test')).toBe(true);
    expect(isMinionDisabledHere(g, edge)).toBe(true);
  });

  it('Permafrost retains Hyperparasite’s Disable after a release until the minion leaves the site', async () => {
    const g = realm();
    g.board[1][1].site!.name = 'Permafrost';
    const parasite = minion(g, 'Hyperparasite', 1, 1, 1);
    const captive = minion(g, 'Castle Servants', 2, 1, 1);
    for (const action of ['pickup', 'drop'] as const) {
      await withModalQueueForTest(request => {
        if (request.kind !== 'single') throw new Error(`Unexpected carrying prompt: ${request.title}`);
        request.resolve(captive.id);
      }, async () => expect(await activateRiderAction(g, 1, parasite.id, action)).toBe(true));
      expect(isMinionDisabledHere(g, captive)).toBe(true);
    }
    expect(captive).not.toHaveProperty('_ridingUnitId');
    expect(moveUnitTo(g, captive, 0, 1, 'surface', { teleport: true })).toBe(true);
    expect(isMinionDisabledHere(g, captive)).toBe(false);
  });
});
