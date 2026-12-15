import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type {
  FileCategory,
  FileParseStatus,
  FileTreeNode,
  ProjectAnalysis,
  StoredFile,
} from '@/src/types';

// Security & memory protection limits
export const MAX_SINGLE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 80 * 1024 * 1024; // 80 MB
export const MAX_ARCHIVE_ENTRIES = 1500;
export const MAX_COMPRESSION_RATIO = 100;
export const MAX_EXTRACTED_TEXT_CHARS = 220_000;

const TEXT_AND_CODE_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'rtf',
  'json', 'xml', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'ini', 'env', 'properties',
  'js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx',
  'py', 'pyw', 'java', 'kt', 'kts', 'kotlin',
  'c', 'cpp', 'cc', 'cxx', 'h', 'hpp', 'hh',
  'cs', 'go', 'rs', 'rust', 'php', 'rb', 'ruby',
  'swift', 'dart', 'html', 'htm', 'css', 'scss', 'sass', 'less',
  'sql', 'sh', 'bash', 'zsh', 'bat', 'cmd', 'ps1', 'psm1',
  'gradle', 'dockerfile', 'makefile', 'gitignore', 'svg',
]);

const CODE_EXTENSIONS = new Set([
  'js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx',
  'py', 'pyw', 'java', 'kt', 'kts', 'kotlin',
  'c', 'cpp', 'cc', 'cxx', 'h', 'hpp', 'hh',
  'cs', 'go', 'rs', 'rust', 'php', 'rb', 'ruby',
  'swift', 'dart', 'html', 'htm', 'css', 'scss', 'sass', 'less',
  'sql', 'sh', 'bash', 'zsh', 'bat', 'ps1', 'psm1', 'gradle',
]);

const DATA_EXTENSIONS = new Set(['json', 'xml', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'xls', 'xlsx']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg']);
const ARCHIVE_EXTENSIONS = new Set([
  'zip', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', '7z', 'rar', 'cab', 'iso', 'deb', 'arj', 'lzh',
]);
const DOCUMENT_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'odt']);

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript (React)',
  js: 'JavaScript',
  jsx: 'JavaScript (React)',
  py: 'Python',
  java: 'Java',
  kt: 'Kotlin',
  kts: 'Kotlin Script',
  c: 'C',
  h: 'C/C++ Header',
  cpp: 'C++',
  hpp: 'C++ Header',
  cs: 'C#',
  go: 'Go',
  rs: 'Rust',
  php: 'PHP',
  rb: 'Ruby',
  swift: 'Swift',
  dart: 'Dart',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  sql: 'SQL',
  sh: 'Shell',
  ps1: 'PowerShell',
  bat: 'Batch',
  json: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  xml: 'XML',
  md: 'Markdown',
};

const CONFIG_AND_DEPENDENCY_FILENAMES = new Set([
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'vite.config.js',
  'capacitor.config.ts',
  'capacitor.config.json',
  'build.gradle',
  'build.gradle.kts',
  'settings.gradle',
  'settings.gradle.kts',
  'pom.xml',
  'cargo.toml',
  'requirements.txt',
  'pyproject.toml',
  'setup.py',
  'go.mod',
  'gemfile',
  'composer.json',
  'pubspec.yaml',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  '.env.example',
  'androidmanifest.xml',
]);

export function getFileExtension(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tar.gz')) return 'tgz';
  if (lower.endsWith('.tar.bz2')) return 'tbz2';
  if (lower.endsWith('.tar.xz')) return 'txz';
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1 || dotIdx === lower.length - 1) {
    const base = lower.split('/').pop() ?? lower;
    if (base === 'dockerfile' || base === 'makefile') return base;
    return '';
  }
  return lower.slice(dotIdx + 1);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function classifyFile(extension: string, mimeType = ''): FileCategory {
  if (IMAGE_EXTENSIONS.has(extension) || mimeType.startsWith('image/')) return 'image';
  if (ARCHIVE_EXTENSIONS.has(extension)) return 'archive';
  if (CODE_EXTENSIONS.has(extension)) return 'code';
  if (DATA_EXTENSIONS.has(extension)) return 'data';
  if (DOCUMENT_EXTENSIONS.has(extension)) return 'document';
  if (mimeType.startsWith('text/')) return 'document';
  return 'unknown';
}

