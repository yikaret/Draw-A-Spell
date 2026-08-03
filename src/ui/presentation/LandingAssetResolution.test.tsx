import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LandingCardBackdrop } from './LandingCardBackdrop'
import { LandingIntroCinematic } from './LandingIntroCinematic'

const resolveAssetSrc = (src: string) => `https://assets.example${src}`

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
})
