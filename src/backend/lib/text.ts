// Pure text helpers shared by the matcher and the parsers. No Forge imports here,
// so everything in this file runs in plain Node tests.

const STOP_WORDS = new Set(
  (
    'a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its ' +
    'of on or our out over so than that the their them then there these they this to too under up was we were what when ' +
    'where which while who why will with would you your after before during not no nor all any both each few more most ' +
    'other some such only own same very just about against between again further once here also via per am being'
  ).split(/\s+/),
);

export function normalizeList(values: string[] | undefined): string[] {
  const out = new Set<string>();
  for (const v of values ?? []) {
    const n = v.trim().toLowerCase();
    if (n) out.add(n);
  }
  return [...out];
}

/** Jaccard overlap: shared items divided by all distinct items. */
export function jaccard(a: string[], b: string[]): { score: number; shared: string[] } {
  const A = new Set(normalizeList(a));
  const B = new Set(normalizeList(b));
  if (A.size === 0 && B.size === 0) return { score: 0, shared: [] };
  const shared = [...A].filter((x) => B.has(x));
  const union = new Set([...A, ...B]);
  return { score: shared.length / union.size, shared };
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) ?? [])
    .map((t) => t.replace(/-+$/, ''))
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
}

function termFrequency(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  return tf;
}

/** Cosine similarity of term-frequency vectors, after stop-word removal. */
export function cosine(textA: string, textB: string): number {
  const a = termFrequency(tokenize(textA));
  const b = termFrequency(tokenize(textB));
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  for (const [t, n] of a) dot += n * (b.get(t) ?? 0);
  const norm = (m: Map<string, number>) => Math.sqrt([...m.values()].reduce((s, n) => s + n * n, 0));
  return dot / (norm(a) * norm(b));
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Flatten an Atlassian Document Format node (or a plain string) to plain text. */
export function adfToText(node: unknown): string {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (typeof node !== 'object') return '';
  const n = node as { type?: string; text?: string; content?: unknown[]; attrs?: { url?: string; href?: string } };
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'hardBreak') return '\n';
  if (n.type === 'inlineCard' || n.type === 'blockCard') return ` ${n.attrs?.url ?? ''} `;
  const inner = (n.content ?? []).map(adfToText).join('');
  const block = ['paragraph', 'heading', 'listItem', 'tableRow', 'codeBlock', 'blockquote'];
  return block.includes(n.type ?? '') ? `${inner}\n` : inner;
}

/** Strip Confluence storage-format (XHTML) markup to plain text. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|tr|li|h\d|div)>/gi, '\n')
      .replace(/<\/t[dh]>/gi, '\t')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \u00a0]+/g, ' ')
    .trim();
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

export function formatDay(iso: string): string {
  const d = new Date(iso);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}
