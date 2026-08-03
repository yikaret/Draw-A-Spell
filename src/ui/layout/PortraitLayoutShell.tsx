import React, { useEffect, useId, useRef, useState } from 'react'
import styles from './PortraitLayoutShell.module.css'

type PortraitDrawerTab = {
  id: string
  label: string
  content?: React.ReactNode
  onActivate?: () => void
  disabled?: boolean
  highlighted?: boolean
  tone?: 'default' | 'end-turn'
}

type PortraitLayoutShellProps = {
  turnBar: React.ReactNode
  board: React.ReactNode
  statusBar?: React.ReactNode
  statusBarAutoCollapse?: boolean
  drawerTabs: PortraitDrawerTab[]
  activeDrawerTab: string
  onSelectDrawerTab: (tabId: string) => void
  inspector?: React.ReactNode
  facingPlayerTwo?: boolean
}

export function PortraitLayoutShell({
  turnBar,
  board,
  statusBar,
  statusBarAutoCollapse = false,
  drawerTabs,
  activeDrawerTab,
  onSelectDrawerTab,
  inspector,
  facingPlayerTwo = false,
}: PortraitLayoutShellProps) {
  const [commandsOpen, setCommandsOpen] = useState(false)
  const [statusBarCollapsed, setStatusBarCollapsed] = useState(false)
  const commandDrawerId = useId()
  const commandToggleRef = useRef<HTMLButtonElement | null>(null)
  const active = drawerTabs.find((tab) => tab.id === activeDrawerTab) ?? drawerTabs[0]
  const handTab = drawerTabs.find((tab) => tab.id === 'hand') ?? drawerTabs.find((tab) => !tab.onActivate)

  const closeCommands = () => {
    setCommandsOpen(false)
    window.requestAnimationFrame(() => commandToggleRef.current?.focus())
  }

  useEffect(() => {
    if (!commandsOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeCommands()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [commandsOpen])

  useEffect(() => {
    // A selected panel renders below this overlay. Always dismiss the command
    // drawer when the parent changes panels so mobile users never see the new
    // content trapped behind the still-open menu.
    setCommandsOpen(false)
  }, [activeDrawerTab])

  useEffect(() => {
    if (!statusBar) return
    if (statusBarAutoCollapse) {
      setStatusBarCollapsed(true)
      return
    }
    const timer = window.setTimeout(() => setStatusBarCollapsed(true), 3200)
    return () => window.clearTimeout(timer)
  }, [Boolean(statusBar), statusBarAutoCollapse])

  const activateTab = (tab: PortraitDrawerTab) => {
    // Select the destination while the command remains mounted, then always
    // dismiss it—even if an action reports an error.
    try {
      if (tab.onActivate) tab.onActivate()
      else onSelectDrawerTab(tab.id)
    } finally {
      closeCommands()
    }
  }

  const commandIcon = (tab: PortraitDrawerTab) => {
    switch (tab.id) {
      case 'hand': return '◫'
      case 'end-turn': return '↻'
      case 'views': return '◈'
      case 'chat': return '◌'
      case 'log': return '≡'
      case 'notes': return '✦'
      case 'settings': return '⚙'
      default: return '•'
    }
  }

  return (
    <div
      className={styles.shell}
      data-portrait-width-lock="hand"
      data-active-seat={facingPlayerTwo ? 'player-two' : 'player-one'}
    >
      <div className={styles.arena}>
        <div className={styles.board}>{board}</div>
        <div className={styles.turnBar}>{turnBar}</div>
        {statusBar ? (
          <div
            className={styles.statusBar}
            data-collapsed={statusBarCollapsed ? 'true' : 'false'}
            data-player-banner="true"
          >
            <button
              type="button"
              className={styles.statusBarToggle}
              aria-expanded={!statusBarCollapsed}
              aria-label={statusBarCollapsed ? 'Show player banner' : 'Collapse player banner'}
              title={statusBarCollapsed ? 'Show player banner' : 'Collapse player banner'}
              onClick={() => setStatusBarCollapsed((collapsed) => !collapsed)}
            >
              <span aria-hidden="true">{statusBarCollapsed ? 'HUD' : '⌄'}</span>
            </button>
            <div
              className={styles.statusBarContent}
              role="button"
              tabIndex={statusBarCollapsed ? -1 : 0}
              aria-label="Collapse player banner"
              aria-hidden={statusBarCollapsed}
              onClick={() => setStatusBarCollapsed(true)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                setStatusBarCollapsed(true)
              }}
            >
              {statusBar}
            </div>
          </div>
        ) : null}
      </div>
      <div className={styles.drawers}>
        <button
          type="button"
          className={styles.commandBackdrop}
          aria-label="Close command drawer"
          tabIndex={-1}
          data-open={commandsOpen ? 'true' : 'false'}
          onClick={closeCommands}
        />
        <div
          id={commandDrawerId}
          className={styles.commandDrawer}
          data-open={commandsOpen ? 'true' : 'false'}
          aria-hidden={!commandsOpen}
        >
          <div className={styles.commandDrawerHeading}>
            <span>
              <small>Command drawer</small>
              <strong>Choose an action</strong>
            </span>
            <button type="button" aria-label="Close command drawer" onClick={closeCommands}>
              ×
            </button>
          </div>
          <div className={styles.commandGrid} role="menu" aria-label="Portrait game commands">
            {drawerTabs.map((tab) => {
              const selected = !tab.onActivate && tab.id === active?.id
              return (
                <button
                  key={`command-${tab.id}`}
                  type="button"
                  role="menuitem"
                  disabled={tab.disabled}
                  data-action={tab.onActivate ? 'true' : undefined}
                  data-highlighted={tab.highlighted ? 'true' : undefined}
                  data-selected={selected ? 'true' : undefined}
                  className={[
                    styles.commandButton,
                    tab.highlighted ? styles.drawerTabButtonHighlighted : '',
                    tab.tone === 'end-turn' ? styles.drawerActionEndTurn : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => activateTab(tab)}
                >
                  <span className={styles.commandIcon} aria-hidden="true">{commandIcon(tab)}</span>
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className={styles.drawerControlBar}>
          {handTab ? (
            <button
              type="button"
              aria-pressed={active?.id === handTab.id}
              data-highlighted={handTab.highlighted ? 'true' : undefined}
              className={[
                'btn',
                styles.handShortcut,
                active?.id === handTab.id ? styles.drawerTabButtonActive : '',
                handTab.highlighted ? styles.drawerTabButtonHighlighted : '',
              ].filter(Boolean).join(' ')}
              onClick={() => onSelectDrawerTab(handTab.id)}
            >
              <span aria-hidden="true">◫</span>
              <strong>{handTab.label}</strong>
              <small>{active?.id === handTab.id ? 'Ready to play' : 'Show cards'}</small>
            </button>
          ) : null}
          <button
            ref={commandToggleRef}
            type="button"
            className={styles.commandToggle}
            aria-expanded={commandsOpen}
            aria-controls={commandDrawerId}
            aria-label={commandsOpen ? 'Close command drawer' : 'Open command drawer'}
            onClick={() => setCommandsOpen((open) => !open)}
          >
            <span className={styles.commandToggleGlyph} aria-hidden="true">☰</span>
            <span>
              <strong>Commands</strong>
              <small>{active?.id === handTab?.id ? `${drawerTabs.length - 1} more actions` : active?.label}</small>
            </span>
            <span className={styles.commandToggleChevron} aria-hidden="true">{commandsOpen ? '⌄' : '⌃'}</span>
          </button>
        </div>
        <div
          className={[styles.drawerPanel, active?.id === 'hand' ? styles.drawerPanelHand : ''].filter(Boolean).join(' ')}
          data-active-drawer={active?.id}
        >
          {active?.content ?? null}
        </div>
      </div>
      <div className={styles.inspector}>{inspector}</div>
    </div>
  )
}
