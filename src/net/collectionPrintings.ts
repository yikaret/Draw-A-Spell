import type { Card } from '../App';

/** Only names and known printing identifiers cross the lobby boundary. */
export function collectionPrintingSlugs(cards: readonly Card[]): Array<string | null> | undefined {
  const slugs = cards.map(card => card.kind === 'Unit' && card.setName?.toLowerCase() === 'alpha' && /^alp-[a-z0-9_]+-b-s$/i.test(card.imageSlug ?? '') ? card.imageSlug! : null);
  return slugs.some(Boolean) ? slugs : undefined;
}

export function applyCollectionPrintings(
  cards: readonly Card[], slugs: readonly (string | null)[] | undefined,
  alphaLibrary: ReadonlyMap<string, Extract<Card, { kind: 'Unit' }>>,
): Card[] {
  if (slugs && (!Array.isArray(slugs) || slugs.length !== cards.length)) throw new Error('Collection printing choices do not match the Collection.');
  return cards.map((card, index) => {
    const slug = slugs?.[index];
    if (slug == null) return card;
    const verified = alphaLibrary.get(card.name.toLowerCase());
    if (!verified || slug !== verified.imageSlug) throw new Error(`The selected Alpha printing of ${card.name} is unavailable.`);
    // Never trust a peer's cost, power, rules or image URL. Rebuild from the
    // host's genuine printing library, preserving a fresh per-copy identity.
    return { ...structuredClone(verified), id: card.id };
  });
}

export function instantiateOnlineCardNames(
  names: readonly string[], lookup: (name: string) => Card | null, nextId: () => string,
): Card[] {
  if (!Array.isArray(names) || names.some(name => typeof name !== 'string')) throw new Error('Invalid online deck card list.');
  const missing: string[] = [];
  const cards = names.flatMap(name => {
    const template = lookup(name);
    if (!template) { missing.push(name); return []; }
    return [{ ...structuredClone(template), id: nextId() }];
  });
  if (missing.length) throw new Error(`Missing cards: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`);
  return cards;
}
