import final2026 from './finals2026.json';
import type { ChampionshipMatchup } from './types';

/** Exact frozen public event submissions; not reconstructed game actions. */
export const CHAMPIONSHIP_MATCHUPS: readonly ChampionshipMatchup[] = [
  { ...final2026, finalists: [final2026.finalists[0], final2026.finalists[1]] },
];
