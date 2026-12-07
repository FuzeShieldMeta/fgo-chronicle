# FGO Chronicle

A schedule and resource planner for Fate/Grand Order Global. Find servant banners,
plan summons, and see how each plan affects your resources for later campaigns.

[Live app](https://fgochronicle.com) ·
[How the forecast works](https://fgochronicle.com/methodology)

![FGO Chronicle in dark mode, showing the current timeline, daily resource forecasts, and a selected summoning campaign with featured servants in the sidebar.](docs/images/timeline.webp)

## Features

- Events, summoning campaigns, and rewards on one timeline, with Official, Curated,
  and Projected dates, plus light and dark themes.
- Servant search with alternative names, portraits, and English Atlas Academy links where available.
- Resource forecasts based on starting balances, story progress, and reward choices.
- Summon costs and target probabilities, with Saint Quartz, Summon Tickets, and
  SQ Fragments balances before and after each saved plan.
- Paid Saint Quartz planning for Lucky Bag (GSSR), Destiny Order, and Beast Order pools
  with pool ratings and picks, alongside `Must-Pull` and `Maybe` wishlist tiers.
- Plans saved in your browser, with optional Google sign-in to sync them to your account.
- A private curator dashboard for correcting records, moving event families, and
  hiding incorrect entries while keeping their history.

## How it works

1. **Data ingestion & curation**: Combines Atlas Academy exports, FGO Fandom pages,
   and official Global and JP announcements. Imported baselines, official overlays,
   and curator overrides live in separate tables with stable IDs and transactional
   change limits.
2. **Progressive timeline loading**: Fetches the 2-year schedule in contiguous date windows,
   prioritising windows with saved summon plans and batching servant detail and portrait requests.
3. **Unified resource forecast**: Timeline, Saved plans, and plan editor share one ledger
   (`src/app/timeline/_lib/income-ledger.ts`) covering starting balances, story/login income,
   reward choices, fragment conversion, and summon costs.
4. **Local-first with optional sync**: Plans save to `localStorage`; optional Google sign-in
   syncs to PostgreSQL with explicit conflict detection instead of silent overwrites.

## Stack

Next.js App Router, React 19, TypeScript, tRPC, Prisma, PostgreSQL, Auth.js, Zod, and Vitest.

## Run locally

Use Node.js 24, npm, and a development PostgreSQL database.

```sh
cp .env.example .env
npm ci
```

In `.env`, set `DATABASE_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID`, and `AUTH_GOOGLE_SECRET`.
For local Google sign-in, register `http://localhost:3000/api/auth/callback/google`
as the redirect URI.

One migration explicitly revokes table access from `anon` and `authenticated`.
On standalone PostgreSQL, create those roles before running migrations:

```sql
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
```

Then apply migrations, optionally seed the example timeline, and start the dev server:

```sh
npm run db:migrate
npm run db:seed-event-example
npm run dev
```

`npm run db:seed-event-example` populates the local database with sample events so the
timeline renders immediately instead of starting empty. To load full schedule data,
configure the imports listed in `.env.example`. See [curator setup](docs/curator-dashboard.md)
for dashboard access.

## Development checks

```sh
npm run check             # ESLint + TypeScript typecheck
npm test                  # Unit & component tests (Vitest)
npm run test:integration  # Database integration tests
npm run build             # Production Next.js build
```

## Limits and credits

Global dates and rewards may differ from Japanese (JP) projections. Some entries
need curator review or a player choice about whether to include a reward.
Summon probabilities do not guarantee a result.

Data comes from Atlas Academy, the Fate/Grand Order Fandom wiki, and official
announcements. Entries retain source links where available. FGO Chronicle is an
unofficial fan project. Game artwork and names belong to their respective owners.

## License

Original project code is source-available under the
[PolyForm Noncommercial License 1.0.0](LICENSE). Use, modification and
redistribution are permitted for the purposes specified in the license.
Commercial use requires separate permission from the relevant rights holders.

This license does not cover third-party dependencies, game artwork or external
data. Those remain subject to their respective licenses and owners' rights.
