import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CardInspectorBottomSheet, inspectorArtPresentation, type InspectorAction } from './CardInspectorBottomSheet'

const action = (id: string): InspectorAction => ({ id, label: 'Action ' + id, onClick: () => {} })
const baseProps = { open: true, title: 'Vantage Hills', actions: [action('move')], onClose: () => {} }

describe('Inspector Site artwork orientation', () => {
  it('labels Site threshold as provided and omits an inapplicable mana cost', () => {
    const markup = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} cardKind="Site" thresholdText="Water 1" />)
    expect(markup).toContain('<dt>Provides</dt><dd>Water 1</dd>')
    expect(markup).not.toContain('<dt>Cost</dt>')
  })
  it('rotates legacy portrait-stored Site artwork into its true horizontal aspect ratio', () => {
    const art = inspectorArtPresentation('Site', undefined, { width: 709, height: 1024 })
    expect(art.landscape).toBe(true)
    expect(art.rotate90).toBe(true)
    expect(art.aspectRatio).toBeCloseTo(1024 / 709)
  })

  it('does not rotate already-horizontal Site artwork', () => {
    const art = inspectorArtPresentation('Site', undefined, { width: 1024, height: 709 })
    expect(art.landscape).toBe(true)
    expect(art.rotate90).toBe(false)
    expect(art.aspectRatio).toBeCloseTo(1024 / 709)
  })

  it('assumes legacy orientation before a Site image has loaded', () => {
    expect(inspectorArtPresentation('Site')).toEqual({ landscape: true, rotate90: true, aspectRatio: 7 / 5 })
    expect(inspectorArtPresentation(' atlas ').landscape).toBe(true)
  })

  it.each(['Unit', 'Avatar', 'Spell', 'ArtifactCard', 'Token'])('preserves portrait %s cards unchanged', kind => {
    const art = inspectorArtPresentation(kind, undefined, { width: 744, height: 1039 })
    expect(art.landscape).toBe(false)
    expect(art.rotate90).toBe(false)
    expect(art.aspectRatio).toBeCloseTo(744 / 1039)
  })

  it('supports explicit source orientation without changing the Site’s logical layout', () => {
    expect(inspectorArtPresentation('Site', 'landscape').rotate90).toBe(false)
    expect(inspectorArtPresentation('Site', 'portrait').rotate90).toBe(true)
    expect(inspectorArtPresentation('Site', 'landscape-rotated').rotate90).toBe(true)
  })

  it.each([{ width: 0, height: 400 }, { width: NaN, height: 400 }, { width: 400, height: Infinity }])(
    'keeps a safe layout for invalid natural image dimensions', dimensions => {
      expect(inspectorArtPresentation('Site', undefined, dimensions)).toEqual({ landscape: true, rotate90: true, aspectRatio: 7 / 5 })
    },
  )

  it('preserves the source aspect ratio and fits both rotated dimensions inside the logical frame', () => {
    const source = { width: 709, height: 1024 }
    const art = inspectorArtPresentation('Site', undefined, source)
    const frameWidth = 142
    const frameHeight = frameWidth / art.aspectRatio
    const unrotatedWidth = frameWidth / art.aspectRatio
    const unrotatedHeight = frameHeight * art.aspectRatio
    expect(unrotatedWidth / unrotatedHeight).toBeCloseTo(source.width / source.height)
    expect(unrotatedHeight).toBeCloseTo(frameWidth)
    expect(unrotatedWidth).toBeCloseTo(frameHeight)
  })
})

