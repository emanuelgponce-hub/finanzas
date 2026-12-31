/**
 * MORLACO — App web
 * Habla con la API de Apps Script. La URL y la clave se ingresan una vez
 * y quedan guardadas solo en este dispositivo (localStorage), nunca en el código.
 */
'use strict';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
// El selector de mes no muestra meses anteriores a este.
const MES_INICIO = '2026-12';
// Colores de la torta (paleta validada para daltonismo sobre el fondo de las tarjetas). El resto va en gris.
const COLORES_TORTA = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
const COLOR_RESTO = '#5b7a71';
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
  ingreso: null,      // ingreso esperado que se está editando o cobrando
  prestamo: null,     // préstamo que se está editando
  categoria: null,    // { tipo, nombre } de la pantalla de categoría
  tortaTipo: 'gasto', // qué muestra la torta de Inicio
  avisos: [],         // avisos de la campanita
  panelAnio: null,    // año que muestra el calendario
  meta: null,         // datos de la Meta Auto (configuración)
  dolar: null,        // cotizaciones de DolarAPI: { oficial, mep, blue, leido }
  ahorro: null,       // ahorro de la Meta Auto que se está editando
  mepAyer: null,      // { fecha, venta } del MEP del día anterior (ArgentinaDatos)
  tasas: null,        // { plazoFijo, billeteras, leido } (ArgentinaDatos)
  verTodosBancos: false,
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
  return (neg ? '−' : '') + '$\u00a0' + entero + (partes[1] === '00' ? '' : ',' + partes[1]);
}

/** 1234.5 → "US$ 1.235" (los dólares se muestran redondeados) */
function formatoDolares(n) {
  return formatoPesos(Math.round(n)).replace('$', 'US$');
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
  return n ? formatoPesos(n).replace('$\u00a0', '') : '';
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

function capital(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "diciembre" (este año) o "enero 2027" (otro año). */
function nombreMesLargo(mes) {
  const [a, m] = mes.split('-').map(Number);
  return MESES[m - 1] + (String(a) !== hoyBA().slice(0, 4) ? ' ' + a : '');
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
  dibujarPastillas();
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
  dibujarPresupuestos();
  dibujarMeta();
  llenarSelects();
  if (estado.vista === 'categoria') dibujarCategoria();
}

const VISTAS = ['inicio', 'movimientos', 'cargar', 'apagar', 'pagar', 'pago', 'fijo', 'presupuesto', 'presupuestos',
  'categoria', 'avisos', 'meta', 'meta-config', 'ahorro', 'prestamo', 'ingresos', 'ingreso', 'cobrar'];
const PESTANA_DE = { pagar: 'apagar', pago: 'apagar', fijo: 'apagar', presupuesto: 'inicio', presupuestos: 'inicio',
  categoria: 'inicio', avisos: 'inicio', 'meta-config': 'meta', ahorro: 'meta', prestamo: 'apagar', ingresos: 'inicio', ingreso: 'inicio', cobrar: 'inicio' };
// Pantallas donde se ve el selector de mes
const CON_MES = ['inicio', 'movimientos', 'apagar', 'categoria', 'presupuesto', 'meta'];

function mostrarVista(nombre) {
  estado.vista = nombre;
  cerrarMenus();
  VISTAS.forEach((v) => { $('vista-' + v).hidden = v !== nombre; });
  $('selector-meses').hidden = !CON_MES.includes(nombre);
  const pestana = PESTANA_DE[nombre] || nombre;
  document.querySelectorAll('.pestanas button').forEach((b) => {
    b.classList.toggle('activa', b.dataset.vista === pestana);
  });
  window.scrollTo(0, 0);
  ajustarCifras();
}

document.querySelectorAll('.pestanas button').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.vista === 'cargar') prepararFormulario(null);
    if (b.dataset.vista === 'meta') alAbrirMeta();
    mostrarVista(b.dataset.vista);
  });
});
document.querySelectorAll('[data-volver]').forEach((b) => {
  b.addEventListener('click', () => mostrarVista(b.dataset.volver));
});
document.querySelectorAll('[data-ir]').forEach((b) => {
  b.addEventListener('click', () => mostrarVista(b.dataset.ir));
});

// ============================================================
// Selector de mes (pastillas + calendario)
// ============================================================

/** Mes de hoy (nunca antes de diciembre 2026). */
function mesActual() {
  const m = hoyBA().slice(0, 7);
  return m < MES_INICIO ? MES_INICIO : m;
}

/** Hasta dónde deja elegir el calendario: un año para adelante. */
function mesMaximo() {
  return moverMes(mesActual(), 12);
}

function dibujarPastillas() {
  const base = mesActual();
  const lista = [0, 1, 2, 3].map((i) => moverMes(base, i));
  if (!lista.includes(estado.mes)) {
    if (estado.mes < base) lista.unshift(estado.mes);
    else lista.push(estado.mes);
  }
  const caja = $('pastillas-mes');
  caja.replaceChildren();
  lista.forEach((m) => {
    const activa = m === estado.mes;
    const n = Number(m.slice(5)) - 1;
    const b = crear('button', 'pastilla-mes' + (activa ? ' activa' : ''),
      activa ? capital(nombreMesLargo(m)) : MESES_CORTOS[n]);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', activa ? 'true' : 'false');
    b.setAttribute('aria-label', nombreMes(m));
    b.addEventListener('click', () => { if (!activa) cargarMes(m); });
    caja.appendChild(b);
    if (activa) requestAnimationFrame(() => b.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  });
}

function dibujarCalendario() {
  const anio = estado.panelAnio;
  $('panel-anio').textContent = anio;
  $('anio-anterior').disabled = anio <= Number(MES_INICIO.slice(0, 4));
  $('anio-siguiente').disabled = anio >= Number(mesMaximo().slice(0, 4));
  const grilla = $('grilla-meses');
  grilla.replaceChildren();
  MESES_CORTOS.forEach((nombre, i) => {
    const m = anio + '-' + String(i + 1).padStart(2, '0');
    const b = crear('button', m === estado.mes ? 'activa' : '', nombre);
    b.type = 'button';
    b.disabled = m < MES_INICIO || m > mesMaximo();
    b.addEventListener('click', () => {
      cerrarMenus();
      cargarMes(m);
    });
    grilla.appendChild(b);
  });
}

$('boton-calendario').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const panel = $('panel-meses');
  const abrir = panel.hidden;
  cerrarMenus();
  if (!abrir) return;
  estado.panelAnio = Number(estado.mes.slice(0, 4));
  dibujarCalendario();
  panel.hidden = false;
});
$('anio-anterior').addEventListener('click', () => { estado.panelAnio--; dibujarCalendario(); });
$('anio-siguiente').addEventListener('click', () => { estado.panelAnio++; dibujarCalendario(); });

function cerrarMenus() {
  $('panel-meses').hidden = true;
  $('menu-cuenta').hidden = true;
}
document.addEventListener('click', (ev) => {
  if (!ev.target.closest('.menu')) cerrarMenus();
});

// ============================================================
// Saludo, cuenta y avisos
// ============================================================

function nombreUsuario() {
  return localStorage.getItem('morlaco_nombre') || 'Ema';
}

function saludar() {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Argentina/Buenos_Aires', hour: 'numeric', hourCycle: 'h23',
  }).formatToParts(new Date());
  const h = Number((partes.find((x) => x.type === 'hour') || { value: 12 }).value);
  const s = h >= 6 && h < 13 ? 'Buen día' : h >= 13 && h < 20 ? 'Buenas tardes' : 'Buenas noches';
  const nombre = nombreUsuario();
  $('saludo').textContent = s + ', ' + nombre;
  $('boton-cuenta').textContent = nombre.charAt(0).toUpperCase();
  const f = aFecha(hoyBA());
  $('saludo-fecha').textContent = capital(DIAS[f.getDay()]) + ' ' + f.getDate() + ' de ' + MESES[f.getMonth()];
}

$('boton-cuenta').addEventListener('click', (ev) => {
  ev.stopPropagation();
  const menu = $('menu-cuenta');
  const abrir = menu.hidden;
  cerrarMenus();
  if (!abrir) return;
  $('cuenta-nombre').value = nombreUsuario();
  menu.hidden = false;
});
$('cuenta-nombre').addEventListener('change', () => {
  const v = $('cuenta-nombre').value.trim();
  if (v) localStorage.setItem('morlaco_nombre', v);
  else localStorage.removeItem('morlaco_nombre');
  saludar();
});

/** Achica la letra de los montos medianos que no entran en su tarjeta (celulares angostos o montos muy grandes). */
function ajustarCifras() {
  document.querySelectorAll('.cifra-media').forEach((el) => {
    el.style.fontSize = '';
    if (!el.clientWidth) return; // está oculta
    let tam = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth && tam > 13) {
      tam -= 1;
      el.style.fontSize = tam + 'px';
    }
  });
}
window.addEventListener('resize', ajustarCifras);

/** Arma la lista de avisos: vencimientos cercanos, presupuestos al límite y el aviso inteligente. */
function calcularAvisos() {
  const d = estado.datos;
  const lista = [];
  d.proximos.forEach((p) => {
    const dias = diasHasta(p.vencimiento);
    if (dias > 3) return;
    lista.push({
      id: 'pago:' + p.id + ':' + p.vencimiento, icono: 'calendario', clase: dias < 0 ? 'rojo' : 'ambar',
      titulo: p.nombre + ': ' + estadoVencimiento(p).texto,
      texto: p.monto ? formatoPesos(p.monto) : 'Monto a confirmar',
      ir: () => { cargarMes(p.vencimiento.slice(0, 7)); mostrarVista('apagar'); },
    });
  });
  // Lo que depende del mes solo se calcula mirando el mes actual
  if (estado.mes === d.hoy.slice(0, 7)) {
    const gastado = d.resumen.gastosPorCategoria;
    d.categorias.filter((c) => c.tipo === 'gasto' && c.presupuesto > 0).forEach((c) => {
      const pct = (gastado[c.categoria] || 0) / c.presupuesto;
      if (pct < 0.8) return;
      lista.push({
        id: 'tope:' + c.categoria + ':' + estado.mes + ':' + (pct > 1 ? 'pasado' : '80'), icono: 'alerta',
        clase: pct > 1 ? 'rojo' : 'ambar',
        titulo: c.categoria + (pct > 1 ? ': te pasaste del presupuesto' : ': usaste el ' + Math.round(pct * 100) + '%'),
        texto: formatoPesos(gastado[c.categoria] || 0) + ' de ' + formatoPesos(c.presupuesto),
        ir: () => abrirCategoria('gasto', c.categoria),
      });
    });
    // Los de "te pasaste del tope" ya están en la lista de presupuestos
    avisosInteligentes().filter((a) => !a.id.startsWith('intel:tope'))
      .forEach((a) => lista.push(Object.assign({ icono: a.id.startsWith('intel:auto') ? 'auto' : 'sube' }, a)));
    estado.avisos = lista;
  } else {
    // Mirando otro mes: se mantienen los avisos del mes actual y se actualizan los vencimientos
    estado.avisos = lista.concat(estado.avisos.filter((a) => !a.id.startsWith('pago:')));
  }
  const dolar = avisoDolar();
  estado.avisos = estado.avisos.filter((a) => !a.id.startsWith('dolar:')).concat(dolar ? [dolar] : []);
  const vistos = (localStorage.getItem('morlaco_avisos_vistos') || '').split('|');
  $('punto-avisos').hidden = !estado.avisos.some((a) => !vistos.includes(a.id));
}

/** Cuánto cambió el MEP (venta) desde el día anterior, en %. null si no hay datos. */
function variacionMep() {
  const hoy = precioMep();
  if (!hoy || !estado.mepAyer || !estado.mepAyer.venta) return null;
  return { pct: (hoy / estado.mepAyer.venta - 1) * 100, ayer: estado.mepAyer.venta, hoy: hoy, fecha: estado.mepAyer.fecha };
}

function formatoPct(n, decimales) {
  return n.toLocaleString('es-AR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales }) + '%';
}

/** Tasas: hasta 2 decimales, sin ceros de más (20,25% · 18,5% · 21%). */
function formatoTasa(tna) {
  return (Math.round(tna * 10000) / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 }) + '%';
}

