# Nexora: Marketplace listing kit

Everything the Atlassian Marketplace listing form asks for, ready to paste. Listing is a free app,
"Runs on Atlassian" eligible (Forge only, no remote backend except the GitHub API).

Atlassian aims to review a listing within about one week, so submit as early as possible.

## Steps

1. `forge deploy -e production`, then `forge install -e production` on the demo site and check it works there.
2. In the developer console (developer.atlassian.com > Console > Nexora): **Distribution** > enable sharing, fill in
   the vendor name, privacy policy URL and the personal data answers below.
3. Create a Marketplace partner (vendor) account at marketplace.atlassian.com if you don't have one.
4. Marketplace > **Publish a new app** > Forge app > pick Nexora > free > fill in the listing fields below.
5. Fill in the **Privacy and Security** tab with the answers below, then submit for approval.

## Listing copy

- **Name:** Nexora
- **Tagline (short summary):** Know when an incident has happened before, and whether last time's fixes really shipped.
- **Category:** IT & Helpdesk / Project management. **Products:** Jira, Confluence (Rovo agent and MCP tools included).

**Highlights**

1. **Has this happened before?** Every new incident is compared with past ones by service, symptoms and wording.
   A match comes with its score and reasons, and a comment on the incident lists the old fixes that never shipped.
2. **Did we actually fix it?** Each postmortem fix climbs an evidence ladder: open, overdue, closed without evidence,
   merged, released, verified. Nexora reads the pull request and the release itself instead of trusting "Done".
3. **Ask from anywhere.** A Rovo agent answers in Atlassian, and MCP tools answer in Claude, Cursor or any MCP client,
   showing only what the person can already open in Jira.

**Description**

Teams write postmortems, file action items and close them. Then the same incident happens again, because the fix
was closed without shipping, or shipped and did not work. Nexora links incidents in Jira, postmortems in Confluence
and fixes in GitHub. When a new incident looks like an old one, it says so on the issue, with the fixes from last time
that have no evidence behind them. A dashboard ranks fixes by risk and shows recurrence trends per service; a weekly
digest page lands in your postmortem space; owners of stalled fixes are nudged, then escalated.

## Privacy and Security tab

| Question | Answer |
| --- | --- |
| Does the app store data outside Atlassian? | No. All data is in Forge storage on Atlassian's platform. |
| Does the app send data outside Atlassian? | Yes, only to `api.github.com`: the repository name and pull request number or commit SHA, to read PR state and deployments. A read-only GitHub token is stored as an encrypted Forge variable. |
| Inbound data | An optional web trigger accepts incident webhooks from PagerDuty, Opsgenie or incident.io, protected by a shared secret. |
| Personal data stored | Atlassian account ids and display names of fix owners and escalation contacts. |
| Personal data reporting | Yes. Account ids are reported weekly with the Forge privacy API; closed accounts are removed from stored records. |
| Data residency | Forge storage follows the host site's data residency. In-scope end user data: incidents, postmortem summaries, action item records and match records in Forge storage. |
| Logging | Logs hold issue keys, page ids, counts and error messages. Nexora does not log names, descriptions or postmortem text. |
| Authentication for MCP | OAuth 2.1 through Atlassian; MCP tools act as the signed-in user and check Jira permissions before answering. |

## Scopes and why

| Scope | Why |
| --- | --- |
| `read:jira-work` | Read incidents and action items (summary, labels, components, status, versions, remote links). |
| `write:jira-work` | Post the recurrence, nudge and escalation comments; create approved action items and link them. |
| `read:jira-user` | Show fix owners' names. |
| `storage:app` | Keep incidents, matches and fix evidence in Forge storage. |
| `read:page:confluence`, `read:space:confluence`, `read:confluence-content.summary`, `read:confluence-content.all`, `read:label:confluence`, `search:confluence` | Find and read pages labelled `postmortem`. |
| `write:page:confluence`, `write:confluence-content` | Write the weekly reliability digest page. |
| External fetch `api.github.com` | Read pull request state, merge commits and deployments. |

## Still needed from you

- A **privacy policy URL** (the website can host a page with the table above) and a **support contact** (email or
  GitHub issues URL).
- **Logo** and **screenshots**: the app screens in `Nexora/screens/` once the UI is final, plus the identity mark.
- Choose the **end user terms**: Atlassian's standard customer agreement is fine for a free app.
