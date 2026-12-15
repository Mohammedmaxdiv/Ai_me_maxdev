import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type { Browser, BrowserContext, Download, Page } from 'playwright-core';
import {
  guessMimeTypeFromFilename,
  sanitizeArtifactFilename,
  storeServerArtifact,
  type StoredServerArtifact,
} from './artifactStore.ts';
import { inspectArchiveOnServer } from './archiveService.ts';

export interface BrowserInteractiveElement {
  ref: number;
  tag: string;
  type?: string;
  text: string;
  placeholder?: string;
  href?: string;
  value?: string;
  name?: string;
}

export interface BrowserPageSnapshot {
  sessionId: string;
  url: string;
  title: string;
  textExcerpt: string;
  interactiveElements: BrowserInteractiveElement[];
  downloadedArtifact?: Omit<StoredServerArtifact, 'buffer'>;
  extractedDownloadPreview?: string;
}

interface BrowserSessionRecord {
  id: string;
  context: BrowserContext;
  page: Page;
  lastUsedAt: number;
}

const MAX_BROWSER_SESSIONS = 4;
const SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

let sharedBrowserPromise: Promise<Browser | null> | null = null;
const sessions = new Map<string, BrowserSessionRecord>();

function isPrivateOrBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked URL scheme "${parsed.protocol}". Only http: and https: are allowed.`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Blocked restricted internal host: ${host}`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error(`Blocked non-public IP address: ${host}`);
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error(`DNS resolution returned no addresses for ${host}`);
  }
  for (const record of resolved) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error(`Blocked private/loopback resolved IP for ${host}: ${record.address}`);
    }
  }
  return parsed;
}

function findChromiumExecutable(): string | undefined {
  const candidates = [
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

async function getSharedChromiumBrowser(): Promise<Browser | null> {
  if (!sharedBrowserPromise) {
    sharedBrowserPromise = (async () => {
      try {
        const { chromium } = await import('playwright-core');
        const executablePath = findChromiumExecutable();
        const browser = await chromium.launch({
          ...(executablePath ? { executablePath } : {}),
          headless: true,
          args: ['--no-sandbox', '--disable-dev-shm-usage'],
        });
        browser.on('disconnected', () => {
          sharedBrowserPromise = null;
          sessions.clear();
        });
        return browser;
      } catch {
        sharedBrowserPromise = null;
        return null;
      }
    })();
  }
  return sharedBrowserPromise;
}

export async function getChromiumBrowserForPdf(): Promise<Browser | null> {
  return getSharedChromiumBrowser();
}

export async function closeSharedChromiumBrowser(): Promise<void> {
  if (!sharedBrowserPromise) return;
  const p = sharedBrowserPromise;
  sharedBrowserPromise = null;
  for (const [, sess] of sessions.entries()) {
    await sess.context.close().catch(() => {});
  }
  sessions.clear();
  const browser = await p.catch(() => null);
  if (browser) {
    await browser.close().catch(() => {});
  }
}

async function pruneOldSessions() {
  const now = Date.now();
  for (const [id, sess] of sessions.entries()) {
    if (now - sess.lastUsedAt > SESSION_TTL_MS || sess.page.isClosed()) {
      sessions.delete(id);
      await sess.context.close().catch(() => {});
    }
  }
  while (sessions.size >= MAX_BROWSER_SESSIONS) {
    const oldestId = sessions.keys().next().value;
    if (!oldestId) break;
    const old = sessions.get(oldestId);
    sessions.delete(oldestId);
    await old?.context.close().catch(() => {});
  }
}

async function getOrCreateSession(sessionId?: string): Promise<BrowserSessionRecord> {
  await pruneOldSessions();
  if (sessionId && sessions.has(sessionId)) {
    const existing = sessions.get(sessionId)!;
    if (!existing.page.isClosed()) {
      existing.lastUsedAt = Date.now();
      return existing;
    }
    sessions.delete(sessionId);
  }

  const browser = await getSharedChromiumBrowser();
  if (!browser) {
    throw new Error('Headless Chromium runtime is not available on this host.');
  }

  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    acceptDownloads: true,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });

  // SSRF guard inside Playwright browser context for redirects & sub-requests
  await context.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank') {
      await route.continue();
      return;
    }
    try {
      await assertSafeExternalUrl(reqUrl);
      await route.continue();
    } catch {
      await route.abort('blockedbyclient');
    }
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const id = crypto.randomUUID();
  const record: BrowserSessionRecord = {
    id,
    context,
    page,
    lastUsedAt: Date.now(),
  };
  sessions.set(id, record);
  return record;
}

