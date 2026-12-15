/**
 * MORLACO — App web
 * Habla con la API de Apps Script. La URL y la clave se ingresan una vez
 * y quedan guardadas solo en este dispositivo (localStorage), nunca en el código.
 */
'use strict';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Ícono de cada categoría: se busca por palabras del nombre (las que agregues en la planilla usan una etiqueta).
// El orden importa: "Perros Comida" tiene que ganarle a "comida".
const ICONOS = [
  [/perro.*comida|comida.*perro|alimento/, 'plato'], [/vete|perro|mascota/, 'huella'],
  [/super/, 'carrito'], [/comida casa/, 'olla'], [/comida|almuerzo|vianda|resto/, 'cubiertos'],
  [/transporte|nafta|auto|sube/, 'auto'], [/servicio|luz|internet|celular/, 'rayo'], [/alquiler|expensa/, 'casa'],
  [/padel/, 'paleta'], [/ioma|obra social|prepaga/, 'escudo'], [/salud|farmacia|medic/, 'salud'],
  [/prestamo|credito|cuota/, 'banco'], [/ocio|salida|cine/, 'ticket'], [/sueldo|hcdn/, 'maletin'],
  [/predio/, 'cancha'], [/clase|academia|curso/, 'birrete'], [/venta|tienda/, 'bolsa'], [/aldrive/, 'tendencia'],
];

const estado = {
  mes: null,          // "AAAA-MM"
  datos: null,        // lo último que devolvió la API
  vista: 'inicio',
  editando: null,     // movimiento que se está editando
  archivo: null,      // comprobante del movimiento: { mime, base64, nombre }
  pago: null,         // pago que se está pagando o editando
  archivoPago: null,  // factura elegida para un pago
  fijo: null,         // gasto fijo que se está editando
  categoria: null,    // { tipo, nombre } de la pantalla de categoría
};

const $ = (id) => document.getElementById(id);

// ============================================================
// Utilidades
// ============================================================

/** 12500.5 → "$12.500,50" · 8000 → "$8.000" (igual que el bot) */
function formatoPesos(n) {
  const neg = n < 0;
  const partes = Math.abs(Math.round(n * 100) / 100).toFixed(2).split('.');
  const entero = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '−' : '') + '$' + entero + (partes[1] === '00' ? '' : ',' + partes[1]);
}

/** Entiende "8000", "8.000", "12.500,50", "1,5" */
function parseNumeroAR(s) {
  s = String(s || '').replace(/[$\s]/g, '');
  if (!s) return null;
  if (s.includes('.') && s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const v = Number(s);
  return isFinite(v) ? v : null;
}

/** Monto para mostrar dentro de un campo: 12500.5 → "12.500,50" · 0 → "" */
function montoParaCampo(n) {
  return n ? formatoPesos(n).replace('$', '') : '';
}

/** Hoy en Buenos Aires como "AAAA-MM-DD" */
function hoyBA() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}

function nombreMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return MESES[m - 1] + ' ' + a;
}

function moverMes(mes, delta) {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

function aFecha(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
}

function diasHasta(iso) {
  return Math.round((aFecha(iso) - aFecha(hoyBA())) / 86400000);
}

/** "2026-12-04" → "04/12" (con el año si no es el año actual: "04/01/2027") */
function fechaCorta(iso) {
  const [a, m, d] = iso.split('-');
  return d + '/' + m + (a !== hoyBA().slice(0, 4) ? '/' + a : '');
}

function normalizar(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function nombreIcono(categoria, tipo) {
  const n = normalizar(categoria);
  const hallado = ICONOS.find(([re]) => re.test(n));
  if (hallado) return hallado[1];
  if (n === 'otros') return tipo === 'ingreso' ? 'monedas' : 'caja';
  return 'etiqueta';
}

/** Cuadradito con el ícono de la categoría. */
function avatar(categoria, tipo, clase) {
  const caja = crear('span', (clase || 'avatar') + (tipo === 'ingreso' ? ' ingreso' : ''));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#c-' + nombreIcono(categoria, tipo));
  svg.appendChild(use);
  svg.setAttribute('aria-hidden', 'true');
  caja.appendChild(svg);
  return caja;
}

/** Variación porcentual contra el mes anterior: null si no hay con qué comparar. */
function variacion(actual, anterior) {
  if (!anterior || anterior <= 0) return null;
  return Math.round((actual - anterior) * 100 / anterior);
}

/** Pastillita "↑ 25%". En gastos subir es malo (rojo); en ingresos, bueno (verde). */
function pastillaVariacion(v, tipo) {
  if (v === null) return null;
  const sube = v > 0;
  const malo = tipo === 'ingreso' ? !sube : sube;
  const el = crear('span', 'variacion ' + (v === 0 ? 'igual' : malo ? 'malo' : 'bueno'),
    v === 0 ? '= igual' : (sube ? '↑ ' : '↓ ') + Math.abs(v) + '%');
  el.title = 'Comparado con ' + textoComparacion();
  return el;
}

/** "a esta altura de noviembre" (mes actual) o "noviembre" (meses que ya terminaron). */
function textoComparacion() {
  const c = estado.datos.comparacion;
  const mes = MESES[Number(c.mesAnterior.slice(5)) - 1];
  return c.parcial ? 'a esta altura de ' + mes : mes;
}

/** Escribe en el elemento "↑ 18% más que a esta altura de noviembre" (o lo oculta). */
function lineaComparacion(el, actual, anterior, tipo) {
  const v = estado.datos.comparacion ? variacion(actual, anterior) : null;
  el.hidden = v === null;
  if (v === null) return;
  const sube = v > 0;
  const malo = tipo === 'ingreso' ? !sube : sube;
  el.className = 'comparacion ' + (v === 0 ? 'igual' : malo ? 'malo' : 'bueno');
  el.textContent = v === 0
    ? '= Igual que ' + textoComparacion()
    : (sube ? '↑ ' : '↓ ') + Math.abs(v) + '% ' + (sube ? 'más' : 'menos') + ' que ' + textoComparacion();
}

function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto; // textContent: nunca HTML de afuera
  return el;
}

function icono(nombre) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-' + nombre);
  svg.appendChild(use);
  return svg;
}

function enlace(url, texto) {
  const a = crear('a', '', texto);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

let temporizadorAviso = null;
function avisar(texto, ms) {
  const el = $('aviso');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { el.hidden = true; }, ms || 3000);
}

/** Muestra los avisos que devuelve el servidor (pago vinculado, presupuesto). */
function avisarVarios(principal, extras) {
  const textos = [principal].concat(extras || []);
  avisar(textos.join('\n'), extras && extras.length ? 6000 : 3000);
}

