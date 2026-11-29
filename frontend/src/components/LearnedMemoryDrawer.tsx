import {
  RiDeleteBinLine,
  RiLockLine,
  RiRefreshLine,
  RiShieldCheckLine,
} from "@remixicon/react";
import { useState } from "react";
import { Chip } from "@/components/base/badges/chip";
import { Button } from "@/components/base/buttons/button";
import { Divider } from "@/components/base/divider/divider";
import { Drawer, DrawerBody, DrawerHeader } from "@/components/base/drawer/drawer";
import { ProgressBar } from "@/components/base/progress/progress";
import { Select, SelectItem } from "@/components/base/select/select";
import { Textarea } from "@/components/base/textarea/textarea";
import { cx } from "@/utils/cx";
import { maskPiiDeterministically } from "../logic/piiMasker";
import type {
  HardConstraints,
  LearnedRule,
  Seniority,
  WeakSignalRecord,
  WorkModel,
} from "../types/career";

interface LearnedMemoryDrawerProps {
  isOpen: boolean;
  constraints: HardConstraints;
  rules: LearnedRule[];
  weakSignals: WeakSignalRecord[];
  hiddenJobsCount: number;
  onClose: () => void;
  onUpdateConstraints: (next: HardConstraints) => void;
  onDeleteRule: (ruleId: string) => void;
  onRestoreHiddenJobs: () => void;
}

const DEFAULT_PRIVACY_SAMPLE = `CAMILA ROCHA
Backend & AI Transition Engineer
CPF: 123.456.789-00 | Phone: +55 (11) 98765-4321 | Email: camila.rocha@email.com
Address: Rua Augusta, 1420 - Consolação, São Paulo, SP`;

const AVAILABLE_STACK_FILTERS = ["Python", "FastAPI", "LangChain", "Docker", "PostgreSQL"];

