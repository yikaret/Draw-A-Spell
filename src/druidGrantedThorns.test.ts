import { describe, expect, it } from 'vitest';
import {
  moveUnitTo, handleUnitSummoned, siteAbilitiesSuppressedAt, startGameForTest, unitIsSilenced, type Artifact,
  type Card, type Game, type Site, type Token,
} from './App';

function setup(): { game: Game; victim: Token; site: Site; x: number; y: number } {
  const avatar = (id: string, druid = false): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: druid ? 'Druid' : 'Sorcerer', element: 'Earth',
    power: 1, life: 20, code: druid ? 'DRUID' : 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('druid', true) }, 2: { card: avatar('opponent') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 2; game.turnNumber = 2; game.phase = 'Main';
  (game.avatars[1] as any)._flipped = true;
  const x = game.avatars[1].x, y = game.avatars[1].y - 1;
  const site: Site = {
    id: 'thorn-site', type: 'Site', name: 'Valley', controller: 1,
    elements: ['Earth'], isWater: false,
  };
  game.board[y][x].site = site;
  game.board[y][x + 1].site = { ...site, id: 'origin-site', controller: 2 };
  const victim: Token = {
    id: 'entering-minion', kind: 'Token', name: 'Entering Minion', player: 2, element: 'Earth',
    x: x + 1, y, region: 'surface', tapped: false, summonedThisTurn: false,
    power: 8, atk: 8, def: 8, damage: 0, carrying: [],
  };
  game.board[y][x + 1].units.push(victim);
  return { game, victim, site, x, y };
}

describe('Druid-granted site thorns', () => {
  it('damages an enemy entering a nearby site controlled by the flipped Druid player', () => {
    const { game, victim, x, y } = setup();
    expect(moveUnitTo(game, victim, x, y, 'surface')).toBe(true);
    expect(victim.damage).toBe(1);
  });

  it.each([2, null] as const)('does not grant thorns to a site controlled by %s', controller => {
    const { game, victim, site, x, y } = setup();
    site.controller = controller;
    expect(moveUnitTo(game, victim, x, y, 'surface')).toBe(true);
    expect(victim.damage).toBe(0);
  });

  it.each(['Key to the City', 'Yog-Sothoth'] as const)('respects %s protection because the granted damage ability belongs to the site', async protection => {
    const { game, victim, x, y } = setup();
    if (protection === 'Key to the City') {
      const key: Artifact = {
        id: 'key', kind: 'Artifact', name: protection, owner: 2, player: 2,
        x: victim.x, y: victim.y, region: 'surface', carriedBy: victim.id,
      };
      game.artifacts.push(key);
      victim.carrying.push(key.id);
      expect(moveUnitTo(game, victim, x, y, 'surface')).toBe(true);
    } else {
      // A realm-wide Yog cannot take a step. Its actual summon is a legal
      // entry at the thorny site and should receive the site's protection.
      game.board[victim.y][victim.x].units=game.board[victim.y][victim.x].units.filter(u=>u.id!==victim.id);
      Object.assign(victim,{name:protection,x,y});game.board[y][x].units.push(victim);
      const card:Extract<Card,{kind:'Unit'}>={id:'physical-yog',name:protection,kind:'Unit',cost:9,power:8,element:'Air',threshold:{},spellcaster:false};
      await handleUnitSummoned(game,2,victim,card);
      expect(game.board[y][x].units).toContain(victim);
      expect(moveUnitTo(game,victim,x+1,y,'surface')).toBe(false);
    }
    expect(victim.damage).toBe(0);
  });

  it('keeps the granted thorns when the recipient site is silenced under the current printed-only Silence rule', () => {
    const { game, victim, site, x, y } = setup();
    (game as any)._leadworksSilence = [{ x, y, expiresOnPid: 1 }];
    expect(siteAbilitiesSuppressedAt(game, x, y, site)).toBe(true);
    expect(moveUnitTo(game, victim, x, y, 'surface')).toBe(true);
    expect(victim.damage).toBe(1);
  });

  it('does not let generic minion Silence suppress the Druid Avatar grant', () => {
    const { game, victim, x, y } = setup();
    (game as any)._tempSilencedUnits = { [game.avatars[1].id]: game.turnNumber };
    expect(unitIsSilenced(game, game.avatars[1])).toBe(false);
    expect(moveUnitTo(game, victim, x, y, 'surface')).toBe(true);
    expect(victim.damage).toBe(1);
  });
});
