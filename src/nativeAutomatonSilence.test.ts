import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  artifactIsSilenced, beginCastFromHand, buildPlayablePoolRows, damageUnit, disableUnitUntilNextTurn,
  isMinionDisabledHere, mapRowToCard, moveUnitTo, normalizePoolRows, resolvePendingPlayOnCell,
  settleTriggeredWork, startGameForTest, unitIsSilenced, withModalQueueForTest, type Card, type Game, type Token,
} from './App';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(
  new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8',
))));

function card<K extends Card['kind']>(name: string, kind: K): Extract<Card, { kind: K }> {
  const row = rows.find(entry => entry.name === name);
  const result = row ? mapRowToCard(row) : null;
  if (!result || result.kind !== kind) throw new Error(`Missing ${kind} card: ${name}`);
  return result as Extract<Card, { kind: K }>;
}

async function realAutomaton(name: string) {
  const avatar = card('Sorcerer', 'Avatar');
  const g = startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (const [y, row] of g.board.entries()) for (const [x, square] of row.entries()) {
    square.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], isWater: false };
  }
  const spell = card(name, 'ArtifactCard');
  g.handSpells[1].push(spell);
  await beginCastFromHand(g, 1, spell.id);
  await withModalQueueForTest(prompt => {
    if (prompt.kind !== 'confirm') throw new Error(prompt.title);
    prompt.resolve(true);
  }, () => settleTriggeredWork(g, () => resolvePendingPlayOnCell(g, 0, 2)));
  const artifact = g.artifacts.find(a => a.name === name)!;
  const body = g.board[2][0].units.find((u): u is Token => u.kind === 'Token' && u.name === name)!;
  expect(artifact).toBeDefined();
  expect(body).toBeDefined();
  return { g, artifact, body };
}

function acidRainAt(g: Game, x: number, y: number): void {
  g.auras.push({ id: 'acid', kind: 'Aura', name: 'Acid Rain', player: 2,
    shape: 'single', anchor: { x, y }, effect: { silenceSitesArtifacts: true }, cost: 3, threshold: {}, element: 'Water' });
}

describe('Native Automatons share their artifact body’s Silence', () => {
  it('lets Acid Rain suppress both printed Talus protections until its one physical card leaves the aura', async () => {
    const { g, artifact, body } = await realAutomaton('Iron Man Talus');
    const force = (x: number) => moveUnitTo(g, body, x, 2, 'surface', { sourceMagic: true, sourcePlayer: 2 });
    expect(disableUnitUntilNextTurn(g, body, 1, 'test disable')).toBe(false);
    expect(force(1)).toBe(false);

    acidRainAt(g, 0, 2);
    expect(artifactIsSilenced(g, artifact)).toBe(true);
    expect(unitIsSilenced(g, body)).toBe(true);
    expect(disableUnitUntilNextTurn(g, body, 1, 'test disable')).toBe(true);
    expect(isMinionDisabledHere(g, body)).toBe(true);
    expect(force(1)).toBe(true);
    expect(g.board[2][1].units).toContain(body);
    expect(artifact.x).toBe(1);
    expect(unitIsSilenced(g, body)).toBe(false);
    expect(isMinionDisabledHere(g, body)).toBe(false);
    expect(force(2)).toBe(false);
  });

  it('does not pass an Acid-Rain-silenced Hemogolem’s damage to its Avatar', async () => {
    const { g, body } = await realAutomaton('Hemogolem');
    damageUnit(g, body, 1);
    expect(g.avatars[1].life).toBe(19);

    acidRainAt(g, 0, 2);
    damageUnit(g, body, 1);
    expect(body.damage).toBe(2);
    expect(g.avatars[1].life).toBe(19);
  });
});
