// Pruebas de la hoja del contrato sobre el papel preimpreso (nucleo/hojaContrato.js, §8 del diseño).
//
// QUÉ CUBREN Y QUÉ NO. Esto prueba las cuentas: de dónde sale cada milímetro (la cuadrícula contra lo que Excel
// imprimió de verdad), cómo se escriben las fechas, cómo se corre toda la hoja y cómo se guarda ese ajuste. NO
// prueba que un papel salga alineado con el formulario del dueño: eso solo se ve con una impresora y el papel
// delante. Lo que sí puede probar es la mitad que se puede equivocar en silencio: que la copia de la cuadrícula que
// usa el sistema siga siendo la que se midió, y que cada campo caiga donde Excel dibuja su casilla.
//
// Los números de comparación no salen de este código: son las líneas y los recortes de texto que Excel dejó en el
// PDF (analisis/imp-contrato/*.json, medidos con medir_cuadricula.py y medir_texto.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PAPEL, ESCALA_EXCEL, MM_POR_UNIDAD, MM_POR_UNIDAD_FILA, ESTIRADO_DE_FILAS, ORIGEN_MM, ANCHOS, ALTOS, HOJA_UNIDADES, HOJA_MM, CAMPOS, cajaDelCampo,
  cajaDeRango, campoPorId, camposQueSeImprimen, fechaParaPapel, textoSeSale, huecosDeLado, acomodoDeTexto,
  ESCALA_QUE_CABE, CALIBRACION_DE_FABRICA, LIMITES, PASOS, calibracionValida, limitar, aplicarTecla,
  cajaEnPapel, transformacionCss, textoDeCalibracion, TARIFAS_DEL_PAPEL, camposFueraDelPapel, PAPELES, PAPEL_POR_OMISION, papelDe,
  CLAVE_DE_CALIBRACIONES, leerCalibraciones, guardarCalibracion, calibracionActiva, SELLO_DE_CUADRICULA,
} from '../js/nucleo/hojaContrato.js';

const leerJson = (ruta) => JSON.parse(readFileSync(new URL(ruta, import.meta.url), 'utf8'));
const cuadricula = leerJson('../analisis/imp-contrato/cuadricula.json');
const textoMedido = leerJson('../analisis/imp-contrato/texto-medido.json');
const camposDeExcel = leerJson('../analisis/imp-contrato/campos-excel.json');
const montoContable = leerJson('../analisis/imp-contrato/monto-contable-medido.json');

const cerca = (real, esperado, tolerancia, mensaje) => assert.ok(
  Math.abs(real - esperado) <= tolerancia,
  `${mensaje ?? ''} esperaba ${esperado} ± ${tolerancia} y salió ${real}`,
);

// ---------------------------------------------------------------------------
// La cuadrícula: la copia del sistema contra lo que Excel imprimió.
// ---------------------------------------------------------------------------

test('ANCHOS y ALTOS son exactamente los de analisis/imp-contrato/cuadricula.json', () => {
  assert.deepEqual(ANCHOS, cuadricula.anchosUnidades, 'ancho de cada columna');
  const altos = Object.fromEntries(Object.entries(cuadricula.alturasUnidades).map(([fila, alto]) => [Number(fila), alto]));
  assert.deepEqual(ALTOS, altos, 'alto de cada fila');
});

test('la escala, el origen y los milímetros por unidad son los medidos', () => {
  assert.equal(ESCALA_EXCEL, cuadricula.escala);
  assert.deepEqual(ORIGEN_MM, cuadricula.origenPapelMm);
  // `cuadricula.json` guarda UNA sola conversión, la de los puntos: es la de las FILAS. Los anchos de columna
  // vienen de Excel en píxeles y van con la suya (ver MM_POR_UNIDAD, 7 de diciembre de 2026).
  cerca(MM_POR_UNIDAD_FILA, cuadricula.mmPorUnidad, 0.00001, 'mm por unidad de fila');
  // 0.89 de escala, 25.4 mm la pulgada: 72 puntos para las filas, 96 píxeles para las columnas. A mano.
  cerca(MM_POR_UNIDAD_FILA, 0.314, 0.0005, 'filas, a mano');
  cerca(MM_POR_UNIDAD, 0.2355, 0.0005, 'columnas, a mano');
  cerca(MM_POR_UNIDAD_FILA / MM_POR_UNIDAD, 96 / 72, 0.00001, 'la razón entre las dos es la de sus unidades');
});

test('la cuadrícula sale de las líneas que Excel dibujó, no de una copia a mano', () => {
  // Las líneas del PDF, en puntos. Una unidad son 0.89 puntos: el ancho de cada columna es la distancia entre dos
  // líneas verticales y el alto de cada fila, la que hay entre dos horizontales.
  const { pagina1, pagina2 } = cuadricula.lineasMedidasPt;
  const unidades = (a, b) => Math.round(Math.abs(b - a) / cuadricula.escala);

  // Página 1: A–V (M está oculta y no deja línea). Página 2: W–Z.
  const columnas1 = 'ABCDEFGHIJKLNOPQRSTUV'.split('');
  assert.equal(pagina1.v.length, columnas1.length + 1);
  columnas1.forEach((col, i) => assert.equal(ANCHOS[col], unidades(pagina1.v[i], pagina1.v[i + 1]), `columna ${col}`));
  const columnas2 = 'WXYZ'.split('');
  assert.equal(pagina2.v.length, columnas2.length + 1);
  columnas2.forEach((col, i) => assert.equal(ANCHOS[col], unidades(pagina2.v[i], pagina2.v[i + 1]), `columna ${col}`));

  // Filas: las 4 ocultas (18, 52, 54, 55) no dejan línea.
  const visibles = Array.from({ length: 60 }, (_v, i) => i + 1).filter((f) => ![18, 52, 54, 55].includes(f));
  assert.equal(pagina1.h.length, visibles.length + 1);
  visibles.forEach((fila, i) => assert.equal(ALTOS[fila], unidades(pagina1.h[i], pagina1.h[i + 1]), `fila ${fila}`));
});

test('la columna M y las filas 18, 52, 54 y 55 están ocultas y valen 0', () => {
  assert.equal(ANCHOS.M, 0);
  for (const fila of [18, 52, 54, 55]) assert.equal(ALTOS[fila], 0, `fila ${fila}`);
  // y ninguna otra vale 0
  assert.deepEqual(Object.entries(ANCHOS).filter(([, v]) => v === 0).map(([k]) => k), ['M']);
  assert.deepEqual(Object.entries(ALTOS).filter(([, v]) => v === 0).map(([k]) => Number(k)), [18, 52, 54, 55]);
});

test('el papel es la carta: 8.5 × 11 pulgadas', () => {
  cerca(PAPEL.anchoMm, 8.5 * 25.4, 0.001);
  cerca(PAPEL.altoMm, 11 * 25.4, 0.001);
});

test('la hoja entera mide 797 píxeles × 749 puntos: 187.7 × 235.2 mm, y CABE en el papel', () => {
  assert.deepEqual(HOJA_UNIDADES, { ancho: 797, alto: 749 });
  cerca(HOJA_MM.ancho, 187.68, 0.01, 'ancho');
  cerca(HOJA_MM.alto, 235.17, 0.01, 'alto');
  // Lo contrario de lo que se creía hasta el 7 de diciembre de 2026: a tamaño de Excel la hoja SÍ cabe. Lo que
  // no cabía era la hoja mal medida, con los píxeles de las columnas tratados como puntos.
  assert.ok(HOJA_MM.ancho < PAPEL.anchoMm - ORIGEN_MM.x, 'cabe a lo ancho, a su tamaño');
});

// ---------------------------------------------------------------------------
// cajaDeRango
// ---------------------------------------------------------------------------

test('cajaDeRango: una celda sola', () => {
  // El alto NO sale de los mismos milímetros que el ancho: las filas van estiradas por ESTIRADO_DE_FILAS,
  // medido contra su formulario (ver hojaContrato.js). 12 unidades de fila son 4.39 mm, no 3.77.
  // Ancho y alto NO salen de la misma regla: Excel guarda las columnas en píxeles (96 ppp) y las filas en
  // puntos (72 ppp). 33 píxeles son 7.77 mm; 12 puntos son 3.77. (Ver MM_POR_UNIDAD, 7 de diciembre de 2026.)
  assert.deepEqual(cajaDeRango('A1'), { x: 0, y: 0, ancho: 7.77, alto: 3.77 });
  // Z60: la última; su borde derecho y su borde de abajo son los de la hoja entera.
  const z60 = cajaDeRango('Z60');
  cerca(z60.x + z60.ancho, HOJA_MM.ancho, 0.01, 'borde derecho de Z60');
  cerca(z60.y + z60.alto, HOJA_MM.alto, 0.01, 'borde de abajo de Z60');
});

test('cajaDeRango: un rango combinado', () => {
  // N4:Q5. A mano: N empieza tras 386 unidades (A–L; M está oculta) y Q termina en 494; la fila 4 empieza tras
  // 12 + 15 + 16 = 43 unidades y las filas 4 y 5 suman 17 + 15 = 32.
  const n4q5 = cajaDeRango('N4:Q5');
  cerca(n4q5.x, 386 * MM_POR_UNIDAD, 0.06);
  cerca(n4q5.ancho, (494 - 386) * MM_POR_UNIDAD, 0.06);
  cerca(n4q5.y, 43 * MM_POR_UNIDAD_FILA, 0.03);
  cerca(n4q5.alto, 32 * MM_POR_UNIDAD_FILA, 0.03);
  assert.deepEqual(n4q5, { x: 90.89, y: 13.5, ancho: 25.43, alto: 10.05 });
});

test('cajaDeRango: un rango que cruza la columna oculta M no la cuenta', () => {
  // A10:M10 mide lo mismo que A10:L10 (M no tiene ancho)
  assert.deepEqual(cajaDeRango('A10:M10'), cajaDeRango('A10:L10'));
  // y L10:N10 es L, nada y N
  const l10n10 = cajaDeRango('L10:N10');
  cerca(l10n10.ancho, (20 + 0 + 21) * MM_POR_UNIDAD, 0.01);
});

test('cajaDeRango: una columna o una fila oculta SOLA no tiene caja y lanza', () => {
  assert.throws(() => cajaDeRango('M10'), /vacío/);
  assert.throws(() => cajaDeRango('A18'), /vacío/);
  assert.throws(() => cajaDeRango('A52'), /vacío/);
});

test('cajaDeRango: un rango escrito al revés lanza, no da una caja de ancho negativo', () => {
  assert.throws(() => cajaDeRango('Q5:N4'), /al revés/);
  assert.throws(() => cajaDeRango('Q4:N4'), /al revés/);
  assert.throws(() => cajaDeRango('N5:N4'), /al revés/);
});

