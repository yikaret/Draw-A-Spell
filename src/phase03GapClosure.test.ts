import { describe, expect, it, vi } from 'vitest';
import {
  activateCorpseCatapult, availableMana, beginCastFromHand, canSummonHere, damageUnit, doomsdayCultCastLocations, endTurnForTest, fight, grantWard,
  moveAlongBasicMovementPath, moveUnitTo, playUnitFromHand, resolveCrankyOverseerRouse, resolvePendingPlayOnCell,
  resolveDracoCorvusHunt, resolveDraconianBonekiteBurst, shootProjectile, startGameForTest, strikeDamagePlus, strikeSiteDirectly, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER',
});
function setup(): Game {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3;
  (g as any)._gmMode.rulesActive = true;
  g.firstTurnSiteLock = { 1: false, 2: false };
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { type: 'Site', id: `site-${x}-${y}`, name: 'Valley', isWater: false, controller: 1, elements: ['Earth'] };
  }
  return g;
}
function add(g: Game, name: string, x: number, y: number, opts: Partial<Token> = {}) {
  const unit: Token = { id: name, name, player: 1, kind: 'Token', element: 'Earth', x, y,
    region: 'surface', tapped: false, carrying: [], damage: 0, power: 7, ...opts };
  g.board[y][x].units.push(unit);
  return unit;
}
function artifact(g: Game, name: string, x: number, y: number, opts: Partial<Artifact> = {}) {
  const art: Artifact = { id: name, name, kind: 'Artifact', owner: 1, player: 1, x, y, region: 'surface', ...opts };
  g.artifacts.push(art);
  if (!art.carriedBy) g.board[y][x].artifacts.push(art);
  return art;
}
function water(g: Game, x: number, y: number) {
  Object.assign(g.board[y][x].site!, { isWater: true, elements: ['Water'] });
}
const drown = (g: Game, x: number, y: number) => runSpell(g, 1, { name: 'Drown' }, { kind: 'click', x, y });
function aura(g: Game, name: string, pid: 1 | 2) {
  g.auras.push({ id: name, name, kind: 'Aura', shape: 'square', element: 'Earth',
    player: pid, anchor: { x: 1, y: 1 } } as unknown as Game['auras'][number]);
}

