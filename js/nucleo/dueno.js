// La ficha del dueño de carro subarrendado.
//
// Un dueño es quien se deja usar el carro por Best Price a cambio de una renta
// diaria. Espejo simplificado de cliente.js: cuatro campos, uno obligatorio.
import { normalizar } from './busqueda.js';

/**
 * Lista de campos que viven en la ficha del dueño, en el orden en que se piden.
 * Cada campo describe id, etiqueta (lo que ve el dueño) y tipo.
 * Las pantallas dibujan el formulario desde aquí, así la alta rápida y la ficha
 * nunca se desincronizan.
 */
export const CAMPOS_DUENO = [
  { id: 'nombre', etiqueta: 'Nombre', tipo: 'texto' },
  { id: 'telefono', etiqueta: 'Teléfono', tipo: 'telefono' },
  { id: 'nit', etiqueta: 'NIT', tipo: 'texto' },
  { id: 'nota', etiqueta: 'Nota', tipo: 'texto' },
];

/**
 * Construye el objeto dueño para guardar, preservando campos que no vienen
 * del formulario. La copia local en IndexedDB se reemplaza entera, así que lo
 * que no se copia aquí desaparece de la pantalla aunque siga en la nube —
 * por eso es crítico hacer un merge. El mismo error que nos costó un carro:
 * si no se arrastra el existente, campos que la pantalla no mostró se pierden.
 */
export function construirDueno(existente, campos) {
  const merged = { ...existente, ...campos };

  // Recortar espacios de todos los campos de texto
  Object.keys(merged).forEach((key) => {
    if (typeof merged[key] === 'string') {
      merged[key] = merged[key].trim();
    }
  });

  return merged;
}

/**
 * Nombres de los campos obligatorios que están vacíos. Solo nombre es
 * obligatorio — el resto es opcional porque se puede guardar un dueño
 * sin datos de contacto.
 */
export function faltaAlgoEnDueno(dueno) {
  const falta = [];

  const nombre = (dueno?.nombre || '').trim();
  if (!nombre) falta.push('Nombre');

  return falta;
}

/**
 * Nombre, teléfono y NIT juntos en un texto — para que el buscador encuentre
 * al dueño por cualquiera de los tres.
 */
export function textoDeDueno(dueno) {
  const partes = [];

  const nombre = (dueno?.nombre || '').trim();
  if (nombre) partes.push(nombre);

  const telefono = (dueno?.telefono || '').trim();
  if (telefono) partes.push(telefono);

  const nit = (dueno?.nit || '').trim();
  if (nit) partes.push(nit);

  return partes.join(' ');
}

/**
 * Qué hacer con el nombre de dueño que se TECLEÓ en «Sacar carro» y nunca se dio de alta.
 *
 * Hasta el 4 de diciembre de 2026 ese nombre se guardaba en el contrato pero no creaba nada: en Dinero
 * aparecía como un grupo suelto («sin enlazar») que había que enlazar a mano, uno por uno, mientras el
 * subarriendo se le acumulaba a una cuenta que no existía. Decisión del dueño de ese día: que se dé de
 * alta solo, AL GUARDAR la salida —no mientras escribe—, porque buscar «jo» y no encontrar nada no
 * puede dejar un dueño llamado «jo» registrado para siempre.
 *
 * - `nombre` es el que ya decidió `duenoDelContrato` (pantallas/sacarCarro.js) cuando no se escogió a
 *   nadie de la lista: lo del buscador y, si ahí no hay nada, el Nombre del alta rápida. Se recibe ya
 *   resuelto a propósito, para que el nombre que se imprime en el contrato y el de la cuenta que se crea
 *   NO puedan salir distintos.
 * - `campos` es el alta rápida tal como quedó en pantalla (puede estar vacía).
 * - `duenos` son los que ya están registrados; `falloDuenos`, si esa lectura falló.
 *
 * Devuelve `null` (no hay nada que hacer), `{ existente }` (enlazar al que ya está) o `{ nuevo }` (dar
 * de alta). Nunca decide guardar: eso lo hace la pantalla, que además nunca deja que un fallo de esto
 * le trabe la salida.
 */
export function duenoQueFaltaRegistrar({
  nombre, campos = {}, duenos = [], falloDuenos = false,
} = {}) {
  const buscado = String(nombre ?? '').trim();
  if (!buscado) return null;
  // Sin poder ver quiénes existen no se da de alta a nadie: la persona puede estar ya registrada y
  // quedarían dos cuentas para una misma, que es exactamente lo que esto viene a evitar.
  if (falloDuenos) return null;

  const clave = normalizar(buscado);
  const existente = (Array.isArray(duenos) ? duenos : [])
    .find((d) => d && normalizar(d.nombre) === clave);
  if (existente) return { existente };

  // El teléfono y el NIT del alta rápida solo se aprovechan si esa ficha es de ESTA persona: media ficha
  // de alguien más, olvidada en pantalla, le pegaría al dueño nuevo un teléfono que no es suyo.
  const delAlta = normalizar(campos?.nombre) === clave ? campos : {};
  return { nuevo: construirDueno({}, { ...delAlta, nombre: buscado }) };
}
