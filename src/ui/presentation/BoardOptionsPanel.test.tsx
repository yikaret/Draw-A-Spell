import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BoardOptionsPanel } from './BoardOptionsPanel'

const control = { id: 'tile-options', label: 'Magician', buttonRef: React.createRef<HTMLButtonElement>() }
const styles = readFileSync(new URL('./twoPointFiveD.css', import.meta.url), 'utf8')

describe('Board Options panel', () => {
  it('keeps a labeled Hide control outside the scrolling action rows', () => {
    const html = renderToStaticMarkup(<BoardOptionsPanel {...control} style={{ top: '28%' }} onHide={() => {}}
      actions={[
        { label: 'Move + Attack', attack: true, onClick: () => {} },
        { label: 'Cast', title: 'Requires a legal target', disabled: true, onClick: () => {} },
      ]} />)
    expect(html).toContain('id="tile-options"')
    expect(html).toContain('role="group" aria-label="Options for Magician"')
    expect(html).toContain('style="top:28%" data-board-interactive="true"')
    expect(html).toMatch(/<header>.*aria-label="Hide options for Magician" aria-expanded="true".*>Hide<\/button><\/header><div class="so-board-options-panel__rows">/)
    expect(html).toContain('so-attack-stack-target attack')
    expect(html).toContain('title="Requires a legal target" disabled=""')
    expect(styles).toMatch(/\.so-board-tile-actions\.so-board-options-panel\s*\{[^}]*overflow:\s*hidden/)
    expect(styles).toMatch(/\.so-board-options-panel > header\s*\{[^}]*flex:\s*0 0 auto/)
    expect(styles).toMatch(/\.so-board-options-panel__rows\s*\{[^}]*overflow-y:\s*auto/)
  })
})
