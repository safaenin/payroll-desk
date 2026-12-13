import { describe, expect, it } from 'vitest';
import { listBrandNotes, type NoteFolder, type NoteSort } from './brandNotes';
import type { BrandNote } from './domain';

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
});
