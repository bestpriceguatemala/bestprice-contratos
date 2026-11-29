// Pantalla de carros: la flota propia del dueño. Aquí es donde se agregan,
// editan y marcan fuera de servicio los carros de la empresa. Los carros
// subarrendados (ajenos) viven dentro de sus contratos y no aparecen aquí.
//
// Esta pantalla maneja cuatro vistas:
// - #/carros: lista de todos los carros
// - #/carros/nuevo: formulario para agregar un carro nuevo
// - #/carros/:id: formulario para editar un carro existente, y debajo el mantenimiento de ese carro
//   (pantallas/mantenimiento.js: cuándo se hizo cada servicio y cuánto falta para el siguiente, §12b)
// - #/habilitar/:id: marcar un carro como disponible de nuevo
import { estadoCarro } from '../nucleo/estados.js';
import { avisoDeCarroRepetido } from '../nucleo/repetidos.js';
import { hoyISO } from '../nucleo/fechas.js';
import {
  cargarFlota, cargarContratosAbiertos, cargarTodosLosContratos, guardarVehiculo, marcarCarroFueraDeServicio, habilitarCarro,
  altaConIdFijo, nuevoIdVehiculo, CODIGO_DOCUMENTO_NO_ESTA, borrarCarro, cargarReservas,
} from '../datos.js';
import {
  MENSAJE_FALTA_EL_MOTIVO, loQueSePierdeAlBorrarElCarro, textoConfirmarBorrarElCarro, textoDeLoQueNoSePudoLeer,
} from '../nucleo/carro.js';
import { lecturaConNubeDetras } from '../nucleo/lecturas.js';
import { aviso, htmlAvisoRepetido } from '../ui.js';
import { pintarMantenimiento } from './mantenimiento.js';

/**
 * Construye el objeto vehículo para guardar, preservando campos que no vienen
 * del formulario (como fueraDeServicio). La copia local en IndexedDB se reemplaza
 * entera, así que lo que no se copia aquí desaparece de la pantalla aunque
 * siga en la nube — por eso es crítico hacer un merge.
 *
 * Ojo con lo que este merge NO decide: `guardarVehiculo` (datos.js) de un carro que ya existe lee el carro de la nube DENTRO
 * de la transacción y le pone encima lo que este objeto trae, EXCEPTO lo que tiene su propio escritor (`CAMPOS_CON_SU_PROPIO_ESCRITOR`,
 * nucleo/carro.js): `servicios[]` e `intervalos{}` (el mantenimiento) y `fueraDeServicio` y `motivoFueraDeServicio` (el taller) se quedan
 * como la nube los tiene aunque este objeto traiga los de cuando se abrió la ficha. Lo demás (placas, tipo, marca, línea, color, modelo)
 * es lo que el dueño acaba de teclear en esta pantalla, y es lo que no debe quedarse sin guardar.
 */
export function construirVehiculo(carroExistente, campos) {
  return {
    // Preservar el carro existente (si hay), luego sobreescribir con campos nuevos
    ...carroExistente,
    ...campos,
    // Garantizar que propiedad sea siempre 'Propio' en esta pantalla
    propiedad: 'Propio',
  };
}

/**
 * Lo que se le dice al dueño cuando un guardado del carro no salió. Un carro que ya no está en la flota (alguien lo quitó
 * mientras la ficha estaba abierta) trae su propia frase, porque «intenta de nuevo» no sirve: la copia de la pantalla sigue
 * apuntando a un carro que no existe. Función pura.
 */
export function textoFalloAlGuardarElCarro(error, queSeIntentaba) {
  if (error?.codigo === CODIGO_DOCUMENTO_NO_ESTA) return error.message;
  return `No se pudo ${queSeIntentaba}. Intenta de nuevo.`;
}

