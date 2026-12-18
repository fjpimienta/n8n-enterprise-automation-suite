import { Component, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { lastValueFrom } from 'rxjs';
import { ToastService } from '@shared/services/toast.service';
import { ConfirmActionModalComponent } from '@shared/components/confirm-action-modal/confirm-action-modal.component';
import { AdminService } from '@features/admin/services/admin.service';
import { LifestageCatalog } from '@core/models/lifestage-catalog.model';
import { LifestageFormModalComponent } from '../lifestage-form-modal/lifestage-form-modal.component';

@Component({
  selector: 'app-lifestage-catalog',
  standalone: true,
  imports: [CommonModule, FormsModule, LifestageFormModalComponent, ConfirmActionModalComponent],
  templateUrl: './lifestage-catalog.component.html',
})
export class LifestageCatalogComponent {
  public adminService = inject(AdminService);
  private toast = inject(ToastService);

  lifestages = this.adminService.lifestages;
  loadingLifestages = this.adminService.loadingLifestages;

  searchQuery = signal<string>('');

  filteredLifestages = computed(() => {
    const q = this.searchQuery().toLowerCase();
    return this.lifestages().filter(l =>
      !q ||
      l.categoria_origen?.toLowerCase().includes(q) ||
      l.categoria_destino?.toLowerCase().includes(q) ||
      l.especie?.toLowerCase().includes(q)
    );
  });

  isModalOpen = signal<boolean>(false);
  isLoadingDetail = signal<boolean>(false);
  isReadOnlyMode = signal<boolean>(false);
  selectedLifestage = signal<LifestageCatalog | null>(null);
  currentLifestageData = signal<Partial<LifestageCatalog>>({});

  /** Row waiting for the delete confirmation; null closes the confirmation modal. */
  lifestageToDelete = signal<LifestageCatalog | null>(null);
  deleting = signal<boolean>(false);
  deleteError = signal<string | null>(null);

  constructor() {
    this.adminService.loadLifestages();
  }

  openModal(lifestage: LifestageCatalog | null = null) {
    this.isReadOnlyMode.set(false);
    if (lifestage) {
      this.selectedLifestage.set(lifestage);
      this.currentLifestageData.set({ ...lifestage });
    } else {
      this.selectedLifestage.set(null);
      this.currentLifestageData.set(this.getEmptyLifestage());
    }
    this.isModalOpen.set(true);
  }

  closeModal() {
    this.isModalOpen.set(false);
    this.selectedLifestage.set(null);
  }

  async saveLifestage() {
    const data = this.currentLifestageData();
    const operation: 'insert' | 'update' = this.selectedLifestage() ? 'update' : 'insert';

    if (!data.especie || !data.categoria_origen || !data.categoria_destino || !data.edad_min_meses) {
      this.toast.error('Especie, Categoría Origen, Categoría Destino y Edad Mínima son obligatorios.');
      return;
    }

    if (data.categoria_origen === data.categoria_destino) {
      this.toast.error('La Categoría Origen y Destino no pueden ser la misma.');
      return;
    }

    try {
      const res = await lastValueFrom(
        this.adminService.saveLifestage(data, operation, this.selectedLifestage()?.id)
      );
      // Postgres errors arrive as HTTP 200 with `error: true` (MetaCRUD Silent Error Shield).
      if (res?.error) throw new Error(res.message);
      this.toast.success(operation === 'insert' ? 'Transición registrada correctamente.' : 'Transición actualizada correctamente.');
      this.closeModal();
      this.adminService.loadLifestages();
    } catch (error) {
      console.error('[Agro-ERP] Error al guardar la transición:', error);
      this.toast.error('Error al guardar el registro en la base de datos.');
    }
  }

  /** Opens the confirmation modal; nothing is deleted until the user confirms. */
  askDelete(lifestage: LifestageCatalog) {
    this.deleteError.set(null);
    this.lifestageToDelete.set(lifestage);
  }

  deleteLabel(lifestage: LifestageCatalog): string {
    return `${lifestage.categoria_origen} → ${lifestage.categoria_destino}`;
  }

  cancelDelete() {
    if (this.deleting()) return;
    this.lifestageToDelete.set(null);
    this.deleteError.set(null);
  }

  async confirmDelete() {
    const lifestage = this.lifestageToDelete();
    if (!lifestage || this.deleting()) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      const res = await lastValueFrom(this.adminService.deleteLifestage(lifestage.id!));
      if (res?.error) throw new Error(res.message);
      this.lifestageToDelete.set(null);
      this.toast.success('Transición eliminada del catálogo.');
      this.adminService.loadLifestages();
    } catch (error) {
      console.error('[Agro-ERP] Error al eliminar la transición:', error);
      // The modal stays open so the user can retry or cancel.
      this.deleteError.set('No se pudo eliminar el registro.');
    } finally {
      this.deleting.set(false);
    }
  }

  private getEmptyLifestage(): Partial<LifestageCatalog> {
    return {
      especie: 'BOVINO',
      categoria_origen: '',
      categoria_destino: '',
      edad_min_meses: undefined,
      requiere_validacion_peso: true,
      notas: '',
    };
  }
}
