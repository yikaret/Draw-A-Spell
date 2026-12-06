import { describe, expect, it } from 'vitest'
import { handleCardPlayed, moveUnitTo, placeSite, startGameForTest, tapAvatarForSite, type Card, type Token } from '../../App'
import { boardOptionsVisit, entityOwnsBoardTap, selectedBoardOptions } from './boardOptionsState'

function table() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20 })
  const g = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } })
  g.turn = 1; g.turnNumber = 3; g.phase = 'Main'
  return g
}

describe('in-duel Options visibility', () => {
  it('starts closed and stays closed after a legal site play and a host snapshot', async () => {
    const g = table()
    expect(selectedBoardOptions(g, null)).toBeNull()
    g.handAtlas[1].push({ id: 'site', kind: 'Site', name: 'Steppe', elements: ['Earth'] })
    tapAvatarForSite(g, 1)
    const { x, y } = g.avatars[1]
    await placeSite(g, 1, x, y)
    expect(g.board[y][x].site?.name).toBe('Steppe')
    expect(selectedBoardOptions(structuredClone(g), null)).toBeNull()
  })

  it('does not infer a selection from a legal move or resolved spell', () => {
    const g = table()
    for (const x of [1, 2]) g.board[1][x].site = {
      id: `steppe-${x}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], isWater: false,
    }
    const unit: Token = { id: 'minion', name: 'Foot Soldier', kind: 'Token', element: 'Earth', player: 1,
      x: 1, y: 1, region: 'surface', tapped: false, carrying: [], power: 1 }
    g.board[1][1].units.push(unit)
    expect(moveUnitTo(g, unit, 2, 1, 'surface', { sourceUnit: unit })).toBe(true)
    expect(selectedBoardOptions(g, null)).toBeNull()
    handleCardPlayed(g, 1, { id: 'spell', kind: 'Spell', name: 'Example Magic', element: 'Earth', cost: 0, threshold: {} })
    expect(selectedBoardOptions(g, null)).toBeNull()
  })

  it('keeps an explicitly chosen site on refresh only in the same match, seat, turn and realm', () => {
    const g = table()
    const selection = { source: { kind: 'site', x: 1, y: 1 }, visit: boardOptionsVisit(g) }
    expect(selectedBoardOptions(structuredClone(g), selection)).toBe(selection)
    expect(selectedBoardOptions(g, null)).toBeNull() // Hide clears the explicit selection.
    expect(selectedBoardOptions(table(), selection)).toBeNull()
    expect(selectedBoardOptions({ ...g, turnNumber: g.turnNumber + 1 }, selection)).toBeNull()
    expect(selectedBoardOptions({ ...g, turn: 2 }, selection)).toBeNull()
    expect(selectedBoardOptions({ ...g, viewRegion: 'underground' }, selection)).toBeNull()
  })

  it('lets a touch reach its entity or stack button, but treats an unmarked spot as a tile tap', () => {
    const site = { id: 'site' }, unit = { id: 'unit' }, stackButton = { id: 'stack-button' }, foreign = { id: 'foreign' }
    const cell = { contains: (item: { id: string }) => [site, unit, stackButton].includes(item) }
    const target = (control: { id: string } | null) => ({ closest: (selector: string) => {
      expect(selector).toBe('[data-board-interactive="true"], button')
      return control
    } })
    for (const item of [site, unit, stackButton]) expect(entityOwnsBoardTap(target(item), cell)).toBe(true)
    expect(entityOwnsBoardTap(target(null), cell)).toBe(false)
    expect(entityOwnsBoardTap(target(foreign), cell)).toBe(false)
  })
})