/** Alerta "El MEP subió/bajó X% desde ayer" cuando se movió 1% o más. */
function avisoDolar() {
  const v = variacionMep();
  if (!v || Math.abs(v.pct) < 1) return null;
  const subio = v.pct > 0;
  return {
    id: 'dolar:' + hoyBA() + ':' + (subio ? 'sube' : 'baja'), icono: subio ? 'sube' : 'baja', clase: 'ambar',
    titulo: 'El MEP ' + (subio ? 'subió ' : 'bajó ') + formatoPct(Math.abs(v.pct), 1) + ' desde ayer',
    texto: formatoPesos(v.ayer) + ' → ' + formatoPesos(v.hoy) + ' (venta). Es información, no una recomendación.',
    ir: () => { alAbrirMeta(); mostrarVista('meta'); setTimeout(() => $('lista-dolar').scrollIntoView({ block: 'center' }), 50); },
  };
}

function abrirAvisos() {
  const caja = $('lista-avisos');
  caja.replaceChildren();
  if (!estado.avisos.length) caja.appendChild(crear('p', 'vacio', 'No hay avisos. Todo en orden.'));
  estado.avisos.forEach((a) => {
    const item = crear('button', 'item');
    item.type = 'button';
    const ic = crear('span', 'avatar aviso-' + a.clase);
    ic.appendChild(icono(a.icono));
    item.appendChild(ic);
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', a.titulo));
    info.appendChild(crear('div', 'detalle', a.texto));
    item.appendChild(info);
    item.appendChild(icono('der'));
    item.addEventListener('click', a.ir);
    caja.appendChild(item);
  });
  localStorage.setItem('morlaco_avisos_vistos', estado.avisos.map((a) => a.id).join('|'));
  $('punto-avisos').hidden = true;
  mostrarVista('avisos');
}
$('boton-avisos').addEventListener('click', abrirAvisos);

// --- Botones "Registrar" de Inicio ---
document.querySelectorAll('[data-registrar]').forEach((b) => {
  b.addEventListener('click', () => {
    const que = b.dataset.registrar;
    if (que === 'fijo') {
      prepararFijo(null);
      mostrarVista('fijo');
      return;
    }
    prepararFormulario(null);
    if (que === 'ingreso') {
      document.querySelector('input[name="tipo"][value="ingreso"]').checked = true;
      usarUltimos();
    }
    mostrarVista('cargar');
    if (que === 'comprobante') $('input-comprobante').click();
    if (que === 'manual' || que === 'ingreso') $('f-monto').focus();
  });
});

// ============================================================
// Inicio
// ============================================================

const CIRCUNFERENCIA_ANILLO = 2 * Math.PI * 42;

function totalPresupuesto() {
  return estado.datos.categorias.filter((c) => c.tipo === 'gasto' && c.presupuesto > 0)
    .reduce((t, c) => t + c.presupuesto, 0);
}

function dibujarInicio() {
  const d = estado.datos;
  const r = d.resumen;
  const mes = nombreMesLargo(estado.mes);

  // Tarjeta principal: gastado contra presupuesto
  $('t-gastado-titulo').textContent = 'Gastado en ' + mes;
  $('t-gastado').textContent = formatoPesos(r.gastos);
  const presupuesto = totalPresupuesto();
  const anillo = $('anillo');
  anillo.hidden = !presupuesto;
  if (presupuesto) {
    const pct = r.gastos / presupuesto;
    $('t-presupuestado').textContent = 'de ' + formatoPesos(presupuesto) + ' presupuestados';
    $('anillo-pct').textContent = Math.round(pct * 100) + '%';
    $('anillo-valor').style.strokeDasharray = CIRCUNFERENCIA_ANILLO;
    $('anillo-valor').style.strokeDashoffset = CIRCUNFERENCIA_ANILLO * (1 - Math.min(1, pct));
    anillo.className = 'anillo' + (pct > 1 ? ' rojo' : pct >= 0.8 ? ' ambar' : '');
  } else {
    $('t-presupuestado').textContent = 'Todavía no definiste presupuesto';
  }
  dibujarProyeccion(r, presupuesto);
  $('boton-ver-presupuesto').querySelector('span').textContent = presupuesto ? 'Ver presupuesto completo' : 'Definir presupuesto';

  // Saldo del mes
  // En la tarjeta chica, sin centavos (el detalle de abajo los mantiene)
  $('t-saldo').textContent = formatoPesos(Math.round(r.saldo));
  $('t-saldo').className = 'cifra-media' + (r.saldo < 0 ? ' negativo' : '');
  ajustarCifras();
  const det = $('t-saldo-detalle');
  det.replaceChildren('Ingresos ' + formatoPesos(r.ingresos));
  det.appendChild(crear('br'));
  det.appendChild(document.createTextNode('Gastos ' + formatoPesos(r.gastos)));
  if (r.pendiente) {
    det.appendChild(crear('br'));
    det.appendChild(document.createTextNode('Tras pagar lo pendiente: ' + formatoPesos(r.saldo - r.pendiente)));
  }

  dibujarQueda();

  // Contra el mes anterior
  const c = d.comparacion;
  const v = c ? variacion(c.actual.gastos, c.anterior.gastos) : null;
  $('t-vs-titulo').textContent = 'vs ' + MESES[Number(moverMes(estado.mes, -1).slice(5)) - 1];
  const vs = $('t-vs');
  const vsDet = $('t-vs-detalle');
  if (v === null) {
    vs.textContent = '—';
    vs.className = 'cifra-media';
    vsDet.className = 'mini-detalle';
    vsDet.textContent = 'Sin gastos del mes anterior para comparar';
  } else {
    const clase = v > 0 ? 'malo' : v < 0 ? 'bueno' : '';
    vs.textContent = (v > 0 ? '↑ ' : v < 0 ? '↓ ' : '') + Math.abs(v) + '%';
    vs.className = 'cifra-media ' + clase;
    vsDet.className = 'mini-detalle ' + clase;
    vsDet.textContent = (v > 0 ? 'Gastando más este mes' : v < 0 ? 'Gastando menos este mes' : 'Igual que el mes pasado') +
      (c.parcial ? ' (a esta altura)' : '');
  }

  // Aviso inteligente
  const a = estado.mes === d.hoy.slice(0, 7) ? avisoInteligente() : null;
  const caja = $('aviso-inteligente');
  caja.hidden = !a;
  if (a) {
    caja.className = 'tarjeta aviso-inteligente ' + a.clase;
    caja.querySelector('use').setAttribute('href', a.id.startsWith('intel:auto') ? '#i-auto' : '#i-alerta');
    $('aviso-titulo').textContent = a.titulo;
    $('aviso-texto').textContent = a.texto;
    $('aviso-enlace').onclick = a.ir;
  }

  dibujarTorta();
  calcularAvisos();
}

/** "Se agotaría aprox. el 24 de diciembre" según el ritmo de gasto (solo en el mes actual). */
function dibujarProyeccion(r, presupuesto) {
  const el = $('t-proyeccion');
  const hoy = estado.datos.hoy;
  el.hidden = !presupuesto || estado.mes !== hoy.slice(0, 7);
  if (el.hidden) return;
  const dia = Number(hoy.slice(8));
  const [a, m] = estado.mes.split('-').map(Number);
  const diasMes = new Date(a, m, 0).getDate();
  const texto = el.querySelector('span');
  const b = (t) => crear('b', '', t);
  // Los gastos fijos no marcan el ritmo: se suman aparte (los pagados y los que faltan pagar).
  const fijosPagados = estado.datos.movimientos.filter((x) => x.tipo === 'gasto' && x.fijo).reduce((t, x) => t + x.monto, 0);
  const variable = r.gastos - fijosPagados;
  const comprometido = r.gastos + (r.fijosPendiente || 0);
  let clase = '';
  if (r.gastos > presupuesto) {
    clase = 'rojo';
    texto.replaceChildren('Ya te pasaste del presupuesto por ', b(formatoPesos(r.gastos - presupuesto)));
  } else if (comprometido > presupuesto) {
    clase = 'rojo';
    texto.replaceChildren('Con los gastos fijos que faltan pagar te pasás por ', b(formatoPesos(comprometido - presupuesto)));
  } else if (variable <= 0) {
    texto.replaceChildren('Todavía no hay gastos del día a día para calcular tu ritmo.');
  } else {
    const ritmo = variable / dia;
    const diaAgota = dia + Math.floor((presupuesto - comprometido) / ritmo);
    if (diaAgota >= diasMes) {
      texto.replaceChildren('A este ritmo te alcanza: terminarías el mes en ',
        b(formatoPesos(comprometido + ritmo * (diasMes - dia))));
    } else {
      clase = 'ambar';
      texto.replaceChildren('A este ritmo, se agotaría aprox. el ', b(diaAgota + ' de ' + MESES[m - 1]));
    }
  }
  el.className = 'proyeccion ' + clase;
  el.querySelector('use').setAttribute('href', clase === 'rojo' ? '#i-alerta' : '#i-sube');
}

/** Lo más importante para mostrar en Inicio. */
function avisoInteligente() {
  return avisosInteligentes()[0] || null;
}

/** Todos los avisos inteligentes, en orden de importancia: tope pasado, ahorro del auto, categoría que subió. */
function avisosInteligentes() {
  const a = avisoTopeOSuba();
  const auto = avisoAhorroAuto();
  return (a && a.id.startsWith('intel:tope') ? [a, auto] : [auto, a]).filter(Boolean);
}

/** Gasto estimado a fin de mes (mes actual): lo gastado + lo que falta pagar + el ritmo del día a día. */
function gastoFinDeMes(r) {
  const hoy = estado.datos.hoy;
  const dia = Number(hoy.slice(8));
  const [a, m] = estado.mes.split('-').map(Number);
  const diasMes = new Date(a, m, 0).getDate();
  const fijosPagados = estado.datos.movimientos.filter((x) => x.tipo === 'gasto' && x.fijo).reduce((t, x) => t + x.monto, 0);
  const ritmo = Math.max(0, r.gastos - fijosPagados) / dia;
  return r.gastos + (r.pendiente || 0) + ritmo * (diasMes - dia);
}

/** "Con este ritmo no llegás al ahorro del auto" (solo en el mes actual y si hay ingresos cargados). */
function avisoAhorroAuto() {
  const d = estado.datos;
  if (!estado.meta || estado.mes !== d.hoy.slice(0, 7) || !d.resumen.ingresos) return null;
  const planeado = ahorroPlaneado(estado.mes);
  if (!planeado) return null;
  const quedaria = d.resumen.ingresos - gastoFinDeMes(d.resumen);
  if (quedaria >= planeado) return null;
  return {
    id: 'intel:auto:' + estado.mes, clase: 'ambar',
    titulo: 'Con este ritmo no llegás al ahorro del auto',
    texto: 'Si seguís gastando así, a fin de mes te quedarían ' + formatoPesos(Math.max(0, Math.round(quedaria))) +
      ' y el plan pide ' + formatoPesos(planeado) + ' (faltan ' + formatoPesos(Math.round(planeado - quedaria)) + ').',
    ir: () => { alAbrirMeta(); mostrarVista('meta'); },
  };
}

