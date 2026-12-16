'use client';

import { useMemo, useState } from 'react';
import { fmtDateTime, Panel, Loading, LoadError, Empty, useLoad } from '../../ui';

const LIMIT = 200;
// The server sends text; anything else (an older server, an unexpected shape) is shown as JSON rather than crashing.
const asText = (v) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

export default function AuditTab({ api }) {
  const { data, error, loading, reload } = useLoad(() => api.audit(LIMIT), [api]);
  const [newestFirst, setNewestFirst] = useState(true);
  const entries = useMemo(() => {
    const list = [...(data?.entries || [])];
    list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) * (newestFirst ? -1 : 1));
    return list;
  }, [data, newestFirst]);

  return (
    <Panel
      title="Audit log"
      description={`Every change to the event, its participants, places and access. Showing up to ${LIMIT} entries.`}
      right={(
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setNewestFirst((v) => !v)} className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2">{newestFirst ? 'Newest first' : 'Oldest first'}</button>
          <button type="button" onClick={reload} disabled={loading} className="text-xs font-medium text-orange-600 hover:text-orange-700 disabled:opacity-50">Refresh</button>
        </div>
      )}
    >
      {error && !data ? <LoadError message={error} onRetry={reload} /> : !data ? <Loading /> : entries.length === 0 ? <Empty>Nothing has been recorded yet.</Empty> : (
        <ol className={`relative border-l border-slate-200 ml-2 space-y-4 ${loading ? 'opacity-60' : ''}`}>
          {entries.map((e) => (
            <li key={e.id} className="pl-5 relative">
              <span aria-hidden="true" className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-white border-2 border-orange-400" />
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span className="font-mono text-xs text-slate-900 bg-slate-100 rounded px-1.5 py-0.5">{e.action}</span>
                <span className="text-sm text-slate-700 break-all">{asText(e.target)}</span>
                <time dateTime={e.at} className="text-xs text-slate-500 ml-auto whitespace-nowrap">{fmtDateTime(e.at)}</time>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {e.actorName || 'Unknown'}{e.actorRole ? ` (${e.actorRole})` : ''}
                {e.detail ? <span className="text-slate-700"> · {asText(e.detail)}</span> : null}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
