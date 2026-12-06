import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PortraitLayoutShell, portraitDrawerModel, type PortraitDrawerTab } from './PortraitLayoutShell'

const drawerTabs: PortraitDrawerTab[] = [
  { id: 'hand', label: 'Omphalos (6)', content: <div>Active private hand</div> },
  { id: 'end-turn', label: 'End Turn', onActivate: () => {}, highlighted: true, tone: 'end-turn' },
  { id: 'views', label: 'Views', content: <div>Realm views</div> },
  { id: 'settings', label: 'Settings', content: <div>Game settings</div> },
]

const renderShell = (props: Partial<React.ComponentProps<typeof PortraitLayoutShell>> = {}) => renderToStaticMarkup(
  <PortraitLayoutShell
    turnBar={<button type="button">Camera</button>}
    board={<div>Projected battlefield</div>}
    compactStatusBar={<div>Life 20 · Mana 4</div>}
    statusBar={<div>Avatar details</div>}
    drawerTabs={drawerTabs}
    activeDrawerTab="hand"
    onSelectDrawerTab={() => {}}
    {...props}
  />,
)

describe('PortraitLayoutShell', () => {
  it('provides one stable End Turn action outside Commands', () => {
    const markup = renderShell({ defaultHandCollapsed: false })
    expect(markup.match(/>End Turn<\/button>/g)).toHaveLength(1)
    expect(markup).toContain('data-portrait-action="end-turn"')
    expect(markup).toContain('data-highlighted="true"')
    expect(markup).toContain('aria-label="Open command drawer"')
    expect(markup).toContain('aria-label="Portrait game commands" hidden=""')
    expect(markup).toContain('2 actions')
    const commands = markup.slice(markup.indexOf('role="dialog"'))
    expect(commands).not.toContain('End Turn')
    expect(commands).not.toContain('Omphalos (6)')
    expect(commands).toContain('Views')
    expect(commands).toContain('Settings')
  })

  it('shows the combat hint beside the existing End Turn action', () => {
    const hint = 'Sorcerer is tapped. Choose End Turn to ready your tapped units for your next turn.'
    const markup = renderShell({ drawerTabs: drawerTabs.map(tab => tab.id === 'end-turn' ? { ...tab, hint } : tab) })
    const endTurn = markup.match(/<button[^>]+data-portrait-action="end-turn"[^>]*>End Turn<\/button>/)?.[0]
    const hintId = endTurn?.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(hintId).toBeTruthy()
    expect(markup).toContain(`id="${hintId}"`)
    expect(markup).toContain(`role="status">${hint}`)
    expect(markup.match(/>End Turn<\/button>/g)).toHaveLength(1)
  })

  it('keeps compact life/mana visible with the hand retracted and details hidden', () => {
    const markup = renderShell({ defaultHandCollapsed: true, statusBarAutoCollapse: true })
    expect(markup).toContain('data-hand-collapsed="true"')
    expect(markup).toContain('data-portrait-region="status" aria-label="Your status"')
    expect(markup).toContain('Life 20 · Mana 4')
    expect(markup).toContain('data-panel-expanded="false" hidden=""')
    expect(markup).toContain('aria-label="Show Omphalos (6)"')
    expect(markup).toContain('aria-label="Show avatar details"')
    expect(markup).toContain('hidden="" data-player-banner="true"')
    expect(markup).not.toContain('>HUD<')
  })

  it('uses the supplied hand source label and exposes expanded/retracted state', () => {
    const markup = renderShell({ defaultHandCollapsed: false })
    expect(markup).toContain('data-hand-collapsed="false"')
    expect(markup).toContain('data-panel-expanded="true"')
    expect(markup).toContain('aria-label="Hide Omphalos (6)"')
    expect(markup).toContain('Active private hand')
    expect(markup).not.toContain('Realm views</div>')
    expect(markup).toContain('Hide cards ⌄')
  })

  it('retracts a hand for board targeting without unmounting its active cards', () => {
    const markup = renderShell({ defaultHandCollapsed: false, handAutoCollapse: true })
    expect(markup).toContain('data-panel-expanded="false" hidden=""')
    expect(markup).toContain('Active private hand')
    expect(markup).toContain('Life 20 · Mana 4')
    expect(markup).toContain('data-portrait-action="end-turn"')
  })

  it('reveals an explicitly requested hand even when its default is retracted', () => {
    const markup = renderShell({ defaultHandCollapsed: true, handRevealKey: 'choose-site:1:any' })
    expect(markup).toContain('data-hand-collapsed="false"')
    expect(markup).toContain('data-panel-expanded="true"')
    expect(markup).toContain('aria-label="Hide Omphalos (6)"')
  })

  it('treats zero as a valid reveal signal and null as no request', () => {
    expect(renderShell({ defaultHandCollapsed: true, handRevealKey: 0 })).toContain('data-panel-expanded="true"')
    expect(renderShell({ defaultHandCollapsed: true, handRevealKey: null })).toContain('data-panel-expanded="false" hidden=""')
  })

  it('keeps the inspector separate from the header, board and stable bottom controls', () => {
    const markup = renderShell({ inspector: <div>Card actions</div> })
    expect(markup).toContain('data-portrait-region="turn"')
    expect(markup).toContain('data-portrait-region="board"')
    expect(markup).toContain('data-portrait-region="inspector"><div>Card actions</div>')
    expect(markup.indexOf('data-portrait-region="status"')).toBeLessThan(markup.indexOf('data-portrait-region="controls"'))
    expect(markup.indexOf('data-portrait-region="panel"')).toBeLessThan(markup.indexOf('data-portrait-region="controls"'))
  })

  it('marks the active private hand and overlays for the opposite Player 2 seat', () => {
    const markup = renderShell({
      facingPlayerTwo: true,
      drawerTabs: [{ id: 'hand', label: 'Hand (5)', content: <div>Player 2 private hand</div> }],
      inspector: <div>Player 2 inspector</div>,
    })
    expect(markup).toContain('data-active-seat="player-two"')
    expect(markup).toContain('Player 2 private hand')
    expect(markup).toContain('Player 2 inspector')
    expect(markup).not.toContain('Player 1 private hand')
  })

  it('retains a disabled End Turn in its normal position during opposing turns', () => {
    const markup = renderShell({ drawerTabs: drawerTabs.map((tab) => tab.id === 'end-turn' ? { ...tab, disabled: true } : tab) })
    expect(markup).toMatch(/data-portrait-action="end-turn"[^>]*disabled=""/)
    expect(markup.match(/>End Turn<\/button>/g)).toHaveLength(1)
  })
})

