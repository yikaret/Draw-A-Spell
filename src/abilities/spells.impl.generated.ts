/**
 * Generated spell implementations (initial set).
 * No UI components. No imports from App.tsx to avoid circular deps.
 * We call the helpers injected by App via `provideSpellHostHelpers`.
 *
 * Spells:
 *  - LIGHTNING_BOLT: 3 dmg to a unit at clicked tile (current viewRegion)
 *  - EARTHQUAKE: optional 2×2 site permutation, then forced burrowing
 *  - BROWSE: castBrowse(g, pid, 7, 1)
 */

import type { AbilityCtx } from './avatars';
import { registerSpells, getSpellHostHelpers, type SwapLocation } from './spells';
import { applyShrinkEffect } from './shrink';
import { releaseAuraSourceCard } from '../aura.helpers';
import { collectDamageGrid, MAJOR_EXPLOSION_DAMAGE_GRID } from '../rules/locationDamage';

/* -----------------------------------------------------------------------------
   Tiny local helpers (fallbacks when host doesn’t provide them).
   We prefer host helpers from App.tsx if available; otherwise mirror the
   structure of your state for compatibility without importing App.tsx.
----------------------------------------------------------------------------- */
// === [ADD] tiny helpers (top-of-file, after imports) =========================
function _rngId(): string { return Math.random().toString(36).slice(2, 9); }
function _pushLog(state: unknown, text: string): void {
  const s = state as { log?: string[] };
  if (s && Array.isArray(s.log)) s.log.unshift(text);
}
function _inside(g: any, x: number, y: number): boolean { return x >= 0 && y >= 0 && x < g.width && y < g.height; }
// Clicks identify a location, not the first card in the DOM. At a crowded
// location the caster chooses a physical unit, and a cancelled choice is not a cast.
async function chooseMagicUnit(ctx:AbilityCtx,title:string,options:readonly any[]):Promise<any|null>{
  if(options.length<2)return options[0]??null;
  const locations=options.map(u=>({id:u.id,x:u.x,y:u.y,region:u.region,player:u.player}));
  const labels=getSpellHostHelpers()?.unitTargetLabels?.(ctx.state,options)??options.map(u=>`${u.name} (P${u.player})`);
  const idx=await _selectOneIndexLocal(ctx.state,ctx.pid,title,'Choose a unit.',labels,{allowCancel:true,cancelLabel:'Cancel'});
  if(idx==null || !options[idx])return null;
  const chosen=locations[idx],live=_findUnitById(ctx.state,chosen.id);
  return live && live.x===chosen.x&&live.y===chosen.y&&live.region===chosen.region&&live.player===chosen.player?live:null;
}
function _tapUnit(g: any, unit: any): void {
  const tap = getSpellHostHelpers()?.tapUnitInRealm;
  if (tap) tap(g, unit); else unit.tapped = true;
}
function _cellOf(g: any, x: number, y: number) { return g.board[y][x]; }
function _unitsAtTileInRegion(g: any, x: number, y: number, region: any) {
  const cell = _cellOf(g, x, y);
  const out = (cell?.units ?? []).filter((u: any) => u.region === region && u.x === x && u.y === y);
  const index: Map<string, Set<any>> | undefined = g._multiTileIndex;
  if (index) {
    const bucket = index.get(`${x},${y},${region}`);
    if (bucket) {
      for (const unit of bucket) {
        if (!out.some((existing: any) => existing === unit)) out.push(unit);
      }
    }
  }
  return out;
}
function _regionAllowedForUnitAtCell(g: any, u: any, region: any, cell: any, x: number, y: number): boolean {
  if (!cell) return false;
  if (getSpellHostHelpers()?.avatarQuestBlocksDepth?.(g, u, region)) return false;
  const site = cell.site;
  const waterbound =
    u?._waterbound === true ||
    u?._srcCard?._waterbound === true ||
    /\bwaterbound\b/i.test(String(u?.text ?? '')) ||
    /\bwaterbound\b/i.test(String(u?._srcCard?.text ?? ''));
  if (u.kind === 'Avatar') return region === 'surface' && !!site && !site.rubble;
  const water = isSiteWaterLocal(g, site, x, y);
  if (region === 'surface') return !!site && !site.rubble && (!waterbound || water);
  if (region === 'void') return !!u.voidwalk && !cell.site;
  if (region === 'underground') return !!u.burrowing && !!site && !water;
  if (region === 'underwater') return !!u.submerge && !!site && water;
  return false;
}
function _nearbyLocations(g: any, u: any): Array<{ x: number; y: number; region: any }> {
  const curR = u.region;
  const dirs: Array<[number, number]> = [[1,0],[-1,0],[0,1],[0,-1]];
  const diag: Array<[number, number]> = [[1,1],[1,-1],[-1,1],[-1,-1]];
  const steps: Array<[number, number]> = [...dirs, ...((u.airborne && curR === 'surface') ? diag : [])];
  const out: Array<{ x: number; y: number; region: any }> = [];
  for (const [dx, dy] of steps) {
    const nx = u.x + dx;
    const ny = u.y + dy;
    if (!_inside(g, nx, ny)) continue;
    const cell = _cellOf(g, nx, ny);
    if (_regionAllowedForUnitAtCell(g, u, curR, cell, nx, ny)) out.push({ x: nx, y: ny, region: curR });
  }
  return out;
}
function _ensureMultiTileLocations(u: any): Array<{ x: number; y: number; region: any }> {
  if (!Array.isArray(u._multiTileLocations)) u._multiTileLocations = [];
  return u._multiTileLocations;
}
function _clearMultiTileIndex(g: any, unit: any): void {
  const index: Map<string, Set<any>> | undefined = g._multiTileIndex;
  if (!index) return;
  for (const [key, set] of Array.from(index.entries())) {
    if (set.delete(unit) && set.size === 0) index.delete(key);
  }
  for (const row of g.board || []) {
    for (const cell of row || []) {
      if (cell?.units?.length > 0) {
        cell.units = cell.units.filter((u: any) => u !== unit);
      }
    }
  }
}
function _syncMultiTileIndex(g: any, unit: any): void {
  const tiles: Array<{ x: number; y: number; region: any }> | undefined = unit._multiTileLocations;
  if (!Array.isArray(tiles)) {
    _clearMultiTileIndex(g, unit);
    return;
  }
  const index: Map<string, Set<any>> = g._multiTileIndex ?? (g._multiTileIndex = new Map());
  _clearMultiTileIndex(g, unit);
  for (const tile of tiles) {
    if (!_inside(g, tile.x, tile.y)) continue;
    const key = `${tile.x},${tile.y},${tile.region}`;
    const bucket = index.get(key) ?? new Set<any>();
    bucket.add(unit);
    index.set(key, bucket);
    const cell = _cellOf(g, tile.x, tile.y);
    if (!cell.units) cell.units = [];
    if (!cell.units.some((u: any) => u === unit)) cell.units.push(unit);
  }
}
function _moveUnitTo(g: any, u: any, x: number, y: number, region: any, opts: { teleport?: boolean } = {}): boolean {
  const hostMoveUnitTo = getSpellHostHelpers()?.moveUnitTo;
  if (hostMoveUnitTo) {
    return hostMoveUnitTo(g, u, x, y, region, opts);
  }
  const prev = _cellOf(g, u.x, u.y);
  if (prev?.units) prev.units = prev.units.filter((v: any) => v.id !== u.id);
  const owner = u?.player;
  const source = (g as any)._forceMoveSourcePid ?? owner;
  if (owner != null && source != null && owner !== source && _oldSaltAnchorsUnitLocal(g, u)) {
    _pushLog(g, `${u.name ?? 'The minion'} refuses to budge while the Old Salt Anchorman stands nearby.`);
    if (prev?.units) prev.units.push(u);
    return false;
  }
  u.x = x; u.y = y; u.region = region;
  const next = _cellOf(g, x, y); (next.units ??= []).push(u);
  if (u?.id && Array.isArray(g.artifacts)) {
    for (const art of g.artifacts) {
      if (art.carriedBy === u.id) {
        art.x = x;
        art.y = y;
        art.region = region;
      }
    }
  }
  if (u && u._tringhConstrictee) {
    u._tringhConstrictee.x = x;
    u._tringhConstrictee.y = y;
    u._tringhConstrictee.region = region;
  }
  let multiChanged = false;
  if (u && typeof u.name === 'string' && /^(?:Megamoeba)$/i.test(u.name)) {
    const tiles = _ensureMultiTileLocations(u);
    if (!tiles.some((t: any) => t.x === x && t.y === y && t.region === region)) {
      tiles.push({ x, y, region });
    } else {
      for (const t of tiles) if (t.x === x && t.y === y) t.region = region;
    }
    multiChanged = true;
  }
  if (u?.size2x2) {
    const tiles = _ensureMultiTileLocations(u);
    tiles.length = 0;
    const variants = [
      { x, y, region },
      { x: x + 1, y, region },
      { x, y: y + 1, region },
      { x: x + 1, y: y + 1, region },
    ];
    for (const tile of variants) {
      if (_inside(g, tile.x, tile.y)) tiles.push(tile);
    }
    multiChanged = true;
  }
  if (multiChanged) _syncMultiTileIndex(g, u);
  return true;
}
function _findUnitById(g: any, id: string): any | null {
  if (!id) return null;
  for (const row of g.board || []) {
    for (const cell of row || []) {
      if (!cell?.units) continue;
      for (const unit of cell.units) {
        if ((unit as any)?.id === id) return unit;
      }
    }
  }
  return null;
}
function _oldSaltAnchorsUnitLocal(g: any, unit: any): boolean {
  const owner = unit?.player;
  if (owner == null) return false;
  const region = ((unit?.region ?? 'surface') as any);
  const ux = unit?.x;
  const uy = unit?.y;
  if (!Number.isFinite(ux) || !Number.isFinite(uy)) return false;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = ux + dx;
    const ny = uy + dy;
    if (!_inside(g, nx, ny)) continue;
    const cell = _cellOf(g, nx, ny);
    for (const other of cell?.units ?? []) {
      if (other?.player !== owner) continue;
      if (!/^Old Salt Anchorman$/i.test(other?.name ?? '')) continue;
      const r = (other?.region ?? 'surface');
      if (r !== region) continue;
      return true;
    }
  }
  return false;
}
function _drawFromSpellbook(g: any, pid: any, n = 1): number {
  const helpers = getSpellHostHelpers();
  if (helpers?.drawFromDeck) return helpers.drawFromDeck(g, pid, 'spells', n);
  let taken = 0;
  for (let i = 0; i < n; i++) {
    const card = g.decks?.[pid]?.spellbook?.shift?.();
    if (!card) break;
    const hands = card.kind === 'Site' ? g.handAtlas : g.handSpells;
    const hand = hands[pid] ?? (hands[pid] = []);
    hand.push(card);
    taken++;
  }
  if (taken > 0 && helpers?.requestGameSync) helpers.requestGameSync();
  return taken;
}

function _pushSpellToHandLocal(g: any, pid: any, card: any): void {
  if (!card) return;
  const hands = card.kind === 'Site' ? g.handAtlas : g.handSpells;
  const hand = hands[pid] ?? (hands[pid] = []);
  hand.push(card);
  const helpers = getSpellHostHelpers() as any;
  if (helpers?.requestGameSync) helpers.requestGameSync();
}

function _drawFromAtlas(g: any, pid: any, n = 1): number {
  const helpers = getSpellHostHelpers();
  if (helpers?.drawFromDeck) return helpers.drawFromDeck(g, pid, 'atlas', n);
  let taken = 0;
  for (let i = 0; i < n; i++) {
    const card = g.decks?.[pid]?.atlas?.shift?.();
    if (!card) break;
    const hand = g.handAtlas?.[pid] ?? (g.handAtlas[pid] = []);
    hand.push(card);
    taken++;
  }
  if (taken > 0 && helpers?.requestGameSync) helpers.requestGameSync();
  return taken;
}

async function _drawCards(g: any, pid: any, title: string): Promise<number> {
  return (await getSpellHostHelpers()?.drawCards?.(g, pid, 1, title)) ?? 0;
}

function _unitHasSubtype(u: any, name: string): boolean {
  if (!u) return false;
  const match = (value: any) =>
    typeof value === 'string' && value.trim().toLowerCase() === name.trim().toLowerCase();
  const list = Array.isArray(u.subTypes) ? u.subTypes : Array.isArray(u?.cardSubTypes) ? u.cardSubTypes : [];
  if (list.some(match)) return true;
  const src = (u as any)._srcCard;
  if (src && Array.isArray(src.subTypes) && src.subTypes.some(match)) return true;
  return false;
}

function _isCpuPlayerLocal(g: any, pid: any): boolean {
  const cpuId = (g?._cpuPlayerId ?? 2);
  if (g?._opponentType === 'cpu' && String(pid) === String(cpuId)) return true;
  if (typeof pid === 'string' && pid.startsWith('cpu')) return true;
  return false;
}

async function _selectOneIndexLocal(
  g: any,
  pid: any,
  title: string,
  message: string,
  options: string[],
  opts?: { allowCancel?: boolean; cancelLabel?: string },
): Promise<number | null> {
  if (_isCpuPlayerLocal(g, pid)) return options.length > 0 ? 0 : null;
  const helpers = getSpellHostHelpers() as any;
  if (typeof helpers?.selectOneForPid === 'function') {
    const choice = await helpers.selectOneForPid(pid, {
      title,
      message,
      options: options.map((label, index) => ({ label, value: index })),
      allowCancel: opts?.allowCancel ?? true,
      cancelLabel: opts?.cancelLabel,
    });
    if (choice == null || choice < 0 || choice >= options.length) return null;
    return choice;
  }
  if (typeof helpers?.selectOne === 'function') {
    const choice = await helpers.selectOne({
      title,
      message,
      options: options.map((label, index) => ({ label, value: index })),
      allowCancel: opts?.allowCancel ?? true,
      cancelLabel: opts?.cancelLabel,
    });
    if (choice == null || choice < 0 || choice >= options.length) return null;
    return choice;
  }
  return null;
}

async function _selectManyIndicesLocal(
  g: any,
  pid: any,
  title: string,
  message: string,
  options: string[],
  opts?: { initialSelected?: number[]; allowEmpty?: boolean; confirmLabel?: string; cancelLabel?: string },
): Promise<number[] | null> {
  if (_isCpuPlayerLocal(g, pid)) {
    const initial = opts?.initialSelected ?? [];
    if (initial.length > 0) return initial;
    if (options.length === 0) return opts?.allowEmpty === false ? null : [];
    return [0];
  }
  const helpers = getSpellHostHelpers() as any;
  if (typeof helpers?.selectMany === 'function') {
    const picked = await helpers.selectMany({
      title,
      message,
      options: options.map((label, index) => ({ label, value: index })),
      initialSelected: opts?.initialSelected,
      allowEmpty: opts?.allowEmpty,
      confirmLabel: opts?.confirmLabel,
      cancelLabel: opts?.cancelLabel,
    });
    if (!picked) return null;
    return picked.filter((value: number) => Number.isFinite(value) && value >= 0 && value < options.length);
  }
  return null;
}

async function _promptTextLocal(
  g: any,
  pid: any,
  title: string,
  message: string,
  defaultValue = '',
  opts?: { placeholder?: string; confirmLabel?: string; cancelLabel?: string; allowEmpty?: boolean },
): Promise<string | null> {
  if (_isCpuPlayerLocal(g, pid)) {
    const value = defaultValue ?? '';
    if (opts?.allowEmpty === false && value.trim() === '') return null;
    return value;
  }
  const helpers = getSpellHostHelpers() as any;
  if (typeof helpers?.promptText === 'function') {
    return await helpers.promptText({
      title,
      message,
      defaultValue,
      placeholder: opts?.placeholder,
      confirmLabel: opts?.confirmLabel,
      cancelLabel: opts?.cancelLabel,
      allowEmpty: opts?.allowEmpty,
    });
  }
  return null;
}

async function _promptIntLocal(
  g: any,
  pid: any,
  title: string,
  message: string,
  defaultValue: number,
  opts?: { min?: number; max?: number; allowEmpty?: boolean; confirmLabel?: string; cancelLabel?: string },
): Promise<number | null> {
  const raw = await _promptTextLocal(g, pid, title, message, String(defaultValue), {
    allowEmpty: opts?.allowEmpty ?? false,
    confirmLabel: opts?.confirmLabel,
    cancelLabel: opts?.cancelLabel,
  });
  if (raw == null) return null;
  const parsed = parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return null;
  if (opts?.min != null && parsed < opts.min) return null;
  if (opts?.max != null && parsed > opts.max) return null;
  return parsed;
}

function _isMortalUnit(u: any): boolean {
  return _unitHasSubtype(u, 'Mortal');
}

function _isDemonOrUndead(u: any): boolean {
  return _unitHasSubtype(u, 'Demon') || _unitHasSubtype(u, 'Undead');
}

function _isSpellcasterUnitLocal(g: any, u: any): boolean {
  if (!u) return false;
  if (u.kind === 'Avatar') return true;
  if (u.spellcaster) return true;
  const src = (u as any)._srcCard;
  if (src?.spellcaster) return true;
  if (typeof u.name === 'string' && /spire lich/i.test(u.name)) {
    if (u.region === 'surface') {
      try {
        const cell = cellOfBoard(g, u.x, u.y);
        const siteName = cell?.site?.name ?? '';
        if (/tower/i.test(siteName)) return true;
      } catch {
        /* no-op */
      }
    }
  }
  return false;
}

async function _randomElement<T>(ctx: AbilityCtx, arr: readonly T[], context: string, labels?: string[]): Promise<T | undefined> {
  if (!arr.length) return undefined;
  const idx = await (getSpellHostHelpers()?.chooseRandomOutcome?.(ctx.state, {
    count: arr.length, context, labels, controllerPid: ctx.pid,
  }) ?? Math.floor(Math.random() * arr.length));
  return arr[Math.min(arr.length - 1, Math.max(0, idx))];
}

async function _chooseCardinalDirection(
  g: any,
  pid: any,
  label: string,
  exclude: string[] = [],
): Promise<'N' | 'S' | 'E' | 'W' | null> {
  const allowed: Array<'N' | 'S' | 'E' | 'W'> = (['N', 'S', 'E', 'W'] as const).filter(
    (dir) => !exclude.some((e) => e.toUpperCase() === dir)
  ) as Array<'N' | 'S' | 'E' | 'W'>;
  if (allowed.length === 0) return null;
  const choice = await _selectOneIndexLocal(
    g,
    pid,
    label,
    'Choose a direction.',
    allowed.map((dir) => {
      if (dir === 'N') return 'North';
      if (dir === 'S') return 'South';
      if (dir === 'E') return 'East';
      return 'West';
    }),
    { allowCancel: true, cancelLabel: 'Cancel' },
  );
  if (choice == null) return null;
  return allowed[choice] ?? null;
}

async function _chooseDirectionSetLocal(
  g: any,
  pid: any,
  title: string,
  message: string,
  directions: string[],
): Promise<string | null> {
  if (directions.length === 0) return null;
  const labels = directions.map((dir) => {
    switch (dir) {
      case 'N': return 'North';
      case 'S': return 'South';
      case 'E': return 'East';
      case 'W': return 'West';
      case 'NE': return 'Northeast';
      case 'NW': return 'Northwest';
      case 'SE': return 'Southeast';
      case 'SW': return 'Southwest';
      default: return dir;
    }
  });
  const picked = await _selectOneIndexLocal(g, pid, title, message, labels, {
    allowCancel: true,
    cancelLabel: 'Cancel',
  });
  if (picked == null) return null;
  return directions[picked] ?? null;
}

async function _confirmLocal(
  g: any,
  pid: any,
  title: string,
  message: string,
  opts?: { confirmLabel?: string; cancelLabel?: string },
): Promise<boolean> {
  if (_isCpuPlayerLocal(g, pid)) return true;
  const picked = await _selectOneIndexLocal(
    g,
    pid,
    title,
    message,
    [opts?.confirmLabel ?? 'Confirm', opts?.cancelLabel ?? 'Cancel'],
    { allowCancel: true, cancelLabel: opts?.cancelLabel ?? 'Cancel' },
  );
  return picked === 0;
}


