import {describe,it,expect} from 'vitest';
import {beginTurnForTest,endTurnForTest,forcePlaceSite,mandatoryVoidSiteCards,resolveMandatoryVoidSite,tapAvatarForSite,drawSiteInstead,legalSitePlacement,placeSite,refreshUnitArtifactPassives,unitIsSilenced} from './App';
import {runSpell} from './abilities/spells';
import {availableMana,destroyArtifact,killUnitDirect,onArtifactConjured,redactHiddenCardZones,settleTriggeredWork,spendMana,startGameForTest,withLiveGameProviderForTest,withModalQueueForTest,type Artifact,type Card,type Game,type PlayerId,type Site,type Token} from './App';
type Request=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',element:'Water',power:1,life:20,code:'SORCERER'});
const unit=(id:string,name=id):Extract<Card,{kind:'Unit'}>=>({id,name,kind:'Unit',cost:1,element:'Earth',threshold:{},power:2,spellcaster:false});
const baseSite=(id:string,owner:PlayerId):Site=>({id,type:'Site',name:'Valley',controller:owner,elements:['Earth'],isWater:false});
function world(){
 const g=startGameForTest({avatars:{1:{card:avatar('one')},2:{card:avatar('two')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=3;g.phase='Main';
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site=baseSite('s'+x+y,y>=2?1:2);
 g.board[3][0].site!.name='Bureau of Occult Control';
 return g;
}
function minion(g:Game,id:string,x=1,y=1,pid:PlayerId=1,name=id):Token{
 const card=unit(id,name);
 const u:Token={id:'live-'+id,name,kind:'Token',x,y,player:pid,carrying:[],element:'Earth',region:'surface',tapped:false,power:2};
 Object.assign(u,{_srcCard:card,_ownerPid:pid});g.board[y][x].units.push(u);return u;
}
function artifact(g:Game,id:string,name:string,x=2,y=2):Artifact{
 const a:Artifact={id:'art-'+id,name,kind:'Artifact',x,y,player:1,owner:1,region:'surface',isAutomaton:name==='Kairos the Archivist'};
 Object.assign(a,{_srcCard:{id,name,kind:'ArtifactCard',cost:7}});
 g.artifacts.push(a);g.board[y][x].artifacts.push(a);onArtifactConjured(g,a);return a;
}
const kairos=(g:Game,id='physical-Kairos')=>artifact(g,id,'Kairos the Archivist');
const liveUnits=(g:Game)=>g.board.flat().flatMap(c=>c.units);
function at(g:Game,id:string,x:number,y:number){return g.board[y][x].units.some(u=>u.id===id);}
function move(g:Game,u:Token,x:number,y:number){g.board[u.y][u.x].units=g.board[u.y][u.x].units.filter(p=>p!==u);Object.assign(u,{x,y});g.board[y][x].units.push(u);}
function die(g:Game,a:Artifact,choose:(r:Request)=>void=()=>{throw Error('Unexpected modal');},state=()=>g){
 return withLiveGameProviderForTest(state,()=>withModalQueueForTest(choose,()=>settleTriggeredWork(g,()=>destroyArtifact(g,a))));
}
const fees=(g:Game)=>g.log.filter(l=>l.includes('Bureau of Occult Control taxes')).length;
type SC=Extract<Card,{kind:'Site'}>;
const land=(name:string,id=name):SC=>({id,name,kind:'Site',elements:['Earth'],rarity:name==='The Base of Babel'?'Exceptional':'Ordinary'});
async function startBabel(g:Game){
  g.firstTurnSiteLock={1:false,2:false};
  const base=Object.assign(land('The Base of Babel','base'),{_ownerPid:2});
  g.board[2][1].site=null;await forcePlaceSite(g,1,1,2,base);
}
async function completeBabel(g:Game){
  const apex=land('The Apex of Babel','apex');apex.elements=['Air'];apex.rarity='Unique';
  g.handAtlas[1].push(apex);g.decks[1].spellbook.push(land('Drawn during build','first-draw'));
  tapAvatarForSite(g,1);await placeSite(g,1,1,2);
  expect(g.board[2][1].site?.babelParts?.map(p=>p.card.id)).toEqual(['base','apex']);
}
const anySite=(g:Game,id:string)=>g.board.flat().filter(c=>{
  const s=c.site as (Site&{_srcCard?:Card})|null;
  return s?.babelParts?s.babelParts.some(p=>p.card.id===id):s?._srcCard?.id===id;
}).length;
async function revolt(g:Game){
  await runSpell(g,1,{name:'Peasant Revolt',spellCode:'PEASANT_REVOLT'},{kind:'immediate'});
  expect(g.cemetery[1].map(c=>c.id)).toContain('apex');expect(g.cemetery[2].map(c=>c.id)).toContain('base');
}
describe('Phase 6 Kairos: composite originals, applied effects and mandatory void play',()=>{
  it.each(['both','protected Base','banished Apex','decline','neither'] as const)('destroyed Tower: %s',async mode=>{
    const g=world();await startBabel(g);await completeBabel(g);const k=kairos(g);await revolt(g);
    if(mode==='protected Base')g.board[0][0].site!.name='Wormelow Tump';
    if(mode==='banished Apex'||mode==='neither')g.banished[1].push(g.cemetery[1].splice(g.cemetery[1].findIndex(c=>c.id==='apex'),1)[0]);
    if(mode==='neither')g.banished[2].push(g.cemetery[2].splice(g.cemetery[2].findIndex(c=>c.id==='base'),1)[0]);
    let quotes=0;const hand=g.handSpells[1].length;
    await die(g,k,r=>{if(r.kind!=='confirm')throw Error(r.title);quotes++;r.resolve(mode!=='decline');});
    expect(quotes).toBe(mode==='neither'?0:1);expect(g.handSpells[1].length).toBe(hand);
    expect(fees(g)).toBe(mode==='neither'||mode==='decline'?0:1);
    const both=mode==='both',base=both||mode==='banished Apex',apex=both||mode==='protected Base';
    expect(anySite(g,'base')).toBe(+base);expect(anySite(g,'apex')).toBe(+apex);
    expect(g.cemetery[2].some(c=>c.id==='base')).toBe(mode==='protected Base'||mode==='decline');
    if(both)expect(g.board[2][1].site?.babelParts?.map(p=>p.owner)).toEqual([2,1]);
    else if(base||apex)expect(g.board[2][1].site).toMatchObject({name:base?'The Base of Babel':'The Apex of Babel',_ownerPid:base?2:1});
    else expect(g.board[2][1].site?.name).not.toBe('The Tower of Babel');
  });
  it.each([false,true])('extracts a recorded Base from a later Tower; moved Tower = %s',async moved=>{
    const g=world();await startBabel(g);
    const original=land('Original','s40');Object.assign(g.board[0][4].site!,{_srcCard:original});
    const k=kairos(g);await completeBabel(g);
    if(moved){g.handAtlas[2].push(original);g.board[0][4].site=g.board[2][1].site;g.board[2][1].site=null;}
    await die(g,k);
    expect(g.board[2][1].site).toMatchObject({name:'The Base of Babel',_ownerPid:2});
    expect(anySite(g,'base')).toBe(1);
    // An archived site also returns to [4,0]; the unarchived Apex is
    // banished only when its own square is truly blocked.
    expect(g.banished[1].filter(c=>c.id==='apex')).toHaveLength(1);
    expect(anySite(g,'apex')).toBe(0);
  });
  it('leaves the unarchived Apex at its unblocked square with its real owner',async()=>{
    const g=world();g.board[0][4].site=null;await startBabel(g);const k=kairos(g);await completeBabel(g);
    g.board[0][4].site=g.board[2][1].site;g.board[2][1].site=null;
    await die(g,k);
    expect(g.board[0][4].site).toMatchObject({name:'The Apex of Babel',_ownerPid:1});
    expect(g.board[2][1].site).toMatchObject({name:'The Base of Babel',_ownerPid:2});expect(anySite(g,'apex')).toBe(1);
    expect(g.banished[1].some(c=>c.id==='apex')).toBe(false);
  });
  it('restores Power of Flight, local silence and pickup/drop use without rewinding global effects',async()=>{
    const g=world(),fly=minion(g,'air'),sil=minion(g,'quiet',0,1),later=minion(g,'later',3,1),row=g as Game&{
      _tempSilencedUnits:Record<string,number>;_strikeFirstThisTurn:Record<number,number>;_tempFlightBuffs:{unitId:string;expireTurn:number}[]};
    refreshUnitArtifactPassives(g,fly);g.decks[1].spellbook.push(unit('flight-draw'));
    await runSpell(g,1,{name:'Power of Flight',spellCode:'POWER_OF_FLIGHT'},
      {kind:'click',x:fly.x,y:fly.y});
    expect(row._tempFlightBuffs.some(f=>f.unitId===fly.id)).toBe(true);
    row._tempSilencedUnits={[sil.id]:3};Object.assign(sil,{_dropUsedTurn:3});
    const k=kairos(g);g.turnNumber=6;g.turn=2;fly.airborne=false;
    row._tempFlightBuffs=[];row._tempSilencedUnits={[later.id]:6};row._strikeFirstThisTurn={2:6};
    const newcomer=minion(g,'unarchived');row._tempSilencedUnits[newcomer.id]=6;
    await die(g,k);expect(fly.airborne).toBe(true);
    expect(row._tempFlightBuffs).toContainEqual(expect.objectContaining({unitId:fly.id,expireTurn:7}));
    expect(unitIsSilenced(g,sil)).toBe(true);expect(unitIsSilenced(g,later)).toBe(false);expect(unitIsSilenced(g,newcomer)).toBe(true);
    expect(sil).toHaveProperty('_dropUsedTurn',6);expect(row._strikeFirstThisTurn).toEqual({2:6});
    g.turn=1;g.turnNumber=7;beginTurnForTest(g);expect(fly.airborne).toBe(false);expect(unitIsSilenced(g,sil)).toBe(false);
  });
  it('waits for Kairos and the enclosing storyline; uses the actual selected hand site under a relocated Avatar',async()=>{
    const g=world(),av=g.avatars[1],start=land('Archived Underfoot','original-land');
    g.firstTurnSiteLock={1:false,2:false};
    for(const c of g.board.flat()){c.units=c.units.filter(u=>u!==av);c.site=null;}
    g.board[3][0].site=baseSite('distant',1);
    Object.assign(av,{x:4,y:0,region:'surface',tapped:false,_startX:2,_startY:3});
    g.board[0][4].units.push(av);
    g.board[0][4].site=Object.assign(baseSite('now-banish',1),{_srcCard:start});
    const k=kairos(g);g.board[0][4].site=null;g.banished[1].push(start);
    const one=land('First','one'),two=land('Chosen','two');g.handAtlas[1]=[one,two];g.decks[1].atlas.push(land('Not drawn'));
    await withLiveGameProviderForTest(g,()=>withModalQueueForTest(r=>{throw Error(r.title);},()=>settleTriggeredWork(g,async()=>{
      await settleTriggeredWork(g,()=>destroyArtifact(g,k));
      expect(av.region).toBe('void');
      expect(await resolveMandatoryVoidSite(g,1)).toBe(false);expect(av.tapped).toBe(false);
      expect(await resolveMandatoryVoidSite(structuredClone(g),1,true)).toBe(false);
    })));
    expect(mandatoryVoidSiteCards(g,1).map(c=>c.id)).toEqual(['one','two']);endTurnForTest(g);expect(g.turn).toBe(1);
    await withLiveGameProviderForTest(g,()=>withModalQueueForTest(r=>{
      if(r.kind!=='single'||r.title!=='Mandatory action')throw Error(r.title);
      expect(r.options.map(o=>o.value)).toEqual(['one','two']);r.resolve('two');
    },()=>resolveMandatoryVoidSite(g,1)));
    expect(g.board[0][4].site).toMatchObject({name:'Chosen',_srcCard:{id:'two'}});
    expect(av.region).toBe('surface');expect(av.tapped).toBe(true);expect(g.handAtlas[1].map(c=>c.id)).toEqual(['one']);
    expect(g.decks[1].atlas).toHaveLength(1);
  });
  it('rechecks after gaining a legal site in Main; no compulsory draw, no out-of-turn/tapped/Pathfinder play',async()=>{
    const g=world(),av=g.avatars[1],{x,y}=av;g.firstTurnSiteLock={1:false,2:false};g.board[y][x].site=null;av.region='void';av.tapped=false;
    const top=land('Still in the Atlas');g.decks[1].atlas.push(top);
    expect(mandatoryVoidSiteCards(g,1)).toEqual([]);expect(await resolveMandatoryVoidSite(g,1,true)).toBe(false);
    // Edge cannot enter when there is no adjacent void.
    g.handAtlas[1]=[land('Edge of the World')];expect(mandatoryVoidSiteCards(g,1)).toEqual([]);
    g.handAtlas[1].push(land('Later site'));g.phase='Start';expect(mandatoryVoidSiteCards(g,1)).toEqual([]);
    g.phase='Main';g.turn=2;expect(mandatoryVoidSiteCards(g,1)).toEqual([]);g.turn=1;av.tapped=true;expect(mandatoryVoidSiteCards(g,1)).toEqual([]);
    av.tapped=false;av.name='Pathfinder';expect(mandatoryVoidSiteCards(g,1)).toEqual([]);av.name='Sorcerer';
    expect(await resolveMandatoryVoidSite(g,1,true)).toBe(true);expect((g.board[y][x].site as Site|null)?.name).toBe('Later site');expect(g.decks[1].atlas[0]).toBe(top);
  });
  it('cannot turn the compulsory hand-site ability into a draw or a placement somewhere else',async()=>{
    const g=world(),av=g.avatars[1],{x,y}=av;g.firstTurnSiteLock={1:false,2:false};g.board[y][x].site=null;av.region='void';av.tapped=false;
    const site=land('Chosen');g.handAtlas[1]=[site];g.decks[1].atlas=[land('Not drawn')];g.board[2][0].site=null;
    tapAvatarForSite(g,1);drawSiteInstead(g,1);expect(g.decks[1].atlas).toHaveLength(1);
    expect(legalSitePlacement(g,1,0,2)).toBe(false);await placeSite(g,1,0,2);expect(g.handAtlas[1]).toHaveLength(1);
    await placeSite(g,1,x,y);expect((g.board[y][x].site as Site|null)?.name).toBe('Chosen');
  });
  it('offers a competing mandatory attack before the underfoot play, and rejects an answer for an abandoned match',async()=>{
    const g=world(),av=g.avatars[1];g.firstTurnSiteLock={1:false,2:false};
    av.region='void';av.tapped=false;g.board[av.y][av.x].site=null;g.handAtlas[1]=[land('Underfoot')];
    const attacker=minion(g,'forced',0,1),knight=minion(g,'opposing-knight',1,1,2,'The Green Knight');knight.tapped=true;
    const fresh=world();let current=g,asked=false;
    await withLiveGameProviderForTest(()=>current,()=>withModalQueueForTest(r=>{
      if(r.kind!=='single'||r.title!=='Mandatory action')throw Error(r.title);
      expect(r.options.some(o=>String(o.value).startsWith('attack:'+attacker.id))).toBe(true);
      current=fresh;asked=true;r.resolve('Underfoot');
    },()=>resolveMandatoryVoidSite(g,1)));
    expect(asked).toBe(true);expect(av.tapped).toBe(false);expect(g.handAtlas[1]).toHaveLength(1);
    expect(fresh.avatars[1].tapped).toBe(false);
  });
});
describe('Kairos: archive the realm, not a whole-game rollback',()=>{
 it('a late response to an old match cannot spend the new match’s mana or touch its zones',async()=>{
  const g=world(),replacement=world(),u=minion(g,'archived-old'),k=kairos(g);killUnitDirect(g,u);
  const before=availableMana(replacement,1);let live=g;
  expect(replacement.avatars[1].id).not.toBe(g.avatars[1].id);
  await die(g,k,r=>{if(r.kind!=='confirm')throw Error(r.title);live=replacement;r.resolve(true);},()=>live);
  expect(availableMana(replacement,1)).toBe(before);expect(fees(replacement)).toBe(0);
  expect(replacement.banished[1]).toEqual([]);expect(at(replacement,u.id,1,1)).toBe(false);expect(g.cemetery[1].map(c=>c.id)).toContain('archived-old');
 });
 it.each(['paid','decline','mana lost','Bureau gone','protected while deciding'] as const)('one Deathrite, two graves, one permission — %s',async mode=>{
  const g=world(),own=minion(g,'own'),enemy=minion(g,'enemy',2,1,2),live=minion(g,'still here'),prince=minion(g,'prince',1,2,1,'Sir Tom Thumb');
  const original=kairos(g);move(g,live,4,2);live.tapped=true;
  killUnitDirect(g,own);killUnitDirect(g,enemy);killUnitDirect(g,prince);
  expect(g.cemetery[1].map(c=>c.id)).toContain('own');expect(g.cemetery[2].map(c=>c.id)).toContain('enemy');
  expect(g.handSpells[1].map(c=>c.id)).toContain('prince');
  const independent=minion(g,'new entrant',4,3),handCard=unit('new hand'),deckCard=unit('new deck'),graveCard=unit('new corpse');
  g.handSpells[1].push(handCard);g.decks[2].spellbook.push(deckCard);g.cemetery[1].push(graveCard);g.banished[2].push(unit('never return'));
  g.avatars[1].life=3;g.avatars[2].deathsDoor=true;g.avatars[2].life=0;spendMana(g,1,1);
  const initial=availableMana(g,1);let liveGame=g,decisions=0;
  await die(g,original,r=>{
    expect(r.kind).toBe('confirm');if(r.kind!=='confirm')throw Error(r.title);expect(r.title).toBe('Bureau of Occult Control');
    expect(g.artifacts).not.toContain(original);expect(g.banished[1]).toHaveLength(0);expect(at(g,live.id,4,2)).toBe(true);
    liveGame=structuredClone(g);decisions++;
    if(mode==='Bureau gone')liveGame.board[3][0].site!.name='Valley';
    if(mode==='mana lost')spendMana(liveGame,1,availableMana(liveGame,1));
    if(mode==='protected while deciding')liveGame.board[0][0].site!.name='Wormelow Tump';
    r.resolve(mode!=='decline');
  },()=>liveGame);
  const s=liveGame,paid=mode!=='decline'&&mode!=='mana lost';
  expect(decisions).toBe(1);expect(fees(s)).toBe(paid?1:0);expect(availableMana(s,1)).toBe(mode==='mana lost'?0:initial-(paid?2:0));
  const foeRecovered=paid&&mode!=='protected while deciding';
  expect(at(s,own.id,1,1)).toBe(paid);expect(at(s,enemy.id,2,1)).toBe(foeRecovered);
  expect(s.cemetery[1].map(c=>c.id)).toEqual(paid?['new corpse']:['own','new corpse']);expect(s.cemetery[2].map(c=>c.id)).toEqual(foeRecovered?[]:['enemy']);
  expect(at(s,live.id,1,1)).toBe(true);expect(s.board[1][1].units.find(u=>u.id===live.id)?.tapped).toBe(false);
  expect(at(s,prince.id,1,2)).toBe(true);expect(at(s,independent.id,4,3)).toBe(true);expect(s.handSpells[1].map(c=>c.id)).toEqual(['new hand']);
  expect(s.decks[2].spellbook).toEqual([deckCard]);expect(s.banished[2].map(c=>c.id)).toEqual(['never return']);
  expect(s.banished[1].map(c=>c.id)).toEqual(['physical-Kairos']);expect(s.avatars[1].life).toBe(3);expect(s.avatars[2].deathsDoor).toBe(true);
  expect(s.board.flat().flatMap(c=>c.units).find(u=>u.id===s.avatars[1].id)).toBe(s.avatars[1]);
 });
 it('Wormelow prevents all enemy access even if its physical card was controlled by the player paying',async()=>{
  const g=world();g.board[0][0].site!.name='Wormelow Tump';
  const enemy=minion(g,'opponent original',1,1,2);enemy.player=1;
  const k=kairos(g);killUnitDirect(g,enemy);expect(g.cemetery[2].map(c=>c.id)).toEqual(['opponent original']);
  await die(g,k);expect(fees(g)).toBe(0);expect(g.cemetery[2].map(c=>c.id)).toEqual(['opponent original']);expect(liveUnits(g)).not.toContain(enemy);
 });
 it('dead sacred tokens return; a banished original, its same-name substitute, and a missing original cannot be reconstructed',async()=>{
  const g=world(),token=minion(g,'token'),original=minion(g,'printed'),missing=minion(g,'missing');
  Object.assign(token,{_tokenCard:true,_srcCard:{...unit('token'),_tokenCard:true}});
  const k=kairos(g);killUnitDirect(g,token);killUnitDirect(g,original);killUnitDirect(g,missing);
  const [banished]=g.cemetery[1].splice(g.cemetery[1].findIndex(c=>c.id==='printed'),1);g.banished[1].push(banished);
  // A corrupted/imported state cannot be repaired by substituting a namesake.
  g.cemetery[1]=[unit('other print','printed')];
  await die(g,k);expect(at(g,token.id,1,1)).toBe(true);expect(at(g,original.id,1,1)).toBe(false);expect(at(g,missing.id,1,1)).toBe(false);
  expect(g.cemetery[1].map(c=>c.id)).toEqual(['other print']);expect(g.banished[1].map(c=>c.id)).toEqual(['printed','physical-Kairos']);
 });
 it('archives shared by two Kairos; direct banishment does not restore or clone either physical artifact',async()=>{
  const g=world(),u=minion(g,'unit'),k1=kairos(g,'first');move(g,u,2,2);
  const k2=kairos(g,'second');move(g,u,3,2);destroyArtifact(g,k2,{destination:'banished'});
  expect(at(g,u.id,3,2)).toBe(true);await die(g,k1);expect(at(g,u.id,2,2)).toBe(true);expect(g.artifacts).toHaveLength(0);
  expect(g.banished[1].map(c=>c.id)).toEqual(['second','first']);
 });
 it.each(['return to hand','silenced'] as const)('no Deathrite when %s',async mode=>{
  const g=world(),u=minion(g,'unit'),a=kairos(g);move(g,u,3,2);
  if(mode==='silenced'){
    g.auras.push({id:'rain',name:'Acid Rain',kind:'Aura',cost:0,element:'Water',threshold:{},shape:'single',anchor:{x:2,y:2},player:1,effect:{silenceSitesArtifacts:true}});
    await die(g,a);expect(g.cemetery[1].map(c=>c.id)).toEqual(['physical-Kairos']);
  }else{destroyArtifact(g,a,{returnsToHand:true,destination:'none'});expect(g.cemetery[1]).toEqual([]);}
  expect(at(g,u.id,3,2)).toBe(true);expect(g.banished[1]).toEqual([]);
 });
 it.each(['record','return'] as const)('The Geistwood: player chooses %s first',async first=>{
  const g=world();g.board[2][2].site!.name='The Geistwood';const u=minion(g,'unit'),k=kairos(g);move(g,u,3,2);
  await die(g,k,r=>{if(r.kind!=='single')throw Error(r.title);expect(r.options.map(o=>o.value)).toEqual(['return','record']);r.resolve(first);});
  expect(at(g,u.id,first==='record'?3:1,first==='record'?2:1)).toBe(true);expect(g.banished[1].map(c=>c.id)).toEqual(['physical-Kairos']);
 });
 it('returns a site without move/entry triggers, banishes the blocker to its owner, and leaves unrelated gear and minion on the vacated square',async()=>{
  const g=world();g.board[1][4].site=null;
  const street=g.board[1][1].site!;street.name='Cloud City';
  const u=minion(g,'bearer'),k=kairos(g);move(g,u,4,1);g.board[1][4].site=street;
  const blocker=baseSite('blocker',2);Object.assign(blocker,{_ownerPid:1});g.board[1][1].site=blocker;
  const newUnit=minion(g,'new mortal',4,1,2);
  const gear=artifact(g,'gear','Grim Guisarme',4,1);gear.carriedBy=u.id;u.carrying.push(gear.id);g.board[1][4].artifacts=[];
  await die(g,k);expect(g.board[1][1].site?.id).toBe(street.id);expect(g.board[1][4].site).toBe(null);expect(at(g,u.id,1,1)).toBe(true);
  expect(at(g,newUnit.id,4,1)).toBe(false);expect(g.banished[2].map(c=>c.id)).toEqual(['new mortal']);
  expect(g.board[1][4].artifacts).toContain(gear);expect(gear.carriedBy).toBe(null);expect(gear.region).toBe('void');
  expect(g.banished[1].map(c=>c.id)).toContain('blocker');
 });
 it('does not roll back private hands, the storyline, or expose archives in a network view',async()=>{
  const g=world(),m=minion(g,'Morgana');Object.assign(m,{_morganaHand:[unit('original secret')]});const k=kairos(g);
  expect(JSON.stringify((g as any)._kairosRealmArchive)).not.toContain('original secret');
  const remote=structuredClone(g);redactHiddenCardZones(remote,2);expect((remote as any)._kairosRealmArchive).toBeUndefined();
  Object.assign(m,{_morganaHand:[unit('different secret')]});const pending={type:'pending-test'};g.queue.push(pending as never);
  await die(g,k);expect((m as any)._morganaHand.map((c:Card)=>c.id)).toEqual(['different secret']);expect(g.queue).toContain(pending);
 });
 it('restores only the exact held and shuffled originals, without taxing an ordinary hand or deck',async()=>{
  const g=world(),m=minion(g,'first'),held=minion(g,'held'),imp=minion(g,'imp'),k=kairos(g);
  killUnitDirect(g,m);killUnitDirect(g,held);
  const [card,other]=g.cemetery[1].splice(0);
  g.decks[1].spellbook=[unit('before'),card,unit('after')];Object.assign(imp,{_pithImpStolen:{owner:1,card:other}});
  await die(g,k);expect(at(g,m.id,1,1)).toBe(true);expect(at(g,held.id,1,1)).toBe(true);
  expect(g.decks[1].spellbook.map(c=>c.id)).toEqual(['before','after']);expect((imp as any)._pithImpStolen).toBeUndefined();expect(fees(g)).toBe(0);
 });
 it('restores one archived passenger but does not carry an unarchived passenger along with it',async()=>{
  const g=world(),carrier=minion(g,'Haast Eagle'),p=minion(g,'passenger');
  g.board[p.y][p.x].units=g.board[p.y][p.x].units.filter(u=>u!==p);p.carriedBy=carrier.id;Object.assign(carrier,{_carriedMinions:[p]});
  const k=kairos(g);move(g,carrier,4,2);const n=minion(g,'new passenger',4,2);g.board[2][4].units=g.board[2][4].units.filter(u=>u!==n);
  n.carriedBy=carrier.id;(carrier as any)._carriedMinions=[p,n];await die(g,k);
  expect((carrier as any)._carriedMinions.map((u:Token)=>u.id)).toEqual([p.id]);expect(at(g,carrier.id,1,1)).toBe(true);
  expect(at(g,n.id,4,2)).toBe(true);expect(n.carriedBy).toBeNull();
 });
 it('ambiguous legacy duplicates are not used as recovery sources',async()=>{
  const g=world(),u=minion(g,'dup'),k=kairos(g);killUnitDirect(g,u);g.handSpells[1].push(unit('dup'));
  await die(g,k);expect(fees(g)).toBe(0);expect(at(g,u.id,1,1)).toBe(false);
  expect(g.handSpells[1][0].id).toBe('dup');expect(g.cemetery[1][0].id).toBe('dup');
 });
 it('two archived originals with the same source id do not duplicate the one remaining card or quote access for it',async()=>{
  const g=world(),a=minion(g,'physical'),b=minion(g,'legacy-duplicate',2,1);
  (b as any)._srcCard={...(a as any)._srcCard};const k=kairos(g);
  g.board[b.y][b.x].units=g.board[b.y][b.x].units.filter(u=>u!==b);
  killUnitDirect(g,a);await die(g,k);
  expect(fees(g)).toBe(0);expect(g.cemetery[1].map(c=>c.id)).toEqual(['physical']);
  expect(liveUnits(g).some(u=>u.id===a.id||u.id===b.id)).toBe(false);
 });
 it('destroying the actual 3-power Dragon Automaton offers the fee and banishes the same card exactly once',async()=>{
  const g=world(),u=minion(g,'subject'),k=kairos(g),dragon=liveUnits(g).find(t=>t.name===k.name) as Token;
  expect(dragon.power).toBe(3);expect(dragon.subTypes).toContain('Dragon');killUnitDirect(g,u);
  await withLiveGameProviderForTest(()=>g,()=>withModalQueueForTest(r=>{if(r.kind!=='confirm')throw Error(r.title);r.resolve(true);},
   ()=>settleTriggeredWork(g,()=>killUnitDirect(g,dragon))));
  expect(fees(g)).toBe(1);expect(at(g,u.id,1,1)).toBe(true);expect(g.banished[1].map(c=>c.id)).toEqual(['physical-Kairos']);
  expect(g.artifacts).not.toContain(k);expect(liveUnits(g).some(t=>t.name===k.name)).toBe(false);expect(g.cemetery[1]).toEqual([]);
 });
});
