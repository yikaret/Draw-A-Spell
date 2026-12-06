import { useState } from 'react';

type RecapAvatar = { name: string; life: number; deathsDoor?: boolean };
type MatchRecapProps = {
  winner: 1 | 2 | 'draw';
  turn: number;
  avatars: Record<1 | 2, RecapAvatar>;
};

// Export only public board facts, never the game snapshot, chat, or hidden card zones.
export function formatMatchRecap({ winner, turn, avatars }: MatchRecapProps): string {
  const result = winner === 'draw' ? 'Draw' : `P${winner} ${avatars[winner].name} won`;
  const finals = ([1, 2] as const).map((pid) => {
    const { name, life, deathsDoor } = avatars[pid];
    const state = winner === 'draw' || (winner !== pid && deathsDoor)
      ? 'defeated' : deathsDoor ? 'at Death’s Door' : `${life} life`;
    return `P${pid} ${name}: ${state}`;
  });
  return [`DrawASpell — ${result} on turn ${turn}`, ...finals].join('\n');
}

export function MatchRecap(props: MatchRecapProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const recap = formatMatchRecap(props);

  const copyRecap = async () => {
    try {
      await navigator.clipboard.writeText(recap);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  };

  return (
    <details className="so-match-recap">
      <summary>Match summary</summary>
      <p>{recap}</p>
      <button type="button" className="btn" onClick={() => { void copyRecap(); }}>Copy summary</button>
      {copyState !== 'idle' && (
        <span role="status">{copyState === 'copied' ? 'Copied.' : 'Clipboard unavailable. Select the text above to copy it.'}</span>
      )}
    </details>
  );
}