function _chebyshev(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function _adjacentCoords(g: any, x: number, y: number): [number, number][] {
  const host = getSpellHostHelpers()?.adjacentCoords;
  if (host) return host(g, x, y);
  return ([[x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as [number, number][])
    .filter(([tx, ty]) => _inside(g, tx, ty));
}

function _adjacentUnits(g: any, x: number, y: number, region: any): any[] {
  const units = _adjacentCoords(g, x, y).flatMap(([tx, ty]) => unitsAtTileInRegion(g, tx, ty, region));
  return [...new Map(units.map(unit => [unit.id, unit])).values()];
}

function _cloneDeep<T>(value: T): T {
  if (typeof (globalThis as any).structuredClone === 'function') {
    return (globalThis as any).structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function _shuffleInPlace(arr: any[], _context?: string): void {
  // Shuffling is not a printed random outcome; decks never use the chooser.
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function findCaster(g: any, pid: any): any {
  const last = (g as any)._lastCasterId;
  if (last) {
    const unit = g.board?.flat?.().flatMap((c: any) => c.units || []).find((u: any) => u.id === last);
    if (unit) return unit;
  }
  return g.avatars?.[pid];
}

function removeAuraFromBoard(g: any, auraId: string): void {
  for (let y = 0; y < g.height; y++) {
    for (let x = 0; x < g.width; x++) {
      const cell = g.board?.[y]?.[x];
      if (!cell?.auraIds) continue;
      if (cell.auraIds.includes(auraId)) {
        cell.auraIds = cell.auraIds.filter((id: string) => id !== auraId);
      }
    }
  }
}

function artifactCarriedBy(g: any, unit: any, name: string): any | null {
  const id = unit?.id;
  if (!id) return null;
  return (g.artifacts || []).find((a: any) => a.carriedBy === id && a.name === name) || null;
}

function unitHasLethalLocal(g: any, unit: any): boolean {
  return !!unit?.lethal || !!artifactCarriedBy(g, unit, 'Poisonous Dagger');
}

function ignoreStealthLocal(g: any, unit: any): boolean {
  return getSpellHostHelpers()?.canSeeStealth?.(g, unit) ?? !!artifactCarriedBy(g, unit, 'Truesight Crossbow');
}

function lethalAmountLocal(g: any, source: any, target: any, base: number): number {
  if (!unitHasLethalLocal(g, source)) return base;
  const threshold = Math.max(1, target?.def ?? target?.power ?? 1);
  return Math.max(base, threshold);
}

function unitThresholdHPPlus(g: any, unit: any): number {
  const h = getSpellHostHelpers() as any;
  if (h && typeof h.unitThresholdHPPlus === 'function') return h.unitThresholdHPPlus(g, unit);
  if (!unit) return 1;
  const temp = (unit as any)._tempPowerBonus ?? 0;
  if (unit.kind === 'Avatar') {
    const base = typeof unit.power === 'number' ? unit.power : 0;
    return Math.max(1, base + temp);
  }
  let base = typeof unit.def === 'number' ? unit.def : typeof unit.power === 'number' ? unit.power : 1;
  if (typeof unit.name === 'string' && /spire lich/i.test(unit.name)) {
    try {
      const cell = cellOfBoard(g, unit.x, unit.y);
      const siteName = cell?.site?.name ?? '';
      if (/tower/i.test(siteName)) base += 2;
    } catch {
      /* ignore */
    }
  }
  return Math.max(1, base + temp);
}


function unitsAtTileInRegion(g: any, x: number, y: number, region: any): any[] {
  const h = getSpellHostHelpers() as any;
  if (h && typeof h.unitArrayAtRegion === 'function') return h.unitArrayAtRegion(g, x, y, region);
  const cell = g.board?.[y]?.[x];
  if (!cell) return [];
  return cell.units.filter((u: any) => u.x === x && u.y === y && u.region === region);
}

function _forceDropArtifacts(g: any, unit: any): number {
  if (!unit || !unit.id) return 0;
  const helpers = getSpellHostHelpers();
  if (helpers?.forceDropArtifacts) return helpers.forceDropArtifacts(g, unit);
  const cell = cellOfBoard(g, unit.x, unit.y);
  if (!cell) return 0;
  let dropped = 0;
  for (const art of g.artifacts ?? []) {
    if (!art || art.carriedBy !== unit.id) continue;
    art.carriedBy = null;
    art.x = unit.x;
    art.y = unit.y;
    art.region = unit.region ?? 'surface';
    if (!Array.isArray(cell.artifacts)) cell.artifacts = [];
    if (!cell.artifacts.some((a: any) => a?.id === art.id)) cell.artifacts.push(art);
    dropped += 1;
  }
  if (Array.isArray((unit as any).carrying)) {
    (unit as any).carrying = (unit as any).carrying.filter((id: string) => {
      const art = (g.artifacts ?? []).find((a: any) => a.id === id);
      return art && art.carriedBy === unit.id;
    });
  }
  if (helpers?.refreshUnitArtifactPassives) {
    try { helpers.refreshUnitArtifactPassives(g, unit); } catch { /* ignore */ }
  }
  return dropped;
}

function _unitRarity(unit: any): string {
  const raw = (unit?.rarity ?? (unit as any)?._srcCard?.rarity ?? '').toString();
  return raw.trim().toLowerCase();
}

function _opponentPid(g: any, pid: any): any {
  const keys = Object.keys(g?.avatars ?? {})
    .map((k) => Number(k))
    .filter((n) => n !== pid);
  if (keys.length > 0) return keys[0];
  return pid === 1 ? 2 : 1;
}

function _currentTurnNumber(g: any): number {
  return typeof g?.turnNumber === 'number' ? g.turnNumber : 0;
}

function _tokenFromCard(card: any, pid: any, x: number, y: number, region: any): any {
  const token: any = {
    id: _rngId(),
    kind: 'Token',
    name: card.name,
    element: card.element ?? card.elements?.[0] ?? 'Earth',
    player: pid,
    x,
    y,
    region,
    tapped: false,
    power: card.power ?? card.atk ?? card.def ?? 0,
    atk: card.atk,
    def: card.def,
    airborne: card.airborne,
    burrowing: card.burrowing,
    submerge: card.submerge,
    voidwalk: card.voidwalk,
    movementPlus: card.movementPlus,
    ranged: card.ranged,
    stealth: card.stealth,
    lethal: card.lethal,
    spellcaster: (card as any).spellcaster,
    provides: (card as any).provides ? [...(card as any).provides] : undefined,
    providesGeneric: (card as any).providesGeneric,
    carrying: [],
    summonedThisTurn: true,
    damage: 0,
    image: card.image,
    subTypes: (card as any).subTypes ? [...(card as any).subTypes] : undefined,
    size2x2: (card as any).size2x2 ? true : undefined,
  };
  token._srcCard = card;
  return token;
}
function _canGainStealth(unit: any): boolean {
  if (!unit) return false;
  if (unit.kind === 'Avatar') return false;
  return !((unit as any)._permanentStealthLoss);
}
function _grantStealth(g: any, unit: any): boolean {
  const helpers = getSpellHostHelpers() as any;
  if (helpers?.grantUnitStealth) return !!helpers.grantUnitStealth(g, unit);
  if (!_canGainStealth(unit)) return false;
  const hadStealth = !!unit?.stealth;
  unit._stealthGranted = true;
  unit._stealthBroken = false;
  unit.stealth = true;
  return !hadStealth;
}
function _clearStealth(g: any, unit: any, opts?: { permanent?: boolean; preserveGrant?: boolean }): boolean {
  const helpers = getSpellHostHelpers() as any;
  if (helpers?.clearUnitStealth) return !!helpers.clearUnitStealth(g, unit, opts);
  if (!unit || unit.kind === 'Avatar') return false;
  const hadStealth = !!unit.stealth;
  if (!opts?.preserveGrant) unit._stealthGranted = false;
  unit._stealthBroken = true;
  if (opts?.permanent) unit._permanentStealthLoss = true;
  unit.stealth = false;
  const infiltrate = unit._infiltrate;
  if (infiltrate?.originalPid != null) {
    if(!getSpellHostHelpers()?.updateUnitControlGrant?.(g,unit,null,'infiltrate'))unit.player = infiltrate.originalPid;
    delete unit._infiltrate;
  }
  return hadStealth;
}
function insideBoard(g: any, x: number, y: number): boolean {
  const h = getSpellHostHelpers() as any;
  if (h && typeof h.inside === 'function') return h.inside(g, x, y);
  return x >= 0 && y >= 0 && x < g.width && y < g.height;
}
function cellOfBoard(g: any, x: number, y: number): any {
  const h = getSpellHostHelpers() as any;
  if (h && typeof h.cellOf === 'function') return h.cellOf(g, x, y);
  return g.board[y][x];
}
function siteAtSpellTarget(g: any, pid: any, x: number, y: number, materialize = false): any {
  const cell = cellOfBoard(g, x, y);
  if (cell?.site) return cell.site;
  const helpers = getSpellHostHelpers() as any;
  if (helpers && typeof helpers.resolveAdventureTargetSite === 'function') {
    return helpers.resolveAdventureTargetSite(g, pid, x, y, materialize);
  }
  return null;
}
export const PLAGUE_OF_FROGS_LOCATION_MESSAGE = 'Plague of Frogs needs a surface or underwater location at a site.';

/** This is a summoning location, not a target that must share the caster's region. */
export function canChoosePlagueOfFrogsLocation(g: any, pid: any, x: number, y: number, region: SwapLocation['region']): boolean {
  if ((region !== 'surface' && region !== 'underwater') || !insideBoard(g, x, y)) return false;
  const site = siteAtSpellTarget(g, pid, x, y);
  return !!site && (region === 'surface' ||
    (getSpellHostHelpers()?.isSiteWater?.(g, site, x, y) ?? !!site.isWater));
}
function damage(g: any, u: any, amount: number, opts?: { sourceElement?: string; sourceUnit?: any; sourceMagic?: boolean; isRangedStrike?: boolean; lethal?: boolean }): void {
  const h = getSpellHostHelpers() as any;
  if (h && typeof h.damageUnit === 'function') { h.damageUnit(g, u, amount, opts); return; }
  // Very small fallback (engine will supply real damageUnit via host).
  u.damage = (u.damage ?? 0) + amount;
  (g.log || []).unshift?.(`${u.name} takes ${amount} damage.`);
}
function neighbors8(g: any, x: number, y: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  const out: Array<[number, number]> = [];
  for (const [dx,dy] of pts) {
    const nx = x + dx;
    const ny = y + dy;
    if (insideBoard(g, nx, ny)) out.push([nx, ny]);
  }
  return out;
}
function pushLog(state: unknown, text: string): void {
  const s = state as { log?: string[] };
  if (s && Array.isArray(s.log)) s.log.unshift(text);
}

function _meteorHitTile(
  g: any,
  pid: any,
  x: number,
  y: number,
  region: any,
  damageAmount: number,
  enemiesOnly: boolean
): number {
  if (!insideBoard(g, x, y)) return 0;
  const units = unitsAtTileInRegion(g, x, y, region).filter((unit: any) => {
    if (enemiesOnly) return unit.player !== pid;
    return true;
  });
  for (const unit of units) {
    damage(g, unit, damageAmount, { sourceElement: 'Fire' });
  }
  return units.length;
}

function _meteorShowerStage(
  g: any,
  pid: any,
  stage: number,
  x: number,
  y: number,
  region: any
): number {
  if (stage <= 1) {
    const centre = _meteorHitTile(g, pid, x, y, region, 7, false);
    const orthDirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let orthHits = 0;
    for (const [dx, dy] of orthDirs) {
      orthHits += _meteorHitTile(g, pid, x + dx, y + dy, region, 5, false);
    }
    const diagDirs: Array<[number, number]> = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    let diagHits = 0;
    for (const [dx, dy] of diagDirs) {
      diagHits += _meteorHitTile(g, pid, x + dx, y + dy, region, 3, false);
    }
    const total = centre + orthHits + diagHits;
    g.log.unshift(
      `Meteor Shower impact #1 devastates (${x + 1}, ${y + 1}) — ${total} unit(s) scorched.`
    );
    g.log.unshift('Meteor Shower — choose the second impact site.');
    return 2;
  }

  if (stage === 2) {
    const centre = _meteorHitTile(g, pid, x, y, region, 4, false);
    const orthDirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let orthHits = 0;
    for (const [dx, dy] of orthDirs) {
      orthHits += _meteorHitTile(g, pid, x + dx, y + dy, region, 2, false);
    }
    const total = centre + orthHits;
    g.log.unshift(
      `Meteor Shower impact #2 batters (${x + 1}, ${y + 1}) — ${total} unit(s) are blasted.`
    );
    g.log.unshift('Meteor Shower — choose the final impact site.');
    return 3;
  }

  const hits = _meteorHitTile(g, pid, x, y, region, 3, false);
  g.log.unshift(
    `Meteor Shower finale obliterates ${hits} unit(s) at (${x + 1}, ${y + 1}).`
  );
  return 0;
}

function tilesOfAura2x2Local(g: any, anchor: { x: number; y: number }): Array<{ x: number; y: number }> {
  const { x, y } = anchor;
  const pts: Array<{ x: number; y: number }> = [];
  if (x >= 0 && y >= 0 && x + 1 < g.width && y + 1 < g.height) {
    pts.push({ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 });
  }
  return pts;
}

function siteUnderDroughtLocal(g: any, x: number, y: number): boolean {
  return Array.isArray(g.auras) && g.auras.some(
    (a: any) =>
      a?.effect?.drought &&
      tilesOfAura2x2Local(g, a.anchor ?? { x: -1, y: -1 }).some((t) => t.x === x && t.y === y)
  );
}

function isSiteWaterLocal(g: any, site: any, x: number, y: number): boolean {
  const helpers = getSpellHostHelpers() as any;
  if (typeof helpers?.isSiteWater === 'function') {
    return !!helpers.isSiteWater(g, site, x, y);
  }
  if (!site) return false;
  if (!site.isWater && !site.elements?.includes('Water') && !Object.keys(site.avatarFloodSources ?? {}).length) return false;
  if (siteUnderDroughtLocal(g, x, y)) return false;
  return true;
}

function burrowUnitLocal(g: any, unit: any, cell: any): boolean {
  const ux = typeof unit.x === 'number' ? unit.x : (unit as any).x;
  const uy = typeof unit.y === 'number' ? unit.y : (unit as any).y;
  if (ux == null || uy == null) return false;
  if (!_regionAllowedForUnitAtCell(g, unit, 'underground', cell, ux, uy)) return false;
  _moveUnitTo(g, unit, ux, uy, 'underground');
  _tapUnit(g, unit);
  if (unit.kind !== 'Avatar') unit.interactedThisTurn = true;
  return true;
}

function burrowArtifactLocal(art: any): boolean {
  if (!art) return false;
  art.region = 'underground';
  return true;
}

function killUnitForRegionLocal(
  g: any,
  unit: any,
  region: 'underground' | 'underwater' | 'void',
  reason?: string
): void {
  const name = unit?.name ?? 'The unit';
  const descriptor = region === 'underwater' ? 'underwater' : region === 'underground' ? 'underground' : 'in the void';
  pushLog(g, reason ?? `${name} cannot survive ${descriptor} and dies.`);
  const element = region === 'underwater' ? 'Water' : region === 'underground' ? 'Earth' : undefined;
  damage(g, unit, 999, element ? { sourceElement: element } : undefined);
  const helpers = getSpellHostHelpers() as any;
  if (helpers?.requestGameSync) helpers.requestGameSync();
}

function forceBurrowUnitLocal(
  g: any,
  unit: any,
  cell: any,
  reason?: string
): boolean {
  if (getSpellHostHelpers()?.unitOccupiesRegionsSafely?.(g, unit)) return true;
  if (burrowUnitLocal(g, unit, cell)) return true;
  killUnitForRegionLocal(g, unit, 'underground', reason);
  return false;
}

function forceSubmergeUnitLocal(
  g: any,
  unit: any,
  x: number,
  y: number,
  cell: any,
  reason?: string
): boolean {
  const engineSubmerge = getSpellHostHelpers()?.forceSubmergeUnit;
  if (engineSubmerge) return engineSubmerge(g, unit);
  if (getSpellHostHelpers()?.unitOccupiesRegionsSafely?.(g, unit)) return true;
  if (_regionAllowedForUnitAtCell(g, unit, 'underwater', cell, x, y)) {
    if (!_moveUnitTo(g, unit, x, y, 'underwater')) return false;
    if (Array.isArray(unit._multiTileLocations)) {
      for (const tile of unit._multiTileLocations) tile.region = 'underwater';
      _syncMultiTileIndex(g, unit);
    }
    return true;
  }
  killUnitForRegionLocal(g, unit, 'underwater', reason);
  return false;
}

function cloneCardForHandLocal(card: any): any {
  const copy = _cloneDeep(card);
  if (copy && (copy as any).id !== undefined) (copy as any).id = _rngId();
  else if (copy) (copy as any).id = _rngId();
  return copy;
}

function releaseCarriedMinionsLocal(g: any, carrier: any, cell: any): void {
  const carried = carrier?._carriedMinions;
  if (!Array.isArray(carried) || carried.length === 0) return;
  for (const minion of carried) {
    if (!minion) continue;
    delete minion.carriedBy;
    const x = typeof carrier.x === 'number' ? carrier.x : (carrier as any).x;
    const y = typeof carrier.y === 'number' ? carrier.y : (carrier as any).y;
    const region = carrier.region ?? 'surface';
    if (Number.isFinite(x) && Number.isFinite(y)) {
      minion.x = x;
      minion.y = y;
      minion.region = region;
      _tapUnit(g, minion);
      minion.summonedThisTurn = true;
      (cell.units ??= []).push(minion);
      if (Array.isArray(minion._multiTileLocations)) {
        for (const tile of minion._multiTileLocations) tile.region = region;
        _syncMultiTileIndex(g, minion);
      }
    }
  }
  carrier._carriedMinions = [];
}

function releaseSwallowedUnitsLocal(g: any, container: any, cell: any): void {
  const stored = container?._swallowedUnits;
  if (!Array.isArray(stored) || stored.length === 0) return;
  const x = typeof container.x === 'number' ? container.x : (container as any).x;
  const y = typeof container.y === 'number' ? container.y : (container as any).y;
  const region = container.region ?? 'surface';
  for (const captive of stored) {
    if (!captive) continue;
    delete captive._swallowedBy;
    captive.x = x;
    captive.y = y;
    captive.region = region;
    _tapUnit(g, captive);
    captive.summonedThisTurn = true;
    (cell.units ??= []).push(captive);
    if (Array.isArray(captive._multiTileLocations)) {
      for (const tile of captive._multiTileLocations) tile.region = region;
      _syncMultiTileIndex(g, captive);
    }
  }
  container._swallowedUnits = [];
}

function clearConstrictionLinksLocal(g: any, unit: any, cell: any): void {
  if (unit?._tringhConstrictee) {
    const hold = unit._tringhConstrictee;
    const captive = hold?.unit;
    if (captive) {
      delete captive._constrictedBy;
      captive.x = hold.x;
      captive.y = hold.y;
      captive.region = hold.region ?? (unit.region ?? 'surface');
      _tapUnit(g, captive);
      captive.summonedThisTurn = true;
      (cell.units ??= []).push(captive);
      if (Array.isArray(captive._multiTileLocations)) {
        for (const tile of captive._multiTileLocations) tile.region = captive.region;
        _syncMultiTileIndex(g, captive);
      }
    }
    unit._tringhConstrictee = undefined;
  }
  if (unit?._constrictedBy) {
    const constrictor = _findUnitById(g, unit._constrictedBy);
    if (constrictor) constrictor._tringhConstrictee = undefined;
    unit._constrictedBy = undefined;
  }
}

function returnUnitToHandLocal(g: any, unit: any): boolean {
  if (!unit || unit.kind === 'Avatar') return false;
  const owner = unit.player;
  const src = unit._srcCard;
  const ux = typeof unit.x === 'number' ? unit.x : (unit as any).x;
  const uy = typeof unit.y === 'number' ? unit.y : (unit as any).y;
  const region = unit.region ?? 'surface';
  if (!Number.isFinite(ux) || !Number.isFinite(uy)) return false;
  const cell = cellOfBoard(g, ux, uy);

  if (unit.carriedBy) {
    const carrier = _findUnitById(g, unit.carriedBy);
    if (carrier && Array.isArray(carrier.carrying)) {
      carrier.carrying = carrier.carrying.filter((id: string) => id !== unit.id);
    }
  }
  unit.carriedBy = undefined;

  for (const artId of unit.carrying ?? []) {
    const art = (g.artifacts || []).find((a: any) => a.id === artId);
    if (!art) continue;
    art.carriedBy = null;
    art.x = ux;
    art.y = uy;
    art.region = region;
    (cell.artifacts ??= []).push(art);
  }
  unit.carrying = [];

  releaseCarriedMinionsLocal(g, unit, cell);
  releaseSwallowedUnitsLocal(g, unit, cell);
  clearConstrictionLinksLocal(g, unit, cell);

  if (Array.isArray(unit._multiTileLocations)) {
    for (const tile of unit._multiTileLocations) tile.region = region;
  }
  _clearMultiTileIndex(g, unit);
  cell.units = (cell.units || []).filter((u: any) => u.id !== unit.id);

  if (owner == null || !src) return false;
  const hand = g.handSpells?.[owner] ?? (g.handSpells[owner] = []);
  const card = cloneCardForHandLocal(src);
  hand.push(card);
  return true;
}

function returnArtifactToHandLocal(g: any, art: any): boolean {
  if (!art) return false;
  const owner = art.player;
  if (art.carriedBy) {
    const carrier = _findUnitById(g, art.carriedBy);
    if (carrier && Array.isArray(carrier.carrying)) {
      carrier.carrying = carrier.carrying.filter((id: string) => id !== art.id);
      const base = (carrier as any)._artifactBase;
      if (base) {
        carrier.airborne = base.airborne;
        carrier.burrowing = base.burrowing;
        carrier.submerge = base.submerge;
        carrier.voidwalk = base.voidwalk;
        carrier.movementPlus = base.movementPlus;
        carrier.ranged = base.ranged;
        carrier.stealth = base.stealth;
        carrier.lethal = base.lethal;
        carrier.spellcaster = base.spellcaster;
        carrier.charge = base.charge;
        carrier.hasLance = base.hasLance;
        carrier.strikeFirst = base.strikeFirst;
      }
    }
    art.carriedBy = null;
  }

  if (Number.isFinite(art.x) && Number.isFinite(art.y) && insideBoard(g, art.x, art.y)) {
    const cell = cellOfBoard(g, art.x, art.y);
    if (cell?.artifacts) cell.artifacts = cell.artifacts.filter((entry: any) => entry.id !== art.id);
  }

  if (Array.isArray(g.artifacts)) {
    const idx = g.artifacts.findIndex((a: any) => a.id === art.id);
    if (idx >= 0) g.artifacts.splice(idx, 1);
  }

  if (owner == null) return false;
  const hand = g.handSpells?.[owner] ?? (g.handSpells[owner] = []);
  const src = art._srcCard;
  if (src) {
    hand.push(cloneCardForHandLocal(src));
  } else {
    hand.push({
      id: _rngId(),
      kind: 'ArtifactCard',
      name: art.name,
      element: art.element ?? undefined,
      cost: art.cost ?? 0,
      text: art.text ?? undefined,
      image: art.image,
      subTypes: Array.isArray(art.subTypes) ? [...art.subTypes] : undefined,
    });
  }
  return true;
}

function _countWaterBodySitesLocal(g: any, x: number, y: number): number {
  const cell = cellOfBoard(g, x, y);
  const site = cell?.site;
  if (!isSiteWaterLocal(g, site, x, y)) return 0;
  const key = (cx: number, cy: number) => `${cx},${cy}`;
  const seen = new Set<string>([key(x, y)]);
  const queue: Array<{ x: number; y: number }> = [{ x, y }];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!insideBoard(g, nx, ny)) continue;
      const other = cellOfBoard(g, nx, ny).site;
      if (!isSiteWaterLocal(g, other, nx, ny)) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push({ x: nx, y: ny });
    }
  }
  return seen.size;
}

function _healAvatarLifeLocal(g: any, pid: any, amount: number): number {
  if (amount <= 0) return 0;
  const helpers = getSpellHostHelpers() as any;
  if (typeof helpers?.healAvatarLife === 'function') {
    return Math.max(0, Number(helpers.healAvatarLife(g, pid, amount)) || 0);
  }
  const avatar = g.avatars?.[pid];
  if (!avatar) return 0;
  if (avatar.deathsDoor) return 0;
  const before = avatar.life ?? 0;
  avatar.life = Math.min(20, Math.max(0, before + amount));
  if (avatar.life > 0) {
    avatar.deathsDoor = false;
    if (g.protectedDD) g.protectedDD[pid] = false;
    delete (avatar as any)._deathDoorTurn;
  }
  return avatar.life - before;
}

function _healTokenDamageLocal(unit: any, amount: number): number {
  if (!unit || amount <= 0) return 0;
  const current = unit.damage ?? 0;
  if (current <= 0) return 0;
  const healed = Math.min(current, amount);
  unit.damage = current - healed;
  return healed;
}

export function installGeneratedSpells(): void {
  registerSpells([
    // -----------------------------------------------------------------------
    // Existing baseline implementations (mirror your helpers)
    // -----------------------------------------------------------------------
    
    {
      code: 'LIGHTNING_BOLT',
      targeting: 'click-tile',
      resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return;
        const h = getSpellHostHelpers();
        if (!h) { pushLog(ctx.state, 'Lightning Bolt could not resolve: helpers not provided.'); return; }
        return h.castLightningBolt(ctx.state as any, ctx.pid as any, params.x, params.y);
      },
    },
    {
      code: 'EARTHQUAKE',
      targeting: 'click-tile',
      resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return;
        const h = getSpellHostHelpers();
        if (!h) { pushLog(ctx.state, 'Earthquake could not resolve: helpers not provided.'); return; }
        return h.castEarthquake(ctx.state as any, ctx.pid as any, params.x, params.y);
      },
    },
    {
      code: 'BROWSE',
      targeting: 'none',
      async resolve(ctx: AbilityCtx) {
        const h = getSpellHostHelpers();
        if (!h) { pushLog(ctx.state, 'Browse could not resolve: helpers not provided.'); return; }
        h.castBrowse(ctx.state as any, ctx.pid as any, 7, 1);
      },
    },

    {
      code: 'CRATERIZE',
      targeting: 'click-tile',
      resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return false;
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const helpers = getSpellHostHelpers();
        if (!helpers || typeof helpers.castCraterize !== 'function') {
          pushLog(g, 'Craterize could not resolve: helpers not provided.');
          return false;
        }
        return helpers.castCraterize(g, pid, params.x, params.y, params.declaredCraterizeSiteId);
      },
    },
    

    // -----------------------------------------------------------------------
    // New codes
    // -----------------------------------------------------------------------

    {
      code: 'CALL_TO_WAR',
      targeting: 'none',
      async resolve(ctx: AbilityCtx) {
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const deck: any[] = g.decks?.[pid]?.spellbook;
        if (!Array.isArray(deck) || deck.length === 0) {
          pushLog(g, 'Call to War finds no cards in the spellbook.');
          return;
        }
        const matches = deck
          .map((card, index) => ({ card, index }))
          .filter(({ card }) => {
            if (!card || card.kind !== 'Unit') return false;
            const rarity = String(card.rarity ?? '').toLowerCase();
            if (rarity !== 'exceptional') return false;
            const subs = Array.isArray(card.subTypes) ? card.subTypes : [];
            return subs.some((s: any) => typeof s === 'string' && /mortal/i.test(s));
          });
        if (matches.length === 0) {
          pushLog(g, 'Call to War finds no Exceptional Mortal to recruit.');
          return;
        }

        let choice = matches[0];
        if (matches.length > 1) {
          const idx = await _selectOneIndexLocal(
            g,
            pid,
            'Call to War',
            'Choose an Exceptional Mortal to reveal and put into your hand.',
            matches.map((entry) => `${entry.card.name}`),
            { allowCancel: true, cancelLabel: 'Cancel' },
          );
          if (idx == null) {
            pushLog(g, 'Call to War search cancelled.');
            return;
          }
          choice = matches[idx];
        }

        const [picked] = deck.splice(choice.index, 1);
        _pushSpellToHandLocal(g, pid, picked);
        pushLog(g, `Call to War reveals ${picked.name} and adds it to hand.`);
        _shuffleInPlace(deck);
        pushLog(g, 'Spellbook shuffled.');
      },
    },

    {
      code: 'COMMON_SENSE',
      targeting: 'none',
      async resolve(ctx: AbilityCtx) {
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const deck: any[] = g.decks?.[pid]?.spellbook;
        if (!Array.isArray(deck) || deck.length === 0) {
          pushLog(g, 'Common Sense finds no cards in the spellbook.');
          return;
        }
        const matches = deck
          .map((card, index) => ({ card, index }))
          .filter(({ card }) => String(card?.rarity ?? '').toLowerCase() === 'ordinary');

        if (matches.length === 0) {
          pushLog(g, 'Common Sense finds no Ordinary card to draw.');
          return;
        }

        let choice = matches[0];
        if (matches.length > 1) {
          const idx = await _selectOneIndexLocal(
            g,
            pid,
            'Common Sense',
            'Choose an Ordinary card to reveal and put into your hand.',
            matches.map((entry) => `${entry.card.name}`),
            { allowCancel: true, cancelLabel: 'Cancel' },
          );
          if (idx == null) {
            pushLog(g, 'Common Sense search cancelled.');
            return;
          }
          choice = matches[idx];
        }

        const [picked] = deck.splice(choice.index, 1);
        _pushSpellToHandLocal(g, pid, picked);
        pushLog(g, `Common Sense reveals ${picked.name} and adds it to hand.`);
        const helpers = getSpellHostHelpers() as any;
        if (helpers?.requestGameSync) helpers.requestGameSync();
        _shuffleInPlace(deck);
        pushLog(g, 'Spellbook shuffled.');
      },
    },

    {
      code: 'ASSORTED_ANIMALS',
      targeting: 'none',
      async resolve(ctx: AbilityCtx) {
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const deck: any[] | undefined = g.decks?.[pid]?.spellbook;
        if (!Array.isArray(deck) || deck.length === 0) {
          pushLog(g, 'Assorted Animals finds no cards in the spellbook.');
          return;
        }

        const beasts = deck
          .map((card, index) => ({ card, index }))
          .filter(({ card }) => {
            if (!card || card.kind !== 'Unit') return false;
            const subs = Array.isArray(card.subTypes) ? card.subTypes : [];
            return subs.some((s: any) => typeof s === 'string' && /beast/i.test(s));
          });

        if (beasts.length === 0) {
          pushLog(g, 'Assorted Animals finds no Beasts to recruit.');
          return;
        }

        const manaAvailable = getSpellHostHelpers()?.availableMana?.(g, pid) ?? Number(g.mana?.[pid] ?? 0);
        const maxX = Math.max(0, manaAvailable);
        let x = 0;

        const pickedX = await _promptIntLocal(
          g,
          pid,
          'Assorted Animals',
          `Choose X (0-${maxX}).`,
          Math.min(3, maxX),
          { min: 0, max: maxX, allowEmpty: false, confirmLabel: 'Choose', cancelLabel: 'Cancel' },
        );
        if (pickedX == null) {
          pushLog(g, 'Assorted Animals cancelled.');
          return;
        }
        x = pickedX;

        if (x > 0) {
          const spend = getSpellHostHelpers()?.spendMana;
          if (spend) spend(g, pid, x);
          else g.mana[pid] = manaAvailable - x;
        }
        pushLog(g, `Assorted Animals resolves with X = ${x}.`);

        let remaining = x;
        const picks: Array<{ card: any; index: number }> = [];
        let pool = beasts.slice();
        const chosenNames = new Set<string>();

        const selectAuto = () => {
          const choice = pool.reduce<{ card: any; index: number } | null>((best, cur) => {
            const cost = typeof cur.card.cost === 'number' ? cur.card.cost : 0;
            if (cost > remaining) return best;
            if (chosenNames.has((cur.card.name ?? '').toLowerCase())) return best;
            if (!best) return cur;
            const bestCost = typeof best.card.cost === 'number' ? best.card.cost : 0;
            return cost > bestCost ? cur : best;
          }, null);
          if (!choice) return false;
          picks.push(choice);
          remaining -= typeof choice.card.cost === 'number' ? choice.card.cost : 0;
          chosenNames.add((choice.card.name ?? '').toLowerCase());
          pool = pool.filter((entry) => entry.card.name !== choice.card.name);
          return true;
        };

        while (remaining > 0 && pool.length > 0) {
          const options = pool.filter((entry) => {
            const cost = typeof entry.card.cost === 'number' ? entry.card.cost : 0;
            if (cost > remaining) return false;
            return !picks.some(
              (picked) =>
                typeof picked.card?.name === 'string' &&
                typeof entry.card?.name === 'string' &&
                picked.card.name.toLowerCase() === entry.card.name.toLowerCase()
            );
          });

          if (options.length === 0) break;
          const pickIndex = await _selectOneIndexLocal(
            g,
            pid,
            'Assorted Animals',
            `Remaining mana: ${remaining}. Choose a Beast to recruit.`,
            options.map(
              (entry) =>
                `${entry.card.name} — Cost ${typeof entry.card.cost === 'number' ? entry.card.cost : 0}`
            ),
            { allowCancel: true, cancelLabel: 'Finish' },
          );
          if (pickIndex == null) break;
          const choice = options[pickIndex];
          const cost = typeof choice.card.cost === 'number' ? choice.card.cost : 0;
          if (cost > remaining) {
            pushLog(g, `${choice.card.name} exceeds the remaining X. Choose again.`);
            continue;
          }
          picks.push(choice);
          remaining -= cost;
          chosenNames.add((choice.card.name ?? '').toLowerCase());
          pool = pool.filter((entry) => entry.card.name !== choice.card.name);
        }

        if (picks.length === 0) {
          pushLog(g, 'Assorted Animals takes no cards.');
          _shuffleInPlace(deck);
          pushLog(g, 'Spellbook shuffled.');
          return;
        }

        const ordered = picks.slice().sort((a, b) => b.index - a.index);
        const revealed: string[] = [];
        for (const entry of ordered) {
          const [card] = deck.splice(entry.index, 1);
          if (card) {
            _pushSpellToHandLocal(g, pid, card);
            revealed.push(card.name ?? 'Unknown Beast');
          }
        }
        if (revealed.length > 0) {
          pushLog(g, `Assorted Animals reveals ${revealed.join(', ')} and adds them to hand.`);
        } else {
          pushLog(g, 'Assorted Animals takes no cards.');
        }
        _shuffleInPlace(deck);
        pushLog(g, 'Spellbook shuffled.');
      },
    },

    {
      code: 'MINECART_MADNESS',
      targeting: 'click-tile',
      resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return;
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const site = siteAtSpellTarget(g, pid, params.x, params.y, false);
        if (!site || site.rubble || isSiteWaterLocal(g, site, params.x, params.y)) {
          pushLog(g, 'Minecart Madness requires selecting a land site.');
          return;
        }

        const pending = g._pendingMinecartMadness as
          | { pid: any; start: { x: number; y: number } }
          | undefined;

        if (!pending || pending.pid !== pid) {
          g._pendingMinecartMadness = { pid, start: { x: params.x, y: params.y } };
          pushLog(
            g,
            `Minecart Madness: start site selected at (${params.x + 1}, ${params.y + 1}). Choose another site in the same row or column.`
          );
          return;
        }

        const start = pending.start;
        if (start.x === params.x && start.y === params.y) {
          pushLog(g, 'Minecart Madness: choose a different site to define the span.');
          return;
        }

        const deltaX = params.x - start.x;
        const deltaY = params.y - start.y;
        const stepX = deltaX === 0 ? 0 : deltaX > 0 ? 1 : -1;
        const stepY = deltaY === 0 ? 0 : deltaY > 0 ? 1 : -1;
        if (stepX !== 0 && stepY !== 0) {
          pushLog(g, 'Minecart Madness span must follow a straight line (row or column).');
          return;
        }
        if (stepX === 0 && stepY === 0) {
          pushLog(g, 'Minecart Madness: choose a second site to outline the span.');
          return;
        }

        const tiles: Array<{ x: number; y: number }> = [];
        let cx = start.x;
        let cy = start.y;
        while (true) {
          const spanCell = cellOfBoard(g, cx, cy);
          if (!spanCell?.site || spanCell.site.rubble || isSiteWaterLocal(g, spanCell.site, cx, cy)) {
            pushLog(g, 'Minecart Madness requires the entire span to be land sites without rubble.');
            return;
          }
          tiles.push({ x: cx, y: cy });
          if (cx === params.x && cy === params.y) break;
          cx += stepX;
          cy += stepY;
          if (!insideBoard(g, cx, cy)) {
            pushLog(g, 'Minecart Madness: sites must remain on the board.');
            return;
          }
        }

        if (tiles.length < 2) {
          pushLog(g, 'Minecart Madness span must include at least two sites.');
          return;
        }

        const existing: Array<{ pid: any; tiles: Array<{ x: number; y: number }>; turnNumber: number; keys: string[] }> =
          Array.isArray(g._minecartMadness) ? g._minecartMadness : [];
        const turnNumber = typeof g.turnNumber === 'number' ? g.turnNumber : 0;
        const fresh = existing.filter(
          (entry) => entry && typeof entry.turnNumber === 'number' && entry.turnNumber === turnNumber && entry.pid !== pid
        );
        fresh.push({
          pid,
          tiles,
          turnNumber,
          keys: tiles.map((t) => `${t.x},${t.y}`),
        });
        g._minecartMadness = fresh;
        delete g._pendingMinecartMadness;

        const first = tiles[0];
        const last = tiles[tiles.length - 1];
        pushLog(
          g,
          `Minecart Madness lays tracks across ${tiles.length} site(s) from (${first.x + 1},${first.y + 1}) to (${last.x + 1},${last.y + 1}).`
        );
      },
    },

    {
      code: 'WARP_SPASM',
      targeting: 'click-unit',
      async resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return;
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const region = g.viewRegion;
        const units = unitsAtTileInRegion(g, params.x, params.y, region);
        const target = await chooseMagicUnit(ctx,'Warp Spasm',units.filter((u:any)=>u.player===pid && u.kind!=='Avatar'));
        if (!target) return false;
        ctx.chooseUnits?.([target]);
        const token = target as any;
        const basePower =
          typeof token.power === 'number'
            ? token.power
            : typeof token.atk === 'number'
              ? token.atk
              : 0;
        const existingBonus = typeof token._tempPowerBonus === 'number' ? token._tempPowerBonus : 0;
        const gainedBonus = getSpellHostHelpers()?.strikePower?.(g,token)??(basePower + existingBonus);
        token._tempPowerBonus = existingBonus + gainedBonus;
        token._warpSpasm = { owner: pid, bonus: gainedBonus+(token._warpSpasm?.bonus??0) };
        pushLog(
          g,
          `Warp Spasm wracks ${target.name} — its power doubles and it will die at end of turn.`
        );
      },
    },

    {
      code: 'METEOR_SHOWER',
      targeting: 'click-tile',
      resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return;
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const region = g.viewRegion;
        const tracker = (g as any)._meteorShower as { pid: any; stage: number } | undefined;
        const stage = tracker && tracker.pid === pid ? tracker.stage : 1;
        const nextStage = _meteorShowerStage(g, pid, stage, params.x, params.y, region);
        if (nextStage > 0) (g as any)._meteorShower = { pid, stage: nextStage };
        else delete (g as any)._meteorShower;
      },
    },

    {
      code: 'CAVE_IN',
      targeting: 'click-tile',
      resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return;
        const g: any = ctx.state;
        const tx = params.x;
        const ty = params.y;
        const cell = cellOfBoard(g, tx, ty);
        if (!cell) { pushLog(g, 'Cave-In: invalid tile.'); return; }
        const site = cell.site;
        if (!site || site.rubble) { pushLog(g, 'Cave-In: there is no standing site here.'); return; }
        if (isSiteWaterLocal(g, site, tx, ty)) {
          pushLog(g, 'Cave-In requires a land site.');
          return;
        }

        const surfaceUnits = (cell.units ?? []).filter((u: any) => u.region === 'surface' && u.kind !== 'Avatar');
        let burrowedUnits = 0;
        let crushedUnits = 0;
        for (const unit of surfaceUnits) {
          if (forceBurrowUnitLocal(g, unit, cell, `Cave-In crushes ${unit.name} — it cannot burrow.`)) burrowedUnits += 1;
          else crushedUnits += 1;
        }

        const surfaceArtifacts = (cell.artifacts ?? []).filter((a: any) => !a.carriedBy && a.region === 'surface');
        let burrowedArtifacts = 0;
        for (const art of surfaceArtifacts) {
          if (burrowArtifactLocal(art)) {
            art.x = tx;
            art.y = ty;
            burrowedArtifacts += 1;
          }
        }

        if (burrowedUnits === 0 && burrowedArtifacts === 0 && crushedUnits === 0) {
          pushLog(g, `Cave-In at (${tx + 1}, ${ty + 1}) finds nothing able to burrow.`);
        } else {
          const parts: string[] = [];
          if (burrowedUnits > 0 || burrowedArtifacts > 0) {
            parts.push(`burrowing ${burrowedUnits} minion(s) and ${burrowedArtifacts} artifact(s)`);
          }
          if (crushedUnits > 0) {
            parts.push(`crushing ${crushedUnits} minion(s)`);
          }
          const detail = parts.length ? `, ${parts.join(' and ')}` : '';
          pushLog(g, `Cave-In collapses (${tx + 1}, ${ty + 1})${detail}.`);
        }
      },
    },

    {
      code: 'SHIELD_WALL',
      targeting: 'none',
      resolve(ctx: AbilityCtx) {
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const turnNumber = typeof g.turnNumber === 'number' ? g.turnNumber : 0;
        const existing: Array<{ pid: any; expiresTurnNumber: number }> =
          Array.isArray(g._shieldWall) ? g._shieldWall : [];
        const cleaned = existing.filter(
          (entry) => entry && typeof entry.expiresTurnNumber === 'number' && entry.expiresTurnNumber >= turnNumber
        );
        cleaned.push({ pid, expiresTurnNumber: turnNumber + 1 });
        g._shieldWall = cleaned;
        pushLog(g, 'Shield Wall fortifies your allies until your next turn.');
      },
    },

    {
      code: 'BORDER_MILITIA',
      targeting: 'none',
      resolve(ctx: AbilityCtx) {
        const g: any = ctx.state;
        const pid: any = ctx.pid;
        const width = g.width ?? 0;
        const height = g.height ?? 0;
        let spawned = 0;
        const enemyTargets = new Set<string>();

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const cell = g.board?.[y]?.[x];
            if (!cell) continue;
            const site = cell.site;
            if (!site || site.rubble || site.controller !== pid) continue;

            const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (const [dx, dy] of dirs) {
              const nx = x + dx;
              const ny = y + dy;
              if (!insideBoard(g, nx, ny)) continue;
              const neighborSite = g.board?.[ny]?.[nx]?.site;
              if (neighborSite && !neighborSite.rubble && neighborSite.controller != null && neighborSite.controller !== pid) {
                enemyTargets.add(`${nx},${ny}`);
              }
            }
          }
        }

        for (const key of enemyTargets) {
          const [sx, sy] = key.split(',').map(n => parseInt(n, 10));
          if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
          const cell = g.board?.[sy]?.[sx];
          const site = cell?.site;
          if (!cell || !site || site.rubble || site.controller == null || site.controller === pid) continue;

          const token = {
            id: _rngId(),
            kind: 'Token',
            name: 'Foot Soldier',
            element: g.avatars?.[pid]?.element ?? 'Earth',
            player: pid,
            x: sx,
            y: sy,
            region: 'surface',
            tapped: false,
            power: 1,
            damage: 0,
            carrying: [],
            summonedThisTurn: true,
            subTypes: ['Soldier', 'Mortal'],
            image: '/assets/Foot_Soldier.png',
          };
          (cell.units ??= []).push(token);
          spawned += 1;
        }

        if (spawned === 0) {
          pushLog(g, 'Border Militia finds no enemy border sites to reinforce.');
        } else {
          pushLog(g, `Border Militia summons ${spawned} Foot Soldier token(s) to enemy border sites.`);
        }
      },
    },

    // --- THUNDERSTORM ---
    // Click a tile: spawns a storm marker that, at the end of YOUR turns,
    // deals 3 to a random unit at its tile, then drifts 1 step (8‑dir), for 3 turns.
    // (A tiny endTurn hook in App.tsx makes it tick.)
    {
      code: 'THUNDERSTORM',
      targeting: 'click-tile',
      resolve(ctx: AbilityCtx, params) {
        if (params.kind !== 'click') return;
        const g: any = ctx.state as any;
        const pid: any = ctx.pid as any;
        (g as any)._thunderstorms ??= [];
        (g as any)._thunderstorms.push({ pid, x: params.x, y: params.y, remaining: 3 });
        pushLog(g, `Thunderstorm brews over (${params.x + 1},${params.y + 1}). It will strike at the end of your turns (3×).`);
      },
    },

    // --- ALBESPINE_PIKEMEN ---
    // Minion; not a spell. Keep as a no-op so code mapping remains stable.
    {
      code: 'ALBESPINE_PIKEMEN',
      targeting: 'none',
      resolve(ctx: AbilityCtx) {
        const g: any = ctx.state as any;
        pushLog(g, 'Albespine Pikemen is a unit. No spell to resolve.');
      },
    },
  ]);
}
// --- extra registrations (append-only; do NOT nest inside another registerSpells([...])) ---
registerSpells([
  {
    code: 'APPRENTICE_WIZARD',
    targeting: 'none',
    async resolve(ctx) {
      const g: any = ctx.state;
    const pid: any = ctx.pid;
      const av = g.avatars?.[pid]; if (!av) return;
      const cell = g.board[av.y][av.x];
      const token = {
        id: Math.random().toString(36).slice(2, 9),
        kind: 'Token' as const, name: 'Apprentice Wizard', element: 'Air',
        player: pid, x: av.x, y: av.y, region: 'surface', tapped: false,
        power: 1, atk: 1, def: 1, carrying: [] as string[], summonedThisTurn: true,
      };
      cell.units.push(token);
      g.log.unshift(`Apprentice Wizard is summoned at (${av.x + 1}, ${av.y + 1}).`);
      const card = g.decks?.[pid]?.spellbook?.shift?.();
      if (card) { (g.handSpells[pid] ??= []).push(card); g.log.unshift('Genesis — draw 1 spell.'); }
    },
  },

  {
    code: 'GRANDMASTER_WIZARD',
    targeting: 'none',
    resolve(ctx) {
      const g: any = ctx.state;
    const pid: any = ctx.pid;
      const av = g.avatars?.[pid]; if (!av) return;
      const cell = g.board[av.y][av.x];
      const token = {
        id: Math.random().toString(36).slice(2, 9),
        kind: 'Token' as const, name: 'Grandmaster Wizard', element: 'Air',
        player: pid, x: av.x, y: av.y, region: 'surface', tapped: false,
        power: 0, atk: 0, def: 0, carrying: [] as string[], summonedThisTurn: true,
      };
      cell.units.push(token);
      g.log.unshift(`Grandmaster Wizard is summoned at (${av.x + 1}, ${av.y + 1}).`);
      let drew = 0;
      for (let i = 0; i < 3; i++) {
        const c = g.decks?.[pid]?.spellbook?.shift?.(); if (!c) break;
        (g.handSpells[pid] ??= []).push(c); drew++;
      }
      g.log.unshift(drew ? `Genesis — draw ${drew} spell(s).` : 'Genesis — no spells to draw.');
    },
  },
  // Fireball & Avatar of Fire Secondary Ability //
  {
  code: 'FIREBALL',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;

    const h = getSpellHostHelpers() as any;
    if (!h || typeof h.fireballProjectile !== 'function') {
      pushLog(g, 'Fireball could not resolve: helpers not provided.');
      return;
    }

    // Use last caster if set by your casting path; otherwise fall back to avatar
    const lastId = (g as any)._lastCasterId;
    const caster =
      g.board.flat().flatMap((c: any) => c.units).find((u: any) => u.id === lastId) ||
      g.avatars[pid];

    // Determine cardinal direction from caster to clicked tile
    const dx = params.x - caster.x;
    const dy = params.y - caster.y;
    const dir: 'N' | 'S' | 'E' | 'W' =
      Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'E' : 'W') : (dy >= 0 ? 'S' : 'N');

    h.fireballProjectile(
      g,
      pid,
      { x: caster.x, y: caster.y, region: caster.region },
      dir,
      caster,
    );
  },
},
  // Blink — click-unit; derive the unit from the clicked tile in current viewRegion
  {
  code: 'BLINK',
  // Click a friendly unit; then choose a nearby legal destination; draw 1 spell after moving.
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state as any;
    const pid: any = ctx.pid as any;
    const region = g.viewRegion;

    // Derive clicked unit in current viewRegion; pick first friendly
    const unitsAtTile =
      g.board?.[params.y]?.[params.x]?.units?.filter(
        (u: any) => u.x === params.x && u.y === params.y && u.region === region
      ) ?? [];
    const unit = await chooseMagicUnit(ctx,'Blink',unitsAtTile.filter((u:any)=>u.player===pid));
    if (!unit) return false;

    // Defer destination choice to App.tsx on next click
    ctx.chooseUnits?.([unit]);
    (g as any)._pendingBlink = { pid, unitId: unit.id };
    g.log.unshift(`Blink: choose a nearby legal destination for ${unit.name}.`);
  },
},

  // Attack by Night — enemies drop artifacts; your allies strike first this turn
  {
    code: 'ATTACK_BY_NIGHT',
    targeting: 'none',
    resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const opponent = _opponentPid(g, pid);
      let dropped = 0;
      let affected = 0;
      for (const row of g.board ?? []) {
        for (const cell of row ?? []) {
          for (const unit of cell?.units ?? []) {
            if (unit?.player == null) continue;
            if (unit.player === pid) continue;
            if (opponent != null && unit.player !== opponent) continue;
            const count = _forceDropArtifacts(g, unit);
            if (count > 0) {
              dropped += count;
              affected += 1;
            }
          }
        }
      }
      if (dropped > 0) pushLog(g, `Attack by Night disarms ${affected} enemy unit(s), dropping ${dropped} artifact(s).`);
      else pushLog(g, 'Attack by Night finds no enemy artifacts to drop.');
      const turn = _currentTurnNumber(g);
      const map = (g as any)._strikeFirstThisTurn ?? ((g as any)._strikeFirstThisTurn = {});
      map[pid] = turn;
      pushLog(g, 'Allied units strike first this turn.');
    },
  },

  // Feast for Crows — name a spell; purge it from opponent zones and banish copies
  {
    code: 'FEAST_FOR_CROWS',
    targeting: 'none',
    async resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const opponent = _opponentPid(g, pid);
      if (opponent == null) { pushLog(g, 'Feast for Crows has no opponent to target.'); return; }
      const isSpellbookCard = (card: any) => ['Spell', 'Unit', 'ArtifactCard', 'AuraCard', 'Magic', 'Minion', 'Artifact', 'Aura'].includes(card?.kind ?? card?.type);
      // Name a card *before* searching private zones. Do not prefill a
      // secret Spellbook or hand card into the acting player's prompt.
      const suggested = _isCpuPlayerLocal(g, pid)
        ? ((g.cemetery?.[opponent] ?? []).find(isSpellbookCard)?.name ?? 'Lightning Bolt')
        : '';
      const ans = await _promptTextLocal(
        g,
        pid,
        'Feast for Crows',
        'Name a spell to banish from the opponent hand, spellbook, and cemetery.',
        suggested,
        { allowEmpty: false, confirmLabel: 'Name Spell', cancelLabel: 'Cancel' },
      );
      if (!ans) { pushLog(g, 'Feast for Crows cancelled.'); return; }
      const targetName = ans.trim().toLowerCase();
      if (!targetName) { pushLog(g, 'Feast for Crows cancelled.'); return; }

      const helpers = getSpellHostHelpers();
      const spellbook: any[] = g.decks?.[opponent]?.spellbook ?? [];
      const hand: any[] = g.handSpells?.[opponent] ?? [];
      const canAccessCemetery = await (helpers?.openCemeteryForSearch?.(g, pid, opponent,'Feast for Crows',ctx.declaredCemeteryAccess) ?? true);
      const cemetery: any[] = canAccessCemetery ? (g.cemetery?.[opponent] ?? []) : [];
      const searchCount = Math.min(spellbook.length, helpers?.spellbookSearchLimit?.(g, pid) ?? Infinity);
      const visibleCards = [...spellbook.slice(0, searchCount), ...hand];
      const banished: any[] = [];
      const match = (card: any) => isSpellbookCard(card) && String(card.name ?? '').toLowerCase() === targetName;

      for (let i = hand.length - 1; i >= 0; i--) {
        if (match(hand[i])) banished.push(hand.splice(i, 1)[0]);
      }
      for (let i = searchCount - 1; i >= 0; i--) {
        if (match(spellbook[i])) banished.push(spellbook.splice(i, 1)[0]);
      }
      for (let i = cemetery.length - 1; i >= 0; i--) {
        if (match(cemetery[i])) banished.push(cemetery.splice(i, 1)[0]);
      }

      if (banished.length === 0) {
        pushLog(g, `Feast for Crows finds no copies of "${ans}".`);
      } else {
        if (!g.banished) g.banished = { 1: [], 2: [] } as any;
        const zone = g.banished[opponent] ?? (g.banished[opponent] = []);
        for (const card of banished) zone.push(_cloneDeep(card));
        pushLog(g, `Feast for Crows banishes ${banished.length} copy/copies of "${ans}".`);
      }
      _shuffleInPlace(spellbook, 'FeastForCrows');
      pushLog(g, 'Opponent shuffles their spellbook.');
      // Finish the search and banishment before resolving reveal triggers. An
      // Inquisition named by Feast for Crows is already banished and cannot summon.
      await helpers?.onOpponentSeesCards?.(g, pid, opponent, visibleCards);
    },
  },

  // King's Council — draw for each Unique ally
  {
    code: 'KING_S_COUNCIL',
    targeting: 'none',
    async resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      let count = 0;
      for (const row of g.board ?? []) {
        for (const cell of row ?? []) {
          for (const unit of cell?.units ?? []) {
            if (unit?.player !== pid) continue;
            if (_unitRarity(unit) === 'unique') count += 1;
          }
        }
      }
      if (count <= 0) { pushLog(g, "King's Council — no Unique allies to advise."); return; }
      const drawn = _drawFromSpellbook(g, pid, count);
      pushLog(g, drawn > 0
        ? `King's Council draws ${drawn} card(s) for ${count} Unique ally/allies.`
        : "King's Council finds no spells to draw.");
    },
  },

  // Pendragon Legacy — recycle Unique cards from your cemetery, then draw
  {
    code: 'PENDRAGON_LEGACY',
    targeting: 'none',
    resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const cemetery: any[] = g.cemetery?.[pid] ?? [];
      if (!Array.isArray(cemetery) || cemetery.length === 0) {
        pushLog(g, 'Pendragon Legacy finds no cards in your cemetery.');
        _drawFromSpellbook(g, pid, 1);
        return;
      }
      const toReturn: any[] = [];
      for (let i = cemetery.length - 1; i >= 0; i--) {
        const card = cemetery[i];
        if (card && _unitRarity(card) === 'unique') {
          toReturn.push(card);
          cemetery.splice(i, 1);
        }
      }
      if (toReturn.length === 0) {
        pushLog(g, 'Pendragon Legacy finds no Unique cards to recycle.');
      } else {
        const spellbook: any[] = g.decks?.[pid]?.spellbook ?? (g.decks[pid].spellbook = []);
        const atlas: any[] = g.decks?.[pid]?.atlas ?? (g.decks[pid].atlas = []);
        for (const card of toReturn) {
          if (card?.kind === 'Site') atlas.push(card);
          else spellbook.push(card);
        }
        _shuffleInPlace(spellbook, 'PendragonLegacy:Spellbook');
        _shuffleInPlace(atlas, 'PendragonLegacy:Atlas');
        pushLog(g, `Pendragon Legacy shuffles ${toReturn.length} Unique card(s) back into your decks.`);
      }
      const drawn = _drawFromSpellbook(g, pid, 1);
      if (drawn === 0) pushLog(g, 'Pendragon Legacy draw step finds no spells.');
    },
  },

  // Power of Flight — grant Airborne until your next turn; draw a spell
  {
    code: 'POWER_OF_FLIGHT',
    targeting: 'click-unit',
    async resolve(ctx, params) {
      if (params.kind !== 'click') return;
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const region = g.viewRegion ?? 'surface';
      const units = unitsAtTileInRegion(g, params.x, params.y, region)
        .filter((u: any) => u.kind !== 'Avatar' && u.player === pid);
      if (units.length === 0) { pushLog(g, 'Power of Flight: click an allied minion.'); return; }
      const target = await chooseMagicUnit(ctx,'Power Of Flight',units);
      if (!target) return false;
      ctx.chooseUnits?.([target]);
      const prev = !!target.airborne;
      target.airborne = true;
      const buffs = (g as any)._tempFlightBuffs ?? ((g as any)._tempFlightBuffs = []);
      buffs.push({ unitId: target.id, prevAirborne: prev, expireTurn: _currentTurnNumber(g) + (g.turn === pid ? 2 : 1) });
      pushLog(g, `${target.name} takes wing until your next turn.`);
      const drawn = _drawFromSpellbook(g, pid, 1);
      if (drawn === 0) pushLog(g, 'Power of Flight draw step finds no spells.');
    },
  },

  // Grievous Insult — silence and tap a nearby enemy; draw a spell
  {
    code: 'GRIEVOUS_INSULT',
    targeting: 'click-unit',
    async resolve(ctx, params) {
      if (params.kind !== 'click') return;
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const region = g.viewRegion ?? 'surface';
      const targets = unitsAtTileInRegion(g, params.x, params.y, region)
        .filter((u:any)=>u.kind!=='Avatar');
      if (targets.length === 0) { pushLog(g, 'Grievous Insult: target a minion.'); return; }
      const target = await chooseMagicUnit(ctx,'Grievous Insult',targets);
      if (!target) return false;
      const caster = findCaster(g, pid);
      if (caster) {
        const dist = _chebyshev((caster as any).x ?? 0, (caster as any).y ?? 0, target.x, target.y);
        if (dist > 1) {
          pushLog(g, 'Grievous Insult requires a nearby minion.');
          return;
        }
      }
      ctx.chooseUnits?.([target]);
      _tapUnit(g, target);
      if (target.kind !== 'Avatar') target.interactedThisTurn = true;
      const map = (g as any)._tempSilencedUnits ?? ((g as any)._tempSilencedUnits = {});
      map[target.id] = _currentTurnNumber(g);
      pushLog(g, `${target.name} is silenced and tapped for the turn.`);
      const drawn = _drawFromSpellbook(g, pid, 1);
      if (drawn === 0) pushLog(g, 'Grievous Insult draw step finds no spells.');
  },
},

  // Burning Hands — pick two distinct directions; 2 Fire damage to adjacent tiles
  {
    code: 'BURNING_HANDS',
    targeting: 'none',
    async resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const caster = findCaster(g, pid);
      if (!caster) { pushLog(g, 'Burning Hands fizzles — no caster found.'); return; }
      if (!_isMortalUnit(caster)) { pushLog(g, 'Burning Hands requires an allied Mortal to cast.'); return; }
      const dirA = await _chooseCardinalDirection(g, pid, 'Burning Hands — choose first direction (N,S,E,W):');
      if (!dirA) { pushLog(g, 'Burning Hands cancelled (no first direction).'); return; }
      const dirB = await _chooseCardinalDirection(g, pid, 'Burning Hands — choose second (different) direction:', [dirA]);
      if (!dirB) { pushLog(g, 'Burning Hands cancelled (no second direction).'); return; }
      const deltas: Record<'N' | 'S' | 'E' | 'W', [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
      const region = (caster as any).region ?? g.viewRegion ?? 'surface';
      let hits = 0;
      for (const dir of [dirA, dirB]) {
        const [dx, dy] = deltas[dir];
        const tx = (caster as any).x + dx;
        const ty = (caster as any).y + dy;
        if (!insideBoard(g, tx, ty)) continue;
        const units = unitsAtTileInRegion(g, tx, ty, region);
        for (const u of units) {
          damage(g, u, 2, { sourceElement: 'Fire' });
          hits++;
        }
      }
      if (hits === 0) pushLog(g, 'Burning Hands scorches empty air.');
      else pushLog(g, `Burning Hands sears ${hits} unit(s).`);
    },
  },

  // Firebreathing — Beast/Dragon breath line for 3 Fire damage
  {
    code: 'FIREBREATHING',
    targeting: 'none',
    async resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const caster = findCaster(g, pid);
      if (!caster) { pushLog(g, 'Firebreathing fizzles — no caster found.'); return; }
      if (!_unitHasSubtype(caster, 'Beast') && !_unitHasSubtype(caster, 'Dragon')) {
        pushLog(g, 'Firebreathing requires a Beast or Dragon to cast.');
        return;
      }
      const dir = await _chooseCardinalDirection(g, pid, 'Firebreathing — choose a direction (N,S,E,W):');
      if (!dir) { pushLog(g, 'Firebreathing cancelled.'); return; }
      const deltas: Record<'N' | 'S' | 'E' | 'W', [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
      const [dx, dy] = deltas[dir];
      let x = (caster as any).x;
      let y = (caster as any).y;
      const region = (caster as any).region ?? g.viewRegion ?? 'surface';
      let hits = 0;
      for (let step = 0; step < 3; step++) {
        x += dx; y += dy;
        if (!insideBoard(g, x, y)) break;
        const units = unitsAtTileInRegion(g, x, y, region);
        for (const u of units) {
          damage(g, u, 3, { sourceElement: 'Fire' });
          hits++;
        }
      }
      if (hits === 0) pushLog(g, `Firebreathing gouts flame ${dir} but hits nothing.`);
      else pushLog(g, `Firebreathing scorches ${hits} unit(s) ${dir}.`);
    },
  },

  // Joust! — adjacent opposing units each take a step and fight after passing.
  {
    code: 'JOUST',
    targeting: 'click-unit',
    async resolve(ctx, params) {
      if (params.kind !== 'click') return false;
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const region = g.viewRegion ?? 'surface';
      const enemies = unitsAtTileInRegion(g, params.x, params.y, region).filter((unit: any) => unit.player !== pid);
      const allies = _adjacentUnits(g, params.x, params.y, region).filter(unit => unit.player === pid);
      if (!enemies.length || !allies.length) { pushLog(g, 'Joust!: choose an enemy adjacent to an ally.'); return false; }
      const allyIndex = allies.length === 1 ? 0 : await _selectOneIndexLocal(g, pid, 'Joust!', 'Choose the ally to joust.', allies.map(unit => unit.name));
      if (allyIndex == null) return false;
      const enemyIndex = enemies.length === 1 ? 0 : await _selectOneIndexLocal(g, pid, 'Joust!', 'Choose that ally’s opponent.', enemies.map(unit => unit.name));
      if (enemyIndex == null) return false;
      const ally = allies[allyIndex], target = enemies[enemyIndex];
      const helpers = getSpellHostHelpers();
      const from = { x: ally.x, y: ally.y };
      const to = { x: target.x, y: target.y };
      const allySteps = helpers?.canTakeStep?.(g, ally, to.x, to.y, region) ?? false;
      const enemySteps = helpers?.canTakeStep?.(g, target, from.x, from.y, region) ?? false;
      const allyMoved = allySteps && _moveUnitTo(g, ally, to.x, to.y, region);
      const enemyMoved = enemySteps && _moveUnitTo(g, target, from.x, from.y, region);
      if (allyMoved && enemyMoved) {
        pushLog(g, `Joust! swaps positions; ${ally.name} and ${target.name} fight.`);
        helpers?.fightUnits?.(g, ally, target);
      } else pushLog(g, 'Joust! — the units did not pass each other.');
      return true;
    },
  },

  // Knighthood — if you control an Ordinary Mortal, deploy a Knight/Sir/Dame from hand there
  {
    code: 'KNIGHTHOOD',
    targeting: 'none',
    async resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const mortals: any[] = [];
      for (const row of g.board ?? []) for (const cell of row ?? []) {
        for (const unit of cell?.units ?? []) {
          if (unit?.player !== pid) continue;
          if (!_isMortalUnit(unit)) continue;
          if (_unitRarity(unit) !== 'ordinary') continue;
          mortals.push(unit);
        }
      }
      if (mortals.length === 0) { pushLog(g, 'Knighthood — need an Ordinary Mortal in play.'); return; }
      const hand: any[] = g.handSpells?.[pid] ?? [];
      const knightCards = hand
        .map((card, index) => ({ card, index }))
        .filter(({ card }) => {
          if (!card || card.kind !== 'Unit') return false;
          if (_unitHasSubtype(card, 'Knight')) return true;
          const name = String(card.name ?? '').toLowerCase();
          if (name.startsWith('sir ') || name.startsWith('dame ')) return true;
          return _unitHasSubtype(card, 'Dame');
        });
      if (knightCards.length === 0) { pushLog(g, 'Knighthood finds no Knight/Sir/Dame in hand.'); return; }
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Knighthood',
        'You may summon a Knight, Sir, or Dame to an Ordinary Mortal you control.',
        knightCards.map((entry) => `Summon ${entry.card.name}`),
        { allowCancel: true, cancelLabel: 'Decline' },
      );
      if (idx == null) {
        pushLog(g, 'Knighthood — optional summon declined.');
        return;
      }
      const host=await chooseMagicUnit(ctx,'Knighthood',[...new Map(mortals.map(u=>[u.id,u])).values()]);
      if(!host)return false;
      const chosenId = knightCards[idx].card.id;
      const liveIndex = hand.findIndex(card => card.id === chosenId);
      if (liveIndex < 0) return;
      ctx.chooseUnits?.([host]);
      const [card] = hand.splice(liveIndex, 1);
      const token = _tokenFromCard(card, pid, (host as any).x, (host as any).y, (host as any).region ?? 'surface');
      const cell = cellOfBoard(g, token.x, token.y);
      (cell.units ??= []).push(token);
      pushLog(g, `Knighthood calls ${token.name} to (${token.x + 1}, ${token.y + 1}).`);
    },
  },

  // Lava Flow uses its printed damage diagram in the board host.

  // Shapeshift — reveal top 5 spells, pick a minion to become
  {
    code: 'SHAPESHIFT',
    targeting: 'click-unit',
    async resolve(ctx, params) {
      if (params.kind !== 'click') return;
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const region = g.viewRegion ?? 'surface';
      const helpers = getSpellHostHelpers();
      const canTransform = (unit: any) => unit?.kind === 'Token' && unit.player === pid && !helpers?.cannotModifyUnit?.(g, unit);
      const target = await chooseMagicUnit(ctx,'Shapeshift',unitsAtTileInRegion(g,params.x,params.y,region).filter(canTransform));
      if (!target) return false;
      const deck: any[] = g.decks?.[pid]?.spellbook ?? [];
      if (deck.length === 0) { pushLog(g, 'Shapeshift finds no spells to look at.'); return; }
      ctx.chooseUnits?.([target]);
      const top = deck.slice(0, Math.min(5, deck.length));
      const minions = top.filter((c) => c && c.kind === 'Unit');
      let choice: any | null = null;
      if (minions.length > 0) {
        const idx = await _selectOneIndexLocal(
          g,
          pid,
          'Shapeshift',
          'You may choose a new form from the revealed minions.',
          minions.map((c) => `Choose ${c.name}`),
          { allowCancel: true, cancelLabel: 'Keep current form' },
        );
        if (idx == null) choice = null;
        else choice = minions[idx];
      }
      // Peeking is not a zone change. Move the revealed cards only after the choice.
      if (!top.every((card, index) => deck[index]?.id === card.id)) {
        pushLog(g, 'Shapeshift — the revealed cards are no longer on top of the spellbook.');
        return;
      }
      // The source's current form may have changed during an asynchronous
      // choice (e.g. it is now immutable). Do not take a replacement in that case.
      const liveTarget = choice ? _findUnitById(g, target.id) : target;
      if (choice && !canTransform(liveTarget)) return false;
      deck.splice(0, top.length);
      const rest = top.filter((c) => c !== choice);
      _shuffleInPlace(rest, 'Shapeshift');
      deck.push(...rest);
      if (!choice) {
        pushLog(g, minions.length ? 'Shapeshift — the minion keeps its current form.' : 'Shapeshift finds no suitable form.');
        return;
      }
      const originalName = liveTarget.name;
      helpers?.transformIntoPhysicalForm?.(g,liveTarget,choice,pid);
      pushLog(g, `${originalName} transforms into ${choice.name}.`);
    },
  },

  // Snowball — piercing projectile that gathers units, then bursts
  {
    code: 'SNOWBALL',
    targeting: 'none',
    async resolve(ctx) {
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const caster = findCaster(g, pid);
      if (!caster) { pushLog(g, 'Snowball fizzles — no caster found.'); return; }
      const dir = await _chooseCardinalDirection(g, pid, 'Snowball — choose a direction (N,S,E,W):');
      if (!dir) { pushLog(g, 'Snowball cancelled.'); return; }
      getSpellHostHelpers()?.resolveSnowball?.(g,pid,caster,dir);
    },
  },

  // Tactical Move is registered by App alongside the authoritative step/Storyline engine.

  // Whirlwind — rotate units/artifacts in 2×2 area
  // Waypoint Portal uses the live site-identity resolver in App.tsx.

  // Cloud Spirit — Minion (Air) — Airborne, Movement +2
  {
    code: 'CLOUD_SPIRIT',
    targeting: 'none',
    resolve(ctx) {
      const g: any = ctx.state;
    const pid: any = ctx.pid;
      const av = g.avatars?.[pid]; if (!av) return;
      const cell = g.board[av.y][av.x];
      const token = {
        id: Math.random().toString(36).slice(2, 9),
        kind: 'Token' as const, name: 'Cloud Spirit', element: 'Air',
        player: pid, x: av.x, y: av.y, region: 'surface', tapped: false,
        power: 2, atk: 2, def: 2, airborne: true, movementPlus: 2,
        carrying: [] as string[], summonedThisTurn: true,
      };
      cell.units.push(token);
      g.log.unshift(`Cloud Spirit materializes at (${av.x + 1}, ${av.y + 1}).`);
    },
  },

  {
  code: 'DISPEL',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;

    // Dispel centers on the clicked tile; we ignore caster range.
    // Region: artifacts respect the current view; auras live on surface.
    const tx = params.x;
    const ty = params.y;
    const region = g.viewRegion as 'surface' | 'underground' | 'underwater' | 'void';

    // Build the 2-step (Chebyshev ≤ 2) neighborhood around (tx,ty)
    const inRange = new Set<string>();
    const key = (x:number,y:number) => `${x},${y}`;
    for (let y = ty - 2; y <= ty + 2; y++) {
      for (let x = tx - 2; x <= tx + 2; x++) {
        if (x < 0 || y < 0 || y >= g.height || x >= g.width) continue;
        // Chebyshev distance
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) <= 2) inRange.add(key(x,y));
      }
    }
  
    

    // ---- AURAS (surface only): destroy any aura that covers ANY tile in the 2-step neighborhood
    const destroyedAuras: any[] = [];
    for (let i = g.auras.length - 1; i >= 0; i--) {
      const a = g.auras[i];
      if (a.shape !== '2x2') continue;                    // your engine’s auras are 2×2
      if (region !== 'surface') continue;                 // auras exist on surface only
      const ax = a.anchor.x, ay = a.anchor.y;
      const tiles = [
        key(ax,     ay),
        key(ax + 1, ay),
        key(ax,     ay + 1),
        key(ax + 1, ay + 1),
      ];
      if (tiles.some(tk => inRange.has(tk))) {
        destroyedAuras.push(a);
        g.auras.splice(i, 1);
        releaseAuraSourceCard(g, a);
      }
    }

    // ---- ARTIFACTS: destroy any artifact at any tile in the 2-step neighborhood in the current view region
    // Includes *carried* artifacts (their x,y,region track their carrier).
    const destroyedArtifacts: any[] = [];
    const toDestroy = g.artifacts.filter((art: any) => inRange.has(key(art.x, art.y)) && art.region === region);
    for (const art of toDestroy) {
      // Remove from any carrier
      if (art.carriedBy) {
        const carrier = g.board.flat().flatMap((c: any) => c.units).find((u: any) => u.id === art.carriedBy);
        if (carrier && Array.isArray((carrier as any).carrying)) {
          (carrier as any).carrying = (carrier as any).carrying.filter((id: string) => id !== art.id);
        }
      }
      // Remove from surface list if present
      const cell = g.board[art.y]?.[art.x];
      if (cell && Array.isArray(cell.artifacts)) {
        cell.artifacts = cell.artifacts.filter((s: any) => s.id !== art.id);
      }
      // Remove from global artifacts
      const idx = g.artifacts.findIndex((z: any) => z.id === art.id);
      if (idx >= 0) {
        destroyedArtifacts.push(art);
        g.artifacts.splice(idx, 1);
      }
    }

    const nA = destroyedAuras.length;
    const nR = destroyedArtifacts.length;
    if (nA === 0 && nR === 0) {
      g.log.unshift(`Dispel at (${tx + 1}, ${ty + 1}) found no auras or artifacts within two steps.`);
      return;
    }
    if (nA > 0) g.log.unshift(`Dispel destroys ${nA} aura(s) within two steps of (${tx + 1}, ${ty + 1}).`);
    if (nR > 0) g.log.unshift(`Dispel destroys ${nR} artifact(s) within two steps of (${tx + 1}, ${ty + 1}).`);
  },
},

  {
  code: 'OVERPOWER',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;

    // Units at the clicked tile in the current viewRegion (allow Avatar or Token)
    const region = g.viewRegion;
    const list = g.board?.[params.y]?.[params.x]?.units?.filter((u: any) => u.region === region) || [];
    if (!list.length) { g.log.unshift('Overpower: no unit here.'); return; }

    // Target must be friendly ("ally")
    const target = await chooseMagicUnit(ctx,'Overpower',list.filter((u:any)=>u.player===pid));
    if (!target) return false;

    ctx.chooseUnits?.([target]);
    // Apply a temporary power bonus for this turn only
    target._tempPowerBonus = (target._tempPowerBonus ?? 0) + 2;
    g.log.unshift(`Overpower: ${target.name} gets +2 power this turn.`);
  },
},

