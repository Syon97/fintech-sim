import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, unwrap } from '../api';
import { Problem, SkeletonRows } from '../components';
import { summarise } from '../backtest';
import { diffRows } from '../diff';
import { exactTime, relativeTime } from '../format';
import type { ChangeDetail as Detail } from '../types';

type Mode = null | 'approve' | 'reject' | 'withdraw';

export function ChangeDetail() {
  const { id } = useParams();
  const [d, setD] = useState<Detail | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try { setD(unwrap<Detail>(await api<unknown>(`/rule-changes/${id}`))); }
    catch (e: any) { setProblem(e.message); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  // Decisions are never optimistic: the screen changes only when the server says so.
  async function post(path: string, body?: unknown) {
    setBusy(true); setProblem(null);
    try { setD(await api<Detail>(`/rule-changes/${id}/${path}`, { method: 'POST', body })); setMode(null); setNote(''); }
    catch (e: any) { setProblem(e.message); if (e instanceof ApiError && e.status === 409) await load(); }
    finally { setBusy(false); }
  }

  if (problem && !d) return <Problem message={problem} onRetry={() => { setProblem(null); void load(); }} />;
  if (!d) return <SkeletonRows n={3} label="Loading change…" />;

  const rows = diffRows(d);
  const latest = d.backtests[0];
  const pending = d.status === 'pending';
  const noteOk = mode === 'reject' ? note.trim() !== '' : true;

  return (
    <article>
      <p><Link to="/changes">← Back to rule changes</Link></p>
      <h1>{d.change_type === 'retire' ? `Switch off ${d.rule_name}` : `Change to ${d.rule_name}`}</h1>
      <p>
        <strong>{{ pending: 'Waiting for a decision', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' }[d.status]}.</strong>{' '}
        <span className="muted">Proposed by {d.maker.name} <time dateTime={d.created_at} title={exactTime(d.created_at)}>{relativeTime(d.created_at)}</time>.</span>
      </p>
      {problem && <Problem message={problem} />}

      <h2>Why it was proposed</h2>
      <p>{d.reason}</p>

      <h2>What changes</h2>
      {d.change_type === 'retire' && <p>The rule stops raising alerts for new events. Alerts already raised stay as they are.</p>}
      {rows.length > 0 && (
        <div className="scroll">
          <table>
            <caption className="muted">{d.current ? `Version ${d.current.version} is live now` : 'This rule is not live yet'}</caption>
            <thead><tr><th scope="col">Setting</th><th scope="col">Now</th><th scope="col">Proposed</th><th scope="col">Changed?</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.label}><td>{r.label}</td><td className="num">{r.now}</td><td className="num">{r.proposed}</td><td>{r.changed ? 'Changed' : 'Same'}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {d.change_type === 'define' && (
        <>
          <h2>What it would have done</h2>
          {d.can.backtest && (
            <p><button disabled={busy} onClick={() => post('backtest', {})}>{busy ? 'Replaying history…' : latest ? 'Run it again' : 'Replay it over past transactions'}</button></p>
          )}
          {latest ? (
            <>
              {summarise(latest.result).map((s, i) => <p key={i}>{s}</p>)}
              {latest.result.top_accounts.length > 0 && (
                <p className="muted">Busiest accounts: {latest.result.top_accounts.map((a) => `${a.account} (${a.alerts})`).join(', ')}.</p>
              )}
              {latest.result.sample_explanations.length > 0 && (
                <>
                  <p className="muted">Examples of what it would have said:</p>
                  <ul>{latest.result.sample_explanations.map((s, i) => <li key={i}>{s}</li>)}</ul>
                </>
              )}
              <p className="muted">Run by {latest.requested_by.name} <time dateTime={latest.created_at} title={exactTime(latest.created_at)}>{relativeTime(latest.created_at)}</time>. Nothing was changed by the replay.</p>
            </>
          ) : <p className="muted">Nobody has replayed this change over past transactions yet.</p>}
        </>
      )}

      {pending && (
        <>
          <h2>Decision</h2>
          {d.blocked_reason && <p>{d.blocked_reason}</p>}
          {!d.blocked_reason && !d.can.approve && !d.can.withdraw && <p className="muted">A rule admin who did not propose this will decide it.</p>}
          <div className="actions">
            {d.can.approve && <button onClick={() => { setMode('approve'); setNote(''); }}>Approve…</button>}
            {d.can.reject && <button onClick={() => { setMode('reject'); setNote(''); }}>Reject…</button>}
            {d.can.withdraw && <button onClick={() => { setMode('withdraw'); setNote(''); }}>Withdraw this request…</button>}
          </div>
          {mode && (
            <form aria-label="Confirm decision" onSubmit={(e) => { e.preventDefault(); void post(mode, mode === 'withdraw' ? undefined : { note }); }}>
              {mode === 'approve' && <p>Approving makes this live straight away for new transactions. It is recorded with your name.</p>}
              {mode === 'reject' && <p>The rule stays as it is. {d.maker.name} will see your note.</p>}
              {mode === 'withdraw' && <p>The request is closed and nothing changes.</p>}
              {mode !== 'withdraw' && (
                <div className="field">
                  <label htmlFor="note">{mode === 'reject' ? 'Why are you rejecting it?' : 'Note (optional)'}</label>
                  <textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} required={mode === 'reject'} />
                </div>
              )}
              <div className="actions">
                <button className="primary" disabled={busy || !noteOk}>
                  {{ approve: 'Yes, approve and make it live', reject: 'Yes, reject it', withdraw: 'Yes, withdraw it' }[mode]}
                </button>
                <button type="button" disabled={busy} onClick={() => setMode(null)}>Cancel</button>
              </div>
            </form>
          )}
        </>
      )}

      <h2>What has happened</h2>
      <ol className="timeline">
        {d.timeline.map((t, i) => (
          <li key={i}>
            {t.sentence}
            {t.note && <div>“{t.note}”</div>}
            <span className="muted"> <time dateTime={t.at} title={exactTime(t.at)}>{relativeTime(t.at)}</time></span>
          </li>
        ))}
      </ol>
    </article>
  );
}