export function parseRtfText(rtf: string): string {
  // Remove non-text metadata groups first (replace with space so preceding control words don't merge with text)
  let cleaned = rtf.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, ' ');
  // Convert paragraph & line commands
  cleaned = cleaned.replace(/\\(?:par|line)\b\s?/g, '\n');
  cleaned = cleaned.replace(/\\tab\b\s?/g, '\t');
  // Decode Unicode \uN?
  cleaned = cleaned.replace(/\\u(-?\d+)\??/g, (_, num) => {
    const code = Number(num);
    return String.fromCharCode(code < 0 ? code + 65536 : code);
  });
  // Decode hex \'hh
  cleaned = cleaned.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16))
  );
  // Strip remaining RTF control words and braces
  cleaned = cleaned.replace(/\\[a-zA-Z]+-?\d*\s?/g, '');
  cleaned = cleaned.replace(/[{}]/g, '');
  return cleaned.replace(/\n{3,}/g, '\n\n').trim();
}

export function extractXmlText(xml: string): string {
  return xml
    .replace(/<\/(?:text:p|text:h|p|div|row|tr|li)>/gi, '\n')
    .replace(/<text:tab\s*\/>/gi, '\t')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function analyzeProjectPaths(entries: { path: string; isDir: boolean }[]): ProjectAnalysis {
  const langCounts = new Map<string, number>();
  const configFiles: string[] = [];
  const dependencyFiles: string[] = [];
  let totalFiles = 0;
  let totalDirs = 0;

  for (const entry of entries) {
    if (entry.isDir) {
      totalDirs++;
      continue;
    }
    totalFiles++;
    const cleanPath = entry.path.replace(/^\/+/, '');
    const fileName = (cleanPath.split('/').pop() ?? '').toLowerCase();
    const ext = getFileExtension(fileName);

    const lang = EXTENSION_TO_LANGUAGE[ext];
    if (lang && !['JSON', 'Markdown', 'XML', 'YAML', 'TOML'].includes(lang)) {
      langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1);
    }

    if (CONFIG_AND_DEPENDENCY_FILENAMES.has(fileName) || cleanPath.includes('.github/workflows/')) {
      configFiles.push(cleanPath);
      if (
        ['package.json', 'requirements.txt', 'pyproject.toml', 'cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'pubspec.yaml', 'composer.json', 'gemfile'].includes(
          fileName
        )
      ) {
        dependencyFiles.push(cleanPath);
      }
    }
  }

  const detectedLanguages = Array.from(langCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([lang]) => lang);

  return {
    detectedLanguages,
    primaryLanguage: detectedLanguages[0],
    configFiles: configFiles.slice(0, 40),
    dependencyFiles: dependencyFiles.slice(0, 20),
    totalFiles,
    totalDirs,
  };
}

export function buildFileTree(
  items: { path: string; isDir: boolean; sizeBytes?: number; compressedSizeBytes?: number }[]
): FileTreeNode[] {
  const root: FileTreeNode[] = [];

  for (const item of items) {
    const clean = item.path.replace(/^\/+|\/+$/g, '');
    if (!clean) continue;
    const parts = clean.split('/').filter((p) => p && p !== '.' && p !== '..');
    if (parts.length === 0) continue;

    let currentLevel = root;
    let runningPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      runningPath = runningPath ? `${runningPath}/${part}` : part;
      const isLast = i === parts.length - 1;
      const nodeType: 'file' | 'directory' = isLast && !item.isDir ? 'file' : 'directory';

      let existing = currentLevel.find((n) => n.name === part && n.type === nodeType);
      if (!existing) {
        existing = {
          name: part,
          path: runningPath,
          type: nodeType,
          ...(nodeType === 'directory'
            ? { children: [] }
            : {
                sizeBytes: item.sizeBytes,
                compressedSizeBytes: item.compressedSizeBytes,
                extension: getFileExtension(part),
              }),
        };
        currentLevel.push(existing);
      }
      if (existing.type === 'directory') {
        if (!existing.children) existing.children = [];
        currentLevel = existing.children;
      }
    }
  }

  const sortNodes = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.children) sortNodes(node.children);
    }
  };
  sortNodes(root);
  return root;
}

