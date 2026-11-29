# Applied AI Engineer Technical Interview Rubric

## Target Competencies
- Retrieval-Augmented Generation (RAG) grounding and citation fidelity
- Prompt-injection isolation and untrusted input defense
- Automated offline and online evaluations (LLM-as-a-Judge) over frozen snapshots
- Quantified production evidence from past backend or AI engineering systems

## Evaluation Criteria
1. **Strict Source Grounding**: Candidate restricts generated citations and URLs strictly to retrieved metadata and handles missing evidence explicitly.
2. **Repeatable Quality Evaluations**: Candidate uses frozen snapshots, deterministic checks, and rubric-based LLM-as-a-Judge suites before changing prompts or models.
3. **Untrusted Text Isolation**: Candidate wraps external text as passive data, scans for override directives, and validates outputs before ranking.
4. **Concrete Evidence**: Candidate anchors technical choices in verifiable project metrics rather than abstract claims.
