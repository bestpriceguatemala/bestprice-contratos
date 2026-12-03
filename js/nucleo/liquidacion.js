// Qué se le debe a cada dueño de un carro subarrendado.
//
// La pregunta del dueño del negocio es «¿cuánto le debo a Fulano?», y Fulano
// suele tener varios carros. Este archivo la contesta sin tocar pantalla: la
// lista de dueños, la ficha de uno y el comprobante que se imprime le preguntan
// aquí, una sola vez, qué contratos se le pagan y cuánto suman. Ninguna
// pantalla vuelve a filtrar ni a sumar por su cuenta — este proyecto ya perdió
// cinco vueltas de revisión por reglas escritas en dos lugares.
//
// Solo se le paga al dueño de un contrato ya CERRADO (diseño de liquidación,
// §2 y §3). Un contrato abierto todavía puede cambiar de monto — días de
// atraso, daños — y pagarle antes sería pagar sobre una cifra que se mueve.
import { q, suma } from './dinero.js';
import { resumen } from './contrato.js';
import { estadoContrato } from './estados.js';

// Lo que se lee cuando un contrato de carro ajeno no trae ningún nombre de
// dueño. Existe para que ese contrato tenga un grupo donde aparecer: sin él
// habría que dejarlo fuera, y un monto fuera de la vista es el error más caro
// de este archivo.
const SIN_NOMBRE = 'Sin dueño anotado';

/** Orden por código de caracteres: total y siempre igual, sin depender del idioma. */
const porCodigo = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * ¿Es un contrato de carro ajeno? Se pregunta por `ajeno`, la marca que
 * escribe "Sacar carro" (construirContrato), y no por `subarriendo`: el costo
 * del dueño se va a mover a `privado/dinero` y `subarriendo` deja de ser una
 * señal confiable de que el carro es ajeno.
 */
function esDeCarroAjeno(c) {
  return Boolean(c?.ajeno);
}

/**
 * Lo que costó el subarriendo: costo por día del dueño × (días + días de
 * atraso). Los días de atraso también se le pagan: el carro estuvo fuera esos
 * días. Nunca negativo, y 0 para un carro propio o sin costo por día.
 *
 * No repite la fórmula: la toma de `resumen()`, que ya la usa para la
 * utilidad del contrato. Si vivieran dos copias, el día que cambie de dónde se
 * lee el costo por día (ADR-002) una de las dos se quedaría atrás y el dueño
 * vería una utilidad y una deuda calculadas sobre costos distintos.
 */
export function costoDelSubarriendo(contrato) {
  return Math.max(0, resumen(contrato).costoSubarriendo);
}

/**
 * ¿Se le puede pagar al dueño por este contrato? Sí cuando es de carro ajeno
 * y `estadoContrato` dice 'cerrado'.
 *
 * Le pregunta a `estadoContrato` en vez de decidir "cerrado" por su cuenta:
 * cerrado ya exige saldo saldado y garantía liberada, y esa regla tiene un
 * solo dueño (estados.js). Es lo que el dueño del negocio pidió con sus
 * palabras: solo paga de contratos «ya cerrados con el precio final».
 */
export function esPagableAlDueno(contrato) {
  return esDeCarroAjeno(contrato) && estadoContrato(contrato) === 'cerrado';
}

/** Cómo se llama lo que llegó, para el mensaje de error (`typeof null` es 'object'). */
const queLlego = (valor) => (valor === null ? 'null' : typeof valor);

/**
 * ¿Este pago a un dueño se anuló? Es la marca `anulado` que le pone `anularPagoDueno`
 * (datos.js), con el mismo nombre que ya usa un pago del cliente (§7b).
 *
 * Un pago anulado NO desaparece: conserva su número, su monto y sus rentas, y se
 * sigue viendo en «Ya pagado» — el dueño del carro tiene el papel con ese número.
 * Lo único que cambia es aquí: ya no cuenta como pagado. Es el mismo lugar único
 * que `resumen()` es para un pago del cliente; ninguna pantalla vuelve a decidirlo.
 */
export function pagoAnulado(pago) {
  return Boolean(pago?.anulado);
}

/**
 * Lo que se DESCONTÓ en un pago a un dueño (`descuento`, §7b): la parte de las rentas que ese pago
 * cubre y que no se entregó, porque ya se le había pagado de más antes y se saldó contra eso.
 * Nunca negativo ni mayor que el `monto` del pago, y 0 en un pago que no lo trae (los de antes de
 * existir el descuento): un campo dañado no puede hacer que un pago entregue MÁS de lo que vale ni
 * que haya más «descontado» del que el pago contiene.
 */
export function descuentoDelPago(pago) {
  const monto = Math.max(0, q(pago?.monto));
  return Math.min(Math.max(0, q(pago?.descuento)), monto);
}

/**
 * Lo que de verdad salió de las manos de él con ese pago: `monto − descuento`. Es lo que dice «Total
 * pagado» en el comprobante y la cifra de «Ya pagado»; `monto`, en cambio, es lo que suman las rentas
 * (ver `construirPagoDueno`), y es lo que comparan los grupos. Una sola resta, aquí: ninguna pantalla
 * la repite.
 */
export function entregadoDelPago(pago) {
  return suma(pago?.monto, -descuentoDelPago(pago));
}

