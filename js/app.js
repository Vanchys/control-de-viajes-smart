/* Smart Dashboard - App Principal (Mobile First) */
/* global loadAllData, loadDocumentData, getDocumentsByYear, getValidDocuments, getRecentDocuments, formatMoney, formatDateStr, ROUTE_LABELS, SHEETS_CONFIG */

const APP = {
  allData: [],
  filteredData: [],
  currentPage: 1,
  pageSize: 50,
  sortCol: "fecha",
  sortAsc: false,
  searchTerm: "",
  loadedMonths: new Set(), // Meses "YYYY-MM" ya descargados en esta sesión, para no re-pedirlos
  auditCtx: {
    routeAction: "custom",   // custom | all | none
    unitAction: "custom",    // custom | all | none
    driverAction: "custom",  // custom | all | none
    lastMonthPick: null      // { year, monthIndex, monthName }
  }
};

// Cantidad de meses recientes que se descargan al iniciar sesión.
// Los meses más antiguos se descargan bajo demanda desde el selector de meses.
const INITIAL_MONTHS_TO_LOAD = 6;

/**
 * Descarga los documentos (meses) indicados que aún no estén en memoria
 * y los agrega a APP.allData. Reporta progreso combinado vía onStatus.
 */
async function ensureDocumentsLoaded(documents, onStatus) {
  // Solo descargar los meses que falten; los ya cargados se saltan
  const docs = documents.filter((doc) => !APP.loadedMonths.has(doc.month));
  if (docs.length === 0) return;

  const totalSheets = docs.reduce((sum, doc) => sum + doc.sheets.length, 0);
  let loadedSheets = 0;

  for (const doc of docs) {
    const records = await loadDocumentData(doc, (progress) => {
      if (onStatus) {
        const current = loadedSheets + progress.current;
        onStatus({
          message: progress.message,
          percent: Math.round((current / totalSheets) * 100),
          current,
          total: totalSheets
        });
      }
    });
    APP.allData.push(...records);
    loadedSheets += doc.sheets.length;
    APP.loadedMonths.add(doc.month);
  }
}

/**
 * Completa en memoria todos los meses configurados de un año.
 * Si parte del año ya venía en la ventana inicial, solo descarga los que falten.
 */
async function ensureYearLoaded(year, onStatus) {
  await ensureDocumentsLoaded(getDocumentsByYear(year), onStatus);
}

/**
 * Devuelve los años (ordenados) que tienen algún mes configurado dentro del rango
 * de fechas [dateFrom, dateTo] ("YYYY-MM-DD") que todavía no está en memoria.
 * Si falta alguna de las dos fechas devuelve [] (sin rango completo no se filtra nada).
 */
function getMissingYearsForRange(dateFrom, dateTo) {
  if (!dateFrom || !dateTo) return [];

  // Comparar por mes "YYYY-MM"; tolera que el usuario invierta las fechas
  let fromKey = dateFrom.slice(0, 7);
  let toKey = dateTo.slice(0, 7);
  if (fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];

  const years = new Set();
  getValidDocuments().forEach((doc) => {
    const inRange = doc.month >= fromKey && doc.month <= toKey;
    if (inRange && !APP.loadedMonths.has(doc.month)) {
      years.add(parseInt(doc.month.slice(0, 4), 10));
    }
  });
  return [...years].sort((a, b) => a - b);
}

/**
 * Completa uno o varios años mostrando el aviso flotante (no el splash del login).
 * Al terminar actualiza las listas de unidades/conductores con lo recién descargado.
 * @returns {Promise<boolean>} true si terminó bien, false si hubo error (ya avisado al usuario)
 */
async function loadYearsWithToast(years) {
  const label = years.join(", ");
  showYearLoadToast(`Cargando ${label}...`);

  try {
    for (const year of years) {
      await ensureYearLoaded(year, (progress) => {
        showYearLoadToast(`Cargando ${year}... ${progress.percent}%`);
      });
    }
    hideYearLoadToast();
    refreshUnitsAndDrivers(); // Los años nuevos pueden traer unidades/conductores no vistos aún
    return true;
  } catch (err) {
    console.error(`Error cargando ${label}:`, err);
    hideYearLoadToast();
    showAlert("❌ No se pudieron cargar esas fechas. Verifica tu conexión e intenta de nuevo.");
    return false;
  }
}

// Duración mínima del splash para evitar parpadeo en redes muy rápidas
const SPLASH_MIN_MS = 800;

// --- Helpers del Splash Screen ---

/**
 * Retorna una frase de viaje genérica y descriptiva según el progreso real (0-100%).
 * Evita mostrar nombres técnicos de hojas de cálculo al usuario.
 * @param {number} percent - Porcentaje de progreso real (0 a 100)
 * @returns {string} Frase temática del viaje
 */
function getTravelMessage(percent) {
  if (percent === 0) return "Preparando el viaje...";
  if (percent < 15) return "Encendiendo motores...";
  if (percent < 30) return "Cargando equipaje y pasajeros...";
  if (percent < 45) return "Saliendo de la base de operaciones...";
  if (percent < 60) return "Cruzando caseta de cobro...";
  if (percent < 75) return "Avanzando por la autopista...";
  if (percent < 90) return "Ingresando a la terminal de destino...";
  if (percent < 100) return "Estacionando la unidad...";
  return "✓ Todo listo"; // Mensaje final de éxito al llegar al 100%
}

/**
 * Actualiza la barra de progreso de la carretera y la posición de la camioneta
 */
function updateSplashProgress({ message, percent, current, total }) {
  const bar = document.getElementById("splash-bar");
  const van = document.getElementById("splash-van");
  const pctEl = document.getElementById("splash-percent");
  const statusEl = document.getElementById("splash-status");

  // El porcentaje numérico y el ancho de la carretera se actualizan
  const safePercent = percent || 0;
  if (bar) bar.style.width = safePercent + "%";
  if (van) van.style.left = safePercent + "%";
  if (pctEl) pctEl.textContent = safePercent + "%";
  
  // Mostrar frase temática en lugar de los detalles técnicos del sheet
  if (statusEl) {
    statusEl.textContent = getTravelMessage(safePercent);
  }
}

/**
 * Muestra el panel de error en el splash con un mensaje de fallo real
 */
function showSplashError(errorMsg) {
  const errorPanel = document.getElementById("splash-error");
  const errorMsgEl = document.getElementById("splash-error-msg");
  const statusEl = document.getElementById("splash-status");

  // El título principal (#splash-message) se mantiene como "Viajando..."
  if (statusEl) statusEl.textContent = "El viaje se ha interrumpido.";
  if (errorMsgEl) errorMsgEl.textContent = errorMsg || "Error de conexión. Verifica tu red.";
  if (errorPanel) errorPanel.classList.remove("hidden");
}

