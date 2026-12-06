import { useId, useRef, useState } from 'react';
import { QUEST_AVATAR_RANKING, QUEST_ENCOUNTERS, QUEST_STARTER, type QuestEncounter } from './catalog';
import { currentQuestEncounter, QUEST_LOOT_CHANCES, type QuestProgress } from './progress';
import styles from './QuestLadder.module.css';

type QuestLadderProps = {
  progress: QuestProgress;
  onChallenge: (encounter: QuestEncounter) => void | Promise<void>;
  onEquip: (cardName: string | null) => void;
  avatarArt?: (avatarName: string) => string | undefined;
  cardArt?: (cardName: string) => string | undefined;
  onSelectAvatar?: (avatarName: string) => void;
  identityOptions?: readonly string[];
  merchantStock?: readonly string[];
  onTrade?: (offerName: string, receiveName: string) => void;
  playerLabel?: string;
  loading?: boolean;
  error?: string | null;
  onClose?: () => void;
};

function Portrait({ name, src }: { name: string; src?: string }) {
  const initials = name.split(/\s+/).map(word => word[0]).slice(0, 2).join('').toUpperCase();
  return (
    <span className={styles.portrait} aria-hidden="true">
      <span>{initials}</span>
      {src && <img
        key={src}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={event => { event.currentTarget.hidden = true; }}
      />}
    </span>
  );
}

