import { describe, expect, it } from 'vitest';
import previews from './data/newCards.preview.json';
import {
  activateTrapSite, availableMana, disarmTrapSite, forcePlaceSite, isSiteWater,
  mapRowToCard, resetTrapSite, startGameForTest, type Card, type Game, type Token,
} from './App';

function setup(name: string): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1; game.turnNumber = 1; game.phase = 'Main';
  game.firstTurnSiteLock[1] = false;
  (game as any)._cpuPlayerIds = [1, 2];
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = {
      id: `site-${x}-${y}`, type: 'Site', name: 'Valley', controller: 1,
      elements: ['Earth'], isWater: false,
    };
  }
  const entry = previews.cards.find(card => card.definition.name === name)!;
  const card = mapRowToCard(entry.definition as any) as Extract<Card, { kind: 'Site' }>;
  forcePlaceSite(game, 1, 2, 2, card);
  return game;
}

function minion(game: Game, id: string, x: number, y: number): Token {
  const unit: Token = {
    id, kind: 'Token', name: id, player: 2, element: 'Air', x, y, region: 'surface',
    tapped: false, summonedThisTurn: false, power: 8, atk: 8, def: 8, damage: 0, carrying: [],
  };
  game.board[y][x].units.push(unit);
  return unit;
}

function fate(game: Game): void {
  game.auras.push({
    id: 'fate', name: 'Atlantean Fate', player: 2, element: 'Water',
    anchor: { x: 1, y: 1 }, shape: '2x2', effect: { atlanteanFate: true },
  } as any);
}

