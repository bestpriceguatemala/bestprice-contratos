// Pruebas de "Sacar carro": la parte pura, sin DOM.
//
// La que más importa es la del ADR-001: construirContrato no puede filtrar el
// número completo de la tarjeta ni el CBC porque ni siquiera los recibe —
// quien llama ya le pasa solo los últimos 4 dígitos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  construirContrato, ultimos4Digitos, leerParametroRuta, montoSalidaConAnticipo, conAnticipoComoPago,
  resultadosDeLista, avisoDeLista, conAltasDeHoy,
  vistaDeBuscador, crearListaDeSesion, duenoDelContrato, lectorDeCampos, leerFormularioDe, plantilla, motivoParaNoGuardar,
  textoCarroPropioNoEncontrado, avisosConSobrecobro, avisoAnticipoDeMas, htmlAvisoDeDocumentoEnAlta,
  filaEmpleado, textoDelEmpleadoEscogido, empleadoParaEnter, cargarEmpleadosActivos,
  leerTarjetasDe, leerTarjetasEscritasDe, tarjetasParaImprimir, destinoDespuesDeGuardar, irDespuesDeGuardar,
  vencimientoParaElCampo, AVISO_DE_VENCIMIENTO,
  pintarSacarCarro, PREFIJO_RUTA,
} from '../js/pantallas/sacarCarro.js';
import { pantallaDeMentira } from './fixtures/pantallaDeMentira.mjs';
import { tomarTraspaso, olvidarTraspaso } from '../js/pantallas/traspasoDeTarjetas.js';
import { EMPLEADOS } from './fixtures/rentasConComision.mjs';
import { resumen } from '../js/nucleo/contrato.js';
import { construirReserva } from '../js/nucleo/reserva.js';
import { estadoContrato } from '../js/nucleo/estados.js';
import { agruparPorDueno } from '../js/nucleo/liquidacion.js';
import { resultadoLectura, contratoParaGuardar } from '../js/datos.js';
import { contratoGuardadoConHoraTardiaSiNo } from './fixtures/contratoGuardadoConHoraTardiaSiNo.mjs';
import { contratoGuardadoConHoraTardiaAlSalir } from './fixtures/contratoGuardadoConHoraTardiaAlSalir.mjs';

test('ultimos4Digitos se queda solo con los últimos 4 dígitos', () => {
  assert.equal(ultimos4Digitos('4111 1111 1111 3343'), '3343');
  assert.equal(ultimos4Digitos('4111-1111-1111-3343'), '3343');
  assert.equal(ultimos4Digitos('123'), '123');
  assert.equal(ultimos4Digitos(''), '');
  assert.equal(ultimos4Digitos(undefined), '');
});

const datosBase = () => ({
  numero: 42,
  cliente: { id: 'k1', nombre1: 'Juan', apellido1: 'Pérez' },
  ajeno: false,
  carro: { id: 'v1', placas: 'P-999TST', marca: 'Toyota', linea: 'Corolla' },
  fechaSalida: '2026-09-23',
  dias: 4,
  precioDia: 700,
  cartaPoderDestino: 'Ciudad de Guatemala',
  cartaPoderPrecio: 350,
  tarjetas: [{ ultimos4: '3343', vencimiento: '08/28', banco: 'BAC', autorizacion: 'A1', montoAutorizado: 5000 }],
  forma: 'tarjeta',
  porcentajeTarjeta: 12,
  montoPago: 3150,
  rentadoPor: 'Ana',
  porcentajeComision: 5,
});

// H-10: «Devolución prevista: 31 oct 2026» con 0 días. La línea de la pantalla dibuja
// `borrador.devolucionPrevista` y pone «—» cuando viene vacío; construirContrato es quien lo decide,
// así que con 0 días (o sin días) tiene que venir VACÍO. Con días de verdad, la fecha de siempre.
test('construirContrato: sin días que valgan NO hay devolución prevista (la pantalla pone «—»)', () => {
  for (const dias of [0, '', undefined, -1, 2.5]) {
    const contrato = construirContrato({ ...datosBase(), fechaSalida: '2026-10-31', dias });
    assert.equal(contrato.devolucionPrevista, '', `dias=${JSON.stringify(dias)}`);
  }
  const bueno = construirContrato({ ...datosBase(), fechaSalida: '2026-10-31', dias: 4 });
  assert.equal(bueno.devolucionPrevista, '2026-11-04', 'cruza el fin de mes');
});

test('el ejemplo del diseño: 4 días a Q700, carta poder Q350 y 12% de tarjeta dan Q3,528.00 a cobrar', () => {
  const contrato = construirContrato(datosBase());
  assert.equal(resumen(contrato).pagado, 3528, 'el ejemplo del diseño y de la pantalla');
});

test('el pago usa la clave "forma", no "formaPago"', () => {
  const contrato = construirContrato(datosBase());
  assert.equal(contrato.pagos.length, 1);
  assert.equal('forma' in contrato.pagos[0], true, 'el pago debe tener la clave "forma"');
  assert.equal('formaPago' in contrato.pagos[0], false, 'el pago no debe tener la clave "formaPago"');
  assert.equal(contrato.pagos[0].forma, 'tarjeta');
});

// IMPORTANTE de la revisión final: §7b del diseño dice que un pago es
// {monto, forma, porcentajeTarjeta, fecha}. Sin `fecha` aquí, el pago más
// grande de cada contrato (el de la salida) quedaba con la celda de Fecha
// vacía en el detalle — el único pago de todo el sistema sin ella.
test('el pago de la salida sí lleva fecha: la de fechaSalida del contrato', () => {
  const contrato = construirContrato(datosBase());
  assert.equal(contrato.pagos[0].fecha, '2026-09-23');
});

test('el pago de la salida usa hoyISO() si no se dio fechaSalida', () => {
  const contrato = construirContrato({ ...datosBase(), fechaSalida: undefined });
  assert.equal(contrato.pagos[0].fecha, contrato.fechaSalida, 'la misma fecha que quedó guardada en el contrato');
});

test('guarda el estado, la garantía y la comisión que otras tareas dan por hecho', () => {
  const contrato = construirContrato(datosBase());
  assert.equal(contrato.estado, 'rentado');
  assert.equal(contrato.garantiaLiberada, false);
  assert.equal(contrato.garantiaMonto, 5000, 'lo autorizado en la tarjeta');
  assert.equal(contrato.porcentajeComision, 5);
});

// §12b: el porcentaje sale de la ficha del empleado escogido, y el mostrador no lo escribe. Ya no hay un 5 % de
// respaldo: un contrato que llegara sin porcentaje legible lo guardaba como 5 sin que nadie lo decidiera, y para
// quien no gana comisión (Wilder, 0 %) eso es una comisión inventada. Se guarda `null`, que la cuenta de comisiones
// aparta en vez de pagar, y el 0 se conserva como 0.
test('construirContrato no inventa un porcentaje: vacío o ilegible se guarda null, y el 0 de Wilder sigue siendo 0', () => {
  for (const vacio of ['', undefined, null, 'cinco']) {
    assert.strictEqual(construirContrato({ ...datosBase(), porcentajeComision: vacio }).porcentajeComision, null, JSON.stringify(vacio));
  }
  assert.strictEqual(construirContrato({ ...datosBase(), porcentajeComision: 0 }).porcentajeComision, 0);
  assert.strictEqual(construirContrato({ ...datosBase(), porcentajeComision: '7.5' }).porcentajeComision, 7.5);
});

test('ADR-001: el contrato guardado no tiene el número completo de la tarjeta ni el CBC', () => {
  const contrato = construirContrato(datosBase());
  const texto = JSON.stringify(contrato);
  assert.equal(texto.includes('3343'.padStart(16, '4')), false); // ningún rastro de un número completo
  assert.equal('numeroCompleto' in contrato.tarjetas[0], false);
  assert.equal('cbc' in contrato.tarjetas[0], false);
  assert.equal(contrato.tarjetas[0].ultimos4, '3343');
});

test('un carro ajeno no toca carroId, y sus datos quedan dentro del contrato', () => {
  const contrato = construirContrato({
    ...datosBase(),
    ajeno: true,
    carro: null,
    carroAjeno: { placas: 'P-1AJN', tipo: 'Pickup', marca: 'Ford', color: 'Rojo', modelo: '2019', dueno: 'Don Mario', costoDia: 400 },
  });
  assert.equal(contrato.carroId, null, 'nunca se cruza con un carro de la flota');
  assert.equal(contrato.carroPlacas, 'P-1AJN');
  assert.equal(contrato.subarriendo.costoDia, 400);
});

test('un carro propio no tiene costo de subarriendo', () => {
  const contrato = construirContrato(datosBase());
  assert.equal(contrato.subarriendo, null);
});

// Minor de la revisión final: la pantalla siempre leía un objeto para la
// primera tarjeta, aunque el mostrador nunca hubiera tocado esos campos —
// una renta en efectivo terminaba guardando un renglón de tarjeta vacío, que
// el detalle del contrato mostraba como "•••• / — / — / Q0.00".
test('una tarjeta sin nada escrito no se guarda (evita el renglón de ••••/—/—/Q0.00 en el detalle)', () => {
  const contrato = construirContrato({
    ...datosBase(),
    tarjetas: [{
      ultimos4: '', vencimiento: '', banco: '', autorizacion: '', montoAutorizado: 0,
    }],
    forma: 'efectivo',
    porcentajeTarjeta: 0,
  });
  assert.deepEqual(contrato.tarjetas, []);
  assert.equal(contrato.garantiaMonto, 0);
});

test('una tarjeta con solo el monto autorizado escrito sí cuenta (hay algo que bloquear)', () => {
  const contrato = construirContrato({
    ...datosBase(),
    tarjetas: [{
      ultimos4: '', vencimiento: '', banco: '', autorizacion: '', montoAutorizado: 2000,
    }],
  });
  assert.equal(contrato.tarjetas.length, 1);
  assert.equal(contrato.garantiaMonto, 2000);
});

test('la segunda tarjeta se descarta igual si se agrega vacía', () => {
  const contrato = construirContrato({
    ...datosBase(),
    tarjetas: [
      { ultimos4: '3343', vencimiento: '08/28', banco: 'BAC', autorizacion: 'A1', montoAutorizado: 5000 },
      { ultimos4: '', vencimiento: '', banco: '', autorizacion: '', montoAutorizado: 0 },
    ],
  });
  assert.equal(contrato.tarjetas.length, 1);
  assert.equal(contrato.garantiaMonto, 5000);
});

// Ronda de revisión 1, hallazgo importante: un reintento de guardar (por
// ejemplo porque conLimiteDeTiempo se dio por vencido sin saber si la
// escritura anterior en verdad llegó) tiene que caer en el MISMO contrato,
// nunca crear uno segundo — dos contratos del mismo alquiler serían un carro
// comprometido dos veces y una tarjeta autorizada dos veces.
test('sin id, el contrato sale con id: null (lo asigna guardarContrato la primera vez)', () => {
  const contrato = construirContrato(datosBase());
  assert.equal(contrato.id, null);
});

test('con id, lo conserva tal cual — es lo que hace que un reintento no duplique el contrato', () => {
  const contrato = construirContrato({ ...datosBase(), id: 'contrato-abc' });
  assert.equal(contrato.id, 'contrato-abc');
});

test('el mismo id y número, llamados dos veces (como en un reintento), dan el mismo contrato', () => {
  // Simula lo que hace guardar() en sacarCarro.js: decide el id y el número
  // una sola vez y arma el contrato con construirContrato en cada intento.
  // Si el primer intento se cae y el mostrador vuelve a hacer clic, esta es
  // la llamada que se repite — debe apuntar exactamente al mismo documento.
  const datosDelIntento = { ...datosBase(), id: 'contrato-abc', numero: 42 };
  const primerIntento = construirContrato(datosDelIntento);
  const segundoIntento = construirContrato(datosDelIntento);
  assert.equal(primerIntento.id, segundoIntento.id);
  assert.equal(primerIntento.numero, segundoIntento.numero);
});

// ---------- Tarea 9: sacar el carro desde una reservación ----------
//
// leerParametroRuta separa el carroId del '?reserva=' que le pega la ruta
// '#/sacar/:carroId?reserva=:reservaId' — el enrutador (router.js) no sabe
// nada de "?", mismo patrón que recibirCarro.js con "?cobro=1".

test('leerParametroRuta: separa el carroId del "?reserva="', () => {
  assert.deepEqual(leerParametroRuta('v1?reserva=r1'), { carroId: 'v1', reservaId: 'r1' });
});

test('leerParametroRuta: sin "?reserva=", el carroId queda igual y reservaId es null', () => {
  assert.deepEqual(leerParametroRuta('v1'), { carroId: 'v1', reservaId: null });
});

test('leerParametroRuta: vacío o undefined no revienta', () => {
  assert.deepEqual(leerParametroRuta(''), { carroId: '', reservaId: null });
  assert.deepEqual(leerParametroRuta(undefined), { carroId: '', reservaId: null });
});

// Los dos casos que pide el brief como "el corazón de esta tarea": un
// anticipo YA PAGADO se resta de lo que se cobra hoy y se registra como su
// propio pago (Regla 1 y 2 del dueño); un anticipo PENDIENTE no se resta de
// nada y no se pre-registra (Regla 3). Los campos de la reservación son los
// de §7b del diseño ('anticipo', 'anticipoPagado', 'fechaSalida'...), nunca
// inventados.

const reservaConAnticipoPagado = () => ({
  id: 'res1',
  clienteId: 'k1',
  clienteNombre: 'Juan Pérez',
  fechaSalida: '2026-09-10',
  dias: 4,
  devolucionPrevista: '2026-09-14',
  carroId: 'v1',
  carroPlacas: 'P-999TST',
  precioDia: 700,
  anticipo: 500,
  anticipoPagado: true,
});

const reservaConAnticipoPendiente = () => ({ ...reservaConAnticipoPagado(), anticipoPagado: false });

test('montoSalidaConAnticipo: un anticipo PAGADO se resta de lo que se cobra hoy', () => {
  // 4 días × Q700 = Q2,800 de renta (§5 del diseño) — Q500 de anticipo ya
  // pagado dejan Q2,300 por cobrar hoy en el mostrador.
  assert.equal(montoSalidaConAnticipo(2800, reservaConAnticipoPagado()), 2300);
});

test('montoSalidaConAnticipo: un anticipo PENDIENTE no resta nada (Regla 3: "do not subtract it from anything")', () => {
  assert.equal(montoSalidaConAnticipo(2800, reservaConAnticipoPendiente()), 2800);
});

test('montoSalidaConAnticipo: sin reservación de origen, el total no cambia', () => {
  assert.equal(montoSalidaConAnticipo(2800, null), 2800);
});

test('montoSalidaConAnticipo: un anticipo pagado más grande que el total nunca deja un monto negativo', () => {
  const reserva = { ...reservaConAnticipoPagado(), anticipo: 5000 };
  assert.equal(montoSalidaConAnticipo(2800, reserva), 0);
});

test('conAnticipoComoPago: un anticipo PAGADO se agrega como un pago de verdad, con la fecha de la reservación', () => {
  const base = construirContrato({
    ...datosBase(),
    cliente: { id: 'k1', nombres: 'Juan', apellidos: 'Pérez' },
    fechaSalida: '2026-09-11', // el mostrador movió la salida un día — sigue editable
    cartaPoderPrecio: 0,
    cartaPoderDestino: '',
    dias: 4,
    precioDia: 700,
    forma: 'efectivo',
    porcentajeTarjeta: 0,
    montoPago: 2300, // ya descontado por montoSalidaConAnticipo() arriba
  });
  assert.equal(base.pagos.length, 1, 'antes de agregar el anticipo, solo el pago de la salida');

  const conAnticipo = conAnticipoComoPago(base, reservaConAnticipoPagado(), { forma: 'efectivo' });

  assert.equal(conAnticipo.pagos.length, 2, 'un pago existe: el del anticipo, aparte del de la salida');
  const pagoAnticipo = conAnticipo.pagos[1];
  assert.equal(pagoAnticipo.monto, 500);
  assert.equal(pagoAnticipo.forma, 'efectivo', 'Regla 2: nunca se adivina, y el default es efectivo');
  assert.equal(pagoAnticipo.porcentajeTarjeta, 0);
  assert.equal(
    pagoAnticipo.fecha,
    reservaConAnticipoPagado().fechaSalida,
    'la fecha de la reservación, no la de hoy ni la del contrato (que aquí es un día después)',
  );
  assert.notEqual(pagoAnticipo.fecha, conAnticipo.fechaSalida, 'confirma que de verdad son fechas distintas en este caso');

  // "la balanza se reduce por exactamente ese monto, y el total a cobrar lo
  // refleja": los 2,800 de renta quedan cubiertos exactamente por el
  // anticipo (500) más lo cobrado hoy ya descontado (2,300) — ni un
  // centavo de más ni de menos, saldo en 0.
  const r = resumen(conAnticipo);
  assert.equal(r.pagado, 2800, 'anticipo + lo cobrado hoy suman el total de la renta, no más');
  assert.equal(r.saldo, 0);
});

test('conAnticipoComoPago: el anticipo pagado con tarjeta sí lleva su recargo, solo si se elige a mano', () => {
  const base = construirContrato({
    ...datosBase(), cartaPoderPrecio: 0, cartaPoderDestino: '', dias: 4, precioDia: 700, montoPago: 2300, forma: 'efectivo', porcentajeTarjeta: 0,
  });
  const conAnticipo = conAnticipoComoPago(base, reservaConAnticipoPagado(), { forma: 'tarjeta', porcentajeTarjeta: 12 });
  assert.equal(conAnticipo.pagos[1].forma, 'tarjeta');
  assert.equal(conAnticipo.pagos[1].porcentajeTarjeta, 12);
  // Q500 + 12% = Q560 de recargo sobre ese pago, aparte del de la salida.
  assert.equal(resumen(conAnticipo).pagado, 2300 + 560);
});

test('conAnticipoComoPago: un anticipo PENDIENTE no agrega ningún pago (Regla 3: "a pending anticipo is not a payment")', () => {
  const base = construirContrato({
    ...datosBase(), cartaPoderPrecio: 0, cartaPoderDestino: '', dias: 4, precioDia: 700, montoPago: 2800, forma: 'efectivo', porcentajeTarjeta: 0,
  });
  const conAnticipo = conAnticipoComoPago(base, reservaConAnticipoPendiente(), { forma: 'efectivo' });
  assert.equal(conAnticipo, base, 'ni siquiera arma un contrato nuevo: lo devuelve tal cual');
  assert.equal(conAnticipo.pagos.length, 1);

  // El total a cobrar hoy sigue siendo la renta completa: nada se
  // pre-registró ni se restó de nada.
  const r = resumen(conAnticipo);
  assert.equal(r.pagado, 2800);
  assert.equal(r.saldo, 0);
});

test('conAnticipoComoPago: sin anticipo en la reservación (0 o vacío), tampoco agrega nada', () => {
  const base = construirContrato({ ...datosBase(), montoPago: 2800 });
  const sinAnticipo = conAnticipoComoPago(base, { ...reservaConAnticipoPagado(), anticipo: 0 }, {});
  assert.equal(sinAnticipo, base);
  assert.equal(sinAnticipo.pagos.length, 1);
});

test('conAnticipoComoPago: sin reservación de origen, el contrato no cambia', () => {
  const base = construirContrato({ ...datosBase(), montoPago: 2800 });
  assert.equal(conAnticipoComoPago(base, null, {}), base);
});


// ---------- El dueño del carro ajeno se escoge de la lista ----------
//
// Los contratos de prueba salen de construirContrato, o sea con la forma que
// de verdad se guarda: `ajeno`, `carroAjeno{placas, tipo, marca, color,
// modelo, dueno, costoDia}` y `subarriendo{costoDia}`. `duenoId` es campo del
// contrato; `carroAjeno.dueno` sigue siendo el nombre tal como se vio ese día.
// Los dueños llevan los campos de CAMPOS_DUENO (nucleo/dueno.js) más el `id` y
// el `actualizado` que les pone duenoParaGuardar.

const carroAjenoDeMario = () => ({
  placas: 'P-1AJN', tipo: 'Pickup', marca: 'Ford', color: 'Rojo', modelo: '2019', dueno: 'Mario López', costoDia: 400,
});

const datosDeCarroAjeno = (extra = {}) => ({
  ...datosBase(), ajeno: true, carro: null, carroAjeno: carroAjenoDeMario(), ...extra,
});

const duenoMario = () => ({
  id: 'd1', nombre: 'Mario López', telefono: '5555-1234', nit: '1234567-8', nota: '', actualizado: 1790000000000,
});
const duenaLucia = () => ({
  id: 'd2', nombre: 'Lucía Pérez', telefono: '4444-9876', nit: '', nota: 'Solo fines de semana', actualizado: 1790000000001,
});

test('un carro ajeno con dueño escogido guarda duenoId Y el nombre que se vio ese día', () => {
  const contrato = construirContrato(datosDeCarroAjeno({ duenoId: 'd1' }));
  assert.equal(contrato.duenoId, 'd1');
  // El nombre es también un dato del contrato, no solo un puntero: si el
  // registro del dueño se corrige o se renombra después, este contrato sigue
  // diciendo a quién se le rentó el carro ese día.
  assert.equal(contrato.carroAjeno.dueno, 'Mario López');
});

