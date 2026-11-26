import type { BacktestResult } from './types';

/** The result in plain sentences. Counts show volume, never correctness, and the text says so. */
export function summarise(r: BacktestResult): string[] {
  if (r.events_scanned === 0) {
    return ['There was no history to replay yet, so this result says nothing about the change.'];
  }
  const lines = [
    `Replayed ${r.events_scanned} past transactions.`,
    `This version would have raised ${r.alerts} alert${r.alerts === 1 ? '' : 's'} on ${r.distinct_accounts} account${r.distinct_accounts === 1 ? '' : 's'}.`,
  ];
  lines.push(r.live_version_id === null
    ? 'There is no live version of this rule to compare with.'
    : `The live version raised ${r.live_alerts} over the same period, and ${r.overlap_with_live} of the new alerts match ones it raised.`);
  lines.push('This counts alerts. It cannot tell you whether they would have been right.');
  return lines;
}
