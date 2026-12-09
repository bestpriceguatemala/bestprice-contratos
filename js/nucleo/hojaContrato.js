// La hoja del contrato sobre el papel PREIMPRESO (§8 del diseño): dónde cae cada dato en la carta, en milímetros,
// y cómo se corre toda la hoja de una vez para que calce con el papel de cada impresora.
//
// El sistema imprime SOLO los datos. El papel ya trae sus líneas, su membrete y sus casillas; lo que aquí se dibuja
// son los valores, en las posiciones que hoy usa la hoja «IMP. CONTRATO» del Excel del dueño. Esas posiciones no se
// inventaron ni se calcularon a ojo desde el archivo: se MIDIERON con el propio Excel (ver
// analisis/imp-contrato/medir_cuadricula.py) porque el archivo guarda los anchos en «caracteres» y las alturas en
// puntos, y Excel los vuelve a redondear al imprimir (cada fila imprime una unidad menos de lo que dice el archivo,
// cada columna es un número entero de unidades). Un cálculo desde el archivo se desvía un par de milímetros; la
// medición no.
//
// Este archivo es PURO (sin DOM, sin reloj, sin almacenamiento propio) para poder probar cada cuenta sola:
//   1. La cuadrícula de Excel (ANCHOS, ALTOS) y `cajaDeRango`, que dice dónde cae un rango de celdas.
//   2. `CAMPOS`: cada dato que el papel espera, con su celda, su fuente, su alineación y de dónde sale en el sistema.
//   3. La CALIBRACIÓN: un corrimiento (dx, dy) y un tamaño (escala) que se aplican a TODA la hoja juntos, una sola
//      vez. Ningún campo tiene su propio ajuste: si un campo no calza y los demás sí, el problema es la tabla, no
//      la impresora, y se arregla en la tabla.

/**
 * Los dos papeles en que puede armarse la hoja, en milímetros. El ancho es el mismo (8.5 pulgadas): lo que cambia es el alto de
 * la página, y con él lo que se sale de ella. **Oficio** es 8.5 × 13 pulgadas (21.6 × 33 cm); en el diálogo de imprimir puede
 * llamarse «Oficio» o «Folio», y NO es «Legal», que mide 14 pulgadas. Cuál usa él se escoge al calibrar y se guarda por impresora
 * junto al corrimiento y la escala; mientras no se escoja, la carta.
 */
export const PAPELES = Object.freeze({
  carta: Object.freeze({ clave: 'carta', nombre: 'Carta', de: 'de la carta', anchoMm: 215.9, altoMm: 279.4 }),
  oficio: Object.freeze({ clave: 'oficio', nombre: 'Oficio', de: 'del oficio', anchoMm: 215.9, altoMm: 330.2 }),
});

/**
 * El papel de una impresora que nadie ha calibrado, o cuya calibración no dice cuál.
 *
 * **OFICIO**, contestado por el dueño el 4 de diciembre de 2026: «El contrato es oficio». Hasta ese día decía `carta`
 * como suposición, y con ella la hoja se armaba de 279.4 mm de alto cuando su formulario mide 330.2: el navegador
 * imprimía una página más corta que el papel y todo quedaba empujado contra el borde de arriba.
 */
export const PAPEL_POR_OMISION = 'oficio';

/** La carta: lo que usan los cálculos de ancho (que no cambian entre los dos papeles). */
export const PAPEL = PAPELES.carta;

/** El papel de una calibración (`cal.papel`), o el de por omisión si no trae uno que se conozca. */
export const papelDe = (cal) => (cal && typeof cal.papel === 'string' && Object.hasOwn(PAPELES, cal.papel)
  ? PAPELES[cal.papel]
  : PAPELES[PAPEL_POR_OMISION]);

/**
 * Excel imprime esta hoja al 89 % («Ajustar a: 89 %» en su configuración de página), y una unidad de pantalla
 * son 0.89 puntos en el papel. 25.4 / 72 pasa puntos a milímetros.
 */
export const ESCALA_EXCEL = 0.89;

/**
 * **Las dos unidades de Excel, que NO son la misma.** El archivo guarda el ancho de cada columna en PÍXELES de
 * pantalla (96 por pulgada) y el alto de cada fila en PUNTOS (72 por pulgada). `ANCHOS` y `ALTOS` salen de ahí,
 * y hasta el 7 de diciembre de 2026 los dos se convertían con la regla de los puntos.
 *
 * Eso hacía la hoja un tercio más ancha de lo que es: 250 mm en vez de 187. Como 250 no cabe en un papel de
 * 215.9, se la achicaba al 77 % y después al 79.5 % «para que cupiera», y de paso se achicaba a lo alto, que
 * nunca sobró. Todo lo que él reportó —«más pequeña», «todo muy arriba», «cae en los cuadros que no son»— sale
 * de aquí. Lo dijo él, con el papel en la mano: «la hoja nunca cambió de tamaño».
 *
 * Con cada unidad en su regla, la hoja mide 187.7 × 235.2 mm al tamaño que Excel imprime, y cabe entera.
 */
export const MM_POR_UNIDAD = (ESCALA_EXCEL * 25.4) / 96;

/**
 * Cuántas veces vale una unidad de FILA lo que vale una de COLUMNA: 96/72, la razón entre los píxeles en que
 * Excel guarda los anchos y los puntos en que guarda los altos (ver MM_POR_UNIDAD). No es un ajuste ni una
 * medición: es una conversión de unidades, y por eso es un número exacto.
 *
 * El 4 de diciembre de 2026 esto decía 1.1647, ajustado a ojo contra una foto de un contrato impreso. Era la
 * sombra de este mismo problema, vista desde el lado equivocado: en vez de arreglar el ancho, se estiraba el
 * alto hasta que la proporción se pareciera.
 */
export const ESTIRADO_DE_FILAS = 96 / 72;

/** Los milímetros de UNA unidad de fila: los altos vienen en puntos, no en píxeles (ver MM_POR_UNIDAD). */
export const MM_POR_UNIDAD_FILA = (ESCALA_EXCEL * 25.4) / 72;

/**
 * Dónde cae la esquina de arriba a la izquierda de la hoja (borde de A1) en la carta, MEDIDO en el PDF de Excel. Los
 * márgenes guardados en el archivo son 18.0 y 19.0 mm; Excel deja la línea del borde en 17.90 y 18.52.
 */
export const ORIGEN_MM = { x: 17.9, y: 18.52 };

/** El margen derecho que él le puso a la hoja en Excel (0.1969 pulgadas = 5 mm): hasta ahí llega lo que se imprime. */
const MARGEN_DERECHO_DE_EXCEL_MM = 5;

// ---------- La cuadrícula de Excel, en unidades de pantalla ----------
// De arriba a la izquierda, tal como Excel las imprime. Columna M y filas 18, 52, 54 y 55 están ocultas en el archivo
// (valen 0). Medidas en analisis/imp-contrato/cuadricula.json; esta es la copia que usa el sistema.
export const ANCHOS = {
  A: 33, B: 26, C: 26, D: 26, E: 26, F: 26, G: 26, H: 26, I: 26, J: 26, K: 99, L: 20, M: 0, N: 21, O: 20, P: 26, Q: 41, R: 10, S: 26, T: 26, U: 26, V: 20, W: 26, X: 38, Y: 56, Z: 75,
};
export const ALTOS = {
  1: 12, 2: 15, 3: 16, 4: 17, 5: 15, 6: 12, 7: 11, 8: 12, 9: 23, 10: 14, 11: 9, 12: 9, 13: 13, 14: 28, 15: 19, 16: 5, 17: 18, 18: 0, 19: 27, 20: 7, 21: 21, 22: 17, 23: 7, 24: 16, 25: 8, 26: 8, 27: 32, 28: 27, 29: 17, 30: 8, 31: 15, 32: 10, 33: 12, 34: 9, 35: 15, 36: 12, 37: 17, 38: 12, 39: 9, 40: 22, 41: 12, 42: 4, 43: 6, 44: 9, 45: 14, 46: 14, 47: 15, 48: 15, 49: 8, 50: 7, 51: 7, 52: 0, 53: 3, 54: 0, 55: 0, 56: 8, 57: 5, 58: 20, 59: 14, 60: 12,
};

const LETRAS = Object.keys(ANCHOS);

/** Unidades desde el borde izquierdo de A hasta el borde izquierdo de una columna. */
function izquierdaDe(letra) {
  const i = LETRAS.indexOf(letra);
  if (i < 0) throw new Error(`Columna desconocida: ${letra}`);
  return LETRAS.slice(0, i).reduce((s, l) => s + ANCHOS[l], 0);
}

/** Unidades desde el borde de arriba de la fila 1 hasta el borde de arriba de una fila. */
function arribaDe(fila) {
  if (!Number.isInteger(fila) || fila < 1 || fila > 60) throw new Error(`Fila desconocida: ${fila}`);
  let s = 0;
  for (let f = 1; f < fila; f++) s += ALTOS[f];
  return s;
}

/** Lo que mide la hoja entera (A1:Z60) en unidades de pantalla. */
export const HOJA_UNIDADES = {
  ancho: LETRAS.reduce((s, l) => s + ANCHOS[l], 0),
  alto: Object.values(ALTOS).reduce((s, h) => s + h, 0),
};

