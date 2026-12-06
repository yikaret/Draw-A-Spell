import { describe, expect, it } from 'vitest';
import {
  beginTurnForTest,
  cardHasSubtypeForPlayer,
  isMinionDisabledHere,
  moveUnitTo,
  releaseSwallowedUnits,
  swallowUnit,
  unitHasSubtype,
  unitIsSilenced,
  type Avatar,
  type Card,
  type Game,
  type Site,
  type Token,
} from './App';

const site = (id: string, name = 'Ordinary Site'): Site => ({
  id,
  type: 'Site',
  name,
  controller: 1,
  elements: ['Earth'],
  isWater: false,
});

const avatar = (player: 1 | 2, name: string, x: number): Avatar => ({
  id: `avatar-${player}`,
  kind: 'Avatar',
  name,
  element: 'Earth',
  power: 1,
  life: 20,
  tapped: false,
  player,
  x,
  y: 0,
  region: 'surface',
  carrying: [],
});

const token = (
  id: string,
  name: string,
  player: 1 | 2,
  x: number,
  subTypes: string[],
): Token => ({
  id,
  kind: 'Token',
  name,
  element: 'Earth',
  player,
  x,
  y: 0,
  region: 'surface',
  tapped: false,
  power: 1,
  atk: 1,
  def: 1,
  damage: 0,
  carrying: [],
  summonedThisTurn: false,
  subTypes,
});

function gameWith(avatarOneName = 'Avatar of Earth'): Game {
  const p1 = avatar(1, avatarOneName, 0);
  const p2 = avatar(2, 'Avatar of Air', 1);
  return {
    width: 2,
    height: 1,
    board: [
      [
        { site: site('site-0'), units: [p1], artifacts: [], auraIds: [] },
        { site: site('site-1'), units: [p2], artifacts: [], auraIds: [] },
      ],
    ],
    avatars: { 1: p1, 2: p2 },
    turn: 1,
    phase: 'Main',
    turnNumber: 1,
    mana: { 1: 0, 2: 0 },
    decks: {
      1: { atlas: [], spellbook: [], collection: [] },
      2: { atlas: [], spellbook: [], collection: [] },
    },
    handAtlas: { 1: [], 2: [] },
    handSpells: { 1: [], 2: [] },
    cemetery: { 1: [], 2: [] },
    banished: { 1: [], 2: [] },
    auras: [],
    artifacts: [],
    log: [],
    winner: null,
    protectedDD: { 1: false, 2: false },
    queue: [],
    resolving: false,
    mulliganUsed: { 1: true, 2: true },
    mulliganAllowed: { 1: false, 2: false },
    viewRegion: 'surface',
    spellsCastThisTurn: { 1: [], 2: [] },
    unitsDiedThisTurn: { 1: [], 2: [] },
    deadFirePower: { 1: 0, 2: 0 },
    fireballMode: { 1: false, 2: false },
    firstTurnSiteLock: { 1: false, 2: false },
  };
}

describe('Bower of Bliss and Corruptor subtype layers', () => {
  it('turns a printed Mortal into a Beast and Monster, but not an Undead', () => {
    const game = gameWith('Corruptor');
    game.board[0][1].site = site('bower', 'Bower of Bliss');
    const mortal = token('mortal', 'Foot Soldier', 1, 0, ['Mortal']);
    game.board[0][0].units.push(mortal);

    expect(unitHasSubtype(game, mortal, 'Mortal')).toBe(false);
    expect(unitHasSubtype(game, mortal, 'Undead')).toBe(false);
    expect(unitHasSubtype(game, mortal, 'Beast')).toBe(true);
    expect(unitHasSubtype(game, mortal, 'Monster')).toBe(true);
    expect(unitHasSubtype(game, mortal, 'Evil')).toBe(true);
  });

  it('adds Corruptor types without replacing the original type everywhere else', () => {
    const game = gameWith('Corruptor');
    const mortal = token('mortal', 'Foot Soldier', 1, 0, ['Mortal']);
    game.board[0][0].units.push(mortal);

    expect(unitHasSubtype(game, mortal, 'Mortal')).toBe(true);
    expect(unitHasSubtype(game, mortal, 'Undead')).toBe(true);

    const card = { id: 'card', kind: 'Unit', name: 'Foot Soldier', subTypes: ['Mortal'] } as Card;
    expect(cardHasSubtypeForPlayer(game, 1, card, 'Mortal')).toBe(true);
    expect(cardHasSubtypeForPlayer(game, 1, card, 'Undead')).toBe(true);
    expect(cardHasSubtypeForPlayer(game, 1, card, 'Evil')).toBe(true);
    expect(cardHasSubtypeForPlayer(game, 2, card, 'Undead')).toBe(false);
  });

  it('turns off both the type change and linked Silence when Bower itself is silenced', () => {
    const game = gameWith('Corruptor');
    const bower = site('bower', 'Bower of Bliss');
    game.board[0][1].site = bower;
    const mortal = token('mortal', 'Foot Soldier', 1, 0, ['Mortal']);
    game.board[0][0].units.push(mortal);
    expect(unitHasSubtype(game, mortal, 'Beast')).toBe(true);
    expect(unitIsSilenced(game, mortal)).toBe(true);
    (bower as any)._sinterfeeSilenced = true;
    expect(unitHasSubtype(game, mortal, 'Mortal')).toBe(true);
    expect(unitHasSubtype(game, mortal, 'Undead')).toBe(true);
    expect(unitHasSubtype(game, mortal, 'Beast')).toBe(false);
    expect(unitIsSilenced(game, mortal)).toBe(false);
  });
});

