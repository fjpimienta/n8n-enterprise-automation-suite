/**
 * "Diagnóstico gratis en 1 minuto" (owner-approved 2026-12-18): five quick questions, a recommendation and a WhatsApp
 * message that already carries the answers. Copy only; the rules live in core/diagnosis.ts.
 * Rules: no prices, no client names, no legal dates here (the Jornada page has the official calendar).
 */
import { SERVICE_LABELS } from './service-labels';
import { SERVICE_PATHS } from './service-paths';

export type QuestionId = 'business' | 'size' | 'pain' | 'today' | 'urgency';
export type SolutionId = 'jornada' | 'hotel' | 'agro' | 'automation' | 'web' | 'vps' | 'email' | 'talk';

export interface DiagnosisChoice {
  readonly id: string;
  readonly label: string;
}
export interface DiagnosisQuestion {
  readonly id: QuestionId;
  readonly title: string;
  readonly choices: readonly DiagnosisChoice[];
}

export interface Solution {
  readonly title: string;
  readonly text: string;
  /** Contact form `service` value ('' = none). */
  readonly service: string;
  readonly page?: { readonly path: string; readonly fragment?: string; readonly label: string };
}

// MARKETING-REVIEW: diagnosis section copy
export const DIAGNOSIS_SECTION = {
  eyebrow: 'DIAGNÓSTICO GRATIS',
  title: '¿No sabes por dónde empezar?',
  intro: 'Responde 5 preguntas rápidas y te digo qué te conviene. Al final me mandas tus respuestas por WhatsApp, sin compromiso.',
  progress: (n: number, total: number) => `Pregunta ${n} de ${total}`,
  back: 'Atrás',
  restart: 'Volver a empezar',
  resultLabel: 'Te recomiendo',
  alsoLabel: 'También te puede servir',
  whatsappCta: 'Enviar mis respuestas por WhatsApp',
  formCta: 'Prefiero que me escriban',
  privacyNote: 'Tus respuestas no se guardan en el sitio: solo se envían si tú las mandas.',
} as const;

// MARKETING-REVIEW: diagnosis questions and choices
export const DIAGNOSIS_QUESTIONS: readonly DiagnosisQuestion[] = [
  {
    id: 'business',
    title: '¿A qué se dedica tu negocio?',
    choices: [
      { id: 'hotel', label: 'Hotel u hospedaje' },
      { id: 'agro', label: 'Rancho o campo' },
      { id: 'commerce', label: 'Comercio o restaurante' },
      { id: 'services', label: 'Oficina o servicios' },
      { id: 'other', label: 'Otro' },
    ],
  },
  {
    id: 'size',
    title: '¿Cuántas personas trabajan contigo?',
    choices: [
      { id: '1-10', label: '1 a 10' },
      { id: '11-50', label: '11 a 50' },
      { id: '51-250', label: '51 a 250' },
      { id: '251+', label: 'Más de 250' },
    ],
  },
  {
    id: 'pain',
    title: '¿Qué te quita más tiempo o te preocupa más?',
    choices: [
      { id: 'attendance', label: 'Controlar asistencia y horas del personal' },
      { id: 'manual', label: 'Capturar datos a mano o en Excel' },
      { id: 'operations', label: 'Llevar el control del día a día de mi negocio' },
      { id: 'online', label: 'Que no me encuentran en internet' },
      { id: 'slow', label: 'Mi sistema o sitio es lento o se cae' },
      { id: 'email', label: 'No tengo correo ni dominio propio' },
      { id: 'other', label: 'Otra cosa' },
    ],
  },
  {
    id: 'today',
    title: '¿Qué usas hoy para eso?',
    choices: [
      { id: 'paper', label: 'Papel o libreta' },
      { id: 'excel', label: 'Excel o WhatsApp' },
      { id: 'system', label: 'Un sistema que no me convence' },
      { id: 'nothing', label: 'Nada todavía' },
    ],
  },
  {
    id: 'urgency',
    title: '¿Para cuándo lo necesitas?',
    choices: [
      { id: 'now', label: 'Lo antes posible' },
      { id: 'quarter', label: 'En los próximos 3 meses' },
      { id: 'exploring', label: 'Solo estoy explorando' },
    ],
  },
];

// MARKETING-REVIEW: diagnosis recommendations
export const SOLUTIONS: Readonly<Record<SolutionId, Solution>> = {
  jornada: {
    title: 'Jornada',
    text: 'Registro electrónico de jornada laboral: tu personal marca desde el celular, con hora del servidor y ubicación validada, y tú ves horas y reportes en un panel.',
    service: SERVICE_LABELS.jornada,
    page: { path: '/jornada', label: 'Conoce Jornada y revisa cuándo le toca a tu empresa' },
  },
  hotel: {
    title: 'ERP hotelero',
    text: 'Habitaciones, reservas, huéspedes, inventario y caja en un solo lugar, desde el celular.',
    service: SERVICE_LABELS.demoHotel,
    page: { path: '/erp-hotelero', label: 'Conoce el ERP hotelero' },
  },
  agro: {
    title: 'Agro ERP',
    text: 'Control del hato, palpaciones y gastos con factura, con un asistente al que le escribes en lenguaje normal.',
    service: SERVICE_LABELS.demoAgro,
    page: { path: '/agro-erp', label: 'Conoce el Agro ERP' },
  },
  automation: {
    title: 'Automatización con n8n e IA',
    text: 'Flujos que capturan, ordenan y envían la información por ti, para dejar de copiar y pegar.',
    service: SERVICE_LABELS.automation,
  },
  web: {
    title: 'Sitio web optimizado para Google',
    text: 'Un sitio moderno, rápido y pensado para que tus clientes te encuentren y te escriban.',
    service: SERVICE_LABELS.web,
  },
  vps: {
    title: 'Servidor VPS administrado',
    text: 'Un servidor con la capacidad que tu sistema necesita, instalado, configurado y vigilado por Hosting3M.',
    service: SERVICE_LABELS.vps,
  },
  email: {
    title: 'Dominio y correo profesional',
    text: 'Tu nombre en internet y correos con tu propio dominio, configurados por Hosting3M.',
    service: SERVICE_LABELS.domain,
  },
  talk: {
    title: 'Platiquemos tu caso',
    text: 'Cuéntame un poco más y te propongo una solución a la medida.',
    service: '',
    page: { path: `/${SERVICE_PATHS.consulting}`, label: 'Si tu caso necesita un análisis más a fondo, conoce la asesoría' },
  },
};
