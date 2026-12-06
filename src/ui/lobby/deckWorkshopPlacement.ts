import type { DeckBuildZone } from './DeckBuildTrays';

export const DECK_WORKSHOP_ZONES = {
  avatar: 'Avatar', atlas: 'Atlas', spellbook: 'Spellbook', collection: 'Collection',
} as const satisfies Record<DeckBuildZone, string>;

/** Catalog shortcuts and explicit drops use the same destination rules. */
export function defaultDeckBuildZone(kind: string): Exclude<DeckBuildZone, 'collection'> {
  if (kind === 'Avatar') return 'avatar';
  if (kind === 'Site') return 'atlas';
  return 'spellbook';
}

export function deckBuildZoneAccepts(kind: string, zone: DeckBuildZone): boolean {
  return zone === 'collection' || defaultDeckBuildZone(kind) === zone;
}

/** Use screen coordinates rather than pointer-capture retargeted DOM events. */
export function findDeckDropZone(
  surface: Pick<Document, 'elementFromPoint'>,
  workbench: Pick<HTMLElement, 'contains'>,
  x: number,
  y: number,
): DeckBuildZone | null {
  const target = surface.elementFromPoint(x, y)?.closest<HTMLElement>('[data-deck-drop-zone]');
  const zone = target?.dataset.deckDropZone;
  return target && workbench.contains(target) && zone && Object.prototype.hasOwnProperty.call(DECK_WORKSHOP_ZONES, zone)
    ? zone as DeckBuildZone
    : null;
}
