import React from 'react'
import './spellbookPeek.css'

export type PlaymatPlayerZones = {
  player: 1 | 2
  displayName?: string
  atlasCount: number
  spellbookCount: number
  cemeteryCount: number
  banishedCount: number
  cemeteryImage?: string
  banishedImage?: string
  canDrawAtlas?: boolean
  canDrawSpellbook?: boolean
  onDrawAtlas?: () => void
  onDrawSpellbook?: () => void
  onLookAtSpellbookTop?: () => void
  onOpenCemetery?: () => void
  onOpenBanished?: () => void
  // Browsing a pile in paused Rules Lab is not a draw. Keep it independent
  // of the active seat, the draw highlight and the turn-start notification.
  onSetupPile?: (zone:'atlas'|'spellbook'|'cemetery'|'banished')=>void
}

type BattlefieldPlaymatFrameProps = {
  children: React.ReactNode
  playerOne: PlaymatPlayerZones
  playerTwo: PlaymatPlayerZones
  compactOpponentDecks?: boolean
  compactQuestPiles?: boolean
  activeDrawPlayer?: 1 | 2 | null
  turnStartPlayer?: 1 | 2 | null
  turnNumber?: number
  reducedMotion?: boolean
  facePlayerTwoPrompts?: boolean
  resolveAssetSrc?: (src: string) => string | undefined
}

type ZoneKind = 'cemetery' | 'banished' | 'atlas' | 'spellbook'
type DrawDeckKind = 'atlas' | 'spellbook'

type ZoneProps = {
  kind: ZoneKind
  count: number
  player: 1 | 2
  image?: string
  drawReady?: boolean
  setupBrowse?: boolean
  onClick?: () => void
  onLook?: () => void
  slot: string
  compact?: boolean
  resolveAssetSrc?: (src: string) => string | undefined
}

const zoneLabel = (kind: ZoneKind) => {
  if (kind === 'cemetery') return 'Cemetery'
  if (kind === 'banished') return 'Banished'
  if (kind === 'atlas') return 'Atlas'
  return 'Spellbook'
}

const zoneBack = (kind: ZoneKind) => {
  if (kind === 'atlas') return '/assets/Sorcery_Atlas.png'
  if (kind === 'spellbook') return '/assets/Sorcery_Spellbook.png'
  return undefined
}

function PlaymatZone({
  kind,
  count,
  player,
  image,
  drawReady = false,
  setupBrowse = false,
  onClick,
  onLook,
  slot,
  compact = false,
  resolveAssetSrc,
}: ZoneProps) {
  const label = zoneLabel(kind)
  const rawSrc = image || zoneBack(kind)
  const src = rawSrc ? (resolveAssetSrc?.(rawSrc) ?? rawSrc) : undefined
  const isPublicCardZone = kind === 'cemetery' || kind === 'banished'
  const lookReady = !drawReady && !setupBrowse && count > 0 && !!onLook
  const action = lookReady ? onLook : (setupBrowse || isPublicCardZone || drawReady) ? onClick : undefined
  const visibleLayers = Math.min(4, Math.max(0, count - 1))

  return (
    <button
      type="button"
      className={`so-playmat-zone is-${kind} slot-${slot}`}
      data-draw-ready={drawReady ? 'true' : 'false'}
      data-look-ready={lookReady ? 'true' : 'false'}
      data-empty={count <= 0 ? 'true' : 'false'}
      data-player={player}
      disabled={!action}
      onClick={action}
      aria-label={
        setupBrowse ? `Browse Player ${player} ${label} in setup, ${count} cards` : isPublicCardZone
          ? `Open Player ${player} ${label.toLowerCase()}, ${count} card${count === 1 ? '' : 's'}`
          : lookReady ? `Look at top card of your Spellbook, ${count} card${count === 1 ? '' : 's'} remaining`
            : `${drawReady ? 'Draw from' : `Player ${player}`} ${label}, ${count} card${count === 1 ? '' : 's'} remaining`
      }
    >
      {!compact && <span className="so-playmat-zone__well" aria-hidden="true" />}
      {!compact && <span className="so-playmat-zone__stack" aria-hidden="true">
        {Array.from({ length: visibleLayers }).map((_, index) => (
          <i
            key={index}
            className="so-playmat-zone__layer"
            style={{ ['--stack-index' as any]: index + 1 }}
          />
        ))}
        <span className="so-playmat-zone__card">
          {src && count > 0 ? (
            <img
              src={src}
              alt=""
              draggable={false}
              onError={(event) => {
                event.currentTarget.style.display = 'none'
              }}
            />
          ) : (
            <span className="so-playmat-zone__empty-mark">{isPublicCardZone ? '✦' : '◇'}</span>
          )}
        </span>
      </span>}
      {lookReady && !compact && <span className="so-playmat-zone__look" aria-hidden="true">Look at top card</span>}
      <span className="so-playmat-zone__caption">
        <strong>{lookReady && compact ? 'Look at top card' : label}</strong>
        <em>{count}</em>
      </span>
    </button>
  )
}