/**
 * Oculta el panel de error y reinicia el estado visual del splash
 */
function resetSplashUI() {
  const errorPanel = document.getElementById("splash-error");
  const msgEl = document.getElementById("splash-message");
  const statusEl = document.getElementById("splash-status");

  if (errorPanel) errorPanel.classList.add("hidden");
  if (msgEl) msgEl.textContent = "Viajando...";
  if (statusEl) statusEl.textContent = "";
  updateSplashProgress({ message: "", percent: 0 });
}

/**
 * Muestra el toast flotante de carga de un año bajo demanda (no tapa el dashboard,
 * a diferencia del splash de pantalla completa que solo se usa en el login).
 */
function showYearLoadToast(text) {
  const toast = document.getElementById("year-load-toast");
  const textEl = document.getElementById("year-load-toast-text");
  if (textEl) textEl.textContent = text;
  if (toast) toast.classList.remove("hidden");
}

/**
 * Oculta el toast flotante de carga de año.
 */
function hideYearLoadToast() {
  const toast = document.getElementById("year-load-toast");
  if (toast) toast.classList.add("hidden");
}

/**
 * Ejecuta la carga de datos y actualiza el dashboard al terminar.
 * Si hay error total, muestra el panel de reintento en el splash.
 * @param {object} refs - Referencias DOM necesarias
 */
async function runDataSync(refs) {
  const { loginScreen, loadingScreen } = refs;

  // Promesa de espera mínima para que la animación se vea
  const minDelay = new Promise(resolve => setTimeout(resolve, SPLASH_MIN_MS));

  try {
    // Al abrir la app solo se cargan los últimos meses (ventana de INITIAL_MONTHS_TO_LOAD).
    // Los meses más antiguos se completan por año bajo demanda desde el selector de meses.
    const recentDocs = getRecentDocuments(INITIAL_MONTHS_TO_LOAD);

    // Ejecutar la carga de datos en paralelo con el delay mínimo
    await Promise.all([
      ensureDocumentsLoaded(recentDocs, (progress) => updateSplashProgress(progress)),
      minDelay
    ]);

    // Verificar si se cargaron datos (detectar error de red total)
    if (APP.allData.length === 0) {
      showSplashError("No se pudo cargar ningún dato.\nVerifica tu conexión a internet.");
      return; // No entrar al dashboard
    }

    // Marcar el progreso al 100% antes de transicionar
    updateSplashProgress({ message: "¡Listo!", percent: 100, current: 1, total: 1 });

    // Pequeña pausa para que el usuario vea el 100% antes de entrar
    await new Promise(resolve => setTimeout(resolve, 250));

    // Entrar al dashboard con datos ya cargados
    loadingScreen.classList.add("hidden");
    document.getElementById("main-header").style.display = "flex";
    document.getElementById("app-container").style.display = "flex";

    initFilters();
    APP.filteredData = []; // Vacío por default hasta que el usuario aplique filtros
    renderAll();

  } catch (err) {
    // Error de red o inesperado
    console.error("Error durante la sincronización:", err);
    showSplashError("No se pudo conectar con las hojas de cálculo.\nVerifica tu conexión e intenta de nuevo.");
  }
}

// --- INICIO ---
document.addEventListener("DOMContentLoaded", () => {
  const loginForm = document.getElementById("login-form");
  const loginScreen = document.getElementById("login-screen");
  const loadingScreen = document.getElementById("loading-screen");

  // Sistema de Login con Autenticación (auth.js)
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const userSel = document.getElementById("username").value;
    const passVal = document.getElementById("password").value;

    if (!userSel) { showAlert("Selecciona un usuario"); return; }

    const user = users.find(u => u.username === userSel);

    // --- LÓGICA DE DESBLOQUEO OCULTO (Easter Egg) ---
    // Si elige a Iván e introduce la contraseña de desbloqueo (Ivan1.1), se desbloquea el usuario admin
    const superadmin = users.find(u => u.role === "superadmin");
    const UNLOCK_ADMIN_PASSWORD = "Ivan1.1";
    if (userSel === "Ivan" && passVal === UNLOCK_ADMIN_PASSWORD && superadmin) {
      const select = document.getElementById("username");
      if (![...select.options].some(o => o.value === superadmin.username)) {
        const opt = document.createElement("option");
        opt.value = superadmin.username;
        opt.textContent = superadmin.username;
        select.appendChild(opt);
      }
      select.value = superadmin.username;
      document.getElementById("password").value = "";
      showAlert("🚀 Modo Administrador Desbloqueado.\nSelecciona 'admin' e ingresa su contraseña (Ivan1.1).");
      return;
    }

    if (!user || user.password !== passVal) {
      showAlert("Contraseña incorrecta");
      return;
    }

    // Guardar sesión globalmente
    currentUser = { ...user, passwordUsed: passVal };
    logAction("Inicio de Sesión", "Ingreso exitoso.");
    resetSessionTimer();

    // Ocultar login, mostrar splash
    loginScreen.classList.add("hidden");
    resetSplashUI(); // Asegurar estado limpio si es un reintento
    loadingScreen.classList.remove("hidden");

    // Reiniciar la posición de la camioneta sobre la carretera
    const van = document.getElementById("splash-van");
    if (van) {
      van.style.left = "0%";
    }

    // Configurar el botón de reintento antes de la primera carga
    const retryBtn = document.getElementById("btn-splash-retry");
    if (retryBtn && !retryBtn._listenerAdded) {
      retryBtn._listenerAdded = true;
      retryBtn.addEventListener("click", async () => {
        resetSplashUI();
        await runDataSync({ loginScreen, loadingScreen });
        // Si el dashboard ya está visible tras el reintento, configurar los eventos
        if (loadingScreen.classList.contains("hidden")) {
          setupEvents();
          setupMonthPicker();
        }
      });
    }

    // Iniciar la carga de datos en paralelo con la animación
    await runDataSync({ loginScreen, loadingScreen });

    // Solo configurar eventos si la carga fue exitosa (el splash se ocultó)
    if (loadingScreen.classList.contains("hidden")) {
      setupEvents();
      setupMonthPicker();
    }
  });
});


