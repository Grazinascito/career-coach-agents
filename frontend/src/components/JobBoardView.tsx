import {
  RiAddLine,
  RiArrowDownSLine,
  RiArrowUpSLine,
  RiCheckboxCircleFill,
  RiDraggable,
  RiRefreshLine,
  RiSearchLine,
  RiShieldFlashLine,
} from '@remixicon/react';
import { type DragEvent, useMemo, useState } from 'react';
import { Chip } from '@/components/base/badges/chip';
import { Counter } from '@/components/base/badges/counter';
import { Button } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import { Select, SelectItem } from '@/components/base/select/select';
import { cx } from '@/utils/cx';
import {
  filterAndSortKanbanJobs,
  PIPELINE_COLUMNS,
} from '../logic/kanbanHelpers';
import type {
  AgentId,
  AtsDiagnosisReport,
  JobListing,
  KanbanSortOption,
  PipelineStage,
  RankedJobResult,
  RejectionReasonId,
  SecurityReviewItem,
} from '../types/career';
import { AddJobModal } from './AddJobModal';
import { JobDetailDrawer } from './JobDetailDrawer';

interface JobBoardViewProps {
  rankedJobs: RankedJobResult[];
  quarantinedJobs: SecurityReviewItem[];
  filteredOutByConstraintsCount: number;
  jobStages: Record<string, PipelineStage>;
  inProgressLabels: Record<string, string>;
  savedDiagnosis: AtsDiagnosisReport | null;
  hiddenJobsCount: number;
  lastFeedbackNotice: string | null;
  onMoveJobToStage: (jobId: string, nextStage: PipelineStage) => void;
  onAddExternalJob: (payload: {
    rawText: string;
    overrideTitle?: string;
    overrideCompany?: string;
    sourceUrl?: string;
    stage: PipelineStage;
  }) => void;
  onRejectWithReason: (job: JobListing, reasonId: RejectionReasonId) => void;
  onRejectWithoutReason: (job: JobListing) => void;
  onRestoreHiddenJobs: () => void;
  onOpenAtsForJob: (job: JobListing) => void;
  onOpenCoachForJob: (agentId: AgentId, job: JobListing) => void;
}

