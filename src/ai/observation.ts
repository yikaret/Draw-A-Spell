// Planning handles, not card IDs. Constructing these from counts alone is
// important: replacing a hidden name with its real ID still reveals a card
// whenever IDs identify a printing or can be matched to a previously seen card.
const UNKNOWN = '@unknown-card/';

export function unknownCardSlots(
  player: string, zone: 'hand' | 'deck', pile: 'atlas' | 'spellbook', count: number,
): string[] {
  return Array.from({ length: count }, (_, i) => `${UNKNOWN}${player}/${zone}/${pile}/${i}`);
}

export const isUnknownCardSlot = (id: string): boolean => id.startsWith(UNKNOWN);