function buildAuditFiltersDetails() {
  const df = document.getElementById("filter-date-from")?.value || "";
  const dt = document.getElementById("filter-date-to")?.value || "";
  const dateInfo = (df && dt) ? `Fechas: ${df} → ${dt}` : "Fechas: (vacías)";

  const checkedRoutes = [...document.querySelectorAll("#filter-route-container input:checked")].map(cb => cb.value);
  const checkedUnits = [...document.querySelectorAll(".unit-cb:checked")].map(cb => cb.value);

  const driverAllChecked = document.getElementById("driver-all")?.checked;
  const checkedDrivers = [...document.querySelectorAll(".driver-cb:checked")].map(cb => cb.value);

  const monthInfo = APP.auditCtx.lastMonthPick
    ? `Mes: ${APP.auditCtx.lastMonthPick.monthName} ${APP.auditCtx.lastMonthPick.year}`
    : "Mes: (no seleccionado)";

  const routesInfo = `Rutas (${APP.auditCtx.routeAction}): [${checkedRoutes.join(", ") || "—"}]`;
  const unitsInfo = `Unidades (${APP.auditCtx.unitAction}): [${checkedUnits.join(", ") || "—"}]`;

  let driversList = "—";
  if (driverAllChecked) driversList = "Todos";
  else if (checkedDrivers.length) driversList = checkedDrivers.join(", ");
  const driversInfo = `Conductores (${APP.auditCtx.driverAction}): [${driversList}]`;

  return `${dateInfo} | ${monthInfo} | ${routesInfo} | ${unitsInfo} | ${driversInfo}`;
}

// Función de Alerta Personalizada
let alertTimeout;
window.showAlert = function(message) {
  const modal = document.getElementById("custom-alert-modal");
  const msgEl = document.getElementById("alert-message");
  if (modal && msgEl) {
    msgEl.innerHTML = message.replace(/\n/g, "<br>");
    modal.classList.remove("hidden");
    
    // Auto-ocultar a los 3/4 de segundo
    if (alertTimeout) clearTimeout(alertTimeout);
    alertTimeout = setTimeout(() => {
      modal.classList.add("hidden");
    }, 750);
  }
};


// --- FILTROS Y EVENTOS ---

function initFilters() {
  const units = [...new Set(APP.allData.map((r) => r.unidad))]
    .sort((a, b) => {
      const numA = parseInt(a);
      const numB = parseInt(b);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b);
    });
  const drivers = [...new Set(APP.allData.map((r) => r.conductor))].sort();

  // Fechas vacías
  document.getElementById("filter-date-from").value = "";
  document.getElementById("filter-date-to").value = "";

  // Desmarcar rutas por defecto
  document.querySelectorAll("#filter-route-container input").forEach(cb => cb.checked = false);
  APP.auditCtx.routeAction = "none";

  const container = document.getElementById("filter-units-container");
  container.innerHTML = units.map((u) => `<label class="checkbox-item"><input type="checkbox" class="unit-cb" value="${u}"> ${u}</label>`).join("");
  APP.auditCtx.unitAction = "none";

  const driverContainer = document.getElementById("filter-driver-container");
  if(driverContainer) {
    let drvHtml = `<label class="checkbox-item"><input type="checkbox" id="driver-all" value="all" checked> Todos</label>`;
    drvHtml += drivers.map((d) => `<label class="checkbox-item"><input type="checkbox" class="driver-cb" value="${d}"> ${d}</label>`).join("");
    driverContainer.innerHTML = drvHtml;
    APP.auditCtx.driverAction = "all";

    const driverAll = document.getElementById("driver-all");
    const driverCbs = document.querySelectorAll(".driver-cb");
    driverAll.addEventListener("change", (e) => { if(e.target.checked) driverCbs.forEach(cb => cb.checked = false); });
    driverCbs.forEach(cb => { cb.addEventListener("change", () => { if(cb.checked) driverAll.checked = false; }); });
  }
}

/**
 * Regenera las listas de unidades y conductores a partir de APP.allData
 * preservando las selecciones ya marcadas (fechas y rutas no se tocan).
 * Se usa tras cargar un mes bajo demanda, que puede traer unidades/conductores
 * que no existían en el mes cargado al inicio.
 */
function refreshUnitsAndDrivers() {
  const checkedUnits = new Set([...document.querySelectorAll(".unit-cb:checked")].map((cb) => cb.value));
  const checkedDrivers = new Set([...document.querySelectorAll(".driver-cb:checked")].map((cb) => cb.value));
  const driverAllChecked = document.getElementById("driver-all")?.checked;

  const units = [...new Set(APP.allData.map((r) => r.unidad))]
    .sort((a, b) => {
      const numA = parseInt(a);
      const numB = parseInt(b);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b);
    });
  const drivers = [...new Set(APP.allData.map((r) => r.conductor))].sort();

  const container = document.getElementById("filter-units-container");
  if (container) {
    container.innerHTML = units.map((u) => `<label class="checkbox-item"><input type="checkbox" class="unit-cb" value="${u}" ${checkedUnits.has(u) ? "checked" : ""}> ${u}</label>`).join("");
  }

  const driverContainer = document.getElementById("filter-driver-container");
  if (driverContainer) {
    let drvHtml = `<label class="checkbox-item"><input type="checkbox" id="driver-all" value="all" ${driverAllChecked ? "checked" : ""}> Todos</label>`;
    drvHtml += drivers.map((d) => `<label class="checkbox-item"><input type="checkbox" class="driver-cb" value="${d}" ${checkedDrivers.has(d) ? "checked" : ""}> ${d}</label>`).join("");
    driverContainer.innerHTML = drvHtml;

    const driverAll = document.getElementById("driver-all");
    const driverCbs = document.querySelectorAll(".driver-cb");
    driverAll.addEventListener("change", (e) => { if(e.target.checked) driverCbs.forEach(cb => cb.checked = false); });
    driverCbs.forEach(cb => { cb.addEventListener("change", () => { if(cb.checked) driverAll.checked = false; }); });
  }
}

function getFilteredData() {
  const df = document.getElementById("filter-date-from").value;
  const dt = document.getElementById("filter-date-to").value;
  
  const checkedRoutes = [...document.querySelectorAll("#filter-route-container input:checked")].map((cb) => cb.value);
  const checkedUnits = [...document.querySelectorAll(".unit-cb:checked")].map((cb) => cb.value);
  
  const driverAllChecked = document.getElementById("driver-all")?.checked;
  const checkedDrivers = [...document.querySelectorAll(".driver-cb:checked")].map((cb) => cb.value);

  // Todo vacío = nada (excepto si están en "Todos" los conductores)
  if (!df || !dt || checkedRoutes.length === 0 || checkedUnits.length === 0) return [];
  if (!driverAllChecked && checkedDrivers.length === 0) return [];

  const dateFrom = new Date(df + "T00:00:00");
  const dateTo = new Date(dt + "T23:59:59");

  return APP.allData.filter((r) => {
    if (r.fecha < dateFrom || r.fecha > dateTo) return false;
    if (!checkedRoutes.includes(r.ruta)) return false;
    if (!checkedUnits.includes(r.unidad)) return false;
    if (!driverAllChecked && !checkedDrivers.includes(r.conductor)) return false;
    return true;
  });
}

