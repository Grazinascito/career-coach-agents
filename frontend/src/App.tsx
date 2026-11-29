import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addExternalJobApi,
  deleteLearnedRuleApi,
  fetchWorkspace,
  moveJobStageApi,
  rejectJobApi,
  restoreHiddenJobsApi,
  runAtsCheckApi,
  sendCoachMessageApi,
  type WorkspaceStateResponse,
  updateConstraintsApi,
} from './api/careerApi';
import { AtsCheckerView } from './components/AtsCheckerView';
import { CoachChatView } from './components/CoachChatView';
import { JobBoardView } from './components/JobBoardView';
import { LearnedMemoryDrawer } from './components/LearnedMemoryDrawer';
import { Sidebar } from './components/Sidebar';
import {
  CANDIDATE_PROFILE,
  INITIAL_JOBS,
  INITIAL_LEARNED_RULES,
  INTERVIEW_QUESTIONS,
  VERIFIED_STUDY_CATALOG,
} from './data/mockData';
import {
  buildVerifiedStudyPlan,
  evaluateInterviewAnswer,
  generateGroundedCoverLetter,
} from './logic/careerHelpers';
import {
  createLearnedRuleFromRejection,
  rankJobsWithGuardrails,
  recordWeakRejectionSignal,
} from './logic/jobRanking';
import { parseExternalJobToListing } from './logic/kanbanHelpers';
import { routeUserRequest } from './logic/router';
import type {
  AgentId,
  AtsDiagnosisReport,
  CandidateProfile,
  CoachMessage,
  HardConstraints,
  JobListing,
  LearnedRule,
  PipelineStage,
  RankedJobResult,
  RejectionReasonId,
  SecurityReviewItem,
  WeakSignalRecord,
  WorkspaceView,
} from './types/career';

const INITIAL_JOB_STAGES: Record<string, PipelineStage> = {
  job_linear_ai: 'saved',
  job_qdrant_cloud: 'applied',
  job_brex_ai: 'in_progress',
};

const INITIAL_IN_PROGRESS_LABELS: Record<string, string> = {
  job_brex_ai: 'Technical round',
};

