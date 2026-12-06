import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  claimAdventureSite,
  fetchLocalPool,
  forcePlaceSite,
  gainLanceToken,
  getAvatarQuestTileArrival,
  moveUnitTo,
  resolveAshOfEffort,
  pendingMoveOptionsFor,
  resolveMoveAndAttack,
  restoreAvatarQuestCheckpoint,
  startAvatarQuest,
  summarizeAvatarQuestSave,
  threshold,
  traverseAvatarQuestZoneDoor,
  withModalQueueForTest,
  type Card,
  type Game,
  type Token,
} from '../App';
import { runSpell } from '../abilities/spells';
import {
  AVATAR_QUEST_BEACON,
  AVATAR_QUEST_IDS,
  AVATAR_QUEST_QUESTS,
  acceptAvatarQuest,
  completeAvatarQuest,
  hasVisitedAvatarQuestTile,
  recordAvatarQuestAvatarDefeat,
  recordAvatarQuestMinionDefeat,
  saveAvatarQuestCheckpoint,
  visitAvatarQuestTile,
} from './progress';
import { AVATAR_QUEST_ZONES } from './zones';

const zone = AVATAR_QUEST_ZONES['windmill-interior'];
const cards = new Map<string, Card>();
const handNames = ['Wild Boars', 'Overpower', 'Grain Sparrow', 'Bless'];

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    for (const card of await fetchLocalPool()) cards.set(card.name, card);
  } finally {
    vi.unstubAllGlobals();
  }
});

function completeOpeningQuests(game: Game) {
  const progress = game._adventure!.avatarQuest!;
  visitAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
  for (const id of AVATAR_QUEST_IDS) {
    const quest = AVATAR_QUEST_QUESTS[id];
    const enemy = cards.get(quest.enemyName);
    expect(acceptAvatarQuest(progress, id)).toBe(true);
    if (enemy?.kind === 'Avatar') {
      expect(recordAvatarQuestAvatarDefeat(progress, quest.encounterId, 21)).toBe(true);
    } else {
      if (enemy?.kind !== 'Unit') throw new Error(`Missing fixture card: ${quest.enemyName}`);
      expect(recordAvatarQuestMinionDefeat(progress, quest.encounterId, enemy.cost)).toBe(true);
    }
    expect(completeAvatarQuest(progress, id)).toBe(true);
  }
}

async function walk(game: Game, ...tiles: [number, number][]) {
  for (const [x, y] of tiles) {
    await resolveMoveAndAttack(game, 1, game.avatars[1].id, { x, y, region: 'surface' }, { skipAttack: true });
    expect(game.avatars[1]).toMatchObject({ x, y });
  }
}

function day(game: Game) {
  return game._adventure!.campaign!.day;
}

function walkToWindmill(game: Game) {
  return walk(game, [0, 8], [0, 7], [0, 6], [0, 5], [0, 4], [0, 3], [0, 2], [0, 1], [1, 1], [2, 1]);
}

function expectOnePlayerAvatar(game: Game) {
  const avatars = game.board.flatMap(row => row.flatMap(cell => cell.units))
    .filter(unit => unit.id === game.avatars[1].id);
  expect(avatars).toHaveLength(1);
  expect(avatars[0]).toBe(game.avatars[1]);
}

function checkpointStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

function addDepthMinion(game: Game, id: string, x: number, y: number): Token {
  const minion: Token = {
    id, kind: 'Token', name: 'Test Diver', player: 1, element: 'Water',
    x, y, region: 'surface', tapped: false, carrying: [], burrowing: true, submerge: true, power: 1,
  };
  game.board[y][x].units.push(minion);
  return minion;
}