/** Estado de un vencimiento: texto y color de la pastilla. */
function estadoVencimiento(p) {
  if (p.estado === 'pagado') return { texto: 'pagado ' + fechaCorta(p.fechaPago || p.vencimiento), color: 'menta' };
  const d = diasHasta(p.vencimiento);
  if (d < 0) return { texto: d === -1 ? 'venció ayer' : 'venció hace ' + -d + ' días', color: 'rojo' };
  if (d === 0) return { texto: 'vence hoy', color: 'ambar' };
  if (d === 1) return { texto: 'vence mañana', color: 'ambar' };
  if (d <= 3) return { texto: 'en ' + d + ' días', color: 'ambar' };
  return { texto: 'vence ' + fechaCorta(p.vencimiento), color: '' };
}

// ============================================================
// API (Apps Script)
// ============================================================

async function api(accion, datos) {
  const url = localStorage.getItem('fin_url');
  const clave = localStorage.getItem('fin_clave');
  let respuesta;
  try {
    respuesta = await fetch(url, {
      method: 'POST',
      // text/plain evita el "preflight" de CORS, que Apps Script no soporta
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ api: accion, clave: clave }, datos || {})),
    });
  } catch (e) {
    throw new Error('Sin conexión. Revisá internet y probá de nuevo.');
  }
  if (!respuesta.ok) throw new Error('El servidor respondió con error ' + respuesta.status + '.');
  let j;
  try {
    j = await respuesta.json();
  } catch (e) {
    throw new Error('La dirección no parece ser la de tu app de Apps Script.');
  }
  if (!j.ok) {
    const err = new Error(j.error || 'Error desconocido');
    err.claveIncorrecta = /clave incorrecta/i.test(j.error || '');
    throw err;
  }
  return j;
}

/** Ejecuta una acción con el botón deshabilitado y muestra el error donde corresponde. */
async function conBoton(boton, cajaError, accion) {
  const textoOriginal = boton.innerHTML;
  boton.disabled = true;
  if (cajaError) cajaError.textContent = '';
  try {
    await accion();
  } catch (e) {
    if (e.claveIncorrecta) return mostrarLogin('La clave cambió: ingresala de nuevo.');
    if (cajaError) cajaError.textContent = e.message;
    else avisar('⚠️ ' + e.message);
  } finally {
    boton.disabled = false;
    boton.innerHTML = textoOriginal;
  }
}

// ============================================================
// Ingreso
// ============================================================

function mostrarLogin(mensaje) {
  $('app').hidden = true;
  $('pantalla-login').hidden = false;
  $('login-url').value = localStorage.getItem('fin_url') || '';
  $('login-error').textContent = mensaje || '';
}

$('form-login').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const url = $('login-url').value.trim();
  const clave = $('login-clave').value;
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) {
    $('login-error').textContent = 'La dirección tiene que empezar con https://script.google.com/ y terminar en /exec';
    return;
  }
  if (!clave) {
    $('login-error').textContent = 'Escribí la clave.';
    return;
  }
  localStorage.setItem('fin_url', url);
  localStorage.setItem('fin_clave', clave);
  $('login-error').textContent = 'Verificando…';
  try {
    await api('login');
    $('login-clave').value = '';
    iniciarApp();
  } catch (e) {
    localStorage.removeItem('fin_clave');
    $('login-error').textContent = e.message;
  }
});

$('boton-salir').addEventListener('click', () => {
  if (confirm('¿Cerrar sesión en este dispositivo? Vas a tener que ingresar la clave de nuevo.')) {
    localStorage.removeItem('fin_clave');
    mostrarLogin('');
  }
});

// ============================================================
// Carga de datos y navegación
// ============================================================

async function cargarMes(mes) {
  estado.mes = mes;
  $('mes-titulo').textContent = nombreMes(mes);
  $('mes-siguiente').disabled = mes >= moverMes(hoyBA().slice(0, 7), 1);
  $('cargando').hidden = false;
  try {
    estado.datos = await api('datos', { mes: mes });
    dibujarTodo();
  } catch (e) {
    if (e.claveIncorrecta) return mostrarLogin('La clave cambió: ingresala de nuevo.');
    avisar('⚠️ ' + e.message);
  } finally {
    $('cargando').hidden = true;
  }
}

function dibujarTodo() {
  dibujarInicio();
  dibujarMovimientos();
  dibujarAPagar();
  llenarSelects();
  if (estado.vista === 'categoria') dibujarCategoria();
}

const VISTAS = ['inicio', 'movimientos', 'cargar', 'apagar', 'pagar', 'pago', 'fijo', 'presupuestos', 'categoria'];
const PESTANA_DE = { pagar: 'apagar', pago: 'apagar', fijo: 'apagar', presupuestos: 'inicio', categoria: 'inicio' };

function mostrarVista(nombre) {
  estado.vista = nombre;
  VISTAS.forEach((v) => { $('vista-' + v).hidden = v !== nombre; });
  const pestana = PESTANA_DE[nombre] || nombre;
  document.querySelectorAll('.pestanas button').forEach((b) => {
    b.classList.toggle('activa', b.dataset.vista === pestana);
  });
  window.scrollTo(0, 0);
}

document.querySelectorAll('.pestanas button').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.vista === 'cargar') prepararFormulario(null);
    mostrarVista(b.dataset.vista);
  });
});
document.querySelectorAll('[data-volver]').forEach((b) => {
  b.addEventListener('click', () => mostrarVista(b.dataset.volver));
});
document.querySelectorAll('[data-ir]').forEach((b) => {
  b.addEventListener('click', () => mostrarVista(b.dataset.ir));
});

$('mes-anterior').addEventListener('click', () => cargarMes(moverMes(estado.mes, -1)));
$('mes-siguiente').addEventListener('click', () => cargarMes(moverMes(estado.mes, 1)));

// ============================================================
// Inicio
// ============================================================

