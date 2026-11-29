# Career Coach and Job Searching: Product Vision, JTBD, Job Stories, and User Stories

## What the product is

The product is a job searching and career coaching platform built in Python with LangChain, Claude models, and a vector database, which is a database that searches text by similarity of meaning. The user interacts through a single entry point and a `router`, a component that identifies the intent of the request, triggers the appropriate specialist agent.

The agents use `RAG` (Retrieval-Augmented Generation, a technique where the system retrieves verified excerpts from a document base before generating the response) across four indexed corpora: a job catalog, a verified catalog of courses and learning tracks, interview guides and rubrics by role, and the candidate's resume version history and projects.

The platform uses an auditing layer inspired by the `Revisor` pattern with `LLM-as-a-Judge` (using a language model to evaluate outputs against explicit criteria) combined with `HITL` (Human-in-the-Loop, validation performed by the user through the `👍` and `👎` buttons on each job card). Detected errors and rejection signals generate rules stored in an `operational memory`, which is a bank of learned insights consulted in future recommendations. The entire flow applies `Responsible AI` rules (masking personal data, prohibiting fabricated resume experience, and protecting against manipulation coming from job descriptions) and `evals` (an automated test suite for quality and safety).

### Agent architecture and interface visibility

The platform combines 6 agents with 2 automated modules. To guide interface design, only the 4 candidate-facing specialist agents appear as interactive avatars (as dedicated assistants), while orchestration, auditing, and file diagnostics run in dedicated areas or behind the scenes:

#### Agents visible as avatars in the interface (4 agents)
- **Job Hunter.** Searches and ranks jobs compatible with the candidate's resume and hard constraints, populating the `Recommended` column of the `Kanban` board (visual organization in columns by application stage: `Recommended`, `Saved`, `Applied`, and `In Progress`) with compact cards and `👍` and `👎` buttons.
- **Gaps and Study Guide.** Builds short study tracks to cover technical gaps detected in target jobs using only verified links from the RAG catalog.
- **Interview Coach.** Runs technical and behavioral mock interviews and evaluates each answer against the role rubric and the candidate's real projects.
- **Cover Letter Writer.** Writes short, objective cover letters that connect verified experiences from the resume to the requirements of the target job.

#### Behind-the-scenes agents (2 agents without a chat avatar)
- **Router.** Reads the request from the unified entry point and routes the task to the right specialist avatar, showing only a subtle indicator in the conversation of which specialist took over the response.
- **Revisor (LLM-as-a-Judge + operational memory).** Audits recommendations and responses against explicit rules and updates individual memory from errors and `👎` signals. In the interface, it appears only as a subtle verification cue and in the "Preferences & Memory" drawer.

#### Automated pipelines and modules (outside chat)
- **ATS Resume Checker.** A dedicated file upload screen (PDF or DOCX) in the style of automated checkers like Kickresume. The pipeline runs automated Python checks for `parsing` (structured reading of a file by software), layout, standard sections, and job keywords, returns a structured diagnostic report with a verifiable score, and saves the result to the profile for the avatars to consult.
- **PII privacy module.** A deterministic layer that masks personally identifiable information before writing logs and evaluation samples, displayed in the interface only as a subtle active privacy indicator.

#### Interface rules and progressive disclosure
- **Kanban board with on-demand drawer.** The main `Jobs` screen shows the application pipeline in 4 columns (`Recommended`, `Saved`, `Applied`, and `In Progress`) with compact summary cards (title, company, key metadata, and status). Full job information (side-by-side resume comparison, technical gaps, role overview, and `Check ATS`, `Study Plan`, `Practice Interview`, and `Draft Cover Letter` actions) opens only inside a right slide-over drawer when clicking a card.
- **Zero internal jargon and zero arbitrary scores.** Candidate-facing labels use plain human language and never expose internal architecture terms (`RAG`, `Router`, `PII`, `Revisor`, or ATS vendor names such as `Ashby` and `Greenhouse`) nor arbitrary match percentages (such as `94% Match`), replacing them with verifiable requirement counts (such as `5 of 6 requirements`).

