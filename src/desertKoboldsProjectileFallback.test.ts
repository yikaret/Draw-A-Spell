import { describe, expect, it } from 'vitest';
import {
  cardFallbackSummaryForTest,
  endTurnForTest,
  forcePlaceSite,
  projectileBlockedBySite,
  runPlacedSiteGenesisForTest,
  startGameForTest,
  type Card,
  type Token,
} from './App';

const avatarCard = (id: string, player: 1 | 2): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name: player === 1 ? 'Sorcerer' : 'Flamecaller',
  element: player === 1 ? 'Air' : 'Fire',
  power: 1,
  life: 20,
  code: player === 1 ? 'SORCERER' : 'FLAMECALLER',
});

const setupGame = () => startGameForTest({
  avatars: {
    1: { card: avatarCard('avatar-1', 1) },
    2: { card: avatarCard('avatar-2', 2) },
  },
  decks: {
    1: { atlas: [], spellbook: [] },
    2: { atlas: [], spellbook: [] },
  },
});

const standingSite = (id: string, name: string, controller: 1 | 2) => ({
  id,
  type: 'Site' as const,
  name,
  controller,
  elements: ['Earth' as const],
  isWater: false,
  rubble: false,
  floodedByPid: null,
});

describe('Desert Genesis resolution', () => {
  it('resolves once for the placed site and labels the log with the actual Desert name', () => {
    const game = setupGame();
    (game as any)._cpuPlayerIds = [2];
    game.board[0][2].site = standingSite('target-site', 'Test Oasis', 1);
    const victim: Token = {
      id: 'desert-victim',
      kind: 'Token',
      name: 'Test Minion',
      element: 'Earth',
      player: 1,
      x: 2,
      y: 0,
      region: 'surface',
      tapped: false,
      power: 3,
      atk: 3,
      def: 3,
      damage: 0,
      carrying: [],
    };
    game.board[0][2].units.push(victim);
    const redDesert: Extract<Card, { kind: 'Site' }> = {
      id: 'red-desert-card',
      kind: 'Site',
      name: 'Red Desert',
      elements: ['Fire'],
      text: 'Genesis → Deal 1 damage to minions at a nearby site.',
    };

    forcePlaceSite(game, 2, 1, 0, redDesert);

    expect(victim.damage).toBe(1);
    expect(game.log.filter(line => line.startsWith('Red Desert — 1 minion(s) take 1'))).toHaveLength(1);
    expect(game.log.some(line => line.startsWith('Arid Desert —'))).toBe(false);

    expect(runPlacedSiteGenesisForTest(game, 2, 1, 0, redDesert)).toBe(false);
    expect(victim.damage).toBe(1);
    expect(game.log.filter(line => line.startsWith('Red Desert — 1 minion(s) take 1'))).toHaveLength(1);
  });

  it('reactivates nearby Deserts once each from their own locations', async () => {
    const game = setupGame();
    (game as any)._cpuPlayerIds = [2];

    // Tiles 3, 8, and 13 are all nearby Shifting Sands at Tile 9, but only
    // the Desert at Tile 13 is nearby the victim at Tile 18.
    game.board[0][2].site = standingSite('arid-desert-site', 'Arid Desert', 2);
    game.board[1][2].site = standingSite('remote-desert-site', 'Remote Desert', 2);
    game.board[2][2].site = standingSite('red-desert-site', 'Red Desert', 2);
    game.board[3][2].site = standingSite('victim-site', 'Test Oasis', 1);
    const victim: Token = {
      id: 'shifting-sands-victim',
      kind: 'Token',
      name: 'Tombstone Wardens',
      element: 'Earth',
      player: 1,
      x: 2,
      y: 3,
      region: 'surface',
      tapped: false,
      power: 3,
      atk: 3,
      def: 3,
      damage: 0,
      carrying: [],
    };
    game.board[3][2].units.push(victim);

    const shiftingSands: Extract<Card, { kind: 'Site' }> = {
      id: 'shifting-sands-card',
      kind: 'Site',
      name: 'Shifting Sands',
      elements: ['Fire'],
      text: 'Genesis → Reactivate the Genesis abilities of your nearby Deserts.',
    };

    forcePlaceSite(game, 2, 3, 1, shiftingSands);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(victim.damage).toBe(1);
    expect(game.log.filter(line => line.startsWith('Arid Desert —'))).toHaveLength(1);
    expect(game.log.filter(line => line.startsWith('Remote Desert —'))).toHaveLength(1);
    expect(game.log.filter(line => line.startsWith('Red Desert —'))).toHaveLength(1);
    expect(game.log.filter(line => line.startsWith('Shifting Sands — reactivated 3'))).toHaveLength(1);
    expect(game.log.find(line => line.startsWith('Red Desert —'))).toContain('source (3,3)');
  });
});

