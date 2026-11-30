// Caja de la tienda (/caja): la dueña anota cada venta desde el celular.
// Guarda ventas, contadores del día (personas que se fueron sin ser atendidas y WhatsApp sin responder)
// y precios de lista. NO guarda nombres, teléfonos ni datos de clientas.
// Pide la clave CLAVE_CAJA (o, si no existe, CLAVE_PANEL), que la familia crea en Netlify:
// Project configuration > Environment variables. La clave no está en el código ni en el repositorio.
// Los datos de la dirección de prueba van separados de los del sitio real.
//
// SEGURIDAD
// - La clave se escribe una sola vez por equipo: el servidor la cambia por una sesión firmada (HMAC-SHA256 con la
//   misma clave) que vence a los 30 días. El celular guarda la sesión, nunca la clave. Cambiar la clave en Netlify
//   cierra todas las sesiones de todos los equipos.
// - Intentos fallidos: se cuentan por equipo de red (dirección IP cifrada con huella, nunca guardada en claro).
//   Con 8 fallidos en el día ese origen queda bloqueado hasta el día siguiente; con 5 fallidos en total se avisa por correo.
// - Aviso por correo cuando entra un equipo nuevo, cuando se descargan las ventas y cuando se borran muchas ventas.
// - Nada se borra de verdad: una venta borrada pasa a la papelera, y cada cambio queda en un registro (auditoría).
// - Todo dato que llega se valida (tipos, rangos, tamaño) y los textos se limpian de teléfonos, correos y enlaces.
import { getStore } from "@netlify/blobs";
import { ambiente, json, leerJson, ahoraChile, sumarDias, alertar, azar } from "../lib/comun.mjs";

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