export async function inspectZipBuffer(
  buffer: ArrayBuffer,
  compressedFileSize: number
): Promise<{
  status: FileParseStatus;
  message?: string;
  tree: FileTreeNode[];
  analysis: ProjectAnalysis;
  extractedText: string;
}> {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files);

  if (entries.length > MAX_ARCHIVE_ENTRIES) {
    return {
      status: 'blocked_security',
      message: `Archive rejected: ${entries.length} entries exceed safety limit (${MAX_ARCHIVE_ENTRIES}).`,
      tree: [],
      analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
      extractedText: '',
    };
  }

  const normalizedEntries: {
    path: string;
    isDir: boolean;
    sizeBytes?: number;
    compressedSizeBytes?: number;
    entry: JSZip.JSZipObject;
  }[] = [];

  let totalUncompressed = 0;

  for (const entry of entries) {
    const rawEntryName = (entry as unknown as { unsafeOriginalName?: string }).unsafeOriginalName ?? entry.name;
    if (rawEntryName.includes('..') || rawEntryName.startsWith('/')) {
      return {
        status: 'blocked_security',
        message: `Archive rejected: unsafe path traversal detected (${rawEntryName}).`,
        tree: [],
        analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
        extractedText: '',
      };
    }

    const internalData = (entry as unknown as { _data?: { uncompressedSize?: number; compressedSize?: number } })._data;
    const uncompressedSize = internalData?.uncompressedSize ?? 0;
    const compressedSize = internalData?.compressedSize ?? 0;
    totalUncompressed += uncompressedSize;

    if (totalUncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
      return {
        status: 'blocked_security',
        message: `Archive rejected (Zip Bomb guard): reported uncompressed size exceeds ${Math.round(
          MAX_ARCHIVE_UNCOMPRESSED_BYTES / (1024 * 1024)
        )} MB.`,
        tree: [],
        analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
        extractedText: '',
      };
    }

    normalizedEntries.push({
      path: entry.name,
      isDir: entry.dir,
      sizeBytes: uncompressedSize || undefined,
      compressedSizeBytes: compressedSize || undefined,
      entry,
    });
  }

  const ratio = compressedFileSize > 0 ? totalUncompressed / compressedFileSize : 0;
  if (totalUncompressed > 5 * 1024 * 1024 && ratio > MAX_COMPRESSION_RATIO) {
    return {
      status: 'blocked_security',
      message: `Archive rejected (Zip Bomb guard): suspicious compression ratio (${Math.round(ratio)}:1).`,
      tree: [],
      analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
      extractedText: '',
    };
  }

  const tree = buildFileTree(normalizedEntries);
  const analysis = analyzeProjectPaths(normalizedEntries);

  // Safely extract readable project files (prioritize config/dependency & source files, skip node_modules/dist/.git)
  const candidateFiles = normalizedEntries.filter((e) => {
    if (e.isDir) return false;
    const lower = e.path.toLowerCase();
    if (
      lower.includes('node_modules/') ||
      lower.includes('/.git/') ||
      lower.startsWith('.git/') ||
      lower.includes('/dist/') ||
      lower.includes('/build/')
    ) {
      return false;
    }
    const ext = getFileExtension(lower);
    return TEXT_AND_CODE_EXTENSIONS.has(ext) && ext !== 'svg';
  });

  // Sort config/dependency files first
  candidateFiles.sort((a, b) => {
    const aName = (a.path.split('/').pop() ?? '').toLowerCase();
    const bName = (b.path.split('/').pop() ?? '').toLowerCase();
    const aCfg = CONFIG_AND_DEPENDENCY_FILENAMES.has(aName) ? 0 : 1;
    const bCfg = CONFIG_AND_DEPENDENCY_FILENAMES.has(bName) ? 0 : 1;
    return aCfg - bCfg || a.path.localeCompare(b.path);
  });

  const sections: string[] = [];
  sections.push(
    `[Archive Summary]\nFiles: ${analysis.totalFiles}, Directories: ${analysis.totalDirs}\nPrimary Language: ${
      analysis.primaryLanguage ?? 'Unknown'
    }\nLanguages: ${analysis.detectedLanguages.join(', ') || 'None'}\nConfig/Dependency Files: ${
      analysis.configFiles.join(', ') || 'None'
    }`
  );

  let actualBytesRead = 0;
  let extractedFileCount = 0;
  for (const item of candidateFiles) {
    if (extractedFileCount >= 25 || actualBytesRead > 400_000) break;
    const bytes = await item.entry.async('uint8array');
    actualBytesRead += bytes.byteLength;
    if (actualBytesRead > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
      return {
        status: 'blocked_security',
        message: 'Archive aborted during extraction: uncompressed stream exceeded safety limit.',
        tree,
        analysis,
        extractedText: '',
      };
    }
    if (bytes.byteLength > 60_000) continue; // skip oversized single bundled files
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    sections.push(`\n--- FILE: ${item.path} ---\n${decoded}`);
    extractedFileCount++;
  }

  return {
    status: 'parsed',
    tree,
    analysis,
    extractedText: sections.join('\n').slice(0, MAX_EXTRACTED_TEXT_CHARS),
  };
}

