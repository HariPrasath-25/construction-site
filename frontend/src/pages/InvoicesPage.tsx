import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Paperclip, Plus, Upload, Trash2 } from 'lucide-react';
import { API_BASE_URL, apiClient } from '../api/client';
import { PermissionGate } from '../components/PermissionGate';
import { Pagination } from '../components/Pagination';

interface InvoiceRow {
  id: number;
  site_id: number;
  site_name: string;
  party_id: number;
  party_name: string;
  party_gstin?: string | null;
  boq_item_code?: string | null;
  invoice_type: 'PAYABLE' | 'RECEIVABLE';
  invoice_no: string;
  invoice_date: string;
  due_date?: string | null;
  subtotal: number;
  gst_rate: number;
  gst_type: string;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  tds_rate: number;
  tds_amount: number;
  retention_pct: number;
  retention_amount: number;
  gross_total: number;
  net_payable: number;
  paid_amount: number;
  balance_due: number;
  days_overdue: number;
  status: 'UNPAID' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  bill_attachment_url?: string | null;
}

interface AgingBucket {
  current: number;
  days_1_30: number;
  days_31_60: number;
  days_60_plus: number;
}

interface InvoiceSummary {
  total_payable_due: number;
  total_receivable_due: number;
  total_tds_deducted: number;
  total_retention_held: number;
  total_gst_input: number;
  total_gst_output: number;
  aging: {
    PAYABLE: AgingBucket;
    RECEIVABLE: AgingBucket;
  };
}

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

const statusStyle: Record<string, string> = {
  UNPAID: 'bg-rose-50 text-rose-700',
  PARTIAL: 'bg-amber-50 text-amber-700',
  PAID: 'bg-emerald-50 text-emerald-700',
  CANCELLED: 'bg-slate-100 text-slate-500',
};

