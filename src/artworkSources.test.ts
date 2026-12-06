import { describe, expect, it } from 'vitest'
import { resolveArtworkSource, type ArtworkSourceOptions } from './artworkSources'

const original = '/assets/Images/alp-lightning_bolt-b-s.png'
const optimized = '/assets/optimized/alp-lightning_bolt-b-s.abc123.webp'
const cdnBase = 'https://drawaspell-assets.pages.dev'
const paths = Object.freeze({ [original]: optimized })
const options = (mode: ArtworkSourceOptions['mode'], overrides: Partial<ArtworkSourceOptions> = {}): ArtworkSourceOptions => ({
  mode, cdnBase, optimizedPaths: paths, ...overrides,
})

describe('quality-aware artwork sources', () => {
  it('selects different known local files for optimized and high-resolution modes', () => {
    expect(resolveArtworkSource(original, options('optimized'))).toBe(optimized)
    expect(resolveArtworkSource(original, options('original'))).toBe(original)
    expect(resolveArtworkSource(optimized, options('original'))).toBe(original)
    expect(resolveArtworkSource(optimized, options('optimized'))).toBe(optimized)
  })

  it('switches already-normalized card URLs in both directions on the same CDN', () => {
    expect(resolveArtworkSource(`${cdnBase}${original}`, options('optimized'))).toBe(`${cdnBase}${optimized}`)
    expect(resolveArtworkSource(`${cdnBase}${optimized}`, options('original'))).toBe(`${cdnBase}${original}`)
  })

  it('retains source query strings and fragments when choosing a variant', () => {
    const suffix = '?v=4&token=public%2Bvalue#card'
    expect(resolveArtworkSource(`${original}${suffix}`, options('optimized'))).toBe(`${optimized}${suffix}`)
    expect(resolveArtworkSource(`${cdnBase}${optimized}${suffix}`, options('original'))).toBe(`${cdnBase}${original}${suffix}`)
  })

  it('preserves root-relative, relative, and protocol-relative URL styles', () => {
    expect(resolveArtworkSource(original.slice(1), options('optimized'))).toBe(optimized.slice(1))
    expect(resolveArtworkSource(`.${original}`, options('optimized'))).toBe(`.${optimized}`)
    expect(resolveArtworkSource(`//drawaspell-assets.pages.dev${original}`, options('optimized'))).toBe(`//drawaspell-assets.pages.dev${optimized}`)
  })

  it('supports an asset CDN configured below a path prefix without matching other prefixes', () => {
    const prefixed = options('optimized', { cdnBase: `${cdnBase}/archive/` })
    expect(resolveArtworkSource(`${cdnBase}/archive${original}`, prefixed)).toBe(`${cdnBase}/archive${optimized}`)
    expect(resolveArtworkSource(`${cdnBase}/archive-other${original}`, prefixed)).toBe(`${cdnBase}/archive-other${original}`)
    expect(resolveArtworkSource(`${cdnBase}${original}`, prefixed)).toBe(`${cdnBase}${original}`)
  })

  it.each([
    `https://other.example${original}`,
    `https://drawaspell-assets.pages.dev.evil.example${original}`,
    `https://drawaspell-assets.pages.dev@evil.example${original}`,
    `http://drawaspell-assets.pages.dev${original}`,
    `https://drawaspell-assets.pages.dev:8443${original}`,
    `capacitor://localhost/_capacitor_file_/card-art-pack${original}`,
    `http://localhost/_capacitor_file_/card-art-pack${original}`,
    `file:///private/card-art-pack${original}`,
    'data:image/png;base64,iVBORw0KGgo=',
    'blob:https://drawaspell.com/1234',
    '../assets/Images/alp-lightning_bolt-b-s.png',
  ])('does not rewrite unrelated or native artwork: %s', source => {
    expect(resolveArtworkSource(source, options('optimized'))).toBe(source)
    expect(resolveArtworkSource(source, options('original'))).toBe(source)
  })

  it('leaves missing variants, small UI artwork, and unknown optimized files untouched', () => {
    for (const source of ['/assets/Sorcery_Atlas.png', '/assets/DrawAS_Clear.png', '/assets/Images/missing.png', '/assets/optimized/old-hash.webp']) {
      expect(resolveArtworkSource(source, options('optimized'))).toBe(source)
      expect(resolveArtworkSource(source, options('original'))).toBe(source)
    }
  })

  it('never substitutes a remote or escaping path from an invalid mapping', () => {
    for (const replacement of ['https://other.example/card.webp', '//other.example/card.webp', '/assets/../private/card.webp', '/assets\\other.webp', '/assets/optimized/card.webp?foo=bar']) {
      const malformed = options('optimized', { optimizedPaths: { [original]: replacement } })
      expect(resolveArtworkSource(original, malformed)).toBe(original)
      expect(resolveArtworkSource(replacement, { ...malformed, mode: 'original' })).toBe(replacement)
    }
  })

  it('still resolves local files when the CDN is absent or malformed', () => {
    for (const cdn of ['', 'not a URL', 'file:///tmp', `${cdnBase}?invalid=1`]) {
      expect(resolveArtworkSource(original, options('optimized', { cdnBase: cdn }))).toBe(optimized)
      expect(resolveArtworkSource(`${cdnBase}${original}`, options('optimized', { cdnBase: cdn }))).toBe(`${cdnBase}${original}`)
    }
  })

  it('leaves input mappings unchanged and keeps original source as a valid fallback', () => {
    const before = JSON.stringify(paths)
    const selected = resolveArtworkSource(original, options('optimized'))
    const fallback = resolveArtworkSource(selected, options('original'))
    expect([selected, fallback]).toEqual([optimized, original])
    expect(JSON.stringify(paths)).toBe(before)
  })

  it('accepts missing artwork without constructing a request', () => {
    for (const source of [null, undefined, '', '   ']) expect(resolveArtworkSource(source, options('optimized'))).toBeUndefined()
  })
})
