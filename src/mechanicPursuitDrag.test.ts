import { expect, it } from 'vitest';
import {
  damageUnit, fight, forcePlaceSite, grantWard, processRandomMinionStartChoices,
  startGameForTest, withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', code: 'SORCERER', life: 20, power: 1,
});
function table() {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 4;
  for (const [y,row] of g.board.entries()) for (const [x,cell] of row.entries())
    cell.site = { type: 'Site', name: 'Steppe', id: `site-${x}-${y}`, controller: 1, isWater: false, elements: ['Earth'] };
  return g;
}
function body(g: Game, name: string, player: 1|2, power: number, x: number, y: number, extra: Partial<Token> = {}) {
  const token: Token = { kind:'Token', id:name, name, power, x, y, player, region:'surface', element:'Earth', tapped:false, carrying:[], damage:0, ...extra };
  g.board[y][x].units.push(token); return token;
}
function crave(g: Game, x: number, y: number) {
  const a: Artifact = { kind:'Artifact', id:'golem', name:'Crave Golem', owner:1, player:1, x, y, region:'surface', carriedBy:null };
  g.artifacts.push(a); g.board[y][x].artifacts.push(a); return a;
}
const creatureGolem = (g: Game) => g.board.flat().flatMap(x => x.units).find(u => u.name === 'Crave Golem') as Token | undefined;
it.each(['cast','decline','replaced','other turn'] as const)('Merlin top Dodge Roll in a real Crave Golem Start attack: %s',async mode=>{
 const g=table(),pid=mode==='other turn'?2:1;g.phase='Start';const roll:Extract<Card,{kind:'Spell'}>={name:'Dodge Roll',id:'the top',kind:'Spell',cost:0,element:'Water',threshold:{Water:2}};
 g.board[0][4].site!.controller=pid;g.board[0][4].site!.elements=['Water','Water'];const m=body(g,'Merlin',pid,2,4,0,{spellcaster:true,tapped:true}),v=body(g,'Prey',pid,1,1,2,{def:6});crave(g,0,2);g.decks[pid].spellbook=[roll];let prompts=0;
 await withModalQueueForTest(q=>{if(q.kind==='confirm'&&q.title==='Dodge Roll'){prompts++;expect(q.pid).toBe(pid);q.resolve(mode!=='decline');}else if(q.kind==='single'&&q.title==='Dodge Roll — Choose Destination'){if(mode==='replaced')g.decks[pid].spellbook.unshift({...roll,id:'new top'});q.resolve(q.options[0].value);}else if(q.kind==='confirm'&&q.title==='Defend')q.resolve(false);else throw Error(q.title);},()=>processRandomMinionStartChoices(g,1));
 expect(prompts).toBe(mode==='other turn'?0:1);expect(g.cemetery[pid].filter(c=>c.id===roll.id)).toHaveLength(mode==='cast'?1:0);expect(v.damage).toBe(mode==='cast'?0:3);expect(g.decks[pid].spellbook.includes(roll)).toBe(mode!=='cast');expect(m.tapped).toBe(true);
});
it('the same Start attack opens top Valor only for a minion that actually Defends',async()=>{const g=table();g.turn=2;g.phase='Start';crave(g,0,2);g.board[0][4].site!.controller=2;g.board[0][4].site!.elements=['Earth','Earth'];const m=body(g,'Merlin',2,2,4,0,{spellcaster:true}),target=body(g,'Target',2,1,1,2),guard=body(g,'Rescuer',2,2,2,2,{def:6});const spell:Extract<Card,{kind:'Spell'}>={id:'top valor',name:'Valor',kind:'Spell',cost:0,element:'Earth',threshold:{Earth:2}};g.decks[2].spellbook=[spell];let offers=0;
 await withModalQueueForTest(q=>{if(q.kind==='confirm'&&q.title==='Defend')q.resolve(true);else if(q.kind==='multi'&&q.title==='Defend')q.resolve([q.options.find(o=>o.label.includes('Rescuer'))!.value]);else if(q.kind==='confirm'&&q.title==='Defender Option')q.resolve(false);else if(q.kind==='confirm'&&q.title==='Valor'){expect(guard.tapped).toBe(true);offers++;q.resolve(true);}else throw Error(q.title);},()=>processRandomMinionStartChoices(g,2));
 expect(offers).toBe(1);expect(g.cemetery[2].filter(c=>c.id===spell.id)).toHaveLength(1);expect(g.log.some(l=>l.includes('casts Valor with Merlin'))).toBe(true);expect(target.damage).toBe(0);expect(m.tapped).toBe(false);
});
it('allows the target controller to reinforce and withdraw the original from a Golem attack', async () => {
  const g = table(); crave(g,0,2); const target=body(g,'Target',2,1,1,2), guard=body(g,'Rescuer',2,2,2,2,{def:6});
  await withModalQueueForTest(req=>{
    if(req.kind==='confirm' && req.title==='Defend') req.resolve(true);
    else if(req.kind==='multi' && req.title==='Defend') req.resolve([req.options.find(o=>o.label.includes('Rescuer'))!.value]);
    else if(req.kind==='confirm' && req.title==='Defender Option') req.resolve(false);
    else throw Error(req.title);
  },async()=>{ await processRandomMinionStartChoices(g,1); });
  expect(target.damage).toBe(0); expect(guard).toMatchObject({x:1,y:2,damage:3,tapped:true}); expect(creatureGolem(g)?.damage).toBe(2);
});
it.each([1, 2] as const)('the Golem moves to and actually fights its chosen P%i minion without tapping', async player => {
  const g = table(); const art = crave(g, 0, 2);
  const prey = body(g, 'Prey', player, 1, 1, 2, { def: 6 });
  await withModalQueueForTest(req => { if (req.kind === 'confirm' && req.title === 'Defend') req.resolve(false); else throw Error(req.title); },
    async () => { await processRandomMinionStartChoices(g, 1); });
  const unit = creatureGolem(g);
  expect(prey.damage).toBe(3); expect(unit).toMatchObject({ x:1, y:2, damage:1, tapped:false });
  expect(art).toMatchObject({ x:1, y:2 }); expect(g.log.join(' ')).toContain('Crave Golem attacks Prey');
});
it('can be killed by a counterstrike and the physical Automaton goes to a single zone', async () => {
  const g = table(); crave(g, 0, 2); body(g, 'Guard', 2, 4, 1, 2);
  await withModalQueueForTest(req => { if (req.kind === 'confirm') req.resolve(false); else throw Error(req.title); },
    async () => { await processRandomMinionStartChoices(g, 1); });
  expect(creatureGolem(g)).toBeUndefined(); expect(g.artifacts.some(a => a.name === 'Crave Golem')).toBe(false);
  expect(g.cemetery[1].filter(c => c.name === 'Crave Golem')).toHaveLength(1);
});
it('stays put when only airborne, stealthed, or disconnected prey exist', async () => {
  const g = table(); crave(g, 0, 2);
  body(g, 'Bird', 2, 2, 0, 1, { airborne:true }); body(g, 'Shadow', 1, 3, 0, 3, { stealth:true });
  body(g, 'Cut off', 2, 4, 2, 2); for (const row of g.board) row[1].site = null;
  await processRandomMinionStartChoices(g, 1);
  expect(creatureGolem(g)).toMatchObject({x:0, y:2, tapped:false});
  expect(g.log.join(' ')).toContain('no reachable prey');
});
it('offers tied shortest paths and moves exactly one step when pursuing', async () => {
  const g = table(); crave(g, 0, 0); const prey = body(g, 'Distant', 2, 3, 1, 1);
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || !req.title.includes('pursuit')) throw Error(req.title);
    expect(req.options).toHaveLength(2); req.resolve(req.options.find(o => o.label.includes('Tile 6'))!.value);
  }, async () => { await processRandomMinionStartChoices(g, 1); });
  expect(creatureGolem(g)).toMatchObject({ x:0, y:1, tapped:false }); expect(prey.damage).toBe(0);
});
const dungeon = (g:Game,x:number,y:number) => forcePlaceSite(g,1,x,y,{id:'dungeon-card',name:'Darkest Dungeon',kind:'Site',elements:['Earth']});
it('Darkest Dungeon ignores nonstrike damage, then drags an Avatar striker and its warded victim', async () => {
  const g = table(); const a = g.avatars[1], b = g.avatars[2]; await dungeon(g,2,1);
  damageUnit(g,b,1,{ isDamage:true,sourceUnit:a }); expect(b.y).toBe(0); expect(a.y).toBe(3);
  grantWard(b); damageUnit(g,b,1,{isRangedStrike:true,sourceUnit:a});
  expect([a.x,a.y,b.x,b.y]).toEqual([2,1,2,1]); expect(b.life).toBe(19);
});
it('requires both pieces to have a legal path, respecting the forbidden bridge border', async () => {
  const g = table(), b = g.avatars[2]; await dungeon(g,2,1);
  g.board[1][2].site!.name = 'Darkest Dungeon';
  // The striker and the target stand on a bridge; its north edge leads to the
  // Dungeon. A void moat prevents walking around the forbidden border.
  const striker = body(g, 'Striker', 1, 2, 2, 2);
  const oldY=b.y; g.board[oldY][b.x].units=g.board[oldY][b.x].units.filter(u=>u.id!==b.id);
  b.x=2; b.y=2; g.board[2][2].units.push(b); g.board[2][2].site!.name='Perilous Bridge';
  for(const row of g.board) { row[1].site=null; row[3].site=null; }
  damageUnit(g,b,1,{isRangedStrike:false,sourceUnit:striker});
  expect([striker.y,b.y]).toEqual([2,2]); expect(g.log.join(' ')).toContain('no legal path for both');
});
it('does not drag a surviving Avatar after its strike killed the ally that triggered Dungeon', async () => {
  const g=table(), b=g.avatars[2]; await dungeon(g,2,1); b.power=4;
  const striker=body(g,'Fragile',1,1,b.x,b.y);
  fight(g,striker,[b],true);
  expect(b.life).toBe(19); expect(b.y).toBe(0); expect(g.board.flat().some(cell=>cell.units.includes(striker))).toBe(false);
});
it('lets the controller choose between equally short shared routes for a surviving pair', async () => {
  const g=table(), b=g.avatars[2]; await dungeon(g,1,1);
  const striker=body(g,'Striker',1,4,b.x,b.y);
  let choices=0;
  await withModalQueueForTest(req=>{
    if(req.kind!=='single'||!req.title.includes('Dungeon')) throw Error(req.title);
    choices=req.options.length; req.resolve(req.options[1].value);
  },async()=>{fight(g,striker,[b],true); await Promise.resolve(); await Promise.resolve();});
  expect(choices).toBe(2); expect([striker.x,striker.y,b.x,b.y]).toEqual([1,1,1,1]); expect(striker.damage).toBe(1);
});
