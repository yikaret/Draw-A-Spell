import React, { useId, useMemo, useState } from 'react';
import type { Card } from '../App';
import {
  CHAMPIONSHIP_SEED_DISCLAIMER, CHAMPIONSHIP_STUDY_DISCLAIMER, championshipDeckCounts,
  championshipSourceHref, createChampionshipLaunch, parseChampionshipOpeningSeed,
} from './model';
import type {
  ChampionshipCpuProfile, ChampionshipLaunchRequest, ChampionshipMatchup,
  ChampionshipSource, ChampionshipStudyMode,
} from './types';
import styles from './ChampionshipStudy.module.css';

type Props = {
  cardPool: readonly Card[];
  matchups: readonly ChampionshipMatchup[];
  onLaunch: (request: ChampionshipLaunchRequest) => void | Promise<void>;
  onClose?: () => void;
};

function SourceLink({ source }: { source: ChampionshipSource }) {
  const href = championshipSourceHref(source);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">{source.label} <span aria-hidden="true">↗</span></a>
    : <span>{source.label} — link unavailable</span>;
}

export function ChampionshipStudy({ cardPool, matchups, onLaunch, onClose }: Props) {
  const id = useId();
  const [matchupId, setMatchupId] = useState(matchups[0]?.id ?? '');
  const [mode, setMode] = useState<ChampionshipStudyMode>('play');
  const [finalistIndex, setFinalistIndex] = useState<0 | 1>(0);
  const [cpuProfileId, setCpuProfileId] = useState<ChampionshipCpuProfile>('aggro');
  const [seedInput, setSeedInput] = useState('1');
  const [busy, setBusy] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const matchup = matchups.find(entry => entry.id === matchupId) ?? matchups[0];
  const openingSeed = parseChampionshipOpeningSeed(seedInput);
  const prepared = useMemo(() => matchup ? createChampionshipLaunch({
    matchup, cardPool, mode, finalistIndex, cpuProfileId, openingSeed: openingSeed ?? NaN,
  }) : undefined, [matchup, cardPool, mode, finalistIndex, cpuProfileId, openingSeed]);
  const launch = async () => {
    if (!prepared?.ok || busy) return;
    setBusy(true); setLaunchError(null);
    try { await onLaunch(prepared.request); }
    catch (error) { setLaunchError(error instanceof Error ? error.message : 'The study match could not be started.'); }
    finally { setBusy(false); }
  };

  return (
    <section className={styles.panel} aria-label="Championship study">
      <header className={styles.header}>
        <div><span className={styles.kicker}>Study the contenders</span><h2>Championship Study</h2></div>
        {onClose && <button className={styles.close} type="button" onClick={onClose} disabled={busy} aria-label="Close championship study">×</button>}
      </header>
      <p className={styles.disclaimer}>{CHAMPIONSHIP_STUDY_DISCLAIMER}</p>
      {!matchup ? <p role="status">No verified championship decklists are available yet.</p> : (
        <form onSubmit={event => { event.preventDefault(); void launch(); }} className={styles.form}>
          {matchups.length > 1 && <label className={styles.field}>Matchup
            <select value={matchup.id} onChange={event => { setMatchupId(event.target.value); setLaunchError(null); }}>
              {matchups.map(entry => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
            </select>
          </label>}
          <div className={styles.event}>
            <h3>{matchup.title}</h3>
            <p>{matchup.eventName}{matchup.eventDate ? ` · ${matchup.eventDate}` : ''}</p>
          </div>
          <div className={styles.modeSwitch} role="group" aria-label="Study match mode">
            <button type="button" aria-pressed={mode === 'play'} onClick={() => setMode('play')}><strong>Play a finalist deck</strong><span>You against the AI</span></button>
            <button type="button" aria-pressed={mode === 'watch'} onClick={() => setMode('watch')}><strong>Watch AI vs AI</strong><span>A new simulated match</span></button>
          </div>
          <p className={styles.help}>{mode === 'play' ? 'Choose which published deck you will pilot. You play as Player 1; the AI uses the other deck.' : 'Both published decks are piloted by AI. No historical game actions are replayed.'}</p>
          <div className={styles.finalists}>
            {matchup.finalists.map((finalist, index) => {
              const counts = championshipDeckCounts(finalist.deck);
              return <article key={finalist.name} className={styles.finalist} data-selected={mode === 'play' && finalistIndex === index}>
                <button type="button" className={styles.pick} disabled={mode === 'watch'}
                  aria-pressed={mode === 'play' && finalistIndex === index} onClick={() => setFinalistIndex(index as 0 | 1)}>
                  <span className={styles.seat}>{mode === 'watch' ? `AI · P${index + 1}` : finalistIndex === index ? 'Your deck · P1' : 'Opponent deck · P2'}</span>
                  <strong>{finalist.name}</strong><span>{finalist.deck.avatar}</span>
                  {finalist.deckName && <small>{finalist.deckName}</small>}
                </button>
                <p className={styles.counts}>{counts.atlas} Atlas · {counts.spellbook} Spellbook · {counts.collection} Collection</p>
                <SourceLink source={finalist.deckSource} />
              </article>;
            })}
          </div>
          <div className={styles.settings}>
            <label className={styles.field}>AI approach
              <select value={cpuProfileId} onChange={event => setCpuProfileId(event.target.value as ChampionshipCpuProfile)}>
                <option value="aggro">Aggro — apply pressure</option><option value="control">Control — protect and trade</option><option value="ramp">Ramp — build resources</option>
              </select>
              <small>Applies to the AI-controlled seats, not the human finalists’ recorded strategies.</small>
            </label>
            <label className={styles.field}>Opening order seed
              <input type="text" inputMode="numeric" pattern="[0-9]*" value={seedInput} onChange={event => setSeedInput(event.target.value)} aria-describedby={id + '-seed-help'} aria-invalid={openingSeed == null} />
              <small id={id + '-seed-help'}>{CHAMPIONSHIP_SEED_DISCLAIMER}</small>
            </label>
          </div>
          {!!matchup.studyMoments?.length && <details className={styles.sources}>
            <summary>Commentary study moments</summary>
            <p>Prompts derived from automatic captions; not reconstructed board states.</p>
            <ul>{matchup.studyMoments.map((moment, index) => <li key={`${moment.source.timestampSeconds ?? index}-${moment.title}`}>
              <h4>{moment.title}</h4>
              <p>{moment.summary}</p>
              <p><strong>Consider:</strong> {moment.question}</p>
              <SourceLink source={moment.source} />
            </li>)}</ul>
          </details>}
          <details className={styles.sources}>
            <summary>Sources and study notes</summary>
            {matchup.notes && <p>{matchup.notes}</p>}
            <ul>{matchup.sources?.map((source, index) => <li key={`${source.url}-${index}`}><SourceLink source={source} /></li>)}</ul>
            {matchup.verifiedAt && <p>Decklist evidence checked {matchup.verifiedAt}.</p>}
            <p>Opening hands and generated outcomes belong to this study match, not the championship result.</p>
          </details>
          {prepared && !prepared.ok && <div className={styles.errors} role="status"><strong>This matchup is not ready to launch.</strong>
            <ul>{prepared.errors.slice(0, 8).map(error => <li key={error}>{error}</li>)}</ul>
            {prepared.errors.length > 8 && <p>{prepared.errors.length - 8} more decklist issues must be resolved. No cards will be substituted or silently omitted.</p>}
          </div>}
          {launchError && <p className={styles.errors} role="alert">{launchError}</p>}
          <button className={styles.primary} type="submit" disabled={busy || !prepared?.ok} aria-describedby={id + '-launch-note'}>
            {busy ? 'Preparing match…' : mode === 'watch' ? 'Watch study match' : 'Start study match'}
          </button>
          <p className={styles.help} id={id + '-launch-note'}>Uses the regular game board and current rules engine. This is not a verified historical replay.</p>
        </form>
      )}
    </section>
  );
}
