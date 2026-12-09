import React from 'react';
import { Check, Copy } from 'lucide-react';
import { useCopyToClipboard } from '../../useBrowserHooks';

function extractReactNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractReactNodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractReactNodeText(node.props.children);
  }
  return '';
}

function extractLanguageLabel(children: React.ReactNode): string {
  const nodes = React.Children.toArray(children);
  for (const child of nodes) {
    if (React.isValidElement<{ className?: string }>(child)) {
      const className = child.props.className || '';
      const match = className.match(/language-([a-z0-9_+-]+)/i);
      if (match?.[1]) return match[1].toLowerCase();
    }
  }
  return 'text';
}

export function MarkdownCodeBlock({ children }: { children: React.ReactNode }) {
  const { copiedKey, copy } = useCopyToClipboard(1500);
  const codeText = extractReactNodeText(children).replace(/\n$/, '');
  const language = extractLanguageLabel(children);
  const copied = copiedKey === 'code';

  return (
    <div className="agent-code-block my-3 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs">
        <span className="font-mono text-[11px] font-medium lowercase text-zinc-400">
          {language}
        </span>
        <button
          type="button"
          onClick={() => copy(codeText, 'code')}
          aria-label="Copy code"
          className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
        >
          {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="max-h-96 overflow-auto p-3.5 text-xs leading-relaxed">{children}</pre>
    </div>
  );
}
