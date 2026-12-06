import { describe, expect, it } from 'vitest';
import { resolveAshOfEffort, startGameForTest, type Artifact, type Card, type Game, type Region, type Token } from '../App';
import { createAvatarQuestProgress } from './progress';

function realm(quest: boolean) {
  const avatar: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1,
  };
  const game = startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  const { x, y } = game.avatars[1];
  const cell = game.board[y][x];
  const key = `${x},${y}`;
  cell.site = {
    id: 'river', type: 'Site', name: 'Spring River', controller: 1, elements: ['Water'], isWater: true,
  };
  if (quest) {
    game._adventure = {
      enabled: true, coopPlayers: 1, scenario: null, villain: 2, inventory: { 1: [], 2: [] },
      rarityCaps: { Ordinary: 4, Exceptional: 3, Elite: 2, Unique: 1 },
      claimedSites: { [key]: 1 }, seatClaims: { [key]: 1 }, avatarQuest: createAvatarQuestProgress(),
    };
  }
  return { game, x, y, cell, key };
}

function placeMinion(game: Game, name: string, player: 1 | 2, region: Region, npc = false) {
  const { x, y } = game.avatars[1];
  const card: Extract<Card, { kind: 'Unit' }> = {
    id: `${name}-card`, kind: 'Unit', name, element: 'Earth', cost: 2, threshold: {}, power: 1, spellcaster: false,
  };
  const unit: Token & { _srcCard: typeof card; _adventureNpc?: true } = {
    id: `${name}-unit`, kind: 'Token', name, element: card.element, player, x, y, region,
    tapped: false, power: card.power, damage: 0, carrying: [], _srcCard: card,
  };
  if (npc) unit._adventureNpc = true;
  game.board[y][x].units.push(unit);
  return { unit, card };
}

function carryArtifact(game: Game, carrier: Token, name: string) {
  const { x, y, region, player } = carrier;
  const card: Extract<Card, { kind: 'ArtifactCard' }> = { id: `${name}-card`, kind: 'ArtifactCard', name, cost: 1 };
  const item: Artifact & { _srcCard: typeof card } = {
    id: `${name}-item`, kind: 'Artifact', name, player, owner: player, x, y, region,
    carriedBy: carrier.id, _srcCard: card,
  };
  game.artifacts.push(item);
  carrier.carrying.push(item.id);
  return { item, card };
}

describe('Avatar’s Quest site destruction', () => {
  it('clears occupants across layers, banishes NPC equipment, and surfaces Avatars', () => {
    const { game, x, y, cell, key } = realm(true);
    const avatar = game.avatars[1];
    avatar.region = 'underwater';
    avatar.life = 11;
    const ally = placeMinion(game, 'Black Cat', 1, 'underground');
    const enemy = placeMinion(game, 'Enemy Guard', 2, 'underwater');
    const guide = placeMinion(game, 'Friendly Guide', 1, 'surface', true);
    const playerGear = carryArtifact(game, ally.unit, 'Gilded Aegis');
    const npcGear = carryArtifact(game, enemy.unit, 'NPC Equipment');

    expect(resolveAshOfEffort(game, 1, x, y)).toBe(true);

    expect(cell.site).toMatchObject({ name: 'Rubble', rubble: true, controller: null });
    expect(game._adventure?.claimedSites[key]).toBeNull();
    expect(game._adventure?.seatClaims?.[key]).toBeNull();
    expect(cell.units).toEqual([avatar]);
    expect(avatar).toMatchObject({ x, y, region: 'surface', life: 11 });
    expect(game.cemetery[1].map(card => card.id)).toContain(ally.card.id);
    expect(game.cemetery[1].map(card => card.id)).not.toContain(guide.card.id);
    expect(game.cemetery[2]).toHaveLength(0);
    expect(game.banished[2].map(card => card.id)).toEqual([npcGear.card.id]);
    expect(game.artifacts.map(item => item.id)).not.toContain(npcGear.item.id);
    expect(cell.artifacts).toContainEqual(expect.objectContaining({ id: playerGear.item.id, carriedBy: null }));
  });

  it('preserves the normal Ash of Effort effect outside Avatar’s Quest', () => {
    const { game, x, y, cell } = realm(false);
    const ally = placeMinion(game, 'Ordinary Minion', 1, 'underground');

    expect(resolveAshOfEffort(game, 1, x, y)).toBe(true);
    expect(cell.site?.rubble).toBe(true);
    expect(cell.units).toContain(ally.unit);
    expect(ally.unit.region).toBe('underground');
    expect(game.cemetery[1].map(card => card.id)).not.toContain(ally.card.id);
  });
});
