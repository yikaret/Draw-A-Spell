import { describe, expect, it } from 'vitest'
import {
  pendingMoveOptionsFor,
  startGameForTest,
  type Card,
  type Region,
  type Token,
} from './App'

const avatarCard = (name: string): Extract<Card, { kind: 'Avatar' }> => ({
  id: `avatar-${name}`,
  kind: 'Avatar',
  name,
  element: 'Water',
  power: 1,
  life: 20,
  code: 'SORCERER',
})

function gameWithUnit(region: Region, options: { water: boolean; burrowing?: boolean; submerge?: boolean }) {
  const game = startGameForTest({
    avatars: {
      1: { card: avatarCard('Waveshaper') },
      2: { card: avatarCard('Sorcerer') },
    },
    decks: {
      1: { atlas: [], spellbook: [] },
      2: { atlas: [], spellbook: [] },
    },
  })
  const x = game.avatars[1].x
  const y = game.avatars[1].y
  game.board[y][x].site = {
    id: options.water ? 'water-site' : 'land-site',
    type: 'Site',
    name: options.water ? 'Floodplain' : 'Humble Village',
    controller: 1,
    elements: [options.water ? 'Water' : 'Earth'],
    isWater: options.water,
    rubble: false,
    floodedByPid: null,
  }
  const unit: Token = {
    id: 'realm-mover',
    kind: 'Token',
    name: options.submerge ? 'Tide Naiads' : 'Root Spider',
    element: options.submerge ? 'Water' : 'Earth',
    player: 1,
    x,
    y,
    region,
    tapped: false,
    summonedThisTurn: false,
    burrowing: options.burrowing,
    submerge: options.submerge,
    carrying: [],
  }
  game.board[y][x].units.push(unit)
  return { game, unit, x, y }
}

describe('current-location realm movement', () => {
  it('offers Burrow at the unit current non-water site', () => {
    const { game, unit, x, y } = gameWithUnit('surface', { water: false, burrowing: true })
    expect(pendingMoveOptionsFor(game, unit, 1)).toContainEqual({
      x,
      y,
      region: 'underground',
      steps: 0,
    })
  })

  it('offers Submerge at the unit current water site', () => {
    const { game, unit, x, y } = gameWithUnit('surface', { water: true, submerge: true })
    expect(pendingMoveOptionsFor(game, unit, 1)).toContainEqual({
      x,
      y,
      region: 'underwater',
      steps: 0,
    })
  })

  it.each([
    ['underground', { water: false, burrowing: true }],
    ['underwater', { water: true, submerge: true }],
  ] as const)('offers Surface from %s', (region, options) => {
    const { game, unit, x, y } = gameWithUnit(region, options)
    expect(pendingMoveOptionsFor(game, unit, 1)).toContainEqual({
      x,
      y,
      region: 'surface',
      steps: 0,
    })
  })

  it('does not offer Submerge at a non-water site', () => {
    const { game, unit, x, y } = gameWithUnit('surface', { water: false, submerge: true })
    expect(pendingMoveOptionsFor(game, unit, 1)).not.toContainEqual({
      x,
      y,
      region: 'underwater',
      steps: 0,
    })
  })
})
