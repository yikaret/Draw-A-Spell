import { describe, expect, it } from 'vitest'
import { glossaryForKeyword, KEYWORD_GLOSSARY } from './keywordGlossary'

describe('Card inspector Codex glossary', () => {
  it('preserves numeric range from printed and engine keyword labels', () => {
    for (const label of ['Ranged 3', 'ranged-3', ' RANGED_3 ', 'ranged:3']) {
      expect(glossaryForKeyword(label)).toContain('up to 3 steps')
    }
    expect(glossaryForKeyword('Ranged')).toContain('up to 1 step')
    expect(glossaryForKeyword('Ranged 1')).toContain('up to 1 step')
    expect(glossaryForKeyword('Ranged X')).toContain('up to X steps')
  })

  it('does not invent explanations for unknown or invalid keywords', () => {
    for (const label of ['', 'rangedness', 'Ranged 0', 'Ranged three', 'unknown', 'toString']) {
      expect(glossaryForKeyword(label)).toBeNull()
    }
  })

  it('describes Stealth as a mark, not an untapped-state or matching-keyword rule', () => {
    const text = glossaryForKeyword('Stealth')!
    expect(text).toContain('Stealth mark')
    expect(text).toContain('its attacks cannot be defended')
    expect(text).toContain('Silence does not remove an existing mark')
    expect(text).not.toContain('untapped')
    expect(text).not.toContain('attacker has Stealth')
  })

  it('explains Ward targeting, damage and destruction instead of all removal effects', () => {
    const text = glossaryForKeyword('Ward')!
    expect(text).toContain('damage, destruction')
    expect(text).toContain('opponent’s spell or special ability')
    expect(text).toContain('Basic attacks can still target it')
    expect(text).toContain('only one Ward')
    expect(text).toContain('Evil minions cannot be Warded')
    expect(text).toContain('Silence does not remove an existing mark')
    expect(text).not.toContain('remove this unit/site from play')
  })

  it('limits Lethal to positive damage to minions, not Avatars or cast Magic', () => {
    const text = glossaryForKeyword('Lethal')!
    expect(text).toContain('positive damage')
    expect(text).toContain('minion')
    expect(text).toContain('does not automatically kill Avatars')
    expect(text).toContain('zero or fully prevented damage does not kill')
    expect(text).toContain('Magic cast by a Lethal spellcaster does not inherit Lethal')
  })

  it('explains Charge beyond just moving and attacking', () => {
    expect(glossaryForKeyword('Charge')).toContain('can tap or be tapped to pay ability costs')
  })

  it('keeps Airborne on the surface and permits ordinary defenders', () => {
    const text = glossaryForKeyword('Airborne')!
    expect(text).toContain('While on the surface')
    expect(text).toContain('step diagonally')
    expect(text).toContain('including by units without Airborne')
    expect(text).toContain('does not occupy a separate air region')
  })

  it('distinguishes same-site region changes from adjacent subsurface movement', () => {
    expect(glossaryForKeyword('Submerge')).toContain('same water site')
    expect(glossaryForKeyword('Burrowing')).toContain('same land site')
    for (const label of ['Submerge', 'Burrowing']) {
      expect(glossaryForKeyword(label)).toContain('adjacent underground and underwater locations')
    }
    expect(glossaryForKeyword('Voidwalk')).toContain('immediately banished')
    expect(glossaryForKeyword('Voidwalk')).toContain('Avatars cannot enter the void')
  })

  it('keeps externally granted abilities and existing marks through Silence', () => {
    const text = glossaryForKeyword('Silenced')!
    expect(glossaryForKeyword('Silence')).toBe(text)
    expect(text).toContain('printed abilities')
    expect(text).toContain('abilities gained from other sources')
    expect(text).toContain('Existing Stealth and Ward marks remain')
  })

  it('explains Lance strike timing and that all carried Lances are consumed together', () => {
    const text = glossaryForKeyword('Lance')!
    expect(text).toContain('next strike against units')
    expect(text).toContain('strikes first')
    expect(text).toContain('Multiple Lances each add +1 and all break together')
    expect(text).toContain('do not break when striking a site')
  })

  it('provides a nonempty explanation for every shared glossary entry', () => {
    for (const keyword of Object.keys(KEYWORD_GLOSSARY)) {
      expect(glossaryForKeyword(keyword)?.trim().length).toBeGreaterThan(0)
    }
  })
})
