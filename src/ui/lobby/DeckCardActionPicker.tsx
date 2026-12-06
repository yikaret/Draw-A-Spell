import React, { useEffect, useId, useRef, useState } from 'react';
import { placeAnchoredActionPicker } from '../presentation/anchoredActionPicker';
import { deckCardChoices, type DeckCardAction, type DeckCardPick } from './deckCardActions';
import { DECK_WORKSHOP_ZONES } from './deckWorkshopPlacement';
import './deckCardActionPicker.css';

export { applyDeckCardAction, deckCardStackKey } from './deckCardActions';
export type { DeckCardAction, DeckCardPick } from './deckCardActions';

const actionButton='so-target-magnet-intent';
const actionRow=actionButton+' so-attack-stack-target';
type Props={
  pick:DeckCardPick;
  avatar?:string|null;
  onClose:()=>void;
  /** Return the reason if the deck changed before the confirmed edit. */
  onConfirm:(action:DeckCardAction)=>string|null|void;
};

/** Reuse combat's compact stack and keep its anchor within the viewport.
 * A native dialog prevents the releasing tap from reaching trays beneath it. */
export function DeckCardActionPicker(props:Props) {
  const {pick}=props;
  return <CardActionStack key={pick.card.id+'|'+(pick.source??'catalog')} {...props}/>;
}

