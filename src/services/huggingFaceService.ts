import type { LocalModelEntry, LocalModelFamily } from '@/src/types';

export interface HfModelSearchResult {
  id: string;
  author: string;
  downloads: number;
  likes: number;
  lastModified?: string;
  tags: string[];
}

export interface HfGgufFileCandidate {
  path: string;
  fileName: string;
  sizeBytes: number;
  quantization: string;
  downloadUrl: string;
}

export const CURATED_LOCAL_CATALOG: LocalModelEntry[] = [
  {
    id: 'hf-qwen25-0.5b-q4km',
    name: 'Qwen 2.5 0.5B Instruct (Q4_K_M)',
    family: 'Qwen3.5',
    sourceKind: 'huggingface',
    repoId: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    fileName: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sizeBytes: 491 * 1024 * 1024,
    quantization: 'Q4_K_M',
    architecture: 'qwen2',
    contextLength: 32768,
    isDownloaded: false,
    isCatalogPreset: true,
    descriptionAr: 'نموذج خفيف وسريع جداً (~491 MB) مناسب للهواتف ذات الذاكرة المحدودة وكـ Draft Model للتوزيع',
    descriptionEn: 'Ultra-fast 491 MB GGUF ideal for phones and speculative draft acceleration',
    createdAt: 1700000001000,
  },
  {
    id: 'hf-qwen25-coder-1.5b-q4km',
    name: 'Qwen 2.5 Coder 1.5B Instruct (Q4_K_M)',
    family: 'Qwen3.5',
    sourceKind: 'huggingface',
    repoId: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
    fileName: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
    sizeBytes: 1120 * 1024 * 1024,
    quantization: 'Q4_K_M',
    architecture: 'qwen2',
    contextLength: 32768,
    isDownloaded: false,
    isCatalogPreset: true,
    descriptionAr: 'مبرمج محلي متخصص (~1.1 GB) في كتابة وتصحيح الأكواد دون إنترنت',
    descriptionEn: 'Offline coding specialist (~1.1 GB Q4_K_M GGUF)',
    createdAt: 1700000002000,
  },
  {
    id: 'hf-gemma3-1b-q4km',
    name: 'Gemma 3 1B IT (Q4_K_M)',
    family: 'Gemma',
    sourceKind: 'huggingface',
    repoId: 'bartowski/google_gemma-3-1b-it-GGUF',
    fileName: 'google_gemma-3-1b-it-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
    sizeBytes: 806 * 1024 * 1024,
    quantization: 'Q4_K_M',
    architecture: 'gemma3',
    contextLength: 32768,
    isDownloaded: false,
    isCatalogPreset: true,
    descriptionAr: 'نموذج Google Gemma 3 المدمج (~806 MB) متوازن للغة العربية والإنجليزية',
    descriptionEn: 'Compact Google Gemma 3 1B GGUF (~806 MB) for fast mobile chat',
    createdAt: 1700000003000,
  },
  {
    id: 'hf-lfm2-1.2b-q4km',
    name: 'LFM2.5 / Liquid 1.2B (Q4_K_M)',
    family: 'LFM2.5',
    sourceKind: 'huggingface',
    repoId: 'LiquidAI/LFM2-1.2B-GGUF',
    fileName: 'LFM2-1.2B-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/LiquidAI/LFM2-1.2B-GGUF/resolve/main/LFM2-1.2B-Q4_K_M.gguf',
    sizeBytes: 731 * 1024 * 1024,
    quantization: 'Q4_K_M',
    architecture: 'lfm2',
    contextLength: 32768,
    isDownloaded: false,
    isCatalogPreset: true,
    descriptionAr: 'معمارية Liquid LFM مصممة خصيصاً لاستجابة فائقة السرعة على الهواتف',
    descriptionEn: 'Liquid Foundation Model engineered specifically for mobile CPU throughput',
    createdAt: 1700000004000,
  },
  {
    id: 'hf-smollm2-360m-q8',
    name: 'SmolLM2 360M Instruct (Q8_0)',
    family: 'Llama',
    sourceKind: 'huggingface',
    repoId: 'bartowski/SmolLM2-360M-Instruct-GGUF',
    fileName: 'SmolLM2-360M-Instruct-Q8_0.gguf',
    downloadUrl:
      'https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-Q8_0.gguf',
    sizeBytes: 386 * 1024 * 1024,
    quantization: 'Q8_0',
    architecture: 'llama',
    contextLength: 8192,
    isDownloaded: false,
    isCatalogPreset: true,
    descriptionAr: 'نموذج صغير جداً (~386 MB) يعمل حتى على الهواتف القديمة بذاكرة 2-3 GB',
    descriptionEn: 'Ultra-compact 386 MB Q8_0 GGUF compatible with entry-level Android phones',
    createdAt: 1700000005000,
  },
];