/** Una categoría que se pasó del tope, o que subió mucho contra el mes anterior. */
function avisoTopeOSuba() {
  const d = estado.datos;
  const gastado = d.resumen.gastosPorCategoria;
  const pasada = d.categorias.filter((c) => c.tipo === 'gasto' && c.presupuesto > 0 && (gastado[c.categoria] || 0) > c.presupuesto)
    .sort((x, y) => (gastado[y.categoria] - y.presupuesto) - (gastado[x.categoria] - x.presupuesto))[0];
  if (pasada) {
    return {
      id: 'intel:tope:' + pasada.categoria + ':' + estado.mes, clase: 'rojo',
      titulo: 'Te pasaste en ' + pasada.categoria,
      texto: 'Llevás ' + formatoPesos(gastado[pasada.categoria]) + ' y el tope es ' + formatoPesos(pasada.presupuesto) +
        ': ' + formatoPesos(gastado[pasada.categoria] - pasada.presupuesto) + ' de más.',
      ir: () => abrirCategoria('gasto', pasada.categoria),
    };
  }
  const c = d.comparacion;
  if (!c) return null;
  let mejor = null;
  Object.keys(c.actual.gastosPorCategoria).forEach((cat) => {
    const act = c.actual.gastosPorCategoria[cat] || 0;
    const ant = c.anterior.gastosPorCategoria[cat] || 0;
    // Solo subas grandes: +30% y al menos $10.000 de diferencia
    if (ant > 0 && act > ant * 1.3 && act - ant >= 10000 && (!mejor || act - ant > mejor.dif)) {
      mejor = { cat: cat, act: act, ant: ant, dif: act - ant };
    }
  });
  if (!mejor) return null;
  return {
    id: 'intel:sube:' + mejor.cat + ':' + estado.mes, clase: 'ambar',
    titulo: mejor.cat + ' subió ' + variacion(mejor.act, mejor.ant) + '%',
    texto: 'Llevás ' + formatoPesos(mejor.act) + ' contra ' + formatoPesos(mejor.ant) + ' ' + textoComparacion() +
      ' (' + formatoPesos(mejor.dif) + ' más).',
    ir: () => abrirCategoria('gasto', mejor.cat),
  };
}

$('boton-ver-presupuesto').addEventListener('click', () => {
  if (!totalPresupuesto()) return abrirPresupuestos();
  mostrarVista('presupuesto');
});

function dibujarPresupuestos() {
  $('presupuesto-titulo').textContent = 'Presupuesto de ' + nombreMesLargo(estado.mes);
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
  // Total del mes (lo mismo que el anillo de Inicio)
  const total = totalPresupuesto();
  const fila = filaPresupuesto({ categoria: 'Total', presupuesto: total }, estado.datos.resumen.gastos,
    'Todo el mes: ' + formatoPesos(estado.datos.resumen.gastos) + ' de ' + formatoPesos(total), true);
  const cab = crear('div', 'total-presupuesto');
  cab.appendChild(fila);
  const sinTope = Object.keys(gastado).filter((k) => !conTope.some((c) => c.categoria === k));
  if (sinTope.length) {
    cab.appendChild(crear('p', 'ayuda', 'El presupuesto del mes es la suma de los topes. Lo gastado incluye también ' +
      'las categorías sin tope (' + sinTope.join(', ') + ').'));
  }
  caja.appendChild(cab);
  conTope
    .map((c) => ({ c: c, usado: gastado[c.categoria] || 0 }))
    .sort((x, y) => y.usado / y.c.presupuesto - x.usado / x.c.presupuesto)
    .forEach(({ c, usado }) => {
      const f = filaPresupuesto(c, usado, c.categoria);
      f.classList.add('tocable');
      f.addEventListener('click', () => abrirCategoria('gasto', c.categoria));
      caja.appendChild(f);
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

/** Torta (anillo) por categoría: las 7 más grandes con color, el resto en gris. Cada parte abre su categoría. */
function dibujarTorta() {
  const tipo = estado.tortaTipo;
  const r = estado.datos.resumen;
  const mapa = tipo === 'ingreso' ? r.ingresosPorCategoria : r.gastosPorCategoria;
  const total = tipo === 'ingreso' ? r.ingresos : r.gastos;
  const items = Object.keys(mapa).filter((k) => mapa[k] > 0).sort((a, b) => mapa[b] - mapa[a]);
  $('torta-etiqueta').textContent = tipo === 'ingreso' ? 'Ingresos' : 'Gastos';
  $('torta-total').textContent = formatoPesos(total);

  const NS = 'http://www.w3.org/2000/svg';
  const svg = $('torta-svg');
  svg.replaceChildren();
  const R = 76;
  const C = 2 * Math.PI * R;
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('transform', 'rotate(-90 100 100)');
  const fondo = document.createElementNS(NS, 'circle');
  fondo.setAttribute('cx', 100); fondo.setAttribute('cy', 100); fondo.setAttribute('r', R);
  fondo.setAttribute('fill', 'none'); fondo.setAttribute('stroke', 'var(--interno)'); fondo.setAttribute('stroke-width', 30);
  g.appendChild(fondo);
  const color = (i) => (i < COLORES_TORTA.length ? COLORES_TORTA[i] : COLOR_RESTO);
  // Partes: las primeras 7 sueltas, el resto juntas
  const partes = items.slice(0, COLORES_TORTA.length).map((k, i) => ({ nombre: k, valor: mapa[k], color: color(i) }));
  const resto = items.slice(COLORES_TORTA.length);
  if (resto.length) partes.push({ nombre: 'Resto (' + resto.join(', ') + ')', valor: resto.reduce((t, k) => t + mapa[k], 0), color: COLOR_RESTO });
  const hueco = partes.length > 1 ? 2.5 : 0;
  let inicio = 0;
  partes.forEach((p) => {
    const largo = total ? (p.valor / total) * C : 0;
    const arco = document.createElementNS(NS, 'circle');
    arco.setAttribute('cx', 100); arco.setAttribute('cy', 100); arco.setAttribute('r', R);
    arco.setAttribute('fill', 'none'); arco.setAttribute('stroke', p.color); arco.setAttribute('stroke-width', 30);
    arco.setAttribute('stroke-dasharray', Math.max(largo - hueco, 0.8) + ' ' + C);
    arco.setAttribute('stroke-dashoffset', -inicio);
    arco.style.cursor = resto.includes(p.nombre) || p.nombre.startsWith('Resto') ? 'default' : 'pointer';
    const t = document.createElementNS(NS, 'title');
    t.textContent = p.nombre + ': ' + formatoPesos(p.valor) + ' (' + Math.round(p.valor * 100 / total) + '%)';
    arco.appendChild(t);
    if (!p.nombre.startsWith('Resto')) arco.addEventListener('click', () => abrirCategoria(tipo, p.nombre));
    g.appendChild(arco);
    inicio += largo;
  });
  svg.appendChild(g);

  const lista = $('torta-lista');
  lista.replaceChildren();
  if (!items.length) {
    lista.appendChild(crear('p', 'vacio', tipo === 'ingreso' ? 'No hay ingresos este mes.' : 'No hay gastos este mes.'));
    return;
  }
  const c = estado.datos.comparacion;
  const porCat = tipo === 'ingreso' ? 'ingresosPorCategoria' : 'gastosPorCategoria';
  items.forEach((cat, i) => {
    const valor = mapa[cat];
    const fila = crear('button', 'fila-torta');
    fila.type = 'button';
    const punto = crear('span', 'color');
    punto.style.background = color(i);
    fila.appendChild(punto);
    const celda = crear('span', 'celda-nombre');
    celda.appendChild(crear('span', 'nombre', cat));
    const v = c ? pastillaVariacion(variacion(c.actual[porCat][cat] || 0, c.anterior[porCat][cat] || 0), tipo) : null;
    if (v) celda.appendChild(v);
    fila.appendChild(celda);
    fila.appendChild(crear('span', 'monto', formatoPesos(valor)));
    fila.appendChild(crear('span', 'porcentaje', Math.round(valor * 100 / total) + '%'));
    fila.addEventListener('click', () => abrirCategoria(tipo, cat));
    lista.appendChild(fila);
  });
}

document.querySelectorAll('input[name="torta-tipo"]').forEach((r) => {
  r.addEventListener('change', () => {
    estado.tortaTipo = r.value;
    dibujarTorta();
  });
});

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
    if (m.comprobante) partes.push('con comprobante');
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
  ['f-medio', 'p-medio', 'x-medio', 'r-medio', 'i-medio', 'c-medio'].forEach((id) => {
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
  if (p.factura) detalle.push('con factura');
  if (!p.monto) detalle.push('monto a confirmar');
  else if (p.estimado) detalle[0] = '↻ monto estimado';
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
  $('t-falta-titulo').textContent = 'Falta pagar en ' + nombreMesLargo(estado.mes);
  $('t-falta').textContent = formatoPesos(r.pendiente);
  $('t-fijos').textContent = formatoPesos(r.fijos);
  $('t-fijos-detalle').textContent = r.fijosPendiente
    ? 'Pagado ' + formatoPesos(r.fijosPagado) + ' · falta ' + formatoPesos(r.fijosPendiente) : '';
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
  const sueltos = pagos.filter((p) => !p.prestamoId); // las cuotas de préstamos van en su sección
  if (!sueltos.length) {
    lista.appendChild(crear('p', 'vacio', pagos.length ? 'Fuera de los préstamos, nada para pagar en ' + nombreMes(estado.mes) + '.' : d.fijos.length
      ? 'Nada para pagar en ' + nombreMes(estado.mes) + '.'
      : 'Agregá tus gastos fijos abajo, o subí una factura.'));
  }
  sueltos.forEach((p) => lista.appendChild(itemPago(p, false)));
  dibujarPrestamos();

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
    info.appendChild(crear('div', 'detalle', '↻ todos los meses, el día ' + f.dia + ' · ' + f.medio + (f.variable ? ' · varía' : '')));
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
  const prestamo = p.prestamoId ? estado.datos.prestamos.lista.find((x) => x.id === p.prestamoId) : null;
  $('p-medio').value = fijo ? fijo.medio : prestamo ? prestamo.medio : 'Transferencia';
  $('boton-editar-pago').hidden = !!prestamo; // la cuota se edita desde el préstamo
  $('pagar-error').textContent = '';
  $('pagar-estimado').hidden = !p.estimado;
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
  document.querySelector('input[name="x-variable"][value="' + (f && f.variable ? 'si' : 'no') + '"]').checked = true;
  ayudaVariable();
  $('fijo-error').textContent = '';
  $('boton-borrar-fijo').hidden = !f;
}

function montoVariable() {
  return document.querySelector('input[name="x-variable"]:checked').value === 'si';
}

function ayudaVariable() {
  $('x-ayuda').textContent = montoVariable()
    ? 'El monto es una estimación. Lo corregís al pagar y el mes que viene se usa ese importe.'
    : 'Todos los meses se usa el mismo monto.';
}
document.querySelectorAll('input[name="x-variable"]').forEach((r) => r.addEventListener('change', ayudaVariable));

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
    variable: montoVariable(),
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

// --- Ingresos esperados y "Te queda para gastar" ---

function dibujarQueda() {
  const q = estado.datos.ingresosEsperados || { lista: [], esperado: 0, aPagar: 0, atrasado: 0, queda: 0 };
  const hay = q.lista.length > 0;
  $('t-queda').textContent = hay ? formatoPesos(q.queda) : '—';
  $('t-queda').className = hay && q.queda < 0 ? 'negativo' : '';
  $('t-queda-detalle').textContent = hay
    ? 'Esperás cobrar ' + formatoPesos(q.esperado) + ' · a pagar ' + formatoPesos(q.aPagar)
    : 'Cargá cuánto esperás cobrar para calcularlo';

  $('ingresos-titulo').textContent = 'Te queda en ' + nombreMesLargo(estado.mes);
  const cuentas = $('queda-cuentas');
  cuentas.replaceChildren();
  const fila = (texto, monto, clase) => {
    const f = crear('div', 'cuenta' + (clase || ''));
    f.appendChild(crear('span', '', texto));
    f.appendChild(crear('b', '', monto));
    cuentas.appendChild(f);
  };
  fila('Ingresos esperados', formatoPesos(q.esperado));
  fila('A pagar este mes', '− ' + formatoPesos(q.aPagar - q.atrasado));
  if (q.atrasado) fila('Atrasado de meses anteriores', '− ' + formatoPesos(q.atrasado));
  fila('Te queda para gastar', formatoPesos(q.queda), ' total' + (q.queda < 0 ? ' negativo' : ''));

  const lista = $('lista-ingresos');
  lista.replaceChildren();
  if (!hay) lista.appendChild(crear('p', 'vacio', 'No hay ingresos esperados en ' + nombreMes(estado.mes) + '.'));
  q.lista.forEach((x) => lista.appendChild(itemIngreso(x)));
}

function itemIngreso(x) {
  const listo = !!x.movId || x.recibido >= x.monto;
  const item = crear('div', 'item');
  item.setAttribute('role', 'button');
  item.tabIndex = 0;
  item.appendChild(avatar(x.categoria, 'ingreso'));
  const info = crear('div', 'info');
  info.appendChild(crear('div', 'titulo', x.nombre));
  info.appendChild(crear('div', 'detalle', x.recibido && !listo ? 'ya cobraste ' + formatoPesos(x.recibido)
    : x.dia ? 'el día ' + x.dia : 'estimado, sin día fijo'));
  item.appendChild(info);
  const lado = crear('div', 'lado');
  lado.appendChild(crear('div', 'importe', formatoPesos(listo ? x.recibido : x.monto)));
  if (listo) {
    lado.appendChild(crear('span', 'pastilla menta', x.fechaCobro ? 'cobrado ' + fechaCorta(x.fechaCobro) : 'cobrado'));
  } else {
    const b = crear('button', 'boton-pagar');
    b.type = 'button';
    b.appendChild(icono('check'));
    b.appendChild(document.createTextNode('Ya cobré'));
    b.addEventListener('click', (ev) => { ev.stopPropagation(); abrirCobro(x); });
    lado.appendChild(b);
  }
  item.appendChild(lado);
  const abrir = () => { prepararIngreso(x); mostrarVista('ingreso'); };
  item.addEventListener('click', abrir);
  item.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target === item) abrir(); });
  return item;
}

function prepararIngreso(x) {
  estado.ingreso = x;
  $('ingreso-titulo').textContent = x ? 'Editar ingreso esperado' : 'Nuevo ingreso esperado';
  $('i-nombre').value = x ? x.nombre : '';
  $('i-monto').value = x ? montoParaCampo(x.monto) : '';
  $('i-dia').value = x && x.dia ? x.dia : '';
  opciones($('i-categoria'), categoriasDe('ingreso'), x ? x.categoria : categoriasDe('ingreso')[0]);
  llenarSelects();
  $('i-medio').value = x ? x.medio : 'Transferencia';
  $('ingreso-error').textContent = '';
  $('boton-borrar-ingreso').hidden = !x;
}

function abrirCobro(x) {
  estado.ingreso = x;
  $('cobrar-titulo').textContent = 'Cobré ' + x.nombre;
  $('c-monto').value = montoParaCampo(Math.round((x.monto - x.recibido) * 100) / 100);
  // Si estás mirando otro mes, propone una fecha de ese mes
  $('c-fecha').value = hoyBA().slice(0, 7) === estado.mes ? hoyBA() : x.fecha || estado.mes + '-01';
  llenarSelects();
  $('c-medio').value = x.medio;
  $('cobrar-error').textContent = '';
  mostrarVista('cobrar');
}

$('tarjeta-queda').addEventListener('click', () => mostrarVista('ingresos'));
$('boton-nuevo-ingreso').addEventListener('click', () => {
  prepararIngreso(null);
  mostrarVista('ingreso');
});

$('form-ingreso').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const error = $('ingreso-error');
  const falla = (texto, campo) => { error.textContent = texto; $(campo).focus(); };
  const d = {
    id: estado.ingreso ? estado.ingreso.id : undefined, nombre: $('i-nombre').value.trim(), monto: parseNumeroAR($('i-monto').value),
    dia: Number($('i-dia').value) || 0, categoria: $('i-categoria').value, medio: $('i-medio').value,
  };
  if (!d.nombre) return falla('Escribí un nombre, por ejemplo Sueldo.', 'i-nombre');
  if (!(d.monto > 0)) return falla('Escribí cuánto esperás cobrar, por ejemplo 500.000', 'i-monto');
  if (!Number.isInteger(d.dia) || d.dia < 0 || d.dia > 31) return falla('El día tiene que ser del 1 al 31, o vacío.', 'i-dia');
  conBoton($('boton-guardar-ingreso'), error, async () => {
    $('boton-guardar-ingreso').textContent = 'Guardando…';
    await api('guardarIngreso', { ingreso: d });
    avisar('✅ Ingreso esperado guardado');
    mostrarVista('ingresos');
    await cargarMes(estado.mes);
  });
});

