import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseAddonLua } from '../scripts/parse-addon-lua.mjs';

import {
  TEST_IMPORT_STRING,
  UPDATE_REQUIRED_MESSAGE,
  createAddonHarness,
  makeRuntimeData
} from './helpers/lua-addon-harness.mjs';

const addonLuaPath = new URL('../QuickWoWTalents.lua', import.meta.url);

async function readAddonLua() {
  return readFile(addonLuaPath, 'utf8');
}

test('actual Lua runtime exposes the compatible encounter recommendation', async () => {
  const harness = await createAddonHarness({
    data: makeRuntimeData({ catalogWowBuild: '12.1.5.70000' })
  });

  assert.equal(harness.string('QuickWoWTalentsData.talentCatalog.wowBuild'), '12.1.5.70000');
  assert.equal(harness.string('(select(1, GetBuildInfo())) .. "." .. (select(2, GetBuildInfo()))'), '12.1.5.99999');
  assert.equal(harness.number('QuickWoWTalentsData.clientInterface'), 120105);
  assert.equal(harness.number('select(4, GetBuildInfo())'), 120105);
  harness.slash();

  assert.equal(harness.boolean('TEST.mainFrame ~= nil and TEST.mainFrame:IsShown()'), true);
  assert.equal(harness.string('TEST.importBox:GetText()'), TEST_IMPORT_STRING);
  assert.equal(harness.messages().some((message) => message.includes(UPDATE_REQUIRED_MESSAGE)), false);
});

test('/qwt opens the bundled recommendations on Retail 12.1.7', async () => {
  const data = parseAddonLua(await readFile(new URL('../QuickWoWTalentsData.lua', import.meta.url), 'utf8'));
  const harness = await createAddonHarness({ data, clientInterface: 120107, loadImportModules: true, loadPreferences: true });
  harness.slash();
  assert.equal(harness.boolean('TEST.mainFrame ~= nil and TEST.mainFrame:IsShown()'), true);
  const dungeon = data.modes.mplus.dungeons[0].id;
  const recommendation = data.recommendations[62]?.mplus?.encounters?.[dungeon];
  assert.equal(harness.string('TEST.importBox:GetText()'), recommendation?.importString ?? '');
  assert.equal(harness.messages().some(message => message.includes(UPDATE_REQUIRED_MESSAGE)), false);
  harness.slash('hide');
  harness.run('TEST.interface = 120108');
  harness.slash();
  assert.equal(harness.boolean('TEST.mainFrame:IsShown()'), false);
  assert.ok(harness.messages().some(message => message.includes(UPDATE_REQUIRED_MESSAGE)));
});

for (const [name, data] of [
  ['schema mismatch', makeRuntimeData({ schemaVersion: 2 })],
  ['previous-patch interface mismatch', makeRuntimeData({ clientInterface: 120100 })],
  ['interface mismatch', makeRuntimeData({ clientInterface: 120000 })]
]) {
  test(`actual Lua runtime blocks manual UI entry on ${name}`, async () => {
    const harness = await createAddonHarness({ data });
    harness.slash();

    assert.equal(harness.boolean('TEST.mainFrame == nil'), true);
    assert.deepEqual(harness.messages(), [`|cff00c8ffQuick WoW Talents|r: ${UPDATE_REQUIRED_MESSAGE}`]);
  });
}

test('/qwt always answers on an unsupported patch while automatic checks report once', async () => {
  const harness = await createAddonHarness({ clientInterface: 120200 });
  const message = `|cff00c8ffQuick WoW Talents|r: ${UPDATE_REQUIRED_MESSAGE}`;

  for (const event of ['PLAYER_ENTERING_WORLD', 'ZONE_CHANGED_NEW_AREA']) {
    harness.fire(event);
    harness.runTimers();
  }
  assert.deepEqual(harness.messages(), [message]);

  harness.slash();
  harness.slash();
  assert.deepEqual(harness.messages(), [message, message, message]);
  assert.equal(harness.boolean('TEST.mainFrame == nil'), true);

  harness.fire('ZONE_CHANGED_NEW_AREA');
  harness.runTimers();
  assert.equal(harness.messages().length, 3);
});

test('actual Lua copy flow clears a recommendation if data becomes incompatible', async () => {
  const harness = await createAddonHarness();
  harness.slash();
  assert.equal(harness.string('TEST.importBox:GetText()'), TEST_IMPORT_STRING);

  harness.updateData({ schemaVersion: 2 });
  harness.clickCopy();

  assert.equal(harness.string('TEST.importBox:GetText()'), '');
  assert.equal(harness.string('TEST.hint.text'), UPDATE_REQUIRED_MESSAGE);
});

test('schema 3 never falls back to a legacy Mythic+ recommendation', async () => {
  const source = await readAddonLua();
  assert.doesNotMatch(source, /mplusBestOverall/);
});

test('copy fallback remains alongside the primary one-button import flow', async () => {
  const source = await readAddonLua();

  assert.match(source, /selectButton:SetScript\("OnClick", function\(\) SelectImportText\(true\) end\)/);
  assert.match(source, /local function SelectImportText\(closeOnNextCopy\)/);
  assert.match(source, /if closeOnNextCopy then\s+UI\.closeOnNextCopy = true/s);
  const harness = await createAddonHarness();
  harness.slash();
  assert.equal(harness.string('QuickWoWTalentsCopyButton:GetText()'), 'Copy Build');
  assert.equal(harness.string('QuickWoWTalentsImportButton:GetText()'), 'Add & Use Build');
  assert.equal(harness.string('TEST.hint:GetText()'), 'Add and apply this build, replacing any pending talent edits.');
  assert.match(source, /UI\.hint:SetText\("Import string selected — press Ctrl\+C now"\)/);
  assert.match(source, /UI\.hint:SetTextColor\(0\.2, 1, 0\.2\)/);
  assert.match(source, /Shared action bars/);
  assert.match(source, /importBox:SetScript\("OnMouseUp", function\(\) SelectImportText\(true\) end\)/);

  const visibleText = [...source.matchAll(/:SetText\("([^"]*)"\)/g)]
    .map(([, text]) => text)
    .join('\n');
  assert.doesNotMatch(visibleText, /Cmd\+C/);
});

test('copy-close handler supports Ctrl and Mac Command shortcuts on the focused edit box', async () => {
  const source = await readAddonLua();

  assert.match(source, /key == "LCTRL" or key == "RCTRL" or key == "LMETA" or key == "RMETA"/);
  assert.match(source, /importBox:SetScript\("OnKeyDown"/);
  assert.match(source, /importBox:SetScript\("OnKeyUp"/);
  assert.match(source, /UI\.closeOnNextCopy and UI\.copyModifierDown and key == "C"/);
});

test('copy-close defers hiding so native copy can complete and disarms stale state', async () => {
  const source = await readAddonLua();

  assert.match(source, /local function CloseAfterNativeCopy\(\)/);
  assert.match(source, /C_Timer\.After\(0\.1, function\(\)/);
  assert.match(source, /UI\.frame:Hide\(\)/);
  assert.match(source, /DisarmCloseAfterCopy\(\)/);
  assert.match(source, /UI\.copyCloseToken == token/);
});
