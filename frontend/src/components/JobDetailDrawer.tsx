import {
  RiAlertLine,
  RiBookOpenLine,
  RiCheckboxCircleFill,
  RiExternalLinkLine,
  RiFileCheckLine,
  RiMicLine,
  RiQuillPenLine,
  RiThumbDownLine,
} from '@remixicon/react';
import { useState } from 'react';
import { Chip } from '@/components/base/badges/chip';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { Divider } from '@/components/base/divider/divider';
import { Drawer, DrawerBody, DrawerHeader } from '@/components/base/drawer/drawer';
import {
  Popover,
  PopoverFooter,
  PopoverHeader,
  PopoverTrigger,
} from '@/components/base/popover/popover';
import { Select, SelectItem } from '@/components/base/select/select';
import { cx } from '@/utils/cx';
import { REJECTION_REASONS } from '../data/mockData';
import { PIPELINE_COLUMNS } from '../logic/kanbanHelpers';
import type {
  AgentId,
  JobListing,
  PipelineStage,
  RankedJobResult,
  RejectionReasonId,
} from '../types/career';

interface JobDetailDrawerProps {
  item: RankedJobResult | null;
  stage: PipelineStage;
  isOpen: boolean;
  onClose: () => void;
  onChangeStage: (jobId: string, stage: PipelineStage) => void;
  onRejectWithReason: (job: JobListing, reasonId: RejectionReasonId) => void;
  onRejectWithoutReason: (job: JobListing) => void;
  onOpenAtsForJob: (job: JobListing) => void;
  onOpenCoachForJob: (agentId: AgentId, job: JobListing) => void;
}

type IconProps = { className?: string; 'aria-hidden'?: boolean | 'true' | 'false' };

const StudyPlanIcon = (props: IconProps) => (
  <RiBookOpenLine {...props} className={cx(props.className, 'text-[#3A86FF]')} />
);

const InterviewIcon = (props: IconProps) => (
  <RiMicLine {...props} className={cx(props.className, 'text-[#FF8000]')} />
);

const CoverLetterIcon = (props: IconProps) => (
  <RiQuillPenLine {...props} className={cx(props.className, 'text-[#0A0A0A]')} />
);

const RejectRedIcon = (props: IconProps) => (
  <RiThumbDownLine {...props} className={cx(props.className, 'text-[#FF5531]')} />
);

