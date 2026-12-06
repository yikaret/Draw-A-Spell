import React, { useEffect, useId, useRef, useState } from 'react'
import styles from './PortraitLayoutShell.module.css'

export type PortraitDrawerTab = {
  id: string
  label: string
  content?: React.ReactNode
  onActivate?: () => void
  disabled?: boolean
  highlighted?: boolean
  hint?: string
  tone?: 'default' | 'end-turn'
}

export type PortraitLayoutShellProps = {
  turnBar: React.ReactNode
  board: React.ReactNode
  statusBar?: React.ReactNode
  compactStatusBar?: React.ReactNode
  statusBarAutoCollapse?: boolean
  drawerTabs: PortraitDrawerTab[]
  activeDrawerTab: string
  onSelectDrawerTab: (tabId: string) => void
  inspector?: React.ReactNode
  facingPlayerTwo?: boolean
  defaultHandCollapsed?: boolean
  handAutoCollapse?: boolean
  handRevealKey?: string | number | null
}

/** Actions never become a selected content panel or appear twice in the dock. */
export function portraitDrawerModel(drawerTabs: PortraitDrawerTab[], activeDrawerTab: string) {
  const hand = drawerTabs.find((tab) => tab.id === 'hand') ?? drawerTabs.find((tab) => !tab.onActivate)
  const endTurn = drawerTabs.find((tab) => tab.id === 'end-turn' || tab.tone === 'end-turn')
  const panels = drawerTabs.filter((tab) => !tab.onActivate && tab !== endTurn)
  return {
    hand,
    endTurn,
    active: panels.find((tab) => tab.id === activeDrawerTab) ?? hand ?? panels[0],
    commands: drawerTabs.filter((tab) => tab !== endTurn && tab !== hand),
  }
}

