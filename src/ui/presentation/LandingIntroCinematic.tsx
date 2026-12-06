import React, { useEffect } from 'react'
import { FEATURED_LANDING_CARDS, SUPPORTING_LANDING_CARDS } from './landingCardMontage'
import { decorativeImageError, orderedImageSources } from './artworkImageFallbacks'

export const LIGHTNING_BOLT_ART_SRCS = [
  '/assets/Images/bet-lightning_bolt-b-s.png',
  '/assets/Images/alp-lightning_bolt-b-s.png',
]

const DRAWASPELL_LOGO_SRCS = [
  '/assets/DrawAS_Clear.png',
  '/assets/drawaspell-banner.png',
  '/assets/sorcery_logo.png',
]

// MANUAL GUIDE: This timer closes the intro overlay. If you retime the
// animation, also check the .landing-intro styles in twoPointFiveD.css.
const LANDING_INTRO_DURATION_MS = 9400

const FEATURE_CARD_LAYOUTS = [
  { x: -27, y: -4, rotate: -13 },
  { x: -14, y: 7, rotate: -7 },
  { x: 0, y: -6, rotate: 1 },
  { x: 15, y: 6, rotate: 8 },
  { x: 28, y: -3, rotate: 14 },
] as const

const SPARKS = [
  { x: -43, y: -15, dx: -110, dy: -74, delay: 0 },
  { x: -34, y: 4, dx: -92, dy: 48, delay: 35 },
  { x: -26, y: -24, dx: -64, dy: -112, delay: 70 },
  { x: -17, y: 16, dx: -38, dy: 92, delay: 20 },
  { x: -8, y: -10, dx: -18, dy: -88, delay: 95 },
  { x: 4, y: 18, dx: 12, dy: 116, delay: 50 },
  { x: 13, y: -20, dx: 32, dy: -102, delay: 110 },
  { x: 22, y: 8, dx: 56, dy: 58, delay: 15 },
  { x: 31, y: -8, dx: 82, dy: -54, delay: 82 },
  { x: 39, y: 16, dx: 108, dy: 84, delay: 45 },
  { x: 46, y: -21, dx: 132, dy: -96, delay: 125 },
  { x: -48, y: 11, dx: -142, dy: 68, delay: 105 },
  { x: 7, y: -27, dx: 18, dy: -132, delay: 58 },
  { x: 27, y: 23, dx: 68, dy: 126, delay: 138 },
] as const

type Props = {
  visible: boolean
  cycle: number
  reducedMotion?: boolean
  onComplete: () => void
  onSkip: () => void
  resolveAssetSrc?: (src: string) => string | undefined
  resolveAssetFallbacks?: (src: string) => string[]
}

