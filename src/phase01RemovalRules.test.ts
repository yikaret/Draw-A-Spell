import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyAtlanteanFateEffect, buildPlayablePoolRows, forcePlaceSite, grantWard, isSiteWater, mapRowToCard,
  normalizePoolRows, resolveArjaroExorcistGenesis, startGameForTest,
  withModalQueueForTest, type Card, type Game, type Region, type Token,
} from './App';
import { runSpell } from './abilities/spells';
import { trackAuraSourceCard } from './aura.helpers';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(
  new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8',
))));
function catalog<T extends Card['kind']>(name: string, kind: T): Extract<Card, { kind: T }> {
  const row = rows.find(entry => entry.name === name);
  const card = row && mapRowToCard(row);
  if (card?.kind !== kind) throw new Error(`Missing ${name}`);
  return card as Extract<Card, { kind: T }>;
}
function setup(): Game {
  const avatar = catalog('Sorcerer', 'Avatar');
  return startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
}
function add(g: Game, name: string, player: 1 | 2, x: number, y: number, region: Region = 'surface'): Token {
  const source = catalog(name, 'Unit');
  const minion: Token = { ...source, id: `${name}-${x}-${y}-${region}`, kind: 'Token',
    player, x, y, region, tapped: false, damage: 0, carrying: [] };
  Object.assign(minion, { _srcCard: source });
  g.board[y][x].units.push(minion);
  return minion;
}
function aura(g: Game, name: string, x: number, y: number) {
  const card = catalog(name, 'AuraCard');
  const placed: Game['auras'][number] = { id: `aura-${name}`, kind: 'Aura', name,
    player: 2, element: card.element, cost: card.cost, threshold: card.threshold,
    shape: 'single', anchor: { x, y }, sourceCardId: card.id };
  g.auras.push(placed);
  g.board[y][x].auraIds.push(placed.id);
  trackAuraSourceCard(g, placed, 2, card);
  return { placed, card };
}

describe('phase 1 rules corrections: direct removal', () => {
  it('lets Arjaro Exorcist choose a same-location Spirit or orthogonal aura, not a diagonal or another region', async () => {
    const g = setup();
    for (const [x, y] of [[1, 1], [2, 1], [2, 2]]) forcePlaceSite(g, 1, x, y, catalog('Valley', 'Site'));
    const exorcist = add(g, 'Arjaro Exorcist', 1, 1, 1);
    const same = add(g, 'Sturmgeist', 2, 1, 1);
    const diagonal = add(g, 'Sturmgeist', 2, 2, 2);
    const buried = add(g, 'Sturmgeist', 2, 1, 1, 'underground');
    const { placed, card } = aura(g, 'Wall of Brambles', 2, 1);
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error('Expected Genesis target selection');
      expect(req.options.map(option => option.value)).toEqual([same.id, placed.id]);
      req.resolve(placed.id);
    }, () => resolveArjaroExorcistGenesis(g, exorcist.id));
    expect(g.auras).toEqual([]);
    expect(g.board[1][2].auraIds).toEqual([]);
    expect(g.banished[2]).toContainEqual(expect.objectContaining({ id: card.id }));
    expect(g.cemetery[2]).toEqual([]);
    expect(g.board[1][1].units).toEqual(expect.arrayContaining([same, buried]));
    expect(g.board[2][2].units).toContain(diagonal);
  });

  it('breaks enemy Ward before a later Arjaro Exorcist can banish that card', async () => {
    const g = setup();
    const exorcist = add(g, 'Arjaro Exorcist', 1, 1, 1);
    const target = add(g, 'Sturmgeist', 2, 1, 1);
    grantWard(target);
    expect(await resolveArjaroExorcistGenesis(g, exorcist.id)).toBe(true);
    expect(g.board[1][1].units).toContain(target);
    expect(g.banished[2]).toEqual([]);
    expect(await resolveArjaroExorcistGenesis(g, exorcist.id)).toBe(true);
    expect(g.board[1][1].units).not.toContain(target);
    expect(g.banished[2]).toContainEqual(expect.objectContaining({ name: 'Sturmgeist' }));
    expect(g.cemetery[2]).toEqual([]);
  });

  it('Armageddon destroys rather than deals damage, preserving Avatars, Ward and Bedrock', async () => {
    const g = setup();
    forcePlaceSite(g, 1, 1, 1, catalog('Bedrock', 'Site'));
    forcePlaceSite(g, 2, 2, 1, catalog('Valley', 'Site'));
    forcePlaceSite(g, 2, 3, 1, catalog('Valley', 'Site'));
    grantWard(g.board[1][3].site!);
    const turtle = add(g, 'Tufted Turtles', 1, 1, 1);
    const warded = add(g, 'Apprentice Wizard', 2, 2, 1);
    grantWard(warded);
    const { placed, card } = aura(g, 'Wall of Brambles', 2, 1);
    const startingLife = [g.avatars[1].life, g.avatars[2].life];
    expect(await runSpell(g, 1, catalog('Armageddon', 'Spell'), { kind: 'immediate' })).toBe(true);
    expect([g.avatars[1].life, g.avatars[2].life]).toEqual(startingLife);
    expect(g.board[1][1].site?.name).toBe('Bedrock');
    expect(g.board[1][2].site?.name).toBe('Rubble');
    expect(g.board[1][3].site?.name).toBe('Valley');
    expect(g.board[1][3].site).not.toHaveProperty('_ward');
    expect(g.board[1][1].units).not.toContain(turtle);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ name: 'Tufted Turtles' }));
    expect(g.board[1][2].units).toContain(warded);
    expect(warded).not.toHaveProperty('_ward');
    expect(g.cemetery[2]).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Valley' }), expect.objectContaining({ id: card.id }),
    ]));
    expect(g.auras).not.toContain(placed);
    expect(g.board[1][2].auraIds).toEqual([]);
  });

  it('Atlantean Fate changes affected Exceptional sites but leaves Bedrock unchanged', () => {
    const g = setup();
    forcePlaceSite(g, 1, 1, 1, catalog('Bedrock', 'Site'));
    forcePlaceSite(g, 2, 2, 1, catalog('Poisoned Well', 'Site'), 'test', undefined, true);
    const bedrock = g.board[1][1].site!;
    const prior = structuredClone(bedrock);
    const other = g.board[1][2].site!;
    const { placed } = aura(g, 'Atlantean Fate', 1, 1);
    placed.shape = '2x2';
    applyAtlanteanFateEffect(g);
    expect(bedrock).toEqual(prior);
    expect(isSiteWater(g, bedrock, 1, 1)).toBe(false);
    expect(other.elements).toEqual(['Water']);
    expect(isSiteWater(g, other, 2, 1)).toBe(true);
    g.auras = [];
    applyAtlanteanFateEffect(g);
    expect(other.elements).toEqual(['Fire']);
    expect(isSiteWater(g, other, 2, 1)).toBe(false);
  });
});

