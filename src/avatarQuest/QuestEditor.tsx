import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  createQuestDraftMap,
  createQuestProject,
  newQuestProjectId,
  parseQuestProject,
  QUEST_GENERIC_SITE_NAMES,
  questProjectMap,
  questTileKey,
  validateQuestProject,
  type QuestDraftEntrance,
  type QuestDraftMap,
  type QuestDraftObjective,
  type QuestDraftStep,
  type QuestDraftTile,
  type QuestLocation,
  type QuestPoint,
  type QuestProject,
} from './questProject';
import styles from './QuestEditor.module.css';

type QuestEditorProps = {
  projects: readonly QuestProject[];
  cardCatalog: readonly { name: string; kind: string }[];
  onSave: (projects: readonly QuestProject[]) => boolean;
  onImportRealm?: (text?: string) => QuestProject | null;
  onPlay: (project: QuestProject) => void;
  onClose: () => void;
};

type TerrainElement = NonNullable<QuestDraftTile['terrain']>['element'];

const DIMENSIONS = [3, 4, 5, 6, 7, 8, 9, 10];
const ELEMENTS = ['Air', 'Earth', 'Fire', 'Water'] as const;

function mapPoints(map: QuestDraftMap): QuestPoint[] {
  return Array.from({ length: map.width * map.height }, (_, index) => ({
    x: index % map.width,
    y: Math.floor(index / map.width),
  }));
}

function pointsMatch(a: QuestPoint, b: QuestPoint): boolean {
  return a.x === b.x && a.y === b.y;
}

function withinMap(point: QuestPoint, map: QuestDraftMap): boolean {
  return point.x >= 0 && point.x < map.width && point.y >= 0 && point.y < map.height;
}

function tileName(tile: QuestDraftTile | undefined): string {
  const name = (tile?.terrain?.name ?? tile?.site)?.trim();
  return !name || /^void$/i.test(name) ? 'Void' : name;
}

function tileNumber(map: QuestDraftMap, { x, y }: QuestPoint): number {
  return y * map.width + x + 1;
}

