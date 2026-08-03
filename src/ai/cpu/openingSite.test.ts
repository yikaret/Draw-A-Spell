import { describe, expect, it } from 'vitest';
import { AggroProfile } from '../profiles/AggroProfile';
import { createSimpleRulesAdapter } from '../simpleRulesAdapter';
import type { GameState, PlayerView } from '../types';
import { BasicCPU } from './BasicCPU';

const player = (
  id: string,
  avatarY: number,
  overrides: Partial<PlayerView> = {},
): PlayerView => ({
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

describe('CPU opening site requirement', () => {
  it('plays at the Avatar start tile even after Imperial Road grants an early remote site', () => {
    const state: GameState = {
      activePlayer: '2',
      turn: 2,
      phase: 'main',
      grid: { width: 5, height: 4 },
      players: {
        '1': player('1', 3),
        '2': player('2', 0, {
          sites: [
            {
              id: 'imperial-road-granted-site',
              controller: '2',
              location: { x: 3, y: 1, region: 'surface' },
              thresholds: { earth: 1 },
            },
          ],
          hand: { spellbook: [], atlas: ['opening-site'] },
        }),
      },
      turnFlags: {
        '1': { drewThisTurn: true, mustPlayOpeningSite: false },
        '2': { drewThisTurn: true, mustPlayOpeningSite: true },
      },
      cardIndex: {
        'opening-site': {
          id: 'opening-site',
          name: 'Humble Village',
          type: 'site',
          threshold: { earth: 1 },
        },
      },
    };
    const rules = createSimpleRulesAdapter();

    const legalSitePlays = rules
      .getLegalActions(state, '2')
      .filter(action => action.type === 'AvatarPlayOrDrawSite' && action.choice === 'play');

    expect(legalSitePlays).toHaveLength(1);
    expect(legalSitePlays[0]).toMatchObject({
      type: 'AvatarPlayOrDrawSite',
      choice: 'play',
      siteCardId: 'opening-site',
      location: { x: 2, y: 0, region: 'surface' },
    });

    const cpu = new BasicCPU('2', rules, AggroProfile);
    expect(cpu.chooseNextAction(state)).toMatchObject({
      type: 'AvatarPlayOrDrawSite',
      choice: 'play',
      location: { x: 2, y: 0, region: 'surface' },
    });
  });
});
