import { Type, type FunctionDeclaration } from '@google/genai';
import type { FileTreeNode, StreamEvent } from '../src/types/index.ts';
import {
  browserClick,
  browserDownloadFile,
  browserFill,
  browserOpen,
  browserScroll,
} from './webBrowserService.ts';
import { createGeneratedFileBuffer, inspectArchiveOnServer } from './archiveService.ts';
import { sanitizeArtifactFilename, storeServerArtifact } from './artifactStore.ts';
import {
  GITHUB_TOOLS_SYSTEM_GUIDANCE,
  GITHUB_TOOL_DECLARATIONS,
  executeGitHubAgentTool,
  formatGitHubToolLabel,
  isGitHubToolName,
  type GitHubAgentContext,
} from './githubAiTools.ts';

export interface ClientFileContextItem {
  id: string;
  name: string;
  extension: string;
  sizeBytes: number;
  extractedText?: string;
  archiveTree?: FileTreeNode[];
  rawBase64?: string;
}

export const AETHER_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'browser_open',
    description:
      'Open a real web page URL in a headless Chromium browser session as a real user. Returns sessionId, page title, URL, readable text, and numbered interactive elements (links, buttons, inputs, forms) with ref numbers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: 'Full http:// or https:// URL to open.' },
        sessionId: {
          type: Type.STRING,
          description: 'Optional existing browser sessionId to reuse cookies/tabs.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser_click',
    description:
      'Click an interactive element (button, link, submit, download button) on the open browser page. If clicking triggers a file download, the downloaded file is saved as a downloadable button for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sessionId: { type: Type.STRING, description: 'Active sessionId from browser_open.' },
        elementRef: { type: Type.NUMBER, description: 'Numeric ref index from interactiveElements.' },
        selector: { type: Type.STRING, description: 'Optional CSS selector if elementRef is omitted.' },
        text: { type: Type.STRING, description: 'Optional visible text fallback to click.' },
      },
      required: ['sessionId'],
    },
  },
  {
    name: 'browser_fill',
    description:
      'Type text into an input/textarea or select an option on the active web page, and optionally press Enter to submit.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sessionId: { type: Type.STRING, description: 'Active sessionId from browser_open.' },
        elementRef: { type: Type.NUMBER, description: 'Numeric ref index of the input/textarea/select.' },
        selector: { type: Type.STRING, description: 'Optional CSS selector if elementRef is omitted.' },
        value: { type: Type.STRING, description: 'Text value to fill or option value to select.' },
        submit: { type: Type.BOOLEAN, description: 'Set true to press Enter / submit after filling.' },
      },
      required: ['sessionId', 'value'],
    },
  },
  {
    name: 'browser_scroll',
    description: 'Scroll the active web page up or down to reveal more content and elements.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sessionId: { type: Type.STRING, description: 'Active sessionId from browser_open.' },
        direction: { type: Type.STRING, description: '"down" or "up".' },
        pixels: { type: Type.NUMBER, description: 'Scroll amount in pixels (default 650).' },
      },
      required: ['sessionId'],
    },
  },
  {
    name: 'browser_download_file',
    description:
      'Download a file directly from an internet URL into the user Files library and attach a download button to the chat reply. Automatically extracts & previews text or archive contents.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: 'Direct http:// or https:// URL of the file to download.' },
        filename: { type: Type.STRING, description: 'Optional custom filename to save as.' },
        sessionId: { type: Type.STRING, description: 'Optional browser sessionId for cookies.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'create_download_file',
    description:
      'Create a real file of any format (txt, md, json, csv, html, xml, yaml, py, ts, js, docx, xlsx, pdf, svg, etc.), save it in user Files, and show a download button in the reply.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: {
          type: Type.STRING,
          description: 'Filename with extension, e.g. report.pdf, notes.docx, data.xlsx, app.py, index.html.',
        },
        content: {
          type: Type.STRING,
          description: 'Full file content. For xlsx, pass CSV text or a JSON array of objects/rows.',
        },
        title: { type: Type.STRING, description: 'Optional document title or spreadsheet sheet name.' },
        format: { type: Type.STRING, description: 'Optional explicit format extension override.' },
      },
      required: ['filename', 'content'],
    },
  },
  {
    name: 'create_archive',
    description:
      'Create a compressed archive (.zip, .tar, .tar.gz, .tgz, .7z, .bz2, .xz) containing one or multiple files and attach a download button for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: {
          type: Type.STRING,
          description: 'Archive filename, e.g. project.zip, bundle.tar.gz, backup.7z.',
        },
        entries: {
          type: Type.ARRAY,
          description: 'Files to include inside the archive.',
          items: {
            type: Type.OBJECT,
            properties: {
              path: { type: Type.STRING, description: 'Relative path inside archive, e.g. src/main.ts.' },
              content: { type: Type.STRING, description: 'File text content.' },
            },
            required: ['path', 'content'],
          },
        },
      },
      required: ['filename', 'entries'],
    },
  },
  {
    name: 'open_saved_file',
    description:
      'Open and read any saved/attached file or inspect inside any compressed archive (zip, rar, 7z, tar, tar.gz, bz2, xz). Optionally pass entryPath to read a specific file inside an archive.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fileNameOrId: { type: Type.STRING, description: 'Saved/attached file name or ID.' },
        entryPath: {
          type: Type.STRING,
          description: 'Optional relative file path inside an archive to read its exact content.',
        },
      },
      required: ['fileNameOrId'],
    },
  },
  {
    name: 'extract_archive_entry',
    description:
      'Extract a specific file from an uploaded/saved archive (zip, rar, 7z, tar, tar.gz, bz2, xz) and create a downloadable button for that extracted file.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fileNameOrId: { type: Type.STRING, description: 'Archive file name or ID.' },
        entryPath: { type: Type.STRING, description: 'Relative path of the file inside the archive to extract.' },
      },
      required: ['fileNameOrId', 'entryPath'],
    },
  },
  ...GITHUB_TOOL_DECLARATIONS,
];

