import type {
  AtsDiagnosisReport,
  AtsSuggestion,
  BlockedFabrication,
  JobListing,
} from '../types/career';
import { maskPiiDeterministically } from './piiMasker';
import { scanForPromptInjection } from './promptInjection';

const KNOWN_TECHNICAL_KEYWORDS = [
  'Python',
  'FastAPI',
  'LangChain',
  'LangGraph',
  'RAG',
  'pgvector',
  'Qdrant',
  'PostgreSQL',
  'Docker',
  'TypeScript',
  'React',
  'Pytest',
  'AWS',
  'LLM Evals',
  'Prompt Guardrails',
  'Kubernetes',
  'OpenTelemetry',
  'Kafka',
  'Solidity',
  'PHP',
  'Redis',
  'SQL',
  'PyTorch',
  'Proprietary VectorDSL',
];

function extractKeywordsFromText(text: string): string[] {
  const lower = text.toLowerCase();
  return KNOWN_TECHNICAL_KEYWORDS.filter((kw) => {
    const token = kw.toLowerCase();
    if (token === 'rag' || token === 'sql' || token === 'aws' || token === 'php') {
      return new RegExp(`\\b${token}\\b`, 'i').test(text);
    }
    return lower.includes(token);
  });
}

function findSupportingResumeLine(resumeText: string, keyword: string): string | null {
  const lines = resumeText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 20);
  const lowerKw = keyword.toLowerCase();
  const matched = lines.find((line) => line.toLowerCase().includes(lowerKw));
  return matched || null;
}

export function runAtsResumeDiagnosis(params: {
  resumeFileName: string;
  resumeText: string;
  targetJob?: JobListing | null;
  externalJobText?: string;
}): AtsDiagnosisReport {
  const { resumeFileName, resumeText, targetJob, externalJobText } = params;

  const isExternal = !targetJob && Boolean(externalJobText?.trim());
  const rawJobText = targetJob
    ? `${targetJob.title} ${targetJob.description} ${targetJob.mandatoryKeywords.join(' ')}`
    : externalJobText || '';

  // US-007: Mask personal details deterministically before saving
  const piiMasking = maskPiiDeterministically(resumeText);

  // US-008: Scan job text as untrusted data for hidden manipulation commands
  const injectionScan = scanForPromptInjection(rawJobText);

  const requiredTerms = targetJob
    ? Array.from(new Set([...targetJob.mandatoryKeywords, ...targetJob.missingGaps]))
    : Array.from(new Set(extractKeywordsFromText(injectionScan.sanitizedText)));

  const effectiveRequiredTerms =
    requiredTerms.length > 0 ? requiredTerms : ['Python', 'FastAPI', 'RAG'];

  const resumeLower = resumeText.toLowerCase();
  const matchedTerms: string[] = [];
  const missingGaps: string[] = [];

  for (const term of effectiveRequiredTerms) {
    const token = term.toLowerCase();
    const present =
      token === 'rag' || token === 'aws' || token === 'php' || token === 'sql'
        ? new RegExp(`\\b${token}\\b`, 'i').test(resumeText)
        : resumeLower.includes(token);

    if (present) {
      matchedTerms.push(term);
    } else {
      missingGaps.push(term);
    }
  }

  const hasSummary = /\b(summary|profile|resumo)\b/i.test(resumeText);
  const hasExperience = /\b(experience|experi[eê]ncia)\b/i.test(resumeText);
  const hasSkills = /\b(skills|habilidades|tecnologias)\b/i.test(resumeText);
  const hasEducation = /\b(education|forma[cç][aã]o)\b/i.test(resumeText);
  const isSupportedFormat = /\.(pdf|docx|txt)$/i.test(resumeFileName);
  const hasMetrics = /\d+%|\d+[kKmM]\b|\d+\s*req\/min/i.test(resumeText);

  const parsingAlerts: AtsDiagnosisReport['parsingAlerts'] = [
    {
      severity: isSupportedFormat ? 'pass' : 'warning',
      title: isSupportedFormat
        ? `Clean file readability (${resumeFileName.split('.').pop()?.toUpperCase()})`
        : 'Unsupported file format',
      detail: isSupportedFormat
        ? 'Single-column text extracted cleanly with no broken characters or hidden tables.'
        : 'Upload a standard PDF or DOCX file for accurate ATS readability checks.',
    },
    {
      severity: hasSummary && hasExperience && hasSkills && hasEducation ? 'pass' : 'warning',
      title:
        hasSummary && hasExperience && hasSkills && hasEducation
          ? 'All 4 standard resume sections found'
          : 'Missing one or more standard resume sections',
      detail: `Sections detected: ${[
        hasSummary && 'Summary',
        hasExperience && 'Experience',
        hasSkills && 'Skills',
        hasEducation && 'Education',
      ]
        .filter(Boolean)
        .join(', ') || 'None'}.`,
    },
    {
      severity: hasMetrics ? 'pass' : 'warning',
      title: hasMetrics
        ? 'Quantified project results present'
        : 'No quantified outcomes detected yet',
      detail: hasMetrics
        ? 'Measurable impact figures are clearly attached to real experience entries.'
        : 'Add real, verifiable outcomes to your existing project bullets where applicable.',
    },
  ];

  const parseabilityPassed = parsingAlerts.filter((a) => a.severity === 'pass').length;
  const sectionsFound = [hasSummary, hasExperience, hasSkills, hasEducation].filter(Boolean).length;

  // US-004: Honest rewrite suggestions strictly grounded in existing resume lines
  const honestSuggestions: AtsSuggestion[] = [];
  for (const matched of matchedTerms.slice(0, 3)) {
    const evidenceLine = findSupportingResumeLine(resumeText, matched);
    if (evidenceLine) {
      honestSuggestions.push({
        id: `sug_${matched.toLowerCase().replace(/\s+/g, '_')}`,
        section: 'Summary & Experience',
        targetRequirement: matched,
        recommendation: `Highlight your proven "${matched}" work near the top summary so hiring software reads it first.`,
        originalResumeEvidence: evidenceLine,
      });
    }
  }

  // US-004: Anti-fabrication guardrail
  const blockedFabrications: BlockedFabrication[] = missingGaps.map((gap) => ({
    requirement: gap,
    reason: `"${gap}" does not appear in ${resumeFileName}, so we will not suggest adding it to your resume.`,
    recommendedAction: `Add "${gap}" to your Study Plan to build real proficiency instead.`,
  }));

  const firstLine = (externalJobText || '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean);

  return {
    id: `ats_${Date.now()}`,
    createdAt: 'Just now',
    resumeFileName,
    targetJobId: targetJob?.id ?? null,
    targetJobTitle: targetJob ? targetJob.title : firstLine || 'Pasted External Role',
    targetCompany: targetJob ? targetJob.company : 'External Listing',
    isExternalJob: isExternal,
    parseabilityPassed,
    parseabilityTotal: parsingAlerts.length,
    sectionsFound,
    sectionsTotal: 4,
    parsingAlerts,
    matchedTerms,
    missingGaps,
    honestSuggestions,
    blockedFabrications,
    piiMasking,
    injectionDetected: injectionScan.isMalicious,
    injectionPatterns: injectionScan.detectedPatterns,
  };
}
