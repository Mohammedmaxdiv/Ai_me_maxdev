export interface GgufTensorInfo {
  name: string;
  nDims: number;
  dims: number[];
  ggmlType: number;
  relativeOffset: number;
  estimatedBytes: number;
  layerIndex: number | null;
}

export interface GgufParsedHeader {
  validMagic: boolean;
  version: number | null;
  tensorCount: number | null;
  metadataKvCount: number | null;
  architecture: string | null;
  modelName: string | null;
  layerCount: number | null;
  contextLength: number | null;
  embeddingLength: number | null;
  headCount: number | null;
  fileType: number | null;
  quantizationLabel: string | null;
  alignment: number;
  chatTemplate: string | null;
  dataSectionOffset: number | null;
  tensors: GgufTensorInfo[];
}

export interface GgufByteRange {
  label: string;
  startByte: number;
  endByte: number;
  layerIndex: number | null;
}

const GGUF_VALUE_TYPE = {
  UINT8: 0,
  INT8: 1,
  UINT16: 2,
  INT16: 3,
  UINT32: 4,
  INT32: 5,
  FLOAT32: 6,
  BOOL: 7,
  STRING: 8,
  ARRAY: 9,
  UINT64: 10,
  INT64: 11,
  FLOAT64: 12,
} as const;

const GGML_BLOCK_INFO: Record<number, { blockSize: number; typeSize: number; label: string }> = {
  0: { blockSize: 1, typeSize: 4, label: 'F32' },
  1: { blockSize: 1, typeSize: 2, label: 'F16' },
  2: { blockSize: 32, typeSize: 18, label: 'Q4_0' },
  3: { blockSize: 32, typeSize: 20, label: 'Q4_1' },
  6: { blockSize: 32, typeSize: 22, label: 'Q5_0' },
  7: { blockSize: 32, typeSize: 24, label: 'Q5_1' },
  8: { blockSize: 32, typeSize: 34, label: 'Q8_0' },
  10: { blockSize: 256, typeSize: 84, label: 'Q2_K' },
  11: { blockSize: 256, typeSize: 110, label: 'Q3_K' },
  12: { blockSize: 256, typeSize: 144, label: 'Q4_K' },
  13: { blockSize: 256, typeSize: 176, label: 'Q5_K' },
  14: { blockSize: 256, typeSize: 210, label: 'Q6_K' },
  15: { blockSize: 256, typeSize: 292, label: 'Q8_K' },
  16: { blockSize: 256, typeSize: 66, label: 'IQ2_XXS' },
  18: { blockSize: 256, typeSize: 102, label: 'IQ3_XXS' },
  20: { blockSize: 32, typeSize: 18, label: 'IQ4_NL' },
  23: { blockSize: 256, typeSize: 136, label: 'IQ4_XS' },
  30: { blockSize: 1, typeSize: 2, label: 'BF16' },
};

const FILE_TYPE_LABELS: Record<number, string> = {
  0: 'F32',
  1: 'F16',
  2: 'Q4_0',
  3: 'Q4_1',
  7: 'Q8_0',
  8: 'Q5_0',
  9: 'Q5_1',
  10: 'Q2_K',
  11: 'Q3_K_S',
  12: 'Q3_K_M',
  13: 'Q3_K_L',
  14: 'Q4_K_S',
  15: 'Q4_K_M',
  16: 'Q5_K_S',
  17: 'Q5_K_M',
  18: 'Q6_K',
  19: 'IQ2_XXS',
  20: 'IQ2_XS',
  21: 'Q2_K_S',
  22: 'IQ3_XS',
  23: 'IQ3_S',
  24: 'IQ3_M',
  25: 'IQ4_NL',
  26: 'IQ4_XS',
  27: 'IQ3_XXS',
  28: 'IQ1_S',
  29: 'IQ1_M',
  30: 'TQ1_0',
  31: 'TQ2_0',
  36: 'MXFP4',
};

class BinaryReader {
  private view: DataView;
  private bytes: Uint8Array;
  private offset = 0;
  private decoder = new TextDecoder('utf-8', { fatal: false });

