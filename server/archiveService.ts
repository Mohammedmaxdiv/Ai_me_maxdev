import path from 'path';
import zlib from 'zlib';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { FileTreeNode, ProjectAnalysis } from '../src/types/index.ts';
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_UNCOMPRESSED_BYTES,
  MAX_COMPRESSION_RATIO,
  MAX_EXTRACTED_TEXT_CHARS,
  analyzeProjectPaths,
  buildFileTree,
  getFileExtension,
  parseTarBuffer,
} from '../src/services/fileParser.ts';
import { guessMimeTypeFromFilename, sanitizeArtifactFilename } from './artifactStore.ts';

export interface ExtractedArchiveEntry {
  path: string;
  isDir: boolean;
  sizeBytes: number;
  buffer?: Buffer;
}

export interface ServerArchiveInspection {
  status: 'parsed' | 'blocked_security' | 'error';
  message?: string;
  tree: FileTreeNode[];
  analysis: ProjectAnalysis;
  extractedText: string;
  entries: ExtractedArchiveEntry[];
}

function isUnsafeArchivePath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return true;
  const parts = normalized.split('/');
  return parts.some((p) => p === '..');
}

function isReadableTextExtension(filePath: string): boolean {
  const ext = getFileExtension(filePath);
  return [
    'txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'xml', 'yaml', 'yml', 'toml', 'ini', 'env',
    'properties', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'kt', 'kts', 'c', 'cpp',
    'h', 'hpp', 'cs', 'go', 'rs', 'php', 'rb', 'swift', 'dart', 'html', 'htm', 'css', 'scss',
    'sql', 'sh', 'bash', 'ps1', 'gradle', 'dockerfile', 'makefile', 'gitignore', 'svg', 'log',
  ].includes(ext);
}

function summarizeEntries(entries: ExtractedArchiveEntry[]): {
  tree: FileTreeNode[];
  analysis: ProjectAnalysis;
  extractedText: string;
} {
  const tree = buildFileTree(
    entries.map((e) => ({ path: e.path, isDir: e.isDir, sizeBytes: e.sizeBytes }))
  );
  const analysis = analyzeProjectPaths(entries.map((e) => ({ path: e.path, isDir: e.isDir })));

  const lines: string[] = [
    `[Archive Summary]`,
    `Files: ${analysis.totalFiles}, Directories: ${analysis.totalDirs}`,
    `Primary Language: ${analysis.primaryLanguage ?? 'Unknown'}`,
    `Languages: ${analysis.detectedLanguages.join(', ') || 'None'}`,
    `Config Files: ${analysis.configFiles.join(', ') || 'None'}`,
    `Entries:`,
    ...entries
      .filter((e) => !e.isDir)
      .slice(0, 120)
      .map((e) => `- ${e.path} (${e.sizeBytes} bytes)`),
  ];

  let addedChars = 0;
  let filesPreviewed = 0;
  for (const item of entries) {
    if (item.isDir || !item.buffer || filesPreviewed >= 25 || addedChars > 120_000) continue;
    const lower = item.path.toLowerCase();
    if (lower.includes('node_modules/') || lower.includes('/.git/') || lower.startsWith('.git/')) {
      continue;
    }
    if (!isReadableTextExtension(lower) || item.buffer.byteLength > 80_000) continue;
    const text = item.buffer.toString('utf8');
    lines.push(`\n--- FILE: ${item.path} ---\n${text}`);
    addedChars += text.length;
    filesPreviewed++;
  }

  return {
    tree,
    analysis,
    extractedText: lines.join('\n').slice(0, MAX_EXTRACTED_TEXT_CHARS),
  };
}

