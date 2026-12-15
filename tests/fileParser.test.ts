import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  analyzeProjectPaths,
  buildFileTree,
  classifyFile,
  extractXmlText,
  inspectZipBuffer,
  parseImportedFile,
  parseRtfText,
  parseTarBuffer,
} from '../src/services/fileParser.ts';

test('classifies files accurately across document, code, data, image, archive, and unknown', () => {
  assert.equal(classifyFile('txt'), 'document');
  assert.equal(classifyFile('pdf'), 'document');
  assert.equal(classifyFile('ts'), 'code');
  assert.equal(classifyFile('kt'), 'code');
  assert.equal(classifyFile('json'), 'data');
  assert.equal(classifyFile('xlsx'), 'data');
  assert.equal(classifyFile('png', 'image/png'), 'image');
  assert.equal(classifyFile('zip'), 'archive');
  assert.equal(classifyFile('rar'), 'archive');
  assert.equal(classifyFile('bin'), 'unknown');
});

test('parses TXT and code files via parseImportedFile and detects language', async () => {
  const txtFile = new File(['Hello AetherNet\nLine 2'], 'notes.txt', { type: 'text/plain' });
  const parsedTxt = await parseImportedFile(txtFile);
  assert.equal(parsedTxt.parseStatus, 'parsed');
  assert.equal(parsedTxt.category, 'document');
  assert.match(parsedTxt.extractedText ?? '', /Hello AetherNet/);

  const tsFile = new File(['export const x: number = 42;'], 'math.ts', { type: 'text/typescript' });
  const parsedTs = await parseImportedFile(tsFile);
  assert.equal(parsedTs.parseStatus, 'parsed');
  assert.equal(parsedTs.category, 'code');
  assert.equal(parsedTs.projectAnalysis?.primaryLanguage, 'TypeScript');
});

test('parses RTF, ODT XML, and XLSX spreadsheets cleanly', async () => {
  const rtf = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}Hello\\par World\\u1605?}';
  const extractedRtf = parseRtfText(rtf);
  assert.match(extractedRtf, /Hello/);
  assert.match(extractedRtf, /Worldم/);

  const odtXml = '<office:body><text:p>First paragraph</text:p><text:p>Second &amp; final</text:p></office:body>';
  assert.equal(extractXmlText(odtXml), 'First paragraph\nSecond & final');

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Model', 'Tokens'],
    ['gemini-4-hydrogen', 1000],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const xlsxArray = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const xlsxFile = new File([xlsxArray], 'metrics.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const parsedXlsx = await parseImportedFile(xlsxFile);
  assert.equal(parsedXlsx.parseStatus, 'parsed');
  assert.match(parsedXlsx.extractedText ?? '', /gemini-4-hydrogen,1000/);
});

test('inspects ZIP project archive, builds tree, and detects language & config files', async () => {
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify({ name: 'sample-app', dependencies: { zustand: '^5.0.0' } }));
  zip.file('src/index.ts', 'console.log("hello");');
  zip.file('src/utils.ts', 'export const ok = true;');
  const buf = await zip.generateAsync({ type: 'arraybuffer' });

  const result = await inspectZipBuffer(buf, buf.byteLength);
  assert.equal(result.status, 'parsed');
  assert.equal(result.analysis.primaryLanguage, 'TypeScript');
  assert.ok(result.analysis.dependencyFiles.includes('package.json'));
  assert.ok(result.tree.some((n) => n.name === 'src' && n.type === 'directory'));
  assert.match(result.extractedText, /sample-app/);
});

test('blocks ZIP with path traversal (Zip Slip) security check', async () => {
  const zip = new JSZip();
  zip.file('../../etc/passwd', 'root:x:0:0');
  const buf = await zip.generateAsync({ type: 'arraybuffer' });
  const result = await inspectZipBuffer(buf, buf.byteLength);
  assert.equal(result.status, 'blocked_security');
  assert.match(result.message ?? '', /traversal/i);
});

test('blocks ZIP bomb exceeding compression ratio / uncompressed limits', async () => {
  const zip = new JSZip();
  // Create ~6.5MB of repetitive zero bytes that compresses to a few KB (ratio > 100:1)
  const payload = new Uint8Array(6_500_000);
  zip.file('bomb.txt', payload);
  const buf = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  const result = await inspectZipBuffer(buf, buf.byteLength);
  assert.equal(result.status, 'blocked_security');
  assert.match(result.message ?? '', /Zip Bomb/i);
});

test('handles unsupported binary formats (.doc) and corrupted archives (.rar) safely without crashing', async () => {
  const docFile = new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'legacy.doc');
  const parsedDoc = await parseImportedFile(docFile);
  assert.equal(parsedDoc.category, 'document');
  assert.equal(parsedDoc.parseStatus, 'unsupported');

  const badRar = new File([new Uint8Array([0x52, 0x61, 0x72, 0x21])], 'broken.rar');
  const parsedRar = await parseImportedFile(badRar);
  assert.equal(parsedRar.category, 'archive');
  assert.equal(parsedRar.parseStatus, 'error');
});

test('builds file tree and parses minimal TAR header entries', () => {
  const paths = analyzeProjectPaths([
    { path: 'android/app/build.gradle', isDir: false },
    { path: 'android/app/MainActivity.kt', isDir: false },
  ]);
  assert.equal(paths.primaryLanguage, 'Kotlin');
  assert.ok(paths.dependencyFiles.includes('android/app/build.gradle'));

  const tree = buildFileTree([
    { path: 'a/b.ts', isDir: false, sizeBytes: 120 },
    { path: 'a/c.ts', isDir: false, sizeBytes: 40 },
  ]);
  assert.equal(tree[0].name, 'a');
  assert.equal(tree[0].children?.length, 2);

  // Empty 1024-byte TAR EOF block
  const emptyTar = new Uint8Array(1024);
  assert.equal(parseTarBuffer(emptyTar).entries.length, 0);
});
