import { describe, expect, it } from 'vitest';
import { AggroProfile } from '../profiles/AggroProfile';
import { createSimpleRulesAdapter } from '../simpleRulesAdapter';
import type { CardInfo, GameState, PlayerView } from '../types';
import { BasicCPU } from './BasicCPU';
import {
  scoreBoardLocation,
  scoreCardDeployment,
  scoreCombatExchange,
  scoreDrawDeckChoice,
  scoreThresholdSite,
} from './championStrategy';

const card = (overrides: Partial<CardInfo> = {}): CardInfo => ({
  id: 'card',
  name: 'Card',
  type: 'minion',
  cost: 3,
  power: 3,
  ...overrides,
});

const player = (id: string, avatarY: number, overrides: Partial<PlayerView> = {}): PlayerView => ({
  id,
  avatar: {
    id: `avatar-${id}`,
    controller: id,
    life: 20,
    location: { x: 2, y: avatarY, region: 'surface' },
    tapped: false,
  },
  units: [],
  sites: [],
  hand: { spellbook: [], atlas: [] },
  manaAvailable: 0,
  thresholdsAvailable: {},
  library: { spellbook: [], atlas: [] },
  ...overrides,
});

describe('champion-informed strategy', () => {
  it('draws toward missing domain and threshold needs instead of blindly drawing a spell', () => {
    const result = scoreDrawDeckChoice({
      turn: 5,
      sitesInPlay: 1,
      atlasInHand: 0,
      spellbookInHand: [card({ threshold: { fire: 2 }, cost: 5, power: 6 })],
      thresholds: { fire: 0 },
      manaAvailable: 4,
      atlasRemaining: 10,
      spellbookRemaining: 20,
    });

    expect(result.atlas).toBeGreaterThan(result.spellbook);
  });

  it('draws a spell when domain and future site plays are already stocked', () => {
    const result = scoreDrawDeckChoice({
      turn: 7,
      sitesInPlay: 5,
      atlasInHand: 2,
      spellbookInHand: [card({ threshold: { fire: 1 }, cost: 2 })],
      thresholds: { fire: 2 },
      manaAvailable: 5,
      atlasRemaining: 8,
      spellbookRemaining: 18,
    });

    expect(result.spellbook).toBeGreaterThan(result.atlas);
  });

  it('values the site that unlocks a powerful card in hand', () => {
    const hand = [card({ threshold: { fire: 2 }, cost: 6, power: 6 })];
    const fireSite = scoreThresholdSite({ fire: 1 }, hand, { fire: 1 });
    const waterSite = scoreThresholdSite({ water: 1 }, hand, { fire: 1 });

    expect(fireSite).toBeGreaterThan(waterSite + 2);
  });

  it('favors central connected map development over an isolated edge', () => {
    const common = {
      grid: { width: 5, height: 4 },
      enemyAvatar: { x: 2, y: 0 },
      ownAvatar: { x: 2, y: 3 },
      ownDomain: [{ x: 2, y: 3 }],
      role: 'site' as const,
    };
    const central = scoreBoardLocation({ ...common, location: { x: 2, y: 2 } });
    const edge = scoreBoardLocation({ ...common, location: { x: 0, y: 3 } });

    expect(central).toBeGreaterThan(edge);
  });

  it('holds a low-impact last card when already developed, but deploys it onto an empty board', () => {
    const lowImpact = card({ id: 'ordinary-body', power: 3, cost: 3 });
    const developed = scoreCardDeployment({
      card: lowImpact,
      handSize: 1,
      unitCount: 4,
      manaAvailable: 4,
      enemyUnitCount: 2,
      turn: 6,
    });
    const rebuilding = scoreCardDeployment({
      card: lowImpact,
      handSize: 1,
      unitCount: 0,
      manaAvailable: 4,
      enemyUnitCount: 2,
      turn: 6,
    });

    expect(rebuilding).toBeGreaterThan(developed + 2);
  });

  it('rejects a one-sided suicide attack and rewards a favorable trade', () => {
    const favorable = scoreCombatExchange({
      attackerPower: 4,
      attackerHp: 5,
      targetPower: 3,
      targetHp: 4,
      targetThreat: 6,
    });
    const suicide = scoreCombatExchange({
      attackerPower: 2,
      attackerHp: 2,
      targetPower: 5,
      targetHp: 6,
      targetThreat: 4,
    });

    expect(favorable).toBeGreaterThan(0);
    expect(suicide).toBeLessThan(0);
    expect(favorable).toBeGreaterThan(suicide);
  });

  it('selects the Atlas site that advances the hand curve', () => {
    const state: GameState = {
      activePlayer: '2',
      turn: 5,
      phase: 'main',
      grid: { width: 5, height: 4 },
      players: {
        '1': player('1', 0),
        '2': player('2', 3, {
          sites: [{
            id: 'home',
            controller: '2',
            location: { x: 2, y: 3, region: 'surface' },
            thresholds: { fire: 1 },
          }],
          hand: { spellbook: ['finisher'], atlas: ['water-site', 'fire-site'] },
          handInfo: {
            finisher: card({ id: 'finisher', threshold: { fire: 2 }, cost: 6, power: 6 }),
            'water-site': card({ id: 'water-site', type: 'site', threshold: { water: 1 } }),
            'fire-site': card({ id: 'fire-site', type: 'site', threshold: { fire: 1 } }),
          },
          manaAvailable: 4,
          thresholdsAvailable: { fire: 1 },
        }),
      },
      turnFlags: {
        '1': { drewThisTurn: true, mustPlayOpeningSite: false },
        '2': { drewThisTurn: true, mustPlayOpeningSite: false },
      },
      cardIndex: {
        finisher: card({ id: 'finisher', threshold: { fire: 2 }, cost: 6, power: 6 }),
        'water-site': card({ id: 'water-site', type: 'site', threshold: { water: 1 } }),
        'fire-site': card({ id: 'fire-site', type: 'site', threshold: { fire: 1 } }),
      },
    };
    const cpu = new BasicCPU('2', createSimpleRulesAdapter(), AggroProfile);

    expect(cpu.chooseNextAction(state)).toMatchObject({
      type: 'AvatarPlayOrDrawSite',
      choice: 'play',
      siteCardId: 'fire-site',
    });
  });

  it('passes instead of overextending its last low-impact minion into a developed board', () => {
    const sites = [0, 1, 2, 3].map((x) => ({
      id: `site-${x}`,
      controller: '2',
      location: { x, y: 2, region: 'surface' as const },
      thresholds: { fire: 1 },
    }));
    const units = [0, 1, 2].map((x) => ({
      id: `unit-${x}`,
      controller: '2',
      cardId: `unit-card-${x}`,
      location: { x, y: 2, region: 'surface' as const },
      tapped: true,
      canTapForAbilities: false,
      power: 2,
    }));
    const lastCard = card({ id: 'last-card', cost: 1, power: 1 });
    const state: GameState = {
      activePlayer: '2',
      turn: 7,
      phase: 'main',
      grid: { width: 5, height: 4 },
      players: {
        '1': player('1', 0),
        '2': player('2', 3, {
          avatar: {
            id: 'avatar-2',
            controller: '2',
            life: 20,
            location: { x: 2, y: 3, region: 'surface' },
            tapped: true,
          },
          units,
          sites,
          hand: { spellbook: ['last-card'], atlas: [] },
          handInfo: { 'last-card': lastCard },
          manaAvailable: 4,
          thresholdsAvailable: { fire: 4 },
        }),
      },
      cardIndex: { 'last-card': lastCard },
    };
    const cpu = new BasicCPU('2', createSimpleRulesAdapter(), AggroProfile);

    expect(cpu.chooseNextAction(state)).toEqual({ type: 'EndTurn' });
  });
});
