import { describe, expect, it, vi } from 'vitest';
import {
  activateFourWaters, activateFowlBones, activateFrontierSettlers, availableMana, beginCastFromHand, beginTurnForTest,
  canSummonHere, constructedDeckWarnings,
  damageUnit, destroyArtifact, grantWard, isMinionDisabledHere, mapRowToCard, resolveForgottenTombGenesis,
  resolveFriskyRedSquirrelGenesis, resolvePendingPlayOnCell, runPlacedSiteGenesisForTest, startGameForTest, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Region, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER',
});
const spell = (name: string): Extract<Card, { kind: 'Spell' }> => ({
  id: name, kind: 'Spell', name, cost: 1, element: 'Water', threshold: {},
});
const site = (name: string): Extract<Card, { kind: 'Site' }> => ({ id: name, kind: 'Site', name, elements: ['Earth'] });
const minion = (name: string, id = name): Extract<Card, { kind: 'Unit' }> => ({
  id, kind: 'Unit', name, cost: 1, element: 'Earth', power: 3, threshold: {}, spellcaster: undefined,
});

function setup(): Game {
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 3;
  g.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { type: 'Site', id: `s${x},${y}`, name: 'Valley', isWater: false, controller: 1, elements: ['Earth'] };
  }
  return g;
}

function token(g: Game, name: string, pid: PlayerId, x: number, y: number, overrides: Partial<Token> = {}): Token {
  const u: Token = {
    id: name, name, player: pid, x, y, kind: 'Token', region: 'surface', element: 'Earth',
    tapped: false, damage: 0, carrying: [], power: 10, ...overrides,
  };
  g.board[y][x].units.push(u);
  return u;
}

function attach(g: Game, name: string, bearer: Token, physical?: Card) {
  const artifact: Artifact & { _srcCard?: Card } = {
    id: `artifact-${name}`, kind: 'Artifact', name, player: bearer.player, owner: bearer.player,
    x: 0, y: 0, region: 'surface', carriedBy: bearer.id, _srcCard: physical,
  };
  g.artifacts.push(artifact);
  bearer.carrying.push(artifact.id);
  return artifact;
}

