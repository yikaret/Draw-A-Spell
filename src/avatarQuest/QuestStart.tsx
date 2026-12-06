import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Card } from '../App';
import { QuestCardReview, type QuestCardFaceRenderer } from './QuestCardReview';
import styles from './QuestStart.module.css';

export type QuestSaveSummary = {
  level: number;
  day: number;
  essence: number;
  location: string;
};

type QuestStartProps = {
  cards: readonly Card[];
  renderCardFace: QuestCardFaceRenderer;
  recommendedIds?: readonly string[];
  save: QuestSaveSummary | null;
  notice?: string | null;
  campaignName?: string;
  startLocation?: string;
  controls?: ReactNode;
  onStart: (cardIds: string[]) => void | Promise<void>;
  onContinue: () => void | Promise<void>;
  onClose: () => void;
};

const HAND_SIZE = 4;
const ELEMENTS = ['Air', 'Earth', 'Fire', 'Water'] as const;
const DISPLAY_KIND: Record<string, string> = { Spell: 'Magic', Unit: 'Minion', ArtifactCard: 'Artifact', AuraCard: 'Aura' };

function describeCard(card: Card): string {
  const details = [DISPLAY_KIND[card.kind] ?? card.kind];
  if ('cost' in card) details.push(`${card.cost} mana`);
  if ('threshold' in card) {
    for (const element of ELEMENTS) {
      const count = card.threshold?.[element] ?? 0;
      if (count > 0) details.push(`${count} ${element}`);
    }
  }
  return details.join(' · ');
}

