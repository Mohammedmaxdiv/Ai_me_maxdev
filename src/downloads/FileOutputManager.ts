import type { GeneratedArtifact, StoredFile } from '@/src/types';
import { saveFileToAndroidDeviceOrWeb } from '@/src/services/androidStorageBridge';

export interface VerifiedFileAvailability {
  available: boolean;
  reason?: string;
}

export class FileOutputManager {
  async verifyArtifactAvailable(
    artifact: GeneratedArtifact,
    savedFile?: StoredFile
  ): Promise<VerifiedFileAvailability> {
    if (savedFile?.rawBlob && savedFile.rawBlob.size > 0) {
      return { available: true };
    }
    if (!artifact.downloadUrl) {
      return { available: false, reason: 'missing_source' };
    }
    try {
      const res = await fetch(artifact.downloadUrl, { method: 'HEAD' });
      if (res.ok) {
        return { available: true };
      }
      return { available: false, reason: `http_${res.status}` };
    } catch {
      return { available: false, reason: 'network' };
    }
  }

  async downloadVerified(
    artifact: GeneratedArtifact,
    savedFile?: StoredFile
  ): Promise<void> {
    let blob: Blob;
    if (savedFile?.rawBlob) {
      blob = savedFile.rawBlob;
    } else if (artifact.downloadUrl) {
      const res = await fetch(artifact.downloadUrl);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      blob = await res.blob();
    } else {
      throw new Error('File source unavailable');
    }
    await saveFileToAndroidDeviceOrWeb(blob, artifact.name);
  }

  async loadPreviewContent(
    artifact: GeneratedArtifact,
    savedFile?: StoredFile
  ): Promise<{ kind: 'text' | 'image' | 'tree' | 'binary'; text?: string; imageUrl?: string }> {
    if (savedFile?.imageDataUrl) {
      return { kind: 'image', imageUrl: savedFile.imageDataUrl };
    }
    if (savedFile?.extractedText) {
      return { kind: 'text', text: savedFile.extractedText.slice(0, 40_000) };
    }
    if (artifact.downloadUrl) {
      const res = await fetch(artifact.downloadUrl);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.type.startsWith('image/')) {
          return { kind: 'image', imageUrl: URL.createObjectURL(blob) };
        }
        if (
          blob.type.startsWith('text/') ||
          blob.type.includes('json') ||
          blob.type.includes('xml') ||
          blob.type.includes('csv') ||
          blob.type.includes('html')
        ) {
          return { kind: 'text', text: (await blob.text()).slice(0, 40_000) };
        }
      }
    }
    return { kind: 'binary' };
  }
}

export const fileOutputManager = new FileOutputManager();
