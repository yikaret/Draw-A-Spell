import { describe, expect, it, vi } from 'vitest';
import {
  babaHutDestinations, grantWard, handleUnitSummoned, moveUnitTo, roamBabaHut,
  startGameForTest, threshold, unitHasSubtype, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Region, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', life: 20, power: 1, element: 'Earth',
  });
  const g = startGameForTest({ avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3;
  return g;
}

function site(g: Game, x: number, y: number, name = 'Valley', pid: PlayerId = 1) {
  return g.board[y][x].site = { id: `site-${x}-${y}`, name, type: 'Site', controller: pid, elements: ['Earth'], isWater: false };
}

function minion(g: Game, name: string, x: number, y: number, pid: PlayerId, opts: Partial<Token> = {}) {
  const card: Extract<Card, { kind: 'Unit' }> = { name, id: `card-${name}`, kind: 'Unit', element: 'Earth', cost: 2, threshold: {}, power: 3, spellcaster: undefined };
  const ref: Token & { _srcCard: typeof card; _ownerPid?: PlayerId; _awakenedBurrow?: boolean } = {
    id: name, name, x, y, player: pid, kind: 'Token', region: 'surface', tapped: false, damage: 0, carrying: [],
    power: 3, element: 'Earth', ...opts, _srcCard: card,
  };
  g.board[y][x].units.push(ref);
  return ref;
}

describe('phase 1: realm placement and printed effects', () => {
  it.each([[false, false, 'surface'], [true, false, 'underground'], [false, true, 'underground']] as const)(
    'Awakened Mummies fight only a ground arrival (airborne=%s, teleport=%s) and do not tap', (airborne, teleport, region) => {
      const g = setup();
      site(g, 1, 1, 'Valley', 2); site(g, 1, 2);
      const mummies = minion(g, 'Awakened Mummies', 1, 1, 2, { region: 'underground', power: 5 });
      mummies._awakenedBurrow = true;
      const visitor = minion(g, 'Visitor', 1, 2, 1, { airborne, power: 6 });
      moveUnitTo(g, visitor, 1, 1, 'surface', { teleport });
      expect(mummies.region).toBe(region);
      expect(mummies.tapped).toBe(false);
      expect(g.log.some(line => /Mummies rise.*without tapping/.test(line))).toBe(region === 'surface');
    },
  );

  it.each([[false, false, false], [true, false, true], [false, true, true]] as const)(
    'Bailey blocks enemy ground movement, not Airborne=%s or teleport=%s', (airborne, teleport, expected) => {
      const g = setup(); site(g, 1, 1, 'Valley', 2); site(g, 1, 2);
      const bailey: Artifact = { id: 'bailey', kind: 'Artifact', name: 'Bailey', isMonument: true,
        player: 2, owner: 2, x: 1, y: 1, region: 'surface', carriedBy: null };
      g.artifacts.push(bailey); g.board[1][1].artifacts.push(bailey);
      const visitor = minion(g, 'Traveler', 1, 2, 1, { airborne });
      expect(moveUnitTo(g, visitor, 1, 1, 'surface', { teleport })).toBe(expected);
    },
  );

  it('keeps Azuridge Caravan every subtype without granting unprinted affinity', () => {
    const g = setup(); site(g, 1, 1); const before = threshold(g, 1);
    const caravan = minion(g, 'Azuridge Caravan', 1, 1, 1);
    handleUnitSummoned(g, 1, caravan, caravan._srcCard);
    expect(unitHasSubtype(g, caravan, 'Monster')).toBe(true);
    expect(unitHasSubtype(g, caravan, 'Mortal')).toBe(true);
    expect(threshold(g, 1)).toEqual(before);
  });

  it('swaps Baba Yaga’s Hut with a real empty back-row site, carrying its occupant', () => {
    const g = setup();
    const hut = site(g, 1, 1, "Baba Yaga's Hut");
    const empty = site(g, 0, 3, 'Empty land', 2);
    site(g, 1, 3, 'Occupied', 1);
    minion(g, 'Hidden below', 1, 3, 1, { region: 'underground' });
    const guest = minion(g, 'Hut guest', 1, 1, 1);
    expect(babaHutDestinations(g, 1, 1, 1)).toEqual([{ x: 0, y: 3 }]);
    expect(roamBabaHut(g, 1, 1, 1, 4, 3)).toBe(false);
    expect(roamBabaHut(g, 1, 1, 1, 0, 3)).toBe(true);
    expect(g.board[1][1].site).toBe(empty);
    expect(g.board[3][0].site).toBe(hut);
    expect(guest).toMatchObject({ x: 0, y: 3 });
    expect(babaHutDestinations(g, 1, 0, 3)).toEqual([]);
  });

  it('Begone! can banish a Stealthed Evil in another region to its owner’s zone', async () => {
    const g = setup();
    const foreign = minion(g, 'Hidden Monster', 4, 2, 1, { region: 'void', subTypes: ['Monster'], stealth: true });
    foreign._ownerPid = 2;
    const nonEvil = minion(g, 'A mortal', 2, 2, 2, { subTypes: ['Mortal'] });
    await expect(runSpell(g, 1, { name: 'Begone!', spellCode: 'BEGONE' }, { kind: 'immediate' })).resolves.toBe(true);
    expect(g.board[2][4].units).not.toContain(foreign);
    expect(g.board[2][2].units).toContain(nonEvil);
    expect(g.banished[2]).toContainEqual(expect.objectContaining({ name: foreign.name }));
    expect(g.cemetery[2]).toEqual([]);
  });

  it.each([false, true])('Bane Widow kills without damage, but respects Ward=%s', async warded => {
    const g = setup(); site(g, 1, 1);
    const widow = minion(g, 'Bane Widow', 1, 1, 1);
    const victim = minion(g, 'Tufted Turtles', 1, 1, 2);
    if (warded) grantWard(victim, 1, g);
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(true);
      else if (req.kind === 'single') req.resolve(req.options.find(opt => opt.label.includes('Tufted Turtles'))!.value);
      else throw new Error(`Unexpected prompt: ${req.title}`);
    }, async () => {
      handleUnitSummoned(g, 1, widow, widow._srcCard);
      await vi.waitFor(() => expect(g.log.some(line => warded ? line.includes('Ward saves Tufted Turtles') : line.includes('Tufted Turtles is destroyed'))).toBe(true));
    });
    expect(g.board[1][1].units.includes(victim)).toBe(warded);
    expect(victim.damage).toBe(0);
  });
});
