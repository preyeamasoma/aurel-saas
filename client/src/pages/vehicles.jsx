import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, useLoad } from '../lib/api.js';
import { money, day, today } from '../lib/format.js';
import { useSession } from '../App.jsx';
import { Head, Load, Table, Tag, Empty, Pager, Search, Filter, FormModal, CarPhoto, useList, useUI } from '../components/ui.jsx';

const canEdit = (role) => role === 'owner' || role === 'manager';
const photo = (v) => v.photo_id && `/api/vehicles/${v.id}/photos/${v.photo_id}`;
const fields = (v) => [
  { name: 'make', label: 'Make', required: true }, { name: 'model', label: 'Model', required: true },
  { name: 'year', label: 'Year', type: 'number', required: true }, { name: 'vin', label: 'VIN', required: true },
  { name: 'colour', label: 'Colour' }, { name: 'mileage', label: 'Mileage (km)', type: 'number' },
  { name: 'fuel', label: 'Fuel', type: 'select', options: ['Petrol', 'Diesel', 'Hybrid', 'Electric'], default: 'Petrol' },
  { name: 'transmission', label: 'Transmission', type: 'select', options: ['Automatic', 'Manual'], default: 'Automatic' },
  { name: 'condition', label: 'Condition', type: 'select', options: ['New', 'Used', 'Certified'], default: 'Used' },
  { name: 'purchase_cost', label: 'Purchase cost', type: 'money', required: true }, { name: 'asking_price', label: 'Asking price', type: 'money', required: true },
  { name: 'acquired_on', label: 'Date bought', type: 'date', required: true, default: today() },
  ...(!v || ['available', 'in_repair'].includes(v.status) ? [{ name: 'status', label: 'Status', type: 'select', options: ['available', 'in_repair'], default: 'available' }] : []),
  { name: 'description', label: 'Public description', type: 'textarea' }, { name: 'notes', label: 'Internal notes', type: 'textarea' },
];

export function Vehicles() {
  const { user } = useSession();
  const { success } = useUI();
  const go = useNavigate();
  const list = useList('/vehicles', 24);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Head eyebrow="Inventory" title="Vehicles">{canEdit(user.role) && <button className="primary" onClick={() => setAdding(true)}>Add vehicle</button>}</Head>
      <div className="toolbar">
        <Search list={list} label="Search make, model, VIN" />
        <Filter list={list} name="status" label="Status" options={['available', 'reserved', 'sold', 'in_repair']} />
        <Filter list={list} name="fuel" label="Fuel" options={['Petrol', 'Diesel', 'Hybrid', 'Electric']} />
        <label>Sort<select value={list.query.sort || 'newest'} onChange={(e) => list.set({ sort: e.target.value })}>
          <option value="newest">Newest</option><option value="price_high">Price: high first</option><option value="price_low">Price: low first</option><option value="year">Model year</option><option value="days">Longest in stock</option>
        </select></label>
      </div>
      <Load load={list.load}>{(data) => (
        <>
          {data.rows.length === 0 ? <Empty>No vehicles match.</Empty> : (
            <div className="cards">{data.rows.map((v) => (
              <Link key={v.id} to={`/vehicles/${v.id}`} className="car">
                <CarPhoto src={photo(v)} alt={`${v.make} ${v.model}`} />
                <div>
                  <p className="eyebrow">{v.make} · {v.year}</p><h3>{v.model}</h3>
                  <span className="price">{money(v.asking_price)}</span>
                  <span className="muted small">{v.mileage.toLocaleString()} km · {v.days_in_stock} days{v.profit != null && ` · profit ${money(v.profit)}`}</span>
                  <span><Tag value={v.status} /></span>
                </div>
              </Link>
            ))}</div>
          )}
          <Pager data={data} list={list} />
        </>
      )}</Load>
      {adding && <FormModal title="Add vehicle" fields={fields()} onClose={() => setAdding(false)}
        onSubmit={async (body) => { const v = await api('/vehicles', { method: 'POST', body }); success('Vehicle added. You can upload photos now.'); go(`/vehicles/${v.id}`); }} />}
    </>
  );
}

