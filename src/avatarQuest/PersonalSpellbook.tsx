import { useId, useState } from 'react';
import type { Card } from '../App';
import { QuestCardReview, type QuestCardFaceRenderer } from './QuestCardReview';
import { AVATAR_QUEST_SPELLBOOK_LEVEL, avatarQuestCanStoreSpellbookCard, type PersonalSpellbookTransfer } from './spellbook';
import styles from './Spellbook.module.css';

export type { PersonalSpellbookTransfer } from './spellbook';

type PersonalSpellbookProps = {
  deck: readonly Card[];
  handSpells: readonly Card[];
  legacyStorage?: readonly Card[];
  capacity: number;
  handCapacity: number;
  renderCardFace: QuestCardFaceRenderer;
  onTransfer: (transfer: PersonalSpellbookTransfer) => boolean;
};

export function PersonalSpellbook({ deck, handSpells, legacyStorage = [], capacity, handCapacity, renderCardFace, onTransfer }: PersonalSpellbookProps) {
  const id = useId();
  const [status, setStatus] = useState('');
  const handFull = handSpells.length >= handCapacity;
  const deckFull = deck.length >= capacity;

  function renderPile(cards: readonly Card[], action: PersonalSpellbookTransfer['action'], title: string, count: string, empty: string) {
    const label = action === 'deposit' ? 'To deck' : action === 'withdraw' ? 'To hand' : 'Recover';
    return (
      <section className={styles.pile} aria-labelledby={`${id}-${action}`}>
        <div className={styles.pileHeading}>
          <h3 id={`${id}-${action}`}>{title}</h3>
          {count && <span className={styles.muted}>{count}</span>}
        </div>
        {cards.length === 0 ? <p className={styles.muted}>{empty}</p> : (
          <ul className={styles.transferList}>
            {cards.map(card => {
              const kind = card.kind === 'Site' ? 'Atlas' : card.rarity ?? 'Ordinary';
              const details = 'cost' in card ? `${kind} · ${card.cost} mana` : kind;
              return (
                <li key={card.id} className={styles.transferRow}>
                  <QuestCardReview card={card} details={details} renderCardFace={renderCardFace}>
                    <button className={`btn ${styles.transferAction}`} type="button" aria-label={`${label} — ${card.name}`}
                      disabled={action === 'deposit' ? deckFull : card.kind !== 'Site' && handFull}
                      onClick={() => {
                        const moved = onTransfer({ action, cardId: card.id });
                        setStatus(moved
                          ? `${card.name} moved to your ${action === 'deposit' ? 'deck' : 'hand'}.`
                          : `Could not move ${card.name}.`);
                      }}>
                      {label}
                    </button>
                  </QuestCardReview>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    );
  }

  return (
    <div className={styles.spellbook}>
      {capacity > 0 ? (
        <div className={styles.piles}>
          {renderPile(deck, 'withdraw', 'Deck', `${deck.length} / ${capacity}`, 'Your deck is empty.')}
          {renderPile(handSpells.filter(avatarQuestCanStoreSpellbookCard), 'deposit', 'Spell hand', `${handSpells.length} / ${handCapacity}`, 'No spells in hand.')}
        </div>
      ) : <p className={styles.muted}>Your deck unlocks at level {AVATAR_QUEST_SPELLBOOK_LEVEL}.</p>}
      {legacyStorage.length > 0 && renderPile(legacyStorage, 'recover', 'Previous town storage', '', '')}
      <div className={styles.status} role="status">{status}</div>
    </div>
  );
}
