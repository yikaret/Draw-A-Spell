import type { Card, Elem, Site } from '../App';

export type TrapCard = Extract<Card, { kind: 'Site' }>;
export type TrapState = {
  faceDown: boolean;
  cost: number;
  card?: TrapCard;
  draftName: string;
};

const DRAFT_SITE: Record<Elem, string> = {
  Air: 'Spire', Earth: 'Valley', Fire: 'Wasteland', Water: 'Stream',
};

export function trapCost(text?: string | null): number | null {
  const normalized = String(text ?? '').replace(/[⓪①②③④⑤⑥⑦⑧⑨]/g,
    symbol => String('⓪①②③④⑤⑥⑦⑧⑨'.indexOf(symbol)));
  const match = normalized.match(/\bTrap\s*(?:\((\d+)\)|(\d+))\s*(?:→|->|—|:)/i);
  return match ? Number(match[1] ?? match[2]) : null;
}

export function initializeTrapSite(site: Site, draftImage?: (name: string) => string | undefined): void {
  if (site.trap) return;
  const card = site.mirrorProfile ?? (site as Site & { _srcCard?: TrapCard })._srcCard;
  const cost = trapCost(card?.text ?? site.text);
  if (cost == null) return;
  const element = (card?.elements ?? site.elements)[0];
  if (!element || !DRAFT_SITE[element]) return;
  // Turning a copied Trap face down replaces _srcCard with the public draft
  // face. Preserve the physical Mirror Realm in the existing private field
  // (redacted below) so Rules Lab never turns it into a second printed Trap.
  if(site.mirrorProfile){
    const physical=site as Site & {_ownerCard?:TrapCard;_srcCard?:TrapCard};
    if(physical._srcCard)physical._ownerCard??=physical._srcCard;
  }
  site.trap = {
    faceDown: true,
    cost,
    card: structuredClone(card ?? {
      id: site.id, kind: 'Site', name: site.name, elements: site.elements,
      text: site.text, image: site.image,
    }),
    draftName: DRAFT_SITE[element],
  };
  setTrapFace(site, true, draftImage);
}

/** Flipping does not play the site again and never triggers its Genesis. */
export function setTrapFace(site: Site, faceDown: boolean, draftImage?: (name: string) => string | undefined): boolean {
  const state = site.trap;
  if (!state?.card) return false;
  state.faceDown = faceDown;
  const card = state.card;
  // Atlantean Fate temporarily overlays a revealed non-Ordinary face. Restore
  // the water state beneath that overlay before the new printed face is set;
  // otherwise its temporary flood owner is mistaken for a permanent flood.
  // The caller reapplies active Fate auras after changing the Trap's rarity.
  const fate = (site as any)._atlanteanFate as {
    isWater: boolean; floodedByPid?: Site['floodedByPid'];
    appliedFloodedByPid?: Site['floodedByPid'];
  } | undefined;
  if (fate) {
    const hasAppliedOwner = Object.prototype.hasOwnProperty.call(fate, 'appliedFloodedByPid');
    const fateOwner = fate.appliedFloodedByPid ?? null;
    let laterFlood = hasAppliedOwner && site.isWater && site.floodedByPid != null && site.floodedByPid !== fateOwner;
    // A later temporary flood may have saved Fate's water state as its own
    // fallback. Remove Fate from that fallback too, so the temporary effect's
    // eventual expiry cannot bring the now-inapplicable flood back.
    const rebaseLaterFlood = (snapshot: any, waterKey: string, ownerKey: string) => {
      if (!hasAppliedOwner || !snapshot || snapshot[waterKey] !== true ||
        (snapshot[ownerKey] ?? null) !== fateOwner || (!laterFlood && fate.isWater)) return;
      snapshot[waterKey] = fate.isWater;
      snapshot[ownerKey] = fate.floodedByPid ?? null;
      laterFlood = true;
    };
    const naiads = (site as any)._tideNaiadsState;
    if (naiads?.count > 0) rebaseLaterFlood(naiads, 'prevIsWater', 'prevFloodedByPid');
    rebaseLaterFlood(site.floodplainTemp, 'prevIsWater', 'prevFloodedByPid');
    if (Object.prototype.hasOwnProperty.call(site, '_waveshaperPreviousIsWater')) {
      rebaseLaterFlood(site, '_waveshaperPreviousIsWater', '_waveshaperPreviousFloodedByPid');
    }
    if (!laterFlood) {
      site.isWater = fate.isWater;
      site.floodedByPid = fate.floodedByPid ?? null;
    }
  }
  delete (site as any)._atlanteanFate;
  site.name = faceDown ? state.draftName : card.name;
  site.text = faceDown ? '' : card.text;
  site.image = faceDown ? draftImage?.(state.draftName) : card.image;
  site.elements = [...card.elements];
  const externallyFlooded = site.floodedByPid != null || !!(site as any)._tideNaiadsState ||
    !!site.floodplainTemp || !!(site as any)._atlanteanFateBackup;
  // Turning a Trap over changes its printed face, not flood marks/effects
  // granted by another card. The same applies when resetting it face down.
  site.isWater = card.elements.includes('Water') || (externallyFlooded && site.isWater);
  (site as any).rarity = faceDown ? 'Ordinary' : card.rarity;
  (site as any)._srcCard = faceDown
    ? { id: site.id, kind: 'Site', name: state.draftName, elements: [...card.elements], text: '', image: site.image, rarity: 'Ordinary' }
    : card;
  delete (site as any)._siteGenesis;
  return true;
}

/** Keep the trap's existence public while hiding its identity on remote clients. */
export function redactHiddenTraps(board: Array<Array<{ site: Site | null }>>, viewerPid: 1 | 2 | null): void {
  for (const row of board) for (const cell of row) {
    const site = cell.site;
    if (!site?.trap?.faceDown || (viewerPid != null && site.controller === viewerPid)) continue;
    delete site.trap.card;
    site.trap.cost = 0;
    // The face-down site already holds only the public Ordinary draft face.
    delete (site as any)._ownerCard;
  }
}
