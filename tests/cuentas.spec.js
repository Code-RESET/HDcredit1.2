// Pruebas de las cuentas del Panel (auditoría 2026-12-24). Cada prueba
// reproduce un error encontrado, con la fecha del teléfono fija.
const { test, expect } = require('@playwright/test');

test.use({ timezoneId: 'America/Monterrey' });

async function abrir(page, fecha) {
  await page.clock.setFixedTime(new Date(fecha + 'T12:30:00-06:00'));
  await page.addInitScript(() => {
    localStorage.setItem('hd_fb', 'local'); localStorage.setItem('hd_local_manual', '1');
    window.C = (id, o = {}) => {
      const u = o.producto === 'unico_30d', nq = u ? 1 : (o.nq || 6), monto = o.monto || 5000, pagadas = o.pagadas || 0;
      const pq = u ? TF30[monto] : TF[monto][nq];
      return { id, nombre: id, producto: o.producto || 'quincenal_fijo', monto, pq, nq, inicio: o.inicio, pagadas,
        saldo: (nq - pagadas) * pq, pagos: Array(nq).fill(false).map((_, i) => i < pagadas), createdAt: '2026-01-01' };
    };
    // Movimiento viejo, sin capital ni vence (como los que ya hay en la nube)
    window.H = (id, cli, accion, qIndex, dia, qKey, extra = {}) => ({ id, clienteId: cli, nombre: cli, monto: 1083, qIndex, qKey, accion, ts: dia + 'T18:00:00.000Z', ...extra });
    window.D = () => { renderDash(); const o = {};
      for (const i of ['capital', 'saldo', 'qcobro', 'qcobro-mor', 'cobrado', 'cobrado-prev', 'ganancia', 'morosos']) {
        const e = document.getElementById('s-' + i); o[i] = e.style.display === 'none' ? '' : e.textContent; }
      return o; };
  });
  await page.goto('/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(2200);
}

test('1. revertir un pago viejo corrige la quincena de ese pago, no la actual', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(async () => {
    clientes = [C('A', { inicio: '2026-11-16', pagadas: 1 }), C('B', { inicio: '2026-12-01' })];
    historial = [H('h1', 'A', 'PAGO', 0, '2026-11-20', '2026-11-30')];
    await registrarCobro('B', 0, 'PAGO');
    const antes = D(); await doReverso('A', 0);
    return { antes, despues: D(), rev: historial[0] };
  });
  expect(r.antes).toMatchObject({ cobrado: '$1,083', 'cobrado-prev': '$1,083' });
  expect(r.despues).toMatchObject({ cobrado: '$1,083', 'cobrado-prev': '$0', ganancia: '$250' });
  expect(r.rev).toMatchObject({ accion: 'REVERSO', qKey: '2026-11-30', monto: 1083 });
});

test('1b. un reverso viejo mal etiquetado se corrige solo, y volver a cobrar cuenta una vez', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(() => {
    clientes = [C('A', { inicio: '2026-12-01', pagadas: 1 })];
    historial = [H('h3', 'A', 'PAGO', 0, '2026-12-03', '2026-12-15'), H('h2', 'A', 'REVERSO', 0, '2026-12-02', '2026-12-15'), H('h1', 'A', 'PAGO', 0, '2026-11-20', '2026-11-30')];
    return D();
  });
  expect(r).toMatchObject({ cobrado: '$1,083', 'cobrado-prev': '$0' });
});

test('2. el cobro cuenta en la quincena en que vencía, no en la seleccionada ni en la de registro', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(async () => {
    clientes = [C('A', { inicio: '2026-11-16' })]; historial = [];
    document.getElementById('qsel').value = '2026-10-31'; renderCL();
    const aviso = !document.getElementById('cl-aviso').hidden;
    await registrarCobro('A', 0, 'PAGO');
    return { aviso, d: D(), reg: document.getElementById('s-cobrado-sub').textContent };
  });
  expect(r.aviso).toBe(true);
  expect(r.d).toMatchObject({ cobrado: '$0', 'cobrado-prev': '$1,083', ganancia: '$0' });
  expect(r.reg).toBe('Registrado del 1 al 15/12: $1,083 · $1,083 de quincenas anteriores');
});

