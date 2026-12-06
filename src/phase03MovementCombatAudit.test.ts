import { expect, it, vi } from 'vitest';
import {
  damageUnit, fight, grantWard, handleUnitSummoned, moveUnitTo, neighborsFor, resolveMoveAndAttack,
  runPlacedSiteGenesisForTest, shootCustomProjectile, startGameForTest, strikeDamagePlus, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20,
});

function board() {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 4; g.firstTurnSiteLock = { 1: false, 2: false };
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: `s-${x}-${y}`, type: 'Site', name: 'Land', controller: 1, elements: ['Earth'], isWater: false };
  }));
  return g;
}

function add(g: Game, name: string, x: number, y: number, overrides: Partial<Token> = {}) {
  const unit: Token = {
    id: `${name}-${x}-${y}`, name, kind: 'Token', x, y, region: 'surface', player: 1,
    element: 'Earth', power: 2, def: 10, damage: 0, tapped: false, carrying: [], ...overrides,
  };
  g.board[y][x].units.push(unit);
  return unit;
}

function entry(g: Game, unit: Token) {
  const card: Extract<Card, { kind: 'Unit' }> = {
    id: `card-${unit.id}`, name: unit.name, kind: 'Unit', element: unit.element,
    cost: 0, threshold: {}, power: unit.power, spellcaster: unit.spellcaster, subTypes: unit.subTypes,
  };
  handleUnitSummoned(g, unit.player, unit, card);
  return card;
}

function site(name: string): Extract<Card, { kind: 'Site' }> {
  return { id: name, name, kind: 'Site', elements: ['Earth'] };
}

it('lets projectiles fly over Crawler only while its printed ability is active', async () => {
  const g = board();
  const crawler = add(g, 'Crawler', 1, 1, { player: 2 });
  const behind = add(g, 'Behind', 2, 1, { player: 2 });
  const from = { x: 0, y: 1, region: 'surface' } as const;
  await shootCustomProjectile(g, from, 'E', 2);
  expect(crawler.damage).toBe(0);
  expect(behind.damage).toBe(2);
  Object.assign(g, { _tempSilencedUnits: { [crawler.id]: g.turnNumber } });
  await shootCustomProjectile(g, from, 'E', 2);
  expect(crawler.damage).toBe(2);
  expect(behind.damage).toBe(2);
});

it('Crawling Congregation shields a same-region adjacent ally, not a diagonal or a disabled source', async () => {
  const g = board();
  const ally = add(g, 'Target', 1, 1, { player: 2 });
  const congregation = add(g, 'Crawling Congregation', 2, 0, { player: 2 });
  const behind = add(g, 'Behind', 3, 1, { player: 1 });
  const from = { x: 0, y: 1, region: 'surface' } as const;
  await shootCustomProjectile(g, from, 'E', 2);
  expect(ally.damage).toBe(2);
  expect(moveUnitTo(g, congregation, 1, 0, 'surface')).toBe(true);
  await shootCustomProjectile(g, from, 'E', 2);
  expect(ally.damage).toBe(2);
  expect(behind.damage).toBe(2);
  Object.assign(congregation, { _frozenHorrorDisabledUntilPid: 2 });
  await shootCustomProjectile(g, from, 'E', 2);
  expect(ally.damage).toBe(4);
});

it.each([
  [['A', 'B', 'C', 'D', 'E'], ['D', 'B', 'A'], ['C', 'E', 'D', 'B', 'A']],
  [['A', 'B', 'C'], ['C', 'A'], ['C', 'A', 'B']],
] as const)('Crossroads orders the looked-at Atlas cards privately (%j)', async (initial, picks, expected) => {
  const g = board();
  g.decks[1].atlas = initial.map(site);
  g.board[1][1].site!.name = 'Crossroads';
  const choices = [...picks];
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error('Expected a private Crossroads choice');
    expect(req.pid).toBe(1);
    expect(req.allowCancel).toBe(false);
    expect(g.decks[1].atlas.map(card => card.id)).toEqual(initial);
    req.resolve(choices.shift());
  }, async () => {
    runPlacedSiteGenesisForTest(g, 1, 1, 1, site('Crossroads'));
    await vi.waitFor(() => expect(g.decks[1].atlas.map(card => card.id)).toEqual(expected));
  });
  expect(g.handAtlas[1]).toEqual([]);
  expect(g.log[0]).toMatch(/^Crossroads — moved 3 site/);
});

