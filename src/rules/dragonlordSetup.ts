const SET_ASIDE_PREFIX = 'Dragonlord set-aside:';

export function isDragonlordName(name: unknown): boolean {
  return typeof name === 'string' && name.trim().toLowerCase() === 'dragonlord';
}

/** A reference is a name, never a serialized card or a reference into a deck. */
export function readDragonlordSetAsideName(value: unknown): string | undefined {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return;
  const name = value.trim().replace(/\s+/g, ' ');
  return name && name.length <= 120 ? name : undefined;
}

export function formatDragonlordSetAsideLine(value: unknown): string | undefined {
  const name = readDragonlordSetAsideName(value);
  return name ? `${SET_ASIDE_PREFIX} ${name}` : undefined;
}

export function splitDragonlordDecklist(text: string): { lines: string[]; setAsideName?: string; invalidSetAside: boolean } {
  const cards: string[] = [];
  const setAsideLines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.toLowerCase().startsWith(SET_ASIDE_PREFIX.toLowerCase())) {
      setAsideLines.push(line.slice(SET_ASIDE_PREFIX.length).trim());
    } else {
      cards.push(line);
    }
  }
  const setAsideName = setAsideLines.length === 1 ? readDragonlordSetAsideName(setAsideLines[0]) : undefined;
  return { lines: cards, setAsideName, invalidSetAside: setAsideLines.length > 0 && !setAsideName };
}
