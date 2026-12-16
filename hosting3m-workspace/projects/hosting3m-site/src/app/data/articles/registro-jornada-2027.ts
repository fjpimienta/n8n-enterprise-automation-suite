/**
 * Article body: "Registro electrónico de jornada laboral: qué cambia el 1 de enero de 2027".
 * Legal facts come from the decree published in the DOF on 1 May 2026 (LFT reform, see SOURCES). Keep it general information:
 * no legal advice, no claims about STPS rules that are not published, no price, no client names, no unbuilt Jornada features.
 */
export interface ArticleBlock {
  readonly type: 'p' | 'ul' | 'ol' | 'quote' | 'table';
  readonly text?: string;
  readonly items?: readonly string[];
  readonly caption?: string;
  readonly columns?: readonly string[];
  readonly rows?: readonly (readonly string[])[];
}

export interface ArticleSection {
  readonly heading: string;
  readonly blocks: readonly ArticleBlock[];
}

// MARKETING-REVIEW: whole article (legal wording: confirm with the owner)
export const JORNADA_2027_INTRO =
  'El 1 de mayo de 2026 se publicó en el Diario Oficial de la Federación una reforma a la Ley Federal del Trabajo (LFT) que reduce poco a poco la jornada semanal y agrega una obligación nueva para los patrones: llevar un registro electrónico de la jornada de cada persona trabajadora. Aquí te explicamos qué dice la ley y qué conviene preparar antes del 1 de enero de 2027.';

export const JORNADA_2027_SECTIONS: readonly ArticleSection[] = [
  {
    heading: '¿Qué dice la nueva fracción XXXIV del artículo 132?',
    blocks: [
      { type: 'p', text: 'La reforma agrega al artículo 132 de la LFT, que enumera las obligaciones de los patrones, la fracción XXXIV:' },
      {
        type: 'quote',
        text: 'Registrar de manera electrónica la jornada laboral de cada persona trabajadora, incluyendo el horario de inicio y finalización; así como proporcionarlo a la autoridad cuando se le requiera.',
      },
      {
        type: 'p',
        text: 'La reforma también indica que la Secretaría del Trabajo y Previsión Social (STPS) emitirá disposiciones de carácter general que definan a quién aplica la obligación y cuáles son las excepciones.',
      },
    ],
  },
  {
    heading: '¿Desde cuándo aplica?',
    blocks: [
      {
        type: 'p',
        text: 'La reforma entró en vigor el 1 de mayo de 2026, pero el artículo quinto transitorio establece que las disposiciones de la STPS sobre el registro electrónico entran en vigor el 1 de enero de 2027. Por eso la fecha que conviene tener en mente es esa.',
      },
      {
        type: 'p',
        text: 'Como las disposiciones de la STPS son las que precisan el alcance, las excepciones y los detalles técnicos, vale la pena revisar el Diario Oficial y los avisos de la STPS en las próximas semanas.',
      },
    ],
  },
  {
    heading: 'La jornada semanal baja poco a poco hasta 40 horas',
    blocks: [
      { type: 'p', text: 'El artículo segundo transitorio reduce la duración máxima de la jornada semanal cada 1 de enero, de forma gradual:' },
      {
        type: 'table',
        caption: 'Jornada semanal máxima por año',
        columns: ['A partir de', 'Horas por semana'],
        rows: [
          ['2026', '48'],
          ['1 de enero de 2027', '46'],
          ['1 de enero de 2028', '44'],
          ['1 de enero de 2029', '42'],
          ['1 de enero de 2030', '40'],
        ],
      },
      {
        type: 'p',
        text: 'Con un registro electrónico confiable es más fácil saber cuántas horas lleva cada persona en la semana y anticipar cuándo se acerca al límite.',
      },
    ],
  },
  {
    heading: '¿Qué pasa si no se cumple?',
    blocks: [
      {
        type: 'p',
        text: 'La reforma también agrega la fracción IV Bis al artículo 994 de la LFT: al patrón que no cumpla con la fracción XXXIV del artículo 132 se le puede imponer una multa de 250 a 5,000 Unidades de Medida y Actualización (UMA).',
      },
    ],
  },
  {
    heading: 'Qué conviene preparar en tu empresa',
    blocks: [
      {
        type: 'ol',
        items: [
          'Decidir cómo va a marcar cada persona su entrada y su salida: celular, tablet compartida o un equipo en la entrada.',
          'Asegurar que la hora de cada marca no dependa del reloj del teléfono o del equipo del trabajador.',
          'Definir cómo se corrige una marca equivocada sin borrar la original, de modo que quede rastro de quién la aprobó.',
          'Tener el registro listo para entregarlo a la autoridad cuando lo pida, por ejemplo en reportes descargables.',
          'Revisar las horas semanales de cada persona contra el nuevo límite de 46 horas.',
          'Estar pendiente de las disposiciones de la STPS, que definirán el alcance y las excepciones.',
        ],
      },
    ],
  },
  {
    heading: 'Cómo te ayuda Jornada',
    blocks: [
      {
        type: 'p',
        text: 'Jornada es el sistema de registro electrónico de jornada laboral de Hosting3M, hoy en piloto. Tu personal marca entrada y salida desde el celular o una tablet; la hora la pone el servidor; la ubicación se valida contra la sede; las correcciones quedan como registros nuevos aprobados por otra persona, y el panel ofrece gráficas, personal por sede, reportes en PDF y CSV y control del límite semanal.',
      },
    ],
  },
];

export const JORNADA_2027_NOTE =
  'Esta nota es información general sobre la reforma y no sustituye la asesoría de un especialista laboral para el caso de tu empresa.';

export const JORNADA_2027_SOURCES: readonly { readonly label: string; readonly url: string }[] = [
  {
    label: 'Decreto de reforma a la Ley Federal del Trabajo, DOF 1 de mayo de 2026 (Cámara de Diputados, PDF)',
    url: 'https://www.diputados.gob.mx/LeyesBiblio/ref/lft/LFT_ref52_01may26.pdf',
  },
];
