import { describe, expect, it } from 'vitest';
import {
  activateFarEastAssassin, availableMana, beginCastFromHand, damageUnit, fenvaleMuseTrigger, grantWard, handleUnitSummoned, neighborsFor,
  resolveFeyChangelingGenesis, resolvePendingPlayOnCell, startGameForTest, strikeDamagePlus, unitAbilityValueNow, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { trackAuraSourceCard } from './aura.helpers';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
});
const magic = (name: string): Extract<Card, { kind: 'Spell' }> => ({
  id: `spell-${name}`, kind: 'Spell', name, element: 'Air', cost: 2, threshold: {},
});

function setup() {
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    g.board[y][x].site = { id: `site-${x}-${y}`, name: 'Valley', type: 'Site', elements: ['Earth'], controller: 1, isWater: false };
  }
  return g;
}

function unit(g: Game, name: string, x: number, y: number, opts: Partial<Token> = {}) {
  const source: Extract<Card, { kind: 'Unit' }> = {
    id: `source-${name}`, name, kind: 'Unit', element: opts.element ?? 'Earth', power: 8, cost: 2, threshold: {}, spellcaster: undefined,
    subTypes: opts.subTypes,
  };
  const token: Token & { _srcCard: typeof source; _ownerPid?: 1 | 2 } = {
    id: name, name, x, y, player: 1, kind: 'Token', region: 'surface', element: source.element, power: 8,
    tapped: false, carrying: [], damage: 0, ...opts, _srcCard: source,
  };
  g.board[y][x].units.push(token);
  return token;
}

