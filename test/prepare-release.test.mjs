import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { packageAddon } from '../scripts/package-addon.mjs';
import {
  nextPatchVersion,
  prepareRelease,
  unreleasedChangelogSection,
  versionedChangelogEntry,
} from '../scripts/prepare-release.mjs';
import { verifyReleaseReadiness } from '../scripts/verify-release-readiness.mjs';

test('nextPatchVersion increments the patch version', () => {
  assert.equal(nextPatchVersion('0.2.8'), '0.2.9');
  assert.equal(nextPatchVersion('v1.4.99'), '1.4.100');
});

test('nextPatchVersion promotes a prerelease to its stable version', () => {
  assert.equal(nextPatchVersion('1.0.5-beta.2'), '1.0.5');
});

test('prepareRelease updates package.json and TOC version together', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'qwt-addon-release-'));
  const packagePath = path.join(tmp, 'package.json');
  const tocPath = path.join(tmp, 'QuickWoWTalents.toc');
  const changelogPath = path.join(tmp, 'CHANGELOG.md');
  const curseforgeChangelogPath = path.join(tmp, 'CURSEFORGE_CHANGELOG.md');

  await fs.writeFile(packagePath, `${JSON.stringify({ name: 'quickwowtalents-addon', version: '0.2.8' }, null, 2)}\n`, 'utf8');
  await fs.writeFile(tocPath, '## Title: Quick WoW Talents\n## Version: 0.2.8\nQuickWoWTalents.lua\n', 'utf8');
  await fs.writeFile(changelogPath, '# Changelog\n\n## Unreleased\n\n- Added a test feature.\n\n## 0.2.8\n\nPrevious release.\n', 'utf8');

  const result = await prepareRelease({ packagePath, tocPath, changelogPath, curseforgeChangelogPath, repoRoot: tmp, version: '0.3.0' });
  const updatedPackage = JSON.parse(await fs.readFile(packagePath, 'utf8'));
  const updatedToc = await fs.readFile(tocPath, 'utf8');
  const updatedChangelog = await fs.readFile(changelogPath, 'utf8');
  const curseforgeChangelog = await fs.readFile(curseforgeChangelogPath, 'utf8');

  assert.deepEqual(result, { previousVersion: '0.2.8', nextVersion: '0.3.0', previousTag: null });
  assert.equal(updatedPackage.version, '0.3.0');
  assert.match(updatedToc, /^## Version: 0\.3\.0$/m);
  assert.match(updatedChangelog, /^## 0\.3\.0 - \d{4}-\d{2}-\d{2}$/m);
  assert.match(updatedChangelog, /- Updated bundled recommendation data from quickwowtalents\.com\./);
  assert.match(updatedChangelog, /- Added a test feature\./);
  assert.match(updatedChangelog, /^## 0\.2\.8$/m);
  assert.match(curseforgeChangelog, /^QuickWoWTalents 0\.3\.0 - \d{4}-\d{2}-\d{2}$/m);
  assert.match(curseforgeChangelog, /- Updated bundled recommendation data from quickwowtalents\.com\./);
  assert.match(curseforgeChangelog, /- Added a test feature\./);
  assert.doesNotMatch(curseforgeChangelog, /^#/m);
  assert.doesNotMatch(curseforgeChangelog, /^## Unreleased$/m);
  assert.doesNotMatch(curseforgeChangelog, /^## 0\.2\.8$/m);
  assert.doesNotMatch(curseforgeChangelog, /^## 0\.3\.0 - /m);
});

test('prepareRelease accepts a prerelease package version when cutting stable', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'qwt-addon-release-'));
  const packagePath = path.join(tmp, 'package.json');
  const tocPath = path.join(tmp, 'QuickWoWTalents.toc');
  const changelogPath = path.join(tmp, 'CHANGELOG.md');

  await fs.writeFile(packagePath, `${JSON.stringify({ name: 'quickwowtalents-addon', version: '1.0.5-beta.2' }, null, 2)}\n`, 'utf8');
  await fs.writeFile(tocPath, '## Title: Quick WoW Talents\n## Version: 1.0.5-beta.2\nQuickWoWTalents.lua\n', 'utf8');
  await fs.writeFile(changelogPath, '# Changelog\n\n## Unreleased\n\n## 1.0.4\n\nPrevious release.\n', 'utf8');

  const result = await prepareRelease({ packagePath, tocPath, changelogPath, repoRoot: tmp });
  const updatedPackage = JSON.parse(await fs.readFile(packagePath, 'utf8'));
  const updatedToc = await fs.readFile(tocPath, 'utf8');
  const updatedChangelog = await fs.readFile(changelogPath, 'utf8');

  assert.deepEqual(result, { previousVersion: '1.0.5-beta.2', nextVersion: '1.0.5', previousTag: null });
  assert.equal(updatedPackage.version, '1.0.5');
  assert.match(updatedToc, /^## Version: 1\.0\.5$/m);
  assert.match(updatedChangelog, /^## 1\.0\.5 - \d{4}-\d{2}-\d{2}$/m);
});

test('preparing and packaging a release cannot make stale addon data ready', async () => {
  const repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'qwt-addon-stale-release-'));
  const packagePath = path.join(repoRoot, 'package.json');
  const tocPath = path.join(repoRoot, 'QuickWoWTalents.toc');
  const changelogPath = path.join(repoRoot, 'CHANGELOG.md');
  const curseforgeChangelogPath = path.join(repoRoot, 'CURSEFORGE_CHANGELOG.md');
  const dataPath = path.join(repoRoot, 'QuickWoWTalentsData.lua');
  const optionsPath = path.join(repoRoot, 'options.json');
  const catalogPath = path.join(repoRoot, 'talent-trees.json');
  const snapshotManifestPath = path.join(repoRoot, 'snapshot-manifest.json');
  const staleData = 'QuickWoWTalentsData = { schemaVersion = 2 }\n';

  await Promise.all([
    fs.writeFile(packagePath, `${JSON.stringify({ name: 'quickwowtalents-addon', version: '0.2.8' }, null, 2)}\n`, 'utf8'),
    fs.writeFile(tocPath, '## Interface: 120107, 120105\n## Version: 0.2.8\nQuickWoWTalentsData.lua\nQuickWoWTalents.lua\n', 'utf8'),
    fs.writeFile(path.join(repoRoot, 'QuickWoWTalents.lua'), '-- addon\n', 'utf8'),
    fs.writeFile(dataPath, staleData, 'utf8'),
    fs.writeFile(changelogPath, '# Changelog\n\n## Unreleased\n\n- Prepared metadata only.\n\n## 0.2.8\n\nPrevious release.\n', 'utf8'),
    fs.writeFile(path.join(repoRoot, '.pkgmeta'), 'manual-changelog:\n  filename: CURSEFORGE_CHANGELOG.md\n  markup-type: plain\n', 'utf8'),
    fs.writeFile(optionsPath, '{}\n', 'utf8'),
    fs.writeFile(catalogPath, '{}\n', 'utf8'),
  ]);
  const [addonBytes, optionsBytes, catalogBytes] = await Promise.all([
    fs.readFile(dataPath),
    fs.readFile(optionsPath),
    fs.readFile(catalogPath),
  ]);
  const record = (bytes) => ({
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  });
  await fs.writeFile(snapshotManifestPath, JSON.stringify({
    version: 1,
    files: {
      options: record(optionsBytes),
      catalog: record(catalogBytes),
      addon: record(addonBytes),
    },
  }));

  await prepareRelease({
    packagePath,
    tocPath,
    changelogPath,
    curseforgeChangelogPath,
    repoRoot,
    version: '0.2.9',
  });
  await packageAddon({ repoRoot });

  assert.equal(await fs.readFile(dataPath, 'utf8'), staleData);
  await assert.rejects(
    verifyReleaseReadiness({ repoRoot, optionsPath, catalogPath, snapshotManifestPath }),
    /source data contract.*schema 3/i,
  );
});

test('unreleasedChangelogSection extracts pending release notes', () => {
  const changelog = '# Changelog\n\n## Unreleased\n\n- First change.\n- Second change.\n\n## 1.0.0\n\nOld release.\n';

  assert.equal(unreleasedChangelogSection(changelog), '- First change.\n- Second change.');
});

test('versionedChangelogEntry includes version, data refresh, unreleased notes, and commit subjects', () => {
  const entry = versionedChangelogEntry({
    version: '1.0.8',
    date: '2026-05-06',
    previousTag: 'v1.0.7',
    unreleased: '- Added auto-open.',
    commitSubjects: ['Add Mythic+ auto-open support'],
  });

  assert.match(entry, /^## 1\.0\.8 - 2026-05-06$/m);
  assert.match(entry, /- Updated bundled recommendation data from quickwowtalents\.com\./);
  assert.match(entry, /- Added auto-open\./);
  assert.match(entry, /^### Changes since v1\.0\.7$/m);
  assert.match(entry, /- Add Mythic\+ auto-open support/);
});

test('versionedChangelogEntry supports CurseForge-friendly plain output', () => {
  const entry = versionedChangelogEntry({
    version: '1.0.8',
    date: '2026-05-06',
    previousTag: 'v1.0.7',
    unreleased: '- Added auto-open.',
    commitSubjects: ['Add Mythic+ auto-open support'],
    plainTitle: true,
  });

  assert.match(entry, /^QuickWoWTalents 1\.0\.8 - 2026-05-06$/m);
  assert.match(entry, /- Updated bundled recommendation data from quickwowtalents\.com\./);
  assert.match(entry, /- Added auto-open\./);
  assert.match(entry, /^Changes since v1\.0\.7$/m);
  assert.doesNotMatch(entry, /^#/m);
  assert.doesNotMatch(entry, /^## 1\.0\.8 - 2026-05-06$/m);
});

test('.pkgmeta points CurseForge at the scoped plain changelog', async () => {
  const packageMeta = await fs.readFile(new URL('../.pkgmeta', import.meta.url), 'utf8');

  assert.match(packageMeta, /manual-changelog:\r?\n\s+filename: CURSEFORGE_CHANGELOG\.md\r?\n\s+markup-type: plain/m);
});
