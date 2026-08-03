import { describe, expect, it } from 'vitest';
import {
  collectUnitSideHands,
  processOmphalosAtEndOfTurn,
  startGameForTest,
  type Artifact,
  type Card,
  type Token,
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

describe('special spellcaster hands', () => {
  it('exposes Morgana, Omphalos, and bound hands without mixing them into the main hand', () => {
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

    const morgana: Token = {
      id: 'morgana',
      kind: 'Token',
      name: 'Morgana le Fay',
      element: 'Fire',
      player: 1,
      x: 2,
      y: 2,
      region: 'surface',
      tapped: false,
      power: 3,
      damage: 0,
      carrying: [],
    };
    const morganaMinion: Extract<Card, { kind: 'Unit' }> = {
      id: 'morgana-minion',
      kind: 'Unit',
      name: 'Secret Familiar',
      element: 'Fire',
      cost: 1,
      threshold: {},
      power: 1,
      spellcaster: undefined,
    };
    (morgana as any)._morganaHand = [morganaMinion];
    game.board[2][2].units.push(morgana);

    const omphalosAura: Extract<Card, { kind: 'AuraCard' }> = {
      id: 'omphalos-aura',
      kind: 'AuraCard',
      name: 'Secret Weather',
      element: 'Water',
      cost: 1,
      threshold: {},
    };
    const omphalos: Artifact = {
      id: 'algor',
      kind: 'Artifact',
      name: 'Algor Omphalos',
      player: null,
      owner: 1,
      x: 2,
      y: 2,
      region: 'surface',
    };
    (omphalos as any)._algorHand = [omphalosAura];
    game.artifacts.push(omphalos);

    const boundSpell: Extract<Card, { kind: 'Spell' }> = {
      id: 'bound-spell',
      kind: 'Spell',
      name: 'Private Bolt',
      element: 'Fire',
      cost: 1,
      threshold: {},
    };
    (boundSpell as any)._exclusiveToUnitId = morgana.id;
    game.handSpells[1].push(boundSpell);

    const hands = collectUnitSideHands(game, 1);

    expect(hands.map((hand) => hand.source)).toEqual(['morgana', 'bound', 'algor']);
    expect(hands.find((hand) => hand.source === 'morgana')?.cards).toEqual([morganaMinion]);
    expect(hands.find((hand) => hand.source === 'algor')?.cards).toEqual([omphalosAura]);
    expect(hands.find((hand) => hand.source === 'bound')?.cards).toEqual([boundSpell]);
    expect(game.handSpells[1]).toContain(boundSpell);
    expect(game.handSpells[1]).not.toContain(morganaMinion);
    expect(game.handSpells[1]).not.toContain(omphalosAura);
  });

  it('does not reveal an opponent Omphalos hand', () => {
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
    const spell: Extract<Card, { kind: 'Spell' }> = {
      id: 'opponent-secret',
      kind: 'Spell',
      name: 'Opponent Secret',
      element: 'Water',
      cost: 1,
      threshold: {},
    };
    const omphalos: Artifact = {
      id: 'opponent-algor',
      kind: 'Artifact',
      name: 'Algor Omphalos',
      player: null,
      owner: 2,
      x: 2,
      y: 1,
      region: 'surface',
    };
    (omphalos as any)._algorHand = [spell];
    game.artifacts.push(omphalos);

    expect(collectUnitSideHands(game, 1).flatMap((hand) => hand.cards)).not.toContain(spell);
    expect(collectUnitSideHands(game, 2).flatMap((hand) => hand.cards)).toContain(spell);
  });

  it('stores the actual top spellbook card, including a minion spell', () => {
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
    const minion: Extract<Card, { kind: 'Unit' }> = {
      id: 'omphalos-minion',
      kind: 'Unit',
      name: 'Stored Familiar',
      element: 'Earth',
      cost: 1,
      threshold: {},
      power: 1,
      spellcaster: undefined,
    };
    const omphalos: Artifact = {
      id: 'algor',
      kind: 'Artifact',
      name: 'Algor Omphalos',
      player: null,
      owner: 1,
      x: 2,
      y: 2,
      region: 'surface',
    };
    game.decks[1].spellbook.push(minion);
    game.artifacts.push(omphalos);

    processOmphalosAtEndOfTurn(game, 1);

    expect(game.decks[1].spellbook).toHaveLength(0);
    expect(collectUnitSideHands(game, 1).find((hand) => hand.source === 'algor')?.cards).toEqual([minion]);
    expect(game.cemetery[1]).not.toContain(minion);
  });
});
