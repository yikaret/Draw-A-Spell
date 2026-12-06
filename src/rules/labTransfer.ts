import type { Artifact, Avatar, Card, Game, PlayerId, Region, Site, Unit } from '../App';
import { peekAuraSourceCard, extractAuraSourceCard } from '../aura.helpers';

type Aura = Game['auras'][number];
type Direction = 'N'|'S'|'E'|'W';
export type LabSidePile = `side:${string}`;
export type LabPile = 'hand'|'atlas'|'spellbook'|'cemetery'|'banished'|'collection'|LabSidePile;
export type LabSource = {zone:LabPile;pid:PlayerId;id:string}|
  {zone:'realm';kind:'avatar'|'unit'|'artifact'|'site'|'aura';id:string}|{zone:'catalog';card:Card};
type Location = {zone:'realm';pid:PlayerId;x:number;y:number;region:Region;borderDir?:Direction;replaceAvatar?:boolean;carrierId?:string};
export type LabDestination = {zone:LabPile;pid:PlayerId;position?:'top'|'bottom'}|Location;
type Piece = Unit|Artifact|Site|Aura;
type Meta = {_ownerPid?:PlayerId;_srcCard?:Card;_physicalFormCard?:Card;_exclusiveToUnitId?:string;
  _algorHand?:Card[];_morganaHand?:Card[];_pos?:{x:number;y:number};_cardOwnerPid?:PlayerId};
const md=(x:object)=>x as Meta;
const fields=(x:object)=>x as Record<string,unknown>;
const seats=[1,2] as const;
const side=(zone:LabPile):zone is LabSidePile=>zone.startsWith('side:');
const player=(pid:unknown):pid is PlayerId=>pid===1||pid===2;
const units=(g:Game)=>[...new Map(g.board.flatMap(row=>row.flatMap(c=>c.units)).map(u=>[u.id,u])).values()];
function heldLocation(a:Artifact,carrier?:Unit|null){
  const tiles=carrier&&fields(carrier)._multiTileLocations as {x:number;y:number;region:Region}[]|undefined;
  const pos=!carrier||(Array.isArray(tiles)&&tiles.some(t=>t.x===a.x&&t.y===a.y&&t.region===a.region))?a:carrier;
  return {x:pos.x,y:pos.y,region:pos.region};
}

/** Hand bindings are actual card storage, not copies for the picker. Morgana
 * and Omphalos have their own piles; bound Magic lives in its owner's hand. */
