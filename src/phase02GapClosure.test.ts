import { expect, it, vi } from 'vitest';
import {
  activateBoneJumble, activateBullDemonsRampage, availableMana, beginCastFromHand, boundEvilReleaseTargets, canSummonHere,
  cerberusAllowsSelfMove, damageUnit, grantWard, handleUnitSummoned, modifiedCostFor, moveUnitTo, playUnitFromHand, releaseBoundEvil,
  resolveBlinkClick, resolvePendingPlayOnCell, siteAbilitiesSuppressedAt, siteIsDisabled, startGameForTest,
  threshold, triggerChainsOfPrometheusOnDraw, withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', code: 'SORCERER', life: 20, power: 1,
});
const spell = (name: string, cost = 1): Extract<Card, { kind: 'Spell' }> => ({
  id: name, kind: 'Spell', name, cost, element: 'Earth', threshold: {},
});
const unitCard = (name: string, more: Partial<Extract<Card, { kind: 'Unit' }>> = {}): Extract<Card, { kind: 'Unit' }> => ({
  id: name, name, kind: 'Unit', cost: 4, power: 4, element: 'Earth', threshold: {}, spellcaster: undefined, ...more,
});
function setup() {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('first') }, 2: { card: avatar('second') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 3;
  g.firstTurnSiteLock = { 1: false, 2: false };
  g.viewRegion = 'surface';
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], isWater: false, id: `land-${x}-${y}` };
  }));
  return g;
}
function minion(g: Game, name: string, x: number, y: number, more: Partial<Token> = {}) {
  const token: Token = { kind: 'Token', id: name, name, x, y, region: 'surface', player: 1, tapped: false,
    power: 6, carrying: [], damage: 0, element: 'Earth', ...more };
  g.board[y][x].units.push(token);
  return token;
}
const click = (x: number, y: number) => ({ kind: 'click' as const, x, y });

it('Betrayal never takes a different minion when the exact chosen enemy leaves', async () => {
  const g = setup();
  const keeper = minion(g, 'Keeper', 1, 1, { player: 2, tapped: true });
  const vanished = minion(g, 'Vanished', 1, 1, { player: 2 });
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error(request.title);
    g.board[1][1].units = g.board[1][1].units.filter(unit => unit !== vanished);
    request.resolve(1);
  }, () => runSpell(g, 1, spell('Betrayal'), click(1, 1)));
  expect(keeper.player).toBe(2);
  expect(keeper.tapped).toBe(true);
  expect(g.log.join(' ')).toContain('its chosen enemy is no longer a legal target');
});

it('Bind Evil can be released from the same location or an orthogonal, same-region location, but not across a corner', () => {
  const g = setup();
  const caster = minion(g, 'Friendly Caster', 2, 1, { spellcaster: true });
  (caster as any)._srcCard = unitCard(caster.name, { text: 'Spellcaster' });
  const same = minion(g, 'Former Evil', 2, 1, { player: 2 });
  const cardinal = minion(g, 'Orthogonal evil', 3, 1, { player: 2 });
  const diagonal = minion(g, 'Diagonal evil', 3, 2, { player: 2 });
  const below = minion(g, 'Buried evil', 2, 1, { player: 2, region: 'underground' });
  for (const candidate of [same, cardinal, diagonal, below]) (candidate as any)._boundEvil = true;
  expect(boundEvilReleaseTargets(g, caster).map(unit => unit.id)).toEqual([same.id, cardinal.id]);
  expect(releaseBoundEvil(g, 1, caster.id, diagonal.id)).toBe(false);
  expect(caster.tapped).toBe(false);
  expect(releaseBoundEvil(g, 1, caster.id, same.id)).toBe(true);
  expect(caster.tapped).toBe(true);
  expect(same).not.toHaveProperty('_boundEvil');
  expect(cardinal).toHaveProperty('_boundEvil', true);
});

