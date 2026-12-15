import { Bold, IndentDecrease, IndentIncrease, Italic, List, ListOrdered } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  editNoteList,
  formatNoteSelection,
  noteBodyLimit,
  noteBodyLines,
  noteInlineParts,
  readNoteBody,
  writeNoteBody,
  type NoteFormat,
} from './noteFormatting';

const formats = [
  { format: 'bold', label: 'Bold', icon: Bold },
  { format: 'italic', label: 'Italic', icon: Italic },
  { format: 'bullets', label: 'Bulleted list', icon: List },
  { format: 'numbers', label: 'Numbered list', icon: ListOrdered },
] as const;

function renderInline(line: string) {
  return noteInlineParts(line).map(({ text, style }, index) => {
    if (style === 'both')
      return (
        <strong key={index}>
          <em>{text}</em>
        </strong>
      );
    if (style === 'bold') return <strong key={index}>{text}</strong>;
    if (style === 'italic') return <em key={index}>{text}</em>;
    return text;
  });
}

function NotePreview({ body }: { body: string }) {
  const { formatted, text } = readNoteBody(body);
  if (!text.trim())
    return <span className="note-preview-placeholder">Your note preview will appear here.</span>;
  if (!formatted) return text;
  const lines = noteBodyLines(text);
  const blocks: ReactNode[] = [];
  let index = 0;
  function renderList(): ReactNode {
    const first = lines[index];
    if (first.kind === 'text') return null;
    const key = index;
    const items: ReactNode[] = [];
    while (index < lines.length) {
      const item = lines[index];
      if (item.kind === 'text' || item.kind !== first.kind || item.depth !== first.depth) break;
      const itemKey = index++;
      const children: ReactNode[] = [];
      while (index < lines.length) {
        const next = lines[index];
        if (next.kind === 'text' || next.depth <= item.depth) break;
        children.push(renderList());
      }
      items.push(
        <li key={itemKey}>
          {renderInline(item.text)}
          {children}
        </li>,
      );
    }
    return first.kind === 'ol' ? (
      <ol key={key} start={first.start}>
        {items}
      </ol>
    ) : (
      <ul key={key}>{items}</ul>
    );
  }

  while (index < lines.length) {
    const line = lines[index];
    const key = index;
    if (line.kind === 'text') {
      blocks.push(<div key={key}>{line.text ? renderInline(line.text) : <br />}</div>);
      index++;
      continue;
    }
    blocks.push(renderList());
  }
  return blocks;
}

export default function NoteBody({
  body,
  readOnly,
  onChange,
}: {
  body: string;
  readOnly: boolean;
  onChange: (body: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const selectionToRestore = useRef<{ start: number; end: number }>(null);
  const { formatted, text } = readNoteBody(body);
  const [preview, setPreview] = useState(formatted);
  const [limitReached, setLimitReached] = useState(false);
  const showingPreview = readOnly || preview;
  const maxLength = noteBodyLimit - writeNoteBody('x', formatted).length + 1;

  useLayoutEffect(() => {
    const selection = selectionToRestore.current;
    if (!selection) return;
    field.current?.setSelectionRange(selection.start, selection.end);
    selectionToRestore.current = null;
  }, [body]);

  function applySelection(selection: { text: string; start: number; end: number }) {
    const input = field.current;
    if (!input) return;
    const next = writeNoteBody(selection.text, true);
    if (next.length > noteBodyLimit) {
      setLimitReached(true);
      return;
    }
    setLimitReached(false);
    input.focus();
    if (next === body) {
      input.setSelectionRange(selection.start, selection.end);
      return;
    }
    selectionToRestore.current = selection;
    onChange(next);
  }

  function applyFormat(format: NoteFormat) {
    const input = field.current;
    if (!input) return;
    applySelection(formatNoteSelection(text, input.selectionStart, input.selectionEnd, format));
  }

  function listChange(action: 'continue' | 'indent' | 'outdent') {
    const input = field.current;
    if (input) return editNoteList(text, input.selectionStart, input.selectionEnd, action);
  }

  return (
    <div className="note-body-field">
      <label htmlFor={showingPreview ? undefined : 'note-body'} id="note-body-label">
        Note
      </label>
      <div className="note-body-surface">
        {!readOnly && (
          <div className="note-format-bar">
            <div className="note-format-options" role="group" aria-label="Note formatting">
              {formats.map(({ format, label, icon: Icon }) => (
                <button
                  key={format}
                  type="button"
                  aria-label={label}
                  title={label}
                  disabled={preview}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyFormat(format)}
                >
                  <Icon size={16} aria-hidden="true" />
                </button>
              ))}
              {(
                [
                  ['outdent', 'Decrease list indent', IndentDecrease],
                  ['indent', 'Increase list indent', IndentIncrease],
                ] as const
              ).map(([action, label, Icon]) => (
                <button
                  key={action}
                  className={action === 'outdent' ? 'note-indent-start' : undefined}
                  type="button"
                  aria-label={label}
                  title={label}
                  disabled={preview}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    const change = listChange(action);
                    if (change) applySelection(change);
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
            <button
              className="note-preview-toggle"
              type="button"
              onClick={() => setPreview(!preview)}
            >
              {preview ? 'Edit' : 'Preview'}
            </button>
          </div>
        )}
        {showingPreview ? (
          <div className="note-body-preview" role="region" aria-label="Note preview" tabIndex={0}>
            <NotePreview body={body} />
          </div>
        ) : (
          <textarea
            ref={field}
            id="note-body"
            rows={8}
            maxLength={maxLength}
            placeholder="Write your note…"
            value={text}
            onChange={(event) => {
              setLimitReached(false);
              onChange(writeNoteBody(event.target.value, formatted));
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (!event.metaKey && !event.ctrlKey && !event.altKey) {
                const action =
                  event.key === 'Tab'
                    ? event.shiftKey
                      ? 'outdent'
                      : 'indent'
                    : event.key === 'Enter' && !event.shiftKey
                      ? 'continue'
                      : null;
                const change = action && listChange(action);
                if (change) {
                  event.preventDefault();
                  applySelection(change);
                }
                return;
              }
              if (event.altKey || event.shiftKey) return;
              const key = event.key.toLowerCase();
              if (key !== 'b' && key !== 'i') return;
              event.preventDefault();
              applyFormat(key === 'b' ? 'bold' : 'italic');
            }}
          />
        )}
      </div>
      {limitReached && <small role="status">Shorten the note before adding formatting.</small>}
    </div>
  );
}
