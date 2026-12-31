# FerrePOS

Punto de venta e inventario para ferretería. Abre al instante sin internet: el catálogo, el carrito y las ventas viven en el dispositivo (IndexedDB). Está pensado para publicarse en Cloudflare Pages y, cuando quieras, sincronizar con Supabase.

## Qué incluye esta fase

- Dashboard ejecutivo con filtros de periodo, cliente y empleado, tarjetas de ventas, compras, ganancia, devoluciones y clientes nuevos, y gráficos de movimiento y productos más vendidos.
- Menú por secciones. En Configuración → Comandos y Macros Rápidos se configuran los atajos de teclado (F1 Nueva venta, F2 Buscar producto, F4 Descuento, F8 Calculadora, F9 Carrito en espera, F12 Cobrar rápido) y las macros de un clic del Punto de Venta.
- Caja y turnos: fondo inicial, ventas por método, abonos, deudas, puntos, entradas, salidas, tickets y efectivo esperado. Al cerrar se retira todo o se deja un fondo para el siguiente turno.
- Interfaz a pantalla completa y Mi cuenta en la esquina superior derecha, con foto de perfil, nombre, PIN y tema claro, oscuro o automático.
- Caja rápida a pantalla completa: carritos en espera, calculadora flotante, alta rápida de cliente y envío a domicilio con flete.
- Historial de ventas de 10 en 10, cierre de caja con doble confirmación y alerta de faltante de relevo.
- Caja rápida: búsqueda por código o nombre, cantidad exacta al usar precio de mayor, canje parcial de puntos, descuentos, vuelto, métodos de pago y ventas anteriores con devolución.
- Inventario: código de barras opcional con código interno, categorías editables, unidad de medida y venta por caja o unidad suelta. La lista se ordena por nombre (A-Z / Z-A), stock o inversión, y el botón Escanear código lee códigos de barras con la cámara.
- Categorías con imagen y sugerencia automática según el nombre del producto.
- Combos y promociones por porcentaje o precio especial, con ventas, ingresos y ganancia de cada promoción.
- Almacenes y sucursales: existencias por almacén y traslados entre ellos. Se pueden desactivar desde Configuración.
- Compras y proveedores: compras de contado o a crédito con método de pago (Efectivo/Caja, Tarjeta, Transferencia o Banco), pago mixto con varias formas de pago y abono inicial en compras a crédito, abonos con método de pago, comprobante PDF e impresión. Los abonos y gastos pagados con Caja se descuentan del turno abierto.
- Reportes de ventas, ganancias, compras, gastos e inventario, con filtro de fechas y exportación a Excel (.xlsx) y PDF.
- Usuarios con PIN y permisos por sección, incluido ocultar ganancias, compras, gastos o edición de precios.
- Socios: panel ejecutivo con márgenes, gráficas comparativas, control de capital para mercadería y reparto automático de utilidades, y estado de cuenta individual con aportes, retiros de utilidades, historial y proyección de ganancias. Solo el administrador ve este panel.
- Mi cuenta y Usuarios: foto, teléfono, dirección, correo para notificaciones, cambio de PIN o contraseña y rol activo por sesión.
- Usuarios: subroles, subpermisos desplegables con el interruptor Personalizar subpermisos de este usuario, cuenta propia para cambiar nombre y PIN, y restablecimiento de PIN por el administrador.
- Configuración por secciones, doble moneda, vista previa de ticket y módulos activables.
- Clientes, crédito a plazos semanal, quincenal o mensual con o sin interés, puntos de lealtad y cotizaciones por unidad o mayoreo, con ticket térmico, PDF, WhatsApp, enlace y conversión a venta.
- Configuración del negocio: logotipo, RUC/NIT/RFC, moneda, impuesto incluido o adicional, pie del ticket y paleta de color.
- Ticket térmico de 80 mm y 58 mm, con código de barras generado en pantalla.
- Permisos en árbol por submódulo y gráfica de participación, capital y ganancia de socios.
- Ticket térmico con datos activables y asistente de impresora USB, serie, Bluetooth o navegador.
- Diseño de PDF en vivo, desde Administración, para ventas, cotizaciones y compras, con cinco plantillas (Moderno, Clásico, Minimalista, Ejecutivo y Tarjetas), colores, tipografía y márgenes.
- Apariencia con paletas claras y oscuras y modo automático día/noche.
- Impuestos activables, con la opción de cobrarlos solo a clientes con RUC/NIT/RFC.
- Respaldo y Sincronización en Administración: inicio de sesión de Supabase Auth para conectar o desconectar la nube, respaldo silencioso en segundo plano tras ventas, compras y productos, subida a Supabase por intervalo o cuando la caja está inactiva, puntos de restauración y aviso antes de cerrar.
- Módulos de devoluciones y garantías, entrega de material por partes y conversión de cotizaciones a venta.
- Punto de venta con tarjetas compactas, barra de categorías, promociones resaltadas y seis estilos de carrito: lateral clásico, pantalla dividida ancha, vista rápida con teclado numérico, Mostrador Ferretero, Pantalla Táctil Grande y Modo Teclado Rápido. Las herramientas avanzadas (calculadora, carritos en espera, envíos y más vendidos) se activan en Configuración.
- Crédito / Fiado solo en Administración: límite de crédito global, plazos, interés opcional y roles que pueden vender fiado. En el Punto de Venta se muestra el límite disponible y se puede cobrar crédito total o pago inicial más resto fiado.
- Campana de notificaciones animada para stock bajo, relevos de caja y avisos importantes.
- Ventas del mes en curso al abrir el historial, con exportación a PDF según los filtros activos, y cotizaciones con varios productos, unidad por línea, aviso de mayoreo, entrega y desglose del impuesto en el PDF.
- Apertura de caja con el fondo del cierre anterior y doble confirmación.
- Excel (.xlsx) para importar y exportar inventario, con plantilla de instrucciones y códigos en formato texto. Ventas, Compras, Clientes y Reportes también exportan a Excel.
- Productos con precio de venta sugerido según el costo, peso unitario en la unidad de peso del sistema (libras o kilogramos, elegida en Configuración > Negocio / Unidades) y margen en vivo al crear combos.
- Unidades de Medida configurables con factor de equivalencia.
- Fletes y Entregas: zonas con tarifa, vehículos con capacidad de carga y cálculo automático de peso, viajes y costo de flete en el Punto de Venta y Cotizaciones.
- Resumen con exportación a PDF ejecutivo.
- Cotizaciones con nota comercial editable y ocultable desde Configuración → Cotizaciones.
- Devoluciones con inspección obligatoria, destino a stock o merma y reembolso en efectivo de la caja abierta, tarjeta, transferencia o saldo a favor en puntos o crédito.
- PWA instalable en Windows y Android. Cuando hay una versión nueva, la barra superior muestra “Nueva versión disponible” y el cajero decide cuándo recargar con “Actualizar ahora”.

