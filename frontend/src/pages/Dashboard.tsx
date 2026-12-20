import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Package } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { apiClient } from '../api/client';
import { PermissionGate } from '../components/PermissionGate';
import { AddLedgerModal } from '../components/AddLedgerModal';

interface DashboardData {
  kpis: {
    total_receipts: number;
    total_payments: number;
    net_cash_balance: number;
    pending_approvals_count: number;
    boq_overrun_count: number;
    total_payable_due: number;
    total_receivable_due: number;
    low_stock_count: number;
    pending_indents_count: number;
    today_workers_present: number;
    active_work_orders_count: number;
    open_snags_count: number;
  };
  site_breakdown: Array<{
    site_id: number;
    site_name: string;
    site_status: string;
    budget: number;
    receipts: number;
    payments: number;
    net_balance: number;
    budget_used_pct: number;
    spend_share_pct: number;
  }>;
  monthly_cashflow: Array<{ month: string; receipts: number; payments: number }>;
  top_vendors: Array<{ vendor_name: string; trade: string; total_spend: number }>;
  boq_alerts: Array<{
    boq_item_id: number;
    site_id: number;
    site_name: string;
    item_code: string;
    category: string;
    description: string;
    budget_amount: number;
    actual_spend: number;
    utilization_pct: number;
    alert_level: 'WARNING' | 'OVERRUN';
  }>;
  low_stock_alerts: Array<{
    site_id: number;
    site_name: string;
    material_id: number;
    material_code: string;
    material_name: string;
    unit: string;
    on_hand_qty: number;
    reorder_level: number;
  }>;
}

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

