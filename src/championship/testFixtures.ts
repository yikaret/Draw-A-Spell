import type { Card } from '../App';
import type { ChampionshipMatchup } from './types';

/** Synthetic fixtures only; not championship evidence or production catalog. */
export const studyTestPool: Card[] = [
  { id: 'avatar-a', kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER' },
  { id: 'avatar-b', kind: 'Avatar', name: 'Necromancer', element: 'Earth', power: 1, life: 20, code: 'NECROMANCER' },
  { id: 'site-a', kind: 'Site', name: 'Valley', elements: ['Earth'] },
  { id: 'site-b', kind: 'Site', name: 'Stream', elements: ['Water'] },
  { id: 'minion', kind: 'Unit', name: 'Apprentice Wizard', element: 'Earth', cost: 1, threshold: { Earth: 1 }, power: 1, spellcaster: true },
  { id: 'spell', kind: 'Spell', name: 'Lightning Bolt', element: 'Fire', cost: 1, threshold: { Fire: 1 } },
];

export const studyTestMatchup: ChampionshipMatchup = {
  id: 'synthetic-unit-fixture', title: 'Synthetic test pairing', eventName: 'Unit test fixture', eventDate: '2026-11-15', verifiedAt: '2026-11-19',
  finalists: [
    { name: 'Test Player A', deckName: 'Test deck A', deck: {
      avatar: 'Sorcerer', atlas: [{ name: 'Valley', count: 2 }, { name: 'Stream', count: 2 }],
      spellbook: [{ name: 'Apprentice Wizard', count: 2 }, { name: 'Lightning Bolt', count: 2 }],
      collection: [{ name: 'Necromancer', count: 1 }],
    }, deckSource: { label: 'Fixture source A', url: 'https://sorcerytcg.com/events/fixture/players' } },
    { name: 'Test Player B', deckName: 'Test deck B', deck: {
      avatar: 'Necromancer', atlas: [{ name: 'Stream', count: 2 }, { name: 'Valley', count: 1 }],
      spellbook: [{ name: 'Lightning Bolt', count: 3 }, { name: 'Apprentice Wizard', count: 1 }],
    }, deckSource: { label: 'Fixture source B', url: 'https://sorcerytcg.com/events/fixture/players' } },
  ],
  sources: [{ label: 'Fixture broadcast', url: 'https://www.youtube.com/watch?v=fixture' }],
};