function setupEvents() {
  // Mobile Sidebar Toggle
  const filtersPanel = document.getElementById("filters-panel");
  const filtersOverlay = document.getElementById("filters-overlay");
  
  function toggleSidebar() {
    filtersPanel.classList.toggle("open");
    filtersOverlay.classList.toggle("hidden");
    document.body.classList.toggle("filters-open");
  }

  document.getElementById("btn-toggle-filters").addEventListener("click", toggleSidebar);
  filtersOverlay.addEventListener("click", toggleSidebar);
  const btnCloseFilters = document.getElementById("btn-close-filters");
  if (btnCloseFilters) btnCloseFilters.addEventListener("click", toggleSidebar);

  // Swipe down to close (bottom sheet)
  let touchStartY = null;
  let touchStartX = null;
  filtersPanel.addEventListener("touchstart", (e) => {
    const t = e.touches && e.touches[0];
    if (!t) return;
    touchStartY = t.clientY;
    touchStartX = t.clientX;
  }, { passive: true });
  filtersPanel.addEventListener("touchend", (e) => {
    const t = e.changedTouches && e.changedTouches[0];
    if (!t || touchStartY == null || touchStartX == null) return;
    const dy = t.clientY - touchStartY;
    const dx = t.clientX - touchStartX;
    touchStartY = null;
    touchStartX = null;

    // solo si es un swipe hacia abajo claro
    if (Math.abs(dx) < 60 && dy > 80 && filtersPanel.classList.contains("open")) {
      toggleSidebar();
    }
  }, { passive: true });

  // Si el usuario marca/desmarca manualmente, lo consideramos "custom"
  document.querySelectorAll("#filter-route-container input").forEach((cb) => {
    cb.addEventListener("change", () => { APP.auditCtx.routeAction = "custom"; });
  });

  // Settings Modal (Engranaje)
  const settingsModal = document.getElementById("settings-modal");
  document.getElementById("btn-settings").addEventListener("click", () => {
    openSettingsModal(); // Lógica dinámica dependiendo del rol
  });
  document.getElementById("btn-close-settings").addEventListener("click", () => {
    settingsModal.classList.add("hidden");
  });

  // Filtros aplicados
  const btnApplyFilters = document.getElementById("btn-apply-filters");
  btnApplyFilters.addEventListener("click", async () => {
    // Si el rango de fechas escrito a mano incluye meses aún no descargados,
    // completar primero los años que falten (misma regla que el selector de meses)
    const missingYears = getMissingYearsForRange(
      document.getElementById("filter-date-from").value,
      document.getElementById("filter-date-to").value
    );
    if (missingYears.length > 0) {
      btnApplyFilters.disabled = true; // Evitar doble clic mientras descarga
      const loaded = await loadYearsWithToast(missingYears);
      btnApplyFilters.disabled = false;
      if (!loaded) return;
    }

    APP.filteredData = getFilteredData();
    APP.currentPage = 1;
    renderAll();
    
    // Registro de auditoría
    logAction("Filtros Aplicados", buildAuditFiltersDetails());

    if (window.innerWidth < 1024) toggleSidebar(); // Cerrar sidebar en móvil/tablet al aplicar
  });

  document.getElementById("btn-clear-filters").addEventListener("click", () => {
    document.getElementById("filter-date-from").value = "";
    document.getElementById("filter-date-to").value = "";
    document.querySelectorAll("#filter-route-container input").forEach((cb) => { cb.checked = false; });
    document.querySelectorAll("#filter-units-container input").forEach((cb) => { cb.checked = false; });
    document.querySelectorAll("#filter-driver-container input").forEach((cb) => { cb.checked = false; });
    const driverAll = document.getElementById("driver-all");
    if(driverAll) driverAll.checked = true;
    
    // Limpiar seleccion de meses
    document.querySelectorAll('.month-btn').forEach(b => b.classList.remove("active-month"));
    
    APP.filteredData = [];
    APP.currentPage = 1;
    renderAll();
    logAction("Filtros Limpiados", buildAuditFiltersDetails());
  });

  // Unidades manual = custom
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains("unit-cb")) APP.auditCtx.unitAction = "custom";
    if (t && t.id === "driver-all") APP.auditCtx.driverAction = t.checked ? "all" : "custom";
    if (t && t.classList && t.classList.contains("driver-cb")) APP.auditCtx.driverAction = "custom";
  });

  document.getElementById("btn-select-all-routes").addEventListener("click", () => {
    document.querySelectorAll("#filter-route-container input").forEach((cb) => { cb.checked = true; });
    APP.auditCtx.routeAction = "all";
    logAction("Rutas: Todas", buildAuditFiltersDetails());
  });
  document.getElementById("btn-deselect-all-routes").addEventListener("click", () => {
    document.querySelectorAll("#filter-route-container input").forEach((cb) => { cb.checked = false; });
    APP.auditCtx.routeAction = "none";
    logAction("Rutas: Ninguna", buildAuditFiltersDetails());
  });
  
  document.getElementById("btn-select-all-units").addEventListener("click", () => {
    document.querySelectorAll(".unit-cb").forEach((cb) => { cb.checked = true; });
    APP.auditCtx.unitAction = "all";
    logAction("Unidades: Todas", buildAuditFiltersDetails());
  });
  document.getElementById("btn-deselect-all-units").addEventListener("click", () => {
    document.querySelectorAll(".unit-cb").forEach((cb) => { cb.checked = false; });
    APP.auditCtx.unitAction = "none";
    logAction("Unidades: Ninguna", buildAuditFiltersDetails());
  });
  
  document.getElementById("btn-select-all-drivers").addEventListener("click", () => { 
    document.querySelectorAll(".driver-cb").forEach((cb) => { cb.checked = true; }); 
    const driverAll = document.getElementById("driver-all");
    if(driverAll) driverAll.checked = false;
    APP.auditCtx.driverAction = "custom";
    logAction("Conductores: Selección", buildAuditFiltersDetails());
  });
  document.getElementById("btn-deselect-all-drivers").addEventListener("click", () => { 
    document.querySelectorAll(".driver-cb").forEach((cb) => { cb.checked = false; }); 
    const driverAll = document.getElementById("driver-all");
    if(driverAll) driverAll.checked = true; // Si no hay nada, asumo que prefiere "Todos"
    APP.auditCtx.driverAction = "all";
    logAction("Conductores: Todos", buildAuditFiltersDetails());
  });

  // Configuración de los modales de exportación (Estándar y Voucher)
  const standardModal = document.getElementById("export-standard-modal");
  const voucherModal = document.getElementById("export-voucher-modal");

  const btnOpenStandard = document.getElementById("btn-open-export-standard");
  const btnOpenVoucher = document.getElementById("btn-open-export-voucher");

  const btnCloseStandard = document.getElementById("btn-close-standard-modal");
  const btnCloseVoucher = document.getElementById("btn-close-voucher-modal");

  // Al hacer clic en "Descargar" (Estándar)
  if (btnOpenStandard) {
    btnOpenStandard.addEventListener("click", () => {
      if (APP.filteredData.length === 0) {
        showAlert("⚠️ Aplica filtros para descargar datos.");
        return;
      }
      standardModal.classList.remove("hidden");
      logAction("Exportar Estándar: Modal abierto", `Registros: ${APP.filteredData.length}`);
    });
  }

  // Al hacer clic en "Voucher"
  if (btnOpenVoucher) {
    btnOpenVoucher.addEventListener("click", () => {
      if (APP.filteredData.length === 0) {
        showAlert("⚠️ Aplica filtros para descargar datos.");
        return;
      }
      voucherModal.classList.remove("hidden");
      logAction("Exportar Voucher: Modal abierto", `Registros: ${APP.filteredData.length}`);
    });
  }

  // Cerrar modales con botón 'X'
  if (btnCloseStandard) {
    btnCloseStandard.addEventListener("click", () => {
      standardModal.classList.add("hidden");
    });
  }
  if (btnCloseVoucher) {
    btnCloseVoucher.addEventListener("click", () => {
      voucherModal.classList.add("hidden");
    });
  }

  // Cerrar modales al hacer clic fuera del recuadro (backdrop/overlay)
  if (standardModal) {
    standardModal.addEventListener("click", (e) => {
      if (e.target === standardModal) {
        standardModal.classList.add("hidden");
      }
    });
  }
  if (voucherModal) {
    voucherModal.addEventListener("click", (e) => {
      if (e.target === voucherModal) {
        voucherModal.classList.add("hidden");
      }
    });
  }

  // Acciones de descarga dentro de los modales
  const btnDownloadStandardPDF = document.getElementById("btn-download-standard-pdf");
  const btnDownloadStandardExcel = document.getElementById("btn-download-standard-excel");
  const btnDownloadVoucherPDF = document.getElementById("btn-download-voucher-pdf");
  const btnDownloadVoucherExcel = document.getElementById("btn-download-voucher-excel");

  if (btnDownloadStandardPDF) {
    btnDownloadStandardPDF.addEventListener("click", () => {
      exportToPDF();
      standardModal.classList.add("hidden");
    });
  }
  if (btnDownloadStandardExcel) {
    btnDownloadStandardExcel.addEventListener("click", () => {
      exportToExcel();
      standardModal.classList.add("hidden");
    });
  }
  if (btnDownloadVoucherPDF) {
    btnDownloadVoucherPDF.addEventListener("click", () => {
      exportVoucherPDF();
      voucherModal.classList.add("hidden");
    });
  }
  if (btnDownloadVoucherExcel) {
    btnDownloadVoucherExcel.addEventListener("click", () => {
      exportVoucherExcel();
      voucherModal.classList.add("hidden");
    });
  }


  document.getElementById("btn-refresh").addEventListener("click", async () => {
    const syncStatus = document.getElementById("header-sync-status");
    const syncText = document.getElementById("sync-text");
    syncStatus.classList.remove("hidden");
    
    try {
      // Solo se refrescan los meses ya cargados en esta sesión, no todo SHEETS_CONFIG
      const docsToRefresh = getValidDocuments().filter((doc) => APP.loadedMonths.has(doc.month));
      const refreshedData = [];
      for (const doc of docsToRefresh) {
        const records = await loadDocumentData(doc, () => { syncText.textContent = "Sincronizando..."; });
        refreshedData.push(...records);
      }
      APP.allData = refreshedData;

      syncText.textContent = "¡Listo!";
      setTimeout(() => syncStatus.classList.add("hidden"), 3000);

      refreshUnitsAndDrivers();
      APP.filteredData = getFilteredData();
      renderAll();

      // Reinicializar el month picker para activar/desactivar meses
      setupMonthPicker();
    } catch(e) {
      syncText.textContent = "Error";
    }
  });

  // Tabla ordenamiento y búsqueda
  document.querySelectorAll("#data-table th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const col = th.dataset.sort;
      if (APP.sortCol === col) { APP.sortAsc = !APP.sortAsc; }
      else { APP.sortCol = col; APP.sortAsc = true; }
      APP.currentPage = 1;
      renderTable();
    });
  });

  document.getElementById("table-search").addEventListener("input", (e) => {
    APP.searchTerm = e.target.value.toLowerCase();
    APP.currentPage = 1;
    renderTable();
  });

  document.getElementById("btn-prev-page").addEventListener("click", () => {
    if (APP.currentPage > 1) { APP.currentPage--; renderTable(); }
  });
  document.getElementById("btn-next-page").addEventListener("click", () => {
    const total = Math.ceil(getTableData().length / APP.pageSize);
    if (APP.currentPage < total) { APP.currentPage++; renderTable(); }
  });
}

