export type AgentId =
  | 'job-hunter'
  | 'gaps-guide'
  | 'interview-coach'
  | 'cover-letter';

export type WorkspaceView = 'jobs' | 'ats' | 'coach';

export type PipelineStage = 'recommended' | 'saved' | 'applied' | 'in_progress';
export type KanbanSortOption = 'best_fit' | 'most_recent';

export type WorkModel = 'Remote' | 'Hybrid' | 'On-site';
export type Seniority = 'Junior' | 'Mid-level' | 'Senior';

export type CompanyType =
  | 'Product SaaS'
  | 'Fintech'
  | 'AI Infrastructure'
  | 'Consulting'
  | 'E-commerce'
  | 'Developer Tools';

export type RejectionReasonId =
  | 'salary_range'
  | 'work_model_contradiction'
  | 'stack_mismatch'
  | 'seniority_mismatch'
  | 'company_type';

export interface HardConstraints {
  workModel: WorkModel | 'Any';
  seniority: Seniority | 'Any';
  requiredStack: string[];
  minSalaryUsd: number;
}

export interface CandidateProject {
  id: string;
  name: string;
  role: string;
  period: string;
  summary: string;
  verifiedMetrics: string;
  skills: string[];
  resumeExcerpt: string;
}

export interface CandidateProfile {
  userId: string;
  name: string;
  headline: string;
  location: string;
  currentResumeFileName: string;
  rawResumeText: string;
  skills: string[];
  projects: CandidateProject[];
  constraints: HardConstraints;
}

export interface JobListing {
  id: string;
  title: string;
  company: string;
  companyType: CompanyType;
  workModel: WorkModel;
  advertisedWorkModel: WorkModel;
  seniority: Seniority;
  location: string;
  salaryRange: string;
  salaryMinUsd: number;
  postedAt: string;
  originalUrl: string;
  stack: string[];
  mandatoryKeywords: string[];
  description: string;
  shortReason: string;
  resumeExcerpt: string;
  jobExcerpt: string;
  missingGaps: string[];
  metRequirementsCount: number;
  totalRequirementsCount: number;
}

export interface LearnedRule {
  id: string;
  userId: string;
  reasonId: RejectionReasonId;
  label: string;
  attributeKey: 'companyType' | 'stack' | 'workModel' | 'seniority' | 'salary';
  attributeValue: string;
  sourceJobTitle: string;
  sourceCompany: string;
  createdAt: string;
  origin: 'explicit_reason' | 'weak_signal_recurrence';
  active: boolean;
}

export interface WeakSignalRecord {
  id: string;
  attributeKey: 'companyType';
  attributeValue: string;
  count: number;
  threshold: number;
  jobIds: string[];
  lastUpdatedAt: string;
}

export interface SecurityReviewItem {
  job: JobListing;
  detectedPatterns: string[];
  sanitizedSummary: string;
}

export interface RankedJobResult {
  job: JobListing;
  metCount: number;
  totalCount: number;
  demotedByRule?: LearnedRule;
  contradictionDetected: boolean;
}

export interface PiiFinding {
  type: 'CPF' | 'PHONE' | 'EMAIL' | 'ADDRESS';
  original: string;
  replacement: string;
}

export interface PiiMaskResult {
  maskedText: string;
  findings: PiiFinding[];
}

export interface AtsSuggestion {
  id: string;
  section: string;
  recommendation: string;
  originalResumeEvidence: string;
  targetRequirement: string;
}

export interface BlockedFabrication {
  requirement: string;
  reason: string;
  recommendedAction: string;
}

export interface AtsDiagnosisReport {
  id: string;
  createdAt: string;
  resumeFileName: string;
  targetJobId: string | null;
  targetJobTitle: string;
  targetCompany: string;
  isExternalJob: boolean;
  parseabilityPassed: number;
  parseabilityTotal: number;
  sectionsFound: number;
  sectionsTotal: number;
  parsingAlerts: Array<{
    severity: 'pass' | 'warning';
    title: string;
    detail: string;
  }>;
  matchedTerms: string[];
  missingGaps: string[];
  honestSuggestions: AtsSuggestion[];
  blockedFabrications: BlockedFabrication[];
  piiMasking: PiiMaskResult;
  injectionDetected: boolean;
  injectionPatterns: string[];
}

export interface StudyResource {
  id: string;
  skill: string;
  title: string;
  provider: string;
  format: 'Official Docs' | 'Course' | 'Hands-on Guide';
  duration: string;
  url: string;
  verifiedDate: string;
  summary: string;
}

export interface StudyGapTrack {
  gap: string;
  priority: 'High' | 'Medium';
  resources: StudyResource[];
  uncatalogedNotice?: string;
}

export interface RubricCriterion {
  id: string;
  name: string;
  description: string;
  keywords: string[];
}

export interface InterviewQuestion {
  id: string;
  roleTrack: string;
  mode: 'Technical' | 'Behavioral';
  question: string;
  rubricLabel: string;
  criteria: RubricCriterion[];
  relatedProjectIds: string[];
  starterHint: string;
}

export interface InterviewEvaluation {
  questionId: string;
  rubricLabel: string;
  metCriteria: Array<{ name: string; evidence: string }>;
  answerGaps: Array<{ name: string; guidance: string }>;
  projectCoaching: {
    projectName: string;
    suggestion: string;
    verifiedMetrics: string;
  };
}

export interface CoverLetterDraft {
  jobTitle: string;
  company: string;
  tone: 'Direct' | 'Concise';
  paragraphs: string[];
  evidenceLinks: Array<{
    claim: string;
    resumeSource: string;
  }>;
  piiAuditSummary: string;
  maskedLogPreview: string;
}

export type CoachMessagePayload =
  | {
      kind: 'jobs-summary';
      jobs: Array<{
        id: string;
        title: string;
        company: string;
        fitLabel: string;
        reason: string;
      }>;
    }
  | {
      kind: 'study-plan';
      jobTitle: string;
      company: string;
      tracks: StudyGapTrack[];
    }
  | {
      kind: 'interview-prompt';
      question: InterviewQuestion;
      targetCompany: string;
    }
  | {
      kind: 'interview-feedback';
      evaluation: InterviewEvaluation;
      totalCriteria: number;
    }
  | {
      kind: 'cover-letter';
      draft: CoverLetterDraft;
    };

export interface CoachMessage {
  id: string;
  sender: 'user' | 'specialist';
  agentId?: AgentId;
  routingNote?: string;
  text: string;
  timestamp: string;
  payload?: CoachMessagePayload;
}