test('2b. el selector pasa a la quincena nueva con la app abierta', async ({ page }) => {
  await abrir(page, '2026-12-15');
  await page.evaluate(() => { clientes = [C('A', { inicio: '2026-12-01' })]; });
  await page.clock.setFixedTime(new Date('2026-12-16T09:00:00-06:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#qsel')).toHaveValue('2026-12-31');
});

test('3. eliminar un acreditado conserva lo cobrado y su ganancia', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(async () => {
    clientes = [C('A', { inicio: '2026-12-01', pagadas: 1 })];
    historial = [H('h1', 'A', 'PAGO', 0, '2026-12-02', '2026-12-15')];
    confirmDel('A'); const msg = document.getElementById('conf-msg').textContent;
    await delC('A');
    return { msg, d: D(), n: clientes.length, h: historial.length };
  });
  expect(r.msg).toContain('$1,083');
  expect(r).toMatchObject({ n: 0, h: 1 });
  expect(r.d).toMatchObject({ cobrado: '$1,083', ganancia: '$250', saldo: '$0' });
});

for (const viejo of [false, true]) {
  test(`4. renovar editando no cambia la ganancia ya cobrada (${viejo ? 'pago viejo sin capital' : 'pago nuevo'})`, async ({ page }) => {
    await abrir(page, '2026-12-10');
    const r = await page.evaluate(async viejo => {
      clientes = [C('A', { inicio: '2026-12-01', pagadas: viejo ? 1 : 0 })];
      historial = viejo ? [H('h1', 'A', 'PAGO', 0, '2026-12-02', '2026-12-15')] : [];
      if (!viejo) { await registrarCobro('A', 0, 'PAGO'); historial[0].ts = '2026-12-02T18:00:00.000Z'; }
      editC('A');
      document.getElementById('f-monto').value = '10000'; document.getElementById('f-pag').value = '0';
      const g = saveC(); responderAjuste('renovacion'); await g;
      const tras = D();
      // El pago del préstamo anterior no se puede anular desde el nuevo
      return { tras, orig: pagoVigenteDe('A', 0) };
    }, viejo);
    expect(r.tras).toMatchObject({ cobrado: '$1,083', ganancia: '$250', saldo: '$13,056' });
    expect(r.orig).toBeNull();
  });
}

for (const acepta of [true, false]) { // dinero/error frente a solo corregir
  test(`4b. subir quincenas pagadas a mano: ${acepta ? 'aceptar suma' : 'cancelar no suma'} a Cobrado; bajarlas lo resta`, async ({ page }) => {
    await abrir(page, '2026-12-10');
    const r = await page.evaluate(async acepta => {
      clientes = [C('A', { inicio: '2026-11-16' })]; historial = []; // vencen 30 nov y 15 dic
      const pon = async (n, m) => { editC('A'); document.getElementById('f-pag').value = n; const g = saveC(); responderAjuste(m); await g; return D(); };
      return { sube: await pon('2', acepta ? 'dinero' : 'correccion'), baja: await pon('1', acepta ? 'error' : 'renovacion') };
    }, acepta);
    expect(r.sube).toMatchObject({ cobrado: acepta ? '$1,083' : '$0', 'cobrado-prev': acepta ? '$1,083' : '$0', saldo: '$4,332' });
    expect(r.baja).toMatchObject({ cobrado: '$0', 'cobrado-prev': acepta ? '$1,083' : '$0', saldo: '$5,415' });
  });
}

