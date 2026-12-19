import { useEffect, useMemo, useRef, useState } from 'react';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { ArcElement, BarElement, CategoryScale, Chart, Filler, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { compactMoney, money } from '../lib/format.js';

Chart.register(ArcElement, BarElement, CategoryScale, LinearScale, LineElement, PointElement, Filler, Tooltip);

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// charts read their colours when drawn, so they must redraw when the theme changes
export function useTheme() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(document.documentElement.dataset.theme));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

const alpha = (hex, a) => {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return `rgba(${parseInt(v.slice(0, 2), 16)},${parseInt(v.slice(2, 4), 16)},${parseInt(v.slice(4, 6), 16)},${a})`;
};
const gradient = (ctx, color) => {
  const { chart } = ctx;
  if (!chart.chartArea) return 'transparent';
  const g = chart.ctx.createLinearGradient(0, chart.chartArea.top, 0, chart.chartArea.bottom);
  g.addColorStop(0, alpha(color, 0.34));
  g.addColorStop(1, alpha(color, 0));
  return g;
};
const motion = () => (reducedMotion() ? false : { duration: 1200, easing: 'easeOutQuart' });

function look(theme) {
  return { muted: css('--muted'), grid: css('--line'), tip: css('--raised'), border: css('--line-strong'), ink: css('--text'), panel: css('--panel'), ui: css('--ui'), key: theme };
}
const tooltip = (c, extra = {}) => ({
  backgroundColor: c.tip, borderColor: c.border, borderWidth: 1, titleColor: c.ink, bodyColor: c.muted, padding: 12, cornerRadius: 10, boxPadding: 5,
  usePointStyle: true, titleFont: { family: c.ui, weight: '600', size: 13 }, bodyFont: { family: c.ui, size: 12.5 }, ...extra,
});

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function Legend({ items, hidden = [], onToggle }) {
  return (
    <ul className="legend">
      {items.map((s, i) => (
        <li key={s.label}><button type="button" aria-pressed={!hidden.includes(i)} onClick={() => onToggle?.(i)}><span className="dot" style={{ '--dot': `var(${s.token})` }} />{s.label}</button></li>
      ))}
    </ul>
  );
}

// smooth filled lines, as in a modern monitoring dashboard
export function AreaChart({ labels, titles, series, asMoney = true, short }) {
  const theme = useTheme();
  const [hidden, setHidden] = useState([]);
  const c = useMemo(() => look(theme), [theme]);
  const colors = useMemo(() => series.map((s) => css(s.token)), [series, theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const crosshair = useMemo(() => ({
    id: 'crosshair',
    afterDatasetsDraw(chart) {
      const active = chart.tooltip?.getActiveElements?.();
      if (!active?.length) return;
      const { ctx, chartArea } = chart;
      ctx.save(); ctx.strokeStyle = c.border; ctx.setLineDash([4, 4]); ctx.beginPath();
      ctx.moveTo(active[0].element.x, chartArea.top); ctx.lineTo(active[0].element.x, chartArea.bottom); ctx.stroke(); ctx.restore();
    },
  }), [c]);
  const data = {
    labels,
    datasets: series.map((s, i) => ({
      label: s.label, data: s.data, borderColor: colors[i], borderWidth: 2.4, tension: 0.42, fill: true, hidden: hidden.includes(i),
      backgroundColor: (ctx) => gradient(ctx, colors[i]), pointRadius: 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBackgroundColor: colors[i], pointHoverBorderColor: c.panel,
    })),
  };
  const fmt = asMoney ? money : (v) => v;
  const options = {
    maintainAspectRatio: false, animation: motion(), interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: false }, tooltip: tooltip(c, { callbacks: { title: (items) => titles?.[items[0].dataIndex] || items[0].label, label: (i) => ` ${i.dataset.label}   ${fmt(i.raw)}` } }) },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { color: c.muted, maxRotation: 0, autoSkip: true, font: { family: c.ui, size: 12 } } },
      y: { grid: { color: c.grid, borderDash: [3, 5] }, border: { display: false }, ticks: { color: c.muted, maxTicksLimit: 5, padding: 8, font: { family: c.ui, size: 12 }, callback: (v) => (asMoney ? compactMoney(v) : v) } },
    },
  };
  const last = series.map((s) => `${s.label} ${fmt(s.data.at(-1) ?? 0)}`).join(', ');
  return (
    <>
      <div className={`chart-box ${short ? 'short' : ''}`}>
        <Line key={c.key} data={data} options={options} plugins={[crosshair]} role="img" aria-label={`Line chart over ${labels.length} months. Latest: ${last}`} />
      </div>
      <Legend items={series} hidden={hidden} onToggle={(i) => setHidden((h) => (h.includes(i) ? h.filter((x) => x !== i) : [...h, i]))} />
    </>
  );
}

