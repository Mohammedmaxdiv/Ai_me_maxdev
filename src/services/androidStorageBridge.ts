/**
 * Capacitor Android Storage Access Framework (SAF) & Web File System Bridge
 * Handles Android SAF directory selection, MediaStore Downloads writing, storage space checks,
 * and clean browser downloads without requesting unrestricted storage permissions or auto-installing APKs.
 */

export interface SelectedSafFolder {
  uri: string;
  name: string;
  kind: 'android_saf' | 'web_fs';
  webHandle?: FileSystemDirectoryHandle;
}

export interface SavedFileResult {
  saved: boolean;
  cancelled?: boolean;
  filename: string;
  location: string;
  uri?: string;
  sizeBytes: number;
}

interface NativeSafPlugin {
  pickDirectory?: () => Promise<{ cancelled: boolean; uri?: string; name?: string }>;
  saveFileToDirectory?: (options: {
    treeUri: string;
    filename: string;
    mimeType: string;
    base64Data: string;
    overwrite?: boolean;
  }) => Promise<{ saved: boolean; uri: string; filename: string; sizeBytes: number }>;
  saveToDownloads?: (options: {
    filename: string;
    mimeType: string;
    base64Data: string;
  }) => Promise<{
    saved: boolean;
    cancelled?: boolean;
    uri?: string;
    filename?: string;
    location?: string;
    sizeBytes?: number;
  }>;
  getStorageInfo?: () => Promise<{ availableBytes: number; totalBytes: number }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    AetherSaf?: NativeSafPlugin;
    Filesystem?: {
      writeFile: (options: { path: string; data: string; directory: string; encoding?: string }) => Promise<{ uri: string }>;
      requestPermissions?: () => Promise<{ publicStorage: string }>;
    };
  };
}

function getCap(): CapacitorGlobal | undefined {
  return typeof window !== 'undefined' ? (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor : undefined;
}

export function isAndroidNativeRuntime(): boolean {
  return Boolean(getCap()?.isNativePlatform?.());
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? '');
      const comma = res.indexOf(',');
      resolve(comma > -1 ? res.slice(comma + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function getDeviceStorageSpace(): Promise<{ availableBytes: number; totalBytes: number } | null> {
  const cap = getCap();
  if (cap?.isNativePlatform?.() && cap.Plugins?.AetherSaf?.getStorageInfo) {
    try {
      return await cap.Plugins.AetherSaf.getStorageInfo();
    } catch {
      return null;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        return {
          availableBytes: Math.max(0, est.quota - est.usage),
          totalBytes: est.quota,
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function pickDestinationFolder(): Promise<SelectedSafFolder | null> {
  const cap = getCap();
  if (cap?.isNativePlatform?.() && cap.Plugins?.AetherSaf?.pickDirectory) {
    const res = await cap.Plugins.AetherSaf.pickDirectory();
    if (res.cancelled || !res.uri) return null;
    return {
      uri: res.uri,
      name: res.name || 'Selected Folder',
      kind: 'android_saf',
    };
  }

  // Optional Browser File System Access API
  const win = window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  };
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
      return {
        uri: `web-fs://${handle.name}`,
        name: handle.name,
        kind: 'web_fs',
        webHandle: handle,
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function requestAndroidStoragePermission(): Promise<boolean> {
  const cap = getCap();
  if (cap?.isNativePlatform?.() && cap.Plugins?.Filesystem?.requestPermissions) {
    try {
      const res = await cap.Plugins.Filesystem.requestPermissions();
      return res.publicStorage === 'granted' || res.publicStorage === 'limited';
    } catch {
      return false;
    }
  }
  return true;
}

function triggerWebDownloadAnchor(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function saveBlobToSafOrDownloads(params: {
  blob: Blob;
  filename: string;
  folder?: SelectedSafFolder | null;
  overwrite?: boolean;
}): Promise<SavedFileResult> {
  const { blob, filename, folder, overwrite } = params;
  const mimeType = blob.type || 'application/octet-stream';
  const cap = getCap();

  // Check storage space before writing when available
  const space = await getDeviceStorageSpace();
  if (space && space.availableBytes > 0 && space.availableBytes < blob.size) {
    throw new Error('Insufficient storage space on device for this file.');
  }

  // 1. Native Android SAF / MediaStore Downloads
  if (cap?.isNativePlatform?.() && cap.Plugins?.AetherSaf) {
    const base64Data = await blobToBase64(blob);
    if (folder?.kind === 'android_saf' && cap.Plugins.AetherSaf.saveFileToDirectory) {
      const res = await cap.Plugins.AetherSaf.saveFileToDirectory({
        treeUri: folder.uri,
        filename,
        mimeType,
        base64Data,
        overwrite,
      });
      return {
        saved: res.saved,
        filename: res.filename,
        uri: res.uri,
        location: `${folder.name}/${res.filename}`,
        sizeBytes: res.sizeBytes,
      };
    }

    if (cap.Plugins.AetherSaf.saveToDownloads) {
      const res = await cap.Plugins.AetherSaf.saveToDownloads({
        filename,
        mimeType,
        base64Data,
      });
      return {
        saved: res.saved,
        cancelled: res.cancelled,
        filename: res.filename || filename,
        uri: res.uri,
        location: res.location || `Downloads/AetherNet/${res.filename || filename}`,
        sizeBytes: res.sizeBytes ?? blob.size,
      };
    }
  }

  // 2. Web File System Access API Directory Handle if user selected a folder
  if (folder?.kind === 'web_fs' && folder.webHandle) {
    const fileHandle = await folder.webHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return {
      saved: true,
      filename,
      location: `${folder.name}/${filename}`,
      sizeBytes: blob.size,
    };
  }

  // 3. Standard Web download fallback
  triggerWebDownloadAnchor(blob, filename);
  return {
    saved: true,
    filename,
    location: `Browser Downloads/${filename}`,
    sizeBytes: blob.size,
  };
}

export async function saveFileToAndroidDeviceOrWeb(blob: Blob, filename: string): Promise<boolean> {
  const res = await saveBlobToSafOrDownloads({ blob, filename });
  return res.saved;
}