function CardActionStack({pick,avatar,onConfirm,onClose}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const base=useId(),titleId=base+'-title',countId=base+'-copies';
  const choices=deckCardChoices(pick);
  const [choiceId,setChoice]=useState(pick.source?'':'main');
  const [quantity,setQuantity]=useState('1');
  const [error,setError]=useState('');
  const selected=choices.find(c=>c.id===choiceId);
  const max=selected?.limit??Math.max(0,...choices.map(c=>c.limit));
  const count=Number(quantity);
  const countValid=Number.isSafeInteger(count)&&count>=1&&count<=max;
  const maxLabel=max===1?'One copy':!countValid?`Enter a whole number from 1 to ${max}.`:
    selected&&selected.mode!=='add'?`${max} available`:null;
  const actionLabel=selected?.mode==='remove'?'Remove':selected?.mode==='move'?'Move':
    selected?.destination==='avatar'?(avatar?'Replace Avatar':'Set Avatar'):'Add';
  const sourceText=pick.source?`${pick.sourceCopies??1} in ${DECK_WORKSHOP_ZONES[pick.source]}`:'From the card library';
  const enabled=!!selected&&countValid;

  useEffect(()=>{
    const el=dialog.current;
    if(!el)return;
    if(typeof el.showModal==='function'){if(!el.open)el.showModal();}
    else el.setAttribute('open','');
    const viewport=window.visualViewport;
    const anchor=pick.anchor;
    const position=()=>{
      if(!anchor?.isConnected){delete el.dataset.anchored;return;}
      const view={left:viewport?.offsetLeft??0,top:viewport?.offsetTop??0,
        width:viewport?.width??window.innerWidth,height:viewport?.height??window.innerHeight};
      el.style.setProperty('--deck-picker-view-width',view.width+'px');
      el.style.setProperty('--deck-picker-view-height',view.height+'px');
      const next=placeAnchoredActionPicker(anchor.getBoundingClientRect(),el.getBoundingClientRect(),view);
      el.style.setProperty('--deck-picker-left',next.left+'px');
      el.style.setProperty('--deck-picker-top',next.top+'px');
      el.dataset.anchored='';
    };
    position();
    const resize=typeof ResizeObserver!=='undefined'?new ResizeObserver(position):null;
    resize?.observe(el);
    if(anchor)resize?.observe(anchor);
    const onScroll=(event:Event)=>{if(!(event.target instanceof Node&&el.contains(event.target)))position();};
    window.addEventListener('resize',position);
    window.addEventListener('scroll',onScroll,true);
    viewport?.addEventListener('resize',position);
    viewport?.addEventListener('scroll',position);
    return ()=>{
      resize?.disconnect();
      window.removeEventListener('resize',position);
      window.removeEventListener('scroll',onScroll,true);
      viewport?.removeEventListener('resize',position);
      viewport?.removeEventListener('scroll',position);
      if(el.open){if(typeof el.close==='function')el.close();else el.removeAttribute('open');}
    };
  },[pick.anchor]);

  const activate=(id:string,limit:number)=>{
    setError('');
    setChoice(id);
    setQuantity(v=>String(Math.max(1,Math.min(limit,Math.floor(Number(v)||1)))));
  };
  const adjust=(delta:number)=>setQuantity(v=>String(Math.max(1,Math.min(max,(Math.floor(Number(v))||0)+delta))));
  const dismiss=()=>{
    const opener=pick.anchor;
    const workbench=opener?.closest('.deck-workshop__workbench');
    onClose();
    // A native dialog may be removed before it restores focus. If this
    // action removes the row, the source tray button is the next useful stop.
    window.requestAnimationFrame(()=>{
      const target=opener?.isConnected?opener:pick.source?
        workbench?.querySelector<HTMLElement>(`[data-deck-drop-zone="${pick.source}"]`):null;
      target?.focus({preventScroll:true});
    });
  };
  const confirm=()=>{
    if(!enabled)return;
    const {id:_,label:__,limit:___,...action}=selected;
    const issue=onConfirm({...action,quantity:count});
    if(issue)setError(issue);
    else dismiss();
  };
  return <dialog ref={dialog} className="deck-card-picker" aria-labelledby={titleId}
    onKeyDown={event=>event.stopPropagation()}
    onCancel={event=>{event.preventDefault();dismiss();}}
    onClick={event=>{
      if(event.target!==event.currentTarget)return;
      const bounds=event.currentTarget.getBoundingClientRect();
      if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)dismiss();
    }}>
    <div className="deck-card-picker__stack so-board-action-stack so-board-tile-actions">
      <header><div><h2 id={titleId}>{pick.card.name}</h2><small>{sourceText}</small></div>
        <button type="button" className={actionButton} aria-label="Close card actions" onClick={dismiss}>Close</button></header>
      {pick.blocked&&<p className="deck-card-picker__note">{pick.blocked}</p>}
      {!!choices.length&&<form onSubmit={event=>{event.preventDefault();confirm();}}>
        <fieldset><legend>{pick.source?'Deck actions':'Send to'}</legend>
          {choices.map(c=><button key={c.id} type="button" className={actionRow+(c.mode==='remove'?' attack':'')}
            aria-pressed={c.id===choiceId} disabled={c.limit===0} onClick={()=>activate(c.id,c.limit)}>{c.label}</button>)}
        </fieldset>
        <fieldset>
          <legend><label htmlFor={countId}>Quantity</label></legend>
          <div className="deck-card-picker__stepper">
            <button type="button" className={actionButton} aria-label="Fewer copies" disabled={count<=1||!max}
              onClick={()=>{setError('');adjust(-1);}}>−</button>
            <input id={countId} type="number" inputMode="numeric" min={1} max={max} step={1} value={quantity}
              readOnly={max<=1} aria-invalid={!countValid} aria-describedby={maxLabel?base+'-limit':undefined}
              onChange={e=>{setError('');setQuantity(e.target.value);}}/>
            <button type="button" className={actionButton} aria-label="More copies" disabled={count>=max||max<=1}
              onClick={()=>{setError('');adjust(1);}}>+</button>
          </div>
          {maxLabel&&<small className="deck-card-picker__note" id={base+'-limit'}>{maxLabel}</small>}
        </fieldset>
        {selected?.destination==='avatar'&&avatar&&<p className="deck-card-picker__note">{avatar} will be replaced in the Avatar slot.</p>}
        {error&&<p className="deck-card-picker__note" role="alert">{error}</p>}
        <button className={actionButton+(selected?.mode==='remove'?' attack':' abstain')}
          type="submit" disabled={!enabled}>{actionLabel}</button>
      </form>}
    </div>
  </dialog>;
}