const soldierNames = [
  'Foot Soldier (English)', 'Foot Soldier (Saracen)', 'Foot Soldier 1', 'Foot Soldier 2', 'Foot Soldier 3',
  'Foot Soldiers (English)', 'Foot Soldiers (Saracen)',
];
const frogNames = ['Frog', 'Frog (Blue)', 'Frog (Green)', 'Frog (Red)'];
describe('Phase 4: token and artifact lifecycle, site plays and Freeze', () => {
  it.each([...soldierNames, ...frogNames])('%s is a non-deck token face with its printed statistics', name => {
    const frog = name.startsWith('Frog');
    const mapped = mapRowToCard({ type: 'Minion', name, element: 'Air', cost: 7, attack: 9, defence: 9, rulesText: frog ? 'Submerge' : '' });
    expect(mapped).toMatchObject({ kind: 'Unit', _tokenCard: true, element: frog ? 'Water' : 'Earth',
      cost: 0, power: frog ? 0 : 1, subTypes: [frog ? 'Beast' : 'Mortal'], submerge: frog });
    expect(constructedDeckWarnings({ atlas: [], spellbook: [mapped!] })).toContain(
      `${name} is a token and cannot be included in a constructed deck or collection.`);
  });

  it('Guards produces Earth Mortal foot soldiers even for an Air Avatar', async () => {
    const g = setup();
    expect(await runSpell(g, 1, spell('Guards!'), { kind: 'immediate' })).toBe(true);
    const guards = g.board.flatMap(row => row.flatMap(cell => cell.units)).filter(u => u.name === 'Foot Soldier');
    expect(guards.length).toBeGreaterThan(0);
    expect(guards.every(unit => unit.element === 'Earth' && unit.power === 1 && unit.kind === 'Token' &&
      unit.subTypes?.includes('Mortal'))).toBe(true);
    damageUnit(g, guards[0], 2, { isDamage: true });
    expect(g.cemetery[1]).toEqual([]);
  });

  it.each([true, false])('Forge offers its optional payment and the Lance never goes to a cemetery (%s)', async accepted => {
    const g = setup();
    g.board[1][1].site!.name = 'Forge';
    const before = availableMana(g, 1);
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') {
        expect(req.pid).toBe(1);
        req.resolve(accepted);
      }
    }, async () => {
      runPlacedSiteGenesisForTest(g, 1, 1, 1, site('Forge'));
      await vi.waitFor(() => expect(g.log.some(line => line.startsWith(accepted ? 'Forge — conjured' : 'Forge — declined'))).toBe(true));
    });
    expect(availableMana(g, 1)).toBe(before - (accepted ? 1 : 0));
    if (accepted) {
      expect(g.artifacts[0]).toMatchObject({ name: 'Lance', _isToken: true, region: 'surface', carriedBy: null });
      destroyArtifact(g, g.artifacts[0]);
      expect(g.cemetery[1]).toEqual([]);
    } else expect(g.artifacts).toEqual([]);
  });

  it.each([true, false])('Forgotten Tomb can discard an exact minion or fail to find, and then privately orders the bottom (%s)', async discard => {
    const g = setup();
    const victim = minion('Hidden minion');
    const first = spell('Hidden spell');
    const rest = [spell('Hidden B'), spell('Hidden C'), spell('Hidden D')];
    const bottom = spell('Previously bottommost');
    g.decks[1].spellbook = [first, victim, ...rest, bottom];
    await withModalQueueForTest(req => {
      if (req.kind === 'single') {
        expect(req.pid).toBe(1);
        if (req.title.endsWith('Genesis')) req.resolve(discard ? victim.id : null);
        else req.resolve(req.options[req.options.length - 1].value);
      }
    }, () => resolveForgottenTombGenesis(g, 1));
    expect(g.decks[1].spellbook).toEqual([bottom, ...rest.slice().reverse(), ...(discard ? [] : [victim]), first]);
    expect(g.cemetery[1]).toEqual(discard ? [victim] : []);
    expect(g.log.join(' ')).not.toContain(first.name);
  });

  it('Fowl Bones consumes the exact Warded Skeleton and summons on a rival site', async () => {
    const g = setup();
    g.board[1][1].site!.controller = 2;
    const bird = { ...minion('Fowl Bones', 'physical-bird'), airborne: true };
    g.cemetery[1] = [bird];
    const skeleton = token(g, 'Skeleton', 1, 1, 1, { power: 1 });
    grantWard(skeleton, 1, g);
    const before = availableMana(g, 1);
    expect(await activateFowlBones(g, 1, skeleton.id)).toBe(true);
    expect(availableMana(g, 1)).toBe(before - 1);
    expect(g.cemetery[1]).toEqual([]);
    expect(g.board[1][1].units).toEqual([expect.objectContaining({ name: bird.name, _srcCard: bird, player: 1 })]);
  });

  it('Four Waters is a true sacrifice without tapping; only the bearer’s next Magic gets the discount and waiver', async () => {
    const g = setup();
    const other = token(g, 'Other caster', 1, 1, 2, { spellcaster: true });
    const bearer = token(g, 'Four Waters caster', 1, 1, 1, { spellcaster: true });
    const physical: Extract<Card, { kind: 'ArtifactCard' }> = { id: 'four-waters-card', kind: 'ArtifactCard', name: 'Four Waters of Paradise', cost: 2 };
    const artifact = attach(g, physical.name, bearer, physical);
    g.decks[1].spellbook = Array.from({ length: 5 }, (_, i) => spell(`Reward ${i}`));
    const before = availableMana(g, 1);
    expect(activateFourWaters(g, 1, bearer.id)).toBe(true);
    expect(bearer.tapped).toBe(false);
    expect(g.artifacts).not.toContain(artifact);
    expect(g.cemetery[1]).toContainEqual(physical);
    const normal = { ...spell('Research'), id: 'first-research', cost: 5, _exclusiveToUnitId: other.id };
    const discounted = { ...spell('Research'), id: 'second-research', cost: 5, threshold: { Air: 3 }, _exclusiveToUnitId: bearer.id };
    g.handSpells[1] = [normal, discounted];
    await withModalQueueForTest(req => { if (req.kind === 'confirm') req.resolve(true); }, async () => {
      await beginCastFromHand(g, 1, normal.id);
      expect(availableMana(g, 1)).toBe(before - 5);
      expect(g).toHaveProperty('_fourWaters.1.bearerId', bearer.id);
      await beginCastFromHand(g, 1, discounted.id);
      expect(availableMana(g, 1)).toBe(before - 6);
      expect(g).not.toHaveProperty('_fourWaters.1');
    });
  });

  it('Forsaken is limited to outer columns without permission to cast to enemy sites', () => {
    const g = setup();
    const forsaken = { ...minion('Forsaken'), voidwalk: true };
    g.board[1][0].site!.controller = 2;
    expect(canSummonHere(g, 1, 0, 1, 'surface', forsaken)).toBe(false);
    expect(canSummonHere(g, 1, 1, 1, 'surface', forsaken)).toBe(false);
    expect(canSummonHere(g, 1, g.width - 1, 1, 'surface', forsaken)).toBe(true);
    g.board[1][0].site = null;
    expect(canSummonHere(g, 1, 0, 1, 'void', forsaken)).toBe(true);
  });

  it.each([[false, 'underground'], [true, 'underwater']] as const)('Frisky Red Squirrel hides the actual carried artifact in %s terrain', async (water, depth) => {
    const g = setup();
    if (water) Object.assign(g.board[1][1].site!, { isWater: true, floodedByPid: 1 });
    const squirrel = token(g, 'Frisky Red Squirrel', 1, 1, 1);
    const bearer = token(g, 'Wielder', 2, 2, 1);
    const physical: Extract<Card, { kind: 'ArtifactCard' }> = { id: 'real-spear', kind: 'ArtifactCard', name: 'Test Spear', cost: 2 };
    const spear = attach(g, physical.name, bearer, physical);
    await resolveFriskyRedSquirrelGenesis(g, 1, squirrel.id);
    expect(spear).toMatchObject({ x: 1, y: 1, region: depth, player: null, owner: 2, _srcCard: physical, carriedBy: null });
    expect(bearer.carrying).toEqual([]);
    expect(g.board[1][1].artifacts).toEqual([spear]);
    expect(g.artifacts).toEqual([spear]);
  });

  it('Freeze disables one declared target until the caster controller’s next turn without tapping it', async () => {
    const g = setup();
    const caster = token(g, 'Nearby wizard', 1, 0, 0, { spellcaster: true });
    const decoy = token(g, 'Other foe', 2, 1, 0);
    const target = token(g, 'Chosen foe', 2, 1, 0);
    await withModalQueueForTest(req => {
      if (req.kind === 'single') req.resolve(req.options.find(opt => opt.value === target.id)!.value);
    }, async () => expect(await runSpell(g, 1, spell('Freeze'), { kind: 'click', x: 1, y: 0, casterId: caster.id })).toBe(true));
    expect(isMinionDisabledHere(g, decoy)).toBe(false);
    expect(isMinionDisabledHere(g, target)).toBe(true);
    expect(target.tapped).toBe(false);
    expect(target.skipUntapOnce).toBeUndefined();
    g.turn = 2; g.turnNumber = 4;
    beginTurnForTest(g);
    expect(isMinionDisabledHere(g, target)).toBe(true);
    g.turn = 1; g.turnNumber = 5;
    beginTurnForTest(g);
    expect(isMinionDisabledHere(g, target)).toBe(false);
  });

  it('an enemy Ward breaks instead of applying Freeze', async () => {
    const g = setup();
    const caster = token(g, 'Wizard', 1, 1, 1, { spellcaster: true });
    const enemy = token(g, 'Warded enemy', 2, 2, 1);
    grantWard(enemy, 2, g);
    expect(await runSpell(g, 1, spell('Freeze'), { kind: 'click', x: 2, y: 1, casterId: caster.id })).toBe(true);
    expect(enemy).not.toHaveProperty('_ward');
    expect(isMinionDisabledHere(g, enemy)).toBe(false);
  });

  it('does not announce or consume Freeze on an out-of-range clicked tile', async () => {
    const g = setup();
    const far = token(g, 'Distant enemy', 2, 0, 0);
    const card = spell('Freeze');
    g.handSpells[1].push(card);
    const mana = availableMana(g, 1);
    await withModalQueueForTest(req => { throw new Error(`Illegal target reached ${req.title}`); }, async () => {
      await beginCastFromHand(g, 1, card.id);
      await resolvePendingPlayOnCell(g, far.x, far.y);
    });
    expect(g.handSpells[1]).toEqual([card]);
    expect(availableMana(g, 1)).toBe(mana);
    expect(isMinionDisabledHere(g, far)).toBe(false);
  });

  it('chooses how many of the four Frog tokens enter each depth of an allied water site', async () => {
    const g = setup();
    Object.assign(g.board[1][1].site!, { isWater: true, floodedByPid: 1 });
    await withModalQueueForTest(req => {
      if (req.kind === 'single') req.resolve(1);
    }, async () => expect(await runSpell(g, 1, spell('Four Fat Frogs'), { kind: 'click', x: 1, y: 1 })).toBe(true));
    const frogs = g.board[1][1].units.filter(unit => unit.name === 'Frog');
    expect(frogs.map(unit => unit.region)).toEqual<Region[]>(['surface', 'underwater', 'underwater', 'underwater']);
    expect(frogs.every(unit => unit.power === 0 && unit.element === 'Water')).toBe(true);
  });

  it('Frontier Settlers taps before revealing and plays the exact top Atlas site next to an enemy site', async () => {
    const g = setup();
    for (const row of g.board) for (const cell of row) if (cell.site) cell.site.controller = 2;
    const scout = token(g, 'Frontier Settlers', 1, 1, 1);
    g.board[1][0].site = null;
    g.board[0][1].site = null;
    const top = site('First Atlas card');
    const remaining = site('Second Atlas card');
    g.decks[1].atlas = [top, remaining];
    await withModalQueueForTest(req => {
      if (req.kind === 'single') {
        expect(scout.tapped).toBe(true);
        expect(g.decks[1].atlas[0]).toBe(top);
        req.resolve('0,1');
      }
    }, async () => expect(await activateFrontierSettlers(g, 1, scout.id)).toBe(true));
    expect(g.board[1][0].site).toMatchObject({ controller: 1, _srcCard: top });
    expect(g.decks[1].atlas).toEqual([remaining]);
    expect(scout).toMatchObject({ x: 0, y: 1, tapped: true, _frontierSettlersSpent: true });
    scout.tapped = false;
    expect(await activateFrontierSettlers(g, 1, scout.id)).toBe(false);
  });

  it('uses average split power against a Fourberie Knot bearer rather than the attacker’s strike number', () => {
    const g = setup();
    const bearer = token(g, 'Bearer', 1, 1, 1);
    attach(g, 'Fourberie Knot', bearer);
    const weakAttack = token(g, 'High defense', 2, 1, 1, { atk: 3, def: 5 });
    const lowDefense = token(g, 'High attack', 2, 1, 1, { atk: 5, def: 1 });
    damageUnit(g, bearer, 3, { sourceUnit: weakAttack, isDamage: true });
    expect(bearer.damage).toBe(0);
    damageUnit(g, bearer, 5, { sourceUnit: lowDefense, isDamage: true });
    expect(bearer.damage).toBe(5);
  });
});
