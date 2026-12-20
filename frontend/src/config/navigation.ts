import {
  BarChart3,
  Bell,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Globe,
  HardHat,
  LayoutDashboard,
  Package,
  ShieldCheck,
  UploadCloud,
  UserCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItemConfig {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  permission?: string;
  superAdminOnly?: boolean;
  showAlertBadge?: boolean;
}

export const SIDEBAR_NAV_ITEMS: NavItemConfig[] = [
  { to: '/platform', label: 'Platform Control', icon: Globe, superAdminOnly: true },
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/alerts', label: 'Alerts & Inbox', icon: Bell, showAlertBadge: true },
  { to: '/sites', label: 'Construction Sites', icon: HardHat },
  { to: '/site-ops', label: 'Site Ops & DPR', icon: ClipboardCheck, permission: 'site_ops:view' },
  { to: '/ledger', label: 'Cashbook & Approvals', icon: BookOpen, permission: 'ledger:view' },
  { to: '/invoices', label: 'Invoices & AR/AP', icon: FileText, permission: 'invoice:view' },
  { to: '/procurement', label: 'Procurement & Stock', icon: Package, permission: 'inventory:view' },
  { to: '/labor', label: 'Labor & Subcontractors', icon: UserCheck, permission: 'labor:view' },
  { to: '/parties', label: 'Vendors & Parties', icon: Users, permission: 'party:view' },
  { to: '/reports', label: 'Executive Reports', icon: BarChart3, permission: 'reports:view' },
  { to: '/imports', label: 'Bulk Excel Import', icon: UploadCloud, permission: 'imports:manage' },
  { to: '/team', label: 'Team & RBAC', icon: ShieldCheck, permission: 'user:manage' },
  { to: '/audit', label: 'Audit Logs', icon: ClipboardList, permission: 'audit:view' },
];

export const MOBILE_BOTTOM_TABS: NavItemConfig[] = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/site-ops', label: 'DPR', icon: ClipboardCheck },
  { to: '/ledger', label: 'Cashbook', icon: BookOpen },
  { to: '/procurement', label: 'Stock', icon: Package },
  { to: '/alerts', label: 'Alerts', icon: Bell, showAlertBadge: true },
];