function dibujarInicio() {
  const d = estado.datos;
  const r = d.resumen;
  const esActual = estado.mes === d.hoy.slice(0, 7);
  $('t-saldo-titulo').textContent = 'Saldo de ' + MESES[Number(estado.mes.slice(5)) - 1];
  $('t-saldo').textContent = formatoPesos(r.saldo);
  $('t-saldo').classList.toggle('negativo', r.saldo < 0);
  $('t-ingresos').textContent = (r.ingresos ? '+' : '') + formatoPesos(r.ingresos);
  $('t-gastos').textContent = (r.gastos ? '−' : '') + formatoPesos(r.gastos).replace('−', '');
  $('t-fijos').textContent = formatoPesos(r.fijos);
  $('t-fijos-detalle').textContent = r.fijosPendiente
    ? 'Pagado ' + formatoPesos(r.fijosPagado) + ' · falta ' + formatoPesos(r.fijosPendiente) : '';
  const c = d.comparacion;
  lineaComparacion($('t-comparacion'), c ? c.actual.gastos : 0, c ? c.anterior.gastos : 0, 'gasto');
  const proyectado = $('t-proyectado');
  proyectado.hidden = !r.pendiente;
  if (r.pendiente) {
    proyectado.replaceChildren('Después de pagar lo pendiente: ');
    proyectado.appendChild(crear('b', '', formatoPesos(r.saldo - r.pendiente)));
  }

  // Próximos vencimientos (solo en el mes actual)
  const proximos = esActual ? d.proximos : [];
  $('bloque-proximos').hidden = !proximos.length;
  const lp = $('lista-proximos');
  lp.replaceChildren();
  proximos.forEach((p) => lp.appendChild(itemPago(p, true)));

  dibujarPresupuestos();
  dibujarBarras($('barras-gastos'), r.gastosPorCategoria, r.gastos, 'No hay gastos este mes.', 'gasto');
  dibujarBarras($('barras-ingresos'), r.ingresosPorCategoria, r.ingresos, 'No hay ingresos este mes.', 'ingreso');
}

function dibujarPresupuestos() {
  const caja = $('lista-presupuestos');
  caja.replaceChildren();
  const gastado = estado.datos.resumen.gastosPorCategoria;
  const conTope = estado.datos.categorias.filter((c) => c.tipo === 'gasto' && c.presupuesto > 0);
  if (!conTope.length) {
    const inv = crear('div', 'invitacion');
    inv.appendChild(crear('p', '', 'Poné un tope mensual por categoría y te aviso al llegar al 80%.'));
    const b = crear('button', 'boton secundario', 'Definir');
    b.type = 'button';
    b.addEventListener('click', abrirPresupuestos);
    inv.appendChild(b);
    caja.appendChild(inv);
    return;
  }
  conTope
    .map((c) => ({ c: c, usado: gastado[c.categoria] || 0 }))
    .sort((x, y) => y.usado / y.c.presupuesto - x.usado / x.c.presupuesto)
    .forEach(({ c, usado }) => {
      const fila = filaPresupuesto(c, usado, c.categoria);
      fila.classList.add('tocable');
      fila.addEventListener('click', () => abrirCategoria('gasto', c.categoria));
      caja.appendChild(fila);
    });
}

/** Barra de presupuesto: "$X de $Y" + "Te quedan…" / "Te pasaste…". */
function filaPresupuesto(c, usado, titulo, soloTitulo) {
  const pct = usado / c.presupuesto;
  const fila = crear('div', 'fila-barra' + (soloTitulo ? ' solo-titulo' : ''));
  if (!soloTitulo) fila.appendChild(avatar(c.categoria, 'gasto', 'mini'));
  fila.appendChild(crear('span', 'nombre', titulo));
  const monto = crear('span', 'monto', soloTitulo ? Math.round(pct * 100) + '%' : formatoPesos(usado));
  if (!soloTitulo) monto.appendChild(crear('span', 'porcentaje', 'de ' + formatoPesos(c.presupuesto)));
  fila.appendChild(monto);
  const pista = crear('div', 'pista');
  const relleno = crear('div', 'relleno' + (pct > 1 ? ' rojo' : pct >= 0.8 ? ' ambar' : ''));
  relleno.style.width = Math.min(100, pct * 100) + '%';
  pista.appendChild(relleno);
  fila.appendChild(pista);
  const resto = pct > 1
    ? crear('span', 'resto rojo', 'Te pasaste ' + formatoPesos(usado - c.presupuesto))
    : crear('span', 'resto', 'Te quedan ' + formatoPesos(c.presupuesto - usado) + ' · ' + Math.round(pct * 100) + '%');
  fila.appendChild(resto);
  return fila;
}

/** Barras horizontales: una fila por categoría, de mayor a menor. Cada fila abre su categoría. */
function dibujarBarras(contenedor, mapa, total, textoVacio, tipo) {
  contenedor.replaceChildren();
  const items = Object.keys(mapa).sort((a, b) => mapa[b] - mapa[a]);
  if (!items.length) {
    contenedor.appendChild(crear('p', 'vacio', textoVacio));
    return;
  }
  const maximo = mapa[items[0]];
  items.forEach((cat) => {
    const valor = mapa[cat];
    const pct = total ? Math.round(valor * 100 / total) : 0;
    const fila = crear('button', 'fila-barra tocable');
    fila.type = 'button';
    fila.title = cat + ': ' + formatoPesos(valor) + ' (' + pct + '% del total)';
    fila.appendChild(avatar(cat, tipo, 'mini'));
    fila.appendChild(crear('span', 'nombre', cat));
    const monto = crear('span', 'monto');
    const c = estado.datos.comparacion;
    const porCat = tipo === 'ingreso' ? 'ingresosPorCategoria' : 'gastosPorCategoria';
    const v = c ? pastillaVariacion(variacion(c.actual[porCat][cat] || 0, c.anterior[porCat][cat] || 0), tipo) : null;
    if (v) monto.appendChild(v);
    monto.appendChild(document.createTextNode(formatoPesos(valor)));
    monto.appendChild(crear('span', 'porcentaje', pct + '%'));
    fila.appendChild(monto);
    fila.addEventListener('click', () => abrirCategoria(tipo, cat));
    const pista = crear('div', 'pista');
    const relleno = crear('div', 'relleno');
    relleno.style.width = (valor * 100 / maximo) + '%';
    pista.appendChild(relleno);
    fila.appendChild(pista);
    contenedor.appendChild(fila);
  });
}

// ============================================================
// Movimientos
// ============================================================

function dibujarMovimientos() {
  dibujarListaMovimientos($('lista-movimientos'), estado.datos.movimientos,
    'No hay movimientos en ' + nombreMes(estado.mes) + '. Cargá uno con el botón +.', true);
}

