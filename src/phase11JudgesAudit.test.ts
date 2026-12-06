import {describe,it,expect} from 'vitest';
import {startGameForTest,withLiveGameProviderForTest,withModalQueueForTest,settleTriggeredWork,handleUnitSummoned,isSiteWater,processFamineAndPlague,processSugarplumPixiesAtEndOfTurn,processSurvivorsOfSeravaAtEndOfTurn,resolveGreatDrowning,type Card,type Token,type Game,type Artifact} from './App';
import {runSpell} from './abilities/spells';
import {trackAuraSourceCard} from './aura.helpers';
import {readFileSync} from 'node:fs';
import {buildPlayablePoolRows,normalizePoolRows,mapRowToCard,neighborsFor,destroyArtifact} from './App';
import {handleCardPlayed,killUnitDirect,resolveStingingKelp,resolveManorDrain,grantWard} from './App';
import {maybeTriggerTrollBridge,triggerRackStretch,moveUnitTo,omphalosCanCastCard,canSummonHere} from './App';
type UnitCard=Extract<Card,{kind:'Unit'}>;
type Req=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const world=()=>{
 const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',kind:'Avatar',element:'Water',power:1,life:20,code:'SORCERER'});
 const g=startGameForTest({avatars:{1:{card:av('p1')},2:{card:av('p2')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=4;g.phase='Main';
 g.board.forEach((r,y)=>r.forEach((c,x)=>{c.site={id:'site'+x+y,name:'Plain',type:'Site',controller:1,isWater:false,elements:[]};}));
 return g;
};
function body(g:Game,id:string,name=id,types:string[]=['Mortal'],player:1|2=1,x=1,y=1){
 const card:UnitCard={id:'physical-'+id,kind:'Unit',name,power:2,cost:2,threshold:{},element:'Water',subTypes:types,submerge:true,spellcaster:false};
 const u:Token={...card,id,kind:'Token',region:'surface',x,y,player,tapped:false,carrying:[]};
 Object.assign(u,{_srcCard:card}); g.board[y][x].units.push(u);return {u,card};
}
function art(g:Game,id:string,player:1|2|null,automaton=false){
 const card:Card={kind:'ArtifactCard',id:'physical-'+id,name:id,cost:2,isAutomaton:automaton};
 const a:Artifact={id,kind:'Artifact',name:id,player,owner:1,x:1,y:1,region:'surface',isAutomaton:automaton,isMonument:!automaton&&player!==null};
 Object.assign(a,{_srcCard:card,_cardOwnerPid:player??1});g.artifacts.push(a);g.board[1][1].artifacts.push(a);return a;
}
function aura(g:Game,id:string,name:string,player:1|2=1){
 const a:Game['auras'][number]={id,name,kind:'Aura',player,shape:'2x2',anchor:{x:1,y:1},cost:3,threshold:{},element:'Water'};
 g.auras.push(a);trackAuraSourceCard(g,a,player,{name,id:'physical-'+id,kind:'Spell',cost:3});return a;
}
async function execute(g:Game,choose:(r:Req)=>void,perform:()=>unknown){
 await withLiveGameProviderForTest(()=>g,()=>withModalQueueForTest(choose,async()=>{await settleTriggeredWork(g,perform);}));
}
const cast=(g:Game,name:string,code:string)=>runSpell(g,1,{name,spellCode:code},{kind:'immediate'});
function chooseValue(r:Req,id:string){if(r.kind!=='single')throw Error('Expected single');expect(r.options.map(o=>o.value)).toContain(id);r.resolve(id);}
describe('phase 11: subtype choices, real physical cards and sequential effects',()=>{
 const catalog=buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8'))));
 const printed=(name:string)=>mapRowToCard(catalog.find(r=>r.name===name)!)!;
 it.each([['Steppe',['Earth','Fire']],['Stream',['Water']]] as const)('%s preserves the printed site affinity', (name,elements)=>{
   expect(printed(name)).toMatchObject({kind:'Site',elements:[...elements]});
 });
 it.each([['Swamp Buffalo',1,2,'Beast'],['Swan Maidens',2,2,'Mortal'],['Ten-tonne Slug',7,7,'Monster']] as const)('%s uses its printed cost, body and type; only Swan Maidens have Airborne/Submerge', (name,cost,power,type)=>{
   const card=printed(name);expect(card).toMatchObject({kind:'Unit',cost,power,subTypes:[type]});
   expect(!!(card as UnitCard).submerge).toBe(name==='Swan Maidens');expect(!!(card as UnitCard).airborne).toBe(name==='Swan Maidens');
 });
 it('Thankless Squire starts with three independent Lances and remains immobile after they leave',async()=>{
   const g=world(),card=printed('Thankless Squire') as UnitCard,{u}=body(g,'squire',card.name);Object.assign(u,card,{kind:'Token',_srcCard:card});
   await execute(g,()=>{throw Error('unexpected');},()=>handleUnitSummoned(g,1,u,card));const lances=g.artifacts.filter(a=>a.carriedBy===u.id&&a.name==='Lance');
   expect(lances).toHaveLength(3);for(const lance of lances)destroyArtifact(g,lance);expect(neighborsFor(u,g).filter(p=>p.x!==u.x||p.y!==u.y)).toHaveLength(0);
 });
 it('Static Servant hits each other unit here including the Avatar, not itself or units below',async()=>{
   const g=world(),av=g.avatars[2],s=body(g,'servant','Static Servant',['Spirit'],1,av.x,av.y),below=body(g,'below','Below',[],2,av.x,av.y);below.u.region='underground';
   await execute(g,()=>{throw Error('unexpected');},()=>handleUnitSummoned(g,1,s.u,s.card));expect(av.life).toBe(19);expect(s.u.damage??0).toBe(0);expect(below.u.damage??0).toBe(0);
 });
 it('allows zero even with a singleton, and demands zero from the opponent',async()=>{
  const g=world(), mine=body(g,'mine'),theirs=body(g,'enemy','Enemy',['Beast'],2);art(g,'loose',null);aura(g,'enemy-a','Weather',2);
  let prompts=0;await execute(g,r=>{prompts++;if(r.kind!=='single')throw Error();expect(r.options).toHaveLength(2);chooseValue(r,'done');},()=>cast(g,'Symmetric Suffering','SYMMETRIC_SUFFERING'));
  expect(prompts).toBe(1);expect(g.board[1][1].units).toEqual(expect.arrayContaining([mine.u,theirs.u]));expect(g.auras).toHaveLength(1);
 });
 it.each(['minion','artifact'] as const)('matches a sacrificed Automaton as only one %s; opponent chooses, ownership is preserved',async(kind)=>{
  const g=world();art(g,'Automaton',1,true);art(g,'enemy-a',2);art(g,'enemy-b',2);
  const a=body(g,'enemy1','Enemy one',['Beast'],2),b=body(g,'enemy2','Enemy two',['Beast'],2);aura(g,'kept','Storm',2);
  let i=0;await execute(g,r=>chooseValue(r,++i===1?kind+':Automaton':kind+':'+(kind==='artifact'?'enemy-b':'enemy2')),()=>cast(g,'Symmetric Suffering','SYMMETRIC_SUFFERING'));
  expect(i).toBe(2);expect(g.cemetery[1].map(c=>c.id)).toEqual(['physical-Automaton']);expect(g.cemetery[2].map(c=>c.id)).toEqual(['physical-'+(kind==='artifact'?'enemy-b':'enemy2')]);
  expect(g.board[1][1].units.includes(a.u)).toBe(true);expect(g.board[1][1].units.includes(b.u)).toBe(kind==='artifact');expect(g.auras).toHaveLength(1);
 });
 it('matches an animated Aura as a minion and sends the original Aura to its owner once',async()=>{
  const g=world(), a=aura(g,'animated-aura','Mist',2);g.auras=[];const {u}=body(g,'mist','Mist',['Spirit']);
  delete (u as any)._srcCard;Object.assign(u,{_ownerPid:2,_enchantressAura:{aura:a}});
  body(g,'victim','Enemy',['Mortal'],2);await execute(g,r=>chooseValue(r,'minion:mist'),()=>cast(g,'Symmetric Suffering','SYMMETRIC_SUFFERING'));
  expect(g.cemetery[2].map(c=>c.id)).toEqual(expect.arrayContaining(['physical-animated-aura','physical-victim']));expect(g.cemetery[1]).toHaveLength(0);
 });
 it('lets the caster keep a multi-type enemy and disjoint submerged ally, never a typeless or overlapping minion; flood persists for future sites',async()=>{
  const g=world(),dragon=body(g,'wyvern','Wyvern',['Dragon','Beast'],2),bone=body(g,'bone','Bonekite',['Dragon','Undead']),caravan=body(g,'caravan','Azuridge Caravan',['Beast']);(caravan.u as any)._allMinionTypes=true;
  const spirit=body(g,'spirit','Spirit',['Spirit']);spirit.u.region='underwater'; const none=body(g,'none','Typeless',[]);g.board[0][0].site=null;
  const trinket=art(g,'Sword',null);await execute(g,r=>chooseValue(r,'wyvern'),()=>cast(g,'The Flood','THE_FLOOD'));
  expect(dragon.u.region).toBe('surface');expect([bone.u.region,caravan.u.region,none.u.region,spirit.u.region,trinket.region]).toEqual(Array(5).fill('underwater'));
  expect(g.board[0][0].site).toBeNull();g.board[0][0].site={id:'late',name:'Dry Site',type:'Site',controller:1,isWater:false,elements:[]};
  expect(isSiteWater(g,g.board[0][0].site,0,0)).toBe(true);
 });
 it('allows choosing Azuridge alone and saves none of the other typed minions',async()=>{
  const g=world(),caravan=body(g,'all','Azuridge Caravan',['Mortal']);(caravan.u as any)._allMinionTypes=true;const beast=body(g,'wolf','Wolf',['Beast']),angel=body(g,'angel','Angel',['Angel']);
  await execute(g,r=>chooseValue(r,'all'),()=>cast(g,'The Flood','THE_FLOOD'));expect([caravan.u.region,beast.u.region,angel.u.region]).toEqual(['surface','underwater','underwater']);
 });
 it.each(['The Flood','Stormy Seas'])('%s detaches a carried artifact when its bearer does not submerge',async(name)=>{
  const g=world(),av=g.avatars[1],site=g.board[av.y][av.x].site!;Object.assign(site,{isWater:true,elements:['Water']});
  const sword=art(g,'carried',1);Object.assign(sword,{carriedBy:av.id,x:av.x,y:av.y,isMonument:false});av.carrying=[sword.id];
  await execute(g,()=>{throw Error('unexpected prompt');},()=>name==='The Flood'?cast(g,name,'THE_FLOOD'):runSpell(g,1,{name,spellCode:'STORMY_SEAS'},{kind:'click',x:av.x,y:av.y,targetRegion:'surface'}));
  expect(av.region).toBe('surface');expect(av.carrying).not.toContain(sword.id);expect(sword).toMatchObject({region:'underwater',carriedBy:null});
 });
 it('Great Drowning replaces real Sites with flooded Rubble, honors Bedrock, handles artifact depth and does not fake damage',()=>{
  const g=world(),a=aura(g,'water','The Great Drowning of Men'),former=g.board[1][1].site!,stone=g.board[1][2].site!;
  Object.assign(stone,{bedrock:true});const doomed=body(g,'drowned');doomed.u.submerge=false;doomed.card.submerge=false;
  const safe=body(g,'safe','Safe',['Mortal'],1,2,1),trinket=art(g,'trinket',null);
  resolveGreatDrowning(g,1,a);expect(g.board[1][1].site).toMatchObject({rubble:true,isWater:true,controller:null});expect(g.board[1][1].site?.id).not.toBe(former.id);
  expect(g.cemetery[1].map(c=>c.id)).toEqual(expect.arrayContaining([former.id,doomed.card.id,'physical-water']));
  expect(g.board[1][2].site).toBe(stone);expect(safe.u.region).toBe('surface');expect(trinket.region).toBe('underwater');
 });
 it.each(['mortal','artifact','drowns'])('Lady summons %s to her exact submerged enemy site and shuffles the original Lady to her physical owner',async(kind)=>{
  const g=world(),lady=body(g,'lady','The Lady of the Lake',['Faerie']);Object.assign(lady.u,{region:'underwater',_ownerPid:2});
  Object.assign(g.board[1][1].site!,{controller:2,elements:['Water'],isWater:true});
  const gift:Card=kind==='artifact'?{kind:'ArtifactCard',name:'Treasure',id:'gift',cost:6}:{...lady.card,id:'gift',name:'Freed Mortal',subTypes:['Mortal'],submerge:kind!=='drowns'};
  g.cemetery[1]=[gift];await execute(g,r=>chooseValue(r,'gift'),()=>handleUnitSummoned(g,1,lady.u,lady.card));
  expect(g.decks[2].spellbook.map(c=>c.id)).toContain('physical-lady');expect(g.handSpells[2]).toHaveLength(0);
  if(kind==='artifact')expect(g.artifacts).toContainEqual(expect.objectContaining({name:'Treasure',region:'underwater',x:1,y:1}));
  else if(kind==='drowns')expect(g.cemetery[1].map(c=>c.id)).toContain('gift');
  else expect(g.board[1][1].units).toContainEqual(expect.objectContaining({name:'Freed Mortal',region:'underwater',player:1}));
 });
 it.each(['The Black Plague','The Great Famine'])('%s chooses between tied minions including subsurface, causes death without damage, then dispels if nothing dies',async(name)=>{
  const g=world(),a=aura(g,'p',name),safe=body(g,'other'),u=body(g,'turtle','Tufted Turtles',['Beast'],2);u.u.region='underwater';
  await execute(g,r=>chooseValue(r,'turtle'),()=>processFamineAndPlague(g,1));
  expect(g.cemetery[2].map(c=>c.id)).toContain('physical-turtle');expect(g.auras).toContain(a);g.board[1][1].units=g.board[1][1].units.filter(t=>t.id!==safe.u.id);
  const doom=body(g,'doom','The Doom of Dilmun');await execute(g,()=>{throw Error('sole candidate');},()=>processFamineAndPlague(g,1));
  expect(g.board[1][1].units).toContain(doom.u);expect(g.auras).not.toContain(a);expect(g.cemetery[1].map(c=>c.id)).toContain('physical-p');
 });
 it('Tactical Move declares both steps first, includes the Avatar and newly available ally without changing movement or tapping',async()=>{
  const g=world(),u=body(g,'first','First'),other=body(g,'future','Future',['Mortal'],2,0,1);let n=0;
  await execute(g,r=>{
   if(r.kind!=='single')throw Error();
   if(n===0){expect(r.options.some(o=>o.value===g.avatars[1].id)).toBe(true);chooseValue(r,'first');}
   if(n===1)chooseValue(r,'2,1,surface');
   if(n===2){expect([u.u.x,u.u.y]).toEqual([1,1]);other.u.player=1;chooseValue(r,'3,1,surface');}
   if(n===3){expect([u.u.x,u.u.y]).toEqual([3,1]);expect(r.options.some(o=>o.value==='future')).toBe(true);chooseValue(r,'done');}
   n++;
  },()=>cast(g,'Tactical Move','TACTICAL_MOVE'));
  expect(n).toBe(4);expect(u.u.tapped).toBe(false);expect(u.u.movementPlus??0).toBe(0);
 });
 it('Sylvan Splendor rewards the casting player for a cast, not an effect summon or an opposing cast',async()=>{
  const g=world();aura(g,'splendor','Sylvan Splendor');g.decks[1].spellbook=[body(g,'drawn','Drawn').card];
  for(const [id,p,cast] of [['a',1,false],['b',2,true],['c',1,true]] as const){
   const {u,card}=body(g,id,id,['Beast'],p);Object.assign(u,{_spellWasCast:cast});
   await execute(g,()=>{throw Error('unexpected choice');},()=>handleUnitSummoned(g,p,u,card));
   expect(g.handSpells[1]).toHaveLength(id==='c'?1:0);
  }
 });
 it('Sugarplum Pixies may choose a ready ally; silence suppresses the trigger and the choice does not reset other actions',async()=>{
  const g=world(),pixie=body(g,'pixie','Sugarplum Pixies'),ready=body(g,'ready'),tapped=body(g,'tapped');tapped.u.tapped=true;ready.u.interactedThisTurn=true;
  await execute(g,r=>chooseValue(r,'ready'),()=>processSugarplumPixiesAtEndOfTurn(g,1));expect(tapped.u.tapped).toBe(true);expect(ready.u.interactedThisTurn).toBe(true);
  (g as any)._tempSilencedUnits={[pixie.u.id]:g.turnNumber};await execute(g,()=>{throw Error('silenced');},()=>processSugarplumPixiesAtEndOfTurn(g,1));
 });
 it('Survivors of Serava sees an enemy Avatar as an enemy; a different region does not count',()=>{
  const g=world(),av=g.avatars[2],{u}=body(g,'serava','Survivors of Serava',['Mortal'],1,av.x,av.y);
  processSurvivorsOfSeravaAtEndOfTurn(g,1);expect(u.stealth??false).toBe(false);
  u.region='underwater';processSurvivorsOfSeravaAtEndOfTurn(g,1);expect(u.stealth).toBe(true);
 });
 it.each([true,false])('Stinging Kelp chooses a connected site (occupied=%s), and stings submerged and surface minions simultaneously',async(occupied)=>{
  const g=world();for(const [x,y] of [[0,0],[1,0],[2,0],[3,1]])Object.assign(g.board[y][x].site!,{elements:['Water'],isWater:true});g.board[0][0].site!.name='Stinging Kelp';
  const u=body(g,'below','Below',['Beast'],2,2,0),v=body(g,'above','Above',['Mortal'],1,2,0);u.u.region='underwater';
  await execute(g,r=>{if(r.kind!=='single')throw Error();expect(r.options).toHaveLength(3);chooseValue(r,g.board[0][occupied?2:1].site!.id);},()=>resolveStingingKelp(g,1,0,0));
  expect(u.u.damage??0).toBe(occupied?1:0);expect(v.u.damage??0).toBe(occupied?1:0);
 });
 it('Stygian Archers distinguish enemy token kills, friendly kills, and a silenced archer',()=>{
  const g=world(),archer=body(g,'archers','Stygian Archers'),friend=body(g,'friendly'),enemy=body(g,'token','Enemy token',[],2);delete (enemy.u as any)._srcCard;
  const count=()=>g.board[1][1].units.filter(u=>u.name==='Skeleton').length;
  killUnitDirect(g,friend.u,{sourceUnit:archer.u});expect(count()).toBe(0);killUnitDirect(g,enemy.u,{sourceUnit:archer.u});expect(count()).toBe(1);
  (g as any)._tempSilencedUnits={[archer.u.id]:g.turnNumber};killUnitDirect(g,body(g,'third','Third',[],2).u,{sourceUnit:archer.u});expect(count()).toBe(1);
 });
 it('Swindler Troupe can choose a different ally here and may not skip a mandatory choice',async()=>{
  const g=world(),s=body(g,'troupe','Swindler Troupe'),a=body(g,'a'),b=body(g,'b');await execute(g,r=>{
   if(r.kind!=='single')throw Error();expect(r.allowCancel).toBe(false);expect(r.options.map(o=>o.value)).not.toContain(s.u.id);chooseValue(r,a.u.id);
  },()=>handleUnitSummoned(g,1,s.u,s.card));expect(a.u.stealth).toBe(true);expect(b.u.stealth??false).toBe(false);
 });
 it('Town Priest targets an adjacent Evil minion, not a stealthed enemy, returning the actual physical card',async()=>{
  const g=world(),p=body(g,'priest','Town Priest'),enemy=body(g,'ward','Warded evil',['Monster'],2,2,1),stealth=body(g,'hidden','Hidden evil',['Monster'],2,1,2);
  stealth.u.stealth=true;Object.assign(stealth.u,{_stealthGranted:true});grantWard(enemy.u,1);
  // Evil minions cannot have Ward, so a legal unwarded enemy returns normally.
  await execute(g,r=>chooseValue(r,'ward'),()=>handleUnitSummoned(g,1,p.u,p.card));expect(g.handSpells[2].map(c=>c.id)).toContain(enemy.card.id);expect(g.board[2][1].units).toContain(stealth.u);
 });
 it('The Immortal Throne counts a played site as zero and lets its player draw from the Atlas',async()=>{
  const g=world(),t=art(g,'throne',1);t.name='The Immortal Throne';g.decks[2].atlas=[{id:'choice',name:'Stream',kind:'Site',elements:['Water']}];
  const played:Card={id:'played',kind:'Site',name:'Steppe',elements:['Earth']};await execute(g,r=>{if(r.kind!=='single')throw Error();r.resolve(1);},()=>handleCardPlayed(g,2,played));
  expect((t as any)._immortalLevel).toBe(1);expect(g.handAtlas[2].map(c=>c.id)).toContain('choice');
 });
 it.each(['Tufted Turtles','Mortal'])('Manor heals only for the full packet on the chosen target (%s)',name=>{
  const g=world(),m=g.board[1][1].site!;m.name='The Manor at Daperyll Hill';g.avatars[1].life=10;for(const c of g.board[0])c.site!.elements=['Air'];
  const enemy=body(g,'enemy',name,['Beast'],2);expect(resolveManorDrain(g,1,m,enemy.u)).toBe(true);expect(g.avatars[1].life).toBe(name==='Mortal'?13:10);expect(resolveManorDrain(g,1,m,enemy.u)).toBe(false);
 });
 it('Troll Bridge ignores stationary occupants, counts simultaneous enemies, and can strike a lone Avatar',async()=>{
   const g=world(),av=g.avatars[2],site=g.board[av.y][av.x].site!,pair=body(g,'other','Other',['Mortal'],2,av.x,av.y);site.name='Troll Bridge';body(g,'stationary','Friend',[],1,av.x,av.y);
   await maybeTriggerTrollBridge(g,av,[av,pair.u]);expect(av.life).toBe(20);
   await maybeTriggerTrollBridge(g,av,[av]);expect(av.life).toBe(17);
   await maybeTriggerTrollBridge(g,pair.u,[pair.u]);expect(pair.u.damage??0).toBe(0);
 });
 it('Torrid Omphalos sees secondary elements, rejects colorless artifact spells and off-element Magic',()=>{
   const g=world(),a=art(g,'omphalos',1);a.name='Torrid Omphalos';
   const spell={kind:'Spell' as const,id:'s',name:'Test magic',element:'Water' as const,cost:3,threshold:{Water:1,Fire:1}};
   expect(omphalosCanCastCard(a,spell)).toBe(true);expect(omphalosCanCastCard(a,{...spell,threshold:{Water:1}})).toBe(false);
   expect(omphalosCanCastCard(a,{kind:'ArtifactCard',name:'Sword',id:'artifact',cost:2})).toBe(false);
 });
 it('Round Table welcomes knights by name and offers the actual summoner an Atlas draw; Tournament Grounds is cast-only',async()=>{
   const g=world(),table=art(g,'table',1);table.name='The Round Table';g.board[1][1].site!.name='Tournament Grounds';g.board[1][1].site!.controller=2;
   const {u,card}=body(g,'knight','Penitent Knight');card.text='No knightly line of rules is required.';
   g.decks[1].atlas=[{id:'newsite',name:'Stream',kind:'Site',elements:['Water']}];
   expect(canSummonHere(g,1,1,1,'surface',card,{casting:true})).toBe(true);expect(canSummonHere(g,1,1,1,'surface',card)).toBe(false);
   expect(canSummonHere(g,1,1,1,'surface',{...card,name:'Peasant',text:'Give a Knight +1 power.'},{casting:true})).toBe(false);
   await execute(g,r=>{if(r.kind!=='single')throw Error();r.resolve(1);},()=>handleUnitSummoned(g,1,u,card));expect(g.handAtlas[1].map(c=>c.id)).toContain('newsite');
 });
 it('The Rack cannot stretch into a void, enters the selected site without moving, deals life loss, and translates an existing footprint',async()=>{
   const g=world(),av=g.avatars[2],source=body(g,'bearer','Bearer').u,rack=art(g,'rack',1);rack.name='The Rack';rack.isMonument=false;rack.carriedBy=source.id;source.carrying=[rack.id];
   const x=av.x,y=av.y;g.board[y][x+1].site=null;g.board[y][x-1].site!.name='Troll Bridge';
   await execute(g,r=>{if(r.kind!=='single')throw Error();expect(r.options.map(o=>o.value)).not.toContain((x+1)+','+y);chooseValue(r,(x-1)+','+y);},()=>triggerRackStretch(g,source,av));
   expect([av.x,av.y,av.life]).toEqual([x,y,15]);expect(g.board[y][x-1].units).toContain(av);
   expect(moveUnitTo(g,av,x,y+1,'surface')).toBe(true);expect(g.board[y+1][x-1].units).toContain(av);expect(g.board[y][x-1].units).not.toContain(av);
 });
 it.each([false,true])('losing the last Globe lets the Avatar choose the nearest legal full footprint or, only if forced, shrink (forced=%s)',async(shrink)=>{
   const g=world(),av=g.avatars[1],y=av.y;g.board[y][av.x].units=g.board[y][av.x].units.filter(u=>u.id!==av.id);
   const footprint=[{x:0,y,region:'surface'},{x:4,y,region:'surface'}];Object.assign(av,{x:0,_rackTiles:footprint,_multiTileLocations:footprint});g.board[y][0].units.push(av);g.board[y][4].units.push(av);
   if(shrink)g.board.forEach((r,yy)=>r.forEach((c,xx)=>{if(yy!==y||![0,4].includes(xx))c.site=null;}));
   const globe=art(g,'globe',1);globe.name='Magellan Globe';let choices=0;
   await execute(g,r=>{if(r.kind!=='single')throw Error();choices++;expect(r.options).toHaveLength(2);const result=r.options.find(o=>String(o.value).includes('4,'));expect(result).toBeDefined();r.resolve(result!.value);},()=>destroyArtifact(g,globe));
   expect((av as any)._rackTiles).toHaveLength(shrink?1:2);
   if(!shrink){expect(choices).toBe(1);expect(g.board[y][4].units).toContain(av);expect(g.board[y][0].units).not.toContain(av);}
 });
});