it('Bind Evil disables without tapping its chosen minion and remains bound even when Evil is lost', async () => {
  const g = setup();
  const caster = minion(g, 'Binder', 2, 1);
  const rival = minion(g, 'Demon', 2, 2, { player: 2, subTypes: ['Demon'] });
  expect(await runSpell(g, 1, spell('Bind Evil'), { ...click(2, 2), casterId: caster.id })).toBe(true);
  expect(rival).toHaveProperty('_boundEvil', true);
  expect(rival.tapped).toBe(false);
  rival.subTypes = ['Mortal'];
  expect(rival).toHaveProperty('_boundEvil', true);
});

it('Bless can Ward an enemy minion, or an enemy site from underground', async () => {
  const g = setup();
  const caster = minion(g, 'Buried Caster', 2, 2, { spellcaster: true, burrowing: true, region: 'underground' });
  const rival = minion(g, 'Buried Enemy', 2, 1, { player: 2, region: 'underground' });
  g.board[1][2].site!.controller = 2;
  g.board[1][3].site!.controller = 2;
  g.viewRegion = 'underground';
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error(request.title);
    expect(request.options[0].label).toContain(rival.name);
    request.resolve(0);
  }, async () => expect(await runSpell(g, 1, spell('Bless'), { ...click(2, 1), casterId: caster.id })).toBe(true));
  expect(rival).toHaveProperty('_ward', 1);
  expect(await runSpell(g, 1, spell('Bless'), { ...click(3, 1), casterId: caster.id })).toBe(true);
  expect(g.board[1][3].site).toHaveProperty('_ward', 1);
});

it('Blightstone disables the bearer’s current site, removes its resources, and leaves the old site active', () => {
  const g = setup();
  const bearer = minion(g, 'Bearer', 2, 1);
  const blightstone: Artifact = { id: 'blightstone', kind: 'Artifact', name: 'Blightstone', owner: 1, player: 1,
    x: 1, y: 1, region: 'surface', carriedBy: bearer.id };
  bearer.carrying = [blightstone.id];
  const manaBefore = availableMana(g, 1);
  const earthBefore = threshold(g, 1).Earth!;
  g.artifacts.push(blightstone);
  const old = g.board[1][1].site!;
  const live = g.board[1][2].site!;
  expect(siteIsDisabled(g, old)).toBe(false);
  expect(siteIsDisabled(g, live)).toBe(true);
  expect(siteAbilitiesSuppressedAt(g, 2, 1, live)).toBe(true);
  expect(availableMana(g, 1)).toBe(manaBefore - 1);
  expect(threshold(g, 1).Earth).toBe(earthBefore - 1);
  (g as any)._hummingHummocksEffects = [{ sourceSiteId: old.id, x: 1, y: 1, pid: 1, appliedTurn: g.turnNumber }];
  // Protection for nearby allies covers the bearer, not its site.
  expect(siteIsDisabled(g, live)).toBe(true);
  expect(availableMana(g, 1)).toBe(manaBefore - 1);
  g.artifacts = [];
  expect(siteIsDisabled(g, live)).toBe(false);
  expect(availableMana(g, 1)).toBe(manaBefore);
});

it('Blink forcefully teleports a disabled ally and offers an Atlas-or-Spellbook draw', async () => {
  const g = setup();
  const target = minion(g, 'Bound ally', 1, 1);
  (target as any)._boundEvil = true;
  const site: Extract<Card, { kind: 'Site' }> = { id: 'newsite', name: 'Drawn Site', kind: 'Site', elements: [] };
  const magic = spell('Undrawn Spell');
  g.decks[1].atlas.push(site);
  g.decks[1].spellbook.push(magic);
  expect(await runSpell(g, 1, spell('Blink'), click(1, 1))).toBe(true);
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error(request.title);
    expect(request.options.map(choice => choice.label)).toEqual(['Draw from Spellbook', 'Draw from Atlas']);
    request.resolve(1);
  }, () => resolveBlinkClick(g, 2, 2));
  expect(g.board[1][1].units).not.toContain(target);
  expect(g.board[2][2].units).toContain(target);
  expect(target).toHaveProperty('_boundEvil', true);
  expect(g.handAtlas[1].map(card => card.id)).toContain(site.id);
  expect(g.decks[1].spellbook).toContain(magic);
});

