import { describe, expect, it } from 'vitest';
import {
  activateMeatHook, cpuLineTargetsInDirection, disableUnitUntilNextTurn, mapRowToCard,
  shootProjectile, startGameForTest, summonUnitCardAt, throwHolyWater, wardCount,
  withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';
import release from './data/releasedCards.json';

function realm(): Game {
  const avatar: Extract<Card, { kind: 'Avatar' }> = { kind: 'Avatar', id: 'avatar', name: 'Sorcerer',
    element: 'Air', power: 1, life: 20, code: 'SORCERER' };
  const g = startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.turn = 1; g.turnNumber = 4; g.phase = 'Main';
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Air'], isWater: false };
  }
  return g;
}

function body(g: Game, name: string, x: number, y: number, extra?: Partial<Token>): Token {
  const known = release.cards.find(row => row.definition.name === name);
  const card = known ? mapRowToCard(known.definition as Parameters<typeof mapRowToCard>[0]) : null;
  const profile: Extract<Card, { kind: 'Unit' }> = card?.kind === 'Unit' ? card : { kind: 'Unit',
    id: `card-${name}`, name, element: 'Air', cost: 2, threshold: {}, power: 8, subTypes: ['Mortal'], spellcaster: undefined };
  const token = summonUnitCardAt(g, extra?.player ?? 1, profile, x, y, 'surface', { setupOnly: true, bypassPlacement: true })!;
  return Object.assign(token, extra);
}

function artifact(g: Game, name: string, carrier?: Token): Artifact {
  const art: Artifact = { id: name, name, kind: 'Artifact', owner: 1, player: carrier?.player ?? null,
    x: carrier?.x ?? 0, y: carrier?.y ?? 1, region: 'surface', carriedBy: carrier?.id ?? null };
  g.artifacts.push(art);
  if (carrier) carrier.carrying.push(art.id);
  else g.board[art.y][art.x].artifacts.push(art);
  return art;
}

describe('Sissi Marksmen: shoot across edges without connecting the realm', () => {
  it.each([false, true])('Grapple Shot hits as Sissi but only moves the shooter through a real seam (%s)', async globe => {
    const g = realm(), shooter = body(g, 'Sissi Marksmen', 0, 0);
    const victim = body(g, 'Target', 0, g.height - 1, { player: 2 });
    if (globe) artifact(g, 'Magellan Globe');
    let strikes = 0;
    await withModalQueueForTest(prompt => {
      if (prompt.kind === 'single') prompt.resolve('N');
      else if (prompt.kind === 'confirm') { strikes++; prompt.resolve(true); }
      else throw new Error(prompt.title);
    }, () => runSpell(g, 1, { name: 'Grapple Shot' }, { kind: 'click', x: shooter.x, y: shooter.y, casterId: g.avatars[1].id }));
    expect(g.log.some(line => line.startsWith('Grapple Shot hits Target'))).toBe(true);
    expect([shooter.y, victim.damage, strikes]).toEqual(globe ? [victim.y, 2, 1] : [0, 0, 0]);
  });

  it.each(['sissi', 'flat', 'globe'] as const)('Meat Hook respects the actual shooter, edge lock, and real movement (%s)', async mode => {
    const g = realm(), shooter = body(g, 'Sissi Marksmen', 0, 0);
    const victim = body(g, 'Polar Bears', 0, g.height - 1, { player: 2 });
    if (mode === 'globe') artifact(g, 'Magellan Globe');
    if (mode === 'flat') { artifact(g, 'Magellan Globe'); body(g, 'Flat Realm Society', 4, 1, { player: 2 }); }
    const hook = artifact(g, 'Meat Hook', shooter);
    let offers = 0;
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'confirm') throw new Error(prompt.title);
      offers++; prompt.resolve(false);
    }, () => activateMeatHook(g, 1, shooter, hook, 'N'));
    expect(g.log.some(line => line.startsWith('Meat Hook hits Polar Bears'))).toBe(mode !== 'flat');
    expect([victim.y, offers]).toEqual(mode === 'globe' ? [0, 1] : [g.height - 1, 0]);
  });

  it.each([false, true])('Bone Spear gets the caster’s permission, not its sacrificed origin (%s)', async sissiCasts => {
    const g = realm();
    const caster = sissiCasts ? body(g, 'Sissi Marksmen', 1, 2, { spellcaster: true }) : g.avatars[1];
    const host = body(g, sissiCasts ? 'Sacrificed Undead' : 'Sissi Marksmen', 0, 0, { subTypes: ['Undead'] });
    const victim = body(g, 'Target', 0, g.height - 1, { player: 2 });
    Object.assign(g, { _pendingBoneSpear: { pid: 1, unitId: host.id, dir: 'N' } });
    expect(await runSpell(g, 1, { name: 'Bone Spear' }, { kind: 'immediate', casterId: caster.id })).toBe(true);
    expect(g.board[0][0].units).not.toContain(host);
    expect(victim.damage).toBe(sissiCasts ? 3 : 0);
  });

  it.each(['shoot', 'silenced', 'disabled'] as const)('routes a projectile Magic through the actual Sissi caster (%s)', async mode => {
    const g = realm(), caster = body(g, 'Sissi Marksmen', 0, 0, { spellcaster: true });
    const victim = body(g, 'Target', 0, g.height - 1, { player: 2 });
    if (mode === 'silenced') body(g, 'Sister Stefánia', 1, 0, { player: 2 });
    if (mode === 'disabled') expect(disableUnitUntilNextTurn(g, caster, 2, 'Freeze')).toBe(true);
    await runSpell(g, 1, { name: 'Firebolts' }, { kind: 'immediate', casterId: caster.id, declaredDirection: 'N' });
    expect(victim.damage).toBe(mode === 'shoot' ? 3 : 0);
  });

  it('aims Fireball at a clicked site across the permitted edge', async () => {
    const g = realm(), caster = body(g, 'Sissi Marksmen', 0, 0, { spellcaster: true });
    const inline = body(g, 'Inland unit', 0, 1, { player: 2 });
    const far = body(g, 'Far-side target', 0, g.height - 1, { player: 2 });
    await runSpell(g, 1, { name: 'Fireball' }, { kind: 'click', x: far.x, y: far.y, casterId: caster.id });
    expect([inline.damage, far.damage]).toEqual([0, 4]);
  });

  it('allows an actual projectile throw but not ordinary movement across the private seam', async () => {
    const g = realm(), shooter = body(g, 'Sissi Marksmen', 0, 0);
    const victim = body(g, 'Target', 0, g.height - 1, { player: 2 });
    artifact(g, 'Holy Water', shooter);
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'single') throw new Error(prompt.title);
      prompt.resolve('N');
    }, () => throwHolyWater(g, shooter));
    expect(wardCount(victim)).toBe(1);
    expect(shooter.y).toBe(0);
  });

  it('gives a normal ranged shooter the real Globe seam in both CPU preview and resolution', async () => {
    const g = realm(), shooter = body(g, 'Ordinary shooter', 0, 1, { ranged: 1, power: 2 });
    const far = body(g, 'Target', g.width - 1, 1, { player: 2 });
    artifact(g, 'Magellan Globe');
    expect(cpuLineTargetsInDirection(g, 1, shooter, 'W')?.target).toBe(far);
    await shootProjectile(g, 1, shooter.id, 'W');
    expect(far.damage).toBe(2);
  });
});