$('boton-borrar-ingreso').addEventListener('click', () => {
  const x = estado.ingreso;
  if (!x || !confirm('¿Borrar el ingreso esperado "' + x.nombre + '"? Lo que ya cobraste queda en Movimientos.')) return;
  conBoton($('boton-borrar-ingreso'), $('ingreso-error'), async () => {
    await api('borrarIngreso', { id: x.id });
    avisar('🗑️ Ingreso esperado borrado');
    mostrarVista('ingresos');
    await cargarMes(estado.mes);
  });
});

$('form-cobrar').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const monto = parseNumeroAR($('c-monto').value);
  if (!(monto > 0)) {
    $('cobrar-error').textContent = 'Escribí cuánto cobraste, por ejemplo 500.000';
    $('c-monto').focus();
    return;
  }
  conBoton($('boton-confirmar-cobro'), $('cobrar-error'), async () => {
    await api('confirmarIngreso', { id: estado.ingreso.id, mes: estado.mes, monto: monto, fecha: $('c-fecha').value, medio: $('c-medio').value });
    avisar('✅ Ingreso sumado a tu saldo');
    mostrarVista('ingresos');
    await cargarMes(estado.mes);
  });
});

// --- Préstamos ---

function dibujarPrestamos() {
  const d = estado.datos.prestamos || { lista: [], totalMes: 0, proximoFin: null };
  const activos = d.lista.filter((p) => !p.terminado);
  const terminados = d.lista.filter((p) => p.terminado);

  $('prestamos-total').hidden = !d.lista.length;
  $('pr-total-titulo').textContent = 'Cuotas de ' + nombreMesLargo(estado.mes);
  $('pr-total').textContent = formatoPesos(d.totalMes);
  const f = d.proximoFin;
  $('pr-baja').textContent = f
    ? 'Baja ' + formatoPesos(f.baja) + ' por mes desde ' + nombreMes(f.desde) + ', cuando termina ' + f.nombres.join(' y ') + '.' : '';

  const lista = $('lista-prestamos');
  lista.replaceChildren();
  if (!activos.length) {
    const vacio = crear('div', 'tarjeta lista-tarjeta');
    vacio.appendChild(crear('p', 'vacio', terminados.length ? 'Terminaste de pagar todos tus préstamos.' : 'Todavía no cargaste préstamos.'));
    lista.appendChild(vacio);
  }
  activos.forEach((p) => lista.appendChild(tarjetaPrestamo(p)));

  $('prestamos-terminados').hidden = !terminados.length;
  $('pr-terminados-titulo').textContent = 'Terminados (' + terminados.length + ')';
  $('lista-terminados').replaceChildren(...terminados.map(tarjetaPrestamo));
  ajustarCifras();
}

function tarjetaPrestamo(p) {
  const caja = crear('div', 'tarjeta prestamo');
  const cab = crear('button', 'prestamo-cabecera');
  cab.type = 'button';
  cab.setAttribute('aria-label', 'Editar ' + p.nombre);
  cab.appendChild(avatar('Préstamos', 'gasto'));
  const info = crear('div', 'info');
  info.appendChild(crear('div', 'titulo', p.nombre));
  info.appendChild(crear('div', 'detalle', [p.entidad, 'día ' + p.dia, p.auto ? 'débito automático' : p.medio].filter(Boolean).join(' · ')));
  cab.appendChild(info);
  cab.appendChild(crear('span', 'importe', formatoPesos(p.monto)));
  cab.addEventListener('click', () => { prepararPrestamo(p); mostrarVista('prestamo'); });
  caja.appendChild(cab);

  const pista = crear('div', 'pista grande');
  const relleno = crear('div', 'relleno');
  relleno.style.width = (p.pagadas / p.total * 100) + '%';
  pista.appendChild(relleno);
  caja.appendChild(pista);
  const [a, m] = p.fin.split('-').map(Number);
  const pie = crear('div', 'prestamo-pie');
  pie.appendChild(crear('span', '', p.pagadas + ' de ' + p.total + ' pagadas'));
  pie.appendChild(crear('span', '', (p.terminado ? 'Terminó en ' : 'Termina en ') + MESES[m - 1] + ' ' + a));
  caja.appendChild(pie);
  if (!p.terminado) {
    caja.appendChild(crear('p', 'prestamo-falta', (p.faltan === 1 ? 'Falta 1 cuota: ' : 'Faltan ' + p.faltan + ' cuotas: ') + formatoPesos(p.faltaPagar)));
  }

  estado.datos.pagos.filter((x) => x.prestamoId === p.id).forEach((x) => caja.appendChild(filaCuota(x, p)));
  return caja;
}

/** Una cuota del mes, con "No se debitó" si ya está pagada o "Ya lo pagué" si está pendiente. */
function filaCuota(x, p) {
  const fila = crear('div', 'cuota');
  const numero = x.nombre.split(' - ').pop().replace(/^c/, 'C');
  const info = crear('div', 'info');
  info.appendChild(crear('b', '', numero));
  const espera = x.estado === 'pendiente' && p.auto && !x.rechazada;
  const est = estadoVencimiento(x);
  info.appendChild(x.estado === 'pagado'
    ? crear('span', 'pastilla menta', (p.auto ? 'debitada ' : 'pagada ') + fechaCorta(x.fechaPago || x.vencimiento))
    : espera ? crear('span', 'pastilla', 'se debita sola el ' + fechaCorta(x.vencimiento))
      : crear('span', 'pastilla ' + (x.rechazada ? 'rojo' : est.color), x.rechazada ? 'pendiente · era el ' + fechaCorta(x.vencimiento) : est.texto));
  fila.appendChild(info);
  if (x.estado === 'pagado') {
    const b = crear('button', 'boton-chico', p.auto ? 'No se debitó' : 'No la pagué');
    b.type = 'button';
    b.addEventListener('click', async () => {
      if (!confirm('¿Volver a pendiente la ' + numero.toLowerCase() + ' de "' + p.nombre + '"? Se borra el gasto de ' + formatoPesos(x.monto) + '.')) return;
      b.disabled = true;
      try {
        await api('despagar', { id: x.id });
        avisar('↩️ La cuota volvió a pendiente');
        await cargarMes(estado.mes);
      } catch (e) {
        avisar('⚠️ ' + e.message);
        b.disabled = false;
      }
    });
    fila.appendChild(b);
  } else if (!espera) {
    const b = crear('button', 'boton-pagar');
    b.type = 'button';
    b.appendChild(icono('check'));
    b.appendChild(document.createTextNode('Ya lo pagué'));
    b.addEventListener('click', () => abrirPagar(x));
    fila.appendChild(b);
  }
  return fila;
}

function prestamoAutomatico() {
  return document.querySelector('input[name="r-auto"]:checked').value === 'si';
}

function ayudaPrestamo() {
  $('r-ayuda').textContent = prestamoAutomatico()
    ? 'Al llegar el día, la cuota se anota sola como gasto pagado.'
    : 'La cuota queda pendiente y el bot te avisa. La marcás con "Ya lo pagué".';
}
document.querySelectorAll('input[name="r-auto"]').forEach((r) => r.addEventListener('change', ayudaPrestamo));

function prepararPrestamo(p) {
  estado.prestamo = p;
  $('prestamo-titulo').textContent = p ? 'Editar préstamo' : 'Nuevo préstamo';
  $('r-nombre').value = p ? p.nombre : '';
  $('r-entidad').value = p ? p.entidad : '';
  $('r-numero').value = p ? p.numero : '';
  $('r-monto').value = p ? montoParaCampo(p.monto) : '';
  $('r-cuota').value = p ? p.cuotaRef : '';
  $('r-total').value = p ? p.total : '';
  $('r-dia').value = p ? p.dia : '';
  const actual = hoyBA().slice(0, 7);
  const meses = [];
  for (let i = 0; i < 13; i++) meses.push(moverMes(actual, i));
  if (p && !meses.includes(p.mesRef)) meses.unshift(p.mesRef);
  opciones($('r-mes'), meses.map((m) => [m, capital(nombreMes(m))]), p ? p.mesRef : actual);
  llenarSelects();
  $('r-medio').value = p ? p.medio : 'Débito';
  document.querySelector('input[name="r-auto"][value="' + (!p || p.auto ? 'si' : 'no') + '"]').checked = true;
  ayudaPrestamo();
  $('prestamo-error').textContent = '';
  $('boton-borrar-prestamo').hidden = !p;
}

