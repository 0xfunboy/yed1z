/**
 * YED1Z QUANTUM-HALO CYBER-INSTRUMENTATION TERMINAL // MARK IV
 * 90s Aerospacial Workstation HUD & Telemetry Control Engine
 */

// Global State
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let currentTheme = 'dark';
let crtActive = false;
let themePreference = 'system';
let motionPreference = 'on';
let appearanceRevision = 0;
let appearanceQueue = Promise.resolve();
let currentLang = localStorage.getItem('yed1z_lang') === 'en' ? 'en' : 'it';
let currentInspectorView = 'cluster'; // 'cluster' | 'die'
let lastTelemetry = null;
let feedConnected = false;
let feedRevision = 0;
let fetchingRevision = null;
const MONITOR_LOCK_KEY = 'yed1z_hud_locked';
let publicMonitorOnly = sessionStorage.getItem(MONITOR_LOCK_KEY) === 'true';
let animationFrameId = null;

// ============================================================================
// I18N BILINGUAL SYSTEM (IT / EN)
// ============================================================================
const I18N = {
  it: {
    sys_utc: 'SYS_UTC:',
    scope_inference: 'Inferenza', scope_network: 'Rete',
    other: 'Altri',
    all_model_routes: 'Catalogo completo dei modelli ↗',
    cuda_routes: 'Apri un modello RTX 3090 in Control Room',
    copilot_download: 'Scarica JSON per Copilot Chat',
    copilot_config_help: 'Aggiungi il gruppo yed1z ai modelli di VS Code e configura la chiave del gateway.',
    control_room_btn: 'CONTROL ROOM',
    master_arbitration: 'ARBITRAGGIO PRINCIPALE:',
    sec1_name: 'TOPOLOGIA CLUSTER 4D & PIPELINE ARBITRAGGIO TEMPO REALE',
    sec1_status: 'PIPELINE ATTIVA // MUTEX FIFO MULTI-UTENTE INGAGGIATO',
    tess_title: 'IPER-PROIEZIONE TESSERATTO 4D',
    tess_sub: 'ROTAZIONE SPAZIALE INTERATTIVA · TRASCINA PER ORIENTARE',
    wf_title: 'FLUSSO PIPELINE MULTI-UTENTE AUTONOMO',
    wf_sync: 'TEMPO REALE ZERO-COLLISIONI',
    wf_step1: '01. APP CLIENT',
    wf_step2: '02. GATEWAY YED1Z',
    wf_step3: '03. CLUSTER TRI-NODO',
    wf_step4: '04. MOTORE SPECULATIVO',
    osc_title: 'OSCILLOSCOPIO AI FOSFORI CRT',
    osc_mode: 'CH1: TOK/S · CH2: JITTER BUS',
    osc_decode: 'VELOCITÀ DECODE',
    osc_prefill: 'BURST PREFILL',
    osc_acc: 'ACCURATEZZA SPEC.',
    sec2_name: 'SENSORI HARDWARE CLUSTER TRI-NODO & ISPETTORE CHASSIS',
    sec2_status: '3 NODI SINCRONIZZATI // DUAL STRIX HALO APU + ACCELERATORE AIREWARD CUDA',
    pod_node01_role: '[ COORDINATORE · RANK 0 ]',
    pod_node02_role: '[ WORKER · RANK 1 ]',
    pod_air_role: '[ ACCEL CUDA · RTX 3090 24GB ]',
    insp_title: 'PORTA ISPEZIONE CHASSIS & SILICIO',
    btn_view_cluster: 'VISTA DUAL CHASSIS',
    btn_view_die: 'BLUEPRINT DIE SILICIO',
    hs_node01: 'NODO 01 (PRIMARIO)',
    hs_usb4: 'INTERCONNESSIONE USB4',
    hs_node02: 'NODO 02 (WORKER)',
    matrix_badge: 'PIANO DI CONTROLLO',
    matrix_title: 'MATRICE DI ARBITRAGGIO MOTORI',
    guest_text: 'OSPITE (SOLA LETTURA)',
    admin_text: 'OPERATORE ADMIN',
    btn_unlock: '🔓 SBLOCCA',
    btn_lock: '🔒 BLOCCA',
    strix_group: 'CLUSTER DUAL STRIX HALO (256GB LPDDR5X)',
    air_group: 'ACCELERATORE AIREWARD-LLM (RTX 3090 + 64GB DDR5)',
    active_engines: 'MOTORI ATTIVI:',
    sec3_name: 'ANALISI STORICA PRODUZIONE & LOG FLUSSO INFERENZA',
    aggregated_tokens: 'TOKEN AGGREGATI:',
    chart_title: 'PRODUZIONE GIORNALIERA TOKEN PER MODELLO',
    stream_title: 'FLUSSO LOG INFERENZA IN TEMPO REALE',
    stream_meta: '[ NESSUNA ESPOSIZIONE IP CLIENT · ARBITRAGGIO AUTOMATICO ]',
    th_req_id: 'REQ ID',
    th_time: 'ORA',
    th_client: 'CLIENT / UTENTE',
    th_app: 'APPLICAZIONE',
    th_model: 'MODELLO SERVITO',
    th_prompt: 'PROMPT',
    th_gen: 'GEN',
    th_duration: 'DURATA',
    th_velocity: 'VELOCITÀ',
    th_status: 'STATO',
    modal_title: 'OVERRIDE DI SISTEMA // AUTENTICAZIONE ADMIN',
    modal_notice_strong: 'PIANO DI CONTROLLO ARBITRAGGIO RISERVATO',
    modal_notice_body: 'Il cambio di modello live e il controllo del cluster richiedono autorizzazione crittografica operatore. Inserisci la tua chiave Bearer (<code class="mono-code">sk-yed...</code>) per sbloccare i privilegi.',
    modal_key_label: 'CHIAVE OPERATORE CRITTOGRAFICA:',
    modal_dismiss: 'ANNULLA',
    modal_authorize: '🔓 AUTORIZZA OPERATORE'
  },
  en: {
    sys_utc: 'SYS_UTC:',
    scope_inference: 'Inference', scope_network: 'Network',
    other: 'Other',
    all_model_routes: 'Open the full model catalog ↗',
    cuda_routes: 'Open an RTX 3090 model in Control Room',
    copilot_download: 'Download JSON for Copilot Chat',
    copilot_config_help: 'Add the yed1z group to your VS Code models and configure your gateway key.',
    control_room_btn: 'CONTROL ROOM',
    master_arbitration: 'MASTER ARBITRATION:',
    sec1_name: '4D CLUSTER TOPOLOGY & REAL-TIME ARBITRATION PIPELINE',
    sec1_status: 'PIPELINE ACTIVE // FIFO MULTI-USER MUTEX ENGAGED',
    tess_title: '4D TESSERACT HYPER-PROJECTION',
    tess_sub: 'INTERACTIVE SPATIAL ROTATION · DRAG TO ORIENT',
    wf_title: 'AUTONOMOUS MULTI-USER PIPELINE WORKFLOW',
    wf_sync: 'REALTIME ZERO-COLLISION',
    wf_step1: '01. CLIENT APPS',
    wf_step2: '02. YED1Z GATEWAY',
    wf_step3: '03. TRI-NODE CLUSTER',
    wf_step4: '04. SPECULATIVE ENGINE',
    osc_title: 'CRT PHOSPHOR OSCILLOSCOPE',
    osc_mode: 'CH1: TOK/S · CH2: BUS JITTER',
    osc_decode: 'DECODE VELOCITY',
    osc_prefill: 'PREFILL BURST',
    osc_acc: 'SPECULATIVE ACC',
    sec2_name: 'TRI-NODE CLUSTER HARDWARE TELEMETRY & CHASSIS INSPECTOR',
    sec2_status: '3 NODES SYNCHRONIZED // DUAL STRIX HALO APU + AIREWARD CUDA ACCELERATOR',
    pod_node01_role: '[ COORDINATOR · RANK 0 ]',
    pod_node02_role: '[ WORKER · RANK 1 ]',
    pod_air_role: '[ CUDA ACCEL · RTX 3090 24GB ]',
    insp_title: 'CHASSIS & SILICON INSPECTION PORT',
    btn_view_cluster: 'DUAL CHASSIS VIEW',
    btn_view_die: 'SILICON DIE BLUEPRINT',
    hs_node01: 'NODE 01 (PRIMARY)',
    hs_usb4: 'USB4 INTERCONNECT',
    hs_node02: 'NODE 02 (WORKER)',
    matrix_badge: 'CONTROL PLANE',
    matrix_title: 'ENGINE ARBITRATION MATRIX',
    guest_text: 'READ-ONLY GUEST',
    admin_text: 'ADMIN OPERATOR',
    btn_unlock: '🔓 UNLOCK',
    btn_lock: '🔒 LOCK',
    strix_group: 'DUAL STRIX HALO CLUSTER (256GB LPDDR5X)',
    air_group: 'AIREWARD-LLM ACCELERATOR (RTX 3090 + 64GB DDR5)',
    active_engines: 'ACTIVE ENGINES:',
    sec3_name: 'HISTORICAL PRODUCTION ANALYTICS & INFERENCE STREAM LOGS',
    aggregated_tokens: 'AGGREGATED TOKENS:',
    chart_title: 'DAILY TOKEN PRODUCTION BY MODEL',
    stream_title: 'REAL-TIME INFERENCE LOG STREAM',
    stream_meta: '[ ZERO CLIENT IP EXPOSURE · AUTOMATIC ARBITRATION ]',
    th_req_id: 'REQ ID',
    th_time: 'TIMESTAMP',
    th_client: 'CLIENT / USER',
    th_app: 'APPLICATION',
    th_model: 'MODEL SERVED',
    th_prompt: 'PROMPT',
    th_gen: 'GEN',
    th_duration: 'DURATION',
    th_velocity: 'VELOCITY',
    th_status: 'STATUS',
    modal_title: 'SYSTEM OVERRIDE // ADMIN AUTHENTICATION',
    modal_notice_strong: 'RESTRICTED ARBITRATION CONTROL PLANE',
    modal_notice_body: 'Live model switching and cluster control require cryptographic operator authorization. Enter your Bearer key (<code class="mono-code">sk-yed...</code>) to unlock execution privileges.',
    modal_key_label: 'CRYPTOGRAPHIC OPERATOR KEY:',
    modal_dismiss: 'DISMISS',
    modal_authorize: '🔓 AUTHORIZE OPERATOR'
  }
};

