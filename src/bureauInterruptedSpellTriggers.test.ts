import {beforeAll,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {fetchLocalPool,bureauAccessFee,canFundGraveDeclaration,commitGraveAccess,gainMana,spendMana} from './App';
import {availableMana,beginCastFromHand,beginCastFromCemetery,resolvePendingPlayOnCell,startGameForTest,withModalQueueForTest,
  settleTriggeredWork,beginTurnForTest,endTurnForTest,handleUnitSummoned,killUnitDirect,onArtifactConjured,
  type Card,type Token,type Game,type Artifact} from './App';
import {runSpell} from './abilities/spells';
type Prompt=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const B='Bureau of Occult Control';
function world(){
 const a:Extract<Card,{kind:'Avatar'}>={id:'a',name:'Sorcerer',kind:'Avatar',code:'SORCERER',element:'Air',power:1,life:20};
 const g=startGameForTest({avatars:{1:{card:a},2:{card:{...a,id:'b'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 Object.assign(g,{phase:'Main',turn:1,turnNumber:3,viewRegion:'surface',firstTurnSiteLock:{1:false,2:false}});
 g.board.forEach((r,y)=>r.forEach((c,x)=>{c.site={id:x+':'+y,type:'Site',name:'Valley',controller:1,isWater:false,elements:['Earth','Fire','Air']};}));
 return g;
}
const unit=(name:string,id=name,subTypes:string[]=[]):Extract<Card,{kind:'Unit'}>=>({kind:'Unit',id,name,spellcaster:undefined,cost:1,power:4,element:'Earth',subTypes,threshold:{}});
let catalog:Card[]=[];
beforeAll(async()=>{
 const raw=readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8');
 vi.stubGlobal('fetch',async()=>new Response(raw));try{catalog=await fetchLocalPool();}finally{vi.unstubAllGlobals();}
});
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>structuredClone(catalog.find((c):c is Extract<Card,{kind:'Spell'}>=>c.kind==='Spell'&&c.name===name)!);
function piece(g:Game,c:ReturnType<typeof unit>,x=1,y=1,p:1|2=1,extra:Partial<Token>={}){
 const u={...c,kind:'Token',id:'token-'+c.id,name:c.name,player:p,region:'surface',x,y,tapped:false,damage:0,carrying:[],_srcCard:c,...extra} as Token;
 g.board[y][x].units.push(u);return u;
}
const generic=(m:Prompt)=>{if(m.kind==='confirm')m.resolve(true);else if(m.kind==='single')m.resolve(m.options[0].value);else if(m.kind==='multi')m.resolve(m.options.map(o=>o.value));else throw Error(m.title);};
const entries=(g:Game)=>g.board.flat().flatMap(c=>c.units).filter(u=>u.kind!=='Avatar');
const taxes=(g:Game)=>g.log.filter(x=>x.includes('taxes access')).length;

it.each([1,2] as const)('Bureau counts distinct active copies, not controller (second copy P%s), coordinates, or a suppressed site',controller=>{
 const g=world(),first=g.board[0][0].site!,second=g.board[0][1].site!,third=g.board[1][1].site!;
 expect(bureauAccessFee(g)).toBe(0);first.name=B;expect(bureauAccessFee(g)).toBe(2);
 second.name=B;second.controller=controller;expect(bureauAccessFee(g)).toBe(4);
 third.name=B;expect(bureauAccessFee(g)).toBe(6);
 Object.assign(third,{_sinterfeeSilenced:true});expect(bureauAccessFee(g)).toBe(4);
 Object.assign(second,{_sinterfeeSilenced:true});expect(bureauAccessFee(g)).toBe(2);
 Object.assign(second,{_sinterfeeSilenced:false,id:first.id});expect(bureauAccessFee(g)).toBe(2);
 first.name='Valley';expect(bureauAccessFee(g)).toBe(2);
 second.name='Valley';expect(bureauAccessFee(g)).toBe(0);
});
it.each([1,3])('Damion: the two-Bureau quote stays (4) if %s Bureau(s) are active after the confirmation is opened',remaining=>{
 const g=world(),s=g.board[0].map(c=>c.site!);s[0].name=s[1].name=B;s[1].controller=2;
 const c=unit('Young Master Damion'),u=piece(g,c);g.decks[1].collection=[unit('Ghoul','a'),unit('Ghoul','b')];
 let beforeCharge=0,prompts=0;
 return withModalQueueForTest(m=>{
   if(m.kind!=='confirm'||m.title!==B)throw Error(m.title);
   prompts++;expect(m.confirmLabel).toBe('Pay (4)');expect(m.message).toContain('Pay (4)');
   if(remaining===1)s[1].name='Valley';else s[2].name=B;
   beforeCharge=availableMana(g,1);m.resolve(true);
 },()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u,c))).then(()=>{
   expect(prompts).toBe(1);expect(bureauAccessFee(g)).toBe(remaining*2);expect(availableMana(g,1)).toBe(beforeCharge-4);
   expect(taxes(g)).toBe(1);expect(g.log.some(l=>l.includes('(-4)'))).toBe(true);
   expect(entries(g).filter(t=>t.name==='Ghoul')).toHaveLength(2);expect(g.decks[1].collection).toEqual([]);
 });
});
it('Damion: losing mana during the (4) confirmation grants neither access nor a partial (2) payment',async()=>{
 const g=world();g.board[0][0].site!.name=g.board[0][1].site!.name=B;
 const c=unit('Young Master Damion'),u=piece(g,c),ghoul=unit('Ghoul','a');g.decks[1].collection=[ghoul];
 await withModalQueueForTest(m=>{
   if(m.kind!=='confirm'||m.title!==B)throw Error(m.title);
   expect(m.confirmLabel).toBe('Pay (4)');spendMana(g,1,availableMana(g,1)-3);m.resolve(true);
 },()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u,c)));
 expect(taxes(g)).toBe(0);expect(availableMana(g,1)).toBe(3);expect(g.decks[1].collection).toEqual([ghoul]);
 expect(entries(g).some(t=>t.name==='Ghoul')).toBe(false);
});
it('two Bureaus cannot take an affordable first fee when the combined fee plus a mandatory casting cost exceeds the budget',()=>{
 const g=world();g.board[0][0].site!.name=g.board[0][1].site!.name=B;const ordinary=3;
 spendMana(g,1,availableMana(g,1)-6);expect(canFundGraveDeclaration(g,1,ordinary)).toBe(false);
 expect(commitGraveAccess(g,1,ordinary)).toBe(false);expect(availableMana(g,1)).toBe(6);expect(taxes(g)).toBe(0);
 gainMana(g,1,1);expect(canFundGraveDeclaration(g,1,ordinary)).toBe(true);
 expect(commitGraveAccess(g,1,ordinary)).toBe(true);expect(availableMana(g,1)).toBe(ordinary);expect(taxes(g)).toBe(1);
});
it.each(['Carrionette','Consecrate','Desecrate','Murder of Crows','Second Wind'])('%s: a real responding Sturmgeist kills the caster after access was paid but before resolution',async name=>{
 const g=world(),mage=piece(g,{...unit('Fragile caster'),element:'Fire',spellcaster:true,power:1},2,1,1,{power:1,spellcaster:true});
 piece(g,unit('Sturmgeist'),3,2,2,{airborne:true,power:3});
 const ally=piece(g,unit('Evil ally','ally',['Evil']),2,2);
 const c={...spell(name),_exclusiveToUnitId:mage.id};
 const native=['Murder of Crows','Second Wind'].includes(name);
 if(native)g.cemetery[1]=[c];else g.handSpells[1]=[c];
 const corpse=unit('Dead Revenant','corpse',['Undead']);g.cemetery[2]=[corpse];
 const site:Extract<Card,{kind:'Site'}>={kind:'Site',id:'ground',name:name==='Desecrate'?'Desecrated Ground':'Consecrated Ground',elements:[]};g.decks[1].collection=[site];
 g.board[0][0].site!.name=B;
 // Crows accesses its native cemetery AND resolves a spell: both active Bureaus
 // charge the same storyline item, once, before Sturmgeist defeats the caster.
 const access=name==='Murder of Crows'?4:2;if(access===4){g.board[0][1].site!.name=B;g.board[0][1].site!.controller=2;}
 const before=availableMana(g,1);
 await withModalQueueForTest(m=>{
   if(m.kind==='single'){m.resolve(m.options.find(o=>String(o.label).includes(mage.name))?.value??m.options[0].value);return;}
   generic(m);
 },async()=>{
   if(native)await beginCastFromCemetery(g,1,c.id);else await beginCastFromHand(g,1,c.id);
   if(name!=='Murder of Crows')await resolvePendingPlayOnCell(g,ally.x,ally.y);
 });
 expect(g.log.slice(0,12)).toEqual(expect.arrayContaining([expect.stringContaining('resolves without effect')]));
 expect([...g.log].reverse().join(' ')).toMatch(/taxes access.*Sturmgeist.*resolves without effect/);
 expect(taxes(g)).toBe(1);expect(availableMana(g,1)).toBe(before-c.cost-access);expect(g.cemetery[2]).toContain(corpse);
 expect(g.decks[1].collection).toEqual([site]);if(native)expect(g.banished[1].map(c=>c.id)).toContain(c.id);
});
it.each(['Consecrate','Desecrate'])('%s: declining access does not stop the independent Ward/strike',async name=>{
 const g=world(),av=g.avatars[1],s=g.board[av.y][av.x].site!;s.controller=2;
 const ally=piece(g,unit('Chosen','c',['Evil']),av.x,av.y);
 g.decks[1].collection=[{kind:'Site',name:name==='Desecrate'?'Desecrated Ground':'Consecrated Ground',id:'s',elements:[]}];
 g.board[0][0].site!.name=B;const c=spell(name);g.handSpells[1]=[c];
 let declined=false;
 await withModalQueueForTest(m=>{if(m.kind==='confirm' && m.title===B){declined=true;m.resolve(false);}
   else if(m.kind==='single')m.resolve(m.options.find(o=>o.value===ally.id)?.value??m.options[0].value);else generic(m);
 },async()=>{await beginCastFromHand(g,1,c.id);await resolvePendingPlayOnCell(g,av.x,av.y);});
 expect(declined).toBe(true);expect(g.decks[1].collection).toHaveLength(1);expect(taxes(g)).toBe(0);
 if(name==='Consecrate')expect(g.log.some(x=>x.includes('Consecrate wards'))).toBe(true);else expect(g.avatars[2].life).toBe(16);
});
it.each(['The Pallid Bust','Miracle Workers','Redmane Hyena','Scourge Zombies','Those Who Linger','Ultimate Horror','Regurgitator'].flatMap(name=>(['paid','unrestricted','decline'] as const).map(permit=>[name,permit] as const)))('%s: %s permission survives a held choice and cannot substitute another corpse',async (name,permit)=>{
 const g=world(),s=g.board[0][0].site!;s.name=permit==='unrestricted'?'Valley':B;
 const c=unit(name),u=piece(g,c),a=unit('First','a'),b=unit('Other','b'),fake=unit('Intruder','intruder');
 let source:'cemetery'|'collection'='cemetery';
 if(name==='Scourge Zombies')a.name=b.name=name;
 if(name==='Those Who Linger'){a.name=b.name='Ghoul';g.decks[1].collection=[a,b];source='collection';}
 else {if(name==='Ultimate Horror')a.voidwalk=b.voidwalk=true;g.cemetery[1]=[a,b];}
 if(name==='Miracle Workers')g.unitsDiedThisTurn={1:[{...a},{...b}],2:[]};
 let held=false,offers=0;
 await withModalQueueForTest(m=>{
   if(m.title===B && m.kind==='confirm'){offers++;m.resolve(permit!=='decline');return;}
   if(m.kind==='confirm'){generic(m);return;}
   // Ignore unrelated handoff prompts. Remove the chosen physical card while
   // its resolution-stage picker is suspended, leave a different card at that index.
   if(m.title.includes(name)&&!held && (m.kind==='single'||m.kind==='multi')){
     expect(taxes(g)).toBe(permit==='paid'?1:0);held=true;s.name=permit==='unrestricted'?B:'Valley';const pile=source==='collection'?g.decks[1].collection!:g.cemetery[1];
     pile.splice(pile.findIndex(c=>c.id===a.id),1,fake);
     if(name==='Regurgitator'){expect(g.turn).toBe(1);expect(g.phase).toBe('End');endTurnForTest(g);}
     if(m.kind==='single')m.resolve(m.options[0].value);else m.resolve([m.options[0].value]);
     return;
   }
   generic(m);
 },async()=>{
   await settleTriggeredWork(g,()=>{
     if(name==='The Pallid Bust'){const art:Artifact={kind:'Artifact',name,id:'relic',player:1,owner:1,x:1,y:1,region:'surface',carriedBy:null};g.artifacts.push(art);return onArtifactConjured(g,art);}
     if(name==='Those Who Linger')return killUnitDirect(g,u);
     if(name==='Scourge Zombies')return killUnitDirect(g,piece(g,unit('Dead Mortal','m',['Mortal'])));
     if(name==='Regurgitator')return endTurnForTest(g);
     return handleUnitSummoned(g,1,u,c);
   });
 });
 expect(offers).toBe(permit==='unrestricted'?0:1);expect(held,g.log.slice(0,10).join(';')).toBe(permit!=='decline');expect(taxes(g)).toBe(permit==='paid'?1:0);
 if(permit==='decline'){expect((source==='collection'?g.decks[1].collection!:g.cemetery[1]).some(c=>c.id===a.id)).toBe(true);return;}
 const pile=source==='collection'?g.decks[1].collection!:g.cemetery[1];expect(pile).toContain(fake);
 expect(g.banished[1].some(c=>c.id===fake.id)).toBe(false);expect(g.handSpells[1].some(c=>c.id===fake.id)).toBe(false);
 expect(entries(g).some(t=>(t as any)._srcCard?.id===fake.id)).toBe(false);if(name==='Regurgitator')expect(g.turn).toBe(2);
});
it.each([true,false])('Young Master Damion: two collection Ghouls share one offer; only the still-present physical cards can enter (pay=%s)',async pay=>{
 const g=world(),s=g.board[0][0].site!;s.name=B;const c=unit('Young Master Damion'),u=piece(g,c),a=unit('Ghoul','a'),b=unit('Ghoul','b');g.decks[1].collection=[a,b];
 let count=0;
 await withModalQueueForTest(m=>{if(m.title!==B||m.kind!=='confirm')throw Error(m.title);count++;g.decks[1].collection=[b];m.resolve(pay);},
   ()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u,c)));
 expect(count).toBe(1);expect(taxes(g)).toBe(pay?1:0);expect(entries(g).filter(u=>u.name==='Ghoul').map(t=>(t as any)._srcCard.id)).toEqual(pay?['b']:[]);
});
it('Monstermorphosis: no access on casting; the delayed instruction can decline collection access and still transform from hand',async()=>{
 const g=world(),av=g.avatars[1],u=piece(g,unit('Target'),av.x-1,av.y,2),h=unit('Hand Monster','m',['Monster']),coll=unit('Horrible Hybrids','h');
 g.handSpells[1]=[h];g.decks[1].collection=[coll];(g as any)._lastCasterId='AVATAR';let asks=0,choices=0,tappedBefore=false;
 await withModalQueueForTest(m=>{
   if(m.kind==='confirm'&&m.title===B){asks++;m.resolve(false);}
   else if(m.kind==='single'&&m.title==='Monstermorphosis'){choices++;expect(m.options.map(o=>o.label)).toEqual(['Hand Monster — hand']);m.resolve(m.options[0].value);}
   else generic(m);
 },async()=>{
   await runSpell(g,1,{name:'Monstermorphosis'},{kind:'click',x:u.x,y:u.y});expect(asks).toBe(0);
   tappedBefore=u.tapped;g.board[0][0].site!.name=B;g.turnNumber=5;await settleTriggeredWork(g,()=>beginTurnForTest(g));
 });
 expect(asks).toBe(1);expect(choices).toBe(1);expect(taxes(g)).toBe(0);expect(u.name).toBe(h.name);expect(g.decks[1].collection).toEqual([coll]);
 expect(u.player).toBe(2);expect(u.summonedThisTurn).not.toBe(true);expect(u.tapped).toBe(tappedBefore);expect(g.banished[2].map(c=>c.id)).toEqual(['Target']);
 killUnitDirect(g,u);expect(g.cemetery[1].map(c=>c.id)).toContain(h.id);
});

it('Ultimate Horror can choose different occupied nearby sites and voids for dead minions from both cemeteries, once per Genesis',async()=>{
 const g=world(),card=unit('Ultimate Horror'),h=piece(g,card),a={...unit('One','one'),voidwalk:true},b={...unit('Two','two'),voidwalk:true};
 g.cemetery[1]=[a];g.cemetery[2]=[b];g.board[0][0].site!.name=B;g.board[1][2].site=null;
 let picks=0;
 await withModalQueueForTest(m=>{
   if(m.kind==='confirm' && m.title===B){m.resolve(true);return;}
   if(m.kind!=='single'||m.title!==card.name)throw Error(m.title);
   // Nine nearby squares include the occupied caster's own site (index 4).
   expect(m.options).toHaveLength(9);m.resolve(picks++===0?4:5);
 },()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,h,card)));
 expect(picks).toBe(2);expect(taxes(g)).toBe(1);expect(g.cemetery).toMatchObject({1:[],2:[]});
 expect(g.board[1][1].units.find(u=>u.name===a.name)).toMatchObject({_ownerPid:1,region:'surface'});
 expect(g.board[1][2].units.find(u=>u.name===b.name)).toMatchObject({_ownerPid:2,player:1,region:'void'});
});
