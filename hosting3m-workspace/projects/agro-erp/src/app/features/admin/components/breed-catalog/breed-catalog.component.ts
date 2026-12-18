import { Component, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { lastValueFrom } from 'rxjs';
import { ToastService } from '@shared/services/toast.service';
import { ConfirmActionModalComponent } from '@shared/components/confirm-action-modal/confirm-action-modal.component';
import { AdminService } from '@features/admin/services/admin.service';
import { BreedCatalog } from '@core/models/breed-catalog.model';
import { BreedFormModalComponent } from '../breed-form-modal/breed-form-modal.component';

@Component({
  selector: 'app-breed-catalog',
  standalone: true,
  imports: [CommonModule, FormsModule, BreedFormModalComponent, ConfirmActionModalComponent],
  templateUrl: './breed-catalog.component.html',
})
export class BreedCatalogComponent {
  public adminService = inject(AdminService);
  private toast = inject(ToastService);

  breeds = this.adminService.breeds;
  loadingBreeds = this.adminService.loadingBreeds;

  searchQuery = signal<string>('');

  filteredBreeds = computed(() => {
    const q = this.searchQuery().toLowerCase();
    return this.breeds().filter(b =>
      !q ||
      b.raza_grupo?.toLowerCase().includes(q) ||
      b.raza_variante?.toLowerCase().includes(q) ||
      b.especie?.toLowerCase().includes(q)
    );
  });

  isModalOpen = signal<boolean>(false);
  isLoadingDetail = signal<boolean>(false);
  isReadOnlyMode = signal<boolean>(false);
  selectedBreed = signal<BreedCatalog | null>(null);
  currentBreedData = signal<Partial<BreedCatalog>>({});

  /** Row waiting for the delete confirmation; null closes the confirmation modal. */
  breedToDelete = signal<BreedCatalog | null>(null);
  deleting = signal<boolean>(false);
  deleteError = signal<string | null>(null);

  constructor() {
    this.adminService.loadBreeds();
  }

  openModal(breed: BreedCatalog | null = null) {
    this.isReadOnlyMode.set(false);
    if (breed) {
      this.selectedBreed.set(breed);
      this.currentBreedData.set({ ...breed });
    } else {
      this.selectedBreed.set(null);
      this.currentBreedData.set(this.getEmptyBreed());
    }
    this.isModalOpen.set(true);
  }

  closeModal() {
    this.isModalOpen.set(false);
    this.selectedBreed.set(null);
  }

  async saveBreed() {
    const data = this.currentBreedData();
    const operation: 'insert' | 'update' = this.selectedBreed() ? 'update' : 'insert';

    if (!data.especie || !data.raza_grupo || !data.peso_adulto_hembra_kg || !data.peso_adulto_macho_kg || !data.dias_gestacion_promedio) {
      this.toast.error('Especie, Grupo de Raza, Pesos Adultos y Días de Gestación son obligatorios.');
      return;
    }

    try {
      const res = await lastValueFrom(
        this.adminService.saveBreed(data, operation, this.selectedBreed()?.id)
      );
      // Postgres errors arrive as HTTP 200 with `error: true` (MetaCRUD Silent Error Shield).
      if (res?.error) throw new Error(res.message);
      this.toast.success(operation === 'insert' ? 'Raza registrada correctamente.' : 'Raza actualizada correctamente.');
      this.closeModal();
      this.adminService.loadBreeds();
    } catch (error) {
      console.error('[Agro-ERP] Error al guardar la raza:', error);
      this.toast.error('Error al guardar el registro en la base de datos.');
    }
  }

  /** Opens the confirmation modal; nothing is deleted until the user confirms. */
  askDelete(breed: BreedCatalog) {
    this.deleteError.set(null);
    this.breedToDelete.set(breed);
  }

  deleteLabel(breed: BreedCatalog): string {
    return `${breed.raza_grupo}${breed.raza_variante ? ' — ' + breed.raza_variante : ''}`;
  }

  cancelDelete() {
    if (this.deleting()) return;
    this.breedToDelete.set(null);
    this.deleteError.set(null);
  }

  async confirmDelete() {
    const breed = this.breedToDelete();
    if (!breed || this.deleting()) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      const res = await lastValueFrom(this.adminService.deleteBreed(breed.id!));
      if (res?.error) throw new Error(res.message);
      this.breedToDelete.set(null);
      this.toast.success('Raza eliminada del catálogo.');
      this.adminService.loadBreeds();
    } catch (error) {
      console.error('[Agro-ERP] Error al eliminar la raza:', error);
      // The modal stays open so the user can retry or cancel.
      this.deleteError.set('No se pudo eliminar el registro.');
    } finally {
      this.deleting.set(false);
    }
  }

  private getEmptyBreed(): Partial<BreedCatalog> {
    return {
      especie: 'BOVINO',
      raza_grupo: '',
      raza_variante: '',
      peso_adulto_hembra_kg: undefined,
      peso_adulto_macho_kg: undefined,
      pct_peso_primer_servicio: 65.00,
      edad_min_pubertad_meses: undefined,
      dias_gestacion_promedio: undefined,
    };
  }
}
