/* App de Angie's Secret (Caja, versión 3).
   Ventas, inventario, precios, notas, fiados, cuadre de caja, meta del día y resumen, guardados en /api/caja (Netlify Blobs).
   Sin internet, la venta queda en el celular y se envía sola cuando vuelve la conexión.
   De las clientas solo guarda el nombre o apodo de quien compra fiado: nunca teléfonos, RUT ni direcciones. */
(() => {
  "use strict";
  const VERSION = "Versión 3.12 · diciembre 2026";
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pesos = n => "$" + Math.round(n || 0).toLocaleString("es-CL");
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
  const slug = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const claveInv = (producto, descripcion, talla) => `${producto || "x-" + slug(descripcion)}|${slug(talla) || "-"}`;
  const guardarLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const leerLocal = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };
  const vibrar = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
  const NOMBRES = { tienda: "Tienda", whatsapp: "WhatsApp", pagina: "Página web", instagram: "Instagram", facebook: "Facebook", otro: "Otro", efectivo: "Efectivo", debito: "Débito", credito: "Crédito", transferencia: "Transferencia", fiado: "Fiado", ninguno: "Sin descuento", bienvenida: "Bienvenida" };
  const TITULOS = { inicio: "Inicio", vender: "Nueva venta", inventario: "Inventario", resumen: "Resumen", mas: "Más", precios: "Precios", notas: "Notas", fiados: "Fiados", clientas: "Clientas", orden: "Ordenar la tienda", innovacion: "Innovación" };
  const DE_MAS = ["precios", "notas", "fiados", "clientas", "orden", "innovacion"];

  // ---------- Fechas de Chile ----------
  function hoyChile() {
    const p = {};
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
    return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
  }
  const sumarDias = (f, n) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const diaSemana = f => new Date(f + "T12:00:00Z").getUTCDay();
  const fechaLarga = f => new Date(f + "T12:00:00Z").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const fechaCorta = f => new Date(f + "T12:00:00Z").toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });
  const INICIAL = ["D", "L", "M", "M", "J", "V", "S"];

  // ---------- Catálogo (viene de /js/datos.js) ----------
  const CATALOGO = [];
  try {
    const cats = Object.fromEntries((typeof CATEGORIAS !== "undefined" ? CATEGORIAS : []).map(c => [c[0], c[1]]));
    for (const p of (typeof PRODUCTOS !== "undefined" ? PRODUCTOS : [])) {
      CATALOGO.push({ id: p.id, n: p.n, tallas: p.tallas || [], extra: cats[p.cat] || "", busca: norm(`${p.n} ${p.k || ""} ${cats[p.cat] || ""} ${(p.para || []).join(" ")}`) });
    }
    for (const g of (typeof PRODUCTOS_TIENDA !== "undefined" ? PRODUCTOS_TIENDA : [])) {
      for (const it of g.items || []) CATALOGO.push({ id: null, n: it.n, tallas: [], extra: `En la tienda · ${g.grupo}`, busca: norm(`${it.n} ${it.k || ""} ${g.grupo}`) });
    }
  } catch (e) { /* si datos.js no cargó, igual se pueden anotar prendas escritas a mano */ }
  const productos = typeof PRODUCTOS !== "undefined" ? PRODUCTOS : [];
  const porId = Object.fromEntries(CATALOGO.filter(p => p.id).map(p => [p.id, p]));

  function buscarCatalogo(q, max = 8) {
    const palabras = norm(q).split(" ").filter(w => w.length > 1);
    if (!palabras.length) return [];
    return CATALOGO.map(p => {
      let puntos = 0;
      for (const w of palabras) {
        const raiz = w.length > 4 ? w.slice(0, -1) : w, raiz2 = w.length > 5 && w.endsWith("es") ? w.slice(0, -2) : raiz; // "calzones" → "calzon", "sostenes" → "sosten"
        if (p.busca.includes(w)) puntos += 2; else if (p.busca.includes(raiz) || p.busca.includes(raiz2)) puntos += 1; else return null;
      }
      if (norm(p.n).startsWith(palabras[0])) puntos += 1;
      return { p, puntos };
    }).filter(Boolean).sort((a, b) => b.puntos - a.puntos || a.p.n.localeCompare(b.p.n)).slice(0, max).map(x => x.p);
  }

  // ---------- Servidor ----------
  // Seguridad: la clave se escribe una vez y se cambia por una sesión firmada de 30 días. El celular guarda solo la sesión.
  try { localStorage.removeItem("angie-caja-clave"); } catch (e) {}
  let sesion = leerLocal("angie-caja-sesion", "");
  let dispositivo = leerLocal("angie-caja-equipo", "");
  if (!/^[a-z0-9]{16,32}$/.test(dispositivo)) { dispositivo = [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, "0")).join(""); guardarLocal("angie-caja-equipo", dispositivo); }
  let precios = leerLocal("angie-caja-precios", {});
  let nombre = leerLocal("angie-caja-nombre", "");
  // Ajustes compartidos: rol de quien entró (dueña o ayudante), reglas del fiado y fecha del último respaldo descargado.
  let ajustes = Object.assign({ rol: "duena", fiado_limite: 0, fiado_plazo: 30, ultimo_respaldo: null, meta_dia: 0, margen_promedio: 0 }, leerLocal("angie-caja-ajustes", {}));
  let codigos = leerLocal("angie-caja-codigos", {});
  const MEDIOS_CIERRE = ["efectivo", "debito", "transferencia", "credito", "fiado", "otro"];
  let cierreHoy; // cierre rápido de hoy: undefined = todavía no se sabe; null = hoy no hay cierre
  const plazo = () => ajustes.fiado_plazo || 30;
  const esDuena = () => ajustes.rol !== "ayudante";
  let inv = leerLocal("angie-caja-inv", { filas: [], resumen: null });
  let invMapa = {};
  const indexarInv = () => { invMapa = Object.fromEntries((inv.filas || []).map(f => [f.clave, f])); };
  indexarInv();
  const stockProducto = id => (inv.filas || []).filter(f => f.producto === id).reduce((s, f) => s + f.stock, 0);
  const costoProducto = id => { const c = (inv.filas || []).filter(f => f.producto === id && f.costo); return c.length ? Math.round(c.reduce((s, f) => s + f.costo, 0) / c.length) : null; };

  class ErrorClave extends Error {}
  async function api(metodo, params, cuerpo) {
    const url = "/api/caja" + (params ? "?" + new URLSearchParams(params) : "");
    const r = await fetch(url, { method: metodo, headers: { "x-sesion": sesion, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    const d = await r.json().catch(() => ({ error: "Respuesta inválida del servidor." }));
    if (r.status === 401 || r.status === 503 || r.status === 429) { if (r.status !== 503) { sesion = ""; try { localStorage.removeItem("angie-caja-sesion"); } catch (e) {} } throw new ErrorClave(d.error || "Vuelve a escribir la clave."); }
    if (!r.ok) { const e = new Error(d.error || "Error del servidor."); e.servidor = true; throw e; }
    return d;
  }
  // Maneja el error de una llamada: pide la clave si la sesión venció, o avisa.
  function fallo(e, que) {
    if (e instanceof ErrorClave) { pedirClave(e.message); return; }
    aviso(`${que}: ${e.servidor ? e.message : "parece que no hay internet."}`, 4500);
  }

  function aviso(texto, ms = 3200) {
    const a = $("#aviso"); a.textContent = texto; a.hidden = false;
    a.style.animation = "none"; void a.offsetWidth; a.style.animation = "";
    clearTimeout(aviso.t); aviso.t = setTimeout(() => { a.hidden = true; }, ms);
  }
  $("#aviso").addEventListener("click", () => { $("#aviso").hidden = true; });

  // Número que sube hasta su valor (los montos se sienten vivos).
  function contar(el, valor, formato = x => Math.round(x).toLocaleString("es-CL")) {
    const desde = +(el.dataset.valor || 0), dur = 650, t0 = performance.now();
    el.dataset.valor = valor;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || desde === valor) { el.textContent = formato(valor); return; }
    const paso = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = formato(desde + (valor - desde) * e); if (k < 1) requestAnimationFrame(paso); };
    requestAnimationFrame(paso);
  }

  function pedirClave(mensaje) {
    $("#app").hidden = true; $("#pantalla-clave").hidden = false;
    $("#mensaje-clave").textContent = mensaje || "";
    cerrarHoja();
    $("#clave").focus();
  }

  // ---------- Ventas pendientes (sin conexión) ----------
  let cola = leerLocal("angie-caja-cola", []);
  let colaNotas = leerLocal("angie-caja-cola-notas", []);
  let notas = leerLocal("angie-caja-notas", []);
  let fiados = leerLocal("angie-caja-fiados", []);
  let clientas = leerLocal("angie-caja-clientas", []); // Clientas (CRM, versión 3.8)
  let salud = leerLocal("angie-caja-salud", null); // Salud de los datos (versión 3.12), guardada hasta 30 minutos
  function estadoConexion() {
    const sin = !navigator.onLine;
    const n = cola.length + colaNotas.length;
    $("#estado-conexion").innerHTML = `<span class="punto${sin ? " sin" : ""}"></span>${sin ? "Sin internet" : n ? `${n} por enviar` : "En línea"}`;
  }
  async function enviarCola() {
    if (colaNotas.length && navigator.onLine) await enviarColaNotas();
    if (!cola.length || !navigator.onLine) { estadoConexion(); return; }
    const quedan = [];
    for (const v of cola) {
      try { await api("POST", null, { accion: "venta", venta: v }); }
      catch (e) {
        if (e instanceof ErrorClave) { quedan.push(v); pedirClave(e.message); }
        else if (e.servidor) { aviso("Una venta guardada en el celular fue rechazada: " + e.message, 6000); }
        else quedan.push(v);
      }
    }
    const enviadas = cola.length - quedan.length;
    cola = quedan; guardarLocal("angie-caja-cola", cola); estadoConexion();
    if (enviadas) { aviso(enviadas > 1 ? `${enviadas} ventas guardadas en el celular se enviaron.` : "La venta guardada en el celular se envió."); if (vistaActual === "inicio") cargarInicio(); }
  }

  // ---------- Navegación ----------
  let vistaActual = "inicio";
  // Historial del navegador: el botón "atrás" del celular cierra la hoja o vuelve a Inicio, en vez de salir de la app.
  let vistaEnHistoria = false, hojaEnHistoria = false, ignorarPop = 0;
  const historia = estado => { try { history.pushState(estado, ""); return true; } catch (e) { return false; } };
  const volverHistoria = () => { try { ignorarPop++; history.back(); } catch (e) { ignorarPop = Math.max(0, ignorarPop - 1); } };
  function ir(vista, opciones = {}) {
    const repetida = vista === vistaActual;
    vistaActual = vista;
    if (!opciones.desdeAtras) {
      if (vista !== "inicio" && !vistaEnHistoria) vistaEnHistoria = historia({ vista });
      else if (vista === "inicio" && vistaEnHistoria && !hojaEnHistoria) { vistaEnHistoria = false; volverHistoria(); }
    }
    const tab = DE_MAS.includes(vista) ? "mas" : vista;
    $$(".tabbar button").forEach(b => b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
    $$("[data-vista]").forEach(s => { s.hidden = s.dataset.vista !== vista; });
    $("#total-fijo").hidden = vista !== "vender";
    $("#titulo-seccion").textContent = TITULOS[vista];
    $("#sub-seccion").textContent = DE_MAS.includes(vista) ? "Más · Angie's Secret" : "Angie's Secret";
    if (!repetida || opciones.recargar !== false) window.scrollTo({ top: 0, behavior: repetida ? "smooth" : "auto" });
    if (vista === "inicio") cargarInicio();
    if (vista === "inventario") { if (opciones.filtro) elegirChip("#filtro-inv", opciones.filtro); cargarInventario(); }
    if (vista === "resumen") cargarResumen();
    if (vista === "precios") cargarPrecios();
    if (vista === "fiados") { if (opciones.filtro) elegirChip("#filtro-fiados", opciones.filtro); cargarFiados(); }
    if (vista === "notas") { if (opciones.filtro) elegirChip("#filtro-notas", opciones.filtro); cargarNotas(); }
    if (vista === "clientas") { if (opciones.filtro) elegirChip("#filtro-clientas", opciones.filtro); cargarClientas(); }
    if (vista === "orden") { if (opciones.filtro) elegirChip("#filtro-orden", opciones.filtro); cargarOrden(); }
    if (vista === "innovacion") cargarInnovacion();
    if (vista === "mas") pintarMenuSalud();
    if (vista !== "innovacion" && "speechSynthesis" in window) try { speechSynthesis.cancel(); } catch (e) {}
    if (vista === "vender" && !lineas.length) setTimeout(() => $("#buscar").focus(), 150);
  }
  $$(".tabbar button").forEach(b => b.addEventListener("click", () => { vibrar(8); ir(b.dataset.tab); }));
  document.addEventListener("click", e => {
    const a = e.target.closest("[data-ir]");
    if (a) { ir(a.dataset.ir, { filtro: a.dataset.filtro }); return; }
    if (e.target.closest("[data-abrir='entrada']")) { hojaEntrada(); return; }
    if (e.target.closest("[data-abrir='cuadre']")) { hojaCuadre(); return; }
    if (e.target.closest("[data-abrir='cierre']")) { hojaCierreDia(); return; }
    if (e.target.closest("[data-ir-cierre]")) { hojaCierreDia(); return; }
  });

  function chips(sel, alCambiar) {
    const cont = $(sel);
    cont.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      cont.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      vibrar(6);
      alCambiar && alCambiar(b.dataset.valor);
    });
    return () => cont.querySelector('[aria-pressed="true"]').dataset.valor;
  }
  const elegirChip = (sel, valor) => $(sel).querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x.dataset.valor === valor ? "true" : "false"));

  // ---------- Hoja que sube desde abajo ----------
  let alCerrarHoja = null, hojaSucia = false;
  function abrirHoja(titulo, html, preparar) {
    detenerCamara(); detenerVoz();
    hojaSucia = false;
    if (!hojaEnHistoria) hojaEnHistoria = historia({ hoja: true });
    $("#hoja-titulo").textContent = titulo;
    const c = $("#hoja-cuerpo");
    c.innerHTML = html; c.onclick = null; c.oninput = null; c.onchange = null; c.scrollTop = 0;
    $("#hoja").classList.remove("cierra"); $("#velo").classList.remove("cierra");
    $("#hoja").hidden = false; $("#velo").hidden = false;
    document.body.style.overflow = "hidden";
    preparar && preparar(c);
  }
  function cerrarHoja(desdeAtras) {
    detenerCamara(); detenerVoz();
    if ($("#hoja").hidden || $("#hoja").classList.contains("cierra")) return;
    if (hojaEnHistoria) { hojaEnHistoria = false; if (desdeAtras !== true) volverHistoria(); }
    $("#hoja").classList.add("cierra"); $("#velo").classList.add("cierra");
    setTimeout(() => { $("#hoja").hidden = true; $("#velo").hidden = true; document.body.style.overflow = ""; }, 200);
    if (alCerrarHoja) { const f = alCerrarHoja; alCerrarHoja = null; f(); }
  }
  // Si ya se escribió algo, un toque fuera de la hoja, deslizarla o el botón "atrás" no la cierran (no se pierde lo escrito).
  // Para salir sin guardar se toca la X.
  function intentarCerrar() {
    if (!hojaSucia) { cerrarHoja(); return; }
    aviso("Tienes datos sin guardar. Toca el botón para guardar, o la X para salir sin guardar.", 4000);
    vibrar([20, 40, 20]);
    const h = $("#hoja"); h.animate && h.animate([{ transform: "translateX(0)" }, { transform: "translateX(-8px)" }, { transform: "translateX(8px)" }, { transform: "translateX(0)" }], { duration: 260 });
  }
  $("#hoja-cerrar").addEventListener("click", () => cerrarHoja());
  $("#velo").addEventListener("click", intentarCerrar);
  document.addEventListener("keydown", e => { if (e.key === "Escape") intentarCerrar(); });
  window.addEventListener("popstate", () => {
    if (ignorarPop > 0) { ignorarPop--; return; }
    if (!$("#hoja").hidden && hojaEnHistoria) {
      if (hojaSucia) { hojaEnHistoria = historia({ hoja: true }); intentarCerrar(); }
      else cerrarHoja(true);
      return;
    }
    if (vistaEnHistoria) { vistaEnHistoria = false; ir("inicio", { desdeAtras: true }); }
  });
  $("#hoja-cuerpo").addEventListener("input", e => { if (!e.target.matches('#ent-buscar, #nota-buscar')) hojaSucia = true; }, true);
  // Deslizar la hoja hacia abajo la cierra.
  (() => {
    let y0 = null;
    const asa = $("#hoja");
    asa.addEventListener("touchstart", e => { if ($("#hoja-cuerpo").scrollTop <= 0 && e.target.closest(".hoja-asa, .hoja-cabeza")) y0 = e.touches[0].clientY; }, { passive: true });
    asa.addEventListener("touchmove", e => { if (y0 === null) return; const d = Math.max(0, e.touches[0].clientY - y0); asa.style.transform = `translateY(${d}px)`; }, { passive: true });
    asa.addEventListener("touchend", e => { if (y0 === null) return; const d = e.changedTouches[0].clientY - y0; y0 = null; asa.style.transform = ""; if (d > 90) intentarCerrar(); });
  })();
  // Contador con botones y número editable.
  const paso = (campo, valor, min = 0) => `<div class="paso" data-campo="${campo}" data-min="${min}"><button type="button" data-d="-1" aria-label="Menos">−</button><input type="number" inputmode="numeric" min="${min}" step="1" value="${valor}" aria-label="${campo}"><button type="button" data-d="1" aria-label="Más">+</button></div>`;
  // Un solo manejador para los botones − y + de todas las hojas (antes se sumaba uno cada vez que se abría una hoja
  // y un toque contaba varias veces).
  $("#hoja-cuerpo").addEventListener("click", e => {
    const b = e.target.closest(".paso [data-d]"); if (!b) return;
    const p = b.closest(".paso"), inp = p.querySelector("input");
    inp.value = Math.max(+p.dataset.min || 0, Math.round(+inp.value || 0) + +b.dataset.d);
    hojaSucia = true;
    vibrar(5); inp.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const valorPaso = (c, campo) => Math.max(0, Math.round(+c.querySelector(`.paso[data-campo="${campo}"] input`).value || 0));

  // ================= INICIO =================
  function saludo() {
    const h = +hoyChile().hora.slice(0, 2);
    const s = h < 12 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
    $("#saludo").innerHTML = `<b>${s}${nombre ? ", " + esc(nombre) : ""}</b>${esc(fechaLarga(hoyChile().fecha))}`;
  }
  function anillo(pct) {
    if (pct === null) { $("#hoy-anillo").innerHTML = ""; return; }
    const r = 22, l = 2 * Math.PI * r, k = Math.min(1, pct);
    $("#hoy-anillo").innerHTML = `<svg viewBox="0 0 54 54"><circle class="fondo" cx="27" cy="27" r="${r}"/><circle class="avance" cx="27" cy="27" r="${r}" stroke-dasharray="${l}" stroke-dashoffset="${l}"/><text x="27" y="31" text-anchor="middle">${Math.round(pct * 100)}%</text></svg>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const a = $("#hoy-anillo .avance"); if (a) a.style.strokeDashoffset = l * (1 - k); }));
  }
  function graficoSemana(porDia, hoy) {
    const dias = [...Array(7)].map((_, i) => sumarDias(hoy, i - 6));
    const vals = dias.map(f => (porDia[f] || {}).neto || 0), max = Math.max(...vals, 1);
    const w = 100 / 7;
    $("#grafico-semana").innerHTML = `<svg viewBox="0 0 100 62" preserveAspectRatio="none" role="img" aria-label="Ventas de los últimos 7 días">${dias.map((f, i) => {
      const h = Math.max(2, (vals[i] / max) * 58);
      return `<rect x="${i * w + w * .2}" y="${62 - h}" width="${w * .6}" height="${h}" rx="1.6" class="${f === hoy ? "hoy" : ""}" style="animation-delay:${i * 45}ms"><title>${esc(fechaLarga(f))}: ${pesos(vals[i])}</title></rect>`;
    }).join("")}</svg><div class="dias-et">${dias.map(f => `<span>${INICIAL[diaSemana(f)]}</span>`).join("")}</div>`;
  }

  async function cargarInicio() {
    saludo();
    const { fecha } = hoyChile();
    $("#fecha-hoy").textContent = fechaCorta(fecha);
    $("#pendientes").innerHTML = cola.map(v => tarjetaVenta(v, true)).join("");
    pintarAlertas();
    if (!$("#lista-hoy").children.length) $("#lista-hoy").innerHTML = `<div class="esqueleto"></div><div class="esqueleto"></div>`;
    try {
      const [d, sem] = await Promise.all([api("GET", { accion: "dia", desde: fecha }), api("GET", { accion: "resumen", desde: sumarDias(fecha, -6), hasta: fecha })]);
      const r = d.resumen;
      contar($("#hoy-monto"), r.neto, pesos);
      contar($("#hoy-ventas"), r.ventas);
      contar($("#hoy-prendas"), r.unidades);
      $("#hoy-promedio").textContent = r.boleta_promedio ? pesos(r.boleta_promedio) : "—";
      const previos = Object.entries(sem.resumen.por_dia).filter(([f, v]) => f !== fecha && v.neto > 0).map(([, v]) => v.neto);
      const prom = previos.length ? previos.reduce((s, x) => s + x, 0) / previos.length : 0;
      anillo(prom ? r.neto / prom : null);
      $("#hoy-comparado").textContent = prom ? `${Math.round(100 * r.neto / prom)}% de un día promedio de esta semana` : "";
      graficoSemana(sem.resumen.por_dia, fecha);
      cierreHoy = d.cierre || null;
      if (cierreHoy) $("#hoy-comparado").textContent = `Según tu cierre de las ${String(cierreHoy.hora || "").slice(0, 5)}` + (prom ? ` · ${Math.round(100 * r.neto / prom)}% de un día promedio` : "");
      pintarCierre(cierreHoy, r.anotado_detalle);
      pintarMeta(r.neto);
      pintarEstadoCuadre(d.cuadre);
      pintarAlertas();
      $("#c-se_fueron").textContent = d.contador.se_fueron || 0;
      $("#c-wsp_sin_responder").textContent = d.contador.wsp_sin_responder || 0;
      $("#lista-hoy").innerHTML = d.ventas.length ? d.ventas.slice().reverse().map((v, i) => tarjetaVenta(v, false, i)).join("") : `<div class="vacio"><img src="/caja/monograma.svg" alt="" width="48" height="48"><p>Todavía no hay ventas anotadas hoy.</p><button type="button" class="enlace" data-ir="vender">Anotar la primera</button></div>`;
    } catch (e) {
      if (e instanceof ErrorClave) return pedirClave(e.message);
      $("#lista-hoy").innerHTML = `<p class="ayuda">No se pudo cargar (¿sin internet?). Las ventas nuevas igual se guardan en el celular.</p>`;
    }
    if (navigator.onLine && (!inv.actualizado || Date.now() - inv.actualizado > 5 * 60e3)) traerInventario().then(pintarAlertas).catch(() => {});
    saludEnFondo();
  }

  let promptInstalar = null;
  const instalada = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  function pintarAlertas() {
    const a = [];
    const ico = n => `<svg class="ico"><use href="#i-${n}"/></svg>`;
    const fl = `<svg class="ico flecha"><use href="#i-flecha"/></svg>`;
    const hoyF = hoyChile().fecha;
    const vencen = notas.filter(n => !n.hecha && n.aviso && n.aviso <= hoyF).sort((x, y) => x.aviso.localeCompare(y.aviso));
    vencen.slice(0, 3).forEach(n => a.push(`<button type="button" class="alerta mal" data-nota="${esc(n.id)}">${ico("campana")}<span><b>${n.aviso < hoyF ? "Atrasado" : "Hoy"}: ${esc(resumenNota(n, 60))}</b>Toca para verlo o marcarlo como hecho.</span>${fl}</button>`));
    if (vencen.length > 3) a.push(`<button type="button" class="alerta mal" data-ir="notas" data-filtro="recordar">${ico("campana")}<span><b>${vencen.length - 3} recordatorios más para hoy</b>Ver todos.</span>${fl}</button>`);
    const deben = fiados.filter(c => c.saldo > 0);
    if (deben.length) {
      const total = deben.reduce((s, c) => s + c.saldo, 0), viejas = deben.filter(c => c.dias > plazo()).length;
      a.push(`<button type="button" class="alerta ${viejas ? "oro" : "info"}" data-ir="fiados" data-filtro="${viejas ? "antiguas" : "deben"}">${ico("fiado")}<span><b>Te deben ${pesos(total)} (${deben.length} clienta${deben.length > 1 ? "s" : ""})</b>${viejas ? `${viejas} cuenta${viejas > 1 ? "s" : ""} pasada${viejas > 1 ? "s" : ""} del plazo de ${plazo()} días.` : "Toca para ver quién debe y anotar abonos."}</span>${fl}</button>`);
    }
    // Encargos de Clientas que ya llegaron: avisar a la clienta.
    const llegaron = clientas.reduce((s, c) => s + (c.encargos || []).filter(e => e.estado === "llego").length, 0);
    if (llegaron) a.push(`<button type="button" class="alerta oro" data-ir="clientas" data-filtro="llego">${ico("clientas")}<span><b>Llegó lo que encargaron ${llegaron} clienta${llegaron > 1 ? "s" : ""}</b>Avísales que pasen a buscarlo.</span>${fl}</button>`);
    const compras = notas.filter(n => !n.hecha && (n.tipo === "comprar" || n.tipo === "falta")).length;
    if (compras) a.push(`<button type="button" class="alerta oro" data-ir="notas" data-filtro="compras">${ico("carro")}<span><b>${compras} cosa${compras > 1 ? "s" : ""} en la lista de compras</b>Ideas de compra y productos que faltan.</span>${fl}</button>`);
    if (cola.length) a.push(`<button type="button" class="alerta oro" data-accion="enviar">${ico("descargar")}<span><b>${cola.length} venta${cola.length > 1 ? "s" : ""} en el celular sin enviar</b>Toca para enviarlas ahora.</span>${fl}</button>`);
    const r = inv.resumen;
    if (r && r.negativos) a.push(`<button type="button" class="alerta mal" data-ir="inventario" data-filtro="reponer">${ico("contar")}<span><b>${r.negativos} prenda${r.negativos > 1 ? "s" : ""} con stock negativo</b>Se vendió más de lo registrado: conviene contar.</span>${fl}</button>`);
    if (r && r.bajo_minimo) a.push(`<button type="button" class="alerta oro" data-ir="inventario" data-filtro="reponer">${ico("inventario")}<span><b>${r.bajo_minimo} prenda${r.bajo_minimo > 1 ? "s" : ""} para reponer</b>Llegaron a su stock mínimo.</span>${fl}</button>`);
    if (r && !r.prendas) a.push(`<button type="button" class="alerta info" data-abrir="entrada">${ico("inventario")}<span><b>Empieza el inventario</b>Anota la mercadería que hay; después se descuenta sola con cada venta.</span>${fl}</button>`);
    const sinPrecio = productos.filter(p => !precios[p.id]).length;
    if (sinPrecio && productos.length) a.push(`<button type="button" class="alerta info" data-ir="precios">${ico("precio")}<span><b>${sinPrecio} prendas del catálogo sin precio</b>Con precio, la venta se anota más rápido y se calcula el margen.</span>${fl}</button>`);
    if (!leerLocal("angie-caja-guia-vista", false)) a.unshift(`<button type="button" class="alerta info" data-accion="guia">${ico("nota")}<span><b>¿Primera vez? Guía rápida de 1 minuto</b>Cómo anotar una venta, la mercadería, los fiados y el cierre del día.</span>${fl}</button>`);
    if (!leerLocal("angie-caja-nuevo-312", false)) a.unshift(`<button type="button" class="alerta oro" data-accion="novedades">${ico("idea")}<span><b>Lo nuevo: Salud de los datos e Inicio más simple</b>La app te dice qué datos faltan o están raros. Toca para ver dónde está cada cosa.</span>${fl}</button>`);
    const hayDatos = (r && r.prendas) || fiados.length || notas.length || +($("#hoy-monto").dataset.valor || 0) > 0 || Object.keys(precios).length > 0;
    const diasRespaldo = ajustes.ultimo_respaldo ? Math.round((Date.parse(hoyF) - Date.parse(ajustes.ultimo_respaldo)) / 864e5) : null;
    if (esDuena() && hayDatos && (diasRespaldo === null || diasRespaldo >= 7)) a.push(`<button type="button" class="alerta info" data-accion="respaldo">${ico("descargar")}<span><b>Descarga el respaldo de la semana</b>${diasRespaldo === null ? "Todavía no hay una copia en el computador." : `La última copia es de hace ${diasRespaldo} días.`} Toca para guardarla.</span>${fl}</button>`);
    const ahora = new Date(), horaCL = +new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "numeric", hourCycle: "h23" }).format(ahora);
    const feriadoHoy = (typeof FERIADOS !== "undefined" ? FERIADOS : {})[hoyF];
    if (cierreHoy === null && horaCL >= 19 && diaSemana(hoyF) !== 0 && feriadoHoy !== "cerrado") a.unshift(`<button type="button" class="alerta oro" data-accion="cierre">${ico("cierre")}<span><b>¿Con cuánto cerraste hoy?</b>Anota el total del día en un solo número. Toma 10 segundos.</span>${fl}</button>`);
    const altasSalud = salud ? salud.hallazgos.filter(h => h.nivel === "alta").length : 0;
    if (altasSalud) a.push(`<button type="button" class="alerta mal" data-accion="salud">${ico("contar")}<span><b>Tus datos: ${altasSalud} ${altasSalud > 1 ? "cosas importantes" : "cosa importante"} por revisar</b>Están ${salud.pct}% completos. Toca para ver qué falta o está raro.</span>${fl}</button>`);
    const ev = eventoCercano();
    if (ev) a.push(`<button type="button" class="alerta oro" data-accion="calendario">${ico("calendario")}<span><b>${ev.dias === 0 ? "Hoy" : ev.dias === 1 ? "Mañana" : `En ${ev.dias} días`}: ${esc(ev.nombre)}</b>${ev.que ? `Prepara: ${esc(ev.que)}.` : "Revisa qué conviene tener."} Toca para ver el calendario.</span>${fl}</button>`);
    if (promptInstalar && !instalada()) a.unshift(`<button type="button" class="alerta info" data-accion="instalar">${ico("instalar")}<span><b>Instala la app en este celular</b>Queda con el ícono AS, como cualquier app.</span>${fl}</button>`);
    $("#alertas").innerHTML = a.join("");
    const bajo = r ? r.bajo_minimo + r.negativos : 0;
    $("#burbuja-inv").hidden = !bajo; $("#burbuja-inv").textContent = bajo;
  }
  $("#alertas").addEventListener("click", e => {
    const nn = e.target.closest("[data-nota]"); if (nn) { const n = notas.find(x => x.id === nn.dataset.nota); if (n) hojaNota(n); return; }
    const b = e.target.closest("[data-accion]"); if (!b) return;
    if (b.dataset.accion === "enviar") enviarCola();
    if (b.dataset.accion === "instalar") instalar();
    if (b.dataset.accion === "guia") hojaGuia();
    if (b.dataset.accion === "respaldo") hojaRespaldo();
    if (b.dataset.accion === "calendario") hojaCalendario();
    if (b.dataset.accion === "cierre") hojaCierreDia();
    if (b.dataset.accion === "novedades") hojaNovedades();
    if (b.dataset.accion === "salud") hojaSalud();
  });
  // ================= SALUD DE LOS DATOS (versión 3.12) =================
  // Una revisión de qué datos faltan o están raros. Solo mira: no cambia ni borra nada. Cada hallazgo dice cuántos son,
  // por qué importa, ejemplos y un botón para ir a corregirlo. El servidor revisa ventas, cierres, inventario, fiados,
  // clientas y los números de la tienda; el celular agrega lo que depende del catálogo y del calendario.
  async function traerSalud(forzar) {
    if (!forzar && salud && salud.rol === ajustes.rol && Date.now() - salud.t < 30 * 60e3) return salud;
    const d = await api("GET", { accion: "salud" });
    salud = { t: Date.now(), rol: ajustes.rol, ...completarSalud(d) };
    guardarLocal("angie-caja-salud", salud);
    return salud;
  }
  function completarSalud(d) {
    const H = d.hallazgos.slice(), c = d.crudo, hoyF = d.hoy;
    const pl = (n, uno, varios) => n === 1 ? uno : varios;
    // Días de atención (no domingos ni feriados cerrados) sin cierre ni ventas en las últimas 2 semanas.
    const atiende = f => diaSemana(f) !== 0 && (typeof FERIADOS === "undefined" || FERIADOS[f] !== "cerrado");
    const dias = Object.keys(c.dias).sort(), conDato = dias.filter(f => c.dias[f].ventas || c.dias[f].cierre);
    let pCierres = null;
    if (!conDato.length) {
      pCierres = 0;
      H.push({ id: "sin_registros", area: "ventas", nivel: "alta", n: 1, titulo: "Todavía no hay ventas ni cierres anotados en los últimos 30 días",
        porque: "Sin esto ningún número de la app sirve: ni el resumen, ni la meta, ni ¿Cuánto gano?. Basta el cierre del día en un solo número; toma 10 segundos.",
        ir: { cierre: true }, ejemplos: [] });
    } else {
      const ini = conDato[0] > sumarDias(hoyF, -14) ? conDato[0] : sumarDias(hoyF, -14);
      const revisar = dias.filter(f => f >= ini && f < hoyF && atiende(f)), faltan = revisar.filter(f => !c.dias[f].ventas && !c.dias[f].cierre);
      if (revisar.length) pCierres = (revisar.length - faltan.length) / revisar.length;
      if (faltan.length) H.push({ id: "dias_sin_cierre", area: "ventas", nivel: faltan.length >= 3 ? "alta" : "media", n: faltan.length,
        titulo: `${faltan.length} ${pl(faltan.length, "día de atención", "días de atención")} sin cierre ni ventas`,
        porque: "Un día sin anotar no es un día sin ventas: el resumen y la meta quedan más bajos de lo real. El cierre se puede anotar hasta 7 días atrás.",
        ir: { cierre: faltan.filter(f => f >= sumarDias(hoyF, -7)).pop() || true }, ejemplos: faltan.slice(-5).reverse().map(f => fechaLarga(f)) });
    }
    // Ventas de prendas que tienen tallas, anotadas sin talla.
    const tieneTallas = id => porId[id] && porId[id].tallas.length;
    let necesitan = 0, sinT = 0;
    for (const [id, [tot, sin]] of Object.entries(c.tallas || {})) if (tieneTallas(id)) { necesitan += tot; sinT += sin; }
    const ejT = (c.sin_talla || []).filter(x => tieneTallas(x.producto)).reverse();
    if (sinT) H.push({ id: "venta_sin_talla", area: "ventas", nivel: "media", n: sinT, titulo: `${sinT} ${pl(sinT, "prenda vendida", "prendas vendidas")} sin talla`,
      porque: "Sin talla, el inventario no descuenta la prenda correcta y no se sabe qué tallas se venden más.",
      ir: { ir: "resumen" }, ejemplos: ejT.slice(0, 5).map(x => `${fechaCorta(x.fecha)} ${x.hora} · ${x.descripcion}`) });
    // Catálogo sin precio y códigos de barras raros.
    const sinPrecio = productos.filter(p => !precios[p.id]);
    if (sinPrecio.length) H.push({ id: "catalogo_sin_precio", area: "inventario", nivel: "media", n: sinPrecio.length,
      titulo: `${sinPrecio.length} de ${productos.length} prendas del catálogo sin precio`,
      porque: "Con precio, la venta se anota más rápido y la app puede calcular el margen y avisar si algo se vende bajo su costo.",
      ir: { ir: "precios" }, ejemplos: sinPrecio.slice(0, 5).map(p => p.n) });
    const cods = Object.entries(codigos);
    const huerfanos = cods.filter(([, v]) => v.producto && !porId[v.producto]);
    if (huerfanos.length) H.push({ id: "codigo_huerfano", area: "inventario", nivel: "media", n: huerfanos.length,
      titulo: `${huerfanos.length} ${pl(huerfanos.length, "código de barras apunta", "códigos de barras apuntan")} a una prenda que ya no está en el catálogo`,
      porque: "Al escanearlo se agrega una prenda que no existe. Asócialo de nuevo a la prenda correcta.", ir: { accion: "codigos" }, ejemplos: huerfanos.slice(0, 5).map(([k, v]) => `${k} · ${v.descripcion}`) });
    const codSinTalla = cods.filter(([, v]) => v.producto && tieneTallas(v.producto) && !v.talla);
    if (codSinTalla.length) H.push({ id: "codigo_sin_talla", area: "inventario", nivel: "baja", n: codSinTalla.length,
      titulo: `${codSinTalla.length} ${pl(codSinTalla.length, "código de barras", "códigos de barras")} sin talla`,
      porque: "Cada talla suele tener su propio código. Con la talla, la venta escaneada queda completa.", ir: { accion: "codigos" }, ejemplos: codSinTalla.slice(0, 5).map(([k, v]) => `${k} · ${v.descripcion}`) });
    // Este celular: ventas sin enviar y respaldo.
    if (cola.length) H.push({ id: "cola", area: "celular", nivel: "alta", n: cola.length, titulo: `${cola.length} ${pl(cola.length, "venta guardada", "ventas guardadas")} solo en este celular`,
      porque: "Mientras no se envían, no cuentan en el resumen ni en el inventario, y se pierden si se borra el celular.", ir: { accion: "enviar" }, ejemplos: [] });
    const dResp = ajustes.ultimo_respaldo ? Math.round((Date.parse(hoyF) - Date.parse(ajustes.ultimo_respaldo)) / 864e5) : null;
    if (esDuena() && conDato.length && (dResp === null || dResp >= 7)) H.push({ id: "respaldo", area: "celular", nivel: "baja", n: 1,
      titulo: dResp === null ? "Todavía no hay respaldo en el computador" : `El último respaldo es de hace ${dResp} días`,
      porque: "Una copia semanal en el computador protege todo lo anotado si algo falla.", ir: { accion: "respaldo" }, ejemplos: [] });
    // Qué tan completos están los datos: promedio simple de las partes que se pueden medir (una parte sin datos para medir no cuenta).
    const partes = [
      { n: "Días con cierre o ventas (últimas 2 semanas)", v: pCierres },
      { n: "Prendas del catálogo con precio", v: productos.length ? (productos.length - sinPrecio.length) / productos.length : null },
      { n: c.inv_filas ? "Prendas del inventario con costo" : "Inventario con costo (sin empezar)", v: c.inv_filas ? c.inv_con_costo / c.inv_filas : 0 },
      { n: "Ventas de prendas con tallas que tienen la talla", v: necesitan ? (necesitan - sinT) / necesitan : null }
    ];
    if (esDuena() && c.margen_conocido !== undefined) partes.push({ n: "Margen y gastos del mes", v: ((c.margen_conocido ? 1 : 0) + (c.gastos_mes ? 1 : 0)) / 2 });
    const medibles = partes.filter(x => x.v !== null);
    const pct = medibles.length ? Math.round(100 * medibles.reduce((s, x) => s + x.v, 0) / medibles.length) : 0;
    const orden = { alta: 0, media: 1, baja: 2 };
    H.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
    return { hoy: hoyF, revisado: d.revisado, hallazgos: H, partes, pct };
  }
  function hojaSalud() {
    abrirHoja("Salud de los datos", `<p class="intro-suave">Revisando tus datos de los últimos 30 días…</p><div class="esqueleto"></div><div class="esqueleto"></div>`);
    traerSalud(true).then(r => { pintarAlertas(); pintarMenuSalud(); if ($("#hoja-titulo").textContent === "Salud de los datos") pintarSalud(r); })
      .catch(e => { if (e instanceof ErrorClave) return pedirClave(e.message); cerrarHoja(); fallo(e, "No se pudo revisar los datos"); });
  }
  function pintarSalud(r) {
    const NIVELES = [["alta", "Importante"], ["media", "Conviene revisar"], ["baja", "Cuando puedas"]];
    const tarjeta = (h, i) => `<div class="salud-item ${h.nivel}">
        <b>${esc(h.titulo)}</b><p>${esc(h.porque)}</p>
        ${h.ejemplos.length ? `<ul>${h.ejemplos.map(e => `<li>${esc(e)}</li>`).join("")}</ul>${h.n > h.ejemplos.length && h.ejemplos.length > 1 ? `<small>y ${h.n - h.ejemplos.length} más</small>` : ""}` : ""}
        <button type="button" class="boton boton-suave chico" data-salud="${i}">Ir a revisarlo</button></div>`;
    const grupos = NIVELES.map(([k, t]) => { const l = r.hallazgos.map((h, i) => [h, i]).filter(([h]) => h.nivel === k); return l.length ? `<h3 class="menu-titulo">${t} (${l.length})</h3>${l.map(([h, i]) => tarjeta(h, i)).join("")}` : ""; }).join("");
    $("#hoja-cuerpo").innerHTML = `
      <div class="salud-pct ${r.pct >= 80 ? "ok" : r.pct >= 50 ? "medio" : "bajo"}"><b>${r.pct}%</b><span>de tus datos están completos</span></div>
      <div class="salud-partes">${r.partes.map(x => `<div class="salud-parte"><span>${esc(x.n)}</span><i><s style="width:${x.v === null ? 0 : Math.round(100 * x.v)}%"></s></i><b>${x.v === null ? "—" : Math.round(100 * x.v) + "%"}</b></div>`).join("")}</div>
      <p class="ayuda">La app solo revisa: no cambia ni borra nada. Cada punto trae un botón para ir a corregirlo.</p>
      ${grupos || `<div class="vacio"><p><b>Todo en orden</b> en lo que la app puede revisar.</p></div>`}
      <details class="explica"><summary>Qué revisa y qué no</summary>
        <p><b>Revisa</b> los últimos 30 días: días sin cierre, ventas a $0, bajo su costo, sin talla o repetidas; cierres menores que lo anotado; stock negativo; prendas sin costo, sin precio o con poco margen; fiados con saldo negativo, sin nombre, repetidos o cerca de 1 año; encargos sin avisar; códigos de barras raros; teléfonos, RUT o correos escritos donde no van${esDuena() ? "; y si faltan el margen, los gastos del mes o fechas de pago de compras" : ""}.</p>
        <p><b>No puede saber</b> si lo anotado es verdad: eso solo lo sabe quien vende. Por eso el cierre de cada día y contar el inventario de vez en cuando son la mejor revisión.</p>
        <p>El porcentaje es el promedio de las barras de arriba. Una barra con «—» todavía no tiene datos para medirse y no cuenta.</p></details>
      <p class="ayuda">Revisado hoy a las ${esc(String(r.revisado || "").slice(0, 5))}. <button type="button" class="enlace" data-salud-otra>Revisar de nuevo</button></p>`;
    $("#hoja-cuerpo").onclick = e => {
      if (e.target.closest("[data-salud-otra]")) { e.stopPropagation(); hojaSalud(); return; }
      const b = e.target.closest("[data-salud]"); if (!b) return;
      e.stopPropagation();
      const d = r.hallazgos[+b.dataset.salud].ir || {};
      cerrarHoja();
      setTimeout(() => {
        if (d.cierre) hojaCierreDia(d.cierre === true ? undefined : d.cierre);
        else if (d.accion === "enviar") enviarCola();
        else if (d.accion === "respaldo") hojaRespaldo();
        else if (d.accion === "codigos") $("#ver-codigos").click();
        else if (d.ir) ir(d.ir, { filtro: d.filtro });
      }, 260);
    };
  }
  function pintarMenuSalud() {
    const m = $("#menu-salud"); if (!m) return;
    if (!salud) { m.textContent = "Qué datos faltan o están raros"; return; }
    const altas = salud.hallazgos.filter(h => h.nivel === "alta").length;
    m.textContent = `${salud.pct}% completos · ${salud.hallazgos.length ? `${salud.hallazgos.length} para revisar${altas ? ` (${altas} importante${altas > 1 ? "s" : ""})` : ""}` : "todo en orden"}`;
  }
  // Se revisa en segundo plano al abrir Inicio, como máximo cada 30 minutos (no gasta datos en cada toque).
  function saludEnFondo() { if (navigator.onLine) traerSalud(false).then(() => { pintarAlertas(); pintarMenuSalud(); }).catch(() => {}); }

  // Lo nuevo de las versiones 3.9 a 3.12, explicado con calma (se muestra hasta que la dueña lo lee).
  function hojaNovedades() {
    guardarLocal("angie-caja-nuevo-312", true); guardarLocal("angie-caja-nuevo-311", true); guardarLocal("angie-caja-nuevo-310", true); guardarLocal("angie-caja-nuevo-39", true);
    abrirHoja("Lo nuevo en tu app", `
      <p class="intro-suave"><b>Inicio ahora es más simple:</b> arriba quedan solo <b>Escanear y vender</b>, <b>Cierre del día</b> y <b>Fiados</b>. Notas, Clientas, Llegó mercadería, Innovación y ¿Cuánto gano? están en la pestaña <b>Más</b> (abajo a la derecha). También puedes llegar a todo tocando <b>Háblame</b> y diciendo adónde quieres ir.</p>
      <button type="button" class="menu-fila" data-novedad-salud><span class="accion-ico a5"><svg class="ico"><use href="#i-contar"/></svg></span><span>Salud de los datos<small>En Más. Revisa qué falta o está raro (días sin cierre, prendas sin costo o sin precio, ventas sin talla, fiados viejos…) y te lleva a corregirlo. No cambia ni borra nada.</small></span><svg class="ico flecha"><use href="#i-flecha"/></svg></button>
      <button type="button" class="menu-fila" data-novedad-escanear><span class="accion-ico a2"><svg class="ico"><use href="#i-codigo"/></svg></span><span>Escanear prenda<small>Apunta la cámara al código de la etiqueta y la prenda se agrega sola a la venta. La primera vez eliges qué prenda es; después la reconoce.</small></span><svg class="ico flecha"><use href="#i-flecha"/></svg></button>
      <button type="button" class="menu-fila" data-ir="innovacion"><span class="accion-ico a3"><svg class="ico"><use href="#i-idea"/></svg></span><span>Innovación<small>Las 5 ideas para vender más. Cada una se puede escuchar.</small></span><svg class="ico flecha"><use href="#i-flecha"/></svg></button>
      <button type="button" class="menu-fila" data-ir="clientas"><span class="accion-ico a1"><svg class="ico"><use href="#i-clientas"/></svg></span><span>Clientas<small>Tallas, gustos y encargos de tus clientas, sin teléfonos.</small></span><svg class="ico flecha"><use href="#i-flecha"/></svg></button>
      ${esDuena() ? `<button type="button" class="menu-fila" data-ir="orden" data-filtro="resultado"><span class="accion-ico a4"><svg class="ico"><use href="#i-ganancia"/></svg></span><span>Ordenar la tienda<small>Proveedores, compras, gastos y ¿cuánto gano?</small></span><svg class="ico flecha"><use href="#i-flecha"/></svg></button>` : ""}
      <div class="explica"><p><b>Háblale como le hablas a una persona.</b> Por ejemplo:</p>
        <ul><li>«Cerré con diez lucas» o «hoy hice 45 mil, 30 en efectivo y 15 con tarjeta».</li><li>«¿Quién me debe?»</li><li>«Llegó ropa».</li><li>«Muéstrame las ideas».</li><li>«¿Cuánto gano?»</li></ul>
        <p>Si no entiende bien, te muestra botones para que elijas. Nada se guarda sin que tú toques «Guardar».</p></div>`, c => {
      c.onclick = e => {
        if (e.target.closest("[data-novedad-salud]")) { e.stopPropagation(); cerrarHoja(); setTimeout(hojaSalud, 260); return; }
        if (e.target.closest("[data-novedad-escanear]")) { e.stopPropagation(); cerrarHoja(); setTimeout(() => escanearVenta(false), 260); return; }
        const b = e.target.closest("[data-ir]"); if (!b) return; e.stopPropagation(); cerrarHoja(); setTimeout(() => ir(b.dataset.ir, { filtro: b.dataset.filtro }), 260);
      };
    });
  }

  function tarjetaVenta(v, pendiente, i = 0) {
    const bruto = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0);
    const etq = [`<span class="etq ${v.medio === "fiado" ? "oro" : "azul"}">${esc(NOMBRES[v.medio] || v.medio)}${v.medio === "fiado" && v.fiado ? " · " + esc(v.fiado.nombre || (fiados.find(c => c.id === v.fiado.cliente) || {}).nombre || "") : ""}</span>`];
    if (v.canal !== "tienda") etq.push(`<span class="etq rosa">${esc(NOMBRES[v.canal] || v.canal)}</span>`);
    if (v.descuento) etq.push(`<span class="etq oro">−${pesos(v.descuento)}</span>`);
    if (v.envio) etq.push(`<span class="etq">envío ${pesos(v.envio)}</span>`);
    if (v.envoltorio) etq.push(`<span class="etq rosa">regalo</span>`);
    if (!v.boleta) etq.push(`<span class="etq rojo">sin boleta</span>`);
    return `<div class="venta" data-id="${esc(v.id)}" data-fecha="${esc(v.fecha)}" style="animation-delay:${Math.min(i, 8) * 40}ms">
      <div class="venta-cabeza"><span>${esc(v.hora)}${v.fecha !== hoyChile().fecha ? ` · ${esc(fechaCorta(v.fecha))}` : ""}</span><b>${pesos(bruto - v.descuento + v.envio)}</b></div>
      <ul>${v.items.map(it => `<li>${it.cantidad} × ${esc(it.descripcion)}${it.talla ? ` · ${esc(it.talla)}` : ""} <span class="ayuda">${pesos(it.precio)}</span></li>`).join("")}</ul>
      <div class="meta">${etq.join("")}${v.nota ? `<span class="etq">${esc(v.nota)}</span>` : ""}</div>
      ${pendiente ? `<p class="pendiente">Guardada en el celular, falta enviarla.</p>` : `<button type="button" class="enlace borrar">Borrar</button>`}
    </div>`;
  }
  $("#lista-hoy").addEventListener("click", async e => {
    const b = e.target.closest(".borrar"); if (!b) return;
    if (b.dataset.seguro !== "1") { b.dataset.seguro = "1"; b.textContent = "¿Seguro? Toca otra vez para borrarla (vuelve al stock)"; vibrar(15); return; }
    const v = b.closest(".venta");
    try { await api("POST", null, { accion: "borrar", id: v.dataset.id, fecha: v.dataset.fecha }); v.classList.add("linea", "sale"); aviso("Venta borrada. Las prendas volvieron al stock."); inv.actualizado = 0; setTimeout(cargarInicio, 250); }
    catch (err) { fallo(err, "No se pudo borrar"); }
  });

  $$("[data-contador]").forEach(b => b.addEventListener("click", async () => {
    vibrar(6);
    const el = $("#c-" + b.dataset.contador);
    el.textContent = Math.max(0, +el.textContent + +b.dataset.cambio); el.classList.remove("salta"); void el.offsetWidth; el.classList.add("salta");
    try {
      const d = await api("POST", null, { accion: "contador", fecha: hoyChile().fecha, campo: b.dataset.contador, cambio: +b.dataset.cambio });
      $("#c-se_fueron").textContent = d.contador.se_fueron; $("#c-wsp_sin_responder").textContent = d.contador.wsp_sin_responder;
    } catch (e) { fallo(e, "No se guardó el contador"); }
  }));

  // ================= VENDER =================
  let lineas = [];
  const canal = chips("#canal", v => { $("#bloque-envio").hidden = v === "tienda"; if (v === "tienda") $("#envio").value = 0; calcular(); });
  // Lista de clientas para el campo "¿Quién compró?" (se llena al tocarlo).
  $("#venta-clienta").addEventListener("focus", () => { $("#lista-clientas-venta").innerHTML = clientas.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).slice(0, 300).map(c => `<option value="${esc(c.nombre)}">`).join(""); });
  const medio = chips("#medio", v => { $("#bloque-clienta").hidden = v === "fiado"; $("#bloque-fiado").hidden = v !== "fiado"; if (v === "fiado") { if (!fiados.length) traerFiados().catch(() => {}); setTimeout(() => $("#fiado-cliente").focus(), 100); } calcular(); });
  // Fiado al vender: se elige una clienta que ya tiene cuenta o se escribe un nombre nuevo.
  let fiadoElegida = null;
  $("#fiado-cliente").addEventListener("input", () => {
    fiadoElegida = null;
    const q = norm($("#fiado-cliente").value);
    const res = q ? fiados.filter(c => norm(c.nombre).includes(q)).slice(0, 5) : [];
    $("#fiado-sug").innerHTML = res.map(c => `<li><button type="button" data-cid="${esc(c.id)}"><span>${esc(c.nombre)}<small>${c.saldo > 0 ? "debe " + pesos(c.saldo) : "al día"}</small></span><i class="mas">✓</i></button></li>`).join("");
    calcular();
  });
  $("#fiado-sug").addEventListener("click", e => {
    const b = e.target.closest("[data-cid]"); if (!b) return;
    const c = fiados.find(x => x.id === b.dataset.cid); if (!c) return;
    fiadoElegida = c; $("#fiado-cliente").value = c.nombre; $("#fiado-sug").innerHTML = ""; vibrar(8); calcular();
  });
  $("#fiado-abono").addEventListener("input", () => { $("#bloque-abono-medio").hidden = !(+$("#fiado-abono").value > 0); calcular(); });
  const abonoMedio = chips("#fiado-abono-medio");
  const descuentoTipo = chips("#descuento", v => { $("#descuento-otro").hidden = v !== "otro"; calcular(); });

  $("#buscar").addEventListener("input", () => {
    const q = $("#buscar").value;
    const res = buscarCatalogo(q);
    $("#resultados").innerHTML = res.map((p, i) => {
      const st = p.id && inv.filas.some(f => f.producto === p.id) ? stockProducto(p.id) : null;
      return `<li><button type="button" data-i="${i}" style="animation-delay:${i * 25}ms"><span>${esc(p.n)}<small>${esc(p.extra)}${p.id && precios[p.id] ? " · " + pesos(precios[p.id].precio) : ""}${st !== null ? ` · ${st} en stock` : ""}</small></span><i class="mas">+</i></button></li>`;
    }).join("") + (q.trim().length > 1 ? `<li><button type="button" data-libre="1"><span>Anotar "${esc(q.trim())}"<small>Prenda escrita a mano</small></span><i class="mas">+</i></button></li>` : "");
    $("#resultados").onclick = e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.libre) agregarLinea({ id: null, n: q.trim().slice(0, 80), tallas: [] });
      else agregarLinea(res[+b.dataset.i]);
      $("#buscar").value = ""; $("#resultados").innerHTML = "";
    };
  });
  $("#otra-prenda").addEventListener("click", () => agregarLinea({ id: null, n: "", tallas: [] }));

  function agregarLinea(p) {
    vibrar(10);
    lineas.push({ key: Math.random().toString(36).slice(2), producto: p.id || null, descripcion: p.n || "", tallas: p.tallas || [], talla: "", cantidad: 1, precio: p.id && precios[p.id] ? precios[p.id].precio : 0, sugerido: !!(p.id && precios[p.id]) });
    pintarLineas();
    const ultima = $$(".linea").pop();
    if (ultima) { ultima.scrollIntoView({ behavior: "smooth", block: "center" }); if (!p.n) ultima.querySelector(".descripcion").focus(); else if (!lineas[lineas.length - 1].precio) ultima.querySelector(".precio").focus(); }
  }

  function chipsTalla(l) {
    return `<div class="tallas" role="radiogroup" aria-label="Talla">${l.tallas.map(t => {
      const f = invMapa[claveInv(l.producto, l.descripcion, t)];
      return `<button type="button" data-talla="${esc(t)}" aria-pressed="${t === l.talla}" class="${f && f.stock <= 0 ? "agotada" : ""}">${esc(t)}${f ? `<small>${f.stock} hay</small>` : ""}</button>`;
    }).join("")}</div>`;
  }
  function pintarLineas() {
    $("#lineas").innerHTML = lineas.map(l => `
      <div class="linea" data-key="${l.key}">
        <div class="linea-cabeza">
          ${l.producto ? `<b>${esc(l.descripcion)}</b>` : `<input class="descripcion" type="text" maxlength="80" value="${esc(l.descripcion)}" placeholder="¿Qué prenda? Ej: pantalón leopardo" aria-label="Prenda">`}
          <button type="button" class="quitar" aria-label="Quitar ${esc(l.descripcion || "prenda")}"><svg class="ico"><use href="#i-cerrar"/></svg></button>
        </div>
        ${l.tallas.length ? chipsTalla(l) : `<input class="talla talla-libre" type="text" maxlength="16" value="${esc(l.talla)}" placeholder="Talla (opcional)" aria-label="Talla">`}
        <div class="linea-fila">
          <div class="linea-precio"><input class="precio" type="number" inputmode="numeric" min="0" step="1" value="${l.precio || ""}" placeholder="Precio" aria-label="Precio por unidad con IVA"></div>
          <div class="paso"><button type="button" data-paso="-1" aria-label="Una menos">−</button><b>${l.cantidad}</b><button type="button" data-paso="1" aria-label="Una más">+</button></div>
        </div>
        ${l.sugerido ? `<span class="sugerido">✓ Precio de lista</span>` : ""}
      </div>`).join("");
    $("#vacio-venta").hidden = lineas.length > 0;
    calcular();
  }

  $("#lineas").addEventListener("click", e => {
    const caja = e.target.closest(".linea"); if (!caja) return;
    const l = lineas.find(x => x.key === caja.dataset.key);
    if (e.target.closest(".quitar")) { caja.classList.add("sale"); vibrar(8); setTimeout(() => { lineas = lineas.filter(x => x !== l); pintarLineas(); }, 200); return; }
    const t = e.target.closest("[data-talla]");
    if (t) { l.talla = l.talla === t.dataset.talla ? "" : t.dataset.talla; vibrar(5); caja.querySelectorAll("[data-talla]").forEach(x => x.setAttribute("aria-pressed", x.dataset.talla === l.talla)); return; }
    const p = e.target.closest("[data-paso]");
    if (p) { l.cantidad = Math.min(500, Math.max(1, l.cantidad + +p.dataset.paso)); vibrar(5); const b = caja.querySelector(".paso b"); b.textContent = l.cantidad; b.classList.remove("salta"); void b.offsetWidth; b.classList.add("salta"); calcular(); }
  });
  $("#lineas").addEventListener("input", e => {
    const caja = e.target.closest(".linea"); if (!caja) return;
    const l = lineas.find(x => x.key === caja.dataset.key);
    if (e.target.classList.contains("precio")) { l.precio = Math.max(0, Math.round(+e.target.value || 0)); if (l.sugerido) { l.sugerido = false; const s = caja.querySelector(".sugerido"); if (s) s.remove(); } }
    if (e.target.classList.contains("talla")) l.talla = e.target.value;
    if (e.target.classList.contains("descripcion")) l.descripcion = e.target.value;
    calcular();
  });
  ["#monto-descuento", "#envio"].forEach(s => $(s).addEventListener("input", calcular));

  function calcularMontos() {
    const bruto = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);
    let descuento = 0, ayuda = "";
    const tipo = descuentoTipo();
    if (tipo === "bienvenida") {
      // Bases versión 2: 10% desde $15.000 y 15% desde $50.000, sobre las prendas y sin el envío.
      const pct = bruto >= 50000 ? 15 : bruto >= 15000 ? 10 : 0;
      descuento = Math.round(bruto * pct / 100);
      ayuda = pct ? `Bienvenida: ${pct}% sobre ${pesos(bruto)}. Revisa en el Excel de registros que el código sea válido y no esté usado.` : "Bajo $15.000 no corresponde descuento de bienvenida.";
    } else if (tipo === "otro") {
      descuento = Math.min(bruto, Math.max(0, Math.round(+$("#monto-descuento").value || 0)));
    }
    const envio = canal() === "tienda" ? 0 : Math.max(0, Math.round(+$("#envio").value || 0));
    return { bruto, descuento, envio, total: bruto - descuento + envio, ayuda };
  }

  function calcular() {
    const m = calcularMontos();
    contar($("#total"), m.total, pesos);
    const u = lineas.reduce((s, l) => s + l.cantidad, 0);
    $("#detalle-total").textContent = lineas.length ? `${u} prenda${u > 1 ? "s" : ""}${m.descuento ? ` · −${pesos(m.descuento)}` : ""}${m.envio ? ` · envío ${pesos(m.envio)}` : ""}` : "Agrega al menos una prenda";
    $("#ayuda-descuento").hidden = !m.ayuda; $("#ayuda-descuento").textContent = m.ayuda;
    const faltan = lineas.filter(l => !l.descripcion.trim() || !(l.precio > 0)).length;
    const esFiado = medio() === "fiado", sinClienta = esFiado && !$("#fiado-cliente").value.trim();
    $("#guardar").disabled = !lineas.length || faltan > 0 || sinClienta;
    $("#guardar").textContent = faltan ? `Falta precio` : sinClienta ? "Falta la clienta" : esFiado ? "Anotar fiado" : "Cobrar";
    if (esFiado) {
      const ab = Math.min(m.total, Math.max(0, Math.round(+$("#fiado-abono").value || 0)));
      const previo = fiadoElegida ? fiadoElegida.saldo : (fiados.find(c => norm(c.nombre) === norm($("#fiado-cliente").value)) || {}).saldo || 0;
      const deuda = previo + m.total - ab, pasa = ajustes.fiado_limite > 0 && deuda > ajustes.fiado_limite;
      $("#fiado-ayuda").textContent = $("#fiado-cliente").value.trim() ? `Queda debiendo ${pesos(m.total - ab)} por esta compra${previo ? `; con lo anterior, ${pesos(deuda)} en total` : ""}.${pasa ? ` Ojo: pasa tu límite de fiado de ${pesos(ajustes.fiado_limite)}.` : ""}` : "";
      $("#fiado-ayuda").classList.toggle("alerta-texto", pasa);
    }
    $("#burbuja-venta").hidden = !u; $("#burbuja-venta").textContent = u;
  }

  function celebrar(total, texto) {
    $("#exito-monto").textContent = pesos(total);
    $("#exito-texto").textContent = texto;
    const x = $("#exito"); x.classList.remove("cierra"); x.hidden = false;
    vibrar([18, 50, 28]);
    clearTimeout(celebrar.t);
    const cerrar = () => { x.classList.add("cierra"); setTimeout(() => { x.hidden = true; }, 230); };
    celebrar.t = setTimeout(cerrar, 1500);
    x.onclick = () => { clearTimeout(celebrar.t); cerrar(); };
  }

  $("#guardar").addEventListener("click", async () => {
    const m = calcularMontos();
    const ahora = hoyChile();
    const fechaElegida = $("#fecha-venta").value;
    const venta = {
      id: (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 20).toLowerCase(),
      fecha: fechaElegida && fechaElegida <= ahora.fecha ? fechaElegida : ahora.fecha,
      hora: fechaElegida && fechaElegida !== ahora.fecha ? "12:00" : ahora.hora,
      canal: canal(), medio: medio(),
      items: lineas.map(l => ({ producto: l.producto, descripcion: l.descripcion.trim(), talla: l.talla.trim(), cantidad: l.cantidad, precio: l.precio })),
      descuento_tipo: descuentoTipo(), descuento: m.descuento, envio: m.envio,
      envoltorio: $("#envoltorio").checked, boleta: $("#boleta").checked, nota: $("#nota").value.trim()
    };
    // Clienta (opcional): para el historial en Clientas. En un fiado, la clienta es la del fiado.
    const nombreC = $("#venta-clienta").value.replace(/\S+@\S+/g, "").replace(/\+?\d[\d .-]{6,}\d/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (nombreC && venta.medio !== "fiado") { const c = clientas.find(x => norm(x.nombre) === norm(nombreC)); venta.clienta = { id: c ? c.id : null, nombre: c ? c.nombre : nombreC }; }
    if (venta.medio === "fiado") {
      const nombreF = $("#fiado-cliente").value.replace(/\S+@\S+/g, "").replace(/\+?\d[\d .-]{6,}\d/g, "").replace(/\s+/g, " ").trim();
      const existente = fiadoElegida || fiados.find(c => norm(c.nombre) === norm(nombreF));
      venta.fiado = { cliente: existente ? existente.id : null, nombre: existente ? existente.nombre : nombreF.slice(0, 40), abono: Math.min(m.total, Math.max(0, Math.round(+$("#fiado-abono").value || 0))) };
      if (venta.fiado.abono > 0) venta.fiado.abono_medio = abonoMedio();
    }
    $("#guardar").disabled = true;
    try {
      const r = await api("POST", null, { accion: "venta", venta });
      celebrar(m.total, venta.medio === "fiado" ? `Fiado anotado a ${venta.fiado.nombre}: queda debiendo ${pesos(m.total - venta.fiado.abono)}` : "Venta guardada");
      if (venta.medio === "fiado") traerFiados().catch(() => {});
      if (venta.clienta || venta.medio === "fiado") traerClientas().catch(() => {});
      if (r.avisos && r.avisos.length) setTimeout(() => aviso(r.avisos.join(" "), 7000), 1600);
      inv.actualizado = 0;
    } catch (e) {
      if (e instanceof ErrorClave) { pedirClave(e.message); $("#guardar").disabled = false; return; }
      if (e.servidor) { $("#mensaje-venta").className = "mensaje mal"; $("#mensaje-venta").textContent = e.message; $("#guardar").disabled = false; return; }
      cola.push(venta); guardarLocal("angie-caja-cola", cola); estadoConexion();
      celebrar(m.total, "Sin internet: quedó guardada en el celular y se enviará sola.");
    }
    limpiarVenta();
  });

  function limpiarVenta() {
    lineas = []; pintarLineas();
    $("#nota").value = ""; $("#venta-clienta").value = ""; $("#bloque-clienta").hidden = false; $("#envoltorio").checked = false; $("#boleta").checked = true;
    $("#monto-descuento").value = ""; $("#envio").value = 0; $("#fecha-venta").value = "";
    elegirChip("#descuento", "ninguno"); elegirChip("#canal", "tienda"); elegirChip("#medio", "efectivo");
    $("#bloque-fiado").hidden = true; $("#fiado-cliente").value = ""; $("#fiado-abono").value = ""; $("#fiado-sug").innerHTML = ""; fiadoElegida = null;
    $("#bloque-abono-medio").hidden = true; elegirChip("#fiado-abono-medio", "efectivo");
    $("#descuento-otro").hidden = true; $("#bloque-envio").hidden = true; $(".mas-detalles").open = false;
    $("#mensaje-venta").textContent = "";
    calcular();
  }

  // ================= INVENTARIO =================
  const filtroInv = chips("#filtro-inv", () => pintarInventario());
  async function traerInventario() {
    const d = await api("GET", { accion: "inventario" });
    inv = { filas: d.filas, resumen: d.resumen, actualizado: Date.now() };
    guardarLocal("angie-caja-inv", inv); indexarInv();
    return inv;
  }
  async function cargarInventario() {
    pintarInventario();
    if (!inv.filas.length && !inv.resumen) $("#lista-inv").innerHTML = `<div class="esqueleto"></div><div class="esqueleto"></div><div class="esqueleto"></div>`;
    try { await traerInventario(); pintarInventario(); pintarAlertas(); }
    catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); if (!inv.resumen) $("#lista-inv").innerHTML = `<p class="ayuda">No se pudo cargar el inventario (¿sin internet?).</p>`; }
  }
  const cifra = (n, t, clase = "", i = 0) => `<div class="cifra ${clase}" style="animation-delay:${i * 40}ms"><b>${n}</b><span>${esc(t)}</span></div>`;
  function pintarInventario() {
    const r = inv.resumen;
    if (!r) return;
    $("#cifras-inv").innerHTML = cifra(r.unidades.toLocaleString("es-CL"), "unidades en la tienda", "destacada") + cifra(pesos(r.valor_costo), "invertido (a costo)", "", 1)
      + cifra(r.valor_precio ? pesos(r.valor_precio) : "—", "si se vendiera todo a precio de lista", "", 2) + cifra(r.bajo_minimo + r.negativos, "para reponer o contar", "", 3);
    const q = norm($("#buscar-inv").value), f = filtroInv();
    const lista = inv.filas.filter(x => (!q || q.split(" ").every(w => norm(`${x.descripcion} ${x.talla}`).includes(w)))
      && (f === "todo" || (f === "reponer" && ((x.minimo && x.stock <= x.minimo) || x.stock < 0)) || (f === "quieto" && x.stock > 0 && !x.vendidas_30) || (f === "a" && x.abc === "A") || (f === "sincosto" && !x.costo)));
    if (!inv.filas.length) {
      $("#lista-inv").innerHTML = `<div class="vacio"><img src="/caja/monograma.svg" alt="" width="56" height="56"><p><b>El inventario está vacío.</b><br>Toca <b>+</b> y anota lo que hay de cada prenda y talla. Desde ahí, cada venta descuenta sola.</p><button type="button" class="boton boton-principal" data-abrir="entrada">Anotar mercadería</button></div>`;
      return;
    }
    $("#lista-inv").innerHTML = lista.map((x, i) => {
      const nivel = x.stock <= 0 ? "cero" : x.minimo && x.stock <= x.minimo ? "bajo" : "";
      const tope = Math.max((x.minimo || 1) * 3, x.stock, 1);
      const etq = [];
      if (x.talla) etq.push(`<span class="etq azul">${esc(x.talla)}</span>`);
      if (x.abc) etq.push(`<span class="etq ${x.abc === "A" ? "rosa" : ""}">Clase ${x.abc}</span>`);
      if (x.margen_pct !== null) etq.push(`<span class="etq ${x.margen_pct < 25 ? "rojo" : "verde"}">margen ${x.margen_pct}%</span>`);
      if (x.cobertura_dias !== null) etq.push(`<span class="etq ${x.cobertura_dias < 14 ? "oro" : ""}">alcanza ~${x.cobertura_dias} días</span>`);
      else if (x.stock > 0) etq.push(`<span class="etq">sin venta en 30 días</span>`);
      if (!x.costo) etq.push(`<span class="etq oro">sin costo</span>`);
      return `<button type="button" class="inv" data-clave="${esc(x.clave)}" style="animation-delay:${Math.min(i, 12) * 25}ms"><div class="inv-info"><b>${esc(x.descripcion)}</b><div class="meta">${etq.join("")}</div><div class="barra-stock"><i class="${nivel}" style="width:${Math.max(4, Math.min(100, 100 * Math.max(0, x.stock) / tope))}%"></i></div></div><div class="inv-stock ${nivel}"><b>${x.stock}</b><span>${x.minimo ? `mín ${x.minimo}` : "stock"}</span></div></button>`;
    }).join("") || `<p class="ayuda">Nada coincide con ese filtro.</p>`;
  }
  $("#buscar-inv").addEventListener("input", pintarInventario);
  $("#lista-inv").addEventListener("click", e => { const b = e.target.closest(".inv"); if (b) hojaAjuste(b.dataset.clave); });

  // Llegó mercadería: elegir prenda y sumar unidades por talla.
  function hojaEntrada(pre, tallaPre) {
    const est = { p: pre || null };
    const cuerpo = () => {
      if (!est.p) return `<p class="ayuda">¿Qué prenda llegó? Búscala en el catálogo, escríbela o lee su código de barras.</p>
        <div class="buscador"><svg class="ico"><use href="#i-buscar"/></svg><input id="ent-buscar" type="search" placeholder="Ej: sostén, calzas, pijama" autocomplete="off" aria-label="Buscar prenda"><div class="buscador-botones"><button type="button" class="boton-icono" id="ent-escanear" aria-label="Leer el código de barras con la cámara"><svg class="ico"><use href="#i-codigo"/></svg></button></div></div>
        <ul class="resultados" id="ent-res"></ul>`;
      const p = est.p;
      const tallas = p.tallas && p.tallas.length ? p.tallas : null;
      return `<div class="elegida"><b>${esc(p.n)}</b>${pre ? "" : `<button type="button" class="enlace" id="ent-cambiar">Cambiar</button>`}</div>
        ${tallas ? `<span class="etiqueta">¿Cuántas llegaron de cada talla?</span><div class="por-talla">${tallas.map(t => { const f = invMapa[claveInv(p.id, p.n, t)]; return `<div class="contador"><span><b>${esc(t)}</b>${f ? ` <small class="ayuda">hay ${f.stock}</small>` : ""}</span>${paso("t-" + slug(t), tallaPre && tallaPre === t ? 1 : 0)}</div>`; }).join("")}</div>`
          : `<div class="dos"><div class="campo"><label for="ent-talla">Talla</label><input id="ent-talla" type="text" maxlength="16" value="${esc(p.talla || "")}" placeholder="Opcional"${p.talla !== undefined && pre ? " readonly" : ""}></div><div class="campo"><label>Cantidad</label>${paso("cantidad", 1, 1)}</div></div>`}
        <div class="dos"><div class="campo"><label for="ent-costo">Costo por unidad ($)</label><input id="ent-costo" type="number" inputmode="numeric" min="0" step="1" placeholder="Lo que se pagó, con IVA"></div><div class="campo"><label>Avisar cuando queden</label>${paso("minimo", (pre && pre.minimo) || 1)}</div></div>
        <div class="campo"><label for="ent-prov">Proveedor (opcional)</label><input id="ent-prov" type="text" maxlength="40" placeholder="Ej: mayorista Patronato"></div>
        <button type="button" class="boton boton-principal" id="ent-guardar">Sumar al inventario</button>
        <p class="ayuda">El costo se promedia con lo que ya había. Sirve para calcular margen e inversión.</p>`;
    };
    const preparar = c => {
      c.onclick = async e => {
        if (e.target.closest("#ent-cambiar")) { est.p = null; c.innerHTML = cuerpo(); c.querySelector("#ent-buscar").focus(); return; }
        if (e.target.closest("#ent-escanear")) { hojaEscaner("Leer código de la prenda", cod => conCodigo(cod, x => hojaEntrada(prendaDeCodigo(x), x.talla))); return; }
        const r = e.target.closest("#ent-res button");
        if (r) { est.p = r.dataset.libre ? { id: null, n: r.dataset.libre, tallas: [] } : est.res[+r.dataset.i]; c.innerHTML = cuerpo(); vibrar(8); return; }
        if (e.target.closest("#ent-guardar")) guardarEntrada(c, est.p);
      };
      c.oninput = e => {
        if (e.target.id !== "ent-buscar") return;
        const q = e.target.value; est.res = buscarCatalogo(q, 6);
        c.querySelector("#ent-res").innerHTML = est.res.map((p, i) => `<li><button type="button" data-i="${i}"><span>${esc(p.n)}<small>${esc(p.extra)}</small></span><i class="mas">+</i></button></li>`).join("")
          + (q.trim().length > 1 ? `<li><button type="button" data-libre="${esc(q.trim().slice(0, 80))}"><span>Anotar "${esc(q.trim())}"<small>Prenda escrita a mano</small></span><i class="mas">+</i></button></li>` : "");
      };
      if (!est.p) setTimeout(() => { const i = c.querySelector("#ent-buscar"); if (i) i.focus(); }, 300);
    };
    abrirHoja("Llegó mercadería", cuerpo(), preparar);
  }
  async function guardarEntrada(c, p) {
    const costo = Math.round(+c.querySelector("#ent-costo").value || 0) || null;
    const minimo = valorPaso(c, "minimo");
    const proveedor = c.querySelector("#ent-prov").value.trim();
    const envios = p.tallas && p.tallas.length
      ? p.tallas.map(t => ({ talla: t, cantidad: valorPaso(c, "t-" + slug(t)) })).filter(x => x.cantidad > 0)
      : [{ talla: c.querySelector("#ent-talla").value.trim(), cantidad: valorPaso(c, "cantidad") }].filter(x => x.cantidad > 0);
    if (!envios.length) { aviso("Indica cuántas unidades llegaron."); return; }
    const b = c.querySelector("#ent-guardar"); b.disabled = true; b.textContent = "Guardando…";
    let total = 0;
    try {
      for (const x of envios) {
        await api("POST", null, { accion: "entrada", producto: p.id || null, descripcion: p.n, talla: x.talla, cantidad: x.cantidad, costo, minimo, proveedor });
        total += x.cantidad;
      }
      cerrarHoja();
      celebrar(total, `unidad${total > 1 ? "es" : ""} sumada${total > 1 ? "s" : ""} al inventario`);
      $("#exito-monto").textContent = "+" + total;
      await traerInventario(); pintarInventario(); pintarAlertas();
    } catch (e) {
      b.disabled = false; b.textContent = "Sumar al inventario";
      if (total) aviso(`Se sumaron ${total} unidades, pero falló el resto. Revisa el inventario.`, 6000);
      fallo(e, "No se pudo guardar");
    }
  }

  // Contar y corregir una prenda.
  function hojaAjuste(clave) {
    const x = invMapa[clave]; if (!x) return;
    const html = `<div class="elegida"><b>${esc(x.descripcion)}${x.talla ? ` · talla ${esc(x.talla)}` : ""}</b><span class="etq">${x.vendidas_30} vendida${x.vendidas_30 === 1 ? "" : "s"} en 30 días</span></div>
      <div class="contador"><span><b>Contaste</b><br><small class="ayuda">El sistema dice ${x.stock}</small></span>${paso("stock", Math.max(0, x.stock))}</div>
      <div class="contador"><span><b>Avisar cuando queden</b></span>${paso("minimo", x.minimo || 0)}</div>
      <div class="dos"><div class="campo"><label for="aj-costo">Costo por unidad ($)</label><input id="aj-costo" type="number" inputmode="numeric" min="0" step="1" value="${x.costo || ""}" placeholder="Sin costo"></div>
      <div class="campo"><label>Precio de lista</label><input type="text" value="${x.precio ? pesos(x.precio) : "Sin precio"}" readonly></div></div>
      ${x.precio && x.costo ? `<p class="ayuda">Margen: ${x.margen_pct}% (${pesos(x.precio - x.costo)} por unidad). ${x.margen_pct < 25 ? "Ojo: con el descuento de bienvenida queda muy poco." : ""}</p>` : ""}
      <div class="campo"><label for="aj-nota">Motivo si no calza (opcional)</label><input id="aj-nota" type="text" maxlength="100" placeholder="Ej: falla de fábrica, se usó de muestra"></div>
      <button type="button" class="boton boton-principal" id="aj-guardar">Guardar</button>
      <div class="fila-botones"><button type="button" class="boton boton-suave" id="aj-mas">Llegó más</button><button type="button" class="boton boton-suave" id="aj-falta">Anotar que falta</button></div>
      <button type="button" class="boton boton-peligro ancho" id="aj-quitar">Quitar del inventario</button>`;
    abrirHoja("Contar y corregir", html, c => {
      c.onclick = async e => {
        if (e.target.closest("#aj-mas")) {
          const cat = x.producto && porId[x.producto];
          cerrarHoja();
          setTimeout(() => hojaEntrada(cat ? { ...cat, tallas: x.talla && cat.tallas.includes(x.talla) ? [x.talla] : cat.tallas, minimo: x.minimo } : { id: null, n: x.descripcion, tallas: [], talla: x.talla, minimo: x.minimo }), 230);
          return;
        }
        if (e.target.closest("#aj-falta")) { cerrarHoja(); setTimeout(() => hojaNota({ tipo: "falta", prenda: { producto: x.producto, descripcion: x.descripcion, talla: x.talla }, cantidad: Math.max(1, (x.minimo || 1) * 2 - Math.max(0, x.stock)) }), 230); return; }
        if (e.target.closest("#aj-quitar")) {
          const b = e.target.closest("#aj-quitar");
          if (b.dataset.seguro !== "1") { b.dataset.seguro = "1"; b.textContent = "¿Seguro? Toca otra vez"; vibrar(15); return; }
          try { await api("POST", null, { accion: "quitar_inventario", clave }); cerrarHoja(); aviso("Prenda quitada del inventario (queda respaldo)."); await traerInventario(); pintarInventario(); pintarAlertas(); }
          catch (err) { fallo(err, "No se pudo quitar"); }
          return;
        }
        if (e.target.closest("#aj-guardar")) {
          const b = c.querySelector("#aj-guardar"); b.disabled = true;
          const stock = valorPaso(c, "stock"), costo = Math.round(+c.querySelector("#aj-costo").value || 0);
          try {
            await api("POST", null, { accion: "ajuste", clave, stock, minimo: valorPaso(c, "minimo"), costo, nota: c.querySelector("#aj-nota").value.trim() });
            cerrarHoja(); vibrar([12, 40, 12]);
            aviso(stock === x.stock ? "Guardado." : `Stock corregido: ${x.stock} → ${stock}.`);
            await traerInventario(); pintarInventario(); pintarAlertas();
          } catch (err) { b.disabled = false; fallo(err, "No se pudo guardar"); }
        }
      };
    });
  }

  const TIPOS = { entrada: "Llegó", venta: "Venta", devolucion: "Venta borrada", ajuste: "Conteo" };
  $("#ver-movimientos").addEventListener("click", async () => {
    abrirHoja("Movimientos (30 días)", `<div class="esqueleto"></div><div class="esqueleto"></div>`);
    try {
      const hoy = hoyChile().fecha;
      const { movimientos } = await api("GET", { accion: "movimientos", desde: sumarDias(hoy, -29), hasta: hoy });
      $("#hoja-cuerpo").innerHTML = movimientos.length ? movimientos.slice().reverse().slice(0, 300).map(m => {
        const x = invMapa[m.clave];
        return `<div class="mov"><span>${esc(x ? x.descripcion + (x.talla ? " · " + x.talla : "") : m.clave)}<small>${esc(TIPOS[m.tipo] || m.tipo)} · ${esc(fechaCorta(m.fecha))} ${esc((m.hora || "").slice(0, 5))}${m.proveedor ? " · " + esc(m.proveedor) : ""}${m.nota ? " · " + esc(m.nota) : ""}</small></span><b class="${m.cantidad > 0 ? "mas" : "menos"}">${m.cantidad > 0 ? "+" : ""}${m.cantidad}</b></div>`;
      }).join("") : `<p class="ayuda">Sin movimientos en los últimos 30 días.</p>`;
    } catch (e) { cerrarHoja(); fallo(e, "No se pudieron cargar los movimientos"); }
  });

  // ================= RESUMEN =================
  const periodo = chips("#periodo", v => { $("#fechas-otro").hidden = v !== "otro"; if (v !== "otro") cargarResumen(); });
  ["#desde", "#hasta"].forEach(s => $(s).addEventListener("change", () => { if ($("#desde").value && $("#hasta").value) cargarResumen(); }));
  function rango() {
    const hoy = hoyChile().fecha, v = periodo();
    if (v === "semana") { const dow = (diaSemana(hoy) + 6) % 7; return [sumarDias(hoy, -dow), hoy]; }
    if (v === "mes") return [hoy.slice(0, 8) + "01", hoy];
    if (v === "mes-anterior") { const ini = hoy.slice(0, 8) + "01"; const fin = sumarDias(ini, -1); return [fin.slice(0, 8) + "01", fin]; }
    return [$("#desde").value || hoy, $("#hasta").value || hoy];
  }
  function diasDeAtencion(desde, hasta) {
    const fer = typeof FERIADOS !== "undefined" ? FERIADOS : {};
    const tope = hoyChile().fecha;
    let n = 0;
    for (let f = desde; f <= hasta && f <= tope; f = sumarDias(f, 1)) {
      if (fer[f] === "cerrado") continue;
      if (diaSemana(f) === 0 && fer[f] !== "medio") continue;
      n++;
    }
    return n;
  }
  const barras = (titulo, pares, clase = "") => {
    const max = Math.max(...pares.map(p => p[1]), 1);
    return `<div class="bloque"><h2>${esc(titulo)}</h2>${pares.length ? `<div class="barras">${pares.map(([a, n, txt], i) => `<div class="barra-h ${clase}"><div><span>${esc(a)}</span><span>${esc(txt)}</span></div><i style="width:${Math.max(3, 100 * n / max)}%;animation-delay:${i * 60}ms"></i></div>`).join("")}</div>` : `<p class="ayuda">Sin datos.</p>`}</div>`;
  };
  function graficoDias(porDia, desde, hasta) {
    const dias = []; for (let f = desde; f <= hasta && dias.length < 93; f = sumarDias(f, 1)) dias.push(f);
    const vals = dias.map(f => (porDia[f] || {}).neto || 0), max = Math.max(...vals, 1), w = 100 / dias.length;
    const cada = Math.ceil(dias.length / 8);
    return `<div class="bloque"><h2>Venta por día</h2><div class="grafico-dias"><svg viewBox="0 0 100 120" preserveAspectRatio="none">${dias.map((f, i) => { const h = Math.max(vals[i] ? 2 : 0.6, (vals[i] / max) * 100); return `<rect x="${i * w + w * .15}" y="${104 - h}" width="${w * .7}" height="${h}" rx="${Math.min(1.5, w * .2)}" class="${diaSemana(f) === 0 ? "dom" : ""}" style="animation-delay:${Math.min(i * 15, 600)}ms"><title>${esc(fechaLarga(f))}: ${pesos(vals[i])}</title></rect>`; }).join("")}</svg></div><div class="dias-et suave">${dias.map((f, i) => `<span>${i % cada === 0 ? esc(fechaCorta(f)) : ""}</span>`).join("")}</div></div>`;
  }
  async function cargarResumen() {
    const [desde, hasta] = rango();
    if (desde > hasta) { $("#resultado-resumen").innerHTML = `<p class="ayuda">La fecha "desde" debe ser anterior a "hasta".</p>`; return; }
    $("#resultado-resumen").innerHTML = `<div class="cifras"><div class="esqueleto"></div><div class="esqueleto"></div><div class="esqueleto"></div><div class="esqueleto"></div></div>`;
    try {
      const { resumen: r, cuadres: cq } = await api("GET", { accion: "resumen", desde, hasta, cuadres: "1" });
      const atencion = diasDeAtencion(desde, hasta);
      const nVentas = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [NOMBRES[k] || k, v, `${v} venta${v > 1 ? "s" : ""}`]);
      const montosMedio = Object.entries(r.por_medio_monto || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k === "sin_detalle" ? "Cierre sin separar" : NOMBRES[k] || k, v, pesos(v)]);
      $("#resultado-resumen").innerHTML = `
        <p class="nota-dato">Del ${esc(fechaLarga(desde))} al ${esc(fechaLarga(hasta))}.</p>
        <div class="cifras">
          ${cifra(pesos(r.neto), "vendido, con descuentos y sin envíos", "destacada")}${cifra(r.ventas, "ventas", "", 1)}${cifra(r.boleta_promedio ? pesos(r.boleta_promedio) : "—", "boleta promedio", "", 2)}
          ${cifra(r.unidades, "prendas vendidas", "", 3)}${cifra(`${r.dias_con_ventas}/${atencion}`, "días con venta anotada", "", 4)}${cifra(r.ventas_detalle ? Math.round(100 * r.con_boleta / r.ventas_detalle) + "%" : "—", "con boleta (de lo anotado)", "", 5)}
          ${cifra(pesos(r.descuentos), `en descuentos (${r.con_descuento_bienvenida} de bienvenida)`, "", 6)}${cifra(r.se_fueron, "se fueron sin atender", "", 7)}${cifra(r.wsp_sin_responder, "WhatsApp sin responder al cierre", "", 8)}
        </div>
        <p class="nota-dato">Un día sin ventas anotadas es un dato que falta, no un día sin ventas.${r.dias_con_cierre ? ` ${r.dias_con_cierre} día${r.dias_con_cierre > 1 ? "s" : ""} con cierre rápido: ahí cuenta el total que anotaste al cerrar. Las prendas y lo más vendido salen solo de lo anotado prenda por prenda.` : ""}</p>
        ${ajustes.meta_dia && atencion ? (() => { const metaP = ajustes.meta_dia * atencion, k = r.neto / metaP; return `<div class="bloque"><h2>Meta del período</h2><div class="meta-barra grande"><i style="width:${Math.max(2, Math.min(100, 100 * k))}%" class="${k >= 1 ? "lista" : ""}"></i></div><p class="ayuda">${pesos(r.neto)} de ${pesos(metaP)} (${Math.round(100 * k)}%): ${pesos(ajustes.meta_dia)} por cada uno de los ${atencion} días de atención.</p></div>`; })() : ""}
        ${cq && cq.dias ? `<div class="bloque"><h2>Cuadres de caja</h2><p class="ayuda">${cq.cuadrados} de ${cq.dias} día${cq.dias > 1 ? "s" : ""} cuadrado${cq.dias > 1 ? "s" : ""} · diferencia acumulada en efectivo: <b class="${cq.dif_efectivo < 0 ? "texto-mal" : ""}">${cq.dif_efectivo > 0 ? "+" : ""}${pesos(cq.dif_efectivo)}</b>${cq.dif_debito ? ` · en débito: <b class="${cq.dif_debito < 0 ? "texto-mal" : ""}">${cq.dif_debito > 0 ? "+" : ""}${pesos(cq.dif_debito)}</b>` : ""}</p>${cq.lista.filter(c => !c.efectivo_cuadra || c.debito_cuadra === false).map(c => `<div class="fila-dato"><span>${esc(fechaCorta(c.fecha))}</span><b class="texto-mal">${!c.efectivo_cuadra ? `efectivo ${c.dif_efectivo > 0 ? "sobran " : "faltan "}${pesos(Math.abs(c.dif_efectivo))}` : ""}${c.debito_cuadra === false ? ` débito ${c.dif_debito > 0 ? "sobran " : "faltan "}${pesos(Math.abs(c.dif_debito))}` : ""}</b></div>`).join("")}</div>` : ""}
        ${graficoDias(r.por_dia, desde, hasta)}
        ${barras("Por canal", nVentas(r.por_canal))}
        ${barras("Por medio de pago", montosMedio.length ? montosMedio : nVentas(r.por_medio), "azul")}
        <div class="bloque"><h2>Lo que más se vende</h2>${r.productos.length ? `<ol class="top">${r.productos.map(([k, v]) => `<li><span>${esc(k)} <small class="ayuda">(${v.unidades})</small></span><b>${pesos(v.monto)}</b></li>`).join("")}</ol>` : `<p class="ayuda">Sin datos.</p>`}</div>`;
    } catch (e) {
      if (e instanceof ErrorClave) return pedirClave(e.message);
      $("#resultado-resumen").innerHTML = `<p class="ayuda">${esc(e.servidor ? e.message : "No se pudo cargar (¿sin internet?).")}</p>`;
    }
  }

  // ---------- Descargas (CSV con ; para Excel en Chile) ----------
  const celda = v => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  function descargar(nombre, filas) {
    const csv = "﻿" + filas.map(f => f.map(celda).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = nombre; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  $("#exportar").addEventListener("click", async () => {
    const [desde, hasta] = rango();
    try {
      const { ventas, cierres = {} } = await api("GET", { accion: "exportar", desde, hasta });
      const listaCierres = Object.values(cierres).sort((x, y) => x.fecha.localeCompare(y.fecha));
      const bajarCierres = () => descargar(`cierres_${desde}_${hasta}.csv`, [["fecha", "hora", "total", ...MEDIOS_CIERRE, "ventas", "nota"],
        ...listaCierres.map(c => [c.fecha, c.hora, c.total, ...MEDIOS_CIERRE.map(m => c.por_medio ? c.por_medio[m] || 0 : ""), c.ventas_n ?? "", c.nota])]);
      if (listaCierres.length) setTimeout(bajarCierres, ventas.length ? 1200 : 0);
      if (!ventas.length) { if (!listaCierres.length) aviso("No hay ventas en ese período."); return; }
      descargar(`ventas_${desde}_${hasta}.csv`, [["id_venta", "fecha", "hora", "canal", "medio_pago", "subtotal", "descuento_tipo", "descuento", "envio", "total", "envoltorio", "boleta", "nota"],
        ...ventas.map(v => { const sub = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0); return [v.id, v.fecha, v.hora, v.canal, v.medio, sub, v.descuento_tipo, v.descuento, v.envio, sub - v.descuento + v.envio, v.envoltorio ? "si" : "no", v.boleta ? "si" : "no", v.nota]; })]);
      setTimeout(() => descargar(`venta_detalle_${desde}_${hasta}.csv`, [["id_venta", "linea", "producto_id", "descripcion", "talla", "cantidad", "precio_unitario", "subtotal"],
        ...ventas.flatMap(v => v.items.map((it, i) => [v.id, i + 1, it.producto || "", it.descripcion, it.talla, it.cantidad, it.precio, it.cantidad * it.precio]))]), 600);
    } catch (e) { fallo(e, "No se pudo descargar"); }
  });
  $("#exportar-inv").addEventListener("click", () => {
    if (!inv.filas.length) { aviso("El inventario está vacío."); return; }
    descargar(`inventario_${hoyChile().fecha}.csv`, [["clave", "producto_id", "descripcion", "talla", "stock", "minimo", "costo_unitario", "precio_lista", "margen_pct", "vendidas_30_dias", "dias_de_stock", "clase_abc", "valor_a_costo"],
      ...inv.filas.map(x => [x.clave, x.producto || "", x.descripcion, x.talla, x.stock, x.minimo, x.costo || "", x.precio || "", x.margen_pct ?? "", x.vendidas_30, x.cobertura_dias ?? "", x.abc || "", x.valor_costo])]);
  });

  // ================= PRECIOS =================
  async function cargarPrecios() {
    pintarPrecios();
    try { precios = (await api("GET", { accion: "precios" })).precios || {}; guardarLocal("angie-caja-precios", precios); }
    catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); }
    pintarPrecios();
  }
  function pintarPrecios() {
    const con = productos.filter(p => precios[p.id]).length;
    $("#cifras-precios").innerHTML = cifra(`${con} de ${productos.length}`, "prendas del catálogo con precio", "destacada") + cifra(productos.length ? Math.round(100 * con / productos.length) + "%" : "—", "del catálogo listo", "", 1);
    $("#menu-precios").textContent = `${con} de ${productos.length} con precio`;
    const q = norm($("#buscar-precio").value), solo = $("#solo-sin-precio").checked;
    const lista = productos.filter(p => (!q || q.split(" ").every(w => norm(`${p.n} ${p.k || ""}`).includes(w))) && (!solo || !precios[p.id])).slice(0, 60);
    $("#lista-precios").innerHTML = lista.map(p => {
      const costo = costoProducto(p.id), pr = precios[p.id] && precios[p.id].precio;
      const margen = pr && costo ? Math.round(100 * (pr - costo) / pr) : null;
      return `<div class="precio-fila"><div><b>${esc(p.n)}</b><small>${pr ? `Guardado el ${esc(fechaCorta(precios[p.id].fecha))}` : "Sin precio"}${costo ? ` · costo ${pesos(costo)}` : ""}${margen !== null ? ` · <span class="etq ${margen < 25 ? "rojo" : "verde"}">margen ${margen}%</span>` : ""}</small></div><input type="number" inputmode="numeric" min="1" step="1" data-producto="${esc(p.id)}" value="${pr || ""}" aria-label="Precio de ${esc(p.n)}" placeholder="$"></div>`;
    }).join("") + (lista.length ? "" : `<p class="ayuda">No hay prendas con esa búsqueda.</p>`) + (lista.length === 60 ? `<p class="ayuda">Se muestran las primeras 60: busca para encontrar otras.</p>` : "");
  }
  $("#buscar-precio").addEventListener("input", pintarPrecios);
  $("#solo-sin-precio").addEventListener("change", pintarPrecios);
  $("#lista-precios").addEventListener("change", async e => {
    const inp = e.target.closest("input[data-producto]"); if (!inp) return;
    const valor = inp.value.trim() === "" ? null : Math.round(+inp.value);
    if (valor !== null && !(valor > 0)) { aviso("El precio debe ser mayor que cero."); return; }
    try {
      precios = (await api("POST", null, { accion: "precio", producto: inp.dataset.producto, precio: valor })).precios;
      guardarLocal("angie-caja-precios", precios);
      inp.classList.add("guardado"); vibrar(8);
      const con = productos.filter(p => precios[p.id]).length;
      $("#menu-precios").textContent = `${con} de ${productos.length} con precio`;
      aviso(valor === null ? "Precio borrado." : `Precio guardado: ${pesos(valor)}`, 1600);
    } catch (err) { fallo(err, "No se pudo guardar el precio"); }
  });
  $("#exportar-precios").addEventListener("click", () => {
    descargar(`precios_${hoyChile().fecha}.csv`, [["producto_id", "nombre", "precio_con_iva", "fecha"], ...productos.filter(p => precios[p.id]).map(p => [p.id, p.n, precios[p.id].precio, precios[p.id].fecha])]);
  });

  // ================= NOTAS =================
  // Recordatorios (con día de aviso), ideas de compra, productos que faltan y notas libres. Las ve toda la familia.
  const TIPO_NOTA = { recordar: { n: "Recordar", ico: "campana" }, comprar: { n: "Idea de compra", ico: "carro" }, falta: { n: "Falta producto", ico: "alerta" }, nota: { n: "Nota", ico: "nota" } };
  const nuevaId = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 20).toLowerCase();
  const resumenNota = (n, max = 80) => { const p = n.prenda ? `${n.prenda.descripcion}${n.prenda.talla ? " " + n.prenda.talla : ""}${n.cantidad ? " ×" + n.cantidad : ""}` : ""; const t = [p, n.texto].filter(Boolean).join(" · ").replace(/\s+/g, " "); return t.length > max ? t.slice(0, max - 1) + "…" : t; };
  const filtroNotas = chips("#filtro-notas", () => pintarNotas());
  function guardarNotasLocal() { guardarLocal("angie-caja-notas", notas); pintarBurbujaNotas(); }
  function pintarBurbujaNotas() {
    const hoyF = hoyChile().fecha;
    const urgentes = notas.filter(n => !n.hecha && n.aviso && n.aviso <= hoyF).length;
    const pend = notas.filter(n => !n.hecha).length;
    $("#burbuja-notas").hidden = !urgentes && !pend; $("#burbuja-notas").textContent = urgentes || pend;
    $("#burbuja-notas").style.background = urgentes ? "" : "var(--noche-3)";
    $("#menu-notas").textContent = pend ? `${pend} pendiente${pend > 1 ? "s" : ""}${urgentes ? ` · ${urgentes} para hoy` : ""}` : "Recordatorios, ideas de compra y lo que falta";
  }
  async function traerNotas() {
    const d = await api("GET", { accion: "notas" });
    // Las que están en la cola del celular mandan sobre las del servidor.
    const locales = Object.fromEntries(colaNotas.filter(o => o.nota).map(o => [o.nota.id, o.nota]));
    const borradas = new Set(colaNotas.filter(o => o.borrar).map(o => o.borrar));
    notas = d.notas.filter(n => !borradas.has(n.id)).map(n => locales[n.id] || n);
    for (const id in locales) if (!notas.some(n => n.id === id)) notas.push(locales[id]);
    guardarNotasLocal();
  }
  async function cargarNotas() {
    pintarNotas();
    try { await traerNotas(); pintarNotas(); } catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); }
  }
  function ordenNotas(a, b) {
    if (a.hecha !== b.hecha) return a.hecha ? 1 : -1;
    if (a.fijada !== b.fijada) return a.fijada ? -1 : 1;
    if (!a.hecha && (a.aviso || b.aviso)) return (a.aviso || "9999").localeCompare(b.aviso || "9999");
    return (b.hecha ? (b.hecha_el || "").localeCompare(a.hecha_el || "") : 0) || (b.actualizada || "").localeCompare(a.actualizada || "");
  }
  function pintarNotas() {
    const hoyF = hoyChile().fecha;
    const pend = notas.filter(n => !n.hecha);
    $("#cifras-notas").innerHTML = cifra(pend.length, "pendientes", "destacada") + cifra(pend.filter(n => n.aviso && n.aviso <= hoyF).length, "para hoy o atrasadas", "", 1) + cifra(pend.filter(n => n.tipo === "comprar" || n.tipo === "falta").length, "en la lista de compras", "", 2);
    const f = filtroNotas(), q = norm($("#buscar-nota").value);
    const lista = notas.filter(n => (f === "hechas" ? n.hecha : !n.hecha) && (f === "pendientes" || f === "hechas" || (f === "compras" ? n.tipo === "comprar" || n.tipo === "falta" : n.tipo === f))
      && (!q || q.split(" ").every(w => norm(resumenNota(n, 999)).includes(w)))).sort(ordenNotas);
    $("#acciones-compras").hidden = !(f === "compras" && lista.length);
    $("#lista-notas").innerHTML = lista.map((n, i) => {
      const meta = [`<span class="etq ${n.tipo === "recordar" ? "rosa" : n.tipo === "comprar" ? "verde" : n.tipo === "falta" ? "oro" : "azul"}">${TIPO_NOTA[n.tipo].n}</span>`];
      if (n.prenda) meta.push(`<span class="etq">${esc(n.prenda.descripcion)}${n.prenda.talla ? " · " + esc(n.prenda.talla) : ""}</span>`);
      if (n.cantidad) meta.push(`<span class="etq azul">${n.cantidad} u.</span>`);
      if (n.aviso) meta.push(`<span class="etq ${!n.hecha && n.aviso < hoyF ? "rojo" : !n.hecha && n.aviso === hoyF ? "rosa" : ""}">${n.aviso === hoyF ? "hoy" : n.aviso < hoyF && !n.hecha ? "atrasado · " + esc(fechaCorta(n.aviso)) : esc(fechaCorta(n.aviso))}</span>`);
      if (n.hecha && n.hecha_el) meta.push(`<span class="etq">hecha el ${esc(fechaCorta(n.hecha_el))}</span>`);
      if (colaNotas.some(o => o.nota && o.nota.id === n.id)) meta.push(`<span class="etq oro">por enviar</span>`);
      return `<div class="nota t-${n.tipo}${n.hecha ? " hecha" : ""}" data-id="${esc(n.id)}" style="animation-delay:${Math.min(i, 12) * 25}ms">
        <button type="button" class="marcar" aria-label="${n.hecha ? "Marcar como pendiente" : "Marcar como hecha"}"><svg class="ico" viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></button>
        <button type="button" class="nota-cuerpo">${n.texto ? `<span class="nota-texto">${esc(n.texto)}</span>` : ""}<span class="meta">${meta.join("")}</span></button>
        ${n.fijada ? `<svg class="ico fijada"><use href="#i-chincheta"/></svg>` : ""}
      </div>`;
    }).join("") || `<div class="vacio"><img src="/caja/monograma.svg" alt="" width="56" height="56"><p>${f === "hechas" ? "Todavía no hay notas hechas." : notas.length ? "Nada pendiente aquí." : "Anota lo que no quieras olvidar: un recordatorio, una idea de compra o una prenda que falta."}</p>${f === "hechas" ? "" : `<button type="button" class="boton boton-principal" id="primera-nota">Nueva nota</button>`}</div>`;
  }
  $("#buscar-nota").addEventListener("input", pintarNotas);
  $("#lista-notas").addEventListener("click", e => {
    if (e.target.closest("#primera-nota")) { hojaNota({ tipo: filtroNotas() === "recordar" ? "recordar" : filtroNotas() === "compras" ? "comprar" : "nota" }); return; }
    const caja = e.target.closest(".nota"); if (!caja) return;
    const n = notas.find(x => x.id === caja.dataset.id); if (!n) return;
    if (e.target.closest(".marcar")) {
      vibrar(n.hecha ? 8 : [10, 30, 10]);
      caja.classList.toggle("hecha");
      setTimeout(() => guardarNota({ ...n, hecha: !n.hecha }, n.hecha ? "Volvió a pendientes." : "¡Hecho!"), 260);
      return;
    }
    hojaNota(n);
  });
  $("#nueva-nota").addEventListener("click", () => { const f = filtroNotas(); hojaNota({ tipo: f === "recordar" ? "recordar" : f === "compras" ? "comprar" : "nota" }); });

  async function guardarNota(n, mensaje) {
    const previa = notas.find(x => x.id === n.id);
    n.actualizada = new Date().toISOString();
    if (n.hecha && !n.hecha_el) n.hecha_el = hoyChile().fecha;
    if (!n.hecha) n.hecha_el = null;
    notas = notas.filter(x => x.id !== n.id).concat(n); guardarNotasLocal();
    if (vistaActual === "notas") pintarNotas(); else if (vistaActual === "inicio") pintarAlertas();
    try {
      const r = await api("POST", null, { accion: "nota", nota: n });
      notas = notas.filter(x => x.id !== n.id).concat(r.nota); guardarNotasLocal();
      if (mensaje) aviso(mensaje, 1800);
    } catch (e) {
      if (e instanceof ErrorClave) return pedirClave(e.message);
      if (e.servidor) { notas = notas.filter(x => x.id !== n.id).concat(previa ? [previa] : []); guardarNotasLocal(); aviso("No se guardó la nota: " + e.message, 5000); }
      else { colaNotas = colaNotas.filter(o => !(o.nota && o.nota.id === n.id)).concat({ nota: n }); guardarLocal("angie-caja-cola-notas", colaNotas); estadoConexion(); aviso("Sin internet: la nota quedó en el celular y se enviará sola.", 3500); }
    }
    if (vistaActual === "notas") pintarNotas(); else if (vistaActual === "inicio") pintarAlertas();
  }
  async function enviarColaNotas() {
    const quedan = [];
    for (const o of colaNotas) {
      try { await api("POST", null, o.nota ? { accion: "nota", nota: o.nota } : { accion: "borrar_nota", id: o.borrar }); }
      catch (e) { if (e instanceof ErrorClave) { quedan.push(o); pedirClave(e.message); } else if (!e.servidor) quedan.push(o); }
    }
    colaNotas = quedan; guardarLocal("angie-caja-cola-notas", colaNotas); estadoConexion();
  }

  function hojaNota(base) {
    const nueva = !base.id;
    const n = { id: base.id || nuevaId(), tipo: base.tipo || "nota", texto: base.texto || "", prenda: base.prenda || null, cantidad: base.cantidad || null, aviso: base.aviso || "", hecha: !!base.hecha, fijada: !!base.fijada, hecha_el: base.hecha_el || null, creada: base.creada };
    const conPrenda = () => n.tipo === "comprar" || n.tipo === "falta";
    const hoyF = hoyChile().fecha;
    const html = () => `
      <div class="tipos" role="radiogroup" aria-label="Tipo de nota">${Object.entries(TIPO_NOTA).map(([k, v]) => `<button type="button" data-tipo="${k}" aria-pressed="${k === n.tipo}"><svg class="ico"><use href="#i-${v.ico}"/></svg>${v.n}</button>`).join("")}</div>
      <textarea id="nota-texto" maxlength="400" placeholder="${n.tipo === "recordar" ? "Ej: pagar al proveedor, llamar por el pedido de pijamas" : n.tipo === "comprar" ? "Ej: traer más pijamas de polar talla 60, las piden mucho" : n.tipo === "falta" ? "Ej: se acabó, la pidieron 3 clientas esta semana" : "Escribe lo que quieras recordar"}" aria-label="Texto de la nota">${esc(n.texto)}</textarea>
      <div class="contador-txt" id="nota-cuenta">${Reconocimiento ? `<button type="button" class="boton-voz" id="nota-voz"><svg class="ico"><use href="#i-microfono"/></svg> Dictar</button>` : ""}<span>${n.texto.length}/400</span></div>
      <div id="nota-prenda" ${conPrenda() ? "" : "hidden"}>
        ${n.prenda ? `<div class="elegida"><b>${esc(n.prenda.descripcion)}</b><button type="button" class="enlace" id="nota-quitar-prenda">Quitar</button></div>`
          : `<div class="campo"><label for="nota-buscar">Prenda (opcional)</label><div class="buscador"><svg class="ico"><use href="#i-buscar"/></svg><input id="nota-buscar" type="search" placeholder="Buscar en el catálogo" autocomplete="off"></div><ul class="resultados" id="nota-res"></ul></div>`}
        <div class="dos"><div class="campo"><label for="nota-talla">Talla</label>${n.prenda && n.prenda.producto && porId[n.prenda.producto] && porId[n.prenda.producto].tallas.length
          ? `<select id="nota-talla"><option value="">Todas / no sé</option>${porId[n.prenda.producto].tallas.map(t => `<option${n.prenda.talla === t ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`
          : `<input id="nota-talla" type="text" maxlength="16" value="${esc(n.prenda ? n.prenda.talla : "")}" placeholder="Opcional">`}</div>
        <div class="campo"><label>Cantidad</label>${paso("cantidad", n.cantidad || 0)}</div></div>
      </div>
      <div class="campo"><label for="nota-aviso">${n.tipo === "recordar" ? "Avisarme el día" : "Avisarme el día (opcional)"}</label><input id="nota-aviso" type="date" value="${esc(n.aviso)}" min="${nueva ? hoyF : ""}"></div>
      <div class="interruptores"><label class="interruptor"><input type="checkbox" id="nota-fijada"${n.fijada ? " checked" : ""}><span></span>Fijar arriba</label>${nueva ? "" : `<label class="interruptor"><input type="checkbox" id="nota-hecha"${n.hecha ? " checked" : ""}><span></span>Hecha</label>`}</div>
      <button type="button" class="boton boton-principal" id="nota-guardar">${nueva ? "Guardar nota" : "Guardar cambios"}</button>
      ${nueva ? "" : `<button type="button" class="boton boton-peligro ancho" id="nota-borrar">Borrar nota</button>`}
      <p class="ayuda">No escribas teléfonos, correos ni RUT: se borran solos para cuidar los datos.</p>`;
    // Guarda lo escrito antes de redibujar (al cambiar el tipo o la prenda).
    const leer = c => {
      const tx = c.querySelector("#nota-texto"); if (tx) n.texto = tx.value;
      const av = c.querySelector("#nota-aviso"); if (av) n.aviso = av.value;
      const fj = c.querySelector("#nota-fijada"); if (fj) n.fijada = fj.checked;
      const he = c.querySelector("#nota-hecha"); if (he) n.hecha = he.checked;
      const ta = c.querySelector("#nota-talla"); if (ta && n.prenda) n.prenda.talla = ta.value.trim();
      const ca = c.querySelector('.paso[data-campo="cantidad"] input'); if (ca) n.cantidad = Math.max(0, Math.round(+ca.value || 0)) || null;
    };
    const redibujar = c => { leer(c); c.innerHTML = html(); };
    abrirHoja(nueva ? "Nueva nota" : "Nota", html(), c => {
      let res = [];
      c.onclick = async e => {
        const t = e.target.closest("[data-tipo]");
        if (t) { leer(c); n.tipo = t.dataset.tipo; vibrar(6); c.innerHTML = html(); return; }
        if (e.target.closest("#nota-quitar-prenda")) { leer(c); n.prenda = null; c.innerHTML = html(); return; }
        const bv = e.target.closest("#nota-voz");
        if (bv) { escuchar(bv, texto => { const tx = c.querySelector("#nota-texto"); tx.value = (tx.value.trim() ? tx.value.trim() + " " : "") + texto; tx.dispatchEvent(new Event("input", { bubbles: true })); hojaSucia = true; }); return; }
        const r = e.target.closest("#nota-res button");
        if (r) { leer(c); const p = r.dataset.libre ? { id: null, n: r.dataset.libre } : res[+r.dataset.i]; n.prenda = { producto: p.id || null, descripcion: p.n, talla: "" }; if (!n.cantidad) n.cantidad = 1; vibrar(8); c.innerHTML = html(); return; }
        if (e.target.closest("#nota-guardar")) {
          leer(c);
          n.texto = n.texto.trim();
          if (!conPrenda()) { n.prenda = null; n.cantidad = null; }
          if (!n.texto && !n.prenda) { aviso("Escribe algo en la nota."); c.querySelector("#nota-texto").focus(); return; }
          if (n.tipo === "recordar" && !n.aviso) { aviso("Elige el día para avisarte."); c.querySelector("#nota-aviso").focus(); return; }
          cerrarHoja(); vibrar([12, 40, 12]);
          await guardarNota({ ...n, aviso: n.aviso || null }, nueva ? "Nota guardada." : "Cambios guardados.");
          return;
        }
        if (e.target.closest("#nota-borrar")) {
          const b = e.target.closest("#nota-borrar");
          if (b.dataset.seguro !== "1") { b.dataset.seguro = "1"; b.textContent = "¿Seguro? Toca otra vez"; vibrar(15); return; }
          cerrarHoja();
          notas = notas.filter(x => x.id !== n.id); guardarNotasLocal(); if (vistaActual === "notas") pintarNotas(); else pintarAlertas();
          try { await api("POST", null, { accion: "borrar_nota", id: n.id }); aviso("Nota borrada (queda respaldo)."); }
          catch (err) { if (err instanceof ErrorClave) return pedirClave(err.message); if (!err.servidor) { colaNotas = colaNotas.filter(o => !(o.nota && o.nota.id === n.id)).concat({ borrar: n.id }); guardarLocal("angie-caja-cola-notas", colaNotas); estadoConexion(); } }
        }
      };
      c.oninput = e => {
        if (e.target.id === "nota-texto") c.querySelector("#nota-cuenta span").textContent = `${e.target.value.length}/400`;
        if (e.target.id !== "nota-buscar") return;
        const q = e.target.value; res = buscarCatalogo(q, 5);
        c.querySelector("#nota-res").innerHTML = res.map((p, i) => `<li><button type="button" data-i="${i}"><span>${esc(p.n)}<small>${esc(p.extra)}</small></span><i class="mas">+</i></button></li>`).join("")
          + (q.trim().length > 1 ? `<li><button type="button" data-libre="${esc(q.trim().slice(0, 80))}"><span>Anotar "${esc(q.trim())}"<small>Prenda escrita a mano</small></span><i class="mas">+</i></button></li>` : "");
      };
      if (nueva && !base.prenda) setTimeout(() => { const x = c.querySelector("#nota-texto"); if (x) x.focus(); }, 320);
      void redibujar;
    });
  }

  // Lista de compras: se envía por WhatsApp u otra app, o se copia.
  function textoCompras() {
    const l = notas.filter(n => !n.hecha && (n.tipo === "comprar" || n.tipo === "falta")).sort(ordenNotas);
    return `Lista de compras Angie's Secret (${fechaCorta(hoyChile().fecha)})\n` + l.map(n => `- ${n.prenda ? n.prenda.descripcion + (n.prenda.talla ? " talla " + n.prenda.talla : "") + (n.cantidad ? ": " + n.cantidad + " u." : "") : ""}${n.prenda && n.texto ? " · " : ""}${n.texto.replace(/\s+/g, " ")}`).join("\n");
  }
  $("#compartir-compras").addEventListener("click", async () => {
    const t = textoCompras();
    try {
      if (navigator.share) { await navigator.share({ text: t }); return; }
      await navigator.clipboard.writeText(t); aviso("Lista copiada: pégala en WhatsApp.");
    } catch (e) { if (e && e.name !== "AbortError") aviso("No se pudo compartir; usa el botón Excel."); }
  });
  $("#exportar-notas").addEventListener("click", () => {
    if (!notas.length) { aviso("No hay notas."); return; }
    descargar(`notas_${hoyChile().fecha}.csv`, [["tipo", "texto", "prenda", "producto_id", "talla", "cantidad", "avisar_el", "estado", "hecha_el", "creada"],
      ...notas.slice().sort(ordenNotas).map(n => [TIPO_NOTA[n.tipo].n, n.texto, n.prenda ? n.prenda.descripcion : "", n.prenda ? n.prenda.producto || "" : "", n.prenda ? n.prenda.talla : "", n.cantidad || "", n.aviso || "", n.hecha ? "hecha" : "pendiente", n.hecha_el || "", (n.creada || "").slice(0, 10)])]);
  });

  // ================= SINCRONÍA =================
  // Cada 45 segundos (solo con la app abierta y a la vista) se pregunta al servidor si algo cambió.
  // Si otra persona anotó una venta, una nota o un cambio de stock, la pantalla se refresca sola.
  // Si se publicó una versión nueva de la app o del catálogo de la página, se recarga sola cuando no hay nada a medio hacer.
  let ultimoCambio = null, despliegueCargado = null, hayVersionNueva = false;
  const algoAMedias = () => lineas.length > 0 || !$("#hoja").hidden || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
  function actualizarApp() {
    if (!hayVersionNueva) return;
    if (algoAMedias()) return; // se reintenta en la próxima revisión
    try { sessionStorage.setItem("angie-caja-actualizada", "1"); } catch (e) {}
    location.reload();
  }
  function refrescarDatos() {
    traerNotas().then(() => { if (vistaActual === "inicio") pintarAlertas(); }).catch(() => {});
    traerCodigos().catch(() => {});
    if (vistaActual !== "fiados") traerFiados().then(() => { if (vistaActual === "inicio") pintarAlertas(); }).catch(() => {});
    if (vistaActual !== "clientas") traerClientas().then(() => { if (vistaActual === "inicio") pintarAlertas(); }).catch(() => {});
    if (vistaActual === "inicio") cargarInicio();
    else if (vistaActual === "inventario") cargarInventario();
    else if (vistaActual === "notas") cargarNotas();
    else if (vistaActual === "fiados") cargarFiados();
    else if (vistaActual === "precios") cargarPrecios();
    else if (vistaActual === "resumen") cargarResumen();
    else if (vistaActual === "clientas") cargarClientas();
    else if (vistaActual === "orden") cargarOrden();
    else if (vistaActual === "innovacion") cargarInnovacion();
    else { traerInventario().catch(() => {}); api("GET", { accion: "precios" }).then(d => { precios = d.precios || {}; guardarLocal("angie-caja-precios", precios); }).catch(() => {}); }
  }
  let revisando = false;
  async function revisarCambios() {
    if (!sesion || document.hidden || !navigator.onLine || revisando) return;
    revisando = true;
    try {
      const d = await api("GET", { accion: "cambios" });
      if (despliegueCargado === null) despliegueCargado = d.despliegue;
      else if (d.despliegue !== despliegueCargado) hayVersionNueva = true;
      if (ultimoCambio !== null && d.t !== ultimoCambio) refrescarDatos();
      ultimoCambio = d.t;
      actualizarApp();
    } catch (e) { if (e instanceof ErrorClave) pedirClave(e.message); }
    finally { revisando = false; }
  }
  async function traerAjustes() {
    try {
      const d = await api("GET", { accion: "ajustes" }); nombre = d.nombre || ""; guardarLocal("angie-caja-nombre", nombre); if (despliegueCargado === null) despliegueCargado = d.despliegue;
      ajustes = { rol: d.rol || "duena", fiado_limite: d.fiado_limite || 0, fiado_plazo: d.fiado_plazo || 30, ultimo_respaldo: d.ultimo_respaldo || null, meta_dia: d.meta_dia || 0, margen_promedio: d.margen_promedio || 0 }; guardarLocal("angie-caja-ajustes", ajustes);
    }
    catch (e) { /* se usa lo guardado en el celular */ }
    pintarAjustes();
    if (vistaActual === "inicio") { saludo(); pintarAlertas(); }
    if (vistaActual === "fiados") pintarFiados();
  }
  function pintarAjustes() {
    $("#menu-nombre").textContent = nombre ? `La app te saluda: "${nombre}"` : "Cómo te saluda la app";
    $("#menu-reglas").textContent = `${ajustes.fiado_limite ? `Hasta ${pesos(ajustes.fiado_limite)}` : "Sin límite"} · plazo ${plazo()} días`;
    $("#menu-respaldo").textContent = ajustes.ultimo_respaldo ? `Última copia: ${fechaCorta(ajustes.ultimo_respaldo)}` : "Todavía no hay copia en el computador";
    const chip = $('#filtro-fiados [data-valor="antiguas"]'); if (chip) chip.textContent = `Más de ${plazo()} días`;
    $("#menu-meta").textContent = ajustes.meta_dia ? `${pesos(ajustes.meta_dia)} al día` : "Todavía sin meta";
    const nc = Object.keys(codigos).length; $("#menu-codigos").textContent = nc ? `${nc} código${nc > 1 ? "s" : ""} asociado${nc > 1 ? "s" : ""}` : "Prendas que la cámara reconoce";
    document.querySelectorAll("[data-solo-duena]").forEach(el => { el.hidden = !esDuena(); });
    $("#rol").textContent = esDuena() ? "" : "Entraste como ayudante: no puedes borrar, corregir stock, cambiar precios ni descargar. ";
  }

  // Reglas del fiado (decisión de la dueña): hasta cuánto puede deber una clienta y en cuántos días se espera el pago.
  $("#ver-reglas-fiado").addEventListener("click", () => abrirHoja("Reglas del fiado", `
    <p class="ayuda">Ayudan a no perder plata: la app avisa al vender si una clienta pasa el límite y marca las cuentas que pasan el plazo. No bloquean nada: la decisión siempre es tuya.</p>
    <div class="campo"><label for="regla-limite">Límite por clienta (en pesos; 0 = sin límite)</label><input id="regla-limite" type="number" inputmode="numeric" min="0" step="1000" value="${ajustes.fiado_limite || 0}"></div>
    <div class="campo"><label for="regla-plazo">Plazo para pagar (días)</label><input id="regla-plazo" type="number" inputmode="numeric" min="1" max="365" value="${plazo()}"></div>
    <p class="ayuda">Sugerencia para partir: un límite parecido a una compra grande normal y un plazo de 30 días; para las clientas que pagan después de un viaje, conversa el plazo al fiar y anótalo en la nota de su cuenta.</p>
    <button type="button" class="boton boton-principal" id="guardar-reglas">Guardar</button>`, c => {
    c.onclick = async e => {
      if (!e.target.closest("#guardar-reglas")) return;
      const limite = Math.max(0, Math.round(+c.querySelector("#regla-limite").value || 0)), pl = Math.round(+c.querySelector("#regla-plazo").value || 0);
      if (pl < 1 || pl > 365) { aviso("El plazo va de 1 a 365 días."); return; }
      try { const d = await api("POST", null, { accion: "ajustes", fiado_limite: limite, fiado_plazo: pl }); ajustes.fiado_limite = d.fiado_limite; ajustes.fiado_plazo = d.fiado_plazo; guardarLocal("angie-caja-ajustes", ajustes); cerrarHoja(); pintarAjustes(); aviso("Reglas guardadas."); }
      catch (err) { fallo(err, "No se guardaron las reglas"); }
    };
  }));

  // Respaldo: copia completa en un archivo para guardar en el computador de la tienda (fuera de Netlify).
  function hojaRespaldo() {
    abrirHoja("Respaldo de los datos", `
      <p class="ayuda">Descarga una copia de todo (ventas de los últimos 90 días, inventario, fiados, notas y precios) en un archivo. Guárdalo en la carpeta de la tienda del computador, no lo compartas: tiene los nombres de las clientas con fiado.</p>
      <p class="ayuda">Además, cada semana se guarda sola una copia en el servidor (se conservan las últimas 8).</p>
      <button type="button" class="boton boton-principal" id="bajar-respaldo"><svg class="ico"><use href="#i-descargar"/></svg> Descargar respaldo</button>`, c => {
      c.onclick = async e => {
        const b = e.target.closest("#bajar-respaldo"); if (!b) return;
        b.disabled = true;
        try {
          const d = await api("GET", { accion: "respaldo" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: "application/json" }));
          a.download = `respaldo-caja-${hoyChile().fecha}.json`; document.body.appendChild(a); a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
          ajustes.ultimo_respaldo = hoyChile().fecha; guardarLocal("angie-caja-ajustes", ajustes); pintarAjustes(); pintarAlertas();
          cerrarHoja(); aviso("Respaldo descargado. Guárdalo en la carpeta de la tienda.");
        } catch (err) { b.disabled = false; fallo(err, "No se pudo descargar"); }
      };
    });
  }
  $("#respaldo").addEventListener("click", hojaRespaldo);

  // Guía rápida: lo esencial en 1 minuto (también aparece la primera vez en Inicio).
  function hojaGuia() {
    guardarLocal("angie-caja-guia-vista", true); pintarAlertas();
    abrirHoja("Guía rápida", `
      <ol class="pasos-instalar">
        <li><b>Cada venta:</b> Inicio → <b>Escanear y vender</b> (o la pestaña <b>Vender</b>) → busca la prenda → talla y cantidad con − y + → cómo pagó → <b>Cobrar</b>. Si no hay internet, la venta queda en el celular y se envía sola después.</li>
        <li><b>Vender escaneando:</b> en Vender toca <b>Escanear prenda</b> y apunta la cámara al código de barras de la etiqueta. La primera vez eliges qué prenda y talla es (queda guardado); después se agrega sola. Escanea todas las prendas que lleva, toca <b>Listo, ir a cobrar</b>, revisa talla y precio, elige cómo pagó y <b>Cobrar</b>.</li>
        <li><b>Llegó mercadería:</b> anota prenda (o escanea su código con el botón de la cámara), tallas, cantidades y lo que te costó cada una. El stock se descuenta solo con cada venta.</li>
        <li><b>Fiado:</b> al vender elige <b>Fiado</b> y escribe el nombre de la clienta (y lo que pagó al llevársela, si pagó algo). Cuando te abone, ve a <b>Fiados</b>, toca su nombre y anota el abono.</li>
        <li><b>Notas:</b> recordatorios con fecha, ideas de compra y lo que falta. La lista de compras se puede enviar por WhatsApp.</li>
        <li><b>Cierre del día:</b> revisa el total, cuántas personas se fueron sin atender y los WhatsApp sin responder.</li>
        <li><b>Una vez a la semana:</b> Más → <b>Salud de los datos</b> te dice qué falta o está raro y te lleva a corregirlo.</li>
        <li><b>Atrás</b> o tocar fuera no borra lo que estás anotando: la app pregunta antes de cerrar.</li>
      </ol>
      <p class="ayuda">Todo lo que anotas se ve al tiro en los otros celulares de la familia.</p>`);
  }
  $("#ver-guia").addEventListener("click", hojaGuia);
  $("#ver-nombre").addEventListener("click", () => abrirHoja("Nombre para el saludo", `
    <p class="ayuda">Así te saluda la app en Inicio. Se guarda en el servidor y se ve en todos los celulares de la familia.</p>
    <div class="campo"><label for="nombre-saludo">Nombre</label><input id="nombre-saludo" type="text" maxlength="30" value="${esc(nombre)}" placeholder="Ej: Tía China"></div>
    <button type="button" class="boton boton-principal" id="guardar-nombre">Guardar</button>`, c => {
    c.onclick = async e => {
      if (!e.target.closest("#guardar-nombre")) return;
      try { const d = await api("POST", null, { accion: "ajustes", nombre: c.querySelector("#nombre-saludo").value.trim() }); nombre = d.nombre; guardarLocal("angie-caja-nombre", nombre); cerrarHoja(); aviso("Listo."); $("#menu-nombre").textContent = nombre ? `La app te saluda: "${nombre}"` : "Cómo te saluda la app"; }
      catch (err) { fallo(err, "No se guardó el nombre"); }
    };
  }));

  // ================= MÁS =================
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); promptInstalar = e; $("#instalar").hidden = false; if (vistaActual === "inicio") pintarAlertas(); });
  window.addEventListener("appinstalled", () => { promptInstalar = null; $("#instalar").hidden = true; pintarAlertas(); aviso("¡Listo! La app quedó instalada con el ícono AS."); });
  async function instalar() {
    if (!promptInstalar) { $("#ver-instalar").click(); return; }
    promptInstalar.prompt();
    try { await promptInstalar.userChoice; } catch (e) {}
    promptInstalar = null; $("#instalar").hidden = true; pintarAlertas();
  }
  $("#instalar").addEventListener("click", instalar);
  $("#ver-instalar").addEventListener("click", () => abrirHoja("Instalar la app", `
    <p><b>Android (Chrome)</b></p>
    <ol class="pasos-instalar"><li>Abre esta página en Chrome.</li><li>Toca los tres puntos ⋮ arriba a la derecha.</li><li>Elige <b>Agregar a la pantalla principal</b> o <b>Instalar app</b>.</li><li>Confirma: aparece el ícono AS en el celular.</li></ol>
    <p><b>iPhone (Safari)</b></p>
    <ol class="pasos-instalar"><li>Abre esta página en Safari.</li><li>Toca el botón Compartir (cuadrado con flecha).</li><li>Elige <b>Agregar a inicio</b> y confirma.</li></ol>
    <p class="ayuda">${instalada() ? "Esta pantalla ya está abierta como app instalada." : "Después ábrela siempre desde el ícono: se ve a pantalla completa y funciona aunque se corte internet."}</p>`));
  $("#ver-seguridad").addEventListener("click", () => abrirHoja("Seguridad y privacidad", `
    <ol class="pasos-instalar">
      <li>La clave no queda guardada en el celular: se cambia por una <b>sesión firmada de 30 días</b>.</li>
      <li>Después de 8 claves equivocadas en un día, ese origen queda <b>bloqueado</b> hasta mañana.</li>
      <li>Llega un <b>correo de aviso</b> si entran desde un equipo nuevo, si hay varios intentos fallidos, si se descargan las ventas, si se borran muchas ventas o si se corrige mucho el stock.</li>
      <li>Nada se borra de verdad: ventas y prendas quitadas van a una <b>papelera</b> y todo queda en un <b>registro</b>.</li>
      <li>La app no guarda <b>teléfonos, correos, direcciones ni RUT</b> de clientas; si se escriben, se eliminan solos. En <b>Fiados</b> se anota el nombre o un apodo de quien debe, para cobrar; en <b>Clientas</b>, si quieres, su nombre o apodo, tallas, gustos y encargos. Si una clienta pide que se borren sus datos, se borran desde su ficha.</li>
      <li><b>Ordenar la tienda</b> (proveedores, compras, gastos y ganancia) lo ve solo la dueña. De los proveedores se anota el nombre de la empresa, no teléfonos ni nombres de personas.</li>
      <li>Si se pierde un celular: cambien la clave CLAVE_CAJA en Netlify y vuelvan a publicar la app; todas las sesiones dejan de servir.</li>
      <li>La <b>cámara</b> solo se enciende al leer un código de barras y se apaga sola al leerlo o al cerrar; las imágenes no se guardan ni se envían. El <b>micrófono</b> solo escucha al tocar el botón; el texto lo hace el servicio de voz del celular (Google o Apple), así que no dictes datos personales.</li>
    </ol>`));
  $("#salir").addEventListener("click", () => {
    try { ["angie-caja-sesion", "angie-caja-precios", "angie-caja-inv", "angie-caja-notas", "angie-caja-nombre", "angie-caja-fiados", "angie-caja-ajustes", "angie-caja-codigos", "angie-caja-clientas", "angie-caja-ideas"].forEach(k => localStorage.removeItem(k)); } catch (e) {}
    sesion = ""; nombre = ""; notas = []; fiados = []; clientas = []; ideasEstado = {}; codigos = {}; inv = { filas: [], resumen: null }; indexarInv(); pedirClave("Sesión cerrada en este celular.");
  });
  $("#version").textContent = VERSION;

  // ================= FIADOS =================
  // Cuentas de clientas que se llevan ropa fiada: lo que deben (cargos) y lo que van pagando (abonos), con su saldo.
  const filtroFiados = chips("#filtro-fiados", () => pintarFiados());
  function pintarBurbujaFiados() {
    const n = fiados.filter(c => c.saldo > 0).length;
    $("#burbuja-fiados").hidden = !n; $("#burbuja-fiados").textContent = n;
    const total = fiados.reduce((s, c) => s + Math.max(0, c.saldo), 0);
    $("#menu-fiados").textContent = n ? `Te deben ${pesos(total)} (${n} clienta${n > 1 ? "s" : ""})` : "Quién debe y cuánto";
  }
  async function traerFiados(exportar) {
    const d = await api("GET", exportar ? { accion: "fiados", exportar: "1" } : { accion: "fiados" });
    fiados = d.clientas; guardarLocal("angie-caja-fiados", fiados); pintarBurbujaFiados();
    return fiados;
  }
  async function cargarFiados() {
    pintarFiados();
    try { await traerFiados(); pintarFiados(); } catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); }
  }
  function pintarFiados() {
    const deben = fiados.filter(c => c.saldo > 0);
    const hoyF = hoyChile().fecha, mes = hoyF.slice(0, 7);
    const cobradoMes = fiados.reduce((s, c) => s + c.movimientos.filter(m => m.tipo === "abono" && m.fecha.startsWith(mes)).reduce((a, m) => a + m.monto, 0), 0);
    $("#cifras-fiados").innerHTML = cifra(pesos(deben.reduce((s, c) => s + c.saldo, 0)), "por cobrar", "destacada") + cifra(deben.length, deben.length === 1 ? "clienta debe" : "clientas deben", "", 1) + cifra(pesos(cobradoMes), "abonado este mes", "", 2);
    const q = norm($("#buscar-fiado").value), f = filtroFiados();
    const lista = fiados.filter(c => (!q || norm(c.nombre + " " + (c.nota || "")).includes(q)) && (f === "todas" || (f === "deben" && c.saldo > 0) || (f === "antiguas" && c.saldo > 0 && c.dias > plazo()) || (f === "aldia" && c.saldo <= 0)))
      .sort((a, b) => (b.saldo > 0) - (a.saldo > 0) || b.dias - a.dias || b.saldo - a.saldo || a.nombre.localeCompare(b.nombre));
    $("#lista-fiados").innerHTML = lista.map((c, i) => {
      const meta = [];
      if (c.saldo > 0) meta.push(`<span class="etq ${c.dias > 2 * plazo() ? "rojo" : c.dias > plazo() ? "oro" : ""}">${c.dias ? `debe hace ${c.dias} día${c.dias > 1 ? "s" : ""}` : "desde hoy"}</span>`);
      if (c.ultimo_abono) meta.push(`<span class="etq verde">último abono ${esc(fechaCorta(c.ultimo_abono))}</span>`);
      if (c.nota) meta.push(`<span class="etq">${esc(c.nota)}</span>`);
      const pct = c.cargado ? Math.round(100 * c.abonado / c.cargado) : 0;
      return `<button type="button" class="cuenta ${c.saldo <= 0 ? "aldia" : c.dias > plazo() ? "vieja" : ""}" data-cid="${esc(c.id)}" style="animation-delay:${Math.min(i, 12) * 25}ms">
        <div class="cuenta-info"><b>${esc(c.nombre)}</b><div class="meta">${meta.join("")}</div>${c.cargado ? `<div class="barra-stock"><i style="width:${Math.max(3, pct)}%"></i></div>` : ""}</div>
        <div class="cuenta-saldo"><b>${c.saldo > 0 ? pesos(c.saldo) : "Al día"}</b><span>${c.saldo > 0 ? "debe" : c.cargado ? "pagado" : "sin deuda"}</span></div></button>`;
    }).join("") || `<div class="vacio"><img src="/caja/monograma.svg" alt="" width="56" height="56"><p>${fiados.length ? "Nadie en este filtro." : "Aquí se anota quién se lleva ropa fiada y cuánto va abonando."}</p>${fiados.length ? "" : `<button type="button" class="boton boton-principal" id="primer-fiado">Anotar un fiado</button>`}</div>`;
  }
  $("#buscar-fiado").addEventListener("input", pintarFiados);
  $("#lista-fiados").addEventListener("click", e => {
    if (e.target.closest("#primer-fiado")) { hojaNuevaCuenta(); return; }
    const b = e.target.closest("[data-cid]"); if (b) hojaCuenta(b.dataset.cid);
  });
  $("#nueva-cuenta").addEventListener("click", () => hojaNuevaCuenta());

  function actualizarCuenta(c) {
    fiados = fiados.filter(x => x.id !== c.id).concat(c); guardarLocal("angie-caja-fiados", fiados);
    pintarBurbujaFiados(); if (vistaActual === "fiados") pintarFiados(); else if (vistaActual === "inicio") pintarAlertas();
  }

  function hojaNuevaCuenta() {
    abrirHoja("Nuevo fiado", `
      <div class="campo"><label for="nc-nombre">Nombre o apodo de la clienta</label><input id="nc-nombre" type="text" maxlength="40" placeholder="Ej: Sra. Marta (la del pasaje)" autocomplete="off"></div>
      <ul class="resultados" id="nc-sug"></ul>
      <div class="dos"><div class="campo"><label for="nc-monto">¿Cuánto debe?</label><input id="nc-monto" type="number" inputmode="numeric" min="0" step="1" placeholder="$"></div>
      <div class="campo"><label for="nc-fecha">Desde el día</label><input id="nc-fecha" type="date" value="${hoyChile().fecha}" max="${hoyChile().fecha}"></div></div>
      <div class="campo"><label for="nc-detalle">¿Qué se llevó? (opcional)</label><input id="nc-detalle" type="text" maxlength="80" placeholder="Ej: 2 pijamas de polar"></div>
      <div class="campo"><label for="nc-nota">Nota (opcional)</label><input id="nc-nota" type="text" maxlength="100" placeholder="Ej: paga cuando vuelva de viaje"></div>
      <button type="button" class="boton boton-principal" id="nc-guardar">Anotar fiado</button>
      <p class="ayuda">Si lo que se llevó está en el catálogo, conviene anotarlo en Vender con pago "Fiado": así también descuenta el stock. Aquí se anotan deudas antiguas o sueltas. No escribas teléfonos ni RUT.</p>`, c => {
      c.oninput = e => {
        if (e.target.id !== "nc-nombre") return;
        const q = norm(e.target.value);
        c.querySelector("#nc-sug").innerHTML = q ? fiados.filter(x => norm(x.nombre).includes(q)).slice(0, 4).map(x => `<li><button type="button" data-cid="${esc(x.id)}"><span>${esc(x.nombre)}<small>Ya tiene cuenta${x.saldo > 0 ? ": debe " + pesos(x.saldo) : ""} · tocar para abrirla</small></span><i class="mas">›</i></button></li>`).join("") : "";
      };
      c.onclick = async e => {
        const s = e.target.closest("#nc-sug [data-cid]");
        if (s) { cerrarHoja(); setTimeout(() => hojaCuenta(s.dataset.cid), 230); return; }
        if (!e.target.closest("#nc-guardar")) return;
        const nombreN = c.querySelector("#nc-nombre").value.trim(), monto = Math.round(+c.querySelector("#nc-monto").value || 0);
        if (!nombreN) { aviso("Escribe el nombre o un apodo."); return; }
        const b = c.querySelector("#nc-guardar"); b.disabled = true;
        try {
          const id = nuevaId().slice(0, 16);
          let r = await api("POST", null, { accion: "fiado_cliente", id, nombre: nombreN, nota: c.querySelector("#nc-nota").value.trim() });
          if (monto > 0) r = await api("POST", null, { accion: "fiado_mov", cliente: r.clienta.id, mov: { id: nuevaId().slice(0, 16), tipo: "cargo", monto, fecha: c.querySelector("#nc-fecha").value || hoyChile().fecha, detalle: c.querySelector("#nc-detalle").value.trim() } });
          actualizarCuenta(r.clienta); cerrarHoja();
          celebrar(monto, `Fiado anotado a ${r.clienta.nombre}`);
          if (!monto) $("#exito-monto").textContent = "✓";
        } catch (err) { b.disabled = false; fallo(err, "No se pudo anotar"); }
      };
      setTimeout(() => { const i = c.querySelector("#nc-nombre"); if (i) i.focus(); }, 320);
    });
  }

  function hojaCuenta(id) {
    const c = fiados.find(x => x.id === id); if (!c) return;
    let modo = null; // "abono" | "cargo" | "editar"
    const html = () => `
      <div class="saldo-grande ${c.saldo <= 0 ? "cero" : ""}"><b>${c.saldo > 0 ? pesos(c.saldo) : "Al día"}</b><span>${c.saldo > 0 ? `debe${c.dias ? ` desde hace ${c.dias} día${c.dias > 1 ? "s" : ""}` : ""} · ha abonado ${pesos(c.abonado)} de ${pesos(c.cargado)}` : c.cargado ? `pagó todo: ${pesos(c.cargado)}` : "sin deudas anotadas"}</span></div>
      ${c.nota ? `<p class="ayuda">📝 ${esc(c.nota)}</p>` : ""}
      <div class="dos-botones"><button type="button" class="boton boton-abono" data-modo="abono" ${c.saldo <= 0 ? "disabled" : ""}>Abonar</button><button type="button" class="boton boton-suave" data-modo="cargo">Agregar deuda</button></div>
      ${modo === "abono" || modo === "cargo" ? `<div class="form-mov">
        <div class="campo"><label for="mv-monto">${modo === "abono" ? "¿Cuánto pagó?" : "¿Cuánto más debe?"}</label><input id="mv-monto" type="number" inputmode="numeric" min="1" step="1" placeholder="$"></div>
        ${modo === "abono" ? `<div class="rapidos">${[["Todo", c.saldo], ["La mitad", Math.round(c.saldo / 2)], ["$5.000", 5000], ["$10.000", 10000], ["$20.000", 20000]].filter(([, v]) => v > 0 && v <= c.saldo).map(([t, v]) => `<button type="button" data-monto="${v}">${t}${t === "Todo" || t === "La mitad" ? " · " + pesos(v) : ""}</button>`).join("")}</div>` : ""}
        ${modo === "abono" ? `<span class="etiqueta">¿Cómo pagó?</span><div class="chips" id="mv-medio" role="radiogroup" aria-label="Medio del abono">${[["efectivo", "Efectivo"], ["debito", "Débito"], ["transferencia", "Transferencia"], ["credito", "Crédito"], ["otro", "Otro"]].map(([v, n], i) => `<button type="button" data-medio-ab="${v}" aria-pressed="${i === 0}">${n}</button>`).join("")}</div>` : ""}
        <div class="dos"><div class="campo"><label for="mv-fecha">Día</label><input id="mv-fecha" type="date" value="${hoyChile().fecha}" max="${hoyChile().fecha}"></div>
        <div class="campo"><label for="mv-detalle">${modo === "abono" ? "Detalle (opcional)" : "Qué se llevó (opcional)"}</label><input id="mv-detalle" type="text" maxlength="80" placeholder="${modo === "abono" ? "Ej: abonó al volver del viaje" : "Ej: 1 pijama"}"></div></div>
        <button type="button" class="boton boton-principal" id="mv-guardar">${modo === "abono" ? "Guardar abono" : "Guardar deuda"}</button></div>` : ""}
      ${modo === "editar" ? `<div class="form-mov"><div class="campo"><label for="ed-nombre">Nombre o apodo</label><input id="ed-nombre" type="text" maxlength="40" value="${esc(c.nombre)}"></div><div class="campo"><label for="ed-nota">Nota</label><input id="ed-nota" type="text" maxlength="100" value="${esc(c.nota || "")}"></div><button type="button" class="boton boton-principal" id="ed-guardar">Guardar</button></div>` : ""}
      <span class="etiqueta">Movimientos</span>
      ${c.movimientos.length ? c.movimientos.map(m => `<div class="mov"><span>${m.tipo === "abono" ? "Abono" + (m.medio ? ` (${esc((NOMBRES[m.medio] || m.medio).toLowerCase())})` : "") : "Se llevó"}${m.detalle ? ": " + esc(m.detalle) : ""}<small>${esc(fechaCorta(m.fecha))} ${esc((m.hora || "").slice(0, 5))}${m.venta ? " · desde una venta" : ""}</small></span><b class="${m.tipo === "abono" ? "mas" : "menos"}">${m.tipo === "abono" ? "−" : "+"}${pesos(m.monto)}</b>${m.venta ? "" : `<button type="button" class="borrar-mov" data-mov="${esc(m.id)}" aria-label="Borrar movimiento">✕</button>`}</div>`).join("") : `<p class="ayuda">Sin movimientos.</p>`}
      <div class="fila-botones"><button type="button" class="boton boton-suave" id="cu-enviar"><svg class="ico"><use href="#i-compartir"/></svg> Enviar saldo</button><button type="button" class="boton boton-suave" data-modo="editar">Editar</button></div>
      ${c.saldo === 0 ? `<button type="button" class="boton boton-peligro ancho" id="cu-quitar">Quitar esta cuenta (está saldada)</button>` : ""}`;
    abrirHoja(c.nombre, html(), cuerpo => {
      const pintar = () => { cuerpo.innerHTML = html(); $("#hoja-titulo").textContent = c.nombre; };
      cuerpo.onclick = async e => {
        const md = e.target.closest("[data-modo]");
        if (md && !md.disabled) { modo = modo === md.dataset.modo ? null : md.dataset.modo; pintar(); vibrar(6); const i = cuerpo.querySelector("#mv-monto, #ed-nombre"); if (i) setTimeout(() => i.focus(), 80); return; }
        const r = e.target.closest("[data-monto]");
        if (r) { cuerpo.querySelector("#mv-monto").value = r.dataset.monto; hojaSucia = true; vibrar(5); return; }
        const ma = e.target.closest("[data-medio-ab]");
        if (ma) { cuerpo.querySelectorAll("[data-medio-ab]").forEach(x => x.setAttribute("aria-pressed", x === ma ? "true" : "false")); vibrar(5); return; }
        if (e.target.closest("#mv-guardar")) {
          const monto = Math.round(+cuerpo.querySelector("#mv-monto").value || 0);
          if (!(monto > 0)) { aviso("Escribe el monto."); return; }
          if (modo === "abono" && monto > c.saldo) { aviso(`El abono no puede ser mayor que lo que debe (${pesos(c.saldo)}).`); return; }
          const b = e.target.closest("#mv-guardar"); b.disabled = true;
          try {
            const medioAb = modo === "abono" ? (cuerpo.querySelector('[data-medio-ab][aria-pressed="true"]') || {}).dataset?.medioAb : undefined;
            const res = await api("POST", null, { accion: "fiado_mov", cliente: c.id, mov: { id: nuevaId().slice(0, 16), tipo: modo, monto, fecha: cuerpo.querySelector("#mv-fecha").value || hoyChile().fecha, detalle: cuerpo.querySelector("#mv-detalle").value.trim(), ...(medioAb ? { medio: medioAb } : {}) } });
            const era = modo; Object.assign(c, res.clienta); actualizarCuenta(c); modo = null; hojaSucia = false; pintar();
            if (era === "abono") { vibrar([18, 50, 28]); aviso(c.saldo <= 0 ? `¡${c.nombre} quedó al día!` : `Abono guardado. Ahora debe ${pesos(c.saldo)}.`, 3500); }
            else aviso(`Deuda agregada. Ahora debe ${pesos(c.saldo)}.`, 3000);
          } catch (err) { b.disabled = false; fallo(err, "No se pudo guardar"); }
          return;
        }
        if (e.target.closest("#ed-guardar")) {
          try {
            const res = await api("POST", null, { accion: "fiado_cliente", id: c.id, nombre: cuerpo.querySelector("#ed-nombre").value.trim(), nota: cuerpo.querySelector("#ed-nota").value.trim() });
            Object.assign(c, res.clienta); actualizarCuenta(c); modo = null; hojaSucia = false; pintar(); aviso("Guardado.");
          } catch (err) { fallo(err, "No se pudo guardar"); }
          return;
        }
        const bm = e.target.closest(".borrar-mov");
        if (bm) {
          if (bm.dataset.seguro !== "1") { bm.dataset.seguro = "1"; bm.textContent = "¿Borrar?"; vibrar(15); return; }
          try { const res = await api("POST", null, { accion: "fiado_borrar_mov", cliente: c.id, mov: bm.dataset.mov }); Object.assign(c, res.clienta); actualizarCuenta(c); pintar(); aviso("Movimiento borrado (queda respaldo)."); }
          catch (err) { fallo(err, "No se pudo borrar"); }
          return;
        }
        if (e.target.closest("#cu-enviar")) {
          const t = c.saldo > 0 ? `Hola ${c.nombre}, te escribo de Angie's Secret 😊 Te cuento que tu saldo pendiente es ${pesos(c.saldo)}${c.ultimo_abono ? ` (último abono el ${fechaCorta(c.ultimo_abono)})` : ""}. Cuando puedas, puedes abonar por partes. ¡Muchas gracias!` : `Hola ${c.nombre}, te escribo de Angie's Secret 😊 Tu cuenta quedó al día. ¡Muchas gracias!`;
          try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); aviso("Mensaje copiado: pégalo en WhatsApp."); } } catch (err) {}
          return;
        }
        const q = e.target.closest("#cu-quitar");
        if (q) {
          if (q.dataset.seguro !== "1") { q.dataset.seguro = "1"; q.textContent = "¿Seguro? Toca otra vez"; vibrar(15); return; }
          try { await api("POST", null, { accion: "fiado_borrar_cliente", cliente: c.id }); fiados = fiados.filter(x => x.id !== c.id); guardarLocal("angie-caja-fiados", fiados); pintarBurbujaFiados(); cerrarHoja(); if (vistaActual === "fiados") pintarFiados(); aviso("Cuenta quitada (queda respaldo)."); }
          catch (err) { fallo(err, "No se pudo quitar"); }
        }
      };
    });
  }

  $("#exportar-fiados").addEventListener("click", async () => {
    try {
      await traerFiados(true);
      if (!fiados.length) { aviso("No hay fiados anotados."); return; }
      descargar(`fiados_${hoyChile().fecha}.csv`, [["clienta", "saldo", "total_fiado", "total_abonado", "debe_desde", "dias", "ultimo_abono", "nota"],
        ...fiados.slice().sort((a, b) => b.saldo - a.saldo).map(c => [c.nombre, c.saldo, c.cargado, c.abonado, c.desde || "", c.dias, c.ultimo_abono || "", c.nota || ""])]);
      setTimeout(() => descargar(`fiados_movimientos_${hoyChile().fecha}.csv`, [["clienta", "fecha", "hora", "tipo", "monto", "detalle", "id_venta"],
        ...fiados.flatMap(c => c.movimientos.map(m => [c.nombre, m.fecha, m.hora || "", m.tipo, m.monto, m.detalle || "", m.venta || ""]))]), 600);
    } catch (e) { fallo(e, "No se pudo descargar"); }
  });

  // ================= META DEL DÍA =================
  // La dueña fija cuánto quiere vender en un día de atención. Inicio muestra el avance y avisa al cumplirla.
  // Conviene fijarla con 4 semanas de ventas anotadas (Análisis de Datos: la meta sale de la línea base, no de una suposición).
  function pintarMeta(neto) {
    const el = $("#hoy-meta");
    if (!ajustes.meta_dia) {
      el.hidden = !esDuena();
      el.innerHTML = `<button type="button" class="enlace enlace-claro" id="fijar-meta"><svg class="ico"><use href="#i-meta"/></svg> Fijar una meta del día</button>`;
      return;
    }
    const k = neto / ajustes.meta_dia;
    el.hidden = false;
    el.innerHTML = `<div class="meta-texto"><span><svg class="ico"><use href="#i-meta"/></svg> Meta del día ${pesos(ajustes.meta_dia)}</span><b>${k >= 1 ? "¡Cumplida! " : ""}${Math.round(100 * k)}%</b></div><div class="meta-barra"><i class="${k >= 1 ? "lista" : ""}" style="width:${Math.max(2, Math.min(100, 100 * k))}%"></i></div>${k < 1 ? `<small>Faltan ${pesos(ajustes.meta_dia - neto)}</small>` : ""}`;
    const hoyF = hoyChile().fecha;
    if (k >= 1 && leerLocal("angie-caja-meta-celebrada", "") !== hoyF) {
      guardarLocal("angie-caja-meta-celebrada", hoyF);
      setTimeout(() => { vibrar([20, 60, 20, 60, 40]); aviso(`¡Meta del día cumplida! Llevas ${pesos(neto)}.`, 5000); }, 900);
    }
  }
  $("#hoy-meta").addEventListener("click", e => { if (e.target.closest("#fijar-meta")) hojaMeta(); });
  async function hojaMeta() {
    abrirHoja("Meta de ventas", `<div class="esqueleto"></div>`);
    const hoyF = hoyChile().fecha, desde = sumarDias(hoyF, -28), hasta = sumarDias(hoyF, -1);
    let prom = 0, dias = 0;
    try {
      const { resumen: r } = await api("GET", { accion: "resumen", desde, hasta });
      const vals = Object.values(r.por_dia).map(x => x.neto).filter(x => x > 0);
      dias = vals.length; prom = dias ? Math.round(vals.reduce((s, x) => s + x, 0) / dias / 1000) * 1000 : 0;
    } catch (e) { /* sin sugerencia */ }
    const atencion = diasDeAtencion(desde, hasta);
    abrirHoja("Meta de ventas", `
      <p class="ayuda">Cuánto quieres vender en un día normal de atención. Inicio muestra cuánto llevas y te avisa al cumplirla. En Resumen se compara con lo vendido en el período.</p>
      <div class="campo"><label for="meta-dia">Meta del día ($)</label><input id="meta-dia" type="number" inputmode="numeric" min="0" step="1000" value="${ajustes.meta_dia || ""}" placeholder="Ej: 80000"></div>
      ${prom ? `<p class="ayuda">En las últimas 4 semanas, los ${dias} días con ventas anotadas promediaron <b>${pesos(prom)}</b>. ${dias < atencion * 0.8 ? "Ojo: faltan días por anotar, así que el promedio puede no ser real." : "Una meta alcanzable es un poco más que ese promedio."}</p><button type="button" class="boton boton-suave" id="meta-sugerida">Usar ${pesos(Math.round(prom * 1.1 / 1000) * 1000)} (promedio + 10%)</button>`
        : `<p class="ayuda">Todavía no hay ventas anotadas para sugerir una meta. Puedes poner una provisoria y ajustarla después de 4 semanas anotando todo.</p>`}
      <button type="button" class="boton boton-principal" id="meta-guardar">Guardar meta</button>
      ${ajustes.meta_dia ? `<button type="button" class="boton boton-suave ancho" id="meta-quitar">Quitar la meta</button>` : ""}`, c => {
      c.onclick = async e => {
        if (e.target.closest("#meta-sugerida")) { c.querySelector("#meta-dia").value = Math.round(prom * 1.1 / 1000) * 1000; hojaSucia = true; return; }
        const quitar = e.target.closest("#meta-quitar");
        if (!e.target.closest("#meta-guardar") && !quitar) return;
        const v = quitar ? 0 : Math.max(0, Math.round(+c.querySelector("#meta-dia").value || 0));
        if (!quitar && !v) { aviso("Escribe la meta en pesos."); return; }
        try { const d = await api("POST", null, { accion: "ajustes", meta_dia: v }); ajustes.meta_dia = d.meta_dia; guardarLocal("angie-caja-ajustes", ajustes); cerrarHoja(); pintarAjustes(); aviso(v ? "Meta guardada." : "Meta quitada."); if (vistaActual === "inicio") cargarInicio(); }
        catch (err) { fallo(err, "No se guardó la meta"); }
      };
    });
  }
  $("#ver-meta").addEventListener("click", hojaMeta);

  // ================= CIERRE RÁPIDO DEL DÍA =================
  // Lo importante: que la dueña anote con cuánto cerró el día, en un solo número (y, si quiere, separado por medio de pago).
  // Ese total es la venta del día en Inicio, la meta, el gráfico, el Resumen y el calendario, aunque no se anote prenda por prenda.
  // Anotar prenda por prenda sigue sirviendo para el inventario y lo más vendido; el cuadre de caja queda opcional.
  function pintarCierre(ci, anotado) {
    const el = $("#cierre-estado"); if (!el) return;
    const bt = $("#cierre-boton");
    if (!ci) {
      el.className = "cuadre-estado";
      el.textContent = anotado ? `Llevas ${pesos(anotado)} anotado prenda por prenda. Al cerrar, anota el total real del día.` : "¿Con cuánto cerraste hoy? Anótalo en un solo número.";
      bt.lastChild.textContent = " Anotar el cierre"; $("#menu-cierre").textContent = "Hoy todavía no se anota";
      return;
    }
    const partes = ci.por_medio ? Object.entries(ci.por_medio).map(([k, x]) => `${(NOMBRES[k] || k).toLowerCase()} ${pesos(x)}`).join(" · ") : "";
    el.className = "cuadre-estado ok";
    el.textContent = `Cierre de hoy (${String(ci.hora || "").slice(0, 5)}): ${pesos(ci.total)}${partes ? " — " + partes : ""}${ci.ventas_n ? ` · ${ci.ventas_n} venta${ci.ventas_n > 1 ? "s" : ""}` : ""}.`;
    bt.lastChild.textContent = " Corregir el cierre"; $("#menu-cierre").textContent = `Hoy: ${pesos(ci.total)} ✓`;
  }
  async function hojaCierreDia(fecha, pre) {
    const hoyF = hoyChile().fecha;
    fecha = fecha || hoyF;
    abrirHoja("Cierre del día", `<div class="esqueleto"></div>`);
    let d;
    try { d = await api("GET", { accion: "dia", desde: fecha }); }
    catch (e) { cerrarHoja(); fallo(e, "No se pudo abrir el cierre"); return; }
    const g = d.cierre, r = d.resumen, anotado = r.anotado_detalle || 0, nAnotadas = r.ventas_detalle || 0;
    const porMedioAnotado = {};
    for (const v of d.ventas) porMedioAnotado[v.medio] = (porMedioAnotado[v.medio] || 0) + v.items.reduce((s, it) => s + it.cantidad * it.precio, 0) - v.descuento;
    const v = x => x == null ? "" : x;
    const esHoy = fecha === hoyF;
    const html = `
      <div class="campo"><label for="ci-fecha">Día</label><input id="ci-fecha" type="date" value="${fecha}" max="${hoyF}" min="${sumarDias(hoyF, -7)}"></div>
      <div class="campo campo-grande"><label for="ci-total">${esHoy ? "¿Con cuánto cerraste hoy?" : "¿Con cuánto cerraste ese día?"}</label>
        <div class="con-boton"><input id="ci-total" type="number" inputmode="numeric" min="0" step="1" value="${v(g ? g.total : "")}" placeholder="$0">${Reconocimiento ? `<button type="button" class="boton-icono" id="ci-voz" aria-label="Dictar el total"><svg class="ico"><use href="#i-microfono"/></svg></button>` : ""}</div></div>
      <p class="ayuda">Todo lo vendido ${esHoy ? "hoy" : "ese día"}: efectivo, débito, transferencias, lo fiado. Los abonos de clientas que pagan lo que debían se anotan en Fiados, no aquí.</p>
      ${anotado ? `<p class="ayuda">Prenda por prenda se anotaron <b>${pesos(anotado)}</b> en ${nAnotadas} venta${nAnotadas > 1 ? "s" : ""}. El total que escribas aquí es el que cuenta para ${esHoy ? "hoy" : "ese día"}.</p>` : ""}
      <p id="ci-aviso" class="ayuda texto-mal" hidden></p>
      <details class="contar-billetes" id="ci-detalle" ${g && g.por_medio ? "open" : ""}><summary>Separar por medio de pago (opcional)</summary>
        <p class="ayuda">Si lo separas, el total se calcula solo y el cuadre de caja puede comparar el efectivo y el débito.</p>
        ${MEDIOS_CIERRE.map(m => `<div class="campo campo-fila"><label for="ci-m-${m}">${NOMBRES[m]}${porMedioAnotado[m] ? ` <small class="ayuda">(anotado ${pesos(porMedioAnotado[m])})</small>` : ""}</label><input id="ci-m-${m}" data-medio-cierre="${m}" type="number" inputmode="numeric" min="0" step="1" value="${v(g && g.por_medio ? g.por_medio[m] : "")}" placeholder="$0"></div>`).join("")}
        <div class="fila-dato"><span>Suma</span><b id="ci-suma">$0</b></div>
      </details>
      <div class="campo"><label for="ci-ventas">¿Cuántas ventas fueron? (opcional)</label><input id="ci-ventas" type="number" inputmode="numeric" min="0" max="2000" step="1" value="${v(g ? g.ventas_n : "")}" placeholder="${nAnotadas ? `Anotadas: ${nAnotadas}` : "Ej: 12"}"></div>
      <div class="campo"><label for="ci-nota">Nota (opcional)</label><input id="ci-nota" type="text" maxlength="140" value="${esc(g ? g.nota || "" : "")}" placeholder="Ej: día lento por la lluvia"></div>
      <button type="button" class="boton boton-principal" id="ci-guardar">${g ? "Guardar cambios" : "Guardar el cierre"}</button>
      ${g ? `<p class="ayuda">Anotado a las ${esc(String(g.hora || "").slice(0, 5))}. Si guardas de nuevo, queda el último.</p>` : ""}
      ${g && esDuena() ? `<button type="button" class="boton boton-suave ancho" id="ci-borrar">Borrar este cierre</button>` : ""}
      <button type="button" class="enlace" data-abrir="cuadre">¿Quieres contar la plata? Cuadrar la caja (opcional)</button>`;
    abrirHoja("Cierre del día", html, c => {
      const num = el => el.value === "" ? null : Math.max(0, Math.round(+el.value || 0));
      const medios = () => { const o = {}; c.querySelectorAll("[data-medio-cierre]").forEach(i => { const x = num(i); if (x) o[i.dataset.medioCierre] = x; }); return o; };
      const revisar = () => {
        const m = medios(), hay = Object.keys(m).length, suma = Object.values(m).reduce((s, x) => s + x, 0);
        c.querySelector("#ci-suma").textContent = pesos(suma);
        const tot = c.querySelector("#ci-total");
        if (hay) { tot.value = suma; tot.readOnly = true; } else tot.readOnly = false;
        const total = num(tot), av = c.querySelector("#ci-aviso");
        av.hidden = !(total != null && anotado && total < anotado);
        av.textContent = av.hidden ? "" : `Es menos de lo que se anotó prenda por prenda (${pesos(anotado)}). Revisa que esté bien.`;
      };
      revisar();
      // Lo dictado (botón Háblame o micrófono): se llena el formulario y la dueña solo revisa y guarda.
      const llenar = (d, texto) => {
        const pm = d.por_medio || {}, hayPm = Object.keys(pm).length;
        c.querySelectorAll("[data-medio-cierre]").forEach(i => { i.value = hayPm && pm[i.dataset.medioCierre] ? pm[i.dataset.medioCierre] : ""; });
        if (hayPm) c.querySelector("#ci-detalle").open = true;
        const tot = c.querySelector("#ci-total"); tot.readOnly = false; tot.value = d.total != null ? d.total : "";
        if (d.ventas != null) c.querySelector("#ci-ventas").value = d.ventas;
        hojaSucia = true; revisar();
        const partes = [`Entendí ${pesos(d.total)}`];
        if (hayPm) partes.push(Object.entries(pm).map(([m, x]) => `${NOMBRES[m].toLowerCase()} ${pesos(x)}`).join(", "));
        if (d.ventas != null) partes.push(`${d.ventas} venta${d.ventas === 1 ? "" : "s"}`);
        let extra = "";
        if ((d.supuestos || []).includes("lucas")) extra += " Lo tomé en lucas (miles de pesos).";
        if ((d.supuestos || []).some(x => x.startsWith("resto en"))) extra += " Lo que no dijiste quedó en efectivo.";
        aviso(`${partes.join(" · ")}.${extra} Si está bien, toca «Guardar el cierre».`, 7000);
        hablar(`Entendí ${palabrasPesos(d.total)}. Si está bien, toca guardar.`);
        if (texto) c.querySelector("#ci-total").setAttribute("data-escuchado", texto);
      };
      if (pre && pre.total != null) setTimeout(() => llenar(pre), 60);
      c.oninput = () => revisar();
      c.onchange = ev => { if (ev.target.id === "ci-fecha" && ev.target.value && ev.target.value !== fecha) hojaCierreDia(ev.target.value); };
      setTimeout(() => { const tot = c.querySelector("#ci-total"); if (!g && tot && !tot.readOnly) tot.focus(); }, 250);
      c.onclick = async ev => {
        const bv = ev.target.closest("#ci-voz");
        if (bv) {
          escuchar(bv, (texto, alts) => {
            const m = Entender.mejorAlternativa(alts, a => { const d = Entender.cierre(a); return d.total == null ? null : Object.assign(d, { puntaje: Object.keys(d.por_medio).length + (d.supuestos.length ? 0 : 1) }); });
            if (!m) { aviso(`Escuché: "${texto}", pero no oí ningún número. Vuelve a tocar el micrófono y di, por ejemplo: «diez mil» o «diez lucas».`, 7000); return; }
            llenar(m.r, m.a);
          });
          return;
        }
        if (ev.target.closest("#ci-borrar")) {
          if (!confirm("¿Borrar el cierre de este día? Las ventas anotadas prenda por prenda no se borran.")) return;
          try { await api("POST", null, { accion: "borrar_cierre", fecha }); cerrarHoja(); aviso("Cierre borrado."); if (vistaActual === "inicio") cargarInicio(); }
          catch (err) { fallo(err, "No se borró el cierre"); }
          return;
        }
        const b = ev.target.closest("#ci-guardar"); if (!b) return;
        const m = medios(), total = num(c.querySelector("#ci-total")), ventasN = num(c.querySelector("#ci-ventas"));
        if (total === null) { aviso("Escribe con cuánto cerraste (puede ser 0)."); c.querySelector("#ci-total").focus(); return; }
        if (ventasN != null && ventasN > 2000) { aviso("Revisa el número de ventas."); return; }
        b.disabled = true;
        try {
          const cierre = { fecha, total, por_medio: Object.keys(m).length ? m : null, ventas_n: ventasN, nota: c.querySelector("#ci-nota").value.trim() };
          const res = await api("POST", null, { accion: "cierre_dia", cierre });
          hojaSucia = false; cerrarHoja();
          celebrar(res.cierre.total, esHoy ? "Cierre del día guardado ✓" : `Cierre del ${fechaCorta(fecha)} guardado ✓`);
          if (vistaActual === "inicio") cargarInicio();
        } catch (err) { b.disabled = false; fallo(err, "No se guardó el cierre"); }
      };
    });
  }
  $("#ver-cierre").addEventListener("click", () => hojaCierreDia());

  // ================= CUADRE DE CAJA =================
  // Al cerrar: se cuenta el efectivo y se mira el total de débito de la máquina, y se compara con lo anotado en la app.
  // Efectivo que debería haber = sencillo con que partió + ventas y abonos en efectivo − lo que salió de la caja.
  // Débito que debería haber = ventas y abonos con débito. Lo calcula también el servidor al guardar.
  function pintarEstadoCuadre(cu) {
    const el = $("#cuadre-estado"); if (!el) return;
    if (!cu) { el.className = "cuadre-estado"; el.textContent = "Opcional: cuenta la plata de la caja y compárala con lo anotado."; $("#menu-cuadre").textContent = "Efectivo y débito frente a lo anotado"; return; }
    const r = cu.resultado, ok = r.efectivo_cuadra && r.debito_cuadra !== false;
    const parte = (nombreM, dif, cuadra) => cuadra ? `${nombreM} cuadra ✓` : `${nombreM}: ${dif > 0 ? "sobran" : "faltan"} ${pesos(Math.abs(dif))}`;
    el.className = "cuadre-estado " + (ok ? "ok" : "mal");
    el.textContent = `Cuadre de hoy (${String(cu.hora || "").slice(0, 5)}): ${parte("efectivo", r.dif_efectivo, r.efectivo_cuadra)}${r.dif_debito != null ? " · " + parte("débito", r.dif_debito, r.debito_cuadra) : " · débito sin revisar"}.`;
    $("#menu-cuadre").textContent = ok ? "Hoy cuadró ✓" : "Hoy no cuadró: revisar";
  }
  const BILLETES = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 10];
  async function hojaCuadre(fecha) {
    const hoyF = hoyChile().fecha;
    fecha = fecha || hoyF;
    abrirHoja("Cuadre de caja", `<div class="esqueleto"></div><div class="esqueleto"></div>`);
    let d;
    try { d = await api("GET", { accion: "cuadre", desde: fecha }); }
    catch (e) { cerrarHoja(); fallo(e, "No se pudo abrir el cuadre"); return; }
    const g = d.guardado, e = d.esperado;
    const v = x => x == null ? "" : x;
    const fila = (t, n, clase = "") => `<div class="fila-dato ${clase}"><span>${t}</span><b>${pesos(n)}</b></div>`;
    const html = `
      <div class="campo"><label for="cu-fecha">Día</label><input id="cu-fecha" type="date" value="${fecha}" max="${hoyF}" min="${sumarDias(hoyF, -7)}"></div>
      <div class="bloque-suave"><span class="etiqueta">${e.fuente === "cierre" ? `Según tu cierre ${fecha === hoyF ? "de hoy" : "de ese día"}` : `Lo anotado en la app ${fecha === hoyF ? "hoy" : "ese día"}`}</span>
        ${fila(e.fuente === "cierre" ? "Ventas en efectivo" : `Ventas en efectivo (${e.n_efectivo})`, e.ventas_efectivo)}${e.abonos_efectivo ? fila("Abonos de fiados en efectivo", e.abonos_efectivo) : ""}
        ${fila(e.fuente === "cierre" ? "Ventas con débito" : `Ventas con débito (${e.n_debito})`, e.ventas_debito)}${e.abonos_debito ? fila("Abonos de fiados con débito", e.abonos_debito) : ""}
        ${e.abonos_sin_medio ? `<p class="ayuda">Hay ${pesos(e.abonos_sin_medio)} en abonos de fiados sin medio de pago anotado; no se cuentan aquí.</p>` : ""}
        ${e.cierre_sin_detalle != null ? `<p class="ayuda">Tu cierre (${pesos(e.cierre_sin_detalle)}) está en un solo total. Para cuadrar, <button type="button" class="enlace" data-abrir="cierre">sepáralo en efectivo y débito</button>.</p>` : !e.n_ventas && e.fuente !== "cierre" ? `<p class="ayuda">No hay ventas anotadas ${fecha === hoyF ? "hoy" : "ese día"}.</p>` : ""}
      </div>
      <span class="etiqueta">Efectivo</span>
      <div class="campo"><label for="cu-fondo">¿Con cuánto sencillo partió la caja?</label><input id="cu-fondo" type="number" inputmode="numeric" min="0" step="1" value="${v(g ? g.fondo : d.fondo_sugerido || "")}" placeholder="$0"></div>
      <div class="campo"><label for="cu-salidas">Plata que salió de la caja (gastos, retiros)</label><input id="cu-salidas" type="number" inputmode="numeric" min="0" step="1" value="${v(g ? g.salidas || "" : "")}" placeholder="$0"></div>
      <div class="campo"><label for="cu-efectivo">Efectivo que hay ahora (contado)</label><input id="cu-efectivo" type="number" inputmode="numeric" min="0" step="1" value="${v(g ? g.efectivo_contado : "")}" placeholder="Cuenta billetes y monedas"></div>
      <details class="contar-billetes"><summary>Ayuda para contar billetes y monedas</summary>
        <div class="billetes">${BILLETES.map(b => `<div class="contador"><span>${b >= 1000 ? "Billete" : "Moneda"} ${pesos(b)}</span>${paso("b" + b, 0)}</div>`).join("")}</div>
        <div class="fila-dato"><span>Total contado</span><b id="cu-billetes">$0</b></div>
        <button type="button" class="boton boton-suave ancho" id="cu-usar-billetes">Usar este total como efectivo contado</button>
      </details>
      <span class="etiqueta">Débito</span>
      <div class="campo"><label for="cu-debito">Total de débito según la máquina</label><input id="cu-debito" type="number" inputmode="numeric" min="0" step="1" value="${v(g ? g.debito_maquina : "")}" placeholder="Del cierre o detalle del día de la máquina"></div>
      <div id="cu-resultado" class="cuadre-resultado" aria-live="polite"></div>
      <div class="campo"><label for="cu-deja">¿Cuánto sencillo dejas para mañana? (opcional)</label><input id="cu-deja" type="number" inputmode="numeric" min="0" step="1" value="${v(g ? g.deja_para_manana : "")}" placeholder="Se propone mañana como inicio"></div>
      <div class="campo"><label for="cu-nota">Nota (opcional)</label><input id="cu-nota" type="text" maxlength="140" value="${esc(g ? g.nota || "" : "")}" placeholder="Ej: pagué el gas con plata de la caja"></div>
      <button type="button" class="boton boton-principal" id="cu-guardar">${g ? "Guardar de nuevo" : "Guardar cuadre"}</button>
      ${g ? `<p class="ayuda">Ya se cuadró este día a las ${esc(String(g.hora || "").slice(0, 5))}${g.veces > 1 ? ` (${g.veces} veces)` : ""}. Si guardas de nuevo, queda el último.</p>` : ""}
      <p class="ayuda">Si no cuadra, revisa: una venta sin anotar, un vuelto mal dado, una venta anotada con otro medio de pago (por ejemplo, transferencia anotada como efectivo) o un gasto pagado con la caja que no se anotó en "salió".</p>`;
    abrirHoja("Cuadre de caja", html, c => {
      const num = id => { const x = c.querySelector(id).value; return x === "" ? null : Math.max(0, Math.round(+x || 0)); };
      const calc = () => {
        const fondo = num("#cu-fondo") || 0, salidas = num("#cu-salidas") || 0, contado = num("#cu-efectivo"), deb = num("#cu-debito");
        const debeEf = fondo + e.ventas_efectivo + e.abonos_efectivo - salidas, tol = 10 * e.n_efectivo, debeDeb = e.ventas_debito + e.abonos_debito;
        const linea = (t, debe, hay, tolerancia) => {
          if (hay === null) return `<div class="res pendiente"><span>${t}: debería haber <b>${pesos(debe)}</b></span><small>Escribe lo que hay para comparar.</small></div>`;
          const dif = hay - debe, ok = Math.abs(dif) <= tolerancia;
          return `<div class="res ${ok ? "ok" : "mal"}"><span>${t}: debería haber <b>${pesos(debe)}</b> · hay <b>${pesos(hay)}</b></span><b class="veredicto">${ok ? (dif ? `Cuadra ✓ (${dif > 0 ? "+" : "−"}${pesos(Math.abs(dif))} de redondeo)` : "Cuadra ✓") : `${dif > 0 ? "Sobran" : "Faltan"} ${pesos(Math.abs(dif))}`}</b></div>`;
        };
        c.querySelector("#cu-resultado").innerHTML = linea("Efectivo", debeEf, contado, tol) + linea("Débito", debeDeb, deb, 0);
      };
      const billetes = () => BILLETES.reduce((s, b) => s + b * valorPaso(c, "b" + b), 0);
      calc();
      c.oninput = ev => {
        if (ev.target.closest(".billetes")) c.querySelector("#cu-billetes").textContent = pesos(billetes());
        calc();
      };
      c.onchange = ev => { if (ev.target.id === "cu-fecha" && ev.target.value && ev.target.value !== fecha) hojaCuadre(ev.target.value); };
      c.onclick = async ev => {
        if (ev.target.closest("#cu-usar-billetes")) { c.querySelector("#cu-efectivo").value = billetes(); c.querySelector(".contar-billetes").open = false; hojaSucia = true; calc(); vibrar(8); return; }
        const b = ev.target.closest("#cu-guardar"); if (!b) return;
        if (num("#cu-efectivo") === null) { aviso("Escribe el efectivo que contaste."); c.querySelector("#cu-efectivo").focus(); return; }
        b.disabled = true;
        try {
          const cuadre = { fecha, fondo: num("#cu-fondo") || 0, salidas: num("#cu-salidas") || 0, efectivo_contado: num("#cu-efectivo"), debito_maquina: num("#cu-debito"), deja_para_manana: num("#cu-deja"), nota: c.querySelector("#cu-nota").value.trim() };
          const r = await api("POST", null, { accion: "cuadre", cuadre });
          const res = r.cuadre.resultado, ok = res.efectivo_cuadra && res.debito_cuadra !== false;
          cerrarHoja();
          if (ok) { celebrar(cuadre.efectivo_contado + (cuadre.debito_maquina || 0), res.debito_cuadra == null ? "Efectivo cuadrado ✓ (falta revisar el débito)" : "Caja cuadrada ✓ efectivo y débito"); }
          else { vibrar([30, 50, 30]); aviso(`Cuadre guardado. ${!res.efectivo_cuadra ? `Efectivo: ${res.dif_efectivo > 0 ? "sobran" : "faltan"} ${pesos(Math.abs(res.dif_efectivo))}. ` : ""}${res.debito_cuadra === false ? `Débito: ${res.dif_debito > 0 ? "sobran" : "faltan"} ${pesos(Math.abs(res.dif_debito))}.` : ""}`, 7000); }
          if (fecha === hoyF) pintarEstadoCuadre(r.cuadre);
        } catch (err) { b.disabled = false; fallo(err, "No se guardó el cuadre"); }
      };
    });
  }

  // ================= ANOTAR CON LA VOZ =================
  // Usa el reconocimiento de voz del navegador (Chrome en Android, Safari en iPhone). El texto lo genera el servicio de voz
  // del celular; la app nunca guarda audio. Nada se guarda solo: lo entendido queda en pantalla para revisar y cobrar.
  const Reconocimiento = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let escucha = null;
  function detenerVoz() { if (escucha) { try { escucha.abort(); } catch (e) {} escucha = null; } $$(".escuchando").forEach(b => b.classList.remove("escuchando")); }
  function escuchar(boton, alTexto) {
    if (!Reconocimiento) { aviso("Este navegador no permite dictar. Prueba con Chrome."); return; }
    if (escucha) { detenerVoz(); return; }
    if (!leerLocal("angie-caja-voz-aviso", false)) { guardarLocal("angie-caja-voz-aviso", true); aviso("Habla después de la vibración. El texto lo hace el servicio de voz del celular: no dictes datos personales.", 5000); }
    const r = new Reconocimiento();
    r.lang = "es-CL"; r.interimResults = false; r.maxAlternatives = 5; r.continuous = false;
    escucha = r; boton.classList.add("escuchando"); vibrar(15);
    r.onresult = e => {
      const res = e.results[0] || [], alts = [];
      for (let k = 0; k < res.length; k++) { const x = (res[k] && res[k].transcript || "").trim(); if (x && !alts.includes(x)) alts.push(x); }
      if (alts.length) alTexto(alts[0], alts);
    };
    r.onerror = e => {
      const m = { "not-allowed": "No hay permiso para el micrófono. Actívalo en los ajustes del navegador para esta página.", "service-not-allowed": "No hay permiso para el micrófono.", "no-speech": "No escuché nada. Toca el micrófono y habla cerca del celular.", "network": "Para dictar se necesita internet.", "audio-capture": "No se encontró el micrófono." }[e.error];
      if (e.error !== "aborted") aviso(m || "No se pudo escuchar. Intenta de nuevo.", 4500);
    };
    r.onend = () => { escucha = null; boton.classList.remove("escuchando"); };
    try { r.start(); } catch (e) { escucha = null; boton.classList.remove("escuchando"); }
  }
  // Entiende frases como "dos calzones talla M efectivo", "un pijama de polar talla 60 a 15.990 con débito".
  const NUMEROS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
  const TALLAS_VOZ = [["triple equis ele", "XXXL"], ["doble equis ele", "XXL"], ["dos equis ele", "XXL"], ["equis equis ele", "XXL"], ["equis ele", "XL"], ["equis ese", "XS"], ["xxxl", "XXXL"], ["xxl", "XXL"], ["xl", "XL"], ["xs", "XS"], ["ese", "S"], ["eme", "M"], ["ele", "L"], ["s", "S"], ["m", "M"], ["l", "L"], ["unica", "Única"]];
  const MEDIOS_VOZ = [["tarjeta de debito", "debito"], ["tarjeta de credito", "credito"], ["debito", "debito"], ["credito", "credito"], ["efectivo", "efectivo"], ["transferencia", "transferencia"], ["fiado", "fiado"]];
  const RELLENO = new Set(["de", "del", "la", "el", "los", "las", "un", "una", "unos", "unas", "por", "favor", "se", "vendio", "vendi", "vendieron", "venta", "pago", "pagado", "pagaron", "pagó", "con", "en", "al", "y", "a", "pesos", "lucas", "luca", "mil", "palos", "cada", "uno", "talla", "quiero", "vender", "anotar", "anota", "nueva", "otra", "llevo", "llevaron", "cobrar", "cobra"]);
  function entenderVenta(texto) {
    const r = { cantidad: 1, talla: "", medio: null, precio: null, q: "" };
    let crudo = texto.toLowerCase().replace(/\$/g, "");
    const lucas = crudo.match(/(\d+)\s*lucas?\b/);
    const pr = crudo.match(/(?:\ba\s+|\bpor\s+|\bde\s+)?(\d{1,3}(?:[.\s]\d{3})+|\d{4,7})(?:\s*pesos)?/);
    if (lucas) { r.precio = +lucas[1] * 1000; crudo = crudo.replace(lucas[0], " "); }
    else if (pr) { r.precio = +pr[1].replace(/[.\s]/g, ""); crudo = crudo.replace(pr[0], " "); }
    let s = " " + norm(crudo) + " ";
    for (const [frase, m] of MEDIOS_VOZ) if (s.includes(" " + frase + " ")) { r.medio = m; s = s.replace(" " + frase + " ", " "); break; }
    const ti = s.indexOf(" talla ");
    if (ti >= 0) {
      const tras = s.slice(ti + 7).trim();
      const num = tras.match(/^(\d{1,3}(?:\s*[a-f])?)\b/);
      if (num) { r.talla = num[1].replace(/\s+/g, "").toUpperCase(); s = s.slice(0, ti) + " " + tras.slice(num[0].length); }
      else for (const [frase, t] of TALLAS_VOZ) if ((tras + " ").startsWith(frase + " ")) { r.talla = t; s = s.slice(0, ti) + " " + tras.slice(frase.length); break; }
    }
    const pal = s.trim().split(" ").filter(Boolean);
    while (pal.length > 1 && RELLENO.has(pal[0]) && !NUMEROS[pal[0]]) pal.shift(); // "vender dos calzones" → "dos calzones"
    if (pal.length && (NUMEROS[pal[0]] || /^\d{1,2}$/.test(pal[0]))) { r.cantidad = Math.min(50, NUMEROS[pal[0]] || +pal[0]); pal.shift(); }
    // Precio dicho en palabras o con chilenismos: "a quince lucas", "diez mil quinientos", "una luca y media".
    if (r.precio == null && window.Entender) {
      const m = Entender.monto(texto.replace(/\btalla\s+\S+/gi, " ")), lista = Entender.numeros(texto);
      if (m && m.valor >= 100 && lista.some(x => x.conMultiplicador || x.valor >= 100)) r.precio = m.valor;
    }
    r.q = pal.filter(w => !RELLENO.has(w) && !(window.Entender && Entender.numeros(w).length && w !== "una" && w !== "un")).join(" ");
    return r;
  }
  function ventaPorVoz(texto) {
    const r = entenderVenta(texto);
    if (r.medio) { const b = $(`#medio [data-valor="${r.medio}"]`); if (b) b.click(); }
    if (!r.q) { if (r.medio) aviso(`Entendí: pago con ${NOMBRES[r.medio].toLowerCase()}.`); else aviso(`Escuché: "${texto}". No reconocí una prenda; búscala o vuelve a dictar.`, 5000); return; }
    const p = buscarCatalogo(r.q, 1)[0];
    if (!p) { $("#buscar").value = r.q; $("#buscar").dispatchEvent(new Event("input")); aviso(`Escuché: "${texto}". Elige la prenda de la lista o anótala a mano.`, 5000); return; }
    agregarLinea(p);
    const l = lineas[lineas.length - 1];
    l.cantidad = r.cantidad;
    if (r.talla) { const t = (p.tallas || []).find(x => norm(x) === norm(r.talla)); l.talla = t || (p.tallas && p.tallas.length ? "" : r.talla); }
    if (r.precio && r.precio >= 100) { l.precio = r.precio; l.sugerido = false; }
    pintarLineas();
    aviso(`Entendí: ${l.cantidad} × ${p.n}${l.talla ? " talla " + l.talla : r.talla ? ` (talla ${r.talla} no está en la lista: elígela)` : ""}${r.medio ? " · " + NOMBRES[r.medio].toLowerCase() : ""}. Revisa y toca Cobrar.`, 6500);
  }
  if (Reconocimiento) { $("#voz-venta").hidden = false; $("#voz-venta").addEventListener("click", () => escuchar($("#voz-venta"), ventaPorVoz)); }

  // ================= HÁBLAME: IR A CUALQUIER PARTE CON LA VOZ (versión 3.9) =================
  // La dueña toca "Háblame" y dice lo que quiere ("¿quién me debe?", "cerré con 10 mil", "llegó ropa", "las ideas").
  // La app entiende con Entender.intencion (entender.js), la lleva sola y le contesta en voz alta.
  // Si no está segura, nunca dice solo "no entendí": muestra sus mejores suposiciones como botones grandes.
  function hablar(texto) {
    if (!("speechSynthesis" in window) || leerLocal("angie-caja-sin-voz", false)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(texto); u.lang = "es-CL"; u.rate = 0.95;
      const voz = speechSynthesis.getVoices().find(v => /^es(-|_)CL/i.test(v.lang)) || speechSynthesis.getVoices().find(v => /^es/i.test(v.lang));
      if (voz) u.voice = voz;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  // "10.000" se lee mejor como "10 mil pesos".
  function palabrasPesos(n) {
    if (n == null) return "";
    if (n >= 1e6 && n % 1e5 === 0) return `${(n / 1e6).toLocaleString("es-CL")} ${n === 1e6 ? "millón" : "millones"} de pesos`;
    if (n >= 1000) { const m = Math.floor(n / 1000), r = n % 1000; return `${m} mil${r ? " " + r : ""} pesos`; }
    return `${n} pesos`;
  }
  const PALABRAS_DE_IR = /\b(quiero|vender|venta|vendo|anotar|anota|nueva|una|un|voy|a|hacer|llevame|lleva|ir|abre|abrir|ver|cobrar|por|favor|la|el|de|me)\b/g;
  function irA(destino, r = {}) {
    const d = Entender.DESTINOS.find(x => x.id === destino);
    const nombreDicho = d ? d.nombre.replace(/[¿?]/g, "") : "";
    if (!d) return;
    if (d.soloDuena && !esDuena()) { aviso("Esa parte es solo para la dueña.", 4000); hablar("Esa parte es solo para la dueña."); return; }
    const t = Entender.normalizar(r.texto || "");
    let dicho = `Te llevo a ${nombreDicho}.`;
    // Las partes que se abren como hoja reemplazan la hoja abierta; para cambiar de pantalla, primero se cierra.
    const abreHoja = ["cierre", "entrada", "calendario", "cuadre", "meta", "ayuda", "respaldo", "salud"].includes(destino);
    // Primero se cierra la hoja (y su paso en el historial del botón atrás) y después se cambia de pantalla.
    if (!abreHoja && !$("#hoja").hidden) { cerrarHoja(); setTimeout(() => irA(destino, r), 260); return; }
    switch (destino) {
      case "cierre": {
        const c = r.cierre && r.cierre.total != null ? r.cierre : null;
        hojaCierreDia(undefined, c);
        dicho = c ? "" : "Abro el cierre del día. Dime o escribe con cuánto cerraste.";
        break;
      }
      case "vender": {
        ir("vender");
        const resto = t.replace(PALABRAS_DE_IR, " ").replace(/\s+/g, " ").trim();
        if (resto.length >= 3) setTimeout(() => ventaPorVoz(r.texto), 200);
        break;
      }
      case "entrada": hojaEntrada(); dicho = "Anota lo que llegó."; break;
      case "inventario": ir("inventario", { filtro: /repon|falta|queda poco/.test(t) ? "reponer" : undefined }); break;
      case "resumen": ir("resumen"); break;
      case "inicio": ir("inicio"); break;
      case "notas": ir("notas", { filtro: /compra|falta/.test(t) ? "compras" : /record|acordar|olvid/.test(t) ? "recordar" : undefined }); break;
      case "fiados": ir("fiados", { filtro: "deben" }); break;
      case "clientas": ir("clientas", { filtro: /encarg|llego/.test(t) ? "encargos" : undefined }); break;
      case "ganancia": ir("orden", { filtro: "resultado" }); break;
      case "gastos": ir("orden", { filtro: "gastos" }); break;
      case "compras": ir("orden", { filtro: "compras" }); break;
      case "proveedores": ir("orden", { filtro: "proveedores" }); break;
      case "innovacion": ir("innovacion"); dicho = "Te llevo a Innovación, donde están tus ideas. Toca Escuchar en cada una."; break;
      case "precios": ir("precios"); break;
      case "calendario": hojaCalendario(); break;
      case "cuadre": hojaCuadre(); break;
      case "meta": esDuena() ? hojaMeta() : aviso("La meta la cambia la dueña."); break;
      case "codigo": escanearVenta(false); break;
      case "ayuda": hojaGuia(); break;
      case "respaldo": esDuena() ? hojaRespaldo() : aviso("El respaldo lo descarga la dueña."); break;
      case "salud": hojaSalud(); dicho = "Reviso qué datos faltan o están raros."; break;
    }
    if (dicho) { aviso(dicho, 3500); hablar(dicho); }
  }
  function queQuisoDecir(r) {
    $("#aviso").hidden = true;
    const opciones = Entender.DESTINOS.filter(d => !d.soloDuena || esDuena());
    const sugeridas = r.ranking.filter(x => !x.soloDuena || esDuena()).slice(0, 3);
    abrirHoja("¿Qué quieres hacer?", `
      ${r.texto ? `<p class="ayuda">Escuché: «<b>${esc(r.texto)}</b>».</p>` : ""}
      ${sugeridas.length ? `<p class="intro-suave">Creo que quieres:</p><div class="voz-sugeridas">${sugeridas.map(x => `<button type="button" class="boton boton-principal ancho" data-voz-destino="${x.id}">${esc(x.nombre)}</button>`).join("")}</div>` : `<p class="intro-suave">Toca adónde quieres ir:</p>`}
      <button type="button" class="boton boton-suave ancho" id="voz-otra-vez"><svg class="ico"><use href="#i-microfono"/></svg> Volver a hablar</button>
      <h3 class="menu-titulo">Todas las partes de la app</h3>
      <div class="voz-todas">${opciones.map(d => `<button type="button" class="voz-opcion" data-voz-destino="${d.id}">${esc(d.nombre)}</button>`).join("")}</div>`, c => {
      c.onclick = e => {
        const b = e.target.closest("[data-voz-destino]");
        if (b) { irA(b.dataset.vozDestino, { texto: r.texto, cierre: r.cierre }); return; }
        if (e.target.closest("#voz-otra-vez")) { cerrarHoja(); setTimeout(() => asistente($("#hablame")), 250); }
      };
    });
    hablar(sugeridas.length ? `¿Quieres ir a ${sugeridas[0].nombre.replace(/[¿?]/g, "")}? Toca la opción.` : "No alcancé a entender. Toca adónde quieres ir.");
  }
  function asistente(boton) {
    if (!Reconocimiento) { queQuisoDecir({ texto: "", ranking: [], cierre: null }); aviso("Este celular no permite hablarle a la app desde este navegador. Prueba con Chrome.", 5000); return; }
    try { speechSynthesis.cancel(); } catch (e) {}
    aviso("Te escucho… di adónde quieres ir o con cuánto cerraste.", 3000);
    escuchar(boton, (texto, alts) => {
      const m = Entender.mejorAlternativa(alts, a => { const r = Entender.intencion(a); return Object.assign(r, { puntaje: (r.ranking[0] ? r.ranking[0].puntos : 0) + (r.segura ? 1 : 0) }); });
      const r = m ? m.r : Entender.intencion(texto);
      if (r.destino && r.segura) irA(r.destino, r); else queQuisoDecir(r);
    });
  }
  $$("[data-hablame]").forEach(b => b.addEventListener("click", () => asistente(b)));
  if (!Reconocimiento) $$("[data-hablame] small").forEach(x => { x.textContent = "Toca para elegir adónde ir"; });

  // ================= CÓDIGOS DE BARRAS =================
  // Lee el código de la etiqueta con la cámara. Si el celular trae lector incorporado (BarcodeDetector: Chrome en Android)
  // se usa ese; si no (iPhone, Windows, algunos Android), se usa el lector propio de la app (lector.js), que mira cuadros
  // de la cámara y exige leer el mismo número 2 veces seguidas (3 si es un EAN-8, que es más corto) antes de aceptarlo.
  // La primera vez se elige a qué prenda y talla corresponde; desde ahí la app la reconoce sola en Vender y en Llegó mercadería.
  // La cámara se apaga al leer el código o al cerrar; no se guarda ni se envía ninguna imagen.
  let camara = null, turnoCamara = 0;
  const codigoOk = c => /^[0-9A-Za-z.\-]{4,40}$/.test(c);
  const hayCamara = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const puedeEscanear = () => hayCamara() && ("BarcodeDetector" in window || typeof Lector !== "undefined");
  function detenerCamara() {
    turnoCamara++;
    if (!camara) return;
    camara.activa = false; clearTimeout(camara.t);
    try { camara.stream && camara.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    camara = null;
  }
  // Devuelve { nativo, leer(video) → { texto, formato } | null } o null si no hay cómo leer.
  async function crearLector(soloPropio) {
    if (!soloPropio && "BarcodeDetector" in window) {
      try {
        const soportados = await BarcodeDetector.getSupportedFormats().catch(() => []);
        const preferidos = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "itf", "codabar", "qr_code"].filter(f => soportados.includes(f));
        if (preferidos.length) {
          const det = new BarcodeDetector({ formats: preferidos });
          return { nativo: true, leer: async video => { const r = await det.detect(video); return r.length ? { texto: String(r[0].rawValue || "").trim(), formato: r[0].format || "" } : null; } };
        }
      } catch (e) { /* sigue con el lector propio */ }
    }
    if (typeof Lector === "undefined") return null;
    const lienzo = document.createElement("canvas"), ctx = lienzo.getContext("2d", { willReadFrequently: true });
    return { nativo: false, leer: async video => {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return null;
      // Solo la franja del medio (donde está la mira), sin achicarla: las barras finas necesitan cada píxel.
      const sw = Math.round(vw * 0.86), sh = Math.round(vh * 0.5), sx = Math.round((vw - sw) / 2), sy = Math.round((vh - sh) / 2);
      const k = Math.min(1, 1280 / sw), w = Math.round(sw * k), h = Math.round(sh * k);
      if (lienzo.width !== w) lienzo.width = w;
      if (lienzo.height !== h) lienzo.height = h;
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
      return Lector.leerImagen(Lector.gris(ctx.getImageData(0, 0, w, h).data, w, h), w, h);
    } };
  }
  async function traerCodigos() {
    const d = await api("GET", { accion: "codigos" });
    codigos = d.codigos || {}; guardarLocal("angie-caja-codigos", codigos); pintarAjustes();
    return codigos;
  }
  const prendaDeCodigo = x => x.producto && porId[x.producto] ? porId[x.producto] : { id: null, n: x.descripcion, tallas: [] };
  // extra (opcional): { arriba: html que va sobre la cámara, alTocar(ev, c) → true si atendió el toque,
  //   ignorar: código recién leído que no se vuelve a contar hasta que salga de la cámara por 1,2 segundos }
  function hojaEscaner(titulo, alLeer, extra = {}) {
    const puede = puedeEscanear();
    abrirHoja(titulo, `${extra.arriba || ""}
      ${puede ? `<div class="camara"><video id="esc-video" playsinline muted></video><i class="mira"></i></div><p class="ayuda" id="esc-estado">Abriendo la cámara… Apunta al código de barras de la etiqueta.</p>`
        : `<p class="ayuda">Este equipo no tiene cámara disponible para la app (o el navegador no la permite). Escribe los números que aparecen bajo las barras.</p>`}
      <div class="campo"><label for="esc-manual">${puede ? "O escribe el código" : "Código"}</label><input id="esc-manual" type="text" inputmode="numeric" maxlength="40" autocomplete="off" placeholder="Ej: 7801234567890"></div>
      <button type="button" class="boton boton-suave ancho" id="esc-usar">Usar este código</button>`, async c => {
      c.onclick = ev => {
        if (extra.alTocar && extra.alTocar(ev, c)) return;
        if (!ev.target.closest("#esc-usar")) return;
        const v = c.querySelector("#esc-manual").value.trim();
        if (!codigoOk(v)) { aviso("Escribe el código (solo números o letras, mínimo 4)."); return; }
        detenerCamara(); alLeer(v);
      };
      if (!puede) { setTimeout(() => { const i = c.querySelector("#esc-manual"); if (i) i.focus(); }, 300); return; }
      const estado = t => { const s = c.querySelector("#esc-estado"); if (s) s.textContent = t; };
      const turno = turnoCamara;
      try {
        let lector = await crearLector();
        if (!lector) throw new Error("sin lector");
        // Se pide buena resolución: con el lector propio, cada barra fina necesita al menos 2 píxeles.
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        const video = c.querySelector("#esc-video");
        // Si la hoja se cerró o cambió mientras se pedía permiso, la cámara se apaga de inmediato.
        if (!video || turno !== turnoCamara || $("#hoja").hidden) { stream.getTracks().forEach(t => t.stop()); return; }
        camara = { stream, activa: true };
        try { const pista = stream.getVideoTracks()[0], cap = pista.getCapabilities ? pista.getCapabilities() : {}; if (cap.focusMode && cap.focusMode.includes("continuous")) await pista.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) {}
        video.srcObject = stream; await video.play();
        estado(lector.nativo ? "Apunta al código de barras. Se lee solo." : "Apunta al código de barras dentro del marco, a un palmo de distancia y con buena luz. Se lee solo.");
        let previo = "", veces = 0, errores = 0, intentos = 0, ignorar = extra.ignorar || "", vistoIgnorado = Date.now();
        const buscar = async () => {
          if (!camara || !camara.activa || turno !== turnoCamara) return;
          try {
            const r = await lector.leer(video);
            const cod = r && r.texto ? String(r.texto).trim() : "";
            // La prenda recién agregada sigue frente a la cámara: no se cuenta de nuevo hasta que la saquen.
            if (ignorar) { if (cod === ignorar) vistoIgnorado = Date.now(); else if (Date.now() - vistoIgnorado > 1200) ignorar = ""; }
            if (cod && codigoOk(cod) && cod !== ignorar) {
              // Lector propio: el mismo número en cuadros seguidos, para no aceptar una lectura al azar.
              veces = cod === previo ? veces + 1 : 1; previo = cod;
              const hace = lector.nativo ? 1 : (r.formato === "ean_8" ? 3 : 2);
              if (veces >= hace) { vibrar([15, 40, 15]); detenerCamara(); alLeer(cod); return; }
            }
            errores = 0;
          } catch (e) {
            // Si el lector incorporado falla una y otra vez, se cambia al lector propio.
            if (lector.nativo && ++errores > 5 && typeof Lector !== "undefined") { lector = await crearLector(true); errores = 0; }
          }
          if (++intentos === 40) estado("¿No lo lee? Acerca o aleja un poco el celular, que no brille la etiqueta, o escribe los números de abajo.");
          if (camara) camara.t = setTimeout(buscar, lector.nativo ? 220 : 90);
        };
        buscar();
      } catch (e) {
        detenerCamara();
        estado(e && e.name === "NotAllowedError" ? "No hay permiso para la cámara. Actívalo en los ajustes del navegador para esta página, o escribe el código." : "No se pudo abrir la cámara. Escribe el código.");
      }
    });
  }

  // Al ver un código nuevo, propone prendas probables: (1) la de un código ya guardado que se parece mucho
  // (las marcas suelen numerar seguidas las tallas de un mismo modelo) y (2) las del catálogo cuyo número de modelo
  // aparece dentro del código. Son solo sugerencias: ella elige.
  function sugerirPorCodigo(cod) {
    const c = String(cod).toLowerCase().replace(/[^0-9a-z]/g, ""), vistas = new Set(), out = [];
    const sumar = (p, por) => { const k = p.id || p.n; if (!k || vistas.has(k) || out.length >= 4) return; vistas.add(k); out.push(Object.assign({}, p, { por })); };
    if (c.length >= 12) for (const [k, x] of Object.entries(codigos)) {
      const o = String(k).toLowerCase();
      if (o.length === c.length && o !== c && o.slice(0, c.length - 3) === c.slice(0, c.length - 3)) sumar(prendaDeCodigo(x), `Parecido al código de ${x.descripcion}${x.talla ? " talla " + x.talla : ""}`);
    }
    for (const p of CATALOGO) {
      if (!p.id) continue;
      const modelos = (p.id.toLowerCase().match(/\d{3,}/g) || []).filter(m => m.length >= 4 || c.length <= 12);
      if (modelos.some(m => c.includes(m))) sumar(p, "Su número de modelo está en el código");
    }
    return out;
  }
  // Busca el código; si es nuevo, pide elegir la prenda y la talla y lo guarda.
  function conCodigo(cod, alListo) {
    if (codigos[cod]) { alListo(codigos[cod]); return; }
    const est = { p: null, res: [], sug: sugerirPorCodigo(cod) };
    const html = () => `<div class="elegida"><b>Código nuevo: ${esc(cod)}</b></div>
      <p class="ayuda">¿A qué prenda corresponde? Se elige una sola vez; la próxima vez la app la reconoce sola.</p>
      ${est.p ? `<div class="elegida"><b>${esc(est.p.n)}</b><button type="button" class="enlace" id="cod-cambiar">Cambiar</button></div>
        <div class="campo"><label for="cod-talla">Talla de esta etiqueta</label>${est.p.tallas && est.p.tallas.length ? `<select id="cod-talla"><option value="">Sin talla / varias</option>${est.p.tallas.map(t => `<option>${esc(t)}</option>`).join("")}</select>` : `<input id="cod-talla" type="text" maxlength="16" placeholder="Opcional">`}</div>
        <button type="button" class="boton boton-principal" id="cod-guardar">Guardar y seguir</button>`
      : `${est.sug.length ? `<span class="etiqueta">¿Es alguna de estas?</span><ul class="resultados" id="cod-sug">${est.sug.map((p, i) => `<li><button type="button" data-s="${i}"><span>${esc(p.n)}<small>${esc(p.por)}</small></span><i class="mas">+</i></button></li>`).join("")}</ul><span class="etiqueta">Si no, búscala</span>` : ""}
        <div class="buscador"><svg class="ico"><use href="#i-buscar"/></svg><input id="cod-buscar" type="search" placeholder="Buscar la prenda" autocomplete="off" aria-label="Buscar prenda"></div><ul class="resultados" id="cod-res"></ul>`}`;
    abrirHoja("Asociar código", html(), c => {
      c.oninput = ev => {
        if (ev.target.id !== "cod-buscar") return;
        const q = ev.target.value; est.res = buscarCatalogo(q, 6);
        c.querySelector("#cod-res").innerHTML = est.res.map((p, i) => `<li><button type="button" data-i="${i}"><span>${esc(p.n)}<small>${esc(p.extra)}</small></span><i class="mas">+</i></button></li>`).join("")
          + (q.trim().length > 1 ? `<li><button type="button" data-libre="${esc(q.trim().slice(0, 80))}"><span>Anotar "${esc(q.trim())}"<small>Prenda escrita a mano</small></span><i class="mas">+</i></button></li>` : "");
      };
      c.onclick = async ev => {
        const s = ev.target.closest("#cod-sug button");
        if (s) { est.p = est.sug[+s.dataset.s]; c.innerHTML = html(); vibrar(8); return; }
        const r = ev.target.closest("#cod-res button");
        if (r) { est.p = r.dataset.libre ? { id: null, n: r.dataset.libre, tallas: [] } : est.res[+r.dataset.i]; c.innerHTML = html(); vibrar(8); return; }
        if (ev.target.closest("#cod-cambiar")) { est.p = null; c.innerHTML = html(); return; }
        const b = ev.target.closest("#cod-guardar"); if (!b) return;
        b.disabled = true;
        try {
          const d = await api("POST", null, { accion: "codigo", codigo: { codigo: cod, producto: est.p.id || null, descripcion: est.p.n, talla: c.querySelector("#cod-talla").value.trim() } });
          codigos[cod] = d.codigo; guardarLocal("angie-caja-codigos", codigos); pintarAjustes();
          hojaSucia = false; alListo(d.codigo);
        } catch (err) { b.disabled = false; fallo(err, "No se guardó el código"); }
      };
      setTimeout(() => { const i = c.querySelector("#cod-buscar"); if (i && !est.sug.length) i.focus(); }, 300);
    });
  }
  // Vender escaneando: cada prenda leída se suma a la venta y la cámara se abre de nuevo para la siguiente.
  // Si se lee dos veces la misma prenda y talla, sube la cantidad en vez de repetir la línea.
  let escaneadas = 0, ultimaEscaneada = "";
  function agregarPorCodigo(x) {
    const p = prendaDeCodigo(x), talla = x.talla || "";
    const igual = lineas.find(l => (l.producto || null) === (p.id || null) && l.descripcion === (p.n || "") && (l.talla || "") === talla);
    if (igual) { igual.cantidad = (+igual.cantidad || 1) + 1; pintarLineas(); }
    else { agregarLinea(p); const l = lineas[lineas.length - 1]; if (talla) l.talla = talla; pintarLineas(); }
    escaneadas++; ultimaEscaneada = `${p.n}${talla ? " talla " + talla : ""}`;
  }
  function escanearVenta(seguir, recien = "") {
    if (!seguir) { escaneadas = 0; ultimaEscaneada = ""; }
    if (vistaActual !== "vender") ir("vender");
    const arriba = escaneadas ? `<div class="esc-cuenta" role="status"><b>✓ ${escaneadas} ${escaneadas === 1 ? "prenda agregada" : "prendas agregadas"}</b><small>Última: ${esc(ultimaEscaneada)}</small></div>
      <button type="button" class="boton boton-principal ancho" id="esc-listo">Listo, ir a cobrar</button>
      <p class="ayuda">¿Lleva otra prenda? Apunta a su código. Si lleva 2 iguales, saca la etiqueta de la cámara y vuelve a mostrarla, o usa el + en la venta.</p>` : "";
    hojaEscaner(escaneadas ? "Escanear otra prenda" : "Escanear prenda", cod => conCodigo(cod, x => { agregarPorCodigo(x); vibrar(10); escanearVenta(true, cod); }), {
      arriba, ignorar: seguir ? recien : "",
      alTocar: ev => {
        if (!ev.target.closest("#esc-listo")) return false;
        cerrarHoja();
        setTimeout(() => {
          const sinTalla = lineas.some(l => l.tallas && l.tallas.length && !l.talla), sinPrecio = lineas.some(l => !(+l.precio > 0));
          aviso(sinTalla || sinPrecio ? `Revisa ${sinTalla ? "la talla" : ""}${sinTalla && sinPrecio ? " y " : ""}${sinPrecio ? "el precio" : ""} de cada prenda, elige cómo pagó y toca Cobrar.` : "Elige cómo pagó y toca Cobrar.", 4500);
          const g = $("#medio"); if (g) g.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 260);
        return true;
      }
    });
  }
  $$("[data-escanear]").forEach(b => b.addEventListener("click", () => escanearVenta(false)));
  $("#ver-codigos").addEventListener("click", () => {
    const lista = Object.entries(codigos).sort((a, b) => a[1].descripcion.localeCompare(b[1].descripcion));
    abrirHoja("Códigos de barras", `
      <p class="ayuda">En Vender toca <b>Escanear prenda</b> (o en Llegó mercadería, el botón del código) y apunta la cámara a la etiqueta. La primera vez eliges la prenda y la talla; después se reconoce sola.${puedeEscanear() ? "" : " Este equipo no permite usar la cámara para leer códigos: se pueden escribir a mano."}</p>
      <button type="button" class="boton boton-principal ancho" id="cod-probar"><svg class="ico"><use href="#i-codigo"/></svg> Asociar un código nuevo</button>
      <span class="etiqueta">${lista.length} código${lista.length === 1 ? "" : "s"} asociado${lista.length === 1 ? "" : "s"}</span>
      ${lista.map(([k, x]) => `<div class="mov"><span>${esc(x.descripcion)}${x.talla ? " · " + esc(x.talla) : ""}<small>${esc(k)}</small></span>${esDuena() ? `<button type="button" class="borrar-mov" data-cod="${esc(k)}" aria-label="Quitar código">✕</button>` : ""}</div>`).join("") || `<p class="ayuda">Todavía no hay códigos asociados.</p>`}`, c => {
      c.onclick = async ev => {
        if (ev.target.closest("#cod-probar")) { hojaEscaner("Asociar código", cod => conCodigo(cod, x => { cerrarHoja(); aviso(`Listo: ${x.descripcion}${x.talla ? " talla " + x.talla : ""}.`); })); return; }
        const b = ev.target.closest("[data-cod]"); if (!b) return;
        if (b.dataset.seguro !== "1") { b.dataset.seguro = "1"; b.textContent = "¿Quitar?"; vibrar(15); return; }
        try { await api("POST", null, { accion: "borrar_codigo", codigo: b.dataset.cod }); delete codigos[b.dataset.cod]; guardarLocal("angie-caja-codigos", codigos); pintarAjustes(); b.closest(".mov").remove(); aviso("Código quitado."); }
        catch (err) { fallo(err, "No se pudo quitar"); }
      };
    });
  });

  // ================= CALENDARIO DE TEMPORADAS =================
  // Junta las fechas comerciales de la página (FECHAS_COMERCIALES de datos.js) con las temporadas de la tienda.
  // "Comprar desde": para tener la mercadería en la tienda 15 días antes de que la página empiece a avisar la fecha.
  const PREPARAR = {
    "Navidad": "pijamas, lencería y ropa para regalar, y bolsas o papel de regalo",
    "Verano": "vestidos, blusas, pantalones frescos y pijamas de verano",
    "el Día de los Enamorados": "conjuntos de lencería para regalar",
    "Vuelta a clases": "pantys escolares, calcetas y pantalón de buzo de colegio",
    "el Día de la Madre": "pijamas y lencería para regalar",
    "el Día del Padre": "pijamas y polares para regalar"
  };
  const TEMPORADAS_TIENDA = [
    { nombre: "Año Nuevo", md: "12-31", antes: 21, que: "ropa interior amarilla para la cábala de Año Nuevo (pedirla antes del 10 de diciembre)" },
    { nombre: "Temporada de invierno", md: "04-01", hasta: "08-31", antes: 45, que: "polar, pijamas afranelados hasta talla 60, ropa térmica, lana, chiporro y calzas forradas" },
    { nombre: "Temporada de verano", md: "10-01", hasta: "02-28", antes: 45, que: "vestidos, blusas, pijamas de verano, calzas deportivas y pantalones frescos" }
  ];
  const mayus = s => s.charAt(0).toUpperCase() + s.slice(1);
  function eventosCalendario() {
    const hoyF = hoyChile().fecha, tope = sumarDias(hoyF, 366), lista = [];
    for (const f of (typeof FECHAS_COMERCIALES !== "undefined" ? FECHAS_COMERCIALES : [])) {
      // El aviso de verano de la página queda dentro de la "Temporada de verano" de la tienda (no se repite).
      const fecha = f.fecha || f.inicio; if (!fecha || f.nombre === "Verano") continue;
      lista.push({ nombre: mayus(f.nombre), fecha, fin: f.fin || null, que: PREPARAR[f.nombre] || "", comprar: sumarDias(fecha, -((f.desde || 30) + 15)) });
    }
    const anio = +hoyF.slice(0, 4);
    for (const t of TEMPORADAS_TIENDA) for (const a of [anio - 1, anio, anio + 1]) {
      const fecha = `${a}-${t.md}`;
      const fin = t.hasta ? (t.hasta < t.md ? `${a + 1}-${t.hasta}` : `${a}-${t.hasta}`) : null;
      lista.push({ nombre: t.nombre, fecha, fin, que: t.que, comprar: sumarDias(fecha, -t.antes), tienda: true });
    }
    return lista.filter(e => (e.fin || e.fecha) >= hoyF && e.fecha <= tope)
      .filter((e, i, arr) => arr.findIndex(x => x.nombre === e.nombre && x.fecha === e.fecha) === i)
      .map(e => ({ ...e, dias: Math.round((Date.parse(e.fecha) - Date.parse(hoyF)) / 864e5), enCurso: e.fecha <= hoyF }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  }
  // La fecha más próxima que ya está en su tiempo de compra (para el aviso de Inicio).
  function eventoCercano() {
    const hoyF = hoyChile().fecha;
    return eventosCalendario().find(e => !e.enCurso && e.comprar <= hoyF && e.dias <= 45) || null;
  }
  function hojaCalendario() {
    const hoyF = hoyChile().fecha;
    const lista = eventosCalendario();
    abrirHoja("Calendario de temporadas", `
      <p class="ayuda">Las fechas que vienen y desde cuándo conviene comprar, para tener la mercadería en la tienda antes de que la página empiece a avisar.</p>
      ${lista.map((e, i) => {
        const compraYa = e.comprar <= hoyF;
        return `<div class="evento ${e.enCurso ? "en-curso" : compraYa ? "comprar-ya" : ""}">
          <div class="evento-cabeza"><b>${esc(e.nombre)}</b><span class="etq ${e.enCurso ? "verde" : e.dias <= 30 ? "rosa" : ""}">${e.enCurso ? `en curso${e.fin ? " hasta el " + esc(fechaCorta(e.fin)) : ""}` : e.dias === 0 ? "hoy" : e.dias === 1 ? "mañana" : `en ${e.dias} días`}</span></div>
          <small>${esc(fechaLarga(e.fecha))}${e.fin && !e.enCurso ? " al " + esc(fechaCorta(e.fin)) : ""}</small>
          ${e.enCurso ? "" : `<p class="evento-compra">${compraYa ? "🛒 <b>Ya es tiempo de comprar</b>" : `Comprar desde el <b>${esc(fechaCorta(e.comprar))}</b>`}</p>`}
          ${e.que ? `<p class="ayuda">Preparar: ${esc(e.que)}.</p>` : ""}
          <div class="fila-botones"><button type="button" class="boton boton-suave" data-ev-nota="${i}">Anotar en la lista de compras</button><button type="button" class="boton boton-suave" data-ev-antes="${i}">Ventas del año pasado</button></div>
          <div class="evento-antes" id="ev-antes-${i}"></div>
        </div>`;
      }).join("")}
      <p class="ayuda">Las fechas comerciales vienen de la página (se actualizan con ella). Las de la tienda son las temporadas de invierno y verano y el Año Nuevo.</p>`, c => {
      c.onclick = async ev => {
        const bn = ev.target.closest("[data-ev-nota]");
        if (bn) { const e = lista[+bn.dataset.evNota]; hojaNota({ tipo: "comprar", texto: `${e.nombre} (${fechaCorta(e.fecha)}): ${e.que || "revisar qué comprar"}`, aviso: e.comprar > hoyF ? e.comprar : "" }); return; }
        const ba = ev.target.closest("[data-ev-antes]");
        if (!ba) return;
        const e = lista[+ba.dataset.evAntes], caja = c.querySelector("#ev-antes-" + ba.dataset.evAntes);
        const desde = sumarDias(e.fecha, -365 - 30);
        const hasta = sumarDias(desde, Math.min(92, Math.round((Date.parse(sumarDias(e.fin || e.fecha, -365)) - Date.parse(desde)) / 864e5)));
        caja.innerHTML = `<div class="esqueleto"></div>`;
        try {
          const { resumen: r } = await api("GET", { accion: "resumen", desde, hasta });
          caja.innerHTML = r.ventas ? `<p class="ayuda">Del ${esc(fechaCorta(desde))} al ${esc(fechaCorta(hasta))} del año pasado: <b>${pesos(r.neto)}</b> en ${r.ventas} ventas.</p><ol class="top">${r.productos.slice(0, 5).map(([k, v]) => `<li><span>${esc(k)} <small class="ayuda">(${v.unidades})</small></span><b>${pesos(v.monto)}</b></li>`).join("")}</ol>`
            : `<p class="ayuda">No hay ventas anotadas en esas fechas del año pasado. Este dato aparecerá desde el próximo año, si se anotan todas las ventas.</p>`;
        } catch (err) { caja.innerHTML = ""; fallo(err, "No se pudo cargar"); }
      };
    });
  }
  $("#ver-calendario").addEventListener("click", hojaCalendario);
  $("#ver-salud").addEventListener("click", hojaSalud);

  // ================= CLIENTAS (CRM, versión 3.8) =================
  // Para llevar un orden, sin obligación: nombre o apodo, tallas, gustos, quién la recomendó, etiquetas y encargos.
  // Nunca teléfonos, RUT, correos ni direcciones. El historial sale de las ventas donde se anotó su nombre (también las fiadas).
  const ETIQUETAS = { frecuente: "Frecuente", nueva: "Nueva", regalos: "Compra regalos", tallas_grandes: "Tallas grandes", por_mayor: "Por mayor", recomienda: "Recomienda la tienda" };
  const ESTADOS = { pedido: ["Pedido", "oro"], llego: ["Llegó: avisarle", "rosa"], avisada: ["Ya le avisé", "azul"], entregado: ["Se lo llevó", "verde"], no_se_consiguio: ["No se consiguió", "rojo"] };
  const filtroClientas = chips("#filtro-clientas", () => pintarClientas());
  async function traerClientas() {
    const d = await api("GET", { accion: "clientas" });
    clientas = d.clientas || []; guardarLocal("angie-caja-clientas", clientas);
    const llegaron = clientas.reduce((s, c) => s + (c.encargos || []).filter(e => e.estado === "llego").length, 0);
    $("#menu-clientas").textContent = clientas.length ? `${clientas.length} clienta${clientas.length > 1 ? "s" : ""}${llegaron ? ` · ${llegaron} encargo${llegaron > 1 ? "s" : ""} llegó` : ""}` : "Tallas, gustos y lo que pidieron";
    return clientas;
  }
  async function cargarClientas() {
    pintarClientas();
    try { await traerClientas(); pintarClientas(); } catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); }
  }
  const encargosDe = (c, estados) => (c.encargos || []).filter(e => estados.includes(e.estado));
  function actualizarClienta(c) {
    clientas = clientas.filter(x => x.id !== c.id).concat(c); guardarLocal("angie-caja-clientas", clientas);
    if (vistaActual === "clientas") pintarClientas(); else if (vistaActual === "inicio") pintarAlertas();
  }
  function pintarClientas() {
    const pend = clientas.reduce((s, c) => s + encargosDe(c, ["pedido"]).length, 0), llego = clientas.reduce((s, c) => s + encargosDe(c, ["llego"]).length, 0);
    $("#cifras-clientas").innerHTML = cifra(clientas.length, clientas.length === 1 ? "clienta anotada" : "clientas anotadas", "destacada") + cifra(pend, pend === 1 ? "encargo por conseguir" : "encargos por conseguir", "", 1) + cifra(llego, "llegaron: avisar", llego ? "alerta-cifra" : "", 2);
    const q = norm($("#buscar-clienta").value), f = filtroClientas();
    const lista = clientas.filter(c => (!q || norm([c.nombre, c.tallas, c.gustos, c.nota, ...(c.encargos || []).map(e => e.prenda)].join(" ")).includes(q))
      && (f === "todas" || (f === "encargos" && encargosDe(c, ["pedido", "llego", "avisada"]).length) || (f === "llego" && encargosDe(c, ["llego"]).length) || (f === "frecuente" && (c.etiquetas || []).includes("frecuente"))))
      .sort((a, b) => encargosDe(b, ["llego"]).length - encargosDe(a, ["llego"]).length || encargosDe(b, ["pedido"]).length - encargosDe(a, ["pedido"]).length || a.nombre.localeCompare(b.nombre));
    $("#lista-clientas").innerHTML = lista.map((c, i) => {
      const meta = [];
      const ll = encargosDe(c, ["llego"]).length, pe = encargosDe(c, ["pedido"]).length;
      if (ll) meta.push(`<span class="etq rosa">llegó lo que pidió</span>`);
      if (pe) meta.push(`<span class="etq oro">${pe} encargo${pe > 1 ? "s" : ""}</span>`);
      if (c.tallas) meta.push(`<span class="etq azul">${esc(c.tallas.slice(0, 30))}</span>`);
      (c.etiquetas || []).slice(0, 2).forEach(x => meta.push(`<span class="etq">${esc(ETIQUETAS[x] || x)}</span>`));
      const fiado = fiados.find(x => norm(x.nombre) === norm(c.nombre) && x.saldo > 0);
      return `<button type="button" class="cuenta" data-clid="${esc(c.id)}" style="animation-delay:${Math.min(i, 12) * 25}ms">
        <span class="avatar">${esc((c.nombre.trim()[0] || "?").toUpperCase())}</span>
        <div class="cuenta-info"><b>${esc(c.nombre)}</b><div class="meta">${meta.join("")}</div>${c.gustos ? `<small class="gustos">${esc(c.gustos.slice(0, 70))}</small>` : ""}</div>
        ${fiado ? `<div class="cuenta-saldo"><b>${pesos(fiado.saldo)}</b><span>debe</span></div>` : ""}</button>`;
    }).join("") || `<div class="vacio"><img src="/caja/monograma.svg" alt="" width="56" height="56"><p>${clientas.length ? "Nadie en este filtro." : "Aquí puedes anotar a tus clientas: su talla, lo que le gusta y lo que te encargó."}</p>${clientas.length ? "" : `<button type="button" class="boton boton-principal" id="primera-clienta">Anotar una clienta</button>`}</div>`;
  }
  $("#buscar-clienta").addEventListener("input", pintarClientas);
  $("#lista-clientas").addEventListener("click", e => {
    if (e.target.closest("#primera-clienta")) { hojaEditarClienta(); return; }
    const b = e.target.closest("[data-clid]"); if (b) hojaClienta(b.dataset.clid);
  });
  $("#nueva-clienta").addEventListener("click", () => hojaEditarClienta());

  function hojaEditarClienta(id) {
    const c = clientas.find(x => x.id === id) || { id: nuevaId().slice(0, 16), nombre: "", tallas: "", gustos: "", recomendada_por: "", etiquetas: [], nota: "" };
    const nueva = !id;
    abrirHoja(nueva ? "Nueva clienta" : "Editar clienta", `
      <div class="campo"><label for="cl-nombre">Nombre o apodo</label><input id="cl-nombre" type="text" maxlength="40" value="${esc(c.nombre)}" placeholder="Ej: Sra. Marta (la del pasaje)" autocomplete="off"></div>
      <div class="campo"><label for="cl-tallas">Sus tallas (opcional)</label><input id="cl-tallas" type="text" maxlength="80" value="${esc(c.tallas)}" placeholder="Ej: sostén 46C, calzón XL, pijama 54"></div>
      <div class="campo"><label for="cl-gustos">Lo que le gusta (opcional)</label><input id="cl-gustos" type="text" maxlength="200" value="${esc(c.gustos)}" placeholder="Ej: colores claros, algodón, sin barba"></div>
      <div class="campo"><label for="cl-recomendo">¿Quién la recomendó? (opcional)</label><input id="cl-recomendo" type="text" maxlength="40" value="${esc(c.recomendada_por)}" placeholder="Nombre de otra clienta" list="cl-lista"><datalist id="cl-lista">${clientas.filter(x => x.id !== c.id).slice(0, 200).map(x => `<option value="${esc(x.nombre)}">`).join("")}</datalist></div>
      <span class="etiqueta">Etiquetas (opcional)</span>
      <div class="chips envuelve" id="cl-etq">${Object.entries(ETIQUETAS).map(([k, v]) => `<button type="button" data-valor="${k}" aria-pressed="${(c.etiquetas || []).includes(k)}">${v}</button>`).join("")}</div>
      <div class="campo"><label for="cl-nota">Nota (opcional)</label><input id="cl-nota" type="text" maxlength="200" value="${esc(c.nota)}" placeholder="Ej: viene los sábados"></div>
      <button type="button" class="boton boton-principal" id="cl-guardar">${nueva ? "Guardar clienta" : "Guardar cambios"}</button>
      <p class="ayuda">No escribas teléfonos, RUT, correos ni direcciones: la app los borra solos.</p>`, h => {
      h.querySelector("#cl-etq").onclick = e => { const b = e.target.closest("button"); if (!b) return; b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true"); hojaSucia = true; vibrar(5); };
      h.querySelector("#cl-guardar").onclick = async ev => {
        const nombre = h.querySelector("#cl-nombre").value.trim();
        if (!nombre) { aviso("Escribe el nombre o un apodo."); return; }
        ev.target.disabled = true;
        try {
          const r = await api("POST", null, { accion: "clienta", clienta: { id: c.id, nombre, tallas: h.querySelector("#cl-tallas").value, gustos: h.querySelector("#cl-gustos").value, recomendada_por: h.querySelector("#cl-recomendo").value, nota: h.querySelector("#cl-nota").value, etiquetas: [...h.querySelectorAll('#cl-etq [aria-pressed="true"]')].map(b => b.dataset.valor) } });
          actualizarClienta(r.clienta); hojaSucia = false; cerrarHoja(); aviso(nueva ? "Clienta guardada." : "Cambios guardados.");
          if (!nueva) setTimeout(() => hojaClienta(r.clienta.id), 240);
        } catch (err) { ev.target.disabled = false; fallo(err, "No se guardó"); }
      };
      setTimeout(() => { const i = h.querySelector("#cl-nombre"); if (i && nueva) i.focus(); }, 320);
    });
  }

  function hojaClienta(id) {
    const c = clientas.find(x => x.id === id); if (!c) return;
    const fiado = fiados.find(x => norm(x.nombre) === norm(c.nombre));
    const recomendadas = clientas.filter(x => x.recomendada_por && norm(x.recomendada_por) === norm(c.nombre));
    const encargos = (c.encargos || []).slice().sort((a, b) => (["llego", "pedido", "avisada", "entregado", "no_se_consiguio"].indexOf(a.estado) - ["llego", "pedido", "avisada", "entregado", "no_se_consiguio"].indexOf(b.estado)) || b.fecha.localeCompare(a.fecha));
    const sig = { pedido: ["llego", "Llegó"], llego: ["avisada", "Ya le avisé"], avisada: ["entregado", "Se lo llevó"] };
    abrirHoja(c.nombre, `
      <div class="ficha-clienta">
        ${c.tallas ? `<p><b>Tallas:</b> ${esc(c.tallas)}</p>` : ""}
        ${c.gustos ? `<p><b>Le gusta:</b> ${esc(c.gustos)}</p>` : ""}
        ${c.recomendada_por ? `<p><b>La recomendó:</b> ${esc(c.recomendada_por)}</p>` : ""}
        ${recomendadas.length ? `<p><b>Ha recomendado a:</b> ${recomendadas.map(x => esc(x.nombre)).join(", ")}</p>` : ""}
        ${(c.etiquetas || []).length ? `<p>${c.etiquetas.map(x => `<span class="etq">${esc(ETIQUETAS[x] || x)}</span>`).join(" ")}</p>` : ""}
        ${c.nota ? `<p><b>Nota:</b> ${esc(c.nota)}</p>` : ""}
        ${fiado ? `<p><b>Fiado:</b> ${fiado.saldo > 0 ? `debe ${pesos(fiado.saldo)}` : "al día"} <button type="button" class="enlace" data-ver-fiado="${esc(fiado.id)}">ver cuenta</button></p>` : ""}
      </div>
      <button type="button" class="boton boton-suave ancho" id="cf-editar">Editar datos</button>
      <h3 class="sub-hoja">Encargos</h3>
      <div id="cf-encargos">${encargos.map(e => `<div class="encargo-fila">
          <div><b>${esc(e.cantidad > 1 ? e.cantidad + " × " : "")}${esc(e.prenda)}${e.talla ? " · talla " + esc(e.talla) : ""}</b><small>${esc(fechaCorta(e.fecha))}${e.nota ? " · " + esc(e.nota) : ""}</small><span class="etq ${ESTADOS[e.estado][1]}">${ESTADOS[e.estado][0]}</span></div>
          <div class="encargo-botones">${sig[e.estado] ? `<button type="button" class="boton boton-principal chico" data-enc="${esc(e.id)}" data-estado="${sig[e.estado][0]}">${sig[e.estado][1]}</button>` : ""}${e.estado === "pedido" ? `<button type="button" class="boton boton-suave chico" data-enc="${esc(e.id)}" data-estado="no_se_consiguio">No se pudo</button>` : ""}${["entregado", "no_se_consiguio"].includes(e.estado) ? `<button type="button" class="boton boton-suave chico" data-borrar-enc="${esc(e.id)}">Quitar</button>` : ""}</div>
        </div>`).join("") || `<p class="ayuda">Sin encargos. Si pide algo que no hay, anótalo aquí y la app te recuerda avisarle cuando llegue.</p>`}</div>
      <div class="nuevo-encargo">
        <div class="campo"><label for="ce-prenda">¿Qué encargó?</label><input id="ce-prenda" type="text" maxlength="60" placeholder="Ej: pijama de polar"></div>
        <div class="dos"><div class="campo"><label for="ce-talla">Talla</label><input id="ce-talla" type="text" maxlength="16" placeholder="Ej: 54"></div><div class="campo"><label for="ce-cant">Cantidad</label><input id="ce-cant" type="number" inputmode="numeric" min="1" max="200" value="1"></div></div>
        <button type="button" class="boton boton-principal" id="ce-guardar">Anotar encargo</button>
      </div>
      <h3 class="sub-hoja">Compras de los últimos 6 meses</h3>
      <div id="cf-compras"><div class="esqueleto"></div></div>
      <p class="ayuda">Las compras aparecen cuando en Vender se anota su nombre (o cuando se lleva algo fiado).</p>
      ${esDuena() ? `<button type="button" class="boton boton-suave ancho" id="cf-borrar">Borrar clienta</button>` : ""}`, h => {
      api("GET", { accion: "clienta_historial", id: c.id }).then(d => {
        const l = d.compras || [];
        h.querySelector("#cf-compras").innerHTML = l.length ? `<p class="ayuda"><b>${l.length} compra${l.length > 1 ? "s" : ""}</b> por ${pesos(l.reduce((s, x) => s + x.total, 0))}</p>` + l.slice(0, 15).map(x => `<div class="fila-dato"><span>${esc(fechaCorta(x.fecha))} · ${esc(x.prendas.slice(0, 60))}</span><b>${pesos(x.total)}</b></div>`).join("") : `<p class="ayuda">Todavía no hay compras con su nombre.</p>`;
      }).catch(() => { h.querySelector("#cf-compras").innerHTML = `<p class="ayuda">No se pudo cargar el historial.</p>`; });
      h.onclick = async ev => {
        if (ev.target.closest("#cf-editar")) { cerrarHoja(); setTimeout(() => hojaEditarClienta(c.id), 240); return; }
        const vf = ev.target.closest("[data-ver-fiado]"); if (vf) { cerrarHoja(); setTimeout(() => hojaCuenta(vf.dataset.verFiado), 240); return; }
        const be = ev.target.closest("[data-enc]");
        const bb = ev.target.closest("[data-borrar-enc]");
        try {
          if (be) { be.disabled = true; const r = await api("POST", null, { accion: "encargo", clienta: c.id, encargo: { id: be.dataset.enc, estado: be.dataset.estado } }); actualizarClienta(r.clienta); vibrar(8); hojaClienta(c.id); if (be.dataset.estado === "entregado") aviso("¡Bien! Encargo entregado."); return; }
          if (bb) { const r = await api("POST", null, { accion: "borrar_encargo", clienta: c.id, encargo: bb.dataset.borrarEnc }); actualizarClienta(r.clienta); hojaClienta(c.id); return; }
          if (ev.target.closest("#ce-guardar")) {
            const prenda = h.querySelector("#ce-prenda").value.trim();
            if (!prenda) { aviso("Escribe qué prenda encargó."); return; }
            const r = await api("POST", null, { accion: "encargo", clienta: c.id, encargo: { id: nuevaId().slice(0, 16), prenda, talla: h.querySelector("#ce-talla").value.trim(), cantidad: Math.max(1, Math.min(200, +h.querySelector("#ce-cant").value || 1)) } });
            actualizarClienta(r.clienta); hojaSucia = false; aviso("Encargo anotado."); hojaClienta(c.id); return;
          }
          if (ev.target.closest("#cf-borrar")) {
            if (!confirm(`¿Borrar a ${c.nombre} y sus encargos? Sus ventas no se borran.`)) return;
            await api("POST", null, { accion: "borrar_clienta", clienta: c.id });
            clientas = clientas.filter(x => x.id !== c.id); guardarLocal("angie-caja-clientas", clientas); cerrarHoja(); aviso("Clienta borrada."); if (vistaActual === "clientas") pintarClientas();
          }
        } catch (err) { if (be) be.disabled = false; fallo(err, "No se guardó"); }
      };
    });
  }

  // ================= ORDENAR LA TIENDA (ERP, versión 3.8; solo la dueña) =================
  // Proveedores, compras (con lo que falta pagar), gastos del mes y "¿Cuánto gano?": ventas − costo de lo vendido − gastos.
  // Tipos de gasto. Ojo: no llamarlo CATEGORIAS, que es el nombre de las categorías del catálogo en datos.js.
  const CATEGORIAS_GASTO = { arriendo: "Arriendo", luz: "Luz", agua: "Agua", gas: "Gas", internet_telefono: "Internet y teléfono", contador: "Contador", patente_permisos: "Patente y permisos", transporte: "Transporte", bolsas_envoltorio: "Bolsas y envoltorio", sueldos_ayuda: "Ayuda o sueldos", comisiones_banco: "Comisiones del banco o la máquina", publicidad: "Publicidad", otros: "Otros" };
  const MEDIOS_COMPRA = { efectivo: "Efectivo", transferencia: "Transferencia", debito: "Débito", credito: "Crédito", cheque: "Cheque", otro: "Otro" };
  const filtroOrden = chips("#filtro-orden", () => cargarOrden());
  let ordenDatos = { proveedores: [], compras: [], gastos: [] }, mesOrden = null;
  const nombreMes = m => { const [a, mm] = m.split("-"); return `${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][+mm - 1]} ${a}`; };
  const mesMas = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 15)); return d.toISOString().slice(0, 7); };
  async function cargarOrden() {
    if (!esDuena()) { $("#contenido-orden").innerHTML = `<div class="vacio"><p>Esta parte es solo para la dueña.</p></div>`; return; }
    mesOrden = mesOrden || hoyChile().fecha.slice(0, 7);
    const f = filtroOrden(), cont = $("#contenido-orden");
    const fab = $("#nuevo-orden"); fab.hidden = f === "resultado"; fab.setAttribute("aria-label", { compras: "Anotar una compra", gastos: "Anotar un gasto", proveedores: "Agregar proveedor" }[f] || "Agregar");
    cont.innerHTML = `<div class="esqueleto"></div>`;
    try {
      if (f === "resultado") return pintarResultado(await api("GET", { accion: "resultado", mes: mesOrden }));
      if (f === "compras") { const d = await api("GET", { accion: "compras" }); ordenDatos.compras = d.compras; ordenDatos.proveedores = d.proveedores; return pintarCompras(); }
      if (f === "gastos") { ordenDatos.gastos = (await api("GET", { accion: "gastos" })).gastos; return pintarGastos(); }
      if (f === "proveedores") { ordenDatos.proveedores = (await api("GET", { accion: "proveedores" })).proveedores; return pintarProveedores(); }
    } catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); cont.innerHTML = `<div class="vacio"><p>No se pudo cargar. Revisa la conexión.</p></div>`; }
  }
  const selectorMes = () => `<div class="selector-mes"><button type="button" class="icono-btn" data-mes="-1" aria-label="Mes anterior">‹</button><b>${esc(nombreMes(mesOrden))}</b><button type="button" class="icono-btn" data-mes="1" aria-label="Mes siguiente" ${mesOrden >= hoyChile().fecha.slice(0, 7) ? "disabled" : ""}>›</button></div>`;
  function pintarResultado(r) {
    const cont = $("#contenido-orden");
    const fila = (t, v, clase = "") => `<div class="fila-dato ${clase}"><span>${t}</span><b>${v}</b></div>`;
    const sinMargen = !r.margen;
    const avance = r.equilibrio ? Math.min(100, Math.round(100 * r.ventas / r.equilibrio)) : null;
    cont.innerHTML = selectorMes() + `
      <div class="tarjeta-resultado ${r.ganancia == null ? "" : r.ganancia >= 0 ? "gana" : "pierde"}">
        <span>${r.ganancia == null ? "Ganancia del mes" : r.ganancia >= 0 ? "Ganancia estimada del mes" : "Este mes, por ahora, se pierde"}</span>
        <b>${r.ganancia == null ? "Falta un dato" : pesos(Math.abs(r.ganancia))}</b>
        <small>${r.ganancia == null ? "Para calcularla, cuéntale a la app cuánto ganas en promedio por prenda." : `Hasta el ${esc(fechaCorta(r.hasta))}. Es una estimación: usa el margen promedio.`}</small>
      </div>
      <div class="bloque-suave">
        ${fila(`Vendiste${r.dias_con_cierre ? ` (${r.dias_con_cierre} día${r.dias_con_cierre > 1 ? "s" : ""} con cierre)` : ""}`, pesos(r.ventas))}
        ${fila(`Lo que te costaron esas prendas${r.margen ? ` (margen ${r.margen.pct}%)` : ""}`, r.costo_ventas == null ? "—" : "− " + pesos(r.costo_ventas))}
        ${fila("Gastos del mes", "− " + pesos(r.gastos))}
        ${fila(r.ganancia != null && r.ganancia < 0 ? "Pérdida estimada" : "Ganancia estimada", r.ganancia == null ? "—" : (r.ganancia < 0 ? "− " : "") + pesos(Math.abs(r.ganancia)), "total" + (r.ganancia < 0 ? " mal" : ""))}
      </div>
      ${r.equilibrio ? `<div class="bloque-suave"><span class="etiqueta">¿Ya cubriste los gastos fijos del mes?</span>
        <div class="meta-barra"><i style="width:${Math.max(3, avance)}%"></i></div>
        <p class="ayuda">${avance >= 100 ? `<b>Sí.</b> Los gastos fijos (${pesos(r.gastos_fijos)}) ya están cubiertos: desde aquí, lo que vendas deja ganancia.` : `Llevas el ${avance}%. Necesitas vender ${pesos(r.equilibrio)} en el mes para cubrir los gastos fijos (${pesos(r.gastos_fijos)}); te faltan ${pesos(Math.max(0, r.equilibrio - r.ventas))}.`}</p></div>` : ""}
      <div class="bloque-suave">
        <span class="etiqueta">Cuentas por pagar a proveedores</span>
        ${fila("Falta pagar", r.por_pagar_n ? `${pesos(r.por_pagar)} (${r.por_pagar_n})` : "Nada")}
        ${r.vencidas_n ? fila("Ya vencidas", pesos(r.vencidas), "mal") : ""}
        ${fila("Compraste este mes", pesos(r.compras_mes))}
        ${r.dias_credito_prom != null ? fila("Días que te dan para pagar (promedio)", r.dias_credito_prom) : ""}
      </div>
      <div class="bloque-suave">
        <span class="etiqueta">Margen promedio</span>
        <p class="ayuda">${r.margen ? (r.margen.fuente === "dueña" ? `Usas <b>${r.margen.pct}%</b>, el que anotaste.` : `<b>${r.margen.pct}%</b>, calculado con ${r.margen.prendas} prendas del inventario que tienen costo y precio.`) : "Todavía no se sabe."} El margen es la parte del precio que te queda: si vendes algo en $10.000 y te costó $6.000, tu margen es 40%.</p>
        <button type="button" class="boton boton-suave" id="fijar-margen">${sinMargen ? "Anotar mi margen" : "Cambiar el margen"}</button>
      </div>
      ${Object.keys(r.gastos_por_categoria).length ? barras("Gastos por tipo", Object.entries(r.gastos_por_categoria).sort((a, b) => b[1] - a[1]).map(([k, v]) => [CATEGORIAS_GASTO[k] || k, v, pesos(v)]), "azul") : ""}
      <p class="pie">Lo que compras a proveedores no es gasto del mes: es mercadería que se convierte en costo cuando se vende. Por eso la ganancia usa el margen, no las compras.</p>`;
  }
  $("#contenido-orden").addEventListener("click", async e => {
    const m = e.target.closest("[data-mes]"); if (m) { mesOrden = mesMas(mesOrden, +m.dataset.mes); cargarOrden(); return; }
    if (e.target.closest("#fijar-margen")) { hojaMargen(); return; }
    if (e.target.closest("#copiar-fijos")) {
      try { const r = await api("POST", null, { accion: "copiar_gastos_fijos", mes: mesOrden }); aviso(r.copiados ? `Se copiaron ${r.copiados} gastos fijos.` : "No había gastos fijos nuevos para copiar."); cargarOrden(); } catch (err) { fallo(err, "No se copiaron"); }
      return;
    }
    const pc = e.target.closest("[data-pagar]");
    if (pc) { try { await api("POST", null, { accion: "pagar_compra", id: pc.dataset.pagar }); aviso("Marcada como pagada."); cargarOrden(); } catch (err) { fallo(err, "No se guardó"); } return; }
    const ec = e.target.closest("[data-compra]"); if (ec) { hojaCompra(ordenDatos.compras.find(x => x.id === ec.dataset.compra)); return; }
    const eg = e.target.closest("[data-gasto]"); if (eg) { hojaGasto(ordenDatos.gastos.find(x => x.id === eg.dataset.gasto)); return; }
    const ep = e.target.closest("[data-prov]"); if (ep) { hojaProveedor(ordenDatos.proveedores.find(x => x.id === ep.dataset.prov)); return; }
    const primero = e.target.closest("[data-primero]"); if (primero) { $("#nuevo-orden").click(); }
  });
  $("#nuevo-orden").addEventListener("click", () => { const f = filtroOrden(); if (f === "compras") hojaCompra(); else if (f === "gastos") hojaGasto(); else if (f === "proveedores") hojaProveedor(); });
  function hojaMargen() {
    abrirHoja("Tu margen promedio", `
      <p class="ayuda">De cada $10.000 que vendes, ¿cuánto te queda después de pagar la prenda? Si te quedan $4.000, tu margen es 40%. Si no lo sabes, déjalo vacío: la app lo calcula con las prendas del inventario que tienen costo y precio.</p>
      <div class="campo campo-grande"><label for="mg-pct">Margen (%)</label><input id="mg-pct" type="number" inputmode="numeric" min="0" max="90" value="${ajustes.margen_promedio || ""}" placeholder="Ej: 40"></div>
      <button type="button" class="boton boton-principal" id="mg-guardar">Guardar</button>`, h => {
      h.querySelector("#mg-guardar").onclick = async () => {
        const v = h.querySelector("#mg-pct").value === "" ? 0 : Math.round(+h.querySelector("#mg-pct").value);
        if (v < 0 || v > 90) { aviso("Escribe un número entre 0 y 90."); return; }
        try { const d = await api("POST", null, { accion: "ajustes", margen_promedio: v }); ajustes.margen_promedio = d.margen_promedio; guardarLocal("angie-caja-ajustes", ajustes); hojaSucia = false; cerrarHoja(); aviso("Margen guardado."); cargarOrden(); } catch (err) { fallo(err, "No se guardó"); }
      };
    });
  }
  function pintarCompras() {
    const hoyF = hoyChile().fecha, prov = id => (ordenDatos.proveedores.find(p => p.id === id) || {}).nombre || "";
    const l = ordenDatos.compras.slice().sort((a, b) => (a.pagada - b.pagada) || (a.vence || "9").localeCompare(b.vence || "9") || b.fecha.localeCompare(a.fecha));
    const porPagar = l.filter(c => !c.pagada);
    $("#contenido-orden").innerHTML = `<div class="cifras cifras-2">${cifra(pesos(porPagar.reduce((s, c) => s + c.monto, 0)), "falta pagar", "destacada")}${cifra(porPagar.filter(c => c.vence && c.vence < hoyF).length, "vencidas", "", 1)}</div>` +
      (l.slice(0, 80).map(c => {
        const vencida = !c.pagada && c.vence && c.vence < hoyF, pronto = !c.pagada && c.vence && !vencida && c.vence <= sumarDias(hoyF, 3);
        return `<div class="cuenta fila-orden ${vencida ? "vieja" : c.pagada ? "aldia" : ""}"><button type="button" class="cuenta-info" data-compra="${esc(c.id)}"><b>${esc(prov(c.proveedor) || "Compra")} · ${esc(fechaCorta(c.fecha))}</b><div class="meta">${c.detalle ? `<span class="etq">${esc(c.detalle.slice(0, 40))}</span>` : ""}${c.pagada ? `<span class="etq verde">pagada</span>` : c.vence ? `<span class="etq ${vencida ? "rojo" : pronto ? "oro" : ""}">${vencida ? "venció" : "pagar"} el ${esc(fechaCorta(c.vence))}</span>` : `<span class="etq oro">por pagar</span>`}</div></button>
          <div class="cuenta-saldo"><b>${pesos(c.monto)}</b>${c.pagada ? "" : `<button type="button" class="boton boton-suave chico" data-pagar="${esc(c.id)}">Pagué</button>`}</div></div>`;
      }).join("") || `<div class="vacio"><p>Aquí anotas lo que compras a tus proveedores y si ya lo pagaste. Así sabes cuánto debes y cuándo.</p><button type="button" class="boton boton-principal" data-primero>Anotar una compra</button></div>`) +
      `<p class="pie">La mercadería que llega se suma al stock en Inventario › Entrada. Aquí se anota la plata: cuánto costó y cuándo hay que pagarla.</p>`;
  }
  function hojaCompra(c) {
    const nueva = !c; c = c || { id: nuevaId().slice(0, 16), fecha: hoyChile().fecha, proveedor: "", detalle: "", monto: "", pagada: false, vence: "", medio: "", nota: "" };
    const provs = ordenDatos.proveedores.slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
    abrirHoja(nueva ? "Anotar una compra" : "Compra", `
      <div class="campo"><label for="co-prov">Proveedor</label><select id="co-prov"><option value="">${provs.length ? "Elegir (opcional)" : "Primero agrega proveedores (opcional)"}</option>${provs.map(p => `<option value="${esc(p.id)}" ${p.id === c.proveedor ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select></div>
      <div class="dos"><div class="campo"><label for="co-fecha">Fecha</label><input id="co-fecha" type="date" value="${c.fecha}" max="${hoyChile().fecha}"></div><div class="campo"><label for="co-monto">Total</label><input id="co-monto" type="number" inputmode="numeric" min="1" value="${c.monto}" placeholder="$"></div></div>
      <div class="campo"><label for="co-detalle">¿Qué compraste? (opcional)</label><input id="co-detalle" type="text" maxlength="160" value="${esc(c.detalle)}" placeholder="Ej: 24 pijamas de polar, tallas 46 a 60"></div>
      <span class="etiqueta">¿Ya la pagaste?</span>
      <div class="chips" id="co-pagada"><button type="button" data-valor="si" aria-pressed="${!!c.pagada}">Sí, pagada</button><button type="button" data-valor="no" aria-pressed="${!c.pagada}">No, la debo</button></div>
      <div class="campo" id="co-vence-campo" ${c.pagada ? "hidden" : ""}><label for="co-vence">¿Hasta cuándo tienes para pagar?</label><input id="co-vence" type="date" value="${c.vence || ""}"></div>
      <div class="campo"><label for="co-medio">¿Cómo pagaste o pagarás? (opcional)</label><select id="co-medio"><option value="">—</option>${Object.entries(MEDIOS_COMPRA).map(([k, v]) => `<option value="${k}" ${k === c.medio ? "selected" : ""}>${v}</option>`).join("")}</select></div>
      <button type="button" class="boton boton-principal" id="co-guardar">${nueva ? "Guardar compra" : "Guardar cambios"}</button>
      ${nueva ? "" : `<button type="button" class="boton boton-suave ancho" id="co-borrar">Borrar compra</button>`}`, h => {
      h.querySelector("#co-pagada").onclick = e => { const b = e.target.closest("button"); if (!b) return; h.querySelectorAll("#co-pagada button").forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false")); h.querySelector("#co-vence-campo").hidden = b.dataset.valor === "si"; hojaSucia = true; };
      h.querySelector("#co-prov").onchange = e => {
        const p = ordenDatos.proveedores.find(x => x.id === e.target.value), v = h.querySelector("#co-vence");
        if (p && p.dias_credito && !v.value) v.value = sumarDias(h.querySelector("#co-fecha").value || hoyChile().fecha, p.dias_credito);
      };
      h.onclick = async e => {
        if (e.target.closest("#co-borrar")) { if (!confirm("¿Borrar esta compra?")) return; try { await api("POST", null, { accion: "borrar_compra", id: c.id }); hojaSucia = false; cerrarHoja(); aviso("Compra borrada."); cargarOrden(); } catch (err) { fallo(err, "No se borró"); } return; }
        if (!e.target.closest("#co-guardar")) return;
        const monto = Math.round(+h.querySelector("#co-monto").value || 0);
        if (monto < 1) { aviso("Escribe cuánto costó la compra."); return; }
        const pagada = h.querySelector('#co-pagada [aria-pressed="true"]').dataset.valor === "si";
        try {
          await api("POST", null, { accion: "compra", compra: { id: c.id, fecha: h.querySelector("#co-fecha").value, proveedor: h.querySelector("#co-prov").value || null, detalle: h.querySelector("#co-detalle").value, monto, pagada, vence: pagada ? null : h.querySelector("#co-vence").value || null, medio: h.querySelector("#co-medio").value || null } });
          hojaSucia = false; cerrarHoja(); aviso("Compra guardada."); cargarOrden();
        } catch (err) { fallo(err, "No se guardó"); }
      };
    });
  }
  function pintarGastos() {
    const mes = mesOrden, l = ordenDatos.gastos.filter(g => g.fecha.startsWith(mes)).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const fijos = l.filter(g => g.fijo).reduce((s, g) => s + g.monto, 0), total = l.reduce((s, g) => s + g.monto, 0);
    const anterior = ordenDatos.gastos.some(g => g.fijo && g.fecha.startsWith(mesMas(mes, -1)));
    $("#contenido-orden").innerHTML = selectorMes() + `<div class="cifras cifras-2">${cifra(pesos(total), "gastos del mes", "destacada")}${cifra(pesos(fijos), "fijos (todos los meses)", "", 1)}</div>` +
      (anterior ? `<button type="button" class="boton boton-suave ancho" id="copiar-fijos">Copiar los gastos fijos del mes pasado</button>` : "") +
      (l.map(g => `<button type="button" class="cuenta" data-gasto="${esc(g.id)}"><div class="cuenta-info"><b>${esc(CATEGORIAS_GASTO[g.categoria] || g.categoria)}</b><div class="meta"><span class="etq">${esc(fechaCorta(g.fecha))}</span>${g.fijo ? `<span class="etq azul">fijo</span>` : ""}${g.detalle ? `<span class="etq">${esc(g.detalle.slice(0, 30))}</span>` : ""}</div></div><div class="cuenta-saldo"><b>${pesos(g.monto)}</b></div></button>`).join("")
        || `<div class="vacio"><p>Anota aquí el arriendo, la luz, las bolsas y lo que pagues para la tienda. Con eso la app calcula si la tienda gana plata.</p><button type="button" class="boton boton-principal" data-primero>Anotar un gasto</button></div>`) +
      `<p class="pie">Gasto fijo es el que se repite todos los meses aunque no vendas nada (arriendo, luz, internet). Sirve para saber cuánto necesitas vender para cubrirlos.</p>`;
  }
  function hojaGasto(g) {
    const nuevo = !g; g = g || { id: nuevaId().slice(0, 16), fecha: hoyChile().fecha.slice(0, 7) === mesOrden ? hoyChile().fecha : `${mesOrden}-01`, categoria: "", detalle: "", monto: "", fijo: false };
    abrirHoja(nuevo ? "Anotar un gasto" : "Gasto", `
      <span class="etiqueta">¿De qué es?</span>
      <div class="chips envuelve" id="ga-cat">${Object.entries(CATEGORIAS_GASTO).map(([k, v]) => `<button type="button" data-valor="${k}" aria-pressed="${k === g.categoria}">${v}</button>`).join("")}</div>
      <div class="dos"><div class="campo"><label for="ga-monto">Monto</label><input id="ga-monto" type="number" inputmode="numeric" min="1" value="${g.monto}" placeholder="$"></div><div class="campo"><label for="ga-fecha">Fecha</label><input id="ga-fecha" type="date" value="${g.fecha}"></div></div>
      <div class="campo"><label for="ga-detalle">Detalle (opcional)</label><input id="ga-detalle" type="text" maxlength="120" value="${esc(g.detalle)}" placeholder="Ej: boleta de noviembre"></div>
      <label class="interruptor"><input type="checkbox" id="ga-fijo" ${g.fijo ? "checked" : ""}> Se paga todos los meses (gasto fijo)</label>
      <button type="button" class="boton boton-principal" id="ga-guardar">${nuevo ? "Guardar gasto" : "Guardar cambios"}</button>
      ${nuevo ? "" : `<button type="button" class="boton boton-suave ancho" id="ga-borrar">Borrar gasto</button>`}`, h => {
      h.querySelector("#ga-cat").onclick = e => { const b = e.target.closest("button"); if (!b) return; h.querySelectorAll("#ga-cat button").forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false")); if (["arriendo", "luz", "agua", "gas", "internet_telefono", "contador", "patente_permisos"].includes(b.dataset.valor)) h.querySelector("#ga-fijo").checked = true; hojaSucia = true; vibrar(5); };
      h.onclick = async e => {
        if (e.target.closest("#ga-borrar")) { if (!confirm("¿Borrar este gasto?")) return; try { await api("POST", null, { accion: "borrar_gasto", id: g.id }); hojaSucia = false; cerrarHoja(); aviso("Gasto borrado."); cargarOrden(); } catch (err) { fallo(err, "No se borró"); } return; }
        if (!e.target.closest("#ga-guardar")) return;
        const cat = h.querySelector('#ga-cat [aria-pressed="true"]'), monto = Math.round(+h.querySelector("#ga-monto").value || 0);
        if (!cat) { aviso("Elige de qué es el gasto."); return; }
        if (monto < 1) { aviso("Escribe el monto."); return; }
        try { await api("POST", null, { accion: "gasto", gasto: { id: g.id, fecha: h.querySelector("#ga-fecha").value, categoria: cat.dataset.valor, detalle: h.querySelector("#ga-detalle").value, monto, fijo: h.querySelector("#ga-fijo").checked } }); hojaSucia = false; cerrarHoja(); aviso("Gasto guardado."); cargarOrden(); }
        catch (err) { fallo(err, "No se guardó"); }
      };
    });
  }
  function pintarProveedores() {
    const l = ordenDatos.proveedores.slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
    $("#contenido-orden").innerHTML = l.map(p => `<button type="button" class="cuenta" data-prov="${esc(p.id)}"><div class="cuenta-info"><b>${esc(p.nombre)}</b><div class="meta">${p.vende ? `<span class="etq">${esc(p.vende.slice(0, 40))}</span>` : ""}${p.dias_credito ? `<span class="etq azul">${p.dias_credito} días para pagar</span>` : ""}${p.dias_entrega ? `<span class="etq">llega en ${p.dias_entrega} días</span>` : ""}${p.descuento_pct ? `<span class="etq verde">${p.descuento_pct}% si pagas en ${p.descuento_dias || "?"} días</span>` : ""}</div></div></button>`).join("")
      || `<div class="vacio"><p>Anota a quién le compras, qué te vende y cuántos días te da para pagar.</p><button type="button" class="boton boton-principal" data-primero>Agregar proveedor</button></div>`;
    $("#contenido-orden").innerHTML += `<p class="pie">Sin teléfonos ni datos de personas: el contacto queda en tu WhatsApp. Si un proveedor te ofrece descuento por pagar antes, la app te dice si conviene.</p>`;
  }
  function hojaProveedor(p) {
    const nuevo = !p; p = p || { id: nuevaId().slice(0, 16), nombre: "", vende: "", dias_credito: "", dias_entrega: "", descuento_pct: "", descuento_dias: "", nota: "" };
    const v = x => x == null ? "" : x;
    abrirHoja(nuevo ? "Nuevo proveedor" : p.nombre, `
      <div class="campo"><label for="pr-nombre">Nombre del proveedor</label><input id="pr-nombre" type="text" maxlength="50" value="${esc(p.nombre)}" placeholder="Ej: Distribuidora del centro"></div>
      <div class="campo"><label for="pr-vende">¿Qué te vende? (opcional)</label><input id="pr-vende" type="text" maxlength="120" value="${esc(p.vende)}" placeholder="Ej: pijamas de polar y calzas"></div>
      <div class="dos"><div class="campo"><label for="pr-credito">Días para pagar</label><input id="pr-credito" type="number" inputmode="numeric" min="0" max="180" value="${v(p.dias_credito)}" placeholder="Ej: 30"></div><div class="campo"><label for="pr-entrega">Días que demora en llegar</label><input id="pr-entrega" type="number" inputmode="numeric" min="0" max="120" value="${v(p.dias_entrega)}" placeholder="Ej: 7"></div></div>
      <div class="dos"><div class="campo"><label for="pr-desc">Descuento por pagar antes (%)</label><input id="pr-desc" type="number" inputmode="numeric" min="0" max="30" value="${v(p.descuento_pct)}" placeholder="Ej: 2"></div><div class="campo"><label for="pr-desc-dias">si pagas en (días)</label><input id="pr-desc-dias" type="number" inputmode="numeric" min="0" max="90" value="${v(p.descuento_dias)}" placeholder="Ej: 10"></div></div>
      <p class="ayuda" id="pr-conviene"></p>
      <div class="campo"><label for="pr-nota">Nota (opcional)</label><input id="pr-nota" type="text" maxlength="200" value="${esc(p.nota)}" placeholder="Ej: pedir los lunes"></div>
      <button type="button" class="boton boton-principal" id="pr-guardar">${nuevo ? "Guardar proveedor" : "Guardar cambios"}</button>
      ${nuevo ? "" : `<button type="button" class="boton boton-suave ancho" id="pr-borrar">Borrar proveedor</button>`}
      <p class="ayuda">No escribas teléfonos ni nombres de personas: la app los borra.</p>`, h => {
      const num = id => h.querySelector(id).value === "" ? null : Math.round(+h.querySelector(id).value);
      // Costo de no tomar el descuento por pronto pago (Gitman): % ÷ (100 − %) × 365 ÷ (días de crédito − días del descuento).
      const conviene = () => {
        const d = num("#pr-desc"), dd = num("#pr-desc-dias"), cr = num("#pr-credito"), el = h.querySelector("#pr-conviene");
        if (!d || dd == null || !cr || cr <= dd) { el.textContent = ""; return; }
        const anual = Math.round(d / (100 - d) * 365 / (cr - dd) * 100);
        el.innerHTML = `Pagar antes equivale a ganar un <b>${anual}% al año</b> sobre esa plata. ${anual >= 20 ? "Conviene pagar antes si tienes la plata (un préstamo o una tarjeta suelen costar menos que eso)." : "Si la plata te hace falta para otra cosa, puede convenir pagar al final del plazo."}`;
      };
      conviene(); h.oninput = () => { conviene(); hojaSucia = true; };
      h.onclick = async e => {
        if (e.target.closest("#pr-borrar")) { if (!confirm(`¿Borrar a ${p.nombre}? Las compras anotadas se mantienen.`)) return; try { await api("POST", null, { accion: "borrar_proveedor", id: p.id }); hojaSucia = false; cerrarHoja(); aviso("Proveedor borrado."); cargarOrden(); } catch (err) { fallo(err, "No se borró"); } return; }
        if (!e.target.closest("#pr-guardar")) return;
        const nombre = h.querySelector("#pr-nombre").value.trim();
        if (!nombre) { aviso("Escribe el nombre del proveedor."); return; }
        try { await api("POST", null, { accion: "proveedor", proveedor: { id: p.id, nombre, vende: h.querySelector("#pr-vende").value, dias_credito: num("#pr-credito"), dias_entrega: num("#pr-entrega"), descuento_pct: num("#pr-desc"), descuento_dias: num("#pr-desc-dias"), nota: h.querySelector("#pr-nota").value } }); hojaSucia = false; cerrarHoja(); aviso("Proveedor guardado."); cargarOrden(); }
        catch (err) { fallo(err, "No se guardó"); }
      };
    });
  }

  // ================= INNOVACIÓN (versión 3.8) =================
  // Ideas que eligió la familia (6 de diciembre de 2026), explicadas para leer con calma. Cada una se puede escuchar en voz alta
  // y marcar: "Quiero probarla", "La estoy probando", "Ya la hice" o "Ahora no". Nada es obligatorio.
  const IDEAS = [
    { id: "vale-regalo", n: 6, color: "a1", dibujo: "regalo", titulo: "Vale de regalo y ticket de cambio",
      simple: "Cuando alguien quiere regalar ropa interior pero no sabe la talla, le vendes un vale (por ejemplo, de $20.000) o la prenda con un ticket para cambiarla después.",
      porque: "En Navidad y en el amigo secreto mucha gente no se atreve a regalar lencería por miedo a equivocarse de talla. Con el vale, la plata entra hoy y la prenda sale después, cuando la persona viene a elegir.",
      pasos: ["Prepara unos vales en cartulina bonita: monto, fecha, un número y tu firma o timbre.", "Anota cada vale vendido en Notas (número y monto), para saber cuáles se usaron.", "Para regalos, ofrece el ticket de cambio: un papel sin precio que dice que se puede cambiar la talla."],
      ojo: "Antes de venderlos, pregunta al contador o en el SERNAC cuánto tiempo como mínimo debe durar un vale, y escríbelo en el vale." },
    { id: "rincon-oportunidades", n: 10, color: "a3", dibujo: "etiqueta", titulo: "Rincón de oportunidades",
      simple: "Una vez al mes, las prendas que llevan mucho tiempo sin venderse van a un rincón con precio rebajado.",
      porque: "La ropa guardada es plata detenida. Es mejor recuperarla de a poco que tenerla meses en el estante. Así le pasó a grandes tiendas: guardaron demasiado y al final tuvieron que rematar.",
      pasos: ["En Inventario, toca el filtro \"Sin venta 30 días\" para ver qué prendas no se mueven.", "Ponlas en un rincón visible con un cartel: \"Oportunidades del mes\".", "Rebaja primero un 15%. Si al mes siguiente siguen ahí, un 30%."],
      ojo: "Nunca bajes el precio por debajo de lo que te costó la prenda. La app te muestra el costo en Inventario.", accion: { texto: "Ver prendas sin venta", ir: "inventario", filtro: "quieto" } },
    { id: "trae-amiga", n: 11, color: "a4", dibujo: "amigas", titulo: "Trae a una amiga",
      simple: "Cuando una clienta trae a una amiga que compra, las dos reciben un pequeño regalo o descuento.",
      porque: "Tus clientas ya hablan bien de ti: lo dicen las reseñas de Google. Una clienta que llega recomendada confía desde el primer día, y conseguirla cuesta menos que con publicidad.",
      pasos: ["Decide el premio: por ejemplo, un par de calcetas o un 5% en la próxima compra.", "Cuéntaselo a tus clientas de confianza.", "Cuando llegue la amiga, anótala en Clientas con \"¿Quién la recomendó?\". Así ves quién recomienda más."],
      ojo: "No se junta con el descuento de bienvenida de la página: es uno u otro.", accion: { texto: "Abrir Clientas", ir: "clientas" } },
    { id: "videos-tia", n: 13, color: "a2", dibujo: "video", titulo: "Videos cortos: la tienda te explica",
      simple: "Videos de 30 segundos grabados con el celular, en la tienda, explicando algo útil: cómo saber tu talla de sostén, cómo lavarlo para que dure o qué pijama abriga más.",
      porque: "Lo que más valoran tus clientas es tu atención y tu forma de explicar. En un video eso llega a mucha más gente, y ninguna gran tienda lo puede copiar.",
      pasos: ["Elige un tema y dilo en tus palabras, como se lo explicarías a una clienta.", "Graba con el celular parado, con luz de día y en un lugar ordenado.", "Pásale el video a tu hija o hijo para que lo suba a Instagram y Facebook."],
      ojo: "Solo si tú quieres aparecer: también puede ser solo con tus manos y las prendas. Nunca grabes a clientas ni digas que una prenda cura o adelgaza." },
    { id: "sosten-viejo", n: 15, color: "a5", dibujo: "reciclar", titulo: "Trae tu sostén viejo (para probar)",
      simple: "La clienta trae un sostén que ya no usa y recibe un pequeño descuento en uno nuevo. Los sostenes usados se donan o se reciclan.",
      porque: "Es un motivo para venir a la tienda, ayuda al medio ambiente y da algo bonito que contar en las redes.",
      pasos: ["Primero, busca con tu familia a quién donar o dónde reciclar los sostenes usados.", "Pruébalo un solo mes, con un descuento pequeño.", "Al final del mes, cuenta cuántas clientas vinieron por esto y decide si sigue."],
      ojo: "Es una prueba: si nadie recibe los sostenes usados, no la empieces." }
  ];
  const DIBUJOS = {
    regalo: '<rect x="12" y="30" width="56" height="38" rx="5"/><rect x="8" y="20" width="64" height="12" rx="4"/><path d="M40 20v48M40 20c-6-12-20-12-16-2 2 4 10 3 16 2zM40 20c6-12 20-12 16-2-2 4-10 3-16 2z"/>',
    etiqueta: '<path d="M10 40 38 12h28v28L38 68z"/><circle cx="54" cy="26" r="5"/><path d="M30 44l12-12M32 34h.1M40 42h.1"/>',
    amigas: '<circle cx="28" cy="26" r="9"/><circle cx="54" cy="26" r="9"/><path d="M12 66c2-14 9-20 16-20s14 6 16 20M38 66c2-14 9-20 16-20s14 6 16 20"/><path d="M41 18c2-4 7-3 7 1 0 3-4 5-7 7-3-2-7-4-7-7 0-4 5-5 7-1z"/>',
    video: '<rect x="22" y="8" width="36" height="64" rx="7"/><path d="M36 34v14l12-7z"/><path d="M34 64h12"/>',
    reciclar: '<path d="M40 10l10 16H30zM62 54l-18 2 8-16zM18 54l10-16 8 16z"/><path d="M50 26l8 14M44 56H30M24 38l6-12"/>'
  };
  let ideasEstado = leerLocal("angie-caja-ideas", {});
  const ESTADOS_IDEA = [["quiero", "Quiero probarla"], ["probando", "La estoy probando"], ["hecha", "Ya la hice"], ["ahora_no", "Ahora no"]];
  async function cargarInnovacion() {
    pintarIdeas();
    try { ideasEstado = (await api("GET", { accion: "innovacion" })).ideas || {}; guardarLocal("angie-caja-ideas", ideasEstado); pintarIdeas(); } catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); }
  }
  const puedeHablar = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  function pintarIdeas() {
    $("#lista-ideas").innerHTML = IDEAS.map((x, i) => {
      const est = (ideasEstado[x.id] || {}).estado || "";
      return `<article class="idea" id="idea-${x.id}" style="animation-delay:${i * 50}ms">
        <div class="idea-cabeza"><svg class="idea-dibujo ${x.color}" viewBox="0 0 80 80" aria-hidden="true">${DIBUJOS[x.dibujo]}</svg><div><span class="idea-num">Idea ${i + 1} de ${IDEAS.length}</span><h2>${esc(x.titulo)}</h2></div></div>
        <p class="idea-simple">${esc(x.simple)}</p>
        ${puedeHablar ? `<button type="button" class="boton boton-suave escuchar" data-escuchar="${x.id}"><svg class="ico"><use href="#i-escuchar"/></svg> Escuchar</button>` : ""}
        <h3>¿Por qué le sirve a la tienda?</h3><p>${esc(x.porque)}</p>
        <h3>Cómo hacerlo, paso a paso</h3><ol class="idea-pasos">${x.pasos.map(p => `<li>${esc(p)}</li>`).join("")}</ol>
        <p class="idea-ojo"><b>Ojo:</b> ${esc(x.ojo)}</p>
        ${x.accion ? `<button type="button" class="boton boton-suave ancho" data-ir="${x.accion.ir}" ${x.accion.filtro ? `data-filtro="${x.accion.filtro}"` : ""}>${esc(x.accion.texto)}</button>` : ""}
        <span class="etiqueta">¿Qué te parece?</span>
        <div class="idea-estados" role="radiogroup" aria-label="Qué te parece esta idea">${ESTADOS_IDEA.map(([k, t]) => `<button type="button" data-idea="${x.id}" data-estado="${k}" aria-pressed="${est === k}">${t}</button>`).join("")}</div>
        ${(ideasEstado[x.id] || {}).nota ? `<p class="ayuda"><b>Tu nota:</b> ${esc(ideasEstado[x.id].nota)}</p>` : ""}
        <button type="button" class="enlace" data-nota-idea="${x.id}">${(ideasEstado[x.id] || {}).nota ? "Cambiar mi nota" : "Anotar cómo me fue"}</button>
      </article>`;
    }).join("");
    const n = Object.values(ideasEstado).filter(x => ["quiero", "probando"].includes(x.estado)).length;
    $("#menu-innovacion").textContent = n ? `${n} idea${n > 1 ? "s" : ""} que quieres probar` : "Ideas para vender más, explicadas con calma";
  }
  function leerEnVozAlta(x, boton) {
    if (!puedeHablar) return;
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); $$(".escuchar").forEach(b => b.classList.remove("hablando")); if (boton.classList.contains("hablando")) return; }
    const texto = [x.titulo + ".", x.simple, "¿Por qué le sirve a la tienda? " + x.porque, "Cómo hacerlo. " + x.pasos.map((p, i) => `Paso ${i + 1}: ${p}`).join(" "), "Ojo: " + x.ojo].join(" ");
    const u = new SpeechSynthesisUtterance(texto.replace(/\$(\d+)\.(\d{3})/g, "$1 mil pesos").replace(/(\d+)%/g, "$1 por ciento"));
    u.lang = "es-CL"; u.rate = 0.92;
    const voz = speechSynthesis.getVoices().find(v => /^es(-|_)CL/i.test(v.lang)) || speechSynthesis.getVoices().find(v => /^es/i.test(v.lang));
    if (voz) u.voice = voz;
    u.onend = u.onerror = () => boton.classList.remove("hablando");
    boton.classList.add("hablando"); speechSynthesis.speak(u);
  }
  $("#lista-ideas").addEventListener("click", async e => {
    const es = e.target.closest("[data-escuchar]"); if (es) { leerEnVozAlta(IDEAS.find(x => x.id === es.dataset.escuchar), es); return; }
    const b = e.target.closest("[data-estado]");
    if (b) {
      const nuevo = b.getAttribute("aria-pressed") === "true" ? "" : b.dataset.estado, previo = ideasEstado[b.dataset.idea];
      ideasEstado[b.dataset.idea] = { ...(previo || {}), estado: nuevo }; pintarIdeas(); vibrar(8);
      try { ideasEstado = (await api("POST", null, { accion: "idea", idea: b.dataset.idea, estado: nuevo })).ideas; guardarLocal("angie-caja-ideas", ideasEstado); pintarIdeas(); if (nuevo === "hecha") aviso("¡Muy bien! Quedó anotada como hecha."); }
      catch (err) { ideasEstado[b.dataset.idea] = previo; pintarIdeas(); fallo(err, "No se guardó"); }
      return;
    }
    const nb = e.target.closest("[data-nota-idea]");
    if (nb) {
      const x = IDEAS.find(y => y.id === nb.dataset.notaIdea);
      abrirHoja(x.titulo, `<div class="campo"><label for="in-nota">¿Cómo te fue o qué piensas de esta idea?</label><textarea id="in-nota" rows="4" maxlength="300" placeholder="Ej: vendí 3 vales esta semana">${esc((ideasEstado[x.id] || {}).nota || "")}</textarea></div><button type="button" class="boton boton-principal" id="in-guardar">Guardar nota</button>`, h => {
        h.querySelector("#in-guardar").onclick = async () => {
          try { ideasEstado = (await api("POST", null, { accion: "idea", idea: x.id, nota: h.querySelector("#in-nota").value })).ideas; guardarLocal("angie-caja-ideas", ideasEstado); hojaSucia = false; cerrarHoja(); pintarIdeas(); aviso("Nota guardada."); }
          catch (err) { fallo(err, "No se guardó"); }
        };
      });
    }
  });

  // ================= DIAGNÓSTICO =================
  // Si la app falla o se cierra con un formulario a medio llenar, queda un registro (sin datos de clientas) para encontrar la causa.
  let diagnosticos = 0;
  function diagnostico(tipo, detalle) {
    if (!sesion || diagnosticos >= 5) return;
    diagnosticos++;
    try {
      fetch("/api/caja", { method: "POST", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer", headers: { "x-sesion": sesion, "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "diagnostico", tipo, vista: vistaActual, hoja: $("#hoja").hidden ? "" : $("#hoja-titulo").textContent, detalle: String(detalle || "").slice(0, 200), version: VERSION, equipo: navigator.userAgent.slice(0, 120) }) }).catch(() => {});
    } catch (e) {}
  }
  window.addEventListener("error", e => diagnostico("error", `${e.message || ""} @${(e.filename || "").split("/").pop()}:${e.lineno || ""}`));
  window.addEventListener("unhandledrejection", e => diagnostico("error", "promesa: " + ((e.reason && e.reason.message) || e.reason || "")));
  window.addEventListener("pagehide", () => { if (!$("#hoja").hidden && hojaSucia) diagnostico("salida_con_formulario", "la app se cerró o se recargó con datos sin guardar"); });

  // ================= ENTRADA =================
  function arrancar() {
    $("#pantalla-clave").hidden = true; $("#app").hidden = false;
    ir("inicio"); enviarCola(); traerAjustes(); setTimeout(revisarCambios, 3000);
    if (navigator.onLine) { traerCodigos().catch(() => {}); cargarPrecios().then(() => { if (vistaActual === "inicio") pintarAlertas(); }); traerNotas().then(() => { if (vistaActual === "inicio") pintarAlertas(); }).catch(() => {}); traerFiados().then(() => { if (vistaActual === "inicio") pintarAlertas(); }).catch(() => {}); traerClientas().then(() => { if (vistaActual === "inicio") pintarAlertas(); }).catch(() => {}); }
    pintarBurbujaNotas(); pintarBurbujaFiados();
    pintarLineas();
  }
  $("#form-clave").addEventListener("submit", async e => {
    e.preventDefault();
    const clave = $("#clave").value.trim();
    const b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Entrando…";
    try {
      const r = await fetch("/api/caja?accion=entrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clave, dispositivo }), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      const d = await r.json().catch(() => ({}));
      $("#clave").value = "";
      if (!r.ok || !d.sesion) throw new ErrorClave(d.error || "No se pudo entrar.");
      sesion = d.sesion; guardarLocal("angie-caja-sesion", sesion);
      ajustes.rol = d.rol || "duena"; guardarLocal("angie-caja-ajustes", ajustes);
      vibrar(20); arrancar();
    } catch (err) {
      vibrar([30, 40, 30]);
      $("#mensaje-clave").textContent = err instanceof ErrorClave ? err.message : "No hay conexión para comprobar la clave.";
    } finally { b.disabled = false; b.textContent = "Entrar"; }
  });

  window.addEventListener("online", () => { estadoConexion(); enviarCola(); revisarCambios(); });
  window.addEventListener("offline", estadoConexion);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && sesion) { saludo(); revisarCambios(); if (regSW) regSW.update().catch(() => {}); } });
  estadoConexion();
  // Versión nueva de la app: el service worker nuevo toma el control y la pantalla se recarga sola cuando no hay nada a medio hacer.
  let regSW = null;
  if ("serviceWorker" in navigator) {
    const habiaControl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("/caja/sw.js", { scope: "/caja/" }).then(r => { regSW = r; setInterval(() => r.update().catch(() => {}), 30 * 60e3); }).catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (habiaControl) { hayVersionNueva = true; actualizarApp(); } });
  }
  try { if (sessionStorage.getItem("angie-caja-actualizada")) { sessionStorage.removeItem("angie-caja-actualizada"); setTimeout(() => aviso("App actualizada a la última versión."), 900); } } catch (e) {}
  setInterval(() => revisarCambios(), 45e3);

  if (sesion) { arrancar(); const h = location.hash.slice(1); if (TITULOS[h]) ir(h); } else pedirClave();
})();
