/**
 * MIS FINANZAS — App web (Fase 3)
 * Habla con la API de Apps Script. La URL y la clave se ingresan una vez
 * y quedan guardadas solo en este dispositivo (localStorage), nunca en el código.
 */
'use strict';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const estado = {
  mes: null,        // "AAAA-MM"
  datos: null,      // lo último que devolvió la API
  editando: null,   // movimiento que se está editando (o null si es nuevo)
  archivo: null,    // comprobante elegido: { mime, base64 }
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
  return (neg ? '-' : '') + '$' + entero + (partes[1] === '00' ? '' : ',' + partes[1]);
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

/** Monto para mostrar dentro del campo: 12500.5 → "12.500,50" */
function montoParaCampo(n) {
  return formatoPesos(n).replace('$', '');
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

function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto; // textContent: nunca HTML de afuera
  return el;
}

let temporizadorAviso = null;
function avisar(texto) {
  const el = $('aviso');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { el.hidden = true; }, 3000);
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

$('boton-ajustes').addEventListener('click', () => {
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
  $('mes-siguiente').disabled = mes >= hoyBA().slice(0, 7);
  $('cargando').hidden = false;
  try {
    estado.datos = await api('datos', { mes: mes });
    dibujarResumen();
    dibujarMovimientos();
    llenarSelects();
  } catch (e) {
    if (e.claveIncorrecta) return mostrarLogin('La clave cambió: ingresala de nuevo.');
    avisar('⚠️ ' + e.message);
  } finally {
    $('cargando').hidden = true;
  }
}

function mostrarVista(nombre) {
  ['resumen', 'movimientos', 'cargar'].forEach((v) => {
    $('vista-' + v).hidden = v !== nombre;
  });
  document.querySelectorAll('.pestanas button').forEach((b) => {
    b.classList.toggle('activa', b.dataset.vista === nombre);
  });
  window.scrollTo(0, 0);
}

document.querySelectorAll('.pestanas button').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.vista === 'cargar') prepararFormulario(null);
    mostrarVista(b.dataset.vista);
  });
});

$('mes-anterior').addEventListener('click', () => cargarMes(moverMes(estado.mes, -1)));
$('mes-siguiente').addEventListener('click', () => cargarMes(moverMes(estado.mes, 1)));

// ============================================================
// Resumen
// ============================================================

function dibujarResumen() {
  const r = estado.datos.resumen;
  $('t-ingresos').textContent = formatoPesos(r.ingresos);
  $('t-gastos').textContent = formatoPesos(r.gastos);
  $('t-saldo').textContent = formatoPesos(r.saldo);
  $('t-fijos').textContent = formatoPesos(r.fijos);
  dibujarBarras($('barras-gastos'), r.gastosPorCategoria, r.gastos, 'No hay gastos este mes.');
  dibujarBarras($('barras-ingresos'), r.ingresosPorCategoria, r.ingresos, 'No hay ingresos este mes.');
}

/** Barras horizontales: una fila por categoría, de mayor a menor. */
function dibujarBarras(contenedor, mapa, total, textoVacio) {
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
    const fila = crear('div', 'fila-barra');
    fila.title = cat + ': ' + formatoPesos(valor) + ' (' + pct + '% del total)';
    fila.appendChild(crear('span', 'nombre', cat));
    const monto = crear('span', 'monto', formatoPesos(valor));
    monto.appendChild(crear('span', 'porcentaje', pct + '%'));
    fila.appendChild(monto);
    const pista = crear('div', 'pista');
    const relleno = crear('div', 'relleno');
    relleno.style.width = (valor * 100 / maximo) + '%';
    pista.appendChild(relleno);
    fila.appendChild(pista);
    contenedor.appendChild(fila);
  });
}

// ============================================================
// Lista de movimientos
// ============================================================

