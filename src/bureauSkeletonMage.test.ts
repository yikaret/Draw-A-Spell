import {it,expect} from 'vitest';
import {availableMana,spendMana,startGameForTest,handleUnitSummoned,settleTriggeredWork,withModalQueueForTest,prepareDeathspeaker,playUnitFromHand,syncMismanagedMortuaryCemetery,type Game,type Token,type Card} from './App';
type Mage=Extract<Card,{kind:'Unit'}>;type Magic=Extract<Card,{kind:'Spell'}>;
type Modal=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
function world(){
 const a:Extract<Card,{kind:'Avatar'}>={id:'a',name:'Sorcerer',kind:'Avatar',code:'SORCERER',element:'Earth',power:1,life:20};
 const g=startGameForTest({avatars:{1:{card:a},2:{card:{...a,id:'b'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 Object.assign(g,{phase:'Main',turn:1,turnNumber:5,firstTurnSiteLock:{1:false,2:false},viewRegion:'surface'});
 g.board.forEach((r,y)=>r.forEach((c,x)=>{c.site={id:x+':'+y,name:'Valley',type:'Site',controller:1,elements:['Earth','Air','Fire'],isWater:false};}));return g;
}
const card:Mage={kind:'Unit',id:'physical-mage',name:'Skeleton Mage',spellcaster:true,cost:2,power:1,element:'Earth',threshold:{},text:'Spellcaster\nGenesis → May cast an Ordinary magic from a cemetery, banishing it afterward.'};
const magic=(name='Murder of Crows'):Magic=>({kind:'Spell',name,id:'m',cost:3,rarity:'Ordinary',threshold:{},element:name==='Minor Explosion'?'Fire':'Air'});
function piece(g:Game,name:string,p:1|2=1,x=1,y=1,props:Partial<Token>={}){
 const u:Token={kind:'Token',id:'token-'+name,name,element:'Earth',power:9,def:9,damage:0,player:p,x,y,region:'surface',carrying:[],tapped:false,...props};g.board[y][x].units.push(u);return u;
}
function setup(c:Magic){
 const g=world(),mage=piece(g,'Skeleton Mage',1,1,1,{power:1,def:1,spellcaster:true});(mage as any)._srcCard=card;g.cemetery[2]=[c];
 return {g,mage,gen:()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,mage,card))};
}
const b='Bureau of Occult Control',bureau=(g:Game,i=0)=>{g.board[0][i].site!.name=b;};
const taxes=(g:Game)=>g.log.filter(l=>l.includes('taxes access'));
const choose=(q:Modal)=>{if(q.kind==='single')q.resolve(q.options[0].value);else if(q.kind==='confirm')q.resolve(true);else throw Error(q.title);};
it.each(['accept','decline','remove','unfunded'] as const)('an untargeted Genesis browses for free; a Bureau appearing/disappearing before the new cast declaration (%s)',async mode=>{
 const c=magic(),{g,gen}=setup(c),target=piece(g,'Victim',2);bureau(g);
 if(mode==='unfunded')spendMana(g,1,availableMana(g,1)-5);const before=availableMana(g,1);
 let repriced=0;await withModalQueueForTest(q=>{
   if(q.title==='Skeleton Mage'&&q.kind==='single'){
     expect(availableMana(g,1)).toBe(before);expect(g.handSpells[1]).toHaveLength(0);expect(g.cemetery[2]).toContain(c);
     if(mode==='remove')g.board[0][0].site!.name='Valley';else bureau(g,1);q.resolve(0);return;
   }
   if(q.title.includes('access changed')&&q.kind==='confirm'){expect(q.confirmLabel).toBe('Pay (4)');repriced++;q.resolve(mode==='accept');return;}choose(q);
 },gen);
 const did=mode==='accept'||mode==='remove';expect(repriced).toBe(mode==='accept'||mode==='decline'?1:0);
 expect(target.damage).toBe(did?1:0);expect(availableMana(g,1)).toBe(before-(did?c.cost+(mode==='accept'?4:0):0));expect(taxes(g)).toHaveLength(mode==='accept'?1:0);
 expect(g.handSpells[1]).toHaveLength(0);expect(g.cemetery[2].includes(c)).toBe(!did);expect(g.banished[2].filter(x=>x.id===c.id)).toEqual(did?[c]:[]);
});
it.each(['finish','cancel tile','cancel cast','rival takes card','Tump intervenes'] as const)('actual targeted magic from the enemy cemetery: %s',async mode=>{
 const c=magic('Minor Explosion'),{g,gen}=setup(c),v=piece(g,'Victim',2,0,0);bureau(g);
 if(mode==='Tump intervenes')g.board[0][1].site!.controller=2;const before=availableMana(g,1);let asked=false;await withModalQueueForTest(q=>{
   if(q.title==='Skeleton Mage — Minor Explosion'&&q.kind==='single'){
     asked=true;expect(g.handSpells[1]).toEqual([]);expect(availableMana(g,1)).toBe(before);expect(g.cemetery[2]).toContain(c);
     if(mode==='rival takes card'){g.cemetery[2]=[];g.handSpells[2].push(c);}
     if(mode==='Tump intervenes')Object.assign(g.board[0][1].site!,{name:'Wormelow Tump',controller:2});
     q.resolve(mode==='cancel tile'?null:'0,0');return;
   }
   if(q.title==='Confirm Spell Cast'&&q.kind==='confirm'){q.resolve(mode!=='cancel cast');return;}choose(q);
 },gen);
 const did=mode==='finish';expect(asked).toBe(true);expect(v.damage,g.log.join(';')).toBe(did?3:0);
 expect(availableMana(g,1)).toBe(before-(did?5:0));expect(taxes(g)).toHaveLength(did?1:0);expect(g.banished[2]).toEqual(did?[c]:[]);
 expect(g.cemetery[2]).toEqual(did||mode==='rival takes card'?[]:[c]);expect(g.handSpells[1]).toEqual([]);expect((g as any)._pendingPlay).toBeUndefined();
});
it.each([false,true])('Rescue pays one aggregate to leave the opponent cemetery and recover from yours; a Bureau added after commitment does not reprice it (initial=%s)',async initial=>{
 const c=magic('Rescue'),{g,gen}=setup(c),a={...card,id:'dead-a',name:'Peasant'},b={...card,id:'dead-b',name:'Foot Soldier'};g.cemetery[1]=[a,b];
 if(initial)bureau(g);const before=availableMana(g,1);let picker=0;
 await withModalQueueForTest(q=>{
   if(q.title==='Rescue'&&q.kind==='single'){
     picker++;expect(g.cemetery[2]).toEqual([]);expect(g.handSpells[1]).toEqual([]);
     expect(availableMana(g,1)).toBe(before-c.cost-(initial?2:0));bureau(g,1);q.resolve(q.options.find(o=>o.label==='Foot Soldier')!.value);return;
   }
   expect(q.title).not.toBe('Bureau of Occult Control');choose(q);
 },gen);
 expect(picker).toBe(1);expect(taxes(g)).toHaveLength(initial?1:0);expect(g.handSpells[1]).toEqual([b]);
 expect(g.cemetery[1]).toEqual([a]);expect(g.banished[2]).toEqual([c]);expect(availableMana(g,1)).toBe(before-c.cost-(initial?2:0));
});
it('a suspended Genesis follows the physical cemetery after Mortuary trades control of the piles; it banishes to the real owner',async()=>{
 const c=magic(),{g,gen}=setup(c);(c as any)._ownerPid=1; // A physically foreign card; do not infer its pile from its card owner.
 const enemy=piece(g,'Witness',2);bureau(g);const before=availableMana(g,1);
 await withModalQueueForTest(q=>{
   if(q.kind==='single'&&q.title==='Skeleton Mage'){g.board[0][1].site!.name='Mismanaged Mortuary';syncMismanagedMortuaryCemetery(g);expect(g.cemetery[1]).toContain(c);q.resolve(0);return;}choose(q);
 },gen);
 expect(availableMana(g,1)).toBe(before-c.cost-2);expect(enemy.damage).toBe(1);expect(g.banished[1]).toEqual([c]);expect(g.banished[2]).toEqual([]);expect(g.cemetery[1]).toEqual([]);
});
it.each(['free','tax','normal mana','missing threshold'])('a new cast under Genesis still obeys real mana, threshold and Bureau separately (%s)',async mode=>{
 const c=magic();c.threshold=mode==='missing threshold'?{Water:2}:{Air:1};const {g,mage,gen}=setup(c);
 if(mode!=='missing threshold'){g.turn=2;g.phase='Start';expect(availableMana(g,1)).toBe(0);}
 if(mode==='free'||mode==='tax')(g as any)._mixCharges={1:{[mage.id]:{Air:1}},2:{}};
 if(mode==='tax')bureau(g);
 const enemy=piece(g,'Witness',2),before=availableMana(g,1);
 await withModalQueueForTest(choose,gen);
 expect(g.turn).toBe(mode==='missing threshold'?1:2);expect(enemy.damage).toBe(mode==='free'?1:0);expect(g.banished[2]).toEqual(mode==='free'?[c]:[]);
 expect(availableMana(g,1)).toBe(before);expect(taxes(g)).toHaveLength(0);
});
it('the actual interrupt kills the casting Skeleton Mage after commitment; the creature and the magic reach their proper zones once (no refund, no copy)',async()=>{
 const c=magic(),{g,gen}=setup(c);bureau(g);piece(g,'Sturmgeist',2,2,1,{airborne:true,power:3});const target=piece(g,'Witness',2,0,0);
 const before=availableMana(g,1);await withModalQueueForTest(choose,gen);expect(target.damage).toBe(0);
 expect(g.log.some(l=>l.includes('caster left the realm'))).toBe(true);expect(g.cemetery[1].some(x=>x.name==='Skeleton Mage')).toBe(true);
 expect(g.banished[2]).toEqual([c]);expect(availableMana(g,1)).toBe(before-5);expect(taxes(g)).toHaveLength(1);
});
it.each([true,false])('Deathspeaker grants the Mage time to resolve its nested Genesis, optional inner Magic accepted=%s; outer and inner accesses are independent',async accept=>{
 const g=world(),c=magic();g.avatars[1].name='Deathspeaker';g.avatars[1].deathsDoor=true;g.cemetery[2]=[card,c];bureau(g);const before=availableMana(g,1),v=piece(g,'Witness',2);
 await withModalQueueForTest(q=>{
   if(q.title==='Deathspeaker'&&q.kind==='single'){q.resolve(card.id);return;}
   if(q.title==='Skeleton Mage'&&q.kind==='single'){
     expect(taxes(g)).toHaveLength(1);expect(g.banished[2]).toContainEqual(card);
     expect(g.board[1][1].units.some(u=>u.name==='Skeleton Mage')).toBe(true);q.resolve(accept?0:null);return;
   }choose(q);
 },async()=>{expect(await prepareDeathspeaker(g,1)).toBe(true);await playUnitFromHand(g,1,1,1,'surface');});
 expect(taxes(g)).toHaveLength(accept?2:1);expect(availableMana(g,1)).toBe(before-2-(accept?5:0));expect(v.damage).toBe(accept?1:0);
 expect(g.banished[2]).toEqual(accept?[card,c]:[card]);expect(g.banished[1].filter(x=>x.name==='Skeleton Mage')).toHaveLength(1);
});