describe('Phase 3 corrective regressions', () => {
  it('Critical Strike stacks two casts on the next allied unit strike, excluding sites and fixed-damage shots', async () => {
    const g = setup();
    const shooter = add(g, 'Ranged ally', 1, 1, { ranged: 3, power: 2 });
    const victim = add(g, 'Enemy target', 2, 1, { power: 30, player: 2 });
    g.board[1][1].site!.controller = 2;
    const critical = { kind: 'Spell', name: 'Critical Strike', cost: 1, element: 'Fire', threshold: {} } as const;
    g.handSpells[1].push({ ...critical, id: 'first' }, { ...critical, id: 'second' });
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(true);
      if (req.kind === 'single') throw new Error(`Critical Strike must not ask for a target: ${req.title}`);
    }, async () => {
      await beginCastFromHand(g, 1, 'first');
      await beginCastFromHand(g, 1, 'second');
    });
    expect(g.handSpells[1]).toEqual([]);
    await strikeSiteDirectly(g, shooter);
    expect(g.avatars[2].life).toBe(18);
    await shootProjectile(g, 1, shooter.id, 'E', { bypassTap: true, damageOverride: 1 });
    expect(victim.damage).toBe(1);
    await shootProjectile(g, 1, shooter.id, 'E', { bypassTap: true });
    expect(victim.damage).toBe(9);
    await shootProjectile(g, 1, shooter.id, 'E', { bypassTap: true });
    expect(victim.damage).toBe(11);
  });

  it('Critical Strike applies to the first allied counterstriker and expires on a turn change', async () => {
    const g = setup();
    const enemy = add(g, 'Attacker', 1, 1, { power: 20, player: 2 });
    const first = add(g, 'First counterstriker', 1, 1, { power: 1, def: 30 });
    const other = add(g, 'Second counterstriker', 1, 1, { power: 3, def: 30 });
    const critical = () => runSpell(g, 1, { name: 'Critical Strike' }, { kind: 'immediate' });
    expect(await critical()).toBe(true);
    fight(g, enemy, [first, other], true);
    expect(enemy.damage).toBe(5);
    expect(await critical()).toBe(true);
    g.turnNumber++;
    damageUnit(g, enemy, 1, { sourceUnit: first, isRangedStrike: false });
    expect(enemy.damage).toBe(6);
  });

  it('Corpse Catapult is used by the bearer, can load a rival corpse, and targets only connected locations within three steps including here', async () => {
    const g = setup();
    const bearer = add(g, 'Bearer', 0, 0);
    const helper = add(g, 'Helper', 0, 0);
    const enemy = add(g, 'Enemy', 0, 0, { player: 2 });
    const far = add(g, 'Four steps away', 2, 2, { player: 2 });
    const disconnected = add(g, 'Across a gap', 2, 0, { player: 2 });
    g.board[0][1].site = null;
    g.board[1][1].site = null;
    const launcher = artifact(g, 'Corpse Catapult', 0, 0, { owner: 2, player: 1, carriedBy: bearer.id });
    bearer.carrying.push(launcher.id);
    const body: Extract<Card, { kind: 'Unit' }> = {
      id: 'enemy body', kind: 'Unit', name: 'Enemy body', cost: 1, spellcaster: undefined, element: 'Earth', threshold: {}, power: 3,
    };
    g.cemetery[2].push(body);
    await withModalQueueForTest(req => {
      if (req.kind === 'single') {
        const options = req.options.map(choice => choice.value);
        expect(options).toContain('0,0');
        expect(options).not.toContain('2,0');
        expect(options).not.toContain('2,2');
        req.resolve('0,0');
      }
    }, () => activateCorpseCatapult(g, 1, bearer.id, launcher.id));
    expect(bearer).toMatchObject({ tapped: true, damage: 3 });
    expect(helper).toMatchObject({ tapped: true, damage: 3 });
    expect(enemy.damage).toBe(3);
    expect(far.damage).toBe(0);
    expect(disconnected.damage).toBe(0);
    expect(g.cemetery[2]).toHaveLength(0);
    expect(g.banished[2].some(card => card.id === body.id)).toBe(true);
    expect(g.banished[1]).toHaveLength(0);
  });

  it('Corpse Catapult spends its cost but a Ward on the targeted location prevents the entire blast', async () => {
    const g = setup();
    const bearer = add(g, 'Bearer', 0, 0), helper = add(g, 'Helper', 0, 0);
    const target = add(g, 'Target', 0, 1, { player: 2 });
    const site = g.board[1][0].site!;
    site.controller = 2;
    grantWard(site, 1, g);
    const launcher = artifact(g, 'Corpse Catapult', 0, 0, { carriedBy: bearer.id });
    bearer.carrying.push(launcher.id);
    g.cemetery[1].push({ id: 'corpse', kind: 'Unit', name: 'Corpse', power: 5, element: 'Earth', cost: 1, threshold: {}, spellcaster: undefined });
    await withModalQueueForTest(req => { if (req.kind === 'single') req.resolve('0,1'); },
      () => activateCorpseCatapult(g, 1, bearer.id, launcher.id));
    expect(target.damage).toBe(0);
    expect(site).not.toHaveProperty('_ward');
    expect([bearer.tapped, helper.tapped, g.banished[1][0]?.id]).toEqual([true, true, 'corpse']);
  });

  it('Displace offers the spell’s aura target and can slide it onto void coverage without recasting it', async () => {
    const g = setup();
    const trail = g.auras[g.auras.push({
      id: 'aura', name: 'Entangle Terrain', player: 2, shape: '2x2', anchor: { x: 1, y: 1 },
    } as Game['auras'][number]) - 1];
    for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) g.board[y][x].auraIds.push(trail.id);
    g.board[3][2].site = null;
    const spell: Extract<Card, { kind: 'Spell' }> = { id: 'spell', kind: 'Spell', name: 'Displace', element: 'Air', cost: 1, threshold: {} };
    g.handSpells[1].push(spell);
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(true);
      if (req.kind === 'single') req.resolve(req.options[0]?.value ?? null);
    }, async () => {
      await beginCastFromHand(g, 1, spell.id);
      await resolvePendingPlayOnCell(g, 1, 1);
    });
    expect(g.auras).toContain(trail);
    expect(trail.anchor).toEqual({ x: 2, y: 2 });
    expect(g.board[3][2].auraIds).toContain(trail.id);
    expect(g.board[1][1].auraIds).not.toContain(trail.id);
    expect(g.cemetery[1]).toContainEqual(spell);
  });

  it('Displace sends a carried artifact to a legal same-region diagonal and never retargets a stale minion choice', async () => {
    const g = setup();
    const carrier = add(g, 'Carrier', 0, 0, { player: 2 });
    const item = artifact(g, 'Target item', 0, 0, { player: 2, carriedBy: carrier.id });
    carrier.carrying.push(item.id);
    const displace = (declaredDisplaceKey: string) => runSpell(g, 1, { name: 'Displace' }, {
      kind: 'click', x: 0, y: 0, casterId: g.avatars[1].id, declaredDisplaceKey,
    });
    g.board[1][1].site = null;
    expect(await displace('unit:removed:0,0,surface')).toBe(true);
    expect(await displace(`artifact:${item.id}:0,0,surface`)).toBe(true);
    expect(item).toMatchObject({ x: 0, y: 0, carriedBy: carrier.id });
    g.board[1][1].site = { id: 'new-site', type: 'Site', controller: 1, elements: ['Earth'], name: 'Valley', isWater: false };
    expect(await displace(`artifact:${item.id}:0,0,surface`)).toBe(true);
    expect(item).toMatchObject({ x: 1, y: 1, carriedBy: null, region: 'surface' });
    expect(carrier.carrying).not.toContain(item.id);
  });

  it('Drown consumes hostile Ward without submerging the declared target, then submerges without tapping', async () => {
    const g = setup(); water(g, 1, 1);
    const diver = add(g, 'Enemy diver', 1, 1, { player: 2, submerge: true });
    grantWard(diver, 1, g);
    expect(await drown(g, 1, 1)).toBe(true);
    expect(diver).toMatchObject({ region: 'surface', tapped: false, damage: 0 });
    expect(diver).not.toHaveProperty('_ward');
    expect(await drown(g, 1, 1)).toBe(true);
    expect(diver).toMatchObject({ region: 'underwater', tapped: false, damage: 0 });
  });

  it('Drown checks terrain and only destroys non-divers when they actually enter underwater', async () => {
    const g = setup();
    const victim = add(g, 'Tough Mortal', 1, 1, { power: 1000, subTypes: ['Mortal'] });
    const source: Card = { id: 'printed-mortal', kind: 'Unit', name: victim.name, element: 'Earth', cost: 3,
      threshold: {}, power: 1000, subTypes: ['Mortal'], spellcaster: undefined };
    Object.assign(victim, { _srcCard: source });
    expect(await drown(g, 1, 1)).toBe(true);
    expect(victim.region).toBe('surface');
    water(g, 1, 1);
    expect(await drown(g, 1, 1)).toBe(true);
    expect(victim.region).toBe('underwater');
    expect(g.board[1][1].units).not.toContain(victim);
    expect(g.cemetery[1].some(card => card.id === source.id)).toBe(true);
  });

  it('Driftwood Marrows follows present control and stops forced, not voluntary, submersion', async () => {
    const g = setup(); water(g, 1, 1); water(g, 2, 1);
    const diver = add(g, 'Enemy diver', 1, 1, { player: 2, submerge: true });
    const stolen = artifact(g, 'Driftwood Marrows', 2, 1, { owner: 1, player: 2 });
    expect(await drown(g, 1, 1)).toBe(true);
    expect(diver.region).toBe('surface');
    expect(await runSpell(g, 1, { name: 'Stormy Seas' }, { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(diver).toMatchObject({ region: 'surface', tapped: false });
    expect(moveAlongBasicMovementPath(g, diver, { x: 1, y: 1, region: 'underwater' }).reached).toBe(true);
    expect(moveUnitTo(g, diver, 1, 1, 'surface')).toBe(true);
    stolen.player = 1;
    expect(await drown(g, 1, 1)).toBe(true);
    expect(diver.region).toBe('underwater');
  });

  it('Crucifix stops an oversized Evil minion whose far edge would enter its location', () => {
    const g = setup();
    const giant = add(g, 'Oversized Demon', 0, 0, { subTypes: ['Demon'], size2x2: true });
    Object.assign(giant, { _multiTileLocations: [
      { x: 0, y: 0, region: 'surface' }, { x: 1, y: 0, region: 'surface' },
      { x: 0, y: 1, region: 'surface' }, { x: 1, y: 1, region: 'surface' },
    ] });
    artifact(g, 'Crucifix', 2, 1, { player: 2, owner: 2 });
    expect(moveUnitTo(g, giant, 1, 0, 'surface')).toBe(false);
    expect(giant.x).toBe(0);
    expect(g.log[0]).toContain('Crucifix');
  });

  it('Crusade and Eclipse permit casts below opposing sites, but only for qualifying minions and depths', async () => {
    const g = setup(); water(g, 2, 1);
    g.board[1][1].site!.controller = 2; g.board[1][2].site!.controller = 2;
    aura(g, 'Crusade', 1); aura(g, 'Eclipse', 1);
    const earth: Extract<Card, { kind: 'Unit' }> = { id: 'burrower', kind: 'Unit', name: 'Earth burrower', cost: 0,
      element: 'Earth', power: 3, threshold: {}, burrowing: true, spellcaster: undefined };
    const marine: Extract<Card, { kind: 'Unit' }> = { ...earth, id: 'marine', name: 'Marine Demon',
      element: 'Water', subTypes: ['Demon'], burrowing: false, submerge: true };
    expect(canSummonHere(g, 1, 1, 1, 'underground', earth)).toBe(true);
    expect(canSummonHere(g, 1, 2, 1, 'underwater', marine)).toBe(true);
    expect(canSummonHere(g, 1, 1, 1, 'underground', { ...earth, element: 'Fire' })).toBe(false);
    expect(canSummonHere(g, 1, 1, 1, 'underground', { ...earth, burrowing: false })).toBe(false);
    expect(canSummonHere(g, 1, 1, 1, 'underwater', marine)).toBe(false);
    expect(canSummonHere(g, 1, 2, 1, 'underwater', { ...marine, subTypes: ['Beast'] })).toBe(false);
    g.handSpells[1].push(earth, marine);
    await withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(true);
      if (req.kind === 'single') req.resolve(req.options.find(option => option.value === 'underground' || option.value === 'underwater')?.value ?? null);
    }, async () => {
      (g as any)._pendingUnitMode = { pid: 1, cardId: earth.id };
      await playUnitFromHand(g, 1, 1, 1, 'underground');
      (g as any)._pendingUnitMode = { pid: 1, cardId: marine.id };
      await playUnitFromHand(g, 1, 2, 1, 'underwater');
    });
    const burrower = g.board[1][1].units.find(unit => unit.name === earth.name);
    const demon = g.board[1][2].units.find(unit => unit.name === marine.name);
    expect(burrower?.region, JSON.stringify(g.log.slice(0, 10))).toBe('underground');
    expect(demon?.region, JSON.stringify(g.log.slice(0, 10))).toBe('underwater');
    expect(strikeDamagePlus(g, burrower!)).toBe(4);
    expect(strikeDamagePlus(g, demon!)).toBe(4);
  });

  it('Cursed Iron deals separate artifact hits, affects void, and not the site subsurface', async () => {
    const g = setup();
    const bearer = add(g, 'Surface bearer', 1, 1, {power:1});
    const buried = add(g, 'Buried bearer', 1, 1, { power:1, region: 'underground', burrowing: true });
    g.board[1][2].site = null;
    const voidBearer = add(g, 'Void bearer', 2, 1, { power:1, region: 'void', voidwalk: true });
    for (const [which, names] of [[bearer, ['First', 'Second']], [buried, ['Buried']], [voidBearer, ['In void']]] as const) {
      for (const item of names) which.carrying.push(artifact(g, item, which.x, which.y, { carriedBy: which.id, region: which.region }).id);
    }
    aura(g, 'Cursed Iron', 2);
    grantWard(bearer, 1, g);
    endTurnForTest(g);
    await vi.waitFor(() => expect(g.turn).toBe(2));
    // One Ward prevents the first packet, not the second. A single combined
    // packet would incorrectly leave the one-power bearer alive after healing.
    expect(g.log).toContain('Ward protects Surface bearer and breaks.');
    expect(g.log.filter(s=>s.startsWith('Cursed Iron — ')).sort()).toEqual([
      'Cursed Iron — First deals 1 damage to Surface bearer.',
      'Cursed Iron — In void deals 1 damage to Void bearer.',
      'Cursed Iron — Second deals 1 damage to Surface bearer.',
    ]);
    expect(g.board[1][1].units).not.toContain(bearer);
    expect(g.board[1][2].units).not.toContain(voidBearer);
    expect(g.board[1][1].units).toContain(buried);expect(buried.damage).toBe(0);
    expect(bearer).not.toHaveProperty('_ward');
  });

  it('Cranky Overseer cannot choose Stealth; Ward cancels the enemy effect; untapping preserves interactions', () => {
    const g = setup();
    const overseer = add(g, 'Cranky Overseer', 1, 1);
    const hidden = add(g, 'Hidden ordinary', 2, 1, { player: 2, rarity: 'Ordinary', stealth: true, tapped: true });
    const warded = add(g, 'Warded ordinary', 1, 2, { player: 2, rarity: 'Ordinary', tapped: true });
    const ally = add(g, 'Allied ordinary', 0, 1, { rarity: 'Ordinary', tapped: true, interactedThisTurn: true });
    grantWard(warded, 1, g);
    expect(resolveCrankyOverseerRouse(g, overseer.id, hidden.id)).toBe(false);
    expect(resolveCrankyOverseerRouse(g, overseer.id, warded.id)).toBe(true);
    expect(warded).toMatchObject({ damage: 0, tapped: true });
    expect(warded).not.toHaveProperty('_ward');
    expect(resolveCrankyOverseerRouse(g, overseer.id, ally.id)).toBe(false);
    g.turnNumber++;
    expect(resolveCrankyOverseerRouse(g, overseer.id, ally.id)).toBe(true);
    expect(ally).toMatchObject({ damage: 1, tapped: false, interactedThisTurn: true });
  });

  it('Draconian Bonekite respects location Ward and damages an oversized unit at its occupied edge', () => {
    const g = setup();
    const bonekite = add(g, 'Draconian Bonekite', 1, 1);
    const giant = add(g, 'Oversized victim', 0, 0, { size2x2: true });
    const square = { x: 0, y: 1, region: 'surface' } as const;
    // Move once to index the actual footprint the way a normal card would.
    expect(moveUnitTo(g, giant, 0, 1, 'surface')).toBe(true);
    expect(moveUnitTo(g, giant, 0, 0, 'surface')).toBe(true);
    const site = g.board[square.y][square.x].site!;
    site.controller = 2;
    grantWard(site, 1, g);
    g.board[2][1].site = null;
    expect(resolveDraconianBonekiteBurst(g, bonekite.id, { x: 1, y: 2, region: 'surface' })).toBe(false);
    expect(bonekite.tapped).toBe(false);
    expect(resolveDraconianBonekiteBurst(g, bonekite.id, square)).toBe(true);
    expect(site).not.toHaveProperty('_ward');
    expect(giant.damage).toBe(0);
    bonekite.tapped = false;
    const small = add(g, 'Small victim', square.x, square.y, { power: 1 });
    expect(resolveDraconianBonekiteBurst(g, bonekite.id, square)).toBe(true);
    expect(giant.damage).toBe(3);
    expect(bonekite.damage).toBe(0);
    expect(g.board[square.y][square.x].units).not.toContain(small);
    expect(g.board[square.y][square.x].units.filter(unit => unit.name === 'Skeleton')).toHaveLength(1);
  });

  it('Draco Corvus cannot target Stealth or another region, and burrows a wardless target without granting Burrowing', () => {
    const g = setup();
    const dragon = add(g, 'Draco Corvus', 1, 1);
    const hidden = add(g, 'Hidden enemy', 2, 1, { player: 2, stealth: true, tapped: true });
    const buried = add(g, 'Buried enemy', 1, 2, { player: 2, tapped: true, burrowing: true, region: 'underground' });
    const target = add(g, 'Exposed enemy', 3, 2, { player: 2, tapped: true });
    const card = { id: 'corpse', kind: 'Unit', name: target.name, power: 7, element: 'Earth', cost: 2, threshold: {} };
    Object.assign(target, { _srcCard: card });
    expect(resolveDracoCorvusHunt(g, dragon.id, hidden.id)).toBe(false);
    expect(resolveDracoCorvusHunt(g, dragon.id, buried.id)).toBe(false);
    grantWard(target, 1, g);
    expect(resolveDracoCorvusHunt(g, dragon.id, target.id)).toBe(true);
    expect(dragon).toMatchObject({ x: 1, y: 1, tapped: true });
    expect(target.region).toBe('surface');
    dragon.tapped = false;
    expect(resolveDracoCorvusHunt(g, dragon.id, target.id)).toBe(true);
    expect(dragon).toMatchObject({ x: target.x, y: target.y, region: 'surface' });
    expect(target.region).toBe('underground');
    expect(target.burrowing).toBeUndefined();
    expect(g.cemetery[2].some(entry => entry.id === card.id)).toBe(true);
  });

  it("Doomsday Cult offers its exact location only, even if the same site has another legal depth", () => {
    const g = setup();
    const cult = add(g, 'Doomsday Cult', 1, 1, { player: 2, region: 'underground', burrowing: true });
    const demon: Extract<Card, { kind: 'Unit' }> = { id: 'evil', kind: 'Unit', name: 'Evil top card',
      element: 'Earth', power: 3, cost: 3, threshold: {}, burrowing: true, subTypes: ['Demon'], spellcaster: undefined };
    const candidate = () => doomsdayCultCastLocations(g, 1, demon).map(entry => entry.loc.region);
    expect(candidate()).toEqual(['underground']);
    expect(doomsdayCultCastLocations(g, 1, { ...demon, burrowing: false })).toEqual([]);
    expect(doomsdayCultCastLocations(g, 1, { ...demon, subTypes: ['Mortal'] })).toEqual([]);
    expect(moveUnitTo(g, cult, 1, 1, 'surface')).toBe(true);
    expect(candidate()).toEqual(['surface']);
    (g as any)._tempSilencedUnits = { [cult.id]: g.turnNumber };
    expect(candidate()).toEqual([]);
  });

  it('Detonate can destroy a carried artifact, damaging its bearer but not another region', async () => {
    const g = setup();
    const bearer = add(g, 'Enemy bearer', 1, 1, { player: 2 });
    const buried = add(g, 'Buried minion', 1, 1, { region: 'underground', burrowing: true });
    const bomb = artifact(g, 'Player one artifact', 1, 1, { player: 2, carriedBy: bearer.id });
    bearer.carrying.push(bomb.id);
    expect(await runSpell(g, 1, { name: 'Detonate' }, { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(g.artifacts).not.toContain(bomb);
    expect(bearer.damage).toBe(3);
    expect(buried.damage).toBe(0);
  });

  it('Detonate spends the Ward on destruction but still deals its blast; stale choice never retargets', async () => {
    const g = setup();
    const warded = add(g, 'Warded choice', 1, 1);
    grantWard(warded, 1, g);
    expect(await runSpell(g, 1, { name: 'Detonate' }, { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(warded.damage).toBe(3);
    const other = add(g, 'Other eligible choice', 1, 1);
    await withModalQueueForTest(req => {
      if (req.kind === 'single') {
        moveUnitTo(g, warded, 2, 1, 'surface');
        req.resolve(`unit:${warded.id}`);
      }
    }, () => runSpell(g, 1, { name: 'Detonate' }, { kind: 'click', x: 1, y: 1 }));
    expect(warded.damage).toBe(3);
    expect(other.damage).toBe(0);
  });

  it('Demonic Contract rejects no Demon or unpaid life, and pays with a legal sacrifice before searching', async () => {
    const g = setup();
    const contract: Extract<Card, { kind: 'Spell' }> = { id: 'contract', kind: 'Spell', name: 'Demonic Contract',
      element: 'Fire', cost: 2, threshold: {} };
    const get = (id: string, rarity: 'Ordinary' | 'Elite'): Extract<Card, { kind: 'Spell' }> => ({
      ...contract, id, name: id, rarity,
    });
    const wanted = get('Eligible spell', 'Ordinary'), hidden = get('Ineligible spell', 'Elite');
    g.handSpells[1].push(contract);
    g.decks[1].spellbook = [wanted, hidden];
    const mana = availableMana(g, 1);
    const cast = () => withModalQueueForTest(req => {
      if (req.kind === 'confirm') req.resolve(true);
      if (req.kind === 'single') req.resolve(req.options[0]?.value ?? null);
    }, () => beginCastFromHand(g, 1, contract.id));
    await cast();
    expect(g.handSpells[1]).toContain(contract);
    expect(availableMana(g, 1)).toBe(mana);
    add(g, 'Ordinary Demon', 1, 1, { subTypes: ['Demon'], rarity: 'Ordinary' });
    g.avatars[1].life = 3;
    await cast();
    expect(g.handSpells[1]).toContain(contract);
    expect(g.avatars[1].life).toBe(3);
    const offering = add(g, 'Warded Mortal', 1, 1, { subTypes: ['Mortal'], rarity: 'Ordinary' });
    grantWard(offering, 1, g);
    await cast();
    expect(g.board[1][1].units).not.toContain(offering);
    expect(g.handSpells[1]).toContain(wanted);
    expect(g.decks[1].spellbook).toContain(hidden);
    expect(g.avatars[1].life).toBe(3);
    expect(g.log.findIndex(line => line.includes('reveals Eligible spell'))).toBeLessThan(g.log.findIndex(line => line.includes('claims Warded Mortal')));
  });

  it('Degradation banishes the physical card without a Deathrite, preserving the object and attachment', async () => {
    const g = setup();
    const mortal = add(g, 'Stolen wizard', 1, 1, { rarity: 'Elite', spellcaster: true, airborne: true, charge: true,
      deathriteText: 'Draw a spell.', tapped: true, summonedThisTurn: false, subTypes: ['Mortal', 'Wizard'] });
    Object.assign(mortal, { _ownerPid: 2, _srcCard: { id: 'physical-wizard', kind: 'Unit', name: mortal.name,
      cost: 4, threshold: {}, element: 'Air', power: 3 } });
    mortal.carrying.push(artifact(g, 'Just a Rock', 1, 1, { carriedBy: mortal.id }).id);
    expect(await runSpell(g, 1, { name: 'Degradation' }, { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(g.board[1][1].units).toContain(mortal);
    expect(mortal).toMatchObject({ id: 'Stolen wizard', player: 1, name: 'Foot Soldier', rarity: 'Ordinary',
      subTypes: ['Mortal'], tapped: true, summonedThisTurn: false, power: 1, airborne: false, charge: false,
      spellcaster: false, carrying: ['Just a Rock'] });
    expect(mortal.deathriteText).toBeUndefined();
    expect(g.banished[2].some((card: Card) => card.id === 'physical-wizard')).toBe(true);
    expect(g.cemetery[2]).toEqual([]);
  });
});