function PlayerRail({
  zones,
  position,
  activeDraw,
  hideDecks = false,
  compact = false,
  resolveAssetSrc,
}: {
  zones: PlaymatPlayerZones
  position: 'top' | 'bottom'
  activeDraw: boolean
  hideDecks?: boolean
  compact?: boolean
  resolveAssetSrc?: (src: string) => string | undefined
}) {
  const deckSlots: Record<ZoneKind, string> = position === 'top'
    ? { spellbook: 'far-left', atlas: 'inner-left', cemetery: 'inner-right', banished: 'far-right' }
    : { atlas: 'far-left', spellbook: 'inner-left', cemetery: 'inner-right', banished: 'far-right' }
  const peek = !zones.onSetupPile && zones.spellbookCount > 0 ? zones.onLookAtSpellbookTop : undefined

  const renderZone = (kind: ZoneKind) => {
    if (kind === 'cemetery' || kind === 'banished') {
      const isCemetery = kind === 'cemetery'
      return (
        <PlaymatZone
          key={kind}
          kind={kind}
          count={isCemetery ? zones.cemeteryCount : zones.banishedCount}
          player={zones.player}
          image={isCemetery ? zones.cemeteryImage : zones.banishedImage}
          setupBrowse={!!zones.onSetupPile}
          onClick={zones.onSetupPile?()=>zones.onSetupPile!(kind):isCemetery ? zones.onOpenCemetery : zones.onOpenBanished}
          slot={deckSlots[kind]}
          compact={compact}
          resolveAssetSrc={resolveAssetSrc}
        />
      )
    }

    const isAtlas = kind === 'atlas'
    return (
      <PlaymatZone
        key={kind}
        kind={kind}
        count={isAtlas ? zones.atlasCount : zones.spellbookCount}
        player={zones.player}
        drawReady={activeDraw && (isAtlas ? zones.canDrawAtlas : zones.canDrawSpellbook)}
        setupBrowse={!!zones.onSetupPile}
        onClick={zones.onSetupPile?()=>zones.onSetupPile!(kind):isAtlas ? zones.onDrawAtlas : zones.onDrawSpellbook}
        onLook={isAtlas ? undefined : peek}
        slot={deckSlots[kind]}
        compact={compact}
        resolveAssetSrc={resolveAssetSrc}
      />
    )
  }

  const leftZones: ZoneKind[] = hideDecks
    ? []
    : position === 'top'
      ? ['spellbook', 'atlas']
      : ['atlas', 'spellbook']
  const rightZones: ZoneKind[] = position === 'top' ? ['banished', 'cemetery'] : ['cemetery', 'banished']
  const hiddenSpellbookAction = hideDecks && !activeDraw && peek && (
    <button type="button" className="so-playmat-rail__spellbook-look"
      aria-label="Look at top card of your Spellbook" onClick={peek}>Look at top card</button>
  )

  if (compact) {
    const count: Record<ZoneKind, number> = {
      atlas: zones.atlasCount,
      spellbook: zones.spellbookCount,
      cemetery: zones.cemeteryCount,
      banished: zones.banishedCount,
    }
    const visibleZones = [...leftZones, ...rightZones].filter(kind => count[kind] > 0)
    if (!visibleZones.length && !hiddenSpellbookAction) return null
    return (
      <div className={`so-playmat-rail is-${position} so-playmat-rail--quest`} role="group"
        aria-label={position === 'top' ? 'Enemy card piles' : 'Your card piles'}>
        {position === 'top' && <span>Enemy</span>}
        {visibleZones.map(renderZone)}
        {hiddenSpellbookAction}
      </div>
    )
  }

  return (
    <div className={`so-playmat-rail is-${position}`} data-player={zones.player}>
      <div className="so-playmat-rail__zones is-left" data-zone-side="left">
        {leftZones.map(renderZone)}
        {hiddenSpellbookAction}
      </div>
      <div className="so-playmat-rail__identity" aria-hidden="true">
        <span>{zones.displayName?.trim() || `P${zones.player}`}</span>
        {activeDraw && <strong>Draw phase · choose a deck</strong>}
      </div>
      <div className="so-playmat-rail__zones is-right" data-zone-side="right">
        {rightZones.map(renderZone)}
      </div>
    </div>
  )
}