export const InvoicesPage: React.FC = () => {
  const [summary, setSummary] = useState<InvoiceSummary | null>(null);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [sites, setSites] = useState<Array<{ id: number; name: string }>>([]);
  const [parties, setParties] = useState<Array<{ id: number; name: string; party_type: string }>>([]);
  const [boqItems, setBoqItems] = useState<Array<{ id: number; item_code: string; description: string }>>([]);

  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [siteFilter, setSiteFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    invoice_type: 'PAYABLE',
    site_id: '',
    party_id: '',
    boq_item_id: '',
    invoice_no: '',
    invoice_date: new Date().toISOString().slice(0, 10),
    due_date: '',
    subtotal: '',
    gst_rate: '18',
    gst_type: 'INTRA_STATE',
    tds_rate: '2',
    retention_pct: '0',
    bill_attachment_url: '',
    notes: '',
  });

  // Settle modal
  const [settling, setSettling] = useState<InvoiceRow | null>(null);
  const [settleError, setSettleError] = useState('');
  const [settleForm, setSettleForm] = useState({
    amount: '',
    txn_date: new Date().toISOString().slice(0, 10),
    payment_mode: 'NEFT',
    ref_no: '',
    remarks: '',
  });

  useEffect(() => {
    apiClient.get('/api/v1/sites').then((r) => setSites(r.data));
    apiClient.get('/api/v1/parties?page_size=500').then((r) => setParties(r.data.items || []));
  }, []);

  useEffect(() => {
    if (!createOpen || !form.site_id) {
      setBoqItems([]);
      return;
    }
    apiClient
      .get(`/api/v1/sites/${form.site_id}/boq`)
      .then((r) => setBoqItems(r.data.items || []))
      .catch(() => setBoqItems([]));
  }, [createOpen, form.site_id]);

  const loadData = (targetPage = page, targetSize = pageSize) => {
    const sumQs = siteFilter ? `?site_id=${siteFilter}` : '';
    apiClient.get<InvoiceSummary>(`/api/v1/invoices/summary${sumQs}`).then((r) => setSummary(r.data));

    const params = new URLSearchParams({ page: String(targetPage), page_size: String(targetSize) });
    if (typeFilter) params.set('invoice_type', typeFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (siteFilter) params.set('site_id', siteFilter);
    if (search.trim()) params.set('search', search.trim());

    apiClient.get(`/api/v1/invoices?${params.toString()}`).then((r) => {
      setRows(r.data.items || []);
      setTotal(r.data.total || 0);
      setTotalPages(r.data.total_pages || 1);
    });
  };

  useEffect(() => {
    loadData(page, pageSize);
  }, [typeFilter, statusFilter, siteFilter, page, pageSize]);

  // Live preview math
  const subNum = Number(form.subtotal || 0);
  const gstPct = form.gst_type === 'EXEMPT' ? 0 : Number(form.gst_rate || 0);
  const gstAmt = (subNum * gstPct) / 100;
  const tdsAmt = (subNum * Number(form.tds_rate || 0)) / 100;
  const retAmt = (subNum * Number(form.retention_pct || 0)) / 100;
  const grossPreview = subNum + gstAmt;
  const netPreview = grossPreview - tdsAmt - retAmt;

  const handleBillUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiClient.post('/api/v1/uploads/bill', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setForm((prev) => ({ ...prev, bill_attachment_url: res.data.url }));
    } catch (err: any) {
      setCreateError(err.response?.data?.detail || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    try {
      await apiClient.post('/api/v1/invoices', {
        site_id: Number(form.site_id),
        party_id: Number(form.party_id),
        boq_item_id: form.boq_item_id ? Number(form.boq_item_id) : null,
        invoice_type: form.invoice_type,
        invoice_no: form.invoice_no.trim(),
        invoice_date: form.invoice_date,
        due_date: form.due_date || null,
        subtotal: Number(form.subtotal),
        gst_rate: Number(form.gst_rate),
        gst_type: form.gst_type,
        tds_rate: Number(form.tds_rate || 0),
        retention_pct: Number(form.retention_pct || 0),
        bill_attachment_url: form.bill_attachment_url || null,
        notes: form.notes.trim() || null,
      });
      setCreateOpen(false);
      setPage(1);
      loadData(1, pageSize);
    } catch (err: any) {
      setCreateError(err.response?.data?.detail || 'Failed to create invoice');
    }
  };

  const openSettle = (inv: InvoiceRow) => {
    setSettling(inv);
    setSettleError('');
    setSettleForm({
      amount: String(inv.balance_due),
      txn_date: new Date().toISOString().slice(0, 10),
      payment_mode: 'NEFT',
      ref_no: '',
      remarks: '',
    });
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settling) return;
    setSettleError('');
    try {
      await apiClient.post(`/api/v1/invoices/${settling.id}/settle`, {
        amount: Number(settleForm.amount),
        txn_date: settleForm.txn_date,
        payment_mode: settleForm.payment_mode,
        ref_no: settleForm.ref_no.trim() || null,
        remarks: settleForm.remarks.trim() || null,
      });
      setSettling(null);
      loadData();
    } catch (err: any) {
      setSettleError(err.response?.data?.detail || 'Failed to record settlement');
    }
  };

  const handleCancel = async (id: number) => {
    if (!window.confirm('Cancel this unpaid invoice?')) return;
    await apiClient.patch(`/api/v1/invoices/${id}/cancel`);
    loadData();
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Invoices, GST/TDS & AR/AP</h1>
          <p className="text-sm text-slate-500">Vendor bills payable, client RA invoices receivable, retention, and aging</p>
        </div>

        <PermissionGate permission="invoice:manage">
          <button
            onClick={() => {
              setCreateError('');
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" /> New Bill / Invoice
          </button>
        </PermissionGate>
      </div>

      {/* KPI Cards */}
      {summary && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs uppercase font-semibold text-slate-500">Payables Due (Vendors)</p>
              <p className="text-2xl font-bold text-rose-600 mt-1">{formatINR(summary.total_payable_due)}</p>
              <p className="text-xs text-slate-400 mt-1">Input GST: {formatINR(summary.total_gst_input)}</p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs uppercase font-semibold text-slate-500">Receivables Due (Clients)</p>
              <p className="text-2xl font-bold text-emerald-600 mt-1">{formatINR(summary.total_receivable_due)}</p>
              <p className="text-xs text-slate-400 mt-1">Output GST: {formatINR(summary.total_gst_output)}</p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs uppercase font-semibold text-slate-500">Retention Money Held</p>
              <p className="text-2xl font-bold text-indigo-600 mt-1">{formatINR(summary.total_retention_held)}</p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs uppercase font-semibold text-slate-500">TDS Deducted</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{formatINR(summary.total_tds_deducted)}</p>
            </div>
          </div>

          {/* Aging Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(['PAYABLE', 'RECEIVABLE'] as const).map((kind) => {
              const bucket = summary.aging[kind];
              return (
                <div key={kind} className="bg-white p-4 rounded-xl border border-slate-200">
                  <h2 className="text-xs uppercase font-semibold text-slate-500 mb-3">
                    {kind === 'PAYABLE' ? 'Payables Aging (Vendors)' : 'Receivables Aging (Clients)'}
                  </h2>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="bg-slate-50 rounded-lg p-2.5">
                      <p className="text-[11px] text-slate-500">Current</p>
                      <p className="text-sm font-bold text-slate-800 mt-0.5">{formatINR(bucket.current)}</p>
                    </div>
                    <div className="bg-amber-50/70 rounded-lg p-2.5">
                      <p className="text-[11px] text-amber-700">1–30 Days</p>
                      <p className="text-sm font-bold text-amber-800 mt-0.5">{formatINR(bucket.days_1_30)}</p>
                    </div>
                    <div className="bg-orange-50/70 rounded-lg p-2.5">
                      <p className="text-[11px] text-orange-700">31–60 Days</p>
                      <p className="text-sm font-bold text-orange-800 mt-0.5">{formatINR(bucket.days_31_60)}</p>
                    </div>
                    <div className="bg-rose-50/70 rounded-lg p-2.5">
                      <p className="text-[11px] text-rose-700">60+ Days</p>
                      <p className="text-sm font-bold text-rose-800 mt-0.5">{formatINR(bucket.days_60_plus)}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          placeholder="Search invoice #, party, or site..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              setPage(1);
              loadData(1, pageSize);
            }
          }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white flex-1 min-w-[200px]"
        />
        <select
          value={typeFilter}
          onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">All Types</option>
          <option value="PAYABLE">Vendor Bills (Payable)</option>
          <option value="RECEIVABLE">Client RA Invoices (Receivable)</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="UNPAID">Unpaid</option>
          <option value="PARTIAL">Partial</option>
          <option value="PAID">Paid</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select
          value={siteFilter}
          onChange={(e) => { setSiteFilter(e.target.value); setPage(1); }}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">All Sites</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => { setPage(1); loadData(1, pageSize); }}
          className="px-4 py-2 bg-slate-800 text-white text-sm rounded-lg"
        >
          Filter
        </button>
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b">
              <tr>
                <th className="p-3">Invoice / Date</th>
                <th className="p-3">Party / Site</th>
                <th className="p-3 text-right">Taxable + GST</th>
                <th className="p-3 text-right">TDS / Ret.</th>
                <th className="p-3 text-right">Net Payable</th>
                <th className="p-3 text-right">Balance Due</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    No bills or invoices found.
                  </td>
                </tr>
              ) : (
                rows.map((inv) => {
                  const totalGst = inv.cgst_amount + inv.sgst_amount + inv.igst_amount;
                  return (
                    <tr key={inv.id} className="border-b last:border-0 align-top">
                      <td className="p-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            inv.invoice_type === 'PAYABLE' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'
                          }`}>
                            {inv.invoice_type === 'PAYABLE' ? 'AP' : 'AR'}
                          </span>
                          <span className="font-mono font-semibold text-slate-900">{inv.invoice_no}</span>
                          {inv.bill_attachment_url && (
                            <a
                              href={`${API_BASE_URL}${inv.bill_attachment_url}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-indigo-600"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {inv.invoice_date} {inv.due_date ? `• Due ${inv.due_date}` : ''}
                        </p>
                      </td>
                      <td className="p-3">
                        <Link to={`/parties/${inv.party_id}/statement`} className="font-medium text-slate-900 hover:text-indigo-600">
                          {inv.party_name}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {inv.site_name} {inv.boq_item_code ? `• ${inv.boq_item_code}` : ''}
                        </p>
                      </td>
                      <td className="p-3 text-right text-xs whitespace-nowrap">
                        <p className="font-medium text-slate-800">{formatINR(inv.subtotal)}</p>
                        <p className="text-slate-400">+{formatINR(totalGst)} ({inv.gst_rate}%)</p>
                      </td>
                      <td className="p-3 text-right text-xs whitespace-nowrap text-slate-600">
                        <div>TDS: {formatINR(inv.tds_amount)}</div>
                        <div>Ret: {formatINR(inv.retention_amount)}</div>
                      </td>
                      <td className="p-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatINR(inv.net_payable)}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <span className={`font-semibold ${inv.balance_due > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {formatINR(inv.balance_due)}
                        </span>
                        {inv.days_overdue > 0 && (
                          <p className="text-[11px] text-rose-500">{inv.days_overdue}d overdue</p>
                        )}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusStyle[inv.status]}`}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <PermissionGate permission="invoice:manage">
                          <div className="inline-flex gap-1.5">
                            {(inv.status === 'UNPAID' || inv.status === 'PARTIAL') && (
                              <button
                                onClick={() => openSettle(inv)}
                                className="text-xs px-2.5 py-1 bg-indigo-600 text-white rounded hover:bg-indigo-700"
                              >
                                {inv.invoice_type === 'PAYABLE' ? 'Pay' : 'Receive'}
                              </button>
                            )}
                            {inv.status === 'UNPAID' && (
                              <button
                                onClick={() => handleCancel(inv.id)}
                                className="text-xs px-2 py-1 border border-slate-300 text-slate-600 rounded hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </PermissionGate>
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
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </div>

      {/* Create Invoice Modal */}
      {createOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">Record Vendor Bill / Client RA Invoice</h2>
              <button onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            {createError && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{createError}</p>}

            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Invoice Type</label>
                  <select
                    value={form.invoice_type}
                    onChange={(e) => setForm({ ...form, invoice_type: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="PAYABLE">Vendor / Subcontractor Bill (Payable)</option>
                    <option value="RECEIVABLE">Client RA Invoice (Receivable)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Invoice / Bill No</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., INV-2026-041 or RA-03"
                    value={form.invoice_no}
                    onChange={(e) => setForm({ ...form, invoice_no: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
                  <select
                    required
                    value={form.site_id}
                    onChange={(e) => setForm({ ...form, site_id: e.target.value, boq_item_id: '' })}
                    className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Select site...</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Party</label>
                  <select
                    required
                    value={form.party_id}
                    onChange={(e) => setForm({ ...form, party_id: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Select party...</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.party_type})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">BOQ Cost Head (Optional)</label>
                <select
                  value={form.boq_item_id}
                  onChange={(e) => setForm({ ...form, boq_item_id: e.target.value })}
                  disabled={!form.site_id || boqItems.length === 0}
                  className="w-full border rounded-lg px-3 py-2 text-sm bg-white disabled:bg-slate-50"
                >
                  <option value="">Unallocated / General</option>
                  {boqItems.map((b) => (
                    <option key={b.id} value={b.id}>{b.item_code} — {b.description}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Invoice Date</label>
                  <input
                    type="date"
                    required
                    value={form.invoice_date}
                    onChange={(e) => setForm({ ...form, invoice_date: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={form.due_date}
                    onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Taxable Subtotal (INR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={form.subtotal}
                    onChange={(e) => setForm({ ...form, subtotal: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">GST Type</label>
                  <select
                    value={form.gst_type}
                    onChange={(e) => setForm({ ...form, gst_type: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="INTRA_STATE">CGST + SGST</option>
                    <option value="INTER_STATE">IGST</option>
                    <option value="EXEMPT">GST Exempt</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">GST Rate (%)</label>
                  <select
                    value={form.gst_rate}
                    disabled={form.gst_type === 'EXEMPT'}
                    onChange={(e) => setForm({ ...form, gst_rate: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    {[0, 5, 12, 18, 28].map((r) => (
                      <option key={r} value={r}>{r}%</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">TDS Rate (% on Subtotal)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="20"
                    value={form.tds_rate}
                    onChange={(e) => setForm({ ...form, tds_rate: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Retention (% on Subtotal)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="25"
                    value={form.retention_pct}
                    onChange={(e) => setForm({ ...form, retention_pct: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Live Tax Preview */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Taxable + GST ({gstPct}%):</span>
                  <span className="font-medium">{formatINR(subNum)} + {formatINR(gstAmt)} = {formatINR(grossPreview)}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Less TDS ({form.tds_rate || 0}%) &amp; Retention ({form.retention_pct || 0}%):</span>
                  <span>-{formatINR(tdsAmt)} / -{formatINR(retAmt)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t font-bold text-slate-900 text-sm">
                  <span>Net Payable / Receivable:</span>
                  <span>{formatINR(Math.max(0, netPreview))}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Bill / Invoice Copy (Optional)</label>
                {form.bill_attachment_url ? (
                  <div className="flex items-center justify-between bg-slate-50 border rounded-lg px-3 py-2 text-xs">
                    <a href={`${API_BASE_URL}${form.bill_attachment_url}`} target="_blank" rel="noreferrer" className="text-indigo-600 underline">
                      View uploaded copy
                    </a>
                    <button type="button" onClick={() => setForm({ ...form, bill_attachment_url: '' })} className="text-rose-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 rounded-lg p-2.5 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-4 h-4 text-slate-400" />
                    <span>{uploading ? 'Uploading...' : 'Attach PDF / image copy'}</span>
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={handleBillUpload} className="hidden" />
                  </label>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 text-sm border rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={uploading} className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                  Save Invoice
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Settle Modal */}
      {settling && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-slate-900">
                {settling.invoice_type === 'PAYABLE' ? 'Record Vendor Payment' : 'Record Client Receipt'}
              </h2>
              <button onClick={() => setSettling(null)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>
            <p className="text-xs text-slate-500">
              {settling.invoice_no} • {settling.party_name} • Balance Due: <strong>{formatINR(settling.balance_due)}</strong>
            </p>
            {settleError && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{settleError}</p>}

            <form onSubmit={handleSettle} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Amount (INR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={settling.balance_due}
                    required
                    value={settleForm.amount}
                    onChange={(e) => setSettleForm({ ...settleForm, amount: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={settleForm.txn_date}
                    onChange={(e) => setSettleForm({ ...settleForm, txn_date: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Mode</label>
                  <select
                    value={settleForm.payment_mode}
                    onChange={(e) => setSettleForm({ ...settleForm, payment_mode: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    {['NEFT', 'RTGS', 'UPI', 'CASH', 'CHEQUE', 'IMPS'].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">UTR / Ref No</label>
                  <input
                    type="text"
                    value={settleForm.ref_no}
                    onChange={(e) => setSettleForm({ ...settleForm, ref_no: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Remarks</label>
                <input
                  type="text"
                  value={settleForm.remarks}
                  onChange={(e) => setSettleForm({ ...settleForm, remarks: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                This will automatically post a linked voucher to the site cashbook.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSettling(null)} className="px-4 py-2 text-sm border rounded-lg">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                  Confirm Settlement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
