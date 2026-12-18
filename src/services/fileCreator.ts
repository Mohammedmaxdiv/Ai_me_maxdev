import { saveBlobToSafOrDownloads } from '@/src/services/androidStorageBridge';

/**
 * Client-side device download & offline file generation helper.
 * Routes to Android SAF / MediaStore Downloads on Capacitor APK or browser download on Web.
 */
export async function triggerDeviceDownload(blob: Blob, filename: string): Promise<void> {
  await saveBlobToSafOrDownloads({ blob, filename });
}

export async function downloadArtifactFromServerOrBlob(params: {
  downloadUrl?: string;
  rawBlob?: Blob;
  filename: string;
}) {
  if (params.rawBlob) {
    await triggerDeviceDownload(params.rawBlob, params.filename);
    return;
  }
  if (params.downloadUrl) {
    const res = await fetch(params.downloadUrl);
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }
    const blob = await res.blob();
    await triggerDeviceDownload(blob, params.filename);
  }
}