function TurnOpeningPrompt({
  zones,
  turnNumber,
  canChoose,
  reducedMotion,
  resolveAssetSrc,
  facePlayerTwo,
}: {
  zones: PlaymatPlayerZones
  turnNumber?: number
  canChoose: boolean
  reducedMotion: boolean
  resolveAssetSrc?: (src: string) => string | undefined
  facePlayerTwo: boolean
}) {
  const [choosing, setChoosing] = React.useState<DrawDeckKind | null>(null)
  const [hidden, setHidden] = React.useState(false)
  const timerRef = React.useRef<number | null>(null)

  React.useEffect(() => () => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current)
  }, [])

  const choices: Array<{
    kind: DrawDeckKind
    label: string
    action: string
    count: number
    enabled: boolean
    onChoose?: () => void
  }> = [
    {
      kind: 'atlas',
      label: 'Atlas',
      action: 'Draw a Site',
      count: zones.atlasCount,
      enabled: canChoose && !!zones.canDrawAtlas && !!zones.onDrawAtlas,
      onChoose: zones.onDrawAtlas,
    },
    {
      kind: 'spellbook',
      label: 'Spellbook',
      action: 'Draw a Spell',
      count: zones.spellbookCount,
      enabled: canChoose && !!zones.canDrawSpellbook && !!zones.onDrawSpellbook,
      onChoose: zones.onDrawSpellbook,
    },
  ]

  const choose = (choice: (typeof choices)[number]) => {
    if (!choice.enabled || !choice.onChoose || choosing) return
    setChoosing(choice.kind)
    if (reducedMotion) {
      choice.onChoose()
      return
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      choice.onChoose?.()
    }, 280)
  }

  const turnName = zones.displayName?.trim() || `P${zones.player}`
  const heading = canChoose ? 'Your Turn Begins' : 'Enemy Turn Begins'

  if (canChoose && hidden) {
    return (
      <button
        type="button"
        className="so-turn-opening-peek"
        data-player={zones.player}
        data-seat-facing={facePlayerTwo && zones.player === 2 ? 'player-two' : 'shared'}
        onClick={() => setHidden(false)}
        aria-label="Return to the pending Atlas or Spellbook draw choice"
      >
        <span>Draw pending</span>
        <strong>Choose Atlas or Spellbook</strong>
      </button>
    )
  }

  return (
    <div
      className={[
        'so-turn-opening',
        choosing ? `is-choosing-${choosing}` : '',
        canChoose ? 'is-local-choice' : 'is-waiting',
      ].filter(Boolean).join(' ')}
      data-player={zones.player}
      data-seat-facing={facePlayerTwo && zones.player === 2 ? 'player-two' : 'shared'}
      role={canChoose ? 'dialog' : 'status'}
      aria-modal={canChoose ? 'false' : undefined}
      aria-live={canChoose ? undefined : 'polite'}
      aria-label={canChoose
        ? `${turnName} begins their turn, choose a deck to draw from`
        : `Enemy turn begins. ${turnName} is taking their turn.`}
    >
      {canChoose && <div className="so-turn-opening__veil" aria-hidden="true" />}
      {canChoose && <div className="so-turn-opening__rays" aria-hidden="true" />}
      <div className="so-turn-opening__panel">
        <div className="so-turn-opening__sigil" aria-hidden="true">
          <i />
          <span>{zones.player}</span>
        </div>
        <div className="so-turn-opening__copy">
          <span className="so-turn-opening__eyebrow">
            {turnNumber != null ? `Turn ${turnNumber} · ` : ''}{turnName}
          </span>
          <strong>{heading}</strong>
          <p>{canChoose ? 'Choose your draw' : `${turnName} is taking their turn.`}</p>
        </div>
        {canChoose && <div className="so-turn-opening__choices" aria-label="Choose a draw pile">
          {choices.map((choice) => {
            const rawBack = zoneBack(choice.kind)
            const back = rawBack ? (resolveAssetSrc?.(rawBack) ?? rawBack) : undefined
            const selected = choosing === choice.kind
            return (
              <button
                key={choice.kind}
                type="button"
                className={[
                  'so-turn-opening__choice',
                  `is-${choice.kind}`,
                  selected ? 'is-selected' : '',
                ].filter(Boolean).join(' ')}
                disabled={!choice.enabled || !!choosing}
                onClick={() => choose(choice)}
                aria-label={`${choice.action} from the ${choice.label}, ${choice.count} cards remaining`}
              >
                <span className="so-turn-opening__choice-glow" aria-hidden="true" />
                <span className="so-turn-opening__mini-stack" aria-hidden="true">
                  <i />
                  <i />
                  {back && <img src={back} alt="" draggable={false} />}
                </span>
                <span className="so-turn-opening__choice-copy">
                  <strong>{choice.label}</strong>
                  <em>{choice.action}</em>
                  <small>{choice.count} remaining</small>
                </span>
              </button>
            )
          })}
        </div>}
        {canChoose && <div className="so-turn-opening__secondary">
          {!!zones.spellbookCount && zones.onLookAtSpellbookTop && (
            <button type="button" className="so-turn-opening__inspect"
              aria-label="Look at top card of your Spellbook" disabled={!!choosing}
              onClick={zones.onLookAtSpellbookTop}>Look at top card</button>
          )}
          <button
            type="button"
            className="so-turn-opening__inspect"
            disabled={!!choosing}
            onClick={() => setHidden(true)}
          >
            Inspect Board First
          </button>
        </div>}
      </div>
    </div>
  )
}

