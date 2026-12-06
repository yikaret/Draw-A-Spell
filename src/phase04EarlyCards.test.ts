import { expect, it } from 'vitest';
import {
  availableMana, beginCastFromHand, canSummonHere, constructedDeckWarnings, damageUnit, fight, fightAsAttack,
  grantWard, legalSitePlacement, playUnitFromHand, resolvePendingPlayOnCell, startGameForTest, strikeDamagePlus,
  syncInfusionFactoryAutomata, unitAbilityValueNow, withModalQueueForTest,
  type Artifact, type Card, type Game, type Site, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20,
});
const magic = (name: string, more: Partial<Extract<Card, { kind: 'Spell' }>> = {}): Extract<Card, { kind: 'Spell' }> => ({
  id: `magic-${name}`, kind: 'Spell', name, element: 'Earth', cost: 1, threshold: {}, ...more,
});
const atlas = (name: string, more: Partial<Extract<Card, { kind: 'Site' }>> = {}): Extract<Card, { kind: 'Site' }> => ({
  id: `atlas-${name}`, kind: 'Site', name, elements: ['Earth'], ...more,
});

function setup(): Game {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 3;
  g.firstTurnSiteLock = { 1: false, 2: false };
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], id: `site-${x}-${y}`, isWater: false };
  }));
  return g;
}
function minion(g: Game, name: string, x: number, y: number, rest: Partial<Token> = {}): Token {
  const unit: Token = { id: name, kind: 'Token', name, region: 'surface', player: 1, x, y,
    power: 6, element: 'Earth', tapped: false, damage: 0, carrying: [], ...rest };
  g.board[y][x].units.push(unit);
  return unit;
}
function artifact(g: Game, name: string, x: number, y: number, rest: Partial<Artifact> = {}): Artifact {
  const art: Artifact = { id: name, kind: 'Artifact', name, x, y, region: 'surface', owner: 1, player: 1, ...rest };
  g.artifacts.push(art);
  if (!art.carriedBy) g.board[y][x].artifacts.push(art);
  return art;
}
const silenceSites = (g: Game, x: number, y: number) => {
  (g as Game & { _leadworksSilence: unknown })._leadworksSilence = [{ x, y, expiresOnPid: 1 }];
};
const silenceMinion = (g: Game, unit: Token) => {
  (g as Game & { _tempSilencedUnits: Record<string, number> })._tempSilencedUnits = { [unit.id]: g.turnNumber };
};

it('applies Drums of Doom at the bearer’s live location without increasing actual damage', () => {
  const g = setup();
  const carrier = minion(g, 'Bearer', 3, 2);
  const singer = minion(g, 'Ordinary striker', 3, 2);
  const art = artifact(g, 'Drums of Doom', 0, 0, { carriedBy: carrier.id });
  carrier.carrying.push(art.id);
  const near = minion(g, 'Nearby', 3, 2, { player: 2 });
  const nearStale = minion(g, 'Stale location', 0, 0, { player: 2 });
  damageUnit(g, nearStale, 1, { sourceUnit: singer, isRangedStrike: false, isDamage: true });
  damageUnit(g, near, 1, { sourceUnit: singer, isRangedStrike: false, isDamage: true });
  expect(nearStale.damage).toBe(1);
  expect(g.board[2][3].units).not.toContain(near);
  expect(g.log.some(line => line.includes('deals 1 strike damage to Nearby'))).toBe(true);
});

it('applies damage prevention before Drums of Doom can make a hit lethal', () => {
  const g = setup();
  artifact(g, 'Drums of Doom', 1, 1);
  const shell = minion(g, 'Shellycoat', 1, 1);
  damageUnit(g, shell, 1, { isDamage: true });
  expect(g.board[1][1].units).toContain(shell);
  expect(shell.damage).toBe(0);
  damageUnit(g, shell, 2, { isDamage: true });
  expect(g.board[1][1].units).not.toContain(shell);
});

it('Duel picks a visible, adjacent enemy, and Ward stops the entire fight rather than a strike', async () => {
  const g = setup();
  const ally = minion(g, 'Our Champion', 1, 1);
  const protectedEnemy = minion(g, 'Warded', 2, 1, { player: 2 });
  const regular = minion(g, 'Regular', 0, 1, { player: 2 });
  minion(g, 'Diagonal', 2, 2, { player: 2 });
  grantWard(protectedEnemy, 1, g);
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(`Unexpected prompt: ${req.title}`);
    expect(req.options.map(option => option.value).sort()).toEqual([regular.id, protectedEnemy.id].sort());
    expect(req.options.map(option => option.label.split(' · ')[0]).sort()).toEqual(['Regular', 'Warded']);
    req.resolve(protectedEnemy.id);
  }, async () => expect(await runSpell(g, 1, magic('Duel'), { kind: 'click', x: 1, y: 1 })).toBe(true));
  expect(ally.damage).toBe(0);
  expect(regular.damage).toBe(0);
  expect(protectedEnemy).not.toHaveProperty('_ward');
  expect(g.log.join(' ')).toContain('Ward protects Warded from Duel');
});

