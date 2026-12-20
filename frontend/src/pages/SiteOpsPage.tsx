import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  FileArchive,
  AlertOctagon,
  Banknote,
  Wrench,
  Plus,
  X,
  Upload,
  ExternalLink,
  CloudSun,
} from 'lucide-react';
import { apiClient, API_BASE_URL } from '../api/client';
import { PermissionGate } from '../components/PermissionGate';

interface SiteOption {
  id: number;
  name: string;
}

interface PartyOption {
  id: number;
  name: string;
  party_type: string;
}

interface DPRRow {
  id: number;
  site_id: number;
  site_name: string;
  report_date: string;
  weather: string;
  workforce_count: number;
  work_completed: string;
  materials_used: string | null;
  hindrances: string | null;
  next_day_plan: string | null;
  photo_url: string | null;
  submitted_by_name: string;
}

interface DrawingRow {
  id: number;
  site_id: number;
  site_name: string;
  drawing_no: string;
  title: string;
  discipline: string;
  revision: string;
  status: string;
  file_url: string;
  notes: string | null;
  uploaded_by_name: string;
}

interface SnagRow {
  id: number;
  snag_no: string;
  site_id: number;
  site_name: string;
  title: string;
  location_area: string | null;
  category: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'VERIFIED';
  assigned_party_name: string | null;
  due_date: string | null;
  photo_url: string | null;
  resolution_notes: string | null;
  reported_by_name: string;
}

interface PettyCashRow {
  id: number;
  site_id: number;
  site_name: string;
  txn_date: string;
  txn_type: 'TOPUP' | 'EXPENSE';
  amount: number;
  category: string | null;
  description: string;
  receipt_url: string | null;
  custodian_name: string;
}

interface EquipmentRow {
  id: number;
  site_id: number;
  site_name: string;
  equipment_name: string;
  equipment_type: string;
  ownership: 'OWNED' | 'RENTED';
  vendor_name: string | null;
  log_date: string;
  hours_used: number;
  fuel_liters: number;
  rental_cost: number;
  operator_name: string | null;
  notes: string | null;
}

type TabKey = 'dpr' | 'drawings' | 'snags' | 'petty' | 'equipment';

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

const todayISO = () => new Date().toISOString().split('T')[0];

const resolveUrl = (u: string) => (u.startsWith('http') ? u : `${API_BASE_URL}${u}`);

