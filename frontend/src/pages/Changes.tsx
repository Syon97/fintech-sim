import { Link, useSearchParams } from 'react-router-dom';
import { Problem, SkeletonRows } from '../components';
import { useFetch } from '../hooks';
import { exactTime, relativeTime } from '../format';
import type { ChangeSummary } from '../types';

function headline(c: ChangeSummary): string {
  return c.change_type === 'retire'
    ? `${c.maker.name} wants to switch off ${c.rule_name}`
    : `${c.maker.name} proposed a change to ${c.rule_name}`;
}
function outcome(c: ChangeSummary): string {
  if (c.status === 'pending') return 'Waiting for a decision';
  if (c.status === 'withdrawn') return 'Withdrawn';
  return `${c.status === 'approved' ? 'Approved' : 'Rejected'} by ${c.checker?.name ?? 'someone'}`;
}

export function Changes() {
  const [params, setParams] = useSearchParams();
  const show = params.get('show') === 'decided' ? 'decided' : 'pending';
  const { data, problem, reload } = useFetch<ChangeSummary[]>(`/rule-changes?status=${show}`);

  return (
    <section>
      <h1>Rule changes</h1>
      <div className="tabs" role="group" aria-label="Show changes that are">
        <button aria-pressed={show === 'pending'} onClick={() => setParams({ show: 'pending' })}>Waiting for a decision</button>
        <button aria-pressed={show === 'decided'} onClick={() => setParams({ show: 'decided' })}>Decided</button>
      </div>
      {problem && <Problem message={problem} onRetry={reload} />}
      {!problem && data === null && <SkeletonRows label="Loading changes…" />}
      {data && data.length === 0 && <p className="empty">{show === 'pending' ? 'Nothing is waiting. Propose a change from the Rules page.' : 'No decided changes yet.'}</p>}
      {data && data.length > 0 && (
        <ul className="list">
          {data.map((c) => (
            <li className="row" key={c.id}>
              <div>
                <Link className="title" to={`/changes/${c.id}`}>{headline(c)}</Link>
                <div className="muted">
                  <time dateTime={c.created_at} title={exactTime(c.created_at)}>{relativeTime(c.created_at)}</time>. {c.reason}
                </div>
              </div>
              <span>{outcome(c)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
