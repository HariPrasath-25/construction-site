import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Paperclip, Pencil } from 'lucide-react';
import { API_BASE_URL, apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { PermissionGate } from '../components/PermissionGate';
import { AddLedgerModal, EditableLedgerEntry } from '../components/AddLedgerModal';
import { Pagination } from '../components/Pagination';

interface LedgerRow extends EditableLedgerEntry {
  site_name: string;
  party_name?: string | null;
  boq_item_code?: string | null;
  boq_item_description?: string | null;
  created_by: number;
  created_by_name?: string;
  approved_by_name?: string | null;
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export const LedgerPage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [entries, setEntries] = useState<LedgerRow[]>([]);
  const [sites, setSites] = useState<Array<{ id: number; name: string }>>([]);

  const [siteFilter, setSiteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('approval_status') || '');
  const [typeFilter, setTypeFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editEntry, setEditEntry] = useState<EditableLedgerEntry | null>(null);

  const canApprove = user?.permissions.includes('*') || user?.permissions.includes('ledger:approve');

  useEffect(() => {
    apiClient.get('/api/v1/sites').then((r) => setSites(r.data));
  }, []);

  const loadEntries = (targetPage = page, targetSize = pageSize) => {
    const params = new URLSearchParams({
      page: String(targetPage),
      page_size: String(targetSize),
    });
    if (siteFilter) params.set('site_id', siteFilter);
    if (statusFilter) params.set('approval_status', statusFilter);
    if (typeFilter) params.set('entry_type', typeFilter);
    if (modeFilter) params.set('payment_mode', modeFilter);
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    if (search.trim()) params.set('search', search.trim());

    apiClient.get(`/api/v1/ledger/entries?${params.toString()}`).then((r) => {
      setEntries(r.data.items || []);
      setTotal(r.data.total || 0);
      setTotalPages(r.data.total_pages || 1);
    });
  };

  useEffect(() => {
    loadEntries(page, pageSize);
  }, [siteFilter, statusFilter, typeFilter, modeFilter, dateFrom, dateTo, page, pageSize]);

  const handleApprove = async (id: number) => {
    await apiClient.patch(`/api/v1/ledger/entries/${id}/approve`);
    loadEntries();
  };

  const handleReject = async (id: number) => {
    const reason = window.prompt('Optional rejection reason (shown to submitter):') || undefined;
    await apiClient.patch(`/api/v1/ledger/entries/${id}/reject`, { reason });
    loadEntries();
  };

  const clearFilters = () => {
    setSiteFilter('');
    setStatusFilter('');
    setTypeFilter('');
    setModeFilter('');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setPage(1);
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Unified Cashbook & Approvals</h1>
          <p className="text-sm text-slate-500">All site receipts, payouts, BOQ tags, bill proofs, and approvals</p>
        </div>
        <PermissionGate permission="ledger:create">
          <button
            onClick={() => {
              setEditEntry(null);
              setModalOpen(true);
            }}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            + New Entry
          </button>
        </PermissionGate>
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <input
            type="text"
            placeholder="Search particulars, BOQ, ref, party..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                loadEntries(1, pageSize);
              }
            }}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm lg:col-span-2"
          />
          <select
            value={siteFilter}
            onChange={(e) => {
              setSiteFilter(e.target.value);
              setPage(1);
            }}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="">All Sites</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending Approval</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="">All Types</option>
            <option value="PAYMENT">Payments</option>
            <option value="RECEIPT">Receipts</option>
          </select>
          <select
            value={modeFilter}
            onChange={(e) => {
              setModeFilter(e.target.value);
              setPage(1);
            }}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="">All Modes</option>
            {['NEFT', 'RTGS', 'UPI', 'CASH', 'CHEQUE', 'IMPS'].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="text-slate-500">Date range:</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => {
              setPage(1);
              loadEntries(1, pageSize);
            }}
            className="px-3 py-1.5 bg-slate-800 text-white rounded-lg"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={clearFilters}
            className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
          >
            Reset
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b">
              <tr>
                <th className="p-3">Date</th>
                <th className="p-3">Site</th>
                <th className="p-3">Particulars / Party / BOQ</th>
                <th className="p-3">Mode / Ref</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    No ledger entries match the current filters.
                  </td>
                </tr>
              ) : (
                entries.map((e) => {
                  const canEdit =
                    e.approval_status !== 'APPROVED' &&
                    (e.created_by === user?.id || canApprove);

                  return (
                    <tr key={e.id} className="border-b last:border-0 align-top">
                      <td className="p-3 whitespace-nowrap text-xs text-slate-700">{e.txn_date}</td>
                      <td className="p-3 font-medium text-slate-800">{e.site_name}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-900">{e.particulars}</span>
                          {e.bill_attachment_url && (
                            <a
                              href={`${API_BASE_URL}${e.bill_attachment_url}`}
                              target="_blank"
                              rel="noreferrer"
                              title="View bill attachment"
                              className="text-indigo-600 hover:text-indigo-800"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          {e.party_name && <span className="text-xs text-slate-500">{e.party_name}</span>}
                          {e.boq_item_code && (
                            <span className="text-[11px] font-mono px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded">
                              {e.boq_item_code}
                            </span>
                          )}
                        </div>
                        {e.remarks && <p className="text-xs text-slate-400 mt-0.5">{e.remarks}</p>}
                      </td>
                      <td className="p-3 text-xs text-slate-600">
                        {e.payment_mode} {e.ref_no ? `• ${e.ref_no}` : ''}
                      </td>
                      <td className={`p-3 text-right font-semibold whitespace-nowrap ${e.entry_type === 'RECEIPT' ? 'text-emerald-600' : 'text-slate-900'}`}>
                        {e.entry_type === 'RECEIPT' ? '+' : '-'}₹{Number(e.amount).toLocaleString('en-IN')}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          e.approval_status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700' :
                          e.approval_status === 'PENDING' ? 'bg-amber-50 text-amber-700' :
                          'bg-rose-50 text-rose-700'
                        }`}>
                          {e.approval_status}
                        </span>
                        {e.approved_by_name && (
                          <p className="text-[11px] text-slate-400 mt-0.5">by {e.approved_by_name}</p>
                        )}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditEntry(e);
                                setModalOpen(true);
                              }}
                              className="p-1 text-slate-500 hover:text-indigo-600 rounded hover:bg-indigo-50"
                              title="Edit / Resubmit"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {e.approval_status === 'PENDING' && (
                            <PermissionGate permission="ledger:approve">
                              <button
                                onClick={() => handleApprove(e.id)}
                                className="text-xs px-2.5 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-700"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => handleReject(e.id)}
                                className="text-xs px-2.5 py-1 bg-rose-600 text-white rounded hover:bg-rose-700"
                              >
                                Reject
                              </button>
                            </PermissionGate>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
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

      <AddLedgerModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditEntry(null);
        }}
        onSaved={() => loadEntries()}
        editEntry={editEntry}
      />
    </div>
  );
};