export function VehicleDetail() {
  const { id } = useParams();
  const { user } = useSession();
  const { success, failure, ask } = useUI();
  const go = useNavigate();
  const load = useLoad(`/vehicles/${id}`);
  const [editing, setEditing] = useState(false);
  const upload = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { await api(`/vehicles/${id}/photos`, { method: 'POST', file }); success('Photo added'); load.reload(); }
    catch (err) { failure(err.message); }
  };
  return (
    <Load load={load}>{(v) => (
      <>
        <Head eyebrow={`${v.make} · ${v.year}`} title={v.model}>
          <Link className="btn" to="/vehicles">All vehicles</Link>
          {canEdit(user.role) && <><button className="primary" onClick={() => setEditing(true)}>Edit</button>
            <button className="danger" onClick={() => ask(`Delete ${v.make} ${v.model}? This cannot be undone.`, async () => { await api(`/vehicles/${id}`, { method: 'DELETE' }); go('/vehicles'); }, 'Vehicle deleted')}>Delete</button></>}
        </Head>
        <div className="grid">
          <section className="panel">
            {v.photos.length === 0 ? <CarPhoto /> : v.photos.map((p) => (
              <figure key={p.id} style={{ margin: '0 0 1rem' }}>
                <img className="photo" src={`/api/vehicles/${v.id}/photos/${p.file_id}`} alt={`${v.make} ${v.model}`} />
                {canEdit(user.role) && <button className="link" onClick={() => ask('Remove this photo?', async () => { await api(`/vehicles/${id}/photos/${p.id}`, { method: 'DELETE' }); load.reload(); }, 'Photo removed')}>Remove photo</button>}
              </figure>
            ))}
            {canEdit(user.role) && <label>Add photo (JPG, PNG or WEBP, under 3 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} /></label>}
          </section>
          <section className="panel">
            <Table rows={[
              ['Status', <Tag value={v.status} />], ['Asking price', money(v.asking_price)], ['VIN', v.vin], ['Colour', v.colour || '-'], ['Mileage', `${v.mileage.toLocaleString()} km`],
              ['Fuel', v.fuel], ['Transmission', v.transmission], ['Condition', v.condition], ['Date bought', day(v.acquired_on)], ['Days in stock', v.days_in_stock],
              ...(v.purchase_cost !== undefined ? [['Purchase cost', money(v.purchase_cost)], ['Other costs', money(v.extra_costs)], ['Profit', v.profit == null ? 'Not sold yet' : money(v.profit)]] : []),
              ['Notes', v.notes || '-'],
            ].map(([k, val], i) => ({ id: i, k, val }))} columns={[{ label: 'Detail', key: 'k' }, { label: 'Value', render: (r) => r.val }]} />
          </section>
        </div>
        {v.costs && (
          <section className="panel" style={{ marginTop: '1.25rem' }}>
            <h2>Costs for this car</h2>
            <Table empty="No costs recorded." rows={v.costs} columns={[{ label: 'Date', render: (r) => day(r.spent_on) }, { label: 'Category', key: 'category' }, { label: 'Vendor', key: 'vendor' }, { label: 'Amount', render: (r) => money(r.amount) }]} />
            <p className="small muted">Add repairs, shipping or clearing under <Link to="/expenses">Expenses</Link> and pick this car.</p>
          </section>
        )}
        {editing && <FormModal title="Edit vehicle" fields={fields(v)} initial={v} onClose={() => setEditing(false)}
          onSubmit={async (body) => { await api(`/vehicles/${id}`, { method: 'PUT', body }); success('Saved'); load.reload(); }} />}
      </>
    )}</Load>
  );
}
