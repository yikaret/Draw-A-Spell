import React, { useEffect, useRef, useState } from 'react';
import type { Region } from '../App';
import type { LabSource } from './labTransfer';
import './judgeTilePanel.css';

export type RealmPieceRef = Extract<LabSource,{zone:'realm'}>;
// Scope the input interception to the three layouts' actual local lab board.
// Regular matches, multiplayer GM tools, and running rulings use normal input.
export const JudgeTileEditing=React.createContext(false);
// Clicks bubble to the board cell's regular local-Lab handler. The same
// number keys the anchor for pointer, keyboard and context-menu openings.
const tileAttribute='data-judge-tile';
export function JudgeTileHit({number,terrain}:{number:number;terrain:string}){
  return <button type="button" className="judge-tile-hit" {...{[tileAttribute]:number}}
    aria-haspopup="dialog" aria-label={`Edit tile ${number}: ${terrain}`}/>;
}
export type JudgeTilePiece = {
  source: RealmPieceRef; name: string; description: string; region: Region;
  moveIssue: string|null; tapped?: boolean; damage?: number; summonedThisTurn?: boolean;
};
export type JudgeTileInfo = { number:number; terrain:string; pieces:JudgeTilePiece[] };
export type JudgePieceEdit = { tapped?:boolean; damage?:number; summonedThisTurn?:boolean };
const refKey=(p:JudgeTilePiece)=>p.source.kind+':'+p.source.id;
const actionClass='so-target-magnet-intent so-attack-stack-target';
type Box={left:number;top:number;width:number;height:number};
/** Prefer an adjacent edge where the whole stack fits. If a tiny screen
 * cannot fit both tile and picker together, keep every menu row reachable. */
export function placeJudgeTilePicker(tile:Box, panel:Pick<Box,'width'|'height'>,view:Box){
  const gap=6,pad=8, left=view.left+pad,top=view.top+pad;
  const right=view.left+view.width-pad,bottom=view.top+view.height-pad;
  const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(v,max));
  const cx=clamp(tile.left+tile.width/2-panel.width/2,left,right-panel.width);
  const cy=clamp(tile.top+tile.height/2-panel.height/2,top,bottom-panel.height);
  const above=tile.top-gap-panel.height,below=tile.top+tile.height+gap;
  const before=tile.left-gap-panel.width,after=tile.left+tile.width+gap;
  // The play-mode stack opens downward on the top half, upward on the bottom.
  const preferBelow=tile.top+tile.height/2<=view.top+view.height/2;
  if(preferBelow&&below+panel.height<=bottom)return {left:cx,top:Math.max(below,top)};
  if(above>=top)return {left:cx,top:Math.min(above,bottom-panel.height)};
  if(below+panel.height<=bottom)return {left:cx,top:Math.max(below,top)};
  if(after+panel.width<=right)return {left:Math.max(after,left),top:cy};
  if(before>=left)return {left:Math.min(before,right-panel.width),top:cy};
  return {left:cx,top:clamp(preferBelow?below:above,top,bottom-panel.height)};
}
// Copies of the same card can share a tile and controller. Name the copies so
// a judge can select one exactly, including when their printed names match.
function optionLabel(p:JudgeTilePiece,pieces:JudgeTilePiece[]){
  const copies=pieces.filter(q=>q.name===p.name&&q.description===p.description);
  if(copies.length<2)return p.name+' · '+p.description;
  return [p.name+' #'+(copies.indexOf(p)+1),p.description,
    p.tapped!=null?(p.tapped?'tapped':'ready'):null,p.damage?p.damage+' damage':null].filter(Boolean).join(' · ');
}

/** Native modal so tapping a piece on a phone never activates the board,
 * HUD, or hand behind the editor. Only the selected piece gets controls. */