La primera vez aparece la pantalla de bienvenida con Iniciar Sesión y Crear Cuenta de Administrador. El administrador crea empleados con correo, usuario, contraseña temporal y PIN. El empleado entra con correo o usuario, contraseña y PIN; si la clave es temporal, debe crear su contraseña personal antes de operar. Después, en ese dispositivo, puede entrar con el PIN. En Mi cuenta → Seguridad se puede pedir el PIN a los 5 o 15 minutos de inactividad; el carrito se conserva. El administrador principal no se edita ni se borra desde Usuarios. Un negocio nuevo empieza vacío, sin usuarios ni ventas de ejemplo.

## Permisos, tallas, pago contra entrega y folios

- **Permisos por acción:** en Usuarios cada módulo tiene casillas para sus acciones. Ventas, Caja, Compras, Clientes, Reportes y Administración se dividen en Ver, Crear, Editar, Eliminar, Abonar y Exportar.
- **Tallas:** en Unidades de Medida se administran grupos de tallas y en Inventario se asigna una talla a cada producto. Se activan o desactivan en Configuración > Módulos.
- **Pago Contra Entrega:** al activarlo en Configuración > Módulos aparece en el Punto de Venta, Cotizaciones y los encargos de clientes en Compras. El cobro de una venta se registra desde el Historial de ventas y se suma al turno abierto. Los tickets y PDF muestran un recuadro con el monto a cobrar, Ventas resalta los pedidos pendientes de cobro o entrega y Resumen muestra el total pendiente.
- **Folios:** el Administrador cambia la palabra, el prefijo y el número inicial en Configuración > Ticket / Caja. El número inicial aplica desde la próxima venta.
- **Versión:** el menú lateral muestra el contador de `src/version.json`. Cada commit con cambios de código lo aumenta en 1 mediante el hook que instala `npm install`. También puedes usar `npm run version:bump`.