$('boton-nuevo-prestamo').addEventListener('click', () => {
  prepararPrestamo(null);
  mostrarVista('prestamo');
});

$('form-prestamo').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const error = $('prestamo-error');
  const falla = (texto, campo) => { error.textContent = texto; $(campo).focus(); };
  const entero = (id) => Number($(id).value);
  const d = {
    id: estado.prestamo ? estado.prestamo.id : undefined, nombre: $('r-nombre').value.trim(), entidad: $('r-entidad').value.trim(),
    numero: $('r-numero').value.trim(), monto: parseNumeroAR($('r-monto').value), cuota: entero('r-cuota'), total: entero('r-total'),
    dia: entero('r-dia'), medio: $('r-medio').value, auto: prestamoAutomatico(), mes: $('r-mes').value,
  };
  if (!d.nombre) return falla('Escribí un nombre, por ejemplo Préstamo personal.', 'r-nombre');
  if (!(d.monto > 0)) return falla('Escribí el monto de la cuota, por ejemplo 81.921,07', 'r-monto');
  if (!Number.isInteger(d.total) || d.total < 1) return falla('Escribí el total de cuotas.', 'r-total');
  if (!Number.isInteger(d.cuota) || d.cuota < 1 || d.cuota > d.total) return falla('La cuota actual tiene que estar entre 1 y ' + d.total + '.', 'r-cuota');
  if (!Number.isInteger(d.dia) || d.dia < 1 || d.dia > 31) return falla('El día de débito tiene que ser del 1 al 31.', 'r-dia');
  conBoton($('boton-guardar-prestamo'), error, async () => {
    $('boton-guardar-prestamo').textContent = 'Guardando…';
    await api('guardarPrestamo', { prestamo: d });
    avisar(estado.prestamo ? '✅ Préstamo actualizado' : '✅ Préstamo agregado');
    mostrarVista('apagar');
    await cargarMes(estado.mes);
  });
});

$('boton-borrar-prestamo').addEventListener('click', () => {
  const p = estado.prestamo;
  if (!p || !confirm('¿Borrar el préstamo "' + p.nombre + '"? Las cuotas pagadas quedan anotadas en Movimientos.')) return;
  conBoton($('boton-borrar-prestamo'), $('prestamo-error'), async () => {
    await api('borrarPrestamo', { id: p.id });
    avisar('🗑️ Préstamo borrado');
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
    mostrarVista('presupuesto');
    await cargarMes(estado.mes);
  });
});

// ============================================================
// Meta Auto
// ============================================================

async function cargarMeta() {
  try {
    const r = await api('meta');
    estado.meta = r.meta;
    $('meta-estado').textContent = '';
  } catch (e) {
    if (e.claveIncorrecta) return mostrarLogin('La clave cambió: ingresala de nuevo.');
    $('meta-estado').textContent = '⚠️ No pude leer la meta: ' + e.message;
  }
  metaCambio();
}

function metaCambio() {
  dibujarMeta();
  if (estado.datos) dibujarInicio();
}

/** Lee las cotizaciones de DolarAPI. Si no hay señal, usa las últimas que guardó. */
async function cargarDolar() {
  const boton = $('boton-dolar');
  boton.disabled = true;
  try {
    const r = await fetch('https://dolarapi.com/v1/dolares', { cache: 'no-store' });
    if (!r.ok) throw new Error('DolarAPI respondió ' + r.status);
    const por = {};
    (await r.json()).forEach((x) => { por[x.casa] = x; });
    if (!por.bolsa) throw new Error('No vino el dólar MEP');
    estado.dolar = { oficial: por.oficial, mep: por.bolsa, blue: por.blue, leido: new Date().toISOString() };
    localStorage.setItem('morlaco_dolar', JSON.stringify(estado.dolar));
  } catch (e) {
    const guardado = localStorage.getItem('morlaco_dolar');
    estado.dolar = guardado ? Object.assign(JSON.parse(guardado), { viejo: true }) : null;
  } finally {
    boton.disabled = false;
  }
  await cargarMepAyer();
  dibujarMeta();
  if (estado.datos) calcularAvisos();
}
$('boton-dolar').addEventListener('click', cargarDolar);

/** MEP de cierre del día hábil anterior (ArgentinaDatos). Se guarda por día para no pedirlo cada vez. */
async function cargarMepAyer() {
  const hoy = hoyBA();
  try {
    const guardado = JSON.parse(localStorage.getItem('morlaco_mep_ayer') || 'null');
    if (guardado && guardado.para === hoy) { estado.mepAyer = guardado; return; }
  } catch (e) { /* se vuelve a pedir */ }
  for (let k = 1; k <= 5; k++) {
    const d = new Date(hoy + 'T12:00:00');
    d.setDate(d.getDate() - k);
    const f = d.toISOString().slice(0, 10);
    try {
      const r = await fetch('https://api.argentinadatos.com/v1/cotizaciones/dolares/bolsa/' + f.replace(/-/g, '/'));
      if (!r.ok) continue;
      const x = await r.json();
      if (!x || !x.venta) continue;
      estado.mepAyer = { para: hoy, fecha: x.fecha || f, venta: x.venta };
      localStorage.setItem('morlaco_mep_ayer', JSON.stringify(estado.mepAyer));
      return;
    } catch (e) {
      return; // sin conexión: no hay comparación
    }
  }
}

/** Tasas de plazo fijo (BCRA) y de cuentas remuneradas y billeteras, de ArgentinaDatos. */
async function cargarTasas() {
  const boton = $('boton-tasas');
  boton.disabled = true;
  try {
    const base = 'https://api.argentinadatos.com/v1/finanzas/';
    const [pf, ot] = await Promise.all([fetch(base + 'tasas/plazoFijo'), fetch(base + 'fci/otros/ultimo')]);
    if (!pf.ok || !ot.ok) throw new Error('ArgentinaDatos no respondió');
    const plazoFijo = (await pf.json())
      .map((b) => ({ nombre: nombreEntidad(b.entidad), tna: Math.max(b.tnaClientes || 0, 0), tnaNoClientes: b.tnaNoClientes || 0 }))
      .filter((b) => b.tna > 0);
    const billeteras = (await ot.json())
      .filter((f) => f.tna > 0)
      .map((f) => ({ nombre: nombreEntidad(f.fondo), tna: f.tna, tope: f.tope || 0, condiciones: f.condicionesCorto || '', fecha: f.fecha }));
    estado.tasas = { plazoFijo: plazoFijo, billeteras: billeteras, leido: new Date().toISOString() };
    localStorage.setItem('morlaco_tasas', JSON.stringify(estado.tasas));
  } catch (e) {
    const guardado = localStorage.getItem('morlaco_tasas');
    estado.tasas = guardado ? Object.assign(JSON.parse(guardado), { viejo: true }) : null;
  } finally {
    boton.disabled = false;
  }
  dibujarTasas();
}
$('boton-tasas').addEventListener('click', cargarTasas);

const NOMBRES_BANCOS = {
  'BANCO DE LA NACION ARGENTINA': 'Banco Nación', 'BANCO DE LA PROVINCIA DE BUENOS AIRES': 'Banco Provincia',
  'BANCO DE GALICIA Y BUENOS AIRES S.A.': 'Galicia', 'BANCO SANTANDER ARGENTINA S.A.': 'Santander',
  'BANCO BBVA ARGENTINA S.A.': 'BBVA', 'BANCO MACRO S.A.': 'Macro', 'BANCO DE LA CIUDAD DE BUENOS AIRES': 'Banco Ciudad',
  'INDUSTRIAL AND COMMERCIAL BANK OF CHINA (ARGENTINA) S.A.U.': 'ICBC', 'BANCO PATAGONIA S.A.': 'Patagonia',
  'BANCO CREDICOOP COOPERATIVO LIMITADO': 'Credicoop', 'BANCO HIPOTECARIO S.A.': 'Hipotecario',
  'BANCO DE LA PROVINCIA DE CORDOBA S.A.': 'Bancor', 'BNA': 'Banco Nación', 'UALA': 'Ualá',
};
const BANCOS_CONOCIDOS = ['Banco Nación', 'Banco Provincia', 'Galicia', 'Santander', 'BBVA', 'Macro', 'Banco Ciudad', 'ICBC', 'Brubank', 'Ualá'];

