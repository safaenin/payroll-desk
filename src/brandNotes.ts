import type { BrandNote } from './domain';
import { noteBodyPlainText } from './noteFormatting';

export type NoteFolder = 'active' | 'archive' | 'trash';
export const noteSortOptions = {
  updated: 'Last edited',
  newest: 'Newest created',
  oldest: 'Oldest created',
  title: 'Title A–Z',
};
export type NoteSort = keyof typeof noteSortOptions;
export const noteTitle = (note: BrandNote) => note.title || 'Untitled note';

export function listBrandNotes(
  notes: BrandNote[],
  brandNames: ReadonlyMap<string, string>,
  {
    folder,
    brandId,
    search,
    sort,
  }: { folder: NoteFolder; brandId: string; search: string; sort: NoteSort },
) {
  const query = search.trim().toLocaleLowerCase();
  const inFolder = notes.filter((note) =>
    folder === 'trash' ? note.trashed : !note.trashed && note.archived === (folder === 'archive'),
  );
  const visible = inFolder
    .filter(
      (note) =>
        (!brandId || note.brandId === brandId) &&
        (!query ||
          [note.title, brandNames.get(note.brandId), noteBodyPlainText(note.body)].some((value) =>
            value?.toLocaleLowerCase().includes(query),
          )),
    )
    .sort((a, b) => {
      if (folder === 'active' && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      switch (sort) {
        case 'title':
          return noteTitle(a).localeCompare(noteTitle(b), 'en-IN', { sensitivity: 'base' });
        case 'newest':
          return b.createdAt.localeCompare(a.createdAt);
        case 'oldest':
          return a.createdAt.localeCompare(b.createdAt);
        default:
          return b.updatedAt.localeCompare(a.updatedAt);
      }
    });
  return { visible, total: inFolder.length, filtered: Boolean(query || brandId) };
}
