# Angie's Secret · sitio web

Catálogo de Angie's Secret, tienda de lencería y ropa en Domingo Santa María 3831, Renca, con pedidos por WhatsApp.

Sitio publicado: https://angiessecret.netlify.app

## Cómo se publica

Hay dos ramas, y cada una tiene su propia dirección:

| Rama | Dirección | Para qué | Créditos de Netlify |
|---|---|---|---|
| `prueba` | https://prueba--angiessecret.netlify.app | Revisar el lote antes de publicarlo, en el celular o el computador | 0 |
| `main` | https://angiessecret.netlify.app | El sitio que ven las clientas | 15 por publicación |

Cada lote sigue estos pasos:

1. Los cambios del lote se suben a `prueba`. Se pueden hacer todos los ajustes que hagan falta: no gastan créditos.
2. La dueña y quien coordina revisan la dirección de prueba (textos, fotos, pedido por WhatsApp, regla de marca).
3. Con el visto bueno, `prueba` se pasa a `main` una sola vez y el sitio real se actualiza en uno o dos minutos.

El plan gratis de Netlify da 300 créditos por período, del día 26 de un mes al 25 del siguiente. Por eso se publica por lotes: **máximo 2 veces al mes** (primera semana y mitad de mes), salvo correcciones urgentes.

La dirección de prueba es pública pero no se difunde. Le indica a Google que la página oficial es la del sitio real.

## Estructura

| Ruta | Qué es |
|---|---|
| `sitio/index.html` | Estructura de la página |
| `sitio/css/estilos.css` | Diseño |
| `sitio/js/datos.js` | **Lo que más se edita:** productos, feriados, fechas comerciales del aviso, ideas de regalo y tabla de tallas |
| `sitio/js/app.js` | Funcionamiento: catálogo, buscador, fichas, pedido, regalo, guía de tallas, preguntas frecuentes, aviso y decoración |
| `sitio/js/ayudante.js` | Ayudante virtual: responde con las preguntas frecuentes y el catálogo; si no entiende, pregunta a la IA (`/api/ayudante`); deriva a una persona (+56 9 4937 6311) |
| `sitio/js/medicion.js` | Medición anónima de uso (sin datos personales; se puede apagar desde el aviso de privacidad) |
| `sitio/terminos.html` | Términos y condiciones (compras, envíos, envoltorio, garantía, retracto, ventas por mayor, uso del sitio) |
| `sitio/panel.html`, `sitio/js/panel.js` | Panel privado de la familia: cómo se usa la página y estado de seguridad (pide clave) |
| `sitio/formularios.html` | Formularios internos "alerta" y "resumen" para que Netlify envíe avisos por correo (no se muestra) |
| `netlify/functions/` | Funciones del servidor: código de bienvenida, medición, panel, vigía de seguridad, estado y resumen semanal |
| `netlify/lib/` | Código compartido por las funciones |
| `package.json` | Le dice a Netlify que instale la librería de Netlify Blobs (donde se guardan códigos y eventos anónimos) |
| `herramientas/actualizar_resenas.py` | Agrega las reseñas de Google al Excel de reseñas de la tienda (no se publica) |
| `sitio/js/efectos.js` | Brillos al mover el mouse y al tocar |
| `sitio/img/`, `sitio/fichas/` | Fotos de productos, del local y afiches |
| `sitio/_headers` | Cabeceras de seguridad |
| `sitio/404.html` | Página de error |
| `sitio/privacidad.html` | Aviso de privacidad (versión 4: código, medición anónima, seguridad y ayudante con IA) y bases del descuento de bienvenida (10% o 15%) |
| `sitio/registro-listo.html` | Confirmación del registro cuando el navegador no usa JavaScript |
| `herramientas/actualizar_registros.py` | Pasa los registros nuevos del formulario al Excel de la tienda (no se publica) |
| `netlify.toml` | Le dice a Netlify que publique la carpeta `sitio` |

## Registro con descuento de bienvenida

- El formulario `registro` del sitio guarda cada registro en Netlify (Forms). No pide RUT ni datos de pago.
- Los registros se pasan al Excel `Registros 10% bienvenida - Angie's Secret.xlsx`, en la carpeta de la tienda del computador familiar, con `herramientas/actualizar_registros.py`. El programa no duplica filas (usa el ID del registro), no toca las columnas amarillas que completa la tienda y marca en Notas si un teléfono se repite.
- El Excel tiene datos personales: nunca se sube a este repositorio, que es público.
- Bases (versión 2): 10% si las prendas suman desde $15.000 y 15% desde $50.000, sin contar el envío; vale 1 mes desde el registro; registro hasta el 31 de enero de 2027; una vez por persona y número.
- Desde la versión 4.5 cada registro recibe un **código de bienvenida** (AS-XXXX-XXXX) que da `/api/bienvenida`. Va en el formulario (campo `codigo`), queda en el Excel (columna M) y aparece en el mensaje de WhatsApp del pedido. El pedido pide el descuento **si y solo si** en ese navegador hay un registro con código válido y sin usar; el servidor guarda solo el código, la fecha y si se usó (sin nombre ni teléfono).

