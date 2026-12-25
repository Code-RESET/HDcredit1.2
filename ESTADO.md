# Estado de HD Crédit — notas para continuar

Este archivo existe para que cualquier sesión nueva de Claude (o cualquier
persona) pueda retomar el trabajo sin tener que re-explicar todo desde cero.
**Si estás empezando una sesión nueva: lee este archivo primero, desde la
última versión de `main`.**

Última actualización: 2026-12-25 (cobros por quincena de vencimiento, versión 20261227).

## Qué es esto

PWA de archivo único (`index.html` + `js/*.js`) para control de pagos
quincenales de un negocio de préstamos ("HD Crédit"). Sincroniza con
Firebase/Firestore o funciona solo local. Sin build, sin framework.

## Qué se resolvió ya (no hace falta volver a tocarlo)

- Reglas de Firestore cerradas: solo correo/contraseña + lista de UID
  autorizados, versionadas en `firestore.rules`.
- Login real con correo y contraseña, con verificación de acceso contra el
  servidor antes de mostrar cualquier dato.
- Restaurar un respaldo JSON ya sí sube los cambios a la nube (antes se
  quedaba solo en el teléfono y se revertía solo).
- Cola de cobros offline con transacciones idempotentes + panel de "cobros
  por revisar" para posibles choques entre teléfonos.
- 161 pruebas automatizadas (Playwright) cubriendo login, cola de cobros,
  cuentas del Panel, rescate de datos y versionado (`npm test` — ver README para el detalle de
  cómo correrlas en un sandbox sin acceso a `cdn.playwright.dev`, hay que
  apuntar `executablePath` al Chromium ya instalado).
- `js/ui.js` (`initPago`): el cobro del préstamo a 30 días ya no se
  etiqueta con la quincena que esté seleccionada en el Checklist — se
  etiqueta con la quincena real del día en que se cobra.
- Animación "¡Préstamo Terminado!" al liquidar un acreditado (se dispara
  una sola vez, justo al llegar a $0 por un cobro real).
- "Cobro Esperado" ya no cuenta un préstamo a 30 días como si venciera
  cada quincena — solo cuenta si su vencimiento real cae dentro de la
  quincena actual (`rangoQuincenaActual()` en `js/negocio.js`). El total
  ahora también muestra aparte cuánto de ese monto es de clientes ya
  marcados ATRASADO (sub-texto bajo la tarjeta), sin excluirlos del total.
- Nueva tarjeta "Cobrado Quincena Pasada" en el dashboard, para comparar a
  simple vista contra la quincena inmediatamente anterior.
- Nueva tarjeta "Ganancia Quincena" (versión 20261205): solo el interés
  de lo cobrado en la quincena actual, sin el capital que regresa.
  Quincenal: pago − monto/plazo; 30 Días: pago − monto. Cálculo en
  `gananciaQuincena()` de `js/negocio.js`. No incluye recargos (pendiente 1)
  y no descuenta préstamos perdidos (pendiente 2).

- **Cuentas del Panel (versión 20261224).** Reglas que valen ahora:
  - Cobrado, Ganancia y la gráfica salen de `pagosVigentes()` (`js/negocio.js`):
    pagos no revertidos. Desde la 20261227 cuentan en la quincena en que
    **vencía la cuota** (ver abajo), no por fecha de registro.
  - Un REVERSO anula a su PAGO en la quincena original.
  - Cada PAGO nuevo guarda `capital` y `vence`. En los viejos, el capital se
    deduce del préstamo (o del "antes" del primer AJUSTE posterior).
  - Eliminar un acreditado conserva su historial de cobros.
  - Cobro Esperado (`cobroEsperado()`): cuotas sin pagar que vencen a más
    tardar al cierre de la quincena (atrasos incluidos) + las ya cobradas en
    ella. El Reporte de Cartera usa el mismo cálculo.
  - Atrasos y recargos van por cuota (`cuotasVencidas()`), sin suponer que se
    pagó en orden.
- **Revisión general (versión 20261225).** Reglas nuevas:
  - Al cambiar monto, plazo o quincenas pagadas se pregunta qué fue
    (`preguntarAjuste()`): renovación, dinero recibido, error o corrección. El
    AJUSTE guarda `renovacion`; una renovación pone `prestamoTs` al acreditado.
  - Un REVERSO guarda en `anula` el id del pago que anula.
  - Los cobros en cola guardan una foto del préstamo; si otro teléfono lo
    renovó, van a "Cobros por revisar", donde se pueden contar en Cobrado.
  - No se elimina a un acreditado con cobros en cola o por revisar.
  - Restaurar un respaldo anterior anula con REVERSO los cobros posteriores
    cuya cuota queda sin pagar.
  - `renderC()` y `renderH()` siempre aplican la búsqueda y los filtros.
  - `sw.js`: tras 4 s sin respuesta usa la copia guardada.
