/**
 * Client-side device download & offline file generation helper.
 * Works on Web browsers and Android WebView/Capacitor.
 */
export function triggerDeviceDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function downloadArtifactFromServerOrBlob(params: {
  downloadUrl?: string;
  rawBlob?: Blob;
  filename: string;
}) {
  if (params.rawBlob) {
    triggerDeviceDownload(params.rawBlob, params.filename);
    return;
  }
  if (params.downloadUrl) {
    const res = await fetch(params.downloadUrl);
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }
    const blob = await res.blob();
    triggerDeviceDownload(blob, params.filename);
  }
}
