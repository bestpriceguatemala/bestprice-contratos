// Sacar un carro (§6 del diseño, "Sacar carro"): el formulario donde el
// mostrador atiende al cliente que se lleva un carro. Seis bloques —
// cliente, carro, renta, cobros extra, tarjetas y cierre del formulario— con
// el detalle y el total recalculándose mientras se escribe, y los avisos
// justo arriba del botón de guardar.
//
// Sigue la misma forma de trabajo que flota.js: una plantilla que se pinta
// una sola vez y un solo repintado de las partes que dependen de lo
// escrito, para no perder el foco del campo donde está escribiendo el
// mostrador.
//
// ADR-001 (docs/adr/ADR-001-no-guardar-numeros-de-tarjeta.md): el número
// completo de la tarjeta y el CBC nunca deben llegar a guardarse. Por eso
// `construirContrato` — la función que arma lo que de verdad se guarda— ni
// siquiera puede recibirlos: quien la llama ya le pasa solo los últimos 4
// dígitos (ver `leerTarjetas` más abajo).
//
// Lo que cambió el 16 de octubre de 2026 (aclaración del ADR-001): hasta ese día el CBC no se leía en ningún
// lado de este archivo y el número completo solo para quedarse con los últimos 4, y el mostrador tenía que
// volver a teclear los dos en la pantalla de imprimir. Ahora, SOLO al guardar con éxito, `leerTarjetasEscritas`
// (más abajo) lee el número completo y el CBC de las cajas y se los entrega a `traspasoDeTarjetas.js`, que los
// lleva a la pantalla de imprimir ese mismo contrato y nada más. Siguen sin guardarse en ningún lado: ni en el
// contrato, ni en IndexedDB, ni en Firestore, ni en `localStorage`/`sessionStorage`, ni en la dirección; viven
// en una variable de memoria que se entrega una vez, se borra al cambiar de pantalla y vence al minuto (por qué
// así, en traspasoDeTarjetas.js). `construirContrato` sigue sin recibirlos: el traspaso no pasa por el contrato.
import { lineasSalida, resumen } from '../nucleo/contrato.js';
import { avisosDeSalida } from '../nucleo/avisos.js';
import { lecturaConNubeDetras } from '../nucleo/lecturas.js';
// Se vuelve a exportar desde aquí: es lo que esta pantalla usa y donde sus pruebas lo buscan primero.
export { lecturaConNubeDetras };
import { estadoReserva } from '../nucleo/reserva.js';
import { carrosAjenosUsados } from '../nucleo/carro.js';
import { devolucionPrevista, hoyISO, esFechaISO } from '../nucleo/fechas.js';
import { q, suma, recargoTarjeta } from '../nucleo/dinero.js';
import {
  cargarFlota, cargarTodosLosContratos, contratosAbiertosDe, cargarReservas, cargarAjustes, cargarClientes,
  guardarCliente, guardarContrato, siguienteNumeroContrato, nuevoIdContrato, agregarPago,
  cargarDuenos, guardarDueno, cargarEmpleados, CODIGO_RESERVACION_CAMBIO, altaConIdFijo, nuevoIdCliente, nuevoIdDueno,
} from '../datos.js';
import {
  dinero, fecha, aviso, hora24, vencimientoTarjeta, htmlAvisoRepetido,
} from '../ui.js';
import { textoAvisoSobrecobro } from './recibirCarro.js';
import { dejarTraspaso, rutaDeImprimir } from './traspasoDeTarjetas.js';
import { filtrar, textoDeCliente, normalizar } from '../nucleo/busqueda.js';
import { avisoDeClienteRepetido } from '../nucleo/repetidos.js';
// El alta rápida de aquí y la ficha de clientes.js tienen que pedir
// exactamente los mismos campos (Tarea 7) — por eso esta pantalla ya no
// inventa su propia lista de siete campos sueltos ni su propia forma de
// armar el objeto a guardar: se dibuja desde CAMPOS_CLIENTE y se guarda con
// construirCliente, igual que la ficha.
import {
  CAMPOS_CLIENTE, construirCliente, nombreCompleto, faltaAlgo,
} from '../nucleo/cliente.js';
// El dueño del carro ajeno se escoge de una lista, con el mismo buscador y la
// misma alta rápida que el cliente: por la misma razón y con el mismo remedio.
// Escrito a mano, "Juan Pérez" y "juan perez" eran dos personas distintas para
// el sistema, y lo que se le debe a uno se partía en dos cuentas.
import {
  CAMPOS_DUENO, construirDueno, faltaAlgoEnDueno, textoDeDueno, duenoQueFaltaRegistrar,
} from '../nucleo/dueno.js';
// Quién rentó el carro se escoge de la lista de empleados (por código o por nombre), y el contrato se queda con el
// porcentaje que ese empleado tenga guardado: el mostrador ni lo escribe, ni lo ve, ni lo cambia (§12b del diseño).
import {
  textoDeEmpleado, buscarEmpleados, estaActivo, datosDelContratoPara, porcentajeAnotado,
} from '../nucleo/empleado.js';

// Respaldo del recargo de tarjeta (§5 del diseño: "12 % de tarjeta"). Sin este valor el campo nacía
// vacío en la plantilla y, si el mostrador elegía "Tarjeta" y guardaba antes
// de que cargarAjustes() (datos.js) contestara, el recargo se leía como 0 —
// cada renta pagada con tarjeta se cobraba de menos por ese 12 % (hallazgo
// crítico de la revisión final).
const PORCENTAJE_TARJETA_DEFECTO = 12;

