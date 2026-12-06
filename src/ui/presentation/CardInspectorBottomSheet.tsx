import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { glossaryForKeyword } from '../../rules/keywordGlossary'
import { advanceImageSource, orderedImageSources } from './artworkImageFallbacks'
import styles from './CardInspectorBottomSheet.module.css'

export type InspectorAction = {
  id: string
  label: string
  disabled?: boolean
  title?: string
  onClick: () => void
}

export type InspectorImageOrientation = 'portrait' | 'landscape' | 'landscape-rotated'

type CardInspectorBottomSheetProps = {
  open: boolean
  title: string
  subtitle?: string
  image?: string | null
  /** Known originals/fallbacks, tried before extension guesses. */
  imageFallbackSources?: string[]
  cardKind?: string
  /** Stored artwork orientation; Site cards remain logically horizontal. */
  imageOrientation?: InspectorImageOrientation
  costText?: string | null
  thresholdText?: string | null
  keywords?: string[]
  rulesText?: string | null
  actions: InspectorAction[]
  onClose: () => void
}

type ImageSize = { width: number; height: number }

export function inspectorArtPresentation(
  cardKind?: string,
  imageOrientation?: InspectorImageOrientation,
  naturalSize?: ImageSize | null,
): { landscape: boolean; rotate90: boolean; aspectRatio: number } {
  const landscape = /^(site|atlas)$/i.test(cardKind?.trim() ?? '') ||
    imageOrientation === 'landscape' || imageOrientation === 'landscape-rotated'
  const measured = !!naturalSize && Number.isFinite(naturalSize.width) && Number.isFinite(naturalSize.height) &&
    naturalSize.width > 0 && naturalSize.height > 0
  const rotate90 = landscape && imageOrientation !== 'landscape' && (
    imageOrientation === 'landscape-rotated' || imageOrientation === 'portrait' ||
    !measured || naturalSize!.height > naturalSize!.width
  )
  const aspectRatio = measured
    ? (rotate90 ? naturalSize!.height / naturalSize!.width : naturalSize!.width / naturalSize!.height)
    : (landscape ? 7 / 5 : 5 / 7)
  return { landscape, rotate90, aspectRatio }
}

function imageFallbacks(src?: string | null, fallbacks: readonly string[] = []): string[] {
  const known = orderedImageSources(src, fallbacks)
  const guesses = known.flatMap(raw => {
    const out: string[] = []
    if (/\.webp$/i.test(raw)) out.push(raw.replace(/\.webp$/i, '.png'), raw.replace(/\.webp$/i, '.jpg'))
    if (/\/assets\/Images\//.test(raw)) out.push(raw.replace('/assets/Images/', '/assets/images/'))
    return out
  })
  return orderedImageSources(known[0], [...known.slice(1), ...guesses])
}

function focusableElements(scope: HTMLElement): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]'))
    .filter(element => element.tabIndex >= 0 && !element.hasAttribute('disabled') && element.getClientRects().length > 0)
}