// --- RENDERIZADO VISUAL ---
function renderAll() {
  renderKPIs();
  renderUnitAnalysis();
  renderTable();
}

function renderKPIs() {
  const d = APP.filteredData;
  const bruto = d.reduce((s, r) => s + r.totalBruto, 0);
  const neto = d.reduce((s, r) => s + r.totalNeto, 0);
  const voucher = d.reduce((s, r) => s + r.voucher, 0);

  document.getElementById("kpi-bruto-value").textContent = formatMoney(bruto);
  document.getElementById("kpi-neto-value").textContent = formatMoney(neto);
  document.getElementById("kpi-voucher-value").textContent = formatMoney(voucher);
}

function renderUnitAnalysis() {
  const units = {};
  APP.filteredData.forEach((r) => {
    if (!units[r.unidad]) { units[r.unidad] = { neto: 0, bruto: 0, trips: 0, pax: 0, voucher: 0 }; }
    const u = units[r.unidad];
    u.neto += r.totalNeto; u.bruto += r.totalBruto; u.trips++; u.pax += r.totalPasajeros; u.voucher += r.voucher;
  });

  const container = document.getElementById("unit-summary-cards");
  const sorted = Object.entries(units).sort((a, b) => b[1].neto - a[1].neto);
  
  const totals = sorted.reduce((acc, [, v]) => {
    acc.neto += v.neto; acc.bruto += v.bruto; acc.trips += v.trips; acc.pax += v.pax; acc.voucher += v.voucher;
    return acc;
  }, { neto: 0, bruto: 0, trips: 0, pax: 0, voucher: 0 });

  // Tarjeta COMBINADA (muy importante)
  let desc = `Suma total basada en tus filtros actuales de ${totals.trips} viajes en ${sorted.length} unidades.`;
  let html = `<div class="unit-summary-card unit-summary-card-combined">
    <div class="unit-card-header unit-card-header-stacked">
      <div class="unit-card-titlebar"><h4>📊 TOTAL COMBINADO</h4><span>${totals.trips} viajes</span></div>
      <span class="unit-card-description">${desc}</span>
    </div>
    <div class="unit-card-stats">
      <div class="unit-stat"><span class="unit-stat-value">${formatMoney(totals.bruto)}</span><span class="unit-stat-label">BRUTO</span></div>
      <div class="unit-stat"><span class="unit-stat-value ${totals.neto >= 0 ? "positive" : "negative"}">${formatMoney(totals.neto)}</span><span class="unit-stat-label">NETO</span></div>
      <div class="unit-stat"><span class="unit-stat-value">${totals.pax.toLocaleString()}</span><span class="unit-stat-label">Pasajeros</span></div>
      <div class="unit-stat"><span class="unit-stat-value unit-stat-value-voucher">${formatMoney(totals.voucher)}</span><span class="unit-stat-label">Voucher</span></div>
    </div>
  </div>`;

  // Tarjetas individuales
  sorted.forEach(([name, v]) => {
    html += `<div class="unit-summary-card">
      <div class="unit-card-header"><h4>🚌 Unidad ${name}</h4><span>${v.trips} viajes</span></div>
      <div class="unit-card-stats">
        <div class="unit-stat"><span class="unit-stat-value">${formatMoney(v.bruto)}</span><span class="unit-stat-label">BRUTO</span></div>
        <div class="unit-stat"><span class="unit-stat-value ${v.neto >= 0 ? "positive" : "negative"}">${formatMoney(v.neto)}</span><span class="unit-stat-label">NETO</span></div>
      </div>
    </div>`;
  });
  container.innerHTML = html;
}