/** "BANCO DEL SOL S.A." → "Banco del Sol" */
function nombreEntidad(t) {
  t = String(t || '').trim();
  if (NOMBRES_BANCOS[t]) return NOMBRES_BANCOS[t];
  if (/[a-z]/.test(t)) return t; // ya viene con mayúsculas y minúsculas
  const chicas = ['de', 'del', 'la', 'las', 'los', 'y'];
  return t.replace(/\s+(S\.?A\.?U?\.?|SOCIEDAD ANONIMA|SOCIEDAD ANÓNIMA)$/i, '').toLowerCase()
    .split(/\s+/).map((w, i) => (i > 0 && chicas.includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ')
    .replace(/\bX\b/i, 'X');
}

function filaTasa(lista, titulo, detalle, tna, rotulo) {
  const item = crear('div', 'item fila-tasa');
  const info = crear('div', 'info');
  info.appendChild(crear('div', 'titulo', titulo));
  if (detalle) info.appendChild(crear('div', 'detalle', detalle));
  item.appendChild(info);
  const t = crear('div', 'tasa', formatoTasa(tna));
  t.appendChild(crear('small', '', rotulo || 'TNA'));
  item.appendChild(t);
  lista.appendChild(item);
}

function dibujarTasas() {
  const pfLista = $('lista-plazo-fijo');
  const biLista = $('lista-billeteras');
  pfLista.replaceChildren();
  biLista.replaceChildren();
  const t = estado.tasas;
  if (!t) {
    pfLista.appendChild(crear('p', 'vacio', 'No pude leer las tasas. Revisá la conexión y tocá Actualizar.'));
    $('tasas-ejemplo').textContent = '';
    $('tasas-hora').textContent = '';
    return;
  }
  // Plazo fijo: primero los bancos más conocidos; el resto, al tocar "Ver todas", en orden alfabético
  const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
  const conocidos = BANCOS_CONOCIDOS.map((n) => t.plazoFijo.find((b) => b.nombre === n)).filter(Boolean);
  const resto = t.plazoFijo.filter((b) => !conocidos.includes(b)).sort(porNombre);
  const mostrar = estado.verTodosBancos ? conocidos.concat(resto) : conocidos;
  mostrar.forEach((b) => filaTasa(pfLista, b.nombre,
    b.tnaNoClientes && b.tnaNoClientes !== b.tna ? 'No clientes: ' + formatoTasa(b.tnaNoClientes) : '', b.tna));
  if (resto.length) {
    const mas = crear('button', 'ver-mas', estado.verTodosBancos ? 'Ver menos' : 'Ver las ' + t.plazoFijo.length + ' entidades');
    mas.type = 'button';
    mas.addEventListener('click', () => { estado.verTodosBancos = !estado.verTodosBancos; dibujarTasas(); });
    pfLista.appendChild(mas);
  }
  t.billeteras.slice().sort(porNombre).forEach((f) => {
    // Si hay condiciones, ya dicen el tope; si no, se muestra el tope solo
    const det = f.condiciones || (f.tope ? 'Hasta ' + formatoPesos(f.tope) : '');
    filaTasa(biLista, f.nombre, det, f.tna);
  });
  if (!t.billeteras.length) biLista.appendChild(crear('p', 'vacio', 'No hay datos de billeteras por ahora.'));

  // Rango y ejemplo con números (sin elegir ninguna entidad)
  const tnas = t.plazoFijo.map((b) => b.tna);
  const min = Math.min.apply(null, tnas);
  const max = Math.max.apply(null, tnas);
  const monto = estado.meta ? ahorroPlaneado(hoyBA().slice(0, 7)) || 500000 : 500000;
  const ganancia = (tna) => formatoPesos(Math.round(monto * tna * 30 / 365));
  $('tasas-ejemplo').textContent = 'Plazo fijo: entre ' + formatoTasa(min) + ' y ' + formatoTasa(max) +
    ' TNA según la entidad. Como referencia, ' + formatoPesos(monto) + ' a 30 días generan entre ' + ganancia(min) +
    ' y ' + ganancia(max) + ' de interés.';
  $('tasas-hora').textContent = (t.viejo ? '⚠️ Sin conexión: son las últimas tasas guardadas. ' : '') +
    'Leídas ' + horaArgentina(t.leido) + '. Fuente: ArgentinaDatos (plazo fijo: datos del BCRA).';
}

function alAbrirMeta() {
  if (!estado.meta) cargarMeta();
  // Las tasas cambian poco: se vuelven a leer cada 6 horas
  if (!estado.tasas || estado.tasas.viejo || Date.now() - new Date(estado.tasas.leido) > 6 * 3600 * 1000) {
    if (!estado.tasas) {
      try { estado.tasas = JSON.parse(localStorage.getItem('morlaco_tasas') || 'null'); } catch (e) { /* nada */ }
      if (estado.tasas) dibujarTasas();
    }
    cargarTasas();
  }
  // Si la cotización tiene más de 5 minutos, se actualiza
  if (!estado.dolar || estado.dolar.viejo || Date.now() - new Date(estado.dolar.leido) > 5 * 60 * 1000) cargarDolar();
}

/** Precio del MEP para pasar de pesos a dólares (venta: lo que cuesta comprarlos). */
function precioMep() {
  return estado.dolar && estado.dolar.mep ? estado.dolar.mep.venta : null;
}

/** Lo que tenés: dólares (ahorro inicial + compras) y pesos (ahorro inicial + plazos fijos, fondos, etc.). */
function tenencias() {
  const c = estado.meta.config;
  let usd = c.ahorroInicialUsd;
  let pesos = c.ahorroInicialPesos;
  (estado.meta.ahorros || []).forEach((a) => {
    if (a.tipo === 'Compra de dólares') usd += a.usd;
    else pesos += a.valorHoy || a.pesos;
  });
  return { usd: usd, pesos: pesos };
}

/** Lo juntado, en pesos y en dólares. */
function juntado() {
  const t = tenencias();
  const mep = precioMep();
  return {
    pesos: Math.round(t.pesos + (mep ? t.usd * mep : 0)), // redondeado: sin centavos en los totales
    usd: mep ? t.usd + t.pesos / mep : null,
    faltaCotizacion: !mep && t.usd > 0,
  };
}

/** Pesos que pusiste en ahorros, por mes ("AAAA-MM" → monto). */
function aportesPorMes() {
  const r = {};
  (estado.meta.ahorros || []).forEach((a) => {
    const m = a.fecha.slice(0, 7);
    r[m] = (r[m] || 0) + a.pesos;
  });
  return r;
}

/** Promedio real por mes desde que empezó el plan (incluye el mes en curso). null si no hay ahorros. */
function ritmoReal() {
  const c = estado.meta.config;
  const actual = hoyBA().slice(0, 7);
  if (actual < c.inicioPlan) return null;
  const ap = aportesPorMes();
  let total = 0;
  let meses = 0;
  for (let m = c.inicioPlan; m <= actual; m = moverMes(m, 1)) {
    total += ap[m] || 0;
    meses++;
  }
  return total ? { porMes: total / meses, total: total, meses: meses } : null;
}

/** Ahorro planeado de un mes ("AAAA-MM"). Después del plan se supone que seguís con el último monto. */
function ahorroPlaneado(mes) {
  const c = estado.meta.config;
  const fin = moverMes(c.inicioPlan, c.plazoMeses - 1);
  if (mes < c.inicioPlan) return 0;
  if (mes > fin) return c.ahorros[c.ahorros.length - 1] || 0;
  const [a1, m1] = c.inicioPlan.split('-').map(Number);
  const [a2, m2] = mes.split('-').map(Number);
  return c.ahorros[(a2 - a1) * 12 + (m2 - m1)] || 0;
}

/**
 * Proyección: en qué mes llegás a cada precio y cuánto tendrías al terminar el plan.
 * Sin ritmo: sigue el ahorro planeado (este mes, solo lo que falta ahorrar). Con ritmo: ese monto por mes desde el que viene.
 */
function proyectarMeta(ritmo) {
  const c = estado.meta.config;
  const fin = moverMes(c.inicioPlan, c.plazoMeses - 1);
  let acumulado = juntado().pesos;
  const r = { desde: acumulado >= c.autoDesde ? 'ya' : null, hasta: acumulado >= c.autoHasta ? 'ya' : null, alFin: null, fin: fin };
  const inicio = hoyBA().slice(0, 7);
  const yaEsteMes = aportesPorMes()[inicio] || 0;
  if (inicio > fin) r.alFin = acumulado;
  for (let k = 0; k < 120 && !(r.desde && r.hasta && r.alFin !== null); k++) {
    const mes = moverMes(inicio, k);
    if (ritmo) acumulado += k === 0 ? 0 : ritmo;
    else acumulado += k === 0 ? Math.max(0, ahorroPlaneado(mes) - yaEsteMes) : ahorroPlaneado(mes);
    if (!r.desde && acumulado >= c.autoDesde) r.desde = mes;
    if (!r.hasta && acumulado >= c.autoHasta) r.hasta = mes;
    if (mes === fin) r.alFin = acumulado;
  }
  return r;
}

/** Lo juntado al terminar "mesFin", si desde ahora cumplís el ahorro planeado (este mes, solo lo que falta). */
function acumuladoAl(mesFin) {
  const inicio = hoyBA().slice(0, 7);
  let acumulado = juntado().pesos;
  const yaEsteMes = aportesPorMes()[inicio] || 0;
  for (let m = inicio; m <= mesFin; m = moverMes(m, 1)) {
    acumulado += m === inicio ? Math.max(0, ahorroPlaneado(m) - yaEsteMes) : ahorroPlaneado(m);
  }
  return acumulado;
}

/** Cuánto venís atrasado contra el plan: meses ya terminados + lo que se proyecta para este mes. */
function atrasoDelPlan() {
  const c = estado.meta.config;
  const actual = hoyBA().slice(0, 7);
  const ap = aportesPorMes();
  let falta = 0;
  for (let m = c.inicioPlan; m < actual; m = moverMes(m, 1)) falta += Math.max(0, ahorroPlaneado(m) - (ap[m] || 0));
  let esteMes = 0;
  // Este mes: si con el ritmo de gastos no llegás (mismo cálculo que el aviso de Inicio)
  if (estado.datos && estado.mes === actual && actual >= c.inicioPlan) {
    const aviso = avisoAhorroAuto();
    if (aviso) {
      const quedaria = estado.datos.resumen.ingresos - gastoFinDeMes(estado.datos.resumen);
      esteMes = Math.max(0, Math.round(ahorroPlaneado(actual) - Math.max(0, quedaria) - (ap[actual] || 0)));
    }
  }
  return { meses: falta, esteMes: esteMes, total: falta + esteMes };
}

function dibujarPlanB() {
  const c = estado.meta.config;
  const caja = $('plan-b');
  const finA = moverMes(c.inicioPlan, c.plazoMeses - 1);
  const finB = moverMes(c.inicioPlan, 8);
  const atraso = atrasoDelPlan();
  caja.hidden = c.plazoMeses >= 9 || hoyBA().slice(0, 7) > finA || atraso.total <= 0;
  if (caja.hidden) return;
  const motivo = atraso.meses
    ? 'Venís ' + formatoPesos(atraso.meses) + ' atrasado con el ahorro planeado' + (atraso.esteMes ? ', y este mes, con el ritmo de gastos, te faltarían ' + formatoPesos(atraso.esteMes) : '') + '.'
    : 'Con el ritmo de gastos de este mes te faltarían ' + formatoPesos(atraso.esteMes) + ' para el ahorro del mes.';
  $('pb-motivo').querySelector('span').textContent = motivo;
  const a = acumuladoAl(finA);
  const b = acumuladoAl(finB);
  const extra = ahorroPlaneado(finB);
  const lista = $('pb-cuentas');
  lista.replaceChildren();
  const fila = (texto, monto, clase) => {
    const f = crear('div', 'cuenta' + (clase ? ' ' + clase : ''));
    f.appendChild(crear('span', '', texto));
    f.appendChild(crear('b', '', monto));
    lista.appendChild(f);
  };
  fila('Plan actual: juntás hasta ' + nombreMes(finA), formatoPesos(Math.round(a)));
  fila('Plan B: juntás hasta ' + nombreMes(finB) + ' (' + (9 - c.plazoMeses) + ' meses más de ' + formatoPesos(extra) + ')', formatoPesos(Math.round(b)));
  [c.autoDesde, c.autoHasta].filter((x, i, arr) => arr.indexOf(x) === i).forEach((precio) => {
    const finA$ = Math.max(0, precio - a);
    const finB$ = Math.max(0, precio - b);
    const menos = Math.round(finA$ - finB$);
    fila('Auto de ' + formatoPesos(precio) + ': con el Plan B financiás', formatoPesos(Math.round(finB$)), 'total');
    fila('En vez de ' + formatoPesos(Math.round(finA$)) + ' con el plan actual', menos > 0 ? formatoPesos(menos) + ' menos' : 'sin diferencia', 'plan');
  });
  $('pb-nota').textContent = 'Supone que desde ahora cumplís el ahorro planeado y que los meses extra ahorrás lo mismo que el último mes del plan. ' +
    'Es una cuenta para comparar, no una recomendación. Si te sirve, cambiá el plazo en Configurar.';
}

function dibujarMeta() {
  dibujarMetaMini();
  dibujarDolar();
  const contenido = $('meta-contenido');
  contenido.hidden = !estado.meta;
  if (!estado.meta) return;
  const c = estado.meta.config;
  const j = juntado();
  $('m-juntado-pesos').textContent = formatoPesos(j.pesos);
  $('m-juntado-usd').textContent = j.usd === null ? 'US$ —' : formatoDolares(j.usd);
  const pct = c.autoHasta ? j.pesos / c.autoHasta : 0;
  $('m-barra').style.width = Math.min(100, pct * 100) + '%';
  $('m-marca').style.left = (c.autoHasta ? Math.min(100, c.autoDesde * 100 / c.autoHasta) : 0) + '%';
  $('m-marca').hidden = c.autoDesde >= c.autoHasta;
  $('m-pct').textContent = Math.round(pct * 100) + '%';
  $('m-meta-texto').textContent = 'de ' + formatoPesos(c.autoHasta);
  $('m-minimo').textContent = c.autoDesde >= c.autoHasta ? ''
    : j.pesos >= c.autoDesde ? '✓ Ya tenés lo del auto de ' + formatoPesos(c.autoDesde)
      : 'La rayita marca el auto de ' + formatoPesos(c.autoDesde) + ': te faltan ' + formatoPesos(c.autoDesde - j.pesos);
  const mep = precioMep();
  $('m-cotizacion').textContent = mep
    ? 'Los dólares se pasan a pesos (y al revés) al MEP de hoy: ' + formatoPesos(mep) + '.'
    : 'Sin cotización del dólar: ' + (j.faltaCotizacion ? 'los dólares no se suman a los pesos hasta que haya señal.' : 'no puedo mostrar el total en dólares.');

  // Si comprás hoy
  [['desde', c.autoDesde], ['hasta', c.autoHasta]].forEach(([k, precio]) => {
    const falta = Math.max(0, precio - j.pesos);
    $('m-fin-' + k + '-titulo').textContent = 'Auto de ' + formatoPesos(precio);
    $('m-fin-' + k).textContent = formatoPesos(falta);
    $('m-fin-' + k + '-pct').textContent = falta
      ? Math.round(falta * 100 / precio) + '% del precio con crédito' : 'No necesitás crédito';
  });

  // Cuándo llegás
  const pr = proyectarMeta();
  const lista = $('m-llegada');
  lista.replaceChildren();
  const fila = (titulo, valor, detalle) => {
    const item = crear('div', 'item');
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', titulo));
    if (detalle) info.appendChild(crear('div', 'detalle', detalle));
    item.appendChild(info);
    item.appendChild(crear('span', 'importe', valor));
    lista.appendChild(item);
  };
  const cuando = (m) => (m === 'ya' ? 'Ya llegaste' : m ? capital(nombreMes(m)) : 'Más de 10 años');
  const ritmo = ritmoReal();
  if (ritmo) lista.appendChild(crear('p', 'subtitulo-lista', 'Con el plan'));
  fila('Auto de ' + formatoPesos(c.autoDesde), cuando(pr.desde));
  if (c.autoHasta > c.autoDesde) fila('Auto de ' + formatoPesos(c.autoHasta), cuando(pr.hasta));
  if (pr.alFin !== null) {
    fila('Al terminar el plan', formatoPesos(pr.alFin), capital(nombreMes(pr.fin)) + ' · ' + c.plazoMeses + ' meses');
  }
  if (ritmo) {
    const real = proyectarMeta(ritmo.porMes);
    lista.appendChild(crear('p', 'subtitulo-lista', 'A tu ritmo real: ' + formatoPesos(ritmo.porMes) + ' por mes'));
    fila('Auto de ' + formatoPesos(c.autoDesde), cuando(real.desde));
    if (c.autoHasta > c.autoDesde) fila('Auto de ' + formatoPesos(c.autoHasta), cuando(real.hasta));
  }
  $('m-llegada-nota').textContent = 'El plan usa el ahorro planeado de cada mes (este mes, solo lo que te falta ahorrar)' +
    (c.ahorros.length ? '; después del plan, supone que seguís con ' + formatoPesos(c.ahorros[c.ahorros.length - 1]) + ' por mes.' : '.') +
    (ritmo ? ' El ritmo real es el promedio de lo que ahorraste por mes desde ' + nombreMes(c.inicioPlan) + '.' : '');

  ajustarCifras();
  dibujarAhorros();
  dibujarPlanB();
  dibujarApartar();
  dibujarIngresosExtra();
}

/** Número del mes dentro del plan (1, 2, …) o null si está fuera. */
function mesDelPlan(mes) {
  const c = estado.meta.config;
  const [a1, m1] = c.inicioPlan.split('-').map(Number);
  const [a2, m2] = mes.split('-').map(Number);
  const n = (a2 - a1) * 12 + (m2 - m1) + 1;
  return n >= 1 && n <= c.plazoMeses ? n : null;
}

/** Ingresos − gastos del mes elegido, contra el ahorro planeado de ese mes. */
function dibujarApartar() {
  if (!estado.meta || !estado.datos) return;
  const r = estado.datos.resumen;
  const mes = estado.mes;
  $('ap-titulo').textContent = 'Cuánto podés apartar en ' + nombreMesLargo(mes);
  const planeado = ahorroPlaneado(mes);
  const ya = aportesPorMes()[mes] || 0;
  const disponible = r.ingresos - r.gastos;
  const despues = disponible - (r.pendiente || 0);
  const caja = $('ap-cuentas');
  caja.replaceChildren();
  const fila = (texto, monto, clase) => {
    const f = crear('div', 'cuenta' + (clase ? ' ' + clase : ''));
    f.appendChild(crear('span', '', texto));
    f.appendChild(crear('b', '', monto));
    caja.appendChild(f);
  };
  fila('Ingresos', '+' + formatoPesos(r.ingresos));
  fila('Gastos', '−' + formatoPesos(r.gastos).replace('−', ''));
  fila('Disponible', formatoPesos(disponible), 'total' + (disponible < 0 ? ' negativo' : ''));
  if (r.pendiente) {
    fila('Falta pagar (A pagar)', '−' + formatoPesos(r.pendiente));
    fila('Después de pagar lo pendiente', formatoPesos(despues), 'total' + (despues < 0 ? ' negativo' : ''));
  }
  const n = mesDelPlan(mes);
  fila(n ? 'Ahorro planeado (mes ' + n + ' del plan)' : 'Ahorro planeado', planeado ? formatoPesos(planeado) : '—', 'plan');
  if (ya) fila('Ya apartaste este mes', formatoPesos(ya) + (planeado ? ' · falta ' + formatoPesos(Math.max(0, planeado - ya)) : ''), 'plan');

  const msj = $('ap-mensaje');
  const base = r.pendiente ? despues : disponible;
  let clase = '';
  let texto;
  if (!planeado) {
    texto = 'Este mes no tiene ahorro planeado para el auto.';
  } else if (ya >= planeado) {
    clase = 'bueno';
    texto = 'Ya apartaste todo el ahorro del mes.';
  } else if (!r.ingresos && mes > estado.datos.hoy.slice(0, 7)) {
    texto = 'Cuando cargues los ingresos de ' + MESES[Number(mes.slice(5)) - 1] + ' vas a ver si llegás.';
  } else if (base >= planeado) {
    clase = 'bueno';
    texto = 'Llegás al ahorro del mes' + (base > planeado ? ': te sobran ' + formatoPesos(base - planeado) + '.' : '.');
  } else {
    clase = 'malo';
    texto = 'Te faltan ' + formatoPesos(planeado - base) + ': revisá gastos.';
  }
  msj.className = 'mensaje-ahorro ' + clase;
  msj.querySelector('span').textContent = texto;
  msj.querySelector('use').setAttribute('href', clase === 'bueno' ? '#i-check' : clase === 'malo' ? '#i-alerta' : '#i-info');
}

/** Cuánto aportó cada categoría de ingresos extra: en el mes elegido y desde que empezó el plan. */
function dibujarIngresosExtra() {
  if (!estado.meta) return;
  const m = estado.meta;
  const lista = $('extra-lista');
  lista.replaceChildren();
  const delMes = (m.ingresosExtra || {})[estado.mes] || {};
  const total = {};
  Object.values(m.ingresosExtra || {}).forEach((porCat) => {
    Object.keys(porCat).forEach((k) => { total[k] = (total[k] || 0) + porCat[k]; });
  });
  let sumaMes = 0;
  let sumaTotal = 0;
  const cab = crear('div', 'item fila-extra cabecera-extra');
  cab.appendChild(crear('span', '', ''));
  cab.appendChild(crear('div', 'info', ''));
  cab.appendChild(crear('span', '', capital(MESES_CORTOS[Number(estado.mes.slice(5)) - 1])));
  cab.appendChild(crear('span', '', 'Desde ' + MESES_CORTOS[Number(m.config.inicioPlan.slice(5)) - 1].toLowerCase()));
  lista.appendChild(cab);
  (m.categoriasExtra || []).forEach((cat) => {
    const item = crear('div', 'item fila-extra');
    item.appendChild(avatar(cat, 'ingreso', 'mini'));
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', cat));
    item.appendChild(info);
    item.appendChild(crear('b', 'precio', formatoPesos(delMes[cat] || 0)));
    item.appendChild(crear('b', 'precio', formatoPesos(total[cat] || 0)));
    sumaMes += delMes[cat] || 0;
    sumaTotal += total[cat] || 0;
    lista.appendChild(item);
  });
  const tot = crear('div', 'item fila-extra total-extra');
  tot.appendChild(crear('span', '', ''));
  const info = crear('div', 'info');
  info.appendChild(crear('div', 'titulo', 'Total'));
  tot.appendChild(info);
  tot.appendChild(crear('b', 'precio ingreso', formatoPesos(sumaMes)));
  tot.appendChild(crear('b', 'precio ingreso', formatoPesos(sumaTotal)));
  lista.appendChild(tot);
  $('extra-nota').textContent = 'Son tus ingresos de Morlaco en esas categorías, desde ' + nombreMes(m.config.inicioPlan) +
    '. Es para que veas cuánto suman: no se agregan solos a lo juntado (eso lo cargás en "Ahorros e inversiones").';
}

// --- Registro de ahorros e inversiones ---

const ICONO_AHORRO = { 'Compra de dólares': 'dolar', 'Plazo fijo': 'chancho', 'Fondo / billetera': 'billetera', Otro: 'chispa' };

/** Cuánto ganó o perdió contra el dólar de hoy. */
function resultadoVsDolar(a) {
  const mep = precioMep();
  if (!mep) return null;
  if (a.tipo === 'Compra de dólares') {
    const dif = Math.round(a.usd * mep - a.pesos);
    return { texto: (dif >= 0 ? '+' : '−') + formatoPesos(Math.abs(dif)), bueno: dif >= 0,
      detalle: dif >= 0 ? 'hoy valen más' : 'hoy valen menos' };
  }
  const dif = (a.valorHoy || a.pesos) / mep - a.pesos / a.cotizacion;
  return { texto: (dif >= 0 ? '+' : '−') + formatoDolares(Math.abs(dif)), bueno: dif >= 0,
    detalle: dif >= 0 ? 'le ganó al dólar' : 'perdió contra el dólar' };
}

function dibujarAhorros() {
  const lista = $('lista-ahorros');
  lista.replaceChildren();
  const ahorros = estado.meta.ahorros || [];
  const total = ahorros.reduce((t, a) => t + a.pesos, 0);
  $('m-ahorros-resumen').textContent = ahorros.length
    ? 'Pusiste ' + formatoPesos(total) + ' en ' + ahorros.length + (ahorros.length === 1 ? ' movimiento' : ' movimientos') +
      '. A la derecha: cuánto ganó o perdió cada uno contra el dólar MEP de hoy.'
    : '';
  if (!ahorros.length) {
    lista.appendChild(crear('p', 'vacio', 'Cargá cada compra de dólares, plazo fijo o fondo que hagas para el auto.'));
    return;
  }
  ahorros.forEach((a) => {
    const item = crear('button', 'item');
    item.type = 'button';
    const av = crear('span', 'avatar ingreso');
    av.appendChild(icono(ICONO_AHORRO[a.tipo] || 'chispa'));
    item.appendChild(av);
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', a.nota || a.tipo));
    const partes = [fechaCorta(a.fecha), formatoPesos(a.pesos)];
    if (a.tipo === 'Compra de dólares') partes.push(formatoDolares(a.usd) + ' a ' + formatoPesos(a.cotizacion));
    else partes.push(a.nota ? a.tipo : 'dólar a ' + formatoPesos(a.cotizacion));
    info.appendChild(crear('div', 'detalle', partes.join(' · ')));
    item.appendChild(info);
    const res = resultadoVsDolar(a);
    const lado = crear('div', 'lado');
    if (res) {
      lado.appendChild(crear('div', 'importe ' + (res.bueno ? 'ingreso' : 'perdida'), res.texto));
      lado.appendChild(crear('div', 'detalle-lado', res.detalle));
    } else {
      lado.appendChild(crear('div', 'detalle-lado', 'sin cotización'));
    }
    item.appendChild(lado);
    item.addEventListener('click', () => {
      prepararAhorro(a);
      mostrarVista('ahorro');
    });
    lista.appendChild(item);
  });
}

function prepararAhorro(a) {
  estado.ahorro = a;
  $('ahorro-titulo').textContent = a ? 'Editar ahorro' : 'Nuevo ahorro';
  $('a-fecha').value = a ? a.fecha : hoyBA();
  opciones($('a-tipo'), estado.meta.tipos, a ? a.tipo : 'Compra de dólares');
  $('a-pesos').value = a ? montoParaCampo(a.pesos) : '';
  $('a-cotizacion').value = a ? montoParaCampo(a.cotizacion) : precioMep() ? montoParaCampo(precioMep()) : '';
  $('a-usd').value = a ? montoParaCampo(a.usd) : '';
  $('a-valor-hoy').value = a && a.valorHoy ? montoParaCampo(a.valorHoy) : '';
  $('a-nota').value = a ? a.nota : '';
  $('ahorro-error').textContent = '';
  $('boton-borrar-ahorro').hidden = !a;
  actualizarFormAhorro();
}

function actualizarFormAhorro() {
  const dolares = $('a-tipo').value === 'Compra de dólares';
  $('fila-valor-hoy').hidden = dolares;
  $('a-pesos-rotulo').textContent = dolares ? 'Pesos que pusiste' : 'Monto en pesos';
  $('a-cot-rotulo').textContent = dolares ? 'Pagaste cada dólar a' : 'Dólar MEP de ese día';
  $('a-ayuda').textContent = dolares
    ? 'Escribí los pesos y a cuánto te salió el dólar: los dólares se calculan solos (o escribí los dólares y se calcula la cotización).'
    : 'Sirve para ver si te convino contra el dólar. Viene el MEP de hoy: si lo hiciste otro día, cambialo.';
}
$('a-tipo').addEventListener('change', actualizarFormAhorro);

/** Pesos ÷ cotización = dólares (y si escribís los dólares, se calcula la cotización). */
function calcularDolaresAhorro(cambio) {
  const pesos = parseNumeroAR($('a-pesos').value);
  const cot = parseNumeroAR($('a-cotizacion').value);
  const usd = parseNumeroAR($('a-usd').value);
  if (cambio === 'usd') {
    if (pesos > 0 && usd > 0) $('a-cotizacion').value = montoParaCampo(Math.round(pesos / usd * 100) / 100);
  } else if (pesos > 0 && cot > 0) {
    $('a-usd').value = montoParaCampo(Math.round(pesos / cot * 100) / 100);
  }
}
$('a-pesos').addEventListener('input', () => calcularDolaresAhorro('pesos'));
$('a-cotizacion').addEventListener('input', () => calcularDolaresAhorro('cotizacion'));
$('a-usd').addEventListener('input', () => calcularDolaresAhorro('usd'));

$('boton-nuevo-ahorro').addEventListener('click', () => {
  prepararAhorro(null);
  mostrarVista('ahorro');
  $('a-pesos').focus();
});

$('form-ahorro').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const error = $('ahorro-error');
  const pesos = parseNumeroAR($('a-pesos').value);
  const cot = parseNumeroAR($('a-cotizacion').value);
  const usd = parseNumeroAR($('a-usd').value);
  const valorHoy = $('a-valor-hoy').value.trim() ? parseNumeroAR($('a-valor-hoy').value) : 0;
  if (!$('a-fecha').value) { error.textContent = 'Elegí la fecha.'; return; }
  if (!(pesos > 0)) { error.textContent = 'Escribí el monto en pesos, por ejemplo 500.000'; $('a-pesos').focus(); return; }
  if (!(cot > 0) && !(usd > 0)) { error.textContent = 'Escribí la cotización del dólar (o los dólares).'; return; }
  if (valorHoy === null || valorHoy < 0) { error.textContent = 'El valor de hoy no es válido.'; return; }
  const ahorro = {
    id: estado.ahorro ? estado.ahorro.id : undefined, fecha: $('a-fecha').value, tipo: $('a-tipo').value,
    pesos: pesos, cotizacion: cot || 0, usd: usd || 0, valorHoy: valorHoy, nota: $('a-nota').value.trim(),
  };
  conBoton($('boton-guardar-ahorro'), error, async () => {
    $('boton-guardar-ahorro').textContent = 'Guardando…';
    const r = await api('guardarAhorro', { ahorro: ahorro });
    estado.meta = r.meta;
    metaCambio();
    avisar(estado.ahorro ? '✅ Ahorro actualizado' : '✅ Ahorro guardado');
    mostrarVista('meta');
  });
});

