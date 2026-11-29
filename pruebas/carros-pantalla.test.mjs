// ===================================================================================================
// LA FICHA DEL CARRO, APRETADA
// ===================================================================================================
// Por qué. «Borrar carro» es lo ÚNICO del sistema que no se puede deshacer, y su cableado no estaba
// medido: hasta el 29 de noviembre de 2026, una mutación que borraba el carro EQUIVOCADO
// (`borrarElCarro("UN-CARRO-CUALQUIERA")`) dejaba las 3030 pruebas en verde, y quitar el botón de
// confirmar del HTML también. Lo midió un agente adversario y tenía razón.
//
// Mismo instrumento que las pantallas de dinero y la de sacar carro: `pantallaDeMentira`, cuya regla es
// que solo encuentra lo que la pantalla dibujó de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dibujarFormulario } from '../js/pantallas/carros.js';
import { pantallaDeMentira } from './fixtures/pantallaDeMentira.mjs';

const HOY = '2026-11-29';
const CARRO = {
  id: 'v1', codigo: 'A-07', placas: 'P-123ABC', tipo: 'Sedán', marca: 'Toyota', linea: 'Yaris',
  color: 'Blanco', modelo: '2021', servicios: [{ id: 's1', tipo: 'aceite', fecha: '2026-09-01', km: 12000 }],
};
const OTRO = { id: 'v2', codigo: 'A-08', placas: 'P-999ZZZ', marca: 'Ford', linea: 'Ranger' };
const abierto = (id, carroId) => ({ id, carroId, numero: 88, fechaSalida: '2026-11-20', cierre: null });
const cerrado = (id, carroId) => ({ id, carroId, numero: 41, fechaSalida: '2026-10-01', cierre: { fechaReal: '2026-10-05' } });

/** Monta la ficha de un carro con todo de mentira menos ella misma, y devuelve con qué apretarla. */
async function fichaDelCarro({
  carroId = 'v1',
  flota = [CARRO, OTRO],
  contratos = [],
  reservas = { datos: [], fallo: false },
  falloContratos = false,
  borrarElCarro,
  guardarElCarro,
  leerLasReservas,
} = {}) {
  const p = pantallaDeMentira();
  const borrados = [];
  const guardados = [];
  const dichos = [];
  const direcciones = [];
  let tardio = null;
  let idsAcunados = 0;

  await dibujarFormulario(p.contenedor, carroId, flota, contratos, HOY, false, {
    falloContratos,
    alLlegarTarde: (haceAlgo) => { tardio = haceAlgo; },
    doc: p.documento,
    avisar: (texto, tipo) => dichos.push({ texto, tipo }),
    irA: (ruta) => direcciones.push(ruta),
    preguntarElMotivo: () => 'Taller',
    leerLasReservas: leerLasReservas ?? (async () => reservas),
    borrarElCarro: borrarElCarro ?? (async (id) => { borrados.push(id); }),
    guardarElCarro: guardarElCarro ?? (async (v, extra) => { guardados.push({ v, extra }); return { ...v, codigo: v.codigo || 9 }; }),
    acunarIdDeCarro: async () => `v-nuevo-${++idsAcunados}`,
    marcarFuera: async () => {},
    habilitarElCarro: async () => {},
  });

  return {
    ...p,
    borrados,
    guardados,
    dichos,
    direcciones,
    /** Lo que la nube trae DESPUÉS de haber dibujado con la copia local. */
    laNubeContesta: (nuevos) => tardio?.({ flota, contratos: [], falloFlota: false, falloContratos: false, ...nuevos }),
  };
}

const esperar = () => new Promise((ok) => { setTimeout(ok, 0); });

test('ficha: el cableado mínimo — se dibuja con el carro de la ruta y ofrece borrarlo', async () => {
  const p = await fichaDelCarro();
  assert.equal(p.buscar('#frm-placas').value, 'P-123ABC', 'el carro de la dirección, no otro');
  // Se lee el `style` del NODO, no el atributo del HTML: la pantalla lo cambia ahí, como en el navegador.
  assert.equal(p.buscar('#frm-borrar').style.display, 'inline-block', 'y se puede borrar');
  assert.equal(p.buscar('#frm-borrar-caja').hidden, true, 'sin preguntar nada todavía');
});

test('ficha: un carro NUEVO no ofrece borrarse (todavía no existe)', async () => {
  const p = await fichaDelCarro({ carroId: 'nuevo' });
  assert.equal(p.buscar('#frm-borrar').style.display, 'none', 'el botón sigue escondido');
});

test('ficha: «Borrar carro» PREGUNTA antes, y no borra nada mientras no se conteste', async () => {
  const p = await fichaDelCarro({ contratos: [cerrado('c1', 'v1')] });
  p.clic('#frm-borrar');
  await esperar();
  assert.equal(p.buscar('#frm-borrar-caja').hidden, false, 'sale el aviso');
  assert.deepEqual(p.borrados, [], 'y no se ha borrado nada');
  assert.match(p.buscar('#frm-borrar-texto').textContent, /A-07/, 'el aviso nombra el carro');
});

test('ficha: «No, dejarlo» cierra el aviso sin borrar', async () => {
  const p = await fichaDelCarro();
  p.clic('#frm-borrar');
  await esperar();
  p.clic('#frm-borrar-no');
  assert.equal(p.buscar('#frm-borrar-caja').hidden, true, 'el aviso se cierra');
  assert.deepEqual(p.borrados, [], 'y no se borró nada');
});

