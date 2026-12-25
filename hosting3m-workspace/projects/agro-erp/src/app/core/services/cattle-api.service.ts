import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { lastValueFrom, firstValueFrom } from 'rxjs';
import { environment } from '@env/environment';
import { TenantService } from 'core-auth';
import { LoggerService } from './logger.service';
import { isFlowOnlyStatus } from '@shared/utils/herd-status.util';
import { fetchAllPages, sortByDateDesc } from '@shared/utils/gateway-paging.util';
import { CattleEventLogRow } from '@features/livestock/models/cattle-event-log.model';
import {
    PANEL_LIVESTOCK_STATUSES, PanelLivestockInput, PanelLivestockOptions, PanelLivestockResponse
} from '@features/livestock/models/panel-livestock.model';
import { PANEL_BIRTH_STATUSES, PanelBirthInput, PanelBirthResponse } from '@features/livestock/models/panel-birth.model';

/** The gateway answered without a body, so the expense may or may not have been stored. */
export const UNCONFIRMED_EXPENSE_MESSAGE =
    'No se pudo confirmar si el gasto se guardó. Revisa el Historial de Gastos antes de repetirlo.';

/** The gateway did not answer clearly, so the calf may or may not have been created. */
export const UNCONFIRMED_BIRTH_MESSAGE =
    'No se pudo confirmar si el parto se guardó. Revisa si la cría aparece en el censo antes de repetirlo.';

/** A sale, a death or a removal never goes through a plain update of the animal. */
export const FLOW_ONLY_STATUS_MESSAGE =
    'Una venta o una muerte no se registra editando el animal. Pídela con el asistente para que la autoricen.';

@Injectable({ providedIn: 'root' })
export class CattleApiService {
    private http = inject(HttpClient);
    private tenantService = inject(TenantService);
    private logger = inject(LoggerService);
    private apiUrl_crud = environment.apiUrl_crud;

    public isProcessing = signal<boolean>(false);

    /**
     * 0. Obtener Inventario Completo (Filtrado dinámico por Contexto de Rancho)
     */
    public async getAllLivestock(): Promise<any[]> {
        const currentTenantId = this.tenantService.activeTenantId();
        if (!currentTenantId) {
            this.logger.warn('🚫 Bypass: Intento de fetch sin contexto de Tenant activo.');
            return [];
        }

        try {
            // 🚀 SOLUCIÓN DEFENSIVA: Mandamos la propiedad de ambas formas (raíz y estructurada)
            // por si el Meta-CRUD de n8n espera la misma anatomía que el 'insert' o un query directo.
            // Nota: el workflow de n8n para vw_cattle_kpi no aplica ORDER BY dinámico, por eso el
            // orden se resuelve de forma determinística en el cliente (ver CattleListComponent).
            const payload = {
                operation: 'getall',
                tenant_id: Number(currentTenantId),
                fields: {
                    tenant_id: Number(currentTenantId)
                }
            };

            // The gateway caps every getall (1500 rows by default) without saying so: read all pages.
            const rows = await fetchAllPages(async page => {
                const res: any = await firstValueFrom(
                    this.http.post<any>(this.apiUrl_crud + '/vw_cattle_kpi', { ...payload, ...page })
                );

                // MetaCRUD Silent Error Shield: un HTTP 200 con error:true es un error real — nunca
                // se trata como "0 animales". Se relanza para que el llamador conserve su último
                // dato bueno en vez de vaciar el inventario (ver CattleDataService.loadCattleData()).
                if (res?.error) {
                    throw new Error(res.message || 'El gateway reportó un error al consultar el inventario de ganado.');
                }
                return unwrapGatewayRows(res);
            });
            // Pages come ordered by id; keep the gateway's former default order (newest first).
            return sortByDateDesc(rows, 'created_at');
        } catch (error) {
            this.logger.error('Error en getAllLivestock:', error);
            throw error;
        }
    }

