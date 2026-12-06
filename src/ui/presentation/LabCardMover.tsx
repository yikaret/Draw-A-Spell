import React, { useEffect, useMemo, useRef, useState } from 'react';
import { auraShapeForCard, getArtifactCurrentPosition, judgePieceIsArtifactProxy, labCarriersAt, labPileCards, labSidePiles, labTransferIssue,
  type Card, type Game, type LabDestination, type LabPile, type LabSource, type PlayerId, type Region } from '../../App';
import './labCardMover.css';

type Tile = {x:number;y:number};
export type LabCardIntent =
  | {kind:'browse'}
  | {kind:'receive'|'catalog';x:number;y:number;region?:Region}
  | {kind:'move';source:LabSource;tile?:Tile}
  | {kind:'pile';pid:PlayerId;zone:LabPile};
type Entry={source:LabSource;name:string;kind:Card['kind'];detail:string;pid?:PlayerId;tile?:Tile};
const piles={hand:'Hand',atlas:'Atlas',spellbook:'Spellbook',cemetery:'Cemetery',banished:'Banished',collection:'Collection'} as const;
const kinds={Site:'Site',Avatar:'Avatar',Unit:'Minion',ArtifactCard:'Artifact',AuraCard:'Aura',Spell:'Magic'} as const;
const seats=[1,2] as const;
const regions:Region[]=['surface','underground','underwater','void'];
const group=(p:PlayerId,z:LabPile)=>p+'|'+z;
const sourceGroup=(s:LabSource)=>s.zone==='catalog'||s.zone==='realm'?s.zone:group(s.pid,s.zone);
const key=(s:LabSource)=>s.zone==='catalog'?'catalog:'+s.card.id:s.zone==='realm'?'realm:'+s.kind+':'+s.id:sourceGroup(s)+':'+s.id;
const tileNo=(g:Game,t:Tile)=>1+t.x+t.y*g.width;
const label=(g:Game,p:PlayerId,z:LabPile)=>piles[z as keyof typeof piles]??labSidePiles(g,p).find(s=>s.zone===z)?.label??'Side hand';
const pileOptions=(g:Game,p:PlayerId)=>[...Object.entries(piles).map(([z,label])=>({zone:z as LabPile,label})),...labSidePiles(g,p)];
const parsePile=(value:string):{pid:PlayerId;zone:LabPile}=>{
  const i=value.indexOf('|');
  return {pid:Number(value.slice(0,i)) as PlayerId,zone:value.slice(i+1) as LabPile};
};

// One entry per live piece, even if a multi-tile minion or aura covers
// several cells. A board object's ID is not the ID of its physical card.
export function labRealmMenuEntries(g:Game):Entry[]{
  const out:Entry[]=[],seen=new Set<string>();
  const add=(kind:'site'|'unit'|'avatar'|'artifact'|'aura',id:string,name:string,cardKind:Card['kind'],tile:Tile,region:Region,pid?:PlayerId)=>{
    const source:LabSource={zone:'realm',kind,id};
    if(seen.has(key(source)))return;
    seen.add(key(source));out.push({source,name,kind:cardKind,tile,pid,detail:`Tile ${tileNo(g,tile)} · ${region}${pid?' · P'+pid:''}`});
  };
  for(const [y,row] of g.board.entries())for(const [x,c] of row.entries()){
    if(c.site)add('site',c.site.id,c.site.name,'Site',{x,y},'surface',c.site.controller??undefined);
    for(const u of c.units){
      if(judgePieceIsArtifactProxy(g,u))continue;
      add(u.kind==='Avatar'?'avatar':'unit',u.id,u.name,u.kind==='Avatar'?'Avatar':'Unit',u,u.region,u.player);
    }
  }
  for(const a of g.artifacts){
    const at=getArtifactCurrentPosition(g,a);
    add('artifact',a.id,a.name,'ArtifactCard',at,at.region,a.player??a.owner??undefined);
  }
  for(const a of g.auras)add('aura',a.id,a.name,'AuraCard',a.anchor,'surface',a.player);
  return out;
}

