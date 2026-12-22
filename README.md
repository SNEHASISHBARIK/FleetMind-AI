# FleetMind AI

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

On macOS, double-click `scripts/Reset FleetMind Password.command` in Finder. A trusted operator with terminal access and local database credentials can also run the following from the project root.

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