test('5. Cobro Esperado suma solo lo que vence en la quincena; los atrasos van aparte', async ({ page }) => {
  await abrir(page, '2026-12-24');
  const r = await page.evaluate(async () => {
    const con = (...cs) => { clientes = cs; historial = []; const d = D(); return [d.qcobro, d['qcobro-mor']]; };
    const o = {
      nuevo: con(C('N', { inicio: '2026-12-30' })),
      adelantado: con(C('D', { inicio: '2026-12-16', pagadas: 3 })),
      atrasado: con(C('T', { inicio: '2026-11-01' })),
      vence31: con(C('U', { inicio: '2026-12-01', producto: 'unico_30d' })),
      vencido30: con(C('V', { inicio: '2026-11-01', producto: 'unico_30d' })),
      sinFecha: con(C('S', { inicio: '' })),
    };
    clientes = [C('L', { inicio: '2026-10-01', pagadas: 5 })]; historial = [];
    const antes = D().qcobro; await registrarCobro('L', 5, 'PAGO'); const d = D();
    return { ...o, ultimo: [antes, d.qcobro, d.cobrado] };
  });
  expect(r.nuevo).toEqual(['$0', '']);
  expect(r.adelantado).toEqual(['$0', '']);
  expect(r.atrasado[0]).toBe('$1,083'); // la del 30 dic; las de 15 nov, 30 nov y 15 dic van aparte
  expect(r.atrasado[1]).toContain('$3,249');
  expect(r.vence31).toEqual(['$5,750', '']);
  expect(r.vencido30[0]).toBe('$0');
  expect(r.vencido30[1]).toContain('$5,750');
  expect(r.sinFecha).toEqual(['$1,083', '']);
  expect(r.ultimo).toEqual(['$1,083', '$1,083', '$1,083']);
});

test('6. el Reporte de Cartera coincide con el Panel y usa la quincena de hoy', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(() => {
    clientes = [C('Q', { inicio: '2026-12-01' }), C('T', { inicio: '2026-12-09', producto: 'unico_30d', monto: 10000 })];
    document.getElementById('qsel').value = '2026-11-30';
    let aoa;
    window.XLSX = { utils: { aoa_to_sheet: x => { aoa = x; return {}; }, book_new: () => ({}), book_append_sheet() {} }, writeFile() {} };
    _generarReporteCartera();
    return { panel: D().qcobro, titulo: aoa[2][1], stats: aoa[5] };
  });
  expect(r).toMatchObject({ panel: '$1,083', titulo: 'Primera de Diciembre 2026', stats: [2, 17998, 1083, 0] });
});

test('7. Próximos a Vencer usa la fecha del último pago', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(() => {
    clientes = [C('RECIEN30', { inicio: '2026-12-09', producto: 'unico_30d' }), C('POR30', { inicio: '2026-11-20', producto: 'unico_30d' }),
      C('CASI', { inicio: '2026-09-20', pagadas: 5 }), C('VENCIDO', { inicio: '2026-08-01', pagadas: 5 })];
    renderDash(); gv('dashboard');
  });
  const l = page.locator('#d-prox');
  await expect(l.locator('.mn')).toHaveText(['CASI', 'POR30']);
});

test('8. tras revertir la Q1, el recargo y el atraso son de la Q1', async ({ page }) => {
  await abrir(page, '2026-12-24');
  const r = await page.evaluate(async () => {
    clientes = [C('A', { inicio: '2026-11-01', pagadas: 3 })]; historial = [];
    await registrarCobro('A', 0, 'REVERSO');
    const x = calcRecargoPorCliente(clientes[0]);
    return { idx: x.periodos.map(p => p.idx), total: x.total, alerta: calcAlerta(clientes[0]), d: D().cobrado };
  });
  expect(r).toEqual({ idx: [1], total: 1950, alerta: 'ATRASADO', d: '$0' });
});

