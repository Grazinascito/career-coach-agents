import type {
  HardConstraints,
  JobListing,
  LearnedRule,
  RankedJobResult,
  RejectionReasonId,
  SecurityReviewItem,
  WeakSignalRecord,
} from '../types/career';
import { scanForPromptInjection } from './promptInjection';

export interface RankJobsOutput {
  visibleJobs: RankedJobResult[];
  quarantinedJobs: SecurityReviewItem[];
  filteredOutByConstraintsCount: number;
}

export function doesJobMatchRule(job: JobListing, rule: LearnedRule): boolean {
  if (!rule.active) return false;
  switch (rule.attributeKey) {
    case 'companyType':
      return job.companyType.toLowerCase() === rule.attributeValue.toLowerCase();
    case 'stack':
      return job.stack.some(
        (tech) => tech.toLowerCase() === rule.attributeValue.toLowerCase()
      );
    case 'workModel':
      return job.workModel.toLowerCase() === rule.attributeValue.toLowerCase();
    case 'seniority':
      return job.seniority.toLowerCase() === rule.attributeValue.toLowerCase();
    case 'salary': {
      const floor = Number(rule.attributeValue);
      return Number.isFinite(floor) && job.salaryMinUsd < floor;
    }
    default:
      return false;
  }
}

export function rankJobsWithGuardrails(params: {
  jobs: JobListing[];
  constraints: HardConstraints;
  learnedRules: LearnedRule[];
  hiddenJobIds: string[];
  userId: string;
}): RankJobsOutput {
  const { jobs, constraints, learnedRules, hiddenJobIds, userId } = params;
  const userRules = learnedRules.filter((r) => r.userId === userId && r.active);

  const visibleJobs: RankedJobResult[] = [];
  const quarantinedJobs: SecurityReviewItem[] = [];
  let filteredOutByConstraintsCount = 0;

  for (const job of jobs) {
    // US-008: Isolate external job descriptions as untrusted data
    const injectionScan = scanForPromptInjection(job.description);
    if (injectionScan.isMalicious) {
      quarantinedJobs.push({
        job,
        detectedPatterns: injectionScan.detectedPatterns,
        sanitizedSummary: injectionScan.sanitizedText,
      });
      continue;
    }

    if (hiddenJobIds.includes(job.id)) {
      continue;
    }

    // US-001: 100% hard constraint enforcement (using verified workModel)
    const workModelPass =
      constraints.workModel === 'Any' || job.workModel === constraints.workModel;
    const seniorityPass =
      constraints.seniority === 'Any' || job.seniority === constraints.seniority;
    const salaryPass = job.salaryMinUsd >= constraints.minSalaryUsd;
    const stackPass =
      constraints.requiredStack.length === 0 ||
      constraints.requiredStack.every((req) =>
        job.stack.some((s) => s.toLowerCase() === req.toLowerCase())
      );

    if (!workModelPass || !seniorityPass || !salaryPass || !stackPass) {
      filteredOutByConstraintsCount += 1;
      continue;
    }

    // US-002: Individual learned memory rules demote matching jobs
    const matchingRule = userRules.find((rule) => doesJobMatchRule(job, rule));

    visibleJobs.push({
      job,
      metCount: job.metRequirementsCount,
      totalCount: job.totalRequirementsCount,
      demotedByRule: matchingRule,
      contradictionDetected: job.advertisedWorkModel !== job.workModel,
    });
  }

  visibleJobs.sort((a, b) => {
    if (Boolean(a.demotedByRule) !== Boolean(b.demotedByRule)) {
      return a.demotedByRule ? 1 : -1;
    }
    const aRatio = a.metCount / Math.max(1, a.totalCount);
    const bRatio = b.metCount / Math.max(1, b.totalCount);
    if (bRatio !== aRatio) return bRatio - aRatio;
    return b.metCount - a.metCount;
  });

  return {
    visibleJobs,
    quarantinedJobs,
    filteredOutByConstraintsCount,
  };
}

