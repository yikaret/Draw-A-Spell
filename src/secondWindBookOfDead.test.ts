import { describe, expect, it } from 'vitest'
import {
  bookOfDeadCastingLocations,
  secondWindStepDestinations,
  startGameForTest,
  type Card,
  type Game,
  type PlayerId,
  type Site,
  type Token,
} from './App'

const avatarCard = (name: string): Extract<Card, { kind: 'Avatar' }> => ({
  id: `avatar-${name}`,
  kind: 'Avatar',
  name,
  element: 'Air',
  power: 1,
  life: 20,
  code: 'SORCERER',
})

function testGame(): Game {
  return startGameForTest({
    avatars: {
      1: { card: avatarCard('Avatar of Air') },
      2: { card: avatarCard('Avatar of Earth') },
    },
    decks: {
      1: { atlas: [], spellbook: [] },
      2: { atlas: [], spellbook: [] },
    },
  })
}

function placeSite(game: Game, x: number, y: number, controller: PlayerId, water = false): Site {
  const site: Site = {
    id: `site-${x}-${y}`,
    type: 'Site',
    name: water ? 'Floodplain' : 'Humble Village',
    controller,
    elements: [water ? 'Water' : 'Earth'],
    isWater: water,
    rubble: false,
    floodedByPid: null,
  }
  game.board[y][x].site = site
  return site
}

describe('Second Wind legal steps', () => {
  it('allows newly summoned Airborne Voidwalk minions to step diagonally into the void', () => {
    const game = testGame()
    const x = game.avatars[1].x
    const y = game.avatars[1].y
    placeSite(game, x, y, 1)
    const hounds: Token = {
      id: 'hounds',
      kind: 'Token',
      name: 'Hounds of Ondaros',
      element: 'Air',
      player: 1,
      x,
      y,
      region: 'surface',
      tapped: false,
      summonedThisTurn: true,
      airborne: true,
      burrowing: true,
      submerge: true,
      voidwalk: true,
      carrying: [],
    }
    game.board[y][x].units.push(hounds)

    expect(secondWindStepDestinations(game, hounds)).toContainEqual({
      x: x - 1,
      y: y - 1,
      region: 'void',
    })
  })

  it('does not grant diagonal movement to a non-Airborne Voidwalk minion', () => {
    const game = testGame()
    const x = game.avatars[1].x
    const y = game.avatars[1].y
    placeSite(game, x, y, 1)
    const walker: Token = {
      id: 'walker',
      kind: 'Token',
      name: 'Void Walker',
      element: 'Air',
      player: 1,
      x,
      y,
      region: 'surface',
      tapped: false,
      summonedThisTurn: false,
      voidwalk: true,
      carrying: [],
    }
    game.board[y][x].units.push(walker)

    expect(secondWindStepDestinations(game, walker)).not.toContainEqual({
      x: x - 1,
      y: y - 1,
      region: 'void',
    })
    expect(secondWindStepDestinations(game, walker)).toContainEqual({
      x: x - 1,
      y,
      region: 'void',
    })
  })
})

describe('Book of the Dead casting locations', () => {
  it('offers every legal controlled site instead of only the bearer location', () => {
    const game = testGame()
    const avatarX = game.avatars[1].x
    const avatarY = game.avatars[1].y
    placeSite(game, avatarX, avatarY, 1)
    placeSite(game, avatarX - 1, avatarY, 1)
    placeSite(game, avatarX + 1, avatarY, 2)
    const deadMinion: Extract<Card, { kind: 'Unit' }> = {
      id: 'dead-minion',
      kind: 'Unit',
      name: 'Dead Minion',
      element: 'Earth',
      cost: 2,
      threshold: { Earth: 1 },
      power: 2,
      spellcaster: undefined,
    }

    const locations = bookOfDeadCastingLocations(game, 1, deadMinion)
    expect(locations).toContainEqual({ x: avatarX, y: avatarY, region: 'surface' })
    expect(locations).toContainEqual({ x: avatarX - 1, y: avatarY, region: 'surface' })
    expect(locations).not.toContainEqual({ x: avatarX + 1, y: avatarY, region: 'surface' })
  })

  it('includes regions granted by the dead minion abilities', () => {
    const game = testGame()
    const x = game.avatars[1].x
    const y = game.avatars[1].y
    placeSite(game, x, y, 1)
    placeSite(game, x - 1, y, 1, true)
    const houndsCard: Extract<Card, { kind: 'Unit' }> = {
      id: 'dead-hounds',
      kind: 'Unit',
      name: 'Hounds of Ondaros',
      element: 'Air',
      cost: 5,
      threshold: { Air: 2 },
      power: 4,
      airborne: true,
      burrowing: true,
      submerge: true,
      voidwalk: true,
      spellcaster: undefined,
    }

    const locations = bookOfDeadCastingLocations(game, 1, houndsCard)
    expect(locations).toContainEqual({ x, y, region: 'underground' })
    expect(locations).toContainEqual({ x: x - 1, y, region: 'underwater' })
    expect(locations.some((location) => location.region === 'void')).toBe(true)
  })
})