## Nómina y descansos

- **Nómina:** en Administración se configuran salario, frecuencia y día de pago, vacaciones y bonos por ventas u horas extra. Cada pago queda en el historial con ticket térmico y PDF ejecutivo. Se activa en Configuración > Módulos y se concede con el permiso Nómina.
- **Día de pago:** la campana avisa de los pagos pendientes y prepara un resumen para enviarlo por correo al administrador.
- **Empleados externos:** en Nómina también se registran trabajadores sin usuario del sistema, con nombre, cargo, teléfono y salario.
- **Utilidad neta real:** ventas sin impuestos − costo de productos − gastos operativos − nóminas pagadas. Socios, Nómina y Resumen muestran el desglose y el cierre de cada mes.
- **Socios:** cada socio puede retirar su utilidad o reinvertirla en su capital para aumentar sus acciones. Resumen muestra nóminas, retiros y capital reinvertido.
- **Mi cuenta:** incluye Mis Nóminas y Pagos y un calendario para solicitar descansos o permisos, que el administrador aprueba o rechaza desde las notificaciones.

## Correo y reinicio para producción

- **Correo y Notificaciones:** en Configuración se conecta EmailJS o un servidor SMTP. FerrePOS manda automáticamente los comprobantes de nómina a los empleados con correo y los avisos de día de pago y alertas críticas al administrador.
- **Limpieza Total / Reiniciar Sistema para Producción:** en Administración > Respaldo y Sincronización borra los datos de prueba tras tres pasos de verificación. Conserva la configuración del negocio y el administrador principal, y reinicia los folios. Otros usuarios necesitan el permiso «Permitir vaciar/reiniciar datos del sistema», que solo concede el administrador principal.

- **Publicidad y Campañas:** en Administración o desde Clientes se diseñan promociones con logo, imagen y cupón, y se envían por correo a todos los clientes o a los seleccionados. El Punto de Venta valida el cupón según sus fechas de vigencia.
- **Impresión por movimiento:** en Configuración > Ticket y Documentos cada operación puede imprimir automáticamente, preguntar o no imprimir. Con «Preguntar antes de imprimir», al terminar una venta, un abono, una compra, una entrada o salida de caja o un cierre de turno aparece el comprobante con Imprimir Ticket, Descargar PDF, Enviar PDF, Enviar Ticket y Solo guardar / Cerrar. Si el movimiento fue en efectivo, el cajón se abre aunque no se imprima.
- **Cajón de dinero:** en Configuración > Ticket / Caja se activa la apertura automática al cobrar en efectivo. El botón Abrir Cajón (F10) del Punto de Venta y de Caja requiere el permiso «Abrir cajón de dinero». Ambos usan el pulso ESC/POS a través de una impresora conectada por USB, serie o Bluetooth.

## Cómo ejecutarlo

