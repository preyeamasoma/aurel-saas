import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useLoad } from '../lib/api.js';
import { useSession } from '../App.jsx';
import { Emblem, Load } from '../components/ui.jsx';

function AuthForm({ title, fields, submit, onSubmit, children }) {
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function send(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { setMessage((await onSubmit(Object.fromEntries(new FormData(e.target)))) || ''); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <div className="auth">
      <div className="auth-art">
        <svg viewBox="0 0 600 300" preserveAspectRatio="none" aria-hidden="true">
          <path className="draw" pathLength="1" stroke="#c9a45c" d="M0 230 C60 200 90 120 150 140 S250 240 310 170 S420 60 480 110 S570 90 600 40" />
          <path className="draw" pathLength="1" stroke="#5b8def" style={{ animationDelay: '0.9s' }} d="M0 270 C70 250 110 210 170 225 S260 150 330 190 S430 160 500 175 S580 140 600 120" />
        </svg>
        <div><p className="eyebrow">Dealership manager</p><h1>Every car, client and naira in one place.</h1></div>
      </div>
      <div className="auth-form">
        <form className="form" onSubmit={send}>
          <div style={{ color: 'var(--accent)' }}><Emblem size={44} /></div>
          <h1>{title}</h1>
          {fields.map(([name, label, type = 'text', auto]) => <label key={name}>{label}<input name={name} type={type} autoComplete={auto} required minLength={type === 'password' && auto === 'new-password' ? 8 : undefined} /></label>)}
          {error && <p className="error" role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : submit}</button>
          {children}
        </form>
      </div>
    </div>
  );
}

// once the session loads, the app moves signed-in users to the dashboard
const useEnter = () => useSession().refresh;

export function Login() {
  const enter = useEnter();
  return (
    <AuthForm title="Sign in" submit="Sign in" fields={[['email', 'Email', 'email', 'username'], ['password', 'Password', 'password', 'current-password']]}
      onSubmit={async (body) => { await api('/auth/login', { method: 'POST', body }); await enter(); }}>
      <p><Link to="/forgot">Forgot password?</Link></p><p>New dealership? <Link to="/signup">Create an account</Link></p>
    </AuthForm>
  );
}
export function Signup() {
  const enter = useEnter();
  return (
    <AuthForm title="Create your dealership" submit="Create account" fields={[['dealership', 'Dealership name'], ['name', 'Your name', 'text', 'name'], ['email', 'Email', 'email', 'username'], ['password', 'Password (8+ characters)', 'password', 'new-password']]}
      onSubmit={async (body) => { await api('/auth/signup', { method: 'POST', body }); await enter(); }}>
      <p><Link to="/login">I already have an account</Link></p>
    </AuthForm>
  );
}
export function Forgot() {
  return (
    <AuthForm title="Reset password" submit="Get reset link" fields={[['email', 'Email', 'email', 'username']]}
      onSubmit={async (body) => (await api('/auth/forgot', { method: 'POST', body })).message}>
      <p className="muted small">On your own computer the link is printed in the server window.</p><p><Link to="/login">Back to sign in</Link></p>
    </AuthForm>
  );
}
export function Reset() {
  const { token } = useParams();
  return (
    <AuthForm title="Choose a new password" submit="Save password" fields={[['password', 'New password (8+ characters)', 'password', 'new-password']]}
      onSubmit={async ({ password }) => { await api('/auth/reset', { method: 'POST', body: { token, password } }); return 'Password changed. You can sign in now.'; }}>
      <p><Link to="/login">Sign in</Link></p>
    </AuthForm>
  );
}
export function AcceptInvite() {
  const { token } = useParams();
  const enter = useEnter();
  const invite = useLoad(`/auth/invite/${encodeURIComponent(token)}`);
  return (
    <Load load={invite}>{(i) => (
      <AuthForm title={`Join ${i.dealership}`} submit="Join team" fields={[['name', 'Your name', 'text', 'name'], ['password', 'Password (8+ characters)', 'password', 'new-password']]}
        onSubmit={async (body) => { await api('/auth/accept', { method: 'POST', body: { ...body, token } }); await enter(); }}>
        <p className="muted">{i.email} · {i.role}</p>
      </AuthForm>
    )}</Load>
  );
}
