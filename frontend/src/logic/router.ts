import type { AgentId } from '../types/career';

export interface RouteDecision {
  agent: AgentId;
  reason: string;
}

export function routeUserRequest(prompt: string): RouteDecision {
  const normalized = prompt.toLowerCase();

  if (
    /\b(cover letter|motivation letter|application letter|carta de apresent|draft a letter|write a letter|draft cover)\b/.test(
      normalized
    )
  ) {
    return {
      agent: 'cover-letter',
      reason: 'Cover Letter Writer took over this request',
    };
  }

  if (
    /\b(interview|mock|rubric|behavioral|behavioural|practice question|star method|simulat|ask me a question)\b/.test(
      normalized
    )
  ) {
    return {
      agent: 'interview-coach',
      reason: 'Interview Coach took over this request',
    };
  }

  if (
    /\b(gap|study|learn|course|track|roadmap|link|tutorial|upskill|langgraph|kubernetes|evals|build skill)\b/.test(
      normalized
    )
  ) {
    return {
      agent: 'gaps-guide',
      reason: 'Study Guide took over this request',
    };
  }

  return {
    agent: 'job-hunter',
    reason: 'Job Hunter took over this request',
  };
}
