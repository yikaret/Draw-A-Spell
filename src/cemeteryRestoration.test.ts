import { describe, expect, it } from 'vitest';
import {
  forcePlaceSite,
  restoreArtifactFromCemetery,
  restoreMinionFromCemetery,
  startGameForTest,
  type Card,
} from './App';

const avatarCard = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name: 'Sorcerer',
  element: 'Air',
  power: 1,
  life: 20,
  code: 'SORCERER',
});

const createGame = () => startGameForTest({
  avatars: {
    1: { card: avatarCard('avatar-1') },
    2: { card: avatarCard('avatar-2') },
  },
  decks: {
    1: { atlas: [], spellbook: [] },
    2: { atlas: [], spellbook: [] },
  },
});

describe('cemetery card restoration', () => {
  it('conjures the actual broken artifact card instead of a placeholder sprite', () => {
    const game = createGame();
    const weapon: Extract<Card, { kind: 'ArtifactCard' }> = {
      id: 'broken-card',
      kind: 'ArtifactCard',
      name: 'Moonblade',
      cost: 2,
      image: '/cards/moonblade.webp',
      subTypes: ['Weapon'],
    };
    game.cemetery[2].push(weapon);

    const restored = restoreArtifactFromCemetery(game, 1, 2, weapon.id, 1, 1);

    expect(restored).not.toBeNull();
    expect(game.cemetery[2]).not.toContain(weapon);
    expect(restored).toMatchObject({
      name: 'Moonblade',
      image: '/cards/moonblade.webp',
      subTypes: ['Weapon'],
      owner: 1,
    });
    expect((restored as any)._srcCard).toBe(weapon);
    expect((restored as any)._cardOwnerPid).toBe(2);
    expect(game.artifacts.some(artifact => /^Broken (Weapon|Armor)$/.test(artifact.name))).toBe(false);
    expect(game.board[1][1].artifacts).toContain(restored);
  });

  it('summons the actual minion card and runs the shared cemetery summon path', () => {
    const game = createGame();
    forcePlaceSite(game, 1, 1, 1, {
      id: 'test-site',
      kind: 'Site',
      name: 'Test Outpost',
      elements: ['Earth'],
    });
    const minion: Extract<Card, { kind: 'Unit' }> = {
      id: 'restored-minion',
      kind: 'Unit',
      name: 'Test Revenant',
      element: 'Earth',
      cost: 2,
      threshold: {},
      power: 3,
      image: '/cards/test-revenant.webp',
      subTypes: ['Undead'],
      spellcaster: undefined,
    };
    game.cemetery[1].push(minion);

    const restored = restoreMinionFromCemetery(game, 1, minion.id, 1, 1);

    expect(restored).not.toBeNull();
    expect(game.cemetery[1]).not.toContain(minion);
    expect(restored).toMatchObject({
      name: 'Test Revenant',
      image: '/cards/test-revenant.webp',
      subTypes: ['Undead'],
      player: 1,
    });
    expect((restored as any)._srcCard).toBe(minion);
    expect((restored as any)._summonSource).toBe('cemetery');
    expect(game.board[1][1].units).toContain(restored);
  });
});