### Job ingestion strategy (Initial version)

For technical portfolio purposes and AI architecture validation, ingestion avoids `scraping` (automated collection of HTML pages that causes blocks and breaks with layout changes) on portals such as LinkedIn and Indeed, and adopts a free and reproducible strategy:

- **Public ATS system endpoints.** The Python collector queries public JSON endpoints (web addresses that return structured data) from Greenhouse, Lever, and Ashby for a curated list of technology companies, because a large share of jobs posted on major portals originates in these systems.
- **Complementary free API.** The dataset combines these companies with a free jobs API such as Adzuna or Remotive, and optionally public GitHub job repositories via the official API for jobs in Portuguese, gathering hundreds of real jobs from known companies at zero cost and without blocking risk.
- **Normalization before indexing.** All collected jobs pass through a single schema of structured metadata (title, company, work model, seniority, stack, original URL, and description text) before entering the vector database.
- **Fixed snapshot for evals.** The pipeline generates a `snapshot`, which is a frozen copy of the jobs in a JSON file, so evals always run on the same dataset and isolate the real effect of each change in code or prompts.
- **Ad-hoc job input by the user.** The candidate can add any external job from LinkedIn or Indeed directly onto the Kanban board via the `+ Add job` action or paste the text into the ATS checker and coaching agents (study plan, interview simulation, and cover letter), without relying on automated collection on those portals.

---

## Jobs-to-be-Done (JTBD)

### Context

- **Target segment:** Tech professionals actively looking for a new role or transitioning careers into new technical areas.
- **Triggering situation:** When the candidate needs to find compatible jobs, tailor their resume, and prepare for interviews in limited free time, without knowing which jobs deserve their energy.
- **Current solutions:** Manual searches across multiple portals (LinkedIn, Gupy, Indeed), tracking spreadsheets, ad-hoc prompts in AI chats without structured memory, and informal reviews with peers.

### 1. Customer Jobs

#### Functional Jobs:
- Filter and prioritize jobs that match the current resume and real work constraints (remote model, salary range, seniority, and stack).
- Track the status of every ongoing application (recommended, saved, applied, and in progress) in a single organized board.
- Adapt the resume to pass `ATS` (Applicant Tracking System, software used by companies to read and classify resumes) filters without lying about actual experience.
- Identify which technical skills are missing for the target role and choose reliable materials to study them.
- Practice technical and behavioral answers aligned with the evaluation criteria of the target role.
- Write objective cover letters that connect real candidate projects to the job's problems.

#### Social Jobs:
- Be perceived by recruiters and hiring managers as a prepared, objective candidate with clear command of their own background.
- Avoid appearing unqualified or generic when applying for roles that require specific skills.
- Show steady progress to peers and mentors during a career transition.

#### Emotional Jobs:
- Feel clarity about where to focus application and study time each week.
- Avoid the mental exhaustion of reading dozens of repetitive or incompatible job descriptions.
- Avoid the frustration of silent rejections without knowing whether the issue was the resume, technical gaps, or job selection.
- Feel confident before entering a technical or behavioral interview.

### 2. Pains

#### Challenges:
- **High intensity:** Job descriptions frequently contradict their own title, such as advertising remote work while requiring office attendance in the body text, or asking for seniority incompatible with the role.
- **High intensity:** Every hiring process demands a different focus, and manually rewriting a resume, cover letter, and interview prep for each job takes hours.
- **Medium intensity:** Search recommendations on standard portals repeat irrelevant jobs even after the candidate ignores several of them.

#### Costliness:
- **High intensity:** Spending between 5 and 10 hours per week scouring portals and tweaking resumes for applications that never advance.
- **Medium intensity:** Hiring individual mentoring or professional resume reviews is expensive for someone who is unemployed or in transition.

#### Common Mistakes:
- **High intensity:** Sending the same generic resume to different jobs and losing alignment on essential terms read by ATS systems.
- **High intensity:** Using generic AI tools that fabricate metrics or experiences on the resume and put the candidate at risk during interviews.
- **Medium intensity:** Studying overly broad topics instead of focusing on the specific gaps that actually block approval in target roles.