export function CardInspectorBottomSheet({
  open, title, subtitle, image, imageFallbackSources, cardKind, imageOrientation, costText, thresholdText,
  keywords = [], rulesText, actions, onClose,
}: CardInspectorBottomSheetProps) {
  const id = useId()
  const [activeKeyword, setActiveKeyword] = useState<string | null>(null)
  const [showArt, setShowArt] = useState(false)
  const [naturalSize, setNaturalSize] = useState<ImageSize | null>(null)
  const [imageFailed, setImageFailed] = useState(false)
  const [imageLoading, setImageLoading] = useState(true)
  const dialogRef = useRef<HTMLElement>(null)
  const artDialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const artCloseRef = useRef<HTMLButtonElement>(null)
  const thumbRef = useRef<HTMLButtonElement>(null)
  const previousArtOpen = useRef(false)

  const cleanKeywords = useMemo(() => {
    const seen = new Set<string>()
    return keywords.map(keyword => keyword.trim()).filter(keyword => {
      if (!keyword || seen.has(keyword.toLowerCase())) return false
      seen.add(keyword.toLowerCase())
      return true
    })
  }, [keywords])
  const imageSrcs = useMemo(() => imageFallbacks(image, imageFallbackSources), [image, imageFallbackSources])
  const imageSourceKey = imageSrcs.join('|')
  const art = inspectorArtPresentation(cardKind, imageOrientation, naturalSize)
  const artStyle = { '--card-art-ratio': art.aspectRatio } as React.CSSProperties
  const primaryActions = actions.slice(0, 2)
  const otherActions = actions.slice(2)

  useEffect(() => {
    setActiveKeyword(null)
    setShowArt(false)
  }, [open, title, image, cardKind, imageOrientation])

  useEffect(() => {
    setNaturalSize(null)
  }, [imageSourceKey])

  useEffect(() => {
    setImageFailed(false)
    setImageLoading(true)
  }, [open, imageSourceKey])

  useEffect(() => {
    if (!open) return
    const previousFocus = document.activeElement as HTMLElement | null
    closeRef.current?.focus({ preventScroll: true })
    return () => {
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      const scope = showArt ? artDialogRef.current : dialogRef.current
      if (!scope) return
      // Yield to a separate game modal if it has taken keyboard focus.
      const active = document.activeElement
      if (!scope.contains(active) && active !== document.body && active !== document.documentElement) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (showArt) setShowArt(false)
        else onClose()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = focusableElements(scope)
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first) {
        event.preventDefault()
        scope.focus()
      } else if (event.shiftKey && (document.activeElement === first || !scope.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !scope.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open, showArt, onClose])

  useEffect(() => {
    if (showArt) artCloseRef.current?.focus({ preventScroll: true })
    else if (previousArtOpen.current) thumbRef.current?.focus({ preventScroll: true })
    previousArtOpen.current = showArt
  }, [showArt])

  if (!open) return null

  const imageLoaded = (event: React.SyntheticEvent<HTMLImageElement>) => {
    setNaturalSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
    setImageLoading(false)
  }
  const imageError = (event: React.SyntheticEvent<HTMLImageElement>) => {
    if (!advanceImageSource(event.currentTarget)) {
      setImageFailed(true)
      setImageLoading(false)
    }
  }
  const definition = activeKeyword ? glossaryForKeyword(activeKeyword) : null
  const actionReasonId = (actionId: string) => id + '-reason-' + encodeURIComponent(actionId)
  const renderAction = (action: InspectorAction, primary: boolean) => (
    <button
      key={action.id}
      type="button"
      className={primary ? styles.primaryAction : styles.secondaryAction}
      disabled={action.disabled}
      title={action.title}
      aria-describedby={action.disabled && action.title ? actionReasonId(action.id) : undefined}
      onClick={action.onClick}
    >
      {action.label}
    </button>
  )

  return (
    <div className={styles.overlay} data-card-kind={cardKind ?? 'card'} data-inspector-overlay>
      <button type="button" className={styles.backdrop} tabIndex={-1} aria-label="Dismiss card inspector" onClick={onClose} />
      <section
        ref={dialogRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id + '-title'}
        aria-describedby={id + '-rules'}
        aria-hidden={showArt || undefined}
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div className={styles.heading}>
            <span className={styles.eyebrow}>{cardKind ?? 'Card'} details</span>
            <h2 id={id + '-title'} className={styles.title}>{title}</h2>
            {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
          </div>
          <button ref={closeRef} type="button" className={styles.closeButton} onClick={onClose} aria-label="Close card inspector">
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className={styles.body} data-inspector-body>
          <div className={styles.metaRow}>
            {imageSrcs.length > 0 && !imageFailed ? (
              <button
                ref={thumbRef}
                type="button"
                className={styles.thumbButton + (art.landscape ? ' ' + styles.landscapeThumb : '')}
                style={artStyle}
                aria-label={'View ' + title + ' artwork'}
                onClick={() => setShowArt(true)}
                data-art-layout={art.landscape ? 'landscape' : 'portrait'}
              >
                {imageLoading && <span className={styles.imageStatus}>Loading art…</span>}
                <img
                  key={imageSrcs[0]}
                  src={imageSrcs[0]}
                  data-fallbacks={imageSrcs.slice(1).join('|')}
                  onLoad={imageLoaded}
                  onError={imageError}
                  alt={title + ' card'}
                  className={styles.cardImage + (art.rotate90 ? ' ' + styles.rotatedImage : '')}
                  data-art-rotation={art.rotate90 ? '90' : '0'}
                />
                <span className={styles.artHint} aria-hidden="true">View art ↗</span>
              </button>
            ) : (
              <div className={styles.thumbPlaceholder + (art.landscape ? ' ' + styles.landscapeThumb : '')} style={artStyle}>
                Artwork unavailable
              </div>
            )}
            <dl className={styles.stats}>
              {!/^(site|atlas)$/i.test(cardKind?.trim() ?? '') && <div><dt>Cost</dt><dd>{costText ?? '—'}</dd></div>}
              <div><dt>{/^(site|atlas)$/i.test(cardKind?.trim() ?? '') ? 'Provides' : 'Threshold'}</dt><dd>{thresholdText ?? 'None'}</dd></div>
            </dl>
          </div>

          {cleanKeywords.length > 0 && (
            <section className={styles.keywords} aria-label="Card keywords">
              <div className={styles.keywordWrap}>
                {cleanKeywords.map(keyword => {
                  const hasDefinition = !!glossaryForKeyword(keyword)
                  const expanded = activeKeyword?.toLowerCase() === keyword.toLowerCase()
                  return hasDefinition ? (
                    <button
                      key={keyword}
                      type="button"
                      className={styles.keywordChip}
                      aria-expanded={expanded}
                      aria-controls={id + '-keyword'}
                      onClick={() => setActiveKeyword(expanded ? null : keyword)}
                    >
                      {keyword}<span className={styles.infoDot} aria-hidden="true">i</span>
                    </button>
                  ) : <span key={keyword} className={styles.keywordLabel}>{keyword}</span>
                })}
              </div>
              <div id={id + '-keyword'} className={styles.keywordDefinition} role="note" hidden={!definition}>
                {definition && <><strong>{activeKeyword}</strong><p>{definition}</p></>}
              </div>
            </section>
          )}

          <section className={styles.rulesSection} aria-label="Card rules">
            <h3 className={styles.sectionLabel}>Rules</h3>
            <div id={id + '-rules'} className={styles.rulesText}>{rulesText?.trim() || 'No additional rules text.'}</div>
          </section>

          {otherActions.length > 0 && (
            <section className={styles.otherActions} aria-label="Other card actions">
              <h3 className={styles.sectionLabel}>Other actions</h3>
              <div className={styles.actionGrid}>{otherActions.map(action => renderAction(action, false))}</div>
            </section>
          )}
          {actions.filter(action => action.disabled && action.title).map(action => (
            <p key={action.id} id={actionReasonId(action.id)} className={styles.actionReason}>
              <strong>{action.label}:</strong> {action.title}
            </p>
          ))}
        </div>

        <footer className={styles.actions} data-inspector-actions>
          {primaryActions.length ? primaryActions.map(action => renderAction(action, true)) : (
            <p className={styles.noActions}>No actions available right now.</p>
          )}
        </footer>
      </section>

      {showArt && imageSrcs.length > 0 && (
        <div
          ref={artDialogRef}
          className={styles.artOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={title + ' artwork'}
          tabIndex={-1}
        >
          <button type="button" className={styles.artBackdrop} tabIndex={-1} aria-label="Dismiss artwork" onClick={() => setShowArt(false)} />
          <header className={styles.artHeader}>
            <h2>{title}</h2>
            <button ref={artCloseRef} type="button" className={styles.closeButton} aria-label="Close artwork" onClick={() => setShowArt(false)}>
              <span aria-hidden="true">×</span>
            </button>
          </header>
          <div className={styles.artBody}>
            <div className={styles.artStage + (art.landscape ? ' ' + styles.landscapeStage : '')} style={artStyle} data-art-layout={art.landscape ? 'landscape' : 'portrait'}>
              {imageFailed ? <p className={styles.artUnavailable}>Artwork unavailable</p> : (
                <img
                  src={imageSrcs[0]}
                  data-fallbacks={imageSrcs.slice(1).join('|')}
                  onLoad={imageLoaded}
                  onError={imageError}
                  alt={title + ' artwork'}
                  className={styles.cardImage + (art.rotate90 ? ' ' + styles.rotatedImage : '')}
                  data-art-rotation={art.rotate90 ? '90' : '0'}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
