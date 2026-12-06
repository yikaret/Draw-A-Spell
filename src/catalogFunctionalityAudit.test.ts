import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPlayablePoolRows, mapRowToCard, normalizePoolRows, maybeOfferDodgeRoll, type Card } from './App';
import { getSpellAbility } from './abilities/spells';

const raw = JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8'));
const rows = buildPlayablePoolRows(normalizePoolRows(raw));
const cards = rows.map(mapRowToCard).filter((card): card is Card => !!card);

describe('whole catalog functionality audit', () => {
  it('maps every published catalog row to an engine card', () => {
    expect(cards).toHaveLength(rows.length);
    expect(cards.every(card => !!card.name && !!card.id)).toBe(true);
  });
  it('lists Magic cards without a runtime resolver or a dedicated reaction window', () => {
    // Dodge Roll and Valor enter combat's attacked-ally and completed-Defend
    // windows respectively, not the generic Main-phase spell registry.
    expect(maybeOfferDodgeRoll).toBeTypeOf('function');
    const unregistered = cards.filter(card => card.kind === 'Spell' && !getSpellAbility(card.spellCode!)).map(card => card.name);
    expect(unregistered.sort()).toEqual(['Dodge Roll', 'Valor']);
  });
});
