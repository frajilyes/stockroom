# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is enabled on this template. See [this documentation](https://react.dev/learn/react-compiler) for more information.

Note: This will impact Vite dev & build performances.
You can also try [the experimental native React Compiler support in plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/README.md#rust-react-compiler) by using `compiler: true` in the plugin options instead of using the Babel plugin.

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

## Local services (PostgreSQL + Redis)

PostgreSQL and Redis run locally through Docker Compose (`docker-compose.yml`).

### Starting

```bash
cp .env.example .env   # once, then adjust if needed
npm run db:up          # docker compose up -d
```

Docker Desktop must be running. The services expose:

| Service    | Image              | Host port (default) | Container port |
| ---------- | ------------------ | ------------------- | -------------- |
| PostgreSQL | postgres:18-alpine | `5432`              | `5432`         |
| Redis      | redis:8-alpine     | `6379`              | `6379`         |

Ports, database name, user and password come from `.env` (see `.env.example`).
If a port is already taken on the machine, change `POSTGRES_PORT` /
`REDIS_PORT` in `.env` — `docker-compose.yml` does not need to change.

### Useful commands

```bash
npm run dev         # the stock screen on http://localhost:5173 (needs the API)
npm run api:start   # API on http://localhost:3001/api/v1, live feed on /realtime
npm run api:dev     # same, with reload
npm run api:check   # 119 end-to-end checks against the API, live feed included
npm run api:check:proxy # the same 119 through the Vite proxy, the browser's own path
npm run company:check  # two companies: neither sees the other's stock
npm run walkthrough # the five situations of a client walkthrough, API only
npm run worker      # BullMQ worker for the stock load
npm run load:queue  # queue a stock load and wait for its report

npm run db:up        # start the services and wait until they are ready
npm run db:down      # stop (data is kept)
npm run db:logs      # follow the logs of both services
npm run db:psql      # psql console in the container
npm run db:redis     # redis-cli in the container

npm run db:migrate   # create/apply a migration from schema.prisma
npm run db:deploy    # apply existing migrations (CI, another machine)
npm run db:seed      # Kashvi reference data: sites, accounts, seasons...
npm run db:load      # catalog and opening stock, from the client file
npm run db:check     # check the ledger and the documents (rolled back)
npm run db:studio    # browse the database in the browser
npm run db:reset     # wipe EVERYTHING, migrate, seed and load again
```

### First install

```bash
cp .env.example .env
npm install
npm run db:up
npm run db:deploy
npm run db:seed
npm run db:load
```

### Data

- Data is persisted in the Docker volumes `stockroom_postgres-data` and
  `stockroom_redis-data`: `db:down` or a machine restart does not lose it.
  Only `db:reset` wipes it.
- The schema is created by **Prisma Migrate**, not by a Docker init script.
- Redis runs with `--appendonly yes` (persisted to disk).

## The project

Stock control system for **Kashvi Apparel Retail** (Indore), based on the BRD
`LV/DEL/BRD/2026-115 v1.0` (`docs/Kashvi-BRD-v1.0.pdf`). Seven sites: five
stores in Indore, the Dewas Naka factory outlet, and the Palda godown.

Database state after `db:seed` + `db:load`:

| | |
| - | - |
| Styles | 1,144 |
| Style-colors | 2,386 |
| SKUs (style x color x size) | 4,798 |
| Pieces in stock | 132,005 across 7 sites |
| Ledger entries | 25,615 |

### Documentation

- [`docs/api.md`](docs/api.md) — the stock movement API: routes, roles,
  refused rules
- [`docs/data-model.md`](docs/data-model.md) — the model: styles, colors,
  sizes, sites, users, working documents
- [`docs/purchase-orders.md`](docs/purchase-orders.md) — purchase orders, part
  receipts (R15), refusal of an over-receipt (R16)
- [`docs/transfers.md`](docs/transfers.md) — the three steps of a transfer
  (draft, dispatched, received) and stock in transit (R18, R19)
- [`docs/counts.md`](docs/counts.md) — counts, pending approval on a
  difference, adjustment once approved (R23 to R25)
- [`docs/live-stock.md`](docs/live-stock.md) — the figure that changes without
  a refresh: Socket.io, one room per company, what is not replayed
- [`docs/live-stock-briefing.md`](docs/live-stock-briefing.md) — the live feed
  and the 50-entry test in three key points per member, each with the check that
  proves it, and the pair practice that goes with them
- [`docs/submission.md`](docs/submission.md) — the release deliverables, what is
  ready and what is not, and the client walkthrough rehearsed
- [`docs/release-note-1.0.md`](docs/release-note-1.0.md) — what Release 1.0 does,
  what it does not do, and its known limits
- [`docs/release-1.0.0.md`](docs/release-1.0.0.md) — what the `v1.0.0` tag points
  at, what a clone of it still does not contain, and the submission record with
  the confirmation saved beside it
- [`docs/change-request-week-3.md`](docs/change-request-week-3.md) — the reply to
  the client's week-3 change request: what changes, effort, risk, and the
  two-working-day clock it is answered against
- [`docs/staff-guide.md`](docs/staff-guide.md) — the one page for floor and
  counter staff (expectation 10.3)
- [`docs/review-rehearsal.md`](docs/review-rehearsal.md) — what each role
  presents, the small change each makes live, and the running order
- [`docs/requirements.md`](docs/requirements.md) — every BRD requirement, rule,
  expectation and acceptance point against the check that proves it, and what is
  missing
- [`docs/ledger.md`](docs/ledger.md) — the append-only stock ledger, stock that
  never goes negative, how stock is computed
- [`docs/data-loading.md`](docs/data-loading.md) — the client file, the
  cleaning rules, the row-by-row report, the BullMQ job
- [`docs/decision-log.md`](docs/decision-log.md) — decisions taken and
  questions waiting on the client
- [`docs/team-phase-1.md`](docs/team-phase-1.md) — roles and module split

The schema lives in [`prisma/schema.prisma`](prisma/schema.prisma): it is the
source of truth. What Prisma cannot express (append-only ledger, stock that
never goes negative, computed views) is written in SQL in the migrations.
Since Prisma 7, the connection URL is in [`prisma.config.ts`](prisma.config.ts),
which reads `DATABASE_URL` from `.env`.
