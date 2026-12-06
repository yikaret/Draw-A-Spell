/**
 * Plain-language inspector summaries of the official public Codex.
 * Rules reference: public/sorcery_codex.csv, updated October 12, 2026.
 * https://sorcerytcg.com/codex
 * These explanations describe the rules; they do not determine game behavior.
 */
export const KEYWORD_GLOSSARY: Readonly<Record<string, string>> = {
  stealth: 'On entering the realm, gains a Stealth mark unless Silenced or disabled. Opponents cannot target a marked minion or its carried artifacts; projectiles cannot hit it, it cannot be intercepted, and its attacks cannot be defended. The mark is lost after interacting with the realm or becoming disabled. Silence does not remove an existing mark.',
  ward: 'On entering the realm, gains one Ward mark unless Silenced or disabled. Ward breaks instead of damage, destruction, or an opponent’s spell or special ability affecting it by targeting it. Basic attacks can still target it. A unit or site can have only one Ward; Evil minions cannot be Warded. Silence does not remove an existing mark.',
  charge: 'Ignores summoning sickness: this minion can tap or be tapped to pay ability costs on the turn it is summoned, including Move and Attack.',
  lethal: 'Any positive damage this unit deals to a minion kills that minion. It does not automatically kill Avatars, and zero or fully prevented damage does not kill. Magic cast by a Lethal spellcaster does not inherit Lethal.',
  airborne: 'While on the surface, may step diagonally, can be targeted by attacks only from Airborne units, and can be intercepted only by Airborne or Ranged units. Its attacks can still be defended normally, including by units without Airborne. It does not occupy a separate air region.',
  submerge: 'Can be summoned underwater and survive there. One step can move between the surface and underwater of the same water site, or between adjacent underwater locations. With Burrowing too, it can step directly between adjacent underground and underwater locations.',
  burrowing: 'Can be summoned underground and survive there. One step can move between the surface and underground of the same land site, or between adjacent underground locations. With Submerge too, it can step directly between adjacent underground and underwater locations.',
  voidwalk: 'Can be summoned into the void and survive there. One step can move between a site’s surface or subsurface and an adjacent void, or between adjacent void locations. A minion without Voidwalk in the void is immediately banished; Avatars cannot enter the void.',
  silenced: 'Loses printed abilities and cannot cast spells. Keeps its characteristics, basic abilities, and abilities gained from other sources. Existing Stealth and Ward marks remain.',
  lance: 'On entering the realm, gains a carried Lance artifact token unless Silenced or disabled. The bearer’s next strike against units deals +1 damage and strikes first, then the Lance breaks. Multiple Lances each add +1 and all break together. They give no bonus and do not break when striking a site.',
  immobile: 'Cannot take steps, but can still attack or defend at its current location. Forced movement affects it normally.',
}

function rangedDescription(range: number | 'X'): string {
  const distance = range === 1 ? '1 step' : `${range} steps`
  return `Tap → Shoot a normal projectile that travels up to ${distance}, then strike the hit unit. It cannot hit or damage sites. Multiple copies of Ranged do not add range; explicit +X Range bonuses do.`
}

/** Accept both printed labels ("Ranged 3") and engine labels ("ranged-3"). */
export function glossaryForKeyword(keyword: string): string | null {
  const normalized = keyword.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
  const ranged = /^ranged(?:[\s:]+(\d+|x))?$/.exec(normalized)
  if (ranged) {
    if (ranged[1] === 'x') return rangedDescription('X')
    const range = ranged[1] ? Number(ranged[1]) : 1
    return Number.isSafeInteger(range) && range > 0 ? rangedDescription(range) : null
  }
  const key = normalized === 'silence' ? 'silenced' : normalized
  return Object.prototype.hasOwnProperty.call(KEYWORD_GLOSSARY, key) ? KEYWORD_GLOSSARY[key] : null
}
