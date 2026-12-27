// SPDX-License-Identifier: GPL-3.0-or-later
// Run after npm run build. Uses an isolated Electron profile.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';

const profile = mkdtempSync(path.join(os.tmpdir(), 'inkleaf-jumps-'));
const app = await electron.launch({
  args: ['--no-sandbox', process.cwd(), path.resolve('tests/fixtures/sample.pdf')],
  env: { ...process.env, INKLEAF_USER_DATA: profile },
});
try {
  const win = await app.firstWindow();
  win.setDefaultTimeout(6000);
  win.on('pageerror', console.error);
  const back = win.locator('#jump-back');
  const forward = win.locator('#jump-forward');
  const history = win.locator('[data-menu="jump-history"]');
  const at = n => win.waitForFunction(n => document.querySelector('#page-input')?.value === String(n), n);
  const jump = async n => {
    await win.fill('#page-input', String(n));
    await win.press('#page-input', 'Enter');
    await win.waitForFunction(n => document.querySelector('[data-menu="jump-history"]').textContent === `Page ${n}`, n);
  };
  await at(1);
  const activeTool = () => win.locator('#viewport').getAttribute('data-tool');
  assert.equal(await activeTool(), 'hand');
  await win.keyboard.press('v');
  assert.equal(await activeTool(), 'select');
  await win.click('.rb-tab[data-tab="view"]');
  const smooth = win.getByRole('checkbox', { name: 'Smooth bookmark scrolling' });
  assert.ok(await smooth.isChecked());
  await smooth.uncheck();
  await win.click('.rb-tab[data-tab="home"]');
  await win.click('.rb-tab[data-tab="view"]');
  assert.ok(!await smooth.isChecked());
  assert.ok(await back.isDisabled());
  await win.click('[data-command="next-page"]');
  await at(2);
  assert.ok(await back.isDisabled());
  await win.click('[data-command="prev-page"]');
  await at(1);
  await jump(3);
  await jump(2);
  await history.click();
  assert.deepEqual(await win.locator('.menu-label').allTextContents(), ['Page 1', 'Page 3', 'Page 2']);
  await win.locator('.menu-item').first().click();
  await at(1);
  assert.ok(await back.isDisabled());
  await forward.click();
  await at(3);
  await back.click();
  await at(1);
  const session = await win.context().newCDPSession(win);
  const mouse = async button => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await session.send('Input.dispatchMouseEvent', { type, button, x: 400, y: 400, clickCount: 1 });
    }
  };
  await mouse('forward');
  await at(3);
  await mouse('back');
  await at(1);
  await jump(2);
  assert.ok(await forward.isDisabled());
  // The pager changes before smooth scrolling finishes. Wait for the destination
  // before setting the exact offset that Back should restore.
  await win.waitForFunction(() => window.__inkleaf.viewer.readingPlace() === 1);
  await win.evaluate(() => {
    const { viewer, getDoc } = window.__inkleaf;
    viewer.scrollToPage(getDoc().pages[1].id, false, 0.3);
  });
  await win.waitForFunction(() => Math.abs(window.__inkleaf.viewer.readingPlace() - 1.3) < 0.01);
  await win.click('.thumb:nth-child(1) .thumb-frame');
  await win.waitForFunction(() => window.__inkleaf.viewer.readingPlace() === 0);
  await back.click();
  await win.waitForFunction(() => Math.abs(window.__inkleaf.viewer.readingPlace() - 1.3) < 0.01);
  await win.evaluate(async file => window.__inkleaf.openFile(await window.inkleaf.openPath(file)), path.resolve('tests/fixtures/table.pdf'));
  await at(1);
  assert.equal(await activeTool(), 'hand');
  assert.ok(await back.isDisabled() && await forward.isDisabled());
  await win.keyboard.press('v');
  assert.equal(await activeTool(), 'select');
  await win.locator('#tabs .tab-name', { hasText: 'sample' }).click();
  await at(2);
  assert.equal(await activeTool(), 'hand');
  assert.ok(await forward.isEnabled());
  console.log('PASS: default Pan, Select shortcut, checkbox, page turns, jump list, arrows, mouse navigation, branching, offsets and tab isolation');
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