export function detectFamilyFromName(name: string): LocalModelFamily {
  const lower = name.toLowerCase();
  if (lower.includes('gemma')) return 'Gemma';
  if (lower.includes('qwen')) return 'Qwen3.5';
  if (lower.includes('lfm') || lower.includes('liquid')) return 'LFM2.5';
  if (lower.includes('llama') || lower.includes('smol') || lower.includes('mistral')) return 'Llama';
  return 'Local';
}

export function extractQuantLabel(fileName: string): string {
  const m = fileName.match(/(IQ\d_[A-Z0-9]+|Q\d+_[K0-9_A-Z]+|F16|F32|BF16)/i);
  return m ? m[1].toUpperCase() : 'GGUF';
}

export function evaluateRamFit(
  modelSizeBytes: number,
  approxDeviceRamGb: number | null
): 'fits' | 'tight' | 'requires_split' {
  if (!approxDeviceRamGb || approxDeviceRamGb <= 0) return 'fits';
  const sizeGb = modelSizeBytes / (1024 * 1024 * 1024);
  const safeBudgetGb = approxDeviceRamGb * 0.55;
  if (sizeGb <= safeBudgetGb) return 'fits';
  if (sizeGb <= approxDeviceRamGb * 0.85) return 'tight';
  return 'requires_split';
}

export async function searchHuggingFaceGgufModels(query: string): Promise<HfModelSearchResult[]> {
  const trimmed = query.trim();
  const params = new URLSearchParams({
    filter: 'gguf',
    sort: 'downloads',
    direction: '-1',
    limit: '20',
  });
  if (trimmed) {
    params.set('search', trimmed);
  }

  let res: Response | null = null;
  try {
    res = await fetch(`https://huggingface.co/api/models?${params.toString()}`);
  } catch {
    res = null;
  }

  if (!res || !res.ok) {
    const proxyRes = await fetch(`/api/hf/search?q=${encodeURIComponent(trimmed)}`);
    if (!proxyRes.ok) {
      throw new Error(`Hugging Face API error (${proxyRes.status})`);
    }
    res = proxyRes;
  }

  const items = (await res.json()) as Array<{
    id?: string;
    modelId?: string;
    author?: string;
    downloads?: number;
    likes?: number;
    lastModified?: string;
    tags?: string[];
  }>;
  return items
    .map((item) => {
      const id = item.id || item.modelId || '';
      return {
        id,
        author: item.author || id.split('/')[0] || '',
        downloads: item.downloads ?? 0,
        likes: item.likes ?? 0,
        lastModified: item.lastModified,
        tags: Array.isArray(item.tags) ? item.tags : [],
      };
    })
    .filter((x) => Boolean(x.id));
}

export async function listRepoGgufFiles(repoId: string): Promise<HfGgufFileCandidate[]> {
  const cleanRepo = repoId.replace(/^https?:\/\/huggingface\.co\//, '').replace(/\/+$/, '');
  let res: Response | null = null;
  try {
    res = await fetch(`https://huggingface.co/api/models/${cleanRepo}/tree/main`);
  } catch {
    res = null;
  }

  if (!res || !res.ok) {
    const proxyRes = await fetch(`/api/hf/tree?repo=${encodeURIComponent(cleanRepo)}`);
    if (!proxyRes.ok) {
      throw new Error(`تعذر جلب ملفات المستودع (${proxyRes.status})`);
    }
    res = proxyRes;
  }

  const entries = (await res.json()) as Array<{
    type?: string;
    path?: string;
    size?: number;
    lfs?: { size?: number };
  }>;

  return entries
    .filter((e) => e.type === 'file' && e.path?.toLowerCase().endsWith('.gguf'))
    .map((e) => {
      const filePath = e.path!;
      const fileName = filePath.split('/').pop() || filePath;
      const sizeBytes = e.lfs?.size ?? e.size ?? 0;
      return {
        path: filePath,
        fileName,
        sizeBytes,
        quantization: extractQuantLabel(fileName),
        downloadUrl: `https://huggingface.co/${cleanRepo}/resolve/main/${encodeURI(filePath)}`,
      };
    })
    .sort((a, b) => a.sizeBytes - b.sizeBytes);
}