  constructor(buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
    this.bytes = new Uint8Array(buffer);
  }

  get pos(): number {
    return this.offset;
  }

  get remaining(): number {
    return this.bytes.byteLength - this.offset;
  }

  ensure(n: number) {
    if (this.offset + n > this.bytes.byteLength) {
      throw new RangeError('GGUF_HEADER_SLICE_EOF');
    }
  }

  u8(): number {
    this.ensure(1);
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  i8(): number {
    this.ensure(1);
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  u16(): number {
    this.ensure(2);
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  i16(): number {
    this.ensure(2);
    const v = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }

  u32(): number {
    this.ensure(4);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  i32(): number {
    this.ensure(4);
    const v = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return v;
  }

  f32(): number {
    this.ensure(4);
    const v = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return v;
  }

  u64(): number {
    this.ensure(8);
    const lo = this.view.getUint32(this.offset, true);
    const hi = this.view.getUint32(this.offset + 4, true);
    this.offset += 8;
    return hi * 4294967296 + lo;
  }

  i64(): number {
    this.ensure(8);
    const lo = this.view.getUint32(this.offset, true);
    const hi = this.view.getInt32(this.offset + 4, true);
    this.offset += 8;
    return hi * 4294967296 + lo;
  }

  f64(): number {
    this.ensure(8);
    const v = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return v;
  }

  bool(): boolean {
    return this.u8() !== 0;
  }

  str(): string {
    const len = this.u64();
    if (len < 0 || len > 16_000_000) {
      throw new RangeError('GGUF_INVALID_STRING_LEN');
    }
    this.ensure(len);
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return this.decoder.decode(slice);
  }

  skipStr(): void {
    const len = this.u64();
    if (len < 0 || len > 16_000_000) {
      throw new RangeError('GGUF_INVALID_STRING_LEN');
    }
    this.ensure(len);
    this.offset += len;
  }

  readValue(type: number, storeLargeArray = false): unknown {
    switch (type) {
      case GGUF_VALUE_TYPE.UINT8:
        return this.u8();
      case GGUF_VALUE_TYPE.INT8:
        return this.i8();
      case GGUF_VALUE_TYPE.UINT16:
        return this.u16();
      case GGUF_VALUE_TYPE.INT16:
        return this.i16();
      case GGUF_VALUE_TYPE.UINT32:
        return this.u32();
      case GGUF_VALUE_TYPE.INT32:
        return this.i32();
      case GGUF_VALUE_TYPE.FLOAT32:
        return this.f32();
      case GGUF_VALUE_TYPE.BOOL:
        return this.bool();
      case GGUF_VALUE_TYPE.STRING:
        return this.str();
      case GGUF_VALUE_TYPE.UINT64:
        return this.u64();
      case GGUF_VALUE_TYPE.INT64:
        return this.i64();
      case GGUF_VALUE_TYPE.FLOAT64:
        return this.f64();
      case GGUF_VALUE_TYPE.ARRAY: {
        const elemType = this.u32();
        const len = this.u64();
        if (len < 0 || len > 5_000_000) {
          throw new RangeError('GGUF_INVALID_ARRAY_LEN');
        }
        // Fast-skip large tokenizer arrays without allocating huge JS arrays
        if (!storeLargeArray && len > 64) {
          const fixedSize = getFixedSize(elemType);
          if (fixedSize !== null) {
            this.ensure(len * fixedSize);
            this.offset += len * fixedSize;
            return `[Array(${len})]`;
          }
          if (elemType === GGUF_VALUE_TYPE.STRING) {
            for (let i = 0; i < len; i++) {
              this.skipStr();
            }
            return `[StringArray(${len})]`;
          }
        }
        const arr: unknown[] = [];
        for (let i = 0; i < len; i++) {
          arr.push(this.readValue(elemType, false));
        }
        return arr;
      }
      default:
        throw new Error(`Unsupported GGUF value type: ${type}`);
    }
  }
}

function getFixedSize(valueType: number): number | null {
  switch (valueType) {
    case GGUF_VALUE_TYPE.UINT8:
    case GGUF_VALUE_TYPE.INT8:
    case GGUF_VALUE_TYPE.BOOL:
      return 1;
    case GGUF_VALUE_TYPE.UINT16:
    case GGUF_VALUE_TYPE.INT16:
      return 2;
    case GGUF_VALUE_TYPE.UINT32:
    case GGUF_VALUE_TYPE.INT32:
    case GGUF_VALUE_TYPE.FLOAT32:
      return 4;
    case GGUF_VALUE_TYPE.UINT64:
    case GGUF_VALUE_TYPE.INT64:
    case GGUF_VALUE_TYPE.FLOAT64:
      return 8;
    default:
      return null;
  }
}

function extractLayerIndex(tensorName: string): number | null {
  const m = tensorName.match(/^blk\.(\d+)\./);
  return m ? Number(m[1]) : null;
}

function estimateTensorBytes(dims: number[], ggmlType: number): number {
  const totalElements = dims.reduce((acc, d) => acc * Math.max(1, d), 1);
  const info = GGML_BLOCK_INFO[ggmlType];
  if (!info) return totalElements * 2;
  const numBlocks = Math.ceil(totalElements / info.blockSize);
  return numBlocks * info.typeSize;
}

export function parseGgufBufferHeader(buffer: ArrayBuffer): GgufParsedHeader {
  const empty: GgufParsedHeader = {
    validMagic: false,
    version: null,
    tensorCount: null,
    metadataKvCount: null,
    architecture: null,
    modelName: null,
    layerCount: null,
    contextLength: null,
    embeddingLength: null,
    headCount: null,
    fileType: null,
    quantizationLabel: null,
    alignment: 32,
    chatTemplate: null,
    dataSectionOffset: null,
    tensors: [],
  };

  if (buffer.byteLength < 24) return empty;
  const view = new DataView(buffer);
  const magic =
    String.fromCharCode(view.getUint8(0)) +
    String.fromCharCode(view.getUint8(1)) +
    String.fromCharCode(view.getUint8(2)) +
    String.fromCharCode(view.getUint8(3));

  if (magic !== 'GGUF') return empty;

  const reader = new BinaryReader(buffer);
  reader.u32(); // skip magic
  const version = reader.u32();
  const tensorCount = reader.u64();
  const metadataKvCount = reader.u64();

  const meta: Record<string, unknown> = {};
  try {
    for (let i = 0; i < metadataKvCount; i++) {
      const key = reader.str();
      const valType = reader.u32();
      const val = reader.readValue(valType, false);
      if (!key.startsWith('tokenizer.ggml.tokens') && !key.startsWith('tokenizer.ggml.scores') && !key.startsWith('tokenizer.ggml.merges')) {
        meta[key] = val;
      }
    }
  } catch {
    // Partial KV slice still yields basic metadata
  }

  const architecture = typeof meta['general.architecture'] === 'string' ? meta['general.architecture'] : null;
  const archPrefix = architecture || 'llama';
  const modelName = typeof meta['general.name'] === 'string' ? meta['general.name'] : null;
  const alignment = typeof meta['general.alignment'] === 'number' && meta['general.alignment'] > 0
    ? meta['general.alignment']
    : 32;
  const fileType = typeof meta['general.file_type'] === 'number' ? meta['general.file_type'] : null;

  const layerVal = meta[`${archPrefix}.block_count`] ?? meta['llama.block_count'];
  const ctxVal = meta[`${archPrefix}.context_length`] ?? meta['llama.context_length'];
  const embdVal = meta[`${archPrefix}.embedding_length`] ?? meta['llama.embedding_length'];
  const headVal = meta[`${archPrefix}.attention.head_count`] ?? meta['llama.attention.head_count'];
  const chatTemplate = typeof meta['tokenizer.chat_template'] === 'string' ? meta['tokenizer.chat_template'] : null;

  const tensors: GgufTensorInfo[] = [];
  let dataSectionOffset: number | null = null;
  try {
    for (let i = 0; i < tensorCount; i++) {
      const name = reader.str();
      const nDims = reader.u32();
      const dims: number[] = [];
      for (let d = 0; d < nDims; d++) {
        dims.push(reader.u64());
      }
      const ggmlType = reader.u32();
      const relativeOffset = reader.u64();
      tensors.push({
        name,
        nDims,
        dims,
        ggmlType,
        relativeOffset,
        estimatedBytes: estimateTensorBytes(dims, ggmlType),
        layerIndex: extractLayerIndex(name),
      });
    }
    const rawPos = reader.pos;
    dataSectionOffset = Math.ceil(rawPos / alignment) * alignment;
  } catch {
    // If tensor directory exceeds initial slice, caller can expand slice
  }

  const maxDetectedLayer = tensors.reduce(
    (max, item) => (item.layerIndex !== null && item.layerIndex > max ? item.layerIndex : max),
    -1
  );

  return {
    validMagic: true,
    version,
    tensorCount,
    metadataKvCount,
    architecture,
    modelName,
    layerCount: typeof layerVal === 'number' ? layerVal : maxDetectedLayer >= 0 ? maxDetectedLayer + 1 : null,
    contextLength: typeof ctxVal === 'number' ? ctxVal : null,
    embeddingLength: typeof embdVal === 'number' ? embdVal : null,
    headCount: typeof headVal === 'number' ? headVal : null,
    fileType,
    quantizationLabel: fileType !== null ? FILE_TYPE_LABELS[fileType] ?? `TYPE_${fileType}` : null,
    alignment,
    chatTemplate,
    dataSectionOffset,
    tensors,
  };
}

/**
 * Demand-paged header reader: inspects ONLY the leading slice of a local Blob/File
 * (512 KB first, expanding to 8 MB only if the GGUF tokenizer/KV table is huge).
 * Never loads multi-GB weights into memory.
 */
export async function inspectGgufBlobHeader(file: Blob): Promise<GgufParsedHeader> {
  const sliceSizes = [512 * 1024, 4 * 1024 * 1024, 16 * 1024 * 1024];
  let best: GgufParsedHeader | null = null;
  for (const limit of sliceSizes) {
    const end = Math.min(file.size, limit);
    const buf = await file.slice(0, end).arrayBuffer();
    const parsed = parseGgufBufferHeader(buf);
    best = parsed;
    if (!parsed.validMagic || parsed.dataSectionOffset !== null || end >= file.size) {
      return parsed;
    }
  }
  return best ?? parseGgufBufferHeader(new ArrayBuffer(0));
}

/**
 * Computes exact byte ranges in the GGUF file required for a given transformer layer interval
 * so worker phones only fetch/stream their assigned layer slice + shared header.
 */
export function computeSelectiveLayerByteRanges(
  parsed: GgufParsedHeader,
  startLayer: number,
  endLayer: number
): GgufByteRange[] {
  if (!parsed.validMagic || parsed.dataSectionOffset === null || parsed.tensors.length === 0) {
    return [];
  }

  const baseOffset = parsed.dataSectionOffset;
  const ranges: GgufByteRange[] = [
    {
      label: 'gguf_header_metadata',
      startByte: 0,
      endByte: baseOffset,
      layerIndex: null,
    },
  ];

  const sortedTensors = [...parsed.tensors].sort((a, b) => a.relativeOffset - b.relativeOffset);
  for (let i = 0; i < sortedTensors.length; i++) {
    const t = sortedTensors[i];
    const include =
      t.layerIndex === null || (t.layerIndex >= startLayer && t.layerIndex <= endLayer);
    if (!include) continue;

    const startByte = baseOffset + t.relativeOffset;
    const nextRel = i + 1 < sortedTensors.length ? sortedTensors[i + 1].relativeOffset : t.relativeOffset + t.estimatedBytes;
    const endByte = Math.max(startByte + t.estimatedBytes, baseOffset + nextRel);
    const last = ranges[ranges.length - 1];
    if (last && startByte <= last.endByte && last.layerIndex === t.layerIndex) {
      last.endByte = Math.max(last.endByte, endByte);
    } else {
      ranges.push({
        label: t.layerIndex === null ? t.name : `blk.${t.layerIndex}`,
        startByte,
        endByte,
        layerIndex: t.layerIndex,
      });
    }
  }

  return ranges;
}
