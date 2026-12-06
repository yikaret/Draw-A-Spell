import { formatDragonlordSetAsideLine, isDragonlordName, splitDragonlordDecklist } from '../../rules/dragonlordSetup';

type NamedCard = { name: string };
type Decklist = {
  avatar?: NamedCard | null;
  atlas?: readonly NamedCard[];
  spellbook?: readonly NamedCard[];
  collection?: readonly NamedCard[];
  dragonlordSetAsideName?: string;
};
export type DecklistZone = 'avatar' | 'atlas' | 'spellbook' | 'collection';
type DecklistRow = { name: string; count: number; zone?: DecklistZone };

const zoneLabels: Record<string, DecklistZone> = {
  avatar: 'avatar', atlas: 'atlas', sites: 'atlas', spellbook: 'spellbook',
  collection: 'collection', sideboard: 'collection',
};

export const decklistNameKey = (name: string): string =>
  name.trim().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').toLowerCase();

// A heading applies until the next heading. A prefix on a single row does not
// affect later rows, which also keeps older DrawASpell exports importable.
export function parseDecklistText(text: string, destination: 'auto' | 'collection' = 'auto', isCardName?: (name: string) => boolean) {
  const { lines, setAsideName, invalidSetAside } = splitDragonlordDecklist(text);
  const rows: DecklistRow[] = [];
  const invalidRows: string[] = [];
  let section: DecklistZone | undefined;
  for (const line of lines) {
    const heading = line.match(/^(?:#{1,6}\s*)?\[?\s*(avatar|atlas|sites|spellbook|collection|sideboard)\b\s*(?:\(\d+\))?\s*\]?\s*:?\s*$/i);
    if (heading) {
      section = zoneLabels[heading[1].toLowerCase()];
      continue;
    }
    const prefix = line.match(/^(avatar|atlas|sites|spellbook|collection|sideboard)\s*:\s*/i);
    const cardLine = line.slice(prefix?.[0].length ?? 0).replace(/^[-*•]\s+/, '').trim();
    const bareName = isCardName?.(cardLine);
    const leading = bareName ? null : cardLine.match(/^(\d+)(?:[x×]\s*|\s+[x×]\s+)(.+)$/i) ?? cardLine.match(/^(\d+)\s+(.+)$/);
    const trailing = !bareName && !leading ? cardLine.match(/^(.+?)\s+[x×]\s*(\d+)$/i) : null;
    const count = Number(leading?.[1] ?? trailing?.[2] ?? 1);
    const name = (leading?.[2] ?? trailing?.[1] ?? cardLine).trim();
    if (!name || !Number.isSafeInteger(count) || count < 1 || count > 1000) {
      invalidRows.push(line);
      continue;
    }
    const zone = destination === 'collection' ? 'collection' : prefix ? zoneLabels[prefix[1].toLowerCase()] : section;
    rows.push({ name, count, zone });
  }
  return { rows, invalidRows, setAsideName, invalidSetAside };
}

function countCards(cards: readonly NamedCard[] = []) {
  const counts = new Map<string, { name: string; count: number }>();
  for (const card of cards) {
    const name = card.name?.trim().replace(/\s+/g, ' ');
    if (!name) continue;
    const key = decklistNameKey(name);
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { name, count: 1 });
  }
  return Array.from(counts.values());
}

export const formatCollectionAsImportList = (collection: readonly NamedCard[] = []): string =>
  countCards(collection).map(({ name, count }) => `Collection: ${count} ${name}`).join('\n');

// Keep the ordinary card rows compatible with older imports while always
// marking Collection explicitly, even when a card is also in a main pile.
export function formatDeckAsImportList(deck: Decklist): string {
  const main = countCards([...(deck.atlas ?? []), ...(deck.spellbook ?? []), ...(deck.avatar ? [deck.avatar] : [])]);
  const collection = formatCollectionAsImportList(deck.collection);
  const reference = isDragonlordName(deck.avatar?.name) ? formatDragonlordSetAsideLine(deck.dragonlordSetAsideName) : undefined;
  return [...main.map(({ name, count }) => `${name} x${count}`), collection, reference].filter(Boolean).join('\n');
}
