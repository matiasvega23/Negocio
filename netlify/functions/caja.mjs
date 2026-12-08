// Caja de la tienda (/caja): la dueña anota cada venta desde el celular.
// Guarda ventas, contadores del día (personas que se fueron sin ser atendidas y WhatsApp sin responder)
// precios de lista, inventario, notas de la familia y Fiados (cuentas de clientas que pagan después).
// De las clientas solo guarda el nombre o apodo (en Fiados y en Clientas) y, en Clientas, tallas, gustos y encargos:
// nunca teléfonos, RUT, correos ni direcciones. Desde la versión 3.8 también ordena la tienda (proveedores, compras, gastos y resultado).
// Pide la clave CLAVE_CAJA (o, si no existe, CLAVE_PANEL), que la familia crea en Netlify.
// Al cambiar la clave hay que volver a publicar: Netlify entrega a las funciones las variables vigentes al publicarse.
// El cambio cierra todas las sesiones (están firmadas con la clave) y cada celular debe escribir la clave nueva una vez:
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
// - Clave opcional CLAVE_AYUDANTE (mínimo 10 caracteres, distinta de CLAVE_CAJA): quien entra con ella puede vender,
//   anotar mercadería, notas y abonos, pero no borrar, corregir stock, cambiar precios o ajustes ni descargar datos.
// - Inventario, fiados, notas, precios y ajustes llevan número de versión: dos celulares guardando a la vez no se pisan.
// - Todo dato que llega se valida (tipos, rangos, tamaño) y los textos se limpian de teléfonos, correos y enlaces.
import { getStore } from "@netlify/blobs";
import { ambiente, json, leerJson, ahoraChile, sumarDias, alertar, azar } from "../lib/comun.mjs";

const CANALES = ["tienda", "whatsapp", "pagina", "instagram", "facebook", "otro"];
const MEDIOS = ["efectivo", "debito", "credito", "transferencia", "fiado", "otro"];
const MEDIOS_ABONO = ["efectivo", "debito", "credito", "transferencia", "otro"];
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
async function crearSesion(clave, dispositivo, rol = "duena") {
  const datos = b64u(new TextEncoder().encode(JSON.stringify({ d: dispositivo, r: rol, exp: Date.now() + SESION_DIAS * 864e5 })));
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
    ...(v.medio === "fiado" ? { fiado: { cliente: idCliente(v.fiado.cliente) ? v.fiado.cliente : null, nombre: texto(v.fiado.nombre, 40), abono: v.fiado.abono || 0, ...(MEDIOS_ABONO.includes(v.fiado.abono_medio) ? { abono_medio: v.fiado.abono_medio } : {}) } } : {}),
    // Clienta (opcional, versión 3.8): solo nombre o apodo, para el historial de Clientas. En un fiado es la misma del fiado.
    ...(v.medio === "fiado" && texto(v.fiado.nombre, 40) ? { clienta: { id: null, nombre: texto(v.fiado.nombre, 40) } }
      : v.clienta && texto(v.clienta.nombre, 40) ? { clienta: { id: idCliente(v.clienta.id) ? v.clienta.id : null, nombre: texto(v.clienta.nombre, 40) } } : {})
  };
}

const totalVenta = v => v.items.reduce((s, it) => s + it.cantidad * it.precio, 0) - v.descuento;

// ---------- Documentos con control de versión ----------
// Inventario, fiados, notas, precios, ajustes, contadores y ventas del día son documentos que se reescriben completos.
// Para que dos celulares guardando al mismo tiempo no se pisen: cada documento lleva un número de versión; antes de
// escribir se comprueba que nadie lo cambió desde que se leyó y, si alguien lo cambió, se vuelve a leer y se reintenta.
class Conflicto extends Error {}
// Para cada documento leído se recuerda su "etiqueta" (etag) y su número de versión.
// La escritura es condicional: Netlify solo la acepta si el documento sigue igual que cuando se leyó (onlyIfMatch),
// o si todavía no existe (onlyIfNew). Si otro celular lo cambió entremedio, la escritura no ocurre y se reintenta.
// Si la librería no conociera la escritura condicional, queda como respaldo la comparación del número de versión.
const versiones = new WeakMap();
const esperar = ms => new Promise(r => setTimeout(r, ms));
async function leerDoc(store, key) {
  const r = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
  const d = r ? r.data : null;
  const datos = d && d.__doc ? d.datos : (d || {});
  versiones.set(datos, { rev: d && d.__doc ? d.rev : 0, etag: r ? r.etag || null : null, existe: !!r });
  return datos;
}
async function escribirDoc(store, key, datos) {
  const v = versiones.get(datos);
  if (!v) throw new Error("escribirDoc necesita un documento leído con leerDoc");
  const rev = v.rev + 1;
  const cuerpo = { __doc: true, rev, datos };
  const condicion = v.existe ? (v.etag ? { onlyIfMatch: v.etag } : null) : { onlyIfNew: true };
  if (!condicion || !store.getWithMetadata) {
    const actual = await store.get(key, { type: "json", consistency: "strong" });
    if ((actual && actual.__doc ? actual.rev : 0) !== v.rev) throw new Conflicto("Otro celular guardó al mismo tiempo.");
  }
  const res = await store.setJSON(key, cuerpo, condicion || undefined);
  if (res && res.modified === false) throw new Conflicto("Otro celular guardó al mismo tiempo.");
  versiones.set(datos, { rev, etag: res && res.etag ? res.etag : null, existe: true });
}
async function conReintentos(fn) {
  for (let i = 0; i < 10; i++) {
    try { return await fn(); }
    catch (e) { if (!(e instanceof Conflicto)) throw e; await esperar((30 + Math.random() * 120) * Math.min(4, 1 + i / 2)); }
  }
  throw new Conflicto("Otro celular está guardando: vuelve a intentar en unos segundos.");
}

// ---------- Ventas del día en un solo documento (rendimiento) ----------
// Además de cada venta por separado, cada día guarda sus ventas juntas: el resumen y el inventario leen 1 documento
// por día en vez de cada venta (30 lecturas para un mes en vez de cientos).
async function ventaEnDia(store, amb, v, quitar) {
  await conReintentos(async () => {
    const k = `dia/${amb}/${v.fecha}`;
    const d = await leerDoc(store, k);
    if (!d.ventas && !versiones.get(d).existe) {
      // Documento nuevo: incluye las ventas de ese día guardadas antes de que existiera (versiones anteriores de la app).
      d.ventas = [];
      for await (const pagina of store.list({ prefix: `venta/${amb}/${v.fecha}/`, paginate: true }))
        for (const b of pagina.blobs) { const x = await store.get(b.key, { type: "json" }); if (x) d.ventas.push(x); }
    }
    const lista = (d.ventas || []).filter(x => x.id !== v.id);
    if (!quitar) lista.push(v);
    d.ventas = lista;
    await escribirDoc(store, k, d);
  });
}

// ---------- Códigos de barras ----------
// La primera vez que se lee el código de una etiqueta, la dueña elige a qué prenda y talla corresponde; desde ahí la app la
// reconoce sola. Documento codigos/{amb}: { "7801234567890": { producto, descripcion, talla, fecha } } (máximo 3.000).
const codigoValido = c => typeof c === "string" && /^[0-9A-Za-z.\-]{4,40}$/.test(c);

// ---------- Clientas (CRM, versión 3.8) ----------
// Para llevar un orden, sin obligación de usarlo. De cada clienta: nombre o apodo, tallas, gustos, quién la recomendó,
// etiquetas, una nota y sus encargos. Nunca teléfono, RUT, correo ni dirección (los textos pasan por el mismo filtro de Notas).
const ESTADOS_ENCARGO = ["pedido", "llego", "avisada", "entregado", "no_se_consiguio"];
const ETIQUETAS_CLIENTA = ["frecuente", "nueva", "regalos", "tallas_grandes", "por_mayor", "recomienda"];
async function asegurarClienta(store, amb, cl, disp) {
  const doc = await leerDoc(store, `clientas/${amb}`);
  let c = cl.id && doc[cl.id];
  if (!c) c = Object.values(doc).find(x => normNombre(x.nombre) === normNombre(cl.nombre));
  if (c) return c.id;
  if (Object.keys(doc).length >= 1000) return null;
  const id = ("c" + Date.now().toString(36) + azar(3)).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20).padEnd(10, "0");
  doc[id] = { id, nombre: cl.nombre, tallas: "", gustos: "", recomendada_por: "", etiquetas: [], nota: "", encargos: [], creada: new Date().toISOString(), dispositivo: disp };
  await escribirDoc(store, `clientas/${amb}`, doc);
  return id;
}

// ---------- Ordenar la tienda (ERP, versión 3.8) ----------
// Proveedores (sin teléfonos de personas), compras con lo que falta pagar, gastos del mes y el resultado del mes.
const CATEGORIAS_GASTO = ["arriendo", "luz", "agua", "gas", "internet_telefono", "contador", "patente_permisos", "transporte", "bolsas_envoltorio", "sueldos_ayuda", "comisiones_banco", "publicidad", "otros"];
const MEDIOS_PAGO_COMPRA = ["efectivo", "transferencia", "debito", "credito", "cheque", "otro"];
// Margen promedio sobre el precio: el que fija la dueña, o el que sale del inventario (prendas con costo y precio).
function margenDesdeInventario(inv, precios) {
  let venta = 0, costo = 0, n = 0;
  for (const x of Object.values(inv)) {
    const precio = x.producto && precios[x.producto] ? precios[x.producto].precio : null;
    if (!precio || !x.costo) continue;
    const u = Math.max(1, x.stock || 0); venta += precio * u; costo += x.costo * u; n++;
  }
  return n >= 5 && venta > 0 ? { pct: Math.round(100 * (venta - costo) / venta), prendas: n } : null;
}

// ---------- Cierre rápido del día ----------
// La dueña sabe con cuánto cierra cada día: lo anota en un solo número (y, si quiere, separado por medio de pago).
// Ese total es la venta del día para Inicio, la meta, el resumen y el calendario, aunque no se haya anotado prenda por prenda.
// Documento cierre/{amb}/{fecha}: { total, por_medio: { efectivo, debito, ... } | null, ventas_n | null, nota, hora }.
const MEDIOS_CIERRE = ["efectivo", "debito", "transferencia", "credito", "fiado", "otro"];
async function cierresEntre(store, amb, desde, hasta) {
  const r = {};
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const c = await store.get(`cierre/${amb}/${f}`, { type: "json" });
    if (c) r[f] = c.__doc ? c.datos : c;
  }
  return r;
}

