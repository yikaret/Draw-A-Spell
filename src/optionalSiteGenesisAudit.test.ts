import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  availableMana, forcePlaceSite, mapRowToCard, normalizePoolRows, startGameForTest,
  withLiveGameProviderForTest, withModalQueueForTest,
  type Card, type Game, type Token,
} from './App';

type Prompt = Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const rows = normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8')));
const lookup = (name: string) => {
  const row = rows.find(row => row.name === name);
  if (!row) throw new Error(`No catalog card named ${name}`);
  const mapped = mapRowToCard(row);
  if (!mapped) throw new Error(`Could not map ${name}`);
  return mapped;
};
const flushPrompts = () => new Promise<void>(resolve => setImmediate(resolve));

const setup = (bureau = false) => {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20 });
  const g = startGameForTest({ avatars: { 1: { card: avatar('left') }, 2: { card: avatar('right') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.turn = 1; g.phase = 'Main'; g.turnNumber = 3;
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) {
    g.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  if (bureau) {
    const site = g.board[0][0].site!;
    site.name = 'Bureau of Occult Control'; site.controller = 2;
  }
  return g;
};

function place(g: Game, name: string) {
  const card = lookup(name);
  if (card.kind !== 'Site') throw new Error(`${name} is not a site`);
  forcePlaceSite(g, 1, 1, 1, card);
}

function addAlly(g: Game) {
  const ally: Token & { _ward?: number } = {
    id: 'single-ally', kind: 'Token', name: 'Ally', player: 1, element: 'Earth', power: 2,
    x: 2, y: 1, region: 'surface', damage: 0, tapped: false, carrying: [], summonedThisTurn: false,
  };
  g.board[ally.y][ally.x].units.push(ally);
  return ally;
}

async function withPrompts(g: Game, test: (queue: Prompt[]) => Promise<void>) {
  const queue: Prompt[] = [];
  await withLiveGameProviderForTest(g, () => withModalQueueForTest(p => queue.push(p), () => test(queue)));
}

function nextPrompt<K extends Prompt['kind']>(queue: Prompt[], kind: K, title: string): Extract<Prompt, { kind: K }> {
  const prompt = queue.shift();
  expect(prompt).toMatchObject({ kind, title, pid: 1 });
  return prompt as Extract<Prompt, { kind: K }>;
}

describe('optional Site Genesis always belongs to the player making the choice', () => {
  it.each([false, true])('Hillside Chapel asks before tapping and Warding its only ally (accept: %s)', async accept => {
    const g = setup(), ally = addAlly(g), mana = availableMana(g, 1);
    await withPrompts(g, async queue => {
      place(g, 'Hillside Chapel');
      const prompt = nextPrompt(queue, 'single', 'Hillside Chapel — Genesis');
      expect(prompt.options.map(o => o.value)).toEqual([ally.id]);
      expect(prompt.cancelLabel).toBe('Decline');
      expect(availableMana(g, 1)).toBe(mana);
      expect(ally.tapped).toBe(false);
      prompt.resolve(accept ? ally.id : null);
      await flushPrompts();
      expect(availableMana(g, 1)).toBe(mana - Number(accept));
      expect(ally.tapped).toBe(accept);
      expect(ally._ward ?? 0).toBe(Number(accept));
    });
  });

  it('Hillside Chapel never pays for a target that is no longer nearby', async () => {
    const g = setup(), ally = addAlly(g), mana = availableMana(g, 1);
    await withPrompts(g, async queue => {
      place(g, 'Hillside Chapel');
      const prompt = nextPrompt(queue, 'single', 'Hillside Chapel — Genesis');
      g.board[1][2].units = g.board[1][2].units.filter(unit => unit.id !== ally.id);
      ally.x = 4; ally.y = 3; g.board[3][4].units.push(ally);
      prompt.resolve(ally.id);
      await flushPrompts();
      expect(availableMana(g, 1)).toBe(mana);
      expect(ally.tapped).toBe(false);
    });
  });

  it.each([false, true])('Troubled Town uses the shared optional collection cast (accept: %s)', async accept => {
    const g = setup(true), townsfolk = lookup('Eltham Townsfolk'), mana = availableMana(g, 1);
    if (townsfolk.kind !== 'Unit') throw new Error('Test card must be a minion');
    g.decks[1].collection = [townsfolk];
    await withPrompts(g, async queue => {
      place(g, 'Troubled Town');
      const prompt = nextPrompt(queue, 'single', 'Troubled Town — Genesis');
      expect(prompt.options).toEqual([{ label: `Cast ${townsfolk.name} — ${townsfolk.cost + 2} mana`, value: townsfolk.id }]);
      expect(availableMana(g, 1)).toBe(mana);
      expect(g.decks[1].collection).toEqual([townsfolk]);
      prompt.resolve(accept ? townsfolk.id : null);
      await flushPrompts();
      expect(availableMana(g, 1)).toBe(mana - (accept ? townsfolk.cost + 2 : 0));
      expect(g.decks[1].collection).toEqual(accept ? [] : [townsfolk]);
      expect(g.board[1][1].units.some(unit => unit.name === townsfolk.name)).toBe(accept);
    });
  });

  it('Troubled Town accepts a named Serava Townsfolk only when Water threshold is met', async () => {
    const g = setup(), serava = lookup('Serava Townsfolk'), unrelatedMortal = lookup('Apprentice Wizard');
    g.decks[1].collection = [serava, unrelatedMortal];
    g.board[0][0].site!.elements.push('Air');
    await withPrompts(g, async queue => {
      place(g, 'Troubled Town');
      expect(queue).toHaveLength(0);
      expect(g.decks[1].collection).toEqual([serava, unrelatedMortal]);
      g.board[0][0].site!.elements.push('Water');
      place(g, 'Troubled Town');
      const prompt = nextPrompt(queue, 'single', 'Troubled Town — Genesis');
      expect(prompt.options.map(o => o.value)).toEqual([serava.id]);
      prompt.resolve(null);
      await flushPrompts();
    });
  });

  it.each(['skip','paid','missing','new Bureau','Bureau removed during offer','lost before consent'] as const)('Trade Encampment: %s before or after the optional declaration',async mode=>{
    const g=setup(true),b=g.board[0][0].site!;if(mode==='new Bureau')b.name='Plain';
    const artifact=(id:string):Extract<Card,{kind:'ArtifactCard'}>=>({kind:'ArtifactCard',id,name:id,cost:1,rarity:'Ordinary'});
    const offer=artifact('Offer'),first=artifact('First'),second=artifact('Second'),substitute=artifact('Substitute');
    const wrong={...artifact('Unique'),rarity:'Unique' as const};g.handSpells[1]=[offer];g.decks[1].collection=[first,second,wrong];
    const mana=availableMana(g,1),fee=mode==='new Bureau'?0:2;
    await withPrompts(g,async q=>{
      place(g,'Trade Encampment');const choice=nextPrompt(q,'confirm','Trade Encampment — Genesis');
      expect(q).toEqual([]);expect(availableMana(g,1)).toBe(mana);
      if(mode==='Bureau removed during offer')b.name='Plain';if(mode==='lost before consent')g.decks[1].collection=[wrong];
      choice.resolve(mode!=='skip');await flushPrompts();
      if(mode==='skip'||mode==='lost before consent'){expect(q).toEqual([]);expect(availableMana(g,1)).toBe(mana);expect(g.handSpells[1]).toEqual([offer]);return;}
      const pick=nextPrompt(q,'single','Trade Encampment');expect(pick.allowCancel).toBe(false);
      expect(pick.options.map(o=>o.value)).toEqual([first.id,second.id]);expect(availableMana(g,1)).toBe(mana-fee);
      expect(g.handSpells[1]).toEqual([offer]);expect(g.decks[1].collection).toEqual([first,second,wrong]);b.name=fee?'Plain':'Bureau of Occult Control';
      if(mode==='missing')g.decks[1].collection!.splice(1,1,substitute);
      pick.resolve(second.id);await flushPrompts();
      expect(availableMana(g,1)).toBe(mana-fee);const ok=mode!=='missing';
      expect(g.handSpells[1]).toEqual(ok?[second]:[offer]);expect(g.decks[1].collection).toEqual(ok?[first,offer,wrong]:[first,substitute,wrong]);
      expect(g.log.some(l=>l.includes('Trade Encampment trades Offer for Second'))).toBe(ok);
    });
  });

  it.each(['decline', 'zero', 'banish'] as const)('Funeral Pyre can refuse access or pay and choose zero through three (%s)', async decision => {
    const g = setup(true), mana = availableMana(g, 1);
    const cards = ['Scarecrow', 'Wild Boars', 'Apprentice Wizard'].map(lookup);
    g.cemetery[2] = [...cards];
    await withPrompts(g, async queue => {
      place(g, 'Funeral Pyre');
      nextPrompt(queue,'confirm','Bureau of Occult Control').resolve(decision!=='decline');
      await flushPrompts();
      if(decision!=='decline'){
        const picks=nextPrompt(queue,'multi','Funeral Pyre');expect(picks.allowEmpty).toBe(true);
        expect(availableMana(g,1)).toBe(mana-2);expect(g.cemetery[2]).toEqual(cards);
        picks.resolve(decision==='banish'?cards.map(c=>c.id):[]);
        await flushPrompts();
      }else expect(queue).toHaveLength(0);
      expect(availableMana(g, 1)).toBe(mana - (decision === 'decline' ? 0 : 2));
      expect(g.cemetery[2]).toEqual(decision === 'banish' ? [] : cards);
      expect(g.banished[2]).toHaveLength(decision === 'banish' ? 3 : 0);
    });
  });

  it('offers Treetop Hideout to the human site controller even during a CPU turn', async () => {
    const g = setup(), ally = addAlly(g);
    g.turn = 2; (g as any)._cpuPlayerIds = [2];
    await withPrompts(g, async queue => {
      place(g, 'Treetop Hideout');
      const prompt = nextPrompt(queue, 'confirm', 'Treetop Hideout');
      prompt.resolve(false);
      await flushPrompts();
      expect(ally.stealth).not.toBe(true);
      expect(queue).toHaveLength(0);
    });
  });
});