{
  code: 'WHIRLING_BLADES',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return false;
    const { state: g, pid } = ctx;
    const prepare = getSpellHostHelpers()?.prepareWhirlingBlades;
    if (!prepare) return false;
    const region = params.targetRegion ?? g.viewRegion;
    const tileUnits = unitsAtTileInRegion(g, params.x, params.y, region);
    const self = await chooseMagicUnit(ctx, 'Whirling Blades', tileUnits.filter((u: any) => u.player === pid));
    if (!self) return false;

    ctx.chooseUnits?.([self]);
    prepare(g, pid, self);
    return true;
  },
},

{
  code:'SLEEP',targeting:'click-unit',async resolve(ctx,params){
    if(params.kind!=='click')return false;const g:any=ctx.state,caster=findCaster(g,ctx.pid);if(!caster)return false;
    const region=(params as any).targetRegion??g.viewRegion??caster.region;
    const target=await chooseMagicUnit(ctx,'Sleep',unitsAtTileInRegion(g,params.x,params.y,region).filter((u:any)=>u.kind!=='Avatar'));
    if(!target||!getSpellHostHelpers()?.resolveSleep?.(g,caster,target))return false;ctx.chooseUnits?.([target]);return true;
  },
},

{
  code: 'CONE_OF_FLAME',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const host = getSpellHostHelpers();
    const caster = host?.casterPosition?.(g, pid) ?? findCaster(g, pid);
    if (!caster) { pushLog(g, 'Cone of Flame fizzles — no caster found.'); return false; }

    const dir = await _chooseCardinalDirection(g, pid, 'Cone of Flame — choose a direction (N, S, E, W):');
    if (!dir) return false;
    const deltas = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
    const [fx, fy] = deltas[dir];
    const region = caster.region ?? caster.location?.region ?? g.viewRegion ?? 'surface';
    // Read the printed grid from the caster outward: 5, 3/3/3,
    // then 1/1/1/1/1. This is an area, not a projectile.
    const grid = [5, 3, 1].flatMap((damage, row) =>
      Array.from({ length: 2 * row + 1 }, (_, column) => {
        const lateral = column - row;
        return { dx: (row + 1) * fx + lateral * fy, dy: (row + 1) * fy - lateral * fx, damage };
      }));
    const victims = collectDamageGrid(grid, (dx, dy) => {
      const x = caster.x + dx, y = caster.y + dy;
      return insideBoard(g, x, y) ? unitsAtTileInRegion(g, x, y, region) : [];
    });
    const applyDamage = () => {
      for (const hit of victims.values()) damage(g, hit.unit, hit.damage, { sourceElement: 'Fire', sourceMagic: true });
    };
    if (host?.withSimultaneousDamage) host.withSimultaneousDamage(g, applyDamage);
    else applyDamage();
    pushLog(g, `Cone of Flame sears ${victims.size} unit(s) toward the ${dir}.`);
    return true;
  },
},

