# Agent Kit

Domain-agnostic AI decision & evaluation agent built on **Next.js 15 (App Router)**, **React 19**, **MongoDB**, **Redis (optional multi-instance coordination)**, **OpenRouter (OpenAI-compatible SDK)**, **MCP (Model Context Protocol)**, and an isolated Linux/Python execution sandbox.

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
│   ├── approval.ts          # Distributed HITL approval gate (in-memory + Redis Pub/Sub)
│   ├── types.ts             # Agent event & payload contracts
│   ├── orchestrator/        # ReAct streaming loop, session-context, stream-turn, tool-executor, stage-gate, parser
│   ├── tools/               # Modular built-in tools (skills, memory, todos, sandbox, search, subagent)
│   └── mcp/                 # Resilient MCP client manager (timeout/abort cleanup) & output compactor
├── system/                  # Platform & Infrastructure
│   ├── auth.ts              # HMAC-SHA256 session cookies (with jti revocation) + scoped ak_ API keys
│   ├── config/              # env.ts + modular YAML manifest loaders (manifest/)
│   ├── db/                  # MongoDB connection, chat/ + catalog/ repositories, seeds, locked migrations/
│   ├── http/                # Edge LRU rate limiter, Redis rate limiter, API handler wrapper & Zod validation
│   ├── observability/       # Zero-dependency JSON logger + AsyncLocalStorage X-Request-ID propagation
│   ├── redis/               # Optional ioredis client + subscriber for multi-instance scale-out
│   ├── security/            # SSRF outbound URL guard + AES-256-GCM header encryption
│   ├── sandbox/             # Remote isolated Linux/Python sandbox runner & hardened client
│   └── automations/         # Webhook/cron execution engine, SSRF-guarded plugins & distributed UTC scheduler
├── shared/                  # Shared cross-layer TypeScript contracts (app-config, auth, automation, catalog, chat)
├── __tests__/               # Centralized unit & integration tests (client/, llm/, system/, integration/)
├── middleware.ts            # Security headers (CSP, HSTS), X-Request-ID, CORS, and Edge rate limiting
└── instrumentation.ts       # Node.js startup hook (cron automation scheduler + SIGTERM/SIGINT graceful drain)
```

---

## Local Development Setup

### Prerequisites
- **Node.js 22+** and **npm**
- **MongoDB** (local or remote URI)
- **Redis** *(optional for single-node dev; recommended for multi-instance production)*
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
   Set at least `OPENROUTER_API_KEY` and `MONGODB_URI` in `.env.local` (plus `AUTH_SECRET` >= 32 chars in production).

3. **Run database migrations (optional — also runs with distributed lock on startup)**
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
| `REDIS_URL` | `""` | Optional Redis URL for distributed rate limiting, HITL Pub/Sub, token revocation & cron locks |
| `REDIS_KEY_PREFIX` | `agent_kit:` | Key namespace prefix in Redis |
| `AUTH_SECRET` | Random dev fallback | HMAC-SHA256 secret (**required & >= 32 chars in production runtime**) |
| `AUTH_REQUIRE_LOGIN` | `false` | Require authenticated session/API key on `/api/v1/*` |
| `ENCRYPTION_KEY` | Derived from `AUTH_SECRET` | AES-256-GCM key for encrypting stored MCP server headers |
| `ADMIN_USERS` | `""` | Comma-separated usernames allowed to edit global prompts & `'default'` automations |
| `CORS_ALLOWED_ORIGINS` | Same-origin only | Comma-separated allowed CORS origins (`*` never allows credentials) |
| `TRUSTED_PROXY_HOPS` | `0` | Number of trusted reverse-proxy hops when extracting client IP from `X-Forwarded-For` |
| `ALLOW_PRIVATE_OUTBOUND_URLS` | `false` | Allow outbound MCP/webhook requests to private/loopback IPs (dev only) |
| `SKIP_AUTO_MIGRATE` | `false` | Skip automatic startup migrations (e.g., when running `npm run db:migrate` as an init job) |
| `SANDBOX_SERVICE_URL` | `http://localhost:18006` | Isolated Linux/Python sandbox service URL |
| `SANDBOX_API_TOKEN` | `""` | Bearer token for sandbox service (**required in production runtime**) |
| `SANDBOX_DEFAULT_RUNTIME` | `bash` | Default sandbox runtime (`bash` or `python`) |
| `SANDBOX_TIMEOUT_MS` | `30000` | Sandbox command timeout (ms) |
| `SERP_BASE_URL` | `http://localhost:18003` | Local SearXNG / SERP search endpoint |
| `ENABLE_SCHEDULER` | `true` | Enable built-in UTC 5-field cron automation scheduler |
| `SCHEDULER_MAX_CONCURRENT_RUNS` | `5` | Max concurrent cron automation executions per worker |
| `SCHEDULER_RUN_TIMEOUT_MS` | `180000` | Abort timeout per scheduled automation execution (ms) |
| `LOG_LEVEL` | `info` | Structured JSON log threshold (`debug`, `info`, `warn`, `error`) |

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

GitHub Actions CI (`.github/workflows/ci.yml`) provisions **MongoDB 7** and **Redis 7** service containers and runs `lint`, `typecheck`, `test` (including live DB/Redis migration & atomicity tests), and `build` on every push and pull request.

---

## Security & Reliability Highlights

- **Cross-Tenant Isolation & Strict Validation**: Authenticated identity (`auth.userId`) cannot be overridden by request payloads; strict Zod schemas strip unexpected internal fields (`depth`, `headless`) and validate identifiers/filenames against path traversal.
- **SSRF & Secret Protection**: Outbound MCP and automation webhook URLs pass DNS/IP validation (`src/system/security/ssrf.ts`), MCP `headers` are encrypted at rest with AES-256-GCM and masked in API responses, and `AUTH_SECRET` fails fast in production.
- **Distributed Multi-Instance Readiness**: Supports Redis-backed rate limiting, HITL approval Pub/Sub, session `jti` revocation, and UTC cron distributed lease locks with graceful MongoDB / bounded-LRU fallbacks.
- **Observability & Versioned Migrations**: Emits structured JSON logs enriched automatically via `AsyncLocalStorage` (`request_id`, `user_id`), and guards schema migrations (`001_initial_indexes`, `002_query_indexes`) with a distributed MongoDB lock.
