import { useEffect, useMemo, useRef, useState } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder as cmPlaceholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { linter, lintGutter } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { Icon } from './Icon';
import { formatSize } from '../lib/utils';

export type CodeLanguage = 'json' | 'text';

interface Props {
  value: string;
  onChange?: (value: string) => void;
  language?: CodeLanguage;
  onLanguageChange?: (l: CodeLanguage) => void;
  readOnly?: boolean;
  height?: number;
  placeholder?: string;
  label?: string;
}

// Colors come from the active theme's CSS variables, so every theme and accent works.
const highlight = HighlightStyle.define([
  { tag: t.propertyName, color: 'var(--info)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--accent)' },
  { tag: t.number, color: 'var(--warn)' },
  { tag: [t.bool, t.null], color: '#c58af9' },
  { tag: [t.punctuation, t.separator, t.squareBracket, t.brace], color: 'var(--text-3)' },
  { tag: t.invalid, color: 'var(--bad)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', background: 'var(--surface)', color: 'var(--text)', fontSize: '12px' },
  '&.cm-focused': { outline: '2px solid var(--accent)', outlineOffset: '-1px' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '6px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
  '.cm-gutters': { background: 'var(--sidebar)', color: 'var(--text-3)', border: 'none', borderRight: '1px solid var(--border)' },
  '.cm-activeLine': { background: 'color-mix(in srgb, var(--hover) 55%, transparent)' },
  '.cm-activeLineGutter': { background: 'var(--hover)', color: 'var(--text)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { background: 'var(--accent-soft) !important' },
  '.cm-selectionMatch': { background: 'color-mix(in srgb, var(--warn) 22%, transparent)' },
  '&.cm-focused .cm-matchingBracket': { background: 'color-mix(in srgb, var(--accent) 28%, transparent)', outline: 'none' },
  '.cm-foldPlaceholder': { background: 'var(--raised)', border: '1px solid var(--border)', color: 'var(--text-2)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--bad)' },
  '.cm-tooltip': { background: 'var(--raised)', border: '1px solid var(--border-strong)', color: 'var(--text)', borderRadius: '6px' },
  '.cm-panels': { background: 'var(--raised)', color: 'var(--text)', borderColor: 'var(--border)' },
  '.cm-panel input, .cm-panel button': { font: 'inherit', fontSize: '12px' },
  '.cm-panel input': { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '4px' },
  '.cm-panel button': { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '4px' },
  '.cm-searchMatch': { background: 'color-mix(in srgb, var(--warn) 30%, transparent)' },
  '.cm-searchMatch-selected': { background: 'color-mix(in srgb, var(--accent) 40%, transparent)' },
  '.cm-placeholder': { color: 'var(--text-3)' },
});

interface JsonProblem {
  message: string;
  line: number;
  col: number;
}

const checkJson = (text: string): JsonProblem | null => {
  if (!text.trim()) return null;
  try {
    JSON.parse(text);
    return null;
  } catch (e) {
    const message = (e as Error).message;
    const lc = /line (\d+) column (\d+)/.exec(message);
    if (lc) return { message, line: Number(lc[1]), col: Number(lc[2]) };
    const pos = /position (\d+)/.exec(message);
    if (pos) {
      const before = text.slice(0, Number(pos[1]));
      const lines = before.split('\n');
      return { message, line: lines.length, col: lines[lines.length - 1].length + 1 };
    }
    return { message, line: 1, col: 1 };
  }
};

export const looksLikeJson = (text: string, contentTypeHint = ''): boolean => /json/i.test(contentTypeHint) || /^\s*[{[]/.test(text);

export const CodeEditor = ({ value, onChange, language = 'json', onLanguageChange, readOnly = false, height = 260, placeholder, label }: Props) => {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const emitted = useRef(value);
  const langCompartment = useRef(new Compartment());
  const editableCompartment = useRef(new Compartment());
  const wrapCompartment = useRef(new Compartment());
  const [wrap, setWrap] = useState(true);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [copied, setCopied] = useState(false);

  const problem = useMemo(() => (language === 'json' ? checkJson(value) : null), [value, language]);

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          foldGutter(),
          lintGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          highlightSelectionMatches(),
          syntaxHighlighting(highlight),
          theme,
          cmPlaceholder(placeholder ?? ''),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap, indentWithTab]),
          langCompartment.current.of(language === 'json' ? [json(), linter(jsonParseLinter())] : []),
          editableCompartment.current.of([EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly)]),
          wrapCompartment.current.of(EditorView.lineWrapping),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              const next = u.state.doc.toString();
              emitted.current = next;
              onChange?.(next);
            }
            if (u.selectionSet || u.docChanged) {
              const head = u.state.selection.main.head;
              const line = u.state.doc.lineAt(head);
              setCursor({ line: line.number, col: head - line.from + 1 });
            }
          }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // The editor is created once; later prop changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // External value changes (for example the parent replaced the body).
  useEffect(() => {
    const v = view.current;
    if (!v || value === emitted.current) return;
    emitted.current = value;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: langCompartment.current.reconfigure(language === 'json' ? [json(), linter(jsonParseLinter())] : []) });
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({ effects: editableCompartment.current.reconfigure([EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly)]) });
  }, [readOnly]);

  useEffect(() => {
    view.current?.dispatch({ effects: wrapCompartment.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);

  const replace = (text: string) => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
  };

  const format = () => {
    try {
      replace(JSON.stringify(JSON.parse(value), null, 2));
    } catch {
      // invalid JSON: the status line already says why
    }
  };
  const minify = () => {
    try {
      replace(JSON.stringify(JSON.parse(value)));
    } catch {
      // invalid JSON
    }
  };
  const copy = () => {
    void window.gatekeeper.copy(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };
  const goToProblem = () => {
    const v = view.current;
    if (!v || !problem) return;
    const line = v.state.doc.line(Math.min(problem.line, v.state.doc.lines));
    const pos = Math.min(line.from + problem.col - 1, line.to);
    v.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    v.focus();
  };

  return (
    <div className="codeeditor">
      <div className="ce-bar">
        {label && <span className="ce-label">{label}</span>}
        {onLanguageChange && (
          <div className="seg" role="group" aria-label="Language">
            <button className={language === 'json' ? 'on' : ''} onClick={() => onLanguageChange('json')}>JSON</button>
            <button className={language === 'text' ? 'on' : ''} onClick={() => onLanguageChange('text')}>Text</button>
          </div>
        )}
        {language === 'json' && value.trim() && (
          <button className={problem ? 'ce-pill bad' : 'ce-pill ok'} onClick={goToProblem} disabled={!problem} title={problem ? 'Jump to the error' : 'Valid JSON'}>
            <Icon name={problem ? 'alert' : 'check'} size={12} /> {problem ? `Line ${problem.line}: invalid` : 'Valid'}
          </button>
        )}
        <div className="grow" />
        {language === 'json' && !readOnly && (
          <>
            <button className="btn ghost sm" onClick={format} disabled={!!problem || !value.trim()} title="Pretty-print">Format</button>
            <button className="btn ghost sm" onClick={minify} disabled={!!problem || !value.trim()} title="Remove whitespace">Minify</button>
          </>
        )}
        <button className={wrap ? 'btn ghost sm on' : 'btn ghost sm'} onClick={() => setWrap(!wrap)} title="Wrap long lines">Wrap</button>
        <button className="btn ghost sm" onClick={copy} title="Copy all">
          <Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="ce-host" ref={host} style={{ height }} />
      <div className="ce-status">
        {language === 'json' ? (
          problem ? (
            <button className="ce-problem bad" onClick={goToProblem} title="Jump to the error">
              <Icon name="alert" size={13} /> Line {problem.line}, column {problem.col}: {problem.message.replace(/^.*?JSON\.parse: /, '').slice(0, 90)}
            </button>
          ) : value.trim() ? (
            <span className="ce-ok">
              <Icon name="check" size={13} /> Valid JSON
            </span>
          ) : (
            <span className="dim">Empty</span>
          )
        ) : (
          <span className="dim">Plain text</span>
        )}
        <span className="grow" />
        <span className="dim">
          Ln {cursor.line}, Col {cursor.col} · {formatSize(new Blob([value]).size) || '0 B'}
        </span>
      </div>
    </div>
  );
};