describe('Avatar’s Quest detailed sites', () => {
  it('collapses the interior when the entrance Site is destroyed', async () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    await walkToWindmill(game);
    completeOpeningQuests(game);
    const { x, y } = zone.entrance;
    expect(await claimAdventureSite(game, 1)).toBe(true);
    const occupant = addDepthMinion(game, 'interior-occupant', x, y);
    const card = cards.get('Wild Boars');
    if (card?.kind !== 'Unit') throw new Error('Missing minion card.');
    Object.assign(occupant, { _srcCard: card });
    expect(traverseAvatarQuestZoneDoor(game, occupant.id)).toBe(true);
    const gear = gainLanceToken(game, game.avatars[1]);

    expect(resolveAshOfEffort(game, 1, x, y)).toBe(true);

    expect(game._adventure?.avatarQuestZones?.parked[zone.id]).toBeUndefined();
    expect(game.board[y][x].site).toMatchObject({ name: 'Rubble', rubble: true });
    expect(game.board[y][x].units).toEqual([game.avatars[1]]);
    expect(game.avatars[1]).toMatchObject({ x, y, region: 'surface', carrying: [gear.id] });
    expect(game.cemetery[1].map(entry => entry.id)).toContain(card.id);
    expect(traverseAvatarQuestZoneDoor(game)).toBe(false);
  });

  it('preserves an independently entering minion across save/resume and blocks only its below-surface moves', async () => {
    const opening = startAvatarQuest(handNames.map(name => cards.get(name)!));
    await walkToWindmill(opening);
    completeOpeningQuests(opening);
    const entrance = zone.entrance;
    const outside = addDepthMinion(opening, 'outdoor-minion', entrance.x, entrance.y);
    const entering = addDepthMinion(opening, 'indoor-entrant', entrance.x, entrance.y);
    const lance = gainLanceToken(opening, entering);
    expect(traverseAvatarQuestZoneDoor(opening, entering.id)).toBe(true);
    expect(opening.width).toBe(10);
    expect(opening.board[entrance.y][entrance.x].units.map(unit => unit.id)).toEqual([opening.avatars[1].id, outside.id]);
    expect(outside.avatarQuestEnteredZone).toBeUndefined();
    expect(entering.avatarQuestEnteredZone).toBe(zone.id);
    expect(opening.artifacts.some(artifact => artifact.id === lance.id)).toBe(false);
    expect(pendingMoveOptionsFor(opening, outside, 1)).toContainEqual(expect.objectContaining({ region: 'underground' }));
    expect(moveUnitTo(opening, outside, entrance.x, entrance.y, 'underground')).toBe(true);

    const storage = checkpointStorage();
    expect(saveAvatarQuestCheckpoint('minion-doorway', opening, storage)).toBe(true);
    const game = restoreAvatarQuestCheckpoint('minion-doorway', storage);
    if (!game) throw new Error('Minion doorway checkpoint did not resume.');

    expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    const { x, y } = zone.startTile;
    const entrant = game.board[y][x].units.find(unit => unit.id === entering.id);
    if (entrant?.kind !== 'Token') throw new Error('The entering minion did not resume inside.');
    expect(entrant).toMatchObject({ x, y, region: 'surface', avatarQuestEnteredZone: zone.id, carrying: [lance.id] });
    expect(game.artifacts.find(artifact => artifact.id === lance.id)).toMatchObject({ x, y, carriedBy: entrant.id });
    const resident = addDepthMinion(game, 'indoor-resident', x, y);
    expect(pendingMoveOptionsFor(game, entrant, 1)).not.toContainEqual(expect.objectContaining({ region: 'underground' }));
    expect(moveUnitTo(game, entrant, x, y, 'underground', { sourceMagic: true })).toBe(false);
    expect(pendingMoveOptionsFor(game, resident, 1)).toContainEqual(expect.objectContaining({ region: 'underground' }));
    expect(moveUnitTo(game, resident, x, y, 'underground')).toBe(true);

    await walk(game, [1, 1], [2, 1]);
    expect(moveUnitTo(game, entrant, 2, 1, 'surface')).toBe(true);
    expect(moveUnitTo(game, resident, 2, 1, 'surface')).toBe(true);
    expect(pendingMoveOptionsFor(game, entrant, 1)).not.toContainEqual(expect.objectContaining({ region: 'underwater' }));
    expect(moveUnitTo(game, entrant, 2, 1, 'underwater', { teleport: true })).toBe(false);
    expect(pendingMoveOptionsFor(game, resident, 1)).toContainEqual(expect.objectContaining({ region: 'underwater' }));
    expect(moveUnitTo(game, resident, 2, 1, 'underwater')).toBe(true);

    expect(moveUnitTo(game, entrant, x, y, 'surface')).toBe(true);
    expect(traverseAvatarQuestZoneDoor(game, entrant.id)).toBe(true);
    expect(game.width).toBe(zone.size.w);
    expect(entrant.avatarQuestEnteredZone).toBeUndefined();
    await walk(game, [1, 1], [x, y]);
    expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    expect(game.board[entrance.y][entrance.x].units).toContain(entrant);
    expect(game.artifacts.find(artifact => artifact.id === lance.id)).toMatchObject({ x: entrance.x, y: entrance.y, carriedBy: entrant.id });
    expect(pendingMoveOptionsFor(game, entrant, 1)).toContainEqual(expect.objectContaining({ region: 'underground' }));
  });

  it('keeps an entrant on the surface when The Flood submerges copies of the same minion', async () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    await walkToWindmill(game);
    completeOpeningQuests(game);
    expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    const { x, y } = zone.startTile;
    const resident = addDepthMinion(game, 'flood-resident', x, y);
    const entrant = addDepthMinion(game, 'flood-entrant', x, y);
    entrant.avatarQuestEnteredZone = zone.id;
    const copy = addDepthMinion(game, 'flood-copy', x, y);
    for(const u of [resident,entrant,copy]) u.subTypes=['Merfolk'];
    await withModalQueueForTest(r=>{
      if(r.kind!=='single')throw Error('Expected choice of survivor');
      const pick=r.options.find(o=>o.value===resident.id)??r.options[0];
      r.resolve(pick.value);
    },async()=>expect(await runSpell(game, 1, { name: 'The Flood', spellCode: 'THE_FLOOD' }, { kind: 'immediate' })).toBe(true));
    expect([resident.region, entrant.region, copy.region]).toEqual(['surface', 'surface', 'underwater']);
  });

  it('enters the Windmill, explores on the small board, and preserves both maps through save and resume', async () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    await walkToWindmill(game);
    expect(traverseAvatarQuestZoneDoor(game)).toBe(false);
    expect([game.width, game.height]).toEqual([10, 10]);
    completeOpeningQuests(game);

    expect(await claimAdventureSite(game, 1)).toBe(true);
    const { x, y } = zone.entrance;
    const windmill = game.board[y][x].site;
    const village = game.board[1][1].site;
    expect(windmill).toMatchObject({ name: 'Windmill', controller: 1 });
    expect(village).toMatchObject({ name: 'Simple Village' });
    const avatar = game.avatars[1];
    avatar.life = 17;
    const lance = gainLanceToken(game, avatar);
    const hand = game.handSpells[1].map(card => card.id);
    const openingDay = day(game);
    const progress = game._adventure!.avatarQuest!;
    const openingEssence = progress.essence;
    expect(hasVisitedAvatarQuestTile(progress, 1, 1)).toBe(true);

    expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    expect([game.width, game.height]).toEqual([zone.size.w, zone.size.h]);
    expect(game.avatars[1]).toMatchObject({ ...zone.startTile, id: avatar.id, life: 17, carrying: [lance.id] });
    expect(getAvatarQuestTileArrival(game)).toMatchObject({ ...zone.startTile, map: zone.id, region: 'surface' });
    expectOnePlayerAvatar(game);
    expect(game.artifacts.find(artifact => artifact.id === lance.id)).toMatchObject({ ...zone.startTile, carriedBy: avatar.id });
    expect(game.handSpells[1].map(card => card.id)).toEqual(hand);
    expect(game.board[zone.startTile.y][zone.startTile.x].site?.name).toBe('Road');
    expect(await claimAdventureSite(game, 1)).toBe(false);
    expect(day(game)).toBe(openingDay);
    expect(progress.essence).toBe(openingEssence + 1);

    await walk(game, [1, 1]);
    expect(game.board[1][1].site).toMatchObject({ name: 'Grinding Floor', avatarQuestTerrain: { threshold: {} } });
    expect(traverseAvatarQuestZoneDoor(game)).toBe(false);
    expect(day(game)).toBe(openingDay + 1);
    expect(progress.essence).toBe(openingEssence + 2);
    await walk(game, [0, 1]);
    expect(game.board[1][0].site).toMatchObject({ name: 'Grain Store', controller: null });
    expect(await claimAdventureSite(game, 1)).toBe(false);
    const loot = game.board[1][0].artifacts.find(artifact => artifact.name === 'Torch and Pitchfork');
    expect(loot).toBeDefined();
    expect(day(game)).toBe(openingDay + 2);
    expect(progress.essence).toBe(openingEssence + 3);

    const storage = checkpointStorage();
    expect(saveAvatarQuestCheckpoint('windmill-zone', game, storage)).toBe(true);
    const resumed = restoreAvatarQuestCheckpoint('windmill-zone', storage);
    expect(resumed).not.toBeNull();
    if (!resumed) throw new Error('Windmill checkpoint did not resume.');
    expect([resumed.width, resumed.height]).toEqual([zone.size.w, zone.size.h]);
    expect(resumed.avatars[1]).toMatchObject({ x: 0, y: 1, id: avatar.id, life: 17, carrying: [lance.id] });
    expect(getAvatarQuestTileArrival(resumed)).toBeUndefined();
    expectOnePlayerAvatar(resumed);
    expect(resumed.handSpells[1].map(card => card.id)).toEqual(hand);
    expect(summarizeAvatarQuestSave(resumed)).toMatchObject({
      day: openingDay + 2,
      essence: openingEssence + 3,
      location: 'Windmill Interior · Grain Store',
    });
    expect(resumed.board[1][0].artifacts.filter(artifact => artifact.name === loot!.name).map(artifact => artifact.id)).toEqual([loot!.id]);

    await walk(resumed, [1, 1], [zone.startTile.x, zone.startTile.y]);
    const departureDay = day(resumed);
    expect(traverseAvatarQuestZoneDoor(resumed)).toBe(true);
    expect(day(resumed)).toBe(departureDay);
    expect([resumed.width, resumed.height]).toEqual([10, 10]);
    expect(resumed.avatars[1]).toMatchObject({ x, y, id: avatar.id, life: 17, carrying: [lance.id] });
    expectOnePlayerAvatar(resumed);
    expect(resumed.board[y][x].site).toMatchObject({ id: windmill!.id, controller: 1 });
    expect(resumed.board[1][1].site).toMatchObject({ id: village!.id });
    expect(resumed.artifacts.find(artifact => artifact.id === lance.id)).toMatchObject({ x, y, carriedBy: avatar.id });

    expect(traverseAvatarQuestZoneDoor(resumed)).toBe(true);
    await walk(resumed, [1, 1], [0, 1]);
    expect(resumed._adventure!.avatarQuest!.essence).toBe(openingEssence + 3);
    expect(resumed.board[1][0].site?.controller).toBeNull();
    expect(resumed.board[1][0].artifacts.filter(artifact => artifact.name === loot!.name).map(artifact => artifact.id)).toEqual([loot!.id]);
  });

  it('counts an outdoor claim toward the Site limit while claiming inside', async () => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    await walkToWindmill(game);
    completeOpeningQuests(game);
    game._adventure!.avatarQuest!.essence = 0;
    expect(await claimAdventureSite(game, 1)).toBe(true);
    const exterior = game.board[zone.entrance.y][zone.entrance.x].site!;

    expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    await walk(game, [1, 1], [0, 1]);
    const atlasSite = cards.get('Steppe');
    if (atlasSite?.kind !== 'Site') throw new Error('Missing Steppe.');
    forcePlaceSite(game, 1, 0, 2, atlasSite);
    const neutral = game.board[2][0].site!;
    neutral.controller = null;
    await walk(game, [0, 2]);
    await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error('Expected a cross-zone Site choice.');
      expect(request.options).toEqual([{ label: 'Windmill · Humble Village', value: exterior.id }]);
      request.resolve(exterior.id);
    }, async () => expect(await claimAdventureSite(game, 1)).toBe(true));
    expect(neutral.controller).toBe(1);
    expect(exterior.controller).toBeNull();
  });

  it.each(['inside', 'outside'] as const)('updates older terrain in both maps when resuming %s', async location => {
    const game = startAvatarQuest(handNames.map(name => cards.get(name)!));
    const overworld = game._adventure!.scenario!;
    const mountainStub = overworld.tiles['6,2'].cards.find(stub => stub.name === 'Mountain')!;
    const mountainCard = mountainStub.card;
    if (mountainCard?.kind !== 'Site') throw new Error('Missing Mountain.');
    mountainCard.elements = ['Earth'];
    mountainCard.avatarQuestTerrain = { threshold: { Earth: 1 } };
    await walkToWindmill(game);
    completeOpeningQuests(game);
    await walk(game, [3, 1], [4, 1], [5, 1], [6, 1], [6, 2]);
    const mountain = game.board[2][6].site!;
    expect(threshold(game, 1)).toMatchObject({ Earth: 1 });
    await walk(game, [6, 1], [5, 1], [4, 1], [3, 1], [2, 1]);

    expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    await walk(game, [1, 1], [0, 1]);
    const interior = game._adventure!.scenario!;
    const grainStore = game.board[1][0].site!;
    const hamlet = cards.get('Hamlet');
    Object.assign(grainStore, { name: 'Hamlet', controller: 1, _srcCard: hamlet });
    Object.assign(interior.tiles['0,1'].cards.find(stub => stub.name === 'Grain Store')!, { name: 'Hamlet', card: hamlet });
    Object.assign(interior.tiles['2,0'].cards.find(stub => stub.name === 'Mill Foundation')!, { name: 'Bedrock', card: cards.get('Bedrock') });
    game._adventure!.claimedSites['0,1'] = 1;
    const loot = game.board[1][0].artifacts.find(artifact => artifact.name === 'Torch and Pitchfork')!;
    if (location === 'outside') {
      await walk(game, [1, 1], [1, 2]);
      expect(traverseAvatarQuestZoneDoor(game)).toBe(true);
    }

    const storage = checkpointStorage();
    expect(saveAvatarQuestCheckpoint('old-terrain', game, storage)).toBe(true);
    const resumed = restoreAvatarQuestCheckpoint('old-terrain', storage);
    if (!resumed) throw new Error('Legacy terrain checkpoint did not resume.');
    const runtime = resumed._adventure!;
    const parked = runtime.avatarQuestZones!.parked;
    const mill = parked['windmill-interior'] ?? { board: resumed.board, scenario: runtime.scenario!, claimedSites: runtime.claimedSites };
    const realm = parked.overworld ?? { board: resumed.board, scenario: runtime.scenario! };
    expect(mill.board[1][0].site).toMatchObject({ id: grainStore.id, name: 'Grain Store', controller: null, avatarQuestTerrain: { threshold: {} } });
    expect(mill.claimedSites['0,1']).toBeNull();
    expect(mill.board[1][0].artifacts.map(artifact => artifact.id)).toContain(loot.id);
    expect(mill.scenario.tiles['2,0'].cards[0]).toMatchObject({ name: 'Mill Foundation', card: { avatarQuestTerrain: { threshold: {} } } });
    expect(realm.board[2][6].site).toMatchObject({ id: mountain.id, elements: ['Air'], avatarQuestTerrain: { threshold: { Air: 1 } } });
    expect(realm.scenario.tiles['6,2'].cards[0].card).toMatchObject({ avatarQuestTerrain: { threshold: { Air: 1 } } });
  });
});
