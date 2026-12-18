interface NativeSafFileResult {
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
}

interface NativeSafPlugin {
  pickFiles(options: { multiple?: boolean }): Promise<{ files: NativeSafFileResult[] }>;
}

interface NativeLlamaSafPlugin {
  pickGgufUri(): Promise<{
    cancelled?: boolean;
    uri?: string;
    name?: string;
    sizeBytes?: number;
  }>;
  readSafFileSlice(options: {
    uri: string;
    offset: number;
    length: number;
  }): Promise<{ base64: string; bytesRead: number }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    AetherSaf?: NativeSafPlugin;
    AetherLlama?: NativeLlamaSafPlugin;
  };
}

function getCapacitor(): CapacitorGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bytes = base64ToUint8Array(base64);
  return new Blob([bytes.buffer as ArrayBuffer], { type: mimeType || 'application/octet-stream' });
}

const SAF_SLICE_MAX_BYTES = 4 * 1024 * 1024; // 4 MB IPC chunk to avoid Binder limit

async function readSafRange(uri: string, start: number, end: number): Promise<ArrayBuffer> {
  const cap = getCapacitor();
  const plugin = cap?.Plugins?.AetherLlama;
  if (!plugin?.readSafFileSlice) {
    throw new Error('Android SAF FileChannel plugin (AetherLlama.readSafFileSlice) is unavailable.');
  }
  const length = Math.max(0, end - start);
  if (length === 0) return new ArrayBuffer(0);

  const out = new Uint8Array(length);
  let cursor = 0;
  while (cursor < length) {
    const chunkLen = Math.min(SAF_SLICE_MAX_BYTES, length - cursor);
    let res: { base64: string; bytesRead: number };
    try {
      res = await plugin.readSafFileSlice({
        uri,
        offset: start + cursor,
        length: chunkLen,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('SAF_PERMISSION_REVOKED') || msg.toLowerCase().includes('permission')) {
        throw new Error('SAF_PERMISSION_REVOKED: انتهت صلاحية الوصول للملف عبر SAF. يرجى إعادة اختيار ملف .gguf من هاتفك.');
      }
      throw new Error(`SAF_READ_FAILED: ${msg}`);
    }
    const decoded = res.base64 ? base64ToUint8Array(res.base64) : new Uint8Array(0);
    if (decoded.byteLength === 0) break;
    const copyLen = Math.min(decoded.byteLength, length - cursor);
    out.set(decoded.subarray(0, copyLen), cursor);
    cursor += copyLen;
    if (decoded.byteLength < chunkLen) break;
  }
  return out.buffer.slice(0, cursor);
}

/**
 * Demand-paged Blob wrapper backed by Android ContentResolver + FileChannel positional reads.
 * Extends Blob so @wllama/wllama checks (instanceof Blob) and File.slice() async reads succeed
 * for multi-GB GGUF files without loading the file into RAM or Base64 memory.
 */
export class SafBackedGgufBlob extends Blob {
  readonly uri: string;
  readonly name: string;
  private readonly _size: number;
  private readonly _startOffset: number;
  private readonly _type: string;

  constructor(
    uri: string,
    name: string,
    totalOrSliceSize: number,
    startOffset: number = 0,
    mimeType: string = 'application/octet-stream'
  ) {
    super([], { type: mimeType });
    this.uri = uri;
    this.name = name;
    this._size = Math.max(0, totalOrSliceSize);
    this._startOffset = Math.max(0, startOffset);
    this._type = mimeType;
  }

  override get size(): number {
    return this._size;
  }

  override get type(): string {
    return this._type;
  }

  override slice(start?: number, end?: number, contentType?: string): Blob {
    const s = start === undefined ? 0 : start < 0 ? Math.max(this._size + start, 0) : Math.min(start, this._size);
    const e = end === undefined ? this._size : end < 0 ? Math.max(this._size + end, 0) : Math.min(end, this._size);
    const span = Math.max(0, e - s);
    return new SafBackedGgufBlob(
      this.uri,
      this.name,
      span,
      this._startOffset + s,
      contentType || this._type
    );
  }

  override async arrayBuffer(): Promise<ArrayBuffer> {
    return readSafRange(this.uri, this._startOffset, this._startOffset + this._size);
  }

  override async bytes(): Promise<Uint8Array<ArrayBuffer>> {
    const buf = await this.arrayBuffer();
    return new Uint8Array(buf);
  }

  override async text(): Promise<string> {
    const buf = await this.arrayBuffer();
    return new TextDecoder().decode(buf);
  }

  override stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
    const uri = this.uri;
    const totalEnd = this._startOffset + this._size;
    let cursor = this._startOffset;
    return new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        if (cursor >= totalEnd) {
          controller.close();
          return;
        }
        const nextEnd = Math.min(totalEnd, cursor + SAF_SLICE_MAX_BYTES);
        const buf = await readSafRange(uri, cursor, nextEnd);
        cursor = nextEnd;
        controller.enqueue(new Uint8Array(buf));
      },
    });
  }
}

