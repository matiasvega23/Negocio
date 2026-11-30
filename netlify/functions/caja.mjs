// Caja de la tienda (/caja): la dueña anota cada venta desde el celular.
// Guarda ventas, contadores del día (personas que se fueron sin ser atendidas y WhatsApp sin responder)
// y precios de lista. NO guarda nombres, teléfonos ni datos de clientas.
// Pide la clave CLAVE_CAJA (o, si no existe, CLAVE_PANEL), que la familia crea en Netlify:
// Project configuration > Environment variables. La clave no está en el código ni en el repositorio.
// Los datos de la dirección de prueba van separados de los del sitio real.
import { getStore } from "@netlify/blobs";
import { ambiente, json, leerJson, ahoraChile, sumarDias } from "../lib/comun.mjs";

const CANALES = ["tienda", "whatsapp", "pagina", "instagram", "facebook", "otro"];
const MEDIOS = ["efectivo", "debito", "credito", "transferencia", "otro"];
const DESCUENTOS = ["ninguno", "bienvenida", "otro"];
const CONTADORES = ["se_fueron", "wsp_sin_responder"];
const fechaValida = f => typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f) && !isNaN(Date.parse(f + "T12:00:00Z"));
const idVenta = s => typeof s === "string" && /^[a-z0-9]{8,24}$/.test(s);
const idProducto = s => s === null || s === "" || (typeof s === "string" && /^[a-z0-9-]{1,48}$/.test(s));
const entero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
// Texto corto sin números largos, correos ni enlaces: así no se cuelan teléfonos, RUT ni datos de clientas.
const texto = (s, max) => String(s || "").replace(/\S*[@\\/]\S*/g, "").replace(/\+?\d[\d .-]{6,}\d/g, "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

let fallidos = 0, ventana = 0;
function igual(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

function validarVenta(v) {
  if (!v || typeof v !== "object") return "Venta vacía.";
  if (!idVenta(v.id)) return "Identificador inválido.";
  if (!fechaValida(v.fecha)) return "Fecha inválida.";
  if (typeof v.hora !== "string" || !/^\d{2}:\d{2}$/.test(v.hora)) return "Hora inválida.";
  if (!CANALES.includes(v.canal)) return "Canal inválido.";
  if (!MEDIOS.includes(v.medio)) return "Medio de pago inválido.";
  if (!Array.isArray(v.items) || v.items.length < 1 || v.items.length > 40) return "La venta debe tener entre 1 y 40 prendas.";
  for (const it of v.items) {
    if (!idProducto(it.producto)) return "Prenda inválida.";
    if (!entero(it.cantidad, 1, 500)) return "Cantidad inválida.";
    if (!entero(it.precio, 0, 5000000)) return "Precio inválido.";
    if (!texto(it.descripcion, 80)) return "Falta el nombre de una prenda.";
  }
  if (!DESCUENTOS.includes(v.descuento_tipo)) return "Tipo de descuento inválido.";
  if (!entero(v.descuento, 0, 5000000)) return "Descuento inválido.";
  if (!entero(v.envio, 0, 500000)) return "Envío inválido.";
  const bruto = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0);
  if (v.descuento > bruto) return "El descuento no puede ser mayor que el total de las prendas.";
  return null;
}

function limpiarVenta(v) {
  return {
    id: v.id, fecha: v.fecha, hora: v.hora, canal: v.canal, medio: v.medio,
    items: v.items.map(it => ({ producto: it.producto || null, descripcion: texto(it.descripcion, 80), talla: texto(it.talla, 12), cantidad: it.cantidad, precio: it.precio })),
    descuento_tipo: v.descuento_tipo, descuento: v.descuento, envio: v.envio,
    envoltorio: !!v.envoltorio, boleta: !!v.boleta, nota: texto(v.nota, 140)
  };
}

const totalVenta = v => v.items.reduce((s, it) => s + it.cantidad * it.precio, 0) - v.descuento;

async function ventasEntre(store, amb, desde, hasta) {
  const lista = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    for await (const pagina of store.list({ prefix: `venta/${amb}/${f}/`, paginate: true })) {
      for (const b of pagina.blobs) {
        const v = await store.get(b.key, { type: "json" });
        if (v) lista.push(v);
      }
    }
  }
  return lista.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
}

async function contadoresEntre(store, amb, desde, hasta) {
  const dias = {};
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const c = await store.get(`contador/${amb}/${f}`, { type: "json" });
    if (c) dias[f] = c;
  }
  return dias;
}

