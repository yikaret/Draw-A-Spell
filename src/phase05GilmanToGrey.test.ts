import {beforeAll,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {fetchLocalPool,startGameForTest,damageUnit,enforceYogVoidRequirement,handleUnitSummoned,settleTriggeredWork,unitAbilityValueNow,unitArrayAtRegion,
  golgorCull,activateGloamDrag,moveUnitTo,isSiteWater,threshold,availableMana,constructedDeckWarnings,withModalQueueForTest,
  beginCastFromHand,playUnitFromHand,resolvePendingPlayOnCell,disableUnitUntilNextTurn,isMinionDisabledHere,canSummonHere,
  forcePlaceSite,isUnitSummonable,spendMana,strikeSiteDirectly,type Card,type Game,type Token,type Artifact} from './App';
import {runSpell} from './abilities/spells';
type UnitCard=Extract<Card,{kind:'Unit'}>;type Spell=Extract<Card,{kind:'Spell'}>;type SiteCard=Extract<Card,{kind:'Site'}>;
let catalog:Card[]=[];
beforeAll(async()=>{
  vi.stubGlobal('fetch',async()=>new Response(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
  try{catalog=await fetchLocalPool();}finally{vi.unstubAllGlobals();}
});
function world(){
 const av:Extract<Card,{kind:'Avatar'}>={id:'s',name:'Sorcerer',kind:'Avatar',code:'SORCERER',element:'Air',life:20,power:1};
 const g=startGameForTest({avatars:{1:{card:av},2:{card:{...av,id:'b'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 Object.assign(g,{phase:'Main',turn:1,turnNumber:5,viewRegion:'surface',firstTurnSiteLock:{1:false,2:false}});
 g.board.forEach((r,y)=>r.forEach((tile,x)=>{tile.site={id:x+':'+y,type:'Site',name:'Valley',controller:1,elements:['Earth','Fire','Air'],isWater:false};}));return g;
}
let i=0;
function card<T extends Card=UnitCard>(name:string):T {
 const original=catalog.find(c=>c.name===name);if(!original)throw Error(name);
 return {...structuredClone(original),id:'audit'+ ++i} as T;
}
function unit(g:Game,name:string,x=1,y=1,pid:1|2=1,extras:Partial<Token>={}){
 const c=card(name),u={...c,...extras,id:'unit'+ ++i,kind:'Token',player:pid,x,y,region:extras.region??'surface',damage:0,tapped:false,carrying:[],_srcCard:c} as Token;
 g.board[y][x].units.push(u);return u;
}
function art(g:Game,name:string,x:number,y:number,bearer?:Token){
 const c=card<Extract<Card,{kind:'ArtifactCard'}>>(name);
 const a:Artifact={kind:'Artifact',id:'art'+ ++i,name,x,y,region:'surface',player:1,owner:1,carriedBy:bearer?.id??null,...{_srcCard:c}};
 g.artifacts.push(a);if(bearer)bearer.carrying.push(a.id);else g.board[y][x].artifacts.push(a);
 return {a,c};
}
const genesis=(g:Game,u:Token)=>settleTriggeredWork(g,()=>handleUnitSummoned(g,u.player as 1|2,u,(u as any)._srcCard));
const left=(g:Game,id:string)=>!g.board.flat().some(c=>c.units.some(u=>u.id===id));
it('Grapple Shot lets the Avatar shoot and strike an enemy Avatar; a disabled ally cannot fire',async()=>{
 const g=world(),av=g.avatars[1],foe=g.avatars[2];
 moveUnitTo(g,av,0,1,'surface',{teleport:true});moveUnitTo(g,foe,2,1,'surface',{teleport:true});
 await withModalQueueForTest(m=>{if(m.kind==='single')m.resolve('E');else if(m.kind==='confirm')m.resolve(true);else throw Error(m.title);},
   ()=>runSpell(g,1,{name:'Grapple Shot'},{kind:'click',x:av.x,y:av.y}));
 expect([av.x,av.y,foe.life]).toEqual([2,1,19]);
 const sick=unit(g,'Gneissgnath Gnomes',0,2);disableUnitUntilNextTurn(g,sick,2,'freeze');
 expect(await runSpell(g,1,{name:'Grapple Shot'},{kind:'click',x:0,y:2})).toBe(false);
});
it.each([[1,true],[4,true],[4,false]] as const)(
 'Grapple Shot from Yog-Sothoth’s occupied column %i requires no pull and honors the strike choice (%s)',async(x,strike)=>{
  const g=world();g.board[0].forEach(c=>c.site=null);
  const yog=unit(g,'Yog-Sothoth',1,1);
  enforceYogVoidRequirement(g);
  const prey=unit(g,'Bosk Troll',x,1,2,{power:12,atk:12,def:12});
  const start={x:yog.x,y:yog.y,region:yog.region};
  expect(unitArrayAtRegion(g,x,1,'surface')).toContain(yog);
  let choices=0;
  await withModalQueueForTest(m=>{
    if(m.kind==='single' && m.options.some(option=>option.value==='E'))m.resolve('E');
    else if(m.kind==='confirm'&&m.title==='Grapple Shot'){choices++;m.resolve(strike);}
    else throw Error(m.title);
  },async()=>expect(await runSpell(g,1,{name:'Grapple Shot'},{kind:'click',x,y:1})).toBe(true));
  expect(choices).toBe(1);
  expect(yog).toMatchObject(start);
  expect(prey.damage).toBe(strike?10:0);
});
it('casts Grapple Shot from hand using Yog’s selected off-anchor tile',async()=>{
 const g=world();g.board[0].forEach(c=>c.site=null);
 const yog=unit(g,'Yog-Sothoth',1,1),prey=unit(g,'Bosk Troll',4,1,2,{power:12,atk:12,def:12});
 enforceYogVoidRequirement(g);
 const magic=card<Spell>('Grapple Shot');
 g.handSpells[1].push(magic);
 const mana=availableMana(g,1);
 await withModalQueueForTest(m=>{
   if(m.kind==='single')m.resolve(m.options.find(option=>option.value==='E')?.value??m.options[0].value);
   else if(m.kind==='confirm')m.resolve(true);
   else throw Error(m.title);
 },async()=>{
   await beginCastFromHand(g,1,magic.id);
   expect(g).toHaveProperty('_pendingPlay');
   await resolvePendingPlayOnCell(g,4,1);
 });
 expect(g.handSpells[1]).not.toContain(magic);
 expect(g.cemetery[1].some(c=>c.id===magic.id)).toBe(true);
 expect(availableMana(g,1)).toBe(mana-magic.cost);
 expect(yog).toMatchObject({x:1,y:1,region:'surface'});
 expect(prey.damage).toBe(10);
});
it('Grapple Shot pulls Mountain Giant from its selected corner without moving its anchor onto the target',async()=>{
 const g=world(),giant=unit(g,'Mountain Giant',1,2),target=unit(g,'Bosk Troll',2,1,2,{power:12,atk:12,def:12});
 expect(unitArrayAtRegion(g,2,2,'surface')).toContain(giant);
 await withModalQueueForTest(m=>{
   if(m.kind==='single')m.resolve('N');
   else if(m.kind==='confirm')m.resolve(true);
   else throw Error(m.title);
 },async()=>expect(await runSpell(g,1,{name:'Grapple Shot'},{kind:'click',x:2,y:2})).toBe(true));
 expect(giant).toMatchObject({x:1,y:1,region:'surface'});
 expect(unitArrayAtRegion(g,2,1,'surface')).toContain(giant);
 expect(target.damage).toBe(giant.power);
});
it('Grapple Shot’s planned surface steps stop when Mariner’s Curse submerges the ally on the intermediate water site',async()=>{
 const g=world(),u=unit(g,'Great Old One',0,1),v=unit(g,'Gnarled Laborers',2,1,2);
 Object.assign(g.board[1][1].site!,{isWater:true,elements:['Water']});
 g.auras.push({id:'curse',name:"Mariner's Curse",shape:'site',anchor:{x:1,y:1},player:2,effect:{}} as any);
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);m.resolve('E');},
    ()=>runSpell(g,1,{name:'Grapple Shot'},{kind:'click',x:0,y:1}));
 expect([u.x,u.y,u.region,v.damage]).toEqual([1,1,'underwater',0]);
});
it('Golden Harp caps an enemy site strike from its nearby unit before applying life loss',async()=>{
 const g=world(),s=unit(g,'Greater Blood Demon');art(g,'Golden Harp',1,1);g.board[1][1].site!.controller=2;
 expect(await strikeSiteDirectly(g,s)).toBe(true);expect(g.avatars[2].life).toBe(18);
});
it('Glastonbury Tor gives its controller resources only in that controller’s back row',()=>{
 for(const pid of [1,2] as const){const g=world();g.turn=pid;g.board.forEach(r=>r.forEach(c=>c.site=null));
 const row=pid===1?g.height-1:0,site={id:'tor',name:'Glastonbury Tor',type:'Site' as const,controller:pid,elements:['Earth' as const],isWater:false};
 g.board[row][1].site=site;const mana=availableMana(g,pid);expect(threshold(g,pid).Earth).toBe(1);
 g.board[row][1].site=null;g.board[1][1].site=site;expect(availableMana(g,pid)).toBe(mana-1);expect(threshold(g,pid).Earth??0).toBe(0);}
});
it('Gothic Tower checks only copies controlled by the entering Tower’s controller',async()=>{
 const g=world(),c=card<SiteCard>('Gothic Tower');Object.assign(g.board[0][1].site!,{name:c.name,controller:2});g.board[0][0].site=null;g.board[0][2].site=null;
 const before=availableMana(g,1);await forcePlaceSite(g,1,0,0,c);expect(availableMana(g,1)).toBe(before+2);
 const mana=availableMana(g,1);await forcePlaceSite(g,1,2,0,card<SiteCard>(c.name));expect(availableMana(g,1)).toBe(mana+1);
});
it('Grain Sparrow gains only healable life for its controller, not its opponent',async()=>{
 const g=world(),u=unit(g,'Grain Sparrow',2,2,2);g.avatars[2].life=19;g.avatars[1].life=8;
 await genesis(g,u);expect(g.avatars[2].life).toBe(20);expect(g.avatars[1].life).toBe(8);expect(unitAbilityValueNow(g,u,'airborne')).toBe(1);
});
it('Wendigo can be declared below printed mana, and sacrifices the selected ally without inflicting damage or hitting the Goat instead',async()=>{
 const g=world(),c=card('Gnarled Wendigo'),victim=unit(g,'Granary Rats',1,1),goat=unit(g,'Goat for Azazel',1,1,1,{power:10});
 Object.assign(g.board[0][0].site!,{elements:['Water'],isWater:true});
 const funds=c.cost-2;spendMana(g,1,availableMana(g,1)-funds);g.handSpells[1]=[c];
 expect(isUnitSummonable(g,1,c)).toBe(true);
 await withModalQueueForTest(m=>{if(m.kind==='confirm'){m.resolve(true);return;}if(m.kind==='multi'&&m.title==='Gnarled Wendigo'){
   m.resolve([m.options.find(o=>o.label.includes(victim.name))!.value]);return;}
   if(m.kind==='single'){m.resolve(m.options[0].value);return;}throw Error(m.title);
 },async()=>{(g as any)._pendingUnitMode={pid:1,cardId:c.id};await playUnitFromHand(g,1,1,1,'surface');});
 expect(g.board[1][1].units.some(t=>t.name===c.name),g.log.slice(0,7).join(';')).toBe(true);expect(left(g,victim.id)).toBe(true);expect(goat.damage).toBe(0);
 expect(availableMana(g,1)).toBe(0);
});
it('Golden Dawn deals to enemy and Rubble sites, stages all minions, resolves the Wizard and Demon, and checks Death’s Door last',async()=>{
 const g=world(),row=g.board[g.height-1];row[0].site!.controller=2;Object.assign(row[1].site!,{rubble:true,name:'Rubble',controller:null,elements:[]});row[3].site=null;
 const wizard=card('Grandmaster Wizard'),demon=card('Greater Blood Demon'),bless=card<Spell>('Bless'),spare=card<Spell>('Golden Dawn'),drawn=[card<Spell>('Bless'),card<Spell>('Bless'),card<Spell>('Bless')];
 g.avatars[1].life=4;g.decks[1].spellbook=[wizard,demon,bless,spare,...drawn];
 await withModalQueueForTest(m=>{if(m.kind==='alert')m.resolve();else throw Error(m.title);},()=>runSpell(g,1,{name:'Golden Dawn'},{kind:'immediate'}));
 const w=row[0].units.find(t=>t.name===wizard.name)!,d=row[1].units.find(t=>t.name===demon.name)!;
 expect([w,d].map(t=>(t as any)?._srcCard.id)).toEqual([wizard.id,demon.id]);
 expect(g.handSpells[1].map(c=>c.id)).toEqual(drawn.map(c=>c.id));
 expect(g.decks[1].spellbook.map(c=>c.id).sort()).toEqual([bless.id,spare.id].sort());
 expect(g.avatars[1].deathsDoor).toBe(true);expect(unitAbilityValueNow(g,w,'charge')).toBe(1);expect(unitAbilityValueNow(g,d,'charge')).toBe(1);
});
it('Golden Harp caps strikes and unit-caused life loss, not direct ability damage, and observes region',async()=>{
 const g=world(),d=unit(g,'Greater Blood Demon'),v=unit(g,'Gnarled Laborers',2,1,2,{power:20});
 art(g,'Golden Harp',1,1);await genesis(g,d);expect(g.avatars[1].life).toBe(18);
 damageUnit(g,v,5,{sourceUnit:d,isDamage:true});expect(v.damage).toBe(5);
 damageUnit(g,v,5,{sourceUnit:d,isRangedStrike:false});expect(v.damage).toBe(7);
 d.region='underground';damageUnit(g,v,5,{sourceUnit:d,isRangedStrike:false});expect(v.damage).toBe(12);
});
it('Goat for Azazel takes damage for a distant other ally, even in another region, but not when silenced',()=>{
 const g=world(),goat=unit(g,'Goat for Azazel',0,0,1,{power:10,region:'underground'}),v=unit(g,'Gnarled Laborers',4,3,1,{power:9});
 damageUnit(g,v,2,{isDamage:true});expect(goat.damage).toBe(2);expect(v.damage).toBe(0);
 (g as any)._tempSilencedUnits={[goat.id]:g.turnNumber};damageUnit(g,v,2,{isDamage:true});expect(v.damage).toBe(2);
});
it('Goswhit Helmet ignores non-strike damage and returns its exact physical card on a strike',()=>{
 const g=world(),v=unit(g,'Gnarled Laborers',1,1,1,{power:12}),a=unit(g,'Greater Blood Demon',2,1,2);
 const {c}=art(g,'Goswhit Helmet',1,1,v);
 damageUnit(g,v,1,{sourceUnit:a,isDamage:true});expect(v.damage).toBe(1);expect(g.artifacts).toHaveLength(1);
 damageUnit(g,v,5,{sourceUnit:a,isRangedStrike:false});expect(v.damage).toBe(1);expect(g.artifacts).toHaveLength(0);expect(g.handSpells[1]).toContainEqual(c);
});
it('Granary Rats suppress threshold from their site underground, not its mana; Silence restores threshold',()=>{
 const g=world();g.board[0][0].site!.elements=['Water'];g.board[0][0].site!.isWater=true;
 const before=availableMana(g,1);expect(threshold(g,1).Water).toBe(1);
 const rats=unit(g,'Granary Rats',0,0,2,{region:'underwater'});
 expect(threshold(g,1).Water??0).toBe(0);expect(availableMana(g,1)).toBe(before);
 (g as any)._tempSilencedUnits={[rats.id]:g.turnNumber};expect(threshold(g,1).Water).toBe(1);
});
it('Grand Old Boar reads both cemeteries and immediately loses Charge if the dead Squeakers leave',()=>{
 const g=world(),boar=unit(g,'Grand Old Boar');expect(unitAbilityValueNow(g,boar,'charge')).toBe(0);
 g.cemetery[2]=[card('Squeakers')];expect(unitAbilityValueNow(g,boar,'charge')).toBe(1);
 g.cemetery[2]=[];expect(unitAbilityValueNow(g,boar,'charge')).toBe(0);
});
it('Grey Wolves are unrestricted in the Spellbook; Grandmeowster and Grandmaster share one printed-name rarity cap',()=>{
 const g=world(),wolf=card('Grey Wolves'),wizard={...card('Grandmaster Wizard'),rarity:'Elite'};
 g.decks[1].spellbook=[...Array.from({length:12},()=>({...wolf})),wizard,{...wizard,name:'Grandmeowster Wizard'},wizard];
 const issues=constructedDeckWarnings(g.decks[1]).filter(s=>s.includes('Too many copies'));
 expect(issues).toEqual([expect.stringContaining('Grandmaster Wizard')]);
});
it('Great Old One honors newer Drought, reasserts with a newer Genesis, and floods a site played later',async()=>{
 const g=world(),a=unit(g,'Great Old One');await genesis(g,a);expect(isSiteWater(g,g.board[1][1].site,1,1)).toBe(true);
 g.auras.push({id:'dry',name:'Drought',shape:'site',anchor:{x:1,y:1},effect:{drought:true},waterLayerTimestamp:2} as any);
 (g as any)._waterLayerTimestamp=2;expect(isSiteWater(g,g.board[1][1].site,1,1)).toBe(false);
 await genesis(g,unit(g,'Great Old One',3,2));expect(isSiteWater(g,g.board[1][1].site,1,1)).toBe(true);
 g.board[0][0].site={id:'late',name:'Hill',type:'Site',elements:['Earth'],controller:2,isWater:false};expect(isSiteWater(g,g.board[0][0].site,0,0)).toBe(true);
});
it.each([1,2] as const)('Great Wall: the enemy cannot cross P%s’s top edge either way; flight, teleport and Silence bypass it',controller=>{
 const g=world(),x=1,y=1,far=y+(controller===1?-1:1);Object.assign(g.board[y][x].site!,{name:'Great Wall',controller});
 const enemy=unit(g,'Greater Blood Demon',x,far,controller===1?2:1,{airborne:false});
 expect(moveUnitTo(g,enemy,x,y,'surface')).toBe(false);expect(moveUnitTo(g,enemy,x,y,'surface',{teleport:true})).toBe(true);
 expect(moveUnitTo(g,enemy,x,far,'surface')).toBe(false);
 Object.assign(g.board[y][x].site!,{_sinterfeeSilenced:true});expect(moveUnitTo(g,enemy,x,far,'surface')).toBe(true);
 Object.assign(g.board[y][x].site!,{_sinterfeeSilenced:false});const flier=unit(g,'Grain Sparrow',x,far,enemy.player as 1|2);expect(moveUnitTo(g,flier,x,y,'surface')).toBe(true);
});
it('Gnome Hollows applies its printed-power entry check to both depths and can be silenced',()=>{
 const g=world(),c={...card('Grey Wolves'),power:3,burrowing:true};g.board[1][1].site!.name='Gnome Hollows';
 expect(canSummonHere(g,1,1,1,'underground',c)).toBe(false);expect(canSummonHere(g,1,1,1,'surface',{...c,power:2})).toBe(true);
 Object.assign(g.board[1][1].site!,{_sinterfeeSilenced:true});expect(canSummonHere(g,1,1,1,'surface',c)).toBe(true);
});
it('Gossamer Ghost cannot be disabled while its text is active but loses the immunity to Silence',()=>{
 const g=world(),u=unit(g,'Gossamer Ghost'); expect(disableUnitUntilNextTurn(g,u,2,'test')).toBe(false);
 (g as any)._tempSilencedUnits={[u.id]:g.turnNumber};expect(disableUnitUntilNextTurn(g,u,2,'test')).toBe(true);expect(isMinionDisabledHere(g,u)).toBe(true);
});
it('Golgor targets a location, banishes all low-power minions regardless of owner/Ward, and cannot repeat this turn',()=>{
 const g=world(),u=unit(g,'Golgor'),a=unit(g,'Grain Sparrow',2,1),b=unit(g,'Granary Rats',2,1,2),c=unit(g,'Greater Blood Demon',2,1,2);
 Object.assign(b,{_ownerPid:1,wards:1});expect(golgorCull(g,u.id,2,1)).toBe(true);
 expect([a,b,c].map(t=>left(g,t.id))).toEqual([true,true,false]);expect(g.banished[1]).toHaveLength(2);expect(golgorCull(g,u.id,1,1)).toBe(false);
});
it('Gloam Toads can strike the friendly unit they dragged; a strike is not a two-sided fight',async()=>{
 const g=world(),u=unit(g,'Gloam Toads'),t=unit(g,'Greater Blood Demon',2,1,1,{power:20});
 await withModalQueueForTest(m=>{if(m.kind!=='confirm')throw Error(m.title);m.resolve(true);},()=>activateGloamDrag(g,u.id,t.id));
 expect(u.tapped).toBe(true);expect([t.x,t.y]).toEqual([1,1]);expect(t.damage).toBeGreaterThan(0);expect(u.damage).toBe(0);
});
it('Gravedigger chooses among adjacent Undead, including its own square, without granting Burrowing to a nonsurvivor',async()=>{
 const g=world(),u=unit(g,'Gravedigger'),safe=unit(g,'Grey Wolves',2,1,1,{subTypes:['Undead'],burrowing:true}),dies=unit(g,'Grey Wolves',1,1,2,{subTypes:['Undead']});
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.options.map(o=>o.value)).toContain(safe.id);m.resolve(dies.id);},()=>genesis(g,u));
 expect(left(g,dies.id)).toBe(true);expect(safe.region).toBe('surface');expect(g.cemetery[2][0].id).toBe((dies as any)._srcCard.id);
});
it('Grapple Shot stops at intervening Gnome Hollows without striking the unit two tiles away',async()=>{
 const g=world(),u=unit(g,'Greater Blood Demon',0,1),v=unit(g,'Greater Blood Demon',2,1,2);
 g.board[1][1].site!.name='Gnome Hollows';
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);m.resolve('E');},()=>runSpell(g,1,{name:'Grapple Shot'},{kind:'click',x:0,y:1}));
 expect([u.x,u.y]).toEqual([0,1]);expect(v.damage).toBe(0);
});
it('Grasping Ground can skip even the sole target; forced burial does not grant Burrowing or tap a survivor',async()=>{
 for(const choice of ['skip','pull']){const g=world(),b=unit(g,'Gneissgnath Gnomes',0,0,1,{region:'underground'}),t=unit(g,'Gneissgnath Gnomes',0,0,2);
 const c=card<Spell>('Grasping Ground');g.handSpells[1]=[c];let count=0;
 await withModalQueueForTest(m=>{if(m.kind==='confirm'){m.resolve(true);return;}if(m.kind!=='single')throw Error(m.title);if(m.title==='Grasping Ground'){count++;m.resolve(choice==='skip'?null:'u:'+t.id);}else m.resolve(m.options[0].value);},()=>beginCastFromHand(g,1,c.id));
 expect(count).toBe(1);expect(b.region).toBe('underground');expect(t.region).toBe(choice==='skip'?'surface':'underground');expect(t.tapped).toBe(false);}
});