// ---------- Cuadre de caja (cierre del día) ----------
// Compara lo que hay de verdad (efectivo contado y total de débito de la máquina) con lo anotado en la app ese día:
// ventas en efectivo o débito (con envío) y abonos de fiados pagados en efectivo o débito.
// Efectivo esperado = con cuánto partió la caja + ventas y abonos en efectivo − salidas (gastos o retiros del día).
async function esperadoCuadre(store, amb, fecha) {
  const ventas = await ventasEntre(store, amb, fecha, fecha);
  const e = { ventas_efectivo: 0, n_efectivo: 0, ventas_debito: 0, n_debito: 0, abonos_efectivo: 0, abonos_debito: 0, abonos_sin_medio: 0, n_ventas: ventas.length, fuente: "ventas" };
  for (const v of ventas) {
    const cobrado = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0) - v.descuento + (v.envio || 0);
    if (v.medio === "efectivo") { e.ventas_efectivo += cobrado; e.n_efectivo++; }
    if (v.medio === "debito") { e.ventas_debito += cobrado; e.n_debito++; }
  }
  // Si la dueña anotó el cierre del día separado por medio de pago, ese es el dato completo del día.
  const ci = await store.get(`cierre/${amb}/${fecha}`, { type: "json" });
  const cierre = ci ? (ci.__doc ? ci.datos : ci) : null;
  if (cierre && cierre.por_medio) {
    e.fuente = "cierre";
    e.ventas_efectivo = cierre.por_medio.efectivo || 0; e.ventas_debito = cierre.por_medio.debito || 0;
    e.n_efectivo = Math.max(e.n_efectivo, cierre.ventas_n || 0); e.n_ventas = cierre.ventas_n || e.n_ventas;
  } else if (cierre) e.cierre_sin_detalle = cierre.total;
  const fiados = await leerFiados(store, amb);
  for (const c of Object.values(fiados)) for (const m of c.movimientos) {
    if (m.tipo !== "abono" || m.fecha !== fecha) continue;
    if (m.medio === "efectivo") e.abonos_efectivo += m.monto;
    else if (m.medio === "debito") e.abonos_debito += m.monto;
    else if (!m.medio) e.abonos_sin_medio += m.monto;
  }
  return e;
}
function calcularCuadre(e, d) {
  const debe_efectivo = d.fondo + e.ventas_efectivo + e.abonos_efectivo - d.salidas;
  const debe_debito = e.ventas_debito + e.abonos_debito;
  // En Chile los pagos en efectivo se redondean a la decena: se acepta hasta $10 por venta en efectivo.
  const tolerancia = 10 * e.n_efectivo;
  const r = { debe_efectivo, dif_efectivo: d.efectivo_contado - debe_efectivo, tolerancia };
  r.efectivo_cuadra = Math.abs(r.dif_efectivo) <= tolerancia;
  if (d.debito_maquina != null) { r.debe_debito = debe_debito; r.dif_debito = d.debito_maquina - debe_debito; r.debito_cuadra = r.dif_debito === 0; }
  return r;
}
async function cuadresEntre(store, amb, desde, hasta) {
  const lista = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const c = await store.get(`cuadre/${amb}/${f}`, { type: "json" });
    if (c) lista.push(c.__doc ? c.datos : c);
  }
  return lista;
}

// ---------- Fiados (cuentas por cobrar) ----------
// Un documento con las clientas que deben: solo nombre o apodo y una nota corta (sin teléfono, RUT ni dirección).
// Cada cuenta es una lista de movimientos: "cargo" (lo que se llevó fiado) y "abono" (lo que fue pagando). Saldo = cargos − abonos.
const idCliente = s => typeof s === "string" && /^[a-z0-9]{8,24}$/.test(s);
const normNombre = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
const leerFiados = (store, amb) => leerDoc(store, `fiados/${amb}`);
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
async function fiadoPorVenta(store, amb, v, disp) { return conReintentos(() => fiadoPorVentaUnaVez(store, amb, v, disp)); }
async function fiadoPorVentaUnaVez(store, amb, v, disp) {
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
  if (v.fiado.abono > 0) c.movimientos.push({ id: `a${v.id}`.slice(0, 24), tipo: "abono", monto: Math.min(v.fiado.abono, total), fecha: v.fecha, hora: v.hora, detalle: "Pagó al llevarse la ropa", ...(v.fiado.abono_medio ? { medio: v.fiado.abono_medio } : {}), venta: v.id, dispositivo: disp });
  await escribirDoc(store, `fiados/${amb}`, fiados);
  return c.id;
}

