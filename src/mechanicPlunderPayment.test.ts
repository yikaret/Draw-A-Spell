import {expect,it} from 'vitest';
import {availableMana,beginExternalSpell,playUnitFromHand,resolvePendingPlayOnCell,spendMana,startGameForTest,triggerCaptainBaldassare,withModalQueueForTest,type Card,type Token} from './App';

const soldier=(name='Foot Soldier'):Extract<Card,{kind:'Unit'}>=>({id:'loot',name,kind:'Unit',cost:2,power:2,element:'Fire',threshold:{},spellcaster:undefined});
const relic=(name='Blade of Thorns'):Extract<Card,{kind:'ArtifactCard'}>=>({id:'loot',name,kind:'ArtifactCard',cost:2});
const aura:Extract<Card,{kind:'AuraCard'}>={id:'loot',kind:'AuraCard',name:'Wall of Air',element:'Air',cost:2,threshold:{}};
function game(card:Card){
  const av:Extract<Card,{kind:'Avatar'}>={id:'a',kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Fire',life:20,power:1};
  const g=startGameForTest({avatars:{1:{card:av},2:{card:{...av,id:'b'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};g.viewRegion='surface';
  g.board.forEach((row,y)=>row.forEach((cell,x)=>{cell.site={id:`s${x}:${y}`,name:'Valley',type:'Site',controller:1,elements:['Fire'],isWater:false};}));
  g.board[0][0].site!.name='Bureau of Occult Control';
  const cap:Token={id:'captain',kind:'Token',name:'Captain Baldassare',player:1,x:1,y:1,power:3,element:'Fire',tapped:false,carrying:[],region:'surface'};
  g.board[1][1].units.push(cap);g.decks[2].spellbook=[card];triggerCaptainBaldassare(g,cap,2);return {g,cap};
}
it.each([soldier(),aura,relic()])('opening, cancelling and retrying plundered $kind never pays before declaration',async card=>{
  const {g}=game(card);const before=availableMana(g,1);
  const begin=()=>beginExternalSpell(g,1,card.id,'plunder');
  const place=()=>card.kind==='Unit'?playUnitFromHand(g,1,1,1,'surface'):resolvePendingPlayOnCell(g,1,1);
  expect(await begin()).toBe(true);expect(availableMana(g,1)).toBe(before);
  if(card.kind==='Unit'){
    // An illegal enemy site is a failed placement, not a cast.
    g.board[1][1].site!.controller=2;await place();g.board[1][1].site!.controller=1;
  }else await withModalQueueForTest(r=>{if(r.kind==='single')r.resolve(null);if(r.kind==='confirm')r.resolve(false);},place);
  expect(availableMana(g,1)).toBe(before);expect(g.cemetery[2]).toContainEqual(card);
  await withModalQueueForTest(r=>{if(r.kind==='single')r.resolve(r.options[0].value);if(r.kind==='confirm')r.resolve(true);},async()=>{
    expect(await begin()).toBe(true);await place();
  });
  expect(availableMana(g,1)).toBe(before-4);expect(g.cemetery[2]).toHaveLength(0);
  expect(g.log.filter(l=>l.includes('Bureau of Occult Control taxes access'))).toHaveLength(1);
  expect(await begin()).toBe(false);
});
it.each([soldier(),aura,relic()])('insufficient combined funds leave plundered $kind in its cemetery without consuming the grant or partial mana',async card=>{
  const {g}=game(card);spendMana(g,1,availableMana(g,1)-3);
  await withModalQueueForTest(r=>{if(r.kind==='single')r.resolve(r.options[0].value);if(r.kind==='confirm')r.resolve(true);},async()=>{
    await beginExternalSpell(g,1,card.id,'plunder');
    if(card.kind==='Unit')await playUnitFromHand(g,1,1,1,'surface');else await resolvePendingPlayOnCell(g,1,1);
  });
  expect(availableMana(g,1)).toBe(3);expect(g.cemetery[2]).toContainEqual(card);expect(g.artifacts).toHaveLength(0);
  expect(g.auras).toHaveLength(0);expect(g.board[1][1].units.some(u=>u.name===card.name)).toBe(false);
});
it('removing the source during the carrier picker aborts the artifact before payment or entry',async()=>{
  const card=relic(),{g}=game(card);const before=availableMana(g,1);
  await withModalQueueForTest(r=>{if(r.kind==='confirm')r.resolve(true);if(r.kind==='single'){g.cemetery[2]=[];r.resolve(r.options[0].value);}},async()=>{
    await beginExternalSpell(g,1,card.id,'plunder');await resolvePendingPlayOnCell(g,1,1);
  });
  expect(availableMana(g,1)).toBe(before);expect(g.artifacts).toHaveLength(0);
});
it.each([true,false])('Just a Rock uses its separate held-artifact commit; removing the Bureau before declaration waives the fee: %s',async suppress=>{
  const card=relic('Just a Rock'),{g,cap}=game(card);
  const original={id:'carried',name:'Blade of Thorns',kind:'Artifact' as const,player:1 as const,owner:1 as const,x:cap.x,y:cap.y,region:cap.region,carriedBy:cap.id};
  cap.carrying=[original.id];g.artifacts.push(original);const before=availableMana(g,1);
  await withModalQueueForTest(r=>{if(r.kind==='confirm'){
    if(r.title==='Confirm Just a Rock' && suppress)g.board[0][0].site!.name='Valley';
    r.resolve(true);
  }if(r.kind==='single')r.resolve(r.options[0].value);},async()=>{
    expect(await beginExternalSpell(g,1,card.id,'plunder')).toBe(true);await resolvePendingPlayOnCell(g,cap.x,cap.y);
  });
  expect(availableMana(g,1)).toBe(before-(suppress?2:4));
  expect(g.cemetery[2]).toEqual([]);expect(g.artifacts.map(a=>a.name)).toEqual(['Just a Rock']);
});
it('a plundered Heir and its optional dead Knight share one access fee; a spent grant cannot recast the Heir',async()=>{
  const heir=soldier('Vengeful Heir'),{g}=game(heir),knight={...soldier('Sir Tristan'),id:'knight',subTypes:['Knight']};
  g.cemetery[2].push(knight);const before=availableMana(g,1);
  await withModalQueueForTest(r=>{if(r.kind==='confirm')r.resolve(true);if(r.kind==='single')r.resolve(r.options.find(o=>o.label.includes('Sir Tristan'))?.value??r.options[0].value);},async()=>{
    await beginExternalSpell(g,1,heir.id,'plunder');await playUnitFromHand(g,1,1,1,'surface');
  });
  expect(availableMana(g,1)).toBe(before-4);expect(g.cemetery[2]).toEqual([]);expect(g.banished[2]).toContainEqual(knight);
  expect(g.board[1][1].units.some(u=>u.name==='Sir Tristan')).toBe(true);
  expect(await beginExternalSpell(g,1,heir.id,'plunder')).toBe(false);
});
