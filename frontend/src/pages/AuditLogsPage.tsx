import React, { useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { Pagination } from '../components/Pagination';

interface AuditRow {
  id: number;
  action: string;
  entity_type: string;
  entity_id: number;
  payload: Record<string, any> | null;
  created_at: string;
  actor_name?: string;
  actor_email?: string;
}

export const AuditLogsPage: React.FC = () => {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [entityType, setEntityType] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const loadLogs = (targetPage = page, targetSize = pageSize) => {
    const params = new URLSearchParams({
      page: String(targetPage),
      page_size: String(targetSize),
    });
    if (entityType) params.set('entity_type', entityType);
    if (search.trim()) params.set('search', search.trim());

    apiClient.get(`/api/v1/audit-logs?${params.toString()}`).then((r) => {
      setRows(r.data.items || []);
      setTotal(r.data.total || 0);
      setTotalPages(r.data.total_pages || 1);
    });
  };

  useEffect(() => {
    loadLogs(page, pageSize);
  }, [entityType, page, pageSize]);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Audit Logs</h1>
        <p className="text-sm text-slate-500">Immutable record of site, party, ledger, and team actions</p>
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          placeholder="Search actor or action..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              setPage(1);
              loadLogs(1, pageSize);
            }
          }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white flex-1 min-w-[200px]"
        />
        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">All Entities</option>
          <option value="ledger_entry">Ledger Entries</option>
          <option value="site">Sites</option>
          <option value="party">Parties</option>
          <option value="user">Users</option>
          <option value="company">Company</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setPage(1);
            loadLogs(1, pageSize);
          }}
          className="px-4 py-2 bg-slate-800 text-white text-sm rounded-lg"
        >
          Filter
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b">
              <tr>
                <th className="p-3">Timestamp</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Action</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-400">
                    No audit records found.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="border-b last:border-0 align-top">
                    <td className="p-3 whitespace-nowrap text-xs text-slate-600">
                      {new Date(row.created_at).toLocaleString('en-IN')}
                    </td>
                    <td className="p-3">
                      <p className="font-medium text-slate-900">{row.actor_name || 'System'}</p>
                      {row.actor_email && <p className="text-xs text-slate-500">{row.actor_email}</p>}
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded text-xs font-mono font-semibold">
                        {row.action}
                      </span>
                    </td>
                    <td className="p-3 text-xs text-slate-600 whitespace-nowrap">
                      {row.entity_type} #{row.entity_id}
                    </td>
                    <td className="p-3 text-xs font-mono text-slate-600 max-w-md break-all">
                      {row.payload ? JSON.stringify(row.payload) : '—'}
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
    </div>
  );
};
