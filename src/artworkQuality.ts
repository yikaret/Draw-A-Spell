export type ArtworkQualityMode = 'optimized' | 'original'

export const ARTWORK_QUALITY_STORAGE_KEY = 'sorcery.artwork.quality'

function storedMode(): ArtworkQualityMode {
  if (typeof window === 'undefined' || !window.localStorage) return 'optimized'
  try {
    return window.localStorage.getItem(ARTWORK_QUALITY_STORAGE_KEY) === 'original'
      ? 'original'
      : 'optimized'
  } catch {
    return 'optimized'
  }
}

let runtimeMode: ArtworkQualityMode | null =
  typeof window === 'undefined' ? null : storedMode()

export function readStoredArtworkQualityMode(): ArtworkQualityMode {
  if (runtimeMode == null) runtimeMode = storedMode()
  return runtimeMode
}

export function setArtworkQualityModePreference(mode: ArtworkQualityMode): void {
  runtimeMode = mode
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(ARTWORK_QUALITY_STORAGE_KEY, mode)
  } catch {
    // Keep the runtime preference even when browser storage is unavailable.
  }
}

export function prefersInstalledArtwork(): boolean {
  return readStoredArtworkQualityMode() === 'optimized'
}
