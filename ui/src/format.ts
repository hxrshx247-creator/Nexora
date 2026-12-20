import type { LadderStage } from '../../src/shared/types';

export const STAGE_LABEL: Record<LadderStage, string> = {
  CLOSED_NO_EVIDENCE: 'Closed without evidence',
  OVERDUE: 'Overdue',
  OPEN: 'Open',
  MERGED: 'Merged',
  RELEASED: 'Released',
  VERIFIED: 'Verified',
};

/** Tone per stage: the two red flags are danger/warning, progress is neutral to success. */
export const STAGE_TONE: Record<LadderStage, 'danger' | 'warning' | 'neutral' | 'info' | 'discovery' | 'success'> = {
  CLOSED_NO_EVIDENCE: 'danger',
  OVERDUE: 'warning',
  OPEN: 'neutral',
  MERGED: 'info',
  RELEASED: 'discovery',
  VERIFIED: 'success',
};

/** How far up the ladder Open → Done → Merged → Released → Verified a stage reaches (0-based). */
export function ladderLevel(stage: LadderStage): number {
  switch (stage) {
    case 'OPEN':
    case 'OVERDUE':
      return 0;
    case 'CLOSED_NO_EVIDENCE':
      return 1;
    case 'MERGED':
      return 2;
    case 'RELEASED':
      return 3;
    case 'VERIFIED':
      return 4;
  }
}

export const pct = (n: number) => `${Math.round(n * 100)}%`;

export function shortDate(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
