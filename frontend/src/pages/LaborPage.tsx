import React, { useEffect, useState } from 'react';
import {
  UserCheck,
  Users,
  Wallet,
  Ruler,
  Plus,
  Check,
  X,
  FileText,
  Edit2,
  Save,
} from 'lucide-react';
import { apiClient } from '../api/client';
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

interface BOQOption {
  id: number;
  item_code: string;
  description: string;
}

interface WorkerItem {
  id: number;
  worker_code: string;
  full_name: string;
  trade: string;
  phone: string | null;
  daily_wage: number;
  overtime_hourly_rate: number;
  is_active: boolean;
  site_id: number | null;
  site_name: string;
}

interface AttendanceRow {
  worker_id: number;
  worker_code: string;
  full_name: string;
  trade: string;
  daily_wage: number;
  overtime_hourly_rate: number;
  marked: boolean;
  status: 'PRESENT' | 'HALF_DAY' | 'ABSENT';
  overtime_hours: number;
  wage_earned: number;
  advance_paid: number;
  boq_item_id: number | null;
  notes: string;
}

interface WageSheetRow {
  id: number;
  sheet_no: string;
  site_id: number;
  site_name: string;
  period_start: string;
  period_end: string;
  total_workers: number;
  total_man_days: number;
  gross_wages: number;
  total_advances: number;
  net_payable: number;
  status: 'DRAFT' | 'APPROVED' | 'PAID';
  ledger_entry_id: number | null;
  notes: string | null;
}

interface WorkOrderRow {
  id: number;
  wo_no: string;
  title: string;
  trade: string;
  unit: string;
  contract_qty: number;
  executed_qty: number;
  completion_pct: number;
  unit_rate: number;
  contract_value: number;
  certified_value: number;
  retention_pct: number;
  start_date: string | null;
  end_date: string | null;
  status: string;
  site_id: number;
  site_name: string;
  subcontractor_id: number;
  subcontractor_name: string;
  boq_code: string | null;
}

interface MeasurementRow {
  id: number;
  mb_no: string;
  entry_date: string;
  description: string;
  length_val: number | null;
  width_val: number | null;
  height_val: number | null;
  measured_qty: number;
  unit: string;
  unit_rate: number;
  gross_amount: number;
  retention_pct: number;
  retention_amount: number;
  net_certified_amount: number;
  status: 'RECORDED' | 'CERTIFIED' | 'BILLED';
  invoice_id: number | null;
  work_order_id: number;
  wo_no: string;
  wo_title: string;
  site_name: string;
  subcontractor_name: string;
}

type TabKey = 'attendance' | 'payroll' | 'mb' | 'roster';

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

const todayISO = () => new Date().toISOString().split('T')[0];

const TRADES = [
  'Mason',
  'Helper / Mazdoor',
  'Bar Bender',
  'Carpenter / Shuttering',
  'Electrician',
  'Plumber',
  'Welder / Fabricator',
  'Painter',
  'Tile / Flooring Layer',
  'Equipment Operator',
  'Site Supervisor',
];

