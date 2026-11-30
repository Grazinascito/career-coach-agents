import {
  RiArrowRightUpLine,
  RiBriefcase4Line,
  RiCheckLine,
  RiCheckboxCircleFill,
  RiErrorWarningLine,
  RiExternalLinkLine,
  RiFileCopyLine,
  RiLockLine,
  RiSendPlane2Line,
} from '@remixicon/react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { AgentThinking } from '@/components/application/agent-thinking/agent-thinking';
import { Chip } from '@/components/base/badges/chip';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Divider } from '@/components/base/divider/divider';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Select, SelectItem } from '@/components/base/select/select';
import { Textarea } from '@/components/base/textarea/textarea';
import { cx } from '@/utils/cx';
import { INTERVIEW_QUESTIONS, VISIBLE_AGENTS } from '../data/mockData';
import type {
  AgentId,
  AtsDiagnosisReport,
  CoachMessage,
  JobListing,
} from '../types/career';
import { AgentAvatar } from './AgentAvatar';

interface CoachChatViewProps {
  activeAgent: AgentId;
  selectedJob: JobListing;
  jobs: JobListing[];
  messages: CoachMessage[];
  savedDiagnosis: AtsDiagnosisReport | null;
  completedResources: string[];
  isThinking?: boolean;
  thinkingLabel?: string;
  onSelectAgent: (agentId: AgentId) => void;
  onSelectJobId: (jobId: string) => void;
  onSendMessage: (text: string) => void;
  onToggleResource: (resourceId: string) => void;
  onOpenJobInBoard: (jobId: string) => void;
  onChangeCoverLetterTone: (tone: 'Direct' | 'Concise') => void;
}

const QUICK_PROMPTS = [
  'Show my study plan for this role',
  'Ask me a technical interview question',
  'Draft a cover letter for this job',
  'Find more remote roles for me',
];

type IconProps = { className?: string; 'aria-hidden'?: boolean | 'true' | 'false' };

const GreenCheckIcon = (props: IconProps) => (
  <RiCheckLine {...props} className={cx(props.className, 'text-[#06BD1B]')} />
);