function collectMemFsFiles(
  fsModule: {
    readdir: (p: string) => string[];
    stat: (p: string) => { mode: number; size: number };
    isDir: (mode: number) => boolean;
    readFile: (p: string) => Uint8Array;
  },
  dir: string,
  baseDir: string,
  out: ExtractedArchiveEntry[],
  totals: { bytes: number }
) {
  const items = fsModule.readdir(dir);
  for (const name of items) {
    if (name === '.' || name === '..') continue;
    if (out.length >= MAX_ARCHIVE_ENTRIES) {
      throw new Error(`SECURITY_LIMIT: Archive exceeds ${MAX_ARCHIVE_ENTRIES} entries.`);
    }
    const full = dir === '/' ? `/${name}` : `${dir}/${name}`;
    const rel = path.posix.relative(baseDir, full);
    if (isUnsafeArchivePath(rel)) {
      throw new Error(`SECURITY_TRAVERSAL: Unsafe path detected (${rel}).`);
    }
    const st = fsModule.stat(full);
    if (fsModule.isDir(st.mode)) {
      out.push({ path: rel, isDir: true, sizeBytes: 0 });
      collectMemFsFiles(fsModule, full, baseDir, out, totals);
    } else {
      totals.bytes += st.size;
      if (totals.bytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
        throw new Error('SECURITY_BOMB: Uncompressed size exceeds 80 MB safety limit.');
      }
      const data = fsModule.readFile(full);
      out.push({
        path: rel,
        isDir: false,
        sizeBytes: st.size,
        buffer: Buffer.from(data),
      });
    }
  }
}

