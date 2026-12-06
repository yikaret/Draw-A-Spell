import { Capacitor } from '@capacitor/core';
import { FileTransfer } from '@capacitor/file-transfer';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

export type NativeArtPackManifestEntry = {
  path: string;
  size: number;
};

export type NativeArtPackManifest = {
  version: string;
  generatedAt: string;
  root: string;
  fileCount: number;
  totalBytes: number;
  files: NativeArtPackManifestEntry[];
};

export type NativeArtPackInstallMeta = {
  version: string;
  fileCount: number;
  totalBytes: number;
  installedAt: string;
};

export type NativeArtPackProgress = {
  completed: number;
  total: number;
  bytesDownloaded: number;
  totalBytes: number;
  currentPath?: string;
};

const NATIVE_ART_PACK_ROOT_DIR = 'card-art-pack';
const NATIVE_ART_PACK_KEEP_FILE = `${NATIVE_ART_PACK_ROOT_DIR}/.keep`;
const NATIVE_ART_PACK_META_KEY = 'sorcery.nativeArtPack.install.v1';
export const NATIVE_ART_PACK_MANIFEST_URL = '/assets/image-pack-manifest.json';

let runtimeRootWebUrl = '';
let runtimeKnownPaths = new Set<string>();
let runtimeVersion = '';

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.localStorage;
  } catch {
    return false;
  }
}

function normalizeAssetPath(assetPath?: string | null): string | undefined {
  if (!assetPath) return undefined;
  const trimmed = `${assetPath}`.trim();
  if (!/^\/assets\/images\//i.test(trimmed)) return undefined;
  return trimmed.replace(/^\/assets\/images\//i, '/assets/Images/').replace(/\/{2,}/g, '/');
}

function storagePathForAsset(assetPath: string): string {
  return `${NATIVE_ART_PACK_ROOT_DIR}/${assetPath.replace(/^\/+/, '')}`;
}

function encodePathSegments(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function filesystemErrorMessage(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return '';
}

function isAlreadyExistsFilesystemError(error: unknown): boolean {
  const message = filesystemErrorMessage(error).toLowerCase();
  return (
    message.includes('already exists') ||
    message.includes('cannot be overwritten') ||
    message.includes('file exists') ||
    message.includes('eexist')
  );
}

async function ensureDirectoryExists(path: string): Promise<void> {
  if (!path) return;
  try {
    await Filesystem.mkdir({
      directory: Directory.Data,
      path,
      recursive: true,
    });
    return;
  } catch (error) {
    if (!isAlreadyExistsFilesystemError(error)) throw error;
  }

  const stat = await Filesystem.stat({
    directory: Directory.Data,
    path,
  });
  if (stat.type !== 'directory') {
    throw new Error(`Art pack install path is not a directory: ${path}`);
  }
}

async function ensureRootWebUrl(): Promise<string> {
  await Filesystem.writeFile({
    directory: Directory.Data,
    path: NATIVE_ART_PACK_KEEP_FILE,
    data: 'keep',
    encoding: Encoding.UTF8,
    recursive: true,
  });
  const { uri } = await Filesystem.getUri({
    directory: Directory.Data,
    path: NATIVE_ART_PACK_KEEP_FILE,
  });
  const baseUri = uri.replace(/\/\.keep$/, '');
  return Capacitor.convertFileSrc(baseUri).replace(/\/+$/, '');
}

function saveInstallMeta(meta: NativeArtPackInstallMeta): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(NATIVE_ART_PACK_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore persistence failures; the runtime can still use the current session download.
  }
}

function clearInstallMeta(): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.removeItem(NATIVE_ART_PACK_META_KEY);
  } catch {
    // Ignore persistence failures.
  }
}

export function readNativeArtPackInstallMeta(): NativeArtPackInstallMeta | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = window.localStorage.getItem(NATIVE_ART_PACK_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NativeArtPackInstallMeta> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.version || !Number.isFinite(parsed.fileCount) || !Number.isFinite(parsed.totalBytes)) return null;
    return {
      version: `${parsed.version}`,
      fileCount: Math.max(0, Number(parsed.fileCount) || 0),
      totalBytes: Math.max(0, Number(parsed.totalBytes) || 0),
      installedAt: `${parsed.installedAt ?? ''}`,
    };
  } catch {
    return null;
  }
}

function disableRuntime(): void {
  runtimeRootWebUrl = '';
  runtimeKnownPaths = new Set<string>();
  runtimeVersion = '';
}

function enableRuntime(manifest: NativeArtPackManifest, rootWebUrl: string): void {
  runtimeRootWebUrl = rootWebUrl.replace(/\/+$/, '');
  runtimeKnownPaths = new Set(
    manifest.files
      .map((entry) => normalizeAssetPath(entry.path))
      .filter((value): value is string => !!value),
  );
  runtimeVersion = manifest.version;
}

export function isNativeArtPackSupported(): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  const platform = Capacitor.getPlatform();
  return platform === 'ios' || platform === 'android';
}

export function getNativeArtPackRuntimeVersion(): string {
  return runtimeVersion;
}

