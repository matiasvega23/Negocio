// Respaldo semanal de la Caja (lunes de madrugada, hora de Chile).
// Copia los documentos que se reescriben completos (inventario, fiados, notas, precios, ajustes) y las ventas de los
// últimos 14 días (con los cierres rápidos del día) a "respaldo/prod/<fecha>", y deja solo las 8 copias más nuevas (dos meses).
// Si alguien borra o daña un documento, se puede volver a la copia de la semana anterior.
// OJO: la copia queda en el mismo almacenamiento de Netlify. Para tener una copia fuera de Netlify, la dueña descarga
// el respaldo desde la app (Más > Respaldo), y la app le recuerda hacerlo cada semana.
// Netlify ejecuta las tareas programadas solo en el sitio publicado (no en la dirección de prueba).
import { getStore } from "@netlify/blobs";
import { ahoraChile, sumarDias } from "../lib/comun.mjs";

const COPIAS = 8;
const datosDe = d => (d && d.__doc ? d.datos : d || {});

export default async () => {
  const store = getStore("caja");
  const amb = "prod";
  const hoy = ahoraChile().fecha;
  const leer = k => store.get(k, { type: "json", consistency: "strong" }).then(datosDe);
  const ventas = [];
  for (let f = sumarDias(hoy, -13); f <= hoy; f = sumarDias(f, 1)) {
    const dia = await store.get(`dia/${amb}/${f}`, { type: "json" });
    if (dia && dia.__doc) { ventas.push(...(dia.datos.ventas || [])); continue; }
    for await (const p of store.list({ prefix: `venta/${amb}/${f}/`, paginate: true }))
      for (const b of p.blobs) { const v = await store.get(b.key, { type: "json" }); if (v) ventas.push(v); }
  }
  const cierres = {};
  for (let f = sumarDias(hoy, -13); f <= hoy; f = sumarDias(f, 1)) { const c = await store.get(`cierre/${amb}/${f}`, { type: "json" }); if (c) cierres[f] = datosDe(c); }
  await store.setJSON(`respaldo/${amb}/${hoy}`, {
    generado: new Date().toISOString(),
    inventario: await leer(`inventario/${amb}`), fiados: await leer(`fiados/${amb}`), notas: await leer(`notas/${amb}`),
    precios: await leer(`precios/${amb}`), ajustes: await leer(`ajustes/${amb}`), ventas_14_dias: ventas, cierres_14_dias: cierres,
  });
  const copias = [];
  for await (const p of store.list({ prefix: `respaldo/${amb}/`, paginate: true })) for (const b of p.blobs) copias.push(b.key);
  copias.sort();
  for (const k of copias.slice(0, Math.max(0, copias.length - COPIAS))) await store.delete(k);
  return new Response("ok");
};

// Lunes 04:20 UTC = domingo 01:20 en verano de Chile (00:20 en invierno).
export const config = { schedule: "20 4 * * 1" };
