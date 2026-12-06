import { useId, useMemo, useState } from 'react';
import type { Card } from '../App';
import { QuestCardReview, type QuestCardFaceRenderer } from './QuestCardReview';
import { avatarQuestWizardRewardRarity, type GrandmasterRewardChoice } from './spellbook';
import styles from './Spellbook.module.css';

export type { GrandmasterRewardChoice } from './spellbook';

type GrandmasterRewardProps = {
  cards: readonly Card[];
  deckSpace: number;
  handSpace: number;
  renderCardFace: QuestCardFaceRenderer;
  onClaim: (choice: GrandmasterRewardChoice) => boolean;
};

const GROUPS = [
  { key: 'exceptionalDeck', rarity: 'exceptional', label: 'Exceptional', zone: 'Deck', limit: 1 },
  { key: 'ordinaryDeck', rarity: 'ordinary', label: 'Ordinary', zone: 'Deck', limit: 2 },
  { key: 'ordinaryHand', rarity: 'ordinary', label: 'Ordinary', zone: 'Hand', limit: 2 },
] as const;

const DISPLAY_KIND: Record<Card['kind'], string> = {
  Spell: 'Magic', Unit: 'Minion', ArtifactCard: 'Artifact', AuraCard: 'Aura', Site: 'Atlas', Avatar: 'Avatar',
};

const ELEMENTS = ['Air', 'Earth', 'Fire', 'Water'] as const;
type Group = typeof GROUPS[number];

function spellDetails(card: Card): string {
  const details = [DISPLAY_KIND[card.kind]];
  const element = 'element' in card ? card.element : undefined;
  if (element) details.push(element);
  if ('cost' in card) details.push(`${card.cost} mana`);
  if (card.kind === 'Unit' && card.power != null) details.push(`${card.power} power`);
  if ('threshold' in card) {
    for (const element of ELEMENTS) {
      const amount = card.threshold[element] ?? 0;
      if (amount > 0) details.push(`${amount} ${element}`);
    }
  }
  return details.join(' · ');
}

