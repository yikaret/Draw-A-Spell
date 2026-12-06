import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {normalizePoolRows,resolveFrostBreath,resolveElementalGenesis,resolveRemainingMinionGenesis,resolveGargantulaGenesis,siteAbilitiesSuppressedAt,
 encaseWithFrostMage,castFrostbolt,enforceUnitRegionSurvival} from './App';
import {runSpell} from './abilities/spells';
import {activateFrozenHorror,activateGeomancerRubbleReplacement, beginTurnForTest,damageUnit,endTurnForTest,grantWard,handleUnitSummoned,isMinionDisabledHere,
 isSiteWater,killUnitDirect,mapRowToCard,moveUnitTo,neighborsFor,placeSite,settleTriggeredWork,startGameForTest,strikeDamagePlus,tapAvatarForSite,
 unitAbilityValueNow,withModalQueueForTest,type Card,type Game,type Token,type Artifact} from './App';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',kind:'Avatar',element:'Air',life:20,power:1,code:'SORCERER'});
const magic=(name:string,id=name):Extract<Card,{kind:'Spell'}>=>({id,name,kind:'Spell',element:'Water',cost:0,threshold:{}});
function world(){
 const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=3;g.phase='Main';g.firstTurnSiteLock={1:false,2:false};
 g.board.forEach((row,y)=>row.forEach((c,x)=>{c.site={id:'site'+x+'-'+y,name:'Plain',type:'Site',controller:1,elements:['Earth'],isWater:false};}));
 for (const p of [1,2] as const)g.decks[p].spellbook=Array.from({length:20},(_,i)=>magic('Spell '+i,'s'+p+i));
 return g;
}
let seq=0;
function min(g:Game,name:string,x:number,y:number,data:Partial<Token>={}):Token{
 const u:Token={id:name+(++seq),name,kind:'Token',x,y,region:'surface',player:1,power:6,element:'Earth',damage:0,tapped:false,carrying:[],...data};
 g.board[y][x].units.push(u);return u;
}
const form=(u:Token):Extract<Card,{kind:'Unit'}>=>({id:'card'+u.id,kind:'Unit',element:u.element,name:u.name,power:u.power??3,cost:1,threshold:{},text:'',spellcaster:undefined,subTypes:u.subTypes});
const cast=(g:Game,name:string,u:Token|{x:number;y:number})=>runSpell(g,1,magic(name),{kind:'click',x:u.x,y:u.y});
const strike=(g:Game,source:Token,victim:Token|Game['avatars'][1],n=2)=>damageUnit(g,victim,n,{sourceUnit:source,isRangedStrike:false,isDamage:true});
const pool=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
const water=(g:Game,x:number,y:number)=>Object.assign(g.board[y][x].site!,{elements:['Water'],isWater:true});
const globe=(g:Game)=>g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',owner:1,player:1,x:0,y:0,region:'surface'});
it.each(['Frog','Raven','Serpent','Wolf'])('Gift of the %s is non-targeted: an empty realm does not prevent its independent spell draw',async animal=>{
 const g=world(),before=g.handSpells[1].length;expect(await runSpell(g,1,magic('Gift of the '+animal),{kind:'immediate'})).toBe(true);
 expect(g.handSpells[1]).toHaveLength(before+1);expect(g.board.flat().flatMap(c=>c.units).filter(u=>u.kind==='Token')).toHaveLength(0);
});
it('a Frost Breath cone can span a connected edge; the same points miss when the Globe leaves',()=>{
 const g=world(),u=min(g,'Beast',0,1,{subTypes:['Beast']}),foe=min(g,'Across',4,0,{player:2});
 expect(resolveFrostBreath(g,1,u.id,0)).toBe(true);expect(foe.damage).toBe(0);
 globe(g);expect(resolveFrostBreath(g,1,u.id,0)).toBe(true);expect(foe.damage).toBe(1);expect(isMinionDisabledHere(g,foe)).toBe(true);
});
it('Frostbolt can travel over a joined edge; its impact disables adjacent units spanning the same edge',async()=>{
 const g=world(),hit=min(g,'Across',4,1,{player:2}),neighbor=min(g,'Friend',0,1);globe(g);
 await castFrostbolt(g,1,'W',{x:0,y:1,region:'surface'});expect(hit.damage).toBe(3);expect(isMinionDisabledHere(g,neighbor)).toBe(true);
});
it('Frost Elemental can target across the joined edge, but does not declare a diagonal or a unit in a different region',async()=>{
 const g=world(),u=min(g,'Frost Elemental',0,1),hit=min(g,'Across',4,1,{player:2}),diag=min(g,'Diagonal',4,2),below=min(g,'Below',4,1,{region:'underground'});globe(g);
 await resolveElementalGenesis(g,u,async(_pid,req)=>{const ids=req.options.map(o=>o.value);expect(ids).toContain(hit.id);expect(ids).not.toContain(diag.id);expect(ids).not.toContain(below.id);return hit.id;});expect(isMinionDisabledHere(g,hit)).toBe(true);
});
it('Frost Mage can encase a nearby minion across connected edges for two mana with two Air and two Water affinity',()=>{
 const g=world();globe(g);const av=g.avatars[1];av.name='Frost Mage';moveUnitTo(g,av,0,2,'surface');
 for(const [i,e] of ['Air','Air','Water','Water'].entries())Object.assign(g.board[2][i].site!,{elements:[e],isWater:e==='Water'});
 const target=min(g,'Across',4,2,{player:2});expect(encaseWithFrostMage(g,1,target.id)).toBe(true);damageUnit(g,target,4);expect(target.damage).toBe(0);expect(isMinionDisabledHere(g,target)).toBe(true);
});
it('Full-tilt Goliaths silence the actual adjacent site across the joined edge, not the minion on it',()=>{
 const g=world();globe(g);const u=min(g,'Full-tilt Goliaths',0,1);const foe=min(g,'Across',4,2,{player:2,voidwalk:true});resolveRemainingMinionGenesis(g,u);
 expect(siteAbilitiesSuppressedAt(g,4,2)).toBe(true);expect(unitAbilityValueNow(g,foe,'voidwalk')).toBe(1);
});
it('Gargantula can drag and cocoon a minion adjacent across the Globe’s edge',async()=>{
 const g=world();globe(g);const spider=min(g,'Gargantula',0,1);const prey=min(g,'Across',4,1,{player:2});
 expect(await resolveGargantulaGenesis(g,spider.id,async(_pid,req)=>req.options.find(o=>o.value===prey.id)?.value??null)).toBe(true);expect([prey.x,prey.y]).toEqual([0,1]);expect(isMinionDisabledHere(g,prey)).toBe(true);
});
it('Gilded Aegis cannot save an inhabitant of an illegal underground region after it is used up',async()=>{
 const g=world(),u=min(g,'Buried Bearer',1,1,{region:'underground'});const a:Artifact={kind:'Artifact',id:'aegis',name:'Gilded Aegis',carriedBy:u.id,x:1,y:1,region:'underground',player:1,owner:2};
 g.artifacts.push(a);u.carrying.push(a.id);await settleTriggeredWork(g,()=>enforceUnitRegionSurvival(g,u,'burial'));
 expect(g.board[1][1].units).not.toContain(u);expect(g.banished[2].filter(c=>c.name===a.name)).toHaveLength(1);
});
const shark=(g:Game,x:number,y:number)=>{water(g,x,y);const h=min(g,'Giant Shark',x,y,{submerge:true,power:5});(h as any)._waterbound=true;return h;};

