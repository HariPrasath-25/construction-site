import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, HardHat, MapPin, Pencil, Plus } from 'lucide-react';
import { apiClient } from '../api/client';
import { PermissionGate } from '../components/PermissionGate';

interface SiteItem {
  id: number;
  site_code: string;
  name: string;
  location?: string | null;
  budget_amount: number;
  status: 'PLANNING' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED';
  start_date?: string | null;
  total_receipts: number;
  total_payments: number;
  net_balance: number;
  budget_used_pct: number;
}

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

const statusStyle: Record<string, string> = {
  PLANNING: 'bg-sky-50 text-sky-700',
  ACTIVE: 'bg-emerald-50 text-emerald-700',
  ON_HOLD: 'bg-amber-50 text-amber-700',
  COMPLETED: 'bg-slate-100 text-slate-700',
};

export const SitesPage: React.FC = () => {
  const [sites, setSites] = useState<SiteItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SiteItem | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    site_code: '',
    name: '',
    location: '',
    budget_amount: '',
    status: 'ACTIVE',
    start_date: '',
  });

  const loadSites = () => {
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (search.trim()) params.set('search', search.trim());
    const qs = params.toString() ? `?${params.toString()}` : '';
    apiClient.get<SiteItem[]>(`/api/v1/sites${qs}`).then((r) => setSites(r.data));
  };

  useEffect(() => {
    loadSites();
  }, [statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setError('');
    setForm({
      site_code: '',
      name: '',
      location: '',
      budget_amount: '',
      status: 'ACTIVE',
      start_date: new Date().toISOString().slice(0, 10),
    });
    setModalOpen(true);
  };

  const openEdit = (site: SiteItem) => {
    setEditing(site);
    setError('');
    setForm({
      site_code: site.site_code,
      name: site.name,
      location: site.location || '',
      budget_amount: String(site.budget_amount),
      status: site.status,
      start_date: site.start_date || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (editing) {
        await apiClient.patch(`/api/v1/sites/${editing.id}`, {
          name: form.name.trim(),
          location: form.location.trim() || null,
          budget_amount: Number(form.budget_amount || 0),
          status: form.status,
          start_date: form.start_date || null,
        });
      } else {
        await apiClient.post('/api/v1/sites', {
          site_code: form.site_code.trim().toUpperCase(),
          name: form.name.trim(),
          location: form.location.trim() || null,
          budget_amount: Number(form.budget_amount || 0),
          status: form.status,
          start_date: form.start_date || null,
        });
      }
      setModalOpen(false);
      loadSites();
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to save site');
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Construction Sites</h1>
          <p className="text-sm text-slate-500">Manage active project cost centers, BOQ budgets, and milestones</p>
        </div>

        <PermissionGate permission="site:create">
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" /> New Site
          </button>
        </PermissionGate>
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          placeholder="Search by site name, code, or location..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadSites()}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white flex-1 min-w-[220px]"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="PLANNING">Planning</option>
          <option value="ACTIVE">Active</option>
          <option value="ON_HOLD">On Hold</option>
          <option value="COMPLETED">Completed</option>
        </select>
        <button
          type="button"
          onClick={loadSites}
          className="px-4 py-2 bg-slate-800 text-white text-sm rounded-lg hover:bg-slate-900"
        >
          Search
        </button>
      </div>

      {sites.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
          <HardHat className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-700">No construction sites found</p>
          <p className="text-xs text-slate-500">Create your first project site to start recording cashbook vouchers.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sites.map((site) => {
            const pct = Math.min(100, site.budget_used_pct);
            const barColor =
              site.budget_used_pct >= 100
                ? 'bg-rose-600'
                : site.budget_used_pct >= 85
                ? 'bg-amber-500'
                : 'bg-indigo-600';

            return (
              <div key={site.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-mono font-semibold text-indigo-600">{site.site_code}</span>
                      <Link to={`/sites/${site.id}`} className="block text-base font-bold text-slate-900 hover:text-indigo-700 mt-0.5">
                        {site.name}
                      </Link>
                      {site.location && (
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                          <MapPin className="w-3.5 h-3.5" /> {site.location}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusStyle[site.status] || 'bg-slate-100 text-slate-700'}`}>
                        {site.status.replace('_', ' ')}
                      </span>
                      <PermissionGate permission="site:update">
                        <button
                          type="button"
                          onClick={() => openEdit(site)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 rounded hover:bg-indigo-50"
                          title="Edit site"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </PermissionGate>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Budget Utilization</span>
                      <span className={`font-semibold ${site.budget_used_pct >= 100 ? 'text-rose-600' : 'text-slate-800'}`}>
                        {site.budget_used_pct}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full ${barColor} rounded-full`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>Spent: {formatINR(site.total_payments)}</span>
                      <span>Budget: {formatINR(site.budget_amount)}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-slate-400">Receipts</p>
                      <p className="font-semibold text-emerald-600">{formatINR(site.total_receipts)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-slate-400">Net Cash</p>
                      <p className={`font-semibold ${site.net_balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                        {formatINR(site.net_balance)}
                      </p>
                    </div>
                  </div>

                  <Link
                    to={`/sites/${site.id}`}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                  >
                    Open BOQ & Milestones <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? `Edit Site (${editing.site_code})` : 'Create Construction Site'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>

            {error && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{error}</p>}

            <form onSubmit={handleSubmit} className="space-y-3">
              {!editing && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Site Code</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., CHN-VILLA-01"
                    value={form.site_code}
                    onChange={(e) => setForm({ ...form, site_code: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm uppercase"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Site Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., OMR Twin Villas"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Location</label>
                <input
                  type="text"
                  placeholder="e.g., Kelambakkam, Chennai"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Budget (INR)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.budget_amount}
                    onChange={(e) => setForm({ ...form, budget_amount: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="PLANNING">Planning</option>
                    <option value="ACTIVE">Active</option>
                    <option value="ON_HOLD">On Hold</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Start Date</label>
                <input
                  type="date"
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                  {editing ? 'Update Site' : 'Create Site'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
