// Pruebas de la ficha del dueño de carro subarrendado.
//
// Los dueños son como los clientes, pero más simples: solo cuatro campos,
// uno obligatorio. Espejo de pruebas/cliente.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMPOS_DUENO, construirDueno, faltaAlgoEnDueno, textoDeDueno, duenoQueFaltaRegistrar,
} from '../js/nucleo/dueno.js';

const campos = {
  nombre: 'JUAN PÉREZ',
  telefono: '7777-7777',
  nit: '12345678-7',
  nota: 'Dueño confiable',
};

test('la lista de campos contiene lo que describe el diseño', () => {
  const ids = CAMPOS_DUENO.map((c) => c.id);
  for (const necesario of ['nombre', 'telefono', 'nit', 'nota']) {
    assert.ok(ids.includes(necesario), `falta el campo ${necesario}`);
  }
});

test('construir un dueño nuevo deja solo lo que se escribió', () => {
  const d = construirDueno({}, campos);
  assert.equal(d.nombre, 'JUAN PÉREZ');
  assert.equal(d.telefono, '7777-7777');
  assert.equal(d.nit, '12345678-7');
  assert.equal(d.nota, 'Dueño confiable');
});

test('editar un dueño no borra lo que la pantalla no mostró', () => {
  // El mismo error que nos costó un carro en el plan 1: la copia local se
  // reemplaza entera, así que lo que no se copia desaparece de la pantalla.
  const existente = { id: 'd1', codigo: 5, empresa: 'TRANSPORTES PÉREZ', actualizado: 100 };
  const d = construirDueno(existente, { ...campos, telefono: '5555-5555' });
  assert.equal(d.id, 'd1');
  assert.equal(d.codigo, 5);
  assert.equal(d.empresa, 'TRANSPORTES PÉREZ', 'un campo que el formulario no mostró se conserva');
  assert.equal(d.telefono, '5555-5555', 'lo que se escribió gana sobre lo viejo');
});

test('recorta espacios de todos los campos de texto', () => {
  const d = construirDueno({}, {
    nombre: '  JUAN PÉREZ  ',
    telefono: '  7777-7777  ',
    nit: '  12345678-7  ',
    nota: '  dueño confiable  ',
  });
  assert.equal(d.nombre, 'JUAN PÉREZ');
  assert.equal(d.telefono, '7777-7777');
  assert.equal(d.nit, '12345678-7');
  assert.equal(d.nota, 'dueño confiable');
});

test('sin nombre no se puede guardar', () => {
  assert.deepEqual(faltaAlgoEnDueno(construirDueno({}, campos)), []);
  assert.deepEqual(faltaAlgoEnDueno(construirDueno({}, { ...campos, nombre: '  ' })), ['Nombre']);
  assert.deepEqual(faltaAlgoEnDueno({}), ['Nombre']);
});

test('textoDeDueno junta nombre, teléfono y NIT para el buscador', () => {
  const d = construirDueno({}, campos);
  const texto = textoDeDueno(d);
  assert.ok(texto.includes('JUAN PÉREZ'), 'contiene el nombre');
  assert.ok(texto.includes('7777-7777'), 'contiene el teléfono');
  assert.ok(texto.includes('12345678-7'), 'contiene el NIT');
});

test('textoDeDueno maneja campos faltantes sin romper', () => {
  assert.ok(textoDeDueno({}) === '');
  assert.ok(textoDeDueno({ nombre: 'PEDRO' }) === 'PEDRO');
  assert.ok(textoDeDueno({ nombre: 'PEDRO', telefono: '5555-5555' }).includes('PEDRO'));
});

