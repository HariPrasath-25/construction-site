import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Paperclip, Trash2, Upload } from 'lucide-react';
import { API_BASE_URL, apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';

export interface EditableLedgerEntry {
  id: number;
  site_id: number;
  party_id?: number | null;
  boq_item_id?: number | null;
  txn_date: string;
  entry_type: 'RECEIPT' | 'PAYMENT';
  amount: number;
  payment_mode: string;
  ref_no?: string | null;
  particulars: string;
  remarks?: string | null;
  bill_attachment_url?: string | null;
  approval_status?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  editEntry?: EditableLedgerEntry | null;
  defaultSiteId?: number;
}

export const AddLedgerModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onSaved,
  editEntry,
  defaultSiteId,
}) => {
  const { user } = useAuth();
  const canCreateReceipt =
    user?.permissions.includes('*') || user?.permissions.includes('ledger:create_receipt');

  const [sites, setSites] = useState<Array<{ id: number; name: string }>>([]);
  const [parties, setParties] = useState<Array<{ id: number; name: string }>>([]);
  const [boqItems, setBoqItems] = useState<Array<{ id: number; item_code: string; description: string }>>([]);
  const [form, setForm] = useState({
    site_id: '',
    party_id: '',
    boq_item_id: '',
    txn_date: new Date().toISOString().slice(0, 10),
    entry_type: 'PAYMENT',
    amount: '',
    payment_mode: 'NEFT',
    ref_no: '',
    particulars: '',
    remarks: '',
    bill_attachment_url: '',
  });
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    apiClient.get('/api/v1/sites').then((r) => setSites(r.data));
    apiClient.get('/api/v1/parties?page_size=500').then((r) => setParties(r.data.items || []));

    if (editEntry) {
      setForm({
        site_id: String(editEntry.site_id),
        party_id: editEntry.party_id ? String(editEntry.party_id) : '',
        boq_item_id: editEntry.boq_item_id ? String(editEntry.boq_item_id) : '',
        txn_date: editEntry.txn_date,
        entry_type: editEntry.entry_type,
        amount: String(editEntry.amount),
        payment_mode: editEntry.payment_mode,
        ref_no: editEntry.ref_no || '',
        particulars: editEntry.particulars,
        remarks: editEntry.remarks || '',
        bill_attachment_url: editEntry.bill_attachment_url || '',
      });
    } else {
      setForm({
        site_id: defaultSiteId ? String(defaultSiteId) : '',
        party_id: '',
        boq_item_id: '',
        txn_date: new Date().toISOString().slice(0, 10),
        entry_type: 'PAYMENT',
        amount: '',
        payment_mode: 'NEFT',
        ref_no: '',
        particulars: '',
        remarks: '',
        bill_attachment_url: '',
      });
    }
  }, [isOpen, editEntry, defaultSiteId]);

  useEffect(() => {
    if (!isOpen || !form.site_id) {
      setBoqItems([]);
      return;
    }
    apiClient
      .get(`/api/v1/sites/${form.site_id}/boq`)
      .then((r) => setBoqItems(r.data.items || []))
      .catch(() => setBoqItems([]));
  }, [isOpen, form.site_id]);

  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiClient.post('/api/v1/uploads/bill', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setForm((prev) => ({ ...prev, bill_attachment_url: res.data.url }));
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to upload bill attachment');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const payload = {
      site_id: Number(form.site_id),
      party_id: form.party_id ? Number(form.party_id) : null,
      boq_item_id: form.boq_item_id ? Number(form.boq_item_id) : null,
      txn_date: form.txn_date,
      entry_type: form.entry_type,
      amount: Number(form.amount),
      payment_mode: form.payment_mode,
      ref_no: form.ref_no.trim() || null,
      particulars: form.particulars.trim(),
      remarks: form.remarks.trim() || null,
      bill_attachment_url: form.bill_attachment_url || null,
    };

    try {
      if (editEntry) {
        await apiClient.patch(`/api/v1/ledger/entries/${editEntry.id}`, payload);
      } else {
        await apiClient.post('/api/v1/ledger/entries', payload);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to save entry');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex justify-between items-center">
          <h2 className="text-lg font-bold text-slate-900">
            {editEntry ? 'Edit & Resubmit Voucher' : 'Record Cashbook Voucher'}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">✕</button>
        </div>

        {sites.length === 0 && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs p-3 rounded-lg">
            No construction sites available yet.{' '}
            <Link to="/sites" onClick={onClose} className="font-semibold underline">
              Create a site first
            </Link>{' '}
            before recording vouchers.
          </div>
        )}

        {error && <p className="text-sm text-rose-600 bg-rose-50 p-2 rounded">{error}</p>}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Entry Type</label>
              <select
                value={form.entry_type}
                onChange={(e) => setForm({ ...form, entry_type: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              >
                <option value="PAYMENT">Payment (Outflow)</option>
                {canCreateReceipt && <option value="RECEIPT">Receipt (Inflow)</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
              <input
                type="date"
                required
                value={form.txn_date}
                onChange={(e) => setForm({ ...form, txn_date: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm"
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
                className="w-full border rounded-lg px-3 py-2 text-sm"
              >
                <option value="">Select site...</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Party / Subcontractor</label>
              <select
                value={form.party_id}
                onChange={(e) => setForm({ ...form, party_id: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              >
                <option value="">Optional...</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              BOQ Cost Head (Optional)
            </label>
            <select
              value={form.boq_item_id}
              onChange={(e) => setForm({ ...form, boq_item_id: e.target.value })}
              disabled={!form.site_id || boqItems.length === 0}
              className="w-full border rounded-lg px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="">
                {!form.site_id
                  ? 'Select a site first...'
                  : boqItems.length === 0
                  ? 'No BOQ cost heads defined for this site'
                  : 'Unallocated / General'}
              </option>
              {boqItems.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.item_code} — {b.description}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Amount (INR)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Payment Mode</label>
              <select
                value={form.payment_mode}
                onChange={(e) => setForm({ ...form, payment_mode: e.target.value })}
                className="w-full border rounded-lg px-3 py-2 text-sm"
              >
                {['NEFT', 'RTGS', 'UPI', 'CASH', 'CHEQUE', 'IMPS'].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Particulars</label>
            <input
              type="text"
              required
              placeholder="e.g., Vinayaga Steel TMT Bars / Mason Advance"
              value={form.particulars}
              onChange={(e) => setForm({ ...form, particulars: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Reference / UTR No</label>
            <input
              type="text"
              value={form.ref_no}
              onChange={(e) => setForm({ ...form, ref_no: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Remarks</label>
            <textarea
              rows={2}
              placeholder="Optional notes, challan details, or site context"
              value={form.remarks}
              onChange={(e) => setForm({ ...form, remarks: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Bill / Receipt Attachment (PDF, PNG, JPG)
            </label>
            {form.bill_attachment_url ? (
              <div className="flex items-center justify-between bg-slate-50 border rounded-lg px-3 py-2 text-xs">
                <a
                  href={`${API_BASE_URL}${form.bill_attachment_url}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-indigo-600 hover:underline truncate"
                >
                  <Paperclip className="w-3.5 h-3.5 shrink-0" /> View attached bill
                </a>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, bill_attachment_url: '' }))}
                  className="text-rose-500 hover:text-rose-700 ml-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 border border-dashed border-slate-300 rounded-lg p-3 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-4 h-4 text-slate-400" />
                <span>{uploading ? 'Uploading...' : 'Click to upload bill or receipt (max 10 MB)'}</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={handleFileUpload}
                  disabled={uploading}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border rounded-lg">
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || sites.length === 0}
              className="px-4 py-2 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {editEntry ? 'Save & Resubmit' : 'Save Voucher'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
