import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {activatePayloadTrebuchet,availableMana,beginCastFromAlgorHand,beginCastFromMorganaHand,collectUnitSideHands,
  damageUnit,destroyArtifact,endTurnForTest,grantWard,handleUnitSummoned,mapRowToCard,moveUnitTo,
  normalizePoolRows,playUnitFromHand,processOmphalosAtEndOfTurn,resolveImmediateSpell,resolvePayloadTrebuchetShot,
  setArtifactCarrier,startGameForTest,strikeDamagePlus,threshold,unitCanCastElement,unitThresholdHPPlus,usePnakoticManuscript,wardCount,withModalQueueForTest,
  type Artifact,type Card,type Game,type PlayerId,type Token,type Unit} from './App';
const rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
function physical(name:string){const r=rows.find(r=>r.name===name),c=r&&mapRowToCard(r);if(!c)throw Error(name);return c;}
const unitCard=(name:string)=>physical(name) as Extract<Card,{kind:'Unit'}>;
function board(){
  const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Air',power:1,life:20});
  const g=startGameForTest({avatars:{1:{card:av('p1')},2:{card:av('p2')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.phase='Main';g.turn=1;g.turnNumber=4;g.firstTurnSiteLock={1:false,2:false};
  g.board.forEach((r,y)=>r.forEach((c,x)=>{c.site={type:'Site',id:'site'+x+y,name:'Plain',controller:1,isWater:true,elements:['Air','Earth','Fire','Water']};}));
  return g;
}
function body(g:Game,name:string,x=1,y=1,player:PlayerId=1){
  const c=unitCard(name),u={...c,id:'unit-'+c.id,kind:'Token',_srcCard:c,_ownerPid:player,x,y,region:'surface',player,
    tapped:false,summonedThisTurn:false,damage:0,carrying:[]} as Token&{_srcCard:typeof c};g.board[y][x].units.push(u);return u;
}
function art(g:Game,name:string,bearer?:Unit,owner:PlayerId=1,x=1,y=1){
  const c=physical(name) as Extract<Card,{kind:'ArtifactCard'}>,isMonument=c.subTypes?.includes('Monument')??false;
  const a:Artifact={...c,id:'art-'+c.id,kind:'Artifact',name,owner,player:bearer?.player??(isMonument?owner:null),
    x:bearer?.x??x,y:bearer?.y??y,region:bearer?.region??'surface',carriedBy:bearer?.id??null,isMonument};
  Object.assign(a,{_srcCard:c,_cardOwnerPid:owner});g.artifacts.push(a);if(bearer)bearer.carrying.push(a.id);else g.board[y][x].artifacts.push(a);
  return a;
}
function hush(g:Game,x:number,y:number){g.auras.push({id:'acid',kind:'Aura',name:'Acid Rain',player:2,element:'Water',cost:3,threshold:{},shape:'single',anchor:{x,y},effect:{silence:true,silenceSitesArtifacts:true}});}
const stored=(a:Artifact)=>(a as any)._algorHand as Card[];
const costSpell=()=>physical('Browse') as Extract<Card,{kind:'Spell'}>;
const ids=(cards:Card[])=>cards.map(c=>c.id);
describe('resources and equipment follow the current realm object',()=>{
  it('Aquamarine Core transfers exactly one mana and one Water with its bearer; loose or silenced it provides neither',()=>{
    const g=board(),a=body(g,'Bosk Troll'),b=body(g,'Brown Bears',1,1,2);
    const manaOnOwnTurn=(pid:PlayerId)=>{const turn=g.turn;g.turn=pid;const mana=availableMana(g,pid);g.turn=turn;return mana;};
    const values=()=>[manaOnOwnTurn(1),manaOnOwnTurn(2),threshold(g,1).Water??0,threshold(g,2).Water??0],base=values();
    const core=art(g,'Aquamarine Core',a),delta=()=>values().map((n,i)=>n-base[i]);
    expect(delta()).toEqual([1,0,1,0]);setArtifactCarrier(g,core,b.id);expect(delta()).toEqual([0,1,0,1]);
    hush(g,1,1);expect(delta()).toEqual([0,0,0,0]);g.auras=[];setArtifactCarrier(g,core,null);expect(delta()).toEqual([0,0,0,0]);
  });
  it('Ether Core provides three only to the controller of a bearer currently in the void',()=>{
    const g=board(),bearer=body(g,'Barging Barghest'),core=art(g,'Ether Core',bearer,2);g.board[1][2].site=null;
    const prior=availableMana(g,1);expect(moveUnitTo(g,bearer,2,1,'void')).toBe(true);expect(availableMana(g,1)).toBe(prior+3);
    moveUnitTo(g,bearer,1,1,'surface');expect(availableMana(g,1)).toBe(prior);
    moveUnitTo(g,bearer,2,1,'void');setArtifactCarrier(g,core,null);expect(availableMana(g,1)).toBe(prior);expect(availableMana(g,2)).toBe(0);
  });
  it('Excalibur adds one power per distinct bearer element and loses its four-element immunity under Silence',async()=>{
    const g=board(),u=body(g,'Azuridge Caravan'),a=art(g,'Excalibur',u),v=body(g,'Black Knight');await handleUnitSummoned(g,1,u,u._srcCard);
    expect(strikeDamagePlus(g,u)).toBe(u.power!+4);damageUnit(g,u,1);expect(u.damage).toBe(0);hush(g,1,1);
    damageUnit(g,u,1);expect(u.damage).toBe(1);expect(strikeDamagePlus(g,u)).toBe(u.power);g.auras=[];
    (g as any)._tempSilencedUnits={[u.id]:g.turnNumber};expect(strikeDamagePlus(g,u)).toBe(u.power!+1);
    damageUnit(g,u,1);expect(u.damage).toBe(2);
    setArtifactCarrier(g,a,v.id);expect(strikeDamagePlus(g,v)).toBe(v.atk!+2);damageUnit(g,v,1);expect(v.damage).toBe(1);
    const sensu=art(g,'Sensu of the Fang');setArtifactCarrier(g,sensu,v.id);
    expect(unitCanCastElement(g,v,'Air',{Air:1})).toBe(true);expect(strikeDamagePlus(g,v)).toBe(v.atk!+3);
    const av=g.avatars[1],base=strikeDamagePlus(g,av);setArtifactCarrier(g,a,av.id);expect(strikeDamagePlus(g,av)).toBe(base);
  });
  it('Torch and Pitchfork benefits its own Ordinary bearer and nearby Ordinary allies only, once per copy',()=>{
    const g=board(),u=body(g,'Bosk Troll',0,1),near=body(g,'Brown Bears',4,2),far=body(g,'Brown Bears',2,1),enemy=body(g,'Brown Bears',0,2,2),below=body(g,'Croll Morlocks',0,1),rare=body(g,'Bane of Aventis',0,1);
    below.region='underwater';art(g,'Magellan Globe');art(g,'Torch and Pitchfork',u);art(g,'Torch and Pitchfork',u);
    expect([u,near,far,enemy,below,rare].map(t=>strikeDamagePlus(g,t)-t.atk!)).toEqual([2,2,0,0,0,0]);
    u._srcCard.rarity='Elite';expect(strikeDamagePlus(g,near)).toBe(near.atk);u._srcCard.rarity='Ordinary';
    hush(g,0,1);expect(strikeDamagePlus(g,near)).toBe(near.atk);
  });
  it.each([1,2] as const)('Torshammar Trinket returns to the physical owner after healing on player %s’s turn',pid=>{
    const g=board();g.turn=pid;const u=body(g,'Bosk Troll',1,1,2),a=art(g,'Torshammar Trinket',u),loose=art(g,'Torshammar Trinket',undefined,2),muted=art(g,'Torshammar Trinket',undefined,1,4,2);
    hush(g,4,2);expect(unitThresholdHPPlus(g,u)).toBe(4);damageUnit(g,u,3);expect(u.damage).toBe(3);endTurnForTest(g);
    expect(g.board[1][1].units).toContain(u);expect(u.damage).toBe(0);expect(unitThresholdHPPlus(g,u)).toBe(3);
    expect(ids(g.handSpells[1])).toContain((a as any)._srcCard.id);expect(ids(g.handSpells[2])).toContain((loose as any)._srcCard.id);
    expect(g.artifacts).toContain(muted);expect(g.cemetery[1]).toHaveLength(0);
  });
  it('keeps turn-long power and Torshammar Trinket through end-phase damage, then heals before both expire',()=>{
    const g=board(),u=body(g,'Bosk Troll',1,1),a=art(g,'Torshammar Trinket',u);
    (u as any)._tempPowerBonus=1;
    const trap=art(g,'Sentinel Trap',undefined,2,0,1);(trap as any)._facing='E';
    expect(unitThresholdHPPlus(g,u)).toBe(5);endTurnForTest(g);
    expect(g.log).toContain('Sentinel Trap fires E, blasting 1 unit(s) at (2, 2) for 4.');
    expect(g.board[1][1].units).toContain(u);expect(u.damage).toBe(0);expect(unitThresholdHPPlus(g,u)).toBe(3);
    expect(ids(g.handSpells[1])).toContain((a as any)._srcCard.id);
  });
});
describe('private hands, cast attribution, tap costs and card zones',()=>{
  it('Char Omphalos draws from its current controller’s book and casts only matching private spells at its own location',async()=>{
    const g=board(),a=art(g,'Char Omphalos',undefined,2),mine=unitCard('Cemetery Rats'),spell=unitCard('Cloud Spirit'),wrong=unitCard('Brown Bears');
    a.player=1;g.decks[1].spellbook=[wrong,spell];g.decks[2].spellbook=[mine];processOmphalosAtEndOfTurn(g,2);expect(g.decks[2].spellbook).toEqual([mine]);
    processOmphalosAtEndOfTurn(g,1);processOmphalosAtEndOfTurn(g,1);expect(stored(a)).toEqual([wrong,spell]);
    expect(collectUnitSideHands(g,1).some(h=>h.unitId===a.id)).toBe(true);expect(collectUnitSideHands(g,2).some(h=>h.unitId===a.id)).toBe(false);
    await beginCastFromAlgorHand(g,1,a,wrong.id);expect(stored(a)).toHaveLength(2);const mana=availableMana(g,1);
    await beginCastFromAlgorHand(g,1,a,spell.id);expect(availableMana(g,1)).toBe(mana-spell.cost);
    expect(g.board[a.y][a.x].units).toContainEqual(expect.objectContaining({name:spell.name,airborne:true,movementPlus:2,_srcCard:expect.objectContaining({id:spell.id})}));
    expect(stored(a)).toEqual([wrong]);destroyArtifact(g,a);expect(ids(g.cemetery[1])).toContain(wrong.id);expect(ids(g.cemetery[2])).toContain((a as any)._srcCard.id);
  });
  it('Thumb Screws counts Avatar casts, not another spellcaster’s casts, and resets on a new turn',async()=>{
    const g=board(),av=g.avatars[1];art(g,'Thumb Screws',undefined,2,av.x,av.y);
    const castMinion=async()=>{const c=unitCard('Bosk Troll');g.handSpells[1].push(c);(g as any)._pendingUnitMode={pid:1,cardId:c.id};await playUnitFromHand(g,1,1,1,'surface');};
    await castMinion();expect(av.life).toBe(19);const mage=body(g,'Broomstick Witch',av.x,av.y),c=unitCard('Cloud Spirit');(mage as any)._morganaHand=[c];
    await beginCastFromMorganaHand(g,1,mage,c.id);await playUnitFromHand(g,1,1,1,'surface');expect(av.life).toBe(19);
    await castMinion();expect(av.life).toBe(17);g.turn=1;g.turnNumber+=2;await castMinion();expect(av.life).toBe(16);
  });
  it('Pnakotic Manuscript reveals and draws the same spell, damages the bearer for its cost, and respects Ward',()=>{
    const g=board(),u=body(g,'Amazon Warriors'),c=costSpell();art(g,'Pnakotic Manuscript',u);g.decks[1].spellbook=[c];
    grantWard(u,1,g);usePnakoticManuscript(g,1,u.id);expect(g.decks[1].spellbook).toEqual([]);expect(ids(g.handSpells[1])).toContain(c.id);
    expect(g.log.some(s=>s.includes('reveals '+c.name))).toBe(true);expect(u.tapped).toBe(true);expect([u.damage,wardCount(u)]).toEqual([0,0]);
    u.tapped=false;const cheap=unitCard('Bosk Troll');g.decks[1].spellbook=[cheap];usePnakoticManuscript(g,1,u.id);expect(u.damage).toBe(2);
  });
  it('Payload Trebuchet pays both taps and the actual discard only for a legal target, hitting each unit there and no other region',async()=>{
    const g=board(),bearer=body(g,'Brown Bears',0,1),assist=body(g,'Bosk Troll',0,1),below=body(g,'Drowned',0,1),a=art(g,'Payload Trebuchet',bearer);
    below.region='underwater';const card=unitCard('Bosk Troll');(card as any)._ownerPid=2;g.handSpells[1]=[card];
    const ally=body(g,'Brown Bears',3,1),enemy=body(g,'Amazon Warriors',3,1,2),deep=body(g,'Drowned',3,1,2);deep.region='underwater';
    await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(card.id);},()=>activatePayloadTrebuchet(g,1,bearer,a));
    const pending=(g as any)._pendingPayloadTrebuchet;expect(pending).toBeDefined();expect(resolvePayloadTrebuchetShot(g,pending,4,1)).toBe(false);
    expect(g.handSpells[1]).toEqual([card]);expect(bearer.tapped||assist.tapped).toBe(false);
    assist.summonedThisTurn=true;expect(resolvePayloadTrebuchetShot(g,pending,3,1)).toBe(false);assist.summonedThisTurn=false;
    expect(resolvePayloadTrebuchetShot(g,pending,3,1)).toBe(true);expect([bearer.tapped,assist.tapped,below.tapped]).toEqual([true,true,false]);
    expect([ally.damage,enemy.damage,deep.damage]).toEqual([2,2,0]);expect(ids(g.cemetery[2])).toContain(card.id);
    expect(resolvePayloadTrebuchetShot(g,pending,3,1)).toBe(false);expect(ally.damage).toBe(2);
  });
});