$('boton-borrar-ahorro').addEventListener('click', () => {
  const a = estado.ahorro;
  if (!a || !confirm('¿Borrar este ahorro de ' + formatoPesos(a.pesos) + '? No se puede deshacer.')) return;
  conBoton($('boton-borrar-ahorro'), $('ahorro-error'), async () => {
    const r = await api('borrarAhorro', { id: a.id });
    estado.meta = r.meta;
    metaCambio();
    avisar('🗑️ Ahorro borrado');
    mostrarVista('meta');
  });
});

/** Tarjeta chica de Inicio. */
function dibujarMetaMini() {
  const caja = $('meta-mini');
  caja.hidden = !estado.meta;
  if (!estado.meta) return;
  const c = estado.meta.config;
  const j = juntado();
  const pct = c.autoHasta ? j.pesos / c.autoHasta : 0;
  $('mm-meta').textContent = 'de ' + formatoPesos(c.autoHasta);
  $('mm-pct').textContent = Math.round(pct * 100) + '%';
  $('mm-pesos').textContent = formatoPesos(j.pesos);
  $('mm-usd').textContent = j.usd === null ? 'US$ —' : formatoDolares(j.usd);
  $('mm-barra').style.width = Math.min(100, pct * 100) + '%';
}
$('meta-mini').addEventListener('click', () => {
  alAbrirMeta();
  mostrarVista('meta');
});