function applyLanguage(lang) {
  currentLang = lang;
  localStorage.setItem('yed1z_lang', lang);
  document.documentElement.setAttribute('lang', lang);

  const langLabel = document.getElementById('lang-label');
  if (langLabel) {
    langLabel.textContent = lang === 'it' ? 'IT / EN' : 'EN / IT';
  }

  const dict = I18N[lang] || I18N.it;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) {
      el.innerHTML = dict[key];
    }
  });

  updateThemeButton();
  ClassicHud.operatorDialogIcons(document, lang, document.getElementById('admin-key-input')?.type === 'text');
  if (lastTelemetry) updateHUD(lastTelemetry);

  // Dynamic status updates
  const badgeText = document.getElementById('badge-auth-text');
  const btnAuthLabel = document.getElementById('btn-auth-label');
  if (badgeText) {
    badgeText.textContent = isAdminUnlocked() ? dict.admin_text : dict.guest_text;
  }
  if (btnAuthLabel) {
    btnAuthLabel.textContent = isAdminUnlocked() ? dict.btn_lock : dict.btn_unlock;
  }
}

function initLanguage() {
  window.addEventListener('storage', event => {
    if (event.key === 'yed1z_lang' || event.key === null) applyLanguage(localStorage.getItem('yed1z_lang') === 'en' ? 'en' : 'it');
  });
  const langBtn = document.getElementById('lang-toggle-btn');
  if (langBtn) {
    langBtn.addEventListener('click', () => {
      const nextLang = currentLang === 'it' ? 'en' : 'it';
      applyLanguage(nextLang);
    });
  }
  applyLanguage(currentLang);
}