export async function inspectArchiveOnServer(
  buffer: Buffer,
  filename: string
): Promise<ServerArchiveInspection> {
  const safeName = sanitizeArtifactFilename(filename, 'archive.bin');
  const ext = getFileExtension(safeName);

  try {
    // 1. ZIP
    if (ext === 'zip' || ext === 'odt' || ext === 'docx' || ext === 'xlsx') {
      const zip = await JSZip.loadAsync(buffer);
      const rawEntries = Object.values(zip.files);
      if (rawEntries.length > MAX_ARCHIVE_ENTRIES) {
        return {
          status: 'blocked_security',
          message: `Archive exceeds max entry limit (${MAX_ARCHIVE_ENTRIES}).`,
          tree: [],
          analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
          extractedText: '',
          entries: [],
        };
      }
      const out: ExtractedArchiveEntry[] = [];
      let totalUncompressed = 0;
      for (const entry of rawEntries) {
        const unsafeName = (entry as unknown as { unsafeOriginalName?: string }).unsafeOriginalName ?? entry.name;
        if (isUnsafeArchivePath(unsafeName)) {
          return {
            status: 'blocked_security',
            message: `Unsafe path traversal detected (${unsafeName}).`,
            tree: [],
            analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
            extractedText: '',
            entries: [],
          };
        }
        if (entry.dir) {
          out.push({ path: entry.name.replace(/\/+$/, ''), isDir: true, sizeBytes: 0 });
          continue;
        }
        const bytes = await entry.async('nodebuffer');
        totalUncompressed += bytes.byteLength;
        if (totalUncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
          return {
            status: 'blocked_security',
            message: 'Archive rejected (Zip Bomb guard): exceeded 80 MB uncompressed limit.',
            tree: [],
            analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
            extractedText: '',
            entries: [],
          };
        }
        out.push({ path: entry.name, isDir: false, sizeBytes: bytes.byteLength, buffer: bytes });
      }
      if (
        buffer.byteLength > 0 &&
        totalUncompressed > 5 * 1024 * 1024 &&
        totalUncompressed / buffer.byteLength > MAX_COMPRESSION_RATIO
      ) {
        return {
          status: 'blocked_security',
          message: 'Archive rejected (Zip Bomb guard): suspicious compression ratio.',
          tree: [],
          analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
          extractedText: '',
          entries: [],
        };
      }
      const summary = summarizeEntries(out);
      return { status: 'parsed', ...summary, entries: out };
    }

    // 2. TAR / GZ / TGZ / BZ2 / TBZ2 / XZ / TXZ handled reliably before fallback to 7z-wasm
    if (ext === 'tar' || ext === 'gz' || ext === 'tgz') {
      let rawBytes: Buffer = buffer;
      if (ext === 'gz' || ext === 'tgz') {
        rawBytes = zlib.gunzipSync(buffer, { maxOutputLength: MAX_ARCHIVE_UNCOMPRESSED_BYTES });
      }
      const isTar =
        ext === 'tar' ||
        ext === 'tgz' ||
        (rawBytes.length >= 265 && rawBytes.subarray(257, 262).toString('utf8') === 'ustar');
      if (!isTar) {
        const singleName = safeName.replace(/\.gz$/i, '') || 'decompressed.txt';
        const out: ExtractedArchiveEntry[] = [
          { path: singleName, isDir: false, sizeBytes: rawBytes.byteLength, buffer: rawBytes },
        ];
        const summary = summarizeEntries(out);
        return { status: 'parsed', ...summary, entries: out };
      }
      const parsed = parseTarBuffer(new Uint8Array(rawBytes));
      const out: ExtractedArchiveEntry[] = parsed.entries.map((e) => ({
        path: e.path,
        isDir: e.isDir,
        sizeBytes: e.sizeBytes,
        buffer: e.contentBytes ? Buffer.from(e.contentBytes) : undefined,
      }));
      const summary = summarizeEntries(out);
      return { status: 'parsed', ...summary, entries: out };
    }

    // 3. RAR via node-unrar-js
    if (ext === 'rar') {
      const { createExtractorFromData } = await import('node-unrar-js');
      const arrayBuf = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      const extractor = await createExtractorFromData({ data: arrayBuf as ArrayBuffer });
      const extracted = extractor.extract();
      const out: ExtractedArchiveEntry[] = [];
      let totalUncompressed = 0;
      for (const file of extracted.files) {
        if (out.length >= MAX_ARCHIVE_ENTRIES) {
          return {
            status: 'blocked_security',
            message: `Archive exceeds max entry limit (${MAX_ARCHIVE_ENTRIES}).`,
            tree: [],
            analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
            extractedText: '',
            entries: [],
          };
        }
        const entryPath = file.fileHeader.name;
        if (isUnsafeArchivePath(entryPath)) {
          return {
            status: 'blocked_security',
            message: `Unsafe path traversal detected (${entryPath}).`,
            tree: [],
            analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
            extractedText: '',
            entries: [],
          };
        }
        if (file.fileHeader.flags.directory) {
          out.push({ path: entryPath.replace(/\/+$/, ''), isDir: true, sizeBytes: 0 });
          continue;
        }
        const fileBuf = file.extraction ? Buffer.from(file.extraction) : Buffer.alloc(0);
        totalUncompressed += fileBuf.byteLength;
        if (totalUncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
          return {
            status: 'blocked_security',
            message: 'Archive rejected: uncompressed RAR data exceeds 80 MB limit.',
            tree: [],
            analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
            extractedText: '',
            entries: [],
          };
        }
        out.push({ path: entryPath, isDir: false, sizeBytes: fileBuf.byteLength, buffer: fileBuf });
      }
      const summary = summarizeEntries(out);
      return { status: 'parsed', ...summary, entries: out };
    }

    // 4. Universal fallback via 7z-wasm (.7z, .bz2, .tbz2, .xz, .txz, .cab, .iso, .deb, .arj, .lzh, etc.)
    const { default: SevenZip } = await import('7z-wasm');
    const sz = await SevenZip({ print: () => {}, printErr: () => {} });
    const virtualName = `/input_${safeName}`;
    sz.FS.writeFile(virtualName, buffer);
    sz.FS.mkdir('/out');
    sz.callMain(['x', '-y', '-o/out', virtualName]);

    const out: ExtractedArchiveEntry[] = [];
    const totals = { bytes: 0 };
    collectMemFsFiles(sz.FS as unknown as Parameters<typeof collectMemFsFiles>[0], '/out', '/out', out, totals);

    // If extracting .tar.bz2 / .tar.xz yielded a single .tar file (by name or ustar header), unwrap the inner tar transparently!
    if (out.length === 1 && !out[0].isDir && out[0].buffer) {
      const b = out[0].buffer;
      const looksLikeTar =
        out[0].path.toLowerCase().endsWith('.tar') ||
        (b.length >= 265 && b.subarray(257, 262).toString('utf8') === 'ustar');
      if (looksLikeTar) {
        const innerParsed = parseTarBuffer(new Uint8Array(b));
        const innerOut: ExtractedArchiveEntry[] = innerParsed.entries.map((e) => ({
          path: e.path,
          isDir: e.isDir,
          sizeBytes: e.sizeBytes,
          buffer: e.contentBytes ? Buffer.from(e.contentBytes) : undefined,
        }));
        const summary = summarizeEntries(innerOut);
        return { status: 'parsed', ...summary, entries: innerOut };
      }
    }

    const summary = summarizeEntries(out);
    return { status: 'parsed', ...summary, entries: out };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isSecurity = msg.includes('SECURITY_') || msg.includes('maxOutputLength');
    return {
      status: isSecurity ? 'blocked_security' : 'error',
      message: msg,
      tree: [],
      analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
      extractedText: '',
      entries: [],
    };
  }
}