export function JobDetailDrawer({
  item,
  stage,
  isOpen,
  onClose,
  onChangeStage,
  onRejectWithReason,
  onRejectWithoutReason,
  onOpenAtsForJob,
  onOpenCoachForJob,
}: JobDetailDrawerProps) {
  const [rejectPopoverOpen, setRejectPopoverOpen] = useState(false);

  return (
    <Drawer
      placement="end"
      size="lg"
      isOpen={isOpen && item !== null}
      onOpenChange={(open) => {
        if (!open) {
          setRejectPopoverOpen(false);
          onClose();
        }
      }}
      aria-label={item ? `${item.job.title} details` : 'Job details'}
    >
      {item && (
        <>
          <DrawerHeader
            title={item.job.title}
            description={`${item.job.company} · ${item.job.companyType} · ${item.job.workModel} · ${item.job.salaryRange}`}
          />

          <DrawerBody className="flex flex-col gap-5 py-2">
            {/* Fit Summary + Pipeline Stage Control + Dismiss */}
            <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-4 flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Chip
                  variant="subtle"
                  color="gray"
                  className="gap-1.5 border border-border-button-default bg-background-primary-default px-2.5 py-1 text-[13px] font-medium text-[#0A0A0A] tabular-nums"
                >
                  <RiCheckboxCircleFill
                    className="size-4 text-[#06BD1B] shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Meets {item.metCount} of {item.totalCount} requirements
                  </span>
                </Chip>
                <span className="text-[13px] font-medium text-[#3F3F46] tabular-nums">
                  {item.job.seniority} · Posted {item.job.postedAt}
                </span>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3">
                <Select
                  label="Pipeline stage"
                  size="sm"
                  selectedKey={stage}
                  onSelectionChange={(key) => {
                    if (key !== null) {
                      onChangeStage(item.job.id, String(key) as PipelineStage);
                    }
                  }}
                  triggerClassName="min-w-[180px]"
                >
                  {PIPELINE_COLUMNS.map((col) => (
                    <SelectItem key={col.id} id={col.id} textValue={col.label}>
                      {col.label}
                    </SelectItem>
                  ))}
                </Select>

                <PopoverTrigger
                  isOpen={rejectPopoverOpen}
                  onOpenChange={setRejectPopoverOpen}
                >
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={RejectRedIcon}
                    aria-label={`Not for me: ${item.job.title} at ${item.job.company}`}
                    className="text-[#3F3F46] hover:text-[#0A0A0A] hover:border-[#FF5531]"
                  >
                    Not for me
                  </Button>

                  <Popover placement="bottom end" className="w-[330px]">
                    <PopoverHeader
                      title="Tell us why (optional)"
                      description="Picking a reason saves a preference rule. Skipping hides only this role."
                    />

                    <div className="flex flex-wrap gap-1.5">
                      {REJECTION_REASONS.map((reason) => (
                        <Button
                          key={reason.id}
                          variant="secondary"
                          size="small"
                          onClick={() => {
                            onRejectWithReason(item.job, reason.id);
                            setRejectPopoverOpen(false);
                            onClose();
                          }}
                          className="text-[13px] font-medium"
                        >
                          {reason.label}
                        </Button>
                      ))}
                    </div>

                    <Divider />

                    <PopoverFooter className="justify-between">
                      <Button
                        variant="ghost"
                        size="small"
                        onClick={() => setRejectPopoverOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={() => {
                          onRejectWithoutReason(item.job);
                          setRejectPopoverOpen(false);
                          onClose();
                        }}
                      >
                        Skip
                      </Button>
                    </PopoverFooter>
                  </Popover>
                </PopoverTrigger>
              </div>
            </div>

            {item.contradictionDetected && (
              <div className="rounded-xl border border-[#FFBF00] bg-status-yellow-background px-3.5 py-2.5 text-[13px] font-medium text-[#0A0A0A] flex items-start gap-2">
                <RiAlertLine
                  className="size-4 text-[#0A0A0A] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  Heads up: the title says "{item.job.advertisedWorkModel}", but the full description requires {item.job.location}.
                </span>
              </div>
            )}

            {item.demotedByRule && (
              <div className="rounded-xl border border-border-button-default bg-background-secondary-default px-3.5 py-2.5 text-[13px] font-medium text-[#18181B]">
                Ranked lower because of your saved preference:{' '}
                <strong className="font-semibold text-[#0A0A0A]">
                  {item.demotedByRule.label}
                </strong>
                .
              </div>
            )}

            {/* Next-Step Actions: Single Mint Primary CTA + 3 Neutral Secondary Buttons */}
            <div className="space-y-2.5">
              <div className="text-[13px] font-medium text-[#3F3F46]">
                Next steps for this role
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  variant="primary"
                  size="medium"
                  leadingIcon={RiFileCheckLine}
                  onClick={() => {
                    onClose();
                    onOpenAtsForJob(item.job);
                  }}
                  className="w-full justify-center"
                >
                  Check ATS
                </Button>

                <Button
                  variant="secondary"
                  size="medium"
                  leadingIcon={StudyPlanIcon}
                  onClick={() => {
                    onClose();
                    onOpenCoachForJob('gaps-guide', item.job);
                  }}
                  className="w-full justify-center"
                >
                  Study Plan
                </Button>

                <Button
                  variant="secondary"
                  size="medium"
                  leadingIcon={InterviewIcon}
                  onClick={() => {
                    onClose();
                    onOpenCoachForJob('interview-coach', item.job);
                  }}
                  className="w-full justify-center"
                >
                  Practice Interview
                </Button>

                <Button
                  variant="secondary"
                  size="medium"
                  leadingIcon={CoverLetterIcon}
                  onClick={() => {
                    onClose();
                    onOpenCoachForJob('cover-letter', item.job);
                  }}
                  className="w-full justify-center"
                >
                  Draft Cover Letter
                </Button>
              </div>
            </div>

            <Divider />

            {/* Side-by-Side Evidence Cards */}
            <div className="space-y-2.5">
              <h3 className="text-[16px] font-semibold text-[#0A0A0A]">
                Why this role matches your background
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-4 space-y-1.5">
                  <div className="text-[13px] font-semibold text-[#0A0A0A]">
                    From your resume
                  </div>
                  <p className="text-[14px] font-normal text-[#18181B] leading-relaxed">
                    "{item.job.resumeExcerpt}"
                  </p>
                </div>
                <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-4 space-y-1.5">
                  <div className="text-[13px] font-semibold text-[#0A0A0A]">
                    Role requirement
                  </div>
                  <p className="text-[14px] font-normal text-[#18181B] leading-relaxed">
                    "{item.job.jobExcerpt}"
                  </p>
                </div>
              </div>
            </div>

            {/* Skills to Build */}
            <div className="space-y-2">
              <h3 className="text-[16px] font-semibold text-[#0A0A0A]">
                Skills to build
              </h3>
              {item.job.missingGaps.length === 0 ? (
                <p className="text-[14px] font-normal text-[#18181B]">
                  Your current resume covers all listed requirements.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {item.job.missingGaps.map((gap) => (
                    <Chip
                      key={gap}
                      variant="subtle"
                      color="gray"
                      className="border border-border-button-default bg-background-primary-default px-2.5 text-[13px] font-medium text-[#0A0A0A]"
                    >
                      {gap}
                    </Chip>
                  ))}
                </div>
              )}
            </div>

            {/* Role Overview & Stack */}
            <div className="space-y-2">
              <h3 className="text-[16px] font-semibold text-[#0A0A0A]">
                Role overview
              </h3>
              <p className="text-[14px] font-normal text-[#18181B] leading-relaxed">
                {item.job.description}
              </p>
              <p className="text-[13px] font-medium text-[#3F3F46] pt-1">
                <span className="font-semibold text-[#0A0A0A]">Core stack: </span>
                {item.job.stack.join(' · ')}
              </p>
            </div>

            <Divider />

            {/* Location & Verified Source Footer */}
            <div className="flex items-center justify-between gap-3 pb-2">
              <span className="text-[13px] font-medium text-[#3F3F46]">
                Location: {item.job.location}
              </span>
              <ButtonLink
                href={item.job.originalUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="ghost"
                size="small"
                trailingIcon={RiExternalLinkLine}
                className="text-[13px] font-medium text-[#0A0A0A] hover:underline"
              >
                Verified source
              </ButtonLink>
            </div>
          </DrawerBody>
        </>
      )}
    </Drawer>
  );
}
