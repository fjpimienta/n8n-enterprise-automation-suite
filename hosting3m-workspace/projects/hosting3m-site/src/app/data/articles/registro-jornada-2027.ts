/**
 * Article body: "Registro electrónico de jornada laboral: a quién le toca y desde cuándo".
 * Legal facts come from the LFT decree (DOF 1 May 2026) and the STPS general provisions on the electronic register
 * (signed 8 Dec 2026, published in the DOF in December 2026; in force 1 Jan 2027 with a calendar by company size). See SOURCES.
 * Keep it general information: no legal advice, no price, no client names, no unbuilt Jornada features, and never claim that
 * Jornada meets every STPS requirement.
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
  'La reforma a la Ley Federal del Trabajo (LFT) publicada el 1 de mayo de 2026 reduce poco a poco la jornada semanal y agrega una obligación nueva para los patrones: llevar un registro electrónico de la jornada de cada persona trabajadora. En diciembre de 2026 la Secretaría del Trabajo y Previsión Social (STPS) publicó las disposiciones que dicen a quién aplica, con qué excepciones y desde cuándo. Aquí te explicamos qué dicen y qué conviene preparar.';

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
        text: 'La misma reforma encargó a la STPS emitir disposiciones de carácter general que definieran a quién aplica la obligación y cuáles son las excepciones. Esas disposiciones ya se publicaron en el Diario Oficial de la Federación.',
      },
    ],
  },
  {
    heading: '¿Desde cuándo aplica a mi empresa?',
    blocks: [
      {
        type: 'p',
        text: 'Las disposiciones de la STPS entran en vigor el 1 de enero de 2027, pero el registro electrónico no se exige a todas las empresas ese día. Su segundo transitorio fija un calendario según el número de personas trabajadoras:',
      },
      {
        type: 'table',
        caption: 'Calendario del registro electrónico de jornada por tamaño de empresa',
        columns: ['A partir de', 'Tamaño de empresa'],
        rows: [
          ['1 de mayo de 2027', 'Grandes: 251 o más personas trabajadoras'],
          ['1 de enero de 2029', 'Medianas: de 51 a 250'],
          ['1 de enero de 2030', 'Pequeñas: de 11 a 50'],
        ],
      },
      {
        type: 'p',
        text: 'Las microempresas, con centros de trabajo de 1 a 10 personas, quedan fuera de la obligación, igual que algunos giros que se explican abajo.',
      },
    ],
  },
  {
    heading: '¿Quiénes quedan exentos?',
    blocks: [
      { type: 'p', text: 'La disposición quinta exceptúa del registro electrónico obligatorio a los patrones de estas actividades:' },
      {
        type: 'ul',
        items: [
          'Microempresas: centros de trabajo de 1 a 10 personas trabajadoras.',
          'Trabajos especiales de la LFT: buques, tripulaciones aeronáuticas, ferrocarriles, autotransporte, maniobras de servicio público, deportistas profesionales, artistas, trabajo a domicilio, personas trabajadoras del hogar e industria familiar.',
          'Desarrollos mineros en prospección y preparación, y trabajo en plataformas marítimas.',
          'Agentes de comercio y de seguros, vendedores, viajantes, promotores y otros que trabajan fuera del domicilio del patrón.',
        ],
      },
      {
        type: 'p',
        text: 'Además, el personal de confianza y los puestos de dirección, gerencia, administración, contraloría, auditoría, jefatura de departamento y supervisión de área no tienen que registrar su jornada de manera electrónica.',
      },
      {
        type: 'p',
        text: 'La excepción es solo para el registro electrónico: no quita la obligación de respetar los límites de la jornada, los descansos y el tiempo extra. Y las empresas exentas pueden adoptar un sistema electrónico por su cuenta.',
      },
    ],
  },
  {
    heading: '¿Qué debe guardar el registro?',
    blocks: [
      {
        type: 'ul',
        items: [
          'Fecha, hora de inicio y de fin de la jornada, horas ordinarias, horas extra, incidencias y, en su caso, descansos.',
          'Nombre o razón social del patrón y su RFC o registro patronal.',
          'Nombre de la persona trabajadora, su CURP y su puesto o categoría.',
        ],
      },
      {
        type: 'p',
        text: 'Las disposiciones también piden que el sistema ponga la fecha y la hora de forma automática, identifique a cada persona (por ejemplo con el celular, una credencial, un código o datos biométricos), no permita borrar ni manipular los registros, proteja los datos personales, exporte la información en JSON o CSV y en PDF, y tenga un registro alternativo para cuando falle la conexión o la luz.',
      },
      {
        type: 'p',
        text: 'La información se conserva por lo menos el último año y un año después de que termina la relación laboral. Cada persona puede consultar sus registros y pedir una aclaración dentro de los 15 días siguientes.',
      },
    ],
  },
  {
    heading: 'La jornada semanal baja poco a poco hasta 40 horas',
    blocks: [
      {
        type: 'p',
        text: 'El artículo segundo transitorio de la reforma a la LFT reduce la duración máxima de la jornada semanal cada 1 de enero, de forma gradual. Esto sí aplica a todas las empresas, sin importar su tamaño:',
      },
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
        text: 'Aunque a tu empresa todavía no le toque el registro electrónico, un registro confiable es la forma más sencilla de saber cuántas horas lleva cada persona en la semana y anticipar cuándo se acerca al límite.',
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
          'Ubicar tu fecha: cuenta a tu personal y revisa si tu giro o algunos puestos están exentos.',
          'Decidir cómo va a marcar cada persona su entrada y su salida: celular, tablet compartida o un equipo en la entrada.',
          'Asegurar que la hora de cada marca no dependa del reloj del teléfono o del equipo del trabajador.',
          'Definir cómo se corrige una marca equivocada sin borrar la original, de modo que quede rastro de quién la aprobó.',
          'Tener el registro listo para entregarlo a la autoridad cuando lo pida, en archivos descargables.',
          'Ajustar los contratos de trabajo y capacitar a tu personal en el uso del sistema, como piden las disposiciones.',
          'Revisar desde ya las horas semanales de cada persona contra el nuevo límite de 46 horas.',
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
  'Esta nota es información general sobre la reforma y las disposiciones de la STPS, y no sustituye la asesoría de un especialista laboral para el caso de tu empresa.';

export const JORNADA_2027_SOURCES: readonly { readonly label: string; readonly url: string }[] = [
  {
    label: 'Decreto de reforma a la Ley Federal del Trabajo, DOF 1 de mayo de 2026 (Cámara de Diputados, PDF)',
    url: 'https://www.diputados.gob.mx/LeyesBiblio/ref/lft/LFT_ref52_01may26.pdf',
  },
  {
    label: 'Disposiciones de carácter general que determinan el ámbito de aplicación y excepción del Registro Electrónico de la Jornada Laboral (STPS, DOF)',
    url: 'https://dof.gob.mx/nota_detalle.php?codigo=5807804',
  },
];