/** Lista de movimientos agrupados por día, con el total de cada día. */
function dibujarListaMovimientos(lista, movs, textoVacio, conCategoria) {
  lista.replaceChildren();
  if (!movs.length) {
    const t = crear('div', 'tarjeta');
    t.appendChild(crear('p', 'vacio', textoVacio));
    lista.appendChild(t);
    return;
  }
  const totales = {};
  movs.forEach((m) => { totales[m.fecha] = (totales[m.fecha] || 0) + (m.tipo === 'ingreso' ? m.monto : -m.monto); });
  let dia = '';
  let tarjeta = null;
  movs.forEach((m) => {
    if (m.fecha !== dia) {
      dia = m.fecha;
      const f = aFecha(m.fecha);
      const cab = crear('h3', 'dia');
      cab.appendChild(crear('span', '', DIAS[f.getDay()] + ' ' + fechaCorta(m.fecha)));
      const t = totales[m.fecha];
      cab.appendChild(crear('span', 'total-dia' + (t > 0 ? ' ingreso' : ''), (t > 0 ? '+' : '') + formatoPesos(t)));
      lista.appendChild(cab);
      tarjeta = crear('div', 'tarjeta lista-tarjeta');
      lista.appendChild(tarjeta);
    }
    const boton = crear('button', 'item');
    boton.type = 'button';
    boton.appendChild(avatar(m.categoria, m.tipo));
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', m.descripcion || m.categoria));
    const partes = conCategoria ? [m.categoria, m.medio] : [m.medio];
    if (m.fijo) partes.push('↻ fijo');
    if (m.comprobante) partes.push('📎');
    info.appendChild(crear('div', 'detalle', partes.join(' · ')));
    boton.appendChild(info);
    boton.appendChild(crear('span', 'importe' + (m.tipo === 'ingreso' ? ' ingreso' : ''),
      (m.tipo === 'ingreso' ? '+' : '−') + formatoPesos(m.monto)));
    boton.addEventListener('click', () => {
      prepararFormulario(m);
      mostrarVista('cargar');
    });
    tarjeta.appendChild(boton);
  });
}

// ============================================================
// Cargar / editar movimiento
// ============================================================

function tipoElegido() {
  return document.querySelector('input[name="tipo"]:checked').value;
}

function opciones(sel, valores, elegido) {
  sel.replaceChildren();
  valores.forEach((v) => sel.appendChild(Array.isArray(v) ? new Option(v[1], v[0]) : new Option(v, v)));
  if (elegido !== undefined && elegido !== null) {
    if (![...sel.options].some((o) => o.value === elegido)) sel.appendChild(new Option(elegido, elegido));
    sel.value = elegido;
  }
}

function categoriasDe(tipo) {
  return estado.datos.categorias.filter((c) => c.tipo === tipo).map((c) => c.categoria);
}

function llenarSelects() {
  if (!estado.datos) return;
  ['f-medio', 'p-medio', 'x-medio'].forEach((id) => {
    if (!$(id).options.length) opciones($(id), estado.datos.medios);
  });
  llenarCategorias();
}

function llenarCategorias(elegida) {
  if (!estado.datos) return;
  const sel = $('f-categoria');
  const lista = categoriasDe(tipoElegido());
  // Si la elegida no existe para este tipo (ej. se borró), se usa la primera.
  opciones(sel, lista, lista.includes(elegida) ? elegida : lista.includes(sel.value) ? sel.value : lista[0]);
  if (!sel.value) sel.selectedIndex = 0;
  $('fila-fijo').hidden = tipoElegido() !== 'gasto';
  llenarComercios();
}

// --- Lo último que usaste y lo que ya cargaste antes ---

function ultimo(clave) { return localStorage.getItem('morlaco_' + clave + '_' + tipoElegido()) || ''; }

function recordarUltimo(mov) {
  localStorage.setItem('morlaco_cat_' + mov.tipo, mov.categoria);
  localStorage.setItem('morlaco_medio_' + mov.tipo, mov.medio);
}

/** Pone la categoría y el medio que usaste la última vez (para este tipo). */
function usarUltimos() {
  const cats = categoriasDe(tipoElegido());
  llenarCategorias(cats.includes(ultimo('cat')) ? ultimo('cat') : cats[0]);
  const medio = ultimo('medio');
  $('f-medio').value = estado.datos.medios.includes(medio) ? medio
    : tipoElegido() === 'ingreso' ? 'Transferencia' : estado.datos.medios[0];
}

function llenarComercios() {
  const dl = $('lista-comercios');
  dl.replaceChildren();
  (estado.datos.comercios || []).filter((c) => c.t === tipoElegido())
    .forEach((c) => dl.appendChild(new Option(c.d)));
}

/** Si el comercio ya lo cargaste antes, sugiere su categoría y medio de pago. */
function sugerirPorComercio() {
  const caja = $('sugerencia');
  caja.hidden = true;
  if (estado.editando) return;
  const n = normalizar($('f-descripcion').value).trim();
  if (!n) return;
  const c = (estado.datos.comercios || []).find((x) => x.t === tipoElegido() && normalizar(x.d) === n);
  if (!c || !categoriasDe(tipoElegido()).includes(c.c)) return;
  llenarCategorias(c.c);
  if (estado.datos.medios.includes(c.m)) $('f-medio').value = c.m;
  caja.textContent = '✨ Como la última vez: ' + c.c + (c.m ? ' · ' + c.m : '');
  caja.hidden = false;
}

document.querySelectorAll('input[name="tipo"]').forEach((r) => {
  r.addEventListener('change', () => {
    usarUltimos();
    $('f-fijo').checked = false;
    sugerirPorComercio();
  });
});
$('f-descripcion').addEventListener('input', sugerirPorComercio);
$('f-descripcion').addEventListener('change', sugerirPorComercio);

/** Deja el formulario listo: vacío (mov = null) o con un movimiento para editar. */
function prepararFormulario(mov) {
  if (!estado.datos) return;
  estado.editando = mov;
  estado.archivo = null;
  $('form-error').textContent = '';
  $('estado-ia').textContent = '';
  $('vista-previa').hidden = true;
  $('vista-previa').replaceChildren();
  $('input-comprobante').value = '';

  $('form-titulo').textContent = mov ? 'Editar movimiento' : 'Nuevo movimiento';
  $('boton-borrar').hidden = !mov;
  $('boton-cancelar').hidden = !mov;
  $('boton-guardar-otro').hidden = !!mov;
  $('sugerencia').hidden = true;
  $('boton-comprobante').querySelector('span').textContent = mov && mov.comprobante
    ? 'Reemplazar comprobante' : 'Leer comprobante con IA';

  document.querySelector('input[name="tipo"][value="' + (mov ? mov.tipo : 'gasto') + '"]').checked = true;
  $('f-monto').value = mov ? montoParaCampo(mov.monto) : '';
  $('f-fecha').value = mov ? mov.fecha : hoyBA();
  $('f-descripcion').value = mov ? mov.descripcion : '';
  llenarSelects();
  if (mov) {
    llenarCategorias(mov.categoria);
    opciones($('f-medio'), estado.datos.medios, mov.medio);
  } else {
    opciones($('f-medio'), estado.datos.medios);
    usarUltimos();
  }
  $('f-fijo').checked = !!(mov && mov.fijo);

  const link = $('link-comprobante');
  link.replaceChildren();
  link.hidden = !(mov && mov.comprobante);
  if (mov && mov.comprobante) link.appendChild(enlace(mov.comprobante, '📎 Ver comprobante guardado'));
}

