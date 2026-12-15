import { describe, expect, it } from 'vitest';
import { listBrandNotes, type NoteFolder, type NoteSort } from './brandNotes';
import type { BrandNote } from './domain';
import {
  editNoteList,
  formatNoteSelection,
  noteBodyLines,
  noteBodyPlainText,
  writeNoteBody,
} from './noteFormatting';

const base: BrandNote = {
  id: 'sample',
  brandId: 'first',
  title: 'Sample review',
  body: 'Compare fabrics',
  pinned: false,
  archived: false,
  trashed: false,
  createdAt: '2026-12-01',
  updatedAt: '2026-12-12',
};
const notes = [
  base,
  {
    ...base,
    id: 'launch',
    title: 'Launch',
    brandId: 'second',
    pinned: true,
    updatedAt: '2026-12-02',
  },
  { ...base, id: 'photos', title: 'Photos', createdAt: '2026-12-04', updatedAt: '2026-12-05' },
  { ...base, id: 'archive', archived: true },
  { ...base, id: 'trash', archived: true, trashed: true },
];
const brands = new Map([
  ['first', 'Basickwear'],
  ['second', 'Second Brand'],
]);
const rows = (folder: NoteFolder, sort: NoteSort = 'updated', search = '', brandId = '') =>
  listBrandNotes(notes, brands, { folder, brandId, search, sort });
const ids = (result: ReturnType<typeof rows>) => result.visible.map(({ id }) => id);

describe('brand note collection', () => {
  it('keeps pinned notes first while sorting the other notes', () => {
    expect(ids(rows('active', 'updated'))).toEqual(['launch', 'sample', 'photos']);
    expect(ids(rows('active', 'newest'))).toEqual(['launch', 'photos', 'sample']);
    expect(ids(rows('active', 'oldest'))).toEqual(['launch', 'sample', 'photos']);
    expect(ids(rows('active', 'title'))).toEqual(['launch', 'photos', 'sample']);
  });

  it('combines brand and text filters within the selected folder', () => {
    expect(ids(rows('active', 'title', '  FABRICS  ', 'second'))).toEqual(['launch']);
    expect(ids(rows('active', 'title', 'Second Brand'))).toEqual(['launch']);
    expect(rows('active', 'title', 'missing').total).toBe(3);
    expect(ids(rows('archive'))).toEqual(['archive']);
    expect(ids(rows('trash'))).toEqual(['trash']);
  });

  it('searches the visible text of formatted notes and preserves legacy plain text', () => {
    const original = 'Compare **fabrics**';
    expect(noteBodyPlainText(original)).toBe(original);

    const formatted = { ...base, body: writeNoteBody('- Compare **fabrics**', true) };
    expect(noteBodyPlainText(formatted.body)).toBe('Compare fabrics');
    expect(
      listBrandNotes([formatted], brands, {
        folder: 'active',
        brandId: '',
        search: 'compare fabrics',
        sort: 'updated',
      }).visible,
    ).toEqual([formatted]);
  });

  it('converts the selected lines to a numbered list and leaves the next line alone', () => {
    const text = '- Samples\n- Photos\nShipping';
    expect(formatNoteSelection(text, 0, text.indexOf('Shipping'), 'numbers').text).toBe(
      '1. Samples\n2. Photos\nShipping',
    );
  });

  it('continues a numbered list at the cursor and renumbers the following items', () => {
    const text = '1. Samples & fabric\n2. Photos';
    const cursor = text.indexOf('\n');
    expect(editNoteList(text, cursor, cursor, 'continue')).toEqual({
      text: '1. Samples & fabric\n2. \n3. Photos',
      start: cursor + 4,
      end: cursor + 4,
    });
    expect(editNoteList('1. Samples\n2. ', 15, 15, 'continue')?.text).toBe('1. Samples\n');
    expect(editNoteList('Plain text', 10, 10, 'continue')).toBeUndefined();
  });

  it('nests list items and keeps nested numbering separate from the parent list', () => {
    const text = '1. Samples\n2. Fabric\n3. Photos';
    const cursor = text.indexOf('Fabric') + 'Fabric'.length;
    const nested = editNoteList(text, cursor, cursor, 'indent')!;
    expect(nested.text).toBe('1. Samples\n  1. Fabric\n2. Photos');
    const next = editNoteList(nested.text, nested.start, nested.end, 'continue')!;
    expect(next.text).toBe('1. Samples\n  1. Fabric\n  2. \n2. Photos');
    expect(noteBodyLines(next.text).map((line) => ('depth' in line ? line.depth : null))).toEqual([
      0, 1, 1, 0,
    ]);
    expect(editNoteList(next.text, next.start, next.end, 'outdent')?.text).toBe(
      '1. Samples\n  1. Fabric\n2. \n3. Photos',
    );
  });
});
