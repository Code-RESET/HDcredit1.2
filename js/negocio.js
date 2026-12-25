/* ============================================================
   QUINCENA UTILS
============================================================ */
function getQuincenas(n) {
  const qs = [];
  const now = new Date();
  let y = now.getFullYear(), mo = now.getMonth();
  let d = now.getDate() <= 15 ? 15 : new Date(y, mo+1, 0).getDate();
  for (let i = 0; i < n; i++) {
    qs.unshift({ label: fmtQ(y, mo, d), key: `${y}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}` });
    if (d === 15) { d = new Date(y, mo, 0).getDate(); mo--; if (mo<0){mo=11;y--;} }
    else d = 15;
  }
  return qs;
}
function fmtQ(y, m, d) {
  const M = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  return `${d===15?'1ª':'2ª'} Q · ${M[m]} ${y}`;
}
// Etiqueta larga para el Reporte de Cartera Activa, ej. "Primera de Agosto 2026"
function labelQuincenaLarga(qKey) {
  const [y, m, d] = qKey.split('-').map(Number);
  const M = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  return `${d === 15 ? 'Primera' : 'Segunda'} de ${M[m - 1]} ${y}`;
}
// Quincena (qKey) a la que pertenece una fecha cualquiera
function qKeyDeFecha(n) {
  const y = n.getFullYear(), mo = n.getMonth();
  const d = n.getDate()<=15?15:new Date(y,mo+1,0).getDate();
  return `${y}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
function curQKey() { return qKeyDeFecha(new Date()); }

/* ============================================================
   ATRASADO — cálculo real por fechas
============================================================ */
// Cierre de "segunda quincena" de un mes: día 30 fijo, salvo febrero
// (que no tiene día 30) donde cae en su último día real (28 o 29).
function finQuincena(y, m) {
  const ultimoDia = new Date(y, m + 1, 0).getDate();
  return Math.min(30, ultimoDia);
}
// Menor vencimiento (día 15 o 30) estrictamente posterior a d.
// Si d cae justo en un vencimiento (15 o 30), salta al siguiente
// — el día en que arranca o se paga una quincena no vuelve a vencer ese mismo día.
function nextQBoundary(d) {
  const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  if (day < 15) return new Date(y, m, 15);
  const fin = finQuincena(y, m);
  if (day < fin) return new Date(y, m, fin);
  return new Date(y, m + 1, 15);
}
// Fecha sin hora (00:00 local) — los vencimientos se comparan por día de
// calendario, no por hora, para que la regla "atrasado desde el día
// siguiente" no dependa de la hora en que se abre la app.
function soloFecha(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
// Primer instante en que un vencimiento ya cuenta como ATRASADO:
// el día del vencimiento todavía NO es atraso; se marca desde el día siguiente.
function inicioAtraso(due) { const f = soloFecha(due); f.setDate(f.getDate() + 1); return f; }
// Días de atraso de un vencimiento (día siguiente al vencimiento = 1 día)
function diasDeAtraso(due, hoy = new Date()) {
  const a = soloFecha(due), b = soloFecha(hoy);
  const dias = Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  return Math.max(0, dias);
}
// Rango de días (ambos inclusive) de la quincena en la que estamos hoy —
// usado para decidir si el pago único de un préstamo a 30 días vence DENTRO
// de esta quincena (y por tanto cuenta en "Cobro Esperado") o no.
// El fin es el último día REAL del mes: con día 30 fijo, un préstamo a 30
// días que vence el 31 no caía en ninguna quincena.
function rangoQuincenaActual() {
  const n = new Date(), y = n.getFullYear(), mo = n.getMonth();
  return n.getDate() <= 15
    ? { inicio: new Date(y, mo, 1), fin: new Date(y, mo, 15) }
    : { inicio: new Date(y, mo, 16), fin: new Date(y, mo + 1, 0) };
}

/* ============================================================
   DINERO COBRADO — fuente única para Cobrado, Ganancia y la gráfica
   El historial nunca se reescribe: un REVERSO es otro movimiento. Aquí se
   empareja cada REVERSO con el PAGO que anula (mismo acreditado y misma
   cuota) y se quitan los dos, así el reverso corrige la quincena del pago
   ORIGINAL y no la quincena en que se tocó el botón.
============================================================ */
// ¿El AJUSTE convirtió el registro en otro préstamo (renovación)?
// Los AJUSTE nuevos lo dicen (se le pregunta al usuario); en los viejos se deduce.
function esRenovacion(h) {
  if (typeof h.renovacion === 'boolean') return h.renovacion;
  const a = h.antes, d = h.despues;
  return !!(a && d) && (d.pagadas || 0) < (a.pagadas || 0)
    && (a.monto !== d.monto || a.nq !== d.nq || a.producto !== d.producto
      || ((d.pagadas || 0) === 0 && a.pagadas === a.nq));
}
// vigentes: PAGOs que siguen en pie (no revertidos), del más viejo al más
// nuevo. reversibles: los vigentes que pertenecen al préstamo ACTUAL.
// Cada uno sale con qCobro: la quincena en la que cuenta (ver quincenaDeCuota).
function pagosVigentes(lista = historial) {
  const { vigentes, reversibles } = conciliarPagos(lista);
  const actuales = new Set(reversibles), porId = new Map(clientes.map(c => [c.id, c]));
  return vigentes.map(h => ({ ...h, qCobro: quincenaDeCuota(h, actuales.has(h) ? porId.get(h.clienteId) : null) }));
}
function conciliarPagos(lista) {
  const ms = h => { const t = Date.parse(h.ts); return Number.isNaN(t) ? 0 : t; };
  // historial viene del más nuevo al más viejo: se invierte antes de ordenar
  // para que dos movimientos con la misma hora conserven su orden real
  const orden = lista.filter(Boolean).slice().reverse().sort((a, b) => ms(a) - ms(b));
  const abiertos = new Map(), anulados = new Set(), pagos = [];
  // Los REVERSO nuevos dicen qué pago anulan: así no importa si el reloj de
  // un teléfono va atrasado y el reverso parece anterior al pago.
  const porAnular = new Set(orden.filter(h => h.accion === 'REVERSO' && h.anula).map(h => h.anula));
  const hayPago = new Set(orden.filter(h => h.accion === 'PAGO').map(h => h.id));
  orden.forEach(h => {
    if (h.accion === 'PAGO' && porAnular.has(h.id)) return;
    if (h.accion === 'REVERSO' && h.anula && hayPago.has(h.anula)) return;
    const k = h.clienteId + '|' + h.qIndex;
    if (h.accion === 'PAGO') {
      pagos.push(h);
      if (!abiertos.has(k)) abiertos.set(k, []);
      abiertos.get(k).push(h);
    } else if (h.accion === 'REVERSO') {
      const p = (abiertos.get(k) || []).pop();
      if (p) anulados.add(p); // sin PAGO conocido no hay dinero que restar
    } else if (h.accion === 'AJUSTE' && esRenovacion(h)) {
      // Los pagos del préstamo anterior ya no se pueden revertir desde el nuevo
      [...abiertos.keys()].filter(x => x.startsWith(h.clienteId + '|')).forEach(x => abiertos.delete(x));
    }
  });
  const reversibles = [];
  abiertos.forEach(l => reversibles.push(...l));
  return { vigentes: pagos.filter(h => !anulados.has(h)), reversibles };
}
// El pago en pie de una cuota concreta (el que un REVERSO anularía)
function pagoVigenteDe(cid, qIdx) {
  return conciliarPagos(historial.filter(h => h && h.clienteId === cid)).reversibles.filter(h => h.qIndex === qIdx).pop() || null;
}
// Quincena en la que CUENTA un cobro: la del vencimiento de su cuota, aunque se
// registre después (decisión de Angel, 2026-12-25). Los cobros nuevos guardan
// `vence`; en los viejos se calcula con el préstamo (c), salvo que el pago sea
// de un préstamo ya renovado o eliminado (c = null): ahí queda la quincena que
// se eligió al cobrar y, si tampoco hay, la del registro.
function quincenaDeCuota(h, c) {
  const vence = fechaVenceDe(h, c);
  return vence ? qKeyDeFecha(vence) : (h.qKey || qKeyDeRegistro(h));
}
function fechaVenceDe(h, c) {
  if (h.vence) return new Date(h.vence + 'T12:00:00');
  return c && Number.isInteger(h.qIndex) ? getQDueDate(c.inicio, h.qIndex, c.producto) : null;
}
// Quincena en la que se registró el cobro (cuándo entró el dinero)
function qKeyDeRegistro(h) {
  const d = new Date(h.ts);
  return h.ts && !Number.isNaN(d.getTime()) ? qKeyDeFecha(d) : h.qKey;
}
// Lo registrado en las fechas de una quincena, venza cuando venza: es lo que se
// compara con el banco. atrasos/adelantos: la parte que cuenta en otra quincena.
function registradoEnQuincena(qKey, vigentes = pagosVigentes()) {
  let total = 0, atrasos = 0, adelantos = 0;
  vigentes.forEach(h => {
    if (qKeyDeRegistro(h) !== qKey) return;
    total += h.monto || 0;
    if (h.qCobro < qKey) atrasos += h.monto || 0;
    else if (h.qCobro > qKey) adelantos += h.monto || 0;
  });
  return { total, atrasos, adelantos };
}
function cobradoEnQuincena(qKey, vigentes = pagosVigentes()) {
  return vigentes.reduce((a, h) => h.qCobro === qKey ? a + (h.monto || 0) : a, 0);
}

// Parte de un pago que es capital de regreso (reparto lineal; en 30 Días es
// el monto completo, en su único pago).
function capitalPorPago(c) {
  if (!c || !c.monto) return null;
  return c.producto === 'unico_30d' ? c.monto : c.monto / (c.nq || 1);
}
// Capital de un PAGO ya registrado. Los nuevos lo guardan en el movimiento;
// en los viejos se deduce de cómo era el préstamo ENTONCES: el primer AJUSTE
// posterior al pago guarda los datos de "antes" del cambio.
// Devuelve null si no hay forma de saberlo (no se inventa una cifra).
function capitalDePago(h, c, lista = historial) {
  if (Number.isFinite(h.capital)) return h.capital;
  const aj = lista.filter(x => x && x.accion === 'AJUSTE' && x.clienteId === h.clienteId && x.antes && String(x.ts) > String(h.ts))
    .sort((a, b) => String(a.ts).localeCompare(String(b.ts)))[0];
  return capitalPorPago(aj ? aj.antes : c);
}
// Ganancia de toda una quincena (por su qKey): lo cobrado menos el capital.
// Devuelve también cuántos cobros no se pudieron calcular, para avisarlo.
function gananciaQuincena(qKey, vigentes = pagosVigentes()) {
  const porId = new Map(clientes.map(c => [c.id, c]));
  let total = 0, sinDatos = 0;
  vigentes.forEach(h => {
    if (h.qCobro !== qKey) return;
    const capital = capitalDePago(h, porId.get(h.clienteId));
    if (capital === null) sinDatos++; else total += (h.monto || 0) - capital;
  });
  return { total: Math.round(total), sinDatos };
}

/* ============================================================
   CUOTAS VENCIDAS Y COBRO ESPERADO
============================================================ */
// Pagos individuales del préstamo. Si faltan o no cuadran con `pagadas`
// (registros viejos), se supone que se pagó en orden.
function pagosDe(c) {
  const nq = c.nq || 0, n = c.pagadas || 0;
  if (Array.isArray(c.pagos)) {
    const p = Array.from({ length: nq }, (_, i) => !!c.pagos[i]);
    if (p.filter(Boolean).length === n) return p;
  }
  return Array.from({ length: nq }, (_, i) => i < n);
}
// Índices de las cuotas vencidas y sin pagar (no supone pagos en orden:
// tras revertir la Q1, la vencida es la Q1 aunque la Q2 esté pagada).
function cuotasVencidas(c) {
  if (!c || !c.inicio || !c.nq) return [];
  const limite = Math.min(qsElapsed(c.inicio, c.producto), c.nq);
  return pagosDe(c).map((pagada, i) => (!pagada && i < limite) ? i : -1).filter(i => i >= 0);
}
// Cobro Esperado = SOLO las cuotas que vencen en esta quincena, pagadas o no
// (decisión de Angel, 2026-12-25). Así, Cobro Esperado − Cobrado = lo que falta
// de la quincena. Ningún total del Panel incluye recargos.
// atrasado: lo que venció ANTES y sigue sin pagar; va aparte, no se suma.
function cobroEsperado(vigentes = pagosVigentes()) {
  const { inicio, fin } = rangoQuincenaActual(), qKey = curQKey();
  let total = 0, atrasado = 0;
  const conPago = new Set();
  vigentes.forEach(h => {
    if (h.qCobro !== qKey) return;
    conPago.add(h.clienteId);
    total += h.monto || 0;
  });
  clientes.forEach(c => {
    if (!((c.saldo || 0) > 0)) return;
    if (!c.inicio) { // sin fecha no hay vencimientos: se espera un pago por quincena
      if (!conPago.has(c.id)) total += c.pq || 0;
      return;
    }
    pagosDe(c).forEach((pagada, i) => {
      if (pagada) return;
      const vence = soloFecha(getQDueDate(c.inicio, i, c.producto));
      if (vence > fin) return;
      if (vence < inicio) atrasado += c.pq || 0;
      else total += c.pq || 0;
    });
  });
  return { total, atrasado };
}

function qsElapsed(inicio, producto = 'quincenal_fijo') {
  if (!inicio) return 0;
  const start = new Date(inicio + 'T12:00:00');
  const now   = new Date();
  if (start >= now) return 0;
  if (producto === 'unico_30d') {
    // Pago único: vence a los 30 días naturales del inicio, sin alinearse a quincenas
    const due = new Date(start);
    due.setDate(due.getDate() + 30);
    return now >= inicioAtraso(due) ? 1 : 0;
  }
  // Sin quincena de gracia: el primer pago vence en el primer día 15/30
  // posterior al inicio, y de ahí en adelante siempre los días 15 y 30.
  // Una quincena cuenta como vencida (exigible) a partir del día SIGUIENTE
  // a su vencimiento.
  let d = nextQBoundary(start);
  let count = 0;
  while (inicioAtraso(d) <= now && count < 36) {
    count++;
    d = nextQBoundary(d);
  }
  return count;
}

function calcAlerta(c) {
  if (!c || !c.nq || c.saldo === 0 || (c.pagadas||0) >= c.nq) return '';
  if (!c.inicio) return '';
  return cuotasVencidas(c).length ? 'ATRASADO' : '';
}

/* ============================================================
   RESPALDO AUTOMÁTICO (últimas 2 sesiones)
============================================================ */
function autoBackup() {
  if (!clientes.length) return;
  try {
    localStorage.setItem('hd_bk_1', localStorage.getItem('hd_bk_0') || '');
    localStorage.setItem('hd_bk_0', JSON.stringify({ clientes, historial, ts: new Date().toISOString() }));
  } catch(e) { reportarError('Respaldo automático', e); }
}

/* ============================================================
   ESCRITURAS CON COLA OFFLINE
   Firestore aplica la escritura en la copia local al instante y la sube
   cuando hay señal, pero la promesa de commit() no se resuelve hasta que
   el servidor confirma. Esperarla sin conexión deja la pantalla trabada.
   Aquí se espera un poco: si el servidor confirma → 'ok'; si rechaza →
   lanza el error; si no contesta a tiempo → 'pendiente' (queda en cola) y
   un fallo posterior se registra en el panel de errores.
============================================================ */
function esperarEscritura(promesa, origen, ms = 4000) {
  return new Promise((resolve, reject) => {
    let listo = false;
    const t = setTimeout(() => { if (!listo) { listo = true; resolve('pendiente'); } }, ms);
    promesa.then(
      () => { if (!listo) { listo = true; clearTimeout(t); resolve('ok'); } },
      e => {
        if (!listo) { listo = true; clearTimeout(t); reject(e); }
        else { reportarError(origen + ' (al subir a la nube)', e); toast('❌ ' + origen + ': no se pudo subir a la nube — revisa el panel de errores', 'err'); }
      }
    );
  });
}

/* ============================================================
   CRUD
============================================================ */
function onProductoChange() {
  const producto = document.getElementById('f-producto').value;
  const montoSel = document.getElementById('f-monto');
  const montoActual = montoSel.value;
  const montos = producto === 'unico_30d'
    ? [1000,2000,3000,4000,5000,6000,7000,8000,9000,10000]
    : [1000,2000,3000,4000,5000,6000,7000,8000,9000,10000,11000,12000,13000,14000,15000];
  montoSel.innerHTML = '<option value="">Seleccionar...</option>'
    + montos.map(m => `<option>${m}</option>`).join('');
  if (montos.includes(parseInt(montoActual))) montoSel.value = montoActual;

  document.getElementById('fg-plazo').style.display = producto === 'unico_30d' ? 'none' : '';
  document.getElementById('lbl-pq').textContent = producto === 'unico_30d' ? 'Total a Pagar (30 días)' : 'Pago Quincenal';
  document.getElementById('lbl-pag').textContent = producto === 'unico_30d' ? '¿Ya pagado? (0 o 1)' : 'Q ya Pagadas';
  if (_inicioNuevo && !_inicioTocado) proponerInicio(); else pintarPrimerPago();
  calcPQ();
}

/* Fecha de inicio de un préstamo NUEVO: solo día 15 o 30 (en febrero, su
   último día). #f-ini sigue siendo el dato que se guarda; los dos menús solo
   lo llenan. Al editar se usa el calendario normal, para no mover la fecha de
   los préstamos que ya existen. */
const MESES_ATRAS = 12, MESES_ADELANTE = 2;
let _inicioNuevo = false;  // el formulario abierto es de un acreditado nuevo
let _inicioTocado = false; // el usuario ya eligió la fecha: no se le cambia
function modoInicio(nuevo) {
  _inicioNuevo = nuevo; _inicioTocado = false;
  document.getElementById('f-ini').hidden = nuevo;
  document.getElementById('ini-nuevo').hidden = !nuevo;
  if (!nuevo) return;
  const hoy = new Date(), meses = [];
  for (let i = -MESES_ATRAS; i <= MESES_ADELANTE; i++) meses.push(new Date(hoy.getFullYear(), hoy.getMonth() + i, 1));
  document.getElementById('f-ini-mes').innerHTML = meses.map(d =>
    `<option value="${fechaLocalISO(d).slice(0, 7)}">${d.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })}</option>`).join('');
}
// Fecha propuesta. Quincenal: el último 15/30 que ya pasó (o hoy), que da el
// mismo primer pago que daba la fecha de hoy. 30 Días: el siguiente 15/30 (u
// hoy), porque una fecha pasada adelantaría el vencimiento y los recargos.
function inicioPropuesto(producto, hoy = new Date()) {
  const y = hoy.getFullYear(), m = hoy.getMonth(), d = hoy.getDate(), fin = finQuincena(y, m);
  if (d === 15 || d === fin) return soloFecha(hoy);
  if (producto === 'unico_30d') return nextQBoundary(hoy);
  if (d > fin) return new Date(y, m, fin);
  if (d > 15) return new Date(y, m, 15);
  return new Date(y, m - 1, finQuincena(y, m - 1));
}
function proponerInicio() {
  const f = inicioPropuesto(document.getElementById('f-producto').value);
  document.getElementById('f-ini-mes').value = fechaLocalISO(f).slice(0, 7);
  ponerInicio(f.getDate() === 15 ? '15' : 'fin');
}
function elegirInicio() {
  _inicioTocado = true;
  ponerInicio(document.getElementById('f-ini-dia').value);
}
// dia: '15' o 'fin' (30, o el último de febrero). Rehace el menú del día
// porque el segundo depende del mes elegido.
function ponerInicio(dia) {
  const mes = document.getElementById('f-ini-mes').value;
  const [y, m] = mes.split('-').map(Number);
  const fin = finQuincena(y, m - 1), sel = document.getElementById('f-ini-dia');
  sel.innerHTML = `<option value="15">15</option><option value="fin">${fin}</option>`;
  sel.value = dia;
  document.getElementById('f-ini').value = `${mes}-${dia === '15' ? '15' : fin}`;
  pintarPrimerPago();
}
// Enseña qué vencimiento resulta de la fecha elegida, antes de guardar
function pintarPrimerPago() {
  const ini = document.getElementById('f-ini').value, producto = document.getElementById('f-producto').value;
  const vence = _inicioNuevo ? getQDueDate(ini, 0, producto) : null;
  document.getElementById('f-ini-hint').textContent = vence
    ? `${producto === 'unico_30d' ? 'Vence' : 'Primer pago'}: ${vence.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}` : '';
}

// Id del acreditado nuevo: se genera UNA vez al abrir el formulario, así que
// tocar "Guardar" varias veces escribe siempre el mismo documento (no crea
// copias del mismo préstamo).
let _nuevoIdPendiente = null, _guardandoCliente = false;
function nuevoIdCliente() { return 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7); }

function openNew() {
  _nuevoIdPendiente = nuevoIdCliente();
  document.getElementById('eid').value = '';
  document.getElementById('m-title').textContent = 'Nuevo Acreditado';
  ['f-nom','f-tel','f-notas'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('f-producto').value = 'quincenal_fijo';
  document.getElementById('f-monto').value = '';
  document.getElementById('f-plazo').value = '';
  document.getElementById('f-pq').value = '';
  document.getElementById('f-pag').value = '0';
  modoInicio(true);
  onProductoChange();
  om('m-cliente');
}

// Cómo estaba el acreditado al abrir "Editar": sirve para saber qué campos
// cambió el usuario y para detectar si otro teléfono cambió los pagos.
let _editBase = null;
function editC(id) {
  const c = clientes.find(x=>x.id===id); if(!c) return;
  _editBase = { id, producto: c.producto || 'quincenal_fijo', monto: c.monto, nq: c.nq, pq: c.pq,
                pagadas: c.pagadas || 0, pagos: JSON.stringify(c.pagos || []) };
  document.getElementById('eid').value = id;
  document.getElementById('m-title').textContent = 'Editar Acreditado';
  document.getElementById('f-nom').value = c.nombre;
  document.getElementById('f-producto').value = c.producto || 'quincenal_fijo';
  modoInicio(false);
  onProductoChange();
  document.getElementById('f-monto').value = c.monto;
  document.getElementById('f-plazo').value = c.nq;
  document.getElementById('f-pq').value = '$' + (c.pq||0).toLocaleString('es-MX');
  document.getElementById('f-ini').value = c.inicio||'';
  document.getElementById('f-pag').value = c.pagadas||0;
  document.getElementById('f-tel').value = c.telefono||'';
  document.getElementById('f-notas').value = c.notas||'';
  om('m-cliente');
}

function calcPQ() {
  const producto = document.getElementById('f-producto').value;
  const m = parseInt(document.getElementById('f-monto').value)||0;
  const pq = document.getElementById('f-pq');
  if (producto === 'unico_30d') {
    if (!m) { pq.value = ''; return; }
    if (!TF30[m]) { pq.value = 'Monto no válido'; return; }
    pq.value = '$' + TF30[m].toLocaleString('es-MX');
    return;
  }
  const p = parseInt(document.getElementById('f-plazo').value)||0;
  if (m && p) {
    if (!TF[m]) { pq.value = 'Monto no válido'; return; }
    if (!TF[m][p]) { pq.value = 'No aplica'; return; }
    pq.value = '$' + TF[m][p].toLocaleString('es-MX');
  } else pq.value = '';
}

async function saveC() {
  // Bloqueo: mientras se guarda, más toques a "Guardar" no hacen nada
  if (_guardandoCliente) return;
  const btn = document.getElementById('btn-save-c');
  _guardandoCliente = true;
  if (btn) btn.disabled = true;
  try { await _saveC(); }
  catch(e) { reportarError('Guardar acreditado', e); toast('❌ Error al guardar: ' + e.message, 'err'); }
  finally { _guardandoCliente = false; if (btn) btn.disabled = false; }
}

// Teléfono a 10 dígitos: acepta +52 / 521 al inicio. null = no válido.
function normalizarTelefono(txt) {
  const d = String(txt || '').replace(/\D/g, '');
  if (!d) return '';
  const n = /^52\d{10}$|^521\d{10}$/.test(d) ? d.slice(-10) : d;
  return n.length === 10 ? n : null;
}

// Cambiar monto, plazo o quincenas pagadas puede significar cosas muy
// distintas para las cuentas: se pregunta en vez de adivinar. Devuelve
// 'renovacion' | 'dinero' | 'error' | 'correccion', o null (no guardar).
let _resolverAjuste = null;
function preguntarAjuste(base, nuevo, pagadasRenovacion) {
  const dif = nuevo.pagadas - base.pagadas;
  const mismo = nuevo.producto === base.producto && nuevo.monto === base.monto && nuevo.nq === base.nq;
  const $ = n => '$' + n.toLocaleString('es-MX');
  const ops = [];
  if (base.pagadas > 0 && (dif < 0 || !mismo)) ops.push(['renovacion', 'Es un préstamo nuevo (renovación)', `Lo cobrado del préstamo anterior se conserva. El nuevo empieza con ${pagadasRenovacion} pagadas.`]);
  if (dif > 0) ops.push(['dinero', `Recibí hoy ese dinero (${$(dif * nuevo.pq)})`, 'Se suma a Cobrado, en la quincena en que vencía cada pago.']);
  if (dif < 0) ops.push(['error', 'Esos pagos se anotaron por error', 'Se restan de Cobrado.']);
  if (dif > 0 || !mismo) ops.push(['correccion', 'Solo corregir los datos', 'Cobrado no cambia.']);
  // Sin pagos antes ni ahora no hay dinero en duda
  if (base.pagadas === 0 && dif === 0) return Promise.resolve('correccion');
  document.getElementById('aj-msg').textContent = `Quincenas pagadas: ${base.pagadas} → ${nuevo.pagadas}`
    + (mismo ? '' : ` · Préstamo: ${$(base.monto)} a ${base.nq}Q → ${$(nuevo.monto)} a ${nuevo.nq}Q`);
  document.getElementById('aj-ops').innerHTML = ops.map(([k, t, d]) =>
    `<button class="btn btn-s aj-op" data-aj="${k}" onclick="responderAjuste('${k}')"><strong>${t}</strong><span>${d}</span></button>`).join('');
  om('m-ajuste');
  return new Promise(r => { _resolverAjuste = r; });
}
function responderAjuste(k) {
  cm('m-ajuste');
  const r = _resolverAjuste; _resolverAjuste = null;
  if (r) r(k);
}

async function _saveC() {
  const nombre = document.getElementById('f-nom').value.trim();
  const producto = document.getElementById('f-producto').value || 'quincenal_fijo';
  const monto = parseInt(document.getElementById('f-monto').value)||0;
  const nq = producto === 'unico_30d' ? 1 : (parseInt(document.getElementById('f-plazo').value)||0);
  const inicio = document.getElementById('f-ini').value;
  const pagadasRaw = parseInt(document.getElementById('f-pag').value)||0;
  const telefono = normalizarTelefono(document.getElementById('f-tel').value);
  const notas = document.getElementById('f-notas').value.trim();
  const eid = document.getElementById('eid').value;

  if (!nombre || !monto || !nq) { toast('Completa los campos requeridos', 'wrn'); return; }
  if (telefono === null) { toast('El teléfono debe tener 10 dígitos (con o sin +52)', 'err'); return; }
  if (pagadasRaw < 0) { toast('Las quincenas pagadas no pueden ser negativas', 'err'); return; }
  const pagadas = Math.min(pagadasRaw, nq);
  let pq;
  if (producto === 'unico_30d') {
    if (!TF30[monto]) { toast('Monto no válido para Préstamo 30 Días', 'err'); return; }
    pq = TF30[monto];
  } else {
    if (!TF[monto] || !TF[monto][nq]) { toast('Combinación monto/plazo no válida', 'err'); return; }
    pq = TF[monto][nq];
  }
  if (!inicio && !eid) toast('⚠️ Sin fecha de inicio: no se podrán detectar atrasos automáticamente', 'wrn');

  let estado = 'ok';
  if (eid) {
    // EDITAR: nunca se reescriben pagos/pagadas/saldo si el usuario no
    // cambió nada de dinero (así no se pisa un cobro de otro teléfono).
    const base = (_editBase && _editBase.id === eid) ? _editBase : null;
    if (!base) { toast('Vuelve a abrir "Editar" para guardar cambios', 'wrn'); return; }
    const basicos = { nombre, telefono, notas, inicio, updatedAt: new Date().toISOString() };
    const cambioDinero = producto !== base.producto || monto !== base.monto || nq !== base.nq || pagadas !== base.pagadas;
    if (!cambioDinero) {
      if (USE_FB) {
        // solo campos sueltos: funciona sin red y no toca los pagos
        try { estado = await esperarEscritura(CLI().doc(eid).update(basicos), 'Guardar acreditado'); }
        catch(e) {
          // update() no crea el documento: si otro teléfono lo borró, se avisa
          if (e.code === 'not-found') { toast(`${nombre} ya fue eliminado en otro teléfono: no se guardó`, 'err'); return; }
          reportarError('Guardar acreditado', e); toast('No se pudo guardar en la nube: ' + e.message, 'err'); return;
        }
      } else {
        const i = clientes.findIndex(x=>x.id===eid); if (i>=0) clientes[i] = {...clientes[i], ...basicos};
        saveLocal(); refresh();
      }
    } else {
      // Cambio de dinero (monto, plazo, producto o quincenas pagadas):
      // se aplica sobre el dato MÁS RECIENTE y deja un AJUSTE en historial.
      // Cobros de este acreditado aún sin subir: la nube no los tiene, así que
      // comparar daría un falso "otro teléfono cobró". Hay que esperar.
      if (USE_FB && leerCola().some(it => it.cid === eid)) {
        toast(`Hay cobros de ${nombre} pendientes de subir a la nube. Espera a que se sincronicen para cambiar monto, plazo o quincenas pagadas.`, 'wrn');
        return;
      }
      if (USE_FB && !navigator.onLine) { toast('Cambiar monto, plazo o quincenas pagadas necesita internet (para no pisar cobros de otro teléfono)', 'err'); return; }
      const nuevo = { producto, monto, nq, pq, pagadas };
      // En una renovación, si no tocó "pagadas" se entiende que empieza en 0
      const pagadasRenovacion = pagadasRaw === base.pagadas ? 0 : pagadas;
      const motivo = await preguntarAjuste(base, nuevo, pagadasRenovacion);
      if (!motivo) { toast('No se guardó ningún cambio', 'wrn'); return; }
      if (motivo === 'renovacion') nuevo.pagadas = pagadasRenovacion;
      if (USE_FB) {
        try {
          const res = await conTiempoLimite(DB.runTransaction(async tx => {
            const ref = CLI().doc(eid);
            const snap = await tx.get(ref);
            if (!snap.exists) { const err = new Error('El acreditado ya no existe en la nube'); err.code = 'hd/no-existe'; throw err; }
            const actual = {...snap.data(), id: eid};
            if ((actual.pagadas || 0) !== base.pagadas || JSON.stringify(actual.pagos || []) !== base.pagos) {
              const err = new Error('Otro teléfono registró un cobro mientras editabas. Cierra y vuelve a abrir "Editar".');
              err.code = 'hd/conflicto'; throw err;
            }
            const aj = calcularAjuste(actual, nuevo, basicos, motivo);
            tx.set(ref, aj.campos, {merge:true});
            tx.set(HIST().doc(aj.log.id), aj.log);
            aj.movimientos.forEach(m => tx.set(HIST().doc(m.id), m));
            return aj;
          }), 20000, 'La nube no respondió');
          const i = clientes.findIndex(x => x.id === eid);
          if (i >= 0) clientes[i] = { ...clientes[i], ...res.campos };
          [res.log, ...res.movimientos].forEach(m => { if (!historial.some(h => h.id === m.id)) historial.unshift(m); });
          refresh();
        } catch(e) {
          if (e.code !== 'hd/conflicto') reportarError('Guardar ajuste de acreditado', e);
          toast('❌ ' + (e.code === 'hd/conflicto' ? e.message : 'No se pudo guardar en la nube: ' + e.message), 'err');
          return;
        }
      } else {
        const i = clientes.findIndex(x=>x.id===eid);
        if (i < 0) { toast('Acreditado no encontrado', 'err'); return; }
        const aj = calcularAjuste(clientes[i], nuevo, basicos, motivo);
        clientes[i] = {...clientes[i], ...aj.campos};
        historial.unshift(...aj.movimientos, aj.log);
        saveLocal(); refresh();
      }
    }
    _editBase = null;
    toast(estado === 'pendiente' ? `${nombre} actualizado — pendiente de subir a la nube` : `${nombre} actualizado`, estado === 'pendiente' ? 'wrn' : 'ok');
  } else {
    const saldo = Math.max(0, (nq - pagadas) * pq);
    const pagos = Array(nq).fill(false).map((_,i) => i < pagadas);
    const data = { nombre, producto, monto, pq, nq, inicio, pagadas, saldo, pagos, telefono, notas,
      alerta: calcAlerta({saldo, pagadas, nq, inicio, producto}), updatedAt: new Date().toISOString() };
    // Mismo id para todos los intentos de este formulario (ver openNew)
    const id = _nuevoIdPendiente || (_nuevoIdPendiente = nuevoIdCliente());
    data.id = id; data.createdAt = new Date().toISOString();
    if (USE_FB) {
      try { estado = await esperarEscritura(CLI().doc(id).set(data), 'Guardar acreditado'); }
      catch(e) { reportarError('Guardar acreditado', e); toast('No se pudo guardar en la nube: ' + e.message, 'err'); return; }
    } else {
      const i = clientes.findIndex(x => x.id === id);
      if (i >= 0) clientes[i] = data; else clientes.push(data);
      saveLocal(); refresh();
    }
    _nuevoIdPendiente = null;
    toast(estado === 'pendiente' ? `${nombre} agregado — pendiente de subir a la nube` : `${nombre} agregado ✅`, estado === 'pendiente' ? 'wrn' : 'ok');
  }
  cm('m-cliente');
}

function confirmDel(id) {
  const c = clientes.find(x=>x.id===id); if(!c) return;
  const freno = motivoNoEliminar(id);
  if (freno) { toast(freno, 'wrn'); return; }
  const cobrado = pagosVigentes(historial.filter(h => h && h.clienteId === id)).reduce((a, h) => a + (h.monto || 0), 0);
  document.getElementById('conf-msg').textContent = `¿Eliminar a ${c.nombre}? Esta acción no se puede deshacer.`
    + (cobrado ? ` Los $${cobrado.toLocaleString('es-MX')} que ya le cobraste se conservan en Cobrado y en Historial. Si se anotaron por error, revierte los pagos antes de eliminar.` : '');
  document.getElementById('conf-ok').onclick = () => delC(id);
  om('m-confirm');
}

// Elimina el acreditado pero CONSERVA su historial: ese dinero sí entró. A
// los pagos viejos que no guardaban su capital ni su vencimiento se les anota
// antes de borrar, porque después ya no habría de dónde calcularlos.
function datosPorAnotar(movs, c) {
  const actuales = new Set(conciliarPagos(movs).reversibles);
  return movs.filter(h => h.accion === 'PAGO' && h.id).map(h => {
    const datos = {};
    const capital = Number.isFinite(h.capital) ? null : capitalDePago(h, c, movs);
    const vence = h.vence || !actuales.has(h) ? null : fechaVenceDe(h, c);
    if (capital !== null) datos.capital = capital;
    if (vence) datos.vence = fechaLocalISO(vence);
    return { id: h.id, datos };
  }).filter(x => Object.keys(x.datos).length);
}
// Un cobro que solo está en este teléfono se perdería al borrar al acreditado
function motivoNoEliminar(id) {
  if (leerCola().some(it => it.cid === id)) return 'Hay cobros de este acreditado sin subir a la nube. Espera a que suban para eliminarlo.';
  if (leerRevision().some(it => it.cid === id)) return 'Este acreditado tiene "Cobros por revisar". Resuélvelos antes de eliminarlo.';
  if (USE_FB && !navigator.onLine) return 'Eliminar necesita internet';
  return '';
}
async function delC(id) {
  const c = clientes.find(x => x.id === id);
  const freno = motivoNoEliminar(id);
  if (freno) { toast(freno, 'wrn'); return; }
  if (USE_FB) {
    try {
      const snap = await conTiempoLimite(HIST().where('clienteId', '==', id).get(), 15000, 'La nube no respondió');
      const batch = DB.batch();
      datosPorAnotar(snap.docs.map(d => ({ ...d.data(), id: d.id })), c)
        .forEach(x => batch.set(HIST().doc(x.id), x.datos, { merge: true }));
      batch.delete(CLI().doc(id));
      await conTiempoLimite(batch.commit(), 15000, 'La nube no confirmó; si vuelve la señal puede completarse solo'); // todo o nada
    } catch(e) {
      reportarError('Eliminar acreditado', e);
      toast('No se pudo eliminar en la nube: ' + e.message, 'err');
      return;
    }
  } else {
    const datos = new Map(datosPorAnotar(historial.filter(h => h.clienteId === id), c).map(x => [x.id, x.datos]));
    historial = historial.map(h => datos.has(h.id) ? { ...h, ...datos.get(h.id) } : h);
    clientes = clientes.filter(x=>x.id!==id);
    saveLocal(); refresh();
  }
  cm('m-confirm');
  toast('Acreditado eliminado', 'wrn');
}

/* ============================================================
   REGISTRAR COBRO / REVERSO
   El botón dice qué quiere hacer ('PAGO' o 'REVERSO'); ya no "invierte"
   el estado. Si la quincena ya está en ese estado (otro dispositivo la
   cobró, o se tocó dos veces), no se escribe nada: un segundo cobro nunca
   anula al primero.
============================================================ */
const _cobrosEnCurso = new Set();
function cobroEnCurso(cid) { return _cobrosEnCurso.has(cid); }

function nuevoLogId() { return 'h_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7); }

// Calcula el nuevo estado a partir del arreglo de pagos más reciente
// conocido. Devuelve null si no hay nada que cambiar.
// logPrevio (opcional): conserva id/fecha/hora/ts de un movimiento ya
// registrado (cola offline, rescate) — así reintentar nunca crea otro.
function calcularCobro(c, pagosBase, qIdx, qKey, accion, logPrevio) {
  if (accion !== 'PAGO' && accion !== 'REVERSO') throw new Error('Acción de cobro inválida: ' + accion);
  const nq = c.nq || 12;
  if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx >= nq) throw new Error('Quincena fuera de rango: ' + qIdx);
  const pagos = Array.isArray(pagosBase)
    ? [...pagosBase]
    : Array(nq).fill(false).map((_, j) => j < (c.pagadas || 0));
  while (pagos.length < nq) pagos.push(false);
  const deseado = accion === 'PAGO';
  if (!!pagos[qIdx] === deseado) return null; // ya estaba así — no tocar
  pagos[qIdx] = deseado;
  const pagadas = pagos.filter(Boolean).length;
  const saldo = Math.max(0, (c.nq - pagadas) * c.pq);
  const alerta = calcAlerta({...c, pagos, pagadas, saldo});
  const now = new Date();
  const log = {
    id: (logPrevio && logPrevio.id) || nuevoLogId(),
    clienteId: c.id, nombre: c.nombre,
    // Un REVERSO lleva el monto del pago que anula (el préstamo pudo cambiar)
    monto: (logPrevio && Number.isFinite(logPrevio.monto)) ? logPrevio.monto : c.pq, qIndex: qIdx, qKey,
    accion,
    fecha: (logPrevio && logPrevio.fecha) || now.toLocaleDateString('es-MX'),
    hora: (logPrevio && logPrevio.hora) || now.toLocaleTimeString('es-MX'),
    ts: (logPrevio && logPrevio.ts) || now.toISOString()
  };
  if (accion === 'PAGO') Object.assign(log, datosDelPrestamo(c, qIdx, logPrevio));
  else if (logPrevio && logPrevio.anula) log.anula = logPrevio.anula;
  return { pagos, pagadas, saldo, alerta, log, now };
}
// Foto del préstamo al momento de cobrar: cuánto del pago es capital y qué
// día vencía la cuota. Editar o eliminar el acreditado después ya no cambia
// las cuentas pasadas.
function datosDelPrestamo(c, qIdx, previo) {
  const out = {};
  const capital = (previo && Number.isFinite(previo.capital)) ? previo.capital : capitalPorPago(c);
  if (Number.isFinite(capital)) out.capital = capital;
  const vence = getQDueDate(c.inicio, qIdx, c.producto);
  if (previo && previo.vence) out.vence = previo.vence;
  else if (vence) out.vence = fechaLocalISO(vence);
  return out;
}

/* ============================================================
   COLA DE COBROS SIN RED
   Sin conexión NO se escribe el arreglo `pagos` completo (pisaría los
   cobros que otro teléfono hizo mientras tanto). Se guarda la INTENCIÓN
   (acreditado, quincena, PAGO/REVERSO e id fijo del movimiento) en
   localStorage 'hd_cola_cobros' y, al volver la red, cada una se aplica
   con una transacción que relee la nube. Si el movimiento con ese id ya
   existe en la nube, se salta: reintentar nunca duplica.
   Los que fallan por algo que no es la red pasan a 'hd_cola_fallidos'
   (nunca se borran solos) y se reportan.
============================================================ */
function leerCola(k = 'hd_cola_cobros') {
  try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; }
  catch(e) { reportarError('Leer cola de cobros', e); return []; }
}
function guardarCola(cola, k = 'hd_cola_cobros') {
  localStorage.setItem(k, JSON.stringify(cola)); // si no hay espacio, lanza: el cobro NO se da por registrado
}
// Errores pasajeros: el movimiento se queda en la cola y se reintenta solo
function esErrorDeRed(e) {
  const c = (e && e.code) || '';
  return c === 'unavailable' || c === 'deadline-exceeded' || c === 'hd/timeout' || c === 'hd/sin-red'
    || c === 'aborted' || c === 'unauthenticated'
    || /offline|network|failed to fetch/i.test((e && e.message) || '');
}

// Mientras haya un rescate pendiente o en curso, la cola NO sube nada:
// el usuario decide en el rescate qué se sube.
function rescatePendiente() {
  return localStorage.getItem('hd_rescate_pendiente') === '1'
    || (typeof _rescate !== 'undefined' && !!_rescate);
}

/* ============================================================
   COBROS POR REVISAR ('hd_cola_fallidos')
   - tipo 'fallido': la nube lo rechazó (acreditado borrado, quincena
     fuera de plazo, permiso…). Se puede reintentar.
   - tipo 'revision': la nube ya tenía esa quincena así (posible cobro
     doble), o quedó fuera en el rescate. Se revisa a mano.
   Nada se borra sin confirmación; lo descartado pasa a
   'hd_cola_descartados' (no se elimina).
============================================================ */
function leerRevision() { return leerCola('hd_cola_fallidos'); }
// contable: el pago ya no cabe en el préstamo, pero se puede contar en Cobrado
function moverARevision(it, tipo, motivo, contable = false) {
  const lista = leerRevision();
  if (!lista.some(x => x.log && it.log && x.log.id === it.log.id)) {
    lista.push({ cid: it.cid, qIdx: it.qIdx, qKey: it.qKey, accion: it.accion, nq: it.nq, log: it.log, creado: it.creado,
                 ...(it.prestamo ? { prestamo: it.prestamo } : {}), tipo, motivo, contable, fechaRevision: new Date().toISOString() });
  }
  try { guardarCola(lista, 'hd_cola_fallidos'); }
  catch(e) { reportarError('Guardar cobro por revisar', e); }
  pintarAvisoRevision();
}
function pintarAvisoRevision() {
  const b = document.getElementById('rev-badge');
  if (!b) return;
  const n = leerRevision().length;
  b.hidden = n === 0;
  const c = document.getElementById('rev-count');
  if (c) c.textContent = n;
}
function abrirRevision() {
  const lista = leerRevision();
  const body = document.getElementById('revq-body');
  body.innerHTML = lista.length ? lista.map(it => {
    const id = esc(it.log && it.log.id);
    const q = Number.isInteger(it.qIdx) ? 'Q' + (it.qIdx + 1) : 'Q?';
    return `<div class="err-item" data-revq="${id}">
      <div class="err-meta">${esc((it.log && it.log.fecha) || '')} ${esc((it.log && it.log.hora) || '')} · <strong>${it.tipo === 'fallido' ? 'NO SE SUBIÓ' : 'REVISAR'}</strong></div>
      <div class="err-msg"><strong>${esc((it.log && it.log.nombre) || it.cid)}</strong> · ${q} · ${esc(it.accion)} · $${esc(Number((it.log && it.log.monto) || 0).toLocaleString('es-MX'))}</div>
      <div class="err-meta" style="margin-top:4px">${esc(it.motivo || '')}</div>
      <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
        ${it.contable ? `<button class="btn btn-s btn-sm" onclick="contarRevision('${id}')"><i class="fas fa-dollar-sign"></i> Sí lo recibí: contar en Cobrado</button>` : ''}
        ${it.tipo === 'fallido' || /^(Depende|No se subió en el rescate)/.test(it.motivo || '') ? `<button class="btn btn-s btn-sm" onclick="reintentarRevision('${id}')"><i class="fas fa-redo"></i> Reintentar</button>` : ''}
        <button class="btn btn-s btn-sm" data-descartar="${id}" onclick="descartarRevision('${id}', this)">Descartar</button>
      </div>
    </div>`;
  }).join('') : '<p style="color:var(--muted)">No hay cobros por revisar ✅</p>';
  om('m-revq');
}
function reintentarRevision(logId) {
  const lista = leerRevision();
  const it = lista.find(x => x.log && x.log.id === logId);
  if (!it) return false;
  const cola = leerCola();
  if (!cola.some(x => x.log.id === logId)) cola.push({ cid: it.cid, qIdx: it.qIdx, qKey: it.qKey, accion: it.accion, nq: it.nq, log: it.log, ...(it.prestamo ? { prestamo: it.prestamo } : {}), creado: it.creado });
  guardarCola(cola);
  guardarCola(lista.filter(x => x !== it), 'hd_cola_fallidos');
  pintarAvisoRevision();
  if (document.getElementById('m-revq').classList.contains('open')) abrirRevision();
  toast('Reintentando subir el cobro…', 'wa');
  return procesarColaCobros();
}
// El préstamo ya no es el mismo (renovado o eliminado) pero el dinero sí entró:
// se guarda el PAGO en el historial sin tocar el préstamo actual. qIndex null:
// no corresponde a ninguna de sus cuotas. Mismo id: repetirlo no lo duplica.
async function contarRevision(logId) {
  const it = leerRevision().find(x => x.log && x.log.id === logId);
  if (!it || !it.contable) return false;
  if (!navigator.onLine) { toast('Necesita internet', 'wrn'); return false; }
  const log = { ...it.log, qIndex: null };
  try { await conTiempoLimite(HIST().doc(log.id).set(log), 15000, 'La nube no respondió'); }
  catch(e) { reportarError('Contar cobro por revisar', e); toast('❌ No se pudo guardar: ' + e.message, 'err'); return false; }
  if (!historial.some(h => h.id === log.id)) historial.unshift(log);
  guardarCola(leerRevision().filter(x => !(x.log && x.log.id === logId)), 'hd_cola_fallidos');
  pintarAvisoRevision();
  abrirRevision();
  refresh();
  toast('Cobro contado en Cobrado; el préstamo actual no cambió', 'ok');
  return true;
}
// Doble confirmación: el primer toque solo pide confirmar
function descartarRevision(logId, btn) {
  if (btn && btn.dataset.confirmar !== '1') {
    btn.dataset.confirmar = '1';
    btn.textContent = '¿Seguro? Toca otra vez para descartar';
    return false;
  }
  const lista = leerRevision();
  const it = lista.find(x => x.log && x.log.id === logId);
  if (!it) return false;
  const desc = leerCola('hd_cola_descartados');
  desc.push({ ...it, fechaDescarte: new Date().toISOString() });
  try { guardarCola(desc, 'hd_cola_descartados'); }
  catch(e) { reportarError('Guardar cobro descartado', e); toast('No hay espacio para guardar el descarte; no se descartó', 'err'); return false; }
  guardarCola(lista.filter(x => x !== it), 'hd_cola_fallidos');
  pintarAvisoRevision();
  abrirRevision();
  toast('Cobro descartado (queda guardado en el teléfono como descartado)', 'wrn');
  return true;
}

// Transacción de un cobro: relee acreditado y movimiento en la nube.
// Devuelve el resultado, null (ya estaba así) o {yaAplicado:true}.
function fotoPrestamo(c) {
  return { ts: c.prestamoTs || '', monto: c.monto, nq: c.nq, producto: c.producto || 'quincenal_fijo' };
}
function mismoPrestamo(foto, c) {
  const f = fotoPrestamo(c);
  return Object.keys(f).every(k => foto[k] === f[k]);
}
function transaccionCobro(c, cid, qIdx, qKey, accion, logPrevio, foto) {
  return DB.runTransaction(async (tx) => {
    const ref = CLI().doc(cid);
    const href = HIST().doc(logPrevio.id);
    const snap = await tx.get(ref);
    const hsnap = await tx.get(href);
    if (hsnap.exists) return { yaAplicado: true };
    if (!snap.exists) { const err = new Error('El acreditado ya no existe en la nube'); err.code = 'hd/no-existe'; throw err; }
    if (foto && !mismoPrestamo(foto, snap.data())) {
      const err = new Error('El préstamo cambió en otro teléfono (renovación o cambio de monto/plazo)'); err.code = 'hd/otro-prestamo'; throw err;
    }
    const fresh = {...c, ...snap.data(), id: cid};
    const res = calcularCobro(fresh, fresh.pagos, qIdx, qKey, accion, logPrevio);
    if (!res) return null;
    tx.set(ref, camposCliente(res), {merge:true});
    tx.set(href, res.log);
    return res;
  });
}

// Superpone los cobros en cola sobre los datos que llegan de la nube, para
// que la pantalla no "olvide" un cobro hecho sin red (y no se cobre dos veces).
function aplicarColaSobre(lista) {
  const cola = leerCola();
  if (!cola.length) return lista;
  const out = lista.map(c => ({...c}));
  cola.forEach(it => {
    const i = out.findIndex(c => c.id === it.cid);
    if (i < 0) return;
    try {
      const r = calcularCobro(out[i], out[i].pagos, it.qIdx, it.qKey, it.accion, it.log);
      if (r) out[i] = {...out[i], pagos: r.pagos, pagadas: r.pagadas, saldo: r.saldo, alerta: r.alerta};
    } catch(e) { /* índice inválido: se reporta al procesar la cola */ }
  });
  return out;
}
function movimientosEnCola() { return leerCola().map(it => it.log); }

let _procesandoCola = false;
async function procesarColaCobros() {
  if (!USE_FB || !DB || _procesandoCola || !navigator.onLine || rescatePendiente()) return;
  let cola = leerCola();
  if (!cola.length) return;
  _procesandoCola = true;
  let subidos = 0, revisar = 0, fallidos = 0;
  // Si un movimiento de un acreditado falla o queda en revisión, los que
  // siguen de ESE acreditado también van a revisión (un REVERSO posterior
  // podría deshacer el cobro real de otro teléfono).
  const bloqueados = new Set();
  try {
    // Primero lo que el SDK tenga pendiente (p. ej. un acreditado creado sin
    // señal): si no, su cobro llegaría antes que él y sería rechazado
    if (DB.waitForPendingWrites) {
      try { await conTiempoLimite(DB.waitForPendingWrites(), 15000, 'Escrituras pendientes sin confirmar'); }
      catch(e) { return { subidos, revisar, fallidos }; } // se reintenta después; el estado "subiendo" sigue visible
      cola = leerCola();
    }
    while (cola.length) {
      if (rescatePendiente()) break;
      const it = cola[0];
      const nombre = it.log.nombre || it.cid;
      const q = Number.isInteger(it.qIdx) ? 'Q' + (it.qIdx + 1) : '';
      if (bloqueados.has(it.cid)) {
        moverARevision(it, 'revision', 'Depende de un movimiento anterior de este acreditado que quedó por revisar');
        revisar++;
      } else {
        const c = clientes.find(x => x.id === it.cid) || { id: it.cid, nombre: it.log.nombre, nq: it.nq, pq: it.log.monto };
        try {
          const res = await conTiempoLimite(transaccionCobro(c, it.cid, it.qIdx, it.qKey, it.accion, it.log, it.prestamo), 20000, 'La nube no respondió');
          if (res === null) {
            // La nube ya tenía esa quincena así: NO se subió nada
            moverARevision(it, 'revision', it.accion === 'PAGO'
              ? `Posible cobro doble: ${nombre} ${q} ya estaba cobrada en la nube por otro teléfono`
              : `${nombre} ${q} ya estaba sin pagar en la nube (otro teléfono)`);
            bloqueados.add(it.cid);
            revisar++;
            toast(it.accion === 'PAGO'
              ? `⚠️ Posible cobro doble: ${nombre} ${q} ya estaba cobrada por otro teléfono. Revisa "Cobros por revisar".`
              : `⚠️ ${nombre} ${q}: el reverso no se aplicó (la nube ya la tenía sin pagar). Revisa "Cobros por revisar".`, 'wrn');
          } else {
            subidos++; // incluye {yaAplicado}: ya estaba en la nube con ese mismo id
          }
        } catch(e) {
          if (esErrorDeRed(e)) break; // se reintenta después; no se pierde
          const perdido = e.code === 'hd/otro-prestamo' || e.code === 'hd/no-existe';
          moverARevision(it, e.code === 'hd/otro-prestamo' ? 'revision' : 'fallido', e.message, perdido && it.accion === 'PAGO');
          bloqueados.add(it.cid);
          fallidos++;
          reportarError('Subir cobro pendiente de ' + nombre, e);
          toast(`❌ No se pudo subir un cobro de ${nombre} ${q}: ${e.message}. Revisa "Cobros por revisar".`, 'err');
        }
      }
      cola = leerCola().filter(x => x.log.id !== it.log.id);
      guardarCola(cola);
    }
  } catch(e) {
    reportarError('Procesar cola de cobros', e);
  } finally {
    _procesandoCola = false;
  }
  if (subidos) toast(`☁️ ${subidos} cobro(s) pendiente(s) subidos a la nube`, 'ok');
  if (subidos || revisar || fallidos) { try { refresh(); } catch(e) {} }
  return { subidos, revisar, fallidos };
}
window.addEventListener('online', () => { procesarColaCobros(); });
setInterval(() => { procesarColaCobros(); }, 30000);

// Ajuste manual de monto/plazo/producto/quincenas pagadas sobre el dato más
// reciente. Conserva los pagos individuales que ya existían y deja un
// movimiento AJUSTE (monto 0, sin quincena: no cuenta como cobro).
// motivo (ver preguntarAjuste): 'dinero' y 'error' registran además un PAGO o
// REVERSO por cada quincena que cambió, para que Cobrado cuadre con el saldo.
// 'renovacion' empieza un préstamo nuevo y conserva lo cobrado del anterior.
function calcularAjuste(actual, nuevo, basicos, motivo = 'correccion') {
  const nq = nuevo.nq, renovacion = motivo === 'renovacion', moverDinero = motivo === 'dinero' || motivo === 'error';
  const pagosAntes = pagosDe(actual);
  const pagos = Array.from({ length: nq }, (_, i) => !renovacion && !!pagosAntes[i]);
  const objetivo = Math.max(0, Math.min(nuevo.pagadas, nq));
  let cuenta = pagos.filter(Boolean).length;
  for (let i = 0; i < nq && cuenta < objetivo; i++) if (!pagos[i]) { pagos[i] = true; cuenta++; }
  for (let i = nq - 1; i >= 0 && cuenta > objetivo; i--) if (pagos[i]) { pagos[i] = false; cuenta--; }
  const pagadas = cuenta;
  const saldo = Math.max(0, (nq - pagadas) * nuevo.pq);
  const alerta = calcAlerta({ ...actual, ...nuevo, inicio: basicos.inicio, pagos, pagadas, saldo });
  const antes = { producto: actual.producto || 'quincenal_fijo', monto: actual.monto, nq: actual.nq, pq: actual.pq, pagadas: actual.pagadas || 0, saldo: actual.saldo };
  const despues = { producto: nuevo.producto, monto: nuevo.monto, nq, pq: nuevo.pq, pagadas, saldo };
  const now = new Date();
  const log = {
    id: nuevoLogId(), clienteId: actual.id, nombre: basicos.nombre,
    monto: 0, qIndex: null, qKey: null, accion: 'AJUSTE',
    detalle: `Pagadas ${antes.pagadas}→${pagadas} · Monto ${antes.monto}→${nuevo.monto} · Plazo ${antes.nq}→${nq} · Saldo ${antes.saldo}→${saldo}`,
    antes, despues, renovacion,
    fecha: now.toLocaleDateString('es-MX'), hora: now.toLocaleTimeString('es-MX'), ts: now.toISOString()
  };
  const movimientos = [];
  // Hasta el plazo más largo: al acortarlo también se quitan cuotas pagadas
  if (moverDinero) Array.from({ length: Math.max(nq, pagosAntes.length) }, (_, i) => !!pagos[i]).forEach((pagada, i) => {
    if (pagada === !!pagosAntes[i]) return;
    const orig = pagada ? null : pagoVigenteDe(actual.id, i);
    if (!pagada && !orig) return; // nunca se contó como cobrado: nada que restar
    movimientos.push({
      id: nuevoLogId(), clienteId: actual.id, nombre: basicos.nombre,
      monto: orig ? orig.monto : nuevo.pq, qIndex: i, qKey: orig ? orig.qKey : curQKey(),
      accion: pagada ? 'PAGO' : 'REVERSO',
      ...(pagada ? datosDelPrestamo({ ...actual, ...nuevo, inicio: basicos.inicio }, i) : { anula: orig.id }),
      fecha: log.fecha, hora: log.hora, ts: log.ts
    });
  });
  // prestamoTs identifica al préstamo: un cobro en cola del anterior no debe
  // aplicarse al nuevo (ver mismoPrestamo)
  return { campos: { ...basicos, ...nuevo, nq, pagos, pagadas, saldo, alerta, ...(renovacion ? { prestamoTs: log.ts } : {}) }, log, movimientos };
}

function camposCliente(r) {
  return { pagos: r.pagos, pagadas: r.pagadas, saldo: r.saldo, alerta: r.alerta, updatedAt: r.now.toISOString() };
}

// Refleja el cobro en memoria al instante (en modo Firebase el siguiente
// snapshot trae lo mismo y lo reemplaza).
function aplicarCobroEnMemoria(cid, r) {
  const i = clientes.findIndex(x => x.id === cid);
  if (i >= 0) clientes[i] = {...clientes[i], pagos: r.pagos, pagadas: r.pagadas, saldo: r.saldo, alerta: r.alerta};
  if (!historial.some(h => h.id === r.log.id)) historial.unshift(r.log);
}

// opts: { qKey, sinDeshacer, silencioso }
// Devuelve { ok:true, estado:'ok'|'pendiente', accion } o
//          { ok:false, motivo:'sin_cambio'|'ocupado'|'no_existe'|'error' }
async function registrarCobro(cid, qIdx, accion, opts = {}) {
  const c = clientes.find(x => x.id === cid);
  if (!c) { toast('Acreditado no encontrado', 'err'); return { ok:false, motivo:'no_existe' }; }
  // Bloqueo: mientras un movimiento de este acreditado está en proceso,
  // no se acepta otro (evita cobros dobles por toques rápidos)
  if (_cobrosEnCurso.has(cid)) {
    toast(`Espera: hay un movimiento de ${c.nombre} en proceso`, 'wrn');
    return { ok:false, motivo:'ocupado' };
  }
  _cobrosEnCurso.add(cid);
  renderCL(); // muestra el botón bloqueado
  try {
    return await _registrarCobro(c, cid, qIdx, accion, opts);
  } catch(e) {
    reportarError('Registrar ' + accion, e);
    toast('❌ No se pudo registrar el movimiento: ' + e.message, 'err');
    return { ok:false, motivo:'error', error:e };
  } finally {
    _cobrosEnCurso.delete(cid);
    renderCL();
    renderC();
    renderDash();
  }
}

async function _registrarCobro(c, cid, qIdx, accion, opts) {
  // Un REVERSO se anota con la quincena y el monto del pago que anula, no con
  // lo que esté seleccionado en el Checklist.
  const orig = accion === 'REVERSO' ? pagoVigenteDe(cid, qIdx) : null;
  const qKey = orig ? orig.qKey : (opts.qKey || (accion === 'REVERSO' ? curQKey() : document.getElementById('qsel').value));
  const montoOrig = orig ? { anula: orig.id, ...(Number.isFinite(orig.monto) ? { monto: orig.monto } : {}) } : {};
  let r = null, estado = 'ok';

  if (USE_FB) {
    // El id del movimiento se fija UNA vez: la transacción, un reintento y
    // la cola offline usan el mismo, así nunca se duplica en el historial.
    const logPrevio = { id: nuevoLogId(), ...montoOrig };
    let hecho = false;
    // Si este acreditado tiene movimientos en cola, el nuevo va DETRÁS de
    // ellos (en orden): un REVERSO no puede adelantarse al PAGO que aún no
    // sube y dejar la quincena pagada al final.
    const enColaCliente = leerCola().some(it => it.cid === cid);
    // Con red: transacción real — relee el acreditado en el servidor, así
    // la decisión "ya estaba cobrado" se toma con el dato más reciente.
    if (navigator.onLine && !enColaCliente && !rescatePendiente()) {
      try {
        const res = await conTiempoLimite(transaccionCobro(c, cid, qIdx, qKey, accion, logPrevio, fotoPrestamo(c)), 15000, 'La nube no respondió');
        r = (res && res.yaAplicado) ? null : res;
        hecho = true;
        if (res && res.yaAplicado) return { ok:true, estado:'ok', accion };
      } catch(e) {
        // Solo un problema de RED pasa a la cola; cualquier otro error se muestra
        // (un acreditado recién creado aquí puede no haber subido todavía)
        if (!esErrorDeRed(e) && !(e.code === 'hd/no-existe' && _hayEscriturasPendientes)) throw e;
        console.warn('HD Crédit — sin respuesta de la nube, el cobro queda en cola:', e.code || e.message);
      }
    }
    // Sin red: se guarda la intención en la cola del teléfono (no se
    // escribe `pagos` completo, que pisaría cobros de otros teléfonos).
    if (!hecho) {
      r = calcularCobro(c, c.pagos, qIdx, qKey, accion, logPrevio);
      if (r) {
        const cola = leerCola();
        cola.push({ cid, qIdx, qKey, accion, nq: c.nq, log: r.log, prestamo: fotoPrestamo(c), creado: new Date().toISOString() });
        guardarCola(cola); // si no hay espacio lanza → error visible, el cobro no se da por hecho
        estado = 'pendiente';
        if (navigator.onLine) setTimeout(() => { procesarColaCobros(); }, 0);
      }
    }
    if (r) aplicarCobroEnMemoria(cid, r);
  } else {
    r = calcularCobro(c, c.pagos, qIdx, qKey, accion, montoOrig);
    if (r) { aplicarCobroEnMemoria(cid, r); saveLocal(); }
  }

  if (!r) {
    if (!opts.silencioso) {
      toast(accion === 'PAGO'
        ? `${c.nombre}: esa quincena ya estaba cobrada — no se cobró otra vez`
        : `${c.nombre}: esa quincena ya no estaba pagada`, 'wrn');
    }
    return { ok:false, motivo:'sin_cambio' };
  }

  if (!opts.silencioso) {
    const pend = estado === 'pendiente' ? ' (pendiente de subir)' : '';
    toast(accion === 'PAGO'
      ? `✅ Pago — ${c.nombre} $${c.pq.toLocaleString('es-MX')}${pend}`
      : `↩️ Revertido — ${c.nombre}${pend}`, accion === 'PAGO' ? 'ok' : 'wrn');
  }
  // c.saldo es el saldo ANTES de este cobro (se leyó al entrar a la función);
  // r.saldo ya es el nuevo. Si pasó de tener algo a quedar en $0, se liquidó
  // ahora mismo — primera y única vez que debe celebrarse.
  if (accion === 'PAGO') celebrarSiTerminado(c.saldo, r.saldo, c.nombre);
  if (!opts.sinDeshacer) { _lastPago = { cid, qIdx, accion, qKey }; showUndo(c.nombre, accion === 'PAGO'); }
  return { ok:true, estado, accion };
}

/* ============================================================
   RETROCEDER PAGO
============================================================ */
function openReverso(id) {
  const c = clientes.find(x => x.id === id); if (!c) return;
  const pagos = c.pagos || Array(c.nq).fill(false);
  const pagadas = pagos.map((p, i) => p ? i : -1).filter(i => i >= 0);
  if (!pagadas.length) { toast('Este acreditado no tiene pagos registrados', 'wrn'); return; }

  const revOk = document.getElementById('rev-ok');
  revOk.style.opacity = '.45';
  revOk.style.pointerEvents = 'none';

  document.getElementById('rev-body').innerHTML = `
    <p style="color:var(--muted);font-size:.84rem;margin-bottom:14px">
      Selecciona la quincena a revertir de <strong>${esc(c.nombre)}</strong>:
    </p>
    ${pagadas.map(i => {
      const dueDate = getQDueDate(c.inicio, i, c.producto);
      const dueLbl = dueDate
        ? dueDate.toLocaleDateString('es-MX', {day:'2-digit', month:'short', year:'2-digit'})
        : '—';
      return `<div class="rev-item" onclick="selReverso('${c.id}',${i},this)">
        <div>
          <div style="font-weight:700;font-size:.87rem">Quincena ${i + 1}</div>
          <div style="font-size:.73rem;color:var(--muted);font-family:'DM Mono',monospace">Vto. ${dueLbl}</div>
        </div>
        <span style="font-family:'DM Mono',monospace;color:var(--accent)">$${c.pq.toLocaleString('es-MX')}</span>
        <i class="fas fa-chevron-right" style="color:var(--muted);font-size:.8rem"></i>
      </div>`;
    }).join('')}`;

  om('m-reverso');
}

function selReverso(cid, qIdx, el) {
  document.querySelectorAll('#m-reverso .rev-item').forEach(x => x.classList.remove('rev-sel'));
  el.classList.add('rev-sel');
  const revOk = document.getElementById('rev-ok');
  revOk.style.opacity = '1';
  revOk.style.pointerEvents = 'auto';
  revOk.onclick = () => doReverso(cid, qIdx);
}

async function doReverso(cid, qIdx) {
  cm('m-reverso');
  // La verificación "ya no está pagada" la hace registrarCobro con el dato
  // más reciente (dentro de la transacción si hay red)
  return registrarCobro(cid, qIdx, 'REVERSO', { sinDeshacer: true });
}

