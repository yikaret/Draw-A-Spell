import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromHand, resolvePendingPlayOnCell, spendMana, startGameForTest, withModalQueueForTest,
  type Card, type Game, type Region, type Token,
} from './App';

const destination = { x: 2, y: 1 };
const spell: Extract<Card, { kind: 'Spell' }> = {
  id: 'plague-of-frogs', kind: 'Spell', name: 'Plague of Frogs', spellCode: 'PLAGUE_OF_FROGS',
  element: 'Water', threshold: { Water: 3 }, cost: 1,
};

function setup(casterRegion: 'surface' | 'underwater') {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Water', power: 1, life: 20,
  });
  const g = startGameForTest({ avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 4;
  g.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, name: 'Water Site', type: 'Site', controller: 1, elements: ['Water'], isWater: true };
  }
  // The effect may summon at an enemy site; the caster is several tiles away.
  const cell = g.board[destination.y][destination.x];
  cell.site!.controller = 2;
  const casterName = 'Reef Spellcaster';
  if (casterRegion === 'underwater') {
    const card: Extract<Card, { kind: 'Unit' }> = { id: 'reef-spellcaster', kind: 'Unit', name: casterName,
      element: 'Water', cost: 1, threshold: {}, power: 1, spellcaster: true, submerge: true, text: 'Submerge\nSpellcaster' };
    const caster: Token = { ...card, id: 'underwater-caster', kind: 'Token', player: 1, x: 0, y: 3,
      region: 'underwater', tapped: false, carrying: [], damage: 0 };
    Object.assign(caster, { _srcCard: card });
    g.board[caster.y][caster.x].units.push(caster);
  }
  g.handSpells[1].push(spell);
  return { g, cell, casterName };
}

async function cast({ g, casterName }: ReturnType<typeof setup>, chosenRegion: Region) {
  await beginCastFromHand(g, 1, spell.id);
  g.viewRegion = chosenRegion;
  await withModalQueueForTest(prompt => {
    if (prompt.kind === 'single' && prompt.title === 'Select Spellcaster') {
      const caster = prompt.options.find(option => option.label.includes(casterName));
      expect(caster, 'submerged minion can cast the spell').toBeDefined();
      prompt.resolve(caster!.value);
    } else if (prompt.kind === 'confirm' && prompt.title === 'Confirm Spell Cast') {
      prompt.resolve(true);
    } else throw new Error(`Unexpected prompt: ${prompt.title}`);
  }, () => resolvePendingPlayOnCell(g, destination.x, destination.y));
}

const frogsIn = (g: Game) => g.board.flat().flatMap(cell => cell.units).filter(unit => unit.name === 'Frog');

describe('Plague of Frogs chosen summoning region', () => {
  it.each([
    ['surface', 'underwater'], ['underwater', 'surface'], ['underwater', 'underwater'],
  ] as const)('casts from %s and summons all seven together in %s', async (casterRegion, chosenRegion) => {
    const fixture = setup(casterRegion), { g } = fixture;
    const before = availableMana(g, 1);
    await cast(fixture, chosenRegion);
    const frogs = frogsIn(g);
    expect(frogs).toHaveLength(7);
    for (const frog of frogs) expect(frog).toMatchObject({ ...destination, region: chosenRegion, player: 1 });
    expect(availableMana(g, 1)).toBe(before - spell.cost);
    expect(g.handSpells[1]).not.toContainEqual(spell);
    expect(g.cemetery[1]).toContainEqual(spell);
    expect(g.viewRegion).toBe(chosenRegion);
    expect(g.log.some(line => line.includes('outside the caster’s region'))).toBe(casterRegion !== chosenRegion);
  });

  it.each(['underground', 'underwater', 'void'] as const)('does not redirect an illegal %s choice to the caster’s surface', async chosenRegion => {
    const fixture = setup('surface'), { g, cell } = fixture;
    if (chosenRegion === 'void') cell.site = null;
    else Object.assign(cell.site!, { elements: ['Earth'], isWater: false });
    const before = availableMana(g, 1);
    await cast(fixture, chosenRegion);
    expect(frogsIn(g)).toHaveLength(0);
    expect(availableMana(g, 1)).toBe(before);
    expect(g.handSpells[1]).toContainEqual(spell);
    expect(g.cemetery[1]).not.toContainEqual(spell);
  });

  it('pays for the Magic first, then pays both Mock Courts for each Frog that can enter', async () => {
    const fixture = setup('surface'), { g } = fixture;
    for (const x of [0, 1]) Object.assign(g.board[0][x].site!, { name: 'Mock Court', controller: 2 });
    spendMana(g, 1, availableMana(g, 1) - 4);
    await cast(fixture, 'underwater');
    expect(frogsIn(g)).toHaveLength(1);
    expect(frogsIn(g)[0]).toMatchObject({ ...destination, region: 'underwater' });
    expect(availableMana(g, 1)).toBe(1);
    expect(g.cemetery[1]).toContainEqual(spell);
  });
});
