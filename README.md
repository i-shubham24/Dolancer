# Dolancer

The doer-facing web application for the AssignX platform. Built with React 19, Vite, Tailwind CSS v4, TanStack Query, and Socket.IO targeting the NestJS + Prisma + PostgreSQL backend (`/api/v1/*` and `/chat`).

Vetted specialists ("doers") receive pre-scoped, fixed-payout projects from a supervisor, complete the work inside a supervisor-provided company workspace, communicate strictly through the internal supervisor channel, and receive automated payouts with Section 194J TDS transparency.

## Getting Started

```bash
npm install
cp .env.example .env.local   # Set VITE_DEMO_MODE=false and VITE_API_BASE_URL=http://localhost:3000/api/v1
npm run dev
```

| Script | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server on port `3000` |
| `npm run dev:demo` | Start Vite dev server on built-in sample data (no backend required) |
| `npm run build` | TypeScript check (`tsc -b`) + production Vite bundle |
| `npm run build:demo` | Production build locked to demo mode |
| `npm run typecheck` | Run strict TypeScript checking (`tsc -b --noEmit`) |
| `npm run lint` | Run ESLint across the repository |
| `npm run check:secrets` | Fail if privileged secret patterns exist in source |
| `npm run check:copy` | Enforce platform copy rules (no "escrow", no em/en dashes) |
| `npm run verify` | Run `typecheck`, `check:secrets`, `check:copy`, and `build` |

### Demo Mode

Run `npm run dev:demo` (or set `VITE_DEMO_MODE=true`) to explore the complete doer workflow using in-memory sample data (`src/lib/demo-data.ts`) with no live backend required.

## Core Architecture & Guardrails

```
src/
  lib/          api-client (sessionStorage JWT + single-flight /auth/refresh mutex),
                env guard, Socket.IO realtime client (/chat), paise math, validation
  types/        shared domain & backend DTO types
  stores/       Zustand stores (availability guardrail, UI state, local drafts/read state)
  providers/    AuthProvider, QueryClientProvider, AppProviders
  routes/       router definitions, SEO metadata, ProtectedRoute, MfaGate
  layouts/      AppShell, AuthLayout
  components/   UI primitives, dashboard cards, security wrappers
  features/     feature modules (auth, dashboard, pool, work, chat, payouts, verification, etc.)
```

1. **Absolute Anonymity Barrier**: Doers never see client identity, client contact information, or client pricing (`doerBrief` and fixed `payoutInrMinor` only).
2. **Two-Channel Isolation**: In-app messaging connects exclusively to `/api/v1/projects/:id/internal-messages` and Socket.IO `/chat` rooms (`chat:join` `{ projectId }`), with client-side + server-side PII/contact screening.
3. **3-Project Concurrency Cap**: Enforced server-side (`422 AT_CAPACITY`) and reflected in UI capacity indicators and availability autopilot.
4. **Session Token Safety**: Access/refresh tokens are kept strictly in `sessionStorage` with `credentials: "include"` and never persisted in `localStorage`.
5. **Copy & Security Enforcement**: `npm run check:copy` forbids "escrow" and em/en dashes; `npm run check:secrets` scans for exposed credentials; production builds strip sourcemaps.
