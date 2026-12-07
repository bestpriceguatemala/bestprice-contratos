// Pruebas de la ficha del cliente.
//
// Los campos salen de la hoja CLIENTES de su Excel, con un cambio que él pidió:
// nombres y apellidos van en dos campos y no en cuatro. Todo lo demás se queda
// porque va impreso en el contrato.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPOS_CLIENTE, construirCliente, nombreCompleto, faltaAlgo, nombresResueltos, nombresDelPapel,
} from '../js/nucleo/cliente.js';

const campos = {
  nombres: 'JONATÁN ESTEBAN',
  apellidos: 'URIZAR ROLDÁN',
  documento: 'DPI 3786 73238 0101',
  telefono: '3078-4155',
  correo: 'fasteresteban07@gmail.com',
  direccionReferencia: 'CONDADO SAN NICOLÁS 2, ZONA 4, MIXCO',
};

test('la lista de campos trae lo que va impreso en el contrato', () => {
  const ids = CAMPOS_CLIENTE.map((c) => c.id);
  for (const necesario of ['nombres', 'apellidos', 'documento', 'licencia', 'telefono', 'correo', 'direccionReferencia']) {
    assert.ok(ids.includes(necesario), `falta el campo ${necesario}`);
  }
  assert.ok(!ids.includes('nombre2'), 'los nombres van en un solo campo');
  assert.ok(!ids.includes('apellido2'), 'los apellidos van en un solo campo');
});

test('construir un cliente nuevo deja solo lo que se escribió', () => {
  const c = construirCliente({}, campos);
  assert.equal(c.nombres, 'JONATÁN ESTEBAN');
  assert.equal(c.correo, 'fasteresteban07@gmail.com');
  assert.equal(c.direccionReferencia, 'CONDADO SAN NICOLÁS 2, ZONA 4, MIXCO');
});

test('editar un cliente no borra lo que la pantalla no mostró', () => {
  // El mismo error que nos costó un carro en el plan 1: la copia local se
  // reemplaza entera, así que lo que no se copia desaparece de la pantalla.
  const existente = { id: 'k1', codigo: 7, facturarA: 'BEST PRICE', actualizado: 100 };
  const c = construirCliente(existente, { ...campos, telefono: '5555-5555' });
  assert.equal(c.id, 'k1');
  assert.equal(c.codigo, 7);
  assert.equal(c.facturarA, 'BEST PRICE', 'un campo que el formulario no mostró se conserva');
  assert.equal(c.telefono, '5555-5555', 'lo que se escribió gana sobre lo viejo');
});

test('el nombre completo se lee como en el contrato', () => {
  assert.equal(nombreCompleto(construirCliente({}, campos)), 'JONATÁN ESTEBAN URIZAR ROLDÁN');
  assert.equal(nombreCompleto({}), '');
});

test('sin nombre o sin apellido no se puede guardar', () => {
  assert.deepEqual(faltaAlgo(construirCliente({}, campos)), []);
  assert.deepEqual(faltaAlgo(construirCliente({}, { ...campos, apellidos: '  ' })), ['Apellidos']);
  assert.deepEqual(faltaAlgo({}), ['Nombres', 'Apellidos']);
});

// Fix round 1, hallazgo Crítico de la revisión: sacarCarro.js todavía guarda
// clientes con la forma vieja (nombre1/apellido1, de antes de la Tarea 1), y
// ya hay clientes guardados así. Sin este puente, nombreCompleto() devuelve
// '' para ellos y se ven como "Cliente sin nombre" en toda la pantalla.
test('el nombre completo entiende las fichas viejas', () => {
  assert.equal(nombreCompleto({ nombre1: 'PEDRO', apellido1: 'MENDOZA' }), 'PEDRO MENDOZA');
  assert.equal(nombreCompleto({ nombres: 'PEDRO', apellidos: 'MENDOZA', nombre1: 'IGNORAR' }), 'PEDRO MENDOZA');
});

test('nombresResueltos: la forma nueva gana, la vieja es respaldo, y arma nombre1+nombre2', () => {
  // Solo la forma vieja: se arma nombres de nombre1+nombre2, apellidos de apellido1.
  assert.deepEqual(nombresResueltos({ nombre1: 'PEDRO', nombre2: 'LUIS', apellido1: 'MENDOZA' }),
    { nombres: 'PEDRO LUIS', apellidos: 'MENDOZA' });
  // Las dos formas presentes: la nueva gana, la vieja se ignora.
  assert.deepEqual(
    nombresResueltos({
      nombres: 'ANA', nombre1: 'IGNORAR', apellidos: 'GÓMEZ', apellido1: 'IGNORAR',
    }),
    { nombres: 'ANA', apellidos: 'GÓMEZ' },
  );
  // Ninguna de las dos: vacío, no revienta.
  assert.deepEqual(nombresResueltos({}), { nombres: '', apellidos: '' });
});

