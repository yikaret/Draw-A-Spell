import type { Artifact, Card, Game, PlayerId, Site, Token, Unit } from './App';
import { peekAuraSourceCard, trackAuraSourceCard, extractAuraSourceCard } from './aura.helpers';

type Aura = Game['auras'][number];
type Piece = Site | Unit | Artifact | Aura;
type Carrier = Unit & {_carriedMinions?:Token[]; _swallowedUnits?:Unit[]; _swallowedBy?:string; carriedBy?:string|null};
type Point = {x:number; y:number};
type Kind = 'site'|'unit'|'artifact'|'aura';
type Flight={unitId:string;prevAirborne:boolean;expireTurn:number;refreshOnExpiry?:boolean};
type Applied={silenceRemaining?:number;flights:Array<{expirationPlayer:PlayerId;prevAirborne:boolean;refreshOnExpiry?:boolean}>;dropUsed:boolean;pickupUsed:boolean};
type Subject = {kind:Kind; piece:Piece; cells:Point[]; physical?:string; token:boolean; binding?:string; owner?:PlayerId; applied?:Applied};
type Archive = { version:1; subjects:Subject[] };
type ArchiveGame = Game & {_kairosRealmArchive?:Archive;_tempSilencedUnits?:Record<string,number>;_tempFlightBuffs?:Flight[]};
const privateKeys = new Set(['_morganaHand','_algorHand','_pithImpStolen','_kairosArchive','_carriedMinions','_swallowedUnits']);
const copyDomain = (p:Piece):Piece => structuredClone(Object.fromEntries(Object.entries(p).filter(([k])=>!privateKeys.has(k)))) as Piece;

// Index actual objects first, so a large minion is not mistaken for four cards.
// A projected automaton is a facet of its artifact, not an independently recoverable token.
function realm(g:Game):Subject[] {
  const objects=new Map<string,Subject>();
  const add=(kind:Kind,piece:Piece,point?:Point)=>{
    const key=kind+':'+piece.id;
    const existing=objects.get(key);
    if(existing){if(point)existing.cells.push(point);return;}
    const p=piece as Piece & {_srcCard?:Card; _physicalFormCard?:Card; _ownerPid?:PlayerId; _cardOwnerPid?:PlayerId;
      _tokenCard?:boolean; _isToken?:boolean; _gargoyleToken?:boolean; _infusionBinding?:{artifactId:string}; _grosseBinding?:{artifactId:string}; _hemogolemBinding?:{artifactId:string}};
    const source=(kind==='aura'?peekAuraSourceCard(g,p):undefined) ?? p._physicalFormCard ?? (kind==='site'?(p as Site).trap?.card:undefined) ?? p._srcCard;
    const token=!!(p._tokenCard||p._isToken||p._gargoyleToken||source?._tokenCard||
      kind==='site'&&(p as Site).rubble||kind==='unit'&&(p as Unit).kind==='Token'&&!source);
    const binding=kind==='unit'?(p._infusionBinding??p._grosseBinding??p._hemogolemBinding)?.artifactId:undefined;
    objects.set(key,{kind,piece:p,cells:point?[point]:[],physical:token?undefined:kind==='unit'&&(p as Unit).kind==='Avatar'?p.id:source?.id??piece.id,token,binding,
      owner:p._cardOwnerPid??p._ownerPid??source?._ownerPid??(p as Artifact).owner??(p as Token).player??(p as Site).controller??undefined});
  };
  for(const [y,row] of g.board.entries())for(const [x,c] of row.entries()){
    if(c.site)add('site',c.site,{x,y});
    for(const u of c.units){add('unit',u,{x,y});for(const passenger of (u as Carrier)._carriedMinions??[])add('unit',passenger);}
  }
  for(const a of g.artifacts)add('artifact',a);
  for(const a of g.auras)add('aura',a);
  for(const [y,row] of g.board.entries())for(const [x,c] of row.entries()){
    for(const a of c.artifacts)objects.get('artifact:'+a.id)?.cells.push({x,y});
    for(const id of c.auraIds)objects.get('aura:'+id)?.cells.push({x,y});
  }
  return [...objects.values()];
}
export function archiveKairosRealm(g:ArchiveGame):void {
  // Never serialize decks, private hands, life totals, old archives or the storyline.
  g._kairosRealmArchive={version:1,subjects:realm(g).map(s=>{
    // Older scenario/land records can lack a source card. Mark the real
    // object so the existing zone-transfer adapters keep its physical id.
    if((s.kind==='site'||s.kind==='artifact')&&s.physical)Object.assign(s.piece,{_kairosPhysical:s.physical});
    if(s.kind==='unit'){
      const unit=s.piece as Unit & {_dropUsedTurn?:number;_riderPickupTurn?:number};
      const silenced=g._tempSilencedUnits?.[unit.id];
      // FAQ 1/4: applied effects follow this specific original, even when
      // their expiry lives in a game-side index; unspent global spells do not.
      s.applied={dropUsed:unit._dropUsedTurn===g.turnNumber,pickupUsed:unit._riderPickupTurn===g.turnNumber,
        silenceRemaining:silenced!=null&&silenced>=g.turnNumber?silenced-g.turnNumber:undefined,
        flights:(g._tempFlightBuffs??[]).filter(f=>f.unitId===unit.id&&f.expireTurn>g.turnNumber)
          .map(f=>({prevAirborne:f.prevAirborne,refreshOnExpiry:f.refreshOnExpiry,
            expirationPlayer:(f.expireTurn-g.turnNumber)%2===0?g.turn:g.turn===1?2:1}))};
    }
    return {...s,piece:copyDomain(s.piece)};
  })};
  g.log.unshift('Kairos the Archivist records the current state of the realm.');
}
export const kairosTracks=(g:ArchiveGame,id:string):boolean=>!!g._kairosRealmArchive?.subjects.some(s=>s.physical===id||(s.kind==='site'&&(s.piece as Site).babelParts?.some(p=>p.card.id===id)));
export function redactKairosArchive(g:ArchiveGame):void {delete g._kairosRealmArchive;}

