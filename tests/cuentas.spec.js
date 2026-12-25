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
    clientes = [C('A', { inicio: '2026-11-05', pagadas: 1 }), C('B', { inicio: '2026-12-01' })];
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
    clientes = [C('A', { inicio: '2026-11-05', pagadas: 1 })];
    historial = [H('h3', 'A', 'PAGO', 0, '2026-12-03', '2026-12-15'), H('h2', 'A', 'REVERSO', 0, '2026-12-02', '2026-12-15'), H('h1', 'A', 'PAGO', 0, '2026-11-20', '2026-11-30')];
    return D();
  });
  expect(r).toMatchObject({ cobrado: '$1,083', 'cobrado-prev': '$0' });
});

test('2. el cobro cuenta en la quincena en que se registra, no en la seleccionada', async ({ page }) => {
  await abrir(page, '2026-12-10');
  const r = await page.evaluate(async () => {
    clientes = [C('A', { inicio: '2026-11-05' })]; historial = [];
    document.getElementById('qsel').value = '2026-11-30'; renderCL();
    const aviso = !document.getElementById('cl-aviso').hidden;
    await registrarCobro('A', 0, 'PAGO');
    return { aviso, d: D() };
  });
  expect(r.aviso).toBe(true);
  expect(r.d).toMatchObject({ cobrado: '$1,083', 'cobrado-prev': '$0', ganancia: '$250' });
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
    clientes = [C('A', { inicio: '2026-11-20', pagadas: 1 })];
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
      await saveC();
      const tras = D();
      // El pago del préstamo anterior no se puede anular desde el nuevo
      return { tras, orig: pagoVigenteDe('A', 0) };
    }, viejo);
    expect(r.tras).toMatchObject({ cobrado: '$1,083', ganancia: '$250', saldo: '$13,056' });
    expect(r.orig).toBeNull();
  });
}

for (const acepta of [true, false]) {
  test(`4b. subir quincenas pagadas a mano: ${acepta ? 'aceptar suma' : 'cancelar no suma'} a Cobrado; bajarlas lo resta`, async ({ page }) => {
    await abrir(page, '2026-12-10');
    page.on('dialog', d => acepta ? d.accept() : d.dismiss());
    const r = await page.evaluate(async () => {
      clientes = [C('A', { inicio: '2026-11-05' })]; historial = [];
      const pon = async n => { editC('A'); document.getElementById('f-pag').value = n; await saveC(); return D(); };
      return { sube: await pon('2'), baja: await pon('1') };
    });
    expect(r.sube).toMatchObject({ cobrado: acepta ? '$2,166' : '$0', saldo: '$4,332' });
    expect(r.baja).toMatchObject({ cobrado: acepta ? '$1,083' : '$0', saldo: '$5,415' });
  });
}

test('5. Cobro Esperado sigue los vencimientos reales', async ({ page }) => {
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
    clientes = [C('L', { inicio: '2026-09-20', pagadas: 5 })]; historial = [];
    const antes = D().qcobro; await registrarCobro('L', 5, 'PAGO'); const d = D();
    return { ...o, ultimo: [antes, d.qcobro, d.cobrado] };
  });
  expect(r.nuevo).toEqual(['$0', '']);
  expect(r.adelantado).toEqual(['$0', '']);
  expect(r.atrasado[0]).toBe('$4,332'); // vencen 15 nov, 30 nov, 15 dic y 30 dic
  expect(r.atrasado[1]).toContain('$3,249');
  expect(r.vence31).toEqual(['$5,750', '']);
  expect(r.vencido30[0]).toBe('$5,750');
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
  await page.evaluate(() => { clientes = [C('A', { inicio: '2026-09-20', pagadas: 4 })]; historial = []; renderCL(); });
  const cobrar = async sel => { await page.locator(sel).click(); await page.locator(sel).click({ force: true }); await page.waitForTimeout(300); };
  await cobrar('#cl-items [data-pago="A_4"]');
  await expect(page.locator('#cl-prog')).toHaveText('1 / 1 cobrados');
  await cobrar('#cl-items [data-pago="A_5"]');
  await expect(page.locator('#cl-prog')).toHaveText('1 / 1 cobrados');
  await expect(page.locator('#cl-items')).toContainText('Liquidado esta quincena');
  expect((await page.evaluate(() => D())).cobrado).toBe('$2,166');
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