## Medición, panel y seguridad (versión 4.5)

- **Medición anónima** (`/api/evento`): visitas, de dónde llegan, celular o computador, productos vistos y agregados, búsquedas (solo palabras, sin números ni correos), pedidos enviados, temas del ayudante, preguntas frecuentes abiertas y errores de la página. Cada navegador es un número al azar. Respeta Global Privacy Control y "Do Not Track", y se puede apagar en el aviso de privacidad. Se guarda en Netlify Blobs: los eventos de cada día se resumen y se borran; los resúmenes duran 24 meses.
- **Panel privado** (`/panel.html`): pide la clave guardada en Netlify como variable de entorno `CLAVE_PANEL` (Project configuration > Environment variables). La clave la crea la familia y no está en el repositorio.
- **Vigía de seguridad** (`/api/vigia`): recibe los avisos del navegador cuando la política de seguridad bloquea código (CSP con `report-uri`) y cuenta los intentos de robots en direcciones como `/wp-login.php` o `/.env`. Si pasa algo grave, envía el formulario `alerta`, que Netlify reenvía por correo.
- **Estado** (`/api/estado`, público y sin datos personales): huellas SHA-256 de los archivos publicados, cabeceras de seguridad y contadores del día. La tarea programada "Vigilancia diaria" compara esas huellas con el repositorio y avisa si no coinciden.
- **Resumen semanal** (`resumen-semanal`, lunes 7:50 en Chile): envía por correo el resumen de uso de la semana con el formulario `resumen` y borra lo que ya cumplió su plazo. Netlify solo ejecuta funciones programadas en el sitio publicado.
- Costo: las funciones gastan créditos de cómputo (10 por GB-hora) y de solicitudes (2 por cada 10.000). Con el tráfico de la tienda es muy poco, pero conviene mirarlo en Usage.

## Ayudante con inteligencia artificial (versión 4.6)

- El ayudante responde primero con reglas (gratis, en el navegador). Si no entiende la pregunta, o si la persona sigue conversando con la IA, llama a `netlify/functions/ayudante-ia.mjs` (`/api/ayudante`), que usa **Claude Haiku 5.5** con lo que dice `sitio/js/datos.js` (catálogo, preguntas frecuentes, horario, envoltorio, descuento) y reglas estrictas: solo temas de la tienda, sin precios ni stock inventados, sin datos personales, regla de la marca, siempre un siguiente paso.
- **Quién paga:** por defecto, el AI Gateway de Netlify, en créditos del plan (180 créditos por dólar; Haiku 5.5 cuesta USD 0,10 por millón de tokens de entrada y 0,50 de salida). Si se crea `ANTHROPIC_API_KEY` en Netlify > Environment variables, usa esa clave propia de Anthropic y su saldo.
- **Ahorro (versión gratis, decidido el 29 de octubre):** instrucciones compactas, sin pensamiento extendido, respuestas repetidas desde la memoria (3 días) y las reglas responden con `PRODUCTOS_TIENDA` sin gastar.
- **Topes:** `IA_TOPE_CREDITOS_MES` (20 por defecto, período del 26 al 25), `IA_TOPE_CREDITOS_DIA` (3), `IA_TOPE_MENSAJES_VISITANTE` (5 respuestas por persona al día, avisado al empezar; en la penúltima y la última deriva al +56 9 4937 6311), 8 preguntas por minuto por dirección, 300 caracteres por pregunta, 6 mensajes de historial, 1.500 tokens por respuesta (incluido lo que la IA piensa antes de responder). `IA_AYUDANTE=no` la apaga. Al llegar al tope se pausa sola, avisa por correo y el ayudante sigue con reglas.
- **Filtros de salida:** montos en pesos que no sean los tramos del descuento, enlaces, correos o teléfonos ajenos, y niños junto con lencería: se reemplazan por una respuesta segura.
- `/api/estado` muestra los créditos usados por la IA en el período (`ia`), y la vigilancia diaria avisa si se acerca al tope.

## Catálogo con fotos de cada modelo (versión 4.8)

