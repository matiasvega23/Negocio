/* Angie's Secret · Caja: entender lo que se dice en voz alta (versión 3.9).
   Convierte lo que dicta la dueña en datos: montos ("cerré con 10 mil", "diez lucas con quinientos", "un palo y medio"),
   el cierre del día separado por medio de pago y a qué parte de la app quiere ir ("¿quién me debe?", "llegó ropa").
   Tolera palabras mal pronunciadas o mal transcritas ("dies mil", "inbentario", "fiao") y nunca se rinde:
   si no está segura, entrega sus mejores suposiciones para que la dueña elija con un toque.
   No guarda nada ni se conecta a internet: solo transforma texto. */
(function (raiz) {
  "use strict";

  const normalizar = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/ñ/g, "n").replace(/[¿?¡!"“”()]/g, " ");

  // ---------- Números en palabras, con chilenismos y errores comunes del dictado ----------
  const VAL = {
    cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, sinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
    diez: 10, dies: 10, diex: 10, once: 11, onse: 11, doce: 12, dose: 12, trece: 13, trese: 13, catorce: 14, catorse: 14, quince: 15, quinse: 15,
    dieciseis: 16, diesiseis: 16, diecisiete: 17, diesisiete: 17, dieciocho: 18, diesiocho: 18, diecinueve: 19, diesinueve: 19,
    veinte: 20, beinte: 20, veinti: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
    veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
    treinta: 30, trenta: 30, cuarenta: 40, cincuenta: 50, sincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
    cien: 100, sien: 100, ciento: 100, siento: 100, doscientos: 200, doscientas: 200, dosientos: 200, trescientos: 300, trescientas: 300, tresientos: 300,
    cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, kinientos: 500, seiscientos: 600, seiscientas: 600, seisientos: 600,
    setecientos: 700, setecientas: 700, setesientos: 700, ochocientos: 800, ochocientas: 800, ochosientos: 800, novecientos: 900, novecientas: 900, novesientos: 900
  };
  const MIL = new Set(["mil", "miles", "mill", "luca", "lucas", "luka", "lukas", "lucs", "k"]);
  const MILLON = new Set(["millon", "millones", "miyon", "miyones", "millo", "palo", "palos"]);
  const ESPECIAL = { quina: 500, quinas: 500, gamba: 100, gambas: 100 }; // 1 quina = $500, 1 gamba = $100 (Chile)

  // Variantes mal escritas por el dictado que suenan igual ("kinse" = quince, "beintidos" = veintidós).
  const fon = w => w.replace(/v/g, "b").replace(/[zc](?=[ei])/g, "s").replace(/z/g, "s").replace(/ll/g, "y").replace(/h/g, "").replace(/qu/g, "k").replace(/c(?=[aou])/g, "k");
  const VAL_FON = {}; for (const k of Object.keys(VAL)) if (k.length >= 4) VAL_FON[fon(k)] = VAL[k];
  const valorPalabra = w => (w in VAL ? VAL[w] : (w.length >= 4 && fon(w) in VAL_FON ? VAL_FON[fon(w)] : null));

  // Deja los números escritos con cifras listos para leer: "10.000", "10,000", "10 000" → 10000; "1,5" → 1.5; "10mil" → "10 mil".
  function prepararCifras(t) {
    return t
      .replace(/(\d)\s*(mil|lucas?|lukas?|k|palos?|millon(?:es)?)\b/g, "$1 $2")
      .replace(/\b\d{1,3}(?:[.,]\d{3})+(?![.,]?\d)/g, m => m.replace(/[.,]/g, ""))
      .replace(/\b(\d{1,3}) (\d{3})\b(?! ?\d)/g, (m, a, b) => +a > 0 ? a + b : m)
      .replace(/\b(\d+),(\d{1,2})\b/g, "$1.$2")
      .replace(/\$/g, " ");
  }

  // Palabras del texto; las comas, puntos y dos puntos quedan como "|" (separan un número del siguiente).
  function tokens(texto) {
    return prepararCifras(normalizar(texto)).replace(/[,;:]+/g, " | ").replace(/\.+(?=\s|$)/g, " | ").split(/\s+/).filter(Boolean);
  }
  // Encuentra todos los números de un texto (en cifras o en palabras). Devuelve [{valor, desde, hasta, conMultiplicador}] por posición de palabra.
  function numeros(texto) {
    const pal = tokens(texto);
    const salida = [];
    let n = null; // número en construcción
    const nuevo = i => ({ total: 0, miles: 0, actual: 0, extra: 0, desde: i, hasta: i, mult: 0, ultimo: Infinity, hay: false });
    const valorDe = x => Math.round(x.total + x.miles + x.actual + x.extra);
    const cerrar = () => { if (n && n.hay) salida.push({ valor: valorDe(n), desde: n.desde, hasta: n.hasta, conMultiplicador: n.mult > 0 }); n = null; };
    const esNumero = w => w != null && (/^\d+(\.\d+)?$/.test(w) || valorPalabra(w) != null || w in ESPECIAL || MIL.has(w) || MILLON.has(w) || w === "medio" || w === "media");
    for (let i = 0; i < pal.length; i++) {
      const w = pal[i], sig = pal[i + 1];
      if (w === "|") { cerrar(); continue; }
      const cifra = /^\d+(\.\d+)?$/.test(w) ? parseFloat(w) : null;
      const v = cifra != null ? cifra : valorPalabra(w);
      if (v != null) {
        // Un número nuevo empieza si el anterior ya terminó (mismo tamaño o mayor sin multiplicador entre medio).
        if (n && n.actual > 0 && !(v < n.ultimo && v < 1000 && (n.ultimo >= 10 || cifra == null))) cerrar();
        if (!n) n = nuevo(i);
        n.actual += v; n.ultimo = v; n.hasta = i; n.hay = true;
        continue;
      }
      if ((w === "medio" || w === "media") && n && n.hay && n.mult === 0 && pal[i - 1] !== "y") { cerrar(); }
      if ((w === "medio" || w === "media") && (MILLON.has(sig) || MIL.has(sig))) { if (!n) n = nuevo(i); n.actual += 0.5; n.ultimo = 0.5; n.hay = true; n.hasta = i; continue; }
      if (MIL.has(w) && (n || w === "mil" || w.startsWith("luc") || w.startsWith("luk"))) {
        if (w === "k" && !n) continue;
        if (!n) n = nuevo(i);
        n.miles += (n.actual || 1) * 1000; n.actual = 0; n.mult = Math.max(n.mult, 1000); n.ultimo = 1000; n.hay = true; n.hasta = i;
        continue;
      }
      if (MILLON.has(w) && (n || w.startsWith("palo") || w.startsWith("mill"))) {
        if (!n) n = nuevo(i);
        n.total += ((n.miles + n.actual) || 1) * 1e6; n.miles = 0; n.actual = 0; n.mult = 1e6; n.ultimo = 1e6; n.hay = true; n.hasta = i;
        continue;
      }
      if (w in ESPECIAL) {
        if (!n) n = nuevo(i);
        n.extra += (n.actual || 1) * ESPECIAL[w]; n.actual = 0; n.ultimo = ESPECIAL[w]; n.hay = true; n.hasta = i; n.mult = Math.max(n.mult, ESPECIAL[w]);
        continue;
      }
      // "y medio" / "y media": la mitad de la última unidad grande ("una luca y media" = 1.500; "un palo y medio" = 1.500.000).
      if (w === "y" && n && n.mult >= 1000 && (sig === "medio" || sig === "media")) { n.extra += n.mult / 2; n.hasta = i + 1; i++; continue; }
      // "diez mil y quinientos", "treinta y cinco", "diez con quinientos" (diez lucas con quinientos).
      if ((w === "y" || w === "con") && n && n.hay && esNumero(sig) && sig !== "medio" && sig !== "media") {
        if (w === "con" && n.mult === 0 && n.actual < 1000 && !n.miles && !n.total) { n.miles = n.actual * 1000; n.actual = 0; n.mult = 1000; n.ultimo = 1000; }
        if (w === "y" && n.mult === 0 && !(n.ultimo >= 20 && n.ultimo < 100 && n.ultimo % 10 === 0)) { cerrar(); continue; }
        n.ultimo = n.mult || n.ultimo; continue;
      }
      cerrar();
    }
    cerrar();
    return salida.map(x => Object.assign(x, { palabras: pal }));
  }

  // Palabras que dicen que un número NO es plata: "8 ventas", "talla 46", "3 prendas".
  const NO_PLATA_DESPUES = /^(ventas?|boletas?|clientas?|clientes?|personas?|prendas?|unidades?|cosas?|pares?|piezas?|dias?|veces|horas?)$/;
  const NO_PLATA_ANTES = /^(talla|tallas|copa|numero|n|las|a)$/; // "a las 8", "talla 46"

  function clasificar(texto) {
    const lista = numeros(texto);
    return lista.map(x => {
      const p = x.palabras, despues = p[x.hasta + 1] || "", despues2 = p[x.hasta + 2] || "", antes = p[x.desde - 1] || "";
      const conteo = NO_PLATA_DESPUES.test(despues) || (/^(de|en)$/.test(despues) && NO_PLATA_DESPUES.test(despues2) && !x.conMultiplicador);
      const otro = NO_PLATA_ANTES.test(antes) && !x.conMultiplicador && x.valor < 1000;
      return Object.assign(x, { esConteo: conteo, noPlata: conteo || otro });
    });
  }

  // El mejor monto de un texto. En el cierre del día, un número chico sin "mil" se entiende en lucas ("cerré con 10" = $10.000).
  function monto(texto, opciones = {}) {
    const t = normalizar(texto);
    if (/\b(no (vendi|vendimos|se vendio) nada|cero pesos|nada hoy|no hubo ventas)\b/.test(t)) return { valor: 0, supuesto: null };
    const c = clasificar(texto).filter(x => !x.noPlata);
    if (!c.length) return null;
    const conMult = c.filter(x => x.conMultiplicador);
    const elegido = (conMult.length ? conMult : c).reduce((a, b) => (b.valor > a.valor ? b : a));
    let valor = elegido.valor, supuesto = null;
    if (opciones.lucas && valor > 0 && valor < 1000 && !elegido.conMultiplicador) { valor *= 1000; supuesto = "lucas"; }
    return { valor, supuesto };
  }

  // ---------- Medios de pago ----------
  const MEDIOS = [
    [/\b(tarjeta de credito|credito|creditos|en cuotas)\b/, "credito"],
    [/\b(tarjeta de debito|debito|debitos|redcompra|red compra|con tarjeta|tarjeta|tarjetas|maquinita|la maquina|el pos)\b/, "debito"],
    [/\b(transferencias?|transferi|transfirieron|transfer|por transferencia|deposito|depositos|depositaron)\b/, "transferencia"],
    [/\b(fiados?|fiao|fiaos|fiaron|fie|quedaron debiendo|me quedaron debiendo)\b/, "fiado"],
    [/\b(efectivos?|en plata|plata en mano|billetes|cash|al contado|contado|en la caja)\b/, "efectivo"],
    [/\b(otro medio|otros medios|cheque|cheques)\b/, "otro"]
  ];
  function mediosEn(texto) {
    const t = " " + tokens(texto).join(" ") + " ";
    const hallados = [];
    for (const [re, m] of MEDIOS) {
      const g = new RegExp(re.source, "g"); let r;
      while ((r = g.exec(t))) {
        const posPal = t.slice(0, r.index).trim() ? t.slice(0, r.index).trim().split(" ").length : 0;
        if (!hallados.some(h => Math.abs(h.pos - posPal) < 1)) hallados.push({ medio: m, pos: posPal });
      }
    }
    return hallados.sort((a, b) => a.pos - b.pos);
  }

  // El cierre del día dictado: "cerré con 10 mil", "45 lucas, 30 en efectivo y 15 con débito, en 8 ventas".
  function cierre(texto) {
    const t = normalizar(texto);
    const r = { total: null, por_medio: {}, ventas: null, supuestos: [] };
    if (/\b(no (vendi|vendimos|se vendio) nada|cero pesos|no hubo ventas)\b/.test(t)) { r.total = 0; return r; }
    const nums = clasificar(texto);
    const conteo = nums.find(x => x.esConteo && /^(ventas?|boletas?|clientas?|clientes?|personas?)$/.test(x.palabras[x.hasta + 1] || x.palabras[x.hasta + 2] || ""));
    if (conteo && conteo.valor < 2000) r.ventas = conteo.valor;
    const plata = nums.filter(x => !x.noPlata);
    const lucas = x => { if (x.valor > 0 && x.valor < 1000 && !x.conMultiplicador) { r.supuestos.push("lucas"); return x.valor * 1000; } return x.valor; };
    // Total dicho con "total" o "en total".
    const pal = nums.length ? nums[0].palabras : [];
    let explicito = plata.find(x => pal.slice(Math.max(0, x.desde - 3), x.desde).includes("total") || pal[x.hasta + 1] === "total" || (pal[x.hasta + 1] === "en" && pal[x.hasta + 2] === "total"));
    const medios = mediosEn(texto);
    if (medios.length && plata.length) {
      // Si la frase parte con el medio ("efectivo 20 mil, débito 10"), cada monto va con el medio anterior; si no, con el siguiente.
      const items = plata.filter(x => x !== explicito).map(x => ({ tipo: "n", pos: x.desde, x })).concat(medios.map(m => ({ tipo: "m", pos: m.pos, m: m.medio }))).sort((a, b) => a.pos - b.pos);
      const medioPrimero = items[0] && items[0].tipo === "m";
      const usados = new Set();
      items.forEach((it, k) => {
        if (it.tipo !== "n") return;
        const vecino = medioPrimero ? items.slice(0, k).reverse().find(j => j.tipo === "m" && !usados.has(j)) : items.slice(k + 1).find(j => j.tipo === "m" && !usados.has(j));
        const cerca = vecino && (medioPrimero ? items.slice(items.indexOf(vecino) + 1, k).every(j => j.tipo !== "n") : items.slice(k + 1, items.indexOf(vecino)).every(j => j.tipo !== "n"));
        if (vecino && cerca) { usados.add(vecino); r.por_medio[vecino.m] = (r.por_medio[vecino.m] || 0) + lucas(it.x); }
        else if (!explicito) explicito = it.x;
      });
    }
    const suma = Object.values(r.por_medio).reduce((s, v) => s + v, 0);
    if (explicito) r.total = lucas(explicito);
    else if (suma) r.total = suma;
    else if (plata.length) {
      const m = monto(texto, { lucas: true });
      if (m) { r.total = m.valor; if (m.supuesto) r.supuestos.push(m.supuesto); }
    }
    // Un solo medio y un solo monto: "10 mil en efectivo" → todo en efectivo.
    if (!suma && r.total != null && medios.length === 1 && plata.length === 1) r.por_medio[medios[0].medio] = r.total;
    // Dijo el total y solo parte por medio ("cerré con 50 mil, 20 fiado"): el resto queda en efectivo, avisando.
    if (suma && r.total != null && r.total > suma) {
      const resto = r.total - suma, donde = r.por_medio.efectivo == null ? "efectivo" : "otro";
      r.por_medio[donde] = (r.por_medio[donde] || 0) + resto; r.supuestos.push("resto en " + donde);
    } else if (suma && r.total != null && r.total < suma) { r.total = suma; r.supuestos.push("total igual a la suma"); }
    r.supuestos = [...new Set(r.supuestos)];
    return r;
  }

  // ---------- ¿Adónde quiere ir? ----------
  // Cada destino tiene frases (valen más) y palabras sueltas. Se toleran errores de dictado de 1 o 2 letras.
  const DESTINOS = [
    { id: "cierre", nombre: "Cierre del día", frases: ["cerre con", "cerramos con", "cierre del dia", "cerrar el dia", "cerrar la caja", "termine el dia", "termine con", "hoy hice", "hice hoy", "total del dia", "anotar el cierre", "cuanto hice hoy", "como cerre"], palabras: ["cierre", "cerre", "cerramos", "cerrar", "cerrado", "cierro"] },
    { id: "vender", nombre: "Nueva venta", frases: ["nueva venta", "anotar una venta", "anotar venta", "hacer una venta", "quiero vender", "voy a vender", "se llevo", "se llevaron", "una venta"], palabras: ["vender", "vendo", "venta", "cobrar", "cobrale", "boleta"] },
    { id: "entrada", nombre: "Llegó mercadería", frases: ["llego mercaderia", "llego ropa", "llego el pedido", "llegaron", "llego la mercaderia", "llego mercancia", "recibi ropa", "recibi mercaderia", "anotar mercaderia", "entro mercaderia", "compre ropa"], palabras: ["mercaderia", "mercancia", "llego"] },
    { id: "inventario", nombre: "Inventario", frases: ["que me queda", "cuanto me queda", "cuantos quedan", "cuantas quedan", "que tengo", "que hay en la tienda", "hay que reponer"], palabras: ["inventario", "stock", "existencias", "bodega", "reponer", "quedan"] },
    { id: "resumen", nombre: "Resumen", frases: ["cuanto vendi", "cuanto he vendido", "cuanto llevo", "como me fue", "ventas de la semana", "ventas del mes", "lo que mas se vende", "lo mas vendido", "como van las ventas"], palabras: ["resumen", "estadisticas", "informe", "balance", "graficos"] },
    { id: "inicio", nombre: "Inicio", frases: ["pantalla principal", "menu principal", "al principio", "volver al inicio", "ir al inicio"], palabras: ["inicio", "principio", "volver", "casa", "partida"] },
    { id: "notas", nombre: "Notas", frases: ["lista de compras", "anotar algo", "tengo que acordarme", "no olvidarme", "hay que comprar", "me falta", "nos falta", "falta producto"], palabras: ["nota", "notas", "recordar", "recordatorio", "recordatorios", "apunte", "apuntes", "acordarme", "anotar", "faltan", "falta"] },
    { id: "fiados", nombre: "Fiados", frases: ["me deben", "me debe", "quien me debe", "quienes me deben", "cuanto me deben", "cuentas por cobrar", "anotar un abono", "vino a pagar", "pago lo que debia", "pago su deuda"], palabras: ["fiado", "fiados", "fiao", "fiaos", "deuda", "deudas", "abono", "abonos", "abonar", "debiendo"] },
    { id: "clientas", nombre: "Clientas", frases: ["mis clientas", "una clienta", "encargo de", "me encargaron", "me encargo", "lo que encargaron", "pedido de una clienta"], palabras: ["clienta", "clientas", "cliente", "clientes", "encargo", "encargos", "encargaron", "caseras", "casera"] },
    { id: "ganancia", nombre: "¿Cuánto gano?", soloDuena: true, frases: ["cuanto gano", "cuanto gane", "cuanto estoy ganando", "estoy ganando", "estoy perdiendo", "me queda de ganancia", "punto de equilibrio"], palabras: ["ganancia", "ganancias", "gano", "utilidad", "utilidades", "rentable"] },
    { id: "gastos", nombre: "Gastos del mes", soloDuena: true, frases: ["pague la luz", "pague el agua", "pague el arriendo", "anotar un gasto", "cuentas de la tienda", "gastos del mes"], palabras: ["gasto", "gastos", "gaste", "arriendo", "luz", "agua", "internet", "sueldo", "patente", "contador"] },
    { id: "compras", nombre: "Compras a proveedores", soloDuena: true, frases: ["cuentas por pagar", "por pagar", "le debo", "les debo", "tengo que pagar", "facturas por pagar"], palabras: ["compras", "factura", "facturas", "pagar"] },
    { id: "proveedores", nombre: "Proveedores", soloDuena: true, frases: ["mis proveedores", "pronto pago"], palabras: ["proveedor", "proveedores", "proveedora", "distribuidor", "mayorista", "mayoristas"] },
    { id: "innovacion", nombre: "Innovación", frases: ["ideas para vender", "ideas nuevas", "que puedo hacer para vender mas", "como vender mas", "vender mas"], palabras: ["innovacion", "inovacion", "innovaciones", "innovar", "idea", "ideas", "novedades", "consejos", "sugerencias"] },
    { id: "precios", nombre: "Precios", frases: ["cuanto cuesta", "cuanto vale", "poner precio", "cambiar el precio", "lista de precios"], palabras: ["precio", "precios", "valor", "valores"] },
    { id: "calendario", nombre: "Calendario de temporadas", frases: ["cuando comprar", "fechas importantes", "dia de la madre", "dia del padre", "vuelta a clases", "que se viene"], palabras: ["calendario", "temporada", "temporadas", "fechas", "navidad", "invierno", "verano"] },
    { id: "cuadre", nombre: "Cuadrar la caja", frases: ["cuadrar la caja", "contar la plata", "contar la caja", "contar los billetes"], palabras: ["cuadre", "cuadrar", "arqueo", "sencillo"] },
    { id: "meta", nombre: "Meta del día", frases: ["meta del dia", "cuanto tengo que vender"], palabras: ["meta", "metas", "objetivo"] },
    { id: "codigo", nombre: "Leer código de barras", frases: ["codigo de barras", "leer el codigo", "escanear"], palabras: ["codigo", "codigos", "escanear", "barras"] },
    { id: "ayuda", nombre: "Guía rápida", frases: ["como se usa", "no se como", "ensename", "explicame", "necesito ayuda"], palabras: ["ayuda", "guia", "tutorial", "instrucciones"] },
    { id: "salud", nombre: "Salud de los datos", frases: ["salud de los datos", "que datos faltan", "datos que faltan", "revisar los datos", "revisa los datos", "datos raros", "que falta anotar", "esta todo bien anotado", "revisar lo anotado"], palabras: ["salud", "revision"] },
    { id: "respaldo", nombre: "Respaldo de los datos", frases: ["copia de seguridad", "guardar una copia", "descargar los datos"], palabras: ["respaldo", "respaldar"] }
  ];
  const TODAS_PALABRAS = DESTINOS.flatMap(d => d.palabras.map(p => [p, d.id]));

  function distancia(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  // Errores típicos del dictado en Chile: b/v, s/z/c, ll/y, h muda, "ao" por "ado".
  const fonetica = w => w.replace(/v/g, "b").replace(/[zc](?=[ei])/g, "s").replace(/z/g, "s").replace(/ll/g, "y").replace(/h/g, "").replace(/qu/g, "k").replace(/c(?=[aou])/g, "k").replace(/ao$/, "ado").replace(/aos$/, "ados");

  function intencion(texto, opciones = {}) {
    const t = " " + normalizar(texto).replace(/[.,]/g, " ").replace(/\s+/g, " ").trim() + " ";
    const pal = t.trim().split(" ").filter(Boolean);
    const puntos = {};
    const sumar = (id, p) => { puntos[id] = (puntos[id] || 0) + p; };
    for (const d of DESTINOS) {
      for (const f of d.frases) if (t.includes(" " + f + " ")) sumar(d.id, 4);
      for (const w of pal) if (d.palabras.includes(w)) sumar(d.id, 2);
    }
    // Palabras parecidas (dictado imperfecto): "inbentario", "fiao", "clientaz", "rezumen".
    for (const w of pal) {
      if (w.length < 4 || TODAS_PALABRAS.some(([p]) => p === w)) continue;
      const fw = fonetica(w);
      let mejor = null;
      for (const [p, id] of TODAS_PALABRAS) {
        if (p.length < 4) continue;
        const dist = Math.min(distancia(w, p), distancia(fw, fonetica(p)));
        const tope = p.length >= 8 ? 2 : 1;
        if (dist <= tope && (!mejor || dist < mejor.dist)) mejor = { id, dist };
      }
      if (mejor) sumar(mejor.id, mejor.dist === 0 ? 2 : 1.5);
    }
    // Reglas de sentido común.
    const c = cierre(texto);
    const hayPlata = c.total != null && c.total > 0;
    if (/ cuanto (vendi|he vendido|llevo|vendimos) /.test(t)) { sumar("resumen", 3); puntos.vender = Math.max(0, (puntos.vender || 0) - 2); }
    if (/ (me|le|nos) deben? /.test(t) || / debe /.test(t)) { sumar("fiados", 1); }
    if (/ le debo | les debo /.test(t)) { puntos.fiados = Math.max(0, (puntos.fiados || 0) - 3); }
    if (hayPlata && (puntos.cierre || 0) > 0) sumar("cierre", 2);
    if (hayPlata && !Object.keys(puntos).length && (Object.keys(c.por_medio).length || / hoy /.test(t))) sumar("cierre", 3);
    if ((puntos.gastos || 0) > 0 && / (luz|agua|arriendo|internet) / .test(t) && (puntos.cierre || 0) === 0) sumar("gastos", 1);
    const ranking = Object.entries(puntos).filter(([, p]) => p > 0).sort((a, b) => b[1] - a[1])
      .map(([id, p]) => ({ id, puntos: p, nombre: DESTINOS.find(d => d.id === id).nombre, soloDuena: !!DESTINOS.find(d => d.id === id).soloDuena }));
    const mejor = ranking[0] || null;
    const segura = !!mejor && mejor.puntos >= 2 && (!ranking[1] || mejor.puntos - ranking[1].puntos >= 1);
    return { destino: mejor ? mejor.id : null, segura, ranking, cierre: c, texto: String(texto || "") };
  }

  // Con varias versiones de lo que escuchó el celular, se queda con la que mejor se entiende.
  function mejorAlternativa(alternativas, fn) {
    let mejor = null;
    for (const a of alternativas.filter(Boolean)) {
      const r = fn(a);
      const p = r == null ? -1 : (typeof r.puntaje === "number" ? r.puntaje : 1);
      if (p >= 0 && (!mejor || p > mejor.p)) mejor = { a, r, p };
    }
    return mejor;
  }

  const E = { normalizar, numeros, monto, cierre, intencion, mejorAlternativa, DESTINOS };
  if (typeof module !== "undefined" && module.exports) module.exports = E; else raiz.Entender = E;
})(typeof self !== "undefined" ? self : this);
