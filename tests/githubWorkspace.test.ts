import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createServerApp } from '../server.ts';
import { analyzeBuildLogs } from '../server/githubDiagnosis.ts';
import {
  consumeOAuthState,
  createOAuthState,
  deleteGitHubSession,
  getExpectedOrigin,
  getGitHubSession,
  isAllowedRequestOrigin,
  saveGitHubSession,
} from '../server/oauthHelpers.ts';
import {
  computeUnifiedDiff,
  parseWorkflowDispatchInputs,
} from '../src/services/github/services.ts';
import { extractUiBlocksFromMarkdown } from '../src/interactive/schemas/protocol.ts';

test('OAuth state & browser-binding nonce enforce CSRF protection and single-use consumption', () => {
  const first = createOAuthState();
  // Wrong nonce must fail and consume/invalidate the attempt against replay
  assert.equal(consumeOAuthState(first.state, 'wrong-nonce'), false);
  assert.equal(consumeOAuthState(first.state, first.nonce), false);

  const second = createOAuthState();
  // Missing state or nonce fails
  assert.equal(consumeOAuthState(undefined, second.nonce), false);
  // Valid pair passes once
  assert.equal(consumeOAuthState(second.state, second.nonce), true);
  // Replay must fail
  assert.equal(consumeOAuthState(second.state, second.nonce), false);
});

