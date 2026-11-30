import { RiAddLine, RiClipboardLine } from '@remixicon/react';
import { useState } from 'react';
import { Button } from '@/components/base/buttons/button';
import { Input } from '@/components/base/input/input';
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@/components/base/modal/modal';
import { Select, SelectItem } from '@/components/base/select/select';
import { Textarea } from '@/components/base/textarea/textarea';
import { SAMPLE_EXTERNAL_JOB_CLEAN } from '../data/mockData';
import type { PipelineStage } from '../types/career';

interface AddJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddExternalJob: (payload: {
    rawText: string;
    overrideTitle?: string;
    overrideCompany?: string;
    sourceUrl?: string;
    stage: PipelineStage;
  }) => void;
}

export function AddJobModal({
  isOpen,
  onClose,
  onAddExternalJob,
}: AddJobModalProps) {
  const [rawText, setRawText] = useState('');
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [stage, setStage] = useState<PipelineStage>('saved');
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setRawText('');
    setTitle('');
    setCompany('');
    setSourceUrl('');
    setStage('saved');
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = () => {
    if (rawText.trim().length < 20) {
      setError('Paste the job description (at least a few lines) before adding.');
      return;
    }

    onAddExternalJob({
      rawText,
      overrideTitle: title.trim() || undefined,
      overrideCompany: company.trim() || undefined,
      sourceUrl: sourceUrl.trim() || undefined,
      stage,
    });
    resetForm();
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
      size="md"
      aria-label="Add external job"
    >
      <ModalHeader
        title="Add external job"
        description="Paste a job listing from LinkedIn, Indeed, or any company career page to track it on your board."
      />

      <ModalBody className="flex flex-col gap-4 py-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Role title (optional)"
            placeholder="e.g. Applied AI Engineer"
            value={title}
            onChange={setTitle}
            fieldClassName="bg-background-primary-default border border-border-button-default"
          />
          <Input
            label="Company (optional)"
            placeholder="e.g. Nubank"
            value={company}
            onChange={setCompany}
            fieldClassName="bg-background-primary-default border border-border-button-default"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Listing URL (optional)"
            type="url"
            placeholder="https://linkedin.com/jobs/..."
            value={sourceUrl}
            onChange={setSourceUrl}
            fieldClassName="bg-background-primary-default border border-border-button-default"
          />
          <Select
            label="Add to column"
            selectedKey={stage}
            onSelectionChange={(key) => {
              if (key !== null) setStage(String(key) as PipelineStage);
            }}
            className="w-full"
          >
            <SelectItem id="saved" textValue="Saved">
              Saved
            </SelectItem>
            <SelectItem id="recommended" textValue="Recommended">
              Recommended
            </SelectItem>
            <SelectItem id="applied" textValue="Applied">
              Applied
            </SelectItem>
            <SelectItem id="in_progress" textValue="In Progress">
              In Progress
            </SelectItem>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-[#0A0A0A]">
              Job description
            </span>
            <Button
              variant="ghost"
              size="xs"
              leadingIcon={RiClipboardLine}
              onClick={() => {
                setRawText(SAMPLE_EXTERNAL_JOB_CLEAN);
                setError(null);
              }}
              className="text-[13px] font-medium text-[#0A0A0A] underline underline-offset-2"
            >
              Paste sample job
            </Button>
          </div>
          <Textarea
            aria-label="Job description"
            rows={6}
            value={rawText}
            onChange={(val) => {
              setRawText(val);
              if (error) setError(null);
            }}
            placeholder="Paste the full role title, requirements, and stack here..."
            fieldClassName="bg-background-primary-default border border-border-button-default"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[#FF5531] bg-status-rose-background px-3.5 py-2.5 text-[13px] font-medium text-[#0A0A0A]"
          >
            {error}
          </div>
        )}
      </ModalBody>

      <ModalFooter>
        <Button variant="secondary" size="medium" onClick={handleClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="medium"
          leadingIcon={RiAddLine}
          onClick={handleSubmit}
        >
          Add to board
        </Button>
      </ModalFooter>
    </Modal>
  );
}
