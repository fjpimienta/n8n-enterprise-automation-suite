import { TestBed } from '@angular/core/testing';
import { HotelService } from '@features/dashboard/services/hotel.service';
import { of, throwError } from 'rxjs';
import { RoomChecklistModalComponent } from './room-checklist-modal.component';

describe('RoomChecklistModalComponent', () => {
  it('does not save while the round of today could not be loaded, and allows it after a retry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const hotel = {
      getTodayChecklist: vi.fn().mockReturnValueOnce(throwError(() => new Error('x'))).mockReturnValue(of({ id: 9, checklist_data: {} })),
      saveChecklist: vi.fn(), updateChecklist: vi.fn(() => of({})), invalidateChecklistCache: vi.fn()
    };
    TestBed.configureTestingModule({ imports: [RoomChecklistModalComponent], providers: [{ provide: HotelService, useValue: hotel }] });
    const fixture = TestBed.createComponent(RoomChecklistModalComponent);
    fixture.componentRef.setInput('room', { id: 1, room_number: '101' });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role=alert]')?.textContent).toContain('No se pudo cargar el rondín de hoy');
    fixture.componentInstance.saveChecklist();
    expect(hotel.saveChecklist).not.toHaveBeenCalled();

    (el.querySelector('[role=alert] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')).toBeNull();
    fixture.componentInstance.saveChecklist();
    expect(hotel.updateChecklist).toHaveBeenCalledWith(9, expect.anything(), '');
  });
});