// ---------- Inventario ----------
// Un solo documento por ambiente con el stock de cada prenda y talla; cada cambio queda como movimiento.
// El stock es una foto: se ajusta con conteos reales, y las ventas lo descuentan solas si la prenda y talla están registradas.
const slug = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const claveInv = (producto, descripcion, talla) => `${producto || "x-" + slug(descripcion)}|${slug(talla) || "-"}`;
const claveValida = s => typeof s === "string" && /^[a-z0-9-]{1,48}\|[a-z0-9-]{1,40}$/.test(s);
const leerInv = (store, amb) => leerDoc(store, `inventario/${amb}`);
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
  // Primero se actualiza el stock (con reintentos si otro celular guardó a la vez) y después se anotan los movimientos.
  let movs = [];
  const avisos = await conReintentos(async () => { movs = []; return stockPorVentaUnaVez(store, amb, v, signo, disp, movs); });
  for (const m of movs) await registrarMov(store, amb, m);
  return avisos;
}
async function stockPorVentaUnaVez(store, amb, v, signo, disp, movs) {
  const inv = await leerInv(store, amb);
  const avisos = [];
  let cambio = false;
  for (const it of v.items) {
    const c = claveInv(it.producto, it.descripcion, it.talla);
    if (!inv[c]) continue;
    inv[c].stock += signo * it.cantidad;
    inv[c].actualizado = new Date().toISOString();
    cambio = true;
    movs.push({ tipo: signo < 0 ? "venta" : "devolucion", clave: c, cantidad: signo * it.cantidad, venta: v.id, dispositivo: disp });
    if (signo < 0 && inv[c].stock < 0) avisos.push(`${inv[c].descripcion}${inv[c].talla ? " talla " + inv[c].talla : ""}: el stock quedó en ${inv[c].stock}. Revisa el conteo.`);
    else if (signo < 0 && inv[c].minimo && inv[c].stock <= inv[c].minimo) avisos.push(`${inv[c].descripcion}${inv[c].talla ? " talla " + inv[c].talla : ""}: quedan ${inv[c].stock}. Conviene reponer.`);
  }
  if (cambio) await escribirDoc(store, `inventario/${amb}`, inv);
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

// ---------- Salud de los datos (versión 3.12) ----------
// Revisa qué datos faltan o están raros en los últimos 30 días. Solo mira: nunca cambia ni borra nada ("limpiar no es borrar").
// Cada hallazgo dice cuántos son, por qué importa, unos ejemplos y adónde ir a corregirlo. Un vacío no se toma como cero.
// Los datos de contacto que aparezcan en nombres o notas se muestran tapados (Ley 21.719: no guardar lo que no se necesita).
const CONTACTO = [/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i, /(?:\+?56[\s.-]?)?\b9[\s.-]?\d{4}[\s.-]?\d{4}\b/, /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/];
const pareceContacto = t => CONTACTO.some(r => r.test(String(t || "")));
const tapar = t => String(t || "").replace(/[a-z0-9._%+-]+@/gi, "•••@").replace(/\d/g, "•");
const clp = n => "$" + Math.round(n || 0).toLocaleString("es-CL");
const fechaCorta = f => `${f.slice(8, 10)}-${f.slice(5, 7)}`;
const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
function revisarSalud({ hoy, ventas, cierres, inv, precios, fiados, clientas, duena, ajustes, gastos, compras, proveedores }) {
  const H = [];
  const pl = (n, uno, varios) => n === 1 ? uno : varios;
  const add = (id, area, nivel, lista, titulo, porque, ir, ej) => {
    if (lista.length) H.push({ id, area, nivel, n: lista.length, titulo: titulo(lista.length), porque, ir, ejemplos: lista.slice(0, 5).map(ej) });
  };
  const prenda = it => `${it.descripcion}${it.talla ? " talla " + it.talla : ""}`;
  // --- Ventas y cierres ---
  const items = ventas.flatMap(v => v.items.map(it => ({ ...it, fecha: v.fecha, hora: v.hora })));
  add("venta_cero", "ventas", "media", items.filter(it => it.precio === 0),
    n => `${n} ${pl(n, "prenda vendida", "prendas vendidas")} a $0`,
    "Si fue un regalo está bien. Si no, a esa venta le falta la plata y el total del día sale más bajo.",
    { ir: "resumen" }, it => `${fechaCorta(it.fecha)} ${it.hora} · ${prenda(it)}`);
  const costoDe = it => { const r = inv[claveInv(it.producto, it.descripcion, it.talla)]; return r && r.costo ? r.costo : null; };
  add("venta_bajo_costo", "ventas", "alta", items.filter(it => it.precio > 0 && costoDe(it) && it.precio < costoDe(it)),
    n => `${n} ${pl(n, "prenda vendida", "prendas vendidas")} por menos de lo que costó`,
    "Cada una hizo perder plata, o el costo anotado en el inventario está mal. Revisa cuál de las dos es.",
    { ir: "inventario", filtro: "todo" }, it => `${fechaCorta(it.fecha)} · ${prenda(it)} a ${clp(it.precio)} (costó ${clp(costoDe(it))})`);
  const firma = v => v.fecha + "|" + v.items.map(it => `${it.descripcion}|${it.talla}|${it.cantidad}|${it.precio}`).sort().join(";") + "|" + v.descuento + "|" + v.medio;
  const minutos = h => +h.slice(0, 2) * 60 + +h.slice(3, 5);
  const vistas = {}, dobles = [];
  for (const v of ventas) { const k = firma(v), p = vistas[k]; if (p && p.id !== v.id && minutos(v.hora) - minutos(p.hora) <= 2) dobles.push(v); vistas[k] = v; }
  add("venta_doble", "ventas", "media", dobles,
    n => `${n} ${pl(n, "venta que parece repetida", "ventas que parecen repetidas")}`,
    "Misma prenda, mismo total y menos de 2 minutos de diferencia. Si se anotó dos veces, la dueña puede borrar una (queda en la papelera).",
    { ir: "inicio" }, v => `${fechaCorta(v.fecha)} ${v.hora} · ${v.items.map(prenda).join(", ").slice(0, 60)} · ${clp(totalVenta(v))}`);
  const anotadoDia = {};
  for (const v of ventas) anotadoDia[v.fecha] = (anotadoDia[v.fecha] || 0) + totalVenta(v);
  const cierreMenor = Object.entries(cierres).filter(([f, c]) => anotadoDia[f] && c.total < anotadoDia[f]).map(([f, c]) => ({ f, c: c.total, a: anotadoDia[f] }));
  add("cierre_menor", "ventas", "media", cierreMenor,
    n => `${n} ${pl(n, "cierre menor", "cierres menores")} que lo anotado prenda por prenda`,
    "El cierre debería ser igual o mayor que la suma de las ventas anotadas. Falta plata en caja o el cierre se escribió mal.",
    { cierre: true }, x => `${fechaCorta(x.f)} · cierre ${clp(x.c)}, anotado ${clp(x.a)}`);
  // --- Inventario y precios ---
  const filas = Object.entries(inv).map(([clave, x]) => ({ clave, ...x, precio: x.producto && precios[x.producto] ? precios[x.producto].precio : null }));
  const fila = f => `${f.descripcion}${f.talla ? " talla " + f.talla : ""}`;
  add("stock_negativo", "inventario", "alta", filas.filter(f => f.stock < 0),
    n => `${n} ${pl(n, "prenda", "prendas")} con stock negativo`,
    "Se vendió más de lo que había anotado. Hay que contar esa prenda y anotar el conteo real.",
    { ir: "inventario", filtro: "reponer" }, f => `${fila(f)}: ${f.stock}`);
  add("precio_bajo_costo", "inventario", "alta", filas.filter(f => f.precio && f.costo && f.precio < f.costo),
    n => `${n} ${pl(n, "prenda tiene", "prendas tienen")} precio menor que su costo`,
    "Venderla a ese precio hace perder plata en cada venta.",
    { ir: "precios" }, f => `${fila(f)}: precio ${clp(f.precio)}, costo ${clp(f.costo)}`);
  add("sin_costo", "inventario", "media", filas.filter(f => !f.costo),
    n => `${n} ${pl(n, "prenda", "prendas")} del inventario sin costo`,
    "Sin lo que costó no se sabe el margen, ni cuánta plata hay invertida en la tienda.",
    { ir: "inventario", filtro: "sincosto" }, fila);
  add("margen_bajo", "inventario", "media", filas.filter(f => f.precio && f.costo && f.precio >= f.costo && (f.precio - f.costo) / f.precio < 0.25),
    n => `${n} ${pl(n, "prenda deja", "prendas dejan")} menos de 25% de margen`,
    "Con poco margen, un descuento o un gasto extra se come la ganancia. Puede ser a propósito; revísalo.",
    { ir: "precios" }, f => `${fila(f)}: ${Math.round(100 * (f.precio - f.costo) / f.precio)}%`);
  add("sin_minimo", "inventario", "baja", filas.filter(f => !f.minimo && f.stock > 0),
    n => `${n} ${pl(n, "prenda", "prendas")} sin stock mínimo`,
    "Sin mínimo, la app no puede avisar cuándo reponer.",
    { ir: "inventario", filtro: "todo" }, fila);
  // --- Fiados ---
  const cuentas = Object.values(fiados).map(c => resumenCuenta(c, hoy));
  const nombreF = c => `${tapar(c.nombre) || "Sin nombre"}`;
  add("fiado_negativo", "fiados", "alta", cuentas.filter(c => c.saldo < 0),
    n => `${n} ${pl(n, "cuenta", "cuentas")} de fiado con saldo negativo`,
    "Se anotó más abono que deuda: falta un cargo o hay un abono repetido.",
    { ir: "fiados", filtro: "todas" }, c => `${nombreF(c)}: ${clp(c.saldo)}`);
  add("fiado_un_anio", "fiados", "alta", cuentas.filter(c => c.saldo > 0 && c.dias > 365),
    n => `${n} ${pl(n, "fiado tiene", "fiados tienen")} más de 1 año`,
    "En ventas al detalle el cobro puede prescribir al año (art. 2522 del Código Civil). Conviene revisarlo con un abogado.",
    { ir: "fiados", filtro: "antiguas" }, c => `${nombreF(c)}: ${clp(c.saldo)}, desde hace ${c.dias} días`);
  add("fiado_cerca_anio", "fiados", "media", cuentas.filter(c => c.saldo > 0 && c.dias >= 300 && c.dias <= 365),
    n => `${n} ${pl(n, "fiado se acerca", "fiados se acercan")} a 1 año`,
    "Cóbralos pronto: al año el cobro puede prescribir (art. 2522 del Código Civil).",
    { ir: "fiados", filtro: "antiguas" }, c => `${nombreF(c)}: ${clp(c.saldo)}, ${c.dias} días`);
  add("fiado_sin_nombre", "fiados", "media", cuentas.filter(c => !String(c.nombre || "").trim() || /^sin nombre$/i.test(c.nombre)),
    n => `${n} ${pl(n, "fiado", "fiados")} sin nombre`,
    "Sin nombre no se sabe a quién cobrarle. Ponle el nombre o apodo de la clienta.",
    { ir: "fiados", filtro: "todas" }, c => `Deuda de ${clp(c.saldo)}`);
  const repetidos = lista => { const g = {}; for (const x of lista) { const k = normNombre(x.nombre); if (k) (g[k] = g[k] || []).push(x); } return Object.values(g).filter(l => l.length > 1).map(l => l[0]); };
  add("fiado_repetido", "fiados", "media", repetidos(cuentas),
    n => `${n} ${pl(n, "nombre aparece", "nombres aparecen")} en más de una cuenta de fiado`,
    "Si es la misma clienta, la deuda queda partida en dos y se ve menos de lo que debe.",
    { ir: "fiados", filtro: "todas" }, nombreF);
  // --- Clientas ---
  const lc = Object.values(clientas);
  const enc = lc.flatMap(c => (c.encargos || []).map(e => ({ ...e, quien: c.nombre })));
  add("encargo_sin_avisar", "clientas", "media", enc.filter(e => e.estado === "llego" && e.fecha_llego && diasEntre(e.fecha_llego, hoy) > 7),
    n => `${n} ${pl(n, "encargo llegó", "encargos llegaron")} hace más de 7 días sin avisar`,
    "La clienta no sabe que su prenda está. Avísale o márcalo como avisada.",
    { ir: "clientas", filtro: "llego" }, e => `${tapar(e.quien)}: ${e.prenda}${e.talla ? " talla " + e.talla : ""}`);
  add("encargo_viejo", "clientas", "baja", enc.filter(e => e.estado === "pedido" && e.fecha && diasEntre(e.fecha, hoy) > 30),
    n => `${n} ${pl(n, "encargo pedido", "encargos pedidos")} hace más de 30 días`,
    "¿Se consiguió? Si no, márcalo como «no se consiguió» para que la lista sea real.",
    { ir: "clientas", filtro: "encargos" }, e => `${tapar(e.quien)}: ${e.prenda}`);
  add("clienta_repetida", "clientas", "baja", repetidos(lc),
    n => `${n} ${pl(n, "nombre aparece", "nombres aparecen")} en más de una ficha de clienta`,
    "El historial de compras queda partido.", { ir: "clientas", filtro: "todas" }, c => tapar(c.nombre));
  // --- Privacidad: la app no guarda teléfonos, RUT ni correos de clientas ---
  const conContacto = [
    ...cuentas.filter(c => pareceContacto(c.nombre) || pareceContacto(c.nota)).map(c => ({ donde: "Fiados", t: c.nombre, ir: "fiados" })),
    ...lc.filter(c => pareceContacto(c.nombre) || pareceContacto(c.nota) || (c.encargos || []).some(e => pareceContacto(e.nota))).map(c => ({ donde: "Clientas", t: c.nombre, ir: "clientas" })),
    ...ventas.filter(v => pareceContacto(v.nota)).map(v => ({ donde: `Venta del ${fechaCorta(v.fecha)}`, t: "", ir: "inicio" }))
  ];
  add("dato_contacto", "privacidad", "alta", conContacto,
    n => `${n} ${pl(n, "lugar parece tener", "lugares parecen tener")} un teléfono, RUT o correo`,
    "La app no guarda datos de contacto de clientas (protección de datos, Ley 21.719). Bórralo de ese nombre o nota y deja solo el nombre o apodo.",
    { ir: conContacto[0] ? conContacto[0].ir : "fiados", filtro: "todas" }, x => `${x.donde}${x.t ? ": " + tapar(x.t) : ""}`);
  // --- Números de la tienda (solo la dueña) ---
  const crudo = { inv_filas: filas.length, inv_con_costo: filas.filter(f => f.costo).length };
  if (duena) {
    const conPrecioYCosto = filas.filter(f => f.precio && f.costo).length;
    crudo.margen_conocido = !!(ajustes.margen_promedio || conPrecioYCosto);
    if (!crudo.margen_conocido) H.push({ id: "sin_margen", area: "numeros", nivel: "alta", n: 1, titulo: "Falta el margen de la tienda",
      porque: "Sin margen, «¿Cuánto gano?», el punto de equilibrio y los precios sugeridos quedan en blanco. Basta un margen promedio o el costo y el precio de las prendas que más se venden.",
      ir: { ir: "orden", filtro: "resultado" }, ejemplos: [] });
    const mes = hoy.slice(0, 7), mesAnt = sumarDias(`${mes}-01`, -1).slice(0, 7);
    const gMes = gastos.filter(g => g.fecha.startsWith(mes)), fijosAnt = gastos.filter(g => g.fijo && g.fecha.startsWith(mesAnt));
    crudo.gastos_mes = gMes.length > 0;
    if (!gMes.length && +hoy.slice(8, 10) >= 5) H.push({ id: "sin_gastos_mes", area: "numeros", nivel: gastos.length ? "media" : "alta", n: 1,
      titulo: gastos.length ? "No hay gastos anotados este mes" : "Todavía no hay gastos anotados",
      porque: fijosAnt.length ? `El mes pasado hubo ${fijosAnt.length} ${pl(fijosAnt.length, "gasto fijo", "gastos fijos")}: se pueden copiar con un toque en Gastos del mes.` : "Sin gastos (arriendo, luz, bolsas…) la ganancia del mes sale más alta de lo que es.",
      ir: { ir: "orden", filtro: "gastos" }, ejemplos: [] });
    const porPagar = compras.filter(c => !c.pagada);
    add("compra_vencida", "numeros", "alta", porPagar.filter(c => c.vence && c.vence < hoy),
      n => `${n} ${pl(n, "compra vencida", "compras vencidas")} sin pagar`,
      "Pagar tarde puede costar intereses o el crédito con el proveedor. Si ya se pagó, márcala como pagada.",
      { ir: "orden", filtro: "compras" }, c => `${fechaCorta(c.vence)} · ${clp(c.monto)}${c.detalle ? " · " + c.detalle.slice(0, 40) : ""}`);
    add("compra_sin_fecha", "numeros", "media", porPagar.filter(c => !c.vence),
      n => `${n} ${pl(n, "compra", "compras")} por pagar sin fecha de pago`,
      "Sin fecha, la app no puede avisar antes de que venza.",
      { ir: "orden", filtro: "compras" }, c => `${fechaCorta(c.fecha)} · ${clp(c.monto)}`);
    add("proveedor_sin_entrega", "numeros", "baja", proveedores.filter(p => p.dias_entrega == null),
      n => `${n} ${pl(n, "proveedor", "proveedores")} sin días de entrega`,
      "Con los días que tarda en llegar el pedido se puede saber cuándo pedir antes de quedarse sin stock.",
      { ir: "orden", filtro: "proveedores" }, p => p.nombre);
  }
  // Datos crudos para lo que el celular revisa con el catálogo y el calendario (días de atención, tallas).
  crudo.dias = {};
  for (let f = sumarDias(hoy, -29); f <= hoy; f = sumarDias(f, 1)) crudo.dias[f] = { ventas: 0, cierre: !!cierres[f] };
  for (const v of ventas) if (crudo.dias[v.fecha]) crudo.dias[v.fecha].ventas++;
  // Por prenda del catálogo: cuántas veces se vendió y cuántas sin talla (el celular sabe cuáles tienen tallas).
  crudo.tallas = {};
  for (const it of items) if (it.producto) { const t = crudo.tallas[it.producto] || (crudo.tallas[it.producto] = [0, 0]); t[0] += it.cantidad; if (!it.talla) t[1] += it.cantidad; }
  crudo.sin_talla = items.filter(it => it.producto && !it.talla).slice(-200).map(it => ({ producto: it.producto, descripcion: it.descripcion, fecha: it.fecha, hora: it.hora }));
  return { hoy, revisado: ahoraChile().hora, hallazgos: H, crudo };
}

async function ventasEntre(store, amb, desde, hasta) {
  const lista = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const dia = await store.get(`dia/${amb}/${f}`, { type: "json" });
    if (dia && dia.__doc) { lista.push(...(dia.datos.ventas || [])); continue; }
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
    if (c) dias[f] = c.__doc ? c.datos : c;
  }
  return dias;
}