{
  code: 'FLAME_WAVE',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const row = params.y;
    if (typeof row !== 'number') { pushLog(g, 'Flame Wave needs a target row.'); return; }

    let hits = 0;
    for (let x = 0; x < g.width; x++) {
      if (!insideBoard(g, x, row)) continue;
      const cell = cellOfBoard(g, x, row);
      if (!cell?.site || cell.site.rubble) continue;
      const units = unitsAtTileInRegion(g, x, row, 'surface');
      if (!Array.isArray(units) || units.length === 0) continue;
      for (const unit of units) {
        damage(g, unit, 4, { sourceElement: 'Fire' });
        hits += 1;
      }
    }

    if (hits === 0) pushLog(g, `Flame Wave washes over vacant sites on row ${row + 1}.`);
    else pushLog(g, `Flame Wave engulfs ${hits} unit(s) along row ${row + 1}.`);
  },
},

{
  code: 'INFILTRATE',
  targeting: 'click-unit',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion ?? 'surface';
    const list = unitsAtTileInRegion(g, params.x, params.y, region)
      .filter((u: any) => u.kind !== 'Avatar');
    if (!list.length) { pushLog(g, 'Infiltrate: target an enemy minion.'); return; }

    const target = list.find((u: any) => u.player !== pid);
    if (!target) { pushLog(g, 'Infiltrate: choose an enemy minion.'); return; }

    const original = target.player;
    const prevStealth = !!target.stealth;
    if(!getSpellHostHelpers()?.updateUnitControlGrant?.(g,target,pid,'infiltrate'))target.player = pid;
    if (!_canGainStealth(target)) {
      pushLog(g, `${target.name} cannot gain Stealth (suppressed).`);
    } else {
      _grantStealth(g, target);
    }
    _tapUnit(g, target);
    if (target.kind !== 'Avatar') target.interactedThisTurn = true;
    (target as any)._infiltrate = { originalPid: original, prevStealth };

    pushLog(g, `${target.name} is infiltrated and now fights for you until it no longer has Stealth.`);
  },
},