// El texto libre que escribe el usuario se escapa antes de entrar al HTML
// para que un "&" o un "<" sueltos no rompan la pantalla.
function esc(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// Estados visuales del carro en la lista
const ESTADOS = {
  disponible: { clase: 'es-disponible', etiqueta: 'Disponible' },
  rentado: { clase: 'es-rentado', etiqueta: 'Rentado' },
  atrasado: { clase: 'es-atrasado', etiqueta: 'Atrasado' },
  'fuera de servicio': { clase: 'es-fuera', etiqueta: 'Fuera de servicio' },
};

const el = (id) => document.getElementById(id);
const val = (id) => el(id)?.value ?? '';
const texto = (id) => val(id).trim();

// ---------- Vista: lista de carros ----------

function filaCarro(carro, info) {
  const { estado, motivo, fueraDeServicio } = info;
  const cfg = ESTADOS[estado];

  // Escapar campos de texto libre
  const placas = esc(carro?.placas || '');
  const tipo = esc(carro?.tipo || '');
  const marca = esc(carro?.marca || '');
  const linea = esc(carro?.linea || '');
  const color = esc(carro?.color || '');
  const modelo = esc(carro?.modelo || '');
  const propiedad = esc(carro?.propiedad || 'Propio');
  const dueno = esc(carro?.dueno || '');

  return `
    <tr class="${cfg.clase}" data-id="${esc(carro.id)}">
      <td><strong>${carro?.codigo || '—'}</strong></td>
      <td><a href="#/carros/${esc(carro.id)}">${placas}</a></td>
      <td>${tipo}</td>
      <td>${marca} ${linea}</td>
      <td>${color}</td>
      <td>${modelo}</td>
      <td>${propiedad}${dueno ? ` (${dueno})` : ''}</td>
      <td>
        <span class="etiqueta-estado">${cfg.etiqueta}</span>
        ${fueraDeServicio ? `<span class="etiqueta-fuera">${esc(motivo || 'Sin motivo')}</span>` : ''}
      </td>
    </tr>`;
}

/**
 * Las frases en rojo de arriba de la lista cuando una lectura falló: las mismas de la
 * pantalla principal (flota.js). «Sigue como estaba» en silencio no bastaba: sin copia
 * local y con internet caído la lista salía vacía y decía «Todavía no hay carros en la
 * flota. Agregar el primer carro» (prueba del sistema, 7 oct 2026). Función pura.
 */
export function mensajesDeFalloDeCarros({ falloFlota = false, falloContratos = false } = {}) {
  const mensajes = [];
  if (falloFlota) {
    mensajes.push('No se pudo leer la flota. Puede que falten carros o que la lista esté incompleta.');
  }
  if (falloContratos) {
    mensajes.push('No se pudieron leer los contratos. Los estados que ves pueden estar equivocados.');
  }
  return mensajes;
}

const barraDeFallo = (fallos) => {
  const mensajes = mensajesDeFalloDeCarros(fallos);
  return mensajes.length
    ? `<div class="barra-lectura-fallida">${mensajes.map((m) => `<p>${esc(m)}</p>`).join('')}</div>`
    : '';
};

/** Lo que dice la pantalla cuando no hay carros que mostrar: «no hay» y «no se pudo leer» se dicen distinto. */
export function htmlListaVaciaDeCarros({ falloFlota = false } = {}) {
  if (falloFlota) {
    return '<p class="pendiente">No se pudo leer la flota. Intenta de nuevo o revisa la conexión.</p>';
  }
  return '<p class="pendiente">Todavía no hay carros en la flota.<br>\n'
    + '        <a href="#/carros/nuevo" class="btn btn-primario">Agregar el primer carro</a></p>';
}

/** Lo que dice el formulario cuando el carro no está en la lista: «no existe» solo si la lista se leyó bien. */
export function textoCarroNoEncontrado(falloFlota) {
  return falloFlota
    ? 'No se pudo leer la flota, así que no se sabe si este carro existe. Revisa tu conexión e intenta de nuevo.'
    : 'No se encontró este carro.';
}

function dibujarLista(contenedor, flota, contratos, hoy, fallos = {}) {
  if (!flota.length) {
    contenedor.innerHTML = `
      <div class="carros-contenido">
        ${barraDeFallo(fallos)}
        ${htmlListaVaciaDeCarros(fallos)}
      </div>`;
    return;
  }

  const filas = flota
    .map((carro) => filaCarro(carro, estadoCarro(carro, contratos, hoy)))
    .join('');

  contenedor.innerHTML = `
    <div class="carros-contenido">
      <div class="carros-encabezado">
        <h1>Flota de carros</h1>
        <a href="#/carros/nuevo" class="btn btn-primario">Agregar carro</a>
      </div>
      ${barraDeFallo(fallos)}
      <table class="tabla-carros">
        <thead>
          <tr>
            <th>Código</th>
            <th>Placas</th>
            <th>Tipo</th>
            <th>Marca y línea</th>
            <th>Color</th>
            <th>Modelo</th>
            <th>Propiedad</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          ${filas}
        </tbody>
      </table>
    </div>`;

  // Click en una fila para editar
  contenedor.querySelectorAll('tbody tr').forEach((fila) => {
    fila.addEventListener('click', (ev) => {
      if (ev.target.tagName === 'A') return; // Dejar pasar clicks en links
      const id = fila.dataset.id;
      if (id) location.hash = `#/carros/${id}`;
    });
  });
}

// ---------- Vista: formulario nuevo/editar ----------

/**
 * El aviso de placas repetidas, ya dibujado (vacío si no hay nada que decir). `carroId` es el carro que se
 * está editando, si lo hay: él mismo no cuenta como repetido. Solo informa — guardar() no lo consulta, así
 * que nunca impide guardar (la regla de «no me tires avisos» es sobre su juicio de negocio, y una placa
 * repetida no es un juicio). Se exporta para probarlo sin DOM.
 */
export function htmlAvisoDePlacas({
  placas, flota, carroId, falloFlota = false,
}) {
  return htmlAvisoRepetido(avisoDeCarroRepetido({
    placas, flota, exceptoId: carroId, noSePudoLeer: falloFlota,
  }));
}

// Se exporta solo para probar que el aviso tiene dónde dibujarse, pegado al campo de las placas.
export function formularioHTML() {
  return `
    <form id="frm-carro" class="carro-forma" novalidate>
      <div class="carro-contenido">
        <div class="carro-formulario">
          <h1 id="frm-titulo">Nuevo carro</h1>

          <section class="carro-seccion">
            <h2>Datos del carro</h2>
            <div class="carro-campos">
              <label class="carro-campo">Código (se asigna automáticamente)
                <input type="text" id="frm-codigo" disabled readonly>
              </label>
              <label class="carro-campo">Placas
                <input type="text" id="frm-placas" required>
                <div id="frm-placas-repetido" class="rep-aviso" role="status" aria-live="polite" hidden></div>
              </label>
              <label class="carro-campo">Tipo de vehículo
                <input type="text" id="frm-tipo">
              </label>
              <label class="carro-campo">Marca
                <input type="text" id="frm-marca">
              </label>
              <label class="carro-campo">Línea
                <input type="text" id="frm-linea">
              </label>
              <label class="carro-campo">Color
                <input type="text" id="frm-color">
              </label>
              <label class="carro-campo">Modelo (año)
                <input type="text" id="frm-modelo">
              </label>
            </div>
          </section>

          <section class="carro-seccion" id="frm-motivo-seccion" style="display: none;">
            <h2>Fuera de servicio</h2>
            <div class="carro-campos">
              <label class="carro-campo">Motivo
                <input type="text" id="frm-motivo-display" disabled readonly>
              </label>
            </div>
          </section>

          <div class="carro-botones">
            <button type="button" id="frm-volver" class="btn">Cancelar</button>
            <button type="submit" id="frm-guardar" class="btn btn-primario">Guardar carro</button>
            <button type="button" id="frm-fuera" class="btn" style="display: none;">Marcar fuera de servicio</button>
            <button type="button" id="frm-habilitar" class="btn" style="display: none;">Volver a habilitar</button>
            <button type="button" id="frm-borrar" class="btn btn-peligro" style="display: none;">Borrar carro</button>
          </div>

          <!--
            La confirmación de borrar va DENTRO de la página, no en un diálogo del navegador: el aviso es
            largo (dice qué se pierde y qué no) y un diálogo del navegador lo corta. Esta pantalla nunca ha
            usado diálogos de página, y una prueba lo vigila.
          -->
          <section id="frm-borrar-caja" class="carro-seccion carro-borrar-caja" hidden>
            <h2>Borrar carro</h2>
            <p id="frm-borrar-texto" style="white-space: pre-line;"></p>
            <div class="carro-botones">
              <button type="button" id="frm-borrar-no" class="btn">No, dejarlo</button>
              <button type="button" id="frm-borrar-si" class="btn btn-peligro">Sí, borrar este carro</button>
            </div>
          </section>
        </div>
      </div>
    </form>`;
}

export async function dibujarFormulario(contenedor, carroId, flota, contratos, hoy, falloFlota = false, {
  falloContratos = false, alLlegarTarde = () => {},
  // LOS APARATOS, con sus valores de siempre puestos: así la ficha se puede apretar en una prueba sin
  // navegador ni Firebase, igual que las pantallas de dinero y la de sacar carro.
  //
  // Por qué hacía falta: «Borrar carro» es lo ÚNICO del sistema que no se puede deshacer, y su cableado
  // no estaba medido — una mutación que borraba el carro EQUIVOCADO dejaba las 3030 pruebas en verde.
  //
  // CUIDADO al tocar esta lista: un valor de siempre nunca puede llamarse a sí mismo
  // (`avisar = (t) => avisar(t)` revienta la pila). Ya pasó en comisiones.js; una prueba lo vigila.
  // (29 de noviembre de 2026.)
  doc = typeof document === 'undefined' ? null : document,
  avisar = aviso,
  irA = (ruta) => { location.hash = ruta; },
  preguntarElMotivo = (texto) => prompt(texto),
  leerLasReservas = cargarReservas,
  borrarElCarro = borrarCarro,
  guardarElCarro = guardarVehiculo,
  marcarFuera = marcarCarroFueraDeServicio,
  habilitarElCarro = habilitarCarro,
  acunarIdDeCarro = nuevoIdVehiculo,
} = {}) {
  // El `el` de ESTA ficha, contra el documento que le dieron. Tapa a propósito al del módulo (que va
  // contra el `document` global) para que la ficha se pueda dibujar en una pantalla de mentira.
  const el = (id) => doc.getElementById(id);
  const val = (id) => el(id)?.value ?? '';
  const texto = (id) => val(id).trim();
  const esNuevo = carroId === 'nuevo';
  let carro = null;

  if (!esNuevo) {
    carro = flota.find((c) => c.id === carroId);
    if (!carro) {
      contenedor.innerHTML = `<p class="pendiente">${esc(textoCarroNoEncontrado(falloFlota))}</p>`;
      return;
    }
  }

  contenedor.innerHTML = formularioHTML();

  // El id de un carro NUEVO se decide una vez, antes del primer intento: un reintento tras un tiempo vencido
  // cae en el mismo carro y no deja dos con las mismas placas en la flota (H-2). Editar uno que ya existe no lo usa.
  const alta = altaConIdFijo(acunarIdDeCarro);

  // Setear valores iniciales
  if (carro) {
    el('frm-titulo').textContent = 'Editar carro';
    el('frm-codigo').value = carro.codigo || '';
    el('frm-placas').value = carro.placas || '';
    el('frm-tipo').value = carro.tipo || '';
    el('frm-marca').value = carro.marca || '';
    el('frm-linea').value = carro.linea || '';
    el('frm-color').value = carro.color || '';
    el('frm-modelo').value = carro.modelo || '';

    // Mostrar motivo si está fuera de servicio
    if (carro.fueraDeServicio) {
      el('frm-motivo-seccion').style.display = 'block';
      el('frm-motivo-display').value = carro.motivoFueraDeServicio || 'Sin motivo registrado';
    }

    // Mostrar botones de fuera de servicio
    const info = estadoCarro(carro, contratos, hoy);
    const btnFuera = el('frm-fuera');
    const btnHabilitar = el('frm-habilitar');

    if (info.fueraDeServicio) {
      btnHabilitar.style.display = 'inline-block';
    } else {
      btnFuera.style.display = 'inline-block';
    }
    // «Borrar carro» solo al EDITAR uno que ya existe: uno nuevo no se borra, se cancela.
    el('frm-borrar').style.display = 'inline-block';
  }

  // Si ya hay un carro con estas placas se dice aquí mismo, debajo del campo, mientras se escribe y al abrir
  // (un carro que ya repite a otro lo muestra de una vez). Solo informa: guardar() no lo mira.
  function mostrarAvisoDePlacas() {
    const lugar = el('frm-placas-repetido');
    const html = htmlAvisoDePlacas({
      placas: texto('frm-placas'), flota, carroId: carro?.id, falloFlota,
    });
    lugar.innerHTML = html;
    lugar.hidden = !html;
  }

  // Validar y guardar
  async function guardar(ev) {
    ev.preventDefault();

    const placas = texto('frm-placas');
    if (!placas) {
      avisar('Las placas son obligatorias.', 'error');
      return;
    }

    el('frm-guardar').disabled = true;
    try {
      // Leer campos del formulario
      const campos = {
        id: carro?.id,
        codigo: carro?.codigo,
        placas,
        tipo: texto('frm-tipo'),
        marca: texto('frm-marca'),
        linea: texto('frm-linea'),
        color: texto('frm-color'),
        modelo: texto('frm-modelo'),
      };

      // Usar construirVehiculo para preservar campos del servidor
      // (fueraDeServicio, motivoFueraDeServicio, etc.)
      const vehiculo = construirVehiculo(carro || {}, campos);

      // guardarVehiculo() (datos.js) es quien de verdad asigna el código a un
      // carro nuevo (vehiculo.codigo sale vacío hasta ese momento) — por eso
      // el aviso usa lo que devuelve guardarVehiculo, no el objeto que se le
      // mandó. Antes se usaba `vehiculo.codigo`, y el primer carro que el
      // dueño daba de alta se guardaba bien pero el aviso decía "Carro
      // undefined guardado" (hallazgo importante de la revisión final).
      // `esAlta` dice si esto es un carro NUEVO o la edición de uno que ya existe. Sin eso, guardar la
      // ficha de un carro que otra computadora borró lo REVIVÍA (ver `guardarVehiculo`).
      const guardado = await guardarElCarro(await alta.paraGuardar(vehiculo), { esAlta: esNuevo });
      alta.terminada();
      avisar(`Carro ${guardado.codigo} guardado.`, 'exito');
      irA('#/carros');
    } catch (error) {
      avisar(textoFalloAlGuardarElCarro(error, 'guardar el carro'), 'error');
      console.error(error);
    } finally {
      el('frm-guardar').disabled = false;
    }
  }

  async function marcarFueraDeServicio() {
    const motivo = preguntarElMotivo('¿Por qué está fuera de servicio? (taller, golpe, revisión, etc.)');
    if (motivo === null) return; // Canceló

    const motivoTrim = motivo.trim();
    if (!motivoTrim) {
      avisar(MENSAJE_FALTA_EL_MOTIVO, 'error');
      return;
    }

    el('frm-fuera').disabled = true;
    try {
      await marcarFuera(carro.id, motivoTrim);
      avisar('Carro marcado fuera de servicio.', 'exito');
      irA('#/carros');
    } catch (error) {
      avisar(textoFalloAlGuardarElCarro(error, 'marcar el carro'), 'error');
      console.error(error);
    } finally {
      el('frm-fuera').disabled = false;
    }
  }

  async function habilitar() {
    el('frm-habilitar').disabled = true;
    try {
      await habilitarElCarro(carro.id);
      avisar('Carro habilitado de nuevo.', 'exito');
      irA('#/carros');
    } catch (error) {
      avisar(textoFalloAlGuardarElCarro(error, 'habilitar el carro'), 'error');
      console.error(error);
    } finally {
      el('frm-habilitar').disabled = false;
    }
  }

  /**
   * «Borrar carro». Es lo único del sistema que no se puede deshacer, así que antes de preguntar se lee
   * TODO lo que lo menciona para que la pregunta diga la verdad: los contratos ya los tiene la pantalla, y
   * las reservaciones se leen AQUÍ, al apretar, no al abrir la ficha. Leerlas al abrir le costaría una
   * lectura de Firebase cada vez que mira un carro, y esto se aprieta una vez al año.
   *
   * Si las reservaciones no se pueden leer no se adivina que no hay: se le dice que no se pudo saber, y él
   * decide. Una pregunta que calla lo que no sabe es peor que no preguntar. (26 de noviembre de 2026.)
   */
  /**
   * «Borrar carro», primer paso: armar el aviso y mostrarlo. Es lo único del sistema que no se puede
   * deshacer, así que antes de preguntar se lee TODO lo que menciona al carro para que el aviso diga la
   * verdad: los contratos ya los tiene la pantalla, y las reservaciones se leen AQUÍ, al apretar, no al
   * abrir la ficha. Leerlas al abrir costaría una lectura de Firebase cada vez que él mira un carro, y
   * esto se aprieta una vez al año.
   *
   * Si algo no se pudo leer NO se adivina que no hay: se le dice que la cuenta puede estar incompleta y él
   * decide. Un aviso que calla lo que no sabe es peor que no avisar. (26 de noviembre de 2026.)
   */
  async function prepararElBorrado() {
    const boton = el('frm-borrar');
    boton.disabled = true;
    try {
      let reservas = [];
      let falloReservas = false;
      try {
        const r = await leerLasReservas();
        reservas = r?.datos ?? [];
        falloReservas = Boolean(r?.fallo);
      } catch (error) {
        falloReservas = true;
        console.error('No se pudieron leer las reservaciones antes de borrar el carro:', error);
      }
      const perdida = loQueSePierdeAlBorrarElCarro(carro, { contratos, reservas });
      const incompleto = textoDeLoQueNoSePudoLeer({ contratos: Boolean(falloContratos), reservas: falloReservas });
      el('frm-borrar-texto').textContent = [textoConfirmarBorrarElCarro(carro, perdida), incompleto]
        .filter(Boolean).join('\n\n');
      el('frm-borrar-caja').hidden = false;
    } finally {
      boton.disabled = false;
    }
  }

  /** «Sí, borrar este carro»: el único lugar que de verdad borra. */
  async function borrarDeVerdad() {
    const boton = el('frm-borrar-si');
    boton.disabled = true;
    try {
      await borrarElCarro(carro.id);
      avisar(`Carro ${carro.codigo || carro.placas || ''} borrado.`.replace('  ', ' '), 'exito');
      irA('#/carros');
    } catch (error) {
      avisar(textoFalloAlGuardarElCarro(error, 'borrar el carro'), 'error');
      console.error(error);
    } finally {
      boton.disabled = false;
    }
  }

  // Eventos
  el('frm-placas').addEventListener('input', mostrarAvisoDePlacas);
  mostrarAvisoDePlacas();
  el('frm-carro').addEventListener('submit', guardar);
  el('frm-volver').addEventListener('click', () => {
    location.hash = '#/carros';
  });
  el('frm-fuera').addEventListener('click', marcarFueraDeServicio);
  el('frm-habilitar').addEventListener('click', habilitar);
  el('frm-borrar').addEventListener('click', prepararElBorrado);
  el('frm-borrar-si').addEventListener('click', borrarDeVerdad);
  el('frm-borrar-no').addEventListener('click', () => { el('frm-borrar-caja').hidden = true; });

  // El mantenimiento de este carro (§12b): solo un carro que ya existe lleva servicios. Va DEBAJO del formulario, no
  // dentro: sus botones no son los de «Guardar carro». Cuando un servicio se anota, el carro de esta pantalla pasa a ser el
  // que quedó guardado: si no, «Guardar carro» después reescribiría la lista de servicios de cuando se abrió la ficha.
  if (carro) {
    contenedor.insertAdjacentHTML('beforeend', '<section id="mantenimiento" class="mantenimiento"></section>');
    const mantenimiento = pintarMantenimiento(el('mantenimiento'), {
      carro, contratos, hoy, falloFlota, falloContratos, alCambiar: (guardado) => { carro = guardado; },
    });
    // Una lectura que llega después (la nube contestó, o falló) trae datos que pueden ser más nuevos o decir que la lectura
    // cayó: el bloque se vuelve a dibujar y la ficha sigue trabajando con el carro más reciente.
    alLlegarTarde((nuevos) => {
      const masReciente = nuevos.flota.find((c) => c.id === carro.id);
      if (masReciente) carro = masReciente;
      // Y lo que mira la FICHA misma, no solo el bloque de mantenimiento. El aviso de «Borrar carro» se
      // arma con estos contratos (`loQueSePierdeAlBorrarElCarro`), y se quedaban como los trajo la copia
      // local: con la de ayer, el aviso no veía el contrato que otra computadora abrió hoy, así que NO
      // decía «este carro está AFUERA ahora mismo» ni «tiene N contratos». Él borraba creyendo que no se
      // perdía nada, y el contrato abierto quedaba apuntando a un carro que ya no existe: `estadoCarro`
      // no lo vuelve a mostrar y nadie persigue la devolución. Lo encontró un agente adversario.
      // (27 de noviembre de 2026.)
      contratos = nuevos.contratos;
      falloContratos = nuevos.falloContratos;
      mantenimiento.actualizar({
        carro, contratos: nuevos.contratos, falloFlota: nuevos.falloFlota, falloContratos: nuevos.falloContratos,
      });
    });
  }
}

// ---------- Vista: habilitar desde la flota ----------

async function habilitarDesdeFlota(contenedor, carroId) {
  try {
    // cargarFlota/cargarContratosAbiertos devuelven { datos, fallo } (T9,
    // CRÍTICO 2 de la revisión final) — aquí solo se necesitan los datos: si
    // la lectura falló, `find` simplemente no encuentra el carro y cae en el
    // mismo aviso de error de abajo.
    const [rFlota] = await Promise.all([
      cargarFlota(),
      cargarContratosAbiertos(),
    ]);
    const flota = rFlota.datos;

    const carro = flota.find((c) => c.id === carroId);
    if (!carro) {
      aviso('No se encontró este carro.', 'error');
      location.hash = '#/carros';
      return;
    }

    // Habilitar
    await habilitarCarro(carro.id);
    aviso('Carro habilitado.', 'exito');
    location.hash = '#/carros';
  } catch (error) {
    aviso(textoFalloAlGuardarElCarro(error, 'habilitar el carro'), 'error');
    console.error(error);
    location.hash = '#/carros';
  }
}

// ---------- Punto de entrada principal ----------

let ultimoToken = 0;

/** Dibuja la pantalla de carros dentro de `contenedor`, manejando todas las vistas. */
export async function pintarCarros(contenedor, carroId) {
  const miToken = ++ultimoToken;
  const hash = location.hash;
  const sigoVigente = () => (location.hash.startsWith('#/carros') || location.hash.startsWith('#/habilitar')) && miToken === ultimoToken;

  // Si es habilitar desde la flota, manejarlo directamente
  if (hash.startsWith('#/habilitar/')) {
    await habilitarDesdeFlota(contenedor, carroId);
    return;
  }

  // Cargar datos
  let flota = [];
  let contratos = [];
  // hoyISO() (nucleo/fechas.js), no new Date().toISOString(): esta última da
  // el día en UTC, y Guatemala va seis horas atrás — de seis de la tarde en
  // adelante un carro que regresa hoy salía "Rentado" en la flota y
  // "Atrasado" aquí, un día antes de tiempo (hallazgo importante de la
  // revisión final, el mismo bug que ya se había corregido en fechas.js).
  const hoy = hoyISO();

  // Si una lectura falló, la lista lo dice (barra roja y, vacía, ni «no hay» ni «agregar
  // el primer carro»): ver mensajesDeFalloDeCarros. `r.fallo` llega también del aviso de la
  // sincronía de atrás, que puede fallar DESPUÉS de haber dibujado con la copia local.
  let falloFlota = false;
  let falloContratos = false;

  // La ficha de un carro que ya existe lee TODOS los contratos y no solo los abiertos: de sus contratos cerrados sale el
  // kilometraje del carro para el mantenimiento (`kilometrajeDelCarro`), y con solo los abiertos casi nunca está. Es la misma
  // lectura de la colección, sin el filtro. `estadoCarro` no necesita que se filtre: solo mira los que no han regresado.
  const esFicha = Boolean(carroId) && carroId !== 'nuevo';
  const cargarContratosDeEstaVista = esFicha ? cargarTodosLosContratos : cargarContratosAbiertos;

  // Lo que la ficha registra para enterarse de una lectura que llega después de haber dibujado con la copia local.
  let alLlegarTardeLaFicha = null;

  const repintar = () => {
    if (!sigoVigente()) return;
    if (hash === '#/carros') {
      dibujarLista(contenedor, flota, contratos, hoy, { falloFlota, falloContratos });
    } else if (alLlegarTardeLaFicha) {
      alLlegarTardeLaFicha({
        flota, contratos, falloFlota, falloContratos,
      });
    }
  };

  // cargarFlota/cargarContratosAbiertos devuelven { datos, fallo } (T9, CRÍTICO 2 de la
  // revisión final): `datos` cae a la copia local en vez de a un arreglo vacío inventado, y
  // `fallo` dice que la nube no contestó — se muestra, porque «sigue como estaba» en silencio,
  // con la copia local VACÍA, se leía como «todavía no hay carros».
  // Lo que cada lectura con sincronía de fondo entregó: la copia local (lo primero que devuelven) no pisa lo que la nube trajo antes de que termine
  // la espera de las demás (ver nucleo/lecturas.js).
  const lecturas = { flota: lecturaConNubeDetras(), contratos: lecturaConNubeDetras() };
  const [rFlota, rContratos] = await Promise.all([
    cargarFlota((r) => { lecturas.flota.deLaNube(r); flota = r.datos; falloFlota = r.fallo; repintar(); }),
    cargarContratosDeEstaVista((r) => { lecturas.contratos.deLaNube(r); contratos = r.datos; falloContratos = r.fallo; repintar(); }),
  ]);
  lecturas.flota.inmediata(rFlota);
  lecturas.contratos.inmediata(rContratos);
  ({ datos: flota, fallo: falloFlota } = lecturas.flota.actual);
  ({ datos: contratos, fallo: falloContratos } = lecturas.contratos.actual);

  if (!sigoVigente()) return;

  // Decidir qué vista dibujar
  if (hash === '#/carros') {
    dibujarLista(contenedor, flota, contratos, hoy, { falloFlota, falloContratos });
  } else if (carroId) {
    // Es #/carros/nuevo o #/carros/:id
    await dibujarFormulario(contenedor, carroId, flota, contratos, hoy, falloFlota, {
      falloContratos,
      alLlegarTarde: (haceAlgo) => { alLlegarTardeLaFicha = haceAlgo; },
    });
  }
}
