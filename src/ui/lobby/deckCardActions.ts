import type { Card, Decks } from '../../App';
import type { DeckBuildZone } from './DeckBuildTrays';
import { DECK_WORKSHOP_ZONES, deckBuildZoneAccepts, defaultDeckBuildZone } from './deckWorkshopPlacement';

export type DeckCardAction = {
  mode: 'add' | 'move' | 'remove';
  card: Card;
  quantity: number;
  destination: DeckBuildZone | null;
  source?: DeckBuildZone;
  collectionOnly?: boolean;
};

type Choice = Omit<DeckCardAction, 'quantity'> & { id: string; label: string; limit: number };
export type DeckCardPick = {
  card: Card;
  anchor: HTMLElement | null;
  source?: DeckBuildZone;
  sourceCopies?: number;
  alphaCard?: Card;
  blocked?: string;
  collectionOnly?: boolean;
};

// A chooser operation has a finite allocation budget. This is not a deck
// legality cap; whole decks can still be imported or built in multiple edits.
export const DECK_PICKER_MAX_ADD = 250;

/** Quantities act on the exact visible printing, not every same-name card. */
export function deckCardStackKey(card: Card) {
  return JSON.stringify([card.name, card.kind, 'element' in card ? card.element : null, card.setCode, card.setName, card.imageSlug || card.image]);
}

/** Only offer destinations compatible with the card type. When working from
 * an existing tray, do not quietly choose deletion or replacement for them. */
export function deckCardChoices(pick: Omit<DeckCardPick, 'anchor'>): Choice[] {
  const {card, source, alphaCard, blocked, collectionOnly}=pick;
  if(blocked&&!source)return [];
  const zone=defaultDeckBuildZone(card.kind);
  const count=Math.max(0,Math.trunc(pick.sourceCopies??1));
  const addLimit=(dest:DeckBuildZone)=>dest==='avatar'?1:DECK_PICKER_MAX_ADD;
  const choice=(id:string,label:string,mode:Choice['mode'],destination:DeckBuildZone|null,limit:number,c:Card=card,collectionOnly?:boolean):Choice=>
    ({id,label,mode,destination,limit,card:c,source,collectionOnly});
  if(source){
    const out:Choice[]=[];
    if(!blocked){
      for(const dest of [zone,'collection'] as const){
        if(dest!==source&&(!collectionOnly||dest==='collection'))out.push(choice('move-'+dest,'Move to '+DECK_WORKSHOP_ZONES[dest],'move',dest,dest==='avatar'?Math.min(1,count):count,card,collectionOnly));
      }
      if(source!=='avatar'&&deckBuildZoneAccepts(card.kind,source)&&(!collectionOnly||source==='collection'))
        out.push(choice('add-'+source,'Add copies to '+DECK_WORKSHOP_ZONES[source],'add',source,addLimit(source),card,collectionOnly));
    }
    out.push(choice('remove','Remove from '+DECK_WORKSHOP_ZONES[source],'remove',null,count));
    return out;
  }
  const out=[
    choice('main',zone==='avatar'?'Avatar':'Add to '+DECK_WORKSHOP_ZONES[zone],'add',zone,addLimit(zone)),
    choice('collection','Add to Collection','add','collection',DECK_PICKER_MAX_ADD),
  ];
  if(alphaCard&&deckCardStackKey(alphaCard)!==deckCardStackKey(card))
    out.push(choice('alpha-collection','Add Alpha to Collection','add','collection',DECK_PICKER_MAX_ADD,alphaCard,true));
  return out;
}

type ActionResult<D> = { ok: true; deck: D; message:string } | { ok:false; reason:string };
const bad=(reason:string):{ok:false;reason:string}=>({ok:false,reason});

/**
 * One atomic draft edit. A catalog addition generates new copies; an actual
 * transfer keeps the physical card IDs and operates on that printing only.
 * Constructed-format warnings are handled when saving/using the deck, so
 * temporary drafts and custom games can still exceed format advisories.
 */
export function applyDeckCardAction<D extends Decks>(
  deck:D, action:DeckCardAction, makeCopy:(card:Card)=>Card, blockedReason?:(card:Card)=>string|null|undefined,
):ActionResult<D>{
  const {mode,card,quantity,source,destination}=action;
  if(!Number.isSafeInteger(quantity)||quantity<1)
    return bad('Choose a whole number of copies.');
  if(mode==='add'&&quantity>DECK_PICKER_MAX_ADD)
    return bad(`Add up to ${DECK_PICKER_MAX_ADD} copies in one edit.`);
  if(mode!=='add'&&!source)return bad('Choose a card from a deck section.');
  if(mode==='remove'&&destination)return bad('Remove a card without choosing another destination.');
  if(mode!=='remove'){
    const reason=blockedReason?.(card);
    if(reason)return bad(reason);
    if(!destination||!deckBuildZoneAccepts(card.kind,destination)||
      (action.collectionOnly&&destination!=='collection'))return bad('That card does not belong in this section.');
    if(destination==='avatar'&&quantity!==1)return bad('The Avatar slot takes exactly one card.');
    if(source===destination&&mode==='move')return bad('The cards are already in that section.');
  }
  const next={...deck};
  if(mode==='add'&&source){
    const cards=source==='avatar'?(deck.avatar?[deck.avatar]:[]):deck[source]??[];
    if(!cards.some(c=>c.id===card.id))return bad('That card is no longer in the selected section.');
  }
  let copies:Card[];
  if(mode==='add'){
    copies=Array.from({length:quantity},()=>makeCopy(card));
  } else if(source==='avatar'){
    if(quantity!==1||deck.avatar?.id!==card.id)return bad('That Avatar is no longer in the selected slot.');
    copies=[deck.avatar];next.avatar=null;
  } else {
    const zone=source as Exclude<DeckBuildZone,'avatar'>;
    const cards=deck[zone]??[],group=deckCardStackKey(card);
    const matching=cards.filter(c=>deckCardStackKey(c)===group);
    if(!matching.some(c=>c.id===card.id)||matching.length<quantity)return bad('Not enough copies remain in that section.');
    copies=[matching.find(c=>c.id===card.id)!,...matching.filter(c=>c.id!==card.id)].slice(0,quantity);
    const remove=new Set(copies.map(c=>c.id));
    next[zone]=cards.filter(c=>!remove.has(c.id));
  }
  if(destination==='avatar'){
    if(copies[0].kind!=='Avatar')return bad('Only an Avatar can fill this slot.');
    next.avatar=copies[0];
  } else if(destination){
    next[destination]=[...(next[destination]??[]),...copies];
  }
  const qty=`${quantity} × ${card.name}`;
  const message=destination==='avatar'?`Avatar set to ${card.name}.`:
    mode==='remove'?`Removed ${qty} from ${DECK_WORKSHOP_ZONES[source!]}.`:
    `${mode==='add'?'Added':'Moved'} ${qty} to ${DECK_WORKSHOP_ZONES[destination!]}.`;
  return {ok:true,deck:next,message};
}