// ============================================================================
// 1. THEME & CRT CONTROLS
// ============================================================================
function readLocalAppearance() {
  const theme = localStorage.getItem('theme');
  themePreference = ['dark', 'light', 'system'].includes(theme) ? theme : 'system';
  const crt = localStorage.getItem('crt');
  motionPreference = crt === 'false' || (crt !== 'true' && localStorage.getItem('yed1z.motion') === 'off') ? 'off' : 'on';
}

function applyAppearance() {
  currentTheme = themePreference === 'system' ? systemDark.matches ? 'dark' : 'light' : themePreference;
  crtActive = motionPreference === 'on' && !reducedMotion.matches;
  document.documentElement.dataset.theme = currentTheme;
  document.documentElement.dataset.motion = crtActive ? 'on' : 'off';
  document.body.classList.toggle('crt-active', crtActive);
  updateThemeButton();
  if (lastTelemetry) updateHUD(lastTelemetry);
}

function updateThemeButton() {
  const button = document.getElementById('theme-toggle');
  const next = currentTheme === 'dark' ? 'light' : 'dark';
  const follow = next === (systemDark.matches ? 'dark' : 'light');
  const label = currentLang === 'it'
    ? (next === 'light' ? 'Attiva il tema chiaro' : 'Attiva il tema scuro') + (follow ? ' · segui il sistema' : '')
    : (next === 'light' ? 'Use light theme' : 'Use dark theme') + (follow ? ' · follow system' : '');
  button.setAttribute('aria-label',label);
  button.title = label;
}

function updateAppearance(change) {
  if (change.theme) {
    themePreference = change.theme;
    localStorage.setItem('theme', change.theme);
  }
  if (change.motion) {
    motionPreference = change.motion;
    localStorage.setItem('crt', String(change.motion === 'on'));
    localStorage.setItem('yed1z.motion', change.motion);
  }
  applyAppearance();
}

function syncAppearance(change) {
  if (change) { appearanceRevision++; updateAppearance(change); }
  if (publicMonitorOnly) return;
  const revision = appearanceRevision;
  appearanceQueue = appearanceQueue.then(async () => {
    try {
      if (publicMonitorOnly) return;
      const options = change ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) } : { cache: 'no-store' };
      if (currentAdminToken) {
        options.credentials = 'omit';
        options.headers = { ...options.headers, Authorization: `Bearer ${currentAdminToken}` };
      }
      const response = await fetch('/api/me/appearance', options);
      const saved = response.ok ? await response.json() : undefined;
      if (saved && revision === appearanceRevision) updateAppearance(saved);
    } catch { /* Signed-out and disconnected monitors retain the local appearance. */ }
  });
}

function initThemeAndCrt() {
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const next = currentTheme === 'dark' ? 'light' : 'dark';
    syncAppearance({theme: next === (systemDark.matches ? 'dark' : 'light') ? 'system' : next});
  });
  systemDark.addEventListener('change', applyAppearance);
  reducedMotion.addEventListener('change', applyAppearance);
  window.addEventListener('storage', event => {
    if (event.key === null || ['theme', 'crt', 'yed1z.motion'].includes(event.key)) { readLocalAppearance(); applyAppearance(); }
  });
  readLocalAppearance();
  applyAppearance();
  syncAppearance();
}

// UTC Clock
function updateClock() {
  const clockEl = document.getElementById('hud-clock-val');
  if (clockEl) {
    const now = new Date();
    clockEl.textContent = now.toUTCString().split(' ')[4] || now.toISOString().slice(11, 19);
  }
}
setInterval(updateClock, 1000);
updateClock();

