# Decisiones Vigentes — Smart Dashboard

Registro único de las reglas que mandan **hoy**. Una fila por regla. Si una regla cambia, se reemplaza su fila (no se agrega otra) y se pone un aviso en las notas que digan la versión vieja.

Las fechas salen del historial de git; cuando no hay un commit claro, se indica "≤ 18-sep-2026" (fecha en que ya estaba registrada en CLAUDE.md).

## Datos y carga

| Regla | Fecha | Detalle en |
|---|---|---|
| Sin backend: los datos se leen directo de Google Sheets públicos vía CSV (`/gviz/tq?tqx=out:csv`). Los Sheets deben seguir públicos y sin cambiar el orden de columnas. | 21-abr-2026 | CLAUDE.md → Decisiones |
| Un documento de Google Sheets por mes, con 4 hojas fijas (Teh-Pue, Pue-Teh, Teh-Mex, Mex-Teh). Formatos `puebla` (22 col.) y `cdmx` (24 col.) parseados por índice fijo. | ≤ 18-sep-2026 | CLAUDE.md → Estructura; `js/data.js` |
| Un mes de `SHEETS_CONFIG` solo cuenta si tiene `id` y `month` (`YYYY-MM`). Los meses dados de alta como plantilla vacía se ignoran: no se descargan y salen deshabilitados en el selector. | 19-nov-2026 | PLAN.md; `isValidDocument()` en `js/data.js` |
| Al iniciar sesión se cargan solo los **últimos 6 meses** válidos que no estén en el futuro (`INITIAL_MONTHS_TO_LOAD = 6`). Reemplaza la carga del año completo en curso (v4.1.0). | 19-nov-2026 | PLAN.md; `js/app.js` |
| Elegir en el selector un mes fuera de lo cargado completa **todo lo que falte de ese año**; si es de un año anterior, se baja ese año completo. Nunca se descarga un mes suelto. | 19-nov-2026 | PLAN.md; `ensureYearLoaded()` en `js/app.js` |
| Las fechas escritas a mano en el panel de filtros también descargan: al pulsar "Aplicar", si el rango incluye meses no cargados, se completan sus años antes de filtrar. | 19-nov-2026 | PLAN.md; `getMissingYearsForRange()` en `js/app.js` |
| Lo que está en memoria se lleva por mes en `APP.loadedMonths` (`"YYYY-MM"`); no asumir que `APP.allData` cubre todo `SHEETS_CONFIG`. | 19-nov-2026 | PLAN.md |
| El botón "🔄 Actualizar" refresca solo los meses ya cargados en la sesión. | 19-nov-2026 | PLAN.md |
| La carga bajo demanda usa la ventana flotante centrada (`#year-load-toast`), no el splash de pantalla completa (ese es solo del login). Centrado con overlay flex, nunca con `left:50% + transform`. | 20-sep-2026 | CLAUDE.md → Estructura |
| El splash muestra frases de viaje según el porcentaje, nunca nombres técnicos de hojas. | ≤ 18-sep-2026 | CLAUDE.md → Errores y soluciones |

## Reportes y tabla

| Regla | Fecha | Detalle en |
|---|---|---|
| El reporte de Vouchers (PDF/Excel) incluye solo viajes con `voucher > 0` y lleva columna `#`; si no hay ninguno, avisa en vez de generar un archivo vacío. El reporte estándar exporta todo sin ese filtro. | 9-jul-2026 | CLAUDE.md → Errores y soluciones |
| La columna `#` de Detalle de Viajes es continua entre páginas y no se puede ordenar. | 20-sep-2026 | CLAUDE.md → Estructura |

## Usuarios y seguridad

| Regla | Fecha | Detalle en |
|---|---|---|
| Roles: `superadmin` (usuario oculto `admin`), `admin`, `user`, `subuser`. Usuarios en `localStorage` (`smart_users`), sesión de 15 min, auditoría de las últimas 500 acciones visible solo para superadmin. | ≤ 18-sep-2026 | CLAUDE.md → Estructura |
| Cambiar un valor por defecto de usuarios en el código no actualiza a los ya guardados: se necesita una migración al arrancar (patrón de `js/auth.js`). | ≤ 18-sep-2026 | CLAUDE.md → Errores y soluciones |

## Versión, diseño y código

| Regla | Fecha | Detalle en |
|---|---|---|
| La versión se cambia solo en `index.html` (`window.SMART_DASHBOARD_RELEASE`) y sirve de cache-busting para CSS y JS. Subirla en cada cambio de JS/CSS. | 4-may-2026 | CLAUDE.md → Decisiones |
| CSS en un solo archivo (`css/styles.css`), sin preprocesador, salvo que se pida modularizar. | ≤ 18-sep-2026 | CLAUDE.md → Decisiones |
| Todo cambio de interfaz debe verse bien en celular, tablet y escritorio. | 26-may-2026 | CLAUDE.md → Decisiones |
| Paleta de marca (`--brand-blue #0F3B6D`, `--brand-green #2F855A`, `--brand-gold #D69E2E`) y tipografías Manrope / Fraunces / JetBrains Mono. | 26-may-2026 | CLAUDE.md → Estructura |
| Los modales de exportación PDF/Excel van siempre por encima de todo (z-index 20001). | ≤ 18-sep-2026 | CLAUDE.md → Estructura |