function resumir(ventas, contadores, desde, hasta) {
  const r = { desde, hasta, ventas: ventas.length, unidades: 0, bruto: 0, descuentos: 0, neto: 0, envios: 0, con_envoltorio: 0, con_boleta: 0, con_descuento_bienvenida: 0, por_canal: {}, por_medio: {}, por_dia: {}, productos: {}, se_fueron: 0, wsp_sin_responder: 0 };
  for (const v of ventas) {
    const bruto = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0);
    r.bruto += bruto; r.descuentos += v.descuento; r.neto += bruto - v.descuento; r.envios += v.envio;
    r.unidades += v.items.reduce((s, it) => s + it.cantidad, 0);
    if (v.envoltorio) r.con_envoltorio++;
    if (v.boleta) r.con_boleta++;
    if (v.descuento_tipo === "bienvenida") r.con_descuento_bienvenida++;
    r.por_canal[v.canal] = (r.por_canal[v.canal] || 0) + 1;
    r.por_medio[v.medio] = (r.por_medio[v.medio] || 0) + 1;
    const d = r.por_dia[v.fecha] || (r.por_dia[v.fecha] = { ventas: 0, neto: 0 });
    d.ventas++; d.neto += bruto - v.descuento;
    for (const it of v.items) {
      const k = it.descripcion;
      const p = r.productos[k] || (r.productos[k] = { unidades: 0, monto: 0 });
      p.unidades += it.cantidad; p.monto += it.cantidad * it.precio;
    }
  }
  for (const c of Object.values(contadores)) { r.se_fueron += c.se_fueron || 0; r.wsp_sin_responder += c.wsp_sin_responder || 0; }
  r.dias_con_ventas = Object.keys(r.por_dia).length;
  r.boleta_promedio = r.ventas ? Math.round(r.neto / r.ventas) : null;
  r.productos = Object.entries(r.productos).sort((a, b) => b[1].monto - a[1].monto).slice(0, 15);
  return r;
}

export default async (req) => {
  const clave = (globalThis.Netlify && (Netlify.env.get("CLAVE_CAJA") || Netlify.env.get("CLAVE_PANEL"))) || process.env.CLAVE_CAJA || process.env.CLAVE_PANEL || "";
  if (clave.length < 10) return json({ error: "La caja todavía no tiene clave. Créala en Netlify: Project configuration > Environment variables > CLAVE_CAJA (mínimo 10 caracteres)." }, 503);
  const h = Math.floor(Date.now() / 3600e3);
  if (h !== ventana) { ventana = h; fallidos = 0; }
  if (fallidos > 20) return json({ error: "Demasiados intentos. Prueba en una hora." }, 429);
  if (!igual(req.headers.get("x-clave") || "", clave)) { fallidos++; return json({ error: "Clave incorrecta." }, 401); }

  const amb = ambiente(req);
  const store = getStore("caja");
  const url = new URL(req.url);
  const hoy = ahoraChile().fecha;

  if (req.method === "GET") {
    const accion = url.searchParams.get("accion") || "dia";
    if (accion === "precios") return json({ precios: (await store.get(`precios/${amb}`, { type: "json" })) || {} });
    let desde = url.searchParams.get("desde") || hoy, hasta = url.searchParams.get("hasta") || desde;
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) return json({ error: "Fechas inválidas." }, 400);
    if ((Date.parse(hasta) - Date.parse(desde)) / 864e5 > 92) return json({ error: "El período máximo es de 3 meses." }, 400);
    const ventas = await ventasEntre(store, amb, desde, hasta);
    const contadores = await contadoresEntre(store, amb, desde, hasta);
    if (accion === "dia") return json({ ambiente: amb, fecha: desde, ventas, contador: contadores[desde] || { se_fueron: 0, wsp_sin_responder: 0 }, resumen: resumir(ventas, contadores, desde, hasta) });
    if (accion === "resumen") return json({ ambiente: amb, resumen: resumir(ventas, contadores, desde, hasta) });
    if (accion === "exportar") return json({ ambiente: amb, ventas, contadores });
    return json({ error: "Acción desconocida." }, 400);
  }

  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);
  let datos;
  try { datos = await leerJson(req, 40000); } catch (e) { return json({ error: "Datos inválidos." }, 400); }

  if (datos.accion === "venta") {
    const error = validarVenta(datos.venta);
    if (error) return json({ error }, 400);
    const v = limpiarVenta(datos.venta);
    v.guardada = new Date().toISOString();
    // La clave incluye el identificador que crea el celular: si se reenvía la misma venta (por ejemplo al volver la conexión), no se duplica.
    await store.setJSON(`venta/${amb}/${v.fecha}/${v.id}`, v);
    return json({ ok: true, id: v.id, total: totalVenta(v) });
  }

  if (datos.accion === "borrar") {
    if (!idVenta(datos.id) || !fechaValida(datos.fecha)) return json({ error: "Datos inválidos." }, 400);
    await store.delete(`venta/${amb}/${datos.fecha}/${datos.id}`);
    return json({ ok: true });
  }

  if (datos.accion === "contador") {
    const f = datos.fecha || hoy;
    if (!fechaValida(f) || !CONTADORES.includes(datos.campo) || ![1, -1].includes(datos.cambio)) return json({ error: "Datos inválidos." }, 400);
    const k = `contador/${amb}/${f}`;
    const c = (await store.get(k, { type: "json", consistency: "strong" })) || { se_fueron: 0, wsp_sin_responder: 0 };
    c[datos.campo] = Math.max(0, (c[datos.campo] || 0) + datos.cambio);
    await store.setJSON(k, c);
    return json({ ok: true, contador: c });
  }

  if (datos.accion === "precio") {
    if (!idProducto(datos.producto) || !datos.producto) return json({ error: "Prenda inválida." }, 400);
    const k = `precios/${amb}`;
    const precios = (await store.get(k, { type: "json", consistency: "strong" })) || {};
    if (datos.precio === null) delete precios[datos.producto];
    else if (entero(datos.precio, 1, 5000000)) precios[datos.producto] = { precio: datos.precio, fecha: hoy };
    else return json({ error: "Precio inválido." }, 400);
    await store.setJSON(k, precios);
    return json({ ok: true, precios });
  }

  return json({ error: "Acción desconocida." }, 400);
};

export const config = { path: "/api/caja" };
