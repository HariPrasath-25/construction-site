import React from 'react';
import { useAuth } from '../context/AuthContext';

interface PermissionGateProps {
  permission: string;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

export const PermissionGate: React.FC<PermissionGateProps> = ({
  permission,
  children,
  fallback = null,
}) => {
  const { user } = useAuth();
  const hasAccess =
    user?.permissions.includes('*') || user?.permissions.includes(permission);

  return hasAccess ? <>{children}</> : <>{fallback}</>;
};