function resumir(ventas, contadores, desde, hasta, cierres = {}) {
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
  // Montos por medio de pago y por día; el cierre del día reemplaza lo anotado prenda por prenda en el total de ese día.
  const medioDia = {};
  for (const v of ventas) { const m = medioDia[v.fecha] || (medioDia[v.fecha] = {}); m[v.medio] = (m[v.medio] || 0) + v.items.reduce((s, it) => s + it.cantidad * it.precio, 0) - v.descuento; }
  r.anotado_detalle = r.neto; r.ventas_detalle = r.ventas; r.dias_con_cierre = 0;
  for (const [f, c] of Object.entries(cierres)) {
    if (f < desde || f > hasta) continue;
    const previo = r.por_dia[f];
    r.por_dia[f] = { ventas: c.ventas_n != null ? c.ventas_n : previo ? previo.ventas : 0, neto: c.total, anotado: previo ? previo.neto : 0, cierre: true };
    medioDia[f] = c.por_medio ? { ...c.por_medio } : { sin_detalle: c.total };
    r.dias_con_cierre++;
  }
  r.por_medio_monto = {};
  for (const m of Object.values(medioDia)) for (const [k, x] of Object.entries(m)) if (x) r.por_medio_monto[k] = (r.por_medio_monto[k] || 0) + x;
  r.neto = Object.values(r.por_dia).reduce((s, d) => s + d.neto, 0);
  const conConteo = Object.values(r.por_dia).filter(d => d.ventas > 0);
  r.ventas = conConteo.reduce((s, d) => s + d.ventas, 0);
  r.dias_con_ventas = Object.values(r.por_dia).filter(d => d.neto > 0).length;
  r.boleta_promedio = r.ventas ? Math.round(conConteo.reduce((s, d) => s + d.neto, 0) / r.ventas) : null;
  r.productos = Object.entries(r.productos).sort((a, b) => b[1].monto - a[1].monto).slice(0, 15);
  return r;
}

