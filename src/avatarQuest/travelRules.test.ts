import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  avatarQuestCombatActive,
  avatarQuestTileHasHostiles,
  damageUnit,
  endTurnForTest,
  fetchLocalPool,
  getAvatarQuestBoardTravelOptions,
  getAvatarQuestCombatTurnHint,
  getAvatarQuestMapView,
  getAvatarQuestTileArrival,
  pendingMoveDirectAttackTargetsAt,
  pendingMoveOptionsFor,
  resolveMoveAndAttack,
  startAvatarQuest,
  takeAvatarQuestCombatIntro,
  takeAvatarQuestNpcEntry,
  travelByAvatarQuestBoard,
  travelByAvatarQuestMap,
  withModalQueueForTest,
  type Card,
  type Game,
  type Region,
  type Token,
  type Unit,
} from '../App';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_RAT_ENCOUNTER_ID,
  acceptAvatarQuest,
  completeAvatarQuest,
  recordAvatarQuestMinionDefeat,
  visitAvatarQuestTile,
} from './progress';
import { createQuestProject } from './questProject';

let startingCards: Card[];

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    const pool = await fetchLocalPool();
    startingCards = ['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless']
      .map(name => pool.find(card => card.name === name)!);
  } finally {
    vi.unstubAllGlobals();
  }
});

function reveal(game: Game, ...tiles: [number, number][]) {
  for (const [x, y] of tiles) {
    const tile = game._adventure!.scenario!.tiles[`${x},${y}`];
    tile.revealed = true;
    tile.fog = false;
  }
}

function addMinion(game: Game, player: Token['player'], x: number, y: number, region: Region = 'surface'): Token {
  const unit: Token = {
    id: `fixture-${player}`,
    kind: 'Token',
    name: player === 1 ? 'Foot Soldier' : 'Enemy Scout',
    element: 'Earth',
    player, x, y, region,
    power: 1,
    damage: 0,
    tapped: false,
    carrying: [],
  };
  game.board[y][x].units.push(unit);
  return unit;
}

function move(game: Game, unit: Unit, x: number, y: number, region: Region = 'surface') {
  return resolveMoveAndAttack(game, 1, unit.id, { x, y, region }, { skipAttack: true });
}

function day(game: Game) {
  return game._adventure!.campaign!.day;
}