it('Duplicator accepts Unique pairs and disallows a third copy via the collection', () => {
  const pair = [magic('Unique Spell', { rarity: 'Unique' }), magic('Unique Spell', { id: 'other-print', rarity: 'Unique' })];
  const uniqueCollection = magic('Standalone Unique', { rarity: 'Unique' });
  const decks = { spellbook: pair, atlas: [], collection: [uniqueCollection] };
  expect(constructedDeckWarnings(decks, 'Duplicator').some(warning => warning.includes('Too many copies'))).toBe(false);
  expect(constructedDeckWarnings(decks, 'Sorcerer')).toContain('Too many copies of Unique Spell (2/1).');
  decks.collection.push(magic('Unique Spell', { id: 'collection-copy', rarity: 'Unique' }));
  expect(constructedDeckWarnings(decks, 'Duplicator')).toContain('Too many copies of Unique Spell (3/2).');
});

it('Dwarven Digging Team grants Burrowing both below and above nearby sites, not to hand cards', async () => {
  const g = setup();
  const team = minion(g, 'Dwarven Digging Team', 1, 1, { region: 'underground', burrowing: true });
  const buried = minion(g, 'Buried ally', 2, 2, { region: 'underground' });
  const warrior = minion(g, 'Surface ally', 1, 2);
  const rival = minion(g, 'Nearby enemy', 2, 1, { player: 2 });
  expect(unitAbilityValueNow(g, buried, 'burrowing')).toBe(1);
  expect(unitAbilityValueNow(g, warrior, 'burrowing')).toBe(1);
  expect(unitAbilityValueNow(g, rival, 'burrowing')).toBe(0);
  const other: Extract<Card, { kind: 'Unit' }> = {
    id: 'ordinary', name: 'Surface-only hand card', kind: 'Unit', element: 'Earth', threshold: {}, power: 1, cost: 1,
    spellcaster: undefined,
  };
  g.handSpells[1].push(other);
  (g as Game & { _pendingUnitMode: unknown })._pendingUnitMode = { pid: 1, cardId: other.id, region: 'underground', source: 'hand' };
  await playUnitFromHand(g, 1, 1, 2, 'underground');
  expect(g.handSpells[1]).toContain(other);
  silenceMinion(g, team);
  expect(unitAbilityValueNow(g, warrior, 'burrowing')).toBe(0);
  expect(team.burrowing).toBe(true);
});

it.each([true, false])('Dwarven Forge only grants the opponent permission and a discount while active (silenced=%s)', async silenced => {
  const g = setup();
  Object.assign(g.board[1][1].site!, { name: 'Dwarven Forge', controller: 2 });
  if (silenced) silenceSites(g, 1, 1);
  const blade: Extract<Card, { kind: 'ArtifactCard' }> = {
    id: 'blade', name: 'Practice Blade', kind: 'ArtifactCard', subTypes: ['Weapon'], cost: 3,
  };
  g.handSpells[1] = [blade];
  const mana = availableMana(g, 1);
  await withModalQueueForTest(req => { if (req.kind === 'confirm') req.resolve(true); }, async () => {
    await beginCastFromHand(g, 1, blade.id);
    await resolvePendingPlayOnCell(g, 1, 1);
  });
  expect(availableMana(g, 1)).toBe(mana - (silenced ? 0 : 2));
  expect(g.artifacts.some(art => art.name === blade.name && art.x === 1 && art.y === 1)).toBe(!silenced);
});

it('Earthquake swaps only sites inside the 2×2, then burrows units and artifacts without dealing damage', async () => {
  const g = setup();
  g.board[2][1].site = null;
  g.board[2][2].site = null;
  Object.assign(g.board[1][1].site!, { name: 'Hill' });
  Object.assign(g.board[1][2].site!, { name: 'Forest' });
  const mole = minion(g, 'Mole', 1, 1, { burrowing: true });
  const foe = minion(g, 'Nonburrower', 2, 1, { player: 2 });
  const outside = minion(g, 'Outside', 0, 1, { player: 2 });
  const relic = artifact(g, 'Buried treasure', 1, 1);
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(`Unexpected prompt: ${req.title}`);
    expect(req.options).toHaveLength(2);
    req.resolve(req.options.find(option => option.label.includes('Forest'))!.value);
  }, async () => expect(await runSpell(g, 1, magic('Earthquake'), { kind: 'click', x: 1, y: 1 })).toBe(true));
  expect(g.board[1][1].site?.name).toBe('Forest');
  expect(g.board[1][2].site?.name).toBe('Hill');
  expect(g.board[2][1].site).toBeNull();
  expect(mole).toMatchObject({ x: 2, y: 1, region: 'underground', damage: 0, tapped: false });
  expect(relic).toMatchObject({ x: 2, y: 1, region: 'underground' });
  expect(g.board[1][1].units).not.toContain(foe);
  expect(outside).toMatchObject({ region: 'surface', damage: 0 });
});

