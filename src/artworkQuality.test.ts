import { afterEach, describe, expect, it } from 'vitest'
import {
  prefersInstalledArtwork,
  readStoredArtworkQualityMode,
  setArtworkQualityModePreference,
} from './artworkQuality'

describe('artwork quality preference', () => {
  afterEach(() => setArtworkQualityModePreference('optimized'))

  it('uses device-optimized artwork by default', () => {
    setArtworkQualityModePreference('optimized')
    expect(readStoredArtworkQualityMode()).toBe('optimized')
    expect(prefersInstalledArtwork()).toBe(true)
  })

  it('can explicitly bypass local artwork for the original CDN archive', () => {
    setArtworkQualityModePreference('original')
    expect(readStoredArtworkQualityMode()).toBe('original')
    expect(prefersInstalledArtwork()).toBe(false)
  })
})