/**
 * ¿El `descuento` que trae un pago es imposible? Ausente, vacío o cero no lo es (un pago de antes del
 * descuento, o sin él). Lo es uno que no es un número, uno negativo, o uno mayor que el `monto` del pago:
 * `guardarPagoDueno` no deja guardar los dos últimos, así que verlos en un pago guardado quiere decir que el
 * documento se tocó o se dañó.
 *
 * `descuentoDelPago` ya no se deja engañar por un campo así (lo recorta, para que nunca entregue más de lo
 * que vale el pago), pero recortar es lo que conviene a una cuenta, no a un papel que sale de la empresa: el
 * comprobante de un pago con un descuento imposible diría una cifra entregada que nadie decidió. Quien
 * imprime pregunta aquí, y no imprime.
 */
export function descuentoInvalido(pago) {
  const crudo = pago?.descuento;
  if (crudo === undefined || crudo === null || crudo === '') return false;
  // Un número o un texto con un número: otra cosa (una lista, un objeto) `Number()` la volvería un monto sin serlo.
  if (typeof crudo !== 'number' && typeof crudo !== 'string') return true;
  const n = Number(crudo);
  return !Number.isFinite(n) || n < 0 || q(n) > q(pago?.monto);
}

/**
 * Lo que suman VARIOS pagos a un dueño: `monto` (lo que cubren), `descuento` (la parte de eso que no se
 * entregó) y `entregado` (lo que de verdad salió de sus manos). Es la suma de todo lo anterior hecha una sola
 * vez: los grupos de pagos la usan para `pagado` y `descuento`, y el comprobante para decir «en total, por
 * estas rentas…» cuando un pago completa a otros. Ninguna pantalla suma pagos por su cuenta.
 *
 * LANZA si no recibe una lista: igual que el resto de este archivo, «no llegó» no es «nada pagado».
 */
export function totalesDePagos(pagos) {
  if (!Array.isArray(pagos)) {
    throw new TypeError(
      `liquidacion: «pagos» debe ser una lista y llegó ${queLlego(pagos)}. Sin ella no se sabe cuánto se pagó, `
      + 'y sumar nada diría «no se le ha pagado» cuando quizá sí.',
    );
  }
  return {
    monto: suma(...pagos.map((p) => p?.monto)),
    descuento: suma(...pagos.map(descuentoDelPago)),
    entregado: suma(...pagos.map(entregadoDelPago)),
  };
}

/**
 * Los pagos que de verdad cuentan: sin repetidos y sin los anulados. Es por donde
 * entran los pagos a toda la cuenta, así «qué rentas ya se pagaron» y «contra qué se
 * compara lo que cuestan hoy» (`gruposDePago`) parten de la misma lista y no pueden
 * contradecirse.
 *
 * LANZA si `pagos` no es una lista, o si el `contratos` de algún pago no lo es —
 * también el de uno anulado. No devuelve una lista vacía «por si acaso»: vacío y
 * fallido no son lo mismo. Si la lectura de `pagosDueno` falló y aquí se leyera
 * como «nadie ha cobrado», cada contrato ya pagado reaparecería como deuda y el
 * dueño del negocio le pagaría dos veces a quien ya le pagó. Una función del
 * núcleo no puede saber si la lectura falló, así que no adivina: un error fuerte
 * se ve y se arregla, una deuda inflada en silencio se paga. (La misma regla que
 * evitó pintar una lectura fallida de la flota como «todos disponibles».)
 *
 * Los repetidos se quitan ANTES de mirar quién está anulado: si el mismo pago llega
 * dos veces —la copia vieja y la que se anuló después—, gana la de `actualizado`
 * más nuevo (la regla de `sinIdsRepetidos`), que es la anulada. Al revés, la copia
 * vieja haría que un pago anulado siguiera cubriendo sus rentas.
 *
 * Una lista vacía sí es válida: significa que no se le ha pagado a nadie.
 */
function pagosVigentes(pagos) {
  if (!Array.isArray(pagos)) {
    throw new TypeError(
      `liquidacion: «pagos» debe ser una lista y llegó ${queLlego(pagos)}. Sin ella no se sabe qué ya se pagó, `
      + 'y suponer que nada está pagado inflaría lo que se le debe a cada dueño.',
    );
  }
  for (const pago of pagos) {
    if (!Array.isArray(pago?.contratos)) {
      throw new TypeError(
        `liquidacion: el «contratos» de un pago a dueño debe ser una lista y llegó ${queLlego(pago?.contratos)}. `
        + 'Un pago dañado no se lee como «no cubre nada».',
      );
    }
  }
  return sinIdsRepetidos(pagos).filter((pago) => !pagoAnulado(pago));
}

/**
 * La lista de contratos, o un error si no es una lista. Es la otra mitad de
 * `pagosVigentes` y la que más importa no ablandar.
 *
 * Si `contratos` no llegó (la lectura falló) y aquí se leyera como «no hay
 * ninguno», la pantalla diría «no le debes nada a nadie» con toda confianza. Un
 * total inflado hace que el dueño del negocio se detenga y revise, porque más o
 * menos sabe cuánto debe; «estás a mano con todos» es una buena noticia y las
 * buenas noticias nadie las audita: cerraría la pantalla tranquilo y un dueño
 * se quedaría sin su pago un mes. El silencio es la dirección peligrosa. Por
 * eso no se devuelve `[]` por cortesía: que alguien lo «arregle» a un valor por
 * defecto amable es volver a poner el error donde más cuesta.
 *
 * Una lista vacía de verdad sí es válida: no hay contratos de carro ajeno.
 */
function exigirContratos(contratos) {
  if (!Array.isArray(contratos)) {
    throw new TypeError(
      `liquidacion: «contratos» debe ser una lista y llegó ${queLlego(contratos)}. Sin ella no se sabe qué se le debe `
      + 'a nadie, y suponer que no hay ninguno diría «no le debes nada» cuando quizá sí.',
    );
  }
  return contratos;
}