test('9. Control de Cobros: segundo pago en la quincena, reverso parcial y liquidado', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(() => { clientes = [C('A', { inicio: '2026-10-01', pagadas: 4 })]; historial = []; renderCL(); });
  const cobrar = async sel => { await page.locator(sel).click(); await page.locator(sel).click({ force: true }); await page.waitForTimeout(300); };
  await cobrar('#cl-items [data-pago="A_4"]');
  await expect(page.locator('#cl-prog')).toHaveText('1 / 1 cobrados');
  await cobrar('#cl-items [data-pago="A_5"]');
  await expect(page.locator('#cl-prog')).toHaveText('1 / 1 cobrados');
  await expect(page.locator('#cl-items')).toContainText('Liquidado esta quincena');
  const d9 = await page.evaluate(() => [D().cobrado, document.getElementById('s-cobrado-sub').textContent]);
  expect(d9).toEqual(['$1,083', 'Registrado del 1 al 15/12: $2,166 · $1,083 adelantado']);
  await page.evaluate(() => doReverso('A', 5));
  await expect(page.locator('#cl-prog')).toHaveText('1 / 1 cobrados');
  await expect(page.locator('#cl-items .pb2.ck')).toHaveCount(1);
});

test('10. un respaldo sin saldo se restaura calculándolo', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(async () => {
    const c = C('A', { inicio: '2026-12-01', pagadas: 1 }); delete c.saldo;
    const p = prepararRestauracion({ clientes: [c] });
    await restaurarRespaldo(p.validos, []);
    return D().saldo;
  });
  expect(r).toBe('$5,415');
});

/* ───────────── Revisión general (v20261225) ───────────── */
const editar = (page, campos, motivo) => page.evaluate(async ({ campos, motivo }) => {
  editC('A');
  for (const [k, v] of Object.entries(campos)) document.getElementById(k).value = v;
  const g = saveC(); responderAjuste(motivo); await g; return D();
}, { campos, motivo });

test('H1. renovar por el mismo monto y plazo conserva lo cobrado', async ({ page }) => {
  await abrir(page, '2026-12-24');
  await page.evaluate(async () => { clientes = [C('A', { inicio: '2026-11-20', producto: 'unico_30d' })]; historial = []; await registrarCobro('A', 0, 'PAGO'); });
  const d = await editar(page, { 'f-pag': '0', 'f-ini': '2026-12-24' }, 'renovacion');
  expect(d).toMatchObject({ cobrado: '$5,750', ganancia: '$750', saldo: '$5,750' });
});

test('H2. corregir el monto y anular el pago mal anotado no duplica; acortar el plazo también resta', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(async () => { clientes = [C('A', { inicio: '2026-12-01' })]; historial = []; await registrarCobro('A', 0, 'PAGO'); });
  expect(await editar(page, { 'f-monto': '6000', 'f-pag': '0' }, 'error')).toMatchObject({ cobrado: '$0' });
  const r = await page.evaluate(async () => {
    await registrarCobro('A', 0, 'PAGO'); const d1 = D().cobrado;
    clientes = [C('A', { inicio: '2026-06-01', nq: 12 })]; historial = [];
    for (let i = 0; i < 8; i++) await registrarCobro('A', i, 'PAGO');
    return d1;
  });
  expect(r).toBe('$1,300');
  // 8 pagos de $667 = $5,336; quedan 6 cuotas: se restan 2
  expect(await editar(page, { 'f-plazo': '6' }, 'error')).toMatchObject({ saldo: '$0' });
  expect(await page.evaluate(() => pagosVigentes().reduce((a, h) => a + h.monto, 0))).toBe(4002);
});

test('M7. "No guardar" no cambia nada y deja volver a guardar', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(() => { clientes = [C('A', { inicio: '2026-12-01' })]; historial = []; editC('A'); });
  await page.fill('#f-pag', '3');
  await page.click('#btn-save-c');
  await page.click('[data-aj="nada"]');
  expect(await page.evaluate(() => [clientes[0].pagadas, historial.length, _guardandoCliente])).toEqual([0, 0, false]);
});

