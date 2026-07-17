import { useEffect, useRef, useState } from 'react';
import { ExternalLink, LoaderCircle, ShieldCheck } from 'lucide-react';

type XWidgetsApi = {
  widgets: {
    load: (element?: HTMLElement) => Promise<void> | void;
  };
};

declare global {
  interface Window {
    twttr?: XWidgetsApi;
  }
}

export default function XTimelineEmbed({ handle, name }: { handle: string; name: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const profileUrl = `https://x.com/${handle}`;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    const renderTimeline = () => {
      try {
        if (!window.twttr?.widgets) { if (!cancelled) setStatus('error'); return; }
        const result = window.twttr.widgets.load(container);
        Promise.resolve(result).then(() => { if (!cancelled) setStatus('ready'); }).catch(() => { if (!cancelled) setStatus('error'); });
      } catch { if (!cancelled) setStatus('error'); }
    };
    const scriptId = 'yunora-x-widgets';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (script?.dataset.failed === 'true') { script.remove(); script = null; }
    const handleLoad = () => renderTimeline();
    const handleError = () => { if (script) script.dataset.failed = 'true'; if (!cancelled) setStatus('error'); };
    if (window.twttr?.widgets) renderTimeline();
    else {
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.src = 'https://platform.x.com/widgets.js';
        script.async = true;
        script.charset = 'utf-8';
        document.head.appendChild(script);
      }
      script.addEventListener('load', handleLoad);
      script.addEventListener('error', handleError);
    }
    return () => {
      cancelled = true;
      script?.removeEventListener('load', handleLoad);
      script?.removeEventListener('error', handleError);
    };
  }, [handle]);

  return <div className="x-timeline-shell" ref={containerRef} data-status={status}>
    {status === 'loading' && <div className="x-embed-loading"><LoaderCircle className="spin" size={17} />正在连接 X 官方时间线…</div>}
    {status === 'error' && <div className="x-embed-error"><ShieldCheck size={18} /><div><strong>官方时间线暂时无法加载</strong><p>可能是当前网络拦截了 X 组件，你仍可直接打开账号主页。</p></div></div>}
    <a className="twitter-timeline" data-height="680" data-theme="light" data-dnt="true" data-chrome="noheader nofooter transparent" href={profileUrl}>查看 {name}（@{handle}）的 X 时间线</a>
    <a className="x-embed-fallback" href={profileUrl} target="_blank" rel="noreferrer">在 X 打开 <ExternalLink size={13} /></a>
  </div>;
}
