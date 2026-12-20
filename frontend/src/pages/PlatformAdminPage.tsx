import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Globe,
  Building2,
  Plus,
  ArrowRightLeft,
  Settings2,
  CheckCircle2,
  Ban,
  X,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';

interface PlatformOverview {
  total_tenants: number;
  active_tenants: number;
  suspended_tenants: number;
  plan_breakdown: Record<string, number>;
  total_users: number;
  total_sites: number;
  platform_ledger_volume: number;
}

interface TenantRow {
  id: number;
  name: string;
  slug: string;
  gstin: string | null;
  plan_tier: 'STARTER' | 'GROWTH' | 'ENTERPRISE';
  max_sites: number;
  max_users: number;
  is_active: boolean | number;
  subscription_expires_at: string | null;
  notes: string | null;
  site_count: number;
  user_count: number;
  ledger_count: number;
  created_at: string;
}

export const PlatformAdminPage: React.FC = () => {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showOnboard, setShowOnboard] = useState(false);
  const [editTenant, setEditTenant] = useState<TenantRow | null>(null);

  const [onboardForm, setOnboardForm] = useState({
    company_name: '',
    gstin: '',
    plan_tier: 'GROWTH',
    max_sites: '15',
    max_users: '50',
    subscription_expires_at: '',
    admin_name: '',
    admin_email: '',
    admin_password: '',
  });

  const [editForm, setEditForm] = useState({
    plan_tier: 'STARTER',
    max_sites: 3,
    max_users: 10,
    is_active: true,
    subscription_expires_at: '',
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, tenRes] = await Promise.all([
        apiClient.get('/api/v1/platform/overview'),
        apiClient.get('/api/v1/platform/tenants'),
      ]);
      setOverview(ovRes.data);
      setTenants(tenRes.data || []);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Super Admin access required to view Platform Control Plane');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/platform/tenants', {
        ...onboardForm,
        max_sites: onboardForm.max_sites ? Number(onboardForm.max_sites) : null,
        max_users: onboardForm.max_users ? Number(onboardForm.max_users) : null,
        subscription_expires_at: onboardForm.subscription_expires_at || null,
      });
      setShowOnboard(false);
      setOnboardForm({
        company_name: '',
        gstin: '',
        plan_tier: 'GROWTH',
        max_sites: '15',
        max_users: '50',
        subscription_expires_at: '',
        admin_name: '',
        admin_email: '',
        admin_password: '',
      });
      loadData();
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to onboard tenant');
    }
  };

  const openEdit = (t: TenantRow) => {
    setEditTenant(t);
    setEditForm({
      plan_tier: t.plan_tier,
      max_sites: t.max_sites,
      max_users: t.max_users,
      is_active: Boolean(t.is_active),
      subscription_expires_at: t.subscription_expires_at ? String(t.subscription_expires_at).slice(0, 10) : '',
      notes: t.notes || '',
    });
  };

  const handleUpdateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTenant) return;
    try {
      await apiClient.patch(`/api/v1/platform/tenants/${editTenant.id}`, {
        plan_tier: editForm.plan_tier,
        max_sites: Number(editForm.max_sites),
        max_users: Number(editForm.max_users),
        is_active: editForm.is_active,
        subscription_expires_at: editForm.subscription_expires_at || null,
        notes: editForm.notes,
      });
      setEditTenant(null);
      loadData();
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to update tenant');
    }
  };

  const handleToggleSuspend = async (t: TenantRow) => {
    const nextState = !Boolean(t.is_active);
    await apiClient.patch(`/api/v1/platform/tenants/${t.id}`, { is_active: nextState });
    loadData();
  };

  const handleSwitchWorkspace = async (companyId: number) => {
    try {
      const res = await apiClient.post(`/api/v1/platform/tenants/${companyId}/switch`);
      login(res.data.access_token, res.data.user);
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to switch tenant workspace');
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Globe className="w-6 h-6 text-indigo-600" />
            Platform Super Admin Control Plane
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Onboard construction companies, manage subscription tiers and site/user quotas, suspend tenants, or switch workspaces.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowOnboard(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" /> Onboard New Tenant
        </button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Total Tenants</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{overview.total_tenants}</p>
            <p className="text-xs text-emerald-600 mt-0.5">
              {overview.active_tenants} active · {overview.suspended_tenants} suspended
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Total Users</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{overview.total_users}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Construction Sites</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{overview.total_sites}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Approved Ledger Volume</p>
            <p className="text-xl font-bold text-indigo-700 mt-1">
              ₹{overview.platform_ledger_volume.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Plan Mix</p>
            <p className="text-xs text-slate-700 mt-2 space-x-2">
              <span className="font-semibold">S: {overview.plan_breakdown.STARTER || 0}</span>
              <span className="font-semibold text-indigo-600">G: {overview.plan_breakdown.GROWTH || 0}</span>
              <span className="font-semibold text-amber-600">E: {overview.plan_breakdown.ENTERPRISE || 0}</span>
            </p>
          </div>
        </div>
      )}

      {/* Tenants Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-semibold text-sm text-slate-800 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-500" /> Registered Tenant Workspaces
          </h2>
        </div>
        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading platform tenants...</div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Plan Tier</th>
                  <th className="px-4 py-3">Sites Quota</th>
                  <th className="px-4 py-3">Users Quota</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tenants.map((t) => {
                  const active = Boolean(t.is_active);
                  const isCurrent = user?.company_id === t.id;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 flex items-center gap-2">
                          {t.name}
                          {isCurrent && (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-indigo-100 text-indigo-700">
                              ACTIVE VIEW
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {t.slug} {t.gstin ? `· GSTIN: ${t.gstin}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-slate-100 text-slate-700">
                          {t.plan_tier}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {t.site_count} / {t.max_sites}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {t.user_count} / {t.max_users}
                      </td>
                      <td className="px-4 py-3">
                        {active ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-emerald-100 text-emerald-700">
                            <CheckCircle2 className="w-3 h-3" /> Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-rose-100 text-rose-700">
                            <Ban className="w-3 h-3" /> Suspended
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSwitchWorkspace(t.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" /> Switch
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200"
                          >
                            <Settings2 className="w-3.5 h-3.5" /> Plan
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSuspend(t)}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                              active
                                ? 'text-rose-600 hover:bg-rose-50'
                                : 'text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {active ? 'Suspend' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Onboard Tenant Modal */}
      {showOnboard && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleOnboard}
            className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-900">Onboard New Construction Tenant</h3>
              <button type="button" onClick={() => setShowOnboard(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Company Name *</label>
                <input
                  required
                  value={onboardForm.company_name}
                  onChange={(e) => setOnboardForm({ ...onboardForm, company_name: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                  placeholder="e.g. Kaveri Infra & Builders Pvt Ltd"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">GSTIN</label>
                <input
                  value={onboardForm.gstin}
                  onChange={(e) => setOnboardForm({ ...onboardForm, gstin: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Plan Tier</label>
                <select
                  value={onboardForm.plan_tier}
                  onChange={(e) => {
                    const tier = e.target.value;
                    const presets: Record<string, [string, string]> = {
                      STARTER: ['3', '10'],
                      GROWTH: ['15', '50'],
                      ENTERPRISE: ['999', '500'],
                    };
                    setOnboardForm({
                      ...onboardForm,
                      plan_tier: tier,
                      max_sites: presets[tier][0],
                      max_users: presets[tier][1],
                    });
                  }}
                  className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="STARTER">STARTER</option>
                  <option value="GROWTH">GROWTH</option>
                  <option value="ENTERPRISE">ENTERPRISE</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Max Sites</label>
                <input
                  type="number"
                  min={1}
                  value={onboardForm.max_sites}
                  onChange={(e) => setOnboardForm({ ...onboardForm, max_sites: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Max Users</label>
                <input
                  type="number"
                  min={1}
                  value={onboardForm.max_users}
                  onChange={(e) => setOnboardForm({ ...onboardForm, max_users: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2 border-t pt-3 mt-1">
                <p className="text-xs font-semibold text-slate-700 mb-2">Initial Company Admin Credentials</p>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Admin Full Name *</label>
                <input
                  required
                  value={onboardForm.admin_name}
                  onChange={(e) => setOnboardForm({ ...onboardForm, admin_name: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Admin Email *</label>
                <input
                  required
                  type="email"
                  value={onboardForm.admin_email}
                  onChange={(e) => setOnboardForm({ ...onboardForm, admin_email: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Temporary Password *</label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={onboardForm.admin_password}
                  onChange={(e) => setOnboardForm({ ...onboardForm, admin_password: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowOnboard(false)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
              >
                Create Tenant
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Plan & Quotas Modal */}
      {editTenant && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdateTenant}
            className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-900">Edit Plan &amp; Quotas — {editTenant.name}</h3>
              <button type="button" onClick={() => setEditTenant(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Plan Tier</label>
                <select
                  value={editForm.plan_tier}
                  onChange={(e) => setEditForm({ ...editForm, plan_tier: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="STARTER">STARTER</option>
                  <option value="GROWTH">GROWTH</option>
                  <option value="ENTERPRISE">ENTERPRISE</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Max Sites</label>
                <input
                  type="number"
                  min={1}
                  value={editForm.max_sites}
                  onChange={(e) => setEditForm({ ...editForm, max_sites: Number(e.target.value) })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Max Users</label>
                <input
                  type="number"
                  min={1}
                  value={editForm.max_users}
                  onChange={(e) => setEditForm({ ...editForm, max_users: Number(e.target.value) })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Subscription Renewal / Expiry</label>
                <input
                  type="date"
                  value={editForm.subscription_expires_at}
                  onChange={(e) => setEditForm({ ...editForm, subscription_expires_at: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTenant(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
              >
                Save Quotas
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