export const AETHER_TOOLS_SYSTEM_GUIDANCE = `You have real interactive tools to browse the internet like a human (open URLs, click links/buttons, fill inputs, scroll pages, download files from the web), create downloadable files of any format (text, code, JSON, CSV, HTML, DOCX, XLSX, PDF, ZIP, TAR, TAR.GZ, 7Z, BZ2, XZ), and open/extract files from any uploaded or saved archive (ZIP, RAR, 7Z, TAR, GZ, BZ2, XZ).
Always use these real tools whenever a user asks you to visit/interact with a website, download a file, create a downloadable file or archive, or open/inspect an archive. Never fabricate downloaded or extracted file contents.

Interactive UI Components Protocol (AetherNet UI Engine):
Whenever you want to present interactive questions, forms, charts, tables, cards, or action buttons to the user, you can emit an \`\`\`aethernet-ui codeblock containing JSON. The client renders approved, secure React components:
Example 1 - Interactive Question / Form:
\`\`\`aethernet-ui
{
  "type": "form",
  "title": "تحديد خيارات المعالجة",
  "fields": [
    { "name": "mode", "label": "نمط التحليل", "fieldType": "select", "options": [{ "label": "سريع", "value": "fast" }, { "label": "شامل", "value": "deep" }] },
    { "name": "autoExport", "label": "تصدير النتائج تلقائياً", "fieldType": "checkbox", "defaultValue": true }
  ]
}
\`\`\`
Example 2 - Data Visualization Chart:
\`\`\`aethernet-ui
{
  "type": "chart",
  "title": "مقارنة سرعة المعالجة",
  "chartType": "bar",
  "xKey": "model",
  "series": [{ "key": "speed", "label": "السرعة (رمز/ثانية)", "color": "#0D9488" }],
  "data": [
    { "model": "Gemini 3.5 Flash", "speed": 140 },
    { "model": "Grok 4", "speed": 110 }
  ]
}
\`\`\`
Example 3 - Navigation & Action Buttons:
\`\`\`aethernet-ui
{
  "type": "button_group",
  "buttons": [
    { "label": "مراقبة المهام النشطة", "variant": "primary", "action": { "type": "navigate_page", "page": "tasks" } },
    { "label": "إدارة الأجهزة المشتركة", "variant": "secondary", "action": { "type": "navigate_page", "page": "multi-device" } }
  ]
}
\`\`\`
Always pair UI blocks with clear, helpful Arabic explanations. Never output raw HTML.

${GITHUB_TOOLS_SYSTEM_GUIDANCE}`;

