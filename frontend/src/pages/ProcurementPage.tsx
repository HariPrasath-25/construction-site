import React, { useEffect, useState } from 'react';
import {
  Package,
  AlertTriangle,
  Plus,
  Check,
  X,
  ArrowRightLeft,
  ArrowUpRight,
  Truck,
  ClipboardList,
  ShoppingCart,
  Edit2,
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

interface MaterialItem {
  id: number;
  material_code: string;
  name: string;
  category: string;
  unit: string;
  reorder_level: number;
  standard_rate: number;
}

interface StockRow {
  site_id: number;
  site_name: string;
  material_id: number;
  material_code: string;
  material_name: string;
  category: string;
  unit: string;
  on_hand_qty: number;
  total_in: number;
  total_out: number;
  reorder_level: number;
  standard_rate: number;
  stock_value: number;
  is_low_stock: boolean;
  last_txn_date: string | null;
}

interface StockMovement {
  id: number;
  txn_date: string;
  txn_type: string;
  qty_change: number;
  ref_type: string | null;
  notes: string | null;
  site_name: string;
  material_code: string;
  material_name: string;
  unit: string;
  boq_code: string | null;
  created_by_name: string;
}

interface IndentRow {
  id: number;
  indent_no: string;
  site_id: number;
  site_name: string;
  material_id: number;
  material_code: string;
  material_name: string;
  unit: string;
  standard_rate: number;
  boq_item_id: number | null;
  boq_code: string | null;
  requested_qty: number;
  required_by_date: string | null;
  priority: 'LOW' | 'NORMAL' | 'URGENT';
  status: 'PENDING' | 'APPROVED' | 'ORDERED' | 'REJECTED';
  notes: string | null;
  requested_by_name: string;
}

interface PORow {
  id: number;
  po_no: string;
  po_date: string;
  expected_delivery: string | null;
  site_id: number;
  site_name: string;
  vendor_id: number;
  vendor_name: string;
  indent_id: number | null;
  indent_no: string | null;
  material_id: number;
  material_code: string;
  material_name: string;
  unit: string;
  ordered_qty: number;
  received_qty: number;
  pending_qty: number;
  unit_rate: number;
  gst_rate: number;
  subtotal: number;
  gst_amount: number;
  total_amount: number;
  status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';
  notes: string | null;
}

interface GRNRow {
  id: number;
  grn_no: string;
  received_date: string;
  challan_no: string | null;
  vehicle_no: string | null;
  site_id: number;
  site_name: string;
  po_id: number;
  po_no: string;
  vendor_name: string;
  material_id: number;
  material_code: string;
  material_name: string;
  unit: string;
  received_qty: number;
  rejected_qty: number;
  accepted_qty: number;
  remarks: string | null;
  received_by_name: string;
}

type TabKey = 'stock' | 'indents' | 'pos' | 'grns' | 'catalog';

const formatINR = (val: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);

const todayISO = () => new Date().toISOString().split('T')[0];

const MATERIAL_CATEGORIES = [
  'Cement',
  'Steel & TMT',
  'Aggregates & Sand',
  'Bricks & Blocks',
  'Plumbing & Sanitary',
  'Electrical',
  'Shuttering & Timber',
  'Paint & Finishing',
  'Consumables',
];

export const ProcurementPage: React.FC = () => {
  const [tab, setTab] = useState<TabKey>('stock');
  const [siteFilter, setSiteFilter] = useState<string>('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [sites, setSites] = useState<SiteOption[]>([]);
  const [vendors, setVendors] = useState<PartyOption[]>([]);
  const [catalog, setCatalog] = useState<MaterialItem[]>([]);
  const [stockSummary, setStockSummary] = useState({ total_stock_value: 0, low_stock_count: 0, tracked_skus: 0 });
  const [stockItems, setStockItems] = useState<StockRow[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [indents, setIndents] = useState<IndentRow[]>([]);
  const [pos, setPos] = useState<PORow[]>([]);
  const [grns, setGrns] = useState<GRNRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Dynamic BOQ options for modals
  const [boqOptions, setBoqOptions] = useState<BOQOption[]>([]);

  // Modals
  const [materialModalOpen, setMaterialModalOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<MaterialItem | null>(null);
  const [matForm, setMatForm] = useState({
    material_code: '',
    name: '',
    category: 'Cement',
    unit: 'Bags',
    reorder_level: '50',
    standard_rate: '380',
  });

  const [indentModalOpen, setIndentModalOpen] = useState(false);
  const [indentForm, setIndentForm] = useState({
    site_id: '',
    material_id: '',
    boq_item_id: '',
    requested_qty: '',
    required_by_date: '',
    priority: 'NORMAL',
    notes: '',
  });

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poForm, setPoForm] = useState({
    site_id: '',
    vendor_id: '',
    indent_id: '',
    boq_item_id: '',
    material_id: '',
    po_date: todayISO(),
    expected_delivery: '',
    ordered_qty: '',
    unit_rate: '',
    gst_rate: '18',
    notes: '',
  });

  const [grnModalOpen, setGrnModalOpen] = useState(false);
  const [grnPo, setGrnPo] = useState<PORow | null>(null);
  const [grnForm, setGrnForm] = useState({
    po_id: '',
    received_date: todayISO(),
    challan_no: '',
    vehicle_no: '',
    received_qty: '',
    rejected_qty: '0',
    remarks: '',
  });

  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueForm, setIssueForm] = useState({
    site_id: '',
    material_id: '',
    boq_item_id: '',
    txn_date: todayISO(),
    quantity: '',
    notes: '',
  });

  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    from_site_id: '',
    to_site_id: '',
    material_id: '',
    txn_date: todayISO(),
    quantity: '',
    notes: '',
  });

  const loadMasterData = async () => {
    const [sRes, pRes, cRes] = await Promise.all([
      apiClient.get('/api/v1/sites'),
      apiClient.get('/api/v1/parties?page_size=200'),
      apiClient.get('/api/v1/procurement/catalog'),
    ]);
    setSites(sRes.data || []);
    const allParties: PartyOption[] = pRes.data?.items || pRes.data || [];
    setVendors(allParties.filter((p) => p.party_type === 'VENDOR' || p.party_type === 'SUBCONTRACTOR'));
    setCatalog(cRes.data || []);
  };

  const loadOperationalData = async () => {
    setLoading(true);
    setError('');
    try {
      const q = siteFilter ? `?site_id=${siteFilter}` : '';
      const stockQ = `?${[siteFilter ? `site_id=${siteFilter}` : '', lowStockOnly ? 'low_stock_only=true' : '']
        .filter(Boolean)
        .join('&')}`;
      const [stRes, mvRes, indRes, poRes, grnRes] = await Promise.all([
        apiClient.get(`/api/v1/procurement/stock${stockQ === '?' ? '' : stockQ}`),
        apiClient.get(`/api/v1/procurement/stock/movements${q}`),
        apiClient.get(`/api/v1/procurement/indents${q}`),
        apiClient.get(`/api/v1/procurement/purchase-orders${q}`),
        apiClient.get(`/api/v1/procurement/grns${q}`),
      ]);
      setStockSummary(stRes.data?.summary || { total_stock_value: 0, low_stock_count: 0, tracked_skus: 0 });
      setStockItems(stRes.data?.items || []);
      setMovements(mvRes.data || []);
      setIndents(indRes.data || []);
      setPos(poRes.data || []);
      setGrns(grnRes.data || []);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to load procurement data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMasterData();
  }, []);

  useEffect(() => {
    loadOperationalData();
  }, [siteFilter, lowStockOnly]);

  const fetchBOQForSite = async (siteId: string) => {
    if (!siteId) {
      setBoqOptions([]);
      return;
    }
    try {
      const res = await apiClient.get(`/api/v1/sites/${siteId}/boq`);
      setBoqOptions(res.data?.items || []);
    } catch {
      setBoqOptions([]);
    }
  };

  // --- Handlers ---
  const openCreateMaterial = () => {
    setEditingMaterial(null);
    setMatForm({ material_code: '', name: '', category: 'Cement', unit: 'Bags', reorder_level: '50', standard_rate: '380' });
    setMaterialModalOpen(true);
  };

  const openEditMaterial = (m: MaterialItem) => {
    setEditingMaterial(m);
    setMatForm({
      material_code: m.material_code,
      name: m.name,
      category: m.category,
      unit: m.unit,
      reorder_level: String(m.reorder_level),
      standard_rate: String(m.standard_rate),
    });
    setMaterialModalOpen(true);
  };

  const saveMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (editingMaterial) {
        await apiClient.patch(`/api/v1/procurement/catalog/${editingMaterial.id}`, {
          name: matForm.name,
          category: matForm.category,
          unit: matForm.unit,
          reorder_level: Number(matForm.reorder_level || 0),
          standard_rate: Number(matForm.standard_rate || 0),
        });
      } else {
        await apiClient.post('/api/v1/procurement/catalog', {
          material_code: matForm.material_code,
          name: matForm.name,
          category: matForm.category,
          unit: matForm.unit,
          reorder_level: Number(matForm.reorder_level || 0),
          standard_rate: Number(matForm.standard_rate || 0),
        });
      }
      setMaterialModalOpen(false);
      await loadMasterData();
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to save material');
    }
  };

  const saveIndent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/procurement/indents', {
        site_id: Number(indentForm.site_id),
        material_id: Number(indentForm.material_id),
        boq_item_id: indentForm.boq_item_id ? Number(indentForm.boq_item_id) : null,
        requested_qty: Number(indentForm.requested_qty),
        required_by_date: indentForm.required_by_date || null,
        priority: indentForm.priority,
        notes: indentForm.notes || null,
      });
      setIndentModalOpen(false);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to create indent');
    }
  };

  const actOnIndent = async (id: number, action: 'approve' | 'reject') => {
    try {
      await apiClient.post(`/api/v1/procurement/indents/${id}/${action}`);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || `Failed to ${action} indent`);
    }
  };

  const openPOFromIndent = (ind: IndentRow) => {
    setPoForm({
      site_id: String(ind.site_id),
      vendor_id: vendors[0] ? String(vendors[0].id) : '',
      indent_id: String(ind.id),
      boq_item_id: ind.boq_item_id ? String(ind.boq_item_id) : '',
      material_id: String(ind.material_id),
      po_date: todayISO(),
      expected_delivery: ind.required_by_date || '',
      ordered_qty: String(ind.requested_qty),
      unit_rate: String(ind.standard_rate || 0),
      gst_rate: '18',
      notes: `Generated from ${ind.indent_no}`,
    });
    fetchBOQForSite(String(ind.site_id));
    setPoModalOpen(true);
  };

  const savePO = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/procurement/purchase-orders', {
        site_id: Number(poForm.site_id),
        vendor_id: Number(poForm.vendor_id),
        indent_id: poForm.indent_id ? Number(poForm.indent_id) : null,
        boq_item_id: poForm.boq_item_id ? Number(poForm.boq_item_id) : null,
        material_id: Number(poForm.material_id),
        po_date: poForm.po_date,
        expected_delivery: poForm.expected_delivery || null,
        ordered_qty: Number(poForm.ordered_qty),
        unit_rate: Number(poForm.unit_rate),
        gst_rate: Number(poForm.gst_rate || 0),
        notes: poForm.notes || null,
      });
      setPoModalOpen(false);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to create Purchase Order');
    }
  };

  const cancelPO = async (id: number) => {
    try {
      await apiClient.patch(`/api/v1/procurement/purchase-orders/${id}/cancel`);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to cancel PO');
    }
  };

  const openGRNModal = (po?: PORow) => {
    setGrnPo(po || null);
    setGrnForm({
      po_id: po ? String(po.id) : '',
      received_date: todayISO(),
      challan_no: '',
      vehicle_no: '',
      received_qty: po ? String(po.pending_qty) : '',
      rejected_qty: '0',
      remarks: '',
    });
    setGrnModalOpen(true);
  };

  const saveGRN = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/procurement/grns', {
        po_id: Number(grnForm.po_id),
        received_date: grnForm.received_date,
        challan_no: grnForm.challan_no || null,
        vehicle_no: grnForm.vehicle_no || null,
        received_qty: Number(grnForm.received_qty),
        rejected_qty: Number(grnForm.rejected_qty || 0),
        remarks: grnForm.remarks || null,
      });
      setGrnModalOpen(false);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to record GRN');
    }
  };

  const openIssueModal = (row?: StockRow) => {
    const sid = row ? String(row.site_id) : siteFilter || (sites[0] ? String(sites[0].id) : '');
    setIssueForm({
      site_id: sid,
      material_id: row ? String(row.material_id) : catalog[0] ? String(catalog[0].id) : '',
      boq_item_id: '',
      txn_date: todayISO(),
      quantity: '',
      notes: '',
    });
    fetchBOQForSite(sid);
    setIssueModalOpen(true);
  };

  const saveIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/procurement/stock/issue', {
        site_id: Number(issueForm.site_id),
        material_id: Number(issueForm.material_id),
        boq_item_id: issueForm.boq_item_id ? Number(issueForm.boq_item_id) : null,
        txn_date: issueForm.txn_date,
        quantity: Number(issueForm.quantity),
        notes: issueForm.notes || null,
      });
      setIssueModalOpen(false);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to issue stock');
    }
  };

  const openTransferModal = (row?: StockRow) => {
    setTransferForm({
      from_site_id: row ? String(row.site_id) : siteFilter || (sites[0] ? String(sites[0].id) : ''),
      to_site_id: '',
      material_id: row ? String(row.material_id) : catalog[0] ? String(catalog[0].id) : '',
      txn_date: todayISO(),
      quantity: '',
      notes: '',
    });
    setTransferModalOpen(true);
  };

  const saveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiClient.post('/api/v1/procurement/stock/transfer', {
        from_site_id: Number(transferForm.from_site_id),
        to_site_id: Number(transferForm.to_site_id),
        material_id: Number(transferForm.material_id),
        txn_date: transferForm.txn_date,
        quantity: Number(transferForm.quantity),
        notes: transferForm.notes || null,
      });
      setTransferModalOpen(false);
      await loadOperationalData();
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to transfer stock');
    }
  };

  const pendingIndentsCount = indents.filter((i) => i.status === 'PENDING').length;
  const openPosCount = pos.filter((p) => p.status === 'ISSUED' || p.status === 'PARTIAL').length;
  const openPosForGrn = pos.filter((p) => p.status === 'ISSUED' || p.status === 'PARTIAL');

  const poPreviewSub = (Number(poForm.ordered_qty) || 0) * (Number(poForm.unit_rate) || 0);
  const poPreviewGst = poPreviewSub * ((Number(poForm.gst_rate) || 0) / 100);
  const poPreviewTotal = poPreviewSub + poPreviewGst;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Procurement & Site Inventory</h1>
          <p className="text-sm text-slate-500">
            End-to-end Material Indents, Purchase Orders, GRN gate entries, and live site stock balances
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          <PermissionGate permission="inventory:indent">
            <button
              onClick={() => {
                const defaultSite = siteFilter || (sites[0] ? String(sites[0].id) : '');
                setIndentForm({
                  site_id: defaultSite,
                  material_id: catalog[0] ? String(catalog[0].id) : '',
                  boq_item_id: '',
                  requested_qty: '',
                  required_by_date: '',
                  priority: 'NORMAL',
                  notes: '',
                });
                fetchBOQForSite(defaultSite);
                setIndentModalOpen(true);
              }}
              className="px-3 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Raise Indent
            </button>
          </PermissionGate>

          <PermissionGate permission="inventory:manage">
            <button
              onClick={() => {
                const defaultSite = siteFilter || (sites[0] ? String(sites[0].id) : '');
                const firstMat = catalog[0];
                setPoForm({
                  site_id: defaultSite,
                  vendor_id: vendors[0] ? String(vendors[0].id) : '',
                  indent_id: '',
                  boq_item_id: '',
                  material_id: firstMat ? String(firstMat.id) : '',
                  po_date: todayISO(),
                  expected_delivery: '',
                  ordered_qty: '',
                  unit_rate: firstMat ? String(firstMat.standard_rate) : '',
                  gst_rate: '18',
                  notes: '',
                });
                fetchBOQForSite(defaultSite);
                setPoModalOpen(true);
              }}
              className="px-3 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 flex items-center gap-1.5"
            >
              <ShoppingCart className="w-4 h-4" /> New PO
            </button>
          </PermissionGate>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Est. Site Stock Value</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{formatINR(stockSummary.total_stock_value)}</p>
          <p className="text-xs text-slate-400 mt-0.5">{stockSummary.tracked_skus} active site-material SKUs</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Low Stock Alerts</p>
          <p className={`text-2xl font-bold mt-1 ${stockSummary.low_stock_count > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
            {stockSummary.low_stock_count}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">At or below reorder level</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Pending Indents</p>
          <p className={`text-2xl font-bold mt-1 ${pendingIndentsCount > 0 ? 'text-amber-600' : 'text-slate-500'}`}>
            {pendingIndentsCount}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">Awaiting approval / PO</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs uppercase font-semibold text-slate-500">Open Purchase Orders</p>
          <p className="text-2xl font-bold text-indigo-600 mt-1">{openPosCount}</p>
          <p className="text-xs text-slate-400 mt-0.5">Pending full delivery (GRN)</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            { key: 'stock', label: 'Site Stock & Movements', icon: Package },
            { key: 'indents', label: `Indents (${indents.length})`, icon: ClipboardList },
            { key: 'pos', label: `Purchase Orders (${pos.length})`, icon: ShoppingCart },
            { key: 'grns', label: `GRN Deliveries (${grns.length})`, icon: Truck },
            { key: 'catalog', label: `Material Catalog (${catalog.length})`, icon: Package },
          ] as Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition ${
                active
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SITE STOCK */}
      {tab === 'stock' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="font-semibold text-slate-800">On-Hand Site Stock</h2>
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(e) => setLowStockOnly(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Low stock only
                </label>
              </div>
              <div className="flex items-center gap-2">
                <PermissionGate permission="inventory:indent">
                  <button
                    onClick={() => openIssueModal()}
                    className="px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 rounded-lg hover:bg-amber-100 flex items-center gap-1"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" /> Issue / Consume
                  </button>
                </PermissionGate>
                <PermissionGate permission="inventory:manage">
                  <button
                    onClick={() => openTransferModal()}
                    className="px-3 py-1.5 text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg hover:bg-indigo-100 flex items-center gap-1"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" /> Transfer Between Sites
                  </button>
                </PermissionGate>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                  <tr>
                    <th className="px-4 py-3">Site</th>
                    <th className="px-4 py-3">Material</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">On Hand</th>
                    <th className="px-4 py-3 text-right">Reorder Level</th>
                    <th className="px-4 py-3 text-right">Est. Value</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {!loading && stockItems.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No stock balances yet. Add materials to the Catalog, raise a PO, and record a GRN delivery.
                      </td>
                    </tr>
                  )}
                  {stockItems.map((s) => (
                    <tr key={`${s.site_id}-${s.material_id}`} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-800">{s.site_name}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{s.material_name}</p>
                        <p className="text-xs font-mono text-slate-400">{s.material_code}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{s.category}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">
                        {s.on_hand_qty} <span className="text-xs font-normal text-slate-500">{s.unit}</span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-500">
                        {s.reorder_level > 0 ? `${s.reorder_level} ${s.unit}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-slate-800">{formatINR(s.stock_value)}</td>
                      <td className="px-4 py-3">
                        {s.is_low_stock ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700">
                            <AlertTriangle className="w-3 h-3" /> Low Stock
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
                            Healthy
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <PermissionGate permission="inventory:indent">
                          <button
                            onClick={() => openIssueModal(s)}
                            className="text-xs font-medium text-amber-700 hover:underline"
                          >
                            Issue
                          </button>
                        </PermissionGate>
                        <PermissionGate permission="inventory:manage">
                          <button
                            onClick={() => openTransferModal(s)}
                            className="text-xs font-medium text-indigo-600 hover:underline"
                          >
                            Transfer
                          </button>
                        </PermissionGate>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Stock Movements */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b">
              <h2 className="font-semibold text-slate-800">Recent Stock Ledger Movements</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase border-b">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Site</th>
                    <th className="px-4 py-2.5">Material</th>
                    <th className="px-4 py-2.5 text-right">Qty Change</th>
                    <th className="px-4 py-2.5">BOQ</th>
                    <th className="px-4 py-2.5">Notes</th>
                    <th className="px-4 py-2.5">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {movements.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                        No stock movements recorded yet.
                      </td>
                    </tr>
                  )}
                  {movements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-slate-600">{m.txn_date}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            m.qty_change >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {m.txn_type}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{m.site_name}</td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {m.material_name} <span className="text-slate-400">({m.material_code})</span>
                      </td>
                      <td className={`px-4 py-2.5 text-right font-semibold ${m.qty_change >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change} {m.unit}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{m.boq_code || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">{m.notes || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-500">{m.created_by_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: INDENTS */}
      {tab === 'indents' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Indent No</th>
                  <th className="px-4 py-3">Site</th>
                  <th className="px-4 py-3">Material</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3">Required By</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {indents.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      No material indents raised yet.
                    </td>
                  </tr>
                )}
                {indents.map((i) => (
                  <tr key={i.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-mono font-semibold text-slate-800">{i.indent_no}</p>
                      <p className="text-xs text-slate-400">by {i.requested_by_name}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{i.site_name}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{i.material_name}</p>
                      {i.boq_code && <p className="text-xs font-mono text-indigo-600">BOQ: {i.boq_code}</p>}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {i.requested_qty} {i.unit}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{i.required_by_date || '—'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          i.priority === 'URGENT'
                            ? 'bg-rose-100 text-rose-700'
                            : i.priority === 'LOW'
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {i.priority}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          i.status === 'ORDERED'
                            ? 'bg-emerald-100 text-emerald-700'
                            : i.status === 'APPROVED'
                            ? 'bg-indigo-100 text-indigo-700'
                            : i.status === 'REJECTED'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {i.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <PermissionGate permission="inventory:manage">
                        {i.status === 'PENDING' && (
                          <>
                            <button
                              onClick={() => actOnIndent(i.id, 'approve')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100"
                            >
                              <Check className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              onClick={() => actOnIndent(i.id, 'reject')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-rose-50 text-rose-700 rounded hover:bg-rose-100"
                            >
                              <X className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
                        {i.status === 'APPROVED' && (
                          <button
                            onClick={() => openPOFromIndent(i)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700"
                          >
                            Convert to PO
                          </button>
                        )}
                      </PermissionGate>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PURCHASE ORDERS */}
      {tab === 'pos' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">PO No & Date</th>
                  <th className="px-4 py-3">Site & Vendor</th>
                  <th className="px-4 py-3">Material</th>
                  <th className="px-4 py-3 text-right">Received / Ordered</th>
                  <th className="px-4 py-3 text-right">Total (incl. GST)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {pos.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No Purchase Orders issued yet.
                    </td>
                  </tr>
                )}
                {pos.map((po) => {
                  const pct = po.ordered_qty > 0 ? Math.min(100, Math.round((po.received_qty / po.ordered_qty) * 100)) : 0;
                  return (
                    <tr key={po.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-slate-900">{po.po_no}</p>
                        <p className="text-xs text-slate-400">{po.po_date}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{po.vendor_name}</p>
                        <p className="text-xs text-slate-500">{po.site_name}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{po.material_name}</p>
                        <p className="text-xs text-slate-400">
                          {formatINR(po.unit_rate)} / {po.unit} + {po.gst_rate}% GST
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <p className="font-medium text-slate-800">
                          {po.received_qty} / {po.ordered_qty} {po.unit}
                        </p>
                        <div className="w-24 ml-auto h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                          <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatINR(po.total_amount)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                            po.status === 'RECEIVED'
                              ? 'bg-emerald-100 text-emerald-700'
                              : po.status === 'PARTIAL'
                              ? 'bg-amber-100 text-amber-700'
                              : po.status === 'CANCELLED'
                              ? 'bg-slate-100 text-slate-500'
                              : 'bg-indigo-100 text-indigo-700'
                          }`}
                        >
                          {po.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        {(po.status === 'ISSUED' || po.status === 'PARTIAL') && (
                          <PermissionGate permission="inventory:indent">
                            <button
                              onClick={() => openGRNModal(po)}
                              className="px-2.5 py-1 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700"
                            >
                              Record GRN
                            </button>
                          </PermissionGate>
                        )}
                        {po.status === 'ISSUED' && po.received_qty === 0 && (
                          <PermissionGate permission="inventory:manage">
                            <button
                              onClick={() => cancelPO(po.id)}
                              className="text-xs font-medium text-rose-600 hover:underline"
                            >
                              Cancel
                            </button>
                          </PermissionGate>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: GRN DELIVERIES */}
      {tab === 'grns' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">Goods Receipt Notes (Site Gate Deliveries)</h2>
            <PermissionGate permission="inventory:indent">
              <button
                onClick={() => openGRNModal(openPosForGrn[0])}
                disabled={openPosForGrn.length === 0}
                className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1"
              >
                <Truck className="w-3.5 h-3.5" /> Record Delivery GRN
              </button>
            </PermissionGate>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">GRN No & Date</th>
                  <th className="px-4 py-3">PO / Vendor</th>
                  <th className="px-4 py-3">Site & Material</th>
                  <th className="px-4 py-3">Challan / Vehicle</th>
                  <th className="px-4 py-3 text-right">Received</th>
                  <th className="px-4 py-3 text-right">Rejected</th>
                  <th className="px-4 py-3 text-right">Accepted</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {grns.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No Goods Receipt Notes logged yet.
                    </td>
                  </tr>
                )}
                {grns.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-mono font-semibold text-slate-900">{g.grn_no}</p>
                      <p className="text-xs text-slate-400">{g.received_date}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-indigo-600">{g.po_no}</p>
                      <p className="text-slate-700">{g.vendor_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">{g.material_name}</p>
                      <p className="text-xs text-slate-500">{g.site_name}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>DC: {g.challan_no || '—'}</p>
                      <p>Veh: {g.vehicle_no || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {g.received_qty} {g.unit}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-600">
                      {g.rejected_qty > 0 ? `${g.rejected_qty} ${g.unit}` : '0'}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                      +{g.accepted_qty} {g.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: MATERIAL CATALOG */}
      {tab === 'catalog' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b flex items-center justify-between">
            <h2 className="font-semibold text-slate-800">Master Construction Material Catalog</h2>
            <PermissionGate permission="inventory:manage">
              <button
                onClick={openCreateMaterial}
                className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Material
              </button>
            </PermissionGate>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Material Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3 text-right">Reorder Level</th>
                  <th className="px-4 py-3 text-right">Std. Rate</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {catalog.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      Catalog is empty. Add Cement, TMT Steel, M-Sand, Bricks, etc. to get started.
                    </td>
                  </tr>
                )}
                {catalog.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-800">{m.material_code}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{m.name}</td>
                    <td className="px-4 py-3 text-slate-600">{m.category}</td>
                    <td className="px-4 py-3 text-slate-600">{m.unit}</td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {m.reorder_level} {m.unit}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900">{formatINR(m.standard_rate)}</td>
                    <td className="px-4 py-3 text-right">
                      <PermissionGate permission="inventory:manage">
                        <button
                          onClick={() => openEditMaterial(m)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                        >
                          <Edit2 className="w-3.5 h-3.5" /> Edit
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

      {/* MODAL: MATERIAL CATALOG */}
      {materialModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveMaterial} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">
                {editingMaterial ? 'Edit Material' : 'Add Material to Catalog'}
              </h3>
              <button type="button" onClick={() => setMaterialModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Material Code</label>
                <input
                  required
                  disabled={!!editingMaterial}
                  value={matForm.material_code}
                  onChange={(e) => setMatForm({ ...matForm, material_code: e.target.value })}
                  placeholder="CEM-OPC53"
                  className="w-full px-3 py-2 border rounded-lg text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Unit</label>
                <input
                  required
                  value={matForm.unit}
                  onChange={(e) => setMatForm({ ...matForm, unit: e.target.value })}
                  placeholder="Bags / MT / CuM"
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Material Name</label>
              <input
                required
                value={matForm.name}
                onChange={(e) => setMatForm({ ...matForm, name: e.target.value })}
                placeholder="UltraTech OPC 53 Grade Cement"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
              <select
                value={matForm.category}
                onChange={(e) => setMatForm({ ...matForm, category: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                {MATERIAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Reorder Alert Level</label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={matForm.reorder_level}
                  onChange={(e) => setMatForm({ ...matForm, reorder_level: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Standard Rate (INR)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={matForm.standard_rate}
                  onChange={(e) => setMatForm({ ...matForm, standard_rate: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMaterialModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">
                Save Material
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RAISE INDENT */}
      {indentModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveIndent} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Raise Material Indent</h3>
              <button type="button" onClick={() => setIndentModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
              <select
                required
                value={indentForm.site_id}
                onChange={(e) => {
                  setIndentForm({ ...indentForm, site_id: e.target.value, boq_item_id: '' });
                  fetchBOQForSite(e.target.value);
                }}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">Select site</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Material</label>
              <select
                required
                value={indentForm.material_id}
                onChange={(e) => setIndentForm({ ...indentForm, material_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">Select material</option>
                {catalog.map((m) => (
                  <option key={m.id} value={m.id}>{m.material_code} — {m.name} ({m.unit})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Requested Quantity</label>
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={indentForm.requested_qty}
                  onChange={(e) => setIndentForm({ ...indentForm, requested_qty: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Priority</label>
                <select
                  value={indentForm.priority}
                  onChange={(e) => setIndentForm({ ...indentForm, priority: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="LOW">Low</option>
                  <option value="NORMAL">Normal</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Required By</label>
                <input
                  type="date"
                  value={indentForm.required_by_date}
                  onChange={(e) => setIndentForm({ ...indentForm, required_by_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">BOQ Cost Code (Optional)</label>
                <select
                  value={indentForm.boq_item_id}
                  onChange={(e) => setIndentForm({ ...indentForm, boq_item_id: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">None</option>
                  {boqOptions.map((b) => (
                    <option key={b.id} value={b.id}>{b.item_code} — {b.description}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Notes</label>
              <textarea
                rows={2}
                value={indentForm.notes}
                onChange={(e) => setIndentForm({ ...indentForm, notes: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIndentModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Submit Indent</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CREATE PURCHASE ORDER */}
      {poModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={savePO} className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Issue Purchase Order</h3>
              <button type="button" onClick={() => setPoModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
                <select
                  required
                  value={poForm.site_id}
                  onChange={(e) => {
                    setPoForm({ ...poForm, site_id: e.target.value });
                    fetchBOQForSite(e.target.value);
                  }}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">Select site</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Vendor / Supplier</label>
                <select
                  required
                  value={poForm.vendor_id}
                  onChange={(e) => setPoForm({ ...poForm, vendor_id: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">Select vendor</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Material</label>
              <select
                required
                value={poForm.material_id}
                onChange={(e) => {
                  const mat = catalog.find((c) => String(c.id) === e.target.value);
                  setPoForm({
                    ...poForm,
                    material_id: e.target.value,
                    unit_rate: mat ? String(mat.standard_rate) : poForm.unit_rate,
                  });
                }}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">Select material</option>
                {catalog.map((m) => (
                  <option key={m.id} value={m.id}>{m.material_code} — {m.name} ({m.unit})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Ordered Qty</label>
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={poForm.ordered_qty}
                  onChange={(e) => setPoForm({ ...poForm, ordered_qty: e.target.value })}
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
                  value={poForm.unit_rate}
                  onChange={(e) => setPoForm({ ...poForm, unit_rate: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">GST %</label>
                <select
                  value={poForm.gst_rate}
                  onChange={(e) => setPoForm({ ...poForm, gst_rate: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="0">0%</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                  <option value="28">28%</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">PO Date</label>
                <input
                  required
                  type="date"
                  value={poForm.po_date}
                  onChange={(e) => setPoForm({ ...poForm, po_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Expected Delivery</label>
                <input
                  type="date"
                  value={poForm.expected_delivery}
                  onChange={(e) => setPoForm({ ...poForm, expected_delivery: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border text-xs space-y-1">
              <div className="flex justify-between"><span>Subtotal:</span><span>{formatINR(poPreviewSub)}</span></div>
              <div className="flex justify-between"><span>GST ({poForm.gst_rate}%):</span><span>{formatINR(poPreviewGst)}</span></div>
              <div className="flex justify-between font-bold text-slate-900 border-t pt-1">
                <span>PO Total:</span><span>{formatINR(poPreviewTotal)}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPoModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg">Issue PO</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RECORD GRN */}
      {grnModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveGRN} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Record Goods Receipt Note (GRN)</h3>
              <button type="button" onClick={() => setGrnModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Purchase Order</label>
              <select
                required
                value={grnForm.po_id}
                onChange={(e) => {
                  const chosen = openPosForGrn.find((p) => String(p.id) === e.target.value) || null;
                  setGrnPo(chosen);
                  setGrnForm({ ...grnForm, po_id: e.target.value, received_qty: chosen ? String(chosen.pending_qty) : '' });
                }}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">Select open PO</option>
                {openPosForGrn.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.po_no} — {p.material_name} (Pending: {p.pending_qty} {p.unit})
                  </option>
                ))}
              </select>
            </div>
            {grnPo && (
              <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded">
                Site: <strong>{grnPo.site_name}</strong> • Vendor: <strong>{grnPo.vendor_name}</strong> • Pending: <strong>{grnPo.pending_qty} {grnPo.unit}</strong>
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Received Qty</label>
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={grnForm.received_qty}
                  onChange={(e) => setGrnForm({ ...grnForm, received_qty: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Rejected / Damaged Qty</label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={grnForm.rejected_qty}
                  onChange={(e) => setGrnForm({ ...grnForm, rejected_qty: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Delivery Challan No</label>
                <input
                  value={grnForm.challan_no}
                  onChange={(e) => setGrnForm({ ...grnForm, challan_no: e.target.value })}
                  placeholder="DC-2026-104"
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Vehicle No</label>
                <input
                  value={grnForm.vehicle_no}
                  onChange={(e) => setGrnForm({ ...grnForm, vehicle_no: e.target.value })}
                  placeholder="TN-09-AB-1234"
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Received Date</label>
              <input
                required
                type="date"
                value={grnForm.received_date}
                onChange={(e) => setGrnForm({ ...grnForm, received_date: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGrnModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg">
                Save GRN &amp; Add Stock
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ISSUE / CONSUME STOCK */}
      {issueModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveIssue} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Issue / Consume Site Material</h3>
              <button type="button" onClick={() => setIssueModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Site</label>
              <select
                required
                value={issueForm.site_id}
                onChange={(e) => {
                  setIssueForm({ ...issueForm, site_id: e.target.value, boq_item_id: '' });
                  fetchBOQForSite(e.target.value);
                }}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">Select site</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Material</label>
              <select
                required
                value={issueForm.material_id}
                onChange={(e) => setIssueForm({ ...issueForm, material_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">Select material</option>
                {catalog.map((m) => (
                  <option key={m.id} value={m.id}>{m.material_code} — {m.name} ({m.unit})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Quantity Issued</label>
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={issueForm.quantity}
                  onChange={(e) => setIssueForm({ ...issueForm, quantity: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                <input
                  required
                  type="date"
                  value={issueForm.txn_date}
                  onChange={(e) => setIssueForm({ ...issueForm, txn_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">BOQ Cost Code (Optional)</label>
              <select
                value={issueForm.boq_item_id}
                onChange={(e) => setIssueForm({ ...issueForm, boq_item_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">None</option>
                {boqOptions.map((b) => (
                  <option key={b.id} value={b.id}>{b.item_code} — {b.description}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Work / Consumption Notes</label>
              <input
                value={issueForm.notes}
                onChange={(e) => setIssueForm({ ...issueForm, notes: e.target.value })}
                placeholder="e.g., 2nd floor slab concreting"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIssueModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-amber-600 text-white text-sm font-medium rounded-lg">Record Issue</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: INTER-SITE TRANSFER */}
      {transferModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveTransfer} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-slate-900">Inter-Site Stock Transfer</h3>
              <button type="button" onClick={() => setTransferModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">From Site</label>
                <select
                  required
                  value={transferForm.from_site_id}
                  onChange={(e) => setTransferForm({ ...transferForm, from_site_id: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">Source site</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">To Site</label>
                <select
                  required
                  value={transferForm.to_site_id}
                  onChange={(e) => setTransferForm({ ...transferForm, to_site_id: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
                >
                  <option value="">Destination site</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Material</label>
              <select
                required
                value={transferForm.material_id}
                onChange={(e) => setTransferForm({ ...transferForm, material_id: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
              >
                <option value="">Select material</option>
                {catalog.map((m) => (
                  <option key={m.id} value={m.id}>{m.material_code} — {m.name} ({m.unit})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Quantity</label>
                <input
                  required
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={transferForm.quantity}
                  onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Transfer Date</label>
                <input
                  required
                  type="date"
                  value={transferForm.txn_date}
                  onChange={(e) => setTransferForm({ ...transferForm, txn_date: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Remarks</label>
              <input
                value={transferForm.notes}
                onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
                placeholder="Vehicle / gate pass notes"
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTransferModalOpen(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
              <button type="submit" className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg">Transfer Stock</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
