import React from 'react'
import { LANDING_MONTAGE_CARDS, type LandingMontageCard } from './landingCardMontage'
import { decorativeImageError, orderedImageSources } from './artworkImageFallbacks'

const CARD_LANES = [0, 1, 2].map((lane) =>
  LANDING_MONTAGE_CARDS.filter((_, index) => index % 3 === lane),
)

function CardSequence({
  cards,
  resolveAssetSrc,
  resolveAssetFallbacks,
}: {
  cards: readonly LandingMontageCard[]
  resolveAssetSrc?: (src: string) => string | undefined
  resolveAssetFallbacks?: (src: string) => string[]
}) {
  return (
    <div className="landing-card-backdrop__set">
      {cards.map((card, index) => {
        const sources = orderedImageSources(resolveAssetSrc?.(card.src) ?? card.src, resolveAssetFallbacks?.(card.src))
        return (
          <figure
            key={`${card.src}-${index}`}
            className={`landing-card-backdrop__card is-${card.accent}`}
          >
            <img
              key={sources[0]}
              src={sources[0]}
              data-fallbacks={sources.slice(1).join('|')}
              onError={decorativeImageError}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          </figure>
        )
      })}
    </div>
  )
}

export function LandingCardBackdrop({
  resolveAssetSrc,
  resolveAssetFallbacks,
}: {
  resolveAssetSrc?: (src: string) => string | undefined
  resolveAssetFallbacks?: (src: string) => string[]
}) {
  return (
    <div className="landing-card-backdrop" aria-hidden="true">
      <div className="landing-card-backdrop__veil" />
      {CARD_LANES.map((cards, lane) => (
        <div key={lane} className={`landing-card-backdrop__lane lane-${lane + 1}`}>
          <div className="landing-card-backdrop__track">
            <CardSequence cards={cards} resolveAssetSrc={resolveAssetSrc} resolveAssetFallbacks={resolveAssetFallbacks} />
            <CardSequence cards={cards} resolveAssetSrc={resolveAssetSrc} resolveAssetFallbacks={resolveAssetFallbacks} />
          </div>
        </div>
      ))}
    </div>
  )
}
