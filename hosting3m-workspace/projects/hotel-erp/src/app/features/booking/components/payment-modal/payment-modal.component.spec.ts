import { TestBed } from '@angular/core/testing';
import { PaymentModalComponent } from './payment-modal.component';

describe('PaymentModalComponent prefill', () => {
  function build() {
    TestBed.configureTestingModule({ imports: [PaymentModalComponent] });
    const f = TestBed.createComponent(PaymentModalComponent);
    const set = (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o)) f.componentRef.setInput(k, v); f.detectChanges(); };
    return { c: f.componentInstance, set };
  }

  it('opens with the whole balance and cash', () => {
    const t = build();
    t.set({ open: true, balance: 1000 });
    expect([t.c.amount(), t.c.method()]).toEqual(['1000', 'cash']);
  });

  it('a balance read again while open updates the amount and keeps the chosen method', () => {
    const t = build();
    t.set({ open: true, balance: 1000 });
    t.c.method.set('transfer');
    t.set({ balance: 500, suggested: 300 });
    expect([t.c.amount(), t.c.method()]).toEqual(['300', 'transfer']);
  });

  it('opening it again starts over with cash', () => {
    const t = build();
    t.set({ open: true, balance: 1000 });
    t.c.method.set('transfer');
    t.set({ open: false });
    t.set({ open: true });
    expect(t.c.method()).toBe('cash');
  });
});
