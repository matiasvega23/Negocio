// Caja de la tienda (/caja): la dueña anota cada venta desde el celular.
// Guarda ventas, contadores del día (personas que se fueron sin ser atendidas y WhatsApp sin responder)
// precios de lista, inventario y notas de la familia. NO guarda nombres, teléfonos ni datos de clientas.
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
const MEDIOS = ["efectivo", "debito", "credito", "transferencia", "fiado", "otro"];
const DESCUENTOS = ["ninguno", "bienvenida", "otro"];
const CONTADORES = ["se_fueron", "wsp_sin_responder"];
const fechaValida = f => typeof f === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f) && !isNaN(Date.parse(f + "T12:00:00Z"));
const idVenta = s => typeof s === "string" && /^[a-z0-9]{8,24}$/.test(s);
const idProducto = s => s === null || s === "" || (typeof s === "string" && /^[a-z0-9-]{1,48}$/.test(s));
const entero = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
// Texto corto sin números largos, correos ni enlaces: así no se cuelan teléfonos, RUT ni datos de clientas.
// Tallas: solo letras, números y / ( ) . - (así "L/XL" o "Única (39 a 46)" no se pierden).
const textoTalla = s => String(s || "").replace(/[^\p{L}\p{N} ()\/.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
// Notas: se permiten fechas (15/12) y montos (1.500.000), pero se borran correos, enlaces, RUT y teléfonos.
const textoNota = (s, max) => String(s || "").replace(/\S+@\S+/g, "").replace(/(https?:\/\/|www\.)\S+/gi, "").replace(/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, "").replace(/\+?\d[\d -]{7,}\d/g, "").replace(/[<>]/g, "")
  .split("\n").map(l => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
const TIPOS_NOTA = ["recordar", "comprar", "falta", "nota"];
const idNota = s => typeof s === "string" && /^[a-z0-9]{8,24}$/.test(s);
const texto = (s, max) => String(s || "").replace(/\S*[@\\/]\S*/g, "").replace(/\+?\d[\d .-]{6,}\d/g, "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

const SESION_DIAS = 30, MAX_FALLIDOS_ORIGEN = 8, AVISO_FALLIDOS = 5, AVISO_BORRADOS = 5, AVISO_AJUSTE = 15;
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
  if (v.medio === "fiado") {
    const f = v.fiado || {};
    if (!(idCliente(f.cliente) || texto(f.nombre, 40))) return "Falta la clienta del fiado.";
    if (f.abono != null && !entero(f.abono, 0, 5000000)) return "Abono inválido.";
  }
  const bruto = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0);
  if (v.descuento > bruto) return "El descuento no puede ser mayor que el total de las prendas.";
  return null;
}

function limpiarVenta(v) {
  return {
    id: v.id, fecha: v.fecha, hora: v.hora, canal: v.canal, medio: v.medio,
    items: v.items.map(it => ({ producto: it.producto || null, descripcion: texto(it.descripcion, 80), talla: textoTalla(it.talla), cantidad: it.cantidad, precio: it.precio })),
    descuento_tipo: v.descuento_tipo, descuento: v.descuento, envio: v.envio,
    envoltorio: !!v.envoltorio, boleta: !!v.boleta, nota: texto(v.nota, 140),
    ...(v.medio === "fiado" ? { fiado: { cliente: idCliente(v.fiado.cliente) ? v.fiado.cliente : null, nombre: texto(v.fiado.nombre, 40), abono: v.fiado.abono || 0 } } : {})
  };
}

const totalVenta = v => v.items.reduce((s, it) => s + it.cantidad * it.precio, 0) - v.descuento;

// ---------- Fiados (cuentas por cobrar) ----------
// Un documento con las clientas que deben: solo nombre o apodo y una nota corta (sin teléfono, RUT ni dirección).
// Cada cuenta es una lista de movimientos: "cargo" (lo que se llevó fiado) y "abono" (lo que fue pagando). Saldo = cargos − abonos.
const idCliente = s => typeof s === "string" && /^[a-z0-9]{8,24}$/.test(s);
const normNombre = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
async function leerFiados(store, amb) { return (await store.get(`fiados/${amb}`, { type: "json", consistency: "strong" })) || {}; }
function saldoCuenta(c) { return (c.movimientos || []).reduce((s, m) => s + (m.tipo === "cargo" ? m.monto : -m.monto), 0); }
function resumenCuenta(c, hoy) {
  const cargado = c.movimientos.filter(m => m.tipo === "cargo").reduce((s, m) => s + m.monto, 0);
  const abonado = c.movimientos.filter(m => m.tipo === "abono").reduce((s, m) => s + m.monto, 0);
  const saldo = cargado - abonado;
  // Antigüedad: días desde el cargo más antiguo que todavía no se termina de pagar (los abonos pagan primero lo más antiguo).
  let pagado = abonado, desde = null;
  for (const m of c.movimientos.filter(m => m.tipo === "cargo").sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    if (pagado >= m.monto) { pagado -= m.monto; continue; }
    desde = m.fecha; break;
  }
  const ultAbono = c.movimientos.filter(m => m.tipo === "abono").map(m => m.fecha).sort().pop() || null;
  const dias = desde ? Math.round((Date.parse(hoy + "T12:00:00Z") - Date.parse(desde + "T12:00:00Z")) / 864e5) : 0;
  return { id: c.id, nombre: c.nombre, nota: c.nota, creada: c.creada, cargado, abonado, saldo, desde, dias, ultimo_abono: ultAbono, movimientos: c.movimientos.slice().sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora)) };
}
async function fiadoPorVenta(store, amb, v, disp) {
  const fiados = await leerFiados(store, amb);
  let c = v.fiado.cliente && fiados[v.fiado.cliente];
  if (!c && v.fiado.nombre) c = Object.values(fiados).find(x => normNombre(x.nombre) === normNombre(v.fiado.nombre));
  if (!c) {
    if (Object.keys(fiados).length >= 300) return null;
    const id = azar(10).toLowerCase().replace(/[^a-z0-9]/g, "").padEnd(12, "0").slice(0, 16);
    c = fiados[id] = { id, nombre: v.fiado.nombre || "Sin nombre", nota: "", creada: new Date().toISOString(), movimientos: [] };
  }
  if (c.movimientos.some(m => m.venta === v.id)) return c.id;
  const total = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0) - v.descuento + v.envio;
  const resumen = v.items.map(it => `${it.cantidad} ${it.descripcion}${it.talla ? " " + it.talla : ""}`).join(", ").slice(0, 80);
  c.movimientos.push({ id: `v${v.id}`.slice(0, 24), tipo: "cargo", monto: total, fecha: v.fecha, hora: v.hora, detalle: resumen, venta: v.id, dispositivo: disp });
  if (v.fiado.abono > 0) c.movimientos.push({ id: `a${v.id}`.slice(0, 24), tipo: "abono", monto: Math.min(v.fiado.abono, total), fecha: v.fecha, hora: v.hora, detalle: "Pagó al llevarse la ropa", venta: v.id, dispositivo: disp });
  await store.setJSON(`fiados/${amb}`, fiados);
  return c.id;
}

