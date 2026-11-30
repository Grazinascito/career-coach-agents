import {
  RiAlertLine,
  RiArrowRightLine,
  RiCheckboxCircleFill,
  RiCloseCircleFill,
  RiFileCheckLine,
  RiFileTextLine,
  RiKey2Line,
  RiLayoutGridLine,
  RiLockLine,
  RiShieldFlashLine,
} from '@remixicon/react';
import { useState } from 'react';
import { StatCards, type Stat } from '@/components/application/dashboard/stat-cards';
import { Chip } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import { Divider } from '@/components/base/divider/divider';
import { FileUpload } from '@/components/base/file-upload/file-upload';
import { Select, SelectItem } from '@/components/base/select/select';
import {
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from '@/components/base/table/table';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { Textarea } from '@/components/base/textarea/textarea';
import { cx } from '@/utils/cx';
import {
  SAMPLE_EXTERNAL_JOB_CLEAN,
  SAMPLE_EXTERNAL_JOB_INJECTION,
  SAMPLE_RESUME_WITH_PII,
} from '../data/mockData';
import { runAtsResumeDiagnosis } from '../logic/atsAnalyzer';
import type { AtsDiagnosisReport, JobListing } from '../types/career';

interface AtsCheckerViewProps {
  jobs: JobListing[];
  initialSelectedJobId: string;
  defaultResumeFileName: string;
  defaultResumeText: string;
  savedDiagnosis: AtsDiagnosisReport | null;
  onSaveDiagnosis: (report: AtsDiagnosisReport) => void;
  onRunAtsCheck?: (params: {
    resumeFileName: string;
    resumeText: string;
    file?: File | null;
    targetJobId?: string | null;
    externalJobText?: string;
  }) => Promise<AtsDiagnosisReport>;
  onSendGapsToStudyGuide: (gaps: string[], targetJobId: string | null) => void;
}

type AuditRow = {
  id: string;
  category: 'Formatting' | 'Keyword';
  item: string;
  status: 'passed' | 'review' | 'matched' | 'missing';
  detail: string;
};

type IconProps = { className?: string; 'aria-hidden'?: boolean | 'true' | 'false' };

const BlueArrowRight = (props: IconProps) => (
  <RiArrowRightLine {...props} className={cx(props.className, 'text-[#3A86FF]')} />
);

export function AtsCheckerView({
  jobs,
  initialSelectedJobId,
  defaultResumeFileName,
  defaultResumeText,
  savedDiagnosis,
  onSaveDiagnosis,
  onRunAtsCheck,
  onSendGapsToStudyGuide,
}: AtsCheckerViewProps) {
  const [resumeFileName, setResumeFileName] = useState(defaultResumeFileName);
  const [resumeText, setResumeText] = useState(defaultResumeText);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isRunningCheck, setIsRunningCheck] = useState(false);
  const [targetMode, setTargetMode] = useState<'indexed' | 'external'>('indexed');
  const [selectedJobId, setSelectedJobId] = useState(initialSelectedJobId);
  const [externalJobText, setExternalJobText] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [report, setReport] = useState<AtsDiagnosisReport | null>(savedDiagnosis);

  const cleanIndexedJobs = jobs.filter((j) => j.id !== 'job_prompt_injection_attack');

  const handleUploadComplete = async (file: File) => {
    setValidationError(null);
    setResumeFileName(file.name);
    setUploadedFile(file);

    if (file.name.toLowerCase().endsWith('.txt')) {
      const text = await file.text();
      setResumeText(text || SAMPLE_RESUME_WITH_PII);
    }
  };

  const handleRunCheck = async () => {
    setValidationError(null);
    if (!uploadedFile && !resumeText.trim()) {
      setValidationError('Upload a PDF or DOCX resume before running the check.');
      return;
    }
    if (targetMode === 'external' && externalJobText.trim().length < 25) {
      setValidationError('Paste at least a few lines of the job description first.');
      return;
    }

    const selectedJob =
      targetMode === 'indexed'
        ? cleanIndexedJobs.find((j) => j.id === selectedJobId) || cleanIndexedJobs[0]
        : null;

    setIsRunningCheck(true);
    try {
      const nextReport = onRunAtsCheck
        ? await onRunAtsCheck({
            resumeFileName,
            resumeText,
            file: uploadedFile,
            targetJobId: selectedJob?.id ?? null,
            externalJobText: targetMode === 'external' ? externalJobText : undefined,
          })
        : runAtsResumeDiagnosis({
            resumeFileName,
            resumeText,
            targetJob: selectedJob,
            externalJobText: targetMode === 'external' ? externalJobText : undefined,
          });

      setReport(nextReport);
      onSaveDiagnosis(nextReport);
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : 'Unable to analyze resume right now.'
      );
    } finally {
      setIsRunningCheck(false);
    }
  };

  const totalTerms = report
    ? report.matchedTerms.length + report.missingGaps.length
    : 0;

  const diagnosticStats: Stat[] = report
    ? [
        {
          icon: RiFileTextLine,
          label: 'Parseability',
          value: `${report.parseabilityPassed} of ${report.parseabilityTotal} checks`,
          delta:
            report.parseabilityPassed === report.parseabilityTotal
              ? 'Passed'
              : 'Review needed',
          deltaColor:
            report.parseabilityPassed === report.parseabilityTotal ? 'lime' : 'rose',
          caption: 'File readability & single-column extraction',
        },
        {
          icon: RiLayoutGridLine,
          label: 'Structure',
          value: `${report.sectionsFound} of ${report.sectionsTotal} sections`,
          delta:
            report.sectionsFound === report.sectionsTotal ? 'Complete' : 'Missing section',
          deltaColor:
            report.sectionsFound === report.sectionsTotal ? 'lime' : 'rose',
          caption: 'Summary, Experience, Skills, Education',
        },
        {
          icon: RiKey2Line,
          label: 'Keyword Coverage',
          value: `${report.matchedTerms.length} of ${totalTerms} terms`,
          delta:
            report.missingGaps.length === 0
              ? 'All matched'
              : `${report.missingGaps.length} missing`,
          deltaColor: report.missingGaps.length === 0 ? 'lime' : 'neutral',
          caption: 'Mandatory role keywords verified in your resume',
        },
      ]
    : [];

  const auditRows: AuditRow[] = report
    ? [
        ...report.parsingAlerts.map((alert, idx) => ({
          id: `fmt-${idx}`,
          category: 'Formatting' as const,
          item: alert.title,
          status: alert.severity === 'pass' ? ('passed' as const) : ('review' as const),
          detail: alert.detail,
        })),
        ...report.matchedTerms.map((term) => ({
          id: `match-${term}`,
          category: 'Keyword' as const,
          item: term,
          status: 'matched' as const,
          detail: 'Verified directly in uploaded resume',
        })),
        ...report.missingGaps.map((gap) => ({
          id: `gap-${gap}`,
          category: 'Keyword' as const,
          item: gap,
          status: 'missing' as const,
          detail: 'Not found in resume — blocked from fabrication; recommended for study',
        })),
      ]
    : [];

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-6 space-y-6">
      {/* Page Heading */}
      <div>
        <h1 className="text-[24px] leading-[32px] font-bold text-[#0A0A0A] tracking-[-0.02em]">
          ATS Checker
        </h1>
        <p className="text-[14px] leading-[20px] font-normal text-[#18181B] mt-1 max-w-2xl">
          Upload your PDF or DOCX resume and compare it against a saved role or any job description pasted from LinkedIn or Indeed. Suggestions are grounded strictly in your real experience.
        </p>
      </div>

      {/* Kickresume-style File Upload + Target Role Panel using BoardUI primitives */}
      <section
        aria-label="Resume upload and job selection"
        className="rounded-2xl border border-border-button-default bg-background-primary-default p-6 space-y-5"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: BoardUI FileUpload Dropzone */}
          <div className="space-y-3">
            <h2 className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A]">
              1. Resume file (PDF or DOCX)
            </h2>

            <FileUpload
              allowedExtensions={['pdf', 'docx', 'txt']}
              onUploadComplete={handleUploadComplete}
            />

            <div className="rounded-xl border border-border-button-default bg-background-secondary-default px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-[13px] leading-[18px] font-medium text-[#3F3F46] min-w-0">
                <RiFileTextLine className="size-4 text-[#0A0A0A] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Active file:{' '}
                  <strong className="font-semibold text-[#0A0A0A]">
                    {resumeFileName}
                  </strong>
                </span>
              </span>

              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setUploadedFile(null);
                  setResumeFileName('Camila_Rocha_Resume_2026.docx');
                  setResumeText(SAMPLE_RESUME_WITH_PII);
                  setValidationError(null);
                }}
                className="text-[13px] font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                Load sample DOCX
              </Button>
            </div>
          </div>

          {/* Right: Target Role via BoardUI Tabs + Select + Textarea */}
          <div className="space-y-3">
            <h2 className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A]">
              2. Target job description
            </h2>

            <Tabs
              selectedKey={targetMode}
              onSelectionChange={(key) => {
                setTargetMode(String(key) as 'indexed' | 'external');
                setValidationError(null);
              }}
              className="gap-3.5"
            >
              <TabList aria-label="Job description input method">
                <Tab id="indexed">Select a role</Tab>
                <Tab id="external">Paste external job</Tab>
              </TabList>

              <TabPanel id="indexed" className="space-y-2">
                <Select
                  label="Choose an open role from your board"
                  selectedKey={selectedJobId}
                  onSelectionChange={(key) => {
                    if (key !== null) setSelectedJobId(String(key));
                  }}
                  className="w-full"
                >
                  {cleanIndexedJobs.map((job) => (
                    <SelectItem
                      key={job.id}
                      id={job.id}
                      textValue={`${job.title} — ${job.company}`}
                    >
                      {job.title} — {job.company}
                    </SelectItem>
                  ))}
                </Select>
                <p className="text-[13px] leading-[18px] font-medium text-[#3F3F46]">
                  Compares your uploaded resume directly against the selected role's required keywords and section benchmarks.
                </p>
              </TabPanel>

              <TabPanel id="external" className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[13px] leading-[18px] font-medium text-[#3F3F46]">
                    Paste from LinkedIn, Indeed, or any career site
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setExternalJobText(SAMPLE_EXTERNAL_JOB_CLEAN);
                        setValidationError(null);
                      }}
                      className="text-text-primary underline underline-offset-2"
                    >
                      Paste sample job
                    </Button>
                    <span className="text-separator-border" aria-hidden="true">
                      |
                    </span>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setExternalJobText(SAMPLE_EXTERNAL_JOB_INJECTION);
                        setValidationError(null);
                      }}
                      className="text-[#FF5531] hover:text-[#FF5531] underline underline-offset-2"
                    >
                      Test suspicious text
                    </Button>
                  </div>
                </div>
                <Textarea
                  aria-label="External job description"
                  rows={5}
                  value={externalJobText}
                  onChange={setExternalJobText}
                  placeholder="Paste the job title and requirements here..."
                  fieldClassName="bg-background-primary-default border border-border-button-default"
                />
              </TabPanel>
            </Tabs>
          </div>
        </div>

        {validationError && (
          <div
            role="alert"
            className="rounded-xl border border-[#FF5531] bg-status-rose-background px-3.5 py-2.5 text-body-2-medium text-text-primary"
          >
            {validationError}
          </div>
        )}

        <Divider />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-[#3F3F46]">
            <RiLockLine className="size-4 text-[#06BD1B] shrink-0" aria-hidden="true" />
            <span>Personal details are automatically masked before saving results.</span>
          </span>

          {/* Single Primary Mint CTA */}
          <Button
            variant="primary"
            size="medium"
            leadingIcon={RiFileCheckLine}
            disabled={isRunningCheck}
            onClick={handleRunCheck}
          >
            {isRunningCheck ? 'Analyzing resume...' : 'Run ATS Check'}
          </Button>
        </div>
      </section>

      {/* Diagnostic Report Output */}
      {report && (
        <div data-testid="ats-report-output" className="space-y-6">
          {report.injectionDetected && (
            <div
              role="alert"
              className="rounded-2xl border border-[#FF5531] bg-background-primary-default p-4 flex items-start gap-3"
            >
              <RiShieldFlashLine
                className="size-5 text-[#FF5531] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A]">
                  Hidden manipulation instructions were ignored
                </h2>
                <p className="text-[14px] leading-[20px] font-normal text-[#18181B]">
                  The pasted listing contained hidden commands trying to inflate match results. They were stripped so this report reflects only genuine skill overlap.
                </p>
              </div>
            </div>
          )}

          {/* Header Summary Line */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] leading-[24px] font-semibold text-[#0A0A0A]">
                Diagnostic report: {report.targetJobTitle}
              </h2>
              <p className="text-[13px] leading-[18px] font-medium text-[#3F3F46] mt-0.5">
                {report.targetCompany} · File: {report.resumeFileName} · Saved for your Coach specialists
              </p>
            </div>
            <Chip
              variant="caption"
              color="gray"
              className="gap-1.5 border border-border-button-default bg-background-primary-default px-2.5 py-1 text-[13px] font-medium text-[#0A0A0A] tabular-nums"
            >
              <RiLockLine className="size-3.5 text-[#06BD1B]" aria-hidden="true" />
              <span>
                Privacy protected ({report.piiMasking.findings.length} personal fields masked)
              </span>
            </Chip>
          </div>

          {/* 3 BoardUI Stat Cards (Verifiable check counts only) */}
          <StatCards variant="plain" columns={3} stats={diagnosticStats} />

          {/* BoardUI Data Table for Checklist & Keyword Audit */}
          <section
            aria-labelledby="ats-checklist-heading"
            className="rounded-2xl border border-border-button-default bg-background-primary-default overflow-hidden"
          >
            <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <h3
                id="ats-checklist-heading"
                className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A]"
              >
                Checklist &amp; keyword audit
              </h3>
              {report.missingGaps.length > 0 && (
                <Button
                  variant="secondary"
                  size="small"
                  trailingIcon={BlueArrowRight}
                  onClick={() =>
                    onSendGapsToStudyGuide(report.missingGaps, report.targetJobId)
                  }
                >
                  <span className="tabular-nums">
                    Build Study Plan for {report.missingGaps.length} missing{' '}
                    {report.missingGaps.length === 1 ? 'gap' : 'gaps'}
                  </span>
                </Button>
              )}
            </div>

            <Table aria-label="Checklist and keyword audit" size="sm">
              <TableHeader>
                <TableColumn isRowHeader>Category</TableColumn>
                <TableColumn>Item</TableColumn>
                <TableColumn>Status</TableColumn>
                <TableColumn>Evidence / Detail</TableColumn>
              </TableHeader>
              <TableBody items={auditRows}>
                {(row) => (
                  <TableRow id={row.id}>
                    <TableCell className="text-text-secondary whitespace-nowrap">
                      {row.category}
                    </TableCell>
                    <TableCell className="text-body-2-medium text-text-primary">
                      {row.item}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {row.status === 'passed' && (
                        <span className="inline-flex items-center gap-1.5 text-body-2-medium text-text-primary">
                          <RiCheckboxCircleFill
                            className="size-4 text-[#06BD1B] shrink-0"
                            aria-hidden="true"
                          />
                          Passed
                        </span>
                      )}
                      {row.status === 'review' && (
                        <span className="inline-flex items-center gap-1.5 text-body-2-medium text-text-primary">
                          <RiAlertLine
                            className="size-4 text-[#FFBF00] shrink-0"
                            aria-hidden="true"
                          />
                          Needs review
                        </span>
                      )}
                      {row.status === 'matched' && (
                        <span className="inline-flex items-center gap-1.5 text-body-2-medium text-text-primary">
                          <RiCheckboxCircleFill
                            className="size-4 text-[#06BD1B] shrink-0"
                            aria-hidden="true"
                          />
                          Matched
                        </span>
                      )}
                      {row.status === 'missing' && (
                        <span className="inline-flex items-center gap-1.5 text-body-2-medium text-text-primary">
                          <RiCloseCircleFill
                            className="size-4 text-[#FF5531] shrink-0"
                            aria-hidden="true"
                          />
                          Missing gap
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-body-2-regular text-text-secondary">
                      {row.detail}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </section>

          {/* Honest Rewrite Suggestions Panel */}
          <section
            aria-labelledby="honest-rewrites-heading"
            className="rounded-2xl border border-border-button-default bg-background-primary-default p-6 space-y-4"
          >
            <div>
              <h3
                id="honest-rewrites-heading"
                className="text-[16px] leading-[22px] font-semibold text-[#0A0A0A]"
              >
                Honest rewrite suggestions
              </h3>
              <p className="text-[13px] leading-[18px] font-medium text-[#3F3F46] mt-0.5">
                Every wording improvement below comes strictly from experience already present in your uploaded resume.
              </p>
            </div>

            {report.honestSuggestions.length === 0 ? (
              <p className="text-[14px] leading-[20px] font-normal text-[#18181B]">
                No rewording suggestions needed for this listing.
              </p>
            ) : (
              <ul className="space-y-3">
                {report.honestSuggestions.map((sug) => (
                  <li
                    key={sug.id}
                    className="rounded-xl border border-border-button-default bg-background-secondary-default p-4 space-y-1.5"
                  >
                    <p className="text-[14px] leading-[20px] font-semibold text-[#0A0A0A]">
                      {sug.targetRequirement}: {sug.recommendation}
                    </p>
                    <p className="text-[14px] leading-[20px] font-normal text-[#18181B]">
                      <span className="font-semibold text-[#0A0A0A]">
                        Verified line in your resume:{' '}
                      </span>
                      "{sug.originalResumeEvidence}"
                    </p>
                  </li>
                ))}
              </ul>
            )}

            {report.blockedFabrications.length > 0 && (
              <>
                <Divider />
                <div className="space-y-1.5">
                  <h4 className="text-[14px] leading-[20px] font-semibold text-[#0A0A0A] tabular-nums">
                    Protected from fabrication ({report.blockedFabrications.length})
                  </h4>
                  <p className="text-[14px] leading-[20px] font-normal text-[#18181B]">
                    We did not suggest adding{' '}
                    <strong className="font-semibold text-[#0A0A0A]">
                      {report.blockedFabrications.map((b) => b.requirement).join(', ')}
                    </strong>{' '}
                    to your resume because those skills are not supported by your uploaded history.
                  </p>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
