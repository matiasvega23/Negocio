/* Angie's Secret · Caja: lector propio de códigos de barras (versión 3.10).
   Se usa cuando el celular no trae lector incorporado (iPhone, computadores con Windows y algunos Android):
   lee cuadros de la cámara y reconoce EAN-13, EAN-8, UPC-A y Code 128, que son los códigos de las etiquetas de ropa.
   Todo ocurre en el celular: no envía imágenes a ningún lado ni usa bibliotecas de otros sitios. */
(function (raiz) {
  "use strict";

  // ---------- Tablas (anchos de barras y espacios en módulos) ----------
  const L = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"];
  const G = L.map(p => p.split("").reverse().join(""));
  const PARIDAD = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const C128 = ["212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232"];
  const C128_STOP = "2331112";
  const num = p => p.split("").map(Number);
  const Ln = L.map(num), Gn = G.map(num), Cn = C128.map(num), STOPn = num(C128_STOP);

  // Compara anchos medidos con un patrón, después de llevarlos a la misma escala. Devuelve el error promedio por elemento.
  function errorPatron(anchos, desde, patron, modulos) {
    let suma = 0;
    for (let k = 0; k < patron.length; k++) suma += anchos[desde + k];
    const esc = suma / modulos;
    if (!esc) return 9;
    let e = 0;
    for (let k = 0; k < patron.length; k++) e += Math.abs(anchos[desde + k] / esc - patron[k]);
    return e / patron.length;
  }
  function mejor(anchos, desde, tabla, modulos, tope) {
    let mejorI = -1, mejorE = tope, segundoE = 9;
    for (let i = 0; i < tabla.length; i++) {
      const e = errorPatron(anchos, desde, tabla[i], modulos);
      if (e < mejorE) { segundoE = mejorE; mejorE = e; mejorI = i; } else if (e < segundoE) segundoE = e;
    }
    return mejorI >= 0 && segundoE - mejorE > 0.04 ? { i: mejorI, e: mejorE } : null;
  }
  // Dígitos EAN por distancia entre bordes iguales (resiste el borroso y la tinta corrida): se miden w0+w1 y w1+w2.
  function errorBordes(anchos, desde, p) {
    const a = anchos[desde], b = anchos[desde + 1], c = anchos[desde + 2], d = anchos[desde + 3], u = (a + b + c + d) / 7;
    if (!u) return 9;
    return Math.abs((a + b) / u - (p[0] + p[1])) + Math.abs((b + c) / u - (p[1] + p[2])) + 0.3 * Math.abs((b + d) / u - (p[1] + p[3]));
  }
  function digito(anchos, desde, tabla, tope) {
    let mi = -1, me = tope, se = 9;
    for (let i = 0; i < tabla.length; i++) { const e = errorBordes(anchos, desde, tabla[i]); if (e < me) { se = me; me = e; mi = i; } else if (e < se) se = e; }
    return mi >= 0 && se - me > 0.08 ? { i: mi, e: me } : null;
  }
  const digitoControl = s => { let t = 0; for (let i = 0; i < s.length; i++) t += (+s[s.length - 1 - i]) * (i % 2 === 0 ? 3 : 1); return (10 - t % 10) % 10; };

  // ---------- EAN-13, UPC-A y EAN-8 ----------
  function ean(anchos, inicio) {
    // EAN-13: guarda (3) + 6 dígitos (24) + centro (5) + 6 dígitos (24) + guarda (3) = 59 elementos, 95 módulos.
    if (inicio + 59 <= anchos.length) {
      let tot = 0; for (let k = 0; k < 59; k++) tot += anchos[inicio + k];
      const m = tot / 95;
      const guarda = k => anchos[inicio + k] > 0.45 * m && anchos[inicio + k] < 1.7 * m;
      const mitad = (a, b) => { let t = 0; for (let k = a; k < b; k++) t += anchos[inicio + k]; return t; };
      const equilibrado = Math.abs(mitad(3, 27) - mitad(32, 56)) < 0.12 * mitad(3, 27); // cada mitad mide 42 módulos
      if (guarda(0) && guarda(1) && guarda(2) && guarda(27) && guarda(28) && guarda(29) && guarda(30) && guarda(31) && guarda(56) && guarda(57) && guarda(58) && equilibrado) {
        let izq = "", par = "", ok = true;
        for (let d = 0; d < 6 && ok; d++) {
          const a = digito(anchos, inicio + 3 + 4 * d, Ln, 1.1), b = digito(anchos, inicio + 3 + 4 * d, Gn, 1.1);
          if (!a && !b) ok = false;
          else if (a && (!b || a.e <= b.e)) { izq += a.i; par += "L"; } else { izq += b.i; par += "G"; }
        }
        let der = "";
        for (let d = 0; d < 6 && ok; d++) { const r = digito(anchos, inicio + 32 + 4 * d, Ln, 1.1); if (!r) ok = false; else der += r.i; }
        const primero = PARIDAD.indexOf(par);
        const despues = anchos[inicio + 59];
        if (despues != null && despues < 2.5 * m) ok = false; // después del código también hay margen claro
        if (ok && primero >= 0) {
          const codigo = primero + izq + der;
          if (digitoControl(codigo.slice(0, 12)) === +codigo[12]) return { formato: codigo[0] === "0" ? "upc_a" : "ean_13", texto: codigo[0] === "0" ? codigo.slice(1) : codigo };
        }
      }
    }
    // EAN-8: 3 + 16 + 5 + 16 + 3 = 43 elementos, 67 módulos.
    if (inicio + 43 <= anchos.length) {
      let tot = 0; for (let k = 0; k < 43; k++) tot += anchos[inicio + k];
      const m = tot / 67;
      const guarda = k => anchos[inicio + k] > 0.45 * m && anchos[inicio + k] < 1.7 * m;
      let izq8 = 0, der8 = 0; for (let k = 3; k < 19; k++) izq8 += anchos[inicio + k]; for (let k = 24; k < 40; k++) der8 += anchos[inicio + k];
      if (Math.abs(izq8 - der8) < 0.1 * izq8 && guarda(0) && guarda(1) && guarda(2) && guarda(19) && guarda(20) && guarda(21) && guarda(22) && guarda(23) && guarda(40) && guarda(41) && guarda(42)) {
        let s = "", ok = !(anchos[inicio + 43] != null && anchos[inicio + 43] < 3 * m) && !(inicio > 0 && anchos[inicio - 1] < 3 * m);
        for (let d = 0; d < 4 && ok; d++) { const r = digito(anchos, inicio + 3 + 4 * d, Ln, 1.1); if (!r) ok = false; else s += r.i; }
        for (let d = 0; d < 4 && ok; d++) { const r = digito(anchos, inicio + 24 + 4 * d, Ln, 1.1); if (!r) ok = false; else s += r.i; }
        if (ok && digitoControl(s.slice(0, 7)) === +s[7]) return { formato: "ean_8", texto: s };
      }
    }
    return null;
  }

  // ---------- Code 128 ----------
  function code128(anchos, inicio) {
    const st = mejor(anchos, inicio, Cn, 11, 0.5);
    if (!st || st.i < 103) return null;
    const valores = [st.i];
    let k = inicio + 6;
    for (let n = 0; n < 80; n++) {
      if (k + 7 <= anchos.length && errorPatron(anchos, k, STOPn, 13) < 0.45) {
        // Comprobación: (inicio + suma de posición × valor) módulo 103 = último símbolo.
        if (valores.length < 3) return null;
        let mod = 0; for (let j = 0; j < 7; j++) mod += anchos[k + j]; mod /= 13;
        if (anchos[k + 7] != null && anchos[k + 7] < 3 * mod) return null;
        const control = valores[valores.length - 1];
        let t = valores[0]; for (let i = 1; i < valores.length - 1; i++) t += i * valores[i];
        if (t % 103 !== control) return null;
        const texto = textoCode128(valores.slice(0, -1));
        return texto ? { formato: "code_128", texto } : null;
      }
      if (k + 6 > anchos.length) return null;
      const s = mejor(anchos, k, Cn, 11, 0.5);
      if (!s) return null;
      valores.push(s.i); k += 6;
    }
    return null;
  }
  function textoCode128(v) {
    let set = v[0] === 103 ? "A" : v[0] === 104 ? "B" : "C", out = "", shift = false;
    for (let i = 1; i < v.length; i++) {
      const x = v[i], cs = shift ? (set === "A" ? "B" : "A") : set; shift = false;
      if (cs === "C") {
        if (x < 100) out += String(x).padStart(2, "0");
        else if (x === 100) set = "B"; else if (x === 101) set = "A";
        continue;
      }
      if (x < 64) { out += String.fromCharCode(32 + x); continue; }
      if (x < 96) { out += cs === "B" ? String.fromCharCode(32 + x) : ""; continue; }
      if (x === 98) { shift = true; continue; }
      if (x === 99) { set = "C"; continue; }
      if (cs === "A" && x === 100) { set = "B"; continue; }
      if (cs === "B" && x === 101) { set = "A"; continue; }
    }
    return out.trim();
  }

  // ---------- Una línea de la imagen ----------
  // gris: valores 0 (negro) a 255 (blanco) de una fila o columna.
  function anchosDe(gris, umbral) {
    const runs = []; let color = gris[0] < umbral[0] ? 1 : 0, largo = 0, primero = color;
    for (let i = 0; i < gris.length; i++) {
      const c = gris[i] < umbral[i] ? 1 : 0;
      if (c === color) largo++; else { runs.push(largo); color = c; largo = 1; }
    }
    runs.push(largo);
    return { runs, primeroOscuro: primero === 1 };
  }
  function umbrales(gris, modo) {
    const n = gris.length, u = new Float32Array(n);
    // Umbral local: promedio de una ventana (se adapta a sombras y brillos), con un mínimo de contraste.
    const r = Math.max(8, Math.round(n / 14)), acum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) acum[i + 1] = acum[i] + gris[i];
    let min = 255, max = 0; for (let i = 0; i < n; i++) { if (gris[i] < min) min = gris[i]; if (gris[i] > max) max = gris[i]; }
    if (max - min < 40) return null;
    const medio = (min + max) / 2;
    if (modo === 1) { u.fill(medio); return u; }
    const rr = modo === 2 ? Math.max(4, Math.round(r / 3)) : r, w = modo === 2 ? 1 : 0.5;
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - rr), b = Math.min(n, i + rr + 1); u[i] = w * ((acum[b] - acum[a]) / (b - a)) + (1 - w) * medio; }
    return u;
  }
  // Anchos con bordes entre picos y valles (cada borde en la mitad entre el claro y el oscuro de al lado, con decimales):
  // funciona aunque la foto esté algo borrosa, porque un espacio fino igual forma un pico aunque no llegue a blanco.
  function anchosPorBordes(gris, factor = 0.12, suavizar = true) {
    const n = gris.length, s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = suavizar ? ((gris[i - 1] ?? gris[i]) + 2 * gris[i] + (gris[i + 1] ?? gris[i])) / 4 : gris[i];
    let min = 255, max = 0; for (let i = 0; i < n; i++) { if (s[i] < min) min = s[i]; if (s[i] > max) max = s[i]; }
    if (max - min < 40) return null;
    const h = Math.max(5, factor * (max - min));
    const ext = []; let buscaMax = true, ei = 0, ev = s[0];
    for (let i = 1; i < n; i++) {
      const v = s[i];
      if (buscaMax) { if (v > ev) { ev = v; ei = i; } else if (ev - v > h) { ext.push({ i: ei, v: ev, claro: true }); buscaMax = false; ev = v; ei = i; } }
      else { if (v < ev) { ev = v; ei = i; } else if (v - ev > h) { ext.push({ i: ei, v: ev, claro: false }); buscaMax = true; ev = v; ei = i; } }
    }
    ext.push({ i: ei, v: ev, claro: buscaMax });
    if (ext.length < 20) return null;
    const cruces = [];
    for (let k = 0; k + 1 < ext.length; k++) {
      const a = ext[k], b = ext[k + 1], medio = (a.v + b.v) / 2;
      let x = null;
      for (let j = a.i; j < b.i; j++) { const v0 = s[j], v1 = s[j + 1]; if ((v0 - medio) * (v1 - medio) <= 0 && v0 !== v1) { x = j + (medio - v0) / (v1 - v0); break; } }
      cruces.push(x == null ? (a.i + b.i) / 2 : x);
    }
    const runs = [cruces[0]];
    for (let k = 1; k < cruces.length; k++) runs.push(cruces[k] - cruces[k - 1]);
    runs.push(n - cruces[cruces.length - 1]);
    return { runs, primeroOscuro: !ext[0].claro };
  }
  function buscarEnAnchos(runs, primeroOscuro) {
    for (let i = 0; i < runs.length - 20; i++) {
      if ((i % 2 === 0) !== primeroOscuro) continue;
      if (i === 0 || runs[i - 1] < runs[i] * 2.5) continue;
      const r = ean(runs, i) || code128(runs, i);
      if (r) return r;
    }
    return null;
  }
  function leerLinea(gris) {
    for (const invertir of [false, true]) {
      const g = invertir ? Array.from(gris).reverse() : gris;
      for (const [f, suave] of [[0.12, true], [0.05, false], [0.08, true]]) {
        const a = anchosPorBordes(g, f, suave);
        if (a) { const r = buscarEnAnchos(a.runs, a.primeroOscuro); if (r) return r; }
      }
    }
    for (const modo of [0, 1, 2]) { const r = leerLineaCon(gris, umbrales(gris, modo)); if (r) return r; }
    return null;
  }
  function leerLineaCon(gris, u) {
    if (!u) return null;
    for (const invertir of [false, true]) {
      const g = invertir ? Array.from(gris).reverse() : gris, uu = invertir ? Array.from(u).reverse() : u;
      const { runs, primeroOscuro } = anchosDe(g, uu);
      // Los índices pares/impares dicen si el elemento es barra (oscuro) o espacio.
      for (let i = 0; i < runs.length - 20; i++) {
        const oscuro = (i % 2 === 0) === primeroOscuro;
        if (!oscuro) continue;
        const silencio = i === 0 ? 0 : runs[i - 1];
        const anchoBarra = runs[i];
        if (silencio < anchoBarra * 2.5) continue; // antes del código hay un margen claro
        const r = ean(runs, i) || code128(runs, i);
        if (r) return r;
      }
    }
    return null;
  }

  // ---------- Una imagen completa (filas y columnas) ----------
  // datos: escala de grises de ancho × alto. Prueba varias filas (código horizontal) y columnas (código vertical).
  function leerImagen(datos, ancho, alto) {
    const filas = 21, fila = new Uint8Array(ancho), col = new Uint8Array(alto);
    const orden = []; for (let k = 0; k < filas; k++) orden.push(k % 2 ? 0.5 + Math.ceil(k / 2) / (filas + 1) : 0.5 - Math.ceil(k / 2) / (filas + 1));
    for (const f of orden) {
      const y = Math.min(alto - 1, Math.max(0, Math.round(f * alto)));
      for (let x = 0; x < ancho; x++) fila[x] = datos[y * ancho + x];
      const r = leerLinea(fila); if (r) return r;
    }
    for (const f of orden.slice(0, 11)) {
      const x = Math.min(ancho - 1, Math.max(0, Math.round(f * ancho)));
      for (let y = 0; y < alto; y++) col[y] = datos[y * ancho + x];
      const r = leerLinea(col); if (r) return r;
    }
    return null;
  }
  // De un cuadro RGBA (canvas) a escala de grises.
  function gris(rgba, ancho, alto) {
    const g = new Uint8Array(ancho * alto);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return g;
  }

  const Lector = { leerLinea, leerImagen, gris, tablas: { L, G, C128, C128_STOP, PARIDAD } };
  if (typeof module !== "undefined" && module.exports) module.exports = Lector; else raiz.Lector = Lector;
})(typeof self !== "undefined" ? self : this);
