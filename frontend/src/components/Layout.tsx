import React, { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Building2, Download, LogOut, Menu, WifiOff, X } from 'lucide-react';
import { apiClient } from '../api/client';
import { MOBILE_BOTTOM_TABS, SIDEBAR_NAV_ITEMS, type NavItemConfig } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import { usePwaStatus } from '../hooks/usePwaStatus';
import { PermissionGate } from './PermissionGate';

export const Layout: React.FC = () => {
  const { user, logout } = useAuth();
  const { isOffline, canInstall, promptInstall } = usePwaStatus();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadAlerts, setUnreadAlerts] = useState<number>(0);

  useEffect(() => {
    let mounted = true;
    apiClient
      .get('/api/v1/alerts/unread-count')
      .then((res) => {
        if (mounted) setUnreadAlerts(res.data?.unread_count || 0);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
      isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
    }`;

  const mobileTabClass = ({ isActive }: { isActive: boolean }) =>
    `flex flex-col items-center justify-center flex-1 py-2 text-[11px] font-medium ${
      isActive ? 'text-indigo-600' : 'text-slate-500'
    }`;

  const isSuperAdmin = Boolean(user?.is_super_admin) || Boolean(user?.permissions?.includes('platform:manage'));

  const renderSidebarItem = (item: NavItemConfig) => {
    if (item.superAdminOnly && !isSuperAdmin) return null;
    const Icon = item.icon;
    const link = (
      <NavLink key={item.to} to={item.to} end={item.end} className={navClass}>
        <Icon className={`w-4 h-4 ${item.superAdminOnly ? 'text-indigo-600' : ''}`} />
        <span className="flex-1">{item.label}</span>
        {item.showAlertBadge && unreadAlerts > 0 && (
          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-rose-600 text-white">
            {unreadAlerts > 99 ? '99+' : unreadAlerts}
          </span>
        )}
      </NavLink>
    );
    return item.permission ? (
      <PermissionGate key={item.to} permission={item.permission}>
        {link}
      </PermissionGate>
    ) : (
      link
    );
  };

  const sidebarContent = (
    <>
      <div>
        <div className="flex items-center justify-between px-2 py-3 mb-4 border-b">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-6 h-6 text-indigo-600 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-slate-900 leading-tight">BuildLedger</p>
              <p className="text-xs text-slate-500 truncate">{user?.company_name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="md:hidden text-slate-400 hover:text-slate-600"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="space-y-1" onClick={() => setMobileOpen(false)}>
          {SIDEBAR_NAV_ITEMS.map(renderSidebarItem)}
        </nav>
      </div>

      <div className="border-t pt-4 space-y-2">
        {canInstall && (
          <button
            type="button"
            onClick={promptInstall}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100"
          >
            <Download className="w-3.5 h-3.5" /> Install Mobile App
          </button>
        )}
        <div>
          <p className="text-sm font-medium text-slate-800 px-2 truncate">{user?.full_name}</p>
          <p className="text-xs text-indigo-600 font-semibold px-2 mb-2">
            {user?.role} {isSuperAdmin ? '· SUPER ADMIN' : ''}
          </p>
        </div>
        <button
          onClick={logout}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 rounded-lg"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden md:flex w-64 bg-white border-r border-slate-200 flex-col justify-between p-4 shrink-0">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-white flex flex-col justify-between p-4 z-10 overflow-y-auto">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {isOffline && (
          <div className="bg-amber-500 text-white text-xs font-semibold px-4 py-1.5 flex items-center justify-center gap-2">
            <WifiOff className="w-3.5 h-3.5" /> You are offline. Cached views remain available; sync resumes when back online.
          </div>
        )}

        <header className="md:hidden flex items-center justify-between bg-white border-b border-slate-200 px-4 py-3 sticky top-0 z-30">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-5 h-5 text-indigo-600 shrink-0" />
            <div className="min-w-0">
              <span className="font-bold text-slate-900 block leading-tight">BuildLedger</span>
              <span className="text-[11px] text-slate-500 truncate block">{user?.company_name}</span>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {canInstall && (
              <button
                type="button"
                onClick={promptInstall}
                className="px-2.5 py-1 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
              >
                Install
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-auto pb-16 md:pb-0">
          <Outlet />
        </main>

        <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 flex items-center z-30">
          {MOBILE_BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink key={tab.to} to={tab.to} end={tab.end} className={mobileTabClass}>
                <div className="relative">
                  <Icon className="w-5 h-5 mb-0.5" />
                  {tab.showAlertBadge && unreadAlerts > 0 && (
                    <span className="absolute -top-1 -right-2 px-1 text-[9px] font-bold rounded-full bg-rose-600 text-white">
                      {unreadAlerts > 9 ? '9+' : unreadAlerts}
                    </span>
                  )}
                </div>
                {tab.label}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
