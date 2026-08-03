import { describe, expect, it } from 'vitest'
import {
  neighborsFor,
  startGameForTest,
  stealthAttackPreventsDefense,
  type Card,
  type Token,
} from './App'

const avatarCard = (name: string): Extract<Card, { kind: 'Avatar' }> => ({
  id: `avatar-${name}`,
  kind: 'Avatar',
  name,
  element: 'Earth',
  power: 1,
  life: 20,
  code: 'SORCERER',
})

describe('Stealth attacks and burrowed defenders', () => {
  it('locks the defend window for a minion that starts Move and Attack with Stealth', () => {
    expect(stealthAttackPreventsDefense({ kind: 'Token', stealth: true })).toBe(true)
    expect(stealthAttackPreventsDefense({ kind: 'Token', stealth: false })).toBe(false)
    expect(stealthAttackPreventsDefense({ kind: 'Avatar', stealth: true })).toBe(false)
  })

  it('otherwise allows an untapped burrower to surface at its site to defend', () => {
    const game = startGameForTest({
      avatars: {
        1: { card: avatarCard('Geomancer') },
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
      id: 'friendly-land',
      type: 'Site',
      name: 'Humble Village',
      controller: 1,
      elements: ['Earth'],
      isWater: false,
      rubble: false,
      floodedByPid: null,
    }
    const rootSpider: Token = {
      id: 'root-spider-defender',
      kind: 'Token',
      name: 'Root Spider',
      element: 'Earth',
      player: 1,
      x,
      y,
      region: 'underground',
      tapped: false,
      summonedThisTurn: false,
      burrowing: true,
      carrying: [],
    }
    game.board[y][x].units.push(rootSpider)

    expect(neighborsFor(rootSpider, game)).toContainEqual({ x, y, region: 'surface' })
  })
})