// ---------- Inventario ----------
// Un solo documento por ambiente con el stock de cada prenda y talla; cada cambio queda como movimiento.
// El stock es una foto: se ajusta con conteos reales, y las ventas lo descuentan solas si la prenda y talla están registradas.
const slug = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const claveInv = (producto, descripcion, talla) => `${producto || "x-" + slug(descripcion)}|${slug(talla) || "-"}`;
const claveValida = s => typeof s === "string" && /^[a-z0-9-]{1,48}\|[a-z0-9-]{1,40}$/.test(s);
async function leerInv(store, amb) { return (await store.get(`inventario/${amb}`, { type: "json", consistency: "strong" })) || {}; }
async function registrarMov(store, amb, mov) {
  const { fecha, hora } = ahoraChile();
  await store.setJSON(`movimiento/${amb}/${fecha}/${Date.now()}-${azar(3)}`, { ...mov, fecha, hora });
}
async function movimientosEntre(store, amb, desde, hasta) {
  const lista = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    for await (const pagina of store.list({ prefix: `movimiento/${amb}/${f}/`, paginate: true })) {
      for (const b of pagina.blobs) { const m = await store.get(b.key, { type: "json" }); if (m) lista.push(m); }
    }
  }
  return lista.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
}
// Descuenta (signo -1) o devuelve (signo +1) el stock de las prendas registradas de una venta.
async function stockPorVenta(store, amb, v, signo, disp) {
  const inv = await leerInv(store, amb);
  const avisos = [];
  let cambio = false;
  for (const it of v.items) {
    const c = claveInv(it.producto, it.descripcion, it.talla);
    if (!inv[c]) continue;
    inv[c].stock += signo * it.cantidad;
    inv[c].actualizado = new Date().toISOString();
    cambio = true;
    await registrarMov(store, amb, { tipo: signo < 0 ? "venta" : "devolucion", clave: c, cantidad: signo * it.cantidad, venta: v.id, dispositivo: disp });
    if (signo < 0 && inv[c].stock < 0) avisos.push(`${inv[c].descripcion}${inv[c].talla ? " talla " + inv[c].talla : ""}: el stock quedó en ${inv[c].stock}. Revisa el conteo.`);
    else if (signo < 0 && inv[c].minimo && inv[c].stock <= inv[c].minimo) avisos.push(`${inv[c].descripcion}${inv[c].talla ? " talla " + inv[c].talla : ""}: quedan ${inv[c].stock}. Conviene reponer.`);
  }
  if (cambio) await store.setJSON(`inventario/${amb}`, inv);
  return avisos;
}
function analizarInventario(inv, ventas30, precios) {
  const vendidas = {};
  for (const v of ventas30) for (const it of v.items) { const c = claveInv(it.producto, it.descripcion, it.talla); vendidas[c] = (vendidas[c] || 0) + it.cantidad; }
  const filas = Object.entries(inv).map(([clave, x]) => {
    const precio = x.producto && precios[x.producto] ? precios[x.producto].precio : null;
    const v30 = vendidas[clave] || 0;
    return { clave, ...x, precio, vendidas_30: v30, cobertura_dias: v30 ? Math.round(Math.max(0, x.stock) / (v30 / 30)) : null, valor_costo: x.costo ? Math.max(0, x.stock) * x.costo : 0, margen_pct: precio && x.costo ? Math.round(100 * (precio - x.costo) / precio) : null };
  });
  // Clasificación ABC por la plata invertida (Gitman): A suma hasta el 80%, B hasta el 95%, C el resto.
  const total = filas.reduce((s, f) => s + f.valor_costo, 0);
  let acum = 0;
  for (const f of filas.slice().sort((a, b) => b.valor_costo - a.valor_costo)) {
    if (!f.valor_costo) { f.abc = null; continue; }
    acum += f.valor_costo; const pct = acum / total;
    f.abc = pct <= 0.8 || acum === f.valor_costo ? "A" : pct <= 0.95 ? "B" : "C";
  }
  const resumen = {
    prendas: filas.length,
    unidades: filas.reduce((s, f) => s + Math.max(0, f.stock), 0),
    valor_costo: total,
    valor_precio: filas.reduce((s, f) => s + (f.precio ? Math.max(0, f.stock) * f.precio : 0), 0),
    bajo_minimo: filas.filter(f => f.minimo && f.stock <= f.minimo).length,
    negativos: filas.filter(f => f.stock < 0).length,
    sin_costo: filas.filter(f => !f.costo).length,
    sin_movimiento_30: filas.filter(f => f.stock > 0 && !f.vendidas_30).length,
    margen_bajo: filas.filter(f => f.margen_pct !== null && f.margen_pct < 25).length
  };
  return { filas: filas.sort((a, b) => a.descripcion.localeCompare(b.descripcion) || a.talla.localeCompare(b.talla)), resumen };
}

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

