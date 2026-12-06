export type RematchState = { matchId: string; localReady: boolean; peerReady: boolean };

/** Consent applies only to the currently finished match, never to a running or replacement game. */
export function updateRematch(
  previous: RematchState | null,
  finishedMatchId: string | null,
  offerMatchId: string,
  seat: 'local' | 'peer',
  action: 'offer' | 'withdraw',
): RematchState | null {
  if (!finishedMatchId || finishedMatchId !== offerMatchId) return previous;
  const current = previous?.matchId === finishedMatchId
    ? previous
    : { matchId: finishedMatchId, localReady: false, peerReady: false };
  const ready = action === 'offer';
  return seat === 'local' ? { ...current, localReady: ready } : { ...current, peerReady: ready };
}
