import { logAction } from './teamClient';
import { useAccess } from './TeamLogin';
import { Archive, NotebookPen, Pin, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BrandNote, State } from './domain';
import type { Brand } from './expenses';
import NoteBody from './NoteBody';
import { noteBodyPlainText, readNoteBody, writeNoteBody } from './noteFormatting';

import {
  listBrandNotes,
  noteSortOptions,
  noteTitle,
  type NoteFolder,
  type NoteSort,
} from './brandNotes';
const folders = [
  { id: 'active', label: 'All notes', icon: NotebookPen },
  { id: 'archive', label: 'Archive', icon: Archive },
  { id: 'trash', label: 'Trash', icon: Trash2 },
] as const;
const emptyCopy = {
  active: ['No notes yet', 'Add a note to keep track of plans, ideas, or reminders.'],
  archive: ['Archive is empty', 'Archived notes will appear here.'],
  trash: ['Trash is empty', 'Notes you move to Trash will appear here.'],
};
const editedDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

type Props = {
  state: State;
  busy: boolean;
  save: (state: State, message: string) => Promise<unknown>;
};

export default function NotesPanel({ state, busy, save }: Props) {
  const { admin, write, member } = useAccess('Notes');
  const brands = [...(state.business?.brands ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const brandNames = new Map(brands.map(({ id, name }) => [id, name]));
  const allNotes = state.brandNotes ?? [];
  const [folder, setFolder] = useState<NoteFolder>('active');
  const [search, setSearch] = useState('');
  const [brandId, setBrandId] = useState('');
  const [sort, setSort] = useState<NoteSort>('updated');
  const [editor, setEditor] = useState<BrandNote | null>(null);
  const { visible, total, filtered } = listBrandNotes(allNotes, brandNames, {
    folder,
    brandId,
    search,
    sort,
  });
  const existing = editor && allNotes.find((note) => note.id === editor.id);
  function clearFilters() {
    setSearch('');
    setBrandId('');
  }
  function newNote() {
    setEditor({
      id: crypto.randomUUID(),
      brandId: brandId || (brands.length === 1 ? brands[0].id : ''),
      title: '',
      body: '',
      pinned: false,
      archived: false,
      trashed: false,
      createdAt: '',
      updatedAt: '',
    });
  }

  return (
    <section className="notes-workspace" aria-label="Brand notes">
      <div className="panel notes-toolbar">
        <div className="notes-toolbar-top">
          <div className="notes-folders" role="group" aria-label="Note folders">
            {folders.map(({ id, label, icon: Icon }) => (
              <button key={id} aria-pressed={folder === id} onClick={() => setFolder(id)}>
                <Icon size={15} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <button
            className="primary"
            hidden={!write}
            disabled={busy || !brands.length}
            onClick={newNote}
          >
            <Plus size={16} aria-hidden="true" /> New note
          </button>
        </div>
        <div className="notes-filters">
          <label>
            Search
            <span className="notes-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                placeholder="Search notes"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </span>
          </label>
          <label>
            Brand
            <select value={brandId} onChange={(event) => setBrandId(event.target.value)}>
              <option value="">All brands</option>
              {brands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sort by
            <select value={sort} onChange={(event) => setSort(event.target.value as NoteSort)}>
              {Object.entries(noteSortOptions).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="notes-results">
        <span role="status">
          {filtered
            ? `${visible.length} of ${total} notes`
            : `${visible.length} ${visible.length === 1 ? 'note' : 'notes'}`}
        </span>
        {filtered && (
          <button className="text-button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>
      {visible.length ? (
        <ul className="notes-grid">
          {visible.map((note) => (
            <li key={note.id}>
              <button
                className="panel note-card"
                disabled={busy}
                onClick={() => {
                  logAction('Opened', note.id, 'Notes');
                  setEditor(note);
                }}
              >
                <span className="note-card-top">
                  <span className="note-brand">
                    {brandNames.get(note.brandId) ?? 'Unknown brand'}
                  </span>
                  {note.pinned && <Pin size={15} role="img" aria-label="Pinned" />}
                </span>
                <strong>{noteTitle(note)}</strong>
                {note.body && <span className="note-preview">{noteBodyPlainText(note.body)}</span>}
                <time dateTime={note.updatedAt}>
                  Edited {editedDate.format(new Date(note.updatedAt))}
                </time>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="panel notes-empty">
          <span className="notes-empty-icon">
            <NotebookPen size={22} aria-hidden="true" />
          </span>
          <h2>{filtered ? 'No matching notes' : emptyCopy[folder][0]}</h2>
          <p>
            {filtered
              ? 'Try a different search or brand.'
              : folder === 'active' && !brands.length
                ? 'Add a brand in Expenses → Brands & businesses to start.'
                : emptyCopy[folder][1]}
          </p>
        </div>
      )}
      {editor && (
        <NoteEditor
          key={editor.id}
          note={editor}
          existing={Boolean(existing)}
          brands={brands}
          close={() => setEditor(null)}
          persist={async (next, message) => {
            await save(
              {
                ...state,
                brandNotes: next
                  ? [...allNotes.filter((note) => note.id !== editor.id), next]
                  : allNotes.filter((note) => note.id !== editor.id),
              },
              message,
            );
            if (!existing) {
              setFolder('active');
              setSearch('');
            }
          }}
        />
      )}
    </section>
  );
}

function NoteEditor({
  note,
  existing,
  brands,
  close,
  persist,
}: {
  note: BrandNote;
  existing: boolean;
  brands: Brand[];
  close: () => void;
  persist: (next: BrandNote | null, message: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const [draft, setDraft] = useState(note);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const dirty =
    draft.title !== note.title ||
    draft.body !== note.body ||
    draft.brandId !== note.brandId ||
    draft.pinned !== note.pinned;
  const { write, admin } = useAccess('Notes');
  const editable = write && !note.trashed;
  const valid = Boolean(
    draft.brandId && (draft.title.trim() || noteBodyPlainText(draft.body).trim()),
  );

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    if (confirm) keepEditing.current?.focus();
  }, [confirm]);

  function requestClose() {
    if (pending.current) return;
    if (confirm) setConfirm(null);
    else if (dirty) setConfirm('discard');
    else close();
  }
  async function apply(next: BrandNote | null, message: string) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await persist(next, message);
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setSaving(false);
    } finally {
      pending.current = false;
    }
  }

  return (
    <dialog
      ref={dialog}
      className="modal note-editor"
      aria-labelledby="note-editor-heading"
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
    >
      <div className="modal-heading">
        <h2 id="note-editor-heading">
          {!write
            ? 'View note'
            : note.trashed
              ? 'Note in Trash'
              : existing
                ? 'Edit note'
                : 'New note'}
        </h2>
        <button
          className="icon-button"
          aria-label="Close note"
          disabled={saving}
          onClick={requestClose}
        >
          <X size={19} />
        </button>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!editable || !valid || confirm || (existing && !dirty)) return;
          const now = new Date().toISOString();
          const { text, formatted } = readNoteBody(draft.body);
          void apply(
            {
              ...draft,
              title: draft.title.trim(),
              body: writeNoteBody(text.trim(), formatted),
              createdAt: note.createdAt || now,
              updatedAt: now,
            },
            'Note saved.',
          );
        }}
      >
        <fieldset disabled={saving || Boolean(confirm)}>
          <label>
            Brand
            <select
              required
              disabled={!editable}
              value={draft.brandId}
              onChange={(event) => setDraft({ ...draft, brandId: event.target.value })}
            >
              <option value="" disabled>
                Select a brand
              </option>
              {brands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input
              autoFocus={editable}
              maxLength={120}
              readOnly={!editable}
              placeholder="Untitled note"
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <NoteBody
            body={draft.body}
            readOnly={!editable}
            onChange={(body) => setDraft({ ...draft, body })}
          />
          {editable && !note.archived && (
            <label className="note-pin">
              <input
                type="checkbox"
                checked={draft.pinned}
                onChange={(event) => setDraft({ ...draft, pinned: event.target.checked })}
              />
              Pin to top
            </label>
          )}
        </fieldset>
        {error && (
          <div className="message error" role="alert">
            {error}
          </div>
        )}
        {confirm ? (
          <div className="note-confirm">
            <p>
              {confirm === 'delete'
                ? 'Permanently delete this note? This action cannot be undone.'
                : 'Discard your unsaved changes?'}
            </p>
            <div className="note-editor-actions">
              <button
                ref={keepEditing}
                type="button"
                className="secondary"
                disabled={saving}
                onClick={() => setConfirm(null)}
              >
                {confirm === 'delete' ? 'Keep note' : 'Keep editing'}
              </button>
              <button
                type="button"
                className="primary note-danger"
                disabled={saving}
                onClick={() =>
                  confirm === 'delete' ? void apply(null, 'Note permanently deleted.') : close()
                }
              >
                {saving
                  ? 'Deleting…'
                  : confirm === 'delete'
                    ? 'Delete permanently'
                    : 'Discard changes'}
              </button>
            </div>
          </div>
        ) : (
          <div className="note-editor-footer">
            {existing && write && (
              <div className="note-editor-actions note-management">
                {note.trashed ? (
                  <>
                    <button
                      hidden={!admin}
                      type="button"
                      className="text-button note-destructive"
                      disabled={saving}
                      onClick={() => setConfirm('delete')}
                    >
                      <Trash2 size={15} /> Delete permanently
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={saving}
                      onClick={() =>
                        void apply(
                          { ...note, trashed: false },
                          note.archived ? 'Note restored to Archive.' : 'Note restored.',
                        )
                      }
                    >
                      <RotateCcw size={15} /> Restore note
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="text-button"
                      disabled={saving || dirty}
                      onClick={() =>
                        void apply(
                          { ...note, archived: !note.archived },
                          note.archived ? 'Note moved back to All notes.' : 'Note archived.',
                        )
                      }
                    >
                      <Archive size={15} /> {note.archived ? 'Unarchive' : 'Archive'}
                    </button>
                    <button
                      hidden={!admin}
                      type="button"
                      className="text-button note-destructive"
                      disabled={saving || dirty}
                      onClick={() => void apply({ ...note, trashed: true }, 'Note moved to Trash.')}
                    >
                      <Trash2 size={15} /> Move to Trash
                    </button>
                  </>
                )}
              </div>
            )}
            {editable && (
              <div className="note-editor-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={requestClose}
                >
                  Cancel
                </button>
                <button
                  className="primary"
                  hidden={!write}
                  disabled={saving || !valid || (existing && !dirty)}
                >
                  {saving ? 'Saving…' : 'Save note'}
                </button>
              </div>
            )}
          </div>
        )}
      </form>
    </dialog>
  );
}
