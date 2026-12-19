import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { fromKobo, toKobo, words } from '../lib/format.js';
import { useLoad } from '../lib/api.js';

const UI = createContext(null);
export const useUI = () => useContext(UI);

export function UIProvider({ children }) {
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  const value = {
    success: (text) => setToast({ text }),
    failure: (text) => setToast({ text, bad: true }),
    // ask before anything destructive, then report the result
    ask: (message, action, done = 'Done') => setConfirm({ message, action, done }),
  };
  const run = async () => {
    const { action, done } = confirm;
    setConfirm(null);
    try { await action(); value.success(done); } catch (e) { value.failure(e.message); }
  };
  return (
    <UI.Provider value={value}>
      {children}
      {confirm && (
        <Modal title="Please confirm" onClose={() => setConfirm(null)}>
          <p>{confirm.message}</p>
          <div className="row"><button className="primary" onClick={run}>Yes, continue</button><button onClick={() => setConfirm(null)}>No, go back</button></div>
        </Modal>
      )}
      <div aria-live="polite">{toast && <div className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.text}</div>}</div>
    </UI.Provider>
  );
}

export function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="head"><h2>{title}</h2><button onClick={onClose} aria-label="Close">✕</button></div>
      {children}
    </dialog>
  );
}

export const Emblem = ({ size = 34 }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M15.6 2.8h16.8L45.2 15.6v16.8L32.4 45.2H15.6L2.8 32.4V15.6Z" />
    <path d="M15.4 34.8 24 12.6l8.6 22.2M19.4 27.9h9.2" strokeWidth="1.4" />
    <circle cx="24" cy="38.8" r="1" fill="currentColor" />
  </svg>
);

export const CarPhoto = ({ src, alt }) => (src ? <img className="photo" src={src} alt={alt} loading="lazy" /> : <div className="photo"><Emblem size={46} />Photo to come</div>);

const TONES = { available: 'good', paid: 'good', completed: 'good', won: 'good', active: 'good', reserved: 'gold', sent: 'gold', booked: 'gold', part_paid: 'warn', draft: '', in_repair: 'warn', negotiating: 'warn', overdue: 'bad', void: 'bad', cancelled: 'bad', lost: 'bad', sold: '' };
export const Tag = ({ value }) => <span className={`tag ${TONES[value] || ''}`}>{words(value)}</span>;

export function Load({ load, children }) {
  if (load.loading) return <div className="skeleton-stack" role="status" aria-label="Loading">{[44, 44, 44, 44, 44].map((h, i) => <div key={i} className="skeleton" style={{ height: h, opacity: 1 - i * 0.15 }} />)}</div>;
  if (load.error) return <div className="state" role="alert"><p className="error">{load.error}</p><button onClick={load.reload}>Try again</button></div>;
  return load.data === undefined ? null : children(load.data);
}

export const Empty = ({ children = 'Nothing here yet.' }) => <div className="state">{children}</div>;

export function Table({ columns, rows, empty }) {
  if (!rows?.length) return <Empty>{empty}</Empty>;
  return (
    <div className="table-wrap">
      <table className="stack">
        <thead><tr>{columns.map((c) => <th key={c.label}>{c.icon ? <span className="th"><c.icon size={14} />{c.label}</span> : c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id ?? i}>{columns.map((c) => <td key={c.label} data-label={c.label}><span>{c.render ? c.render(r) : r[c.key] || '-'}</span></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export const Head = ({ eyebrow, title, children }) => (
  <div className="head"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1></div><div className="row">{children}</div></div>
);

// searchable, filterable, paginated list from the server
export function useList(path, size = 20) {
  const [query, setQuery] = useState({ q: '', page: 1 });
  const params = new URLSearchParams({ size, ...Object.fromEntries(Object.entries(query).filter(([, v]) => v !== '')) });
  const load = useLoad(`${path}?${params}`);
  return { load, query, set: (patch) => setQuery((q) => ({ ...q, page: 1, ...patch })) };
}
export const Search = ({ list, label = 'Search' }) => <label>{label}<input type="search" value={list.query.q} onChange={(e) => list.set({ q: e.target.value })} /></label>;
export const Filter = ({ list, name, label, options }) => (
  <label>{label}<select value={list.query[name] || ''} onChange={(e) => list.set({ [name]: e.target.value })}><option value="">All</option>{options.map((o) => <option key={o} value={o}>{words(o)}</option>)}</select></label>
);
export function Pager({ data, list }) {
  const pages = Math.max(1, Math.ceil(data.total / data.size));
  if (pages === 1) return <p className="muted small">{data.total} record{data.total === 1 ? '' : 's'}</p>;
  return (
    <div className="row" style={{ justifyContent: 'space-between', marginTop: '1rem' }}>
      <button disabled={data.page <= 1} onClick={() => list.set({ page: data.page - 1 })}>Previous</button>
      <span className="muted small">Page {data.page} of {pages} · {data.total} records</span>
      <button disabled={data.page >= pages} onClick={() => list.set({ page: data.page + 1 })}>Next</button>
    </div>
  );
}

// One form for every create and edit screen. Money is typed in naira and sent as whole kobo.
export function FormModal({ title, fields, initial = {}, submit, onSubmit, onClose }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => {
    let v = initial[f.name] ?? f.default ?? '';
    if (f.type === 'money' && v !== '') v = fromKobo(v);
    return [f.name, v];
  })));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState(false);

  async function send(e, extra = {}) {
    e.preventDefault();
    const body = {};
    for (const f of fields) {
      if (f.show && !f.show(values)) continue;
      let v = values[f.name];
      if (f.type === 'money') {
        v = v === '' ? 0 : toKobo(v);
        if (v === null) return setError(`${f.label}: enter an amount like 1500000 or 1500000.50`);
      } else if (f.type === 'number' || f.numeric) v = v === '' ? (f.required ? NaN : 0) : Number(v);
      else if (f.type === 'datetime-local') v = v ? `${v}:00+01:00` : '';
      body[f.name] = v;
    }
    setBusy(true);
    setError('');
    try { await onSubmit({ ...body, ...extra }); onClose(); }
    catch (err) { setError(err.message); setDuplicate(Boolean(err.data?.duplicate)); setBusy(false); }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={send}>
        <div className="fields">
          {fields.filter((f) => !f.show || f.show(values)).map((f) => {
            const props = { id: f.name, required: f.required, value: values[f.name], onChange: (e) => setValues({ ...values, [f.name]: e.target.value, ...f.onPick?.(e.target.value) }) };
            return (
              <label key={f.name} className={f.type === 'textarea' ? 'wide' : ''}>
                {f.label}{f.required ? ' *' : ''}
                {f.type === 'select' ? (
                  <select {...props}>
                    <option value="">Choose…</option>
                    {f.options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{words(o)}</option> : <option key={o.id} value={o.id}>{o.label}</option>))}
                  </select>
                ) : f.type === 'textarea' ? <textarea {...props} /> : (
                  <input {...props} type={f.type === 'money' ? 'text' : f.type || 'text'} inputMode={f.type === 'money' ? 'decimal' : undefined} minLength={f.type === 'password' ? 8 : undefined} />
                )}
              </label>
            );
          })}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : submit || 'Save'}</button>
          {duplicate && <button type="button" onClick={(e) => send(e, { confirmDuplicate: true })}>Save anyway</button>}
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
