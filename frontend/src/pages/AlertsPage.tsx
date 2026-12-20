import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  RefreshCw,
  CheckCheck,
  Trash2,
  ExternalLink,
  AlertOctagon,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { apiClient } from '../api/client';

interface AlertItem {
  id: number;
  category: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  message: string;
  link_path: string | null;
  is_read: boolean | number;
  created_at: string;
}

const CATEGORIES = ['ALL', 'BUDGET', 'INVENTORY', 'INVOICE', 'APPROVAL', 'SNAG', 'MILESTONE'];

export const AlertsPage: React.FC = () => {
  const [items, setItems] = useState<AlertItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [category, setCategory] = useState('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadAlerts = async (autoSync = false) => {
    setLoading(true);
    try {
      const res = await apiClient.get('/api/v1/alerts', {
        params: {
          category: category === 'ALL' ? undefined : category,
          unread_only: unreadOnly,
          auto_sync: autoSync,
        },
      });
      setItems(res.data?.items || []);
      setUnreadCount(res.data?.unread_count || 0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAlerts(true);
  }, [category, unreadOnly]);

  const markRead = async (id: number) => {
    await apiClient.patch(`/api/v1/alerts/${id}/read`);
    loadAlerts(false);
  };

  const markAllRead = async () => {
    await apiClient.post('/api/v1/alerts/mark-all-read');
    loadAlerts(false);
  };

  const dismiss = async (id: number) => {
    await apiClient.delete(`/api/v1/alerts/${id}`);
    loadAlerts(false);
  };

  const severityIcon = (sev: string) => {
    if (sev === 'CRITICAL') return <AlertOctagon className="w-5 h-5 text-rose-600 shrink-0" />;
    if (sev === 'WARNING') return <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />;
    return <Info className="w-5 h-5 text-indigo-500 shrink-0" />;
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Bell className="w-6 h-6 text-indigo-600" />
            Alerts &amp; Notifications Center
            {unreadCount > 0 && (
              <span className="ml-1 px-2.5 py-0.5 text-xs font-bold rounded-full bg-rose-100 text-rose-700">
                {unreadCount} unread
              </span>
            )}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Automated operational alerts for BOQ overruns, low material stock, overdue invoices, pending approvals, snags, and delayed milestones.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadAlerts(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Scan &amp; Sync
          </button>
          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50"
          >
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </button>
        </div>
      </div>

      {/* Category Pills & Unread Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full transition ${
                category === cat
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600"
          />
          Unread only
        </label>
      </div>

      {/* Alert List */}
      <div className="space-y-3">
        {loading && items.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Scanning live site operations for alerts...
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            All clear! No alerts match the current filter.
          </div>
        ) : (
          items.map((item) => {
            const read = Boolean(item.is_read);
            return (
              <div
                key={item.id}
                className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition ${
                  read
                    ? 'bg-white border-slate-200 opacity-75'
                    : 'bg-indigo-50/30 border-indigo-200 shadow-sm'
                }`}
              >
                <div className="flex items-start gap-3">
                  {severityIcon(item.severity)}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{item.title}</span>
                      <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded bg-slate-100 text-slate-600">
                        {item.category}
                      </span>
                      {!read && (
                        <span className="w-2 h-2 rounded-full bg-indigo-600" title="Unread" />
                      )}
                    </div>
                    <p className="text-sm text-slate-600 mt-0.5">{item.message}</p>
                    <p className="text-xs text-slate-400 mt-1">
                      {new Date(item.created_at).toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.link_path && (
                    <Link
                      to={item.link_path}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-indigo-700 rounded-lg hover:bg-indigo-50"
                    >
                      Open <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                  {!read && (
                    <button
                      type="button"
                      onClick={() => markRead(item.id)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                    >
                      Mark Read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dismiss(item.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                    title="Dismiss alert"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
