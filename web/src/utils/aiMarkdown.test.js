import { describe, it, expect } from 'vitest';
import { renderMarkdown } from './aiMarkdown';

describe('renderMarkdown', () => {
  it('returns empty string for falsy values', () => {
    expect(renderMarkdown('')).toBe('');
    expect(renderMarkdown(null)).toBe('');
    expect(renderMarkdown(undefined)).toBe('');
  });

  it('renders a GFM markdown table with inline bold and no raw pipes or separator', () => {
    const input = [
      '### Los Toyota más movidos en Costa Rica',
      '',
      '| Modelo | Autos en venta | Precio promedio | Km promedio |',
      '|---|---|---|---|',
      '| **RAV4** | 328 activos (1,934 total) | ~$21,400 USD | ~132,500 km |',
      '| **Yaris** | 282 activos | ~$13,300 USD | ~146,000 km |',
      '',
      '_(precios en USD)_',
    ].join('\n');

    const html = renderMarkdown(input);
    expect(html).toContain('<h4>Los Toyota más movidos en Costa Rica</h4>');
    expect(html).toContain('<div class="ai-table-wrap"><table class="ai-md-table">');
    expect(html).toContain('<thead><tr><th>Modelo</th><th>Autos en venta</th><th>Precio promedio</th><th>Km promedio</th></tr></thead>');
    expect(html).toContain('<td><strong>RAV4</strong></td>');
    expect(html).toContain('<td>~$21,400 USD</td>');
    expect(html).toContain('<td><strong>Yaris</strong></td>');
    expect(html).not.toContain('|---|');
    expect(html).not.toContain('<br/><div class="ai-table-wrap">');
    expect(html).toContain('<p><em>(precios en USD)</em></p>');
  });

  it('supports column alignments and escaped pipes inside cells', () => {
    const input = [
      '| Modelo | Notas | Precio |',
      '|:---|:---:|---:|',
      '| Corolla | A \\| B | $16,200 |',
    ].join('\n');

    const html = renderMarkdown(input);
    expect(html).toContain('<th>Modelo</th>');
    expect(html).toContain('<th style="text-align:center">Notas</th>');
    expect(html).toContain('<th style="text-align:right">Precio</th>');
    expect(html).toContain('<td style="text-align:center">A | B</td>');
    expect(html).toContain('<td style="text-align:right">$16,200</td>');
  });

  it('handles partial tables gracefully while streaming', () => {
    const headerOnly = '| Modelo | Precio |\n|---|---|';
    const htmlHeaderOnly = renderMarkdown(headerOnly);
    expect(htmlHeaderOnly).toContain('<table class="ai-md-table"><thead><tr><th>Modelo</th><th>Precio</th></tr></thead></table>');
    expect(htmlHeaderOnly).not.toContain('<tbody>');

    const partialRow = '| Modelo | Precio |\n|---|---|\n| Hilux |';
    const htmlPartialRow = renderMarkdown(partialRow);
    expect(htmlPartialRow).toContain('<tbody><tr><td>Hilux</td><td></td></tr></tbody>');
  });

  it('renders headings, horizontal rules, ordered/unordered lists, inline code, and preserves snake_case', () => {
    const input = [
      '# Título',
      '## Subtítulo',
      '### Sección',
      '---',
      '- Item uno con `snake_case_var`',
      '* Item dos con mi_variable',
      '',
      '1. Primero',
      '2. Segundo',
    ].join('\n');

    const html = renderMarkdown(input);
    expect(html).toContain('<h2>Título</h2>');
    expect(html).toContain('<h3>Subtítulo</h3>');
    expect(html).toContain('<h4>Sección</h4>');
    expect(html).toContain('<hr/>');
    expect(html).toContain('<ul><li>Item uno con <code>snake_case_var</code></li><li>Item dos con mi_variable</li></ul>');
    expect(html).toContain('<ol><li>Primero</li><li>Segundo</li></ol>');
  });

  it('escapes HTML tags and attributes to prevent XSS including inside table cells', () => {
    const input = [
      '<script>alert("xss")</script>',
      '',
      '| Col | Val |',
      '|---|---|',
      '| <img src=x onerror="alert(1)"> | `<b>hi</b>` |',
    ].join('\n');

    const html = renderMarkdown(input);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).not.toContain('<img ');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(html).toContain('<code>&lt;b&gt;hi&lt;/b&gt;</code>');
  });
});
