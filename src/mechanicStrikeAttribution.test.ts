import { expect, it, vi } from 'vitest';
import {
  damageUnit, fight, grantWard, handleUnitSummoned, startGameForTest, strikeDamagePlus, unitThresholdHPPlus,
  withModalQueueForTest, type Card, type Game, type Token,
  enforceUnitRegionSurvival, withSimultaneousDamage, killUnitDirect, resolveMoveAndAttack, tapUnitInRealm,
} from './App';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', code: 'SORCERER', life: 20, power: 0,
});
function table() {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 4;
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { type: 'Site', name: 'Steppe', id: `site-${x}-${y}`, controller: 1, isWater: false, elements: ['Earth'] };
  }));
  return g;
}
function creature(g: Game, name: string, player: 1 | 2, power: number, x = 1, y = 1, extra: Partial<Token> = {}) {
  const id = `${name}-${player}-${x}-${y}`;
  const card: Extract<Card,{kind:'Unit'}> = { id: 'physical-' + id, name, kind: 'Unit', cost: 1, power, element: 'Earth', threshold: {}, spellcaster: undefined };
  const token: Token & { _srcCard: typeof card } = { kind: 'Token', id, name, x, y, region: 'surface', player, power,
    carrying: [], damage: 0, tapped: false, element: 'Earth', _srcCard: card, ...extra };
  g.board[y][x].units.push(token);
  return token;
}
it.each(['Blood Ravens', 'Daperyll Vampire'])('%s heals for its own counterstrike, never the other defender’s', name => {
  const g = table(); g.avatars[2].life = 6;
  const target = creature(g, 'Soldier', 1, 1, 1, 1, { atk: 0, def: 10 });
  fight(g, target, [creature(g, 'Ally', 2, 3), creature(g, name, 2, 2)], true);
  expect(target.damage).toBe(5); expect(g.avatars[2].life).toBe(8);
});
it('applies Ironclad to each source before awarding either defender life', () => {
  const g = table(); g.avatars[2].life = 6; g.avatars[1].name = 'Ironclad';
  fight(g, g.avatars[1], [creature(g, 'Blood Ravens', 2, 1), creature(g, 'Daperyll Vampire', 2, 4)], true);
  expect(g.avatars[1].life).toBe(18); expect(g.avatars[2].life).toBe(8);
});
it.each(['ward', 'turtles'])('a simultaneous %s shield stops every counterstrike and all drain', shield => {
  const g = table(); g.avatars[2].life = 6;
  const target = creature(g, shield === 'turtles' ? 'Tufted Turtles' : 'Soldier', 1, 8, 1, 1, { atk: 0 });
  if (shield === 'ward') grantWard(target);
  fight(g, target, [creature(g, 'Blood Ravens', 2, 2), creature(g, 'Daperyll Vampire', 2, 3)], true);
  expect(target.damage).toBe(0); expect(g.avatars[2].life).toBe(6);
});
it.each([2, 3])('Hydra actually takes simultaneous strikes, then heals only if alive (each deals %i)', power => {
  const g = table(); g.avatars[2].life = 6;
  const hydra = creature(g, 'Seirawan Hydra', 1, 6, 1, 1, { atk: 0, def: 6 });
  const first = creature(g, 'Blood Ravens', 2, power), second = creature(g, 'Daperyll Vampire', 2, power);
  fight(g, hydra, [first, second], true);
  expect(g.avatars[2].life).toBe(6 + 2 * power);
  expect(g.cemetery[1].some(card => card.id === hydra._srcCard.id)).toBe(power === 3);
  if (power === 2) expect(hydra.damage).toBe(0);
  else expect(g.queue).toContainEqual({ type: 'UNIT_DIED', unitId: hydra.id, killerIds: [first.id, second.id] });
});
it.each(['choose', 'decline', 'gone'])('Bitter Departed offers all live prior-turn killers and strikes only the selected one: %s', async mode => {
  const g = table();
  const prior = creature(g, 'First killer', 2, 5, 2, 1), prior2 = creature(g, 'Second killer', 2, 5, 3, 1);
  for (const [i, killer] of [prior, prior2].entries()) damageUnit(g, creature(g, 'Lost-' + i, 1, 1), 1, { sourceUnit: killer, isDamage: true });
  g.turnNumber++;
  damageUnit(g, creature(g, 'Lost now', 1, 1), 1, { sourceUnit: creature(g, 'This-turn killer', 2, 5), isDamage: true });
  const spirit = creature(g, 'Bitter Departed', 1, 2);
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw Error(req.title);
    expect(req.options.map(o => o.value)).toEqual([prior.id, prior2.id]);
    if (mode === 'gone') g.board[1][2].units = g.board[1][2].units.filter(u => u !== prior);
    req.resolve(mode === 'decline' ? null : prior.id);
  }, async () => { await handleUnitSummoned(g, 1, spirit, spirit._srcCard); });
  expect(spirit.x).toBe(mode === 'choose' ? 2 : 1);
  expect(spirit.tapped).toBe(false); expect(spirit.damage).toBe(0);
  expect(prior.damage).toBe(mode === 'choose' ? 2 : 0); expect(prior2.damage).toBe(0);
});