/**
 * La lista de contratos sin ids repetidos (M3 de la revisión de las Tareas 6 y 7,
 * y Minor 1 de la de la Tarea 8): un contrato que llega dos veces — una pantalla
 * que junta dos lecturas de rangos de fechas que se traslapan — contaría doble en
 * el total y dos veces en la lista de rentas, y la cifra que se ve no coincidiría
 * con la deuda (con `[M1, M2, M1]` la lista decía «3 · Q4,200.00» sobre una deuda
 * de Q3,000.00 en dos rentas, sin la marca de «incompleto»). Se quitan AQUÍ, en
 * la cuenta, que es lo que se ve y lo que se paga: así la pantalla, el pago y el
 * comprobante parten de las mismas rentas.
 *
 * De dos copias del mismo id queda la de `actualizado` más nuevo (la regla de
 * `mezclar`, cache.js; si empatan, la primera), en el lugar de la primera
 * aparición. Los que no traen id pasan tal cual: no se pueden marcar, así que no
 * pueden entrar a un pago.
 *
 * Una lista que no es lista se devuelve igual: quien lanza es `exigirContratos`.
 */
export function sinIdsRepetidos(contratos) {
  if (!Array.isArray(contratos)) return contratos;
  const lugarDe = new Map();
  const lista = [];
  for (const c of contratos) {
    if (!c?.id) {
      lista.push(c);
    } else if (!lugarDe.has(c.id)) {
      lugarDe.set(c.id, lista.length);
      lista.push(c);
    } else if (Number(c.actualizado || 0) > Number(lista[lugarDe.get(c.id)].actualizado || 0)) {
      lista[lugarDe.get(c.id)] = c;
    }
  }
  return lista;
}

/**
 * Los pagos de una cuenta, juntos por las rentas que comparten, y lo que sus
 * rentas suman HOY contra lo que esos pagos suman. Es la pregunta que el
 * comprobante ya se hacía por su cuenta (`totalSeleccionado(rentas) !== pago.monto`),
 * hecha aquí una sola vez para que la ficha, la lista y el papel la contesten igual.
 *
 * Un pago normal es un grupo de un solo pago. Un grupo tiene más de uno cuando
 * se pagó una diferencia (ver `cuentaDeDueno`): ese segundo pago cubre las mismas
 * rentas que el primero, así que los dos son UNA misma deuda que se fue pagando
 * en dos partes, y se comparan juntos contra lo que esas rentas cuestan ahora.
 * Comparar cada pago por separado haría que el primero siguiera «debiendo» para
 * siempre aunque la diferencia ya se hubiera pagado.
 *
 * Cada grupo es `{ contratos, pagos, pagado, descuento, ahora, cierra, completo, diferencia }`:
 * - `contratos`: las rentas de ESTA cuenta que esos pagos cubren.
 * - `pagos`: del más antiguo al más nuevo (por número de comprobante).
 * - `pagado`: lo que suman los `monto` guardados. Cuenta lo que se DESCONTÓ igual que lo entregado: una
 *   renta de Q1,200 pagada con Q600 y un descuento de Q600 está pagada, no a medias. El descuento
 *   salda un pago de más anterior (ver `pagadoDeMas`), no deja esta renta debiendo.
 * - `descuento`: de ese `pagado`, lo que fue descuento (`descuentoDelPago`). No cambia `diferencia`.
 * - `ahora`: lo que esas rentas cuestan hoy, con `costoDelSubarriendo` — la
 *   misma fórmula de siempre — y SIN preguntar si están cerradas. Si una renta
 *   se reabrió porque se corrigió su cierre y el cliente todavía no paga los
 *   días de más, el dueño del carro ya tiene derecho a ellos: no verlos hasta
 *   que el cliente pague sería leer como cero una deuda que ya existe.
 * - `cierra`: si TODAS esas rentas están cerradas (`esPagableAlDueno`). De esto
 *   depende solo si la diferencia se puede pagar ya, igual que una renta
 *   cualquiera: solo se paga lo cerrado.
 * - `completo`: si TODAS las rentas que esos pagos cubren están en esta cuenta. Un pago
 *   que cubre una renta que ya no está (o que es de otro dueño) trae su `monto` entero
 *   pero `ahora` solo cuenta las que sí están: la comparación no es de lo mismo contra
 *   lo mismo, y no se puede decir que se pagó de más (ver `pagadoDeMas`).
 * - `diferencia`: `ahora - pagado`. Positiva es deuda nueva con el dueño del
 *   carro; negativa, que se le pagó de más, y eso no es una deuda (pero sí se
 *   ve: ver `pagadoDeMas`).
 *
 * Un pago que llega repetido (misma `id`) cuenta una sola vez: si contara dos,
 * `pagado` se inflaría y una deuda real se leería como saldada.
 *
 * Recibe los pagos VIGENTES (`pagosVigentes`): uno anulado ya no pagó nada, así que ni
 * suma a `pagado` ni junta rentas en un grupo. Si se anula el pago de una diferencia, el
 * grupo vuelve a ser el del pago original y la diferencia reaparece; si se anula el
 * original y queda el de la diferencia, el grupo se compara contra lo que ese solo pagó.
 */