/** Pone en el formulario lo que propuso la IA. */
function completarConIA(mov) {
  document.querySelector('input[name="tipo"][value="' + mov.tipo + '"]').checked = true;
  $('f-monto').value = montoParaCampo(mov.monto);
  $('f-fecha').value = mov.fecha;
  $('f-descripcion').value = mov.descripcion || '';
  llenarCategorias(mov.categoria);
  if (estado.datos.medios.includes(mov.medio)) $('f-medio').value = mov.medio;
  $('f-fijo').checked = !!mov.fijo;
}

$('boton-comprobante').addEventListener('click', () => $('input-comprobante').click());

$('input-comprobante').addEventListener('change', async () => {
  const file = $('input-comprobante').files[0];
  if (!file) return;
  $('estado-ia').textContent = 'Preparando el archivo…';
  try {
    estado.archivo = await prepararArchivo(file);
  } catch (e) {
    estado.archivo = null;
    $('estado-ia').textContent = '⚠️ ' + e.message;
    return;
  }
  mostrarVistaPrevia($('vista-previa'), estado.archivo);
  $('estado-ia').textContent = '🔎 Leyendo el comprobante con IA…';
  $('boton-guardar').disabled = true;
  try {
    const r = await api('leer', { archivo: estado.archivo });
    if (r.factura) {
      // Es una factura sin pagar: va a "A pagar"
      prepararPago(null, r.factura, estado.archivo);
      mostrarVista('pago');
      avisar('🧾 Es una factura: revisala y guardala en A pagar', 4000);
      return;
    }
    completarConIA(r.mov);
    $('estado-ia').textContent = '✅ Revisá los datos y tocá Guardar.';
  } catch (e) {
    $('estado-ia').textContent = '⚠️ ' + e.message + ' Podés completar los datos a mano: el comprobante se guarda igual.';
  } finally {
    $('boton-guardar').disabled = false;
  }
});

function mostrarVistaPrevia(caja, archivo) {
  caja.replaceChildren();
  if (archivo.mime === 'application/pdf') {
    caja.appendChild(crear('div', 'pdf', '📄 PDF listo (' + archivo.nombre + ')'));
  } else {
    const img = document.createElement('img');
    img.alt = 'Vista previa del comprobante';
    img.src = 'data:' + archivo.mime + ';base64,' + archivo.base64;
    caja.appendChild(img);
  }
  caja.hidden = false;
}

function leerComoBase64(blob) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result).split(',')[1]);
    lector.onerror = () => rechazar(new Error('No pude leer el archivo.'));
    lector.readAsDataURL(blob);
  });
}

/** Los PDF van tal cual; las fotos se achican (máx. 1600 px) para que suban rápido. */
async function prepararArchivo(file) {
  if (file.type === 'application/pdf') {
    if (file.size > 10 * 1024 * 1024) throw new Error('El PDF pesa más de 10 MB.');
    return { mime: 'application/pdf', base64: await leerComoBase64(file), nombre: file.name };
  }
  if (!file.type.startsWith('image/')) throw new Error('Elegí una foto o un PDF.');
  try {
    const imagen = await createImageBitmap(file);
    const escala = Math.min(1, 1600 / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    lienzo.getContext('2d').drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    const url = lienzo.toDataURL('image/jpeg', 0.85);
    return { mime: 'image/jpeg', base64: url.split(',')[1], nombre: file.name };
  } catch (e) {
    // Si el navegador no puede abrir la imagen (por ejemplo HEIC), la mandamos tal cual si es un formato admitido.
    if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) && file.size < 5 * 1024 * 1024) {
      return { mime: file.type, base64: await leerComoBase64(file), nombre: file.name };
    }
    throw new Error('No pude abrir esa imagen. Probá con una captura de pantalla o una foto en JPG.');
  }
}

$('form-mov').addEventListener('submit', (ev) => {
  ev.preventDefault();
  guardarMovimiento(false);
});
$('boton-guardar-otro').addEventListener('click', () => guardarMovimiento(true));

/** otro = true: guarda y deja el formulario listo para el siguiente (misma fecha, tipo y medio). */
function guardarMovimiento(otro) {
  const monto = parseNumeroAR($('f-monto').value);
  if (!monto || monto <= 0) {
    $('form-error').textContent = 'Escribí un monto válido, por ejemplo 12.500,50';
    $('f-monto').focus();
    return;
  }
  if (!$('f-fecha').value) {
    $('form-error').textContent = 'Elegí la fecha.';
    return;
  }
  const mov = {
    id: estado.editando ? estado.editando.id : undefined,
    tipo: tipoElegido(),
    monto: monto,
    fecha: $('f-fecha').value,
    descripcion: $('f-descripcion').value.trim(),
    categoria: $('f-categoria').value,
    medio: $('f-medio').value,
    fijo: tipoElegido() === 'gasto' && $('f-fijo').checked,
  };
  const boton = otro ? $('boton-guardar-otro') : $('boton-guardar');
  conBoton(boton, $('form-error'), async () => {
    boton.textContent = 'Guardando…';
    $('boton-guardar').disabled = true;
    $('boton-guardar-otro').disabled = true;
    try {
      const r = await api('guardar', { mov: mov, archivo: estado.archivo });
      recordarUltimo(mov);
      if (otro) {
        avisarVarios('✅ Guardado. Cargá el siguiente.', r.avisos);
        prepararFormulario(null);
        // Mantiene fecha, tipo, categoría y medio: suele ser una tanda del mismo día.
        document.querySelector('input[name="tipo"][value="' + mov.tipo + '"]').checked = true;
        $('f-fecha').value = mov.fecha;
        llenarCategorias(mov.categoria);
        $('f-medio').value = mov.medio;
        $('f-monto').focus();
        cargarMes(mov.fecha.slice(0, 7));
        return;
      }
      avisarVarios(estado.editando ? '✅ Cambios guardados' : '✅ Movimiento guardado', r.avisos);
      prepararFormulario(null);
      mostrarVista('movimientos');
      await cargarMes(mov.fecha.slice(0, 7));
    } finally {
      $('boton-guardar').disabled = false;
      $('boton-guardar-otro').disabled = false;
    }
  });
}

$('boton-cancelar').addEventListener('click', () => {
  prepararFormulario(null);
  mostrarVista('movimientos');
});

$('boton-borrar').addEventListener('click', () => {
  const m = estado.editando;
  if (!m) return;
  if (!confirm('¿Borrar "' + (m.descripcion || m.categoria) + '" de ' + formatoPesos(m.monto) + '? No se puede deshacer.')) return;
  conBoton($('boton-borrar'), $('form-error'), async () => {
    await api('borrar', { id: m.id });
    avisar('🗑️ Movimiento borrado');
    prepararFormulario(null);
    mostrarVista('movimientos');
    await cargarMes(estado.mes);
  });
});