export const LaborPage: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('attendance');
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [subcontractors, setSubcontractors] = useState<PartyOption[]>([]);
  const [selectedSite, setSelectedSite] = useState<string>('');
  const [workDate, setWorkDate] = useState<string>(todayISO());

  const [workers, setWorkers] = useState<WorkerItem[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRow[]>([]);
  const [attSummary, setAttSummary] = useState({ present: 0, half_day: 0, absent: 0, man_days: 0, total_wages: 0, total_advances: 0 });
  const [wageSheets, setWageSheets] = useState<WageSheetRow[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderRow[]>([]);
  const [measurements, setMeasurements] = useState<MeasurementRow[]>([]);
  const [boqOptions, setBoqOptions] = useState<BOQOption[]>([]);

  const [savingAtt, setSavingAtt] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // Modals
  const [workerModalOpen, setWorkerModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<WorkerItem | null>(null);
  const [workerForm, setWorkerForm] = useState({
    worker_code: '',
    full_name: '',
    trade: 'Mason',
    phone: '',
    site_id: '',
    daily_wage: '850',
    overtime_hourly_rate: '120',
  });

  const [wageGenOpen, setWageGenOpen] = useState(false);
  const [wageGenForm, setWageGenForm] = useState({
    site_id: '',
    period_start: todayISO(),
    period_end: todayISO(),
    notes: '',
  });

  const [paySheet, setPaySheet] = useState<WageSheetRow | null>(null);
  const [payForm, setPayForm] = useState({
    txn_date: todayISO(),
    payment_mode: 'CASH',
    ref_no: '',
    remarks: '',
  });

  const [woModalOpen, setWoModalOpen] = useState(false);
  const [woForm, setWoForm] = useState({
    site_id: '',
    subcontractor_id: '',
    boq_item_id: '',
    title: '',
    trade: 'Plastering & Masonry',
    unit: 'SqFt',
    contract_qty: '',
    unit_rate: '',
    retention_pct: '5',
    start_date: todayISO(),
    end_date: '',
    notes: '',
  });

  const [mbModalOpen, setMbModalOpen] = useState(false);
  const [mbForm, setMbForm] = useState({
    work_order_id: '',
    entry_date: todayISO(),
    description: '',
    length_val: '',
    width_val: '',
    height_val: '',
    measured_qty: '',
  });

  const [billMb, setBillMb] = useState<MeasurementRow | null>(null);
  const [billForm, setBillForm] = useState({
    invoice_no: '',
    invoice_date: todayISO(),
    due_date: '',
    gst_rate: '18',
    gst_type: 'INTRA_STATE',
    tds_rate: '1',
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
    const sList: SiteOption[] = sRes.data || [];
    setSites(sList);
    if (!selectedSite && sList.length > 0) {
      setSelectedSite(String(sList[0].id));
    }
    const allParties: PartyOption[] = pRes.data?.items || pRes.data || [];
    setSubcontractors(allParties.filter((p) => p.party_type === 'SUBCONTRACTOR' || p.party_type === 'VENDOR'));
  };

  const loadData = async () => {
    setError('');
    try {
      const q = selectedSite ? `?site_id=${selectedSite}` : '';
      const [wRes, wsRes, woRes, mbRes] = await Promise.all([
        apiClient.get(`/api/v1/labor/workers${q}`),
        apiClient.get(`/api/v1/labor/wage-sheets${q}`),
        apiClient.get(`/api/v1/labor/work-orders${q}`),
        apiClient.get(`/api/v1/labor/measurements${q}`),
      ]);
      setWorkers(wRes.data || []);
      setWageSheets(wsRes.data || []);
      setWorkOrders(woRes.data || []);
      setMeasurements(mbRes.data || []);

      if (selectedSite) {
        const attRes = await apiClient.get(`/api/v1/labor/attendance?site_id=${selectedSite}&work_date=${workDate}`);
        setAttendance(attRes.data?.items || []);
        setAttSummary(attRes.data?.summary || { present: 0, half_day: 0, absent: 0, man_days: 0, total_wages: 0, total_advances: 0 });
      }
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to load labor data');
    }
  };

  const fetchBOQ = async (sid: string) => {
    if (!sid) {
      setBoqOptions([]);
      return;
    }
    try {
      const res = await apiClient.get(`/api/v1/sites/${sid}/boq`);
      setBoqOptions(res.data?.items || []);
    } catch {
      setBoqOptions([]);
    }
  };

  useEffect(() => {
    loadMaster();
  }, []);

  useEffect(() => {
    if (sites.length > 0) {
      loadData();
    }
  }, [selectedSite, workDate, sites.length]);

  // --- Attendance inline editing ---
  const updateAttRow = (workerId: number, patch: Partial<AttendanceRow>) => {
    setAttendance((prev) =>
      prev.map((row) => {
        if (row.worker_id !== workerId) return row;
        const next = { ...row, ...patch };
        const mult = next.status === 'PRESENT' ? 1 : next.status === 'HALF_DAY' ? 0.5 : 0;
        next.wage_earned = Math.round((next.daily_wage * mult + (Number(next.overtime_hours) || 0) * next.overtime_hourly_rate) * 100) / 100;
        return next;
      })
    );
  };

  const markAllPresent = () => {
    setAttendance((prev) =>
      prev.map((row) => ({
        ...row,
        status: 'PRESENT',
        wage_earned: Math.round((row.daily_wage + (Number(row.overtime_hours) || 0) * row.overtime_hourly_rate) * 100) / 100,
      }))
    );
  };

  const saveAttendance = async () => {
    if (!selectedSite || attendance.length === 0) return;
    setSavingAtt(true);
    setError('');
    try {
      await apiClient.post('/api/v1/labor/attendance/bulk', {
        site_id: Number(selectedSite),
        work_date: workDate,
        entries: attendance.map((a) => ({
          worker_id: a.worker_id,
          status: a.status,
          overtime_hours: Number(a.overtime_hours || 0),
          advance_paid: Number(a.advance_paid || 0),
          boq_item_id: a.boq_item_id,
          notes: a.notes || null,
        })),
      });
      showToast(`Attendance saved for ${workDate}`);
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to save attendance');
    } finally {
      setSavingAtt(false);
    }
  };

  // --- Workers ---
  const saveWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const body = {
        site_id: workerForm.site_id ? Number(workerForm.site_id) : null,
        worker_code: workerForm.worker_code,
        full_name: workerForm.full_name,
        trade: workerForm.trade,
        phone: workerForm.phone || null,
        daily_wage: Number(workerForm.daily_wage || 0),
        overtime_hourly_rate: Number(workerForm.overtime_hourly_rate || 0),
      };
      if (editingWorker) {
        await apiClient.patch(`/api/v1/labor/workers/${editingWorker.id}`, body);
        showToast('Worker updated');
      } else {
        await apiClient.post('/api/v1/labor/workers', body);
        showToast('Worker added to roster');
      }
      setWorkerModalOpen(false);
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to save worker');
    }
  };

  const toggleWorkerActive = async (w: WorkerItem) => {
    await apiClient.patch(`/api/v1/labor/workers/${w.id}`, { is_active: !w.is_active });
    await loadData();
  };

  // --- Wage Sheets ---
  const generateWageSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiClient.post('/api/v1/labor/wage-sheets/generate', {
        site_id: Number(wageGenForm.site_id),
        period_start: wageGenForm.period_start,
        period_end: wageGenForm.period_end,
        notes: wageGenForm.notes || null,
      });
      setWageGenOpen(false);
      showToast(`Wage sheet ${res.data.sheet_no} generated`);
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to generate wage sheet');
    }
  };

  const payWageSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySheet) return;
    setError('');
    try {
      await apiClient.post(`/api/v1/labor/wage-sheets/${paySheet.id}/pay`, {
        txn_date: payForm.txn_date,
        payment_mode: payForm.payment_mode,
        ref_no: payForm.ref_no || null,
        remarks: payForm.remarks || null,
      });
      setPaySheet(null);
      showToast('Payroll marked PAID and posted to Cashbook');
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to pay wage sheet');
    }
  };

  // --- Work Orders & MB ---
  const saveWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/labor/work-orders', {
        site_id: Number(woForm.site_id),
        subcontractor_id: Number(woForm.subcontractor_id),
        boq_item_id: woForm.boq_item_id ? Number(woForm.boq_item_id) : null,
        title: woForm.title,
        trade: woForm.trade,
        unit: woForm.unit,
        contract_qty: Number(woForm.contract_qty),
        unit_rate: Number(woForm.unit_rate),
        retention_pct: Number(woForm.retention_pct || 0),
        start_date: woForm.start_date || null,
        end_date: woForm.end_date || null,
        notes: woForm.notes || null,
      });
      setWoModalOpen(false);
      showToast('Work Order created');
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to create work order');
    }
  };

  const saveMeasurement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/labor/measurements', {
        work_order_id: Number(mbForm.work_order_id),
        entry_date: mbForm.entry_date,
        description: mbForm.description,
        length_val: mbForm.length_val ? Number(mbForm.length_val) : null,
        width_val: mbForm.width_val ? Number(mbForm.width_val) : null,
        height_val: mbForm.height_val ? Number(mbForm.height_val) : null,
        measured_qty: mbForm.measured_qty ? Number(mbForm.measured_qty) : null,
      });
      setMbModalOpen(false);
      showToast('Measurement Book entry recorded');
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to record measurement');
    }
  };

  const certifyMB = async (id: number) => {
    try {
      await apiClient.post(`/api/v1/labor/measurements/${id}/certify`);
      showToast('Measurement entry certified');
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to certify MB entry');
    }
  };

  const generateBillFromMB = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!billMb) return;
    setError('');
    try {
      const res = await apiClient.post(`/api/v1/labor/measurements/${billMb.id}/create-bill`, {
        invoice_no: billForm.invoice_no || null,
        invoice_date: billForm.invoice_date,
        due_date: billForm.due_date || null,
        gst_rate: Number(billForm.gst_rate || 0),
        gst_type: billForm.gst_type,
        tds_rate: Number(billForm.tds_rate || 0),
      });
      setBillMb(null);
      showToast(`Subcontractor Payable Invoice ${res.data.invoice_no} created`);
      await loadData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to generate subcontractor bill');
    }
  };

  // Computed dimension preview for MB modal
  const dims = [mbForm.length_val, mbForm.width_val, mbForm.height_val].filter(Boolean).map(Number);
  const autoDimQty = dims.length > 0 ? Math.round(dims.reduce((a, b) => a * b, 1) * 1000) / 1000 : null;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Labor, Payroll &amp; Subcontractor MB</h1>
          <p className="text-sm text-slate-500">
            Daily NMR attendance, weekly/monthly wage sheets, and Subcontractor Work Orders with Measurement Books
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedSite}
            onChange={(e) => setSelectedSite(e.target.value)}
            className="px-3 py-2 border rounded-lg bg-white text-sm"
          >
            {sites.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <PermissionGate permission="labor:manage">
            <button
              onClick={() => {
                setEditingWorker(null);
                setWorkerForm({
                  worker_code: '',
                  full_name: '',
                  trade: 'Mason',
                  phone: '',
                  site_id: selectedSite,
                  daily_wage: '850',
                  overtime_hourly_rate: '120',
                });
                setWorkerModalOpen(true);
              }}
              className="px-3 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Add Worker
            </button>
          </PermissionGate>
        </div>
      </div>

      {toast && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {toast}
        </div>
      )}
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
            { key: 'attendance', label: 'Daily Attendance (NMR)', icon: UserCheck },
            { key: 'payroll', label: `Wage Sheets (${wageSheets.length})`, icon: Wallet },
            { key: 'mb', label: `Work Orders & MB (${workOrders.length})`, icon: Ruler },
            { key: 'roster', label: `Worker Roster (${workers.length})`, icon: Users },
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

      {/* TAB 1: DAILY ATTENDANCE (NMR) */}
      {tab === 'attendance' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white p-3.5 rounded-xl border">
              <p className="text-xs text-slate-500 uppercase font-semibold">Present</p>
              <p className="text-xl font-bold text-emerald-600 mt-0.5">{attSummary.present}</p>
            </div>
            <div className="bg-white p-3.5 rounded-xl border">
              <p className="text-xs text-slate-500 uppercase font-semibold">Half Day</p>
              <p className="text-xl font-bold text-amber-600 mt-0.5">{attSummary.half_day}</p>
            </div>
            <div className="bg-white p-3.5 rounded-xl border">
              <p className="text-xs text-slate-500 uppercase font-semibold">Total Man-Days</p>
              <p className="text-xl font-bold text-indigo-600 mt-0.5">{attSummary.man_days}</p>
            </div>
            <div className="bg-white p-3.5 rounded-xl border">
              <p className="text-xs text-slate-500 uppercase font-semibold">Daily Wage Bill</p>
              <p className="text-xl font-bold text-slate-900 mt-0.5">{formatINR(attSummary.total_wages)}</p>
            </div>
            <div className="bg-white p-3.5 rounded-xl border">
              <p className="text-xs text-slate-500 uppercase font-semibold">Advances Paid</p>
              <p className="text-xl font-bold text-rose-600 mt-0.5">{formatINR(attSummary.total_advances)}</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label className="text-xs font-semibold text-slate-600 uppercase">Muster Date:</label>
                <input
                  type="date"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value)}
                  className="px-3 py-1.5 border rounded-lg text-sm"
                />
              </div>
              <PermissionGate permission="labor:attendance">
                <div className="flex items-center gap-2">
                  <button
                    onClick={markAllPresent}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                  >
                    Mark All Present
                  </button>
                  <button
                    onClick={saveAttendance}
                    disabled={savingAtt || attendance.length === 0}
                    className="px-4 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" /> {savingAtt ? 'Saving...' : 'Save Attendance'}
                  </button>
                </div>
              </PermissionGate>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                  <tr>
                    <th className="px-4 py-3">Worker</th>
                    <th className="px-4 py-3">Trade</th>
                    <th className="px-4 py-3 text-right">Daily Rate</th>
                    <th className="px-4 py-3">Attendance Status</th>
                    <th className="px-4 py-3 w-28">OT Hours</th>
                    <th className="px-4 py-3 w-32">Advance (INR)</th>
                    <th className="px-4 py-3 text-right">Earned</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {attendance.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        No active workers assigned to this site yet. Add workers in the Worker Roster tab.
                      </td>
                    </tr>
                  )}
                  {attendance.map((row) => (
                    <tr key={row.worker_id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{row.full_name}</p>
                        <p className="text-xs font-mono text-slate-400">{row.worker_code}</p>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{row.trade}</td>
                      <td className="px-4 py-2.5 text-right text-slate-600">{formatINR(row.daily_wage)}</td>
                      <td className="px-4 py-2.5">
                        <div className="inline-flex rounded-lg border overflow-hidden text-xs">
                          {(['PRESENT', 'HALF_DAY', 'ABSENT'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => updateAttRow(row.worker_id, { status: st })}
                              className={`px-2.5 py-1 font-medium transition ${
                                row.status === st
                                  ? st === 'PRESENT'
                                    ? 'bg-emerald-600 text-white'
                                    : st === 'HALF_DAY'
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-rose-600 text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {st === 'PRESENT' ? 'P' : st === 'HALF_DAY' ? 'HD' : 'A'}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min="0"
                          max="16"
                          step="0.5"
                          value={row.overtime_hours}
                          onChange={(e) => updateAttRow(row.worker_id, { overtime_hours: Number(e.target.value) })}
                          className="w-20 px-2 py-1 border rounded text-xs"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min="0"
                          step="50"
                          value={row.advance_paid}
                          onChange={(e) => updateAttRow(row.worker_id, { advance_paid: Number(e.target.value) })}
                          className="w-24 px-2 py-1 border rounded text-xs"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900">
                        {formatINR(row.wage_earned)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WAGE SHEETS (PAYROLL) */}
      {tab === 'payroll' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">Site Labor Wage Sheets</h2>
            <PermissionGate permission="labor:manage">
              <button
                onClick={() => {
                  setWageGenForm({ site_id: selectedSite, period_start: todayISO(), period_end: todayISO(), notes: '' });
                  setWageGenOpen(true);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Generate Wage Sheet
              </button>
            </PermissionGate>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Sheet No</th>
                  <th className="px-4 py-3">Site &amp; Period</th>
                  <th className="px-4 py-3 text-right">Workers / Man-Days</th>
                  <th className="px-4 py-3 text-right">Gross Wages</th>
                  <th className="px-4 py-3 text-right">Advances</th>
                  <th className="px-4 py-3 text-right">Net Payable</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {wageSheets.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      No wage sheets generated yet. Mark daily attendance first, then generate a weekly/monthly wage sheet.
                    </td>
                  </tr>
                )}
                {wageSheets.map((ws) => (
                  <tr key={ws.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{ws.sheet_no}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">{ws.site_name}</p>
                      <p className="text-xs text-slate-500">{ws.period_start} to {ws.period_end}</p>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {ws.total_workers} workers • {ws.total_man_days} days
                    </td>
                    <td className="px-4 py-3 text-right">{formatINR(ws.gross_wages)}</td>
                    <td className="px-4 py-3 text-right text-rose-600">-{formatINR(ws.total_advances)}</td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900">{formatINR(ws.net_payable)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          ws.status === 'PAID' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {ws.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {ws.status !== 'PAID' ? (
                        <PermissionGate permission="labor:manage">
                          <button
                            onClick={() => {
                              setPaySheet(ws);
                              setPayForm({ txn_date: todayISO(), payment_mode: 'CASH', ref_no: '', remarks: '' });
                            }}
                            className="px-2.5 py-1 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700"
                          >
                            Pay &amp; Post Voucher
                          </button>
                        </PermissionGate>
                      ) : (
                        <span className="text-xs text-slate-400">Cashbook #{ws.ledger_entry_id}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: WORK ORDERS & MEASUREMENT BOOK */}
      {tab === 'mb' && (
        <div className="space-y-6">
          {/* Work Orders */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-slate-800">Subcontractor Work Orders</h2>
              <div className="flex items-center gap-2">
                <PermissionGate permission="labor:attendance">
                  <button
                    disabled={workOrders.length === 0}
                    onClick={() => {
                      setMbForm({
                        work_order_id: workOrders[0] ? String(workOrders[0].id) : '',
                        entry_date: todayISO(),
                        description: '',
                        length_val: '',
                        width_val: '',
                        height_val: '',
                        measured_qty: '',
                      });
                      setMbModalOpen(true);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1"
                  >
                    <Ruler className="w-3.5 h-3.5" /> Record MB Entry
                  </button>
                </PermissionGate>
                <PermissionGate permission="labor:manage">
                  <button
                    onClick={() => {
                      setWoForm({
                        site_id: selectedSite,
                        subcontractor_id: subcontractors[0] ? String(subcontractors[0].id) : '',
                        boq_item_id: '',
                        title: '',
                        trade: 'Plastering & Masonry',
                        unit: 'SqFt',
                        contract_qty: '',
                        unit_rate: '',
                        retention_pct: '5',
                        start_date: todayISO(),
                        end_date: '',
                        notes: '',
                      });
                      fetchBOQ(selectedSite);
                      setWoModalOpen(true);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> New Work Order
                  </button>
                </PermissionGate>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                  <tr>
                    <th className="px-4 py-3">WO No &amp; Title</th>
                    <th className="px-4 py-3">Subcontractor</th>
                    <th className="px-4 py-3 text-right">Executed / Contract</th>
                    <th className="px-4 py-3 text-right">Rate</th>
                    <th className="px-4 py-3 text-right">Contract Value</th>
                    <th className="px-4 py-3 text-right">Certified Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {workOrders.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No subcontractor work orders created yet.
                      </td>
                    </tr>
                  )}
                  {workOrders.map((wo) => (
                    <tr key={wo.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs text-indigo-600 font-semibold">{wo.wo_no}</p>
                        <p className="font-medium text-slate-900">{wo.title}</p>
                        <p className="text-xs text-slate-500">{wo.site_name} • {wo.trade} (Ret: {wo.retention_pct}%)</p>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">{wo.subcontractor_name}</td>
                      <td className="px-4 py-3 text-right">
                        <p className="font-medium text-slate-800">
                          {wo.executed_qty} / {wo.contract_qty} {wo.unit}
                        </p>
                        <div className="w-24 ml-auto h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                          <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${wo.completion_pct}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatINR(wo.unit_rate)} / {wo.unit}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatINR(wo.contract_value)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700">{formatINR(wo.certified_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Measurement Book Entries */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b">
              <h2 className="font-semibold text-slate-800">Measurement Book (MB) Entries</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                  <tr>
                    <th className="px-4 py-3">MB No &amp; Date</th>
                    <th className="px-4 py-3">Work Order &amp; Description</th>
                    <th className="px-4 py-3 text-right">Measured Qty</th>
                    <th className="px-4 py-3 text-right">Gross Amount</th>
                    <th className="px-4 py-3 text-right">Net (after Ret.)</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {measurements.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        No Measurement Book entries logged yet.
                      </td>
                    </tr>
                  )}
                  {measurements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-slate-900">{m.mb_no}</p>
                        <p className="text-xs text-slate-400">{m.entry_date}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-mono text-indigo-600">{m.wo_no} • {m.subcontractor_name}</p>
                        <p className="font-medium text-slate-800">{m.description}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-medium">
                        {m.measured_qty} {m.unit}
                      </td>
                      <td className="px-4 py-3 text-right">{formatINR(m.gross_amount)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatINR(m.net_certified_amount)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                            m.status === 'BILLED'
                              ? 'bg-emerald-100 text-emerald-700'
                              : m.status === 'CERTIFIED'
                              ? 'bg-indigo-100 text-indigo-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <PermissionGate permission="labor:manage">
                          {m.status === 'RECORDED' && (
                            <button
                              onClick={() => certifyMB(m.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-indigo-50 text-indigo-700 rounded hover:bg-indigo-100"
                            >
                              <Check className="w-3.5 h-3.5" /> Certify
                            </button>
                          )}
                          {m.status === 'CERTIFIED' && (
                            <button
                              onClick={() => {
                                setBillMb(m);
                                setBillForm({
                                  invoice_no: `SCB-${m.mb_no}`,
                                  invoice_date: todayISO(),
                                  due_date: '',
                                  gst_rate: '18',
                                  gst_type: 'INTRA_STATE',
                                  tds_rate: '1',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700"
                            >
                              <FileText className="w-3.5 h-3.5" /> Create Bill
                            </button>
                          )}
                          {m.status === 'BILLED' && (
                            <span className="text-xs text-slate-400">Invoice #{m.invoice_id}</span>
                          )}
                        </PermissionGate>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: WORKER ROSTER */}
      {tab === 'roster' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Code &amp; Name</th>
                  <th className="px-4 py-3">Trade</th>
                  <th className="px-4 py-3">Primary Site</th>
                  <th className="px-4 py-3 text-right">Daily Wage</th>
                  <th className="px-4 py-3 text-right">OT Rate / hr</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {workers.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No workers added yet. Click &ldquo;Add Worker&rdquo; to build your site roster.
                    </td>
                  </tr>
                )}
                {workers.map((w) => (
                  <tr key={w.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{w.full_name}</p>
                      <p className="text-xs font-mono text-slate-400">{w.worker_code} {w.phone ? `• ${w.phone}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{w.trade}</td>
                    <td className="px-4 py-3 text-slate-600">{w.site_name}</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatINR(w.daily_wage)}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{formatINR(w.overtime_hourly_rate)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          w.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {w.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <PermissionGate permission="labor:manage">
                        <button
                          onClick={() => {
                            setEditingWorker(w);
                            setWorkerForm({
                              worker_code: w.worker_code,
                              full_name: w.full_name,
                              trade: w.trade,
                              phone: w.phone || '',
                              site_id: w.site_id ? String(w.site_id) : '',
                              daily_wage: String(w.daily_wage),
                              overtime_hourly_rate: String(w.overtime_hourly_rate),
                            });
                            setWorkerModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                        >
                          <Edit2 className="w-3.5 h-3.5" /> Edit
                        </button>
                        <button
                          onClick={() => toggleWorkerActive(w)}
                          className="text-xs font-medium text-slate-500 hover:underline"
                        >
                          {w.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                      </PermissionGate>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT WORKER */}
      {workerModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveWorker} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">{editingWorker ? 'Edit Worker' : 'Add Site Worker'}</h3>
              <button type="button" onClick={() => setWorkerModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Worker Code</label>
                <input
                  required
                  disabled={!!editingWorker}
                  value={workerForm.worker_code}
                  onChange={(e) => setWorkerForm({ ...workerForm, worker_code: e.target.value })}
                  placeholder="WRK-001"
                  className="w-full px-3 py-2 border rounded-lg text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Trade</label>
                <select
                  value={workerForm.trade}
                  onChange={(e) => setWorkerForm({ ...workerForm, trade: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  {TRADES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
              <input
                required
                value={workerForm.full_name}
                onChange={(e) => setWorkerForm({ ...workerForm, full_name: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Phone</label>
                <input
                  value={workerForm.phone}
                  onChange={(e) => setWorkerForm({ ...workerForm, phone: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Assigned Site</label>
                <select
                  value={workerForm.site_id}
                  onChange={(e) => setWorkerForm({ ...workerForm, site_id: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">Floating / All Sites</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Daily Wage (INR)</label>
                <input
                  required
                  type="number"
                  min="0"
                  step="10"
                  value={workerForm.daily_wage}
                  onChange={(e) => setWorkerForm({ ...workerForm, daily_wage: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">OT Rate / Hour (INR)</label>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={workerForm.overtime_hourly_rate}
                  onChange={(e) => setWorkerForm({ ...workerForm, overtime_hourly_rate: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setWorkerModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Save Worker</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: GENERATE WAGE SHEET */}
      {wageGenOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={generateWageSheet} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Generate Labor Wage Sheet</h3>
              <button type="button" onClick={() => setWageGenOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
              <select
                required
                value={wageGenForm.site_id}
                onChange={(e) => setWageGenForm({ ...wageGenForm, site_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Period Start</label>
                <input
                  required
                  type="date"
                  value={wageGenForm.period_start}
                  onChange={(e) => setWageGenForm({ ...wageGenForm, period_start: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Period End</label>
                <input
                  required
                  type="date"
                  value={wageGenForm.period_end}
                  onChange={(e) => setWageGenForm({ ...wageGenForm, period_end: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Notes</label>
              <input
                value={wageGenForm.notes}
                onChange={(e) => setWageGenForm({ ...wageGenForm, notes: e.target.value })}
                placeholder="Weekly muster payout"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setWageGenOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Generate</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: PAY WAGE SHEET */}
      {paySheet && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={payWageSheet} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Pay Wage Sheet &amp; Post Voucher</h3>
              <button type="button" onClick={() => setPaySheet(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <p className="text-xs bg-slate-50 p-3 rounded-lg border">
              <strong>{paySheet.sheet_no}</strong> ({paySheet.period_start} to {paySheet.period_end}) • Net Payable:{' '}
              <strong className="text-emerald-700">{formatINR(paySheet.net_payable)}</strong>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Payment Date</label>
                <input
                  required
                  type="date"
                  value={payForm.txn_date}
                  onChange={(e) => setPayForm({ ...payForm, txn_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Mode</label>
                <select
                  value={payForm.payment_mode}
                  onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="CASH">CASH</option>
                  <option value="UPI">UPI</option>
                  <option value="NEFT">NEFT</option>
                  <option value="IMPS">IMPS</option>
                  <option value="CHEQUE">CHEQUE</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Ref / Voucher No</label>
              <input
                value={payForm.ref_no}
                onChange={(e) => setPayForm({ ...payForm, ref_no: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPaySheet(null)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg">
                Confirm Payout
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CREATE WORK ORDER */}
      {woModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveWorkOrder} className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Create Subcontractor Work Order</h3>
              <button type="button" onClick={() => setWoModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
                <select
                  required
                  value={woForm.site_id}
                  onChange={(e) => {
                    setWoForm({ ...woForm, site_id: e.target.value, boq_item_id: '' });
                    fetchBOQ(e.target.value);
                  }}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Subcontractor</label>
                <select
                  required
                  value={woForm.subcontractor_id}
                  onChange={(e) => setWoForm({ ...woForm, subcontractor_id: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">Select subcontractor</option>
                  {subcontractors.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Work Order Title</label>
              <input
                required
                value={woForm.title}
                onChange={(e) => setWoForm({ ...woForm, title: e.target.value })}
                placeholder="External Plastering — Tower A"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Trade</label>
                <input
                  required
                  value={woForm.trade}
                  onChange={(e) => setWoForm({ ...woForm, trade: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Unit</label>
                <input
                  required
                  value={woForm.unit}
                  onChange={(e) => setWoForm({ ...woForm, unit: e.target.value })}
                  placeholder="SqFt / CuM / Rmt"
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Retention %</label>
                <input
                  type="number"
                  min="0"
                  max="25"
                  step="0.5"
                  value={woForm.retention_pct}
                  onChange={(e) => setWoForm({ ...woForm, retention_pct: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Contract Qty</label>
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={woForm.contract_qty}
                  onChange={(e) => setWoForm({ ...woForm, contract_qty: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Unit Rate (INR)</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0"
                  value={woForm.unit_rate}
                  onChange={(e) => setWoForm({ ...woForm, unit_rate: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">BOQ Cost Code (Optional)</label>
              <select
                value={woForm.boq_item_id}
                onChange={(e) => setWoForm({ ...woForm, boq_item_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">None</option>
                {boqOptions.map((b) => (
                  <option key={b.id} value={b.id}>{b.item_code} — {b.description}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setWoModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Create Work Order</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RECORD MEASUREMENT BOOK ENTRY */}
      {mbModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveMeasurement} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Record Measurement Book (MB)</h3>
              <button type="button" onClick={() => setMbModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Work Order</label>
              <select
                required
                value={mbForm.work_order_id}
                onChange={(e) => setMbForm({ ...mbForm, work_order_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                {workOrders.map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    {wo.wo_no} — {wo.title} ({wo.subcontractor_name})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Entry Date</label>
                <input
                  required
                  type="date"
                  value={mbForm.entry_date}
                  onChange={(e) => setMbForm({ ...mbForm, entry_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Direct Qty (or use L×W×H)</label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  placeholder={autoDimQty ? `Auto: ${autoDimQty}` : 'Enter qty'}
                  value={mbForm.measured_qty}
                  onChange={(e) => setMbForm({ ...mbForm, measured_qty: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Length</label>
                <input
                  type="number"
                  step="0.001"
                  value={mbForm.length_val}
                  onChange={(e) => setMbForm({ ...mbForm, length_val: e.target.value })}
                  className="w-full px-2.5 py-1.5 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Width / Breadth</label>
                <input
                  type="number"
                  step="0.001"
                  value={mbForm.width_val}
                  onChange={(e) => setMbForm({ ...mbForm, width_val: e.target.value })}
                  className="w-full px-2.5 py-1.5 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Height / Depth</label>
                <input
                  type="number"
                  step="0.001"
                  value={mbForm.height_val}
                  onChange={(e) => setMbForm({ ...mbForm, height_val: e.target.value })}
                  className="w-full px-2.5 py-1.5 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Work Description / Location</label>
              <input
                required
                value={mbForm.description}
                onChange={(e) => setMbForm({ ...mbForm, description: e.target.value })}
                placeholder="e.g., 1st Floor East Wall Plastering"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMbModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg">Save MB Entry</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CREATE SUBCONTRACTOR BILL FROM MB */}
      {billMb && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={generateBillFromMB} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Generate Subcontractor Payable Bill</h3>
              <button type="button" onClick={() => setBillMb(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <p className="text-xs bg-slate-50 p-3 rounded-lg border">
              <strong>{billMb.mb_no}</strong> • {billMb.subcontractor_name} • Gross: <strong>{formatINR(billMb.gross_amount)}</strong> (Retention: {billMb.retention_pct}%)
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Invoice No</label>
              <input
                required
                value={billForm.invoice_no}
                onChange={(e) => setBillForm({ ...billForm, invoice_no: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Invoice Date</label>
                <input
                  required
                  type="date"
                  value={billForm.invoice_date}
                  onChange={(e) => setBillForm({ ...billForm, invoice_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Due Date</label>
                <input
                  type="date"
                  value={billForm.due_date}
                  onChange={(e) => setBillForm({ ...billForm, due_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-600 mb-1">GST Type</label>
                <select
                  value={billForm.gst_type}
                  onChange={(e) => setBillForm({ ...billForm, gst_type: e.target.value })}
                  className="w-full px-2 py-2 border rounded-lg text-xs bg-white"
                >
                  <option value="INTRA_STATE">CGST+SGST</option>
                  <option value="INTER_STATE">IGST</option>
                  <option value="EXEMPT">Exempt</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">GST %</label>
                <input
                  type="number"
                  min="0"
                  max="28"
                  value={billForm.gst_rate}
                  onChange={(e) => setBillForm({ ...billForm, gst_rate: e.target.value })}
                  className="w-full px-2 py-2 border rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">TDS % (194C)</label>
                <input
                  type="number"
                  min="0"
                  max="20"
                  step="0.5"
                  value={billForm.tds_rate}
                  onChange={(e) => setBillForm({ ...billForm, tds_rate: e.target.value })}
                  className="w-full px-2 py-2 border rounded-lg text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBillMb(null)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg">
                Create Payable Invoice
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