// ============================================================================
// 2. CHASSIS & SILICON INSPECTOR VIEWPORT SWITCHER
// ============================================================================
function initInspectorSwitcher() {
  const btnCluster = document.getElementById('btn-view-cluster');
  const btnDie = document.getElementById('btn-view-die');
  const imgEl = document.getElementById('inspector-img');
  const hs01 = document.getElementById('hs-node01');
  const hsUsb = document.getElementById('hs-usb4');
  const hs02 = document.getElementById('hs-node02');

  if (!btnCluster || !btnDie || !imgEl) return;

  btnCluster.addEventListener('click', () => {
    currentInspectorView = 'cluster';
    btnCluster.classList.add('active');
    btnDie.classList.remove('active');
    imgEl.style.opacity = '0';
    setTimeout(() => {
      imgEl.src = '/static/assets/strix_halo_dual_cluster.jpg';
      imgEl.style.opacity = '1';
      if (hs01) { hs01.querySelector('.hs-label').textContent = 'NODE 01 (PRIMARY)'; hs01.style.top = '32%'; hs01.style.left = '14%'; }
      if (hsUsb) { hsUsb.querySelector('.hs-label').textContent = 'USB4 INTERCONNECT'; hsUsb.style.top = '58%'; hsUsb.style.left = '32%'; }
      if (hs02) { hs02.querySelector('.hs-label').textContent = 'NODE 02 (WORKER)'; hs02.style.top = '32%'; hs02.style.left = '62%'; }
    }, 150);
  });

  btnDie.addEventListener('click', () => {
    currentInspectorView = 'die';
    btnDie.classList.add('active');
    btnCluster.classList.remove('active');
    imgEl.style.opacity = '0';
    setTimeout(() => {
      imgEl.src = '/static/assets/strix_halo_die_schematic.jpg';
      imgEl.style.opacity = '1';
      if (hs01) { hs01.querySelector('.hs-label').textContent = 'DUAL ZEN 5 CCDs (16 CORES)'; hs01.style.top = '22%'; hs01.style.left = '18%'; }
      if (hsUsb) { hsUsb.querySelector('.hs-label').textContent = '40 CU RDNA 3.5 iGPU'; hsUsb.style.top = '48%'; hsUsb.style.left = '36%'; }
      if (hs02) { hs02.querySelector('.hs-label').textContent = '256-BIT LPDDR5X PHY'; hs02.style.top = '72%'; hs02.style.left = '58%'; }
    }, 150);
  });
}

// ============================================================================
// 3. INTERACTIVE 4D TESSERACT HYPER-PROJECTION CANVAS
// ============================================================================
function init4DTesseract() {
  const canvas = document.getElementById('tesseract-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  // 16 4D Vertices (+-1, +-1, +-1, +-1)
  const vertices = [];
  for (let i = 0; i < 16; i++) {
    vertices.push([
      (i & 1) ? 1 : -1,
      (i & 2) ? 1 : -1,
      (i & 4) ? 1 : -1,
      (i & 8) ? 1 : -1,
    ]);
  }

  // 32 4D Edges (connect vertices differing by exactly 1 bit)
  const edges = [];
  for (let i = 0; i < 16; i++) {
    for (let j = i + 1; j < 16; j++) {
      let diff = 0;
      for (let k = 0; k < 4; k++) {
        if (vertices[i][k] !== vertices[j][k]) diff++;
      }
      if (diff === 1) edges.push([i, j]);
    }
  }

  // Angles of rotation in 4D planes
  let angleXW = 0;
  let angleYW = 0;
  let angleZW = 0;
  let angleXY = 0;

  let mouseX = 0;
  let mouseY = 0;
  let isDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  canvas.addEventListener('mousedown', (e) => {
    isDragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });

  window.addEventListener('mouseup', () => { isDragging = false; });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    angleXY += dx * 0.01;
    angleYW += dy * 0.01;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });

  let lastFrameTime = performance.now();
  let frameCount = 0;
  let fps = 60;
  const fpsEl = document.getElementById('tess-fps');
  const coordsEl = document.getElementById('tesseract-coords');

  function renderTesseract(now) {
    const dt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    frameCount++;

    if (frameCount % 30 === 0 && fpsEl) {
      fps = Math.round(1 / (dt || 0.016));
      fpsEl.textContent = `${fps} FPS`;
    }

    // Auto-rotation speed ramps up if in-flight inference is happening
    const speedMultiplier = (lastTelemetry && lastTelemetry.in_flight > 0) ? 2.5 : 1.0;
    if (crtActive) {
      angleXW += 0.012 * speedMultiplier;
      angleZW += 0.008 * speedMultiplier;
    }

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    // Coordinate readout
    if (coordsEl && frameCount % 10 === 0) {
      coordsEl.textContent = `W: ${(Math.cos(angleXW)).toFixed(3)} | X: ${(Math.sin(angleXY)).toFixed(3)} | Y: ${(Math.cos(angleYW)).toFixed(3)} | Z: ${(Math.sin(angleZW)).toFixed(3)}`;
    }

    // Transform 4D vertices through 4D rotation matrices
    const cosXW = Math.cos(angleXW), sinXW = Math.sin(angleXW);
    const cosZW = Math.cos(angleZW), sinZW = Math.sin(angleZW);
    const cosXY = Math.cos(angleXY), sinXY = Math.sin(angleXY);
    const cosYW = Math.cos(angleYW), sinYW = Math.sin(angleYW);

    const projected2D = [];

    for (let i = 0; i < 16; i++) {
      let [x, y, z, w] = vertices[i];

      // Rotate in XW plane
      let x1 = x * cosXW - w * sinXW;
      let w1 = x * sinXW + w * cosXW;

      // Rotate in ZW plane
      let z2 = z * cosZW - w1 * sinZW;
      let w2 = z * sinZW + w1 * cosZW;

      // Rotate in XY plane
      let x3 = x1 * cosXY - y * sinXY;
      let y3 = x1 * sinXY + y * cosXY;

      // Rotate in YW plane
      let y4 = y3 * cosYW - w2 * sinYW;
      let w4 = y3 * sinYW + w2 * cosYW;

      // Perspective projection 4D -> 3D (distance d = 2.4)
      const dist4D = 2.4;
      const factor4D = 1 / (dist4D - w4);
      let p3X = x3 * factor4D;
      let p3Y = y4 * factor4D;
      let p3Z = z2 * factor4D;

      // Perspective projection 3D -> 2D
      const dist3D = 3.2;
      const factor3D = 1 / (dist3D - p3Z);
      const scale = 220;

      const screenX = width / 2 + p3X * factor3D * scale;
      const screenY = height / 2 + p3Y * factor3D * scale;

      projected2D.push({ x: screenX, y: screenY, w: w4, depth: p3Z });
    }

    // Draw Edges
    const isDark = currentTheme === 'dark';
    ctx.lineWidth = 1.2;

    for (let i = 0; i < edges.length; i++) {
      const [u, v] = edges[i];
      const p1 = projected2D[u];
      const p2 = projected2D[v];

      const avgW = (p1.w + p2.w) / 2;
      const alpha = Math.max(0.2, Math.min(1.0, 0.6 + avgW * 0.35));

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);

      if (avgW > 0) {
        ctx.strokeStyle = isDark ? `rgba(0, 242, 254, ${alpha})` : `rgba(2, 132, 199, ${alpha})`;
      } else {
        ctx.strokeStyle = isDark ? `rgba(192, 132, 252, ${alpha})` : `rgba(147, 51, 234, ${alpha})`;
      }
      ctx.stroke();
    }

    // Draw Glowing Vertex Nodes
    for (let i = 0; i < projected2D.length; i++) {
      const p = projected2D[i];
      const r = Math.max(1.8, 3.2 + p.w * 1.5);

      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = p.w > 0 ? (isDark ? '#00ff88' : '#059669') : (isDark ? '#ffb000' : '#d97706');
      ctx.fill();
    }

    requestAnimationFrame(renderTesseract);
  }

  requestAnimationFrame(renderTesseract);
}

