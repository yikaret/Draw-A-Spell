import { describe, expect, it } from 'vitest';
import {
  damageUnit, handleUnitSummoned, moveAlongBasicMovementPath, moveUnitTo, resolveRemainingMinionGenesis,
  resolveSlide, startGameForTest, withBlazeMovementStops, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Fire', life: 20, power: 1 });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.turn = 1; g.turnNumber = 1; g.phase = 'Main'; g.viewRegion = 'surface';
  g.firstTurnSiteLock = { 1: false, 2: false };
  Object.assign(g, { _lastCasterId: 'AVATAR' });
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    g.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}

function minion(g: Game, name: string, x: number, y: number, props: Partial<Token> = {}): Token {
  const unit: Token = {
    id: name, kind: 'Token', name, element: 'Earth', player: 2, x, y, region: 'surface',
    power: 30, atk: 30, def: 30, damage: 0, tapped: false, carrying: [], summonedThisTurn: false, ...props,
  };
  const source: Extract<Card, { kind: 'Unit' }> = {
    id: `card-${name}`, kind: 'Unit', name, element: 'Earth', cost: 1, threshold: {}, spellcaster: undefined,
    power: unit.power, atk: unit.atk, def: unit.def, size2x2: unit.size2x2,
  };
  Object.assign(unit, { _srcCard: source, _ownerPid: unit.player });
  g.board[y][x].units.push(unit);
  if (unit.size2x2 || name === 'Megamoeba') handleUnitSummoned(g, unit.player, unit, source);
  return unit;
}

async function ignite(g: Game, bearer: Token) {
  expect(await runSpell(g, 1, { name: 'Blaze' }, { kind: 'click', x: bearer.x, y: bearer.y })).toBe(true);
  expect(g.log.some(line => line.startsWith(`${bearer.name} ignites with Blaze`))).toBe(true);
}

describe('printed damage grids', () => {
  it('Major Explosion hits 7 / 5 / 3, sums all four Giant locations, and stays in the caster’s region', async () => {
    const g = setup();
    const center = minion(g, 'Center', 2, 2);
    const edge = minion(g, 'Edge', 1, 2);
    const corner = minion(g, 'Corner', 1, 1);
    const underground = minion(g, 'Under center', 2, 2, { region: 'underground' });
    const giant = minion(g, 'Mountain Giant', 2, 1, { size2x2: true });

    await runSpell(g, 1, { name: 'Major Explosion' }, { kind: 'click', x: 2, y: 2 });
    expect([center.damage, edge.damage, corner.damage, underground.damage, giant.damage]).toEqual([7, 5, 3, 0, 20]);
  });

  it('Major Explosion measures two cardinal steps, not two diagonals', async () => {
    const g = setup();
    const remote = minion(g, 'Remote', 4, 1);
    await runSpell(g, 1, { name: 'Major Explosion' }, { kind: 'click', x: 4, y: 1 });
    expect(remote.damage).toBe(0);
  });

  it('King Krakalak sums multiple covered Giant locations without hitting itself or other regions', () => {
    const g = setup();
    const king = minion(g, 'King Krakalak', 1, 1, { player: 1 });
    const giant = minion(g, 'Mountain Giant', 2, 1, { size2x2: true });
    const underground = minion(g, 'Under center', 1, 1, { region: 'underground' });
    resolveRemainingMinionGenesis(g, king);
    expect(g.board[1][1].site?.rubble).toBe(true);
    expect([king.damage, giant.damage, underground.damage]).toEqual([0, 6, 0]);
  });
});

describe('Blaze trail', () => {
  it('waits for the stop, hits a revisited location only once, and starts a fresh trail on the next move', async () => {
    const g = setup();
    const bearer = minion(g, 'Blazing mover', 1, 1, { player: 1 });
    const witness = minion(g, 'Witness', 1, 1);
    const other = minion(g, 'Other witness', 2, 1);
    await ignite(g, bearer);

    withBlazeMovementStops(g, () => {
      expect(moveUnitTo(g, bearer, 2, 1, 'surface')).toBe(true);
      expect(moveUnitTo(g, bearer, 1, 1, 'surface')).toBe(true);
      expect(moveUnitTo(g, bearer, 1, 2, 'surface')).toBe(true);
      expect([witness.damage, other.damage]).toEqual([0, 0]);
    });
    expect([witness.damage, other.damage]).toEqual([2, 2]);

    expect(moveUnitTo(g, bearer, 1, 1, 'surface')).toBe(true);
    expect(moveUnitTo(g, bearer, 1, 2, 'surface')).toBe(true);
    expect(witness.damage).toBe(4);
  });

  it('uses one trail for a full basic movement path and applies Magic protection', async () => {
    const g = setup();
    const bearer = minion(g, 'Blazing mover', 1, 1, { player: 1 });
    const protectedAlly = minion(g, 'Protected witness', 1, 1);
    const ordinary = minion(g, 'Ordinary witness', 2, 1);
    g.board[1][0].site!.name = 'Humming Hummocks'; g.board[1][0].site!.controller = 2;
    Object.assign(g, { _hummingHummocksEffects: [{ sourceSiteId: 'site-0-1', x: 0, y: 1, pid: 2, appliedTurn: 1 }] });
    damageUnit(g, protectedAlly, 2, { sourceMagic: true });
    expect(protectedAlly.damage).toBe(0);
    await ignite(g, bearer);

    expect(moveAlongBasicMovementPath(g, bearer, { x: 3, y: 1, region: 'surface' }).reached).toBe(true);
    expect([protectedAlly.damage, ordinary.damage]).toEqual([0, 2]);
    expect(g.log.filter(line => line.includes('trail resolves at the stop'))).toHaveLength(1);
  });

  it('does not scorch locations that an oversized mover still occupies', async () => {
    const g = setup();
    const giant = minion(g, 'Mountain Giant', 1, 1, { player: 1, size2x2: true });
    const departed = minion(g, 'Departed', 1, 2);
    const shared = minion(g, 'Still occupied', 2, 2);
    await ignite(g, giant);

    expect(moveUnitTo(g, giant, 2, 1, 'surface')).toBe(true);
    expect([departed.damage, shared.damage]).toEqual([2, 0]);
    expect(giant.damage).toBe(0);
  });

  it('Megamoeba does not leave a trail when growing into a new location', async () => {
    const g = setup();
    const amoeba = minion(g, 'Megamoeba', 1, 1, { player: 1 });
    const witness = minion(g, 'Witness', 1, 1);
    await ignite(g, amoeba);
    expect(moveUnitTo(g, amoeba, 2, 1, 'surface')).toBe(true);
    expect(witness.damage).toBe(0);
  });

  it('resolves a forced trail if the mover dies on entry, without scorching its death location', async () => {
    const g = setup();
    const bearer = minion(g, 'Blazing mover', 1, 1, { player: 1 });
    const witness = minion(g, 'Witness', 1, 1);
    const bystander = minion(g, 'Bystander', 2, 1);
    g.board[1][2].site!.name = 'Bottomless Pit';
    g.decks[1].spellbook.push({ id: 'cantrip', kind: 'Spell', name: 'Cantrip', element: 'Air', cost: 1, threshold: {} });
    await ignite(g, bearer);
    expect(resolveSlide(g, 1, bearer.id, 'E')).toBe(true);
    expect(g.board[1][2].units.some(u => u.id === bearer.id)).toBe(false);
    expect([witness.damage, bystander.damage]).toEqual([2, 0]);
  });
});