const STAGE_DISPLAY_LABELS: Record<PipelineStage, string> = {
  recommended: 'Recommended',
  saved: 'Saved',
  applied: 'Applied',
  in_progress: 'In Progress',
};

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('jobs');
  const [activeAgent, setActiveAgent] = useState<AgentId>('gaps-guide');
  const [profile, setProfile] = useState<CandidateProfile>(CANDIDATE_PROFILE);
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [catalogJobs, setCatalogJobs] = useState<JobListing[]>(INITIAL_JOBS);
  const [backendRankedJobs, setBackendRankedJobs] = useState<RankedJobResult[] | null>(null);
  const [backendQuarantinedJobs, setBackendQuarantinedJobs] = useState<
    SecurityReviewItem[] | null
  >(null);
  const [backendFilteredCount, setBackendFilteredCount] = useState<number | null>(null);

  const [selectedJobId, setSelectedJobId] = useState<string>(() => {
    const initialRanked = rankJobsWithGuardrails({
      jobs: INITIAL_JOBS,
      constraints: CANDIDATE_PROFILE.constraints,
      learnedRules: INITIAL_LEARNED_RULES,
      hiddenJobIds: [],
      userId: CANDIDATE_PROFILE.userId,
    });
    return initialRanked.visibleJobs[0]?.job.id ?? INITIAL_JOBS[0].id;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [constraints, setConstraints] = useState<HardConstraints>(
    CANDIDATE_PROFILE.constraints
  );
  const [learnedRules, setLearnedRules] = useState<LearnedRule[]>(INITIAL_LEARNED_RULES);
  const [weakSignals, setWeakSignals] = useState<WeakSignalRecord[]>([]);
  const [hiddenJobIds, setHiddenJobIds] = useState<string[]>([]);
  const [externalJobs, setExternalJobs] = useState<JobListing[]>([]);
  const [jobStages, setJobStages] = useState<Record<string, PipelineStage>>(INITIAL_JOB_STAGES);
  const [inProgressLabels, setInProgressLabels] = useState<Record<string, string>>(
    INITIAL_IN_PROGRESS_LABELS
  );
  const [lastFeedbackNotice, setLastFeedbackNotice] = useState<string | null>(null);

  const [savedDiagnosis, setSavedDiagnosis] = useState<AtsDiagnosisReport | null>(null);
  const [customStudyGaps, setCustomStudyGaps] = useState<string[]>(['Proprietary VectorDSL']);
  const [completedResources, setCompletedResources] = useState<string[]>([]);
  const [activeInterviewQuestionId, setActiveInterviewQuestionId] = useState<string>(
    INTERVIEW_QUESTIONS[0].id
  );
  const [coverLetterTone, setCoverLetterTone] = useState<'Direct' | 'Concise'>('Direct');
  const [isCoachThinking, setIsCoachThinking] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState('Reviewing your profile and role');
  const thinkingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [threadId] = useState<string>(() => `thread_${CANDIDATE_PROFILE.userId}`);

  const [preferencesOpen, setPreferencesOpen] = useState(false);

  const applyWorkspaceResponse = (ws: WorkspaceStateResponse) => {
    setProfile(ws.profile);
    setConstraints(ws.profile.constraints);
    setCatalogJobs(ws.allJobs);
    setBackendRankedJobs(ws.rankedJobs);
    setBackendQuarantinedJobs(ws.quarantinedJobs);
    setBackendFilteredCount(ws.filteredOutByConstraintsCount);
    setJobStages(ws.jobStages);
    setInProgressLabels(ws.inProgressLabels);
    setLearnedRules(ws.learnedRules);
    setWeakSignals(ws.weakSignals);
    setHiddenJobIds(ws.hiddenJobIds);
    setSavedDiagnosis(ws.savedDiagnosis);
    setBackendConnected(true);
  };

  useEffect(() => {
    let active = true;
    fetchWorkspace(CANDIDATE_PROFILE.userId)
      .then((ws) => {
        if (active) applyWorkspaceResponse(ws);
      })
      .catch(() => {
        if (active) setBackendConnected(false);
      });
    return () => {
      active = false;
      if (thinkingTimerRef.current) clearTimeout(thinkingTimerRef.current);
    };
  }, []);

  const allAvailableJobs = useMemo(
    () => [...externalJobs, ...catalogJobs],
    [externalJobs, catalogJobs]
  );

  const cleanJobs = useMemo(
    () => allAvailableJobs.filter((j) => j.id !== 'job_prompt_injection_attack'),
    [allAvailableJobs]
  );

  const rankingOutput = useMemo(
    () =>
      rankJobsWithGuardrails({
        jobs: catalogJobs,
        constraints,
        learnedRules,
        hiddenJobIds,
        userId: profile.userId,
      }),
    [catalogJobs, constraints, learnedRules, hiddenJobIds, profile.userId]
  );

  const kanbanRankedJobs = useMemo<RankedJobResult[]>(() => {
    if (backendConnected && backendRankedJobs) {
      return backendRankedJobs;
    }
    const manualItems: RankedJobResult[] = externalJobs
      .filter((job) => !hiddenJobIds.includes(job.id))
      .map((job) => ({
        job,
        metCount: job.metRequirementsCount,
        totalCount: job.totalRequirementsCount,
        contradictionDetected: false,
      }));
    return [...manualItems, ...rankingOutput.visibleJobs];
  }, [backendConnected, backendRankedJobs, externalJobs, hiddenJobIds, rankingOutput.visibleJobs]);

  const effectiveSelectedJobId = kanbanRankedJobs.some(
    (item) => item.job.id === selectedJobId
  )
    ? selectedJobId
    : kanbanRankedJobs[0]?.job.id ?? selectedJobId;

  const selectedJob =
    cleanJobs.find((j) => j.id === effectiveSelectedJobId) || cleanJobs[0] || INITIAL_JOBS[0];

  const [messages, setMessages] = useState<CoachMessage[]>(() => {
    const firstJob = INITIAL_JOBS[0];
    const initialTracks = buildVerifiedStudyPlan(
      [...firstJob.missingGaps, 'Proprietary VectorDSL'],
      VERIFIED_STUDY_CATALOG
    );
    return [
      {
        id: 'msg_welcome_study',
        sender: 'specialist',
        agentId: 'gaps-guide',
        routingNote: 'Based on your resume & selected role',
        text: `Here is a short study plan for ${firstJob.title} at ${firstJob.company}. Every link below comes directly from our verified catalog.`,
        timestamp: 'Just now',
        payload: {
          kind: 'study-plan',
          jobTitle: firstJob.title,
          company: firstJob.company,
          tracks: initialTracks,
        },
      },
    ];
  });

  const pushLocalSpecialistFallback = (
    agentId: AgentId,
    job: JobListing,
    routingNote: string,
    options?: {
      extraGaps?: string[];
      interviewMode?: 'Technical' | 'Behavioral';
      tone?: 'Direct' | 'Concise';
    }
  ) => {
    const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (agentId === 'job-hunter') {
      const topMatches = kanbanRankedJobs.slice(0, 3).map((item) => ({
        id: item.job.id,
        title: item.job.title,
        company: item.job.company,
        fitLabel: `Meets ${item.metCount} of ${item.totalCount} requirements`,
        reason: item.job.shortReason,
      }));
      setMessages((prev) => [
        ...prev,
        {
          id,
          sender: 'specialist',
          agentId: 'job-hunter',
          routingNote,
          text: `Here are the top ${topMatches.length} roles matching your current work preferences and resume:`,
          timestamp: 'Just now',
          payload: {
            kind: 'jobs-summary',
            jobs: topMatches,
          },
        },
      ]);
      return;
    }

    if (agentId === 'gaps-guide') {
      const gaps = Array.from(
        new Set([
          ...job.missingGaps,
          ...(savedDiagnosis?.missingGaps ?? []),
          ...(options?.extraGaps ?? []),
          ...customStudyGaps,
        ])
      );
      const tracks = buildVerifiedStudyPlan(gaps, VERIFIED_STUDY_CATALOG);
      setMessages((prev) => [
        ...prev,
        {
          id,
          sender: 'specialist',
          agentId: 'gaps-guide',
          routingNote,
          text: `I put together a prioritized study plan for ${job.title} at ${job.company} using only verified catalog materials.`,
          timestamp: 'Just now',
          payload: {
            kind: 'study-plan',
            jobTitle: job.title,
            company: job.company,
            tracks,
          },
        },
      ]);
      return;
    }

    if (agentId === 'interview-coach') {
      const question =
        options?.interviewMode === 'Behavioral'
          ? INTERVIEW_QUESTIONS.find((q) => q.mode === 'Behavioral') || INTERVIEW_QUESTIONS[0]
          : INTERVIEW_QUESTIONS[0];
      setActiveInterviewQuestionId(question.id);
      setMessages((prev) => [
        ...prev,
        {
          id,
          sender: 'specialist',
          agentId: 'interview-coach',
          routingNote,
          text: `Let's practice for ${job.title} at ${job.company}. Reply in the box below and I'll grade your answer against the role criteria.`,
          timestamp: 'Just now',
          payload: {
            kind: 'interview-prompt',
            question,
            targetCompany: job.company,
          },
        },
      ]);
      return;
    }

    const tone = options?.tone || coverLetterTone;
    const draft = generateGroundedCoverLetter({
      profile: { ...profile, constraints },
      job,
      tone,
    });
    setMessages((prev) => [
      ...prev,
      {
        id,
        sender: 'specialist',
        agentId: 'cover-letter',
        routingNote,
        text: `Here is an editable cover letter draft for ${job.company} grounded strictly in your verified projects. Feel free to edit directly below.`,
        timestamp: 'Just now',
        payload: {
          kind: 'cover-letter',
          draft,
        },
      },
    ]);
  };

  const refreshBackendWorkspace = async () => {
    try {
      const ws = await fetchWorkspace(profile.userId);
      applyWorkspaceResponse(ws);
    } catch {
      // Keep current state when offline
    }
  };

  const handleUpdateConstraints = async (next: HardConstraints) => {
    setConstraints(next);
    if (backendConnected) {
      try {
        const ws = await updateConstraintsApi(profile.userId, next);
        applyWorkspaceResponse(ws);
      } catch {
        setBackendConnected(false);
      }
    }
  };

  const handleMoveJobToStage = async (jobId: string, nextStage: PipelineStage) => {
    setJobStages((prev) => ({ ...prev, [jobId]: nextStage }));
    if (nextStage === 'in_progress' && !inProgressLabels[jobId]) {
      setInProgressLabels((prev) => ({ ...prev, [jobId]: 'Recruiter screen' }));
    }
    const job = cleanJobs.find((j) => j.id === jobId);
    if (job) {
      setLastFeedbackNotice(
        `Moved "${job.title}" (${job.company}) to ${STAGE_DISPLAY_LABELS[nextStage]}.`
      );
    }

    if (backendConnected) {
      try {
        const res = await moveJobStageApi(profile.userId, jobId, nextStage);
        setLastFeedbackNotice(res.notice);
        await refreshBackendWorkspace();
      } catch {
        // Keep optimistic UI update
      }
    }
  };

  const handleAddExternalJob = async (payload: {
    rawText: string;
    overrideTitle?: string;
    overrideCompany?: string;
    sourceUrl?: string;
    stage: PipelineStage;
  }) => {
    if (backendConnected) {
      try {
        const res = await addExternalJobApi(profile.userId, payload);
        setSelectedJobId(res.job.id);
        setLastFeedbackNotice(res.notice);
        await refreshBackendWorkspace();
        return;
      } catch {
        // Fall through to local parser if backend call fails
      }
    }

    const parsed = parseExternalJobToListing({
      rawText: payload.rawText,
      overrideTitle: payload.overrideTitle,
      overrideCompany: payload.overrideCompany,
      sourceUrl: payload.sourceUrl,
      candidateSkills: profile.skills,
    });
    setExternalJobs((prev) => [parsed.job, ...prev]);
    setJobStages((prev) => ({ ...prev, [parsed.job.id]: payload.stage }));
    if (payload.stage === 'in_progress') {
      setInProgressLabels((prev) => ({ ...prev, [parsed.job.id]: 'Recruiter screen' }));
    }
    setSelectedJobId(parsed.job.id);
    setLastFeedbackNotice(
      parsed.injectionDetected
        ? `Added "${parsed.job.title}" to ${STAGE_DISPLAY_LABELS[payload.stage]} (suspicious hidden text was stripped).`
        : `Added "${parsed.job.title}" (${parsed.job.company}) to ${STAGE_DISPLAY_LABELS[payload.stage]}.`
    );
  };

  const handleRejectWithReason = async (job: JobListing, reasonId: RejectionReasonId) => {
    if (backendConnected) {
      try {
        const res = await rejectJobApi(profile.userId, job.id, reasonId);
        setLearnedRules(res.learnedRules);
        setWeakSignals(res.weakSignals);
        setHiddenJobIds(res.hiddenJobIds);
        setLastFeedbackNotice(res.notice);
        await refreshBackendWorkspace();
        return;
      } catch {
        // Fall back locally
      }
    }

    const newRule = createLearnedRuleFromRejection({
      userId: profile.userId,
      job,
      reasonId,
    });
    setHiddenJobIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
    setLearnedRules((prev) => {
      const duplicate = prev.some(
        (r) =>
          r.attributeKey === newRule.attributeKey &&
          r.attributeValue.toLowerCase() === newRule.attributeValue.toLowerCase()
      );
      return duplicate ? prev : [newRule, ...prev];
    });
    setLastFeedbackNotice(`Saved preference "${newRule.label}" and updated your job rankings.`);
  };

  const handleRejectWithoutReason = async (job: JobListing) => {
    if (backendConnected) {
      try {
        const res = await rejectJobApi(profile.userId, job.id);
        setLearnedRules(res.learnedRules);
        setWeakSignals(res.weakSignals);
        setHiddenJobIds(res.hiddenJobIds);
        setLastFeedbackNotice(res.notice);
        await refreshBackendWorkspace();
        return;
      } catch {
        // Fall back locally
      }
    }

    setHiddenJobIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
    const result = recordWeakRejectionSignal({
      userId: profile.userId,
      job,
      existingWeakSignals: weakSignals,
      existingRules: learnedRules,
    });
    setWeakSignals(result.weakSignals);
    if (result.promotedRule) {
      setLearnedRules((prev) => [result.promotedRule!, ...prev]);
      setLastFeedbackNotice(
        `After 3 skipped ${job.companyType.toLowerCase()} roles, we added "${result.promotedRule.label}" to Preferences & Memory.`
      );
    } else {
      setLastFeedbackNotice(
        `Hidden ${job.company}. No preference rule was created from this single skip.`
      );
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (backendConnected) {
      try {
        const ws = await deleteLearnedRuleApi(profile.userId, ruleId);
        applyWorkspaceResponse(ws);
        setLastFeedbackNotice('Removed preference rule — rankings updated immediately.');
        return;
      } catch {
        // Fall back locally
      }
    }
    setLearnedRules((prev) => prev.filter((r) => r.id !== ruleId));
    setLastFeedbackNotice('Removed preference rule — rankings updated immediately.');
  };

  const handleRestoreHiddenJobs = async () => {
    if (backendConnected) {
      try {
        const ws = await restoreHiddenJobsApi(profile.userId);
        applyWorkspaceResponse(ws);
        setLastFeedbackNotice('Restored previously hidden roles to your board.');
        return;
      } catch {
        // Fall back locally
      }
    }
    setHiddenJobIds([]);
    setLastFeedbackNotice('Restored previously hidden roles to your board.');
  };

  const invokeBackendCoach = async (params: {
    message: string;
    job: JobListing;
    preferredSpecialist?: AgentId | null;
    extraGaps?: string[];
    interviewMode?: 'Technical' | 'Behavioral';
    tone?: 'Direct' | 'Concise';
    activeQuestionId?: string | null;
  }): Promise<boolean> => {
    if (!backendConnected) return false;
    try {
      const responseMsg = await sendCoachMessageApi({
        userId: profile.userId,
        threadId,
        message: params.message,
        selectedJobId: params.job.id,
        preferredSpecialist: params.preferredSpecialist,
        extraGaps: params.extraGaps,
        interviewMode: params.interviewMode,
        coverLetterTone: params.tone || coverLetterTone,
        activeQuestionId: params.activeQuestionId,
      });
      if (responseMsg.agentId) {
        setActiveAgent(responseMsg.agentId);
      }
      if (responseMsg.payload?.kind === 'interview-prompt') {
        setActiveInterviewQuestionId(responseMsg.payload.question.id);
      }
      setMessages((prev) => [...prev, responseMsg]);
      return true;
    } catch {
      return false;
    }
  };

  const handleOpenCoachWithSpecialist = async (agentId: AgentId, job?: JobListing) => {
    const target = job || selectedJob;
    if (job) setSelectedJobId(job.id);
    setActiveAgent(agentId);
    setActiveView('coach');

    if (backendConnected) {
      setThinkingLabel('Preparing specialist workspace');
      setIsCoachThinking(true);
      const ok = await invokeBackendCoach({
        message: `Open ${agentId} workspace for ${target.title} at ${target.company}`,
        job: target,
        preferredSpecialist: agentId,
        extraGaps: agentId === 'gaps-guide' ? customStudyGaps : undefined,
      });
      setIsCoachThinking(false);
      if (ok) return;
    }

    pushLocalSpecialistFallback(agentId, target, 'Opened from your workspace');
  };

  const handleSendCoachMessage = async (text: string) => {
    const userMsg: CoachMessage = {
      id: `user_${Date.now()}`,
      sender: 'user',
      text,
      timestamp: 'Just now',
    };
    setMessages((prev) => [...prev, userMsg]);

    const lastSpecialistMsg = [...messages].reverse().find((m) => m.sender === 'specialist');
    const isBehavioralSwitch = /behavioral|behavioural/i.test(text);
    const isExplicitNewIntent =
      /\b(study plan|cover letter|find more|find remote|show my study|ask me a)\b/i.test(text);
    const isInterviewAnswer =
      activeAgent === 'interview-coach' &&
      lastSpecialistMsg?.payload?.kind === 'interview-prompt' &&
      !isExplicitNewIntent &&
      !isBehavioralSwitch &&
      text.length >= 25;

    if (thinkingTimerRef.current) clearTimeout(thinkingTimerRef.current);

    if (backendConnected) {
      setThinkingLabel(
        isInterviewAnswer
          ? 'Evaluating answer against role rubric'
          : 'Checking your resume and verified catalog'
      );
      setIsCoachThinking(true);
      const ok = await invokeBackendCoach({
        message: text,
        job: selectedJob,
        extraGaps: customStudyGaps,
        interviewMode: isBehavioralSwitch ? 'Behavioral' : 'Technical',
        activeQuestionId: isInterviewAnswer ? activeInterviewQuestionId : null,
      });
      setIsCoachThinking(false);
      if (ok) return;
    }

    if (isInterviewAnswer) {
      setThinkingLabel('Evaluating answer against role rubric');
      setIsCoachThinking(true);
      thinkingTimerRef.current = setTimeout(() => {
        const activeQuestion =
          INTERVIEW_QUESTIONS.find((q) => q.id === activeInterviewQuestionId) ||
          INTERVIEW_QUESTIONS[0];
        const evaluation = evaluateInterviewAnswer({
          question: activeQuestion,
          answerText: text,
          profile: { ...profile, constraints },
        });
        setIsCoachThinking(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `eval_${Date.now()}`,
            sender: 'specialist',
            agentId: 'interview-coach',
            routingNote: 'Graded against role rubric',
            text: `Here is how your answer scored against the ${activeQuestion.roleTrack} criteria:`,
            timestamp: 'Just now',
            payload: {
              kind: 'interview-feedback',
              evaluation,
              totalCriteria: activeQuestion.criteria.length,
            },
          },
        ]);
      }, 280);
      return;
    }

    const decision = routeUserRequest(text);
    setActiveAgent(decision.agent);
    setThinkingLabel('Checking your resume and verified catalog');
    setIsCoachThinking(true);
    thinkingTimerRef.current = setTimeout(() => {
      setIsCoachThinking(false);
      pushLocalSpecialistFallback(decision.agent, selectedJob, decision.reason, {
        interviewMode: isBehavioralSwitch ? 'Behavioral' : 'Technical',
      });
    }, 280);
  };

  const handleSendGapsFromAts = async (gaps: string[], targetJobId: string | null) => {
    const target = cleanJobs.find((j) => j.id === targetJobId) || selectedJob;
    setSelectedJobId(target.id);
    const mergedGaps = Array.from(new Set([...customStudyGaps, ...gaps]));
    setCustomStudyGaps(mergedGaps);
    setActiveAgent('gaps-guide');
    setActiveView('coach');

    if (backendConnected) {
      setThinkingLabel('Retrieving verified courses for your gaps');
      setIsCoachThinking(true);
      const ok = await invokeBackendCoach({
        message: `Build study plan for ${gaps.join(', ')}`,
        job: target,
        preferredSpecialist: 'gaps-guide',
        extraGaps: mergedGaps,
      });
      setIsCoachThinking(false);
      if (ok) return;
    }

    pushLocalSpecialistFallback('gaps-guide', target, 'Using gaps from your ATS report', {
      extraGaps: gaps,
    });
  };

  const handleChangeCoverLetterTone = async (tone: 'Direct' | 'Concise') => {
    setCoverLetterTone(tone);
    if (backendConnected) {
      setThinkingLabel(`Drafting ${tone.toLowerCase()} cover letter`);
      setIsCoachThinking(true);
      const ok = await invokeBackendCoach({
        message: `Draft a ${tone.toLowerCase()} cover letter for ${selectedJob.title}`,
        job: selectedJob,
        preferredSpecialist: 'cover-letter',
        tone,
      });
      setIsCoachThinking(false);
      if (ok) return;
    }
    pushLocalSpecialistFallback(
      'cover-letter',
      selectedJob,
      `Switched draft tone to ${tone}`,
      { tone }
    );
  };

  const handleRunAtsCheck = async (params: {
    resumeFileName: string;
    resumeText: string;
    file?: File | null;
    targetJobId?: string | null;
    externalJobText?: string;
  }) => {
    const report = await runAtsCheckApi({
      userId: profile.userId,
      ...params,
    });
    setSavedDiagnosis(report);
    return report;
  };

  const activeRulesCount = learnedRules.filter((r) => r.active).length;

  return (
    <div className="min-h-screen bg-background-full text-[#18181B]">
      <Sidebar
        activeView={activeView}
        activeAgent={activeAgent}
        activeRulesCount={activeRulesCount}
        mobileOpen={mobileMenuOpen}
        onToggleMobile={setMobileMenuOpen}
        onSelectView={setActiveView}
        onSelectSpecialist={(agentId) => handleOpenCoachWithSpecialist(agentId)}
        onOpenPreferences={() => setPreferencesOpen(true)}
      />

      <main className="lg:pl-[240px] min-h-screen">
        {activeView === 'jobs' && (
          <JobBoardView
            rankedJobs={kanbanRankedJobs}
            quarantinedJobs={
              backendConnected && backendQuarantinedJobs
                ? backendQuarantinedJobs
                : rankingOutput.quarantinedJobs
            }
            filteredOutByConstraintsCount={
              backendConnected && backendFilteredCount !== null
                ? backendFilteredCount
                : rankingOutput.filteredOutByConstraintsCount
            }
            jobStages={jobStages}
            inProgressLabels={inProgressLabels}
            savedDiagnosis={savedDiagnosis}
            hiddenJobsCount={hiddenJobIds.length}
            lastFeedbackNotice={lastFeedbackNotice}
            onMoveJobToStage={handleMoveJobToStage}
            onAddExternalJob={handleAddExternalJob}
            onRejectWithReason={handleRejectWithReason}
            onRejectWithoutReason={handleRejectWithoutReason}
            onRestoreHiddenJobs={handleRestoreHiddenJobs}
            onOpenAtsForJob={(job) => {
              setSelectedJobId(job.id);
              setActiveView('ats');
            }}
            onOpenCoachForJob={(agentId, job) =>
              handleOpenCoachWithSpecialist(agentId, job)
            }
          />
        )}

        {activeView === 'ats' && (
          <AtsCheckerView
            jobs={allAvailableJobs}
            initialSelectedJobId={effectiveSelectedJobId}
            defaultResumeFileName={profile.currentResumeFileName}
            defaultResumeText={profile.rawResumeText}
            savedDiagnosis={savedDiagnosis}
            onSaveDiagnosis={setSavedDiagnosis}
            onRunAtsCheck={backendConnected ? handleRunAtsCheck : undefined}
            onSendGapsToStudyGuide={handleSendGapsFromAts}
          />
        )}

        {activeView === 'coach' && (
          <CoachChatView
            activeAgent={activeAgent}
            selectedJob={selectedJob}
            jobs={allAvailableJobs}
            messages={messages}
            savedDiagnosis={savedDiagnosis}
            completedResources={completedResources}
            isThinking={isCoachThinking}
            thinkingLabel={thinkingLabel}
            onSelectAgent={(agentId) => handleOpenCoachWithSpecialist(agentId)}
            onSelectJobId={(jobId) => setSelectedJobId(jobId)}
            onSendMessage={handleSendCoachMessage}
            onToggleResource={(id) =>
              setCompletedResources((prev) =>
                prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
              )
            }
            onOpenJobInBoard={(jobId) => {
              setSelectedJobId(jobId);
              setActiveView('jobs');
            }}
            onChangeCoverLetterTone={handleChangeCoverLetterTone}
          />
        )}
      </main>

      <LearnedMemoryDrawer
        isOpen={preferencesOpen}
        constraints={constraints}
        rules={learnedRules}
        weakSignals={weakSignals}
        hiddenJobsCount={hiddenJobIds.length}
        onClose={() => setPreferencesOpen(false)}
        onUpdateConstraints={handleUpdateConstraints}
        onDeleteRule={handleDeleteRule}
        onRestoreHiddenJobs={handleRestoreHiddenJobs}
      />
    </div>
  );
}
