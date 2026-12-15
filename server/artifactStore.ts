import crypto from 'crypto';
import path from 'path';
import type { GeneratedArtifact } from '../src/types/index.ts';

export interface StoredServerArtifact extends GeneratedArtifact {
  buffer: Buffer;
}

const MAX_ARTIFACT_BYTES = 50 * 1024 * 1024; // 50 MB per artifact
const MAX_TOTAL_STORE_BYTES = 180 * 1024 * 1024; // 180 MB cap in memory
const ARTIFACT_TTL_MS = 60 * 60 * 1000; // 60 minutes

const artifactMap = new Map<string, StoredServerArtifact>();
let totalBytes = 0;

export function sanitizeArtifactFilename(rawName: string, fallback = 'file.bin'): string {
  const base = path.posix.basename(rawName.replace(/\\/g, '/').trim() || fallback);
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 180);
  return cleaned || fallback;
}

export function guessMimeTypeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'application/gzip';
  if (lower.endsWith('.tar.bz2') || lower.endsWith('.tbz2') || lower.endsWith('.bz2')) return 'application/x-bzip2';
  if (lower.endsWith('.tar.xz') || lower.endsWith('.txz') || lower.endsWith('.xz')) return 'application/x-xz';
  const ext = lower.split('.').pop() || '';
  const map: Record<string, string> = {
    txt: 'text/plain; charset=utf-8',
    md: 'text/markdown; charset=utf-8',
    json: 'application/json; charset=utf-8',
    csv: 'text/csv; charset=utf-8',
    tsv: 'text/tab-separated-values; charset=utf-8',
    html: 'text/html; charset=utf-8',
    htm: 'text/html; charset=utf-8',
    xml: 'application/xml; charset=utf-8',
    svg: 'image/svg+xml',
    css: 'text/css; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    ts: 'text/typescript; charset=utf-8',
    py: 'text/x-python; charset=utf-8',
    yaml: 'application/yaml; charset=utf-8',
    yml: 'application/yaml; charset=utf-8',
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    zip: 'application/zip',
    tar: 'application/x-tar',
    gz: 'application/gzip',
    '7z': 'application/x-7z-compressed',
    rar: 'application/vnd.rar',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
  };
  return map[ext] || 'application/octet-stream';
}

export function pruneExpiredArtifacts() {
  const now = Date.now();
  for (const [id, item] of artifactMap.entries()) {
    if (now - item.createdAt > ARTIFACT_TTL_MS) {
      totalBytes -= item.buffer.byteLength;
      artifactMap.delete(id);
    }
  }
  while (totalBytes > MAX_TOTAL_STORE_BYTES && artifactMap.size > 0) {
    const oldestKey = artifactMap.keys().next().value;
    if (!oldestKey) break;
    const removed = artifactMap.get(oldestKey);
    if (removed) totalBytes -= removed.buffer.byteLength;
    artifactMap.delete(oldestKey);
  }
}

export function storeServerArtifact(params: {
  name: string;
  buffer: Buffer;
  mimeType?: string;
  format?: string;
  source: GeneratedArtifact['source'];
  sourceUrl?: string;
}): StoredServerArtifact {
  pruneExpiredArtifacts();

  if (params.buffer.byteLength > MAX_ARTIFACT_BYTES) {
    throw new Error(`Artifact exceeds max allowed size (${Math.round(MAX_ARTIFACT_BYTES / (1024 * 1024))} MB).`);
  }

  const safeName = sanitizeArtifactFilename(params.name);
  const id = crypto.randomUUID();
  const mimeType = params.mimeType || guessMimeTypeFromFilename(safeName);
  const ext = safeName.toLowerCase().endsWith('.tar.gz')
    ? 'tar.gz'
    : safeName.includes('.')
      ? safeName.split('.').pop()?.toLowerCase()
      : undefined;

  const entry: StoredServerArtifact = {
    id,
    name: safeName,
    mimeType,
    sizeBytes: params.buffer.byteLength,
    format: params.format || ext,
    source: params.source,
    sourceUrl: params.sourceUrl,
    downloadUrl: `/api/artifacts/${id}`,
    createdAt: Date.now(),
    buffer: params.buffer,
  };

  artifactMap.set(id, entry);
  totalBytes += params.buffer.byteLength;
  pruneExpiredArtifacts();
  return entry;
}

export function getServerArtifact(id: string): StoredServerArtifact | undefined {
  pruneExpiredArtifacts();
  return artifactMap.get(id);
}