export function createSafBackedGgufBlob(uri: string, name: string, sizeBytes: number): SafBackedGgufBlob {
  return new SafBackedGgufBlob(uri, name, sizeBytes);
}

export function isAndroidSafAvailable(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.() && cap.Plugins?.AetherSaf);
}

export function isAndroidNativeGgufSafAvailable(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.() && cap.Plugins?.AetherLlama?.pickGgufUri);
}

export interface PickedGgufResult {
  blobs: Blob[];
  names: string[];
  safUri?: string;
}

/**
 * Picks local GGUF model files cleanly:
 * - On Android APK: uses persistent SAF URI + FileChannel slice reader (handles multi-GB GGUF with zero RAM spike)
 * - On Web / mobile browser: opens picker with NO restrictive MIME filter so .gguf is always selectable
 */
export async function pickGgufFilesWithSafOrWeb(): Promise<PickedGgufResult> {
  if (typeof window === 'undefined') return { blobs: [], names: [] };
  const cap = getCapacitor();

  if (cap?.isNativePlatform?.() && cap.Plugins?.AetherLlama?.pickGgufUri) {
    const res = await cap.Plugins.AetherLlama.pickGgufUri();
    if (res.cancelled || !res.uri) {
      return { blobs: [], names: [] };
    }
    const fileName = res.name || 'local-model.gguf';
    const sizeBytes = Number(res.sizeBytes || 0);
    if (sizeBytes <= 0) {
      throw new Error(
        `لم يتمكن نظام الملفات في الهاتف من قراءة حجم (${fileName}). جرّب نقله إلى مجلد Downloads ثم إعادة اختياره.`
      );
    }
    const safBlob = new SafBackedGgufBlob(res.uri, fileName, sizeBytes);
    return {
      blobs: [safBlob],
      names: [fileName],
      safUri: res.uri,
    };
  }

  return new Promise<PickedGgufResult>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    // Deliberately omit `accept` so Android browsers/WebViews never grey out .gguf files
    input.className = 'sr-only';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '0';
    input.style.width = '1px';
    input.style.height = '1px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    let settled = false;
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };

    input.onchange = () => {
      if (settled) return;
      settled = true;
      const files = input.files ? Array.from(input.files) : [];
      cleanup();
      resolve({
        blobs: files,
        names: files.map((f) => f.name),
      });
    };
    input.oncancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ blobs: [], names: [] });
    };
    input.click();
  });
}

/**
 * Picks general document/code/archive files via Android SAF or clean browser file picker.
 */
export async function pickFilesWithSafOrWeb(multiple = true): Promise<File[]> {
  if (typeof window === 'undefined') return [];
  const cap = getCapacitor();
  if (cap?.isNativePlatform?.() && cap.Plugins?.AetherSaf) {
    const result = await cap.Plugins.AetherSaf.pickFiles({ multiple });
    return (result.files ?? []).map((item) => {
      const blob = base64ToBlob(item.base64Data, item.mimeType);
      return new File([blob], item.name, { type: item.mimeType || 'application/octet-stream' });
    });
  }

  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);
    const cleanup = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.onchange = () => {
      const files = input.files ? Array.from(input.files) : [];
      cleanup();
      resolve(files);
    };
    input.oncancel = () => {
      cleanup();
      resolve([]);
    };
    input.click();
  });
}