// ============================================================================
// 4. Analog gauges
function drawAnalogDial(canvasId, value, minVal, maxVal, unit, warnVal, critVal) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const center = size / 2;
  const radius = center - 10;

  ctx.clearRect(0, 0, size, size);

  const startAngle = (135 * Math.PI) / 180;
  const endAngle = (405 * Math.PI) / 180;
  const totalSweep = endAngle - startAngle;

  const isDark = currentTheme === 'dark';

  // Outer Bezel Ring
  ctx.beginPath();
  ctx.arc(center, center, radius, 0, Math.PI * 2);
  ctx.strokeStyle = isDark ? '#1e293b' : '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Background Inactive Arc
  ctx.beginPath();
  ctx.arc(center, center, radius - 6, startAngle, endAngle);
  ctx.strokeStyle = isDark ? '#0f172a' : '#e2e8f0';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Active Value Normalized
  const clampedVal = Math.max(minVal, Math.min(maxVal, value));
  const pct = (clampedVal - minVal) / (maxVal - minVal);
  const currentAngle = startAngle + pct * totalSweep;

  // Color selection
  let arcColor = isDark ? '#00ff88' : '#059669';
  if (value >= critVal) arcColor = isDark ? '#ff3366' : '#e11d48';
  else if (value >= warnVal) arcColor = isDark ? '#ffb000' : '#d97706';

  if (Number.isFinite(value)) {
    ctx.beginPath();
    ctx.arc(center, center, radius - 6, startAngle, currentAngle);
    ctx.strokeStyle = arcColor;
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  // Tick Marks (8 major ticks)
  for (let i = 0; i <= 8; i++) {
    const tickPct = i / 8;
    const tickAngle = startAngle + tickPct * totalSweep;
    const cosA = Math.cos(tickAngle);
    const sinA = Math.sin(tickAngle);

    const r1 = radius - 11;
    const r2 = radius - 16;

    ctx.beginPath();
    ctx.moveTo(center + cosA * r1, center + sinA * r1);
    ctx.lineTo(center + cosA * r2, center + sinA * r2);
    ctx.strokeStyle = isDark ? '#475569' : '#94a3b8';
    ctx.lineWidth = i % 2 === 0 ? 1.5 : 1;
    ctx.stroke();
  }

  // A missing tachometer leaves the scale visible without a needle.
  if (!Number.isFinite(value)) return;

  // Rotating Needle Pointer
  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(currentAngle + Math.PI / 2);

  // Needle Body
  ctx.beginPath();
  ctx.moveTo(-3, 0);
  ctx.lineTo(0, -(radius - 12));
  ctx.lineTo(3, 0);
  ctx.closePath();
  ctx.fillStyle = arcColor;
  ctx.fill();

  // Needle Hub
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
  ctx.fill();
  ctx.restore();
}

// ============================================================================
// 6. SEGMENTED LED VU-METERS (20 RECTANGULAR PIPS)
// ============================================================================
function renderLedBar(containerId, pct) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const totalPips = 20;
  const activePips = Math.round((pct / 100) * totalPips);

  let html = '';
  for (let i = 0; i < totalPips; i++) {
    if (i < activePips) {
      if (i < 14) html += '<span class="vu-pip lit-green"></span>';
      else if (i < 17) html += '<span class="vu-pip lit-amber"></span>';
      else html += '<span class="vu-pip lit-red"></span>';
    } else {
      html += '<span class="vu-pip"></span>';
    }
  }
  container.innerHTML = html;
}

