import { useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Aperture, BookOpenText, CalendarClock, ChevronLeft, FileText, Flame, LayoutDashboard, LibraryBig, Menu, PenTool, Plus, Settings, Sparkles, X } from 'lucide-react';
import DashboardPage from './pages/DashboardPage';
import StudioPage from './pages/StudioPage';
import TrendsPage from './pages/TrendsPage';
import ArticlesPage from './pages/ArticlesPage';
import EditorPage from './pages/EditorPage';
import KnowledgePage from './pages/KnowledgePage';
import TemplatesPage from './pages/TemplatesPage';
import JobsPage from './pages/JobsPage';
import SettingsPage from './pages/SettingsPage';
import { ToastProvider } from './toast';

const navigation = [
  { to: '/', label: '总览', icon: LayoutDashboard },
  { to: '/studio', label: '创作工坊', icon: PenTool },
  { to: '/trends', label: '热点雷达', icon: Flame },
  { to: '/articles', label: '内容中心', icon: FileText },
  { to: '/knowledge', label: '素材文库', icon: LibraryBig },
  { to: '/templates', label: '模板管理', icon: Aperture },
  { to: '/jobs', label: '批量与定时', icon: CalendarClock },
  { to: '/settings', label: '系统设置', icon: Settings },
];

const pageTitles: Record<string, string> = { '/': '编辑部总览', '/studio': '创作工坊', '/trends': '热点雷达', '/articles': '内容中心', '/knowledge': '素材文库', '/templates': '模板管理', '/jobs': '批量与定时', '/settings': '系统设置' };

function Shell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const title = location.pathname.startsWith('/articles/') ? '文章编辑器' : pageTitles[location.pathname] || 'YUNORA昀光墨流';
  return <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <aside className={`sidebar ${mobileOpen ? 'sidebar-mobile-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><Sparkles size={18} /></div><div className="brand-copy"><strong>昀光墨流</strong><span>YUNORA INKFLOW</span></div><button className="mobile-close" onClick={() => setMobileOpen(false)} aria-label="关闭菜单"><X size={18} /></button></div>
      <NavLink to="/studio" className="new-draft" onClick={() => setMobileOpen(false)} aria-label="开始新创作" title={collapsed ? '开始新创作' : undefined}><Plus size={17} /><span>开始新创作</span></NavLink>
      <nav className="main-nav" aria-label="主导航">{navigation.map(item => <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setMobileOpen(false)} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'} aria-label={item.label} title={collapsed ? item.label : undefined}><item.icon size={18} /><span>{item.label}</span><b /></NavLink>)}</nav>
      <div className="sidebar-note"><BookOpenText size={17} /><div><strong>本地优先</strong><span>内容与密钥保存在你的设备</span></div></div>
      <button className="collapse-button" onClick={() => setCollapsed(value => !value)} aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}><ChevronLeft size={16} /></button>
    </aside>
    {mobileOpen && <div className="mobile-scrim" onClick={() => setMobileOpen(false)} />}
    <div className="workspace">
      <header className="topbar"><div className="topbar-title"><button className="menu-button" onClick={() => setMobileOpen(true)} aria-label="打开菜单"><Menu size={19} /></button><span className="live-dot" /> <strong>{title}</strong></div><div className="topbar-meta"><span>{new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date())}</span><kbd>本地工作台</kbd></div></header>
      <main className="main-content"><Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/studio" element={<StudioPage />} />
        <Route path="/trends" element={<TrendsPage />} />
        <Route path="/articles" element={<ArticlesPage />} />
        <Route path="/articles/:id" element={<EditorPage />} />
        <Route path="/knowledge" element={<KnowledgePage />} />
        <Route path="/templates" element={<TemplatesPage />} />
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes></main>
    </div>
  </div>;
}

export default function App() { return <ToastProvider><Shell /></ToastProvider>; }
