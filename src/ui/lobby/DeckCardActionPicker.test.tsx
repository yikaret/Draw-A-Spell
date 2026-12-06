import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Card, Decks } from '../../App';
import { DeckCardActionPicker, applyDeckCardAction, deckCardStackKey, type DeckCardAction, type DeckCardPick } from './DeckCardActionPicker';
import { DECK_PICKER_MAX_ADD, deckCardChoices } from './deckCardActions';
import { placeAnchoredActionPicker } from '../presentation/anchoredActionPicker';

const site:Card={id:'site',kind:'Site',name:'Vantage Hills',elements:['Earth'],setName:'Beta'};
const alphaSite:Card={...site,id:'alpha',setName:'Alpha'};
const spell:Card={id:'b',kind:'Spell',name:'Lightning Bolt',element:'Air',cost:2,threshold:{Air:1}};
const avatar:Card={id:'av',kind:'Avatar',name:'Sorcerer',element:'Air',code:'SORCERER',power:1,life:20};
const second:Card={...avatar,id:'second',name:'Flamecaller',code:'FLAMECALLER',element:'Fire'};
const draft:Decks={atlas:[],spellbook:[],collection:[],avatar:null};
function makeCopy(card:Card):Card{return {...card,id:crypto.randomUUID()};}
const render=(pick:Omit<DeckCardPick,'anchor'>,current?:string)=>renderToStaticMarkup(<DeckCardActionPicker
  pick={{...pick,anchor:null}} avatar={current} onClose={vi.fn()} onConfirm={vi.fn()}/>);
const add=(card:Card,quantity:number,destination:DeckCardAction['destination']):DeckCardAction=>({mode:'add',card,quantity,destination});

describe('deck card picker',()=>{
  it('keeps the anchored menu clear of the card when there is room and reachable when there is not',()=>{
    const view={left:0,top:0,width:390,height:844};
    const panel={width:272,height:300};
    expect(placeAnchoredActionPicker({left:28,top:95,width:330,height:385},panel,view))
      .toEqual({left:57,top:486});
    expect(placeAnchoredActionPicker({left:28,top:470,width:330,height:385},panel,view))
      .toEqual({left:57,top:164});
    expect(placeAnchoredActionPicker({left:22,top:170,width:190,height:265},panel,{...view,height:360}))
      .toEqual({left:8,top:8});
  });
  it('renders a combat-style dialog with only the requested card type’s available destinations',()=>{
    const html=render({card:site,alphaCard:alphaSite});
    expect(html).toContain('<dialog');
    expect(html).toContain('so-board-action-stack so-board-tile-actions');
    expect(html).toContain('Send to');
    expect(html).toContain('Quantity');
    expect(html).toContain('Add to Atlas');
    expect(html).toContain('Add to Collection');
    expect(html).toContain('Add Alpha to Collection');
    expect(html).not.toContain('Spellbook');
    expect(html).not.toContain('Replace Avatar');
  });
  it('enforces one Avatar and explains replacement before the user confirms',()=>{
    const html=render({card:second},'Sorcerer');
    expect(html).toContain('Sorcerer will be replaced in the Avatar slot.');
    expect(html).toMatch(/max="1"[^>]*readonly/i);
    expect(deckCardChoices({card:second}).map(c=>c.limit)).toEqual([1,DECK_PICKER_MAX_ADD]);
  });
  it('allows a blocked card to explain the reason, but not to allocate or mutate copies',()=>{
    const html=render({card:spell,blocked:'Not included in this format.'});
    expect(html).toContain('Not included in this format.');
    expect(html).not.toContain('Send to');
    expect(html).not.toContain('Quantity');
    expect(deckCardChoices({card:spell,source:'spellbook',sourceCopies:2,blocked:'Removed from format.'}).map(c=>c.mode)).toEqual(['remove']);
  });
  it('offers move, add and remove for a tray printing without selecting a destructive default',()=>{
    const html=render({card:spell,source:'spellbook',sourceCopies:3});
    expect(html).toContain('3 in Spellbook');
    expect(html).toContain('Move to Collection');
    expect(html).toContain('Add copies to Spellbook');
    expect(html).toContain('Remove from Spellbook');
    expect(html).not.toContain('aria-pressed="true"');
  });
});

