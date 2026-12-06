import { describe, expect, it } from 'vitest';
import {
  collectUnitSideHands, damageUnit, dustDevilPreventsDamage, fight, fightAsAttack, handleUnitSummoned,
  isMinionDisabledHere, moveUnitTo, myrmidonsLandSpanBonus, neighborsFor,
  resolveMoveAndAttack, resolveReleasedMinionGenesis, startGameForTest, unitAbilityValueNow, unitThresholdHPPlus,
  withCpuResolutionContext, withLiveGameProviderForTest,
  type Card, type Game, type Token,
} from './App';

type Minion = Extract<Card, {kind: 'Unit'}>;
function setup(): Game {
  const avatar = (id: string): Extract<Card, {kind:'Avatar'}> => ({id, kind:'Avatar', name:'Sorcerer', element:'Earth', power:1, life:20, code:'SORCERER'});
  const game = startGameForTest({avatars:{1:{card:avatar('a1')}, 2:{card:avatar('a2')}}, decks:{1:{atlas:[], spellbook:[]},2:{atlas:[],spellbook:[]}}});
  game.turn = 1; game.turnNumber = 1; game.phase = 'Main';
  game.firstTurnSiteLock = {1:false,2:false};
  for (let y=0;y<game.height;y++) for (let x=0;x<game.width;x++) {
    game.board[y][x].site = {id:`s${x}${y}`, type:'Site', name:'Plain', controller:1, elements:['Earth'], isWater:false};
  }
  return game;
}
function add(game: Game, name: string, x=2, y=2, extra: Partial<Token> = {}): Token {
  const token: Token = {id:`${name}-${game.board.flat().flatMap(cell=>cell.units).length}`, kind:'Token', name, element:'Earth', player:1, x,y,
    region:'surface', tapped:false, power:5, damage:0, carrying:[], summonedThisTurn:false, ...extra};
  (token as any)._srcCard = {id:`${token.id}-card`, kind:'Unit', name, element:'Earth', cost:1, power:token.power, threshold:{}, text:''};
  game.board[y][x].units.push(token);
  return token;
}
function site(id: string): Extract<Card, {kind:'Site'}> {
  return {id,kind:'Site',name:'Vantage Hills',elements:['Air'],text:'',siteGenesis:undefined};
}