type Zone = {pid:PlayerId; kind:'grave'|'collection'|'ordinary'|'banished'; cards:Card[]; remove?:(card:Card)=>void};
function zones(g:Game):Zone[]{
  const result:Zone[]=[];
  for(const pid of [1,2] as const){
    for(const cards of [g.handAtlas[pid],g.handSpells[pid],g.decks[pid].atlas,g.decks[pid].spellbook])result.push({pid,kind:'ordinary',cards});
    result.push({pid,kind:'grave',cards:g.cemetery[pid]}, {pid,kind:'collection',cards:g.decks[pid].collection??[]}, {pid,kind:'banished',cards:g.banished[pid]});
  }
  for(const {piece} of realm(g)){
    const p=piece as Token & {_morganaHand?:Card[]; _algorHand?:Card[]; _pithImpStolen?:{owner:PlayerId;card:Card}};
    for(const cards of [p._morganaHand,p._algorHand])if(cards)result.push({pid:p.player,kind:'ordinary',cards});
    const held=p._pithImpStolen;
    if(held)result.push({pid:held.owner,kind:'ordinary',cards:[held.card],remove:()=>{delete p._pithImpStolen;}});
  }
  return result;
}
type Protected=(owner:PlayerId)=>boolean;
type Part=NonNullable<Site['babelParts']>[number];
// Babel is one site in the realm, but two physical originals for zone access.
// Inference from Kairos FAQ 6/11/12 and Babel's FAQ: without both originals
// there is no Tower to restore. The available original keeps its printed form.
function standalone(s:Subject,part:Part):Subject {
  const {card,owner}=part, tower=s.piece as Site;
  const elements=card.elements??[];
  const piece:Site & {_srcCard:Card;_kairosPhysical:string;_ownerPid:PlayerId}={
    id:part.card.id,type:'Site',name:card.name,controller:tower.controller,elements:[...elements],
    isWater:elements.includes('Water'),text:card.text,image:card.image,rarity:card.rarity,
    _srcCard:card,_kairosPhysical:card.id,_ownerPid:owner,
  };
  return {...s,piece,owner,physical:card.id};
}
function facets(s:Subject):Subject[]{
  const parts=s.kind==='site'?(s.piece as Site).babelParts:undefined;
  return parts?.length?parts.map(part=>standalone(s,part)):[s];
}
/** One physical card can authorize at most one archived subject. Before
 * offering a fee, run the same identity checks used to restore the card.
 * A duplicate id in an old hand, realm or archive is not valid access. */
function recoveryIndex(g:ArchiveGame,archive:Archive){
  const current=realm(g),locations=zones(g),counts=new Map<string,number>();
  const originals=current.flatMap(container=>facets(container).map(s=>({s,container})));
  for(const s of archive.subjects.flatMap(facets))if(!s.binding&&s.physical)counts.set(s.physical,(counts.get(s.physical)??0)+1);
  const source=(s:Subject)=>{
    if(s.binding||s.physical&&(counts.get(s.physical)??0)!==1)return null;
    const same=originals.filter(({s:c})=>s.token?c.kind===s.kind&&c.piece.id===s.piece.id:!!s.physical&&c.physical===s.physical);
    const matches=s.physical?locations.flatMap(zone=>zone.cards.filter(c=>c.id===s.physical).map(card=>({zone,card}))):[];
    // A second physical form of another kind is also ambiguous, not a reason to clone it.
    if(same.length+matches.length>1 || same[0]&&same[0].s.kind!==s.kind)return null;
    const live=same[0]?.s,container=same[0]?.container,zone=matches[0]?.zone;
    if(zone?.kind==='banished'||!live&&!zone&&!s.token)return null;
    return {live,container,zone,card:matches[0]?.card};
  };
  return {current,source};
}
export function kairosNeedsAccess(g:ArchiveGame,protectedGrave:Protected):boolean{
  const archive=g._kairosRealmArchive;if(!archive||archive.version!==1)return false;
  const {source}=recoveryIndex(g,archive);
  return archive.subjects.flatMap(facets).some(s=>{const z=source(s)?.zone;return !!z && (z.kind==='collection'||z.kind==='grave'&&!protectedGrave(z.pid));});
}

