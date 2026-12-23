# FleetMind AI

<div align="center">

### Intelligent Logistics & Agentic AI Platform

**Coordinate fleet operations with a full-stack workspace and human-reviewed, data-grounded AI assistance.**

<img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19" />
<img src="https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22" />
<img src="https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white" alt="Express 5" />
<img src="https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white" alt="Python 3.13" />
<img src="https://img.shields.io/badge/FastAPI-AI%20service-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
<img src="https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 17" />
<img src="https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white" alt="Prisma 7" />
<img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker Compose" />

</div>

> **Implementation note:** live tracking is simulated. Gemini and Mapbox are optional integrations. This repository does not include an AWS deployment configuration.

## Contents

- [Existing local setup and audit notes](#first-local-setup)
- [Implementation-verified project reference](#implementation-verified-project-reference)
  - [Problem, solution, and objectives](#problem-solution-and-objectives)
  - [Feature and module status](#feature-and-module-status)
  - [Technology stack](#technology-stack)
  - [System architecture](#system-architecture)
  - [Agentic AI design and workflow](#agentic-ai-design-and-workflow)
  - [Machine learning and predictions](#machine-learning-and-predictions)
  - [Database relationships](#database-relationships)
  - [Project structure](#project-structure)
  - [API reference](#api-reference)
  - [Authentication and security](#authentication-and-security)
  - [Verified setup and environment reference](#verified-setup-and-environment-reference)
  - [Docker and AWS direction](#docker-and-aws-direction)
  - [Testing, screenshots, and use cases](#testing-screenshots-and-use-cases)
  - [Limitations and roadmap](#limitations-and-roadmap)
  - [Contributing](#contributing)
  - [Author and license](#author-and-license)
- [Structured architecture and code audit](#structured-architecture-and-code-audit)

FleetMind manages vehicles, drivers, shipments, route planning, simulated tracking, maintenance, analytics and AI-assisted reviews for multiple organizations.

| Directory | Purpose | Local entry point |
| --- | --- | --- |
| `frontend/` | React and Vite web application | `src/main.jsx` on http://localhost:5173 |
| `backend/` | Express API, Socket.IO tracking and Prisma | `src/server.js` on http://127.0.0.1:5000 |
| `ai-service/` | FastAPI commands and delivery delay model | `fleetmind_command:app` on port 8002 |
| `backend/prisma/` | Database schema, migration history and optional development seed | `schema.prisma` |
| `scripts/` | Private bridge initialization and isolated integration tests | Run from the repository root |

## First local setup

Use Node 22.24 or a compatible newer Node release, npm, Python 3.13, Make and Docker Compose v2. Commands assume a Unix shell. Keep existing environment files when updating a checkout.

```sh
cp -n .env.example .env
cp -n backend/.env.example backend/.env
cp -n frontend/.env.example frontend/.env
cp -n ai-service/.env.example ai-service/.env
```

For a new installation, replace the password placeholder in both the root `.env` and the database URL in `backend/.env` with the same random local password. A hexadecimal password avoids URL escaping. An existing PostgreSQL volume keeps its original credentials. Keep private keys out of all `VITE_` variables because browsers can read them.

```sh
npm ci --prefix frontend
npm ci --prefix backend
(cd backend && node scripts/init-auth-secret.js)
python3 -m venv ai-service/.venv
ai-service/.venv/bin/python -m pip install -r ai-service/requirements-command.txt
ai-service/.venv/bin/python scripts/init-fleetmind-ai-bridge.py
make services
make migrate
```

Compose runs PostgreSQL 17 and Redis 7 on local ports 5432 and 6379. Check that `DATABASE_URL` points to the intended local database before running `make migrate`. The command applies pending Prisma migrations and generates the client. Preserve applied migration files. The API and Python processes use the same private key at `~/.fleetmind-ai/command-bridge.key`.

### Back up and rotate the local PostgreSQL credential

Before changing the PostgreSQL password for an existing local database, create and verify a private dump. Run this from the repository root on the Mac that runs Docker. The dump is ignored by Git and must remain private.

```sh
mkdir -p backups/database
umask 077
docker exec fleetmind-postgres pg_dump \
  -U fleetmind -d fleetmind -Fc \
  > backups/database/pre-credential-rotation.dump
test -s backups/database/pre-credential-rotation.dump && echo "Backup file created"
```

If the backup command fails, stop and resolve the error before rotating the password. Do not paste the dump or any credential into chat, source control, or logs.

To rotate the password, generate a fresh random hexadecimal value locally and use that same value in the root `.env` as `POSTGRES_PASSWORD` and in `backend/.env` inside the `DATABASE_URL` password. Keep `.env` values private. Set restrictive permissions on both service environment files:

```sh
chmod 600 backend/.env ai-service/.env
```

The `POSTGRES_PASSWORD` setting is used to initialize a new PostgreSQL data directory; changing it alone does not change the password of an existing database. For the running local database, connect as an authorized database administrator and run `ALTER ROLE fleetmind WITH PASSWORD '...';` using the newly generated value locally. Do not place the password in a command that may be saved in shell history. Restart the backend after updating its URL and verify the backend health endpoint and a signed-in database-backed page. Redis and the AI service do not use the PostgreSQL password. Keep the verified dump until the updated configuration and database connection have been confirmed.

## Start the app

Run `make ai`, `make backend` and `make frontend` in separate terminals. Open http://localhost:5173 and register a local account. Opening the app in a new tab or reloading it requires sign-in. Successful registration starts an authenticated session in that tab. Following in-app links keeps that session. Use the same hostname throughout for the refresh cookie. The refresh endpoint requires both the matching cookie and an unexpired bearer token from the active tab. The API health endpoint is http://127.0.0.1:5000/api/v1/health.

- The core Python dependencies support local chat and predictions. For optional Gemini chat, install `google-genai` from the versions in `ai-service/requirements.txt` and configure the two Gemini fields in `ai-service/.env`. The full file records the larger development environment.
- Mapbox is optional. Set the browser public token in `frontend/.env` for street maps and the server access token in `backend/.env` for road directions. Without these tokens the UI offers geographic plots and estimated routes.
- Tracking simulates GPS. This repository currently describes a local deployment.

## Login and registration

Solve the addition CAPTCHA before signing in or creating an account. Each question is valid for one attempt within five minutes and only works on its original form. Use the refresh button to request another question. The API issues questions through JSON POST requests to `/api/v1/auth/login-captcha` and `/api/v1/auth/register-captcha`. Include the returned ID as `captchaId` and the sum as an `answer` string with the corresponding login or registration request.

## Reset a local development password

On your development Mac, open [Forgot password?](http://localhost:5173/forgot-password). Enter your registered email and a new password twice. Answer the addition question and select **Reset password**. Each question is valid for one attempt within five minutes. Use the refresh button for a new question.

Approve your own request with Touch ID or your Mac login password in the macOS prompt. The local Mac operator can reset any account in this development database, just as with the terminal tool. Cancel unexpected prompts. FleetMind receives the approval result and never sees your Mac password. The prompt requires a graphical Mac session and the Swift command line tools. No email service is required. The browser reset is disabled in production.

### Terminal-only alternative

The Finder launcher mentioned in older setup notes is not present in the current checkout. A trusted operator with terminal access and local database credentials can run the following from the project root.

```sh
npm --prefix backend run reset-password
```

Enter the registered email when prompted, then type the new password twice at the hidden prompts. Use 12–128 characters without leading or trailing whitespace. Press Ctrl+C to cancel. The command updates only the existing account’s password and revokes its sessions across organizations. It preserves memberships, roles and fleet records. Sign in again at http://localhost:5173/login.

Both options require the local development database and a generated Prisma client.

## Verification

| Command | Checks |
| --- | --- |
| `make test` | Frontend, backend unit and Python tests |
| `make check` | Unit tests, frontend production build, ESLint, Compose configuration and Prisma schema |
| `make integration` | API tests with temporary PostgreSQL and Redis containers, local FastAPI and isolated API processes |

Run `npm --prefix backend run db:generate` after schema changes and before the first integration run. Docker must be running for integration tests. The runner uses random loopback ports, temporary credentials and fresh database storage. It stops the containers when finished. Running individual opt-in integration tests directly can leave test organizations in the configured database.

Local backups, credentials, dependencies, generated clients and build output are ignored by Git. The CI workflow runs the checks without deploying the application.

## Architecture and audit

This section records the architecture review supplied on 22 December 2026. It is a point-in-time audit; current commands, configuration and service behavior can change. The audit did not modify files or database records. Passenger Trip work was outside its scope.

### Architecture

| Part | Responsibility | Entry point |
| --- | --- | --- |
| Frontend | React and Vite application, authenticated page routing, maps, analytics and forms | `frontend/src/main.jsx`, routes in `frontend/src/App.jsx` |
| Backend | Express API, authentication, tenant authorization, business services, Prisma and Socket.IO | `backend/src/server.js`, route registration in `backend/src/app.js` |
| Database | PostgreSQL schema and migration history | `backend/prisma/schema.prisma`, `backend/prisma/migrations/` |
| AI service | FastAPI command endpoint and local delivery-delay model | `ai-service/fleetmind_command.py`, `ai-service/fleetmind_predictions.py` |
| Local infrastructure | PostgreSQL and Redis development services | `docker-compose.yml` |

The audit found 16 Express route groups and 21 protected application pages. It found matching frontend API integrations and no unresolved local imports. Tracking positions are simulated. The six AI agents and five workflows produce review material; they do not automatically execute fleet operations. Delivery delay has an experimental logistic model, fuel analysis is formula-based, and maintenance analysis is rule-based.

### Audit result recorded on 22 December 2026

The report recommended continued development and holding production deployment until the high-priority findings are resolved. It recorded 0 confirmed critical, 10 high, 15 medium and 9 low-priority findings. Its results belong to the audit date and are not a current deployment certification.

The report reused an earlier test run: 26 frontend tests, 92 backend unit tests, 12 Python tests and 18 integration suites passed. It also recorded successful build, lint, Prisma validation and Compose validation; zero unresolved local imports, empty source files or empty project folders; and no pending migration or checksum mismatch. These are historical audit results. Use the verification commands above to check the current checkout.

### High-priority items from the audit

| Finding | Evidence recorded | Proposed action |
| --- | --- | --- |
| Database credential in an old archive | `backups/structure-review-20261221/before.zip` included a Compose configuration with a credential matching local configuration. | Back up the database privately, rotate the database role credential, update local configuration, and define retention for old backups. Never put credentials in Git. |
| Duplicate database configuration | `backend/.env` had two `DATABASE_URL` assignments. | Confirm the intended local database and retain one authoritative setting. |
| No Git recovery history | At audit time, the app source was untracked and there were no commits or remote. | Review the source tree, exclude secrets and generated output, then establish private Git history and an appropriate remote. |
| Repeated Prisma migrations | Five migration SQL files repeated the active-shipment index changes; the audit also noted Prisma schema comparison differences. | Investigate schema comparison behavior and add drift checks. Preserve all applied migrations; do not rewrite history. |
| No production password recovery | Recovery relied on localhost and macOS approval; production directed users to an administrator. | Design verified account-ownership recovery with expiring single-use tokens, rate limits and session revocation. CAPTCHA alone does not verify account ownership. |
| Loopback service networking | Backend and AI service connection settings assumed local loopback. | Make listen addresses and internal service URLs deployment-configurable before separating services into containers. |
| AI bridge key provisioning | Backend and Python service read a shared local file under the user's home directory. | Provision the key through a protected deployment secret store while preserving authenticated service communication. |
| Workflow restart recovery | `backend/src/services/workflowReviewCore.js` schedules work inside the API process with `setImmediate`. | Add durable execution, idempotency, retry policy, leases and stale-run recovery before scaling. |
| Process-local CAPTCHA and rate limits | `backend/src/services/captcha.js` stores challenges in a `Map`; default rate limiting is in memory. | Use shared storage and atomic challenge consumption for multi-instance deployment. Configure trusted proxy behavior. |
| Production infrastructure absent | Compose starts PostgreSQL and Redis; CI verifies but does not deploy. No app Dockerfiles or deployment workflow were identified. | Define production images, network boundaries, TLS, managed database, secrets, monitoring, deployment and rollback. |

The first three security and recovery items above are the current local priority. The credential rotation procedure is documented in “Back up and rotate the local PostgreSQL credential.”

### Medium-priority items from the audit

| Finding | Evidence recorded | Proposed action |
| --- | --- | --- |
| Mapbox backend configuration | Backend routing reads `MAPBOX_ACCESS_TOKEN`; frontend and server tokens have different purposes. | Configure the backend token privately and test provider success and fallback. Browser tokens are public and should be origin-restricted. |
| Demo and test data | The read-only audit counted one demo organization, two demo-prefixed vehicles, three demo-prefixed drivers and one demo-prefixed shipment; it warned that prefixes can match records in other organizations. | Review tenant ownership before any data cleanup. Avoid prefix-only deletes. |
| Simulated tracking | Route simulations generate and store positions; no device telemetry ingestion was identified. | Keep the simulation clearly labeled. Add authenticated device ingestion only if real GPS tracking is required. |
| Single-process tracking | Simulation jobs and Socket.IO coordination are local to a process; Redis is used for tracking tickets. | Add distributed job ownership and Socket.IO coordination before running multiple replicas. |
| Limited route coverage | Shipment locations accept text while route planning requires cities from a fixed coordinate list. | Add validated coordinate selection or geocoding and explain unsupported locations. |
| Fixed selection limits | Some route, tracking and prediction selectors limit returned records. | Add searchable pagination with continuation information. |
| AI capability boundaries | Local agents summarize organization aggregates; workflows create review requests. | Keep capability descriptions accurate and preserve human review. Add typed, permission-checked tools only through a separate design. |
| Prediction maturity | Delay is experimental ML; fuel is formula-based; maintenance is rule-based; route prediction has no identified handler. | Display methods, sample sizes and limits; validate against historical outcomes. |
| Report persistence | The Prisma `Report` model had no application persistence workflow and zero rows at audit time. | Decide whether stored report generation is in scope before adding APIs. |
| Python dependencies | Core and full requirements represented different environments; optional Gemini needs extra packages. | Separate core, optional provider and development dependencies and lock reproducible versions. |
| Readiness checks | API health reported process state without checking dependencies. | Separate liveness from readiness and use bounded database and service checks. |
| Environment permissions | Service environment files had broader read permissions than the root file. | Restrict local environment files and use managed secrets in production. |
| Test gaps | Unit and integration suites did not cover full browser, deployment, restore and restart-recovery behavior. | Add browser, deployment, database restoration and workflow recovery tests. |

### Low-priority candidates and files to retain

The audit identified these as likely unused after checking imports and CLI/configuration references: `frontend/public/icons.svg`, `backend/src/utils/ApiError.js` and `backend/src/utils/asyncHandler.js`. It also identified possible unused frontend, backend and Python dependencies. These are review candidates, not instructions to delete them. Remove dependencies only after checking runtime, generated-client, CLI, build and optional-provider use.

Keep lazy-loaded pages referenced by `frontend/src/App.jsx`, Prisma schema and applied migrations, scripts invoked by Make or CI, generated Prisma client inputs, Docker ignore files and test files. The seed is an explicit development CLI, not a production seed. Applied migration files must be preserved.

### Test coverage proposed by the audit

The audit proposed adding browser flows for authentication, authorization, route planning and notifications; production authentication configuration tests; workflow restart recovery tests; migration comparison; backup restoration; distributed CAPTCHA and tracking checks; AI bridge and Gemini tests; and production deployment smoke tests. These are recommendations only. Proposed test files are not automatically present unless added separately.

### AWS direction proposed by the audit

The report suggested S3 and CloudFront for the frontend; ECS Fargate for Express and FastAPI; RDS for PostgreSQL; ElastiCache for Redis; ECR for images; Secrets Manager for private values; CloudWatch for monitoring; ACM and Route 53 for HTTPS and DNS; and GitHub Actions with AWS OIDC for deployment. It also suggested Terraform or AWS CDK for infrastructure. This is a target architecture, not deployed infrastructure. No AWS resources were accessed or changed during the audit.

### Staged action plan

1. Protect local data and credentials: create a private database backup, rotate the affected credential, correct local file permissions and review Git exclusions.
2. Establish source recovery: review intended files, exclude environment files, backups and generated output, then create the initial private Git history.
3. Improve database consistency: investigate repeated index migrations and schema comparison, retain applied history, and classify demo/test data by tenant before considering cleanup.
4. Improve application reliability: address production recovery, route configuration, distributed CAPTCHA/rate limits, readiness checks and durable workflow execution.
5. Expand verification: add browser, deployment, recovery, migration and backup-restore tests.
6. Prepare deployment separately: create production images and infrastructure, then verify TLS, secrets, database access, rollback and monitoring in staging before AWS production.

The audit is a review and proposal. It does not authorize deletion, database cleanup, Passenger Trip changes or deployment.

## Implementation-verified project reference

This supplement preserves the setup and dated audit notes above while adding a cross-check against the current source tree. It describes what is implemented in this checkout, not a production certification. In particular, older audit wording above that says there are “No app Dockerfiles” is superseded by the current tree: `frontend/Dockerfile`, `backend/Dockerfile`, and `ai-service/Dockerfile` exist and `docker-compose.yml` builds them. There is still no production Compose file, infrastructure-as-code, deployment workflow, or verified AWS deployment.

### Problem, solution, and objectives

FleetMind brings fleet, driver, shipment, route, maintenance, fuel, and expense records together with operational analytics. Its AI service summarizes validated organization-level aggregates; it does not connect directly to PostgreSQL or take fleet actions.

Project objectives demonstrated by the implementation:

- Deliver a full-stack operations UI and versioned REST API.
- Enforce tenant scope and role checks in the backend, not only in the UI.
- Persist fleet and workflow records in PostgreSQL through Prisma.
- Compare route options while distinguishing Mapbox directions from geographic estimates.
- Coordinate deterministic AI analysis steps and record human review decisions.
- Offer a narrow, conditional delivery-delay ML baseline without claiming a deployed pretrained model.
- Make local setup, tests, and service composition reproducible.

### Feature and module status

| Module | Status | Implementation boundary |
| --- | --- | --- |
| Dashboard | Implemented | API-backed operational summary |
| Vehicle management | Implemented | Vehicle create/read/update and eligible removal |
| Driver management | Implemented | Driver records and vehicle assignment/release |
| Shipment management | Implemented | Shipment CRUD, dispatch options, dispatch, and status transitions |
| Live fleet tracking | Simulated | Interpolated positions are stored as tracking events; not device GPS |
| Route planning and comparison | Implemented with conditional provider | Up to three route options; Mapbox driving directions when configured, otherwise geographic estimates |
| AI Command Center | Implemented | Local summaries; optional Gemini chat using a supplied organization snapshot |
| Agent workflows | Implemented, process-local | Five workflow templates with sequential local analysis steps |
| Predictions and insights | Implemented with method-specific limits | Delay screening, fuel formula, maintenance rules, and conditional delay baseline |
| Human-in-the-loop approvals | Implemented as review records | Approval/rejection changes review state only; it does not carry out an operational action |
| Fleet performance and analytics | Implemented | Organization-level fleet/vehicle analytics |
| Fuel analytics | Implemented | Fuel record management and derived analysis |
| Maintenance management | Implemented | Record lifecycle and status transitions |
| Cost reports | Partially implemented | Expense records and summaries; no general report-generation endpoint |
| Notifications | Implemented | In-app records, alert scan, and read state; no email or SMS provider |
| Audit logs | Implemented | Tenant-scoped event history, restricted by role |
| Settings | Implemented | Profile and organization settings |
| Organization management | Partially implemented | Registration creates an organization; members can be listed and owner-managed, but there is no invitation workflow |
| Authentication | Implemented | CAPTCHA-protected registration/login and rotating sessions; local password reset is development/test-only |

Passenger Trip management is not documented as a separate implemented product module. A schema field or a label in a screen is not evidence of a complete passenger-trip workflow.

### Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, Vite 8, React Router, Redux Toolkit, Tailwind CSS 4, Recharts, Mapbox GL |
| API | Node.js 22, Express 5, Socket.IO, Prisma Client, Zod, Helmet |
| Database | PostgreSQL 17 and Prisma 7 |
| AI service | Python 3.13, FastAPI, Pydantic, Uvicorn; optional Google GenAI SDK |
| Supporting service | Redis 7 for short-lived tracking socket tickets |
| Local operations | Dockerfiles, Docker Compose, Make, GitHub Actions |

The full pinned `ai-service/requirements.txt` includes more packages than the current command/prediction source requires. Installed dependencies such as LangChain or LangGraph are not evidence that the current workflows use those frameworks.

### System architecture

```mermaid
flowchart LR
    Browser["React and Vite browser client"]
    Nginx["Nginx in frontend container"]
    API["Express REST API and Socket.IO"]
    DB[("PostgreSQL")]
    Redis[("Redis")]
    AI["FastAPI command and prediction service"]
    Gemini["Optional Gemini API"]
    Mapbox["Optional Mapbox APIs"]

    Browser -->|"Local: REST and Socket.IO"| API
    Browser -->|"Compose: API and socket paths"| Nginx
    Nginx --> API
    API -->|"Prisma queries"| DB
    API -->|"Short-lived tracking tickets"| Redis
    API -->|"Private bridge; aggregate facts"| AI
    AI -. "Only when configured and selected" .-> Gemini
    API -. "Optional driving directions" .-> Mapbox
    Browser -. "Optional map tiles" .-> Mapbox
```

In direct local development, Vite uses port `5173`, the API uses `5000`, AI uses `8002`, PostgreSQL uses `5432`, and Redis uses `6379`. Compose exposes the frontend on `5174` and backend on `5001`, both bound to loopback; the internal backend port remains `5000`.

#### Browser and backend request flow

```mermaid
sequenceDiagram
    actor Member
    participant UI as React client
    participant API as Express API
    participant DB as PostgreSQL
    participant Socket as Socket.IO

    Member->>UI: Open protected page
    UI->>API: JSON request with bearer token
    API->>API: Verify session, active membership, role, and tenant
    API->>DB: Execute tenant-scoped query
    DB-->>API: Result
    API-->>UI: Versioned JSON
    UI->>API: Request tracking socket ticket
    UI->>Socket: Connect with ticket
    Socket-->>UI: tracking:changed invalidation
    UI->>API: Fetch current state over authenticated REST
```

### Agentic AI design and workflow

These are bounded, fact-based analysis roles, not independent autonomous models or tool-using agents. `backend/src/repositories/aiRepository.js` captures tenant-scoped aggregate facts; the Python service formats those facts into summaries and has no database credentials or fleet-write API.

| Agent role | Inputs | Actual output behavior |
| --- | --- | --- |
| Orchestrator Agent | Aggregate snapshot of fleet, shipments, routes, fuel, maintenance, and run counts | Combines summary sections and highlights items for manual review |
| Route Optimizer Agent | Route counts and aggregate snapshot | Refers the operator to existing route planning; it does not recalculate or change routes |
| Fleet Monitoring Agent | Fleet/driver/shipment status counts, assignment counts, deadlines | Summarizes statuses and flags overdue or unassigned records |
| Cost Intelligence Agent | Stored fuel record counts, litres, and INR fuel totals | Summarizes recorded fuel facts; does not create expenses or estimate missing actuals |
| Predictive Maintenance Agent | Vehicle maintenance status and overdue maintenance counts | Status-based review reminder, not failure-probability prediction |
| Reporting Agent | Same organization-level aggregate snapshot | Combines available facts into a report-style summary |

#### Multi-agent workflow

Five workflow templates are defined in [`backend/src/services/workflowReviewCore.js`](backend/src/services/workflowReviewCore.js): complete fleet analysis, delivery delay analysis, route optimization review, maintenance review, and daily fleet report. Each runs its configured steps sequentially. Gemini mode can append a Gemini summary after local steps.

```mermaid
flowchart TD
    Start["Authorized member starts a template"]
    Snapshot["Capture tenant-scoped aggregate snapshot"]
    Orchestrator["Orchestrator"]
    Monitor["Fleet Monitoring"]
    Route["Route Optimizer"]
    Cost["Cost Intelligence"]
    Maintenance["Predictive Maintenance"]
    Reporting["Reporting"]
    GeminiChoice{"Gemini mode selected?"}
    GeminiSummary["Optional Gemini summary"]
    Persist["Persist workflow and agent runs"]
    Review["Create pending review"]
    Decision{"Human decision"}
    Approved["Mark approved"]
    Rejected["Mark rejected"]
    Audit["Record audit result; no fleet action"]

    Start --> Snapshot --> Orchestrator --> Monitor --> Route --> Cost --> Maintenance --> Reporting --> GeminiChoice
    GeminiChoice -->|"Yes"| GeminiSummary --> Persist
    GeminiChoice -->|"No"| Persist
    Persist --> Review --> Decision
    Decision -->|"Approve"| Approved --> Audit
    Decision -->|"Reject"| Rejected --> Audit
```

The diagram shows the complete fleet template; other templates run fewer roles. Workflow steps and review records are persisted, but the scheduler uses the API process (`setImmediate`), not a durable distributed queue. Approving a review records a decision and closes the review workflow; it does not dispatch, edit a route, or schedule maintenance.

#### Human approval flow

```mermaid
sequenceDiagram
    actor Reviewer
    participant UI as Approvals page
    participant API as Workflow review API
    participant DB as PostgreSQL

    Reviewer->>UI: Inspect completed analysis
    UI->>API: Submit approve or reject decision
    API->>API: Require OWNER, ADMIN, or MANAGER role
    API->>DB: Atomically update pending review and workflow state
    API->>DB: Write tenant-scoped audit event
    DB-->>API: Persist decision
    API-->>UI: Return updated review status
    Note over UI,DB: No shipment, route, or maintenance action is triggered
```

#### AI service and Gemini integration

```mermaid
sequenceDiagram
    actor User
    participant UI as AI page
    participant API as Express API
    participant Facts as Aggregate repository
    participant AI as FastAPI service
    participant Gemini as Optional Gemini API

    User->>UI: Submit local analysis or chat
    UI->>API: Authenticated request
    API->>Facts: Read current organization facts
    Facts-->>API: Aggregate snapshot
    API->>AI: Private bridge request
    alt Local mode
        AI-->>API: Deterministic local summary
    else Gemini selected and configured
        AI->>Gemini: Question and aggregate facts
        Gemini-->>AI: Natural-language summary
        AI-->>API: Bounded response; provider errors sanitized
    end
    API-->>UI: Result and captured-at time
```

Gemini requires the optional SDK, `FLEETMIND_GEMINI_API_KEY`, and `FLEETMIND_GEMINI_MODEL` in the private AI-service environment. A guarded prompt limits responses to supplied aggregate facts and disallows claiming live GPS, arbitrary tool actions, or unsupported predictions. The service has no conversational-memory store; Gemini questions and responses are not persisted as chat history. Workflow/agent run records are persisted separately.

### Machine learning and predictions

| Insight | Method actually implemented | Boundary |
| --- | --- | --- |
| Delivery-delay flags | Deterministic rules | Uses status, scheduled deadline, and driver/vehicle assignment |
| Delivery-delay score | On-demand logistic regression baseline | Single feature: time from shipment creation to scheduled delivery |
| Fuel consumption | Formula | Saved route distance divided by entered fuel economy; estimate only |
| Maintenance risk | Deterministic rules | Recorded vehicle/maintenance status; not a failure probability |
| Route alternatives | Mapbox Directions or geographic scenarios | Not an ML prediction; fallback geometry is not a road route |

No trained model artifact is bundled. The Python delay baseline fits from eligible historical delivered shipments when called, uses a time-separated train/test split, checks minimum sample/outcome counts, compares Brier score to a constant baseline, and declines to score when evidence is insufficient or fails to improve the baseline. Its API returns either `ML_LOGISTIC` or a specific insufficient-data reason. The supported prediction request kinds are delivery delay, fuel consumption, and maintenance risk; the Prisma `ROUTE_OPTIMIZATION` enum is not an implemented prediction endpoint.

### Database relationships

The schema and migrations live under [`backend/prisma/`](backend/prisma/). Nearly all operational records carry `organizationId`; composite relations and constraints keep linked records within an organization.

```mermaid
erDiagram
    User ||--o{ RefreshToken : owns
    User ||--o{ OrganizationMember : joins
    Organization ||--o{ OrganizationMember : includes
    Organization ||--o| OrganizationSettings : configures
    Organization ||--o{ Vehicle : owns
    Organization ||--o{ Driver : owns
    Organization ||--o{ Shipment : owns
    Organization ||--o{ RoutePlan : owns
    Organization ||--o{ FuelRecord : owns
    Organization ||--o{ Expense : owns
    Organization ||--o{ MaintenanceRecord : owns
    Organization ||--o{ WorkflowRun : owns
    Organization ||--o{ AgentRun : owns
    Organization ||--o{ Prediction : owns
    Organization ||--o{ Approval : owns
    Organization ||--o{ Notification : owns
    Organization ||--o{ AuditLog : owns
    Organization ||--o{ Report : owns
    OrganizationMember ||--o{ Approval : decides
    OrganizationMember ||--o{ Notification : receives
    OrganizationMember ||--o{ AuditLog : acts
    OrganizationMember ||--o{ Report : requests
    Vehicle ||--o{ VehicleAssignment : assigned
    Driver ||--o{ VehicleAssignment : assigned
    Vehicle ||--o{ Shipment : transports
    Driver ||--o{ Shipment : drives
    Shipment ||--o{ ShipmentEvent : records
    Shipment ||--o{ TrackingEvent : tracks
    Vehicle ||--o{ TrackingEvent : reports
    Shipment ||--o{ RoutePlan : planned_for
    Vehicle ||--o{ RoutePlan : uses
    RoutePlan ||--o{ RouteStop : contains
    Vehicle ||--o{ FuelRecord : consumes
    Vehicle ||--o{ Expense : incurs
    Vehicle ||--o{ MaintenanceRecord : serviced
    WorkflowRun ||--o{ AgentRun : coordinates
    WorkflowRun ||--o{ Approval : requests
    AgentRun ||--o{ Prediction : produces
    Shipment ||--o{ Prediction : analyzed
    Vehicle ||--o{ Prediction : analyzed
```

`OrganizationSettings` is one-to-one with an organization. Some links are optional. The diagram summarizes the logical relationships; refer to `schema.prisma` for field types, indexes, composite tenant foreign keys, and partial unique constraints.

### Project structure

```text
.
├── .github/workflows/checks.yml
├── ai-service/
│   ├── fleetmind_command.py
│   ├── fleetmind_predictions.py
│   ├── requirements*.txt
│   ├── Dockerfile
│   └── tests/
├── backend/
│   ├── prisma/schema.prisma
│   ├── prisma/migrations/
│   ├── scripts/
│   ├── src/
│   │   ├── config/ constants/ controllers/ middleware/
│   │   ├── repositories/ routes/ services/ sockets/
│   │   └── utils/ validators/
│   ├── tests/{unit,integration,support}/
│   ├── Dockerfile
│   └── package.json
├── frontend/
│   ├── public/
│   ├── src/{components,constants,hooks,pages,services,styles,utils}/
│   ├── tests/
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
├── scripts/
├── docker-compose.yml
├── Makefile
└── .env.example
```

Requested `database/`, `infrastructure/`, root `nginx/`, `docs/`, and root `tests/` directories are absent; schema/migrations and tests are kept within `backend/` and `ai-service/`. Nginx configuration is `frontend/nginx.conf`. There is no root `pyproject.toml`, root `requirements.txt`, or `docker-compose.prod.yml`.

### API reference

All Express paths below are mounted under `/api/v1`. Protected routes require a bearer access token; role and tenant checks are enforced server-side.

| Resource base | Implemented route paths |
| --- | --- |
| `/health` | `GET` |
| `/auth` | `POST /register-captcha`, `/login-captcha`, `/register`, `/login`, `/refresh`, `/logout`; `GET /me`, `/organization/settings`; local development/test only: `POST /reset-captcha`, `/reset-password` |
| `/vehicles` | `GET /`, `/:id`; `POST /`; `PATCH /:id`; `DELETE /:id` |
| `/drivers` | `GET /`, `/available-vehicles`, `/:id`; `POST /`, `/:id/assignments`; `PATCH /:id`; `DELETE /:id`, `/:id/assignments/current` |
| `/shipments` | `GET /`, `/:id`, `/:id/dispatch-options`; `POST /`, `/:id/dispatch`; `PATCH /:id`, `/:id/status` |
| `/tracking` | `GET /`, `/overview`, `/:id`, `/:id/history`, `/:id/options`; `POST /socket-ticket`, `/:id/start`, `/:id/pause` |
| `/routes` | `GET /`, `/shipments`; `POST /preview`, `/`; `PATCH /:id/cancel` |
| `/ai` | `GET /overview`, `/runs`; `POST /chat`, `/runs` |
| `/workflow-review` | `GET /templates`, `/runs`, `/reviews`; `POST /runs`, `/runs/:id/cancel`, `/reviews/:id/decision` |
| `/prediction-analysis` | `GET /options`, `/history`; `POST /runs` |
| `/fleet-analytics` | `GET /summary`, `/vehicles` |
| `/fuel-analytics` | `GET /options`, `/records`; `POST /records`; `PATCH`, `DELETE /records/:id` |
| `/maintenance-live` | `GET /options`, `/records`; `POST /records`; `PATCH /records/:id`, `/records/:id/status` |
| `/cost-reports` | `GET /options`, `/records`; `POST /records`; `PATCH`, `DELETE /records/:id` |
| `/notification-inbox` | `GET /records`; `POST /scan`, `/read-all`; `PATCH /records/:id/read` |
| `/audit-history` | `GET /records`, `/records/:id` |
| `/organization-settings` | `GET /`, `/members`; `PATCH /profile`, `/organization`, `/members/:id` |

The internal FastAPI service exposes `/health`, `/v1/command`, `/v1/predictions/health`, and `/v1/predictions/delay`. It is not a public browser API. No OpenAPI/Swagger specification is registered by the current source.

### Authentication and security

- Passwords use Node `scrypt`; access JWTs expire after 15 minutes. Refresh tokens last seven days, are stored as hashes, and rotate during refresh.
- The refresh credential is an `HttpOnly`, `SameSite=Strict` cookie, marked `Secure` in production. The access token is held in frontend module memory, not local or session storage.
- The API revalidates the session and active organization membership and derives tenant scope from that membership. The browser does not choose the database tenant by submitting an organization ID.
- Roles are `OWNER`, `ADMIN`, `MANAGER`, `DISPATCHER`, `DRIVER`, and `VIEWER`. Read/write, audit, member administration, and approval routes have separate role requirements.
- Helmet, configured CORS, JSON request limits, origin checks on authentication POSTs, input validation, and rate limits are present.
- The AI bridge key is generated locally and stored outside the repository. Gemini provider details are sanitized; no database key or operational tool is given to Gemini.
- `VITE_` variables are public build-time values. Never place secrets in frontend environment variables.

The implementation is not production-certified. Captcha/rate-limit state and workflow scheduling are process-local. Review deployment-specific TLS, secret storage, shared coordination, monitoring, recovery, and network controls before public exposure.

#### Shipment lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> ASSIGNED: dispatch
    ASSIGNED --> IN_TRANSIT: begin transit
    IN_TRANSIT --> DELIVERED: mark delivered
    IN_TRANSIT --> DELAYED: mark delayed
    DELAYED --> IN_TRANSIT: resume transit
    ASSIGNED --> CANCELLED: cancel
    IN_TRANSIT --> CANCELLED: cancel
    DELAYED --> CANCELLED: cancel
    DELIVERED --> [*]
    CANCELLED --> [*]
```

#### Authentication flow

```mermaid
sequenceDiagram
    actor Member
    participant UI as React client
    participant API as Auth API
    participant DB as PostgreSQL

    Member->>UI: Complete CAPTCHA and submit login or registration
    UI->>API: JSON request
    API->>API: Validate origin, rate limit, consume CAPTCHA
    API->>DB: Verify or create account, organization, and session
    DB-->>API: Membership and refresh-token record
    API-->>UI: Access token plus HttpOnly refresh cookie
    UI->>API: Bearer-authenticated request
    API->>DB: Revalidate token session and active membership
    API-->>UI: Tenant-authorized response
    UI->>API: Refresh before access-token expiry
    API->>DB: Revoke old refresh token and create replacement
    API-->>UI: New access token and rotated cookie
```

### Verified setup and environment reference

Runtime versions are grounded in the Dockerfiles and CI workflow: Node 22, Python 3.13, PostgreSQL 17, and Redis 7. There is no checked-in repository remote, so use the published repository URL rather than assuming a GitHub slug:

```sh
read -r -p "Paste the verified repository URL: " REPOSITORY_URL
git clone "$REPOSITORY_URL" FleetMind-AI
cd FleetMind-AI
```

Copy example files without overwriting existing local configuration:

```sh
cp -n .env.example .env
cp -n backend/.env.example backend/.env
cp -n frontend/.env.example frontend/.env
cp -n ai-service/.env.example ai-service/.env
```

Set a private local PostgreSQL password in root `.env` and use the same value in `backend/.env`'s `DATABASE_URL`. Then initialize the API signing secret, bridge key, dependencies, local DB/cache, and Prisma:

```sh
(cd backend && node scripts/init-auth-secret.js)
python3 scripts/init-fleetmind-ai-bridge.py
npm ci --prefix frontend
npm ci --prefix backend
python3 -m venv ai-service/.venv
ai-service/.venv/bin/python -m pip install -r ai-service/requirements-command.txt
docker compose up -d postgres redis
make migrate
```

Run each service from the repository root in a separate terminal:

```sh
make ai
make backend
make frontend
```

Browse to `http://localhost:5173`; local API health is `http://127.0.0.1:5000/api/v1/health`. To enable Gemini, install `ai-service/requirements.txt`, set `FLEETMIND_GEMINI_API_KEY` and `FLEETMIND_GEMINI_MODEL` in `ai-service/.env`, and restart the AI process.

| Example file | Variables documented there |
| --- | --- |
| Root `.env.example` | `POSTGRES_PASSWORD` |
| `backend/.env.example` | Runtime/port/origin settings, `DATABASE_URL`, AI host/port, `REDIS_URL`, optional `MAPBOX_ACCESS_TOKEN`; generate `FLEETMIND_JWT_SECRET` locally |
| `frontend/.env.example` | `VITE_API_BASE_URL`, optional public `VITE_MAPBOX_TOKEN` |
| `ai-service/.env.example` | Optional `FLEETMIND_GEMINI_API_KEY`, `FLEETMIND_GEMINI_MODEL` |

Do not copy actual environment values into documentation, issue reports, or browser variables.

### Docker and AWS direction

`docker-compose.yml` contains PostgreSQL, Redis, FastAPI, Express, and the Nginx-served frontend. Start all containers after preparing env files and the bridge key:

```sh
docker compose up --build -d --wait
docker compose ps
make migrate
```

Stop containers without deleting named data volumes:

```sh
docker compose down
```

This is the local Compose stack. Although the service Dockerfiles are present, there is no `docker-compose.prod.yml`, infrastructure-as-code, or deployment pipeline.

The following is a proposed AWS direction only; it does not describe existing or deployed AWS resources:

```mermaid
flowchart TB
    Users["Users"]
    DNS["Route 53 and ACM"]
    CDN["CloudFront"]
    S3["Private S3 frontend origin"]
    ALB["Application Load Balancer"]
    ECS["ECS Fargate"]
    API["Express API"]
    AI["Python AI service"]
    RDS[("RDS PostgreSQL")]
    Cache[("ElastiCache Redis")]
    ECR["ECR images"]
    Secrets["Secrets Manager"]
    Logs["CloudWatch"]
    CI["GitHub Actions with OIDC"]
    Provider["Optional Gemini and Mapbox"]

    Users --> DNS --> CDN
    CDN --> S3
    CDN --> ALB
    ALB --> API
    API --> RDS
    API --> Cache
    API --> AI
    AI -. "Optional external request" .-> Provider
    ECS --> ECR
    Secrets --> ECS
    API --> Logs
    AI --> Logs
    CI --> ECR
    CI -. "Reviewed deployment" .-> ECS
```

### Testing, screenshots, and use cases

| Command | Scope |
| --- | --- |
| `make test` | Frontend tests, backend unit tests, Python `unittest` suite |
| `make check` | Tests, frontend production build, Compose config, Prisma validation, frontend lint |
| `make integration` | Integration harness; Docker and the local Python virtual environment are required |
| `npm --prefix frontend run build` | Frontend production build |

The GitHub workflow `.github/workflows/checks.yml` installs Node 22 and Python 3.13, then invokes `make check` and `make integration`. These are documented commands, not fabricated test results.

No application screenshots are committed, so this README intentionally contains no screenshot links. Add privacy-reviewed images under an assets folder when available; do not capture real driver, customer, credential, or location details.

Example operational scenarios supported by the code:

- Review fleet availability and identify shipments needing an assignment.
- Compare Mapbox road routes or clearly labeled geographic estimates.
- Replay simulated shipment positions and inspect persisted tracking history.
- Record fuel and expense data, then review fleet and cost summaries.
- Track maintenance status and overdue scheduled work.
- Run a read-only analysis workflow and record a manager's review decision.
- Evaluate a delay baseline when eligible historical data is sufficient.

These scenarios do not imply customer deployments, measured outcomes, or live telematics.

### Limitations and roadmap

Current boundaries include simulated rather than GPS-device tracking; fixed supported-city route coordinates; optional Mapbox/Gemini dependencies; aggregate-only, read-only AI; no conversational memory; process-local workflow scheduling and CAPTCHA/rate limiting; a conditional one-feature delay baseline; formula-based fuel analysis; rule-based maintenance flags; and partial organization member administration. Cost reports currently center on expense records and summaries. A `Report` schema model does not imply a report-generation endpoint.

| Roadmap stage | Status |
| --- | --- |
| Fleet, driver, shipment, maintenance, fuel, and expense workflows | Implemented |
| Route planning, simulated tracking, analytics, notifications | Implemented with stated provider/simulation limits |
| Local analysis agents, workflow history, and human review | Implemented; not durable distributed execution |
| Conditional delivery-delay baseline | Implemented; experimental and data-dependent |
| Real telemetry, geocoding, durable workflow queue, secure invitations/recovery | Future work |
| Production AWS/IaC, monitoring, deployment, and rollback | Proposed, not deployed |

### Contributing

For changes, open an issue or discussion first when scope is substantial. Keep tenant scoping, role checks, validation, audit behavior, and existing migration history intact. Add focused tests, update setup docs when commands change, and run `make check`; use `make integration` for persistence or service-boundary changes. Never include secrets or real fleet/customer data in commits or screenshots. No separate `CONTRIBUTING.md` is present.

### Author and license

**Snehasish Barik** — Career goal: **Full Stack & AI Engineer**

- GitHub: [@SNEHASISHBARIK](https://github.com/SNEHASISHBARIK)
- This project demonstrates full-stack development, REST API design, PostgreSQL/Prisma modeling, Python AI services, an ML baseline, Docker, and cloud architecture planning.
- Cloud engineering is represented by containerization and proposed architecture; AWS deployment is not claimed.

No root-level `LICENSE` file is present. `backend/package.json` has an ISC package metadata field, which does not by itself license the entire repository. Choose and add a root-level license before representing the project as open source under specific terms.

## Structured architecture and code audit

This addendum uses the numbered audit format from the supplied report. It is **additive**: the prior README content, including its **22 December 2026** audit date and historical findings, remains above.

**Prior audit date retained:** 22 December 2026

**Source cross-check for this addendum:** 23 December 2026

**Review mode:** Documentation/source review; no database or backup inspection during this addendum

**Deployment target:** AWS is a proposal only

This is not a penetration test, production certification, or claim that all findings have been independently reproduced. Sensitive local configuration values, customer/driver details, local database counts, and private backup paths are intentionally excluded.

### 1. Executive summary

FleetMind has a connected React frontend, Express API, PostgreSQL/Prisma data layer, Redis-backed tracking-ticket flow, and Python AI service. It includes role- and tenant-scoped fleet workflows, simulated tracking, route comparisons, operational analytics, bounded AI summaries, and human review records.

The implementation is suitable for continued development and local demonstration. **Do not treat this repository as a production AWS deployment.** The main reliability and deployment gaps are durable workflow execution, shared state for multi-instance operation, production account recovery, real telemetry integration, and deployment infrastructure.

#### Audit scope

| Area | Source areas reviewed |
| --- | --- |
| Frontend | `frontend/src/` routes, pages, API clients, maps, and tests |
| Backend | `backend/src/` routes, middleware, services, repositories, and tests |
| AI service | `ai-service/fleetmind_command.py`, `fleetmind_predictions.py`, requirements, and tests |
| Data model | `backend/prisma/schema.prisma` and migration inventory |
| Runtime and CI | Dockerfiles, `docker-compose.yml`, `Makefile`, and `.github/workflows/checks.yml` |
| Local/private state | Actual `.env` values, backup contents, and database records were not inspected for this addendum |

#### Finding summary

The earlier audit recorded **0 confirmed critical, 10 high, 15 medium, and 9 low-priority findings** on 22 December 2026. Those counts and test results remain historical. The following sections preserve the report-style organization while correcting statements that conflict with the current source tree and marking findings that require renewed verification.

### 2. Verification and test results

No application tests were rerun for this README-only update. The historical test results remain in [“Audit result recorded on 22 December 2026”](#audit-result-recorded-on-22-december-2026); they are not current verification claims.

| Check | Current documentation-task result |
| --- | --- |
| README code fences, internal anchors, and relative links | Checked |
| Mermaid blocks | Ten GitHub-compatible blocks checked for declarations and balanced Markdown fences |
| Credential-pattern scan of README | No known credential patterns found |
| `git diff --check` | Passed |
| Application unit/integration tests | Not run; no application code changed |
| Database inspection or mutation | Not performed |
| AWS resource access or deployment | Not performed |

To run the project checks against the current checkout, use `make check`; run `make integration` separately when Docker and the local Python environment are available. See [Testing, screenshots, and use cases](#testing-screenshots-and-use-cases).

### 3. High-priority findings

These are readiness areas, not authorization to modify credentials, backups, migrations, or databases.

| ID | Finding | Current evidence and status | Recommended action |
| --- | --- | --- | --- |
| H01 | Historical credential exposure risk in local backup material | The prior dated audit reported a credential match in a local archive. Its path and credential details are deliberately not repeated here; this addendum did not inspect backups. | Privately inventory and protect backups; rotate a credential only after validating the backup and database impact. Never commit backup contents or secrets. |
| H02 | Database configuration consistency | The prior audit reported duplicate local database configuration. Current private `.env` values were not inspected for this addendum. | Review local configuration privately; keep one authoritative `DATABASE_URL` and verify it points to the intended database. |
| H03 | Git recovery history | The old audit's “no Git history” finding is not current: this checkout is in a Git repository and README changes are tracked. No remote is configured in the working copy. | Keep intended source under reviewed Git history and configure the correct remote when ready; do not assume a repository URL. |
| H04 | Prisma migration/schema consistency | Migration files are present, including repeated integrity-related migration names. The current live database and migration checksums were not inspected. | Preserve applied migrations; validate schema drift and migration state against a disposable or approved database before changing history. |
| H05 | Production password recovery | Password reset routes are local-only in development/test; there is no production recovery flow in the registered auth routes. | Design verified ownership recovery with expiring, single-use tokens, rate limits, and session revocation before production. |
| H06 | Production container networking | Current source includes Dockerfiles for frontend, backend, and AI service, and Compose defines the local stack. Production networking/deployment configuration is absent. | Add reviewed production-specific networking, TLS, health/readiness policy, and managed dependencies; do not describe the local Compose stack as production-ready. |
| H07 | AI bridge secret provisioning | The API and Python service read a shared key file outside the repository. Compose mounts the key directory into the containers. | Keep local key setup private; use a managed secret store and rotation process in a deployment environment. |
| H08 | Workflow restart recovery | Workflow steps are scheduled inside the API process using `setImmediate`; persisted run records do not make execution restart-durable. | Add a durable worker/queue, idempotency, retries, leases, and stale-run recovery before scaling. |
| H09 | Process-local CAPTCHA and rate-limit state | CAPTCHA challenges use an in-memory `Map`; default Express rate-limit storage is process-local. | Use shared storage and atomic challenge consumption for multi-instance deployments; configure trusted proxy handling. |
| H10 | Production infrastructure absent | No production Compose file, infrastructure-as-code, deployment workflow, or verified AWS deployment is present. | Treat AWS architecture as planned until infrastructure, deployment, rollback, secrets, and monitoring are implemented and tested. |

**Correction retained from the source cross-check:** the prior pasted audit said application Dockerfiles were missing. The current checkout contains `frontend/Dockerfile`, `backend/Dockerfile`, and `ai-service/Dockerfile`; what remains absent is production deployment infrastructure.

### 4. Medium-priority findings

| ID | Finding | Current status | Recommended action |
| --- | --- | --- | --- |
| M01 | Mapbox configuration boundaries | Browser map rendering and backend route directions use separate optional tokens. Private local values were not reviewed. | Configure tokens only in their intended service; origin-restrict the public browser token and keep the server token private. |
| M02 | Demo and integration-test data | No live database records or counts were inspected for this addendum. | Use disposable integration databases; classify tenant ownership before any cleanup. Avoid prefix-based deletion. |
| M03 | Simulated tracking | Tracking positions are generated by the application and persisted as events; they are not GPS device telemetry. | Keep simulation clearly labeled; add authenticated device ingestion if real tracking becomes a requirement. |
| M04 | Tracking scale-out | Simulation jobs are process-local. Redis stores short-lived socket tickets; no distributed job owner or Socket.IO adapter is configured. | Add shared job coordination and a compatible Socket.IO adapter before running multiple API replicas. |
| M05 | Route coverage | Route planning resolves supported cities from a fixed coordinate set; free-text shipment locations do not imply arbitrary geocoding. | Add validated coordinates or a geocoding provider and surface unsupported locations in the UI. |
| M06 | Bounded record selectors | Some selection/history paths use fixed result limits. | Add searchable pagination and explicit continuation data where large fleets require it. |
| M07 | AI operational capability | The six agent roles summarize organization aggregates; they do not have direct database or fleet-write tools. | Keep UI claims bounded. Any future tools need typed inputs, permission checks, audit records, and explicit human authorization. |
| M08 | Review-only approvals | Approval/rejection updates review and workflow state; it does not dispatch or change operational records. | Describe this as intentional review-only behavior. Design operational execution separately if ever required. |
| M09 | Prediction maturity | Delay scoring is a conditional, request-time logistic baseline; fuel analysis is formula-based; maintenance is rule-based. No route-prediction handler is registered. | Display method, data sufficiency, and limitations; validate any future models against held-out operational outcomes. |
| M10 | Report persistence | A Prisma `Report` model exists, but no report-generation route or persistence workflow is registered. | Decide whether stored report generation belongs on the roadmap before exposing it as an implemented feature. |
| M11 | Python dependency sets | `requirements-command.txt` is the lean command-service set; `requirements.txt` includes the optional/full environment. | Document core versus optional-provider dependencies and keep installation reproducible. |
| M12 | Health versus readiness | `/api/v1/health` reports API process health; it does not perform comprehensive readiness checks for dependencies. | Separate liveness from bounded database/AI/Redis readiness checks when preparing deployment. |
| M13 | Local environment-file permissions | The earlier audit raised file-permission concerns. Current private file permissions were not inspected here. | Check local permissions on the development machine; use managed secrets outside local development. |
| M14 | Production/recovery tests | The repository has unit and integration tests; production deployment, restore, and workflow-restart tests are not part of the current CI workflow. | Add production-mode startup, recovery, migration comparison, and backup-restore tests. |
| M15 | Browser end-to-end coverage | Frontend tests exist, but no Playwright/Cypress browser suite is configured in the checked source tree. | Add browser flows for auth, role restrictions, shipment handling, route planning, notifications, and approvals. |

### 5. Low-priority findings and review candidates

These are candidates for a separate cleanup review, not instructions to delete files or packages. The detailed static-analysis claims in the supplied report have not all been independently reproduced during this README update.

| ID | Candidate | Safe next step |
| --- | --- | --- |
| L01 | `frontend/public/icons.svg` | Confirm references and rendered icons before considering removal. |
| L02 | `backend/src/utils/ApiError.js` | Check application, test, CLI, and dynamic import references before removal. |
| L03 | `backend/src/utils/asyncHandler.js` | Check all import graphs and compatibility before removal. |
| L04 | Repeated frontend metric, pagination, or vehicle-picker markup | Compare behavior and accessibility before extracting shared components. |
| L05 | Similar backend validation, JSON content-type, or version-check helpers | Extract only when response semantics and tenant-scope behavior stay unchanged. |
| L06 | Frontend dependency candidates named in the supplied audit | Check direct/transitive/runtime/build usage and lockfile impact before removal. |
| L07 | Backend dependency candidates named in the supplied audit | Check CLI, optional integrations, generated client, and runtime usage before removal. |
| L08 | Historical Mapbox bundle-size warning | Rebuild and measure the current production bundle before optimizing. |
| L09 | Unreferenced AI constants or legacy CSS selectors | Confirm with source search and visual tests before cleanup. |

No files, dependencies, migrations, database records, or backup files were deleted during this documentation task.

### 6. AI agent, tools, and workflow audit

#### Agent implementation status

| Agent | Current implementation | Not implemented by this role |
| --- | --- | --- |
| Orchestrator | Combines local organization aggregate summaries | Autonomous planning or write-capable tool orchestration |
| Route Optimizer | Summarizes saved route counts and points to route planning | Recalculating or changing saved routes |
| Fleet Monitoring | Summarizes vehicle, driver, shipment, and assignment status | Device-based live GPS monitoring |
| Cost Intelligence | Reports stored fuel record counts, litres, and INR fuel costs | Creating expenses or forecasting missing actual costs |
| Predictive Maintenance | Flags recorded maintenance conditions for review | Trained vehicle-failure probability |
| Reporting | Combines available aggregate facts into a report-style response | Persistent generated report files or exports |

#### Workflow implementation status

| Capability | Status |
| --- | --- |
| Five workflow templates | Implemented |
| Sequential local analysis steps | Implemented |
| Workflow and agent-run persistence | Implemented |
| Pending human review with approve/reject | Implemented; review state only |
| Workflow cancellation | Implemented for eligible running workflows |
| Gemini summary option | Optional and configuration-dependent |
| Durable distributed execution/restart recovery | Not implemented |
| Automatic operational execution after approval | Not implemented |

#### Prediction implementation status

| Prediction | Implementation |
| --- | --- |
| Delivery-delay screening | Deterministic rules |
| Delivery-delay score | On-demand logistic regression baseline with minimum sample, time-split, and baseline-improvement checks |
| Fuel consumption | Distance divided by supplied fuel economy |
| Maintenance risk | Rules over recorded vehicle and maintenance status |
| Route optimization prediction | Enum exists in schema; no corresponding prediction request handler |
| Weather-based ETA or traffic prediction | Not identified in current source |

The Python service has no database credentials or fleet-write tools. Local keyword routing selects a summary role; optional Gemini receives the question and aggregate facts only when the caller selects that mode. There is no conversational memory store.

### 7. API integration and frontend route audit

#### Backend API registration

The Express application registers 16 route groups under `/api/v1`; the route files contain 84 route declarations, including two auth recovery routes that are registered only in development/test.

| API prefix | Frontend service/page integration |
| --- | --- |
| `/auth` | `authApi.js`, login/register/settings |
| `/vehicles` | `vehicleApi.js`, vehicle pages |
| `/drivers` | `driverApi.js`, driver pages |
| `/shipments` | `shipmentApi.js`, shipment pages |
| `/tracking` | `trackingApi.js`, tracking page and map |
| `/routes` | `routeApi.js`, route planning |
| `/ai` | `aiApi.js`, AI Command Center |
| `/workflow-review` | `workflowReviewApi.js`, workflows and approvals |
| `/prediction-analysis` | `predictionLiveApi.js`, prediction page |
| `/fleet-analytics` | `fleetAnalyticsApi.js`, analytics and fleet performance |
| `/fuel-analytics` | `fuelAnalyticsApi.js`, fuel analytics |
| `/maintenance-live` | `maintenanceApi.js`, maintenance page |
| `/cost-reports` | `costReportsApi.js`, cost reports |
| `/notification-inbox` | `notificationInboxApi.js`, notification page/runtime |
| `/audit-history` | `auditHistoryApi.js`, audit page |
| `/organization-settings` | `organizationSettingsApi.js`, settings page |

The public health endpoint is `GET /api/v1/health`. The internal Python API registers `/health`, `/v1/command`, `/v1/predictions/health`, and `/v1/predictions/delay`.

#### Frontend routes

`frontend/src/App.jsx` registers three public authentication routes, a protected dashboard, and 20 protected feature/detail routes (21 protected application pages including the dashboard). Sidebar navigation is role-filtered in `frontend/src/constants/navigation.js`; backend authorization remains authoritative.

**Integration conclusion:** route groups, feature service modules, and major frontend pages are present. This is a source-registration check, not an end-to-end test of every browser/provider interaction.

### 8. Files that must be retained

Do not delete these classes of files as part of routine cleanup:

- Lazy-loaded frontend pages referenced by `frontend/src/App.jsx`.
- Prisma schema, generated-client inputs, seed CLI, and applied migration history.
- Route handlers, repositories, validators, and test support used by the API.
- `backend/scripts/init-auth-secret.js`, password reset scripts, and the AI bridge initializer.
- `scripts/test-integration.py`, `Makefile`, Dockerfiles, Nginx config, and Compose config.
- Package manifests/lockfiles, Vite/ESLint/Prisma config, and `.github/workflows/checks.yml`.
- Unit, integration, and Python tests.

The supplied report's removal recommendations are not approvals. Review import graphs, generated-client use, CLI/config references, browser behavior, and test results before any cleanup.

### 9. Folder cleanup recommendations

| Area | Recommendation |
| --- | --- |
| `frontend/src/`, `backend/src/`, `backend/prisma/`, and service test folders | Retain |
| `scripts/`, `.github/`, `frontend/public/` | Retain and review against actual references |
| `backend/generated/prisma/` | Generated output; regenerate with Prisma rather than hand-editing |
| `node_modules/`, `ai-service/.venv/` | Rebuildable dependencies; keep out of source control |
| Local `.env` files and backups | Keep private; review locally and never publish their contents |
| `database/`, `infrastructure/`, root `nginx/`, `docs/`, root `tests/` | Not present in this checkout; equivalent files are under service folders where applicable |

No cleanup or deletion was performed.

### 10. Missing test coverage

The following are roadmap recommendations, not existing tests:

| Priority | Suggested coverage |
| --- | --- |
| High | Full browser registration/login, protected-route and role-permission flows |
| High | Workflow restart recovery, idempotency, and stale-run reconciliation |
| High | Production authentication configuration and secure recovery |
| High | Migration consistency and database backup restoration |
| Medium | Multi-instance CAPTCHA/rate limiting and tracking/socket coordination |
| Medium | Route-planner and notification browser interactions |
| Medium | Gemini provider success/failure and bridge-credential configuration |
| Medium | Production deployment smoke tests and rollback validation |

Do not report these recommendations as tests already implemented or passing.

### 11. Security and production readiness

#### Existing security controls

| Control | Source status |
| --- | --- |
| Password hashing | Node `scrypt` |
| Access JWT and refresh-session lifecycle | Implemented |
| HttpOnly refresh cookie and production `Secure` flag | Implemented |
| Authentication, tenant, and role middleware | Implemented |
| Auth origin checks and CAPTCHA | Implemented |
| Helmet, CORS configuration, bounded JSON bodies | Implemented |
| API and feature-specific rate limiting | Implemented; default state is process-local |
| Authenticated AI bridge | Implemented with a local key file |
| Tracking socket tickets | Implemented with Redis and short expiry |
| Gemini external-processing choice | Explicit optional mode; no database/write tools |
| Managed production secrets | Not configured |
| Production account recovery | Not configured |
| Production deployment/rollback | Not configured |

This review does not certify vulnerability status, dependency safety, or production readiness. Treat environment and backup handling as private operational matters; do not place secrets, customer/driver records, or real locations in the README.

### 12. Recommended AWS production architecture

The repository has no AWS deployment. This diagram is a target proposal only:

```mermaid
flowchart TB
    Users["Users"]
    DNS["Route 53 and ACM"]
    CDN["CloudFront"]
    Static["Private S3 frontend origin"]
    ALB["Application Load Balancer"]
    ECS["ECS Fargate services"]
    API["Express API"]
    AI["Python AI service"]
    RDS[("RDS PostgreSQL")]
    Cache[("ElastiCache Redis")]
    ECR["ECR images"]
    Secrets["Secrets Manager"]
    Logs["CloudWatch"]
    CI["GitHub Actions with OIDC"]

    Users --> DNS --> CDN
    CDN --> Static
    CDN --> ALB
    ALB --> API
    API --> RDS
    API --> Cache
    API --> AI
    ECS --> ECR
    Secrets --> ECS
    API --> Logs
    AI --> Logs
    CI --> ECR
    CI -. "Reviewed deployment; not present today" .-> ECS
```

Suggested components are S3/CloudFront for static frontend hosting, ECS Fargate for API and AI services, RDS PostgreSQL, ElastiCache Redis, ECR, Secrets Manager, CloudWatch, ACM/Route 53, and GitHub Actions with OIDC. Terraform or AWS CDK could manage infrastructure. No AWS resources were accessed or changed.

### 13. Proposed action plan

| Phase | Focus | Acceptance direction |
| --- | --- | --- |
| 1 — Protect the project | Verify backups and local credential configuration privately; preserve source history | Recoverable local data and no secrets in Git |
| 2 — Database consistency | Review migration history against an approved database; preserve applied migrations | Reproducible schema and documented migration state |
| 3 — Safe cleanup | Recheck unused files, duplicated helpers, and dependency candidates | No behavior changes without tests and approval |
| 4 — Application improvements | Production account recovery, geocoding, pagination, readiness, shared state | Explicit limits and deployment-ready contracts |
| 5 — AI/workflow reliability | Durable execution, retries, restart recovery, provider tests | Resumable, audited workflow lifecycle |
| 6 — Testing/deployment | Browser tests, restore drills, infrastructure-as-code, staging and rollback | Verified staging deployment before production consideration |

This plan is advisory. It does not authorize credential rotation, data cleanup, migration rewriting, code deletion, or deployment.

### 14. Final assessment

| Category | Assessment |
| --- | --- |
| Project organization | Multi-service source layout is established |
| Frontend/API integration | Feature pages and API clients are present |
| Authentication and tenant boundaries | Implemented in backend middleware and services |
| Database | PostgreSQL/Prisma schema and migrations are present; live database state was not checked here |
| AI | Bounded, read-only summaries; Gemini is optional |
| Predictions | Mixed-method implementation; delay model is conditional and experimental |
| Tracking | Persisted simulation, not live GPS |
| Automated checks | Commands and CI workflow are present; not rerun for this documentation update |
| Cloud readiness | Proposed only; no AWS deployment or infrastructure code |

**Recommendation:** retain the existing application and improve it incrementally. This documentation update changed no application source, migration, database record, credential, backup, or cloud resource.

#### Approval status

| Action | Status |
| --- | --- |
| Add report-style structure to README | Completed, preserving prior dated content |
| Application-code changes | None |
| File/dependency cleanup | None |
| Database inspection or mutation | None |
| Credential changes | None |
| Passenger Trip implementation | None |
| AWS deployment | None |