it.each([false, true])('Earthquake only lets the Key survive burial if the swap takes it out of Factory range (swap sites: %s)', async swap => {
  const g = setup();
  g.board[2][1].site = null;
  g.board[2][2].site = null;
  g.board[1][0].site!.name = 'Infusion Factory';
  g.board[1][1].site!.name = 'Highland';
  g.board[1][2].site!.name = 'Lowland';
  const key = artifact(g, 'Key to the City', 1, 1);
  const foil = minion(g, 'Ordinary victim', 1, 1);
  syncInfusionFactoryAutomata(g);
  expect(g.board[1][1].units.some(unit => unit.name === 'Key to the City Automaton')).toBe(true);
  const startingMana = availableMana(g, 1);

  await withModalQueueForTest(prompt => {
    if (prompt.kind !== 'single' || !prompt.title.startsWith('Earthquake')) throw new Error(prompt.title);
    prompt.resolve(prompt.options.find(option => swap ? option.label.includes('Highland →') : option.label.startsWith('Keep every'))!.value);
  }, () => runSpell(g, 1, magic('Earthquake'), { kind: 'click', x: 1, y: 1 }));

  const destination = swap ? 2 : 1;
  const keyInCemetery = g.cemetery[1].filter(card => card.name === key.name);
  if (swap) {
    expect(g.artifacts).toEqual([key]);
    expect(key).toMatchObject({ x: destination, y: 1, region: 'underground', carriedBy: null });
    expect(g.board[1][destination].artifacts).toEqual([key]);
    expect(keyInCemetery).toHaveLength(0);
    expect(g.log).not.toContainEqual(expect.stringMatching(/Key to the City Automaton is destroyed/));
  } else {
    // The unmoved Key stays adjacent to the Factory in their shared Underground.
    expect(g.artifacts).toEqual([]);
    expect(g.board[1][destination].artifacts).toEqual([]);
    expect(keyInCemetery).toHaveLength(1);
    expect(g.log).toContain('Key to the City Automaton cannot survive underground without Burrowing.');
  }
  expect(g.board.flat().flatMap(cell => cell.units).map(unit => unit.id)).not.toContain(foil.id);
  expect(g.log).toContainEqual(expect.stringMatching(/Ordinary victim is destroyed/));
  expect(availableMana(g, 1)).toBe(startingMana - 1);
});

it('Earthquake burrows even when an Edge of the World rearrangement fails', async () => {
  const g = setup();
  g.board[1][0].site = null;
  Object.assign(g.board[1][1].site!, { name: 'Edge of the World' });
  const mole = minion(g, 'Mole', 1, 1, { burrowing: true });
  await withModalQueueForTest(req => {
    if (req.kind === 'single') req.resolve(req.options.find(option => String(option.value).split('|')[0] === 'site-2-1')!.value);
  }, () => runSpell(g, 1, magic('Earthquake'), { kind: 'click', x: 1, y: 1 }));
  expect(g.board[1][1].site?.name).toBe('Edge of the World');
  expect(mole).toMatchObject({ x: 1, y: 1, region: 'underground', damage: 0 });
  expect(g.log.join(' ')).toContain('cannot rearrange Edge of the World');
});

it('Edge of the World needs an adjacent square in the realm, not just the exterior edge', () => {
  const g = setup();
  g.board[1][0].site = null;
  const edge = atlas('Edge of the World');
  expect(legalSitePlacement(g, 1, 0, 1, edge)).toBe(false);
  g.board[0][0].site = null;
  expect(legalSitePlacement(g, 1, 0, 1, edge)).toBe(true);
});

it('Eclipse boosts the site occupants, both above and below, without extending into an empty void square', () => {
  const g = setup();
  g.board[1][2].site = null;
  g.auras.push({ kind: 'Aura', name: 'Eclipse', id: 'eclipse', player: 1, cost: 3, threshold: { Fire: 1 },
    shape: '2x2', anchor: { x: 1, y: 1 }, element: 'Fire' });
  const evil = { subTypes: ['Demon'] };
  const surface = minion(g, 'Top Demon', 1, 1, evil);
  const buried = minion(g, 'Buried Demon', 1, 1, { ...evil, region: 'underground', burrowing: true });
  const inVoid = minion(g, 'Void Demon', 2, 1, { ...evil, region: 'void', voidwalk: true });
  expect([surface, buried, inVoid].map(unit => strikeDamagePlus(g, unit))).toEqual([7, 7, 6]);
});

