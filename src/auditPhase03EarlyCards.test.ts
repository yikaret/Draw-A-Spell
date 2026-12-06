import { expect, it, vi } from 'vitest';
import {
  disableUnitUntilNextTurn, endTurnForTest, grantWard, isMinionDisabledHere, resolveCoyNixieLure,
  startGameForTest, strikeDamagePlus, withModalQueueForTest,
  type Artifact, type Card, type Game, type Site, type Token,
} from './App';
import { runSpell } from './abilities/spells';

type SiteCard = Extract<Card, { kind: 'Site' }>;
const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20,
});
function setup(): Game {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], isWater: false };
  }));
  return g;
}
function minion(g: Game, name: string, x: number, y: number, props: Partial<Token> = {}): Token {
  const unit: Token = { id: name, name, x, y, kind: 'Token', region: 'surface',
    tapped: false, damage: 0, player: 1, power: 4, element: 'Earth', carrying: [], ...props };
  g.board[y][x].units.push(unit);
  return unit;
}

it('Cold Iron Rod disables a Faerie only at its live carried location and only while active', () => {
  const g = setup();
  const onTop = minion(g, 'Surface Faerie', 1, 1, { subTypes: ['Faerie'] });
  const below = minion(g, 'Burrowed Faerie', 1, 1, { subTypes: ['Faerie'], region: 'underground', burrowing: true });
  const bearer = minion(g, 'Bearer', 1, 1, { region: 'underground', burrowing: true });
  const rod: Artifact = { id: 'rod', name: 'Cold Iron Rod', kind: 'Artifact', owner: 1, player: 1,
    x: 0, y: 0, region: 'surface', carriedBy: bearer.id };
  g.artifacts.push(rod);
  bearer.carrying.push(rod.id);
  expect(isMinionDisabledHere(g, onTop)).toBe(false);
  expect(isMinionDisabledHere(g, below)).toBe(true);
  bearer.region = 'surface';
  expect(isMinionDisabledHere(g, onTop)).toBe(true);
  expect(isMinionDisabledHere(g, below)).toBe(false);
  g.auras.push({ id: 'rain', kind: 'Aura', name: 'Acid Rain', player: 2, shape: '2x2',
    element: 'Water', cost: 0, threshold: {}, anchor: { x: 1, y: 1 }, effect: { silenceSitesArtifacts: true } });
  expect(isMinionDisabledHere(g, onTop)).toBe(false);
});

it('ends the turn only after Colicky Dragonettes make their mandatory projectile choice', async () => {
  const g = setup();
  minion(g, 'Colicky Dragonettes', 1, 1, {id:'first-dragonettes'});
  minion(g, 'Colicky Dragonettes', 1, 1, {id:'second-dragonettes'});
  const victim = minion(g, 'Target', 2, 1, { player: 2 });
  let seen = 0;
  await withModalQueueForTest(request => {
    if (request.kind !== 'single' || request.title !== 'Colicky Dragonettes') throw new Error(`Unexpected ${request.title}`);
    expect(request.allowCancel).toBe(false);
    expect(request.pid).toBe(1);
    expect(g.turn).toBe(1);
    // The second mandatory choice opens after the first projectile did its
    // damage, while the first player's End phase is still in progress.
    expect(victim.damage).toBe(seen);
    seen++;
    request.resolve('E');
  }, async () => {
    endTurnForTest(g);
    await vi.waitFor(() => expect(g.turn).toBe(2));
  });
  expect(seen).toBe(2);
  expect(g.log.filter(message=>message==='Colicky Dragonettes hits Target for 1 at (3, 2).')).toHaveLength(2);
  expect(g.board[1][2].units).toContain(victim);
  expect(victim.damage).toBe(0);
});

it.each([true, false])('lets Common Sense fail to find a single exact Ordinary card (%s)', async accept => {
  const g = setup();
  const ordinary: Extract<Card, { kind: 'Spell' }> = {
    id: 'ordinary', name: 'Ordinary example', kind: 'Spell', rarity: 'Ordinary', cost: 1, threshold: {}, element: 'Earth',
  };
  const different = { ...ordinary, id: 'elite', name: 'Elite example', rarity: 'Elite' };
  g.decks[1].spellbook = [ordinary, different];
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error('Expected private search');
    expect(request.pid).toBe(1);
    expect(request.allowCancel).toBe(true);
    expect(request.options.map(option => option.value)).toEqual([ordinary.id]);
    request.resolve(accept ? ordinary.id : null);
  }, async () => expect(await runSpell(g, 1, { name: 'Common Sense' }, { kind: 'immediate' })).toBe(true));
  expect(g.handSpells[1]).toEqual(accept ? [ordinary] : []);
  expect(g.decks[1].spellbook).toContain(different);
  expect(g.log.join(' ')).toContain('Spellbook shuffled');
});

