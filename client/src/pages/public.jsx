import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useLoad } from '../lib/api.js';
import { money, setCurrency } from '../lib/format.js';
import { Load, Empty, CarPhoto, Emblem } from '../components/ui.jsx';

const file = (slug, id) => id && `/api/public/${slug}/files/${id}`;

function Enquiry({ slug, vehicleId }) {
  const [state, setState] = useState({});
  async function send(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    setState({ busy: true });
    try { await api(`/public/${slug}/enquiries`, { method: 'POST', body: { ...body, vehicle_id: vehicleId || null } }); setState({ done: true }); }
    catch (err) { setState({ error: err.message }); }
  }
  if (state.done) return <section className="panel" role="status"><h2>Thank you</h2><p>Your enquiry has been sent. We will contact you soon.</p></section>;
  return (
    <section className="panel">
      <h2>Make an enquiry</h2>
      <form className="form" onSubmit={send}>
        <div className="fields">
          <label>Your name *<input name="name" required autoComplete="name" /></label>
          <label>Phone<input name="phone" type="tel" autoComplete="tel" /></label>
          <label>Email<input name="email" type="email" autoComplete="email" /></label>
          <label className="wide">Message *<textarea name="message" required /></label>
        </div>
        <label className="hp" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <button className="primary" disabled={state.busy}>Send enquiry</button>
      </form>
    </section>
  );
}

export function Showroom() {
  const { slug } = useParams();
  const load = useLoad(`/public/${encodeURIComponent(slug)}`);
  return (
    <div className="public">
      <Load load={load}>{({ dealership: d, vehicles }) => {
        setCurrency(d.currency);
        return (
          <>
            <header className="hero">
              {d.logo_file_id ? <img src={file(slug, d.logo_file_id)} alt="" style={{ maxHeight: 60 }} /> : <Emblem size={48} />}
              <h1>{d.name}</h1><p>{[d.address, d.phone, d.email].filter(Boolean).join(' · ')}</p>
            </header>
            {vehicles.length === 0 ? <Empty>No cars are available right now.</Empty> : (
              <div className="cards">{vehicles.map((v) => (
                <Link className="car" key={v.id} to={`/showroom/${slug}/${v.id}`}>
                  <CarPhoto src={file(slug, v.photo_id)} alt={`${v.make} ${v.model}`} />
                  <div><p className="eyebrow">{v.make} · {v.year}</p><h3>{v.model}</h3><span className="price">{money(v.asking_price)}</span><span className="muted small">{v.mileage.toLocaleString()} km · {v.fuel}</span></div>
                </Link>
              ))}</div>
            )}
            <div style={{ marginTop: '2rem' }}><Enquiry slug={slug} /></div>
          </>
        );
      }}</Load>
    </div>
  );
}

export function ShowroomCar() {
  const { slug, id } = useParams();
  const load = useLoad(`/public/${encodeURIComponent(slug)}/vehicles/${encodeURIComponent(id)}`);
  return (
    <div className="public">
      <p><Link to={`/showroom/${slug}`}>← All available cars</Link></p>
      <Load load={load}>{({ dealership: d, vehicle: v }) => {
        setCurrency(d.currency);
        return (
          <>
            <p className="eyebrow">{v.make} · {v.year}</p><h1>{v.model}</h1><p className="price">{money(v.asking_price)}</p>
            <div className="grid">
              <div>{v.photos.length ? v.photos.map((p) => <img className="photo" key={p} src={file(slug, p)} alt={`${v.make} ${v.model}`} />) : <CarPhoto />}</div>
              <section className="panel">
                <p>{v.description}</p>
                <p className="muted">{[v.colour, `${v.mileage.toLocaleString()} km`, v.fuel, v.transmission, v.condition].filter(Boolean).join(' · ')}</p>
              </section>
            </div>
            <div style={{ marginTop: '1.5rem' }}><Enquiry slug={slug} vehicleId={v.id} /></div>
          </>
        );
      }}</Load>
    </div>
  );
}

export const Paid = () => <div className="state"><h1>Thank you</h1><p>Paystack is confirming your payment. The dealership will see it once confirmed.</p></div>;
