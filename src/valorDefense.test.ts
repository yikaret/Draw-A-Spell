import { describe, expect, it } from 'vitest';
import {
  beginCastFromHand,
  resolveMoveAndAttack,
  resolvePendingPlayOnCell,
  startGameForTest,
  strikeDamagePlus,
  threshold,
  withModalQueueForTest,
  type Artifact,
  type Card,
  type Game,
  type Token,
} from './App';

const battle = { x: 2, y: 2, region: 'surface' } as const;
const pit = { x: 2, y: 1 } as const;
const avatarCard = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20,
});

function addMinion(g: Game, name: string, x: number, y: number, props: Partial<Token> = {}): Token {
  const token: Token = {
    id: name, kind: 'Token', name, element: 'Earth', player: 2, x, y, region: 'surface',
    power: 1, def: 9, tapped: false, carrying: [], damage: 0, ...props,
  };
  g.board[y][x].units.push(token);
  return token;
}

function setup(opts?: { earth?: number; geist?: boolean; avatarDiagonal?: boolean; wizard?: boolean }) {
  const game = startGameForTest({
    avatars: { 1: { card: avatarCard('p1') }, 2: { card: avatarCard('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1;
  game.turnNumber = 3;
  game.phase = 'Main';
  game.firstTurnSiteLock = { 1: false, 2: false };
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = {
      id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Air'], isWater: false,
    };
  }

  const avatar = game.avatars[2];
  game.board[avatar.y][avatar.x].units = game.board[avatar.y][avatar.x].units.filter(unit => unit.id !== avatar.id);
  avatar.x = opts?.wizard ? 0 : opts?.avatarDiagonal ? 1 : 2;
  avatar.y = 0;
  game.board[avatar.y][avatar.x].units.push(avatar);
  const earthSites = [
    game.board[battle.y][battle.x].site!,
    game.board[2][3].site!,
    game.board[avatar.y][avatar.x].site!,
  ];
  earthSites.forEach((site, index) => {
    site.controller = 2;
    site.elements = index < (opts?.earth ?? 3) ? ['Earth'] : ['Air'];
  });
  earthSites[0].name = 'Valley';

  if (opts?.geist) {
    // Void flanks make the Pit the one legal step that gets closer to the caster.
    game.board[pit.y][pit.x - 1].site = null;
    game.board[pit.y][pit.x + 1].site = null;
    Object.assign(game.board[pit.y][pit.x].site!, { name: 'Bottomless Pit', controller: 2, elements: [] });
  }
  const attacker = addMinion(game, opts?.geist ? 'Sturmgeist' : 'Raider', 2, 3, {
    player: 1, power: 3, airborne: opts?.geist ?? false,
  });
  const defender = addMinion(game, 'Field Laborers', 3, 2, { power: 2 });
  const spell: Extract<Card, { kind: 'Spell' }> = {
    id: 'valor-test', kind: 'Spell', name: 'Valor', spellCode: 'VALOR',
    element: 'Earth', cost: 0, threshold: { Earth: 2 },
  };
  game.handSpells[2].push(spell);
  const wizard = opts?.wizard
    ? addMinion(game, 'Apprentice Wizard', 2, 0, { def: 1, spellcaster: true })
    : null;
  return { game, attacker, defender, spell, avatar, wizard };
}

type Fixture = ReturnType<typeof setup>;

async function attack(fixture: Fixture, options: { cast?: boolean; commit?: boolean; target?: Token } = {}) {
  const { game, attacker, defender, wizard } = fixture;
  const valorWindows: string[] = [];
  await withModalQueueForTest(req => {
    if (req.kind === 'single' && req.title.endsWith('Choose Attack')) {
      const siteAttack = req.options.find(opt => opt.label.includes('Attack Site'));
      if (!siteAttack) throw new Error('Expected a site attack choice');
      req.resolve(siteAttack.value);
    } else if (req.kind === 'confirm' && (req.title.endsWith('Confirm Attack') || req.title === 'Defend')) {
      req.resolve(true);
    } else if (req.kind === 'multi' && req.title === 'Defend') {
      const choice = req.options.find(opt => opt.label.startsWith(`${defender.name} @`));
      if (!choice) throw new Error('Expected Field Laborers to be an eligible defender');
      req.resolve(options.commit === false ? [] : [choice.value]);
    } else if (req.kind === 'confirm' && req.title === 'Defender Option') {
      req.resolve(false); // Let the newly declared defender take the fight alone.
    } else if (req.kind === 'confirm' && req.title === 'Valor') {
      expect(req.pid).toBe(2);
      expect(game.turn).toBe(1);
      expect(defender).toMatchObject({ ...battle, tapped: true, damage: 0 });
      expect(String(req.message)).toContain(defender.name);
      valorWindows.push(req.title);
      req.resolve(options.cast === true);
    } else if (req.kind === 'single' && req.title === 'Select Spellcaster') {
      const choice = req.options.find(opt => opt.label.includes(wizard?.name ?? fixture.avatar.name));
      if (!choice) throw new Error('Expected the desired Valor caster to be eligible');
      expect(req.pid).toBe(2);
      req.resolve(choice.value);
    } else {
      throw new Error(`Unexpected prompt: ${req.title}`);
    }
  }, () => resolveMoveAndAttack(game, 1, attacker.id, battle,
    options.target ? { preferredTargetUnitId: options.target.id } : undefined));
  return valorWindows;
}

describe('Valor is a reaction to a completed Defend', () => {
  it('cannot be cast as an ordinary hand spell during its owner’s main phase', async () => {
    const { game, defender, spell } = setup();
    game.turn = 2;
    const prompts: string[] = [];
    await withModalQueueForTest(req => {
      prompts.push(req.title);
      if (req.kind === 'confirm') req.resolve(true);
      else throw new Error(`Unexpected prompt: ${req.title}`);
    }, async () => {
      await beginCastFromHand(game, 2, spell.id);
      await resolvePendingPlayOnCell(game, defender.x, defender.y);
    });
    expect(prompts).toEqual([]);
    expect(game.handSpells[2]).toContain(spell);
    expect(game.cemetery[2]).not.toContainEqual(expect.objectContaining({ id: spell.id }));
    expect(strikeDamagePlus(game, defender)).toBe(2);
  });

  it('gives +4 to the actual defender, rather than an ally that happens to occupy the attacked site', async () => {
    const f = setup();
    const bystander = addMinion(f.game, 'Bystander', battle.x, battle.y, { tapped: true });
    expect(await attack(f, { cast: true })).toEqual(['Valor']);
    expect(f.defender.damage).toBe(3);
    expect(f.attacker.damage).toBe(6);
    expect(strikeDamagePlus(f.game, f.defender)).toBe(6);
    expect(strikeDamagePlus(f.game, bystander)).toBe(1);
    expect(f.game.handSpells[2]).not.toContain(f.spell);
    expect(f.game.cemetery[2].filter(card => card.id === f.spell.id)).toHaveLength(1);
    expect(f.game.spellsCastThisTurn[2]).toEqual(['Earth']);
  });

  it('also responds to an ally defending a unit, not the original target being attacked', async () => {
    const f = setup();
    const target = addMinion(f.game, 'Original Target', battle.x, battle.y);
    expect(await attack(f, { cast: true, target })).toEqual(['Valor']);
    expect(target).toMatchObject({ damage: 0, tapped: false });
    expect(strikeDamagePlus(f.game, target)).toBe(1);
    expect(f.attacker.damage).toBe(6);
    expect(strikeDamagePlus(f.game, f.defender)).toBe(6);
  });

  it('Thumb Screws starts a fresh Avatar cast count for Valor on the opponent’s turn', async () => {
    const f=setup();
    Object.assign(f.avatar,{_screwsCastCount:{turn:f.game.turnNumber-1,count:4}});
    const screws:Artifact={id:'screws',kind:'Artifact',name:'Thumb Screws',owner:1,player:1,
      x:f.avatar.x,y:f.avatar.y,region:'surface',carriedBy:null};
    f.game.artifacts.push(screws);f.game.board[screws.y][screws.x].artifacts.push(screws);
    expect(await attack(f,{cast:true})).toEqual(['Valor']);
    expect(f.game.cemetery[2]).toContainEqual(expect.objectContaining({id:f.spell.id}));
    expect(f.avatar.life).toBe(19);
    expect(f.game.log.filter(line=>line.startsWith('Thumb Screws bite'))).toEqual(['Thumb Screws bite Sorcerer for 1 life.']);
  });

  it.each([
    ['declined', 3, true, ['Valor']],
    ['below threshold', 1, true, []],
    ['no defender chosen', 3, false, []],
  ] as const)('does not spend the spell or add power when %s', async (_reason, earth, commit, expected) => {
    const f = setup({ earth });
    expect(threshold(f.game, 2).Earth).toBe(earth);
    expect(await attack(f, { commit })).toEqual(expected);
    expect(f.game.handSpells[2]).toContain(f.spell);
    expect(f.game.cemetery[2]).not.toContainEqual(expect.objectContaining({ id: f.spell.id }));
    expect(strikeDamagePlus(f.game, f.defender)).toBe(2);
    expect(f.defender.tapped).toBe(commit);
    expect(f.attacker.damage).toBe(commit ? 2 : 0);
    expect(f.avatar.life).toBe(commit ? 20 : 17);
  });

  it('does not offer Valor if a chosen defender dies before completing Defend', async () => {
    const f = setup();
    f.attacker.airborne = true;
    f.game.board[battle.y][battle.x].site!.name = 'Bottomless Pit';
    expect(await attack(f, { cast: true })).toEqual([]);
    expect(f.game.board.flat().some(cell => cell.units.includes(f.defender))).toBe(false);
    expect(f.game.log.some(line => line.includes('Field Laborers falls into the Bottomless Pit'))).toBe(true);
    expect(f.game.handSpells[2]).toContain(f.spell);
  });

  it('does not offer a taxed Valor when its caster cannot spend mana off turn', async () => {
    const f = setup();
    const bells: Artifact = {
      id: 'bells', kind: 'Artifact', name: 'Maddening Bells', owner: 1, player: 1,
      x: f.avatar.x, y: f.avatar.y, region: 'surface', carriedBy: null,
    };
    f.game.artifacts.push(bells);
    f.game.board[bells.y][bells.x].artifacts.push(bells);

    expect(threshold(f.game, 2).Earth).toBe(3);
    expect(await attack(f, { cast: true })).toEqual([]);
    expect(f.game.handSpells[2]).toContain(f.spell);
    expect(f.attacker.damage).toBe(2);
  });
});

describe('Sturmgeist can break up the fight before Valor resolves', () => {
  it.each([
    ['adjacent', false, 17],
    ['only diagonal', true, 20],
  ] as const)('stops the site attack after entering Bottomless Pit when the caster is %s', async (_where, avatarDiagonal, life) => {
    const f = setup({ geist: true, avatarDiagonal });
    expect(await attack(f, { cast: true })).toEqual(['Valor']);
    expect(f.attacker).toMatchObject({ ...pit, region: 'surface', tapped: true, damage: 0 });
    expect(f.game.board[pit.y][pit.x].units).toContain(f.attacker);
    expect(f.avatar.life).toBe(life);
    expect(f.defender).toMatchObject({ ...battle, tapped: true, damage: 0 });
    expect(strikeDamagePlus(f.game, f.defender)).toBe(6);
    expect(f.game.cemetery[2]).toContainEqual(expect.objectContaining({ id: f.spell.id }));
    const log = [...f.game.log].reverse().join('\n');
    expect(log).toMatch(/Field Laborers[\s\S]*Sturmgeist steps toward the caster of Valor[\s\S]*steels themselves with Valor[\s\S]*Sturmgeist's attack fails/);
    expect(log).not.toMatch(/falls into the Bottomless Pit|strike damage to Field Laborers/);
    expect(log.includes('Sturmgeist strikes the spellcaster for 3.')).toBe(!avatarDiagonal);
  });

  it('spends Valor without a buff if its selected spellcaster is killed by Sturmgeist', async () => {
    const f = setup({ geist: true, wizard: true });
    expect(await attack(f, { cast: true })).toEqual(['Valor']);
    expect(f.game.board[0][2].units).not.toContain(f.wizard);
    expect(f.attacker).toMatchObject({ ...pit, tapped: true, damage: 0 });
    expect(f.defender).toMatchObject({ ...battle, tapped: true, damage: 0 });
    expect(strikeDamagePlus(f.game, f.defender)).toBe(2);
    expect(f.game.handSpells[2]).not.toContain(f.spell);
    expect(f.game.cemetery[2]).toContainEqual(expect.objectContaining({ id: f.spell.id }));
    expect(f.game.log.some(line => line.startsWith('Valor resolves without effect'))).toBe(true);
  });
});
