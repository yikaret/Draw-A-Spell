import { afterEach, describe, expect, it, vi } from 'vitest';
import { readNativeArtPackInstallMeta } from './nativeArtPack';

afterEach(() => vi.unstubAllGlobals());
describe('native artwork metadata on restricted browsers', () => {
  it('does not throw when the browser blocks access to the storage property', () => {
    const win = Object.defineProperty({}, 'localStorage', { get: () => { throw new Error('Storage disabled'); } });
    vi.stubGlobal('window', win);
    expect(readNativeArtPackInstallMeta()).toBeNull();
  });
  it('falls back safely when reading a stored value fails', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new Error('Read denied'); } } });
    expect(readNativeArtPackInstallMeta()).toBeNull();
  });
});