describe('Quarrelsome Kobolds end-of-turn timing', () => {
  it('finishes the mandatory strike before the next player turn begins', () => {
    const game = setupGame();
    game.turn = 2;
    game.phase = 'Main';
    game.firstTurnSiteLock[2] = false;
    (game as any)._cpuPlayerIds = [2];
    game.board[3][2].site = standingSite('p1-mana-site', 'P1 Mana Site', 1);
    const kobolds: Token = {
      id: 'quarrelsome-kobolds',
      kind: 'Token',
      name: 'Quarrelsome Kobolds',
      element: 'Fire',
      player: 2,
      x: 4,
      y: 0,
      region: 'surface',
      tapped: false,
      power: 2,
      atk: 2,
      def: 2,
      damage: 0,
      carrying: [],
    };
    game.board[0][4].units.push(kobolds);

    game.queue.length = 0;
    endTurnForTest(game);

    expect(game.turn).toBe(1);
    expect(game.board[0][4].units).not.toContain(kobolds);
    const koboldLog = game.log.findIndex(line => line.startsWith('Quarrelsome Kobolds bicker'));
    expect(koboldLog).toBeGreaterThanOrEqual(0);
    const deathIndex = game.queue.findIndex(event => event.type === 'UNIT_DIED' && event.unitId === kobolds.id);
    const nextTurnIndex = game.queue.findIndex(event => event.type === 'TURN_START' && event.pid === 1);
    expect(deathIndex).toBeGreaterThanOrEqual(0);
    expect(nextTurnIndex).toBeGreaterThan(deathIndex);
  });
});

describe('projectile region continuity', () => {
  it('blocks a surface projectile before it crosses a void tile', () => {
    const game = setupGame();
    game.board[0][2].site = standingSite('source-site', 'Source Site', 2);
    game.board[1][2].site = standingSite('middle-site', 'Middle Site', 2);
    game.board[3][2].site = standingSite('destination-site', 'Destination Site', 1);

    expect(projectileBlockedBySite(
      game,
      { x: 2, y: 1, region: 'surface' },
      { x: 2, y: 2, region: 'surface' },
      2,
      game.avatars[2],
    )).toBe(true);
    expect(game.log[0]).toContain('projectile stops at the void');

    game.board[2][2].site = standingSite('bridge-site', 'Bridge Site', 1);
    expect(projectileBlockedBySite(
      game,
      { x: 2, y: 1, region: 'surface' },
      { x: 2, y: 2, region: 'surface' },
      2,
      game.avatars[2],
      { silent: true },
    )).toBe(false);
  });
});

describe('missing artwork card labels', () => {
  it('retains name, rules, cost, power, and threshold in the fallback face data', () => {
    expect(cardFallbackSummaryForTest({
      id: 'missing-art',
      kind: 'Unit',
      name: 'Unpainted Salamander',
      element: 'Fire',
      cost: 4,
      power: 3,
      def: 2,
      threshold: { Fire: 2 },
      text: 'May move and attack on the turn it is summoned.',
      image: '/assets/does-not-exist.webp',
    })).toMatchObject({
      name: 'Unpainted Salamander',
      kind: 'Unit',
      cost: 4,
      power: 3,
      defense: 2,
      threshold: [{ element: 'Fire', count: 2 }],
      thresholdLabel: 'Threshold',
      rulesText: 'May move and attack on the turn it is summoned.',
    });
  });
});
