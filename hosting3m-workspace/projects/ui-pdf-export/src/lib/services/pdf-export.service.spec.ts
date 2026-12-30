import { TestBed } from '@angular/core/testing';
import { jsPDF } from 'jspdf';
import { PdfExportConfig, PdfExportItem } from '../interfaces/pdf-export.interface';
import { PDF_CLOSING_MESSAGE } from './pdf-closing-message';
import { PdfExportService } from './pdf-export.service';

interface DrawnText { text: string; y: number; page: number; }

const PAGE_HEIGHT = 297;
const row = (total: unknown, extra: Partial<PdfExportItem> = {}): PdfExportItem => ({ concept: 'x', quantity: 1, total: total as number, ...extra });

/** Runs the real engine and records what it draws; nothing is downloaded. */
function render(items: PdfExportItem[], extra: Partial<PdfExportConfig> = {}) {
  const drawn: DrawnText[] = [];
  let saved = 0;
  const events = (jsPDF as any).API.events as any[];
  events.push(['initialized', function (this: any) {
    const original = this.text.bind(this);
    this.text = (text: any, x: number, y: number, ...rest: any[]) => {
      drawn.push({ text: String(text), y, page: this.getCurrentPageInfo().pageNumber });
      return original(text, x, y, ...rest);
    };
    this.save = () => { saved++; };
  }]);
  try {
    TestBed.inject(PdfExportService).generate({
      fileName: 'f', title: 't', companyName: 'c', companyAddress: 'a', clientName: 'n', items, ...extra
    });
  } finally {
    events.pop();
  }
  const after = (label: string) => drawn[drawn.findIndex(d => d.text === label) + 1]?.text;
  return { drawn, saved, after };
}

describe('PdfExportService', () => {
  it('keeps the default taxes when the host does not set them', () => {
    expect(render([row(100)]).after('TOTAL NETO:')).toBe('$118.00');
  });

  it('adds nothing to the total when the rates are 0', () => {
    expect(render([row(600), row(400)], { taxRate: 0, ishRate: 0, showTaxes: false }).after('TOTAL NETO:')).toBe('$1,000.00');
  });

  it('prints rows marked excludeFromTotal without adding them', () => {
    const items = [row(1000, { excludeFromTotal: true }), row(600), row(400)];
    expect(render(items, { taxRate: 0, ishRate: 0 }).after('TOTAL NETO:')).toBe('$1,000.00');
  });

  it('adds numeric text as numbers instead of joining it', () => {
    const { after } = render([row('100.50'), row('200')], { taxRate: 0, ishRate: 0, amountPaid: '100' as any });
    expect(after('TOTAL NETO:')).toBe('$300.50');
    expect(after('FALTA POR PAGAR:')).toBe('$200.50');
  });

  it.each([undefined, null, '', 'abc', NaN, Infinity])('rejects %s as an amount and downloads nothing', value => {
    expect(() => render([row(value)])).toThrow('items[0].total');
  });

  it('never draws the totals or the footer off the page, for any table length', () => {
    const footerText = Array.from({ length: 12 }, (_, i) => `line ${i}`);
    for (let n = 1; n <= 60; n++) {
      const { drawn, saved } = render(Array.from({ length: n }, () => row(10)), { footerTitle: 'FT', footerText, amountPaid: 5 });
      expect(saved).toBe(1);
      const content = drawn.filter(d => d.text !== PDF_CLOSING_MESSAGE);
      expect(Math.max(...content.map(d => d.y))).toBeLessThanOrEqual(PAGE_HEIGHT - 18);
      const pageOf = (text: string) => drawn.find(d => d.text === text)!.page;
      expect(pageOf('Subtotal Base:')).toBe(pageOf('FALTA POR PAGAR:'));
      expect(pageOf('FT')).toBe(pageOf('line 0'));
    }
  });

  it('uses the closing line of the host when it sends one', () => {
    expect(render([row(1)]).drawn.at(-1)?.text).toBe(PDF_CLOSING_MESSAGE);
    expect(render([row(1)], { closingMessage: 'Gracias' }).drawn.at(-1)?.text).toBe('Gracias');
  });

  it('rounds each figure on its own, so the total can differ by 0.01 from the printed lines', () => {
    const { after } = render([row(1.03)]);
    expect([after('IVA (16%):'), after('ISH (2%):'), after('TOTAL NETO:')]).toEqual(['$0.16', '$0.02', '$1.22']);
  });

  it('downloads a document with a total of zero when there are no items', () => {
    const { after, saved } = render([]);
    expect(after('TOTAL NETO:')).toBe('$0.00');
    expect(saved).toBe(1);
  });

  it.each(['companyName', 'companyAddress', 'clientName'])('throws when %s is missing', field => {
    expect(() => render([row(1)], { [field]: undefined })).toThrow();
  });
});
