import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useLoad } from '../lib/api.js';
import { money, day, today, toKobo, fromKobo, words } from '../lib/format.js';
import { useSession } from '../App.jsx';
import { Head, Load, Table, Tag, Pager, Search, Filter, FormModal, Modal, useList, useUI } from '../components/ui.jsx';

export function Deals() {
  const { user } = useSession();
  const { success, ask } = useUI();
  const list = useList('/deals');
  const customers = useLoad('/customers/options');
  const vehicles = useLoad('/vehicles/options');
  const staff = useLoad('/staff');
  const [form, setForm] = useState(null);
  const manager = ['owner', 'manager'].includes(user.role);
  const writer = user.role !== 'accountant';
  const trade = (name, label, type = 'text') => ({ name, label, type, required: true, show: (v) => Number(String(v.trade_in_value).replace(/,/g, '')) > 0 });
  const fields = [
    { name: 'customer_id', label: 'Customer', type: 'select', numeric: true, required: true, options: customers.data || [] },
    { name: 'vehicle_id', label: 'Car', type: 'select', numeric: true, required: true, options: (vehicles.data || []).filter((v) => v.status === 'available' || v.id === form?.vehicle_id), onPick: (id) => { const v = vehicles.data?.find((x) => x.id === Number(id)); return v ? { price: fromKobo(v.asking_price) } : {}; } },
    ...(manager ? [{ name: 'salesperson_id', label: 'Salesperson', type: 'select', numeric: true, required: true, default: user.id, options: (staff.data || []).map((s) => ({ id: s.id, label: s.name })) }] : []),
    { name: 'price', label: 'Price (before tax)', type: 'money', required: true }, { name: 'discount', label: 'Discount', type: 'money' },
    { name: 'deposit', label: 'Deposit requested', type: 'money' }, { name: 'trade_in_value', label: 'Trade-in value', type: 'money' },
    trade('t_make', 'Trade-in make'), trade('t_model', 'Trade-in model'), trade('t_year', 'Trade-in year', 'number'), trade('t_vin', 'Trade-in VIN'),
  ];
  const save = async (body) => {
    const { t_make, t_model, t_year, t_vin, ...rest } = body;
    rest.trade_in = rest.trade_in_value > 0 ? { make: t_make, model: t_model, year: t_year, vin: t_vin } : null;
    await api(form.id ? `/deals/${form.id}` : '/deals', { method: form.id ? 'PUT' : 'POST', body: rest });
    success('Deal saved');
    list.load.reload();
  };
  const act = (deal, action, message, done) => ask(message, async () => { await api(`/deals/${deal.id}/${action}`, { method: 'POST' }); list.load.reload(); vehicles.reload(); }, done);
  return (
    <>
      <Head eyebrow="Sales" title="Deals">{writer && <button className="primary" onClick={() => setForm({})}>New deal</button>}</Head>
      <div className="toolbar"><Search list={list} /></div>
      <Load load={list.load}>{(data) => (
        <><Table empty="No deals yet." rows={data.rows} columns={[
          { label: 'Deal', render: (r) => `#${r.id}` }, { label: 'Customer', key: 'customer' }, { label: 'Car', key: 'vehicle' }, { label: 'Salesperson', key: 'salesperson' },
          { label: 'Price', render: (r) => <>{money(r.price - r.discount)}{r.trade_in_value > 0 && <><br /><span className="muted small">trade-in {money(r.trade_in_value)}</span></>}</> },
          { label: 'Status', render: (r) => <Tag value={r.status} /> },
          { label: 'Actions', render: (r) => (
            <span className="row">
              {r.invoice_id && user.role !== 'sales' && <Link to={`/invoices/${r.invoice_id}`}>Invoice</Link>}
              {writer && r.status === 'draft' && <button className="link" onClick={() => setForm({ ...r, t_make: r.trade_in?.make, t_model: r.trade_in?.model, t_year: r.trade_in?.year, t_vin: r.trade_in?.vin })}>Edit</button>}
              {manager && r.status === 'draft' && <button className="link" onClick={() => act(r, 'reserve', 'Reserve this car and raise the invoice?', 'Car reserved')}>Reserve</button>}
              {manager && ['draft', 'reserved'].includes(r.status) && <button className="link" onClick={() => act(r, 'complete', 'Complete the sale? The car will be marked sold.', 'Sale completed')}>Complete</button>}
              {(manager && ['draft', 'reserved'].includes(r.status)) || (user.role === 'sales' && r.status === 'draft') ? <button className="link" onClick={() => act(r, 'cancel', 'Cancel this deal?', 'Deal cancelled')}>Cancel</button> : null}
            </span>
          ) },
        ]} /><Pager data={data} list={list} /></>
      )}</Load>
      {form && <FormModal title={form.id ? 'Edit draft deal' : 'New deal'} fields={fields} initial={form} onSubmit={save} onClose={() => setForm(null)} />}
    </>
  );
}

