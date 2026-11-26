import type { ChangeDetail } from './types';

export interface DiffRow { label: string; now: string; proposed: string; changed: boolean }

function show(v: unknown): string {
  if (v === undefined || v === null) return 'not set';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/** Side-by-side rows for a checker: every setting, now and proposed, with an explicit changed flag. */
export function diffRows(d: ChangeDetail): DiffRow[] {
  const p = d.proposal;
  if (!p) return [];
  const cur = d.current;
  const rows: DiffRow[] = [
    { label: 'Name', now: show(cur?.name), proposed: show(p.name), changed: cur?.name !== p.name },
    { label: 'Severity', now: show(cur?.severity), proposed: show(p.severity), changed: cur?.severity !== p.severity },
  ];
  const keys = [...new Set([...Object.keys(cur?.parameters ?? {}), ...Object.keys(p.parameters)])];
  for (const k of keys) {
    const a = cur?.parameters?.[k]; const b = p.parameters[k];
    rows.push({ label: k, now: show(a), proposed: show(b), changed: JSON.stringify(a) !== JSON.stringify(b) });
  }
  return rows;
}