function gruposDePago(contratos, pagos) {
  const porId = new Map(contratos.filter((c) => c?.id).map((c) => [c.id, c]));
  const padre = new Map();
  const raiz = (id) => {
    let r = id;
    while (padre.get(r) !== r) r = padre.get(r);
    return r;
  };
  const relevantes = [];
  for (const pago of sinIdsRepetidos(pagos)) {
    const pedidos = new Set(pago.contratos.filter(Boolean));
    const ids = [...pedidos].filter((id) => porId.has(id));
    if (ids.length === 0) continue;
    // `completo`: de las rentas que este pago cubre, ninguna falta en esta cuenta (ver `pagadoDeMas`).
    relevantes.push({ pago, ids, completo: ids.length === pedidos.size });
    for (const id of ids) if (!padre.has(id)) padre.set(id, id);
    for (const id of ids.slice(1)) padre.set(raiz(id), raiz(ids[0]));
  }

  const grupos = new Map();
  for (const { pago, ids, completo } of relevantes) {
    const clave = raiz(ids[0]);
    if (!grupos.has(clave)) grupos.set(clave, { ids: new Set(), pagos: [], completo: true });
    const grupo = grupos.get(clave);
    for (const id of ids) grupo.ids.add(id);
    grupo.pagos.push(pago);
    grupo.completo = grupo.completo && completo;
  }

  return [...grupos.values()].map((g) => {
    const enGrupo = contratos.filter((c) => c?.id && g.ids.has(c.id));
    const ordenados = [...g.pagos].sort((a, b) => (
      (Number(a.numero) || 0) - (Number(b.numero) || 0) || porCodigo(String(a.id ?? ''), String(b.id ?? ''))
    ));
    const { monto: pagado, descuento } = totalesDePagos(ordenados);
    const ahora = suma(...enGrupo.map(costoDelSubarriendo));
    return {
      contratos: enGrupo,
      pagos: ordenados,
      pagado,
      descuento,
      ahora,
      cierra: enGrupo.every(esPagableAlDueno),
      completo: g.completo,
      diferencia: suma(ahora, -pagado),
    };
  }).sort((a, b) => (
    (Number(a.pagos[0].numero) || 0) - (Number(b.pagos[0].numero) || 0)
    || porCodigo(a.contratos[0].id, b.contratos[0].id)
  ));
}

/**
 * La cuenta con un dueño: las listas y el total, ya separadas para que la
 * pantalla solo las dibuje.
 *
 * - `porPagar`: cerrados y todavía no cubiertos por un pago. Suman al total.
 * - `aunNoCierra`: del dueño, sin pagar, pero todavía no cerrados (el carro
 *   sigue afuera, o falta cobrar el saldo, o liberar la garantía). Se ven,
 *   pero no se pueden marcar ni suman.
 * - `pagados`: cubiertos por un pago (`pagos[].contratos` guarda sus ids).
 *   Se revisan primero: un contrato ya pagado sigue pagado aunque después
 *   cambie de estado, y nunca debe volver a pagarse completo.
 *
 *   Un pago ANULADO (`pagoAnulado`) no cubre nada: sus rentas vuelven a
 *   `porPagar` (o a `aunNoCierra` si ya no cierran) y la deuda reaparece donde
 *   él la ve. El pago sigue existiendo —con su número y su monto, que ese dueño
 *   ya tiene en un papel— pero ya no cuenta como pagado, aquí y en los grupos.
 * - `diferencias`: lo que se le debe de más por rentas YA PAGADAS cuyo monto
 *   creció después del pago (se corrigió el cierre y el carro estuvo más días
 *   afuera). Una por grupo de pagos (ver `gruposDePago`):
 *   `{ clave, contratos, pagos, pagado, ahora, diferencia }`, con `diferencia`
 *   siempre positiva. Suman al total y se pueden marcar para pagarlas.
 *
 *   NO se doblan dentro del pago original: el comprobante de ese pago ya está
 *   en manos del dueño del carro y dice otra cifra, y cambiarlo a escondidas
 *   no le diría a nadie que hay algo nuevo. La diferencia es una deuda aparte,
 *   que se paga con su propio pago (y su propio comprobante) sobre las mismas
 *   rentas, y entonces el grupo vuelve a cuadrar.
 *
 *   Esta es la dirección peligrosa: un monto que BAJA después de pagado no le
 *   debe nada a nadie (se pagó de más), pero uno que SUBE se leía como Q0.00 —
 *   una deuda real que nadie ve, porque «estás a mano» es una buena noticia y
 *   las buenas noticias nadie las audita. Solo las que suben aparecen aquí. Las que
 *   bajan no son deuda y NO se descuentan de nada solas, pero tampoco se pierden de
 *   vista: ver `pagadoDeMas`.
 * - `diferenciasSinCerrar`: lo mismo, cuando alguna de las rentas del grupo no
 *   está cerrada (se corrigió el cierre y el cliente todavía debe los días de
 *   más). Se ven, pero no se pueden marcar ni suman al total, igual que
 *   `aunNoCierra`: todavía puede cambiar de monto.
 * - `totalDiferencias`: lo que suman `diferencias`, para quien tenga que decir
 *   cuánto de `totalPorPagar` viene de ahí y no lo sume por su cuenta.
 * - `gruposDePago`: todos los grupos de pagos de la cuenta, con o sin
 *   diferencia, para quien necesite saber qué otros pagos comparten rentas con
 *   uno (el comprobante).
 * - `totalPorPagar`: lo que se le debe AHORA: las rentas por pagar más las
 *   diferencias. Una sola cifra, para que ninguna pantalla se olvide de sumar
 *   la mitad.
 * - `sinCostoAnotado`: ids de los contratos (de cualquiera de las tres
 *   listas, en el orden en que llegaron) cuyo costo por día del dueño es 0.
 *   El campo de costo no es obligatorio: vacío queda en 0, y la fila diría
 *   «Q0.00» igual que un costo de verdad en cero. Con esto la pantalla puede
 *   decir «sin costo anotado» en vez de pasar por buena una cifra que nadie
 *   escribió. El contrato sigue en su lista y no cambia el total.
 *
 * `pagos` y `contratos` DEBEN ser listas (ver `pagosVigentes` y
 * `exigirContratos`): si no llegaron, esto lanza. Pagos ausentes contarían como
 * «sin pagar» lo que quizá ya se pagó; contratos ausentes dirían «no se le debe
 * nada» a quien quizá sí se le debe.
 *
 * `contratos` ya vienen de un solo dueño. Un contrato de carro propio que se
 * colara no le debe nada a nadie, así que no aparece en ninguna lista. Un
 * contrato que llegue repetido cuenta una sola vez (ver `sinIdsRepetidos`).
 */