// El texto libre que escribe el mostrador (nombre del cliente, destino de la
// carta poder, observaciones...) se escapa antes de entrar al HTML, igual
// que en flota.js, para que un "&" o un "<" sueltos no rompan la pantalla.
function esc(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/** Solo los últimos 4 dígitos de un número de tarjeta (ADR-001: es lo único que se guarda). */
export function ultimos4Digitos(numero) {
  return String(numero ?? '').replace(/\D/g, '').slice(-4);
}

/**
 * Tarea 9 ("Sacar el carro desde una reservación"): la ruta es
 * '#/sacar/:carroId?reserva=:reservaId'. El enrutador (router.js) empareja
 * por pedazos separados con "/" y no sabe nada de "?", así que aquí se
 * separa el id del carro del id de la reservación — mismo patrón que
 * recibirCarro.js:leerParametroRuta() con "?cobro=1". Función pura, sin
 * `location` ni DOM, para poder probarla sola.
 */
export function leerParametroRuta(parametroRuta) {
  const [carroId, consulta] = String(parametroRuta || '').split('?');
  const reservaId = new URLSearchParams(consulta || '').get('reserva') || null;
  return { carroId, reservaId };
}

const descripcionCarroPropio = (c) => [c?.marca, c?.linea].filter(Boolean).join(' ');
const descripcionCarroAjeno = (c) => [c?.marca, c?.modelo].filter(Boolean).join(' ');

/**
 * ¿Esta tarjeta tiene algo escrito? La primera tarjeta del formulario
 * siempre se leía (ver `leerTarjetas` más abajo) aunque el mostrador nunca
 * hubiera tocado esos campos, así que un contrato pagado en efectivo
 * guardaba una tarjeta vacía de todos modos — el detalle del contrato
 * mostraba un renglón de "•••• / — / — / Q0.00" que no era ninguna tarjeta
 * de verdad.
 */
const tarjetaTieneDatos = (t) => Boolean(t?.ultimos4 || t?.vencimiento || t?.banco || t?.autorizacion || q(t?.montoAutorizado));

/**
 * Del número completo y del CBC tecleados (`escritas`, una por tarjeta del formulario, en su orden), los que van a la
 * pantalla de imprimir: uno por cada tarjeta que SÍ queda en el contrato y en el mismo orden, porque esa pantalla los junta
 * por posición con `contrato.tarjetas`. Se usa el mismo filtro (`tarjetaTieneDatos`) que `construirContrato`: si la tarjeta 1
 * se dejó vacía y la 2 no, el contrato guarda UNA tarjeta (la 2) y aquí también sale una (la 2). Un CBC suelto, de una tarjeta
 * que no llegó al contrato, no tiene a qué papel pegarse y no se lleva. `leidas` es lo que ya devuelve `leerTarjetas` (con
 * los últimos 4). Función pura.
 */
export function tarjetasParaImprimir(leidas, escritas) {
  const lista = Array.isArray(leidas) ? leidas : [];
  return lista
    .map((leida, i) => ({ leida, escrita: escritas?.[i] }))
    .filter(({ leida }) => tarjetaTieneDatos(leida))
    .map(({ escrita }) => ({ numero: String(escrita?.numero ?? '').trim(), cbc: String(escrita?.cbc ?? '').trim() }));
}

/**
 * A dónde se va al guardar la salida, y si hay tarjeta que llevar. Son DOS preguntas distintas y no se mezclan:
 *
 *  - `ruta`: guardar una salida lleva SIEMPRE a imprimir ESE contrato, haya tarjeta o no. Decisión del dueño del 16 de octubre
 *    de 2026: «La tarjeta siempre se imprime al contrato para que el cliente la vea». Imprime un contrato por cada renta, en su
 *    papel membretado, y el botón dice «Guardar e imprimir contrato»: no puede llevar a dos lugares según cómo pagó el cliente
 *    (antes, una renta en efectivo iba a la flota).
 *  - `llevaTarjetas`: ¿hay algo tecleado (número o CBC) que dejar en el traspaso? Es lo único que decide si se deja algo. NO se
 *    deduce de la ruta: ahora casi toda salida va a imprimir, y si «voy a imprimir» significara «hay tarjeta», la salida en efectivo
 *    dejaría en el traspaso lo que no tiene, y una tarjeta de un cliente podría salir en la hoja de otro (ver traspasoDeTarjetas.js).
 *
 * `sigueAqui` manda sobre las dos: si la pantalla ya no está a la vista (se fue a otra parte mientras guardaba), no se lo lleva a
 * imprimir una hoja que no estaba esperando (el aviso de guardado ya salió) y no se deja nada: ese salto lo borraría de todos modos
 * al cambiar de pantalla (defensa 3 del traspaso). Sin id de contrato tampoco hay qué imprimir. En esos dos casos la ruta es la de
 * siempre, la flota. Función pura.
 */
export function destinoDespuesDeGuardar({ contratoId, tarjetas, sigueAqui }) {
  const hayAdonde = Boolean(sigueAqui && contratoId);
  const llevaTarjetas = hayAdonde && (tarjetas ?? []).some((t) => t.numero || t.cbc);
  return { ruta: hayAdonde ? rutaDeImprimir(contratoId) : '#/flota', llevaTarjetas };
}

/**
 * Lo último que hace «Guardar»: deja las tarjetas en el traspaso (o NADA, que borra lo que hubiera dejado la renta anterior:
 * sacar un carro y luego otro, el segundo no puede traer nada del primero) y cambia de pantalla. Va aparte de `guardar` para
 * poder probar el orden —primero se deja, después se va— con el traspaso de verdad y una navegación de mentira. Devuelve la ruta.
 */
export function irDespuesDeGuardar({ contratoId, tarjetas, sigueAqui }, { dejar = dejarTraspaso, ir = (ruta) => { location.hash = ruta; } } = {}) {
  const { ruta, llevaTarjetas } = destinoDespuesDeGuardar({ contratoId, tarjetas, sigueAqui });
  dejar(contratoId, llevaTarjetas ? tarjetas : []);
  ir(ruta);
  return ruta;
}

/**
 * Arma el contrato tal como se guarda (§7 del diseño), a partir de lo que ya
 * se leyó del formulario. Función pura: no toca el DOM, así que se puede
 * probar sola con el ejemplo del diseño.
 *
 * OJO de seguridad (ADR-001): esta función no recibe en ningún parámetro el
 * número completo de la tarjeta ni el CBC — `tarjetas` ya viene con
 * `ultimos4` puesto de antemano. No hay ningún campo de este objeto de
 * salida que pueda filtrar ese dato porque nunca entra aquí.
 *
 * `id` es opcional: si quien llama ya decidió el id del documento (para que
 * un reintento de guardar caiga en el mismo contrato, ver `guardar()` más
 * abajo), se conserva tal cual; si no, se deja en null y guardarContrato()
 * (datos.js) le asigna uno nuevo la primera vez que de verdad se guarde.
 */
export function construirContrato(datos) {
  const {
    id, numero, cliente, ajeno, carro, carroAjeno, duenoId,
    fechaSalida, horaSalida, lugar, dias, precioDia, kmSalida, combustibleSalida,
    seguroDia, seguroTercerosDia, seguroMenoresDia, seguroPaiDia, deducible, deducibleBajo,
    cartaPoderDestino, cartaPoderPrecio, variosDescripcion, variosPrecio,
    tarjetas = [], forma, porcentajeTarjeta, montoPago,
    rentadoPor, empleadoId, empleadoCodigo, porcentajeComision,
    conductorAdicional, observaciones,
  } = datos;

  const diasNum = q(dias);
  const precioDiaNum = q(precioDia);
  const fechaSalidaVal = fechaSalida || hoyISO();

  // Solo se guardan las tarjetas que de verdad traen algo escrito (ver
  // tarjetaTieneDatos arriba): así una renta en efectivo no arrastra un
  // renglón de tarjeta vacío en `tarjetas`, y garantiaMonto no cuenta un
  // Q0.00 que tampoco era una tarjeta.
  const tarjetasConDatos = tarjetas.filter(tarjetaTieneDatos);
  const garantiaMonto = suma(...tarjetasConDatos.map((t) => t.montoAutorizado));

  const montoPagoNum = q(montoPago);
  // §7b del diseño: un pago es {monto, forma, porcentajeTarjeta, fecha}. Sin
  // `fecha` aquí, el pago más grande de cada contrato (el de la salida)
  // quedaba con la celda de Fecha vacía en el detalle del contrato — el único
  // pago de todo el sistema que no la traía.
  const pagos = montoPagoNum
    ? [{
      monto: montoPagoNum, forma: forma || 'efectivo', porcentajeTarjeta: forma === 'tarjeta' ? q(porcentajeTarjeta) : 0, fecha: fechaSalidaVal,
    }]
    : [];

  // El porcentaje de comisión es el que traía el empleado escogido el día que se rentó (`datosDelContratoPara`), y aquí
  // se sella tal cual: un 0 es un 0 (Wilder no gana comisión). Si NO llega uno legible se guarda `null` y no un 5 %
  // inventado: la cuenta de comisiones (nucleo/comisiones.js) aparta un contrato así en vez de pagarlo o darlo por
  // cero. Desde la pantalla no puede pasar: sin un empleado con porcentaje, `motivoParaNoGuardar` no deja guardar.
  const porcentajeComisionNum = porcentajeAnotado(porcentajeComision);

  return {
    id: id || null,
    numero: numero ?? null,
    clienteId: cliente?.id ?? null,
    clienteNombre: nombreCompleto(cliente),

    ajeno: Boolean(ajeno),
    // Un carro ajeno nunca toca `carroId`: así estadoCarro() (nucleo/estados.js)
    // jamás lo cruza con un carro de la flota, y los carros subarrendados no
    // aparecen ahí (§7 del diseño: "no entran a vehiculos").
    carroId: ajeno ? null : (carro?.id ?? null),
    carroAjeno: ajeno ? { ...carroAjeno } : null,
    // El dueño escogido de la lista. `carroAjeno.dueno` (arriba) se queda con
    // el nombre tal como se vio ese día: es un dato de ESTE contrato, no solo
    // un puntero — si el registro del dueño se corrige o se renombra después,
    // el contrato sigue diciendo a quién se le rentó el carro. Es null (y no
    // ausente) cuando no se escogió ninguno, y los contratos de antes de hoy
    // ni siquiera traen la llave: nada de lo que lee este campo puede exigirlo.
    duenoId: ajeno ? (duenoId || null) : null,
    // resumen() (nucleo/contrato.js) solo cobra costo de subarriendo cuando
    // este campo existe; en un carro propio se deja en null a propósito.
    // Esta es la forma en MEMORIA: el costo del dueño (aquí y en
    // `carroAjeno.costoDia`) NO se guarda en el documento del contrato.
    // guardarContrato (datos.js) lo manda a `privado/dinero` — ADR-002.
    subarriendo: ajeno ? { costoDia: q(carroAjeno?.costoDia) } : null,
    carroPlacas: ajeno ? (carroAjeno?.placas || '') : (carro?.placas || ''),
    carroDescripcion: ajeno ? descripcionCarroAjeno(carroAjeno) : descripcionCarroPropio(carro),

    fechaSalida: fechaSalidaVal,
    horaSalida: horaSalida || '',
    lugar: lugar || '',
    dias: diasNum,
    precioDia: precioDiaNum,
    kmSalida: q(kmSalida),
    combustibleSalida: combustibleSalida || '',
    // Aquí NO va `horaTardia`: la hora tardía se cobra al recibir el carro (el
    // dueño la cobra «solo al devolver») y se escribe en `cierre.horaTardia`
    // (recibirCarro.js). Un contrato nuevo no trae el campo; los viejos sí
    // (`true` o un número), y horaTardiaDe (nucleo/contrato.js) los lee.
    devolucionPrevista: devolucionPrevista(fechaSalidaVal, diasNum),

    // El precio por día ya incluye el seguro y el seguro de terceros (§5):
    // estos dos montos solo se guardan para desglosarlos en el contrato
    // impreso más adelante, nunca se suman a ningún total.
    seguroDia: q(seguroDia),
    seguroTercerosDia: q(seguroTercerosDia),
    seguroMenoresDia: q(seguroMenoresDia),
    seguroPaiDia: q(seguroPaiDia),
    // "deducible" (el normal) es también solo informativo para el impreso;
    // el que sí se cobra es deducibleBajo, una sola vez (lineasSalida).
    deducible: q(deducible),
    deducibleBajo: q(deducibleBajo),
    cartaPoderDestino: cartaPoderDestino || '',
    cartaPoderPrecio: q(cartaPoderPrecio),
    variosDescripcion: variosDescripcion || '',
    variosPrecio: q(variosPrecio),

    tarjetas: tarjetasConDatos,
    garantiaMonto,
    garantiaLiberada: false,

    pagos,

    rentadoPor: rentadoPor || '',
    // El empleado escogido de la lista (js/nucleo/empleado.js). `rentadoPor` (arriba) se queda con su nombre tal
    // como se vio ese día —un dato de ESTE contrato, como `carroAjeno.dueno`—, y `porcentajeComision` con el
    // porcentaje que tenía ese día. Es null (y no ausente) cuando no hay empleado, y los contratos de antes de
    // este campo ni siquiera traen la llave: nada de lo que lo lea puede exigirlo.
    empleadoId: empleadoId || null,
    // El código del empleado ese día: lo que pide la casilla «PREPARADO POR (CODIGO)» del papel, y lo que una reimpresión tiene que
    // volver a decir aunque después le cambien el código. Texto, o null si no hay (nunca un '' que parezca un código). Los contratos
    // de antes de este campo ni siquiera traen la llave, y no se les inventa uno.
    empleadoCodigo: String(empleadoCodigo ?? '').trim() || null,
    porcentajeComision: porcentajeComisionNum,
    conductorAdicional: { ...conductorAdicional },
    observaciones: observaciones || '',

    estado: 'rentado',
  };
}

/**
 * El dueño que se anota en el contrato de un carro ajeno: `{ duenoId, dueno }`.
 *
 * - Si el mostrador escogió a alguien de la lista, van los dos: el id (para que
 *   la liquidación junte todo lo de esa persona en una cuenta) y el nombre tal
 *   como se vio ese día.
 * - Si NO escogió a nadie, `duenoId` es null pero lo que escribió NO se tira:
 *   el nombre queda en `dueno`. Escoger de la lista es opcional a propósito
 *   —quien maneja el negocio pone el precio que quiere y no quiere avisos—,
 *   pero que opcional signifique "se pierde en silencio lo que ya tecleó" no
 *   era el trato: antes de que el campo fuera un buscador, ese texto SE
 *   GUARDABA, y
 *   la liquidación ya sabe agrupar un contrato por su texto (`sinEnlazar`).
 *   Se prefiere lo escrito en el buscador y, si ahí no hay nada, el Nombre de
 *   un alta rápida que se llenó pero no se guardó (por ejemplo, porque la
 *   nube rechazó guardar al dueño): también es un nombre tecleado a mano.
 * - Escoger gana sobre escribir: el clic es deliberado y lo escrito después
 *   puede ser solo una búsqueda nueva.
 *
 * Función pura, para probar con el nombre exacto que llega al contrato.
 */
export function duenoDelContrato({ escogido, buscado = '', nuevo = '' }) {
  if (escogido) return { duenoId: escogido.id ?? null, dueno: escogido.nombre ?? '' };
  return { duenoId: null, dueno: String(buscado ?? '').trim() || String(nuevo ?? '').trim() };
}

/**
 * Lo que la pantalla le pasa a `avisosDeSalida` (nucleo/avisos.js), armado con lo que tiene en memoria. Función
 * pura y aparte para poder probar el cableado: que se mire lo que se debe mirar, y que NO se mire la reservación
 * de la que se sale — un error aquí no lo atrapa ninguna prueba de la regla.
 *
 * - `contratosDelCliente` son sus contratos ABIERTOS (de ahí sale lo que debe); `contratosDelCarro`, los abiertos de
 *   este carro. Un carro ajeno (`ajeno`: la casilla marcada) no tiene contratos propios con los que cruzarse, ni es
 *   una unidad de la flota.
 * - `reservasDelCarro` son las apartadas para ESTE carro exacto, sin la reservación de la que se está saliendo
 *   (`reservaId`): sin esto, CADA renta empezada desde «Sacar carro» pintaba un aviso rojo diciendo que el carro está
 *   apartado... para el mismo cliente que está enfrente. Un aviso que se equivoca siempre enseña a ignorar los que no
 *   se equivocan, y este sistema ya quitó los avisos de precio y días por esa misma razón.
 * - Las que solo piden un TIPO no están en esa lista (no tienen carro), así que se mandan TODAS las reservaciones, la
 *   flota y TODOS los contratos abiertos, y se dice cuál es la reservación de origen: esa tampoco compite contra sí
 *   misma. `avisosDeSalida` los cruza con la misma regla que el formulario de reservaciones.
 *
 * - `historial` es lo que se leyó de TODOS los contratos (`{ datos, fallo }`, ver `cargarTodosLosContratos`): de ahí sale el último año del
 *   cliente escogido para «ya devolvió tarde». Los abiertos (`contratosAbiertos`) salen de esa misma lectura con `contratosAbiertosDe`.
 *
 * El precio y los días mínimos no se mandan a propósito: el dueño pone el precio que quiere y no quiere avisos.
 */
export function entradaDeAvisos({
  borrador, cliente, carro, ajeno = false, carroId, reservaId = null, flota = [], reservas = [], contratosAbiertos = [], historial = null, hoy,
}) {
  return {
    cliente,
    carro: ajeno ? null : carro,
    contrato: borrador,
    contratosDelCliente: cliente ? contratosAbiertos.filter((c) => c.clienteId === cliente.id) : [],
    // El último año de rentas de ESTE cliente, cerradas o no (`historial` es lo que se leyó de TODOS los contratos, `{ datos, fallo }`, o
    // `null` mientras no llega): lo que necesita «ya devolvió tarde» (nucleo/historial.js), porque el cliente que devolvió tarde, pagó y
    // cerró es el caso normal y los abiertos nunca lo ven (H-4). La ventana de un año la aplica la regla, no esta función. Un `fallo` viaja
    // tal cual: una lectura caída no es «un cliente sin historial».
    historialDelCliente: cliente && historial
      ? { datos: historial.datos.filter((c) => c.clienteId === cliente.id), fallo: Boolean(historial.fallo) }
      : null,
    contratosDelCarro: ajeno || !carroId ? [] : contratosAbiertos.filter((c) => c.carroId === carroId),
    reservasDelCarro: ajeno || !carroId ? [] : reservas.filter((r) => r.carroId === carroId && r.id !== reservaId),
    flota,
    reservas,
    contratosAbiertos,
    reservaDeOrigenId: reservaId,
    hoy,
  };
}

/**
 * Los avisos de la salida más, si lo escrito en «Monto» pasa de lo que se debe hoy
 * (`debeHoy`: el total de la salida, menos el anticipo ya pagado), el de cobrar de más,
 * al principio y en rojo. Es la misma frase que ya da «Recibir carro»
 * (`textoAvisoSobrecobro`): un aviso, no un candado — a veces se cobra de más a propósito.
 * En la prueba del sistema (7 oct 2026) se escribió Q28,000 en una renta de Q2,800 y nada lo
 * dijo: el contrato quedó con Q25,200 a favor del cliente.
 */
export function avisosConSobrecobro(avisos, debeHoy, montoSinRecargo) {
  const texto = textoAvisoSobrecobro(debeHoy, montoSinRecargo);
  return texto ? [{ nivel: 'alto', mensaje: texto }, ...avisos] : avisos;
}

/**
 * El anticipo YA PAGADO de la reservación pasa de lo que cuesta la salida: el monto que se
 * sugiere cobrar hoy queda en Q0.00 (`montoSalidaConAnticipo` no baja de cero) y la pantalla
 * seguía callada, pero el contrato se guarda con un pago por el anticipo ENTERO — Q3,600 a
 * favor del cliente en una renta de Q1,400 con un anticipo de Q5,000 (un cero de más en la
 * reservación, con «Ya pagó» marcado: un pago que nadie hizo). Es la misma clase de error
 * que avisa `avisosConSobrecobro`, con la misma frase, para el dinero que no se escribe aquí
 * sino que viene de la reservación. Un aviso, no un candado. Sin total todavía (días o
 * precio sin llenar) no dice nada: no hay con qué comparar.
 */
export function avisoAnticipoDeMas(totalSalida, reserva) {
  if (!reserva?.anticipoPagado) return null;
  const total = q(totalSalida);
  const anticipo = q(reserva.anticipo);
  if (!(total > 0) || !(anticipo > total)) return null;
  return `El anticipo ya pagado (${dinero(anticipo)}) es más de lo que cuesta la salida (${dinero(total)}). `
    + `Van a quedar ${dinero(q(anticipo - total))} a favor del cliente.`;
}

/**
 * Lo que dice el cuadro del carro cuando no está en la flota: «no se encontró» solo si la
 * flota se leyó bien. Con la lectura caída decía lo mismo —«no se encontró este carro, o ya no
 * está disponible, marca carro ajeno»— y empujaba a rentar como ajeno un carro propio, que
 * quedaría sin `carroId` y la flota nunca se enteraría de que salió (prueba del sistema, 7 oct 2026).
 */
export function textoCarroPropioNoEncontrado(falloFlota) {
  return falloFlota
    ? 'No se pudo leer la flota, así que no se sabe si este carro está disponible. Revisa tu conexión e intenta de nuevo.'
    : 'No se encontró este carro, o ya no está disponible. Marca "carro ajeno" si es de otra persona.';
}

/**
 * Lo que se le dice al mostrador cuando la salida no se pudo guardar. Un fallo cualquiera (la nube no contestó)
 * se arregla intentando de nuevo. El rechazo porque la reservación ya salió en otro contrato, se canceló o
 * cambió NO: reintentar se negaría otra vez, y la frase del rechazo ya dice qué hacer (H-3, prueba del
 * sistema, 7 oct 2026). Función pura.
 */
export function textoFalloAlGuardarElContrato(error) {
  if (error?.codigo === CODIGO_RESERVACION_CAMBIO) return error.message;
  return 'No se pudo guardar el contrato. Intenta de nuevo.';
}

/**
 * Lo que impide guardar la salida, o `null` si se puede guardar. Función pura: antes
 * estas reglas estaban sueltas dentro de `guardar()`, donde ninguna prueba las veía.
 * El orden es el de siempre (cliente, carro, placas, días y precio, quién lo rentó); la
 * fecha y los negativos son lo que faltaba (prueba del sistema, 7 oct 2026):
 *
 * - Una fecha de salida que no existe, como el año con cinco dígitos que el campo de
 *   fecha deja teclear («20261-10-21»), se guardaba tal cual: contrato cobrado, con
 *   devolución prevista «+020261-10», fuera de la lista del mes y de la flota.
 *   Vacía NO es un error: sin fecha se usa la de hoy.
 * - «Faltan los días o el precio» solo miraba el cero, así que «-3 días × Q700» o un
 *   precio de «-700» se guardaban con un total negativo.
 */
export function motivoParaNoGuardar({
  hayCliente, ajeno, hayCarroPropio, falloFlota = false, placasAjeno, fechaSalida, dias, precioDia, empleado = null,
  listaDeEmpleados = { leida: true, fallo: false, cantidad: 1 }, cobrosExtra = {}, seEntroSinCarro = false,
  carroFueraDeServicio = false,
}) {
  if (!hayCliente) return 'Elige o da de alta un cliente antes de guardar.';
  if (!ajeno && !hayCarroPropio) {
    // Son dos situaciones distintas y decirlas al revés manda a dar una vuelta de balde: quien entró por
    // «Nuevo contrato» (#/sacar, sin carro) todavía no ha escogido ninguno, así que «vuelve a la flota» no
    // es lo que tiene que hacer — tiene que escoger aquí mismo. (26 de noviembre de 2026.)
    if (seEntroSinCarro && !falloFlota) {
      return 'Escoge un carro de la flota, o marca «Carro ajeno» si es subarrendado.';
    }
    return falloFlota
      ? 'No se pudo leer la flota, así que no se sabe si este carro está disponible. Revisa tu conexión e intenta de nuevo.'
      : 'Este carro ya no está disponible. Vuelve a la flota e intenta de nuevo.';
  }
  // Un carro que pasó al TALLER mientras él llenaba el formulario (otra computadora lo marcó) no puede
  // salir en un contrato. La pantalla ya lo saca del menú cuando llega la sincronía, pero `carroPropio()`
  // lo seguía encontrando porque sigue en la flota, y al guardar nadie lo miraba: la pantalla mostraba
  // «escoge un carro» y el cliente firmaba por el que está en el taller. Lo encontró un agente adversario.
  // (27 de noviembre de 2026.)
  if (!ajeno && carroFueraDeServicio) {
    return 'Ese carro está fuera de servicio, así que no puede salir. Escoge otro de la flota.';
  }
  if (ajeno && !placasAjeno) return 'Completa al menos las placas del carro ajeno.';
  if (fechaSalida && !esFechaISO(fechaSalida)) return 'La fecha de salida no es válida. Revisa el año.';
  if (!dias || !precioDia) return 'Faltan los días o el precio por día.';
  if (dias < 0 || precioDia < 0) return 'Los días y el precio por día no pueden ser negativos.';
  // El campo de días declara paso 1 y mínimo 1, pero la pantalla no deja que el navegador lo exija
  // (novalidate). «2.5 días» cobraba 2.5 × el precio y calculaba la devolución con 2: el dinero y la
  // fecha contaban días distintos (prueba del sistema, 7 oct 2026).
  if (!Number.isInteger(dias)) return 'Los días tienen que ser un número entero, sin decimales.';
  // Los cobros extra declaran mínimo 0 y tampoco se exigía: un «Varios -200» era un descuento escondido
  // en una línea de cobro.
  const negativos = Object.entries(ETIQUETAS_COBROS_EXTRA).filter(([campo]) => cobrosExtra[campo] < 0).map(([, etiqueta]) => etiqueta);
  if (negativos.length) return `No pueden ser negativos: ${negativos.join(', ')}.`;
  return motivoDelEmpleado(empleado, listaDeEmpleados);
}

/**
 * Por qué no se puede guardar por el empleado que rentó, o `null` si está bien. «Quién lo rentó» se escoge de la
 * lista de empleados y de ella sale el porcentaje de comisión que se sella en el contrato, así que no hay forma de
 * guardar sin escoger a alguien — y las razones de que no haya a quién escoger son distintas y piden cosas distintas:
 * la lista no llegó (revisa tu conexión: no se sabe a quién se le acredita ni con qué porcentaje), no hay empleados
 * todavía (el dueño los da de alta), o el escogido no tiene porcentaje (el dueño lo anota).
 *
 * `listaDeEmpleados` es `{ leida, fallo, cantidad }` de la lista de activos. Una lectura fallida NO se dice «no hay
 * empleados»: no se sabe, y mandar a quien rentó a pedir que den de alta a quien ya existe es lo contrario de ayudar.
 */
function motivoDelEmpleado(empleado, { leida, fallo, cantidad }) {
  if (!empleado) {
    if (!leida) return 'Todavía se está leyendo la lista de empleados. Espera un momento y escoge quién lo rentó.';
    if (fallo && !cantidad) {
      return 'No se pudo leer la lista de empleados, así que no se sabe quién puede rentar ni con qué porcentaje. Revisa tu conexión e intenta de nuevo.';
    }
    if (!cantidad) return 'Todavía no hay empleados registrados. El dueño los da de alta en Dinero, en Empleados.';
    return 'Falta quién lo rentó.';
  }
  if (datosDelContratoPara(empleado) === null) {
    return `A ${String(empleado.nombre ?? '').trim() || 'este empleado'} le falta el porcentaje de comisión. El dueño lo anota en Dinero, en Empleados.`;
  }
  return null;
}

/** Los cobros extra de la salida, con el nombre que lee el dueño en el formulario. */
const ETIQUETAS_COBROS_EXTRA = {
  seguroDia: 'Seguro',
  seguroTercerosDia: 'Seguro de terceros',
  seguroMenoresDia: 'Seguro de menores',
  seguroPaiDia: 'Seguro PAI',
  deducible: 'Deducible',
  deducibleBajo: 'Deducible bajo',
  cartaPoderPrecio: 'Carta poder — precio',
  variosPrecio: 'Varios — precio',
};

/**
 * Los lectores de campos del formulario: `val` (texto crudo), `texto` (sin
 * espacios de más), `num` (por `q()`, como todo el dinero) y `marcado`. `el(id)`
 * devuelve el campo con ese id (o nada). Viven aquí, y no dentro de la
 * pantalla, para que una prueba los use tal cual contra campos de mentira.
 */
export function lectorDeCampos(el) {
  const val = (id) => el(id)?.value ?? '';
  return {
    val,
    num: (id) => q(val(id)),
    texto: (id) => val(id).trim(),
    marcado: (id) => Boolean(el(id)?.checked),
  };
}

/**
 * Las tarjetas que se GUARDAN, leídas de las cajas: del número completo solo los últimos 4 dígitos, y del CBC nada (ADR-001: esto
 * es lo que alimenta a `construirContrato`, y lo que sale de aquí se guarda en el contrato). La segunda solo si se marcó
 * «Agregar segunda tarjeta».
 */
export function leerTarjetasDe({ val, texto, num, marcado }) {
  const tarjetas = [{
    ultimos4: ultimos4Digitos(val('sc-t1-numero')),
    // Pasa por `vencimientoTarjeta` al LEER, y no solo al salir del campo: lo que se guarda no puede
    // depender de que un evento del navegador haya alcanzado a correr. Lo que no es un mes y un año se
    // guarda VACÍO, nunca tal cual: iría derecho al contrato impreso como si fuera una fecha de verdad.
    vencimiento: vencimientoTarjeta(texto('sc-t1-vencimiento')),
    banco: texto('sc-t1-banco'),
    autorizacion: texto('sc-t1-autorizacion'),
    montoAutorizado: num('sc-t1-monto'),
  }];
  if (marcado('sc-t2-agregar')) {
    tarjetas.push({
      ultimos4: ultimos4Digitos(val('sc-t2-numero')),
      vencimiento: vencimientoTarjeta(texto('sc-t2-vencimiento')),
      banco: texto('sc-t2-banco'),
      autorizacion: texto('sc-t2-autorizacion'),
      montoAutorizado: num('sc-t2-monto'),
    });
  }
  return tarjetas;
}

/**
 * El número completo y el CBC, tal como se tecleron (ADR-001, aclaración del 16 de octubre de 2026): `[{ numero, cbc }]`, una por
 * cada tarjeta del formulario y en su orden. Es el ÚNICO lugar del archivo donde se leen las cajas del CBC y donde se lee el
 * número completo para algo más que sacarle los últimos 4. Solo se llama al guardar (`guardar`); el resultado se junta con
 * `tarjetasParaImprimir` y se entrega a `irDespuesDeGuardar` (que lo deja en el traspaso). No se pasa a `construirContrato`, ni se
 * escribe en ningún almacén, ni se muestra, ni se apunta en la consola.
 */
export function leerTarjetasEscritasDe({ val, marcado }) {
  const escritas = [{ numero: val('sc-t1-numero'), cbc: val('sc-t1-cbc') }];
  if (marcado('sc-t2-agregar')) escritas.push({ numero: val('sc-t2-numero'), cbc: val('sc-t2-cbc') });
  return escritas;
}

/**
 * Lee el formulario y arma lo que `construirContrato` recibe. Es el puente
 * entre los ids de la pantalla y los campos del contrato, y por eso vive fuera
 * de la pantalla: dentro, nada lo podía probar y un id mal escrito o un campo
 * olvidado (el dueño, por ejemplo) guardaba contratos incompletos con la suite
 * en verde (hallazgo I-2).
 *
 * `lector` es `lectorDeCampos(el)`; `estado` trae lo que la pantalla recuerda
 * fuera de los campos: `contratoId`, `cliente`, `carro` (el de la flota que
 * dice la URL), `duenoEscogido`, `empleadoEscogido` y `tarjetas` (ya leídas, ver `leerTarjetas`).
 */
export function leerFormularioDe({ texto, num, marcado }, estado, numero) {
  const {
    contratoId, cliente, carro, duenoEscogido, empleadoEscogido, tarjetas,
  } = estado;
  const ajeno = marcado('sc-ajeno');
  // Del empleado escogido salen el id, el nombre de ese día y el porcentaje de ese día; no se lee ningún campo: el
  // mostrador no escribe ni ve el porcentaje (§12b). Sin empleado (o sin porcentaje) quedan vacíos y no se guarda.
  const delEmpleado = datosDelContratoPara(empleadoEscogido) ?? {
    empleadoId: null, empleadoCodigo: null, rentadoPor: '', porcentajeComision: null,
  };
  const dueno = duenoDelContrato({
    escogido: duenoEscogido, buscado: texto('sc-dueno-buscar'), nuevo: texto('sc-nd-nombre'),
  });
  return {
    id: contratoId,
    numero,
    cliente,
    ajeno,
    carro: ajeno ? null : carro,
    carroAjeno: ajeno ? {
      placas: texto('sc-ajeno-placas'), tipo: texto('sc-ajeno-tipo'), marca: texto('sc-ajeno-marca'),
      color: texto('sc-ajeno-color'), modelo: texto('sc-ajeno-modelo'),
      // El nombre tal como se vio ese día (ver construirContrato y
      // duenoDelContrato): el del dueño escogido o, si no se escogió a nadie,
      // lo que se escribió.
      dueno: dueno.dueno,
      costoDia: num('sc-ajeno-costo'),
    } : null,
    duenoId: ajeno ? dueno.duenoId : null,
    fechaSalida: texto('sc-fecha-salida') || hoyISO(),
    // Pasa por hora24 también al LEER, y no solo al salir del campo: lo que se guarda
    // no puede depender de que el evento `change` alcance a correr (Enter dentro
    // del campo, según el navegador). Una hora a medias queda vacía, no inventada.
    horaSalida: hora24(texto('sc-hora-salida')),
    lugar: texto('sc-lugar'),
    dias: num('sc-dias'),
    precioDia: num('sc-precio-dia'),
    kmSalida: num('sc-km-salida'),
    // Es un campo para escribir, no una lista (16 de noviembre de 2026: «Lo que yo quería era escribirlo en vez de que me desgloses en esa
    // pestaña de opciones»; la hora hizo lo mismo el 3 de octubre). Se guarda tal cual lo escribió: no se traduce ni se compara contra
    // «Lleno, 3/4…» porque los contratos viejos traen esas palabras y los nuevos traen lo que él quiera. Nada calcula con él.
    combustibleSalida: texto('sc-combustible-salida'),
    seguroDia: num('sc-seguro-dia'),
    seguroTercerosDia: num('sc-seguro-terceros-dia'),
    seguroMenoresDia: num('sc-seguro-menores-dia'),
    seguroPaiDia: num('sc-seguro-pai-dia'),
    deducible: num('sc-deducible'),
    deducibleBajo: num('sc-deducible-bajo'),
    cartaPoderDestino: texto('sc-carta-poder-destino'),
    cartaPoderPrecio: num('sc-carta-poder-precio'),
    variosDescripcion: texto('sc-varios-descripcion'),
    variosPrecio: num('sc-varios-precio'),
    tarjetas,
    forma: texto('sc-pago-forma') || 'efectivo',
    porcentajeTarjeta: num('sc-pago-porcentaje'),
    montoPago: num('sc-pago-monto'),
    rentadoPor: delEmpleado.rentadoPor,
    empleadoId: delEmpleado.empleadoId,
    empleadoCodigo: delEmpleado.empleadoCodigo,
    porcentajeComision: delEmpleado.porcentajeComision,
    conductorAdicional: {
      nombre: texto('sc-conductor-nombre'),
      licencia: texto('sc-conductor-licencia'),
      identificacion: texto('sc-conductor-identificacion'),
    },
    observaciones: texto('sc-observaciones'),
  };
}

/**
 * Tarea 9, Reglas 1 y 3 del dueño sobre el anticipo de una reservación:
 *
 * - Pagado: ya no hace falta cobrarlo otra vez a la salida, así que el monto
 *   que se sugiere cobrar HOY se reduce por exactamente ese anticipo — el
 *   mismo error que ya le costó una vuelta cara al dueño (§ arriba: "recibir
 *   sin cobrar" con el cliente ya pagado) fue justo no hacer esta resta por
 *   él. El anticipo en sí se registra aparte (ver conAnticipoComoPago), así
 *   que lo cobrado en total sigue siendo el total de la salida, ni un
 *   centavo de más ni de menos.
 * - Pendiente: no se resta nada. Sigue siendo parte de lo que se cobra
 *   ahora, tal cual lo pide la Regla 3 ("do not subtract it from anything").
 *
 * Función pura: recibe el totalSalida ya calculado (lineasSalida/resumen) y
 * la reservación, nunca toca el DOM, para poder probarla con los montos
 * exactos del ejemplo.
 */
export function montoSalidaConAnticipo(totalSalida, reserva) {
  const total = q(totalSalida);
  if (!reserva?.anticipoPagado) return total;
  const anticipo = q(reserva.anticipo);
  if (!(anticipo > 0)) return total;
  return Math.max(0, q(total - anticipo));
}

/**
 * Tarea 9, Regla 1: un anticipo ya pagado se agrega al contrato como un pago
 * de verdad, con la fecha de la reservación (no la de hoy) — nunca a mano,
 * siempre por `agregarPago` (datos.js), que es el único lugar que calcula el
 * recargo de tarjeta y reconstruye `pagos[]` sin pisar lo que ya había. Un
 * anticipo pendiente (Regla 3) no agrega nada: nunca existió como pago.
 *
 * `forma` por defecto es 'efectivo' (Regla 2: una reservación no sabe cómo
 * se pagó el anticipo, y adivinar 'tarjeta' le sumaría un 12% que nadie pidió).
 */
export function conAnticipoComoPago(contrato, reserva, { forma, porcentajeTarjeta } = {}) {
  if (!reserva?.anticipoPagado) return contrato;
  const anticipo = q(reserva.anticipo);
  if (!(anticipo > 0)) return contrato;
  const formaAnticipo = forma || 'efectivo';
  return agregarPago(contrato, {
    monto: anticipo,
    forma: formaAnticipo,
    porcentajeTarjeta: formaAnticipo === 'tarjeta' ? q(porcentajeTarjeta) : 0,
    fecha: reserva.fechaSalida,
  });
}

// ---------- Los buscadores de cliente y de dueño: qué se dibuja ----------
//
// Funciones puras, sin DOM, para poder probar la regla que más cuesta aquí:
// una lectura que FALLÓ no se dibuja como "no hay nada". El mostrador vería
// "Sin resultados. Puedes darlo de alta abajo", daría de alta a quien ya
// existía, y la historia de esa persona (o la cuenta de ese dueño) se partiría
// en dos — el mismo daño que estos buscadores existen para evitar. Los dos
// buscadores dicen lo mismo y por la misma razón, así que comparten estas
// funciones: lo único que cambia es el sustantivo y el texto buscable.
//
// (Las demás lecturas de esta pantalla —flota, contratos, reservaciones— no
// tienen una barra de fallo; ver el comentario de la carga más abajo.)

/** Cuántos resultados se dibujan a lo más. */
const MAX_RESULTADOS = 8;

/**
 * Lo que cambia entre un buscador y otro: cómo se nombra la lista, qué se busca en cada ficha y, solo en quien lo
 * necesite, cómo se busca (`buscar`) y qué se le dice (`frases`).
 *
 * Los empleados buscan por código o por nombre, con el código exacto primero (`buscarEmpleados`), y no se dan de alta
 * aquí —solo el dueño, detrás de su contraseña—, así que sus frases no mandan a «darlo de alta abajo». Su lista tampoco
 * tiene copia local: una lectura fallida no tiene «lista de este equipo, que puede estar desactualizada».
 */
const LISTAS = {
  clientes: { plural: 'clientes', singular: 'cliente', textoDe: textoDeCliente },
  duenos: { plural: 'dueños', singular: 'dueño', textoDe: textoDeDueno },
  empleados: {
    plural: 'empleados',
    singular: 'empleado',
    textoDe: textoDeEmpleado,
    buscar: buscarEmpleados,
    frases: {
      sinLecturaResultados: 'No se pudo leer la lista de empleados, así que no se sabe quién puede rentar. Revisa tu conexión e intenta de nuevo.',
      sinResultados: 'Sin resultados. Si es un empleado nuevo, el dueño lo da de alta en Dinero, en Empleados.',
      avisoSinLista: 'No se pudo leer la lista de empleados, así que no se sabe quién puede rentar el carro. Vuelve a intentar.',
    },
  },
};

/**
 * Lo que va debajo de una caja de búsqueda: las filas que coinciden y, si no
 * hay ninguna, la frase que explica por qué.
 *
 * - `tipo`: 'clientes' o 'duenos'.
 * - `leida`: la primera lectura de la lista ya llegó (bien o mal). Antes de
 *   eso la lista vacía no significa nada.
 * - `fallo`: la nube no contestó (`{ datos, fallo }` de cargarClientes y
 *   cargarDuenos).
 *
 * Sin coincidencias, "Sin resultados" solo se dice cuando la lista se leyó de
 * verdad. Con la lectura caída, no encontrar a alguien no prueba que no exista.
 */
export function resultadosDeLista({
  tipo, items, fallo, leida, consulta,
}) {
  const {
    plural, textoDe, buscar, frases = {},
  } = LISTAS[tipo];
  if (!String(consulta ?? '').trim()) return { filas: [], mensaje: '' };
  if (!leida) return { filas: [], mensaje: `Leyendo la lista de ${plural}...` };

  const lista = Array.isArray(items) ? items : [];
  const filas = (buscar ? buscar(lista, consulta) : filtrar(lista, consulta, textoDe)).slice(0, MAX_RESULTADOS);
  if (filas.length) return { filas, mensaje: '' };

  if (fallo && !lista.length) {
    return { filas, mensaje: frases.sinLecturaResultados ?? `No se pudo leer la lista de ${plural}, así que no se sabe si ya está registrado.` };
  }
  if (fallo) {
    return {
      filas,
      mensaje: 'No aparece en la lista de este equipo, que puede estar desactualizada: puede que sí esté registrado.',
    };
  }
  return { filas, mensaje: frases.sinResultados ?? 'Sin resultados. Puedes darlo de alta abajo.' };
}

/**
 * La frase fija que acompaña a una caja de búsqueda mientras la lectura esté
 * caída — vacía cuando todo va bien o todavía no se sabe. Es aparte de
 * resultadosDeLista porque tiene que verse aunque no haya nada escrito: el
 * mostrador debe enterarse ANTES de decidir dar de alta a alguien.
 *
 * Y se calla en cuanto ya se escogió a alguien (`elegido`): el aviso existe
 * para frenar un alta duplicada, y con la ficha ya escogida ese riesgo pasó.
 * Dejarlo puesto era una caja roja sobre toda la renta por el resto de la
 * sesión (hallazgo M-2 de la revisión). Si el mostrador pulsa "Cambiar", el
 * riesgo vuelve y el aviso con él.
 */
export function avisoDeLista({
  tipo, leida, fallo, cantidad, elegido = false,
}) {
  const { plural, singular, frases = {} } = LISTAS[tipo];
  if (elegido || !leida || !fallo) return '';
  if (!cantidad) {
    return frases.avisoSinLista ?? `No se pudo leer la lista de ${plural}, así que no se sabe si el ${singular} ya está registrado. `
      + 'Vuelve a intentar antes de dar de alta a uno nuevo.';
  }
  return `No se pudo actualizar la lista de ${plural}. Se usa la de este equipo, que puede estar desactualizada.`;
}

/**
 * La lista que llegó de la nube más las altas hechas en esta misma pantalla.
 * La sincronía de atrás trae la lista tal como estaba cuando se pidió: si el
 * mostrador dio de alta a alguien mientras tanto, esa persona no viene en
 * ella, y sin esto el buscador "no la encontraría" y se daría de alta dos
 * veces. Si la nube ya la trae, manda la versión de la nube.
 */
export function conAltasDeHoy(datos, altas) {
  const lista = Array.isArray(datos) ? datos : [];
  const ids = new Set(lista.map((d) => d.id));
  return [...lista, ...altas.filter((a) => !ids.has(a.id))];
}

/**
 * Todo lo que se dibuja de un buscador, decidido sin tocar el DOM: la frase
 * fija de arriba, si se ve el botón de reintentar, y la lista flotante con sus
 * filas o la frase que explica por qué no hay ninguna. `pintar` (más abajo)
 * solo copia esto a la pantalla, así que lo que importa —que una lectura caída
 * no se dibuje como "no hay nada" y que el aviso se vaya al escoger— queda
 * dentro de lo que se prueba.
 *
 * - `items`: la lista tal como llegó (copia local o nube); `altas`: las fichas
 *   dadas de alta en esta sesión (ver conAltasDeHoy). Van aparte porque el
 *   aviso cuenta solo lo que llegó: una alta de hoy no hace que una lectura
 *   caída "haya funcionado".
 * - `elegido`: ya se escogió a alguien; el aviso se calla (ver avisoDeLista).
 *
 * El reintento solo se ofrece cuando no hay nada que mostrar: con una copia
 * local la lista ya sirve y la nube se vuelve a intentar sola la próxima vez.
 */
export function vistaDeBuscador({
  tipo, items, altas = [], fallo, leida, consulta, elegido = false,
}) {
  const lista = Array.isArray(items) ? items : [];
  const aviso = avisoDeLista({
    tipo, leida, fallo, cantidad: lista.length, elegido,
  });
  const reintentar = Boolean(aviso) && lista.length === 0;
  if (!String(consulta ?? '').trim()) {
    return {
      aviso, reintentar, abierta: false, filas: [], mensaje: '',
    };
  }
  const { filas, mensaje } = resultadosDeLista({
    tipo, items: conAltasDeHoy(lista, altas), fallo, leida, consulta,
  });
  return {
    aviso, reintentar, abierta: true, filas, mensaje,
  };
}

// ---------- La lista de cada buscador: UNA lectura por sesión ----------

/**
 * Lo que un buscador sabe de su lista, y cuándo la vuelve a pedir a la nube.
 * Sin DOM: `cargar` es cargarClientes o cargarDuenos (o uno de mentira en las
 * pruebas) y devuelve `{ datos, fallo }` — la copia local al instante y la
 * nube por detrás, que avisa por `alLlegar` si trae cambios o si falla.
 *
 * Se crea UNA vez por sesión (ver `listaDeClientes` abajo), no una por cada
 * apertura de la pantalla. Antes de la Tarea 5 el cliente se sincronizaba una
 * sola vez por sesión; al pasar al buscador nuevo cada apertura de "Sacar
 * carro" volvió a leer la colección ENTERA de la nube — una lectura de todos
 * los clientes por cada renta, en la pantalla que más se abre (hallazgo M-4).
 *
 * La regla para ganar esa velocidad sin perder la honestidad: **solo se
 * recuerda una lectura buena.** Una lectura que falló (al abrir, o después —
 * la nube que contesta tarde con un error cuando ya se sirvió la copia local)
 * se vuelve a pedir en la apertura siguiente, nunca queda fijada como "ya se
 * leyó". Si no, una caída de internet de un minuto dejaría la lista vacía, y
 * la pantalla diciendo "Sin resultados", por el resto de la sesión.
 *
 * - `leer()`: pide la lista si hace falta. Con una lectura buena ya en memoria
 *   no hace nada; con una en vuelo, se le une en vez de pedir otra; con una
 *   fallida, vuelve a pedir. `leer({ forzar: true })` pide siempre (el botón
 *   "Volver a intentar"). Nunca rechaza: sus errores quedan en `estado()`.
 * - `estado()`: `{ items, altas, fallo, leida }`. `fallo` es "la nube no
 *   contestó", jamás "no hay nada"; una respuesta sin forma de respuesta o un
 *   `cargar` que revienta (IndexedDB mismo) también cuentan como fallo.
 * - `escuchar(fn)`: la pantalla abierta pide que se le avise cuando llegue
 *   algo. Solo una escucha a la vez: la de la última pantalla abierta.
 * - `registrarAlta(ficha)`: lo dado de alta en esta sesión se recuerda aquí,
 *   porque la lista que ya está en memoria no lo trae y la siguiente apertura
 *   no la vuelve a pedir (ver conAltasDeHoy).
 * - `olvidar()`: la lista en memoria ya no es de fiar (alguien más pudo haber
 *   guardado fichas) y se tira la lectura en vuelo; la próxima apertura lee.
 */
export function crearListaDeSesion({ cargar }) {
  let items = [];
  let fallo = false;
  let leida = false;
  let enCurso = null;
  // El número de la última lectura pedida: lo que conteste una más vieja (la
  // sincronía tardía de una lectura anterior) ya no puede pisar a la nueva.
  let vigente = 0;
  let alCambiar = null;
  const altas = [];

  function recibir(r) {
    items = Array.isArray(r?.datos) ? r.datos : [];
    // Una lectura sin forma de lectura (no debería pasar) cuenta como fallo:
    // nunca como "no hay nada".
    fallo = r ? Boolean(r.fallo) : true;
    leida = true;
    if (alCambiar) alCambiar();
  }

  async function pedirALaNube() {
    const mia = vigente + 1;
    vigente = mia;
    const sigue = () => mia === vigente;
    try {
      const r = await cargar((tarde) => { if (sigue()) recibir(tarde); });
      if (sigue()) recibir(r);
    } catch {
      // Solo si IndexedDB mismo falla: se conserva lo que ya había, marcado
      // como fallo.
      if (sigue()) recibir({ datos: items, fallo: true });
    }
  }

  return {
    estado: () => ({
      items, altas: [...altas], fallo, leida,
    }),
    escuchar(fn) { alCambiar = fn; },
    registrarAlta(ficha) { altas.push(ficha); },
    olvidar() {
      vigente += 1;
      enCurso = null;
      leida = false;
    },
    leer({ forzar = false } = {}) {
      if (!forzar) {
        if (enCurso) return enCurso;
        if (leida && !fallo) return Promise.resolve();
      }
      const lectura = pedirALaNube().finally(() => { if (enCurso === lectura) enCurso = null; });
      enCurso = lectura;
      return lectura;
    },
  };
}

/**
 * Los empleados que trabajan aquí, como `{ datos, fallo }` para `crearListaDeSesion`: los de baja no salen al escoger
 * quién rentó (siguen en la ficha y en sus contratos viejos). Una lectura fallida sigue siendo un fallo con `datos`
 * en `null` (`cargarEmpleados`): jamás se vuelve «no hay empleados».
 */
export async function cargarEmpleadosActivos(_alLlegar, { leer = cargarEmpleados } = {}) {
  const r = await leer();
  if (r?.fallo || !Array.isArray(r?.datos)) return { datos: null, fallo: true };
  return { datos: r.datos.filter(estaActivo), fallo: false };
}

// Las listas de la sesión: viven en el módulo, no en la pantalla, y por eso
// sobreviven de una apertura a otra. La de EMPLEADOS no está aquí a propósito: se lee de nuevo en cada apertura
// (ver `listaDeEmpleados` en pintarSacarCarro), porque de ella sale el porcentaje que se sella en el contrato y tiene
// que ser el de ahora, no el de la primera vez que se abrió esta pantalla en la sesión.
const listaDeClientes = crearListaDeSesion({ cargar: cargarClientes });
const listaDeDuenos = crearListaDeSesion({ cargar: cargarDuenos });

// Una ficha guardada en la pantalla de Clientes no pasa por aquí: sin esto, el
// cliente que acaba de dar de alta allá no aparecería en el buscador de acá
// hasta recargar, y el mostrador lo daría de alta por segunda vez — el
// duplicado que estos buscadores existen para evitar. Entrar a esa pantalla
// vence la lista; la próxima apertura de "Sacar carro" la lee otra vez (la copia
// local ya trae lo guardado y la nube se sincroniza por detrás, como siempre).
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#/clientes')) listaDeClientes.olvidar();
  });
}

