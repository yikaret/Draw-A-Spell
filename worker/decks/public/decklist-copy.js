// Keep routing information on the clipboard so a pasted Collection does not
// become a Spellbook list or replace the deck's Avatar.
export function collectionForDrawASpell(text) {
  let inCollection = false;
  const rows = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.match(/^(?:#{1,6}\s*)?\[?\s*(avatar|atlas|sites|spellbook|collection|sideboard)\b\s*(?:\(\d+\))?\s*\]?\s*:?\s*$/i);
    if (heading) {
      inCollection = /^(collection|sideboard)$/i.test(heading[1]);
      continue;
    }
    const prefix = line.match(/^(avatar|atlas|sites|spellbook|collection|sideboard)\s*:\s*(.+)$/i);
    if (prefix) {
      if (/^(collection|sideboard)$/i.test(prefix[1])) rows.push('Collection: ' + prefix[2]);
    } else if (inCollection && !/^dragonlord set-aside:/i.test(line)) {
      rows.push('Collection: ' + line);
    }
  }
  return rows.join('\n');
}