// ============================================================================
// 7. RETRO CANVAS BAR CHART (DAILY TOKENS)
// ============================================================================
function renderTokensChart(daily) {
  const canvas = document.getElementById('tokens-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = rect.width;
  const height = rect.height;

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.scale(dpr, dpr);

  ctx.clearRect(0, 0, width, height);

  const dates = Object.keys(daily).sort();
  if (dates.length === 0) {
    ctx.fillStyle = currentTheme === 'dark' ? '#64748b' : '#94a3b8';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(currentLang === 'it' ? 'Nessun consumo di token registrato' : 'No token usage recorded', width / 2, height / 2);
    return;
  }

  const series = dates.map(day => ClassicHud.dailyBreakdown(daily[day]));
  const maxTokens = Math.max(1, ...series.map(parts => parts.reduce((sum, value) => sum + value, 0))) * 1.1;
  const paddingLeft = 45;
  const paddingRight = 15;
  const paddingTop = 20;
  const paddingBottom = 30;
  const chartW = width - paddingLeft - paddingRight;
  const chartH = height - paddingTop - paddingBottom;

  const isDark = currentTheme === 'dark';
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.06)';
  const textColor = isDark ? '#64748b' : '#94a3b8';

  // Grid Lines
  ctx.lineWidth = 1;
  ctx.font = '9px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle = textColor;

  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i++) {
    const y = paddingTop + chartH - (i / gridSteps) * chartH;
    const val = Math.round((i / gridSteps) * maxTokens);
    ctx.beginPath();
    ctx.strokeStyle = gridColor;
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(width - paddingRight, y);
    ctx.stroke();
    ctx.fillText(formatNumber(val), paddingLeft - 6, y + 3);
  }

  // Draw Bars
  const slotW = chartW / dates.length;
  const barW = Math.max(1, Math.min(34, slotW * 0.65));

  dates.forEach((dateStr, i) => {
    const x = Math.round(paddingLeft + i * slotW + (slotW - barW) / 2);
    const colors = isDark ? ['#00f2fe','#c084fc','#00ff88','#ffb000'] : ['#0284c7','#9333ea','#059669','#b45309'];
    let baseline = paddingTop + chartH;
    series[i].forEach((tokens,index) => {
      const h = chartH*tokens/maxTokens;
      baseline -= h;
      ctx.fillStyle = colors[index];
      if (h > 0) ctx.fillRect(x,baseline,barW,h);
    });

    // Date Label
    ctx.fillStyle = textColor;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const shortDate = dateStr.slice(5);
    if (i % Math.max(1, Math.ceil(44 / slotW)) === 0) ctx.fillText(shortDate, x + barW / 2, height - paddingBottom + 14);
  });
}

// ============================================================================
// 8. TELEMETRY DATA POLLER & HUD UPDATE ENGINE
// ============================================================================
function retainPublicTelemetry(data) {
  return data && {...data, links: (data.links || []).map(({address,subnet,...reading}) => reading),
    stats: {...data.stats, recent_sessions: []}};
}

async function fetchTelemetry() {
  const revision = feedRevision;
  if (fetchingRevision === revision) return;
  fetchingRevision = revision;
  try {
    const options = { cache: 'no-store', credentials: publicMonitorOnly ? 'omit' : 'same-origin', signal: AbortSignal.timeout(8000) };
    if (!publicMonitorOnly && currentAdminToken) {
      options.credentials = 'omit';
      options.headers = { Authorization: `Bearer ${currentAdminToken}` };
    }
    const res = await fetch('/api/telemetry', options);
    if (revision !== feedRevision) return;
    if (res.status === 401 || res.status === 403) { lastTelemetry = null; ClassicHud.forgetNetwork(); }
    if (!res.ok) throw Error('Telemetry unavailable');
    const snapshot = await res.json();
    if (revision !== feedRevision) return;
    lastTelemetry = publicMonitorOnly ? retainPublicTelemetry(snapshot) : snapshot;
    feedConnected = true;
  } catch {
    if (revision !== feedRevision) return;
    feedConnected = false;
    lastTelemetry = retainPublicTelemetry(lastTelemetry);
  } finally {
    if (fetchingRevision === revision) fetchingRevision = null;
  }
  updateHUD(lastTelemetry || {});
}

function updateHUD(data) {
  const engines = data.engines || [];
  setText('control-status-pill', feedConnected ? 'ONLINE' : 'OFFLINE');
  document.getElementById('control-status-pill').className = 'alert-pill-retro alert-'+(feedConnected ? 'healthy' : 'warn');
  ClassicHud.readings(data,currentLang,feedConnected,drawAnalogDial,renderLedBar);
  updateMatrixButtons(feedConnected ? data : {});
  setText('cfs-active-summary', engines.map(e=>e.label+' · '+ClassicHud.engineLabel(e,currentLang,feedConnected,data.server_time)).join(' | ') || '—');
  renderTokensChart(data.stats?.daily_tokens || {});
  renderSessionsTable(data.stats?.recent_sessions || []);
}

function updateMatrixButtons(data) {
  const strixDs = document.getElementById('btn-switch-strix-ds41');
  const strixQw = document.getElementById('btn-switch-strix-qwen');
  const airQw = document.getElementById('btn-switch-air-qwen');
  const airDs = document.getElementById('btn-switch-air-ds41');
  const airGlm = document.getElementById('btn-switch-air-glm');

  if (strixDs) strixDs.classList.toggle('active', data.active_strix === 'deepseek');
  if (strixQw) strixQw.classList.toggle('active', data.active_strix === 'qwen');
  if (airQw) airQw.classList.toggle('active', data.active_aireward === 'qwen38-strata');
  if (airDs) airDs.classList.toggle('active', data.active_aireward === 'ds41-strata');
  if (airGlm) airGlm.classList.toggle('active', data.active_aireward === 'glm-5.3-flash' || data.active_aireward === 'glm');

  const summary = document.getElementById('cfs-active-summary');
  if (summary) {
    const s1 = data.active_strix ? data.active_strix.toUpperCase() : 'STANDBY';
    const s2 = data.active_aireward ? data.active_aireward.toUpperCase() : 'STANDBY';
    summary.textContent = `STRIX: ${s1} | AIREWARD: ${s2}`;
  }
}