export function createLearnedRuleFromRejection(params: {
  userId: string;
  job: JobListing;
  reasonId: RejectionReasonId;
}): LearnedRule {
  const { userId, job, reasonId } = params;
  const timestamp = 'Just now';

  switch (reasonId) {
    case 'company_type':
      return {
        id: `rule_${Date.now()}_${job.companyType.toLowerCase().replace(/\s+/g, '_')}`,
        userId,
        reasonId,
        label: `Avoid ${job.companyType.toLowerCase()} firms`,
        attributeKey: 'companyType',
        attributeValue: job.companyType,
        sourceJobTitle: job.title,
        sourceCompany: job.company,
        createdAt: timestamp,
        origin: 'explicit_reason',
        active: true,
      };
    case 'stack_mismatch': {
      const targetTech =
        job.missingGaps[0] || job.stack[job.stack.length - 1] || 'Unmatched stack';
      return {
        id: `rule_${Date.now()}_stack_${targetTech.toLowerCase().replace(/\s+/g, '_')}`,
        userId,
        reasonId,
        label: `Avoid roles requiring ${targetTech}`,
        attributeKey: 'stack',
        attributeValue: targetTech,
        sourceJobTitle: job.title,
        sourceCompany: job.company,
        createdAt: timestamp,
        origin: 'explicit_reason',
        active: true,
      };
    }
    case 'work_model_contradiction':
      return {
        id: `rule_${Date.now()}_workmodel`,
        userId,
        reasonId,
        label: `Avoid ${job.workModel.toLowerCase()} listings with unclear office policies`,
        attributeKey: 'workModel',
        attributeValue: job.workModel,
        sourceJobTitle: job.title,
        sourceCompany: job.company,
        createdAt: timestamp,
        origin: 'explicit_reason',
        active: true,
      };
    case 'seniority_mismatch':
      return {
        id: `rule_${Date.now()}_seniority`,
        userId,
        reasonId,
        label: `Avoid ${job.seniority.toLowerCase()} level roles`,
        attributeKey: 'seniority',
        attributeValue: job.seniority,
        sourceJobTitle: job.title,
        sourceCompany: job.company,
        createdAt: timestamp,
        origin: 'explicit_reason',
        active: true,
      };
    case 'salary_range': {
      const newFloor = job.salaryMinUsd + 10000;
      return {
        id: `rule_${Date.now()}_salary`,
        userId,
        reasonId,
        label: `Avoid roles paying under $${Math.round(newFloor / 1000)}k`,
        attributeKey: 'salary',
        attributeValue: String(newFloor),
        sourceJobTitle: job.title,
        sourceCompany: job.company,
        createdAt: timestamp,
        origin: 'explicit_reason',
        active: true,
      };
    }
  }
}

export interface WeakSignalUpdateResult {
  weakSignals: WeakSignalRecord[];
  promotedRule: LearnedRule | null;
}

export function recordWeakRejectionSignal(params: {
  userId: string;
  job: JobListing;
  existingWeakSignals: WeakSignalRecord[];
  existingRules: LearnedRule[];
}): WeakSignalUpdateResult {
  const { userId, job, existingWeakSignals, existingRules } = params;
  const threshold = 3;
  const key = job.companyType;

  const existing = existingWeakSignals.find(
    (s) => s.attributeKey === 'companyType' && s.attributeValue === key
  );

  let updatedRecord: WeakSignalRecord;
  if (existing) {
    const jobIds = existing.jobIds.includes(job.id)
      ? existing.jobIds
      : [...existing.jobIds, job.id];
    updatedRecord = {
      ...existing,
      count: jobIds.length,
      jobIds,
      lastUpdatedAt: 'Just now',
    };
  } else {
    updatedRecord = {
      id: `ws_${key.toLowerCase().replace(/\s+/g, '_')}`,
      attributeKey: 'companyType',
      attributeValue: key,
      count: 1,
      threshold,
      jobIds: [job.id],
      lastUpdatedAt: 'Just now',
    };
  }

  const nextWeakSignals = existing
    ? existingWeakSignals.map((s) => (s.id === existing.id ? updatedRecord : s))
    : [...existingWeakSignals, updatedRecord];

  const alreadyHasRule = existingRules.some(
    (r) =>
      r.userId === userId &&
      r.attributeKey === 'companyType' &&
      r.attributeValue.toLowerCase() === key.toLowerCase()
  );

  if (updatedRecord.count >= threshold && !alreadyHasRule) {
    const promotedRule: LearnedRule = {
      id: `rule_recurrence_${Date.now()}_${key.toLowerCase().replace(/\s+/g, '_')}`,
      userId,
      reasonId: 'company_type',
      label: `Avoid ${key.toLowerCase()} firms (after 3 skipped roles)`,
      attributeKey: 'companyType',
      attributeValue: key,
      sourceJobTitle: job.title,
      sourceCompany: job.company,
      createdAt: 'Just now',
      origin: 'weak_signal_recurrence',
      active: true,
    };
    return {
      weakSignals: nextWeakSignals,
      promotedRule,
    };
  }

  return {
    weakSignals: nextWeakSignals,
    promotedRule: null,
  };
}
