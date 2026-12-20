import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  AlertTriangle,
  Calendar,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { apiClient } from '../api/client';
import { PermissionGate } from '../components/PermissionGate';
import { AddLedgerModal } from '../components/AddLedgerModal';

interface SiteDetail {
  id: number;
  site_code: string;
  name: string;
  location?: string | null;
  budget_amount: number;
  status: string;
  start_date?: string | null;
  total_receipts: number;
  total_payments: number;
  net_balance: number;
  budget_used_pct: number;
}

interface BOQItem {
  id: number;
  item_code: string;
  category: string;
  description: string;
  unit: string;
  planned_qty: number;
  unit_rate: number;
  budget_amount: number;
  actual_spend: number;
  variance: number;
  utilization_pct: number;
  alert_level: 'OK' | 'WARNING' | 'OVERRUN';
  voucher_count: number;
}

interface BOQResponse {
  items: BOQItem[];
  category_summary: Array<{ category: string; budget: number; actual: number }>;
  summary: {
    total_boq_budget: number;
    total_boq_spend: number;
    unallocated_spend: number;
    total_site_spend: number;
    overrun_count: number;
    warning_count: number;
  };
}

interface MilestoneItem {
  id: number;
  title: string;
  phase_order: number;
  planned_start?: string | null;
  planned_end?: string | null;
  actual_end?: string | null;
  progress_pct: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'DELAYED' | 'COMPLETED';
  notes?: string | null;
}

interface MilestonesResponse {
  items: MilestoneItem[];
  summary: {
    total: number;
    completed: number;
    delayed: number;
    overall_progress_pct: number;
  };
}

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

const msStatusStyle: Record<string, string> = {
  NOT_STARTED: 'bg-slate-100 text-slate-600',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-700',
  DELAYED: 'bg-rose-50 text-rose-700',
  COMPLETED: 'bg-emerald-50 text-emerald-700',
};

const BOQ_CATEGORIES = [
  'Earthwork & Excavation',
  'PCC & Foundation',
  'RCC & Steel',
  'Masonry & Plastering',
  'Plumbing & Electrical (MEP)',
  'Flooring & Finishing',
  'Waterproofing & Painting',
  'Equipment & Preliminaries',
];