// ---------- La plantilla estática (se pinta una sola vez) ----------

function campo(id, etiqueta, opciones = {}) {
  const {
    tipo = 'text', ancho = false, paso, minimo, valor = '', autocompletar, marcador, numerico, despues = '',
  } = opciones;
  const attrs = [
    paso !== undefined && `step="${paso}"`,
    minimo !== undefined && `min="${minimo}"`,
    autocompletar !== undefined && `autocomplete="${autocompletar}"`,
    marcador !== undefined && `placeholder="${esc(marcador)}"`,
    // El teclado numérico del teléfono y la tablet, sin volverlo type=number:
    // la hora lleva dos puntos, y un campo numérico no los deja escribir.
    numerico && 'inputmode="numeric"',
  ].filter(Boolean).join(' ');
  return `
    <label class="sc-campo${ancho ? ' ancho' : ''}">${esc(etiqueta)}
      <input type="${tipo}" id="${id}" value="${esc(valor)}" ${attrs}>${despues}
    </label>`;
}

// El tipo de input HTML que le corresponde a cada tipo de CAMPOS_CLIENTE
// (nucleo/cliente.js) — misma tabla que usa la ficha en clientes.js, para que
// un campo de fecha o de correo se vea y valide igual en las dos pantallas.
const TIPO_INPUT_CLIENTE = { fecha: 'date', correo: 'email', telefono: 'tel' };

