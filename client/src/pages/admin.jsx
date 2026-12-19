import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useLoad } from '../lib/api.js';
import { money, day, dateTime } from '../lib/format.js';
import { useSession } from '../App.jsx';
import { Head, Load, Table, Tag, Empty, Pager, Search, FormModal, useList, useUI } from '../components/ui.jsx';

export function Notifications() {
  const { success, failure } = useUI();
  const load = useLoad('/notifications');
  const readAll = () => api('/notifications/read', { method: 'POST' }).then(() => { success('All marked as read'); load.reload(); }, (e) => failure(e.message));
  return (
    <>
      <Head eyebrow="Alerts" title="Notifications"><button onClick={readAll}>Mark all as read</button></Head>
      <Load load={load}>{(items) => items.length === 0 ? <Empty>Nothing needs your attention.</Empty> : items.map((n) => (
        <section className="panel" key={n.key}>
          <div className="row" style={{ justifyContent: 'space-between' }}><Link to={n.link}>{n.title}</Link>{!n.read && <Tag value="new" />}</div>
          <span className="muted small">{n.key.startsWith('drive-') ? dateTime(n.detail) : n.detail}</span>
        </section>
      ))}</Load>
    </>
  );
}

export function Audit() {
  const list = useList('/audit', 50);
  return (
    <>
      <Head eyebrow="History" title="Audit log" />
      <div className="toolbar"><Search list={list} /></div>
      <Load load={list.load}>{(data) => (
        <><Table rows={data.rows} columns={[{ label: 'When', render: (r) => dateTime(r.created_at) }, { label: 'Who', render: (r) => r.user_name || 'System' }, { label: 'Action', key: 'action' }, { label: 'Record', render: (r) => `${r.entity} #${r.entity_id}` }, { label: 'Detail', key: 'detail' }]} /><Pager data={data} list={list} /></>
      )}</Load>
    </>
  );
}

export function Team() {
  const { success, ask } = useUI();
  const load = useLoad('/users');
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState('');
  const roles = ['manager', 'sales', 'accountant'];
  const change = (u, body, message) => ask(message, async () => { await api(`/users/${u.id}`, { method: 'PUT', body }); load.reload(); }, 'Team updated');
  return (
    <>
      <Head eyebrow="Access" title="Team"><button className="primary" onClick={() => setInviting(true)}>Invite member</button></Head>
      {link && <section className="panel"><p>Send this single-use link. It expires in 72 hours.</p><input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} /></section>}
      <Load load={load}>{(d) => (
        <>
          <Table rows={d.users} columns={[
            { label: 'Name', key: 'name' }, { label: 'Email', key: 'email' },
            { label: 'Role', render: (u) => u.role === 'owner' ? 'owner' : <select aria-label={`Role of ${u.name}`} value={u.role} onChange={(e) => change(u, { role: e.target.value }, `Change ${u.name} to ${e.target.value}?`)}>{roles.map((r) => <option key={r}>{r}</option>)}</select> },
            { label: 'Status', render: (u) => <Tag value={u.active ? 'active' : 'cancelled'} /> },
            { label: 'Actions', render: (u) => u.role === 'owner' ? '-' : <button className="link" onClick={() => change(u, { active: !u.active }, u.active ? `Deactivate ${u.name}? They will be signed out.` : `Reactivate ${u.name}?`)}>{u.active ? 'Deactivate' : 'Reactivate'}</button> },
          ]} />
          <section className="panel" style={{ marginTop: '1.25rem' }}>
            <h2>Open invites</h2>
            <Table empty="No open invites." rows={d.invites} columns={[{ label: 'Email', key: 'email' }, { label: 'Role', key: 'role' }, { label: 'Expires', render: (i) => dateTime(i.expires_at) },
              { label: 'Actions', render: (i) => <button className="link" onClick={() => ask(`Cancel the invite for ${i.email}?`, async () => { await api(`/invites/${i.id}`, { method: 'DELETE' }); load.reload(); }, 'Invite cancelled')}>Cancel invite</button> }]} />
          </section>
        </>
      )}</Load>
      {inviting && <FormModal title="Invite a team member" submit="Create invite" onClose={() => setInviting(false)} fields={[{ name: 'email', label: 'Email', type: 'email', required: true }, { name: 'role', label: 'Role', type: 'select', options: roles, required: true }]}
        onSubmit={async (body) => { const r = await api('/invites', { method: 'POST', body }); setLink(r.link || ''); success('Invite created'); load.reload(); }} />}
    </>
  );
}