export function LandingIntroCinematic({
  visible,
  cycle,
  reducedMotion = false,
  onComplete,
  onSkip,
  resolveAssetSrc,
  resolveAssetFallbacks,
}: Props) {
  useEffect(() => {
    if (!visible) return
    if (reducedMotion) {
      onComplete()
      return
    }
    const timer = window.setTimeout(onComplete, LANDING_INTRO_DURATION_MS)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSkip()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [cycle, onComplete, onSkip, reducedMotion, visible])

  if (!visible || reducedMotion) return null

  const resolveSrcs = (src: string) => orderedImageSources(resolveAssetSrc?.(src) ?? src, resolveAssetFallbacks?.(src))
  const lightningBoltSrcs = [...new Set(LIGHTNING_BOLT_ART_SRCS.flatMap(resolveSrcs))]
  // The clean logo ships with the app rather than the external card-art pack.
  // Keep its exact public path local while retaining CDN-backed legacy fallbacks.
  const drawaspellLogoSrcs = [...new Set(DRAWASPELL_LOGO_SRCS.flatMap((src, index) => (
    index === 0 ? [src] : resolveSrcs(src)
  )))]

  return (
    <div
      key={cycle}
      className="landing-intro"
      role="dialog"
      aria-modal="true"
      aria-label="DrawASpell is loading"
    >
      <div className="landing-intro__storm" aria-hidden="true">
        <img
          key={lightningBoltSrcs[0]}
          className="landing-intro__card-art"
          src={lightningBoltSrcs[0]}
          data-fallbacks={lightningBoltSrcs.slice(1).join('|')}
          onError={decorativeImageError}
          alt=""
          {...{ fetchpriority: 'high' }}
          decoding="async"
          draggable={false}
        />
        <div className="landing-intro__clouds" />
        <div className="landing-intro__rain rain-a" />
        <div className="landing-intro__rain rain-b" />
      </div>

      <svg
        className="landing-intro__lightning"
        viewBox="0 0 1000 620"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <filter id={`landing-bolt-glow-${cycle}`} x="-80%" y="-30%" width="260%" height="180%">
            <feGaussianBlur stdDeviation="12" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <path
          className="landing-intro__bolt-glow"
          pathLength="1"
          d="M520 -30 L488 72 L536 126 L476 205 L527 258 L491 325 L512 386"
          filter={`url(#landing-bolt-glow-${cycle})`}
        />
        <path
          className="landing-intro__bolt-core"
          pathLength="1"
          d="M520 -30 L488 72 L536 126 L476 205 L527 258 L491 325 L512 386"
        />
        <path
          className="landing-intro__bolt-branch branch-a"
          pathLength="1"
          d="M505 153 L430 205 L397 273"
        />
        <path
          className="landing-intro__bolt-branch branch-b"
          pathLength="1"
          d="M511 280 L583 318 L620 377"
        />
        <path
          className="landing-intro__bolt-branch branch-c"
          pathLength="1"
          d="M497 325 L445 363 L426 412"
        />
      </svg>

      <div className="landing-intro__flash" aria-hidden="true" />
      <div className="landing-intro__impact" aria-hidden="true">
        <span className="landing-intro__shockwave shockwave-a" />
        <span className="landing-intro__shockwave shockwave-b" />
        <span className="landing-intro__impact-core" />
        {SPARKS.map((spark, index) => (
          <span
            key={index}
            className="landing-intro__spark"
            style={{
              ['--spark-x' as any]: `${spark.x}%`,
              ['--spark-y' as any]: `${spark.y}%`,
              ['--spark-dx' as any]: `${spark.dx}px`,
              ['--spark-dy' as any]: `${spark.dy}px`,
              ['--spark-delay' as any]: `${spark.delay}ms`,
            }}
          />
        ))}
      </div>

      <div className="landing-intro__logo-stage">
        <div className="landing-intro__logo-aura" aria-hidden="true" />
        <img
          className="landing-intro__logo"
          src={drawaspellLogoSrcs[0]}
          data-fallbacks={drawaspellLogoSrcs.slice(1).join('|')}
          onError={decorativeImageError}
          alt="DrawASpell.com"
          {...{ fetchpriority: 'high' }}
          decoding="async"
          draggable={false}
        />
        <div className="landing-intro__tagline">The realm awakens</div>
      </div>

      <div className="landing-intro__montage" aria-hidden="true">
        <div className="landing-intro__montage-sigil" />
        <div className="landing-intro__featured-cards">
          {FEATURED_LANDING_CARDS.map((card, index) => {
            const layout = FEATURE_CARD_LAYOUTS[index % FEATURE_CARD_LAYOUTS.length]
            const sources = resolveSrcs(card.src)
            return (
              <figure
                key={card.src}
                className={`landing-intro__featured-card is-${card.accent}`}
                style={{
                  ['--montage-delay' as any]: `${2140 + (index * 430)}ms`,
                  ['--montage-x' as any]: `${layout.x}vw`,
                  ['--montage-y' as any]: `${layout.y}vh`,
                  ['--montage-rotate' as any]: `${layout.rotate}deg`,
                  ['--montage-depth' as any]: `${10 + index}`,
                }}
              >
                <div className="landing-intro__card-frame">
                  <img
                    key={sources[0]}
                    src={sources[0]}
                    data-fallbacks={sources.slice(1).join('|')}
                    onError={decorativeImageError}
                    alt=""
                    {...{ fetchpriority: 'high' }}
                    decoding="async"
                    draggable={false}
                  />
                  <span className="landing-intro__card-glint" />
                </div>
              </figure>
            )
          })}
        </div>

        <div className="landing-intro__supporting-cards">
          {SUPPORTING_LANDING_CARDS.map((card, index) => {
            const sources = resolveSrcs(card.src)
            return (
              <figure
                key={card.src}
                className={`landing-intro__supporting-card is-${card.accent}`}
                style={{
                  ['--montage-delay' as any]: `${5050 + ((index % 10) * 86) + (Math.floor(index / 10) * 230)}ms`,
                  ['--montage-x' as any]: `${5 + ((index * 37) % 91)}%`,
                  ['--montage-y' as any]: `${7 + ((index * 53) % 78)}%`,
                  ['--montage-rotate' as any]: `${-18 + ((index * 29) % 37)}deg`,
                  ['--montage-scale' as any]: `${0.82 + ((index % 5) * 0.075)}`,
                }}
              >
                <img
                  key={sources[0]}
                  src={sources[0]}
                  data-fallbacks={sources.slice(1).join('|')}
                  onError={decorativeImageError}
                  alt=""
                  {...{ fetchpriority: 'low' }}
                  decoding="async"
                  draggable={false}
                />
              </figure>
            )
          })}
        </div>

      </div>

      <div className="landing-intro__loadout">
        <span className="landing-intro__progress" aria-hidden="true"><i /></span>
      </div>

      <button type="button" className="landing-intro__skip" onClick={onSkip}>
        Skip <span aria-hidden="true">↗</span>
      </button>
    </div>
  )
}
