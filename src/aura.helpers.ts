type PlayerId = 1 | 2

type AuraSourceEntry = {
  owner: PlayerId
  card: any
}

const STORAGE_KEY = '_pendingAuraCards'
let cemeteryRouter: ((g: any, owner: PlayerId, card: any) => void) | undefined

/** Keep aura departures on the same replacement-effect path as other cards. */
export function provideAuraCemeteryRouter(router: (g: any, owner: PlayerId, card: any) => void): void {
  cemeteryRouter = router
}

const ensureStorage = (g: any): Record<string, AuraSourceEntry> => {
  if (!g[STORAGE_KEY]) {
    g[STORAGE_KEY] = Object.create(null) as Record<string, AuraSourceEntry>
  }
  return g[STORAGE_KEY]
}

export function trackAuraSourceCard(g: any, aura: { id?: string }, owner: PlayerId, card: any): void {
  if (!aura?.id) return
  const store = ensureStorage(g)
  store[aura.id] = { owner, card: structuredClone(card) }
  // The controller can change (e.g. Enchantress → Mesmerism); King Arthur
  // needs the original owner even while the physical card lives in this index.
  Object.assign(aura,{_ownerPid:owner});
}

export function releaseAuraSourceCard(g: any, aura: { id?: string }): void {
  if (!aura?.id) return
  const store = g[STORAGE_KEY] as Record<string, AuraSourceEntry> | undefined
  if (!store) return
  const entry = store[aura.id]
  if (!entry) return
  const { owner, card } = entry
  delete store[aura.id]
  if (Object.keys(store).length === 0) delete g[STORAGE_KEY]
  if (cemeteryRouter) cemeteryRouter(g, owner, structuredClone(card))
  else if (g.cemetery && g.cemetery[owner]) g.cemetery[owner].push(structuredClone(card))
}

export function hasTrackedAuraSource(g: any, aura: { id?: string }): boolean {
  if (!aura?.id) return false
  const store = g[STORAGE_KEY] as Record<string, AuraSourceEntry> | undefined
  return !!store && aura.id in store
}

export function peekAuraSourceCard(g: any, aura: { id: string }): AuraSourceEntry['card'] | undefined {
  const store = g[STORAGE_KEY] as Record<string, AuraSourceEntry> | undefined;
  return store?.[aura.id]?.card;
}

export function extractAuraSourceCard(g: any, aura: { id?: string }): { owner: PlayerId; card: any } | null {
  if (!aura?.id) return null
  const store = g[STORAGE_KEY] as Record<string, AuraSourceEntry> | undefined
  if (!store) return null
  const entry = store[aura.id]
  if (!entry) return null
  delete store[aura.id]
  if (Object.keys(store).length === 0) delete g[STORAGE_KEY]
  return { owner: entry.owner, card: structuredClone(entry.card) }
}