export function QuestStart({ cards, renderCardFace, recommendedIds, save, notice, campaignName, startLocation, controls, onStart, onContinue, onClose }: QuestStartProps) {
  const id = useId();
  const launchLock = useRef(false);
  const setupHeading = useRef<HTMLHeadingElement>(null);
  const focusSetupHeading = useRef(false);
  const [newQuest, setNewQuest] = useState(false);
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [latestChoice, setLatestChoice] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [launching, setLaunching] = useState<'start' | 'continue' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const catalog = useMemo(() => new Map(cards.map(card => [card.id, card])), [cards]);
  const selected = selection.flatMap(cardId => catalog.get(cardId) ?? []);
  const suggested = [...new Set(recommendedIds)].filter(cardId => catalog.has(cardId));
  const query = search.trim().toLowerCase();
  const results = useMemo(() => [...catalog.values()]
    .filter(card => `${card.name} ${DISPLAY_KIND[card.kind] ?? card.kind}`.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name)), [catalog, query]);
  const spellList = [...selected, ...results.filter(card => !selection.includes(card.id))];
  const showPicker = !save || newQuest;
  const ready = selected.length === HAND_SIZE;

  useEffect(() => {
    if (focusSetupHeading.current) {
      setupHeading.current?.focus();
      focusSetupHeading.current = false;
    }
  }, [showPicker]);

  function showNewQuest(show: boolean) {
    focusSetupHeading.current = true;
    setNewQuest(show);
    setConfirmReplace(false);
    setLatestChoice(null);
    setError(null);
  }

  function choose(cardId: string) {
    setError(null);
    setConfirmReplace(false);
    setLatestChoice(!ready && !selection.includes(cardId) ? cardId : null);
    setSelection(current => {
      const valid = current.filter(id => catalog.has(id));
      if (valid.includes(cardId)) return valid.filter(id => id !== cardId);
      return valid.length < HAND_SIZE ? [...valid, cardId] : valid;
    });
  }

  async function launch(action: 'start' | 'continue') {
    if (launchLock.current || (action === 'start' && !ready)) return;
    if (action === 'start' && save && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    launchLock.current = true;
    setLaunching(action);
    setError(null);
    try {
      if (action === 'continue') await onContinue();
      else await onStart(selected.map(card => card.id));
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : 'Could not open the quest. Try again.');
    } finally {
      launchLock.current = false;
      setLaunching(null);
    }
  }

  return (
    <section className={`lobby-section ${styles.quest}`} aria-labelledby={`${id}-title`}>
      <header className="lobby-section-header">
        <div>
          <h2 id={`${id}-title`}>Avatar’s Quest</h2>
          <p className="lobby-muted">Sorcerer · {campaignName ?? startLocation ?? 'Humble Village'}</p>
        </div>
        <button type="button" className="lobby-btn is-subtle" onClick={onClose} disabled={!!launching}>
          Back to local play
        </button>
      </header>
      {controls}

      {save && !showPicker && (
        <section className={styles.savedQuest} aria-labelledby={`${id}-save`}>
          <h3 id={`${id}-save`} ref={setupHeading} tabIndex={-1}>Saved quest</h3>
          <p className={styles.saveDetails}>
            <strong>{save.location}</strong>
            <span className="lobby-muted">Level {save.level} · Day {save.day} · {save.essence} Essence</span>
          </p>
          <div className={styles.actions}>
            <button type="button" className="lobby-btn is-primary" onClick={() => { void launch('continue'); }} disabled={!!launching}>
              {launching === 'continue' ? 'Opening quest…' : 'Continue'}
            </button>
            <button type="button" className="lobby-btn" onClick={() => showNewQuest(true)} disabled={!!launching}>
              New Quest
            </button>
          </div>
        </section>
      )}

      {showPicker && (
        <div className={styles.picker}>
          <section className={styles.hand} aria-labelledby={`${id}-hand`}>
            <div className={styles.handHeading}>
              <h3 id={`${id}-hand`} ref={setupHeading} tabIndex={-1}>Starting hand</h3>
              <span className="lobby-muted" aria-live="polite">{selected.length} of {HAND_SIZE} chosen</span>
            </div>
            <p className="lobby-muted">{suggested.length === HAND_SIZE ? 'Pick four Ordinary spells or use the suggested hand.' : 'Pick four Ordinary spells.'}</p>
            {selected.length > 0 && (
              <ul className={styles.chosen} aria-label="Chosen spells"
                onPointerEnter={() => setLatestChoice(null)} onFocusCapture={() => setLatestChoice(null)}>
                {selected.map(card => (
                  <li key={card.id} className={styles.chosenCard}>
                    <QuestCardReview card={card} artOnly showBriefly={latestChoice === card.id} renderCardFace={renderCardFace} />
                    <button type="button" className={styles.removeCard} aria-label={`Remove ${card.name}`}
                      onClick={() => choose(card.id)} disabled={!!launching}>×</button>
                  </li>
                ))}
              </ul>
            )}
            {suggested.length === HAND_SIZE && (
              <button type="button" className={`lobby-btn ${styles.suggested}`} disabled={!!launching} onClick={() => {
                setSelection(suggested);
                setLatestChoice(null);
                setConfirmReplace(false);
                setError(null);
              }}>Use suggested hand</button>
            )}
            {confirmReplace && <p className={styles.warning} role="status">Starting over replaces this campaign’s saved progress on this device.</p>}
            <div className={styles.actions}>
              <button type="button" className="lobby-btn is-primary" disabled={!ready || !!launching} onClick={() => { void launch('start'); }}>
                {launching === 'start' ? 'Preparing quest…' : confirmReplace ? 'Replace Save and Start' : 'Start Quest'}
              </button>
              {save && (
                <button type="button" className="lobby-btn is-subtle" onClick={() => showNewQuest(false)} disabled={!!launching}>Back to saved quest</button>
              )}
            </div>
          </section>

          <section className={styles.catalog} aria-labelledby={`${id}-spells`}>
            <h3 id={`${id}-spells`}>Choose your starting spells</h3>
            {ready && <p className="lobby-muted">Your hand is full. Remove a spell to choose another.</p>}
            <label className={`lobby-field ${styles.searchLabel}`}>
              Search spells by name or type
              <input type="search" value={search} disabled={!!launching} onChange={event => setSearch(event.target.value)} />
            </label>
            <ul className={styles.results} aria-labelledby={`${id}-spells`}>
              {spellList.map(card => {
                const picked = selected.includes(card);
                return (
                  <li key={card.id}>
                    <button type="button" className={`lobby-btn ${styles.card}`} aria-pressed={picked}
                      disabled={!!launching || (!picked && ready)} onClick={() => choose(card.id)}>
                      <span className={styles.cardHeading}>
                        <strong>{card.name}</strong>
                        {picked && <span className={styles.selectedLabel} aria-hidden="true">Selected</span>}
                      </span>
                      <span>{describeCard(card)}</span>
                      {card.text && <span className={styles.cardText}>{card.text}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {results.length === 0 && <p className="lobby-muted" role="status">No spells match your search.</p>}
          </section>
        </div>
      )}
      {(error || notice) && <p className={styles.warning} role="alert">{error ?? notice}</p>}
    </section>
  );
}