it('Cone of Flame rotates its whole 5/3/1 damage area without crossing regions', async () => {
  const g = setup();
  (g as any)._lastCasterId = minion(g, 'Caster', 0, 1).id;
  const first = minion(g, 'Narrow', 1, 1, { power: 8 });
  const middle = minion(g, 'Middle flank', 2, 0, { power: 8 });
  const last = minion(g, 'Wide flank', 3, 3, { power: 8 });
  const underground = minion(g, 'Below', 1, 1, { power: 8, region: 'underground' });
  const miss = minion(g, 'Outside cone', 1, 0, { power: 8 });
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error('Expected cone direction');
    request.resolve(request.options.find(option => option.label === 'East')!.value);
  }, async () => expect(await runSpell(g, 1, { name: 'Cone of Flame' }, { kind: 'immediate' })).toBe(true));
  expect([first.damage, middle.damage, last.damage, underground.damage, miss.damage]).toEqual([5, 3, 1, 0, 0]);
});

it('Conqueror Worm checks the subsurface for an enemy and preserves the old owner when taking control', () => {
  const g = setup();
  minion(g, 'Conqueror Worm', 1, 1);
  g.board[1][1].site!.controller = 2;
  const enemy = minion(g, 'Underground enemy', 1, 1, { player: 2, region: 'underground', burrowing: true });
  endTurnForTest(g);
  expect(g.board[1][1].site?.controller).toBe(2);
  g.turn = 1; g.phase = 'Main';
  g.board[1][1].units = g.board[1][1].units.filter(unit => unit !== enemy);
  endTurnForTest(g);
  expect(g.board[1][1].site).toMatchObject({ controller: 1, _ownerPid: 2 });
});

it('Consecrate wards using an Avatar and transforms with an exact collection card without changing control', async () => {
  const g = setup();
  const { x, y } = g.avatars[1];
  const site = g.board[y][x].site as Site & { _srcCard?: SiteCard; _ward?: number; _ownerPid?: number };
  site.controller = 2;
  const original: SiteCard = { id: 'physical-site', name: 'Steppe', kind: 'Site', elements: ['Earth'] };
  const replacement: SiteCard = { id: 'physical-ground', name: 'Consecrated Ground', kind: 'Site', elements: [], rarity: 'Exceptional' };
  site._srcCard = original;
  g.decks[1].collection = [replacement];
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error('Expected collection choice');
    request.resolve(replacement.id);
  }, async () => expect(await runSpell(g, 1, { name: 'Consecrate' }, { kind: 'click', x, y })).toBe(true));
  expect(g.board[y][x].site).toBe(site);
  expect(site).toMatchObject({ controller: 2, _ownerPid: 1, _ward: 1, _srcCard: replacement });
  expect(g.decks[1].collection).toEqual([]);
  expect(g.banished[2]).toContainEqual(original);
  expect(g.cemetery[2]).toEqual([]);
});

it('Consecrated Ground removes Evil power in its underground region', () => {
  const g = setup();
  g.board[1][1].site!.name = 'Consecrated Ground';
  const underground = minion(g, 'Buried demon', 1, 1, { region: 'underground', burrowing: true, subTypes: ['Demon'] });
  const outside = minion(g, 'Another demon', 2, 1, { region: 'underground', burrowing: true, subTypes: ['Demon'] });
  expect(strikeDamagePlus(g, underground)).toBe(0);
  expect(strikeDamagePlus(g, outside)).toBe(4);
});

it('a disabled Corruptor Freak does not damage its site, while an enabled burrowed one does', () => {
  const g = setup();
  const freak = minion(g, 'Corruptor Freak', 1, 1, { region: 'underground', burrowing: true });
  g.board[1][1].site!.controller = 2;
  disableUnitUntilNextTurn(g, freak, 1, 'Test');
  endTurnForTest(g);
  expect(g.avatars[2].life).toBe(20);
  g.phase = 'Main'; g.turn = 1;
  delete (freak as any)._timedUnitDisables;
  endTurnForTest(g);
  expect(g.avatars[2].life).toBe(18);
});

it('Coy Nixie can lure without tapping and an ordinary diagonal enemy must choose a cardinal step', async () => {
  const g = setup();
  const nixie = minion(g, 'Coy Nixie', 1, 1, { tapped: true, summonedThisTurn: true });
  const enemy = minion(g, 'Ground enemy', 2, 2, { player: 2 });
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error('Expected step choice');
    expect(request.options.map(option => option.value)).toEqual(expect.arrayContaining([
      { x: 1, y: 2, region: 'surface' }, { x: 2, y: 1, region: 'surface' },
    ]));
    expect(request.options).toHaveLength(2);
    request.resolve(request.options[0].value);
  }, async () => expect(await resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).toBe(true));
  expect(Math.abs(enemy.x - 1) + Math.abs(enemy.y - 1)).toBe(1);
  expect(enemy.tapped).toBe(true);
  expect(await resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).toBe(false);
});

it('Coy Nixie cannot move an immobile enemy but still taps it, and Ward blocks the lure', async () => {
  const g = setup();
  const nixie = minion(g, 'Coy Nixie', 1, 1);
  const enemy = minion(g, 'Immobile enemy', 2, 1, { player: 2, immobile: true });
  grantWard(enemy, 1, g);
  expect(await resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).toBe(true);
  expect(enemy).toMatchObject({ x: 2, y: 1, tapped: false });
  g.turnNumber++;
  expect(await resolveCoyNixieLure(g, 1, nixie.id, enemy.id)).toBe(true);
  expect(enemy).toMatchObject({ x: 2, y: 1, tapped: true });
});