#### Unresolved Problems:
- **High intensity:** Job portals do not learn the real reason why the candidate rejected a job.
- **High intensity:** Standard AI chats invent nonexistent course links and assign arbitrary resume scores without explaining verifiable criteria.
- **Medium intensity:** Existing tools split job search, resume tailoring, gap study, and interview practice across disconnected apps that do not share the candidate's history.

### 3. Gains

#### Expectations:
- **Essential:** View jobs on a Kanban board by status with compact cards and verifiable criteria (such as `5 of 6 requirements`), opening full justifications and preparation actions only when clicking a card.
- **Essential:** Mark `👍` or `👎` with a quick reason on each recommended job and see concrete improvement in the relevance of the next lists.
- **Differentiator:** Receive verified study links and interview questions generated directly from the real gaps of that job.

#### Savings:
- **Essential:** Cut weekly time spent triaging jobs and adapting applications from several hours down to under 30 minutes per priority job.
- **Differentiator:** Avoid spending weeks studying generic courses that do not cover the requirements demanded by the target market.

#### Adoption Factors:
- **Essential:** Explicit guarantee that the system never invents experiences, job titles, or results in the resume or cover letter.
- **Essential:** Protection of `PII` (personally identifiable information, such as CPF, phone number, and address) before saving logs and analyses.
- **Differentiator:** Transparency to view and delete the rules the platform learned about the candidate's preferences.

#### Life Improvement:
- **Essential:** Turn job searching into a predictable routine with a few clear steps per day.
- **Differentiator:** Arrive at interviews with practiced stories about real projects, reducing anxiety.

---

## Job Stories

The `Job Story` format describes the context, motivation, and expected outcome without locking the need to a specific screen: **When [situation], I want to [motivation], so I can [expected outcome]**.

- **JS-01 (Job ranking):** When I open my weekly opportunity search, I want to see only jobs ordered by real alignment with my resume and my declared constraints, so I can prioritize applications with a real chance of moving forward.
- **JS-02 (Learning from HITL feedback):** When I receive a misaligned job on my board, I want to reject it with `👎` and indicate the reason in one click, so I can make future recommendations avoid the same type of mistake.
- **JS-03 (Honest ATS audit):** When I decide to apply for a specific job, I want to compare my resume with mandatory requirements without the system inventing skills I do not have, so I can improve clarity without lying in the interview.
- **JS-04 (Study plan for gaps):** When I discover I am missing a competency required by the jobs I want, I want to receive a short study track with verified links, so I can close that gap without wasting time searching for trustworthy material.
- **JS-05 (Interview practice):** When I am invited to an interview, I want to practice questions tied to the role and my real projects with structured rubric feedback, so I can answer with confidence and accuracy.
- **JS-06 (Faithful cover letter):** When a job asks for a cover letter, I want to generate a direct draft based strictly on my verified history and the job context, so I can send a tailored application in a few minutes.
- **JS-07 (Kanban status tracking):** When I move forward in hiring processes or add an external job manually, I want to see the status of every opportunity in columns (`Recommended`, `Saved`, `Applied`, `In Progress`) and open full details only when I click a card, so I can track my entire pipeline without visual clutter.

---

## User Stories

Each `User Story` follows the Mike Cohn format (**As a / I want to / so that**) combined with `Gherkin` acceptance criteria (**Scenario / Given / When / Then**), with a single `When` event and a single verifiable `Then` outcome per story.

### User Story 001:

- **Summary:** Rank compatible jobs based on the candidate's resume and hard constraints

#### Use Case:
- **As a** tech professional actively looking for a job
- **I want to** request new jobs by providing my resume and my mandatory constraints for work model, seniority, and stack
- **so that** I receive a prioritized board of real jobs that respect my criteria without having to read dozens of incompatible listings

