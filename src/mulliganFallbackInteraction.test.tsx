import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MulliganCardOption, type Card } from './App'

const missingArtSpell: Extract<Card, { kind: 'Spell' }> = {
  id: 'missing-art-spell',
  kind: 'Spell',
  name: 'Missing Art Spell',
  element: 'Air',
  cost: 2,
  threshold: { Air: 1 },
  image: '/assets/does-not-exist.webp',
  text: 'Fallback rules text.',
}

describe('mulligan fallback card interactions', () => {
  it.each([
    { selected: false, label: 'Mulligan' },
    { selected: true, label: 'Keep' },
  ])('keeps the $label action above non-interactive artwork', ({ selected, label }) => {
    const markup = renderToStaticMarkup(
      <MulliganCardOption
        card={missingArtSpell}
        selected={selected}
        onToggle={() => undefined}
      />,
    )

    expect(markup).toContain('pointer-events:none')
    expect(markup).toContain('z-index:3')
    expect(markup).toContain(`>${label}</button>`)
  })
})
