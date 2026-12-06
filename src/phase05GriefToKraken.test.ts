import {describe,it,expect} from 'vitest';
import {runSpell} from './abilities/spells';
import {activateBookOfDead,castRasputinAbilityFromCemetery,mapRowToCard,playUnitFromHand,processDiscordStartChoices,refreshUnitArtifactPassives,unitCanCastElement} from './App';
import {activateElderRuins,activateGrossePoltergeist,activateRiderAction,availableMana,beginTurnForTest,canSummonHere,damageUnit,grantWard,handleUnitSummoned,killUnitDirect,modifiedCostFor,moveUnitTo,neighborsFor,processGriefLarvaeAtEndOfTurn,processGuileSirensAtTurnStart,resolveMoveAndAttack,runPlacedSiteGenesisForTest,settleTriggeredWork,startGameForTest,strikeDamagePlus,unitAbilityValueNow,unitIsSilenced,withLiveGameProviderForTest,withModalQueueForTest,type Artifact,type Card,type Game,type PlayerId,type Token} from './App';
type U=Extract<Card,{kind:'Unit'}>;type Q=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const card=(id:string,name=id,power=1):U=>({id,kind:'Unit',name,cost:3,threshold:{},element:'Earth',power,spellcaster:false});
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',life:20,power:1,element:'Water'});
function world(){
 const g=startGameForTest({avatars:{1:{card:av('A')},2:{card:av('B')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=3;g.phase='Main';g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:'s'+x+y,name:'Valley',type:'Site',elements:['Water','Earth'],controller:1,isWater:true};
 return g;
}
function man(g:Game,name:string,x:number,y:number,player:PlayerId=1,power=2,attr:Partial<Token>={}){
 const src=card('card-'+name,name,power);
 const t:Token={id:'t-'+name,name,kind:'Token',x,y,player,region:'surface',tapped:false,damage:0,element:'Earth',carrying:[],power,...attr};
 Object.assign(t,{_srcCard:src});g.board[y][x].units.push(t);return t;
}
function art(g:Game,name:string,x:number,y:number,props:Partial<Artifact>={},id=name){
 const a:Artifact={id,name,x,y,kind:'Artifact',player:1,owner:1,region:'surface',cost:1,...props};
 Object.assign(a,{_srcCard:{id:'card-'+id,kind:'ArtifactCard',name,cost:a.cost}});g.artifacts.push(a);if(!a.carriedBy)g.board[y][x].artifacts.push(a);return a;
}
const act=(g:Game,fn:()=>unknown,choice:(q:Q)=>void=()=>{throw Error('unexpected dialog');})=>
 withLiveGameProviderForTest(()=>g,()=>withModalQueueForTest(choice,()=>settleTriggeredWork(g,fn)));
const silenced=(u:Token)=>Object.assign(u,{_geometrySilenced:true});
describe('Phase 5: movement, damage and casting checks',()=>{
 it.each(['active','silent','disabled'] as const)('Grief Larvae deals site damage only from an active end-step source: %s',mode=>{
   const g=world(),u=man(g,'Grief Larvae',1,1,1,2,{burrowing:true,region:'underground'});g.board[1][1].site!.isWater=false;
   if(mode==='silent')silenced(u);if(mode==='disabled')Object.assign(u,{_swallowedBy:'frog'});
   processGriefLarvaeAtEndOfTurn(g,2);expect(g.avatars[1].life).toBe(20);processGriefLarvaeAtEndOfTurn(g,1);
   expect(g.avatars[1].life).toBe(mode==='active'?19:20);
 });
 it.each(['legal','other region','Ward'] as const)('Grievous Insult uses the chosen non-Spellcaster and its own independent draw: %s',async mode=>{
   const g=world(),src=man(g,'Mortal',0,0),t=man(g,'Target',1,0,2,4,{region:mode==='other region'?'underwater':'surface'});
   if(mode==='Ward')grantWard(t,1,g);g.decks[1].spellbook=[card('drawn')];g.viewRegion=t.region;
   const success=await act(g,()=>runSpell(g,1,{name:'Grievous Insult'},{kind:'click',x:1,y:0,casterId:src.id,targetRegion:t.region}));
   expect(success).toBe(mode!=='other region');expect(t.tapped).toBe(mode==='legal');expect(unitIsSilenced(g,t)).toBe(mode==='legal');
   expect(g.handSpells[1].map(c=>c.id)).toEqual(mode==='other region'?[]:['drawn']);expect(t.interactedThisTurn).not.toBe(true);
 });
 it.each(['normal','immobile','vanished'] as const)('Harpyon Urge flies a stronger Avatar to a weaker allied minion and strikes only on arrival: %s',async mode=>{
   const g=world(),a=g.avatars[1];a.power=3;const t=man(g,'Weaker ally',1,1,1,2);
   if(mode==='immobile')Object.assign(a,{_realmEaterImmobile:true});if(mode==='vanished')g.board[1][1].units=[];
   await act(g,()=>runSpell(g,1,{name:'Harpyon Urge'},{kind:'click',x:1,y:1,declaredUnitTargets:[t.id,a.id]}),
     q=>{if(q.kind!=='single')throw Error(q.title);expect(q.title).toContain('flight path');q.resolve(q.options[0].value);});
   expect(a.tapped).toBe(false);expect(a.x===1&&a.y===1).toBe(mode==='normal');expect(g.cemetery[1].map(c=>c.id)).toEqual(mode==='normal'?['card-Weaker ally']:[]);
 });
 it('Guardian Angel does not Ward without flight, chooses among equal paths, uses actual intermediate steps',async()=>{
   const g=world(),angel=man(g,'Guardian Angel',0,0,1,4,{airborne:true}),local=man(g,'Nearby',0,0),remote=man(g,'Distant',2,1);
   let path=false;await act(g,()=>handleUnitSummoned(g,1,angel,(angel as any)._srcCard),q=>{
     if(q.kind!=='single')throw Error(q.title);expect(q.title).toContain('flight path');path=true;q.resolve(q.options[0].value);});
   expect(path).toBe(true);expect([angel.x,angel.y]).toEqual([2,1]);expect((remote as any)._ward).toBe(1);expect((local as any)._ward).not.toBe(1);
   const s=world(),angel2=man(s,'Guardian Angel',0,0,1,4,{airborne:true}),local2=man(s,'Local',0,0);
   await act(s,()=>handleUnitSummoned(s,1,angel2,(angel2 as any)._srcCard));expect((local2 as any)._ward).not.toBe(1);
 });
 it('Guile Sirens targets only its regional enemy; a non-airborne diagonal victim chooses one cardinal step, without tapping',async()=>{
   const g=world();man(g,'Guile Sirens',0,0);const t=man(g,'Target',1,1,2),deep=man(g,'Deep',0,1,2,2,{region:'underwater'});
   let step=false;await act(g,()=>processGuileSirensAtTurnStart(g,1),q=>{if(q.kind!=='single')throw Error(q.title);expect(q.title).toContain('step');
     expect(q.options).toHaveLength(2);step=true;q.resolve(q.options[0].value);});
   expect(step).toBe(true);expect(t.x+t.y).toBe(1);expect(t.tapped).toBe(false);expect([deep.x,deep.y,deep.region]).toEqual([0,1,'underwater']);
 });
 it('Haast Eagle shares a real location with exactly one weaker allied minion and does not tap or sicken its rider',async()=>{
   const g=world(),e=man(g,'Haast Eagle',1,1,1,4,{airborne:true}),weak=man(g,'Weaker',1,1),p=man(g,'Equal',1,1,1,4);man(g,'Submerged',1,1,1,1,{region:'underwater'});
   await act(g,()=>activateRiderAction(g,1,e.id,'pickup'),q=>{if(q.kind!=='single')throw Error(q.title);expect(q.options.map(o=>o.value)).toEqual([weak.id]);q.resolve(weak.id);});
   expect((weak as any)._ridingUnitId).toBe(e.id);expect((p as any)._ridingUnitId).toBeUndefined();expect(weak.tapped).toBe(false);expect(weak.summonedThisTurn).not.toBe(true);
   expect(moveUnitTo(g,e,1,2,'surface',{sourceUnit:e})).toBe(true);expect(g.board[2][1].units).toContain(weak);
 });
 it('Grim Guisarme doubles outgoing standalone strikes, not non-strike damage or site attacks; Hand of Glory stacks and neither works while the artifact is silenced',()=>{
   const g=world(),a=man(g,'Bearer',0,0,1,2),v=man(g,'Victim',0,1,2,12);
   art(g,'Grim Guisarme',0,0,{carriedBy:a.id});for(const id of ['1','2'])art(g,'Hand of Glory',0,0,{carriedBy:a.id},id);
   refreshUnitArtifactPassives(g,a);expect(unitCanCastElement(g,a,'Fire',{Fire:1})).toBe(true);expect(unitCanCastElement(g,a,'Air',{Air:1})).toBe(false);
   expect(strikeDamagePlus(g,a)).toBe(4);damageUnit(g,v,2,{sourceUnit:a,isRangedStrike:true});expect(v.damage).toBe(4);
   damageUnit(g,v,1,{sourceUnit:a,isDamage:true});expect(v.damage).toBe(5);
   g.auras.push({id:'acid',kind:'Aura',name:'Acid Rain',cost:0,element:'Water',threshold:{},shape:'single',anchor:{x:0,y:0},player:1,effect:{silenceSitesArtifacts:true}});
   expect(unitCanCastElement(g,a,'Fire',{Fire:1})).toBe(false);
   expect(strikeDamagePlus(g,a)).toBe(2);damageUnit(g,v,1,{sourceUnit:a,isRangedStrike:false});expect(v.damage).toBe(6);
 });
 it('Grösse Poltergeist animates a monument for its real cost; it falls loose where it ended rather than returning home',async()=>{
   const g=world(),p=man(g,'Grösse Poltergeist',1,1),a=art(g,'Zero-cost Monument',1,0,{isMonument:true,cost:0,owner:2,player:2});
   expect(await act(g,()=>activateGrossePoltergeist(g,1,p.id))).toBe(true);const body=g.board[0][1].units.find(u=>u.name===a.name+' Automaton') as Token;
   expect(body.power).toBe(0);expect(body.player).toBe(1);expect(a.owner).toBe(2);expect(a.player).toBe(1);
   expect(moveUnitTo(g,body,2,0,'surface',{sourceUnit:body})).toBe(true);killUnitDirect(g,p);
   expect(g.board[0][2].artifacts.map(o=>o.id)).toContain(a.id);expect(a.carriedBy).toBeNull();expect(a.player).toBe(2);
 });
 it('destroying a possessed Weapon sends precisely its physical card to its owner, not a token or a loose copy',async()=>{
   const g=world(),p=man(g,'Grösse Poltergeist',1,1),a=art(g,'Hand of Glory',1,1,{cost:2,owner:2,player:2});
   await act(g,()=>activateGrossePoltergeist(g,1,p.id));const body=g.board[1][1].units.find(u=>u.name===a.name+' Automaton') as Token;
   expect(strikeDamagePlus(g,body)).toBe(3);killUnitDirect(g,body);
   expect(g.cemetery[2].map(c=>c.id)).toEqual(['card-Hand of Glory']);expect(g.artifacts).not.toContain(a);
 });
 it.each([true,false])('successive Poltergeists share one damaged body; newest leaves first: %s',async newestFirst=>{
   const g=world(),p=man(g,'Grösse Poltergeist',1,1),q=man(g,'Second Geist',1,2,2);q.name=p.name;
   const a=art(g,'Animated Weapon',1,1,{cost:4});await act(g,()=>activateGrossePoltergeist(g,1,p.id));
   const body=g.board[1][1].units.find(u=>u.name==='Animated Weapon Automaton') as Token;body.tapped=true;body.damage=1;
   g.turn=2;await act(g,()=>activateGrossePoltergeist(g,2,q.id));
   expect(body.player).toBe(2);expect(body.damage).toBe(1);expect(body.tapped).toBe(true);
   expect(g.board.flat().flatMap(c=>c.units).filter(u=>u.name===body.name)).toEqual([body]);
   killUnitDirect(g,newestFirst?q:p);expect(body.player).toBe(newestFirst?1:2);
   killUnitDirect(g,newestFirst?p:q);expect(g.board[1][1].artifacts.filter(o=>o.id===a.id)).toHaveLength(1);
   expect(g.board.flat().flatMap(c=>c.units)).not.toContain(body);
 });
 it('Bodach keeps carrying a now-weaker enemy Automaton but does not steal control from the Poltergeist',async()=>{
   const g=world(),p=man(g,'Grösse Poltergeist',1,1),m=man(g,'Bodach Bogeyman',1,0,2,6),a=art(g,'Weapon',1,0,{cost:2,owner:2,player:2,carriedBy:m.id});
   m.carrying.push(a.id);await act(g,()=>activateGrossePoltergeist(g,1,p.id));
   const body=g.board[0][1].units.find(u=>u.name==='Weapon Automaton')!;
   expect(body.player).toBe(1);expect((body as any)._ridingUnitId).toBe(m.id);expect(a.player).toBe(1);
   expect(moveUnitTo(g,m,0,0,'surface',{sourceUnit:m})).toBe(true);expect(g.board[0][0].units).toContain(body);
   killUnitDirect(g,p);expect(a.carriedBy).toBe(m.id);expect(a.player).toBe(2);expect(m.carrying).toContain(a.id);
 });
 it('Guards! includes Rubble and the Avatar square, not void; Gyre Hippogriffs retain their Airborne and Charge keywords',async()=>{
   const g=world(),a=g.avatars[1];g.board[3][1].site!.rubble=true;g.board[2][1].site=null;
   await act(g,()=>runSpell(g,1,{name:'Guards!'},{kind:'immediate'}));
   expect(g.board[a.y][a.x].units.some(u=>u.name==='Foot Soldier')).toBe(true);expect(g.board[3][1].units.some(u=>u.name==='Foot Soldier')).toBe(true);
   expect(g.board[2][1].units.some(u=>u.name==='Foot Soldier')).toBe(false);
   const rule=mapRowToCard({name:'Gyre Hippogriffs',type:'Minion',rulesText:'Airborne, Charge',attack:4,defence:4,element:'Air'});
   if(rule?.kind!=='Unit')throw Error('Catalog mapping failed');
   const gyre=man(g,rule.name,0,0,1,rule.power,{airborne:rule.airborne,charge:rule.charge});
   expect(unitAbilityValueNow(g,gyre,'charge')).toBe(1);expect(neighborsFor(gyre,g).some(p=>p.x===1&&p.y===1)).toBe(true);
 });
 it('Hamlet reduces ordinary cost without granting enemy deployment; Kraken counts one enemy per body, including the surface',()=>{
   const g=world(),c={...card('Ordinary'),rarity:'Ordinary' as const};g.board[0][0].site!.name='Hamlet';g.board[0][0].site!.controller=2;
   expect(canSummonHere(g,1,0,0,'surface',c,{casting:true})).toBe(false);expect(modifiedCostFor(g,1,c,3,{x:0,y:0})).toBe(2);
   expect(modifiedCostFor(g,1,{...c,rarity:'Elite'},3,{x:0,y:0})).toBe(3);
   const e=man(g,'Large',0,0,2,4,{region:'underwater'});Object.assign(e,{_multiTileLocations:[{x:0,y:0,region:'underwater'},{x:0,y:1,region:'underwater'}]});g.board[1][0].units.push(e);
   const kraken={...card('Kraken','Hearkening Kraken'),submerge:true};expect(modifiedCostFor(g,1,kraken,8,{x:1,y:2})).toBe(6);
   expect(canSummonHere(g,1,1,2,'surface',kraken,{casting:true})).toBe(false);
   expect(canSummonHere(g,1,1,2,'underwater',kraken,{casting:true})).toBe(true);
   expect(canSummonHere(g,1,1,2,'surface',kraken)).toBe(true);
 });
 it("Hamlet's Ablaze! on Rubble still destroys only surface minions at its controller's next start",async()=>{
   const g=world(),surface=man(g,'Surface',1,1),deep=man(g,'Submerged',1,1,2,3,{region:'underwater',submerge:true});
   g.board[1][1].site!.rubble=true;g.auras.push({id:'burn',kind:'Aura',name:"Hamlet's Ablaze!",cost:0,player:1,
     element:'Fire',threshold:{},shape:'single',anchor:{x:1,y:1},effect:{}});
   g.turn=2;await act(g,()=>beginTurnForTest(g));expect(g.auras.some(a=>a.id==='burn')).toBe(true);
   g.turn=1;await act(g,()=>beginTurnForTest(g));expect(g.board[1][1].units).not.toContain(surface);expect(g.board[1][1].units).toContain(deep);
   expect(g.auras.some(a=>a.id==='burn')).toBe(false);
 });
 it.each(['Hauntless Head','Headless Haunt'])('%s stays put if the dictated random destination is illegal, not rerolled',async name=>{
   const g=world(),haunt=man(g,name,1,1,1,4,{voidwalk:true});man(g,'Black Cat',1,1,2);
   g.board[1][2].site!.name='Gnome Hollows';let choices=0;
   await act(g,()=>processDiscordStartChoices(g,1),q=>{if(q.kind!=='single'||q.title!=='Black Cat')throw Error(q.title);choices++;q.resolve(1*g.width+2);});
   expect(choices).toBe(1);expect([haunt.x,haunt.y]).toEqual([1,1]);
 });
 it('Harbinger marks three distinct squares in setup and can expend a mark while casting a collected Townsfolk through Troubled Town',async()=>{
   const a=av('harbinger');a.name='Harbinger';const initial=startGameForTest({avatars:{1:{card:a},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
   expect(new Set((initial.avatars[1] as any)._harbingerSquares.map((p:{x:number;y:number})=>p.x+','+p.y)).size).toBe(3);
   const g=world(),t=card('townsfolk','Serava Townsfolk');g.decks[1].collection=[t];g.avatars[1].name='Harbinger';
   (g.avatars[1] as any)._harbingerSquares=[{x:0,y:0}];g.board[0][0].site!.controller=2;g.board[1][1].site!.name='Troubled Town';
   const before=availableMana(g,1);await act(g,()=>runPlacedSiteGenesisForTest(g,1,1,1,{id:'town',name:'Troubled Town',kind:'Site',elements:['Earth']}),q=>{
     if(q.kind!=='single')throw Error(q.title);q.resolve(q.options.find(o=>o.label.includes('Harbinger'))!.value);});
   expect(g.board[0][0].units.some(u=>u.name===t.name)).toBe(true);expect(before-availableMana(g,1)).toBe(2);expect((g.avatars[1] as any)._harbingerCastTurn).toBe(3);
 });
 it('Harbinger can apply its separate casting permission to Elder Ruins without turning a submerged Shoggoth into a surface summon',async()=>{
   const g=world(),victim=man(g,'Offering',1,1),c={...card('shog','Shoggoth'),submerge:true};g.decks[1].collection=[c];
   g.avatars[1].name='Harbinger';(g.avatars[1] as any)._harbingerSquares=[{x:0,y:0}];
   g.board[0][0].site!.controller=2;g.board[1][1].site!.name='Elder Ruins';const before=availableMana(g,1);
   await act(g,()=>activateElderRuins(g,1,1,1),q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(q.options.find(o=>o.label.includes('Harbinger'))!.value);});
   expect(g.cemetery[1].some(o=>o.id===(victim as any)._srcCard.id)).toBe(true);expect(g.decks[1].collection).toEqual([]);
   expect(g.board[0][0].units.find(t=>t.name==='Shoggoth')?.region).toBe('underwater');expect(before-availableMana(g,1)).toBe(2);
 });
 it('Haystack does not shorten Browse, a look rather than a search',async()=>{
   const g=world();g.board[0][0].site!.name='Haystack';g.board[0][0].site!.controller=2;
   g.decks[1].spellbook=Array.from({length:9},(_,i)=>card(String(i)));
   await act(g,()=>runSpell(g,1,{name:'Browse'},{kind:'immediate'}));expect((g as any)._lookX.cards).toHaveLength(7);expect(g.decks[1].spellbook).toHaveLength(2);
 });
 it.each(['Book of the Dead','Grigori Rasputin'])('Harbinger chooses a marked enemy site when casting from the cemetery via %s',async name=>{
   const g=world(),av=g.avatars[1];av.name='Harbinger';(av as any)._harbingerSquares=[{x:0,y:0}];g.board[0][0].site!.controller=2;
   const c=card('revived',name==='Grigori Rasputin'?name:'Dead mortal');g.cemetery[1]=[c];const before=availableMana(g,1);
   const choose=(q:Q)=>{if(q.kind!=='single')throw Error(q.title);
     q.resolve(q.options.find(o=>o.label.startsWith('Harbinger'))?.value??q.options[0].value);};
   if(name==='Grigori Rasputin'){
     const evil=man(g,'Evil ally',1,2,1,2,{subTypes:['Evil']});Object.assign((evil as any)._srcCard,{subTypes:['Evil']});
     expect(await act(g,()=>castRasputinAbilityFromCemetery(g,1,c.id),choose)).toBe(true);
     expect(g.banished[1].some(b=>b.id===(evil as any)._srcCard.id)).toBe(true);
   }else{
     const item=art(g,name,av.x,av.y,{carriedBy:av.id});av.carrying.push(item.id);
     expect(await act(g,()=>activateBookOfDead(g,1,av.id,item.id,false),choose)).toBe(true);
     const raised=g.board[0][0].units.find(u=>u.name===c.name);expect((raised as Token)?.subTypes).toEqual(['Undead']);
   }
   expect(g.cemetery[1]).toEqual([]);expect(g.board[0][0].units.some(u=>u.name===c.name)).toBe(true);
   expect(before-availableMana(g,1)).toBe(2);expect((av as any)._harbingerCastTurn).toBe(3);
 });
 it.each(['marked','normal','cancel'])('ordinary hand casting offers Harbinger before committing; %s',async mode=>{
   const g=world(),av=g.avatars[1],c=card('cast-me','Soldier');g.handSpells[1]=[c];av.name='Harbinger';
   (av as any)._harbingerSquares=[{x:0,y:0}];g.board[0][0].site!.controller=2;const before=availableMana(g,1);
   (g as any)._pendingUnitMode={pid:1,cardId:c.id,source:'hand',region:'surface'};
   await act(g,()=>playUnitFromHand(g,1,1,2,'surface'),q=>{if(q.kind!=='single'||q.title!=='Harbinger')throw Error(q.title);
      q.resolve(mode==='cancel'?null:mode==='normal'?'normal':q.options.find(o=>o.label.startsWith('Harbinger'))?.value);});
   expect(g.board[0][0].units.some(u=>u.name===c.name)).toBe(mode==='marked');
   expect(g.board[2][1].units.some(u=>u.name===c.name)).toBe(mode==='normal');expect(g.handSpells[1].includes(c)).toBe(mode==='cancel');
   expect(before-availableMana(g,1)).toBe(mode==='normal'?3:mode==='marked'?2:0);expect((av as any)._harbingerCastTurn===3).toBe(mode==='marked');
 });
 it('Harassing Ruffians bars a defender when attacking a unit, but not when attacking its site',async()=>{
   for(const site of [false,true]){
     const g=world(),u=man(g,'Harassing Ruffians',1,1,1,4),target=man(g,'Soldier',2,1,2,4);man(g,'Helper',2,2,2,4);g.board[1][2].site!.controller=2;
     let prompted=false;await act(g,()=>resolveMoveAndAttack(g,1,u.id,{x:2,y:1,region:'surface'}),q=>{
       if(q.kind==='single')q.resolve(q.options.find(o=>site?o.label.includes('Attack Site'):o.label.includes(target.name))?.value??q.options[0].value);
       else if(q.kind==='multi'){prompted=true;q.resolve([]);}else if(q.kind==='confirm')q.resolve(true);else throw Error(q.title);});
     expect(prompted).toBe(site);expect(g.log.some(l=>l.includes('Ruffians attack — defenders cannot assist'))).toBe(!site);
   }
 });
});