describe('Preview Trap Ward and Atlantean Fate regression audit', () => {
  it.each(['surface', 'underground'] as const)('breaks an enemy site Ward instead of damaging its targeted %s location with Combusting Busts', async region => {
    const game = setup('Combusting Busts');
    const targetSite = game.board[2][3].site!;
    targetSite.controller = 2;
    (targetSite as any)._ward = 1;
    const victim = minion(game, 'Warded location resident', 3, 2);
    victim.region = region;
    victim.burrowing = region === 'underground';
    const mana = availableMana(game, 1);
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2, targetRegion: region })).toBe(true);
    expect(availableMana(game, 1)).toBe(mana - 4);
    expect(victim.damage).toBe(0);
    expect((targetSite as any)._ward ?? 0).toBe(0);
  });

  it('does not break a friendly site Ward when targeting that location with Combusting Busts', async () => {
    const game = setup('Combusting Busts');
    const targetSite = game.board[2][3].site!;
    (targetSite as any)._ward = 1;
    const victim = minion(game, 'Friendly ward location resident', 3, 2);
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(true);
    expect(victim.damage).toBe(3);
    expect((targetSite as any)._ward).toBe(1);
  });

  it('does not let a revealed trap reactivate while Atlantean Fate removes its printed abilities', async () => {
    const game = setup('Volcanic Eruption');
    fate(game);
    expect(disarmTrapSite(game, 2, 2)).toBe(true);
    const source = game.board[2][2].site!;
    expect((source as any)._atlanteanFate).toBeDefined();
    const mana = availableMana(game, 1);
    expect(await activateTrapSite(game, 1, 2, 2, { reactivate: true, omitDirection: 'N' })).toBe(false);
    expect(availableMana(game, 1)).toBe(mana);
  });

  it('removes Fate-only flooding when an Exceptional trap resets to an Ordinary draft face', () => {
    const game = setup('Volcanic Eruption');
    fate(game);
    expect(disarmTrapSite(game, 2, 2)).toBe(true);
    const source = game.board[2][2].site!;
    expect(isSiteWater(game, source, 2, 2)).toBe(true);
    expect(resetTrapSite(game, 2, 2)).toBe(true);
    expect(source.name).toBe('Wasteland');
    expect((source as any)._atlanteanFate).toBeUndefined();
    expect(source.floodedByPid ?? null).toBeNull();
    expect(isSiteWater(game, source, 2, 2)).toBe(false);
  });

  it.each(['flood-mark', 'tide-naiads', 'floodplain'] as const)('preserves genuine pre-existing %s flooding through a Fate reveal and reset', origin => {
    const game = setup('Volcanic Eruption');
    const source = game.board[2][2].site!;
    source.isWater = true;
    source.floodedByPid = 1;
    if (origin === 'tide-naiads') (source as any)._tideNaiadsState = { count: 1, prevIsWater: false, prevFloodedByPid: null };
    if (origin === 'floodplain') source.floodplainTemp = { prevIsWater: false, prevFloodedByPid: null, turnNumber: game.turnNumber };
    fate(game);
    expect(disarmTrapSite(game, 2, 2)).toBe(true);
    expect(source.floodedByPid).toBe(2);
    expect(resetTrapSite(game, 2, 2)).toBe(true);
    expect(source.name).toBe('Wasteland');
    expect(source.floodedByPid).toBe(1);
    expect(isSiteWater(game, source, 2, 2)).toBe(true);
    if (origin === 'tide-naiads') expect((source as any)._tideNaiadsState.count).toBe(1);
    if (origin === 'floodplain') expect(source.floodplainTemp?.turnNumber).toBe(game.turnNumber);
  });

  it('does not accumulate Fate flooding across repeated reveal/reset cycles', () => {
    const game = setup('Volcanic Eruption');
    fate(game);
    for (let attempt = 0; attempt < 3; attempt++) {
      expect(disarmTrapSite(game, 2, 2)).toBe(true);
      const source = game.board[2][2].site!;
      expect(isSiteWater(game, source, 2, 2)).toBe(true);
      expect(resetTrapSite(game, 2, 2)).toBe(true);
      expect(isSiteWater(game, source, 2, 2)).toBe(false);
      expect(source.elements).toEqual(['Fire']);
    }
  });

  it.each(['tide-naiads', 'waveshaper', 'floodplain'] as const)('preserves a later %s flood and removes Fate from its expiry snapshot', origin => {
    for (const controller of [1, 2] as const) {
      const game = setup('Volcanic Eruption');
      fate(game);
      expect(disarmTrapSite(game, 2, 2)).toBe(true);
      const source = game.board[2][2].site!;
      expect((source as any)._atlanteanFate.appliedFloodedByPid).toBe(2);
      let snapshot: any;
      if (origin === 'tide-naiads') {
        snapshot = { count: 1, prevIsWater: source.isWater, prevFloodedByPid: source.floodedByPid };
        (source as any)._tideNaiadsState = snapshot;
      } else if (origin === 'waveshaper') {
        (source as any)._waveshaperPreviousIsWater = source.isWater;
        (source as any)._waveshaperPreviousFloodedByPid = source.floodedByPid;
      } else {
        snapshot = { prevIsWater: source.isWater, prevFloodedByPid: source.floodedByPid, turnNumber: game.turnNumber };
        source.floodplainTemp = snapshot;
      }
      source.isWater = true;
      source.floodedByPid = controller;
      expect(resetTrapSite(game, 2, 2)).toBe(true);
      expect(source.name).toBe('Wasteland');
      expect(source.floodedByPid).toBe(controller);
      expect(isSiteWater(game, source, 2, 2)).toBe(true);
      if (origin === 'waveshaper') {
        expect((source as any)._waveshaperPreviousIsWater).toBe(false);
        expect((source as any)._waveshaperPreviousFloodedByPid).toBeNull();
        source.isWater = (source as any)._waveshaperPreviousIsWater;
        source.floodedByPid = (source as any)._waveshaperPreviousFloodedByPid;
        delete (source as any)._waveshaperPreviousIsWater;
        delete (source as any)._waveshaperPreviousFloodedByPid;
      } else {
        expect(snapshot.prevIsWater).toBe(false);
        expect(snapshot.prevFloodedByPid).toBeNull();
        source.isWater = snapshot.prevIsWater;
        source.floodedByPid = snapshot.prevFloodedByPid;
        if (origin === 'tide-naiads') delete (source as any)._tideNaiadsState;
        else source.floodplainTemp = undefined;
      }
      expect(isSiteWater(game, source, 2, 2)).toBe(false);
    }
  });
});