function dibujarMovimientos() {
  const lista = $('lista-movimientos');
  lista.replaceChildren();
  const movs = estado.datos.movimientos;
  if (!movs.length) {
    lista.appendChild(crear('p', 'vacio', 'No hay movimientos en ' + nombreMes(estado.mes) + '.'));
    return;
  }
  let diaActual = '';
  movs.forEach((m) => {
    if (m.fecha !== diaActual) {
      diaActual = m.fecha;
      const [a, mes, d] = m.fecha.split('-').map(Number);
      const fecha = new Date(a, mes - 1, d);
      lista.appendChild(crear('h3', 'dia', DIAS[fecha.getDay()] + ' ' + String(d).padStart(2, '0') + '/' + String(mes).padStart(2, '0')));
    }
    const boton = crear('button', 'movimiento');
    boton.type = 'button';
    const info = crear('div', 'info');
    info.appendChild(crear('div', 'titulo', m.descripcion || m.categoria));
    const partes = [m.categoria, m.medio];
    if (m.fijo) partes.push('fijo');
    if (m.comprobante) partes.push('📎');
    info.appendChild(crear('div', 'detalle', partes.join(' · ')));
    boton.appendChild(info);
    const importe = crear('span', 'importe' + (m.tipo === 'ingreso' ? ' ingreso' : ''),
      (m.tipo === 'ingreso' ? '+' : '−') + formatoPesos(m.monto));
    boton.appendChild(importe);
    boton.addEventListener('click', () => {
      prepararFormulario(m);
      mostrarVista('cargar');
    });
    lista.appendChild(boton);
  });
}

// ============================================================
// Formulario: cargar y editar
// ============================================================

function tipoElegido() {
  return document.querySelector('input[name="tipo"]:checked').value;
}

function llenarSelects() {
  if (!estado.datos) return;
  const medio = $('f-medio');
  if (!medio.options.length) {
    estado.datos.medios.forEach((m) => medio.appendChild(new Option(m, m)));
  }
  llenarCategorias();
}

function llenarCategorias(elegida) {
  if (!estado.datos) return;
  const sel = $('f-categoria');
  const anterior = elegida || sel.value;
  sel.replaceChildren();
  estado.datos.categorias
    .filter((c) => c.tipo === tipoElegido())
    .forEach((c) => sel.appendChild(new Option(c.categoria, c.categoria)));
  if (anterior && [...sel.options].some((o) => o.value === anterior)) sel.value = anterior;
  else if (anterior) sel.appendChild(new Option(anterior, anterior, true, true)); // categoría vieja que ya no está en la lista
  $('fila-fijo').hidden = tipoElegido() !== 'gasto';
}

function fijoPorDefecto() {
  const c = (estado.datos ? estado.datos.categorias : [])
    .find((x) => x.tipo === tipoElegido() && x.categoria === $('f-categoria').value);
  $('f-fijo').checked = tipoElegido() === 'gasto' && !!(c && c.fijo);
}

document.querySelectorAll('input[name="tipo"]').forEach((r) => {
  r.addEventListener('change', () => { llenarCategorias(); fijoPorDefecto(); });
});
$('f-categoria').addEventListener('change', fijoPorDefecto);

/** Deja el formulario listo: vacío (mov = null) o con un movimiento para editar. */
function prepararFormulario(mov) {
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
  $('boton-comprobante').textContent = mov && mov.comprobante
    ? '📷 Reemplazar comprobante' : '📷 Leer comprobante con IA';

  document.querySelector('input[name="tipo"][value="' + (mov ? mov.tipo : 'gasto') + '"]').checked = true;
  $('f-monto').value = mov ? montoParaCampo(mov.monto) : '';
  $('f-fecha').value = mov ? mov.fecha : hoyBA();
  $('f-descripcion').value = mov ? mov.descripcion : '';
  llenarSelects();
  llenarCategorias(mov ? mov.categoria : null);
  if (!mov) $('f-categoria').selectedIndex = 0;
  $('f-medio').value = mov ? mov.medio : 'efectivo';
  if (mov) $('f-fijo').checked = !!mov.fijo; else fijoPorDefecto();

  const link = $('link-comprobante');
  link.replaceChildren();
  link.hidden = !(mov && mov.comprobante);
  if (mov && mov.comprobante) {
    const a = crear('a', '', '📎 Ver comprobante guardado');
    a.href = mov.comprobante;
    a.target = '_blank';
    a.rel = 'noopener';
    link.appendChild(a);
  }
}