test('un carro ajeno sin dueño escogido deja duenoId en null (nunca undefined ni "")', () => {
  for (const sinDueno of [undefined, null, '']) {
    const contrato = construirContrato(datosDeCarroAjeno({ duenoId: sinDueno }));
    assert.equal(contrato.duenoId, null, `duenoId: ${JSON.stringify(sinDueno)}`);
  }
  // Y si quien llama ni siquiera conoce el campo (como todo lo escrito antes de hoy):
  const contrato = construirContrato(datosDeCarroAjeno());
  assert.equal(contrato.duenoId, null);
  assert.equal(contrato.carroAjeno.dueno, 'Mario López', 'el resto del carro ajeno no cambia');
});

test('un carro propio nunca lleva duenoId, aunque la pantalla se haya quedado con uno escogido', () => {
  // La pantalla recuerda el dueño escogido si se desmarca "carro ajeno" y se
  // vuelve a marcar; mientras tanto el contrato es de un carro de la flota.
  const contrato = construirContrato({ ...datosBase(), duenoId: 'd1' });
  assert.equal(contrato.ajeno, false);
  assert.equal(contrato.duenoId, null);
});

test('duenoId es el que lee la liquidación: dos contratos del mismo dueño caen en una sola cuenta', () => {
  // De punta a punta: lo que construirContrato arma, pasado por lo que de
  // verdad se guarda, entra a agruparPorDueno con el nombre del campo que ella lee.
  const guardado = (id, numero) => contratoParaGuardar(
    construirContrato(datosDeCarroAjeno({ duenoId: 'd1', id, numero })), { id, numero, ahora: 1790000000100 },
  );
  assert.equal(guardado('c1', 1).duenoId, 'd1', 'sobrevive a lo que se guarda');
  const cuentas = agruparPorDueno([guardado('c1', 1), guardado('c2', 2)], []);
  assert.equal(cuentas.length, 1);
  assert.equal(cuentas[0].duenoId, 'd1');
  assert.equal(cuentas[0].sinEnlazar, false);
});

// Todo contrato escrito antes de hoy NO tiene la llave `duenoId`: no es null,
// no existe. Nada de lo que se agregó puede negarse a leer, pintar o guardar uno.
const contratoViejoSinDuenoId = () => {
  const contrato = construirContrato(datosDeCarroAjeno({ id: 'viejo', numero: 7 }));
  delete contrato.duenoId;
  return contrato;
};

test('un contrato de antes (sin la llave duenoId) sigue siendo válido: se lee, se calcula y se guarda', () => {
  const viejo = contratoViejoSinDuenoId();
  assert.equal('duenoId' in viejo, false, 'la forma de un contrato escrito antes de hoy');

  assert.doesNotThrow(() => resumen(viejo));
  assert.equal(resumen(viejo).totalSalida, 2800 + 350, '4 días × Q700 más la carta poder, igual que antes');
  assert.equal(estadoContrato(viejo), 'rentado');

  const guardado = contratoParaGuardar(viejo, { id: 'viejo', numero: 7, ahora: 1790000000200 });
  assert.equal(guardado.carroAjeno.dueno, 'Mario López');
  assert.equal(guardado.estado, 'rentado');
  assert.equal('duenoId' in guardado, false, 'guardarlo no le inventa un duenoId');
});

test('un contrato de antes aparece en la liquidación bajo el nombre que se escribió, marcado como sin enlazar', () => {
  const cuentas = agruparPorDueno([contratoViejoSinDuenoId()], []);
  assert.equal(cuentas.length, 1, 'no desaparece de la vista');
  assert.equal(cuentas[0].nombre, 'Mario López');
  assert.equal(cuentas[0].duenoId, null);
  assert.equal(cuentas[0].sinEnlazar, true);
});

// ---------- Los buscadores de cliente y de dueño: qué se dibuja ----------
//
// La regla de esta parte es la más vieja del sistema: una lectura que FALLÓ
// no se dibuja como "no hay nada". Aquí cuesta una ficha duplicada — el
// mostrador ve "Sin resultados. Puedes darlo de alta abajo", da de alta a
// quien ya existía, y la historia de esa persona (o la cuenta de ese dueño) se
// parte en dos. Es la misma regla para el cliente y para el dueño, y por eso
// cada prueba de abajo corre contra los dos.
//
// Los clientes llevan los campos de CAMPOS_CLIENTE (nombres, apellidos,
// documento, licencia, telefono...), no los viejos nombre1/apellido1.

const clienteJuan = () => ({
  id: 'k1', nombres: 'Juan', apellidos: 'Pérez', documento: '2345 67890 0101', licencia: 'L-445566', telefono: '5555-0000', actualizado: 1790000000000,
});
const clienteLucia = () => ({
  id: 'k2', nombres: 'Lucía', apellidos: 'Méndez', documento: '1111 22222 0303', licencia: 'L-998877', telefono: '4444-7777', actualizado: 1790000000001,
});

// Cada caso: el tipo de buscador, dos fichas reales, y lo que se busca para encontrarlas.
const BUSCADORES = [
  {
    tipo: 'clientes',
    uno: clienteJuan, otro: clienteLucia,
    encuentraA1: ['pérez', 'juan perez', '5555', '2345'], encuentraA2: ['mendez', 'l-998877', '4444'],
    sinCoincidencia: 'zzz',
    plural: 'clientes',
  },
  {
    tipo: 'duenos',
    uno: duenoMario, otro: duenaLucia,
    encuentraA1: ['lopez', 'mario lopez', '5555', '1234567'], encuentraA2: ['lucia perez', '4444'],
    sinCoincidencia: 'zzz',
    plural: 'dueños',
  },
];

for (const { tipo, uno, otro, encuentraA1, encuentraA2, sinCoincidencia, plural } of BUSCADORES) {
  const leido = (items, consulta) => resultadosDeLista({
    tipo, items, fallo: false, leida: true, consulta,
  });

  test(`resultadosDeLista (${tipo}): sin nada escrito no se dibuja nada`, () => {
    assert.deepEqual(leido([uno()], '   '), { filas: [], mensaje: '' });
  });

  test(`resultadosDeLista (${tipo}): encuentra por nombre sin acentos y por los datos de contacto`, () => {
    const items = [uno(), otro()];
    for (const consulta of encuentraA1) assert.deepEqual(leido(items, consulta).filas.map((f) => f.id), [uno().id], consulta);
    for (const consulta of encuentraA2) assert.deepEqual(leido(items, consulta).filas.map((f) => f.id), [otro().id], consulta);
  });

  test(`resultadosDeLista (${tipo}): una lista leída de verdad y sin coincidencias sí invita a dar de alta`, () => {
    const r = leido([uno()], sinCoincidencia);
    assert.deepEqual(r.filas, []);
    assert.match(r.mensaje, /Sin resultados/);
  });

  test(`resultadosDeLista (${tipo}): una lista leída de verdad y vacía (todavía no hay ninguno) también`, () => {
    assert.match(leido([], 'mario').mensaje, /Sin resultados/);
  });

  test(`resultadosDeLista (${tipo}): una lectura que FALLÓ y quedó vacía no se dibuja como "no hay"`, () => {
    const lectura = resultadoLectura([], { ok: false });
    const r = resultadosDeLista({
      tipo, items: lectura.datos, fallo: lectura.fallo, leida: true, consulta: 'mario',
    });
    assert.deepEqual(r.filas, []);
    assert.match(r.mensaje, /No se pudo leer/);
    assert.ok(r.mensaje.includes(plural), 'dice qué lista no se pudo leer');
    assert.doesNotMatch(r.mensaje, /Sin resultados/);
    assert.doesNotMatch(r.mensaje, /alta/i, 'no lo empuja a dar de alta a alguien que puede existir');
  });

  test(`resultadosDeLista (${tipo}): con copia local pero la nube caída, no encontrar no es "no existe"`, () => {
    const lectura = resultadoLectura([uno()], { ok: false });
    const buscar = (consulta) => resultadosDeLista({
      tipo, items: lectura.datos, fallo: lectura.fallo, leida: true, consulta,
    });
    const r = buscar(sinCoincidencia);
    assert.deepEqual(r.filas, []);
    assert.match(r.mensaje, /desactualizada/);
    assert.doesNotMatch(r.mensaje, /Sin resultados/);
    // Y lo que sí hay en la copia se sigue mostrando: la lectura caída no esconde nada.
    const conCoincidencia = buscar(encuentraA1[0]);
    assert.deepEqual(conCoincidencia.filas.map((f) => f.id), [uno().id]);
    assert.equal(conCoincidencia.mensaje, '');
  });

  test(`resultadosDeLista (${tipo}): mientras la lista todavía no llega, no se dice "sin resultados"`, () => {
    const r = resultadosDeLista({
      tipo, items: [], fallo: false, leida: false, consulta: 'mario',
    });
    assert.deepEqual(r.filas, []);
    assert.match(r.mensaje, /Leyendo/);
    assert.doesNotMatch(r.mensaje, /Sin resultados/);
  });

  test(`resultadosDeLista (${tipo}): muestra a lo más 8`, () => {
    const muchos = Array.from({ length: 12 }, (_, i) => ({ ...uno(), id: `x${i}` }));
    assert.equal(leido(muchos, encuentraA1[0]).filas.length, 8);
  });

  test(`avisoDeLista (${tipo}): callado cuando la lista llegó bien o todavía no se sabe`, () => {
    assert.equal(avisoDeLista({ tipo, leida: false, fallo: false, cantidad: 0 }), '');
    assert.equal(avisoDeLista({ tipo, leida: true, fallo: false, cantidad: 0 }), '');
    assert.equal(avisoDeLista({ tipo, leida: true, fallo: false, cantidad: 5 }), '');
  });

  test(`avisoDeLista (${tipo}): una lectura fallida sin copia dice que no se sabe si ya está registrado`, () => {
    const texto = avisoDeLista({ tipo, leida: true, fallo: true, cantidad: 0 });
    assert.match(texto, /No se pudo leer/);
    assert.match(texto, /ya está registrado/);
    assert.ok(texto.includes(plural));
    assert.doesNotMatch(texto, /Sin resultados/);
  });

  test(`avisoDeLista (${tipo}): una lectura fallida con copia dice que la lista puede estar desactualizada`, () => {
    assert.match(avisoDeLista({ tipo, leida: true, fallo: true, cantidad: 3 }), /desactualizada/);
  });

  test(`conAltasDeHoy (${tipo}): una ficha dada de alta aquí no se pierde si la sincronía llega después sin ella`, () => {
    // La sincronía de atrás trae la lista tal como estaba cuando se pidió: si el
    // mostrador dio de alta a la segunda mientras tanto, ella no viene en esa
    // lista, y sin esto el buscador "no la encontraría" y la daría de alta otra vez.
    const conAlta = conAltasDeHoy([uno()], [otro()]);
    assert.deepEqual(conAlta.map((f) => f.id), [uno().id, otro().id]);
  });

  test(`conAltasDeHoy (${tipo}): si la nube ya la trae, manda la versión de la nube y no se duplica`, () => {
    const nubeConLaSegunda = { ...otro(), telefono: '0000-0000', actualizado: 1790000009999 };
    const conAlta = conAltasDeHoy([uno(), nubeConLaSegunda], [otro()]);
    assert.equal(conAlta.length, 2);
    assert.equal(conAlta.find((f) => f.id === otro().id).telefono, '0000-0000');
  });
}

test('resultadosDeLista: el mensaje de cada buscador nombra SU lista', () => {
  const dicen = (tipo) => resultadosDeLista({
    tipo, items: [], fallo: true, leida: true, consulta: 'x',
  }).mensaje;
  assert.match(dicen('clientes'), /lista de clientes/);
  assert.match(dicen('duenos'), /lista de dueños/);
});

// ---------- Lo que se teclea del dueño no se tira (I-1) ----------
//
// Antes de que el dueño del carro ajeno se escogiera de una lista, el nombre
// se escribía a mano y SE GUARDABA. Con el buscador, quien teclea el nombre
// completo y sigue de largo sin pulsar la fila se llevaba un contrato con
// `carroAjeno.dueno: ''`: lo escrito desaparecía sin un aviso. Escoger sigue
// siendo opcional (y sin avisos: así lo quiere quien maneja el negocio), pero
// lo escrito se queda como el nombre del contrato, con `duenoId: null`.
//
// Estas pruebas corren el camino real de los datos: campos de mentira con los
// ids de la pantalla → lectorDeCampos → leerFormularioDe → construirContrato
// → contratoParaGuardar. Lo que NO prueban (no se puede desde node:test, no
// hay DOM): que la pantalla le pase a leerFormularioDe el `duenoSeleccionado`
// que de verdad recuerda, y que el clic en una fila lo guarde.

// Campos de mentira con la forma de lo que se lee de verdad: `{ value }` o
// `{ checked }`. Un id que nadie llenó es un campo vacío, como en la pantalla.
// `pedidos` junta cada id que se leyó, para compararlos con la plantilla.
const camposDeMentira = (valores = {}) => {
  const pedidos = new Set();
  const el = (id) => {
    pedidos.add(id);
    const v = valores[id];
    if (typeof v === 'boolean') return { value: '', checked: v };
    return { value: v === undefined ? '' : String(v), checked: false };
  };
  return { el, pedidos };
};

const formularioDeCarroAjeno = (extra = {}) => ({
  'sc-ajeno': true,
  'sc-ajeno-placas': 'P-1AJN',
  'sc-ajeno-tipo': 'Pickup',
  'sc-ajeno-marca': 'Ford',
  'sc-ajeno-color': 'Rojo',
  'sc-ajeno-modelo': '2019',
  'sc-ajeno-costo': '400',
  'sc-fecha-salida': '2026-09-23',
  'sc-dias': '4',
  'sc-precio-dia': '700',
  'sc-pago-forma': 'efectivo',
  'sc-pago-monto': '2800',
  ...extra,
});

// Lo que pasa al pulsar "Guardar" con esos campos: lo que se lee del formulario
// (`datos`), el contrato armado y el que de verdad se guarda.
const contratoDeLosCampos = (valores, { duenoEscogido = null, carro = null, empleadoEscogido = EMPLEADOS.ana } = {}) => {
  const { el } = camposDeMentira(valores);
  const datos = leerFormularioDe(lectorDeCampos(el), {
    contratoId: 'c1', cliente: clienteJuan(), carro, duenoEscogido, empleadoEscogido, tarjetas: [],
  }, 12);
  const armado = construirContrato(datos);
  return { datos, armado, guardado: contratoParaGuardar(armado, { id: 'c1', numero: 12, ahora: 1790000000300 }) };
};

test('el caso de la revisión: "Mario López" tecleado completo y sin pulsar la fila se guarda como nombre, con duenoId null', () => {
  // d1 (Mario López) existe en la lista, pero nadie lo escogió.
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-dueno-buscar': 'Mario López' }));
  assert.equal(guardado.carroAjeno.dueno, 'Mario López', 'lo tecleado ya no se pierde');
  assert.equal(guardado.duenoId, null, 'pero no se inventa un enlace que nadie escogió');
  assert.equal(guardado.ajeno, true);
});

test('lo tecleado se guarda sin espacios de más', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-dueno-buscar': '   Mario López  ' }));
  assert.equal(guardado.carroAjeno.dueno, 'Mario López');
});

test('escoger de la lista sigue poniendo los dos: duenoId y el nombre de ese día', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno(), { duenoEscogido: duenoMario() });
  assert.equal(guardado.duenoId, 'd1');
  assert.equal(guardado.carroAjeno.dueno, 'Mario López');
});

test('escoger gana sobre lo tecleado después: una búsqueda nueva no cambia al dueño escogido', () => {
  const { guardado } = contratoDeLosCampos(
    formularioDeCarroAjeno({ 'sc-dueno-buscar': 'lucia' }), { duenoEscogido: duenoMario() },
  );
  assert.equal(guardado.duenoId, 'd1');
  assert.equal(guardado.carroAjeno.dueno, 'Mario López');
});

test('sin escoger ni teclear nada, el contrato se guarda igual: sin dueño, sin bloqueo y sin undefined', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno());
  assert.equal(guardado.carroAjeno.dueno, '');
  assert.equal(guardado.duenoId, null);
  assert.equal(guardado.estado, 'rentado', 'el contrato salió: escoger sigue siendo opcional');
});

test('un dueño nuevo tecleado en el alta rápida que no llegó a guardarse (la nube lo rechazó) tampoco se pierde', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-nd-nombre': 'Rosa Tum' }));
  assert.equal(guardado.carroAjeno.dueno, 'Rosa Tum');
  assert.equal(guardado.duenoId, null);
});

test('lo tecleado en el buscador manda sobre el nombre a medio llenar del alta', () => {
  const { guardado } = contratoDeLosCampos(
    formularioDeCarroAjeno({ 'sc-dueno-buscar': 'Mario López', 'sc-nd-nombre': 'Rosa Tum' }),
  );
  assert.equal(guardado.carroAjeno.dueno, 'Mario López');
});

test('un carro propio no arrastra lo tecleado en la caja del dueño: carroAjeno y duenoId quedan en null', () => {
  // La caja del dueño se esconde al desmarcar "carro ajeno", pero conserva lo escrito.
  const { datos, guardado } = contratoDeLosCampos(
    formularioDeCarroAjeno({ 'sc-ajeno': false, 'sc-dueno-buscar': 'Mario López' }),
    { duenoEscogido: duenoMario(), carro: { id: 'v1', placas: 'P-999TST', marca: 'Toyota', linea: 'Corolla' } },
  );
  // Ya desde la lectura del formulario, no solo al armar el contrato: las dos
  // capas cuidan que un carro propio no lleve dueño.
  assert.equal(datos.duenoId, null);
  assert.equal(datos.carroAjeno, null);
  assert.equal(guardado.ajeno, false);
  assert.equal(guardado.carroAjeno, null);
  assert.equal(guardado.duenoId, null);
  assert.equal(guardado.carroId, 'v1');
});

test('un contrato con el dueño tecleado entra a la liquidación bajo ese nombre, marcado como sin enlazar', () => {
  // La liquidación ya sabe agrupar por texto lo que no tiene duenoId: lo
  // tecleado sigue contando en la cuenta de esa persona en vez de no aparecer.
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-dueno-buscar': 'Mario López' }));
  const cuentas = agruparPorDueno([guardado], []);
  assert.equal(cuentas.length, 1);
  assert.equal(cuentas[0].nombre, 'Mario López');
  assert.equal(cuentas[0].duenoId, null);
  assert.equal(cuentas[0].sinEnlazar, true);
});