export const SiteDetailPage: React.FC = () => {
  const { siteId } = useParams<{ siteId: string }>();
  const numericSiteId = Number(siteId);

  const [activeTab, setActiveTab] = useState<'boq' | 'milestones'>('boq');
  const [site, setSite] = useState<SiteDetail | null>(null);
  const [boqData, setBoqData] = useState<BOQResponse | null>(null);
  const [msData, setMsData] = useState<MilestonesResponse | null>(null);

  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);

  // BOQ modal state
  const [boqModalOpen, setBoqModalOpen] = useState(false);
  const [editingBoq, setEditingBoq] = useState<BOQItem | null>(null);
  const [boqError, setBoqError] = useState('');
  const [boqForm, setBoqForm] = useState({
    item_code: '',
    category: BOQ_CATEGORIES[0],
    description: '',
    unit: 'SQFT',
    planned_qty: '1',
    unit_rate: '',
  });

  // Milestone modal state
  const [msModalOpen, setMsModalOpen] = useState(false);
  const [editingMs, setEditingMs] = useState<MilestoneItem | null>(null);
  const [msError, setMsError] = useState('');
  const [msForm, setMsForm] = useState({
    title: '',
    phase_order: '1',
    planned_start: '',
    planned_end: '',
    actual_end: '',
    progress_pct: '0',
    status: 'NOT_STARTED',
    notes: '',
  });

  const loadAll = () => {
    if (!numericSiteId) return;
    apiClient.get<SiteDetail>(`/api/v1/sites/${numericSiteId}`).then((r) => setSite(r.data));
    apiClient.get<BOQResponse>(`/api/v1/sites/${numericSiteId}/boq`).then((r) => setBoqData(r.data));
    apiClient.get<MilestonesResponse>(`/api/v1/sites/${numericSiteId}/milestones`).then((r) => setMsData(r.data));
  };

  useEffect(() => {
    loadAll();
  }, [numericSiteId]);

  // BOQ handlers
  const openCreateBoq = () => {
    setEditingBoq(null);
    setBoqError('');
    setBoqForm({
      item_code: '',
      category: BOQ_CATEGORIES[0],
      description: '',
      unit: 'SQFT',
      planned_qty: '1',
      unit_rate: '',
    });
    setBoqModalOpen(true);
  };

  const openEditBoq = (item: BOQItem) => {
    setEditingBoq(item);
    setBoqError('');
    setBoqForm({
      item_code: item.item_code,
      category: item.category,
      description: item.description,
      unit: item.unit,
      planned_qty: String(item.planned_qty),
      unit_rate: String(item.unit_rate),
    });
    setBoqModalOpen(true);
  };

  const saveBoq = async (e: React.FormEvent) => {
    e.preventDefault();
    setBoqError('');
    const qty = Number(boqForm.planned_qty);
    const rate = Number(boqForm.unit_rate);
    const payload = {
      item_code: boqForm.item_code.trim().toUpperCase(),
      category: boqForm.category.trim(),
      description: boqForm.description.trim(),
      unit: boqForm.unit.trim().toUpperCase(),
      planned_qty: qty,
      unit_rate: rate,
      budget_amount: Number((qty * rate).toFixed(2)),
    };
    try {
      if (editingBoq) {
        await apiClient.patch(`/api/v1/sites/${numericSiteId}/boq/${editingBoq.id}`, payload);
      } else {
        await apiClient.post(`/api/v1/sites/${numericSiteId}/boq`, payload);
      }
      setBoqModalOpen(false);
      loadAll();
    } catch (err: any) {
      setBoqError(err.response?.data?.detail || 'Failed to save BOQ item');
    }
  };

  const deleteBoq = async (id: number) => {
    if (!window.confirm('Delete this BOQ cost head? Existing ledger entries will remain but be unlinked.')) return;
    await apiClient.delete(`/api/v1/sites/${numericSiteId}/boq/${id}`);
    loadAll();
  };

  // Milestone handlers
  const openCreateMs = () => {
    setEditingMs(null);
    setMsError('');
    const nextOrder = (msData?.items.length || 0) + 1;
    setMsForm({
      title: '',
      phase_order: String(nextOrder),
      planned_start: '',
      planned_end: '',
      actual_end: '',
      progress_pct: '0',
      status: 'NOT_STARTED',
      notes: '',
    });
    setMsModalOpen(true);
  };

  const openEditMs = (m: MilestoneItem) => {
    setEditingMs(m);
    setMsError('');
    setMsForm({
      title: m.title,
      phase_order: String(m.phase_order),
      planned_start: m.planned_start || '',
      planned_end: m.planned_end || '',
      actual_end: m.actual_end || '',
      progress_pct: String(m.progress_pct),
      status: m.status,
      notes: m.notes || '',
    });
    setMsModalOpen(true);
  };

  const saveMs = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsError('');
    const payload = {
      title: msForm.title.trim(),
      phase_order: Number(msForm.phase_order || 1),
      planned_start: msForm.planned_start || null,
      planned_end: msForm.planned_end || null,
      actual_end: msForm.actual_end || null,
      progress_pct: Number(msForm.progress_pct || 0),
      status: msForm.status,
      notes: msForm.notes.trim() || null,
    };
    try {
      if (editingMs) {
        await apiClient.patch(`/api/v1/sites/${numericSiteId}/milestones/${editingMs.id}`, payload);
      } else {
        await apiClient.post(`/api/v1/sites/${numericSiteId}/milestones`, payload);
      }
      setMsModalOpen(false);
      loadAll();
    } catch (err: any) {
      setMsError(err.response?.data?.detail || 'Failed to save milestone');
    }
  };

  const quickUpdateProgress = async (m: MilestoneItem, nextPct: number) => {
    const nextStatus = nextPct === 100 ? 'COMPLETED' : nextPct > 0 ? 'IN_PROGRESS' : 'NOT_STARTED';
    await apiClient.patch(`/api/v1/sites/${numericSiteId}/milestones/${m.id}`, {
      progress_pct: nextPct,
      status: nextStatus,
    });
    loadAll();
  };

  const deleteMs = async (id: number) => {
    if (!window.confirm('Delete this project milestone?')) return;
    await apiClient.delete(`/api/v1/sites/${numericSiteId}/milestones/${id}`);
    loadAll();
  };

  if (!site || !boqData || !msData) {
    return <div className="p-8 text-slate-500">Loading site workspace...</div>;
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/sites" className="inline-flex items-center gap-1.5 text-xs text-indigo-600 hover:underline mb-2">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Construction Sites
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-mono font-semibold px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded">
              {site.site_code}
            </span>
            <h1 className="text-2xl font-bold text-slate-900">{site.name}</h1>
          </div>
          {site.location && <p className="text-sm text-slate-500 mt-0.5">{site.location}</p>}
        </div>

        <PermissionGate permission="ledger:create">
          <button
            onClick={() => setLedgerModalOpen(true)}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            + Record Site Voucher
          </button>
        </PermissionGate>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Site Budget</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{formatINR(site.budget_amount)}</p>
          <p className="text-xs text-slate-500 mt-1">BOQ Planned: {formatINR(boqData.summary.total_boq_budget)}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Approved Spend</p>
          <p className="text-xl font-bold text-indigo-600 mt-1">{formatINR(site.total_payments)}</p>
          <p className="text-xs text-slate-500 mt-1">
            Unallocated: {formatINR(boqData.summary.unallocated_spend)}
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">BOQ Overrun Heads</p>
          <p className={`text-xl font-bold mt-1 ${boqData.summary.overrun_count > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
            {boqData.summary.overrun_count}
          </p>
          <p className="text-xs text-amber-600 mt-1">
            {boqData.summary.warning_count} nearing limit (&ge;85%)
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Schedule Progress</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">{msData.summary.overall_progress_pct}%</p>
          <p className="text-xs text-slate-500 mt-1">
            {msData.summary.completed} / {msData.summary.total} phases completed
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('boq')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition ${
            activeTab === 'boq'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Layers className="w-4 h-4" /> BOQ & Cost Control ({boqData.items.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('milestones')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition ${
            activeTab === 'milestones'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Calendar className="w-4 h-4" /> Project Milestones ({msData.items.length})
        </button>
      </div>

      {/* TAB 1: BOQ */}
      {activeTab === 'boq' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Break down site budget by trade/cost code and tag vouchers to track live variance.
            </p>
            <PermissionGate permission="boq:manage">
              <button
                onClick={openCreateBoq}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
              >
                <Plus className="w-4 h-4" /> Add BOQ Cost Head
              </button>
            </PermissionGate>
          </div>

          {boqData.category_summary.length > 0 && (
            <div className="bg-white p-5 rounded-xl border border-slate-200">
              <h2 className="text-sm font-semibold text-slate-800 mb-3">Budget vs. Actual by Category</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={boqData.category_summary}>
                    <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                    <YAxis />
                    <Tooltip formatter={(v: number) => formatINR(v)} />
                    <Legend />
                    <Bar dataKey="budget" name="BOQ Budget" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="actual" name="Actual Spend" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b">
                <tr>
                  <th className="p-3">Code</th>
                  <th className="p-3">Category / Description</th>
                  <th className="p-3 text-right">Qty × Rate</th>
                  <th className="p-3 text-right">Budget</th>
                  <th className="p-3 text-right">Actual Spend</th>
                  <th className="p-3 text-right">Variance</th>
                  <th className="p-3">Utilization</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {boqData.items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-400">
                      No BOQ cost heads added yet. Add your first cost head to track Budget vs. Actual.
                    </td>
                  </tr>
                ) : (
                  boqData.items.map((item) => (
                    <tr key={item.id} className="border-b last:border-0">
                      <td className="p-3 font-mono text-xs font-semibold text-indigo-700">{item.item_code}</td>
                      <td className="p-3">
                        <p className="font-medium text-slate-900">{item.description}</p>
                        <p className="text-xs text-slate-500">{item.category}</p>
                      </td>
                      <td className="p-3 text-right text-xs text-slate-600 whitespace-nowrap">
                        {item.planned_qty} {item.unit} × ₹{item.unit_rate.toLocaleString('en-IN')}
                      </td>
                      <td className="p-3 text-right font-medium">{formatINR(item.budget_amount)}</td>
                      <td className="p-3 text-right font-semibold text-slate-900">{formatINR(item.actual_spend)}</td>
                      <td className={`p-3 text-right font-medium ${item.variance < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {formatINR(item.variance)}
                      </td>
                      <td className="p-3 min-w-[140px]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                item.alert_level === 'OVERRUN'
                                  ? 'bg-rose-600'
                                  : item.alert_level === 'WARNING'
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                              }`}
                              style={{ width: `${Math.min(100, item.utilization_pct)}%` }}
                            />
                          </div>
                          <span
                            className={`text-xs font-semibold ${
                              item.alert_level === 'OVERRUN'
                                ? 'text-rose-600'
                                : item.alert_level === 'WARNING'
                                ? 'text-amber-600'
                                : 'text-slate-600'
                            }`}
                          >
                            {item.utilization_pct}%
                          </span>
                        </div>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <PermissionGate permission="boq:manage">
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => openEditBoq(item)}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 rounded hover:bg-indigo-50"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteBoq(item.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </PermissionGate>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: MILESTONES */}
      {activeTab === 'milestones' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-sm text-slate-600">
              <span>Overall Progress: <strong className="text-slate-900">{msData.summary.overall_progress_pct}%</strong></span>
              {msData.summary.delayed > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full">
                  <AlertTriangle className="w-3.5 h-3.5" /> {msData.summary.delayed} delayed
                </span>
              )}
            </div>
            <PermissionGate permission="milestone:manage">
              <button
                onClick={openCreateMs}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
              >
                <Plus className="w-4 h-4" /> Add Phase / Milestone
              </button>
            </PermissionGate>
          </div>

          {msData.items.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-400">
              No project milestones defined yet. Add construction phases (e.g., Foundation, Slab, Plastering) to track schedule progress.
            </div>
          ) : (
            <div className="space-y-3">
              {msData.items.map((m) => (
                <div key={m.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-400">Phase {m.phase_order}</span>
                        <h3 className="text-base font-bold text-slate-900">{m.title}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${msStatusStyle[m.status]}`}>
                          {m.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Planned: {m.planned_start || '—'} to {m.planned_end || '—'}
                        {m.actual_end ? ` • Completed: ${m.actual_end}` : ''}
                      </p>
                      {m.notes && <p className="text-xs text-slate-600 mt-1">{m.notes}</p>}
                    </div>

                    <PermissionGate permission="milestone:manage">
                      <div className="flex items-center gap-2">
                        {[0, 25, 50, 75, 100].map((step) => (
                          <button
                            key={step}
                            type="button"
                            onClick={() => quickUpdateProgress(m, step)}
                            className={`px-2 py-1 text-xs rounded border ${
                              m.progress_pct === step
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {step}%
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => openEditMs(m)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 rounded hover:bg-indigo-50"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMs(m.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </PermissionGate>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          m.status === 'DELAYED'
                            ? 'bg-rose-500'
                            : m.status === 'COMPLETED'
                            ? 'bg-emerald-500'
                            : 'bg-indigo-600'
                        }`}
                        style={{ width: `${m.progress_pct}%` }}
                      />
                    </div>
                    <span className="text-xs font-semibold text-slate-700 w-10 text-right">{m.progress_pct}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BOQ Modal */}
      {boqModalOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">
                {editingBoq ? 'Edit BOQ Cost Head' : 'Add BOQ Cost Head'}
              </h2>
              <button onClick={() => setBoqModalOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            {boqError && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{boqError}</p>}

            <form onSubmit={saveBoq} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Item Code</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., STL-01"
                    value={boqForm.item_code}
                    onChange={(e) => setBoqForm({ ...boqForm, item_code: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Unit</label>
                  <input
                    type="text"
                    required
                    placeholder="SQFT, CUM, MT, BAGS"
                    value={boqForm.unit}
                    onChange={(e) => setBoqForm({ ...boqForm, unit: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Category / Trade</label>
                <select
                  value={boqForm.category}
                  onChange={(e) => setBoqForm({ ...boqForm, category: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {BOQ_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Fe-550D TMT Steel Reinforcement"
                  value={boqForm.description}
                  onChange={(e) => setBoqForm({ ...boqForm, description: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Planned Qty</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={boqForm.planned_qty}
                    onChange={(e) => setBoqForm({ ...boqForm, planned_qty: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Unit Rate (INR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={boqForm.unit_rate}
                    onChange={(e) => setBoqForm({ ...boqForm, unit_rate: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="bg-slate-50 rounded-lg p-3 flex justify-between text-xs">
                <span className="text-slate-500">Computed BOQ Budget</span>
                <span className="font-bold text-slate-900">
                  {formatINR(Number(boqForm.planned_qty || 0) * Number(boqForm.unit_rate || 0))}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setBoqModalOpen(false)} className="px-4 py-2 text-sm border rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                  {editingBoq ? 'Update BOQ' : 'Add BOQ Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Milestone Modal */}
      {msModalOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">
                {editingMs ? 'Edit Milestone' : 'Add Project Milestone'}
              </h2>
              <button onClick={() => setMsModalOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            {msError && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{msError}</p>}

            <form onSubmit={saveMs} className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Phase Title</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Foundation & Plinth Beam"
                    value={msForm.title}
                    onChange={(e) => setMsForm({ ...msForm, title: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Order</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={msForm.phase_order}
                    onChange={(e) => setMsForm({ ...msForm, phase_order: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Planned Start</label>
                  <input
                    type="date"
                    value={msForm.planned_start}
                    onChange={(e) => setMsForm({ ...msForm, planned_start: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Planned End</label>
                  <input
                    type="date"
                    value={msForm.planned_end}
                    onChange={(e) => setMsForm({ ...msForm, planned_end: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Progress (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={msForm.progress_pct}
                    onChange={(e) => setMsForm({ ...msForm, progress_pct: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Status</label>
                  <select
                    value={msForm.status}
                    onChange={(e) => setMsForm({ ...msForm, status: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="NOT_STARTED">Not Started</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="DELAYED">Delayed</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={msForm.notes}
                  onChange={(e) => setMsForm({ ...msForm, notes: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setMsModalOpen(false)} className="px-4 py-2 text-sm border rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                  {editingMs ? 'Update Milestone' : 'Add Milestone'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AddLedgerModal
        isOpen={ledgerModalOpen}
        onClose={() => setLedgerModalOpen(false)}
        onSaved={loadAll}
        defaultSiteId={numericSiteId}
      />
    </div>
  );
};
