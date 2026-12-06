import React from 'react';
import type { Card } from '../App';

type AlphaBeast = Extract<Card, { kind: 'Unit' }>;

export function AlphaCollectionButton({ alphaCard, disabled, onAdd }: {
  alphaCard?: AlphaBeast | null;
  disabled?: boolean;
  onAdd: (card: AlphaBeast) => void;
}) {
  if (!alphaCard) return null;
  return <button type="button" className="lobby-btn is-subtle deck-workshop__collection-add"
    aria-label={`Add one Alpha ${alphaCard.name} to Collection`}
    title="Add the original Alpha printing to your Collection for Ancient Thaw."
    disabled={disabled} onClick={() => onAdd(alphaCard)}>
    + Alpha Collection
  </button>;
}
