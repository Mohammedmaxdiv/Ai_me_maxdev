import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createServerApp } from '../server.ts';

test('Express server API routes enforce key validation and never leak server secrets', async () => {
  const app = createServerApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; geminiServerKeyAvailable: boolean };
    assert.equal(healthJson.ok, true);
    assert.equal(typeof healthJson.geminiServerKeyAvailable, 'boolean');
    assert.equal('GEMINI_API_KEY' in healthJson, false);

    const geminiTestRes = await fetch(`${baseUrl}/api/ai/gemini/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(geminiTestRes.status, 400);

    const geminiStreamRes = await fetch(`${baseUrl}/api/ai/gemini/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gemini-4-hydrogen', contents: [], useServerFallback: false }),
    });
    assert.equal(geminiStreamRes.status, 401);

    const grokStreamRes = await fetch(`${baseUrl}/api/ai/grok/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'grok-3', messages: [] }),
    });
    assert.equal(grokStreamRes.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('Server creates .7z, .docx, .xlsx, .pdf files, inspects & extracts archives, and enforces SSRF blocking', async () => {
  const { assertSafeExternalUrl } = await import('../server/webBrowserService.ts');

  // SSRF checks
  for (const blocked of [
    'http://127.0.0.1:3000/api/health',
    'http://localhost/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/secret',
    'http://192.168.1.1/',
    'file:///etc/passwd',
  ]) {
    await assert.rejects(() => assertSafeExternalUrl(blocked));
  }

  const app = createServerApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Create a .7z archive via /api/files/create
    const createArchiveRes = await fetch(`${baseUrl}/api/files/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'bundle.7z',
        archiveEntries: [
          { path: 'hello.txt', content: 'AetherNet 7z content' },
          { path: 'nested/data.json', content: '{"ok":true}' },
        ],
      }),
    });
    assert.equal(createArchiveRes.status, 200);
    const createdArchive = (await createArchiveRes.json()) as {
      ok: boolean;
      artifact: { id: string; name: string; downloadUrl: string };
    };
    assert.equal(createdArchive.ok, true);
    assert.equal(createdArchive.artifact.name, 'bundle.7z');

    // Download the generated .7z artifact and inspect it via /api/files/inspect
    const dl7zRes = await fetch(`${baseUrl}${createdArchive.artifact.downloadUrl}`);
    assert.equal(dl7zRes.status, 200);
    assert.match(dl7zRes.headers.get('content-disposition') ?? '', /bundle\.7z/);
    const buf7z = Buffer.from(await dl7zRes.arrayBuffer());
    const base647z = buf7z.toString('base64');

    const inspectRes = await fetch(`${baseUrl}/api/files/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'bundle.7z', base64: base647z }),
    });
    assert.equal(inspectRes.status, 200);
    const inspectJson = (await inspectRes.json()) as {
      status: string;
      extractedText: string;
    };
    assert.equal(inspectJson.status, 'parsed');
    assert.match(inspectJson.extractedText, /AetherNet 7z content/);

    // Extract single entry out of .7z
    const extractRes = await fetch(`${baseUrl}/api/files/extract-entry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'bundle.7z',
        base64: base647z,
        entryPath: 'nested/data.json',
      }),
    });
    assert.equal(extractRes.status, 200);
    const extractJson = (await extractRes.json()) as {
      ok: boolean;
      artifact: { downloadUrl: string; name: string };
    };
    assert.equal(extractJson.ok, true);
    assert.equal(extractJson.artifact.name, 'data.json');
    const extractedFileText = await (await fetch(`${baseUrl}${extractJson.artifact.downloadUrl}`)).text();
    assert.equal(extractedFileText, '{"ok":true}');

    // 2. Create .docx and .xlsx files
    const docxRes = await fetch(`${baseUrl}/api/files/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'report.docx', content: '# تقرير\nمرحباً بالعالم', title: 'تقرير' }),
    });
    assert.equal(docxRes.status, 200);
    const docxJson = (await docxRes.json()) as { ok: boolean; artifact: { sizeBytes: number } };
    assert.equal(docxJson.ok, true);
    assert.ok(docxJson.artifact.sizeBytes > 1000);

    const xlsxRes = await fetch(`${baseUrl}/api/files/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'sheet.xlsx',
        content: JSON.stringify([{ Name: 'Alpha', Score: 99 }]),
      }),
    });
    assert.equal(xlsxRes.status, 200);
    const xlsxJson = (await xlsxRes.json()) as { ok: boolean; artifact: { sizeBytes: number } };
    assert.equal(xlsxJson.ok, true);
    assert.ok(xlsxJson.artifact.sizeBytes > 1000);

    // 3. Create & inspect .tar.gz, .tar.bz2, .tar.xz archives and .pdf
    for (const archName of ['bundle.tar.gz', 'bundle.tar.bz2', 'bundle.tar.xz']) {
      const archRes = await fetch(`${baseUrl}/api/files/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: archName,
          archiveEntries: [
            { path: 'notes.txt', content: `Hello ${archName}` },
            { path: 'sub/meta.json', content: '{"format":"compressed"}' },
          ],
        }),
      });
      assert.equal(archRes.status, 200);
      const archJson = (await archRes.json()) as { ok: boolean; artifact: { downloadUrl: string } };
      assert.equal(archJson.ok, true);
      const archBuf = Buffer.from(await (await fetch(`${baseUrl}${archJson.artifact.downloadUrl}`)).arrayBuffer());
      const inspRes = await fetch(`${baseUrl}/api/files/inspect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: archName, base64: archBuf.toString('base64') }),
      });
      assert.equal(inspRes.status, 200);
      const inspJson = (await inspRes.json()) as { status: string; extractedText: string };
      assert.equal(inspJson.status, 'parsed');
      assert.match(inspJson.extractedText, new RegExp(`Hello ${archName.replace(/\./g, '\\.')}`));
    }

    const pdfRes = await fetch(`${baseUrl}/api/files/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'doc.pdf', content: 'مرحباً AetherNet PDF', title: 'Document' }),
    });
    assert.equal(pdfRes.status, 200);
    const pdfJson = (await pdfRes.json()) as { ok: boolean; artifact: { sizeBytes: number } };
    assert.equal(pdfJson.ok, true);
    assert.ok(pdfJson.artifact.sizeBytes > 800);
  } finally {
    const { closeSharedChromiumBrowser } = await import('../server/webBrowserService.ts');
    await closeSharedChromiumBrowser();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

