import { describe, expect, it } from 'vitest';
import { runSpell } from './abilities/spells';
import {
  availableMana,
  beginTurnForTest,
  gainMana,
  spendMana,
  startGameForTest,
  type Artifact,
  type Card,
  type Game,
  type Site,
  type Token,
} from './App';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER',
});
const setup = () => startGameForTest({
  avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
  decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
});
const siteAt = (game: Game, x: number, y: number, name = 'Ruins', controller: 1 | 2 = 1): Site => {
  const site: Site = { id: `site-${x}-${y}`, type: 'Site', name, controller, elements: [], isWater: false };
  (site as any)._pos = { x, y };
  game.board[y][x].site = site;
  return site;
};
const minion = (id: string, name: string, x: number, y: number): Token => ({
  id, kind: 'Token', name, element: 'Water', player: 1, x, y, region: 'surface', tapped: false,
  power: 2, carrying: [],
});

describe('October 2026 live mana sources', () => {
  it('does not bank mana by sacrificing Sinkhole and replacing it', () => {
    const game = setup();
    siteAt(game, 0, 0, 'Sinkhole'); siteAt(game, 1, 0); siteAt(game, 2, 0);
    expect(availableMana(game, 1)).toBe(3);
    game.board[0][0].site = null;
    expect(availableMana(game, 1)).toBe(2);
    siteAt(game, 0, 1);
    expect(availableMana(game, 1)).toBe(3);
  });

  it('retains spent mana when sources disappear and return', () => {
    const game = setup();
    siteAt(game, 0, 0); siteAt(game, 1, 0); siteAt(game, 2, 0);
    spendMana(game, 1, 3);
    game.board[0][0].site = null;
    expect(availableMana(game, 1)).toBe(0);
    siteAt(game, 0, 1);
    expect(availableMana(game, 1)).toBe(0);
    siteAt(game, 1, 1);
    expect(availableMana(game, 1)).toBe(1);
  });

  it('updates immediately when Land Deed changes site control', () => {
    const game = setup();
    const site = siteAt(game, 0, 0, 'Ruins', 2);
    expect(availableMana(game, 1)).toBe(0);
    site.controller = 1;
    expect(availableMana(game, 1)).toBe(1);
    site.controller = 2;
    expect(availableMana(game, 1)).toBe(0);
  });

  it('counts a stolen carried Core immediately after paying for Swap', () => {
    const game = setup();
    for (let x = 0; x < 4; x += 1) siteAt(game, x, 1);
    const core: Artifact = {
      id: 'core', kind: 'Artifact', name: 'Amethyst Core', player: 2, owner: 2,
      x: game.avatars[2].x, y: game.avatars[2].y, region: 'surface', carriedBy: game.avatars[2].id,
    };
    game.artifacts.push(core);
    spendMana(game, 1, 3);
    core.carriedBy = game.avatars[1].id;
    expect(availableMana(game, 1)).toBe(2);
    core.carriedBy = null;
    expect(availableMana(game, 1)).toBe(1);
  });

  it('preserves gained mana after Field Laborers leave the realm', () => {
    const game = setup();
    const laborers = minion('laborers', 'Field Laborers', 0, 0);
    game.board[0][0].units.push(laborers);
    gainMana(game, 1, 2);
    game.board[0][0].units = [];
    expect(availableMana(game, 1)).toBe(2);
    spendMana(game, 1, 1);
    siteAt(game, 0, 0);
    expect(availableMana(game, 1)).toBe(2);
  });

  it('retains Occult Ritual gains when its spellcasters leave', async () => {
    const game = setup();
    const caster = minion('ritual-caster', 'Apprentice Wizard', 0, 0);
    caster.spellcaster = true;
    game.board[0][0].units.push(caster);
    await runSpell(game as any, 1, { name: 'Occult Ritual', spellCode: 'OCCULT_RITUAL' }, { kind: 'immediate', casterId:caster.id });
    game.board[0][0].units = [];
    expect(availableMana(game, 1)).toBe(2);
  });

  it('counts Finwife as live mana instead of storing a start-phase bonus', () => {
    const game = setup();
    siteAt(game, 1, 0);
    game.board[0][1].units.push(minion('finwife', 'Finwife', 1, 0));
    gainMana(game, 1, 5);
    spendMana(game, 1, 2);
    beginTurnForTest(game);
    expect(availableMana(game, 1)).toBe(3);
    expect((game as any)._manaTally.bonus[1]).toBe(0);
  });

  it('removes Pristine Paradise mana while occupied and restores it when empty', () => {
    const game = setup();
    siteAt(game, 0, 0, 'Pristine Paradise');
    expect(availableMana(game, 1)).toBe(1);
    game.board[0][0].units.push(minion('visitor', 'Visitor', 0, 0));
    expect(availableMana(game, 1)).toBe(0);
    game.board[0][0].units = [];
    expect(availableMana(game, 1)).toBe(1);
  });

  it('stops counting a site disabled by Dream-Quest until it wakes', () => {
    const game = setup();
    const river = siteAt(game, 0, 0, 'River of Flame');
    river.elements = ['Fire'];
    expect(availableMana(game, 1)).toBe(1);
    (river as any)._dreamQuestAsleep = true;
    expect(availableMana(game, 1)).toBe(0);
    delete (river as any)._dreamQuestAsleep;
    expect(availableMana(game, 1)).toBe(1);
  });

  it('retains basic site mana under Sinterfee and removes printed source restrictions', () => {
    const game = setup();
    const paradise = siteAt(game, 0, 0, 'Pristine Paradise');
    game.board[0][0].units.push(minion('visitor', 'Visitor', 0, 0));
    expect(availableMana(game, 1)).toBe(0);
    (paradise as any)._sinterfeeSilenced = 'sinterfee';
    expect(availableMana(game, 1)).toBe(1);
    const oasis = siteAt(game, 1, 0, 'Oasis');
    (oasis as any)._sinterfeeSilenced = 'sinterfee';
    expect(availableMana(game, 1)).toBe(3);
  });

  it('does not provide mana on the opponent turn', () => {
    const game = setup();
    siteAt(game, 0, 0);
    gainMana(game, 1, 2);
    game.turn = 2;
    expect(availableMana(game, 1)).toBe(0);
    gainMana(game, 1, 5);
    expect((game as any)._manaTally.bonus[1]).toBe(2);
  });
});
