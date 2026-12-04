// La versión que avisa «hay una versión nueva» tiene que salir del CONTENIDO del programa.
//
// El fallo, tal como pasó (4 de diciembre de 2026): `version.txt` decía `2026-11-23.2` desde el 23 de
// noviembre. js/version.js le pregunta al servidor por ese archivo y, si dice lo mismo que trae el código
// cargado, no avisa nada. Entre esas dos fechas se publicaron DOCENAS de arreglos —el papel oficio, la
// calibración medida, «Sacar carro», el alta del dueño— y la computadora del mostrador, que es donde se
// imprimen TODOS los contratos, siguió corriendo el programa del 23 de noviembre sin que nadie se enterara.
// Él lo reportó como «la letra está muy pequeña y sale todo muy arriba» después de que eso ya estaba
// arreglado: no estaba arreglado EN SU COMPUTADORA.
//
// Subir la versión a mano es un ritual que se olvida. Atada al contenido, no se puede olvidar: cambiar
// cualquier archivo que se publica pone roja esta prueba y dice exactamente qué pegar. Es el mismo arreglo
// que ya se le hizo al «?v=» de las hojas de estilo (pruebas/carros.test.mjs, 26 de noviembre).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));

/** Todo lo que se publica: los módulos de js/, las hojas de css/ y el index.html. En orden, siempre igual. */
function archivosQueSePublican(dir = '', salida = []) {
  for (const entrada of readdirSync(raiz + dir).sort()) {
    const ruta = dir + entrada;
    if (statSync(raiz + ruta).isDirectory()) {
      if (ruta === 'js' || ruta.startsWith('js/') || ruta === 'css') archivosQueSePublican(`${ruta}/`, salida);
      continue;
    }
    if (/\.(js|css)$/.test(ruta) && (ruta.startsWith('js/') || ruta.startsWith('css/'))) salida.push(ruta);
  }
  return salida;
}

/**
 * La versión que le toca al programa como está hoy. `js/version.js` entra con su propia línea de VERSION
 * borrada: si no, cambiar la versión cambiaría el contenido, que cambiaría la versión, para siempre.
 */
function versionDelContenido() {
  const archivos = [...archivosQueSePublican(), 'index.html'].sort();
  const h = createHash('sha256');
  for (const ruta of archivos) {
    let texto = readFileSync(raiz + ruta, 'utf8');
    if (ruta === 'js/version.js') texto = texto.replace(/const VERSION = '[^']*';/, "const VERSION = '';");
    h.update(ruta);
    h.update(texto);
  }
  return h.digest('hex').slice(0, 12);
}

test('la versión sale del contenido del programa, y version.txt y js/version.js dicen la misma', () => {
  const esperada = versionDelContenido();
  const enArchivo = readFileSync(`${raiz}version.txt`, 'utf8').trim();
  const enCodigo = /const VERSION = '([^']*)';/.exec(readFileSync(`${raiz}js/version.js`, 'utf8'))?.[1];

  assert.equal(enCodigo, esperada,
    `cambió el programa: en js/version.js poné  const VERSION = '${esperada}';  (hoy dice '${enCodigo}')`);
  assert.equal(enArchivo, esperada,
    `cambió el programa: en version.txt poné  ${esperada}  (hoy dice '${enArchivo}')`);
});

test('los dos lugares de la versión no pueden separarse', () => {
  // Subir uno y olvidar el otro deja el aviso de «versión nueva» puesto para siempre, o nunca.
  const enArchivo = readFileSync(`${raiz}version.txt`, 'utf8').trim();
  const enCodigo = /const VERSION = '([^']*)';/.exec(readFileSync(`${raiz}js/version.js`, 'utf8'))?.[1];
  assert.equal(enArchivo, enCodigo, 'version.txt y js/version.js tienen que decir lo mismo');
});

test('version.txt no lleva salto de línea ni espacios que la comparación no perdona', () => {
  // `obtenerVersionServidor` hace trim(), pero el archivo se compara también aquí y en el futuro.
  const crudo = readFileSync(`${raiz}version.txt`, 'utf8');
  assert.equal(crudo, crudo.trim(), 'version.txt tiene que ser la versión pelada, sin saltos de línea');
});