function horaArgentina(iso) {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

function dibujarDolar() {
  const lista = $('lista-dolar');
  lista.replaceChildren();
  const d = estado.dolar;
  if (!d) {
    lista.appendChild(crear('p', 'vacio', 'No pude leer el dólar. Revisá la conexión y tocá Actualizar.'));
    $('dolar-hora').textContent = '';
    return;
  }
  [['Oficial', d.oficial], ['MEP', d.mep], ['Blue', d.blue]].forEach(([nombre, x]) => {
    if (!x) return;
    const item = crear('div', 'item fila-dolar');
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', nombre));
    item.appendChild(info);
    const compra = crear('div', 'precio');
    compra.appendChild(crear('span', '', 'Compra'));
    compra.appendChild(crear('b', '', formatoPesos(x.compra)));
    const venta = crear('div', 'precio');
    venta.appendChild(crear('span', '', 'Venta'));
    venta.appendChild(crear('b', '', formatoPesos(x.venta)));
    item.appendChild(compra);
    item.appendChild(venta);
    lista.appendChild(item);
  });
  const v = variacionMep();
  $('d-variacion').textContent = v ? (v.pct > 0 ? '↑ ' : v.pct < 0 ? '↓ ' : '') + formatoPct(Math.abs(v.pct), 1) : '—';
  $('d-variacion-detalle').textContent = v ? 'Ayer ' + formatoPesos(v.ayer) + ' · hoy ' + formatoPesos(v.hoy) : 'Sin dato del día anterior';
  if (d.blue && d.mep) {
    const brecha = (d.blue.venta / d.mep.venta - 1) * 100;
    $('d-brecha').textContent = (brecha > 0 ? '+' : brecha < 0 ? '−' : '') + formatoPct(Math.abs(brecha), 1);
    $('d-brecha-detalle').textContent = 'El blue está ' + formatoPesos(Math.abs(Math.round((d.blue.venta - d.mep.venta) * 100) / 100)) +
      (brecha >= 0 ? ' más caro' : ' más barato') + ' (venta)';
  } else {
    $('d-brecha').textContent = '—';
    $('d-brecha-detalle').textContent = '';
  }
  const ultima = [d.oficial, d.mep, d.blue].filter(Boolean).map((x) => x.fechaActualizacion).sort().pop();
  $('dolar-hora').textContent = (d.viejo ? '⚠️ Sin conexión: son las últimas cotizaciones guardadas. ' : '') +
    'Última actualización: ' + horaArgentina(ultima) + ' (fuente: DolarAPI; el MEP de ayer, de ArgentinaDatos).';
}

// --- Configurar la meta ---

function opcionesMesInicio(elegido) {
  const sel = $('mc-inicio');
  sel.replaceChildren();
  for (let i = 0; i < 25; i++) {
    const m = moverMes(MES_INICIO, i);
    sel.appendChild(new Option(capital(nombreMes(m)), m));
  }
  if (![...sel.options].some((o) => o.value === elegido)) sel.insertBefore(new Option(capital(nombreMes(elegido)), elegido), sel.firstChild);
  sel.value = elegido;
}

/** Un campo por mes del plan. Si cambia el plazo, se conservan los montos ya escritos. */
function dibujarCamposAhorro(valores) {
  const caja = $('mc-ahorros');
  const plazo = Math.max(1, Math.min(36, Number($('mc-plazo').value) || 1));
  const previos = valores || [...caja.querySelectorAll('input')].map((i) => parseNumeroAR(i.value) || 0);
  caja.replaceChildren();
  for (let i = 0; i < plazo; i++) {
    const v = previos[i] !== undefined ? previos[i] : previos[previos.length - 1] || 0;
    const fila = crear('label', 'fila-ahorro');
    fila.appendChild(crear('span', 'mes-ahorro', capital(nombreMes(moverMes($('mc-inicio').value, i))) + ' · mes ' + (i + 1)));
    const envoltura = crear('span', 'con-pesos');
    envoltura.appendChild(crear('span', '', '$'));
    const input = document.createElement('input');
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.value = montoParaCampo(v);
    envoltura.appendChild(input);
    fila.appendChild(envoltura);
    caja.appendChild(fila);
  }
}

$('boton-config-meta').addEventListener('click', () => {
  if (!estado.meta) return;
  const c = estado.meta.config;
  $('mc-desde').value = montoParaCampo(c.autoDesde);
  $('mc-hasta').value = montoParaCampo(c.autoHasta);
  $('mc-plazo').value = c.plazoMeses;
  opcionesMesInicio(c.inicioPlan);
  $('mc-ini-pesos').value = montoParaCampo(c.ahorroInicialPesos);
  $('mc-ini-usd').value = montoParaCampo(c.ahorroInicialUsd);
  dibujarCamposAhorro(c.ahorros);
  $('meta-error').textContent = '';
  mostrarVista('meta-config');
});
$('mc-plazo').addEventListener('input', () => dibujarCamposAhorro());
$('mc-inicio').addEventListener('change', () => dibujarCamposAhorro());

$('form-meta').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const error = $('meta-error');
  const leer = (id, nombre, opcional) => {
    const t = $(id).value.trim();
    const v = t ? parseNumeroAR(t) : (opcional ? 0 : null);
    if (v === null || v < 0) throw new Error(nombre + ' no es válido. Escribilo así: 10.000.000');
    return v;
  };
  let config;
  try {
    config = {
      autoDesde: leer('mc-desde', 'El precio "desde"'),
      autoHasta: leer('mc-hasta', 'El precio "hasta"'),
      plazoMeses: Number($('mc-plazo').value),
      inicioPlan: $('mc-inicio').value,
      ahorroInicialPesos: leer('mc-ini-pesos', 'El ahorro inicial en pesos', true),
      ahorroInicialUsd: leer('mc-ini-usd', 'El ahorro inicial en dólares', true),
      ahorros: [...$('mc-ahorros').querySelectorAll('input')].map((i, n) => {
        const v = i.value.trim() ? parseNumeroAR(i.value) : 0;
        if (v === null || v < 0) throw new Error('El ahorro del mes ' + (n + 1) + ' no es válido.');
        return v;
      }),
    };
    if (!(config.plazoMeses >= 1 && config.plazoMeses <= 36)) throw new Error('Los meses de ahorro tienen que ser de 1 a 36.');
    if (config.autoDesde > config.autoHasta) throw new Error('El precio "desde" no puede ser mayor que el "hasta".');
  } catch (e) {
    error.textContent = e.message;
    return;
  }
  conBoton($('boton-guardar-meta'), error, async () => {
    $('boton-guardar-meta').textContent = 'Guardando…';
    const r = await api('guardarMeta', { config: config });
    estado.meta = r.meta;
    metaCambio();
    avisar('✅ Meta guardada');
    mostrarVista('meta');
  });
});

// ============================================================
// Arranque
// ============================================================

function iniciarApp() {
  $('pantalla-login').hidden = true;
  $('app').hidden = false;
  saludar();
  mostrarVista('inicio');
  cargarMes(mesActual());
  cargarMeta();
  cargarDolar();
}
// El saludo cambia con la hora (si la app queda abierta)
setInterval(() => { if (!$('app').hidden) saludar(); }, 5 * 60 * 1000);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo offline, no pasa nada */ });
  });
}

if (localStorage.getItem('fin_url') && localStorage.getItem('fin_clave')) iniciarApp();
else mostrarLogin('');