function exportProject(project: QuestProject): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = (project.name.trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'avatars-quest') + '.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function CardListEditor({
  title,
  cardLabel,
  list,
  values,
  onChange,
}: {
  title: string;
  cardLabel: string;
  list: string;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const [name, setName] = useState('');
  const add = () => {
    const card = name.trim();
    if (!card) return;
    onChange([...values, card]);
    setName('');
  };
  return (
    <fieldset className={styles.detailsSection}>
      <legend>{title}</legend>
      {values.length > 0 && (
        <ul className={styles.cardList}>
          {values.map((card, index) => (
            <li key={card + ':' + index}>
              <span>{card}</span>
              <button type="button" aria-label={'Remove ' + card + ' ' + (index + 1)}
                onClick={() => onChange(values.filter((_, row) => index !== row))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.inputWithButton}>
        <label>
          {cardLabel}
          <input list={list} value={name} placeholder="Search cards"
            onChange={event => setName(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); add(); } }} />
        </label>
        <button type="button" onClick={add} disabled={!name.trim()}>{title === 'Enemies' ? 'Add enemy' : 'Add loot'}</button>
      </div>
    </fieldset>
  );
}

function LocationFields({
  label,
  maps,
  location,
  onChange,
}: {
  label: string;
  maps: readonly QuestDraftMap[];
  location: QuestLocation;
  onChange: (location: QuestLocation) => void;
}) {
  const map = maps.find(candidate => candidate.id === location.mapId);
  const inBounds = !!map && withinMap(location, map);
  const sitePoints = map ? mapPoints(map).filter(point => tileName(map.tiles[questTileKey(point.x, point.y)]) !== 'Void') : [];
  const matchesSite = sitePoints.some(point => pointsMatch(point, location));
  const currentKey = questTileKey(location.x, location.y);
  return (
    <div className={styles.twoFields}>
      <label>
        {label} map
        <select value={location.mapId} onChange={event => {
          const selectedMap = maps.find(candidate => candidate.id === event.target.value);
          if (selectedMap) onChange({ ...selectedMap.start, mapId: selectedMap.id });
        }}>
          {!map && <option value={location.mapId}>Missing map</option>}
          {maps.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name || 'Unnamed map'}</option>)}
        </select>
      </label>
      <label>
        {label} tile
        <select value={currentKey} disabled={!map} onChange={event => {
          const [x, y] = event.target.value.split(',').map(Number);
          onChange({ ...location, x, y });
        }}>
          {(!inBounds || !matchesSite) && <option value={currentKey}>Choose a site</option>}
          {map && sitePoints.map(point => {
            const key = questTileKey(point.x, point.y);
            return <option key={key} value={key}>#{tileNumber(map, point)} · {tileName(map.tiles[key])}</option>;
          })}
        </select>
      </label>
    </div>
  );
}

function PrerequisiteField({
  steps,
  value,
  onChange,
}: {
  steps: readonly QuestDraftStep[];
  value: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <label>
      Required quest
      <select value={value ?? ''} onChange={event => onChange(event.target.value || undefined)}>
        <option value="">None</option>
        {value && !steps.some(step => step.id === value) && <option value={value}>Missing quest</option>}
        {steps.map(step => <option key={step.id} value={step.id}>{step.title || 'Untitled quest'}</option>)}
      </select>
    </label>
  );
}

export function QuestEditor({ projects, cardCatalog, onSave, onImportRealm, onPlay, onClose }: QuestEditorProps) {
  const controlId = useId();
  const [drafts, setDrafts] = useState<QuestProject[]>(() => projects.length ? [...projects] : [createQuestProject()]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mapId, setMapId] = useState<string | null>(null);
  const [selectedTile, setSelectedTile] = useState<QuestPoint | null>(null);
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);
  const [editing, setEditing] = useState<'map' | 'quests'>('map');
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState('');
  const [showValidation, setShowValidation] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const importInput = useRef<HTMLInputElement | null>(null);
  const gridViewport = useRef<HTMLDivElement | null>(null);
  const active = drafts.find(project => project.id === activeId) ?? drafts[0];
  const maps = [active.overworld, ...active.interiors];
  const map = (mapId && questProjectMap(active, mapId)) || active.overworld;
  const point = selectedTile && withinMap(selectedTile, map) ? selectedTile : withinMap(map.start, map) ? map.start : { x: 0, y: 0 };
  const pointKey = questTileKey(point.x, point.y);
  const tile = map.tiles[pointKey] ?? {};
  const isOverworld = map.id === active.overworld.id;
  const selectedQuest = active.quests.find(step => step.id === selectedQuestId) ?? active.quests[0];
  const entrance = isOverworld ? active.entrances.find(link => pointsMatch(link, point)) : undefined;
  const freeInteriors = active.interiors.filter(interior => !active.entrances.some(link => link.interiorId === interior.id) || entrance?.interiorId === interior.id);
  const siteExists = tileName(tile) !== 'Void';

  const { catalog, siteNames, enemyNames, lootNames, rewardNames } = useMemo(() => {
    const kinds = new Map(cardCatalog.map(card => [card.name, card.kind]));
    const names = (...matches: string[]) => [...kinds].filter(([, kind]) => matches.includes(kind)).map(([name]) => name).sort((a, b) => a.localeCompare(b));
    return {
      catalog: kinds,
      siteNames: [...new Set([...QUEST_GENERIC_SITE_NAMES, ...names('Site')])].sort((a, b) => a.localeCompare(b)),
      enemyNames: names('Unit', 'Avatar'),
      lootNames: names('Spell', 'Unit', 'ArtifactCard', 'AuraCard'),
      rewardNames: names('Spell', 'Unit', 'ArtifactCard', 'AuraCard', 'Site'),
    };
  }, [cardCatalog]);
  const validation = showValidation ? validateQuestProject(active, catalog) : [];

  useEffect(() => {
    const viewport = gridViewport.current;
    const selected = viewport?.querySelector('[data-coordinate="' + pointKey + '"]');
    if (!viewport || !selected) return;
    const bounds = viewport.getBoundingClientRect();
    const tileBounds = selected.getBoundingClientRect();
    if (tileBounds.top < bounds.top) viewport.scrollTop -= bounds.top - tileBounds.top;
    else if (tileBounds.bottom > bounds.bottom) viewport.scrollTop += tileBounds.bottom - bounds.bottom;
    if (tileBounds.left < bounds.left) viewport.scrollLeft -= bounds.left - tileBounds.left;
    else if (tileBounds.right > bounds.right) viewport.scrollLeft += tileBounds.right - bounds.right;
  }, [active.id, map.id, map.width, map.height, pointKey, editing]);

  function changeProject(update: (project: QuestProject) => QuestProject) {
    setDrafts(current => current.map(project => project.id === active.id ? update(project) : project));
    setDirty(true);
    setNotice('');
  }

  function chooseMap(value: string) {
    setMapId(value);
    setSelectedTile(null);
    setEditing('map');
  }

  function moveTileSelection(event: KeyboardEvent<HTMLButtonElement>, from: QuestPoint) {
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const [dx, dy] = direction;
    const x = from.x + dx;
    const y = from.y + dy;
    if (!withinMap({ x, y }, map)) return;
    setSelectedTile({ x, y });
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-coordinate="' + questTileKey(x, y) + '"]')?.focus();
  }

  function chooseProject(value: string) {
    setActiveId(value);
    setSelectedQuestId(null);
    setShowValidation(false);
    setNotice('');
    setConfirmClose(false);
    setMapId(null);
    setSelectedTile(null);
    setEditing('map');
  }

  function addProject(next: QuestProject) {
    setDrafts(current => [...current, next]);
    chooseProject(next.id);
    setDirty(true);
  }

  function save(close = false): boolean {
    if (!onSave(drafts)) {
      setNotice('Drafts could not be saved on this device. You can still export a copy.');
      return false;
    }
    setDirty(false);
    if (close) onClose();
    else setNotice('Drafts saved on this device.');
    return true;
  }

  function play() {
    if (validateQuestProject(active, catalog).length > 0) {
      setShowValidation(true);
      return;
    }
    if (save()) onPlay(active);
  }

  async function importProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseQuestProject(text) ?? (/\.csv$/i.test(file.name) ? onImportRealm?.(text) : null);
      if (!imported) {
        setNotice('Choose an Avatar’s Quest JSON export' + (onImportRealm ? ' or a Realm CSV export.' : '.'));
        return;
      }
      addImportedProject(imported);
    } catch {
      setNotice('The file could not be opened.');
    }
  }

  function addImportedProject(imported: QuestProject) {
    const next = drafts.some(project => project.id === imported.id) ? { ...imported, id: newQuestProjectId() } : imported;
    addProject(next);
    setNotice('Quest imported as a draft.');
  }

  function changeMap(update: (value: QuestDraftMap) => QuestDraftMap) {
    changeProject(project => isOverworld
      ? { ...project, overworld: update(project.overworld) }
      : { ...project, interiors: project.interiors.map(interior => interior.id === map.id ? update(interior) : interior) });
  }

  function resizeMap(dimension: 'width' | 'height', value: number) {
    const width = dimension === 'width' ? value : map.width;
    const height = dimension === 'height' ? value : map.height;
    const lost = (target: QuestPoint) => target.x >= width || target.y >= height;
    const lostTiles = Object.entries(map.tiles).some(([key, details]) => {
      const [x, y] = key.split(',').map(Number);
      return lost({ x, y }) && (details.site !== undefined || !!details.terrain || !!details.enemies?.length || !!details.loot?.length);
    });
    const lostQuest = active.quests.some(step =>
      [step.giver, ...step.objectives].some(location => location.mapId === map.id && lost(location)));
    if (lostTiles || lostQuest || lost(map.start) || lost(map.respawn) || (isOverworld && active.entrances.some(lost))) {
      setNotice('Move or clear the affected tiles, quest locations, and markers before shrinking the map.');
      return;
    }
    changeMap(current => ({ ...current, width, height }));
  }

  function changeTile(update: Partial<QuestDraftTile>) {
    changeMap(current => {
      const next = { ...(current.tiles[pointKey] ?? {}), ...update };
      const tiles = { ...current.tiles };
      if (next.site !== undefined || next.terrain || next.enemies?.length || next.loot?.length) tiles[pointKey] = next;
      else delete tiles[pointKey];
      return { ...current, tiles };
    });
  }

  function changeEntrance(update: Partial<QuestDraftEntrance>) {
    changeProject(project => ({
      ...project,
      entrances: project.entrances.map(link => pointsMatch(link, point) ? { ...link, ...update } : link),
    }));
  }

  function addEntrance(interiorId: string) {
    if (!interiorId || entrance) return;
    changeProject(project => ({ ...project, entrances: [...project.entrances, { ...point, interiorId }] }));
  }

  function createInterior() {
    const newMap = createQuestDraftMap(newQuestProjectId(), tileName(tile) + ' Interior');
    changeProject(project => ({
      ...project,
      interiors: [...project.interiors, newMap],
      entrances: [...project.entrances, { ...point, interiorId: newMap.id }],
    }));
    chooseMap(newMap.id);
  }

  function removeInterior() {
    if (!window.confirm('Delete “' + (map.name || 'this interior') + '” from the draft?')) return;
    changeProject(project => ({
      ...project,
      interiors: project.interiors.filter(interior => interior.id !== map.id),
      entrances: project.entrances.filter(link => link.interiorId !== map.id),
    }));
    chooseMap(active.overworld.id);
  }

  function changeStep(update: Partial<QuestDraftStep>) {
    if (!selectedQuest) return;
    changeProject(project => ({
      ...project,
      quests: project.quests.map(step => step.id === selectedQuest.id ? { ...step, ...update } : step),
    }));
  }

  function addQuest() {
    const next: QuestDraftStep = {
      id: newQuestProjectId(), title: 'New quest', npc: '', giver: { ...point, mapId: map.id },
      offer: '', thanks: '', objectives: [], rewardEssence: 2,
    };
    changeProject(project => ({ ...project, quests: [...project.quests, next] }));
    setSelectedQuestId(next.id);
  }

  function addObjective() {
    if (!selectedQuest) return;
    changeStep({ objectives: [...selectedQuest.objectives, { ...selectedQuest.giver, id: newQuestProjectId(), kind: 'visit' }] });
  }

  function changeObjective(objective: QuestDraftObjective, update: Partial<QuestDraftObjective>) {
    if (!selectedQuest) return;
    changeStep({ objectives: selectedQuest.objectives.map(entry => entry.id === objective.id ? { ...entry, ...update } : entry) });
  }

  function removeQuest() {
    if (!selectedQuest || !window.confirm('Delete “' + (selectedQuest.title || 'this quest') + '” from the draft?')) return;
    changeProject(project => ({
      ...project,
      quests: project.quests.filter(step => step.id !== selectedQuest.id),
    }));
    setSelectedQuestId(null);
  }

  return (
    <main className={styles.editor}>
      <div className={styles.workspace}>
        <header className={styles.header}>
          <div>
            <h1>Avatar’s Quest Editor</h1>
            <p>Build and play your own adventures.</p>
          </div>
          <button type="button" onClick={() => dirty ? setConfirmClose(true) : onClose()}>Back to Avatar’s Quest</button>
        </header>

        {confirmClose && (
          <section className={styles.notice} role="alert" aria-label="Unsaved drafts">
            <strong>You have unsaved changes.</strong>
            <div className={styles.buttonRow}>
              <button type="button" onClick={() => setConfirmClose(false)}>Keep editing</button>
              <button type="button" onClick={onClose}>Discard unsaved changes</button>
              <button type="button" className={styles.primary} onClick={() => save(true)}>Save and close</button>
            </div>
          </section>
        )}

        <section className={styles.projectBar} aria-label="Quest projects">
          <label>
            Project
            <select value={active.id} onChange={event => chooseProject(event.target.value)}>
              {drafts.map(project => <option key={project.id} value={project.id}>{project.name || 'Untitled adventure'}</option>)}
            </select>
          </label>
          <label>
            Adventure name
            <input value={active.name} onChange={event => changeProject(project => ({ ...project, name: event.target.value }))} />
          </label>
          <div className={styles.buttonRow}>
            <button type="button" onClick={() => addProject(createQuestProject())}>New project</button>
            <button type="button" onClick={() => addProject({ ...structuredClone(active), id: newQuestProjectId(), name: active.name + ' Copy' })}>Duplicate</button>
            <button type="button" onClick={() => importInput.current?.click()}>{onImportRealm ? 'Import JSON or CSV' : 'Import JSON'}</button>
            {onImportRealm && (
              <button type="button" onClick={() => {
                const previous = onImportRealm();
                if (previous) addImportedProject(previous);
                else setNotice('This device has no saved Realm to import.');
              }}>Import saved Realm</button>
            )}
            <button type="button" onClick={() => exportProject(active)}>Export JSON</button>
            <input ref={importInput} type="file" accept={onImportRealm ? '.json,application/json,.csv,text/csv' : '.json,application/json'} hidden onChange={importProject} />
          </div>
        </section>

        <div className={styles.toolbar}>
          <nav className={styles.buttonRow} aria-label="Editor sections">
            <button type="button" aria-pressed={editing === 'map'} onClick={() => setEditing('map')}>Maps</button>
            <button type="button" aria-pressed={editing === 'quests'} onClick={() => setEditing('quests')}>Quests</button>
          </nav>
          <div className={styles.buttonRow}>
            <button type="button" onClick={() => setShowValidation(value => !value)}>{showValidation ? 'Hide checks' : 'Check quest'}</button>
            <button type="button" onClick={() => save()}>Save draft</button>
            <button type="button" className={styles.primary} onClick={play}>Play quest</button>
          </div>
        </div>

        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {showValidation && (
          <section className={styles.notice} role="status" aria-label="Quest validation">
            {validation.length ? (
              <>
                <strong>Fix these issues before playing</strong>
                <ul>{validation.map((problem, index) => <li key={problem + ':' + index}>{problem}</li>)}</ul>
              </>
            ) : <strong>Ready to play.</strong>}
          </section>
        )}

        {editing === 'map' ? (
          <div className={styles.mapLayout}>
            <section className={styles.panel} aria-labelledby={controlId + 'map'}>
              <div className={styles.panelHeading}>
                <h2 id={controlId + 'map'}>Map layout</h2>
                <label>
                  Map
                  <select value={map.id} onChange={event => chooseMap(event.target.value)}>
                    {maps.map(entry => <option key={entry.id} value={entry.id}>{entry.name || 'Unnamed map'}</option>)}
                  </select>
                </label>
              </div>
              <div className={styles.mapDetails}>
                <label>
                  Map name
                  <input value={map.name} onChange={event => changeMap(current => ({ ...current, name: event.target.value }))} />
                </label>
                {(['width', 'height'] as const).map(dimension => (
                  <label key={dimension}>
                    {dimension === 'width' ? 'Columns' : 'Rows'}
                    <select value={map[dimension]} onChange={event => resizeMap(dimension, Number(event.target.value))}>
                      {DIMENSIONS.map(size => <option key={size} value={size}>{size}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <div className={styles.gridScroll} ref={gridViewport}>
                <div className={styles.mapGrid} role="group" aria-label="Map tiles. Use arrow keys to select a tile."
                  style={{ gridTemplateColumns: 'repeat(' + map.width + ', minmax(3.4rem, 1fr))' }}>
                  {mapPoints(map).map(position => {
                    const key = questTileKey(position.x, position.y);
                    const cell = map.tiles[key];
                    const name = tileName(cell);
                    const start = pointsMatch(map.start, position);
                    const respawn = pointsMatch(map.respawn, position);
                    const doorway = isOverworld && active.entrances.some(link => pointsMatch(link, position));
                    const labels = [start ? 'Start' : '', respawn ? 'Revive' : '', doorway ? 'Entrance' : ''].filter(Boolean);
                    const number = tileNumber(map, position);
                    return (
                      <button key={key} type="button" className={styles.tile} data-void={name === 'Void'} data-element={cell?.terrain?.element}
                        data-coordinate={key} tabIndex={pointsMatch(point, position) ? 0 : -1}
                        aria-pressed={pointsMatch(point, position)}
                        aria-label={['Tile ' + number, name, ...labels].join(', ')}
                        onKeyDown={event => moveTileSelection(event, position)}
                        onClick={() => setSelectedTile(position)}>
                        <span className={styles.tileNumber}>{number}</span>
                        <span className={styles.tileName}>{name === 'Void' ? '·' : name}</span>
                        {labels.length > 0 && <span className={styles.tileMarkers}>{labels.join(' / ')}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
              {!isOverworld && (
                <footer className={styles.mapFooter}>
                  <button type="button" onClick={() => chooseMap(active.overworld.id)}>Back to overworld</button>
                  <button type="button" className={styles.danger} onClick={removeInterior}>Delete interior</button>
                </footer>
              )}
            </section>

            <section className={styles.panel} aria-labelledby={controlId + 'tile'}>
              <h2 id={controlId + 'tile'}>Tile {tileNumber(map, point)} · {tileName(tile)}</h2>
              <fieldset className={styles.detailsSection}>
                <legend>Ground</legend>
                <label>
                  Tile type
                  <select value={tile.terrain ? 'terrain' : tile.site !== undefined ? 'site' : 'void'} onChange={event => {
                    const value = event.target.value;
                    if (value === 'terrain') changeTile({ site: undefined, terrain: { name: 'New terrain', description: '' } });
                    else changeTile({ terrain: undefined, site: value === 'site' ? 'Road' : undefined });
                  }}>
                    <option value="void">Void</option>
                    <option value="site">Site or generic terrain</option>
                    <option value="terrain">Custom terrain</option>
                  </select>
                </label>
                {tile.site !== undefined && (
                  <label>
                    Site name
                    <input list={controlId + 'sites'} value={tile.site}
                      onChange={event => changeTile({ site: event.target.value })} />
                  </label>
                )}
                {tile.terrain && (
                  <>
                    <label>
                      Terrain name
                      <input value={tile.terrain.name} onChange={event => changeTile({ terrain: { ...tile.terrain!, name: event.target.value } })} />
                    </label>
                    <label>
                      Description
                      <textarea rows={2} value={tile.terrain.description} onChange={event => changeTile({ terrain: { ...tile.terrain!, description: event.target.value } })} />
                    </label>
                    <label>
                      Threshold while occupied
                      <select value={tile.terrain.element ?? ''} onChange={event =>
                        changeTile({ terrain: { ...tile.terrain!, element: (event.target.value || undefined) as TerrainElement } })}>
                        <option value="">None</option>
                        {ELEMENTS.map(element => <option key={element} value={element}>1 {element}</option>)}
                      </select>
                    </label>
                  </>
                )}
                <div className={styles.buttonRow}>
                  <button type="button" disabled={!siteExists || pointsMatch(map.start, point)} onClick={() => changeMap(current => ({ ...current, start: point }))}>
                    {pointsMatch(map.start, point) ? (isOverworld ? 'Starting tile' : 'Arrival and exit tile') : (isOverworld ? 'Set starting tile' : 'Set arrival and exit')}
                  </button>
                  <button type="button" disabled={!siteExists || pointsMatch(map.respawn, point)} onClick={() => changeMap(current => ({ ...current, respawn: point }))}>
                    {pointsMatch(map.respawn, point) ? 'Revive tile' : 'Set revive tile'}
                  </button>
                </div>
              </fieldset>

              {isOverworld && (siteExists || entrance) && (
                <fieldset className={styles.detailsSection}>
                  <legend>Entrance</legend>
                  {entrance ? (
                    <>
                      <label>
                        Interior map
                        <select value={entrance.interiorId} onChange={event => changeEntrance({ interiorId: event.target.value })}>
                          {freeInteriors.map(interior => <option key={interior.id} value={interior.id}>{interior.name}</option>)}
                        </select>
                      </label>
                      <PrerequisiteField steps={active.quests} value={entrance.requiresQuest}
                        onChange={requiresQuest => changeEntrance({ requiresQuest })} />
                      <div className={styles.buttonRow}>
                        <button type="button" onClick={() => chooseMap(entrance.interiorId)}>Edit interior</button>
                        <button type="button" onClick={() => changeProject(project => ({
                          ...project, entrances: project.entrances.filter(link => !pointsMatch(link, point)),
                        }))}>Unlink entrance</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={createInterior}>Make enterable</button>
                      {freeInteriors.length > 0 && (
                        <label>
                          Link an existing interior
                          <select value="" onChange={event => addEntrance(event.target.value)}>
                            <option value="">Choose an interior</option>
                            {freeInteriors.map(interior => <option key={interior.id} value={interior.id}>{interior.name}</option>)}
                          </select>
                        </label>
                      )}
                    </>
                  )}
                </fieldset>
              )}
              {(siteExists || !!tile.enemies?.length || !!tile.loot?.length) && (
                <div key={active.id + ':' + map.id + ':' + pointKey} className={styles.tileResources}>
                  <CardListEditor title="Enemies" cardLabel="Enemy card" list={controlId + 'enemies'} values={tile.enemies ?? []}
                    onChange={enemies => changeTile({ enemies })} />
                  <CardListEditor title="Loot" cardLabel="Loot card" list={controlId + 'loot'} values={tile.loot ?? []}
                    onChange={loot => changeTile({ loot })} />
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className={styles.questLayout}>
            <section className={styles.panel} aria-labelledby={controlId + 'quests'}>
              <div className={styles.panelHeading}>
                <h2 id={controlId + 'quests'}>Quests</h2>
                <button type="button" onClick={addQuest}>Add quest</button>
              </div>
              {active.quests.length === 0 && <p>Add a quest to give players something to do in your realm.</p>}
              <ul className={styles.questList}>
                {active.quests.map(step => (
                  <li key={step.id}><button type="button" aria-pressed={step.id === selectedQuest?.id}
                    onClick={() => setSelectedQuestId(step.id)}>{step.title || 'Untitled quest'}</button></li>
                ))}
              </ul>
            </section>
            {selectedQuest && (
              <section className={styles.panel} aria-labelledby={controlId + 'quest'}>
                <h2 id={controlId + 'quest'}>{selectedQuest.title || 'Untitled quest'}</h2>
                <div className={styles.twoFields}>
                  <label>
                    Quest title
                    <input value={selectedQuest.title} onChange={event => changeStep({ title: event.target.value })} />
                  </label>
                  <label>
                    Quest giver’s name
                    <input value={selectedQuest.npc} onChange={event => changeStep({ npc: event.target.value })} />
                  </label>
                </div>
                <LocationFields label="Quest giver" maps={maps} location={selectedQuest.giver} onChange={giver => changeStep({ giver })} />
                <PrerequisiteField steps={active.quests.filter(step => step.id !== selectedQuest.id)} value={selectedQuest.requires}
                  onChange={requires => changeStep({ requires })} />
                <div className={styles.twoFields}>
                  <label>
                    Offer dialogue
                    <textarea rows={4} value={selectedQuest.offer} onChange={event => changeStep({ offer: event.target.value })} />
                  </label>
                  <label>
                    Turn-in dialogue
                    <textarea rows={4} value={selectedQuest.thanks} onChange={event => changeStep({ thanks: event.target.value })} />
                  </label>
                </div>
                <section className={styles.objectives} aria-label="Quest objectives">
                  <div className={styles.panelHeading}>
                    <h3>Objectives</h3>
                    <button type="button" onClick={addObjective}>Add objective</button>
                  </div>
                  {selectedQuest.objectives.map((objective, index) => (
                    <fieldset key={objective.id} className={styles.detailsSection}>
                      <legend>Objective {index + 1}</legend>
                      <label>
                        Objective type
                        <select value={objective.kind} onChange={event => changeObjective(objective, {
                          kind: event.target.value as QuestDraftObjective['kind'], cardName: undefined,
                        })}>
                          <option value="visit">Visit a site</option>
                          <option value="defeat">Defeat an enemy</option>
                          <option value="retrieve">Retrieve a card</option>
                        </select>
                      </label>
                      <LocationFields label="Objective" maps={maps} location={objective}
                        onChange={location => changeObjective(objective, location)} />
                      {objective.kind !== 'visit' && (
                        <label>
                          {objective.kind === 'defeat' ? 'Enemy card' : 'Card to retrieve'}
                          <input list={controlId + (objective.kind === 'defeat' ? 'enemies' : 'loot')} value={objective.cardName ?? ''}
                            onChange={event => changeObjective(objective, { cardName: event.target.value })} />
                        </label>
                      )}
                      <button type="button" aria-label={'Remove objective ' + (index + 1)}
                        onClick={() => changeStep({ objectives: selectedQuest.objectives.filter(entry => entry.id !== objective.id) })}>
                        Remove objective
                      </button>
                    </fieldset>
                  ))}
                </section>
                <div className={styles.twoFields}>
                  <label>
                    Essence reward
                    <input type="number" min={0} max={10000} value={selectedQuest.rewardEssence}
                      onChange={event => changeStep({ rewardEssence: Number(event.target.value) })} />
                  </label>
                  <label>
                    Card reward (optional)
                    <input list={controlId + 'rewards'} value={selectedQuest.rewardCard ?? ''}
                      onChange={event => changeStep({ rewardCard: event.target.value || undefined })} />
                  </label>
                </div>
                <button type="button" className={styles.danger} onClick={removeQuest}>Delete quest</button>
              </section>
            )}
          </div>
        )}
      </div>
      <datalist id={controlId + 'sites'}>{siteNames.map(name => <option key={name} value={name} />)}</datalist>
      <datalist id={controlId + 'enemies'}>{enemyNames.map(name => <option key={name} value={name} />)}</datalist>
      <datalist id={controlId + 'loot'}>{lootNames.map(name => <option key={name} value={name} />)}</datalist>
      <datalist id={controlId + 'rewards'}>{rewardNames.map(name => <option key={name} value={name} />)}</datalist>
    </main>
  );
}
