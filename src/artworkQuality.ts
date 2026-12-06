import { useSyncExternalStore } from 'react'

export type ArtworkQualityMode = 'optimized' | 'original'
export { resolveArtworkSource, type ArtworkSourceOptions } from './artworkSources'

export const ARTWORK_QUALITY_STORAGE_KEY = 'sorcery.artwork.quality'

function storedMode(): ArtworkQualityMode {
  if (typeof window === 'undefined') return 'optimized'
  try {
    // Accessing the storage property itself can throw in private/restricted
    // browsing contexts; keep that access inside the fallback boundary too.
    return window.localStorage?.getItem(ARTWORK_QUALITY_STORAGE_KEY) === 'original'
      ? 'original'
      : 'optimized'
  } catch {
    return 'optimized'
  }
}

let runtimeMode: ArtworkQualityMode | null =
  typeof window === 'undefined' ? null : storedMode()
const preferenceSubscribers = new Set<() => void>()

export function readStoredArtworkQualityMode(): ArtworkQualityMode {
  if (runtimeMode == null) runtimeMode = storedMode()
  return runtimeMode
}

export function setArtworkQualityModePreference(mode: ArtworkQualityMode): void {
  const changed = readStoredArtworkQualityMode() !== mode
  runtimeMode = mode
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(ARTWORK_QUALITY_STORAGE_KEY, mode)
    } catch {
      // Keep the runtime preference even when browser storage is unavailable.
    }
  }
  if (changed) preferenceSubscribers.forEach(listener => listener())
}

export function subscribeArtworkQualityMode(listener: () => void): () => void {
  preferenceSubscribers.add(listener)
  return () => { preferenceSubscribers.delete(listener) }
}

/** Keep memoized artwork consumers current without changing their source data. */
export function useArtworkQualityMode(): ArtworkQualityMode {
  return useSyncExternalStore(
    subscribeArtworkQualityMode,
    readStoredArtworkQualityMode,
    () => 'optimized',
  )
}

export function prefersInstalledArtwork(): boolean {
  return readStoredArtworkQualityMode() === 'optimized'
}
