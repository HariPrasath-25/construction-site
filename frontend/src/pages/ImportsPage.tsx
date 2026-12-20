import React, { useEffect, useState } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  History,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { downloadBlob } from '../utils/download';
import { getApiErrorMessage } from '../utils/format';

interface TemplateMeta {
  entity_type: string;
  label: string;
  columns: string[];
  notes: string;
}

interface SiteOption {
  id: number;
  site_code: string;
  name: string;
}

interface ImportJob {
  id: number;
  entity_type: string;
  filename: string;
  total_rows: number;
  imported_rows: number;
  failed_rows: number;
  status: string;
  error_summary: string | null;
  uploaded_by_name: string;
  created_at: string;
}

export const ImportsPage: React.FC = () => {
  const [templates, setTemplates] = useState<TemplateMeta[]>([]);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [jobs, setJobs] = useState<ImportJob[]>([]);
  const [entityType, setEntityType] = useState<string>('PARTIES');
  const [defaultSiteId, setDefaultSiteId] = useState<string>('');
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadInitial = async () => {
    try {
      const [tplRes, siteRes, jobsRes] = await Promise.all([
        apiClient.get('/api/v1/imports/templates'),
        apiClient.get('/api/v1/sites'),
        apiClient.get('/api/v1/imports/jobs'),
      ]);
      setTemplates(tplRes.data || []);
      setSites(siteRes.data || []);
      setJobs(jobsRes.data || []);
    } catch {
      setError('Failed to load bulk import configuration');
    }
  };

  useEffect(() => {
    loadInitial();
  }, []);

  const selectedTemplate = templates.find((t) => t.entity_type === entityType);

  const downloadTemplate = async (fmt: 'xlsx' | 'csv') => {
    try {
      await downloadBlob(
        `/api/v1/imports/templates/${entityType}`,
        `template_${entityType.toLowerCase()}.${fmt}`,
        { format: fmt }
      );
    } catch {
      setError('Could not download template');
    }
  };

  const runUpload = async (dryRun: boolean) => {
    if (!file) {
      setError('Please select a .xlsx or .csv file first.');
      return;
    }
    setSubmitting(true);
    setError('');
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('entity_type', entityType);
      fd.append('file', file);
      fd.append('dry_run', dryRun ? 'true' : 'false');
      if (defaultSiteId) fd.append('default_site_id', defaultSiteId);

      const res = await apiClient.post('/api/v1/imports/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResult(res.data);
      if (!dryRun) {
        const jobsRes = await apiClient.get('/api/v1/imports/jobs');
        setJobs(jobsRes.data || []);
      }
    } catch (err: any) {
      setError(getApiErrorMessage(err, 'Import failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <UploadCloud className="w-6 h-6 text-indigo-600" />
          Bulk Excel &amp; CSV Importer
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Migrate legacy spreadsheets for Parties, BOQ items, Cashbook Ledger, Workers, and Material Catalogs with dry-run validation.
        </p>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {/* Entity Type Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {templates.map((tpl) => {
          const active = tpl.entity_type === entityType;
          return (
            <button
              key={tpl.entity_type}
              type="button"
              onClick={() => {
                setEntityType(tpl.entity_type);
                setResult(null);
              }}
              className={`text-left p-3.5 rounded-xl border transition ${
                active
                  ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <p className={`text-xs font-bold uppercase ${active ? 'text-indigo-700' : 'text-slate-500'}`}>
                {tpl.entity_type.replace('_', ' ')}
              </p>
              <p className="text-sm font-semibold text-slate-900 mt-1">{tpl.label}</p>
            </button>
          );
        })}
      </div>

      {/* Upload & Validation Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-4">
          <div>
            <h2 className="font-semibold text-slate-900">
              {selectedTemplate?.label || entityType}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{selectedTemplate?.notes}</p>
            {selectedTemplate && (
              <p className="text-xs text-slate-600 mt-1.5">
                <span className="font-medium">Columns:</span>{' '}
                <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs">
                  {selectedTemplate.columns.join(', ')}
                </code>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadTemplate('xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg hover:bg-emerald-100"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Sample .xlsx
            </button>
            <button
              type="button"
              onClick={() => downloadTemplate('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-200"
            >
              <Download className="w-3.5 h-3.5" /> Sample .csv
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Select Excel (.xlsx) or CSV (.csv) File
            </label>
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setResult(null);
              }}
              className="block w-full text-sm text-slate-700 border border-slate-300 rounded-lg p-2 bg-slate-50"
            />
          </div>
          {(entityType === 'BOQ_ITEMS' || entityType === 'LEDGER' || entityType === 'WORKERS') && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Default Site (if site_code omitted)
              </label>
              <select
                value={defaultSiteId}
                onChange={(e) => setDefaultSiteId(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="">Use site_code column</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.site_code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            disabled={!file || submitting}
            onClick={() => runUpload(true)}
            className="px-4 py-2 text-sm font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-50"
          >
            {submitting ? 'Processing...' : '1. Validate File (Dry Run)'}
          </button>
          <button
            type="button"
            disabled={!file || submitting}
            onClick={() => runUpload(false)}
            className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting ? 'Importing...' : '2. Confirm & Import Rows'}
          </button>
        </div>

        {/* Validation / Import Result Box */}
        {result && (
          <div
            className={`mt-4 p-4 rounded-xl border ${
              result.failed_rows === 0
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-amber-50 border-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
              {result.failed_rows === 0 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              )}
              {result.dry_run
                ? `Dry-Run Validation: ${result.valid_rows} valid / ${result.failed_rows} invalid out of ${result.total_rows} rows`
                : `Import ${result.status}: ${result.imported_rows} imported, ${result.failed_rows} failed out of ${result.total_rows} rows`}
            </div>
            {result.errors && result.errors.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-rose-700 max-h-44 overflow-auto">
                {result.errors.map((e: any, i: number) => (
                  <li key={i}>
                    <strong>Row {e.row}:</strong> {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Import History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          <h2 className="font-semibold text-sm text-slate-800">Recent Bulk Import History</h2>
        </div>
        <div className="overflow-x-auto">
          {jobs.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">No bulk imports run yet.</div>
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Entity</th>
                  <th className="px-4 py-2.5">Filename</th>
                  <th className="px-4 py-2.5">Imported / Total</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Uploaded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(j.created_at).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{j.entity_type}</td>
                    <td className="px-4 py-2.5 text-slate-600">{j.filename}</td>
                    <td className="px-4 py-2.5">
                      {j.imported_rows} / {j.total_rows}
                      {j.failed_rows > 0 && (
                        <span className="text-rose-600 text-xs ml-1">({j.failed_rows} failed)</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                          j.status === 'COMPLETED'
                            ? 'bg-emerald-100 text-emerald-700'
                            : j.status === 'PARTIAL'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {j.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{j.uploaded_by_name}</td>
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