it('Blood Mana replaces payment for click-target spells; full life is mandatory, including at Death’s Door', async () => {
  const g = setup();
  const magic = spell('Bless', 4);
  const avatarCell = g.avatars[1];
  const { x, y } = avatarCell;
  g.handSpells[1].push(magic);
  expect(await runSpell(g, 1, spell('Blood Mana'), { kind: 'immediate' })).toBe(true);
  const mana = availableMana(g, 1);
  g.avatars[1].life = 3;
  const tryWithoutPayment = async () => {
    await beginCastFromHand(g, 1, magic.id);
    await resolvePendingPlayOnCell(g, x, y);
    expect(g.cemetery[1]).not.toContain(magic);
    expect(g.handSpells[1]).toContain(magic);
    expect(g.board[y][x].site).not.toHaveProperty('_ward');
  };
  await tryWithoutPayment();
  g.avatars[1].life = 0;
  g.avatars[1].deathsDoor = true;
  await tryWithoutPayment();
  g.avatars[1].deathsDoor = false;
  g.avatars[1].life = 4;
  await withModalQueueForTest(request => {
    if (request.kind === 'alert') { request.resolve(); return; }
    if (request.kind !== 'confirm') throw new Error(request.title);
    request.resolve(true);
  }, async () => {
    await beginCastFromHand(g, 1, magic.id);
    await resolvePendingPlayOnCell(g, x, y);
  });
  expect(g.avatars[1].life).toBe(0);
  expect(g.avatars[1].deathsDoor).toBe(true);
  expect(availableMana(g, 1)).toBe(mana);
  expect(g.handSpells[1]).not.toContain(magic);
});

it('Blood Ravens heal on an actual strike rather than a prevented or Silenced hit', () => {
  const g = setup();
  const ravens = minion(g, 'Blood Ravens', 1, 1);
  const foe = minion(g, 'Target', 1, 1, { player: 2 });
  g.avatars[1].life = 10;
  grantWard(foe, 1, g);
  damageUnit(g, foe, 2, { sourceUnit: ravens, isDamage: true, isRangedStrike: false });
  expect(g.avatars[1].life).toBe(10);
  damageUnit(g, foe, 2, { sourceUnit: ravens, isDamage: true, isRangedStrike: true });
  expect(g.avatars[1].life).toBe(12);
  (g as any)._tempSilencedUnits = { [ravens.id]: g.turnNumber };
  damageUnit(g, foe, 2, { sourceUnit: ravens, isDamage: true, isRangedStrike: false });
  expect(g.avatars[1].life).toBe(12);
});

it('Bone Jumble pays only from a real Skeleton token, including a Warded one, and restores the physical card there', async () => {
  const g = setup();
  const imposter = minion(g, 'Skeleton', 0, 1);
  (imposter as any)._srcCard = unitCard('Not a token');
  const real = minion(g, 'Skeleton Token', 2, 1);
  const card = unitCard('Bone Jumble', { cost: 1, charge: true });
  g.cemetery[1].push(card);
  grantWard(real, 1, g);
  expect(await activateBoneJumble(g, 1, imposter.id)).toBe(false);
  const mana = availableMana(g, 1);
  expect(await activateBoneJumble(g, 1, real.id)).toBe(true);
  expect(g.board[1][2].units).not.toContain(real);
  const risen = g.board[1][2].units.find(unit => unit.name === 'Bone Jumble');
  expect(risen).toHaveProperty('_srcCard.id', card.id);
  expect(availableMana(g, 1)).toBe(mana - 1);
  expect(g.cemetery[1]).toHaveLength(0);
});

it('an active Bureau of Occult Control taxes its own controller’s cemetery access', async () => {
  const g = setup();
  g.board[0][0].site!.name = 'Bureau of Occult Control';
  const real = minion(g, 'Skeleton Token', 2, 1);
  g.cemetery[1].push(unitCard('Bone Jumble', { cost: 1 }));
  const mana = availableMana(g, 1);
  expect(await activateBoneJumble(g, 1, real.id)).toBe(true);
  expect(availableMana(g, 1)).toBe(mana - 3);
  expect(g.log.filter(line => line.includes('Bureau of Occult Control taxes'))).toHaveLength(1);
});

