import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Banknote, Boxes, CalendarClock, Car, Clock, Hash, PiggyBank, TriangleAlert, User, UserRound, Users, Wallet } from 'lucide-react';
import { useLoad } from '../lib/api.js';
import { money, compactMoney, day, dateTime, today, words, monthShort, monthLong } from '../lib/format.js';
import { useSession } from '../App.jsx';
import { Head, Load, Table, Empty } from '../components/ui.jsx';
import { AreaChart, BarsChart, CountUp, DonutChart, Kpi, Segmented } from '../components/viz.jsx';

const Mini = ({ icon: Icon, label, value }) => <div className="stat"><span><Icon size={13} />{label}</span><strong>{value}</strong></div>;
const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Lagos' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const kpiMoney = (k) => (Math.abs(k) >= 1e8 ? compactMoney(k) : money(Math.round(k / 100) * 100));
function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading the dashboard">
      <div className="kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="kpi"><div className="skeleton" style={{ height: 96 }} /></div>)}</div>
      <div className="skeleton" style={{ height: 380, marginBottom: 20 }} />
    </div>
  );
}

export function Dashboard() {
  const { user } = useSession();
  const [range, setRange] = useState({ from: `${today().slice(0, 8)}01`, to: today() });
  const [months, setMonths] = useState(12);
  const load = useLoad(`/dashboard?from=${range.from}&to=${range.to}`);
  const showMoney = user.role !== 'sales';
  const trend = useLoad(showMoney ? '/analytics?months=12' : null);
  const input = (k, label) => <label>{label}<input type="date" value={range[k]} onChange={(e) => e.target.value && setRange({ ...range, [k]: e.target.value })} /></label>;
  const first = user.name.split(' ')[0];

  return (
    <>
      <Head eyebrow={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' })} title={`${greeting()}, ${first}`}>{input('from', 'From')}{input('to', 'To')}</Head>
      {load.loading ? <DashboardSkeleton /> : (
        <Load load={load}>{(d) => {
          const m = trend.data?.monthly || [];
          const series = (k) => m.map((x) => x[k]);
          const slice = m.slice(-months);
          return (
            <>
              <div className="kpis">
                {showMoney ? (
                  <>
                    <Kpi i={0} icon={Banknote} label="Revenue received" value={d.revenue} format={kpiMoney} trend={m.length ? series('revenue') : null} token="--c-revenue" />
                    <Kpi i={1} icon={PiggyBank} label="Cash profit (after tax)" value={d.profit} format={kpiMoney} trend={m.length ? series('profit') : null} token="--c-profit" />
                    <Kpi i={2} icon={Car} label="Cars sold" value={d.sold} trend={m.length ? series('sales') : null} token="--c-expenses" />
                    {d.new_leads !== undefined
                      ? <Kpi i={3} icon={Users} label="New leads" value={d.new_leads} trend={m.length && m[0].leads !== undefined ? series('leads') : null} token="--p4" />
                      : <Kpi i={3} icon={Wallet} label="Unpaid balances" value={d.unpaid} format={kpiMoney} />}
                  </>
                ) : (
                  <>
                    <Kpi i={0} icon={Boxes} label="Cars in stock" value={d.in_stock} />
                    <Kpi i={1} icon={Car} label="Cars sold" value={d.sold} />
                    <Kpi i={2} icon={Users} label="New leads" value={d.new_leads} />
                    <Kpi i={3} icon={CalendarClock} label="Upcoming test drives" value={d.test_drives.length} />
                  </>
                )}
              </div>

              {showMoney && (
                <div className="stats reveal" style={{ '--i': 4 }}>
                  <Mini icon={Wallet} label="Expenses paid" value={<CountUp value={d.expenses} format={money} />} />
                  <Mini icon={Wallet} label="Unpaid balances" value={<CountUp value={d.unpaid} format={kpiMoney} />} />
                  <Mini icon={TriangleAlert} label="Overdue invoices" value={<CountUp value={d.overdue} />} />
                  <Mini icon={Boxes} label="Cars in stock" value={<CountUp value={d.in_stock} />} />
                </div>
              )}

              {showMoney && (
                <section className="panel reveal" style={{ '--i': 5 }}>
                  <div className="panel-head">
                    <div><h2>Revenue, expenses and profit</h2><p className="muted small">Month by month, cash basis. Click a name below the chart to hide it.</p></div>
                    <Segmented label="Time range" value={months} onChange={setMonths} options={[[3, '3M'], [6, '6M'], [12, '1Y']]} />
                  </div>
                  {trend.loading ? <div className="skeleton" style={{ height: 300 }} /> : trend.error ? <Empty>{trend.error}</Empty> : (
                    <AreaChart key={months} labels={slice.map((x) => monthShort(x.month))} titles={slice.map((x) => monthLong(x.month))}
                      series={[{ label: 'Revenue', token: '--c-revenue', data: slice.map((x) => x.revenue) }, { label: 'Expenses', token: '--c-expenses', data: slice.map((x) => x.expenses) }, { label: 'Cash profit', token: '--c-profit', data: slice.map((x) => x.profit) }]} />
                  )}
                </section>
              )}

              <div className="grid">
                {d.test_drives && <section className="panel reveal" style={{ '--i': 6 }}><h2>Upcoming test drives</h2><Table empty="No test drives booked." rows={d.test_drives} columns={[{ label: 'When', icon: Clock, render: (r) => dateTime(r.starts_at) }, { label: 'Customer', icon: User, key: 'customer' }, { label: 'Car', icon: Car, key: 'vehicle' }]} /></section>}
                {d.follow_ups && <section className="panel reveal" style={{ '--i': 7 }}><h2>Follow-ups due</h2><Table empty="You are up to date." rows={d.follow_ups} columns={[{ label: 'Customer', icon: User, render: (r) => <Link to="/leads">{r.customer}</Link> }, { label: 'Due', icon: Clock, render: (r) => day(r.follow_up_on) }]} /></section>}
                {d.overdue_invoices && <section className="panel reveal" style={{ '--i': 8 }}><h2>Overdue invoices</h2><Table empty="Nothing is overdue." rows={d.overdue_invoices} columns={[{ label: 'Invoice', icon: Hash, render: (r) => <Link to={`/invoices/${r.id}`}>{r.number}</Link> }, { label: 'Customer', icon: User, key: 'customer_name' }, { label: 'Balance', icon: Banknote, render: (r) => money(r.balance) }]} /></section>}
                {d.activity && <section className="panel reveal" style={{ '--i': 9 }}><h2>Recent activity</h2><Table rows={d.activity} columns={[{ label: 'Who', icon: UserRound, render: (r) => r.user || 'System' }, { label: 'What', icon: Activity, render: (r) => `${r.action} ${r.entity}` }, { label: 'When', icon: Clock, render: (r) => dateTime(r.created_at) }]} /></section>}
              </div>
            </>
          );
        }}</Load>
      )}
    </>
  );
}

export function Analytics() {
  const [months, setMonths] = useState(12);
  const load = useLoad('/analytics?months=12');
  return (
    <>
      <Head eyebrow="Performance" title="Analytics" />
      <Load load={load}>{(a) => {
        const slice = a.monthly.slice(-months);
        const label = (l) => words(l);
        return (
          <>
            <div className="kpis">
              <Kpi i={0} icon={Banknote} label="Revenue, this month" value={a.monthly.at(-1).revenue} format={kpiMoney} trend={a.monthly.map((x) => x.revenue)} token="--c-revenue" />
              <Kpi i={1} icon={Car} label="Cars sold, this month" value={a.monthly.at(-1).sales} trend={a.monthly.map((x) => x.sales)} token="--c-expenses" />
              {a.conversion !== null && <Kpi i={2} icon={Users} label="Lead conversion (%)" value={a.conversion} />}
              <Kpi i={3} icon={Clock} label="Average days in stock" value={a.averageDays} />
            </div>
            <section className="panel reveal" style={{ '--i': 4 }}>
              <div className="panel-head">
                <div><h2>Revenue, expenses and cash profit</h2><p className="muted small">Cash profit is revenue minus tax, minus expenses paid.</p></div>
                <Segmented label="Time range" value={months} onChange={setMonths} options={[[3, '3M'], [6, '6M'], [12, '1Y']]} />
              </div>
              <AreaChart key={months} labels={slice.map((x) => monthShort(x.month))} titles={slice.map((x) => monthLong(x.month))}
                series={[{ label: 'Revenue', token: '--c-revenue', data: slice.map((x) => x.revenue) }, { label: 'Expenses', token: '--c-expenses', data: slice.map((x) => x.expenses) }, { label: 'Cash profit', token: '--c-profit', data: slice.map((x) => x.profit) }]} />
            </section>
            <div className="grid">
              <section className="panel reveal" style={{ '--i': 5 }}><div className="panel-head"><h2>Cars sold per month</h2></div>
                <BarsChart short label="Cars sold" labels={a.monthly.map((x) => monthShort(x.month))} values={a.monthly.map((x) => x.sales)} token="--c-expenses" /></section>
              <section className="panel reveal" style={{ '--i': 6 }}><div className="panel-head"><h2>Sales by make</h2></div>
                {a.byMake.length ? <BarsChart short horizontal label="Cars sold" labels={a.byMake.slice(0, 8).map((x) => x.label)} values={a.byMake.slice(0, 8).map((x) => x.value)} token="--p1" /> : <Empty>No sales yet.</Empty>}</section>
              <section className="panel reveal" style={{ '--i': 7 }}><div className="panel-head"><h2>Sales per salesperson</h2></div>
                {a.bySales.length ? <BarsChart short asMoney label="Sales value" labels={a.bySales.map((x) => x.label)} values={a.bySales.map((x) => x.total)} token="--p3" /> : <Empty>No sales yet.</Empty>}</section>
              <section className="panel reveal" style={{ '--i': 8 }}><div className="panel-head"><h2>Stock by status</h2></div>
                <DonutChart centre="cars" items={a.stock.map((x) => ({ label: label(x.label), value: x.value }))} /></section>
              {a.leads.length > 0 && <section className="panel reveal" style={{ '--i': 9 }}><div className="panel-head"><h2>Leads by stage</h2></div>
                <DonutChart centre="leads" items={a.leads.map((x) => ({ label: label(x.label), value: x.value }))} /></section>}
            </div>
          </>
        );
      }}</Load>
    </>
  );
}
