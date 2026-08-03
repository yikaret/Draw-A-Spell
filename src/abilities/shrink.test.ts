import { describe, expect, it } from 'vitest'
import { applyShrinkEffect, restoreShrinkEffectForTurn } from './shrink'

describe('Shrink base-power override', () => {
  it('reduces both halves of a split-stat minion and restores them on the caster\'s next turn', () => {
    const turtles = { power: 2, atk: 2, def: 2 }

    applyShrinkEffect(turtles, 1, 5)

    expect(turtles).toMatchObject({ power: 0, atk: 0, def: 0 })
    expect(restoreShrinkEffectForTurn(turtles, 2, 6)).toBe(false)
    expect(restoreShrinkEffectForTurn(turtles, 1, 6)).toBe(false)
    expect(restoreShrinkEffectForTurn(turtles, 1, 7)).toBe(true)
    expect(turtles).toEqual({ power: 2, atk: 2, def: 2 })
  })

  it('keeps the original stats when Shrink is applied again before it expires', () => {
    const minion = { atk: 3, def: 4 }

    applyShrinkEffect(minion, 1, 10)
    applyShrinkEffect(minion, 1, 11)

    expect(minion).toMatchObject({ power: 0, atk: 0, def: 0 })
    expect(restoreShrinkEffectForTurn(minion, 1, 12)).toBe(false)
    expect(restoreShrinkEffectForTurn(minion, 1, 13)).toBe(true)
    expect(minion).toEqual({ atk: 3, def: 4 })
  })
})