export function cuentaDeDueno({ contratos, pagos } = {}) {
  const vigentes = pagosVigentes(pagos);
  const cubiertos = new Set(vigentes.flatMap((p) => p.contratos.filter(Boolean)));
  const porPagar = [];
  const aunNoCierra = [];
  const pagados = [];
  const sinCostoAnotado = [];
  const ajenos = [];

  for (const c of sinIdsRepetidos(exigirContratos(contratos))) {
    if (!esDeCarroAjeno(c)) continue;
    ajenos.push(c);
    // Se pregunta por el costo ya calculado, no por `subarriendo.costoDia`:
    // así, cuando el costo se mueva a `privado/dinero` (ADR-002), esta marca
    // lo sigue sin que nadie la toque.
    if (costoDelSubarriendo(c) === 0) sinCostoAnotado.push(c.id);
    if (cubiertos.has(c.id)) pagados.push(c);
    else if (esPagableAlDueno(c)) porPagar.push(c);
    else aunNoCierra.push(c);
  }

  const grupos = gruposDePago(ajenos, vigentes);
  // Con los ids de las rentas en la clave, y no con los de los pagos: no cambia
  // cuando se paga una parte, y no se parece a ningún id de contrato (para marcarla
  // en la misma lista que las rentas).
  const comoDiferencia = (g) => ({
    clave: `dif:${g.contratos.map((c) => c.id).sort(porCodigo).join('+')}`,
    contratos: g.contratos,
    pagos: g.pagos,
    pagado: g.pagado,
    ahora: g.ahora,
    diferencia: g.diferencia,
  });
  const crecidos = grupos.filter((g) => g.diferencia > 0);
  const diferencias = crecidos.filter((g) => g.cierra).map(comoDiferencia);
  const diferenciasSinCerrar = crecidos.filter((g) => !g.cierra).map(comoDiferencia);
  const totalDiferencias = suma(...diferencias.map((d) => d.diferencia));

  return {
    porPagar,
    aunNoCierra,
    pagados,
    diferencias,
    diferenciasSinCerrar,
    gruposDePago: grupos,
    totalDiferencias,
    totalPorPagar: suma(...porPagar.map(costoDelSubarriendo), totalDiferencias),
    sinCostoAnotado,
  };
}

/**
 * Lo que `pagadoDeMas`, `descuentoMaximo` y `descuentoSinRespaldo` exigen para no mentir: la cuenta de
 * `cuentaDeDueno` y la lista (aunque vacía) de rentas cuyo costo no se pudo leer. `undefined` no es
 * «todo se leyó bien», es «no sé»: comparar contra un costo que no se leyó inventaría un pago de más.
 */
function exigirCuentaYCostos(cuenta, costoSinLeer) {
  if (!Array.isArray(cuenta?.gruposDePago) || !Array.isArray(cuenta?.sinCostoAnotado)) {
    throw new TypeError(
      `liquidacion: «cuenta» debe ser la que devuelve cuentaDeDueno y llegó ${queLlego(cuenta)}. `
      + 'Sin ella no se sabe qué se pagó, y suponer que nada sobra diría «estás a mano» cuando quizá no.',
    );
  }
  if (!Array.isArray(costoSinLeer)) {
    throw new TypeError(
      `liquidacion: «costoSinLeer» debe ser una lista (la que devuelve cargarContratosParaDinero, aunque vacía) y llegó ${queLlego(costoSinLeer)}. `
      + 'Sin ella no se sabe qué costos faltan, y comparar contra un costo que no se leyó inventaría un pago de más.',
    );
  }
}

/**
 * El pago de más de una cuenta con los DESCUENTOS ya aplicados: la única cuenta de «cuánto se le pagó de
 * más y todavía no se le ha descontado», de la que salen la línea de la ficha, el tope de lo que se puede
 * descontar y lo que se descontó sin tener de dónde. Ninguna de las tres la calcula por su lado.
 *
 * Primero, cada grupo de pagos que está pasado (`diferencia < 0`) y de fiar (sus costos se leen, está
 * completo) dice cuánto: `pagado - ahora`. Después, TODO lo descontado en los pagos de la cuenta
 * (`grupo.descuento`, de los pagos vigentes) se reparte entre esos grupos, del comprobante más viejo al
 * más nuevo, hasta agotarse. Un descuento no apunta a un comprobante en particular —él descuenta «lo que
 * ya le pagué de más»—, así que se reparte con una regla fija que no depende del orden en que llegaron
 * los datos. Lo que queda en cada grupo es lo que la ficha dice.
 *
 * Todo sale de los pagos VIGENTES: si se anula el pago que descontó, su descuento deja de repartirse y el
 * pago de más reaparece entero; si se anula el que había pagado de más, ese grupo desaparece. Y como
 * lo que se descuenta sale de lo repartido y no se vuelve a sumar en otro lado, la cifra de la ficha, el
 * tope del descuento y lo entregado no pueden irse cada una por su lado.
 *
 * `sinRespaldo` es lo que queda de lo descontado después de repartir: se descontó más de lo que hoy hay
 * pagado de más. Pasa si se anuló el pago que había pagado de más, o si esa renta volvió a subir de monto.
 * Es plata que ese dueño NO recibió: entregaron menos de lo que costaban las rentas, y el resto ya no
 * tiene de dónde salir. Con un grupo en el que no se puede confiar (costo sin leer o sin anotar, o un pago
 * que cubre una renta que ya no está) no se afirma nada y vale 0: ese grupo podría ser justo el que lo
 * respalda, y decir «te falta pagarle» sobre un dato que no se sabe es inventar una deuda.
 */