it('Frost Nova disables only the original nearby enemy minions, without tapping them or suppressing their sites',async()=>{
 const g=world(),c=g.avatars[1],foe=min(g,'Foe',c.x,c.y-1,{player:2}),ally=min(g,'Friend',foe.x,foe.y);
 const below=min(g,'Burrowed',foe.x,foe.y,{player:2,region:'underground'});
 expect(await runSpell(g,1,magic('Frost Nova'),{kind:'immediate'})).toBe(true);
 expect(isMinionDisabledHere(g,foe)).toBe(true);expect(foe.tapped).toBe(false);
 for(const u of [ally,below,min(g,'Late',foe.x,foe.y,{player:2})])expect(isMinionDisabledHere(g,u)).toBe(false);
 expect((g as any)._disableAreas??[]).toHaveLength(0);
});
it('Frozen Horror breaks its Stealth mark, disables allies and enemies once, clears their marks and spares later arrivals',()=>{
 const g=world(),h=min(g,'Frozen Horror',1,1,{stealth:true}),a=min(g,'Ally',1,1,{stealth:true}),e=min(g,'Enemy',2,2,{player:2});
 grantWard(e,1,g);expect(activateFrozenHorror(g,h)).toBe(true);
 expect(h.stealth).toBeFalsy();expect(a.stealth).toBeFalsy();expect((e as any)._ward??0).toBe(0);
 expect(isMinionDisabledHere(g,a)).toBe(true);expect(isMinionDisabledHere(g,e)).toBe(true);
 expect(isMinionDisabledHere(g,min(g,'Later',1,2))).toBe(false);expect(activateFrozenHorror(g,h)).toBe(false);
});
it('Garden counts spells drawn before it entered, even when the next card would be drawn into a private hand; Silence lifts the limit',async()=>{
 const g=world(),fox=min(g,'Gift Recipient',1,1);
 await cast(g,'Gift of the Wolf',fox);const n=g.handSpells[1].length;
 const eden=g.board[0][0].site!;eden.name='Garden of Eden';
 const m=min(g,'Morgana le Fay',1,2);await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,m,form(m)));
 expect((m as any)._morganaHand).toEqual([]);await cast(g,'Gift of the Wolf',fox);expect(g.handSpells[1]).toHaveLength(n);
 (eden as any)._sinterfeeSilenced=true;await cast(g,'Gift of the Wolf',fox);expect(g.handSpells[1]).toHaveLength(n+1);
});
it('Geyser floods a Rubble site for this turn, never grants Airborne to a later entrant, and cannot flood Bedrock',async()=>{
 const g=world(),site=g.board[1][1].site!;Object.assign(site,{name:'Rubble',rubble:true,controller:null,elements:[]});
 const friend=min(g,'First',1,1);
 await withModalQueueForTest(m=>{if(m.kind==='single')m.resolve(m.options.find(o=>/Spellbook/i.test(o.label))!.value);},async()=>{
 await cast(g,'Geyser',friend);expect(isSiteWater(g,site,1,1)).toBe(true);expect(unitAbilityValueNow(g,friend,'airborne')).toBe(1);
 expect(unitAbilityValueNow(g,min(g,'Later',1,1),'airborne')).toBe(0);
 const bed=g.board[1][2].site!;bed.name='Bedrock';bed.text="Can't be modified or destroyed.";await cast(g,'Geyser',{x:2,y:1});expect(isSiteWater(g,bed,2,1)).toBe(false);
 });endTurnForTest(g);expect(isSiteWater(g,site,1,1)).toBe(false);
});
it('Giant Killer must choose a legal Giant; a direct kill bypasses damage prevention while Ward protects its bearer',async()=>{
 const g=world(),killer=min(g,'Giant Killer',1,1),shielded=min(g,'Shellycoat',2,2,{subTypes:['Giant'],player:2}),ward=min(g,'Warded Giant',1,2,{player:2,subTypes:['Giant']});
 grantWard(ward,1,g);min(g,'Hidden Giant',1,1,{subTypes:['Giant'],stealth:true,player:2});
 let chosen=ward;
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.allowCancel).toBe(false);expect(m.options.map(o=>o.value).sort()).toEqual([ward.id,shielded.id].sort());m.resolve(chosen.id);},async()=>{
 await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,killer,form(killer)));expect((ward as any)._ward??0).toBe(0);
 chosen=shielded;const k=min(g,'Giant Killer',1,1);await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,k,form(k)));
 });
 expect(g.board[2][2].units).not.toContain(shielded);expect(g.board[2][1].units).toContain(ward);
});
it('Giant Shark fights a summoned allied airborne or stealthy minion via a controller-selected shortest path',async()=>{
 const g=world(),h=shark(g,0,0);for(const [x,y] of [[0,1],[1,0],[1,1]])water(g,x,y);
 const ally=min(g,'Hidden Airborne',1,1,{airborne:true,stealth:true});
 let prompts=0;await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);prompts++;expect(m.title).toContain('pursuit');expect(m.options).toHaveLength(2);m.resolve(1);},async()=>{
 await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,ally,form(ally)));
 });
 expect(prompts).toBe(1);expect([h.x,h.y]).toEqual([1,1]);expect(ally.damage).toBe(5);
});
it('Giant Shark does not trigger on a depth change at one site or from a disconnected body of water; a disabled Shark never starts a pursuit',async()=>{
 const g=world(),h=shark(g,0,0);water(g,1,0);water(g,3,1);(g as any)._cpuPlayerIds=[1,2];
 const prey=min(g,'Swimmer',1,0,{submerge:true,power:20});moveUnitTo(g,prey,1,0,'underwater');expect([h.x,h.y]).toEqual([0,0]);
 const far=min(g,'Distant',3,1);await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,far,form(far)));expect(far.damage).toBe(0);
 (h as any)._timedUnitDisables=[{source:'Freeze',expiresOnPid:2,appliedTurnNumber:g.turnNumber}];
 const fresh=min(g,'Near',1,0);await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,fresh,form(fresh)));expect(fresh.damage).toBe(0);
});
it('Gift of the Frog summons the official zero-power ordinary Beast with Submerge and draws a spell; the token is never a dead card',async()=>{
 const g=world(),u=min(g,'Host',1,1),n=g.handSpells[1].length;
 await cast(g,'Gift of the Frog',u);const frog=g.board[1][1].units.find(t=>t.name==='Frog') as Token;
 expect(frog).toMatchObject({power:0,submerge:true,subTypes:['Beast']});expect(strikeDamagePlus(g,frog)).toBe(0);expect(g.handSpells[1]).toHaveLength(n+1);
 killUnitDirect(g,frog);expect(g.cemetery[1].some(c=>c.name==='Frog')).toBe(false);
});
it.each(['avatar','minion','prevented'] as const)('two Gifts of the Raven stack on one strike against a %s and are spent even if Ward stops it',async kind=>{
 const g=world(),u=min(g,'Champion',1,1);g.avatars[1].life=5;
 const victim=kind==='avatar'?g.avatars[2]:min(g,'Victim',1,1,{player:2});if(kind==='prevented')grantWard(victim,1,g);
 await cast(g,'Gift of the Raven',u);await cast(g,'Gift of the Raven',u);strike(g,u,victim);strike(g,u,victim);
 expect(g.avatars[1].life).toBe(kind==='prevented'?5:9);expect(g.handSpells[1].length).toBeGreaterThanOrEqual(2);
});
it.each([['Gift of the Serpent','lethal'],['Gift of the Wolf','power'],['Gigantism','power']])('%s respects unmodifiable minions and expires on modifiable allies',async(name,what)=>{
 const g=world(),u=min(g,'Champion',1,1);(u as any)._srcCard={...form(u),text:"Can't be modified."};const n=g.handSpells[1].length;
 const power=()=>strikeDamagePlus(g,u),original=power();await cast(g,name,u);expect(power()).toBe(original);expect(unitAbilityValueNow(g,u,'lethal')).toBe(0);
 (u as any)._srcCard.text='';await cast(g,name,u);
 if(what==='lethal')expect(unitAbilityValueNow(g,u,'lethal')).toBe(1);else expect(power()).toBe(original+(name==='Gigantism'?6:2));
 if(name!=='Gigantism')expect(g.handSpells[1]).toHaveLength(n+2);
 endTurnForTest(g);expect(power()).toBe(original);expect(unitAbilityValueNow(g,u,'lethal')).toBe(0);
});
it('Gilded Aegis fully heals the surviving minion and goes to its owner’s banished zone exactly once',()=>{
 const g=world(),u=min(g,'Carrier',1,1);u.damage=3;const a:Artifact={kind:'Artifact',id:'aegis',name:'Gilded Aegis',carriedBy:u.id,x:1,y:1,region:'surface',player:1,owner:2};
 g.artifacts.push(a);u.carrying.push(a.id);killUnitDirect(g,u);expect(u.damage).toBe(0);expect(g.board[1][1].units).toContain(u);
 expect(g.banished[2].filter(c=>c.name===a.name)).toHaveLength(1);expect(g.cemetery[2].filter(c=>c.name===a.name)).toHaveLength(0);killUnitDirect(g,u);expect(g.board[1][1].units).not.toContain(u);
});
it('printed Ghoul and Gibbous Nightgaunts use ordinary 3-power combat; only the Demon can step diagonally via Airborne or enter void',()=>{
 const g=world();g.board[1][0].site=null;
 for(const name of ['Ghoul','Gibbous Nightgaunts']){
 const raw=pool.find(x=>x.name===name)!,card=mapRowToCard(raw);expect(card?.kind).toBe('Unit');
 if(card?.kind!=='Unit')throw Error(name);const u=min(g,name,1,1,{...card,kind:'Token'} as Partial<Token>);(u as any)._srcCard=card;
 expect(strikeDamagePlus(g,u)).toBe(3);expect(unitAbilityValueNow(g,u,'voidwalk')).toBe(+(name!=='Ghoul'));expect(unitAbilityValueNow(g,u,'airborne')).toBe(+(name!=='Ghoul'));
 const steps=neighborsFor(u,g);expect(steps.some(at=>at.x===0&&at.y===1&&at.region==='void')).toBe(name!=='Ghoul');
 }
});
it.each(['Valley of Delight','Twilight Bloom'])('Geomancer waits for %s Genesis to give Earth, then the controller picks which void receives Rubble',async name=>{
 const g=world(),av=g.avatars[1];av.name='Geomancer';av.tapped=false;
 g.board.forEach(row=>row.forEach(c=>{c.site=null;}));g.firstTurnSiteLock[1]=true;
 const card:Extract<Card,{kind:'Site'}>={id:'played',kind:'Site',name,elements:name==='Valley of Delight'?[]:['Air'],text:name==='Valley of Delight'?'Genesis → Choose one: (A), (E), (F), (W). This site provides that permanently.':'Genesis → Provides (E)(F)(W) this turn.'};
 g.handAtlas[1]=[card];let raised=false;
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);if(m.title==='Valley of Delight'){expect(raised).toBe(false);m.resolve(m.options.find(o=>o.label==='Earth')!.value);}
 else if(m.title?.includes('raise Rubble')){expect(m.options.length).toBeGreaterThan(1);raised=true;m.resolve(m.options[m.options.length-1].value);}else throw Error(m.title);
 },async()=>{tapAvatarForSite(g,1);await settleTriggeredWork(g,()=>placeSite(g,1,av.x,av.y));});
 expect(raised).toBe(true);expect(g.board.flat().filter(c=>c.site?.rubble)).toHaveLength(1);
});
it('Geomancer can choose the second adjacent Rubble, preserving the first one and the physical top Atlas card',async()=>{
 const g=world(),av=g.avatars[1];av.name='Geomancer';av.tapped=false;
 for(const x of [1,3])Object.assign(g.board[av.y][x].site!,{name:'Rubble',rubble:true,elements:[],controller:null});
 const top:Extract<Card,{kind:'Site'}>={kind:'Site',id:'physical',name:'Vantage Hills',elements:['Earth']};g.decks[1].atlas=[top];let selected:string='';
 await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.options.length).toBe(2);selected=String(m.options[1].label);m.resolve(m.options[1].value);},async()=>{expect(await activateGeomancerRubbleReplacement(g,1)).toBe(true);});
 expect(selected).not.toBe('');expect(g.board.flat().some(c=>(c.site as any)?._srcCard===top)).toBe(true);expect(g.board.flat().filter(c=>c.site?.rubble)).toHaveLength(1);
});
it('Gilded Aegis and its bearer are selected together by Scorched Earth; Bedrock and Avatars are not destroyed',async()=>{
 const g=world(),u=min(g,'Carrier',2,3);u.damage=3;const a:Artifact={kind:'Artifact',id:'aegis',name:'Gilded Aegis',carriedBy:u.id,x:2,y:3,region:'surface',player:1,owner:1};
 const site=g.board[3][2].site!;site.name='Bedrock';site.text="Can't be modified or destroyed.";g.artifacts.push(a);u.carrying.push(a.id);
 const other=min(g,'Shellycoat',2,3);const life=g.avatars[1].life;
 await withModalQueueForTest(m=>{if(m.kind!=='multi')throw Error(m.title);m.resolve([m.options.find(o=>String(o.label).includes('Bedrock'))!.value]);},async()=>{
 expect(await runSpell(g,1,magic('Scorched Earth'),{kind:'immediate'})).toBe(true);});
 expect(g.board[3][2].units).toContain(u);expect(g.board[3][2].units).not.toContain(other);expect(g.avatars[1].life).toBe(life);expect(site.rubble).toBeFalsy();expect(u.damage).toBe(0);
 expect(g.banished[1].map(c=>c.name)).toContain(a.name);
});
it.each([1,2] as const)('Shark P%s and Apprentice Wizard resolve their declared entry triggers even if the fight kills the Wizard',async owner=>{
 const g=world(),h=shark(g,0,1);h.player=owner;water(g,1,1);const wiz=min(g,'Apprentice Wizard',1,1,{power:1});const n=g.handSpells[1].length;
 let orderPrompt=0;await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.title).toContain('simultaneous triggers');orderPrompt++;m.resolve(h.id);},async()=>{
 await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,wiz,{...form(wiz),text:'Spellcaster\nGenesis → Draw a spell.'}));});
 expect(orderPrompt).toBe(owner===1?1:0);expect(g.board[1][1].units).not.toContain(wiz);expect(g.handSpells[1]).toHaveLength(n+1);
 expect(g.log.findIndex(l=>l.includes('Genesis: draw a spell'))).toBeLessThan(g.log.findIndex(l=>l.includes('Giant Shark reaches')));
});