test('Origin checker validates allowed origins and rejects cross-site origins', () => {
  const prevAppUrl = process.env['APP_URL'];
  try {
    process.env['APP_URL'] = 'https://app.example.com';
    assert.equal(getExpectedOrigin(), 'https://app.example.com');
    assert.equal(isAllowedRequestOrigin('https://app.example.com', 'app.example.com', 'https'), true);
    assert.equal(isAllowedRequestOrigin('https://evil.example', 'app.example.com', 'https'), false);

    delete process.env['APP_URL'];
    assert.equal(isAllowedRequestOrigin('http://localhost:3000', 'localhost:3000', 'http'), true);
    assert.equal(isAllowedRequestOrigin('https://evil.example', 'localhost:3000', 'http'), false);
  } finally {
    if (prevAppUrl === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = prevAppUrl;
  }
});

test('GitHub session store keeps tokens server-side and deletes cleanly', () => {
  saveGitHubSession('sid-test-1', {
    accessToken: 'ghp_secret_test_value_never_exposed',
    authMethod: 'pat',
    scopes: ['repo', 'workflow'],
    username: 'tester',
  });
  const loaded = getGitHubSession('sid-test-1');
  assert.equal(loaded?.username, 'tester');
  assert.deepEqual(loaded?.scopes, ['repo', 'workflow']);
  deleteGitHubSession('sid-test-1');
  assert.equal(getGitHubSession('sid-test-1'), null);
});

test('GitHub server routes enforce authentication, input validation, and zero token leakage', async () => {
  const app = createServerApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Unauthenticated /api/github/auth/status
    const statusRes = await fetch(`${baseUrl}/api/github/auth/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { connected: boolean; accessToken?: string };
    assert.equal(statusJson.connected, false);
    assert.equal('accessToken' in statusJson, false);

    // 2. Reject empty PAT
    const emptyPat = await fetch(`${baseUrl}/api/github/auth/pat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: '' }),
    });
    assert.equal(emptyPat.status, 400);

    // 3. Reject cross-site Origin on REST proxy
    const csrfRes = await fetch(`${baseUrl}/api/github/rest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://attacker.example',
      },
      body: JSON.stringify({ path: '/user' }),
    });
    assert.equal(csrfRes.status, 403);

    // 4. Reject unauthenticated REST proxy and artifact download
    const unauthRest = await fetch(`${baseUrl}/api/github/rest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '/user' }),
    });
    assert.equal(unauthRest.status, 401);

    const unauthArtifact = await fetch(
      `${baseUrl}/api/github/artifacts/download?owner=octocat&repo=hello&artifactId=123`
    );
    assert.equal(unauthArtifact.status, 401);

    // 5. Diagnose endpoint detects Gradle / Vite / TypeScript / YAML issues
    const diagRes = await fetch(`${baseUrl}/api/github/diagnose-logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        logText: `
src/App.tsx(14,5): error TS2304: Cannot find name 'GithubPage'.
Error: [vite]: Rolldown failed to resolve import "react-is" from "/home/runner/work/app/node_modules/recharts/es6/util/ReactUtils.js".
FAILURE: Build failed with an exception.
* What went wrong:
Execution failed for task ':app:compileDebugKotlin'.
> Compilation error. See log for more details.
        `,
      }),
    });
    assert.equal(diagRes.status, 200);
    const diagJson = (await diagRes.json()) as {
      ok: boolean;
      issues: Array<{ category: string }>;
      errorLinesCount: number;
    };
    assert.equal(diagJson.ok, true);
    const cats = new Set(diagJson.issues.map((i) => i.category));
    assert.ok(cats.has('typescript'));
    assert.ok(cats.has('vite'));
    assert.ok(cats.has('gradle'));
    assert.ok(diagJson.errorLinesCount >= 3);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('analyzeBuildLogs covers Kotlin, signing, artifact path, and Java mismatch failures', () => {
  const res = analyzeBuildLogs(`
e: file:///android/app/src/main/java/ai/aethernet/app/MainActivity.kt:12:5 Unresolved reference: Foo
Keystore was tampered with, or password was incorrect
Warning: No files were found with the provided path: android/app/build/outputs/apk/release/*.apk
Unsupported class file major version 61
  `);
  const categories = new Set(res.issues.map((i) => i.category));
  assert.ok(categories.has('kotlin'));
  assert.ok(categories.has('signing'));
  assert.ok(categories.has('artifact'));
  assert.ok(categories.has('gradle'));
});

test('Workflow YAML workflow_dispatch input parser extracts typed inputs and options cleanly', () => {
  const yaml = `
name: Build Android APK
on:
  push:
    branches: [ main ]
  workflow_dispatch:
    inputs:
      build_type:
        description: Build variant
        required: true
        type: choice
        default: debug
        options:
          - debug
          - release
      run_tests:
        description: Run unit tests first
        type: boolean
        default: true
jobs:
  build:
    runs-on: ubuntu-latest
  `;
  const parsed = parseWorkflowDispatchInputs(yaml);
  assert.equal(parsed.supportsDispatch, true);
  assert.ok(parsed.triggers.includes('push'));
  assert.ok(parsed.triggers.includes('workflow_dispatch'));
  assert.equal(parsed.inputs.length, 2);
  assert.equal(parsed.inputs[0].name, 'build_type');
  assert.equal(parsed.inputs[0].type, 'choice');
  assert.deepEqual(parsed.inputs[0].options, ['debug', 'release']);
  assert.equal(parsed.inputs[1].name, 'run_tests');
  assert.equal(parsed.inputs[1].type, 'boolean');
});

test('Unified diff and interactive GitHub approval block sanitizer enforce confirmation guards', () => {
  const diff = computeUnifiedDiff('const a = 1;\n', 'const a = 2;\n', 'src/index.ts');
  assert.match(diff, /--- a\/src\/index\.ts/);
  assert.match(diff, /-const a = 1;/);
  assert.match(diff, /\+const a = 2;/);

  const md = `Proposed fix ready:\n\`\`\`aethernet-ui\n${JSON.stringify({
    type: 'button_group',
    buttons: [
      {
        label: 'Approve & Commit',
        variant: 'primary',
        action: {
          type: 'github_commit_patch',
          payload: {
            repoFullName: 'owner/repo',
            path: 'src/index.ts',
            branch: 'main',
            message: 'fix: update value',
            content: 'const a = 2;\n',
            expectedSha: 'abc1234',
          },
        },
      },
    ],
  })}\n\`\`\``;
  const { parsedBlocks } = extractUiBlocksFromMarkdown(md);
  assert.equal(parsedBlocks.length, 1);
  const bg = parsedBlocks[0];
  assert.equal(bg.type, 'button_group');
  if (bg.type === 'button_group') {
    assert.equal(bg.buttons[0].action.type, 'github_commit_patch');
    assert.equal(bg.buttons[0].action.requireConfirm, true);
    assert.equal(bg.buttons[0].action.githubPayload?.repoFullName, 'owner/repo');
    assert.equal(bg.buttons[0].action.githubPayload?.path, 'src/index.ts');
  }
});
