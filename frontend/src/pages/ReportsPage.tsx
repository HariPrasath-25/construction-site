import React, { useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Download,
  RefreshCw,
  BarChart3,
  Filter,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { downloadBlob } from '../utils/download';
import { getApiErrorMessage } from '../utils/format';

interface ReportMeta {
  report_type: string;
  title: string;
  description: string;
  formats: string[];
}

interface SiteOption {
  id: number;
  site_code: string;
  name: string;
}

interface PreviewResponse {
  report_type: string;
  title: string;
  generated_at: string;
  columns: string[];
  summary: Record<string, number | string>;
  row_count: number;
  rows: Record<string, any>[];
}

const formatCurrencyOrNum = (key: string, val: any): string => {
  if (val === null || val === undefined) return '-';
  if (typeof val === 'number') {
    const lower = key.toLowerCase();
    if (lower.includes('pct') || lower.includes('%')) return `${val.toFixed(1)}%`;
    if (lower.includes('qty') || lower.includes('stock') || lower.includes('level') || lower.includes('days') || lower.includes('workers') || lower.includes('count') || lower.includes('overdue')) {
      return val.toLocaleString('en-IN');
    }
    return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return String(val);
};

export const ReportsPage: React.FC = () => {
  const [catalog, setCatalog] = useState<ReportMeta[]>([]);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [selectedType, setSelectedType] = useState<string>('site_pnl');
  const [siteId, setSiteId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiClient.get('/api/v1/reports/catalog'),
      apiClient.get('/api/v1/sites'),
    ])
      .then(([catRes, siteRes]) => {
        setCatalog(catRes.data || []);
        setSites(siteRes.data || []);
      })
      .catch(() => setError('Failed to load report catalog'));
  }, []);

  const loadPreview = async (type = selectedType) => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string> = {};
      if (siteId) params.site_id = siteId;
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;
      const res = await apiClient.get(`/api/v1/reports/preview/${type}`, { params });
      setPreview(res.data);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to generate report preview');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPreview(selectedType);
  }, [selectedType, siteId, startDate, endDate]);

  const handleExport = async (fmt: 'pdf' | 'xlsx' | 'csv') => {
    setExporting(fmt);
    setError('');
    try {
      const params: Record<string, string> = { format: fmt };
      if (siteId) params.site_id = siteId;
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;
      await downloadBlob(
        `/api/v1/reports/export/${selectedType}`,
        `${selectedType}_${new Date().toISOString().slice(0, 10)}.${fmt}`,
        params
      );
    } catch (err: any) {
      setError(getApiErrorMessage(err, `Failed to export ${fmt.toUpperCase()}`));
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-indigo-600" />
            Executive Report Center
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Preview live construction financials, tax registers, and stock valuations — export as PDF, Excel, or CSV.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleExport('pdf')}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 text-white text-sm font-medium rounded-lg hover:bg-rose-700 disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            {exporting === 'pdf' ? 'Generating...' : 'Export PDF'}
          </button>
          <button
            onClick={() => handleExport('xlsx')}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {exporting === 'xlsx' ? 'Generating...' : 'Export Excel'}
          </button>
          <button
            onClick={() => handleExport('csv')}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 text-white text-sm font-medium rounded-lg hover:bg-slate-900 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {exporting === 'csv' ? 'Generating...' : 'Export CSV'}
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {/* Report Selector Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {catalog.map((rep) => {
          const active = rep.report_type === selectedType;
          return (
            <button
              key={rep.report_type}
              type="button"
              onClick={() => setSelectedType(rep.report_type)}
              className={`text-left p-4 rounded-xl border transition ${
                active
                  ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <p className={`font-semibold text-sm ${active ? 'text-indigo-900' : 'text-slate-900'}`}>
                {rep.title}
              </p>
              <p className="text-xs text-slate-500 mt-1 line-clamp-2">{rep.description}</p>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-4">
        <div className="flex items-center gap-2 text-slate-600 text-sm font-medium mr-2">
          <Filter className="w-4 h-4" /> Filters:
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Construction Site</label>
          <select
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm bg-white"
          >
            <option value="">All Accessible Sites</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.site_code} — {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Start Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">End Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setSiteId('');
            setStartDate('');
            setEndDate('');
          }}
          className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={() => loadPreview(selectedType)}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Summary KPIs */}
      {preview && Object.keys(preview.summary || {}).length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {Object.entries(preview.summary).map(([label, value]) => (
            <div key={label} className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {typeof value === 'number' && !label.toLowerCase().includes('items') && !label.toLowerCase().includes('sites') && !label.toLowerCase().includes('invoices') && !label.toLowerCase().includes('sheets') && !label.toLowerCase().includes('alerts') && !label.toLowerCase().includes('lines') && !label.toLowerCase().includes('man-days')
                  ? `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
                  : typeof value === 'number'
                  ? value.toLocaleString('en-IN')
                  : value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Preview Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-semibold text-slate-800 text-sm">
            {preview?.title || 'Report Preview'} ({preview?.row_count ?? 0} rows)
          </h2>
        </div>
        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading live report data...</div>
          ) : !preview || preview.rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No records found for the selected filters.</div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  {preview.columns.map((col) => (
                    <th key={col} className="px-4 py-3 font-semibold whitespace-nowrap">
                      {col.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {preview.columns.map((col) => {
                      const val = row[col];
                      const isBad = val === 'OVERRUN' || val === 'LOW_STOCK' || val === '90+ Days';
                      const isWarn = val === 'WARNING' || val === '61-90 Days';
                      return (
                        <td key={col} className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                          {isBad ? (
                            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-rose-100 text-rose-700">
                              {val}
                            </span>
                          ) : isWarn ? (
                            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-700">
                              {val}
                            </span>
                          ) : (
                            formatCurrencyOrNum(col, val)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
