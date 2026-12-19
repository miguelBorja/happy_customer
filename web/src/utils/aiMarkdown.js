function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInline(raw) {
  let html = escapeHtml(raw);

  // Extract inline code spans before bold/italic so markers inside code stay literal.
  const codeSpans = [];
  let tokenPrefix = 'HCXCODE';
  while (html.includes(tokenPrefix)) {
    tokenPrefix += 'X';
  }
  const tokenRe = new RegExp(`${tokenPrefix}(\\d+)END`, 'g');
  html = html.replace(/`([^`\n]+)`/g, (_, code) => {
    const token = `${tokenPrefix}${codeSpans.length}END`;
    codeSpans.push(`<code>${code}</code>`);
    return token;
  });

  // Bold: **text**
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Italics: *text* and boundary-aware _text_ (avoids breaking snake_case).
  html = html.replace(/\*([^*]+?)\*/g, '<em>$1</em>');
  html = html.replace(/(^|[\s(])_([^_\n]+?)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');

  // Restore inline code spans.
  html = html.replace(tokenRe, (_, idx) => codeSpans[Number(idx)]);

  return html;
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (ch === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !/^:?-{2,}:?$/.test(trimmed)) {
    return null;
  }
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;

  const alignments = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) {
      return null;
    }
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) {
      alignments.push('center');
    } else if (right) {
      alignments.push('right');
    } else {
      alignments.push('left');
    }
  }
  return alignments;
}

function alignAttr(align) {
  if (align === 'center' || align === 'right') {
    return ` style="text-align:${align}"`;
  }
  return '';
}

function isHorizontalRule(trimmed) {
  return /^(?:---|\*\*\*|___)(?:\s*(?:---|\*\*\*|___))*$/.test(trimmed) || /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed);
}

function renderTable(headers, alignments, bodyRows) {
  const colCount = headers.length;
  const theadCells = headers
    .map((cell, idx) => `<th${alignAttr(alignments[idx])}>${formatInline(cell)}</th>`)
    .join('');

  let html = `<div class="ai-table-wrap"><table class="ai-md-table"><thead><tr>${theadCells}</tr></thead>`;
  if (bodyRows.length > 0) {
    const tbody = bodyRows
      .map((row) => {
        const tds = [];
        for (let c = 0; c < colCount; c += 1) {
          const val = c < row.length ? row[c] : '';
          tds.push(`<td${alignAttr(alignments[c])}>${formatInline(val)}</td>`);
        }
        return `<tr>${tds.join('')}</tr>`;
      })
      .join('');
    html += `<tbody>${tbody}</tbody>`;
  }
  html += '</table></div>';
  return html;
}

export function renderMarkdown(text) {
  if (!text) return '';

  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const tag = level === 1 ? 'h2' : level === 2 ? 'h3' : 'h4';
      blocks.push(`<${tag}>${formatInline(headingMatch[2])}</${tag}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(trimmed)) {
      blocks.push('<hr/>');
      i += 1;
      continue;
    }

    // GFM Table
    if (trimmed.includes('|') && i + 1 < lines.length) {
      const alignments = parseTableAlignments(lines[i + 1]);
      if (alignments) {
        const hasOuterPipes = trimmed.startsWith('|') && trimmed.endsWith('|');
        const headers = splitTableRow(line);
        if (headers.length >= 2 || (headers.length >= 1 && hasOuterPipes)) {
          const bodyRows = [];
          let j = i + 2;
          while (j < lines.length) {
            const rowTrimmed = lines[j].trim();
            if (rowTrimmed === '' || !rowTrimmed.includes('|')) break;
            if (/^#{1,4}\s+/.test(rowTrimmed)) break;
            bodyRows.push(splitTableRow(lines[j]));
            j += 1;
          }
          blocks.push(renderTable(headers, alignments, bodyRows));
          i = j;
          continue;
        }
      }
    }

    // Unordered list
    if (/^\s*[*-]\s+(.+)$/.test(line)) {
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*[*-]\s+(.+)$/);
        if (!m) break;
        items.push(`<li>${formatInline(m[1].trim())}</li>`);
        i += 1;
      }
      blocks.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+(.+)$/.test(line)) {
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*\d+\.\s+(.+)$/);
        if (!m) break;
        items.push(`<li>${formatInline(m[1].trim())}</li>`);
        i += 1;
      }
      blocks.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (group consecutive plain text lines)
    const paraLines = [];
    while (i < lines.length) {
      const curr = lines[i];
      const currTrimmed = curr.trim();
      if (currTrimmed === '') break;
      if (/^(#{1,4})\s+/.test(currTrimmed)) break;
      if (isHorizontalRule(currTrimmed)) break;
      if (/^\s*[*-]\s+/.test(curr) || /^\s*\d+\.\s+/.test(curr)) break;
      if (
        currTrimmed.includes('|') &&
        i + 1 < lines.length &&
        parseTableAlignments(lines[i + 1])
      ) {
        break;
      }
      paraLines.push(formatInline(currTrimmed));
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(`<p>${paraLines.join('<br/>')}</p>`);
    }
  }

  return blocks.join('');
}
