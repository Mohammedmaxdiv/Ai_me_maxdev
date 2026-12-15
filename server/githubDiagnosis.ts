export interface DiagnosedIssue {
  id: string;
  category:
    | 'gradle'
    | 'kotlin'
    | 'typescript'
    | 'vite'
    | 'npm'
    | 'github_actions_yaml'
    | 'permissions'
    | 'signing'
    | 'artifact'
    | 'test'
    | 'unknown';
  title: string;
  location: string;
  logExcerpt: string;
  rootCause: string;
  confidence: 'high' | 'medium' | 'low';
  suggestedSolution: string;
  filesAffected: string[];
  riskAssessment: 'low' | 'medium' | 'high';
}

interface PatternRule {
  category: DiagnosedIssue['category'];
  regex: RegExp;
  title: string;
  rootCause: (match: RegExpMatchArray) => string;
  suggestedSolution: (match: RegExpMatchArray) => string;
  confidence: DiagnosedIssue['confidence'];
  riskAssessment: DiagnosedIssue['riskAssessment'];
}

const DIAGNOSTIC_RULES: PatternRule[] = [
  {
    category: 'vite',
    regex: /Failed to resolve import ["']([^"']+)["'] from ["']([^"']+)["']/i,
    title: 'Missing Import / Dependency in Vite Build',
    rootCause: (m) => `Module or package "${m[1]}" imported by "${m[2]}" could not be resolved during Vite bundling.`,
    suggestedSolution: (m) =>
      `Install "${m[1]}" in package.json (if it is an external dependency) or verify the relative/alias import path inside ${m[2]}.`,
    confidence: 'high',
    riskAssessment: 'low',
  },
  {
    category: 'vite',
    regex: /\[vite\]: Rolldown failed to resolve import ["']([^"']+)["'] from ["']([^"']+)["']/i,
    title: 'Transitive Peer/Sub-Dependency Resolution Failure',
    rootCause: (m) => `Bundler could not resolve "${m[1]}" referenced from "${m[2]}".`,
    suggestedSolution: (m) => `Add "${m[1]}" to package.json dependencies and re-run npm install / vite build.`,
    confidence: 'high',
    riskAssessment: 'low',
  },
  {
    category: 'typescript',
    regex: /([^\s:]+\.tsx?)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)/i,
    title: 'TypeScript Compilation Error',
    rootCause: (m) => `TypeScript error ${m[4]} at ${m[1]}:${m[2]}:${m[3]} — ${m[5]}`,
    suggestedSolution: (m) => `Inspect ${m[1]} around line ${m[2]} and fix the type mismatch or missing symbol reported by ${m[4]}.`,
    confidence: 'high',
    riskAssessment: 'low',
  },
  {
    category: 'kotlin',
    regex: /e:\s+file:\/\/\/([^\s:]+):(\d+):(\d+)\s+(.+)/i,
    title: 'Kotlin Compilation Error',
    rootCause: (m) => `Kotlin compiler error at ${m[1]}:${m[2]}:${m[3]} — ${m[4]}`,
    suggestedSolution: (m) => `Open ${m[1]} at line ${m[2]} and resolve the Kotlin syntax, import, or type error.`,
    confidence: 'high',
    riskAssessment: 'medium',
  },
  {
    category: 'gradle',
    regex: /Could not resolve\s+([^\s.]+(?:\.[^\s:]+)*:[^\s:]+(?::[^\s]+)?)/i,
    title: 'Gradle Dependency Resolution Failure',
    rootCause: (m) => `Gradle failed to download or resolve artifact "${m[1]}".`,
    suggestedSolution: () => 'Check repositories (google(), mavenCentral()) in build.gradle / settings.gradle and verify the artifact version exists.',
    confidence: 'high',
    riskAssessment: 'medium',
  },
  {
    category: 'gradle',
    regex: /Execution failed for task ['"]([^'"]+)['"][\s\S]{0,200}?>\s*(.+)/i,
    title: 'Android Gradle Task Failure',
    rootCause: (m) => `Gradle task "${m[1]}" failed: ${m[2].trim()}`,
    suggestedSolution: (m) => `Review the failing Gradle task "${m[1]}" configuration and stacktrace lines right before the FAILURE summary.`,
    confidence: 'high',
    riskAssessment: 'medium',
  },
  {
    category: 'gradle',
    regex: /JAVA_HOME is not set|Unsupported class file major version (\d+)/i,
    title: 'Java / JDK Environment Mismatch',
    rootCause: (m) => m[1] ? `Incompatible JDK class version (${m[1]}) for Gradle / Android Gradle Plugin.` : 'JAVA_HOME environment variable is missing or invalid.',
    suggestedSolution: () => 'Ensure actions/setup-java@v4 configures Java 17 (Temurin) before running ./gradlew.',
    confidence: 'high',
    riskAssessment: 'low',
  },
  {
    category: 'signing',
    regex: /Keystore was tampered with|Keystore file ['"]?([^'"\s]+)['"]? not found for signing config/i,
    title: 'Android Build Signing Configuration Error',
    rootCause: (m) => m[1] ? `Missing keystore file "${m[1]}" during release signing.` : 'Invalid keystore password or tampered keystore.',
    suggestedSolution: () => 'Verify signingConfigs in android/app/build.gradle and GitHub Secrets for keystore credentials, or build debug APK (assembleDebug).',
    confidence: 'high',
    riskAssessment: 'high',
  },
  {
    category: 'npm',
    regex: /npm error ERESOLVE|unable to resolve dependency tree/i,
    title: 'npm Dependency Tree / Peer Conflict',
    rootCause: () => 'npm encountered conflicting peer dependency constraints.',
    suggestedSolution: () => 'Use `npm install --legacy-peer-deps` in the workflow or align conflicting package versions in package.json.',
    confidence: 'high',
    riskAssessment: 'low',
  },
  {
    category: 'artifact',
    regex: /No files were found with the provided path:\s*([^\n]+)/i,
    title: 'GitHub Actions Artifact Upload Path Missing',
    rootCause: (m) => `actions/upload-artifact could not find any output files matching "${m[1].trim()}".`,
    suggestedSolution: (m) => `Verify the previous build step actually generates output at "${m[1].trim()}" before upload-artifact runs.`,
    confidence: 'high',
    riskAssessment: 'low',
  },
  {
    category: 'permissions',
    regex: /Resource not accessible by integration|HttpError:\s*403|Permission denied/i,
    title: 'GitHub Token / Runner Permission Error',
    rootCause: () => 'The workflow GITHUB_TOKEN or OAuth token lacks required permissions for the requested action.',
    suggestedSolution: () => 'Check workflow `permissions:` block in YAML or verify OAuth/PAT scopes include `repo` and `workflow`.',
    confidence: 'high',
    riskAssessment: 'medium',
  },
  {
    category: 'github_actions_yaml',
    regex: /Invalid workflow file|Unrecognized named-value|Error when evaluating ['"]\$\{\{/i,
    title: 'GitHub Actions Workflow YAML Syntax / Expression Error',
    rootCause: () => 'Invalid YAML structure or expression syntax in `.github/workflows/*.yml`.',
    suggestedSolution: () => 'Validate workflow triggers, indentation, and `${{ ... }}` expressions in `.github/workflows/`.',
    confidence: 'high',
    riskAssessment: 'low',
  },
  {
    category: 'test',
    regex: /not ok \d+\s+-\s+(.+)|FAIL\s+([^\s]+\.test\.[tj]sx?)/i,
    title: 'Automated Test Failure',
    rootCause: (m) => `Test suite failure: ${(m[1] || m[2] || 'See failing test output').trim()}`,
    suggestedSolution: () => 'Inspect the failing test assertion and fix either the implementation or outdated test expectation.',
    confidence: 'medium',
    riskAssessment: 'low',
  },
];

