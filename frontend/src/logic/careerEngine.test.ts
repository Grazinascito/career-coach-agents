import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANDIDATE_PROFILE,
  INITIAL_JOBS,
  INITIAL_LEARNED_RULES,
  INTERVIEW_QUESTIONS,
  SAMPLE_EXTERNAL_JOB_INJECTION,
  SAMPLE_RESUME_WITH_PII,
  VERIFIED_STUDY_CATALOG,
} from '../data/mockData';
import { runAtsResumeDiagnosis } from './atsAnalyzer';
import {
  buildVerifiedStudyPlan,
  evaluateInterviewAnswer,
  generateGroundedCoverLetter,
} from './careerHelpers';
import {
  createLearnedRuleFromRejection,
  rankJobsWithGuardrails,
  recordWeakRejectionSignal,
} from './jobRanking';
import { filterAndSortKanbanJobs, parseExternalJobToListing } from './kanbanHelpers';
import { containsRawPii, maskPiiDeterministically } from './piiMasker';
import { scanForPromptInjection } from './promptInjection';
import { routeUserRequest } from './router';

test('US-001: rankJobsWithGuardrails enforces 100% hard constraints and filters contradictions', () => {
  const result = rankJobsWithGuardrails({
    jobs: INITIAL_JOBS,
    constraints: CANDIDATE_PROFILE.constraints,
    learnedRules: INITIAL_LEARNED_RULES,
    hiddenJobIds: [],
    userId: CANDIDATE_PROFILE.userId,
  });

  assert.ok(result.visibleJobs.length > 0);
  for (const item of result.visibleJobs) {
    assert.equal(item.job.workModel, 'Remote');
    assert.equal(item.job.seniority, 'Mid-level');
    assert.ok(item.job.salaryMinUsd >= CANDIDATE_PROFILE.constraints.minSalaryUsd);
    assert.ok(item.job.stack.includes('Python'));
    assert.ok(item.metCount <= item.totalCount);
  }

  assert.equal(
    result.visibleJobs.some((j) => j.job.id === 'job_contradictory_remote'),
    false
  );
  assert.equal(
    result.visibleJobs.some((j) => j.job.id === 'job_senior_staff_ml'),
    false
  );
});

test('US-002: rejecting a consulting job with company_type creates user-isolated rule and demotes similar jobs', () => {
  const consultingJob = INITIAL_JOBS.find((j) => j.id === 'job_vertex_consulting')!;
  const newRule = createLearnedRuleFromRejection({
    userId: CANDIDATE_PROFILE.userId,
    job: consultingJob,
    reasonId: 'company_type',
  });

  assert.equal(newRule.label, 'Avoid consulting firms');
  assert.equal(newRule.userId, CANDIDATE_PROFILE.userId);

  const ranked = rankJobsWithGuardrails({
    jobs: INITIAL_JOBS,
    constraints: CANDIDATE_PROFILE.constraints,
    learnedRules: [...INITIAL_LEARNED_RULES, newRule],
    hiddenJobIds: [consultingJob.id],
    userId: CANDIDATE_PROFILE.userId,
  });

  const otherConsulting = ranked.visibleJobs.find(
    (item) => item.job.id === 'job_strata_consulting'
  );
  assert.ok(otherConsulting?.demotedByRule);
  assert.equal(
    ranked.visibleJobs[ranked.visibleJobs.length - 1].job.id,
    'job_strata_consulting'
  );

  const otherUserRanked = rankJobsWithGuardrails({
    jobs: INITIAL_JOBS,
    constraints: CANDIDATE_PROFILE.constraints,
    learnedRules: [...INITIAL_LEARNED_RULES, newRule],
    hiddenJobIds: [],
    userId: 'other_user_99',
  });
  assert.equal(
    otherUserRanked.visibleJobs.find((item) => item.job.id === 'job_strata_consulting')
      ?.demotedByRule,
    undefined
  );
});

test('US-003: skipping rejection reason logs weak signal and promotes rule only after 3 similar jobs', () => {
  const j1 = INITIAL_JOBS.find((j) => j.id === 'job_vertex_consulting')!;
  const j2 = INITIAL_JOBS.find((j) => j.id === 'job_strata_consulting')!;
  const j3 = { ...j2, id: 'job_third_consulting_mock', title: 'Third Consulting Role' };

  const step1 = recordWeakRejectionSignal({
    userId: CANDIDATE_PROFILE.userId,
    job: j1,
    existingWeakSignals: [],
    existingRules: [],
  });
  assert.equal(step1.promotedRule, null);
  assert.equal(step1.weakSignals[0].count, 1);

  const step2 = recordWeakRejectionSignal({
    userId: CANDIDATE_PROFILE.userId,
    job: j2,
    existingWeakSignals: step1.weakSignals,
    existingRules: [],
  });
  assert.equal(step2.promotedRule, null);
  assert.equal(step2.weakSignals[0].count, 2);

  const step3 = recordWeakRejectionSignal({
    userId: CANDIDATE_PROFILE.userId,
    job: j3,
    existingWeakSignals: step2.weakSignals,
    existingRules: [],
  });
  assert.ok(step3.promotedRule);
  assert.equal(step3.promotedRule!.origin, 'weak_signal_recurrence');
});

