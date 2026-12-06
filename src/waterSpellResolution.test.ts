import { describe, expect, it } from 'vitest';
import {
  activateAvatarSecondaryForTest,
  endTurnForTest,
  isSiteWater,
  startGameForTest,
  withModalQueueForTest,
  type Artifact,
  type Card,
} from './App';
import { runSpell } from './abilities/spells';

const avatarCard = (
  id: string,
  player: 1 | 2,
  name = player === 1 ? 'Waveshaper' : 'Flamecaller',
): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name,
  element: player === 1 ? 'Water' : 'Fire',
  power: 1,
  life: 20,
  code: player === 1 ? 'WAVESHAPER' : 'FLAMECALLER',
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

const site = (
  id: string,
  name: string,
  controller: 1 | 2,
  elements: Array<'Air' | 'Earth' | 'Fire' | 'Water'>,
  isWater = elements.includes('Water'),
) => ({
  id,
  type: 'Site' as const,
  name,
  controller,
  elements,
  isWater,
  rubble: false,
  floodedByPid: null,
});

describe('Replication', () => {
  it('repairs one-sided carrier links and creates a carried artifact copy', async () => {
    const game = setupGame();
    const caster = game.avatars[1];
    game.board[caster.y][caster.x].site=site('home','River',1,['Water'],true);
    const artifact: Artifact = {
      id: 'carried-dagger',
      kind: 'Artifact',
      name: 'Poisonous Dagger',
      player: 1,
      owner: 1,
      x: caster.x,
      y: caster.y,
      region: 'surface',
      carriedBy: caster.id,
      cost: 1,
    };
    game.artifacts.push(artifact);
    caster.carrying = [];
    (game as any)._lastCasterId = caster.id;

    const resolved = await runSpell(game, 1, {
      name: 'Replication',
      spellCode: 'REPLICATION',
    }, { kind: 'immediate' });

    expect(resolved).toBe(true);
    expect(game.artifacts.filter(entry => entry.name === 'Poisonous Dagger')).toHaveLength(2);
    expect(caster.carrying).toHaveLength(2);
    expect(game.log).toContain('Replication conjures another Poisonous Dagger.');
  });

  it('reports a failed cast when the selected caster has nothing to copy', async () => {
    const game = setupGame();
    (game as any)._lastCasterId = game.avatars[1].id;

    const resolved = await runSpell(game, 1, {
      name: 'Replication',
      spellCode: 'REPLICATION',
    }, { kind: 'immediate' });

    expect(resolved).toBe(false);
    expect(game.log[0]).toContain('No mana was spent');
  });

});

describe('Font of Life and canonical water recognition', () => {
  it('heals an Avatar on an elemental Water site even when an older save lacks isWater', async () => {
    const game = setupGame();
    const avatar = game.avatars[1];
    avatar.life = 15;
    game.board[avatar.y][avatar.x].site = site(
      'elder-ruins',
      'Elder Ruins',
      1,
      ['Water'],
      false,
    );

    const resolved = await runSpell(game, 1, {
      name: 'Font of Life',
      spellCode: 'FONT_OF_LIFE',
    }, { kind: 'immediate' });

    expect(resolved).toBe(true);
    expect(avatar.life).toBe(16);
    expect(game.log[0]).toContain('Font of Life restores 1 life');
  });
});

describe('Waveshaper', () => {
  it('persists the flooded-site marker and log on the selected site', async () => {
    const game = setupGame();
    const avatar = game.avatars[1];
    game.board[avatar.y][avatar.x].site = site('elder-ruins', 'Elder Ruins', 1, ['Water']);
    game.board[avatar.y][avatar.x - 1].site = site('lone-tower', 'Lone Tower', 1, ['Air'], false);

    await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve('lone-tower');
    }, async () => {
      activateAvatarSecondaryForTest(game, 1);
      await Promise.resolve();
    });

    const flooded = game.board[avatar.y][avatar.x - 1].site!;
    expect(isSiteWater(game, flooded, avatar.x - 1, avatar.y)).toBe(true);
    expect(Object.values(flooded.avatarFloodSources ?? {})).toEqual([1]);
    expect(game.log[0]).toContain('Waveshaper floods Lone Tower');
  });
});

describe('Falling Star', () => {
  it('summons Diluvian Kraken from hand without paying its cost or meeting its threshold', async () => {
    const game = setupGame();
    (game as any)._cpuPlayerIds = [1];
    game.turn = 1;
    game.phase = 'Main';
    game.mana[1] = 0;
    const anchor = { x: 0, y: 1 };
    for (const [x, y] of [[0, 1], [1, 1], [0, 2], [1, 2]] as Array<[number, number]>) {
      game.board[y][x].site = site(`star-site-${x}-${y}`, 'Affected Site', 1, ['Air'], false);
    }
    const kraken: Extract<Card, { kind: 'Unit' }> = {
      id: 'diluvian-kraken',
      kind: 'Unit',
      name: 'Diluvian Kraken',
      element: 'Water',
      cost: 8,
      threshold: { Water: 3 },
      power: 8,
      atk: 8,
      def: 8,
      submerge: true,
      spellcaster: false,
    };
    game.handSpells[1].push(kraken);
    game.auras.push({
      id: 'falling-star-aura',
      kind: 'Aura',
      name: 'Falling Star',
      player: 1,
      shape: '2x2',
      anchor,
      _fallingStarTurns: 1,
    } as any);

    endTurnForTest(game);
    expect(game.turn).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 0));

    const summoned = game.board
      .flat()
      .flatMap(cell => cell.units)
      .find(unit => unit.name === 'Diluvian Kraken');
    expect(summoned).toBeDefined();
    expect(game.handSpells[1].some(card => card.id === kraken.id)).toBe(false);
    expect(game.mana[1]).toBe(0);
    expect(game.turn).toBe(2);
    expect(game.log.some(line => line.includes('Diluvian Kraken crashes down'))).toBe(true);
  });
});