function sideTargets(g:Game,pid:PlayerId){
  const out:{zone:LabSidePile;label:string;key:'_algorHand'|'_morganaHand'|'bound';host:Unit|Artifact}[]=[];
  for(const u of units(g)){
    if(u.kind==='Avatar'||u.player!==pid)continue;
    if(/^morgana le fay$/i.test(u.name)||Array.isArray(md(u)._morganaHand))
      out.push({zone:`side:morgana:${u.id}`,label:u.name+' hand',key:'_morganaHand',host:u});
    if(g.handSpells[pid].some(c=>md(c)._exclusiveToUnitId===u.id))
      out.push({zone:`side:bound:${u.id}`,label:u.name+' bound spells',key:'bound',host:u});
  }
  for(const a of g.artifacts)if(/Omphalos$/i.test(a.name)&&(a.player??a.owner)===pid)
    out.push({zone:`side:algor:${a.id}`,label:a.name+' hand',key:'_algorHand',host:a});
  return out;
}
export const labSidePiles=(g:Game,pid:PlayerId)=>sideTargets(g,pid).map(({zone,label})=>({zone,label}));
export function labPileCards(g:Game,pid:PlayerId,z:LabPile):readonly Card[]{
  if(!player(pid))return [];
  if(z==='hand'){
    const holders=new Set(units(g).filter(u=>u.player===pid&&u.kind!=='Avatar').map(u=>u.id));
    return [...g.handAtlas[pid],...g.handSpells[pid].filter(c=>!holders.has(md(c)._exclusiveToUnitId??''))];
  }
  if(z==='atlas'||z==='spellbook'||z==='collection')return g.decks[pid][z]??[];
  if(z==='cemetery'||z==='banished')return g[z][pid];
  const s=sideTargets(g,pid).find(t=>t.zone===z);
  return !s?[]:s.key==='bound'?g.handSpells[pid].filter(c=>md(c)._exclusiveToUnitId===s.host.id):md(s.host)[s.key]??[];
}
type Found = {kind:LabSource['zone']|'site'|'artifact'|'unit'|'avatar'|'aura';owner?:PlayerId;piece?:Piece;card?:Card;x?:number;y?:number;region?:Region};
function resolve(g:Game,s:LabSource):Found|undefined{
  if(s.zone==='catalog')return {kind:'catalog',card:s.card};
  if(s.zone!=='realm'){
    const c=labPileCards(g,s.pid,s.zone).find(c=>c.id===s.id);
    return c&&{kind:s.zone,card:c,owner:md(c)._ownerPid??s.pid};
  }
  if(s.kind==='site'){
    for(let y=0;y<g.height;y++)for(let x=0;x<g.width;x++){
      const p=g.board[y][x].site;if(p?.id!==s.id)continue;
      // A Trap's public face and a Rubble token's shared art template are
      // not physical cards. A copied Trap still belongs to Mirror Realm.
      const original=(p as Site & {_ownerCard?:Card})._ownerCard;
      const card=p.rubble?undefined:p.mirrorProfile&&p.trap?original:original??p.trap?.card??md(p)._srcCard;
      return {kind:'site',piece:p,card,owner:md(p)._ownerPid??p.controller??undefined,x,y,region:'surface'};
    }
  }else if(s.kind==='artifact'){
    const p=g.artifacts.find(a=>a.id===s.id);
    if(p){const bearer=p.carriedBy?units(g).find(u=>u.id===p.carriedBy):null;
      return {kind:'artifact',piece:p,card:md(p)._physicalFormCard??md(p)._srcCard,owner:md(p)._cardOwnerPid??p.owner??p.player??undefined,
        ...heldLocation(p,bearer)};}
  }else if(s.kind==='aura'){
    const p=g.auras.find(a=>a.id===s.id);
    if(p)return {kind:'aura',piece:p,card:peekAuraSourceCard(g,p),owner:md(p)._ownerPid??p.player,...p.anchor,region:'surface'};
  }else{
    const p=s.kind==='avatar'?seats.map(pid=>g.avatars[pid]).find(a=>a.id===s.id):units(g).find(u=>u.kind==='Token'&&u.id===s.id);
    if(p)return {kind:s.kind,piece:p,card:md(p)._physicalFormCard??md(p)._srcCard,owner:md(p)._ownerPid??p.player,x:p.x,y:p.y,region:p.region};
  }
}
type Host = {
  settled(g:Game):boolean;uid():string;
  largeFits(g:Game,u:{id:string;name:string},l:Location):boolean;
  moveLarge(g:Game,u:Unit,l:Location):void;
  stage(g:Game,c:Card,l:Location,owner:PlayerId):Piece|undefined;
  auraShape(n:string):Aura['shape']; intersectionFits(g:Game,l:Location):boolean;
  refresh(g:Game):void; refreshBearer(g:Game,u:Unit):void;
  indexAura(g:Game,a:Aura):void;
  portable(a:Artifact|Extract<Card,{kind:'ArtifactCard'}>):boolean;
  redRock(g:Game,l:Location):boolean;
  positionedRegions(g:Game,x:number,y:number):readonly Region[];
};
/** List physically present bearers (including units on a secondary occupied
 * footprint tile). No geometry helpers here: merely opening a picker must
 * not update live rules caches or create a bearer. */
