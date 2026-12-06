import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  prefersInstalledArtwork,
  readStoredArtworkQualityMode,
  setArtworkQualityModePreference,
  subscribeArtworkQualityMode,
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

  it('notifies subscribers only after the actual runtime mode changes', () => {
    setArtworkQualityModePreference('optimized')
    const modes: string[] = []
    const unsubscribe = subscribeArtworkQualityMode(() => modes.push(readStoredArtworkQualityMode()))
    try {
      setArtworkQualityModePreference('optimized')
      expect(modes).toEqual([])
      setArtworkQualityModePreference('original')
      setArtworkQualityModePreference('original')
      expect(modes).toEqual(['original'])
      setArtworkQualityModePreference('optimized')
      expect(modes).toEqual(['original', 'optimized'])
    } finally {
      unsubscribe()
    }
  })

  it('stops notifying an unsubscribed artwork consumer', () => {
    setArtworkQualityModePreference('optimized')
    const listener = vi.fn()
    const unsubscribe = subscribeArtworkQualityMode(listener)
    unsubscribe()
    setArtworkQualityModePreference('original')
    expect(listener).not.toHaveBeenCalled()
  })

  it('notifies all active consumers and supports independent cleanup', () => {
    setArtworkQualityModePreference('optimized')
    const first = vi.fn()
    const second = vi.fn()
    const unsubscribeFirst = subscribeArtworkQualityMode(first)
    const unsubscribeSecond = subscribeArtworkQualityMode(second)
    try {
      setArtworkQualityModePreference('original')
      expect(first).toHaveBeenCalledTimes(1)
      expect(second).toHaveBeenCalledTimes(1)
      unsubscribeFirst()
      setArtworkQualityModePreference('optimized')
      expect(first).toHaveBeenCalledTimes(1)
      expect(second).toHaveBeenCalledTimes(2)
    } finally {
      unsubscribeFirst()
      unsubscribeSecond()
    }
  })
})

describe('artwork preference in restricted browsing contexts', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('does not crash module initialization when the localStorage getter throws', async () => {
    vi.resetModules()
    vi.stubGlobal('window', {
      get localStorage() { throw new Error('Storage access denied') },
    })
    const quality = await import('./artworkQuality')
    expect(quality.readStoredArtworkQualityMode()).toBe('optimized')
    const listener = vi.fn()
    const unsubscribe = quality.subscribeArtworkQualityMode(listener)
    try {
      expect(() => quality.setArtworkQualityModePreference('original')).not.toThrow()
      expect(quality.readStoredArtworkQualityMode()).toBe('original')
      expect(quality.prefersInstalledArtwork()).toBe(false)
      expect(listener).toHaveBeenCalledTimes(1)
    } finally {
      unsubscribe()
    }
  })

  it('retains runtime settings when storage writes are rejected', async () => {
    vi.resetModules()
    vi.stubGlobal('window', { localStorage: {
      getItem: () => 'optimized',
      setItem: () => { throw new Error('Quota exceeded') },
    } })
    const quality = await import('./artworkQuality')
    quality.setArtworkQualityModePreference('original')
    expect(quality.readStoredArtworkQualityMode()).toBe('original')
    quality.setArtworkQualityModePreference('optimized')
    expect(quality.prefersInstalledArtwork()).toBe(true)
  })

  it('uses the saved high-resolution preference when browser storage is available', async () => {
    vi.resetModules()
    const getItem = vi.fn(() => 'original')
    const setItem = vi.fn()
    vi.stubGlobal('window', { localStorage: { getItem, setItem } })
    const quality = await import('./artworkQuality')
    expect(quality.readStoredArtworkQualityMode()).toBe('original')
    quality.setArtworkQualityModePreference('optimized')
    expect(setItem).toHaveBeenCalledWith('sorcery.artwork.quality', 'optimized')
  })

  it('uses optimized mode when storage is absent or reading it fails', async () => {
    for (const storage of [undefined, { getItem: () => { throw new Error('Read denied') } }]) {
      vi.resetModules()
      vi.stubGlobal('window', { localStorage: storage })
      const quality = await import('./artworkQuality')
      expect(quality.readStoredArtworkQualityMode()).toBe('optimized')
    }
  })
})
