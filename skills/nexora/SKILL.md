---
name: nexora-recurrence-check
description: Use when someone asks whether an incident has happened before, whether the fixes from a past postmortem really shipped, which postmortem fixes are at risk, or how reliability is trending. Needs the Nexora MCP server (Atlassian Forge app) connected.
---

# Nexora recurrence check

Nexora is a Forge app for Jira and Confluence. It matches new incidents to past ones and checks
whether each postmortem fix really shipped, using evidence (a merged pull request, a released
version, a verified label) rather than the Jira status. This skill tells an agent how to use its
MCP tools well.

## Connect

The server is `https://mcp.atlassian.com/forge/<nexora app id>`. A site admin enables it under
Atlassian Administration > Apps > Sites > your site > Connected apps > Nexora. Then, for example:

```
claude mcp add --transport http nexora https://mcp.atlassian.com/forge/<nexora app id>
```

Every tool answers as the signed-in person: it only shows issues they can open in Jira.

## Tools

| Tool | Use it for | Input |
| --- | --- | --- |
| `nexora-find-similar-incidents` | "Has this happened before?" | `issueKey`, for example `INC-7` |
| `nexora-get-fix-status` | "Did we fix it last time?" | `issueKey` of the past incident |
| `nexora-list-unverified-fixes` | "Which postmortem fixes never shipped?" | optional `service` |
| `nexora-get-reliability-trends` | "Which service is getting worse?" | optional `months` (1 to 24), `service` |
| `nexora-draft-action-items` | "What should we do about this incident?" | `issueKey` |

## How to answer

1. For a new incident, call `nexora-find-similar-incidents`. If it matches, call
   `nexora-get-fix-status` on the best past match.
2. Lead with a one-line verdict, then one bullet per incident or fix, citing every Jira key
   with its link exactly as the tool returned it.
3. Use the evidence ladder words precisely:
   - **Closed without evidence**: Done in Jira, but no merged PR. Say plainly there is no evidence it shipped.
   - **Overdue** or **Open**: not done.
   - **Merged**: merged, but not released.
   - **Released**: merged and released (a released fix version or a production deployment), not verified.
   - **Verified**: released and checked. Only this counts as fixed.
4. A fix flagged "verified, yet the failure came back" did not work. Say so: the fix itself is in question.
5. Drafted action items are suggestions only. Nothing is created; an engineer approves them in Jira.
6. Never invent incidents, fixes, scores or links. If a tool returns an error or "not tracked yet",
   repeat what it says and what to try next.

## Example

> **You:** Has INC-7 happened before?
>
> **Agent:** Yes. INC-7 looks like INC-3 "Checkout timeouts — DB pool exhausted" (score 0.88: same
> service payments-api, shared symptoms timeout and db-pool, similar wording). Neither fix from INC-3
> is verified:
> - ENG-5 Raise pool limit and add saturation alert: Done in Jira, but no merged PR.
> - ENG-6 Add load test for checkout: overdue since 1 Dec.
