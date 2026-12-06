import type { QuestDraftObjective, QuestDraftStep, QuestLocation } from './questProject';

export type AuthoredQuestContent = { quests: readonly QuestDraftStep[] };

export type AuthoredQuestProgress = {
  acceptedIds: string[];
  completedIds: string[];
  objectiveTags: string[];
};

export type AuthoredQuestStatus = 'locked' | 'offered' | 'active' | 'ready' | 'complete';

type AuthoredQuestObjectiveEntry = {
  step: QuestDraftStep;
  objective: QuestDraftObjective;
  tag: string;
};

const OBJECTIVE_TAG_PREFIX = 'avatar-quest:authored:';

export function createAuthoredQuestProgress(): AuthoredQuestProgress {
  return { acceptedIds: [], completedIds: [], objectiveTags: [] };
}

function isUniqueStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(entry => typeof entry === 'string' && entry.length > 0) &&
    new Set(value).size === value.length;
}

export function isAuthoredQuestProgress(value: unknown): value is AuthoredQuestProgress {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { acceptedIds, completedIds, objectiveTags } = value as Partial<AuthoredQuestProgress>;
  return isUniqueStringList(acceptedIds) && isUniqueStringList(completedIds) &&
    completedIds.every(id => acceptedIds.includes(id)) && isUniqueStringList(objectiveTags) &&
    objectiveTags.every(tag => {
      const ids = readObjectiveTag(tag);
      return ids != null && acceptedIds.includes(ids[0]);
    });
}

export function authoredQuestObjectiveTag(stepId: string, objectiveId: string): string {
  return OBJECTIVE_TAG_PREFIX + JSON.stringify([stepId, objectiveId]);
}

export function isAuthoredQuestObjectiveTag(tag: unknown): tag is string {
  return typeof tag === 'string' && readObjectiveTag(tag) !== null;
}

function readObjectiveTag(tag: string): [string, string] | null {
  if (!tag.startsWith(OBJECTIVE_TAG_PREFIX)) return null;
  try {
    const ids: unknown = JSON.parse(tag.slice(OBJECTIVE_TAG_PREFIX.length));
    if (Array.isArray(ids) && ids.length === 2 && ids.every(id => typeof id === 'string' && id.length > 0) &&
      tag === authoredQuestObjectiveTag(ids[0], ids[1])) return [ids[0], ids[1]];
  } catch {
    return null;
  }
  return null;
}

function matchesLocation(left: QuestLocation, right: QuestLocation): boolean {
  return left.mapId === right.mapId && left.x === right.x && left.y === right.y;
}

function statusForStep(step: QuestDraftStep, progress: AuthoredQuestProgress): AuthoredQuestStatus {
  if (progress.completedIds.includes(step.id)) return 'complete';
  if (!progress.acceptedIds.includes(step.id)) {
    return step.requires && !progress.completedIds.includes(step.requires) ? 'locked' : 'offered';
  }
  return step.objectives.length > 0 && step.objectives.every(objective =>
    progress.objectiveTags.includes(authoredQuestObjectiveTag(step.id, objective.id))) ? 'ready' : 'active';
}

export function getAuthoredQuestStatus(project: AuthoredQuestContent, progress: AuthoredQuestProgress, stepId: string): AuthoredQuestStatus {
  const step = project.quests.find(candidate => candidate.id === stepId);
  return step ? statusForStep(step, progress) : 'locked';
}

export function getAuthoredQuestContacts(project: AuthoredQuestContent, progress: AuthoredQuestProgress, location: QuestLocation): QuestDraftStep[] {
  const ready: QuestDraftStep[] = [];
  const offered: QuestDraftStep[] = [];
  for (const step of project.quests) {
    if (!matchesLocation(step.giver, location)) continue;
    const status = statusForStep(step, progress);
    if (status === 'ready') ready.push(step);
    else if (status === 'offered') offered.push(step);
  }
  return [...ready, ...offered];
}

function appendVisits(step: QuestDraftStep, progress: AuthoredQuestProgress, location: QuestLocation): boolean {
  let changed = false;
  for (const objective of step.objectives) {
    if (objective.kind !== 'visit' || !matchesLocation(objective, location)) continue;
    const tag = authoredQuestObjectiveTag(step.id, objective.id);
    if (progress.objectiveTags.includes(tag)) continue;
    progress.objectiveTags.push(tag);
    changed = true;
  }
  return changed;
}

export function acceptAuthoredQuest(project: AuthoredQuestContent, progress: AuthoredQuestProgress, stepId: string, location?: QuestLocation): boolean {
  const step = project.quests.find(candidate => candidate.id === stepId);
  if (!step || statusForStep(step, progress) !== 'offered' || (location && !matchesLocation(step.giver, location))) return false;
  progress.acceptedIds.push(step.id);
  if (location) appendVisits(step, progress, location);
  return true;
}

export function markAuthoredQuestVisit(project: AuthoredQuestContent, progress: AuthoredQuestProgress, location: QuestLocation): boolean {
  let changed = false;
  for (const step of project.quests) {
    if (!progress.acceptedIds.includes(step.id) || progress.completedIds.includes(step.id)) continue;
    if (appendVisits(step, progress, location)) changed = true;
  }
  return changed;
}

export function markAuthoredQuestObjective(
  project: AuthoredQuestContent,
  progress: AuthoredQuestProgress,
  tag: string,
  kind: 'defeat' | 'retrieve',
): boolean {
  const ids = readObjectiveTag(tag);
  if (!ids) return false;
  const [stepId, objectiveId] = ids;
  const step = project.quests.find(candidate => candidate.id === stepId);
  if (!step || statusForStep(step, progress) !== 'active' || progress.objectiveTags.includes(tag) ||
    !step.objectives.some(objective => objective.id === objectiveId && objective.kind === kind)) return false;
  progress.objectiveTags.push(tag);
  return true;
}

export function completeAuthoredQuest(
  project: AuthoredQuestContent,
  progress: AuthoredQuestProgress,
  stepId: string,
  location?: QuestLocation,
): QuestDraftStep | null {
  const step = project.quests.find(candidate => candidate.id === stepId);
  if (!step || statusForStep(step, progress) !== 'ready' || (location && !matchesLocation(step.giver, location))) return null;
  progress.completedIds.push(step.id);
  return step;
}

export function getPendingAuthoredQuestObjectives(
  project: AuthoredQuestContent,
  progress: AuthoredQuestProgress,
  mapId?: string,
): AuthoredQuestObjectiveEntry[] {
  return project.quests.flatMap(step => {
    if (statusForStep(step, progress) !== 'active') return [];
    return step.objectives.flatMap(objective => {
      const tag = authoredQuestObjectiveTag(step.id, objective.id);
      return (mapId === undefined || mapId === objective.mapId) && !progress.objectiveTags.includes(tag)
        ? [{ step, objective, tag }] : [];
    });
  });
}

export function getAuthoredQuestJournal(project: AuthoredQuestContent, progress: AuthoredQuestProgress) {
  return project.quests.map(step => ({
    step,
    status: statusForStep(step, progress),
    objectives: step.objectives.map(objective => ({
      objective,
      isMet: progress.objectiveTags.includes(authoredQuestObjectiveTag(step.id, objective.id)),
    })),
  }));
}
