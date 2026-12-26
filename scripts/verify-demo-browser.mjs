#!/usr/bin/env node
/**
 * Zero-dependency headless Chrome visual, computed-contrast, responsive-overflow,
 * equal-height grid, and X-Ray inspector verification for StarfallCSS demo & all 10 sub-apps.
 * Uses Node 22 built-in http, child_process, fetch, and WebSocket over Chrome DevTools Protocol.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');

const ROUTES = [
  { name: 'main', urlPath: '/index.html', xraySelector: '#site-xray-toggle' },
  {
    name: 'kissa',
    urlPath: '/apps/kissa/index.html',
    xraySelector: '#kissa-xray-btn',
    equalGrid: '#pairings-grid',
  },
  { name: 'verdant', urlPath: '/apps/verdant/index.html', xraySelector: '#vd-xray-btn' },
  { name: 'monolith', urlPath: '/apps/monolith/index.html', xraySelector: '#mn-xray-btn' },
  {
    name: 'solarium',
    urlPath: '/apps/solarium/index.html',
    xraySelector: '#sol-xray-btn',
    equalGrid: '#sol-rituals-grid',
  },
  { name: 'orbital', urlPath: '/apps/orbital/index.html', xraySelector: '#orb-xray-btn' },
  {
    name: 'chrono',
    urlPath: '/apps/chrono/index.html',
    xraySelector: '#chr-xray-btn',
    equalGrid: '#chr-calibers',
  },
  { name: 'synth', urlPath: '/apps/synth/index.html', xraySelector: '#syn-xray-btn' },
  { name: 'press', urlPath: '/apps/press/index.html', xraySelector: '#pr-xray-btn' },
  { name: 'nocturne', urlPath: '/apps/nocturne/index.html', xraySelector: '#noc-xray-btn' },
  { name: 'glacier', urlPath: '/apps/glacier/index.html', xraySelector: '#gl-xray-btn' },
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(urlObj.pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      const rel = pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(DIST_DIR, rel);

      // Strict containment check prevents any path traversal outside dist/
      if (!fullPath.startsWith(DIST_DIR + path.sep) && fullPath !== DIST_DIR) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      fs.readFile(fullPath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind static server port'));
        return;
      }
      resolve({ server, port: addr.port });
    });
  });
}

function launchHeadlessChrome(chromeBin) {
  return new Promise((resolve, reject) => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-chrome-'));
    const proc = spawn(
      chromeBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--disable-background-networking',
        '--mute-audio',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );

    let stderrBuf = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        proc.kill('SIGKILL');
        reject(new Error(`Timed out waiting for headless Chrome DevTools port.\n${stderrBuf}`));
      }
    }, 20000);

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(stderrBuf);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ proc, cdpPort: Number(m[1]), userDataDir });
      }
    });

    proc.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Chrome exited prematurely (${code}):\n${stderrBuf}`));
      }
    });
  });
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message || 'CDP command failed'));
          else res(msg.result);
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) fn(msg.params);
          }
        }
      });
    });
  }

  on(method, fn) {
    const list = this.listeners.get(method) || [];
    list.push(fn);
    this.listeners.set(method, list);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'Runtime evaluation error');
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore close errors
    }
  }
}

const AUDIT_PAGE_SCRIPT = `(async (routeCfg) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const failures = [];

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 1;
  colorCanvas.height = 1;
  const colorCtx = colorCanvas.getContext('2d', { willReadFrequently: true });

  const parseColor = (str) => {
    if (!str || str === 'transparent' || str === 'none') return { r: 0, g: 0, b: 0, a: 0 };
    const m = /^rgba?\\(\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*,\\s*([\\d.]+)(?:\\s*,\\s*([\\d.]+))?\\s*\\)$/i.exec(str);
    if (m) {
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    }
    if (!colorCtx) return null;
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = 'rgba(0, 0, 0, 0)';
    colorCtx.fillStyle = str;
    colorCtx.fillRect(0, 0, 1, 1);
    const d = colorCtx.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  };

  const composite = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });

  const lum = (c) => {
    const ch = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  };

  const contrast = (a, b) => {
    const l1 = lum(a);
    const l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const toHex = (c) =>
    '#' + [c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  const effectiveBg = (el) => {
    const chain = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      const bgImg = cs.backgroundImage || 'none';
      const bg = parseColor(cs.backgroundColor);
      if (bgImg !== 'none' && (!bg || bg.a < 0.7)) {
        return null; // Non-uniform gradient backdrop cannot be judged by a single flat backgroundColor
      }
      if (bg && bg.a > 0) chain.unshift(bg);
      if (bg && bg.a >= 0.99) break;
      cur = cur.parentElement;
    }
    let acc = { r: 255, g: 255, b: 255, a: 1 };
    for (const layer of chain) acc = composite(layer, acc);
    return acc;
  };

  const isVisible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.2) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  };

  // 1. Check horizontal overflow at current desktop viewport
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    failures.push('Desktop horizontal overflow: scrollWidth=' + document.documentElement.scrollWidth + ' > innerWidth=' + window.innerWidth);
  }

  // 2. Audit steady-state computed contrast on visible buttons/links across BOTH light & dark themes
  // Freeze CSS transitions while flipping theme polarity so we measure final steady-state colors, not mid-fade grays.
  const initialTheme = document.documentElement.getAttribute('data-theme') || 'light';
  const noTransStyle = document.createElement('style');
  noTransStyle.textContent = '*, *::before, *::after { transition: none !important; }';
  document.head.appendChild(noTransStyle);
  for (const mode of ['light', 'dark']) {
    document.documentElement.setAttribute('data-theme', mode);
    void document.documentElement.offsetHeight;
    await sleep(20);

    const controls = Array.from(document.querySelectorAll('button, a[data-sf*="btn"], a[data-sf*="pill"]'));
    for (const el of controls) {
      if (!isVisible(el) || el.closest('#sf-xray-hud') || el.disabled) continue;
      const text = (el.textContent || '').trim();
      if (!text) continue;
      const cs = getComputedStyle(el);
      const fg = parseColor(cs.color);
      const bg = effectiveBg(el);
      if (!fg || fg.a < 0.5 || !bg) continue;
      const effFg = fg.a < 0.99 ? composite(fg, bg) : fg;
      const ratio = contrast(effFg, bg);
      const fontSize = parseFloat(cs.fontSize) || 14;
      const minRatio = fontSize >= 24 ? 3.0 : 4.4;
      if (ratio < minRatio) {
        failures.push('[' + mode + '] Low button contrast (' + ratio.toFixed(2) + ':1 < ' + minRatio + ', ' + toHex(effFg) + ' on ' + toHex(bg) + ') on "' + text.slice(0, 32) + '" (' + (el.getAttribute('data-sf') || '') + ')');
      }
    }
  }
  document.documentElement.setAttribute('data-theme', initialTheme);
  void document.documentElement.offsetHeight;
  noTransStyle.remove();
  await sleep(20);

  // 3. Equal-height multi-row card grid check (where configured)
  if (routeCfg.equalGrid) {
    const grid = document.querySelector(routeCfg.equalGrid);
    if (!grid) {
      failures.push('Missing expected equal-height grid: ' + routeCfg.equalGrid);
    } else {
      const heights = Array.from(grid.children)
        .filter((c) => isVisible(c))
        .map((c) => c.getBoundingClientRect().height);
      if (heights.length >= 2) {
        const spread = Math.max(...heights) - Math.min(...heights);
        if (spread > 2.5) {
          failures.push('Unequal card heights in ' + routeCfg.equalGrid + ': spread=' + spread.toFixed(1) + 'px');
        }
      }
    }
  }

  // 4. Verify X-Ray toggle activates outlines + visible floating @layer inspector HUD
  const xrayBtn = document.querySelector(routeCfg.xraySelector);
  if (!xrayBtn) {
    failures.push('Missing X-Ray button: ' + routeCfg.xraySelector);
  } else {
    xrayBtn.click();
    await sleep(60);
    if (document.documentElement.getAttribute('data-xray') !== 'on') {
      failures.push('Clicking X-Ray did not set html[data-xray="on"]');
    }
    const hud = document.getElementById('sf-xray-hud');
    if (!hud || getComputedStyle(hud).display === 'none' || hud.getBoundingClientRect().width < 120) {
      failures.push('X-Ray floating #sf-xray-hud did not become visible');
    } else {
      const sampleEl = document.querySelector('main [data-sf]');
      if (sampleEl) {
        sampleEl.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        await sleep(30);
        const body = document.getElementById('sf-xray-body');
        if (!body || !body.textContent || !body.textContent.includes('data-sf=')) {
          failures.push('X-Ray HUD did not populate data-sf breakdown on mouseover');
        }
      }
    }
    xrayBtn.click();
    await sleep(40);
    if (document.documentElement.getAttribute('data-xray') !== 'off') {
      failures.push('Second X-Ray click did not restore html[data-xray="off"]');
    }
  }

  return failures;
})`;

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error('dist/ directory not found. Run `npm run build` first.');
    process.exit(1);
  }

  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    console.error(
      'No headless Chrome/Chromium binary found (checked CHROME_PATH and system paths).'
    );
    process.exit(1);
  }

  const { server, port } = await startStaticServer();
  const { proc: chromeProc, cdpPort, userDataDir } = await launchHeadlessChrome(chromeBin);
  let session = null;

  try {
    const targetsRes = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('Could not find Chrome page debugging target');
    }

    session = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await session.connect();
    await session.send('Page.enable');
    await session.send('Runtime.enable');
    await session.send('Network.enable');

    let pageErrors = [];
    let localHttpErrors = [];
    let loadResolver = null;

    session.on('Runtime.exceptionThrown', (params) => {
      const text =
        params?.exceptionDetails?.exception?.description ||
        params?.exceptionDetails?.text ||
        'Uncaught page exception';
      pageErrors.push(text);
    });

    session.on('Network.responseReceived', (params) => {
      const url = params?.response?.url || '';
      const status = params?.response?.status || 0;
      if (url.startsWith(`http://127.0.0.1:${port}/`) && status >= 400) {
        localHttpErrors.push(`${status} ${url}`);
      }
    });

    session.on('Page.loadEventFired', () => {
      if (loadResolver) {
        const r = loadResolver;
        loadResolver = null;
        r();
      }
    });

    const allFailures = [];

    for (const route of ROUTES) {
      pageErrors = [];
      localHttpErrors = [];

      await session.send('Emulation.setDeviceMetricsOverride', {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });

      const loaded = new Promise((resolve) => {
        loadResolver = resolve;
        setTimeout(resolve, 6000);
      });
      await session.send('Page.navigate', { url: `http://127.0.0.1:${port}${route.urlPath}` });
      await loaded;
      await new Promise((r) => setTimeout(r, 250));

      const routeFailures = await session.eval(`(${AUDIT_PAGE_SCRIPT})(${JSON.stringify(route)})`);

      // Mobile 390x844 horizontal overflow check
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
      await new Promise((r) => setTimeout(r, 120));
      const mobileOverflow = await session.eval(
        'document.documentElement.scrollWidth > window.innerWidth + 1 ? (document.documentElement.scrollWidth + " > " + window.innerWidth) : null'
      );
      if (mobileOverflow) {
        routeFailures.push(`Mobile (390px) horizontal overflow: ${mobileOverflow}`);
      }

      for (const err of pageErrors) routeFailures.push(`Uncaught JS exception: ${err}`);
      for (const err of localHttpErrors) routeFailures.push(`Failed local asset: ${err}`);

      if (routeFailures.length > 0) {
        console.error(`FAIL [${route.name}] (${route.urlPath}):`);
        for (const f of routeFailures) console.error(`  - ${f}`);
        allFailures.push(...routeFailures.map((f) => `[${route.name}] ${f}`));
      } else {
        console.log(
          `PASS [${route.name}] (${route.urlPath}) — desktop/mobile overflow, light/dark contrast, X-Ray HUD`
        );
      }
    }

    if (allFailures.length > 0) {
      console.error(`\nBrowser verification failed with ${allFailures.length} issue(s).`);
      process.exitCode = 1;
    } else {
      console.log(`\nAll ${ROUTES.length} routes passed real headless Chrome verification!`);
    }
  } finally {
    session?.close();
    chromeProc.kill('SIGKILL');
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp dir cleanup failure
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