export const SiteOpsPage: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('dpr');
  const [siteFilter, setSiteFilter] = useState<string>('');
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [parties, setParties] = useState<PartyOption[]>([]);

  const [dprs, setDprs] = useState<DPRRow[]>([]);
  const [drawings, setDrawings] = useState<DrawingRow[]>([]);
  const [snags, setSnags] = useState<SnagRow[]>([]);
  const [pettySummary, setPettySummary] = useState({ total_topups: 0, total_expenses: 0, balance: 0 });
  const [pettyItems, setPettyItems] = useState<PettyCashRow[]>([]);
  const [equipSummary, setEquipSummary] = useState({ total_hours: 0, total_fuel_liters: 0, total_rental_cost: 0 });
  const [equipItems, setEquipItems] = useState<EquipmentRow[]>([]);

  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // Modals
  const [dprOpen, setDprOpen] = useState(false);
  const [dprForm, setDprForm] = useState({
    site_id: '',
    report_date: todayISO(),
    weather: 'SUNNY',
    workforce_count: '0',
    work_completed: '',
    materials_used: '',
    hindrances: '',
    next_day_plan: '',
    photo_url: '',
  });

  const [drawingOpen, setDrawingOpen] = useState(false);
  const [drawingForm, setDrawingForm] = useState({
    site_id: '',
    drawing_no: '',
    title: '',
    discipline: 'STRUCTURAL',
    revision: 'R0',
    status: 'GFC',
    file_url: '',
    notes: '',
  });

  const [snagOpen, setSnagOpen] = useState(false);
  const [snagForm, setSnagForm] = useState({
    site_id: '',
    title: '',
    location_area: '',
    category: 'QUALITY',
    severity: 'MEDIUM',
    assigned_to_party_id: '',
    due_date: '',
    photo_url: '',
  });

  const [pettyOpen, setPettyOpen] = useState(false);
  const [pettyForm, setPettyForm] = useState({
    site_id: '',
    txn_date: todayISO(),
    txn_type: 'EXPENSE' as 'TOPUP' | 'EXPENSE',
    amount: '',
    category: 'Site Misc',
    description: '',
    receipt_url: '',
  });

  const [equipOpen, setEquipOpen] = useState(false);
  const [equipForm, setEquipForm] = useState({
    site_id: '',
    equipment_name: '',
    equipment_type: 'Excavator / JCB',
    ownership: 'RENTED' as 'OWNED' | 'RENTED',
    vendor_id: '',
    log_date: todayISO(),
    hours_used: '8',
    fuel_liters: '0',
    rental_cost: '0',
    operator_name: '',
    notes: '',
  });

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadMaster = async () => {
    const [sRes, pRes] = await Promise.all([
      apiClient.get('/api/v1/sites'),
      apiClient.get('/api/v1/parties?page_size=200'),
    ]);
    setSites(sRes.data || []);
    setParties(pRes.data?.items || pRes.data || []);
  };

  const loadOps = async () => {
    setError('');
    try {
      const q = siteFilter ? `?site_id=${siteFilter}` : '';
      const [dRes, drRes, snRes, pcRes, eqRes] = await Promise.all([
        apiClient.get(`/api/v1/site-ops/dprs${q}`),
        apiClient.get(`/api/v1/site-ops/drawings${q}`),
        apiClient.get(`/api/v1/site-ops/snags${q}`),
        apiClient.get(`/api/v1/site-ops/petty-cash${q}`),
        apiClient.get(`/api/v1/site-ops/equipment${q}`),
      ]);
      setDprs(dRes.data || []);
      setDrawings(drRes.data || []);
      setSnags(snRes.data || []);
      setPettySummary(pcRes.data?.summary || { total_topups: 0, total_expenses: 0, balance: 0 });
      setPettyItems(pcRes.data?.items || []);
      setEquipSummary(eqRes.data?.summary || { total_hours: 0, total_fuel_liters: 0, total_rental_cost: 0 });
      setEquipItems(eqRes.data?.items || []);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to load site operations data');
    }
  };

  useEffect(() => {
    loadMaster();
  }, []);

  useEffect(() => {
    loadOps();
  }, [siteFilter]);

  const uploadFile = async (file: File): Promise<string | null> => {
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiClient.post('/api/v1/uploads/site-file', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data?.url || null;
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'File upload failed');
      return null;
    } finally {
      setUploading(false);
    }
  };

  const defaultSiteId = siteFilter || (sites[0] ? String(sites[0].id) : '');

  // --- Save Handlers ---
  const saveDPR = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/api/v1/site-ops/dprs', {
        site_id: Number(dprForm.site_id),
        report_date: dprForm.report_date,
        weather: dprForm.weather,
        workforce_count: Number(dprForm.workforce_count || 0),
        work_completed: dprForm.work_completed,
        materials_used: dprForm.materials_used || null,
        hindrances: dprForm.hindrances || null,
        next_day_plan: dprForm.next_day_plan || null,
        photo_url: dprForm.photo_url || null,
      });
      setDprOpen(false);
      showToast('Daily Progress Report saved');
      await loadOps();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to save DPR');
    }
  };

  const saveDrawing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawingForm.file_url) {
      setError('Please upload a drawing file first');
      return;
    }
    try {
      await apiClient.post('/api/v1/site-ops/drawings', {
        site_id: Number(drawingForm.site_id),
        drawing_no: drawingForm.drawing_no,
        title: drawingForm.title,
        discipline: drawingForm.discipline,
        revision: drawingForm.revision,
        status: drawingForm.status,
        file_url: drawingForm.file_url,
        notes: drawingForm.notes || null,
      });
      setDrawingOpen(false);
      showToast('Drawing added to vault');
      await loadOps();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to save drawing');
    }
  };

  const updateDrawingStatus = async (id: number, status: string) => {
    try {
      await apiClient.patch(`/api/v1/site-ops/drawings/${id}/status`, { status });
      await loadOps();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to update status');
    }
  };

  const saveSnag = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/api/v1/site-ops/snags', {
        site_id: Number(snagForm.site_id),
        title: snagForm.title,
        location_area: snagForm.location_area || null,
        category: snagForm.category,
        severity: snagForm.severity,
        assigned_to_party_id: snagForm.assigned_to_party_id ? Number(snagForm.assigned_to_party_id) : null,
        due_date: snagForm.due_date || null,
        photo_url: snagForm.photo_url || null,
      });
      setSnagOpen(false);
      showToast('Snag item logged');
      await loadOps();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to log snag');
    }
  };

  const transitionSnag = async (id: number, status: string) => {
    try {
      await apiClient.patch(`/api/v1/site-ops/snags/${id}`, { status });
      showToast(`Snag marked ${status}`);
      await loadOps();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to update snag');
    }
  };

  const savePettyCash = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/api/v1/site-ops/petty-cash', {
        site_id: Number(pettyForm.site_id),
        txn_date: pettyForm.txn_date,
        txn_type: pettyForm.txn_type,
        amount: Number(pettyForm.amount),
        category: pettyForm.category || null,
        description: pettyForm.description,
        receipt_url: pettyForm.receipt_url || null,
      });
      setPettyOpen(false);
      showToast(`Petty cash ${pettyForm.txn_type.toLowerCase()} recorded`);
      await loadOps();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to record petty cash transaction');
    }
  };

  const saveEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/api/v1/site-ops/equipment', {
        site_id: Number(equipForm.site_id),
        equipment_name: equipForm.equipment_name,
        equipment_type: equipForm.equipment_type,
        ownership: equipForm.ownership,
        vendor_id: equipForm.vendor_id ? Number(equipForm.vendor_id) : null,
        log_date: equipForm.log_date,
        hours_used: Number(equipForm.hours_used || 0),
        fuel_liters: Number(equipForm.fuel_liters || 0),
        rental_cost: Number(equipForm.rental_cost || 0),
        operator_name: equipForm.operator_name || null,
        notes: equipForm.notes || null,
      });
      setEquipOpen(false);
      showToast('Equipment log saved');
      await loadOps();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to save equipment log');
    }
  };

  const openSnagCount = snags.filter((s) => s.status === 'OPEN' || s.status === 'IN_PROGRESS').length;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Site Operations &amp; Field Logs</h1>
          <p className="text-sm text-slate-500">
            Daily Progress Reports (DPR), Drawings Vault, Snag Lists, Site Petty Cash, and Equipment Runtime
          </p>
        </div>

        <select
          value={siteFilter}
          onChange={(e) => setSiteFilter(e.target.value)}
          className="px-3 py-2 border rounded-lg bg-white text-sm"
        >
          <option value="">All Sites</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </div>

      {toast && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{toast}</div>}
      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            { key: 'dpr', label: `Daily Progress (${dprs.length})`, icon: ClipboardCheck },
            { key: 'drawings', label: `Drawings Vault (${drawings.length})`, icon: FileArchive },
            { key: 'snags', label: `Snag List (${openSnagCount} open)`, icon: AlertOctagon },
            { key: 'petty', label: 'Petty Cash Wallet', icon: Banknote },
            { key: 'equipment', label: `Equipment Logs (${equipItems.length})`, icon: Wrench },
          ] as Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition ${
                active ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DPR */}
      {tab === 'dpr' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <PermissionGate permission="site_ops:log">
              <button
                onClick={() => {
                  setDprForm({
                    site_id: defaultSiteId,
                    report_date: todayISO(),
                    weather: 'SUNNY',
                    workforce_count: '0',
                    work_completed: '',
                    materials_used: '',
                    hindrances: '',
                    next_day_plan: '',
                    photo_url: '',
                  });
                  setDprOpen(true);
                }}
                className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Submit Daily Progress Report
              </button>
            </PermissionGate>
          </div>

          {dprs.length === 0 && (
            <div className="bg-white rounded-xl border p-8 text-center text-slate-400 text-sm">
              No Daily Progress Reports submitted yet.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {dprs.map((d) => (
              <div key={d.id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-indigo-600">{d.site_name}</p>
                    <h3 className="text-base font-bold text-slate-900">{d.report_date}</h3>
                    <p className="text-xs text-slate-400">Submitted by {d.submitted_by_name}</p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 font-medium">
                      <CloudSun className="w-3.5 h-3.5" /> {d.weather}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                      {d.workforce_count} workers
                    </span>
                  </div>
                </div>
                <div className="text-sm text-slate-700 space-y-2">
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-400">Work Completed</p>
                    <p className="whitespace-pre-line">{d.work_completed}</p>
                  </div>
                  {d.materials_used && (
                    <div>
                      <p className="text-xs font-semibold uppercase text-slate-400">Materials Used</p>
                      <p>{d.materials_used}</p>
                    </div>
                  )}
                  {d.hindrances && (
                    <div className="p-2 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <strong>Hindrances / Delays:</strong> {d.hindrances}
                    </div>
                  )}
                  {d.next_day_plan && (
                    <div className="text-xs text-slate-600">
                      <strong>Next Day Plan:</strong> {d.next_day_plan}
                    </div>
                  )}
                </div>
                {d.photo_url && (
                  <a
                    href={resolveUrl(d.photo_url)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> View Site Progress Photo
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: DRAWINGS VAULT */}
      {tab === 'drawings' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">Drawings &amp; Blueprint Revision Vault</h2>
            <PermissionGate permission="site_ops:manage">
              <button
                onClick={() => {
                  setDrawingForm({
                    site_id: defaultSiteId,
                    drawing_no: '',
                    title: '',
                    discipline: 'STRUCTURAL',
                    revision: 'R0',
                    status: 'GFC',
                    file_url: '',
                    notes: '',
                  });
                  setDrawingOpen(true);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 flex items-center gap-1"
              >
                <Upload className="w-3.5 h-3.5" /> Upload Drawing
              </button>
            </PermissionGate>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Drawing No &amp; Rev</th>
                  <th className="px-4 py-3">Title &amp; Site</th>
                  <th className="px-4 py-3">Discipline</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">File</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {drawings.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      No drawings uploaded yet.
                    </td>
                  </tr>
                )}
                {drawings.map((dr) => (
                  <tr key={dr.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <span className="font-mono font-semibold text-slate-900">{dr.drawing_no}</span>
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-xs font-mono">{dr.revision}</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{dr.title}</p>
                      <p className="text-xs text-slate-500">{dr.site_name} • by {dr.uploaded_by_name}</p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-600">{dr.discipline}</td>
                    <td className="px-4 py-3">
                      <select
                        value={dr.status}
                        onChange={(e) => updateDrawingStatus(dr.id, e.target.value)}
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold border-0 cursor-pointer ${
                          dr.status === 'GFC'
                            ? 'bg-emerald-100 text-emerald-700'
                            : dr.status === 'SUPERSEDED'
                            ? 'bg-slate-200 text-slate-600'
                            : dr.status === 'AS_BUILT'
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        <option value="GFC">GFC</option>
                        <option value="FOR_REVIEW">FOR_REVIEW</option>
                        <option value="AS_BUILT">AS_BUILT</option>
                        <option value="SUPERSEDED">SUPERSEDED</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a
                        href={resolveUrl(dr.file_url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Open
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: SNAGS / PUNCH LIST */}
      {tab === 'snags' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">Quality &amp; Safety Snag / Punch List</h2>
            <PermissionGate permission="site_ops:log">
              <button
                onClick={() => {
                  setSnagForm({
                    site_id: defaultSiteId,
                    title: '',
                    location_area: '',
                    category: 'QUALITY',
                    severity: 'MEDIUM',
                    assigned_to_party_id: '',
                    due_date: '',
                    photo_url: '',
                  });
                  setSnagOpen(true);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-rose-600 text-white rounded-lg hover:bg-rose-700 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Log Snag
              </button>
            </PermissionGate>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Snag &amp; Site</th>
                  <th className="px-4 py-3">Issue &amp; Location</th>
                  <th className="px-4 py-3">Severity</th>
                  <th className="px-4 py-3">Assigned / Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {snags.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No snag or punch items logged yet.
                    </td>
                  </tr>
                )}
                {snags.map((sn) => (
                  <tr key={sn.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-mono font-semibold text-slate-800">{sn.snag_no}</p>
                      <p className="text-xs text-slate-500">{sn.site_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{sn.title}</p>
                      <p className="text-xs text-slate-500">
                        {sn.category} {sn.location_area ? `• ${sn.location_area}` : ''}
                      </p>
                      {sn.photo_url && (
                        <a href={resolveUrl(sn.photo_url)} target="_blank" rel="noreferrer" className="text-xs text-indigo-600 hover:underline">
                          View photo
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          sn.severity === 'CRITICAL'
                            ? 'bg-rose-100 text-rose-700'
                            : sn.severity === 'HIGH'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {sn.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{sn.assigned_party_name || 'Unassigned'}</p>
                      <p className="text-slate-400">Due: {sn.due_date || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          sn.status === 'VERIFIED'
                            ? 'bg-emerald-100 text-emerald-700'
                            : sn.status === 'RESOLVED'
                            ? 'bg-indigo-100 text-indigo-700'
                            : sn.status === 'IN_PROGRESS'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {sn.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {sn.status === 'OPEN' && (
                        <button onClick={() => transitionSnag(sn.id, 'IN_PROGRESS')} className="text-xs font-medium text-amber-700 hover:underline">
                          Start
                        </button>
                      )}
                      {(sn.status === 'OPEN' || sn.status === 'IN_PROGRESS') && (
                        <button onClick={() => transitionSnag(sn.id, 'RESOLVED')} className="text-xs font-medium text-indigo-600 hover:underline">
                          Resolve
                        </button>
                      )}
                      {sn.status === 'RESOLVED' && (
                        <PermissionGate permission="site_ops:manage">
                          <button onClick={() => transitionSnag(sn.id, 'VERIFIED')} className="text-xs font-medium text-emerald-700 hover:underline">
                            Verify &amp; Close
                          </button>
                        </PermissionGate>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PETTY CASH WALLET */}
      {tab === 'petty' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-4 rounded-xl border">
              <p className="text-xs uppercase font-semibold text-slate-500">Total Imprest Top-Ups</p>
              <p className="text-2xl font-bold text-emerald-600 mt-1">{formatINR(pettySummary.total_topups)}</p>
            </div>
            <div className="bg-white p-4 rounded-xl border">
              <p className="text-xs uppercase font-semibold text-slate-500">Total Petty Expenses</p>
              <p className="text-2xl font-bold text-rose-600 mt-1">{formatINR(pettySummary.total_expenses)}</p>
            </div>
            <div className="bg-white p-4 rounded-xl border">
              <p className="text-xs uppercase font-semibold text-slate-500">Cash-in-Hand Balance</p>
              <p className={`text-2xl font-bold mt-1 ${pettySummary.balance < 0 ? 'text-rose-600' : 'text-indigo-600'}`}>
                {formatINR(pettySummary.balance)}
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b flex items-center justify-between">
              <h2 className="font-semibold text-slate-800">Site Petty Cash Register</h2>
              <div className="flex items-center gap-2">
                <PermissionGate permission="site_ops:manage">
                  <button
                    onClick={() => {
                      setPettyForm({
                        site_id: defaultSiteId,
                        txn_date: todayISO(),
                        txn_type: 'TOPUP',
                        amount: '',
                        category: 'Imprest Top-Up',
                        description: '',
                        receipt_url: '',
                      });
                      setPettyOpen(true);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
                  >
                    + Issue Top-Up
                  </button>
                </PermissionGate>
                <PermissionGate permission="site_ops:log">
                  <button
                    onClick={() => {
                      setPettyForm({
                        site_id: defaultSiteId,
                        txn_date: todayISO(),
                        txn_type: 'EXPENSE',
                        amount: '',
                        category: 'Site Misc',
                        description: '',
                        receipt_url: '',
                      });
                      setPettyOpen(true);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
                  >
                    + Log Expense
                  </button>
                </PermissionGate>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Site &amp; Custodian</th>
                    <th className="px-4 py-3">Category &amp; Description</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {pettyItems.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No petty cash transactions yet.
                      </td>
                    </tr>
                  )}
                  {pettyItems.map((pc) => (
                    <tr key={pc.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-slate-600">{pc.txn_date}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{pc.site_name}</p>
                        <p className="text-xs text-slate-400">{pc.custodian_name}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{pc.description}</p>
                        <p className="text-xs text-slate-500">{pc.category || 'General'}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                            pc.txn_type === 'TOPUP' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {pc.txn_type}
                        </span>
                      </td>
                      <td className={`px-4 py-3 text-right font-semibold ${pc.txn_type === 'TOPUP' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {pc.txn_type === 'TOPUP' ? '+' : '-'}{formatINR(pc.amount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {pc.receipt_url ? (
                          <a href={resolveUrl(pc.receipt_url)} target="_blank" rel="noreferrer" className="text-xs text-indigo-600 hover:underline">
                            View
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: EQUIPMENT & FUEL LOGS */}
      {tab === 'equipment' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-4 rounded-xl border">
              <p className="text-xs uppercase font-semibold text-slate-500">Total Runtime</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{equipSummary.total_hours} hrs</p>
            </div>
            <div className="bg-white p-4 rounded-xl border">
              <p className="text-xs uppercase font-semibold text-slate-500">Total Fuel / Diesel</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">{equipSummary.total_fuel_liters} L</p>
            </div>
            <div className="bg-white p-4 rounded-xl border">
              <p className="text-xs uppercase font-semibold text-slate-500">Total Rental Cost</p>
              <p className="text-2xl font-bold text-indigo-600 mt-1">{formatINR(equipSummary.total_rental_cost)}</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b flex items-center justify-between">
              <h2 className="font-semibold text-slate-800">Plant &amp; Machinery Logbook</h2>
              <PermissionGate permission="site_ops:log">
                <button
                  onClick={() => {
                    setEquipForm({
                      site_id: defaultSiteId,
                      equipment_name: '',
                      equipment_type: 'Excavator / JCB',
                      ownership: 'RENTED',
                      vendor_id: '',
                      log_date: todayISO(),
                      hours_used: '8',
                      fuel_liters: '0',
                      rental_cost: '0',
                      operator_name: '',
                      notes: '',
                    });
                    setEquipOpen(true);
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Log Equipment Usage
                </button>
              </PermissionGate>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                  <tr>
                    <th className="px-4 py-3">Date &amp; Site</th>
                    <th className="px-4 py-3">Equipment</th>
                    <th className="px-4 py-3">Ownership / Vendor</th>
                    <th className="px-4 py-3 text-right">Hours</th>
                    <th className="px-4 py-3 text-right">Fuel (L)</th>
                    <th className="px-4 py-3 text-right">Rental Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {equipItems.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No machinery or fuel logs recorded yet.
                      </td>
                    </tr>
                  )}
                  {equipItems.map((eq) => (
                    <tr key={eq.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{eq.log_date}</p>
                        <p className="text-xs text-slate-500">{eq.site_name}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{eq.equipment_name}</p>
                        <p className="text-xs text-slate-500">
                          {eq.equipment_type} {eq.operator_name ? `• Op: ${eq.operator_name}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className={`px-2 py-0.5 rounded-full font-semibold ${eq.ownership === 'OWNED' ? 'bg-indigo-100 text-indigo-700' : 'bg-amber-100 text-amber-700'}`}>
                          {eq.ownership}
                        </span>
                        {eq.vendor_name && <p className="text-slate-500 mt-0.5">{eq.vendor_name}</p>}
                      </td>
                      <td className="px-4 py-3 text-right font-medium">{eq.hours_used} h</td>
                      <td className="px-4 py-3 text-right text-amber-700">{eq.fuel_liters} L</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatINR(eq.rental_cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DPR */}
      {dprOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveDPR} className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Submit Daily Progress Report (DPR)</h3>
              <button type="button" onClick={() => setDprOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
                <select required value={dprForm.site_id} onChange={(e) => setDprForm({ ...dprForm, site_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Report Date</label>
                <input required type="date" value={dprForm.report_date} onChange={(e) => setDprForm({ ...dprForm, report_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Weather</label>
                <select value={dprForm.weather} onChange={(e) => setDprForm({ ...dprForm, weather: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  <option value="SUNNY">Sunny</option>
                  <option value="CLOUDY">Cloudy</option>
                  <option value="RAINY">Rainy</option>
                  <option value="STORM">Storm</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Total Workforce On-Site</label>
                <input type="number" min="0" value={dprForm.workforce_count} onChange={(e) => setDprForm({ ...dprForm, workforce_count: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Work Completed Today</label>
              <textarea required rows={3} value={dprForm.work_completed} onChange={(e) => setDprForm({ ...dprForm, work_completed: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Materials Consumed</label>
              <input value={dprForm.materials_used} onChange={(e) => setDprForm({ ...dprForm, materials_used: e.target.value })} placeholder="e.g., 45 bags OPC cement, 2.5 MT 12mm TMT" className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Hindrances / Safety Issues</label>
              <input value={dprForm.hindrances} onChange={(e) => setDprForm({ ...dprForm, hindrances: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Next Day Plan</label>
              <input value={dprForm.next_day_plan} onChange={(e) => setDprForm({ ...dprForm, next_day_plan: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Site Progress Photo (Optional)</label>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const url = await uploadFile(f);
                    if (url) setDprForm({ ...dprForm, photo_url: url });
                  }
                }}
                className="text-xs"
              />
              {dprForm.photo_url && <p className="text-xs text-emerald-600 mt-1">Uploaded: {dprForm.photo_url}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDprOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" disabled={uploading} className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Save DPR</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: UPLOAD DRAWING */}
      {drawingOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveDrawing} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Upload Site Drawing</h3>
              <button type="button" onClick={() => setDrawingOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
              <select required value={drawingForm.site_id} onChange={(e) => setDrawingForm({ ...drawingForm, site_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Drawing No</label>
                <input required value={drawingForm.drawing_no} onChange={(e) => setDrawingForm({ ...drawingForm, drawing_no: e.target.value })} placeholder="STR-014" className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Revision</label>
                <input required value={drawingForm.revision} onChange={(e) => setDrawingForm({ ...drawingForm, revision: e.target.value })} placeholder="R0 / R1" className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Title</label>
              <input required value={drawingForm.title} onChange={(e) => setDrawingForm({ ...drawingForm, title: e.target.value })} placeholder="2nd Floor Beam & Slab Reinforcement" className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Discipline</label>
                <select value={drawingForm.discipline} onChange={(e) => setDrawingForm({ ...drawingForm, discipline: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  <option value="STRUCTURAL">Structural</option>
                  <option value="ARCHITECTURAL">Architectural</option>
                  <option value="MEP">MEP</option>
                  <option value="ELECTRICAL">Electrical</option>
                  <option value="PLUMBING">Plumbing</option>
                  <option value="APPROVALS">Approvals</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Status</label>
                <select value={drawingForm.status} onChange={(e) => setDrawingForm({ ...drawingForm, status: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  <option value="GFC">GFC (Good for Construction)</option>
                  <option value="FOR_REVIEW">For Review</option>
                  <option value="AS_BUILT">As-Built</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Drawing File (PDF / Image / DWG / DXF)</label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.dwg,.dxf"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const url = await uploadFile(f);
                    if (url) setDrawingForm({ ...drawingForm, file_url: url });
                  }
                }}
                className="text-xs"
              />
              {drawingForm.file_url && <p className="text-xs text-emerald-600 mt-1">Uploaded: {drawingForm.file_url}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDrawingOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" disabled={uploading} className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Save Drawing</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: LOG SNAG */}
      {snagOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveSnag} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Log Quality / Safety Snag</h3>
              <button type="button" onClick={() => setSnagOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
              <select required value={snagForm.site_id} onChange={(e) => setSnagForm({ ...snagForm, site_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Issue Title</label>
              <input required value={snagForm.title} onChange={(e) => setSnagForm({ ...snagForm, title: e.target.value })} placeholder="Honeycombing on Column C12" className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                <select value={snagForm.category} onChange={(e) => setSnagForm({ ...snagForm, category: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  <option value="QUALITY">Quality</option>
                  <option value="SAFETY">Safety</option>
                  <option value="FINISHING">Finishing</option>
                  <option value="MEP">MEP</option>
                  <option value="STRUCTURAL">Structural</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Severity</label>
                <select value={snagForm.severity} onChange={(e) => setSnagForm({ ...snagForm, severity: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Location / Floor</label>
                <input value={snagForm.location_area} onChange={(e) => setSnagForm({ ...snagForm, location_area: e.target.value })} placeholder="Block B — 3rd Floor" className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Due Date</label>
                <input type="date" value={snagForm.due_date} onChange={(e) => setSnagForm({ ...snagForm, due_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Assign to Subcontractor (Optional)</label>
              <select value={snagForm.assigned_to_party_id} onChange={(e) => setSnagForm({ ...snagForm, assigned_to_party_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                <option value="">Unassigned</option>
                {parties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.party_type})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Photo Proof (Optional)</label>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const url = await uploadFile(f);
                    if (url) setSnagForm({ ...snagForm, photo_url: url });
                  }
                }}
                className="text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSnagOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" disabled={uploading} className="px-4 py-2 bg-rose-600 text-white text-sm font-medium rounded-lg">Save Snag</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: PETTY CASH */}
      {pettyOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={savePettyCash} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">
                {pettyForm.txn_type === 'TOPUP' ? 'Issue Petty Cash Top-Up' : 'Log Site Petty Cash Expense'}
              </h3>
              <button type="button" onClick={() => setPettyOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
                <select required value={pettyForm.site_id} onChange={(e) => setPettyForm({ ...pettyForm, site_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                <input required type="date" value={pettyForm.txn_date} onChange={(e) => setPettyForm({ ...pettyForm, txn_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Amount (INR)</label>
                <input required type="number" step="0.01" min="1" value={pettyForm.amount} onChange={(e) => setPettyForm({ ...pettyForm, amount: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                <input value={pettyForm.category} onChange={(e) => setPettyForm({ ...pettyForm, category: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
              <input required value={pettyForm.description} onChange={(e) => setPettyForm({ ...pettyForm, description: e.target.value })} placeholder="e.g., Binding wire, nails & tea" className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Receipt (Optional)</label>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const url = await uploadFile(f);
                    if (url) setPettyForm({ ...pettyForm, receipt_url: url });
                  }
                }}
                className="text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPettyOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" disabled={uploading} className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Save</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EQUIPMENT LOG */}
      {equipOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveEquipment} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Log Equipment &amp; Fuel Usage</h3>
              <button type="button" onClick={() => setEquipOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
                <select required value={equipForm.site_id} onChange={(e) => setEquipForm({ ...equipForm, site_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Log Date</label>
                <input required type="date" value={equipForm.log_date} onChange={(e) => setEquipForm({ ...equipForm, log_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Equipment Name</label>
                <input required value={equipForm.equipment_name} onChange={(e) => setEquipForm({ ...equipForm, equipment_name: e.target.value })} placeholder="JCB 3DX #02" className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                <input required value={equipForm.equipment_type} onChange={(e) => setEquipForm({ ...equipForm, equipment_type: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Ownership</label>
                <select value={equipForm.ownership} onChange={(e) => setEquipForm({ ...equipForm, ownership: e.target.value as 'OWNED' | 'RENTED' })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  <option value="RENTED">Rented</option>
                  <option value="OWNED">Company Owned</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Vendor (if Rented)</label>
                <select value={equipForm.vendor_id} onChange={(e) => setEquipForm({ ...equipForm, vendor_id: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                  <option value="">None</option>
                  {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Hours Used</label>
                <input type="number" step="0.5" min="0" value={equipForm.hours_used} onChange={(e) => setEquipForm({ ...equipForm, hours_used: e.target.value })} className="w-full px-2.5 py-2 border rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Diesel (L)</label>
                <input type="number" step="0.5" min="0" value={equipForm.fuel_liters} onChange={(e) => setEquipForm({ ...equipForm, fuel_liters: e.target.value })} className="w-full px-2.5 py-2 border rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Rental (INR)</label>
                <input type="number" step="50" min="0" value={equipForm.rental_cost} onChange={(e) => setEquipForm({ ...equipForm, rental_cost: e.target.value })} className="w-full px-2.5 py-2 border rounded-lg text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Operator Name</label>
              <input value={equipForm.operator_name} onChange={(e) => setEquipForm({ ...equipForm, operator_name: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEquipOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Save Log</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