export function LearnedMemoryDrawer({
  isOpen,
  constraints,
  rules,
  weakSignals,
  hiddenJobsCount,
  onClose,
  onUpdateConstraints,
  onDeleteRule,
  onRestoreHiddenJobs,
}: LearnedMemoryDrawerProps) {
  const [privacySample, setPrivacySample] = useState(DEFAULT_PRIVACY_SAMPLE);
  const maskedPreview = maskPiiDeterministically(privacySample);

  const toggleStackSkill = (skill: string) => {
    const exists = constraints.requiredStack.includes(skill);
    const nextStack = exists
      ? constraints.requiredStack.filter((s) => s !== skill)
      : [...constraints.requiredStack, skill];
    onUpdateConstraints({
      ...constraints,
      requiredStack: nextStack,
    });
  };

  return (
    <Drawer
      placement="end"
      size="md"
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      aria-label="Preferences and Memory"
    >
      <DrawerHeader
        title="Preferences & Memory"
        description="Work constraints applied automatically by Job Hunter and rules learned privately from your feedback."
      />
      <DrawerBody className="flex flex-col gap-6">
        {/* Work Preferences Section */}
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A]">
              Work preferences
            </h3>
            <p className="mt-0.5 text-[13px] leading-[18px] font-medium text-[#3F3F46]">
              Applied automatically to every role recommended on your board.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Work model"
              size="sm"
              selectedKey={constraints.workModel}
              onSelectionChange={(key) => {
                if (key !== null) {
                  onUpdateConstraints({
                    ...constraints,
                    workModel: String(key) as WorkModel | "Any",
                  });
                }
              }}
            >
              <SelectItem id="Remote">Remote only</SelectItem>
              <SelectItem id="Hybrid">Hybrid</SelectItem>
              <SelectItem id="On-site">On-site</SelectItem>
              <SelectItem id="Any">Any model</SelectItem>
            </Select>

            <Select
              label="Seniority"
              size="sm"
              selectedKey={constraints.seniority}
              onSelectionChange={(key) => {
                if (key !== null) {
                  onUpdateConstraints({
                    ...constraints,
                    seniority: String(key) as Seniority | "Any",
                  });
                }
              }}
            >
              <SelectItem id="Mid-level">Mid-level</SelectItem>
              <SelectItem id="Senior">Senior</SelectItem>
              <SelectItem id="Junior">Junior</SelectItem>
              <SelectItem id="Any">Any level</SelectItem>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] leading-[18px] font-medium text-[#3F3F46]">
              Required stack
            </span>
            <div className="flex flex-wrap gap-1.5">
              {AVAILABLE_STACK_FILTERS.map((skill) => {
                const active = constraints.requiredStack.includes(skill);
                return (
                  <button
                    key={skill}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleStackSkill(skill)}
                    className={cx(
                      "rounded-full border px-3 py-1 text-[13px] leading-[18px] font-medium transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                      active
                        ? "border-[#0A0A0A] bg-[#0A0A0A] text-[#FFFFFF]"
                        : "border-border-button-default bg-background-primary-default text-[#3F3F46] hover:border-[#0A0A0A] hover:text-[#0A0A0A]",
                    )}
                  >
                    {skill}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <Divider />

        {/* Learned Rules Section */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A] tabular-nums">
              Learned preferences ({rules.length})
            </h3>
            {hiddenJobsCount > 0 && (
              <Button
                variant="ghost"
                size="xs"
                leadingIcon={RiRefreshLine}
                onClick={onRestoreHiddenJobs}
                className="text-[13px] font-medium text-[#0A0A0A]"
              >
                Restore {hiddenJobsCount} hidden
              </Button>
            )}
          </div>

          {rules.length === 0 ? (
            <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-4 text-[14px] leading-[20px] font-normal text-[#18181B]">
              No saved preference rules yet. Open any role card, click &ldquo;Not for me&rdquo;, and choose a reason to train your recommendations.
            </div>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {rules.map((rule) => (
                <li
                  key={rule.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="text-[14px] leading-[20px] font-semibold text-[#0A0A0A]">
                      {rule.label}
                    </div>
                    <div className="mt-0.5 text-[13px] leading-[18px] font-medium text-[#3F3F46]">
                      From {rule.sourceCompany} · {rule.createdAt}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiDeleteBinLine}
                    onClick={() => onDeleteRule(rule.id)}
                    aria-label={`Remove rule: ${rule.label}`}
                    className="shrink-0 text-[13px] font-medium hover:border-[#FF5531] hover:text-[#FF5531]"
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Divider />

        {/* Weak Signal Tracker */}
        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A] tabular-nums">
              Skipped without a reason ({weakSignals.length})
            </h3>
            <p className="mt-0.5 text-[13px] leading-[18px] font-medium text-[#3F3F46]">
              Dismissing a role without choosing a reason never creates an immediate rule. We wait until you skip 3 similar roles first.
            </p>
          </div>

          {weakSignals.length === 0 ? (
            <div className="rounded-xl border border-border-button-default bg-background-secondary-default px-3.5 py-3 text-[13px] leading-[18px] font-medium text-[#3F3F46]">
              No recent silent skips recorded.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {weakSignals.map((sig) => (
                <div
                  key={`${sig.attributeKey}-${sig.attributeValue}`}
                  className="rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-3"
                >
                  <ProgressBar
                    label={`${sig.attributeValue} roles`}
                    value={Math.min(3, sig.count)}
                    maxValue={3}
                    valueLabel={`${sig.count} of 3 skips`}
                    size="sm"
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        <Divider />

        {/* Personal Data Privacy Section */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-[16px] leading-[22px] font-semibold text-[#0A0A0A]">
              <RiShieldCheckLine className="size-4 shrink-0 text-[#06BD1B]" aria-hidden="true" />
              <span>Privacy &amp; data masking</span>
            </h3>
            <Chip variant="caption" color="lime" className="shrink-0 whitespace-nowrap text-[13px] font-medium text-[#0A0A0A]">
              Privacy protected
            </Chip>
          </div>

          <p className="text-[13px] leading-[18px] font-medium text-[#3F3F46]">
            Your CPF, phone number, personal email, and street address are automatically masked before any logs or quality checks are stored.
          </p>

          <Textarea
            label="Try editing personal info below to see live masking"
            rows={4}
            value={privacySample}
            onChange={setPrivacySample}
          />

          <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-3.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[13px] leading-[18px] font-medium">
              <span className="inline-flex items-center gap-1.5 text-[#0A0A0A] font-semibold">
                <RiLockLine className="size-3.5 text-[#06BD1B]" aria-hidden="true" />
                Stored safely as:
              </span>
              <span className="text-[#3F3F46] tabular-nums">
                {maskedPreview.findings.length} details masked
              </span>
            </div>
            <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-[19px] font-normal text-[#18181B]">
              {maskedPreview.maskedText}
            </pre>
          </div>
        </section>
      </DrawerBody>
    </Drawer>
  );
}