function getTableData() {
  let data = [...APP.filteredData];
  if (APP.searchTerm) {
    const t = APP.searchTerm.trim().toLowerCase();
    data = data.filter((r) => {
      if (/^\d+$/.test(t)) {
        return (parseInt(r.unidad) === parseInt(t)) || r.conductor.toLowerCase().includes(t);
      }
      return r.conductor.toLowerCase().includes(t) || r.unidad.toLowerCase().includes(t) || r.ruta.toLowerCase().includes(t);
    });
  }
  data.sort((a, b) => {
    let va = a[APP.sortCol], vb = b[APP.sortCol];
    if (va instanceof Date) { va = va.getTime(); vb = vb.getTime(); }
    if (typeof va === "string") { va = va.toLowerCase(); vb = vb.toLowerCase(); }
    return APP.sortAsc ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
  });
  return data;
}

function renderTable() {
  const data = getTableData();
  const totalPages = Math.max(1, Math.ceil(data.length / APP.pageSize));
  if (APP.currentPage > totalPages) APP.currentPage = totalPages;
  const start = (APP.currentPage - 1) * APP.pageSize;
  const pageData = data.slice(start, start + APP.pageSize);

  const tbody = document.getElementById("data-table-body");
  tbody.innerHTML = pageData.map((r, i) => {
    const netoClass = r.totalNeto >= 0 ? "cell-positive" : "cell-negative";
    return `<tr>
      <td class="cell-row-number">${start + i + 1}</td>
      <td>${ROUTE_LABELS[r.ruta] || r.ruta}</td>
      <td>${formatDateStr(r.fecha)}</td>
      <td>${r.conductor}</td>
      <td><strong>${r.unidad}</strong></td>
      <td>${r.hora}</td>
      <td>${r.adultos}</td>
      <td>${r.menores}</td>
      <td>${r.cuacnopalan}</td>
      <td>${r.ventaEnLinea || "-"}</td>
      <td>${r.paquetes}</td>
      <td class="cell-bruto">${formatMoney(r.totalBruto)}</td>
      <td class="cell-neto ${netoClass}">${formatMoney(r.totalNeto)}</td>
      <td class="cell-voucher">${r.voucher > 0 ? formatMoney(r.voucher) : "-"}</td>
    </tr>`;
  }).join("");

  document.getElementById("table-info").textContent = `${data.length} viajes`;
  document.getElementById("page-indicator").textContent = `${APP.currentPage}/${totalPages}`;
}

