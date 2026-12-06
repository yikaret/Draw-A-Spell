import { describe, expect, it } from 'vitest';
import {
  beginTurnForTest,
  availableMana,
  forcePlaceSite,
  printedSiteAbilityThreshold,
  siteAbilitiesSuppressedAt,
  startGameForTest,
  type Artifact,
  type Card,
} from './App';

const avatar = (id: string, player: 1 | 2): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name: player === 1 ? 'Sorcerer' : 'Flamecaller',
  element: player === 1 ? 'Air' : 'Fire',
  power: 1,
  life: 20,
  code: player === 1 ? 'SORCERER' : 'FLAMECALLER',
});

const siteCard = (
  id: string,
  name: string,
  elements: Array<'Air' | 'Earth' | 'Fire' | 'Water'>,
  text?: string,
): Extract<Card, { kind: 'Site' }> => ({
  id,
  kind: 'Site',
  name,
  elements,
  text,
});

const setupGame = () => startGameForTest({
  avatars: {
    1: { card: avatar('p1-avatar', 1) },
    2: { card: avatar('p2-avatar', 2) },
  },
  decks: {
    1: { atlas: [], spellbook: [] },
    2: { atlas: [], spellbook: [] },
  },
});

describe('printed site ability thresholds', () => {
  it('parses repeated affinity symbols at the start of site rules text', () => {
    const cloudCity = {
      id: 'cloud-city',
      type: 'Site' as const,
      name: 'Cloud City',
      controller: 1 as const,
      elements: ['Air' as const],
      isWater: false,
      text: '(A)(A)(A) — Once on your turn, this site may fly to a nearby void.',
    };

    expect(printedSiteAbilityThreshold(cloudCity)).toEqual({ Air: 3 });
  });

  it('gives City of Glass only one mana until Air affinity is available', () => {
    const game = setupGame();
    const cityCard = siteCard(
      'city-card',
      'City of Glass',
      [],
      '(A) — Provides (2) instead but is destroyed when damaged.',
    );

    forcePlaceSite(game, 1, 1, 1, cityCard);
    const city = game.board[1][1].site!;

    expect(game.mana[1]).toBe(1);
    expect(siteAbilitiesSuppressedAt(game, 1, 1, city)).toBe(true);

    const shrine: Artifact = {
      id: 'shrine',
      kind: 'Artifact',
      name: 'Shrine of the Dragonlord',
      player: 1,
      owner: 1,
      x: 1,
      y: 1,
      region: 'surface',
      carriedBy: null,
      isMonument: true,
    };
    game.artifacts.push(shrine);
    game.board[1][1].artifacts.push(shrine);

    expect(game.mana[1]).toBe(1);
    expect(siteAbilitiesSuppressedAt(game, 1, 1, city)).toBe(false);
    expect(availableMana(game, 1)).toBe(3);

    game.mana[1] = 0;
    beginTurnForTest(game);

    expect(game.mana[1]).toBe(3);
    game.artifacts = game.artifacts.filter(artifact => artifact.id !== shrine.id);
    expect(availableMana(game, 1)).toBe(1);
  });

  it('does not resolve a threshold-gated Genesis ability until its affinity is met', () => {
    const insufficient = setupGame();
    forcePlaceSite(
      insufficient,
      1,
      1,
      1,
      siteCard('merlin-low', "Merlin's Tower", ['Air'], "(A)(A)(A) – Genesis → This turn, gains Spellcaster and its next magic costs (3) less."),
    );
    expect((insufficient as any)._spellDiscount?.[1] ?? 0).toBe(0);
    expect(insufficient.log.some((line) => /Merlin's Tower.*requires/i.test(line))).toBe(true);

    const sufficient = setupGame();
    forcePlaceSite(sufficient, 1, 0, 1, siteCard('air-one', 'Air Site One', ['Air']));
    forcePlaceSite(sufficient, 1, 2, 1, siteCard('air-two', 'Air Site Two', ['Air']));
    forcePlaceSite(
      sufficient,
      1,
      1,
      1,
      siteCard('merlin-ready', "Merlin's Tower", ['Air'], "(A)(A)(A) – Genesis → This turn, gains Spellcaster and its next magic costs (3) less."),
    );
    expect((sufficient.board[1][1].site as any)._merlinTurn).toBe(sufficient.turnNumber);
    expect((sufficient as any)._spellDiscount?.[1]??0).toBe(0); // This is the site's discount, not the player's.
  });
});
