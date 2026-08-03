import React from 'react'
import { LANDING_MONTAGE_CARDS, type LandingMontageCard } from './landingCardMontage'

const CARD_LANES = [0, 1, 2].map((lane) =>
  LANDING_MONTAGE_CARDS.filter((_, index) => index % 3 === lane),
)

function CardSequence({
  cards,
  resolveAssetSrc,
}: {
  cards: readonly LandingMontageCard[]
  resolveAssetSrc?: (src: string) => string | undefined
}) {
  return (
    <div className="landing-card-backdrop__set">
      {cards.map((card, index) => (
        <figure
          key={`${card.src}-${index}`}
          className={`landing-card-backdrop__card is-${card.accent}`}
        >
          <img
            src={resolveAssetSrc?.(card.src) ?? card.src}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        </figure>
      ))}
    </div>
  )
}

export function LandingCardBackdrop({
  resolveAssetSrc,
}: {
  resolveAssetSrc?: (src: string) => string | undefined
}) {
  return (
    <div className="landing-card-backdrop" aria-hidden="true">
      <div className="landing-card-backdrop__veil" />
      {CARD_LANES.map((cards, lane) => (
        <div key={lane} className={`landing-card-backdrop__lane lane-${lane + 1}`}>
          <div className="landing-card-backdrop__track">
            <CardSequence cards={cards} resolveAssetSrc={resolveAssetSrc} />
            <CardSequence cards={cards} resolveAssetSrc={resolveAssetSrc} />
          </div>
        </div>
      ))}
    </div>
  )
}