describe('atomic deck edits',()=>{
  it('adds the requested fresh copies to only a compatible destination, keeping the original draft',()=>{
    const start={...draft, dragonlordSetAsideName:'Shenlong'};
    const result=applyDeckCardAction(start,add(site,3,'atlas'),makeCopy);
    expect(result).toMatchObject({ok:true,deck:{atlas:[{name:site.name},{name:site.name},{name:site.name}],spellbook:[],dragonlordSetAsideName:'Shenlong'}});
    if(!result.ok)throw Error(result.reason);
    expect(new Set([site.id,...result.deck.atlas.map(c=>c.id)]).size).toBe(4);
    expect(start.atlas).toHaveLength(0);
    expect(applyDeckCardAction(draft,add(site,1,'spellbook'),makeCopy).ok).toBe(false);
    expect(applyDeckCardAction(draft,add(avatar,2,'avatar'),makeCopy).ok).toBe(false);
  });
  it('moves exact physical copies between compatible sections without touching other printings',()=>{
    const copy={...site,id:'site2'},start={...draft,atlas:[alphaSite,site,copy]};
    expect(deckCardStackKey(site)).toBe(deckCardStackKey(copy));
    expect(deckCardStackKey(site)).not.toBe(deckCardStackKey(alphaSite));
    const move:DeckCardAction={mode:'move',source:'atlas',destination:'collection',card:site,quantity:2};
    const result=applyDeckCardAction(start,move,makeCopy);
    expect(result).toMatchObject({ok:true,deck:{atlas:[alphaSite],collection:[site,copy]}});
    expect(start.atlas).toEqual([alphaSite,site,copy]);
    expect(applyDeckCardAction(start,{...move,quantity:3},makeCopy).ok).toBe(false);
    expect(applyDeckCardAction(start,{...move,card:{...site,id:'stale'}},makeCopy).ok).toBe(false);
  });
  it('removes the selected printing in the chosen quantity and does not block cleanup of illegal cards',()=>{
    const start={...draft,atlas:[site,alphaSite]};
    const result=applyDeckCardAction(start,{mode:'remove',source:'atlas',destination:null,card:site,quantity:1},makeCopy,()=> 'Restricted');
    expect(result).toMatchObject({ok:true,deck:{atlas:[alphaSite],collection:[]}});
    expect(applyDeckCardAction(draft,add(site,1,'atlas'),makeCopy,()=> 'Restricted')).toEqual({ok:false,reason:'Restricted'});
  });
  it('replaces an Avatar only on explicit confirmation and can relocate it to Collection',()=>{
    const draftWithAvatar={...draft,avatar};
    const result=applyDeckCardAction(draftWithAvatar,add(second,1,'avatar'),makeCopy);
    expect(result).toMatchObject({ok:true,deck:{avatar:{name:'Flamecaller'}}});
    const result2=applyDeckCardAction(draftWithAvatar,{mode:'move',source:'avatar',destination:'collection',quantity:1,card:avatar},makeCopy);
    expect(result2).toMatchObject({ok:true,deck:{avatar:null,collection:[avatar]}});
  });
  it('does not misread an alternate printing as one to add to a playing pile',()=>{
    const [{card:alpha,collectionOnly}]=deckCardChoices({card:site,alphaCard:alphaSite}).filter(c=>c.id==='alpha-collection');
    expect(alpha).toBe(alphaSite);expect(collectionOnly).toBe(true);
    expect(applyDeckCardAction(draft,{...add(alpha,2,'atlas'),collectionOnly},makeCopy).ok).toBe(false);
    const choices=deckCardChoices({card:alpha,source:'collection',collectionOnly});
    expect(choices.map(c=>c.label)).toEqual(['Add copies to Collection','Remove from Collection']);
  });
  it('validates a finite, whole quantity before allocating and leaves format warnings to the deck review',()=>{
    const factory=vi.fn(makeCopy);
    for(const quantity of [Infinity,NaN,0,-1,1.5,DECK_PICKER_MAX_ADD+1])
      expect(applyDeckCardAction(draft,add(site,quantity,'atlas'),factory).ok).toBe(false);
    expect(factory).not.toHaveBeenCalled();
    expect(applyDeckCardAction(draft,add(site,30,'atlas'),factory).ok).toBe(true);
  });
});
