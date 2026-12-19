import { useState } from 'react';
import { api, useLoad } from '../lib/api.js';
import { money, day, today, words } from '../lib/format.js';
import { Head, Load, Table, Pager, Search, FormModal, useList, useUI } from '../components/ui.jsx';

export function Expenses() {
  const { success, failure, ask } = useUI();
  const list = useList('/expenses');
  const vehicles = useLoad('/vehicles/options');
  const [form, setForm] = useState(null);
  const fields = [
    { name: 'category', label: 'Category', type: 'select', required: true, options: ['Repairs', 'Shipping', 'Clearing', 'Rent', 'Salaries', 'Marketing', 'Utilities', 'Other'] },
    { name: 'amount', label: 'Amount', type: 'money', required: true }, { name: 'spent_on', label: 'Date paid', type: 'date', required: true, default: today() },
    { name: 'vendor', label: 'Vendor' }, { name: 'vehicle_id', label: 'For which car (optional)', type: 'select', options: vehicles.data || [] }, { name: 'notes', label: 'Notes', type: 'textarea' },
  ];
  const upload = async (expense, e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { await api(`/expenses/${expense.id}/receipt`, { method: 'POST', file }); success('Receipt saved'); list.load.reload(); }
    catch (err) { failure(err.message); }
  };
  return (
    <>
      <Head eyebrow="Money out" title="Expenses"><button className="primary" onClick={() => setForm({})}>Add expense</button></Head>
      <div className="toolbar"><Search list={list} /></div>
      <Load load={list.load}>{(data) => (
        <><Table empty="No expenses recorded." rows={data.rows} columns={[
          { label: 'Date', render: (r) => day(r.spent_on) }, { label: 'Category', key: 'category' }, { label: 'Vendor', key: 'vendor' }, { label: 'Car', key: 'vehicle' }, { label: 'Amount', render: (r) => money(r.amount) },
          { label: 'Receipt', render: (r) => (
            <>{r.receipt_file_id && <><a href={`/api/expenses/${r.id}/receipt`} target="_blank" rel="noreferrer">View</a> </>}
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-label={`Upload receipt for ${r.category}`} onChange={(e) => upload(r, e)} style={{ maxWidth: 190 }} /></>
          ) },
          { label: 'Actions', render: (r) => r.is_purchase ? <span className="muted small">Edit on the car</span> : (
            <span className="row">
              <button className="link" onClick={() => setForm(r)}>Edit</button>
              <button className="link" onClick={() => ask(`Delete this ${money(r.amount)} expense?`, async () => { await api(`/expenses/${r.id}`, { method: 'DELETE' }); list.load.reload(); }, 'Expense deleted')}>Delete</button>
            </span>
          ) },
        ]} /><Pager data={data} list={list} /></>
      )}</Load>
      {form && <FormModal title={form.id ? 'Edit expense' : 'Add expense'} fields={fields} initial={form} onClose={() => setForm(null)}
        onSubmit={async (body) => { await api(form.id ? `/expenses/${form.id}` : '/expenses', { method: form.id ? 'PUT' : 'POST', body }); success('Expense saved'); list.load.reload(); }} />}
    </>
  );
}

const REPORTS = { sales: 'Sales', payments: 'Payments', outstanding: 'Outstanding balances', expenses: 'Expenses', inventory: 'Inventory', profit: 'Profit per vehicle', leads: 'Leads' };
export function Reports() {
  const [type, setType] = useState('sales');
  const [range, setRange] = useState({ from: `${Number(today().slice(0, 4)) - 1}${today().slice(4)}`.replace('-02-29', '-02-28'), to: today() });
  const query = `from=${range.from}&to=${range.to}`;
  const load = useLoad(`/reports/${type}?${query}`);
  const date = (k, label) => <label>{label}<input type="date" value={range[k]} onChange={(e) => e.target.value && setRange({ ...range, [k]: e.target.value })} /></label>;
  return (
    <>
      <Head eyebrow="Records" title="Reports">
        <a className="btn" href={`/api/reports/${type}?${query}&format=csv`}>Export CSV</a><a className="btn primary" href={`/api/reports/${type}?${query}&format=pdf`}>Export PDF</a>
      </Head>
      <div className="toolbar">
        <label>Report<select value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(REPORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {date('from', 'From')}{date('to', 'To')}
      </div>
      <Load load={load}>{(r) => (
        <>
          {r.note && <p className="muted small">{r.note}</p>}
          <Table empty="Nothing in this date range." rows={r.rows} columns={r.columns.map((c) => ({ label: c.label, render: (row) => (c.type === 'money' ? money(row[c.key]) : words(row[c.key] ?? '-')) }))} />
          {r.rows.length > 0 && r.columns.some((c) => c.type === 'money') && <p style={{ textAlign: 'right' }}>{r.columns.filter((c) => c.type === 'money').map((c) => <span key={c.key} style={{ marginLeft: '1.5rem' }}>Total {c.label.toLowerCase()}: <b>{money(r.rows.reduce((s, x) => s + x[c.key], 0))}</b></span>)}</p>}
        </>
      )}</Load>
    </>
  );
}
