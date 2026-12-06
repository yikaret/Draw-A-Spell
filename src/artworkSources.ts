import type { ArtworkQualityMode } from './artworkQuality'

export type ArtworkSourceOptions = {
  mode: ArtworkQualityMode
  cdnBase: string
  /** Immutable, generated mapping of original asset paths to optimized paths. */
  optimizedPaths: Readonly<Record<string, string>>
}

const reverseMappings = new WeakMap<object, Map<string, string>>()

const isAssetPath = (path: unknown): path is string =>
  typeof path === 'string' && /^\/assets\/.+/i.test(path) && !/[?#\\\r\n]/.test(path) &&
  !path.split('/').some(segment => segment === '.' || segment === '..')

function originalPathFor(optimizedPath: string, paths: ArtworkSourceOptions['optimizedPaths']): string | undefined {
  let reverse = reverseMappings.get(paths)
  if (!reverse) {
    reverse = new Map()
    for (const [original, optimized] of Object.entries(paths)) {
      if (isAssetPath(original) && isAssetPath(optimized) && !reverse.has(optimized)) {
        reverse.set(optimized, original)
      }
    }
    reverseMappings.set(paths, reverse)
  }
  return reverse.get(optimizedPath)
}

type AssetLocation = {
  path: string
  replacePath: (path: string) => string
}

function assetLocation(source: string, cdnBase: string): AssetLocation | undefined {
  if (/^(?:https?:)?\/\//i.test(source)) {
    if (!cdnBase) return undefined
    try {
      const base = new URL(cdnBase)
      if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.search || base.hash) return undefined
      const protocolRelative = source.startsWith('//')
      const url = new URL(source, base)
      if (url.origin !== base.origin || url.username || url.password) return undefined
      const prefix = base.pathname.replace(/\/+$/, '')
      if (prefix && !url.pathname.startsWith(`${prefix}/`)) return undefined
      const path = url.pathname.slice(prefix.length)
      if (!isAssetPath(path)) return undefined
      return {
        path,
        replacePath: (replacement) => {
          const result = new URL(url.href)
          result.pathname = `${prefix}${replacement}`
          return protocolRelative ? result.href.slice(result.protocol.length) : result.href
        },
      }
    } catch {
      return undefined
    }
  }

  // Native file URLs, data/blob sources, and arbitrary relative paths are not
  // asset-origin URLs and must never be rewritten into network requests.
  const match = source.match(/^(\/|\.\/|)(assets\/[^?#]*)([?#].*)?$/i)
  if (!match) return undefined
  const path = `/${match[2]}`
  if (!isAssetPath(path)) return undefined
  return { path, replacePath: replacement => `${match[1]}${replacement.slice(1)}${match[3] ?? ''}` }
}

// MANUAL GUIDE: Switch between original art and a known optimized file using
// src/data/optimizedArtwork.json. Unmapped sources keep their original path,
// and local paths, CDN URLs, and native file URLs keep their respective origins.
export function resolveArtworkSource(
  source: string | null | undefined,
  { mode, cdnBase, optimizedPaths }: ArtworkSourceOptions,
): string | undefined {
  if (source == null || !source.trim()) return undefined
  const location = assetLocation(source, cdnBase)
  if (!location) return source
  const replacement = mode === 'optimized'
    ? optimizedPaths[location.path]
    : originalPathFor(location.path, optimizedPaths)
  return replacement && isAssetPath(replacement) ? location.replacePath(replacement) : source
}