describe('portraitDrawerModel', () => {
  it('does not select an action as the content panel or duplicate primary controls', () => {
    const model = portraitDrawerModel(drawerTabs, 'end-turn')
    expect(model.active?.id).toBe('hand')
    expect(model.hand?.label).toBe('Omphalos (6)')
    expect(model.endTurn?.id).toBe('end-turn')
    expect(model.commands.map((tab) => tab.id)).toEqual(['views', 'settings'])
  })

  it('handles empty tabs and alternate primary action identifiers safely', () => {
    expect(portraitDrawerModel([], 'missing')).toEqual({ hand: undefined, endTurn: undefined, active: undefined, commands: [] })
    const model = portraitDrawerModel([
      { id: 'cards', label: 'Cards', content: 'Hand' },
      { id: 'pass', label: 'Pass', tone: 'end-turn', onActivate: () => {} },
    ], 'pass')
    expect(model.active?.id).toBe('cards')
    expect(model.endTurn?.id).toBe('pass')
    expect(model.commands).toEqual([])
  })
})

describe('portrait layout constraints', () => {
  const css = readFileSync(new URL('./PortraitLayoutShell.module.css', import.meta.url), 'utf8')
  const componentSource = readFileSync(new URL('./PortraitLayoutShell.tsx', import.meta.url), 'utf8')
  const rule = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split('}')[0]

  it('allocates the arena one growing row with zero fake HUD padding', () => {
    expect(rule('.shell')).toContain('grid-template-rows: auto minmax(0, 1fr) auto')
    expect(rule('.shell')).toContain('grid-template-areas: "turn" "arena" "drawers"')
    expect(rule('.board')).toContain('padding: 0')
    expect(css).not.toMatch(/padding(?:-top|-bottom)?: (?:72|62|64|56)px/)
    expect(css).not.toContain('max-width: 560px')
  })

  it('overlays both the inspector and opened hand instead of changing board height', () => {
    expect(rule('.inspector')).toContain('position: absolute')
    expect(rule('.inspector')).toContain('grid-area: arena')
    expect(rule('.inspector')).toContain('inset: 0')
    expect(rule('.drawerPanel')).toContain('position: absolute')
    expect(rule('.drawerPanel')).toContain('bottom: calc(100% + 5px)')
    expect(rule('.shell')).toContain('--portrait-panel-height: min(clamp(280px')
  })

  it('retains 44px minimum tap targets, reduced motion and rotated hotseat overlays', () => {
    expect(rule('.shell')).toContain('--portrait-control-height: 48px')
    expect(rule('.statusBarToggle')).toContain('height: 44px')
    expect(rule('.commandDrawerHeading button')).toContain('height: 44px')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    expect(css).toContain('grid-template-areas: "drawers" "arena" "turn"')
    expect(css).toContain('.shell[data-active-seat="player-two"] .inspector {\n  transform: rotate(180deg)')
  })

  it('only responds to changed reveal signals, not rerenders or manual retraction', () => {
    expect(componentSource).toMatch(/useEffect\(\(\) => \{\s*if \(handRevealKey == null\) return\s*setHandCollapsed\(false\)[\s\S]*?\}, \[handRevealKey\]\)/)
    expect(componentSource).toContain('if (handTab && activeDrawerTab !== handTab.id) onSelectDrawerTab(handTab.id)')
  })
})
