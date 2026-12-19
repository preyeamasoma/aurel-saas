import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useLoad } from '../lib/api.js';
import { money, day, dateTime } from '../lib/format.js';
import { useSession } from '../App.jsx';
import { Head, Load, Table, Tag, Pager, Search, Filter, FormModal, useList, useUI } from '../components/ui.jsx';

const customerFields = [
  { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' },
  { name: 'address', label: 'Address' }, { name: 'notes', label: 'Notes', type: 'textarea' },
];

export function Customers() {
  const { user } = useSession();
  const { success } = useUI();
  const list = useList('/customers');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Head eyebrow="Clients" title="Customers">{user.role !== 'accountant' && <button className="primary" onClick={() => setAdding(true)}>Add customer</button>}</Head>
      <div className="toolbar"><Search list={list} label="Search name, email, phone" /></div>
      <Load load={list.load}>{(data) => (
        <><Table empty="No customers found." rows={data.rows} columns={[{ label: 'Name', render: (r) => <Link to={`/customers/${r.id}`}>{r.name}</Link> }, { label: 'Phone', key: 'phone' }, { label: 'Email', key: 'email' }]} /><Pager data={data} list={list} /></>
      )}</Load>
      {adding && <FormModal title="Add customer" fields={customerFields} onClose={() => setAdding(false)}
        onSubmit={async (body) => { await api('/customers', { method: 'POST', body }); success('Customer added'); list.load.reload(); }} />}
    </>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const { user } = useSession();
  const { success } = useUI();
  const load = useLoad(`/customers/${id}`);
  const [editing, setEditing] = useState(false);
  const section = (title, rows, columns) => rows && <section className="panel"><h2>{title}</h2><Table rows={rows} columns={columns} empty="None yet." /></section>;
  return (
    <Load load={load}>{(c) => (
      <>
        <Head eyebrow="Customer" title={c.name}><Link className="btn" to="/customers">All customers</Link>{user.role !== 'accountant' && <button className="primary" onClick={() => setEditing(true)}>Edit</button>}</Head>
        <section className="panel"><p>{[c.phone, c.email, c.address].filter(Boolean).join(' · ') || 'No contact details'}</p>{c.notes && <p className="muted">{c.notes}</p>}</section>
        <div className="grid">
          {section('Enquiries', c.history.enquiries, [{ label: 'Date', render: (r) => day(r.created_at) }, { label: 'Car', key: 'vehicle' }, { label: 'Message', key: 'message' }])}
          {section('Test drives', c.history.test_drives, [{ label: 'When', render: (r) => dateTime(r.starts_at) }, { label: 'Car', key: 'vehicle' }, { label: 'Status', render: (r) => <Tag value={r.status} /> }])}
          {section('Deals', c.history.deals, [{ label: 'Car', key: 'vehicle' }, { label: 'Price', render: (r) => money(r.price) }, { label: 'Status', render: (r) => <Tag value={r.status} /> }])}
          {section('Payments', c.history.payments, [{ label: 'Date', render: (r) => day(r.paid_at) }, { label: 'Invoice', key: 'number' }, { label: 'Amount', render: (r) => `${money(r.amount)}${r.reversed_at ? ' (reversed)' : ''}` }])}
        </div>
        {editing && <FormModal title="Edit customer" fields={customerFields} initial={c} onClose={() => setEditing(false)}
          onSubmit={async (body) => { await api(`/customers/${id}`, { method: 'PUT', body }); success('Saved'); load.reload(); }} />}
      </>
    )}</Load>
  );
}

const STAGES = ['new', 'contacted', 'test_drive', 'negotiating', 'won', 'lost'];
export function Leads() {
  const { user } = useSession();
  const { success, failure } = useUI();
  const list = useList('/leads');
  const customers = useLoad('/customers/options');
  const vehicles = useLoad('/vehicles/options');
  const staff = useLoad('/staff');
  const [form, setForm] = useState(null);
  const fields = [
    { name: 'customer_id', label: 'Customer', type: 'select', numeric: true, required: true, options: customers.data || [] },
    { name: 'vehicle_id', label: 'Interested in', type: 'select', options: vehicles.data || [] },
    ...(user.role !== 'sales' ? [{ name: 'salesperson_id', label: 'Salesperson', type: 'select', options: (staff.data || []).map((s) => ({ id: s.id, label: s.name })) }] : []),
    { name: 'stage', label: 'Stage', type: 'select', options: STAGES, default: 'new', required: true },
    { name: 'source', label: 'Source', type: 'select', options: ['Walk-in', 'Website', 'Phone', 'Referral', 'Social media'], default: 'Walk-in', required: true },
    { name: 'follow_up_on', label: 'Follow up on', type: 'date' }, { name: 'notes', label: 'Notes', type: 'textarea' },
  ];
  const move = async (lead, stage) => {
    try { await api(`/leads/${lead.id}`, { method: 'PUT', body: { stage } }); success('Stage updated'); list.load.reload(); }
    catch (e) { failure(e.message); }
  };
  return (
    <>
      <Head eyebrow="Pipeline" title="Leads"><button className="primary" onClick={() => setForm({})}>Add lead</button></Head>
      <div className="toolbar"><Search list={list} /><Filter list={list} name="stage" label="Stage" options={STAGES} /></div>
      <Load load={list.load}>{(data) => (
        <><Table empty="No leads found." rows={data.rows} columns={[
          { label: 'Customer', render: (r) => <><Link to={`/customers/${r.customer_id}`}>{r.customer}</Link><br /><span className="muted small">{r.phone}</span></> },
          { label: 'Interested in', key: 'vehicle' }, { label: 'Source', key: 'source' }, { label: 'Salesperson', key: 'salesperson' },
          { label: 'Follow up', render: (r) => day(r.follow_up_on) },
          { label: 'Stage', render: (r) => <select aria-label={`Stage for ${r.customer}`} value={r.stage} onChange={(e) => move(r, e.target.value)}>{STAGES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select> },
          { label: 'Actions', render: (r) => <button className="link" onClick={() => setForm(r)}>Edit</button> },
        ]} /><Pager data={data} list={list} /></>
      )}</Load>
      {form && <FormModal title={form.id ? 'Edit lead' : 'Add lead'} fields={fields} initial={form} onClose={() => setForm(null)}
        onSubmit={async (body) => { await api(form.id ? `/leads/${form.id}` : '/leads', { method: form.id ? 'PUT' : 'POST', body }); success('Lead saved'); list.load.reload(); }} />}
    </>
  );
}

export function TestDrives() {
  const { user } = useSession();
  const { success, failure, ask } = useUI();
  const list = useList('/test-drives');
  const customers = useLoad('/customers/options');
  const vehicles = useLoad('/vehicles/options');
  const staff = useLoad('/staff');
  const [form, setForm] = useState(null);
  const when = { name: 'starts_at', label: 'Date and time (Lagos, 1 hour)', type: 'datetime-local', required: true };
  const fields = [
    { name: 'customer_id', label: 'Customer', type: 'select', numeric: true, required: true, options: customers.data || [] },
    { name: 'vehicle_id', label: 'Car', type: 'select', numeric: true, required: true, options: (vehicles.data || []).filter((v) => v.status !== 'sold') },
    { name: 'salesperson_id', label: 'Salesperson', type: 'select', numeric: true, required: true, default: user.id, options: (staff.data || []).map((s) => ({ id: s.id, label: s.name })) },
    when, { name: 'notes', label: 'Notes', type: 'textarea' },
  ];
  const set = async (t, status) => {
    await api(`/test-drives/${t.id}`, { method: 'PUT', body: { status } });
    list.load.reload();
  };
  return (
    <>
      <Head eyebrow="Diary" title="Test drives"><button className="primary" onClick={() => setForm({})}>Book test drive</button></Head>
      <div className="toolbar"><Search list={list} /></div>
      <Load load={list.load}>{(data) => (
        <><Table empty="No test drives yet." rows={data.rows} columns={[
          { label: 'When', render: (r) => dateTime(r.starts_at) }, { label: 'Customer', key: 'customer' }, { label: 'Car', key: 'vehicle' }, { label: 'Salesperson', key: 'salesperson' },
          { label: 'Status', render: (r) => <Tag value={r.status} /> },
          { label: 'Actions', render: (r) => r.status === 'booked' ? (
            <span className="row">
              <button className="link" onClick={() => setForm(r)}>Reschedule</button>
              <button className="link" onClick={() => set(r, 'completed').then(() => success('Marked completed'), (e) => failure(e.message))}>Complete</button>
              <button className="link" onClick={() => ask(`Cancel the test drive for ${r.customer}?`, () => set(r, 'cancelled'), 'Test drive cancelled')}>Cancel</button>
            </span>
          ) : '-' },
        ]} /><Pager data={data} list={list} /></>
      )}</Load>
      {form && <FormModal title={form.id ? 'Reschedule test drive' : 'Book test drive'} fields={form.id ? [when] : fields} onClose={() => setForm(null)}
        onSubmit={async (body) => { await api(form.id ? `/test-drives/${form.id}` : '/test-drives', { method: form.id ? 'PUT' : 'POST', body }); success('Saved'); list.load.reload(); }} />}
    </>
  );
}