export function Settings() {
  const { refresh, dealership } = useSession();
  const { success, failure } = useUI();
  const load = useLoad('/settings');
  const [editing, setEditing] = useState(false);
  const saved = () => { success('Settings saved'); load.reload(); refresh(); };
  const logo = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { await api('/settings/logo', { method: 'POST', file }); saved(); } catch (err) { failure(err.message); }
  };
  return (
    <Load load={load}>{(s) => (
      <>
        <Head eyebrow="Dealership" title="Settings"><button className="primary" onClick={() => setEditing(true)}>Edit</button></Head>
        <section className="panel">
          <Table rows={[['Name', s.name], ['Address', s.address], ['Phone', s.phone], ['Email', s.email], ['Currency', s.currency], ['Tax rate', `${s.tax_bp / 100}%`], ['Invoice prefix', s.invoice_prefix], ['Showroom page', `/showroom/${dealership.slug}`]].map(([k, v], i) => ({ id: i, k, v }))}
            columns={[{ label: 'Setting', key: 'k' }, { label: 'Value', key: 'v' }]} />
          {s.logo_file_id && <img src={`/api/settings/logo?v=${s.logo_file_id}`} alt="Dealership logo" style={{ maxWidth: 160, margin: '1rem 0', display: 'block' }} />}
          <label style={{ marginTop: '1rem' }}>Upload logo (shown on your public showroom)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={logo} /></label>
          <p className="muted small">Changing the currency changes the symbol only. It does not convert amounts.</p>
        </section>
        {editing && <FormModal title="Edit settings" initial={{ ...s, tax_percent: s.tax_bp / 100 }} onClose={() => setEditing(false)} fields={[
          { name: 'name', label: 'Name', required: true }, { name: 'address', label: 'Address' }, { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email', type: 'email' },
          { name: 'currency', label: 'Currency', type: 'select', options: ['NGN', 'USD', 'GHS', 'ZAR', 'KES'], required: true },
          { name: 'tax_percent', label: 'Tax rate (%)', required: true }, { name: 'invoice_prefix', label: 'Invoice prefix', required: true },
        ]} onSubmit={async ({ tax_percent, ...body }) => { await api('/settings', { method: 'PUT', body: { ...body, tax_bp: Math.round(Number(tax_percent) * 100) } }); saved(); }} />}
      </>
    )}</Load>
  );
}

export function Billing() {
  const { success, failure, ask } = useUI();
  const { refresh } = useSession();
  const load = useLoad('/billing');
  const upgrade = () => api('/billing/upgrade', { method: 'POST' }).then((r) => window.location.assign(r.url), (e) => failure(e.message));
  return (
    <>
      <Head eyebrow="Subscription" title="Billing"><button onClick={() => { load.reload(); refresh(); success('Refreshed'); }}>Refresh</button></Head>
      <Load load={load}>{(b) => (
        <>
          <div className="grid">{Object.entries(b.plans).map(([key, p]) => (
            <section className="panel" key={key}>
              <h2>{p.name} {b.plan === key && <Tag value="active" />}</h2>
              <p className="price">{p.price ? `${money(p.price)} a month` : 'No charge'}</p>
              <p>{p.users ? `Up to ${p.users} users` : 'Unlimited users'}<br />{p.vehicles ? `Up to ${p.vehicles} cars in stock` : 'Unlimited cars'}</p>
              {key === 'pro' && b.plan === 'free' && <><button className="primary" disabled={!b.configured} onClick={upgrade}>Upgrade with Paystack (test)</button>{!b.configured && <p className="muted small">Online upgrade is off until a Paystack test key and plan code are added to the server settings. See the README.</p>}</>}
              {key === 'pro' && b.plan === 'pro' && b.subscription && <button className="danger" onClick={() => ask('Cancel Pro and return to Free?', async () => { await api('/billing/cancel', { method: 'POST' }); load.reload(); refresh(); }, 'Subscription cancelled')}>Cancel subscription</button>}
            </section>
          ))}</div>
          <p>Using {b.usage.users} users and {b.usage.vehicles} cars in stock.{b.subscription && ` Paid until ${day(b.subscription.renews_until)}.`}</p>
        </>
      )}</Load>
    </>
  );
}

export function Profile() {
  const { user, refresh } = useSession();
  const { success } = useUI();
  const [form, setForm] = useState('');
  return (
    <>
      <Head eyebrow="Account" title="My profile" />
      <section className="panel">
        <h2>{user.name}</h2><p>{user.email} · {user.role}</p>
        <div className="row"><button onClick={() => setForm('name')}>Change name</button><button onClick={() => setForm('password')}>Change password</button></div>
      </section>
      {form === 'name' && <FormModal title="Change name" initial={user} fields={[{ name: 'name', label: 'Name', required: true }]} onClose={() => setForm('')}
        onSubmit={async (body) => { await api('/auth/me', { method: 'PUT', body }); success('Name changed'); refresh(); }} />}
      {form === 'password' && <FormModal title="Change password" fields={[{ name: 'current', label: 'Current password', type: 'password', required: true }, { name: 'password', label: 'New password (8+ characters)', type: 'password', required: true }]} onClose={() => setForm('')}
        onSubmit={async (body) => { await api('/auth/password', { method: 'POST', body }); success('Password changed. Other devices were signed out.'); }} />}
    </>
  );
}
