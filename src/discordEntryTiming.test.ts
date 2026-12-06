import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  forcePlaceSite, grantWard, isMinionDisabledHere, mapRowToCard, normalizePoolRows, resolveArchangelMichaelGenesis,
  resolveGargantulaGenesis, settleTriggeredWork, siteAbilitiesSuppressedAt, startGameForTest, wardCount, withModalQueueForTest,
  type Card, type Game, type PlayerId, type Token,
} from './App';

const pool = normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8')));
function siteCard(name: string): Extract<Card, { kind: 'Site' }> {
  const row = pool.find(entry => entry.name === name);
  const c = row && mapRowToCard(row);
  if (c?.kind !== 'Site') throw new Error(`Missing site: ${name}`);
  return c;
}
function table(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1 });
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3; g.firstTurnSiteLock = { 1: false, 2: false };
  return g;
}
const place = (g: Game, pid: PlayerId, x: number, y: number, name: string) => settleTriggeredWork(g, () => forcePlaceSite(g, pid, x, y, siteCard(name)));
function add(g: Game, name: string, player: PlayerId, x: number, y: number, extra: Partial<Token> = {}): Token {
  const t: Token = { id: name, kind: 'Token', name, player, x, y, power: 4, damage: 0, carrying: [], tapped: false, region: 'surface', element: 'Air', ...extra };
  g.board[y][x].units.push(t);
  return t;
}

describe('Discord November 28–30: timing of entry and follow-up effects', () => {
  it.each([['Fields of Phyxis', 0], ['Leadworks', 1], ['Aqueduct', 1]] as const)(
    '%s places with the correct number of Boulevard of Bones triggers', async (site, skeletons) => {
      const g = table();
      await place(g, 2, 1, 1, 'Boulevard of Bones');
      await place(g, 1, 1, 2, site);
      const units = g.board[2][1].units.filter(u => u.name === 'Skeleton');
      expect(units).toHaveLength(skeletons);
      for (const unit of units) expect(unit.player).toBe(2);
      expect(siteAbilitiesSuppressedAt(g, 1, 1, g.board[1][1].site!)).toBe(site !== 'Aqueduct');
    },
  );

  it.each([false, true])('Michael completes his Genesis step but only strikes if enabled on arrival (Root Spider=%s)', async (rootBelow) => {
    const g = table();
    await place(g, 1, 1, 1, 'Fertile Earth');
    await place(g, 2, 2, 1, 'Fertile Earth');
    const enemy = g.avatars[2];
    g.board[enemy.y][enemy.x].units = g.board[enemy.y][enemy.x].units.filter(unit => unit.id !== enemy.id);
    Object.assign(enemy, { x: 2, y: 1, region: 'surface' });
    g.board[1][2].units.push(enemy);
    const michael = add(g, 'Archangel Michael', 1, 1, 1, { airborne: true });
    if (rootBelow) add(g, 'Root Spider', 2, 2, 1, { region: 'underground', burrowing: true });
    grantWard(michael, 1, g);

    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error(`Unexpected prompt: ${request.title}`);
      const step = request.options.find(o => {
        const tile = o.value as { x: number; y: number; region: string };
        return tile.x === 2 && tile.y === 1 && tile.region === 'surface';
      });
      expect(step).toBeDefined();
      request.resolve(step!.value);
    }, () => resolveArchangelMichaelGenesis(g, 1, michael.id));

    expect(michael).toMatchObject({ x: 2, y: 1 });
    expect(isMinionDisabledHere(g, michael)).toBe(rootBelow);
    expect(wardCount(michael)).toBe(rootBelow ? 0 : 1);
    expect(enemy.life).toBe(rootBelow ? 20 : 16);
    expect(g.log.some(line => line.includes('Archangel Michael strikes all enemies'))).toBe(!rootBelow);
  });

  it('Gargantula cocoons a Warded enemy without targeting it; Disable removes the mark', async () => {
    const g = table();
    await place(g, 1, 1, 1, 'Fertile Earth');
    await place(g, 2, 2, 1, 'Fertile Earth');
    const spider = add(g, 'Gargantula', 1, 1, 1);
    const victim = add(g, 'Warded enemy', 2, 2, 1);
    expect(grantWard(victim, 1, g)).toBe(1);
    expect(await resolveGargantulaGenesis(g, spider.id, async (_pid, request) =>
      request.options.find(entry => entry.value === victim.id)?.value ?? null)).toBe(true);
    expect(victim).toMatchObject({ x: 1, y: 1 });
    expect(isMinionDisabledHere(g, victim)).toBe(true);
    expect(wardCount(victim)).toBe(0);
  });
});
