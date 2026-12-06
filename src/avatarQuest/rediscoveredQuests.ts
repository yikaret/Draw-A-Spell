import type { AvatarQuestId } from './progress';
import type { QuestDraftStep, QuestLocation } from './questProject';
import { authoredQuestObjectiveTag } from './authoredQuest';

const overworld = (x: number, y: number): QuestLocation => ({ mapId: 'overworld', x, y });
const holyGround = overworld(2, 2);

export const AVATAR_QUEST_REDISCOVERED_STEPS: readonly QuestDraftStep[] = [
  {
    id: 'river-road-cache',
    title: 'The River Road Cache',
    npc: 'Ferry Keeper',
    giver: overworld(0, 8),
    offer: 'When the rats got into our stores, I hid my wicker manikin in a tin under a fallen milestone. The wind has stripped the sand away now. Look in the Arid Desert just east of the Secret Tunnel. If you find the little fellow, bring me word and keep him for the road.',
    thanks: 'So the tin held after all. Keep the manikin. I used to set it beside the lamp when the last ferry came in.',
    objectives: [{ id: 'wicker-manikin', kind: 'retrieve', cardName: 'Wicker Manikin', ...overworld(3, 8) }],
    rewardEssence: 2,
  },
  {
    id: 'open-grave-watch',
    title: 'The Open Grave Watch',
    npc: 'Sirian Templar',
    giver: holyGround,
    offer: 'The gravekeeper has been ringing the burial bell at all hours. A skeleton climbs out of the Open Grave whenever he tries to shut it. Put it down so he can close the grave and let the families come back.',
    thanks: 'The gravekeeper has shut the grave, and the bell is quiet again. Take Divine Healing. Before you leave, there’s a manuscript I need to ask you about.',
    objectives: [{ id: 'open-grave-skeleton', kind: 'defeat', cardName: 'Skeleton', ...overworld(0, 5) }],
    rewardEssence: 2,
    rewardCard: 'Divine Healing',
  },
  {
    id: 'missing-manuscript',
    title: 'The Missing Manuscript',
    npc: 'Sirian Templar',
    giver: holyGround,
    requires: 'open-grave-watch',
    offer: 'Someone stole the Pnakotic Manuscript from our reading room during the watch. The gravekeeper saw a figure hurry from the cemetery toward Lone Tower, with our red book satchel under one arm. Look there for the manuscript and bring it here so I can check the pages.',
    thanks: 'Every page is here. I can make the copy the monks need. Keep the original with you for now. I would rather know it’s in safe hands than leave it in that reading room again.',
    objectives: [{ id: 'pnakotic-manuscript', kind: 'retrieve', cardName: 'Pnakotic Manuscript', ...overworld(1, 6) }],
    rewardEssence: 3,
  },
];

export const AVATAR_QUEST_REDISCOVERED_UNLOCKS: Readonly<Record<string, AvatarQuestId>> = {
  'river-road-cache': 'granary',
  'open-grave-watch': 'interrogator',
  'missing-manuscript': 'interrogator',
};

export const AVATAR_QUEST_REDISCOVERED_INTROS: Readonly<Partial<Record<string, string>>> = {
  [authoredQuestObjectiveTag('open-grave-watch', 'open-grave-skeleton')]:
    'The burial bell falls quiet. A skeleton climbs over the headstone and lifts its blade.',
};