export function parseTarBuffer(bytes: Uint8Array): {
  entries: { path: string; isDir: boolean; sizeBytes: number; contentBytes?: Uint8Array }[];
} {
  const entries: { path: string; isDir: boolean; sizeBytes: number; contentBytes?: Uint8Array }[] = [];
  const decoder = new TextDecoder('utf-8');
  let offset = 0;

  while (offset + 512 <= bytes.length && entries.length < MAX_ARCHIVE_ENTRIES) {
    const header = bytes.subarray(offset, offset + 512);
    // Two consecutive zero blocks mark end of tar
    if (header.every((b) => b === 0)) break;

    const nameRaw = decoder.decode(header.subarray(0, 100)).replace(/\0.*$/, '').trim();
    const prefixRaw = decoder.decode(header.subarray(345, 500)).replace(/\0.*$/, '').trim();
    const fullPath = prefixRaw ? `${prefixRaw}/${nameRaw}` : nameRaw;
    const sizeOctal = decoder.decode(header.subarray(124, 136)).replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOctal || '0', 8) || 0;
    const typeFlag = String.fromCharCode(header[156]);
    const isDir = typeFlag === '5' || fullPath.endsWith('/');

    offset += 512;
    const contentStart = offset;
    const contentEnd = Math.min(bytes.length, contentStart + size);
    const contentBytes = !isDir && size > 0 && size <= 120_000 ? bytes.subarray(contentStart, contentEnd) : undefined;

    if (fullPath && !fullPath.includes('..')) {
      entries.push({ path: fullPath, isDir, sizeBytes: size, contentBytes });
    }

    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;
  }

  return { entries };
}

async function gunzipWithLimit(buffer: ArrayBuffer, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Gzip decompression is not supported in this runtime.');
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('GZIP_BOMB_LIMIT_EXCEEDED');
      }
      chunks.push(value);
    }
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

async function bunzip2Buffer(buffer: ArrayBuffer): Promise<Uint8Array> {
  const seekBzipMod = await import('seek-bzip');
  const bzip = (seekBzipMod.default ?? seekBzipMod) as {
    decode: (input: Uint8Array) => Uint8Array;
  };
  const decoded = bzip.decode(new Uint8Array(buffer));
  if (decoded.byteLength > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
    throw new Error('GZIP_BOMB_LIMIT_EXCEEDED');
  }
  return decoded instanceof Uint8Array ? decoded : new Uint8Array(decoded);
}

