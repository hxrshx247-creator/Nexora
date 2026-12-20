// The only way screens talk to the backend. In Jira it calls the Forge resolvers;
// in a plain browser (npm run dev) it uses the mocks, which return the same shapes.
// @forge/bridge is loaded lazily: it throws on import outside a Forge iframe.
import type { ErrorCode, Result } from '../../src/shared/types';
import { createMockBackend } from '../../src/frontend/mocks';

const bridge = () => import('@forge/bridge');

export const isMock = window.self === window.top || import.meta.env.VITE_MOCK === '1';
const mock = isMock
  ? createMockBackend({ configured: new URLSearchParams(location.search).get('configured') !== 'no' })
  : null;

export class ApiError extends Error {
  constructor(public code: ErrorCode, message: string) {
    super(message);
  }
}

export async function call<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  let res: Result<T>;
  try {
    res = mock ? await mock<T>(name, payload) : ((await (await bridge()).invoke(name, payload)) as Result<T>);
  } catch (e) {
    throw new ApiError('UPSTREAM_ERROR', e instanceof Error ? e.message : String(e));
  }
  if (!res.ok) throw new ApiError(res.error.code, res.error.message);
  return res.data;
}

export interface ViewContext {
  moduleKey: string;
  issueKey?: string;
  siteUrl: string;
}

export async function getViewContext(): Promise<ViewContext> {
  if (isMock) {
    const q = new URLSearchParams(location.search);
    const v = q.get('view') ?? 'panel';
    const moduleKey = v === 'dashboard' ? 'nexora-dashboard' : v === 'settings' ? 'nexora-settings' : 'nexora-incident-panel';
    return { moduleKey, issueKey: q.get('issue') ?? 'INC-7', siteUrl: 'https://shopline.atlassian.net' };
  }
  const { view } = await bridge();
  await view.theme.enable().catch(() => undefined);
  const ctx = await view.getContext();
  const ext = ctx.extension as { issue?: { key?: string } };
  return { moduleKey: ctx.moduleKey, issueKey: ext.issue?.key, siteUrl: ctx.siteUrl };
}

/** Opens a Jira, Confluence or GitHub link. Forge iframes can't navigate the top window directly. */
export function openLink(url: string, e?: { preventDefault(): void }) {
  if (isMock) return;
  e?.preventDefault();
  void bridge().then(({ router }) => router.open(url));
}