// ============================================================
// A pagar
// ============================================================

/** Una fila de vencimiento (en Inicio y en A pagar). */
function itemPago(p, compacto) {
  const est = estadoVencimiento(p);
  const pagado = p.estado === 'pagado';
  const item = crear('div', 'item' + (pagado ? ' apagado' : '') + (est.color === 'rojo' ? ' vencido' : ''));
  item.setAttribute('role', 'button');
  item.tabIndex = 0;
  item.appendChild(avatar(p.categoria, 'gasto'));
  const info = crear('div', 'info');
  info.appendChild(crear('div', 'titulo', p.nombre));
  const detalle = [p.repite ? '↻ todos los meses' : 'una sola vez'];
  if (p.factura) detalle.push('📎 factura');
  if (!p.monto) detalle.push('monto a confirmar');
  info.appendChild(crear('div', 'detalle', detalle.join(' · ')));
  item.appendChild(info);
  const lado = crear('div', 'lado');
  lado.appendChild(crear('div', 'importe', p.monto ? formatoPesos(p.monto) : '—'));
  lado.appendChild(crear('span', 'pastilla ' + est.color, est.texto));
  if (!pagado && !compacto) {
    const b = crear('button', 'boton-pagar');
    b.type = 'button';
    b.appendChild(icono('check'));
    b.appendChild(document.createTextNode('Ya lo pagué'));
    b.addEventListener('click', (ev) => { ev.stopPropagation(); abrirPagar(p); });
    lado.appendChild(crear('br'));
    lado.appendChild(b);
  }
  item.appendChild(lado);
  const abrir = () => (pagado ? prepararPago(p) || mostrarVista('pago') : abrirPagar(p));
  item.addEventListener('click', abrir);
  item.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') abrir(); });
  return item;
}

function dibujarAPagar() {
  const d = estado.datos;
  const r = d.resumen;
  const pagos = d.pagos;
  const pagados = pagos.filter((p) => p.estado === 'pagado').length;
  $('t-falta-titulo').textContent = 'Falta pagar en ' + MESES[Number(estado.mes.slice(5)) - 1];
  $('t-falta').textContent = formatoPesos(r.pendiente);
  $('t-falta-detalle').textContent = r.cantidadPendiente || pagados
    ? r.cantidadPendiente + (r.cantidadPendiente === 1 ? ' pendiente' : ' pendientes') + ' · ' +
      pagados + (pagados === 1 ? ' pagado' : ' pagados')
    : 'No hay vencimientos cargados este mes.';

  const globo = $('globo-pendientes');
  const urgentes = d.proximos.filter((p) => diasHasta(p.vencimiento) <= 3).length;
  globo.hidden = !urgentes;
  globo.textContent = urgentes;

  const lista = $('lista-pagos');
  lista.replaceChildren();
  if (!pagos.length) {
    lista.appendChild(crear('p', 'vacio', d.fijos.length
      ? 'Nada para pagar en ' + nombreMes(estado.mes) + '.'
      : 'Agregá tus gastos fijos abajo, o subí una factura.'));
  }
  pagos.forEach((p) => lista.appendChild(itemPago(p, false)));

  const lf = $('lista-fijos');
  lf.replaceChildren();
  if (!d.fijos.length) {
    lf.appendChild(crear('p', 'vacio', 'Todavía no cargaste gastos fijos (alquiler, luz, internet, expensas…).'));
  }
  d.fijos.slice().sort((a, b) => a.dia - b.dia).forEach((f) => {
    const item = crear('button', 'item');
    item.type = 'button';
    item.appendChild(avatar(f.categoria, 'gasto'));
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', f.nombre));
    info.appendChild(crear('div', 'detalle', '↻ todos los meses, el día ' + f.dia + ' · ' + f.medio));
    item.appendChild(info);
    item.appendChild(crear('span', 'importe', f.monto ? formatoPesos(f.monto) : 'variable'));
    item.addEventListener('click', () => { prepararFijo(f); mostrarVista('fijo'); });
    lf.appendChild(item);
  });
}

// --- Confirmar un pago ---

function abrirPagar(p) {
  estado.pago = p;
  $('pagar-titulo').textContent = 'Pagar ' + p.nombre;
  $('pagar-detalle').textContent = estadoVencimiento(p).texto.replace(/^./, (c) => c.toUpperCase()) +
    ' · ' + p.categoria;
  const fijo = estado.datos.fijos.find((f) => f.id === p.fijoId);
  $('p-monto').value = montoParaCampo(p.monto);
  $('p-fecha').value = hoyBA();
  llenarSelects();
  $('p-medio').value = fijo ? fijo.medio : 'Transferencia';
  $('pagar-error').textContent = '';
  const fac = $('pagar-factura');
  fac.replaceChildren();
  fac.hidden = !p.factura;
  if (p.factura) fac.appendChild(enlace(p.factura, '📎 Ver factura'));
  mostrarVista('pagar');
  if (!p.monto) $('p-monto').focus();
}

$('form-pagar').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const monto = parseNumeroAR($('p-monto').value);
  if (!monto || monto <= 0) {
    $('pagar-error').textContent = 'Escribí cuánto pagaste, por ejemplo 45.500';
    $('p-monto').focus();
    return;
  }
  const p = estado.pago;
  conBoton($('boton-confirmar-pago'), $('pagar-error'), async () => {
    const r = await api('pagar', { id: p.id, monto: monto, fecha: $('p-fecha').value, medio: $('p-medio').value });
    avisarVarios('✅ ' + p.nombre + ' pagado. Lo anoté como gasto.', r.avisos);
    mostrarVista('apagar');
    await cargarMes(estado.mes);
  });
});

$('boton-editar-pago').addEventListener('click', () => {
  prepararPago(estado.pago);
  mostrarVista('pago');
});

// --- Nuevo / editar pago (factura) ---