test('cajaDeRango: una columna o una fila que no existe en la hoja lanza', () => {
  assert.throws(() => cajaDeRango('AA1'), /Columna desconocida: AA/);
  assert.throws(() => cajaDeRango('A61'), /Fila desconocida: 61/);
  assert.throws(() => cajaDeRango('A0'), /Fila desconocida: 0/);
  assert.throws(() => cajaDeRango('A1:AA2'), /Columna desconocida/);
});

test('cajaDeRango: lo que no es un rango lanza con un mensaje en español', () => {
  for (const malo of ['', undefined, null, 'a1', 'N4:', ':Q5', 'N4:Q5:R6', 'N', '4', 'N 4', 'N4-Q5', 42, {}]) {
    assert.throws(() => cajaDeRango(malo), /Rango de celdas inválido/, `«${String(malo)}»`);
  }
});

// ---------------------------------------------------------------------------
// La tabla de campos contra lo que Excel imprimió
// ---------------------------------------------------------------------------

test('cada campo cae donde Excel recorta su texto (62 celdas medidas en el PDF)', () => {
  // Excel recorta el texto a su casilla, una unidad adentro por la izquierda y por arriba (el grosor de la línea).
  // El borde derecho y el de abajo coinciden con los de la casilla. Estos recortes salen del PDF, no de este código.
  //
  // A LO ALTO la comparación se deshace el ESTIRADO_DE_FILAS antes de comparar: desde el 4 de diciembre de 2026
  // `cajaDeRango` ya no devuelve la geometría del PDF de Excel, sino la del FORMULARIO (las columnas del Excel y
  // las filas del papel, que son 16 % más altas). Quitando el estirado tiene que volver a ser, al milímetro, la
  // que se midió en el PDF: así esta prueba sigue cuidando que la cuadrícula no se toque por descuido.
  const u = MM_POR_UNIDAD_FILA;
  let comparados = 0;
  for (const campo of CAMPOS) {
    const medido = textoMedido[campo.rango.split(':')[0]];
    if (!medido) continue; // los textos fijos de Excel no son fórmulas y no se marcaron en el PDF
    const caja = cajaDeRango(campo.rango);
    // El PDF se midió tratando TODO como puntos, también las columnas. Para comparar se vuelve a esa regla
    // multiplicando lo horizontal por 96/72; lo vertical ya estaba en puntos y no se toca.
    const cajaX = caja.x * ESTIRADO_DE_FILAS;
    const cajaAncho = caja.ancho * ESTIRADO_DE_FILAS;
    const m = medido.casillaMm;
    cerca(m.x - cajaX, u, 0.05, `${campo.id}: borde izquierdo`);
    cerca(m.y - caja.y, u, 0.05, `${campo.id}: borde de arriba`);
    cerca((m.x + m.ancho) - (cajaX + cajaAncho), 0, 0.05, `${campo.id}: borde derecho`);
    cerca((m.y + m.alto) - (caja.y + caja.alto), 0, 0.05, `${campo.id}: borde de abajo`);
    comparados += 1;
  }
  assert.ok(comparados >= 60, `solo se compararon ${comparados} campos`);
});

test('el tamaño de letra de cada campo es el que Excel imprime (su tamaño por 0.89)', () => {
  for (const campo of CAMPOS) {
    const medido = textoMedido[campo.rango.split(':')[0]];
    if (!medido) continue;
    cerca(campo.pt * ESCALA_EXCEL, medido.pt, 0.02, `${campo.id}: puntos`);
  }
});

test('los campos de letra BLANCA en Excel son exactamente los que lo dicen, y todos se imprimen por decisión del dueño', () => {
  const blancasEnExcel = new Set(Object.entries(textoMedido).filter(([, v]) => v.blanca).map(([celda]) => celda));
  assert.equal(blancasEnExcel.size, 11, 'Excel imprime 11 celdas en blanco, no más');
  const marcadas = CAMPOS.filter((c) => c.blancaEnExcel);
  const celdasMarcadas = new Set(marcadas.map((c) => c.rango.split(':')[0]));
  for (const celda of celdasMarcadas) assert.ok(blancasEnExcel.has(celda), `${celda} está marcada como blanca pero Excel la imprime visible`);
  // Las dos blancas que NO están en la tabla, y por qué: E27 es la ciudad adicional (el dueño dijo el 3 de octubre que la
  // segunda dirección no se imprime) e I27 es un 0 fijo que no significa nada.
  const faltan = [...blancasEnExcel].filter((celda) => !celdasMarcadas.has(celda)).sort();
  assert.deepEqual(faltan, ['E27', 'I27']);
  assert.equal(marcadas.length, 9);
  for (const c of marcadas) {
    assert.notEqual(c.imprime, false, `${c.id}: el dueño decidió que se imprima`);
    // la decisión queda escrita donde se lee, con su fecha: «¿por qué sale el kilometraje aquí?» tiene respuesta en el código
    assert.match(c.nota, /14 de octubre de 2026/, c.id);
    assert.match(c.nota, /NO se veía en el papel que firma el cliente/, c.id);
  }
  assert.deepEqual(marcadas.map((c) => c.id).sort(), [
    'conductorNombre', 'deducibleBajo', 'kmSalida', 'licenciaExpira', 'seguroMenores', 'seguroPai', 'tarjeta2Autorizacion',
    'variosDescripcion', 'variosPrecio',
  ]);
});

test('los diez rótulos de Excel (ocho textos distintos: «EXPIRA:» y «CODIGO CBC» van dos veces) se imprimen, con su razón escrita', () => {
  const esperado = {
    etiquetaAcepto: 'ACEPTO LOS CARGOS A MI TARJETA NUMERO',
    etiquetaCodigo: 'CODIGO',
    etiquetaTarjeta1: 'TARJETA 1  No:',
    etiquetaExpira1: 'EXPIRA:',
    etiquetaExpira2: 'EXPIRA:',
    etiquetaCbc1: 'CODIGO CBC',
    etiquetaCbc2: 'CODIGO CBC',
    etiquetaBanco: 'BANCO EMISOR',
    departamento: 'GUATEMALA',
    deducibleIva: ' + iva',
  };
  const rotulos = CAMPOS.filter((c) => c.tipo === 'etiqueta');
  assert.deepEqual(Object.fromEntries(rotulos.map((c) => [c.id, c.texto])), esperado);
  assert.equal(new Set(Object.values(esperado)).size, 8);
  assert.equal(rotulos.length, 10);
  for (const c of rotulos) {
    assert.notEqual(c.imprime, false, `${c.id} se imprime`);
    assert.equal(c.de, null, `${c.id}: es un texto fijo, no viene de ningún dato`);
    assert.match(c.nota, /14 de octubre de 2026/);
    assert.match(c.nota, /su papel NO trae este texto/, 'la razón es lo que dijo el dueño, no una suposición');
  }
  // los espacios de Excel se conservan: dos en «TARJETA 1  No:» y uno delante de « + iva»
  assert.ok(campoPorId('etiquetaTarjeta1').texto.includes('1  No'));
  assert.ok(campoPorId('deducibleIva').texto.startsWith(' + '));
});