export function BattlefieldPlaymatFrame({
  children,
  playerOne,
  playerTwo,
  compactOpponentDecks = false,
  compactQuestPiles = false,
  activeDrawPlayer = null,
  turnStartPlayer = activeDrawPlayer,
  turnNumber,
  reducedMotion = false,
  facePlayerTwoPrompts = false,
  resolveAssetSrc,
}: BattlefieldPlaymatFrameProps) {
  const turnStartZones = turnStartPlayer === 1
    ? playerOne
    : turnStartPlayer === 2
      ? playerTwo
      : null
  return (
    <div
      className="so-playmat-frame"
      data-start-phase={turnStartZones ? 'true' : 'false'}
      data-face-player-two={facePlayerTwoPrompts ? 'true' : undefined}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-opponent-decks-compact={compactOpponentDecks ? 'true' : 'false'}
      data-quest-piles={compactQuestPiles ? 'compact' : undefined}
    >
      <PlayerRail
        zones={playerTwo}
        position="top"
        activeDraw={activeDrawPlayer === 2}
        hideDecks={compactOpponentDecks}
        compact={compactQuestPiles}
        resolveAssetSrc={resolveAssetSrc}
      />
      <div className="so-playmat-board-shell">{children}</div>
      {turnStartZones && (
        <TurnOpeningPrompt
          key={`${turnStartZones.player}:${turnNumber ?? 'turn'}`}
          zones={turnStartZones}
          turnNumber={turnNumber}
          canChoose={activeDrawPlayer === turnStartZones.player}
          reducedMotion={reducedMotion}
          facePlayerTwo={facePlayerTwoPrompts}
          resolveAssetSrc={resolveAssetSrc}
        />
      )}
      <PlayerRail
        zones={playerOne}
        position="bottom"
        activeDraw={activeDrawPlayer === 1}
        compact={compactQuestPiles}
        resolveAssetSrc={resolveAssetSrc}
      />
    </div>
  )
}
