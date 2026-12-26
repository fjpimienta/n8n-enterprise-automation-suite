import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { lastValueFrom } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { Expense } from '../models/expense.model';
import { ApiResponse } from '@core/interfaces/api-response.interface';
import { TenantService } from 'core-auth';
import { GatewayError, readRows, throwIfGatewayError } from '../logic/gateway-error';
import { ExpenseCorrectionInput, validateExpenseCorrection } from '../logic/expense-method';
import { gatewayErrorCode, isModelUnavailable } from './payment-ledger.service';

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
      return readRows<Expense>(res, 'No se pudieron cargar los gastos de la habitación.');
    } catch (error) {
      console.error('Error cargando gastos por habitación', error);
      throw error;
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

  /**
   * Corrects the payment method of ONE expense (H016): append-only, audited, ADMIN only, refused in a closed period.
   * The reason is mandatory (min 5 characters). The screen sends only expense, new method and reason: the company, the actor
   * and the previous method come from the verified token and the database. A refusal (HTTP 200 with `error: true`, a 403 or a
   * model not served) always becomes a GatewayError with a Spanish message, never a success. The expense row itself is not
   * touched, so amount and description edits keep working as before.
   */
  async correctPaymentMethod(input: ExpenseCorrectionInput, currentMethod: unknown): Promise<void> {
    if (!this.tenantService.activeTenantId()) throw new GatewayError('No hay empresa activa verificada. Vuelve a iniciar sesión.');
    const v = validateExpenseCorrection(input, currentMethod);
    if (!v.ok) throw new GatewayError(v.message);
    const notServed = 'Esta función aún no está habilitada en el servidor.';
    const adminOnly = 'Solo el administrador puede corregir el método de pago.';
    this.loading.set(true);
    try {
      const res: any = await lastValueFrom(
        this.http.post(`${this.apiUrl}/hotel_expense_method_corrections`,
          { operation: 'insert', fields: { expense_id: v.value.expenseId, new_method: v.value.newMethod, reason: v.value.reason } },
          { headers: this.adminService.getAuthHeaders() })
      );
      if (res?.error && (gatewayErrorCode(res) === 'MODEL_NOT_ALLOWED' || res.status === 403)) {
        throw new GatewayError(res.status === 403 && gatewayErrorCode(res) !== 'MODEL_NOT_ALLOWED' ? adminOnly : notServed);
      }
      throwIfGatewayError(res, 'No se pudo corregir el método de pago.');
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      if (error instanceof HttpErrorResponse && error.status === 403) throw new GatewayError(adminOnly);
      if (isModelUnavailable(error)) throw new GatewayError(notServed);
      throw error;
    } finally {
      this.loading.set(false);
    }
  }
}