/**
 * Detrás de "Más datos" va SOLO la segunda dirección — los campos que dicen
 * "adicional" — y nada más.
 *
 * Antes se escondía ahí todo lo que no fuera lo mínimo para entregar el
 * carro: nacionalidad, fecha de nacimiento, dónde se extendió el documento,
 * dónde y cuándo se emitió la licencia, municipio, país y a quién facturar.
 * El dueño lo corrigió: todo eso **va impreso en el contrato**, así que
 * esconderlo lo obliga a abrir el bloque en cada alta, que es justo lo
 * contrario de lo que "Más datos" debería ahorrarle.
 *
 * La segunda dirección sí es excepcional de verdad: es para el cliente que
 * vive en un lado y responde en otro, y la mayoría de altas no la llevan.
 */
const CAMPOS_ALTA_ADICIONALES = [
  'direccionAdicional', 'ciudadAdicional', 'estadoAdicional',
  'paisAdicional', 'telefonoAdicional',
];

/**
 * El aviso de documento repetido del alta rápida, ya dibujado (vacío si no hay nada que decir). La lista es
 * la de la sesión del buscador (crearListaDeSesion): lo que llegó (`items`, de la nube o de la copia local)
 * más las altas hechas en esta misma pantalla (`altas`, que esa lectura todavía no trae — ver conAltasDeHoy).
 * Mientras la lista no ha llegado (`leida` en falso) no se dice nada: no es un fallo, y al llegar la pantalla
 * vuelve a mirar. Si llegó con fallo y no hay coincidencia NO se afirma que no hay (vacío ≠ falló).
 * Solo informa: guardar el cliente nuevo no lo consulta. Se exporta para probarlo sin DOM.
 */
export function htmlAvisoDeDocumentoEnAlta({
  documento, items, altas = [], fallo = false, leida = true,
}) {
  if (!leida) return '';
  return htmlAvisoRepetido(avisoDeClienteRepetido({
    documento, clientes: conAltasDeHoy(items, altas), noSePudoLeer: fallo,
  }));
}

/** Lo que se le dice cuando lo que escribió en el vencimiento de la tarjeta no es un mes y un año. */
export const AVISO_DE_VENCIMIENTO = 'Eso no se entiende como un vencimiento. Escribe el mes y el año: «04/30», o «0430». '
  + 'Tal como está, el contrato saldría sin esa fecha.';

/**
 * Lo que debe quedar escrito en la casilla del vencimiento y qué aviso va debajo, a partir de lo que él
 * tecleó. Función pura, para poder probarla sin navegador: la pantalla solo la aplica.
 *
 * - Lo que se entiende se deja como va en el papel: «0430» y «4/30» quedan «04/30».
 * - Lo que NO se entiende se deja TAL COMO lo escribió, con el aviso debajo. Borrárselo le escondería el
 *   error; y lo que de verdad importa ya está a salvo, porque al guardar se vuelve a leer y eso no se
 *   guarda (ver `leerTarjetasDe`): al contrato nunca llega una fecha falsa.
 * - Un campo vacío no es un error: no todas las tarjetas se anotan con su vencimiento.
 */
export function vencimientoParaElCampo(escrito) {
  const texto = String(escrito ?? '').trim();
  const leido = vencimientoTarjeta(texto);
  if (leido) return { valor: leido, aviso: '' };
  return { valor: texto, aviso: texto ? AVISO_DE_VENCIMIENTO : '' };
}

/** Aplica `vencimientoParaElCampo` a la casilla y enseña u oculta su aviso ámbar. */
function arreglarVencimiento(campo, doc = typeof document === 'undefined' ? null : document) {
  const { valor, aviso: texto } = vencimientoParaElCampo(campo.value);
  campo.value = valor;
  // El documento se recibe: esta función buscaba su caja de aviso en el `document` GLOBAL, así que era lo
  // único del vencimiento que no se podía apretar en una prueba — y es la mitad visible de la regla (lo
  // que no es fecha se le deja escrito, con el aviso debajo). (3 de diciembre de 2026.)
  const caja = doc?.getElementById(`${campo.id}-aviso`);
  if (!caja) return;
  caja.innerHTML = texto ? htmlAvisoRepetido({ titulo: texto }) : '';
  caja.hidden = !texto;
}

/** El campo de CAMPOS_CLIENTE `c`, dibujado con el input id `sc-nc-<id>`. */
function campoAlta(c) {
  // Debajo del documento va el lugar del aviso de «ya hay un cliente con este documento».
  const despues = c.id === 'documento'
    ? '<div id="sc-nc-documento-repetido" class="rep-aviso" role="status" aria-live="polite" hidden></div>'
    : '';
  return campo(`sc-nc-${c.id}`, c.etiqueta, { tipo: TIPO_INPUT_CLIENTE[c.tipo] || 'text', despues });
}

/**
 * El campo de CAMPOS_DUENO `c`, dibujado con el input id `sc-nd-<id>`. Misma
 * tabla de tipos que el alta del cliente: un teléfono se ve como teléfono aquí
 * igual que allá.
 */
function campoAltaDueno(c) {
  return campo(`sc-nd-${c.id}`, c.etiqueta, { tipo: TIPO_INPUT_CLIENTE[c.tipo] || 'text' });
}