/** Pone en el formulario lo que propuso la IA. */
function completarConIA(mov) {
  document.querySelector('input[name="tipo"][value="' + mov.tipo + '"]').checked = true;
  $('f-monto').value = montoParaCampo(mov.monto);
  $('f-fecha').value = mov.fecha;
  $('f-descripcion').value = mov.descripcion || '';
  llenarCategorias(mov.categoria);
  $('f-medio').value = mov.medio;
  $('f-fijo').checked = !!mov.fijo;
}

// --- Comprobante: elegir, achicar y mandar a la IA ---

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
  mostrarVistaPrevia(estado.archivo);
  $('estado-ia').textContent = '🔎 Leyendo el comprobante con IA…';
  $('boton-guardar').disabled = true;
  try {
    const r = await api('leer', { archivo: estado.archivo });
    completarConIA(r.mov);
    $('estado-ia').textContent = '✅ Revisá los datos y tocá Guardar.';
  } catch (e) {
    $('estado-ia').textContent = '⚠️ ' + e.message + ' Podés completar los datos a mano: el comprobante se guarda igual.';
  } finally {
    $('boton-guardar').disabled = false;
  }
});

function mostrarVistaPrevia(archivo) {
  const caja = $('vista-previa');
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

// --- Guardar, cancelar, borrar ---

$('form-mov').addEventListener('submit', async (ev) => {
  ev.preventDefault();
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
  $('form-error').textContent = '';
  $('boton-guardar').disabled = true;
  $('boton-guardar').textContent = 'Guardando…';
  try {
    await api('guardar', { mov: mov, archivo: estado.archivo });
    avisar(estado.editando ? '✅ Cambios guardados' : '✅ Movimiento guardado');
    const mesDelMov = mov.fecha.slice(0, 7);
    prepararFormulario(null);
    mostrarVista('movimientos');
    await cargarMes(mesDelMov);
  } catch (e) {
    if (e.claveIncorrecta) return mostrarLogin('La clave cambió: ingresala de nuevo.');
    $('form-error').textContent = e.message;
  } finally {
    $('boton-guardar').disabled = false;
    $('boton-guardar').textContent = 'Guardar';
  }
});

$('boton-cancelar').addEventListener('click', () => {
  prepararFormulario(null);
  mostrarVista('movimientos');
});

$('boton-borrar').addEventListener('click', async () => {
  const m = estado.editando;
  if (!m) return;
  if (!confirm('¿Borrar "' + (m.descripcion || m.categoria) + '" de ' + formatoPesos(m.monto) + '? No se puede deshacer.')) return;
  $('boton-borrar').disabled = true;
  try {
    await api('borrar', { id: m.id });
    avisar('🗑️ Movimiento borrado');
    prepararFormulario(null);
    mostrarVista('movimientos');
    await cargarMes(estado.mes);
  } catch (e) {
    $('form-error').textContent = e.message;
  } finally {
    $('boton-borrar').disabled = false;
  }
});

// ============================================================
// Arranque
// ============================================================

function iniciarApp() {
  $('pantalla-login').hidden = true;
  $('app').hidden = false;
  mostrarVista('resumen');
  cargarMes(hoyBA().slice(0, 7));
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo offline, no pasa nada */ });
  });
}

if (localStorage.getItem('fin_url') && localStorage.getItem('fin_clave')) iniciarApp();
else mostrarLogin('');