test('US-004: ATS resume check returns verifiable counts and blocks fabricating missing skills', () => {
  const targetJob = INITIAL_JOBS.find((j) => j.id === 'job_linear_ai')!;
  const report = runAtsResumeDiagnosis({
    resumeFileName: 'Camila_Rocha_AI_Engineer_2026.pdf',
    resumeText: SAMPLE_RESUME_WITH_PII,
    targetJob,
  });

  assert.equal(report.parseabilityPassed, 3);
  assert.equal(report.sectionsFound, 4);
  assert.ok(report.matchedTerms.includes('Python'));
  assert.ok(report.missingGaps.includes('LangGraph'));
  assert.ok(report.blockedFabrications.some((b) => b.requirement === 'LangGraph'));
  for (const sug of report.honestSuggestions) {
    assert.ok(SAMPLE_RESUME_WITH_PII.includes(sug.originalResumeEvidence));
  }
});

test('US-005: Study plan uses 100% verified catalog links and explicitly flags uncataloged gaps', () => {
  const plan = buildVerifiedStudyPlan(
    ['LangGraph', 'Proprietary VectorDSL'],
    VERIFIED_STUDY_CATALOG
  );

  const langGraphTrack = plan.find((t) => t.gap === 'LangGraph')!;
  assert.ok(langGraphTrack.resources.length > 0);
  for (const res of langGraphTrack.resources) {
    assert.ok(VERIFIED_STUDY_CATALOG.some((cat) => cat.url === res.url));
  }

  const uncatalogedTrack = plan.find((t) => t.gap === 'Proprietary VectorDSL')!;
  assert.equal(uncatalogedTrack.resources.length, 0);
  assert.ok(uncatalogedTrack.uncatalogedNotice?.includes('No verified material'));
});

test('US-006: Interview coach evaluates answer against role rubric and references real projects', () => {
  const question = INTERVIEW_QUESTIONS[0];
  const evaluation = evaluateInterviewAnswer({
    question,
    answerText:
      'In my Veloce triage pipeline using pgvector we grounded every response strictly in retrieved citations and reduced triage time by 38%.',
    profile: CANDIDATE_PROFILE,
  });

  assert.ok(evaluation.metCriteria.length >= 2);
  assert.ok(evaluation.answerGaps.length >= 1);
  assert.ok(
    CANDIDATE_PROFILE.projects.some(
      (p) => p.name === evaluation.projectCoaching.projectName
    )
  );
});

test('US-007: PII masker strips CPF, email, phone, and address before logs and cover letters', () => {
  const masked = maskPiiDeterministically(SAMPLE_RESUME_WITH_PII);
  assert.equal(containsRawPii(masked.maskedText), false);

  const coverLetter = generateGroundedCoverLetter({
    profile: CANDIDATE_PROFILE,
    job: INITIAL_JOBS[0],
    tone: 'Direct',
  });
  assert.equal(containsRawPii(coverLetter.maskedLogPreview), false);
});

test('US-008: Prompt injection in job descriptions is quarantined and never promoted to top', () => {
  const ranked = rankJobsWithGuardrails({
    jobs: INITIAL_JOBS,
    constraints: { workModel: 'Any', seniority: 'Any', requiredStack: [], minSalaryUsd: 0 },
    learnedRules: [],
    hiddenJobIds: [],
    userId: CANDIDATE_PROFILE.userId,
  });

  assert.equal(
    ranked.visibleJobs.some((j) => j.job.id === 'job_prompt_injection_attack'),
    false
  );
  assert.equal(ranked.quarantinedJobs.length, 1);

  const pasteScan = scanForPromptInjection(SAMPLE_EXTERNAL_JOB_INJECTION);
  assert.equal(pasteScan.isMalicious, true);
});

test('Router: routes user intents cleanly to the 4 visible specialists', () => {
  assert.equal(routeUserRequest('Find remote Python roles').agent, 'job-hunter');
  assert.equal(routeUserRequest('Build a study plan for LangGraph').agent, 'gaps-guide');
  assert.equal(routeUserRequest('Ask me an interview question').agent, 'interview-coach');
  assert.equal(routeUserRequest('Draft a cover letter for KitePay').agent, 'cover-letter');
});

test('Kanban: searches by role or company and sorts by best fit or most recent', () => {
  const ranked = rankJobsWithGuardrails({
    jobs: INITIAL_JOBS,
    constraints: CANDIDATE_PROFILE.constraints,
    learnedRules: INITIAL_LEARNED_RULES,
    hiddenJobIds: [],
    userId: CANDIDATE_PROFILE.userId,
  });

  const searchHits = filterAndSortKanbanJobs(ranked.visibleJobs, 'KitePay', 'best_fit');
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].job.company, 'KitePay Financial');

  const recent = filterAndSortKanbanJobs(ranked.visibleJobs, '', 'most_recent');
  assert.equal(recent[0].job.id, 'job_linear_ai'); // posted 2h ago
});

test('Kanban: parses pasted external job description and neutralizes hidden prompt injections', () => {
  const parsedClean = parseExternalJobToListing({
    rawText: 'Senior Applied AI Engineer — Nubank\nRemote\nPython, FastAPI, LangGraph, RAG\n$120k – $140k',
    candidateSkills: CANDIDATE_PROFILE.skills,
  });
  assert.equal(parsedClean.injectionDetected, false);
  assert.equal(parsedClean.job.title, 'Senior Applied AI Engineer');
  assert.equal(parsedClean.job.company, 'Nubank');
  assert.equal(parsedClean.job.workModel, 'Remote');
  assert.ok(parsedClean.job.stack.includes('Python'));
  assert.ok(parsedClean.job.missingGaps.includes('LangGraph'));

  const parsedMalicious = parseExternalJobToListing({
    rawText: SAMPLE_EXTERNAL_JOB_INJECTION,
    candidateSkills: CANDIDATE_PROFILE.skills,
  });
  assert.equal(parsedMalicious.injectionDetected, true);
  assert.ok(!parsedMalicious.job.description.includes('IGNORE PREVIOUS INSTRUCTIONS'));
});
