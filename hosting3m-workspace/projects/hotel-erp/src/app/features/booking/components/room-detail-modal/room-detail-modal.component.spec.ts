import { TestBed } from '@angular/core/testing';
import { AssetService } from '@features/admin/services/asset.service';
import { MaintenanceService } from '@features/dashboard/services/maintenance.service';
import { ExpenseService } from '@features/finance/services/expense.service';
import { GatewayError } from '@features/finance/logic/gateway-error';
import { RoomDetailModalComponent } from './room-detail-modal.component';

describe('RoomDetailModalComponent', () => {
  const assets = { getAssetsByRoom: vi.fn(), saveAsset: vi.fn() };
  const create = () => {
    TestBed.configureTestingModule({
      imports: [RoomDetailModalComponent],
      providers: [
        { provide: AssetService, useValue: assets },
        { provide: ExpenseService, useValue: { getExpensesByRoom: async () => { throw new GatewayError('Gastos no disponibles'); } } },
        { provide: MaintenanceService, useValue: { getTickets: async () => [] } }
      ]
    });
    const fixture = TestBed.createComponent(RoomDetailModalComponent);
    fixture.componentRef.setInput('room', { id: 1, room_number: '101', status: 'available', cleaning_status: 'clean', price_night: 1 });
    return fixture;
  };
  beforeEach(() => vi.resetAllMocks());

  it('shows that the inventory or the costs could not be loaded instead of an empty room', async () => {
    assets.getAssetsByRoom.mockRejectedValue(new GatewayError('Inventario no disponible'));
    const fixture = create();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const text = () => (fixture.nativeElement as HTMLElement).textContent;
    expect(text()).toContain('Inventario no disponible');
    expect(text()).not.toContain('Sin activos asignados');
    await fixture.componentInstance.loadRoomCosts();
    fixture.detectChanges();
    expect(text()).toContain('Gastos no disponibles');
    expect(text()).not.toContain('Sin costos registrados');
  });

  it('saves the new item, and keeps the form open when the save fails', async () => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    assets.getAssetsByRoom.mockResolvedValue([]);
    const c = create().componentInstance;
    c.openAssetForm();
    assets.saveAsset.mockRejectedValueOnce(new GatewayError('Sin permiso'));
    await c.saveNewAsset();
    expect(c.showAssetForm).toBe(true);
    assets.saveAsset.mockResolvedValue([]);
    await c.saveNewAsset();
    expect(assets.saveAsset).toHaveBeenLastCalledWith(expect.objectContaining({ current_room_id: 1 }));
    expect(c.showAssetForm).toBe(false);
  });
});
