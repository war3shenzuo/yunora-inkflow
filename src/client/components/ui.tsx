import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { X, Inbox, LoaderCircle } from 'lucide-react';
import { Badge as ShadcnBadge } from '@/components/ui/badge';
import { Button as ShadcnButton } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
const buttonVariant = { primary: 'default', secondary: 'outline', ghost: 'ghost', danger: 'destructive' } as const;

export function Button({ variant = 'primary', className = '', ...props }: { variant?: AppButtonVariant } & ComponentPropsWithoutRef<'button'>) {
  return <ShadcnButton variant={buttonVariant[variant]} className={cn('button', `button-${variant}`, className)} {...props} />;
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue' }) {
  const variant = tone === 'red' ? 'destructive' : tone === 'neutral' ? 'secondary' : 'outline';
  return <ShadcnBadge variant={variant} className={`badge badge-${tone}`}>{children}</ShadcnBadge>;
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="empty-state"><Inbox size={30} strokeWidth={1.5} /><h3>{title}</h3><p>{description}</p>{action}</div>;
}

export function Loading({ label = '正在整理内容' }: { label?: string }) {
  return <div className="loading"><LoaderCircle className="spin" size={20} /><span>{label}</span></div>;
}

export function Modal({ title, children, onClose, wide = false, className = '' }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; className?: string }) {
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className={cn('modal', wide && 'modal-wide', className)} showCloseButton={false}>
      <DialogHeader className="modal-header"><div><span className="eyebrow">YUNORA / PANEL</span><DialogTitle>{title}</DialogTitle></div><button className="icon-button" onClick={onClose} aria-label="关闭"><X size={18} /></button></DialogHeader>
      <div className="modal-body">{children}</div>
    </DialogContent>
  </Dialog>;
}

export function PageIntro({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: ReactNode }) {
  return <header className="page-intro"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{actions && <div className="page-actions">{actions}</div>}</header>;
}
