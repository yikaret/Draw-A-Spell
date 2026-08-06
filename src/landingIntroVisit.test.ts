import { describe, expect, it } from 'vitest'
import {
  LANDING_INTRO_SEEN_STORAGE_KEY,
  claimFirstLandingVisit,
  type LandingIntroStorage,
} from './landingIntroVisit'

function memoryStorage(): LandingIntroStorage {
  const values = new Map<string, string>()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
  }
}

describe('landing intro first-visit memory', () => {
  it('plays once and remembers the visit across later page loads', () => {
    const storage = memoryStorage()

    expect(claimFirstLandingVisit(storage)).toBe(true)
    expect(storage.getItem(LANDING_INTRO_SEEN_STORAGE_KEY)).toBe('1')
    expect(claimFirstLandingVisit(storage)).toBe(false)
  })

  it('still allows one runtime play when browser storage is unavailable', () => {
    expect(claimFirstLandingVisit(null)).toBe(true)
  })
})