test('leerFormularioDe pasa el resto del formulario al contrato con los ids de la pantalla', () => {
  const { armado, guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-dueno-buscar': 'Mario López' }));
  assert.equal(armado.clienteId, 'k1');
  assert.equal(guardado.numero, 12);
  assert.equal(guardado.carroPlacas, 'P-1AJN');
  assert.equal(guardado.carroDescripcion, 'Ford 2019');
  assert.equal(guardado.dias, 4);
  assert.equal(guardado.precioDia, 700);
  assert.equal(guardado.rentadoPor, 'Ana López', 'el nombre del empleado escogido, tal como se vio ese día');
  assert.equal(guardado.empleadoId, 'e1');
  assert.equal(guardado.porcentajeComision, 5, 'el que ese empleado tiene guardado');
  assert.equal(guardado.pagos[0].monto, 2800);
  assert.equal(armado.carroAjeno.costoDia, 400, 'el costo del dueño sigue llegando a construirContrato');
  assert.equal(resumen(guardado).totalSalida, 2800);
});

test('leerFormularioDe solo lee campos que existen en la plantilla (un id mal escrito no se ve de otro modo)', () => {
  // Un id con un error de dedo se lee como campo vacío, sin avisar, y el
  // contrato sale sin ese dato. Se leen TODOS los ids con "carro ajeno"
  // marcado y se exige que cada uno exista en la plantilla de la pantalla.
  const { el, pedidos } = camposDeMentira(formularioDeCarroAjeno());
  leerFormularioDe(lectorDeCampos(el), {
    contratoId: null, cliente: null, carro: null, duenoEscogido: null, empleadoEscogido: null, tarjetas: [],
  }, null);
  const html = plantilla();
  assert.ok(pedidos.has('sc-dueno-buscar') && pedidos.has('sc-nd-nombre'), 'lee los dos campos del dueño');
  const faltan = [...pedidos].filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(faltan, [], 'ids leídos que no existen en la plantilla');
});

test('duenoDelContrato: escogido, tecleado, alta sin guardar, o nada', () => {
  assert.deepEqual(duenoDelContrato({ escogido: duenoMario(), buscado: 'otra cosa' }), { duenoId: 'd1', dueno: 'Mario López' });
  assert.deepEqual(duenoDelContrato({ escogido: null, buscado: ' Mario López ' }), { duenoId: null, dueno: 'Mario López' });
  assert.deepEqual(duenoDelContrato({ escogido: null, buscado: '', nuevo: 'Rosa Tum' }), { duenoId: null, dueno: 'Rosa Tum' });
  assert.deepEqual(duenoDelContrato({ escogido: null, buscado: '  ', nuevo: '  ' }), { duenoId: null, dueno: '' });
  assert.deepEqual(duenoDelContrato({}), { duenoId: null, dueno: '' });
});

test('lectorDeCampos: texto recorta, num pasa por q(), marcado es booleano, lo que falta es vacío', () => {
  const { el } = camposDeMentira({ a: '  hola ', b: '12.345', c: true });
  const { val, texto, num, marcado } = lectorDeCampos(el);
  assert.equal(val('a'), '  hola ');
  assert.equal(texto('a'), 'hola');
  assert.equal(num('b'), 12.35, 'dinero: siempre por q(), a dos decimales');
  assert.equal(marcado('c'), true);
  assert.equal(marcado('nada'), false);
  assert.equal(texto('nada'), '');
  assert.equal(lectorDeCampos(() => undefined).texto('x'), '', 'un campo que no existe no revienta');
});

// ---------- La lectura de la lista: una por sesión, y un fallo nunca se recuerda ----------
//
// Esto es el estado que antes vivía dentro de la pantalla (`recibir` y `leer`)
// y que ninguna prueba alcanzaba: dos de sus líneas, al cambiarlas por
// `fallo = false`, volvían a hacer que una nube caída se viera como "Sin
// resultados" con la suite en verde. Ahora es crearListaDeSesion, sin DOM, con
// un `cargar` de mentira que cuenta cuántas veces se le pide.
//
// Lo que NO prueba (es DOM): que `pintar` copie la vista a los elementos, y
// que la pantalla llame a esta lista (y no a otra) al abrir, al escoger y al
// pulsar "Volver a intentar".

const buena = (datos) => ({ datos, fallo: false });
const caida = (datos = []) => ({ datos, fallo: true });

// Un `cargar` de mentira: cuenta las veces que se le pide, guarda los `alLlegar`
// que recibió (la sincronía de atrás) y contesta una respuesta por llamada
// (la última se repite). Una respuesta que sea un Error se lanza.
const cargaDeMentira = (...respuestas) => {
  const alLlegar = [];
  const cargar = async (cb) => {
    alLlegar.push(cb);
    const r = respuestas.length > 1 ? respuestas.shift() : respuestas[0];
    if (r instanceof Error) throw r;
    return r;
  };
  return { cargar, alLlegar };
};

test('lista de sesión: una lectura que falló y quedó vacía es un fallo, nunca "no hay nada"', async () => {
  const lista = crearListaDeSesion({ cargar: cargaDeMentira(caida()).cargar });
  await lista.leer();
  assert.deepEqual(lista.estado(), { items: [], altas: [], fallo: true, leida: true });
  // Y así se dibuja: no como "Sin resultados".
  const vista = vistaDeBuscador({ tipo: 'clientes', ...lista.estado(), consulta: 'ana' });
  assert.doesNotMatch(vista.mensaje, /Sin resultados/);
  assert.match(vista.mensaje, /No se pudo leer/);
});

test('lista de sesión: una respuesta sin forma de respuesta (undefined o null) cuenta como fallo', async () => {
  for (const rara of [undefined, null]) {
    const lista = crearListaDeSesion({ cargar: cargaDeMentira(rara).cargar });
    await lista.leer();
    assert.equal(lista.estado().fallo, true, `respuesta: ${rara}`);
    assert.equal(lista.estado().leida, true);
  }
});

test('lista de sesión: una lectura buena no es fallo y trae lo leído', async () => {
  const lista = crearListaDeSesion({ cargar: cargaDeMentira(buena([clienteJuan()])).cargar });
  await lista.leer();
  assert.deepEqual(lista.estado(), { items: [clienteJuan()], altas: [], fallo: false, leida: true });
});

test('lista de sesión: si cargar mismo revienta (IndexedDB), es un fallo y se conserva lo que ya había', async () => {
  const { cargar } = cargaDeMentira(buena([clienteJuan()]), new Error('IndexedDB no abre'));
  const lista = crearListaDeSesion({ cargar });
  await lista.leer();
  await lista.leer({ forzar: true });
  assert.deepEqual(lista.estado(), { items: [clienteJuan()], altas: [], fallo: true, leida: true });
});

test('lista de sesión: si cargar revienta desde el principio, es un fallo y la lista queda vacía pero leída', async () => {
  const lista = crearListaDeSesion({ cargar: cargaDeMentira(new Error('no abre')).cargar });
  await assert.doesNotReject(lista.leer(), 'leer nunca rechaza: el error queda en el estado');
  assert.deepEqual(lista.estado(), { items: [], altas: [], fallo: true, leida: true });
});

test('lista de sesión: un fallo que llega TARDE (ya se sirvió la copia local) queda anotado y avisa a la pantalla', async () => {
  const { cargar, alLlegar } = cargaDeMentira(buena([clienteJuan()]));
  const lista = crearListaDeSesion({ cargar });
  let avisos = 0;
  lista.escuchar(() => { avisos += 1; });
  await lista.leer();
  assert.equal(lista.estado().fallo, false, 'con la copia local servida, todavía no hay fallo');
  assert.equal(avisos, 1);

  alLlegar[0](caida([clienteJuan()]));
  assert.equal(lista.estado().fallo, true);
  assert.equal(lista.estado().items.length, 1, 'la copia local sigue sirviendo');
  assert.equal(avisos, 2, 'la pantalla se entera para volver a pintar');
});

test('lista de sesión: la sincronía tardía de una lectura vieja no pisa a la lectura nueva', async () => {
  const { cargar, alLlegar } = cargaDeMentira(buena([clienteJuan()]), buena([clienteJuan(), clienteLucia()]));
  const lista = crearListaDeSesion({ cargar });
  await lista.leer();
  await lista.leer({ forzar: true });
  alLlegar[0](caida([clienteJuan()])); // la nube de la lectura 1 contesta con un error, ya fuera de turno
  assert.equal(lista.estado().fallo, false);
  assert.equal(lista.estado().items.length, 2);
});

test('lista de sesión: la nube se lee UNA vez por sesión — abrir la pantalla otra vez no vuelve a pedirla', async () => {
  const { cargar, alLlegar } = cargaDeMentira(buena([clienteJuan(), clienteLucia()]));
  const lista = crearListaDeSesion({ cargar });
  await lista.leer(); // primera apertura
  await lista.leer(); // segunda
  await lista.leer(); // tercera
  assert.equal(alLlegar.length, 1, 'tres aperturas, una sola lectura (eran tres)');
  assert.equal(lista.estado().items.length, 2, 'y la lista sigue en memoria');
});

test('lista de sesión: una lectura FALLIDA no se recuerda — la siguiente apertura vuelve a pedir', async () => {
  const { cargar, alLlegar } = cargaDeMentira(caida(), buena([clienteJuan()]));
  const lista = crearListaDeSesion({ cargar });
  await lista.leer();
  assert.equal(lista.estado().fallo, true);
  await lista.leer();
  assert.equal(alLlegar.length, 2, 'se pidió otra vez');
  assert.deepEqual(lista.estado(), { items: [clienteJuan()], altas: [], fallo: false, leida: true });
  await lista.leer();
  assert.equal(alLlegar.length, 2, 'ya con una lectura buena, no se pide más');
});

test('lista de sesión: un fallo que llegó tarde tampoco se recuerda como lectura buena', async () => {
  const { cargar, alLlegar } = cargaDeMentira(buena([clienteJuan()]));
  const lista = crearListaDeSesion({ cargar });
  await lista.leer();
  alLlegar[0](caida([clienteJuan()]));
  await lista.leer();
  assert.equal(alLlegar.length, 2, 'la apertura siguiente reintenta la nube');
});

test('lista de sesión: dos aperturas seguidas comparten la lectura que sigue en vuelo', async () => {
  let soltar;
  const lenta = new Promise((ok) => { soltar = ok; });
  let pedidas = 0;
  const lista = crearListaDeSesion({ cargar: () => { pedidas += 1; return lenta; } });
  const a = lista.leer();
  const b = lista.leer();
  soltar(buena([clienteJuan()]));
  await Promise.all([a, b]);
  assert.equal(pedidas, 1);
  assert.equal(lista.estado().leida, true);
});

test('lista de sesión: forzar (el botón "Volver a intentar") pide aunque ya haya una lectura buena', async () => {
  const { cargar, alLlegar } = cargaDeMentira(buena([clienteJuan()]));
  const lista = crearListaDeSesion({ cargar });
  await lista.leer();
  await lista.leer({ forzar: true });
  assert.equal(alLlegar.length, 2);
});

test('lista de sesión: olvidar() obliga a leer otra vez, y lo que conteste la lectura que iba en vuelo ya no cuenta', async () => {
  let soltar;
  const lenta = new Promise((ok) => { soltar = ok; });
  const respuestas = [lenta, Promise.resolve(buena([clienteJuan(), clienteLucia()]))];
  let pedidas = 0;
  const lista = crearListaDeSesion({ cargar: () => { pedidas += 1; return respuestas.shift(); } });
  const enVuelo = lista.leer();
  lista.olvidar(); // se entró a la pantalla de Clientes mientras esa lectura seguía en curso
  await lista.leer();
  soltar(buena([]));
  await enVuelo;
  assert.equal(pedidas, 2);
  assert.equal(lista.estado().items.length, 2, 'la respuesta vieja no pisó a la nueva');

  lista.olvidar();
  assert.equal(lista.estado().leida, false, 'vencida: hasta que se lea otra vez, no se sabe');
});

test('lista de sesión: lo dado de alta hoy se recuerda entre aperturas, y el buscador lo encuentra aunque la lista leída no lo traiga', async () => {
  const lista = crearListaDeSesion({ cargar: cargaDeMentira(buena([clienteJuan()])).cargar });
  await lista.leer();
  lista.registrarAlta(clienteLucia());
  await lista.leer(); // la apertura siguiente no vuelve a pedir la lista, que no trae a Lucía
  const vista = vistaDeBuscador({ tipo: 'clientes', ...lista.estado(), consulta: 'mendez' });
  assert.deepEqual(vista.filas.map((f) => f.id), ['k2']);
});

test('lista de sesión: solo escucha la última pantalla que lo pidió', async () => {
  const { cargar, alLlegar } = cargaDeMentira(buena([clienteJuan()]));
  const lista = crearListaDeSesion({ cargar });
  const avisos = [];
  lista.escuchar(() => avisos.push('vieja'));
  lista.escuchar(() => avisos.push('nueva'));
  await lista.leer();
  alLlegar[0](caida([clienteJuan()]));
  assert.deepEqual(avisos, ['nueva', 'nueva']);
});

// ---------- El aviso rojo: legible cuando importa, ausente cuando no (M-2) ----------

for (const tipo of ['clientes', 'duenos']) {
  test(`avisoDeLista (${tipo}): en cuanto se escoge a alguien el aviso se va, haya o no copia local`, () => {
    assert.equal(avisoDeLista({ tipo, leida: true, fallo: true, cantidad: 0, elegido: true }), '');
    assert.equal(avisoDeLista({ tipo, leida: true, fallo: true, cantidad: 4, elegido: true }), '');
    // Y sin escoger, el mismo estado sí lo muestra: el cambio es por escoger, no por callar.
    assert.notEqual(avisoDeLista({ tipo, leida: true, fallo: true, cantidad: 0, elegido: false }), '');
    assert.notEqual(avisoDeLista({ tipo, leida: true, fallo: true, cantidad: 4 }), '');
  });

  test(`vistaDeBuscador (${tipo}): lectura caída y nada escrito — el aviso se ve YA y con el botón, sin lista abierta`, () => {
    const vista = vistaDeBuscador({ tipo, items: [], fallo: true, leida: true, consulta: '' });
    assert.match(vista.aviso, /Vuelve a intentar antes de dar de alta a uno nuevo/);
    assert.equal(vista.reintentar, true);
    assert.equal(vista.abierta, false);
  });

  test(`vistaDeBuscador (${tipo}): lectura caída con algo escrito — aviso con botón Y la frase de la lista, ninguna dice "Sin resultados"`, () => {
    const vista = vistaDeBuscador({ tipo, items: [], fallo: true, leida: true, consulta: 'ana' });
    assert.match(vista.aviso, /No se pudo leer/);
    assert.equal(vista.reintentar, true);
    assert.equal(vista.abierta, true);
    assert.match(vista.mensaje, /No se pudo leer/);
    assert.doesNotMatch(`${vista.aviso} ${vista.mensaje}`, /Sin resultados/);
  });

  test(`vistaDeBuscador (${tipo}): ya escogido, el aviso y el botón desaparecen aunque la lectura siga caída`, () => {
    const vista = vistaDeBuscador({
      tipo, items: [], fallo: true, leida: true, consulta: '', elegido: true,
    });
    assert.equal(vista.aviso, '');
    assert.equal(vista.reintentar, false);
  });

  test(`vistaDeBuscador (${tipo}): con copia local el aviso dice que está desactualizada y NO ofrece reintentar`, () => {
    const vista = vistaDeBuscador({
      tipo, items: [tipo === 'clientes' ? clienteJuan() : duenoMario()], fallo: true, leida: true, consulta: '',
    });
    assert.match(vista.aviso, /desactualizada/);
    assert.equal(vista.reintentar, false);
  });

  test(`vistaDeBuscador (${tipo}): lectura buena — sin aviso; la lista flotante solo se abre si hay algo escrito`, () => {
    const uno = tipo === 'clientes' ? clienteJuan() : duenoMario();
    const sinTexto = vistaDeBuscador({ tipo, items: [uno], fallo: false, leida: true, consulta: '   ' });
    assert.deepEqual([sinTexto.aviso, sinTexto.reintentar, sinTexto.abierta], ['', false, false]);
    const conTexto = vistaDeBuscador({ tipo, items: [uno], fallo: false, leida: true, consulta: tipo === 'clientes' ? 'juan' : 'mario' });
    assert.equal(conTexto.abierta, true);
    assert.equal(conTexto.filas.length, 1);
  });
}

test('la plantilla pone el aviso rojo ARRIBA de cada caja de búsqueda: la lista flotante cae debajo de la caja y ya no lo tapa', () => {
  // Esto prueba el ORDEN del HTML, no el dibujo: que la lista de resultados es
  // `position: absolute` justo debajo de la caja (css/estilos.css) se vio en el
  // navegador. Con el aviso debajo de la caja, esa lista lo tapaba.
  const html = plantilla();
  for (const prefijo of ['cliente', 'dueno', 'empleado']) {
    const aviso = html.indexOf(`id="sc-${prefijo}-aviso"`);
    const caja = html.indexOf(`id="sc-${prefijo}-buscar"`);
    const lista = html.indexOf(`id="sc-${prefijo}-resultados"`);
    assert.ok(aviso > -1 && caja > -1 && lista > -1, `${prefijo}: existen los tres`);
    assert.ok(aviso < caja, `${prefijo}: el aviso va antes de la caja`);
    assert.ok(aviso < lista, `${prefijo}: y antes de la lista flotante`);
  }
});

// ---------- Hora tardía: ya no se escribe al salir ----------
//
// Era la casilla «Hora tardía» (un sí/no que nada leía) y el Excel traía ahí un
// monto de Q150 que se imprimía en el contrato y se cobraba a mano. Se recuperó
// como un monto en este formulario y, cuando se le preguntó al dueño, dijo que
// la cobra «solo al devolver»: el campo se mudó a «Recibir carro»
// (`cierre.horaTardia`, pruebas/recibirCarro.test.mjs). Estas pruebas fijan que
// de aquí SALIÓ del todo: ni campo, ni lectura, ni línea en el total de la
// salida, ni llave en el contrato nuevo.

test('«Sacar carro» ya no pide la hora tardía: el campo no está en la plantilla', () => {
  const html = plantilla();
  assert.equal(html.includes('sc-hora-tardia'), false);
  assert.equal(html.includes('Hora tardía'), false);
  // Los cobros extra que sí se cobran al salir siguen ahí.
  assert.ok(html.includes('id="sc-carta-poder-precio"'));
  assert.ok(html.includes('id="sc-varios-precio"'));
});

test('el formulario no lee ninguna hora tardía, aunque el campo de antes viniera con un valor', () => {
  const { el, pedidos } = camposDeMentira(formularioDeCarroAjeno({ 'sc-hora-tardia': '150' }));
  const datos = leerFormularioDe(lectorDeCampos(el), {
    contratoId: 'c1', cliente: clienteJuan(), carro: null, duenoEscogido: null, tarjetas: [],
  }, 12);
  assert.equal(pedidos.has('sc-hora-tardia'), false, 'ni siquiera lo pide');
  assert.equal('horaTardia' in datos, false);

  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-hora-tardia': '150' }));
  assert.equal('horaTardia' in guardado, false, 'un contrato nuevo no trae la llave');
  const r = resumen(guardado);
  assert.equal(r.totalSalida, 2800, 'solo los 4 días × Q700 de renta: nada de hora tardía al salir');
  assert.equal(r.saldo, 0);
});

test('construirContrato ignora una horaTardia que le pasen: no vuelve a entrar al total de la salida', () => {
  // Con los Q350 de carta poder de datosBase: 2,800 + 350, sin los 150.
  const contrato = construirContrato({ ...datosBase(), horaTardia: 150 });
  assert.equal('horaTardia' in contrato, false);
  assert.equal(resumen(contrato).totalSalida, 3150);
  assert.deepEqual(contrato, construirContrato(datosBase()), 'idéntico al contrato sin ella');
});

test('volver a guardar un contrato viejo (pagos, cierre, garantía) deja `horaTardia: true` tal cual: nunca se vuelve un número', () => {
  const viejo = contratoGuardadoConHoraTardiaSiNo();
  const guardado = contratoParaGuardar(viejo, { id: viejo.id, numero: viejo.numero, ahora: 1790000009999 });
  assert.equal(guardado.horaTardia, true, 'el mismo booleano que ya traía, no 1 ni 150');
  assert.equal(guardado.estado, 'rentado');
  assert.equal(resumen(guardado).totalSalida, 3150, 'y el total que ya tenía');
});

test('volver a guardar un contrato de cuando se anotaba al salir deja su número y su total: Q3,300.00', () => {
  const alSalir = contratoGuardadoConHoraTardiaAlSalir();
  const guardado = contratoParaGuardar(alSalir, { id: alSalir.id, numero: alSalir.numero, ahora: 1790000009999 });
  assert.equal(guardado.horaTardia, 150, 'el mismo número que ya traía');
  assert.equal(resumen(guardado).totalSalida, 3300, 'y el total que mostró al guardarse');
  assert.equal(resumen(guardado).saldo, 0);
});

// ---------------------------------------------------------------------------
// La hora de salida se normaliza al LEER el formulario, no solo al salir del campo
// (revisión final, hallazgo 4). Antes dependía del oyente de `change`: si el
// navegador no alcanzaba a correrlo (Enter dentro del campo), lo que se guardaba
// era «1345», o «9:» tal cual. Estas pruebas corren el camino real —campo →
// lectura → contrato—, sin pasar por ningún oyente.
// ---------------------------------------------------------------------------

test('la hora de salida tecleada de corrido ("1345") se guarda como 13:45 sin que el campo la haya normalizado', () => {
  const { datos, guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-hora-salida': '1345' }));
  assert.equal(datos.horaSalida, '13:45', 'ya desde la lectura del formulario');
  assert.equal(guardado.horaSalida, '13:45');
});

test('una hora de salida a medias ("9:") se guarda VACÍA: no es un 09:00 que nadie escribió', () => {
  for (const aMedias of ['9:', '13:', ':30', '1:2:3']) {
    const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-hora-salida': aMedias }));
    assert.equal(guardado.horaSalida, '', `con «${aMedias}»`);
  }
});

test('«1:30 pm» en la hora de salida se guarda como 13:30', () => {
  assert.equal(contratoDeLosCampos(formularioDeCarroAjeno({ 'sc-hora-salida': '1:30 pm' })).guardado.horaSalida, '13:30');
});

test('sin hora de salida el contrato se guarda igual, con la hora vacía', () => {
  assert.equal(contratoDeLosCampos(formularioDeCarroAjeno()).guardado.horaSalida, '');
});

// ---------------------------------------------------------------------------
// Lo que impide guardar una salida (antes estaba suelto dentro de guardar())
//
// Prueba del sistema (7 oct 2026): con un año de cinco dígitos en la fecha de salida
// («20261-10-21») el contrato se guardó, cobrado, con devolución prevista «+020261-10»,
// fuera de la lista del mes y sin tarjeta en la flota. Y con días o precio NEGATIVOS
// también: «Faltan los días o el precio» solo miraba el cero, así que «-3 días ×
// Q700 = -Q2,100.00» se guardaba tal cual.
// ---------------------------------------------------------------------------

const salidaLista = () => ({
  hayCliente: true, ajeno: false, hayCarroPropio: true, placasAjeno: '',
  fechaSalida: '2026-10-21', dias: 3, precioDia: 700, empleado: EMPLEADOS.ana,
});

test('motivoParaNoGuardar: una salida completa no tiene motivo', () => {
  assert.equal(motivoParaNoGuardar(salidaLista()), null);
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), fechaSalida: '' }), null, 'sin fecha se usa la de hoy: no es un error');
});

test('motivoParaNoGuardar: conserva, palabra por palabra, los cinco avisos de siempre', () => {
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), hayCliente: false }), 'Elige o da de alta un cliente antes de guardar.');
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), hayCarroPropio: false }), 'Este carro ya no está disponible. Vuelve a la flota e intenta de nuevo.');
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), ajeno: true, hayCarroPropio: false, placasAjeno: '' }), 'Completa al menos las placas del carro ajeno.');
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), dias: 0 }), 'Faltan los días o el precio por día.');
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), precioDia: 0 }), 'Faltan los días o el precio por día.');
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), empleado: null }), 'Falta quién lo rentó.');
});

