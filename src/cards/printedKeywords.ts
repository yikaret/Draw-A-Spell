/** Parse printed keyword clauses, never keywords merely mentioned by an effect. */
export function printedKeywordFlags(text?: string | null) {
  const flags: Partial<Record<'airborne' | 'burrowing' | 'submerge' | 'voidwalk' | 'charge' | 'lethal' | 'stealth' | 'strikeFirst' | 'hasLance' | 'immobile' | 'ward' | 'waterbound', boolean>> &
    { ranged?: number; movementPlus?: number; spellcaster?: boolean } = {};
  const names: Record<string, keyof typeof flags> = {
    airborne: 'airborne', burrowing: 'burrowing', submerge: 'submerge', voidwalk: 'voidwalk',
    charge: 'charge', lethal: 'lethal', stealth: 'stealth', immobile: 'immobile',
    ward: 'ward', waterbound: 'waterbound', lance: 'hasLance', 'strikes first': 'strikeFirst',
  };
  for (const raw of String(text ?? '').replace(/^UPDATED:\s*/i, '').split(/\r?\n/)) {
    let remaining = raw.trim();
    while (remaining) {
      const match = remaining.match(/^(airborne|burrowing|submerge|voidwalk|charge|lethal|stealth|immobile|ward|waterbound|lance|strikes first|(?:(?:air|earth|fire|water)(?:\s+(?:and|or)\s+(?:air|earth|fire|water))*\s+|non-ordinary\s+)?spellcaster|ranged(?:\s*\d+)?|movement\s*\+\s*\d+)(?=\s*(?:[,.;]|$))/i);
      if (!match) break;
      const keyword = match[1].toLowerCase().replace(/\s+/g, ' ');
      if (keyword.includes('spellcaster')) flags.spellcaster = true;
      else if (keyword.startsWith('ranged')) flags.ranged = Math.max(1, Number(keyword.match(/\d+/)?.[0] ?? 1));
      else if (keyword.startsWith('movement')) flags.movementPlus = Number(keyword.match(/\d+/)![0]);
      else if (names[keyword]) (flags as Record<string, unknown>)[names[keyword]] = true;
      remaining = remaining.slice(match[0].length).replace(/^\s*[,.;]\s*/, '').trim();
    }
  }
  return flags;
}