test('textoDeDueno encuentra a un dueño por el teléfono o el NIT solos', () => {
  // El dueño busca por teléfono tan seguido como por nombre — muchas veces
  // tiene el número en el chat y no recuerda cómo escribió el nombre. La
  // implementación ya lo hacía bien; lo que faltaba era fijarlo, para que
  // nadie pueda "simplificar" textoDeDueno a solo el nombre sin que una
  // prueba lo detenga.
  assert.ok(textoDeDueno({ telefono: '7777-7777' }).includes('7777-7777'));
  assert.ok(textoDeDueno({ nit: '1234567-8' }).includes('1234567-8'));
});

// ---------------------------------------------------------------------------------------------------
// El dueño que se teclea en «Sacar carro» y nunca se da de alta
// ---------------------------------------------------------------------------------------------------
// Hasta el 4 de diciembre de 2026, escribir «chapins» en el buscador de dueños y guardar la salida
// dejaba el nombre en el contrato pero NO creaba la cuenta: en Dinero salía como un grupo suelto que
// había que enlazar a mano, uno por uno. Esto decide, antes de guardar, si hay que enlazarlo a alguien
// que ya existe, darlo de alta, o no hacer nada. Función pura: ninguna de estas decisiones toca la nube.

test('dueño tecleado: sin nombre no hay nada que registrar', () => {
  assert.equal(duenoQueFaltaRegistrar({ nombre: '', duenos: [] }), null);
  assert.equal(duenoQueFaltaRegistrar({ nombre: '   ', duenos: [] }), null);
});

test('dueño tecleado: un nombre que no está en la lista se da de alta', () => {
  const que = duenoQueFaltaRegistrar({ nombre: 'chapins', duenos: [{ id: 'd1', nombre: 'Mario López' }] });
  assert.equal(que.existente, undefined, 'no hay a quién enlazarlo');
  assert.equal(que.nuevo.nombre, 'chapins');
});

test('dueño tecleado: si ya está registrado se ENLAZA, no se crea otra cuenta', () => {
  // Dos cuentas para la misma persona le parten en dos lo que se le debe, y ninguna de las dos cuadra.
  const mario = { id: 'd1', nombre: 'Mario López' };
  const que = duenoQueFaltaRegistrar({ nombre: '  MARIO LOPEZ ', duenos: [mario] });
  assert.equal(que.nuevo, undefined, 'no se crea nada');
  assert.deepEqual(que.existente, mario, 'se enlaza al que ya existe');
});

test('dueño tecleado: si la lista de dueños NO se pudo leer, no se da de alta a nadie', () => {
  // Sin poder ver quiénes existen, dar de alta es adivinar: la persona puede estar ya registrada y
  // quedarían dos cuentas. Una lectura caída nunca se dibuja como buena noticia.
  assert.equal(duenoQueFaltaRegistrar({ nombre: 'Mario López', duenos: [], falloDuenos: true }), null);
});

test('dueño tecleado: el teléfono y el NIT del alta rápida se aprovechan', () => {
  // Llenó «+ Nuevo dueño» y no alcanzó a apretar «Guardar dueño»: esos datos son de esta misma persona.
  const que = duenoQueFaltaRegistrar({
    nombre: 'Don Beto',
    campos: { nombre: 'don beto', telefono: '5555-1234', nit: '98765-4' },
    duenos: [],
  });
  assert.equal(que.nuevo.telefono, '5555-1234');
  assert.equal(que.nuevo.nit, '98765-4');
  assert.equal(que.nuevo.nombre, 'Don Beto', 'con el nombre tal como lo escribió en el buscador');
});

test('dueño tecleado: el teléfono de OTRA persona del alta rápida no se le pega', () => {
  // Buscó a «chapins» y en el alta había quedado media ficha de Rosa: el teléfono es de Rosa, no de él.
  const que = duenoQueFaltaRegistrar({
    nombre: 'chapins',
    campos: { nombre: 'Rosa Tum', telefono: '4444-0000' },
    duenos: [],
  });
  assert.equal(que.nuevo.nombre, 'chapins');
  assert.ok(!que.nuevo.telefono, `no se le pega el teléfono ajeno (lleva ${JSON.stringify(que.nuevo.telefono)})`);
});
