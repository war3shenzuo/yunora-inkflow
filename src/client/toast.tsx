import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, CircleAlert, X } from 'lucide-react';

type Toast = { id: number; message: string; tone: 'success' | 'error' };
type ToastContextValue = { show: (message: string, tone?: Toast['tone']) => void };
const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts(current => [...current, { id, message, tone }]);
    window.setTimeout(() => setToasts(current => current.filter(toast => toast.id !== id)), 3600);
  }, []);
  const value = useMemo(() => ({ show }), [show]);
  return <ToastContext.Provider value={value}>{children}<div className="toast-stack" aria-live="polite">{toasts.map(toast =>
    <div className={`toast toast-${toast.tone}`} key={toast.id}>{toast.tone === 'success' ? <CheckCircle2 size={18} /> : <CircleAlert size={18} />}<span>{toast.message}</span><button onClick={() => setToasts(current => current.filter(item => item.id !== toast.id))} aria-label="关闭"><X size={15} /></button></div>,
  )}</div></ToastContext.Provider>;
}

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext); if (!value) throw new Error('useToast must be used within ToastProvider'); return value;
}
