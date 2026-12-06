import { QUEST_GENERIC_SITE_NAMES, newQuestProjectId, questTileKey, type QuestDraftTile, type QuestPoint, type QuestProject } from './questProject';

type LegacyCard = {
  name: string;
  kind?: string;
  alignment?: string;
  card?: { kind: string };
  lootTable?: string[];
  lootDrop?: boolean;
};

export type LegacyQuestRealm = {
  label: string;
  size: { w: number; h: number };
  tiles: Record<string, { starting?: boolean; cards: LegacyCard[] }>;
  respawnTiles?: { 1?: QuestPoint };
};

const LOOT_KINDS = new Set(['Unit', 'Spell', 'ArtifactCard', 'AuraCard']);
const GENERIC_SITES = new Map(QUEST_GENERIC_SITE_NAMES.map(name => [name.toLowerCase(), name]));

function isSupportedSize(value: number): boolean {
  return Number.isInteger(value) && value >= 3 && value <= 10;
}

function importLegacyTile(
  source: readonly LegacyCard[],
  catalog: ReadonlyMap<string, { name: string; kind: string }> | undefined,
): QuestDraftTile {
  const tile: QuestDraftTile = {};
  for (const entry of source) {
    if (typeof entry?.name !== 'string' || !entry.name.trim()) continue;
    const name = entry.name.trim();
    const genericSite = GENERIC_SITES.get(name.toLowerCase());
    const catalogCard = catalog?.get(name.toLowerCase());
    const kind = catalogCard?.kind ?? entry.card?.kind ?? entry.kind;
    const printedName = catalogCard?.name ?? name;
    const hostile = typeof entry.alignment === 'string' && entry.alignment.trim().toLowerCase() === 'hostile';

    if (kind === 'Site' || genericSite) {
      if (!tile.site && name.toLowerCase() !== 'void') tile.site = genericSite ?? printedName;
    } else if (kind && LOOT_KINDS.has(kind) && (entry.lootDrop || (!hostile && kind !== 'Unit'))) {
      (tile.loot ??= []).push(printedName);
    } else if (hostile && (kind === 'Unit' || kind === 'Avatar')) {
      (tile.enemies ??= []).push(printedName);
      // The project format can preserve the reward on its encounter tile.
      for (const reward of Array.isArray(entry.lootTable) ? entry.lootTable : []) {
        if (typeof reward !== 'string' || !reward.trim()) continue;
        const rewardName = reward.trim();
        const rewardCard = catalog?.get(rewardName.toLowerCase());
        if (!catalog || (rewardCard && LOOT_KINDS.has(rewardCard.kind))) {
          (tile.loot ??= []).push(rewardCard?.name ?? rewardName);
        }
      }
    }
  }
  return tile;
}

export function importLegacyQuestRealm(input: unknown, catalog?: ReadonlyMap<string, string>): QuestProject | null {
  if (!input || typeof input !== 'object') return null;
  const scenario = input as Partial<LegacyQuestRealm>;
  if (typeof scenario.label !== 'string' || !scenario.size || !scenario.tiles ||
    !isSupportedSize(scenario.size.w) || !isSupportedSize(scenario.size.h) ||
    typeof scenario.tiles !== 'object' || Array.isArray(scenario.tiles)) return null;

  const { w: width, h: height } = scenario.size;
  const name = scenario.label.trim() || 'Imported Realm';
  const cards = catalog && new Map([...catalog].map(([name, kind]) => [name.trim().toLowerCase(), { name, kind }]));
  const tiles: Record<string, QuestDraftTile> = {};
  let markedStart: QuestPoint | undefined;
  let firstSafeSite: QuestPoint | undefined;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const key = questTileKey(x, y);
      const source = scenario.tiles[key];
      if (!source || !Array.isArray(source.cards)) continue;
      if (source.starting === true) markedStart ??= { x, y };
      const tile = importLegacyTile(source.cards, cards);
      if (tile.site || tile.enemies?.length || tile.loot?.length) tiles[key] = tile;
      if (tile.site && !tile.enemies?.length) firstSafeSite ??= { x, y };
    }
  }

  const start = markedStart ?? firstSafeSite ?? { x: 0, y: 0 };
  const savedRespawn = scenario.respawnTiles?.[1];
  const respawn = savedRespawn && Number.isInteger(savedRespawn.x) && Number.isInteger(savedRespawn.y) &&
    savedRespawn.x >= 0 && savedRespawn.x < width && savedRespawn.y >= 0 && savedRespawn.y < height
    ? { x: savedRespawn.x, y: savedRespawn.y } : { ...start };
  return {
    version: 1,
    id: newQuestProjectId(),
    name,
    overworld: { id: 'overworld', name, width, height, start, respawn, tiles },
    interiors: [],
    entrances: [],
    quests: [],
  };
}