describe('Phase 4: banishment and movement Magic', () => {
  it('Exhume unburrows loose and carried artifacts and does not leave physical Skeleton cards behind', async () => {
    const g = setup();
    const buried = unit(g, 'Buried bearer', 1, 1, { region: 'underground', burrowing: true });
    const loose: Artifact = { id: 'loose', kind: 'Artifact', name: 'Loose Relic', owner: 2, player: null,
      x: 1, y: 1, region: 'underground', carriedBy: null };
    const carried: Artifact = { ...loose, id: 'carried', player: 1, carriedBy: buried.id };
    g.artifacts.push(loose, carried);
    g.board[1][1].artifacts.push(loose);
    buried.carrying.push(carried.id);
    expect(await runSpell(g, 1, magic('Exhume'), { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(buried.region).toBe('surface');
    expect(loose.region).toBe('surface');
    expect(carried).toMatchObject({ region: 'surface', carriedBy: buried.id });
    const skeletons = g.board[1][1].units.filter(u => u.name === 'Skeleton');
    expect(skeletons).toHaveLength(2);
    for (const skeleton of skeletons) damageUnit(g, skeleton, 10, { isDamage: true });
    expect(g.cemetery[1]).toEqual([]);
  });

  it('Exhume rejects water before payment and Ward protects an enemy land site', async () => {
    const g = setup();
    Object.assign(g.board[1][1].site!, { isWater: true, floodedByPid: 1 });
    const card = magic('Exhume');
    g.handSpells[1].push(card);
    const mana = availableMana(g, 1);
    await withModalQueueForTest(req => { throw new Error(`Unexpected ${req.title}`); }, async () => {
      await beginCastFromHand(g, 1, card.id);
      await resolvePendingPlayOnCell(g, 1, 1);
    });
    expect(g.handSpells[1]).toContain(card);
    expect(availableMana(g, 1)).toBe(mana);
    const site = g.board[1][2].site!;
    site.controller = 2;
    grantWard(site, 1, g);
    const buried = unit(g, 'Buried foe', 2, 1, { region: 'underground', burrowing: true, player: 2 });
    expect(await runSpell(g, 1, card, { kind: 'click', x: 2, y: 1 })).toBe(true);
    expect(buried.region).toBe('underground');
    expect(g.board[1][2].units).toEqual([buried]);
  });

  it('Exorcism respects two legal steps and banishes warded occupants without treating them as destroyed', async () => {
    const g = setup();
    const caster = unit(g, 'Caster', 0, 0, { spellcaster: true });
    const demon = unit(g, 'Warded undead', 1, 1, { subTypes: ['Undead'], player: 2 });
    const innocent = unit(g, 'Innocent', 1, 1, { subTypes: ['Mortal'], player: 2 });
    const subsurface = unit(g, 'Buried undead', 1, 1, { subTypes: ['Undead'], player: 2, region: 'underground', burrowing: true });
    grantWard(demon, 1, g);
    g.board[0][1].site = null;
    g.board[1][0].site = null;
    expect(await runSpell(g, 1, magic('Exorcism'), { kind: 'click', x: 1, y: 1, casterId: caster.id })).toBe(false);
    expect(g.banished[2]).toEqual([]);
    g.board[1][0].site = { id: 'bridge', name: 'Valley', type: 'Site', elements: ['Earth'], controller: 1, isWater: false };
    expect(await runSpell(g, 1, magic('Exorcism'), { kind: 'click', x: 1, y: 1, casterId: caster.id })).toBe(true);
    expect(g.banished[2]).toEqual([demon._srcCard]);
    expect(g.cemetery[2]).toEqual([]);
    expect(g.board[1][1].units).toEqual([innocent, subsurface]);
  });

  it('Extinguish banishes Fire minions at both depths and the original Fire aura, not a Water aura with a fiery name', async () => {
    const g = setup();
    const caster = unit(g, 'Caster', 0, 0, { spellcaster: true });
    const resident = unit(g, 'Surface Flame', 1, 1, { player: 2, element: 'Fire' });
    const below = unit(g, 'Buried Flame', 1, 1, { player: 2, element: 'Fire', region: 'underground', burrowing: true });
    const other = unit(g, 'Earthen', 1, 1, { player: 2 });
    const card: Extract<Card, { kind: 'AuraCard' }> = {
      id: 'original-fire-aura', name: 'Wildfire', kind: 'AuraCard', element: 'Fire', threshold: {}, cost: 1,
    };
    const flame: Game['auras'][number] = { id: 'fire-aura', kind: 'Aura', player: 2, name: card.name, element: 'Fire',
      shape: '2x2', anchor: { x: 1, y: 1 }, threshold: {}, cost: 1 };
    const decoy: Game['auras'][number] = { ...flame, id: 'water-aura', name: 'Fire-titled decoy', element: 'Water' };
    g.auras.push(flame, decoy);
    g.board[1][1].auraIds.push(flame.id, decoy.id);
    g.board[2][2].auraIds.push(flame.id);
    trackAuraSourceCard(g, flame, 1, card);
    expect(await runSpell(g, 1, magic('Extinguish'), { kind: 'click', x: 1, y: 1, casterId: caster.id })).toBe(true);
    expect(g.banished[1]).toEqual([card]);
    expect(g.banished[2]).toEqual([resident._srcCard, below._srcCard]);
    expect(g.cemetery).toEqual({ 1: [], 2: [] });
    expect(g.auras).toEqual([decoy]);
    expect(g.board[2][2].auraIds).toEqual([]);
    expect(g.board[1][1].units).toEqual([other]);
  });

  it('Fade can choose across regions and permits an Atlas draw at an enemy site', async () => {
    const g = setup();
    const surface = unit(g, 'Ally at home', 1, 1);
    const buried = unit(g, 'Ally beneath enemy', 2, 1, { region: 'underground', burrowing: true });
    g.board[1][2].site!.controller = 2;
    const site: Extract<Card, { kind: 'Site' }> = { id: 'drawn-site', kind: 'Site', name: 'New site', elements: ['Water'] };
    g.decks[1].atlas = [site];
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected ${req.title}`);
      req.resolve(req.title === 'Fade' ? buried.id : req.options.find(opt => opt.label.includes('Atlas'))!.value);
    }, () => runSpell(g, 1, magic('Fade'), { kind: 'immediate' }));
    expect(buried.stealth).toBe(true);
    expect(surface.stealth).not.toBe(true);
    expect(g.handAtlas[1]).toEqual([site]);
  });

  it('Fatality selects a wounded unit and destroys it rather than dealing preventable damage', async () => {
    const g = setup();
    const decoy = unit(g, 'Unwounded decoy', 1, 1, { player: 2 });
    const first = unit(g, 'Other wounded', 1, 1, { player: 2, damage: 1 });
    const turtles = unit(g, 'Tufted Turtles', 1, 1, { player: 2, damage: 1 });
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected ${req.title}`);
      expect(req.options.map(opt => opt.value)).toEqual([first.id, turtles.id]);
      req.resolve(turtles.id);
    }, () => runSpell(g, 1, magic('Fatality'), { kind: 'click', x: 1, y: 1 }));
    expect(g.board[1][1].units).toEqual([decoy, first]);
    expect(g.cemetery[2]).toEqual([turtles._srcCard]);
    expect(g.log.join()).not.toContain('retreat into their shells');
  });

  it('Feast for Crows declares without revealing a hidden name and searches only accessible zones', async () => {
    const g = setup();
    const named = magic('Named spell');
    const handCopy = { ...named, id: 'hand-copy' };
    const graveCopy = { ...named, id: 'grave-copy' };
    const beyondHaystack = { ...named, id: 'past-top-three' };
    g.handSpells[2] = [handCopy];
    g.cemetery[2] = [graveCopy];
    g.decks[2].spellbook = [magic('Secret top'), named, magic('Third'), beyondHaystack];
    for (let x = 0; x < 3; x++) g.board[0][x].site!.controller = 2;
    Object.assign(g.board[0][0].site!, {
      name: 'Wormelow Tump', text: '(E)(E)(E) — Opponents can’t affect cards in your cemetery.',
    });
    g.board[0][1].site!.name = 'Haystack';
    await withModalQueueForTest(req => {
      if (req.kind !== 'input') throw new Error(`Unexpected ${req.title}`);
      expect(req.defaultValue ?? '').toBe('');
      req.resolve(named.name);
    }, () => runSpell(g, 1, magic('Feast for Crows'), { kind: 'immediate' }));
    expect(g.banished[2]).toEqual([handCopy, named]);
    expect(g.decks[2].spellbook).toContainEqual(beyondHaystack);
    expect(g.cemetery[2]).toEqual([graveCopy]);
  });
});

