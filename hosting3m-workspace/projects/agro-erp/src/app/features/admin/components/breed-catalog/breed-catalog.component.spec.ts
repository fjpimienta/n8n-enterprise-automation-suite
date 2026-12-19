import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminService } from '@features/admin/services/admin.service';
import { ToastService } from '@shared/services/toast.service';
import { BreedCatalog } from '@core/models/breed-catalog.model';
import { BreedCatalogComponent } from './breed-catalog.component';

const BREED = { id: 'b1', especie: 'BOVINO', raza_grupo: 'Brahman', raza_variante: 'Rojo' } as BreedCatalog;
const VALID = {
  especie: 'BOVINO', raza_grupo: 'Brahman', peso_adulto_hembra_kg: 450, peso_adulto_macho_kg: 800, dias_gestacion_promedio: 285
} as Partial<BreedCatalog>;

describe('BreedCatalogComponent', () => {
  let admin: Record<string, ReturnType<typeof vi.fn> | unknown>;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  const create = () => TestBed.createComponent(BreedCatalogComponent).componentInstance;

  beforeEach(() => {
    admin = {
      breeds: signal<BreedCatalog[]>([BREED]),
      loadingBreeds: signal(false),
      loadBreeds: vi.fn(),
      saveBreed: vi.fn(),
      deleteBreed: vi.fn()
    };
    toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: ToastService, useValue: toast }
      ]
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('reports a gateway error (HTTP 200 with error:true) instead of a success', async () => {
    const component = create();
    component.currentBreedData.set(VALID);
    (admin['saveBreed'] as ReturnType<typeof vi.fn>).mockReturnValue(of({ error: true, message: 'violates check' }));
    await component.saveBreed();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Error al guardar el registro en la base de datos.');
  });

  it('shows a success toast and reloads after a confirmed save', async () => {
    const component = create();
    component.currentBreedData.set(VALID);
    (admin['saveBreed'] as ReturnType<typeof vi.fn>).mockReturnValue(of({ error: false, data: [BREED] }));
    await component.saveBreed();
    expect(toast.success).toHaveBeenCalledWith('Raza registrada correctamente.');
    expect(admin['loadBreeds']).toHaveBeenCalledTimes(2); // constructor + after save
  });

  it('asks for confirmation before deleting and deletes only on confirm', async () => {
    const component = create();
    (admin['deleteBreed'] as ReturnType<typeof vi.fn>).mockReturnValue(of({ error: false }));
    component.askDelete(BREED);
    expect(admin['deleteBreed']).not.toHaveBeenCalled();
    expect(component.breedToDelete()).toBe(BREED);
    expect(component.deleteLabel(BREED)).toBe('Brahman — Rojo');
    await component.confirmDelete();
    expect(admin['deleteBreed']).toHaveBeenCalledWith('b1');
    expect(component.breedToDelete()).toBeNull();
    expect(toast.success).toHaveBeenCalled();
  });

  it('cancel closes the confirmation without deleting', () => {
    const component = create();
    component.askDelete(BREED);
    component.cancelDelete();
    expect(component.breedToDelete()).toBeNull();
    expect(admin['deleteBreed']).not.toHaveBeenCalled();
  });

  it('keeps the confirmation open with an error when the delete fails', async () => {
    const component = create();
    (admin['deleteBreed'] as ReturnType<typeof vi.fn>).mockReturnValue(throwError(() => new Error('network')));
    component.askDelete(BREED);
    await component.confirmDelete();
    expect(component.breedToDelete()).toBe(BREED);
    expect(component.deleteError()).toBe('No se pudo eliminar el registro.');
    expect(component.deleting()).toBe(false);
  });
});
