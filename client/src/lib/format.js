let currency = 'NGN';
export const setCurrency = (c) => { currency = c || 'NGN'; };
export const money = (kobo) => (kobo === null || kobo === undefined ? '-' : new Intl.NumberFormat('en-NG', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: kobo % 100 ? 2 : 0 }).format(kobo / 100));
// "1,250.50" -> 125050, without floating point rounding
export function toKobo(input) {
  const m = String(input).replace(/[,\s]/g, '').match(/^(\d{1,13})(\.\d{1,2})?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] || '.0').slice(1).padEnd(2, '0'));
}
export const fromKobo = (k) => (k === null || k === undefined ? '' : String(k / 100));
export const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
export const dateTime = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' });
export const words = (s) => String(s || '').replace(/_/g, ' ');
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const symbol = () => new Intl.NumberFormat('en-NG', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value || currency;
// short money for chart axes: ₦250m, ₦1.2bn
export function compactMoney(kobo) {
  const n = Math.abs(kobo) / 100;
  const trim = (x) => String(Number(x.toFixed(1)));
  const text = n >= 1e9 ? `${trim(n / 1e9)}bn` : n >= 1e6 ? `${trim(n / 1e6)}m` : n >= 1e3 ? `${trim(n / 1e3)}k` : String(Math.round(n));
  return `${kobo < 0 ? '-' : ''}${symbol()}${text}`;
}
export const monthShort = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'short' });
export const monthLong = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