export default async (req, context) => {
  const leerVar = n => (globalThis.Netlify && Netlify.env.get(n)) || process.env[n] || "";
  const clave = leerVar("CLAVE_CAJA") || leerVar("CLAVE_PANEL");
  // Clave opcional para una ayudante: puede vender, anotar mercadería, notas y abonos, pero no borrar, corregir stock, cambiar precios ni descargar.
  const claveAyudante = leerVar("CLAVE_AYUDANTE");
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
    if (total >= AVISO_FALLIDOS) await alertar(vigia, req, "caja-intentos", `${total} intentos fallidos de entrar a la Caja hoy (último: ${motivo}, desde ${equipo(req)}). Si no fueron ustedes, cambien CLAVE_CAJA en Netlify y vuelvan a publicar la app: eso cierra todas las sesiones.`);
    return json({ error: motivo }, 401);
  }

  // Entrar: la clave se cambia por una sesión de 30 días para este equipo.
  if (req.method === "POST" && url.searchParams.get("accion") === "entrar") {
    let datos; try { datos = await leerJson(req, 2000); } catch (e) { return json({ error: "Datos inválidos." }, 400); }
    const escrita = String(datos.clave || "");
    const rol = igual(escrita, clave) ? "duena" : claveAyudante.length >= 10 && claveAyudante !== clave && igual(escrita, claveAyudante) ? "ayudante" : null;
    if (!rol) return fallo("Clave incorrecta.");
    if (typeof datos.dispositivo !== "string" || !/^[a-z0-9]{16,32}$/.test(datos.dispositivo)) return json({ error: "Equipo inválido." }, 400);
    const kDisp = `dispositivos/${amb}/${datos.dispositivo}`;
    const conocido = await store.get(kDisp, { type: "json" });
    await store.setJSON(kDisp, { primera: conocido ? conocido.primera : new Date().toISOString(), ultima: new Date().toISOString(), equipo: equipo(req) });
    if (!conocido) await alertar(vigia, req, `caja-equipo-${datos.dispositivo.slice(0, 8)}`, `Un equipo nuevo entró a la Caja: ${equipo(req)}. Si no fueron ustedes, cambien CLAVE_CAJA en Netlify de inmediato y vuelvan a publicar la app (cierra todas las sesiones).`);
    await auditar(store, amb, "entrar", datos.dispositivo, `${equipo(req)} (${rol})`);
    return json({ ok: true, sesion: await crearSesion(clave, datos.dispositivo, rol), dias: SESION_DIAS, rol });
  }

  const token = req.headers.get("x-sesion") || "";
  const sesion = token ? await leerSesion(clave, token) : null;
  // Una sesión vencida (o la clave cambiada en Netlify) no cuenta como ataque; una firma falsa sí.
  if (!token) return json({ error: "Escribe la clave para entrar." }, 401);
  if (sesion && sesion.vencida) return json({ error: "La sesión venció. Vuelve a escribir la clave." }, 401);
  if (!sesion) return fallo("La sesión no es válida. Vuelve a escribir la clave.");
  const disp = sesion.d;
  const rol = sesion.r === "ayudante" ? "ayudante" : "duena";
  const SOLO_DUENA = ["borrar", "exportar", "respaldo", "fiado_borrar_mov", "fiado_borrar_cliente", "quitar_inventario", "ajuste", "ajustes", "precio", "borrar_codigo", "borrar_cierre", "borrar_clienta", "proveedor", "borrar_proveedor", "compra", "pagar_compra", "borrar_compra", "gasto", "borrar_gasto", "copiar_gastos_fijos"];
  const soloDuena = accion => rol === "ayudante" && SOLO_DUENA.includes(accion);
  const negado = () => json({ error: "Esta acción solo la puede hacer la dueña." }, 403);

  if (req.method === "GET") {
    const accion = url.searchParams.get("accion") || "dia";
    // Sincronía: el celular pregunta cada tanto si algo cambió (otra persona anotó algo) o si hay una versión nueva publicada.
    if (accion === "cambios") return json({ t: ((await store.get(`cambios/${amb}`, { type: "json", consistency: "strong" })) || { t: 0 }).t, despliegue });
    if (soloDuena(accion) || (accion === "fiados" && url.searchParams.get("exportar") === "1" && rol === "ayudante")) return negado();
    if (accion === "ajustes") {
      const a = await leerDoc(store, `ajustes/${amb}`);
      const nombre = a.nombre != null ? a.nombre : texto(leerVar("NOMBRE_SALUDO"), 30);
      return json({ nombre, despliegue, rol, fiado_limite: a.fiado_limite || 0, fiado_plazo: a.fiado_plazo || 30, ultimo_respaldo: a.ultimo_respaldo || null, meta_dia: a.meta_dia || 0, margen_promedio: a.margen_promedio || 0 });
    }
    if (accion === "respaldo") {
      // Copia completa para guardar en el computador (incluye nombres de Fiados: avisa por correo).
      const ventas = await ventasEntre(store, amb, sumarDias(hoy, -89), hoy);
      const copia = { generado: new Date().toISOString(), ambiente: amb, ventas_90_dias: ventas, contadores_90_dias: await contadoresEntre(store, amb, sumarDias(hoy, -89), hoy),
        cuadres_90_dias: await cuadresEntre(store, amb, sumarDias(hoy, -89), hoy),
        cierres_90_dias: await cierresEntre(store, amb, sumarDias(hoy, -89), hoy),
        clientas: await leerDoc(store, `clientas/${amb}`), proveedores: await leerDoc(store, `proveedores/${amb}`), compras: await leerDoc(store, `compras/${amb}`), gastos: await leerDoc(store, `gastos/${amb}`), innovacion: await leerDoc(store, `innovacion/${amb}`),
        inventario: await leerInv(store, amb), fiados: await leerFiados(store, amb), notas: await leerDoc(store, `notas/${amb}`), precios: await leerDoc(store, `precios/${amb}`), codigos: await leerDoc(store, `codigos/${amb}`) };
      await conReintentos(async () => { const a = await leerDoc(store, `ajustes/${amb}`); a.ultimo_respaldo = hoy; await escribirDoc(store, `ajustes/${amb}`, a); });
      await auditar(store, amb, "respaldo", disp, "");
      await alertar(vigia, req, "caja-respaldo", `Se descargó un respaldo completo de la Caja (${equipo(req)}). Si no fueron ustedes, cambien CLAVE_CAJA en Netlify y vuelvan a publicar la app.`);
      return json(copia);
    }
    if (accion === "precios") return json({ precios: await leerDoc(store, `precios/${amb}`) });
    if (accion === "codigos") return json({ codigos: await leerDoc(store, `codigos/${amb}`) });
    if (accion === "fiados") {
      const fiados = await leerFiados(store, amb);
      if (url.searchParams.get("exportar") === "1") {
        await auditar(store, amb, "exportar_fiados", disp, "");
        await alertar(vigia, req, "caja-descarga-fiados", `Se descargó la planilla de fiados (nombres y saldos de clientas) desde la Caja (${equipo(req)}). Si no fueron ustedes, cambien CLAVE_CAJA en Netlify y vuelvan a publicar la app.`);
      }
      return json({ clientas: Object.values(fiados).map(c => resumenCuenta(c, hoy)) });
    }
    if (accion === "notas") return json({ notas: Object.values(await leerDoc(store, `notas/${amb}`)) });
    if (accion === "clientas") return json({ clientas: Object.values(await leerDoc(store, `clientas/${amb}`)) });
    if (accion === "clienta_historial") {
      // Compras de una clienta en los últimos 180 días (ventas con su nombre, también las fiadas).
      const doc = await leerDoc(store, `clientas/${amb}`);
      const c = doc[url.searchParams.get("id")];
      if (!c) return json({ error: "Esa clienta no existe." }, 404);
      const ventas = (await ventasEntre(store, amb, sumarDias(hoy, -179), hoy)).filter(v => v.clienta && (v.clienta.id === c.id || normNombre(v.clienta.nombre) === normNombre(c.nombre)));
      return json({ compras: ventas.map(v => ({ fecha: v.fecha, total: totalVenta(v), medio: v.medio, prendas: v.items.map(it => `${it.cantidad > 1 ? it.cantidad + " × " : ""}${it.descripcion}${it.talla ? " " + it.talla : ""}`).join(", ") })).sort((a, b) => b.fecha.localeCompare(a.fecha)) });
    }
    if (accion === "innovacion") return json({ ideas: await leerDoc(store, `innovacion/${amb}`) });
    if (["proveedores", "compras", "gastos", "resultado"].includes(accion) && rol === "ayudante") return negado();
    if (accion === "proveedores") return json({ proveedores: Object.values(await leerDoc(store, `proveedores/${amb}`)) });
    if (accion === "compras") return json({ compras: Object.values(await leerDoc(store, `compras/${amb}`)), proveedores: Object.values(await leerDoc(store, `proveedores/${amb}`)) });
    if (accion === "gastos") return json({ gastos: Object.values(await leerDoc(store, `gastos/${amb}`)) });
    if (accion === "resultado") {
      // Resultado del mes (Horngren): ventas − costo de lo vendido (con el margen promedio) − gastos = ganancia estimada.
      const mes = /^\d{4}-\d{2}$/.test(url.searchParams.get("mes") || "") ? url.searchParams.get("mes") : hoy.slice(0, 7);
      const ini = `${mes}-01`;
      let fin = ini; while (sumarDias(fin, 1).slice(0, 7) === mes) fin = sumarDias(fin, 1);
      const hasta = fin > hoy ? hoy : fin;
      const ventas = hasta >= ini ? await ventasEntre(store, amb, ini, hasta) : [];
      const r = resumir(ventas, {}, ini, hasta, hasta >= ini ? await cierresEntre(store, amb, ini, hasta) : {});
      const a = await leerDoc(store, `ajustes/${amb}`);
      const auto = margenDesdeInventario(await leerInv(store, amb), await leerDoc(store, `precios/${amb}`));
      const margen = a.margen_promedio ? { pct: a.margen_promedio, fuente: "dueña" } : auto ? { pct: auto.pct, fuente: "inventario", prendas: auto.prendas } : null;
      const gastos = Object.values(await leerDoc(store, `gastos/${amb}`)).filter(g => g.fecha.startsWith(mes));
      const compras = Object.values(await leerDoc(store, `compras/${amb}`));
      const total = l => l.reduce((s, x) => s + x.monto, 0);
      const fijos = total(gastos.filter(g => g.fijo));
      const porCat = {}; for (const g of gastos) porCat[g.categoria] = (porCat[g.categoria] || 0) + g.monto;
      const costoVentas = margen ? Math.round(r.neto * (1 - margen.pct / 100)) : null;
      const porPagar = compras.filter(c => !c.pagada);
      const vencidas = porPagar.filter(c => c.vence && c.vence < hoy);
      return json({ mes, desde: ini, hasta, ventas: r.neto, dias_con_ventas: r.dias_con_ventas, dias_con_cierre: r.dias_con_cierre, margen,
        costo_ventas: costoVentas, gastos: total(gastos), gastos_fijos: fijos, gastos_por_categoria: porCat,
        ganancia: margen ? r.neto - costoVentas - total(gastos) : null,
        equilibrio: margen && margen.pct > 0 ? Math.round(fijos / (margen.pct / 100)) : null,
        compras_mes: total(compras.filter(c => c.fecha.startsWith(mes))), por_pagar: total(porPagar), por_pagar_n: porPagar.length, vencidas: total(vencidas), vencidas_n: vencidas.length,
        dias_credito_prom: (() => { const l = compras.filter(c => c.vence && c.fecha.startsWith(mes)); return l.length ? Math.round(l.reduce((s, c) => s + (Date.parse(c.vence) - Date.parse(c.fecha)) / 864e5, 0) / l.length) : null; })() });
    }
    if (accion === "salud") {
      // Salud de los datos (3.12): qué falta o está raro. La ayudante no ve los números de la tienda (ERP).
      const desde30 = sumarDias(hoy, -29);
      const duena = rol !== "ayudante";
      return json(revisarSalud({ hoy, duena, ventas: await ventasEntre(store, amb, desde30, hoy), cierres: await cierresEntre(store, amb, desde30, hoy),
        inv: await leerInv(store, amb), precios: await leerDoc(store, `precios/${amb}`), fiados: await leerFiados(store, amb), clientas: await leerDoc(store, `clientas/${amb}`),
        ajustes: duena ? await leerDoc(store, `ajustes/${amb}`) : {}, gastos: duena ? Object.values(await leerDoc(store, `gastos/${amb}`)) : [],
        compras: duena ? Object.values(await leerDoc(store, `compras/${amb}`)) : [], proveedores: duena ? Object.values(await leerDoc(store, `proveedores/${amb}`)) : [] }));
    }
    if (accion === "inventario") {
      const inv = await leerInv(store, amb);
      const ventas30 = await ventasEntre(store, amb, sumarDias(hoy, -29), hoy);
      const precios = await leerDoc(store, `precios/${amb}`);
      return json({ ambiente: amb, ...analizarInventario(inv, ventas30, precios) });
    }
    let desde = url.searchParams.get("desde") || hoy, hasta = url.searchParams.get("hasta") || desde;
    if (!fechaValida(desde) || !fechaValida(hasta) || desde > hasta) return json({ error: "Fechas inválidas." }, 400);
    if ((Date.parse(hasta) - Date.parse(desde)) / 864e5 > 92) return json({ error: "El período máximo es de 3 meses." }, 400);
    const ventas = await ventasEntre(store, amb, desde, hasta);
    const contadores = await contadoresEntre(store, amb, desde, hasta);
    const cierres = await cierresEntre(store, amb, desde, hasta);
    if (accion === "dia") {
      const cu = await store.get(`cuadre/${amb}/${desde}`, { type: "json" });
      return json({ ambiente: amb, fecha: desde, ventas, contador: contadores[desde] || { se_fueron: 0, wsp_sin_responder: 0 }, cuadre: cu ? (cu.__doc ? cu.datos : cu) : null, cierre: cierres[desde] || null, resumen: resumir(ventas, contadores, desde, hasta, cierres) });
    }
    if (accion === "cuadre") {
      // Lo anotado del día y el último cuadre guardado; el fondo sugerido es el del último cuadre de los 7 días anteriores.
      const cu = await store.get(`cuadre/${amb}/${desde}`, { type: "json" });
      let fondo_sugerido = 0;
      for (let f = sumarDias(desde, -1); f >= sumarDias(desde, -7); f = sumarDias(f, -1)) {
        const p = await store.get(`cuadre/${amb}/${f}`, { type: "json" });
        if (p) { fondo_sugerido = (p.__doc ? p.datos : p).deja_para_manana ?? (p.__doc ? p.datos : p).fondo ?? 0; break; }
      }
      return json({ fecha: desde, esperado: await esperadoCuadre(store, amb, desde), guardado: cu ? (cu.__doc ? cu.datos : cu) : null, fondo_sugerido });
    }
    if (accion === "resumen") {
      const res = { ambiente: amb, resumen: resumir(ventas, contadores, desde, hasta, cierres) };
      if (url.searchParams.get("lista_cierres") === "1") res.cierres = cierres;
      if (url.searchParams.get("cuadres") === "1") {
        const cs = await cuadresEntre(store, amb, desde, hasta);
        res.cuadres = { dias: cs.length, cuadrados: cs.filter(c => c.resultado.efectivo_cuadra && c.resultado.debito_cuadra !== false).length,
          dif_efectivo: cs.reduce((s, c) => s + c.resultado.dif_efectivo, 0), dif_debito: cs.reduce((s, c) => s + (c.resultado.dif_debito || 0), 0),
          lista: cs.map(c => ({ fecha: c.fecha, dif_efectivo: c.resultado.dif_efectivo, efectivo_cuadra: c.resultado.efectivo_cuadra, dif_debito: c.resultado.dif_debito ?? null, debito_cuadra: c.resultado.debito_cuadra ?? null })) };
      }
      return json(res);
    }
    if (accion === "movimientos") return json({ ambiente: amb, movimientos: await movimientosEntre(store, amb, desde, hasta) });
    if (accion === "exportar") {
      await auditar(store, amb, "exportar", disp, `${desde} a ${hasta}`);
      await alertar(vigia, req, "caja-descarga", `Se descargaron las ventas del ${desde} al ${hasta} desde la Caja (${equipo(req)}). Si no fueron ustedes, cambien CLAVE_CAJA en Netlify y vuelvan a publicar la app.`);
      return json({ ambiente: amb, ventas, contadores, cierres });
    }
    return json({ error: "Acción desconocida." }, 400);
  }

  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);
  let datos;
  try { datos = await leerJson(req, 40000); } catch (e) { return json({ error: "Datos inválidos." }, 400); }
  const marcarCambio = () => store.setJSON(`cambios/${amb}`, { t: Date.now() });
  if (soloDuena(datos.accion)) return negado();
  // Si otro celular guardó el mismo documento al mismo tiempo, se repite la operación con los datos nuevos.
  for (let intento = 0; ; intento++) {
    try { return await manejarPost(); }
    catch (e) {
      if (!(e instanceof Conflicto)) throw e;
      if (intento >= 3) return json({ error: "Otro celular estaba guardando al mismo tiempo. Vuelve a intentar." }, 409);
      await esperar(60 + Math.random() * 200);
    }
  }

  async function manejarPost() {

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
    // Nombre para el saludo (queda en el servidor, no en el código público) y reglas del fiado.
    if (datos.fiado_limite != null && !entero(datos.fiado_limite, 0, 5000000)) return json({ error: "Límite inválido." }, 400);
    if (datos.fiado_plazo != null && !entero(datos.fiado_plazo, 1, 365)) return json({ error: "Plazo inválido (1 a 365 días)." }, 400);
    if (datos.meta_dia != null && !entero(datos.meta_dia, 0, 50000000)) return json({ error: "Meta inválida." }, 400);
    if (datos.margen_promedio != null && !entero(datos.margen_promedio, 0, 90)) return json({ error: "Margen inválido (0 a 90%)." }, 400);
    const a = await leerDoc(store, `ajustes/${amb}`);
    if (datos.nombre != null) a.nombre = texto(datos.nombre, 30);
    if (datos.fiado_limite != null) a.fiado_limite = datos.fiado_limite;
    if (datos.fiado_plazo != null) a.fiado_plazo = datos.fiado_plazo;
    if (datos.meta_dia != null) a.meta_dia = datos.meta_dia;
    if (datos.margen_promedio != null) a.margen_promedio = datos.margen_promedio;
    a.cambiado = new Date().toISOString();
    await escribirDoc(store, `ajustes/${amb}`, a);
    await auditar(store, amb, "ajustes", disp, Object.keys(datos).filter(x => x !== "accion").join(","));
    await marcarCambio(); return json({ ok: true, nombre: a.nombre, fiado_limite: a.fiado_limite || 0, fiado_plazo: a.fiado_plazo || 30, meta_dia: a.meta_dia || 0, margen_promedio: a.margen_promedio || 0 });
  }

  // ---------- Clientas (CRM) ----------
  if (datos.accion === "clienta") {
    const d = datos.clienta || {};
    const nombre = texto(d.nombre, 40);
    if (!nombre) return json({ error: "Escribe el nombre o un apodo de la clienta (sin teléfonos ni RUT)." }, 400);
    if (!idCliente(d.id)) return json({ error: "Identificador inválido." }, 400);
    const doc = await leerDoc(store, `clientas/${amb}`);
    const igual = Object.values(doc).find(x => x.id !== d.id && normNombre(x.nombre) === normNombre(nombre));
    if (igual) return json({ error: `Ya existe "${igual.nombre}". Ábrela desde la lista o agrega un apellido o apodo distinto.`, id: igual.id }, 409);
    let c = doc[d.id];
    if (!c) {
      if (Object.keys(doc).length >= 1000) return json({ error: "Se llegó al máximo de 1000 clientas." }, 400);
      c = doc[d.id] = { id: d.id, encargos: [], creada: new Date().toISOString(), dispositivo: disp };
    }
    Object.assign(c, { nombre, tallas: textoNota(d.tallas, 80), gustos: textoNota(d.gustos, 200), recomendada_por: texto(d.recomendada_por, 40), etiquetas: (Array.isArray(d.etiquetas) ? d.etiquetas : []).filter(x => ETIQUETAS_CLIENTA.includes(x)).slice(0, 6), nota: textoNota(d.nota, 200), cambiada: new Date().toISOString() });
    await escribirDoc(store, `clientas/${amb}`, doc);
    await auditar(store, amb, "clienta", disp, c.id);
    await marcarCambio(); return json({ ok: true, clienta: c });
  }
  if (datos.accion === "encargo") {
    // Encargo de una clienta (lo que pidió y no había): se agrega o se cambia su estado.
    const e = datos.encargo || {};
    if (!idCliente(datos.clienta) || !idNota(e.id)) return json({ error: "Datos inválidos." }, 400);
    if (!ESTADOS_ENCARGO.includes(e.estado || "pedido")) return json({ error: "Estado inválido." }, 400);
    if (e.cantidad != null && !entero(e.cantidad, 1, 200)) return json({ error: "Cantidad inválida." }, 400);
    const doc = await leerDoc(store, `clientas/${amb}`);
    const c = doc[datos.clienta];
    if (!c) return json({ error: "Esa clienta no existe." }, 404);
    c.encargos = c.encargos || [];
    let x = c.encargos.find(y => y.id === e.id);
    if (!x) {
      const prenda = texto(e.prenda, 60);
      if (!prenda) return json({ error: "Escribe qué prenda encargó." }, 400);
      if (c.encargos.length >= 100) return json({ error: "Esta clienta tiene demasiados encargos." }, 400);
      x = { id: e.id, prenda, talla: textoTalla(e.talla), cantidad: e.cantidad || 1, estado: "pedido", fecha: hoy, nota: textoNota(e.nota, 120) };
      c.encargos.push(x);
    } else {
      if (e.prenda != null) x.prenda = texto(e.prenda, 60) || x.prenda;
      if (e.talla != null) x.talla = textoTalla(e.talla);
      if (e.cantidad != null) x.cantidad = e.cantidad;
      if (e.nota != null) x.nota = textoNota(e.nota, 120);
      if (e.estado) { x.estado = e.estado; x[`fecha_${e.estado}`] = hoy; }
    }
    await escribirDoc(store, `clientas/${amb}`, doc);
    await auditar(store, amb, "encargo", disp, `${c.id} ${x.estado}`);
    await marcarCambio(); return json({ ok: true, clienta: c });
  }
  if (datos.accion === "borrar_encargo") {
    if (!idCliente(datos.clienta) || !idNota(datos.encargo)) return json({ error: "Datos inválidos." }, 400);
    const doc = await leerDoc(store, `clientas/${amb}`);
    const c = doc[datos.clienta];
    if (!c || !(c.encargos || []).some(y => y.id === datos.encargo)) return json({ error: "Ese encargo no existe." }, 404);
    c.encargos = c.encargos.filter(y => y.id !== datos.encargo);
    await escribirDoc(store, `clientas/${amb}`, doc);
    await auditar(store, amb, "borrar_encargo", disp, c.id);
    await marcarCambio(); return json({ ok: true, clienta: c });
  }
  if (datos.accion === "borrar_clienta") {
    // Si una clienta pide que se borren sus datos, o ya no viene. Queda respaldo en la papelera.
    if (!idCliente(datos.clienta)) return json({ error: "Datos inválidos." }, 400);
    const doc = await leerDoc(store, `clientas/${amb}`);
    const c = doc[datos.clienta];
    if (!c) return json({ error: "Esa clienta no existe." }, 404);
    delete doc[c.id];
    await escribirDoc(store, `clientas/${amb}`, doc);
    await store.setJSON(`papelera/${amb}/clientas/${Date.now()}-${c.id}`, { ...c, borrada_por: disp });
    await auditar(store, amb, "borrar_clienta", disp, c.id);
    await marcarCambio(); return json({ ok: true });
  }

  // ---------- Innovación: qué le parece cada idea a la familia ----------
  if (datos.accion === "idea") {
    if (typeof datos.idea !== "string" || !/^[a-z0-9-]{2,30}$/.test(datos.idea)) return json({ error: "Idea inválida." }, 400);
    if (datos.estado != null && !["", "quiero", "probando", "hecha", "ahora_no"].includes(datos.estado)) return json({ error: "Estado inválido." }, 400);
    const doc = await leerDoc(store, `innovacion/${amb}`);
    const x = doc[datos.idea] = doc[datos.idea] || {};
    if (datos.estado != null) { x.estado = datos.estado; x.fecha = hoy; }
    if (datos.nota != null) x.nota = textoNota(datos.nota, 300);
    if (Object.keys(doc).length > 60) return json({ error: "Demasiadas ideas." }, 400);
    await escribirDoc(store, `innovacion/${amb}`, doc);
    await auditar(store, amb, "idea", disp, `${datos.idea} ${x.estado || ""}`);
    await marcarCambio(); return json({ ok: true, ideas: doc });
  }

  // ---------- Ordenar la tienda (ERP): solo la dueña ----------
  if (datos.accion === "proveedor") {
    const d = datos.proveedor || {};
    const nombre = texto(d.nombre, 50);
    if (!nombre || !idNota(d.id)) return json({ error: "Escribe el nombre del proveedor." }, 400);
    for (const [k, mx] of [["dias_credito", 180], ["dias_entrega", 120], ["descuento_pct", 30], ["descuento_dias", 90]]) if (d[k] != null && !entero(d[k], 0, mx)) return json({ error: "Revisa los números del proveedor." }, 400);
    const doc = await leerDoc(store, `proveedores/${amb}`);
    if (!doc[d.id] && Object.keys(doc).length >= 200) return json({ error: "Se llegó al máximo de 200 proveedores." }, 400);
    doc[d.id] = { ...(doc[d.id] || { creado: new Date().toISOString() }), id: d.id, nombre, vende: textoNota(d.vende, 120), dias_credito: d.dias_credito ?? null, dias_entrega: d.dias_entrega ?? null, descuento_pct: d.descuento_pct ?? null, descuento_dias: d.descuento_dias ?? null, nota: textoNota(d.nota, 200) };
    await escribirDoc(store, `proveedores/${amb}`, doc);
    await auditar(store, amb, "proveedor", disp, d.id);
    await marcarCambio(); return json({ ok: true, proveedor: doc[d.id] });
  }
  if (datos.accion === "borrar_proveedor") {
    if (!idNota(datos.id)) return json({ error: "Datos inválidos." }, 400);
    const doc = await leerDoc(store, `proveedores/${amb}`);
    if (!doc[datos.id]) return json({ error: "Ese proveedor no existe." }, 404);
    await store.setJSON(`papelera/${amb}/proveedores/${Date.now()}-${datos.id}`, { ...doc[datos.id], borrado_por: disp });
    delete doc[datos.id];
    await escribirDoc(store, `proveedores/${amb}`, doc);
    await auditar(store, amb, "borrar_proveedor", disp, datos.id);
    await marcarCambio(); return json({ ok: true });
  }
  if (datos.accion === "compra") {
    const d = datos.compra || {};
    if (!idNota(d.id) || !fechaValida(d.fecha) || d.fecha > hoy || d.fecha < sumarDias(hoy, -400)) return json({ error: "Revisa la fecha de la compra." }, 400);
    if (!entero(d.monto, 1, 50000000)) return json({ error: "Escribe cuánto costó la compra." }, 400);
    if (d.vence != null && d.vence !== "" && (!fechaValida(d.vence) || d.vence < d.fecha)) return json({ error: "La fecha para pagar no puede ser antes de la compra." }, 400);
    if (d.medio != null && d.medio !== "" && !MEDIOS_PAGO_COMPRA.includes(d.medio)) return json({ error: "Medio de pago inválido." }, 400);
    const doc = await leerDoc(store, `compras/${amb}`);
    if (!doc[d.id] && Object.keys(doc).length >= 3000) return json({ error: "Se llegó al máximo de compras guardadas." }, 400);
    const pagada = !!d.pagada;
    doc[d.id] = { ...(doc[d.id] || { creada: new Date().toISOString() }), id: d.id, fecha: d.fecha, proveedor: idNota(d.proveedor) ? d.proveedor : null, detalle: textoNota(d.detalle, 160), monto: d.monto, pagada, vence: pagada ? null : (d.vence || null), fecha_pago: pagada ? (doc[d.id] && doc[d.id].fecha_pago) || d.fecha : null, medio: d.medio || null, nota: textoNota(d.nota, 160) };
    await escribirDoc(store, `compras/${amb}`, doc);
    await auditar(store, amb, "compra", disp, `${d.id} ${d.monto}`);
    await marcarCambio(); return json({ ok: true, compra: doc[d.id] });
  }
  if (datos.accion === "pagar_compra") {
    if (!idNota(datos.id)) return json({ error: "Datos inválidos." }, 400);
    if (datos.medio != null && datos.medio !== "" && !MEDIOS_PAGO_COMPRA.includes(datos.medio)) return json({ error: "Medio de pago inválido." }, 400);
    const doc = await leerDoc(store, `compras/${amb}`);
    const c = doc[datos.id]; if (!c) return json({ error: "Esa compra no existe." }, 404);
    c.pagada = true; c.fecha_pago = hoy; if (datos.medio) c.medio = datos.medio;
    await escribirDoc(store, `compras/${amb}`, doc);
    await auditar(store, amb, "pagar_compra", disp, datos.id);
    await marcarCambio(); return json({ ok: true, compra: c });
  }
  if (datos.accion === "borrar_compra" || datos.accion === "borrar_gasto") {
    const cual = datos.accion === "borrar_compra" ? "compras" : "gastos";
    if (!idNota(datos.id)) return json({ error: "Datos inválidos." }, 400);
    const doc = await leerDoc(store, `${cual}/${amb}`);
    if (!doc[datos.id]) return json({ error: "No existe." }, 404);
    await store.setJSON(`papelera/${amb}/${cual}/${Date.now()}-${datos.id}`, { ...doc[datos.id], borrado_por: disp });
    delete doc[datos.id];
    await escribirDoc(store, `${cual}/${amb}`, doc);
    await auditar(store, amb, datos.accion, disp, datos.id);
    await marcarCambio(); return json({ ok: true });
  }
  if (datos.accion === "gasto") {
    const d = datos.gasto || {};
    if (!idNota(d.id) || !fechaValida(d.fecha) || d.fecha > sumarDias(hoy, 31) || d.fecha < sumarDias(hoy, -400)) return json({ error: "Revisa la fecha del gasto." }, 400);
    if (!CATEGORIAS_GASTO.includes(d.categoria)) return json({ error: "Elige de qué es el gasto." }, 400);
    if (!entero(d.monto, 1, 50000000)) return json({ error: "Escribe cuánto fue el gasto." }, 400);
    const doc = await leerDoc(store, `gastos/${amb}`);
    if (!doc[d.id] && Object.keys(doc).length >= 5000) return json({ error: "Se llegó al máximo de gastos guardados." }, 400);
    doc[d.id] = { id: d.id, fecha: d.fecha, categoria: d.categoria, detalle: textoNota(d.detalle, 120), monto: d.monto, fijo: !!d.fijo };
    await escribirDoc(store, `gastos/${amb}`, doc);
    await auditar(store, amb, "gasto", disp, `${d.id} ${d.monto}`);
    await marcarCambio(); return json({ ok: true, gasto: doc[d.id] });
  }
  if (datos.accion === "copiar_gastos_fijos") {
    // Copia al mes indicado los gastos fijos del mes anterior que todavía no estén (misma categoría y detalle).
    if (typeof datos.mes !== "string" || !/^\d{4}-\d{2}$/.test(datos.mes)) return json({ error: "Mes inválido." }, 400);
    const anterior = sumarDias(`${datos.mes}-01`, -1).slice(0, 7);
    const doc = await leerDoc(store, `gastos/${amb}`);
    const yaEsta = new Set(Object.values(doc).filter(g => g.fecha.startsWith(datos.mes)).map(g => g.categoria + "|" + g.detalle));
    let n = 0;
    for (const g of Object.values(doc).filter(g => g.fijo && g.fecha.startsWith(anterior))) {
      if (yaEsta.has(g.categoria + "|" + g.detalle)) continue;
      const id = ("g" + Date.now().toString(36) + azar(4)).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
      doc[id] = { ...g, id, fecha: `${datos.mes}-${g.fecha.slice(8, 10) > "28" ? "28" : g.fecha.slice(8, 10)}` }; n++;
    }
    if (n) { await escribirDoc(store, `gastos/${amb}`, doc); await auditar(store, amb, "copiar_gastos_fijos", disp, `${datos.mes} ${n}`); await marcarCambio(); }
    return json({ ok: true, copiados: n });
  }

  if (datos.accion === "venta") {
    const error = validarVenta(datos.venta);
    if (error) return json({ error }, 400);
    const v = limpiarVenta(datos.venta);
    v.guardada = new Date().toISOString();
    // La clave incluye el identificador que crea el celular: si se reenvía la misma venta (por ejemplo al volver la conexión), no se duplica.
    v.dispositivo = disp;
    const k = `venta/${amb}/${v.fecha}/${v.id}`;
    // Cada paso queda marcado en la venta (stock_ok, fiado_ok, dia_ok): si algo se corta a medias (por ejemplo, otro
    // celular guardando a la vez) y el celular reenvía la venta, se completan solo los pasos que faltaron, sin duplicar.
    const previa = await store.get(k, { type: "json", consistency: "strong" });
    if (previa && previa.stock_ok && previa.dia_ok && (previa.medio !== "fiado" || previa.fiado_ok)) return json({ ok: true, id: v.id, total: totalVenta(previa), repetida: true });
    const w = previa || v;
    if (!previa) { await store.setJSON(k, w); await auditar(store, amb, "venta", disp, `${w.id} ${totalVenta(w)}`); }
    let avisos = [];
    if (!w.stock_ok) { avisos = await stockPorVenta(store, amb, w, -1, disp); w.stock_ok = true; await store.setJSON(k, w); }
    if (w.medio === "fiado" && !w.fiado_ok) {
      const cid = await fiadoPorVenta(store, amb, w, disp);
      if (!cid) avisos.push("No se pudo anotar el fiado: se llegó al máximo de 300 clientas. Revisa Fiados.");
      else w.fiado.cliente = cid;
      w.fiado_ok = true; await store.setJSON(k, w);
    }
    if (w.clienta && !w.clienta_ok) {
      const cid = await conReintentos(() => asegurarClienta(store, amb, w.clienta, disp));
      if (cid) w.clienta.id = cid;
      w.clienta_ok = true; await store.setJSON(k, w);
    }
    if (!w.dia_ok) { await ventaEnDia(store, amb, w); w.dia_ok = true; await store.setJSON(k, w); }
    await marcarCambio(); return json({ ok: true, id: w.id, total: totalVenta(w), avisos, ...(previa ? { repetida: true } : {}) });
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
    await ventaEnDia(store, amb, v, true);
    if (v.medio === "fiado") {
      let quitadas = [];
      await conReintentos(async () => {
        quitadas = [];
        const fiados = await leerFiados(store, amb);
        for (const c of Object.values(fiados)) {
          const q = c.movimientos.filter(m => m.venta === v.id);
          if (q.length) { c.movimientos = c.movimientos.filter(m => m.venta !== v.id); quitadas.push({ cliente: c.id, nombre: c.nombre, movimientos: q, motivo: "venta borrada" }); }
        }
        await escribirDoc(store, `fiados/${amb}`, fiados);
      });
      for (const q of quitadas) await store.setJSON(`papelera/${amb}/fiados/${Date.now()}-${q.cliente}`, q);
    }
    const kB = `borrados/${amb}/${hoy}`;
    const n = (((await store.get(kB, { type: "json", consistency: "strong" })) || { n: 0 }).n) + 1;
    await store.setJSON(kB, { n });
    if (n >= AVISO_BORRADOS) await alertar(vigia, req, "caja-borrados", `Hoy se borraron ${n} ventas en la Caja (${equipo(req)}). Están en la papelera y se pueden recuperar. Si no fueron ustedes, cambien CLAVE_CAJA en Netlify y vuelvan a publicar la app.`);
    await marcarCambio(); return json({ ok: true });
  }

  if (datos.accion === "codigo") {
    const c = datos.codigo || {};
    if (!codigoValido(c.codigo)) return json({ error: "Código inválido." }, 400);
    if (c.producto != null && !idProducto(c.producto)) return json({ error: "Prenda inválida." }, 400);
    const descripcion = texto(c.descripcion, 80);
    if (!descripcion) return json({ error: "Falta la prenda." }, 400);
    const k = `codigos/${amb}`;
    const cods = await leerDoc(store, k);
    if (!cods[c.codigo] && Object.keys(cods).length >= 3000) return json({ error: "Se llegó al máximo de 3.000 códigos." }, 400);
    if (cods[c.codigo] && rol === "ayudante") return json({ error: "Ese código ya está asociado. Solo la dueña puede cambiarlo." }, 403);
    cods[c.codigo] = { producto: c.producto || null, descripcion, talla: textoTalla(c.talla), fecha: hoy };
    await escribirDoc(store, k, cods);
    await auditar(store, amb, "codigo", disp, `${c.codigo} ${descripcion}`);
    await marcarCambio(); return json({ ok: true, codigo: cods[c.codigo] });
  }

  if (datos.accion === "borrar_codigo") {
    if (!codigoValido(datos.codigo)) return json({ error: "Código inválido." }, 400);
    const k = `codigos/${amb}`;
    const cods = await leerDoc(store, k);
    if (!cods[datos.codigo]) return json({ error: "Ese código no está asociado." }, 404);
    delete cods[datos.codigo];
    await escribirDoc(store, k, cods);
    await auditar(store, amb, "borrar_codigo", disp, datos.codigo);
    await marcarCambio(); return json({ ok: true });
  }

  if (datos.accion === "cierre_dia") {
    const d = datos.cierre || {};
    if (!fechaValida(d.fecha) || d.fecha > hoy || d.fecha < sumarDias(hoy, -7)) return json({ error: "Fecha inválida (hasta 7 días atrás)." }, 400);
    let por_medio = null;
    if (d.por_medio != null) {
      if (typeof d.por_medio !== "object" || Array.isArray(d.por_medio)) return json({ error: "Detalle inválido." }, 400);
      por_medio = {};
      for (const [k, x] of Object.entries(d.por_medio)) {
        if (!MEDIOS_CIERRE.includes(k) || !entero(x, 0, 50000000)) return json({ error: "Monto por medio de pago inválido." }, 400);
        if (x > 0) por_medio[k] = x;
      }
      if (!Object.keys(por_medio).length) por_medio = null;
    }
    const total = por_medio ? Object.values(por_medio).reduce((s, x) => s + x, 0) : d.total;
    if (!entero(total, 0, 50000000)) return json({ error: "Total inválido." }, 400);
    if (d.ventas_n != null && !entero(d.ventas_n, 0, 2000)) return json({ error: "Número de ventas inválido." }, 400);
    const k = `cierre/${amb}/${d.fecha}`;
    const doc = await leerDoc(store, k);
    const nuevo = !doc.fecha;
    for (const x of Object.keys(doc)) delete doc[x];
    Object.assign(doc, { fecha: d.fecha, total, por_medio, ventas_n: d.ventas_n ?? null, nota: textoNota(d.nota, 140), hora: ahoraChile().hora.slice(0, 5), dispositivo: disp });
    await escribirDoc(store, k, doc);
    await auditar(store, amb, nuevo ? "cierre_dia" : "editar_cierre", disp, `${d.fecha} ${total}`);
    await marcarCambio(); return json({ ok: true, cierre: doc });
  }

  if (datos.accion === "borrar_cierre") {
    if (!fechaValida(datos.fecha)) return json({ error: "Fecha inválida." }, 400);
    const k = `cierre/${amb}/${datos.fecha}`;
    const c = await store.get(k, { type: "json" });
    if (!c) return json({ error: "Ese día no tiene cierre anotado." }, 404);
    await store.setJSON(`papelera/${amb}/cierres/${Date.now()}-${datos.fecha}`, { ...(c.__doc ? c.datos : c), borrado_por: disp });
    await store.delete(k);
    await auditar(store, amb, "borrar_cierre", disp, datos.fecha);
    await marcarCambio(); return json({ ok: true });
  }

  if (datos.accion === "cuadre") {
    // Guarda el cuadre del día (si se cuadra de nuevo, queda el último). El esperado lo calcula el servidor.
    const d = datos.cuadre || {};
    if (!fechaValida(d.fecha) || d.fecha > hoy || d.fecha < sumarDias(hoy, -7)) return json({ error: "Fecha inválida (hasta 7 días atrás)." }, 400);
    for (const campo of ["fondo", "salidas", "efectivo_contado"]) if (!entero(d[campo], 0, 50000000)) return json({ error: "Monto inválido." }, 400);
    if (d.debito_maquina != null && !entero(d.debito_maquina, 0, 50000000)) return json({ error: "Monto de débito inválido." }, 400);
    if (d.deja_para_manana != null && !entero(d.deja_para_manana, 0, 50000000)) return json({ error: "Monto inválido." }, 400);
    const esperado = await esperadoCuadre(store, amb, d.fecha);
    const datosC = { fondo: d.fondo, salidas: d.salidas, efectivo_contado: d.efectivo_contado, debito_maquina: d.debito_maquina ?? null };
    const resultado = calcularCuadre(esperado, datosC);
    const k = `cuadre/${amb}/${d.fecha}`;
    const doc = await leerDoc(store, k);
    const veces = (doc.veces || 0) + 1;
    for (const x of Object.keys(doc)) delete doc[x];
    Object.assign(doc, { fecha: d.fecha, hora: ahoraChile().hora.slice(0, 5), ...datosC, deja_para_manana: d.deja_para_manana ?? null, nota: textoNota(d.nota, 140), esperado, resultado, veces, dispositivo: disp });
    await escribirDoc(store, k, doc);
    await auditar(store, amb, "cuadre", disp, `${d.fecha} efectivo ${resultado.dif_efectivo}${resultado.dif_debito != null ? " debito " + resultado.dif_debito : ""}`);
    await marcarCambio(); return json({ ok: true, cuadre: doc });
  }

  if (datos.accion === "contador") {
    const f = datos.fecha || hoy;
    if (!fechaValida(f) || !CONTADORES.includes(datos.campo) || ![1, -1].includes(datos.cambio)) return json({ error: "Datos inválidos." }, 400);
    const k = `contador/${amb}/${f}`;
    const c = await leerDoc(store, k);
    c.se_fueron = c.se_fueron || 0; c.wsp_sin_responder = c.wsp_sin_responder || 0;
    c[datos.campo] = Math.max(0, c[datos.campo] + datos.cambio);
    await escribirDoc(store, k, c);
    await marcarCambio(); return json({ ok: true, contador: c });
  }

  if (datos.accion === "precio") {
    if (!idProducto(datos.producto) || !datos.producto) return json({ error: "Prenda inválida." }, 400);
    const k = `precios/${amb}`;
    const precios = await leerDoc(store, k);
    if (datos.precio === null) delete precios[datos.producto];
    else if (entero(datos.precio, 1, 5000000)) precios[datos.producto] = { precio: datos.precio, fecha: hoy };
    else return json({ error: "Precio inválido." }, 400);
    await escribirDoc(store, k, precios);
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
    await escribirDoc(store, `inventario/${amb}`, inv);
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
    await escribirDoc(store, `inventario/${amb}`, inv);
    if (datos.stock != null && datos.stock !== antes) await registrarMov(store, amb, { tipo: "ajuste", clave: datos.clave, cantidad: datos.stock - antes, nota: texto(datos.nota, 100), dispositivo: disp });
    await auditar(store, amb, "ajuste", disp, `${datos.clave} ${antes}->${x.stock}`);
    if (datos.stock != null && Math.abs(datos.stock - antes) >= AVISO_AJUSTE) await alertar(vigia, req, "caja-ajuste", `En la Caja se ajustó el stock de "${x.descripcion}" de ${antes} a ${x.stock} unidades (${equipo(req)}). Si no fueron ustedes, revisen el inventario y cambien CLAVE_CAJA en Netlify y vuelvan a publicar la app.`);
    await marcarCambio(); return json({ ok: true, item: x });
  }

  if (datos.accion === "quitar_inventario") {
    if (!claveValida(datos.clave)) return json({ error: "Prenda inválida." }, 400);
    const inv = await leerInv(store, amb);
    if (!inv[datos.clave]) return json({ error: "Esa prenda no está en el inventario." }, 404);
    const quitada = { clave: datos.clave, ...inv[datos.clave], quitada_por: disp };
    delete inv[datos.clave];
    await escribirDoc(store, `inventario/${amb}`, inv);
    await store.setJSON(`papelera/${amb}/inventario/${Date.now()}`, quitada);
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
    await escribirDoc(store, `fiados/${amb}`, fiados);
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
      c.movimientos.push({ id: m.id, tipo: m.tipo, monto: m.monto, fecha: m.fecha, hora: ahoraChile().hora, detalle: texto(m.detalle, 80), ...(m.tipo === "abono" && MEDIOS_ABONO.includes(m.medio) ? { medio: m.medio } : {}), dispositivo: disp });
      await escribirDoc(store, `fiados/${amb}`, fiados);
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
    await escribirDoc(store, `fiados/${amb}`, fiados);
    await store.setJSON(`papelera/${amb}/fiados/${Date.now()}-${c.id}`, { cliente: c.id, nombre: c.nombre, movimientos: [m], borrado_por: disp });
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
    const quitada = { ...c, quitada_por: disp };
    delete fiados[c.id];
    await escribirDoc(store, `fiados/${amb}`, fiados);
    await store.setJSON(`papelera/${amb}/fiados/${Date.now()}-${c.id}`, quitada);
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
    const notas = await leerDoc(store, k);
    const antes = notas[n.id];
    if (!antes && Object.keys(notas).length >= 500) return json({ error: "Hay 500 notas: borra las que ya no sirvan." }, 400);
    const ahora = new Date().toISOString();
    notas[n.id] = { id: n.id, tipo: n.tipo, texto: textoN, prenda: prenda && prenda.descripcion ? prenda : null, cantidad: n.cantidad || null, aviso: n.aviso || null,
      hecha: !!n.hecha, fijada: !!n.fijada, creada: antes ? antes.creada : ahora, actualizada: ahora, hecha_el: n.hecha ? (antes && antes.hecha_el) || hoy : null };
    await escribirDoc(store, k, notas);
    await auditar(store, amb, antes ? "editar_nota" : "nota", disp, `${n.tipo} ${n.id}`);
    await marcarCambio(); return json({ ok: true, nota: notas[n.id] });
  }

  if (datos.accion === "borrar_nota") {
    if (!idNota(datos.id)) return json({ error: "Nota inválida." }, 400);
    const k = `notas/${amb}`;
    const notas = await leerDoc(store, k);
    if (!notas[datos.id]) return json({ error: "Esa nota no existe." }, 404);
    const borrada = { ...notas[datos.id], borrada_por: disp };
    delete notas[datos.id];
    await escribirDoc(store, k, notas);
    await store.setJSON(`papelera/${amb}/notas/${Date.now()}-${datos.id}`, borrada);
    await auditar(store, amb, "borrar_nota", disp, datos.id);
    await marcarCambio(); return json({ ok: true });
  }

  return json({ error: "Acción desconocida." }, 400);
  }
};

export const config = { path: "/api/caja" };