export function formatToolHumanLabel(name: string, args: Record<string, unknown>): {
  label: string;
  detail?: string;
} {
  switch (name) {
    case 'browser_open':
      return { label: 'فتح صفحة ويب في المتصفح الحقيقي', detail: String(args.url ?? '') };
    case 'browser_click':
      return {
        label: 'النقر على عنصر في الصفحة',
        detail: args.text ? String(args.text) : args.selector ? String(args.selector) : `#${args.elementRef ?? ''}`,
      };
    case 'browser_fill':
      return { label: 'تعبئة حقل في الصفحة', detail: String(args.value ?? '').slice(0, 80) };
    case 'browser_scroll':
      return { label: 'تمرير الصفحة', detail: String(args.direction ?? 'down') };
    case 'browser_download_file':
      return { label: 'تنزيل ملف من الإنترنت', detail: String(args.filename || args.url || '') };
    case 'create_download_file':
      return { label: 'إنشاء ملف قابل للتنزيل', detail: String(args.filename ?? '') };
    case 'create_archive':
      return { label: 'إنشاء أرشيف مضغوط', detail: String(args.filename ?? '') };
    case 'open_saved_file':
      return {
        label: 'فتح وقراءة الملف / الأرشيف',
        detail: args.entryPath ? `${args.fileNameOrId} -> ${args.entryPath}` : String(args.fileNameOrId ?? ''),
      };
    case 'extract_archive_entry':
      return {
        label: 'استخراج ملف من الأرشيف',
        detail: String(args.entryPath ?? ''),
      };
    default: {
      const ghLabel = formatGitHubToolLabel(name, args);
      if (ghLabel) return ghLabel;
      return { label: name };
    }
  }
}

function findClientFile(
  files: ClientFileContextItem[],
  fileNameOrId: string
): ClientFileContextItem | undefined {
  const q = fileNameOrId.trim().toLowerCase();
  return (
    files.find((f) => f.id.toLowerCase() === q) ||
    files.find((f) => f.name.toLowerCase() === q) ||
    files.find((f) => f.name.toLowerCase().includes(q))
  );
}