describe('Card inspector overlay structure', () => {
  it('renders nothing while closed', () => {
    expect(renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} open={false} />)).toBe('')
  })

  it('renders an accessible dismissible dialog with a single body and separate footer', () => {
    const markup = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} cardKind="Site" rulesText="Provides +1 Range." />)
    expect(markup).toContain('role="dialog"')
    expect(markup).toContain('aria-modal="true"')
    expect(markup).toContain('aria-label="Close card inspector"')
    expect(markup).toContain('aria-label="Dismiss card inspector"')
    expect(markup.match(/data-inspector-body="true"/g)).toHaveLength(1)
    expect(markup.match(/data-inspector-actions="true"/g)).toHaveLength(1)
    expect(markup).toContain('Provides +1 Range.')
    expect(markup).toContain('Site details')
    const titleId = markup.match(/aria-labelledby="([^"]+)"/)![1]
    expect(markup).toContain('<h2 id="' + titleId + '"')
  })

  it('uses a landscape frame and rotates legacy Site artwork without cropping portrait cards', () => {
    const site = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} cardKind="Site" image="/site.png" />)
    expect(site).toContain('data-art-layout="landscape"')
    expect(site).toContain('data-art-rotation="90"')
    const portrait = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} cardKind="Unit" image="/unit.png" />)
    expect(portrait).toContain('data-art-layout="portrait"')
    expect(portrait).toContain('data-art-rotation="0"')
    const nativeSite = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} cardKind="Site" imageOrientation="landscape" image="/site-landscape.png" />)
    expect(nativeSite).toContain('data-art-layout="landscape"')
    expect(nativeSite).toContain('data-art-rotation="0"')
  })

  it('tries the supplied original artwork before guessing extensions for a hashed optimized image', () => {
    const optimized = 'https://assets.example/assets/optimized/site-abcdef0123456789.webp'
    const original = 'https://assets.example/assets/Images/site-original.jpg'
    const markup = renderToStaticMarkup(
      <CardInspectorBottomSheet {...baseProps} cardKind="Site" image={optimized} imageFallbackSources={[optimized, original, original]} />,
    )
    expect(markup).toContain('src="' + optimized + '"')
    const fallbacks = markup.match(/data-fallbacks="([^"]+)"/)![1].split('|')
    expect(fallbacks[0]).toBe(original)
    expect(fallbacks.filter(source => source === original)).toHaveLength(1)
    expect(fallbacks.indexOf(original)).toBeLessThan(fallbacks.indexOf(optimized.replace('.webp', '.png')))
  })

  it('can display a known fallback when the preferred artwork source is unavailable', () => {
    const fallback = '/assets/Images/site-original.jpg'
    const markup = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} imageFallbackSources={[fallback]} />)
    expect(markup).toContain('src="' + fallback + '"')
    expect(markup).not.toContain('Artwork unavailable')
  })

  it('keeps two primary actions visible and all remaining actions in the single content flow', () => {
    const actions = ['one', 'two', 'three', 'four', 'five', 'six'].map(action)
    const markup = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} actions={actions} />)
    const footerStart = markup.indexOf('<footer')
    const body = markup.slice(0, footerStart)
    const footer = markup.slice(footerStart)
    expect(footer).toContain('Action one')
    expect(footer).toContain('Action two')
    for (const id of ['three', 'four', 'five', 'six']) {
      expect(body).toContain('Action ' + id)
      expect(footer).not.toContain('Action ' + id)
    }
    expect(markup.match(/>Action (?:one|two|three|four|five|six)<\/button>/g)).toHaveLength(6)
    expect(body).toContain('aria-label="Other card actions"')
  })

  it('explains disabled actions visibly and connects the explanation to its button', () => {
    const actions = [{ ...action('cast'), disabled: true, title: 'You need 2 more mana.' }]
    const markup = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} actions={actions} />)
    expect(markup).toContain('disabled=""')
    expect(markup).toContain('You need 2 more mana.')
    const reason = markup.match(/aria-describedby="([^"]+-reason-cast)"/)![1]
    expect(markup).toContain('id="' + reason + '"')
  })

  it('keeps keyword help discoverable without fake buttons for unknown keywords', () => {
    const markup = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} keywords={['Stealth', 'stealth', ' Ranged 3 ', 'Custom trait']} />)
    expect(markup.match(/aria-expanded="false"/g)).toHaveLength(2)
    expect(markup).toContain('Ranged 3')
    expect(markup).toContain('Custom trait</span>')
    expect(markup).not.toContain('Custom trait</button>')
  })

  it('shows matter-of-fact missing content and no-action states', () => {
    const markup = renderToStaticMarkup(<CardInspectorBottomSheet {...baseProps} actions={[]} />)
    expect(markup).toContain('Artwork unavailable')
    expect(markup).toContain('No additional rules text.')
    expect(markup).toContain('No actions available right now.')
  })
})

describe('Inspector mobile layout constraints', () => {
  const css = readFileSync(new URL('./CardInspectorBottomSheet.module.css', import.meta.url), 'utf8')

  it('caps the panel within 62dvh and lets only its body scroll', () => {
    expect(css).toContain('max-height: min(62dvh, var(--inspector-max-height, 100%))')
    expect(css.match(/overflow-y:\s*auto/g)).toHaveLength(1)
    const rules = css.match(/\.rulesText\s*\{([^}]+)\}/)![1]
    expect(rules).not.toMatch(/overflow(?:-[xy])?\s*:|max-height/)
    expect(rules).toContain('font-size: 14px')
  })

  it('expands keyword definitions in flow and contains artwork instead of covering or clipping it', () => {
    const definition = css.match(/\.keywordDefinition\s*\{([^}]+)\}/)![1]
    expect(definition).not.toMatch(/position:\s*absolute|overflow(?:-[xy])?\s*:|max-height/)
    expect(definition).toContain('font-size: 14px')
    expect(css).toContain('object-fit: contain')
    expect(css).toContain('100cqh * var(--card-art-ratio)')
  })

  it('uses readable 44px controls and supports reduced motion', () => {
    expect(css).toContain('min-height: 44px')
    expect(css).toContain('height: 44px')
    expect(css).toContain('width: 44px')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
  })
})
