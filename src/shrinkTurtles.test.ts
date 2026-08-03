import { describe, expect, it } from 'vitest'
import {
  damageUnit,
  startGameForTest,
  unitThresholdHPPlus,
  type Card,
  type Token,
} from './App'
import { runSpell } from './abilities/spells'

const avatarCard = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name: id === 'p1' ? 'Sorcerer' : 'Flamecaller',
  element: id === 'p1' ? 'Air' : 'Fire',
  power: 1,
  life: 20,
  code: id === 'p1' ? 'SORCERER' : 'FLAMECALLER',
})

describe('Shrink against Tufted Turtles', () => {
  it('lets the first hit be prevented, then makes the next 1 damage lethal', async () => {
    const game = startGameForTest({
      avatars: {
        1: { card: avatarCard('p1') },
        2: { card: avatarCard('p2') },
      },
      decks: {
        1: { atlas: [], spellbook: [] },
        2: { atlas: [], spellbook: [] },
      },
    })
    const x = game.avatars[1].x
    const y = game.avatars[1].y - 1
    const turtles: Token = {
      id: 'tufted-turtles',
      kind: 'Token',
      name: 'Tufted Turtles',
      element: 'Water',
      player: 2,
      x,
      y,
      region: 'surface',
      power: 2,
      atk: 2,
      def: 2,
      damage: 0,
      tapped: false,
      carrying: [],
    }
    game.board[y][x].units.push(turtles)

    const resolved = await runSpell(
      game,
      1,
      { name: 'Shrink', spellCode: 'SHRINK' },
      { kind: 'click', x, y },
    )

    expect(resolved).toBe(true)
    expect(turtles).toMatchObject({ power: 0, atk: 0, def: 0 })
    expect(unitThresholdHPPlus(game, turtles)).toBe(1)

    damageUnit(game, turtles, 1, { sourceElement: 'Fire' })
    expect(turtles.damage).toBe(0)
    expect(game.board[y][x].units).toContain(turtles)

    const apprentice: Token = {
      id: 'apprentice-wizard',
      kind: 'Token',
      name: 'Apprentice Wizard',
      element: 'Air',
      player: 1,
      x,
      y,
      region: 'surface',
      power: 1,
      atk: 1,
      def: 1,
      tapped: false,
      carrying: [],
    }
    damageUnit(game, turtles, 1, { sourceUnit: apprentice })

    expect(game.board[y][x].units).not.toContain(turtles)
    expect(game.log).toContain('Tufted Turtles is destroyed at (3, 3).')
  })
})