test('motivoParaNoGuardar: un carro ajeno con placas no necesita carro de la flota', () => {
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), ajeno: true, hayCarroPropio: false, placasAjeno: 'P-ABC123' }), null);
});

test('motivoParaNoGuardar: una fecha de salida que no existe no se guarda', () => {
  for (const fechaSalida of ['20261-10-21', '2026-02-30']) {
    assert.equal(motivoParaNoGuardar({ ...salidaLista(), fechaSalida }), 'La fecha de salida no es válida. Revisa el año.', fechaSalida);
  }
});

test('motivoParaNoGuardar: días o precio negativos no se guardan', () => {
  const texto = 'Los días y el precio por día no pueden ser negativos.';
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), dias: -3 }), texto);
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), precioDia: -700 }), texto);
});

test('guardar() de «Sacar carro» le pregunta a motivoParaNoGuardar, no repite las reglas', () => {
  const fuente = readFileSync(new URL('../js/pantallas/sacarCarro.js', import.meta.url), 'utf8');
  const guardar = fuente.slice(fuente.indexOf('async function guardar(ev)'));
  assert.match(guardar.slice(0, 1500), /motivoParaNoGuardar\(\{/);
  assert.ok(!/Faltan los días o el precio/.test(guardar), 'el texto vive en un solo lugar');
});

// Prueba del sistema (7 oct 2026): con internet caído y sin copia local de la flota, «Sacar carro»
// decía «No se encontró este carro, o ya no está disponible. Marca "carro ajeno" si es de otra
// persona» — como si el carro hubiera desaparecido, y empujando a rentarlo como ajeno (sin carroId,
// así que la flota nunca se enteraría de que salió). Lo que pasó es que no se pudo leer la flota.
test('textoCarroPropioNoEncontrado: «no está» solo si la flota se leyó bien', () => {
  assert.equal(
    textoCarroPropioNoEncontrado(false),
    'No se encontró este carro, o ya no está disponible. Marca "carro ajeno" si es de otra persona.',
  );
  const noLeida = textoCarroPropioNoEncontrado(true);
  assert.match(noLeida, /No se pudo leer la flota/);
  assert.ok(!/carro ajeno/.test(noLeida), 'no sugiere rentar como ajeno un carro que quizá es de la flota');
});

test('motivoParaNoGuardar: sin carro de la flota por un fallo de lectura, el motivo es el fallo, no «ya no está disponible»', () => {
  const motivo = motivoParaNoGuardar({ ...salidaLista(), hayCarroPropio: false, falloFlota: true });
  assert.match(motivo, /No se pudo leer la flota/);
  assert.equal(
    motivoParaNoGuardar({ ...salidaLista(), hayCarroPropio: false, falloFlota: false }),
    'Este carro ya no está disponible. Vuelve a la flota e intenta de nuevo.',
  );
});

// Prueba del sistema (7 oct 2026): en «Sacar carro» se escribió Q28,000 de monto en una renta de
// Q2,800 (un cero de más) y la pantalla no dijo nada: el contrato quedó con «A favor del cliente
// Q25,200.00». «Recibir carro» ya avisa de esto («Estás cobrando … y solo te debe …», nacido de un
// crédito de Q4,800 que nadie vio); la salida, el momento donde más dinero se escribe, no.
test('avisosConSobrecobro: cobrar más de lo que se debe hoy pone el aviso al principio, en rojo', () => {
  const otros = [{ nivel: 'alto', mensaje: 'La licencia del cliente venció.' }, { nivel: 'medio', mensaje: 'Devolvió tarde.' }];
  const r = avisosConSobrecobro(otros, 2800, 28000);
  assert.equal(r.length, 3);
  assert.equal(r[0].nivel, 'alto');
  assert.equal(r[0].mensaje, 'Estás cobrando Q28,000.00 y solo te debe Q2,800.00. Van a quedar Q25,200.00 a favor del cliente.');
  assert.deepEqual(r.slice(1), otros, 'los demás avisos quedan como estaban');
});

test('avisosConSobrecobro: cobrar lo justo, de menos o nada, no agrega nada (ni inventa un aviso con el anticipo)', () => {
  const otros = [{ nivel: 'medio', mensaje: 'Devolvió tarde.' }];
  assert.deepEqual(avisosConSobrecobro(otros, 2800, 2800), otros);
  assert.deepEqual(avisosConSobrecobro(otros, 2800, 300), otros, 'cobrar menos deja saldo pendiente, no es sobrecobro');
  assert.deepEqual(avisosConSobrecobro(otros, 2800, 0), otros);
  assert.deepEqual(avisosConSobrecobro([], 0, 0), []);
  // Con un anticipo ya pagado de Q500 en una renta de Q3,500 lo que se debe hoy es Q3,000: cobrar Q3,000 está bien.
  assert.deepEqual(avisosConSobrecobro([], montoSalidaConAnticipo(3500, { anticipoPagado: true, anticipo: 500 }), 3000), []);
  assert.equal(avisosConSobrecobro([], montoSalidaConAnticipo(3500, { anticipoPagado: true, anticipo: 500 }), 3500).length, 1, 'cobrar los Q3,500 completos otra vez SÍ es cobrar de más');
});

test('la pantalla de la salida compara el monto contra lo que se debe hoy (el sugerido, que ya descuenta el anticipo)', () => {
  const fuente = readFileSync(new URL('../js/pantallas/sacarCarro.js', import.meta.url), 'utf8');
  assert.match(fuente, /avisosConSobrecobro\(avisos, montoSugerido, montoSinRecargo\)/);
});

// Prueba del sistema (7 oct 2026): una reservación de 2 días a Q700 con un anticipo de Q5,000 «ya
// pagado» (un cero de más). La salida lo descontaba, dejaba el monto en Q0.00 y no decía nada; el
// contrato quedaba con un pago de Q5,000 y Q3,600 a favor del cliente. La reservación es la que
// guarda reservas.js (construirReserva), no un objeto con las llaves a mano.
const reservaDeDosDias = (anticipo, anticipoPagado) => construirReserva({}, {
  clienteNombre: 'Ana López', fechaSalida: '2026-11-02', dias: 2, precioDia: 700, anticipo, anticipoPagado,
});

test('avisoAnticipoDeMas: un anticipo pagado mayor que la salida avisa cuánto queda a favor del cliente', () => {
  assert.equal(
    avisoAnticipoDeMas(1400, reservaDeDosDias(5000, true)),
    'El anticipo ya pagado (Q5,000.00) es más de lo que cuesta la salida (Q1,400.00). Van a quedar Q3,600.00 a favor del cliente.',
  );
});

test('avisoAnticipoDeMas: no avisa si el anticipo cabe en la salida, si está pendiente, si no hay reservación o si aún no hay total', () => {
  assert.equal(avisoAnticipoDeMas(1400, reservaDeDosDias(1400, true)), null, 'justo lo que cuesta: nada a favor');
  assert.equal(avisoAnticipoDeMas(1400, reservaDeDosDias(500, true)), null);
  assert.equal(avisoAnticipoDeMas(1400, reservaDeDosDias(5000, false)), null, 'pendiente: nunca se pagó, no se descuenta');
  assert.equal(avisoAnticipoDeMas(1400, null), null);
  assert.equal(avisoAnticipoDeMas(0, reservaDeDosDias(5000, true)), null, 'sin días o sin precio todavía no hay con qué comparar');
});

// Prueba del sistema (7 oct 2026): «2.5 días» cobraba 2.5 × el precio y la devolución prevista contaba 2: el
// dinero y la fecha de la misma renta contaban días distintos. El campo declara paso 1 y mínimo 1 (la pantalla
// no deja que el navegador lo exija); los cobros extra declaran mínimo 0, y un «Varios -200» era un descuento
// escondido en una línea de cobro.
test('motivoParaNoGuardar: los días tienen que ser enteros', () => {
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), dias: 2.5 }), 'Los días tienen que ser un número entero, sin decimales.');
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), dias: 0.5 }), 'Los días tienen que ser un número entero, sin decimales.');
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), dias: 30 }), null);
});

test('motivoParaNoGuardar: un cobro extra negativo no se guarda, y dice cuáles', () => {
  assert.equal(
    motivoParaNoGuardar({ ...salidaLista(), cobrosExtra: { variosPrecio: -200 } }),
    'No pueden ser negativos: Varios — precio.',
  );
  assert.equal(
    motivoParaNoGuardar({ ...salidaLista(), cobrosExtra: { seguroPaiDia: -5, cartaPoderPrecio: -350, deducibleBajo: 100 } }),
    'No pueden ser negativos: Seguro PAI, Carta poder — precio.',
  );
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), cobrosExtra: { variosPrecio: 0, cartaPoderPrecio: 350 } }), null);
});

test('la pantalla de la salida le pasa a motivoParaNoGuardar los ocho cobros extra (si no, la regla existiría y no se prendería)', () => {
  const fuente = readFileSync(new URL('../js/pantallas/sacarCarro.js', import.meta.url), 'utf8');
  for (const id of ['sc-seguro-dia', 'sc-seguro-terceros-dia', 'sc-seguro-menores-dia', 'sc-seguro-pai-dia', 'sc-deducible', 'sc-deducible-bajo', 'sc-carta-poder-precio', 'sc-varios-precio']) {
    assert.match(fuente, new RegExp(`cobrosExtra: \\{[^}]*num\\('${id}'\\)`), id);
  }
});

// ---------- DPI repetido en el alta rápida de cliente (H-10) ----------
//
// El alta rápida de «Sacar carro» es la otra puerta por la que entra un cliente (la primera es la ficha de
// Clientes). Misma regla: se avisa mientras se escribe el documento, nombrando a quién ya existe, y se deja
// guardar. La lista es la de la sesión del buscador: lo que llegó (`items`) más las altas hechas en esta misma
// pantalla (`altas`), que la lectura de la nube todavía no trae.

const CLIENTES_DE_LA_SESION = [
  { id: 'k1', nombres: 'Juan', apellidos: 'Pérez', documento: '2345 67890 0101', licencia: 'L-445566', telefono: '5555-0000', actualizado: 1790000000000 },
  { id: 'k2', nombres: 'Lucía', apellidos: 'Méndez', documento: '1111 22222 0303', licencia: 'L-998877', telefono: '4444-7777', actualizado: 1790000000001 },
];

test('htmlAvisoDeDocumentoEnAlta: un DPI que ya existe dice quién es', () => {
  const html = htmlAvisoDeDocumentoEnAlta({
    documento: '2345678900101', items: CLIENTES_DE_LA_SESION, altas: [], fallo: false, leida: true,
  });
  assert.match(html, /Ya hay un cliente con este documento\./);
  assert.match(html, /Juan Pérez · documento 2345 67890 0101 · tel\. 5555-0000/);
});

test('htmlAvisoDeDocumentoEnAlta: también ve a quien se dio de alta hace un momento en esta misma pantalla', () => {
  const reciente = { id: 'k9', nombres: 'Pedro', apellidos: 'Ruiz', documento: '7777 88888 0909', telefono: '3333-1111' };
  const html = htmlAvisoDeDocumentoEnAlta({
    documento: '7777888880909', items: CLIENTES_DE_LA_SESION, altas: [reciente], fallo: false, leida: true,
  });
  assert.match(html, /Pedro Ruiz/, 'la lectura de la nube no lo trae todavía, pero el alta de hoy sí cuenta');
});

test('htmlAvisoDeDocumentoEnAlta: sin repetido, sin documento, o con la lista todavía en camino, no dice nada', () => {
  assert.equal(htmlAvisoDeDocumentoEnAlta({
    documento: '9999 99999 9999', items: CLIENTES_DE_LA_SESION, altas: [], fallo: false, leida: true,
  }), '');
  assert.equal(htmlAvisoDeDocumentoEnAlta({
    documento: '', items: CLIENTES_DE_LA_SESION, altas: [], fallo: false, leida: true,
  }), '');
  // La lista aún no llegó: no es un fallo, y cuando llegue la pantalla vuelve a mirar. Con un fallo VIEJO
  // todavía anotado (crearListaDeSesion.olvidar() deja `leida` en falso pero conserva `fallo`) tampoco se
  // dice «no se pudo leer» antes de que la lectura nueva conteste.
  assert.equal(htmlAvisoDeDocumentoEnAlta({
    documento: '2345 67890 0101', items: [], altas: [], fallo: false, leida: false,
  }), '');
  assert.equal(htmlAvisoDeDocumentoEnAlta({
    documento: '2345 67890 0101', items: [], altas: [], fallo: true, leida: false,
  }), '');
});

test('htmlAvisoDeDocumentoEnAlta: si la lista no se pudo leer y no hay coincidencia, NO afirma que no hay (vacío ≠ falló)', () => {
  const html = htmlAvisoDeDocumentoEnAlta({
    documento: '9999 99999 9999', items: [], altas: [], fallo: true, leida: true,
  });
  assert.match(html, /No se pudo leer la lista de clientes, así que no se sabe si este documento ya está registrado\./);
  // Con la copia local que sí se alcanzó a leer, la coincidencia se nombra aunque la nube haya fallado.
  const conCopia = htmlAvisoDeDocumentoEnAlta({
    documento: '2345 67890 0101', items: CLIENTES_DE_LA_SESION, altas: [], fallo: true, leida: true,
  });
  assert.match(conCopia, /Ya hay un cliente con este documento\./);
});

test('el alta rápida tiene su lugar para el aviso pegado al campo del documento y el aviso nunca la bloquea', () => {
  const html = plantilla();
  const lugares = html.match(/<div id="sc-nc-documento-repetido"[^>]*>/g) || [];
  assert.equal(lugares.length, 1);
  assert.match(lugares[0], /class="rep-aviso"/);
  assert.match(lugares[0], /role="status"/);
  assert.match(lugares[0], /\bhidden\b/);
  assert.doesNotMatch(lugares[0], /style=/);
  const etiqueta = html.match(/<label class="sc-campo">Cédula o pasaporte[\s\S]*?<\/label>/)[0];
  assert.ok(etiqueta.includes('sc-nc-documento-repetido'), 'dentro del mismo label del documento');

  const fuente = readFileSync(new URL('../js/pantallas/sacarCarro.js', import.meta.url), 'utf8');
  assert.match(fuente, /el\('sc-nc-documento'\)\.addEventListener\('input', mostrarAvisoDeDocumentoEnAlta\)/);
  // Y cuando la lista llega (o falla) tarde, el aviso se vuelve a mirar: el buscador de clientes avisa al alta.
  assert.match(fuente, /alLlegar: \(\) => mostrarAvisoDeDocumentoEnAlta\(\)/);
  assert.match(fuente, /pintar\(\);\s*if \(alLlegar\) alLlegar\(\);/);
  const guardar = fuente.match(/async function guardarClienteNuevo\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.doesNotMatch(guardar, /htmlAvisoDeDocumentoEnAlta|mostrarAvisoDeDocumentoEnAlta|Repetid|repetid/, 'guardar el cliente no mira si hay repetido');
});

// ---------------------------------------------------------------------------
// El empleado que rentó es una referencia a la lista, como el dueño (empleadoId junto a rentadoPor)
// ---------------------------------------------------------------------------

test('construirContrato guarda empleadoId junto al nombre de ese día y al porcentaje de ese día', () => {
  const contrato = construirContrato({
    ...datosBase(), empleadoId: 'e6', rentadoPor: 'Wilder', porcentajeComision: 0,
  });
  assert.equal(contrato.empleadoId, 'e6');
  assert.equal(contrato.rentadoPor, 'Wilder');
  assert.strictEqual(contrato.porcentajeComision, 0, 'el 0 % de Wilder se guarda como 0: no cae al 5 % de respaldo');
});

test('sin empleado, empleadoId queda en null (no ausente), como duenoId', () => {
  const contrato = construirContrato(datosBase());
  assert.equal('empleadoId' in contrato, true);
  assert.equal(contrato.empleadoId, null);
});

// ---------------------------------------------------------------------------
// §12b: el porcentaje de comisión NO se toca en el mostrador
// ---------------------------------------------------------------------------
//
// El dueño lo dijo probando el sistema publicado (24-sep-2026): el porcentaje es un control suyo. El campo editable
// de «Sacar carro» (5 % por defecto) desaparece; en su lugar se escoge al empleado de una lista —por código o por
// nombre— y el contrato se queda con el porcentaje que ese empleado tenga guardado, sin mostrarlo ni dejarlo cambiar.
// Estas pruebas fijan la AUSENCIA del campo: es lo que una comodidad posterior pondría de vuelta sin que nada falle.

test('§12b: la plantilla no tiene el campo de porcentaje de comisión ni el texto libre de «quién lo rentó»', () => {
  const html = plantilla();
  assert.equal(html.includes('sc-porcentaje-comision'), false, 'ni el id');
  assert.doesNotMatch(html, /[Pp]orcentaje de comisi[oó]n/, 'ni la etiqueta');
  assert.doesNotMatch(html, /[Cc]omisi[oó]n/, 'ninguna palabra de comisión en la pantalla del mostrador');
  assert.equal(html.includes('sc-rentado-por'), false, 'el nombre ya no se escribe a mano: se escoge');
  // En su lugar: la caja de búsqueda del empleado y el recuadro del escogido, sin botón de alta.
  for (const id of ['sc-empleado-buscar', 'sc-empleado-resultados', 'sc-empleado-elegido', 'sc-empleado-cambiar', 'sc-empleado-aviso', 'sc-empleado-reintentar']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.equal(html.includes('sc-empleado-nuevo'), false, 'dar de alta a un empleado fija su porcentaje: solo el dueño, con su contraseña');
});

test('§12b: el código de la pantalla no lee ningún campo de porcentaje, ni los ajustes, ni tiene un 5 % por defecto', () => {
  const fuente = readFileSync(new URL('../js/pantallas/sacarCarro.js', import.meta.url), 'utf8');
  const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(sinComentarios.includes('porcentaje-comision'), false);
  assert.equal(sinComentarios.includes('sc-rentado-por'), false);
  assert.equal(sinComentarios.includes('PORCENTAJE_COMISION_DEFECTO'), false);
  assert.equal(/ajustes\.porcentajeComision/.test(sinComentarios), false, 'los ajustes ya no son una segunda fuente del porcentaje');
  assert.equal(/comisionTocada/.test(sinComentarios), false);
});

test('§12b: el campo sale aunque lo teclee alguien: lo que el formulario lleva al contrato sale del empleado, nunca de un campo', () => {
  // Un valor tecleado en los ids de antes no cambia nada: ni se lee.
  const { el, pedidos } = camposDeMentira(formularioDeCarroAjeno({ 'sc-porcentaje-comision': '50', 'sc-rentado-por': 'Pedro' }));
  const datos = leerFormularioDe(lectorDeCampos(el), {
    contratoId: 'c1', cliente: clienteJuan(), carro: null, duenoEscogido: null, empleadoEscogido: EMPLEADOS.ana, tarjetas: [],
  }, 12);
  assert.equal(pedidos.has('sc-porcentaje-comision'), false);
  assert.equal(pedidos.has('sc-rentado-por'), false);
  assert.equal(datos.porcentajeComision, 5);
  assert.equal(datos.rentadoPor, 'Ana López');
});

test('§12b: lo que se ve del empleado en el mostrador es su código y su nombre, nunca su porcentaje', () => {
  const e = { id: 'e9', codigo: '9', nombre: 'Rosa Tum', porcentajeComision: 7.77 };
  for (const html of [filaEmpleado(e), textoDelEmpleadoEscogido(e)]) {
    assert.doesNotMatch(html, /7\.77|7,77|%|[Cc]omisi/, html);
    assert.match(html, /Rosa Tum/);
  }
  assert.match(filaEmpleado(e), /Código 9/);
  assert.equal(textoDelEmpleadoEscogido(e), '9 · Rosa Tum');
  assert.match(filaEmpleado({ ...e, nombre: '<b>x</b>' }), /&lt;b&gt;/, 'el nombre se escapa como todo texto libre');
});

test('cargarAjustes ya no trae un porcentaje de comisión por defecto: cada empleado tiene el suyo', async () => {
  const { cargarAjustes } = await import('../js/datos.js');
  const ajustes = await cargarAjustes(); // sin Firebase en Node: son los valores por defecto
  assert.equal('porcentajeComision' in ajustes, false);
  assert.equal(ajustes.porcentajeTarjeta, 12);
});

// ---------- El contrato sale con lo del empleado escogido (y el 0 de Wilder) ----------

test('escoger a Ana: el contrato guarda empleadoId, su nombre de ese día y su 5 %', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: EMPLEADOS.ana });
  assert.equal(guardado.empleadoId, 'e1');
  assert.equal(guardado.rentadoPor, 'Ana López');
  assert.strictEqual(guardado.porcentajeComision, 5);
});

test('escoger a Wilder: el contrato guarda su 0 % como 0 — ni el 5 % de antes ni null', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: EMPLEADOS.wilder });
  assert.equal(guardado.empleadoId, 'e6');
  assert.equal(guardado.rentadoPor, 'Wilder');
  assert.strictEqual(guardado.porcentajeComision, 0);
});

test('el porcentaje sellado es el de HOY del empleado: subirlo después no cambia el contrato ya guardado', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: { ...EMPLEADOS.ana, porcentajeComision: 5 } });
  const despues = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: { ...EMPLEADOS.ana, porcentajeComision: 10 } }).guardado;
  assert.equal(guardado.porcentajeComision, 5);
  assert.equal(despues.porcentajeComision, 10);
});

