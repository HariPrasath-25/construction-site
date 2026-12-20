import React from 'react';
import { Loader2 } from 'lucide-react';

export const PageLoader: React.FC<{ label?: string }> = ({ label = 'Loading module...' }) => (
  <div className="flex flex-col items-center justify-center min-h-[50vh] text-slate-500 gap-2">
    <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
    <span className="text-sm font-medium">{label}</span>
  </div>
);
