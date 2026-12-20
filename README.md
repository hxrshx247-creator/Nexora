# Nexora

Nexora is a Forge app for Jira and Confluence. When a new incident is filed, it finds similar
past incidents and checks whether the fixes from their postmortems actually shipped. A ticket
marked **Done** is not proof: Nexora follows each fix up an evidence ladder
(Open → Done → Merged → Released → Verified) by reading PR state from GitHub, and flags
**Closed without evidence** when a fix was closed with no merged PR.

Built for Codegeist 2026 (Software teams; bonus: Best app with Atlassian MCP). It also ships a
Rovo agent, and its MCP tools come with an agent skill file: [`skills/nexora/SKILL.md`](skills/nexora/SKILL.md).

## Try it (judges)

No command line needed. You need an Atlassian Cloud site with Jira and Confluence (Rovo optional).

1. Create two **company-managed** Jira projects with keys `INC` and `ENG`, and a Confluence space with key `SRE`.
2. Install Nexora from the installation link on the Devpost page, for **Jira** and for **Confluence**.
3. In Jira, open **Settings → Apps → Nexora settings**. Fix the space key if Confluence gave it another one.
   Set **GitHub repository** to `hxrshx247-creator/Nexora` (this repo: its demo PRs #1–#6 target the `demo` branch). **Save**.
4. Click **Load demo data**. It creates 11 fixes, 6 past incidents and 6 postmortem pages, then syncs (about a minute).
5. Create an issue in INC: *Checkout requests timing out at peak*, component **payments-api**, labels **timeout** and
   **db-pool**. Open it: Nexora matches the past checkout-timeout incident at about 0.88 and comments that one of its
   fixes was closed with no merged PR and the other is overdue.
6. Then try **Notify owners**, **Suggested fixes**, the dashboard (**Apps → Nexora**), the **Recurrence Investigator**
   agent in Rovo, and the MCP tools (`https://mcp.atlassian.com/forge/70a3081a-7c64-4d27-b213-1c5b851a2213`, once a
   site admin enables Nexora under Connected apps).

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
| `src/backend/resolvers.ts` | The Custom UI resolvers, all returning `Result<T>` |
| `src/backend/triggers.ts` | Issue created/updated, page created/updated, daily check |
| `src/backend/rovo.ts` | The five Rovo actions for the Recurrence Investigator agent |
| `src/backend/mcp.ts` | The five MCP tools (`rovo:mcp`), answered as the caller |
| `src/backend/services/demo.ts` | **Load demo data**: the seed, run from the settings page in resumable steps |
| `skills/nexora/SKILL.md` | Agent skill for the MCP tools |
| `docs/marketplace-listing.md` | Marketplace listing kit |
| `scripts/seed.ts` | Fills a site with the demo data through the REST APIs |
| `ui/` | Custom UI (React + Vite): incident panel, reliability dashboard and settings, one bundle for all three |
| `src/frontend/mocks.ts` | Mock resolvers built from the seed data, so the UI runs in a plain browser |
| `test/` | 84 tests, including the full flow, every add-on, the MCP tools and the demo loader against a fake Jira, Confluence and GitHub |
| `website/` | The public Nexora website: static HTML, CSS and JS, separate from the Forge app ([its README](website/README.md)) |

## Add-on features (backend)

All of these run in the backend, and the screens use them: the panel shows fixes that did not hold and suggested fixes to approve; the dashboard has trends, service scorecards, a "Did not hold" filter and a Publish weekly digest button; settings has the add-on options.

| # | Feature | How it works | Where |
| --- | --- | --- | --- |
| 1 | Fix effectiveness | When a new incident matches a past one whose fixes were **Verified**, those fixes are flagged: the failure came back, so the fix itself is in question. The recurrence comment says so, the fix gets an evidence row, and the dashboard counts it. Dismissing the match removes the flag. | `services/core.ts` (`syncRecurrences`), `ladder.ts` |
| 2 | Deployments as evidence | A merged GitHub PR whose merge commit reached a successful deployment in `deploymentEnvironment` (default `production`) counts as **Released**, even without a Jira release. | `clients/github.ts` (`findDeployment`) |
| 3 | Free-form postmortems | Pages that don't use the template table are still read: incident key from the title or body, root cause from a "Root cause" / "What went wrong" heading or a "caused by" sentence, services from a "Services:" line. No AI, so it is predictable. | `services/parse.ts` (`parseFreeform`) |
| 4 | Smarter matching (opt-in) | Stemming, incident-language synonyms (db = database = postgres) and rare-word weighting (TF-IDF) in the text factor. Turn on `semanticMatching` and use a 0.55 threshold. | `lib/semantic.ts` |
| 5 | Escalation | A fix still overdue or closed without evidence `escalationDays` (default 7) after its owner was nudged is escalated once, to `escalationByService[service]` or `escalationAccountIds`. | `services/escalation.ts`, daily check |
| 6 | Weekly digest | Every week a page "Nexora reliability digest — week of …" is written in the postmortem space: new recurrences, fixes at risk, fixes that did not hold, stage counts. | `services/digest.ts`, `weeklyDigest` trigger, `publishDigest` resolver |
| 7 | More incident sources | A web trigger turns PagerDuty, Opsgenie, incident.io or plain JSON into a Jira incident (once per external id), then matches and alerts. | `webhook.ts`, `services/sources.ts` |
| 8 | Trends and scorecards | Incidents and recurrences by month; per service: completion, on-time, verification, fixes at risk, fixes that did not hold. | `services/trends.ts`, `getTrends` resolver, Rovo `get-reliability-trends` |
| 9 | Action item drafting | Suggests fixes from the root cause (pool, cert, credentials, capacity, retries, deploys and more), skips ones an existing fix covers, suggests an owner and a due date by severity. Nothing is created until an engineer approves. | `services/drafts.ts`, `draftActionItems` / `createActionItems` resolvers, Rovo `draft-action-items` |
| 10 | MCP server and Marketplace readiness | A `rovo:mcp` module exposes five tools (find similar incidents, fix status, unverified fixes, trends, draft fixes) to Claude, Cursor or any MCP client. They answer as the caller: only issues the caller can open in Jira, from Nexora's stored records, as Markdown. A weekly personal data report scrubs closed accounts. Listing material is in `docs/marketplace-listing.md`. | `mcp.ts`, `services/privacy.ts` |

New resolvers: `getTrends { months? }`, `draftActionItems { issueKey }`, `createActionItems { issueKey, drafts }`,
`publishDigest {}`, and `listActionItems { ineffective: true }`. New settings (all optional): `semanticMatching`,
`deploymentEnvironment`, `escalationDays`, `escalationAccountIds`, `escalationByService`, `digestEnabled`.

### Turning the add-ons on

- **Deployments (2):** give the read-only GitHub token **Deployments: Read** and **Contents: Read** as well as Pull requests.
- **Incident webhook (7):** `forge variables set --encrypt NEXORA_WEBHOOK_SECRET <a long random value>`, deploy, then
  `forge webtrigger` prints the URL. Point PagerDuty (v3 webhook, `incident.triggered`), Opsgenie (outgoing webhook,
  Create) or incident.io (`public_incident.incident_created_v2`) at `<url>?secret=<value>`. Components are matched by
  name (Opsgenie: a `service:<name>` tag), other tags become symptoms.
- **Escalation (5):** add Atlassian account ids to `escalationAccountIds` or `escalationByService` in the settings.
- **Smarter matching (4):** set `semanticMatching` to true and `matchThreshold` to 0.55.
- **MCP server (10):** needs Forge CLI 13.3 or later and Rovo on the site. After deploy and install, a site admin turns
  on external access under Atlassian Administration > Apps > Sites > your site > Connected apps > Nexora. The endpoint is
  `https://mcp.atlassian.com/forge/<app id>` (the UUID part of `app.id`). In Claude Code:
  `claude mcp add --transport http nexora https://mcp.atlassian.com/forge/<app id>`, then `/mcp` to sign in.
  Rovo MCP is in preview. From 5 Jan 2027, deploying a `rovo:mcp` app also needs `app.rovo` metadata in the manifest (not in the schema yet).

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

The quickest path: use this repo, `hxrshx247-creator/Nexora`. Its demo PRs (#1–#6, branches `nexora-demo/eng-*`)
already exist and merge into a separate `demo` branch, never `main`.
Set `GITHUB_REPO` to it and leave both tokens empty: the seed script (and **Load demo data**) find the PRs by branch.

To make your own demo repo instead:

1. Create a public repo with a README so it has a `main` branch.
2. Make a fine-grained **seed token** at <https://github.com/settings/personal-access-tokens>, limited to that repo,
   with Contents and Pull requests → *Read and write*. Only the seed script uses it. Delete it after seeding.
3. For a private repo, also make a read-only **app token** (Pull requests, Deployments and Contents → *Read-only*)
   and store it with `forge variables set --encrypt GITHUB_TOKEN`.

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