describe('Avatar’s Quest travel', () => {
  it('offers another board destination after safe travel and closes travel at hostile contact', async () => {
    const game = startAvatarQuest(startingCards);
    const avatar = game.avatars[1];
    const springRiver = { x: 0, y: 8, region: 'surface' as const };
    const northRiver = { x: 0, y: 7, region: 'surface' as const };

    expect(getAvatarQuestBoardTravelOptions(game)).toContainEqual({ ...springRiver, steps: 1 });
    expect(await travelByAvatarQuestBoard(game, springRiver)).toBe(true);
    expect(getAvatarQuestBoardTravelOptions(game)).toContainEqual({ ...northRiver, steps: 1 });
    expect(await travelByAvatarQuestBoard(game, northRiver)).toBe(true);
    expect(day(game)).toBe(3);
    expect(avatar.tapped).toBe(false);

    addMinion(game, 2, springRiver.x, springRiver.y, 'underwater');
    expect(await travelByAvatarQuestBoard(game, springRiver)).toBe(true);
    expect(avatarQuestCombatActive(game)).toBe(true);
    expect(avatar.tapped).toBe(false);
    expect(getAvatarQuestBoardTravelOptions(game)).toEqual([]);
    expect(await travelByAvatarQuestBoard(game, northRiver)).toBe(false);
    expect(day(game)).toBe(4);
  });

  it('finds a revealed detour around an underwater foe and keeps the Avatar untapped', async () => {
    const game = startAvatarQuest(startingCards);
    const avatar = game.avatars[1];
    expect(getAvatarQuestTileArrival(game)).toBeUndefined();
    addMinion(game, 2, 0, 8, 'underwater');

    // The direct route is contested and the longer route starts in fog.
    expect(pendingMoveOptionsFor(game, avatar, 1)).not.toContainEqual(expect.objectContaining({ x: 0, y: 7 }));
    const initialMap = getAvatarQuestMapView(game);
    expect(initialMap.tiles.find(tile => tile.x === 6 && tile.y === 0)).toMatchObject({ name: 'Unexplored', state: 'unexplored' });
    expect(initialMap.tiles.find(tile => tile.x === 0 && tile.y === 8)).toMatchObject({ state: 'hostile' });
    expect(initialMap.routes.has('0,8')).toBe(false);
    expect(await travelByAvatarQuestMap(game, { x: 0, y: 8 })).toBe(false);
    expect(await travelByAvatarQuestMap(game, { x: 6, y: 0 })).toBe(false);
    reveal(game, [1, 9], [1, 8], [1, 7], [0, 7]);
    expect(pendingMoveOptionsFor(game, avatar, 1)).toContainEqual(expect.objectContaining({ x: 0, y: 7 }));
    expect(getAvatarQuestMapView(game).routes.get('0,7')).toHaveLength(4);

    expect(await travelByAvatarQuestMap(game, { x: 0, y: 7 })).toBe(true);

    expect(avatar).toMatchObject({ x: 0, y: 7, tapped: false });
    expect(day(game)).toBe(5);
    expect(avatarQuestCombatActive(game)).toBe(false);

    const essence = game._adventure!.avatarQuest!.essence;
    await move(game, avatar, 0, 9);
    expect(avatar).toMatchObject({ x: 0, y: 9, tapped: false });
    expect(day(game)).toBe(9);
    expect(game._adventure!.avatarQuest!.essence).toBe(essence);
  });

  it('tracks only the latest Avatar landing, including a return to an earlier tile', async () => {
    const game = startAvatarQuest(startingCards);
    const avatar = game.avatars[1];
    reveal(game, [0, 8], [0, 7]);
    expect(await travelByAvatarQuestMap(game, { x: 0, y: 7 })).toBe(true);
    const first = getAvatarQuestTileArrival(game);
    expect(first).toMatchObject({ map: 'overworld', x: 0, y: 7, region: 'surface' });
    const ally = addMinion(game, 1, 0, 9);
    await move(game, ally, 0, 8);
    expect(getAvatarQuestTileArrival(game)).toBe(first);
    await move(game, avatar, 0, 9);
    expect(getAvatarQuestTileArrival(game)).toMatchObject({ x: 0, y: 9 });
    await move(game, avatar, 0, 7);
    expect(getAvatarQuestTileArrival(game)).toMatchObject({ x: 0, y: 7 });
    expect(getAvatarQuestTileArrival(game)?.id).not.toBe(first?.id);
  });

  it('passes an optional quest giver en route and opens the offer on a deliberate stop', async () => {
    const game = startAvatarQuest(startingCards);
    const progress = game._adventure!.avatarQuest!;
    expect(acceptAvatarQuest(progress, 'granary')).toBe(true);
    expect(recordAvatarQuestMinionDefeat(progress, AVATAR_QUEST_RAT_ENCOUNTER_ID, 1)).toBe(true);
    expect(visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y)).toBe(true);
    expect(completeAvatarQuest(progress, 'granary')).toBe(true);
    reveal(game, [0, 8], [0, 7]);

    expect(await travelByAvatarQuestMap(game, { x: 0, y: 7 })).toBe(true);
    expect(game.avatars[1]).toMatchObject({ x: 0, y: 7, tapped: false });
    expect(day(game)).toBe(3);
    expect(takeAvatarQuestNpcEntry(game)).toBeNull();

    expect(await travelByAvatarQuestBoard(game, { x: 0, y: 8, region: 'surface' })).toBe(true);
    expect(getAvatarQuestBoardTravelOptions(game)).toEqual([]);
    expect(takeAvatarQuestNpcEntry(game)).toEqual({ authoredId: 'river-road-cache' });
  });

  it('still stops at a main quest giver while following a longer safe route', async () => {
    const game = startAvatarQuest(startingCards);
    await move(game, game.avatars[1], 0, 8);
    const beacon = game._adventure!.scenario!.tiles['1,8'];
    beacon.revealed = false;
    beacon.fog = true;
    reveal(game, [0, 9], [1, 9]);

    expect(getAvatarQuestMapView(game).routes.get('1,9')).toEqual([{ x: 0, y: 9 }, { x: 1, y: 9 }]);
    expect(await travelByAvatarQuestMap(game, { x: 1, y: 9 })).toBe(true);
    expect(game.avatars[1]).toMatchObject({ x: 0, y: 9 });
    expect(takeAvatarQuestNpcEntry(game)).toBe('granary');
  });

  it('keeps authored campaign quest stops on longer safe routes', async () => {
    const project = createQuestProject();
    project.overworld.tiles['0,7'] = { site: 'Road' };
    project.quests.push({
      id: 'guide-quest', title: 'The North Road', npc: 'Guide', giver: { mapId: 'overworld', x: 0, y: 8 },
      offer: 'Walk to the end of the road.', thanks: 'Welcome back.', rewardEssence: 1,
      objectives: [{ id: 'walk', kind: 'visit', mapId: 'overworld', x: 0, y: 7 }],
    });
    const game = startAvatarQuest(startingCards, null, project);
    reveal(game, [0, 8], [0, 7]);

    expect(await travelByAvatarQuestMap(game, { x: 0, y: 7 })).toBe(true);
    expect(game.avatars[1]).toMatchObject({ x: 0, y: 8 });
    expect(takeAvatarQuestNpcEntry(game)).toEqual({ authoredId: 'guide-quest' });
  });

  it('charges no days for allied minion travel or ending turns', async () => {
    const game = startAvatarQuest(startingCards);
    const minion = addMinion(game, 1, 0, 9);
    reveal(game, [1, 8], [2, 8]);

    await move(game, minion, 2, 8);

    expect(minion).toMatchObject({ x: 2, y: 8, tapped: false });
    expect(day(game)).toBe(1);

    const enemy = addMinion(game, 2, 1, 8, 'underground');
    await move(game, minion, 1, 8);
    expect(minion).toMatchObject({ x: 1, y: 8, tapped: false });
    expect(avatarQuestCombatActive(game)).toBe(true);
    expect(getAvatarQuestMapView(game)).toMatchObject({ travelBlocked: 'Finish combat to travel from the map.' });
    expect(await travelByAvatarQuestMap(game, { x: 0, y: 9 })).toBe(false);
    expect(day(game)).toBe(1);
    expect(takeAvatarQuestCombatIntro(game)).toMatchObject({ enemyName: 'Enemy Scout' });
    damageUnit(game, enemy, 1, { sourceUnit: minion });

    endTurnForTest(game);
    if (game.turn === 2) endTurnForTest(game);
    expect(game.turn).toBe(1);
    expect(day(game)).toBe(1);
  });

  it('lets the Avatar act first when a hostile tile triggers combat across regions', async () => {
    const game = startAvatarQuest(startingCards);
    const avatar = game.avatars[1];
    const enemy = addMinion(game, 2, 0, 8, 'underwater');

    expect(avatarQuestCombatActive(game)).toBe(false);
    await move(game, avatar, 0, 8);
    expect(avatar).toMatchObject({ x: 0, y: 8, life: 20, tapped: false });
    expect(day(game)).toBe(2);
    expect(avatarQuestCombatActive(game)).toBe(true);
    expect(takeAvatarQuestCombatIntro(game)).toMatchObject({ enemyName: 'Enemy Scout' });
    expect(getAvatarQuestCombatTurnHint(game)).toBeNull();
    expect(getAvatarQuestTileArrival(game)).toMatchObject({ x: 0, y: 8, region: 'surface' });
    addMinion(game, 1, 0, 8);

    await move(game, avatar, 1, 8);
    expect(avatar).toMatchObject({ x: 1, y: 8, tapped: true });
    expect(day(game)).toBe(3);
    expect(avatarQuestCombatActive(game)).toBe(true);
    expect(getAvatarQuestCombatTurnHint(game)).toContain('Sorcerer is tapped. Ready allies can still act. Choose End Turn');
    game.resolving = true;
    expect(getAvatarQuestCombatTurnHint(game)).toBeNull();
    game.resolving = false;

    await move(game, avatar, 2, 8);
    expect(avatar).toMatchObject({ x: 1, y: 8, tapped: true });
    expect(day(game)).toBe(3);

    damageUnit(game, enemy, 1, { sourceUnit: avatar });
    expect(avatarQuestCombatActive(game)).toBe(false);
    expect(getAvatarQuestCombatTurnHint(game)).toBeNull();
    await move(game, avatar, 2, 8);
    expect(avatar).toMatchObject({ x: 2, y: 8, tapped: true });
    expect(day(game)).toBe(4);
  });

  it.each(['surface', 'underwater', 'underground', 'void'] as const)(
    'recognizes an opposing unit in the %s as a threat in the tile',
    (region) => {
      const game = startAvatarQuest(startingCards);
      addMinion(game, 2, 0, 8, region);
      expect(avatarQuestTileHasHostiles(game, 0, 8)).toBe(true);
      expect(avatarQuestTileHasHostiles(game, 0, 9)).toBe(false);
    },
  );

  it('offers separate choices for matching enemies and strikes the chosen one', async () => {
    const game = startAvatarQuest(startingCards);
    const avatar = game.avatars[1];
    const first = addMinion(game, 2, avatar.x, avatar.y);
    const second = Object.assign(addMinion(game, 2, avatar.x, avatar.y), { id: 'second-enemy' });
    const submerged = Object.assign(addMinion(game, 2, avatar.x, avatar.y, 'underwater'), { id: 'submerged-enemy' });
    const move = { unit: avatar, pending: { pid: 1 as const, unitId: avatar.id }, options: pendingMoveOptionsFor(game, avatar, 1) };
    const targets = pendingMoveDirectAttackTargetsAt(game, move, avatar.x, avatar.y);
    expect(targets.map(option => option.unit.id)).toEqual([first.id, second.id]);
    expect(targets.map(option => option.destination.region)).toEqual(['surface', 'surface']);

    await withModalQueueForTest(request => {
      if (request.kind !== 'confirm') throw new Error(`Unexpected prompt: ${request.title}`);
      if (request.title === 'Defend') request.resolve(false);
      else if (request.title === 'Sorcerer — Confirm Attack') request.resolve(true);
      else throw new Error(`Unexpected prompt: ${request.title}`);
    }, () => resolveMoveAndAttack(game, 1, avatar.id, targets[1].destination, { preferredTargetUnitId: second.id, quickAttack: true }));
    const unitsAtTile = game.board[avatar.y][avatar.x].units;
    expect(unitsAtTile).toContain(first);
    expect(unitsAtTile).toContain(submerged);
    expect(unitsAtTile).not.toContain(second);
  });

  it('does not count revealed terrain with a hidden hostile encounter as a safe passage', () => {
    const game = startAvatarQuest(startingCards);
    const avatar = game.avatars[1];
    game._adventure!.scenario!.tiles['0,8'].cards.push({
      id: 'burrowed-rats-fixture',
      name: 'Sewer Rats',
      kind: 'Unit',
      region: 'underground',
      alignment: 'hostile',
      faceDown: true,
    });
    reveal(game, [0, 8], [0, 7]);

    expect(avatarQuestTileHasHostiles(game, 0, 8)).toBe(true);
    expect(pendingMoveOptionsFor(game, avatar, 1)).not.toContainEqual(expect.objectContaining({ x: 0, y: 7 }));
  });
});