test('H8. un reverso con el reloj atrasado sí resta', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(async () => { clientes = [C('A', { inicio: '2026-12-01' })]; historial = []; await registrarCobro('A', 0, 'PAGO'); });
  await page.clock.setFixedTime(new Date('2026-12-10T12:28:00-06:00'));
  expect(await page.evaluate(async () => { await doReverso('A', 0); return D(); })).toMatchObject({ cobrado: '$0', ganancia: '$0' });
});

test('M2. la búsqueda se conserva cuando llegan datos nuevos (Acreditados e Historial)', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(async () => { clientes = [C('ANA', { inicio: '2026-12-01' }), C('LUIS', { inicio: '2026-12-01' })]; historial = [];
    await registrarCobro('ANA', 0, 'PAGO'); await registrarCobro('LUIS', 0, 'PAGO'); gv('clientes'); });
  await page.fill('#srch-c', 'ana');
  await expect(page.locator('#tb-c tr')).toHaveCount(1);
  await page.evaluate(() => refresh());
  await expect(page.locator('#tb-c tr')).toHaveCount(1);
  await page.evaluate(() => gv('historial'));
  await page.fill('#srch-h', 'luis');
  await expect(page.locator('#tb-h tr')).toHaveCount(1);
  await page.evaluate(() => refresh());
  await expect(page.locator('#tb-h tr')).toHaveCount(1);
});

test('M5. teléfono: acepta +52 y rechaza los incompletos', async ({ page }) => {
  await abrir(page, '2026-12-10');
  expect(await page.evaluate(() => ['+52 81 1234 5678', '5218112345678', '(81) 1234-5678', '', '812345', '52811234567'].map(normalizarTelefono)))
    .toEqual(['8112345678', '8112345678', '8112345678', '', null, null]);
});

test('M6. el recordatorio de WhatsApp distingue vencido, próximo y liquidado', async ({ page }) => {
  await abrir(page, '2026-12-24');
  const r = await page.evaluate(() => {
    const urls = []; window.open = u => { urls.push(decodeURIComponent(u)); };
    const t = { telefono: '8112345678' };
    clientes = [{ ...C('V', { inicio: '2026-11-20' }), ...t }, { ...C('P', { inicio: '2026-12-20' }), ...t }, { ...C('L', { inicio: '2026-01-01', pagadas: 6 }), ...t }];
    ['V', 'P', 'L'].forEach(waCliente);
    return urls;
  });
  expect(r).toHaveLength(2);
  expect(r[0]).toContain('2 pagos vencidos'); expect(r[0]).toContain('$2,166'); expect(r[0]).not.toContain('próximo');
  expect(r[1]).toContain('está próximo');
});

test('L1. CSV con acentos para Excel y sin fórmulas ejecutables', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(() => { clientes = [{ ...C('A', { inicio: '2026-12-01' }), nombre: '=HYPERLINK("x")' }]; });
  const [d] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => doExport())]);
  const b = require('fs').readFileSync(await d.path());
  expect([...b.subarray(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);
  expect(b.toString('utf8')).toContain('"\'=HYPERLINK(""x"")"');
});

test('L6. un respaldo con pagos que no cuadran se corrige al restaurar', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(async () => {
    const p = prepararRestauracion({ clientes: [{ ...C('A', { inicio: '2026-10-01', pagadas: 3 }), pagos: [] }] });
    await restaurarRespaldo(p.validos, []);
    await registrarCobro('A', 3, 'PAGO');
    return [clientes[0].pagadas, clientes[0].saldo];
  });
  expect(r).toEqual([4, 2166]);
});

