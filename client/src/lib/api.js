import { useCallback, useEffect, useState } from 'react';

let token = null;
async function csrf() {
  token ||= (await (await fetch('/api/auth/csrf')).json()).token;
  return token;
}

export async function api(path, { method = 'GET', body, file } = {}, retry = true) {
  const headers = {};
  let payload;
  if (file) { payload = new FormData(); payload.append('file', file); }
  else if (body) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  if (method !== 'GET') headers['x-csrf-token'] = await csrf();
  let res;
  try { res = await fetch(`/api${path}`, { method, headers, body: payload }); }
  catch { throw new Error('Cannot reach the server. Check your connection.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && retry && /session expired/i.test(data.error || '')) {
    token = null;
    return api(path, { method, body, file }, false);
  }
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/me' && path !== '/auth/login') window.location.assign('/login');
    throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { data, status: res.status });
  }
  return data;
}

export function useLoad(path) {
  const [state, setState] = useState({ loading: Boolean(path) });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setState((s) => (s.path === path ? { ...s, error: null } : { loading: true }));
    api(path).then((data) => live && setState({ data, path }), (e) => live && setState({ error: e.message, path }));
    return () => { live = false; };
  }, [path, version]);
  return { ...state, reload: useCallback(() => setVersion((v) => v + 1), []) };
}