test('lo que el sistema no guarda: cada decisión del 14 de octubre de 2026 está en la tabla, con su razón', () => {
  // a quién se factura: se teclea al imprimir
  for (const id of ['facturarNombre', 'facturarNit']) {
    const c = campoPorId(id);
    assert.equal(c.tecleado, true, id);
    assert.match(c.de, /lo teclea en la pantalla de imprimir; no se guarda/, id);
    assert.match(c.nota, /14 de octubre de 2026/);
    assert.match(c.nota, /ADR-001/);
  }
  // el lugar de entrada y las dos tarifas: precargados y corregibles
  assert.match(campoPorId('lugarEntrada').de, /`lugar`.*precargado/);
  assert.match(campoPorId('horaTardia').de, /TARIFAS_DEL_PAPEL\.horaTardia` \(Q150/);
  assert.match(campoPorId('combustiblePrecio').de, /TARIFAS_DEL_PAPEL\.galon` \(Q65/);
  for (const id of ['lugarEntrada', 'horaTardia', 'combustiblePrecio']) assert.match(campoPorId(id).nota, /14 de octubre de 2026/, id);
  // el código del cliente se queda vacío, y lo dice
  const codigo = campoPorId('codigoCliente');
  assert.equal(codigo.de, null);
  assert.match(codigo.nota, /14 de octubre de 2026: se queda vacío/);
  // y son los únicos sin fuente, salvo el segundo apellido y el segundo nombre: el sistema los guarda juntos con el primero
  // (`apellidos`, `nombres`) y la ficha no los separa; el texto completo sale en la casilla del primero
  // apellido2 y nombre2 salieron de esta lista el 7 de diciembre de 2026: el papel pide una casilla por
  // apellido y por nombre, y ahora se parten al imprimir (`nombresDelPapel`, nucleo/cliente.js).
  assert.deepEqual(CAMPOS.filter((c) => c.de === null && c.tipo !== 'etiqueta').map((c) => c.id).sort(), ['codigoCliente']);
  // tecleados: los dos de facturar y los dos CBC, y ningún otro
  assert.deepEqual(CAMPOS.filter((c) => c.tecleado).map((c) => c.id).sort(), ['facturarNit', 'facturarNombre', 'tarjeta1Cbc', 'tarjeta2Cbc']);
});

test('«PREPARADO POR (CODIGO)»: la casilla pide el código del empleado, y la tabla lo dice con su razón y su fecha', () => {
  const c = campoPorId('empleadoCodigo');
  assert.equal(c.de, '`empleadoCodigo`');
  assert.equal(c.etiqueta, 'Preparado por (código)');
  assert.equal(c.rango, 'T58:U59');
  assert.match(c.nota, /15 de octubre de 2026/);
  assert.match(c.nota, /«PREPARADO POR \(CODIGO\)»/);
  assert.match(c.nota, /mide 16 mm/);
  assert.match(c.nota, /Nunca el nombre/);
  assert.match(c.nota, /COMPUTADO POR \(CODIGO\)/, 'la casilla de al lado, que nadie llena, queda anotada');
  assert.ok(!CAMPOS.some((x) => x.id === 'rentadoPor'), 'el nombre del empleado ya no es un campo del papel');
});

test('ninguna casilla de dinero queda sin Q (16 de noviembre de 2026); LDW y PAI cuentan en su nota lo de su formulario y cómo estaban antes', () => {
  assert.deepEqual(CAMPOS.filter((c) => c.sinQ).map((c) => c.id), [], 'el dueño: «A todo lo que sea dinero ponle la Q.»');
  assert.deepEqual(CAMPOS.filter((c) => c.papelTraeLaQ).map((c) => c.id).sort(), ['seguro', 'seguroPai'], 'su formulario trae «LDW Q.» y «PAI Q.»');
  for (const [id, rotulo] of [['seguro', 'LDW'], ['seguroPai', 'PAI']]) {
    const c = campoPorId(id);
    assert.match(c.nota, /16 de noviembre de 2026/, id);
    assert.match(c.nota, /«A todo lo que sea dinero ponle la Q\.»/, id);
    assert.match(c.nota, /15 de octubre de 2026/, `${id}: la decisión de antes queda a la vista`);
    assert.match(c.nota, new RegExp(`«${rotulo} Q\\.»`), id);
    assert.match(c.nota, new RegExp(`«${rotulo} Q\\. Q150\\.00»`), `${id}: dice cómo va a leerse`);
  }
  assert.match(campoPorId('deducibleCopia').nota, /16 de noviembre de 2026/);
  assert.match(campoPorId('deducibleCopia').nota, /SIN la Q/, 'cuenta cómo estaba');
  for (const c of CAMPOS.filter((x) => x.papelTraeLaQ)) assert.equal(c.tipo, 'dinero', c.id);
});

test('contable: los seis montos cuya celda de Excel tiene el formato contable, y ninguno más; cada uno lo dice con su razón', () => {
  const contables = CAMPOS.filter((c) => c.contable).map((c) => c.id).sort();
  assert.deepEqual(contables, ['combustiblePrecio', 'horaTardia', 'seguro', 'seguroMenores', 'seguroTerceros', 'variosPrecio']);
  for (const id of contables) {
    const c = campoPorId(id);
    assert.equal(c.tipo, 'dinero', id);
    assert.match(c.nota, /FORMATO CONTABLE: su celda en Excel tiene el formato de número `_\("Q"\* #,##0\.00_\)`/, id);
    assert.match(c.nota, /la «Q» pegada al borde izquierdo de la casilla y el número pegado al derecho/, id);
  }
  // LDW: el papel ya trae «Q.» y Excel imprime la suya: queda dicho que se mire con el papel enfrente
  assert.match(campoPorId('seguro').nota, /OJO con «LDW Q\.»: Excel SÍ imprime su propia «Q»/);
  assert.match(campoPorId('seguro').nota, /el día de la calibración/);
  assert.ok(!campoPorId('seguro').sinQ);
  // los PAI y los demás, no: pegados
  for (const id of ['seguroPai', 'precioBase', 'deducible', 'seguroCopia', 'cartaPoderPrecio', 'deducibleBajo', 'tarjeta1Monto', 'tarjeta2Monto', 'deducibleCopia']) assert.ok(!campoPorId(id).contable, id);
});

test('contable: coincide, campo por campo, con el formato de número que trae el archivo de Excel', () => {
  let comparados = 0;
  for (const c of CAMPOS.filter((x) => x.tipo === 'dinero')) {
    const celda = camposDeExcel.find((e) => e.celda === c.rango.split(':')[0]);
    assert.ok(celda, `${c.id}: no está en campos-excel.json`);
    const contableEnExcel = celda.formato.startsWith('_("Q"*');
    assert.equal(Boolean(c.contable), contableEnExcel, `${c.id}: Excel dice «${celda.formato}»`);
    // los que no son contables, o llevan la Q pegada en su formato o no la llevan (la copia del deducible)
    if (!contableEnExcel) assert.match(celda.formato, /^("Q"#,##0\.00(;\[Red\]"Q"#,##0\.00)?|\[\$Q-100A\]#,##0\.00|0\.00)$/, c.id);
    comparados += 1;
  }
  assert.ok(comparados >= 14, `solo ${comparados}`);
});

test('contable: los huecos de la Q y del número son los que Excel deja en su PDF (medidos con los datos de ejemplo)', () => {
  const css = readFileSync(new URL('../css/contrato-papel.css', import.meta.url), 'utf8');
  const regla = /\.hc-t\.hc-contable \{[^}]*padding:\s*0 ([\d.]+)mm 0 ([\d.]+)mm;/.exec(css);
  assert.ok(regla, 'la regla de .hc-contable con su relleno');
  const relleno = { derecha: Number(regla[1]), izquierda: Number(regla[2]) };
  const RELLENO_DE_LA_CASILLA = 3 * MM_POR_UNIDAD; // lo que `.hc-campo` ya trae de cada lado
  const ANCHO_DIGITO = 1139 / 2048;
  const ANCHO_PUNTO = 569 / 2048;
  const medidas = Object.entries(montoContable);
  assert.equal(medidas.length, 4);
  let sumaIzq = 0;
  let sumaDer = 0;
  for (const [celda, m] of medidas) {
    assert.equal(campoPorId(m.campo).rango.split(':')[0], celda, `${m.campo} es la celda ${celda}`);
    assert.ok(campoPorId(m.campo).contable);
    const caja = cajaDeRango(campoPorId(m.campo).rango);
    // Lo medido en el PDF está en la regla de los puntos, también a lo ancho; la caja ya viene en píxeles.
    // Se comparan en la misma: se pasa la caja a puntos multiplicando por 96/72.
    const cajaX = caja.x * ESTIRADO_DE_FILAS;
    const cajaAncho = caja.ancho * ESTIRADO_DE_FILAS;
    const izquierda = m.qX - cajaX;
    const anchoDelNumero = ([...m.numero].filter((ch) => ch !== '.').length * ANCHO_DIGITO + ANCHO_PUNTO) * m.pt * (25.4 / 72);
    const derecha = (cajaX + cajaAncho) - (m.numeroX + anchoDelNumero);
    cerca(izquierda, 2.49, 0.06, `${celda}: la «Q» a 2.49 mm del borde izquierdo`);
    cerca(derecha, 2.2, 0.55, `${celda}: el número termina a ~2.2 mm del derecho`);
    sumaIzq += izquierda;
    sumaDer += derecha;
  }
  // El CSS reproduce esos huecos, ya en la unidad de las columnas: lo medido (en puntos) se pasa dividiendo.
  cerca(RELLENO_DE_LA_CASILLA + relleno.izquierda, (sumaIzq / 4) / ESTIRADO_DE_FILAS, 0.05, 'relleno izquierdo');
  cerca(RELLENO_DE_LA_CASILLA + relleno.derecha, (sumaDer / 4) / ESTIRADO_DE_FILAS, 0.2, 'relleno derecho');
});

test('TARIFAS_DEL_PAPEL: la hora tardía a Q150 y el galón a Q65, las del Excel, y nadie las puede cambiar en pleno vuelo', () => {
  assert.deepEqual({ ...TARIFAS_DEL_PAPEL }, { horaTardia: 150, galon: 65 });
  assert.ok(Object.isFrozen(TARIFAS_DEL_PAPEL));
  assert.throws(() => { 'use strict'; TARIFAS_DEL_PAPEL.horaTardia = 1; }, TypeError);
});

test('CAMPOS: ids únicos, rangos válidos y dentro de la hoja', () => {
  const ids = CAMPOS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'un id repetido');
  for (const c of CAMPOS) {
    const caja = cajaDeRango(c.rango);
    assert.ok(caja.x >= 0 && caja.y >= 0, `${c.id}: empieza fuera de la hoja`);
    assert.ok(caja.x + caja.ancho <= HOJA_MM.ancho + 0.01, `${c.id}: se sale por la derecha`);
    assert.ok(caja.y + caja.alto <= HOJA_MM.alto + 0.01, `${c.id}: se sale por abajo`);
  }
});

test('CAMPOS: ningún par de campos comparte una celda', () => {
  const celdasDe = (rango) => {
    const [a, b = a] = rango.split(':');
    const [, c1, f1] = /^([A-Z]+)(\d+)$/.exec(a);
    const [, c2, f2] = /^([A-Z]+)(\d+)$/.exec(b);
    const celdas = [];
    for (let col = c1.charCodeAt(0); col <= c2.charCodeAt(0); col++) {
      for (let fila = Number(f1); fila <= Number(f2); fila++) celdas.push(`${String.fromCharCode(col)}${fila}`);
    }
    return celdas;
  };
  const dueno = new Map();
  for (const c of CAMPOS) {
    for (const celda of celdasDe(c.rango)) {
      assert.ok(!dueno.has(celda), `${celda} la usan ${dueno.get(celda)} y ${c.id}`);
      dueno.set(celda, c.id);
    }
  }
});

test('CAMPOS: cada uno trae lo que la hoja necesita para dibujarlo', () => {
  const FUENTES = ['arial', 'narrow'];
  const ALINEA = ['left', 'center', 'right', 'general'];
  const VALINEA = ['top', 'center', 'bottom'];
  const TIPOS = ['texto', 'dinero', 'entero', 'fechaCorta', 'fechaLarga', 'fechaDoc', 'tarjeta', 'cbc', 'etiqueta'];
  for (const c of CAMPOS) {
    assert.ok(typeof c.etiqueta === 'string' && c.etiqueta, `${c.id}: sin etiqueta`);
    assert.ok(FUENTES.includes(c.fuente), `${c.id}: fuente ${c.fuente}`);
    assert.ok(ALINEA.includes(c.alinea), `${c.id}: alinea ${c.alinea}`);
    assert.ok(VALINEA.includes(c.valinea), `${c.id}: valinea ${c.valinea}`);
    assert.ok(TIPOS.includes(c.tipo), `${c.id}: tipo ${c.tipo}`);
    assert.ok(Number.isFinite(c.pt) && c.pt > 0, `${c.id}: pt`);
    assert.ok(c.de === null || (typeof c.de === 'string' && c.de), `${c.id}: «de» es un texto o null`);
    // un campo que el sistema no tiene dice por qué, y uno que no se imprime también
    if (c.de === null && c.tipo !== 'etiqueta') assert.ok(c.nota, `${c.id}: sin fuente y sin nota`);
    if (c.imprime === false) assert.ok(c.nota, `${c.id}: no se imprime y no dice por qué`);
    if (c.tipo === 'etiqueta') assert.ok(c.texto, `${c.id}: texto fijo sin texto`);
  }
});

test('campoPorId encuentra un campo y lanza con el id si no existe', () => {
  assert.equal(campoPorId('carroPlacas').rango, 'N8:Q9');
  assert.throws(() => campoPorId('placas'), /«placas»/);
  assert.throws(() => campoPorId(''), /No hay un campo/);
  assert.throws(() => campoPorId(undefined), /No hay un campo/);
  assert.throws(() => campoPorId('toString'), /No hay un campo/, 'un nombre del prototipo no es un campo');
});

test('camposQueSeImprimen: hoy se imprime TODO, y uno con imprime: false se deja fuera (el interruptor sigue en la tabla)', () => {
  const apagados = CAMPOS.filter((c) => c.imprime === false).map((c) => c.id);
  assert.deepEqual(apagados, [], 'desde el 16 de noviembre de 2026 ningún campo está apagado');
  assert.equal(camposQueSeImprimen().length, CAMPOS.length);
  const campo = campoPorId('kmSalida');
  try {
    campo.imprime = false;
    const salen = camposQueSeImprimen();
    assert.equal(salen.length, CAMPOS.length - 1);
    assert.ok(!salen.includes(campo));
  } finally {
    delete campo.imprime;
  }
  assert.equal(camposQueSeImprimen().length, CAMPOS.length);
});

test('el nivel del tanque SÍ se imprime: el «Yo lo escribo mejor» del 14 de octubre era sobre el formulario, y así lo corrigió el 16 de noviembre de 2026', () => {
  const nivel = campoPorId('combustibleSalida');
  assert.notEqual(nivel.imprime, false);
  assert.ok(camposQueSeImprimen().includes(nivel));
  // la nota deja a la vista el malentendido: lo que se entendió, lo que quiso decir, con sus palabras y sus fechas
  assert.match(nivel.nota, /16 de noviembre de 2026/);
  assert.match(nivel.nota, /14 de octubre de 2026/);
  assert.match(nivel.nota, /«Yo lo escribo mejor»/);
  assert.match(nivel.nota, /imprime: false/, 'la lectura equivocada queda a la vista, no se reescribe la historia');
  assert.match(nivel.nota, /Era un malentendido/);
  assert.match(nivel.nota, /«El combustible de salida sí lo tienes que imprimir\. Lo que yo quería era escribirlo en vez de que me desgloses en esa pestaña de opciones que me diste\.»/);
  assert.notEqual(campoPorId('combustiblePrecio').imprime, false, 'y no se confunde con el precio por galón');
});

test('la hora de entrada repite la de salida por decisión del dueño («Igual que el Excel»), no por una copia heredada', () => {
  const c = campoPorId('horaEntrada');
  assert.equal(c.de, '`horaSalida`');
  assert.match(c.nota, /14 de octubre de 2026/);
  assert.match(c.nota, /«Igual que el Excel»/);
  assert.match(c.nota, /Es decisión suya, no una copia heredada sin preguntar/);
});

test('la autorización de la tarjeta 1 es la única casilla DERIVADA: su posición no sale de una medición, y la tabla lo dice', () => {
  const aut = campoPorId('tarjeta1Autorizacion');
  assert.equal(aut.derivada, true);
  assert.match(aut.nota, /^DERIVADA, NO MEDIDA\./);
  assert.match(aut.nota, /14 de octubre de 2026/);
  assert.match(aut.nota, /único campo de la tabla que no sale de una medición/);
  assert.equal(aut.de, '`tarjetas[0].autorizacion`');
  assert.deepEqual(CAMPOS.filter((c) => c.derivada).map((c) => c.id), ['tarjeta1Autorizacion']);
  // Excel nunca imprimió nada en esa celda: no hay texto medido. Es la única de las que llevan dato en la que pasa
  // (los rótulos son texto fijo, no fórmulas, y tampoco están en el PDF de marcadores).
  const sinTextoMedido = CAMPOS.filter((c) => !textoMedido[c.rango.split(':')[0]]).map((c) => c.id).sort();
  const rotulos = CAMPOS.filter((c) => c.tipo === 'etiqueta').map((c) => c.id);
  assert.deepEqual(sinTextoMedido, [...rotulos, 'tarjeta1Autorizacion'].sort());
});

test('la autorización de la tarjeta 1 va en la celda combinada vacía de Excel, pegada al monto autorizado y al ras de la de la tarjeta 2', () => {
  const caja = cajaDeRango(campoPorId('tarjeta1Autorizacion').rango);
  assert.equal(campoPorId('tarjeta1Autorizacion').rango, 'M29:P31');
  assert.deepEqual(caja, { x: 90.89, y: 131.24, ancho: 15.78, alto: 12.56 });
  const monto = cajaDeRango(campoPorId('tarjeta1Monto').rango);
  cerca(caja.x + caja.ancho, monto.x, 0.02, 'termina donde empieza el monto autorizado');
  cerca(caja.y, monto.y, 0.001, 'en el mismo renglón del monto');
  cerca(caja.alto, monto.alto, 0.001);
  const aut2 = cajaDeRango(campoPorId('tarjeta2Autorizacion').rango);
  cerca(caja.x, aut2.x, 0.001, 'al ras de la autorización de la tarjeta 2, que sí está medida');
  // 0.02 mm de holgura: `cajaDeRango` redondea a centésimas, y con el estirado de filas los dos bordes caen en
  // 167.49 y 167.48. Es el redondeo, no un traslape: dos centésimas de milímetro no existen en papel.
  assert.ok(caja.y + caja.alto <= aut2.y + 0.02, 'arriba de la de la tarjeta 2');
  // y la columna M está oculta y vale 0: por eso el rango no es «M29» a secas
  assert.throws(() => cajaDeRango('M29'), /vacío/);
  // tiene la letra y la alineación de la autorización de la tarjeta 2 (que es lo que se derivó)
  for (const clave of ['fuente', 'pt', 'alinea', 'valinea']) assert.equal(campoPorId('tarjeta1Autorizacion')[clave], campoPorId('tarjeta2Autorizacion')[clave], clave);
});

test('el número de contrato no está en la tabla a propósito: viene preimpreso en la papelería del dueño', () => {
  // «yo pongo el número de contrato porque es el que está en las hojas membretadas»: ni Excel ni el sistema lo imprimen
  for (const c of CAMPOS) {
    assert.ok(!/`numero`/.test(c.de ?? ''), `${c.id} imprimiría el número de contrato`);
    assert.ok(!/n[úu]mero de contrato/i.test(`${c.etiqueta} ${c.texto ?? ''}`), c.id);
  }
});

// ---------------------------------------------------------------------------
// Fechas
// ---------------------------------------------------------------------------

test('fechaParaPapel: formato corto (20-08-26)', () => {
  assert.equal(fechaParaPapel('2026-08-20', 'corta'), '20-08-26');
  assert.equal(fechaParaPapel('2026-01-05', 'corta'), '05-01-26');
  assert.equal(fechaParaPapel('2099-12-31', 'corta'), '31-12-99');
  assert.equal(fechaParaPapel('2000-02-29', 'corta'), '29-02-00');
});

test('fechaParaPapel: formato largo, con nueve espacios entre las casillas DD / MM / AAAA', () => {
  const texto = fechaParaPapel('1990-03-15', 'larga');
  assert.equal(texto, '15         03         1990');
  assert.match(texto, /^15 {9}03 {9}1990$/);
});

test('fechaParaPapel: formato de documento, con dos y cuatro espacios', () => {
  const texto = fechaParaPapel('2031-11-02', 'doc');
  assert.equal(texto, '02  11    31');
  assert.match(texto, /^02 {2}11 {4}31$/);
});

test('fechaParaPapel: lo vacío o imposible sale en blanco, nunca «NaN» ni «undefined»', () => {
  const malas = ['', undefined, null, '2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31', '2026-06-00', '20260820', '2026-8-2',
    '26-08-20', 'ayer', ' 2026-08-20', '2026-08-20 ', 12345, {}, [], true, '2023-02-29', '1900-02-29', '2100-02-29'];
  for (const mala of malas) {
    for (const formato of ['corta', 'larga', 'doc']) {
      assert.equal(fechaParaPapel(mala, formato), '', `${JSON.stringify(mala)} en ${formato}`);
    }
  }
  // los años bisiestos de verdad sí
  assert.equal(fechaParaPapel('2024-02-29', 'corta'), '29-02-24');
  assert.equal(fechaParaPapel('2000-02-29', 'corta'), '29-02-00');
});

test('fechaParaPapel: un formato que no existe lanza (no se imprime una fecha con otro formato)', () => {
  assert.throws(() => fechaParaPapel('2026-08-20', 'media'), /Formato de fecha desconocido: «media»/);
  assert.throws(() => fechaParaPapel('2026-08-20'), /Formato de fecha desconocido/);
});

test('fechaParaPapel no usa Date ni el reloj: un día de renta no se mueve por la zona horaria', () => {
  const FechaReal = globalThis.Date;
  globalThis.Date = new Proxy(FechaReal, {
    construct() { throw new Error('se usó new Date'); },
    get(objetivo, propiedad) {
      if (propiedad === 'now' || propiedad === 'UTC' || propiedad === 'parse') throw new Error(`se usó Date.${String(propiedad)}`);
      return objetivo[propiedad];
    },
  });
  try {
    assert.equal(fechaParaPapel('2026-03-08', 'corta'), '08-03-26');
    assert.equal(fechaParaPapel('2026-11-01', 'larga'), '01         11         2026');
    assert.equal(fechaParaPapel('2026-02-30', 'doc'), '');
  } finally {
    globalThis.Date = FechaReal;
  }
});

// ---------------------------------------------------------------------------
// ¿Cabe el texto en su casilla?
// ---------------------------------------------------------------------------

// Campos de juguete con su propio rango, para no depender de lo que diga la tabla real.
const sinAjuste = { rango: 'N8:Q9', pt: 12, fuente: 'arial', ajusta: false };   // 33.9 mm de ancho
const conAjuste = { rango: 'A25:L26', pt: 8, fuente: 'arial', ajusta: true };   // 120.9 × 5.0 mm

test('textoSeSale: vacío, en blanco o ausente nunca se sale', () => {
  for (const nada of ['', '   ', null, undefined]) assert.equal(textoSeSale(sinAjuste, nada), false, JSON.stringify(nada));
  // aunque sean muchos espacios: no hay nada que se salga
  assert.equal(textoSeSale(sinAjuste, ' '.repeat(60)), false);
  assert.equal(textoSeSale(conAjuste, '\n'.repeat(60)), false);
});

test('textoSeSale: sin ajuste, se sale cuando el largo pasa del ancho útil', () => {
  // Desde el estirado de filas la letra es 16 % más grande, así que caben menos letras en el mismo ancho.
  assert.equal(textoSeSale(sinAjuste, 'P-234IFN'), false);
  assert.equal(textoSeSale(sinAjuste, 'A'.repeat(11)), false);
  assert.equal(textoSeSale(sinAjuste, 'A'.repeat(12)), true);
});

test('textoSeSale: con ajuste baja de renglón y solo se sale si no caben los renglones de alto', () => {
  assert.equal(textoSeSale(conAjuste, 'x'.repeat(60)), false, 'un renglón cabe');
  assert.equal(textoSeSale(conAjuste, 'x'.repeat(150)), true, 'dos renglones no caben en el alto de la casilla');
});

test('textoSeSale: Arial Narrow gasta menos ancho que Arial', () => {
  const texto = 'A'.repeat(12);
  assert.equal(textoSeSale({ ...sinAjuste, fuente: 'arial' }, texto), true);
  assert.equal(textoSeSale({ ...sinAjuste, fuente: 'narrow' }, texto), false);
});

test('textoSeSale: un número o cualquier valor se mira como texto', () => {
  assert.equal(textoSeSale(sinAjuste, 12345), false);
  assert.equal(textoSeSale(sinAjuste, 'A'.repeat(40)), true);
});

// ---------------------------------------------------------------------------
// Para qué lado se le deja crecer al texto que no cabe
// ---------------------------------------------------------------------------

test('ninguna casilla se traslapa con otra: a lo más se tocan en el borde', () => {
  const cajas = camposQueSeImprimen().map((c) => ({ id: c.id, caja: cajaDeRango(c.rango) }));
  const traslapes = [];
  for (let i = 0; i < cajas.length; i++) {
    for (let j = i + 1; j < cajas.length; j++) {
      const a = cajas[i].caja;
      const b = cajas[j].caja;
      const x = Math.min(a.x + a.ancho, b.x + b.ancho) - Math.max(a.x, b.x);
      const y = Math.min(a.y + a.alto, b.y + b.alto) - Math.max(a.y, b.y);
      // 0.02 mm es el redondeo a dos decimales de dos cajas pegadas, no un traslape.
      if (x > 0.02 && y > 0.02) traslapes.push(`${cajas[i].id} × ${cajas[j].id} (${x.toFixed(2)} × ${y.toFixed(2)} mm)`);
    }
  }
  assert.deepEqual(traslapes, [], 'dos datos caerían uno encima del otro');
});

test('huecosDeLado: el combustible tiene la fecha de nacimiento pegada a la izquierda y hueco a la derecha', () => {
  const h = huecosDeLado(campoPorId('combustibleSalida'));
  assert.equal(h.izquierda, 0);
  assert.equal(h.vecinoIzquierda, 'fechaNacimiento');
  assert.ok(h.derecha > 30, `a la derecha tiene ${h.derecha} mm`);
  assert.equal(h.vecinoDerecha, 'deducibleBajo');
});

test('huecosDeLado: sin vecino de lado, el hueco llega hasta el borde de la hoja', () => {
  const h = huecosDeLado(campoPorId('empleadoCodigo'));
  assert.equal(h.vecinoIzquierda, null);
  assert.equal(h.vecinoDerecha, null);
  const caja = cajaDeRango(campoPorId('empleadoCodigo').rango);
  assert.equal(h.izquierda, Math.round(caja.x * 100) / 100);
  assert.equal(h.derecha, Math.round((HOJA_MM.ancho - caja.x - caja.ancho) * 100) / 100);
});

test('huecosDeLado: una casilla de otros renglones no estorba, aunque esté al lado', () => {
  // apellido1 (B15:H16) y apellido2 (B17:I17) solo se tocan de arriba abajo: no son vecinos de lado.
  const h = huecosDeLado(campoPorId('apellido1'));
  assert.notEqual(h.vecinoIzquierda, 'apellido2');
  assert.notEqual(h.vecinoDerecha, 'apellido2');
});

test('acomodoDeTexto: lo que cabe se queda con la alineación de su celda de Excel', () => {
  for (const campo of camposQueSeImprimen()) {
    const a = acomodoDeTexto(campo, 'X');
    assert.equal(a.alinea, campo.alinea, campo.id);
    assert.equal(a.sobraMm, 0, campo.id);
    assert.equal(a.pisa, null, campo.id);
    assert.equal(a.seCorta, false, campo.id);
  }
});

test('acomodoDeTexto: en blanco no mueve nada', () => {
  for (const nada of ['', '   ', null, undefined]) {
    assert.deepEqual(
      acomodoDeTexto(campoPorId('combustibleSalida'), nada),
      { alinea: 'center', sobraMm: 0, pisa: null, seCorta: false },
      JSON.stringify(nada),
    );
  }
});

test('acomodoDeTexto: el combustible largo se ancla a la izquierda para crecer LEJOS de la fecha de nacimiento', () => {
  const campo = campoPorId('combustibleSalida');
  // Decisión del dueño del 16 de noviembre de 2026: «no importa que la palabra FULL se salga un poquito de los cuadros».
  // «FULL» cabe; una frase no, y centrada le caería encima a la fecha de nacimiento, que está pegada a su izquierda.
  assert.equal(acomodoDeTexto(campo, 'FULL').alinea, 'center');
  // «LLENO» ya no cabe centrado: la casilla mide 9.6 mm de ancho, no los 12.9 que daba la cuadrícula con los
  // píxeles tratados como puntos (7 de diciembre de 2026). Se ancla a la izquierda, que es lejos de la fecha.
  assert.equal(acomodoDeTexto(campo, 'LLENO').alinea, 'left');
  const frase = acomodoDeTexto(campo, 'FULL, falta una rayita');
  assert.equal(frase.alinea, 'left');
  assert.ok(frase.sobraMm > 0);
  assert.equal(frase.pisa, null, 'lo que sobra cae en hueco libre');
  assert.equal(frase.seCorta, false);
});

test('acomodoDeTexto: con hueco a los dos lados se queda centrado, aunque se salga', () => {
  const a = acomodoDeTexto(campoPorId('empleadoCodigo'), 'ANA-LOPEZ-2026');
  assert.equal(a.alinea, 'center');
  assert.ok(a.sobraMm > 0);
  assert.equal(a.pisa, null);
  assert.equal(a.seCorta, false);
});

test('acomodoDeTexto: `pisa` dice sobre qué casilla caería lo que sobra', () => {
  // La nacionalidad tiene la fecha de nacimiento pegada a su derecha y nada de hueco a la izquierda.
  const a = acomodoDeTexto(campoPorId('nacionalidad'), 'N'.repeat(30));
  assert.equal(a.pisa, 'fechaNacimiento');
  assert.equal(a.seCorta, false);
  // La hora de salida es la última columna de la hoja y no tiene hueco de ningún lado: lo que sobra no cae
  // sobre otra casilla, se va del papel. Eso es lo que hay que avisar.
  const hora = acomodoDeTexto(campoPorId('horaSalida'), '10:30 DE LA MAÑANA');
  assert.equal(hora.pisa, null);
  assert.equal(hora.seCorta, true);
});

test('acomodoDeTexto: `seCorta` cuando lo que sobra se pasa del borde de la hoja y no hay vecino', () => {
  const a = acomodoDeTexto(campoPorId('empleadoCodigo'), 'A'.repeat(200));
  assert.equal(a.pisa, null);
  assert.equal(a.seCorta, true);
});

test('acomodoDeTexto: los textos fijos de Excel y los que bajan de renglón nunca se mueven', () => {
  // «EXPIRA:» se sale de su celda a propósito, hacia la de al lado, que en Excel está vacía: así está medido.
  const etiqueta = campoPorId('etiquetaExpira1');
  assert.deepEqual(
    acomodoDeTexto(etiqueta, 'X'.repeat(80)),
    { alinea: etiqueta.alinea, sobraMm: 0, pisa: null, seCorta: false },
  );
  // Un campo con `ajusta` no crece de ancho: baja de renglón.
  const conAjusteReal = campoPorId('direccion');
  assert.deepEqual(
    acomodoDeTexto(conAjusteReal, 'X'.repeat(300)),
    { alinea: conAjusteReal.alinea, sobraMm: 0, pisa: null, seCorta: false },
  );
});

// ---------------------------------------------------------------------------
// La calibración: un solo corrimiento y un tamaño para toda la hoja
// ---------------------------------------------------------------------------

const BASE = { dx: 0, dy: 0, escala: 1 };

test('ESCALA_QUE_CABE es la más grande, en centésimas, con la que la hoja cabe en la carta entre los márgenes de Excel', () => {
  const caben = (escala) => ORIGEN_MM.x + (escala * HOJA_MM.ancho) + 5 <= PAPEL.anchoMm;
  assert.equal(caben(ESCALA_QUE_CABE), true);
  assert.equal(caben(ESCALA_QUE_CABE + 0.01), false, 'una centésima más ya no cabe');
  // Desde el 4 de diciembre de 2026 la de fábrica NO es un valor inventado para que quepa: son las medidas de
  // las fotos del formulario del dueño (ver el comentario en hojaContrato.js). Por eso ya no vale ESCALA_QUE_CABE.
  assert.deepEqual({ ...CALIBRACION_DE_FABRICA }, { dx: -4.9, dy: 26.5, escala: 1 });
  assert.equal(CALIBRACION_DE_FABRICA.escala, 1, 'a su tamaño: «no cambies tamaño de hoja», dijo él');
  assert.ok(Object.isFrozen(CALIBRACION_DE_FABRICA), 'nadie puede cambiar la de fábrica por descuido');
  assert.ok(calibracionValida(CALIBRACION_DE_FABRICA));
});

test('calibracionValida: tres números dentro de lo posible, con los extremos incluidos', () => {
  assert.equal(calibracionValida(BASE), true);
  assert.equal(calibracionValida({ dx: 40, dy: -40, escala: 1.2 }), true);
  assert.equal(calibracionValida({ dx: -40, dy: 40, escala: 0.5 }), true);
  assert.equal(calibracionValida({ dx: 40.001, dy: 0, escala: 1 }), false);
  assert.equal(calibracionValida({ dx: 0, dy: -40.001, escala: 1 }), false);
  assert.equal(calibracionValida({ dx: 0, dy: 0, escala: 1.201 }), false);
  assert.equal(calibracionValida({ dx: 0, dy: 0, escala: 0.499 }), false);
  for (const mala of [null, undefined, 'x', 7, [], {}, { dx: 0, dy: 0 }, { dx: '1', dy: 0, escala: 1 },
    { dx: NaN, dy: 0, escala: 1 }, { dx: 0, dy: Infinity, escala: 1 }, { dx: 0, dy: 0, escala: null }]) {
    assert.equal(calibracionValida(mala), false, JSON.stringify(mala));
  }
});

test('aplicarTecla: las flechas mueven la hoja medio milímetro; ← y ↑ son negativos', () => {
  assert.deepEqual(aplicarTecla(BASE, { key: 'ArrowRight' }), { dx: 0.5, dy: 0, escala: 1 });
  assert.deepEqual(aplicarTecla(BASE, { key: 'ArrowLeft' }), { dx: -0.5, dy: 0, escala: 1 });
  assert.deepEqual(aplicarTecla(BASE, { key: 'ArrowDown' }), { dx: 0, dy: 0.5, escala: 1 });
  assert.deepEqual(aplicarTecla(BASE, { key: 'ArrowUp' }), { dx: 0, dy: -0.5, escala: 1 });
});

test('aplicarTecla: Shift es fino (0.1 mm), Ctrl o Cmd es grueso (5 mm), y Shift gana si vienen los dos', () => {
  assert.equal(aplicarTecla(BASE, { key: 'ArrowRight', shiftKey: true }).dx, 0.1);
  assert.equal(aplicarTecla(BASE, { key: 'ArrowRight', ctrlKey: true }).dx, 5);
  assert.equal(aplicarTecla(BASE, { key: 'ArrowRight', metaKey: true }).dx, 5);
  assert.equal(aplicarTecla(BASE, { key: 'ArrowRight', shiftKey: true, ctrlKey: true }).dx, 0.1);
  assert.deepEqual(PASOS.normal, { mm: 0.5, escala: 0.005 });
});

test('aplicarTecla: + y − (y = y _, que es lo que dan con Shift) cambian el tamaño', () => {
  assert.equal(aplicarTecla(BASE, { key: '+' }).escala, 1.005);
  assert.equal(aplicarTecla(BASE, { key: '=' }).escala, 1.005);
  assert.equal(aplicarTecla(BASE, { key: '-' }).escala, 0.995);
  assert.equal(aplicarTecla(BASE, { key: '_' }).escala, 0.995);
  assert.equal(aplicarTecla(BASE, { key: '+', shiftKey: true }).escala, 1.001);
  assert.equal(aplicarTecla(BASE, { key: '+', ctrlKey: true }).escala, 1.05);
  // el tamaño no mueve la hoja y la flecha no cambia el tamaño
  assert.equal(aplicarTecla(BASE, { key: '+' }).dx, 0);
  assert.equal(aplicarTecla(BASE, { key: 'ArrowRight' }).escala, 1);
});

test('aplicarTecla: una tecla que no es de calibrar devuelve null (la pantalla no se traga teclas ajenas)', () => {
  for (const key of ['a', 'Enter', 'Tab', ' ', 'Escape', 'ArrowRightt', 'Home', '', undefined]) {
    assert.equal(aplicarTecla(BASE, { key }), null, String(key));
  }
  assert.equal(aplicarTecla(BASE), null);
  assert.equal(aplicarTecla(BASE, {}), null);
});

test('aplicarTecla: se detiene en los límites por los dos extremos, sin pasarse con el paso grueso', () => {
  assert.equal(aplicarTecla({ dx: 39.8, dy: 0, escala: 1 }, { key: 'ArrowRight', ctrlKey: true }).dx, LIMITES.dx[1]);
  assert.equal(aplicarTecla({ dx: -39.8, dy: 0, escala: 1 }, { key: 'ArrowLeft', ctrlKey: true }).dx, LIMITES.dx[0]);
  assert.equal(aplicarTecla({ dx: 0, dy: 39.8, escala: 1 }, { key: 'ArrowDown', ctrlKey: true }).dy, LIMITES.dy[1]);
  assert.equal(aplicarTecla({ dx: 0, dy: -39.8, escala: 1 }, { key: 'ArrowUp', ctrlKey: true }).dy, LIMITES.dy[0]);
  assert.equal(aplicarTecla({ dx: 0, dy: 0, escala: 1.19 }, { key: '+', ctrlKey: true }).escala, LIMITES.escala[1]);
  assert.equal(aplicarTecla({ dx: 0, dy: 0, escala: 0.51 }, { key: '-', ctrlKey: true }).escala, LIMITES.escala[0]);
  // ya en el tope, otra flecha no lo mueve
  assert.equal(aplicarTecla({ dx: 40, dy: 0, escala: 1 }, { key: 'ArrowRight' }).dx, 40);
  // y el resultado de apretar siempre es una calibración válida
  assert.ok(calibracionValida(aplicarTecla({ dx: 40, dy: -40, escala: 1.2 }, { key: '+', ctrlKey: true })));
});

test('aplicarTecla: tres pasos finos suman 0.3, no 0.30000000000000004, y no tocan la calibración de entrada', () => {
  const entrada = Object.freeze({ dx: 0, dy: 0, escala: 1 });
  let cal = entrada;
  for (let i = 0; i < 3; i++) cal = aplicarTecla(cal, { key: 'ArrowRight', shiftKey: true });
  assert.equal(cal.dx, 0.3);
  assert.equal(String(cal.dx), '0.3');
  let escala = entrada;
  for (let i = 0; i < 3; i++) escala = aplicarTecla(escala, { key: '+' });
  assert.equal(escala.escala, 1.015);
  assert.deepEqual({ ...entrada }, { dx: 0, dy: 0, escala: 1 });
});

test('limitar recorta cada valor por su cuenta y lo deja en milésimas', () => {
  assert.deepEqual(limitar({ dx: 0.12345, dy: -50, escala: 2 }), { dx: 0.123, dy: -40, escala: 1.2 });
  assert.deepEqual(limitar({ dx: 99, dy: 99, escala: 0.1 }), { dx: 40, dy: 40, escala: 0.5 });
  assert.deepEqual(limitar({ dx: 1.5, dy: -0.5, escala: 0.98 }), { dx: 1.5, dy: -0.5, escala: 0.98 });
});

test('transformacionCss: un solo translate y un solo scale, en milímetros y sin ruido de decimales', () => {
  assert.equal(transformacionCss({ dx: 1.5, dy: -0.5, escala: 0.98 }), 'translate(1.5mm, -0.5mm) scale(0.98)');
  assert.equal(transformacionCss(BASE), 'translate(0mm, 0mm) scale(1)');
  assert.equal(transformacionCss({ dx: 0.1 + 0.2, dy: -0, escala: 0.77 }), 'translate(0.3mm, 0mm) scale(0.77)');
});

test('cajaEnPapel: la hoja se achica hacia su esquina y el corrimiento se suma después', () => {
  const caja = { x: 100, y: 50, ancho: 30, alto: 10 };
  // sin calibración: la caja más el origen de la hoja en la carta
  assert.deepEqual(cajaEnPapel(caja, BASE), { x: ORIGEN_MM.x + 100, y: ORIGEN_MM.y + 50, ancho: 30, alto: 10 });
  // la esquina de la hoja no se mueve con el tamaño, solo con el corrimiento
  const esquina = cajaEnPapel({ x: 0, y: 0, ancho: 1, alto: 1 }, { dx: 2, dy: -3, escala: 0.5 });
  assert.equal(esquina.x, ORIGEN_MM.x + 2);
  assert.equal(esquina.y, ORIGEN_MM.y - 3);
  // lo que está lejos de la esquina sí se acerca, y el corrimiento NO se multiplica por la escala
  const lejos = cajaEnPapel(caja, { dx: 2, dy: -3, escala: 0.5 });
  assert.deepEqual(lejos, { x: ORIGEN_MM.x + 2 + 50, y: ORIGEN_MM.y - 3 + 25, ancho: 15, alto: 5 });
});

test('camposFueraDelPapel: a tamaño de Excel TODO cabe; agrandándola se cortan las columnas de la derecha', () => {
  // Desde el 7 de diciembre de 2026, con los anchos de columna en su unidad de verdad, la hoja mide 187.7 mm y
  // cabe entera en el papel a su tamaño. Antes «no cabía» y por eso se la achicaba: era la hoja mal medida.
  assert.deepEqual(camposFueraDelPapel({ ...CALIBRACION_DE_FABRICA }), []);
  assert.deepEqual(camposFueraDelPapel({ dx: 0, dy: 0, escala: 1 }), [], 'a tamaño de Excel, sin correr, cabe');
  assert.deepEqual(camposFueraDelPapel({ dx: 0, dy: 0, escala: ESCALA_QUE_CABE }), []);
  // agrandada sí: las horas son la última columna de la hoja
  assert.deepEqual(camposFueraDelPapel({ dx: 0, dy: 0, escala: 1.1 }), ['horaSalida', 'horaEntrada']);
});

test('camposFueraDelPapel: un corrimiento también puede sacar casillas por cualquier lado', () => {
  const fabrica = CALIBRACION_DE_FABRICA.escala;
  assert.ok(camposFueraDelPapel({ dx: 20, dy: 0, escala: fabrica }).includes('horaSalida'), 'a la derecha');
  assert.ok(camposFueraDelPapel({ dx: -20, dy: 0, escala: fabrica }).includes('etiquetaAcepto'), 'a la izquierda: la primera columna empieza en 17.9 mm');
  assert.ok(camposFueraDelPapel({ dx: 0, dy: -35, escala: fabrica }).includes('etiquetaAcepto'), 'arriba: la hoja empieza en 18.5 mm y su primera casilla en 29');
  // Abajo: en el oficio (el papel de por omisión desde el 4 de diciembre de 2026) sobran 51 mm más, así que
  // hay que correrla mucho más para que se caiga por el pie.
  assert.ok(camposFueraDelPapel({ dx: 0, dy: 90, escala: fabrica }).includes('empleadoCodigo'), 'abajo, en el oficio');
  assert.ok(camposFueraDelPapel({ dx: 0, dy: 90, escala: fabrica, papel: 'carta' }).includes('documento'), 'abajo, en la carta');
  assert.deepEqual(camposFueraDelPapel({ ...CALIBRACION_DE_FABRICA, dy: 40 }), [], 'un corrimiento chico el oficio lo sostiene');
  // y un corrimiento chico hacia adentro no saca nada
  assert.deepEqual(camposFueraDelPapel({ ...CALIBRACION_DE_FABRICA, dy: 1 }), []);
});

test('los dos papeles: carta de 8.5 × 11 y oficio de 8.5 × 13 pulgadas, del mismo ancho, y el oficio NO es el «Legal» de 14', () => {
  assert.deepEqual(Object.keys(PAPELES), ['carta', 'oficio']);
  cerca(PAPELES.carta.altoMm, 11 * 25.4, 0.001);
  cerca(PAPELES.oficio.altoMm, 13 * 25.4, 0.001);
  assert.ok(Math.abs(PAPELES.oficio.altoMm - 14 * 25.4) > 20, 'no es el Legal');
  assert.equal(PAPELES.oficio.anchoMm, PAPELES.carta.anchoMm);
  assert.equal(PAPELES.carta.de, 'de la carta');
  assert.equal(PAPELES.oficio.de, 'del oficio');
  assert.ok(Object.isFrozen(PAPELES) && Object.isFrozen(PAPELES.oficio));
});

test('calibracionValida: el papel es opcional (sin él, el de por omisión) y, si viene, uno que se conozca', () => {
  assert.equal(calibracionValida({ dx: 0, dy: 0, escala: 1 }), true, 'lo guardado antes de poder escoger papel sigue valiendo');
  assert.equal(calibracionValida({ dx: 0, dy: 0, escala: 1, papel: 'carta' }), true);
  assert.equal(calibracionValida({ dx: 0, dy: 0, escala: 1, papel: 'oficio' }), true);
  for (const malo of ['tabloide', '', null, 7, 'toString', 'constructor', {}, ['oficio']]) {
    assert.equal(calibracionValida({ dx: 0, dy: 0, escala: 1, papel: malo }), false, JSON.stringify(malo));
  }
  assert.equal(calibracionValida({ dx: 0, dy: 0, escala: 1, papel: undefined }), true);
});

test('el papel viaja con la calibración: limitar y las teclas lo conservan, y sin papel no se inventa uno', () => {
  assert.deepEqual(limitar({ dx: 99, dy: 0, escala: 1, papel: 'oficio' }), { dx: 40, dy: 0, escala: 1, papel: 'oficio' });
  assert.deepEqual(limitar({ dx: 1, dy: 2, escala: 1 }), { dx: 1, dy: 2, escala: 1 });
  assert.ok(!('papel' in limitar({ dx: 1, dy: 2, escala: 1 })));
  assert.deepEqual(aplicarTecla({ dx: 0, dy: 0, escala: 1, papel: 'oficio' }, { key: 'ArrowRight' }), { dx: 0.5, dy: 0, escala: 1, papel: 'oficio' });
  assert.deepEqual(aplicarTecla({ dx: 0, dy: 0, escala: 1, papel: 'oficio' }, { key: '+', shiftKey: true }), { dx: 0, dy: 0, escala: 1.001, papel: 'oficio' });
  assert.ok(!('papel' in aplicarTecla(BASE, { key: 'ArrowRight' })));
});

test('el papel se guarda y se lee con cada impresora, y las que se guardaron sin papel siguen leyéndose', () => {
  const almacen = almacenEnMemoria();
  guardarCalibracion(almacen, 'Larga', { dx: 1, dy: 2, escala: 0.8, papel: 'oficio' });
  guardarCalibracion(almacen, 'Corta', { dx: 0, dy: 0, escala: 0.77 });
  const leidas = leerCalibraciones(almacen);
  assert.deepEqual(leidas.impresoras.Larga, { dx: 1, dy: 2, escala: 0.8, papel: 'oficio' });
  assert.deepEqual(leidas.impresoras.Corta, { dx: 0, dy: 0, escala: 0.77 });
  assert.equal(papelDe(leidas.impresoras.Larga).clave, 'oficio');
  assert.equal(papelDe(leidas.impresoras.Corta).clave, PAPEL_POR_OMISION);
  // una impresora guardada con un papel que ya no existe se descarta como cualquier calibración imposible
  const rota = JSON.stringify({ activa: 'X', impresoras: { X: sellada({ dx: 0, dy: 0, escala: 1, papel: 'tabloide' }), Y: sellada({ dx: 0, dy: 0, escala: 1 }) } });
  assert.deepEqual(Object.keys(leerCalibraciones(almacenConBasura(rota)).impresoras), ['Y']);
  assert.equal(leerCalibraciones(almacenConBasura(rota)).activa, null);
  // guardar con un papel imposible lanza
  assert.throws(() => guardarCalibracion(almacenEnMemoria(), 'Z', { dx: 0, dy: 0, escala: 1, papel: 'tabloide' }), /no son posibles/);
  // y solo se guardan las llaves de la calibración, aunque le pasen más
  guardarCalibracion(almacen, 'Larga', { dx: 1, dy: 2, escala: 0.8, papel: 'oficio', secreto: 'x' });
  assert.deepEqual(Object.keys(leerCalibraciones(almacen).impresoras.Larga).sort(), ['dx', 'dy', 'escala', 'papel']);
  assert.deepEqual(calibracionActiva(almacen).cal, { dx: 1, dy: 2, escala: 0.8, papel: 'oficio' });
});

test('camposFueraDelPapel: el oficio da 51 mm más abajo y el mismo ancho; la escala que cabe es la misma', () => {
  const fabrica = CALIBRACION_DE_FABRICA.escala;
  // 90 mm hacia abajo saca «rentadoPor» de la carta, y el oficio todavía lo sostiene. Desde el 4 de diciembre de
  // 2026 el papel de por omisión es el oficio (el suyo), así que una calibración sin papel lo sostiene también.
  assert.ok(camposFueraDelPapel({ dx: 0, dy: 90, escala: fabrica, papel: 'carta' }).includes('documento'));
  assert.ok(!camposFueraDelPapel({ dx: 0, dy: 90, escala: fabrica, papel: 'oficio' }).includes('documento'));
  assert.ok(!camposFueraDelPapel({ dx: 0, dy: 90, escala: fabrica }).includes('documento'), 'sin papel, el de por omisión es el oficio');
  // pero lo de la derecha se corta igual en los dos: el ancho no cambia. Con dx 0 (el borde de A donde lo pone
  // Excel) el límite es ESCALA_QUE_CABE, no la escala de fábrica: la de fábrica es más grande y solo cabe porque
  // su corrimiento mete la hoja 9.2 mm a la izquierda.
  for (const papel of ['carta', 'oficio']) {
    assert.deepEqual(camposFueraDelPapel({ dx: 0, dy: 0, escala: ESCALA_QUE_CABE, papel }), [], papel);
    assert.deepEqual(camposFueraDelPapel({ dx: 0, dy: 0, escala: 1, papel }), [], papel);
    assert.deepEqual(camposFueraDelPapel({ dx: 0, dy: 0, escala: 1.1, papel }), ['horaSalida', 'horaEntrada'], papel);
  }
  // un papel que no se conoce se trata como el de por omisión
  assert.deepEqual(camposFueraDelPapel({ dx: 0, dy: 90, escala: fabrica, papel: 'tabloide' }), camposFueraDelPapel({ dx: 0, dy: 90, escala: fabrica }));
});

test('camposFueraDelPapel: solo cuenta los campos que se imprimen', () => {
  const campo = campoPorId('horaSalida');
  const muyGrande = { dx: 0, dy: 0, escala: 1.1 };
  assert.ok(camposFueraDelPapel(muyGrande).includes('horaSalida'));
  try {
    campo.imprime = false;
    assert.ok(!camposFueraDelPapel(muyGrande).includes('horaSalida'));
  } finally {
    delete campo.imprime;
  }
});

test('textoDeCalibracion dice la calibración con palabras', () => {
  assert.equal(textoDeCalibracion(BASE), 'sin corrimiento, 100.0 % del tamaño de Excel');
  assert.equal(
    textoDeCalibracion({ dx: 1.5, dy: -0.5, escala: 0.98 }),
    '1.5 mm a la derecha, 0.5 mm hacia arriba, 98.0 % del tamaño de Excel',
  );
  assert.equal(textoDeCalibracion({ dx: -2, dy: 1, escala: 1.005 }), '2.0 mm a la izquierda, 1.0 mm hacia abajo, 100.5 % del tamaño de Excel');
});

// ---------------------------------------------------------------------------
// Una calibración por impresora, en el almacén del navegador
// ---------------------------------------------------------------------------

/** Un almacén en memoria con la forma de localStorage. */
function almacenEnMemoria(inicial = null) {
  const datos = new Map();
  if (inicial !== null) datos.set(CLAVE_DE_CALIBRACIONES, inicial);
  return {
    datos,
    getItem: (clave) => (datos.has(clave) ? datos.get(clave) : null),
    setItem: (clave, valor) => { datos.set(clave, String(valor)); },
  };
}

/** Lo que hace un navegador en ventana privada o con los datos bloqueados: lanza al leer y al escribir. */
const almacenQueLanza = () => ({
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('QuotaExceededError'); },
});

/** Un almacén que devuelve lo que sea. */
const almacenConBasura = (texto) => ({ getItem: () => texto, setItem() {} });

const VACIO = { activa: null, impresoras: {} };

test('leerCalibraciones: un almacén vacío, que lanza o que devuelve basura da «nada guardado», nunca un error', () => {
  assert.deepEqual(leerCalibraciones(almacenEnMemoria()), VACIO);
  assert.deepEqual(leerCalibraciones(almacenQueLanza()), VACIO);
  for (const basura of ['esto no es json', '{', '', 'null', '42', '"texto"', '[]', 'true', '{}',
    '{"impresoras":5}', '{"impresoras":null}', '{"impresoras":"x"}', '{"activa":"Oficina"}']) {
    assert.deepEqual(leerCalibraciones(almacenConBasura(basura)), VACIO, basura);
  }
  // lo que no sea un texto tampoco lo rompe
  for (const raro of [undefined, 0, {}, []]) assert.deepEqual(leerCalibraciones(almacenConBasura(raro)), VACIO, JSON.stringify(raro));
});

/** Una calibración como la deja guardada `guardarCalibracion`: con el sello de la cuadrícula de hoy. */
const sellada = (c) => ({ ...c, sello: SELLO_DE_CUADRICULA });

test('una calibración guardada con OTRA cuadrícula se descarta: se vuelve a la de fábrica', () => {
  // El 4 de diciembre de 2026 las filas se estiraron un 16 % contra su formulario. Los tres números de una
  // calibración se midieron CONTRA una cuadrícula: con otra debajo ya no quieren decir nada, y moverla con ellos
  // sale peor que no moverla. El caso real: la computadora del mostrador tenía un ajuste viejo guardado, y
  // `calibracionActiva` lo prefería sobre el de fábrica recién medido — así que el arreglo no se aplicaba nunca
  // y el papel seguía saliendo corrido por más que el código cambiara.
  const viejo = JSON.stringify({ activa: 'Mostrador', impresoras: { Mostrador: { dx: 0, dy: 0, escala: 0.77 } } });
  const almacen = almacenConBasura(viejo);
  assert.deepEqual(leerCalibraciones(almacen), { activa: null, impresoras: {} }, 'sin sello, se descarta');
  const activa = calibracionActiva(almacen);
  assert.equal(activa.calibrada, false, 'la pantalla tiene que decir que no está calibrada');
  assert.deepEqual(activa.cal, { ...CALIBRACION_DE_FABRICA }, 'y se imprime con lo medido, no con lo viejo');
  // un sello de otra cuadrícula tampoco pasa
  const otra = JSON.stringify({ activa: 'M', impresoras: { M: { dx: 0, dy: 0, escala: 0.9, sello: 'filas-1.0' } } });
  assert.deepEqual(leerCalibraciones(almacenConBasura(otra)).impresoras, {});
});

test('guardarCalibracion sella TODAS las impresoras, no solo la que se acaba de guardar', () => {
  // `leerCalibraciones` quita el sello al leer (no es parte de la calibración). Si al escribir se sellara solo la
  // nueva, las demás saldrían sin sello y se perderían en la lectura siguiente.
  const almacen = almacenEnMemoria();
  guardarCalibracion(almacen, 'Oficina', { dx: 1, dy: 1, escala: 1 });
  guardarCalibracion(almacen, 'Mostrador', { dx: -2, dy: 0, escala: 0.9 });
  assert.deepEqual(Object.keys(leerCalibraciones(almacen).impresoras).sort(), ['Mostrador', 'Oficina']);
  const crudo = JSON.parse(almacen.datos.get(CLAVE_DE_CALIBRACIONES));
  for (const nombre of ['Oficina', 'Mostrador']) {
    assert.equal(crudo.impresoras[nombre].sello, SELLO_DE_CUADRICULA, nombre);
  }
});

test('leerCalibraciones: las impresoras con números imposibles se descartan, las buenas se quedan', () => {
  const guardado = JSON.stringify({
    activa: 'Oficina',
    impresoras: {
      Oficina: sellada({ dx: 1, dy: 2, escala: 0.98 }),
      Rota: sellada({ dx: 'uno', dy: 0, escala: 1 }),
      Enorme: sellada({ dx: 900, dy: 0, escala: 1 }),
      SinEscala: sellada({ dx: 0, dy: 0 }),
      Nula: null,
    },
  });
  assert.deepEqual(leerCalibraciones(almacenConBasura(guardado)), { activa: 'Oficina', impresoras: { Oficina: { dx: 1, dy: 2, escala: 0.98 } } });
});

test('leerCalibraciones: una «activa» que apunta a una impresora que no existe o que se descartó queda en null', () => {
  const inexistente = JSON.stringify({ activa: 'Fantasma', impresoras: { Oficina: sellada({ dx: 0, dy: 0, escala: 1 }) } });
  assert.equal(leerCalibraciones(almacenConBasura(inexistente)).activa, null);
  const descartada = JSON.stringify({ activa: 'Rota', impresoras: { Rota: sellada({ dx: 99999, dy: 0, escala: 1 }), Buena: sellada({ dx: 0, dy: 0, escala: 1 }) } });
  const leida = leerCalibraciones(almacenConBasura(descartada));
  assert.equal(leida.activa, null);
  assert.deepEqual(Object.keys(leida.impresoras), ['Buena']);
  const numerica = JSON.stringify({ activa: 7, impresoras: { 7: sellada({ dx: 0, dy: 0, escala: 1 }) } });
  assert.equal(leerCalibraciones(almacenConBasura(numerica)).activa, null, 'una activa que no es texto no vale');
});

test('guardarCalibracion: se guarda, se vuelve a leer y queda como la activa', () => {
  const almacen = almacenEnMemoria();
  const resultado = guardarCalibracion(almacen, 'Oficina', { dx: 1.5, dy: -0.5, escala: 0.98 });
  assert.deepEqual(resultado, { activa: 'Oficina', impresoras: { Oficina: { dx: 1.5, dy: -0.5, escala: 0.98 } } });
  assert.deepEqual(leerCalibraciones(almacen), resultado);
  assert.ok(almacen.datos.has(CLAVE_DE_CALIBRACIONES) && almacen.datos.size === 1, 'una sola clave, la suya');
});

test('guardarCalibracion: una segunda impresora no borra la primera, y guardar de nuevo la misma la reemplaza', () => {
  const almacen = almacenEnMemoria();
  guardarCalibracion(almacen, 'Oficina', { dx: 1, dy: 1, escala: 1 });
  guardarCalibracion(almacen, 'Mostrador', { dx: -2, dy: 0, escala: 0.9 });
  let leida = leerCalibraciones(almacen);
  assert.equal(leida.activa, 'Mostrador', 'la última guardada es la activa');
  assert.deepEqual(Object.keys(leida.impresoras).sort(), ['Mostrador', 'Oficina']);
  guardarCalibracion(almacen, 'Oficina', { dx: 3, dy: 3, escala: 1.1 });
  leida = leerCalibraciones(almacen);
  assert.deepEqual(leida.impresoras.Oficina, { dx: 3, dy: 3, escala: 1.1 });
  assert.deepEqual(leida.impresoras.Mostrador, { dx: -2, dy: 0, escala: 0.9 });
  assert.equal(leida.activa, 'Oficina');
});

test('guardarCalibracion: el nombre se recorta, y uno vacío o en blanco lanza en español', () => {
  const almacen = almacenEnMemoria();
  guardarCalibracion(almacen, '  Oficina  ', BASE);
  assert.deepEqual(Object.keys(leerCalibraciones(almacen).impresoras), ['Oficina']);
  for (const malo of ['', '   ', null, undefined]) {
    assert.throws(() => guardarCalibracion(almacen, malo, BASE), /Ponle un nombre a la impresora/, JSON.stringify(malo));
  }
});

test('guardarCalibracion: números imposibles lanzan y no tocan lo guardado', () => {
  const almacen = almacenEnMemoria();
  guardarCalibracion(almacen, 'Oficina', { dx: 1, dy: 1, escala: 1 });
  const antes = almacen.datos.get(CLAVE_DE_CALIBRACIONES);
  for (const mala of [{ dx: 999, dy: 0, escala: 1 }, { dx: 0, dy: 0, escala: 0 }, { dx: NaN, dy: 0, escala: 1 }, null, undefined, 'x']) {
    assert.throws(() => guardarCalibracion(almacen, 'Otra', mala), /no son posibles/, JSON.stringify(mala));
  }
  assert.equal(almacen.datos.get(CLAVE_DE_CALIBRACIONES), antes);
});

test('guardarCalibracion: solo guarda dx, dy y escala, aunque le pasen más', () => {
  const almacen = almacenEnMemoria();
  guardarCalibracion(almacen, 'Oficina', { dx: 1, dy: 2, escala: 1, extra: 'no', numeroDeTarjeta: '4111111111111111' });
  assert.deepEqual(Object.keys(leerCalibraciones(almacen).impresoras.Oficina), ['dx', 'dy', 'escala']);
  assert.ok(!almacen.datos.get(CLAVE_DE_CALIBRACIONES).includes('4111'));
});

test('guardarCalibracion: si el navegador no deja guardar, lo dice en español en vez de fingir que guardó', () => {
  assert.throws(() => guardarCalibracion(almacenQueLanza(), 'Oficina', BASE), /No se pudo guardar el ajuste en esta computadora/);
});

test('calibracionActiva: sin impresora guardada es la de fábrica y avisa que no está calibrada', () => {
  for (const almacen of [almacenEnMemoria(), almacenQueLanza(), almacenConBasura('basura')]) {
    const activa = calibracionActiva(almacen);
    assert.deepEqual(activa, { nombre: null, cal: { ...CALIBRACION_DE_FABRICA }, calibrada: false });
  }
});

test('calibracionActiva: con una impresora guardada trae su ajuste, y entrega una copia', () => {
  const almacen = almacenEnMemoria();
  guardarCalibracion(almacen, 'Oficina', { dx: 1.5, dy: -0.5, escala: 0.98 });
  const activa = calibracionActiva(almacen);
  assert.deepEqual(activa, { nombre: 'Oficina', cal: { dx: 1.5, dy: -0.5, escala: 0.98 }, calibrada: true });
  activa.cal.dx = 99;
  assert.equal(calibracionActiva(almacen).cal.dx, 1.5, 'cambiar lo devuelto no cambia lo guardado');
  const deFabrica = calibracionActiva(almacenEnMemoria());
  deFabrica.cal.dx = 99;
  assert.equal(CALIBRACION_DE_FABRICA.dx, -4.9, 'ni la de fábrica');
});

// ---------------------------------------------------------------------------------------------------
// El corrimiento de un campo suelto
// ---------------------------------------------------------------------------------------------------

test('cajaDelCampo: sin corrimiento es la caja de su rango, tal cual', () => {
  const campo = campoPorId('apellido1');
  assert.equal(campo.corrimiento, undefined, 'la mayoría no lleva corrimiento, y así debe quedarse');
  assert.deepEqual(cajaDelCampo(campo), cajaDeRango(campo.rango));
});

test('cajaDelCampo: con corrimiento mueve la caja y NO cambia su tamaño', () => {
  const base = cajaDeRango('V27:X27');
  const movido = cajaDelCampo({ rango: 'V27:X27', corrimiento: { x: 3, y: -2 } });
  assert.equal(movido.x, base.x + 3);
  assert.equal(movido.y, base.y - 2);
  assert.equal(movido.ancho, base.ancho, 'el ancho no se toca');
  assert.equal(movido.alto, base.alto, 'el alto tampoco');
  // uno solo de los dos también vale
  assert.equal(cajaDelCampo({ rango: 'V27:X27', corrimiento: { x: 3 } }).y, base.y);
  assert.equal(cajaDelCampo({ rango: 'V27:X27', corrimiento: { y: 3 } }).x, base.x);
});

test('los cuatro campos que él corrió a mano son los que señaló en el papel, y nadie más', () => {
  // 9 de diciembre de 2026, leyendo el contrato impreso: «lo de seguros a terceros, ldw» a la derecha; «lo del
  // combustible a y el deducible» para abajo. El corrimiento es por campo a propósito: la calibración mueve la
  // hoja entera y moverla por uno de estos rompería los demás, que ya caen bien.
  const conCorrimiento = CAMPOS.filter((c) => c.corrimiento).map((c) => c.id).sort();
  assert.deepEqual(conCorrimiento, ['carroMarcaLinea', 'carroTipo', 'cartaPoderPrecio', 'combustiblePrecio', 'deducible', 'fechaNacimiento', 'kmSalida', 'seguro', 'seguroTerceros']);
  assert.deepEqual(campoPorId('seguroTerceros').corrimiento, { x: 3 });
  assert.deepEqual(campoPorId('seguro').corrimiento, { x: 3 });
  assert.deepEqual(campoPorId('combustiblePrecio').corrimiento, { y: 3 });
  assert.deepEqual(campoPorId('deducible').corrimiento, { y: 3 });
  // 9 de diciembre, segunda vuelta: «la fecha de nacimiento, SOLO LA FECHA, correla más para la izquierda» y
  // «el cuadrante donde dice carta de frontera, correlo más a la derecha».
  assert.deepEqual(campoPorId('fechaNacimiento').corrimiento, { x: -3 });
  assert.deepEqual(campoPorId('cartaPoderPrecio').corrimiento, { x: 3 });
  // y lo que comparte renglón con ellos NO se movió: él dijo que caía bien
  assert.equal(campoPorId('nacionalidad').corrimiento, undefined, 'la nacionalidad comparte renglón con la fecha');
  assert.equal(campoPorId('cartaPoderDestino').corrimiento, undefined, '«lo del salvador cayó bien»');
  // 9 de diciembre, tercera vuelta: el bloque del carro sube, pero NO entero.
  for (const id of ['carroTipo', 'carroMarcaLinea', 'kmSalida']) assert.deepEqual(campoPorId(id).corrimiento, { y: -3 }, id);
  // «PLACA DEJALA COMO ESTA. NO SE MUEVE. MODELO TAMPOCO LO TOQUES». El color no lo nombró: tampoco se toca.
  for (const id of ['carroPlacas', 'carroModelo', 'carroColor']) assert.equal(campoPorId(id).corrimiento, undefined, id);
  // cada uno dice en su nota quién lo pidió: sin eso, el que venga mañana no sabe si puede quitarlo
  for (const id of conCorrimiento) assert.match(campoPorId(id).nota, /CORRIMIENTO/, id);
});

test('un campo corrido sigue cabiendo en el papel', () => {
  // Correr un campo puede sacarlo de la hoja: lo que se mueve a mano también se vigila.
  assert.deepEqual(camposFueraDelPapel(CALIBRACION_DE_FABRICA), []);
});
