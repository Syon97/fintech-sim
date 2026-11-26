import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { ChangeDetail } from '../pages/ChangeDetail';
import { diffRows } from '../diff';
import { summarise } from '../backtest';
import type { BacktestResult, ChangeDetail as Detail } from '../types';

const result: BacktestResult = { events_scanned: 1200, from_event_id: 1, to_event_id: 1200, alerts: 14, distinct_accounts: 5, live_version_id: 3, live_alerts: 9, overlap_with_live: 8, top_accounts: [{ account: 'ACC-1', alerts: 6 }], sample_explanations: ['RM 12,000.00 credit on ACC-1.'] };

const base: Detail = {
  id: 7, status: 'pending', change_type: 'define', rule_code: 'LARGE', rule_name: 'Large amount', reason: 'Too many small alerts.',
  maker: { username: 'ravi.rules', name: 'Ravi' }, checker: null, created_at: '2026-11-25T02:00:00+00:00', decided_at: null, decision_note: null,
  proposal: { rule_type: 'large_amount', name: 'Large amount', rationale: 'r', severity: 'high', parameters: { threshold_sen: 2000000, currency: 'MYR' } },
  current: { id: 3, version: 2, name: 'Large amount', severity: 'high', parameters: { threshold_sen: 1000000, currency: 'MYR' } },
  backtests: [], timeline: [{ at: '2026-11-25T02:00:00+00:00', sentence: 'Ravi proposed a new version of this rule.', note: 'Too many small alerts.' }],
  can: { approve: false, reject: false, withdraw: true, backtest: false }, blocked_reason: null,
};

function setup(over: Partial<Detail>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ ...base, ...over }), { status: 200 });
  }));
  render(<MemoryRouter initialEntries={['/changes/7']}><Routes><Route path="/changes/:id" element={<ChangeDetail />} /></Routes></MemoryRouter>);
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

describe('diffRows', () => {
  it('flags only what changed', () => {
    const rows = diffRows(base);
    expect(rows.find((r) => r.label === 'threshold_sen')).toMatchObject({ now: '1000000', proposed: '2000000', changed: true });
    expect(rows.find((r) => r.label === 'currency')?.changed).toBe(false);
  });
});

describe('summarise', () => {
  it('says what happened in sentences and warns about correctness', () => {
    const s = summarise(result).join(' ');
    expect(s).toMatch(/Replayed 1200 past transactions/);
    expect(s).toMatch(/14 alerts on 5 accounts/);
    expect(s).toMatch(/cannot tell you whether/);
  });
  it('is honest when there was no history', () => {
    expect(summarise({ ...result, events_scanned: 0 })[0]).toMatch(/says nothing/);
  });
});

describe('ChangeDetail', () => {
  it('explains why the proposer cannot decide, instead of just hiding the buttons', async () => {
    setup({ blocked_reason: 'You proposed this change, so a different person has to decide it. Ask another rule admin.' });
    expect(await screen.findByText(/different person has to decide it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
  });
  it('checker approves only after a second, explicit confirmation', async () => {
    const calls = setup({ can: { approve: true, reject: true, withdraw: false, backtest: false } });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve…' }));
    expect(calls.some((c) => c.url.endsWith('/approve'))).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, approve and make it live' }));
    expect(calls.some((c) => c.url.endsWith('/rule-changes/7/approve'))).toBe(true);
  });
  it('rejecting needs a note', async () => {
    setup({ can: { approve: true, reject: true, withdraw: false, backtest: false } });
    await userEvent.click(await screen.findByRole('button', { name: 'Reject…' }));
    expect(screen.getByRole('button', { name: 'Yes, reject it' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Why are you rejecting it?'), 'Too high');
    expect(screen.getByRole('button', { name: 'Yes, reject it' })).toBeEnabled();
  });
  it('shows the backtest in sentences', async () => {
    setup({ backtests: [{ id: 1, requested_by: { username: 'lina.rules', name: 'Lina' }, created_at: '2026-11-25T03:00:00+00:00', result }] });
    expect(await screen.findByText(/would have raised 14 alerts on 5 accounts/)).toBeInTheDocument();
  });
});