type Props={
  game:Game;intent:LabCardIntent;catalog:Card[]|null;defaultPlayer:PlayerId;
  picking:boolean;boardPick:(Tile&{seq:number})|null;
  onPick:()=>void;onResume:()=>void;onClose:()=>void;
  onCommit:(s:LabSource,d:LabDestination)=>string|null;
};
export function LabCardMover({game:g,intent,catalog,defaultPlayer,picking,boardPick,onPick,onResume,onClose,onCommit}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const realm=useMemo(()=>labRealmMenuEntries(g),[g]);
  const direct=intent.kind==='move'?intent.source:null;
  const onBoard=direct?.zone==='realm'?realm.find(r=>key(r.source)===key(direct)):undefined;
  const directPid=onBoard?.pid??(direct&&'pid' in direct?direct.pid:defaultPlayer);
  const directMagic=direct&&'pid' in direct&&labPileCards(g,direct.pid,direct.zone).find(c=>c.id===direct.id)?.kind==='Spell';
  const fixed=intent.kind==='receive'||intent.kind==='catalog'?intent:null;
  const [from,setFrom]=useState(()=>{
    if(intent.kind==='pile')return group(intent.pid,intent.zone);
    if(intent.kind==='move')return sourceGroup(intent.source);
    if(intent.kind==='receive'){
      const pid=[defaultPlayer,...seats.filter(p=>p!==defaultPlayer)].find(p=>labPileCards(g,p,'hand').some(c=>
        c.kind!=='Spell'&&(c.kind!=='Site'||!g.board[intent.y][intent.x].site)));
      return pid?group(pid,'hand'):'realm';
    }
    return 'catalog';
  });
  const [selected,setSelected]=useState<string|null>(()=>intent.kind==='move'?key(intent.source):null);
  const [query,setQuery]=useState(''),[limit,setLimit]=useState(32);
  const [to,setTo]=useState<string>(()=>fixed?'realm':directMagic?group(directPid,'cemetery'):direct?'realm':group(defaultPlayer,'hand'));
  const [player,setPlayer]=useState<PlayerId>(directPid);
  const [targetTile,setTargetTile]=useState<Tile|null>(fixed??(intent.kind==='move'?intent.tile??null:null));
  const [region,setRegion]=useState<Region>(fixed?.region??g.viewRegion??'surface');
  const currentBorder=(s:LabSource|null)=>s?.zone==='realm'&&s.kind==='aura'?g.auras.find(a=>a.id===s.id)?.borderDir:undefined;
  const [order,setOrder]=useState<'top'|'bottom'>('top'),[border,setBorder]=useState<'N'|'S'|'E'|'W'>(()=>currentBorder(direct)??'N');
  const [swap,setSwap]=useState(false),[error,setError]=useState(''),[carrier,setCarrier]=useState('');
  const [fillPile,setFillPile]=useState(false);
  useEffect(()=>{if(boardPick){setTargetTile(boardPick);setError('');setSwap(false);setCarrier('');}},[boardPick]);
  useEffect(()=>{
    const el=dialog.current;if(!el)return;
    if(!picking && !el.open){if(typeof el.showModal==='function')el.showModal();else el.setAttribute('open','');}
    else if(picking && el.open){if(typeof el.close==='function')el.close();else el.removeAttribute('open');}
    return ()=>{if(el.open){if(typeof el.close==='function')el.close();else el.removeAttribute('open');}};
  },[picking]);
  const catalogEntries=useMemo(()=>[...(catalog??[])].sort((a,b)=>a.name.localeCompare(b.name)).map((c):Entry=>({
    source:{zone:'catalog',card:c},kind:c.kind,name:c.name,detail:kinds[c.kind],
  })),[catalog]);
  const rows=useMemo(()=>{
    if(from==='catalog')return catalogEntries;
    if(from==='realm')return realm;
    const {pid,zone}=parsePile(from);
    return labPileCards(g,pid,zone).map((c,i,all):Entry=>({source:{zone,pid,id:c.id},name:c.name,kind:c.kind,pid,
      detail:kinds[c.kind]+(zone==='atlas'||zone==='spellbook'?(i===0?' · top':i===all.length-1?' · bottom':' · #'+(i+1)):'')}));
  },[from,g,catalogEntries,realm]);
  const card=selected?rows.find(r=>key(r.source)===selected):undefined;
  const setSource=(value:string)=>{setFrom(value);setQuery('');setSelected(null);setError('');setLimit(32);};
  const choose=(r:Entry)=>{
    setSelected(key(r.source));setError('');setSwap(false);setCarrier('');setBorder(currentBorder(r.source)??'N');
    const pid=r.pid??defaultPlayer;setPlayer(pid);
    if(fixed)setTo('realm');
    else if(fillPile&&intent.kind==='pile')setTo(group(intent.pid,intent.zone));
    else setTo(r.kind==='Avatar'?'realm':r.source.zone==='hand'&&r.kind==='Spell'?group(pid,'cemetery'):
      r.source.zone==='hand'||r.source.zone==='realm'?'realm':group(pid,'hand'));
  };
  const changeTo=(v:string)=>{setTo(v);setError('');setSwap(false);setCarrier('');};
  const sourceOptions=seats.map(p=><optgroup key={p} label={'Player '+p}>{pileOptions(g,p).map(z=>
    <option key={z.zone} value={group(p,z.zone)}>P{p} · {z.label} ({labPileCards(g,p,z.zone).length})</option>)}</optgroup>);
  // Remove obviously unusable card types before showing the picker. Exact
  // footprint, region, ownership and linked-piece checks still run on commit.
  const shown=rows.filter(r=>(!fixed || (r.kind!=='Spell' && !(r.kind==='Site' && g.board[fixed.y][fixed.x].site)))&&
    (!fillPile||intent.kind!=='pile'||(intent.zone==='atlas'?r.kind==='Site':
      intent.zone==='spellbook'?r.kind!=='Site'&&r.kind!=='Avatar':intent.zone==='collection'||r.kind!=='Avatar'))&&
    (r.name+' '+r.detail).toLowerCase().includes(query.trim().toLowerCase()));
  function pileDest(value:string):LabDestination {return {...parsePile(value),position:order};}
  const isRealm=to==='realm';
  const destAt=(t:Tile,r:Region):Extract<LabDestination,{zone:'realm'}>=>({zone:'realm',x:t.x,y:t.y,pid:player,region:r,...(direction?{borderDir:border}:{}),replaceAvatar:swap});
  const replacing=!!card&&card.kind==='Avatar'&&card.source.zone!=='realm'&&isRealm;
  const direction=!!card&&card.kind==='AuraCard'&&auraShapeForCard(card.name)==='border';
  const choices=targetTile&&card&&isRealm?regions.map(r=>{
    const ground=destAt(targetTile,r);
    const bearers=card.kind==='ArtifactCard'?labCarriersAt(g,targetTile.x,targetTile.y,r)
      .filter(u=>!labTransferIssue(g,card.source,{...ground,pid:u.player,carrierId:u.id})):[];
    return {r,why:labTransferIssue(g,card.source,ground),bearers};
  }):[];
  const usable=choices.filter(c=>!c.why||c.bearers.length);
  const effective=usable.some(c=>c.r===region)?region:usable[0]?.r??region;
  const location=choices.find(c=>c.r===effective),bearer=location?.bearers.find(u=>u.id===carrier);
  const dest:LabDestination|null=!isRealm?pileDest(to):targetTile?{...destAt(targetTile,effective),...(bearer?{carrierId:bearer.id,pid:bearer.player}:{})}:null;
  const issue=card&&dest?labTransferIssue(g,card.source,dest):null;
  const samePid=intent.kind==='pile'?intent.pid:defaultPlayer;
  const groups=(destination:boolean)=>destination?seats.map(p=><optgroup key={p} label={'Player '+p}>{pileOptions(g,p).map(z=>{
    const v=group(p,z.zone),why=card&&labTransferIssue(g,card.source,pileDest(v));
    // A deck may allow reordering to its other end even when the present
    // top/bottom choice is a no-op. Keep that destination selectable.
    const deck=z.zone==='atlas'||z.zone==='spellbook';
    const blocked=!!why&&(!deck||!!labTransferIssue(g,card!.source,{zone:z.zone,pid:p,position:order==='top'?'bottom':'top'}));
    if(blocked&&v!==to)return null;
    return <option key={z.zone} value={v} disabled={blocked}>P{p} · {z.label}</option>;
  })}</optgroup>):sourceOptions;
  const closeOnBackdrop=(e:React.MouseEvent<HTMLDialogElement>)=>{
    if(e.target!==e.currentTarget)return;const r=e.currentTarget.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();
  };
  return <>
    {picking&&<div className="lab-pick-notice so-board-action-form" role="status">Tap a destination tile <button type="button" className="so-target-magnet-intent" onClick={onResume}>Back</button></div>}
    <dialog className="lab-mover so-board-action-form so-board-tile-actions" aria-label="Cards and zones" ref={dialog} onClick={closeOnBackdrop}
      onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();onClose();}}>
      <header><div><small>RULES LAB · SETUP</small><h2>{card?(card.source.zone==='catalog'?'Add ':'Move ')+card.name:fixed?'Add to tile '+tileNo(g,fixed):'Cards & zones'}</h2></div>
        <button className="so-target-magnet-intent" type="button" aria-label="Close card mover" onClick={onClose}>Close</button></header>
      {!card?<div className="lab-mover-body">
        {selected&&<p role="status">That piece is no longer available. Choose another card.</p>}
        {fillPile&&intent.kind==='pile'&&<p>Adding to P{samePid} · {label(g,samePid,intent.zone)}</p>}
        <label>Choose from<select value={from} onChange={e=>setSource(e.target.value)}>
          <option value="catalog">Card catalog · new copy</option><option value="realm">Realm · pieces in play</option>{groups(false)}</select></label>
        {intent.kind==='pile'&&!fillPile&&<button type="button" className="so-target-magnet-intent" onClick={()=>{
          setFillPile(true);changeTo(group(intent.pid,intent.zone));setSource('catalog');
        }}>Add a card to this {label(g,intent.pid,intent.zone)}</button>}
        <label>Find a card<input type="search" placeholder="Search by card name" value={query} onChange={e=>{setQuery(e.target.value);setLimit(32);}}/></label>
        <div className="lab-mover-list" aria-label="Available cards">{shown.slice(0,limit).map(r=>
          <button type="button" className="so-target-magnet-intent so-attack-stack-target" key={key(r.source)} onClick={()=>choose(r)}><span>{r.name}</span><small>{r.detail}</small></button>)}
          {shown.length>limit&&<button type="button" className="so-target-magnet-intent" onClick={()=>setLimit(v=>v+32)}>Show more · {shown.length-limit} remaining</button>}
          {!shown.length&&<p role="status">{from==='catalog'&&!catalog?'Loading catalog…':query?'No matching cards.':'No cards available here. Choose a different source.'}</p>}
        </div>
      </div>:<div className="lab-mover-body">
        <div className="lab-mover-selection"><span>{card.source.zone==='realm'?card.detail:card.source.zone==='catalog'?'New copy from the catalog':'From P'+card.source.pid+' · '+label(g,card.source.pid,card.source.zone)}</span>
          <button type="button" className="so-target-magnet-intent" onClick={()=>{setSelected(null);setError('');}}>Change card</button></div>
        <label>Send to<select value={to} onChange={e=>changeTo(e.target.value)}>{card.kind!=='Spell'&&<option value="realm">Realm · a tile</option>}{groups(true)}</select></label>
        {isRealm?<><div className="lab-mover-pair"><label>Player<select value={bearer?.player??player} disabled={!!bearer} onChange={e=>{setPlayer(Number(e.target.value) as PlayerId);setSwap(false);setError('');}}>
          {seats.map(p=><option key={p} value={p}>P{p} · {g.avatars[p].name}</option>)}</select></label>
          <label>Destination tile<select value={targetTile?tileNo(g,targetTile):''} onChange={e=>{
            const n=Number(e.target.value)-1;setTargetTile(n<0?null:{x:n%g.width,y:Math.floor(n/g.width)});setSwap(false);setCarrier('');setError('');
          }}><option value="">Choose tile…</option>{g.board.flatMap((row,y)=>row.map((c,x)=><option key={x+','+y} value={tileNo(g,{x,y})}>
            {tileNo(g,{x,y})} · {c.site?.name??'Void'}</option>))}</select></label></div>
          <button type="button" className="so-target-magnet-intent" onClick={onPick}>Choose tile on the board</button>
          {!!targetTile&&usable.length>0&&<label>Region<select value={effective} onChange={e=>{setRegion(e.target.value as Region);setCarrier('');setError('');}}>
            {usable.map(c=><option key={c.r} value={c.r}>{c.r}</option>)}</select></label>}
          {!!location?.bearers.length&&<label>Place artifact<select value={bearer?.id??''} onChange={e=>{setCarrier(e.target.value);setError('');}}>
            <option value="">{location.why?'Choose a bearer…':'On the ground'}</option>
            {location.bearers.map((u,i)=><option key={u.id} value={u.id}>Carried by P{u.player} · {u.name}{location.bearers.filter(v=>v.name===u.name&&v.player===u.player).length>1?' · #'+(i+1):''}</option>)}
          </select></label>}
          {direction&&<label>Border<select value={border} onChange={e=>setBorder(e.target.value as typeof border)}>
            {Object.entries({N:'North',E:'East',S:'South',W:'West'}).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>}
          {replacing&&<label className="lab-mover-check"><input type="checkbox" checked={swap} onChange={e=>{setSwap(e.target.checked);setError('');}}/>
            Replace P{player}’s {g.avatars[player].name}. The current Avatar goes to their Collection.</label>}
        </>:['atlas','spellbook'].includes(parsePile(to).zone)&&<label>Deck position<select value={order} onChange={e=>{setOrder(e.target.value as typeof order);setError('');}}>
          <option value="top">Top · next draw</option><option value="bottom">Bottom</option></select></label>}
        <p className="lab-mover-hint" role="status">{error||issue||(!dest?'Choose a tile to place this piece.':'Setup move · no costs or play triggers.')}</p>
        <button type="button" className="so-target-magnet-intent abstain lab-mover-commit" disabled={!dest||!!issue} onClick={()=>{
          if(dest){const failure=onCommit(card.source,dest);if(failure)setError(failure);}
        }}>{card.source.zone==='catalog'?'Add card':'Move card'}</button>
      </div>}
    </dialog>
  </>;
}
