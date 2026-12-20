# Nexora

Nexora is a Forge app for Jira and Confluence. When a new incident is filed, it finds similar
past incidents and checks whether the fixes from their postmortems actually shipped. A ticket
marked **Done** is not proof: Nexora follows each fix up an evidence ladder
(Open → Done → Merged → Released → Verified) by reading PR state from GitHub, and flags
**Closed without evidence** when a fix was closed with no merged PR.

Built for Codegeist 2026 (Apps for Software Teams; bonus targets Best Agents and Teamwork Graph).

## What's in here

| Path | What it is |
| --- | --- |
| `src/shared/types.ts` | The contract's shapes, shared by backend and UI |
| `src/shared/seed-data.ts` | The ShopLine demo data (6 incidents, 11 fixes, the INC-7 demo incident) |
| `src/backend/services/matcher.ts` | Deterministic matcher: `0.45·J(services) + 0.35·J(symptoms) + 0.20·cos(text)`, gated on a shared service |
| `src/backend/services/ladder.ts` | Evidence ladder and the evidence sentences the UI shows |
| `src/backend/services/parse.ts` | Postmortem template parser and PR-link finder |
| `src/backend/services/comment.ts` | The recurrence comment and the daily nudge, in Jira's ADF |
| `src/backend/services/core.ts` | Shared services: ingest, refresh, match, alert, stats, sync, daily check |
| `src/backend/clients/` | Jira, Confluence and GitHub calls |
| `src/backend/resolvers.ts` | The 11 Custom UI resolvers, all returning `Result<T>` |
| `src/backend/triggers.ts` | Issue created/updated, page created/updated, daily check |
| `src/backend/rovo.ts` | The three Rovo actions for the Recurrence Investigator agent |
| `scripts/seed.ts` | Fills a site with the demo data through the REST APIs |
| `ui/` | Custom UI (React + Vite): incident panel, reliability dashboard and settings, one bundle for all three |
| `src/frontend/mocks.ts` | Mock resolvers built from the seed data, so the UI runs in a plain browser |
| `test/` | 43 tests, including a full flow against a fake site |
| `website/` | The public Nexora website: static HTML, CSS and JS, separate from the Forge app ([its README](website/README.md)) |

## Setup on Windows

You need **Node.js 22 LTS** (from nodejs.org) and Git. Use PowerShell or Command Prompt.

### 1. Install and check

```powershell
cd D:\Projects\Nexora
npm install
npm test
npm run dev:ui
```

`npm install` also installs the UI. All tests should pass. `npm run dev:ui` opens the three
screens on mock data at the address it prints (use the links at the top to switch screens).

### 2. Atlassian site

1. Create a free developer site at <https://developer.atlassian.com/platform/forge/getting-started/> (Jira + Confluence, with Rovo turned on if your site offers it).
2. In Jira, create two company-managed projects: **INC** (incidents; add an issue type called *Incident* if you like, otherwise Bug is used) and **ENG** (engineering work).
3. In Confluence, create a space with key **SRE**.
4. Create an API token at <https://id.atlassian.com/manage-profile/security/api-tokens>.

### 3. GitHub demo repo (for the merged PRs)

1. Create a repo, for example `nexora-demo`, with a README so it has a `main` branch.
2. Make **two** fine-grained tokens at <https://github.com/settings/personal-access-tokens>, both limited to that one repo:
   - **App token:** Pull requests → *Read-only*. Nexora uses this one.
   - **Seed token:** Contents and Pull requests → *Read and write*. Only the seed script uses it. Delete it after seeding.

### 4. Deploy and install the app (before seeding)

```powershell
npm install -g @forge/cli
forge login
forge register
forge lint --fix
forge variables set --encrypt GITHUB_TOKEN <your read-only app token>
forge variables set NEXORA_CONFIG default
npm run build:ui
forge deploy
forge install --product jira --site your-site.atlassian.net
forge install --product confluence --site your-site.atlassian.net
```

- `forge register` fills in the app id in `manifest.yml`.
- `forge lint --fix` adds any scopes the code needs that the manifest is missing.
- `NEXORA_CONFIG default` means INC / ENG / SRE. If you used other keys, the seed script prints the exact command to use instead.
- Run `npm run build:ui` before every `forge deploy`, since Forge uploads `ui/build` as it is.
- Saving the settings page (Jira settings → Apps → Nexora settings) replaces `NEXORA_CONFIG`.

### 5. Seed the demo data

```powershell
copy .env.example .env
notepad .env
npm run seed
```

Fill in your site, email, API token, `GITHUB_REPO` (`you/nexora-demo`) and `GITHUB_SEED_TOKEN`.
The script creates components, versions, 5 merged PRs and 1 open PR, 11 fixes, 6 incidents and
6 postmortem pages, then prints how the contract's keys (ENG-41 and so on) map to the keys
your site gave out. It is safe to re-run.

### 6. Run the demo

Because the app was installed before seeding, its triggers ingest every seeded incident, fix and
postmortem as they are created. The seeded incidents never alert each other (the closest pair
scores 0.45, under the 0.5 threshold). If you seed a site before installing the app, save each
postmortem page once, or press **Sync now** on the settings page.

**Demo:** create an incident in INC:
*"Checkout requests timing out at peak"*, component **payments-api**, labels **timeout** and **db-pool**.
Within seconds Nexora comments with a match to the checkout-timeout incident (score 0.90): its
pool fix was closed with no merged PR, and its load-test fix is overdue. The duplicate-charge
incident shares the service but scores 0.47, below the 0.5 threshold.

Watch the logs with `forge logs` or `forge tunnel`.

## Useful commands

| Command | What it does |
| --- | --- |
| `npm test` | Runs all tests |
| `npm run typecheck` | TypeScript check |
| `npm run seed` | Seeds the demo data |
| `npm run dev:ui` | Runs the screens on mock data |
| `npm run build:ui` | Builds the screens into `ui/build` for deploy |
| `forge tunnel` | Runs the backend locally against your site, with live logs |
| `forge deploy -e production` | Production deploy for the submission |