it.each(['ability', 'ranged', 'defense'])('Blunderbore credits a Giant’s %s kill and banishes the dead card exactly once', method => {
  const g = table();
  creature(g, 'Blunderbore', 2, 5, 2, 1, { subTypes: ['Giant'] });
  const giant = creature(g, 'Giant', 2, 3, 1, 1, { subTypes: ['Giant'], atk: 3, def: 5 });
  const victim = creature(g, 'Stolen enemy', 1, 1);
  (victim as any)._ownerPid = 2;
  if (method === 'defense') fight(g, victim, [creature(g, 'Helper', 2, 1), giant], true);
  else damageUnit(g, victim, 3, method === 'ranged' ? { isRangedStrike: true, sourceUnit: giant } : { sourceUnit: giant, isDamage: true });
  expect([...g.cemetery[1], ...g.cemetery[2]].map(card => card.id)).not.toContain(victim._srcCard.id);
  expect(g.banished[2].map(card => card.id)).toEqual([victim._srcCard.id]);
  expect(strikeDamagePlus(g, giant)).toBe(4); expect(unitThresholdHPPlus(g, giant)).toBe(6);
});
it('only a live Blunderbore ability grants the allied Giant its reward', () => {
  const g = table();
  const blunder = creature(g, 'Blunderbore', 2, 5, 2, 1, { subTypes: ['Giant'] });
  (g as any)._tempSilencedUnits = { [blunder.id]: g.turnNumber };
  const giant = creature(g, 'Giant', 2, 4, 1, 1, { subTypes: ['Giant'] });
  const victim = creature(g, 'Enemy', 1, 1);
  damageUnit(g, victim, 2, { sourceUnit: giant, isDamage: true });
  expect(g.cemetery[1].map(card => card.id)).toEqual([victim._srcCard.id]); expect(g.banished[1]).toHaveLength(0);
  expect(strikeDamagePlus(g, giant)).toBe(4);
});
it('lets the controller pick the Giant that actually banishes a jointly-killed minion', async () => {
  const g = table();
  const giant = creature(g, 'Blunderbore', 1, 5, 2, 1, { subTypes: ['Giant'] });
  const other = creature(g, 'Other Giant', 1, 4, 1, 1, { subTypes: ['Giant'] });
  const victim = creature(g, 'Attacker', 2, 8, 1, 1, { atk: 0, def: 8 });
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Blunderbore') throw Error(req.title);
    req.resolve(other.id);
  }, async () => { fight(g, victim, [giant, other], true); await Promise.resolve(); await Promise.resolve(); });
  expect(g.banished[2].map(card => card.id)).toEqual([victim._srcCard.id]);
  expect(strikeDamagePlus(g, giant)).toBe(5); expect(strikeDamagePlus(g, other)).toBe(5);
});