it('Eerie Coral’s power bonus tracks the number of active relics, not just their presence', () => {
  const g = setup();
  const bearer = minion(g, 'Bearer', 1, 1);
  const first = artifact(g, 'Eerie Coral', 1, 1, { id: 'first', carriedBy: bearer.id });
  const second = artifact(g, 'Eerie Coral', 1, 1, { id: 'second', carriedBy: bearer.id });
  bearer.carrying.push(first.id, second.id);
  expect(strikeDamagePlus(g, bearer)).toBe(8);
  g.auras.push({ kind: 'Aura', id: 'acid', name: 'Acid Rain', player: 2, shape: '2x2', anchor: { x: 1, y: 1 },
    cost: 3, threshold: {}, element: 'Water', effect: { silenceSitesArtifacts: true } });
  expect(strikeDamagePlus(g, bearer)).toBe(6);
});

it('Enduring Faith intercepts allied Avatar damage, but not damage to a nearby enemy', async () => {
  const g = setup();
  const av = g.avatars[1];
  const guardian = minion(g, 'Guardian', av.x - 1, av.y);
  const rival = minion(g, 'Enemy', av.x - 1, av.y, { player: 2 });
  expect(await runSpell(g, 1, magic('Enduring Faith'), { kind: 'click', x: guardian.x, y: guardian.y })).toBe(true);
  damageUnit(g, rival, 1, { isDamage: true });
  expect(rival.damage).toBe(1);
  expect(guardian).toHaveProperty('_ward', 1);
  damageUnit(g, av, 1, { isDamage: true });
  expect(av.life).toBe(20);
  expect(guardian).not.toHaveProperty('_ward');
});

it('Enraged Familiar gains power for its controller’s life loss only while its printed ability is active', () => {
  const g = setup();
  const familiar = minion(g, 'Enraged Familiar', 1, 1);
  damageUnit(g, g.avatars[2], 2, { isDamage: true });
  expect(strikeDamagePlus(g, familiar)).toBe(6);
  damageUnit(g, g.avatars[1], 2, { isDamage: true });
  expect(strikeDamagePlus(g, familiar)).toBe(8);
  silenceMinion(g, familiar);
  expect(strikeDamagePlus(g, familiar)).toBe(6);
});

it('Entangle Terrain removes Airborne and immobilizes site minions at both depths, not in void', () => {
  const g = setup();
  g.board[1][2].site = null;
  g.auras.push({ kind: 'Aura', id: 'entangle', name: 'Entangle Terrain', player: 2, shape: '2x2', anchor: { x: 1, y: 1 },
    cost: 3, threshold: {}, element: 'Earth' });
  const above = minion(g, 'Flying', 1, 1, { airborne: true });
  const below = minion(g, 'Bat', 1, 1, { region: 'underground', airborne: true, burrowing: true });
  const inVoid = minion(g, 'Voidwalker', 2, 1, { region: 'void', voidwalk: true });
  expect(unitAbilityValueNow(g, above, 'airborne')).toBe(0);
  expect(unitAbilityValueNow(g, below, 'immobile')).toBe(1);
  expect(unitAbilityValueNow(g, inVoid, 'immobile')).toBe(0);
  g.auras = [];
  expect(unitAbilityValueNow(g, above, 'airborne')).toBe(1);
  expect(unitAbilityValueNow(g, below, 'immobile')).toBe(0);
});

it.each([false, true])('Entombed can be cast only below a land site you control (enemy site=%s)', opponent => {
  const g = setup();
  const site = g.board[1][1].site as Site;
  if (opponent) site.controller = 2;
  const card: Extract<Card, { kind: 'Unit' }> = {
    id: 'entombed', name: 'Entombed', kind: 'Unit', element: 'Earth', threshold: {}, power: 4, cost: 2,
    burrowing: true, spellcaster: undefined,
  };
  expect(canSummonHere(g, 1, 1, 1, 'surface', card)).toBe(false);
  expect(canSummonHere(g, 1, 1, 1, 'underground', card)).toBe(!opponent);
});

it.each([['fight', false, 4], ['attack', false, 0], ['attack', true, 4]] as const)(
  'Escyllion Cyclops’s printed restriction applies only to an actual attack (mode=%s, silenced=%s)', (mode, silenced, expected) => {
    const g = setup();
    const attacker = minion(g, 'Challenger', 1, 1, { power: 10 });
    const cyclops = minion(g, 'Escyllion Cyclops', 1, 1, { player: 2, power: 4, def: 20 });
    if (silenced) silenceMinion(g, cyclops);
    if (mode === 'attack') fightAsAttack(g, attacker, [cyclops], true);
    else fight(g, attacker, [cyclops], true);
    expect(attacker.damage).toBe(expected);
  },
);
