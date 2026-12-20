import React, { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { apiClient } from '../api/client';
import { PasswordInput } from '../components/PasswordInput';

interface SiteOption {
  id: number;
  name: string;
  site_code: string;
}

interface TeamMember {
  id: number;
  full_name: string;
  email: string;
  role_name: string;
  is_active: boolean;
  assigned_site_ids: number[];
  assigned_sites: Array<{ id: number; name: string }>;
}

const ALL_SITE_ROLES = new Set(['COMPANY_ADMIN', 'ACCOUNTANT']);

export const TeamRolesPage: React.FC = () => {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [sites, setSites] = useState<SiteOption[]>([]);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleName, setRoleName] = useState('SITE_ENGINEER');
  const [selectedSiteIds, setSelectedSiteIds] = useState<number[]>([]);
  const [error, setError] = useState('');

  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [editRole, setEditRole] = useState('SITE_ENGINEER');
  const [editActive, setEditActive] = useState(true);
  const [editSiteIds, setEditSiteIds] = useState<number[]>([]);
  const [editError, setEditError] = useState('');

  const load = () => {
    apiClient.get<TeamMember[]>('/api/v1/users').then((r) => setMembers(r.data));
    apiClient.get<SiteOption[]>('/api/v1/sites').then((r) => setSites(r.data));
  };

  useEffect(() => {
    load();
  }, []);

  const toggleSite = (list: number[], setList: (v: number[]) => void, id: number) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/users', {
        full_name: fullName.trim(),
        email: email.trim(),
        password,
        role_name: roleName,
        assigned_site_ids: ALL_SITE_ROLES.has(roleName) ? [] : selectedSiteIds,
      });
      setFullName('');
      setEmail('');
      setPassword('');
      setSelectedSiteIds([]);
      load();
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to invite team member');
    }
  };

  const openEdit = (m: TeamMember) => {
    setEditing(m);
    setEditRole(m.role_name);
    setEditActive(m.is_active);
    setEditSiteIds(m.assigned_site_ids || []);
    setEditError('');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError('');
    try {
      await apiClient.patch(`/api/v1/users/${editing.id}`, {
        role_name: editRole,
        is_active: editActive,
        assigned_site_ids: ALL_SITE_ROLES.has(editRole) ? [] : editSiteIds,
      });
      setEditing(null);
      load();
    } catch (err: any) {
      setEditError(err.response?.data?.detail || 'Failed to update member');
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Team & RBAC Access Control</h1>
        <p className="text-sm text-slate-500">Invite staff, assign roles, and scope engineers to specific sites</p>
      </div>

      <form onSubmit={addMember} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
        <h2 className="text-sm font-semibold text-slate-800">Invite Team Member</h2>
        {error && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{error}</p>}

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            required
            placeholder="Full Name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          <PasswordInput
            required
            minLength={6}
            placeholder="Temp Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <select
            value={roleName}
            onChange={(e) => setRoleName(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="COMPANY_ADMIN">Company Admin</option>
            <option value="ACCOUNTANT">Accountant</option>
            <option value="PROJECT_MANAGER">Project Manager</option>
            <option value="SITE_ENGINEER">Site Engineer</option>
            <option value="VIEWER">Viewer</option>
          </select>
          <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700">
            Invite Member
          </button>
        </div>

        {!ALL_SITE_ROLES.has(roleName) && (
          <div className="pt-1">
            <p className="text-xs font-medium text-slate-600 mb-2">Assign Sites (required for site-scoped roles):</p>
            {sites.length === 0 ? (
              <p className="text-xs text-amber-700">No sites created yet. Create a site first under Construction Sites.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {sites.map((s) => (
                  <label
                    key={s.id}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                      selectedSiteIds.includes(s.id)
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-medium'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedSiteIds.includes(s.id)}
                      onChange={() => toggleSite(selectedSiteIds, setSelectedSiteIds, s.id)}
                      className="rounded text-indigo-600"
                    />
                    {s.name}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Email</th>
                <th className="p-3">Role</th>
                <th className="p-3">Assigned Sites</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="p-3 font-medium text-slate-900">{m.full_name}</td>
                  <td className="p-3 text-slate-600">{m.email}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded text-xs font-semibold">
                      {m.role_name}
                    </span>
                  </td>
                  <td className="p-3 text-xs text-slate-600">
                    {ALL_SITE_ROLES.has(m.role_name) ? (
                      <span className="text-slate-400">All Company Sites</span>
                    ) : m.assigned_sites?.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {m.assigned_sites.map((s) => (
                          <span key={s.id} className="px-2 py-0.5 bg-slate-100 rounded text-slate-700">
                            {s.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-amber-600">No sites assigned</span>
                    )}
                  </td>
                  <td className="p-3 text-xs">
                    <span className={m.is_active ? 'text-emerald-600 font-medium' : 'text-rose-600 font-medium'}>
                      {m.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      onClick={() => openEdit(m)}
                      className="p-1.5 text-slate-400 hover:text-indigo-600 rounded hover:bg-indigo-50"
                      title="Edit role & site assignments"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">Edit {editing.full_name}</h2>
              <button onClick={() => setEditing(null)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            {editError && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{editError}</p>}

            <form onSubmit={saveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Role</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="COMPANY_ADMIN">Company Admin</option>
                  <option value="ACCOUNTANT">Accountant</option>
                  <option value="PROJECT_MANAGER">Project Manager</option>
                  <option value="SITE_ENGINEER">Site Engineer</option>
                  <option value="VIEWER">Viewer</option>
                </select>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="rounded text-indigo-600"
                />
                Account Active (uncheck to suspend login)
              </label>

              {!ALL_SITE_ROLES.has(editRole) && (
                <div>
                  <p className="text-xs font-medium text-slate-600 mb-2">Assigned Sites</p>
                  <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                    {sites.map((s) => (
                      <label
                        key={s.id}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                          editSiteIds.includes(s.id)
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-medium'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={editSiteIds.includes(s.id)}
                          onChange={() => toggleSite(editSiteIds, setEditSiteIds, s.id)}
                          className="rounded text-indigo-600"
                        />
                        {s.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