test('L2/L3. en celular el monto no se sale de la pantalla y Deshacer se ve desde Acreditados', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await abrir(page, '2026-12-10');
  await page.evaluate(async () => { clientes = [{ ...C('A', { inicio: '2026-12-01' }), nombre: 'María Guadalupe Hernández Villarreal' }]; historial = []; renderCL(); });
  const b = await page.locator('#cl-items .camt').boundingBox();
  expect(b.x + b.width).toBeLessThanOrEqual(375);
  await page.evaluate(async () => { gv('clientes'); await registrarCobro('A', 0, 'PAGO'); });
  await expect(page.locator('#undo-bar')).toBeInViewport();
});

test('M9. al imprimir Reportes la tabla no se corta y el menú no sale', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(() => { clientes = Array.from({ length: 60 }, (_, i) => C('N' + i, { inicio: '2026-12-01' })); gv('reportes'); });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#sidebar')).toBeHidden();
  expect(await page.evaluate(() => { const t = document.querySelector('#v-reportes .ts'); return t.scrollHeight - t.clientHeight; })).toBeLessThanOrEqual(1);
});

test.describe('M8. señal muy débil', () => {
  test.use({ serviceWorkers: 'allow' });
  test('si el servidor acepta pero no contesta, la app abre con la copia guardada', async ({ page }) => {
    const http = require('http'), fs = require('fs'), path = require('path');
    let colgado = false;
    const srv = http.createServer((q, s) => {
      if (colgado) return; // nunca responde
      fs.readFile(path.join(__dirname, '..', q.url.split('?')[0]), (e, d) => {
        s.writeHead(e ? 404 : 200, { 'content-type': q.url.includes('.js') && !q.url.includes('.json') ? 'text/javascript' : 'text/html' }); s.end(e ? '' : d);
      });
    }).listen(0);
    const url = `http://localhost:${srv.address().port}/index.html`;
    try {
      await page.addInitScript(() => { localStorage.setItem('hd_fb', 'local'); localStorage.setItem('hd_local_manual', '1'); });
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      colgado = true;
      await page.goto(url, { waitUntil: 'commit', timeout: 15000 });
      await page.waitForFunction(() => window.HD_APP_VERSION && window.HD_APP_VERSION === window.HD_VERSION, null, { timeout: 10000 });
    } finally { srv.closeAllConnections(); srv.close(); }
  });
});

/* ───────────── v20261226: ocultar pagados y fechas de inicio 15/30 ───────────── */
test('P1. los ya pagados no salen en Acreditados ni Reportes, pero se pueden consultar', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const antes = await page.evaluate(() => {
    clientes = [C('ACTIVO', { inicio: '2026-12-01' }), C('VIEJO', { inicio: '2026-09-20', pagadas: 6 }), C('VIEJO30', { inicio: '2026-10-01', producto: 'unico_30d', pagadas: 1 })];
    historial = [H('h1', 'VIEJO', 'PAGO', 5, '2026-12-02', '2026-12-15')];
    gv('clientes'); return D();
  });
  // El dinero no cambia: sigue contando a los tres
  expect(antes).toMatchObject({ capital: '$15,000', cobrado: '$1,083', ganancia: '$250' });
  const tabla = page.locator('#tb-c');
  await expect(tabla.locator('tr')).toHaveCount(1);
  await expect(tabla).toContainText('ACTIVO');
  await expect(page.locator('#c-ocultos-txt')).toHaveText('2 ya pagados ocultos');
  // Buscar a uno viejo avisa que existe
  await page.fill('#srch-c', 'viejo30');
  await expect(page.locator('#c-ocultos-txt')).toHaveText('1 ya pagado oculto');
  await expect(tabla).toContainText('Sin acreditados');
  await page.fill('#srch-c', '');
  await page.click('#c-ocultos-btn');
  await expect(tabla.locator('tr')).toHaveCount(2);
  await expect(tabla).not.toContainText('ACTIVO');
  await page.click('#c-ocultos-btn');
  await expect(tabla.locator('tr')).toHaveCount(1);
  await page.selectOption('#flt-est', 'todos');
  await expect(tabla.locator('tr')).toHaveCount(3);

  await page.evaluate(() => gv('reportes'));
  await expect(page.locator('#rep-stats .sv').first()).toHaveText('3');
  await expect(page.locator('#tb-rep tr')).toHaveCount(1);
  await page.click('#rep-ocultos-btn');
  await expect(page.locator('#tb-rep tr')).toHaveCount(3);
  // El respaldo y el historial los conservan
  expect(await page.evaluate(() => [clientes.length, historial.length])).toEqual([3, 1]);
});

