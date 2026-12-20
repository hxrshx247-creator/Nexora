# Nexora

**Know when an incident has happened before, and whether last time's fixes really shipped.**

Nexora is an Atlassian Forge app for **Jira, Confluence and Rovo**. When a new incident is filed, it finds the past
incidents it resembles, then checks the fixes from their postmortems against real evidence: the pull request, the
release and the production deployment. A ticket marked *Done* is not proof. A fix closed with no merged code is
flagged, the new incident gets a comment naming what never shipped, and the owners are mentioned.

Built for **Codegeist 2026** · Category: Software teams · Bonus: Best app with Atlassian MCP

| | |
| --- | --- |
| **Install** | [Install Nexora on your Atlassian site](https://developer.atlassian.com/console/install/70a3081a-7c64-4d27-b213-1c5b851a2213?signature=AYABeP1pyJhmh81Eqt43tD%2BEExEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBVqEIVraB%2BPAUzb0i5D3x0wAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDNkEAfABQeSTQZqR3QIBEIA7Sg75AA6fNQDR0K8jpNDrGGwkFWc0EYEK%2Ft1vnLy1R7JIZprao9On0W7SVfbYoZRx8Sxj7GBayceC1icAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGPluEMs%2FN%2F8xsjnGQannc0AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDN8kmII6iEHs%2F55AAgEQgDsGnS6Ie5g4dGIMmOo5WmG43ApAtP1GZOwWuNPfx3M34afXhYEzrI%2FXBSb3bL3yNeU4sKPSkGPth5u%2BVgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAWc86Remlh7yjcKMAaTZPbkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxjMbiofCbZkuwHMnQCARCAO3WoOF7cDDQlrYUJaHjXgaCwGio%2Fs82FuXGuYr8YZbhDFYvT1MPPhKFAqKxVGxhWeMAa6rJdn5ubfr1%2FAgAAAAAMAAAQAAAAAAAAAAAAAAAAAAiWBO599E5L4rp3%2FOwE4jT%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJkIIkSK3Mwqb3Tx026zcJyFzneW%2B%2BbnroccIrKpEXFTD0r5%2BPtFy%2FOLvAuaJIsC9tSDGS53Us70FUKHfplzZWgsMk%3D&product=confluence&product=jira) (Jira and Confluence) |
| **Website** | <https://hxrshx247-creator.github.io/Nexora/> |
| **Try it in 5 minutes** | [Judges' walkthrough](#try-it-in-5-minutes) |
| **How it works** | [Architecture](#how-it-works) · [Evidence ladder](#the-evidence-ladder) · [Matching](#matching-you-can-explain) |
| **Code map** | [Where everything lives](#code-map) |

![Nexora's panel on a Jira incident: a 0.88 match to a past incident, one fix closed without evidence and one overdue](docs/screens/jira-incident-panel.jpg)

---

## The problem

Every team writes postmortems and files fixes. Then the same outage comes back, because a fix was closed
without shipping, or shipped and didn't work. The evidence that would have warned you is split across three
tools: the postmortem in Confluence, the fix in Jira, the code in GitHub. Nobody joins it up at 3am.

## What Nexora does

- **Recurrence check.** When an incident is created, Nexora compares it with every past incident: shared
  services, shared symptoms and similar wording. It shows the score *and the reasons*.
- **Evidence ladder.** Each postmortem fix climbs Open → Done → Merged → Released → Verified on evidence Nexora reads
  itself. Done in Jira with no merged PR is **Closed without evidence**.
- **Alert in context.** The new incident gets a Jira comment naming the past incident and every fix from it that
  never shipped, with the owners mentioned.
- **Fixes that did not hold.** If a *verified* fix's failure comes back, Nexora says the fix itself is in question.
- **Reliability dashboard.** Fixes at risk, a recurrence trace, six-month trends, service scorecards, and a weekly
  digest page in Confluence.
- **Follow-up.** Owners of overdue or unshipped fixes are nudged once, then escalated.
- **Suggested fixes.** Nexora drafts action items from the root cause. An engineer edits and approves them into Jira.
- **Ask from anywhere.** A Rovo agent, the *Recurrence Investigator*, answers "has this happened before, and did we
  fix it?". The same answers are MCP tools for Claude, Cursor or any MCP client.

![Nexora reliability dashboard in Jira: tiles, the recurrence trace, every fix's stage, and fixes at risk](docs/screens/jira-dashboard.jpg)

## Try it in 5 minutes

No command line needed. You need an Atlassian Cloud site with Jira and Confluence. Rovo is optional, for the
agent and the MCP tools.

1. **Make the spaces.** In Jira, create two **company-managed** projects with keys `INC` (incidents) and `ENG`
   (engineering fixes). In Confluence, create a space with key `SRE` (postmortems). If Confluence gives the space a
   different key, note it.
2. **Install.** Open the [installation link](#nexora) and install Nexora for **Jira** and for **Confluence**.
3. **Settings.** In Jira, open **Settings → Apps → Nexora settings**. Fix the space key if yours differs. Set
   **GitHub repository** to `hxrshx247-creator/Nexora`, then click **Save**. This repo holds the demo pull requests
   ([#1–#6](https://github.com/hxrshx247-creator/Nexora/pulls?q=is%3Apr)). They merge into a separate `demo` branch,
   and Nexora reads them without a token.
4. **Load demo data.** On the same page, click **Load demo data**. It creates the ShopLine story: 11 postmortem fixes
   in ENG, 6 past incidents in INC and 6 postmortem pages. Then it syncs. It takes about a minute.
5. **File the incident.** In INC, create *Checkout requests timing out at peak* with component **payments-api** and
   labels **timeout** and **db-pool**. Open it. The **Nexora — recurrence check** panel matches the earlier
   *Checkout timeouts — DB pool exhausted* at about 0.88. Of its two fixes, one is **closed without evidence** (Done
   in Jira, no PR) and one is **overdue**. A Jira comment says the same and mentions the owners.
6. **Explore.**
   - On the match card: **Notify owners**, **Confirm** or **Not related**, and **Suggest fixes**. Edit a draft, then
     create it in ENG.
   - **Apps → Nexora** in Jira: the dashboard, the *Did not hold* filter, and **Publish weekly digest**, which writes
     a page in the postmortem space.
   - **Rovo chat:** pick **Recurrence Investigator** and ask "Has the incident I just created happened before?"
   - **MCP:** a site admin enables Nexora under *Atlassian Administration → Apps → Sites → your site → Connected
     apps*. Then add `https://mcp.atlassian.com/forge/70a3081a-7c64-4d27-b213-1c5b851a2213` to Claude (or any MCP
     client) and ask the same question.

## How it works

```mermaid
flowchart LR
  subgraph Atlassian["Your Atlassian site"]
    J[Jira<br/>INC incidents · ENG fixes]
    C[Confluence<br/>postmortem pages]
    R[Rovo chat]
  end
  GH[(GitHub<br/>PRs · deployments)]
  MCP[Claude · Cursor<br/>any MCP client]

  J -- issue created/updated --> T[Triggers]
  C -- page created/updated --> T
  T --> S
  subgraph Forge["Nexora (Forge, Node 22)"]
    S[Shared services<br/>matcher · evidence ladder · stats]
    K[(Forge storage)]
    UI[Custom UI<br/>panel · dashboard · settings]
    A[Rovo agent actions]
    M[rovo:mcp tools]
    D[Daily and weekly jobs]
    S <--> K
    UI --> S
    A --> S
    M --> K
    D --> S
  end
  S -- read PR state --> GH
  S -- comment, nudge, digest --> J
  S -- digest page --> C
  R --> A
  MCP --> M
```

Events, the daily job, the screens, Rovo and MCP all go through **the same services**, so every surface applies the
same rules. Records live in Forge storage on Atlassian's platform. The only outside call is read-only, to
`api.github.com`.

### The evidence ladder

| Stage | What Nexora needs to see |
| --- | --- |
| **Open** | The fix exists in Jira and isn't done |
| **Overdue** | Not done, and past its due date |
| **Closed without evidence** | Done in Jira, but no merged pull request linked to it |
| **Merged** | A linked GitHub PR is merged |
| **Released** | The merge reached a released Jira fix version, or a successful GitHub deployment to production |
| **Verified** | Released, and the fix carries the `verified` label |

The panel draws each fix as a rail. It's solid while evidence holds and **frays** after the step where a red flag
stops it. Every evidence row links to the PR, release or issue it came from.

### Matching you can explain

`score = 0.45 × J(services) + 0.35 × J(symptoms) + 0.20 × cos(text)`, gated on at least one shared service.
Here J is Jaccard overlap of Jira components and labels, and cos is cosine similarity of the summary and root-cause
words. The default threshold is 0.5. A shared service alone scores 0.45, so a match also needs a shared symptom or
similar wording. Each match shows its reasons as chips, such as "Same service: payments-api". An optional
*smarter matching* mode adds stemming, incident synonyms (db = database = postgres) and rare-word weighting.

### Forge modules

| Module | What Nexora does with it |
| --- | --- |
| `jira:issuePanel` | Recurrence check on every incident: matches, evidence ladder, notify owners, suggested fixes |
| `jira:globalPage` | Reliability dashboard |
| `jira:adminPage` | Settings, Sync now and Load demo data |
| `trigger` | Ingests incidents, fixes and postmortems as they change (Jira and Confluence events) |
| `scheduledTrigger` | Daily evidence re-check, nudges and escalation. Weekly digest and personal-data report |
| `webtrigger` | Accepts incidents from PagerDuty, Opsgenie and incident.io |
| `rovo:agent` + 5 actions | The Recurrence Investigator agent |
| `rovo:mcp` + 5 tools | The same questions as MCP tools for external AI clients |

### MCP and agents

The `rovo:mcp` module exposes `nexora-find-similar-incidents`, `nexora-get-fix-status`,
`nexora-list-unverified-fixes`, `nexora-get-reliability-trends` and `nexora-draft-action-items`.

- **Safe by design.** Forge blocks app-level access for MCP calls, so the tools answer from Nexora's stored records
  and use `asUser()` to check what the caller can open in Jira. A hidden incident is reported as "not found or no
  access", never confirmed.
- **Agent-friendly output.** Answers are short Markdown with every key linked.
- **Paired skill.** [`skills/nexora/SKILL.md`](skills/nexora/SKILL.md) teaches an agent when to call each tool and how
  to word evidence, so it never calls a fix "done" without proof.

### Privacy and security

- **Data stays in Atlassian.** All data is in Forge storage. The only egress is `api.github.com`, read-only, carrying a
  repository name and a PR number or commit id.
- **Personal data is reported.** Nexora stores fix owners' account ids, reports them weekly through Atlassian's
  personal data API, and scrubs closed accounts.
- **Secrets are encrypted.** An optional GitHub token and the webhook secret are encrypted Forge variables, never code
  or storage.
- **More detail:** [Privacy policy](PRIVACY.md) · [Terms](TERMS.md) · [Marketplace listing kit](docs/marketplace-listing.md).

## Code map

| Path | What it is |
| --- | --- |
| [`manifest.yml`](manifest.yml) | Every Forge module, scope and egress rule |
| [`src/backend/services/matcher.ts`](src/backend/services/matcher.ts) | The deterministic matcher |
| [`src/backend/services/ladder.ts`](src/backend/services/ladder.ts) | Evidence ladder and the evidence sentences the UI shows |
| [`src/backend/services/core.ts`](src/backend/services/core.ts) | Shared services: ingest, refresh, match, alert, stats, sync, daily check |
| [`src/backend/services/parse.ts`](src/backend/services/parse.ts) | Postmortem parser (template table or free-form) and PR-link finder |
| [`src/backend/services/`](src/backend/services) | Also: comments, escalation, digest, trends, drafts, privacy, incident sources, demo loader |
| [`src/backend/clients/`](src/backend/clients) | Jira, Confluence and GitHub calls |
| [`src/backend/resolvers.ts`](src/backend/resolvers.ts) | Custom UI resolvers, all returning `Result<T>` |
| [`src/backend/triggers.ts`](src/backend/triggers.ts) | Event, daily and weekly triggers |
| [`src/backend/rovo.ts`](src/backend/rovo.ts) · [`mcp.ts`](src/backend/mcp.ts) | Rovo agent actions and MCP tools |
| [`src/shared/types.ts`](src/shared/types.ts) | Shapes shared by backend and UI |
| [`ui/src/`](ui/src) | Custom UI (React + Vite): incident panel, dashboard, settings, recurrence trace graphics |
| [`test/`](test) | 87 tests, including the full flow against a fake Jira, Confluence and GitHub |
| [`skills/nexora/SKILL.md`](skills/nexora/SKILL.md) | Agent skill for the MCP tools |
| [`scripts/seed.ts`](scripts/seed.ts) | Command-line seed (the same story as Load demo data) |
| [`website/`](website) | The Nexora website (static HTML, CSS and JS) |

## Run it yourself

You need Node.js 22 or later and the Forge CLI (`npm install -g @forge/cli`).

```bash
npm install          # also installs the UI
npm test             # 87 tests
npm run dev:ui       # the three screens on mock data, no Atlassian site needed
```

To deploy your own copy:

```bash
forge login
forge register                       # gives the app your own id
forge variables set NEXORA_CONFIG default
npm run build:ui                     # before every deploy
forge deploy
forge install --product jira --site your-site.atlassian.net
forge install --product confluence --site your-site.atlassian.net
```

Then follow [Try it in 5 minutes](#try-it-in-5-minutes) from step 3.

<details>
<summary>Optional settings and add-ons</summary>

- **Private GitHub repo or deployment evidence:** make a read-only token (Pull requests, Deployments and Contents), then
  run `forge variables set --encrypt GITHUB_TOKEN <token>`.
- **Incident webhook:** run `forge variables set --encrypt NEXORA_WEBHOOK_SECRET <long random value>`, deploy, and
  `forge webtrigger` prints the URL. Point PagerDuty, Opsgenie or incident.io at `<url>?secret=<value>`.
- **Escalation:** add Atlassian account ids under *Follow-up* in the settings.
- **Smarter matching:** turn it on in the settings, which raises the threshold to 0.55.
- **Command-line seed:** `cp .env.example .env`, fill it in, then `npm run seed`. It does the same as Load demo data.

</details>

## Built with

Atlassian Forge (Node.js 22), Jira, Confluence, Rovo, Atlassian MCP (`rovo:mcp`), TypeScript, React, Vite, the GitHub
REST API, and Vitest.