function addIdol(g: Game, x: number, y: number, region: 'surface'|'underground'='surface') {
  g.artifacts.push({ id: `idol-${x}-${region}`, name:'False Idol', kind:'Artifact', x, y, region, player:1, owner:1 });
  for(let i=0;i<4;i++) g.decks[2].spellbook.push({id:'draw-'+i,kind:'Spell',name:'Zap!',cost:1,element:'Air',threshold:{}});
}
it.each([0,3])('False Idol checks the paid tap at the origin of a moving attack, not its destination (Idol at %i)', async idolX=>{
  const g=table(); addIdol(g,idolX,1);
  const u=creature(g,'Mover',1,2,1,1), foe=creature(g,'Target',2,1,2,1);
  await withModalQueueForTest(req=>{
    if(req.kind==='confirm')req.resolve(req.title!=='Defend');else throw Error(req.title);
  },async()=>{await resolveMoveAndAttack(g,1,u.id,foe,{preferredTargetUnitId:foe.id});});
  expect(u.x).toBe(2); expect(g.handSpells[2]).toHaveLength(idolX===0?1:0);
});
it('False Idol sees repeated tap/untap transitions without any renders, but not entry tapped or another region',async()=>{
  const g=table(); addIdol(g,1,1); const u=creature(g,'Sleeper',1,2);
  creature(g,'Winter Nymph',1,3,1,2);
  await handleUnitSummoned(g,1,u,u._srcCard); expect(u.tapped).toBe(true); expect(g.handSpells[2]).toHaveLength(0);
  tapUnitInRealm(g,u); u.tapped=false; tapUnitInRealm(g,u); u.tapped=false; tapUnitInRealm(g,u);
  u.tapped=false;u.region='underground';tapUnitInRealm(g,u);
  expect(g.handSpells[2]).toHaveLength(2);
});
it('a cancelled stationary attack pays no tap and triggers no False Idol',async()=>{
  const g=table(); addIdol(g,1,1);const u=creature(g,'Mover',1,2),foe=creature(g,'Target',2,1);
  await withModalQueueForTest(req=>{if(req.kind==='confirm')req.resolve(false);else throw Error(req.title);},
    async()=>{await resolveMoveAndAttack(g,1,u.id,foe,{preferredTargetUnitId:foe.id});});
  expect(u.tapped).toBe(false);expect(g.handSpells[2]).toHaveLength(0);
});
it.each(['underground','underwater'] as const)('Black Cat in an unsafe %s location loses its remaining lives after the other Deathrite', async region=>{
  const g=table();const cat=creature(g,'Black Cat',1,1,1,1,{region});
  const friend=creature(g,'Muddy Pigs',1,1);g.avatars[1].life=10;
  withSimultaneousDamage(g,()=>{enforceUnitRegionSurvival(g,cat,'test burial');killUnitDirect(g,friend);});
  expect(g.avatars[1].life).toBe(13);expect(g.cemetery[1].map(c=>c.id)).toEqual([friend._srcCard.id]);
  await vi.waitFor(()=>expect(g.cemetery[1].map(c=>c.id)).toEqual([friend._srcCard.id,cat._srcCard.id]));
  expect(g.log.filter(s=>s.includes('Black Cat cheats death'))).toHaveLength(8);
});
it('waits for a simultaneous optional Deathrite before rechecking the Cat’s *current* habitat',async()=>{
  const g=table(),cat=creature(g,'Black Cat',1,1,1,1,{region:'underground'}),stag=creature(g,'Sacred Stag',1,2);
  let answer:((choice:boolean)=>void)|undefined;
  await withModalQueueForTest(req=>{
    if(req.kind!=='confirm'||req.title!=='Sacred Stag')throw Error(req.title);answer=req.resolve;
  },async()=>{
    withSimultaneousDamage(g,()=>{enforceUnitRegionSurvival(g,cat,'test burial');killUnitDirect(g,stag);});
    await Promise.resolve();await Promise.resolve();
    expect(g.log.filter(s=>s.includes('Black Cat cheats death'))).toHaveLength(1);
    // Represent a changed board while the other Deathrite is outstanding.
    cat.burrowing=true; answer!(false);await new Promise(resolve=>setTimeout(resolve,0));
    expect(g.board[1][1].units).toContain(cat);expect(g.cemetery[1].map(c=>c.id)).toEqual([stag._srcCard.id]);
  });
});