export function resolveNativeArtPackSrc(assetPath?: string | null): string | undefined {
  const normalized = normalizeAssetPath(assetPath);
  if (!normalized || !runtimeRootWebUrl || runtimeKnownPaths.size === 0) return undefined;
  if (!runtimeKnownPaths.has(normalized)) return undefined;
  const relativePath = normalized.replace(/^\/+/, '');
  return `${runtimeRootWebUrl}/${encodePathSegments(relativePath)}`;
}

export async function loadNativeArtPackManifest(): Promise<NativeArtPackManifest> {
  const response = await fetch(NATIVE_ART_PACK_MANIFEST_URL, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Art manifest request failed (${response.status}).`);
  }
  const raw = (await response.json()) as Partial<NativeArtPackManifest> | null;
  const files = Array.isArray(raw?.files)
    ? raw.files
        .map((entry) => {
          const path = normalizeAssetPath((entry as NativeArtPackManifestEntry | undefined)?.path);
          const size = Math.max(0, Number((entry as NativeArtPackManifestEntry | undefined)?.size) || 0);
          if (!path) return null;
          return { path, size };
        })
        .filter((entry): entry is NativeArtPackManifestEntry => !!entry)
    : [];
  const totalBytes = files.reduce((sum, entry) => sum + entry.size, 0);
  return {
    version: `${raw?.version ?? 'unknown'}`.trim() || 'unknown',
    generatedAt: `${raw?.generatedAt ?? ''}`,
    root: '/assets/Images',
    fileCount: files.length,
    totalBytes,
    files,
  };
}

export async function refreshNativeArtPackRuntime(manifest: NativeArtPackManifest): Promise<boolean> {
  if (!isNativeArtPackSupported()) {
    disableRuntime();
    return false;
  }
  const meta = readNativeArtPackInstallMeta();
  if (!meta || meta.version !== manifest.version) {
    disableRuntime();
    return false;
  }
  const probeEntry = manifest.files[0];
  if (probeEntry) {
    try {
      await Filesystem.stat({
        directory: Directory.Data,
        path: storagePathForAsset(probeEntry.path),
      });
    } catch {
      disableRuntime();
      return false;
    }
  }
  const rootWebUrl = await ensureRootWebUrl();
  enableRuntime(manifest, rootWebUrl);
  return true;
}

function describeTransferError(error: unknown, assetPath?: string): Error {
  const fallback = assetPath ? `Failed to download ${assetPath}.` : 'Failed to download art pack.';
  if (!error || typeof error !== 'object') return new Error(fallback);
  const err = error as { message?: string; code?: string; data?: { httpStatus?: number; body?: string } };
  const httpStatus = Number(err.data?.httpStatus);
  if (Number.isFinite(httpStatus) && httpStatus > 0) {
    return new Error(`${fallback} HTTP ${httpStatus}.`);
  }
  if (err.code && err.message) return new Error(`${fallback} ${err.code}: ${err.message}`);
  if (err.message) return new Error(`${fallback} ${err.message}`);
  return new Error(fallback);
}

export async function downloadNativeArtPack(
  manifest: NativeArtPackManifest,
  opts: {
    cdnBase: string;
    onProgress?: (progress: NativeArtPackProgress) => void;
  },
): Promise<NativeArtPackInstallMeta> {
  if (!isNativeArtPackSupported()) {
    throw new Error('Art pack downloads are only available in the iOS/Android app.');
  }
  const cdnBase = `${opts.cdnBase ?? ''}`.trim().replace(/\/+$/, '');
  if (!cdnBase) {
    throw new Error('No remote art CDN is configured for this build.');
  }

  await ensureRootWebUrl();
  let completed = 0;
  let bytesDownloaded = 0;
  const total = manifest.files.length;
  const totalBytes = manifest.totalBytes;
  opts.onProgress?.({ completed, total, bytesDownloaded, totalBytes });

  for (const entry of manifest.files) {
    const storagePath = storagePathForAsset(entry.path);
    const parentDir = storagePath.slice(0, storagePath.lastIndexOf('/'));
    await ensureDirectoryExists(parentDir);
    const { uri } = await Filesystem.getUri({
      directory: Directory.Data,
      path: storagePath,
    });
    try {
      await FileTransfer.downloadFile({
        url: `${cdnBase}${entry.path}`,
        path: uri,
        progress: false,
        connectTimeout: 45000,
        readTimeout: 120000,
      });
    } catch (error) {
      throw describeTransferError(error, entry.path);
    }
    completed += 1;
    bytesDownloaded += entry.size;
    opts.onProgress?.({
      completed,
      total,
      bytesDownloaded,
      totalBytes,
      currentPath: entry.path,
    });
  }

  const meta: NativeArtPackInstallMeta = {
    version: manifest.version,
    fileCount: manifest.fileCount,
    totalBytes: manifest.totalBytes,
    installedAt: new Date().toISOString(),
  };
  saveInstallMeta(meta);
  const rootWebUrl = await ensureRootWebUrl();
  enableRuntime(manifest, rootWebUrl);
  return meta;
}

export async function removeNativeArtPack(): Promise<void> {
  try {
    await Filesystem.rmdir({
      directory: Directory.Data,
      path: NATIVE_ART_PACK_ROOT_DIR,
      recursive: true,
    });
  } catch {
    // Ignore missing-path errors.
  }
  clearInstallMeta();
  disableRuntime();
}
