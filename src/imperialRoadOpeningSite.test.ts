import { describe, expect, it } from 'vitest';
import {
  forcePlaceSite,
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

const siteCard = (id: string): Extract<Card, { kind: 'Site' }> => ({
  id,
  kind: 'Site',
  name: 'Test Outpost',
  elements: ['Earth'],
});

describe('Imperial Road and the opening site rule', () => {
  it('does not let a forced remote site satisfy the opponent opening-site requirement', () => {
    const game = startGameForTest({
      avatars: {
        1: { card: avatarCard('avatar-1') },
        2: { card: avatarCard('avatar-2') },
      },
      decks: {
        1: { atlas: [], spellbook: [] },
        2: { atlas: [], spellbook: [] },
      },
    });
    game.firstTurnSiteLock[2] = true;

    forcePlaceSite(game, 2, 3, 1, siteCard('imperial-road-site'), 'Imperial Road');

    expect(game.board[1][3].site?.controller).toBe(2);
    expect(game.firstTurnSiteLock[2]).toBe(true);
  });

  it('completes the requirement when a site is placed on the Avatar starting tile', () => {
    const game = startGameForTest({
      avatars: {
        1: { card: avatarCard('avatar-1') },
        2: { card: avatarCard('avatar-2') },
      },
      decks: {
        1: { atlas: [], spellbook: [] },
        2: { atlas: [], spellbook: [] },
      },
    });
    game.firstTurnSiteLock[2] = true;
    const startX = game.avatars[2].x;
    const startY = game.avatars[2].y;

    forcePlaceSite(game, 2, startX, startY, siteCard('opening-site'), 'Imperial Road');

    expect(game.firstTurnSiteLock[2]).toBe(false);
  });
});
