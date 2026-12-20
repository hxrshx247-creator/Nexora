// Parsers for the fixed postmortem template and for PR links. Pure.
import type { Postmortem, PullRequestRef } from '../../shared/types';
import { decodeEntities, htmlToText } from '../lib/text';

export interface ParsedPostmortem {
  incidentKey: string;
  services: string[];
  rootCause: string;
  actionItemKeys: string[];
}

const ISSUE_KEY = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/;

/**
 * Parse a Confluence page in storage format. The page starts with a two-column table
 * whose rows are Incident, Services and Root cause. Action items are Jira issue links
 * anywhere on the page whose project is the action project.
 * Returns null when the page does not follow the template.
 */
export function parsePostmortemStorage(storage: string, actionProjectKey: string): ParsedPostmortem | null {
  const table = storage.match(/<table[\s\S]*?<\/table>/i)?.[0];
  if (!table) return null;
  const fields: Record<string, string> = {};
  for (const row of table.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = row.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) ?? [];
    if (cells.length < 2) continue;
    const label = htmlToText(cells[0]!).toLowerCase().replace(/[^a-z ]/g, '').trim();
    fields[label] = cellText(cells[1]!);
  }
  const incidentKey = fields['incident']?.match(ISSUE_KEY)?.[1];
  if (!incidentKey) return null;
  return {
    incidentKey,
    services: (fields['services'] ?? fields['service'] ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    rootCause: (fields['root cause'] ?? '').trim(),
    actionItemKeys: findIssueKeys(storage, actionProjectKey),
  };
}

/** Text of a table cell, including keys inside Jira macros, which have no visible text in storage format. */
function cellText(cell: string): string {
  const macroKey = cell.match(/<ac:parameter ac:name="key">([^<]+)<\/ac:parameter>/)?.[1];
  const text = htmlToText(cell);
  return macroKey && !text.includes(macroKey) ? `${macroKey} ${text}`.trim() : text;
}

/** Jira keys of one project, from Jira macros, /browse/ links and plain text. Order kept, no duplicates. */
export function findIssueKeys(storage: string, projectKey: string): string[] {
  const re = new RegExp(`\\b(${escapeRe(projectKey)}-\\d+)\\b`, 'g');
  const found: string[] = [];
  for (const m of decodeEntities(storage).matchAll(re)) if (!found.includes(m[1])) found.push(m[1]);
  return found;
}

export function toPostmortem(
  page: { id: string; title: string; url: string },
  parsed: ParsedPostmortem,
  now: string,
): Postmortem {
  return {
    pageId: page.id,
    title: page.title,
    incidentKey: parsed.incidentKey,
    rootCause: parsed.rootCause,
    actionItemKeys: parsed.actionItemKeys,
    url: page.url,
    parsedAt: now,
  };
}

const GITHUB_PR = /https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g;
const BITBUCKET_PR = /https?:\/\/bitbucket\.org\/([\w.-]+\/[\w.-]+)\/pull-requests\/(\d+)/g;

/** PR links found in any text (remote link URLs, description). State starts UNKNOWN. */
export function extractPrRefs(texts: string[]): PullRequestRef[] {
  const out = new Map<string, PullRequestRef>();
  for (const t of texts) {
    for (const m of t.matchAll(GITHUB_PR)) {
      const ref: PullRequestRef = {
        provider: 'github',
        repo: m[1],
        number: Number(m[2]),
        state: 'UNKNOWN',
        url: `https://github.com/${m[1]}/pull/${m[2]}`,
      };
      out.set(ref.url, ref);
    }
    for (const m of t.matchAll(BITBUCKET_PR)) {
      const ref: PullRequestRef = {
        provider: 'bitbucket',
        repo: m[1],
        number: Number(m[2]),
        state: 'UNKNOWN',
        url: `https://bitbucket.org/${m[1]}/pull-requests/${m[2]}`,
      };
      out.set(ref.url, ref);
    }
  }
  return [...out.values()];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
