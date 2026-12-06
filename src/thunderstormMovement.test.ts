import { describe, expect, it } from 'vitest'
import { moveThunderstormToNextIntersection } from './App'

const gameWithStorm = (x: number, y: number) => ({
  width: 5,
  height: 4,
  artifacts: [], // No Magellan Globe connects the outside intersections.
  auras: [
    {
      id: 'storm-1',
      kind: 'Aura',
      name: 'Thunderstorm',
      anchor: { x, y },
    },
  ],
}) as any

describe('Thunderstorm intersection movement', () => {
  it('moves the live aura anchor one intersection in the chosen direction', () => {
    const game = gameWithStorm(1, 1)

    expect(moveThunderstormToNextIntersection(game, 'storm-1', 'E')).toEqual({
      moved: true,
      anchor: { x: 2, y: 1 },
    })
    expect(game.auras[0].anchor).toEqual({ x: 2, y: 1 })

    expect(moveThunderstormToNextIntersection(game, 'storm-1', 'SW')).toEqual({
      moved: true,
      anchor: { x: 1, y: 2 },
    })
    expect(game.auras[0].anchor).toEqual({ x: 1, y: 2 })
  })

  it('keeps the full 2x2 storm intersection inside the realm', () => {
    const game = gameWithStorm(0, 0)

    expect(moveThunderstormToNextIntersection(game, 'storm-1', 'N')).toEqual({ moved: false })
    expect(moveThunderstormToNextIntersection(game, 'storm-1', 'W')).toEqual({ moved: false })
    expect(game.auras[0].anchor).toEqual({ x: 0, y: 0 })
  })

  it('does not move an unrelated or already-dispelled aura', () => {
    const game = gameWithStorm(1, 1)

    expect(moveThunderstormToNextIntersection(game, 'missing-storm', 'S')).toEqual({ moved: false })
    expect(game.auras[0].anchor).toEqual({ x: 1, y: 1 })
  })
})
