# Agent Kit

Domain-agnostic AI decision & evaluation agent built on **Next.js 15 (App Router)**, **React 19**, **MongoDB**, **OpenRouter (OpenAI-compatible SDK)**, **MCP (Model Context Protocol)**, and an isolated Linux/Python execution sandbox.

---

## Architecture (`src/`)

The codebase is organized into 5 clear pillars plus a centralized test suite:

```text
src/
├── app/                     # Next.js App Router pages, layout, globals.css & /api/v1/* endpoints
├── client/                  # Frontend (Design System + feature UI separated from API/hooks)
│   ├── ui/                  # Pure Design System primitives & tokens.css (zero business logic)
│   ├── api/                 # Domain-split HTTP clients (auth, chat, models, mcp, skills, prompts, automations)
│   ├── context/             # React contexts (AppBrandingContext)
│   ├── hooks/               # Reusable browser hooks
│   └── features/            # UI modules (auth, automations, chat, mcp, models, settings, sidebar, skills, workspace)
├── llm/                     # AI & Agent Runtime
│   ├── client.ts            # OpenRouter client factory + retry & fallback model resilience
│   ├── compactor.ts         # Token-aware conversation history auto-compaction
│   ├── approval.ts          # Human-in-the-Loop (HITL) approval policy & pending store
│   ├── types.ts             # Agent event & payload contracts
│   ├── orchestrator/        # ReAct streaming loop, session-context, stream-turn, tool-executor, stage-gate, parser
│   ├── tools/               # Modular built-in tools (skills, memory, todos, sandbox, search, subagent)
│   └── mcp/                 # MCP client manager & tool output compactor
├── system/                  # Platform & Infrastructure
│   ├── auth.ts              # HMAC-SHA256 session cookies + ak_ API key verification
│   ├── config/              # app-manifest.ts (YAML loader) & env.ts (runtime config)
│   ├── db/                  # MongoDB connection, domain repositories, seeds, and versioned migrations/
│   ├── http/                # Edge-safe rate limiter & Zod request validation helpers
│   ├── sandbox/             # Remote isolated Linux/Python sandbox runner & client
│   └── automations/         # Webhook/cron execution engine, plugins & cron scheduler
├── shared/                  # Shared cross-layer TypeScript contracts (app-config, auth, automation, catalog, chat)
├── __tests__/               # Centralized unit & integration tests (client/, llm/, system/, integration/)
├── middleware.ts            # Global /api/v1/* rate limiting, X-Request-ID tracing, CORS & security headers
└── instrumentation.ts       # Node.js startup hook (cron automation scheduler)
```

---

## Local Development Setup

### Prerequisites
- **Node.js 22+** and **npm**
- **MongoDB** (local or remote URI)
- **OpenRouter API Key** (or OpenAI-compatible endpoint configured in `config/app.yaml`)

### Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env.local
   ```
   Set at least `OPENROUTER_API_KEY` and `MONGODB_URI` in `.env.local`.

3. **Run database migrations (optional — also runs automatically on first DB connection)**
   ```bash
   npm run db:migrate
   ```

4. **Start the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## Environment Variables

Most defaults are defined in `config/app.yaml` and `seeds/*.json` and can be overridden via environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | `""` | API key for OpenRouter / LLM completions |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | OpenAI-compatible base URL |
| `OPENROUTER_MODEL` | `deepseek/deepseek-chat` | Default primary LLM model ID |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017` | MongoDB connection string |
| `MONGODB_DB` | `decision_agent` | MongoDB database name |
| `AUTH_SECRET` | Ephemeral random (dev) | HMAC-SHA256 secret for session cookies (**set in production**) |
| `AUTH_REQUIRE_LOGIN` | `false` | Require authenticated session/API key on `/api/v1/*` |
| `CORS_ALLOWED_ORIGINS` | Same-origin only | Comma-separated allowed CORS origins for `/api/v1/*` |
| `CONFIG_DIR` | `./config` | Directory containing `app.yaml` and `tools.yaml` |
| `SEEDS_DIR` | `./seeds` | Directory containing initial JSON/Markdown seeds |
| `SANDBOX_SERVICE_URL` | `http://localhost:18006` | Isolated Linux/Python sandbox service URL |
| `SANDBOX_API_TOKEN` | `""` | Bearer token for sandbox service |
| `SANDBOX_DEFAULT_RUNTIME` | `bash` | Default sandbox runtime (`bash` or `python`) |
| `SANDBOX_TIMEOUT_MS` | `30000` | Sandbox command timeout (ms) |
| `SERP_BASE_URL` | `http://localhost:18003` | Local SearXNG / SERP search endpoint |
| `ENABLE_SCHEDULER` | `true` | Enable built-in 5-field cron automation scheduler |

---

## Scripts & Quality Gates

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js dev server on port `3000` |
| `npm run build` | Build optimized Next.js standalone production bundle |
| `npm start` | Start production server (`next start`) |
| `npm run lint` | Run Biome lint & formatting checks on `src/` |
| `npm run lint:fix` | Auto-fix safe Biome lint & formatting issues |
| `npm run typecheck` | Run strict TypeScript typechecking (`tsc --noEmit`) |
| `npm test` | Compile & run all unit and integration tests via `node --test` |
| `npm run db:migrate` | Apply pending MongoDB schema/index migrations |
| `npm run db:rollback` | Roll back the most recently applied MongoDB migration |

GitHub Actions CI (`.github/workflows/ci.yml`) automatically runs `lint`, `typecheck`, `test`, and `build` on every push and pull request.

---

## Docker (Production Multi-Stage Build)

`Dockerfile` uses a 3-stage Next.js `standalone` build (`deps` → `builder` → non-root `node` `runner`) with a built-in container `HEALTHCHECK` against `/api/v1/health`.

```bash
docker build -t agent-kit:latest .

docker run --rm -p 3000:3000 \
  --env-file .env.local \
  agent-kit:latest
```

---

## Security & Reliability Highlights

- **Edge Middleware (`src/middleware.ts`)**: Enforces tiered fixed-window rate limiting on `/api/v1/*` (`20 req/min` on auth login/register, `60 req/min` on `/chat/stream` & automation triggers, `240 req/min` default), injects `X-Request-ID`, applies strict security headers, and enforces `CORS_ALLOWED_ORIGINS`.
- **Zod Input Validation (`src/system/http/validation.ts`)**: Validates request payloads across auth, approvals, automations, sessions, memory, models, and skills routes before touching database repositories.
- **Human-in-the-Loop (HITL) Gate (`src/llm/approval.ts`)**: Supports `off`, `side_effects` (default), and `all` tool confirmation modes with per-user ownership checks.
- **Versioned Migrations (`src/system/db/migrations/`)**: Tracks applied schema/index migrations in MongoDB `_migrations` collection with idempotent `up` and safe `down` rollback support.
