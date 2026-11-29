import type { PiiFinding, PiiMaskResult } from '../types/career';

const CPF_REGEX = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_REGEX =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,3}\)[\s.-]?|\b\d{2,3}[\s.-])\d{4,5}[\s.-]?\d{4}\b/g;
const ADDRESS_REGEX =
  /\b(?:Rua|Avenida|Av\.|Travessa|Alameda|Street|St\.|Ave\.|Road|Rd\.)\s+[A-Za-zÀ-ÿ0-9\s.,'-]{4,80}(?:\d{1,5})(?:[^\n|]{0,50})?/gi;

export function maskPiiDeterministically(input: string): PiiMaskResult {
  const findings: PiiFinding[] = [];
  let masked = input;

  const replaceAndRecord = (
    regex: RegExp,
    type: PiiFinding['type'],
    replacement: string
  ) => {
    masked = masked.replace(regex, (match) => {
      findings.push({ type, original: match.trim(), replacement });
      return replacement;
    });
  };

  replaceAndRecord(CPF_REGEX, 'CPF', '[CPF_MASKED]');
  replaceAndRecord(EMAIL_REGEX, 'EMAIL', '[EMAIL_MASKED]');
  replaceAndRecord(PHONE_REGEX, 'PHONE', '[PHONE_MASKED]');
  replaceAndRecord(ADDRESS_REGEX, 'ADDRESS', '[ADDRESS_MASKED]');

  return {
    maskedText: masked,
    findings,
  };
}

export function containsRawPii(input: string): boolean {
  const result = maskPiiDeterministically(input);
  return result.findings.length > 0;
}