// ---------------------------------------------------------------------------------------------------
// Las cuatro casillas del papel: 1er y 2do apellido, 1er y 2do nombre
// ---------------------------------------------------------------------------------------------------
// Su formulario tiene UNA casilla por apellido y UNA por nombre, y el sistema guarda «apellidos» y
// «nombres» como un texto cada uno. Hasta el 7 de diciembre de 2026 el papel metía los dos apellidos
// juntos en la primera casilla y dejaba la segunda vacía: «URIZAR ROLDAN, JONATAN ESTEBAN» cuando él
// quiere «URIZAR / ROLDAN / JONATAN / ESTEBAN», cada uno en su casilla.

test('nombresDelPapel: parte apellidos y nombres en dos, uno por casilla', () => {
  const p = nombresDelPapel({ nombres: 'JONATAN ESTEBAN', apellidos: 'URIZAR ROLDAN' });
  assert.deepEqual(p, {
    apellido1: 'URIZAR', apellido2: 'ROLDAN', nombre1: 'JONATAN', nombre2: 'ESTEBAN',
  });
});

test('nombresDelPapel: con uno solo, la segunda casilla queda vacía (no se inventa)', () => {
  const p = nombresDelPapel({ nombres: 'ANA', apellidos: 'RUIZ' });
  assert.equal(p.apellido1, 'RUIZ');
  assert.equal(p.apellido2, '');
  assert.equal(p.nombre1, 'ANA');
  assert.equal(p.nombre2, '');
});

test('nombresDelPapel: las partículas van con el apellido al que pertenecen', () => {
  // «DE LA CRUZ FERNANDEZ» son dos apellidos, no cuatro. Partir por el primer espacio daría «DE».
  assert.deepEqual(nombresDelPapel({ apellidos: 'DE LA CRUZ FERNANDEZ' }), {
    apellido1: 'DE LA CRUZ', apellido2: 'FERNANDEZ', nombre1: '', nombre2: '',
  });
  assert.equal(nombresDelPapel({ apellidos: 'GARCIA DE LEON' }).apellido2, 'DE LEON');
  assert.equal(nombresDelPapel({ apellidos: 'DE LA CRUZ' }).apellido1, 'DE LA CRUZ', 'uno solo, aunque traiga partículas');
  assert.equal(nombresDelPapel({ apellidos: 'DE LA CRUZ' }).apellido2, '');
  assert.equal(nombresDelPapel({ nombres: 'MARÍA DEL CARMEN' }).nombre2, 'DEL CARMEN');
});

test('nombresDelPapel: tres o más van todos, el resto junto en la segunda casilla', () => {
  // Cortar el tercero sería perder un apellido del papel que él firma.
  assert.deepEqual(nombresDelPapel({ apellidos: 'PÉREZ GÓMEZ LÓPEZ' }).apellido2, 'GÓMEZ LÓPEZ');
});

test('nombresDelPapel: espacios de más, vacío y ausente no rompen ni dejan «undefined»', () => {
  assert.deepEqual(nombresDelPapel({ apellidos: '   URIZAR    ROLDAN  ' }).apellido1, 'URIZAR');
  assert.deepEqual(nombresDelPapel({ apellidos: '   URIZAR    ROLDAN  ' }).apellido2, 'ROLDAN');
  assert.deepEqual(nombresDelPapel({}), { apellido1: '', apellido2: '', nombre1: '', nombre2: '' });
  assert.deepEqual(nombresDelPapel(), { apellido1: '', apellido2: '', nombre1: '', nombre2: '' });
  assert.deepEqual(nombresDelPapel({ nombres: '   ', apellidos: null }), { apellido1: '', apellido2: '', nombre1: '', nombre2: '' });
});

test('nombresDelPapel: un cliente de la forma VIEJA ya trae las cuatro, y se respetan tal cual', () => {
  // Los clientes guardados antes traen apellido1/apellido2/nombre1/nombre2 por separado: ahí no hay que
  // adivinar dónde parte, porque alguien ya lo decidió al darlo de alta.
  const viejo = { apellido1: 'DE LA CRUZ', apellido2: 'FERNANDEZ', nombre1: 'JUAN', nombre2: 'CARLOS' };
  assert.deepEqual(nombresDelPapel(viejo), {
    apellido1: 'DE LA CRUZ', apellido2: 'FERNANDEZ', nombre1: 'JUAN', nombre2: 'CARLOS',
  });
});
