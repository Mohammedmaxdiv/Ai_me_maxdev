interface NativeSafFileResult {
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
}

interface NativeSafPlugin {
  pickFiles(options: { multiple?: boolean }): Promise<{ files: NativeSafFileResult[] }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    AetherSaf?: NativeSafPlugin;
  };
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

export function isAndroidSafAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap.Plugins?.AetherSaf);
}

/**
 * Picks files via Android Storage Access Framework (SAF) when running on Android APK,
 * or triggers a clean browser file picker fallback on Web.
 */
export async function pickFilesWithSafOrWeb(multiple = true): Promise<File[]> {
  if (typeof window === 'undefined') return [];
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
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
    input.onchange = () => {
      const files = input.files ? Array.from(input.files) : [];
      resolve(files);
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}