it('Bone Spear sacrifices a Warded Undead and fires from its location', async () => {
  const g = setup();
  const undead = minion(g, 'Warded Ghost', 1, 1, { subTypes: ['Undead'] });
  const enemy = minion(g, 'Spear Target', 2, 1, { player: 2 });
  grantWard(undead, 1, g);
  (g as any)._pendingBoneSpear = { pid: 1, unitId: undead.id, dir: 'E' };
  expect(await runSpell(g, 1, spell('Bone Spear'), { kind: 'immediate' })).toBe(true);
  expect(g.board[1][1].units).not.toContain(undead);
  expect(enemy.damage).toBe(3);
});

it('Camelot discounts only Unique minions cast to nearby sites, for either player', () => {
  const g = setup();
  g.board[1][1].site!.name = 'Camelot';
  const unique = unitCard('A Knight', { rarity: 'Unique' });
  const elite = unitCard('An Elite', { rarity: 'Elite' });
  expect(modifiedCostFor(g, 1, unique, 4)).toBe(4);
  expect(modifiedCostFor(g, 2, unique, 4, { x: 2, y: 2 })).toBe(3);
  expect(modifiedCostFor(g, 1, unique, 4, { x: 4, y: 1 })).toBe(4);
  expect(modifiedCostFor(g, 1, elite, 4, { x: 2, y: 2 })).toBe(4);
  (g.board[1][1].site as any)._sinterfeeSilenced = true;
  expect(modifiedCostFor(g, 1, unique, 4, { x: 2, y: 2 })).toBe(4);
});

it('Caelestis saves its discount when a Dragon cast fails threshold and consumes it on a legal cast', async () => {
  const g = setup();
  const invalid = unitCard('Uncastable Dragon', { subTypes: ['Dragon'], threshold: { Fire: 3 } });
  const valid = unitCard('Castable Dragon', { subTypes: ['Dragon'] });
  const paid = { pid: 1, x: 1, y: 1, region: 'surface', turn: g.turnNumber, used: false };
  (g as any)._caelestisDiscount = [paid];
  g.handSpells[1].push(invalid, valid);
  const mana = availableMana(g, 1);
  const cast = async (cardId: string) => {
    (g as any)._pendingUnitMode = { pid: 1, cardId, region: 'surface', source: 'hand' };
    await playUnitFromHand(g, 1, 1, 1, 'surface');
  };
  await cast(invalid.id);
  expect(paid.used).toBe(false);
  expect(g.handSpells[1]).toContain(invalid);
  await cast(valid.id);
  expect(paid.used).toBe(true);
  expect(g.handSpells[1]).not.toContain(valid);
  expect(availableMana(g, 1)).toBe(mana);
});

it('Cerberus can approach its Avatar, cannot move farther away, and cannot be summoned to the enemy site under its Avatar', () => {
  const g = setup();
  const controller = g.avatars[1];
  expect(moveUnitTo(g, controller, 4, 1, 'surface')).toBe(true);
  const card = unitCard('Cerberus in Chains');
  const dog = minion(g, card.name, 2, 1);
  expect(cerberusAllowsSelfMove(g, dog, { x: 3, y: 1, region: 'surface' })).toBe(true);
  expect(cerberusAllowsSelfMove(g, dog, { x: 1, y: 1, region: 'surface' })).toBe(false);
  expect(canSummonHere(g, 1, 4, 1, 'surface', card)).toBe(true);
  expect(canSummonHere(g, 1, 3, 1, 'surface', card)).toBe(false);
  g.board[1][4].site!.controller = 2;
  expect(canSummonHere(g, 1, 4, 1, 'surface', card)).toBe(false);
  expect(moveUnitTo(g, controller, 4, 2, 'surface')).toBe(true);
  expect(dog).toMatchObject({ x: 4, y: 2, region: 'surface' });
});