test('sin empleado el formulario no inventa nada: id null, nombre vacío, código null y porcentaje null', () => {
  const { datos } = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: null });
  assert.equal(datos.empleadoId, null);
  assert.equal(datos.rentadoPor, '');
  assert.strictEqual(datos.empleadoCodigo, null);
  assert.equal(datos.porcentajeComision, null);
});

// ---------------------------------------------------------------------------
// El CÓDIGO del empleado se sella en el contrato (la casilla del papel es «PREPARADO POR (CODIGO)»)
// ---------------------------------------------------------------------------

test('escoger a Wilder: el contrato guarda su código 6 en `empleadoCodigo`, y `rentadoPor` se queda con el nombre', () => {
  const { guardado } = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: EMPLEADOS.wilder });
  assert.strictEqual(guardado.empleadoCodigo, '6');
  assert.equal(guardado.rentadoPor, 'Wilder', 'el nombre es lo que se lee en pantalla');
  assert.equal(guardado.empleadoId, 'e6');
});

test('construirContrato guarda el código tal como llega, recortado, y null si no llega ninguno', () => {
  assert.strictEqual(construirContrato({ ...datosBase(), empleadoCodigo: ' 6 ' }).empleadoCodigo, '6');
  for (const sin of ['', '  ', undefined, null]) {
    const c = construirContrato({ ...datosBase(), empleadoCodigo: sin });
    assert.strictEqual(c.empleadoCodigo, null, JSON.stringify(sin));
    assert.equal('empleadoCodigo' in c, true, 'null y no ausente, como empleadoId');
  }
});

test('EL CÓDIGO QUE SE SELLÓ SE QUEDA: si después le cambian el código al empleado, el contrato viejo conserva el que tenía', () => {
  const antes = { ...EMPLEADOS.wilder, codigo: '6' };
  const viejo = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: antes }).guardado;
  // El dueño le cambia el código a Wilder de 6 a 9 en su ficha.
  const despues = { ...antes, codigo: '9' };
  const nuevo = contratoDeLosCampos(formularioDeCarroAjeno(), { empleadoEscogido: despues }).guardado;
  assert.strictEqual(nuevo.empleadoCodigo, '9', 'el contrato de hoy lleva el código de hoy');
  assert.strictEqual(viejo.empleadoCodigo, '6', 'el de antes conserva el suyo: la reimpresión dice lo mismo que el papel original');
  // Y lo que se vuelve a guardar de ese contrato (cobrar, recibir, anular un pago) no lo toca.
  const reguardado = contratoParaGuardar({ ...viejo, pagos: [...viejo.pagos] }, { id: viejo.id, numero: viejo.numero, ahora: 1790000000900 });
  assert.strictEqual(reguardado.empleadoCodigo, '6');
});

test('un contrato de ANTES (sin la llave) no se lee como uno con código: no se le inventa ninguno, ni vacío ni buscado en la lista de hoy', () => {
  const viejo = contratoGuardadoConHoraTardiaAlSalir();
  assert.equal('empleadoCodigo' in viejo, false);
  const reguardado = contratoParaGuardar(viejo, { id: 'c-viejo', numero: 1, ahora: 1790000000900 });
  assert.equal('empleadoCodigo' in reguardado, false, 'guardarlo otra vez no le escribe un código');
});

// ---------- No se guarda sin empleado, y cada razón dice lo suyo ----------

const lista = (extra = {}) => ({ leida: true, fallo: false, cantidad: 2, ...extra });

test('motivoParaNoGuardar: sin escoger a nadie, «Falta quién lo rentó» (la lista está bien)', () => {
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), empleado: null, listaDeEmpleados: lista() }), 'Falta quién lo rentó.');
});

test('motivoParaNoGuardar: la lista de empleados todavía en camino se dice así, no como si faltara escoger', () => {
  const motivo = motivoParaNoGuardar({ ...salidaLista(), empleado: null, listaDeEmpleados: lista({ leida: false, cantidad: 0 }) });
  assert.match(motivo, /Todavía se está leyendo la lista de empleados/);
});

test('motivoParaNoGuardar: una lista que NO se pudo leer no se dice «no hay empleados»: se manda a revisar la conexión', () => {
  const motivo = motivoParaNoGuardar({ ...salidaLista(), empleado: null, listaDeEmpleados: lista({ fallo: true, cantidad: 0 }) });
  assert.match(motivo, /No se pudo leer la lista de empleados/);
  assert.match(motivo, /conexión/);
  assert.doesNotMatch(motivo, /Todavía no hay empleados/);
});

test('motivoParaNoGuardar: sin empleados registrados, dice que el dueño los da de alta (y dónde)', () => {
  const motivo = motivoParaNoGuardar({ ...salidaLista(), empleado: null, listaDeEmpleados: lista({ cantidad: 0 }) });
  assert.match(motivo, /Todavía no hay empleados registrados/);
  assert.match(motivo, /dueño/);
});

test('motivoParaNoGuardar: un empleado escogido que no tiene porcentaje legible NO deja guardar, ni con 5 % ni con 0 %', () => {
  for (const malo of [undefined, '', 'cinco', null]) {
    const motivo = motivoParaNoGuardar({ ...salidaLista(), empleado: { ...EMPLEADOS.ana, porcentajeComision: malo } });
    assert.match(motivo, /A Ana López le falta el porcentaje de comisión/, JSON.stringify(malo));
  }
});

test('motivoParaNoGuardar: Wilder, con su 0 %, SÍ se puede guardar: un cero no es un porcentaje que falta', () => {
  assert.equal(motivoParaNoGuardar({ ...salidaLista(), empleado: EMPLEADOS.wilder }), null);
});