function pagadoDeMasNeto(cuenta, costoSinLeer) {
  exigirCuentaYCostos(cuenta, costoSinLeer);
  const dudosas = new Set([...cuenta.sinCostoAnotado, ...costoSinLeer]);
  const deFiar = (g) => g.completo && !g.contratos.some((c) => dudosas.has(c.id));
  let porRepartir = suma(...cuenta.gruposDePago.map((g) => g.descuento));
  const lineas = [];
  for (const g of cuenta.gruposDePago) {
    if (!(g.diferencia < 0 && deFiar(g))) continue;
    const bruto = suma(g.pagado, -g.ahora);
    const descontado = Math.min(porRepartir, bruto);
    porRepartir = suma(porRepartir, -descontado);
    if (descontado < bruto) {
      lineas.push({
        contratos: g.contratos,
        pagos: g.pagos,
        pagado: g.pagado,
        descuento: g.descuento,
        ahora: g.ahora,
        bruto,
        descontado,
        deMas: suma(bruto, -descontado),
      });
    }
  }
  return { lineas, sinRespaldo: cuenta.gruposDePago.every(deFiar) ? porRepartir : 0 };
}

/**
 * Lo que se le pagó de MÁS a un dueño (H-7 de la prueba del sistema del 7 de octubre), y todavía no se
 * le ha descontado.
 *
 * Una renta que se corrige HACIA ABAJO después de pagada deja de costar lo que se
 * pagó: se pagaron Q2,100 y hoy la renta suma Q1,500. «Lo que baja después de pagado
 * no es deuda» (`1b4f748`) sigue siendo cierto y la cuenta no lo cuenta como deuda ni
 * descuenta nada SOLA —decide él si lo descuenta del próximo pago (`descuento`, que se anota al
 * registrar el pago) o lo pide de vuelta—, pero un pago de más que ninguna pantalla dice es plata
 * que no se recupera: «estás a mano» es una buena noticia y las buenas noticias nadie las audita.
 * Esto es lo que la ficha del dueño le enseña.
 *
 * No suma nada por su cuenta: parte de los grupos de `cuentaDeDueno` (`gruposDePago`),
 * que ya comparan lo que suman los `monto` guardados (`pagado`) contra lo que esas
 * rentas cuestan hoy (`ahora`). Es la misma pregunta que se hace el comprobante con un
 * pago, así que la ficha y el papel no pueden contestarla distinto. Y como esos grupos
 * salen de los pagos VIGENTES, un pago anulado (H-6) no cuenta: sus rentas volvieron a
 * «por pagar» y su dinero está deshecho, no sobra.
 *
 * Los descuentos YA hechos (`pagadoDeMasNeto`) se restan aquí: una vez que descontó los Q600, la línea
 * desaparece; con un descuento parcial queda lo que falta. Si no se restaran, la ficha seguiría diciendo
 * que se le debe devolver algo que ya se descontó, y lo descontaría dos veces.
 *
 * Cada una es `{ contratos, pagos, pagado, descuento, ahora, bruto, descontado, deMas }`, con `deMas` siempre
 * positivo (`bruto - descontado`), una por grupo de pagos, en el orden de los grupos:
 * - `descuento`: de lo `pagado`, lo que fue descuento en los propios pagos de este grupo.
 * - `bruto`: lo que se pagó de más antes de descontar nada (`pagado - ahora`).
 * - `descontado`: lo que ya se descontó de ESTE pago de más, en pagos posteriores.
 *
 * NO dice que se pagó de más cuando la comparación no es de fiar, porque entonces diría
 * una cifra falsa con toda confianza:
 * - alguna renta del grupo no tiene un costo en el que confiar: sin costo anotado
 *   (`sinCostoAnotado`; cuesta Q0.00 aunque no sea cierto) o con el costo sin leer
 *   (`costoSinLeer`, lo que devuelve `cargarContratosParaDinero`). `ahora` saldría muy
 *   bajo y casi todo lo pagado parecería de más;
 * - alguna renta que el pago cubre ya no está en esta cuenta (`completo`).
 *
 * `costoSinLeer` es obligatorio y DEBE ser una lista (aunque vacía), igual que en el
 * comprobante: `undefined` no es «todo se leyó bien», es «no sé». LANZA si no lo es, o
 * si `cuenta` no es la de `cuentaDeDueno`.
 */
export function pagadoDeMas(cuenta, costoSinLeer) {
  return pagadoDeMasNeto(cuenta, costoSinLeer).lineas;
}

/**
 * Lo que dicen las líneas de `pagadoDeMas`, sumado: todo lo que se le pagó de más y aún no se descontó.
 * Es el tope de lo que se puede descontar en total (`descuentoMaximo`), así que la ficha y el campo del
 * descuento hablan de la misma cifra.
 */