export default async (req, context) => {
  const clave = (globalThis.Netlify && (Netlify.env.get("CLAVE_CAJA") || Netlify.env.get("CLAVE_PANEL"))) || process.env.CLAVE_CAJA || process.env.CLAVE_PANEL || "";
  if (clave.length < 10) return json({ error: "La caja todavía no tiene clave. Créala en Netlify: Project configuration > Environment variables > CLAVE_CAJA (mínimo 10 caracteres)." }, 503);
  // Los datos de la tienda son uno solo: la dirección de prueba y el sitio real leen y escriben lo mismo,
  // así lo que la dueña anota no se pierde cuando la app pasa al sitio real. Las pruebas se hacen en el computador ("local").
  const amb = ambiente(req) === "prueba" ? "prod" : ambiente(req);
  const despliegue = (context && context.deploy && context.deploy.id) || "local";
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
    // Sincronía: el celular pregunta cada tanto si algo cambió (otra persona anotó algo) o si hay una versión nueva publicada.
    if (accion === "cambios") return json({ t: ((await store.get(`cambios/${amb}`, { type: "json", consistency: "strong" })) || { t: 0 }).t, despliegue });
    if (accion === "ajustes") {
      const a = (await store.get(`ajustes/${amb}`, { type: "json" })) || {};
      const nombre = a.nombre != null ? a.nombre : texto((globalThis.Netlify && Netlify.env.get("NOMBRE_SALUDO")) || process.env.NOMBRE_SALUDO || "", 30);
      return json({ nombre, despliegue });
    }
    if (accion === "precios") return json({ precios: (await store.get(`precios/${amb}`, { type: "json" })) || {} });
    if (accion === "fiados") {
      const fiados = await leerFiados(store, amb);
      if (url.searchParams.get("exportar") === "1") {
        await auditar(store, amb, "exportar_fiados", disp, "");
        await alertar(vigia, req, "caja-descarga-fiados", `Se descargó la planilla de fiados (nombres y saldos de clientas) desde la Caja (${equipo(req)}). Si no fueron ustedes, cambien CLAVE_CAJA en Netlify.`);
      }
      return json({ clientas: Object.values(fiados).map(c => resumenCuenta(c, hoy)) });
    }
    if (accion === "notas") return json({ notas: Object.values((await store.get(`notas/${amb}`, { type: "json", consistency: "strong" })) || {}) });
    if (accion === "inventario") {
      const inv = await leerInv(store, amb);
      const ventas30 = await ventasEntre(store, amb, sumarDias(hoy, -29), hoy);
      const precios = (await store.get(`precios/${amb}`, { type: "json" })) || {};
      return json({ ambiente: amb, ...analizarInventario(inv, ventas30, precios) });
    }
    let desde = url.searchParams.get("desde") || hoy, hasta = url.searchParams.get("hasta") || desde;
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) return json({ error: "Fechas inválidas." }, 400);
    if ((Date.parse(hasta) - Date.parse(desde)) / 864e5 > 92) return json({ error: "El período máximo es de 3 meses." }, 400);
    const ventas = await ventasEntre(store, amb, desde, hasta);
    const contadores = await contadoresEntre(store, amb, desde, hasta);
    if (accion === "dia") return json({ ambiente: amb, fecha: desde, ventas, contador: contadores[desde] || { se_fueron: 0, wsp_sin_responder: 0 }, resumen: resumir(ventas, contadores, desde, hasta) });
    if (accion === "resumen") return json({ ambiente: amb, resumen: resumir(ventas, contadores, desde, hasta) });
    if (accion === "movimientos") return json({ ambiente: amb, movimientos: await movimientosEntre(store, amb, desde, hasta) });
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
  const marcarCambio = () => store.setJSON(`cambios/${amb}`, { t: Date.now() });

  if (datos.accion === "diagnostico") {
    // Registro técnico de fallas del celular (sin datos de clientas), máximo 100 por día.
    const TIPOS_DIAG = ["error", "salida_con_formulario"];
    if (!TIPOS_DIAG.includes(datos.tipo)) return json({ error: "Tipo inválido." }, 400);
    const kn = `diagnostico-n/${amb}/${hoy}`;
    const n = ((await store.get(kn, { type: "json" })) || { n: 0 }).n;
    if (n >= 100) return json({ ok: true, omitido: true });
    await store.setJSON(kn, { n: n + 1 });
    await store.setJSON(`diagnostico/${amb}/${hoy}/${Date.now()}-${azar(3)}`, { tipo: datos.tipo, vista: texto(datos.vista, 20), hoja: texto(datos.hoja, 40), detalle: texto(datos.detalle, 200), version: texto(datos.version, 40), equipo: equipo(req), dispositivo: disp, hora: ahoraChile().hora });
    return json({ ok: true });
  }

  if (datos.accion === "ajustes") {
    // Nombre para el saludo de la app (queda en el servidor, no en el código público).
    const nombre = texto(datos.nombre, 30);
    await store.setJSON(`ajustes/${amb}`, { nombre, cambiado: new Date().toISOString() });
    await auditar(store, amb, "ajustes", disp, "nombre del saludo");
    await marcarCambio(); return json({ ok: true, nombre });
  }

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
    const avisos = await stockPorVenta(store, amb, v, -1, disp);
    if (v.medio === "fiado") {
      const cid = await fiadoPorVenta(store, amb, v, disp);
      if (!cid) avisos.push("No se pudo anotar el fiado: se llegó al máximo de 300 clientas. Revisa Fiados.");
      else { v.fiado.cliente = cid; await store.setJSON(k, v); }
    }
    await marcarCambio(); return json({ ok: true, id: v.id, total: totalVenta(v), avisos });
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
    await stockPorVenta(store, amb, v, +1, disp);
    if (v.medio === "fiado") {
      const fiados = await leerFiados(store, amb);
      for (const c of Object.values(fiados)) {
        const quitados = c.movimientos.filter(m => m.venta === v.id);
        if (quitados.length) { c.movimientos = c.movimientos.filter(m => m.venta !== v.id); await store.setJSON(`papelera/${amb}/fiados/${Date.now()}-${c.id}`, { cliente: c.id, nombre: c.nombre, movimientos: quitados, motivo: "venta borrada" }); }
      }
      await store.setJSON(`fiados/${amb}`, fiados);
    }
    const kB = `borrados/${amb}/${hoy}`;
    const n = (((await store.get(kB, { type: "json", consistency: "strong" })) || { n: 0 }).n) + 1;
    await store.setJSON(kB, { n });
    if (n >= AVISO_BORRADOS) await alertar(vigia, req, "caja-borrados", `Hoy se borraron ${n} ventas en la Caja (${equipo(req)}). Están en la papelera y se pueden recuperar. Si no fueron ustedes, cambien CLAVE_CAJA en Netlify.`);
    await marcarCambio(); return json({ ok: true });
  }

  if (datos.accion === "contador") {
    const f = datos.fecha || hoy;
    if (!fechaValida(f) || !CONTADORES.includes(datos.campo) || ![1, -1].includes(datos.cambio)) return json({ error: "Datos inválidos." }, 400);
    const k = `contador/${amb}/${f}`;
    const c = (await store.get(k, { type: "json", consistency: "strong" })) || { se_fueron: 0, wsp_sin_responder: 0 };
    c[datos.campo] = Math.max(0, (c[datos.campo] || 0) + datos.cambio);
    await store.setJSON(k, c);
    await marcarCambio(); return json({ ok: true, contador: c });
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
    await marcarCambio(); return json({ ok: true, precios });
  }

  if (datos.accion === "entrada") {
    // Llegó mercadería: suma stock y recalcula el costo promedio ponderado.
    const desc = texto(datos.descripcion, 80), talla = textoTalla(datos.talla);
    if (!idProducto(datos.producto) || !desc) return json({ error: "Falta la prenda." }, 400);
    if (!entero(datos.cantidad, 1, 10000)) return json({ error: "Cantidad inválida (1 a 10.000)." }, 400);
    if (datos.costo != null && !entero(datos.costo, 0, 5000000)) return json({ error: "Costo inválido." }, 400);
    if (datos.minimo != null && !entero(datos.minimo, 0, 10000)) return json({ error: "Mínimo inválido." }, 400);
    const inv = await leerInv(store, amb);
    if (Object.keys(inv).length >= 3000) return json({ error: "El inventario llegó al máximo de 3.000 prendas y tallas." }, 400);
    const c = claveInv(datos.producto, desc, talla);
    const x = inv[c] || { producto: datos.producto || null, descripcion: desc, talla, stock: 0, costo: null, minimo: 0, creado: new Date().toISOString() };
    if (datos.costo) { const base = Math.max(0, x.stock); x.costo = x.costo && base ? Math.round((x.costo * base + datos.costo * datos.cantidad) / (base + datos.cantidad)) : datos.costo; }
    x.stock += datos.cantidad;
    if (datos.minimo != null) x.minimo = datos.minimo;
    x.actualizado = new Date().toISOString();
    inv[c] = x;
    await store.setJSON(`inventario/${amb}`, inv);
    await registrarMov(store, amb, { tipo: "entrada", clave: c, cantidad: datos.cantidad, costo: datos.costo || null, proveedor: texto(datos.proveedor, 40), nota: texto(datos.nota, 100), dispositivo: disp });
    await auditar(store, amb, "entrada", disp, `${c} +${datos.cantidad}`);
    await marcarCambio(); return json({ ok: true, clave: c, item: x });
  }

  if (datos.accion === "ajuste") {
    // Conteo real: deja el stock en lo contado y registra la diferencia (merma, error o pérdida).
    if (!claveValida(datos.clave)) return json({ error: "Prenda inválida." }, 400);
    const inv = await leerInv(store, amb);
    const x = inv[datos.clave];
    if (!x) return json({ error: "Esa prenda no está en el inventario." }, 404);
    if (datos.stock != null && !entero(datos.stock, 0, 10000)) return json({ error: "Conteo inválido." }, 400);
    if (datos.minimo != null && !entero(datos.minimo, 0, 10000)) return json({ error: "Mínimo inválido." }, 400);
    if (datos.costo != null && !entero(datos.costo, 0, 5000000)) return json({ error: "Costo inválido." }, 400);
    const antes = x.stock;
    if (datos.stock != null) x.stock = datos.stock;
    if (datos.minimo != null) x.minimo = datos.minimo;
    if (datos.costo != null) x.costo = datos.costo || null;
    x.actualizado = new Date().toISOString();
    await store.setJSON(`inventario/${amb}`, inv);
    if (datos.stock != null && datos.stock !== antes) await registrarMov(store, amb, { tipo: "ajuste", clave: datos.clave, cantidad: datos.stock - antes, nota: texto(datos.nota, 100), dispositivo: disp });
    await auditar(store, amb, "ajuste", disp, `${datos.clave} ${antes}->${x.stock}`);
    if (datos.stock != null && Math.abs(datos.stock - antes) >= AVISO_AJUSTE) await alertar(vigia, req, "caja-ajuste", `En la Caja se ajustó el stock de "${x.descripcion}" de ${antes} a ${x.stock} unidades (${equipo(req)}). Si no fueron ustedes, revisen el inventario y cambien CLAVE_CAJA en Netlify.`);
    await marcarCambio(); return json({ ok: true, item: x });
  }

  if (datos.accion === "quitar_inventario") {
    if (!claveValida(datos.clave)) return json({ error: "Prenda inválida." }, 400);
    const inv = await leerInv(store, amb);
    if (!inv[datos.clave]) return json({ error: "Esa prenda no está en el inventario." }, 404);
    await store.setJSON(`papelera/${amb}/inventario/${Date.now()}`, { clave: datos.clave, ...inv[datos.clave], quitada_por: disp });
    delete inv[datos.clave];
    await store.setJSON(`inventario/${amb}`, inv);
    await auditar(store, amb, "quitar_inventario", disp, datos.clave);
    await marcarCambio(); return json({ ok: true });
  }

  if (datos.accion === "fiado_cliente") {
    // Crear o renombrar una clienta con cuenta (solo nombre o apodo y una nota corta).
    const nombre = texto(datos.nombre, 40), nota = texto(datos.nota, 100);
    if (!nombre) return json({ error: "Escribe el nombre o un apodo de la clienta (sin teléfonos ni RUT)." }, 400);
    const fiados = await leerFiados(store, amb);
    let c = idCliente(datos.id) && fiados[datos.id];
    if (!c) {
      const igual = Object.values(fiados).find(x => normNombre(x.nombre) === normNombre(nombre));
      if (igual) return json({ error: `Ya existe una cuenta con el nombre "${igual.nombre}". Usa esa o agrega un apellido o apodo distinto.`, id: igual.id }, 409);
      if (Object.keys(fiados).length >= 300) return json({ error: "Se llegó al máximo de 300 clientas." }, 400);
      if (!idCliente(datos.id)) return json({ error: "Identificador inválido." }, 400);
      c = fiados[datos.id] = { id: datos.id, nombre, nota, creada: new Date().toISOString(), movimientos: [] };
    } else { c.nombre = nombre; c.nota = nota; }
    await store.setJSON(`fiados/${amb}`, fiados);
    await auditar(store, amb, "fiado_cliente", disp, c.id);
    await marcarCambio(); return json({ ok: true, clienta: resumenCuenta(c, hoy) });
  }

  if (datos.accion === "fiado_mov") {
    // Agregar una deuda (cargo) o un pago (abono). Idempotente por el id del movimiento.
    const m = datos.mov || {};
    if (!idCliente(datos.cliente) || !idNota(m.id) || !["cargo", "abono"].includes(m.tipo)) return json({ error: "Datos inválidos." }, 400);
    if (!entero(m.monto, 1, 5000000)) return json({ error: "Monto inválido." }, 400);
    if (!fechaValida(m.fecha) || m.fecha > hoy) return json({ error: "Fecha inválida." }, 400);
    const fiados = await leerFiados(store, amb);
    const c = fiados[datos.cliente];
    if (!c) return json({ error: "Esa clienta no existe." }, 404);
    if (c.movimientos.length >= 500) return json({ error: "Esta cuenta tiene demasiados movimientos." }, 400);
    if (!c.movimientos.some(x => x.id === m.id)) {
      c.movimientos.push({ id: m.id, tipo: m.tipo, monto: m.monto, fecha: m.fecha, hora: ahoraChile().hora, detalle: texto(m.detalle, 80), dispositivo: disp });
      await store.setJSON(`fiados/${amb}`, fiados);
      await auditar(store, amb, "fiado_" + m.tipo, disp, `${c.id} ${m.monto}`);
    }
    await marcarCambio(); return json({ ok: true, clienta: resumenCuenta(c, hoy) });
  }

  if (datos.accion === "fiado_borrar_mov") {
    if (!idCliente(datos.cliente) || typeof datos.mov !== "string" || !/^[a-z0-9]{2,24}$/.test(datos.mov)) return json({ error: "Datos inválidos." }, 400);
    const fiados = await leerFiados(store, amb);
    const c = fiados[datos.cliente];
    const m = c && c.movimientos.find(x => x.id === datos.mov);
    if (!m) return json({ error: "Ese movimiento no existe." }, 404);
    if (m.venta) return json({ error: "Este cargo viene de una venta: para quitarlo, borra la venta en Inicio." }, 400);
    c.movimientos = c.movimientos.filter(x => x.id !== datos.mov);
    await store.setJSON(`papelera/${amb}/fiados/${Date.now()}-${c.id}`, { cliente: c.id, nombre: c.nombre, movimientos: [m], borrado_por: disp });
    await store.setJSON(`fiados/${amb}`, fiados);
    await auditar(store, amb, "fiado_borrar_mov", disp, `${c.id} ${m.tipo} ${m.monto}`);
    await marcarCambio(); return json({ ok: true, clienta: resumenCuenta(c, hoy) });
  }

  if (datos.accion === "fiado_borrar_cliente") {
    // Solo se quita una cuenta que ya no debe nada (queda respaldo en la papelera).
    if (!idCliente(datos.cliente)) return json({ error: "Datos inválidos." }, 400);
    const fiados = await leerFiados(store, amb);
    const c = fiados[datos.cliente];
    if (!c) return json({ error: "Esa clienta no existe." }, 404);
    if (saldoCuenta(c) !== 0) return json({ error: "Solo se puede quitar una cuenta saldada (que no deba nada)." }, 400);
    await store.setJSON(`papelera/${amb}/fiados/${Date.now()}-${c.id}`, { ...c, quitada_por: disp });
    delete fiados[c.id];
    await store.setJSON(`fiados/${amb}`, fiados);
    await auditar(store, amb, "fiado_borrar_cliente", disp, c.id);
    await marcarCambio(); return json({ ok: true });
  }

  if (datos.accion === "nota") {
    // Crear o editar una nota (recordatorio, idea de compra, producto que falta o nota libre). Las ve toda la familia.
    const n = datos.nota || {};
    if (!idNota(n.id) || !TIPOS_NOTA.includes(n.tipo)) return json({ error: "Nota inválida." }, 400);
    const textoN = textoNota(n.texto, 400);
    const prenda = n.prenda && typeof n.prenda === "object" ? { producto: idProducto(n.prenda.producto) ? n.prenda.producto || null : null, descripcion: texto(n.prenda.descripcion, 80), talla: textoTalla(n.prenda.talla) } : null;
    if (!textoN && !(prenda && prenda.descripcion)) return json({ error: "La nota está vacía (o solo tenía datos personales, que no se guardan)." }, 400);
    if (n.cantidad != null && !entero(n.cantidad, 1, 10000)) return json({ error: "Cantidad inválida." }, 400);
    if (n.aviso != null && n.aviso !== "" && !fechaValida(n.aviso)) return json({ error: "Fecha de aviso inválida." }, 400);
    const k = `notas/${amb}`;
    const notas = (await store.get(k, { type: "json", consistency: "strong" })) || {};
    const antes = notas[n.id];
    if (!antes && Object.keys(notas).length >= 500) return json({ error: "Hay 500 notas: borra las que ya no sirvan." }, 400);
    const ahora = new Date().toISOString();
    notas[n.id] = { id: n.id, tipo: n.tipo, texto: textoN, prenda: prenda && prenda.descripcion ? prenda : null, cantidad: n.cantidad || null, aviso: n.aviso || null,
      hecha: !!n.hecha, fijada: !!n.fijada, creada: antes ? antes.creada : ahora, actualizada: ahora, hecha_el: n.hecha ? (antes && antes.hecha_el) || hoy : null };
    await store.setJSON(k, notas);
    await auditar(store, amb, antes ? "editar_nota" : "nota", disp, `${n.tipo} ${n.id}`);
    await marcarCambio(); return json({ ok: true, nota: notas[n.id] });
  }

  if (datos.accion === "borrar_nota") {
    if (!idNota(datos.id)) return json({ error: "Nota inválida." }, 400);
    const k = `notas/${amb}`;
    const notas = (await store.get(k, { type: "json", consistency: "strong" })) || {};
    if (!notas[datos.id]) return json({ error: "Esa nota no existe." }, 404);
    await store.setJSON(`papelera/${amb}/notas/${Date.now()}-${datos.id}`, { ...notas[datos.id], borrada_por: disp });
    delete notas[datos.id];
    await store.setJSON(k, notas);
    await auditar(store, amb, "borrar_nota", disp, datos.id);
    await marcarCambio(); return json({ ok: true });
  }

  return json({ error: "Acción desconocida." }, 400);
};

export const config = { path: "/api/caja" };
