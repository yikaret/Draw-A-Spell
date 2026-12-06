/** A draw is terminal and deliberately truthy, just like a player victory. */
export type GameWinner = 1 | 2 | 'draw';

export function gameOverForWinner(winner: GameWinner | null | undefined): { winner?: string; reason: string } | undefined {
  if (winner == null) return undefined;
  return winner === 'draw' ? { reason: 'Game drawn' } : { winner: String(winner), reason: 'Game concluded' };
}