function extractFilePathsFromSnippet(text: string): string[] {
  const matches = text.match(/(?:src|server|android|app|\.github)[\\/][A-Za-z0-9_.\-/\\]+/g) || [];
  return Array.from(new Set(matches.map((p) => p.replace(/\\/g, '/')))).slice(0, 8);
}

export function analyzeBuildLogs(logText: string): {
  issues: DiagnosedIssue[];
  errorLinesCount: number;
  warningLinesCount: number;
} {
  const lines = logText.split(/\r?\n/);
  let errorLinesCount = 0;
  let warningLinesCount = 0;
  for (const line of lines) {
    if (/\b(error|failed|exception|fatal|not ok)\b/i.test(line)) errorLinesCount++;
    else if (/\bwarn(ing)?\b/i.test(line)) warningLinesCount++;
  }

  const issues: DiagnosedIssue[] = [];
  const seenKeys = new Set<string>();

  for (const rule of DIAGNOSTIC_RULES) {
    for (let i = 0; i < lines.length; i++) {
      const windowText = lines.slice(i, Math.min(lines.length, i + 4)).join('\n');
      const match = windowText.match(rule.regex);
      if (!match) continue;

      const dedupKey = `${rule.category}:${match[0].slice(0, 80)}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const start = Math.max(0, i - 3);
      const end = Math.min(lines.length, i + 8);
      const excerpt = lines.slice(start, end).join('\n').trim();
      const affected = extractFilePathsFromSnippet(excerpt);

      issues.push({
        id: `diag-${issues.length + 1}`,
        category: rule.category,
        title: rule.title,
        location: affected[0] ? `${affected[0]} (log line ${i + 1})` : `Log line ${i + 1}`,
        logExcerpt: excerpt.slice(0, 1500),
        rootCause: rule.rootCause(match),
        confidence: rule.confidence,
        suggestedSolution: rule.suggestedSolution(match),
        filesAffected: affected,
        riskAssessment: rule.riskAssessment,
      });

      if (issues.length >= 12) break;
    }
    if (issues.length >= 12) break;
  }

  if (issues.length === 0 && errorLinesCount > 0) {
    const firstErrIdx = lines.findIndex((l) => /\b(error|failed|exception|fatal|process completed with exit code 1)\b/i.test(l));
    const start = Math.max(0, firstErrIdx - 5);
    const end = Math.min(lines.length, firstErrIdx + 12);
    const excerpt = lines.slice(start, end).join('\n').trim();
    issues.push({
      id: 'diag-fallback-1',
      category: 'unknown',
      title: 'Unclassified Build / Step Failure',
      location: `Log line ${firstErrIdx + 1}`,
      logExcerpt: excerpt.slice(0, 1500),
      rootCause: lines[firstErrIdx]?.trim() || 'Step exited with non-zero status code.',
      confidence: 'low',
      suggestedSolution: 'Inspect the highlighted log excerpt and surrounding lines to identify the failing command.',
      filesAffected: extractFilePathsFromSnippet(excerpt),
      riskAssessment: 'medium',
    });
  }

  return { issues, errorLinesCount, warningLinesCount };
}