describe('Phase 4: choices, passive cards and printed protections', () => {
  it('Evil Presence grants Charge through recipient Silence and returns the tracked physical aura to its owner', () => {
    const g = setup();
    const spirit = unit(g, 'New spirit', 1, 1, { subTypes: ['Spirit'], summonedThisTurn: true });
    (g as any)._tempSilencedUnits = { [spirit.id]: g.turnNumber };
    const card: Extract<Card, { kind: 'AuraCard' }> = { id: 'original-aura', name: 'Evil Presence', kind: 'AuraCard', element: 'Earth', cost: 1, threshold: {} };
    const aura: Game['auras'][number] = { id: 'realm-aura', name: card.name, kind: 'Aura', element: 'Earth', cost: 1,
      threshold: {}, player: 1, shape: '2x2', anchor: { x: 1, y: 1 }, sourceCardId: card.id };
    g.auras.push(aura);
    g.board[1][1].auraIds.push(aura.id);
    const decoy = { ...card, id: 'existing-cemetery-copy' };
    g.cemetery[1].push(decoy);
    trackAuraSourceCard(g, aura, 2, card);
    handleUnitSummoned(g, 1, spirit, spirit._srcCard);
    expect(unitAbilityValueNow(g, spirit, 'charge')).toBe(1);
    expect(g.auras).toEqual([]);
    expect(g.board[1][1].auraIds).toEqual([]);
    expect(g.cemetery[1]).toEqual([decoy]);
    expect(g.handSpells[2]).toContainEqual(card);
  });

  it('Failed Mutation blocks Magic damage and allied targeting but no longer blocks a non-Magic special ability', async () => {
    const g = setup();
    const mutation = unit(g, 'Failed Mutation', 2, 1, { player: 1, damage: 1 });
    damageUnit(g, mutation, 2, { sourceMagic: true, isDamage: true });
    expect(mutation.damage).toBe(1);
    expect(await runSpell(g, 1, magic('Fatality'), { kind: 'click', x: 2, y: 1 })).toBe(false);
    const assassin = unit(g, 'Far East Assassin', 2, 0, { player: 2 });
    g.turn = 2;
    const item: Artifact = { id: 'missile', name: 'Thrown Relic', kind: 'Artifact', owner: 2, player: 2,
      x: 2, y: 0, region: 'surface', carriedBy: assassin.id, cost: 2 };
    g.artifacts.push(item); assassin.carrying.push(item.id);
    await withModalQueueForTest(req => {
      if (req.kind === 'single') req.resolve(req.options.find(opt => opt.label.includes(mutation.name))!.value);
    }, async () => expect(await activateFarEastAssassin(g, 2, assassin.id)).toBe(true));
    expect(mutation.damage).toBe(3);
    (g as any)._tempSilencedUnits = { [mutation.id]: g.turnNumber };
    damageUnit(g, mutation, 2, { sourceMagic: true, isDamage: true });
    expect(mutation.damage).toBe(5);
  });

  it('Faith Incarnate counts either player’s Wards but only once per physical unit', () => {
    const g = setup();
    const faith = unit(g, 'Faith Incarnate', 0, 0);
    const giant = unit(g, 'Opponent Giant', 1, 1, { player: 2, size2x2: true });
    g.board[2][2].units.push(giant);
    grantWard(giant, 1, g);
    grantWard(g.board[0][0].site!, 1, g);
    expect(strikeDamagePlus(g, faith)).toBe(12);
  });

  it('Fallen Angel grants power to a nearby allied Demon only while enabled', () => {
    const g = setup();
    const demon = unit(g, 'Ally Demon', 1, 1, { subTypes: ['Demon'] });
    const angel = unit(g, 'Fallen Angel', 2, 2);
    const enemy = unit(g, 'Enemy Demon', 1, 1, { subTypes: ['Demon'], player: 2 });
    expect(strikeDamagePlus(g, demon)).toBe(9);
    expect(strikeDamagePlus(g, enemy)).toBe(8);
    Object.assign(angel, { _boundEvil: true });
    expect(strikeDamagePlus(g, demon)).toBe(8);
  });

  it('Felbog Frog Men leap over an adjacent site in one step, but lose the printed leap under Silence', () => {
    const g = setup();
    const frogs = unit(g, 'Felbog Frog Men', 0, 1);
    expect(neighborsFor(frogs, g, { maxSteps: 1 })).toContainEqual({ x: 2, y: 1, region: 'surface' });
    (g as any)._tempSilencedUnits = { [frogs.id]: g.turnNumber };
    expect(neighborsFor(frogs, g, { maxSteps: 1 })).not.toContainEqual({ x: 2, y: 1, region: 'surface' });
  });

  it('Fenvale Muse controls the Genesis of an opposing seasonal River', async () => {
    const g = setup();
    const muse = unit(g, 'Fenvale Muse', 1, 1, { spellcaster: true });
    const river = g.board[2][2].site!;
    Object.assign(river, { name: 'Winter River', controller: 2 });
    g.board[2][0].site!.name = 'River of Flame';
    const ownTop = magic('Own top'), theirTop = magic('Other top');
    g.decks[1].spellbook.push(ownTop);
    g.decks[2].spellbook.push(theirTop);
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected ${req.title}`);
      expect(req.pid).toBe(1);
      expect(req.options.map(opt => opt.value)).toEqual([river.id]);
      req.resolve(river.id);
    }, () => fenvaleMuseTrigger(g, 1, muse, magic('Spark')));
    expect((g as any)._lookX.cards).toEqual([ownTop]);
    expect(g.decks[2].spellbook).toEqual([theirTop]);
    expect(g.log.join(' ')).not.toContain(ownTop.name);
  });

  it('Fey Changeling offers only its own location and returns a borrowed minion to its physical owner', async () => {
    const g = setup();
    const fey = unit(g, 'Fey Changeling', 1, 1);
    const visitor = unit(g, 'Borrowed minion', 1, 1);
    visitor._ownerPid = 2;
    const below = unit(g, 'Underground minion', 1, 1, { region: 'underground', burrowing: true });
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected ${req.title}`);
      expect(req.options.map(opt => opt.value)).toEqual([fey.id, visitor.id]);
      req.resolve(visitor.id);
    }, () => resolveFeyChangelingGenesis(g, 1, fey));
    expect(g.handSpells[2].map(card => card.name)).toEqual([visitor.name]);
    expect(g.board[1][1].units).toEqual([fey, below]);
  });
});