function InvoiceForm({ customers, onClose, onSaved }) {
  const [items, setItems] = useState([{ description: '', quantity: 1, price: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (i, patch) => setItems(items.map((x, j) => (i === j ? { ...x, ...patch } : x)));
  async function send(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const lines = items.map((i) => ({ description: i.description, quantity: Number(i.quantity), unit_price: toKobo(i.price) }));
    if (lines.some((l) => l.unit_price === null)) return setError('Enter each price as a number, for example 150000');
    setBusy(true);
    try { await api('/invoices', { method: 'POST', body: { customer_id: Number(f.get('customer')), due_on: f.get('due'), notes: f.get('notes'), items: lines } }); onSaved(); onClose(); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="New invoice" onClose={onClose}>
      <form className="form" onSubmit={send}>
        <label>Customer *<select name="customer" required defaultValue=""><option value="">Choose…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <label>Due date *<input name="due" type="date" required min={today()} /></label>
        {items.map((it, i) => (
          <div className="fields" key={i}>
            <label>Item *<input required value={it.description} onChange={(e) => set(i, { description: e.target.value })} /></label>
            <label>Quantity<input type="number" min="1" required value={it.quantity} onChange={(e) => set(i, { quantity: e.target.value })} /></label>
            <label>Unit price *<input inputMode="decimal" required value={it.price} onChange={(e) => set(i, { price: e.target.value })} /></label>
            {items.length > 1 && <button type="button" onClick={() => setItems(items.filter((_, j) => j !== i))}>Remove item</button>}
          </div>
        ))}
        <button type="button" onClick={() => setItems([...items, { description: '', quantity: 1, price: '' }])}>Add another item</button>
        <label>Notes<textarea name="notes" /></label>
        <p className="muted small">Tax is added by the server using your tax rate.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row"><button className="primary" disabled={busy}>Create draft</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}

export function Invoices() {
  const { success } = useUI();
  const list = useList('/invoices');
  const customers = useLoad('/customers/options');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Head eyebrow="Billing" title="Invoices"><button className="primary" onClick={() => setAdding(true)}>New invoice</button></Head>
      <div className="toolbar"><Search list={list} /><Filter list={list} name="state" label="State" options={['draft', 'sent', 'part_paid', 'paid', 'overdue', 'void']} /></div>
      <Load load={list.load}>{(data) => (
        <><Table empty="No invoices found." rows={data.rows} columns={[
          { label: 'Number', render: (r) => <Link to={`/invoices/${r.id}`}>{r.number}</Link> }, { label: 'Customer', key: 'customer_name' },
          { label: 'Due', render: (r) => day(r.due_on) }, { label: 'Total', render: (r) => money(r.amount_due) }, { label: 'Balance', render: (r) => money(r.balance) },
          { label: 'State', render: (r) => <Tag value={r.state} /> },
        ]} /><Pager data={data} list={list} /></>
      )}</Load>
      {adding && <InvoiceForm customers={customers.data || []} onClose={() => setAdding(false)} onSaved={() => { success('Draft invoice created'); list.load.reload(); }} />}
    </>
  );
}

function ReverseButton({ payment, onDone }) {
  const [open, setOpen] = useState(false);
  const { success } = useUI();
  if (payment.reversed_at) return <span className="muted small">Reversed: {payment.reversal_reason}</span>;
  return (
    <>
      <button className="link" onClick={() => setOpen(true)}>Reverse</button>
      {open && <FormModal title={`Reverse ${money(payment.amount)}?`} submit="Reverse payment" fields={[{ name: 'reason', label: 'Reason', required: true }]} onClose={() => setOpen(false)}
        onSubmit={async (body) => { await api(`/payments/${payment.id}/reverse`, { method: 'POST', body }); success('Payment reversed'); onDone(); }} />}
    </>
  );
}
const receipt = (p) => <a href={`/api/payments/${p.id}/receipt`}>Receipt PDF</a>;

export function InvoiceDetail() {
  const { id } = useParams();
  const { success, ask } = useUI();
  const load = useLoad(`/invoices/${id}`);
  const [form, setForm] = useState(null);
  const post = (action, message, done) => ask(message, async () => { await api(`/invoices/${id}/${action}`, { method: 'POST' }); load.reload(); }, done);
  return (
    <Load load={load}>{(inv) => (
      <>
        <Head eyebrow={inv.customer_name} title={inv.number}>
          <a className="btn" href={`/api/invoices/${id}/pdf`}>Download PDF</a>
          {inv.status === 'draft' && <button onClick={() => post('send', 'Mark this invoice as sent?', 'Marked as sent')}>Mark sent</button>}
          {inv.status !== 'void' && inv.balance > 0 && <><button className="primary" onClick={() => setForm('pay')}>Record payment</button><button onClick={() => setForm('online')}>Paystack link</button></>}
          {inv.status !== 'void' && <button className="danger" onClick={() => post('void', 'Void this invoice? It stays on record but no longer counts.', 'Invoice voided')}>Void</button>}
        </Head>
        <div className="stats">
          {[['Total due', money(inv.amount_due)], ['Paid', money(inv.paid)], ['Balance', money(inv.balance)], ['Due', day(inv.due_on)]].map(([k, v]) => <div key={k} className="stat"><span>{k}</span><strong>{v}</strong></div>)}
          <div className="stat"><span>State</span><strong><Tag value={inv.state} /></strong></div>
        </div>
        <section className="panel">
          <h2>Items</h2>
          <Table rows={inv.items} columns={[{ label: 'Description', key: 'description' }, { label: 'Qty', key: 'quantity' }, { label: 'Amount', render: (r) => money(r.quantity * r.unit_price) }]} />
          <p style={{ textAlign: 'right' }}>Subtotal {money(inv.subtotal)}<br />Tax ({inv.tax_bp / 100}%) {money(inv.tax)}{inv.trade_in_credit > 0 && <><br />Trade-in -{money(inv.trade_in_credit)}</>}</p>
        </section>
        <section className="panel">
          <h2>Payments</h2>
          <Table empty="No payments yet." rows={inv.payments} columns={[{ label: 'Date', render: (r) => day(r.paid_at) }, { label: 'Method', render: (r) => words(r.method) }, { label: 'Amount', render: (r) => money(r.amount) }, { label: 'Receipt', render: receipt }, { label: 'Reversal', render: (r) => <ReverseButton payment={r} onDone={load.reload} /> }]} />
        </section>
        {form === 'pay' && <FormModal title="Record payment" initial={{ amount: inv.balance }} onClose={() => setForm(null)} fields={[
          { name: 'amount', label: 'Amount', type: 'money', required: true },
          { name: 'method', label: 'Method', type: 'select', required: true, default: 'bank_transfer', options: ['cash', 'bank_transfer', 'card'] },
          { name: 'reference', label: 'Reference' },
        ]} onSubmit={async (body) => { await api('/payments', { method: 'POST', body: { ...body, invoice_id: inv.id } }); success('Payment recorded'); load.reload(); }} />}
        {form === 'online' && <FormModal title="Create Paystack link (test mode)" submit="Create link" initial={{ amount: inv.balance }} onClose={() => setForm(null)} fields={[
          { name: 'amount', label: 'Amount', type: 'money', required: true }, { name: 'email', label: 'Payer email', type: 'email', required: true },
        ]} onSubmit={async (body) => { const { url } = await api('/paystack/initialize', { method: 'POST', body: { ...body, invoice_id: inv.id } }); window.open(url, '_blank', 'noopener'); success(`Payment link: ${url}`); }} />}
      </>
    )}</Load>
  );
}

export function Payments() {
  const list = useList('/payments');
  return (
    <>
      <Head eyebrow="Money in" title="Payments" />
      <div className="toolbar"><Search list={list} /></div>
      <Load load={list.load}>{(data) => (
        <><Table empty="No payments yet. Open an invoice to record one." rows={data.rows} columns={[
          { label: 'Date', render: (r) => day(r.paid_at) }, { label: 'Invoice', render: (r) => <Link to={`/invoices/${r.invoice_id}`}>{r.number}</Link> }, { label: 'Customer', key: 'customer' },
          { label: 'Method', render: (r) => words(r.method) }, { label: 'Amount', render: (r) => money(r.amount) }, { label: 'Receipt', render: receipt },
          { label: 'Reversal', render: (r) => <ReverseButton payment={r} onDone={list.load.reload} /> },
        ]} /><Pager data={data} list={list} /></>
      )}</Load>
    </>
  );
}