// MANUAL GUIDE: Present the quest save, not the game engine. The parent
// supplies art and runs challenges; this panel exposes progress and rewards.
export function QuestLadder({
  progress, onChallenge, onEquip, avatarArt, cardArt, onSelectAvatar, identityOptions,
  merchantStock, onTrade, playerLabel, loading = false, error, onClose,
}: QuestLadderProps) {
  const uid = useId();
  const launchLock = useRef(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [offer, setOffer] = useState('');
  const [receive, setReceive] = useState('');
  const completed = new Set(progress.completed);
  const next = currentQuestEncounter(progress, QUEST_ENCOUNTERS);
  const total = QUEST_ENCOUNTERS.length;
  const won = QUEST_ENCOUNTERS.filter(encounter => completed.has(encounter.id)).length;
  const cleared = total > 0 && won === total;
  const earned = Object.entries(progress.collection).filter(([, count]) => count > 0).sort(([a], [b]) => a.localeCompare(b));
  const lastVictory = QUEST_ENCOUNTERS.find(encounter => encounter.id === progress.lastVictory?.encounterId);
  const paths = identityOptions ?? QUEST_ENCOUNTERS.map(encounter => encounter.avatar);
  const blocked = loading || launching;
  const validOffer = earned.some(([name]) => name === offer) ? offer : '';
  const tradeStock = (merchantStock ?? []).filter(name => name !== validOffer);
  const validReceive = tradeStock.includes(receive) ? receive : '';

  async function challenge(encounter: QuestEncounter) {
    if (blocked || launchLock.current) return;
    launchLock.current = true;
    setLaunching(true);
    setLaunchError(null);
    try {
      await onChallenge(encounter);
    } catch (cause) {
      setLaunchError(cause instanceof Error && cause.message ? cause.message : 'Could not start this challenge. Try again.');
    } finally {
      launchLock.current = false;
      setLaunching(false);
    }
  }

  return (
    <section className={styles.quest} aria-labelledby={uid + '-title'}>
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <p className={styles.kicker}>Avatar Quest · Prologue</p>
          <h2 id={uid + '-title'}>The Unwritten Avatar</h2>
          <p>Every Avatar was once something else. Begin as the Sorcerer, challenge the keepers of the Realm, and discover which calling is yours.</p>
        </div>
        {onClose && <button className="lobby-btn is-subtle" type="button" onClick={onClose} disabled={launching}>Back to local play</button>}
      </header>

      {cleared && progress.identityUnlocked && (
        <section className={styles.epilogue} aria-labelledby={uid + '-epilogue'}>
          <p className={styles.kicker}>Prologue complete</p>
          <h3 id={uid + '-epilogue'}>What will you become?</h3>
          {progress.identity
            ? <p role="status">You chose the path of <strong>{progress.identity}</strong>. Your calling has been recorded.</p>
            : <p>The trials are over, but your story is not. Choose a calling to carry beyond the prologue.</p>}
          {onSelectAvatar && !progress.identity && paths.length > 0 && (
            <div className={styles.paths} role="group" aria-label="Choose your Avatar calling">
              {[...new Set(paths)].map(name => (
                <button key={name} className="lobby-btn" type="button" onClick={() => onSelectAvatar(name)}>
                  Follow {name}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <div className={styles.layout}>
        <section className={styles.panel} aria-labelledby={uid + '-ladder'}>
          <header className={styles.heading}>
            <h3 id={uid + '-ladder'}>Challenge ladder</h3>
            <span className={styles.pill} id={uid + '-progress'}>{won} of {total} won</span>
          </header>
          <progress className={styles.progress} value={won} max={Math.max(1, total)} aria-labelledby={uid + '-progress'} />
          <ol className={styles.trials} role="list">
            {QUEST_ENCOUNTERS.map((encounter, index) => {
              const beaten = completed.has(encounter.id);
              const active = !beaten && encounter.id === next?.id;
              const state = beaten ? 'cleared' : active ? 'current' : 'locked';
              return (
                <li key={encounter.id} data-state={state} data-boss={!!encounter.boss} aria-current={active ? 'step' : undefined}>
                  <span className={styles.rung} aria-hidden="true">{beaten ? '✓' : String(index + 1).padStart(2, '0')}</span>
                  <Portrait name={encounter.avatar} src={avatarArt?.(encounter.avatar)} />
                  <div className={styles.trialText}>
                    <p className={styles.kicker}>{encounter.boss ? 'Final boss' : encounter.rankLabel}</p>
                    <h4>{encounter.title}</h4>
                    <p className={styles.avatarName}>{encounter.avatar}</p>
                    {active && <p>{encounter.description}</p>}
                    {active && <p className={styles.reward}>Victory reward: <strong>{encounter.reward}</strong></p>}
                    <span className={styles.status}>
                      {beaten ? 'Defeated' : active ? 'Available' : 'Locked'}
                      {active && encounter.openingLife != null ? ` · Opponent starts at ${encounter.openingLife} life` : null}
                    </span>
                  </div>
                  {active && (
                    <button
                      className={'lobby-btn is-primary ' + styles.challenge}
                      type="button"
                      onClick={() => { void challenge(encounter); }}
                      disabled={blocked}
                    >
                      {launching ? 'Preparing duel…' : loading ? 'Loading cards…' : `Challenge ${encounter.avatar}`}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {(launchError || error) && <p className={styles.error} role="alert">{launchError ?? error}</p>}
          {total === 0 && <p className={styles.muted}>No challenges are available yet.</p>}
        </section>

        <div className={styles.side}>
          <section className={styles.panel} aria-labelledby={uid + '-collection'}>
            <header className={styles.heading}>
              <h3 id={uid + '-collection'}>Quest collection</h3>
              <span className={styles.pill}>{earned.reduce((sum, [, count]) => sum + count, 0)} earned</span>
            </header>
            <p className={styles.muted}>Win each challenge to claim its reward. Defeated Elite ({Math.round(100 * QUEST_LOOT_CHANCES.Elite)}%) and Unique ({Math.round(100 * QUEST_LOOT_CHANCES.Unique)}%) enemy minions may also leave a card, which you keep only if you win.</p>
            {lastVictory && !!progress.lastVictory?.rewards.length && (
              <p className={styles.victory} role="status">
                <strong>Last victory:</strong> {lastVictory.avatar}. Found {progress.lastVictory.rewards.join(', ')}.
              </p>
            )}
            {earned.length ? (
              <>
                <p className={styles.muted}>Equip one reward for your next challenge. It replaces a reserve card in the matching pile.</p>
                <ul className={styles.collectionList} role="list">
                  {earned.map(([name, count]) => {
                    const equipped = progress.equippedCard === name;
                    return (
                      <li key={name}>
                        <Portrait name={name} src={cardArt?.(name)} />
                        <div><strong>{name}</strong><small>×{count}{equipped ? ' · Equipped' : ''}</small></div>
                        <button
                          className="lobby-btn is-subtle"
                          type="button"
                          aria-label={`${equipped ? 'Unequip' : 'Equip'} ${name}`}
                          onClick={() => onEquip(equipped ? null : name)}
                          disabled={blocked}
                        >
                          {equipped ? 'Unequip' : 'Equip'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : <p className={styles.empty}>No cards discovered yet. Your first victory starts the collection.</p>}
            <p className={styles.note}>{playerLabel ? `Saved on this device for ${playerLabel}.` : 'Saved on this device.'} Separate from your regular decks.</p>
          </section>

          {onTrade && !!merchantStock?.length && (
            <section className={styles.panel} aria-labelledby={uid + '-exchange'}>
              <header className={styles.heading}>
                <h3 id={uid + '-exchange'}>Wayfarer’s Exchange</h3>
                <span className={styles.pill}>{progress.merchantUsed ? 'Trade used' : won === 0 ? 'Locked' : 'One trade'}</span>
              </header>
              {progress.merchantUsed ? <p className={styles.muted}>You’ve made your exchange for this quest.</p>
                : won === 0 ? <p className={styles.muted}>The merchant opens their wares after your first victory.</p>
                : earned.length === 0 ? <p className={styles.muted}>You need a quest card to offer first.</p>
                : (
                  <form className={styles.trade} onSubmit={event => {
                    event.preventDefault();
                    if (!blocked && validOffer && validReceive) onTrade(validOffer, validReceive);
                  }}>
                    <p className={styles.muted}>Trade one card from your quest collection for one card from the merchant.</p>
                    <div className={styles.tradeField}>
                      <label htmlFor={uid + '-offer'}>Offer</label>
                      <select id={uid + '-offer'} value={validOffer} onChange={event => setOffer(event.target.value)} disabled={blocked}>
                        <option value="">Choose your card</option>
                        {earned.map(([name, count]) => <option key={name} value={name}>{name} ×{count}</option>)}
                      </select>
                    </div>
                    <div className={styles.tradeField}>
                      <label htmlFor={uid + '-receive'}>Receive</label>
                      <select id={uid + '-receive'} value={validReceive} onChange={event => setReceive(event.target.value)} disabled={blocked}>
                        <option value="">Choose a merchant card</option>
                        {tradeStock.map(name => <option key={name} value={name}>{name}</option>)}
                      </select>
                    </div>
                    <button className="lobby-btn" type="submit" disabled={blocked || !validOffer || !validReceive}>Make Trade</button>
                  </form>
                )}
            </section>
          )}

          <section className={styles.panel} aria-labelledby={uid + '-precon'}>
            <header className={styles.heading}><h3 id={uid + '-precon'}>Starting deck</h3></header>
            <div className={styles.starter}>
              <Portrait name={QUEST_STARTER.avatar} src={avatarArt?.(QUEST_STARTER.avatar)} />
              <div>
                <strong>{QUEST_STARTER.avatar}</strong>
                <p className={styles.muted}>{QUEST_STARTER.atlas.length} Atlas · {QUEST_STARTER.spellbook.length} Spellbook</p>
                <p className={styles.note}>Ready to play; no deckbuilding required.</p>
              </div>
            </div>
          </section>
        </div>
      </div>

      <details className={styles.ranking}>
        <summary>Avatar power rankings</summary>
        <p className={styles.muted}>Quest scores are out of 100: 35% reliability without special cards, 30% immediate impact, 20% repeat value, and 15% flexibility. The top scorer is the final boss. Decks and matchups can change which Avatar is strongest.</p>
        <ol className={styles.rankList} role="list">
          {QUEST_AVATAR_RANKING.map(entry => (
            <li key={entry.name}>
              <div><strong>{entry.name}</strong><span className={styles.pill}>{entry.tier} · {entry.score}</span></div>
              <p>{entry.rationale}</p>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