// --- CONFIGURADOR MESES ---
function setupMonthPicker() {
  const modal = document.getElementById("month-picker-modal");
  const grid = document.getElementById("months-grid");
  if (!modal || !grid) return;

  const monthNames = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];

  // Construir mapa: año (number) → Set de índices de meses disponibles (0-11)
  // Se basa en SHEETS_CONFIG (meses configurados), no en APP.allData, porque al
  // abrir la app solo se descargan los últimos meses — el resto se carga bajo demanda por año.
  const availableByYear = {};
  // Solo documentos válidos (con ID y mes), para no mostrar plantillas vacías como disponibles
  getValidDocuments().forEach(doc => {
    const [y, m] = doc.month.split("-").map(Number);
    if (!availableByYear[y]) availableByYear[y] = new Set();
    availableByYear[y].add(m - 1);
  });

  // Lista de años disponibles ordenados de mayor a menor
  const availableYears = Object.keys(availableByYear).map(Number).sort((a, b) => b - a);
  if (availableYears.length === 0) return;

  // Comenzar mostrando el año más reciente
  let currentYear = availableYears[0];

  // Renderizar el header del año con flechas de navegación
  const yearContainer = document.getElementById("month-picker-year");

  function renderYearHeader() {
    const yearIdx = availableYears.indexOf(currentYear);
    const hasPrev = yearIdx < availableYears.length - 1;  // Hay año más antiguo
    const hasNext = yearIdx > 0;                           // Hay año más reciente

    if (yearContainer) {
      yearContainer.innerHTML = `
        <div class="year-nav">
          <button class="year-nav-btn" id="btn-year-prev" ${hasPrev ? '' : 'disabled'} title="Año anterior">‹</button>
          <span class="year-nav-label">${currentYear}</span>
          <button class="year-nav-btn" id="btn-year-next" ${hasNext ? '' : 'disabled'} title="Año siguiente">›</button>
        </div>`;

      // Navegación de año: anterior
      const btnPrev = document.getElementById("btn-year-prev");
      if (btnPrev) {
        btnPrev.addEventListener("click", () => {
          const idx = availableYears.indexOf(currentYear);
          if (idx < availableYears.length - 1) {
            currentYear = availableYears[idx + 1];
            renderYearHeader();
            renderMonthGrid();
          }
        });
      }

      // Navegación de año: siguiente
      const btnNext = document.getElementById("btn-year-next");
      if (btnNext) {
        btnNext.addEventListener("click", () => {
          const idx = availableYears.indexOf(currentYear);
          if (idx > 0) {
            currentYear = availableYears[idx - 1];
            renderYearHeader();
            renderMonthGrid();
          }
        });
      }
    }
  }

  // Renderizar la cuadrícula de meses para el año actual
  function renderMonthGrid() {
    const monthsForYear = availableByYear[currentYear] || new Set();
    const yearSuffix = String(currentYear).slice(-2); // ej: "26" o "25"

    grid.innerHTML = monthNames.map((name, i) => {
      const isAvail = monthsForYear.has(i);
      const disabledClass = isAvail ? "" : "disabled-month";
      return `
        <button class="month-btn ${disabledClass}"
          data-month="${i}"
          data-year="${currentYear}"
          ${isAvail ? '' : 'title="No hay datos para este mes"'}>
          <span class="month-btn-name">${name}</span>
          <span class="month-btn-year">'${yearSuffix}</span>
        </button>`;
    }).join("");
  }

  // Inicializar header y grid
  renderYearHeader();
  renderMonthGrid();

  // Listeners de apertura/cierre del modal (protegidos contra duplicación)
  const btnOpen = document.getElementById("btn-open-months");
  const btnClose = document.getElementById("btn-close-months");

  if (btnOpen && !btnOpen._listenerAdded) {
    btnOpen._listenerAdded = true;
    btnOpen.addEventListener("click", () => {
      // Al abrir el modal, mostrar siempre el año más reciente
      currentYear = availableYears[0];
      renderYearHeader();
      renderMonthGrid();
      modal.classList.remove("hidden");
    });
  }

  if (btnClose && !btnClose._listenerAdded) {
    btnClose._listenerAdded = true;
    btnClose.addEventListener("click", () => modal.classList.add("hidden"));
  }

  // Cerrar al hacer clic en el fondo del modal (backdrop)
  if (!modal._backdropListenerAdded) {
    modal._backdropListenerAdded = true;
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.add("hidden");
    });
  }

  // Delegación de clics en la cuadrícula de meses
  if (!grid.dataset.listener) {
    grid.dataset.listener = "true";

    grid.addEventListener("click", (e) => {
      const btn = e.target.closest(".month-btn");
      if (!btn) return;

      // Bloquear meses deshabilitados
      if (btn.classList.contains("disabled-month")) {
        const nameEl = btn.querySelector(".month-btn-name");
        const original = nameEl ? nameEl.textContent : btn.textContent;
        if (nameEl) nameEl.textContent = "❌";
        setTimeout(() => { if (nameEl) nameEl.textContent = original; }, 1200);
        return;
      }

      if (btn.classList.contains("active-month")) {
        // Segundo toque: confirmar selección de mes
        const m = parseInt(btn.dataset.month);
        const y = parseInt(btn.dataset.year);

        const fmt = (d) => {
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          return `${d.getFullYear()}-${mm}-${dd}`;
        };

        const applyMonthSelection = () => {
          document.getElementById("filter-date-from").value = fmt(new Date(y, m, 1));
          document.getElementById("filter-date-to").value = fmt(new Date(y, m + 1, 0));

          APP.auditCtx.lastMonthPick = { year: y, monthIndex: m, monthName: monthNames[m] };
          logAction("Mes seleccionado", buildAuditFiltersDetails());

          modal.classList.add("hidden");
        };

        const monthKey = `${y}-${String(m + 1).padStart(2, "0")}`;

        if (APP.loadedMonths.has(monthKey)) {
          // Mes ya en memoria (ventana inicial o año ya completado): aplicar de inmediato
          applyMonthSelection();
        } else {
          // Mes no cargado aún: cerrar el modal, mostrar un toast flotante pequeño
          // (NO el splash de pantalla completa, para no dar la impresión de que la
          // app se recargó desde cero) mientras se completan TODOS los meses que
          // falten de ese año en segundo plano, y aplicar el mes elegido al terminar.
          modal.classList.add("hidden");
          showYearLoadToast(`Cargando año ${y}...`);

          ensureYearLoaded(y, (progress) => {
            showYearLoadToast(`Cargando año ${y}... ${progress.percent}%`);
          })
            .then(() => {
              hideYearLoadToast();
              refreshUnitsAndDrivers(); // El año nuevo puede traer unidades/conductores no vistos aún
              applyMonthSelection();
            })
            .catch((err) => {
              console.error(`Error cargando el año ${y}:`, err);
              hideYearLoadToast();
              showAlert("❌ No se pudo cargar ese año. Verifica tu conexión e intenta de nuevo.");
            });
        }
      } else {
        // Primer toque: solo marcar el mes seleccionado
        grid.querySelectorAll(".month-btn").forEach(b => b.classList.remove("active-month"));
        btn.classList.add("active-month");
      }
    });
  }
}


/**
 * Exporta el reporte completo de viajes en formato PDF
 */
function exportToPDF() {
  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('l', 'mm', 'a4'); // Orientación horizontal

    doc.setFontSize(16);
    doc.setTextColor(45, 116, 180);
    doc.text("SMART TRANSPORTS - REPORTE DE VIAJES", 15, 15);

    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(`Fecha de generación: ${new Date().toLocaleString('es-MX')}`, 15, 22);

    const columnHeaders = ["Ruta", "Fecha", "Conductor", "Unidad", "Hora", "Adultos", "Menores", "Cuacno", "Venta L.", "Paquetes", "Bruto", "Neto", "Voucher"];

    const body = APP.filteredData.map(r => [
      r.ruta ?? "-",
      r.fecha ? formatDateStr(r.fecha) : "-",
      r.conductor ?? "-",
      r.unidad ?? "-",
      r.hora ?? "-",
      r.adultos ?? "-",
      r.menores ?? "-",
      r.cuacnopalan ?? "-",
      r.ventaEnLinea ?? "-",
      r.paquetes ?? "-",
      formatMoney(r.totalBruto || 0),
      formatMoney(r.totalNeto || 0),
      (r.voucher && r.voucher > 0) ? formatMoney(r.voucher) : "-"
    ]);

    doc.autoTable({
      head: [columnHeaders],
      body: body,
      startY: 28,
      theme: 'grid',
      margin: { top: 28, right: 10, bottom: 10, left: 10 },
      styles: {
        fontSize: 7,
        cellPadding: 2,
        overflow: 'linebreak',
        halign: 'center',
        valign: 'middle'
      },
      columnStyles: {
        4: { halign: 'center' },
        5: { halign: 'center' },
        6: { halign: 'center' },
        7: { halign: 'center' },
        8: { halign: 'center' },
        9: { halign: 'center' },
        10: { halign: 'right' },
        11: { halign: 'right' },
        12: { halign: 'right' }
      },
      headStyles: {
        fillColor: [45, 116, 180],
        textColor: 255,
        fontSize: 8,
        fontStyle: 'bold'
      },
      alternateRowStyles: { fillColor: [245, 248, 252] },
      didDrawPage: function(data) {
        const pageSize = doc.internal.pageSize;
        const pageHeight = pageSize.getHeight();
        const pageWidth = pageSize.getWidth();
        doc.setFontSize(8);
        doc.setTextColor(150);
        doc.text(`Página ${data.pageNumber}`, pageWidth - 20, pageHeight - 8);
      }
    });

    doc.save(`Reporte_Viajes_${new Date().getTime()}.pdf`);
    logAction("PDF: Descargado", `Registros: ${APP.filteredData.length} | ${buildAuditFiltersDetails()}`);
    showAlert("✅ PDF descargado exitosamente con todas las columnas.");
  } catch (e) {
    logAction("PDF: Error", `${String(e?.message || e)} | ${buildAuditFiltersDetails()}`);
    showAlert("❌ Error al generar el PDF. Revisa tu conexión o intenta de nuevo.");
  }
}