```bash
npm install
npm run dev
```

La app queda en `http://127.0.0.1:4177`.

Para una vista de producción:

```bash
npm run build
npm run preview
```

## Aplicación de escritorio para Windows

La versión web y PWA no cambia: Cloudflare Pages sigue usando `npm run build` y la carpeta `dist`.

Para abrir FerrePOS en Electron durante el desarrollo:

```bash
npm run electron:dev
```

Para generar el instalador `.exe` (NSIS) en la carpeta `release/`:

```bash
npm run electron:build
```

La app de escritorio abre maximizada, guarda los datos en IndexedDB del equipo y, cuando el Punto de Venta pide imprimir, envía el ticket a la impresora térmica sin el cuadro de diálogo. Al abrir, y cada 15 minutos, `electron-updater` revisa los Releases de GitHub `serwayrcoc6-pixel/Ferrepos`. Si hay una versión nueva muestra el aviso “Nueva versión disponible” con el botón “Descargar e instalar actualización”. La actualización reemplaza el programa y conserva los datos locales.

Un push a `main` que cambie la versión de `package.json` o `src/version.json` ejecuta `.github/workflows/release.yml`: compila el instalador con `npm run electron:build` y publica el `.exe`, el `.blockmap` y `latest.yml` en un Release. En el repositorio hay que definir los secretos `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.

## Modo sin internet

Dexie.js guarda productos, ventas, devoluciones, usuarios, socios, clientes, cotizaciones y la cola de sincronización en IndexedDB. La primera vez se carga un catálogo de ejemplo de ferretería para que puedas cobrar de inmediato.

## Supabase (opcional)

1. Crea un proyecto en Supabase.
2. Ejecuta `supabase/schema.sql` en el SQL Editor.
3. Copia `.env.example` a `.env` y completa:

```bash
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Sin esas variables, FerrePOS sigue operando en modo local. En Administración → Respaldo y Sincronización, y al pulsar **Sincronizar** sin sesión de nube, aparece el formulario para conectar con correo y contraseña de Supabase Auth. El botón **Sincronizar** solo envía la cola cuando hay conexión, credenciales y una sesión autenticada de Supabase. Los PIN de los usuarios no se suben: el acceso sigue comprobándose en el dispositivo.

Las políticas del SQL niegan el acceso anónimo. Además, cada cuenta de Supabase solo sincroniza si su identificador está en `sync_members`. El dueño del proyecto agrega ese usuario con `insert into public.sync_members (user_id) values ('UUID-DEL-USUARIO');`.

## Cloudflare Pages

- Framework: Vite
- Comando de build: `npm run build`
- Directorio de salida: `dist`
- Variables de entorno: las mismas `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`, si vas a sincronizar.

`public/_redirects` deja las rutas de la SPA funcionando al recargar.

Al publicar una versión nueva, FerrePOS no recarga la página sola. El aviso aparece en la barra superior para no interrumpir un cobro.

EmailJS es el proveedor principal y envía los correos directamente desde el navegador. En la plantilla de EmailJS usa `{{to_email}}` en el campo To Email, `{{subject}}` en el asunto y `{{message}}` en el contenido. Con EmailJS los comprobantes y las campañas se envían como texto.

Los proveedores SMTP usan la función `functions/api/mail.js`, que Cloudflare Pages publica junto con la app. `npm run dev` y `npm run preview` incluyen el mismo servicio, y `api/mail.js` lo ofrece en Vercel. Se aceptan los proveedores SMTP más comunes en los puertos 465, 587 y 2525. Para otro servidor, agrega su host en la variable `SMTP_ALLOWED_HOSTS` del alojamiento. `MAIL_CHALLENGE_SECRET` es opcional y firma los códigos de verificación.

## Fotos

Al agregar o editar un producto, la imagen se comprime en el navegador a WebP, máximo 400×400 px y menos de 40 KB.
