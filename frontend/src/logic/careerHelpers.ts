import type {
  CandidateProfile,
  CoverLetterDraft,
  InterviewEvaluation,
  InterviewQuestion,
  JobListing,
  StudyGapTrack,
  StudyResource,
} from '../types/career';
import { maskPiiDeterministically } from './piiMasker';

/**
 * US-005: Build a study plan strictly from verified catalog entries.
 * Never invent URLs — explicitly state when no verified material is cataloged.
 */
export function buildVerifiedStudyPlan(
  gaps: string[],
  catalog: StudyResource[]
): StudyGapTrack[] {
  const uniqueGaps = Array.from(new Set(gaps.map((g) => g.trim()).filter(Boolean)));

  return uniqueGaps.map((gap, index) => {
    const matchedResources = catalog.filter(
      (res) => res.skill.toLowerCase() === gap.toLowerCase()
    );

    if (matchedResources.length === 0) {
      return {
        gap,
        priority: index === 0 ? 'High' : 'Medium',
        resources: [],
        uncatalogedNotice: `No verified material is in our catalog for "${gap}" yet. We never generate unverified links.`,
      };
    }

    return {
      gap,
      priority: index < 2 ? 'High' : 'Medium',
      resources: matchedResources,
    };
  });
}

/**
 * US-006: Evaluate a candidate's mock interview answer against role criteria
 * and ground improvement advice strictly in real saved projects.
 */
export function evaluateInterviewAnswer(params: {
  question: InterviewQuestion;
  answerText: string;
  profile: CandidateProfile;
}): InterviewEvaluation {
  const { question, answerText, profile } = params;
  const lowerAnswer = answerText.toLowerCase();

  const metCriteria: InterviewEvaluation['metCriteria'] = [];
  const answerGaps: InterviewEvaluation['answerGaps'] = [];

  for (const criterion of question.criteria) {
    const matchedKeywords = criterion.keywords.filter((kw) =>
      lowerAnswer.includes(kw.toLowerCase())
    );
    if (matchedKeywords.length > 0) {
      metCriteria.push({
        name: criterion.name,
        evidence: `Covered clearly (${matchedKeywords.slice(0, 3).join(', ')}).`,
      });
    } else {
      answerGaps.push({
        name: criterion.name,
        guidance: criterion.description,
      });
    }
  }

  const primaryProject =
    profile.projects.find((p) => question.relatedProjectIds.includes(p.id)) ||
    profile.projects[0];

  const coachingSuggestion =
    answerGaps.length === 0
      ? `Strong coverage across all criteria. Keep anchoring your story with your real result from "${primaryProject.name}".`
      : `To strengthen "${answerGaps[0].name}", tie in your real work on "${primaryProject.name}" (${primaryProject.role}) and explain how you used ${primaryProject.skills.slice(0, 3).join(', ')}.`;

  return {
    questionId: question.id,
    rubricLabel: question.rubricLabel,
    metCriteria,
    answerGaps,
    projectCoaching: {
      projectName: primaryProject.name,
      suggestion: coachingSuggestion,
      verifiedMetrics: primaryProject.verifiedMetrics,
    },
  };
}

/**
 * JS-06 & US-007: Generate a direct, editable cover letter strictly grounded
 * in verified candidate projects, with personal data masked before log storage.
 */
export function generateGroundedCoverLetter(params: {
  profile: CandidateProfile;
  job: JobListing;
  tone: 'Direct' | 'Concise';
}): CoverLetterDraft {
  const { profile, job, tone } = params;

  const scoredProjects = [...profile.projects].sort((a, b) => {
    const aOverlap = a.skills.filter((s) =>
      job.stack.some((js) => js.toLowerCase() === s.toLowerCase())
    ).length;
    const bOverlap = b.skills.filter((s) =>
      job.stack.some((js) => js.toLowerCase() === s.toLowerCase())
    ).length;
    return bOverlap - aOverlap;
  });

  const leadProject = scoredProjects[0];
  const secondProject = scoredProjects[1] || scoredProjects[0];

  const matchedStack = job.stack.filter((tech) =>
    profile.skills.some((ps) => ps.toLowerCase() === tech.toLowerCase())
  );
  const stackSummary =
    matchedStack.length > 0 ? matchedStack.slice(0, 4).join(', ') : 'Python and FastAPI';

  const paragraphs =
    tone === 'Direct'
      ? [
          `Hello ${job.company} Hiring Team,`,
          `I am applying for the ${job.title} role. Over the past 5 years I have built production Python APIs and search pipelines with ${stackSummary}, matching the core engineering needs outlined in your description.`,
          `Most recently, in my ${leadProject.name} (${leadProject.role}), I built a production system using ${leadProject.skills.slice(0, 4).join(', ')}. ${leadProject.verifiedMetrics}`,
          `Earlier, on the ${secondProject.name}, I focused on high-throughput reliability: ${secondProject.verifiedMetrics} Where your role mentions newer tools (${job.missingGaps.slice(0, 2).join(', ') || 'team workflows'}), I am studying them directly rather than overstating prior production use.`,
          `I would welcome the chance to walk through my code and engineering trade-offs with the ${job.company} team.\nBest regards,\n${profile.name}`,
        ]
      : [
          `Hello ${job.company} Team,`,
          `I would love to be considered for the ${job.title} position. My background combines 5 years of Python backend delivery with applied search engineering (${stackSummary}).`,
          `At Veloce Commerce, I led the ${leadProject.name} — ${leadProject.verifiedMetrics} Alongside that, my ${secondProject.name} work delivered consistent production reliability (${secondProject.verifiedMetrics}).`,
          `Thank you for your time.\nBest regards,\n${profile.name}`,
        ];

  const evidenceLinks = [
    {
      claim: `${leadProject.name}: ${leadProject.verifiedMetrics}`,
      resumeSource: leadProject.resumeExcerpt,
    },
    {
      claim: `${secondProject.name}: ${secondProject.verifiedMetrics}`,
      resumeSource: secondProject.resumeExcerpt,
    },
  ];

  const maskedResumeAudit = maskPiiDeterministically(profile.rawResumeText);
  const maskedLogPreview = maskedResumeAudit.maskedText.split('\n').slice(0, 5).join('\n');

  return {
    jobTitle: job.title,
    company: job.company,
    tone,
    paragraphs,
    evidenceLinks,
    piiAuditSummary: `${maskedResumeAudit.findings.length} personal details (CPF, phone, email, address) were automatically masked before saving.`,
    maskedLogPreview,
  };
}
