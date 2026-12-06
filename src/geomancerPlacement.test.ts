import { describe, expect, it } from 'vitest'
import {
  activateGeomancerRubbleReplacement,
  forcePlaceSite,
  neighborsFor,
  placeSite,
  startGameForTest,
  tapAvatarForSite,
  type Card,
  type Site,
  type Token,
} from './App'

const avatarCard = (name: 'Geomancer' | 'Sorcerer', code: 'GEOMANCER' | 'SORCERER'): Extract<Card, { kind: 'Avatar' }> => ({
  id: `avatar-${name}`,
  kind: 'Avatar',
  name,
  element: name === 'Geomancer' ? 'Earth' : 'Air',
  power: 1,
  life: 20,
  code,
})

const siteCard = (id: string, name: string, image: string): Extract<Card, { kind: 'Site' }> => ({
  id,
  kind: 'Site',
  name,
  elements: ['Earth'],
  image,
})

function setupGeomancerMatch(enemy: 'Geomancer' | 'Sorcerer' = 'Geomancer') {
  return startGameForTest({
    avatars: {
      1: { card: avatarCard('Geomancer', 'GEOMANCER') },
      2: { card: avatarCard(enemy, enemy === 'Geomancer' ? 'GEOMANCER' : 'SORCERER') },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
}

describe('Geomancer Earth-site Rubble', () => {
  it.each([1, 2] as const)("only raises Rubble near P%s when that player's primary tap plays an Earth site", (pid) => {
    const game = setupGeomancerMatch();
    game.turn = pid;
    game.phase = 'Main';
    game.handAtlas[pid] = [siteCard('earth', 'Vantage Hills', '')];
    const actor = game.avatars[pid];
    tapAvatarForSite(game, pid);
    placeSite(game, pid, actor.x, actor.y);

    const rubble = game.board.flatMap((row, y) => row.flatMap((cell, x) => cell.site?.rubble ? [{ x, y }] : []));
    expect(game.board[actor.y][actor.x].site?.controller).toBe(pid);
    expect(rubble).toHaveLength(1);
    expect(Math.abs(rubble[0].x - actor.x) + Math.abs(rubble[0].y - actor.y)).toBe(1);
    expect(game.log.filter(line => line.includes('raises Rubble'))).toEqual([
      expect.stringContaining(`Geomancer (P${pid})`),
    ]);
  });

  it("doesn't raise Rubble when an opponent using a different Avatar plays Earth", () => {
    const game = setupGeomancerMatch('Sorcerer');
    game.turn = 2;
    game.phase = 'Main';
    game.handAtlas[2] = [siteCard('earth', 'Vantage Hills', '')];
    tapAvatarForSite(game, 2);
    placeSite(game, 2, game.avatars[2].x, game.avatars[2].y);
    expect(game.board.flat().some(cell => cell.site?.rubble)).toBe(false);
  });

  it("doesn't raise Rubble when another card grants a Geomancer a site play", () => {
    const game = setupGeomancerMatch();
    const earth = siteCard('earth', 'Vantage Hills', '');
    game.handAtlas[1] = [earth];
    // Reed Cord Measurer and other non-Avatar hand play paths start a
    // placement without tapping or attaching a tapped Avatar id.
    Object.assign(game, { _pendingSiteMode: { pid: 1, cardId: earth.id } });
    const { x, y } = game.avatars[1];
    placeSite(game, 1, x, y);
    expect(game.board[y][x].site?.name).toBe(earth.name);
    expect(game.board.flat().some(cell => cell.site?.rubble)).toBe(false);
    forcePlaceSite(game, 2, game.avatars[2].x, game.avatars[2].y, earth, 'Imperial Road');
    expect(game.board.flat().some(cell => cell.site?.rubble)).toBe(false);
  });

  it("doesn't raise Rubble when the primary tap plays a non-Earth site", () => {
    const game = setupGeomancerMatch();
    game.turn = 1;
    game.phase = 'Main';
    game.handAtlas[1] = [{ ...siteCard('water', 'Floodplain', ''), elements: ['Water'] }];
    const { x, y } = game.avatars[1];
    tapAvatarForSite(game, 1);
    placeSite(game, 1, x, y);
    expect(game.board[y][x].site?.elements).toEqual(['Water']);
    expect(game.board.flat().some(cell => cell.site?.rubble)).toBe(false);
  });
});

describe('Geomancer rubble replacement', () => {
  it('places the top Atlas site through the normal lifecycle and preserves movement', () => {
    const vantage = siteCard('vantage', 'Vantage Hills', '/assets/Images/alp-vantage_hills-b-s.png')
    const nextSite = siteCard('next', 'Humble Village', '/assets/Images/alp-humble_village-b-s.png')
    const game = startGameForTest({
      avatars: {
        1: { card: avatarCard('Geomancer', 'GEOMANCER') },
        2: { card: avatarCard('Sorcerer', 'SORCERER') },
      },
      decks: {
        1: { atlas: [vantage, nextSite], spellbook: [] },
        2: { atlas: [], spellbook: [] },
      },
    })
    game.decks[1].atlas = [vantage, nextSite]

    const rubbleX = game.avatars[1].x
    const rubbleY = game.avatars[1].y - 1
    const rubble: Site = {
      id: 'rubble',
      type: 'Site',
      name: 'Rubble',
      controller: null,
      elements: [],
      isWater: false,
      rubble: true,
      floodedByPid: null,
    }
    game.board[rubbleY][rubbleX].site = rubble

    const destinationY = rubbleY - 1
    game.board[destinationY][rubbleX].site = {
      id: 'friendly-destination',
      type: 'Site',
      name: 'Humble Village',
      controller: 1,
      elements: ['Earth'],
      isWater: false,
      rubble: false,
      floodedByPid: null,
    }

    const scout: Token = {
      id: 'scout',
      kind: 'Token',
      name: 'Scout',
      element: 'Earth',
      player: 1,
      x: rubbleX,
      y: rubbleY,
      region: 'surface',
      tapped: false,
      carrying: [],
    }
    game.board[rubbleY][rubbleX].units.push(scout)

    expect(activateGeomancerRubbleReplacement(game, 1)).toBe(true)

    const placed = game.board[rubbleY][rubbleX].site
    expect(placed).toMatchObject({
      name: 'Vantage Hills',
      controller: 1,
      elements: ['Earth'],
      isWater: false,
      rubble: false,
      floodedByPid: null,
      image: vantage.image,
    })
    expect((placed as any)._srcCard).toBe(vantage)
    expect((placed as any)._pos).toEqual({ x: rubbleX, y: rubbleY })
    expect(game.decks[1].atlas.map(card => card.id)).toEqual(['next'])
    expect(game.avatars[1].tapped).toBe(true)
    expect(game.board.flat().some(cell => cell.site?.rubble)).toBe(false)
    expect(neighborsFor(scout, game)).toContainEqual({ x: rubbleX, y: destinationY, region: 'surface' })
  })

  it('does not tap or consume the Atlas when there is no adjacent Rubble', () => {
    const vantage = siteCard('vantage', 'Vantage Hills', '/assets/Images/alp-vantage_hills-b-s.png')
    const game = startGameForTest({
      avatars: {
        1: { card: avatarCard('Geomancer', 'GEOMANCER') },
        2: { card: avatarCard('Sorcerer', 'SORCERER') },
      },
      decks: {
        1: { atlas: [vantage], spellbook: [] },
        2: { atlas: [], spellbook: [] },
      },
    })
    game.decks[1].atlas = [vantage]

    expect(activateGeomancerRubbleReplacement(game, 1)).toBe(false)
    expect(game.avatars[1].tapped).toBe(false)
    expect(game.decks[1].atlas[0]).toBe(vantage)
  })
})