export async function executeAetherTool(params: {
  name: string;
  args: Record<string, unknown>;
  savedFiles: ClientFileContextItem[];
  githubSessionId?: string;
  githubContext?: GitHubAgentContext;
  emitEvent: (evt: StreamEvent) => void;
}): Promise<Record<string, unknown>> {
  const { name, args, savedFiles, githubSessionId, githubContext, emitEvent } = params;

  if (isGitHubToolName(name)) {
    return executeGitHubAgentTool({
      name,
      args,
      githubSessionId,
      githubContext,
      emitEvent,
    });
  }

  if (name === 'browser_open') {
    const snap = await browserOpen({
      url: String(args.url ?? ''),
      sessionId: args.sessionId ? String(args.sessionId) : undefined,
    });
    if (snap.downloadedArtifact) {
      emitEvent({ type: 'artifact_created', artifact: snap.downloadedArtifact });
    }
    return snap as unknown as Record<string, unknown>;
  }

  if (name === 'browser_click') {
    const snap = await browserClick({
      sessionId: String(args.sessionId ?? ''),
      elementRef: typeof args.elementRef === 'number' ? args.elementRef : undefined,
      selector: args.selector ? String(args.selector) : undefined,
      text: args.text ? String(args.text) : undefined,
    });
    if (snap.downloadedArtifact) {
      emitEvent({ type: 'artifact_created', artifact: snap.downloadedArtifact });
    }
    return snap as unknown as Record<string, unknown>;
  }

  if (name === 'browser_fill') {
    const snap = await browserFill({
      sessionId: String(args.sessionId ?? ''),
      value: String(args.value ?? ''),
      elementRef: typeof args.elementRef === 'number' ? args.elementRef : undefined,
      selector: args.selector ? String(args.selector) : undefined,
      submit: Boolean(args.submit),
    });
    return snap as unknown as Record<string, unknown>;
  }

  if (name === 'browser_scroll') {
    const snap = await browserScroll({
      sessionId: String(args.sessionId ?? ''),
      direction: args.direction === 'up' ? 'up' : 'down',
      pixels: typeof args.pixels === 'number' ? args.pixels : undefined,
    });
    return snap as unknown as Record<string, unknown>;
  }

  if (name === 'browser_download_file') {
    const res = await browserDownloadFile({
      url: String(args.url ?? ''),
      filename: args.filename ? String(args.filename) : undefined,
      sessionId: args.sessionId ? String(args.sessionId) : undefined,
    });
    emitEvent({ type: 'artifact_created', artifact: res.artifact });
    return res as unknown as Record<string, unknown>;
  }

  if (name === 'create_download_file') {
    const generated = await createGeneratedFileBuffer({
      filename: String(args.filename ?? 'output.txt'),
      content: String(args.content ?? ''),
      title: args.title ? String(args.title) : undefined,
      format: args.format ? String(args.format) : undefined,
    });
    const stored = storeServerArtifact({
      name: generated.filename,
      buffer: generated.buffer,
      mimeType: generated.mimeType,
      source: 'ai_created',
    });
    const { buffer: _buf, ...publicMeta } = stored;
    emitEvent({ type: 'artifact_created', artifact: publicMeta });
    return {
      ok: true,
      artifact: publicMeta,
      message: `File "${generated.filename}" created (${generated.buffer.byteLength} bytes) with a download button.`,
    };
  }

  if (name === 'create_archive') {
    const rawEntries = Array.isArray(args.entries)
      ? (args.entries as Array<{ path?: string; content?: string }>)
      : [];
    const generated = await createGeneratedFileBuffer({
      filename: String(args.filename ?? 'archive.zip'),
      archiveEntries: rawEntries.map((e) => ({
        path: String(e.path ?? 'file.txt'),
        content: String(e.content ?? ''),
      })),
    });
    const stored = storeServerArtifact({
      name: generated.filename,
      buffer: generated.buffer,
      mimeType: generated.mimeType,
      source: 'ai_created',
    });
    const { buffer: _buf, ...publicMeta } = stored;
    emitEvent({ type: 'artifact_created', artifact: publicMeta });
    return {
      ok: true,
      artifact: publicMeta,
      entriesCount: rawEntries.length,
      message: `Archive "${generated.filename}" created with ${rawEntries.length} file(s).`,
    };
  }

  if (name === 'open_saved_file') {
    const target = findClientFile(savedFiles, String(args.fileNameOrId ?? ''));
    if (!target) {
      return {
        ok: false,
        error: `File "${args.fileNameOrId}" not found in saved/attached files. Available: ${savedFiles.map((f) => f.name).join(', ') || 'none'}`,
      };
    }

    const entryPath = args.entryPath ? String(args.entryPath).replace(/^\/+/, '') : undefined;
    if (target.rawBase64) {
      const buf = Buffer.from(target.rawBase64, 'base64');
      const inspected = await inspectArchiveOnServer(buf, target.name);
      if (entryPath) {
        const match =
          inspected.entries.find((e) => !e.isDir && e.path === entryPath) ||
          inspected.entries.find((e) => !e.isDir && e.path.endsWith(entryPath));
        if (!match) {
          return {
            ok: false,
            error: `Entry "${entryPath}" not found inside "${target.name}". Available files: ${inspected.entries
              .filter((e) => !e.isDir)
              .slice(0, 60)
              .map((e) => e.path)
              .join(', ')}`,
          };
        }
        return {
          ok: true,
          file: target.name,
          entryPath: match.path,
          sizeBytes: match.sizeBytes,
          content: match.buffer ? match.buffer.toString('utf8').slice(0, 80_000) : '',
        };
      }
      if (inspected.status === 'parsed' && inspected.entries.length > 0) {
        return {
          ok: true,
          file: target.name,
          status: inspected.status,
          analysis: inspected.analysis,
          entries: inspected.entries.slice(0, 120).map((e) => ({
            path: e.path,
            isDir: e.isDir,
            sizeBytes: e.sizeBytes,
          })),
          extractedText: inspected.extractedText.slice(0, 60_000),
        };
      }
    }

    return {
      ok: true,
      file: target.name,
      extension: target.extension,
      sizeBytes: target.sizeBytes,
      archiveTree: target.archiveTree,
      extractedText: (target.extractedText || '').slice(0, 60_000),
    };
  }

  if (name === 'extract_archive_entry') {
    const target = findClientFile(savedFiles, String(args.fileNameOrId ?? ''));
    if (!target || !target.rawBase64) {
      return {
        ok: false,
        error: `Archive binary data for "${args.fileNameOrId}" is not available. Please attach or re-import the archive file.`,
      };
    }
    const entryPath = String(args.entryPath ?? '').replace(/^\/+/, '');
    const buf = Buffer.from(target.rawBase64, 'base64');
    const inspected = await inspectArchiveOnServer(buf, target.name);
    if (inspected.status !== 'parsed') {
      return { ok: false, error: inspected.message || 'Archive extraction failed.' };
    }
    const match =
      inspected.entries.find((e) => !e.isDir && e.path === entryPath) ||
      inspected.entries.find((e) => !e.isDir && e.path.endsWith(entryPath));
    if (!match || !match.buffer) {
      return { ok: false, error: `Entry "${entryPath}" not found in "${target.name}".` };
    }
    const baseFilename = sanitizeArtifactFilename(match.path.split('/').pop() || 'extracted.bin');
    const stored = storeServerArtifact({
      name: baseFilename,
      buffer: match.buffer,
      source: 'archive_extract',
    });
    const { buffer: _b, ...publicMeta } = stored;
    emitEvent({ type: 'artifact_created', artifact: publicMeta });
    return {
      ok: true,
      artifact: publicMeta,
      textPreview: match.buffer.toString('utf8').slice(0, 12_000),
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}