type Hooks={protectedGrave:Protected; banishSite:(s:Site)=>void; position:(a:Artifact)=>Point & {region:Artifact['region']}; settle:(points:Point[])=>void};
export function restoreKairosRealm(g:ArchiveGame,leaving:string,canAccess:boolean,h:Hooks):void {
  const archive=g._kairosRealmArchive;
  if(!archive || archive.version!==1)return; // Never replay a legacy whole-game save as a realm archive.
  const {current,source}=recoveryIndex(g,archive),restored=new Map<string,Subject>();
  type Origin=NonNullable<ReturnType<typeof source>>;
  const moves:Array<{s:Subject; live?:Subject; origins:Origin[]}>=[];
  for(const s of archive.subjects){
    if(s.piece.id===leaving)continue;
    const pieces=facets(s), available=pieces.flatMap(part=>{
      const origin=source(part);if(!origin)return [];
      const {zone}=origin;
      return zone&&(zone.kind==='grave'&&h.protectedGrave(zone.pid)||!canAccess&&(zone.kind==='grave'||zone.kind==='collection'))?[]:[{part,origin}];
    });
    if(!available.length)continue;
    const target=pieces.length===available.length?s:available[0].part;
    const origins=available.map(o=>o.origin),one=origins[0];
    // Never mutate one standalone piece into two physical cards, or reuse a
    // merged container as a half. New runtime objects are safe for site return.
    const live=s.kind==='site'&&(pieces.length>1||one.live!==one.container)?undefined:one.live;
    moves.push({s:target,live,origins});
    restored.set(s.piece.id,s);
  }
  for(const s of archive.subjects)if(s.binding&&restored.has(s.binding)){
    moves.push({s,live:current.find(c=>c.kind==='unit'&&c.piece.id===s.piece.id),origins:[]}); restored.set(s.piece.id,s);
  }
  const oldIds=new Set(moves.flatMap(m=>m.origins.flatMap(o=>o.container?[o.container.piece.id]:[]).concat(m.live?[m.live.piece.id]:[])));
  const consumed=new Set(moves.flatMap(m=>m.origins.flatMap(o=>o.live?.physical?[o.live.physical]:[])));
  for(const s of current)if(s.kind==='site'&&oldIds.has(s.piece.id)){
    const leftover=(s.piece as Site).babelParts?.find(p=>!consumed.has(p.card.id));
    if(leftover)for(const {x,y} of s.cells)g.board[y][x].site=standalone(s,leftover).piece as Site;
  }
  const newCarried=g.artifacts.filter(a=>!oldIds.has(a.id)&&!!a.carriedBy&&oldIds.has(a.carriedBy)).map(a=>({a,pos:h.position(a)}));
  for(const {kind,piece} of current)if(kind==='unit'){
    const carrier=piece as Carrier;
    if(!carrier._carriedMinions)continue;
    carrier._carriedMinions=carrier._carriedMinions.filter(p=>{
      if(oldIds.has(p.id))return false;
      if(!oldIds.has(carrier.id))return true;
      Object.assign(p,{carriedBy:null,x:carrier.x,y:carrier.y,region:carrier.region});
      if(!g.board[p.y][p.x].units.some(u=>u.id===p.id))g.board[p.y][p.x].units.push(p);
      return false;
    });
  }
  // Vacate every moving source before placing any destination, so crossing sites never banish one another.
  for(const c of g.board.flat()){
    if(c.site&&oldIds.has(c.site.id))c.site=null;
    c.units=c.units.filter(p=>!oldIds.has(p.id));c.artifacts=c.artifacts.filter(p=>!oldIds.has(p.id));c.auraIds=c.auraIds.filter(id=>!oldIds.has(id));
  }
  g.artifacts=g.artifacts.filter(p=>!oldIds.has(p.id));g.auras=g.auras.filter(p=>!oldIds.has(p.id));
  for(const {a,pos} of newCarried){
    for(const c of g.board.flat())c.artifacts=c.artifacts.filter(p=>p.id!==a.id);
    Object.assign(a,{x:pos.x,y:pos.y,region:pos.region,carriedBy:null});g.board[pos.y][pos.x].artifacts.push(a);
  }
  const held:Token[]=[];
  for(const {s,live,origins} of moves){
    for(const {zone,card} of origins)if(zone&&card){const i=zone.cards.indexOf(card);if(i>=0){if(zone.remove)zone.remove(card);else zone.cards.splice(i,1);}}
    const card=origins[0]?.card,oldRuntime=live?.piece.id;
    const next=copyDomain(s.piece);
    // Keep live object identity where possible (e.g. queued actions and the canonical avatar).
    const p=(s.kind==='unit'&&(next as Unit).kind==='Avatar'?g.avatars[(next as Unit).player]:live?.piece)??next;
    if(p!==next){
      const playerHealth=(next as Unit).kind==='Avatar'?{life:(p as Game['avatars'][1]).life,deathsDoor:(p as Game['avatars'][1]).deathsDoor}:null;
      for(const k of Object.keys(p))if(!privateKeys.has(k))delete (p as unknown as Record<string,unknown>)[k];
      Object.assign(p,next,playerHealth);
    }
    if(s.kind==='site')for(const {x,y} of s.cells){const c=g.board[y][x];if(c.site)h.banishSite(c.site);c.site=p as Site;}
    if(s.kind==='unit'){
      if(s.applied){
        const a=s.applied,unit=p as Unit&{_dropUsedTurn?:number;_riderPickupTurn?:number};
        const old=oldRuntime??unit.id;
        if(g._tempSilencedUnits){delete g._tempSilencedUnits[old];delete g._tempSilencedUnits[unit.id];}
        if(a.silenceRemaining!=null)(g._tempSilencedUnits??={})[unit.id]=g.turnNumber+a.silenceRemaining;
        if(g._tempFlightBuffs)g._tempFlightBuffs=g._tempFlightBuffs.filter(f=>f.unitId!==old&&f.unitId!==unit.id);
        for(const f of a.flights)(g._tempFlightBuffs??=[]).push({unitId:unit.id,prevAirborne:f.prevAirborne,refreshOnExpiry:f.refreshOnExpiry,
          expireTurn:g.turnNumber+(g.turn===f.expirationPlayer?2:1)});
        if(a.dropUsed)unit._dropUsedTurn=g.turnNumber;else delete unit._dropUsedTurn;
        if(a.pickupUsed)unit._riderPickupTurn=g.turnNumber;else delete unit._riderPickupTurn;
      }
      for(const {x,y} of s.cells)g.board[y][x].units.push(p as Unit);if(!s.cells.length&&(p as Carrier).carriedBy)held.push(p as Token);
    }
    if(s.kind==='artifact'){g.artifacts.push(p as Artifact);for(const {x,y} of s.cells)g.board[y][x].artifacts.push(p as Artifact);}
    if(s.kind==='aura'){
      if(live&&live.piece.id!==s.piece.id)extractAuraSourceCard(g,live.piece as Aura);
      if(card&&s.owner)trackAuraSourceCard(g,p,s.owner,card);
      g.auras.push(p as Aura);for(const {x,y} of s.cells)g.board[y][x].auraIds.push(p.id);
    }
  }
  // Only existing carriers and objects can remain linked. Rebuild inverse lists after all placements.
  const units=new Map(g.board.flat().flatMap(c=>c.units.map(u=>[u.id,u] as const)));
  for(const p of held){const carrier=p.carriedBy?units.get(p.carriedBy) as Carrier|undefined:undefined;
    if(carrier)(carrier._carriedMinions??=[]).push(p);
    else{p.carriedBy=null;g.board[p.y][p.x].units.push(p);}units.set(p.id,p);
  }
  for(const unit of units.values()){const u=unit as Carrier;if(u._swallowedUnits)u._swallowedUnits=[];}
  for(const unit of units.values()){const u=unit as Carrier;if(!u._swallowedBy)continue;const frog=units.get(u._swallowedBy) as Carrier|undefined;
    if(frog&&frog.x===u.x&&frog.y===u.y&&frog.region===u.region)(frog._swallowedUnits??=[]).push(u);
    else delete u._swallowedBy;
  }
  for(const u of units.values())u.carrying=[];
  for(const a of g.artifacts)if(a.carriedBy){
    const u=units.get(a.carriedBy);if(u)u.carrying.push(a.id);
    else{a.carriedBy=null;const c=g.board[a.y]?.[a.x];if(c&&!c.artifacts.some(p=>p.id===a.id))c.artifacts.push(a);}
  }
  h.settle(g.board.flatMap((row,y)=>row.map((_,x)=>({x,y}))));
  g.log.unshift('Kairos returns the available archived cards to their recorded state.');
}
