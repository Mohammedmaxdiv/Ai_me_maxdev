import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import hljs from 'highlight.js';
import { Check, Copy } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { t } from '@/src/utils/i18n';

interface CodeBlockProps {
  className?: string;
  children?: ReactNode;
}

function CodeBlock({ className, children }: CodeBlockProps) {
  const lang = useAppStore((s) => s.settings.language);
  const [copied, setCopied] = useState(false);

  const match = /language-([\w-]+)/.exec(className || '');
  const language = match?.[1] || '';
  const codeString = String(children ?? '').replace(/\n$/, '');

  const isInline = !match && !codeString.includes('\n');
  if (isInline) {
    return (
      <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[13px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
        {children}
      </code>
    );
  }

  let highlightedHtml = '';
  try {
    if (language && hljs.getLanguage(language)) {
      highlightedHtml = hljs.highlight(codeString, { language }).value;
    } else {
      highlightedHtml = hljs.highlightAuto(codeString).value;
    }
  } catch {
    highlightedHtml = '';
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeString);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/90" dir="ltr">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-100/80 px-3.5 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <span className="font-mono font-medium">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? t(lang, 'copied') : t(lang, 'copy')}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed text-slate-800 dark:text-slate-100">
        {highlightedHtml ? (
          <code
            className="hljs font-mono"
            dangerouslySetInnerHTML={{ __html: highlightedHtml }}
          />
        ) : (
          <code className="font-mono">{codeString}</code>
        )}
      </pre>
    </div>
  );
}

export function MarkdownMessage({ content }: { content: string }) {
  const sanitizedContent = content.replace(/```aethernet-ui[\s\S]*?```/g, '').trim();

  return (
    <div className="prose-container space-y-3 text-[15px] leading-7 text-slate-800 dark:text-slate-100">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code: ({ className, children }) => <CodeBlock className={className}>{children}</CodeBlock>,
          p: ({ children }) => <p className="leading-7 last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="list-disc space-y-1.5 ps-5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal space-y-1.5 ps-5">{children}</ol>,
          h1: ({ children }) => <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">{children}</h1>,
          h2: ({ children }) => <h2 className="mt-3 text-lg font-semibold text-slate-900 dark:text-white">{children}</h2>,
          h3: ({ children }) => <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">{children}</h3>,
          blockquote: ({ children }) => (
            <blockquote className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-start text-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border-b border-slate-200 bg-slate-100/70 px-3 py-2 text-start font-semibold dark:border-slate-800 dark:bg-slate-800/70">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-slate-100 px-3 py-2 dark:border-slate-800/60">{children}</td>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-teal-700 underline underline-offset-2 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              {children}
            </a>
          ),
        }}
      >
        {sanitizedContent}
      </ReactMarkdown>
    </div>
  );
}
