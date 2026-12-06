const STOP_DAYS = 7;

export const AVATAR_QUEST_CARAVAN_NAME = 'Bluecap Caravan';
export const AVATAR_QUEST_CARAVAN_STOPS = [
  { x: 0, y: 9, name: 'Humble Village' },
  { x: 4, y: 9, name: 'Rustic Village' },
] as const;

export type AvatarQuestCaravanState = {
  firstDay: number;
  inventory: string[];
};

export function createAvatarQuestCaravan(day: number): AvatarQuestCaravanState {
  return { firstDay: day, inventory: ['Just a Rock', 'Dispel', 'Holy Water'] };
}

export function getAvatarQuestCaravanSchedule(caravan: AvatarQuestCaravanState, day: number) {
  const elapsedDays = Math.max(0, day - caravan.firstDay);
  const leg = Math.floor(elapsedDays / STOP_DAYS);
  const stop = AVATAR_QUEST_CARAVAN_STOPS[leg % AVATAR_QUEST_CARAVAN_STOPS.length]!;
  const next = AVATAR_QUEST_CARAVAN_STOPS[(leg + 1) % AVATAR_QUEST_CARAVAN_STOPS.length]!;
  return { stop, next, nextDay: caravan.firstDay + (leg + 1) * STOP_DAYS };
}