- **Ocultar pagados y fechas 15/30 (versión 20261226).**
  - Los acreditados con saldo $0 no salen por defecto en Acreditados ni en la
    lista de Reportes. No se borra nada: se ven con "Ver pagados" o el filtro
    "Ya pagados". Totales, historial, CSV, Excel y respaldo los siguen incluyendo.
  - En Control de Cobros, quien liquida sigue visible esa quincena (para poder
    revertir).
  - Acreditado nuevo: la fecha de inicio solo puede ser 15 o 30 (último día en
    febrero), de 12 meses atrás a 2 adelante. Propuesta: `inicioPropuesto()` en
    `js/negocio.js`. Al editar o renovar se conserva el calendario libre.

- **Cobros por quincena de vencimiento (versión 20261227, decisión de Angel).**
  - Cada pago cuenta en la quincena en que vencía su cuota (`qCobro`, ver
    `quincenaDeCuota()`), aunque se registre después. El Checklist usa lo mismo.
  - Cobro Esperado suma solo las cuotas de la quincena. Los atrasos salen
    aparte, sin sumarse. Ningún total del Panel lleva recargos.
  - "Registrado del 16 al 31/12" (`registradoEnQuincena()`) suma por fecha de
    registro: es la cifra para comparar con el banco.

## Qué falta (pendientes abiertos)

1. **Recargos por atraso cobrados en efectivo no se cuentan en ningún
   total.** Hoy solo se muestran como referencia en Reporte Personal /
   Morosos; si se cobran, ese dinero no se suma a "Cobrado" ni a ningún
   reporte. *(no iniciado)*
2. **No existe forma de marcar un préstamo como "dado por perdido /
   cancelado".** Mientras un acreditado no pague, su deuda sigue sumando
   para siempre en "Saldo Pendiente" (y, aunque ahora se ve por separado,
   también en "Cobro Esperado"). Es la causa de que esos números se alejen
   cada vez más de lo que realmente entra al banco — ver "Cobro Esperado"
   arriba para el paliativo que sí se aplicó (mostrar el monto de morosos
   aparte); esto sigue siendo la solución de fondo. *(no iniciado)*
3. **Las reglas de Firestore están en el repo pero no se publican solas.**
   No hay `firebase.json`/`.firebaserc` ni paso de despliegue — depende de
   copiar y pegar a mano en la consola de Firebase. Riesgo: que el repo y
   lo publicado en el proyecto real queden desincronizados sin que nadie
   lo note. *(no iniciado)*
4. **No hay CI.** Las 161 pruebas existen pero nadie las corre
   automáticamente en cada cambio. *(no iniciado)*
5. **La app sigue siendo solo control de cobros, no contabilidad.** No
   registra gastos, retiros ni efectivo en caja — por diseño, no es un
   bug, pero conviene no esperar que esos números cuadren con el banco al
   centavo. *(decisión de alcance, no un pendiente técnico)*

## Cómo abrir una sesión nueva para seguir trabajando aquí

- Pide explícitamente que la sesión parta de **la última versión de
  `main`** antes de tocar código. No reutilices una sesión muy vieja para
  una tarea nueva de código sin confirmar esto primero.
- Si algo en la app no cuadra con lo que esperabas, dilo así de simple —
  no asumas que es un bug de captura: varias veces la causa real fue que
  la app nunca calculó lo que se estaba comparando (ver el punto 2 de
  arriba, por ejemplo).
- Cuando algo quede terminado y probado, fusiónalo a `main` pronto — no lo
  dejes flotando en una rama suelta por semanas.

### Por qué existe esta sección (nota histórica)

En una sesión anterior, la rama de trabajo se había quedado congelada en
un punto viejo del repo mientras el desarrollo real seguía en `main` (con
cambios grandes: login, reglas de Firestore, cola de cobros). Esa sesión
analizó y corrigió código viejo sin darse cuenta, hasta que se comparó
manualmente contra `main`. Este archivo y la recomendación de arriba
existen para que no se repita.

## Dónde está cada cosa (mapa rápido)

| Archivo | Qué hace |
|---|---|
| `index.html` | Marcado, estilos, vistas. Carga los módulos de `js/` al final. |
| `js/datos.js` | Tablas de factores (TF/TF30), estado global, `reportarError`. |
| `js/sesion.js` | Login correo/contraseña, modo prueba, cierre de sesión seguro. |
| `js/sync.js` | Conexión a Firestore, sincronización en vivo, paginación de historial. |
| `js/negocio.js` | Cálculo de quincenas/atrasos, CRUD de acreditados, cola de cobros. |
| `js/ui.js` | Render de todas las vistas (dashboard, checklist, tabla, reportes). |
| `js/export.js` | CSV, Excel, respaldo/restauración JSON. |
| `js/rescate.js` | Comparación local↔nube tras un cambio de sesión/versión. |
| `js/app.js` | Morosos, helpers de modal/toast, versión de la app, arranque. |
| `js/config-real.js` | Config real de Firebase (committeada; la protección real son las reglas, no este archivo). |
| `firestore.rules` | Quién puede leer/escribir — fuente de verdad, pero se publica a mano. |
| `tests/` | 161 pruebas Playwright (smoke, login, cobros seguros, cuentas). |
