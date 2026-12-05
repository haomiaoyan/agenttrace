import { useId, useState } from 'react';
import './RawSnippetButton.css';

export type RawSnippetButtonProps = { snippet: string; label: string };

/**
 * D15「查看原始记录」入口。
 * 只接收已脱敏的 `redactedSnippet`——不接收原始串，也不可能把它渲染出去。
 * `label` 由调用方给出，约定含「已脱敏」字样，让读者知道看到的是替换过的文本。
 */
export function RawSnippetButton({ snippet, label }: RawSnippetButtonProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="raw-snippet" data-open={open ? '' : undefined}>
      <button
        type="button"
        className="raw-snippet__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="raw-snippet__dot" aria-hidden="true" />
        <span className="raw-snippet__label">{label}</span>
        <svg
          className="raw-snippet__chev"
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="raw-snippet__panel" id={panelId} hidden={!open}>
        <pre className="raw-snippet__code">
          <code>{snippet}</code>
        </pre>
      </div>
    </div>
  );
}

export default RawSnippetButton;