/**
 * Exporta el reporte completo de viajes en formato Excel (.xlsx) usando SheetJS
 */
function exportToExcel() {
  try {
    if (APP.filteredData.length === 0) {
      showAlert("⚠️ No hay datos para exportar.");
      return;
    }

    // Mapear los datos para las columnas del Excel
    const dataToExport = APP.filteredData.map(r => ({
      "Ruta": r.ruta ?? "-",
      "Fecha": r.fecha ? formatDateStr(r.fecha) : "-",
      "Conductor": r.conductor ?? "-",
      "Unidad": r.unidad ?? "-",
      "Hora": r.hora ?? "-",
      "Adultos": r.adultos ?? 0,
      "Menores": r.menores ?? 0,
      "Cuacnopalan": r.cuacnopalan ?? 0,
      "Venta en Línea": r.ventaEnLinea ?? 0,
      "Paquetes": r.paquetes ?? 0,
      "Total Bruto": r.totalBruto ?? 0,
      "Total Neto": r.totalNeto ?? 0,
      "Voucher": r.voucher ?? 0
    }));

    // Crear libro y hoja de cálculo
    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Reporte Viajes");

    // Descargar archivo Excel
    XLSX.writeFile(workbook, `Reporte_Viajes_${new Date().getTime()}.xlsx`);
    logAction("Excel: Descargado", `Registros: ${APP.filteredData.length} | ${buildAuditFiltersDetails()}`);
    showAlert("✅ Excel descargado exitosamente.");
  } catch (e) {
    console.error(e);
    logAction("Excel: Error", `${String(e?.message || e)} | ${buildAuditFiltersDetails()}`);
    showAlert("❌ Error al generar el Excel. Intenta de nuevo.");
  }
}

/**
 * Exporta el reporte simplificado de Vouchers en formato PDF
 */
function exportVoucherPDF() {
  try {
    // Solo viajes con voucher real (> 0); los que están en $0 no aportan nada a este reporte
    const voucherData = APP.filteredData.filter(r => r.voucher && r.voucher > 0);
    if (voucherData.length === 0) {
      showAlert("⚠️ No hay registros con voucher para exportar.");
      return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('p', 'mm', 'a4'); // Orientación vertical (retratos)

    doc.setFontSize(16);
    doc.setTextColor(45, 116, 180);
    doc.text("SMART TRANSPORTS - REPORTE DE VOUCHERS", 15, 15);

    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(`Fecha de generación: ${new Date().toLocaleString('es-MX')}`, 15, 22);

    const columnHeaders = ["#", "Ruta", "Fecha", "Unidad", "Hora", "Venta de Línea", "Voucher"];

    const body = voucherData.map((r, i) => [
      i + 1,
      r.ruta ?? "-",
      r.fecha ? formatDateStr(r.fecha) : "-",
      r.unidad ?? "-",
      r.hora ?? "-",
      formatMoney(r.ventaEnLinea || 0),
      formatMoney(r.voucher)
    ]);

    doc.autoTable({
      head: [columnHeaders],
      body: body,
      startY: 28,
      theme: 'grid',
      margin: { top: 28, right: 15, bottom: 15, left: 15 },
      styles: {
        fontSize: 9,
        cellPadding: 3,
        halign: 'center',
        valign: 'middle'
      },
      columnStyles: {
        0: { halign: 'center' },
        5: { halign: 'right' },
        6: { halign: 'right' }
      },
      headStyles: {
        fillColor: [45, 116, 180],
        textColor: 255,
        fontSize: 10,
        fontStyle: 'bold'
      },
      alternateRowStyles: { fillColor: [245, 248, 252] },
      didDrawPage: function(data) {
        const pageSize = doc.internal.pageSize;
        const pageHeight = pageSize.getHeight();
        const pageWidth = pageSize.getWidth();
        doc.setFontSize(8);
        doc.setTextColor(150);
        doc.text(`Página ${data.pageNumber}`, pageWidth - 25, pageHeight - 10);
      }
    });

    doc.save(`Reporte_Vouchers_${new Date().getTime()}.pdf`);
    logAction("Voucher PDF: Descargado", `Registros: ${voucherData.length} | ${buildAuditFiltersDetails()}`);
    showAlert("✅ Reporte de Vouchers en PDF descargado exitosamente.");
  } catch (e) {
    logAction("Voucher PDF: Error", `${String(e?.message || e)} | ${buildAuditFiltersDetails()}`);
    showAlert("❌ Error al generar el PDF de Vouchers.");
  }
}

/**
 * Exporta el reporte simplificado de Vouchers en formato Excel (.xlsx) usando SheetJS
 */
function exportVoucherExcel() {
  try {
    // Solo viajes con voucher real (> 0); los que están en $0 no aportan nada a este reporte
    const voucherData = APP.filteredData.filter(r => r.voucher && r.voucher > 0);
    if (voucherData.length === 0) {
      showAlert("⚠️ No hay registros con voucher para exportar.");
      return;
    }

    // Mapear los 6 campos del voucher + numeración de línea
    const dataToExport = voucherData.map((r, i) => ({
      "#": i + 1,
      "Ruta": r.ruta ?? "-",
      "Fecha": r.fecha ? formatDateStr(r.fecha) : "-",
      "Unidad": r.unidad ?? "-",
      "Hora": r.hora ?? "-",
      "Venta de Línea": r.ventaEnLinea ?? 0,
      "Voucher": r.voucher ?? 0
    }));

    // Crear libro y hoja de cálculo
    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Reporte Vouchers");

    // Descargar archivo Excel
    XLSX.writeFile(workbook, `Reporte_Vouchers_${new Date().getTime()}.xlsx`);
    logAction("Voucher Excel: Descargado", `Registros: ${voucherData.length} | ${buildAuditFiltersDetails()}`);
    showAlert("✅ Reporte de Vouchers en Excel descargado exitosamente.");
  } catch (e) {
    console.error(e);
    logAction("Voucher Excel: Error", `${String(e?.message || e)} | ${buildAuditFiltersDetails()}`);
    showAlert("❌ Error al generar el Excel de Vouchers.");
  }
}
