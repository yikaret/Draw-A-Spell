import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LandingCardBackdrop } from './LandingCardBackdrop'
import { LandingIntroCinematic } from './LandingIntroCinematic'

const resolveAssetSrc = (src: string) => `https://assets.example${src}`
const optimizedSrc = (src: string) => `https://assets.example/assets/optimized/${src.split('/').pop()!.replace(/\.[^.]+$/, '')}-abcdef0123456789.webp`
const knownFallbacks = (src: string) => [optimizedSrc(src), resolveAssetSrc(src)]

describe('landing asset resolution', () => {
  it('keeps the clean logo local and routes cinematic card art through the asset origin', () => {
    const markup = renderToStaticMarkup(
      <LandingIntroCinematic
        visible
        cycle={1}
        onComplete={() => {}}
        onSkip={() => {}}
        resolveAssetSrc={resolveAssetSrc}
      />,
    )

    expect(markup).toContain('https://assets.example/assets/Images/bet-lightning_bolt-b-s.png')
    expect(markup).toContain('src="/assets/DrawAS_Clear.png"')
    expect(markup).toContain('https://assets.example/assets/Images/bet-firebolts-b-s.png')
    expect(markup).not.toContain('-f.png')
    expect(markup.replace('src="/assets/DrawAS_Clear.png"', '')).not.toContain('src="/assets/')
  })

  it('routes the infinite landing backdrop through the asset origin', () => {
    const markup = renderToStaticMarkup(
      <LandingCardBackdrop resolveAssetSrc={resolveAssetSrc} />,
    )

    expect(markup).toContain('https://assets.example/assets/Images/bet-firebolts-b-s.png')
    expect(markup).not.toContain('-f.png')
    expect(markup).not.toContain('src="/assets/')
  })

  it('provides known original fallbacks for cinematic storm, featured, and supporting images while keeping the clean logo local', () => {
    const markup = renderToStaticMarkup(
      <LandingIntroCinematic visible cycle={1} onComplete={() => {}} onSkip={() => {}}
        resolveAssetSrc={optimizedSrc} resolveAssetFallbacks={knownFallbacks} />,
    )
    const images = markup.match(/<img\b[^>]+>/g)!
    expect(images.length).toBeGreaterThan(30)
    for (const image of images) {
      if (image.includes('src="/assets/DrawAS_Clear.png"')) continue
      expect(image).toContain('/assets/optimized/')
      expect(image).toContain('data-fallbacks="https://assets.example/assets/Images/')
    }
    expect(markup).toContain('src="/assets/DrawAS_Clear.png"')
    const storm = images.find(image => image.includes('landing-intro__card-art'))!
    expect(storm).toContain('data-fallbacks="https://assets.example/assets/Images/bet-lightning_bolt-b-s.png|')
  })

  it('gives every duplicated scrolling backdrop image an original-art recovery path', () => {
    const markup = renderToStaticMarkup(<LandingCardBackdrop resolveAssetSrc={optimizedSrc} resolveAssetFallbacks={knownFallbacks} />)
    const images = markup.match(/<img\b[^>]+>/g)!
    expect(images.length).toBeGreaterThan(60)
    for (const image of images) {
      expect(image).toContain('src="https://assets.example/assets/optimized/')
      expect(image).toContain('data-fallbacks="https://assets.example/assets/Images/')
    }
  })
})
