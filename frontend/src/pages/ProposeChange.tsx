import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Problem, SkeletonRows } from '../components';
import { useFetch } from '../hooks';
import { SEVERITIES, type ChangeDetail, type Rule } from '../types';

export function ProposeChange() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const { data: rules, problem: loadProblem, reload } = useFetch<Rule[]>('/rules');
  const rule = rules?.find((r) => r.code === code);

  const [name, setName] = useState('');
  const [rationale, setRationale] = useState('');
  const [severity, setSeverity] = useState('high');
  const [params, setParams] = useState('{}');
  const [reason, setReason] = useState('');
  const [offReason, setOffReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!rule) return;
    setName(rule.name); setRationale(rule.rationale);
    if (rule.live) { setSeverity(rule.live.severity); setParams(JSON.stringify(rule.live.parameters, null, 2)); }
  }, [rule]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!rule) return;
    let parameters: unknown;
    try { parameters = JSON.parse(params); }
    catch { setProblem('The settings are not valid JSON. Check the brackets, quotes and commas.'); return; }
    if (parameters === null || typeof parameters !== 'object' || Array.isArray(parameters)) {
      setProblem('The settings need to be an object, like { "threshold_sen": 1000000 }.'); return;
    }
    await send('/rule-changes', { code: rule.code, type: rule.type, name, rationale, parameters, severity, reason });
  }

  async function retire(e: FormEvent) {
    e.preventDefault();
    await send(`/rules/${encodeURIComponent(code)}/retire`, { reason: offReason });
  }

  async function send(path: string, body: unknown) {
    setBusy(true); setProblem(null);
    try { const d = await api<ChangeDetail>(path, { method: 'POST', body }); nav(`/changes/${d.id}`); }
    catch (err: any) { setProblem(err.message); }
    finally { setBusy(false); }
  }

  if (loadProblem) return <Problem message={loadProblem} onRetry={reload} />;
  if (!rules) return <SkeletonRows n={3} label="Loading rule…" />;
  if (!rule) return <p className="empty">We couldn’t find that rule. <Link to="/rules">Back to rules</Link></p>;

  return (
    <article>
      <p><Link to="/rules">← Back to rules</Link></p>
      <h1>Propose a change to {rule.name}</h1>
      <p className="muted">Nothing changes yet. A different person has to approve this first, and the rule keeps running as it is until then.</p>
      {problem && <Problem message={problem} />}

      <form onSubmit={submit}>
        <div className="field"><label htmlFor="name">Name</label><input id="name" value={name} onChange={(e) => setName(e.target.value)} required /></div>
        <div className="field"><label htmlFor="rat">What this rule is for</label><textarea id="rat" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} required /></div>
        <div className="field">
          <label htmlFor="sev">Severity</label>
          <select id="sev" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="par">Settings (JSON)</label>
          <textarea id="par" rows={8} spellCheck={false} value={params} onChange={(e) => setParams(e.target.value)} required style={{ fontFamily: 'var(--font-outlier)' }} />
          <span className="muted">Starts from the live settings. Amounts are in sen (100 sen = RM 1). The server checks these and says what is wrong.</span>
        </div>
        <div className="field"><label htmlFor="why">Why make this change? (the checker will read this)</label><textarea id="why" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
        <button className="primary" disabled={busy || reason.trim() === ''}>{busy ? 'Sending…' : 'Send for a decision'}</button>
      </form>

      {rule.live && (
        <>
          <h2>Or switch this rule off</h2>
          <p className="muted">It stops raising alerts for new events once someone else approves. Existing alerts stay.</p>
          <form onSubmit={retire}>
            <div className="field"><label htmlFor="off">Why switch it off?</label><textarea id="off" rows={2} value={offReason} onChange={(e) => setOffReason(e.target.value)} required /></div>
            <button disabled={busy || offReason.trim() === ''}>Propose switching it off</button>
          </form>
        </>
      )}
    </article>
  );
}