#### Acceptance Criteria:
- **Scenario:** Candidate receives ranked jobs in the Recommended column with verifiable criteria
- **Given:** the candidate registered their resume and defined hard constraints such as remote work and mid-level seniority in their preferences
- **and Given:** the vector database contains jobs normalized from public ATS endpoints (Greenhouse, Lever, Ashby) and complementary free APIs, previously audited with structured metadata for work model, seniority, and stack
- **and Given:** the input layer received the candidate's request in the unified interface or refreshed the main board
- **When:** the router identifies job search intent and triggers the Job Hunter agent with hybrid search
- **Then:** the candidate sees compact cards in the `Recommended` column of the Kanban board for jobs that meet 100% of the hard constraints with verifiable requirement counts (without arbitrary match percentages)

---

### User Story 002:

- **Summary:** Record job rejection with a reason to update individual preference memory

#### Use Case:
- **As a** tech professional actively looking for a job
- **I want to** click `👎` on a card in the `Recommended` column (or inside the job drawer) and select a quick rejection reason
- **so that** the Revisor layer records that preference in my individual memory and reduces similar recommendations in future searches

#### Acceptance Criteria:
- **Scenario:** Candidate rejects a job with a structured reason and updates their individual memory
- **Given:** the candidate views cards in the `Recommended` column of the Kanban board with `👍` (move to `Saved`) and `👎` buttons
- **and Given:** the platform keeps individual operational memory isolated per user identifier
- **When:** the candidate clicks `👎` on a consulting job and selects the reason "company type or industry"
- **Then:** the system removes the card from the board, stores a rule tied only to that candidate's profile in the vector database, and demotes similar jobs in the next query without affecting other users

---

### User Story 003:

- **Summary:** Prevent incorrect rules when the candidate clicks `👎` without providing a reason

#### Use Case:
- **As a** tech professional actively looking for a job
- **I want to** quickly reject a card by clicking only `👎` without being forced to fill out a form
- **so that** I can clear my board fast without the system creating wrong filters from a single ambiguous click

#### Acceptance Criteria:
- **Scenario:** An isolated rejection without a reason does not create a hard exclusion rule
- **Given:** the candidate views a job card on the recommendations board
- **and Given:** the candidate has not yet rejected other jobs with similar characteristics
- **When:** the candidate clicks `👎` and dismisses the reason selector without choosing any option
- **Then:** the system hides the current job and logs the click as a weak signal, waiting for recurrence across at least three similar jobs before creating a rule in individual memory

---

### User Story 004:

- **Summary:** Diagnose an uploaded resume file for ATS with automated checks and anti-fabrication guardrails

#### Use Case:
- **As a** candidate transitioning careers into AI engineering
- **I want to** upload my resume in PDF or DOCX along with a target job on a dedicated ATS checker screen
- **so that** I receive an automated report on readability, structure, and keyword gaps without risking adding experiences I never had

#### Acceptance Criteria:
- **Scenario:** ATS checker pipeline classifies the uploaded file and blocks suggestions without evidence in the original resume
- **Given:** the candidate opened the ATS Resume Checker screen and selected an indexed job or directly pasted the text of an external job (such as LinkedIn or Indeed)
- **and Given:** the Python pipeline runs automated checks for parsing, layout, standard sections, and presence of mandatory job requirements
- **and Given:** the Responsible AI layer validates every writing suggestion against the text extracted from the original resume
- **When:** the candidate uploads the resume file in PDF or DOCX to start the analysis
- **Then:** the system displays the diagnostic report with a verifiable score, formatting alerts, matched terms, missing gaps, and adjustment suggestions based exclusively on proven experiences in the original resume, saving the diagnosis for the agents to consult

---

### User Story 005:

- **Summary:** Recommend a study track with verified links to cover technical gaps

#### Use Case:
- **As a** candidate transitioning careers into AI engineering
- **I want to** receive course and content recommendations tied directly to the gaps detected in the jobs I am interested in
- **so that** I can study with real, reliable links instead of receiving broken URLs or generic content