{
  code: 'DISENCHANT',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Disenchant fizzles — no caster found.'); return; }

    const region = g.viewRegion ?? caster.region ?? 'surface';
    const originX = caster.x ?? caster.location?.x ?? 0;
    const originY = caster.y ?? caster.location?.y ?? 0;
    const dx = params.x - originX;
    const dy = params.y - originY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 2) {
      pushLog(g, 'Disenchant must target a location within two steps of the caster.');
      return;
    }

    const cell = cellOfBoard(g, params.x, params.y);
    if (!cell) { pushLog(g, 'Disenchant: invalid tile.'); return; }

    let auraCount = 0;
    if (Array.isArray(g.auras)) {
      for (let i = g.auras.length - 1; i >= 0; i--) {
        const aura = g.auras[i];
        if (!aura || aura.shape !== '2x2') continue;
        const ax = aura.anchor.x;
        const ay = aura.anchor.y;
        const coversTile = params.x >= ax && params.x <= ax + 1 && params.y >= ay && params.y <= ay + 1;
        if (coversTile) {
          auraCount++;
          g.auras.splice(i, 1);
          removeAuraFromBoard(g, aura.id);
          releaseAuraSourceCard(g, aura);
        }
      }
    }

    const destroyedArtifacts: any[] = [];
    if (Array.isArray(g.artifacts)) {
      const victims = g.artifacts.filter((art: any) => art.x === params.x && art.y === params.y && art.region === region);
      for (const art of victims) {
        if (art.carriedBy) {
          const carrier = g.board.flat().flatMap((c: any) => c.units || []).find((u: any) => u.id === art.carriedBy);
          if (carrier && Array.isArray(carrier.carrying)) {
            carrier.carrying = carrier.carrying.filter((id: string) => id !== art.id);
          }
        }
        const surface = cellOfBoard(g, art.x, art.y);
        if (surface && Array.isArray(surface.artifacts)) {
          surface.artifacts = surface.artifacts.filter((other: any) => other.id !== art.id);
        }
        const idx = g.artifacts.findIndex((other: any) => other.id === art.id);
        if (idx >= 0) {
          destroyedArtifacts.push(art);
          g.artifacts.splice(idx, 1);
        }
      }
    }

    if (!auraCount && destroyedArtifacts.length === 0) {
      pushLog(g, `Disenchant at (${params.x + 1}, ${params.y + 1}) finds nothing to destroy.`);
      return;
    }
    if (auraCount) pushLog(g, `Disenchant destroys ${auraCount} aura(s) at (${params.x + 1}, ${params.y + 1}).`);
    if (destroyedArtifacts.length) pushLog(g, `Disenchant shatters ${destroyedArtifacts.length} artifact(s) at (${params.x + 1}, ${params.y + 1}).`);
  },
},

{
  code: 'RAISE_DEAD',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const cemetery: any[] = g.cemetery?.[pid] ?? [];
    const corpses = cemetery.filter((c: any) => c && c.kind === 'Unit');
    if (corpses.length === 0) { pushLog(g, 'Raise Dead finds no minions in your cemetery.'); return; }

    const card = await _randomElement(ctx, corpses, 'Raise Dead', corpses.map(c => c.name));
    const idx = card ? cemetery.findIndex((c: any) => c.id === card.id) : -1;
    if (!card || idx < 0) return;
    cemetery.splice(idx, 1);

    const av = g.avatars?.[pid];
    if (!av) { pushLog(g, 'Raise Dead fizzles — avatar not found.'); return; }

    const token: any = {
      id: _rngId(),
      kind: 'Token',
      name: card.name,
      element: card.element ?? 'Earth',
      player: pid,
      x: av.x,
      y: av.y,
      region: (av as any).region ?? 'surface',
      tapped: false,
      power: card.power ?? card.atk ?? card.def ?? 0,
      atk: card.atk,
      def: card.def,
      airborne: card.airborne,
      burrowing: card.burrowing,
      submerge: card.submerge,
      voidwalk: card.voidwalk,
      movementPlus: card.movementPlus,
      ranged: card.ranged,
      stealth: card.stealth,
      lethal: card.lethal,
      spellcaster: (card as any).spellcaster,
      provides: (card as any).provides ? [...(card as any).provides] : undefined,
      carrying: [],
      summonedThisTurn: true,
      damage: 0,
      image: card.image,
    };
    token._srcCard = card;

    const cell = cellOfBoard(g, av.x, av.y);
    (cell.units ??= []).push(token);
    pushLog(g, `Raise Dead summons ${token.name} beside your avatar.`);
  },
},

// Telekinesis uses the shared physical carrier/ownership pipeline in App.tsx.

{
  code: 'FIREBOLTS',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Firebolts fizzles — no caster found.'); return false; }
    const helpers = getSpellHostHelpers();
    const emitProjectileFx = typeof helpers?.emitProjectileFx === 'function' ? helpers.emitProjectileFx : null;
    const shootCustomProjectile = typeof helpers?.shootCustomProjectile === 'function' ? helpers.shootCustomProjectile : null;
    const selectOne = typeof helpers?.selectOne === 'function' ? helpers.selectOne : null;
    const requestSync = typeof helpers?.requestGameSync === 'function' ? helpers.requestGameSync : null;

    const directions = [
      { label: 'North', dir: 'N', delta: [0, -1] as [number, number] },
      { label: 'South', dir: 'S', delta: [0, 1] as [number, number] },
      { label: 'East', dir: 'E', delta: [1, 0] as [number, number] },
      { label: 'West', dir: 'W', delta: [-1, 0] as [number, number] },
    ];

    const runFirebolts = async (dirInfo: { dir: string; delta: [number, number] }) => {
      const region = caster.region ?? 'surface';
      if (shootCustomProjectile && Number.isFinite(caster.x) && Number.isFinite(caster.y)) {
        for (let shot = 1; shot <= 3; shot++) {
          await shootCustomProjectile(g, {
            from: {
              x: caster.x,
              y: caster.y,
              region,
            },
            dir: dirInfo.dir as 'N' | 'S' | 'E' | 'W',
            amount: 1,
            label: `Firebolts (${shot}/3)`,
            opts: {
              sourceUnit: caster,
              sourceElement: 'Fire',
              projectileStyle: 'fire',
            },
          });
        }
        if (requestSync) requestSync();
        return;
      }
      const ignoreStealth = ignoreStealthLocal(g, caster);
      const [dx, dy] = dirInfo.delta;

      for (let shot = 1; shot <= 3; shot++) {
        let x = caster.x;
        let y = caster.y;
        let hit = false;
        while (insideBoard(g, x + dx, y + dy)) {
          x += dx;
          y += dy;
          const targets = unitsAtTileInRegion(g, x, y, region).filter((u: any) => ignoreStealth || !(u as any).stealth);
          if (!targets.length) continue;

          let target = targets[0];
          if (targets.length > 1 && selectOne) {
            const picked = await selectOne({
              title: 'Firebolts',
              message: `Shot ${shot}/3 — choose a target.`,
              options: targets.map((u: any, i: number) => ({
                label: `${u.name} (P${u.player})`,
                value: i,
              })),
              allowCancel: true,
              cancelLabel: 'Default Target',
            });
            if (picked != null && picked >= 0 && picked < targets.length) {
              target = targets[picked];
            }
          }

          const amount = lethalAmountLocal(g, caster, target, 1);
          if (emitProjectileFx) {
            emitProjectileFx(g, {
              fromX: caster.x,
              fromY: caster.y,
              toX: x,
              toY: y,
              style: 'fire',
              hit: true,
              pid,
              cardName: 'Firebolts',
              source: 'spell',
            });
          }
          damage(g, target, amount, { sourceElement: 'Fire' });
          pushLog(g, `Firebolts (${shot}/3) hits ${target.name} for ${amount >= 999 ? 'lethal' : '1'}.`);
          hit = true;
          break;
        }
        if (!hit) {
          if (emitProjectileFx) {
            emitProjectileFx(g, {
              fromX: caster.x,
              fromY: caster.y,
              toX: x,
              toY: y,
              style: 'fire',
              hit: false,
              pid,
              cardName: 'Firebolts',
              source: 'spell',
            });
          }
          pushLog(g, `Firebolts (${shot}/3) flies harmlessly away.`);
        }
      }
      if (requestSync) requestSync();
    };

    const pendingDir = (g as any)._pendingFireboltsDir as 'N' | 'S' | 'E' | 'W' | undefined;
    if (pendingDir) {
      delete (g as any)._pendingFireboltsDir;
      const dirInfo = directions.find(entry => entry.dir === pendingDir);
      if (dirInfo) {
        void (async () => {
          try {
            await runFirebolts(dirInfo);
          } catch (err) {
            pushLog(g, 'Firebolts fizzles unexpectedly.');
            if (requestSync) requestSync();
            // eslint-disable-next-line no-console
            console.error('Firebolts resolve failed:', err);
          }
        })();
        return;
      }
    }

    const dir = await _chooseCardinalDirection(g, pid, 'Firebolts direction (N, S, E, W)?');
    if (!dir) { pushLog(g, 'Firebolts cancelled.'); if (requestSync) requestSync(); return; }
    const delta = dir === 'N' ? [0, -1] : dir === 'S' ? [0, 1] : dir === 'E' ? [1, 0] : [-1, 0];
    void (async () => {
      try {
        await runFirebolts({ dir, delta: delta as [number, number] });
      } catch (err) {
        pushLog(g, 'Firebolts fizzles unexpectedly.');
        if (requestSync) requestSync();
        // eslint-disable-next-line no-console
        console.error('Firebolts resolve failed:', err);
      }
    })();
  },
},

{
  code: 'BLAZE',
  targeting: 'click-unit',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const helpers = getSpellHostHelpers() as any;
    const selectOne = typeof helpers?.selectOne === 'function' ? helpers.selectOne : null;
    const requestSync = typeof helpers?.requestGameSync === 'function' ? helpers.requestGameSync : null;
    const allies = unitsAtTileInRegion(g, params.x, params.y, region).filter(
      (u: any) => u.player === pid
    );
    if (!allies.length) { pushLog(g, 'Blaze: target a friendly ally.'); return; }

    const applyBlaze = (unit: any) => {
      ctx.chooseUnits?.([unit]);
      unit.movementPlus = (unit.movementPlus ?? 0) + 2;
      (unit as any)._madDashBonus = ((unit as any)._madDashBonus ?? 0) + 2;
      (unit as any)._madDashTurn = g.turn;
      (unit as any)._blazeActive = { pid, turn: g.turn, damage: 2 };
      pushLog(g, `${unit.name} ignites with Blaze — +2 movement, cannot be intercepted, and scorches its path.`);
      if (requestSync) requestSync();
    };

    if (allies.length === 1 || !selectOne) {
      applyBlaze(allies[0]);
      return;
    }

    void (async () => {
      const choice = await selectOne({
        title: 'Blaze',
        message: 'Choose an allied unit to ignite.',
        options: allies.map((u: any, i: number) => ({
          label: `${u.name} (P${u.player})`,
          value: i,
        })),
        allowCancel: true,
        cancelLabel: 'Cancel',
      });
      if (choice == null || choice < 0 || choice >= allies.length) {
        pushLog(g, 'Blaze is cancelled.');
        if (requestSync) requestSync();
        return;
      }
      applyBlaze(allies[choice]);
    })();
  },
},

{
  code: 'CHARGE',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const list = g.board?.[params.y]?.[params.x]?.units?.filter((u: any) => u.region === region && u.player === pid) || [];
    if (!list.length) { pushLog(g, 'Charge: target a friendly unit.'); return; }
    const target = await chooseMagicUnit(ctx,'Charge',list);
    if (!target) return false;
    if (target.kind === 'Avatar') { pushLog(g, 'Charge has no effect on your avatar.'); return; }

    ctx.chooseUnits?.([target]);
    target.summonedThisTurn = false;
    target._chargeGrantedTurn = g.turn;
    target._chargeGrantedTurnNumber = _currentTurnNumber(g);
    target.charge = true;
    pushLog(g, `${target.name} gains Charge this turn.`);
  },
},

{
  code: 'DIVINE_HEALING',
  targeting: 'none',
  resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const av = g.avatars?.[pid];
    if (!av) { pushLog(g, 'Divine Healing fizzles — avatar not found.'); return; }
    if (av.deathsDoor) { pushLog(g, 'Divine Healing has no effect — your avatar is at Death\'s Door.'); return; }
    const healed = _healAvatarLifeLocal(g, pid, 7);
    pushLog(g, `Divine Healing restores ${healed} life to ${av.name}.`);
  },
},