    /**
     * 1. Crear Alta de Animal (Asignación automática al Tenant Activo)
     */
    public async createLivestock(fields: any): Promise<void> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) throw new Error('Sesión inválida: No hay un rancho activo.');

        fields.tenant_id = Number(idRanchoActivo); // 🚀 Forzamos el ID del rancho actual

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/cattle_livestock`, {
                operation: 'insert',
                fields: fields
            })
        );

        if (res && res.error) throw new Error(res.message);
    }

    // 2. Crear Evento Sanitario
    public async createHealthLog(fields: any): Promise<void> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) throw new Error('Sesión inválida: No hay un rancho activo.');

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/cattle_health_logs`, {
                operation: 'insert',
                fields: fields
            })
        );
        if (res && res.error) throw new Error(res.message);
    }

    /**
     * Birth of an animal of the active company through sp_register_birth_panel (gateway model `register_birth_panel`): creates the
     * calf linked to its dam. The tenant travels in the x-tenant-id header and the actor comes from the JWT. Never retried.
     */
    public async registerBirthPanel(input: PanelBirthInput): Promise<PanelBirthResponse> {
        if (!this.tenantService.activeTenantId()) throw new Error('Sesión inválida: No hay un rancho activo.');
        const fields = {
            dam_id: input.damId,
            calf_sex: input.calfSex,
            birth_date: input.birthDate,
            birth_weight_kg: CattleApiService.normalizePanelWeight(input.birthWeightKg),
            notes: (input.notes ?? '').trim(),
            force: input.force === true ? 'true' : ''
        };
        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/register_birth_panel`, { operation: 'call_sp', fields })
        );
        if (res?.error) throw new Error(res.message || UNCONFIRMED_BIRTH_MESSAGE);
        if (!PANEL_BIRTH_STATUSES.includes(res?.data?.status)) throw new Error(UNCONFIRMED_BIRTH_MESSAGE);
        return res.data as PanelBirthResponse;
    }

    // 3. Crear Registro de Peso
    public async createWeightLog(fields: any): Promise<void> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) throw new Error('Sesión inválida: No hay un rancho activo.');

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/cattle_weight_logs`, {
                operation: 'insert',
                fields: fields
            })
        );
        if (res && res.error) throw new Error(res.message);
    }

    /**
     * 4. Registrar un nuevo Gasto Operativo
     */
    public async createExpense(fields: any): Promise<void> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) throw new Error('Sesión inválida: No se detectó un rancho activo.');

        fields.tenant_id = Number(idRanchoActivo);

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/cattle_expenses`, {
                operation: 'insert',
                fields: fields
            })
        );

        // A failed n8n execution answers HTTP 200 with an empty body: never report it as saved.
        if (!res) throw new Error(UNCONFIRMED_EXPENSE_MESSAGE);
        if (res.error) throw new Error(res.message);
    }

    /**
     * 5. Actualizar características de un Animal (por UUID interno)
     */
    public async updateLivestock(id: string, fields: any): Promise<void> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) throw new Error('Sesión inválida: No hay un rancho activo.');
        if (isFlowOnlyStatus(fields?.current_status)) throw new Error(FLOW_ONLY_STATUS_MESSAGE);

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/cattle_livestock`, {
                operation: 'update',
                id: id,
                fields: fields
            })
        );
        if (res && res.error) throw new Error(res.message);
    }

    /**
     * 6a. Obtener gastos vinculados a un animal específico (por UUID)
     */
    public async getExpensesByAnimal(livestockId: string): Promise<any[]> {
        try {
            const res: any = await lastValueFrom(
                this.http.post(`${this.apiUrl_crud}/cattle_expenses`, {
                    operation: 'getall',
                    filters: { livestock_id: livestockId },
                    sort: { field: 'expense_date', order: 'DESC' }
                })
            );
            if (res && Array.isArray(res.data)) return res.data;
            if (res?.data && Array.isArray(res.data.data)) return res.data.data;
            return [];
        } catch (error) {
            this.logger.warn('Error cargando gastos por animal:', error);
            return [];
        }
    }

    /**
     * 6b. Obtener eventos sanitarios de un animal específico (por UUID)
     */
    public async getHealthLogsByAnimal(livestockId: string): Promise<any[]> {
        try {
            const res: any = await lastValueFrom(
                this.http.post(`${this.apiUrl_crud}/cattle_health_logs`, {
                    operation: 'getall',
                    filters: { livestock_id: livestockId },
                    sort: { field: 'event_date', order: 'DESC' }
                })
            );
            if (res && Array.isArray(res.data)) return res.data;
            if (res?.data && Array.isArray(res.data.data)) return res.data.data;
            return [];
        } catch (error) {
            this.logger.warn('Error cargando eventos sanitarios por animal:', error);
            return [];
        }
    }

    /**
     * 7. Procesar salida (venta) de un animal vía sp_procesar_salida_ganado.
     * El SP valida normativa TB/BR (<=60 días) y responde success:false con motivo
     * en vez de lanzar error cuando el rechazo es normativo (no es un fallo de datos).
     */
    public async procesarSalidaGanado(electronicRfid: string): Promise<{
        success: boolean;
        motivo?: string;
        livestock_id?: string;
        electronic_rfid?: string;
        current_status?: string;
    }> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) throw new Error('Sesión inválida: No hay un rancho activo.');

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/salida_ganado`, {
                operation: 'call_sp',
                fields: { electronic_rfid: electronicRfid }
            })
        );
        if (res && res.error) throw new Error(res.message);
        return res.data;
    }

    /**
     * Panel livestock registration through sp_register_livestock_panel (gateway model
     * `register_livestock_panel`). Two-step: without `confirm` it returns a preview and writes
     * nothing; with `confirm` and the `previewHash` of that preview it records the animal.
     *
     * The tenant travels in the x-tenant-id header (interceptor) and the actor comes from the
     * JWT, so neither goes in `fields`. Every value is sent as a string. The response is returned
     * as is (warnings included); an empty response, null data, error=true or an unknown status
     * throws — only status 'recorded' means the animal was created. Never retried automatically.
     */
    public async registerLivestockPanel(
        input: PanelLivestockInput,
        opts: PanelLivestockOptions = {}
    ): Promise<PanelLivestockResponse> {
        const confirm = opts.confirm === true;
        const previewHash = (opts.previewHash ?? '').trim();
        if (confirm && !previewHash) {
            throw new Error('La confirmación requiere la vista previa (preview_hash).');
        }
        const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
        const fields = {
            upp: str(input.upp),
            lot: str(input.lot),
            species: str(input.species),
            category: str(input.category),
            business_model: str(input.business_model),
            ear_tag: str(input.ear_tag),
            fire_number: str(input.fire_number),
            electronic_rfid: str(input.electronic_rfid),
            weight_kg: CattleApiService.normalizePanelWeight(input.weight_kg),
            birth_date: str(input.birth_date),
            origin_upp: str(input.origin_upp),
            tb_test_date: str(input.tb_test_date),
            br_test_date: str(input.br_test_date),
            notes: str(input.notes),
            confirmed: confirm ? 'true' : '',
            preview_hash: confirm ? previewHash : '',
            force_duplicate: opts.forceDuplicate === true ? 'true' : ''
        };

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/register_livestock_panel`, { operation: 'call_sp', fields })
        );
        if (!res || res.error) {
            throw new Error(res?.message || 'El servidor no confirmó el alta del animal.');
        }
        const data = res.data;
        if (!data || typeof data !== 'object' || !PANEL_LIVESTOCK_STATUSES.includes(data.status)) {
            throw new Error('Respuesta inesperada del servidor al registrar el animal.');
        }
        return data as PanelLivestockResponse;
    }

    /** "412,5" -> "412.5"; strips spaces; '' when empty; throws when not numeric. */
    private static normalizePanelWeight(value: unknown): string {
        if (value === null || value === undefined) return '';
        const raw = String(value).replace(/\s+/g, '').replace(',', '.');
        if (raw === '') return '';
        if (!/^\d+(\.\d+)?$/.test(raw)) {
            throw new Error('El peso debe ser un número (por ejemplo 412.5).');
        }
        return raw;
    }

    /**
     * 8. Obtener el lote histórico más reciente por animal (vw_cattle_lot_history) — el lote
     * capturado por sp_procesar_salida_ganado en historico_movimientos.lot_origen_anterior
     * justo antes de limpiar lot_id en una venta. Modelo de solo lectura (allowed_ops sin
     * INSERT/UPDATE/DELETE); el gateway no soporta filtrar por lista de IDs, así que se trae
     * todo el tenant y el match contra los animales visibles se hace en el componente.
     */
    public async getCattleLotHistory(): Promise<any[]> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) {
            this.logger.warn('🚫 No se puede solicitar el lote histórico sin un rancho activo.');
            return [];
        }

        try {
            const res: any = await lastValueFrom(
                this.http.post(`${this.apiUrl_crud}/cattle_lot_history`, {
                    operation: 'getall',
                    tenant_id: Number(idRanchoActivo)
                })
            );

            if (res && Array.isArray(res.data)) return res.data;
            if (res?.data && Array.isArray(res.data.data)) return res.data.data;
            return [];
        } catch (error) {
            this.logger.warn('No se pudo cargar el lote histórico:', error);
            return [];
        }
    }

    /**
     * 6. Obtener historial de Gastos Operativos (Aislamiento de Datos por n8n/SQL)
     */
    public async getExpenses(): Promise<any[]> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) {
            this.logger.warn('🚫 No se pueden solicitar gastos sin un rancho activo.');
            return [];
        }

        const payload = {
            operation: 'getall',
            // 🚀 MEJOR PRÁCTICA: Aseguramos el nombre de propiedad idéntico a allowed_fields de la DB
            tenant_id: Number(idRanchoActivo)
        };

        try {
            // The gateway caps every getall (1500 rows by default) without saying so: read all pages.
            const rows = await fetchAllPages(async page => {
                const res: any = await lastValueFrom(
                    this.http.post(`${this.apiUrl_crud}/cattle_expenses`, { ...payload, ...page })
                );

                // MetaCRUD Silent Error Shield: un HTTP 200 con error:true es un error real — nunca
                // se trata como "0 gastos". Se relanza para que el llamador conserve su último dato
                // bueno en vez de vaciar el historial (ver MainDashboardComponent.loadDashboardData()).
                if (res?.error) {
                    throw new Error(res.message || 'El gateway reportó un error al consultar los gastos.');
                }
                return unwrapGatewayRows(res);
            });
            // Pages come ordered by id; keep the gateway's former default order (newest first).
            return sortByDateDesc(rows, 'created_at');
        } catch (error) {
            this.logger.warn('No se pudieron cargar los gastos del Tenant:', error);
            throw error;
        }
    }

    /**
     * 9. Obtener la bitácora combinada de eventos de un animal (peso, salud, nacimiento)
     * — vista de solo lectura `cattle_event_log` (vw_cattle_event_log, migración 060).
     * A diferencia del resto de métodos de este servicio, NO atrapa el error ni el `res.error`
     * del gateway — los deja propagar para que el componente pueda distinguir un estado de
     * error explícito de un resultado vacío (MetaCRUD Silent Error Shield, mismo patrón que
     * `authorization-list.component.ts`).
     */
    public async getCattleEventLog(): Promise<CattleEventLogRow[]> {
        const idRanchoActivo = this.tenantService.activeTenantId();
        if (!idRanchoActivo) {
            throw new Error('No hay un rancho activo: no se puede solicitar la bitácora de eventos.');
        }

        const res: any = await lastValueFrom(
            this.http.post(`${this.apiUrl_crud}/cattle_event_log`, {
                operation: 'getall',
                tenant_id: Number(idRanchoActivo)
            })
        );

        if (res && res.error) {
            throw new Error(res.message || 'El servidor reportó un error al cargar la bitácora de eventos.');
        }

        if (Array.isArray(res.data)) return res.data;
        if (res?.data && Array.isArray(res.data.data)) return res.data.data;
        return [];
    }
}

/** The gateway has answered rows as `res`, `res.data` or `res.data.data`; anything else is no rows. */
function unwrapGatewayRows(res: any): any[] {
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.data?.data)) return res.data.data;
    return [];
}
