import { Link } from 'react-router-dom';
import { Problem, SkeletonRows } from '../components';
import { useAuth } from '../auth';
import { useFetch } from '../hooks';
import type { Rule } from '../types';

export function Rules() {
  const { me } = useAuth();
  const canPropose = me?.permissions.includes('rules.propose') ?? false;
  const { data: rules, problem, reload } = useFetch<Rule[]>('/rules');

  return (
    <section>
      <h1>Rules</h1>
      <p className="muted">What the system watches for. Changing a rule needs two people: one proposes, a different one decides.</p>
      {problem && <Problem message={problem} onRetry={reload} />}
      {!problem && rules === null && <SkeletonRows label="Loading rules…" />}
      {rules && rules.length === 0 && <p className="empty">No rules are set up yet.</p>}
      {rules && rules.length > 0 && (
        <ul className="list">
          {rules.map((r) => (
            <li className="row" key={r.code}>
              <div>
                <strong>{r.name}</strong> <span className="muted">({r.code})</span>
                <div className="muted">
                  {r.live ? `Live: version ${r.live.version}, severity ${r.live.severity}.` : 'Not live right now.'}
                  {r.pending && <> <Link to={`/changes/${r.pending.id}`}>A change from {r.pending.maker.name} is waiting for a decision.</Link></>}
                </div>
              </div>
              <div>
                {canPropose && !r.pending && <Link to={`/rules/${encodeURIComponent(r.code)}/propose`}>Propose a change</Link>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