{
  code: 'SCORCHED_EARTH',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const width = g.width ?? 0;
    const height = g.height ?? 0;
    const candidates: Array<{ x: number; y: number; name: string; id: string }> = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const cell = cellOfBoard(g, x, y);
        const site = cell?.site;
        if (!site || site.rubble) continue;
        if (site.controller !== pid) continue;
        candidates.push({ x, y, id:site.id, name: site.name ?? 'Site' });
      }
    }

    if (candidates.length === 0) {
      pushLog(g, 'Scorched Earth: you control no standing sites.');
      return;
    }

    const picked = await _selectManyIndicesLocal(
      g,
      pid,
      'Scorched Earth',
      'Choose which of your controlled sites to destroy. Leave empty to destroy none.',
      candidates.map((entry) => `${entry.name} @ (${entry.x + 1}, ${entry.y + 1})`),
      { allowEmpty: true, confirmLabel: 'Destroy', cancelLabel: 'Cancel' },
    );
    if (picked == null) {
      pushLog(g, 'Scorched Earth cancelled.');
      return;
    }
    const selected=picked.map(i=>candidates[i]).filter(Boolean);
    getSpellHostHelpers()?.razeScorchedSites?.(g,pid,selected);
  },
},

{
  code: 'SPIN_ATTACK',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const units = g.board?.[params.y]?.[params.x]?.units?.filter((u: any) => u.region === region) || [];
    if (!units.length) { pushLog(g, 'Spin Attack: no units here.'); return; }
    const ally = await chooseMagicUnit(ctx,'Spin Attack',units.filter((u:any)=>u.player===pid));
    if (!ally) return false;
    const enemies=[...new Map<string,any>(units.filter((u:any)=>u.player!==pid).map((u:any)=>[u.id,u])).values()];
    ctx.chooseUnits?.([ally]);getSpellHostHelpers()?.strikeEachUnitSimultaneously?.(g,ally,enemies);
  },
},

{
  code: 'GRAPPLE_SHOT',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const list = g.board?.[params.y]?.[params.x]?.units?.filter((u: any) => u.region === region && u.player === pid) || [];
    if (!list.length) { pushLog(g, 'Grapple Shot: target a friendly unit.'); return; }
    const ally = list[0];
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Grapple Shot fizzles — no caster found.'); return; }
    const dir = await _chooseCardinalDirection(g, pid, 'Grapple Shot — choose a direction (N, S, E, W):');
    if (!dir) { pushLog(g, 'Grapple Shot cancelled.'); return; }

    const delta = dir === 'N' ? [0, -1] : dir === 'S' ? [0, 1] : dir === 'E' ? [1, 0] : [-1, 0];

    let x = ally.x;
    let y = ally.y;
    let struck: any = null;
    while (insideBoard(g, x + delta[0], y + delta[1])) {
      x += delta[0];
      y += delta[1];
      const foes = unitsAtTileInRegion(g, x, y, region).filter((u: any) => u.player !== pid);
      if (!foes.length) continue;
      struck = foes[0];
      pushLog(g, `Grapple Shot latches onto ${struck.name}.`);
      break;
    }

    if (!struck) {
      pushLog(g, 'Grapple Shot misses and the rope retracts.');
      return;
    }

    _moveUnitTo(g, caster, struck.x, struck.y, struck.region);
    pushLog(g, `${caster.name} is yanked to (${struck.x + 1}, ${struck.y + 1}).`);
    _moveUnitTo(g, ally, struck.x, struck.y, struck.region);
    pushLog(g, `${ally.name} is dragged to (${struck.x + 1}, ${struck.y + 1}).`);

    const cell = cellOfBoard(g, struck.x, struck.y);
    const stillThere = cell.units?.find((u: any) => u.id === struck.id);
    if (stillThere) {
      const casterSwing = lethalAmountLocal(g, caster, stillThere, caster.atk ?? caster.power ?? 0);
      damage(g, stillThere, casterSwing);
      pushLog(g, `${caster.name} strikes ${stillThere.name} for ${casterSwing >= 999 ? 'lethal damage' : casterSwing}.`);
      const shouldStrike = await _confirmLocal(
        g,
        pid,
        'Grapple Shot',
        `${ally.name} may also strike ${stillThere.name}.`,
        { confirmLabel: 'Strike', cancelLabel: 'Hold' },
      );
      if (!shouldStrike) {
        pushLog(g, `${ally.name} holds position without striking ${stillThere.name}.`);
        return;
      }
      const swing = lethalAmountLocal(g, ally, stillThere, ally.atk ?? ally.power ?? 0);
      damage(g, stillThere, swing);
      pushLog(g, `${ally.name} strikes ${stillThere.name} for ${swing >= 999 ? 'lethal damage' : swing}.`);
      return;
    }
    pushLog(g, `${ally.name} arrives but the foe slips free.`);
  },
},

{
  code: 'PLAGUE_OF_FROGS',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return false;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const casterRegion = g.viewRegion ?? 'surface'; // The casting host temporarily uses the caster's region.
    const region = params.targetRegion ?? casterRegion;
    if (!canChoosePlagueOfFrogsLocation(g, pid, params.x, params.y, region)) {
      pushLog(g, PLAGUE_OF_FROGS_LOCATION_MESSAGE);
      return false;
    }
    const cell = cellOfBoard(g, params.x, params.y);
    const hostSummon = getSpellHostHelpers()?.summonFrogToken;
    let count = 0;
    for (let index = 0; index < 7; index += 1) {
      if (hostSummon) {
        if (hostSummon(g, pid, params.x, params.y, region)) count += 1;
        continue;
      }
      const frog = {
        id: _rngId(),
        kind: 'Token' as const,
        name: 'Frog',
        element: 'Water',
        player: pid,
        x: params.x,
        y: params.y,
        region,
        tapped: false,
        power: 0,
        atk: 0,
        def: 0,
        submerge: true,
        carrying: [] as string[],
        summonedThisTurn: true,
        damage: 0,
        image: '/assets/Frog.png',
      };
      (cell.units ??= []).push(frog);
      count++;
    }
    const explanation = count > 0 && region !== casterRegion ? ' Its tokens can be summoned outside the caster’s region.' : '';
    pushLog(g, `Plague of Frogs summons ${count} Frog token(s) together at (${params.x + 1}, ${params.y + 1}) ${region}.${explanation}`);
    return true;
  },
},

{
  code: 'GIGANTISM',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const list = g.board?.[params.y]?.[params.x]?.units?.filter((u: any) => u.region === region && u.player === pid) || [];
    if (!list.length) { pushLog(g, 'Gigantism: target a friendly unit.'); return; }
    const target = await chooseMagicUnit(ctx,'Gigantism',list);
    if (!target) return false;
    ctx.chooseUnits?.([target]);
    if (getSpellHostHelpers()?.cannotModifyUnit?.(g,target)) return;
    (target as any)._tempPowerBonus = ((target as any)._tempPowerBonus ?? 0) + 6;
    pushLog(g, `Gigantism grants ${target.name} +6 power this turn.`);
  },
},

{
  code: 'FADE',
  targeting: 'click-unit',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const cell = cellOfBoard(g, params.x, params.y);
    const units = cell?.units?.filter((u: any) => u.region === region) || [];
    const ally = units.find((u: any) => u.player === pid && u.kind !== 'Avatar');
    if (!ally) { pushLog(g, 'Fade: target a friendly minion.'); return; }
    const granted = _canGainStealth(ally);
    if (granted) {
      _grantStealth(g, ally);
      pushLog(g, `${ally.name} fades into the shadows.`);
    } else {
      pushLog(g, `${ally.name} cannot gain Stealth (suppressed).`);
    }
    const site = cell?.site;
    if (site && site.controller != null && site.controller !== pid) {
      const drawn = _drawFromSpellbook(g, pid, 1);
      if (drawn > 0) pushLog(g, 'Fade — drew 1 card for occupying an enemy site.');
      else pushLog(g, 'Fade — no cards left to draw.');
    }
  },
},

{
  code: 'FLANKING_MANEUVER',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click' || !insideBoard(ctx.state, params.x, params.y)) return false;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const title = 'Flanking Maneuver';
    const helpers = getSpellHostHelpers();
    const region = params.targetRegion ?? g.viewRegion ?? 'surface';
    const allies = unitsAtTileInRegion(g, params.x, params.y, region).filter(unit => unit.player === pid);
    const indices = allies.length > 1 ? await _selectManyIndicesLocal(
      g, pid, title, 'Choose any allies at this location to teleport.',
      allies.map(unit => unit.name),
      { initialSelected: allies.map((_, index) => index), allowEmpty: true, confirmLabel: 'Choose destination', cancelLabel: 'Skip teleport' },
    ) : allies.map((_, index) => index);
    const travelers = [...new Set(indices ?? [])].map(index => allies[index]);

    if (travelers.length) {
      const deltas = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
      const destinations = deltas.flatMap(([dx, dy]) => {
        const x = params.x + dx, y = params.y + dy;
        if (!insideBoard(g, x, y)) return [];
        const site = cellOfBoard(g, x, y).site;
        const regions = site ? ['surface', isSiteWaterLocal(g, site, x, y) ? 'underwater' : 'underground'] : ['void'];
        return regions.filter(destination => travelers.every(unit =>
          (unit.kind !== 'Avatar' || destination === 'surface') && !helpers?.avatarQuestBlocksDepth?.(g, unit, destination)
        )).map(region => ({ x, y, region }));
      });
      let index: number | null = null;
      if (_isCpuPlayerLocal(g, pid)) {
        index = destinations.findIndex(({ x, y, region }) => {
          const cell = cellOfBoard(g, x, y);
          return travelers.every(unit => _regionAllowedForUnitAtCell(g, unit, region, cell, x, y));
        });
      } else if (destinations.length) {
        index = await _selectOneIndexLocal(
          g, pid, title, 'Choose one location a knight’s move away for the selected allies.',
          destinations.map(destination => `(${destination.x + 1}, ${destination.y + 1}) · ${destination.region}`),
          { allowCancel: true, cancelLabel: 'Skip teleport' },
        );
      }
      const dest = index == null ? null : destinations[index];
      if (dest) {
        const travelerIds = new Set(travelers.map(unit => unit.id));
        const present = unitsAtTileInRegion(g, params.x, params.y, region)
          .filter(unit => unit.player === pid && travelerIds.has(unit.id));
        ctx.chooseUnits?.(present);
        const moved = present.filter(unit => _moveUnitTo(g, unit, dest.x, dest.y, dest.region, { teleport: true }));
        if (moved.length) pushLog(g, `Flanking Maneuver teleports ${moved.length} unit(s) to (${dest.x + 1}, ${dest.y + 1}) · ${dest.region}.`);
        for (const unit of moved) helpers?.enforceUnitRegionSurvival?.(g, unit, title);
      }
    }

    const drawn = await _drawCards(g, pid, title);
    if (drawn > 0) pushLog(g, 'Flanking Maneuver — drew 1 card.');
    helpers?.requestGameSync?.();
    return true;
  },
},

{
  code: 'MORTALITY',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Mortality fizzles — no caster found.'); return; }
    const dist = Math.max(Math.abs(caster.x - params.x), Math.abs(caster.y - params.y));
    if (dist > 2) { pushLog(g, 'Mortality: target out of range (2).'); return; }
    const region = g.viewRegion;
    const units = unitsAtTileInRegion(g, params.x, params.y, region).filter((u: any) => u.kind !== 'Avatar');
    const mortals = units.filter(_isMortalUnit);
    if (!mortals.length) { pushLog(g, 'Mortality finds no Mortal minions to destroy.'); return; }
    for (const target of mortals) {
      const lethal = unitThresholdHPPlus(g, target);
      damage(g, target, lethal);
      pushLog(g, `Mortality claims ${target.name}.`);
    }
  },
},

{
  code: 'OCCULT_RITUAL',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const units = unitsAtTileInRegion(g, params.x, params.y, region);
    const count = units.filter((u: any) => u.player === pid && _isSpellcasterUnitLocal(g, u)).length;
    if (count <= 0) { pushLog(g, 'Occult Ritual: no allied Spellcasters at this location.'); return; }
    const gain = getSpellHostHelpers()?.gainMana;
    if (gain) gain(g, pid, 2 * count);
    else g.mana[pid] = (g.mana[pid] ?? 0) + (2 * count);
    pushLog(g, `Occult Ritual yields (${2 * count}) mana this turn.`);
  },
},

{
  code: 'PSIONIC_BLAST',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const units = unitsAtTileInRegion(g, params.x, params.y, region).filter((u: any) => u.kind !== 'Avatar');
    if (!units.length) { pushLog(g, 'Psionic Blast: no minions at the target location.'); return; }
    for (const unit of units) {
      damage(g, unit, 1);
    }
    (g as any)._disableAreas ??= [];
    (g as any)._disableAreas.push({ x: params.x, y: params.y, expiresOnPid: pid });
    pushLog(g, `Psionic Blast wracks ${units.length} minion(s) and leaves the area disabled until your next turn.`);
  },
},

{
  code: 'RAIN_OF_ARROWS',
  targeting: 'none',
  resolve(ctx) {
    const g: any = ctx.state;
    let hits = 0;
    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < g.width; x++) {
        const cell = cellOfBoard(g, x, y);
        for (const unit of cell.units || []) {
          if (unit.region === 'surface' && unit.kind !== 'Avatar') {
            damage(g, unit, 1);
            hits++;
          }
        }
      }
    }
    if (hits > 0) pushLog(g, `Rain of Arrows pelts ${hits} aboveground minion(s).`);
    else pushLog(g, 'Rain of Arrows finds no aboveground minions to strike.');
  },
},

{
  code: 'UNLIKELY_ALLIANCE',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const rarities = new Set<string>();
    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < g.width; x++) {
        const cell = cellOfBoard(g, x, y);
        for (const unit of cell.units || []) {
          if (unit.player !== pid || unit.kind === 'Avatar') continue;
          const source = (unit as any)._srcCard;
          const rarity = (unit as any).rarity ?? source?.rarity;
          if (typeof rarity === 'string' && rarity.trim()) rarities.add(rarity.trim());
        }
      }
    }
    if (!rarities.size) { pushLog(g, 'Unlikely Alliance: no allied minions with recorded rarities.'); return; }
    const drawn = (await getSpellHostHelpers()?.drawCards?.(g, pid, rarities.size, 'Unlikely Alliance')) ?? 0;
    if (drawn > 0) pushLog(g, `Unlikely Alliance draws ${drawn} card(s) for diverse allies.`);
    else pushLog(g, 'Unlikely Alliance — no cards left to draw.');
  },
},

{
  code: 'MINOR_EXPLOSION',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Minor Explosion fizzles — no caster found.'); return; }
    const dist = Math.max(Math.abs(caster.x - params.x), Math.abs(caster.y - params.y));
    if (dist > 2) { pushLog(g, 'Minor Explosion: target out of range (2).'); return; }
    const region = g.viewRegion;
    const units = unitsAtTileInRegion(g, params.x, params.y, region);
    if (!units.length) { pushLog(g, 'Minor Explosion: empty location.'); return; }
    for (const unit of units) {
      damage(g, unit, 3);
    }
    pushLog(g, `Minor Explosion blasts ${units.length} unit(s) for 3 damage at (${params.x + 1}, ${params.y + 1}).`);
  },
},

{
  code: 'EXORCISM',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Exorcism fizzles — no caster found.'); return; }
    const dist = Math.max(Math.abs(caster.x - params.x), Math.abs(caster.y - params.y));
    if (dist > 2) { pushLog(g, 'Exorcism: target out of range (2).'); return; }
    const region = g.viewRegion;
    const units = unitsAtTileInRegion(g, params.x, params.y, region).filter((u: any) => u.kind !== 'Avatar');
    const targets = units.filter(_isDemonOrUndead);
    if (!targets.length) { pushLog(g, 'Exorcism finds no Demons or Undead to banish.'); return; }
    for (const unit of targets) {
      const prevFlag = (unit as any)._banishOnDeath;
      (unit as any)._banishOnDeath = true;
      const lethal = unitThresholdHPPlus(g, unit) + 999;
      damage(g, unit, lethal);
      const stillPresent = cellOfBoard(g, params.x, params.y).units?.some((u: any) => u.id === unit.id);
      if (stillPresent) {
        if (prevFlag === undefined) delete (unit as any)._banishOnDeath;
        else (unit as any)._banishOnDeath = prevFlag;
      }
    }
    pushLog(g, `Exorcism banishes ${targets.length} unholy minion(s).`);
  },
},

{
  code: 'CHAOS_TWISTER',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const cell = cellOfBoard(g, params.x, params.y);
    const choices = cell?.units?.filter((u: any) => u.region === region && u.kind !== 'Avatar') || [];
    if (!choices.length) { pushLog(g, 'Chaos Twister: target a non-Avatar minion.'); return; }
    let target = choices[0];
    if (choices.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Chaos Twister',
        'Choose a minion.',
        choices.map((u: any) => `${u.name} (P${u.player})`),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) { pushLog(g, 'Chaos Twister cancelled.'); return; }
      target = choices[idx];
    }
    const legal: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
      const destCell = cellOfBoard(g, x, y);
      if (_regionAllowedForUnitAtCell(g, target, target.region, destCell, x, y)) legal.push({ x, y });
    }
    if (!legal.length) { pushLog(g, 'Chaos Twister cannot find a legal landing spot.'); return; }
    const landing = await _randomElement(ctx, legal, 'Chaos Twister landing', legal.map(
      point => `(${point.x + 1}, ${point.y + 1})`,
    ));
    if (!landing) return;
    _moveUnitTo(g, target, landing.x, landing.y, target.region);
    pushLog(g, `Chaos Twister flings ${target.name} to (${landing.x + 1}, ${landing.y + 1}).`);
    const base = target.atk ?? target.power ?? 0;
    if (base > 0) {
      const victims = unitsAtTileInRegion(g, landing.x, landing.y, target.region);
      for (const foe of victims) {
        const amount = lethalAmountLocal(g, target, foe, base);
        damage(g, foe, amount);
        pushLog(g, `Chaos Twister lashes ${foe.name} for ${amount >= 999 ? 'lethal damage' : amount}.`);
      }
    }
  },
},

{
  code: 'RECALL',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Recall fizzles — no caster found.'); return; }
    const allies: Array<{ unit: any; label: string }> = [];
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
      const cell = cellOfBoard(g, x, y);
      for (const u of cell.units || []) {
        if (u.player === pid && u.kind !== 'Avatar') {
          allies.push({ unit: u, label: `${u.name} @ (${x + 1}, ${y + 1}) [${u.region}]` });
        }
      }
    }
    if (!allies.length) { pushLog(g, 'Recall: you control no allied minions.'); return; }
    const picks = await _selectManyIndicesLocal(
      g,
      pid,
      'Recall',
      'Choose allied minions to recall. All are selected by default.',
      allies.map((entry) => entry.label),
      {
        initialSelected: allies.map((_, index) => index),
        allowEmpty: false,
        confirmLabel: 'Recall',
        cancelLabel: 'Cancel',
      },
    );
    if (picks == null || picks.length === 0) { pushLog(g, 'Recall cancelled.'); return; }
    const selected = picks.map((index) => allies[index]?.unit).filter(Boolean);
    ctx.chooseUnits?.(selected);
    for (const unit of selected) {
      _moveUnitTo(g, unit, caster.x, caster.y, caster.region ?? 'surface');
      pushLog(g, `${unit.name} recalls to (${caster.x + 1}, ${caster.y + 1}).`);
    }
  },
},

{
  code: 'TELEPORT',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Teleport fizzles — no caster found.'); return; }
    let site = siteAtSpellTarget(g, pid, params.x, params.y, true);
    if (!site) { pushLog(g, 'Teleport requires a site destination.'); return; }
    const allies: Array<any> = [];
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
      for (const u of cellOfBoard(g, x, y).units || []) {
        if (u.player === pid) allies.push(u);
      }
    }
    if (!allies.length) { pushLog(g, 'Teleport: you have no allied units.'); return; }
    const helpers: any = getSpellHostHelpers();
    const requestSync = typeof helpers?.requestGameSync === 'function' ? helpers.requestGameSync : null;

    const performTeleport = (original: any) => {
      const destCell = cellOfBoard(g, params.x, params.y);
      const destSite = siteAtSpellTarget(g, pid, params.x, params.y, true);
      if (!destSite) { pushLog(g, 'Teleport fizzles — destination is no longer a site.'); if (requestSync) requestSync(); return; }
      let unit = original;
      const id = (original as any)?.id;
      if (id) {
        const located = _findUnitById(g, id);
        if (located) unit = located;
      }
      if (!unit) { pushLog(g, 'Teleport fizzles — chosen unit missing.'); if (requestSync) requestSync(); return; }
      if (!_regionAllowedForUnitAtCell(g, unit, 'surface', destCell, params.x, params.y)) {
        pushLog(g, `${unit.name} cannot stand on that site.`);
        if (requestSync) requestSync();
        return;
      }
      ctx.chooseUnits?.([unit]);
      if (!_moveUnitTo(g, unit, params.x, params.y, 'surface', { teleport: true })) {
        pushLog(g, `${unit.name} fails to teleport.`);
        if (requestSync) requestSync();
        return;
      }
      pushLog(g, `${unit.name} teleports to (${params.x + 1}, ${params.y + 1}) surface.`);
      if (requestSync) requestSync();
    };

    let ally = allies[0];
    const pendingTeleport = (g as any)._pendingTeleport as { pid?: any; unitId?: string } | undefined;
    const pendingTeleportUnitId =
      pendingTeleport && pendingTeleport.pid === pid ? pendingTeleport.unitId : undefined;
    if (pendingTeleportUnitId) {
      const preset = allies.find((u: any) => String((u as any)?.id ?? '') === String(pendingTeleportUnitId));
      if (preset) ally = preset;
    }
    else if (allies.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Teleport',
        'Choose an ally to move.',
        allies.map((u: any) => `${u.name} @ (${u.x + 1}, ${u.y + 1}) [${u.region}]`),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) { pushLog(g, 'Teleport cancelled.'); return; }
      ally = allies[idx];
    }
    performTeleport(ally);
  },
},

// Windblast lives with the simultaneous movement and aura rules in App.tsx.