describe('Ball Lightning trajectory', () => {
  function projectileBoard(tiles: Array<[number, number]>): Game {
    const g = setup();
    const avatar = g.avatars[1];
    g.board[avatar.y][avatar.x].units = g.board[avatar.y][avatar.x].units.filter(unit => unit.id !== avatar.id);
    Object.assign(avatar, { x: 1, y: 1 });
    g.board[1][1].units.push(avatar);
    for (const [x, y] of tiles) forcePlaceSite(g, 1, x, y, catalog('Valley', 'Site'));
    return g;
  }

  it('resolves each hit before choosing the next direction and keeps original-square allies safe until it leaves', async () => {
    const g = projectileBoard([[1, 1], [1, 0]]);
    const first = add(g, 'Apprentice Wizard', 2, 1, 1);
    const second = add(g, 'Askelon Phoenix', 2, 1, 1);
    const third = add(g, 'Askelon Phoenix', 1, 1, 0);
    const initialLife = g.avatars[1].life;
    let prompt = 0;
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error('Expected a projectile choice');
      const select = (value: string | number) => {
        expect(req.options.some(option => option.value === value)).toBe(true);
        req.resolve(value);
      };
      switch (prompt++) {
        case 0: return select('S');
        case 1:
          expect(req.options.some(option => /Sorcerer/.test(option.label))).toBe(false);
          return select(0);
        case 2:
          expect(g.board[1][1].units).not.toContain(first);
          expect(req.options.some(option => option.value === 'S')).toBe(false);
          return select('W');
        case 3:
          expect(second.damage).toBe(2);
          expect(req.options.some(option => option.value === 'W')).toBe(false);
          return select('N');
        default: throw new Error('Unexpected extra projectile choice');
      }
    }, () => runSpell(g, 1, catalog('Ball Lightning', 'Spell'), { kind: 'immediate' }));
    expect(third.damage).toBe(1);
    expect(g.avatars[1].life).toBe(initialLife);
    expect(prompt).toBe(4);
  });

  it('can reverse to hit the original caster but cannot travel across a gap', async () => {
    const fixture = projectileBoard([[1, 1], [2, 1]]);
    const target = add(fixture, 'Askelon Phoenix', 2, 2, 1);
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error('Expected a direction');
      const wanted = req.title.includes('Bounce') ? 'W' : 'E';
      req.resolve(req.options.find(option => option.value === wanted)?.value ?? req.options[0]?.value);
    }, () => runSpell(fixture, 1, catalog('Ball Lightning', 'Spell'), { kind: 'immediate' }));
    expect(fixture.board[1][2].units).not.toContain(target);
    expect(fixture.avatars[1].life).toBe(18);
    const gap = projectileBoard([[1, 1], [3, 1]]);
    const farSide = add(gap, 'Askelon Phoenix', 2, 3, 1);
    let prompts = 0;
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error('Expected a direction');
      prompts++;
      req.resolve('E');
    }, () => runSpell(gap, 1, catalog('Ball Lightning', 'Spell'), { kind: 'immediate' }));
    expect(farSide.damage).toBe(0);
    expect(gap.log.some(line => line.includes('stops at the void'))).toBe(true);
    expect(prompts).toBe(1);
  });
});