/** p: pago existente (o null). propuesta: lo que leyó la IA. archivo: factura ya elegida. */
function prepararPago(p, propuesta, archivo) {
  const datos = p || propuesta || {};
  estado.pago = p;
  estado.archivoPago = archivo || null;
  $('pago-titulo').textContent = p ? 'Editar pago' : 'Nuevo pago';
  $('g-nombre').value = datos.nombre || '';
  $('g-monto').value = montoParaCampo(datos.monto);
  $('g-vencimiento').value = datos.vencimiento || hoyBA();
  opciones($('g-categoria'), categoriasDe('gasto'), datos.categoria || categoriasDe('gasto')[0]);
  const repite = p ? !!p.repite : !!datos.fijoId;
  document.querySelector('input[name="repite"][value="' + (repite ? 'si' : 'no') + '"]').checked = true;
  estado.pagoFijoId = datos.fijoId || '';
  actualizarAyudaRepite();
  $('pago-error').textContent = '';
  $('boton-despagar').hidden = !(p && p.estado === 'pagado');
  $('boton-borrar-pago').hidden = !(p && p.estado !== 'pagado');
  $('boton-guardar-pago').hidden = !!(p && p.estado === 'pagado');
  const previa = $('pago-previa');
  previa.hidden = true;
  if (archivo) mostrarVistaPrevia(previa, archivo);
  const link = $('pago-link');
  link.replaceChildren();
  link.hidden = !(p && p.factura);
  if (p && p.factura) link.appendChild(enlace(p.factura, '📎 Ver factura guardada'));
  $('boton-adjuntar-factura').querySelector('span').textContent =
    archivo || (p && p.factura) ? 'Cambiar factura' : 'Adjuntar factura';
}

function repiteElegido() {
  return document.querySelector('input[name="repite"]:checked').value === 'si';
}

/** Explica qué pasa con cada opción de "¿Se repite?". */
function actualizarAyudaRepite() {
  const venc = $('g-vencimiento').value;
  const dia = venc ? Number(venc.slice(8)) : null;
  const fijo = estado.datos.fijos.find((f) => f.id === estado.pagoFijoId);
  $('g-repite-ayuda').textContent = repiteElegido()
    ? (fijo ? 'Es tu gasto fijo "' + fijo.nombre + '": vence el día ' + fijo.dia + ' de cada mes.'
      : 'Se agrega a "Tus gastos fijos"' + (dia ? ' y aparece todos los meses el día ' + dia : '') + '.')
    : 'Es un pago único: no se repite el mes que viene.';
}
document.querySelectorAll('input[name="repite"]').forEach((r) => r.addEventListener('change', actualizarAyudaRepite));
$('g-vencimiento').addEventListener('change', actualizarAyudaRepite);

$('boton-nuevo-pago').addEventListener('click', () => {
  prepararPago(null);
  mostrarVista('pago');
});

$('boton-adjuntar-factura').addEventListener('click', () => {
  $('input-factura').dataset.modo = 'adjuntar';
  $('input-factura').click();
});
$('boton-subir-factura').addEventListener('click', () => {
  $('input-factura').dataset.modo = 'leer';
  $('input-factura').click();
});

$('input-factura').addEventListener('change', async () => {
  const input = $('input-factura');
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const modo = input.dataset.modo;
  const caja = modo === 'leer' ? $('estado-factura') : $('pago-error');
  caja.textContent = 'Preparando el archivo…';
  let archivo;
  try {
    archivo = await prepararArchivo(file);
  } catch (e) {
    caja.textContent = '⚠️ ' + e.message;
    return;
  }
  if (modo === 'adjuntar') {
    caja.textContent = '';
    estado.archivoPago = archivo;
    mostrarVistaPrevia($('pago-previa'), archivo);
    $('boton-adjuntar-factura').querySelector('span').textContent = 'Cambiar factura';
    return;
  }
  // Subir factura: la IA la lee y abre el formulario completo
  caja.textContent = '🔎 Leyendo la factura con IA…';
  try {
    const r = await api('leer', { archivo: archivo });
    const propuesta = r.factura || (r.mov && {
      nombre: r.mov.descripcion, monto: r.mov.monto, vencimiento: r.mov.fecha, categoria: r.mov.categoria,
    });
    caja.textContent = '';
    prepararPago(null, propuesta, archivo);
    mostrarVista('pago');
    if (!r.factura) avisar('Parece un comprobante de pago, no una factura. Revisá la fecha de vencimiento.', 5000);
  } catch (e) {
    caja.textContent = '';
    prepararPago(null, null, archivo);
    mostrarVista('pago');
    $('pago-error').textContent = '⚠️ ' + e.message + ' Completá los datos a mano: la factura se guarda igual.';
  }
});

$('form-pago').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const nombre = $('g-nombre').value.trim();
  const monto = $('g-monto').value.trim() ? parseNumeroAR($('g-monto').value) : 0;
  if (!nombre) {
    $('pago-error').textContent = 'Escribí un nombre, por ejemplo Edenor.';
    $('g-nombre').focus();
    return;
  }
  if (monto === null || monto < 0) {
    $('pago-error').textContent = 'El monto no es válido. Escribilo así: 45.500';
    return;
  }
  if (!$('g-vencimiento').value) {
    $('pago-error').textContent = 'Elegí la fecha de vencimiento.';
    return;
  }
  const repetir = repiteElegido();
  if (estado.pago && estado.pago.repite && !repetir &&
    !confirm('"' + nombre + '" va a dejar de repetirse: lo saco de tus gastos fijos y no aparece más los meses que vienen. ¿Seguro?')) return;
  const pago = {
    id: estado.pago ? estado.pago.id : undefined,
    nombre: nombre, monto: monto, vencimiento: $('g-vencimiento').value,
    categoria: $('g-categoria').value, repetir: repetir, fijoId: repetir ? estado.pagoFijoId : '',
  };
  conBoton($('boton-guardar-pago'), $('pago-error'), async () => {
    $('boton-guardar-pago').textContent = 'Guardando…';
    await api('guardarPago', { pago: pago, archivo: estado.archivoPago });
    avisar('✅ Guardado en A pagar');
    mostrarVista('apagar');
    await cargarMes(estado.mes);
  });
});

$('boton-borrar-pago').addEventListener('click', () => {
  const p = estado.pago;
  if (!p || !confirm('¿Sacar "' + p.nombre + '" de A pagar?')) return;
  conBoton($('boton-borrar-pago'), $('pago-error'), async () => {
    await api('borrarPago', { id: p.id });
    avisar('🗑️ Quitado de A pagar');
    mostrarVista('apagar');
    await cargarMes(estado.mes);
  });
});

$('boton-despagar').addEventListener('click', () => {
  const p = estado.pago;
  if (!p || !confirm('¿Marcar "' + p.nombre + '" como pendiente? Se borra el gasto que se anotó al pagarlo.')) return;
  conBoton($('boton-despagar'), $('pago-error'), async () => {
    await api('despagar', { id: p.id });
    avisar('↩️ Volvió a pendiente');
    mostrarVista('apagar');
    await cargarMes(estado.mes);
  });
});

// --- Gastos fijos ---

function prepararFijo(f) {
  estado.fijo = f;
  $('fijo-titulo').textContent = f ? 'Editar gasto fijo' : 'Nuevo gasto fijo';
  $('x-nombre').value = f ? f.nombre : '';
  $('x-dia').value = f ? f.dia : '';
  $('x-monto').value = f ? montoParaCampo(f.monto) : '';
  opciones($('x-categoria'), categoriasDe('gasto'), f ? f.categoria : categoriasDe('gasto')[0]);
  llenarSelects();
  $('x-medio').value = f ? f.medio : 'Transferencia';
  $('x-claves').value = f ? f.claves : '';
  $('fijo-error').textContent = '';
  $('boton-borrar-fijo').hidden = !f;
}