{
  code: 'BACKSTAB',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return false;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const targets = unitsAtTileInRegion(g, params.x, params.y, region).filter((unit: any) => unit.kind !== 'Avatar' && unit.tapped);
    if (!targets.length) { pushLog(g, 'Backstab: choose a tile with a tapped minion.'); return false; }
    let target = targets[0];
    if (targets.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Backstab',
        'Choose the victim.',
        targets.map((u: any) => `${u.name} (P${u.player})`),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) return false;
      target = targets[idx];
    }
    const attackers = _adjacentUnits(g, params.x, params.y, region)
      .filter(unit => unit.kind !== 'Avatar' && unit.id !== target.id);
    if (!attackers.length) { pushLog(g, 'Backstab: no other adjacent minion can strike.'); return false; }
    let attacker = attackers[0];
    if (attackers.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Backstab',
        'Choose the attacker.',
        attackers.map((u: any) => `${u.name} @ (${u.x + 1}, ${u.y + 1})`),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) return false;
      attacker = attackers[idx];
    }
    if (_chebyshev(attacker.x, attacker.y, params.x, params.y) > 0) {
      const destCell = cellOfBoard(g, params.x, params.y);
      if (!_regionAllowedForUnitAtCell(g, attacker, attacker.region, destCell, params.x, params.y) ||
        !getSpellHostHelpers()?.canTakeStep?.(g, attacker, params.x, params.y, region) ||
        !_moveUnitTo(g, attacker, params.x, params.y, attacker.region)) {
        pushLog(g, `${attacker.name} cannot move onto that tile.`);
        return;
      }
    }
    const power = getSpellHostHelpers()?.strikePower?.(g, attacker) ?? attacker.atk ?? attacker.power ?? 0;
    damage(g, target, power, { sourceUnit: attacker, isRangedStrike: false, lethal: unitHasLethalLocal(g, attacker) });
    return true;
  },
},

{
  code: 'FIRE_HARPOONS',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = getSpellHostHelpers()?.casterPosition?.(g, pid) ?? findCaster(g, pid);
    if (!caster) { pushLog(g, 'Fire Harpoons fizzles — no caster found.'); return false; }
    if (!_adjacentCoords(g, caster.x, caster.y).some(([x, y]) => x === params.x && y === params.y)) {
      pushLog(g, 'Fire Harpoons: choose an adjacent Water site.'); return false;
    }
    const site = siteAtSpellTarget(g, pid, params.x, params.y, false);
    if (!site || !isSiteWaterLocal(g, site, params.x, params.y)) { pushLog(g, 'Fire Harpoons requires a Water site.'); return false; }
    const targets = ['surface', 'underwater'].flatMap(region => unitsAtTileInRegion(g, params.x, params.y, region))
      .filter((unit: any) => unit.kind !== 'Avatar');
    if (!targets.length) { pushLog(g, 'Fire Harpoons: target a minion.'); return false; }
    let target = targets[0];
    if (targets.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Fire Harpoons',
        'Choose a minion.',
        targets.map((u: any) => `${u.name} (P${u.player})`),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) { pushLog(g, 'Fire Harpoons cancelled.'); return false; }
      target = targets[idx];
    }
    damage(g, target, 1);
    if (_findUnitById(g, target.id) && _moveUnitTo(g, target, caster.x, caster.y, caster.region ?? target.region)) {
      pushLog(g, `Fire Harpoons drags ${target.name} to the caster.`);
    }
    const drawn = await _drawCards(g, pid, 'Fire Harpoons!');
    if (drawn > 0) pushLog(g, 'Fire Harpoons — drew 1 card.');
    return true;
  },
},

{
  code: 'DROWN',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const cell = cellOfBoard(g, params.x, params.y);
    const site = siteAtSpellTarget(g, ctx.pid, params.x, params.y, false);
    if (!site || !isSiteWaterLocal(g, site, params.x, params.y)) { pushLog(g, 'Drown requires a water site.'); return false; }
    const units = cell.units?.filter((u: any) => u.region === 'surface' && u.kind !== 'Avatar') || [];
    const artifacts = (cell.artifacts || []).filter((a: any) => !a.carriedBy && a.region === 'surface');
    if (!units.length && !artifacts.length) { pushLog(g, 'Drown finds nothing on the surface.'); return false; }
    let choice: { kind: 'unit'; ref: any } | { kind: 'artifact'; ref: any };
    const options: Array<string> = [];
    let idxCount = 0;
    const lookup: Array<{ kind: 'unit' | 'artifact'; ref: any }> = [];
    for (const u of units) {
      idxCount += 1;
      options.push(`${idxCount}) Unit — ${u.name}`);
      lookup.push({ kind: 'unit', ref: u });
    }
    for (const a of artifacts) {
      idxCount += 1;
      options.push(`${idxCount}) Artifact — ${a.name}`);
      lookup.push({ kind: 'artifact', ref: a });
    }
    const idx = await _selectOneIndexLocal(
      g,
      pid,
      'Drown',
      'Choose a target.',
      options,
      { allowCancel: true, cancelLabel: 'Cancel' },
    );
    if (idx == null) { pushLog(g, 'Drown cancelled.'); return false; }
    choice = lookup[idx];
    if (choice.kind === 'unit') {
      const unit = choice.ref;
      if (forceSubmergeUnitLocal(g, unit, params.x, params.y, cell, `${unit.name} cannot survive underwater and drowns.`)) {
        pushLog(g, `${unit.name} is dragged underwater.`);
      }
    } else {
      const art = choice.ref;
      art.region = 'underwater';
      art.x = params.x;
      art.y = params.y;
      pushLog(g, `${art.name} sinks beneath the waves.`);
    }
    return true;
  },
},

// Ice Lance uses the host's shared region-aware projectile resolver.

// Immolation is declared and resolved by the board host.

// HEAT_RAY is registered by the board host: one live projectile resolver for casts and copies.

{
  code: 'DISINTEGRATE',
  targeting: 'click-unit',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Disintegrate fizzles — no caster found.'); return; }
    const region = g.viewRegion;
    const target = unitsAtTileInRegion(g, params.x, params.y, region).find((u: any) => u.kind !== 'Avatar');
    if (!target) { pushLog(g, 'Disintegrate: target a minion.'); return; }
    if (_chebyshev(caster.x, caster.y, params.x, params.y) > 1) { pushLog(g, 'Disintegrate: target out of range.'); return; }
    const prevFlag = (target as any)._banishOnDeath;
    (target as any)._banishOnDeath = true;
    const lethal = unitThresholdHPPlus(g, target) + 999;
    damage(g, target, lethal, { sourceElement: 'Arcane' });
    const stillThere = cellOfBoard(g, params.x, params.y).units?.some((u: any) => u.id === target.id);
    if (stillThere) {
      if (prevFlag === undefined) delete (target as any)._banishOnDeath;
      else (target as any)._banishOnDeath = prevFlag;
    }
    pushLog(g, `Disintegrate reduces ${target.name} to nothingness.`);
  },
},

{
  code: 'POISON_NOVA',
  targeting: 'none',
  resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Poison Nova fizzles — no caster found.'); return; }
    let affected = 0;
    const applyDamage = () => {
      for (let y = caster.y - 1; y <= caster.y + 1; y++) for (let x = caster.x - 1; x <= caster.x + 1; x++) {
        if (!insideBoard(g, x, y)) continue;
        const units = [...unitsAtTileInRegion(g, x, y, caster.region ?? 'surface')];
        for (const unit of units) {
          if (unit.kind !== 'Avatar' && !(unit.id === caster.id && unit.player === pid)) {
            damage(g, unit, 1, { sourceElement: 'Poison', lethal: true });
            affected++;
          }
        }
      }
    };
    const batch = getSpellHostHelpers()?.withSimultaneousDamage;
    if (batch) batch(g, applyDamage);
    else applyDamage();
    pushLog(g, `Poison Nova envenoms ${affected} nearby minion(s).`);
  },
},

// Incinerate is resolved by the board host against the chosen region.

{
  code: 'LEAP_ATTACK',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const allies: Array<any> = [];
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
      for (const u of cellOfBoard(g, x, y).units || []) {
        if (u.player === pid && u.kind !== 'Avatar' && u.region === region) allies.push(u);
      }
    }
    if (!allies.length) { pushLog(g, 'Leap Attack: you have no allied minions to leap.'); return; }
    let ally = allies[0];
    if (allies.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Leap Attack',
        'Choose a leaping ally.',
        allies.map((u: any) => `${u.name} @ (${u.x + 1}, ${u.y + 1})`),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) { pushLog(g, 'Leap Attack cancelled.'); return; }
      ally = allies[idx];
    }
    const dir = await _chooseDirectionSetLocal(
      g,
      pid,
      'Leap Attack',
      'Choose a leap direction.',
      ['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'],
    );
    if (!dir) { pushLog(g, 'Leap Attack cancelled.'); return; }
    const map: Record<string, [number, number]> = {
      N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0],
      NE: [1, -1], NW: [-1, -1], SE: [1, 1], SW: [-1, 1],
    };
    const delta = map[dir];
    if (!delta) { pushLog(g, 'Leap Attack: invalid direction.'); return; }
    const nx = ally.x + delta[0];
    const ny = ally.y + delta[1];
    if (!insideBoard(g, nx, ny)) { pushLog(g, 'Leap Attack: leap would leave the board.'); return; }
    const dest = cellOfBoard(g, nx, ny);
    if (!_regionAllowedForUnitAtCell(g, ally, ally.region, dest, nx, ny)) { pushLog(g, `${ally.name} cannot land there.`); return; }
    ctx.chooseUnits?.([ally]);
    _moveUnitTo(g, ally, nx, ny, ally.region);
    const enemies = unitsAtTileInRegion(g, nx, ny, ally.region).filter((u: any) => u.player !== pid && u.kind !== 'Avatar');
    if (!enemies.length) { pushLog(g, `${ally.name} lands with no foes to strike.`); return; }
    const base = ally.atk ?? ally.power ?? 0;
    for (const foe of enemies) {
      const amount = lethalAmountLocal(g, ally, foe, base);
      damage(g, foe, amount);
      pushLog(g, `${ally.name} slams ${foe.name} for ${amount >= 999 ? 'lethal damage' : amount}.`);
    }
  },
},

{
  code: 'RIPTIDE',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const site = siteAtSpellTarget(g, pid, params.x, params.y, false);
    if (!site || !isSiteWaterLocal(g, site, params.x, params.y)) { pushLog(g, 'Riptide requires a water site.'); return; }
    const candidates = _adjacentUnits(g, params.x, params.y, 'surface');
    let target = candidates[0];
    if (candidates.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Riptide',
        'Choose a unit to drag into the whirlpool.',
        candidates.map((u: any) => `${u.name} (P${u.player}) @ (${u.x + 1}, ${u.y + 1})`),
      );
      if (idx == null || !candidates[idx]) return false;
      target = candidates[idx];
    }
    if (target && (target.x !== params.x || target.y !== params.y)) {
      ctx.chooseUnits?.([target]);
      if (_moveUnitTo(g, target, params.x, params.y, 'surface')) {
        pushLog(g, `Riptide pulls ${target.name} into (${params.x + 1}, ${params.y + 1}).`);
      }
    }
    const drawn = await _drawCards(g, pid, 'Riptide');
    if (drawn > 0) pushLog(g, 'Riptide — drew 1 card.');
  },
},

{
  code: 'REPLICATION',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Replication fizzles — no caster found.'); return false; }
    const helpers = getSpellHostHelpers() as any;
    const carried = typeof helpers?.getCarriedArtifacts === 'function'
      ? helpers.getCarriedArtifacts(g, caster)
      : (g.artifacts || []).filter((a: any) => a.carriedBy === caster.id);
    if (!carried.length) {
      pushLog(g, 'Replication: the chosen caster carries no artifacts. No mana was spent.');
      return false;
    }
    let source = carried[0];
    if (carried.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Replication',
        'Choose an artifact to copy.',
        carried.map((a: any) => a.name),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) { pushLog(g, 'Replication cancelled. No mana was spent.'); return false; }
      source = carried[idx];
    }
    const clone = _cloneDeep(source);
    clone.id = _rngId();
    clone._tokenCard = true;
    if (clone._srcCard) clone._srcCard = { ...clone._srcCard, id: clone.id, _tokenCard: true };
    clone.carriedBy = caster.id;
    clone.x = caster.x;
    clone.y = caster.y;
    clone.region = caster.region ?? 'surface';
    g.artifacts.push(clone);
    const cell = cellOfBoard(g, caster.x, caster.y);
    (caster.carrying ??= []).push(clone.id);
    if (!cell.artifacts.some((a: any) => a.id === clone.id)) cell.artifacts.push(clone);
    pushLog(g, `Replication conjures another ${clone.name}.`);
    if (typeof helpers?.requestGameSync === 'function') helpers.requestGameSync();
    return true;
  },
},

{
  code: 'EXTINGUISH',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Extinguish fizzles — no caster found.'); return; }
    if (_chebyshev(caster.x, caster.y, params.x, params.y) > 2) { pushLog(g, 'Extinguish: target out of range (2).'); return; }
    const region = g.viewRegion;
    const cell = cellOfBoard(g, params.x, params.y);
    const victims = unitsAtTileInRegion(g, params.x, params.y, region).filter((u: any) => u.kind !== 'Avatar' && String(u.element).toLowerCase() === 'fire');
    let banished = 0;
    for (const unit of victims) {
      const prev = (unit as any)._banishOnDeath;
      (unit as any)._banishOnDeath = true;
      const lethal = unitThresholdHPPlus(g, unit) + 999;
      damage(g, unit, lethal, { sourceElement: 'Water' });
      const still = cell.units?.some((u: any) => u.id === unit.id);
      if (still) {
        if (prev === undefined) delete (unit as any)._banishOnDeath;
        else (unit as any)._banishOnDeath = prev;
      } else banished++;
    }
    const auraIds: string[] = [...(cell.auraIds || [])];
    let auraRemoved = 0;
    if (Array.isArray(g.auras)) {
      for (const auraId of auraIds) {
        const auraIndex = g.auras.findIndex((a: any) => a.id === auraId && (/fire/i.test(a.name) || String(a.element ?? '').toLowerCase() === 'fire'));
        if (auraIndex >= 0) {
          const aura = g.auras[auraIndex];
          g.auras.splice(auraIndex, 1);
          cell.auraIds = (cell.auraIds || []).filter((id: string) => id !== auraId);
          if (aura) releaseAuraSourceCard(g, aura);
          auraRemoved++;
        }
      }
    }
    pushLog(g, `Extinguish quenches ${banished} fire minion(s) and ${auraRemoved} aura(s).`);
  },
},

{
  code: 'FROST_NOVA',
  targeting: 'none',
  resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Frost Nova fizzles — no caster found.'); return; }
    const frozen = getSpellHostHelpers()?.freezeNearby?.(g,caster,true,'Frost Nova') ?? 0;
    pushLog(g, `Frost Nova freezes ${frozen} enemy minion(s) until your next turn.`);
  },
},

{
  code: 'MAJOR_EXPLOSION',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const host = getSpellHostHelpers();
    const caster = host?.casterPosition ? host.casterPosition(g, pid) : findCaster(g, pid);
    if (!caster) { pushLog(g, 'Major Explosion cannot resolve — no caster found.'); return false; }
    const region = caster.region ?? 'surface';
    const legal = host?.majorExplosionTargetAllowed?.(g, pid, params.x, params.y) ??
      (insideBoard(g, params.x, params.y) && g.viewRegion === region &&
        Math.abs(caster.x - params.x) + Math.abs(caster.y - params.y) <= 2);
    if (!legal) {
      pushLog(g, 'Major Explosion: target a location up to two steps away in the caster’s region.');
      return false;
    }
    const victims = collectDamageGrid(MAJOR_EXPLOSION_DAMAGE_GRID, (dx, dy) => {
      const x = params.x + dx, y = params.y + dy;
      return insideBoard(g, x, y) ? unitsAtTileInRegion(g, x, y, region) : [];
    });
    const applyDamage = () => {
      for (const hit of victims.values()) damage(g, hit.unit, hit.damage, { sourceElement: 'Fire', sourceMagic: true });
    };
    if (host?.withSimultaneousDamage) host.withSimultaneousDamage(g, applyDamage);
    else applyDamage();
    pushLog(g, `Major Explosion devastates ${victims.size} unit(s) around (${params.x + 1}, ${params.y + 1}).`);
  },
},

{
  code: 'WILDFIRE',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Wildfire fizzles — no caster found.'); return; }
    if (_chebyshev(caster.x, caster.y, params.x, params.y) > 1) {
      pushLog(g, 'Wildfire can only ignite a nearby site.');
      return;
    }
    const site = siteAtSpellTarget(g, pid, params.x, params.y, false);
    if (!site || site.rubble) {
      pushLog(g, 'Wildfire must ignite atop a standing site.');
      return;
    }
    (g as any)._wildfires ??= [];
    const already = (g as any)._wildfires.find((wf: any) => wf.x === params.x && wf.y === params.y);
    if (already) {
      pushLog(g, 'Wildfire already rages on that site.');
      return;
    }
    (g as any)._wildfires.push({
      id: _rngId(),
      pid,
      x: params.x,
      y: params.y,
      visited: [`${params.x},${params.y}`],
    });
    pushLog(g, `Wildfire ignites at (${params.x + 1}, ${params.y + 1}). It will burn at each end step until it exhausts nearby fuel.`);
  },
},

{
  code: 'DREAM_QUEST',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return false;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const cell = cellOfBoard(g, params.x, params.y);
    const avatar = g?.avatars?.[pid];
    const avatarHere = avatar && avatar.x === params.x && avatar.y === params.y && avatar.region === region ? [avatar] : [];
    const artifactCandidates = (cell?.artifacts?.filter((artifact: any) => {
      if ((artifact?.region ?? 'surface') !== region) return false;
      const owner = artifact?.owner ?? artifact?.player;
      if (owner !== pid) return false;
      return /Omphalos$/i.test(String(artifact?.name ?? ''));
    }) ?? []);
    const siteCandidate = cell?.site && !cell.site.rubble && cell.site.controller === pid && /River of Flame/i.test(String(cell.site.name ?? ''))
      ? [cell.site]
      : [];
    const candidates = [
      ...avatarHere,
      ...(cell?.units?.filter((u: any) => u.player === pid && u.region === region) || []),
      ...artifactCandidates,
      ...siteCandidate,
    ];
    const eligible = [...new Map(candidates.filter((u: any) =>
      u.kind === 'Avatar'
        ? true
        : u.kind === 'Artifact'
          ? /Omphalos$/i.test(String(u.name ?? ''))
          : u.type === 'Site'
            ? /River of Flame/i.test(String(u.name ?? ''))
            : _isSpellcasterUnitLocal(g, u)
    ).map((u: any) => [u.id, u] as const)).values()];
    if (!eligible.length) {
      pushLog(g, 'Dream-Quest: choose an allied Spellcaster, Omphalos, or River of Flame.');
      return false;
    }
    const index = eligible.length === 1 ? 0 : await _selectOneIndexLocal(
      g, pid, 'Dream-Quest', 'Choose the allied Spellcaster to put to sleep.',
      eligible.map((u: any) => u.name), { allowCancel: true, cancelLabel: 'Cancel' },
    );
    if (index == null || !eligible[index]) return false;
    const target = eligible[index];
    // The FAQ expressly allows the spell on your Avatar but Avatars cannot
    // be disabled, so this resolves without a sleep marker or a future search.
    if (target.kind === 'Avatar') {
      pushLog(g, 'Dream-Quest has no effect on an Avatar.');
      return true;
    }
    ctx.chooseUnits?.([target]);
    (target as any)._dreamQuest = { pid, readyTurn: (g.turnNumber ?? 0) + 1 };
    (target as any)._dreamQuestAsleep = true;
    pushLog(g, `${target.name} begins a dream-quest.`);
    return true;
  },
},

{
  code: 'DUEL',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return false;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const allies = unitsAtTileInRegion(g, params.x, params.y, region).filter((unit: any) => unit.player === pid);
    if (!allies.length) { pushLog(g, 'Duel: choose a tile with an ally.'); return false; }
    let ally = allies[0];
    if (allies.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Duel',
        'Choose your champion.',
        allies.map((u: any) => u.name),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) return false;
      ally = allies[idx];
    }
    const foes = _adjacentUnits(g, params.x, params.y, region).filter(unit => unit.player !== pid);
    if (!foes.length) { pushLog(g, 'Duel: no adjacent enemies.'); return false; }
    let enemy = foes[0];
    if (foes.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Duel',
        'Choose the opponent.',
        foes.map((u: any) => u.name),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) return false;
      enemy = foes[idx];
    }
    pushLog(g, `Duel — ${ally.name} and ${enemy.name} fight.`);
    getSpellHostHelpers()?.fightUnits?.(g, ally, enemy);
    return true;
  },
},

{
  code: 'TITHE',
  targeting: 'none',
  resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const drawn = _drawFromAtlas(g, pid, 3);
    if (drawn > 0) pushLog(g, `Tithe grants ${drawn} site card(s).`);
    else pushLog(g, 'Tithe finds no sites to draw.');
  },
},

{
  code: 'VANISHMENT',
  targeting: 'none',
  resolve(ctx) {
    const g:any=ctx.state,pid=ctx.pid,seen=new Set<string>();
    let cloaked=0;
    for(const cell of g.board.flat())for(const u of cell.units??[]){
      if(u.kind==='Avatar'||u.player!==pid||seen.has(u.id))continue;
      seen.add(u.id);
      if(_canGainStealth(u)&&_grantStealth(g,u))cloaked++;
    }
    const drawn=_drawFromSpellbook(g,pid,1);
    pushLog(g,`Vanishment cloaks ${cloaked} allied minion(s) and draws ${drawn} card(s).`);
  },
},

{
  code: 'RESCUE',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const cemetery = g.cemetery?.[pid] || [];
    const units = cemetery.filter((c: any) => c.kind === 'Unit');
    if (!units.length) { pushLog(g, 'Rescue: no minions in your cemetery.'); return; }
    if(!await (getSpellHostHelpers()?.openCemeteryForSearch?.(g,pid,pid,'Rescue',ctx.declaredCemeteryAccess)??true))return;
    let pick = units[0];
    if (units.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Rescue',
        'Choose a minion to return to your hand.',
        units.map((c: any) => c.name),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) { pushLog(g, 'Rescue cancelled.'); return; }
      pick = units[idx];
    }
    const index = cemetery.findIndex((c: any) => c.id === pick.id);
    if (index < 0) return;
    cemetery.splice(index, 1);
    const hand = g.handSpells?.[pid] ?? (g.handSpells[pid] = []);
    hand.push(pick);
    pushLog(g, `Rescue returns ${pick.name} to your hand.`);
  },
},