export function totalPagadoDeMas(cuenta, costoSinLeer) {
  return suma(...pagadoDeMas(cuenta, costoSinLeer).map((l) => l.deMas));
}

/**
 * Lo más que se puede DESCONTAR al registrar un pago de lo marcado: lo que se le pagó de más y aún no se
 * le ha descontado (`totalPagadoDeMas`), y nunca más de lo que suman las rentas que se marcaron.
 *
 * ESTE TOPE ES LA REGLA. Un descuento rebaja lo que entrega ahora, y si pudiera escribirse a mano sin
 * límite, un Q5,000 contra un pago de más de Q600 le quitaría al dueño del carro plata que de verdad se le
 * debe, y el comprobante lo diría como si fuera cierto: una deuda real borrada con un número tecleado.
 * Por eso lo descontable no sale de lo que él escribe sino de lo que se pagó de más, que ya está en los
 * pagos. Y por eso es 0 cuando no hay un pago de más de fiar (costo sin leer o sin anotar, una renta que ya
 * no está): sin saber cuánto sobra no se descuenta nada.
 *
 * `idsMarcados` son los de `elegirParaPago` (rentas por pagar y claves «dif:…»). `costoSinLeer` es
 * obligatorio, como en `pagadoDeMas`.
 */
export function descuentoMaximo(cuenta, costoSinLeer, idsMarcados) {
  const sobra = totalPagadoDeMas(cuenta, costoSinLeer);
  return Math.min(sobra, elegirParaPago(cuenta, idsMarcados).monto);
}

/**
 * Lo que se descontó de MÁS: descuentos en pagos vigentes que ya no tienen un pago de más que los
 * respalde (ver `pagadoDeMasNeto`). Es 0 casi siempre. No es un pago de más (ese es de él) sino lo
 * contrario: ese dueño recibió menos de lo que costaban sus rentas, y la cuenta de «por pagar» no lo ve
 * porque las rentas están pagadas. Sale aquí para que la ficha lo diga en vez de dejarlo en Q0.00.
 */
export function descuentoSinRespaldo(cuenta, costoSinLeer) {
  return pagadoDeMasNeto(cuenta, costoSinLeer).sinRespaldo;
}

/**
 * Una entrada por dueño, con su cuenta ya armada, de la que más se le debe a
 * la que menos.
 *
 * La clave de agrupación es `duenoId` cuando el contrato lo trae, y el texto
 * de `carroAjeno.dueno` cuando no. Los contratos de antes de que los dueños
 * fueran una lista solo tienen ese texto, y agruparlos por `duenoId` los
 * dejaría a todos fuera: el dueño del negocio vería un total menor de lo que
 * de verdad debe y creería estar a mano con alguien a quien todavía le debe.
 * Es preferible un grupo desordenado a un monto que desaparece.
 *
 * Cada entrada es `{ duenoId, nombre, sinEnlazar, cuenta }`:
 * - `sinEnlazar` es `true` (y `duenoId` es `null`) cuando el grupo sale del
 *   texto escrito a mano: es la señal para que la pantalla ofrezca enlazarlo
 *   a un dueño de la lista.
 * - `nombre` es el que se escribió en el contrato ese día, tal cual pero sin
 *   espacios sobrantes. En un grupo enlazado es solo un respaldo: la pantalla
 *   muestra el nombre del registro del dueño, que es el que se puede corregir.
 *   Si el mismo dueño tiene varios textos escritos, el respaldo es el menor de
 *   ellos, no «el del primer contrato»: así no cambia con el orden en que
 *   llegaron los contratos, y con él no cambia el lugar del dueño en la lista.
 *
 * No se adivina que dos textos distintos ('Don Mario', 'Mario López') son la
 * misma persona: quedan como dos grupos, visibles, hasta que el dueño los
 * enlace. Unir a dos personas por error contagiaría una deuda a quien no la
 * tiene; un grupo de más solo es un desorden que se ve.
 *
 * Los contratos de carro propio no forman parte de ningún dueño.
 *
 * `pagos` y `contratos` DEBEN ser listas, igual que en `cuentaDeDueno`, y se
 * exige aquí arriba aunque no haya contratos: que lance no debe depender de que
 * ese día haya o no subarriendos. Una lista vacía de verdad da `[]`; una que no
 * llegó lanza, porque `[]` aquí significaría «no le debes a nadie».
 */
