export type GitHubAuthMethod = 'oauth' | 'device_flow' | 'pat';

export interface GitHubRateLimit {
  limit: number;
  remaining: number;
  resetAt: number;
  used: number;
}

export interface GitHubUserProfile {
  login: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
  publicRepos?: number;
  privateRepos?: number;
  plan?: string;
}

export interface GitHubAuthStatus {
  connected: boolean;
  authMethod?: GitHubAuthMethod;
  oauthConfigured: boolean;
  clientIdConfigured: boolean;
  callbackUrl: string;
  scopes: string[];
  rateLimit: GitHubRateLimit | null;
  user?: GitHubUserProfile;
  revokedOrExpired?: boolean;
  error?: string;
}

export interface GitHubRepo {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  description: string;
  private: boolean;
  archived: boolean;
  fork: boolean;
  htmlUrl: string;
  defaultBranch: string;
  language: string | null;
  updatedAt: string;
  pushedAt: string;
  stargazersCount: number;
  openIssuesCount: number;
  permissions?: {
    admin?: boolean;
    maintain?: boolean;
    push?: boolean;
    triage?: boolean;
    pull?: boolean;
  };
  ownerType?: 'User' | 'Organization';
}

export interface GitHubTreeEntry {
  path: string;
  name: string;
  type: 'file' | 'dir';
  sha: string;
  size?: number;
}

export interface GitHubFileContent {
  path: string;
  name: string;
  sha: string;
  size: number;
  encoding: string;
  content: string;
  htmlUrl?: string;
  isBinary?: boolean;
}

export interface GitHubBranch {
  name: string;
  protected: boolean;
  commitSha: string;
}

export interface GitHubCommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  authorLogin?: string;
  authorAvatar?: string;
  date: string;
  htmlUrl: string;
}

export interface GitHubDiffFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
  previousFilename?: string;
}

export interface GitHubCommitDetail extends GitHubCommitSummary {
  stats?: { additions: number; deletions: number; total: number };
  files: GitHubDiffFile[];
}

export interface GitHubTag {
  name: string;
  commitSha: string;
}

export interface GitHubWorkflowInputSpec {
  name: string;
  description: string;
  required: boolean;
  type: 'string' | 'boolean' | 'choice' | 'environment' | 'number';
  defaultValue?: string;
  options?: string[];
}

export interface GitHubWorkflow {
  id: number;
  name: string;
  path: string;
  state: 'active' | 'disabled_manually' | 'disabled_inactivity' | 'disabled_fork' | string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
}

export type ActionsRunStatus =
  | 'queued'
  | 'waiting'
  | 'in_progress'
  | 'completed'
  | 'requested'
  | 'pending'
  | 'unknown';

export type ActionsRunConclusion =
  | 'success'
  | 'failure'
  | 'cancelled'
  | 'timed_out'
  | 'skipped'
  | 'action_required'
  | 'neutral'
  | 'stale'
  | null;

export interface GitHubWorkflowRun {
  id: number;
  name: string;
  runNumber: number;
  workflowId: number;
  status: ActionsRunStatus;
  conclusion: ActionsRunConclusion;
  headBranch: string;
  headSha: string;
  event: string;
  actorLogin: string;
  actorAvatar?: string;
  createdAt: string;
  updatedAt: string;
  runStartedAt?: string;
  htmlUrl: string;
}

export interface GitHubWorkflowStep {
  number: number;
  name: string;
  status: ActionsRunStatus;
  conclusion: ActionsRunConclusion;
  startedAt?: string;
  completedAt?: string;
}

export interface GitHubWorkflowJob {
  id: number;
  runId: number;
  name: string;
  status: ActionsRunStatus;
  conclusion: ActionsRunConclusion;
  startedAt?: string;
  completedAt?: string;
  runnerName?: string;
  steps: GitHubWorkflowStep[];
}

export interface GitHubDiagnosedIssue {
  id: string;
  category: string;
  title: string;
  location: string;
  logExcerpt: string;
  rootCause: string;
  confidence: 'high' | 'medium' | 'low';
  suggestedSolution: string;
  filesAffected: string[];
  riskAssessment: 'low' | 'medium' | 'high';
}

export interface GitHubLogsBundle {
  kind: 'run' | 'job';
  runId?: number;
  jobId?: number;
  rawText: string;
  truncated?: boolean;
  files: Array<{ path: string; sizeBytes?: number; content: string }>;
  diagnosis: {
    issues: GitHubDiagnosedIssue[];
    errorLinesCount: number;
    warningLinesCount: number;
  };
}

export interface GitHubArtifact {
  id: number;
  name: string;
  sizeInBytes: number;
  archiveDownloadUrl: string;
  expired: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  workflowRunId?: number;
  workflowRunBranch?: string;
}

export interface GitHubReleaseAsset {
  id: number;
  name: string;
  size: number;
  downloadCount: number;
  contentType: string;
  browserDownloadUrl: string;
  createdAt: string;
}

export interface GitHubRelease {
  id: number;
  tagName: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  createdAt: string;
  publishedAt?: string;
  htmlUrl: string;
  authorLogin?: string;
  assets: GitHubReleaseAsset[];
}

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  userLogin: string;
  labels: Array<{ name: string; color: string }>;
  assignees: string[];
  commentsCount: number;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
}

export interface GitHubComment {
  id: number;
  body: string;
  userLogin: string;
  createdAt: string;
}

export interface GitHubPullRequest {
  id: number;
  number: number;
  title: string;
  body: string;
  state: 'open' | 'closed';
  merged: boolean;
  mergeable?: boolean | null;
  mergeableState?: string;
  headRef: string;
  headSha: string;
  baseRef: string;
  userLogin: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
}

export interface GitHubActivityEntry {
  id: string;
  operation: string;
  repository?: string;
  workflow?: string;
  runId?: number;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  device: string;
  startedAt: number;
  completedAt?: number;
  progressPercent: number | null;
  lastUpdatedAt: number;
  error?: string;
  outputLabel?: string;
}

export interface GitHubRestResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  scopes: string[];
  rateLimit: GitHubRateLimit | null;
  nextPage: number | null;
  lastPage: number | null;
  error?: string;
}