test('la pantalla le pasa a motivoParaNoGuardar el empleado y el estado de la lista, y al formulario el empleado escogido', () => {
  const fuente = readFileSync(new URL('../js/pantallas/sacarCarro.js', import.meta.url), 'utf8');
  assert.match(fuente, /empleado: empleadoSeleccionado,\s*listaDeEmpleados: estadoDeLaListaDeEmpleados\(\)/);
  assert.match(fuente, /empleadoEscogido: empleadoSeleccionado/);
  // La lista de empleados es de CADA apertura (el porcentaje sellado tiene que ser el de ahora), no una por sesión.
  assert.match(fuente, /const listaDeEmpleados = crearListaDeSesion\(/);
  assert.equal(/^const listaDeEmpleados/m.test(fuente), false, 'no vive en el módulo');
});

// ---------- Buscar al empleado: por código o por nombre ----------

const ACTIVOS = [EMPLEADOS.luis, EMPLEADOS.ana, EMPLEADOS.wilder];

test('buscador de empleados: «6» da a Wilder primero; «wilder» lo da por nombre; ni uno ni otro piden un dueño', () => {
  const porCodigo = vistaDeBuscador({ tipo: 'empleados', items: ACTIVOS, fallo: false, leida: true, consulta: '6' });
  assert.equal(porCodigo.filas[0].id, 'e6');
  const porNombre = vistaDeBuscador({ tipo: 'empleados', items: ACTIVOS, fallo: false, leida: true, consulta: 'WILDER' });
  assert.deepEqual(porNombre.filas.map((e) => e.id), ['e6']);
});

test('buscador de empleados: sin coincidencias manda al dueño, no a «darlo de alta abajo» (aquí no hay alta)', () => {
  const v = vistaDeBuscador({ tipo: 'empleados', items: ACTIVOS, fallo: false, leida: true, consulta: 'zzz' });
  assert.match(v.mensaje, /el dueño lo da de alta/);
  assert.doesNotMatch(v.mensaje, /abajo/);
});

test('buscador de empleados: una lectura fallida nunca es «Sin resultados», y se puede reintentar', () => {
  const v = vistaDeBuscador({ tipo: 'empleados', items: [], fallo: true, leida: true, consulta: 'wilder' });
  assert.doesNotMatch(v.mensaje, /Sin resultados/);
  assert.match(v.mensaje, /No se pudo leer la lista de empleados/);
  assert.match(v.aviso, /No se pudo leer la lista de empleados/);
  assert.doesNotMatch(v.aviso, /dar de alta|darlo de alta/, 'no empuja a dar de alta a quien quizá ya existe');
  assert.equal(v.reintentar, true);
});

test('Enter en la caja de empleados: escoge al del código exacto, o al único que quedó; con varios no adivina', () => {
  assert.equal(empleadoParaEnter([EMPLEADOS.wilder, EMPLEADOS.luis], '6').id, 'e6', 'el código exacto aunque haya más');
  assert.equal(empleadoParaEnter([EMPLEADOS.ana], 'ana').id, 'e1', 'el único');
  assert.equal(empleadoParaEnter([EMPLEADOS.ana, EMPLEADOS.luis], 'l'), null, 'con varios y ninguno exacto no escoge');
  assert.equal(empleadoParaEnter([], '6'), null);
  assert.equal(empleadoParaEnter([EMPLEADOS.ana], ''), null, 'sin nada escrito, Enter no escoge a nadie');
});

test('cargarEmpleadosActivos: los dados de baja no salen; una lectura fallida es fallo con datos null, nunca «no hay empleados»', async () => {
  const baja = { ...EMPLEADOS.luis, activo: false };
  const r = await cargarEmpleadosActivos(undefined, { leer: async () => ({ datos: [EMPLEADOS.ana, baja, { id: 'x', nombre: 'Viejo' }], fallo: false }) });
  assert.deepEqual(r.datos.map((e) => e.id), ['e1', 'x'], 'sin la llave `activo` sí trabaja aquí');
  assert.equal(r.fallo, false);
  assert.deepEqual(await cargarEmpleadosActivos(undefined, { leer: async () => ({ datos: null, fallo: true }) }), { datos: null, fallo: true });
  assert.deepEqual(await cargarEmpleadosActivos(undefined, { leer: async () => ({ datos: [], fallo: false }) }), { datos: [], fallo: false });
});

// ---------------------------------------------------------------------------
// ADR-001, aclaración del 16 de octubre de 2026: el número completo y el CBC pasan de «Sacar carro» a «Imprimir contrato»
// SIN guardarse. Aquí: qué se lee de las cajas, qué se lleva, a dónde se va, y que no toque nada de lo que se guarda.
// (La vida del dato en memoria está en traspaso-de-tarjetas.test.mjs; la hoja con las cajas ya llenas, en contrato-impreso.test.mjs.)
// ---------------------------------------------------------------------------

/** Las cajas de las tarjetas de «Sacar carro» con valores de mentira, leídas con el mismo lector que la pantalla. */
function lectorDeTarjetas({ t1 = {}, t2 = null } = {}) {
  const valores = {};
  const poner = (n, t) => {
    const nombres = { numero: `sc-t${n}-numero`, cbc: `sc-t${n}-cbc`, vencimiento: `sc-t${n}-vencimiento`, banco: `sc-t${n}-banco`, autorizacion: `sc-t${n}-autorizacion`, monto: `sc-t${n}-monto` };
    for (const [k, id] of Object.entries(nombres)) valores[id] = t[k] ?? '';
  };
  poner(1, t1);
  poner(2, t2 ?? {});
  return lectorDeCampos((id) => (id === 'sc-t2-agregar' ? { checked: t2 !== null } : { value: valores[id] }));
}
const T1 = { numero: '4111 1111 1111 3343', cbc: '827', vencimiento: '08/28', banco: 'BAC', autorizacion: 'A1', monto: '5000' };
const T2 = { numero: '5500 0000 0000 0004', cbc: '9013', vencimiento: '01/29', banco: 'Banrural', autorizacion: 'B2', monto: '3000' };

test('lo que se GUARDA de las tarjetas son los últimos 4 y nada más: ni el número completo ni el CBC salen de leerTarjetasDe ni del contrato', () => {
  const lector = lectorDeTarjetas({ t1: T1, t2: T2 });
  const leidas = leerTarjetasDe(lector);
  assert.deepEqual(leidas.map((t) => t.ultimos4), ['3343', '0004']);
  const contrato = construirContrato({ ...datosBase(), tarjetas: leidas });
  const texto = JSON.stringify([leidas, contrato]);
  for (const secreto of ['4111', '5500', '827', '9013', '1111 1111', '0000 0000']) {
    assert.equal(texto.includes(secreto), false, `«${secreto}» no está en lo que se guarda`);
  }
  assert.deepEqual(Object.keys(contrato.tarjetas[0]).sort(), ['autorizacion', 'banco', 'montoAutorizado', 'ultimos4', 'vencimiento']);
});

test('leerTarjetasEscritasDe lee el número completo y el CBC de la caja que es, tarjeta por tarjeta, y la segunda solo si se marcó', () => {
  assert.deepEqual(leerTarjetasEscritasDe(lectorDeTarjetas({ t1: T1, t2: T2 })), [
    { numero: T1.numero, cbc: T1.cbc }, { numero: T2.numero, cbc: T2.cbc },
  ]);
  const sola = leerTarjetasEscritasDe(lectorDeTarjetas({ t1: T1 }));
  assert.deepEqual(sola, [{ numero: T1.numero, cbc: T1.cbc }], 'sin marcar la segunda, aunque sus cajas tuvieran algo, no se lee');
  assert.deepEqual(leerTarjetasEscritasDe(lectorDeTarjetas()), [{ numero: '', cbc: '' }]);
});

test('tarjetasParaImprimir lleva una por cada tarjeta que SÍ queda en el contrato, en su orden, con el mismo filtro que construirContrato', () => {
  const casos = {
    'solo la 1': { t1: T1 },
    'las dos': { t1: T1, t2: T2 },
    'la 1 vacía y la 2 con datos (el contrato guarda UNA: la 2)': { t1: {}, t2: T2 },
    'la 1 con datos y la 2 marcada pero vacía': { t1: T1, t2: {} },
    'ninguna (una renta en efectivo)': {},
    'la 1 con solo el CBC (no queda en el contrato) y la 2 con datos': { t1: { cbc: '555' }, t2: T2 },
  };
  for (const [nombre, f] of Object.entries(casos)) {
    const lector = lectorDeTarjetas(f);
    const leidas = leerTarjetasDe(lector);
    const llevadas = tarjetasParaImprimir(leidas, leerTarjetasEscritasDe(lector));
    const contrato = construirContrato({ ...datosBase(), tarjetas: leidas });
    assert.equal(llevadas.length, contrato.tarjetas.length, `${nombre}: tantas como el contrato`);
    llevadas.forEach((t, i) => {
      assert.equal(ultimos4Digitos(t.numero), contrato.tarjetas[i].ultimos4, `${nombre}: la tarjeta ${i + 1} es la del contrato`);
    });
  }
  const sinNumero = tarjetasParaImprimir(leerTarjetasDe(lectorDeTarjetas({ t1: { cbc: '555' }, t2: T2 })), leerTarjetasEscritasDe(lectorDeTarjetas({ t1: { cbc: '555' }, t2: T2 })));
  assert.equal(JSON.stringify(sinNumero).includes('555'), false, 'un CBC suelto, de una tarjeta que no llegó al contrato, no se lleva');
  assert.deepEqual(tarjetasParaImprimir(undefined, undefined), []);
  assert.deepEqual(tarjetasParaImprimir([{ ultimos4: '3343' }], undefined), [{ numero: '', cbc: '' }]);
});

test('destinoDespuesDeGuardar: guardar una salida SIEMPRE lleva a imprimir ESE contrato, haya tarjeta, solo CBC o ninguna (decisión del dueño, 16 de octubre de 2026)', () => {
  const con = [{ numero: T1.numero, cbc: '' }];
  assert.deepEqual(destinoDespuesDeGuardar({ contratoId: 'c9', tarjetas: con, sigueAqui: true }), { ruta: '#/imprimir/c9', llevaTarjetas: true });
  assert.deepEqual(destinoDespuesDeGuardar({ contratoId: 'c9', tarjetas: [{ numero: '', cbc: '827' }], sigueAqui: true }), { ruta: '#/imprimir/c9', llevaTarjetas: true }, 'solo el CBC también cuenta');
  // la renta en efectivo (o sin nada tecleado en las cajas): ANTES iba a la flota; ahora va a imprimir, pero NO lleva tarjetas
  for (const tarjetas of [[], undefined, [{ numero: '', cbc: '' }], [{ numero: '', cbc: '' }, { numero: '', cbc: '' }]]) {
    assert.deepEqual(destinoDespuesDeGuardar({ contratoId: 'c9', tarjetas, sigueAqui: true }), { ruta: '#/imprimir/c9', llevaTarjetas: false }, JSON.stringify(tarjetas));
  }
});

test('destinoDespuesDeGuardar: si la pantalla ya no está a la vista, o no hay id de contrato, no se lleva a imprimir ni se lleva tarjeta (la flota de siempre)', () => {
  const con = [{ numero: T1.numero, cbc: '' }];
  assert.deepEqual(destinoDespuesDeGuardar({ contratoId: 'c9', tarjetas: con, sigueAqui: false }), { ruta: '#/flota', llevaTarjetas: false });
  assert.deepEqual(destinoDespuesDeGuardar({ contratoId: 'c9', tarjetas: [], sigueAqui: false }), { ruta: '#/flota', llevaTarjetas: false }, 'sin tarjeta tampoco: la guarda es de la pantalla, no de la tarjeta');
  assert.deepEqual(destinoDespuesDeGuardar({ contratoId: 'c9', tarjetas: con, sigueAqui: undefined }), { ruta: '#/flota', llevaTarjetas: false });
  for (const contratoId of ['', null, undefined]) {
    assert.deepEqual(destinoDespuesDeGuardar({ contratoId, tarjetas: con, sigueAqui: true }), { ruta: '#/flota', llevaTarjetas: false }, `id ${JSON.stringify(contratoId)}`);
    assert.deepEqual(destinoDespuesDeGuardar({ contratoId, tarjetas: [], sigueAqui: true }), { ruta: '#/flota', llevaTarjetas: false }, `id ${JSON.stringify(contratoId)} sin tarjeta`);
  }
});

test('«a dónde voy» y «hay tarjeta que llevar» son preguntas distintas: a imprimir SIN tarjeta no deja NADA en el traspaso (lo que el traspaso recibe no sale de la ruta)', () => {
  const llamadas = [];
  const dejar = (id, tarjetas) => llamadas.push({ id, tarjetas });
  // el mostrador abrió las cajas y las dejó vacías: la lista trae renglones, pero ninguno con número ni CBC
  const vacias = [{ numero: '', cbc: '' }];
  const ruta = irDespuesDeGuardar({ contratoId: 'c5', tarjetas: vacias, sigueAqui: true }, { dejar, ir: () => {} });
  assert.equal(ruta, '#/imprimir/c5');
  assert.deepEqual(llamadas, [{ id: 'c5', tarjetas: [] }], 'va a imprimir y deja NADA (que además borra lo de la renta anterior)');
  // y con tarjeta sí se deja, tal cual
  irDespuesDeGuardar({ contratoId: 'c6', tarjetas: [{ numero: T1.numero, cbc: T1.cbc }], sigueAqui: true }, { dejar, ir: () => {} });
  assert.deepEqual(llamadas[1], { id: 'c6', tarjetas: [{ numero: T1.numero, cbc: T1.cbc }] });
  // y con la pantalla ya fuera de vista no se deja nada aunque haya tarjeta tecleada
  irDespuesDeGuardar({ contratoId: 'c7', tarjetas: [{ numero: T1.numero, cbc: T1.cbc }], sigueAqui: false }, { dejar, ir: () => {} });
  assert.deepEqual(llamadas[2], { id: 'c7', tarjetas: [] });
});

/** «Guardar» con una navegación de mentira: al ir a imprimir, la pantalla de imprimir (aquí, tomarTraspaso) toma lo que haya. */
function guardarYNavegar(contratoId, tarjetas, sigueAqui = true) {
  const visto = { ruta: null, alLlegar: null };
  irDespuesDeGuardar({ contratoId, tarjetas, sigueAqui }, {
    ir: (ruta) => {
      visto.ruta = ruta;
      const m = /^#\/imprimir\/(.+)$/.exec(ruta);
      if (m) visto.alLlegar = tomarTraspaso(m[1]);
    },
  });
  return visto;
}

test('irDespuesDeGuardar: primero se deja y después se va, así que la pantalla de imprimir recibe las dos tarjetas de ESE contrato', () => {
  olvidarTraspaso();
  const llevadas = [{ numero: T1.numero, cbc: T1.cbc }, { numero: T2.numero, cbc: T2.cbc }];
  const visto = guardarYNavegar('c1', llevadas);
  assert.equal(visto.ruta, '#/imprimir/c1');
  assert.deepEqual(visto.alLlegar, llevadas);
  assert.deepEqual(tomarTraspaso('c1'), [], 'y ya no queda nada para quien llegue después');
});

test('EL CASO FEO: sacar un carro con tarjeta y luego otro sin ella (o con otra) — el segundo llega a imprimir SU contrato y no trae NADA del primero', () => {
  olvidarTraspaso();
  // el primero no llegó a imprimirse (la persona se fue a otra pantalla, o el salto no se completó): se simula dejando sin navegar
  irDespuesDeGuardar({ contratoId: 'c1', tarjetas: [{ numero: T1.numero, cbc: T1.cbc }], sigueAqui: true }, { ir: () => {} });
  // el segundo es en efectivo: ahora TAMBIÉN va a imprimir (su contrato), y llega con las cajas vacías: lo del primero se borró
  const sinTarjeta = guardarYNavegar('c2', []);
  assert.equal(sinTarjeta.ruta, '#/imprimir/c2');
  assert.deepEqual(sinTarjeta.alLlegar, [], 'la hoja de la renta en efectivo no trae ninguna tarjeta, y menos la de otro cliente');
  assert.deepEqual(tomarTraspaso('c1'), [], 'lo del primero ya no está');
  assert.deepEqual(tomarTraspaso('c2'), []);
  // lo mismo si el segundo, en efectivo, llega con las cajas abiertas pero vacías
  irDespuesDeGuardar({ contratoId: 'c1b', tarjetas: [{ numero: T1.numero, cbc: T1.cbc }], sigueAqui: true }, { ir: () => {} });
  const cajasVacias = guardarYNavegar('c2b', [{ numero: '', cbc: '' }]);
  assert.equal(cajasVacias.ruta, '#/imprimir/c2b');
  assert.deepEqual(cajasVacias.alLlegar, []);
  assert.deepEqual(tomarTraspaso('c1b'), []);
  // y con otra tarjeta: la pantalla de imprimir del segundo recibe SOLO lo del segundo
  irDespuesDeGuardar({ contratoId: 'c3', tarjetas: [{ numero: T1.numero, cbc: T1.cbc }], sigueAqui: true }, { ir: () => {} });
  const conOtra = guardarYNavegar('c4', [{ numero: T2.numero, cbc: T2.cbc }]);
  assert.deepEqual(conOtra.alLlegar, [{ numero: T2.numero, cbc: T2.cbc }]);
  assert.equal(JSON.stringify(conOtra.alLlegar).includes('3343'), false);
  assert.equal(JSON.stringify(conOtra.alLlegar).includes('827'), false);
  assert.deepEqual(tomarTraspaso('c3'), []);
});

test('si la pantalla ya no está a la vista al terminar de guardar, no se deja nada y se va a la flota como antes', () => {
  olvidarTraspaso();
  const visto = guardarYNavegar('c1', [{ numero: T1.numero, cbc: T1.cbc }], false);
  assert.equal(visto.ruta, '#/flota');
  assert.deepEqual(tomarTraspaso('c1'), []);
  // sin tarjeta tampoco se le lleva a imprimir: lo que manda es que la pantalla siga a la vista
  const sinTarjeta = guardarYNavegar('c2', [], false);
  assert.equal(sinTarjeta.ruta, '#/flota');
});

test('ADR-001 en el código de «Sacar carro»: las cajas del CBC se leen en UN lugar, y el número completo nunca llega a construirContrato', () => {
  const fuente = readFileSync(new URL('../js/pantallas/sacarCarro.js', import.meta.url), 'utf8');
  const codigo = fuente.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/**')).join('\n');
  for (const n of [1, 2]) {
    assert.equal((codigo.match(new RegExp(`'sc-t${n}-cbc'`, 'g')) ?? []).length, 2, `la caja del CBC de la tarjeta ${n}: una vez dibujada y una vez leída (en leerTarjetasEscritasDe)`);
  }
  const inicioLectura = codigo.indexOf('export function leerTarjetasEscritasDe');
  assert.ok(inicioLectura > 0);
  const cbcLeido = [...codigo.matchAll(/val\('sc-t[12]-cbc'\)/g)].map((m) => m.index);
  assert.equal(cbcLeido.length, 2);
  assert.ok(cbcLeido.every((i) => i > inicioLectura && i < inicioLectura + 500), 'y las dos lecturas están dentro de leerTarjetasEscritasDe');
  // construirContrato no sabe de ninguna caja ni de CBC
  const cuerpo = codigo.slice(codigo.indexOf('export function construirContrato'), codigo.indexOf('export function duenoDelContrato'));
  assert.ok(cuerpo.length > 500);
  assert.equal(/cbc|sc-t\d|numeroCompleto/i.test(cuerpo), false);
  // lo leído solo entra al traspaso: se lee una vez, antes de esperar a la nube, y se entrega después de guardar
  assert.equal((codigo.match(/leerTarjetasEscritas\(\)/g) ?? []).length, 1);
  const iLee = codigo.indexOf('tarjetasParaImprimir(leerTarjetas(), leerTarjetasEscritas())');
  // Los dos son aparatos inyectados desde el 26 de noviembre de 2026; sus valores de siempre son
  // `guardarContrato` e `irDespuesDeGuardar`.
  const iGuarda = codigo.indexOf('await guardarElContrato(contrato');
  const iVa = codigo.lastIndexOf('irAlImprimir({');
  assert.ok(iLee > 0 && iLee < iGuarda && iGuarda < iVa, 'se lee, se guarda, se va');
  assert.ok(codigo.includes('sigueAqui: sigoVigente()'), 'solo se lleva a imprimir si la pantalla sigue a la vista');
  assert.equal(/localStorage|sessionStorage|indexedDB|console\.|history\./.test(codigo), false, 'esta pantalla no escribe en ningún almacén ni en la consola');
  assert.equal((codigo.match(/location\.hash\s*=/g) ?? []).length, 1, 'una sola salida de la pantalla al guardar: la de irDespuesDeGuardar');
});

// ---------------------------------------------------------------------------
// El vencimiento de la tarjeta (23 de noviembre de 2026)
// ---------------------------------------------------------------------------

test('lo que se GUARDA del vencimiento es «MM/AA», no lo que se haya tecleado', () => {
  const leidas = leerTarjetasDe(lectorDeTarjetas({ t1: { ...T1, vencimiento: '0430' }, t2: { ...T2, vencimiento: '4/2031' } }));
  assert.equal(leidas[0].vencimiento, '04/30', 'se lee al GUARDAR, no solo al salir del campo');
  assert.equal(leidas[1].vencimiento, '04/31');
});

test('un vencimiento que no se entiende se guarda VACÍO: al contrato no llega una fecha falsa', () => {
  for (const malo of ['abril 30', '13/30', '04/', 'xx']) {
    const leidas = leerTarjetasDe(lectorDeTarjetas({ t1: { ...T1, vencimiento: malo } }));
    assert.equal(leidas[0].vencimiento, '', malo);
  }
  // Y lo demás de la tarjeta se guarda igual: un vencimiento malo no se lleva la tarjeta entera.
  const leidas = leerTarjetasDe(lectorDeTarjetas({ t1: { ...T1, vencimiento: 'abril 30' } }));
  assert.equal(leidas[0].ultimos4, '3343');
  assert.equal(leidas[0].banco, 'BAC');
});

test('vencimientoParaElCampo: lo que se entiende se acomoda; lo que no, se le deja tal cual CON el aviso', () => {
  assert.deepEqual(vencimientoParaElCampo('0430'), { valor: '04/30', aviso: '' });
  assert.deepEqual(vencimientoParaElCampo('  4/2030 '), { valor: '04/30', aviso: '' });
  // Borrarle lo que escribió le escondería el error: lo ve, con el aviso debajo, y lo corrige.
  assert.deepEqual(vencimientoParaElCampo('abril 30'), { valor: 'abril 30', aviso: AVISO_DE_VENCIMIENTO });
  assert.deepEqual(vencimientoParaElCampo('13/30'), { valor: '13/30', aviso: AVISO_DE_VENCIMIENTO });
});

test('vencimientoParaElCampo: un campo vacío NO es un error — no toda tarjeta se anota con su vencimiento', () => {
  for (const vacio of ['', '   ', null, undefined]) {
    assert.deepEqual(vencimientoParaElCampo(vacio), { valor: '', aviso: '' }, JSON.stringify(vacio));
  }
});

// ---------------------------------------------------------------------------------------------------
// Empezar un contrato SIN pasar antes por un carro de la flota
// ---------------------------------------------------------------------------------------------------
// Él lo pidió el 26 de noviembre de 2026: la única puerta era «Sacar carro» en un cuadro de la flota, así
// que para rentar un carro subarrendado había que escoger primero un carro propio que no era el que iba a
// salir. Ahora «Nuevo contrato» (#/sacar) abre esta pantalla con el carro todavía por escoger.

const paraGuardar = (cambios = {}) => ({
  hayCliente: true, ajeno: false, hayCarroPropio: false, fechaSalida: '2026-11-26', dias: 3, precioDia: 350, ...cambios,
});

test('motivoParaNoGuardar: entrando SIN carro, se le dice que escoja aquí — no que vuelva a la flota', () => {
  // Mandarlo «de vuelta a la flota» a alguien que entró por «Nuevo contrato» es mandarlo a dar una vuelta
  // de balde: nunca estuvo en un carro, tiene que escoger en esta misma pantalla.
  const m = motivoParaNoGuardar(paraGuardar({ seEntroSinCarro: true }));
  assert.match(m, /Escoge un carro de la flota, o marca «Carro ajeno»/);
  assert.doesNotMatch(m, /Vuelve a la flota/);
});

test('motivoParaNoGuardar: entrando POR un carro que ya no está, se sigue diciendo lo de antes', () => {
  const m = motivoParaNoGuardar(paraGuardar({ seEntroSinCarro: false }));
  assert.match(m, /Este carro ya no está disponible/);
});

test('motivoParaNoGuardar: con la flota caída manda el fallo de lectura, haya entrado como haya entrado', () => {
  // Sin poder leer la flota no se sabe si el carro está libre: eso pesa más que el consejo de escoger, y
  // decirle «escoge un carro» cuando la lista está vacía POR UN FALLO sería ofrecerle una lista que no es.
  for (const sinCarro of [true, false]) {
    const m = motivoParaNoGuardar(paraGuardar({ seEntroSinCarro: sinCarro, falloFlota: true }));
    assert.match(m, /No se pudo leer la flota/, `entrando ${sinCarro ? 'sin' : 'con'} carro`);
  }
});

test('motivoParaNoGuardar: con «carro ajeno» marcado, entrar sin carro no estorba', () => {
  // Es justo el caso que él pidió: un subarrendado no es de la flota, así que no tener carro propio no es
  // un problema. Lo que falta pedirle son las placas.
  const m = motivoParaNoGuardar(paraGuardar({ seEntroSinCarro: true, ajeno: true, placasAjeno: '' }));
  assert.match(m, /placas del carro ajeno/);
  // Con las placas puestas ya no se le pide nada del carro. Lo que siga faltando es de otra parte del
  // formulario (aquí, el empleado y su porcentaje): esta prueba es del carro, y no se mete en esa cadena.
  const conPlacas = motivoParaNoGuardar(paraGuardar({ seEntroSinCarro: true, ajeno: true, placasAjeno: 'P-555EEE' }));
  assert.doesNotMatch(conPlacas, /carro|placas|flota/i, `ya no pide nada del carro, pero dijo: ${conPlacas}`);
});

// ===================================================================================================
// LA PANTALLA DE SACAR CARRO, APRETADA
// ===================================================================================================
// Por qué. Hasta el 26 de noviembre de 2026 esta pantalla era la única del contrato sin probar por su
// CABLE: todo lo de arriba mide sus piezas por separado (qué contrato se arma, qué avisos salen, qué dice
// cada texto), pero nada apretaba un botón. Y aquí el cable es lo que decide **qué carro sale en el
// contrato** y **a quién se le entrega**. Un selector conectado al campo de al lado no lo atrapa ninguna
// prueba de las de arriba.
//
// Es el mismo instrumento que las pantallas de dinero: `pantallaDeMentira`, cuya regla es que solo
// encuentra lo que la pantalla dibujó de verdad.

const LECTURA_OK = (datos) => ({ datos, fallo: false });

/** Una lista de sesión de mentira, con la misma forma que `crearListaDeSesion`. */
function listaDeMentira(items = [], { fallo = false } = {}) {
  const altas = [];
  let alCambiar = null;
  let leida = false;
  return {
    estado: () => ({ items: [...items, ...altas], altas: [...altas], fallo, leida }),
    escuchar(fn) { alCambiar = fn; },
    registrarAlta(ficha) { altas.push(ficha); },
    olvidar() { leida = false; },
    async leer() { leida = true; if (alCambiar) alCambiar(); },
  };
}

const CARRO_PROPIO = {
  id: 'v1', codigo: 'A-07', placas: 'P-123ABC', tipo: 'Sedán', marca: 'Toyota', linea: 'Yaris', color: 'Blanco', modelo: '2021',
};
const OTRO_CARRO = {
  id: 'v2', codigo: 'A-08', placas: 'P-999ZZZ', tipo: 'Pickup', marca: 'Ford', linea: 'Ranger', color: 'Gris', modelo: '2022',
};

/**
 * Monta «Sacar carro» con todo de mentira menos ella misma, y devuelve con qué apretarla.
 * `ruta` es lo que vendría en la dirección: un id de carro, o '' para entrar por «Nuevo contrato».
 */
async function pantallaDeSacar({
  ruta = 'v1',
  flota = [CARRO_PROPIO, OTRO_CARRO],
  contratos = [],
  reservas = [],
  empleados = Object.values(EMPLEADOS).filter((e) => e.porcentajeComision > 0),
  clientes = CLIENTES_DE_LA_SESION,
  duenos = [],
  // La lectura de dueños caída: con ella no se da de alta a nadie, porque no se puede saber si ya existe.
  falloDuenos = false,
  guardarElContrato,
  acunarIdDeContrato,
  acunarNumeroDeContrato,
  guardarElCliente,
  guardarElDueno,
  // Con esto, la lectura de ajustes NO contesta hasta que la prueba la suelte: así se puede teclear
  // ANTES de que llegue, que es la carrera que el mecanismo de «ya lo tocó a mano» existe para ganar.
  ajustesQueTardan = false,
} = {}) {
  const p = pantallaDeMentira();
  const guardados = [];
  const dichos = [];
  const impresiones = [];
  const clientesGuardados = [];
  const duenosGuardados = [];
  let idsAcunados = 0;
  let idsDeCliente = 0;
  let idsDeDueno = 0;
  let numerosAcunados = 0;
  // La dirección tal como la arma la APLICACIÓN, no una inventada aquí. El arnés ponía siempre
  // `#/sacar/${ruta}`, que con `ruta` vacío da «#/sacar/» —con barra— y esa dirección no existe: entrar por
  // «Nuevo contrato» da «#/sacar» a secas. Esa barra de más tapó un fallo real durante dos días.
  // (27 de noviembre de 2026.)
  let rutaActual = ruta ? `#/sacar/${ruta}` : '#/sacar';
  let soltarAjustes = () => {};
  const ajustesRetenidos = new Promise((ok) => { soltarAjustes = () => ok({ porcentajeTarjeta: 9 }); });

  const dibujando = pintarSacarCarro(p.contenedor, ruta, {
    doc: p.documento,
    rutaDeAhora: () => rutaActual,
    ahora: () => HOY_DE_LA_PANTALLA,
    avisar: (texto, tipo) => dichos.push({ texto, tipo }),
    traerFlota: async (alLlegar) => { const r = LECTURA_OK(flota); alLlegar(r); return r; },
    traerContratos: async (alLlegar) => { const r = LECTURA_OK(contratos); alLlegar(r); return r; },
    traerReservas: async (alLlegar) => { const r = LECTURA_OK(reservas); alLlegar(r); return r; },
    traerAjustes: () => (ajustesQueTardan ? ajustesRetenidos : Promise.resolve({ porcentajeTarjeta: 9 })),
    traerEmpleados: async () => LECTURA_OK(empleados),
    listaClientes: listaDeMentira(clientes),
    listaDuenos: listaDeMentira(duenos, { fallo: falloDuenos }),
    guardarElContrato: guardarElContrato ?? (async (contrato, extra) => {
      guardados.push({ contrato, extra });
      return { ...contrato, numero: contrato.numero ?? 41 };
    }),
    guardarElCliente: guardarElCliente ?? (async (c) => { clientesGuardados.push(c); return c; }),
    guardarElDueno: guardarElDueno ?? (async (d) => { duenosGuardados.push(d); return d; }),
    acunarIdDeContrato: acunarIdDeContrato ?? (async () => `ct-${++idsAcunados}`),
    acunarIdDeCliente: async () => `k-${++idsDeCliente}`,
    acunarIdDeDuenoNuevo: async () => `d-${++idsDeDueno}`,
    acunarNumeroDeContrato: acunarNumeroDeContrato ?? (async () => ++numerosAcunados + 40),
    irAlImprimir: (args) => impresiones.push(args),
  });

  if (!ajustesQueTardan) await dibujando;

  return {
    ...p,
    /** Suelta la lectura de ajustes que estaba retenida, y espera a que la pantalla termine. */
    async lleganLosAjustes() { soltarAjustes(); await dibujando; },
    /**
     * Lo que la pantalla escribió DENTRO de una caja después de dibujar. Hace falta porque esta pantalla
     * no se redibuja entera: se dibuja una vez y después rellena cajas sueltas (`sc-carro-info`,
     * `sc-avisos`…). La pantalla de mentira modela el contenedor, así que lo que va dentro de un nodo se
     * lee del nodo. Si la caja no se dibujó, esto se cae en vez de devolver vacío.
     */
    dentroDe(selector) {
      const nodo = p.buscar(selector);
      if (!nodo) throw new Error(`No hay ninguna caja «${selector}» en lo que la pantalla dibujó`);
      return `${nodo.innerHTML ?? ''} ${nodo.textContent ?? ''}`;
    },
    guardados,
    dichos,
    impresiones,
    clientesGuardados,
    duenosGuardados,
    idsAcunados: () => idsAcunados,
    ruta: () => rutaActual,
    irseDeLaPantalla() { rutaActual = '#/flota'; },
  };
}

const HOY_DE_LA_PANTALLA = '2026-11-26';

test('sacar: el cableado mínimo — la pantalla se dibuja con el carro de la ruta, sin tocar la nube', async () => {
  const p = await pantallaDeSacar();
  assert.ok(p.hay('#sc-form'), 'el formulario se dibujó');
  assert.match(p.dentroDe('#sc-carro-info'), /P-123ABC/, 'y muestra el carro de la dirección, no otro');
  assert.doesNotMatch(p.dentroDe('#sc-carro-info'), /P-999ZZZ/, 'ni el otro carro de la flota');
});

test('sacar: entrando SIN carro, el selector ofrece la flota y NO se dibuja si el carro vino en la ruta', async () => {
  // La puerta nueva del 26 de noviembre de 2026 («Nuevo contrato», #/sacar sin carro). Que el selector no
  // aparezca cuando el carro vino en la dirección es lo que impide cambiarlo por accidente después de
  // haber apretado «Sacar carro» en un cuadro de la flota.
  const sinCarro = await pantallaDeSacar({ ruta: '' });
  assert.equal(sinCarro.buscar('#sc-carro-escoger-campo').hidden, false, 'se ofrece escoger');
  const opciones = sinCarro.buscar('#sc-carro-escoger').innerHTML;
  assert.match(opciones, /P-123ABC/);
  assert.match(opciones, /P-999ZZZ/, 'con los dos carros de la flota');

  const conCarro = await pantallaDeSacar({ ruta: 'v1' });
  assert.equal(conCarro.buscar('#sc-carro-escoger-campo').hidden, true, 'con el carro ya decidido no hay nada que escoger');
});

test('sacar: escoger un carro en el selector cambia EL CARRO DE LA FICHA, no solo el texto', async () => {
  // Es el cable más importante de esta pantalla. Si el selector no llegara a `carroPropio()`, la ficha
  // seguiría diciendo un carro y el contrato saldría con otro (o con ninguno).
  const p = await pantallaDeSacar({ ruta: '' });
  p.lanzar('change', '#sc-carro-escoger', { value: 'v2' });
  assert.match(p.dentroDe('#sc-carro-info'), /P-999ZZZ/, 'la ficha muestra el que escogió');
  assert.doesNotMatch(p.dentroDe('#sc-carro-info'), /P-123ABC/, 'y ya no el otro');
});

test('sacar: un carro FUERA DE SERVICIO no se ofrece en el selector', async () => {
  // Lo que está en el taller no se puede rentar. Ofrecerlo sería dejar que se arme un contrato que al
  // guardar se rechaza, o peor, que salga.
  const p = await pantallaDeSacar({
    ruta: '',
    flota: [CARRO_PROPIO, { ...OTRO_CARRO, fueraDeServicio: true, motivoFueraDeServicio: 'Taller' }],
  });
  const opciones = p.buscar('#sc-carro-escoger').innerHTML;
  assert.match(opciones, /P-123ABC/, 'el bueno sí');
  assert.doesNotMatch(opciones, /P-999ZZZ/, 'el del taller no');
});

test('sacar: marcar «Carro ajeno» esconde la flota y abre los campos del subarrendado', async () => {
  const p = await pantallaDeSacar({ ruta: '' });
  assert.equal(p.buscar('#sc-ajeno-campos').hidden, true, 'al abrir están cerrados');
  p.marcar('#sc-ajeno');
  assert.equal(p.buscar('#sc-ajeno-campos').hidden, false, 'se abren al marcar');
  assert.equal(p.buscar('#sc-carro-escoger-campo').hidden, true, 'y la flota no viene al caso');
});

test('sacar: los ajenos YA USADOS se ofrecen, y escoger uno rellena los campos', async () => {
  // Lo que él pidió: «que no me estorben con mi flotilla pero que se queden guardados para cualquier
  // ocasión». Salen de los contratos anteriores, no de una colección nueva.
  const antes = {
    id: 'c-viejo', fechaSalida: '2026-09-10', duenoId: 'd-beto',
    carroAjeno: { placas: 'P-555EEE', tipo: 'Pickup', marca: 'Mazda', color: 'Azul', modelo: '2019', dueno: 'Don Beto' },
  };
  const p = await pantallaDeSacar({ ruta: '', contratos: [antes] });
  p.marcar('#sc-ajeno');
  assert.equal(p.buscar('#sc-ajeno-usados-campo').hidden, false, 'se ofrece el que ya usó');
  assert.match(p.buscar('#sc-ajeno-usados').innerHTML, /P-555EEE/);

  // El valor de la opción es la PLACA desde el 27 de noviembre de 2026: con el número de orden, la opción
  // marcada pasaba a ser otro carro cuando llegaba un subarriendo más nuevo y la lista se rearmaba.
  p.lanzar('change', '#sc-ajeno-usados', { value: 'P-555EEE' });
  assert.equal(p.buscar('#sc-ajeno-placas').value, 'P-555EEE', 'rellena las placas');
  assert.equal(p.buscar('#sc-ajeno-marca').value, 'Mazda');
  assert.equal(p.buscar('#sc-ajeno-color').value, 'Azul');
  assert.equal(p.buscar('#sc-ajeno-modelo').value, '2019');
});

test('sacar: sin ningún ajeno anterior NO se ofrece una lista vacía', async () => {
  const p = await pantallaDeSacar({ ruta: '', contratos: [] });
  p.marcar('#sc-ajeno');
  assert.equal(p.buscar('#sc-ajeno-usados-campo').hidden, true, 'un selector vacío solo estorba');
});

/** Llena lo mínimo para poder guardar: cliente dado de alta aquí mismo, empleado, días y precio. */
async function listaParaGuardar(opciones = {}) {
  const p = await pantallaDeSacar(opciones);
  // El cliente: se da de alta en la pantalla, que al terminar lo deja escogido.
  p.clic('#sc-cliente-nuevo');
  for (const [id, valor] of [
    ['sc-nc-nombres', 'Juan'], ['sc-nc-apellidos', 'Pérez'],
    ['sc-nc-documento', '2345 67890 0101'], ['sc-nc-licencia', 'L-445566'], ['sc-nc-telefono', '5555-0000'],
  ]) p.buscar(`#${id}`).value = valor;
  p.clic('#sc-cliente-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  // El empleado: se escribe su código y Enter lo escoge (el mismo camino del mostrador).
  p.teclear('#sc-empleado-buscar', EMPLEADOS.ana.nombre);
  p.tecla('#sc-empleado-buscar', 'Enter');
  p.buscar('#sc-dias').value = '3';
  p.buscar('#sc-precio-dia').value = '350';
  return p;
}

test('sacar: el contrato que se guarda lleva EL CARRO que él escogió, no otro de la flota', async () => {
  // El cable más caro de todos: si el selector no llega hasta `construirContrato`, el cliente firma por un
  // carro y se lleva otro. Ninguna de las pruebas de arriba lo ve, porque todas le pasan el carro a mano.
  const p = await listaParaGuardar({ ruta: '' });
  p.lanzar('change', '#sc-carro-escoger', { value: 'v2' });
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1, `se guardó un contrato (dichos: ${JSON.stringify(p.dichos)})`);
  assert.equal(p.guardados[0].contrato.carroId, 'v2', 'el carro que escogió');
  assert.equal(p.guardados[0].contrato.carroPlacas, 'P-999ZZZ');
  assert.equal(p.guardados[0].contrato.ajeno, false);
});

test('sacar: con «Carro ajeno», el contrato NO lleva carroId y sí los datos del subarrendado', async () => {
  // Lo que él pidió: el subarrendado vive dentro del contrato y nunca entra a la flota. `carroId` en null
  // es lo que mantiene a ese carro fuera de los estados y del mantenimiento de la flota propia.
  const p = await listaParaGuardar({ ruta: '' });
  p.marcar('#sc-ajeno');
  p.buscar('#sc-ajeno-placas').value = 'P-555EEE';
  p.buscar('#sc-ajeno-marca').value = 'Mazda';
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1, `se guardó un contrato (dichos: ${JSON.stringify(p.dichos)})`);
  const c = p.guardados[0].contrato;
  assert.equal(c.ajeno, true);
  assert.equal(c.carroId, null, 'un ajeno nunca toca carroId: no es de la flota');
  assert.equal(c.carroPlacas, 'P-555EEE', 'y el papel sale con sus placas');
});

test('sacar: un REINTENTO tras un guardado que falló no da de alta al mismo cliente dos veces', async () => {
  // La propiedad que cuidaba la lista de `concurrencia.test.mjs` contando llamadas en el texto. Desde que
  // la pantalla recibe sus aparatos eso ya no dice nada, así que se prueba apretándola: el id del cliente
  // nuevo se decide UNA vez, antes del primer intento, y el reintento cae en la misma ficha.
  const guardados = [];
  let primera = true;
  const p = await pantallaDeSacar({
    ruta: 'v1',
    guardarElCliente: async (c) => {
      guardados.push(c);
      if (primera) { primera = false; throw new Error('se venció el tiempo'); }
      return c;
    },
  });
  p.clic('#sc-cliente-nuevo');
  for (const [id, valor] of [
    ['sc-nc-nombres', 'Juan'], ['sc-nc-apellidos', 'Pérez'],
    ['sc-nc-documento', '2345 67890 0101'], ['sc-nc-licencia', 'L-445566'], ['sc-nc-telefono', '5555-0000'],
  ]) p.buscar(`#${id}`).value = valor;
  p.clic('#sc-cliente-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  p.clic('#sc-cliente-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(guardados.length, 2, 'se intentó dos veces');
  assert.equal(guardados[0].id, guardados[1].id, 'y las dos veces con el MISMO id: una sola ficha, no dos clientes');
});

test('sacar: la pantalla se reconoce en TODAS las direcciones con las que la aplicación la abre', () => {
  // El fallo, tal como lo vio él: `PREFIJO_RUTA` llevaba barra final (`'#/sacar/'`) y «Nuevo contrato»
  // entra por `#/sacar` a secas. `sigoVigente()` daba falso desde el primer instante, así que la pantalla
  // hacía todo su trabajo y después se iba sin dibujar: el menú decía «No hay carros en la flota» con la
  // flota llena, el alta de un cliente no lo dejaba escogido, y al guardar no llevaba a imprimir.
  //
  // Esta prueba ata las dos puntas: las rutas que app.js registra para esta pantalla, y el prefijo con el
  // que la pantalla decide si sigue ahí. Si alguien registra una ruta nueva que no calce, se pone roja.
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const rutas = [...app.matchAll(/registrarPantalla\('([^']+)',\s*pintarSacarCarro\)/g)].map((m) => m[1]);
  assert.ok(rutas.length >= 2, `app.js tiene que registrar las dos entradas de esta pantalla (encontré ${JSON.stringify(rutas)})`);
  for (const ruta of rutas) {
    const deVerdad = ruta.replace('/:carroId', '/v1');
    assert.ok(deVerdad.startsWith(PREFIJO_RUTA), `la pantalla no se reconoce en «${deVerdad}»: se iría sin dibujar`);
  }
  // Y la dirección con la reservación de origen, que lleva consulta.
  assert.ok('#/sacar/v1?reserva=r1'.startsWith(PREFIJO_RUTA));
});

test('sacar: escoger un cliente de la LISTA lo deja escogido, y el contrato sale a su nombre', async () => {
  // No se podía probar hasta el 29 de noviembre de 2026: las listas de resultados se rellenan metiendo
  // HTML dentro de un nodo, y la pantalla de mentira guardaba eso aparte sin meterlo en la página, así que
  // no había ninguna fila que apretar. Ahora sí.
  //
  // Es el camino que el mostrador usa SIEMPRE —el cliente ya existe casi todas las veces—, y hasta hoy las
  // pruebas llegaban al cliente dándolo de alta, que es el camino raro.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.teclear('#sc-cliente-buscar', 'Lucía');
  const filas = p.buscar('#sc-cliente-resultados').querySelectorAll('li');
  assert.equal(filas.length, 1, `la búsqueda tiene que dejar una sola fila (dejó ${filas.length})`);
  assert.match(filas[0].textContent, /Lucía Méndez/);

  p.lanzar('click', filas[0]);
  assert.match(p.buscar('#sc-cliente-elegido-nombre').textContent, /Lucía Méndez/, 'queda escogido a la vista');
  assert.equal(p.buscar('#sc-cliente-elegido').hidden, false);
});

test('sacar: apretar una fila de la lista escoge A ESE cliente, no al primero', async () => {
  // El error que esto atrapa: un manejador que tome siempre `filas[0]` en vez del que él apretó. Con un
  // solo cliente en la lista no se nota; con dos, el contrato sale a nombre de quien no es.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.teclear('#sc-cliente-buscar', 'e');
  const filas = p.buscar('#sc-cliente-resultados').querySelectorAll('li');
  assert.ok(filas.length >= 2, `hacen falta dos filas para que esto mida algo (hay ${filas.length})`);
  const segunda = filas[1];
  const nombreDeLaSegunda = segunda.textContent;
  p.lanzar('click', segunda);
  assert.match(p.buscar('#sc-cliente-elegido-nombre').textContent, new RegExp(nombreDeLaSegunda.split(' ')[0]),
    'se escoge el que apretó, no el primero de la lista');
});

// ---------------------------------------------------------------------------------------------------
// El dinero a la vista: lo que él lee antes de que el cliente firme
// ---------------------------------------------------------------------------------------------------
// Toda la disciplina de dinero de este sistema es que él NUNCA tenga que sacar una cuenta de cabeza. Esas
// cuentas están medidas por separado desde hace tiempo; lo que no estaba medido es el CABLE: que lo que
// se teclea llegue a la cuenta, y que la cuenta llegue a la caja donde él la lee. Un cable cruzado aquí
// enseña un total que no es, con el cliente enfrente. (3 de diciembre de 2026.)

/** Llena la renta mínima y devuelve lo que se ve en la columna de la derecha. */
function loQueSeVe(p) {
  return {
    total: p.buscar('#sc-total').textContent,
    garantia: p.buscar('#sc-garantia').textContent,
    recargo: p.buscar('#sc-recargo-tarjeta').textContent,
    devolucion: p.buscar('#sc-devolucion-prevista').textContent,
    lineas: String(p.buscar('#sc-lineas').innerHTML),
  };
}

test('sacar: los días y el precio llegan al TOTAL que él lee', async () => {
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.buscar('#sc-dias').value = '3';
  p.teclear('#sc-precio-dia', '350');
  assert.match(loQueSeVe(p).total, /Q1,050\.00/, '3 × 350');
  p.buscar('#sc-dias').value = '4';
  p.teclear('#sc-dias', '4');
  assert.match(loQueSeVe(p).total, /Q1,400\.00/, 'y cambiar los días cambia el total');
});

test('sacar: la renta sale como una LÍNEA de cobro, no solo como un número suelto', async () => {
  // El papel que firma el cliente lleva el detalle, no solo el total: si la línea no se arma, él no ve
  // desglosado lo que está cobrando.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.buscar('#sc-dias').value = '2';
  p.teclear('#sc-precio-dia', '400');
  const { lineas } = loQueSeVe(p);
  assert.doesNotMatch(lineas, /Todavía no hay nada que cobrar/, 'ya hay algo que cobrar');
  assert.match(lineas, /Q800\.00/, 'con su monto');
});

test('sacar: los días y la fecha de salida mandan la DEVOLUCIÓN PREVISTA', async () => {
  // Es la fecha que el cliente lee y por la que se le cobra atraso. Si no se recalcula al cambiar los
  // días, el contrato sale con una fecha de otra renta.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.lanzar('change', '#sc-fecha-salida', { value: '2026-12-10' });
  p.buscar('#sc-dias').value = '3';
  p.teclear('#sc-dias', '3');
  const antes = loQueSeVe(p).devolucion;
  assert.notEqual(antes, '—', `tiene que haber una fecha (hay: ${antes})`);
  p.teclear('#sc-dias', '10');
  assert.notEqual(loQueSeVe(p).devolucion, antes, 'cambiar los días cambia la devolución prevista');
});

test('sacar: un seguro de los que SÍ se cobran se suma al total y sale en su línea', async () => {
  // Ojo con cuáles: «Seguro (por día)» y «Seguro de terceros» están marcados como INFORMATIVOS en el
  // formulario —se imprimen en el contrato pero no se cobran—, y los de menores, PAI y deducible bajo sí
  // entran en la cuenta («Seguros extra»). Esta prueba lo descubrió fallando con el informativo, que es
  // justo la confusión que podría tener cualquiera leyendo la pantalla.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.buscar('#sc-dias').value = '2';
  p.teclear('#sc-precio-dia', '300');
  const sinExtra = loQueSeVe(p).total;
  p.teclear('#sc-seguro-menores-dia', '50');
  const conExtra = loQueSeVe(p).total;
  assert.notEqual(conExtra, sinExtra, `el seguro de menores tiene que mover el total (antes ${sinExtra}, después ${conExtra})`);
  assert.match(loQueSeVe(p).lineas, /Seguros extra/, 'y sale en su propia línea del detalle');
});

test('sacar: los seguros INFORMATIVOS no se cobran, por mucho que se escriban', async () => {
  // Si algún día empezaran a cobrarse sin que nadie lo decida, el cliente pagaría de más y el papel
  // seguiría diciendo «informativo».
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.buscar('#sc-dias').value = '2';
  p.teclear('#sc-precio-dia', '300');
  const antes = loQueSeVe(p).total;
  p.teclear('#sc-seguro-dia', '80');
  p.teclear('#sc-seguro-terceros-dia', '90');
  assert.equal(loQueSeVe(p).total, antes, 'el total no se mueve: son informativos');
});

test('sacar: pagando con TARJETA, el recargo se enseña APARTE del monto, no escondido en el total', async () => {
  // La regla, que salió de un error que costó Q4,800: él cobra mirando la terminal, que muestra el monto
  // SIN recargo. Si el recargo se escondiera dentro del total, lo cobraría dos veces.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.buscar('#sc-dias').value = '1';
  p.teclear('#sc-precio-dia', '1000');
  p.lanzar('change', '#sc-pago-forma', { value: 'tarjeta' });
  p.teclear('#sc-pago-monto', '1000');
  const visto = loQueSeVe(p);
  assert.doesNotMatch(visto.recargo, /^Q0\.00$/, `con tarjeta tiene que haber recargo a la vista (dice ${visto.recargo})`);
  assert.notEqual(visto.total, visto.recargo, 'y el total no es el recargo');
});

test('sacar: lo que se TECLEA en el monto manda sobre lo que el sistema sugería', async () => {
  // El monto sigue al total mientras él no lo toque; en cuanto lo toca, es suyo. Si el sistema lo
  // reescribiera después, él cobraría algo distinto de lo que escribió.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.buscar('#sc-dias').value = '2';
  p.teclear('#sc-precio-dia', '500');
  p.teclear('#sc-pago-monto', '300');
  p.teclear('#sc-dias', '3');
  assert.equal(p.buscar('#sc-pago-monto').value, '300', 'lo que él escribió no se lo pisa nadie');
});

// ---------------------------------------------------------------------------------------------------
// Las tarjetas: lo que NO puede salir del mostrador, y lo que sí tiene que llegar al contrato
// ---------------------------------------------------------------------------------------------------
// El número completo y el CBC se teclean para autorizar en la terminal y NO se guardan: al contrato solo
// llegan los últimos cuatro dígitos. Eso está medido pieza por pieza; lo que faltaba es el cable —que la
// pantalla lea esos campos y que el contrato salga con lo que debe y sin lo que no—. (3 de diciembre.)

test('sacar: al contrato llegan los ÚLTIMOS CUATRO dígitos, nunca el número completo ni el CBC', async () => {
  const p = await listaParaGuardar({ ruta: 'v1' });
  p.buscar('#sc-t1-numero').value = '4111 1111 1111 9876';
  p.buscar('#sc-t1-cbc').value = '123';
  p.buscar('#sc-t1-banco').value = 'Banrural';
  p.buscar('#sc-t1-autorizacion').value = 'A-5521';
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1, `se guardó (dichos: ${JSON.stringify(p.dichos)})`);
  const guardado = JSON.stringify(p.guardados[0].contrato);
  assert.doesNotMatch(guardado, /4111111111119876|4111 1111 1111 9876/, 'el número completo NO viaja al contrato');
  assert.doesNotMatch(guardado, /"cbc"/, 'ni el CBC');
  assert.match(guardado, /9876/, 'y los últimos cuatro sí, que es con lo que se reconoce la tarjeta');
  assert.match(guardado, /Banrural/);
  assert.match(guardado, /A-5521/, 'y el número de autorización, que es lo que se reclama al banco');
});

test('sacar: el vencimiento se arregla AL LEER, no solo al salir del campo', async () => {
  // La regla de la casa: lo que se guarda no puede depender de que un evento del navegador haya alcanzado
  // a correr. Si él escribe «0430» y aprieta Guardar sin salir del campo, igual se guarda «04/30».
  const p = await listaParaGuardar({ ruta: 'v1' });
  p.buscar('#sc-t1-numero').value = '4111111111119876';
  p.buscar('#sc-t1-vencimiento').value = '0430';
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1);
  assert.match(JSON.stringify(p.guardados[0].contrato), /04\/30/, 'se guardó arreglado, sin haber salido del campo');
});

test('sacar: una tarjeta que él nunca tocó NO se guarda como una tarjeta vacía', async () => {
  // Un contrato pagado en efectivo guardaba una tarjeta de «•••• / — / — / Q0.00» que no era ninguna
  // tarjeta, y así salía en el detalle del contrato.
  const p = await listaParaGuardar({ ruta: 'v1' });
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1);
  const tarjetas = p.guardados[0].contrato.tarjetas ?? [];
  assert.deepEqual(tarjetas, [], `sin tocar ninguna tarjeta no se guarda ninguna (se guardó ${JSON.stringify(tarjetas)})`);
});

test('sacar: la SEGUNDA tarjeta solo cuenta si él la pidió', async () => {
  const p = await listaParaGuardar({ ruta: 'v1' });
  p.buscar('#sc-t1-numero').value = '4111111111119876';
  assert.equal(p.buscar('#sc-t2-campos').hidden, true, 'al abrir, la segunda no se ofrece');
  p.marcar('#sc-t2-agregar');
  assert.equal(p.buscar('#sc-t2-campos').hidden, false, 'marcarla la abre');
  p.buscar('#sc-t2-numero').value = '5500 0000 0000 4321';
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  const guardado = JSON.stringify(p.guardados[0].contrato);
  assert.match(guardado, /9876/, 'la primera');
  assert.match(guardado, /4321/, 'y la segunda');
  assert.doesNotMatch(guardado, /55000000004321/, 'tampoco el número completo de la segunda');
});

// ---------------------------------------------------------------------------------------------------
// El empleado y su porcentaje: lo que después se le paga de comisión
// ---------------------------------------------------------------------------------------------------
// El porcentaje se SELLA en el contrato el día que el carro sale —el que tenía ese empleado ese día— y la
// pantalla de comisiones paga ESE número, no el de hoy. Las reglas de Firestore protegen que nadie lo
// cambie después. Lo que faltaba medir es el cable: que lo que él escoge en la pantalla sea lo que queda
// sellado. (3 de diciembre de 2026.)

test('sacar: el contrato queda sellado con el empleado escogido y SU porcentaje', async () => {
  const p = await listaParaGuardar({ ruta: 'v1' });
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1, `se guardó (dichos: ${JSON.stringify(p.dichos)})`);
  const c = p.guardados[0].contrato;
  assert.equal(c.empleadoId, EMPLEADOS.ana.id, 'el empleado que escogió');
  assert.match(String(c.rentadoPor), /Ana/, 'con su nombre, para el papel');
  assert.equal(c.porcentajeComision, EMPLEADOS.ana.porcentajeComision, 'y el porcentaje que ESE empleado tiene hoy');
});

