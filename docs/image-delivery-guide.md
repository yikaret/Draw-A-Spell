# Image Delivery Guide (DrawASpell)

## Artwork variants and quality settings

The asset origin is a separate Cloudflare Pages project, `drawaspell-assets`, currently configured as `https://drawaspell-assets.pages.dev`. The app is published to the `drawaspell` project and served at `drawaspell.com`.

- **Optimized** is the default. Known artwork paths select real, pre-generated WebP files under `/assets/optimized/`.
- **High Res** selects the original source files at their existing paths, usually `/assets/Images/`. It does not enlarge a source image or guarantee that every source is high resolution.
- Originals, including existing foil files, are preserved. The optimization step does not replace or delete them; it skips foil filenames when generating optimized variants.
- `src/artworkSources.ts` resolves only known mappings. It leaves unrelated external URLs, native file URLs, data/blob sources, and unmapped assets unchanged. Quality changes notify subscribed image consumers without rewriting card data.
- The shared `buildAssetFallbacks` loader includes the original source after the optimized variant. Do not rely on a guessed same-name `.webp` file: generated filenames include a content hash.

## Generate the optimized artwork

```sh
npm run generate:art:optimized
```

`scripts/prepare-optimized-art.mjs` reads non-foil PNG, JPEG, and WebP sources in `public/assets/Images/`, plus `Sorcery_Atlas.png` and `Sorcery_Spellbook.png`. It preserves image proportions and orientation, fits within **720 × 720 pixels without enlargement**, and encodes WebP at **quality 72, effort 4**.

The script creates:

- `public/assets/optimized/<source-name>-<content-hash>.webp`, using the first 16 characters of the output's SHA-256 hash.
- `public/assets/optimized-artwork.manifest.json`, recording source/output hashes, sizes, dimensions, and settings.
- `src/data/optimizedArtwork.json`, the original-to-optimized URL mapping bundled into the app.

Unchanged sources reuse verified outputs. Changed artwork gets a new URL; missing or corrupt generated files are rebuilt. Existing generated files are not automatically deleted, so older deployed app bundles can continue requesting their hashes while those files remain published.

Run this step after adding or replacing source art and before building an app that should use it. Asset preparation runs it automatically; ordinary `build`, `build:cf`, and `build:cap` commands do not.

## Import a released card set

```sh
npm run sync:cards:release
npm run generate:art:optimized
npm run generate:art:manifest
```

`scripts/sync-release-catalog.mjs` imports set `008` from the public Sorcery API and downloads its non-foil faces from the official public Google Drive image folder linked by the API documentation. It does not hotlink the private Sorcery CDN. The generated catalog records source URLs, retrieval date, and API checksum; existing source files remain available for High Res mode.

The importer validates the expected 69 new cards and 120 released faces before replacing the catalog. It preserves the printed Deep Snow targeting and Runeling rarity where the released artwork currently differs from the API, with those discrepancies explicitly recorded. Review those exceptions against future official corrections rather than silently discarding them.

`src/cards/releasedCatalog.ts` is the automation boundary: only regression-tested entries are added to the normal card pool. Reference-only entries remain visible in Latest Cards but cannot be selected for normal decks. Adding art or rules text alone is not sufficient to mark a card ready. Run the full test suite and check the mobile library, Site orientation, and both artwork quality modes before publishing.

As of November 20, 2026, all 69 new released cards are enabled, including the final 25 implementations. The printed damage diagrams for Frost Breath, King Krakalak, and Rite of Eruption are retained explicitly rather than inferred from plain API text.

## Audit rules coverage

```sh
npm run audit:catalog
npm run audit:catalog:check
npx vitest run
```

The generated `public/cards.functionality.audit.json` covers the actual playable catalog, using the same mapper and spell registry as the app. It records artwork availability, rules text, resolver links, keyword/family paths, and regression references. Regenerate it after source changes; the check command rejects stale source hashes or catalog data.

The audit distinguishes artwork listed in the checked-in image-pack inventory from unlisted files that are actually present on disk. It does not probe the CDN. This keeps the report consistent when generated from a clean checkout that relies on the CDN for card art.

A linked resolver or test reference is evidence of implementation, not proof that every possible interaction is correct. Manually traced shared families are distinguished from dedicated card regressions, and limitations are recorded in the report. Review new printed effects and add behavioral tests before enabling future cards.

The November audit maps 1,178 runtime cards with no rejected rows, unresolved Magic resolvers, or missing declared local artwork. Its 37 blank rules-text entries are intentional: 14 resource Sites and 23 vanilla Units, including local Foot Soldier aliases, have no printed rules ability. This does not certify every interaction; competing continuous silence-source timestamp ordering remains an explicitly recorded coverage limitation.

