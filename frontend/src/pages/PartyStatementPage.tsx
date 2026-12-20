import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download } from 'lucide-react';
import { apiClient } from '../api/client';

interface StatementData {
  party: {
    id: number;
    name: string;
    party_type: string;
    trade_category?: string | null;
    phone?: string | null;
    gstin?: string | null;
  };
  summary: {
    total_billed: number;
    total_settled: number;
    total_retention_held: number;
    total_tds: number;
    closing_balance: number;
  };
  lines: Array<{
    date: string;
    kind: string;
    site_name: string;
    ref_no?: string | null;
    description: string;
    debit: number;
    credit: number;
    running_balance: number;
  }>;
}

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(val);

export const PartyStatementPage: React.FC = () => {
  const { partyId } = useParams<{ partyId: string }>();
  const [data, setData] = useState<StatementData | null>(null);

  useEffect(() => {
    if (!partyId) return;
    apiClient.get<StatementData>(`/api/v1/invoices/party-statement/${partyId}`).then((r) => setData(r.data));
  }, [partyId]);

  const downloadCsv = async () => {
    if (!partyId || !data) return;
    const res = await apiClient.get(`/api/v1/invoices/party-statement/${partyId}?format=csv`, {
      responseType: 'blob',
    });
    const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `statement_${data.party.name.replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  if (!data) return <div className="p-8 text-slate-500">Loading party statement...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/parties" className="inline-flex items-center gap-1.5 text-xs text-indigo-600 hover:underline mb-2">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Vendors & Subcontractors
          </Link>
          <h1 className="text-2xl font-bold text-slate-900">{data.party.name}</h1>
          <p className="text-sm text-slate-500">
            {data.party.party_type} {data.party.trade_category ? `• ${data.party.trade_category}` : ''}
            {data.party.gstin ? ` • GSTIN: ${data.party.gstin}` : ''}
            {data.party.phone ? ` • ${data.party.phone}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={downloadCsv}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-800 text-white text-sm font-medium rounded-lg hover:bg-slate-900"
        >
          <Download className="w-4 h-4" /> Export CSV Statement
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Total Billed (Net)</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{formatINR(data.summary.total_billed)}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Total Cashbook Settled</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">{formatINR(data.summary.total_settled)}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Retention / TDS</p>
          <p className="text-sm font-bold text-slate-800 mt-1">
            Ret: {formatINR(data.summary.total_retention_held)}
          </p>
          <p className="text-xs text-slate-500">TDS: {formatINR(data.summary.total_tds)}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Closing Balance</p>
          <p className={`text-xl font-bold mt-1 ${data.summary.closing_balance > 0 ? 'text-rose-600' : 'text-indigo-600'}`}>
            {formatINR(Math.abs(data.summary.closing_balance))}
          </p>
          <p className="text-xs text-slate-500">
            {data.summary.closing_balance > 0 ? 'Payable to party' : data.summary.closing_balance < 0 ? 'Receivable / Advance' : 'Settled'}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 text-xs text-slate-500 border-b">
            <tr>
              <th className="p-3">Date</th>
              <th className="p-3">Site</th>
              <th className="p-3">Description / Ref</th>
              <th className="p-3 text-right">Debit</th>
              <th className="p-3 text-right">Credit</th>
              <th className="p-3 text-right">Running Balance</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-400">
                  No invoices or approved transactions recorded for this party yet.
                </td>
              </tr>
            ) : (
              data.lines.map((line, idx) => (
                <tr key={idx} className="border-b last:border-0">
                  <td className="p-3 whitespace-nowrap text-xs text-slate-600">{line.date}</td>
                  <td className="p-3 text-slate-800">{line.site_name}</td>
                  <td className="p-3">
                    <p className="text-slate-900">{line.description}</p>
                    {line.ref_no && <p className="text-xs font-mono text-slate-400">{line.ref_no}</p>}
                  </td>
                  <td className="p-3 text-right font-medium text-slate-800">
                    {line.debit > 0 ? formatINR(line.debit) : '—'}
                  </td>
                  <td className="p-3 text-right font-medium text-emerald-700">
                    {line.credit > 0 ? formatINR(line.credit) : '—'}
                  </td>
                  <td className="p-3 text-right font-semibold text-slate-900">
                    {formatINR(line.running_balance)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
