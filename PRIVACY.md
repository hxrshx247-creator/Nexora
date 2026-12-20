# Nexora privacy policy

Last updated: 21 December 2026

Nexora is a Forge app for Jira and Confluence, built by an independent developer for Codegeist 2026.
This page explains what data it uses and where that data goes.

## What Nexora stores

All of it is kept in Forge storage on Atlassian's platform, inside your site. Nexora has no servers of its own.

- Incidents from your incident project: key, summary, description text, components, labels, severity, created date and links.
- Postmortem summaries from your postmortem space: page id, title, root cause text and linked fixes.
- Postmortem fixes (action items): key, title, status, due date, owner, linked pull requests and evidence stage.
- Recurrence matches between incidents, with their score and reasons.
- Nexora settings, including any escalation contacts you enter.

## Personal data

Nexora stores the Atlassian account ids and display names of fix owners and of escalation contacts.
It uses them only to show owners and to mention them in Jira comments. Every week Nexora reports the
account ids it holds through Atlassian's personal data reporting API and removes closed accounts from its records.

## Data sent outside Atlassian

Nexora sends requests only to `api.github.com`, to read the state of pull requests and deployments for the
repository named in Nexora settings. The requests carry the repository name and a pull request number or
commit id. No incident or postmortem text is sent. A read-only GitHub token, if you add one, is kept as an
encrypted Forge variable.

## Deleting data

Uninstalling Nexora removes everything it stored from Forge storage. Comments and issues that Nexora created in
Jira, Confluence pages it wrote (weekly digests), and demo data stay until you delete them.

## Contact

Questions or requests: open an issue at https://github.com/hxrshx247-creator/Nexora/issues