const SESION_DIAS = 30, MAX_FALLIDOS_ORIGEN = 8, AVISO_FALLIDOS = 5, AVISO_BORRADOS = 5;
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64u = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)));
async function hmac(clave, texto) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto)));
}
async function crearSesion(clave, dispositivo) {
  const datos = b64u(new TextEncoder().encode(JSON.stringify({ d: dispositivo, exp: Date.now() + SESION_DIAS * 864e5 })));
  return `${datos}.${await hmac(clave, "caja:" + datos)}`;
}
async function leerSesion(clave, token) {
  if (typeof token !== "string" || token.length > 400 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
  const [datos, firma] = token.split(".");
  if (!igual(firma, await hmac(clave, "caja:" + datos))) return null;
  try {
    const s = JSON.parse(deB64u(datos));
    if (!s || !/^[a-z0-9]{16,32}$/.test(s.d)) return null;
    return s.exp > Date.now() ? s : { vencida: true };
  } catch (e) { return null; }
}
// Equipo aproximado, solo para el aviso por correo (sin versión exacta ni datos que identifiquen a una persona).
function equipo(req) {
  const ua = req.headers.get("user-agent") || "";
  const so = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iPhone o iPad" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "desconocido";
  const nav = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "otro navegador";
  return `${nav} en ${so}`;
}
async function auditar(store, amb, accion, dispositivo, detalle) {
  const { fecha, hora } = ahoraChile();
  await store.setJSON(`auditoria/${amb}/${fecha}/${Date.now()}-${azar(3)}`, { accion, dispositivo, hora, detalle: String(detalle || "").slice(0, 120) });
}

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
  const amb = ambiente(req);
  const store = getStore("caja");
  const vigia = getStore("vigia");
  const url = new URL(req.url);
  const hoy = ahoraChile().fecha;
  // Solo se aceptan pedidos del propio sitio (evita que otra página use una sesión abierta).
  const origen = req.headers.get("origin");
  if (origen && origen !== url.origin) return json({ error: "Origen no permitido." }, 403);

  // Bloqueo por intentos fallidos, por origen de red (la IP se guarda solo como huella).
  const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "local";
  const huellaIp = (await hmac(clave, "ip:" + ip)).slice(0, 16);
  const kFallidos = `intentos/${amb}/${hoy}/${huellaIp}`;
  const fallidosOrigen = (await store.get(kFallidos, { type: "json" })) || { n: 0 };
  if (fallidosOrigen.n >= MAX_FALLIDOS_ORIGEN) return json({ error: "Demasiados intentos fallidos desde esta conexión. Vuelve a intentar mañana o avisa a quien coordina." }, 429);
  async function fallo(motivo) {
    fallidosOrigen.n++;
    await store.setJSON(kFallidos, fallidosOrigen);
    const kTotal = `intentos-total/${amb}/${hoy}`;
    const total = ((await store.get(kTotal, { type: "json", consistency: "strong" })) || { n: 0 }).n + 1;
    await store.setJSON(kTotal, { n: total });
    if (total >= AVISO_FALLIDOS) await alertar(vigia, req, "caja-intentos", `${total} intentos fallidos de entrar a la Caja hoy (último: ${motivo}, desde ${equipo(req)}). Si no fueron ustedes, cambien CLAVE_CAJA en Netlify: eso cierra todas las sesiones.`);
    return json({ error: motivo }, 401);
  }

  // Entrar: la clave se cambia por una sesión de 30 días para este equipo.
  if (req.method === "POST" && url.searchParams.get("accion") === "entrar") {
    let datos; try { datos = await leerJson(req, 2000); } catch (e) { return json({ error: "Datos inválidos." }, 400); }
    if (!igual(String(datos.clave || ""), clave)) return fallo("Clave incorrecta.");
    if (typeof datos.dispositivo !== "string" || !/^[a-z0-9]{16,32}$/.test(datos.dispositivo)) return json({ error: "Equipo inválido." }, 400);
    const kDisp = `dispositivos/${amb}/${datos.dispositivo}`;
    const conocido = await store.get(kDisp, { type: "json" });
    await store.setJSON(kDisp, { primera: conocido ? conocido.primera : new Date().toISOString(), ultima: new Date().toISOString(), equipo: equipo(req) });
    if (!conocido) await alertar(vigia, req, `caja-equipo-${datos.dispositivo.slice(0, 8)}`, `Un equipo nuevo entró a la Caja: ${equipo(req)}. Si no fueron ustedes, cambien CLAVE_CAJA en Netlify de inmediato (cierra todas las sesiones).`);
    await auditar(store, amb, "entrar", datos.dispositivo, equipo(req));
    return json({ ok: true, sesion: await crearSesion(clave, datos.dispositivo), dias: SESION_DIAS });
  }

  const token = req.headers.get("x-sesion") || "";
  const sesion = token ? await leerSesion(clave, token) : null;
  // Una sesión vencida (o la clave cambiada en Netlify) no cuenta como ataque; una firma falsa sí.
  if (!token) return json({ error: "Escribe la clave para entrar." }, 401);
  if (sesion && sesion.vencida) return json({ error: "La sesión venció. Vuelve a escribir la clave." }, 401);
  if (!sesion) return fallo("La sesión no es válida. Vuelve a escribir la clave.");
  const disp = sesion.d;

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
    if (accion === "exportar") {
      await auditar(store, amb, "exportar", disp, `${desde} a ${hasta}`);
      await alertar(vigia, req, "caja-descarga", `Se descargaron las ventas del ${desde} al ${hasta} desde la Caja (${equipo(req)}). Si no fueron ustedes, cambien CLAVE_CAJA en Netlify.`);
      return json({ ambiente: amb, ventas, contadores });
    }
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
    v.dispositivo = disp;
    const k = `venta/${amb}/${v.fecha}/${v.id}`;
    if (await store.get(k, { type: "json" })) return json({ ok: true, id: v.id, total: totalVenta(v), repetida: true });
    await store.setJSON(k, v);
    await auditar(store, amb, "venta", disp, `${v.id} ${totalVenta(v)}`);
    return json({ ok: true, id: v.id, total: totalVenta(v) });
  }

  if (datos.accion === "borrar") {
    if (!idVenta(datos.id) || !fechaValida(datos.fecha)) return json({ error: "Datos inválidos." }, 400);
    // No se borra de verdad: pasa a la papelera, para poder recuperarla si alguien borra sin permiso.
    const k = `venta/${amb}/${datos.fecha}/${datos.id}`;
    const v = await store.get(k, { type: "json" });
    if (!v) return json({ error: "Esa venta no existe." }, 404);
    await store.setJSON(`papelera/${amb}/${datos.fecha}/${datos.id}`, { ...v, borrada: new Date().toISOString(), borrada_por: disp });
    await store.delete(k);
    await auditar(store, amb, "borrar", disp, datos.id);
    const kB = `borrados/${amb}/${hoy}`;
    const n = (((await store.get(kB, { type: "json", consistency: "strong" })) || { n: 0 }).n) + 1;
    await store.setJSON(kB, { n });
    if (n >= AVISO_BORRADOS) await alertar(vigia, req, "caja-borrados", `Hoy se borraron ${n} ventas en la Caja (${equipo(req)}). Están en la papelera y se pueden recuperar. Si no fueron ustedes, cambien CLAVE_CAJA en Netlify.`);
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
    await auditar(store, amb, "precio", disp, `${datos.producto} ${datos.precio}`);
    return json({ ok: true, precios });
  }

  return json({ error: "Acción desconocida." }, 400);
};

export const config = { path: "/api/caja" };
