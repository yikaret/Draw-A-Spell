import { authoredQuestObjectiveTag } from './authoredQuest';
import type { AvatarQuestId } from './progress';
import type { QuestDraftStep } from './questProject';

const PIRATE_QUEST_ID = 'black-sails-at-the-floodplain';
const PIRATE_SHIP_OBJECTIVE_ID = 'defeat-pirate-ship';

export const AVATAR_QUEST_LIGHTHOUSE_STEPS: readonly QuestDraftStep[] = [
  {
    id: PIRATE_QUEST_ID,
    title: 'Black Sails at the Floodplain',
    npc: 'Lighthouse Keeper',
    giver: { mapId: 'overworld', x: 5, y: 8 },
    offer: 'Black sails are anchored at the far Floodplain, southeast of the Lighthouse. The ferrymen won’t cross while that ship is there. Follow Summer River east, then turn south to the Floodplain and approach from the west. Take allies with you. That hull can take a beating.',
    thanks: 'The ferrymen can cross again. Take this harpoon spell in case you meet the crew again. The pennant you saw bears Captain Baldassare’s mark. Word is he’s hunting an old wreck off the coast. The Waveshaper will want to hear of it.',
    objectives: [
      { id: PIRATE_SHIP_OBJECTIVE_ID, kind: 'defeat', cardName: 'Pirate Ship', mapId: 'overworld', x: 9, y: 9 },
    ],
    rewardEssence: 3,
    rewardCard: 'Fire Harpoons!',
  },
];

export const AVATAR_QUEST_LIGHTHOUSE_UNLOCKS: Readonly<Record<string, AvatarQuestId>> = {
  [PIRATE_QUEST_ID]: 'interrogator',
};

export const AVATAR_QUEST_LIGHTHOUSE_INTROS: Readonly<Partial<Record<string, string>>> = {
  [authoredQuestObjectiveTag(PIRATE_QUEST_ID, PIRATE_SHIP_OBJECTIVE_ID)]:
    'Even at anchor, the black-sailed ship looks ready to ride out any gale. The crew spots you and takes up its weapons.',
};