/** Lo que mide la hoja entera en milímetros, al tamaño que Excel la imprime. */
export const HOJA_MM = {
  ancho: HOJA_UNIDADES.ancho * MM_POR_UNIDAD,
  alto: HOJA_UNIDADES.alto * MM_POR_UNIDAD_FILA,
};

const redondear = (n) => Math.round(n * 100) / 100;

/**
 * Dónde cae un rango de celdas ('N4:Q5', o una sola, 'A8'), en milímetros desde la esquina de arriba a la izquierda
 * de la hoja (A1), al tamaño que imprime Excel. Lanza si el rango no es de la hoja: una celda que no existe no se
 * puede ubicar, y adivinar su lugar pondría un dato donde no va.
 */
export function cajaDeRango(rango) {
  const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(String(rango || ''));
  if (!m) throw new Error(`Rango de celdas inválido: «${rango}».`);
  const [, c1, f1, c2 = m[1], f2 = m[2]] = m;
  const fila1 = Number(f1);
  const fila2 = Number(f2);
  const x0 = izquierdaDe(c1);
  const x1 = izquierdaDe(c2) + ANCHOS[c2];
  const y0 = arribaDe(fila1);
  const y1 = arribaDe(fila2) + ALTOS[fila2];
  if (x1 <= x0 || y1 <= y0) throw new Error(`El rango ${rango} está vacío o al revés.`);
  return {
    x: redondear(x0 * MM_POR_UNIDAD),
    y: redondear(y0 * MM_POR_UNIDAD_FILA),
    ancho: redondear((x1 - x0) * MM_POR_UNIDAD),
    alto: redondear((y1 - y0) * MM_POR_UNIDAD_FILA),
  };
}

/**
 * La caja de un campo en la hoja: la de su rango, más su `corrimiento` si lo trae.
 *
 * El `corrimiento` existe porque el diseño ya lo anticipaba: «si un campo no calza y los demás sí, el problema
 * es la tabla, no la impresora, y se arregla en la tabla». La calibración mueve la hoja ENTERA y no sirve para
 * un campo suelto: moverla por uno rompería los demás.
 *
 * Solo lo lleva lo que él señaló en el papel impreso, campo por campo, y cada uno trae anotado quién lo pidió y
 * cuándo. No es para afinar a ojo: si media hoja necesita corrimiento, lo que está mal es la calibración.
 */
export function cajaDelCampo(campo) {
  const caja = cajaDeRango(campo.rango);
  const c = campo.corrimiento;
  if (!c) return caja;
  return { ...caja, x: redondear(caja.x + (c.x ?? 0)), y: redondear(caja.y + (c.y ?? 0)) };
}