// ============================================================================
// ADMIN AUTHENTICATION & ACCESS CONTROL
// ============================================================================
const ADMIN_STORAGE_KEY = 'yed1z_admin_token';
let currentAdminToken = null;
let pendingSwitchAction = null;

function isAdminUnlocked() {
  return Boolean(currentAdminToken && currentAdminToken.trim().length > 0);
}

function setAdminUnlocked(unlocked, token = null) {
  currentAdminToken = unlocked && token ? token.trim() : null;
  if (unlocked && currentAdminToken) {
    publicMonitorOnly = false;
    sessionStorage.removeItem(MONITOR_LOCK_KEY);
    feedRevision++;
    sessionStorage.setItem(ADMIN_STORAGE_KEY, currentAdminToken);
    syncAppearance();
    fetchTelemetry();
  } else {
    sessionStorage.removeItem(ADMIN_STORAGE_KEY);
  }

  // Update Auth Badge Pill
  const badgePill = document.getElementById('admin-badge-pill');
  const badgeIcon = document.getElementById('badge-lock-icon');
  const badgeText = document.getElementById('badge-auth-text');
  const btnAuthLabel = document.getElementById('btn-auth-label');

  if (badgePill) {
    badgePill.className = `admin-badge-pill ${unlocked ? 'admin' : 'guest'}`;
  }
  if (badgeIcon) {
    badgeIcon.textContent = unlocked ? '🔓' : '🔒';
  }
  const dict = I18N[currentLang] || I18N.it;
  if (badgeText) {
    badgeText.textContent = unlocked ? dict.admin_text : dict.guest_text;
  }
  if (btnAuthLabel) {
    btnAuthLabel.textContent = unlocked ? dict.btn_lock : dict.btn_unlock;
  }

  // Update Switch buttons lock state and tags
  const btnIds = [
    { id: 'btn-switch-strix-ds41', tag: 'lock-tag-strix-ds41' },
    { id: 'btn-switch-strix-qwen', tag: 'lock-tag-strix-qwen' },
    { id: 'btn-switch-air-qwen', tag: 'lock-tag-air-qwen' },
    { id: 'btn-switch-air-ds41', tag: 'lock-tag-air-ds41' },
    { id: 'btn-switch-air-glm', tag: 'lock-tag-air-glm' }
  ];

  btnIds.forEach(({ id, tag }) => {
    const btn = document.getElementById(id);
    const tagEl = document.getElementById(tag);
    if (btn) {
      if (unlocked) {
        btn.classList.remove('is-locked');
      } else {
        btn.classList.add('is-locked');
      }
    }
    if (tagEl) {
      tagEl.textContent = unlocked ? '⚡' : '🔒';
    }
  });
}

async function verifySavedAdminToken() {
  const token = sessionStorage.getItem(ADMIN_STORAGE_KEY);
  if (!token || publicMonitorOnly) {
    setAdminUnlocked(false);
    return;
  }
  const revision = feedRevision;
  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: '{}'
    });
    const data = await res.json();
    if (revision !== feedRevision) return;
    if (res.ok && data.ok) {
      setAdminUnlocked(true, token);
    } else {
      setAdminUnlocked(false);
    }
  } catch (e) {
    if (revision === feedRevision) setAdminUnlocked(false);
  }
}

function handleAuthToggleClick() {
  if (isAdminUnlocked()) {
    lockAdminSession();
  } else {
    openAdminModal();
  }
}

function lockAdminSession() {
  publicMonitorOnly = true;
  sessionStorage.setItem(MONITOR_LOCK_KEY,'true');
  feedRevision++;
  appearanceRevision++;
  setAdminUnlocked(false);
  lastTelemetry = retainPublicTelemetry(lastTelemetry);
  updateHUD(lastTelemetry || {});
  fetchTelemetry();
}

function openAdminModal(pendingAction = null) {
  pendingSwitchAction = pendingAction;
  const overlay = document.getElementById('admin-modal-overlay');
  const input = document.getElementById('admin-key-input');
  const msg = document.getElementById('admin-modal-msg');

  if (msg) {
    msg.style.display = 'none';
    msg.textContent = '';
    msg.className = 'modal-status-msg';
  }
  if (input) {
    input.value = '';
    ClassicHud.operatorDialogIcons(document, currentLang, false);
  }
  if (overlay) {
    overlay.style.display = 'flex';
  }
  if (input) {
    setTimeout(() => input.focus(), 60);
  }
}

function closeAdminModal() {
  const overlay = document.getElementById('admin-modal-overlay');
  if (overlay) {
    overlay.style.display = 'none';
  }
  pendingSwitchAction = null;
}

function toggleKeyVisibility() {
  const input = document.getElementById('admin-key-input');
  if (input) ClassicHud.operatorDialogIcons(document, currentLang, input.type === 'password');
}