test('sacar: escoger a OTRO empleado sella el porcentaje de ese otro, no el del primero', async () => {
  // El error que esto atrapa: un cable que se quede con el primero que se escogió. Dos empleados con
  // porcentajes distintos cobran distinto; sellado el que no es, se le paga de más o de menos durante
  // todo lo que dure ese contrato.
  const p = await listaParaGuardar({ ruta: 'v1' });
  p.clic('#sc-empleado-cambiar');
  p.teclear('#sc-empleado-buscar', EMPLEADOS.luis.nombre);
  p.tecla('#sc-empleado-buscar', 'Enter');
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1, `se guardó (dichos: ${JSON.stringify(p.dichos)})`);
  const c = p.guardados[0].contrato;
  assert.equal(c.empleadoId, EMPLEADOS.luis.id, 'el segundo que escogió');
  assert.equal(c.porcentajeComision, EMPLEADOS.luis.porcentajeComision, 'y SU porcentaje');
  assert.notEqual(c.porcentajeComision, EMPLEADOS.ana.porcentajeComision, 'no el del primero');
});

test('sacar: sin empleado no se guarda nada: el papel tiene que decir quién lo rentó', async () => {
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.clic('#sc-cliente-nuevo');
  for (const [id, valor] of [
    ['sc-nc-nombres', 'Juan'], ['sc-nc-apellidos', 'Pérez'],
    ['sc-nc-documento', '2345 67890 0101'], ['sc-nc-licencia', 'L-445566'], ['sc-nc-telefono', '5555-0000'],
  ]) p.buscar(`#${id}`).value = valor;
  p.clic('#sc-cliente-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  p.buscar('#sc-dias').value = '3';
  p.buscar('#sc-precio-dia').value = '350';
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.deepEqual(p.guardados, [], 'no se guardó');
  assert.ok(p.dichos.some((d) => /quién lo rentó/i.test(d.texto)), `se le dice qué falta: ${JSON.stringify(p.dichos)}`);
});

// ---------------------------------------------------------------------------------------------------
// Los avisos de salida: lo que lo detiene ANTES de entregar el carro
// ---------------------------------------------------------------------------------------------------
// Las reglas de cada aviso están medidas en `nucleo/avisos.js`. Lo que no estaba medido es el cable: que
// la pantalla le pase a esas reglas las listas de verdad —el carro escogido, el cliente escogido, los
// contratos abiertos, las reservaciones— y que lo que contesten salga EN LA PANTALLA. Un aviso que la
// regla da y la pantalla no dibuja es como si no existiera. (3 de diciembre de 2026.)

const avisosVisibles = (p) => String(p.buscar('#sc-avisos').innerHTML);

test('sacar: que el carro esté EN EL TALLER se avisa en la pantalla, no solo al guardar', async () => {
  // El aviso más caro de los que da la regla: el carro no puede salir. Enterarse al apretar Guardar, con
  // el cliente enfrente, es enterarse tarde. Esto mide el cable: que la pantalla le pase a la regla EL
  // CARRO escogido y que lo que la regla conteste se dibuje.
  const enTaller = { ...CARRO_PROPIO, fueraDeServicio: true, motivoFueraDeServicio: 'Golpe en el guardafango' };
  const p = await listaParaGuardar({ ruta: 'v1', flota: [enTaller, OTRO_CARRO] });
  assert.match(avisosVisibles(p), /fuera de servicio/i,
    `tiene que avisarlo (dice: ${avisosVisibles(p).slice(0, 200)})`);
  assert.match(avisosVisibles(p), /Golpe en el guardafango/, 'y con el motivo, para que sepa si es grave');
});

test('sacar: sin nada raro, la pantalla NO inventa avisos', async () => {
  // Un aviso de más también cuesta: si la pantalla siempre dice algo, él deja de leerlos.
  const p = await listaParaGuardar({ ruta: 'v1', contratos: [] });
  assert.equal(avisosVisibles(p).trim(), '', `no tendría que avisar nada (dice: ${avisosVisibles(p)})`);
});

test('sacar: los avisos son DEL CARRO escogido, no de cualquiera de la flota', async () => {
  // El cable que esto atrapa: pasarle a la regla la flota entera o el carro equivocado. El del taller es
  // el v2; el que se va a entregar es el v1, y por él no hay nada que avisar.
  const otroEnTaller = { ...OTRO_CARRO, fueraDeServicio: true, motivoFueraDeServicio: 'Golpe en el guardafango' };
  const p = await listaParaGuardar({ ruta: 'v1', flota: [CARRO_PROPIO, otroEnTaller] });
  assert.doesNotMatch(avisosVisibles(p), /fuera de servicio/i,
    `el del taller es el otro carro: no es asunto de esta salida (dice: ${avisosVisibles(p).slice(0, 200)})`);
});

// ---------------------------------------------------------------------------------------------------
// Los oyentes de la pantalla: qué campo prende y apaga qué
// ---------------------------------------------------------------------------------------------------
// La zona con más errores que nadie notaba (127 de 441, medido el 3 de diciembre de 2026). Son los
// renglones que deciden qué pasa cuando él escribe o marca algo: normalizar la hora al salir, abrir y
// cerrar bloques, y recordar que un campo ya lo tocó a mano. Nada de esto se podía probar antes de que la
// pantalla recibiera sus aparatos.

test('sacar: la hora se normaliza AL SALIR del campo, no mientras escribe', async () => {
  // Corregirle el texto tecla por tecla le movería el cursor bajo los dedos.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.teclear('#sc-hora-salida', '1345');
  assert.equal(p.buscar('#sc-hora-salida').value, '1345', 'mientras escribe no se le toca');
  p.lanzar('change', '#sc-hora-salida');
  assert.equal(p.buscar('#sc-hora-salida').value, '13:45', 'al salir ya queda como hora');
});

test('sacar: una hora que no es hora se BORRA en vez de dejarse a medias', async () => {
  // «9:» en el contrato impreso sería una hora falsa.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.teclear('#sc-hora-salida', '9:');
  p.lanzar('change', '#sc-hora-salida');
  assert.equal(p.buscar('#sc-hora-salida').value, '', 'se borra: mejor vacío que falso');
});

test('sacar: el vencimiento de la tarjeta se arregla al salir, y lo que NO es fecha se le deja con aviso', async () => {
  // Decisión suya del 23 de noviembre de 2026: borrárselo le escondería el error. Lo que importa ya está
  // a salvo, porque al guardar se lee otra vez y eso no llega al contrato.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.teclear('#sc-t1-vencimiento', '0430');
  p.lanzar('change', '#sc-t1-vencimiento');
  assert.equal(p.buscar('#sc-t1-vencimiento').value, '04/30', 'lo que sí es fecha se arregla');

  p.teclear('#sc-t1-vencimiento', 'cualquier cosa');
  p.lanzar('change', '#sc-t1-vencimiento');
  assert.equal(p.buscar('#sc-t1-vencimiento').value, 'cualquier cosa', 'lo que no, se le deja tal cual');
  assert.equal(p.buscar('#sc-t1-vencimiento-aviso').hidden, false, 'con su aviso debajo');
});

test('sacar: el porcentaje de tarjeta solo se ofrece si se paga con TARJETA', async () => {
  // Que no se confunda con un campo obligatorio cuando se paga en efectivo.
  const p = await pantallaDeSacar({ ruta: 'v1' });
  assert.equal(p.buscar('#sc-pago-porcentaje-campo').hidden, true, 'con efectivo no se ofrece');
  p.lanzar('change', '#sc-pago-forma', { value: 'tarjeta' });
  assert.equal(p.buscar('#sc-pago-porcentaje-campo').hidden, false, 'con tarjeta sí');
  p.lanzar('change', '#sc-pago-forma', { value: 'efectivo' });
  assert.equal(p.buscar('#sc-pago-porcentaje-campo').hidden, true, 'y volver a efectivo lo esconde');
});

test('sacar: «Más datos» del cliente nuevo se abre y se cierra con su casilla', async () => {
  const p = await pantallaDeSacar({ ruta: 'v1' });
  p.clic('#sc-cliente-nuevo');
  assert.equal(p.buscar('#sc-nc-mas-datos-campos').hidden, true, 'al abrir el alta están cerrados');
  p.marcar('#sc-nc-mas-datos');
  assert.equal(p.buscar('#sc-nc-mas-datos-campos').hidden, false);
  p.marcar('#sc-nc-mas-datos', false);
  assert.equal(p.buscar('#sc-nc-mas-datos-campos').hidden, true, 'y se vuelven a cerrar');
});

test('sacar: el % de tarjeta que él escribió NO se lo pisa una lectura de ajustes que llega tarde', async () => {
  // La carrera de verdad, y por eso esta prueba retiene la lectura: el campo arranca con un valor por si
  // la nube tarda, y se actualiza al real EN CUANTO LLEGA. Si para entonces él ya escribió el suyo —porque
  // acordó otro recargo con el cliente—, pisárselo le hace cobrar algo distinto de lo que acordó.
  //
  // La primera versión de esta prueba tecleaba DESPUÉS de que la pantalla terminara, cuando ese renglón ya
  // había corrido: pasaba sin medir nada. Se vio midiéndola (el mutante sobrevivía).
  const p = await pantallaDeSacar({ ruta: 'v1', ajustesQueTardan: true });
  p.teclear('#sc-pago-porcentaje', '7');
  await p.lleganLosAjustes();
  assert.equal(p.buscar('#sc-pago-porcentaje').value, '7', 'lo que él escribió se queda');
});

test('sacar: si NO lo tocó, el % de tarjeta sí se actualiza con lo que trae la nube', async () => {
  // La otra cara: sin esto, el mecanismo podría dejar el campo congelado en el valor de arranque para
  // siempre, y él cobraría el recargo viejo.
  const p = await pantallaDeSacar({ ruta: 'v1', ajustesQueTardan: true });
  await p.lleganLosAjustes();
  // El 9 es a propósito distinto del valor con el que el campo arranca: con el mismo número, la prueba no
  // podría distinguir «se actualizó» de «nunca se tocó», y pasaría sin medir nada (comprobado: así era).
  assert.equal(String(p.buscar('#sc-pago-porcentaje').value), '9', 'el de la nube');
});

// ---------------------------------------------------------------------------------------------------
// Entrar desde una RESERVACIÓN: el anticipo que ya pagó no se le cobra dos veces
// ---------------------------------------------------------------------------------------------------
// La zona con 141 errores que nadie notaba. Las reglas del anticipo están medidas arriba, una por una;
// lo que no estaba medido es el cable: que la reservación llene el formulario, y que un anticipo YA
// PAGADO se descuente de lo que se cobra ahora. Cobrarlo dos veces es cobrarle al cliente dinero que ya
// dio. (3 de diciembre de 2026.)

const reservaPara = (campos = {}) => construirReserva({}, {
  id: 'r1', carroId: 'v1', clienteNombre: 'Ana López', fechaSalida: '2026-12-10', dias: 2, precioDia: 700, ...campos,
});

test('sacar: entrar desde una reservación LLENA el formulario con lo que ella dice', async () => {
  // Si no llena, el mostrador vuelve a teclear todo y puede teclear otra cosa: el cliente apartó a un
  // precio y se le cobra otro.
  const r = reservaPara({ anticipo: 0 });
  const p = await pantallaDeSacar({ ruta: 'v1?reserva=r1', reservas: [r] });
  assert.equal(p.buscar('#sc-fecha-salida').value, '2026-12-10', 'la fecha que apartó');
  assert.equal(String(p.buscar('#sc-dias').value), '2', 'los días');
  assert.equal(String(p.buscar('#sc-precio-dia').value), '700', 'y el precio que se le dijo');
});

test('sacar: un anticipo YA PAGADO se enseña y se DESCUENTA de lo que se cobra ahora', async () => {
  // 2 días × Q700 = Q1,400, menos Q500 ya pagados = Q900 por cobrar. Que se vea el bloque no basta: lo
  // que importa es que el monto sugerido no se los vuelva a pedir.
  const r = reservaPara({ anticipo: 500, anticipoPagado: true });
  const p = await pantallaDeSacar({ ruta: 'v1?reserva=r1', reservas: [r] });
  assert.equal(p.buscar('#sc-anticipo-pagado-bloque').hidden, false, 'se enseña que ya pagó');
  assert.match(String(p.buscar('#sc-anticipo-monto').textContent), /Q500\.00/, 'cuánto');
  assert.equal(String(p.buscar('#sc-pago-monto').value), '900', 'y se le cobra la diferencia, no todo otra vez');
});

test('sacar: un anticipo PENDIENTE no se descuenta: nunca se pagó', async () => {
  // La otra cara, y la cara cara: descontar un anticipo que el cliente nunca dio es regalarle ese dinero.
  const r = reservaPara({ anticipo: 500, anticipoPagado: false });
  const p = await pantallaDeSacar({ ruta: 'v1?reserva=r1', reservas: [r] });
  assert.equal(p.buscar('#sc-anticipo-pendiente-bloque').hidden, false, 'se enseña que está pendiente');
  assert.equal(p.buscar('#sc-anticipo-pagado-bloque').hidden, true, 'y NO como pagado');
  assert.equal(String(p.buscar('#sc-pago-monto').value), '1400', 'se cobra todo: ese anticipo no se dio');
});

test('sacar: sin reservación no se enseña ningún bloque de anticipo', async () => {
  const p = await pantallaDeSacar({ ruta: 'v1' });
  assert.equal(p.buscar('#sc-anticipo-pagado-bloque').hidden, true);
  assert.equal(p.buscar('#sc-anticipo-pendiente-bloque').hidden, true);
});

test('sacar: una reservación que YA NO está pendiente no llena el formulario, y se dice', async () => {
  // Una que ya se entregó o se canceló no puede volver a usarse: saldrían dos contratos de la misma.
  const entregada = reservaPara({ anticipo: 0, contratoId: 'c-viejo' });
  const p = await pantallaDeSacar({ ruta: 'v1?reserva=r1', reservas: [entregada] });
  assert.notEqual(String(p.buscar('#sc-precio-dia').value), '700', 'no llenó el precio');
  assert.ok(p.dichos.some((d) => /ya no está pendiente/i.test(d.texto)), `se le dice: ${JSON.stringify(p.dichos)}`);
});

// ---------------------------------------------------------------------------------------------------
// El dueño del carro ajeno: a quién se le va a pagar el subarriendo
// ---------------------------------------------------------------------------------------------------
// 49 errores que nadie notaba. El dueño que se escoge aquí es a quien la pantalla de dinero le va a
// pagar: si no queda bien puesto en el contrato, lo que se le debe cae en una cuenta sin nombre. Ya pasó
// una vez por otro camino (el relleno de los subarrendados usados tiraba el dueño). (3 de diciembre.)

test('sacar: dar de alta un dueño ahí mismo lo deja ESCOGIDO, sin volver a buscarlo', async () => {
  const p = await pantallaDeSacar({ ruta: '' });
  p.marcar('#sc-ajeno');
  p.clic('#sc-dueno-nuevo');
  p.buscar('#sc-nd-nombre').value = 'Don Beto';
  p.buscar('#sc-nd-telefono').value = '5555-1234';
  p.clic('#sc-dueno-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.duenosGuardados.length, 1, `se guardó el dueño (dichos: ${JSON.stringify(p.dichos)})`);
  assert.match(String(p.buscar('#sc-dueno-elegido-nombre').textContent), /Don Beto/, 'y queda escogido');
  assert.equal(p.buscar('#sc-dueno-elegido').hidden, false);
});

test('sacar: el alta del dueño se VACÍA al terminar, para no darlo de alta dos veces', async () => {
  // A diferencia del alta de cliente: si los campos se quedaran escritos, un clic más daría de alta a la
  // misma persona otra vez, y el subarriendo se partiría entre dos fichas del mismo dueño.
  const p = await pantallaDeSacar({ ruta: '' });
  p.marcar('#sc-ajeno');
  p.clic('#sc-dueno-nuevo');
  p.buscar('#sc-nd-nombre').value = 'Don Beto';
  p.clic('#sc-dueno-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.buscar('#sc-nd-nombre').value, '', 'el nombre se vacía');
});

test('sacar: un dueño SIN nombre no se da de alta, y se dice qué falta', async () => {
  const p = await pantallaDeSacar({ ruta: '' });
  p.marcar('#sc-ajeno');
  p.clic('#sc-dueno-nuevo');
  p.clic('#sc-dueno-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.deepEqual(p.duenosGuardados, [], 'no se guardó');
  assert.ok(p.dichos.some((d) => /Falta completar/i.test(d.texto)), `se le dice: ${JSON.stringify(p.dichos)}`);
});

test('sacar: el dueño escogido llega AL CONTRATO del carro ajeno', async () => {
  // Es el cable que decide a quién se le paga el subarriendo.
  const p = await listaParaGuardar({ ruta: '' });
  p.marcar('#sc-ajeno');
  p.clic('#sc-dueno-nuevo');
  p.buscar('#sc-nd-nombre').value = 'Don Beto';
  p.clic('#sc-dueno-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  p.buscar('#sc-ajeno-placas').value = 'P-555EEE';
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.guardados.length, 1, `se guardó el contrato (dichos: ${JSON.stringify(p.dichos)})`);
  const c = p.guardados[0].contrato;
  assert.ok(c.duenoId, `el contrato tiene que llevar el id del dueño (lleva ${JSON.stringify(c.duenoId)})`);
  assert.match(String(c.carroAjeno?.dueno), /Don Beto/, 'y su nombre como se vio ese día');
});

test('sacar: si el alta del dueño FALLA, no se da por escogido a nadie', async () => {
  const p = await pantallaDeSacar({ ruta: '', guardarElDueno: async () => { throw new Error('sin internet'); } });
  p.marcar('#sc-ajeno');
  p.clic('#sc-dueno-nuevo');
  p.buscar('#sc-nd-nombre').value = 'Don Beto';
  p.clic('#sc-dueno-guardar');
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.equal(p.buscar('#sc-dueno-elegido').hidden, true, 'no queda escogido alguien que no se guardó');
  assert.ok(p.dichos.some((d) => d.tipo === 'error'));
});

// ---------------------------------------------------------------------------------------------------
// El dueño TECLEADO se da de alta solo al guardar
// ---------------------------------------------------------------------------------------------------
// Decisión del dueño del 4 de diciembre de 2026: escribir el nombre ahí y guardar tiene que dejar la
// cuenta creada y el contrato enlazado a ella. Antes el nombre quedaba como texto suelto y había que
// enlazarlo a mano en Dinero, uno por uno. Al GUARDAR, no mientras escribe: una búsqueda a medias no
// puede dejar un dueño basura registrado. La regla de a quién enlazar y a quién crear vive en
// nucleo/dueno.js (duenoQueFaltaRegistrar) y se prueba ahí; esto es el cable.

async function salidaDeCarroAjenoGuardada(opciones, escrito) {
  const p = await listaParaGuardar(opciones);
  p.marcar('#sc-ajeno');
  p.buscar('#sc-ajeno-placas').value = 'P-555EEE';
  for (const [id, valor] of Object.entries(escrito)) p.buscar(`#${id}`).value = valor;
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  await new Promise((ok) => { setTimeout(ok, 0); });
  return p;
}

test('sacar: el dueño que se TECLEA queda dado de alta, y el contrato sale enlazado a él', async () => {
  const p = await salidaDeCarroAjenoGuardada({ ruta: '' }, { 'sc-dueno-buscar': 'chapins' });
  assert.equal(p.duenosGuardados.length, 1, `se dio de alta al dueño (dichos: ${JSON.stringify(p.dichos)})`);
  assert.equal(p.duenosGuardados[0].nombre, 'chapins');
  assert.equal(p.guardados.length, 1, 'y se guardó el contrato');
  const c = p.guardados[0].contrato;
  assert.ok(c.duenoId, `el contrato lleva el id del dueño nuevo (lleva ${JSON.stringify(c.duenoId)})`);
  assert.equal(c.duenoId, p.duenosGuardados[0].id, 'el del que se acaba de crear');
  assert.match(String(c.carroAjeno?.dueno), /chapins/, 'y su nombre como se vio ese día');
});

test('sacar: si ese nombre YA está registrado, el contrato se enlaza a esa cuenta sin crear otra', async () => {
  // Dos cuentas para la misma persona le parten en dos el subarriendo que se le debe.
  const mario = { id: 'd1', nombre: 'Mario López' };
  const p = await salidaDeCarroAjenoGuardada({ ruta: '', duenos: [mario] }, { 'sc-dueno-buscar': 'MARIO LOPEZ' });
  assert.deepEqual(p.duenosGuardados, [], 'no se creó ninguna cuenta nueva');
  assert.equal(p.guardados[0].contrato.duenoId, 'd1', 'el contrato va a la cuenta que ya existía');
});

test('sacar: si el alta del dueño FALLA, la salida se guarda igual con el nombre como texto', async () => {
  // La regla que no se negocia: esto nunca le traba una salida con el cliente enfrente. El nombre no se
  // pierde —se guarda como antes— y en Dinero lo podrá enlazar a mano, que es lo que hacía hasta hoy.
  const p = await salidaDeCarroAjenoGuardada(
    { ruta: '', guardarElDueno: async () => { throw new Error('sin internet'); } },
    { 'sc-dueno-buscar': 'chapins' },
  );
  assert.equal(p.guardados.length, 1, `el contrato se guardó de todos modos (dichos: ${JSON.stringify(p.dichos)})`);
  assert.equal(p.guardados[0].contrato.duenoId, null, 'sin enlazar a nadie');
  assert.match(String(p.guardados[0].contrato.carroAjeno?.dueno), /chapins/, 'pero el nombre NO se pierde');
  assert.equal(p.impresiones.length, 1, 'y lo lleva a imprimir, como cualquier salida');
});

test('sacar: si la lista de dueños no se pudo leer, no se da de alta a nadie', async () => {
  const p = await salidaDeCarroAjenoGuardada({ ruta: '', falloDuenos: true }, { 'sc-dueno-buscar': 'chapins' });
  assert.deepEqual(p.duenosGuardados, [], 'no se adivina: podría estar ya registrado');
  assert.equal(p.guardados.length, 1, 'y la salida se guarda igual');
  assert.match(String(p.guardados[0].contrato.carroAjeno?.dueno), /chapins/);
});

test('sacar: un carro de la flota propia no da de alta a ningún dueño', async () => {
  // El campo del dueño solo existe para los subarrendados. Un nombre que quedó escrito ahí de una vuelta
  // anterior no puede crear una cuenta cuando el carro es suyo.
  const p = await listaParaGuardar({ ruta: 'v1' });
  p.buscar('#sc-dueno-buscar').value = 'chapins';
  p.lanzar('submit', '#sc-form');
  await new Promise((ok) => { setTimeout(ok, 0); });
  await new Promise((ok) => { setTimeout(ok, 0); });
  assert.deepEqual(p.duenosGuardados, [], 'no se dio de alta a nadie');
  assert.equal(p.guardados.length, 1, `y la salida se guardó (dichos: ${JSON.stringify(p.dichos)})`);
  assert.equal(p.guardados[0].contrato.duenoId, null);
});