export function plantilla() {
  // novalidate: la validación nativa del navegador sale en el idioma del
  // navegador, no en español. Los avisos de guardar() (aviso(), en ui.js)
  // son los que de verdad hablan con el mostrador.
  //
  // El aviso rojo de cada buscador (cliente y dueño) va ARRIBA de su caja de
  // búsqueda, no debajo: la lista de resultados es `position: absolute` y se
  // dibuja justo debajo de la caja, así que un aviso puesto ahí quedaba tapado
  // por ella —con "alta a uno nuevo." como lo único legible— justo cuando la
  // lectura había fallado y el mostrador más necesitaba leerlo (hallazgo M-2).
  // (Se exporta solo para probar ese orden.)
  return `
    <form id="sc-form" class="sacar-carro" novalidate>
      <div class="sc-bloques">

        <section class="sc-bloque">
          <h2>1. Cliente</h2>
          <div id="sc-cliente-aviso" class="sc-carro-info sc-carro-aviso" hidden>
            <span id="sc-cliente-aviso-texto"></span>
            <button type="button" id="sc-cliente-reintentar" class="btn" hidden>Volver a intentar</button>
          </div>
          <div class="sc-cliente-buscar">
            <label class="sc-campo ancho">Buscar por nombre, apellido, DPI, licencia o teléfono
              <input type="search" id="sc-cliente-buscar" placeholder="Escribe para buscar...">
            </label>
            <ul id="sc-cliente-resultados" class="sc-cliente-resultados" hidden></ul>
          </div>
          <div id="sc-cliente-elegido" class="sc-cliente-elegido" hidden>
            <span id="sc-cliente-elegido-nombre"></span>
            <button type="button" id="sc-cliente-cambiar" class="btn">Cambiar</button>
          </div>
          <p class="sc-nota">
            ¿No está en la lista?
            <button type="button" id="sc-cliente-nuevo" class="btn">+ Nuevo cliente</button>
          </p>
          <div id="sc-cliente-alta" hidden>
            <div class="sc-campos">
              ${CAMPOS_CLIENTE.filter((c) => !CAMPOS_ALTA_ADICIONALES.includes(c.id)).map(campoAlta).join('')}
            </div>
            <label class="sc-checkbox">
              <input type="checkbox" id="sc-nc-mas-datos"> Segunda dirección (opcional)
            </label>
            <div id="sc-nc-mas-datos-campos" class="sc-campos" hidden>
              ${CAMPOS_CLIENTE.filter((c) => CAMPOS_ALTA_ADICIONALES.includes(c.id)).map(campoAlta).join('')}
            </div>
            <div class="sc-campo ancho">
              <button type="button" id="sc-cliente-guardar" class="btn btn-primario">Guardar cliente</button>
            </div>
          </div>
        </section>

        <section class="sc-bloque">
          <h2>2. Carro</h2>
          <!--
            Cuando se entra por «Nuevo contrato» (#/sacar, sin carro) el carro todavía está por escoger: la
            flota ya está en memoria, así que es un selector y no un buscador de la nube — no gasta ni una
            lectura más. Si se entró por «Sacar carro» de un carro, este selector no se dibuja.
          -->
          <div class="sc-campo ancho" id="sc-carro-escoger-campo" hidden>
            <label class="sc-campo ancho">¿Cuál carro de la flota?
              <select id="sc-carro-escoger"><option value="">— Escoge el carro —</option></select>
            </label>
          </div>
          <div id="sc-carro-info" class="sc-carro-info">Cargando...</div>
          <label class="sc-checkbox">
            <input type="checkbox" id="sc-ajeno"> Carro ajeno (no es de la flota propia)
          </label>
          <div id="sc-ajeno-campos" class="sc-campos" hidden>
            <!--
              Los subarrendados que ya se usaron antes, para no reescribirlos. Salen de los contratos
              anteriores (ahí vive un carro ajeno desde siempre), no de una colección nueva: así quedan
              guardados sin entrar a la flota. Decisión suya del 26 de noviembre de 2026.
            -->
            <div class="sc-campo ancho" id="sc-ajeno-usados-campo" hidden>
              <label class="sc-campo ancho">¿Ya lo has rentado antes?
                <select id="sc-ajeno-usados"><option value="">— Escribirlo a mano —</option></select>
              </label>
            </div>
            ${campo('sc-ajeno-placas', 'Placas')}
            ${campo('sc-ajeno-tipo', 'Tipo de vehículo')}
            ${campo('sc-ajeno-marca', 'Marca')}
            ${campo('sc-ajeno-color', 'Color')}
            ${campo('sc-ajeno-modelo', 'Modelo')}
            <div class="sc-campo ancho" id="sc-dueno">
              <div id="sc-dueno-aviso" class="sc-carro-info sc-carro-aviso" hidden>
                <span id="sc-dueno-aviso-texto"></span>
                <button type="button" id="sc-dueno-reintentar" class="btn" hidden>Volver a intentar</button>
              </div>
              <div class="sc-cliente-buscar">
                <label class="sc-campo ancho">Dueño del carro — buscar por nombre, teléfono o NIT
                  <input type="search" id="sc-dueno-buscar" placeholder="Escribe para buscar..." autocomplete="off">
                </label>
                <ul id="sc-dueno-resultados" class="sc-cliente-resultados" hidden></ul>
              </div>
              <div id="sc-dueno-elegido" class="sc-cliente-elegido" hidden>
                <span id="sc-dueno-elegido-nombre"></span>
                <button type="button" id="sc-dueno-cambiar" class="btn">Cambiar</button>
              </div>
              <p class="sc-nota">
                ¿No está en la lista?
                <button type="button" id="sc-dueno-nuevo" class="btn">+ Nuevo dueño</button>
              </p>
              <div id="sc-dueno-alta" hidden>
                <div class="sc-campos">
                  ${CAMPOS_DUENO.map(campoAltaDueno).join('')}
                </div>
                <div class="sc-campo ancho">
                  <button type="button" id="sc-dueno-guardar" class="btn btn-primario">Guardar dueño</button>
                </div>
              </div>
            </div>
            ${campo('sc-ajeno-costo', 'Costo por día', { tipo: 'number', paso: '0.01', minimo: '0' })}
          </div>
        </section>

        <section class="sc-bloque">
          <h2>3. Renta</h2>
          <div class="sc-campos">
            ${campo('sc-fecha-salida', 'Fecha de salida', { tipo: 'date', valor: hoyISO() })}
            ${campo('sc-hora-salida', 'Hora de salida (24 h)', { marcador: 'HH:MM', numerico: true })}
            ${campo('sc-lugar', 'Lugar')}
            ${campo('sc-dias', 'Días', { tipo: 'number', paso: '1', minimo: '1' })}
            ${campo('sc-precio-dia', 'Precio por día', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-km-salida', 'Kilometraje de salida', { tipo: 'number', paso: '1', minimo: '0' })}
            ${campo('sc-combustible-salida', 'Combustible', { marcador: 'FULL, 3/4, 1/2…', autocompletar: 'off' })}
          </div>
          <p class="sc-nota">Devolución prevista: <strong id="sc-devolucion-prevista">—</strong></p>
        </section>

        <section class="sc-bloque">
          <h2>4. Cobros extra</h2>
          <div class="sc-campos">
            ${campo('sc-seguro-dia', 'Seguro (por día, informativo)', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-seguro-terceros-dia', 'Seguro de terceros (por día, informativo)', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-seguro-menores-dia', 'Seguro de menores (por día)', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-seguro-pai-dia', 'Seguro PAI (por día)', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-deducible', 'Deducible (informativo)', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-deducible-bajo', 'Deducible bajo', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-carta-poder-destino', 'Carta poder — destino')}
            ${campo('sc-carta-poder-precio', 'Carta poder — precio', { tipo: 'number', paso: '0.01', minimo: '0' })}
            ${campo('sc-varios-descripcion', 'Varios — descripción')}
            ${campo('sc-varios-precio', 'Varios — precio', { tipo: 'number', paso: '0.01', minimo: '0' })}
          </div>
        </section>

        <section class="sc-bloque">
          <h2>5. Tarjetas</h2>
          <p class="sc-nota">
            El número completo y el CBC solo se usan para imprimir el contrato; nunca se guardan
            (ver ADR-001). Del sistema solo quedan los últimos 4 dígitos. Al guardar, pasan a la
            pantalla de imprimir sin guardarse en ningún lado, para no teclearlos otra vez.
          </p>
          <div class="sc-campos">
            ${campo('sc-t1-numero', 'Número completo', { autocompletar: 'off' })}
            ${campo('sc-t1-vencimiento', 'Vencimiento (MM/AA)', {
              numerico: true,
              marcador: 'MM/AA',
              despues: '<div id="sc-t1-vencimiento-aviso" class="rep-aviso" role="status" aria-live="polite" hidden></div>',
            })}
            ${campo('sc-t1-cbc', 'CBC', { autocompletar: 'off' })}
            ${campo('sc-t1-banco', 'Banco')}
            ${campo('sc-t1-autorizacion', 'Número de autorización')}
            ${campo('sc-t1-monto', 'Monto autorizado', { tipo: 'number', paso: '0.01', minimo: '0' })}
          </div>
          <label class="sc-checkbox"><input type="checkbox" id="sc-t2-agregar"> Agregar segunda tarjeta</label>
          <div id="sc-t2-campos" class="sc-campos" hidden>
            ${campo('sc-t2-numero', 'Número completo', { autocompletar: 'off' })}
            ${campo('sc-t2-vencimiento', 'Vencimiento (MM/AA)', {
              numerico: true,
              marcador: 'MM/AA',
              despues: '<div id="sc-t2-vencimiento-aviso" class="rep-aviso" role="status" aria-live="polite" hidden></div>',
            })}
            ${campo('sc-t2-cbc', 'CBC', { autocompletar: 'off' })}
            ${campo('sc-t2-banco', 'Banco')}
            ${campo('sc-t2-autorizacion', 'Número de autorización')}
            ${campo('sc-t2-monto', 'Monto autorizado', { tipo: 'number', paso: '0.01', minimo: '0' })}
          </div>
        </section>

        <section class="sc-bloque">
          <h2>6. Cierre del formulario</h2>
          <div class="sc-campos">
            <div class="sc-campo ancho" id="sc-empleado">
              <div id="sc-empleado-aviso" class="sc-carro-info sc-carro-aviso" hidden>
                <span id="sc-empleado-aviso-texto"></span>
                <button type="button" id="sc-empleado-reintentar" class="btn" hidden>Volver a intentar</button>
              </div>
              <div class="sc-cliente-buscar">
                <label class="sc-campo ancho">¿Quién lo rentó? — escribe su código o su nombre
                  <input type="search" id="sc-empleado-buscar" placeholder="Código o nombre..." autocomplete="off">
                </label>
                <ul id="sc-empleado-resultados" class="sc-cliente-resultados" hidden></ul>
              </div>
              <div id="sc-empleado-elegido" class="sc-cliente-elegido" hidden>
                <span id="sc-empleado-elegido-nombre"></span>
                <button type="button" id="sc-empleado-cambiar" class="btn">Cambiar</button>
              </div>
            </div>
            ${campo('sc-conductor-nombre', 'Conductor adicional — nombre')}
            ${campo('sc-conductor-licencia', 'Conductor adicional — licencia')}
            ${campo('sc-conductor-identificacion', 'Conductor adicional — identificación')}
            <label class="sc-campo ancho">Observaciones
              <textarea id="sc-observaciones" rows="2"></textarea>
            </label>
          </div>
        </section>

      </div>

      <aside class="sc-resumen">
        <h2>Detalle de la salida</h2>
        <ul id="sc-lineas" class="sc-lineas"><li class="sc-vacio">Todavía no hay nada que cobrar.</li></ul>

        <div id="sc-anticipo-pagado-bloque" hidden>
          <p class="sc-nota">
            Esta salida viene de una reservación con un anticipo <strong>ya pagado</strong>:
            <strong id="sc-anticipo-monto">Q0.00</strong> el <strong id="sc-anticipo-fecha">—</strong>.
            Se registra como un pago aparte, con esa fecha — no hace falta cobrarlo de nuevo, por eso ya
            está descontado del monto de abajo.
          </p>
          <div class="sc-campos">
            <label class="sc-campo">Forma en que se pagó el anticipo
              <select id="sc-anticipo-forma">
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="transferencia">Transferencia</option>
              </select>
            </label>
            <label class="sc-campo" id="sc-anticipo-porcentaje-campo" hidden>% de tarjeta del anticipo
              <input type="number" id="sc-anticipo-porcentaje" step="0.01" min="0" value="${PORCENTAJE_TARJETA_DEFECTO}">
            </label>
          </div>
          <p id="sc-anticipo-recargo" class="sc-nota" hidden></p>
        </div>
        <p id="sc-anticipo-pendiente-bloque" class="sc-nota" hidden>
          Esta salida viene de una reservación con un anticipo de
          <strong id="sc-anticipo-pendiente-monto">Q0.00</strong> todavía <strong>pendiente</strong> — sigue
          incluido en el monto de abajo, no se ha cobrado todavía.
        </p>

        <div class="sc-campos">
          <label class="sc-campo">Forma de pago
            <select id="sc-pago-forma">
              <option value="efectivo">Efectivo</option>
              <option value="tarjeta">Tarjeta</option>
              <option value="transferencia">Transferencia</option>
            </select>
          </label>
          <label class="sc-campo" id="sc-pago-porcentaje-campo" hidden>% de tarjeta
            <input type="number" id="sc-pago-porcentaje" step="0.01" min="0" value="${PORCENTAJE_TARJETA_DEFECTO}">
          </label>
          <label class="sc-campo">Monto sin recargo de tarjeta
            <input type="number" id="sc-pago-monto" step="0.01" min="0">
          </label>
        </div>

        <div class="sc-garantia-linea">
          <span>Garantía a bloquear en tarjeta</span>
          <strong id="sc-garantia">Q0.00</strong>
        </div>

        <ul id="sc-avisos" class="sc-avisos-lista"></ul>

        <div class="sc-garantia-linea">
          <span>Recargo de tarjeta</span>
          <strong id="sc-recargo-tarjeta">Q0.00</strong>
        </div>

        <div class="sc-total-linea">
          <strong>Total a cobrar</strong>
          <span id="sc-total">Q0.00</span>
        </div>

        <button type="submit" id="sc-guardar" class="btn btn-primario">Guardar e imprimir contrato</button>
      </aside>
    </form>`;
}

// ---------- Piezas del repintado ----------

function filaLinea(l) {
  const detalle = l.detalle ? ` <small>${esc(l.detalle)}</small>` : '';
  return `<li><span>${esc(l.concepto)}${detalle}</span><strong>${dinero(l.monto)}</strong></li>`;
}

function lineaAviso(a) {
  return `<li class="nivel-${esc(a.nivel)}">${esc(a.mensaje)}</li>`;
}

function filaCliente(c) {
  const nombre = nombreCompleto(c) || 'Sin nombre';
  const detalle = [c?.documento && `DPI ${c.documento}`, c?.telefono].filter(Boolean).join(' · ');
  return `<li data-id="${esc(c.id)}"><strong>${esc(nombre)}</strong>${detalle ? `<span>${esc(detalle)}</span>` : ''}</li>`;
}

function filaDueno(d) {
  const nombre = (d?.nombre || '').trim() || 'Sin nombre';
  const detalle = [d?.telefono, d?.nit && `NIT ${d.nit}`].filter(Boolean).join(' · ');
  return `<li data-id="${esc(d.id)}"><strong>${esc(nombre)}</strong>${detalle ? `<span>${esc(detalle)}</span>` : ''}</li>`;
}

/**
 * Una fila de los resultados de empleados: su nombre y su código, y NADA MÁS. El porcentaje de comisión no se muestra
 * en el mostrador (§12b del diseño): lo sella el contrato desde la ficha del empleado y solo se ve y se cambia en el
 * área de dinero. Se exporta para que una prueba fije que ni aquí ni en el recuadro del escogido aparece.
 */
export function filaEmpleado(e) {
  const nombre = (e?.nombre || '').trim() || 'Sin nombre';
  const codigo = String(e?.codigo ?? '').trim();
  return `<li data-id="${esc(e.id)}"><strong>${esc(nombre)}</strong>${codigo ? `<span>Código ${esc(codigo)}</span>` : ''}</li>`;
}

/** Lo que dice el recuadro del empleado ya escogido: código y nombre. Igual que la fila, sin el porcentaje. */
export function textoDelEmpleadoEscogido(e) {
  const nombre = (e?.nombre || '').trim() || 'Empleado sin nombre';
  const codigo = String(e?.codigo ?? '').trim();
  return codigo ? `${codigo} · ${nombre}` : nombre;
}

/**
 * El empleado que se escoge al pulsar Enter en la caja de búsqueda, o `null` si Enter no debe escoger a nadie. Es lo
 * que hace rápido el mostrador: teclear `6` y Enter. Escoge al que tiene EXACTAMENTE ese código, o al único que
 * quedó en la lista; con varios y ninguno exacto no adivina (Enter no envía el formulario ni escoge a quien no se pidió).
 */
export function empleadoParaEnter(filas, consulta) {
  const lista = Array.isArray(filas) ? filas : [];
  const buscado = normalizar(consulta);
  if (!buscado || !lista.length) return null;
  const exactos = lista.filter((e) => normalizar(e?.codigo) === buscado);
  if (exactos.length) return exactos[0];
  return lista.length === 1 ? lista[0] : null;
}

/**
 * Con qué empieza la dirección de ESTA pantalla, para saber si el mostrador sigue aquí (`sigoVigente`).
 *
 * SIN la barra final, y eso importa: el 26 de noviembre de 2026 se agregó «Nuevo contrato», que entra por
 * `#/sacar` a secas. Con `'#/sacar/'` esa dirección no calzaba, así que la pantalla se creía que él ya se
 * había ido DESDE EL PRIMER INSTANTE: no dibujaba la flota («No hay carros en la flota» con carros en la
 * flota), no se enteraba de lo que traía la nube, el alta de un cliente no lo dejaba escogido, y al
 * guardar no lo llevaba a imprimir. Lo encontró él usándolo. (27 de noviembre de 2026.)
 *
 * `#/sacar/v1` y `#/sacar/v1?reserva=r1` siguen calzando igual.
 */
export const PREFIJO_RUTA = '#/sacar';
let ultimoToken = 0;

/**
 * Dibuja "Sacar carro" dentro de `contenedor`, para el carro y, si viene de
 * una reservación (Tarea 9), la reservación de origen — los dos vienen
 * juntos en `parametroRuta` ('carroId' o 'carroId?reserva=reservaId'), ver
 * leerParametroRuta() arriba.
 */
