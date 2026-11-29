import type {
  CompanyType,
  JobListing,
  KanbanSortOption,
  PipelineStage,
  RankedJobResult,
  Seniority,
  WorkModel,
} from '../types/career';
import { scanForPromptInjection } from './promptInjection';

const KNOWN_TECH_KEYWORDS = [
  'Python',
  'FastAPI',
  'LangChain',
  'LangGraph',
  'RAG',
  'pgvector',
  'Qdrant',
  'PostgreSQL',
  'Docker',
  'Kubernetes',
  'TypeScript',
  'React',
  'Pytest',
  'AWS',
  'LLM Evals',
  'OpenTelemetry',
  'Prompt Guardrails',
  'Redis',
  'SQL',
  'Kafka',
];

export function parseRelativeAgeHours(postedAt: string): number {
  const lower = postedAt.trim().toLowerCase();
  if (lower === 'just now' || lower === 'today') return 0;
  const hourMatch = lower.match(/(\d+)\s*h/);
  if (hourMatch) return Number(hourMatch[1]);
  const dayMatch = lower.match(/(\d+)\s*d/);
  if (dayMatch) return Number(dayMatch[1]) * 24;
  const weekMatch = lower.match(/(\d+)\s*w/);
  if (weekMatch) return Number(weekMatch[1]) * 168;
  return 999;
}

export function filterAndSortKanbanJobs(
  items: RankedJobResult[],
  searchQuery: string,
  sortBy: KanbanSortOption
): RankedJobResult[] {
  const q = searchQuery.trim().toLowerCase();

  const filtered = q
    ? items.filter(({ job }) => {
        const haystack = [
          job.title,
          job.company,
          job.companyType,
          job.workModel,
          ...job.stack,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
    : [...items];

  return filtered.sort((a, b) => {
    if (sortBy === 'most_recent') {
      return (
        parseRelativeAgeHours(a.job.postedAt) -
        parseRelativeAgeHours(b.job.postedAt)
      );
    }

    // Default: best_fit (non-demoted first, then requirement ratio, then metCount)
    const aDemoted = a.demotedByRule ? 1 : 0;
    const bDemoted = b.demotedByRule ? 1 : 0;
    if (aDemoted !== bDemoted) return aDemoted - bDemoted;

    const aRatio = a.totalCount > 0 ? a.metCount / a.totalCount : 0;
    const bRatio = b.totalCount > 0 ? b.metCount / b.totalCount : 0;
    if (bRatio !== aRatio) return bRatio - aRatio;
    return b.metCount - a.metCount;
  });
}

export function parseExternalJobToListing(params: {
  rawText: string;
  candidateSkills: string[];
  sourceUrl?: string;
  overrideTitle?: string;
  overrideCompany?: string;
}): {
  job: JobListing;
  injectionDetected: boolean;
} {
  const { rawText, candidateSkills, sourceUrl, overrideTitle, overrideCompany } = params;
  const injection = scanForPromptInjection(rawText);
  const cleanedText = injection.sanitizedText.trim();
  const lines = cleanedText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const firstLine = lines[0] || 'External Role';
  let inferredTitle = overrideTitle?.trim() || firstLine;
  let inferredCompany = overrideCompany?.trim() || 'External Listing';

  if (!overrideTitle && !overrideCompany && /\s[—–-]\s/.test(firstLine)) {
    const [left, right] = firstLine.split(/\s[—–-]\s/);
    inferredTitle = left.trim() || firstLine;
    inferredCompany = right.trim() || 'External Listing';
  } else if (!overrideCompany && /\sat\s/i.test(firstLine)) {
    const parts = firstLine.split(/\sat\s/i);
    inferredTitle = parts[0].trim() || firstLine;
    inferredCompany = parts[1].trim() || 'External Listing';
  }

  let workModel: WorkModel = 'Remote';
  if (/\bhybrid\b|\bdays?\s+(?:in|on)\s+(?:office|site)\b/i.test(cleanedText)) {
    workModel = 'Hybrid';
  } else if (/\bon-?site\b/i.test(cleanedText)) {
    workModel = 'On-site';
  }

  let seniority: Seniority = 'Mid-level';
  if (/\bsenior\b|\bstaff\b|\bprincipal\b/i.test(cleanedText)) {
    seniority = 'Senior';
  } else if (/\bjunior\b|\bentry\b/i.test(cleanedText)) {
    seniority = 'Junior';
  }

  const salaryMatch = cleanedText.match(/\$\s?\d{2,3}k\s*[–-]\s*\$?\s?\d{2,3}k/i);
  const salaryRange = salaryMatch ? salaryMatch[0].replace(/\s+/g, ' ') : 'Salary unlisted';

  const detectedStack = KNOWN_TECH_KEYWORDS.filter((kw) =>
    new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(cleanedText)
  );
  const stack = detectedStack.length > 0 ? detectedStack : ['Python', 'FastAPI'];

  const lowerSkills = candidateSkills.map((s) => s.toLowerCase());
  const matched = stack.filter((kw) => lowerSkills.includes(kw.toLowerCase()));
  const missingGaps = stack.filter((kw) => !lowerSkills.includes(kw.toLowerCase()));

  let companyType: CompanyType = 'Product SaaS';
  if (/\bconsult/i.test(cleanedText)) companyType = 'Consulting';
  else if (/\bfintech|bank|payment/i.test(cleanedText)) companyType = 'Fintech';
  else if (/\binfrastructure|cloud|vector/i.test(cleanedText)) companyType = 'AI Infrastructure';

  const id = `job_ext_${Date.now()}`;
  const job: JobListing = {
    id,
    title: inferredTitle.slice(0, 90),
    company: inferredCompany.slice(0, 60),
    companyType,
    workModel,
    advertisedWorkModel: workModel,
    seniority,
    location: workModel === 'Remote' ? 'Remote' : workModel,
    salaryRange,
    salaryMinUsd: 95000,
    postedAt: 'Just now',
    originalUrl: sourceUrl?.trim() || 'https://www.linkedin.com/jobs/',
    stack,
    mandatoryKeywords: stack,
    description: cleanedText,
    shortReason:
      matched.length > 0
        ? `Matches ${matched.slice(0, 3).join(', ')} from your uploaded resume.`
        : 'Added manually from an external listing for ATS and coaching review.',
    resumeExcerpt:
      matched.length > 0
        ? `Verified experience with ${matched.slice(0, 4).join(', ')} across your Veloce Commerce and NovaPay Labs roles.`
        : 'Uploaded resume ready for side-by-side ATS review against this listing.',
    jobExcerpt:
      lines.slice(1, 3).join(' ') || cleanedText.slice(0, 180),
    missingGaps,
    metRequirementsCount: matched.length,
    totalRequirementsCount: stack.length,
  };

  return { job, injectionDetected: injection.isMalicious };
}

export const PIPELINE_COLUMNS: Array<{
  id: PipelineStage;
  label: string;
  emptyHint: string;
}> = [
  {
    id: 'recommended',
    label: 'Recommended',
    emptyHint: 'New roles matching your preferences appear here.',
  },
  {
    id: 'saved',
    label: 'Saved',
    emptyHint: 'Drag or save roles here to run ATS checks or tailor letters.',
  },
  {
    id: 'applied',
    label: 'Applied',
    emptyHint: 'Move roles here once you submit your application.',
  },
  {
    id: 'in_progress',
    label: 'In Progress',
    emptyHint: 'Track active recruiter screens and interview loops here.',
  },
];
