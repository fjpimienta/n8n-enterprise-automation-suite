import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { lastValueFrom } from 'rxjs';
import { Expense } from '../models/expense.model';
import { ApiResponse } from '@core/interfaces/api-response.interface';
import { TenantService } from 'core-auth';
import { throwIfGatewayError } from '../logic/gateway-error';

@Injectable({
  providedIn: 'root'
})
export class ExpenseService {
  private http = inject(HttpClient);
  private adminService = inject(AdminService);
  private apiUrl = environment.apiUrl_crud;
  private tenantService = inject(TenantService);

  public loading = signal<boolean>(false);

  /** Obtener lista de gastos con filtros opcionales */
  async getExpenses(startDate?: string, endDate?: string): Promise<Expense[]> {
    this.loading.set(true);
    try {
      // Filtros dinámicos para el JSONB del backend
      const filters: any = {
        id_company: this.tenantService.activeTenantId()
      };
      if (startDate && endDate) {
        filters.expense_date = { gte: startDate, lte: endDate };
      }

      const payload = {
        operation: 'getall',
        table_name: 'hotel_expenses',
        filters: filters,
        // Ordenar por fecha descendente
        sort: { field: 'expense_date', order: 'DESC' }
      };

      const res = await lastValueFrom(
        this.http.post<ApiResponse<Expense>>(`${this.apiUrl}/hotel_expenses`, payload, {
          headers: this.adminService.getAuthHeaders()
        })
      );

      return Array.isArray(res.data) ? res.data : [];
    } catch (error) {
      console.error('Error cargando gastos', error);
      return [];
    } finally {
      this.loading.set(false);
    }
  }

  /** Obtener gastos filtrados por habitación */
  async getExpensesByRoom(roomId: number): Promise<Expense[]> {
    try {
      const payload = {
        operation: 'getall',
        table_name: 'hotel_expenses',
        filters: {
          id_company: this.tenantService.activeTenantId(),
          room_id: roomId
        },
        sort: { field: 'expense_date', order: 'DESC' }
      };
      const res = await lastValueFrom(
        this.http.post<ApiResponse<Expense>>(`${this.apiUrl}/hotel_expenses`, payload, {
          headers: this.adminService.getAuthHeaders()
        })
      );
      return Array.isArray(res.data) ? res.data : [];
    } catch (error) {
      console.error('Error cargando gastos por habitación', error);
      return [];
    }
  }

  /** Registrar un nuevo gasto */
  async createExpense(expense: Partial<Expense>): Promise<void> {
    this.loading.set(true);
    try {
      const payload = {
        operation: 'insert',
        table_name: 'hotel_expenses',
        fields: {
          ...expense,
          id_company: this.tenantService.activeTenantId(),
          status: 'APPROVED' // Auto-aprobado si lo hace el admin
        }
      };

      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl}/hotel_expenses`, payload, {
          headers: this.adminService.getAuthHeaders()
        })
      );
      // Postgres errors (for example a closed period) reach the browser as HTTP 200 with error: true.
      throwIfGatewayError(res, 'No se pudo guardar el gasto.');
    } catch (error) {
      console.error('Error creando gasto', error);
      throw error;
    } finally {
      this.loading.set(false);
    }
  }
}