export function JudgeTilePanel({tile, onClose, onMove, onEdit, onReceive, onCatalog}:{
  tile: JudgeTileInfo; onClose:()=>void; onMove:(s:RealmPieceRef)=>void;
  onEdit:(s:RealmPieceRef,change:JudgePieceEdit)=>void; onReceive:()=>void; onCatalog:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [choice,choose]=useState('');
  useEffect(()=>{
    const el=dialog.current;
    if(!el)return;
    if(typeof el.showModal==='function'){if(!el.open)el.showModal();}
    else el.setAttribute('open','');
    // Anchor to the rendered tile rather than guessing its grid coordinates:
    // the same board can be rotated, zoomed or presented in perspective.
    const findAnchor=()=>Array.from(document.querySelectorAll<HTMLElement>(`[${tileAttribute}="${tile.number}"]`))
      .find(node=>node.getBoundingClientRect().width>0);
    let anchor:HTMLElement|undefined;
    let ro:ResizeObserver|undefined;
    const viewport=window.visualViewport;
    const position=()=>{
      if(!anchor?.isConnected||!anchor.getBoundingClientRect().width){
        // Orientation or a fullscreen transition can replace the whole board
        // while the top-layer dialog remains mounted. Follow the new tile.
        if(anchor){ro?.unobserve(anchor);anchor.removeAttribute('data-judge-selected');}
        anchor=findAnchor();
        if(!anchor){delete el.dataset.anchored;return;}
        ro?.observe(anchor);anchor.setAttribute('data-judge-selected','');
      }
      const view={left:viewport?.offsetLeft??0,top:viewport?.offsetTop??0,
        width:viewport?.width??window.innerWidth,height:viewport?.height??window.innerHeight};
      el.style.setProperty('--judge-view-width',view.width+'px');
      el.style.setProperty('--judge-view-height',view.height+'px');
      const next=placeJudgeTilePicker(anchor.getBoundingClientRect(),el.getBoundingClientRect(),view);
      el.style.setProperty('--judge-picker-left',next.left+'px');
      el.style.setProperty('--judge-picker-top',next.top+'px');
      el.dataset.anchored='';
    };
    ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(position):undefined;
    position();ro?.observe(el);
    const onScroll=(e:Event)=>{if(!(e.target instanceof Node&&el.contains(e.target)))position();};
    window.addEventListener('resize',position);window.addEventListener('scroll',onScroll,true);
    viewport?.addEventListener('resize',position);viewport?.addEventListener('scroll',position);
    return ()=>{
      ro?.disconnect();anchor?.removeAttribute('data-judge-selected');
      window.removeEventListener('resize',position);window.removeEventListener('scroll',onScroll,true);
      viewport?.removeEventListener('resize',position);viewport?.removeEventListener('scroll',position);
      if(el.open && typeof el.close==='function')el.close();
    };
  },[tile.number]);
  const piece=tile.pieces.find(p=>refKey(p)===choice)??tile.pieces[0];
  return <dialog className="judge-tile-dialog" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="judge-tile-title"
    onCancel={event=>{event.preventDefault();onClose();}} onKeyDown={event=>event.stopPropagation()}
    onClick={event=>{
      if(event.target!==event.currentTarget)return;
      const r=event.currentTarget.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();
    }}>
    <div className="judge-tile-inner so-board-action-stack so-board-tile-actions">
      <header className="judge-tile-head"><div>
        <h2 id="judge-tile-title">Tile {tile.number} · {tile.terrain}</h2><small>Rules Lab · Setup</small></div>
        <button type="button" className="so-target-magnet-intent" aria-label="Close tile menu" onClick={onClose}>Hide</button>
      </header>
      {piece ? <section className="judge-tile-piece" aria-label="At this tile">
        {tile.pieces.length>1 ? <label>At this tile · {tile.pieces.length} pieces
          <select value={refKey(piece)} onChange={e=>choose(e.target.value)}>
            {tile.pieces.map(p=><option key={refKey(p)} value={refKey(p)}>{optionLabel(p,tile.pieces)}</option>)}
          </select>
        </label> : <div><strong>{piece.name}</strong><small>{piece.description}</small></div>}
        <div className="judge-tile-actions">
          {!piece.moveIssue && <button type="button" className={actionClass} onClick={()=>onMove(piece.source)}>
            {piece.source.kind==='avatar'?'Relocate Avatar…':'Move piece…'}</button>}
          {piece.tapped!=null && <button type="button" className={actionClass} onClick={()=>onEdit(piece.source,{tapped:!piece.tapped})}>
            {piece.tapped?'Untap':'Tap'}</button>}
        </div>
        {piece.moveIssue && <small>{piece.moveIssue}</small>}
        {piece.damage!=null && <details key={refKey(piece)}><summary>Minion state</summary>
          <div className="judge-tile-counter">
            <span>Damage: {piece.damage}</span>
            <button className="so-target-magnet-intent" type="button" aria-label="Remove one damage" disabled={piece.damage<=0}
              onClick={()=>onEdit(piece.source,{damage:piece.damage!-1})}>−</button>
            <button className="so-target-magnet-intent" type="button" aria-label="Add one damage" disabled={piece.damage>=99}
              onClick={()=>onEdit(piece.source,{damage:piece.damage!+1})}>+</button>
          </div>
          <label className="judge-tile-check"><input type="checkbox" checked={!!piece.summonedThisTurn}
            onChange={e=>onEdit(piece.source,{summonedThisTurn:e.target.checked})}/> Summoned this turn</label>
        </details>}
      </section> : <p className="judge-tile-empty">No pieces here.</p>}
      <section className="judge-tile-add" aria-label="Place here">
        <strong>Place here</strong>
        <div className="judge-tile-actions">
          <button type="button" className={actionClass} onClick={onReceive}>From a zone or tile…</button>
          <button type="button" className={actionClass} onClick={onCatalog}>From catalog…</button>
        </div>
      </section>
    </div>
  </dialog>;
}
