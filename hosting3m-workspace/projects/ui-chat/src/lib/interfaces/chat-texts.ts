/** Texts of `AiService` and of the attachment checks. A host replaces any of them with `texts` in `ChatConfig`. */
export interface ChatTexts {
  /** `{title}` is replaced with `ChatConfig.title`. */
  welcome: string;
  tenantRequired: string;
  emptyResponse: string;
  connectionError: string;
  attachmentRejected: string;
  attachmentFailed: string;
  /** `{max}` is replaced with the size limit. */
  attachmentTooLarge: string;
  attachmentEmpty: string;
  attachmentType: string;
}

export const DEFAULT_CHAT_TEXTS: ChatTexts = {
  welcome: '👋 Hola, soy tu {title}. ¿En qué puedo ayudarte?',
  tenantRequired: '⚠️ Selecciona una empresa activa para enviar tu mensaje.',
  emptyResponse: '⚠️ Sin respuesta del servidor.',
  connectionError: '⚠️ Lo siento, tuve un problema de conexión con la base de datos.',
  attachmentRejected: '⚠️ No se pudo enviar el archivo adjunto.',
  attachmentFailed: '⚠️ Lo siento, no pude enviar el archivo. Tu mensaje y el archivo siguen listos para reintentar.',
  attachmentTooLarge: 'El archivo excede el límite de {max}.',
  attachmentEmpty: 'El archivo está vacío.',
  attachmentType: 'Tipo de archivo no permitido.',
};