export function labCarriersAt(g:Game,x:number,y:number,region:Region):Unit[]{
  const cell=g.board[y]?.[x];if(!cell)return [];
  return [...new Map(cell.units.filter(u=>{
    if(occupiedRelationship(u)||fields(u).inactive)return false;
    const pts=fields(u)._multiTileLocations as {x:number;y:number;region:Region}[]|undefined;
    return u.x===x&&u.y===y&&u.region===region||Array.isArray(pts)&&pts.some(p=>p.x===x&&p.y===y&&p.region===region);
  }).map(u=>[u.id,u])).values()];
}
const occupiedRelationship=(p:Piece)=>{
  const f=fields(p);
  return !!(f.kind==='Token'&&f.carriedBy) || ['_infusionBinding','_hemogolemBinding','_grosseBinding','_enchantressAura','_ridingUnitId','_riderId',
    '_constrictedId','_constrictedBy','_tombstoneWardensBinding','_kairosPhysical','_carryHost','carriedByUnit',
    '_tombstoneWardensArtifact','_swallowedBy','_swallowedUnits','_tringhConstrictee','_gargantulaCocoonedBy',
    '_carriedMinions','_grosseLayers','_grosseBindings','babelParts','_kairosArchive','_pithImpStolen'].some(k=>Array.isArray(f[k])?(f[k] as unknown[]).length>0:!!f[k]);
};
const inRange=(g:Game,d:Location)=>Number.isInteger(d.x)&&Number.isInteger(d.y)&&d.x>=0&&d.y>=0&&d.x<g.width&&d.y<g.height;
/** Validators run while painting a small menu: do not clone, allocate card
 * identities, prompt, or trigger gameplay. The committed edit operates on
 * a separate snapshot; a cancelled/stale/invalid transfer changes nothing. */