async function summarizeDownloadedBuffer(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string> {
  const lower = filename.toLowerCase();
  if (
    lower.endsWith('.zip') ||
    lower.endsWith('.rar') ||
    lower.endsWith('.7z') ||
    lower.endsWith('.tar') ||
    lower.endsWith('.gz') ||
    lower.endsWith('.tgz') ||
    lower.endsWith('.bz2') ||
    lower.endsWith('.tbz2') ||
    lower.endsWith('.xz') ||
    lower.endsWith('.txz')
  ) {
    const inspected = await inspectArchiveOnServer(buffer, filename);
    return inspected.extractedText || `Archive ${filename} (${inspected.analysis.totalFiles} files).`;
  }
  if (
    mimeType.startsWith('text/') ||
    mimeType.includes('json') ||
    mimeType.includes('xml') ||
    mimeType.includes('javascript') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.md') ||
    lower.endsWith('.txt')
  ) {
    return buffer.toString('utf8').slice(0, 12_000);
  }
  return `Downloaded binary file "${filename}" (${buffer.byteLength} bytes, ${mimeType}).`;
}

async function capturePlaywrightDownload(
  download: Download
): Promise<{ artifact: Omit<StoredServerArtifact, 'buffer'>; preview: string }> {
  const suggested = sanitizeArtifactFilename(download.suggestedFilename() || 'download.bin');
  const tempPath = await download.path();
  let buffer: Buffer;
  if (tempPath && fs.existsSync(tempPath)) {
    const stat = fs.statSync(tempPath);
    if (stat.size > MAX_DOWNLOAD_BYTES) {
      await download.cancel().catch(() => {});
      throw new Error(`Downloaded file exceeds 50 MB safety limit.`);
    }
    buffer = fs.readFileSync(tempPath);
  } else {
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += b.byteLength;
      if (total > MAX_DOWNLOAD_BYTES) {
        throw new Error('Downloaded stream exceeds 50 MB safety limit.');
      }
      chunks.push(b);
    }
    buffer = Buffer.concat(chunks);
  }

  const mimeType = guessMimeTypeFromFilename(suggested);
  const stored = storeServerArtifact({
    name: suggested,
    buffer,
    mimeType,
    source: 'web_download',
    sourceUrl: download.url(),
  });
  const preview = await summarizeDownloadedBuffer(buffer, suggested, mimeType);
  const { buffer: _buf, ...publicMeta } = stored;
  return { artifact: publicMeta, preview };
}

