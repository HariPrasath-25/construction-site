import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, Pencil } from 'lucide-react';
import { apiClient } from '../api/client';
import { PermissionGate } from '../components/PermissionGate';
import { Pagination } from '../components/Pagination';

interface Party {
  id: number;
  name: string;
  party_type: string;
  trade_category?: string | null;
  phone?: string | null;
  gstin?: string | null;
  total_paid: number;
  total_received: number;
}

export const PartiesPage: React.FC = () => {
  const [parties, setParties] = useState<Party[]>([]);
  const [name, setName] = useState('');
  const [partyType, setPartyType] = useState('SUBCONTRACTOR');
  const [trade, setTrade] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');

  const [filterType, setFilterType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [editing, setEditing] = useState<Party | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    party_type: 'SUBCONTRACTOR',
    trade_category: '',
    phone: '',
    gstin: '',
  });

  const load = (targetPage = page, targetSize = pageSize) => {
    const params = new URLSearchParams({
      page: String(targetPage),
      page_size: String(targetSize),
    });
    if (filterType) params.set('party_type', filterType);
    if (search.trim()) params.set('search', search.trim());

    apiClient.get(`/api/v1/parties?${params.toString()}`).then((r) => {
      setParties(r.data.items || []);
      setTotal(r.data.total || 0);
      setTotalPages(r.data.total_pages || 1);
    });
  };

  useEffect(() => {
    load(page, pageSize);
  }, [filterType, page, pageSize]);

  const addParty = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiClient.post('/api/v1/parties', {
      name: name.trim(),
      party_type: partyType,
      trade_category: trade.trim() || null,
      phone: phone.trim() || null,
      gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
    });
    setName('');
    setTrade('');
    setPhone('');
    setGstin('');
    setPage(1);
    load(1, pageSize);
  };

  const openEdit = (p: Party) => {
    setEditing(p);
    setEditForm({
      name: p.name,
      party_type: p.party_type,
      trade_category: p.trade_category || '',
      phone: p.phone || '',
      gstin: p.gstin || '',
    });
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    await apiClient.patch(`/api/v1/parties/${editing.id}`, {
      name: editForm.name.trim(),
      party_type: editForm.party_type,
      trade_category: editForm.trade_category.trim() || null,
      phone: editForm.phone.trim() || null,
      gstin: editForm.gstin.trim() ? editForm.gstin.trim().toUpperCase() : null,
    });
    setEditing(null);
    load();
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Vendors & Subcontractors</h1>
        <p className="text-sm text-slate-500">Directory of material suppliers, subcontractors, clients, and staff</p>
      </div>

      <PermissionGate permission="party:create">
        <form onSubmit={addParty} className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-6 gap-3">
          <input
            type="text"
            required
            placeholder="Party Name (e.g., Vinayaga Steel)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm md:col-span-2"
          />
          <select
            value={partyType}
            onChange={(e) => setPartyType(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="SUBCONTRACTOR">Subcontractor</option>
            <option value="VENDOR">Material Vendor</option>
            <option value="CLIENT">Client</option>
            <option value="STAFF">Site Staff</option>
          </select>
          <input
            type="text"
            placeholder="Trade (Mason, Steel...)"
            value={trade}
            onChange={(e) => setTrade(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="GSTIN"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              className="border rounded-lg px-3 py-2 text-sm w-full uppercase"
            />
            <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 shrink-0">
              Add
            </button>
          </div>
        </form>
      </PermissionGate>

      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          placeholder="Search name, trade, phone, GSTIN..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              setPage(1);
              load(1, pageSize);
            }
          }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white flex-1 min-w-[200px]"
        />
        <select
          value={filterType}
          onChange={(e) => {
            setFilterType(e.target.value);
            setPage(1);
          }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">All Party Types</option>
          <option value="SUBCONTRACTOR">Subcontractors</option>
          <option value="VENDOR">Material Vendors</option>
          <option value="CLIENT">Clients</option>
          <option value="STAFF">Site Staff</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setPage(1);
            load(1, pageSize);
          }}
          className="px-4 py-2 bg-slate-800 text-white text-sm rounded-lg"
        >
          Search
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b">
              <tr>
                <th className="p-3">Name</th>
                <th className="p-3">Type</th>
                <th className="p-3">Trade</th>
                <th className="p-3">Phone / GSTIN</th>
                <th className="p-3 text-right">Total Paid</th>
                <th className="p-3 text-right">Total Received</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {parties.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    No parties found.
                  </td>
                </tr>
              ) : (
                parties.map((p) => (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="p-3 font-medium text-slate-900">
                      <Link to={`/parties/${p.id}/statement`} className="hover:text-indigo-600">
                        {p.name}
                      </Link>
                    </td>
                    <td className="p-3 text-xs">{p.party_type}</td>
                    <td className="p-3 text-slate-600">{p.trade_category || '—'}</td>
                    <td className="p-3 text-xs text-slate-600">
                      <div>{p.phone || '—'}</div>
                      {p.gstin && <div className="font-mono text-slate-400">{p.gstin}</div>}
                    </td>
                    <td className="p-3 text-right font-medium">₹{Number(p.total_paid).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right text-emerald-600">₹{Number(p.total_received).toLocaleString('en-IN')}</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <PermissionGate permission="invoice:view">
                          <Link
                            to={`/parties/${p.id}/statement`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" /> Statement
                          </Link>
                        </PermissionGate>
                        <PermissionGate permission="party:create">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 rounded hover:bg-indigo-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </PermissionGate>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </div>

      {editing && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">Edit Party</h2>
              <button onClick={() => setEditing(null)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            <form onSubmit={saveEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                  <select
                    value={editForm.party_type}
                    onChange={(e) => setEditForm({ ...editForm, party_type: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="SUBCONTRACTOR">Subcontractor</option>
                    <option value="VENDOR">Material Vendor</option>
                    <option value="CLIENT">Client</option>
                    <option value="STAFF">Site Staff</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Trade</label>
                  <input
                    type="text"
                    value={editForm.trade_category}
                    onChange={(e) => setEditForm({ ...editForm, trade_category: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Phone</label>
                  <input
                    type="text"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">GSTIN</label>
                  <input
                    type="text"
                    value={editForm.gstin}
                    onChange={(e) => setEditForm({ ...editForm, gstin: e.target.value.toUpperCase() })}
                    className="w-full border rounded-lg px-3 py-2 text-sm uppercase"
                  />
                </div>
              </div>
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
