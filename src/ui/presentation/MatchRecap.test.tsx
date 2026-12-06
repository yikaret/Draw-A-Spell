import { expect, it } from 'vitest';
import { formatMatchRecap } from './MatchRecap';

it('summarizes the public result without exporting room codes or private game state', () => {
  const result = {
    winner: 1 as const, turn: 12,
    avatars: {
      1: { name: 'Sorcerer', life: 0, deathsDoor: true },
      2: { name: 'Flamecaller', life: 0, deathsDoor: true },
    },
    room: 'PRIVATE', hand: ['Secret spell'],
  };
  expect(formatMatchRecap(result)).toBe([
    'DrawASpell — P1 Sorcerer won on turn 12',
    'P1 Sorcerer: at Death’s Door',
    'P2 Flamecaller: defeated',
  ].join('\n'));
});
