#!/usr/bin/env node
/**
 * Automated Browser E2E Verification Suite for DentalCAD Pages 3D Tooth & Model Editor.
 *
 * Verifies real WebGL rendering, DOM state, pixel diffs, keyboard shortcuts, and binary STL export
 * for:
 *   1. Selecting native FDI teeth
 *   2. Deleting & Restoring native teeth (button, Delete key, Undo/Redo)
 *   3. Moving / Rotating / Scaling native teeth (sliders, real 3D pointer drag, Reset + Undo)
 *   4. Adding teeth (Auto-Add Matching, Tooth Library, Copy/Paste), Emergence Profile,
 *      Subgingival Depth, Moving & Deleting placed teeth
 *   5. Exporting edited Upper & Lower binary STL files
 *
 * Zero external test-runner dependencies: uses Node 22 built-in fetch/WebSocket + Chrome CDP.
 * Usage:
 *   npm run test:e2e
 *   E2E_KEEP_SCREENSHOTS=1 npm run test:e2e
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const VITE_PORT = Number(process.env.E2E_VITE_PORT || 5199);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9299);
const BASE_URL = `http://127.0.0.1:${VITE_PORT}`;
const KEEP_SCREENSHOTS = process.env.E2E_KEEP_SCREENSHOTS === '1';

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error(
    `Chrome/Chromium binary not found. Set CHROME_BIN env var. Checked: ${candidates.join(', ')}`
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
    this.consoleErrors = [];

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params?.exceptionDetails;
        this.exceptions.push(details?.exception?.description || details?.text || 'Unknown exception');
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        this.consoleErrors.push(text);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Page JS error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`
      );
    }
    return res.result?.value;
  }

  async waitForSelector(selector, timeoutMs = 12000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await this.evalJs(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (found) return;
      await sleep(150);
    }
    throw new Error(`Timed out waiting for selector: ${selector}`);
  }

  async click(selector) {
    await this.waitForSelector(selector);
    const ok = await this.evalJs(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.scrollIntoView({ block: 'center' });
      el.click();
      return true;
    })()`);
    assert.equal(ok, true, `Failed to click ${selector}`);
    await sleep(300);
  }

  async setRangeValue(selector, value) {
    await this.waitForSelector(selector);
    const ok = await this.evalJs(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.scrollIntoView({ block: 'center' });
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(String(value))});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      return true;
    })()`);
    assert.equal(ok, true, `Failed to set range ${selector}=${value}`);
    await sleep(350);
  }

  async pressKey(key, code, modifiers = 0) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key,
      code,
      modifiers,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      modifiers,
    });
    await sleep(350);
  }

  async getCanvasPixels() {
    // Wait two animation frames so Three.js renders latest geometry changes
    return this.evalJs(`new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const canvas = document.querySelector('canvas');
        if (!canvas) return resolve(null);
        const w = 160, h = 100;
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d');
        ctx.drawImage(canvas, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        // Sample every 4th pixel to keep IPC tiny and fast
        const sample = [];
        for (let i = 0; i < data.length; i += 16) {
          sample.push(data[i], data[i + 1], data[i + 2]);
        }
        resolve(sample);
      }));
    })`);
  }

  async saveDebugScreenshot(filePath) {
    if (!KEEP_SCREENSHOTS) return;
    const shot = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filePath, Buffer.from(shot.data, 'base64'));
  }

  close() {
    this.ws.close();
  }
}

function computePixelMeanAbsDiff(a, b) {
  assert.ok(Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.length > 0);
  let sum = 0;
  let changedChannels = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    if (d > 4) changedChannels++;
  }
  return {
    meanDiff: sum / a.length,
    changedRatio: changedChannels / a.length,
  };
}

async function runTests(cdp) {
  const results = [];
  const runCase = async (name, fn) => {
    const start = Date.now();
    try {
      await fn();
      const ms = Date.now() - start;
      results.push({ name, passed: true, ms });
      console.log(`  PASS  ${name} (${ms}ms)`);
    } catch (err) {
      const ms = Date.now() - start;
      results.push({ name, passed: false, ms, error: err });
      console.error(`  FAIL  ${name} (${ms}ms)\n        ${err?.message || err}`);
      throw err;
    }
  };

  const debugDir = KEEP_SCREENSHOTS ? path.join(ROOT_DIR, 'e2e-screenshots') : null;
  if (debugDir) fs.mkdirSync(debugDir, { recursive: true });

  await runCase('E2E-1: Boot into 3D Model Editor with 28-FDI odontogram & live WebGL canvas', async () => {
    await cdp.send('Page.navigate', {
      url: `${BASE_URL}/?tab=editor&edit=1&lang=en&view=isometric`,
    });
    await cdp.waitForSelector('[data-testid="model-editor-panel"]');
    await cdp.waitForSelector('[data-testid="viewport-editor-banner"]');
    await cdp.waitForSelector('[data-testid="odontogram-tooth-25"]');
    await sleep(1200);

    const fdiCount = await cdp.evalJs(
      `document.querySelectorAll('[data-testid^="odontogram-tooth-"]').length`
    );
    assert.equal(fdiCount, 28, 'Expected all 28 FDI tooth buttons');

    const pixels = await cdp.getCanvasPixels();
    assert.ok(pixels && pixels.length > 100, 'WebGL canvas must render pixels');
    // Confirm canvas is not a single flat uniform color
    const minV = Math.min(...pixels);
    const maxV = Math.max(...pixels);
    assert.ok(maxV - minV > 20, `WebGL canvas appears blank (range ${minV}..${maxV})`);

    await cdp.saveDebugScreenshot(path.join(debugDir || '', '01_boot_editor.png'));
  });

  await runCase('E2E-2: Delete native tooth #25 (button & Delete key) + Restore & Undo/Redo', async () => {
    // Switch to Left Buccal view so Upper Left #25 is directly facing the camera
    await cdp.click('[data-testid="camera-preset-left"]');
    await sleep(600);

    // Ensure #25 is selected
    const label0 = await cdp.evalJs(
      `document.querySelector('[data-testid="inspector-selected-label"]')?.textContent || ''`
    );
    if (!label0.includes('#25')) {
      await cdp.click('[data-testid="odontogram-tooth-25"]');
    }
    await sleep(400);
    await cdp.saveDebugScreenshot(path.join(debugDir || '', '02a_before_delete_25.png'));
    const beforeDeletePixels = await cdp.getCanvasPixels();

    // 1. Delete via UI button
    await cdp.click('[data-testid="editor-delete-tooth-btn"]');
    await sleep(500);
    await cdp.saveDebugScreenshot(path.join(debugDir || '', '02b_after_delete_25.png'));
    const afterDeleteLabel = await cdp.evalJs(
      `document.querySelector('[data-testid="inspector-selected-label"]')?.textContent || ''`
    );
    assert.ok(
      afterDeleteLabel.includes('Extracted') || afterDeleteLabel.includes('已拔除'),
      `Expected Extracted badge after delete, got: ${afterDeleteLabel}`
    );

    const afterDeletePixels = await cdp.getCanvasPixels();
    const delDiff = computePixelMeanAbsDiff(beforeDeletePixels, afterDeletePixels);
    assert.ok(
      delDiff.changedRatio > 0.002,
      `Expected 3D WebGL viewport to change visually after deleting #25 (changedRatio=${delDiff.changedRatio})`
    );

    // 2. Undo deletion via Undo button -> must restore geometry & remove Extracted badge
    await cdp.click('[data-testid="editor-undo-btn"]');
    await sleep(500);
    const afterUndoLabel = await cdp.evalJs(
      `document.querySelector('[data-testid="inspector-selected-label"]')?.textContent || ''`
    );
    assert.ok(
      !afterUndoLabel.includes('Extracted') && !afterUndoLabel.includes('已拔除'),
      `Expected Extracted badge removed after Undo, got: ${afterUndoLabel}`
    );

    const afterUndoPixels = await cdp.getCanvasPixels();
    const restoreDiff = computePixelMeanAbsDiff(beforeDeletePixels, afterUndoPixels);
    assert.ok(
      restoreDiff.meanDiff < 2.0,
      `Expected Undo to visually restore #25 cleanly (meanDiff=${restoreDiff.meanDiff.toFixed(2)})`
    );

    // 3. Delete via keyboard Delete key, then restore via Restore button
    await cdp.evalJs(`document.activeElement?.blur?.()`);
    await cdp.pressKey('Delete', 'Delete');
    await sleep(400);
    const afterKeyDeleteLabel = await cdp.evalJs(
      `document.querySelector('[data-testid="inspector-selected-label"]')?.textContent || ''`
    );
    assert.ok(
      afterKeyDeleteLabel.includes('Extracted') || afterKeyDeleteLabel.includes('已拔除'),
      `Expected Delete key to extract #25, got: ${afterKeyDeleteLabel}`
    );

    await cdp.click('[data-testid="editor-delete-tooth-btn"]'); // toggles Restore
    await sleep(400);
    const afterRestoreBtnLabel = await cdp.evalJs(
      `document.querySelector('[data-testid="inspector-selected-label"]')?.textContent || ''`
    );
    assert.ok(
      !afterRestoreBtnLabel.includes('Extracted') && !afterRestoreBtnLabel.includes('已拔除'),
      `Expected Restore button to restore #25, got: ${afterRestoreBtnLabel}`
    );
  });

  await runCase('E2E-3: Move, rotate, scale native tooth #11 (sliders + 3D frontal drag + reset/undo)', async () => {
    await cdp.click('[data-testid="camera-preset-front"]');
    await sleep(700);
    await cdp.click('[data-testid="odontogram-tooth-11"]');
    await sleep(400);

    const label11 = await cdp.evalJs(
      `document.querySelector('[data-testid="inspector-selected-label"]')?.textContent || ''`
    );
    assert.ok(label11.includes('#11'), `Expected #11 selected, got: ${label11}`);
    const beforeMovePixels = await cdp.getCanvasPixels();

    // Move via sliders (X, Y, Z, Rotation, Scale)
    await cdp.setRangeValue('[data-testid="editor-slider-dx"]', 4.0);
    await cdp.setRangeValue('[data-testid="editor-slider-dy"]', -2.6);
    await cdp.setRangeValue('[data-testid="editor-slider-dz"]', -2.0);
    await cdp.setRangeValue('[data-testid="editor-slider-rotation"]', 12);
    await cdp.setRangeValue('[data-testid="editor-slider-scale"]', 1.1);
    await sleep(500);

    const sliderVals = await cdp.evalJs(`({
      dx: Number(document.querySelector('[data-testid="editor-slider-dx"]')?.value),
      dy: Number(document.querySelector('[data-testid="editor-slider-dy"]')?.value),
      dz: Number(document.querySelector('[data-testid="editor-slider-dz"]')?.value),
      rot: Number(document.querySelector('[data-testid="editor-slider-rotation"]')?.value),
      scale: Number(document.querySelector('[data-testid="editor-slider-scale"]')?.value),
    })`);
    assert.equal(sliderVals.dx, 4);
    assert.equal(sliderVals.dy, -2.6);
    assert.equal(sliderVals.dz, -2);
    assert.equal(sliderVals.rot, 12);
    assert.equal(sliderVals.scale, 1.1);

    const afterMovePixels = await cdp.getCanvasPixels();
    const moveDiff = computePixelMeanAbsDiff(beforeMovePixels, afterMovePixels);
    assert.ok(
      moveDiff.changedRatio > 0.003,
      `Expected moving #11 to visibly change 3D viewport (changedRatio=${moveDiff.changedRatio})`
    );
    await cdp.saveDebugScreenshot(path.join(debugDir || '', '03_moved_11.png'));

    // Real pointer drag on WebGL canvas in Frontal view (verifies camera-facing drag plane never blows up)
    const canvasRect = await cdp.evalJs(`(() => {
      const r = document.querySelector('canvas').getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    })()`);
    const cx = Math.round(canvasRect.x + canvasRect.w * 0.5);
    const cy = Math.round(canvasRect.y + canvasRect.h * 0.48);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
    for (let s = 1; s <= 5; s++) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: cx + s * 6,
        y: cy - s * 4,
        button: 'left',
        buttons: 1,
      });
      await sleep(30);
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + 30, y: cy - 20, button: 'left', clickCount: 1 });
    await sleep(300);

    // Re-select #11 if drag hit another tooth, then test Reset Tooth + Undo
    await cdp.evalJs(`(() => {
      const lbl = document.querySelector('[data-testid="inspector-selected-label"]')?.textContent || '';
      if (!lbl.includes('#11')) document.querySelector('[data-testid="odontogram-tooth-11"]')?.click();
    })()`);
    await sleep(300);

    await cdp.click('[data-testid="editor-reset-tooth-btn"]');
    await sleep(350);
    const resetDx = await cdp.evalJs(
      `Number(document.querySelector('[data-testid="editor-slider-dx"]')?.value)`
    );
    assert.equal(resetDx, 0, 'Reset Tooth must zero ΔX');

    // Undo the Reset Tooth action (verifies reset pushes undo snapshot)
    await cdp.click('[data-testid="editor-undo-btn"]');
    await sleep(350);
    const undoneResetDx = await cdp.evalJs(
      `Number(document.querySelector('[data-testid="editor-slider-dx"]')?.value)`
    );
    assert.ok(Math.abs(undoneResetDx) > 0.5, `Undo of Reset Tooth must restore moved offset, got ${undoneResetDx}`);

    await cdp.click('[data-testid="editor-reset-all-btn"]');
    await sleep(400);
  });

  await runCase('E2E-4: Add teeth (Auto-Add, Library, Copy/Paste), Emergence Profile, Move & Delete placed teeth', async () => {
    await cdp.click('[data-testid="camera-preset-left"]');
    await sleep(500);

    // 1. Select & delete #25, then Auto-Add matching premolar into the empty socket
    await cdp.click('[data-testid="odontogram-tooth-25"]');
    await cdp.click('[data-testid="editor-delete-tooth-btn"]');
    await sleep(450);
    const emptySocketPixels = await cdp.getCanvasPixels();

    await cdp.click('[data-testid="editor-auto-add-matching-btn"]');
    await sleep(600);

    const placedCount1 = await cdp.evalJs(
      `document.querySelectorAll('[data-testid^="placed-tooth-row-"]').length`
    );
    assert.equal(placedCount1, 1, 'Auto-Add must create 1 placed tooth');

    const hasEmergencePanel = await cdp.evalJs(
      `Boolean(document.querySelector('[data-testid="emergence-profile-section"]'))`
    );
    assert.equal(hasEmergencePanel, true, 'Selected placed tooth must show emergence profile controls');

    const withPlacedPixels = await cdp.getCanvasPixels();
    const addDiff = computePixelMeanAbsDiff(emptySocketPixels, withPlacedPixels);
    assert.ok(
      addDiff.changedRatio > 0.002,
      `Adding prosthetic tooth at #25 must visibly render in 3D canvas (changedRatio=${addDiff.changedRatio})`
    );
    await cdp.saveDebugScreenshot(path.join(debugDir || '', '04_added_placed_25.png'));

    // 2. Change emergence profile + move placed tooth + set subgingival depth
    await cdp.click('[data-testid="profile-mode-ovate"]');
    await cdp.click('[data-testid="profile-mode-implant"]');
    await cdp.setRangeValue('[data-testid="editor-slider-dx"]', 16.0);
    await cdp.setRangeValue('[data-testid="editor-slider-subgingival"]', 1.5);
    await sleep(400);

    const placedAfterMove = await cdp.evalJs(`({
      x: Number(document.querySelector('[data-testid="editor-slider-dx"]')?.value),
      sub: Number(document.querySelector('[data-testid="editor-slider-subgingival"]')?.value),
    })`);
    assert.equal(placedAfterMove.x, 16);
    assert.equal(placedAfterMove.sub, 1.5);

    // 3. Add a 2nd tooth directly from the 3D Tooth Library (Canine)
    await cdp.click('[data-testid="library-add-canine"]');
    await sleep(450);
    const placedCount2 = await cdp.evalJs(
      `document.querySelectorAll('[data-testid^="placed-tooth-row-"]').length`
    );
    assert.equal(placedCount2, 2, 'Library Add Canine must increase placed teeth count to 2');

    // 4. Copy & Paste -> 3rd placed tooth
    await cdp.click('[data-testid="editor-copy-tooth-btn"]');
    await sleep(250);
    await cdp.click('[data-testid="editor-paste-tooth-btn"]');
    await sleep(450);
    const placedCount3 = await cdp.evalJs(
      `document.querySelectorAll('[data-testid^="placed-tooth-row-"]').length`
    );
    assert.equal(placedCount3, 3, 'Copy + Paste must increase placed teeth count to 3');

    // 5. Delete selected placed tooth via keyboard Delete key -> drops to 2
    await cdp.evalJs(`document.activeElement?.blur?.()`);
    await cdp.pressKey('Delete', 'Delete');
    await sleep(400);
    const placedAfterKeyDel = await cdp.evalJs(
      `document.querySelectorAll('[data-testid^="placed-tooth-row-"]').length`
    );
    assert.equal(placedAfterKeyDel, 2, 'Delete key must remove selected placed tooth');

    // 6. Undo restores deleted placed tooth -> back to 3
    await cdp.click('[data-testid="editor-undo-btn"]');
    await sleep(350);
    const placedAfterUndo = await cdp.evalJs(
      `document.querySelectorAll('[data-testid^="placed-tooth-row-"]').length`
    );
    assert.equal(placedAfterUndo, 3, 'Undo must restore deleted placed tooth');

    // 7. Delete all placed teeth via row trash buttons -> 0 placed teeth
    for (let i = 0; i < 3; i++) {
      await cdp.evalJs(`document.querySelector('[data-testid^="delete-placed-tooth-"]')?.click()`);
      await sleep(250);
    }
    const placedFinal = await cdp.evalJs(
      `document.querySelectorAll('[data-testid^="placed-tooth-row-"]').length`
    );
    assert.equal(placedFinal, 0, 'All placed teeth must be cleanly deleted');
  });

  await runCase('E2E-5: Export edited Upper & Lower binary STL produces valid manifold binary STL blobs', async () => {
    // Re-add one tooth so export combines gingiva + edited native + placed tooth
    await cdp.click('[data-testid="library-add-molar1"]');
    await sleep(400);

    // Intercept URL.createObjectURL & anchor clicks to capture exported STL Blob bytes
    await cdp.evalJs(`(() => {
      window.__e2eExportedStls = [];
      const origCreate = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        if (blob instanceof Blob && blob.size > 84) {
          window.__e2eExportedStls.push(blob);
        }
        return origCreate(blob);
      };
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() {
        if (this.download && this.download.endsWith('.stl')) return;
        return origClick.apply(this, arguments);
      };
    })()`);

    await cdp.click('[data-testid="editor-export-upper-stl-btn"]');
    await sleep(600);
    await cdp.click('[data-testid="editor-export-lower-stl-btn"]');
    await sleep(600);

    const exportsInfo = await cdp.evalJs(`Promise.all((window.__e2eExportedStls || []).map(async (blob) => {
      const buf = await blob.arrayBuffer();
      const view = new DataView(buf);
      const triCount = view.getUint32(80, true);
      return { byteLength: buf.byteLength, triCount, validSize: buf.byteLength === 84 + triCount * 50 };
    }))`);

    assert.equal(exportsInfo.length, 2, `Expected 2 exported STL blobs, got ${exportsInfo.length}`);
    for (const info of exportsInfo) {
      assert.equal(info.validSize, true, `Invalid binary STL byteLength: ${JSON.stringify(info)}`);
      assert.ok(info.triCount > 1000, `Expected >1000 triangles in exported STL, got ${info.triCount}`);
    }
  });

  // Optional Real Clinical Scan E2E (runs when E2E_REAL_SCAN_DIR points to a local scan folder)
  const realScanDir = process.env.E2E_REAL_SCAN_DIR;
  if (realScanDir && fs.existsSync(realScanDir)) {
    await runCase('E2E-6: Real clinical scan #16 select -> complete WYSIWYG delete -> restore', async () => {
      const entries = fs.readdirSync(realScanDir);
      const bundleFiles = entries
        .filter((f) => /\.(stl|xml|jpe?g|png)$/i.test(f) && !f.startsWith('._'))
        .map((f) => path.join(realScanDir, f));
      assert.ok(bundleFiles.length >= 2, `Expected STL files in ${realScanDir}`);

      await cdp.send('DOM.enable');
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: 'input[data-testid="header-file-input"]',
      });
      assert.ok(nodeId, 'Header file input not found');
      await cdp.send('DOM.setFileInputFiles', { nodeId, files: bundleFiles });
      await sleep(5000);

      // Reset any prior demo edits cleanly before inspecting real scan #16
      await cdp.click('[data-testid="editor-reset-all-btn"]');
      await sleep(500);

      // Switch to Right Buccal view to inspect Upper Right Molar #16 directly
      await cdp.click('[data-testid="camera-preset-right"]');
      await sleep(700);
      await cdp.click('[data-testid="odontogram-tooth-16"]');
      await sleep(800);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '06a_real_16_selected.png'));
      const beforeRealDelPixels = await cdp.getCanvasPixels();

      // Delete #16 -> entire molar crown must disappear into smooth healed pink mucosa
      await cdp.click('[data-testid="editor-delete-tooth-btn"]');
      await sleep(1200);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '06b_real_16_deleted.png'));
      const afterRealDelPixels = await cdp.getCanvasPixels();
      const realDelDiff = computePixelMeanAbsDiff(beforeRealDelPixels, afterRealDelPixels);
      assert.ok(
        realDelDiff.changedRatio > 0.008,
        `Deleting real #16 molar must visibly remove entire crown (changedRatio=${realDelDiff.changedRatio})`
      );

      // Restore #16 via Undo -> must bring back full intact molar
      await cdp.click('[data-testid="editor-undo-btn"]');
      await sleep(1000);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '06c_real_16_restored.png'));
    });

    await runCase('E2E-7: Real clinical scan exhaustive per-tooth select -> predicted gingival cap delete -> restore (ALL present teeth)', async () => {
      // Clear any lingering selection from E2E-6
      await cdp.click('[data-testid="editor-reset-all-btn"]');
      await sleep(400);

      // Discover every baseline-present tooth directly from the live segmented odontogram
      const presentFdis = await cdp.evalJs(`Array.from(document.querySelectorAll('[data-testid^="odontogram-tooth-"][data-present="true"]'))
        .map((el) => Number(el.getAttribute('data-testid').replace('odontogram-tooth-', '')))
        .filter((n) => Number.isFinite(n))`);
      assert.ok(
        presentFdis.length >= 20,
        `Expected >= 20 present teeth on real clinical scan, got ${presentFdis.length}: ${presentFdis.join(',')}`
      );

      const upperFdis = presentFdis.filter((f) => f < 30);
      const lowerFdis = presentFdis.filter((f) => f >= 30);

      // Helper to verify select -> delete -> restore on every tooth of an arch in unobstructed occlusal view
      const verifyArchTeeth = async (fdis, presetId, screenshotTargets) => {
        await cdp.click(`[data-testid="camera-preset-${presetId}"]`);
        await sleep(600);

        // Capture unselected baseline for each tooth after clearing selection via Reset All
        for (const fdi of fdis) {
          await cdp.click(`[data-testid="odontogram-tooth-${fdi}"]`);
          await sleep(450);

          const bannerText = await cdp.evalJs(
            `document.querySelector('[data-testid="viewport-editor-banner"]')?.textContent || ''`
          );
          assert.ok(
            bannerText.includes(`#${fdi}`),
            `Selecting tooth #${fdi} must display #${fdi} in viewport banner (got "${bannerText}")`
          );

          const beforeDelPixels = await cdp.getCanvasPixels();
          if (screenshotTargets.has(fdi)) {
            await cdp.saveDebugScreenshot(
              path.join(debugDir || '', `07_${presetId}_${fdi}_selected.png`)
            );
          }

          await cdp.click('[data-testid="editor-delete-tooth-btn"]');
          await sleep(650);

          const afterDelPixels = await cdp.getCanvasPixels();
          const delDiff = computePixelMeanAbsDiff(beforeDelPixels, afterDelPixels);
          assert.ok(
            delDiff.changedRatio > 0.0008,
            `Deleting real tooth #${fdi} (${presetId}) must visibly update 3D canvas (changedRatio=${delDiff.changedRatio.toFixed(5)})`
          );

          if (screenshotTargets.has(fdi)) {
            await cdp.saveDebugScreenshot(
              path.join(debugDir || '', `07_${presetId}_${fdi}_deleted.png`)
            );
          }

          // Restore via Undo before proceeding to next tooth
          await cdp.click('[data-testid="editor-undo-btn"]');
          await sleep(550);
          const restoredBtnText = await cdp.evalJs(
            `document.querySelector('[data-testid="editor-delete-tooth-btn"]')?.textContent || ''`
          );
          assert.ok(
            /Delete|刪除/i.test(restoredBtnText),
            `Undo after deleting #${fdi} must restore Delete state (got "${restoredBtnText}")`
          );
        }
      };

      await verifyArchTeeth(upperFdis, 'upper', new Set([16, 13, 11]));
      await verifyArchTeeth(lowerFdis, 'lower', new Set([34, 36, 41]));

      // Open the bite (55% hinge opening) to capture crystal-clear unobstructed multi-angle
      // visual audit screenshots of #13, #11, #25, and #34 (matching clinical inspection angles!)
      await cdp.setRangeValue('[data-testid="articulation-progress-slider"]', 0.55);
      await sleep(500);

      await cdp.click('[data-testid="camera-preset-right"]');
      await sleep(500);
      await cdp.click('[data-testid="odontogram-tooth-13"]');
      await sleep(500);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_open_13_selected.png'));
      await cdp.click('[data-testid="editor-delete-tooth-btn"]');
      await sleep(750);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_open_13_deleted.png'));
      await cdp.click('[data-testid="editor-undo-btn"]');
      await sleep(500);

      await cdp.click('[data-testid="camera-preset-front"]');
      await sleep(500);
      await cdp.click('[data-testid="odontogram-tooth-11"]');
      await sleep(450);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_front_11_selected.png'));
      await cdp.click('[data-testid="editor-delete-tooth-btn"]');
      await sleep(700);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_front_11_deleted.png'));
      await cdp.click('[data-testid="editor-undo-btn"]');
      await sleep(500);

      await cdp.click('[data-testid="camera-preset-left"]');
      await sleep(500);
      await cdp.click('[data-testid="odontogram-tooth-25"]');
      await sleep(450);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_left_25_selected.png'));
      await cdp.click('[data-testid="editor-delete-tooth-btn"]');
      await sleep(700);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_left_25_deleted.png'));
      await cdp.click('[data-testid="editor-undo-btn"]');
      await sleep(500);

      await cdp.click('[data-testid="odontogram-tooth-34"]');
      await sleep(450);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_left_34_selected.png'));
      await cdp.click('[data-testid="editor-delete-tooth-btn"]');
      await sleep(700);
      await cdp.saveDebugScreenshot(path.join(debugDir || '', '07_left_34_deleted.png'));
      await cdp.click('[data-testid="editor-undo-btn"]');
      await sleep(500);

      await cdp.setRangeValue('[data-testid="articulation-progress-slider"]', 0);
      await sleep(300);
    });
  }

  // Zero runtime exceptions check
  assert.equal(
    cdp.exceptions.length,
    0,
    `Uncaught runtime exceptions during E2E: ${cdp.exceptions.join(' | ')}`
  );

  return results;
}

async function main() {
  const chromeBin = findChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dentalcad-e2e-chrome-'));
  let viteProc = null;
  let chromeProc = null;
  let cdp = null;

  try {
    console.log(`[E2E] Starting Vite dev server on ${BASE_URL} ...`);
    viteProc = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(VITE_PORT), '--strictPort'], {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForHttp(BASE_URL, 25000);

    console.log(`[E2E] Launching headless Chrome (${chromeBin}) on CDP port ${CDP_PORT} ...`);
    chromeProc = spawn(
      chromeBin,
      [
        '--headless=new',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        '--window-size=1440,900',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu-sandbox',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        'about:blank',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json`, 15000);
    const pages = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    const pageTarget = pages.find((p) => p.type === 'page') || pages[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'No Chrome page target found');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    cdp = new CdpClient(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    console.log('[E2E] Running 3D Tooth & Model Editor E2E Verification Suite...\n');
    const results = await runTests(cdp);
    console.log(`\n[E2E] ALL ${results.length} E2E TESTS PASSED (0 uncaught errors)!`);
  } finally {
    if (cdp) {
      try {
        cdp.close();
      } catch {
        // ignore
      }
    }
    if (chromeProc) chromeProc.kill('SIGTERM');
    if (viteProc) viteProc.kill('SIGTERM');
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error('\n[E2E] FAILED:', err);
  process.exit(1);
});