it('Crown of the Victor remembers a real minion kill that happened before equipping', () => {
  const g = board();
  const winner = add(g, 'Victor', 1, 1);
  const victim = add(g, 'Victim', 1, 1, { player: 2, power: 1, def: 1 });
  const uncredited = add(g, 'Uncredited', 2, 1);
  const environmentalVictim = add(g, 'Prey', 2, 1, { player: 2, power: 1, def: 1 });
  damageUnit(g, victim, 2, { sourceUnit: winner, isRangedStrike: false });
  damageUnit(g, environmentalVictim, 2, { sourceSite: g.board[1][2].site!, isDamage: true });
  for (const unit of [winner, uncredited]) {
    const crown: Artifact = { id: `crown-${unit.id}`, name: 'Crown of the Victor', kind: 'Artifact',
      player: 1, owner: 1, x: unit.x, y: unit.y, region: 'surface', carriedBy: unit.id };
    g.artifacts.push(crown);
    unit.carrying.push(crown.id);
  }
  expect(strikeDamagePlus(g, winner)).toBe(5);
  expect(strikeDamagePlus(g, uncredited)).toBe(2);
});

it('Dark Alley recognizes the first subsurface summon, even if the entrant itself is Silenced', () => {
  const g = board();
  g.board[1][1].site!.name = 'Dark Alley';
  const first = add(g, 'Burrower', 1, 1, { region: 'underground', burrowing: true });
  Object.assign(g, { _tempSilencedUnits: { [first.id]: g.turnNumber } });
  entry(g, first);
  expect(first.stealth).toBe(true);
  const second = add(g, 'Surface intruder', 0, 1);
  expect(moveUnitTo(g, second, 1, 1, 'surface')).toBe(true);
  expect(second.stealth).not.toBe(true);
});

it('Death Dealer destroys other minions in every region without converting destruction to damage', () => {
  const g = board();
  const dealer = add(g, 'Death Dealer', 1, 1);
  const turtle = add(g, 'Tufted Turtles', 1, 1, { player: 2 });
  const burrowed = add(g, 'Below', 3, 1, { burrowing: true, region: 'underground' });
  const protectedAlly = add(g, 'Warded Ally', 0, 1);
  grantWard(protectedAlly);
  entry(g, dealer);
  expect(g.board[1][1].units).toEqual([dealer]);
  expect(g.board[1][3].units).not.toContain(burrowed);
  expect(g.board[1][0].units).toContain(protectedAlly);
  expect(g.log.join('\n')).toContain('Ward saves Warded Ally');
  expect(turtle.damage).toBe(0);
  expect(g.avatars[1].life).toBe(20);
  expect(g.avatars[2].life).toBe(20);
});

it('Death Knights buff one another and other nearby Undead only while enabled', () => {
  const g = board();
  const first = add(g, 'Death Knight', 1, 1, { subTypes: ['Undead'] });
  const second = add(g, 'Death Knight', 2, 2, { subTypes: ['Undead'] });
  const enemy = add(g, 'Enemy Undead', 2, 1, { subTypes: ['Undead'], player: 2 });
  const below = add(g, 'Below', 1, 1, { subTypes: ['Undead'], region: 'underground' });
  expect([first, second, enemy, below].map(unit => strikeDamagePlus(g, unit))).toEqual([3, 3, 2, 2]);
  Object.assign(g, { _tempSilencedUnits: { [second.id]: g.turnNumber } });
  expect(strikeDamagePlus(g, first)).toBe(2);
  expect(strikeDamagePlus(g, second)).toBe(3);
});

it('Dalcean Phalanx can take successive forward steps and can move laterally when Silenced', async () => {
  const g = board();
  const phalanx = add(g, 'Dalcean Phalanx', 1, 3, { movementPlus: 1 });
  expect(neighborsFor(phalanx, g)).toEqual(expect.arrayContaining([expect.objectContaining({ x: 1, y: 1 })]));
  expect(neighborsFor(phalanx, g).some(loc => loc.x !== 1)).toBe(false);
  await resolveMoveAndAttack(g, 1, phalanx.id, { x: 1, y: 1, region: 'surface' }, { skipAttack: true });
  expect({ x: phalanx.x, y: phalanx.y }).toEqual({ x: 1, y: 1 });
  Object.assign(g, { _tempSilencedUnits: { [phalanx.id]: g.turnNumber } });
  expect(neighborsFor(phalanx, g).some(loc => loc.x === 0 && loc.y === 1)).toBe(true);
});

