import {describe,expect,it} from 'vitest';
import {
  activateArcticFoxFromCemetery,activateRemainingMinionAbility,availableMana,bearserkerTransformOptions,beginCastFromMorganaHand,
  cpuLineTargetsInDirection,cpuTryRemainingMinionTactics,damageUnit,disableUnitUntilNextTurn,fight,fightAsAttack,
  gainMana,handleUnitSummoned,hibernalFreezeActive,isMinionDisabledHere,jormungandLocations,
  KING_KRAKALAK_DAMAGE_GRID,killUnitDirect,mapRowToCard,moveUnitTo,refreshJormungandOccupancy,
  remainingMinionSnowActive,resolveCallOfTheSea,resolveMoveAndAttack,resolvePolarShift,resolveRemainingMinionGenesis,resolveRemainingMinionsEndPhase,
  shootProjectile,siteAbilitiesSuppressedAt,spendMana,startGameForTest,transformBearserkerFromHand,
  unitAbilityValueNow,unitCannotBeDisabled,unitCannotBeModified,unitIsSilenced,unitThresholdHPPlus,
  withCpuResolutionContext,type Artifact,type Card,type Game,type Token,
}from './App';
import {runSpell} from './abilities/spells';
import {returnUnitToOwnerHand,playUnitFromHand} from './App';
import release from './data/releasedCards.json';
type Minion=Extract<Card,{kind:'Unit'}>;
function setup():Game{
  const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',element:'Earth',power:1,life:20,code:'SORCERER'});
  const game=startGameForTest({avatars:{1:{card:avatar('a1')},2:{card:avatar('a2')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  game.turn=1;game.turnNumber=3;game.phase='Main';(game as any)._cpuPlayerIds=[1,2];
  for(let y=0;y<game.height;y++)for(let x=0;x<game.width;x++)game.board[y][x].site={id:`s${x}${y}`,type:'Site',name:'Plain',controller:1,elements:['Earth'],isWater:false};
  gainMana(game,1,20);return game;
}
function card(name:string):Minion{
  const row=release.cards.find(entry=>entry.definition.name===name)?.definition;
  return row?mapRowToCard(row as any)as Minion:{id:`card-${name}`,kind:'Unit',name,element:'Earth',cost:3,power:3,threshold:{},subTypes:['Mortal'],spellcaster:undefined};
}
function add(g:Game,name:string,x=2,y=2,extra:Partial<Token>={}):Token{
  const source=card(name);const unit:Token={...source,id:`unit-${name}-${g.board.flat().flatMap(cell=>cell.units).length}`,kind:'Token',player:1,x,y,region:'surface',tapped:false,summonedThisTurn:false,damage:0,carrying:[],...extra};
  (unit as any)._srcCard=source;(unit as any)._ownerPid=unit.player;g.board[y][x].units.push(unit);return unit;
}
function water(g:Game,x:number,y:number):void{g.board[y][x].site!.elements=['Water'];g.board[y][x].site!.isWater=true;}
const run=<T>(g:Game,fn:()=>T|Promise<T>)=>withCpuResolutionContext(g,fn);

describe('Arctic Fox',()=>{
  it('cannot be disabled by printed abilities or timed effects, but Silence removes its printed immunity',()=>{
    const g=setup(),fox=add(g,'Arctic Fox');handleUnitSummoned(g,1,fox,(fox as any)._srcCard);
    expect(fox.stealth).toBe(true);expect(disableUnitUntilNextTurn(g,fox,2,'Freeze')).toBe(false);
    (fox as any)._timedUnitDisables=[{}];expect(isMinionDisabledHere(g,fox)).toBe(false);
    (g as any)._tempSilencedUnits={[fox.id]:99};expect(unitCannotBeDisabled(g,fox)).toBe(false);expect(isMinionDisabledHere(g,fox)).toBe(true);
  });
  it('banishes the exact cemetery card and grants external immunity and Stealth to an already disabled ally',async()=>{
    const g=setup(),ally=add(g,'Ally');disableUnitUntilNextTurn(g,ally,2,'Freeze');const fox=card('Arctic Fox');g.cemetery[1]=[fox];
    const mana=availableMana(g,1);expect(await activateArcticFoxFromCemetery(g,1,fox.id,ally.id)).toBe(true);
    expect(availableMana(g,1)).toBe(mana-1);expect(g.cemetery[1]).toHaveLength(0);expect(isMinionDisabledHere(g,ally)).toBe(false);expect(ally.stealth).toBe(true);
    (g as any)._tempSilencedUnits={[ally.id]:99};expect(unitCannotBeDisabled(g,ally)).toBe(true);
  });
  it('does not spend mana or banish a Fox for a stale or enemy choice',async()=>{
    const g=setup(),enemy=add(g,'Enemy',2,2,{player:2});const fox=card('Arctic Fox');g.cemetery[1]=[fox];const mana=availableMana(g,1);
    expect(await activateArcticFoxFromCemetery(g,1,fox.id,enemy.id)).toBe(false);expect(availableMana(g,1)).toBe(mana);expect(g.cemetery[1]).toHaveLength(1);
  });
});

describe('Bearserker alternate casting',()=>{
  it('pays only the difference, banishes the old form without deathrites and preserves identity, wounds, sickness, marks and controller',()=>{
    const g=setup();water(g,0,0);water(g,1,0);const target=add(g,'Mortal',2,2,{tapped:true,damage:1,stealth:true});(target as any)._tempPowerBonus=2;(target as any)._ward=1;
    const bear=card('Bearserker');g.handSpells[1]=[bear];const mana=availableMana(g,1),id=target.id;
    expect(transformBearserkerFromHand(g,1,bear.id,target.id)).toBe(true);
    expect(target.id).toBe(id);expect(target.name).toBe('Bearserker');expect(target.tapped).toBe(false);expect(target.damage).toBe(1);expect(target.summonedThisTurn).toBe(false);expect(target.stealth).toBe(true);expect((target as any)._ward).toBe(1);expect((target as any)._tempPowerBonus).toBe(2);
    expect(availableMana(g,1)).toBe(mana-2);expect(g.cemetery[1]).toHaveLength(0);expect(g.handSpells[1]).toHaveLength(0);
  });
  it('requires the two-Water ability threshold and never refunds mana when the old form costs more',()=>{
    const g=setup();water(g,0,0);const target=add(g,'Mortal');const bear=card('Bearserker');g.handSpells[1]=[bear];
    expect(bearserkerTransformOptions(g,1,bear)).toHaveLength(0);water(g,1,0);(target as any)._srcCard.cost=8;
    const mana=availableMana(g,1);expect(transformBearserkerFromHand(g,1,bear.id,target.id)).toBe(true);expect(availableMana(g,1)).toBe(mana);
  });
  it('can transform an enemy Mortal without stealing control, and cannot transform immutable minions',()=>{
    const g=setup();water(g,0,0);water(g,1,0);const enemy=add(g,'Enemy Mortal',2,2,{player:2});const bear=card('Bearserker');g.handSpells[1]=[bear];
    expect(transformBearserkerFromHand(g,1,bear.id,enemy.id)).toBe(true);expect(enemy.player).toBe(2);expect((enemy as any)._ownerPid).toBe(1);
    const immutable=add(g,'Jormungand',0,0),second={...bear,id:'second'};g.handSpells[1]=[second];expect(transformBearserkerFromHand(g,1,second.id,immutable.id)).toBe(false);
  });
  it('keeps Runeling’s Bearserker out of the alternate hand action but allows a normal five-mana summon',async()=>{
    const g=setup();water(g,0,0);water(g,1,0);const rune=add(g,'Runeling',1,1,{spellcaster:true});const mortal=add(g,'Mortal');const bear=card('Bearserker');(rune as any)._morganaHand=[bear];
    const mana=availableMana(g,1);
    expect(bearserkerTransformOptions(g,1,bear)).toEqual([]);
    expect(transformBearserkerFromHand(g,1,bear.id,mortal.id,{source:'morgana',morganaId:rune.id})).toBe(false);
    expect(await cpuTryRemainingMinionTactics(g,1)).toBe(false);
    expect(availableMana(g,1)).toBe(mana);
    expect((rune as any)._morganaHand).toEqual([bear]);
    await run(g,async()=>{
      await beginCastFromMorganaHand(g,1,rune,bear.id);
      await playUnitFromHand(g,1,1,1,'surface');
    });
    expect(g.board[1][1].units.some(u=>u.name==='Bearserker')).toBe(true);
    expect(mortal.name).toBe('Mortal');
    expect(rune.name).toBe('Runeling');
    expect(availableMana(g,1)).toBe(mana-5);
    expect((rune as any)._morganaHand).toHaveLength(0);
    expect(g.handSpells[1]).toHaveLength(0);
  });
});

describe('free projectile and movement abilities',()=>{
  it('Flametongue Newt shoots once on its turn without tapping, even when newly summoned',async()=>{
    const g=setup(),newt=add(g,'Flametongue Newt',1,1,{tapped:true,summonedThisTurn:true}),enemy=add(g,'Enemy',2,1,{player:2,power:10});
    expect(await activateRemainingMinionAbility(g,1,newt.id,{direction:'E'})).toBe(true);expect(enemy.damage).toBe(1);expect(newt.tapped).toBe(true);
    expect(await activateRemainingMinionAbility(g,1,newt.id,{direction:'E'})).toBe(false);g.turnNumber+=2;
    expect(await activateRemainingMinionAbility(g,1,newt.id,{direction:'E'})).toBe(true);expect(enemy.damage).toBe(2);
  });
  it('Sunspear Tribe fires once during a continuous stay; bounce and a paid recast from hand give the new minion its own use',async()=>{
    const g=setup(),tribe=add(g,'Sunspear Tribe',1,1),enemy=add(g,'Enemy',2,1,{player:2,power:10});
    expect(await activateRemainingMinionAbility(g,1,tribe.id,{direction:'E'})).toBe(true);g.turnNumber+=2;
    expect(await activateRemainingMinionAbility(g,1,tribe.id,{direction:'E'})).toBe(false);
    expect(returnUnitToOwnerHand(g,tribe,'return to hand',true)).toBe(true);
    const source=g.handSpells[1].find(c=>c.id===(tribe as any)._srcCard.id)!;expect(source.name).toBe('Sunspear Tribe');
    for(const c of g.board.flat())c.site!.elements=['Fire','Earth','Air','Water'];
    (g as any)._pendingUnitMode={pid:1,cardId:source.id,region:'surface'};
    const before=availableMana(g,1);await run(g,()=>playUnitFromHand(g,1,1,1,'surface'));
    const again=g.board[1][1].units.find(u=>u.name==='Sunspear Tribe')!;expect(again.id).not.toBe(tribe.id);
    expect(availableMana(g,1)).toBeLessThan(before);expect(g.handSpells[1].some(c=>c.id===source.id)).toBe(false);
    expect(await activateRemainingMinionAbility(g,1,again.id,{direction:'E'})).toBe(true);expect(enemy.damage).toBe(2);
    expect(await activateRemainingMinionAbility(g,1,again.id,{direction:'E'})).toBe(false);
  });
  it('printed projectiles stop at the void and Silence prevents their ability',async()=>{
    const g=setup(),newt=add(g,'Flametongue Newt',1,1),enemy=add(g,'Enemy',3,1,{player:2,power:10});g.board[1][2].site=null;
    expect(await activateRemainingMinionAbility(g,1,newt.id,{direction:'E'})).toBe(true);expect(enemy.damage).toBe(0);
    g.turnNumber+=2;(g as any)._tempSilencedUnits={[newt.id]:99};expect(await activateRemainingMinionAbility(g,1,newt.id,{direction:'E'})).toBe(false);
  });
  it('surface projectiles cross Rubble because it is a real land site, not a void',async()=>{
    const g=setup(),newt=add(g,'Flametongue Newt',1,1),enemy=add(g,'Enemy',3,1,{player:2,power:10});g.board[1][2].site!.rubble=true;
    expect(await activateRemainingMinionAbility(g,1,newt.id,{direction:'E'})).toBe(true);expect(enemy.damage).toBe(1);
  });
  it('Swealand Longship moves once to adjacent water without untapping or accepting diagonal land destinations',async()=>{
    const g=setup(),ship=add(g,'Swealand Longship',1,1,{tapped:true});water(g,2,1);water(g,2,2);
    expect(await activateRemainingMinionAbility(g,1,ship.id,{target:{x:2,y:2,region:'surface'}})).toBe(false);
    expect(await activateRemainingMinionAbility(g,1,ship.id,{target:{x:1,y:2,region:'surface'}})).toBe(false);
    expect(await activateRemainingMinionAbility(g,1,ship.id,{target:{x:2,y:1,region:'surface'}})).toBe(true);expect(ship.tapped).toBe(true);expect(ship.x).toBe(2);
    expect(await activateRemainingMinionAbility(g,1,ship.id,{target:{x:2,y:2,region:'surface'}})).toBe(false);
  });
  it('Stiff-pitch Witch atomically taps and banishes a real dead minion, using three orthogonal steps and one region',async()=>{
    const g=setup(),witch=add(g,'Stiff-pitch Witch',0,0),enemy=add(g,'Enemy',2,1,{player:2,power:10}),below=add(g,'Below',2,1,{region:'underground',power:10});const dead=card('Foot Soldier');g.cemetery[2]=[dead];
    expect(await activateRemainingMinionAbility(g,1,witch.id,{target:{x:2,y:2,region:'surface'},deadCardId:dead.id})).toBe(false);expect(witch.tapped).toBe(false);expect(g.cemetery[2]).toHaveLength(1);
    expect(await activateRemainingMinionAbility(g,1,witch.id,{target:{x:2,y:1,region:'surface'},deadCardId:dead.id})).toBe(true);expect(witch.tapped).toBe(true);expect(g.cemetery[2]).toHaveLength(0);expect(enemy.damage).toBe(2);expect(below.damage).toBe(0);
  });
  it('Witch cancellation or a stale cemetery choice never pays the cost',async()=>{
    const g=setup(),witch=add(g,'Stiff-pitch Witch',0,0);const dead=card('Foot Soldier');g.cemetery[1]=[dead];
    expect(await activateRemainingMinionAbility(g,1,witch.id,{},async()=>null)).toBe(false);expect(witch.tapped).toBe(false);expect(g.cemetery[1]).toHaveLength(1);
    expect(await activateRemainingMinionAbility(g,1,witch.id,{deadCardId:dead.id},async()=>{g.cemetery[1]=[];return'1,0';})).toBe(false);expect(witch.tapped).toBe(false);
  });
});

describe('Sissi Marksmen',()=>{
  it.each(['N','S']as const)('shoots %s across top/bottom while preserving CPU prediction',async(direction)=>{
    const g=setup(),y=direction==='N'?0:g.height-1,toY=direction==='N'?g.height-1:0;
    const marksmen=add(g,'Sissi Marksmen',1,y),enemy=add(g,'Enemy',1,toY,{player:2,power:10});
    expect(cpuLineTargetsInDirection(g,1,marksmen,direction)?.target.id).toBe(enemy.id);await shootProjectile(g,1,marksmen.id,direction);expect(enemy.damage).toBe(2);
  });
  it('does not cross left/right edges and obeys Flat Realm Society',async()=>{
    const g=setup(),marksmen=add(g,'Sissi Marksmen',0,1),enemy=add(g,'Enemy',g.width-1,1,{player:2,power:10});await shootProjectile(g,1,marksmen.id,'W');expect(enemy.damage).toBe(0);
    marksmen.tapped=false;g.board[1][0].units=g.board[1][0].units.filter(unit=>unit.id!==marksmen.id);marksmen.x=1;marksmen.y=0;g.board[0][1].units.push(marksmen);
    const across=add(g,'Across',1,g.height-1,{player:2,power:10});add(g,'Flat Realm Society',3,1);await shootProjectile(g,1,marksmen.id,'N');expect(across.damage).toBe(0);
  });
  it('finishes an empty projectile circuit and does not score a Sissi-only hook hit as a useful pull',async()=>{
    const g=setup(),marksmen=add(g,'Sissi Marksmen',0,0);add(g,'Crawling Congregation',0,0);
    expect(cpuLineTargetsInDirection(g,1,marksmen,'N',{damageOverride:1})).toBeNull();
    await shootProjectile(g,1,marksmen.id,'N',{bypassTap:true,damageOverride:1});expect(g.log[0]).toContain('hits nothing');
    const enemy=add(g,'Enemy',0,g.height-1,{player:2,power:10});expect(cpuLineTargetsInDirection(g,1,marksmen,'N',{hook:'meat'})).toBeNull();expect(enemy.damage).toBe(0);
  });
});

describe('snow, freezing and King Krakalak',()=>{
  it('Full-tilt Goliaths snapshots only nearby sites, lasting through its departure until the next own turn',()=>{
    const g=setup(),giants=add(g,'Full-tilt Goliaths',2,2),ally=add(g,'Ally',2,2);resolveRemainingMinionGenesis(g,giants);
    const snow=g.board[1][1].site!,outside=g.board[0][0].site!;expect(siteAbilitiesSuppressedAt(g,1,1,snow)).toBe(true);expect(isMinionDisabledHere(g,ally)).toBe(false);expect(siteAbilitiesSuppressedAt(g,0,0,outside)).toBe(false);
    g.board[2][2].units=g.board[2][2].units.filter(unit=>unit.id!==giants.id);g.turn=2;g.turnNumber++;expect(remainingMinionSnowActive(g,snow)).toBe(true);g.turn=1;g.turnNumber++;expect(remainingMinionSnowActive(g,snow)).toBe(false);
  });
  it('Hibernal Legion freezes its site and other minions here, retaining the freeze after movement but ending when the Legion leaves',async()=>{
    const g=setup(),legion=add(g,'Hibernal Legion'),ally=add(g,'Ally'),below=add(g,'Below',2,2,{region:'underground'}),fox=add(g,'Arctic Fox');
    await resolveRemainingMinionsEndPhase(g,1);expect(isMinionDisabledHere(g,legion)).toBe(false);expect(isMinionDisabledHere(g,ally)).toBe(true);expect(isMinionDisabledHere(g,below)).toBe(false);expect(isMinionDisabledHere(g,fox)).toBe(false);
    expect(hibernalFreezeActive(g,g.board[2][2].site!)).toBe(true);moveUnitTo(g,ally,3,2,'surface');expect(isMinionDisabledHere(g,ally)).toBe(true);
    killUnitDirect(g,legion);expect(isMinionDisabledHere(g,ally)).toBe(false);expect(hibernalFreezeActive(g,g.board[2][2].site!)).toBe(false);
  });
  it('King Krakalak uses the official 5-center/3-nearby grid, sacrifices only its own site and excludes itself and other regions',()=>{
    const g=setup(),king=add(g,'King Krakalak'),here=add(g,'Here',2,2,{power:10}),near=add(g,'Near',1,1,{power:10}),below=add(g,'Below',2,2,{power:10,region:'underground'});
    expect(KING_KRAKALAK_DAMAGE_GRID).toHaveLength(9);resolveRemainingMinionGenesis(g,king);expect(here.damage).toBe(5);expect(near.damage).toBe(3);expect(below.damage).toBe(0);expect(king.damage).toBe(0);expect(g.board[2][2].site!.rubble).toBe(true);
    const bad=add(g,'King Krakalak',3,2);g.board[2][3].site!.controller=2;resolveRemainingMinionGenesis(g,bad);expect(g.board[2][3].site!.rubble).not.toBe(true);
  });
});

describe("Tusslin' Trolls",()=>{
  it('must choose before rolling and strike themselves when alone',async()=>{
    const g=setup();(g as any)._cpuPlayerIds=[];const trolls=add(g,"Tusslin' Trolls");const events:string[]=[];
    await resolveRemainingMinionsEndPhase(g,1,async(_pid,options)=>{events.push('choose');expect(options.options.map(option=>option.value)).toContain(trolls.id);return trolls.id;},()=>{events.push('roll');return 2;});
    expect(events).toEqual(['choose','roll']);expect(trolls.damage).toBe(2);
  });
  it('strikes an adjacent minion, not a diagonal one or an Avatar, and respects damage prevention',async()=>{
    const g=setup(),trolls=add(g,"Tusslin' Trolls"),target=add(g,'Target',3,2,{player:2,power:10}),diagonal=add(g,'Diagonal',3,3,{player:2,power:10});
    await resolveRemainingMinionsEndPhase(g,1,async()=>target.id,()=>4);expect(target.damage).toBe(4);expect(diagonal.damage).toBe(0);expect(trolls.damage).toBe(0);
  });
});

describe('Stomping Mammoth excess damage',()=>{
  it('assigns lethal to every defender before spilling to its own site',()=>{
    const g=setup(),mammoth=add(g,'Stomping Mammoth'),one=add(g,'One',2,2,{player:2,power:1}),two=add(g,'Two',2,2,{player:2,power:2});
    fightAsAttack(g,mammoth,[one,two],true);expect(one.damage).toBe(1);expect(two.damage).toBe(2);expect(g.avatars[1].life).toBe(19);
  });
  it('does not spill while defending or while some defender still needs assigned lethal damage',()=>{
    const g=setup(),mammoth=add(g,'Stomping Mammoth'),one=add(g,'One',2,2,{player:2,power:1}),large=add(g,'Large',2,2,{player:2,power:5});
    fightAsAttack(g,mammoth,[one,large],true);expect(large.damage).toBe(3);expect(g.avatars[1].life).toBe(20);
    const other=add(g,'Stomping Mammoth',1,1),victim=add(g,'Victim',1,1,{player:2,power:1});fight(g,other,[victim],true);expect(g.avatars[1].life).toBe(20);
  });
  it('applies first-strike overflow and does not let user allocations bypass other defenders',()=>{
    const g=setup(),mammoth=add(g,'Stomping Mammoth',2,2,{strikeFirst:true} as any),one=add(g,'One',2,2,{player:2,power:1}),two=add(g,'Two',2,2,{player:2,power:2});
    (g as any)._pendingStrikeAllocation={attackerId:mammoth.id,first:{[one.id]:4,[two.id]:0}};fightAsAttack(g,mammoth,[one,two],true);expect(two.damage).toBe(2);expect(g.avatars[1].life).toBe(19);expect(mammoth.damage).toBe(0);
  });
});

describe('Jormungand outer-location identity',()=>{
  it('occupies all perimeter surface/subsurface/void locations as one immutable unit, never interior squares',()=>{
    const g=setup();water(g,0,0);g.board[0][1].site=null;const serpent=add(g,'Jormungand');handleUnitSummoned(g,1,serpent,(serpent as any)._srcCard);
    const locations=jormungandLocations(g);expect((serpent as any)._multiTileLocations).toEqual(locations);expect(locations).toHaveLength(27);
    expect(locations).toContainEqual({x:0,y:0,region:'underwater'});expect(locations).toContainEqual({x:1,y:0,region:'void'});expect(locations.some(location=>location.x===2&&location.y===2)).toBe(false);
    expect(g.board[2][2].units.some(unit=>unit.id===serpent.id)).toBe(false);expect(unitCannotBeModified(g,serpent)).toBe(true);expect(disableUnitUntilNextTurn(g,serpent,2,'Freeze')).toBe(false);
    (g as any)._tempSilencedUnits={[serpent.id]:99};expect(unitIsSilenced(g,serpent)).toBe(false);expect(moveUnitTo(g,serpent,2,2,'surface')).toBe(false);
  });
  it('reconciles all locations after a perimeter site changes and removes every copy on death exactly once',()=>{
    const g=setup(),serpent=add(g,'Jormungand');handleUnitSummoned(g,1,serpent,(serpent as any)._srcCard);water(g,0,0);g.board[0][1].site=null;refreshJormungandOccupancy(g);
    expect((serpent as any)._multiTileLocations).toContainEqual({x:0,y:0,region:'underwater'});damageUnit(g,serpent,10,{isDamage:true});
    expect(g.board.flat().flatMap(cell=>cell.units).filter(unit=>unit.id===serpent.id)).toHaveLength(0);expect(g.cemetery[1].filter(card=>card.name==='Jormungand')).toHaveLength(1);
  });
  it('can attack at a distant occupied edge without moving its body or triggering entry effects',async()=>{
    const g=setup(),serpent=add(g,'Jormungand');handleUnitSummoned(g,1,serpent,(serpent as any)._srcCard);const enemy=add(g,'Enemy',4,3,{player:2,power:1,tapped:true});g.avatars[2].tapped=true;
    await run(g,()=>resolveMoveAndAttack(g,1,serpent.id,{x:4,y:3,region:'surface'},{preferredTargetUnitId:enemy.id}));
    expect(g.cemetery[2].some(card=>card.name==='Enemy')).toBe(true);expect((serpent as any)._multiTileLocations).toEqual(jormungandLocations(g));expect(g.log.some(line=>/^Jormungand moves/.test(line))).toBe(false);
  });
  it('adds each occupied rim location hit by a grid, then removes the single minion once',()=>{
    const g=setup(),serpent=add(g,'Jormungand');handleUnitSummoned(g,1,serpent,(serpent as any)._srcCard);const king=add(g,'King Krakalak',1,1);resolveRemainingMinionGenesis(g,king);
    expect(serpent.damage).toBe(15);expect(g.cemetery[1].filter(card=>card.name==='Jormungand')).toHaveLength(1);
  });
  it('survives forced submerging without gaining Submerge, tapping, or collapsing its outer body',async()=>{
    const g=setup();water(g,0,0);const serpent=add(g,'Jormungand');handleUnitSummoned(g,1,serpent,(serpent as any)._srcCard);
    const locations=structuredClone((serpent as any)._multiTileLocations);
    await runSpell(g,1,{name:'Stormy Seas',spellCode:'STORMY_SEAS'},{kind:'click',x:0,y:0});
    expect((serpent as any)._multiTileLocations).toEqual(locations);expect(serpent.tapped).toBe(false);expect(serpent.damage).toBe(0);expect(unitAbilityValueNow(g,serpent,'submerge')).toBe(0);
    expect(resolveCallOfTheSea(g,1,0,0)).toBe(true);expect((serpent as any)._multiTileLocations).toEqual(locations);expect(g.cemetery[1].some(card=>card.name==='Jormungand')).toBe(false);
  });
  it('survives changed perimeter terrain and continues occupying its complete new outer regions',()=>{
    const g=setup();water(g,0,0);g.board[0][1].site=null;const serpent=add(g,'Jormungand');handleUnitSummoned(g,1,serpent,(serpent as any)._srcCard);
    expect(resolvePolarShift(g,1,'N')).toBe(true);expect((serpent as any)._multiTileLocations).toEqual(jormungandLocations(g));
    expect(g.cemetery[1].some(card=>card.name==='Jormungand')).toBe(false);expect(g.banished[1].some(card=>card.name==='Jormungand')).toBe(false);expect(serpent.damage).toBe(0);
  });
});

describe('remaining minion CPU actions',()=>{
  it('uses a free Newt projectile without expending its normal tap',async()=>{
    const g=setup(),newt=add(g,'Flametongue Newt',1,1),enemy=add(g,'Enemy',2,1,{player:2,power:10});
    expect(await run(g,()=>cpuTryRemainingMinionTactics(g,1))).toBe(true);expect(enemy.damage).toBe(1);expect(newt.tapped).toBe(false);
  });
  it('uses discounted Bearserker transformation when it cannot afford the normal five-mana cast',async()=>{
    const g=setup();water(g,0,0);water(g,1,0);const mortal=add(g,'Mortal',2,2,{tapped:true,power:1});const bear=card('Bearserker');g.handSpells[1]=[bear];spendMana(g,1,availableMana(g,1)-2);
    expect(await run(g,()=>cpuTryRemainingMinionTactics(g,1))).toBe(true);expect(mortal.name).toBe('Bearserker');expect(availableMana(g,1)).toBe(0);
  });
  it('uses a Witch blast against a valuable enemy and pays its real tap/cemetery cost',async()=>{
    const g=setup(),witch=add(g,'Stiff-pitch Witch',0,0),enemy=add(g,'Enemy',1,0,{player:2,power:2});g.cemetery[2]=[card('Dead')];
    moveUnitTo(g,g.avatars[2],4,3,'surface');
    expect(await run(g,()=>cpuTryRemainingMinionTactics(g,1))).toBe(true);expect(witch.tapped).toBe(true);expect(g.cemetery[2].some(card=>card.name==='Dead')).toBe(false);expect(enemy.damage).toBe(2);
  });
  it('uses Arctic Fox to free an important disabled ally without modifying its main hand',async()=>{
    const g=setup(),ally=add(g,'Ally',1,1);disableUnitUntilNextTurn(g,ally,2,'Freeze');g.cemetery[1]=[card('Arctic Fox')];
    expect(await run(g,()=>cpuTryRemainingMinionTactics(g,1))).toBe(true);expect(isMinionDisabledHere(g,ally)).toBe(false);expect(ally.stealth).toBe(true);expect(g.handSpells[1]).toHaveLength(0);
  });
  it('uses the Longship free move toward the opposing Avatar and preserves its tap status',async()=>{
    const g=setup(),ship=add(g,'Swealand Longship',2,2,{tapped:true});water(g,2,1);
    expect(await run(g,()=>cpuTryRemainingMinionTactics(g,1))).toBe(true);expect(ship.y).toBe(1);expect(ship.tapped).toBe(true);
  });
});