Ancient Thaw can use genuine Alpha Beast printings. Tap the Beast in the Deck Workshop and choose **Add Alpha to Collection** when available. Alpha metadata is taken from the original Alpha printing rather than relabeling a newer card; online deck setup transmits only printing identifiers and rebuilds their verified rules on the host.

## Production configuration

`.env.production` currently contains:

```env
VITE_ASSET_CDN_BASE_URL=https://drawaspell-assets.pages.dev
VITE_CF_IMAGE_LOADER=auto
VITE_CF_IMAGE_FORMAT=webp
VITE_CF_IMAGE_QUALITY=65
VITE_CF_IMAGE_WIDTH=720
```

`VITE_CF_IMAGE_LOADER=auto` currently **disables Cloudflare image resizing**. Production uses static original/optimized files, not `/cdn-cgi/image/...` transformations. The `VITE_CF_IMAGE_*` format, quality, and width settings apply only when that optional loader is explicitly enabled; they do not control the pre-generated WebP pipeline above.

Web builds rewrite asset paths to the configured CDN. Native builds use `VITE_ASSET_CDN_SCOPE=images`, limiting that rewriting to original `/assets/Images/*` paths before selection of their optimized counterparts. Small local UI assets and native deck backs remain bundled.

## Publish assets before the app

For an artwork update and app release:

```sh
env -u CF_CARD_ASSET_SOURCE npm run cf:assets:deploy
# Verify the generated artwork URLs on the CDN before continuing.
npm run cf:pages:deploy
```

- `generate:art:manifest` refreshes the native original-art inventory in `public/assets/image-pack-manifest.json`. It leaves the file unchanged when that inventory is unchanged.
- `cf:assets:deploy` requires the full artwork checkout. It checks for every original in the existing image-pack manifest before refreshing that manifest and generating optimized artwork. Then it stages and publishes the complete artwork package to `drawaspell-assets` on branch `main`.
- `cf:pages:deploy` uses the checked-in artwork manifests and the existing CDN. It works from the source-only Git checkout, removes mirrored public assets from `dist/assets` except the clean logo, and publishes the app to `drawaspell` on branch `main`. Use this for game-only updates.
- `cf:deploy:all` runs the asset deployment followed immediately by the app deployment. Use the separate commands above when a CDN verification pause is needed.

Keep `CF_CARD_ASSET_SOURCE` unset for this pipeline. That legacy override replaces the staged `Images` directory wholesale; an incomplete or reduced external source can remove original High Res assets and leave the generated mapping or native inventory inconsistent with the published files.

Cloudflare Pages asset deployments are complete site snapshots, not a patch upload. Do not deploy a folder containing only the newly generated images: retain the existing originals, generated hashes, UI assets, and manifests.

The asset package's `_headers` gives `/assets/Images/*` and `/assets/optimized/*` a one-year immutable cache policy. Its three artwork manifests use revalidation headers rather than immutable caching. Preserve hashed URLs and publish the matching mapping with the app; do not overwrite an optimized file's content at an existing hash path.

## Verify the release

1. Check the output inventory and hashes in `optimized-artwork.manifest.json`, including any newly added card faces.
2. Request a mapped `/assets/optimized/...webp` URL from the configured CDN. Confirm HTTP 200, `Content-Type: image/webp`, the expected dimensions, and the immutable cache header.
3. Request the corresponding original path and confirm it still succeeds.
4. In a browser, switch between Optimized and High Res in Settings. Confirm the image requests change to the mapped WebP and original paths respectively; neither should require `/cdn-cgi/image/`.
5. Check the splash screen, hand, Site previews, deck backs, and missing-art fallback behavior. Verify portrait/landscape orientation is unchanged.

## Capacitor and downloaded artwork

`build:cap` uses `VITE_BUILD_TARGET=cap` and `VITE_ASSET_CDN_SCOPE=images`. After building, `scripts/prune-capacitor-bundle-assets.mjs` removes `Images`, `images`, and `optimized` directories from the output; essential UI assets remain local. The `cap:sync*` commands rebuild before syncing.

The optional **Download Art Pack** action is a separate native feature. Its `image-pack-manifest.json` still inventories the **original** `/assets/Images/*` files, not the generated WebP set. Downloads are stored in the app sandbox through Capacitor Filesystem and File Transfer.

- In Optimized mode, a valid installed original-art file is preferred for offline use. If it is unavailable, network artwork can use the mapped optimized variant.
- High Res bypasses that installed-art preference and requests the original CDN source.
- Removing the pack or finding that its version does not match the manifest disables the installed-art lookup. The WebP generation pipeline does not convert an existing downloaded pack.

## Changing the CDN origin

Before changing `VITE_ASSET_CDN_BASE_URL`, verify the new host's DNS/TLS and publish the complete asset package at the same `/assets/...` paths, including originals and optimized hashes. Then rebuild and deploy the app, and check both quality modes. Current custom-domain or DNS authorization status must be checked in Cloudflare; it is not established by this guide.