test('ficha: «Sí, borrar este carro» borra ESE carro, no otro', async () => {
  // El error que dejaba la suite entera en verde: `borrarElCarro("UN-CARRO-CUALQUIERA")`.
  const p = await fichaDelCarro();
  p.clic('#frm-borrar');
  await esperar();
  p.clic('#frm-borrar-si');
  await esperar();
  assert.deepEqual(p.borrados, ['v1'], 'el de la ficha, por su id');
  assert.ok(p.dichos.some((d) => /borrado/.test(d.texto) && d.tipo === 'exito'), 'y se dice que se borró');
  assert.deepEqual(p.direcciones, ['#/carros'], 'y se vuelve a la lista');
});

test('ficha: si el borrado FALLA, no se dice que se borró ni se sale de la ficha', async () => {
  const p = await fichaDelCarro({ borrarElCarro: async () => { throw new Error('sin internet'); } });
  p.clic('#frm-borrar');
  await esperar();
  p.clic('#frm-borrar-si');
  await esperar();
  assert.ok(p.dichos.some((d) => d.tipo === 'error'), 'se dice que falló');
  assert.ok(!p.dichos.some((d) => d.tipo === 'exito'), 'y NO se canta un borrado que no pasó');
  assert.deepEqual(p.direcciones, [], 'ni se sale de la ficha, para que pueda intentar otra vez');
});

test('ficha: el aviso dice que el carro está AFUERA, y lo lee de lo que trajo la NUBE', async () => {
  // El fallo que encontró el agente: la ficha recibe los contratos por valor y se quedaba con la copia
  // local. Con la de ayer, el aviso no veía el contrato que otra computadora abrió hoy.
  const p = await fichaDelCarro({ contratos: [] });
  p.laNubeContesta({ contratos: [abierto('c9', 'v1')] });
  p.clic('#frm-borrar');
  await esperar();
  assert.match(p.buscar('#frm-borrar-texto').textContent, /AFUERA ahora mismo, rentado en el contrato N\.° 88/);
});

test('ficha: si no se pudieron leer los contratos, el aviso DICE que la cuenta puede estar incompleta', async () => {
  const p = await fichaDelCarro({ falloContratos: true });
  p.clic('#frm-borrar');
  await esperar();
  assert.match(p.buscar('#frm-borrar-texto').textContent, /no se pudieron leer los contratos/i);
});

test('ficha: si no se pudieron leer las RESERVACIONES, también lo dice', async () => {
  const p = await fichaDelCarro({ leerLasReservas: async () => { throw new Error('sin internet'); } });
  p.clic('#frm-borrar');
  await esperar();
  assert.match(p.buscar('#frm-borrar-texto').textContent, /no se pudieron leer .*las reservaciones/i);
});

test('ficha: las reservaciones se leen AL APRETAR, no al abrir la ficha', async () => {
  // Leerlas al abrir costaría una lectura de Firebase cada vez que mira un carro, y esto se aprieta una
  // vez al año.
  let lecturas = 0;
  const p = await fichaDelCarro({ leerLasReservas: async () => { lecturas += 1; return { datos: [], fallo: false }; } });
  assert.equal(lecturas, 0, 'abrir la ficha no las lee');
  p.clic('#frm-borrar');
  await esperar();
  assert.equal(lecturas, 1, 'apretar «Borrar carro» sí');
});

test('ficha: guardar un carro que YA EXISTE dice que NO es un alta', async () => {
  // Lo que impide que guardar la ficha de un carro que otra computadora borró lo vuelva a crear.
  const p = await fichaDelCarro();
  p.lanzar('submit', '#frm-carro');
  await esperar();
  assert.equal(p.guardados.length, 1);
  assert.equal(p.guardados[0].extra.esAlta, false, 'editar NO es un alta');
});

test('ficha: un carro NUEVO sí se guarda como alta', async () => {
  const p = await fichaDelCarro({ carroId: 'nuevo' });
  p.buscar('#frm-placas').value = 'P-555EEE';
  p.lanzar('submit', '#frm-carro');
  await esperar();
  assert.equal(p.guardados.length, 1);
  assert.equal(p.guardados[0].extra.esAlta, true);
});

test('ficha: un reintento tras un tiempo vencido NO deja dos carros', async () => {
  // La propiedad que `concurrencia.test.mjs` cuidaba contando llamadas en el texto del código. Desde que
  // la ficha recibe sus aparatos eso ya no dice nada, así que se prueba apretándola: el id del carro nuevo
  // se decide UNA vez, antes del primer intento, y el reintento cae en el mismo documento.
  const guardados = [];
  let primera = true;
  const p = await fichaDelCarro({
    carroId: 'nuevo',
    guardarElCarro: async (v) => {
      guardados.push(v);
      if (primera) { primera = false; throw new Error('la nube no respondió a tiempo'); }
      return { ...v, codigo: 9 };
    },
  });
  p.buscar('#frm-placas').value = 'P-555EEE';
  p.lanzar('submit', '#frm-carro');
  await esperar();
  p.lanzar('submit', '#frm-carro');
  await esperar();
  assert.equal(guardados.length, 2, 'se intentó dos veces');
  assert.equal(guardados[0].id, guardados[1].id, 'y las dos con el MISMO id: un carro, no dos');
});