$('boton-nuevo-fijo').addEventListener('click', () => {
  prepararFijo(null);
  mostrarVista('fijo');
});

$('form-fijo').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const nombre = $('x-nombre').value.trim();
  const dia = Number($('x-dia').value);
  const monto = $('x-monto').value.trim() ? parseNumeroAR($('x-monto').value) : 0;
  if (!nombre) {
    $('fijo-error').textContent = 'Escribí un nombre, por ejemplo Alquiler.';
    $('x-nombre').focus();
    return;
  }
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) {
    $('fijo-error').textContent = 'El día de vencimiento tiene que ser un número del 1 al 31.';
    $('x-dia').focus();
    return;
  }
  if (monto === null || monto < 0) {
    $('fijo-error').textContent = 'El monto no es válido. Escribilo así: 45.500 (o dejalo vacío).';
    return;
  }
  const fijo = {
    id: estado.fijo ? estado.fijo.id : undefined, nombre: nombre, dia: dia, monto: monto,
    categoria: $('x-categoria').value, medio: $('x-medio').value, claves: $('x-claves').value.trim(),
  };
  conBoton($('boton-guardar-fijo'), $('fijo-error'), async () => {
    $('boton-guardar-fijo').textContent = 'Guardando…';
    await api('guardarFijo', { fijo: fijo });
    avisar(estado.fijo ? '✅ Gasto fijo actualizado' : '✅ Gasto fijo agregado');
    mostrarVista('apagar');
    await cargarMes(estado.mes);
  });
});

$('boton-borrar-fijo').addEventListener('click', () => {
  const f = estado.fijo;
  if (!f || !confirm('¿Borrar el gasto fijo "' + f.nombre + '"? Lo que ya pagaste queda anotado.')) return;
  conBoton($('boton-borrar-fijo'), $('fijo-error'), async () => {
    await api('borrarFijo', { id: f.id });
    avisar('🗑️ Gasto fijo borrado');
    mostrarVista('apagar');
    await cargarMes(estado.mes);
  });
});

// ============================================================
// Una categoría
// ============================================================

function abrirCategoria(tipo, nombre) {
  estado.categoria = { tipo: tipo, nombre: nombre };
  dibujarCategoria();
  mostrarVista('categoria');
}

function dibujarCategoria() {
  const { tipo, nombre } = estado.categoria;
  const d = estado.datos;
  const porCat = tipo === 'ingreso' ? 'ingresosPorCategoria' : 'gastosPorCategoria';
  const total = d.resumen[porCat][nombre] || 0;
  const mes = MESES[Number(estado.mes.slice(5)) - 1];
  $('cat-avatar').replaceChildren(avatar(nombre, tipo));
  $('cat-titulo').textContent = nombre;
  $('cat-etiqueta').textContent = (tipo === 'ingreso' ? 'Ingresos de ' : 'Gastos de ') + mes;
  $('cat-total').textContent = formatoPesos(total);
  const c = d.comparacion;
  lineaComparacion($('cat-comparacion'), c ? c.actual[porCat][nombre] || 0 : 0, c ? c.anterior[porCat][nombre] || 0 : 0, tipo);

  const caja = $('cat-presupuesto');
  caja.replaceChildren();
  const conf = d.categorias.find((x) => x.tipo === tipo && x.categoria === nombre);
  caja.hidden = !(tipo === 'gasto' && conf && conf.presupuesto > 0);
  if (!caja.hidden) {
    caja.appendChild(filaPresupuesto(conf, total, 'Gastaste ' + formatoPesos(total) + ' de ' + formatoPesos(conf.presupuesto), true));
  }
  const movs = d.movimientos.filter((m) => m.tipo === tipo && m.categoria === nombre);
  dibujarListaMovimientos($('cat-movimientos'), movs, 'No hay movimientos de ' + nombre + ' en ' + nombreMes(estado.mes) + '.', false);
}

// ============================================================
// Presupuestos
// ============================================================

function abrirPresupuestos() {
  const caja = $('lista-editar-presupuestos');
  caja.replaceChildren();
  const gastado = estado.datos.resumen.gastosPorCategoria;
  estado.datos.categorias.filter((c) => c.tipo === 'gasto').forEach((c) => {
    const fila = crear('label', 'fila-presupuesto');
    fila.appendChild(avatar(c.categoria, 'gasto', 'mini'));
    const info = crear('div');
    info.appendChild(crear('div', 'nombre', c.categoria));
    info.appendChild(crear('div', 'detalle', 'Este mes: ' + formatoPesos(gastado[c.categoria] || 0)));
    fila.appendChild(info);
    const input = document.createElement('input');
    input.inputMode = 'decimal';
    input.placeholder = 'sin tope';
    input.value = montoParaCampo(c.presupuesto);
    input.dataset.categoria = c.categoria;
    input.setAttribute('aria-label', 'Presupuesto de ' + c.categoria);
    fila.appendChild(input);
    caja.appendChild(fila);
  });
  $('presupuestos-error').textContent = '';
  mostrarVista('presupuestos');
}

$('boton-editar-presupuestos').addEventListener('click', abrirPresupuestos);

$('form-presupuestos').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const lista = [];
  for (const input of $('lista-editar-presupuestos').querySelectorAll('input')) {
    const texto = input.value.trim();
    const monto = texto ? parseNumeroAR(texto) : 0;
    if (monto === null || monto < 0) {
      $('presupuestos-error').textContent = 'El tope de ' + input.dataset.categoria + ' no es válido. Escribilo así: 80.000';
      input.focus();
      return;
    }
    lista.push({ categoria: input.dataset.categoria, monto: monto });
  }
  conBoton($('boton-guardar-presupuestos'), $('presupuestos-error'), async () => {
    $('boton-guardar-presupuestos').textContent = 'Guardando…';
    await api('presupuestos', { lista: lista });
    avisar('✅ Presupuestos guardados');
    mostrarVista('inicio');
    await cargarMes(estado.mes);
  });
});

// ============================================================
// Arranque
// ============================================================

function iniciarApp() {
  $('pantalla-login').hidden = true;
  $('app').hidden = false;
  mostrarVista('inicio');
  cargarMes(hoyBA().slice(0, 7));
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo offline, no pasa nada */ });
  });
}

if (localStorage.getItem('fin_url') && localStorage.getItem('fin_clave')) iniciarApp();
else mostrarLogin('');