test('P2. al liquidar se oculta; al revertir o renovar vuelve a salir', async ({ page }) => {
  await abrir(page, '2026-12-24');
  await page.evaluate(() => { clientes = [C('A', { inicio: '2026-11-30', producto: 'unico_30d' })]; historial = []; gv('clientes'); });
  await expect(page.locator('#tb-c')).toContainText('$5,750');
  await page.evaluate(() => registrarCobro('A', 0, 'PAGO'));
  await expect(page.locator('#tb-c')).toContainText('Sin acreditados');
  await page.evaluate(() => doReverso('A', 0));
  await expect(page.locator('#tb-c')).toContainText('$5,750');
  await page.evaluate(() => registrarCobro('A', 0, 'PAGO'));
  await editar(page, { 'f-pag': '0', 'f-ini': '2026-12-24' }, 'renovacion');
  await expect(page.locator('#tb-c')).toContainText('$5,750');
  expect(await page.evaluate(() => clientes[0].inicio)).toBe('2026-12-24');
});

test('P3. un préstamo nuevo solo ofrece 15 y 30 (en febrero, su último día) y guarda esa fecha', async ({ page }) => {
  await abrir(page, '2026-12-25');
  await page.evaluate(() => { clientes = []; historial = []; openNew(); });
  await expect(page.locator('#f-ini')).toBeHidden();
  const dias = page.locator('#f-ini-dia option');
  await expect(dias).toHaveText(['15', '30']);
  await expect(page.locator('#f-ini')).toHaveValue('2026-12-15');
  await expect(page.locator('#f-ini-hint')).toHaveText('Primer pago: 30 de diciembre de 2026');
  await page.selectOption('#f-producto', 'unico_30d');
  await expect(page.locator('#f-ini')).toHaveValue('2026-12-30');
  await expect(page.locator('#f-ini-hint')).toHaveText('Vence: 29 de enero de 2027');
  await page.selectOption('#f-ini-mes', '2027-02');
  await expect(dias).toHaveText(['15', '28']);
  await expect(page.locator('#f-ini')).toHaveValue('2027-02-28');
  await page.selectOption('#f-ini-mes', '2027-01');
  await page.selectOption('#f-ini-dia', '15');
  await page.selectOption('#f-producto', 'quincenal_fijo'); // ya la eligió: no se cambia sola
  await expect(page.locator('#f-ini')).toHaveValue('2027-01-15');
  await page.fill('#f-nom', 'NUEVO');
  await page.selectOption('#f-monto', '5000');
  await page.selectOption('#f-plazo', '6');
  await page.click('#btn-save-c');
  await expect(page.locator('#m-cliente')).not.toHaveClass(/open/);
  expect(await page.evaluate(() => [clientes[0].inicio, clientes[0].saldo])).toEqual(['2027-01-15', 6498]);
});

test('P4. editar un préstamo viejo no toca su fecha de inicio aunque no sea 15 ni 30', async ({ page }) => {
  await abrir(page, '2026-12-10');
  await page.evaluate(() => { clientes = [C('A', { inicio: '2026-11-07' })]; historial = []; openNew(); cm('m-cliente'); editC('A'); });
  await expect(page.locator('#f-ini')).toBeVisible();
  await expect(page.locator('#ini-nuevo')).toBeHidden();
  await page.fill('#f-notas', 'nota');
  await page.click('#btn-save-c');
  expect(await page.evaluate(() => [clientes[0].inicio, clientes[0].notas])).toEqual(['2026-11-07', 'nota']);
});