export const Dashboard: React.FC = () => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [sitesList, setSitesList] = useState<Array<{ id: number; name: string }>>([]);
  const [selectedSite, setSelectedSite] = useState<string>('');
  const [modalOpen, setModalOpen] = useState(false);

  const loadData = () => {
    const query = selectedSite ? `?site_id=${selectedSite}` : '';
    apiClient.get<DashboardData>(`/api/v1/dashboard/summary${query}`).then((res) => setData(res.data));
  };

  useEffect(() => {
    apiClient.get('/api/v1/sites').then((res) => setSitesList(res.data));
  }, []);

  useEffect(() => {
    loadData();
  }, [selectedSite]);

  if (!data) return <div className="p-8 text-slate-500">Loading financial summary...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Site Financial &amp; Operations Overview</h1>
          <p className="text-sm text-slate-500">Real-time cashbook, AR/AP dues, BOQ cost control, stock, workforce, and site snags</p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedSite}
            onChange={(e) => setSelectedSite(e.target.value)}
            className="px-3 py-2 border rounded-lg bg-white text-sm"
          >
            <option value="">All Sites</option>
            {sitesList.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <PermissionGate permission="ledger:create">
            <button
              onClick={() => setModalOpen(true)}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
            >
              + Record Voucher
            </button>
          </PermissionGate>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Total Receipts</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{formatINR(data.kpis.total_receipts)}</p>
        </div>
        <div className="bg-white p-5 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Total Payments</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{formatINR(data.kpis.total_payments)}</p>
        </div>
        <div className="bg-white p-5 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Net Cash Balance</p>
          <p className={`text-2xl font-bold mt-1 ${data.kpis.net_cash_balance < 0 ? 'text-rose-600' : 'text-indigo-600'}`}>
            {formatINR(data.kpis.net_cash_balance)}
          </p>
        </div>
        <Link
          to="/ledger?approval_status=PENDING"
          className="bg-white p-5 rounded-xl border border-slate-200 hover:border-amber-300 transition block"
        >
          <p className="text-xs uppercase font-semibold text-slate-500">Pending Approvals</p>
          <p className={`text-2xl font-bold mt-1 ${data.kpis.pending_approvals_count > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
            {data.kpis.pending_approvals_count}
          </p>
        </Link>
      </div>

      {/* AR/AP, Procurement, Manpower & Snags Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Link to="/invoices" className="bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-200 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase font-semibold text-slate-500">Vendor Payables</p>
            <p className="text-lg font-bold text-rose-600 mt-0.5">{formatINR(data.kpis.total_payable_due || 0)}</p>
          </div>
          <span className="text-xs font-medium text-indigo-600">&rarr;</span>
        </Link>
        <Link to="/invoices" className="bg-white p-4 rounded-xl border border-slate-200 hover:border-emerald-200 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase font-semibold text-slate-500">Client Receivables</p>
            <p className="text-lg font-bold text-emerald-600 mt-0.5">{formatINR(data.kpis.total_receivable_due || 0)}</p>
          </div>
          <span className="text-xs font-medium text-indigo-600">&rarr;</span>
        </Link>
        <Link to="/procurement" className="bg-white p-4 rounded-xl border border-slate-200 hover:border-amber-200 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase font-semibold text-slate-500">Indents / Low Stock</p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">
              {data.kpis.pending_indents_count || 0} <span className="text-xs font-normal text-slate-400">ind</span>
              {' • '}
              <span className={(data.kpis.low_stock_count || 0) > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                {data.kpis.low_stock_count || 0}
              </span>{' '}
              <span className="text-xs font-normal text-slate-400">low</span>
            </p>
          </div>
          <span className="text-xs font-medium text-indigo-600">&rarr;</span>
        </Link>
        <Link to="/labor" className="bg-white p-4 rounded-xl border border-slate-200 hover:border-indigo-200 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase font-semibold text-slate-500">Manpower / WOs</p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">
              {data.kpis.today_workers_present || 0} <span className="text-xs font-normal text-slate-400">today</span>
              {' • '}
              <span className="text-indigo-600">{data.kpis.active_work_orders_count || 0}</span>{' '}
              <span className="text-xs font-normal text-slate-400">WOs</span>
            </p>
          </div>
          <span className="text-xs font-medium text-indigo-600">&rarr;</span>
        </Link>
        <Link to="/site-ops" className="bg-white p-4 rounded-xl border border-slate-200 hover:border-rose-200 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase font-semibold text-slate-500">Open Site Snags</p>
            <p className={`text-lg font-bold mt-0.5 ${(data.kpis.open_snags_count || 0) > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {data.kpis.open_snags_count || 0}
            </p>
          </div>
          <span className="text-xs font-medium text-indigo-600">Ops &rarr;</span>
        </Link>
      </div>

      {/* Low Stock Alerts */}
      {data.low_stock_alerts && data.low_stock_alerts.length > 0 && (
        <div className="bg-white p-5 rounded-xl border border-rose-200 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-rose-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Low Site Stock Alerts ({data.low_stock_alerts.length} items at/below reorder level)
              </h2>
            </div>
            <Link to="/procurement" className="text-xs font-medium text-indigo-600 hover:underline">
              Open Procurement &rarr;
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {data.low_stock_alerts.map((s) => (
              <Link
                key={`${s.site_id}-${s.material_id}`}
                to="/procurement"
                className="p-3 rounded-lg border bg-rose-50/70 border-rose-200 hover:border-rose-300 text-xs block"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-800">{s.material_code}</span>
                  <span className="font-bold text-rose-700">{s.on_hand_qty} {s.unit}</span>
                </div>
                <p className="font-medium text-slate-900 mt-0.5 truncate">{s.material_name}</p>
                <p className="text-slate-500 mt-0.5">
                  {s.site_name} • Reorder: {s.reorder_level} {s.unit}
                </p>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* BOQ Overrun Alerts */}
      {data.boq_alerts && data.boq_alerts.length > 0 && (
        <div className="bg-white p-5 rounded-xl border border-amber-200 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              BOQ Budget Alerts ({data.boq_alerts.length} cost heads &ge; 85%)
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.boq_alerts.map((a) => (
              <Link
                key={a.boq_item_id}
                to={`/sites/${a.site_id}`}
                className={`p-3 rounded-lg border text-xs block transition ${
                  a.alert_level === 'OVERRUN'
                    ? 'bg-rose-50/70 border-rose-200 hover:border-rose-300'
                    : 'bg-amber-50/70 border-amber-200 hover:border-amber-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-800">{a.item_code}</span>
                  <span className={`font-bold ${a.alert_level === 'OVERRUN' ? 'text-rose-700' : 'text-amber-700'}`}>
                    {a.utilization_pct}%
                  </span>
                </div>
                <p className="font-medium text-slate-900 mt-0.5 truncate">{a.description}</p>
                <p className="text-slate-500 mt-0.5">
                  {a.site_name} • {formatINR(a.actual_spend)} / {formatINR(a.budget_amount)}
                </p>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white p-5 rounded-xl border border-slate-200">
        <h2 className="text-base font-semibold text-slate-800 mb-4">Monthly Receipts vs. Payments</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.monthly_cashflow}>
              <XAxis dataKey="month" />
              <YAxis />
              <Tooltip formatter={(v: number) => formatINR(v)} />
              <Legend />
              <Bar dataKey="receipts" name="Receipts" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="payments" name="Payments" fill="#4f46e5" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-5 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-slate-800">Site-Wise Cash Position</h2>
            <Link to="/sites" className="text-xs text-indigo-600 hover:underline">Manage sites</Link>
          </div>
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 border-b">
              <tr>
                <th className="py-2">Site</th>
                <th className="py-2 text-right">Payments</th>
                <th className="py-2 text-right">Budget Used</th>
                <th className="py-2 text-right">Net Balance</th>
              </tr>
            </thead>
            <tbody>
              {data.site_breakdown.map((site) => (
                <tr key={site.site_id} className="border-b last:border-0">
                  <td className="py-2.5 font-medium text-slate-800">
                    <Link to={`/sites/${site.site_id}`} className="hover:text-indigo-600">
                      {site.site_name}
                    </Link>
                  </td>
                  <td className="py-2.5 text-right">{formatINR(site.payments)}</td>
                  <td className={`py-2.5 text-right text-xs font-semibold ${site.budget_used_pct >= 100 ? 'text-rose-600' : site.budget_used_pct >= 85 ? 'text-amber-600' : 'text-slate-600'}`}>
                    {site.budget > 0 ? `${site.budget_used_pct}%` : '—'}
                  </td>
                  <td className={`py-2.5 text-right font-medium ${site.net_balance < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {formatINR(site.net_balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200">
          <h2 className="text-base font-semibold text-slate-800 mb-3">Top Vendors &amp; Subcontractors</h2>
          <ul className="divide-y">
            {data.top_vendors.map((v, idx) => (
              <li key={idx} className="py-2.5 flex justify-between items-center text-sm">
                <div>
                  <p className="font-medium text-slate-800">{v.vendor_name}</p>
                  <p className="text-xs text-slate-500">{v.trade}</p>
                </div>
                <span className="font-semibold text-slate-900">{formatINR(v.total_spend)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <AddLedgerModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSaved={loadData} />
    </div>
  );
};
