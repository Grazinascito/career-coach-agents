import type {
  AgentId,
  AtsDiagnosisReport,
  CandidateProfile,
  CoachMessage,
  HardConstraints,
  InterviewQuestion,
  JobListing,
  LearnedRule,
  PipelineStage,
  RankedJobResult,
  RejectionReasonId,
  SecurityReviewItem,
  WeakSignalRecord,
} from '../types/career';

const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://localhost:8080';

const AUTH_TOKEN = import.meta.env.VITE_AUTH_TOKEN as string | undefined;

export interface TelemetrySummary {
  totalRuns: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
}

export interface WorkspaceStateResponse {
  profile: CandidateProfile;
  rankedJobs: RankedJobResult[];
  quarantinedJobs: SecurityReviewItem[];
  filteredOutByConstraintsCount: number;
  allJobs: JobListing[];
  jobStages: Record<string, PipelineStage>;
  inProgressLabels: Record<string, string>;
  learnedRules: LearnedRule[];
  weakSignals: WeakSignalRecord[];
  hiddenJobIds: string[];
  savedDiagnosis: AtsDiagnosisReport | null;
  interviewQuestions: InterviewQuestion[];
  telemetry: TelemetrySummary;
}

export interface RejectJobResponse {
  learnedRules: LearnedRule[];
  weakSignals: WeakSignalRecord[];
  hiddenJobIds: string[];
  promotedRule: LearnedRule | null;
  notice: string;
}

export interface ExternalJobCreateResponse {
  job: JobListing;
  injectionDetected: boolean;
  notice: string;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (AUTH_TOKEN) {
    headers.Authorization = `Bearer ${AUTH_TOKEN}`;
  }
  return headers;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: authHeaders({
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`${response.status}: ${detail}`);
  }
  return (await response.json()) as T;
}

export function fetchWorkspace(userId: string): Promise<WorkspaceStateResponse> {
  return requestJson<WorkspaceStateResponse>(`/career/workspace/${encodeURIComponent(userId)}`);
}

export function updateConstraintsApi(
  userId: string,
  constraints: HardConstraints
): Promise<WorkspaceStateResponse> {
  return requestJson<WorkspaceStateResponse>(
    `/career/profile/${encodeURIComponent(userId)}/constraints`,
    {
      method: 'PUT',
      body: JSON.stringify(constraints),
    }
  );
}

export function moveJobStageApi(
  userId: string,
  jobId: string,
  stage: PipelineStage,
  inProgressLabel?: string
): Promise<{ status: string; notice: string }> {
  return requestJson<{ status: string; notice: string }>(
    `/career/jobs/${encodeURIComponent(userId)}/${encodeURIComponent(jobId)}/stage`,
    {
      method: 'PATCH',
      body: JSON.stringify({ stage, inProgressLabel }),
    }
  );
}

export function addExternalJobApi(
  userId: string,
  payload: {
    rawText: string;
    overrideTitle?: string;
    overrideCompany?: string;
    sourceUrl?: string;
    stage: PipelineStage;
  }
): Promise<ExternalJobCreateResponse> {
  return requestJson<ExternalJobCreateResponse>(
    `/career/jobs/${encodeURIComponent(userId)}/external`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function rejectJobApi(
  userId: string,
  jobId: string,
  reasonId?: RejectionReasonId
): Promise<RejectJobResponse> {
  return requestJson<RejectJobResponse>(
    `/career/jobs/${encodeURIComponent(userId)}/${encodeURIComponent(jobId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reasonId: reasonId ?? null }),
    }
  );
}

export function restoreHiddenJobsApi(userId: string): Promise<WorkspaceStateResponse> {
  return requestJson<WorkspaceStateResponse>(
    `/career/jobs/${encodeURIComponent(userId)}/restore-hidden`,
    {
      method: 'POST',
    }
  );
}

export function deleteLearnedRuleApi(
  userId: string,
  ruleId: string
): Promise<WorkspaceStateResponse> {
  return requestJson<WorkspaceStateResponse>(
    `/career/memory/${encodeURIComponent(userId)}/${encodeURIComponent(ruleId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function runAtsCheckApi(params: {
  userId: string;
  resumeFileName: string;
  resumeText: string;
  file?: File | null;
  targetJobId?: string | null;
  externalJobText?: string;
}): Promise<AtsDiagnosisReport> {
  const form = new FormData();
  form.append('user_id', params.userId);
  form.append('resume_file_name', params.resumeFileName);
  form.append('resume_text', params.resumeText);
  if (params.targetJobId) {
    form.append('target_job_id', params.targetJobId);
  }
  if (params.externalJobText) {
    form.append('external_job_text', params.externalJobText);
  }
  if (params.file) {
    form.append('file', params.file);
  }

  const response = await fetch(`${API_BASE_URL}/career/ats/check`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText);
    throw new Error(`${response.status}: ${detail}`);
  }
  return (await response.json()) as AtsDiagnosisReport;
}

export function sendCoachMessageApi(payload: {
  userId: string;
  threadId: string;
  message: string;
  selectedJobId?: string | null;
  preferredSpecialist?: AgentId | null;
  extraGaps?: string[];
  interviewMode?: 'Technical' | 'Behavioral';
  coverLetterTone?: 'Direct' | 'Concise';
  activeQuestionId?: string | null;
}): Promise<CoachMessage> {
  return requestJson<CoachMessage>('/career/coach/message', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