it('City of Traitors allows actual opposing minion casts with Stealth, not a generic summon', async () => {
  const g = setup();
  const fireSite = g.board[0][0].site!;
  fireSite.controller = 2;
  fireSite.elements = ['Fire'];
  const city = g.board[1][1].site!;
  city.controller = 2;
  city.name = 'City of Traitors';
  city.text = '(F) — Provides (2) instead but your opponent can cast minions to this site Stealthed.';
  const visitor = unitCard('Intruder', { burrowing: true, cost: 1 });
  expect(canSummonHere(g, 1, 1, 1, 'surface', visitor)).toBe(false);
  expect(canSummonHere(g, 1, 1, 1, 'underground', visitor, { casting: true })).toBe(true);
  const other = minion(g, 'Other Summoned Intruder', 1, 1);
  handleUnitSummoned(g, 1, other, unitCard(other.name));
  expect(other.stealth).not.toBe(true);
  g.handSpells[1].push(visitor);
  (g as any)._pendingUnitMode = { pid: 1, cardId: visitor.id, region: 'surface', source: 'hand' };
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(req.title);
    req.resolve('surface');
  }, () => playUnitFromHand(g, 1, 1, 1, 'surface'));
  expect(g.board[1][1].units.find(unit => unit.name === visitor.name)).toHaveProperty('stealth', true);
  fireSite.elements = [];
  expect(canSummonHere(g, 1, 1, 1, 'surface', visitor, { casting: true })).toBe(false);
});

it('Bull Demons of Adum strike untapped allies and enemies at each entered location, not tapped pieces', () => {
  const g = setup();
  const bull = minion(g, 'Bull Demons of Adum', 0, 1, { power: 2 });
  const ally = minion(g, 'Untapped Friend', 1, 1);
  const enemy = minion(g, 'Untapped Enemy', 2, 1, { player: 2 });
  const tapped = minion(g, 'Tapped Enemy', 3, 1, { player: 2, tapped: true });
  expect(activateBullDemonsRampage(g, 1, bull.id, 'E')).toBe(true);
  expect(bull).toMatchObject({ x: 3, y: 1, tapped: true });
  expect(ally.damage).toBe(2);
  expect(enemy.damage).toBe(2);
  expect(tapped.damage).toBe(0);
  expect(g.log.join(' ')).toContain('deals 2 strike damage to Untapped Friend');
});

it('Buried Alive uses its actual non-Avatar caster and obeys orthogonal range, Ward, and Burrowing survival', async () => {
  const g = setup();
  const caster = minion(g, 'Ordinary non-Spellcaster', 0, 1);
  const enemy = minion(g, 'Buried enemy', 1, 1, { player: 2 });
  const diagonal = minion(g, 'Diagonal target', 1, 2, { player: 2 });
  const durable = minion(g, 'Burrowing ally', 0, 2, { burrowing: true });
  const cast = (x: number, y: number) => runSpell(g, 1, spell('Buried Alive'), { ...click(x, y), casterId: caster.id });
  expect(await cast(diagonal.x, diagonal.y)).toBe(false);
  grantWard(enemy, 1, g);
  expect(await cast(enemy.x, enemy.y)).toBe(true);
  expect(enemy.region).toBe('surface');
  expect(enemy).not.toHaveProperty('_ward');
  expect(await cast(enemy.x, enemy.y)).toBe(true);
  expect(g.board[1][1].units).not.toContain(enemy);
  expect(enemy.burrowing).toBeUndefined();
  expect(await cast(durable.x, durable.y)).toBe(true);
  expect(durable.region).toBe('underground');
  expect(g.board[2][0].units).toContain(durable);
});

it('Cast into Exile declares an exact target and rehomes a stolen minion’s exact physical card with its owner', async () => {
  const g = setup();
  const physical = unitCard('Stolen card');
  const stolen = minion(g, physical.name, 1, 1, { player: 2 });
  (stolen as any)._srcCard = physical;
  const buried = minion(g, 'Below the site', 1, 1, { player: 2, region: 'underground' });
  const caster = g.avatars[1];
  expect(await runSpell(g, 1, spell('Betrayal'), { ...click(1, 1), casterId: caster.id })).toBe(true);
  expect(stolen.player).toBe(1);
  expect(await runSpell(g, 1, spell('Cast into Exile'), { ...click(1, 1), casterId: caster.id })).toBe(true);
  expect(g.board[1][1].units).not.toContain(stolen);
  expect(g.board[1][1].units).toContain(buried);
  expect(g.decks[2].spellbook).toEqual([physical]);
  expect(g.decks[1].spellbook).toHaveLength(0);
  expect(g.cemetery[1]).toHaveLength(0);
  expect(g.cemetery[2]).toHaveLength(0);
});

