const markdownPrefix = '<!-- payroll-note-markdown -->\n';
export const noteBodyLimit = 20000;

export function readNoteBody(body: string) {
  const formatted = body.startsWith(markdownPrefix);
  return { formatted, text: formatted ? body.slice(markdownPrefix.length) : body };
}

export function writeNoteBody(text: string, formatted: boolean) {
  return formatted && text ? markdownPrefix + text : text;
}

export type NoteFormat = 'bold' | 'italic' | 'bullets' | 'numbers';

const listIndent = '  ';
const maxListDepth = 8;

function listItem(line: string) {
  const match = /^([ \t]*)([-+*]|\d{1,9}\.)(?:[ \t]+(.*)|$)/.exec(line);
  if (!match) return null;
  const [, indent, marker, content = ''] = match;
  const number = marker.endsWith('.') ? Number(marker.slice(0, -1)) : undefined;
  return {
    indent,
    depth: Math.min(maxListDepth, Math.floor(indent.replaceAll('\t', listIndent).length / 2)),
    kind: number === undefined ? ('ul' as const) : ('ol' as const),
    number,
    marker,
    content,
    prefixLength: line.length - content.length,
  };
}

function renumberList(lines: string[], index: number) {
  let first = index;
  while (first > 0 && listItem(lines[first - 1])) first--;
  const nextNumber: (number | undefined)[] = [];
  for (let row = first; row < lines.length; row++) {
    const item = listItem(lines[row]);
    if (!item) break;
    const { depth, indent, number, content } = item;
    const next = number === undefined ? undefined : (nextNumber[depth] ?? (depth ? 1 : number));
    nextNumber.length = depth + 1;
    nextNumber[depth] = next === undefined ? undefined : next + 1;
    if (next !== undefined && next !== number) lines[row] = `${indent}${next}. ${content}`;
  }
}

export function editNoteList(
  text: string,
  start: number,
  end: number,
  action: 'continue' | 'indent' | 'outdent',
) {
  const lines = text.split('\n');
  const before = text.slice(0, start);
  const row = before.split('\n').length - 1;
  const column = start - before.lastIndexOf('\n') - 1;
  const item = listItem(lines[row]);
  if (!item || text.slice(start, end).includes('\n')) return;
  const { indent, depth, marker, content, prefixLength } = item;
  let cursorRow = row;
  let contentOffset = Math.max(0, column - prefixLength);
  let selectionLength = end - start;

  if (action === 'continue') {
    if (column < prefixLength) return;
    if (!content.trim()) {
      lines[row] = depth ? `${listIndent.repeat(depth - 1)}${marker} ` : '';
    } else {
      const tail = content.slice(contentOffset + selectionLength);
      lines[row] = `${indent}${marker} ${content.slice(0, contentOffset)}`;
      lines.splice(row + 1, 0, `${indent}${marker} ${tail}`);
      cursorRow++;
    }
    contentOffset = 0;
    selectionLength = 0;
  } else {
    const delta = action === 'indent' ? 1 : -1;
    const previous = row > 0 ? listItem(lines[row - 1]) : null;
    if (action === 'indent' && (!previous || previous.depth < depth || depth >= maxListDepth))
      return;
    if (action === 'outdent' && depth === 0) return;
    let lastChild = row;
    for (let childRow = row + 1; childRow < lines.length; childRow++) {
      const child = listItem(lines[childRow]);
      if (!child || child.depth <= depth) break;
      if (child.depth + delta > maxListDepth) return;
      lastChild = childRow;
    }
    for (let itemRow = row; itemRow <= lastChild; itemRow++) {
      lines[itemRow] =
        delta > 0 ? listIndent + lines[itemRow] : lines[itemRow].replace(/^(?: {1,2}|\t)/, '');
    }
    selectionLength = Math.max(0, end - start - Math.max(0, prefixLength - column));
  }

  renumberList(lines, row);
  const lineStart = lines.slice(0, cursorRow).reduce((offset, line) => offset + line.length + 1, 0);
  const cursor = lineStart + (listItem(lines[cursorRow])?.prefixLength ?? 0) + contentOffset;
  return { text: lines.join('\n'), start: cursor, end: cursor + selectionLength };
}

export function formatNoteSelection(text: string, start: number, end: number, format: NoteFormat) {
  if (format === 'bold' || format === 'italic') {
    const marker = format === 'bold' ? '**' : '*';
    const selected = text.slice(start, end);
    if (
      selected &&
      text.slice(start - marker.length, start) === marker &&
      text.slice(end, end + marker.length) === marker
    ) {
      return {
        text: text.slice(0, start - marker.length) + selected + text.slice(end + marker.length),
        start: start - marker.length,
        end: end - marker.length,
      };
    }
    const wrapped = selected
      ? selected
          .split('\n')
          .map((line) => line.replace(/^(\s*)(\S.*?)(\s*)$/, `$1${marker}$2${marker}$3`))
          .join('\n')
      : marker + marker;
    const innerSelection = !selected || (selected === selected.trim() && !selected.includes('\n'));
    return {
      text: text.slice(0, start) + wrapped + text.slice(end),
      start: start + (innerSelection ? marker.length : 0),
      end: start + wrapped.length - (innerSelection ? marker.length : 0),
    };
  }

  const from = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  const nextBreak = text.indexOf('\n', end > start && text[end - 1] === '\n' ? end - 1 : end);
  const to = nextBreak === -1 ? text.length : nextBreak;
  const lines = text.slice(from, to).split('\n');
  const kind = format === 'bullets' ? 'ul' : 'ol';
  const remove = lines.every((line) => listItem(line)?.kind === kind);
  const updated = lines
    .map((line, index) => {
      const item = listItem(line);
      const content = item?.content ?? line;
      if (remove) return content;
      return (item?.indent ?? '') + (format === 'bullets' ? '- ' : `${index + 1}. `) + content;
    })
    .join('\n');
  return {
    text: text.slice(0, from) + updated + text.slice(to),
    start: start === end ? from + updated.length : from,
    end: from + updated.length,
  };
}

export function noteInlineParts(line: string) {
  const emphasis = /(\*{1,3})([^*\n]+?)\1(?!\*)/g;
  const parts: { text: string; style?: 'bold' | 'italic' | 'both' }[] = [];
  let offset = 0;
  for (const match of line.matchAll(emphasis)) {
    parts.push({ text: line.slice(offset, match.index) });
    parts.push({
      text: match[2],
      style: match[1].length === 3 ? 'both' : match[1].length === 2 ? 'bold' : 'italic',
    });
    offset = match.index + match[0].length;
  }
  parts.push({ text: line.slice(offset) });
  return parts;
}

export function noteBodyLines(text: string) {
  return text.split('\n').map((line) => {
    const item = listItem(line);
    if (item) return { kind: item.kind, text: item.content, start: item.number, depth: item.depth };
    return { kind: 'text' as const, text: line };
  });
}

export function noteBodyPlainText(body: string) {
  const { formatted, text } = readNoteBody(body);
  if (!formatted) return text;
  return noteBodyLines(text)
    .map((line) =>
      noteInlineParts(line.text)
        .map((part) => part.text)
        .join(''),
    )
    .join('\n');
}
