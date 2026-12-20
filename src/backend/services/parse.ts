// Parsers for the fixed postmortem template and for PR links. Pure.
import type { Postmortem, PullRequestRef } from '../../shared/types';
import { decodeEntities, htmlToText } from '../lib/text';

export interface ParsedPostmortem {
  incidentKey: string;
  services: string[];
  rootCause: string;
  actionItemKeys: string[];
  parsedWith: 'template' | 'freeform';
}

export interface ParseOptions {
  /** Add-on 3: when the template table is missing, read a free-form page. Needs the incident project. */
  incidentProjectKey?: string;
  title?: string;
}

const ISSUE_KEY = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/;

/**
 * Parse a Confluence page in storage format. The page starts with a two-column table
 * whose rows are Incident, Services and Root cause. Action items are Jira issue links
 * anywhere on the page whose project is the action project.
 * Returns null when the page does not follow the template.
 */
export function parsePostmortemStorage(
  storage: string,
  actionProjectKey: string,
  opts: ParseOptions = {},
): ParsedPostmortem | null {
  return parseTemplate(storage, actionProjectKey) ?? (opts.incidentProjectKey ? parseFreeform(storage, actionProjectKey, opts) : null);
}

function parseTemplate(storage: string, actionProjectKey: string): ParsedPostmortem | null {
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
    parsedWith: 'template',
  };
}

const CAUSE_HEADING = /root\s*cause|what went wrong|why it happened|^causes?$|contributing factors?/i;
const CAUSE_SENTENCE = /root cause|caused by|was due to|because/i;
const SERVICES_LINE = /^(?:affected\s+)?(?:services?|components?|systems?)\s*[:\-–]\s*(.+)$/im;

/**
 * Add-on 3: reads a postmortem written any way, with no template and no LLM. The incident is the
 * first incident-project key in the title or body; the root cause is the first sentence under a
 * "Root cause"-like heading, or else the first sentence that says "caused by", "because" and so on;
 * services come from a "Services:" line when there is one (else the incident's components are kept).
 */
export function parseFreeform(storage: string, actionProjectKey: string, opts: ParseOptions): ParsedPostmortem | null {
  const incRe = new RegExp(`\\b(${escapeRe(opts.incidentProjectKey!)}-\\d+)\\b`);
  const body = decodeEntities(storage);
  const incidentKey = (opts.title ?? '').match(incRe)?.[1] ?? body.match(incRe)?.[1];
  if (!incidentKey) return null;

  const blocks = splitBlocks(storage);
  let rootCause = '';
  const h = blocks.findIndex((b) => b.heading && CAUSE_HEADING.test(b.text));
  if (h >= 0) {
    const under = blocks.slice(h + 1).find((b) => !b.heading && b.text.length > 0);
    if (under && !blocks.slice(h + 1, blocks.indexOf(under)).some((b) => b.heading)) rootCause = firstSentence(under.text);
  }
  if (!rootCause) {
    const sentence = blocks
      .filter((b) => !b.heading)
      .flatMap((b) => b.text.split(/(?<=[.!?])\s+/))
      .find((x) => CAUSE_SENTENCE.test(x));
    rootCause = sentence ? firstSentence(sentence) : '';
  }
  const servicesLine = blocks.map((b) => b.text).join('\n').match(SERVICES_LINE)?.[1] ?? '';
  return {
    incidentKey,
    services: servicesLine.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean),
    rootCause,
    actionItemKeys: findIssueKeys(storage, actionProjectKey),
    parsedWith: 'freeform',
  };
}

interface Block {
  heading: boolean;
  text: string;
}

/** Top-level text blocks of a storage-format page, in order, with headings marked. */
function splitBlocks(storage: string): Block[] {
  const out: Block[] = [];
  const re = /<(h[1-6]|p|li|td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const m of storage.matchAll(re)) {
    const tag = m[1]!.toLowerCase();
    const inner = m[2]!;
    const text = htmlToText(inner).trim();
    if (!text) continue;
    // A paragraph that is only bold text reads as a heading in many postmortems.
    const boldOnly = tag === 'p' && /^\s*<(strong|b)>[\s\S]*<\/(strong|b)>\s*$/i.test(inner) && text.length < 60;
    out.push({ heading: tag.startsWith('h') || boldOnly, text });
  }
  return out;
}

function firstSentence(text: string): string {
  const s = text.replace(/\s+/g, ' ').trim();
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  return (m ? m[0] : s).slice(0, 300);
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
    parsedWith: parsed.parsedWith,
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