async function submitAdminAuth() {
  const input = document.getElementById('admin-key-input');
  const msg = document.getElementById('admin-modal-msg');
  const submitBtn = document.getElementById('btn-submit-auth');
  if (!input) return;

  const keyVal = input.value.trim();
  if (!keyVal) {
    if (msg) {
      msg.style.display = 'block';
      msg.className = 'modal-status-msg error';
      msg.textContent = '⚠️ Inserisci la chiave amministratore.';
    }
    input.focus();
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="btn-bracket">[</span> VERIFYING... <span class="btn-bracket">]</span>';
  }

  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${keyVal}`
      },
      body: '{}'
    });

    const data = await res.json();
    if (res.ok && data.ok) {
      if (msg) {
        msg.style.display = 'block';
        msg.className = 'modal-status-msg success';
        msg.textContent = '✅ ACCESSO AUTORIZZATO. PRIVILEGI AMMINISTRATORE ATTIVATI.';
      }
      setAdminUnlocked(true, keyVal);
      const actionToExecute = pendingSwitchAction;
      pendingSwitchAction = null;

      setTimeout(() => {
        closeAdminModal();
        if (actionToExecute) {
          switchModel(actionToExecute.target, actionToExecute.model);
        }
      }, 500);
    } else {
      if (msg) {
        msg.style.display = 'block';
        msg.className = 'modal-status-msg error';
        msg.textContent = '❌ CHIAVE AMMINISTRATORE NON VALIDA.';
      }
      input.focus();
      input.select();
    }
  } catch (err) {
    if (msg) {
      msg.style.display = 'block';
      msg.className = 'modal-status-msg error';
      msg.textContent = '❌ ERRORE DI COMUNICAZIONE COL GATEWAY.';
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<span class="btn-bracket">[</span> 🔓 AUTHORIZE OPERATOR <span class="btn-bracket">]</span>';
    }
  }
}

async function switchModel(target, model) {
  if (!isAdminUnlocked()) {
    openAdminModal({ target, model });
    return;
  }

  const pill = document.getElementById('control-status-pill');
  const summary = document.getElementById('cfs-active-summary');
  if (pill) {
    pill.className = 'alert-pill-retro alert-warn';
    pill.textContent = 'SWITCHING...';
  }
  if (summary) {
    summary.textContent = `SWITCHING ${target.toUpperCase()} -> ${model.toUpperCase()}...`;
  }

  const btnId = target === 'strix' 
    ? (model === 'deepseek' ? 'btn-switch-strix-ds41' : 'btn-switch-strix-qwen')
    : (model === 'deepseek' ? 'btn-switch-air-ds41' : (model === 'glm' ? 'btn-switch-air-glm' : 'btn-switch-air-qwen'));
  const btn = document.getElementById(btnId);
  if (btn) btn.classList.add('loading');

  try {
    const res = await fetch('/api/switch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${currentAdminToken}`
      },
      body: JSON.stringify({ target, model, admin_key: currentAdminToken })
    });

    if (res.status === 401) {
      lockAdminSession();
      openAdminModal({ target, model });
      if (pill) {
        pill.className = 'alert-pill-retro alert-crit';
        pill.textContent = 'AUTH REQ';
      }
      return;
    }

    const data = await res.json();
    if (data.ok) {
      if (pill) {
        pill.className = 'alert-pill-retro alert-healthy';
        pill.textContent = 'SWITCH OK';
      }
    } else {
      if (pill) {
        pill.className = 'alert-pill-retro alert-crit';
        pill.textContent = 'SWITCH ERR';
      }
    }
  } catch (err) {
    console.error('Switch error:', err);
    if (pill) {
      pill.className = 'alert-pill-retro alert-crit';
      pill.textContent = 'COMM ERR';
    }
  } finally {
    if (btn) btn.classList.remove('loading');
    setTimeout(fetchTelemetry, 1500);
  }
}

function renderSessionsTable(sessions) {
  const tbody = document.getElementById('sessions-tbody');
  if (!tbody) return;

  if (!sessions || sessions.length === 0) {
    const row = document.createElement('tr'), cell = document.createElement('td');
    cell.colSpan = 9; cell.textContent = currentLang === 'it' ? 'Nessuna sessione personale visibile.' : 'No personal sessions visible.';
    row.append(cell); tbody.replaceChildren(row);
    return;
  }

  tbody.replaceChildren(...sessions.slice(0,15).map(s => {
    const row=document.createElement('tr');
    for (const value of [s.time,s.user,s.app,s.model,s.prompt,s.gen,s.duration,s.velocity,s.status]) {
      const cell=document.createElement('td');cell.textContent=value ?? '—';row.append(cell);
    }
    return row;
  }));
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function formatNumber(num) {
  return new Intl.NumberFormat('en-US').format(num);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ============================================================================
// INITIALIZATION
// ============================================================================
// RC1 shared project links originally used the home page; keep those bookmarks working.
function openLinkedProject() {
  const { pathname, hash } = window.location;
  if ((pathname === '/' || pathname === '/index.html') && new URLSearchParams(hash.slice(1)).get('project')) {
    window.location.replace('/control' + hash);
    return true;
  }
  return false;
}

window.addEventListener('hashchange', openLinkedProject);
document.addEventListener('DOMContentLoaded', () => {
  if (openLinkedProject()) return;
  initThemeAndCrt();
  initLanguage();
  initInspectorSwitcher();
  init4DTesseract();
  for (const mode of ['throughput','network']) {
    document.getElementById('scope-'+mode).addEventListener('click', () => {
      ClassicHud.chooseScope(mode); updateHUD(lastTelemetry || {});
    });
  }
  ClassicHud.readings({},currentLang,false,drawAnalogDial,renderLedBar);
  verifySavedAdminToken();

  // Escape key closes admin modal
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAdminModal();
    }
  });

  // Initial fetch and 2-second telemetry loop
  fetchTelemetry();
  setInterval(fetchTelemetry, 2000);

  window.addEventListener('resize', () => {
    if (lastTelemetry && lastTelemetry.stats) {
      updateHUD(lastTelemetry);
    }
  });
});
