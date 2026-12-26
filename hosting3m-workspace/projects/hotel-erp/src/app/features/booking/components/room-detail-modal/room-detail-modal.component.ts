import { CommonModule } from '@angular/common';
import { balanceOf } from '../../../../next/logic/balance-due';
import { Component, EventEmitter, inject, input, OnInit, Output, ChangeDetectorRef, signal, computed } from '@angular/core';
import { friendlyError } from '@features/finance/logic/gateway-error';
import { AssetFormModalComponent } from '@features/admin/components/asset-form-modal/asset-form-modal.component';
import { AssetService } from '@features/admin/services/asset.service';
import { ExpenseService } from '@features/finance/services/expense.service';
import { MaintenanceService } from '@features/dashboard/services/maintenance.service';
import { bookingDay } from '@features/finance/logic/cash-ledger';

@Component({
  selector: 'app-room-detail-modal',
  standalone: true,
  imports: [CommonModule, AssetFormModalComponent],
  templateUrl: './room-detail-modal.component.html',
  styleUrl: './room-detail-modal.component.css',
})
export class RoomDetailModalComponent implements OnInit {
  /** Hotel calendar day of a stored date. */
  readonly day = (value: unknown): string => bookingDay(value);
  private assetService = inject(AssetService);
  private expenseService = inject(ExpenseService);
  private maintenanceService = inject(MaintenanceService);
  private cdr = inject(ChangeDetectorRef);

  room = input.required<any>();
  activeBooking = input<any>();
  readonly balanceOf = balanceOf;

  activeTab: string = 'assets';
  roomAssets: any[] = [];
  roomExpenses = signal<any[]>([]);
  roomTickets = signal<any[]>([]);
  loadingCosts = signal(false);
  readonly assetsError = signal('');
  readonly costsError = signal('');
  private savingAsset = false;

  readonly totalExpenses = computed(() =>
    this.roomExpenses().reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
  );
  readonly totalTicketCosts = computed(() =>
    this.roomTickets().filter(t => t.cost).reduce((sum, t) => sum + (Number(t.cost) || 0), 0)
  );
  readonly totalRoomCost = computed(() => this.totalExpenses() + this.totalTicketCosts());

  // Datos para el modal hijo (Nuevo Inventario)
  currentAsset = signal<any>({});
  showAssetForm = false;

  @Output() onClose = new EventEmitter<void>();
  @Output() onCheckin = new EventEmitter<void>();
  @Output() onCheckout = new EventEmitter<void>();
  @Output() onReservations = new EventEmitter<void>();
  @Output() onPay = new EventEmitter<any>();
  @Output() onMaintenance = new EventEmitter<void>();
  @Output() onFinishMaintenance = new EventEmitter<void>();
  @Output() onMarkAsClean = new EventEmitter<void>();
  @Output() onOpenChecklist = new EventEmitter<void>();
  @Output() onCancelRes = new EventEmitter<any>();
  @Output() onQuickExtend = new EventEmitter<void>();
  /** Role gate decided by the host (UI only). */
  canExtraCharge = input(false);
  @Output() onExtraCharge = new EventEmitter<any>();
  @Output() onRegisterExpense = new EventEmitter<number>();

  ngOnInit() {
    this.loadAssets();
  }

  async loadAssets() {
    const currentRoom = this.room();
    if (!currentRoom || !currentRoom.id) return;

    this.assetsError.set('');
    try {
      this.roomAssets = await this.assetService.getAssetsByRoom(currentRoom.id);
    } catch (error) {
      this.roomAssets = [];
      this.assetsError.set(friendlyError(error, 'No se pudo cargar el inventario.'));
    }
    this.cdr.markForCheck();
  }

  async loadRoomCosts() {
    const roomId = this.room()?.id;
    if (!roomId) return;

    this.loadingCosts.set(true);
    this.costsError.set('');
    try {
      const [expenses, tickets] = await Promise.all([
        this.expenseService.getExpensesByRoom(roomId),
        this.maintenanceService.getTickets({ room_id: roomId })
      ]);
      this.roomExpenses.set(expenses);
      this.roomTickets.set(tickets.filter((t: any) => t.cost));
    } catch (error) {
      this.roomExpenses.set([]);
      this.roomTickets.set([]);
      this.costsError.set(friendlyError(error, 'No se pudieron cargar los costos de la habitación.'));
    } finally {
      this.loadingCosts.set(false);
      this.cdr.detectChanges();
    }
  }

  switchTab(tab: string) {
    this.activeTab = tab;
    if (tab === 'costs') this.loadRoomCosts();
  }

  openAssetForm() {
    // 1. Inicializamos el activo con la habitación actual ya seleccionada
    this.currentAsset.set({
      name: '',
      status: 'GOOD',
      category: 'MOBILIARIO',
      current_room_id: this.room().id // <--- CLAVE: Pre-asignamos la habitación
    });

    // 2. Mostramos el modal
    this.showAssetForm = true;
  }

  /** The form only edits the data; whoever opens it saves it. It stays open when the save fails. */
  async saveNewAsset() {
    if (this.savingAsset) return;
    this.savingAsset = true;
    try {
      await this.assetService.saveAsset(this.currentAsset());
      this.showAssetForm = false;
      await this.loadAssets();
    } catch (error) {
      alert('❌ ' + friendlyError(error, 'No se pudo guardar el artículo del inventario.'));
    } finally {
      this.savingAsset = false;
      this.cdr.markForCheck();
    }
  }

  /** The payment modal (amount + method) lives in the dashboard; this only asks it to open for the booking. */
  handlePaymentClick(booking: any) {
    if (booking) this.onPay.emit({ booking });
  }

  isExpired(dateStr: string | undefined): boolean {
    if (!dateStr) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiry = new Date(dateStr);
    return expiry < today;
  }

  isBookingForToday(): boolean {
    const b = this.activeBooking();
    if (!b) return false;
    if (this.room().status === 'occupied') return true;

    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const todayStr = `${year}-${month}-${day}`;

    const inStr = bookingDay(b.check_in);
    return inStr <= todayStr;
  }
}