- 151 productos nuevos (30 de octubre de 2026) con 155 de las fotos que entregó la familia (quedan 197 productos en total): sostenes y petos, calzones, colaless y pantaletas, fajas, ropa interior de hombre, camisetas, pantys, calzas y pantalones, calcetas y calcetines, pañuelos, pechera y, aparte en Niños, calcetas, ballerinas, artículos escolares, camisetas y ropa interior de niños. Cada uno tiene su nombre con el código del modelo y sus tallas, tal como vienen en la foto, para pedirlo exacto por WhatsApp.
- Las fotos están en `sitio/img/c-*.webp` (720 x 900, unos 26 KB cada una): se taparon los precios, se quitaron textos de otra marca y fotos con modelos, y se ven completas en la ficha (`modelo: true` en `js/datos.js`).
- El catálogo tiene secciones nuevas (sostenes, calzones, fajas, ropa interior de hombre, camisetas, calcetas) y un índice arriba para saltar a cada una. El aviso del derecho a retracto sale en las secciones de ropa interior.
- El ayudante con IA conoce estos modelos resumidos por tipo y sin códigos (para no alargar sus instrucciones ni gastar de más); sus botones abren la búsqueda de ese tipo en el catálogo, o el modelo si lo nombra exacto.
- Para sumar fotos nuevas: `python3 herramientas/preparar_fotos.py <carpeta> sitio/img`, revisar cada foto (sin precios, sin modelos, regla de la marca) y agregar el producto en `js/datos.js`.
- Ropa interior de niños: solo en la sección Niños; las etiquetas con fotos de niños se difuminaron y el envase con la foto de una niña se tapó. El buscador nunca mezcla prendas de adultos con las de niños y la IA solo la nombra si la piden, sin ropa interior de adultos en la misma respuesta.
- No se repitieron 4 fotos que eran la misma imagen ya publicada (dos con precio, una repetida y una captura de la página de otra tienda).

## Revisión legal (versión 4.9)

Lo que se ajustó en el sitio:

- Sin fotos con modelos ni fotos de otras tiendas (se retiraron 4 fotos; en la portada se difuminaron las modelos del banner). Caras de niñas en envases, difuminadas. Leyendas "Triunf" tapadas por su parecido con una marca registrada.
- Sin afirmaciones de salud: se retiraron 2 afiches ("reductor / celulitis" y "circulación / antibacterianas"); las fichas de calcetines para diabéticos, cobre y fajas dicen "Descripción según su fabricante. No es un producto médico". El ayudante con IA no promete efectos ni usa superlativos.
- Avisos de "foto referencial" en el catálogo y en cada ficha de modelo; las redes sociales correctas en los afiches (@angie.secret_ y Angie's Secret).
- Retracto según el reglamento de 2024: ropa interior y productos de higiene solo si se abrió el sello después de la entrega (sin "trajes de baño"); en la tienda, si se compra por catálogo sin ver la prenda, también hay retracto.
- Términos versión 2 (quién vende, mayores de 18, solo Chile, fotos referenciales, retiro de contenido a pedido del dueño, tribunal del domicilio del consumidor) y privacidad versión 5 (lo que guarda el navegador, base legal de cada uso, menores de edad, Ley 21.719).

## Tallas grandes, medición del sostén, encargos sin abono y "lo que piden y no hay" (versión 4.14, 6 de diciembre de 2026)

- **Aquí sí está tu talla** (sección `#tu-talla` y primer dato de la portada): sostenes hasta talla 52 y copa F, petos, calzones y colaless hasta 4XL y pijamas de mujer hasta la talla 60 (datos verificados en `PRODUCTOS`). Los atajos buscan en el catálogo. El buscador entiende "tallas grandes", "talla amplia" y "plus size": muestra solo prendas de adulto cuya ficha llega a copa DD/E/F, 3XL o más, o talla en número desde la 46 (las calcetas no cuentan). Nunca muestra ropa de niños.
- **Te tomamos la talla del sostén** (`#medicion`): sin costo, en la tienda. La clienta elige día (próximos 6 días de atención según el horario y los feriados de `datos.js`) y una franja de 3 horas, y se arma el mensaje de WhatsApp para pedir hora. La página no guarda nada.
- **Encargos sin abono** (`#encargo`): formulario con qué busca, talla, color, cantidad, para quién, para cuándo y nombre opcional; se envía como mensaje de WhatsApp. Sin abono ni pago por adelantado: si se consigue, la tienda avisa con el precio y la clienta decide. Las búsquedas sin resultado ofrecen "Encargarlo", que deja escrito lo buscado.
- **Lo que piden y no tenemos** (panel privado y resumen semanal por correo): ranking que junta encargos (3 puntos), productos que faltan anotados en la Caja (3), lo pedido por WhatsApp desde una búsqueda (2) y búsquedas sin resultado (1). Agrupa por prenda (`netlify/lib/demanda.mjs`) y muestra las tallas pedidas.
- Privacidad: a la medición anónima van solo la prenda y la talla del encargo; el nombre nunca. La página quita las palabras con mayúscula después de la primera y el servidor quita lo que sigue a "para" si no es una palabra común (mi, hija, regalo...). Búsquedas y pedidos por WhatsApp que aparecen una sola vez no se muestran. Aviso de privacidad actualizado (diciembre de 2026).
- Ayudante y preguntas frecuentes: "¿Tienen tallas grandes?", "¿Me pueden tomar la talla del sostén?" (nueva) y "Busco algo que no está en la página" actualizadas; la IA conoce las tallas grandes, la medición y los encargos.

## Buscador que vende (versión 4.10)

- Si lo tenemos, se muestra; si no, se ofrece conseguirlo: toda búsqueda termina con "¿No ves exactamente lo que buscas? Escríbenos... si no lo tenemos, lo buscamos con nuestros proveedores para conseguírtelo" y un botón de WhatsApp con lo buscado ya escrito. Si la tienda tiene la prenda sin foto (PRODUCTOS_TIENDA), lo dice.
- La búsqueda generaliza: "bóxer", "calzones", "calzoncillos", "camisetas", "calcetas" o "ropa interior" muestran las opciones de adultos y de niños, cada grupo en su sección (las de niños nunca intercaladas con las de adultos). Con palabras de lencería (sostén, colaless, encaje, fajas, bikini, conjunto...) no aparecen prendas de niños. "Niña/niño" busca solo en niños y "dama/hombre", solo en adultos.
- Con "Todos" en "¿Para quién?", la sección "Ropa interior de hombre" muestra también los bóxer y calzoncillos de niño, y "Camisetas y primeras capas" las camisetas de niños, al final y bajo el subtítulo "Para niños" (TAMBIEN_EN en js/app.js).
- Si se pide una talla ("sostén talla 46", "calza XL"), primero salen las prendas que la tienen según su ficha.
- Sin cantidades a la vista del cliente: las secciones, el resumen, la portada, el ayudante y la IA no dicen cuántas prendas hay.
- Lo que escribe la tienda (ayudante, IA, mensajes) sigue sin juntar ropa interior de adultos con niños: el ayudante muestra un solo grupo y ofrece "Ver todas las opciones" en el catálogo.

## Lote de noviembre (versión 4.13)

- Letra más grande: botón "A+" en la portada. Agranda el contenido y las ventanas (no la cabecera ni el asistente) y se recuerda en el navegador. En pantallas de 340 px o menos agranda menos, para que nada se salga.
- Avisos: el de Navidad suma "regalos para ella, para él y para el amigo secreto" con las 3 condiciones del envoltorio, y entre el 26 de diciembre y el 19 de enero hay un aviso de verano que lleva al catálogo.
- "Arma tu regalo": más ideas para él (bóxer, slip y calcetines).
- Pregunta frecuente nueva: horario del 24 y el 31 de diciembre (el asistente la usa).
- Buscador: "bermuda" y palabras como "fresco", "liviano" o "calor" encuentran la ropa de verano.
- En celulares de 360 px o menos, la cabecera y los botones largos ya no hacen mover la página hacia el lado.

## Caja de la tienda (aplicación interna)
- Dirección: `/caja/` (en prueba: https://prueba--angiessecret.netlify.app/caja/). No aparece en buscadores ni en el menú del sitio.
- Se instala en el celular desde el navegador ("Agregar a la pantalla de inicio" o "Instalar aplicación"); no necesita Play Store ni App Store.
- Sirve para anotar cada venta (prendas, cantidad, talla, precio con IVA, canal, medio de pago, descuento, envío, envoltorio y boleta), contar al cierre las personas que se fueron sin ser atendidas y los WhatsApp sin responder, ver el resumen del período (ventas distintas, total, boleta promedio, días con ventas anotadas) y cargar los precios de lista del catálogo.
- Versión 3 (30 de noviembre de 2026): se ve como app de celular, con barra de abajo (Inicio, Vender, Inventario, Resumen, Más), ícono del monograma AS y animaciones. Inicio muestra lo vendido hoy, la comparación con un día promedio de la semana, un gráfico de 7 días, avisos (reponer, stock negativo, ventas sin enviar, prendas sin precio) y el cierre del día.
- Inventario: stock por prenda y talla, mínimo para avisar, costo por unidad (promedio ponderado), margen, días de stock, prendas sin venta en 30 días y clasificación ABC por plata invertida. "Llegó mercadería" suma por talla; "Contar y corregir" deja el stock en lo contado y registra la diferencia. Cada venta descuenta sola el stock de las prendas registradas con su talla, y borrar una venta lo devuelve. Todo queda en Movimientos y se descarga en Excel. Si se corrige el stock en 15 unidades o más llega un correo de aviso.
- Notas (versión 3.1, 30 de noviembre de 2026): recordatorios con día de aviso, ideas de compra, productos que faltan (con prenda, talla y cantidad) y notas libres. Se marcan como hechas, se fijan arriba, se buscan y las ve toda la familia. Los recordatorios del día y la lista de compras aparecen en Inicio. La lista de compras se envía por WhatsApp (o se copia) y todas las notas se descargan en Excel. Sin internet, la nota queda en el celular y se envía sola. Se borran solos teléfonos, correos, enlaces y RUT; las notas borradas van a la papelera.
- Tallas con "/" o paréntesis (L/XL, Única (39 a 46)) ahora se guardan completas en ventas e inventario.
- Sincronía (versión 3.2, 30 de noviembre de 2026): con la app abierta, cada 45 segundos pregunta si algo cambió y se refresca sola si otra persona anotó una venta, una nota, un precio o un cambio de stock. Al volver a la app también revisa. Si se publicó una versión nueva (de la app o del catálogo de la página), se recarga sola cuando no hay una venta ni una nota a medio hacer.
- Los datos de la app son uno solo: la dirección de prueba y el sitio real guardan y leen lo mismo (las pruebas se hacen en el computador).
- Saludo con el nombre de quien la usa: se toma de la variable NOMBRE_SALUDO de Netlify o se cambia en Más > Nombre para el saludo. No está en el código público.
- Fiados (versión 3.4, 30 de noviembre de 2026): cuentas de clientas que se llevan ropa fiada. Se anota solo el nombre o un apodo (nunca teléfono, RUT ni dirección), cada deuda (cargo) y cada pago por partes (abono), con su saldo, desde cuándo debe y el último abono. Al vender, el medio de pago "Fiado" pide la clienta y lo que pagó en el momento, crea la deuda y descuenta el stock; si la venta se borra, la deuda también. Botones rápidos para abonar (todo, la mitad, $5.000...), mensaje de saldo para enviar por WhatsApp, aviso en Inicio de cuánto deben, filtro de cuentas con más de 30 días y Excel (descargarlo avisa por correo). Una cuenta solo se quita cuando queda en $0, y todo lo borrado va a la papelera.
- Versión 3.3 (30 de noviembre de 2026): el botón "atrás" del celular cierra la hoja abierta o vuelve a Inicio en vez de salir de la app; si ya se escribió algo en una hoja (por ejemplo, la cantidad de mercadería), tocar fuera, deslizarla o "atrás" no la cierran: avisan y solo la X sale sin guardar. Los botones − y + cuentan un solo toque (antes se sumaba uno por cada hoja abierta). Si la app falla o se cierra con un formulario a medio llenar, queda un registro técnico (sin datos de clientas) para encontrar la causa.
- Versión 3.5 (30 de noviembre de 2026), lo resuelto de la auditoría:
  - Dos celulares guardando a la vez ya no se pisan: inventario, fiados, notas, precios y ajustes se escriben solo si nadie los cambió desde que se leyeron (escritura condicional de Netlify Blobs con etag, `onlyIfMatch`/`onlyIfNew`) y si no, se vuelve a leer y se reintenta. Cada venta marca sus pasos (stock, fiado, día) para completar solo lo que falte si se reenvía. Probado con 20 ventas, 10 notas, 10 ventas fiadas y 6 abonos simultáneos y demora de red simulada: el stock y los saldos cuadran exacto (antes se perdían cambios).
  - Las ventas de cada día también quedan juntas en un documento (`dia/<ambiente>/<fecha>`): el resumen de un mes lee 30 documentos en vez de cada venta.
  - Respaldo: cada lunes de madrugada se guarda una copia en el servidor (`netlify/functions/respaldo-caja.mjs`, últimas 8), y la dueña descarga una copia completa en Más > Respaldo de los datos (avisa por correo). Inicio recuerda descargarla cada semana.
  - Reglas del fiado (Más): límite por clienta y plazo para pagar. Al vender fiado avisa si se pasa el límite (no bloquea) y Fiados marca las cuentas pasadas del plazo.
  - Clave opcional `CLAVE_AYUDANTE` (mínimo 10 caracteres, distinta de CLAVE_CAJA) para una ayudante: puede vender, anotar mercadería, notas y abonos, pero no borrar, corregir stock, cambiar precios o ajustes ni descargar.
  - Guía rápida (Más y la primera vez en Inicio). Fechas y horas sin segundos en Precios y Movimientos.
- Versión 3.6 (6 de diciembre de 2026):
  - **Cuadre de caja** (Inicio > Al cerrar el día, o Más): se anota con cuánto sencillo partió la caja, la plata que salió (gastos o retiros), el efectivo contado (con ayuda para contar billetes y monedas) y el total de débito de la máquina. La app lo compara con lo anotado: ventas en efectivo y débito (con envío) y abonos de fiados según su medio de pago. Muestra "Cuadra ✓", "Sobran" o "Faltan" por separado para efectivo y débito; en efectivo acepta hasta $10 por venta de diferencia por redondeo. Se guarda un cuadre por día (`cuadre/<ambiente>/<fecha>`), propone como sencillo inicial lo que se dejó el día anterior, y Resumen muestra los días cuadrados y la diferencia acumulada. Los abonos de fiados ahora guardan cómo se pagaron (efectivo, débito, transferencia, crédito u otro).
  - **Meta del día** (Más > Meta de ventas, solo la dueña): barra de avance en Inicio, aviso al cumplirla y meta del período en Resumen (meta × días de atención). Sugiere el promedio de los días con ventas anotadas de las últimas 4 semanas.
  - **Anotar con la voz**: micrófono en Vender ("dos calzones talla M con débito", "un pijama de polar talla 60 a 14.990") y en Notas. Usa el reconocimiento de voz del navegador (es-CL); nunca guarda nada sola: lo entendido queda en pantalla para revisar y cobrar.
  - **Código de barras**: botón en Vender y en Llegó mercadería. Lee la etiqueta con la cámara (BarcodeDetector, Chrome en Android) o se escribe a mano donde no se puede (iPhone, computadores). La primera vez se elige la prenda y la talla; después se reconoce sola (`codigos/<ambiente>`, Más > Códigos de barras). La cámara se apaga al leer o al cerrar y no guarda imágenes. `_headers` permite cámara y micrófono solo en /caja/.
  - **Calendario de temporadas** (Más, y aviso en Inicio cuando ya es tiempo de comprar): une las fechas comerciales de datos.js con las temporadas de la tienda (invierno, verano y Año Nuevo), con "comprar desde" (15 días antes de que la página empiece a avisar), qué preparar, un botón para pasarlo a la lista de compras y las ventas de esas fechas el año anterior.
- Versión 3.8 (7 de diciembre de 2026): para llevar un orden, sin uso obligatorio.
  - **Más agrupado** en Todos los días, Clientas, Ordenar la tienda, Ideas, Herramientas y Ajustes y ayuda.
  - **Clientas (CRM):** nombre o apodo, tallas, gustos, quién la recomendó, etiquetas, nota y encargos con estado (pedido → llegó → avisada → se lo llevó, o no se consiguió). Historial de compras de 180 días desde las ventas con su nombre ("¿Quién compró?" opcional en Vender; en un fiado se toma el nombre del fiado y la clienta se crea sola). Inicio avisa cuando llegó un encargo. Nunca teléfonos, RUT, correos ni direcciones; solo la dueña borra (papelera). Documento `clientas/<ambiente>`. Los encargos pendientes entran al ranking "Lo que piden y no tenemos" de la página.
  - **Ordenar la tienda (ERP, solo la dueña):** proveedores (nombre de la empresa, qué vende, días para pagar, días de entrega y descuento por pronto pago, con el cálculo de si conviene), compras (lo que falta pagar y vencidas, fecha de pago sugerida por los días de crédito), gastos del mes por tipo (fijos o no, copiar los fijos del mes anterior) y "¿Cuánto gano?": ventas (con los cierres) − costo de lo vendido (margen promedio que anota la dueña o que sale del inventario) − gastos = ganancia estimada, y punto de equilibrio de los gastos fijos. Documentos `proveedores/`, `compras/`, `gastos/`; `margen_promedio` en ajustes.
  - **Innovación:** ideas 6, 10, 11, 13 y 15 de las 20 del 6 de diciembre (vale de regalo y ticket de cambio, rincón de oportunidades, trae a una amiga, videos cortos, trae tu sostén viejo), en tarjetas grandes con qué es, por qué sirve, 3 pasos y un "ojo"; botón Escuchar (lee en voz alta con la voz del celular) y estado: quiero probarla, la estoy probando, ya la hice, ahora no, más una nota. Documento `innovacion/`.
  - Respaldo con todo lo nuevo; aviso de privacidad del sitio y "Seguridad y privacidad" de la app actualizados.
- Versión 3.12 (7 de diciembre de 2026): **Salud de los datos** (Más › Herramientas, aviso en Inicio solo si hay algo importante, y Háblame: "¿qué datos faltan?"). Revisa los últimos 30 días y dice qué falta o está raro, cuántos son, por qué importa, ejemplos y un botón para ir a corregirlo. Nunca cambia ni borra nada.
  - **Servidor** (`accion=salud`, función `revisarSalud`): ventas a $0, vendidas bajo su costo o que parecen repetidas (mismo detalle y total en menos de 2 minutos); cierres menores que lo anotado; stock negativo, precio menor que el costo, prendas sin costo, margen bajo 25% y sin stock mínimo; fiados con saldo negativo, sin nombre, repetidos, cerca de 1 año o con más de 1 año (art. 2522); encargos llegados sin avisar (7 días) o pedidos hace más de 30 días; clientas repetidas; teléfonos, RUT o correos escritos en nombres o notas (se muestran tapados). Solo para la dueña: falta de margen, gastos del mes, compras vencidas o sin fecha de pago y proveedores sin días de entrega.
  - **Celular** (con el catálogo y los feriados): días de atención sin cierre ni ventas (últimas 2 semanas, sin domingos ni feriados cerrados; si no hay nada en 30 días lo dice así, porque un vacío no es cero), ventas sin talla de prendas que tienen tallas, catálogo sin precio, códigos de barras de prendas que ya no están o sin talla, ventas sin enviar y respaldo atrasado.
  - **Porcentaje de datos completos:** promedio simple de 4 o 5 barras (días con registro, catálogo con precio, inventario con costo, ventas con talla y, para la dueña, margen y gastos del mes); una barra sin datos para medirse no cuenta. Se guarda 30 minutos en el celular para no recargar en cada toque.
- Versión 3.11 (7 de diciembre de 2026): **Inicio más simple (curaduría).** Arriba quedan solo 3 accesos: Escanear y vender, Cierre del día y Fiados; debajo, una línea dice que lo demás está en Más. Nueva venta sigue en la pestaña Vender; Llegó mercadería en Inventario y ahora también en Más (Todos los días); Notas, Clientas, Innovación y ¿Cuánto gano? siguen en Más. El número de notas pendientes se muestra en la pestaña Más. "Lo nuevo" y la Guía rápida lo explican.
- Versión 3.10 (7 de diciembre de 2026):
  - **Escanear prenda:** botón grande "Escanear prenda" en Vender (además del ícono junto al buscador), acceso "Escanear y vender" en Inicio, y Háblame ("escanear"). Abre la cámara; al leer el código de barras de la etiqueta, la prenda se suma sola a la venta y la cámara queda lista para la siguiente, con el conteo y "Listo, ir a cobrar". La misma prenda y talla sube la cantidad en vez de repetir la línea; una etiqueta que sigue frente a la cámara no se cuenta de nuevo hasta que sale de la imagen.
  - **Lector propio** (`sitio/caja/lector.js`, sin bibliotecas externas ni envío de imágenes): cuando el navegador no trae lector incorporado (iPhone, Windows, algunos Android) lee EAN-13, UPC-A, EAN-8 y Code 128 desde la cámara (pide 1280×720). Para no aceptar lecturas al azar exige el mismo número en 2 cuadros seguidos (3 si es EAN-8) y valida dígito de control, guardas y márgenes. Con lector incorporado (Chrome en Android) se usa ese.
  - **Código nuevo:** la primera vez se elige la prenda y la talla; la app sugiere la prenda de un código ya guardado muy parecido (mismo modelo, otra talla) o la del catálogo cuyo número de modelo aparece en el código.
  - Guía rápida y "Lo nuevo" con el paso a paso de vender escaneando.
- Versión 3.9 (7 de diciembre de 2026):
  - **Háblame:** botón grande en Inicio y micrófono arriba en todas las pantallas. Se dice lo que se quiere ("¿quién me debe?", "llegó ropa", "las ideas", "¿cuánto gano?", "cerré con 10 mil") y la app lleva sola a esa parte y contesta en voz alta. Si no está segura, muestra sus mejores suposiciones y todas las partes de la app como botones grandes: nunca queda en "no entendí".
  - **Entender montos dictados** (`sitio/caja/entender.js`, sin conexión a internet): cifras ("10.000", "10,000", "10 000"), palabras ("ciento veinte mil quinientos"), chilenismos ("10 lucas", "diez con quinientos", "un palo y medio", "medio palo", "quina", "gamba"), errores del dictado que suenan igual ("dies mil", "kinse mil", "serré") y, en el cierre, "cerré con 10" se toma como 10 lucas (avisándolo). El cierre dictado separa medios de pago ("45 lucas: 30 en efectivo y 15 con tarjeta") y número de ventas. Se revisan hasta 5 versiones de lo que escuchó el celular y se usa la que mejor se entiende. Nada se guarda sin tocar "Guardar".
  - Innovación, Clientas y ¿Cuánto gano? también como accesos en Inicio, y aviso "Lo nuevo" con dónde está cada cosa.
  - Arreglo: en la 3.8 el nombre `CATEGORIAS` (tipos de gasto) tapaba las categorías del catálogo de datos.js y el buscador de Vender quedaba vacío; ahora se llama `CATEGORIAS_GASTO`. El buscador también entiende plurales ("calzones", "sostenes").
- Versión 3.7 (6 de diciembre de 2026):
  - **Cierre rápido del día** (acceso "Cierre del día" en Inicio, "Al cerrar el día" y Más): la dueña anota con cuánto cerró el día en un solo número (también dictándolo) y, si quiere, separado por efectivo, débito, transferencia, crédito, fiado u otro (el total es la suma), cuántas ventas fueron y una nota. Se guarda en `cierre/<ambiente>/<fecha>` (hasta 7 días atrás; si se guarda de nuevo queda el último; solo la dueña lo borra, va a la papelera).
  - Ese total es la venta del día en Inicio ("Según tu cierre"), la meta, el gráfico de la semana, el Resumen (venta por día, total, boleta promedio, días con venta y "Por medio de pago" en pesos), el calendario y el respaldo. Anotar prenda por prenda sigue sirviendo para el inventario, las prendas vendidas y lo más vendido; Resumen lo aclara. Si el total es menor que lo anotado prenda por prenda, la app avisa (no bloquea).
  - El cuadre de caja pasa a ser opcional: si el cierre está separado por medio de pago, compara el efectivo y el débito contra el cierre; si está en un solo total, ofrece separarlo.
  - Aviso en Inicio desde las 19:00 en días de atención si todavía no se anota el cierre. La descarga de ventas incluye una planilla de cierres.
- Si no hay internet, la venta queda guardada en el celular y se envía sola al volver la conexión.
- Descarga dos planillas para la base de datos de la tienda: ventas (una fila por venta) y detalle (una fila por prenda, con precio_unitario sin descuento; el descuento va una sola vez en la venta).
- Los datos se guardan en Netlify Blobs (función `netlify/functions/caja.mjs`), con los datos unificados entre el sitio real y la dirección de prueba. De las clientas solo guarda el nombre o apodo que se anota en Fiados (nunca teléfonos, RUT ni direcciones).
- Pide la clave `CLAVE_CAJA` (o, si no existe, `CLAVE_PANEL`), que la familia crea en Netlify > Project configuration > Environment variables. La clave no está en el código.
- Seguridad: la clave se escribe una vez por equipo y se cambia por una sesión firmada de 30 días (el celular no guarda la clave); bloqueo por intentos fallidos; aviso por correo cuando entra un equipo nuevo, cuando hay intentos fallidos, cuando se descargan las ventas o se borran muchas; las ventas borradas van a una papelera y cada cambio queda registrado. Para cerrar todas las sesiones, cambia CLAVE_CAJA en Netlify y vuelve a publicar.

## Reglas de la marca

- Nunca juntar lencería o ropa interior con niños en un mismo texto o imagen. Excepción decidida el 30 de octubre de 2026: la búsqueda y las secciones de ropa interior de hombre y de camisetas muestran también las prendas de niños, siempre en su propio bloque y nunca con lencería.
- Solo fotos propias del local o de los productos; sin logos ni personajes de otras marcas, sin modelos y sin fotos de otras tiendas.
- Sin promesas de salud ni superlativos: lo de diabéticos, cobre o fajas se dice como "según su fabricante".
- Nada que recuerde a Victoria's Secret.

## Historial de versiones

Cada versión es un cambio con su nombre en el historial ("Versión 2" a "Versión 4.13"), así que se puede volver atrás si algo falla. En Netlify, la pestaña Deploys también permite volver a una publicación anterior con un clic, sin gastar créditos.
