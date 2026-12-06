import type { Card } from '../App';

export type AvatarQuestTownCardZone = 'atlas' | 'spells';

export type AvatarQuestTownCardTransfer = {
  action: 'deposit' | 'withdraw';
  zone: AvatarQuestTownCardZone;
  cardId: string;
};

export type AvatarQuestTownCardPiles = {
  handAtlas: Card[];
  handSpells: Card[];
  storage: Card[];
};

export function isAvatarQuestTownSite(siteName: string): boolean {
  return /\b(city|hamlet|town|village)\b/i.test(siteName);
}

export function avatarQuestTownCardZone(card: Card): AvatarQuestTownCardZone | null {
  switch (card.kind) {
    case 'Site':
      return 'atlas';
    case 'Spell':
    case 'Unit':
    case 'ArtifactCard':
    case 'AuraCard':
      return 'spells';
    default:
      return null;
  }
}

export function transferAvatarQuestTownCard(
  piles: AvatarQuestTownCardPiles,
  transfer: AvatarQuestTownCardTransfer,
  spellHandLimit: number,
): boolean {
  const hand = transfer.zone === 'atlas' ? piles.handAtlas : piles.handSpells;
  const depositing = transfer.action === 'deposit';
  const source = depositing ? hand : piles.storage;
  const destination = depositing ? piles.storage : hand;
  if (!depositing && transfer.zone === 'spells' && hand.length >= spellHandLimit) return false;

  const index = source.findIndex(card => card.id === transfer.cardId);
  const card = source[index];
  if (!card || avatarQuestTownCardZone(card) !== transfer.zone || destination.some(stored => stored.id === card.id)) {
    return false;
  }
  source.splice(index, 1);
  destination.push(card);
  return true;
}