export function GrandmasterReward({ cards, deckSpace, handSpace, renderCardFace, onClaim }: GrandmasterRewardProps) {
  const id = useId();
  const [activeGroup, setActiveGroup] = useState<Group>(GROUPS[0]);
  const [search, setSearch] = useState('');
  const [element, setElement] = useState('');
  const [selection, setSelection] = useState<Record<Group['key'], string[]>>({ exceptionalDeck: [], ordinaryDeck: [], ordinaryHand: [] });
  const [claimFailed, setClaimFailed] = useState(false);
  const [claimed, setClaimed] = useState(false);

  const catalog = useMemo(() => new Map([...cards]
    .filter(card => avatarQuestWizardRewardRarity(card))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(card => [card.id, card])), [cards]);
  const query = search.trim().toLowerCase();
  const results = useMemo(() => [...catalog.values()].filter(card => (
    avatarQuestWizardRewardRarity(card) === activeGroup.rarity
    && (!element || ('element' in card && card.element === element))
    && `${card.name} ${spellDetails(card)} ${card.text ?? ''}`.toLowerCase().includes(query)
  )), [catalog, activeGroup.rarity, element, query]);

  const chosen = {
    exceptionalDeck: selection.exceptionalDeck.filter(cardId => catalog.has(cardId)),
    ordinaryDeck: selection.ordinaryDeck.filter(cardId => catalog.has(cardId)),
    ordinaryHand: selection.ordinaryHand.filter(cardId => catalog.has(cardId)),
  };
  const activeChoices = chosen[activeGroup.key];
  const activeCards = activeChoices.flatMap(cardId => catalog.get(cardId) ?? []);
  const ready = GROUPS.every(group => chosen[group.key].length === group.limit);
  const deckShortage = Math.max(0, 3 - deckSpace);
  const handShortage = Math.max(0, 2 - handSpace);

  function choose(cardId: string) {
    setClaimFailed(false);
    setSelection(current => {
      const choices = current[activeGroup.key].filter(id => catalog.has(id));
      if (choices.includes(cardId)) return { ...current, [activeGroup.key]: choices.filter(id => id !== cardId) };
      if (choices.length >= activeGroup.limit) return current;
      return { ...current, [activeGroup.key]: [...choices, cardId] };
    });
  }

  function claim() {
    if (claimed || !ready || deckShortage || handShortage) return;
    const success = onClaim({
      exceptionalDeckId: chosen.exceptionalDeck[0],
      ordinaryDeckIds: chosen.ordinaryDeck,
      ordinaryHandIds: chosen.ordinaryHand,
    });
    setClaimFailed(!success);
    setClaimed(success);
  }

  return (
    <div className={styles.spellbook}>
      <div className={styles.rewardGroups} role="group" aria-label="Choose spells for your deck and hand">
        {GROUPS.map(group => (
          <button key={group.key} type="button" className={`btn ${styles.rewardGroup}`}
            aria-pressed={activeGroup.key === group.key}
            onClick={() => {
              if (group.rarity !== activeGroup.rarity) setSearch('');
              setActiveGroup(group);
            }}>
            <strong>{group.label}</strong>
            <span>{group.zone} · {chosen[group.key].length} / {group.limit}</span>
          </button>
        ))}
      </div>

      {activeCards.length > 0 && (
        <ul className={styles.chosenSpells} aria-label={`Chosen ${activeGroup.label} spells for ${activeGroup.zone.toLowerCase()}`}>
          {activeCards.map(card => (
            <li key={card.id}>
              <QuestCardReview card={card} details={spellDetails(card)} renderCardFace={renderCardFace}>
                <button type="button" className={`btn ${styles.removeSpell}`} onClick={() => choose(card.id)}
                  aria-label={`Remove ${card.name}`} title={`Remove ${card.name}`} disabled={claimed}>
                  <span aria-hidden="true">×</span>
                </button>
              </QuestCardReview>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.filters}>
        <label htmlFor={`${id}-search`}>
          Search {activeGroup.label} spells
          <input id={`${id}-search`} type="search" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <label htmlFor={`${id}-element`}>
          Element
          <select id={`${id}-element`} value={element} onChange={event => setElement(event.target.value)}>
            <option value="">All elements</option>
            {ELEMENTS.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </div>

      {results.length === 0 ? <p className={styles.muted} role="status">No spells match those filters.</p> : (
        <ul key={activeGroup.key} className={styles.rewardResults} aria-label={`${activeGroup.label} spells for ${activeGroup.zone.toLowerCase()}`}>
          {results.map(card => {
            const selected = activeChoices.includes(card.id);
            return (
              <li key={card.id}>
                <button type="button" className={`btn ${styles.rewardCard}`} aria-pressed={selected}
                  disabled={claimed || (!selected && activeChoices.length >= activeGroup.limit)} onClick={() => choose(card.id)}>
                  <strong>{card.name}</strong>
                  <span className={styles.muted}>{spellDetails(card)}</span>
                  {card.text && <span className={styles.cardText}>{card.text}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {deckShortage > 0 && <p className={styles.warning}>Free {deckShortage} more {deckShortage === 1 ? 'slot' : 'slots'} in your deck to claim these spells.</p>}
      {handShortage > 0 && <p className={styles.warning}>Free {handShortage} more {handShortage === 1 ? 'slot' : 'slots'} in your spell hand to claim these spells.</p>}
      {claimFailed && <p className={styles.warning} role="alert">Could not claim your spells. Check your selections and available slots, then try again.</p>}
      <div className={styles.rewardActions}>
        <button type="button" className="btn" disabled={claimed || !ready || deckShortage > 0 || handShortage > 0} onClick={claim}>
          {claimed ? 'Spells claimed' : 'Claim spells'}
        </button>
      </div>
    </div>
  );
}
