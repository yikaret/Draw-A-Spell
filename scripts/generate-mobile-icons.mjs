#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceArg = process.argv[2] ?? 'DASLogo.png';
const sourcePath = path.resolve(rootDir, sourceArg);

if (!existsSync(sourcePath)) {
  throw new Error(`Icon source not found: ${sourcePath}`);
}

const iosIconSetDir = path.join(rootDir, 'ios', 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset');
const iosContentsPath = path.join(iosIconSetDir, 'Contents.json');
const androidResDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'res');

const adaptiveForegroundSizes = {
  mdpi: 108,
  hdpi: 162,
  xhdpi: 216,
  xxhdpi: 324,
  xxxhdpi: 432,
};

const legacyLauncherSizes = {
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192,
};

const adaptiveInsetRatio = 0.82;

function runSips(args) {
  try {
    execFileSync('sips', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    const stderr = error && typeof error === 'object' && 'stderr' in error
      ? `${error.stderr ?? ''}`.trim()
      : '';
    throw new Error(stderr || `sips failed: ${args.join(' ')}`);
  }
}

function ensureDir(dirPath) {
  mkdirSync(dirPath, { recursive: true });
}

function renderSquarePng(outputPath, pixelSize) {
  ensureDir(path.dirname(outputPath));
  runSips([
    '-s', 'format', 'png',
    '--resampleHeightWidth', String(pixelSize), String(pixelSize),
    sourcePath,
    '--out', outputPath,
  ]);
}

function renderInsetPng(outputPath, pixelSize) {
  ensureDir(path.dirname(outputPath));
  const insetSize = Math.max(1, Math.round(pixelSize * adaptiveInsetRatio));
  const tempPath = path.join(
    os.tmpdir(),
    `das-icon-${process.pid}-${pixelSize}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`,
  );
  renderSquarePng(tempPath, insetSize);
  runSips([
    '--padToHeightWidth', String(pixelSize), String(pixelSize),
    '--padColor', 'FFFFFF',
    tempPath,
    '--out', outputPath,
  ]);
}

function generateIosIcons() {
  const contents = JSON.parse(readFileSync(iosContentsPath, 'utf8'));
  let count = 0;
  for (const image of contents.images ?? []) {
    if (!image.filename || !image.size) continue;
    const sizePart = `${image.size}`.split('x')[0];
    const baseSize = Number(sizePart);
    const scale = image.scale ? Number(`${image.scale}`.replace(/x$/i, '')) : 1;
    if (!Number.isFinite(baseSize) || !Number.isFinite(scale)) continue;
    const pixelSize = Math.round(baseSize * scale);
    if (pixelSize <= 0) continue;
    renderSquarePng(path.join(iosIconSetDir, image.filename), pixelSize);
    count += 1;
  }
  return count;
}

function generateAndroidIcons() {
  let count = 0;
  for (const [density, pixelSize] of Object.entries(legacyLauncherSizes)) {
    const dir = path.join(androidResDir, `mipmap-${density}`);
    renderSquarePng(path.join(dir, 'ic_launcher.png'), pixelSize);
    renderSquarePng(path.join(dir, 'ic_launcher_round.png'), pixelSize);
    count += 2;
  }
  for (const [density, pixelSize] of Object.entries(adaptiveForegroundSizes)) {
    const dir = path.join(androidResDir, `mipmap-${density}`);
    renderInsetPng(path.join(dir, 'ic_launcher_foreground.png'), pixelSize);
    count += 1;
  }
  return count;
}

const iosCount = generateIosIcons();
const androidCount = generateAndroidIcons();

console.log(`Generated ${iosCount} iOS app icons and ${androidCount} Android launcher assets from ${path.relative(rootDir, sourcePath)}.`);
