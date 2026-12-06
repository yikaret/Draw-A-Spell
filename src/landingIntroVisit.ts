export const LANDING_INTRO_SEEN_STORAGE_KEY = 'sorcery.landing.intro.seen.v1'

export type LandingIntroStorage = Pick<Storage, 'getItem' | 'setItem'>

export function claimFirstLandingVisit(storage: LandingIntroStorage | null): boolean {
  if (!storage) return true
  try {
    if (storage.getItem(LANDING_INTRO_SEEN_STORAGE_KEY) === '1') return false
    storage.setItem(LANDING_INTRO_SEEN_STORAGE_KEY, '1')
    return true
  } catch {
    return true
  }
}

export function claimFirstBrowserLandingVisit(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return claimFirstLandingVisit(window.localStorage)
  } catch {
    return true
  }
}
