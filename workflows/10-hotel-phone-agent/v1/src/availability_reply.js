// Turns the answer of /public/availability into what the agent may say: type, how many, price. Nothing else exists here.
const { checkin, checkout, nights, guests } = $('Check & Route').first().json;
const response = $input.first().json;
const reply = (value) => [{ json: { http_status: 200, reply: value } }];

// n8n answers HTTP 200 with an empty body when its SQL fails: only an explicit success counts.
if (response.status !== 'success' || !Array.isArray(response.data)) {
  return reply({ estado: 'error', mensaje: 'No se pudo consultar la disponibilidad. No inventes precios ni lugares. Ofrece tomar un recado.' });
}

// Same people and extra charge as ROOM_TYPES and EXTRA_PERSON in hotel-website, and "Upsert Guest & Book" in n8n: change all three.
const EXTRA_PERSON = 100;
const TYPES = [
  { match: 'sencilla', nombre: 'Matrimonial', camas: 'una cama matrimonial', base: 2, max: 3 },
  { match: 'king', nombre: 'King Size', camas: 'una cama King Size', base: 3, max: 4 },
  { match: 'doble', nombre: 'Doble', camas: 'dos camas matrimoniales', base: 4, max: 6 },
  { match: 'triple', nombre: 'Triple', camas: 'la de mayor capacidad', base: 6, max: 8 },
];
const day = (d) => new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d + 'T00:00:00Z'));

const rooms = [];
for (const row of response.data) {
  const type = TYPES.find((t) => String(row.type ?? '').toLowerCase().includes(t.match));
  const price = Number(row.price);
  const free = Number(row.available_count);
  if (!type || !(price > 0) || !(free > 0)) continue;
  const extra = Math.max(0, (guests ?? 0) - type.base);
  const perNight = price + extra * EXTRA_PERSON;
  rooms.push({
    tipo: type.nombre, camas: type.camas, disponibles: free,
    personas_incluidas: type.base, personas_maximo: type.max,
    precio_por_noche: perNight, total_estancia: perNight * nights,
    ...(extra ? { personas_extra: extra } : {}),
  });
}
rooms.sort((a, b) => a.precio_por_noche - b.precio_por_noche);

const fits = guests === null ? rooms : rooms.filter((r) => guests <= r.personas_maximo);
const base = { fechas: `del ${day(checkin)} al ${day(checkout)}`, noches: nights };
if (!rooms.length) return reply({ estado: 'sin_lugar', ...base, mensaje: 'No hay habitaciones para esas fechas. Ofrece otras fechas o tomar un recado.' });
if (!fits.length) {
  // The agent must not do sums: it gets the cheapest ways to split the group, counting only the people each rate includes.
  const plain = rooms.map(({ personas_extra, ...r }) => ({ ...r, precio_por_noche: r.precio_por_noche - (personas_extra ?? 0) * EXTRA_PERSON, total_estancia: r.total_estancia - (personas_extra ?? 0) * EXTRA_PERSON * nights }))
    .sort((a, b) => b.personas_incluidas - a.personas_incluidas);
  const options = [];
  const split = (index, people, chosen, price) => {
    if (people <= 0) { options.push({ chosen, price, count: chosen.reduce((n, c) => n + c.cuartos, 0) }); return; }
    if (index === plain.length) return;
    const room = plain[index];
    for (let n = Math.min(room.disponibles, Math.ceil(people / room.personas_incluidas)); n >= 0; n--) {
      split(index + 1, people - n * room.personas_incluidas, n ? [...chosen, { cuartos: n, tipo: room.tipo, personas_por_cuarto: room.personas_incluidas, precio_por_noche_cada_uno: room.precio_por_noche }] : chosen, price + n * room.precio_por_noche);
    }
  };
  split(0, guests, [], 0);
  // Stable sort: on a tie the option with the largest rooms stays first.
  const best = options.sort((a, b) => a.price - b.price || a.count - b.count).slice(0, 3)
    .map((o) => ({ cuartos: o.chosen, total_por_noche: o.price, total_estancia: o.price * nights }));
  if (!best.length) return reply({ estado: 'tomar_recado', ...base, mensaje: 'No hay lugar para todo el grupo en esas fechas. Dilo y ofrece tomar un recado.' });
  return reply({ estado: 'varias_habitaciones', ...base, moneda: 'pesos mexicanos, impuestos incluidos', combinaciones: best, habitaciones: plain,
    mensaje: 'El grupo necesita varias habitaciones. Ofrece la primera combinación, que es la más barata, con su total. No sumes otras: el hotel las confirma con un recado.' });
}
return reply({ estado: 'ok', ...base, moneda: 'pesos mexicanos, impuestos incluidos', habitaciones: fits, mensaje: 'Repite las fechas para confirmarlas. Consultar no aparta la habitación.' });