export function JobBoardView({
  rankedJobs,
  quarantinedJobs,
  filteredOutByConstraintsCount,
  jobStages,
  inProgressLabels,
  savedDiagnosis,
  hiddenJobsCount,
  lastFeedbackNotice,
  onMoveJobToStage,
  onAddExternalJob,
  onRejectWithReason,
  onRejectWithoutReason,
  onRestoreHiddenJobs,
  onOpenAtsForJob,
  onOpenCoachForJob,
}: JobBoardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<KanbanSortOption>('best_fit');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [activeDrawerJobId, setActiveDrawerJobId] = useState<string | null>(null);
  const [draggingJobId, setDraggingJobId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<PipelineStage | null>(null);
  const [showSafetyReview, setShowSafetyReview] = useState(false);

  const visibleJobs = useMemo(
    () => filterAndSortKanbanJobs(rankedJobs, searchQuery, sortBy),
    [rankedJobs, searchQuery, sortBy]
  );

  const groupedByColumn = useMemo(() => {
    const groups: Record<PipelineStage, RankedJobResult[]> = {
      recommended: [],
      saved: [],
      applied: [],
      in_progress: [],
    };
    for (const item of visibleJobs) {
      const stage: PipelineStage = jobStages[item.job.id] ?? 'recommended';
      groups[stage].push(item);
    }
    return groups;
  }, [visibleJobs, jobStages]);

  const activeDrawerItem = activeDrawerJobId
    ? rankedJobs.find((item) => item.job.id === activeDrawerJobId) ?? null
    : null;

  const handleDragStart = (e: DragEvent<HTMLElement>, jobId: string) => {
    setDraggingJobId(jobId);
    e.dataTransfer.setData('text/plain', jobId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: DragEvent<HTMLElement>, stage: PipelineStage) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== stage) {
      setDragOverColumn(stage);
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>, stage: PipelineStage) => {
    e.preventDefault();
    const jobId = e.dataTransfer.getData('text/plain') || draggingJobId;
    if (jobId) {
      onMoveJobToStage(jobId, stage);
    }
    setDraggingJobId(null);
    setDragOverColumn(null);
  };

  const handleDragEnd = () => {
    setDraggingJobId(null);
    setDragOverColumn(null);
  };

  const renderContextualPill = (item: RankedJobResult, stage: PipelineStage) => {
    if (stage === 'recommended') {
      if (item.demotedByRule) {
        return (
          <Chip
            variant="subtle"
            color="soft"
            className="px-2 py-0.5 text-[13px] font-medium text-[#3F3F46] border border-border-button-default"
          >
            Moved down
          </Chip>
        );
      }
      return (
        <Chip
          variant="subtle"
          color="gray"
          className="gap-1.5 border border-border-button-default bg-background-secondary-default px-2 py-0.5 text-[13px] font-medium text-[#0A0A0A] tabular-nums"
        >
          <RiCheckboxCircleFill
            className="size-3.5 text-[#06BD1B] shrink-0"
            aria-hidden="true"
          />
          <span>
            {item.metCount}/{item.totalCount} requirements
          </span>
        </Chip>
      );
    }

    if (stage === 'saved') {
      const hasAtsAudit = savedDiagnosis?.targetJobId === item.job.id;
      return (
        <Chip
          variant="subtle"
          color={hasAtsAudit ? 'lime' : 'gray'}
          className={cx(
            'px-2 py-0.5 text-[13px] font-medium',
            !hasAtsAudit &&
              'border border-border-button-default bg-background-secondary-default text-[#3F3F46]'
          )}
        >
          {hasAtsAudit ? 'ATS checked' : 'Ready for ATS'}
        </Chip>
      );
    }

    if (stage === 'applied') {
      return (
        <Chip
          variant="subtle"
          color="blue"
          className="px-2 py-0.5 text-[13px] font-medium tabular-nums"
        >
          Applied · {item.job.postedAt}
        </Chip>
      );
    }

    const milestone = inProgressLabels[item.job.id] || 'Recruiter screen';
    return (
      <Chip
        variant="subtle"
        color="orange"
        className="px-2 py-0.5 text-[13px] font-medium"
      >
        {milestone}
      </Chip>
    );
  };

  return (
    <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-8 py-6 space-y-5">
      {/* Top Page Title + Clean 3-Control Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-[24px] leading-[32px] font-bold text-[#0A0A0A] tracking-[-0.02em]">
              Jobs
            </h1>
            {hiddenJobsCount > 0 && (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiRefreshLine}
                onClick={onRestoreHiddenJobs}
                className="h-7 px-2.5 text-[13px] font-medium text-[#3F3F46] hover:text-[#0A0A0A]"
              >
                <span className="tabular-nums">Restore hidden ({hiddenJobsCount})</span>
              </Button>
            )}
          </div>
          <p className="text-[13px] font-medium text-[#3F3F46] mt-1 tabular-nums">
            {visibleJobs.length}{' '}
            {visibleJobs.length === 1 ? 'role' : 'roles'} in your pipeline
            {filteredOutByConstraintsCount > 0 && (
              <>
                {' '}
                · {filteredOutByConstraintsCount} filtered automatically by your saved preferences
              </>
            )}
          </p>
        </div>

        {/* Exact 3 Controls: Search Input, Sort Dropdown, Single Primary Mint "+ Add job" CTA */}
        <div
          aria-label="Job board toolbar"
          className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 w-full xl:w-auto"
        >
          <Input
            aria-label="Search by role or company"
            placeholder="Search by role or company..."
            leadingIcon={RiSearchLine}
            value={searchQuery}
            onChange={setSearchQuery}
            className="w-full sm:w-[260px]"
            fieldClassName="bg-background-primary-default border border-border-button-default h-9"
          />

          <Select
            aria-label="Sort jobs"
            selectedKey={sortBy}
            onSelectionChange={(key) => {
              if (key !== null) setSortBy(String(key) as KanbanSortOption);
            }}
            triggerClassName="h-9 min-w-[146px] text-[13px] font-medium text-[#0A0A0A]"
          >
            <SelectItem id="best_fit" textValue="Best fit">
              Best fit
            </SelectItem>
            <SelectItem id="most_recent" textValue="Most recent">
              Most recent
            </SelectItem>
          </Select>

          <Button
            variant="primary"
            size="medium"
            leadingIcon={RiAddLine}
            onClick={() => setAddModalOpen(true)}
            className="shrink-0 font-semibold"
          >
            Add job
          </Button>
        </div>
      </div>

      {/* Feedback Banner */}
      {lastFeedbackNotice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-border-button-default bg-background-primary-default px-4 py-2.5 text-[13px] font-medium text-[#18181B] flex items-center gap-2"
        >
          <RiCheckboxCircleFill
            className="size-4 text-[#06BD1B] shrink-0"
            aria-hidden="true"
          />
          <span>{lastFeedbackNotice}</span>
        </div>
      )}

      {/* 4-Column Full-Width Kanban Pipeline Board */}
      <div
        data-testid="kanban-board"
        className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start"
      >
        {PIPELINE_COLUMNS.map((col) => {
          const columnItems = groupedByColumn[col.id];
          const isDropTarget = dragOverColumn === col.id;

          return (
            <section
              key={col.id}
              data-testid={`kanban-column-${col.id}`}
              aria-label={`${col.label} column`}
              onDragOver={(e) => handleDragOver(e, col.id)}
              onDragLeave={() => {
                if (dragOverColumn === col.id) setDragOverColumn(null);
              }}
              onDrop={(e) => handleDrop(e, col.id)}
              className={cx(
                'rounded-2xl border p-3 flex flex-col gap-3 min-h-[520px] transition-colors',
                isDropTarget
                  ? 'border-[#00DDB3] bg-[#00DDB3]/10'
                  : 'border-border-button-default bg-[#F2F3F5]/70'
              )}
            >
              {/* Column Header */}
              <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
                <h2 className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A]">
                  {col.label}
                </h2>
                <Counter
                  color="neutral"
                  data-testid={`column-count-${col.id}`}
                  className="bg-background-primary-default border border-border-button-default px-2 py-0.5 text-[13px] font-semibold text-[#3F3F46] tabular-nums"
                >
                  {columnItems.length}
                </Counter>
              </div>

              {/* Column Cards */}
              {columnItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border-button-default bg-background-primary-default/70 px-3.5 py-6 text-center text-[13px] font-medium text-[#3F3F46]">
                  {searchQuery.trim()
                    ? 'No matching roles in this column.'
                    : col.emptyHint}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {columnItems.map((item) => {
                    const { job } = item;
                    const isDragging = draggingJobId === job.id;

                    return (
                      <article
                        key={job.id}
                        data-testid={`kanban-card-${job.id}`}
                        draggable
                        onDragStart={(e) => handleDragStart(e, job.id)}
                        onDragEnd={handleDragEnd}
                        className={cx(
                          'group rounded-xl border border-border-button-default bg-background-primary-default transition-colors hover:border-[#0A0A0A]/50',
                          isDragging && 'opacity-50 border-[#0A0A0A]'
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveDrawerJobId(job.id)}
                          className="w-full text-left p-3.5 flex flex-col gap-2 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-border-focus-ring"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-[14px] leading-[20px] font-semibold text-[#0A0A0A]">
                              {job.title}
                            </h3>
                            <RiDraggable
                              className="size-4 shrink-0 text-[#3F3F46] opacity-40 group-hover:opacity-100 mt-0.5"
                              aria-hidden="true"
                            />
                          </div>

                          <div className="space-y-0.5">
                            <div className="text-[13px] leading-[18px] font-medium text-[#3F3F46]">
                              {job.company}
                            </div>
                            <div className="text-[13px] leading-[18px] font-medium text-[#3F3F46] tabular-nums">
                              {job.workModel} · {job.salaryRange}
                            </div>
                          </div>

                          <div className="pt-1 flex items-center">
                            {renderContextualPill(item, col.id)}
                          </div>
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Discreet Safety Review Disclosure (US-008) */}
      {quarantinedJobs.length > 0 && (
        <div className="rounded-2xl border border-border-button-default bg-background-primary-default overflow-hidden">
          <button
            type="button"
            onClick={() => setShowSafetyReview((prev) => !prev)}
            aria-expanded={showSafetyReview}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-background-secondary-default transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[#0A0A0A]">
              <RiShieldFlashLine
                className="size-4 text-[#FF5531] shrink-0"
                aria-hidden="true"
              />
              <span>
                Safety review ({quarantinedJobs.length} suspicious listing hidden)
              </span>
            </span>
            {showSafetyReview ? (
              <RiArrowUpSLine className="size-4 text-[#3F3F46]" aria-hidden="true" />
            ) : (
              <RiArrowDownSLine className="size-4 text-[#3F3F46]" aria-hidden="true" />
            )}
          </button>

          {showSafetyReview && (
            <div className="px-4 pb-4 pt-2.5 border-t border-separator-border space-y-2">
              {quarantinedJobs.map((q) => (
                <div key={q.job.id} className="space-y-1">
                  <p className="text-[13px] font-semibold text-[#0A0A0A]">
                    {q.job.title} — {q.job.company}
                  </p>
                  <p className="text-[13px] font-medium text-[#3F3F46]">
                    Hidden because the job description contained text trying to override ranking rules. It was kept off your board.
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Slide-Over Job Detail Drawer */}
      <JobDetailDrawer
        item={activeDrawerItem}
        stage={
          activeDrawerItem
            ? jobStages[activeDrawerItem.job.id] ?? 'recommended'
            : 'recommended'
        }
        isOpen={activeDrawerItem !== null}
        onClose={() => setActiveDrawerJobId(null)}
        onChangeStage={onMoveJobToStage}
        onRejectWithReason={onRejectWithReason}
        onRejectWithoutReason={onRejectWithoutReason}
        onOpenAtsForJob={onOpenAtsForJob}
        onOpenCoachForJob={onOpenCoachForJob}
      />

      {/* Add External Job Modal */}
      <AddJobModal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAddExternalJob={onAddExternalJob}
      />
    </div>
  );
}