{
  code: 'MESMERISM',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Mesmerism fizzles — no caster found.'); return; }
    const region = g.viewRegion;
    const unit = await chooseMagicUnit(ctx,'Mesmerism',unitsAtTileInRegion(g,params.x,params.y,region).filter((u:any)=>u.kind!=='Avatar'));
    if (!unit) return false;
    if (_chebyshev(caster.x, caster.y, unit.x, unit.y) > 1) { pushLog(g, 'Mesmerism: target must be nearby.'); return; }
    ctx.chooseUnits?.([unit]);
    if(!getSpellHostHelpers()?.updateUnitControlGrant?.(g,unit,pid,'permanent'))unit.player = pid;
    _tapUnit(g, unit);
    if (_canGainStealth(unit)) {
      _grantStealth(g, unit);
    } else {
      pushLog(g, `${unit.name} cannot gain Stealth (suppressed).`);
    }
    pushLog(g, `${unit.name} is mesmerized into your service.`);
  },
},

{
  code: 'SHRINK',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Shrink fizzles — no caster found.'); return; }
    const region = g.viewRegion;
    const target = await chooseMagicUnit(ctx,'Shrink',unitsAtTileInRegion(g,params.x,params.y,region));
    if (!target) return false;
    if (_chebyshev(caster.x, caster.y, target.x, target.y) > 1) { pushLog(g, 'Shrink: target must be nearby.'); return; }

    ctx.chooseUnits?.([target]);
    applyShrinkEffect(target, pid, g.turnNumber ?? 0);

    pushLog(g, `${target.name} is shrunk down until your next turn.`);
  },
},

{
  code: 'LED_ASTRAY',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const cell = cellOfBoard(g, params.x, params.y);
    const enemies = cell.units?.filter((u: any) => u.player !== pid && u.region === region && u.kind !== 'Avatar') || [];
    if (!enemies.length) { pushLog(g, 'Led Astray: choose enemies at a location.'); return; }
    const dirRaw = await _chooseCardinalDirection(g, pid, 'Led Astray — choose a direction (N, S, E, W):');
    if (!dirRaw) { pushLog(g, 'Led Astray cancelled.'); return; }
    const map: Record<string, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
    const delta = map[dirRaw.trim().toUpperCase()];
    if (!delta) { pushLog(g, 'Led Astray: invalid direction.'); return; }
    const destX = params.x + delta[0];
    const destY = params.y + delta[1];
    if (!insideBoard(g, destX, destY)) { pushLog(g, 'Led Astray: destination outside the board.'); return; }
    const dest = cellOfBoard(g, destX, destY);
    let moved = 0;
    for (const enemy of enemies) {
      if (_regionAllowedForUnitAtCell(g, enemy, enemy.region, dest, destX, destY)) {
        _moveUnitTo(g, enemy, destX, destY, enemy.region);
        moved++;
      }
    }
    pushLog(g, `Led Astray misguides ${moved} enemy unit(s).`);
  },
},

{
  code: 'DEGRADATION',
  targeting: 'click-unit',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const region = g.viewRegion;
    const unit = unitsAtTileInRegion(g, params.x, params.y, region).find((u: any) => u.kind !== 'Avatar');
    if (!unit) { pushLog(g, 'Degradation: target a minion.'); return; }
    if (!_isMortalUnit(unit)) { pushLog(g, 'Degradation only affects Mortal units.'); return; }
    unit.name = 'Foot Soldier';
    unit.element = 'Earth';
    unit.power = 1;
    unit.atk = 1;
    unit.def = 1;
    _clearStealth(g, unit);
    unit.airborne = false;
    unit.subTypes = ['Soldier', 'Mortal'];
    unit.image = '/assets/Foot_Soldier.png';
    pushLog(g, `Degradation reduces the target to a Foot Soldier.`);
  },
},

{
  code: 'CAST_INTO_EXILE',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const cell = cellOfBoard(g, params.x, params.y);
    const site = siteAtSpellTarget(g, pid, params.x, params.y, false);
    if (!site || site.controller !== pid) { pushLog(g, 'Cast into Exile: target a site you control.'); return; }
    const units = cell.units?.filter((u: any) => u.kind !== 'Avatar') || [];
    if (!units.length) { pushLog(g, 'Cast into Exile: no minions present.'); return; }
    let target = units[0];
    if (units.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Cast into Exile',
        'Choose a minion.',
        units.map((u: any) => `${u.name} (P${u.player})`),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) { pushLog(g, 'Cast into Exile cancelled.'); return; }
      target = units[idx];
    }
    for (const artId of target.carrying ?? []) {
      const art = (g.artifacts || []).find((a: any) => a.id === artId);
      if (art) {
        art.carriedBy = null;
        art.x = target.x;
        art.y = target.y;
        art.region = target.region;
        (cell.artifacts ??= []).push(art);
      }
    }
    target.carrying = [];
    _clearMultiTileIndex(g, target);
    cell.units = (cell.units || []).filter((u: any) => u.id !== target.id);
    const owner = target.player as number;
    const original = (target as any)._srcCard ? _cloneDeep((target as any)._srcCard) : {
      id: _rngId(),
      kind: 'Unit',
      name: target.name,
      element: target.element,
      cost: (target as any).cost ?? 0,
      threshold: (target as any).threshold ?? {},
      power: target.power ?? target.atk ?? 0,
      atk: target.atk,
      def: target.def,
      rarity: (target as any).rarity ?? 'Ordinary',
      subTypes: (target as any).subTypes ?? [],
    };
    const deck = g.decks?.[owner]?.spellbook ?? (g.decks[owner].spellbook = []);
    deck.push(original);
    _shuffleInPlace(deck);
    pushLog(g, `Cast into Exile shuffles ${original.name} into Player ${owner}'s spellbook.`);
  },
},

{
  code: 'GUARDS',
  targeting: 'none',
  resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const av = g.avatars?.[pid];
    if (!av) { pushLog(g, 'Guards! fizzles — avatar not found.'); return; }
    let spawned = 0;
    for (let y = av.y - 1; y <= av.y + 1; y++) for (let x = av.x - 1; x <= av.x + 1; x++) {
      if (!insideBoard(g, x, y)) continue;
      const cell = cellOfBoard(g, x, y);
      if (!cell.site) continue;
      const token = {
        id: _rngId(),
        kind: 'Token' as const,
        name: 'Foot Soldier',
        element: 'Earth',
        player: pid,
        x, y,
        region: 'surface' as const,
        tapped: false,
        power: 1,
        atk: 1,
        def: 1,
        carrying: [] as string[],
        summonedThisTurn: true,
        damage: 0,
        image: '/assets/Foot_Soldier.png',
      };
      (cell.units ??= []).push(token);
      spawned++;
    }
    pushLog(g, `Guards! summons ${spawned} Foot Soldier token(s).`);
  },
},

{
  code: 'MAD_DASH',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    await _drawCards(g, pid, 'Mad Dash');
    const allies = [...new Set<any>(g.board.flatMap((row: any[]) => row.flatMap(cell => cell.units)))]
      .filter(unit => unit.player === pid);
    if (!allies.length) return;
    const idx = allies.length === 1 ? 0 : await _selectOneIndexLocal(
      g, pid, 'Mad Dash', 'Choose an ally to gain Movement +1 this turn.',
      allies.map(unit => `${unit.name} @ (${unit.x + 1}, ${unit.y + 1})`),
    );
    if (idx == null || !allies[idx]) return;
    const unit = allies[idx];
    ctx.chooseUnits?.([unit]);
    const current = unit._madDashMovement;
    unit._madDashMovement = {
      turn: g.turnNumber,
      bonus: (current?.turn === g.turnNumber ? current.bonus : 0) + 1,
    };
    const helpers = getSpellHostHelpers();
    helpers?.refreshUnitArtifactPassives?.(g, unit);
    pushLog(g, `${unit.name} gains Movement +1 this turn.`);
  },
},

{
  code: 'STAR_SEEDS_OF_UHR',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const empties: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
      const cell = cellOfBoard(g, x, y);
      if (!cell.site) empties.push({ x, y });
    }
    if (!empties.length) { pushLog(g, 'Star-seeds of Uhr — no voids to fill.'); return; }
    let filled = 0;
    let selected:number[]=[];
    if(_isCpuPlayerLocal(g,ctx.pid))selected=empties.slice(0,13).map((_,i)=>i);
    else do{selected=[...new Set(await _selectManyIndicesLocal(g,ctx.pid,'Star-seeds of Uhr','Choose zero to thirteen voids to fill.',empties.map(p=>'Tile '+(p.y*g.width+p.x+1)),{allowEmpty:true})??[])];}while(selected.length>13);
    for (const i of selected) { const pos=empties[i];if(!pos||cellOfBoard(g,pos.x,pos.y).site)continue;
      const cell = cellOfBoard(g, pos.x, pos.y);
      cell.site = {
        id: _rngId(),
        type: 'Site',
        name: 'Rubble',
        controller: null,
        elements: [],
        isWater: false,
        rubble: true,
        justPlaced: true,
        image: '/assets/Rubble.png',
      };
      filled++;
    }
    pushLog(g, `Star-seeds of Uhr creates ${filled} Rubble site(s).`);
  },
},

{
  code: 'SHATTER_STRIKE',
  targeting: 'click-tile',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return false;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const region = g.viewRegion;
    const enemies = unitsAtTileInRegion(g, params.x, params.y, region).filter((unit: any) => unit.player !== pid);
    if (!enemies.length) { pushLog(g, 'Shatter Strike: no enemies here.'); return false; }
    let enemy = enemies[0];
    if (enemies.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Shatter Strike',
        'Choose an enemy.',
        enemies.map((u: any) => u.name),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) return false;
      enemy = enemies[idx];
    }
    const adjAllies = _adjacentUnits(g, params.x, params.y, region).filter(unit => unit.player === pid);
    if (!adjAllies.length) { pushLog(g, 'Shatter Strike: no adjacent allies.'); return false; }
    let attacker = adjAllies[0];
    if (adjAllies.length > 1) {
      const idx = await _selectOneIndexLocal(
        g,
        pid,
        'Shatter Strike',
        'Choose the attacker.',
        adjAllies.map((u: any) => u.name),
        { allowCancel: true, cancelLabel: 'Cancel' },
      );
      if (idx == null) return false;
      attacker = adjAllies[idx];
    }
    const helpers = getSpellHostHelpers();
    const artifacts = helpers?.getCarriedArtifacts?.(g, enemy) ?? [];
    if (artifacts.length > 0) {
      const index = artifacts.length === 1 ? 0 : await _selectOneIndexLocal(g, pid, 'Shatter Strike', 'Choose an artifact to destroy.', artifacts.map(artifact => artifact.name));
      if (index == null) return false;
      const artifact = artifacts[index];
      if (helpers?.destroyCarriedArtifact?.(g, attacker, artifact)) pushLog(g, `${attacker.name} shatters ${artifact.name}.`);
    }
    const power = helpers?.strikePower?.(g, attacker) ?? attacker.atk ?? attacker.power ?? 0;
    damage(g, enemy, power, { sourceUnit: attacker, isRangedStrike: false, lethal: unitHasLethalLocal(g, attacker) });
    return true;
  },
},

{
  code: 'ARCANE_BARRAGE',
  targeting: 'none',
  async resolve(ctx, params) {
    if (params.kind !== 'immediate' || params.declaredX == null || !Number.isInteger(params.declaredX) || params.declaredX < 0) return false;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) return false;
    if (params.declaredX === 0) return true;
    const dir = params.declaredDirection;
    const shoot = getSpellHostHelpers()?.shootCustomProjectile;
    if (!dir || !shoot) return false;
    const from = { x: caster.x, y: caster.y, region: caster.region ?? 'surface' };
    // Reevaluate the projectile line after every shot, e.g. when the first
    // projectile kills the unit shielding the next one.
    for (let i = 0; i < params.declaredX && !g.winner; i++) {
      await shoot(g, { from, dir, amount: 1, label: 'Arcane Barrage', opts: { shooter: caster, sourceElement: 'Air' } });
    }
    return true;
  },
},

{
  code: 'MAGIC_MISSILES',
  targeting: 'none',
  async resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Magic Missiles fizzles — no caster found.'); return; }
    const dirRaw = await _chooseCardinalDirection(g, pid, 'Magic Missiles — choose a direction (N, S, E, W):');
    if (!dirRaw) { pushLog(g, 'Magic Missiles cancelled.'); return; }
    const map: Record<string, [number, number]> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
    const delta = map[dirRaw.trim().toUpperCase()];
    if (!delta) { pushLog(g, 'Magic Missiles: invalid direction.'); return; }
    for (let i = 0; i < 3; i++) {
      let x = caster.x;
      let y = caster.y;
      while (insideBoard(g, x + delta[0], y + delta[1])) {
        x += delta[0];
        y += delta[1];
        const list = unitsAtTileInRegion(g, x, y, caster.region ?? 'surface');
        if (list.length) {
          const victim = list.find((u: any) => u.player !== pid) || list[0];
          damage(g, victim, lethalAmountLocal(g, caster, victim, 1), { sourceElement: 'Arcane' });
          pushLog(g, `Magic Missiles zaps ${victim.name} for 1.`);
          break;
        }
      }
    }
  },
},

{
  code: 'POLLIMORPH',
  targeting: 'click-unit',
  async resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const caster = findCaster(g, pid);
    if (!caster) { pushLog(g, 'Pollimorph fizzles — no caster found.'); return; }
    const region = g.viewRegion;
    const unit = await chooseMagicUnit(ctx,'Pollimorph',unitsAtTileInRegion(g,params.x,params.y,region).filter((u:any)=>u.kind!=='Avatar'));
    if (!unit) return false;
    if (_chebyshev(caster.x, caster.y, unit.x, unit.y) > 1) { pushLog(g, 'Pollimorph: target must be nearby.'); return; }
    ctx.chooseUnits?.([unit]);
    const cell = cellOfBoard(g, unit.x, unit.y);
    for (const artId of unit.carrying ?? []) {
      const art = (g.artifacts || []).find((a: any) => a.id === artId);
      if (art) {
        art.carriedBy = null;
        art.x = unit.x;
        art.y = unit.y;
        art.region = unit.region;
        (cell.artifacts ??= []).push(art);
      }
    }
    unit.carrying = [];
    _clearMultiTileIndex(g, unit);
    cell.units = (cell.units || []).filter((u: any) => u.id !== unit.id);
    const frog = {
      id: _rngId(),
      kind: 'Token' as const,
      name: 'Frog',
      element: 'Water',
      player: unit.player,
      x: unit.x,
      y: unit.y,
      region: 'surface' as const,
      tapped: false,
      power: 1,
      atk: 1,
      def: 1,
      carrying: [] as string[],
      summonedThisTurn: true,
      damage: 0,
      image: '/assets/Frog.png',
    };
    (cell.units ??= []).push(frog);
    pushLog(g, `${unit.name} is turned into a Frog.`);
  },
},

{
  code: 'STORMY_SEAS',
  targeting: 'click-tile',
  resolve(ctx, params) {
    if (params.kind !== 'click') return;
    const g: any = ctx.state;
    const cell = cellOfBoard(g, params.x, params.y);
    const site = siteAtSpellTarget(g, ctx.pid, params.x, params.y, false);
    if (!site || !isSiteWaterLocal(g, site, params.x, params.y)) { pushLog(g, 'Stormy Seas requires a water site.'); return; }
    let moved = 0;
    let drowned = 0;
    for (const unit of [...(cell.units || [])]) {
      if (unit.kind === 'Avatar') continue;
      if (unit.region === 'underwater') continue;
      const submerged = forceSubmergeUnitLocal(g, unit, params.x, params.y, cell, `${unit.name} cannot survive underwater and drowns.`);
      if (!_findUnitById(g, unit.id)) drowned++;
      else if (submerged && unit.region === 'underwater') moved++;
    }
    const sinkArtifacts = getSpellHostHelpers()?.submergeArtifactsAt;
    if (sinkArtifacts) moved += sinkArtifacts(g,params.x,params.y);
    else for (const art of cell.artifacts || []) if (!art.carriedBy && art.region === 'surface') { art.region='underwater';moved++; }
    const detail = drowned > 0
      ? `submerges ${moved} permanent(s) and drowns ${drowned} minion(s)`
      : `submerges ${moved} permanents`;
    pushLog(g, `Stormy Seas ${detail}.`);
  },
},

{
  code: 'FONT_OF_LIFE',
  targeting: 'none',
  resolve(ctx) {
    const g: any = ctx.state;
    const pid: any = ctx.pid;
    const processed = new Set<string>();
    const entries: string[] = [];
    let totalHealed = 0;
    const candidates: any[] = [];
    if (g.avatars?.[pid]) candidates.push(g.avatars[pid]);

    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < g.width; x++) {
        const cell = cellOfBoard(g, x, y);
        candidates.push(...(cell.units || []));
      }
    }

    for (const unit of candidates) {
      if (unit.player !== pid) continue;
      const unitId = (unit as any).id ?? `AVATAR-${unit.player}`;
      if (processed.has(unitId)) continue;
      processed.add(unitId);

      const ux = unit.x;
      const uy = unit.y;
      const region = (unit.region ?? 'surface') as string;
      if (!Number.isFinite(ux) || !Number.isFinite(uy)) continue;
      if (region !== 'surface' && region !== 'underwater') continue;

      const amount = _countWaterBodySitesLocal(g, ux, uy);
      if (amount <= 0) continue;

      if (unit.kind === 'Avatar') {
        const healed = _healAvatarLifeLocal(g, unit.player, amount);
        if (healed > 0) {
          totalHealed += healed;
          entries.push(`${unit.name} (+${healed})`);
        }
      } else {
        const healed = _healTokenDamageLocal(unit,getSpellHostHelpers()?.modifiedHealing?.(g,amount)??amount);
        if (healed > 0) {
          totalHealed += healed;
          entries.push(`${unit.name} (+${healed})`);
        }
      }
    }

    const helpers = getSpellHostHelpers();
    const requestSync = typeof helpers?.requestGameSync === 'function' ? helpers.requestGameSync : null;

    if (totalHealed > 0) {
      const allyCount = entries.length;
      const summary =
        allyCount === 0
          ? ''
          : allyCount <= 3
            ? ` (${entries.join(', ')})`
            : ` (${allyCount} allies)`;
      pushLog(g, `Font of Life restores ${totalHealed} life to your ranks${summary}.`);
      if (requestSync) requestSync();
    } else {
      pushLog(g, 'Font of Life finds no wounded allies within the waters.');
    }
  },
},

  {
    code: 'GEYSER',
    targeting: 'click-tile',
    async resolve(ctx, params) {
      if (params.kind !== 'click') return;
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const cell = cellOfBoard(g, params.x, params.y);
      const site = cell?.site;
      if (!site) { pushLog(g,'Geyser requires a site.'); return false; }
      const helpers = getSpellHostHelpers();
      helpers?.applyGeyserFlood?.(g,pid,site,params.x,params.y);
      const minions = (cell.units ?? []).filter((unit: any) => unit.kind !== 'Avatar' && !helpers?.cannotModifyUnit?.(g,unit));
      for (const unit of minions) {
        unit._geyserAirborneTurn = g.turnNumber;
        helpers?.refreshUnitArtifactPassives?.(g, unit);
      }

      const drawn = await _drawCards(g, pid, 'Geyser');
      const siteLabel = `(${params.x + 1}, ${params.y + 1})`;
      const airborneText = minions.length > 0
        ? `${minions.length} minion(s) gain Airborne this turn.`
        : 'No minions were present to gain Airborne.';
      const drawText = drawn > 0 ? 'You draw a card.' : 'No card was drawn.';
      pushLog(g, `Geyser floods ${siteLabel} for the turn. ${airborneText} ${drawText}`);

      const requestSync = typeof helpers?.requestGameSync === 'function' ? helpers.requestGameSync : null;
      if (requestSync) requestSync();
    },
  },

  {
    code: 'MARINE_VOYAGE',
    targeting: 'click-tile',
    resolve(ctx, params) {
      if (params.kind !== 'click') return;
      const g: any = ctx.state;
      const pid: any = ctx.pid;
      const caster = findCaster(g, pid);
      if (!caster) { pushLog(g, 'Marine Voyage fizzles — no caster found.'); return; }

      if (params.x < 0 || params.y < 0 || params.x >= g.width || params.y >= g.height) {
        pushLog(g, 'Marine Voyage: target within the realm.');
        return;
      }

      const startSite = siteAtSpellTarget(g, pid, params.x, params.y, false);
      if (!startSite || !isSiteWaterLocal(g, startSite, params.x, params.y)) {
        pushLog(g, 'Marine Voyage must target a site within a body of water.');
        return;
      }

      const key = (x: number, y: number) => `${x},${y}`;
      const visited = new Set<string>();
      const queue: Array<{ x: number; y: number }> = [{ x: params.x, y: params.y }];

      while (queue.length > 0) {
        const cur = queue.shift()!;
        const k = key(cur.x, cur.y);
        if (visited.has(k)) continue;
        const cell = cellOfBoard(g, cur.x, cur.y);
        const site = cell?.site;
        if (!site || !isSiteWaterLocal(g, site, cur.x, cur.y)) continue;
        visited.add(k);
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]] as Array<[number, number]>) {
          const nx = cur.x + dx;
          const ny = cur.y + dy;
          if (!insideBoard(g, nx, ny)) continue;
          queue.push({ x: nx, y: ny });
        }
      }

      if (visited.size === 0) {
        pushLog(g, 'Marine Voyage finds no continuous body of water.');
        return;
      }

      const tiles = Array.from(visited).map((k) => {
        const [sx, sy] = k.split(',').map(Number);
        return { x: sx, y: sy };
      });

      const storeRaw = (g as any)._marineVoyageEffects as Array<{ pid: any; tiles: Array<{ x: number; y: number }>; turnNumber: number }> | undefined;
      const filtered = Array.isArray(storeRaw)
        ? storeRaw.filter(entry => entry && entry.turnNumber === g.turnNumber)
        : [];
      (g as any)._marineVoyageEffects = filtered.filter(entry => entry.pid !== pid);
      (g as any)._marineVoyageEffects.push({ pid, tiles, turnNumber: g.turnNumber });

      const helpers = getSpellHostHelpers();
      const requestSync = typeof helpers?.requestGameSync === 'function' ? helpers.requestGameSync : null;
      if (requestSync) requestSync();

      pushLog(g, `Marine Voyage charts ${tiles.length} water site(s). Your units treat them as adjacent for movement this turn.`);
    },
  },

]);
