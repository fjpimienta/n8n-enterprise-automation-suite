export interface PdfExportItem {
    concept: string;       // Ej: "Habitación Doble"
    description?: string;  // (Opcional para notas extra, ya no usamos los paréntesis anidados)
    quantity: number | '';  // Units; empty in rows that are only a header
    /** Informative only: the engine does not read it. */
    unitPrice?: number;
    /** Row amount, printed and added up as given (numeric text is converted; any other value throws). */
    total: number;
    /** Prints the row without adding it to the totals: group headers, cancelled movements. */
    excludeFromTotal?: boolean;
    dailyRate?: number;    // Precio neto por noche
    nights?: number;       // Cantidad de noches
}

export interface PdfExportConfig {
    fileName: string;
    title: string;

    // Datos del Emisor
    companyName: string;
    companyAddress: string;

    // Datos del Cliente
    clientName: string;
    clientSubtitle?: string;

    // Contenido
    items: PdfExportItem[];

    // Configuración
    currencySymbol?: string;
    taxRate?: number;
    ishRate?: number;

    /** Amount already received. When set, it is printed under the total with the remaining balance. */
    amountPaid?: number;

    // Pie de página
    footerTitle?: string;
    footerText?: string[];
    /** Last line of the document. Defaults to `PDF_CLOSING_MESSAGE`. */
    closingMessage?: string;

    showTaxes?: boolean;
    showTotals?: boolean;
    showValidity?: boolean;
}