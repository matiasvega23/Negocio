// Lo que piden y no hay (versión 4.14): junta en un solo ranking las señales de demanda que hoy están separadas.
// - Encargos hechos en la página (qué prenda y talla; nunca el nombre).
// - Lo que se pidió conseguir por WhatsApp desde una búsqueda sin resultado.
// - Búsquedas sin resultado en la página.
// - Productos que faltan, anotados en la app Caja (notas "Falta producto" sin marcar como hechas) y encargos de Clientas pendientes.
// Puntaje: encargo y falta en la tienda 3 puntos, pedido por WhatsApp 2, búsqueda sin resultado 1.
// Privacidad: una búsqueda o un pedido por WhatsApp que aparece una sola vez no se muestra (igual que en el panel).
import { sumarDias } from "./comun.mjs";

const SINONIMOS = { brasier: "sosten", bra: "sosten", sujetador: "sosten", piyama: "pijama", pyjama: "pijama", leggins: "calza", leggings: "calza", calzones: "calzon", bombacha: "calzon", boxer: "boxer", medias: "panty", colales: "colaless", polera: "polera" };
const PARADAS = new Set("de del la el los las un una unos unas y o para por con sin en que talla tallas color mujer hombre senora dama nina nino quiero busco tienen hay algo".split(" "));
const singular = w => w.endsWith("ss") ? w : w.endsWith("nes") ? w.slice(0, -2) : w.endsWith("es") && w.length > 4 && !/[aeiou]es$/.test(w) ? w.slice(0, -2) : w.endsWith("s") && w.length > 3 ? w.slice(0, -1) : w;
export function claveDemanda(texto) {
  const w = String(texto || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zñ ]+/g, " ").split(/\s+/)
    .filter(x => x.length > 1 && !PARADAS.has(x)).map(x => SINONIMOS[x] || singular(x)).map(x => SINONIMOS[x] || x);
  return [...new Set(w)].slice(0, 4).join(" ");
}

// Notas "Falta producto" de la Caja que siguen pendientes y se crearon dentro del período.
export async function faltasCaja(store, amb, desde) {
  try {
    const d = await store.get(`notas/${amb}`, { type: "json" });
    const notas = d ? (d.__doc ? d.datos : d) : {};
    return Object.values(notas).filter(n => n && n.tipo === "falta" && !n.hecha && String(n.creada || "").slice(0, 10) >= desde)
      .map(n => ({ texto: (n.prenda && n.prenda.descripcion) || String(n.texto || "").slice(0, 60), talla: (n.prenda && n.prenda.talla) || "", cantidad: n.cantidad || 1 }))
      .concat(await encargosClientas(store, amb, desde));
  } catch (e) { return []; }
}
// Encargos anotados en Clientas (versión 3.8) que siguen pedidos: cuentan como falta en la tienda. Solo la prenda y la talla.
async function encargosClientas(store, amb, desde) {
  const d = await store.get(`clientas/${amb}`, { type: "json" });
  const doc = d ? (d.__doc ? d.datos : d) : {};
  const l = [];
  for (const c of Object.values(doc)) for (const e of (c && c.encargos) || []) if (e.estado === "pedido" && String(e.fecha || "") >= desde) l.push({ texto: e.prenda, talla: e.talla || "", cantidad: e.cantidad || 1 });
  return l;
}

// t: resumen combinado de los eventos de la página (combinar de resumen.mjs). faltas: lista de faltasCaja.
export function rankingDemanda(t, faltas = [], maximo = 20) {
  const items = new Map();
  const item = (texto) => {
    const k = claveDemanda(texto); if (!k) return null;
    if (!items.has(k)) items.set(k, { clave: k, nombres: {}, encargos: 0, faltas_tienda: 0, pedidos_whatsapp: 0, busquedas_sin_resultado: 0, tallas: {} });
    const it = items.get(k); it.nombres[texto] = (it.nombres[texto] || 0) + 1; return it;
  };
  for (const [q, n] of Object.entries(t.encargos || {})) { const it = item(q); if (it) it.encargos += n; }
  for (const [qt, n] of Object.entries(t.encargos_talla || {})) { const [q, talla] = qt.split("|"); const it = item(q); if (it && talla) { it.tallas[talla.toUpperCase()] = (it.tallas[talla.toUpperCase()] || 0) + n; it.nombres[q]--; } }
  for (const [q, n] of Object.entries(t.pedir_conseguir || {})) { const it = item(q); if (it) it.pedidos_whatsapp += n; }
  for (const [q, n] of Object.entries(t.sin_resultado || {})) { const it = item(q); if (it) it.busquedas_sin_resultado += n; }
  for (const f of faltas) {
    const it = item(f.texto); if (!it) continue;
    it.faltas_tienda += 1;
    if (f.talla) { const tl = String(f.talla).toUpperCase(); it.tallas[tl] = (it.tallas[tl] || 0) + 1; }
  }
  return [...items.values()]
    .filter(it => it.encargos || it.faltas_tienda || it.pedidos_whatsapp >= 2 || it.busquedas_sin_resultado >= 2)
    .map(it => ({
      prenda: Object.entries(it.nombres).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0],
      encargos: it.encargos, faltas_tienda: it.faltas_tienda, pedidos_whatsapp: it.pedidos_whatsapp, busquedas_sin_resultado: it.busquedas_sin_resultado,
      tallas: Object.entries(it.tallas).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([tl]) => tl),
      puntaje: 3 * it.encargos + 3 * it.faltas_tienda + 2 * it.pedidos_whatsapp + it.busquedas_sin_resultado
    }))
    .sort((a, b) => b.puntaje - a.puntaje || b.encargos - a.encargos).slice(0, maximo);
}

export const desdeDias = (hoy, dias) => sumarDias(hoy, -(dias - 1));
