import { describe, expect, it } from 'vitest';
import { extractPrRefs, parsePostmortemStorage } from '../src/backend/services/parse';
import { adfToText } from '../src/backend/lib/text';

const page = `
<table><tbody>
<tr><th><p>Incident</p></th><td><p><ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">INC-3</ac:parameter></ac:structured-macro></p></td></tr>
<tr><th><p>Services</p></th><td><p>payments-api, Checkout-Web</p></td></tr>
<tr><th><p>Root cause</p></th><td><p>DB connection pool exhausted under peak load &amp; no alert.</p></td></tr>
</tbody></table>
<h2>Action items</h2>
<ul><li><a href="https://shopline.atlassian.net/browse/ENG-41">ENG-41</a> Raise pool limit</li>
<li><ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">ENG-42</ac:parameter></ac:structured-macro></li>
<li>Also see ENG-41 and INC-2</li></ul>`;

describe('postmortem parser', () => {
  it('reads the template table and the action links', () => {
    expect(parsePostmortemStorage(page, 'ENG')).toEqual({
      incidentKey: 'INC-3',
      services: ['payments-api', 'checkout-web'],
      rootCause: 'DB connection pool exhausted under peak load & no alert.',
      actionItemKeys: ['ENG-41', 'ENG-42'],
    });
  });
  it('accepts a plain-text incident key', () => {
    const p = page.replace(/<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">INC-3<\/ac:parameter><\/ac:structured-macro>/, 'INC-3');
    expect(parsePostmortemStorage(p, 'ENG')?.incidentKey).toBe('INC-3');
  });
  it('returns null for a page without the template', () => {
    expect(parsePostmortemStorage('<p>Team offsite notes</p>', 'ENG')).toBeNull();
  });
});

describe('PR links', () => {
  it('finds GitHub and Bitbucket PRs once each', () => {
    const refs = extractPrRefs([
      'Fixed in https://github.com/shopline/platform/pull/118 (see https://github.com/shopline/platform/pull/118)',
      'https://bitbucket.org/shop/api/pull-requests/7',
    ]);
    expect(refs.map((r) => `${r.provider}:${r.repo}#${r.number}`)).toEqual(['github:shopline/platform#118', 'bitbucket:shop/api#7']);
  });
});

describe('ADF', () => {
  it('flattens paragraphs and cards', () => {
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'PR: ' }, { type: 'inlineCard', attrs: { url: 'https://github.com/a/b/pull/1' } }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'next' }] },
    ] };
    expect(adfToText(doc)).toContain('https://github.com/a/b/pull/1');
    expect(adfToText(doc).trim().split('\n')).toHaveLength(2);
  });
});
