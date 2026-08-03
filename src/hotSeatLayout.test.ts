import { describe, expect, it } from 'vitest'
import { tabletopCardRotationDegrees } from './App'

describe('opposite-sides hotseat card facing', () => {
  it('leaves Player 1 cards facing Player 1', () => {
    expect(tabletopCardRotationDegrees(1, false, true)).toBe(0)
    expect(tabletopCardRotationDegrees(1, true, true)).toBe(90)
  })

  it('faces Player 2 cards toward Player 2 and preserves tapped orientation', () => {
    expect(tabletopCardRotationDegrees(2, false, true)).toBe(180)
    expect(tabletopCardRotationDegrees(2, true, true)).toBe(270)
  })

  it('keeps the existing shared orientation when opposite seating is disabled', () => {
    expect(tabletopCardRotationDegrees(2, false, false)).toBe(0)
    expect(tabletopCardRotationDegrees(2, true, false)).toBe(90)
  })
})