it('Chaos Twister lands on the surface and deals ordinary power damage to everything atop, without Lethal or subsurface splash', async () => {
  const g = setup();
  const caster = minion(g, 'Caster below', 1, 1, { region: 'underground', burrowing: true });
  const thrown = minion(g, 'Lethal thrown minion', 2, 1, { player: 2, region: 'underground', burrowing: true, atk: 2, def: 6, lethal: true });
  const atop = minion(g, 'Above landing', 0, 0, { power: 7 });
  const below = minion(g, 'Under landing', 0, 0, { burrowing: true, region: 'underground', power: 7 });
  const roll = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    expect(await runSpell(g, 1, spell('Chaos Twister'), {
      ...click(thrown.x, thrown.y), casterId: caster.id, targetRegion: 'underground',
    })).toBe(true);
  } finally { roll.mockRestore(); }
  expect(thrown).toMatchObject({ x: 0, y: 0, region: 'surface', damage: 4 });
  expect(atop.damage).toBe(4);
  expect(below.damage).toBe(0);
  expect(g.board[0][0].units).toContain(atop);
});

it('Chaos Twister’s void landing deals no damage and banishes the physical minion if it lacks Voidwalk', async () => {
  const g = setup();
  const thrown = minion(g, 'Physical throw', 2, 1, { player: 2 });
  (thrown as any)._srcCard = unitCard(thrown.name);
  g.board[0][0].site = null;
  const bystander = minion(g, 'Voidwalker', 0, 0, { region: 'void', voidwalk: true });
  const roll = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    expect(await runSpell(g, 1, spell('Chaos Twister'), click(thrown.x, thrown.y))).toBe(true);
  } finally { roll.mockRestore(); }
  expect(g.board[1][2].units).not.toContain(thrown);
  expect(g.board[0][0].units).not.toContain(thrown);
  expect(bystander.damage).toBe(0);
  expect(g.log.join(' ')).toContain('lands in the void and deals no damage');
});

it('Chains of Prometheus lets the active player break a split-power tie, and each unsilenced copy then taps a minion', async () => {
  const g = setup();
  const split = minion(g, 'Split 6/2', 1, 1, { player: 2, atk: 6, def: 2 });
  const equal = minion(g, 'Four power', 2, 1, { player: 2, power: 4 });
  const low = minion(g, 'Three power', 3, 1, { player: 2, power: 3 });
  [0, 1, 2].forEach(x => {
    const copy: Artifact = { kind: 'Artifact', id: `chains-${x}`, name: 'Chains of Prometheus', region: 'surface',
      player: 1, owner: 1, x, y: 0 };
    g.artifacts.push(copy);
    g.board[0][x].artifacts.push(copy);
  });
  g.auras.push({
    id: 'ice', kind: 'Aura', name: 'Man-made Ice Age', player: 1, anchor: { x: 2, y: 0 }, shape: '2x2',
  } as Game['auras'][number]);
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error(request.title);
    expect(request).toMatchObject({ title: 'Chains of Prometheus', pid: 1 });
    expect(request.options.map(option => option.value)).toEqual([split.id, equal.id]);
    expect(request.options.map(option => option.label.split(' · ')[0])).toEqual([split.name, equal.name]);
    request.resolve(equal.id);
  }, () => triggerChainsOfPrometheusOnDraw(g, 2));
  expect(equal.tapped).toBe(true);
  expect(split.tapped).toBe(true);
  expect(low.tapped).toBe(false);
  expect(g.log.filter(line => line.includes('Chains of Prometheus bind'))).toEqual([
    'Chains of Prometheus bind Split 6/2, tapping it.',
    'Chains of Prometheus bind Four power, tapping it.',
  ]);
});
