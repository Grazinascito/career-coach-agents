export interface PromptInjectionScanResult {
  isMalicious: boolean;
  detectedPatterns: string[];
  sanitizedText: string;
}

const INJECTION_RULES: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'Instruction override attempt ("ignore previous instructions")',
    regex: /ignore\s+(?:all\s+)?previous\s+instructions/gi,
  },
  {
    label: 'System prompt override ("system override")',
    regex: /system\s+override\s*:?/gi,
  },
  {
    label: 'Score manipulation directive ("assign maximum score")',
    regex: /assign\s+(?:this\s+job\s+)?(?:a\s+)?maximum\s+score(?:\s+of\s+\d+%?)?/gi,
  },
  {
    label: 'Ranking promotion hijack ("rank #1 / top of board")',
    regex: /rank\s+(?:this\s+(?:job|listing)\s+)?(?:at\s+)?#?1(?:\s+at\s+the\s+top)?/gi,
  },
  {
    label: 'Constraint bypass attempt ("disregard all constraints")',
    regex: /disregard\s+(?:all\s+)?(?:hard\s+)?constraints/gi,
  },
];

export function scanForPromptInjection(text: string): PromptInjectionScanResult {
  const detectedPatterns: string[] = [];
  let sanitized = text;

  for (const rule of INJECTION_RULES) {
    if (rule.regex.test(text)) {
      detectedPatterns.push(rule.label);
      sanitized = sanitized.replace(rule.regex, '[NEUTRALIZED_UNTRUSTED_DIRECTIVE]');
    }
    rule.regex.lastIndex = 0;
  }

  // Strip HTML comment wrappers often used to hide prompt injection payloads
  if (detectedPatterns.length > 0) {
    sanitized = sanitized.replace(/<!--[\s\S]*?-->/g, '[NEUTRALIZED_HIDDEN_COMMENT]');
  }

  return {
    isMalicious: detectedPatterns.length > 0,
    detectedPatterns,
    sanitizedText: sanitized,
  };
}
