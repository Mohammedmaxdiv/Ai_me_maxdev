import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import {
  AETHER_TOOLS_SYSTEM_GUIDANCE,
  AETHER_TOOL_DECLARATIONS,
  executeAetherTool,
  formatToolHumanLabel,
  type ClientFileContextItem,
} from './server/aiTools.ts';
import type { GitHubAgentContext } from './server/githubAiTools.ts';
import { createGeneratedFileBuffer, inspectArchiveOnServer } from './server/archiveService.ts';
import { getServerArtifact, sanitizeArtifactFilename, storeServerArtifact } from './server/artifactStore.ts';
import { registerGitHubRoutes } from './server/githubServerRoutes.ts';
import { GH_SESSION_COOKIE_NAME } from './server/oauthHelpers.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function extractErrorStatusAndMessage(err: unknown): { status: number; message: string } {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; statusCode?: number; message?: string };
    const status = anyErr.status ?? anyErr.statusCode ?? 500;
    const message = anyErr.message ?? 'Upstream provider error';
    return { status, message };
  }
  return { status: 500, message: String(err || 'Unknown error') };
}

function classifyServerError(status: number, message: string): string {
  const lower = message.toLowerCase();
  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return 'QUOTA_EXCEEDED';
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized')
  ) {
    return 'INVALID_KEY';
  }
  if (status === 400 || status === 404 || status === 422) {
    return 'BAD_REQUEST';
  }
  return 'PROVIDER_ERROR';
}