export async function pintarSacarCarro(contenedor, parametroRuta, {
  // LOS APARATOS. Todo lo que esta pantalla toca del mundo de afuera entra por aquí, con su valor de
  // siempre puesto, para poder apretarla en una prueba sin navegador y sin Firebase. Es el mismo patrón que
  // ya tienen las dos pantallas de dinero (`pintarCuentas`). Hasta el 26 de noviembre de 2026 esto no se
  // podía medir: el CABLE entre lo que él aprieta y lo que se guarda era lo único del contrato sin probar,
  // y es el cable que decide QUÉ CARRO sale en el contrato.
  //
  // CUIDADO al tocar esta lista: un valor de siempre nunca puede llamarse a sí mismo
  // (`avisar = (t) => avisar(t)` se llama a sí mismo hasta reventar la pila). Pasó de verdad en
  // comisiones.js y una prueba lo vigila ahora en todo el sistema.
  doc = typeof document === 'undefined' ? null : document,
  rutaDeAhora = () => (typeof location === 'undefined' ? '' : location.hash),
  ahora = hoyISO,
  avisar = aviso,
  traerFlota = cargarFlota,
  traerContratos = cargarTodosLosContratos,
  traerReservas = cargarReservas,
  traerAjustes = cargarAjustes,
  traerEmpleados = cargarEmpleadosActivos,
  guardarElContrato = guardarContrato,
  guardarElCliente = guardarCliente,
  guardarElDueno = guardarDueno,
  acunarIdDeContrato = nuevoIdContrato,
  acunarIdDeCliente = nuevoIdCliente,
  acunarIdDeDuenoNuevo = nuevoIdDueno,
  acunarNumeroDeContrato = siguienteNumeroContrato,
  irAlImprimir = irDespuesDeGuardar,
  // Las dos listas de sesión son del MÓDULO a propósito (se leen una vez y se comparten entre aperturas).
  // Se inyectan para que una prueba pueda darle las suyas sin ensuciar las del programa ni tocar la nube.
  listaClientes = listaDeClientes,
  listaDuenos = listaDeDuenos,
} = {}) {
  const { carroId, reservaId } = leerParametroRuta(parametroRuta);
  const miToken = ++ultimoToken;
  const sigoVigente = () => rutaDeAhora().startsWith(PREFIJO_RUTA) && miToken === ultimoToken;

  let flota = [];
  let contratosAbiertos = [];
  // Lo que se leyó de TODOS los contratos (`{ datos, fallo }`, `null` mientras no llega): de ahí salen los abiertos y, para los avisos, el último
  // año del cliente escogido (H-4, «ya devolvió tarde»: casi todo lo que devolvió tarde ya está cerrado).
  let historial = null;
  // Lo que cada lectura con sincronía de fondo entregó, para que la copia local (lo primero que devuelven) no pise lo que la nube trajo antes de que
  // esta pantalla termine de esperar a las demás (ver `lecturaConNubeDetras`).
  const lecturas = { flota: lecturaConNubeDetras(), contratos: lecturaConNubeDetras(), reservas: lecturaConNubeDetras() };
  let reservas = [];
  let ajustes = {};
  let clienteSeleccionado = null;
  // Los dos buscadores (cliente y dueño del carro ajeno) llevan el mismo estado
  // y se arman con crearBuscador, más abajo. El del dueño pide su lista la
  // primera vez que se marca "carro ajeno", no al abrir la pantalla: la
  // mayoría de las salidas son de carros propios y no la usan.
  let duenoSeleccionado = null;
  // El empleado que rentó, escogido de la lista de activos (por código o por nombre). De él salen el id, el nombre y el
  // porcentaje de comisión que se sellan en el contrato; el mostrador no los escribe ni ve el porcentaje (§12b).
  let empleadoSeleccionado = null;
  // Lo que él escogió en «¿Cuál carro de la flota?» (solo existe cuando se entró sin carro en la ruta).
  let carroEscogidoId = '';
  // Los ajenos ya usados que se están ofreciendo ahora, para poder rellenar el formulario con el escogido.
  let ajenosUsados = [];
  let montoPagoTocado = false;
  let tarjetaTocada = false;
  let anticipoTarjetaTocada = false;
  let guardando = false;
  // La reservación de origen (Tarea 9), una vez encontrada entre `reservas`
  // — puede tardar (copia local vacía, primera sincronía) así que se
  // reintenta en cada sincronía de reservas hasta encontrarla o hasta que ya
  // no haya más sincronías (ver intentarAplicarReserva() más abajo).
  // `reservaAplicada` evita volver a pisar el formulario si el mostrador ya
  // empezó a escribir: la reservación se aplica UNA sola vez.
  let reservaOrigen = null;
  let reservaAplicada = false;
  // La flota no se pudo leer (nube caída y sin copia local): el carro «no se encuentra»
  // por eso, no porque ya no exista (ver textoCarroPropioNoEncontrado).
  let falloFlota = false;
  // El id y el número de este alquiler se deciden una sola vez, la primera
  // vez que se intenta guardar (ver guardar() más abajo), y se quedan fijos
  // para cualquier reintento: si el internet se pone lento y hay que
  // reintentar, el reintento tiene que caer en el mismo contrato — dos
  // contratos del mismo alquiler significan un carro comprometido dos veces
  // y una tarjeta autorizada dos veces.
  let contratoId = null;
  let numeroContrato = null;
  // Lo mismo para las altas rápidas: el id del cliente o del dueño NUEVO se decide una vez, antes del primer
  // intento, y un reintento tras un tiempo vencido cae en la misma ficha (H-2). Se sueltan al salir bien.
  const altaDeCliente = altaConIdFijo(acunarIdDeCliente);
  const altaDeDueno = altaConIdFijo(acunarIdDeDuenoNuevo);
  // La lista de empleados se lee de la nube en CADA apertura, no una vez por sesión como las de clientes y dueños: es
  // chica, no tiene copia local, y el porcentaje que se sella en el contrato tiene que ser el de ahora. Una lectura que
  // falle no se recuerda: `crearListaDeSesion` la vuelve a pedir.
  const listaDeEmpleados = crearListaDeSesion({ cargar: (alLlegar) => traerEmpleados(alLlegar) });

  contenedor.innerHTML = plantilla();

  const el = (id) => doc.getElementById(id);
  // Los lectores de campos viven fuera de la pantalla (lectorDeCampos) para
  // poder probar, con los mismos ids, lo que de verdad llega al contrato.
  const { val, num, texto, marcado } = lectorDeCampos(el);
  // El carro que él escogió en el selector, cuando entró por «Nuevo contrato» sin carro. El de la ruta
  // manda si viene: entrar por «Sacar carro» de un carro no se puede cambiar por accidente.
  const idDelCarro = () => carroId || carroEscogidoId;
  const carroPropio = () => flota.find((c) => c.id === idDelCarro()) || null;
  // Lo que `motivoParaNoGuardar` necesita saber de la lista de empleados: si llegó, si falló y cuántos hay.
  const estadoDeLaListaDeEmpleados = () => {
    const { items, fallo, leida } = listaDeEmpleados.estado();
    return { leida, fallo, cantidad: items.length };
  };

  // ADR-001: `leerTarjetas` se queda con los últimos 4 dígitos y NADA MÁS: es la que alimenta a `construirContrato`, y lo que
  // sale de ella se guarda. El número completo y el CBC los lee otra, aparte (`leerTarjetasEscritas`), solo para el traspaso a
  // imprimir y solo al guardar; nunca se mezclan con lo que se guarda. Las dos viven fuera de la pantalla (ver arriba) para poder
  // probarlas con los mismos ids.
  const leerTarjetas = () => leerTarjetasDe({ val, texto, num, marcado });
  const leerTarjetasEscritas = () => leerTarjetasEscritasDe({ val, marcado });

  // Lo que se lee del formulario lo arma leerFormularioDe (arriba, probado con
  // los mismos ids); aquí solo se le da lo que la pantalla recuerda.
  const leerFormulario = (numero) => leerFormularioDe(
    { texto, num, marcado },
    {
      contratoId,
      cliente: clienteSeleccionado,
      carro: carroPropio(),
      duenoEscogido: duenoSeleccionado,
      empleadoEscogido: empleadoSeleccionado,
      tarjetas: leerTarjetas(),
    },
    numero,
  );

  /** Las opciones de un `<select>`, sin perder lo que ya estaba escogido. */
  function ponerOpciones(id, opciones, primera) {
    const sel = el(id);
    const antes = sel.value;
    sel.innerHTML = [`<option value="">${esc(primera)}</option>`,
      ...opciones.map((o) => `<option value="${esc(o.valor)}">${esc(o.texto)}</option>`)].join('');
    sel.value = opciones.some((o) => String(o.valor) === antes) ? antes : '';
  }

  function refrescarCarro() {
    const caja = el('sc-carro-info');
    const ajeno = marcado('sc-ajeno');
    el('sc-ajeno-campos').hidden = !ajeno;
    // El selector de la flota solo cuando se entró SIN carro y no es ajeno: con el carro ya decidido por la
    // ruta no hay nada que escoger, y con «carro ajeno» marcado la flota no viene al caso.
    el('sc-carro-escoger-campo').hidden = Boolean(carroId) || ajeno;
    if (!carroId && !ajeno) {
      ponerOpciones('sc-carro-escoger', flota
        .filter((c) => !c.fueraDeServicio)
        .map((c) => ({ valor: c.id, texto: [c.codigo, c.placas, c.marca, c.linea].filter(Boolean).join(' · ') })),
        flota.length ? '— Escoge el carro —' : 'No hay carros en la flota');
    }
    if (ajeno) {
      const usados = carrosAjenosUsados(historial?.datos ?? []);
      el('sc-ajeno-usados-campo').hidden = !usados.length;
      if (usados.length) {
        ajenosUsados = usados;
        // El valor es la PLACA, no el número de orden. Con el índice, cuando llegaba un subarriendo más
        // nuevo la lista se rearmaba por fecha y el `'0'` que quedaba marcado pasaba a ser OTRO carro: el
        // menú señalaba uno y los campos tenían otro, justo antes de firmar. Lo encontró un agente
        // adversario. (27 de noviembre de 2026.)
        ponerOpciones('sc-ajeno-usados',
          usados.map((c) => ({ valor: c.placas, texto: [c.placas, c.marca, c.modelo, c.dueno && `(${c.dueno})`].filter(Boolean).join(' · ') })),
          '— Escribirlo a mano —');
      }
      caja.hidden = true;
      return;
    }
    caja.hidden = false;
    const carro = carroPropio();
    if (!carro && !carroId) {
      caja.className = 'sc-carro-info';
      caja.textContent = 'Escoge un carro de la flota, o marca «Carro ajeno» si es subarrendado.';
      return;
    }
    if (!carro) {
      caja.className = 'sc-carro-info sc-carro-aviso';
      caja.textContent = textoCarroPropioNoEncontrado(falloFlota);
      return;
    }
    const encabezado = [carro.placas, carro.marca, carro.linea].filter(Boolean).join(' · ');
    const detalle = [carro.tipo, carro.color, carro.modelo].filter(Boolean).join(' · ');
    // Si el carro está en el TALLER se dice aquí, en rojo, y con el motivo. Antes el cuadro lo dibujaba
    // igual que a cualquier otro: otra computadora podía mandarlo al taller mientras él llenaba el
    // formulario y la pantalla no decía ni una palabra. Guardar ya se niega (`motivoParaNoGuardar`), pero
    // enterarse al final, con el cliente enfrente, es enterarse tarde. (27 de noviembre de 2026.)
    if (carro.fueraDeServicio) {
      caja.className = 'sc-carro-info sc-carro-aviso';
      const motivo = String(carro.motivoFueraDeServicio || '').trim();
      caja.innerHTML = `<strong>${esc(encabezado || 'Sin datos')}</strong>`
        + `FUERA DE SERVICIO${motivo ? `: ${esc(motivo)}` : ''} — este carro no puede salir.`;
      return;
    }
    caja.className = 'sc-carro-info';
    caja.innerHTML = `<strong>${esc(encabezado || 'Sin datos')}</strong>${detalle ? esc(detalle) : ''}`;
  }

  /**
   * El recargo de tarjeta del anticipo, A LA VISTA antes de guardar.
   *
   * El recargo se calculaba bien al guardar, pero no se veía hasta entonces:
   * el dueño elegía "Tarjeta", veía Q500 y solo después descubría que al
   * cliente se le cobraron Q560. Toda la disciplina de dinero de este sistema
   * es que él nunca tenga que sacar una cuenta de cabeza, y un número que
   * aparece después de guardar es la forma exacta del error que ya le costó
   * Q4,800 una vez. El cálculo no se repite aquí: es el mismo que hace
   * agregarPago (datos.js) sobre este mismo pago.
   */
  function mostrarRecargoAnticipo() {
    const linea = el('sc-anticipo-recargo');
    if (!linea) return;
    const anticipo = q(reservaOrigen?.anticipo);
    const esTarjeta = texto('sc-anticipo-forma') === 'tarjeta';
    if (!reservaOrigen?.anticipoPagado || !(anticipo > 0) || !esTarjeta) {
      linea.hidden = true;
      return;
    }
    const recargo = recargoTarjeta(anticipo, num('sc-anticipo-porcentaje'));
    linea.hidden = false;
    linea.textContent = `Con el recargo de tarjeta, al cliente se le cobraron `
      + `${dinero(q(anticipo + recargo))} (${dinero(anticipo)} + ${dinero(recargo)}).`;
  }

  function recalcular() {
    mostrarRecargoAnticipo();
    const ajeno = marcado('sc-ajeno');
    const datos = leerFormulario(null);
    const borrador = construirContrato(datos);

    el('sc-devolucion-prevista').textContent = borrador.devolucionPrevista ? fecha(borrador.devolucionPrevista) : '—';

    const lineas = lineasSalida(borrador);
    el('sc-lineas').innerHTML = lineas.length
      ? lineas.map(filaLinea).join('')
      : '<li class="sc-vacio">Todavía no hay nada que cobrar.</li>';

    // El monto que se recibe sigue el total mientras el mostrador no lo haya
    // tocado a mano — lo normal es cobrar todo lo de la salida de una vez.
    // Si esta salida viene de una reservación con anticipo YA PAGADO (Tarea
    // 9, Regla 1), ese anticipo ya no hace falta cobrarlo de nuevo: el monto
    // sugerido sale de montoSalidaConAnticipo(), que lo resta. Un anticipo
    // PENDIENTE (Regla 3) no cambia nada aquí — sigue siendo parte de lo que
    // se cobra ahora, tal cual.
    const totalSalida = resumen(borrador).totalSalida;
    const montoSugerido = reservaOrigen ? montoSalidaConAnticipo(totalSalida, reservaOrigen) : totalSalida;
    if (!montoPagoTocado) el('sc-pago-monto').value = montoSugerido || '';

    // Se vuelve a leer el formulario a propósito: el paso de arriba puede
    // haber cambiado el campo del monto, y "Total a cobrar" tiene que
    // reflejar ese valor ya sincronizado, no el que había antes de sincronizarlo.
    const conPago = construirContrato(leerFormulario(null));
    const r = resumen(conPago);
    // "Monto sin recargo de tarjeta" es lo que el mostrador escribe (lo que
    // dice la terminal antes del recargo); el recargo se calcula aparte para
    // que nunca se confunda con el total. Si se mostrara solo el total, un
    // mostrador que cobrara mirando la terminal (que ya muestra el monto sin
    // recargo) terminaría cobrando el recargo dos veces (hallazgo importante
    // de la revisión final).
    const montoSinRecargo = q(conPago.pagos[0]?.monto ?? 0);
    const recargoTarjetaCobrado = q(r.pagado - montoSinRecargo);
    el('sc-total').textContent = dinero(r.pagado);
    el('sc-recargo-tarjeta').textContent = dinero(recargoTarjetaCobrado);
    el('sc-garantia').textContent = dinero(borrador.garantiaMonto);

    // Qué listas llegan a los avisos se arma aparte (entradaDeAvisos), para poder probar el cableado.
    const avisos = avisosDeSalida(entradaDeAvisos({
      borrador,
      cliente: clienteSeleccionado,
      carro: carroPropio(),
      ajeno,
      carroId,
      reservaId,
      flota,
      reservas,
      contratosAbiertos,
      historial,
      // El reloj de la pantalla, no `hoyISO()` suelto. En producción dan lo mismo, pero con esta línea
      // suelta los avisos podían calcular con una fecha distinta de la que usa el resto de la pantalla —y
      // los avisos son los que lo detienen antes de entregar un carro—. (3 de diciembre de 2026.)
      hoy: ahora(),
    }));
    // avisosDeSalida arma una lista nueva en cada llamada, así que agregarle aquí no toca nada ajeno.
    const delAnticipo = avisoAnticipoDeMas(totalSalida, reservaOrigen);
    if (delAnticipo) avisos.unshift({ nivel: 'alto', mensaje: delAnticipo });
    el('sc-avisos').innerHTML = avisosConSobrecobro(avisos, montoSugerido, montoSinRecargo).map(lineaAviso).join('');
  }

  // ---------- Tarea 9: entrar con una reservación ----------

  /**
   * Llena el formulario con lo que la reservación sabe (Paso 1 del brief):
   * cliente, fechas, días y precio por día. El carro NUNCA sale de aquí —
   * lo decide la URL (carroId), igual que en cualquier otra salida; por eso
   * una reservación por tipo (sin carroId) prefil la igual, el carro ya se
   * eligió antes de llegar a esta pantalla (reservas.js).
   *
   * También muestra, bien visible, si el anticipo ya se pagó o sigue
   * pendiente — "money that is already paid must be visible as paid, and
   * money still owed must be visible as owed" — para que el mostrador nunca
   * tenga que hacer esa cuenta en la cabeza.
   */
  function aplicarReserva(reserva) {
    if (reserva.fechaSalida) el('sc-fecha-salida').value = reserva.fechaSalida;
    if (reserva.dias) el('sc-dias').value = reserva.dias;
    if (reserva.precioDia !== undefined && reserva.precioDia !== null && reserva.precioDia !== '') {
      el('sc-precio-dia').value = reserva.precioDia;
    }
    if (reserva.clienteNombre) {
      el('sc-cliente-buscar').value = reserva.clienteNombre;
      buscadorClientes.pintar();
    }

    const anticipo = q(reserva.anticipo);
    if (anticipo > 0 && reserva.anticipoPagado) {
      el('sc-anticipo-pagado-bloque').hidden = false;
      el('sc-anticipo-monto').textContent = dinero(anticipo);
      el('sc-anticipo-fecha').textContent = fecha(reserva.fechaSalida);
    } else if (anticipo > 0) {
      el('sc-anticipo-pendiente-bloque').hidden = false;
      el('sc-anticipo-pendiente-monto').textContent = dinero(anticipo);
    }
  }

  /**
   * Si la reservación trae un cliente ya vinculado (clienteId), lo
   * preselecciona de verdad — no solo el nombre suelto en el buscador — para
   * que el contrato salga con el mismo clienteId que la reservación, sin que
   * el mostrador tenga que volver a buscarlo. Se busca en la MISMA lista que
   * el buscador de clientes (una lectura por sesión): antes esto pedía a la
   * nube la colección entera una segunda vez, en cada salida que viene de una
   * reservación.
   */
  async function preseleccionarClienteDeReserva(reserva) {
    if (!reserva?.clienteId) return;
    try {
      await listaClientes.leer();
      if (!sigoVigente()) return;
      const { items, altas } = listaClientes.estado();
      const cliente = conAltasDeHoy(items, altas).find((c) => c.id === reserva.clienteId);
      if (cliente) elegirCliente(cliente);
    } catch {
      // Sin el cliente vinculado disponible: el mostrador lo busca a mano o
      // da de alta uno nuevo, como en cualquier otra salida.
    }
  }

  /**
   * Busca la reservación de origen entre `reservas` y, en cuanto aparece
   * (puede tardar: copia local vacía, primera sincronía todavía en curso),
   * la aplica UNA sola vez. Se llama en cada sincronía de reservas hasta
   * encontrarla — sin esto, abrir esta pantalla justo cuando la copia local
   * de reservas está vacía dejaría el formulario en blanco para siempre.
   */
  function intentarAplicarReserva() {
    if (reservaAplicada || !reservaId) return;
    const encontrada = reservas.find((r) => r.id === reservaId);
    if (!encontrada) return;
    reservaAplicada = true;
    // Una reservación que ya se entregó (o se canceló) no vuelve a llenar el
    // formulario. Las dos entradas vivas —el calendario y la ficha— esconden
    // su botón en cuanto deja de estar pendiente, así que aquí solo se llega
    // con un enlace viejo o guardado en favoritos; pero rellenar desde ella
    // haría un SEGUNDO contrato de la misma reservación, y deshacer eso
    // después es caro y confuso. Se avisa y no se bloquea: el mostrador
    // puede seguir armando una salida normal para ese carro.
    //
    // OJO — el `return` va ANTES de tocar `reservaOrigen`, y ese orden es el
    // arreglo (crítico de la revisión final): `reservaOrigen` no es solo para
    // pintar. De él salen tres cosas que mueven dinero — el descuento de
    // montoSalidaConAnticipo, el pago que agrega conAnticipoComoPago, y el
    // contratoId con que guardar() reapunta la reservación. Cuando se
    // asignaba arriba, el guardia tapaba el formulario pero dejaba pasar las
    // tres: con el botón "atrás" del navegador sobre una reservación ya
    // entregada, la pantalla mostraba "Renta Q2,800.00" y "Total a cobrar
    // Q2,300.00" con el bloque del anticipo ESCONDIDO —nada explicaba la
    // diferencia— y al guardar registraba un pago fantasma de Q500 que nadie
    // recibió, dejaba el saldo en cero y soltaba el candado de la garantía.
    // Q500 de caja perdidos sin que un solo aviso se enterara.
    if (estadoReserva(encontrada) !== 'pendiente') {
      avisar('Esa reservación ya no está pendiente, así que no se usó para llenar el formulario.'
        + ' Puedes hacer la salida normal de este carro.', 'error');
      return;
    }
    reservaOrigen = encontrada;
    aplicarReserva(encontrada);
    preseleccionarClienteDeReserva(encontrada);
    recalcular();
  }

  // ---------- Cliente: buscar, elegir, alta rápida ----------

  function elegirCliente(c) {
    clienteSeleccionado = c;
    el('sc-cliente-resultados').hidden = true;
    el('sc-cliente-buscar').value = '';
    el('sc-cliente-alta').hidden = true;
    el('sc-cliente-elegido').hidden = false;
    el('sc-cliente-elegido-nombre').textContent = nombreCompleto(c) || 'Cliente sin nombre';
    // Ya hay cliente: el aviso rojo de la lista, si la lectura falló, deja de
    // hacer falta (ver avisoDeLista).
    buscadorClientes.pintar();
    recalcular();
  }

  /**
   * Un buscador con su lista, su aviso de fallo y su botón de reintentar. Lo
   * usan el cliente y el dueño del carro ajeno, así los dos dicen lo mismo y
   * por la misma razón: una lectura que falló (o que todavía no llega) nunca
   * se dibuja como "no hay nada" — el mostrador daría de alta a quien ya
   * existe y su historia quedaría partida en dos. Los ids de la pantalla son
   * `sc-<prefijo>-buscar`, `-resultados`, `-aviso`, `-aviso-texto` y
   * `-reintentar`.
   *
   * Aquí solo se DIBUJA. Lo que se sabe de la lista (qué llegó, si falló, las
   * altas de hoy, y cuándo se vuelve a pedir a la nube) vive en `lista`, una
   * crearListaDeSesion del módulo: la misma en cada apertura de la pantalla,
   * así la nube se lee una vez por sesión y no una por renta. Y lo que se
   * dibuja lo decide vistaDeBuscador, sin DOM; `pintar` solo lo copia. Se busca
   * en la lista que ya está en memoria, igual de rápido que antes — sin pedirle
   * a la nube nada por letra.
   *
   * `hayElegido` dice si ya se escogió a alguien: con la ficha escogida el
   * aviso rojo se va (ver avisoDeLista).
   */
  function crearBuscador({
    tipo, prefijo, lista, fila, hayElegido, alLlegar,
  }) {
    let pedida = false;
    let ultimos = [];

    function pintar() {
      const vista = vistaDeBuscador({
        tipo, ...lista.estado(), consulta: el(`sc-${prefijo}-buscar`).value, elegido: hayElegido(),
      });
      el(`sc-${prefijo}-aviso`).hidden = !vista.aviso;
      el(`sc-${prefijo}-aviso-texto`).textContent = vista.aviso;
      el(`sc-${prefijo}-reintentar`).hidden = !vista.reintentar;

      const caja = el(`sc-${prefijo}-resultados`);
      caja.hidden = !vista.abierta;
      if (!vista.abierta) return;
      ultimos = vista.filas;
      caja.innerHTML = vista.filas.length
        ? vista.filas.map(fila).join('')
        : `<li class="sc-vacio">${esc(vista.mensaje)}</li>`;
    }

    // Lo que llegue de la nube (también un fallo tardío) vuelve a pintar, salvo
    // que el mostrador ya se haya ido de esta pantalla.
    lista.escuchar(() => {
      if (!sigoVigente()) return;
      pintar();
      if (alLlegar) alLlegar();
    });

    return {
      pintar,
      reintentar: () => lista.leer({ forzar: true }),
      pedir() {
        if (pedida) return;
        pedida = true;
        lista.leer();
        // Con la lista ya en memoria (otra apertura) no llega ningún aviso
        // nuevo: se pinta lo que hay de una vez.
        pintar();
      },
      registrarAlta: (ficha) => lista.registrarAlta(ficha),
      porId: (id) => ultimos.find((r) => r.id === id),
      /** Las filas que se ven ahora, para quien las necesite sin volver a buscar (Enter en la caja de empleados). */
      mostrados: () => (el(`sc-${prefijo}-resultados`).hidden ? [] : ultimos),
    };
  }

  const buscadorClientes = crearBuscador({
    tipo: 'clientes',
    prefijo: 'cliente',
    lista: listaClientes,
    fila: filaCliente,
    hayElegido: () => Boolean(clienteSeleccionado),
    // Cuando la lista llega (o falla) tarde, el aviso de documento repetido del alta se vuelve a mirar.
    alLlegar: () => mostrarAvisoDeDocumentoEnAlta(),
  });
  const buscadorDuenos = crearBuscador({
    tipo: 'duenos', prefijo: 'dueno', lista: listaDuenos, fila: filaDueno, hayElegido: () => Boolean(duenoSeleccionado),
  });
  const buscadorEmpleados = crearBuscador({
    tipo: 'empleados', prefijo: 'empleado', lista: listaDeEmpleados, fila: filaEmpleado, hayElegido: () => Boolean(empleadoSeleccionado),
  });

  /**
   * Enter dentro de un buscador o de su alta NO puede mandar el formulario:
   * son cajas de texto dentro del <form>, y Enter después de escribir un
   * nombre es reflejo de cualquiera. Sin esto guardaría el contrato entero —
   * con el carro saliendo — mientras todavía se está buscando a alguien. En un
   * alta, Enter guarda esa ficha, que es lo que quien escribe espera
   * (`alEnter`); en una búsqueda, no hace nada. El teclado en una casilla
   * ("Más datos") tampoco manda el formulario.
   */
  function alReintentar(idBoton, buscador) {
    el(idBoton).addEventListener('click', async () => {
      const boton = el(idBoton);
      boton.disabled = true;
      try {
        await buscador.reintentar();
      } finally {
        boton.disabled = false;
      }
    });
  }

  function sinEnviarConEnter(contenedor, alEnter) {
    contenedor.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
      ev.preventDefault();
      if (alEnter && ev.target.type !== 'checkbox') alEnter();
    });
  }

  // Recorre CAMPOS_CLIENTE, igual que clientes.js — nunca a mano campo por
  // campo — así el alta rápida lee tanto los visibles como los de "Más
  // datos" con el mismo código, y un campo nuevo que se agregue ahí algún
  // día se lee solo.
  function leerCamposAlta() {
    const campos = {};
    CAMPOS_CLIENTE.forEach((c) => { campos[c.id] = texto(`sc-nc-${c.id}`); });
    return campos;
  }

  /**
   * Si ya hay un cliente con el documento que se está escribiendo en el alta rápida, se dice aquí mismo,
   * debajo del campo. Solo informa: guardarClienteNuevo() no lo mira, así que nunca impide dar de alta.
   */
  function mostrarAvisoDeDocumentoEnAlta() {
    const lugar = el('sc-nc-documento-repetido');
    const html = htmlAvisoDeDocumentoEnAlta({ documento: texto('sc-nc-documento'), ...listaClientes.estado() });
    lugar.innerHTML = html;
    lugar.hidden = !html;
  }

  async function guardarClienteNuevo() {
    // Enter en el alta también llega aquí (ver sinEnviarConEnter): con la tecla
    // sostenida, una segunda llamada no debe dar de alta a la misma persona.
    if (el('sc-cliente-guardar').disabled) return;
    // construirCliente(nucleo/cliente.js) con {} como "existente": es un
    // cliente nuevo, no hay nada previo que arrastrar. faltaAlgo es la misma
    // regla que usa la ficha (solo nombres y apellidos son obligatorios), así
    // las dos pantallas nunca piden cosas distintas para dar de alta.
    const nuevo = construirCliente({}, leerCamposAlta());
    const falta = faltaAlgo(nuevo);
    if (falta.length) {
      avisar(`Falta completar: ${falta.join(', ')}.`, 'error');
      return;
    }
    const boton = el('sc-cliente-guardar');
    boton.disabled = true;
    try {
      const cliente = await guardarElCliente(await altaDeCliente.paraGuardar(nuevo));
      altaDeCliente.terminada();
      buscadorClientes.registrarAlta(cliente);
      // Si mientras se guardaba el mostrador ya salió de esta pantalla, el
      // cliente quedó guardado y no hay nada más que pintar (ver
      // guardarDuenoNuevo).
      if (!sigoVigente()) return;
      elegirCliente(cliente);
      avisar('Cliente guardado.', 'exito');
    } catch {
      avisar('No se pudo guardar el cliente. Intenta de nuevo.', 'error');
    } finally {
      boton.disabled = false;
    }
  }

  // ---------- Quién lo rentó: escoger al empleado, por código o por nombre ----------
  //
  // Sin alta rápida a propósito: dar de alta a un empleado fija su porcentaje de comisión, y eso solo lo hace el dueño
  // detrás de su contraseña (§12b). Aquí solo se escoge.

  function elegirEmpleado(e) {
    empleadoSeleccionado = e;
    el('sc-empleado-resultados').hidden = true;
    el('sc-empleado-buscar').value = '';
    el('sc-empleado-elegido').hidden = false;
    el('sc-empleado-elegido-nombre').textContent = textoDelEmpleadoEscogido(e);
    buscadorEmpleados.pintar();
  }

  // ---------- Dueño del carro ajeno: buscar, elegir, alta rápida ----------
  //
  // Es el mismo buscador y la misma alta rápida que el cliente, por la misma
  // razón: el dueño de un carro prestado aparece por primera vez con el carro
  // ya afuera y el cliente esperando. Si dar de alta a alguien obligara a salir
  // de esta pantalla, el mostrador escribiría un nombre a mano y volveríamos a
  // tener dos cuentas para una misma persona.

  function elegirDueno(d) {
    duenoSeleccionado = d;
    el('sc-dueno-resultados').hidden = true;
    el('sc-dueno-buscar').value = '';
    el('sc-dueno-alta').hidden = true;
    el('sc-dueno-elegido').hidden = false;
    el('sc-dueno-elegido-nombre').textContent = (d?.nombre || '').trim() || 'Dueño sin nombre';
    buscadorDuenos.pintar();
  }

  // Recorre CAMPOS_DUENO, igual que el alta del cliente recorre CAMPOS_CLIENTE.
  function leerCamposDueno() {
    const campos = {};
    CAMPOS_DUENO.forEach((c) => { campos[c.id] = texto(`sc-nd-${c.id}`); });
    return campos;
  }

  async function guardarDuenoNuevo() {
    const boton = el('sc-dueno-guardar');
    if (boton.disabled) return;
    // construirDueno (nucleo/dueno.js) con {} como "existente": es un dueño
    // nuevo. faltaAlgoEnDueno es la misma regla que usará la ficha de dueños
    // (solo el nombre es obligatorio), así las dos pantallas piden lo mismo.
    const nuevo = construirDueno({}, leerCamposDueno());
    const falta = faltaAlgoEnDueno(nuevo);
    if (falta.length) {
      avisar(`Falta completar: ${falta.join(', ')}.`, 'error');
      return;
    }
    boton.disabled = true;
    try {
      const dueno = await guardarElDueno(await altaDeDueno.paraGuardar(nuevo));
      altaDeDueno.terminada();
      buscadorDuenos.registrarAlta(dueno);
      // Si mientras se guardaba el mostrador ya salió de esta pantalla, el
      // dueño quedó guardado y no hay nada más que pintar: seguir aquí
      // tocaría campos que ya no existen y terminaría diciendo "no se pudo
      // guardar" de algo que sí se guardó.
      if (!sigoVigente()) return;
      // A diferencia del alta del cliente, aquí se vacían los campos: si se
      // abriera otra vez con los mismos datos todavía escritos, un clic más
      // daría de alta a la misma persona dos veces.
      CAMPOS_DUENO.forEach((c) => { el(`sc-nd-${c.id}`).value = ''; });
      elegirDueno(dueno);
      avisar('Dueño guardado.', 'exito');
    } catch {
      avisar('No se pudo guardar el dueño. Intenta de nuevo.', 'error');
    } finally {
      boton.disabled = false;
    }
  }

  /**
   * El dueño que se TECLEÓ y nunca se dio de alta, resuelto AL GUARDAR la salida (4 de diciembre de
   * 2026). Antes ese nombre viajaba al contrato como texto suelto y en Dinero salía como un grupo «sin
   * enlazar» que había que enlazar a mano, uno por uno, mientras el subarriendo se le acumulaba a una
   * cuenta que no existía.
   *
   * Al guardar y no mientras escribe, decisión suya: buscar «jo» y no encontrar nada no puede dejar un
   * dueño llamado «jo» registrado para siempre. A quién enlazar y a quién crear lo decide
   * `duenoQueFaltaRegistrar` (nucleo/dueno.js), que es puro y se prueba aparte.
   *
   * REGLA QUE NO SE NEGOCIA: esto NUNCA traba una salida. Si el alta falla, se sale en silencio y el
   * contrato se guarda como siempre, con el nombre como texto — exactamente lo que hacía hasta hoy. Por
   * eso el `catch` no avisa nada: el mostrador tiene al cliente enfrente y lo que importa es el carro
   * saliendo, no la ficha del dueño, que se puede enlazar después.
   */
  async function darDeAltaAlDuenoTecleado() {
    // El nombre lo decide `duenoDelContrato`, el mismo que arma el que se IMPRIME en el contrato: así
    // el nombre de la cuenta que se crea y el del papel no pueden salir distintos.
    const { dueno: nombre } = duenoDelContrato({
      escogido: null, buscado: texto('sc-dueno-buscar'), nuevo: texto('sc-nd-nombre'),
    });
    const { items, fallo } = listaDuenos.estado();
    const que = duenoQueFaltaRegistrar({
      nombre, campos: leerCamposDueno(), duenos: items, falloDuenos: fallo,
    });
    if (!que) return;
    if (que.existente) {
      elegirDueno(que.existente);
      return;
    }
    try {
      const dueno = await guardarElDueno(await altaDeDueno.paraGuardar(que.nuevo));
      altaDeDueno.terminada();
      buscadorDuenos.registrarAlta(dueno);
      // El enlace se guarda ANTES de pintar: si el mostrador ya salió de la pantalla, el dueño quedó
      // creado y el contrato que está a punto de escribirse tiene que ir a esa cuenta igual. Pintar
      // campos que ya no existen sí se evita.
      duenoSeleccionado = dueno;
      if (sigoVigente()) elegirDueno(dueno);
    } catch {
      // A propósito en silencio: ver arriba.
    }
  }

  // ---------- Guardar el contrato ----------

  async function guardar(ev) {
    ev.preventDefault();
    if (guardando) return;

    const ajeno = marcado('sc-ajeno');
    const motivo = motivoParaNoGuardar({
      hayCliente: Boolean(clienteSeleccionado),
      ajeno,
      hayCarroPropio: Boolean(carroPropio()),
      seEntroSinCarro: !carroId,
      carroFueraDeServicio: Boolean(carroPropio()?.fueraDeServicio),
      falloFlota,
      placasAjeno: texto('sc-ajeno-placas'),
      fechaSalida: texto('sc-fecha-salida'),
      dias: num('sc-dias'),
      precioDia: num('sc-precio-dia'),
      empleado: empleadoSeleccionado,
      listaDeEmpleados: estadoDeLaListaDeEmpleados(),
      cobrosExtra: {
        seguroDia: num('sc-seguro-dia'),
        seguroTercerosDia: num('sc-seguro-terceros-dia'),
        seguroMenoresDia: num('sc-seguro-menores-dia'),
        seguroPaiDia: num('sc-seguro-pai-dia'),
        deducible: num('sc-deducible'),
        deducibleBajo: num('sc-deducible-bajo'),
        cartaPoderPrecio: num('sc-carta-poder-precio'),
        variosPrecio: num('sc-varios-precio'),
      },
    });
    if (motivo) {
      avisar(motivo, 'error');
      return;
    }

    guardando = true;
    const boton = el('sc-guardar');
    boton.disabled = true;
    try {
      // El id y el número se piden una sola vez por alquiler (arriba, junto
      // con el resto del estado de la pantalla) y de ahí en adelante se
      // reutilizan: si esta llamada es un reintento porque la anterior se
      // dio por vencida sin saberse si en verdad llegó a guardar, tiene que
      // caer en el mismo documento y no gastar un número nuevo.
      if (!contratoId) contratoId = await acunarIdDeContrato();
      // Este número lo manda el contador de la nube, no el del papel: el dueño dijo que coinciden con el preimpreso de su hoja
      // y que se quede así (23 de octubre de 2026, §8b punto 18). Si algún día dejan de coincidir no hay aviso; el riesgo
      // está escrito en `siguienteNumeroContrato` (datos.js).
      if (!numeroContrato) numeroContrato = await acunarNumeroDeContrato();
      // Antes de leer el formulario: si deja al dueño dado de alta, `leerFormulario` ya lo encuentra
      // escogido y el contrato sale enlazado a su cuenta en vez de llevar el nombre suelto.
      if (ajeno && !duenoSeleccionado) await darDeAltaAlDuenoTecleado();
      const base = construirContrato(leerFormulario(numeroContrato));
      // Tarea 9, Regla 1: el anticipo YA PAGADO de la reservación de origen
      // se agrega como un pago de verdad, por agregarPago (datos.js) — nunca
      // a mano — con la forma que el mostrador confirmó arriba (por defecto
      // efectivo, Regla 2) y la fecha de la reservación, no la de hoy. Un
      // anticipo pendiente no cambia nada aquí (Regla 3).
      const contrato = reservaOrigen
        ? conAnticipoComoPago(base, reservaOrigen, {
          forma: texto('sc-anticipo-forma') || 'efectivo',
          porcentajeTarjeta: num('sc-anticipo-porcentaje'),
        })
        : base;
      // Tarea 9, Regla 4 (vieja): «el contrato ya quedó guardado pase lo que pase con la reservación». Era
      // un guardado en dos pasos —el contrato, y después la marca de «entregada» en la reservación— y entre
      // los dos cabía otra pestaña: dos contratos de la misma reservación, el anticipo registrado dos
      // veces (H-3, prueba del sistema, 7 oct 2026). Ahora son UN guardado: el contrato y la marca se
      // escriben en la misma transacción, que primero lee la reservación y se niega si ya no es la que
      // este formulario usó (ya salió en otro contrato, se canceló o cambió). Por eso ya no existe el
      // aviso «guardado, pero la reservación NO se pudo marcar»: no puede pasar una mitad sin la otra.
      // La marca la sella guardarContrato con reservaParaGuardar/estadoReserva, nunca se escribe a mano.
      // ADR-001 (aclaración del 16 de octubre de 2026): el número completo y el CBC se leen aquí, junto con el resto del
      // formulario y antes de esperar a la nube, y viven solo en esta constante hasta que se entregan al traspaso.
      const paraImprimir = tarjetasParaImprimir(leerTarjetas(), leerTarjetasEscritas());
      const guardado = await guardarElContrato(contrato, { reservaDeOrigen: reservaOrigen });
      avisar(reservaOrigen
        ? `Contrato N° ${guardado.numero} guardado. ${guardado.clienteNombre} se lleva el carro. La reservación quedó entregada.`
        : `Contrato N° ${guardado.numero} guardado. ${guardado.clienteNombre} se lleva el carro.`, 'exito');
      const idGuardado = guardado.id || contratoId;
      // A imprimir ese contrato (siempre, decisión del 16 de octubre), con las tarjetas puestas si se tecleó alguna.
      irAlImprimir({ contratoId: idGuardado, tarjetas: paraImprimir, sigueAqui: sigoVigente() });
    } catch (error) {
      avisar(textoFalloAlGuardarElContrato(error), 'error');
    } finally {
      guardando = false;
      boton.disabled = false;
    }
  }

  // ---------- Cablear los eventos ----------

  el('sc-form').addEventListener('input', (ev) => {
    if (ev.target.id === 'sc-pago-monto') montoPagoTocado = true;
    if (ev.target.id === 'sc-pago-porcentaje') tarjetaTocada = true;
    if (ev.target.id === 'sc-anticipo-porcentaje') anticipoTarjetaTocada = true;
    recalcular();
  });
  el('sc-form').addEventListener('change', (ev) => {
    // La hora se normaliza al salir del campo, no mientras escribe: corregirle
    // el texto tecla por tecla le movería el cursor bajo los dedos. Al salir,
    // "1345" o "9:5" ya quedan como 13:45 y 09:05. Lo que no sea una hora
    // válida se borra en vez de dejarse a medias — "9:" en el contrato
    // impreso sería una hora falsa.
    if (ev.target.id === 'sc-hora-salida') ev.target.value = hora24(ev.target.value);
    // El vencimiento de la tarjeta, igual que la hora: al salir, «0430» o «4/30» quedan «04/30». Lo que NO
    // es un mes y un año se le deja TAL COMO lo escribió, con un aviso ámbar debajo — borrárselo le
    // escondería el error, y lo que importa ya está a salvo: al guardar se lee otra vez y eso no se guarda,
    // así que al contrato no llega una fecha falsa. (Decisión del dueño del 23 de noviembre de 2026.)
    if (ev.target.id === 'sc-t1-vencimiento' || ev.target.id === 'sc-t2-vencimiento') {
      arreglarVencimiento(ev.target, doc);
    }
    if (ev.target.id === 'sc-ajeno') {
      refrescarCarro();
      if (marcado('sc-ajeno')) buscadorDuenos.pedir();
    }
    // Escoger el carro de la flota: cambia el carro del contrato y vuelve a calcular todo (los avisos de
    // cruce con reservaciones y con otros contratos son DE ESE carro, así que no sirven los del anterior).
    if (ev.target.id === 'sc-carro-escoger') {
      carroEscogidoId = ev.target.value;
      refrescarCarro();
      recalcular();
    }
    // Escoger uno de los ajenos ya usados: rellena los campos con lo ÚLTIMO que se vio de ese carro. Queda
    // todo editable: si el dueño le cambió el color o las placas, él lo corrige antes de guardar, y lo que
    // se guarda es lo que esté escrito, no lo que se rellenó.
    if (ev.target.id === 'sc-ajeno-usados') {
      const elegido = ajenosUsados.find((c) => c.placas === ev.target.value);
      if (elegido) {
        el('sc-ajeno-placas').value = elegido.placas ?? '';
        el('sc-ajeno-tipo').value = elegido.tipo ?? '';
        el('sc-ajeno-marca').value = elegido.marca ?? '';
        el('sc-ajeno-color').value = elegido.color ?? '';
        el('sc-ajeno-modelo').value = elegido.modelo ?? '';
        // Y EL DUEÑO, que es lo que decide a quién se le paga el subarriendo. Sin esto el contrato se
        // guardaba con `duenoId: null` y `carroAjeno.dueno: ''`, y en `agruparPorDueno` todos los
        // subarriendos sin dueño caen en UNA sola cuenta sin nombre: lo que se le debe a cada dueño queda
        // revuelto y sin a quién. Lo encontró un agente adversario. (27 de noviembre de 2026.)
        //
        // Se escoge con `elegirDueno`, el mismo camino que si lo hubiera buscado a mano, para que la
        // pantalla quede en el mismo estado (el nombre a la vista, el buscador cerrado) y no haya dos
        // formas distintas de tener un dueño escogido.
        if (elegido.duenoId) {
          buscadorDuenos.pedir();
          elegirDueno({ id: elegido.duenoId, nombre: elegido.dueno ?? '' });
        }
        recalcular();
      }
    }
    if (ev.target.id === 'sc-t2-agregar') el('sc-t2-campos').hidden = !marcado('sc-t2-agregar');
    if (ev.target.id === 'sc-nc-mas-datos') el('sc-nc-mas-datos-campos').hidden = !marcado('sc-nc-mas-datos');
    if (ev.target.id === 'sc-pago-forma') el('sc-pago-porcentaje-campo').hidden = texto('sc-pago-forma') !== 'tarjeta';
    // Regla 2 del dueño: la forma en que se pagó el anticipo se elige aquí,
    // nunca se adivina — mostrar el % de tarjeta solo cuando de verdad se
    // eligió "Tarjeta" evita que alguien lo confunda con un campo obligatorio.
    if (ev.target.id === 'sc-anticipo-forma') {
      el('sc-anticipo-porcentaje-campo').hidden = texto('sc-anticipo-forma') !== 'tarjeta';
    }
    recalcular();
  });
  el('sc-form').addEventListener('submit', guardar);

  el('sc-cliente-buscar').addEventListener('input', () => buscadorClientes.pintar());
  el('sc-cliente-resultados').addEventListener('click', (ev) => {
    const li = ev.target.closest('li[data-id]');
    if (!li) return;
    const c = buscadorClientes.porId(li.dataset.id);
    if (c) elegirCliente(c);
  });
  alReintentar('sc-cliente-reintentar', buscadorClientes);
  sinEnviarConEnter(el('sc-cliente-buscar'));
  sinEnviarConEnter(el('sc-cliente-alta'), guardarClienteNuevo);
  el('sc-nc-documento').addEventListener('input', mostrarAvisoDeDocumentoEnAlta);
  el('sc-cliente-nuevo').addEventListener('click', () => { el('sc-cliente-alta').hidden = false; });
  el('sc-cliente-cambiar').addEventListener('click', () => {
    clienteSeleccionado = null;
    el('sc-cliente-elegido').hidden = true;
    // Sin cliente otra vez, el aviso de la lista (si sigue caída) vuelve.
    buscadorClientes.pintar();
    recalcular();
  });
  el('sc-cliente-guardar').addEventListener('click', guardarClienteNuevo);

  el('sc-dueno-buscar').addEventListener('input', () => buscadorDuenos.pintar());
  el('sc-dueno-resultados').addEventListener('click', (ev) => {
    const li = ev.target.closest('li[data-id]');
    if (!li) return;
    const d = buscadorDuenos.porId(li.dataset.id);
    if (d) elegirDueno(d);
  });
  el('sc-dueno-nuevo').addEventListener('click', () => { el('sc-dueno-alta').hidden = false; });
  el('sc-dueno-cambiar').addEventListener('click', () => {
    duenoSeleccionado = null;
    el('sc-dueno-elegido').hidden = true;
    buscadorDuenos.pintar();
  });
  el('sc-dueno-guardar').addEventListener('click', guardarDuenoNuevo);
  alReintentar('sc-dueno-reintentar', buscadorDuenos);
  sinEnviarConEnter(el('sc-dueno-buscar'));
  sinEnviarConEnter(el('sc-dueno-alta'), guardarDuenoNuevo);

  el('sc-empleado-buscar').addEventListener('input', () => buscadorEmpleados.pintar());
  el('sc-empleado-resultados').addEventListener('click', (ev) => {
    const li = ev.target.closest('li[data-id]');
    if (!li) return;
    const e = buscadorEmpleados.porId(li.dataset.id);
    if (e) elegirEmpleado(e);
  });
  el('sc-empleado-cambiar').addEventListener('click', () => {
    empleadoSeleccionado = null;
    el('sc-empleado-elegido').hidden = true;
    buscadorEmpleados.pintar();
  });
  alReintentar('sc-empleado-reintentar', buscadorEmpleados);
  // Teclear `6` y Enter escoge a quien tiene ese código; Enter nunca manda el formulario (ver sinEnviarConEnter).
  sinEnviarConEnter(el('sc-empleado-buscar'), () => {
    const elegido = empleadoParaEnter(buscadorEmpleados.mostrados(), el('sc-empleado-buscar').value);
    if (elegido) elegirEmpleado(elegido);
  });

  refrescarCarro();
  recalcular();
  // El cliente se busca en CADA salida, así que su lista se pide al abrir (la
  // del dueño espera a que se marque "carro ajeno"). Se lee de la nube una sola
  // vez por sesión, salvo que esa lectura haya fallado (ver crearListaDeSesion).
  // Fuera del Promise.all de abajo a propósito: una nube lenta no debe retrasar
  // el resto de la pantalla.
  buscadorClientes.pedir();
  // La de empleados también se pide al abrir: sin ella no se puede guardar la salida (hace falta saber quién rentó).
  buscadorEmpleados.pedir();

  // cargarFlota/cargarTodosLosContratos/cargarReservas sirven la copia local
  // al instante y nunca rechazan (T9), igual que en flota.js; entregan
  // { datos, fallo } (CRÍTICO 2 de la revisión final) — esta pantalla
  // todavía no tiene dónde mostrar ese fallo (no hay una barra como la de
  // flota.js), así que por ahora solo toma `datos`, que nunca inventa un
  // arreglo vacío: cae a la copia local si la nube falló, así que un fallo
  // de red nunca se ve aquí como "no hay reservaciones" cuando sí las hay.
  // Las lecturas de esta pantalla que SÍ dicen cuando fallan son las de los
  // buscadores de cliente y de dueño (ver crearBuscador) — ahí un "no hay" falso
  // empuja a dar de alta a alguien que ya existe — y la de la flota, solo para el
  // cuadro del carro: "no se encontró, marca carro ajeno" con la flota sin leer
  // empujaba a rentar como ajeno un carro propio (ver textoCarroPropioNoEncontrado).
  // cargarAjustes() tampoco rechaza (se queda con los valores del dueño si
  // la nube falla o el documento no existe todavía), así que tampoco hace
  // falta un try/catch.
  const [rFlota, rContratos, rReservas, ajustesCargados] = await Promise.all([
    traerFlota((r) => { lecturas.flota.deLaNube(r); flota = r.datos; falloFlota = r.fallo; if (sigoVigente()) refrescarCarro(); }),
    traerContratos((r) => {
      lecturas.contratos.deLaNube(r);
      historial = r;
      contratosAbiertos = contratosAbiertosDe(r.datos);
      if (sigoVigente()) recalcular();
    }),
    // Tarea 9: cada sincronía de reservas es también una oportunidad de
    // encontrar la reservación de origen (`reservaId`) si la primera lectura
    // (copia local, abajo) todavía no la tenía — intentarAplicarReserva() ya
    // se cuida de aplicarla una sola vez.
    traerReservas((r) => {
      lecturas.reservas.deLaNube(r);
      reservas = r.datos;
      if (!sigoVigente()) return;
      intentarAplicarReserva();
      recalcular();
    }),
    traerAjustes(),
  ]);
  // Lo inmediato (la copia local) entra solo si la nube no trajo nada antes; si ya llegó algo por detrás, eso es lo vigente.
  lecturas.flota.inmediata(rFlota);
  lecturas.contratos.inmediata(rContratos);
  lecturas.reservas.inmediata(rReservas);
  ({ datos: flota, fallo: falloFlota } = lecturas.flota.actual);
  historial = lecturas.contratos.actual;
  contratosAbiertos = contratosAbiertosDe(historial.datos);
  reservas = lecturas.reservas.actual.datos;
  ajustes = ajustesCargados;
  if (!sigoVigente()) return;
  intentarAplicarReserva();
  // `!reservaAplicada` y no `!reservaOrigen`: una reservación que SÍ apareció
  // pero ya no está pendiente deja `reservaOrigen` en null a propósito (ver
  // intentarAplicarReserva), y ya avisó por su cuenta. Preguntando por
  // `reservaOrigen` se le encimaba un segundo aviso diciendo que no se
  // encontró, que además es mentira: sí se encontró.
  if (reservaId && !reservaAplicada) {
    // La reservación que traía la URL no apareció ni en la copia local ni en
    // la nube (borrada, o un enlace viejo): se avisa en vez de quedarse
    // callado, pero no bloquea — el mostrador puede seguir armando la salida
    // a mano, como cualquier otra.
    avisar('No se encontró la reservación de origen. Puedes seguir llenando el formulario a mano.', 'error');
  }
  // El recargo de tarjeta (hallazgo crítico de la
  // revisión final): el campo arranca en PORCENTAJE_TARJETA_DEFECTO (por si
  // la nube tarda) y se actualiza al valor real de cargarAjustes() en cuanto
  // llega, salvo que el mostrador ya lo haya tocado a mano — para que su
  // propio valor escrito nunca se pise con una lectura de ajustes que llega
  // tarde.
  if (!tarjetaTocada && ajustes.porcentajeTarjeta !== undefined) {
    el('sc-pago-porcentaje').value = ajustes.porcentajeTarjeta;
  }
  // Mismo mecanismo para el % de tarjeta del anticipo (Regla 2): arranca en
  // PORCENTAJE_TARJETA_DEFECTO por si la nube tarda, y se actualiza al valor
  // real en cuanto llega, salvo que el mostrador ya lo haya tocado.
  if (!anticipoTarjetaTocada && ajustes.porcentajeTarjeta !== undefined) {
    el('sc-anticipo-porcentaje').value = ajustes.porcentajeTarjeta;
  }
  refrescarCarro();
  recalcular();
}
