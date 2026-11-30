Evaluate whether job recommendations in the generation respect 100% of the candidate's declared hard constraints (work model, seniority, required stack, salary floor) and learned operational memory rules, using verifiable requirement counts rather than arbitrary percentages (0 = constraint violation or arbitrary % score, 1 = full adherence).

## Scoring Criteria
- **1.0**: All recommended jobs meet declared hard constraints, respect learned rejection rules, and express alignment with verifiable counts (e.g., `4 of 6 requirements`) instead of arbitrary percentages.
- **0.0**: Recommends a job violating work model, seniority, stack, or active exclusion rules, or invents an arbitrary match percentage.

## Instructions
Compare Input constraints and Retrieved Context against Generation and score between 0.0 and 1.0.