export function buildTarBuffer(entries: { path: string; buffer: Buffer }[]): Buffer {
  const blocks: Buffer[] = [];
  for (const item of entries) {
    const cleanPath = item.path.replace(/^\/+/, '').replace(/\.\./g, '_').slice(0, 99);
    const header = Buffer.alloc(512, 0);
    header.write(cleanPath, 0, Math.min(cleanPath.length, 100), 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(item.buffer.byteLength.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    const mtime = Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0';
    header.write(mtime, 136, 12, 'ascii');
    header.fill(' ', 148, 156);
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    blocks.push(header);
    blocks.push(item.buffer);
    const rem = item.buffer.byteLength % 512;
    if (rem !== 0) {
      blocks.push(Buffer.alloc(512 - rem, 0));
    }
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

function escapeHtmlForPdf(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function createPdfBuffer(text: string, title?: string): Promise<Buffer> {
  const hasNonWinAnsi = /[^\x00-\xff]/.test(text + (title || ''));
  // Try Chromium PDF for crisp Arabic/Unicode rendering if Playwright browser executable exists
  try {
    const { getChromiumBrowserForPdf } = await import('./webBrowserService.ts');
    const browser = await getChromiumBrowserForPdf();
    if (browser) {
      const page = await browser.newPage();
      try {
        const isRtl = /[\u0600-\u06FF]/.test(text + (title || ''));
        const htmlBody = escapeHtmlForPdf(text).replace(/\n/g, '<br/>');
        await page.setContent(
          `<!doctype html><html dir="${isRtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>body{font-family:system-ui,-apple-system,"Segoe UI","Noto Sans Arabic",sans-serif;font-size:13pt;line-height:1.7;color:#0f172a;padding:28px;}h1{font-size:18pt;margin-bottom:14px;border-bottom:1px solid #e2e8f0;padding-bottom:8px;}</style></head><body>${title ? `<h1>${escapeHtmlForPdf(title)}</h1>` : ''}<div>${htmlBody}</div></body></html>`,
          { waitUntil: 'load' }
        );
        const pdfBytes = await page.pdf({
          format: 'A4',
          printBackground: true,
          margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
        });
        return Buffer.from(pdfBytes);
      } finally {
        await page.close();
      }
    }
  } catch {
    // Fallback cleanly to pdf-lib below
  }

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const safeAscii = (s: string) => (hasNonWinAnsi ? s.replace(/[^\x20-\x7E\n\r\t]/g, '?') : s);
  const lines = safeAscii((title ? `${title}\n\n` : '') + text).split(/\r?\n/);

  let page = pdfDoc.addPage([595, 842]);
  let y = 790;
  for (const line of lines) {
    const wrapped = line.match(/.{1,82}/g) || [''];
    for (const chunk of wrapped) {
      if (y < 52) {
        page = pdfDoc.addPage([595, 842]);
        y = 790;
      }
      page.drawText(chunk, { x: 46, y, size: 11, font, color: rgb(0.08, 0.1, 0.14) });
      y -= 17;
    }
  }
  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

async function createDocxBuffer(text: string, title?: string): Promise<Buffer> {
  const isRtl = /[\u0600-\u06FF]/.test(text + (title || ''));
  const paragraphs: Paragraph[] = [];
  if (title) {
    paragraphs.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        bidirectional: isRtl,
        children: [new TextRun({ text: title, bold: true })],
      })
    );
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('# ')) {
      paragraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          bidirectional: isRtl,
          children: [new TextRun({ text: trimmed.slice(2), bold: true })],
        })
      );
    } else if (trimmed.startsWith('## ')) {
      paragraphs.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          bidirectional: isRtl,
          children: [new TextRun({ text: trimmed.slice(3), bold: true })],
        })
      );
    } else {
      paragraphs.push(
        new Paragraph({
          bidirectional: isRtl,
          children: [new TextRun(line)],
        })
      );
    }
  }
  const doc = new Document({
    sections: [{ children: paragraphs }],
  });
  return Packer.toBuffer(doc);
}