export function BarsChart({ labels, values, label, asMoney, horizontal, token = '--p1', short }) {
  const theme = useTheme();
  const c = useMemo(() => look(theme), [theme]);
  const color = useMemo(() => css(token), [token, theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const fmt = asMoney ? money : (v) => v;
  const value = { grid: { color: c.grid, borderDash: [3, 5] }, border: { display: false }, ticks: { color: c.muted, precision: 0, maxTicksLimit: 5, font: { family: c.ui, size: 12 }, callback: (v) => (asMoney ? compactMoney(v) : v) } };
  const cat = { grid: { display: false }, border: { display: false }, ticks: { color: c.muted, font: { family: c.ui, size: 12 } } };
  const data = { labels, datasets: [{ label, data: values, backgroundColor: color, hoverBackgroundColor: css('--accent-strong'), borderRadius: 7, borderSkipped: false, maxBarThickness: 30 }] };
  const options = {
    maintainAspectRatio: false, animation: motion(), indexAxis: horizontal ? 'y' : 'x',
    plugins: { legend: { display: false }, tooltip: tooltip(c, { callbacks: { label: (i) => ` ${label}   ${fmt(i.raw)}` } }) },
    scales: { x: horizontal ? value : cat, y: horizontal ? cat : value },
  };
  return (
    <div className={`chart-box ${short ? 'short' : ''}`}>
      <Bar key={c.key} data={data} options={options} role="img" aria-label={`${label}: ${labels.map((l, i) => `${l} ${fmt(values[i])}`).join(', ')}`} />
    </div>
  );
}

export function DonutChart({ items, centre }) {
  const theme = useTheme();
  const c = useMemo(() => look(theme), [theme]);
  const colors = useMemo(() => items.map((_, i) => css(`--p${(i % 6) + 1}`)), [items, theme]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = items.reduce((s, i) => s + i.value, 0);
  const middle = useMemo(() => ({
    id: 'middle',
    afterDraw(chart) {
      const { ctx, chartArea: a } = chart;
      ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = c.ink; ctx.font = `650 28px ${c.ui}`; ctx.fillText(String(total), (a.left + a.right) / 2, (a.top + a.bottom) / 2 - 7);
      ctx.fillStyle = c.muted; ctx.font = `500 12px ${c.ui}`; ctx.fillText(centre, (a.left + a.right) / 2, (a.top + a.bottom) / 2 + 15); ctx.restore();
    },
  }), [c, total, centre]);
  const data = { labels: items.map((i) => i.label), datasets: [{ data: items.map((i) => i.value), backgroundColor: colors, borderWidth: 0, spacing: 3, borderRadius: 6, hoverOffset: 6 }] };
  const options = { maintainAspectRatio: false, cutout: '74%', animation: reducedMotion() ? false : { duration: 1100, easing: 'easeOutQuart', animateRotate: true }, plugins: { legend: { display: false }, tooltip: tooltip(c) } };
  return (
    <div className="donut-wrap">
      <div className="chart-box"><Doughnut key={c.key} data={data} options={options} plugins={[middle]} role="img" aria-label={items.map((i) => `${i.label} ${i.value}`).join(', ')} /></div>
      <ul className="donut-list">{items.map((i, n) => <li key={i.label}><span className="dot" style={{ '--dot': `var(--p${(n % 6) + 1})` }} />{i.label}<b>{i.value}</b></li>)}</ul>
    </div>
  );
}

export function CountUp({ value, format = String, duration = 1000 }) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reducedMotion()) { setShown(value); return undefined; }
    const start = performance.now();
    const a = from.current;
    let raf;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const v = a + (value - a) * (1 - (1 - p) ** 4);
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <><span aria-hidden="true">{format(Math.round(shown))}</span><span className="sr">{format(value)}</span></>;
}

export function Sparkline({ values, token = '--accent' }) {
  const peak = Math.max(...values.map((v) => Math.max(v, 0)), 1);
  const w = 5, gap = 2.5, n = values.length;
  return (
    <svg className="spark" viewBox={`0 0 ${n * (w + gap) - gap} 38`} preserveAspectRatio="none" aria-hidden="true" style={{ color: `var(${token})` }}>
      {values.map((v, i) => { const h = Math.max(2.5, (Math.max(v, 0) / peak) * 36); return <rect key={i} x={i * (w + gap)} y={38 - h} width={w} height={h} rx="1.4" style={{ '--i': i }} opacity={i === n - 1 ? 1 : 0.38} />; })}
    </svg>
  );
}

export function Delta({ values }) {
  const cur = values.at(-1) ?? 0;
  const prev = values.at(-2) ?? 0;
  if (!prev) return <span className="delta">{cur ? 'First sales this month' : 'No activity yet'}</span>;
  const pct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
  const Icon = pct > 0 ? ArrowUpRight : pct < 0 ? ArrowDownRight : Minus;
  return <span className={`delta ${pct > 0 ? 'up' : pct < 0 ? 'down' : ''}`}><Icon size={14} />{pct > 0 ? '+' : ''}{pct}% <span>this month vs last</span></span>;
}

export function Kpi({ i = 0, icon: Icon, label, value, format = String, trend, token }) {
  return (
    <div className="kpi reveal" style={{ '--i': i }}>
      <span className="kpi-label"><Icon size={16} />{label}</span>
      <div className="kpi-body">
        <div><strong><CountUp value={value} format={format} /></strong>{trend && <Delta values={trend} />}</div>
        {trend && <Sparkline values={trend} token={token} />}
      </div>
    </div>
  );
}