async function decompressXzBuffer(buffer: ArrayBuffer, maxBytes: number): Promise<Uint8Array> {
  const xzMod = (await import('xz-decompress')) as unknown as {
    XzReadableStream?: new (input: ReadableStream<Uint8Array>) => ReadableStream<Uint8Array>;
    default?: {
      XzReadableStream?: new (input: ReadableStream<Uint8Array>) => ReadableStream<Uint8Array>;
    };
  };
  const XzStreamCtor = xzMod.XzReadableStream ?? xzMod.default?.XzReadableStream;
  if (!XzStreamCtor) {
    throw new Error('XZ decompressor unavailable.');
  }
  const inputStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(buffer));
      controller.close();
    },
  });
  const reader = new XzStreamCtor(inputStream).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('GZIP_BOMB_LIMIT_EXCEEDED');
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

function summarizeTarLikeBytes(
  tarBytes: Uint8Array,
  extension: string
): {
  tree?: FileTreeNode[];
  analysis?: ProjectAnalysis;
  extractedText: string;
} {
  const isTar =
    extension === 'tar' ||
    extension === 'tgz' ||
    extension === 'tbz2' ||
    extension === 'txz' ||
    (tarBytes.length >= 265 &&
      new TextDecoder().decode(tarBytes.subarray(257, 262)) === 'ustar');

  if (!isTar) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(tarBytes);
    return { extractedText: text.slice(0, MAX_EXTRACTED_TEXT_CHARS) };
  }

  const { entries } = parseTarBuffer(tarBytes);
  const tree = buildFileTree(entries);
  const analysis = analyzeProjectPaths(entries);
  const sections: string[] = [
    `[Archive Summary]\nFiles: ${analysis.totalFiles}, Directories: ${analysis.totalDirs}\nPrimary Language: ${
      analysis.primaryLanguage ?? 'Unknown'
    }`,
  ];
  let extracted = 0;
  for (const entry of entries) {
    if (extracted >= 25 || entry.isDir || !entry.contentBytes) continue;
    const ext = getFileExtension(entry.path);
    if (TEXT_AND_CODE_EXTENSIONS.has(ext)) {
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(entry.contentBytes);
      sections.push(`\n--- FILE: ${entry.path} ---\n${decoded}`);
      extracted++;
    }
  }

  return {
    tree,
    analysis,
    extractedText: sections.join('\n').slice(0, MAX_EXTRACTED_TEXT_CHARS),
  };
}

async function inspectRarBuffer(buffer: ArrayBuffer): Promise<{
  status: FileParseStatus;
  message?: string;
  tree: FileTreeNode[];
  analysis: ProjectAnalysis;
  extractedText: string;
}> {
  const { createExtractorFromData } = await import('node-unrar-js');
  let wasmBinary: ArrayBuffer | undefined;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const wasmMod = (await import('node-unrar-js/esm/js/unrar.wasm?url')) as { default: string };
    const res = await fetch(wasmMod.default);
    wasmBinary = await res.arrayBuffer();
  }
  const extractor = await createExtractorFromData({
    data: buffer,
    ...(wasmBinary ? { wasmBinary } : {}),
  });
  const extracted = extractor.extract();
  const entries: { path: string; isDir: boolean; sizeBytes: number; contentBytes?: Uint8Array }[] = [];
  let totalUncompressed = 0;

  for (const item of extracted.files) {
    if (entries.length >= MAX_ARCHIVE_ENTRIES) {
      return {
        status: 'blocked_security',
        message: `RAR rejected: exceeds ${MAX_ARCHIVE_ENTRIES} entries.`,
        tree: [],
        analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
        extractedText: '',
      };
    }
    const name = item.fileHeader.name;
    if (name.includes('..') || name.startsWith('/')) {
      return {
        status: 'blocked_security',
        message: `RAR rejected: unsafe path traversal detected (${name}).`,
        tree: [],
        analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
        extractedText: '',
      };
    }
    if (item.fileHeader.flags.directory) {
      entries.push({ path: name, isDir: true, sizeBytes: 0 });
      continue;
    }
    const bytes = item.extraction ? new Uint8Array(item.extraction) : new Uint8Array(0);
    totalUncompressed += bytes.byteLength;
    if (totalUncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
      return {
        status: 'blocked_security',
        message: 'RAR rejected: uncompressed size exceeds 80 MB safety limit.',
        tree: [],
        analysis: { detectedLanguages: [], configFiles: [], dependencyFiles: [], totalFiles: 0, totalDirs: 0 },
        extractedText: '',
      };
    }
    entries.push({
      path: name,
      isDir: false,
      sizeBytes: bytes.byteLength,
      contentBytes: bytes,
    });
  }

  const tree = buildFileTree(entries);
  const analysis = analyzeProjectPaths(entries);
  const sections: string[] = [
    `[RAR Archive Summary]\nFiles: ${analysis.totalFiles}, Directories: ${analysis.totalDirs}\nPrimary Language: ${
      analysis.primaryLanguage ?? 'Unknown'
    }`,
  ];
  let extractedCount = 0;
  for (const e of entries) {
    if (extractedCount >= 25 || e.isDir || !e.contentBytes || e.contentBytes.byteLength > 60_000) continue;
    const ext = getFileExtension(e.path);
    if (TEXT_AND_CODE_EXTENSIONS.has(ext) && ext !== 'svg') {
      sections.push(`\n--- FILE: ${e.path} ---\n${new TextDecoder('utf-8', { fatal: false }).decode(e.contentBytes)}`);
      extractedCount++;
    }
  }
  return {
    status: 'parsed',
    tree,
    analysis,
    extractedText: sections.join('\n').slice(0, MAX_EXTRACTED_TEXT_CHARS),
  };
}

