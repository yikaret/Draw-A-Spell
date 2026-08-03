import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PortraitLayoutShell } from './PortraitLayoutShell'

describe('PortraitLayoutShell', () => {
  it('keeps duel HUD overlays inside the arena and exposes a discoverable command drawer', () => {
    const markup = renderToStaticMarkup(
      <PortraitLayoutShell
        turnBar={<button type="button">Camera</button>}
        board={<div>Projected battlefield</div>}
        statusBar={<div>Player vitals</div>}
        drawerTabs={[
          { id: 'hand', label: 'Hand (6)', content: <div>Fanned hand</div> },
          { id: 'end-turn', label: 'End Turn', onActivate: () => {}, highlighted: true, tone: 'end-turn' },
          { id: 'views', label: 'Views', content: <div>Realm views</div> },
        ]}
        activeDrawerTab="hand"
        onSelectDrawerTab={() => {}}
      />,
    )

    expect(markup).toContain('Projected battlefield')
    expect(markup).toContain('data-portrait-width-lock="hand"')
    expect(markup).toContain('Camera')
    expect(markup).toContain('Player vitals')
    expect(markup).toContain('data-player-banner="true"')
    expect(markup).toContain('aria-label="Collapse player banner"')
    expect(markup).toContain('aria-expanded="true"')
    expect(markup).toContain('aria-label="Open command drawer"')
    expect(markup).toContain('aria-label="Portrait game commands"')
    expect(markup).toContain('Command drawer')
    expect(markup).toContain('2 more actions')
    expect(markup).toContain('aria-pressed="true"')
    expect(markup).toContain('data-action="true"')
    expect(markup).toContain('data-highlighted="true"')
    expect(markup).toContain('End Turn')
    expect(markup).toContain('Fanned hand')
    expect(markup).not.toContain('Realm views</div>')
    expect(markup.indexOf('Projected battlefield')).toBeLessThan(markup.indexOf('Camera'))
  })

  it('marks the private drawer for the opposite Player 2 seat', () => {
    const markup = renderToStaticMarkup(
      <PortraitLayoutShell
        facingPlayerTwo
        turnBar={<div>Player 2 turn controls</div>}
        board={<div>Battlefield</div>}
        drawerTabs={[{ id: 'hand', label: 'Hand (5)', content: <div>Player 2 private hand</div> }]}
        activeDrawerTab="hand"
        onSelectDrawerTab={() => {}}
      />,
    )

    expect(markup).toContain('data-active-seat="player-two"')
    expect(markup).toContain('Player 2 private hand')
    expect(markup).not.toContain('Player 1 private hand')
  })
})
