import { describe, expect, it, vi } from 'vitest'
import {
  resolveWizardDenDiscardForTest,
  startGameForTest,
  type Card,
} from './App'

const avatar = (id: string, player: 1 | 2): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name: player === 1 ? 'Sorcerer' : 'Flamecaller',
  element: player === 1 ? 'Air' : 'Fire',
  power: 1,
  life: 20,
  code: player === 1 ? 'SORCERER' : 'FLAMECALLER',
})

const spell = (id: string, name: string): Extract<Card, { kind: 'Spell' }> => ({
  id,
  kind: 'Spell',
  name,
  element: 'Air',
  cost: 1,
  threshold: {},
})

describe("Wizard's Den discard choice", () => {
  it('asks the defending controller and discards the spell they select during the opponent turn', async () => {
    const game = startGameForTest({
      avatars: {
        1: { card: avatar('p1-avatar', 1) },
        2: { card: avatar('p2-avatar', 2) },
      },
      decks: {
        1: { atlas: [], spellbook: [] },
        2: { atlas: [], spellbook: [] },
      },
    })
    game.turn = 2
    game.handSpells[1] = [spell('keep', 'Keep This'), spell('discard', 'Discard This')]

    const chooserCalls = vi.fn()
    const chooser: Parameters<typeof resolveWizardDenDiscardForTest>[2] = async (pid, params) => {
      chooserCalls(pid, params.options.map(option => option.value))
      return params.options.find(option => option.value === 'discard')?.value ?? null
    }

    await resolveWizardDenDiscardForTest(game, 1, chooser)

    expect(chooserCalls).toHaveBeenCalledOnce()
    expect(chooserCalls).toHaveBeenCalledWith(1, ['keep', 'discard'])
    expect(game.handSpells[1].map(card => card.id)).toEqual(['keep'])
    expect(game.cemetery[1].map(card => card.id)).toContain('discard')
    expect(game.log[0]).toBe("Wizard's Den — P1 discards Discard This.")
  })
})