async function captureSnapshot(
  session: BrowserSessionRecord,
  extra?: {
    downloadedArtifact?: Omit<StoredServerArtifact, 'buffer'>;
    extractedDownloadPreview?: string;
  }
): Promise<BrowserPageSnapshot> {
  const page = session.page;
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForTimeout(350);

  const raw = (await page.evaluate(`(() => {
    var candidates = Array.from(
      document.querySelectorAll(
        'a[href], button, input, textarea, select, [role="button"], [role="link"], [onclick]'
      )
    ).filter(function (el) {
      var rect = el.getBoundingClientRect();
      var style = window.getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none'
      );
    });

    var interactiveElements = [];
    var idx = 0;
    for (var i = 0; i < candidates.length; i++) {
      if (idx >= 50) break;
      var el = candidates[i];
      el.setAttribute('data-aether-ref', String(idx));
      var labelText = (
        el.innerText ||
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.value ||
        ''
      )
        .replace(/\\s+/g, ' ')
        .trim()
        .slice(0, 120);

      interactiveElements.push({
        ref: idx,
        tag: el.tagName.toLowerCase(),
        type: el.type || undefined,
        text: labelText,
        placeholder: el.placeholder || undefined,
        href: el.getAttribute('href') || undefined,
        value:
          el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
            ? String(el.value || '').slice(0, 80)
            : undefined,
        name: el.name || undefined,
      });
      idx++;
    }

    var bodyText = ((document.body && document.body.innerText) || '')
      .replace(/\\n{3,}/g, '\\n\\n')
      .trim()
      .slice(0, 8500);

    return {
      url: window.location.href,
      title: document.title || window.location.href,
      textExcerpt: bodyText,
      interactiveElements: interactiveElements,
    };
  })()`)) as {
    url: string;
    title: string;
    textExcerpt: string;
    interactiveElements: BrowserInteractiveElement[];
  };

  return {
    sessionId: session.id,
    ...raw,
    ...(extra?.downloadedArtifact ? { downloadedArtifact: extra.downloadedArtifact } : {}),
    ...(extra?.extractedDownloadPreview
      ? { extractedDownloadPreview: extra.extractedDownloadPreview }
      : {}),
  };
}

export async function browserOpen(params: {
  url: string;
  sessionId?: string;
}): Promise<BrowserPageSnapshot> {
  const safeUrl = await assertSafeExternalUrl(params.url);
  const session = await getOrCreateSession(params.sessionId);

  let downloadPromise: Promise<Download> | null = session.page
    .waitForEvent('download', { timeout: 5000 })
    .catch(() => null as unknown as Download);

  try {
    await session.page.goto(safeUrl.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: 20_000,
    });
  } catch (err) {
    const dl = await downloadPromise;
    if (dl) {
      const { artifact, preview } = await capturePlaywrightDownload(dl);
      return {
        sessionId: session.id,
        url: safeUrl.toString(),
        title: artifact.name,
        textExcerpt: preview,
        interactiveElements: [],
        downloadedArtifact: artifact,
        extractedDownloadPreview: preview,
      };
    }
    throw err;
  }

  downloadPromise = null;
  session.lastUsedAt = Date.now();
  return captureSnapshot(session);
}

export async function browserClick(params: {
  sessionId: string;
  elementRef?: number;
  selector?: string;
  text?: string;
}): Promise<BrowserPageSnapshot> {
  const session = await getOrCreateSession(params.sessionId);
  const page = session.page;

  const locator =
    typeof params.elementRef === 'number'
      ? page.locator(`[data-aether-ref="${params.elementRef}"]`).first()
      : params.selector
        ? page.locator(params.selector).first()
        : params.text
          ? page.getByText(params.text, { exact: false }).first()
          : null;

  if (!locator) {
    throw new Error('Provide elementRef, selector, or text to click.');
  }

  const dlWait = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
  const popupWait = session.context.waitForEvent('page', { timeout: 2500 }).catch(() => null);

  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await locator.click({ timeout: 10_000 });

  const [dl, popup] = await Promise.all([dlWait, popupWait]);
  if (popup) {
    await popup.waitForLoadState('domcontentloaded').catch(() => {});
    session.page = popup;
  }
  await session.page.waitForLoadState('domcontentloaded').catch(() => {});
  session.lastUsedAt = Date.now();

  if (dl) {
    const { artifact, preview } = await capturePlaywrightDownload(dl);
    return captureSnapshot(session, {
      downloadedArtifact: artifact,
      extractedDownloadPreview: preview,
    });
  }

  return captureSnapshot(session);
}