async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');
  const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const pageTexts: string[] = [];
  const maxPages = Math.min(pdf.numPages, 150);

  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    pageTexts.push(`[Page ${i}]\n${strings.join(' ')}`);
  }

  return pageTexts.join('\n\n').slice(0, MAX_EXTRACTED_TEXT_CHARS);
}

async function readImageMetadata(file: File): Promise<{ dataUrl: string; width?: number; height?: number }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  if (typeof Image === 'undefined') {
    return { dataUrl };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ dataUrl, width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ dataUrl });
    img.src = dataUrl;
  });
}

export async function parseImportedFile(file: File): Promise<StoredFile> {
  const id = crypto.randomUUID();
  const extension = getFileExtension(file.name);
  const category = classifyFile(extension, file.type);
  const baseRecord: StoredFile = {
    id,
    name: file.name,
    extension,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    category,
    parseStatus: 'unsupported',
    rawBlob: file,
    createdAt: Date.now(),
  };

  if (file.size > MAX_SINGLE_FILE_BYTES) {
    return {
      ...baseRecord,
      parseStatus: 'blocked_security',
      parseMessage: `File exceeds max safe size (${Math.round(MAX_SINGLE_FILE_BYTES / (1024 * 1024))} MB).`,
    };
  }

  try {
    // 1. Images
    if (category === 'image') {
      const { dataUrl, width, height } = await readImageMetadata(file);
      let svgText: string | undefined;
      if (extension === 'svg') {
        svgText = (await file.text()).slice(0, MAX_EXTRACTED_TEXT_CHARS);
      }
      return {
        ...baseRecord,
        parseStatus: 'parsed',
        imageDataUrl: dataUrl,
        imageWidth: width,
        imageHeight: height,
        extractedText: svgText,
      };
    }

    // 2. PDF
    if (extension === 'pdf') {
      const buffer = await file.arrayBuffer();
      const text = await extractPdfText(buffer);
      return {
        ...baseRecord,
        parseStatus: text.trim() ? 'parsed' : 'partial',
        parseMessage: text.trim() ? undefined : 'PDF parsed, no selectable text layer found (possibly scanned image PDF).',
        extractedText: text,
      };
    }

    // 3. DOCX
    if (extension === 'docx') {
      const buffer = await file.arrayBuffer();
      const result = await mammoth.extractRawText({ arrayBuffer: buffer });
      return {
        ...baseRecord,
        parseStatus: 'parsed',
        extractedText: result.value.slice(0, MAX_EXTRACTED_TEXT_CHARS),
      };
    }

    // 4. ODT (OpenDocument Text ZIP)
    if (extension === 'odt') {
      const buffer = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buffer);
      const contentXml = await zip.file('content.xml')?.async('string');
      if (!contentXml) {
        return { ...baseRecord, parseStatus: 'error', parseMessage: 'Missing content.xml in ODT package.' };
      }
      return {
        ...baseRecord,
        parseStatus: 'parsed',
        extractedText: extractXmlText(contentXml).slice(0, MAX_EXTRACTED_TEXT_CHARS),
      };
    }

    // 5. RTF
    if (extension === 'rtf') {
      const raw = await file.text();
      return {
        ...baseRecord,
        parseStatus: 'parsed',
        extractedText: parseRtfText(raw).slice(0, MAX_EXTRACTED_TEXT_CHARS),
      };
    }

    // 6. Spreadsheets (XLS / XLSX)
    if (extension === 'xls' || extension === 'xlsx') {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const parts: string[] = [];
      for (const sheetName of workbook.SheetNames.slice(0, 12)) {
        const sheet = workbook.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet);
        parts.push(`--- Sheet: ${sheetName} ---\n${csv}`);
      }
      return {
        ...baseRecord,
        parseStatus: 'parsed',
        extractedText: parts.join('\n\n').slice(0, MAX_EXTRACTED_TEXT_CHARS),
      };
    }

    // 7. ZIP Archive
    if (extension === 'zip') {
      const buffer = await file.arrayBuffer();
      const zipResult = await inspectZipBuffer(buffer, file.size);
      return {
        ...baseRecord,
        parseStatus: zipResult.status,
        parseMessage: zipResult.message,
        archiveTree: zipResult.tree,
        projectAnalysis: zipResult.analysis,
        extractedText: zipResult.extractedText,
      };
    }

    // 8. TAR / GZ / TGZ / BZ2 / TBZ2 / XZ / TXZ
    if (
      extension === 'tar' ||
      extension === 'gz' ||
      extension === 'tgz' ||
      extension === 'bz2' ||
      extension === 'tbz2' ||
      extension === 'xz' ||
      extension === 'txz'
    ) {
      const buffer = await file.arrayBuffer();
      let rawBytes: Uint8Array;
      if (extension === 'gz' || extension === 'tgz') {
        rawBytes = await gunzipWithLimit(buffer, MAX_ARCHIVE_UNCOMPRESSED_BYTES);
      } else if (extension === 'bz2' || extension === 'tbz2') {
        rawBytes = await bunzip2Buffer(buffer);
      } else if (extension === 'xz' || extension === 'txz') {
        rawBytes = await decompressXzBuffer(buffer, MAX_ARCHIVE_UNCOMPRESSED_BYTES);
      } else {
        rawBytes = new Uint8Array(buffer);
      }

      const summary = summarizeTarLikeBytes(rawBytes, extension);
      return {
        ...baseRecord,
        parseStatus: 'parsed',
        archiveTree: summary.tree,
        projectAnalysis: summary.analysis,
        extractedText: summary.extractedText,
      };
    }

    // 9. RAR Archive (in-browser WASM)
    if (extension === 'rar') {
      const buffer = await file.arrayBuffer();
      const rarResult = await inspectRarBuffer(buffer);
      return {
        ...baseRecord,
        parseStatus: rarResult.status,
        parseMessage: rarResult.message,
        archiveTree: rarResult.tree,
        projectAnalysis: rarResult.analysis,
        extractedText: rarResult.extractedText,
      };
    }

    // 10. 7Z / CAB / ISO / DEB / ARJ / LZH via backend universal 7z-wasm endpoint when in web mode
    if (
      ['7z', 'cab', 'iso', 'deb', 'arj', 'lzh'].includes(extension) &&
      typeof window !== 'undefined' &&
      !('Capacitor' in window && (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.())
    ) {
      const base64 = await blobToBase64(file);
      const res = await fetch('/api/files/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, base64 }),
      });
      if (res.ok) {
        const inspected = (await res.json()) as {
          status: FileParseStatus;
          message?: string;
          tree?: FileTreeNode[];
          analysis?: ProjectAnalysis;
          extractedText?: string;
        };
        return {
          ...baseRecord,
          parseStatus: inspected.status,
          parseMessage: inspected.message,
          archiveTree: inspected.tree,
          projectAnalysis: inspected.analysis,
          extractedText: inspected.extractedText,
        };
      }
    }

    // 11. Plain text & code files
    if (TEXT_AND_CODE_EXTENSIONS.has(extension) || file.type.startsWith('text/')) {
      const text = await file.text();
      const analysis =
        category === 'code' || category === 'data'
          ? analyzeProjectPaths([{ path: file.name, isDir: false }])
          : undefined;
      return {
        ...baseRecord,
        parseStatus: 'parsed',
        projectAnalysis: analysis,
        extractedText: text.slice(0, MAX_EXTRACTED_TEXT_CHARS),
      };
    }

    // 12. Remaining binary formats stored safely in IndexedDB
    return {
      ...baseRecord,
      parseStatus: 'unsupported',
      parseMessage: `Format .${extension || 'binary'} stored safely in IndexedDB.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown parse error';
    const isSecurity = msg.includes('GZIP_BOMB');
    return {
      ...baseRecord,
      parseStatus: isSecurity ? 'blocked_security' : 'error',
      parseMessage: isSecurity
        ? 'Archive rejected (Compression Bomb guard): decompressed stream exceeded safety limit.'
        : msg,
    };
  }
}

export async function extractArchiveEntryAsFile(
  storedFile: StoredFile,
  entryPath: string
): Promise<File | null> {
  if (!storedFile.rawBlob) return null;
  const cleanEntry = entryPath.replace(/^\/+/, '');
  const outName = cleanEntry.split('/').pop() || 'extracted.bin';
  const ext = getFileExtension(storedFile.name);

  if (ext === 'zip' || ext === 'odt' || ext === 'docx' || ext === 'xlsx') {
    const zip = await JSZip.loadAsync(await storedFile.rawBlob.arrayBuffer());
    const entry = zip.file(cleanEntry);
    if (!entry) return null;
    const bytes = await entry.async('uint8array');
    return new File([new Uint8Array(bytes).buffer], outName);
  }

  if (['tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz'].includes(ext)) {
    const buffer = await storedFile.rawBlob.arrayBuffer();
    let rawBytes: Uint8Array;
    if (ext === 'gz' || ext === 'tgz') {
      rawBytes = await gunzipWithLimit(buffer, MAX_ARCHIVE_UNCOMPRESSED_BYTES);
    } else if (ext === 'bz2' || ext === 'tbz2') {
      rawBytes = await bunzip2Buffer(buffer);
    } else if (ext === 'xz' || ext === 'txz') {
      rawBytes = await decompressXzBuffer(buffer, MAX_ARCHIVE_UNCOMPRESSED_BYTES);
    } else {
      rawBytes = new Uint8Array(buffer);
    }
    const { entries } = parseTarBuffer(rawBytes);
    const match =
      entries.find((e) => !e.isDir && e.path === cleanEntry) ||
      entries.find((e) => !e.isDir && e.path.endsWith(cleanEntry));
    if (!match?.contentBytes) return null;
    return new File([new Uint8Array(match.contentBytes).buffer], outName);
  }

  if (ext === 'rar') {
    const { createExtractorFromData } = await import('node-unrar-js');
    let wasmBinary: ArrayBuffer | undefined;
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const wasmMod = (await import('node-unrar-js/esm/js/unrar.wasm?url')) as { default: string };
      wasmBinary = await (await fetch(wasmMod.default)).arrayBuffer();
    }
    const extractor = await createExtractorFromData({
      data: await storedFile.rawBlob.arrayBuffer(),
      ...(wasmBinary ? { wasmBinary } : {}),
    });
    const res = extractor.extract({ files: [cleanEntry] });
    for (const item of res.files) {
      if (!item.fileHeader.flags.directory && item.extraction) {
        return new File([new Uint8Array(item.extraction)], outName);
      }
    }
    return null;
  }

  if (typeof window !== 'undefined') {
    const base64 = await blobToBase64(storedFile.rawBlob);
    const res = await fetch('/api/files/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: storedFile.name, base64, entryPath: cleanEntry }),
    });
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; base64?: string };
      if (data.ok && data.base64) {
        const bin = atob(data.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new File([bytes], outName);
      }
    }
  }

  return null;
}
