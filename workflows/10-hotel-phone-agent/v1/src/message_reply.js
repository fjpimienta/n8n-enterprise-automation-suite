// The caller hears "guardado" only when the mail server accepted the message.
const sent = !$input.first().json.error;
return [{ json: { http_status: 200, reply: sent
  ? { estado: 'guardado', mensaje: 'El recado ya se envió al hotel.' }
  : { estado: 'error', mensaje: 'No se pudo guardar el recado. Dilo con franqueza y pide que escriba por WhatsApp al 993 109 2457.' } } }];
