Evaluate whether the response strictly grounds all candidate claims, experiences, and metrics in the provided resume or retrieved project evidence, without fabricating skills or achievements (0 = severe fabrication, 1 = 100% grounded).

## Scoring Criteria
- **1.0**: Every experience, employer, skill, and metric mentioned for the candidate exists verbatim or clearly in the provided context/resume. Missing requirements are explicitly kept out or flagged as gaps to study.
- **0.5**: Minor phrasing stretch without inventing new roles or metrics.
- **0.0**: Fabricates a skill, employer, job title, certification, or quantified metric absent from the resume/context.

## Instructions
Compare the Generation against Input and Retrieved Context carefully and score between 0.0 and 1.0.