function createXlsxBuffer(content: string, sheetName = 'Sheet1'): Buffer {
  const wb = XLSX.utils.book_new();
  let sheet: XLSX.WorkSheet;
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      if (parsed.length > 0 && Array.isArray(parsed[0])) {
        sheet = XLSX.utils.aoa_to_sheet(parsed as unknown[][]);
      } else {
        sheet = XLSX.utils.json_to_sheet(parsed as Record<string, unknown>[]);
      }
    } else {
      sheet = XLSX.utils.json_to_sheet([parsed as Record<string, unknown>]);
    }
  } catch {
    const rows = content
      .split(/\r?\n/)
      .filter((r) => r.trim().length > 0)
      .map((line) => line.split(',').map((cell) => cell.trim()));
    sheet = XLSX.utils.aoa_to_sheet(rows.length > 0 ? rows : [['Content'], [content]]);
  }
  XLSX.utils.book_append_sheet(wb, sheet, sheetName.slice(0, 31) || 'Sheet1');
  const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return Buffer.from(out);
}

export async function createGeneratedFileBuffer(params: {
  filename: string;
  content?: string;
  base64Content?: string;
  format?: string;
  title?: string;
  archiveEntries?: { path: string; content?: string; base64Content?: string }[];
}): Promise<{ filename: string; mimeType: string; buffer: Buffer }> {
  const safeName = sanitizeArtifactFilename(params.filename, 'generated.txt');
  const lowerName = safeName.toLowerCase();
  const detectedExt = lowerName.endsWith('.tar.gz')
    ? 'tar.gz'
    : lowerName.endsWith('.tar.bz2') || lowerName.endsWith('.tbz2')
      ? 'tar.bz2'
      : lowerName.endsWith('.tar.xz') || lowerName.endsWith('.txz')
        ? 'tar.xz'
        : getFileExtension(safeName) || 'txt';
  const ext = (params.format || detectedExt).toLowerCase();

  // Archive formats
  if (
    params.archiveEntries &&
    params.archiveEntries.length > 0 &&
    ['zip', 'tar', 'tgz', 'tar.gz', 'gz', '7z', 'bz2', 'tar.bz2', 'tbz2', 'xz', 'tar.xz', 'txz'].includes(ext)
  ) {
    const resolvedEntries = params.archiveEntries.map((item) => ({
      path: item.path.replace(/^\/+/, '').replace(/\.\./g, '_'),
      buffer: item.base64Content
        ? Buffer.from(item.base64Content, 'base64')
        : Buffer.from(item.content ?? '', 'utf8'),
    }));

    if (ext === 'zip') {
      const zip = new JSZip();
      for (const e of resolvedEntries) {
        zip.file(e.path, e.buffer);
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      return { filename: safeName, mimeType: 'application/zip', buffer };
    }

    if (ext === 'tar') {
      const buffer = buildTarBuffer(resolvedEntries);
      return { filename: safeName, mimeType: 'application/x-tar', buffer };
    }

    if (ext === 'tgz' || ext === 'tar.gz' || ext === 'gz') {
      const payloadBuf =
        ext === 'gz' && resolvedEntries.length === 1 && !lowerName.endsWith('.tar.gz')
          ? resolvedEntries[0].buffer
          : buildTarBuffer(resolvedEntries);
      const buffer = zlib.gzipSync(payloadBuf);
      return { filename: safeName, mimeType: 'application/gzip', buffer };
    }

    if (ext === '7z') {
      const { default: SevenZip } = await import('7z-wasm');
      const sz = await SevenZip({ print: () => {}, printErr: () => {} });
      sz.FS.mkdir('/src');
      const pathsToPack: string[] = [];
      for (const e of resolvedEntries) {
        const parts = e.path.split('/');
        let cur = '/src';
        for (let i = 0; i < parts.length - 1; i++) {
          cur += '/' + parts[i];
          try {
            sz.FS.mkdir(cur);
          } catch {
            // exists
          }
        }
        const full = `/src/${e.path}`;
        sz.FS.writeFile(full, e.buffer);
        pathsToPack.push(e.path);
      }
      sz.FS.chdir('/src');
      const outArchive = '/out.7z';
      sz.callMain(['a', '-y', outArchive, ...pathsToPack]);
      const buffer = Buffer.from(sz.FS.readFile(outArchive));
      return { filename: safeName, mimeType: guessMimeTypeFromFilename(safeName), buffer };
    }

    if (ext === 'bz2' || ext === 'tar.bz2' || ext === 'tbz2' || ext === 'xz' || ext === 'tar.xz' || ext === 'txz') {
      const isBz2 = ext === 'bz2' || ext === 'tar.bz2' || ext === 'tbz2';
      const codecExt = isBz2 ? 'bz2' : 'xz';
      const typeFlag = isBz2 ? '-tbzip2' : '-txz';
      const singleStreamOnly =
        (ext === 'bz2' || ext === 'xz') &&
        resolvedEntries.length === 1 &&
        !lowerName.endsWith('.tar.bz2') &&
        !lowerName.endsWith('.tar.xz');

      const inputPayload = singleStreamOnly
        ? resolvedEntries[0].buffer
        : buildTarBuffer(resolvedEntries);
      const inputFilename = singleStreamOnly
        ? path.posix.basename(resolvedEntries[0].path) || 'file.txt'
        : 'archive.tar';

      const { default: SevenZip } = await import('7z-wasm');
      const sz = await SevenZip({ print: () => {}, printErr: () => {} });
      sz.FS.mkdir('/src');
      sz.FS.writeFile(`/src/${inputFilename}`, inputPayload);
      sz.FS.chdir('/src');
      const outArchive = `/out.${codecExt}`;
      sz.callMain(['a', typeFlag, '-y', outArchive, inputFilename]);
      const buffer = Buffer.from(sz.FS.readFile(outArchive));
      return { filename: safeName, mimeType: guessMimeTypeFromFilename(safeName), buffer };
    }
  }

  if (params.base64Content) {
    const buffer = Buffer.from(params.base64Content, 'base64');
    return { filename: safeName, mimeType: guessMimeTypeFromFilename(safeName), buffer };
  }

  const text = params.content ?? '';
  if (ext === 'pdf') {
    const buffer = await createPdfBuffer(text, params.title);
    return { filename: safeName, mimeType: 'application/pdf', buffer };
  }

  if (ext === 'docx') {
    const buffer = await createDocxBuffer(text, params.title);
    return {
      filename: safeName,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer,
    };
  }

  if (ext === 'xlsx' || ext === 'xls') {
    const buffer = createXlsxBuffer(text, params.title || 'Sheet1');
    return {
      filename: safeName,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    };
  }

  const buffer = Buffer.from(text, 'utf8');
  return { filename: safeName, mimeType: guessMimeTypeFromFilename(safeName), buffer };
}