// ---------- Los campos que el papel espera ----------
//
// Cada uno trae:
//   id         el nombre con que lo llama el código (y la hoja de prueba).
//   etiqueta   cómo se dice en español.
//   rango      el rango de celdas combinadas de «IMP. CONTRATO» donde Excel lo imprime.
//   excel      de qué celda de «INGRESO DE DATOS» lo toma Excel (o «(texto fijo)»).
//   fuente     'arial' o 'narrow' (Arial Narrow); `pt` el tamaño en la hoja de Excel (se imprime a 89 %).
//   alinea / valinea   cómo se acomoda dentro de su casilla ('general' = a la izquierda si es texto).
//   ajusta     si el texto baja de renglón en vez de seguir derecho.
//   tipo       cómo se escribe el valor: 'texto', 'dinero' (con la Q, salvo `sinQ`), 'entero', 'fechaCorta'
//              (20-08-26), 'fechaLarga' (20         08         2026, con los espacios de las casillas del papel),
//              'fechaDoc' (20  08    26), 'tarjeta' y 'cbc' (ADR-001), 'etiqueta' (texto fijo).
//   imprime    false = NO se imprime. Hoy ninguno: el único que lo tuvo, `combustibleSalida`, se apagó el 14 de octubre de 2026 por un
//              malentendido y se volvió a encender el 16 de noviembre (ver su nota). El interruptor se queda en la tabla por si algún día hace falta.
//   blancaEnExcel   Excel lo imprime en letra BLANCA (no se veía). Se imprime por decisión del dueño; ver la nota.
//   contable   el monto se dibuja como en el formato contable de Excel: la «Q» pegada al borde izquierdo de la casilla y el número al derecho,
//              con un hueco en medio (seis casillas: horas tardías, seguros de terceros, LDW y menores, varios y combustible). Los demás montos
//              (`"Q"#,##0.00` y `[$Q-100A]#,##0.00` en Excel) van con la «Q» pegada al número, en la alineación de su celda.
//   sinQ       la casilla NO lleva la Q delante del monto. Hoy NINGUNA lo lleva: hasta el 16 de noviembre de 2026 lo llevaban LDW, PAI y el deducible
//              de abajo, y el dueño pidió que todo monto lleve la Q («A todo lo que sea dinero ponle la Q.»). El mecanismo se queda por si cambia de
//              papelería; cada nota cuenta cómo estaba antes.
//   papelTraeLaQ  el FORMULARIO preimpreso ya trae una «Q.» junto a esa casilla («LDW Q.», «PAI Q.»: foto de su hoja en blanco, 15 de octubre de 2026).
//              Es un dato del papel, no una instrucción: el sistema imprime la Q de todos modos (16 de noviembre de 2026) y la hoja de prueba marca
//              estas casillas con una muestra «Q150.00» para que se vea, al ponerla sobre su formulario, lo que va a leerse.
//   tecleado   viene del teclado al imprimir y no se guarda (a quién se factura, el CBC): en blanco hasta que se teclea.
//   derivada   su posición NO sale de una medición: se derivó de otra casilla (ver la nota). Hoy es una sola, la autorización de la tarjeta 1.
//              La hoja de prueba la dibuja con raya de trazos porque es la que hay que mirar con más atención contra el papel.
//   de         de dónde sale en el sistema (nombres de §7b), o null si el sistema no tiene ese dato.
//   nota       lo que hay que saber de él.
//
// El orden es el del papel: arriba abajo, izquierda a derecha por bloques.
export const CAMPOS = [
  { id: 'codigoCliente', etiqueta: 'Código del cliente', rango: 'J5:K5', excel: 'C3', fuente: 'arial', pt: 12, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: null, nota: 'Decisión del 14 de octubre de 2026: se queda vacío. En Excel es el número de fila de su hoja CLIENTES, una referencia a un archivo que este sistema reemplaza; imprimir ahí cualquier otro número sería inventar un dato que no significa nada en un papel firmado.' },
  { id: 'tarjeta1Numero', etiqueta: 'Tarjeta 1: número', rango: 'D6:L7', excel: 'C6', fuente: 'narrow', pt: 12, alinea: 'center', valinea: 'bottom', ajusta: true, tipo: 'tarjeta', de: 'lo teclea en la pantalla de imprimir (ADR-001); en una reimpresión, `tarjetas[0].ultimos4` enmascarado' },
  { id: 'tarjeta1Vence', etiqueta: 'Tarjeta 1: vence', rango: 'C8:D8', excel: 'C7', fuente: 'narrow', pt: 12, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: '`tarjetas[0].vencimiento`' },
  { id: 'tarjeta1Cbc', etiqueta: 'Tarjeta 1: CBC', rango: 'H8:I8', excel: 'C9', fuente: 'narrow', pt: 14, alinea: 'center', valinea: 'center', tipo: 'cbc', tecleado: true, de: 'lo teclea en la pantalla de imprimir (ADR-001); nunca se guarda' },
  { id: 'tarjeta1Banco', etiqueta: 'Tarjeta 1: banco emisor', rango: 'D9:L9', excel: 'C10', fuente: 'narrow', pt: 12, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: '`tarjetas[0].banco`' },
  { id: 'tarjeta2Numero', etiqueta: 'Tarjeta 2: número', rango: 'A10:M10', excel: 'C11', fuente: 'arial', pt: 11, alinea: 'center', valinea: 'center', tipo: 'tarjeta', de: 'igual que la 1, con `tarjetas[1]`' },
  { id: 'tarjeta2Vence', etiqueta: 'Tarjeta 2: vence', rango: 'C11:D11', excel: 'C12', fuente: 'arial', pt: 11, alinea: 'center', valinea: 'center', tipo: 'texto', de: '`tarjetas[1].vencimiento`' },
  { id: 'tarjeta2Cbc', etiqueta: 'Tarjeta 2: CBC', rango: 'H11:I11', excel: 'C14', fuente: 'arial', pt: 11, alinea: 'center', valinea: 'center', tipo: 'cbc', tecleado: true, de: 'igual que el de la 1' },
  { id: 'etiquetaAcepto', etiqueta: 'Texto fijo: ACEPTO LOS CARGOS A MI TARJETA NUMERO', rango: 'A4:L4', excel: '(texto fijo)', fuente: 'arial', pt: 8, alinea: 'left', valinea: 'bottom', tipo: 'etiqueta', texto: 'ACEPTO LOS CARGOS A MI TARJETA NUMERO', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'etiquetaCodigo', etiqueta: 'Texto fijo: CODIGO', rango: 'H5:I5', excel: '(texto fijo)', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'etiqueta', texto: 'CODIGO', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'etiquetaTarjeta1', etiqueta: 'Texto fijo: TARJETA 1 No:', rango: 'A6:C7', excel: '(texto fijo)', fuente: 'narrow', pt: 8, alinea: 'center', valinea: 'center', tipo: 'etiqueta', texto: 'TARJETA 1  No:', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'etiquetaExpira1', etiqueta: 'Texto fijo: EXPIRA:', rango: 'A8', excel: '(texto fijo)', fuente: 'narrow', pt: 11, alinea: 'general', valinea: 'bottom', tipo: 'etiqueta', texto: 'EXPIRA:', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'etiquetaCbc1', etiqueta: 'Texto fijo: CODIGO CBC', rango: 'E8:G8', excel: '(texto fijo)', fuente: 'narrow', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'etiqueta', texto: 'CODIGO CBC', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'etiquetaBanco', etiqueta: 'Texto fijo: BANCO EMISOR', rango: 'A9:C9', excel: '(texto fijo)', fuente: 'narrow', pt: 9, alinea: 'center', valinea: 'bottom', tipo: 'etiqueta', texto: 'BANCO EMISOR', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'etiquetaExpira2', etiqueta: 'Texto fijo: EXPIRA: (tarjeta 2)', rango: 'A11', excel: '(texto fijo)', fuente: 'arial', pt: 11, alinea: 'general', valinea: 'center', tipo: 'etiqueta', texto: 'EXPIRA:', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'etiquetaCbc2', etiqueta: 'Texto fijo: CODIGO CBC (tarjeta 2)', rango: 'E11:G11', excel: '(texto fijo)', fuente: 'arial', pt: 11, alinea: 'center', valinea: 'center', tipo: 'etiqueta', texto: 'CODIGO CBC', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'carroTipo', corrimiento: { y: -3 }, etiqueta: 'Tipo de vehículo', rango: 'N4:Q5', excel: 'C19', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'texto', de: 'carro de la flota: `tipo`; ajeno: `carroAjeno.tipo`', nota: 'CORRIMIENTO 3 mm hacia arriba: «mueve para arriba… TIPO DE VEHICULO» (9 de diciembre de 2026). En ese mismo mensaje dejó fuera a propósito las placas, el modelo y el color: «PLACA DEJALA COMO ESTA. NO SE MUEVE. MODELO TAMPOCO LO TOQUES».' },
  { id: 'carroMarcaLinea', corrimiento: { y: -3 }, etiqueta: 'Marca y línea', rango: 'N6:Q7', excel: 'C21', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', de: '`carroDescripcion` (propio: marca y línea); ajeno: `carroAjeno.marca`', nota: 'CORRIMIENTO 3 mm hacia arriba: «mueve para arriba… MARCA» (9 de diciembre de 2026).' },
  { id: 'carroPlacas', etiqueta: 'Placas', rango: 'N8:Q9', excel: 'C20', fuente: 'arial', pt: 12, alinea: 'center', valinea: 'top', tipo: 'texto', de: '`carroPlacas`' },
  { id: 'carroColor', etiqueta: 'Color', rango: 'N10:Q10', excel: 'C22', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'top', tipo: 'texto', de: 'flota: `color`; ajeno: `carroAjeno.color`' },
  { id: 'carroModelo', etiqueta: 'Modelo', rango: 'N11:Q12', excel: 'C23', fuente: 'arial', pt: 12, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: 'flota: `modelo`; ajeno: `carroAjeno.modelo`' },
  { id: 'kmSalida', corrimiento: { y: -3 }, etiqueta: 'Kilometraje de salida', rango: 'O14:Q15', excel: 'C27', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'entero', blancaEnExcel: true, de: '`kmSalida`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.) CORRIMIENTO 3 mm hacia arriba: «SALIO (DONDE VAN LOS KILOMETROS) SUBELA» (9 de diciembre de 2026).' },
  { id: 'combustibleSalida', etiqueta: 'Combustible de salida', rango: 'N23:O25', excel: 'C28', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'texto', de: '`combustibleSalida`', nota: 'Corrección del 16 de noviembre de 2026: ESTE CAMPO SÍ SE IMPRIME. El 14 de octubre de 2026 se le preguntó cómo debía salir el nivel del tanque en el papel (su Excel imprime «FULL» y el sistema guardaba «Lleno, 3/4, 1/2, 1/4, Vacío») y contestó «Yo lo escribo mejor». Se entendió «déjalo fuera del papel, lo escribo a mano» y el campo quedó con `imprime: false`. Era un malentendido: hablaba del FORMULARIO, no del papel. Lo dijo el 16 de noviembre: «El combustible de salida sí lo tienes que imprimir. Lo que yo quería era escribirlo en vez de que me desgloses en esa pestaña de opciones que me diste.» Por eso en «Sacar carro» ya no es una lista de opciones sino una casilla donde él escribe lo que quiera («FULL», «3/4», «Lleno»), y el papel imprime tal cual lo escrito, sin traducir entre vocabularios. Los contratos guardados antes de hoy traen «Lleno», «3/4», etc. y se imprimen igual. (No confundir con `combustiblePrecio`, la tarifa por galón.)' },
  { id: 'lugarEntrada', etiqueta: 'Lugar de entrada', rango: 'T7:W8', excel: 'E31', fuente: 'narrow', pt: 14, alinea: 'right', valinea: 'top', tipo: 'texto', de: '`lugar` (el de la salida), precargado en la pantalla de imprimir y corregible ahí; no se guarda aparte', nota: 'Decisión del 14 de octubre de 2026: en Excel se teclea aparte («LUGAR ENTRADA»), pero casi toda renta vuelve donde salió; se precarga con el lugar de salida y corregirlo es un clic. El contrato solo guarda `cierre.lugarEntrada` al RECIBIR el carro.' },
  { id: 'fechaSalida', etiqueta: 'Fecha de salida', rango: 'X7:Y8', excel: 'C29', fuente: 'narrow', pt: 15, alinea: 'right', valinea: 'top', tipo: 'fechaCorta', de: '`fechaSalida`' },
  { id: 'horaSalida', etiqueta: 'Hora de salida', rango: 'Z7:Z8', excel: 'C30', fuente: 'arial', pt: 12, alinea: 'right', valinea: 'top', tipo: 'texto', de: '`horaSalida`' },
  { id: 'lugarSalida', etiqueta: 'Lugar de salida', rango: 'T9:V9', excel: 'C31', fuente: 'narrow', pt: 14, alinea: 'center', valinea: 'top', tipo: 'texto', de: '`lugar`' },
  { id: 'fechaEntrada', etiqueta: 'Fecha de entrada', rango: 'W9:Y9', excel: 'E29', fuente: 'narrow', pt: 14, alinea: 'right', valinea: 'top', tipo: 'fechaCorta', de: '`devolucionPrevista`' },
  { id: 'horaEntrada', etiqueta: 'Hora de entrada', rango: 'Z9:Z10', excel: 'C30', fuente: 'arial', pt: 12, alinea: 'right', valinea: 'top', tipo: 'texto', de: '`horaSalida`', nota: 'Decisión del 14 de octubre de 2026: el dueño dijo «Igual que el Excel», así que la casilla de la hora de entrada repite la hora de SALIDA (en Excel las dos leen la misma celda). Es decisión suya, no una copia heredada sin preguntar. El contrato no guarda una hora de entrada prevista.' },
  { id: 'horaTardia', etiqueta: 'Hora tardía (precio)', rango: 'V10:X12', excel: 'C33', fuente: 'arial', pt: 11, alinea: 'center', valinea: 'center', tipo: 'dinero', contable: true, de: '`TARIFAS_DEL_PAPEL.horaTardia` (Q150, del INGRESO DE DATOS de su Excel), precargada y corregible al imprimir', nota: 'Decisión del 14 de octubre de 2026: el papel lleva la TARIFA de la hora tardía (en Excel, la celda C33 de INGRESO DE DATOS). El sistema no guarda tarifas: solo el cobro, al recibir el carro (`cierre.horaTardia`). Es una constante del código; si algún día cambia, es una línea. FORMATO CONTABLE: su celda en Excel tiene el formato de número `_("Q"* #,##0.00_)`, que pone la «Q» pegada al borde izquierdo de la casilla y el número pegado al derecho, con un hueco en medio (medido en el PDF de Excel: la «Q» a unos 2.5 mm del borde izquierdo y el número terminando a unos 2.2 mm del derecho). Por eso la hoja los dibuja separados y no como un solo texto «Q150.00» centrado.' },
  { id: 'facturarNit', etiqueta: 'NIT (persona o empresa)', rango: 'A13:D14', excel: 'D18', fuente: 'arial', pt: 12, alinea: 'center', valinea: 'center', tipo: 'texto', tecleado: true, de: 'lo teclea en la pantalla de imprimir; no se guarda en ninguna parte', nota: 'Decisión del 14 de octubre de 2026: a quién se factura varía de renta en renta (a veces la persona, a veces su empresa) y guardarlo obligaría a tocar la ficha del cliente, que el dueño ordenó campo por campo. Se teclea al imprimir, sale en el papel y no queda en ninguna parte: el mismo camino que el CBC de la tarjeta (ADR-001).' },
  { id: 'facturarNombre', etiqueta: 'Persona o empresa', rango: 'E13:L14', excel: 'B18', fuente: 'arial', pt: 11, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', tecleado: true, de: 'lo teclea en la pantalla de imprimir; no se guarda en ninguna parte', nota: 'Decisión del 14 de octubre de 2026: a quién se factura varía de renta en renta (a veces la persona, a veces su empresa) y guardarlo obligaría a tocar la ficha del cliente, que el dueño ordenó campo por campo. Se teclea al imprimir, sale en el papel y no queda en ninguna parte: el mismo camino que el CBC de la tarjeta (ADR-001).' },
  { id: 'apellido1', etiqueta: 'Primer apellido', rango: 'B15:H16', excel: 'F3', fuente: 'arial', pt: 14, alinea: 'center', valinea: 'center', tipo: 'texto', de: 'el PRIMER apellido de `apellidos` (`nombresDelPapel`, nucleo/cliente.js)', nota: 'El papel tiene una casilla por apellido y el sistema guarda `apellidos` en un solo texto, así que se parte al imprimir. Hasta el 7 de diciembre de 2026 los dos iban juntos aquí y la casilla del segundo salía vacía; él lo vio impreso y pidió «URIZAR / ROLDAN», cada uno en la suya.' },
  { id: 'apellido2', etiqueta: 'Segundo apellido', rango: 'B17:I17', excel: 'G3', fuente: 'arial', pt: 11, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: 'lo que queda de `apellidos` después del primero (`nombresDelPapel`)', nota: 'Ver el primer apellido. Con un solo apellido sale vacía: no se inventa nada.' },
  { id: 'nombre1', etiqueta: 'Primer nombre', rango: 'B19:H20', excel: 'F4', fuente: 'arial', pt: 14, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: 'el PRIMER nombre de `nombres` (`nombresDelPapel`)', nota: 'Igual que los apellidos.' },
  { id: 'nombre2', etiqueta: 'Segundo nombre', rango: 'B21:H22', excel: 'G4', fuente: 'arial', pt: 14, alinea: 'center', valinea: 'center', tipo: 'texto', de: 'lo que queda de `nombres` después del primero (`nombresDelPapel`)', nota: 'Ver el primer nombre.' },
  { id: 'nacionalidad', etiqueta: 'Nacionalidad', rango: 'A23:E24', excel: 'F5', fuente: 'arial', pt: 10, alinea: 'left', valinea: 'bottom', tipo: 'texto', de: '`nacionalidad` del cliente (solo la traen los clientes viejos)', nota: 'Se quitó de la ficha del cliente el 3 de octubre; el Excel la sigue imprimiendo.' },
  { id: 'fechaNacimiento', corrimiento: { x: -3 }, etiqueta: 'Fecha de nacimiento', rango: 'F23:L24', excel: 'F6', fuente: 'arial', pt: 12, alinea: 'right', valinea: 'bottom', tipo: 'fechaLarga', de: '`fechaNacimiento` del cliente', nota: 'CORRIMIENTO 3 mm a la izquierda: «la fecha de nacimiento, SOLO LA FECHA, correla más para la izquierda» (9 de diciembre de 2026). Solo la fecha: la nacionalidad, que comparte renglón, cae bien y no se toca.' },
  { id: 'correo', etiqueta: 'Correo electrónico', rango: 'A25:L26', excel: 'F15', fuente: 'arial', pt: 8, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', de: '`correo` del cliente' },
  { id: 'direccion', etiqueta: 'Dirección de referencia', rango: 'A31:L32', excel: 'A15', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', de: '`direccionReferencia` del cliente' },
  { id: 'municipio', etiqueta: 'Municipio', rango: 'A33:D34', excel: 'G8', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: '`municipio` del cliente' },
  { id: 'departamento', etiqueta: 'GUATEMALA (texto fijo)', rango: 'E33:H34', excel: '(texto fijo)', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'etiqueta', texto: 'GUATEMALA', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'telefono', etiqueta: 'Teléfono', rango: 'I33:L34', excel: 'F8', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: '`telefono` del cliente' },
  { id: 'documento', etiqueta: 'Cédula o pasaporte', rango: 'A38:G39', excel: 'F9', fuente: 'narrow', pt: 14, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: '`documento` del cliente' },
  { id: 'documentoExtendidoEn', etiqueta: 'Documento extendido en', rango: 'H38:J39', excel: 'F10', fuente: 'arial', pt: 9, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', de: '`documentoExtendidoEn` del cliente' },
  { id: 'documentoExpira', etiqueta: 'Documento: fecha de expiración', rango: 'K38:M39', excel: 'F11', fuente: 'arial', pt: 9, alinea: 'center', valinea: 'bottom', tipo: 'fechaDoc', de: '`documentoExpira` del cliente' },
  { id: 'licencia', etiqueta: 'Licencia de conducir', rango: 'A41:G43', excel: 'F12', fuente: 'narrow', pt: 16, alinea: 'center', valinea: 'bottom', tipo: 'texto', de: '`licencia` del cliente' },
  { id: 'licenciaEmitidaEn', etiqueta: 'Licencia: lugar de emisión', rango: 'H41:J42', excel: 'F13', fuente: 'arial', pt: 8, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', de: '`licenciaEmitidaEn` del cliente' },
  { id: 'licenciaExpira', etiqueta: 'Licencia: fecha de expiración', rango: 'K41:M43', excel: 'F14', fuente: 'arial', pt: 8, alinea: 'center', valinea: 'top', tipo: 'fechaDoc', blancaEnExcel: true, de: '`licenciaExpira` del cliente', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.)' },
  { id: 'conductorNombre', etiqueta: 'Conductor adicional: nombre', rango: 'N35:R38', excel: 'C41', fuente: 'arial', pt: 9, alinea: 'center', valinea: 'bottom', ajusta: true, tipo: 'texto', blancaEnExcel: true, de: '`conductorAdicional.nombre`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.)' },
  { id: 'conductorLicencia', etiqueta: 'Conductor adicional: licencia', rango: 'N39:R40', excel: 'C42', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', ajusta: true, tipo: 'texto', de: '`conductorAdicional.licencia`' },
  { id: 'precioBase', etiqueta: 'Precio por día (sin seguros)', rango: 'V13:X14', excel: 'D34', fuente: 'arial', pt: 12, alinea: 'right', valinea: 'top', tipo: 'dinero', de: '`precioDia` menos `seguroDia` menos `seguroTercerosDia`', nota: 'El Excel imprime el precio por día restando los dos seguros (celda D34 de INGRESO).' },
  { id: 'seguroTerceros', corrimiento: { x: 3 }, etiqueta: 'Seguro de terceros (por día)', rango: 'V27:X27', excel: 'C24', fuente: 'arial', pt: 12, alinea: 'center', valinea: 'bottom', tipo: 'dinero', contable: true, de: '`seguroTercerosDia`', nota: 'FORMATO CONTABLE: su celda en Excel tiene el formato de número `_("Q"* #,##0.00_)`, que pone la «Q» pegada al borde izquierdo de la casilla y el número pegado al derecho, con un hueco en medio (medido en el PDF de Excel: la «Q» a unos 2.5 mm del borde izquierdo y el número terminando a unos 2.2 mm del derecho). Por eso la hoja los dibuja separados y no como un solo texto «Q150.00» centrado. La foto de su hoja en blanco confirmó «Q.» impreso en LDW y PAI; de «SEGUROS A TERCEROS» no se dijo nada: se deja como Excel (con su «Q» en el borde izquierdo). CORRIMIENTO 3 mm a la derecha: «lo de seguros a terceros… necesita correrse a la derecha» (9 de diciembre de 2026, con el papel impreso enfrente).' },
  { id: 'seguro', corrimiento: { x: 3 }, etiqueta: 'Seguro (por día)', rango: 'V28:X28', excel: 'C25', fuente: 'arial', pt: 12, alinea: 'center', valinea: 'center', tipo: 'dinero', papelTraeLaQ: true, contable: true, de: '`seguroDia`', nota: 'Corrección del 16 de noviembre de 2026: ahora SÍ lleva la Q, como todo monto. Dijo: «A todo lo que sea dinero ponle la Q.» Hasta ese día (decisión del 15 de octubre de 2026, de la foto de su hoja en blanco) esta casilla salía SIN la Q porque el formulario ya trae «LDW Q.» impreso; con la Q el papel leerá «LDW Q. Q150.00». Se le dijo dos veces y decidió dos veces: está construido como lo pidió, y la hoja de prueba lo muestra (marca `papelTraeLaQ`). FORMATO CONTABLE: su celda en Excel tiene el formato de número `_("Q"* #,##0.00_)`, que pone la «Q» pegada al borde izquierdo de la casilla y el número pegado al derecho, con un hueco en medio (medido en el PDF de Excel: la «Q» a unos 2.5 mm del borde izquierdo y el número terminando a unos 2.2 mm del derecho). Por eso la hoja los dibuja separados y no como un solo texto «Q150.00» centrado. OJO con «LDW Q.»: Excel SÍ imprime su propia «Q» en el borde izquierdo de esta casilla, y el papel ya trae otra. O la de Excel se encima justo sobre la impresa, o el papel de hoy sale con dos «Q» sin que nadie lo note. No se sabe sin el papel enfrente: se mira el día de la calibración. El sistema imprime solo el número, en el lugar donde Excel pone el suyo (el borde derecho). CORRIMIENTO 3 mm a la derecha: «ldw… necesita correrse a la derecha» (9 de diciembre de 2026). Es la casilla «LDW Q.» del papel.' },
  { id: 'combustiblePrecio', corrimiento: { y: 3 }, etiqueta: 'Combustible a (por galón)', rango: 'V34:X35', excel: 'C37', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'top', tipo: 'dinero', contable: true, de: '`TARIFAS_DEL_PAPEL.galon` (Q65, del INGRESO DE DATOS de su Excel), precargada y corregible al imprimir', nota: 'Decisión del 14 de octubre de 2026: el papel lleva el precio por galón («COMBUSTIBLE A: Q65», celda C37 de INGRESO DE DATOS). El sistema no guarda tarifas (el `combustible` del cierre es un cobro, no una tarifa). Es una constante del código. FORMATO CONTABLE: su celda en Excel tiene el formato de número `_("Q"* #,##0.00_)`, que pone la «Q» pegada al borde izquierdo de la casilla y el número pegado al derecho, con un hueco en medio (medido en el PDF de Excel: la «Q» a unos 2.5 mm del borde izquierdo y el número terminando a unos 2.2 mm del derecho). Por eso la hoja los dibuja separados y no como un solo texto «Q150.00» centrado. CORRIMIENTO 3 mm hacia abajo: «lo que se tiene que correr para abajo un poco es lo del combustible a» (9 de diciembre de 2026).' },
  { id: 'deducible', corrimiento: { y: 3 }, etiqueta: 'Deducible', rango: 'U36:X37', excel: 'C26', fuente: 'arial', pt: 12, alinea: 'center', valinea: 'top', tipo: 'dinero', de: '`deducible`', nota: 'CORRIMIENTO 3 mm hacia abajo: «…y el deducible», para abajo un poco (9 de diciembre de 2026).' },
  { id: 'deducibleIva', etiqueta: '« + iva » (texto fijo)', rango: 'Y36:Y37', excel: '(texto fijo)', fuente: 'arial', pt: 10, alinea: 'left', valinea: 'top', tipo: 'etiqueta', texto: ' + iva', de: null, nota: 'Decisión del 14 de octubre de 2026: el dueño dijo que su papel NO trae este texto, así que lo imprime el sistema, con la fuente y el lugar que Excel le da.' },
  { id: 'deducibleCopia', etiqueta: 'Deducible (segunda vez, abajo)', rango: 'O46:Q46', excel: 'C26', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'dinero', de: '`deducible`', nota: 'El Excel lo imprime otra vez en la parte de abajo, y SIN la Q (el formato de su celda es «0.00»). Hasta el 16 de noviembre de 2026 el sistema lo dejaba así, como Excel (esa parte del papel no se vio en la foto del 15 de octubre). Ese día dijo: «A todo lo que sea dinero ponle la Q.», y ahora sale con la Q como todo monto.' },
  { id: 'seguroCopia', etiqueta: 'Seguro (segunda vez, abajo)', rango: 'O47:Q47', excel: 'C25', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'bottom', tipo: 'dinero', de: '`seguroDia`', nota: 'El Excel lo imprime otra vez en la parte de abajo.' },
  { id: 'cartaPoderDestino', etiqueta: 'Carta poder: destino', rango: 'R21:V22', excel: 'F35', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', de: '`lineasSalida`: detalle de la línea «Carta poder»' },
  { id: 'cartaPoderPrecio', corrimiento: { x: 3 }, etiqueta: 'Carta poder: precio', rango: 'W21:X22', excel: 'F36', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'dinero', de: '`lineasSalida`: monto de la línea «Carta poder»', nota: 'CORRIMIENTO 3 mm a la derecha: «el cuadrante donde dice carta de frontera, correlo más a la derecha» (9 de diciembre de 2026). Se movió el PRECIO y no el destino: del destino había dicho el mismo día que «lo del salvador cayó bien».' },
  { id: 'deducibleBajo', etiqueta: 'Deducible bajo', rango: 'V23:X24', excel: 'F37', fuente: 'arial', pt: 10, alinea: 'left', valinea: 'bottom', tipo: 'dinero', blancaEnExcel: true, de: '`deducibleBajo`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.)' },
  { id: 'seguroMenores', etiqueta: 'Seguro de menores (por día)', rango: 'V25:X26', excel: 'F34', fuente: 'arial', pt: 10, alinea: 'right', valinea: 'bottom', tipo: 'dinero', blancaEnExcel: true, contable: true, de: '`seguroMenoresDia`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.) FORMATO CONTABLE: su celda en Excel tiene el formato de número `_("Q"* #,##0.00_)`, que pone la «Q» pegada al borde izquierdo de la casilla y el número pegado al derecho, con un hueco en medio (medido en el PDF de Excel: la «Q» a unos 2.5 mm del borde izquierdo y el número terminando a unos 2.2 mm del derecho). Por eso la hoja los dibuja separados y no como un solo texto «Q150.00» centrado.' },
  { id: 'seguroPai', etiqueta: 'Seguro PAI (por día)', rango: 'U30:X31', excel: 'F40', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'dinero', blancaEnExcel: true, papelTraeLaQ: true, de: '`seguroPaiDia`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.) Corrección del 16 de noviembre de 2026: ahora SÍ lleva la Q, como todo monto. Dijo: «A todo lo que sea dinero ponle la Q.» Hasta ese día (decisión del 15 de octubre de 2026, de la foto de su hoja en blanco) esta casilla salía SIN la Q porque el formulario ya trae «PAI Q.» impreso; con la Q el papel leerá «PAI Q. Q150.00». Se le dijo dos veces y decidió dos veces: está construido como lo pidió, y la hoja de prueba lo muestra (marca `papelTraeLaQ`).' },
  { id: 'variosDescripcion', etiqueta: 'Varios: descripción', rango: 'V32:X32', excel: 'F38', fuente: 'arial', pt: 7, alinea: 'center', valinea: 'center', tipo: 'texto', blancaEnExcel: true, de: '`variosDescripcion`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.)' },
  { id: 'variosPrecio', etiqueta: 'Varios: precio', rango: 'V33:X33', excel: 'F39', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'dinero', blancaEnExcel: true, contable: true, de: '`variosPrecio`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.) FORMATO CONTABLE: su celda en Excel tiene el formato de número `_("Q"* #,##0.00_)`, que pone la «Q» pegada al borde izquierdo de la casilla y el número pegado al derecho, con un hueco en medio (medido en el PDF de Excel: la «Q» a unos 2.5 mm del borde izquierdo y el número terminando a unos 2.2 mm del derecho). Por eso la hoja los dibuja separados y no como un solo texto «Q150.00» centrado.' },
  { id: 'tarjeta1Autorizacion', etiqueta: 'Tarjeta 1: autorización', rango: 'M29:P31', excel: '(vacía en Excel)', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', derivada: true, de: '`tarjetas[0].autorizacion`', nota: 'DERIVADA, NO MEDIDA. Decisión del 14 de octubre de 2026: el dueño pidió que se imprima. En Excel nunca se imprimió nada aquí: su celda está vacía, así que no hay un texto medido. Lo que sí es de Excel: el rectángulo (la celda combinada vacía M29:P31, con su posición medida en la cuadrícula; la columna M está oculta y vale 0, por eso el rango no empieza en M29 a secas) y la alineación (centrada, la que el autor le dejó). Lo que se tomó de la tarjeta 2 (M32:O33, medida): la fuente y el tamaño (Arial 10; la celda vacía solo trae el 12 por omisión) y el ajuste de renglón. Es el único campo de la tabla que no sale de una medición: se mira con más atención en la hoja de prueba (va con raya de trazos).' },
  { id: 'tarjeta1Monto', etiqueta: 'Tarjeta 1: monto autorizado', rango: 'Q29:T31', excel: 'D8', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'dinero', de: '`tarjetas[0].montoAutorizado`' },
  { id: 'tarjeta2Monto', etiqueta: 'Tarjeta 2: monto autorizado', rango: 'P32:R33', excel: 'D13', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'dinero', de: '`tarjetas[1].montoAutorizado`' },
  { id: 'tarjeta2Autorizacion', etiqueta: 'Tarjeta 2: autorización', rango: 'M32:O33', excel: 'C13', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', ajusta: true, tipo: 'texto', blancaEnExcel: true, de: '`tarjetas[1].autorizacion`', nota: 'Letra BLANCA en el Excel: hasta el 14 de octubre de 2026 este dato NO se veía en el papel que firma el cliente. El dueño decidió ese día, con la lista delante, que se vea; por eso sale. (Si alguien pregunta «¿por qué sale el kilometraje aquí?»: es esta decisión.)' },
  { id: 'empleadoCodigo', etiqueta: 'Preparado por (código)', rango: 'T58:U59', excel: 'C38', fuente: 'arial', pt: 10, alinea: 'center', valinea: 'center', tipo: 'texto', de: '`empleadoCodigo`', nota: 'Decisión del 15 de octubre de 2026, de la foto de su hoja en blanco: la casilla del papel dice «PREPARADO POR (CODIGO)», con la palabra CÓDIGO impresa, y mide 16 mm. El papel pide el CÓDIGO del empleado, no su nombre (por eso su Excel trabaja por código). Sale lo que el contrato SELLÓ ese día en `empleadoCodigo`; con la llave ausente, `null` o `\'\'` (un contrato viejo, o un empleado sin código escrito) la casilla sale en BLANCO y él la escribe a mano, como el resto del papel. Nunca el nombre (`rentadoPor`) ni un código buscado en la lista de empleados de hoy: el papel de aquel día llevaba el código de aquel día. (Al lado, «COMPUTADO POR (CODIGO)» no la llena ni Excel ni el sistema.)' },
];

/**
 * Las dos tarifas que el papel imprime y el sistema no guarda. Salen de la hoja INGRESO DE DATOS de su Excel (C33: hora
 * tardía; C37: combustible por galón). Decisión del 14 de octubre de 2026: son constantes del código, se precargan en
 * la pantalla de imprimir y se pueden corregir ahí mismo; no hay colección, ni pantalla de ajustes, ni regla de Firestore
 * que él tenga que pegar. Si algún día cambian de verdad, es esta línea.
 */
export const TARIFAS_DEL_PAPEL = Object.freeze({ horaTardia: 150, galon: 65 });

const porId = new Map(CAMPOS.map((c) => [c.id, c]));

/** Un campo por su id. Lanza si no existe: un id mal escrito no debe volverse un dato que no sale. */
export function campoPorId(id) {
  const c = porId.get(id);
  if (!c) throw new Error(`No hay un campo «${id}» en la hoja del contrato.`);
  return c;
}

/**
 * Las nueve casillas que Excel imprime en letra BLANCA (las `blancaEnExcel` de la tabla). Se imprimen siempre, por decisión del 14 de octubre de 2026;
 * el 16 de noviembre pidió poder dejar en blanco las que quiera en un papel concreto («Las 9 celdas sí imprímelas. Pero dame la opción de ponerlas en
 * blanco cuando necesite.»). Son las ÚNICAS que se pueden: un número de tarjeta, un nombre o una fecha de salida no se borran por aquí.
 */
export const camposQueSePuedenDejarEnBlanco = () => CAMPOS.filter((c) => c.blancaEnExcel);

/** Los campos que se imprimen (los de letra blanca y los textos fijos quedan fuera hasta que él diga). */
export const camposQueSeImprimen = () => CAMPOS.filter((c) => c.imprime !== false);

// ---------- Cómo se escriben las fechas en el papel ----------
// A mano, partiendo el texto 'AAAA-MM-DD': ni `Date` ni la hora del reloj (un día de diferencia por la zona horaria
// movería una fecha de renta de lugar). Lo que no es una fecha de calendario no se imprime: queda en blanco y la pantalla lo avisa.

function partesDeFecha(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  if (!m) return null;
  const [, anio, mes, dia] = m;
  const mm = Number(mes);
  const dd = Number(dia);
  const bisiesto = (Number(anio) % 4 === 0 && Number(anio) % 100 !== 0) || Number(anio) % 400 === 0;
  const diasDelMes = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (mm < 1 || mm > 12 || dd < 1 || dd > diasDelMes[mm - 1]) return null;
  return { anio, mes, dia };
}

/**
 * Una fecha ISO como la escribe el papel, o '' si no es una fecha:
 *   'corta'  20-08-26           (fecha de salida y de entrada)
 *   'larga'  20         08         2026   (nueve espacios entre cada parte: caen en las casillas DD / MM / AAAA)
 *   'doc'    20  08    26     (vencimientos del documento y de la licencia)
 * Los espacios son los que pone el formato de número de la hoja de Excel; hay que dejarlos tal cual.
 */
export function fechaParaPapel(iso, formato) {
  const p = partesDeFecha(iso);
  if (!p) return '';
  const aa = p.anio.slice(2);
  if (formato === 'corta') return `${p.dia}-${p.mes}-${aa}`;
  if (formato === 'larga') return `${p.dia}${' '.repeat(9)}${p.mes}${' '.repeat(9)}${p.anio}`;
  if (formato === 'doc') return `${p.dia}${' '.repeat(2)}${p.mes}${' '.repeat(4)}${aa}`;
  throw new Error(`Formato de fecha desconocido: «${formato}».`);
}

// ---------- ¿Cabe el texto en su casilla? ----------
// Aproximación a propósito (sin medir con el navegador, para poder probarla): un renglón de Arial gasta en promedio
// 0.56 de su tamaño por letra, y uno de Arial Narrow 0.46. Sirve para avisar, en la pantalla y antes de imprimir,
// «esto se sale de su casilla»; no recorta ni encoge nada, porque un dato cortado en un contrato es peor que uno largo.

const ANCHO_PROMEDIO = { arial: 0.56, narrow: 0.46 };
const RENGLON = 1.15;
// Lo que Excel deja de cada lado de una casilla antes del texto: 3 unidades.
const RELLENO_MM = 3 * MM_POR_UNIDAD;
const PT_A_MM = 25.4 / 72;

/** Lo que ocupa un texto en su casilla y el ancho que la casilla le deja, en milímetros. */
function medidaDeTexto(campo, texto) {
  const caja = cajaDelCampo(campo);
  const letraMm = campo.pt * ESCALA_EXCEL * PT_A_MM;
  return {
    caja,
    letraMm,
    largo: String(texto ?? '').length * letraMm * ANCHO_PROMEDIO[campo.fuente],
    util: caja.ancho - 2 * RELLENO_MM,
  };
}

/**
 * ¿El texto se sale de la casilla del campo? Con `ajusta` baja de renglón y se sale si los renglones no caben de
 * alto; sin él, se sale si su largo pasa del ancho. El tamaño de letra es el que se imprime (el de Excel × 0.89).
 */
export function textoSeSale(campo, texto) {
  const t = String(texto ?? '');
  if (!t.trim()) return false;
  const { caja, letraMm, largo, util } = medidaDeTexto(campo, t);
  if (!campo.ajusta) return largo > util;
  const renglones = Math.ceil(largo / util);
  return renglones * letraMm * RENGLON > caja.alto;
}

// ---------- Para qué lado se le deja crecer al texto que no cabe ----------
// Decisión del dueño, 16 de noviembre de 2026: «Encasilla todo bien, no importa que la palabra FULL se salga un poquito
// de los cuadros». Un texto que no cabe no se recorta ni se encoge (un dato cortado en un contrato es peor que uno
// largo), pero NO da igual para qué lado se sale. La casilla del combustible mide 12.9 mm y tiene pegada a su izquierda
// la de la fecha de nacimiento: centrada, «FULL, falta una rayita» se sale por los dos lados y le cae encima. Así que
// cuando el texto no cabe, la casilla deja de usar la alineación de su celda de Excel y se ancla al lado OCUPADO, para
// que lo que sobre crezca hacia el lado libre. Si con su propia alineación ya crecía hacia el lado libre, no se mueve;
// si los dos lados están libres (o los dos ocupados), tampoco: no hay nada mejor que hacer.
//
// Lo mismo de un lado y del otro: «ocupado» es la casilla de otro campo que SE IMPRIME y que comparte renglones con
// esta. Lo que el papel preimpreso tenga ahí no lo sabe nadie más que el papel; esto evita lo único que se puede saber
// aquí, que es un dato del sistema encima de otro dato del sistema.

/** Dos cajas que se tocan dejan un hueco de centésimas por el redondeo a dos decimales: por debajo de esto es tocarse, no estorbar. */
const TOCANDOSE_MM = 0.2;

const huecosPorRango = new Map();

/**
 * Lo que queda LIBRE a cada lado de una casilla antes de topar con la de otro campo que se imprime, en milímetros, y
 * con qué campo topa (`vecinoIzquierda` / `vecinoDerecha`, null si no hay ninguno: entonces el hueco llega hasta el
 * borde de la hoja). Solo cuentan las casillas que comparten renglones con esta: una de más arriba o más abajo no
 * estorba. Se calcula una vez por rango, porque la tabla no cambia mientras el programa corre.
 */
export function huecosDeLado(campo) {
  const clave = String(campo.rango);
  const guardado = huecosPorRango.get(clave);
  if (guardado) return guardado;
  const caja = cajaDeRango(clave);
  let izquierda = caja.x;
  let derecha = HOJA_MM.ancho - (caja.x + caja.ancho);
  let vecinoIzquierda = null;
  let vecinoDerecha = null;
  for (const otro of camposQueSeImprimen()) {
    if (otro.rango === clave) continue;
    const o = cajaDeRango(otro.rango);
    const renglonesEnComun = Math.min(caja.y + caja.alto, o.y + o.alto) - Math.max(caja.y, o.y);
    if (renglonesEnComun <= TOCANDOSE_MM) continue;
    const porLaIzquierda = caja.x - (o.x + o.ancho);
    const porLaDerecha = o.x - (caja.x + caja.ancho);
    if (porLaIzquierda > -TOCANDOSE_MM && porLaIzquierda < izquierda) {
      izquierda = Math.max(0, porLaIzquierda);
      vecinoIzquierda = otro.id;
    }
    if (porLaDerecha > -TOCANDOSE_MM && porLaDerecha < derecha) {
      derecha = Math.max(0, porLaDerecha);
      vecinoDerecha = otro.id;
    }
  }
  const huecos = Object.freeze({
    izquierda: redondear(izquierda), derecha: redondear(derecha), vecinoIzquierda, vecinoDerecha,
  });
  huecosPorRango.set(clave, huecos);
  return huecos;
}

/** Hacia dónde crece lo que sobra, con cada alineación: la mitad para cada lado si va centrado. */
function sobraDeCadaLado(alinea, sobraMm) {
  if (alinea === 'center') return { izquierda: sobraMm / 2, derecha: sobraMm / 2 };
  if (alinea === 'right') return { izquierda: sobraMm, derecha: 0 };
  return { izquierda: 0, derecha: sobraMm };
}

/**
 * Con qué alineación se dibuja un texto en su casilla, cuánto ancho le sobra y sobre la casilla de qué campo caería.
 *   alinea   la de su celda de Excel cuando el texto cabe; la del lado ocupado cuando no cabe y hay un lado libre.
 *   sobraMm  cuánto más ancho necesitaba el texto (0 si cabe).
 *   pisa     el id del campo sobre cuya casilla caería lo que sobra, o null si cae en hueco libre.
 *   seCorta  lo que sobra se pasa del borde de la hoja: en el papel no se sale a ningún lado, se CORTA.
 * Un texto que solo se sale a un hueco libre no trae ni lo uno ni lo otro: eso es «un poquito» y no es problema de
 * nadie. Los textos fijos de Excel (`tipo: 'etiqueta'`) y los que bajan de renglón (`ajusta`) nunca se mueven: los
 * primeros se salen a propósito hacia la celda de al lado, que en Excel está vacía, y así están medidos; los segundos
 * no crecen de ancho, crecen de alto.
 */
export function acomodoDeTexto(campo, texto) {
  const alinea = campo.alinea ?? 'general';
  const quieto = { alinea, sobraMm: 0, pisa: null, seCorta: false };
  const t = String(texto ?? '');
  if (!t.trim() || campo.ajusta || campo.tipo === 'etiqueta') return quieto;
  const { largo, util } = medidaDeTexto(campo, t);
  const sobraMm = redondear(largo - util);
  if (sobraMm <= 0) return quieto;
  const huecos = huecosDeLado(campo);
  const suya = sobraDeCadaLado(alinea, sobraMm);
  if (suya.izquierda <= huecos.izquierda && suya.derecha <= huecos.derecha) {
    return { alinea, sobraMm, pisa: null, seCorta: false };
  }
  // Se ancla al lado ocupado: lo que sobra crece hacia el lado con más hueco.
  const haciaLaDerecha = huecos.derecha >= huecos.izquierda;
  const hueco = haciaLaDerecha ? huecos.derecha : huecos.izquierda;
  const vecino = haciaLaDerecha ? huecos.vecinoDerecha : huecos.vecinoIzquierda;
  const noLe = sobraMm > hueco;
  return {
    alinea: haciaLaDerecha ? 'left' : 'right',
    sobraMm,
    pisa: noLe ? vecino : null,
    // Sin vecino, el hueco llega hasta el borde de la hoja: pasarse de ahí es salirse de lo que se imprime.
    seCorta: noLe && vecino === null,
  };
}

// ---------- La calibración ----------
// Ninguna impresora mete el papel al mismo milímetro. La calibración es UN solo cambio para toda la hoja:
//   dx, dy   cuánto se corre (mm; positivo = a la derecha / hacia abajo)
//   escala   qué tan grande sale (1 = el tamaño medido en Excel)
// y se aplica sobre la esquina de la hoja: p' = origen + escala × (p − origen) + (dx, dy). El tamaño se arregla
// primero y la posición después, y ninguno mueve al otro.

/**
 * La escala más grande con la que la hoja entera todavía cabe en la carta entre los márgenes que él le puso en Excel
 * (izquierdo 18 mm, derecho 5 mm). A tamaño de Excel la hoja mide 250 mm de ancho y la carta solo deja 193: Excel la
 * parte en dos hojas. Es el punto de partida mientras no se sepa con qué escala imprime él de verdad: la primera
 * hoja de prueba lo dice.
 */
export const ESCALA_QUE_CABE = Math.floor(((PAPEL.anchoMm - ORIGEN_MM.x - MARGEN_DERECHO_DE_EXCEL_MM) / HOJA_MM.ancho) * 100) / 100;

/**
 * La calibración de una impresora que nadie ha calibrado todavía.
 *
 * Ya no es una suposición: el 4 de diciembre de 2026 el dueño mandó dos fotos de su formulario en blanco y se
 * MIDIERON las rayas impresas contra la cuadrícula del Excel (analisis/imp-contrato/, sección «formulario»).
 * Las dos fotos coincidieron dentro de 0.2 mm:
 *
 *   - el marco impreso del formulario arranca a 8.70 mm de la orilla izquierda del papel y mide 198.96 mm de
 *     ancho; la hoja de Excel mide 250.24 mm, así que el tamaño es 198.96 / 250.24 = **0.795**;
 *   - de ahí el corrimiento: 8.70 − 17.9 (donde Excel pone el borde de A) = **−9.2 mm**;
 *   - la cuadrícula de datos empieza a 21.4 mm de la orilla de arriba, contra los 18.52 de Excel: **+2.9 mm**.
 *
 * El ALTO queda anclado arriba y NO está medido: las filas del Excel son tan juntas (una raya cada 3 mm a este
 * tamaño) que cualquier renglón del formulario cae cerca de alguna, y el ajuste no distingue entre un tamaño y
 * otro. Lo que falta para cerrarlo es una foto de un contrato IMPRESO sobre el formulario: con los datos encima
 * de las casillas, el ancla deja de ser una suposición. Hasta entonces, lo de arriba de la hoja calza y lo de
 * abajo puede quedar corrido.
 *
 * Antes de esta medición esto decía `{ dx: 0, dy: 0, escala: ESCALA_QUE_CABE }` (0.77): un valor inventado para
 * que la hoja cupiera a lo ancho, que imprimía todo un 23 % más chico y, por achicar también a lo alto, dejaba
 * el pie de la hoja 5 cm más arriba de donde iba. De ahí sus dos quejas: «más pequeña» y «todo muy arriba».
 *
 * **7 de diciembre de 2026, con el papel impreso en la mano.** Él midió y dijo dos cosas, y mandan sobre lo que
 * se sacó de las fotos, que es medición indirecta:
 *
 *   - «el encabezado de la hoja mide 4.5 cm»: la cuadrícula del formulario empieza a 45 mm de la orilla de
 *     arriba, no a los 40.6 que daba el dy anterior. De ahí dy = 45 − 18.52 = **26.5**.
 *   - «de la parte izquierda del papel a donde empiezan los cuadros hay poquito menos de 1 cm»: el marco del
 *     formulario empieza a 9 mm de la orilla izquierda. dx = 9 − 17.9 = **−8.9**.
 *
 * **9 de diciembre de 2026.** «Hay que hacer todo más para la derecha, un poquito nada más». Se corre: dx pasa
 * de −8.9 a **−4.9**, 4 mm a la derecha, que es lo que le falta a la separación del bloque del carro.
 *
 * Se probó subir la escala a 1.06 y él lo paró en seco: «solo lo que te circule debe de corregirse, no cambies
 * tamaño de hoja ni nada». La hoja va a su tamaño (escala 1) y lo que se mueve es la posición. Queda anotado lo
 * que dice la medición, por si algún día él lo pide: contra las rayas verticales del formulario el error NO es
 * parejo —3.8 mm en el bloque del cliente, 7.1 en el del carro, 11.7 en el borde derecho—, y un corrimiento
 * solo puede clavar uno de los tres. Pero el tamaño es decisión suya, y dijo que no.
 *
 * Esas dos medidas suyas son las DOS ESQUINAS del formulario, y mandan sobre todo lo demás. (Coinciden con lo
 * que habían dado las fotos: 8.70 mm medidos contra los 9 mm de su regla. Entre medio se probó dx = −1, por
 * entender mal un «hay que correr todo más para la derecha»; su regla lo corrigió.)
 */
export const CALIBRACION_DE_FABRICA = Object.freeze({ dx: -4.9, dy: 26.5, escala: 1 });

export const LIMITES = Object.freeze({
  dx: [-40, 40], dy: [-40, 40], escala: [0.5, 1.2],
});

/** Cuánto mueve cada tecla. */
export const PASOS = Object.freeze({
  fino: { mm: 0.1, escala: 0.001 },
  normal: { mm: 0.5, escala: 0.005 },
  grueso: { mm: 5, escala: 0.05 },
});

const dentro = (valor, [min, max]) => Number.isFinite(valor) && valor >= min && valor <= max;

/**
 * ¿Es una calibración posible? Tres números dentro de lo razonable y, si trae `papel`, uno que se conozca (sin `papel` es el de
 * por omisión: así sigue valiendo lo que se guardó antes de que se pudiera escoger).
 */
export function calibracionValida(c) {
  return Boolean(c) && typeof c === 'object'
    && dentro(c.dx, LIMITES.dx) && dentro(c.dy, LIMITES.dy) && dentro(c.escala, LIMITES.escala)
    && (c.papel === undefined || (typeof c.papel === 'string' && Object.hasOwn(PAPELES, c.papel)));
}

/** Copia solo lo que es de una calibración: los tres números y, si lo trae, el papel. */
const soloLoSuyo = (c) => (c.papel === undefined
  ? { dx: c.dx, dy: c.dy, escala: c.escala }
  : { dx: c.dx, dy: c.dy, escala: c.escala, papel: c.papel });

/**
 * El sello de la CUADRÍCULA con la que se calibró. Una calibración son tres números medidos CONTRA una
 * cuadrícula: si la cuadrícula cambia debajo —como cambió el 4 de diciembre de 2026, cuando las filas se
 * estiraron un 16 % contra su formulario—, esos tres números ya no quieren decir nada y mover la hoja con ellos
 * sale peor que no moverla.
 *
 * El caso que lo trajo: la computadora del mostrador tenía un ajuste guardado de antes. `calibracionActiva` lo
 * prefería sobre el de fábrica, así que el de fábrica recién MEDIDO no se aplicaba nunca y el papel seguía
 * saliendo igual de corrido por más que el código cambiara. Nadie podía verlo sin leer un renglón de la pantalla.
 *
 * Con el sello, una calibración de otra cuadrícula se descarta al leerla y se vuelve a la de fábrica, que la
 * pantalla ya anuncia en voz alta («todavía no tiene una impresora calibrada»). Se pierde el ajuste viejo a
 * propósito: era un ajuste de otra hoja.
 */
export const SELLO_DE_CUADRICULA = `filas-${ESTIRADO_DE_FILAS}`;

const aMilesimas = (n) => Math.round(n * 1000) / 1000;

/** Recorta cada valor a lo posible y lo deja en milésimas (0.1 + 0.2 no debe dar 0.30000000000000004 en un texto). */
export function limitar(c) {
  const tope = (v, [min, max]) => aMilesimas(Math.min(max, Math.max(min, v)));
  const recortada = { dx: tope(c.dx, LIMITES.dx), dy: tope(c.dy, LIMITES.dy), escala: tope(c.escala, LIMITES.escala) };
  return c.papel === undefined ? recortada : { ...recortada, papel: c.papel };
}

/**
 * Lo que pasa al apretar una tecla en la pantalla de calibrar: las flechas mueven la hoja (←→ en x, ↑↓ en y), `+` y
 * `-` cambian su tamaño. Shift = paso fino, Ctrl/Cmd = paso grueso. Devuelve la calibración nueva, o `null` si la
 * tecla no es de calibrar (para que la pantalla no se trague teclas que no le tocan).
 */
export function aplicarTecla(cal, { key, shiftKey = false, ctrlKey = false, metaKey = false } = {}) {
  const paso = shiftKey ? PASOS.fino : (ctrlKey || metaKey ? PASOS.grueso : PASOS.normal);
  const cambios = {
    ArrowRight: { dx: paso.mm },
    ArrowLeft: { dx: -paso.mm },
    ArrowDown: { dy: paso.mm },
    ArrowUp: { dy: -paso.mm },
    '+': { escala: paso.escala },
    '=': { escala: paso.escala },
    '-': { escala: -paso.escala },
    _: { escala: -paso.escala },
  }[key];
  if (!cambios) return null;
  return limitar({
    dx: cal.dx + (cambios.dx ?? 0),
    dy: cal.dy + (cambios.dy ?? 0),
    escala: cal.escala + (cambios.escala ?? 0),
    papel: cal.papel,
  });
}

/**
 * Dónde cae en el papel una caja de la hoja (la que da `cajaDeRango`, desde la esquina de la hoja) con una
 * calibración. Es EXACTAMENTE la misma cuenta que hace el navegador con el `transform` de la hoja
 * (`transformacionCss`); una prueba los pone a prueba el uno contra el otro.
 */
export function cajaEnPapel(caja, cal) {
  return {
    x: ORIGEN_MM.x + cal.dx + cal.escala * caja.x,
    y: ORIGEN_MM.y + cal.dy + cal.escala * caja.y,
    ancho: cal.escala * caja.ancho,
    alto: cal.escala * caja.alto,
  };
}

/**
 * Los campos que, con una calibración, se saldrían del papel de esa calibración (por cualquier lado) y se cortarían. A tamaño de
 * Excel la hoja mide 250 mm y el papel 216 de ancho: con una escala mayor que `ESCALA_QUE_CABE` las últimas columnas (las horas y
 * los precios de la derecha) caen fuera, y una calibración que lo permitiera sacaría un contrato sin esas casillas sin avisar.
 * El ancho es el mismo en carta y en oficio, así que ese límite no cambia; el alto sí (oficio da 51 mm más de espacio abajo).
 * Cuenta las cajas (no el texto): lo que se sale de su casilla ya lo avisa `textoSeSale`.
 */
export function camposFueraDelPapel(cal) {
  const papel = papelDe(cal);
  return camposQueSeImprimen().filter((campo) => {
    const caja = cajaEnPapel(cajaDelCampo(campo), cal);
    const margen = 1e-6;
    return caja.x < -margen || caja.y < -margen || caja.x + caja.ancho > papel.anchoMm + margen || caja.y + caja.alto > papel.altoMm + margen;
  }).map((campo) => campo.id);
}

/** El `transform` de CSS que le hace a TODA la hoja lo mismo que `cajaEnPapel` a una caja: se aplica una sola vez. */
export function transformacionCss(cal) {
  return `translate(${aMilesimas(cal.dx)}mm, ${aMilesimas(cal.dy)}mm) scale(${aMilesimas(cal.escala)})`;
}

/** La calibración dicha con palabras, para que la lea quien calibra. */
export function textoDeCalibracion(cal) {
  const mm = (n, mas, menos) => (n === 0 ? null : `${Math.abs(n).toFixed(1)} mm ${n > 0 ? mas : menos}`);
  const partes = [mm(cal.dx, 'a la derecha', 'a la izquierda'), mm(cal.dy, 'hacia abajo', 'hacia arriba')].filter(Boolean);
  const tamano = `${(cal.escala * 100).toFixed(1)} % del tamaño de Excel`;
  return partes.length ? `${partes.join(', ')}, ${tamano}` : `sin corrimiento, ${tamano}`;
}

// ---------- Una calibración por impresora ----------
// Ninguna página puede saber qué impresora va a usar el navegador, así que el ajuste se guarda con un NOMBRE que le
// pone quien calibra («Oficina», «Mostrador») y vive en esta computadora (una impresora está conectada a una
// computadora). Es configuración del aparato, no un dato del negocio: no va a la nube.
//
// El «almacén» es cualquier cosa con getItem/setItem (en el navegador, localStorage); se recibe para poder probar sin él
// y porque leerlo puede fallar (modo privado, datos bloqueados): todo lo que sale mal deja la calibración de fábrica.

export const CLAVE_DE_CALIBRACIONES = 'bestprice.impresion.calibraciones';

/** `{ activa, impresoras: { nombre: { dx, dy, escala, papel? } } }`. Lo ilegible o imposible se descarta, no se arregla. */
export function leerCalibraciones(almacen) {
  const vacio = { activa: null, impresoras: {} };
  let crudo;
  try {
    crudo = JSON.parse(almacen.getItem(CLAVE_DE_CALIBRACIONES));
  } catch {
    return vacio;
  }
  if (!crudo || typeof crudo !== 'object' || !crudo.impresoras || typeof crudo.impresoras !== 'object') return vacio;
  const impresoras = {};
  for (const [nombre, c] of Object.entries(crudo.impresoras)) {
    // Sin el sello de ESTA cuadrícula, se descarta: ver SELLO_DE_CUADRICULA.
    if (c && c.sello === SELLO_DE_CUADRICULA && calibracionValida(c)) impresoras[nombre] = soloLoSuyo(c);
  }
  const activa = typeof crudo.activa === 'string' && impresoras[crudo.activa] ? crudo.activa : null;
  return { activa, impresoras };
}

/** Guarda la calibración de una impresora y la deja como la activa. Lanza si el nombre o los números no sirven. */
export function guardarCalibracion(almacen, nombre, cal) {
  const limpio = String(nombre ?? '').trim();
  if (!limpio) throw new Error('Ponle un nombre a la impresora para guardar su ajuste.');
  if (!calibracionValida(cal)) throw new Error('Esos números de calibración no son posibles.');
  const actuales = leerCalibraciones(almacen);
  actuales.impresoras[limpio] = soloLoSuyo(cal);
  actuales.activa = limpio;
  try {
    // El sello va al ESCRIBIR, y a todas: `leerCalibraciones` lo quita al leer (no es parte de la calibración),
    // así que sellar solo la que se acaba de guardar dejaría a las demás sin sello y se perderían en la próxima
    // lectura. Las que están aquí ya pasaron la revisión del sello al leerse.
    const conSello = Object.fromEntries(Object.entries(actuales.impresoras)
      .map(([n, c]) => [n, { ...c, sello: SELLO_DE_CUADRICULA }]));
    almacen.setItem(CLAVE_DE_CALIBRACIONES, JSON.stringify({ ...actuales, impresoras: conSello }));
  } catch {
    // Ventana privada o datos bloqueados: decir «guardado» sin haber guardado nada sería peor que avisar.
    throw new Error('No se pudo guardar el ajuste en esta computadora: el navegador no deja guardar datos (¿ventana privada?).');
  }
  return actuales;
}

/**
 * Con qué calibración se imprime ahora: `{ nombre, cal, calibrada }`. Sin impresora activa, la de fábrica y
 * `calibrada: false` — la pantalla de imprimir lo dice en voz alta, porque la primera impresión sin calibrar sale
 * corrida seguro.
 */
export function calibracionActiva(almacen) {
  const { activa, impresoras } = leerCalibraciones(almacen);
  if (!activa) return { nombre: null, cal: { ...CALIBRACION_DE_FABRICA }, calibrada: false };
  return { nombre: activa, cal: { ...impresoras[activa] }, calibrada: true };
}
