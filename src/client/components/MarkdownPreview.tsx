import { useMemo } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';

export default function MarkdownPreview({ content, title, coverUrl, accent = '#b94b32' }: { content: string; title?: string; coverUrl?: string; accent?: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(content || '*开始输入，预览会出现在这里。*', { async: false }) as string), [content]);
  return <article className="article-preview" style={{ '--article-accent': accent } as React.CSSProperties}>
    {coverUrl && <img className="preview-cover" src={coverUrl} alt="文章封面" />}
    {title && <h1 className="preview-title">{title}</h1>}
    <div dangerouslySetInnerHTML={{ __html: html }} />
  </article>;
}