// MANUAL GUIDE: This is the phone match layout, not the landing screen.
// It positions the HUD, field, hand and commands; App supplies their actions.
export function PortraitLayoutShell({
  turnBar,
  board,
  statusBar,
  compactStatusBar,
  statusBarAutoCollapse = false,
  drawerTabs,
  activeDrawerTab,
  onSelectDrawerTab,
  inspector,
  facingPlayerTwo = false,
  defaultHandCollapsed,
  handAutoCollapse = false,
  handRevealKey,
}: PortraitLayoutShellProps) {
  const [commandsOpen, setCommandsOpen] = useState(false)
  const [handCollapsed, setHandCollapsed] = useState(handRevealKey != null ? false : handAutoCollapse || (defaultHandCollapsed ?? true))
  const [statusDetailsOpen, setStatusDetailsOpen] = useState(false)
  const commandDrawerId = useId()
  const panelId = useId()
  const statusDetailsId = useId()
  const endTurnHintId = useId()
  const commandToggleRef = useRef<HTMLButtonElement | null>(null)
  const commandDrawerRef = useRef<HTMLDivElement | null>(null)
  const { hand: handTab, endTurn, active, commands } = portraitDrawerModel(drawerTabs, activeDrawerTab)
  const showingHand = active?.id === handTab?.id
  const panelExpanded = !handCollapsed && Boolean(active?.content)

  useEffect(() => {
    // Start small screens with the whole field visible. Opening a hand is an
    // explicit action thereafter; viewport changes must not undo that choice.
    if (defaultHandCollapsed == null && !handAutoCollapse) setHandCollapsed(window.innerHeight <= 740)
  }, [])

  useEffect(() => {
    if (handAutoCollapse) setHandCollapsed(true)
  }, [handAutoCollapse])

  useEffect(() => {
    if (handRevealKey == null) return
    setHandCollapsed(false)
    if (handTab && activeDrawerTab !== handTab.id) onSelectDrawerTab(handTab.id)
    // The signal, not changing callback identities or card counts, requests a
    // reveal. A manually retracted hand stays retracted until a new request.
  }, [handRevealKey])

  const closeCommands = () => {
    setCommandsOpen(false)
    window.requestAnimationFrame(() => commandToggleRef.current?.focus())
  }

  useEffect(() => {
    if (!commandsOpen) return
    const drawer = commandDrawerRef.current
    drawer?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const handleKeyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeCommands()
        return
      }
      if (event.key !== 'Tab' || !drawer) return
      const targets = Array.from(drawer.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      const first = targets[0]
      const last = targets[targets.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyboard)
    return () => window.removeEventListener('keydown', handleKeyboard)
  }, [commandsOpen])

  useEffect(() => {
    setCommandsOpen(false)
    if (activeDrawerTab !== handTab?.id) setHandCollapsed(false)
  }, [activeDrawerTab, facingPlayerTwo])

  useEffect(() => {
    if (statusBarAutoCollapse) setStatusDetailsOpen(false)
  }, [statusBarAutoCollapse])

  useEffect(() => {
    setStatusDetailsOpen(false)
  }, [facingPlayerTwo])

  const activateTab = (tab: PortraitDrawerTab) => {
    try {
      if (tab.onActivate) tab.onActivate()
      else {
        setHandCollapsed(false)
        onSelectDrawerTab(tab.id)
      }
    } finally {
      closeCommands()
    }
  }

  const commandIcon = (tab: PortraitDrawerTab) => {
    switch (tab.id) {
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
      data-hand-collapsed={!showingHand || handCollapsed ? 'true' : 'false'}
    >
      <div className={styles.turnBar} data-portrait-region="turn">{turnBar}</div>
      <div className={styles.arena} data-portrait-region="arena">
        <div className={styles.board} data-portrait-region="board">{board}</div>
      </div>

      <button
        type="button"
        className={styles.commandBackdrop}
        aria-label="Close command drawer"
        tabIndex={-1}
        hidden={!commandsOpen}
        onClick={closeCommands}
      />
      <div className={styles.drawers} data-portrait-region="dock" data-commands-open={commandsOpen ? 'true' : 'false'}>
        {compactStatusBar || statusBar ? (
          <div className={styles.statusBar} data-portrait-region="status" aria-label="Your status">
            <div className={styles.compactStatusContent}>{compactStatusBar ?? statusBar}</div>
            {compactStatusBar && statusBar ? (
              <>
                <button
                  type="button"
                  className={styles.statusBarToggle}
                  aria-expanded={statusDetailsOpen}
                  aria-controls={statusDetailsId}
                  aria-label={statusDetailsOpen ? 'Hide avatar details' : 'Show avatar details'}
                  onClick={() => setStatusDetailsOpen((open) => !open)}
                >
                  <span aria-hidden="true">{statusDetailsOpen ? '⌄' : 'ⓘ'}</span>
                </button>
                <div
                  id={statusDetailsId}
                  className={styles.statusBarDetails}
                  hidden={!statusDetailsOpen}
                  data-player-banner="true"
                >
                  {statusBar}
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        <div
          id={panelId}
          className={[styles.drawerPanel, showingHand ? styles.drawerPanelHand : ''].filter(Boolean).join(' ')}
          data-portrait-region="panel"
          data-active-drawer={active?.id}
          data-panel-expanded={panelExpanded ? 'true' : 'false'}
          hidden={!panelExpanded}
        >
          {!showingHand ? (
            <div className={styles.panelHeading}>
              <strong>{active?.label}</strong>
              <button type="button" aria-label={`Hide ${active?.label ?? 'panel'}`} onClick={() => setHandCollapsed(true)}>×</button>
            </div>
          ) : null}
          {active?.content ?? null}
        </div>

        {endTurn?.hint && (
          <div id={endTurnHintId} className={styles.endTurnHint} role="status">{endTurn.hint}</div>
        )}
        <div className={styles.drawerControlBar} data-portrait-region="controls" data-has-end-turn={endTurn ? 'true' : 'false'}>
          {handTab ? (
            <button
              type="button"
              aria-pressed={showingHand}
              aria-expanded={showingHand && panelExpanded}
              aria-controls={panelId}
              aria-label={showingHand && panelExpanded ? `Hide ${handTab.label}` : `Show ${handTab.label}`}
              data-highlighted={handTab.highlighted ? 'true' : undefined}
              className={[
                styles.handShortcut,
                showingHand ? styles.drawerTabButtonActive : '',
                handTab.highlighted ? styles.drawerTabButtonHighlighted : '',
              ].filter(Boolean).join(' ')}
              onClick={() => {
                if (showingHand) setHandCollapsed((collapsed) => !collapsed)
                else {
                  setHandCollapsed(false)
                  onSelectDrawerTab(handTab.id)
                }
              }}
            >
              <strong>{handTab.label}</strong>
              <small>{showingHand && panelExpanded ? 'Hide cards ⌄' : 'Show cards ⌃'}</small>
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
            <strong><span aria-hidden="true">☰ </span>Commands</strong>
            <small>{commands.length} actions</small>
          </button>
          {endTurn ? (
            <button
              type="button"
              className={[
                styles.drawerActionEndTurn,
                endTurn.highlighted ? styles.drawerTabButtonHighlighted : '',
              ].filter(Boolean).join(' ')}
              data-portrait-action="end-turn"
              data-highlighted={endTurn.highlighted ? 'true' : undefined}
              disabled={endTurn.disabled}
              aria-describedby={endTurn.hint ? endTurnHintId : undefined}
              onClick={() => endTurn.onActivate?.()}
            >
              {endTurn.label}
            </button>
          ) : null}
        </div>

        <div
          ref={commandDrawerRef}
          id={commandDrawerId}
          className={styles.commandDrawer}
          role="dialog"
          aria-modal="true"
          aria-label="Portrait game commands"
          hidden={!commandsOpen}
        >
          <div className={styles.commandDrawerHeading}>
            <strong>Commands</strong>
            <button type="button" aria-label="Close command drawer" onClick={closeCommands}>×</button>
          </div>
          <div className={styles.commandGrid}>
            {commands.map((tab) => (
              <button
                key={`command-${tab.id}`}
                type="button"
                disabled={tab.disabled}
                data-action={tab.onActivate ? 'true' : undefined}
                data-highlighted={tab.highlighted ? 'true' : undefined}
                aria-pressed={!tab.onActivate ? tab.id === active?.id : undefined}
                className={[
                  styles.commandButton,
                  tab.highlighted ? styles.drawerTabButtonHighlighted : '',
                ].filter(Boolean).join(' ')}
                onClick={() => activateTab(tab)}
              >
                <span className={styles.commandIcon} aria-hidden="true">{commandIcon(tab)}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      {inspector ? (
        <div className={styles.inspector} data-portrait-region="inspector">{inspector}</div>
      ) : null}
    </div>
  )
}