test('P5. todos los días de 3 años: propone 15/30 y el primer pago quincenal es el mismo de antes', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const malos = await page.evaluate(() => {
    const m = [];
    for (let i = 0; i < 1096; i++) {
      const hoy = new Date(2026, 0, 1 + i, 9), iso = fechaLocalISO(hoy);
      const q = inicioPropuesto('quincenal_fijo', hoy), u = inicioPropuesto('unico_30d', hoy);
      const valido = d => d.getDate() === 15 || d.getDate() === finQuincena(d.getFullYear(), d.getMonth());
      if (!valido(q) || !valido(u) || q > hoy || u < soloFecha(hoy)
        || fechaLocalISO(getQDueDate(fechaLocalISO(q), 0)) !== fechaLocalISO(getQDueDate(iso, 0))) m.push(iso);
    }
    return m;
  });
  expect(malos).toEqual([]);
});

/* ───────────── v20261227: cada cobro cuenta en la quincena en que vencía ───────────── */
test('Q1. quincena nueva: lo del 15 registrado después no ensucia la actual (con datos viejos)', async ({ page }) => {
  await abrir(page, '2026-12-25');
  const r = await page.evaluate(async () => {
    // A pagó a tiempo; B pagó la del 15 el día 18, sin `vence` guardado; C debe la del 15
    clientes = [C('A', { inicio: '2026-12-01', pagadas: 1 }), C('B', { inicio: '2026-12-01', pagadas: 1 }), C('C', { inicio: '2026-12-01' })];
    historial = [H('h2', 'B', 'PAGO', 0, '2026-12-18', '2026-12-31'), H('h1', 'A', 'PAGO', 0, '2026-12-14', '2026-12-15')];
    refresh();
    const sub = i => document.getElementById(i).textContent;
    const uno = { ...D(), reg: sub('s-cobrado-sub'), regPrev: sub('s-cobrado-prev-sub'), lista: sub('cl-prog') };
    await registrarCobro('A', 1, 'PAGO'); // la del 30
    await registrarCobro('C', 0, 'PAGO'); // el atraso del 15
    return { uno, dos: D(), lista: sub('cl-prog') };
  });
  // Esperado: las 3 cuotas del 30; el atraso de C va aparte y sin recargos
  expect(r.uno).toMatchObject({ qcobro: '$3,249', cobrado: '$0', ganancia: '$0', 'cobrado-prev': '$2,166', lista: '0 / 3 cobrados' });
  expect(r.uno['qcobro-mor']).toContain('$1,083 vencido de antes');
  expect(r.uno.reg).toBe('Registrado del 16 al 31/12: $1,083 · $1,083 de quincenas anteriores');
  expect(r.uno.regPrev).toBe('Registrado del 1 al 15/12: $1,083');
  expect(r.dos).toMatchObject({ qcobro: '$3,249', cobrado: '$1,083', 'cobrado-prev': '$3,249', 'qcobro-mor': '' });
  expect(r.lista).toBe('1 / 3 cobrados');
});

test('Q2. eliminar o renovar no mueve de quincena un pago viejo sin vencimiento guardado', async ({ page }) => {
  await abrir(page, '2026-12-25');
  const preparar = () => page.evaluate(() => { clientes = [C('A', { inicio: '2026-12-01', pagadas: 1 })];
    historial = [H('h1', 'A', 'PAGO', 0, '2026-12-18', '2026-12-15')]; });
  await preparar();
  expect(await page.evaluate(async () => { await delC('A'); return D(); })).toMatchObject({ cobrado: '$0', 'cobrado-prev': '$1,083' });
  await preparar();
  expect(await editar(page, { 'f-pag': '0', 'f-ini': '2026-12-15' }, 'renovacion')).toMatchObject({ cobrado: '$0', 'cobrado-prev': '$1,083' });
});
