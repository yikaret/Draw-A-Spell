import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parsePlayerShelfEntries,
  playerShelfStorageKey,
  readStoredLayoutMode,
} from './App';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('player identity persistence', () => {
  it('uses portrait mode for first-time users while preserving an explicit landscape choice', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => null,
      },
    });
    expect(readStoredLayoutMode()).toBe('portrait');

    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => 'landscape',
      },
    });
    expect(readStoredLayoutMode()).toBe('landscape');
  });

  it('isolates local deck shelves by normalized generated username', () => {
    expect(playerShelfStorageKey()).toBe('sorcery.playerShelfDecks');
    expect(playerShelfStorageKey(' arcane-spire-1234 ')).toBe(
      'sorcery.playerShelfDecks.v2.ARCANE-SPIRE-1234',
    );
    expect(playerShelfStorageKey('frost atlas/42')).toBe(
      'sorcery.playerShelfDecks.v2.FROST%20ATLAS%2F42',
    );
  });

  it('accepts valid saved decks and rejects malformed cloud payload entries', () => {
    const valid = {
      id: 'deck-1',
      name: 'Fire Test',
      savedAt: 123,
      decks: {
        atlas: [{ id: 'site-1', kind: 'Site', name: 'Rubble', elements: [] }],
        spellbook: [],
      },
    };
    const result = parsePlayerShelfEntries([
      valid,
      null,
      { id: 'missing-decks', name: 'Broken' },
      { id: 'bad-atlas', name: 'Broken', decks: { atlas: null, spellbook: [] } },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('deck-1');
    expect(result[0]?.decks.atlas).toHaveLength(1);
    expect(result[0]?.decks.collection).toEqual([]);
    expect(result[0]?.decks.avatar).toBeNull();
  });
});