export function agruparPorDueno(contratos, pagos) {
  pagosVigentes(pagos);
  const grupos = new Map();

  // Antes de repartir, y no solo dentro de cada cuenta: el mismo contrato entregado
  // dos veces con dueño distinto (una copia ya enlazada y otra vieja) caería en dos
  // grupos, y quedaría contado en los dos.
  for (const c of sinIdsRepetidos(exigirContratos(contratos))) {
    if (!esDeCarroAjeno(c)) continue;
    const duenoId = c.duenoId || null;
    const texto = String(c.carroAjeno?.dueno ?? '').trim();
    // Cada clave lleva su prefijo para que un texto que casualmente se parezca
    // a un id (un dueño escrito como «d1») no se junte con el dueño enlazado.
    const clave = duenoId ? `id:${duenoId}` : `texto:${texto}`;

    let grupo = grupos.get(clave);
    if (!grupo) {
      grupo = { clave, duenoId, textos: new Set(), contratos: [] };
      grupos.set(clave, grupo);
    }
    // Un dueño enlazado puede tener contratos con el texto vacío y otros con
    // él escrito, o escrito de varias maneras: se juntan todos para escoger
    // el respaldo sin depender de cuál contrato llegó primero.
    if (texto) grupo.textos.add(texto);
    grupo.contratos.push(c);
  }

  return [...grupos.values()]
    .map((g) => ({
      clave: g.clave,
      duenoId: g.duenoId,
      nombre: [...g.textos].sort(porCodigo)[0] || SIN_NOMBRE,
      sinEnlazar: !g.duenoId,
      cuenta: cuentaDeDueno({ contratos: g.contratos, pagos }),
    }))
    // Si dos deben lo mismo, el orden no debe depender de cómo llegaron los
    // contratos. Primero el nombre; y a igual nombre, la clave del grupo, que
    // es única y siempre distinta entre dos grupos: empieza con 'id:' (dueño
    // enlazado, y trae su duenoId) o con 'texto:' (escrito a mano), así que a
    // igual nombre el enlazado va antes. Sin esa última llave, dos dueños con
    // el mismo nombre y el mismo total saltarían de lugar entre una pantalla
    // y la siguiente. `porCodigo` y no `localeCompare`: este último da 0 para
    // textos distintos que se ven igual (una «é» escrita de dos maneras), y
    // un 0 es justo el empate que hay que romper.
    .sort((a, b) => (
      b.cuenta.totalPorPagar - a.cuenta.totalPorPagar
      || a.nombre.localeCompare(b.nombre, 'es')
      || porCodigo(a.clave, b.clave)
    ))
    // La clave SE DEVUELVE, no se tira. Es única por grupo —lleva prefijo para que un texto que se parezca
    // a un id no se junte con el dueño enlazado— y es la que la pantalla necesita para la dirección de la
    // ficha. Antes se quedaba aquí, la pantalla la rearmaba desde el NOMBRE que se muestra, y dos cuentas
    // distintas con el mismo nombre visible quedaban con la MISMA dirección: la segunda no se podía abrir
    // ni pagar nunca. Lo encontró un agente adversario. (3 de diciembre de 2026.)
    ;
}

/**
 * Lo que suman los contratos marcados con casilla, para mostrarlo a la vista
 * antes de registrar el pago.
 *
 * La pantalla le pasa `cuenta.porPagar`. Aun así, un contrato que todavía no
 * cierra nunca entra a la suma aunque alguien lo marque: pagarle al dueño
 * sobre una cifra que todavía se mueve es justo lo que el dueño del negocio
 * pidió no hacer. `idsMarcados` puede ser un arreglo o un Set.
 */
export function totalSeleccionado(contratos, idsMarcados) {
  const marcados = new Set(idsMarcados ?? []);
  if (marcados.size === 0) return 0;
  const elegidos = sinIdsRepetidos(Array.isArray(contratos) ? contratos : [])
    .filter((c) => c?.id && marcados.has(c.id) && esPagableAlDueno(c));
  return suma(...elegidos.map(costoDelSubarriendo));
}

/**
 * Lo que de verdad entra a un pago cuando se marcan casillas: las rentas
 * cerradas por pagar y las diferencias (por su `clave`), con los ids de contrato
 * que el pago va a cubrir y lo que suma. `cuenta` es la de `cuentaDeDueno`.
 *
 * Es el único lugar que decide qué cubre un pago y cuánto vale: lo que la
 * pantalla enseña antes de registrar, lo que `construirPagoDueno` guarda y lo
 * que `registrarElPago` compara contra lo que él vio salen de aquí, así que no
 * pueden contradecirse. Una casilla que ya no corresponde a nada (se pagó, o
 * dejó de ser pagable) simplemente no entra: ni con su dinero ni con su id.
 *
 * `contratos` sale sin repetidos, y para una diferencia trae los ids de TODAS
 * las rentas de su grupo: el pago de la diferencia cubre las mismas rentas que el
 * pago original, y por eso el grupo vuelve a cuadrar (ver `gruposDePago`).
 * `monto` pasa por `suma`, que redondea con `q()`.
 */
export function elegirParaPago(cuenta, idsMarcados) {
  const marcados = new Set(idsMarcados ?? []);
  const rentas = (cuenta?.porPagar ?? []).filter((c) => c?.id && marcados.has(c.id));
  const diferencias = (cuenta?.diferencias ?? []).filter((d) => marcados.has(d.clave));
  const contratos = [...new Set([
    ...rentas.map((c) => c.id),
    ...diferencias.flatMap((d) => d.contratos.map((c) => c.id)),
  ])];
  return {
    rentas,
    diferencias,
    contratos,
    monto: suma(totalSeleccionado(rentas, rentas.map((c) => c.id)), ...diferencias.map((d) => d.diferencia)),
  };
}

/**
 * Lo que se le debe a TODOS los dueños junto: la suma de lo que dice cada cuenta
 * (`totalPorPagar`), sin volver a decidir qué cuenta. Recibe las cuentas de
 * `cuentaDeDueno`, no los contratos: un solo lugar sabe qué se debe, y este
 * total no puede salir distinto de la suma de los renglones que se ven.
 *
 * LANZA si `cuentas` no es una lista: igual que el resto de este archivo, no
 * convierte «no llegó» en «no se debe nada». Una lista vacía de verdad da 0.
 */
export function totalGeneral(cuentas) {
  if (!Array.isArray(cuentas)) {
    throw new TypeError(
      `liquidacion: «cuentas» debe ser una lista y llegó ${queLlego(cuentas)}. Sin ella no se sabe qué se le debe `
      + 'a nadie, y un total en cero diría «no le debes nada» cuando quizá sí.',
    );
  }
  return suma(...cuentas.map((c) => c?.totalPorPagar));
}