describe('Brobdingnag Bullfrog carrying rules', () => {
  it('keeps the swallowed minion in the realm, attackable, untapped, and disabled', () => {
    const game = gameWith();
    const frog = token('frog', 'Brobdingnag Bullfrog', 1, 0, ['Beast']);
    const victim = token('victim', 'Foot Soldier', 2, 0, ['Mortal']);
    game.board[0][0].units.push(frog, victim);

    swallowUnit(game, frog, victim);

    expect(game.board[0][0].units).toContain(victim);
    expect(victim.tapped).toBe(false);
    expect(isMinionDisabledHere(game, victim)).toBe(true);
  });

  it('moves the captive with the Bullfrog and only lets teleportation move it away', () => {
    const game = gameWith();
    const frog = token('frog', 'Brobdingnag Bullfrog', 1, 0, ['Beast']);
    const victim = token('victim', 'Foot Soldier', 2, 0, ['Mortal']);
    game.board[0][0].units.push(frog, victim);
    swallowUnit(game, frog, victim);

    expect(moveUnitTo(game, frog, 1, 0, 'surface')).toBe(true);
    expect(game.board[0][1].units).toContain(victim);
    expect(victim.x).toBe(1);
    expect(moveUnitTo(game, victim, 0, 0, 'surface', { sourcePlayer: 1 })).toBe(false);
    expect(victim.x).toBe(1);

    expect(moveUnitTo(game, victim, 0, 0, 'surface', { sourcePlayer: 1, teleport: true })).toBe(true);
    expect(victim.x).toBe(0);
    expect(isMinionDisabledHere(game, victim)).toBe(false);
  });

  it('keeps carrying the captive when a teleport destination is illegal', () => {
    const game = gameWith();
    game.board[0][1].site = site('gnome', 'Gnome Hollows');
    const frog = token('frog', 'Brobdingnag Bullfrog', 1, 0, ['Beast']);
    const victim = token('victim', 'Hill Giant', 2, 0, ['Mortal']);
    // Gnome Hollows compares average split power. A 3/1 averages two and
    // can legally enter, so use a true three-power captive for this test.
    victim.power = victim.atk = victim.def = 3;
    game.board[0][0].units.push(frog, victim);
    swallowUnit(game, frog, victim);

    expect(moveUnitTo(game, victim, 1, 0, 'surface', { sourcePlayer: 1, teleport: true })).toBe(false);
    expect(victim.x).toBe(0);
    expect(game.board[0][0].units).toContain(victim);
    expect(isMinionDisabledHere(game, victim)).toBe(true);
  });

  it('untaps normally during its controller’s start phase while remaining disabled', () => {
    const game = gameWith();
    game.turn = 2;
    const frog = token('frog', 'Brobdingnag Bullfrog', 1, 0, ['Beast']);
    const victim = token('victim', 'Foot Soldier', 2, 0, ['Mortal']);
    victim.tapped = true;
    victim.interactedThisTurn = true;
    game.board[0][0].units.push(frog, victim);
    swallowUnit(game, frog, victim);

    beginTurnForTest(game);

    expect(victim.tapped).toBe(false);
    expect(victim.interactedThisTurn).toBe(false);
    expect(isMinionDisabledHere(game, victim)).toBe(true);
  });

  it('does not ready or tap the captive when the Bullfrog leaves', () => {
    const game = gameWith();
    const frog = token('frog', 'Brobdingnag Bullfrog', 1, 0, ['Beast']);
    const victim = token('victim', 'Foot Soldier', 2, 0, ['Mortal']);
    victim.tapped = true;
    game.board[0][0].units.push(frog, victim);
    swallowUnit(game, frog, victim);

    releaseSwallowedUnits(game, frog, 0, 0, 'surface');

    expect(victim.tapped).toBe(true);
    expect(isMinionDisabledHere(game, victim)).toBe(false);
  });
});