export async function browserFill(params: {
  sessionId: string;
  value: string;
  elementRef?: number;
  selector?: string;
  submit?: boolean;
}): Promise<BrowserPageSnapshot> {
  const session = await getOrCreateSession(params.sessionId);
  const page = session.page;

  const locator =
    typeof params.elementRef === 'number'
      ? page.locator(`[data-aether-ref="${params.elementRef}"]`).first()
      : params.selector
        ? page.locator(params.selector).first()
        : page.locator('input, textarea, select').first();

  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const tagName = await locator.evaluate((el) => el.tagName.toLowerCase()).catch(() => 'input');
  if (tagName === 'select') {
    await locator.selectOption(params.value);
  } else {
    await locator.fill(params.value);
  }

  if (params.submit) {
    await locator.press('Enter').catch(() => {});
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page.waitForTimeout(500);
  }

  session.lastUsedAt = Date.now();
  return captureSnapshot(session);
}

export async function browserScroll(params: {
  sessionId: string;
  direction?: 'up' | 'down';
  pixels?: number;
}): Promise<BrowserPageSnapshot> {
  const session = await getOrCreateSession(params.sessionId);
  const delta = (params.direction === 'up' ? -1 : 1) * Math.min(Math.max(params.pixels ?? 650, 100), 3000);
  await session.page.evaluate((dy) => window.scrollBy(0, dy), delta);
  await session.page.waitForTimeout(250);
  session.lastUsedAt = Date.now();
  return captureSnapshot(session);
}

export async function browserDownloadFile(params: {
  url: string;
  filename?: string;
  sessionId?: string;
}): Promise<{
  artifact: Omit<StoredServerArtifact, 'buffer'>;
  extractedPreview: string;
}> {
  let currentUrl = await assertSafeExternalUrl(params.url);

  // Pull cookies if an interactive session exists
  let cookieHeader = '';
  if (params.sessionId && sessions.has(params.sessionId)) {
    const sess = sessions.get(params.sessionId)!;
    const cookies = await sess.context.cookies([currentUrl.toString()]).catch(() => []);
    if (cookies.length > 0) {
      cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    }
  }

  let res: Response | null = null;
  for (let hop = 0; hop < 5; hop++) {
    res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AetherNetAI/1.0)',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      const nextRaw = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeExternalUrl(nextRaw);
      continue;
    }
    break;
  }

  if (!res || !res.ok) {
    throw new Error(`Download failed with HTTP ${res?.status ?? 'network error'}`);
  }

  const contentLengthHeader = Number(res.headers.get('content-length') || '0');
  if (contentLengthHeader > MAX_DOWNLOAD_BYTES) {
    throw new Error('Remote file exceeds 50 MB download limit.');
  }

  const reader = res.body?.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_DOWNLOAD_BYTES) {
          await reader.cancel();
          throw new Error('Remote file stream exceeded 50 MB download limit.');
        }
        chunks.push(Buffer.from(value));
      }
    }
  } else {
    const buf = Buffer.from(await res.arrayBuffer());
    total = buf.byteLength;
    chunks.push(buf);
  }

  const buffer = Buffer.concat(chunks);
  const contentDisp = res.headers.get('content-disposition') || '';
  const dispMatch = /filename\*?=(?:UTF-8''|")?([^";\r\n"]+)/i.exec(contentDisp);
  const rawName =
    params.filename ||
    (dispMatch?.[1] ? decodeURIComponent(dispMatch[1]) : '') ||
    path.posix.basename(currentUrl.pathname) ||
    'downloaded_file.bin';

  const safeName = sanitizeArtifactFilename(rawName, 'downloaded_file.bin');
  const mimeType =
    res.headers.get('content-type')?.split(';')[0].trim() || guessMimeTypeFromFilename(safeName);

  const stored = storeServerArtifact({
    name: safeName,
    buffer,
    mimeType,
    source: 'web_download',
    sourceUrl: currentUrl.toString(),
  });
  const extractedPreview = await summarizeDownloadedBuffer(buffer, safeName, mimeType);
  const { buffer: _buf, ...publicMeta } = stored;
  return { artifact: publicMeta, extractedPreview };
}
