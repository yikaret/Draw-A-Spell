import { describe, expect, it } from 'vitest'
import { originalTargetCombatDecisionMessage } from './App'

describe('original attack target combat decision notification', () => {
  it('explicitly reports when the original target remains with an assisting defender', () => {
    expect(originalTargetCombatDecisionMessage(
      'Colicky Dragonettes',
      true,
      [{ name: 'Ogre Goons' }],
    )).toBe(
      'Defender choice: Colicky Dragonettes remains in the fight alongside Ogre Goons.',
    )
  })

  it('explicitly reports when the original target withdraws from multiple defenders', () => {
    expect(originalTargetCombatDecisionMessage(
      'Colicky Dragonettes',
      false,
      [{ name: 'Ogre Goons' }, { name: 'Root Spider' }],
    )).toBe(
      'Defender choice: Colicky Dragonettes withdraws from the fight; Ogre Goons and Root Spider remain as defenders.',
    )
  })
})
