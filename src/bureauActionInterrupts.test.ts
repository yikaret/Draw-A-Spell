import {expect,it} from 'vitest';
import {activateBarrowWight,activateFowlBones,activateZombieBruiser,activateClairvoyant,activateBookBurnersOrSkulls,activateCorpseCatapult,
  activateRemainingMinionAbility,availableMana,castRasputinAbilityFromCemetery,moveUnitTo,settleTriggeredWork,prepareDeathspeaker,playUnitFromHand,
  prepareRelicCollectionCast,resolvePendingPlayOnCell,startGameForTest,withModalQueueForTest,type Artifact,type Card,type Game,type Token} from './App';
const body=(name:string,id=name):Extract<Card,{kind:'Unit'}>=>({id,name,kind:'Unit',cost:2,power:3,threshold:{},element:'Fire',spellcaster:undefined});
const magic=(name:string,id=name):Extract<Card,{kind:'Spell'}>=>({id,name,kind:'Spell',cost:1,threshold:{},element:'Fire'});
function game(){
 const av:Extract<Card,{kind:'Avatar'}>={id:'A',name:'Sorcerer',kind:'Avatar',code:'SORCERER',life:20,power:1,element:'Fire'};
 const g=startGameForTest({avatars:{1:{card:av},2:{card:{...av,id:'B'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.phase='Main';g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 g.board.forEach((r,y)=>r.forEach((c,x)=>{c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',isWater:false,elements:['Fire'],controller:1};}));
 return g;
}
const bureau=(g:Game,on:boolean)=>{g.board[0][0].site!.name=on?'Bureau of Occult Control':'Plain';};
function add(g:Game,name:string,more:Partial<Token>={}):Token{
 const u:Token={id:name,name,kind:'Token',element:'Fire',player:1,x:2,y:1,region:'surface',tapped:false,carrying:[],power:8,...more};g.board[u.y][u.x].units.push(u);return u;
}
function relic(g:Game,name:string,u?:Token):Artifact{
 const a:Artifact={id:name,name,kind:'Artifact',owner:1,player:1,x:u?.x??1,y:u?.y??1,region:'surface',carriedBy:u?.id??null};g.artifacts.push(a);u?.carrying.push(name);return a;
}
const taxes=(g:Game)=>g.log.filter(l=>l.includes('Bureau of Occult Control taxes access')).length;
const remove=(g:Game,u:Token)=>{g.board[u.y][u.x].units=g.board[u.y][u.x].units.filter(v=>v.id!==u.id);};
const summons=[['Barrow Wight',2,activateBarrowWight],['Fowl Bones',1,activateFowlBones],['Zombie Bruiser',4,activateZombieBruiser]] as const;
for(const [name,cost,use] of summons)it.each(['appears','vanishes','source gone'] as const)(name+': %s while choosing the physical cemetery copy',async change=>{
 const g=game(),sk=add(g,'Skeleton Token'),first=body(name,'a'),second=body(name,'b');g.cemetery[1]=[first,second];bureau(g,change==='vanishes');
 const before=availableMana(g,1);let seen=false;
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);seen=true;bureau(g,change!=='vanishes');if(change==='source gone')remove(g,sk);m.resolve(second.id);},async()=>{
   expect(await use(g,1,sk.id)).toBe(change!=='source gone');
 });
 expect(seen).toBe(true);expect(taxes(g)).toBe(change==='appears'?1:0);
 expect(g.cemetery[1].includes(second)).toBe(change==='source gone');
 expect(availableMana(g,1)).toBe(before-(change==='source gone'?0:cost+(change==='appears'?2:0)));
 if(change!=='source gone'){expect(g.board[1][2].units.some(u=>u.id===sk.id)).toBe(false);expect(g.board[1][2].units.find(u=>u.name===name)).toMatchObject({_srcCard:{id:'b'}});}
});
for(const name of ['Book Burners','Pile of Skulls'] as const)it.each(['appears','vanishes','cancel','stale'])(name+': legal declaration rechecks source and exclusive zone after %s',async change=>{
 const g=game(),s=name==='Book Burners'?add(g,name):relic(g,name),c=magic('Zap'),other=magic('Twist');
 g.cemetery[2]=[c,other];bureau(g,change!=='appears');const before=availableMana(g,1);
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(availableMana(g,1)).toBe(before);bureau(g,change!=='vanishes');
   if(change==='stale')g.cemetery[2].splice(0,1);m.resolve(change==='cancel'?null:0);
 },async()=>{expect(await activateBookBurnersOrSkulls(g,1,s.id,name)).toBe(['appears','vanishes'].includes(change));});
 expect(taxes(g)).toBe(change==='appears'?1:0);expect(g.banished[2].some(card=>card.id===c.id)).toBe(['appears','vanishes'].includes(change));
});
it('Clairvoyant commits before its private top-card decision; a new Bureau cannot charge again or undo the banishment',async()=>{
 const g=game(),u=add(g,'Clairvoyant'),dead=body('Corpse'),a=magic('A'),b=magic('B');
 g.cemetery[1]=[dead,body('other')];g.decks[1].spellbook=[a,b];const mana=availableMana(g,1);
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);
   if(m.title==='Clairvoyant'){bureau(g,true);m.resolve(dead.id);}
   else{expect(taxes(g)).toBe(1);expect(g.banished[1]).toContainEqual(dead);bureau(g,false);m.resolve('bottom');}
 },()=>activateClairvoyant(g,1,u.id));
 expect(g.decks[1].spellbook).toEqual([b,a]);expect(availableMana(g,1)).toBe(mana-2);
});
for(const stale of [false,true])it('Corpse Catapult checks the last board/zone state before both taps (stale='+stale+')',async()=>{
 const g=game(),u=add(g,'Operator'),v=add(g,'Helper'),art=relic(g,'Corpse Catapult',u),c=body('Rival');g.cemetery[2]=[c];
 const mana=availableMana(g,1);
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);bureau(g,true);if(stale)g.cemetery[2]=[];m.resolve('2,1');},()=>activateCorpseCatapult(g,1,u.id,art.id));
 expect(u.tapped).toBe(!stale);expect(v.tapped).toBe(!stale);expect(taxes(g)).toBe(stale?0:1);expect(availableMana(g,1)).toBe(mana-(stale?0:2));
});
it.each([false,true])('Stiff-pitch Witch revalidates the banish cost after board targeting (stale=%s)',async stale=>{
 const g=game(),u=add(g,'Stiff-pitch Witch'),dead=body('Rival');g.cemetery[2]=[dead];const mana=availableMana(g,1);
 const choose=async(_p:unknown,params:any)=>{bureau(g,true);if(stale)g.cemetery[2]=[];return params.options[0].value;};
 expect(await activateRemainingMinionAbility(g,1,u.id,{deadCardId:dead.id},choose)).toBe(!stale);
 expect(u.tapped).toBe(!stale);expect(taxes(g)).toBe(stale?0:1);expect(availableMana(g,1)).toBe(mana-(stale?0:2));
});
it.each([true,false])('Ghost Ship takes permission when its trigger is accepted, not when its Spirit is finally selected (Bureau initially %s)',async initial=>{
 const g=game(),u=add(g,'Ghost Ship',{x:1,y:1,region:'void',voidwalk:true}),c={...body('Spirit','one'),subTypes:['Spirit']},d={...c,id:'two'};g.board[1][1].site=null;g.cemetery[2]=[c,d];bureau(g,initial);
 let picked=false;await withModalQueueForTest(m=>{if(m.kind==='confirm')m.resolve(true);else if(m.kind==='single'){expect(taxes(g)).toBe(+initial);bureau(g,!initial);picked=true;m.resolve(d.id);}else throw Error(m.title);},
   ()=>settleTriggeredWork(g,()=>{expect(moveUnitTo(g,u,2,1,'surface')).toBe(true);}));
 expect(picked).toBe(true);expect(g.cemetery[2]).toEqual([c]);expect(taxes(g)).toBe(+initial);
 expect(g.board[u.y][u.x].units.find(v=>v.name==='Spirit')).toMatchObject({_srcCard:{id:d.id},_ownerPid:2});
});
it.each(['entry','access'] as const)('Ghost Ship crosses from void to a site; declining %s leaves mana and both the Spirit and the ship in their proper zones',async decline=>{
 const g=game(),ship=add(g,'Ghost Ship',{x:1,y:1,region:'void',voidwalk:true});
 g.board[1][1].site=null;bureau(g,true);const dead={...body('Rival Spirit','rival'),subTypes:['Spirit']};
 g.cemetery[2]=[dead];const mana=availableMana(g,1),prompts:string[]=[];
 await withModalQueueForTest(m=>{
   if(m.kind!=='confirm')throw Error(m.title);
   prompts.push(m.title);m.resolve(m.title==='Ghost Ship' && decline==='access');
 },async()=>{
   await settleTriggeredWork(g,()=>{expect(moveUnitTo(g,ship,2,1,'surface')).toBe(true);});
   expect(g.board[1][2].units).toContain(ship);
   // Entering the next site from another site is not a second Ghost Ship trigger.
   await settleTriggeredWork(g,()=>{expect(moveUnitTo(g,ship,3,1,'surface')).toBe(true);});
 });
 expect(prompts).toEqual(decline==='entry'?['Ghost Ship']:['Ghost Ship','Bureau of Occult Control']);
 expect(taxes(g)).toBe(0);expect(availableMana(g,1)).toBe(mana);expect(g.cemetery[2]).toEqual([dead]);
 expect(g.board.flat().flatMap(c=>c.units).some(u=>u.name===dead.name)).toBe(false);
});
it.each([true,false])('Grigori Rasputin rechecks cost when the banishment choice returns (Bureau arrives %s)',async arrives=>{
 const g=game(),ally=add(g,'Evil Ally',{subTypes:['Demon']}),c={...body('Grigori Rasputin'),threshold:{Fire:2},spellcaster:true};
 g.cemetery[1]=[c];bureau(g,!arrives);const mana=availableMana(g,1);
 expect(await castRasputinAbilityFromCemetery(g,1,c.id,async()=>{bureau(g,arrives);return ally.id as any;})).toBe(true);
 expect(taxes(g)).toBe(+arrives);expect(availableMana(g,1)).toBe(mana-c.cost-2*(+arrives));expect(g.cemetery[1]).toEqual([]);
});
it.each([true,false])('Deathspeaker settles access on legal placement and before its summoned Genesis choice (Bureau arrives %s)',async arrives=>{
 const g=game();g.avatars[1].name='Deathspeaker';const c={...body('Archangel Raphael'),power:6};g.cemetery[2]=[c];
 bureau(g,!arrives);const mana=availableMana(g,1);let genesis=false;
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);
   if(m.title==='Deathspeaker')m.resolve(c.id);
   else{genesis=true;expect(taxes(g)).toBe(+arrives);bureau(g,!arrives);m.resolve('ward:2');}
 },async()=>{await prepareDeathspeaker(g,1);bureau(g,arrives);await playUnitFromHand(g,1,1,1,'surface');});
 expect(genesis).toBe(true);expect(g.banished[2]).toContainEqual(c);expect(taxes(g)).toBe(+arrives);expect(availableMana(g,1)).toBe(mana-c.cost-2*(+arrives));
});
const relics=['Silver Bullet','Toolbox','The Malleus Maleficarum'] as const;
for(const name of relics)it.each(['cancel','stale','interrupted','no fee'])(name+' authorizes the physical Magic once before Sturmgeist (%s)',async mode=>{
 const g=game(),u=add(g,'Fragile Bearer',{power:1}),gear=relic(g,name,u),foe=g.avatars[2];
 const mz=name==='The Malleus Maleficarum',spell={...magic(mz?'Zap!':'Font of Life'),text:mz?'Deal 1 damage to target unit.':'Draw the blessing of nearby Water sites.',rarity:name==='Silver Bullet'?'Exceptional' as const:'Ordinary' as const};
 g.decks[1].collection=[spell];add(g,'Sturmgeist',{player:2,power:3,airborne:true,x:3,y:2});
 bureau(g,mode==='no fee');const mana=availableMana(g,1);let selected=false;
 await withModalQueueForTest(m=>{
   if(m.kind==='single'&&m.title===name){
     if(!selected){selected=true;bureau(g,mode!=='no fee');if(mode==='stale')g.decks[1].collection=[];m.resolve(mode==='cancel'?null:spell.id);}
     else m.resolve(foe.id);
   }else if(m.kind==='confirm')m.resolve(true);
   else if(m.kind==='single')m.resolve(m.options[0].value);else throw Error(m.title);
 },async()=>{await prepareRelicCollectionCast(g,1,u.id,gear.id);
   if((g as any)._pendingPlay)await resolvePendingPlayOnCell(g,foe.x,foe.y);
 });
 expect(selected).toBe(true);
 if(mode==='cancel'||mode==='stale'){
   expect(taxes(g)).toBe(0);expect(availableMana(g,1)).toBe(mana);expect(g.artifacts).toContain(gear);expect(u.tapped).toBe(false);return;
 }
 expect(taxes(g),g.log.join(' | ')).toBe(mode==='no fee'?0:1);
 expect(availableMana(g,1),g.log.join(' | ')).toBe(mana-spell.cost-(mode==='no fee'?0:2));
 expect(g.decks[1].collection).toEqual([]);expect(g.cemetery[1].filter(c=>c.id===spell.id)).toHaveLength(1);
 expect(g.board[1][2].units).not.toContain(u);expect(g.log.some(l=>/resolves without effect/.test(l))).toBe(true);
 if(!mz)expect(g.artifacts).not.toContain(gear);
});
it('Rasputin pays before Enchantress actually interrupts the minion cast; losing the ally there does not refund the fee',async()=>{
 const g=game();g.avatars[1].name='Enchantress';const ally=add(g,'Demon',{subTypes:['Demon']}),c={...body('Grigori Rasputin'),spellcaster:true};
 g.cemetery[1]=[c];bureau(g,true);const mana=availableMana(g,1);
 g.auras.push({id:'aura',kind:'Aura',name:'Consecrated Ground',player:1,element:'Earth',cost:1,threshold:{},shape:'single',anchor:{x:1,y:1}});
 let observed=false;
 await withModalQueueForTest(m=>{
   if(m.kind==='single'&&m.title===c.name)m.resolve(ally.id);
   else if(m.kind==='confirm'&&m.title==='Enchantress'){
     observed=true;expect(g.cemetery[1]).toEqual([]);expect(availableMana(g,1)).toBe(mana-c.cost-2);
     bureau(g,false);remove(g,ally);m.resolve(false);
   }else throw Error(m.title);
 },()=>castRasputinAbilityFromCemetery(g,1,c.id));
 expect(observed).toBe(true);expect(g.cemetery[1]).toEqual([c]);expect(taxes(g)).toBe(1);
 expect(g.board.flat().flatMap(c=>c.units).some(x=>x.name==='Grigori Rasputin')).toBe(false);
});
it('Malleus targets the enemy Spellcaster on a shared tile, not the non-spellcaster in front of them',async()=>{
 const g=game(),u=add(g,'Bearer'),a=relic(g,'The Malleus Maleficarum',u);
 const other=add(g,'Non-spellcaster',{player:2,x:2,y:2}),mage=add(g,'Spellcaster',{player:2,x:2,y:2,spellcaster:true});
 const spell={...magic('Zap!'),text:'Deal 1 damage to target unit.'};g.decks[1].collection=[spell];bureau(g,true);
 await withModalQueueForTest(m=>{
   if(m.kind==='confirm')m.resolve(true);
   else if(m.kind==='single'&&m.title===a.name)m.resolve(m.options.some(o=>o.value===spell.id)?spell.id:mage.id);
   else if(m.kind==='single')m.resolve(m.options[0].value);else throw Error(m.title);
 },()=>prepareRelicCollectionCast(g,1,u.id,a.id));
 expect(mage.damage).toBe(1);expect(other.damage??0).toBe(0);expect(taxes(g)).toBe(1);
});
it.each(['Unit','AuraCard','ArtifactCard'] as const)('Toolbox stages a physical Ordinary %s and pays once before it enters',async kind=>{
 const g=game(),u=add(g,'Bearer'),a=relic(g,'Toolbox',u);
 const c:Card=kind==='Unit'?{...body('Foot Soldier'),rarity:'Ordinary'}:kind==='AuraCard'?
 {id:'aura',name:'Wall of Air',kind,cost:2,threshold:{},element:'Air',rarity:'Ordinary'}:{id:'artifact',name:'Blade of Thorns',kind,cost:2,rarity:'Ordinary'};
 g.decks[1].collection=[c];const mana=availableMana(g,1);
 await withModalQueueForTest(m=>{if(m.kind==='single')m.resolve(m.title==='Toolbox'?c.id:m.options[0].value);else if(m.kind==='confirm')m.resolve(true);else throw Error(m.title);},async()=>{
   expect(await prepareRelicCollectionCast(g,1,u.id,a.id)).toBe(true);expect(g.decks[1].collection).toEqual([c]);expect(g.artifacts).toContain(a);bureau(g,true);
   if(kind==='Unit')await playUnitFromHand(g,1,1,1,'surface');else await resolvePendingPlayOnCell(g,1,1);
 });
 expect(availableMana(g,1),g.log.join(' | ')).toBe(mana-4);expect(taxes(g)).toBe(1);
 expect(g.decks[1].collection).toEqual([]);expect(g.artifacts).not.toContain(a);
 expect([...g.artifacts,...g.auras,...g.board.flat().flatMap(cell=>cell.units)].some(v=>v.name===c.name)).toBe(true);
});
it.each(['Silver Bullet','Toolbox'])('%s can be intentionally sacrificed without casting: no collection access or Bureau fee',async name=>{
 const g=game(),u=add(g,'Bearer'),a=relic(g,name,u);g.decks[1].collection=[];bureau(g,true);
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);m.resolve('skip-cast');},()=>prepareRelicCollectionCast(g,1,u.id,a.id));
 expect(taxes(g)).toBe(0);expect(g.artifacts).not.toContain(a);expect(u.tapped).toBe(name==='Silver Bullet');
});
it('the sacrificed Toolbox remains until the spell resolves; a held Enchantress interrupt sees its physical collection card already declared',async()=>{
 const g=game();g.avatars[1].name='Enchantress';const u=add(g,'Bearer'),a=relic(g,'Toolbox',u),c={...body('Foot Soldier'),rarity:'Ordinary' as const};
 g.decks[1].collection=[c];bureau(g,true);g.auras.push({id:'A',kind:'Aura',name:'Test aura',player:1,element:'Earth',cost:1,threshold:{},shape:'single',anchor:{x:1,y:1}});
 let hook=false;await withModalQueueForTest(m=>{
   if(m.kind==='single')m.resolve(c.id);else if(m.kind==='confirm'&&m.title==='Enchantress'){
     hook=true;expect(taxes(g)).toBe(1);expect(g.decks[1].collection).toEqual([]);expect(g.artifacts).toContain(a);
     expect(g.board[1][1].units.some(u=>u.name==='Foot Soldier')).toBe(false);bureau(g,false);m.resolve(false);
   }else if(m.kind==='confirm')m.resolve(true);else throw Error(m.title);
 },async()=>{await prepareRelicCollectionCast(g,1,u.id,a.id);await playUnitFromHand(g,1,1,1,'surface');});
 expect(hook).toBe(true);expect(taxes(g)).toBe(1);expect(g.artifacts).not.toContain(a);expect(g.board[1][1].units.some(u=>u.name===c.name)).toBe(true);
});