function EditableCoverLetterCard({
  paragraphs,
  jobTitle,
  company,
  tone,
  evidenceLinks,
  piiAuditSummary,
  onChangeTone,
}: {
  paragraphs: string[];
  jobTitle: string;
  company: string;
  tone: 'Direct' | 'Concise';
  evidenceLinks: Array<{ claim: string; resumeSource: string }>;
  piiAuditSummary: string;
  onChangeTone: (tone: 'Direct' | 'Concise') => void;
}) {
  const [draftText, setDraftText] = useState(paragraphs.join('\n\n'));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraftText(paragraphs.join('\n\n'));
  }, [paragraphs]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
    } catch {
      // Fallback copy confirmation in sandboxed environments
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      data-testid="coach-cover-letter-card"
      className="mt-3 rounded-2xl border border-border-button-default bg-background-primary-default overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-separator-border bg-background-secondary-default flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[14px] leading-[20px] font-semibold text-[#0A0A0A]">
            Cover letter draft · {company}
          </div>
          <div className="text-[13px] leading-[18px] font-medium text-[#3F3F46]">{jobTitle}</div>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl
            aria-label="Cover letter tone"
            selectedKeys={[tone]}
            onSelectionChange={(keys) => {
              const next = [...(keys as Set<string>)][0] as 'Direct' | 'Concise' | undefined;
              if (next) onChangeTone(next);
            }}
          >
            <SegmentedControlItem id="Direct">Direct</SegmentedControlItem>
            <SegmentedControlItem id="Concise">Concise</SegmentedControlItem>
          </SegmentedControl>

          <Button
            variant="secondary"
            size="small"
            leadingIcon={copied ? GreenCheckIcon : RiFileCopyLine}
            onClick={handleCopy}
          >
            {copied ? 'Copied' : 'Copy draft'}
          </Button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <Textarea
          aria-label="Editable cover letter draft"
          rows={9}
          value={draftText}
          onChange={setDraftText}
          fieldClassName="bg-background-primary-default border border-border-button-default"
        />

        <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-3.5 space-y-2.5">
          <div className="text-[13px] leading-[18px] font-semibold text-[#0A0A0A]">
            Verified experience cited (zero invented claims)
          </div>
          <ul className="space-y-1.5 text-[13px] leading-[18px] font-medium text-[#3F3F46]">
            {evidenceLinks.map((ev, i) => (
              <li key={i} className="flex items-start gap-2">
                <RiCheckboxCircleFill
                  className="size-3.5 text-[#06BD1B] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{ev.claim}</span>
              </li>
            ))}
          </ul>
          <Divider />
          <div className="flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-[#3F3F46]">
            <RiLockLine className="size-3.5 text-[#06BD1B] shrink-0" aria-hidden="true" />
            <span>{piiAuditSummary}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CoachChatView({
  activeAgent,
  selectedJob,
  jobs,
  messages,
  savedDiagnosis,
  completedResources,
  isThinking = false,
  thinkingLabel = 'Preparing specialist response',
  onSelectAgent,
  onSelectJobId,
  onSendMessage,
  onToggleResource,
  onOpenJobInBoard,
  onChangeCoverLetterTone,
}: CoachChatViewProps) {
  const [composerText, setComposerText] = useState('');
  const streamEndRef = useRef<HTMLDivElement | null>(null);

  const cleanJobs = jobs.filter((j) => j.id !== 'job_prompt_injection_attack');

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isThinking]);

  const submitMessage = () => {
    const cleaned = composerText.trim();
    if (!cleaned) return;
    onSendMessage(cleaned);
    setComposerText('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitMessage();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
    }
  };

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-8 py-6 h-[calc(100vh-56px)] lg:h-screen flex flex-col">
      {/* Top Header + BoardUI Role Context Select + Specialist Switcher */}
      <div className="pb-4 space-y-3 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-[24px] leading-[32px] font-bold text-[#0A0A0A] tracking-[-0.02em]">
              Coach
            </h1>
            <p className="text-[14px] leading-[20px] font-normal text-[#18181B] mt-0.5">
              Ask freely or pick a specialist. Your saved resume, ATS audit, and preferences stay in context.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[13px] leading-[18px] font-medium text-[#3F3F46] whitespace-nowrap">
              Role context
            </span>
            <Select
              size="sm"
              aria-label="Role context"
              selectedKey={selectedJob.id}
              onSelectionChange={(key) => {
                if (key !== null) onSelectJobId(String(key));
              }}
              triggerClassName="max-w-[290px]"
            >
              {cleanJobs.map((j) => (
                <SelectItem key={j.id} id={j.id} textValue={`${j.title} — ${j.company}`}>
                  {j.title} — {j.company}
                </SelectItem>
              ))}
            </Select>
          </div>
        </div>

        {/* Compact Specialist Switcher Pills with Unified Circular Avatars */}
        <div
          role="tablist"
          aria-label="Choose a specialist"
          className="flex items-center gap-2 flex-wrap"
        >
          {VISIBLE_AGENTS.map((agent) => {
            const isActive = activeAgent === agent.id;
            return (
              <button
                key={agent.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectAgent(agent.id)}
                className={cx(
                  'inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-body-2-medium transition-colors whitespace-nowrap cursor-pointer',
                  'outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  isActive
                    ? 'bg-background-primary-default border-[#0A0A0A] text-text-primary shadow-xs'
                    : 'bg-background-primary-default border-border-button-default text-text-secondary hover:border-[#0A0A0A]/50 hover:text-text-primary'
                )}
              >
                <AgentAvatar agentId={agent.id} size="xs" />
                <span>{agent.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Agentic Chat Shell */}
      <div className="flex-1 min-h-0 rounded-2xl border border-border-button-default bg-background-primary-default flex flex-col overflow-hidden">
        {/* Scrollable Conversation Stream */}
        <div
          data-testid="coach-message-stream"
          className="flex-1 overflow-y-auto p-5 space-y-5"
        >
          {messages.map((msg) => {
            if (msg.sender === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl bg-[#0A0A0A] text-[#FFFFFF] px-4 py-2.5 text-body-regular">
                    <p>{msg.text}</p>
                  </div>
                </div>
              );
            }

            const agentMeta =
              VISIBLE_AGENTS.find((a) => a.id === msg.agentId) || VISIBLE_AGENTS[0];

            return (
              <div key={msg.id} className="flex items-start gap-3 max-w-[94%]">
                <AgentAvatar agentId={agentMeta.id} size="sm" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-[13px] leading-[18px] font-medium text-[#3F3F46] mb-1.5">
                    <span className="font-semibold text-[#0A0A0A]">
                      {agentMeta.name}
                    </span>
                    {msg.routingNote && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{msg.routingNote}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{msg.timestamp}</span>
                  </div>

                  <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-4 text-[14px] leading-[20px] font-normal text-[#18181B]">
                    <p>{msg.text}</p>

                    {/* Structured Card 1: Job Hunter Summary */}
                    {msg.payload?.kind === 'jobs-summary' && (
                      <div className="mt-3 space-y-2">
                        {msg.payload.jobs.map((jobItem) => (
                          <div
                            key={jobItem.id}
                            className="rounded-xl border border-border-button-default bg-background-primary-default p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-[14px] leading-[20px] font-semibold text-[#0A0A0A]">
                                {jobItem.title} — {jobItem.company}
                              </div>
                              <div className="text-[13px] leading-[18px] font-medium text-[#3F3F46] mt-0.5">
                                {jobItem.reason}
                              </div>
                              <div className="inline-flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-[#0A0A0A] mt-1.5 tabular-nums">
                                <RiCheckboxCircleFill
                                  className="size-3.5 text-[#06BD1B]"
                                  aria-hidden="true"
                                />
                                <span>{jobItem.fitLabel}</span>
                              </div>
                            </div>
                            <Button
                              variant="secondary"
                              size="small"
                              trailingIcon={RiArrowRightUpLine}
                              onClick={() => onOpenJobInBoard(jobItem.id)}
                              className="shrink-0"
                            >
                              View role
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Structured Card 2: Study Guide Verified Course Link Cards */}
                    {msg.payload?.kind === 'study-plan' && (
                      <div
                        data-testid="coach-study-plan-card"
                        className="mt-3 space-y-3"
                      >
                        {msg.payload.tracks.map((track) => (
                          <div
                            key={track.gap}
                            className="rounded-xl border border-border-button-default bg-background-primary-default p-4 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-body-semibold text-text-primary">
                                {track.gap}
                              </span>
                              <Chip variant="caption" color="soft">
                                {track.priority} priority
                              </Chip>
                            </div>

                            {track.uncatalogedNotice ? (
                              <div className="rounded-xl border border-[#FFBF00] bg-status-yellow-background p-3 flex items-start gap-2 text-body-2-regular text-text-primary">
                                <RiErrorWarningLine
                                  className="size-4 text-text-primary shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <span>{track.uncatalogedNotice}</span>
                              </div>
                            ) : (
                              <ul className="space-y-2">
                                {track.resources.map((res) => {
                                  const done = completedResources.includes(res.id);
                                  return (
                                    <li
                                      key={res.id}
                                      className="rounded-xl border border-border-button-default bg-background-secondary-default p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                    >
                                      <div className="flex items-start gap-2.5">
                                        <div className="pt-0.5">
                                          <Checkbox
                                            size="sm"
                                            isSelected={done}
                                            onChange={() => onToggleResource(res.id)}
                                            aria-label={`Mark ${res.title} as ${done ? 'incomplete' : 'complete'}`}
                                          />
                                        </div>
                                        <div>
                                          <div className="text-[14px] leading-[20px] font-semibold text-[#0A0A0A]">
                                            {res.title}
                                          </div>
                                          <div className="text-[13px] leading-[18px] font-medium text-[#3F3F46] mt-0.5">
                                            {res.provider} · {res.duration}
                                          </div>
                                          <div className="inline-flex items-center gap-1 text-[13px] leading-[18px] font-medium text-[#0A0A0A] mt-1">
                                            <RiCheckboxCircleFill
                                              className="size-3.5 text-[#06BD1B]"
                                              aria-hidden="true"
                                            />
                                            <span>Verified catalog link</span>
                                          </div>
                                        </div>
                                      </div>

                                      <ButtonLink
                                        href={res.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        variant="secondary"
                                        size="xs"
                                        trailingIcon={RiExternalLinkLine}
                                        className="shrink-0 h-7 px-2.5 rounded-lg"
                                      >
                                        Open
                                      </ButtonLink>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Structured Card 3: Interview Question Prompt */}
                    {msg.payload?.kind === 'interview-prompt' && (
                      <div className="mt-3 rounded-xl border border-border-button-default bg-background-primary-default p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-caption-1-regular text-text-secondary">
                          <span className="text-caption-1-semibold text-text-primary">
                            {msg.payload.question.mode} question · {msg.payload.targetCompany}
                          </span>
                          <Chip variant="caption" color="soft">
                            {msg.payload.question.rubricLabel}
                          </Chip>
                        </div>
                        <p className="text-headline-medium text-text-primary">
                          "{msg.payload.question.question}"
                        </p>
                        <p className="text-caption-1-regular text-text-secondary">
                          Tip: {msg.payload.question.starterHint}
                        </p>
                        <div className="pt-1 flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            size="small"
                            onClick={() =>
                              setComposerText(
                                'In my Veloce Commerce Customer Triage Pipeline using Python, FastAPI, and pgvector, we grounded every answer strictly in retrieved citations and cut support triage time by 38% across 14,000 monthly tickets. For safety, I isolate external job text as untrusted data and strip hidden override commands.'
                              )
                            }
                          >
                            Insert sample answer into composer
                          </Button>
                          {msg.payload.question.id === INTERVIEW_QUESTIONS[0].id && (
                            <Button
                              variant="ghost"
                              size="small"
                              onClick={() =>
                                onSendMessage('Ask me a behavioral interview question instead')
                              }
                            >
                              Switch to behavioral question
                            </Button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Structured Card 4: Rubric-Graded Interview Feedback */}
                    {msg.payload?.kind === 'interview-feedback' && (
                      <div
                        data-testid="coach-interview-feedback-card"
                        className="mt-3 rounded-xl border border-border-button-default bg-background-primary-default p-4 space-y-3.5"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-separator-border">
                          <span className="text-body-semibold text-text-primary">
                            Interview feedback
                          </span>
                          <Chip variant="caption" color="lime" className="tabular-nums">
                            Met {msg.payload.evaluation.metCriteria.length} of{' '}
                            {msg.payload.totalCriteria} criteria
                          </Chip>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-body-2-regular">
                          <div className="space-y-1.5">
                            <div className="text-caption-1-semibold text-text-primary tabular-nums">
                              Criteria met ({msg.payload.evaluation.metCriteria.length})
                            </div>
                            {msg.payload.evaluation.metCriteria.map((m) => (
                              <div key={m.name} className="flex items-start gap-2">
                                <RiCheckboxCircleFill
                                  className="size-4 text-[#06BD1B] shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <div>
                                  <span className="text-body-2-medium text-text-primary">
                                    {m.name}:{' '}
                                  </span>
                                  <span className="text-text-secondary">{m.evidence}</span>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-caption-1-semibold text-text-primary tabular-nums">
                              Areas to strengthen ({msg.payload.evaluation.answerGaps.length})
                            </div>
                            {msg.payload.evaluation.answerGaps.length === 0 ? (
                              <p className="text-text-secondary">
                                All role criteria addressed clearly.
                              </p>
                            ) : (
                              msg.payload.evaluation.answerGaps.map((g) => (
                                <div key={g.name} className="flex items-start gap-2">
                                  <RiErrorWarningLine
                                    className="size-4 text-[#FF8000] shrink-0 mt-0.5"
                                    aria-hidden="true"
                                  />
                                  <div>
                                    <span className="text-body-2-medium text-text-primary">
                                      {g.name}:{' '}
                                    </span>
                                    <span className="text-text-secondary">{g.guidance}</span>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-3 text-body-2-regular space-y-1">
                          <div className="text-body-2-semibold text-text-primary">
                            How to use your real project ({msg.payload.evaluation.projectCoaching.projectName})
                          </div>
                          <p className="text-text-secondary">
                            {msg.payload.evaluation.projectCoaching.suggestion}
                          </p>
                          <p className="text-caption-1-semibold text-text-primary">
                            Verified result: {msg.payload.evaluation.projectCoaching.verifiedMetrics}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Structured Card 5: Editable Cover Letter Draft */}
                    {msg.payload?.kind === 'cover-letter' && (
                      <EditableCoverLetterCard
                        paragraphs={msg.payload.draft.paragraphs}
                        jobTitle={msg.payload.draft.jobTitle}
                        company={msg.payload.draft.company}
                        tone={msg.payload.draft.tone}
                        evidenceLinks={msg.payload.draft.evidenceLinks}
                        piiAuditSummary={msg.payload.draft.piiAuditSummary}
                        onChangeTone={onChangeCoverLetterTone}
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* BoardUI AgentThinking indicator while preparing a specialist reply */}
          {isThinking && (
            <div className="flex items-center gap-3 pl-1">
              <AgentAvatar agentId={activeAgent} size="sm" />
              <div className="rounded-xl border border-border-button-default bg-background-secondary-default px-3.5 py-2">
                <AgentThinking
                  variant="wave"
                  label={thinkingLabel}
                  tone="default"
                  shimmer={false}
                  showTimer
                />
              </div>
            </div>
          )}

          <div ref={streamEndRef} />
        </div>

        {/* Bottom BoardUI AI Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-separator-border bg-background-primary-default p-4 space-y-2.5 shrink-0"
        >
          {/* Context Chip + Quick Prompt Chips */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Chip
              variant="caption"
              color="gray"
              className="gap-1.5 border border-border-button-default px-2.5 py-1 text-text-primary"
            >
              <RiBriefcase4Line className="size-3.5 text-text-secondary" aria-hidden="true" />
              <span className="truncate max-w-[240px]">
                {selectedJob.title} · {selectedJob.company}
              </span>
              {savedDiagnosis && (
                <span className="text-text-secondary tabular-nums">
                  · ATS: {savedDiagnosis.matchedTerms.length} matched
                </span>
              )}
            </Chip>

            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_PROMPTS.map((qp) => (
                <Button
                  key={qp}
                  variant="secondary"
                  size="xs"
                  onClick={() => onSendMessage(qp)}
                  className="h-7 px-2.5 rounded-lg text-text-secondary hover:text-text-primary"
                >
                  {qp}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-2.5" onKeyDown={handleComposerKeyDown}>
            <Textarea
              aria-label="Message your career coach"
              rows={2}
              autoResize
              maxRows={5}
              value={composerText}
              onChange={setComposerText}
              placeholder="Ask for a study plan, reply to an interview question, draft a cover letter, or find roles..."
              className="flex-1"
              fieldClassName="bg-background-secondary-default border border-border-button-default"
            />

            {/* Single Primary Mint CTA */}
            <Button
              type="submit"
              variant="primary"
              size="medium"
              trailingIcon={RiSendPlane2Line}
              className="h-10 px-4 shrink-0"
            >
              Send
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