it('Daperyll Vampire heals only actual unit strike damage, including a ranged strike and not Ward', () => {
  const g = board();
  g.avatars[1].life = 10;
  const vampire = add(g, 'Daperyll Vampire', 1, 1);
  const victim = add(g, 'Warded prey', 1, 1, { player: 2, power: 0 });
  grantWard(victim);
  fight(g, vampire, [victim], true);
  expect(victim.damage).toBe(0);
  expect(g.avatars[1].life).toBe(10);
  damageUnit(g, victim, 2, { sourceUnit: vampire, isRangedStrike: true });
  expect(g.avatars[1].life).toBe(12);
  damageUnit(g, victim, 2, { sourceUnit: vampire, isDamage: true });
  expect(g.avatars[1].life).toBe(12);
  Object.assign(g, { _tempSilencedUnits: { [vampire.id]: g.turnNumber } });
  damageUnit(g, victim, 2, { sourceUnit: vampire, isRangedStrike: true });
  expect(g.avatars[1].life).toBe(12);
});

it('Day of Judgment requires a complete six-square cross and hits all regions after banishment', async () => {
  const g = board();
  const spell = { name: 'Day of Judgment', spellCode: 'DAY_OF_JUDGMENT' };
  const center = add(g, 'Center', 2, 1, { region: 'underground', burrowing: true });
  const stem = add(g, 'Long arm', 4, 1, { player: 2, region: 'void', voidwalk: true });
  g.board[1][4].site = null;
  const evil = add(g, 'Monster', 3, 1, { subTypes: ['Monster'], player: 2 });
  const card = entry(g, evil);
  const corner = add(g, 'Corner', 0, 0, { player: 2 });
  expect(await runSpell(g, 1, spell, { kind: 'click', x: 0, y: 0 })).toBe(false);
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error('Expected cross orientation');
    expect(req.options.map(option => option.value)).toContain('E');
    expect(req.options.map(option => option.value)).not.toContain('N');
    req.resolve('E');
  }, async () => expect(await runSpell(g, 1, spell, { kind: 'click', x: 2, y: 1 })).toBe(true));
  expect(center.damage).toBe(7);
  expect(stem.damage).toBe(3);
  expect(corner.damage).toBe(0);
  expect(evil.damage).toBe(0);
  expect(g.banished[2].map(entry => entry.id)).toContain(card.id);
});

it.each([false, true])('Crown Prince returns as the same physical card to its owner (Saintweald: %s)', (saintweald) => {
  const g = board();
  if (saintweald) g.board[1][1].site!.name = 'Saintweald';
  add(g, 'Mortal fellow', 0, 1, { subTypes: ['Mortal'], player: 1 });
  const prince = add(g, 'Crown Prince', 1, 1, { subTypes: ['Mortal'], player: 1 });
  Object.assign(prince, { _ownerPid: 2 });
  const card = entry(g, prince);
  if (!saintweald) damageUnit(g, prince, 20);
  expect(g.handSpells[2].map(entry => entry.id)).toEqual([card.id]);
  expect(g.handSpells[1]).toEqual([]);
  expect(g.cemetery[2].map(entry => entry.id)).not.toContain(card.id);
  expect(g.board[1][1].units).not.toContain(prince);
});

it.each([true, false])('Dame Britomart either summons the selected Mortal or actually strikes the site (%s)', async (summon) => {
  const g = board();
  g.board[2][2].site!.controller = 2;
  const dame = add(g, 'Dame Britomart', 2, 3);
  const first: Extract<Card, { kind: 'Unit' }> = {
    id: 'm1', kind: 'Unit', name: 'First Mortal', element: 'Earth', subTypes: ['Mortal'],
    cost: 5, power: 3, threshold: { Earth: 3 }, spellcaster: false,
  };
  const chosen = { ...first, id: 'm2', name: 'Second Mortal', spellcaster: true };
  g.cemetery[1].push(first, chosen);
  await withModalQueueForTest(req => {
    if (req.kind === 'single' && req.title === 'Dame Britomart') {
      expect(req.pid).toBe(1);
      req.resolve(summon ? chosen.id : null);
    } else if (req.kind === 'single' && req.title.endsWith('Choose Attack')) {
      req.resolve(req.options.find(opt => opt.label.includes('Attack Site'))?.value ?? null);
    } else if (req.kind === 'multi' && req.title === 'Defend') req.resolve([]);
    else if (req.kind === 'confirm') req.resolve(true);
    else throw new Error(`Unexpected prompt ${req.title}`);
  }, () => resolveMoveAndAttack(g, 1, dame.id, { x: 2, y: 2, region: 'surface' }));
  expect(g.avatars[2].life).toBe(summon ? 20 : 18);
  expect(g.cemetery[1]).toEqual(summon ? [first] : [first, chosen]);
  const summoned = g.board[2][2].units.find(unit => unit.name === chosen.name);
  if (summon) expect(summoned).toMatchObject({ spellcaster: true, _srcCard: { id: chosen.id } });
  else expect(summoned).toBeUndefined();
});
