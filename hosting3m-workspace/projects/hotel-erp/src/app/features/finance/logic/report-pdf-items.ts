/**
 * Rows of the "Corte de caja" PDF. Pure: no Angular, no HTTP.
 * Group headers and cancelled bookings are printed but never added to the total of the document.
 */
import { PdfExportItem } from 'ui-pdf-export';
import { bookingDay, isCancelled } from './cash-ledger';
import { formatDay } from './gateway-error';

export interface ReportGroup {
  label: string;
  items: any[];
  total: number;
}

export interface ReportItemsInput {
  transactions: any[];
  /** `null` when the list is not grouped. */
  incomeGroups: ReportGroup[] | null;
  expenses: any[];
  /** `null` when the list is not grouped. */
  expenseGroups: ReportGroup[] | null;
  roomNumber: (roomId: any) => string;
}

export function buildReportItems(input: ReportItemsInput): PdfExportItem[] {
  const groupHeader = (label: string, total: number): PdfExportItem => ({
    concept: `📁 [GRUPO] ${label.toUpperCase()}`, description: '--- SUBTOTAL DEL GRUPO ---', quantity: '', total, excludeFromTotal: true
  });

  const income = (t: any, prefix: string): PdfExportItem => {
    let state = t.payment_status === 'paid' ? 'PAGADO' : 'PENDIENTE';
    if (isCancelled(t)) state = 'CANCELADO';
    if (t.status === 'no_show') state = 'NO LLEGÓ, PAGO CONSERVADO';
    return {
      concept: `${prefix} Hab. ${input.roomNumber(t.room_id)}`,
      description: `Ingreso: ${formatDay(bookingDay(t.check_in))} | Estado: ${state}`,
      quantity: 1,
      total: Number(t.total_amount) || 0,
      ...(isCancelled(t) ? { excludeFromTotal: true } : {})
    };
  };

  const expense = (ex: any, prefix: string, responsible: string): PdfExportItem => ({
    concept: `${prefix} ${ex.category || 'Operativo'}`,
    description: `${ex.description} | Método: ${ex.payment_method}${responsible}`,
    quantity: 1,
    total: -(Number(ex.amount) || 0)
  });

  return [
    ...(input.incomeGroups
      ? input.incomeGroups.flatMap(g => [groupHeader(g.label, g.total), ...g.items.map(t => income(t, '   ↳'))])
      : input.transactions.map(t => income(t, '[INGRESO]'))),
    ...(input.expenseGroups
      ? input.expenseGroups.flatMap(g => [groupHeader(g.label, -g.total), ...g.items.map(ex => expense(ex, '   ↳', ''))])
      : input.expenses.map(ex => expense(ex, '[GASTO]', ex.registered_by_name ? ` | Resp: ${ex.registered_by_name}` : '')))
  ];
}
