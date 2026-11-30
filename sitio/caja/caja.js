/* Caja de Angie's Secret.
   Anota ventas, contadores del día y precios en /api/caja (Netlify Blobs), con la clave de la caja.
   Si no hay internet, la venta queda guardada en el celular y se envía sola cuando vuelve la conexión.
   No pide ni guarda nombres, teléfonos ni datos de clientas. */
(() => {
  "use strict";
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pesos = n => "$" + Math.round(n || 0).toLocaleString("es-CL");
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
  const guardarLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const leerLocal = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };
  const NOMBRES = { tienda: "Tienda", whatsapp: "WhatsApp", pagina: "Página web", instagram: "Instagram", facebook: "Facebook", otro: "Otro", efectivo: "Efectivo", debito: "Débito", credito: "Crédito", transferencia: "Transferencia", ninguno: "Sin descuento", bienvenida: "Bienvenida" };

  // ---------- Fechas de Chile ----------
  function hoyChile() {
    const p = {};
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
    return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
  }
  const sumarDias = (f, n) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const diaSemana = f => new Date(f + "T12:00:00Z").getUTCDay();
  const fechaLarga = f => new Date(f + "T12:00:00Z").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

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

  function buscarCatalogo(q, max = 8) {
    const palabras = norm(q).split(" ").filter(w => w.length > 1);
    if (!palabras.length) return [];
    return CATALOGO.map(p => {
      let puntos = 0;
      for (const w of palabras) {
        const raiz = w.length > 4 ? w.slice(0, -1) : w;
        if (p.busca.includes(w)) puntos += 2; else if (p.busca.includes(raiz)) puntos += 1; else return null;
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
  class ErrorClave extends Error {}
  async function api(metodo, params, cuerpo) {
    const url = "/api/caja" + (params ? "?" + new URLSearchParams(params) : "");
    const r = await fetch(url, { method: metodo, headers: { "x-sesion": sesion, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    const d = await r.json().catch(() => ({ error: "Respuesta inválida del servidor." }));
    if (r.status === 401 || r.status === 503 || r.status === 429) { if (r.status !== 503) { sesion = ""; try { localStorage.removeItem("angie-caja-sesion"); } catch (e) {} } throw new ErrorClave(d.error || "Vuelve a escribir la clave."); }
    if (!r.ok) { const e = new Error(d.error || "Error del servidor."); e.servidor = true; throw e; }
    return d;
  }

  function aviso(texto, ms = 3500) {
    const a = $("#aviso"); a.textContent = texto; a.hidden = false;
    clearTimeout(aviso.t); aviso.t = setTimeout(() => { a.hidden = true; }, ms);
  }

  function pedirClave(mensaje) {
    $("#app").hidden = true; $("#pantalla-clave").hidden = false;
    $("#mensaje-clave").textContent = mensaje || "";
    $("#clave").focus();
  }

  // ---------- Ventas pendientes (sin conexión) ----------
  let cola = leerLocal("angie-caja-cola", []);
  function estadoConexion() {
    const sin = !navigator.onLine;
    $("#estado-conexion").innerHTML = `<span class="punto${sin ? " sin" : ""}"></span>${sin ? "Sin internet" : "Conectada"}${cola.length ? `<br>${cola.length} por enviar` : ""}`;
  }
  async function enviarCola() {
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
    if (enviadas) aviso(enviadas > 1 ? `${enviadas} ventas guardadas en el celular se enviaron.` : "La venta guardada en el celular se envió.");
  }

  // ---------- Pestañas ----------
  function mostrar(pestana) {
    $$(".pestanas button").forEach(b => b.setAttribute("aria-current", b.dataset.pestana === pestana ? "page" : "false"));
    $$("[data-seccion]").forEach(s => { s.hidden = s.dataset.seccion !== pestana; });
    $(".total-fijo").hidden = pestana !== "vender";
    if (pestana === "hoy") cargarHoy();
    if (pestana === "resumen") cargarResumen();
    if (pestana === "precios") cargarPrecios();
    window.scrollTo(0, 0);
  }
  $$(".pestanas button").forEach(b => b.addEventListener("click", () => mostrar(b.dataset.pestana)));

  function chips(sel, alCambiar) {
    const cont = $(sel);
    cont.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      cont.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
      alCambiar && alCambiar(b.dataset.valor);
    });
    return () => cont.querySelector('[aria-pressed="true"]').dataset.valor;
  }

  // ---------- VENDER ----------
  let lineas = [];
  const canal = chips("#canal", v => { $("#bloque-envio").hidden = v === "tienda"; if (v === "tienda") $("#envio").value = 0; calcular(); });
  const medio = chips("#medio");
  const descuentoTipo = chips("#descuento", v => { $("#descuento-otro").hidden = v !== "otro"; calcular(); });

  $("#buscar").addEventListener("input", () => {
    const q = $("#buscar").value;
    const res = buscarCatalogo(q);
    $("#resultados").innerHTML = res.map((p, i) => `<li><button type="button" data-i="${i}">${esc(p.n)}<small>${esc(p.extra)}${p.id && precios[p.id] ? " · " + pesos(precios[p.id].precio) : ""}</small></button></li>`).join("")
      + (q.trim().length > 1 ? `<li><button type="button" data-libre="1">Anotar "${esc(q.trim())}"<small>Prenda escrita a mano</small></button></li>` : "");
    $("#resultados").onclick = e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.libre) agregarLinea({ id: null, n: q.trim().slice(0, 80), tallas: [] });
      else agregarLinea(res[+b.dataset.i]);
      $("#buscar").value = ""; $("#resultados").innerHTML = "";
    };
  });
  $("#otra-prenda").addEventListener("click", () => agregarLinea({ id: null, n: "", tallas: [] }));

  function agregarLinea(p) {
    lineas.push({ key: Math.random().toString(36).slice(2), producto: p.id || null, descripcion: p.n || "", tallas: p.tallas || [], talla: "", cantidad: 1, precio: p.id && precios[p.id] ? precios[p.id].precio : 0, sugerido: !!(p.id && precios[p.id]) });
    pintarLineas();
    const ultima = $$(".linea").pop();
    if (ultima) (ultima.querySelector(p.n ? ".precio" : ".descripcion") || ultima).focus();
  }

  function pintarLineas() {
    $("#lineas").innerHTML = lineas.map(l => `
      <div class="linea" data-key="${l.key}">
        <div class="linea-cabeza">
          ${l.producto ? `<b>${esc(l.descripcion)}</b>` : `<div style="flex:1"><label>Prenda</label><input class="descripcion" type="text" maxlength="80" value="${esc(l.descripcion)}" placeholder="Ej: pantalón leopardo"></div>`}
          <button type="button" class="quitar" aria-label="Quitar ${esc(l.descripcion || "prenda")}">×</button>
        </div>
        <div class="linea-campos">
          <div><label>Cantidad</label><div class="paso"><button type="button" data-paso="-1" aria-label="Una menos">−</button><b>${l.cantidad}</b><button type="button" data-paso="1" aria-label="Una más">+</button></div></div>
          <div><label>Talla</label>${l.tallas.length ? `<select class="talla"><option value="">—</option>${l.tallas.map(t => `<option${t === l.talla ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>` : `<input class="talla" type="text" maxlength="12" value="${esc(l.talla)}" placeholder="—">`}</div>
        </div>
        <label>Precio por unidad, con IVA ($)</label>
        <input class="precio" type="number" inputmode="numeric" min="0" step="1" value="${l.precio || ""}" placeholder="0">
        ${l.sugerido ? `<span class="sugerido">Precio de lista guardado en "Precios".</span>` : ""}
      </div>`).join("");
    calcular();
  }

  $("#lineas").addEventListener("click", e => {
    const caja = e.target.closest(".linea"); if (!caja) return;
    const l = lineas.find(x => x.key === caja.dataset.key);
    if (e.target.closest(".quitar")) { lineas = lineas.filter(x => x !== l); pintarLineas(); return; }
    const paso = e.target.closest("[data-paso]");
    if (paso) { l.cantidad = Math.min(500, Math.max(1, l.cantidad + +paso.dataset.paso)); caja.querySelector(".paso b").textContent = l.cantidad; calcular(); }
  });
  $("#lineas").addEventListener("input", e => {
    const caja = e.target.closest(".linea"); if (!caja) return;
    const l = lineas.find(x => x.key === caja.dataset.key);
    if (e.target.classList.contains("precio")) { l.precio = Math.max(0, Math.round(+e.target.value || 0)); l.sugerido = false; }
    if (e.target.classList.contains("talla")) l.talla = e.target.value;
    if (e.target.classList.contains("descripcion")) l.descripcion = e.target.value;
    calcular();
  });
  $("#lineas").addEventListener("change", e => { if (e.target.classList.contains("talla")) { const l = lineas.find(x => x.key === e.target.closest(".linea").dataset.key); l.talla = e.target.value; } });
  ["#monto-descuento", "#envio"].forEach(s => $(s).addEventListener("input", calcular));

  function calcularMontos() {
    const bruto = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);
    let descuento = 0, ayuda = "";
    const tipo = descuentoTipo();
    if (tipo === "bienvenida") {
      // Bases versión 2: 10% desde $15.000 y 15% desde $50.000, sobre las prendas y sin el envío.
      const pct = bruto >= 50000 ? 15 : bruto >= 15000 ? 10 : 0;
      descuento = Math.round(bruto * pct / 100);
      ayuda = pct ? `Descuento de bienvenida: ${pct}% sobre ${pesos(bruto)}. Revisa en el Excel de registros que el código sea válido y no esté usado.` : "Bajo $15.000 no corresponde descuento de bienvenida.";
    } else if (tipo === "otro") {
      descuento = Math.min(bruto, Math.max(0, Math.round(+$("#monto-descuento").value || 0)));
    }
    const envio = canal() === "tienda" ? 0 : Math.max(0, Math.round(+$("#envio").value || 0));
    return { bruto, descuento, envio, total: bruto - descuento + envio, ayuda };
  }

  function calcular() {
    const m = calcularMontos();
    $("#total").textContent = pesos(m.total);
    $("#detalle-total").textContent = lineas.length ? `${lineas.reduce((s, l) => s + l.cantidad, 0)} prenda(s)${m.descuento ? ` · descuento ${pesos(m.descuento)}` : ""}${m.envio ? ` · envío ${pesos(m.envio)}` : ""}` : "Agrega al menos una prenda";
    $("#ayuda-descuento").hidden = !m.ayuda; $("#ayuda-descuento").textContent = m.ayuda;
    const completas = lineas.length && lineas.every(l => l.descripcion.trim() && l.precio > 0);
    $("#guardar").disabled = !completas;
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
    $("#guardar").disabled = true;
    try {
      await api("POST", null, { accion: "venta", venta });
      aviso(`Venta guardada: ${pesos(m.total)}`);
    } catch (e) {
      if (e instanceof ErrorClave) { pedirClave(e.message); $("#guardar").disabled = false; return; }
      if (e.servidor) { $("#mensaje-venta").className = "mensaje mal"; $("#mensaje-venta").textContent = e.message; $("#guardar").disabled = false; return; }
      cola.push(venta); guardarLocal("angie-caja-cola", cola); estadoConexion();
      aviso("Sin internet: la venta quedó guardada en el celular y se enviará sola.", 5000);
    }
    limpiarVenta();
  });

  function limpiarVenta() {
    lineas = []; pintarLineas();
    $("#nota").value = ""; $("#envoltorio").checked = false; $("#boleta").checked = true;
    $("#monto-descuento").value = ""; $("#envio").value = 0; $("#fecha-venta").value = "";
    $("#descuento [data-valor='ninguno']").click(); $("#canal [data-valor='tienda']").click(); $("#medio [data-valor='efectivo']").click();
    $("#mensaje-venta").textContent = "";
  }

  // ---------- HOY ----------
  const cifra = (n, t) => `<div class="cifra"><b>${esc(n)}</b><span>${esc(t)}</span></div>`;
  function tarjetaVenta(v, pendiente) {
    const bruto = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0);
    return `<div class="venta" data-id="${esc(v.id)}" data-fecha="${esc(v.fecha)}">
      <div class="venta-cabeza"><span>${esc(v.hora)} · ${esc(NOMBRES[v.canal] || v.canal)}</span><span>${pesos(bruto - v.descuento + v.envio)}</span></div>
      <ul>${v.items.map(it => `<li>${it.cantidad} × ${esc(it.descripcion)}${it.talla ? ` (talla ${esc(it.talla)})` : ""} a ${pesos(it.precio)}</li>`).join("")}</ul>
      <div class="meta">${esc(NOMBRES[v.medio] || v.medio)}${v.descuento ? ` · descuento ${pesos(v.descuento)}` : ""}${v.envio ? ` · envío ${pesos(v.envio)}` : ""}${v.envoltorio ? " · para regalo" : ""}${v.boleta ? " · con boleta" : " · sin boleta"}${v.nota ? ` · ${esc(v.nota)}` : ""}</div>
      ${pendiente ? `<p class="pendiente">Guardada en el celular, falta enviarla.</p>` : `<button type="button" class="enlace borrar">Borrar esta venta</button>`}
    </div>`;
  }

  async function cargarHoy() {
    const { fecha } = hoyChile();
    $("#fecha-hoy").textContent = fechaLarga(fecha);
    $("#pendientes").innerHTML = cola.length ? `<h2>Por enviar</h2>${cola.map(v => tarjetaVenta(v, true)).join("")}` : "";
    try {
      const d = await api("GET", { accion: "dia", desde: fecha });
      const r = d.resumen;
      $("#cifras-hoy").innerHTML = cifra(r.ventas, "ventas") + cifra(pesos(r.neto), "vendido (sin envíos)") + cifra(r.boleta_promedio ? pesos(r.boleta_promedio) : "—", "boleta promedio") + cifra(r.unidades, "prendas");
      $("#c-se_fueron").textContent = d.contador.se_fueron || 0;
      $("#c-wsp_sin_responder").textContent = d.contador.wsp_sin_responder || 0;
      $("#lista-hoy").innerHTML = d.ventas.length ? d.ventas.slice().reverse().map(v => tarjetaVenta(v)).join("") : `<p class="ayuda">Todavía no hay ventas anotadas hoy.</p>`;
    } catch (e) {
      if (e instanceof ErrorClave) return pedirClave(e.message);
      $("#lista-hoy").innerHTML = `<p class="ayuda">No se pudo cargar (¿sin internet?). Las ventas nuevas igual se guardan en el celular.</p>`;
    }
  }

  $("#lista-hoy").addEventListener("click", async e => {
    const b = e.target.closest(".borrar"); if (!b) return;
    if (b.dataset.seguro !== "1") { b.dataset.seguro = "1"; b.textContent = "¿Seguro? Toca otra vez para borrarla"; return; }
    const v = b.closest(".venta");
    try { await api("POST", null, { accion: "borrar", id: v.dataset.id, fecha: v.dataset.fecha }); aviso("Venta borrada."); cargarHoy(); }
    catch (err) { if (err instanceof ErrorClave) return pedirClave(err.message); aviso("No se pudo borrar: " + err.message); }
  });

  $$("[data-contador]").forEach(b => b.addEventListener("click", async () => {
    try {
      const d = await api("POST", null, { accion: "contador", fecha: hoyChile().fecha, campo: b.dataset.contador, cambio: +b.dataset.cambio });
      $("#c-se_fueron").textContent = d.contador.se_fueron; $("#c-wsp_sin_responder").textContent = d.contador.wsp_sin_responder;
    } catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); aviso("Se necesita internet para los contadores."); }
  }));

  // ---------- RESUMEN ----------
  function rango() {
    const hoy = hoyChile().fecha, v = $("#periodo").value;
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
  $("#periodo").addEventListener("change", () => { $("#fechas-otro").hidden = $("#periodo").value !== "otro"; if ($("#periodo").value !== "otro") cargarResumen(); });
  $("#ver-resumen").addEventListener("click", cargarResumen);

  function tabla(titulo, filas) {
    return `<div class="tarjeta"><h2>${esc(titulo)}</h2>${filas.length ? `<table class="lista">${filas.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table>` : `<p class="ayuda">Sin datos.</p>`}</div>`;
  }

  async function cargarResumen() {
    const [desde, hasta] = rango();
    if (desde > hasta) { $("#resultado-resumen").innerHTML = `<p class="ayuda">La fecha "desde" debe ser anterior a "hasta".</p>`; return; }
    $("#resultado-resumen").innerHTML = `<p class="ayuda">Cargando…</p>`;
    try {
      const { resumen: r } = await api("GET", { accion: "resumen", desde, hasta });
      const atencion = diasDeAtencion(desde, hasta);
      $("#resultado-resumen").innerHTML = `
        <p class="ayuda">Del ${esc(fechaLarga(desde))} al ${esc(fechaLarga(hasta))}.</p>
        <div class="cifras">
          ${cifra(r.ventas, "ventas distintas")}${cifra(pesos(r.neto), "vendido, con descuentos y sin envíos")}${cifra(r.boleta_promedio ? pesos(r.boleta_promedio) : "—", "boleta promedio")}
          ${cifra(r.unidades, "prendas vendidas")}${cifra(`${r.dias_con_ventas} de ${atencion}`, "días con ventas anotadas")}${cifra(pesos(r.descuentos), "en descuentos")}
          ${cifra(r.con_descuento_bienvenida, "ventas con descuento de bienvenida")}${cifra(r.con_envoltorio, "envueltas para regalo")}${cifra(r.ventas ? Math.round(100 * r.con_boleta / r.ventas) + "%" : "—", "con boleta")}
          ${cifra(r.se_fueron, "personas que se fueron sin atender")}${cifra(r.wsp_sin_responder, "WhatsApp sin responder al cierre")}${cifra(pesos(r.envios), "cobrado en envíos")}
        </div>
        <p class="ayuda">Un día sin ventas anotadas es un dato que falta, no un día sin ventas.</p>
        ${tabla("Por canal", Object.entries(r.por_canal).sort((a, b) => b[1] - a[1]).map(([k, v]) => [NOMBRES[k] || k, `${v} venta${v > 1 ? "s" : ""}`]))}
        ${tabla("Por medio de pago", Object.entries(r.por_medio).sort((a, b) => b[1] - a[1]).map(([k, v]) => [NOMBRES[k] || k, `${v} venta${v > 1 ? "s" : ""}`]))}
        ${tabla("Prendas que más venden (por monto)", r.productos.map(([k, v]) => [`${k} (${v.unidades})`, pesos(v.monto)]))}
        ${tabla("Por día", Object.entries(r.por_dia).sort().map(([k, v]) => [fechaLarga(k), `${v.ventas} · ${pesos(v.neto)}`]))}`;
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
      const { ventas } = await api("GET", { accion: "exportar", desde, hasta });
      if (!ventas.length) { aviso("No hay ventas en ese período."); return; }
      descargar(`ventas_${desde}_${hasta}.csv`, [["id_venta", "fecha", "hora", "canal", "medio_pago", "subtotal", "descuento_tipo", "descuento", "envio", "total", "envoltorio", "boleta", "nota"],
        ...ventas.map(v => { const sub = v.items.reduce((s, it) => s + it.cantidad * it.precio, 0); return [v.id, v.fecha, v.hora, v.canal, v.medio, sub, v.descuento_tipo, v.descuento, v.envio, sub - v.descuento + v.envio, v.envoltorio ? "si" : "no", v.boleta ? "si" : "no", v.nota]; })]);
      setTimeout(() => descargar(`venta_detalle_${desde}_${hasta}.csv`, [["id_venta", "linea", "producto_id", "descripcion", "talla", "cantidad", "precio_unitario", "subtotal"],
        ...ventas.flatMap(v => v.items.map((it, i) => [v.id, i + 1, it.producto || "", it.descripcion, it.talla, it.cantidad, it.precio, it.cantidad * it.precio]))]), 600);
    } catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); aviso("No se pudo descargar: " + (e.servidor ? e.message : "sin internet")); }
  });

  // ---------- PRECIOS ----------
  const productos = typeof PRODUCTOS !== "undefined" ? PRODUCTOS : [];
  async function cargarPrecios() {
    try { precios = (await api("GET", { accion: "precios" })).precios || {}; guardarLocal("angie-caja-precios", precios); }
    catch (e) { if (e instanceof ErrorClave) return pedirClave(e.message); }
    pintarPrecios();
  }
  function pintarPrecios() {
    const con = productos.filter(p => precios[p.id]).length;
    $("#cifras-precios").innerHTML = cifra(`${con} de ${productos.length}`, "prendas del catálogo con precio");
    const q = norm($("#buscar-precio").value), solo = $("#solo-sin-precio").checked;
    const lista = productos.filter(p => (!q || q.split(" ").every(w => norm(`${p.n} ${p.k || ""}`).includes(w))) && (!solo || !precios[p.id])).slice(0, 60);
    $("#lista-precios").innerHTML = `<div class="tarjeta">${lista.map(p => `<div class="precio-fila"><div><b>${esc(p.n)}</b><small>${precios[p.id] ? `Guardado el ${esc(precios[p.id].fecha)}` : "Sin precio"}</small></div><input type="number" inputmode="numeric" min="1" step="1" data-producto="${esc(p.id)}" value="${precios[p.id] ? precios[p.id].precio : ""}" aria-label="Precio de ${esc(p.n)}" placeholder="$"></div>`).join("") || `<p class="ayuda">No hay prendas con esa búsqueda.</p>`}${lista.length === 60 ? `<p class="ayuda">Se muestran las primeras 60: busca para encontrar otras.</p>` : ""}</div>`;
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
      inp.classList.add("guardado");
      const con = productos.filter(p => precios[p.id]).length;
      $("#cifras-precios").innerHTML = cifra(`${con} de ${productos.length}`, "prendas del catálogo con precio");
      aviso(valor === null ? "Precio borrado." : `Precio guardado: ${pesos(valor)}`, 1800);
    } catch (err) { if (err instanceof ErrorClave) return pedirClave(err.message); aviso("No se pudo guardar el precio: " + (err.servidor ? err.message : "sin internet")); }
  });
  $("#exportar-precios").addEventListener("click", () => {
    descargar(`precios_${hoyChile().fecha}.csv`, [["producto_id", "nombre", "precio_con_iva", "fecha"], ...productos.filter(p => precios[p.id]).map(p => [p.id, p.n, precios[p.id].precio, precios[p.id].fecha])]);
  });

  // ---------- Entrada ----------
  $("#form-clave").addEventListener("submit", async e => {
    e.preventDefault();
    const clave = $("#clave").value.trim();
    try {
      const r = await fetch("/api/caja?accion=entrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clave, dispositivo }), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
      const d = await r.json().catch(() => ({}));
      $("#clave").value = "";
      if (!r.ok || !d.sesion) throw new ErrorClave(d.error || "No se pudo entrar.");
      sesion = d.sesion; guardarLocal("angie-caja-sesion", sesion);
      $("#pantalla-clave").hidden = true; $("#app").hidden = false;
      mostrar("vender"); enviarCola(); cargarPrecios();
    } catch (err) {
      $("#mensaje-clave").textContent = err instanceof ErrorClave ? err.message : "No hay conexión para comprobar la clave.";
    }
  });
  $("#salir").addEventListener("click", () => {
    try { localStorage.removeItem("angie-caja-sesion"); localStorage.removeItem("angie-caja-precios"); } catch (e) {}
    sesion = ""; pedirClave("Sesión cerrada en este celular.");
  });

  window.addEventListener("online", enviarCola);
  window.addEventListener("offline", estadoConexion);
  estadoConexion();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/caja/sw.js", { scope: "/caja/" }).catch(() => {});

  if (sesion) { $("#app").hidden = false; mostrar("vender"); enviarCola(); if (navigator.onLine) cargarPrecios(); }
  else pedirClave();
})();