describe('released Frost Mage vs Lavamancer minions', () => {
  it('keeps CPU minion Genesis in its working clone despite an installed original live-state provider',async()=>{
    const base=setup();(base as any)._cpuPlayerIds=[1,2];
    add(base,'Hailstriker');add(base,'Enemy',3,2,{player:2});
    const before=JSON.stringify(base);const working=structuredClone(base);
    await withLiveGameProviderForTest(base,()=>withCpuResolutionContext(working,async()=>{
      const hail=working.board[2][2].units.find(unit=>unit.name==='Hailstriker') as Token;
      await resolveReleasedMinionGenesis(working,hail);
    }));
    expect(JSON.stringify(base)).toBe(before);
    const enemy=working.board[2][3].units.find(unit=>unit.name==='Enemy') as Token;
    expect(enemy.damage).toBe(1);expect(isMinionDisabledHere(working,enemy)).toBe(true);
  });

  it('Highgate Guide protects nearby allies, including itself, from site damage but not spells', () => {
    const game=setup();
    const guide=add(game,'Highgate Guide',2,2);
    const ally=add(game,'Ally',3,3);
    const enemy=add(game,'Enemy',3,3,{player:2});
    const below=add(game,'Below',2,2,{region:'underground'});
    const sourceSite=game.board[2][2].site!;
    for (const unit of [guide,ally,enemy,below]) damageUnit(game,unit,1,{sourceSite});
    expect(guide.damage).toBe(0); expect(ally.damage).toBe(0);
    expect(enemy.damage).toBe(1); expect(below.damage).toBe(1);
    damageUnit(game,ally,1,{isDamage:true}); expect(ally.damage).toBe(1);
    (guide as any)._timedUnitDisables=[{expiresOnPid:1,appliedTurnNumber:1,source:'test'}];
    damageUnit(game,ally,1,{sourceSite}); expect(ally.damage).toBe(2);
  });

  it('Jussi Puffins connect all four edges on the surface and underwater, but Silence removes the permission', () => {
    const game=setup(); const puffins=add(game,'Jussi Puffins',0,0,{airborne:true,submerge:true,power:2});
    expect(neighborsFor(puffins,game)).toContainEqual({x:game.width-1,y:0,region:'surface'});
    expect(neighborsFor(puffins,game)).toContainEqual({x:0,y:game.height-1,region:'surface'});
    for (const row of game.board) for (const cell of row) cell.site!.isWater=true;
    puffins.region='underwater';
    expect(neighborsFor(puffins,game)).toContainEqual({x:game.width-1,y:0,region:'underwater'});
    (game as any)._tempSilencedUnits={[puffins.id]:10};
    expect(neighborsFor(puffins,game)).not.toContainEqual({x:game.width-1,y:0,region:'underwater'});
  });

  it('Myrmidons count the connected span of land, including Rubble, and share dynamic attack and life', () => {
    const game=setup();
    for (const row of game.board) for (const cell of row) cell.site=null;
    for (const [x,y] of [[1,1],[2,1],[2,2]]) game.board[y][x].site={id:`land${x}${y}`,type:'Site',name:'Plain',controller:1,elements:[],isWater:false};
    game.board[1][1].site!.rubble=true;
    game.board[2][3].site={id:'water',type:'Site',name:'Water',controller:1,elements:['Water'],isWater:true};
    const ants=add(game,'Myrmidons',2,2,{power:0,burrowing:true});
    expect(myrmidonsLandSpanBonus(game,ants)).toBe(3); expect(unitThresholdHPPlus(game,ants)).toBe(3);
    const target=add(game,'Target',2,2,{player:2,power:20});
    fight(game,ants,[target],true); expect(target.damage).toBe(3);
    (game as any)._tempSilencedUnits={[ants.id]:10}; expect(myrmidonsLandSpanBonus(game,ants)).toBe(0);
  });

  it('Nanurluk gains Charge only while a Bear or site remains in its cemetery', () => {
    const game=setup(); const bear=add(game,'Nanurluk',2,2,{charge:true});
    handleUnitSummoned(game,1,bear,(bear as any)._srcCard as Minion);
    expect(bear.summonedThisTurn).toBe(true); expect(unitAbilityValueNow(game,bear,'charge')).toBe(0);
    game.cemetery[1].push(site('dead-site')); expect(unitAbilityValueNow(game,bear,'charge')).toBe(1);
    game.cemetery[1]=[]; expect(unitAbilityValueNow(game,bear,'charge')).toBe(0);
    (bear as any)._externalAbilityGrants={charge:1}; expect(unitAbilityValueNow(game,bear,'charge')).toBe(1);
  });

  it('Runeling privately draws exactly one spellbook card, including non-magic spells, without changing the main hand', async () => {
    const game=setup(); const runeling=add(game,'Runeling');
    const secret: Minion={id:'secret',kind:'Unit',name:'Foot Soldier',element:'Earth',cost:1,power:1,threshold:{},spellcaster:undefined};
    game.decks[1].spellbook=[secret,{...secret,id:'next'}];
    const mainHand=game.handSpells[1].length;
    await resolveReleasedMinionGenesis(game,runeling);
    const side=collectUnitSideHands(game,1).find(hand=>hand.unitName==='Runeling');
    expect(side?.cards.map(card=>card.id)).toEqual(['secret']);
    expect(game.decks[1].spellbook).toHaveLength(1); expect(game.handSpells[1]).toHaveLength(mainHand);
    await resolveReleasedMinionGenesis(game,runeling); expect(game.decks[1].spellbook).toHaveLength(1);
  });

  it('Slag Slug damages the origin after leaving, not itself or the destination, and not for changing regions in place', () => {
    const game=setup(); const slug=add(game,'Slag Slug');
    const behind=add(game,'Behind'); const below=add(game,'Below',2,2,{region:'underground'});
    const ahead=add(game,'Ahead',3,2);
    expect(moveUnitTo(game,slug,3,2,'surface')).toBe(true);
    expect(behind.damage).toBe(2); expect(below.damage).toBe(0); expect(slug.damage).toBe(0); expect(ahead.damage).toBe(0);
    expect(moveUnitTo(game,slug,3,2,'underground')).toBe(true); expect(ahead.damage).toBe(0);
  });

  it('Emberleaf Dryad plays the actual top Atlas card to chosen adjacent Rubble with complete friendly-site metadata', async () => {
    const game=setup(); const dryad=add(game,'Emberleaf Dryad');
    game.board[2][3].site!.rubble=true;
    game.decks[1].atlas=[site('top'),{...site('next'),name:'Cornerstone'}];
    await resolveReleasedMinionGenesis(game,dryad,async()=> '3,2');
    const placed=game.board[2][3].site!;
    expect(placed.name).toBe('Vantage Hills'); expect(placed.controller).toBe(1); expect(placed.rubble).toBe(false);
    expect((placed as any)._srcCard.id).toBe('top'); expect((placed as any)._pos).toEqual({x:3,y:2});
    expect(game.decks[1].atlas[0].id).toBe('next');
  });

  it('Emberleaf Dryad cannot consume a changed top Atlas card while its choice is open', async () => {
    const game=setup(); const dryad=add(game,'Emberleaf Dryad');
    game.board[2][3].site!.rubble=true; game.decks[1].atlas=[site('old-top')];
    await resolveReleasedMinionGenesis(game,dryad,async()=> {game.decks[1].atlas=[site('new-top')]; return '3,2';});
    expect(game.board[2][3].site!.rubble).toBe(true); expect(game.decks[1].atlas[0].id).toBe('new-top');
  });

  it('Reed Cord Measurer offers both normal site play and site draw without tapping the Avatar', async () => {
    const game=setup(); const measurer=add(game,'Reed Cord Measurer');
    game.board[2][3].site=null; game.handAtlas[1]=[site('hand-site')]; game.decks[1].atlas=[site('draw-site')];
    await resolveReleasedMinionGenesis(game,measurer,async(_pid,options)=>options.options.find(option=>option.label.includes('at Tile 14'))?.value ?? options.options[0].value);
    expect((game.board[2][3].site as any)?.name).toBe('Vantage Hills'); expect(game.handAtlas[1]).toHaveLength(0);
    expect(game.avatars[1].tapped).toBe(false);
    const next=add(game,'Reed Cord Measurer',1,1);
    await resolveReleasedMinionGenesis(game,next,async()=> 'draw'); expect(game.handAtlas[1][0].id).toBe('draw-site');
  });

  it('Hailstriker damages and disables all minions, not Avatars or another region, at its chosen location', async () => {
    const game=setup(); const hail=add(game,'Hailstriker');
    const enemy=add(game,'Enemy',3,2,{player:2}); const ally=add(game,'Ally',3,2);
    const below=add(game,'Below',3,2,{region:'underground'});
    const avatar=game.avatars[2]; const life=avatar.life;
    game.board[avatar.y][avatar.x].units=game.board[avatar.y][avatar.x].units.filter(unit=>unit.id!==avatar.id);
    avatar.x=3;avatar.y=2;game.board[2][3].units.push(avatar);
    await resolveReleasedMinionGenesis(game,hail,async()=> '3,2');
    expect(enemy.damage).toBe(1); expect(ally.damage).toBe(1); expect(below.damage).toBe(0); expect(avatar.life).toBe(life);
    expect(isMinionDisabledHere(game,enemy)).toBe(true); expect(isMinionDisabledHere(game,ally)).toBe(true);
    expect(isMinionDisabledHere(game,below)).toBe(false);
  });

  it('A Yeti So Shy uses generic Outerbound and cannot acquire printed Stealth when summoned in the interior', () => {
    const game=setup(); const yeti=add(game,'A Yeti So Shy',2,2);
    const card={...(yeti as any)._srcCard,text:'Stealth, Outerbound',stealth:true}; (yeti as any)._srcCard=card;
    handleUnitSummoned(game,1,yeti,card); expect(isMinionDisabledHere(game,yeti)).toBe(true); expect(yeti.stealth).toBe(false);
    moveUnitTo(game,yeti,0,2,'surface'); expect(isMinionDisabledHere(game,yeti)).toBe(false); expect(yeti.stealth).toBe(false);
  });

  it('Dust Devil prevents damage only during a real attack and restores attack state afterward', () => {
    const game=setup(); const devil=add(game,'Dust Devil',2,2,{power:10}); const defender=add(game,'Defender',2,2,{player:2,power:1});
    expect(dustDevilPreventsDamage(game,devil)).toBe(false);
    fightAsAttack(game,devil,[defender],true); expect(devil.damage).toBe(0);
    expect(dustDevilPreventsDamage(game,devil)).toBe(false); expect((game as any)._attackingUnitIds).toBeUndefined();
    damageUnit(game,devil,1,{isDamage:true}); expect(devil.damage).toBe(1);
  });

  it('Dust Devil prevents damage from Free City when it defends during the normal fight', async () => {
    const game=setup(); game.turn=2; (game as any)._opponentType='cpu'; (game as any)._cpuPlayerIds=[1,2];
    game.board[2][2].site!.name='Free City'; game.board[2][2].site!.controller=1;
    const devil=add(game,'Dust Devil',2,2,{player:2,power:10}); const target=add(game,'Target',2,2,{power:1,tapped:true});
    game.avatars[1].tapped=true;
    await withCpuResolutionContext(game, () =>
      resolveMoveAndAttack(game,2,devil.id,{x:2,y:2,region:'surface'},{preferredTargetUnitId:target.id}));
    expect(game.log.some(line=>line.includes('Defenders: Free City'))).toBe(true);
    expect(game.avatars[1].life).toBe(10);
    expect(devil.damage).toBe(0); expect((game as any)._attackingUnitIds).toBeUndefined();
    damageUnit(game,devil,1,{isDamage:true}); expect(devil.damage).toBe(1);
  });

  it('Dust Devil is not attacking when it abstains after a step and an enemy intercepts',async()=>{
    const game=setup();game.turn=2;(game as any)._opponentType='cpu';(game as any)._cpuPlayerIds=[1,2];
    const devil=add(game,'Dust Devil',2,2,{player:2,power:10});add(game,'Interceptor',3,2,{power:1});
    await withCpuResolutionContext(game,()=>resolveMoveAndAttack(game,2,devil.id,{x:3,y:2,region:'surface'},{skipAttack:true}));
    expect(game.log.some(line=>line.includes('intercepts'))).toBe(true);
    expect(devil.damage).toBe(1);expect((game as any)._attackingUnitIds).toBeUndefined();
  });

  it('Gnarled Laborers untap only for actual damage, once per turn', () => {
    const game=setup(); const laborers=add(game,'Gnarled Laborers',2,2,{tapped:true,power:20});
    damageUnit(game,laborers,0,{isDamage:true}); expect(laborers.tapped).toBe(true);
    damageUnit(game,laborers,1,{isDamage:true}); expect(laborers.tapped).toBe(false);
    laborers.tapped=true; damageUnit(game,laborers,1,{isDamage:true}); expect(laborers.tapped).toBe(true);
    game.turnNumber++; damageUnit(game,laborers,1,{isDamage:true}); expect(laborers.tapped).toBe(false);
  });

  it('Gnarled Laborers cannot re-label a later hit as their first damage after Silence ends', () => {
    const game=setup(); const laborers=add(game,'Gnarled Laborers',2,2,{tapped:true,power:20});
    (game as any)._tempSilencedUnits={[laborers.id]:10};
    damageUnit(game,laborers,1,{isDamage:true}); expect(laborers.tapped).toBe(true);
    delete (game as any)._tempSilencedUnits;
    damageUnit(game,laborers,1,{isDamage:true}); expect(laborers.tapped).toBe(true);
  });
});