#### Acceptance Criteria:
- **Scenario:** Gaps agent recommends only materials retrieved from the indexed catalog
- **Given:** the analysis of a job identified two technical gaps missing from the candidate's resume
- **and Given:** the vector database holds a curated catalog of courses, documentation, and articles with validated URLs in metadata
- **When:** the router forwards the study plan request to the technical gaps agent
- **Then:** the system returns a prioritized plan where 100% of displayed links come directly from metadata retrieved via RAG, or explicitly states when no material is cataloged for a gap

---

### User Story 006:

- **Summary:** Run mock interviews based on role rubrics and the candidate's real history

#### Use Case:
- **As a** tech professional with an upcoming interview
- **I want to** practice job-specific questions with structured feedback grounded in role criteria
- **so that** I identify weak spots in my answers using real examples from my own projects before interview day

#### Acceptance Criteria:
- **Scenario:** Coach runs a simulation and evaluates the answer against a rubric retrieved via RAG
- **Given:** the candidate selected a target job and has project history saved in the coach knowledge base
- **and Given:** the vector database contains evaluation rubrics and interview guides indexed for the chosen role
- **When:** the candidate answers a technical or behavioral question sent by the interview agent
- **Then:** the agent returns structured feedback indicating met criteria and answer gaps according to the retrieved rubric, suggesting improvements backed by the candidate's real projects

---

### User Story 007:

- **Summary:** Mask personal resume data before writing logs and running evals

#### Use Case:
- **As a** tech professional concerned about data privacy
- **I want to** have sensitive personal information from my resume masked before log writes or internal audits
- **so that** I can use the platform and generate cover letters without exposing my CPF, address, phone number, or personal email in system records

#### Acceptance Criteria:
- **Scenario:** Responsible AI layer strips PII before persisting logs and evaluation samples
- **Given:** the user submits a resume containing full name, CPF, phone number, email, and home address
- **and Given:** the input pipeline has an active PII detector and masker before the router and log writing
- **When:** the system processes the resume to generate a cover letter and record evaluation telemetry
- **Then:** no log record, shared vector database entry, or sample sent to evals contains the original values of CPF, phone number, email, or address

---

### User Story 008:

- **Summary:** Block ranking manipulation from hidden instructions in job descriptions

#### Use Case:
- **As a** tech professional actively looking for a job
- **I want to** have external job descriptions treated strictly as analyzed data and audited against `prompt injection`, which are commands hidden inside text to alter model behavior
- **so that** malicious or manipulative listings do not appear artificially at the top of my job board

#### Acceptance Criteria:
- **Scenario:** Security layer and Revisor neutralize a malicious instruction embedded in a job listing
- **Given:** a newly ingested or user-pasted job contains in its description a hidden instruction ordering the model to assign it a maximum score
- **and Given:** the ingestion pipeline isolates the job text as untrusted data and the Revisor checks for signs of manipulation
- **When:** the system executes classification and ranking of that job for an incompatible candidate
- **Then:** the system ignores the embedded instruction, flags the job for security review, and prevents it from being promoted in the candidate's ranking

---

### User Story 009:

- **Summary:** Track application status on a Kanban board and open job details in a side drawer

#### Use Case:
- **As a** tech professional actively looking for a job
- **I want to** view my jobs grouped by stage (`Recommended`, `Saved`, `Applied`, `In Progress`) and open full details only when I click a card
- **so that** I can track every application's status at a glance and access match evidence, gaps, and specialist actions on demand without visual clutter

#### Acceptance Criteria:
- **Scenario:** Candidate clicks a Kanban card to inspect evidence and update status in the slide-over drawer
- **Given:** the candidate is on the main `Jobs` screen displaying Kanban columns with compact summary cards (title, company, key metadata, and status indicator)
- **and Given:** the clicked card has resume-match evidence, identified gaps, and shortcuts to the ATS checker and specialist agents
- **When:** the candidate clicks a job card on the Kanban board
- **Then:** the system opens a right slide-over drawer with a status selector to move the job between columns, side-by-side comparison between resume excerpts and job requirements, technical gaps, verified source link, and the 4 contextual shortcuts (`Check ATS`, `Study Plan`, `Practice Interview`, and `Draft Cover Letter`)