export function createLabTransfers(h:Host){
  function labSourceIssue(g:Game,s:LabSource):string|null{
    const gm=(g as Game&{_gmMode?:{enabled:boolean;rulesActive:boolean;source?:string}})._gmMode;
    if(gm?.source!=='test'||!gm.enabled||gm.rulesActive)return 'Pause the Rules Lab to edit this position.';
    if(!h.settled(g))return 'Finish or cancel the pending decision first.';
    const p=resolve(g,s);
    if(!p)return 'That card or piece is no longer in the selected location.';
    if(p.piece&&occupiedRelationship(p.piece))return 'Separate the linked, mounted, or combined pieces before moving this object.';
    if(p.kind==='site'){
      const cell=g.board[p.y!][p.x!];
      if(cell.units.some(u=>u.region!=='void')||cell.artifacts.some(a=>a.region!=='void'))
        return 'Move the occupants off this site first.';
    }
    return null;
  }
  function labTransferIssue(g:Game,s:LabSource,d:LabDestination):string|null{
    const problem=labSourceIssue(g,s);if(problem)return problem;
    if(!player(d.pid))return 'Choose Player 1 or Player 2.';
    const p=resolve(g,s)!;
    if(s.zone==='realm'&&p.piece){
      const piece=p.piece;
      if((md(piece)._algorHand?.length||md(piece)._morganaHand?.length||
        seats.some(pid=>g.handSpells[pid].some(c=>md(c)._exclusiveToUnitId===piece.id))) &&
        (d.zone!=='realm'||d.pid!==(fields(piece).player??p.owner)))return 'Move the cards out of this piece’s private hand first.';
    }
    if(d.zone!=='realm'){
      const generated=p.piece&&(!md(p.piece)._physicalFormCard&&fields(p.piece)._tokenCard ||
        fields(p.piece)._isToken||fields(p.piece)._gargoyleToken);
      if(!p.card||p.kind==='avatar'||generated||fields(p.card)._tokenCard)return 'This Avatar or generated piece can only be moved within the realm.';
      if(p.card.kind==='Avatar'&&d.zone!=='collection')return 'Avatar cards belong in a collection, not in a hand or draw pile.';
      if(d.zone==='atlas'&&p.card.kind!=='Site')return 'Only sites go in the Atlas.';
      if(d.zone==='spellbook'&&p.card.kind==='Site')return 'Sites belong in the Atlas.';
      if(side(d.zone)){
        const t=sideTargets(g,d.pid).find(t=>t.zone===d.zone);
        if(!t)return 'That private hand no longer exists.';
        if(p.card.kind==='Site')return 'Private hands hold Spellbook cards, not sites.';
      }
      if(s.zone!=='catalog'&&s.zone!=='realm'&&s.zone===d.zone && s.pid===d.pid){
        if(d.zone!=='atlas'&&d.zone!=='spellbook')return 'The card is already there.';
        const cards=labPileCards(g,d.pid,d.zone);
        if(cards[d.position==='bottom'?cards.length-1:0]?.id===s.id)return 'The card is already there.';
      }
      return null;
    }
    if(!inRange(g,d))return 'Choose a tile inside the realm.';
    const site=g.board[d.y][d.x].site;
    const kind=p.piece?p.kind:p.card?.kind==='Site'?'site':p.card?.kind==='Avatar'?'avatar':
      p.card?.kind==='ArtifactCard'?'artifact':p.card?.kind==='AuraCard'?'aura':p.card?.kind==='Unit'?'unit':'magic';
    if(kind==='magic')return 'Magic resolves as a spell; it cannot be placed on the board.';
    if(d.carrierId){
      if(kind!=='artifact')return 'Only portable artifacts can be placed with a bearer.';
      if(!h.portable((p.piece??p.card) as Artifact|Extract<Card,{kind:'ArtifactCard'}>))
        return 'Monuments and Automatons cannot be equipped.';
      const bearer=labCarriersAt(g,d.x,d.y,d.region).find(u=>u.id===d.carrierId);
      if(!bearer||bearer.player!==d.pid)return 'Choose a bearer controlled by this player at the selected location.';
      if(p.kind==='artifact'&&(p.piece as Artifact).carriedBy===bearer.id)return 'That bearer already carries this artifact.';
      if(h.redRock(g,d))return 'Red Rock of Ravannis forbids carrying artifacts here.';
    }
    const footprint=p.piece&&fields(p.piece)._multiTileLocations;
    if(Array.isArray(footprint)&&footprint.length>1&&!fields(p.piece!).size2x2)
      return 'This piece has a linked or variable footprint and cannot be relocated as a single tile.';
    if(kind==='site')return d.region!=='surface'?'Place a site in the surface slot.':site?'Move the existing site first.':null;
    if(kind==='avatar'){
      if(p.kind==='avatar'&&(p.piece as Avatar).player!==d.pid)return 'Move the Avatar in its own seat.';
      if(p.kind!=='avatar'){
        if((s.zone!=='catalog'&&s.zone!=='collection')||!d.replaceAvatar)return 'Confirm replacement of this seat’s current Avatar.';
        const a=g.avatars[d.pid];
        if(a.carrying.length||occupiedRelationship(a)||fields(a)._imposterMaskName||fields(a)._imposterBaseName)
          return 'Separate the Avatar from its gear, mask or linked pieces before replacing it.';
      }
      // The scenario builder also allows the opening Avatar above an empty
      // square, as well as legitimate post-effect positions in other regions.
      if(d.region!=='surface'&&!h.positionedRegions(g,d.x,d.y).includes(d.region))return 'That region does not exist on this tile.';
    }
    if(kind==='aura'){
      if(d.region!=='surface')return 'Position an aura by its surface anchor.';
      const shape=p.kind==='aura'?(p.piece as Aura).shape:h.auraShape(p.card!.name);
      if(shape==='2x2'&&!h.intersectionFits(g,d))return 'A 2×2 aura needs an intersection with four squares.';
      if(shape==='border' && !d.borderDir && !(p.piece as Aura|undefined)?.borderDir)return 'Choose the border direction.';
    }else if(kind!=='avatar'&&!h.positionedRegions(g,d.x,d.y).includes(d.region))return 'That region does not exist on this tile.';
    if(kind==='unit' && (fields(p.piece??p.card!).size2x2) &&
      !h.largeFits(g,{id:p.piece?.id??p.card!.id,name:p.piece?.name??p.card!.name},d))return 'This piece needs a complete 2×2 surface footprint.';
    if(p.piece && p.x===d.x&&p.y===d.y&&p.region===d.region &&
      (p.kind==='artifact'?(fields(p.piece).carriedBy??null)===(d.carrierId??null):!fields(p.piece).carriedBy) &&
      ((p.kind==='artifact'&&!d.carrierId&&!(p.piece as Artifact).isMonument)||(fields(p.piece).player??p.owner)===d.pid) &&
      (kind!=='aura'||(p.piece as Aura).shape!=='border'||!d.borderDir||d.borderDir===fields(p.piece).borderDir))return 'The piece is already there.';
    return null;
  }
  function takeCard(g:Game,s:LabSource,p:Found):Card|undefined{
    if(s.zone==='catalog'){const c=structuredClone(s.card);c.id=h.uid();delete md(c)._ownerPid;return c;}
    if(s.zone==='realm')return p.card;
    let zone:Card[]|undefined;
    if(s.zone==='hand')zone=p.card!.kind==='Site'?g.handAtlas[s.pid]:g.handSpells[s.pid];
    else if(s.zone==='atlas'||s.zone==='spellbook'||s.zone==='collection')zone=g.decks[s.pid][s.zone];
    else if(s.zone==='banished'||s.zone==='cemetery')zone=g[s.zone][s.pid];
    else {const t=sideTargets(g,s.pid).find(t=>t.zone===s.zone)!;
      zone=t.key==='bound'?g.handSpells[s.pid]:md(t.host)[t.key];}
    const i=zone?.findIndex(c=>c.id===s.id)??-1;
    if(!zone||i<0)throw new Error('Source changed before the edit was applied.');
    const [card]=zone.splice(i,1);delete md(card)._exclusiveToUnitId;delete fields(card)._gabrielCasterId;return card;
  }
  function putCard(g:Game,d:Exclude<LabDestination,Location>,card:Card){
    let zone:Card[];
    if(d.zone==='hand')zone=card.kind==='Site'?g.handAtlas[d.pid]:g.handSpells[d.pid];
    else if(d.zone==='atlas'||d.zone==='spellbook')zone=g.decks[d.pid][d.zone];
    else if(d.zone==='collection')zone=(g.decks[d.pid].collection??=[]);
    else if(d.zone==='banished'||d.zone==='cemetery')zone=g[d.zone][d.pid];
    else {const t=sideTargets(g,d.pid).find(t=>t.zone===d.zone)!;
      if(t.key==='bound'){md(card)._exclusiveToUnitId=t.host.id;zone=g.handSpells[d.pid];}
      else zone=md(t.host)[t.key]??=[];}
    if((d.zone==='atlas'||d.zone==='spellbook')&&d.position!=='bottom')zone.unshift(card);else zone.push(card);
  }
  function unlinkGear(g:Game,a:Artifact){
    const carrier=a.carriedBy?units(g).find(u=>u.id===a.carriedBy):undefined;
    if(carrier)carrier.carrying=carrier.carrying.filter(id=>id!==a.id);
    a.carriedBy=null;
    for(const c of g.board.flat())c.artifacts=c.artifacts.filter(v=>v.id!==a.id);
    if(carrier)h.refreshBearer(g,carrier);
  }
  function equip(g:Game,a:Artifact,d:Location){
    if(!d.carrierId)return;
    const u=labCarriersAt(g,d.x,d.y,d.region).find(u=>u.id===d.carrierId)!;
    // Setup attachment is not Pick Up: no action, story, Land Deed capture
    // or carrier-change trigger. The global artifact instance stays unique.
    g.board[d.y][d.x].artifacts=g.board[d.y][d.x].artifacts.filter(v=>v.id!==a.id);
    Object.assign(a,{carriedBy:u.id,player:u.player,x:d.x,y:d.y,region:d.region});
    if(!u.carrying.includes(a.id))u.carrying.push(a.id);
    h.refreshBearer(g,u);
  }
  function removeRealm(g:Game,p:Found,d:LabDestination){
    const e=p.piece!;
    if(p.kind==='unit'||p.kind==='avatar'){
      const u=e as Unit;
      // Detaching gear is bookkeeping, not the ability to Drop (which can
      // trigger other cards). Gear follows board moves; it falls at the old
      // location if its bearer leaves the realm.
      for(const a of g.artifacts.filter(a=>a.carriedBy===u.id)){
        const old=heldLocation(a,u);
        if(d.zone==='realm'){
          for(const c of g.board.flat())c.artifacts=c.artifacts.filter(v=>v.id!==a.id);
          Object.assign(a,{x:(d.x+old.x-u.x+g.width)%g.width,y:(d.y+old.y-u.y+g.height)%g.height,region:d.region,player:d.pid});
        }
        else {unlinkGear(g,a);Object.assign(a,{...old,player:null});g.board[old.y][old.x].artifacts.push(a);}
      }
      for(const c of g.board.flat())c.units=c.units.filter(v=>v.id!==u.id);
      delete fields(g)._multiTileIndex;
    }else if(p.kind==='artifact'){
      unlinkGear(g,e as Artifact);
      g.artifacts=g.artifacts.filter(a=>a.id!==e.id);
    }else if(p.kind==='site')g.board[p.y!][p.x!].site=null;
    else if(p.kind==='aura'){
      g.auras=g.auras.filter(a=>a.id!==e.id);
      for(const c of g.board.flat())c.auraIds=c.auraIds.filter(id=>id!==e.id);
      if(d.zone!=='realm')extractAuraSourceCard(g,e);
    }
  }
  function replaceSeat(g:Game,card:Extract<Card,{kind:'Avatar'}>,d:Location){
    const av=g.avatars[d.pid];
    const prior=md(av)._srcCard??g.decks[d.pid].avatar??{id:h.uid(),kind:'Avatar',name:av.name,code:av.avatarCode??'SORCERER',element:av.element,power:av.power,life:20,image:av.image};
    const retired=structuredClone(prior) as Card;md(retired)._ownerPid??=md(av)._ownerPid??d.pid;
    putCard(g,{zone:'collection',pid:d.pid},retired);
    for(const c of g.board.flat())c.units=c.units.filter(v=>v.id!==av.id);
    const next:Avatar={id:av.id,kind:'Avatar',name:card.name,avatarCode:card.code,element:card.element,
      power:card.power,life:card.life,image:card.image,carrying:[],tapped:false,player:d.pid,x:d.x,y:d.y,region:d.region};
    Object.assign(next,{_srcCard:card,_ownerPid:md(card)._ownerPid??d.pid,_startX:d.x,_startY:d.y});
    g.avatars[d.pid]=next;g.protectedDD[d.pid]=false;g.decks[d.pid].avatar=card;g.board[d.y][d.x].units.push(next);
  }
  /** Commit exactly once, on an isolated board. Never run a leave/enter/play
   * event, draw, Deathrite, replacement, or a player's optional decision. */
  function labTransfer(original:Game,s:LabSource,d:LabDestination):{ok:true;game:Game}|{ok:false;error:string}{
    const error=labTransferIssue(original,s,d);if(error)return {ok:false,error};
    try{
      const g=structuredClone(original),p=resolve(g,s)!,owner=(p.card&&s.zone!=='catalog'?md(p.card)._ownerPid:undefined)??p.owner??d.pid;
      const card=takeCard(g,s,p);
      if(card)md(card)._ownerPid??=owner;
      if(p.piece)removeRealm(g,p,d);
      if(d.zone!=='realm')putCard(g,d,card!);
      else if(p.piece){
        const e=p.piece,cell=g.board[d.y][d.x];
        if(p.kind==='unit'||p.kind==='avatar'){
          const u=e as Unit;Object.assign(u,{x:d.x,y:d.y,region:d.region,player:d.pid,_ownerPid:owner});
          if(u.kind==='Avatar')g.avatars[d.pid]=u;
          if(fields(u).size2x2)h.moveLarge(g,u,d);else cell.units.push(u);
        }else if(p.kind==='site'){
          cell.site=e as Site;cell.site.controller=d.pid;md(e)._pos={x:d.x,y:d.y};md(e)._ownerPid=owner;
        }else if(p.kind==='artifact'){
          const a=e as Artifact;Object.assign(a,{x:d.x,y:d.y,region:d.region,owner,player:a.isMonument?d.pid:null});
          g.artifacts.push(a);cell.artifacts.push(a);equip(g,a,d);
        }else if(p.kind==='aura'){
          const a=e as Aura;a.anchor={x:d.x,y:d.y};a.player=d.pid;if(d.borderDir)a.borderDir=d.borderDir;g.auras.push(a);h.indexAura(g,a);
        }
      }else if(card?.kind==='Avatar')replaceSeat(g,card,d);
      else {
        const staged=card&&h.stage(g,card,d,owner);
        if(!staged)throw new Error('This card could not be staged in the chosen location.');
        if(card?.kind==='ArtifactCard')equip(g,staged as Artifact,d);
      }
      h.refresh(g);
      g.log.unshift(`[Rules Lab] ${card?.name??p.piece?.name} → ${d.zone==='realm'?`tile ${1+d.x+d.y*g.width} ${d.region}`:side(d.zone)?labSidePiles(g,d.pid).find(t=>t.zone===d.zone)?.label??'private hand':d.zone} (P${d.pid}).`);
      return {ok:true,game:g};
    }catch(e){return {ok:false,error:e instanceof Error?e.message:'Transfer failed; the board was not changed.'};}
  }
  return {labSourceIssue,labTransferIssue,labTransfer};
}