function writeSse(res: Response, payload: Record<string, unknown>) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export function createServerApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '45mb' }));
  app.use(cookieParser());
  registerGitHubRoutes(app);

  let localOpenAiServerConfig = {
    enabled: false,
    allowLan: false,
    apiKey: '',
    activeModelId: 'local-gguf-active',
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiServerKeyAvailable: Boolean(process.env.GEMINI_API_KEY),
      localOpenAiServerEnabled: localOpenAiServerConfig.enabled,
    });
  });

  const isAllowedHuggingFaceUrl = (rawUrl: string): URL | null => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase();
      const allowed =
        host === 'huggingface.co' ||
        host === 'hf.co' ||
        host.endsWith('.huggingface.co') ||
        host.endsWith('.hf.co');
      return allowed ? parsed : null;
    } catch {
      return null;
    }
  };

  const isAllowedHuggingFaceRedirectUrl = (rawUrl: string): URL | null => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (
        !host ||
        host === 'localhost' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host.startsWith('fe80:') ||
        host.startsWith('fc') ||
        host.startsWith('fd')
      ) {
        return null;
      }
      const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
      if (ipv4) {
        const [, a, b] = ipv4.map(Number);
        if (
          a === 10 ||
          a === 127 ||
          a === 0 ||
          (a === 169 && b === 254) ||
          (a === 172 && b >= 16 && b <= 31) ||
          (a === 192 && b === 168) ||
          (a === 100 && b >= 64 && b <= 127)
        ) {
          return null;
        }
      }
      return parsed;
    } catch {
      return null;
    }
  };

  app.get('/api/hf/search', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const params = new URLSearchParams({
        filter: 'gguf',
        sort: 'downloads',
        direction: '-1',
        limit: '20',
      });
      if (q) params.set('search', q);
      const upstream = await fetch(`https://huggingface.co/api/models?${params.toString()}`, {
        headers: { 'User-Agent': 'AetherNet-AI/1.0' },
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Hugging Face search HTTP ${upstream.status}` });
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Hugging Face search proxy failed',
      });
    }
  });

  app.get('/api/hf/tree', async (req: Request, res: Response) => {
    try {
      const rawRepo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
      const cleanRepo = rawRepo.replace(/^https?:\/\/huggingface\.co\//, '').replace(/\/+$/, '');
      if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleanRepo)) {
        res.status(400).json({ error: 'Invalid Hugging Face repository identifier.' });
        return;
      }
      const upstream = await fetch(`https://huggingface.co/api/models/${cleanRepo}/tree/main`, {
        headers: { 'User-Agent': 'AetherNet-AI/1.0' },
      });
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Hugging Face tree HTTP ${upstream.status}` });
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Hugging Face tree proxy failed',
      });
    }
  });

  app.all('/api/hf/download/:fileName', async (req: Request, res: Response) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const targetUrl = isAllowedHuggingFaceUrl(rawUrl);
    if (!targetUrl) {
      res.status(400).json({ error: 'Invalid or non-HuggingFace model download URL.' });
      return;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    try {
      const forwardHeaders: Record<string, string> = {
        'User-Agent': 'AetherNet-AI/1.0',
      };
      const rangeHeader = req.header('Range');
      if (rangeHeader) {
        forwardHeaders.Range = rangeHeader;
      }

      const upstream = await fetch(targetUrl.toString(), {
        method: req.method,
        headers: forwardHeaders,
        redirect: 'follow',
        signal: abortController.signal,
      });

      const finalParsed = isAllowedHuggingFaceRedirectUrl(upstream.url || targetUrl.toString());
      if (!finalParsed) {
        res.status(403).json({ error: 'Redirect target blocked due to unsafe host or non-HTTPS scheme.' });
        return;
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader('Cache-Control', 'no-store');

      if (req.method === 'HEAD' || !upstream.body) {
        res.end();
        return;
      }

      const { Readable } = await import('stream');
      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502);
        res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (abortController.signal.aborted) {
        res.end();
        return;
      }
      if (!res.headersSent) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Hugging Face download proxy failed',
        });
      } else {
        res.end();
      }
    }
  });

  app.post('/api/local-server/config', (req: Request, res: Response) => {
    const body = req.body as Partial<typeof localOpenAiServerConfig>;
    localOpenAiServerConfig = {
      enabled: Boolean(body.enabled),
      allowLan: Boolean(body.allowLan),
      apiKey: typeof body.apiKey === 'string' ? body.apiKey.trim() : localOpenAiServerConfig.apiKey,
      activeModelId: typeof body.activeModelId === 'string' && body.activeModelId.trim()
        ? body.activeModelId.trim()
        : localOpenAiServerConfig.activeModelId,
    };
    res.json({ ok: true, config: { enabled: localOpenAiServerConfig.enabled, allowLan: localOpenAiServerConfig.allowLan, hasApiKey: Boolean(localOpenAiServerConfig.apiKey), activeModelId: localOpenAiServerConfig.activeModelId } });
  });

  app.get('/v1/models', (req: Request, res: Response) => {
    if (!localOpenAiServerConfig.enabled) {
      res.status(503).json({ error: { message: 'AetherNet Local API Server is disabled in Settings.', type: 'service_unavailable' } });
      return;
    }
    if (localOpenAiServerConfig.apiKey) {
      const auth = req.header('Authorization') || '';
      if (auth !== `Bearer ${localOpenAiServerConfig.apiKey}`) {
        res.status(401).json({ error: { message: 'Unauthorized API key.', type: 'invalid_request_error' } });
        return;
      }
    }
    res.json({
      object: 'list',
      data: [
        {
          id: localOpenAiServerConfig.activeModelId,
          object: 'model',
          created: Math.floor(Date.now() / 1000),
          owned_by: 'aethernet-local-llama',
        },
      ],
    });
  });

  app.post('/v1/chat/completions', async (req: Request, res: Response) => {
    if (!localOpenAiServerConfig.enabled) {
      res.status(503).json({ error: { message: 'AetherNet Local API Server is disabled. Enable it in Settings.', type: 'service_unavailable' } });
      return;
    }
    if (localOpenAiServerConfig.apiKey) {
      const auth = req.header('Authorization') || '';
      if (auth !== `Bearer ${localOpenAiServerConfig.apiKey}`) {
        res.status(401).json({ error: { message: 'Invalid Bearer API key.', type: 'invalid_request_error' } });
        return;
      }
    }
    const { clusterHub } = await import('./server/clusterHub.ts');
    const state = clusterHub.getPublicState();
    const onlineNodes = state.nodes.filter((n) => n.authenticated && n.state !== 'offline');
    const readyNodes = onlineNodes.filter((n) => n.consentGranted);
    const targetNode =
      readyNodes.find((n) => n.loadedModelId) ||
      onlineNodes.find((n) => n.loadedModelId) ||
      readyNodes[0] ||
      onlineNodes.find((n) => n.role === 'coordinator');

    const body = req.body as {
      model?: string;
      messages?: Array<{ role: string; content: string }>;
      max_tokens?: number;
    };
    const prompt = (body.messages ?? [])
      .map((m) => `${m.role}: ${typeof m.content === 'string' ? m.content : ''}`)
      .join('\n');

    if (!targetNode) {
      res.status(503).json({ error: { message: 'No connected device has an active model or worker session ready.', type: 'service_unavailable' } });
      return;
    }

    try {
      const task = clusterHub.dispatchTask({
        targetNodeId: targetNode.nodeId,
        kind: 'llama_chunk_eval',
        title: 'Local OpenAI /v1/chat/completions',
        payload: {
          source: 'local_openai_api',
          fileName: 'openai-api',
          messages: body.messages ?? [],
          chunkText: prompt.slice(0, 6000),
          question: body.messages?.[body.messages.length - 1]?.content || prompt,
          maxTokens: body.max_tokens ?? 256,
        },
      });

      const started = Date.now();
      const poll = (): Promise<{ ok: boolean; text?: string; error?: string }> =>
        new Promise((resolve) => {
          const check = () => {
            const latest = clusterHub.getPublicState().tasks.find((t) => t.taskId === task.taskId);
            if (latest && (latest.status === 'completed' || latest.status === 'failed' || latest.status === 'cancelled')) {
              resolve({
                ok: latest.status === 'completed',
                text: latest.resultSummary,
                error: latest.error,
              });
              return;
            }
            if (Date.now() - started > 30_000) {
              resolve({ ok: false, error: 'Timed out waiting for local llama.cpp worker response.' });
              return;
            }
            setTimeout(check, 200);
          };
          check();
        });

      const result = await poll();
      if (!result.ok) {
        res.status(500).json({ error: { message: result.error || 'Local model execution failed.' } });
        return;
      }

      res.json({
        id: `chatcmpl-${task.taskId}`,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: body.model || localOpenAiServerConfig.activeModelId,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: result.text || '' },
            finish_reason: 'stop',
          },
        ],
      });
    } catch (err) {
      res.status(500).json({
        error: { message: err instanceof Error ? err.message : 'OpenAI local dispatch error' },
      });
    }
  });

  app.get('/api/artifacts/:id', (req: Request, res: Response) => {
    const artifact = getServerArtifact(String(req.params.id ?? ''));
    if (!artifact) {
      res.status(404).json({ error: 'Artifact not found or expired.' });
      return;
    }
    const safeName = sanitizeArtifactFilename(artifact.name);
    res.setHeader('Content-Type', artifact.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName.replace(/"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(artifact.buffer);
  });

  app.post('/api/files/inspect', async (req: Request, res: Response) => {
    try {
      const { filename, base64, entryPath } = req.body as {
        filename?: string;
        base64?: string;
        entryPath?: string;
      };
      if (!filename || !base64) {
        res.status(400).json({ status: 'error', message: 'filename and base64 are required.' });
        return;
      }
      const buffer = Buffer.from(base64, 'base64');
      const inspected = await inspectArchiveOnServer(buffer, filename);

      if (entryPath) {
        const cleanEntry = entryPath.replace(/^\/+/, '');
        const match =
          inspected.entries.find((e) => !e.isDir && e.path === cleanEntry) ||
          inspected.entries.find((e) => !e.isDir && e.path.endsWith(cleanEntry));
        if (!match || !match.buffer) {
          res.status(404).json({ ok: false, error: `Entry "${entryPath}" not found.` });
          return;
        }
        res.json({
          ok: true,
          entryPath: match.path,
          sizeBytes: match.sizeBytes,
          base64: match.buffer.toString('base64'),
          textPreview: match.buffer.toString('utf8').slice(0, 60_000),
        });
        return;
      }

      res.json({
        status: inspected.status,
        message: inspected.message,
        tree: inspected.tree,
        analysis: inspected.analysis,
        extractedText: inspected.extractedText,
      });
    } catch (err) {
      res.status(500).json({
        status: 'error',
        message: err instanceof Error ? err.message : 'Inspection failed',
      });
    }
  });

  app.post('/api/files/extract-entry', async (req: Request, res: Response) => {
    try {
      const { filename, base64, entryPath } = req.body as {
        filename?: string;
        base64?: string;
        entryPath?: string;
      };
      if (!filename || !base64 || !entryPath) {
        res.status(400).json({ ok: false, error: 'filename, base64, and entryPath are required.' });
        return;
      }
      const buffer = Buffer.from(base64, 'base64');
      const inspected = await inspectArchiveOnServer(buffer, filename);
      if (inspected.status !== 'parsed') {
        res.status(400).json({ ok: false, error: inspected.message || 'Archive extraction failed.' });
        return;
      }
      const cleanEntry = entryPath.replace(/^\/+/, '');
      const match =
        inspected.entries.find((e) => !e.isDir && e.path === cleanEntry) ||
        inspected.entries.find((e) => !e.isDir && e.path.endsWith(cleanEntry));
      if (!match || !match.buffer) {
        res.status(404).json({ ok: false, error: `Entry "${entryPath}" not found.` });
        return;
      }
      const outName = sanitizeArtifactFilename(match.path.split('/').pop() || 'extracted.bin');
      const stored = storeServerArtifact({
        name: outName,
        buffer: match.buffer,
        source: 'archive_extract',
      });
      const { buffer: _b, ...publicMeta } = stored;
      res.json({ ok: true, artifact: publicMeta });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to extract entry.',
      });
    }
  });

  app.post('/api/files/create', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        filename?: string;
        content?: string;
        base64Content?: string;
        format?: string;
        title?: string;
        archiveEntries?: { path: string; content?: string; base64Content?: string }[];
      };
      if (!body.filename) {
        res.status(400).json({ ok: false, error: 'filename is required.' });
        return;
      }
      const generated = await createGeneratedFileBuffer({
        filename: body.filename,
        content: body.content,
        base64Content: body.base64Content,
        format: body.format,
        title: body.title,
        archiveEntries: body.archiveEntries,
      });
      const stored = storeServerArtifact({
        name: generated.filename,
        buffer: generated.buffer,
        mimeType: generated.mimeType,
        source: 'ai_created',
      });
      const { buffer: _b, ...publicMeta } = stored;
      res.json({ ok: true, artifact: publicMeta });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'File creation failed.',
      });
    }
  });

  app.post('/api/ai/gemini/test', async (req: Request, res: Response) => {
    const headerKey = req.header('X-Provider-Api-Key')?.trim();
    if (!headerKey) {
      res.status(400).json({ valid: false, status: 'invalid', message: 'API key is required.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: headerKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      await ai.models.list({ config: { pageSize: 1 } });
      res.json({ valid: true, status: 'valid', message: 'Connected to Gemini API.' });
    } catch (err) {
      const { status, message } = extractErrorStatusAndMessage(err);
      const kind = classifyServerError(status, message);
      if (kind === 'QUOTA_EXCEEDED') {
        res.json({ valid: false, status: 'quota_exceeded', message });
        return;
      }
      if (kind === 'INVALID_KEY') {
        res.json({ valid: false, status: 'invalid', message });
        return;
      }
      res.json({ valid: false, status: 'error', message });
    }
  });

  app.post('/api/ai/gemini/stream', async (req: Request, res: Response) => {
    const headerKey = req.header('X-Provider-Api-Key')?.trim();
    const githubSessionId = req.cookies?.[GH_SESSION_COOKIE_NAME] as string | undefined;
    const {
      model,
      contents,
      systemInstruction,
      useServerFallback,
      includeThoughts,
      enableTools,
      savedFilesContext,
      githubContext,
    } = req.body as {
      model?: string;
      contents?: unknown;
      systemInstruction?: string;
      useServerFallback?: boolean;
      includeThoughts?: boolean;
      enableTools?: boolean;
      savedFilesContext?: ClientFileContextItem[];
      githubContext?: GitHubAgentContext;
    };

    const resolvedKey = headerKey || (useServerFallback ? process.env.GEMINI_API_KEY : undefined);
    if (!resolvedKey) {
      res.status(401).json({
        error: 'No Gemini API key provided.',
        errorCode: 'INVALID_KEY',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(': connected\n\n');

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const ai = new GoogleGenAI({
        apiKey: resolvedKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const targetModel = model || 'gemini-4-hydrogen';
      const toolsEnabled = enableTools !== false;
      const savedFiles = Array.isArray(savedFilesContext) ? savedFilesContext : [];

      const config: Record<string, unknown> = {};
      const ghCtxLine = githubContext?.selectedRepo
        ? `Active GitHub Workspace Context: repo="${githubContext.selectedRepo}", branch="${githubContext.selectedBranch || 'default'}"${githubContext.selectedWorkflowId ? `, workflowId=${githubContext.selectedWorkflowId}` : ''}${githubContext.selectedRunId ? `, runId=${githubContext.selectedRunId}` : ''}.`
        : '';
      const combinedSystem = [
        systemInstruction,
        toolsEnabled ? AETHER_TOOLS_SYSTEM_GUIDANCE : '',
        ghCtxLine,
      ]
        .filter(Boolean)
        .join('\n\n');
      if (combinedSystem) config.systemInstruction = combinedSystem;

      if (toolsEnabled) {
        config.tools = [{ functionDeclarations: AETHER_TOOL_DECLARATIONS }];
      }

      if (targetModel.startsWith('gemini-4') || targetModel.startsWith('gemini-3')) {
        const thinkingCfg: Record<string, unknown> = {
          includeThoughts: includeThoughts !== false,
        };
        if (targetModel === 'gemini-4-hydrogen') {
          thinkingCfg.thinkingLevel =
            includeThoughts !== false ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
        } else if (targetModel === 'gemini-3.5-flash-lite') {
          thinkingCfg.thinkingLevel =
            includeThoughts !== false ? ThinkingLevel.MEDIUM : ThinkingLevel.MINIMAL;
        }
        config.thinkingConfig = thinkingCfg;
      }

      const conversationContents = Array.isArray(contents) ? [...contents] : [contents];
      const MAX_TOOL_ROUNDS = 10;

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        if (abortController.signal.aborted) break;

        const stream = await ai.models.generateContentStream({
          model: targetModel,
          contents: conversationContents as Parameters<typeof ai.models.generateContentStream>[0]['contents'],
          config: Object.keys(config).length > 0 ? config : undefined,
        });

        const turnModelParts: unknown[] = [];
        const pendingCalls: Array<{ id?: string; name: string; args?: Record<string, unknown> }> = [];

        for await (const chunk of stream) {
          if (abortController.signal.aborted) break;
          const c = chunk as GenerateContentResponse;
          const parts = c.candidates?.[0]?.content?.parts;
          if (Array.isArray(parts) && parts.length > 0) {
            for (const part of parts) {
              turnModelParts.push(part);
              const fc = (part as { functionCall?: { id?: string; name?: string; args?: Record<string, unknown> } }).functionCall;
              if (fc?.name) {
                pendingCalls.push({
                  id: fc.id,
                  name: fc.name,
                  args: (fc.args ?? {}) as Record<string, unknown>,
                });
                continue;
              }
              if (!part.text) continue;
              const isThought = Boolean((part as { thought?: boolean }).thought);
              writeSse(res, {
                type: isThought ? 'thought_delta' : 'delta',
                text: part.text,
              });
            }
          } else if (c.text) {
            writeSse(res, { type: 'delta', text: c.text });
          }
        }

        if (abortController.signal.aborted || pendingCalls.length === 0 || !toolsEnabled) {
          break;
        }

        // Execute all requested tool calls for this round and feed functionResponse back
        const responseParts: unknown[] = [];
        for (const call of pendingCalls) {
          if (abortController.signal.aborted) break;
          const callId = call.id || `${call.name}_${Date.now()}`;
          const human = formatToolHumanLabel(call.name, call.args ?? {});
          writeSse(res, {
            type: 'tool_start',
            toolCallId: callId,
            toolName: call.name,
            toolLabel: human.label,
            toolDetail: human.detail,
            toolStatus: 'running',
          });

          try {
            const toolResult = await executeAetherTool({
              name: call.name,
              args: call.args ?? {},
              savedFiles,
              githubSessionId,
              githubContext,
              emitEvent: (evt) => writeSse(res, evt as unknown as Record<string, unknown>),
            });
            writeSse(res, {
              type: 'tool_end',
              toolCallId: callId,
              toolName: call.name,
              toolLabel: human.label,
              toolDetail: human.detail,
              toolStatus: 'completed',
            });
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: toolResult,
              },
            });
          } catch (toolErr) {
            const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            writeSse(res, {
              type: 'tool_end',
              toolCallId: callId,
              toolName: call.name,
              toolLabel: human.label,
              toolDetail: errMsg,
              toolStatus: 'error',
            });
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: call.name,
                response: { ok: false, error: errMsg },
              },
            });
          }
        }

        conversationContents.push({ role: 'model', parts: turnModelParts });
        conversationContents.push({ role: 'user', parts: responseParts });
      }

      if (!abortController.signal.aborted) {
        writeSse(res, { type: 'done' });
      }
      res.end();
    } catch (err) {
      if (abortController.signal.aborted) {
        res.end();
        return;
      }
      const { status, message } = extractErrorStatusAndMessage(err);
      const errorCode = classifyServerError(status, message);
      writeSse(res, { type: 'error', error: message, errorCode });
      res.end();
    }
  });

  app.post('/api/ai/grok/test', async (req: Request, res: Response) => {
    const headerKey = req.header('X-Provider-Api-Key')?.trim();
    if (!headerKey) {
      res.status(400).json({ valid: false, status: 'invalid', message: 'API key is required.' });
      return;
    }

    try {
      const upstream = await fetch('https://api.x.ai/v1/models', {
        headers: { Authorization: `Bearer ${headerKey}` },
      });
      if (upstream.ok) {
        res.json({ valid: true, status: 'valid', message: 'Connected to xAI Grok API.' });
        return;
      }
      const errText = await upstream.text();
      const kind = classifyServerError(upstream.status, errText);
      if (kind === 'QUOTA_EXCEEDED') {
        res.json({ valid: false, status: 'quota_exceeded', message: errText || 'Quota exceeded' });
        return;
      }
      if (kind === 'INVALID_KEY') {
        res.json({ valid: false, status: 'invalid', message: errText || 'Invalid xAI key' });
        return;
      }
      res.json({ valid: false, status: 'error', message: errText || `HTTP ${upstream.status}` });
    } catch (err) {
      res.json({
        valid: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Network error',
      });
    }
  });

  app.post('/api/ai/grok/stream', async (req: Request, res: Response) => {
    const headerKey = req.header('X-Provider-Api-Key')?.trim();
    if (!headerKey) {
      res.status(401).json({ error: 'No Grok API key provided.', errorCode: 'INVALID_KEY' });
      return;
    }

    const { model, messages } = req.body as { model?: string; messages?: unknown[] };

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(': connected\n\n');

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const upstream = await fetch('https://api.x.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${headerKey}`,
        },
        body: JSON.stringify({
          model: model || 'grok-4',
          messages: messages ?? [],
          stream: true,
        }),
        signal: abortController.signal,
      });

      if (!upstream.ok) {
        const errText = await upstream.text();
        const errorCode = classifyServerError(upstream.status, errText);
        writeSse(res, { type: 'error', error: errText || `HTTP ${upstream.status}`, errorCode });
        res.end();
        return;
      }

      const reader = upstream.body?.getReader();
      if (reader) {
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              const deltaObj = parsed?.choices?.[0]?.delta;
              if (deltaObj?.reasoning_content) {
                writeSse(res, { type: 'thought_delta', text: deltaObj.reasoning_content });
              }
              if (deltaObj?.content) {
                writeSse(res, { type: 'delta', text: deltaObj.content });
              }
            } catch {
              // Ignore partial JSON chunk
            }
          }
        }
      }

      writeSse(res, { type: 'done' });
      res.end();
    } catch (err) {
      if (abortController.signal.aborted) {
        res.end();
        return;
      }
      const { status, message } = extractErrorStatusAndMessage(err);
      writeSse(res, {
        type: 'error',
        error: message,
        errorCode: classifyServerError(status, message),
      });
      res.end();
    }
  });

  return app;
}

async function startServer() {
  const app = createServerApp();
  const http = await import('http');
  const server = http.createServer(app);

  const { clusterHub } = await import('./server/clusterHub.ts');
  clusterHub.attachToHttpServer(server, PORT);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AetherNet AI server listening on http://0.0.0.0:${PORT}`);
  });
}

// Start server only when executed directly (allows tests to import createServerApp cleanly)
const isDirectRun = process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  void startServer();
}
