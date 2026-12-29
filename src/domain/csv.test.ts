import { describe, expect, it } from 'vitest';
import { escapeCell, parseCsv, toCsv } from './csv';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, embedded commas and newlines', () => {
    const text = 'a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'line1\nline2'],
    ]);
  });
  it('strips a UTF-8 BOM and skips blank lines', () => {
    expect(parseCsv('\uFEFFh1,h2\n\n1,2\n\n')).toEqual([
      ['h1', 'h2'],
      ['1', '2'],
    ]);
  });
  it('keeps empty trailing fields', () => {
    expect(parseCsv('a,b,\n1,,')).toEqual([
      ['a', 'b', ''],
      ['1', '', ''],
    ]);
  });
  it('reads a last line without a trailing newline', () => {
    expect(parseCsv('a\nb')).toEqual([['a'], ['b']]);
  });
});

describe('toCsv', () => {
  it('round-trips through parseCsv', () => {
    const rows = [
      ['host', 'note'],
      ['CL-AVL-LT001', 'has "quotes", commas\nand lines'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it('neutralises spreadsheet formula injection in string cells', () => {
    expect(escapeCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(escapeCell('+1')).toBe("'+1");
    expect(escapeCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });
  it('leaves real numbers alone', () => {
    expect(escapeCell(-5)).toBe('-5');
    expect(escapeCell(null)).toBe('');
  });
});
