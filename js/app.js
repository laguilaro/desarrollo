// docx: unpkg primario, jsdelivr como fallback automático
(function(){
  function tryLoad(src, fallback) {
    var s = document.createElement('script');
    s.src = src;
    s.onerror = function() {
      if (fallback) {
        console.warn('[HCT] docx CDN falló (' + src + '), intentando alternativa...');
        var s2 = document.createElement('script');
        s2.src = fallback;
        s2.onerror = function(){ console.error('[HCT] Ambos CDN fallaron. Sin internet?'); };
        document.head.appendChild(s2);
      }
    };
    document.head.appendChild(s);
  }
  tryLoad(
    'https://unpkg.com/docx@8.5.0/build/index.umd.js',
    'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js'
  );
})();

// ═══════════════════════════════════════════════════════════
// FIREBASE (Auth + Firestore) — base de datos real de HCT Manager
// ═══════════════════════════════════════════════════════════
const firebaseConfig = {
  apiKey: "AIzaSyCbqiKJ0Ai5or-F0A0f38RxaRlRxvlR0Yc",
  authDomain: "hcpl-manager-ddd87.firebaseapp.com",
  projectId: "hcpl-manager-ddd87",
  storageBucket: "hcpl-manager-ddd87.firebasestorage.app",
  messagingSenderId: "320745455373",
  appId: "1:320745455373:web:5fb57016ace236bac07a44"
};
let fbAuth = null, fbDb = null, fbUid = null, fsSyncTimer = null;
try{
  firebase.initializeApp(firebaseConfig);
  // App Check (anti-abuso): impide que usen tu API de Firestore/Storage desde fuera de la app.
  // INERTE hasta que pegues tu clave de sitio reCAPTCHA v3 y actives Enforce en Firebase Console.
  const APPCHECK_SITE_KEY = '6LcAIJgtAAAAADD3pGjfVh4Pw53OXVXitxgX86XW'; // <-- pegar aca la clave de sitio (reCAPTCHA v3) de Firebase Console -> App Check
  if (APPCHECK_SITE_KEY) {
    try { firebase.appCheck().activate(APPCHECK_SITE_KEY, true); }
    catch(e){ console.warn('[HCT] App Check no se pudo activar:', e); }
  }
  fbAuth = firebase.auth();
  fbDb = firebase.firestore();
  // Si el navegador ya tenía una sesión de Firebase persistida (recarga de página), restaurarla sin pedir login de nuevo
  fbAuth.onAuthStateChanged(user=>{
    if(user && !fbUid){ fbUid = user.uid; loadFromFirestore(); }
  });
}catch(e){ console.error('[HCT] Error inicializando Firebase:', e); }

function fsDocRef(){ return (fbDb && fbUid) ? fbDb.collection('hcpl_users').doc(fbUid) : null; }

// Se llama cada vez que se guarda algo local (patients/config/allowed). Debounce 600ms para no saturar Firestore.
function scheduleFsSync(){
  const ref = fsDocRef(); if(!ref) return;
  clearTimeout(fsSyncTimer);
  fsSyncTimer = setTimeout(()=>{
    ref.set({
      patients: Store.getPatients(),
      config: Store.getConfig(),
      allowed: Store.getAllowedUsers(),
      updated_at: new Date().toISOString()
    }, {merge:true})
    .then(()=> updateSyncStatus(true))
    .catch(e=>{ console.error('[HCT] Error sincronizando con Firestore:', e); updateSyncStatus(false, e.message); });
  }, 600);
}

// Trae el documento del usuario autenticado desde Firestore y pisa la copia local (Firestore es la fuente de verdad al iniciar sesión)
async function loadFromFirestore(){
  const ref = fsDocRef(); if(!ref) return;
  try{
    const snap = await ref.get();
    if(snap.exists){
      const d = snap.data();
      if(d.patients) Store._setPatientsLocal(d.patients);
      if(d.config)   Store._setConfigLocal(d.config);
      if(d.allowed && d.allowed.length) Store._setAllowedLocal(d.allowed);
      toast('Datos sincronizados desde la base de datos ✓','success');
    } else {
      // Primer login de este usuario en Firestore: subir lo que ya tenga localmente
      scheduleFsSync();
    }
    updateSyncStatus(true);
    if(typeof renderPatients==='function') renderPatients();
  }catch(e){
    console.error('[HCT] Error cargando desde Firestore:', e);
    updateSyncStatus(false, e.message);
    toast('No se pudo sincronizar con la base de datos: '+e.message,'error');
  }
}

// Puente: reusa el mismo id_token que ya entrega el botón de Google (GIS) para autenticar contra Firebase
function signInToFirebase(idToken){
  if(!fbAuth){ toast('Firebase no está inicializado','warn'); return Promise.resolve(); }
  const credential = firebase.auth.GoogleAuthProvider.credential(idToken);
  return fbAuth.signInWithCredential(credential).then(userCred=>{
    fbUid = userCred.user.uid;
    return loadFromFirestore();
  }).catch(e=>{
    console.error('[HCT] Error de autenticación Firebase:', e);
    updateSyncStatus(false, e.message);
    toast('Sesión iniciada, pero la base de datos en la nube no está disponible: '+e.message,'warn');
  });
}

function updateSyncStatus(ok, errMsg){
  const el = document.getElementById('fsSyncText');
  if(!el) return;
  if(ok){ el.textContent = 'BD: sincronizado ✓'; el.style.color = '#8fd19e'; }
  else{ el.textContent = 'BD: sin conexión'; el.style.color = '#f0ad4e'; el.title = errMsg||''; }
}


// STORAGE
// ═══════════════════════════════════════════════════════════
const Store = {
  getPatients:      () => { try { return JSON.parse(localStorage.getItem('hcpl_patients')||'{}'); } catch { return {}; } },
  savePatients:     p  => { localStorage.setItem('hcpl_patients', JSON.stringify(p)); scheduleFsSync(); },
  getConfig:        () => { try { return JSON.parse(localStorage.getItem('hcpl_config')||'{}'); } catch { return {}; } },
  saveConfig:       c  => { localStorage.setItem('hcpl_config', JSON.stringify(c)); scheduleFsSync(); },
  getAllowedUsers:   () => { try { return JSON.parse(localStorage.getItem('hcpl_allowed')||'[]'); } catch { return []; } },
  saveAllowedUsers: u  => { localStorage.setItem('hcpl_allowed', JSON.stringify(u)); scheduleFsSync(); },
  getCurrentUser:   () => { try { return JSON.parse(sessionStorage.getItem('hcpl_user')||'null'); } catch { return null; } },
  saveCurrentUser:  u  => sessionStorage.setItem('hcpl_user', JSON.stringify(u)),
  clearCurrentUser: () => sessionStorage.removeItem('hcpl_user'),
  // Setters "silenciosos": escriben solo en localStorage sin disparar sync hacia Firestore.
  // Se usan al RECIBIR datos desde Firestore (loadFromFirestore), para no reenviar de inmediato lo que se acaba de traer.
  _setPatientsLocal: p => localStorage.setItem('hcpl_patients', JSON.stringify(p)),
  _setConfigLocal:   c => localStorage.setItem('hcpl_config', JSON.stringify(c)),
  _setAllowedLocal:  u => localStorage.setItem('hcpl_allowed', JSON.stringify(u)),
};

// ═══════════════════════════════════════════════════════════
// STATE
// ═══════════════════════════════════════════════════════════
let currentDni   = null;
let accessToken  = null;
let alergiasList = [];
let currentStep  = 1;
let editDni = null; // DNI en edición (null = alta nueva)

// ═══════════════════════════════════════════════════════════
// TOAST
// ═══════════════════════════════════════════════════════════
function toast(msg, type='info') {
  const icons = { info:'info-circle', success:'check-circle', error:'x-circle', warn:'exclamation-circle' };
  const el = document.createElement('div');
  el.className = 'my-toast ' + type;
  el.innerHTML = `<i class="bi bi-${icons[type]||'info-circle'}"></i> ${esc(msg)}`;
  document.getElementById('toastArea').appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

// ═══════════════════════════════════════════════════════════
// AUTH — LOGIN
// ═══════════════════════════════════════════════════════════
function parseJwt(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    return JSON.parse(decodeURIComponent(atob(base64).split('').map(c=>'%'+('00'+c.charCodeAt(0).toString(16)).slice(-2)).join('')));
  } catch { return {}; }
}

function handleGoogleLogin(response) {
  const payload = parseJwt(response.credential);
  const email   = payload.email || '';
  const name    = payload.name  || email;
  const picture = payload.picture || '';

  if (!email) { toast('No se pudo obtener el email de Google', 'error'); return; }

  const allowed = Store.getAllowedUsers();

  if (allowed.length === 0) {
    // Primera vez: el primer usuario se convierte en admin
    allowed.push(email);
    Store.saveAllowedUsers(allowed);
    Store.saveCurrentUser({ email, name, picture });
    toast(`Bienvenido, ${name}. Cuenta registrada como administrador.`, 'success');
    showApp();
    renderAuthorizedUsers();
    signInToFirebase(response.credential);
  } else if (allowed.map(e=>e.toLowerCase()).includes(email.toLowerCase()) ) {
    Store.saveCurrentUser({ email, name, picture });
    showApp();
    signInToFirebase(response.credential);
  } else {
    document.getElementById('googleBtnDiv').style.display = 'none';
    document.getElementById('accessDeniedBox').style.display = 'block';
    document.getElementById('accessDeniedMsg').textContent =
      `La cuenta ${email} no está autorizada para acceder a esta app.`;
  }
}

function resetLogin() {
  document.getElementById('accessDeniedBox').style.display = 'none';
  document.getElementById('googleBtnDiv').style.display = '';
  if (typeof google !== 'undefined') google.accounts.id.disableAutoSelect();
}

function logout() {
  if (!confirm('¿Cerrar sesión?')) return;
  Store.clearCurrentUser();
  accessToken = null;
  fbUid = null;
  if (fbAuth) fbAuth.signOut().catch(()=>{});
  if (typeof google !== 'undefined') google.accounts.id.disableAutoSelect();
  showLoginScreen();
}

function toggleSidebar(force){
  const sb=document.getElementById('appSidebar'), ov=document.getElementById('sbOverlay');
  const open=(typeof force==='boolean')?force:!sb.classList.contains('open');
  sb.classList.toggle('open',open); ov.classList.toggle('show',open);
}
function showLoginScreen() {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('appSidebar').style.display = 'none';
  document.getElementById('appMain').style.display = 'none';
  document.getElementById('menuToggle').style.display = 'none';
  toggleSidebar(false);
  document.getElementById('accessDeniedBox').style.display = 'none';
  initGIS();
}

function showApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('appSidebar').style.display = '';
  document.getElementById('appMain').style.display = '';
  document.getElementById('menuToggle').style.display = '';
  updateUserUI();
  updateDriveStatus(!!accessToken);
  renderPatients();
}

function updateUserUI() {
  const u = Store.getCurrentUser();
  if (!u) return;
  document.getElementById('sbUserName').textContent  = u.name  || u.email;
  document.getElementById('sbUserEmail').textContent = u.email || '';
  const avatarEl = document.getElementById('sbAvatarImg');
  if (u.picture) {
    avatarEl.innerHTML = `<img src="${esc(u.picture)}" class="sb-avatar" referrerpolicy="no-referrer">`;
  } else {
    const initials = (u.name || u.email || '?').split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase();
    avatarEl.innerHTML = `<div class="sb-avatar-text">${esc(initials)}</div>`;
  }
}

// ═══════════════════════════════════════════════════════════
// GIS INITIALIZATION
// ═══════════════════════════════════════════════════════════
// Client ID de Google precargado por la plataforma (identificador publico, no es un secreto).
// Si esta seteado, el usuario NO ve la pantalla de "Configuracion inicial requerida".
const DEFAULT_GOOGLE_CLIENT_ID = '182030313978-03ommo86k774hrqh7j4fb6ck7k8d9m1e.apps.googleusercontent.com';
// Escapa HTML para prevenir XSS almacenado (OWASP A03) al inyectar datos de usuario en innerHTML.
const esc = (s) => String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let gisReady = false;
function initGIS() {
  const cfg = Store.getConfig();
  // Semilla silenciosa: si no hay Client ID guardado, usar el precargado de la plataforma.
  if (!cfg.google_client_id && DEFAULT_GOOGLE_CLIENT_ID) {
    cfg.google_client_id = DEFAULT_GOOGLE_CLIENT_ID;
    Store._setConfigLocal(cfg);
  }
  if (!cfg.google_client_id) {
    document.getElementById('setupBox').style.display = '';
    document.getElementById('googleBtnDiv').style.display = 'none';
    document.getElementById('signInHint').style.display = 'none';
    return;
  }
  document.getElementById('setupBox').style.display = 'none';

  if (typeof google === 'undefined' || !google.accounts) {
    setTimeout(initGIS, 600);
    return;
  }
  if (gisReady) {
    document.getElementById('googleBtnDiv').style.display = '';
    document.getElementById('signInHint').style.display = '';
    return;
  }
  try {
    google.accounts.id.initialize({
      client_id: cfg.google_client_id,
      callback: handleGoogleLogin,
      auto_select: false,
    });
    google.accounts.id.renderButton(
      document.getElementById('googleBtnDiv'),
      { theme: 'outline', size: 'large', width: 280, locale: 'es', text: 'signin_with' }
    );
    document.getElementById('googleBtnDiv').style.display = '';
    document.getElementById('signInHint').style.display = '';
    gisReady = true;
  } catch(e) {
    toast('Error al inicializar Google Sign-In: ' + e.message, 'error');
  }
}

function saveInitialConfig() {
  const clientId  = document.getElementById('setupClientId').value.trim();
  const driveUrl  = document.getElementById('setupDriveUrl').value.trim();
  if (!clientId) { toast('Ingresá el Client ID', 'warn'); return; }
  const cfg = Store.getConfig();
  cfg.google_client_id = clientId;
  if (driveUrl) {
    cfg.drive_folder_url = driveUrl;
    const m = driveUrl.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (m) cfg.drive_folder_id = m[1];
  }
  Store.saveConfig(cfg);
  gisReady = false;
  initGIS();
  toast('Configuración guardada', 'success');
}

// ═══════════════════════════════════════════════════════════
// AUTHORIZED USERS MANAGEMENT
// ═══════════════════════════════════════════════════════════
function renderAuthorizedUsers() {
  const users   = Store.getAllowedUsers();
  const current = Store.getCurrentUser();
  const el = document.getElementById('authorizedUsersList');
  if (!el) return;
  if (!users.length) {
    el.innerHTML = '<p class="text-muted small">Sin cuentas autorizadas. El primer usuario que inicie sesión será el administrador.</p>';
    return;
  }
  el.innerHTML = users.map((email, i) => `
    <div class="user-item">
      <i class="bi bi-person-circle text-primary" style="font-size:20px"></i>
      <span class="u-email">${esc(email)}</span>
      ${i === 0 ? '<span class="u-badge admin">Admin</span>' : '<span class="u-badge">Usuario</span>'}
      ${email !== (current && current.email) ? `<button class="btn btn-outline-danger btn-sm" onclick="removeAuthorizedUser('${email}')"><i class="bi bi-trash"></i></button>` : '<span class="badge bg-secondary" style="font-size:10px">Tú</span>'}
    </div>`).join('');
}

function addAuthorizedUser() {
  const email = document.getElementById('newAuthEmail').value.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Ingresá un email válido', 'warn'); return; }
  const users = Store.getAllowedUsers();
  if (users.map(e=>e.toLowerCase()).includes(email)) { toast('Esa cuenta ya está autorizada', 'warn'); return; }
  users.push(email);
  Store.saveAllowedUsers(users);
  document.getElementById('newAuthEmail').value = '';
  renderAuthorizedUsers();
  toast(`Cuenta ${email} autorizada`, 'success');
}

function removeAuthorizedUser(email) {
  const users = Store.getAllowedUsers();
  if (users.length <= 1) { toast('Debe quedar al menos una cuenta autorizada', 'warn'); return; }
  if (!confirm(`¿Quitar el acceso a ${email}?`)) return;
  Store.saveAllowedUsers(users.filter(e => e.toLowerCase() !== email.toLowerCase()));
  renderAuthorizedUsers();
  toast(`Acceso de ${email} revocado`, 'warn');
}

// ═══════════════════════════════════════════════════════════
// NAVIGATION
// ═══════════════════════════════════════════════════════════
function showPage(page) {
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.nav-link-sb').forEach(n=>n.classList.remove('active'));
  document.getElementById('page-'+page)?.classList.add('active');
  document.querySelector(`[onclick="showPage('${page}')"]`)?.classList.add('active');
  if (page==='pacientes')     renderPatients();
  if (page==='nueva-historia') resetNewPatientForm();
  if (page==='configuracion') { loadConfig(); renderAuthorizedUsers(); }
  if (page==='detalle')        renderDetail(currentDni);
  toggleSidebar(false);
}

// ═══════════════════════════════════════════════════════════
// PATIENT LIST
// ═══════════════════════════════════════════════════════════
function formatDNI(dni){ return String(dni).replace(/\B(?=(\d{3})+(?!\d))/g,'.'); }

function renderPatients() {
  const patients = Store.getPatients();
  const q = document.getElementById('searchInput')?.value.toLowerCase()||'';
  const keys = Object.keys(patients).filter(dni=>{
    const p=patients[dni];
    const nombre=`${p.identificacion.apellido} ${p.identificacion.nombre}`.toLowerCase();
    return !q||nombre.includes(q)||dni.includes(q);
  });
  const count=keys.length;
  document.getElementById('patientCount').textContent = count ? `${count} paciente${count!==1?'s':''} registrado${count!==1?'s':''}` : 'Sin pacientes aún';
  const grid=document.getElementById('patientGrid');
  if(!keys.length){
    grid.innerHTML=`<div class="empty" style="grid-column:1/-1"><div class="ei">👤</div><h3>Sin pacientes</h3><p>Creá una nueva historia clínica para empezar.</p><button class="btn btn-primary" onclick="showPage('nueva-historia')"><i class="bi bi-person-plus me-1"></i>Nueva Historia Clínica</button></div>`;
    return;
  }
  grid.innerHTML=keys.sort((a,b)=>patients[a].identificacion.apellido.localeCompare(patients[b].identificacion.apellido)).map(dni=>{
    const p=patients[dni],id=p.identificacion;
    const initials=((id.apellido||'?')[0]+(id.nombre||'?')[0]).toUpperCase();
    const consultas=(p.consultas||[]).length;
    const lastConsult=consultas?p.consultas[consultas-1].fecha:'—';
    return `<div class="pc">
      <div class="pc-top">
        <div class="pc-avatar">${esc(initials)}</div>
        <div><div class="pc-name">${esc(id.apellido)}, ${esc(id.nombre)}</div><div class="pc-dni">DNI ${formatDNI(dni)}</div></div>
      </div>
      <div class="pc-meta">
        <div class="pc-tag"><i class="bi bi-clipboard"></i> ${consultas} consulta${consultas!==1?'s':''}</div>
        <div class="pc-tag"><i class="bi bi-calendar3"></i> ${lastConsult!=='—'?lastConsult:'Sin consultas'}</div>
        ${id.obra_social?`<div class="pc-tag"><i class="bi bi-heart-pulse"></i> ${esc(id.obra_social)}</div>`:''}
      </div>
      <div class="pc-actions">
        <button class="btn btn-outline-primary btn-sm" onclick="openPatient('${dni}')"><i class="bi bi-eye me-1"></i>Ver</button>
        <button class="btn btn-outline-secondary btn-sm" onclick="startConsultaFor('${dni}')"><i class="bi bi-clipboard-plus me-1"></i>Consulta</button>
        <button class="btn btn-sm btn-outline-success" onclick="currentDni='${dni}';downloadHCT()"><i class="bi bi-file-word me-1"></i>HCT</button>
        <button class="btn btn-sm btn-outline-danger ms-auto" onclick="deletePatient('${dni}')"><i class="bi bi-trash"></i></button>
      </div>
    </div>`;
  }).join('');
}

function openPatient(dni){ currentDni=dni; document.getElementById('btnNuevaConsulta').style.display=''; showPage('detalle'); }
function deletePatient(dni){
  if(!confirm('¿Eliminar esta historia clínica? No se puede deshacer.')) return;
  const p=Store.getPatients(); delete p[dni]; Store.savePatients(p);
  toast('Historia clínica eliminada','warn'); renderPatients();
}

// ═══════════════════════════════════════════════════════════
// DETAIL VIEW
// ═══════════════════════════════════════════════════════════
function renderDetail(dni){
  const patients=Store.getPatients(),p=patients[dni];
  if(!p) return;
  const id=p.identificacion;
  document.getElementById('detailTitle').textContent=`${id.apellido}, ${id.nombre}`;
  document.getElementById('detailSub').textContent=`DNI ${formatDNI(dni)} — Historia Clínica Transversal`;
  const af=p.antecedentes_familiares||[],ap=p.antecedentes_personales||{};
  const med=p.medicacion_habitual||[],consultas=p.consultas||[],alergias=p.alergias||[];
  const agenda=p.agenda_controles||[];
  document.getElementById('detailContent').innerHTML=`
  <div class="ds"><div class="ds-head"><i class="bi bi-person-badge"></i> 1. Identificación del Paciente</div><div class="ds-body">
  <table class="it">
    <tr><td>Nombre</td><td><strong>${esc(id.apellido)}, ${esc(id.nombre)}</strong></td></tr>
    <tr><td>DNI</td><td>${formatDNI(dni)}</td></tr>
    <tr><td>Fecha nacimiento</td><td>${id.fecha_nacimiento||'—'}</td></tr>
    <tr><td>Edad</td><td>${id.edad?id.edad+' años':'—'}</td></tr>
    <tr><td>Grupo sanguíneo</td><td>${esc(id.grupo_sanguineo||'—')}</td></tr>
    <tr><td>Obra Social</td><td>${esc(id.obra_social||'—')}</td></tr>
    <tr><td>Teléfono</td><td>${esc(id.telefono||'—')}</td></tr>
    <tr><td>Email</td><td>${esc(id.email||'—')}</td></tr>
    <tr><td>Contacto emergencia</td><td>${esc(id.contacto_emergencia||'—')}</td></tr>
    <tr><td>Médico de cabecera</td><td>${esc(id.medico_cabecera||'—')}</td></tr>
  </table></div></div>
  <div class="ds"><div class="ds-head"><i class="bi bi-clipboard2-pulse"></i> 2. Resumen Clínico Ejecutivo</div><div class="ds-body">
    <div class="fl"><div class="fl-lbl">Diagnósticos activos</div><div>${(ap.enfermedades||[]).filter(e=>e.estado!=='Resuelto').map(e=>`<span class="tag-diag">${esc(e.diagnostico)}</span>`).join('')||'<span class="text-muted small">Sin diagnósticos</span>'}</div></div>
    <div class="fl"><div class="fl-lbl">Alergias</div><div>${alergias.map(a=>`<span class="tag-diag" style="background:#FFF0F0;color:#C0392B">${esc(a)}</span>`).join('')||'<span class="text-muted small">Sin alergias</span>'}</div></div>
    <div class="fl"><div class="fl-lbl">Medicación actual</div><div>${med.map(m=>`<span class="tag-med">${esc(m.medicamento)} ${esc(m.dosis)}</span>`).join('')||'<span class="text-muted small">Sin medicación</span>'}</div></div>
  </div></div>
  <div class="ds"><div class="ds-head"><i class="bi bi-diagram-3"></i> 3. Antecedentes Familiares</div><div class="ds-body">
    ${af.length?`<table class="w-100" style="font-size:13px;border-collapse:collapse"><tr style="background:#F7F9FC"><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Familiar</th><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Condición</th><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Obs.</th></tr>${af.map(f=>`<tr style="border-bottom:1px solid #E2E8F0"><td style="padding:7px 10px">${esc(f.familiar)}</td><td style="padding:7px 10px">${esc(f.enfermedad)}</td><td style="padding:7px 10px;color:#6B7280">${esc(f.observaciones||'—')}</td></tr>`).join('')}</table>`:'<p class="text-muted small mb-0">Sin antecedentes familiares.</p>'}
  </div></div>
  <div class="ds"><div class="ds-head"><i class="bi bi-capsule"></i> 5. Medicación Habitual</div><div class="ds-body">
    ${med.length?`<table class="w-100" style="font-size:13px;border-collapse:collapse"><tr style="background:#F7F9FC"><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Medicamento</th><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Dosis</th><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Frecuencia</th><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Médico</th></tr>${med.map(m=>`<tr style="border-bottom:1px solid #E2E8F0"><td style="padding:7px 10px">${esc(m.medicamento)}</td><td style="padding:7px 10px">${esc(m.dosis||'—')}</td><td style="padding:7px 10px">${esc(m.frecuencia||'—')}</td><td style="padding:7px 10px;color:#6B7280">${esc(m.medico||'—')}</td></tr>`).join('')}</table>`:'<p class="text-muted small mb-0">Sin medicación.</p>'}
  </div></div>
  <div class="ds"><div class="ds-head"><i class="bi bi-stethoscope"></i> 7. Consultas Médicas (${consultas.length})</div><div class="ds-body">
    ${consultas.length?consultas.slice().reverse().map((c,i)=>`<div class="c-block">
      <div class="c-num">CONSULTA N° ${String(c.numero||(consultas.length-i)).padStart(3,'0')}</div>
      <div class="c-date">${esc(c.fecha)} — ${esc(c.especialidad||'')} · ${esc(c.profesional||'')}</div>
      ${cf('Motivo',c.motivo)}${cf('Diagnóstico confirmado',c.diagnostico_confirmado||c.diagnostico_presuntivo)}
      ${cf('Síntomas',c.sintomas)}${cf('Examen físico',c.examen_fisico)}${cf('Tratamiento',c.tratamiento)}
      ${c.medicacion&&c.medicacion.length?`<div class="fl"><div class="fl-lbl">Medicación</div><div>${c.medicacion.map(m=>`<span class="tag-med">${esc(m.medicamento)} ${esc(m.dosis||'')} ${esc(m.frecuencia||'')}</span>`).join('')}</div></div>`:''}
      ${cf('Contraindicaciones',c.contraindicaciones)}${cf('Plan de seguimiento',c.plan_seguimiento)}${cf('Próximo control',c.fecha_proximo_control)}
    </div>`).join(''):'<p class="text-muted small mb-0">Sin consultas. <button class="btn btn-sm btn-primary" onclick="startConsulta()">Agregar primera consulta</button></p>'}
  </div></div>
  <div class="ds"><div class="ds-head"><i class="bi bi-calendar-check"></i> 9. Agenda de Controles</div><div class="ds-body">
    ${agenda.length?`<table class="w-100" style="font-size:13px;border-collapse:collapse"><tr style="background:#F7F9FC"><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Especialidad</th><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Fecha</th><th style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-size:11px">Estado</th></tr>${agenda.map(a=>`<tr style="border-bottom:1px solid #E2E8F0"><td style="padding:7px 10px">${esc(a.especialidad)}</td><td style="padding:7px 10px">${esc(a.fecha||'—')}</td><td style="padding:7px 10px"><span class="badge ${a.estado==='Realizado'?'bg-success':a.estado==='Reprogramado'?'bg-warning text-dark':'bg-primary'}">${esc(a.estado||'Pendiente')}</span></td></tr>`).join('')}</table>`:'<p class="text-muted small mb-0">Sin controles agendados.</p>'}
  </div></div>`;
}
const cf=(label,val)=>(!val||val==='—'||val==='No especificado')?'':`<div class="fl"><div class="fl-lbl">${label}</div><div class="fl-val">${esc(val)}</div></div>`;

// ═══════════════════════════════════════════════════════════
// NEW PATIENT FORM
// ═══════════════════════════════════════════════════════════
function resetNewPatientForm(){
  currentStep=1; alergiasList=[]; editDni=null;
  { const t=document.getElementById('wizardTitle'); if(t) t.textContent='Nueva Historia Clínica';
    const b=document.getElementById('btnGuardarHistoria'); if(b) b.innerHTML='<i class="bi bi-save me-1"></i>Guardar Historia Clínica'; }
  document.getElementById('formNuevaHistoria')?.reset();
  ['tbAF','tbEnf','tbCir','tbInt','tbMed'].forEach(id=>{ const el=document.getElementById(id); if(el) el.innerHTML=''; });
  document.getElementById('alergias-container').innerHTML='';
  goStep(1,true);
}
function goStep(n,init=false){
  if(!init && n>currentStep && !validateStep(currentStep)) return;
  document.querySelectorAll('.fp').forEach(p=>p.classList.remove('active'));
  document.getElementById('fp-'+n)?.classList.add('active');
  for(let i=1;i<=5;i++){
    const el=document.getElementById('st-'+i); if(!el) continue;
    el.className='step'+(i===n?' active':i<n?' done':'');
    el.querySelector('.step-c').textContent=i<n?'✓':i;
  }
  currentStep=n;
  if(n===5) buildPreview();
}
function validateStep(n){
  if(n===1){
    const ap=document.getElementById('f_apellido')?.value.trim();
    const nm=document.getElementById('f_nombre')?.value.trim();
    const dni=document.getElementById('f_dni')?.value.trim();
    if(!ap||!nm||!dni){ toast('Apellido, nombre y DNI son obligatorios','error'); return false; }
    if(!/^\d{7,8}$/.test(dni)){ toast('El DNI debe tener 7 u 8 dígitos','error'); return false; }
    if(!editDni && Store.getPatients()[dni]){ toast('Ya existe una historia para ese DNI','error'); return false; }
    if(editDni && dni!==editDni && Store.getPatients()[dni]){ toast('Ya existe otra historia con ese DNI','error'); return false; }
  }
  return true;
}
function buildPreview(){
  const id=collectIdentificacion();
  document.getElementById('previewData').innerHTML=`<div class="alert alert-light border"><table class="it">
    <tr><td>Paciente</td><td><strong>${esc(id.apellido)}, ${esc(id.nombre)}</strong></td></tr>
    <tr><td>DNI</td><td>${formatDNI(id.dni)}</td></tr>
    <tr><td>Antec. familiares</td><td>${collectTableRows('tbAF').length} registros</td></tr>
    <tr><td>Enfermedades</td><td>${collectTableRows('tbEnf').length} registros</td></tr>
    <tr><td>Medicación</td><td>${collectTableRows('tbMed').length} registros</td></tr>
    <tr><td>Alergias</td><td>${alergiasList.length?esc(alergiasList.join(', ')):'—'}</td></tr>
  </table></div>`;
}
function fillRows(tbodyId, rows, rowFn, mapFn){
  const tb=document.getElementById(tbodyId); if(!tb) return;
  rows.forEach(r=>{ tb.insertAdjacentHTML('beforeend', rowFn());
    const tr=tb.lastElementChild, ins=tr.querySelectorAll('input,select');
    mapFn(r).forEach((v,i)=>{ if(ins[i]) ins[i].value=(v==null?'':v); }); });
}
function editPatient(dni){
  const p=Store.getPatients()[dni]; if(!p){ toast('No se encontró la historia','error'); return; }
  resetNewPatientForm();
  editDni=dni;
  const id=p.identificacion||{}, set=(f,v)=>{ const el=document.getElementById(f); if(el) el.value=(v==null?'':v); };
  set('f_apellido',id.apellido); set('f_nombre',id.nombre); set('f_dni',id.dni);
  set('f_fnac',id.fecha_nacimiento); set('f_edad',id.edad); set('f_gsang',id.grupo_sanguineo);
  set('f_obrasocial',id.obra_social); set('f_tel',id.telefono); set('f_email',id.email);
  set('f_emergencia',id.contacto_emergencia); set('f_medcab',id.medico_cabecera);
  alergiasList=Array.isArray(p.alergias)?[...p.alergias]:[]; renderAlergias();
  const ap=p.antecedentes_personales||{};
  fillRows('tbAF', p.antecedentes_familiares||[], rowAF, r=>[r.familiar,r.enfermedad,r.observaciones]);
  fillRows('tbEnf', ap.enfermedades||[], rowEnf, r=>[r.diagnostico,r.fecha,r.estado]);
  fillRows('tbCir', ap.cirugias||[], rowCir, r=>[r.procedimiento,r.fecha]);
  fillRows('tbInt', ap.internaciones||[], rowInt, r=>[r.motivo,r.fecha,r.institucion]);
  fillRows('tbMed', p.medicacion_habitual||[], rowMed, r=>[r.medicamento,r.dosis,r.frecuencia,r.medico]);
  const t=document.getElementById('wizardTitle'); if(t) t.textContent='Editar Historia Clínica';
  const b=document.getElementById('btnGuardarHistoria'); if(b) b.innerHTML='<i class="bi bi-save me-1"></i>Guardar cambios';
  document.querySelectorAll('.page').forEach(pg=>pg.classList.remove('active'));
  document.querySelectorAll('.nav-link-sb').forEach(n=>n.classList.remove('active'));
  document.getElementById('page-nueva-historia')?.classList.add('active');
  toggleSidebar(false); goStep(1,true);
}
function saveNewPatient(){
  if(!validateStep(1)){ goStep(1); return; }
  const id=collectIdentificacion();
  const patient={
    identificacion:id, alergias:[...alergiasList],
    antecedentes_familiares:collectTableRows('tbAF').map(r=>({familiar:r[0],enfermedad:r[1],observaciones:r[2]})),
    antecedentes_personales:{
      enfermedades:collectTableRows('tbEnf').map(r=>({diagnostico:r[0],fecha:r[1],estado:r[2]})),
      cirugias:collectTableRows('tbCir').map(r=>({procedimiento:r[0],fecha:r[1]})),
      internaciones:collectTableRows('tbInt').map(r=>({motivo:r[0],fecha:r[1],institucion:r[2]})),
    },
    medicacion_habitual:collectTableRows('tbMed').map(r=>({medicamento:r[0],dosis:r[1],frecuencia:r[2],medico:r[3]})),
    estudios:[],consultas:[],seguimiento_tratamientos:[],agenda_controles:[],
    created_at:new Date().toISOString(),updated_at:new Date().toISOString(),
  };
  const patients=Store.getPatients();
  if(editDni){
    // EDICIÓN: preservar los registros clínicos ya cargados (no se pisan)
    const ex=patients[editDni]||{};
    patient.consultas=ex.consultas||[];
    patient.estudios=ex.estudios||[];
    patient.seguimiento_tratamientos=ex.seguimiento_tratamientos||[];
    patient.agenda_controles=ex.agenda_controles||[];
    patient.created_at=ex.created_at||patient.created_at;
    if(id.dni!==editDni) delete patients[editDni]; // si cambió el DNI, se mueve el registro
  }
  patients[id.dni]=patient; Store.savePatients(patients);
  const _modo=editDni?'actualizada':'creada'; editDni=null;
  currentDni=id.dni;
  toast(`Historia de ${id.apellido}, ${id.nombre} ${_modo}`,'success');
  openPatient(id.dni);
}
function collectIdentificacion(){
  return {
    apellido:document.getElementById('f_apellido').value.trim(),
    nombre:document.getElementById('f_nombre').value.trim(),
    dni:document.getElementById('f_dni').value.trim(),
    fecha_nacimiento:document.getElementById('f_fnac').value,
    edad:document.getElementById('f_edad').value,
    grupo_sanguineo:document.getElementById('f_gsang').value,
    obra_social:document.getElementById('f_obrasocial').value.trim(),
    telefono:document.getElementById('f_tel').value.trim(),
    email:document.getElementById('f_email').value.trim(),
    contacto_emergencia:document.getElementById('f_emergencia').value.trim(),
    medico_cabecera:document.getElementById('f_medcab').value.trim(),
  };
}

// ═══════════════════════════════════════════════════════════
// DYNAMIC TABLE ROWS
// ═══════════════════════════════════════════════════════════
const del = () => `<button type="button" class="btn btn-link btn-sm text-danger p-0" onclick="this.closest('tr').remove()"><i class="bi bi-x-lg"></i></button>`;
const rowAF  = () => `<tr><td><input type="text" placeholder="Padre, Madre..."></td><td><input type="text" placeholder="Diagnóstico"></td><td><input type="text" placeholder="Obs."></td><td>${del()}</td></tr>`;
const rowEnf = () => `<tr><td><input type="text" placeholder="Diagnóstico"></td><td><input type="text" placeholder="2024"></td><td><select><option>Activo</option><option>Crónico</option><option>Resuelto</option><option>Antecedente</option></select></td><td>${del()}</td></tr>`;
const rowCir = () => `<tr><td><input type="text" placeholder="Procedimiento"></td><td><input type="text" placeholder="Fecha"></td><td>${del()}</td></tr>`;
const rowInt = () => `<tr><td><input type="text" placeholder="Motivo"></td><td><input type="text" placeholder="Fecha"></td><td><input type="text" placeholder="Institución"></td><td>${del()}</td></tr>`;
const rowMed = () => `<tr><td><input type="text" placeholder="Medicamento"></td><td><input type="text" placeholder="Dosis"></td><td><input type="text" placeholder="Frecuencia"></td><td><input type="text" placeholder="Médico"></td><td>${del()}</td></tr>`;
const rowCMed= () => `<tr><td><input type="text" placeholder="Medicamento"></td><td><input type="text" placeholder="Dosis"></td><td><input type="text" placeholder="Frecuencia"></td><td><input type="text" placeholder="Duración"></td><td>${del()}</td></tr>`;
function addRow(tbodyId,rowFn){ document.getElementById(tbodyId).insertAdjacentHTML('beforeend',rowFn()); }
function collectTableRows(tbodyId){
  const rows=[];
  document.querySelectorAll(`#${tbodyId} tr`).forEach(tr=>{
    const cells=[]; tr.querySelectorAll('input,select').forEach(inp=>cells.push(inp.value.trim()));
    if(cells.some(c=>c)) rows.push(cells);
  });
  return rows;
}
function addAlergia(){ const inp=document.getElementById('inputAlergia'),val=inp.value.trim(); if(!val) return; alergiasList.push(val); inp.value=''; renderAlergias(); }
function removeAlergia(i){ alergiasList.splice(i,1); renderAlergias(); }
function renderAlergias(){ document.getElementById('alergias-container').innerHTML=alergiasList.map((a,i)=>`<span class="badge bg-danger me-1 mb-1" style="font-size:12px">${esc(a)} <i class="bi bi-x" style="cursor:pointer" onclick="removeAlergia(${i})"></i></span>`).join(''); }

// ═══════════════════════════════════════════════════════════
// CONSULTATIONS
// ═══════════════════════════════════════════════════════════
function startConsulta(){ if(!currentDni){ toast('Seleccioná un paciente primero','warn'); return; } startConsultaFor(currentDni); }
function startConsultaFor(dni){
  currentDni=dni;
  const p=Store.getPatients()[dni]; if(!p) return;
  document.getElementById('consultaPatientName').textContent=`${p.identificacion.apellido}, ${p.identificacion.nombre} — DNI ${formatDNI(dni)}`;
  document.getElementById('btnBackFromConsulta').onclick=()=>openPatient(dni);
  document.getElementById('c_fecha').value=new Date().toISOString().split('T')[0];
  ['c_prof','c_esp','c_motivo','c_diag_p','c_diag_c','c_sint','c_ef','c_est_rev','c_trat','c_contra','c_inter','c_prox_est','c_plan','c_proximo','c_obs'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
  document.getElementById('tbCMed').innerHTML='';
  showPage('nueva-consulta');
}
function saveConsulta(){
  const fecha=document.getElementById('c_fecha').value;
  const motivo=document.getElementById('c_motivo').value.trim();
  if(!fecha||!motivo){ toast('Fecha y motivo son obligatorios','error'); return; }
  const patients=Store.getPatients(),p=patients[currentDni]; if(!p) return;
  const medRows=collectTableRows('tbCMed');
  const consulta={
    numero:(p.consultas||[]).length+1,fecha,
    profesional:document.getElementById('c_prof').value.trim(),
    especialidad:document.getElementById('c_esp').value.trim(),
    motivo,
    diagnostico_presuntivo:document.getElementById('c_diag_p').value.trim(),
    diagnostico_confirmado:document.getElementById('c_diag_c').value.trim(),
    sintomas:document.getElementById('c_sint').value.trim(),
    examen_fisico:document.getElementById('c_ef').value.trim(),
    estudios_revisados:document.getElementById('c_est_rev').value.trim(),
    tratamiento:document.getElementById('c_trat').value.trim(),
    medicacion:medRows.map(r=>({medicamento:r[0],dosis:r[1],frecuencia:r[2],duracion:r[3]})),
    contraindicaciones:document.getElementById('c_contra').value.trim(),
    interconsultas:document.getElementById('c_inter').value.trim(),
    proximos_estudios:document.getElementById('c_prox_est').value.trim(),
    plan_seguimiento:document.getElementById('c_plan').value.trim(),
    fecha_proximo_control:document.getElementById('c_proximo').value.trim(),
    observaciones:document.getElementById('c_obs').value.trim(),
  };
  if(!p.consultas) p.consultas=[];
  p.consultas.push(consulta);
  if(consulta.medicacion.length){
    if(!p.medicacion_habitual) p.medicacion_habitual=[];
    consulta.medicacion.forEach(m=>{ if(m.medicamento&&!p.medicacion_habitual.some(x=>x.medicamento===m.medicamento)) p.medicacion_habitual.push({medicamento:m.medicamento,dosis:m.dosis,frecuencia:m.frecuencia,medico:consulta.profesional}); });
  }
  p.updated_at=new Date().toISOString();
  patients[currentDni]=p; Store.savePatients(patients);
  toast(`Consulta N°${consulta.numero} guardada`,'success');
  openPatient(currentDni);
}

// ═══════════════════════════════════════════════════════════
// DOCX GENERATION (browser)
// ═══════════════════════════════════════════════════════════

// Espera hasta que docx esté disponible (máx 15 seg, reintento c/500ms)
function waitForDocx(ms=15000){
  return new Promise((resolve,reject)=>{
    if(typeof docx!=='undefined' && docx.Document){ resolve(); return; }
    const start=Date.now();
    const check=setInterval(()=>{
      if(typeof docx!=='undefined' && docx.Document){ clearInterval(check); resolve(); }
      else if(Date.now()-start>ms){ clearInterval(check); reject(new Error('La librería docx no se pudo cargar. Verificá tu conexión a internet y recargá la página.')); }
    },500);
  });
}

async function generateHCTBlob(dni){
  try{ await waitForDocx(); } catch(e){ toast(e.message,'error'); return null; }
  const{Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,Header,Footer,AlignmentType,BorderStyle,WidthType,ShadingType,PageNumber,TableLayoutType}=docx;
  const patients=Store.getPatients(),p=patients[dni]; if(!p) return null;
  const id=p.identificacion;
  // Mismos colores/medidas que el documento de referencia "HCPL_ Ejemplo1.docx"
  const AZUL='1F4E79',AZUL_C='D6E4F0',GRIS='F2F2F2',BLANCO='FFFFFF',W=9638; // CONTENT_WIDTH = 11906 - 1134*2
  const v=(x,fb='—')=>(x&&String(x).trim())?String(x).trim():fb;
  const fmtFecha=(s)=>{ if(!s) return s; const m=String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m?`${m[3]}/${m[2]}/${m[1]}`:s; };
  const fechaAR=(iso)=>{ if(!iso) return null; const d2=new Date(iso); return isNaN(d2)?null:d2.toLocaleDateString('es-AR'); };
  const hc=(txt,w)=>new TableCell({children:[new Paragraph({children:[new TextRun({text:txt,bold:true,size:20,color:AZUL})],alignment:AlignmentType.LEFT})],width:{size:w,type:WidthType.DXA},shading:{type:ShadingType.CLEAR,fill:AZUL_C},margins:{top:80,bottom:80,left:100,right:100}});
  const dc=(txt,w,fill)=>new TableCell({children:[new Paragraph({children:[new TextRun({text:v(txt),size:20})],alignment:AlignmentType.LEFT})],width:{size:w,type:WidthType.DXA},shading:{type:ShadingType.CLEAR,fill},margins:{top:60,bottom:60,left:100,right:100}});
  const bdr={top:{style:BorderStyle.SINGLE,size:4,color:AZUL},bottom:{style:BorderStyle.SINGLE,size:4,color:AZUL},left:{style:BorderStyle.SINGLE,size:4,color:AZUL},right:{style:BorderStyle.SINGLE,size:4,color:AZUL},insideH:{style:BorderStyle.SINGLE,size:2,color:'C0C0C0'},insideV:{style:BorderStyle.SINGLE,size:2,color:'C0C0C0'}};
  const tbl=(headers,rows,ws)=>new Table({rows:[new TableRow({children:headers.map((h,i)=>hc(h,ws[i])),tableHeader:true}),...(rows.length?rows.map((row,ri)=>new TableRow({children:row.map((c,i)=>dc(c,ws[i],ri%2===0?BLANCO:GRIS))})):[new TableRow({children:[new TableCell({children:[new Paragraph({children:[new TextRun({text:'[sin datos]',size:20,italics:true,color:'AAAAAA'})]})],columnSpan:headers.length,width:{size:W,type:WidthType.DXA},margins:{top:60,bottom:60,left:100,right:100}})]})]),],width:{size:W,type:WidthType.DXA},columnWidths:ws,layout:TableLayoutType.FIXED,borders:bdr});
  const sec=(title)=>new Paragraph({children:[new TextRun({text:title,bold:true,size:26,color:AZUL})],pageBreakBefore:true,spacing:{before:320,after:160},border:{bottom:{style:BorderStyle.SINGLE,size:6,color:AZUL,space:4}}});
  const sub=(text)=>new Paragraph({children:[new TextRun({text,bold:true,size:22,color:AZUL})],spacing:{before:200,after:80}});
  const para=(text)=>new Paragraph({children:[new TextRun({text:v(text),size:22})],spacing:{after:60}});
  const lp=(lbl,val2)=>new Paragraph({children:[new TextRun({text:lbl+': ',bold:true,size:22}),new TextRun({text:v(val2),size:22})],spacing:{after:60}});
  const blt=(text)=>new Paragraph({children:[new TextRun({text:'• '+v(text),size:22})],indent:{left:360},spacing:{after:40}});
  const clbl=(text)=>new Paragraph({children:[new TextRun({text,bold:true,size:22,color:AZUL})],spacing:{before:140,after:40}});
  const cval=(text)=>new Paragraph({children:[new TextRun({text:v(text,'No especificado'),size:22})],indent:{left:200},spacing:{after:40}});
  const hoy=new Date().toLocaleDateString('es-AR');
  const af=p.antecedentes_familiares||[],ap=p.antecedentes_personales||{};
  const med=p.medicacion_habitual||[],consultas=p.consultas||[],alergias=p.alergias||[],agenda=p.agenda_controles||[];
  const estudios=p.estudios||[],seguimiento=p.seguimiento_tratamientos||[];
  const ultimaConsulta=consultas.length?consultas[consultas.length-1]:null;
  // Anchos de columna (DXA) tomados directamente del documento de referencia "HCPL_ Ejemplo1.docx" (1cm = 566.93 DXA)
  const cW=3373,cW2=W-cW; // Identificación: 5.95cm / 11.05cm
  const idRows=[['Apellido y Nombre',`${id.apellido}, ${id.nombre}`],['DNI',formatDNI(dni)],['Fecha de nacimiento',fmtFecha(id.fecha_nacimiento)],['Edad',id.edad],['Grupo sanguíneo',id.grupo_sanguineo],['Obra Social / Prepaga',id.obra_social],['Teléfono',id.telefono],['Email',id.email],['Contacto de emergencia',id.contacto_emergencia],['Médico de cabecera',id.medico_cabecera]];
  const idTable=new Table({rows:idRows.map(([k,val2],i)=>new TableRow({children:[new TableCell({children:[new Paragraph({children:[new TextRun({text:k,bold:true,size:20})]})],width:{size:cW,type:WidthType.DXA},shading:{type:ShadingType.CLEAR,fill:i%2===0?AZUL_C:'EAF3FB'},margins:{top:80,bottom:80,left:100,right:100}}),new TableCell({children:[new Paragraph({children:[new TextRun({text:v(val2),size:20})]})],width:{size:cW2,type:WidthType.DXA},shading:{type:ShadingType.CLEAR,fill:i%2===0?BLANCO:GRIS},margins:{top:80,bottom:80,left:100,right:100}})]})),width:{size:W,type:WidthType.DXA},columnWidths:[cW,cW2],layout:TableLayoutType.FIXED,borders:bdr});
  const afW=[2115,3373,4150];               // 3. Antecedentes familiares: 3.73 / 5.95 / 7.311 cm
  const enfW=[4337,1922,3379];              // 4a. Enfermedades: 7.65 / 3.39 / 5.95 cm
  const cirW=[5295,4343];                   // 4b. Cirugías y Procedimientos: 9.34 / 7.65 cm
  const intW=[4337,1922,3379];              // 4c. Internaciones: 7.65 / 3.39 / 5.95 cm
  const medW=[3373,1729,2115,2421];         // 5. Medicación habitual: 5.95 / 3.05 / 3.73 / 4.25 cm
  const estW=[1729,3373,4536];              // 6. Registro de estudios: 3.05 / 5.95 / 7.99 cm
  const segW=[3373,1729,1729,2807];         // 8. Seguimiento de tratamientos: 5.95 / 3.05 / 3.05 / 4.93 cm
  const agW=[3855,2886,2897];               // 9. Agenda de controles: 6.8 / 5.09 / 5.101 cm
  const cBlocks=[];
  consultas.forEach((c,i)=>{
    const num=String(c.numero||i+1).padStart(3,'0');
    cBlocks.push(
      new Paragraph({children:[new TextRun({text:'━'.repeat(50),size:18,color:AZUL})],spacing:{before:300,after:60}}),
      new Paragraph({children:[new TextRun({text:`CONSULTA MÉDICA N° ${num}`,bold:true,size:28,color:AZUL})],spacing:{after:60}}),
      new Paragraph({children:[new TextRun({text:'━'.repeat(50),size:18,color:AZUL})],spacing:{after:160}}),
      lp('Fecha',c.fecha),lp('Profesional',c.profesional),lp('Especialidad',c.especialidad),
      ...[['MOTIVO DE CONSULTA',c.motivo],['DIAGNÓSTICO PRESUNTIVO',c.diagnostico_presuntivo],['DIAGNÓSTICO CONFIRMADO',c.diagnostico_confirmado],['SÍNTOMAS REFERIDOS',c.sintomas],['EXAMEN FÍSICO',c.examen_fisico],['ESTUDIOS REVISADOS EN ESTA CONSULTA',c.estudios_revisados],['TRATAMIENTO INDICADO',c.tratamiento]].flatMap(([l,v2])=>[clbl(l+':'),cval(v2)]),
      clbl('MEDICACIÓN INDICADA EN ESTA CONSULTA:'),
      ...(c.medicacion&&c.medicacion.length?c.medicacion.map(m=>blt([m.medicamento,m.dosis,m.frecuencia,m.duracion?`por ${m.duracion}`:''].filter(x=>x).join(' — '))):[cval('No especificada')]),
      ...[['CONTRAINDICACIONES',c.contraindicaciones],['INTERCONSULTAS SOLICITADAS',c.interconsultas],['PRÓXIMOS ESTUDIOS A REALIZAR',c.proximos_estudios],['PLAN DE SEGUIMIENTO',c.plan_seguimiento],['FECHA DE PRÓXIMO CONTROL',c.fecha_proximo_control],['OBSERVACIONES',c.observaciones]].flatMap(([l,v2])=>[clbl(l+':'),cval(v2)])
    );
  });
  if(!consultas.length) cBlocks.push(para('Sin consultas médicas registradas.'));
  const nombreCorto=`${id.apellido}, ${id.nombre} | DNI ${formatDNI(dni)}`;
  const creado=fechaAR(p.created_at)||hoy, actualizado=fechaAR(p.updated_at)||hoy;
  const doc=new Document({sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1134,bottom:1134,left:1134,right:1134}}},headers:{default:new Header({children:[new Paragraph({children:[new TextRun({text:'HCT — ',bold:true,size:18,color:AZUL}),new TextRun({text:nombreCorto,size:18,color:'555555'})],border:{bottom:{style:BorderStyle.SINGLE,size:4,color:AZUL,space:2}}})]})},footers:{default:new Footer({children:[new Paragraph({children:[new TextRun({text:'Página ',size:18,color:'888888'}),new TextRun({children:[PageNumber.CURRENT],size:18,color:'888888'}),new TextRun({text:' de ',size:18,color:'888888'}),new TextRun({children:[PageNumber.TOTAL_PAGES],size:18,color:'888888'})],alignment:AlignmentType.CENTER})]})},children:[
    new Paragraph({spacing:{before:2000,after:200}}),
    new Paragraph({children:[new TextRun({text:'HISTORIA CLÍNICA TRANSVERSAL',bold:true,size:52,color:AZUL})],alignment:AlignmentType.CENTER,spacing:{after:200}}),
    new Paragraph({children:[new TextRun({text:'Documento de Seguimiento Médico Integral',size:28,color:'555555',italics:true})],alignment:AlignmentType.CENTER,spacing:{after:600}}),
    new Paragraph({children:[new TextRun({text:`${id.apellido}, ${id.nombre}`,bold:true,size:36,color:AZUL})],alignment:AlignmentType.CENTER,spacing:{after:120}}),
    new Paragraph({children:[new TextRun({text:`DNI: ${formatDNI(dni)}`,size:26,color:'333333'})],alignment:AlignmentType.CENTER,spacing:{after:120}}),
    new Paragraph({children:[new TextRun({text:`Fecha de nacimiento: ${v(fmtFecha(id.fecha_nacimiento))}`,size:24,color:'555555'})],alignment:AlignmentType.CENTER,spacing:{after:600}}),
    new Paragraph({children:[new TextRun({text:`Creado: ${creado}`,size:20,color:'888888'})],alignment:AlignmentType.CENTER,spacing:{after:60}}),
    new Paragraph({children:[new TextRun({text:`Última actualización: ${actualizado}`,size:20,color:'888888'})],alignment:AlignmentType.CENTER,spacing:{after:60}}),
    new Paragraph({children:[new TextRun({text:`Consultas registradas: ${consultas.length}`,size:20,color:'888888'})],alignment:AlignmentType.CENTER,spacing:{after:1000}}),
    new Paragraph({children:[new TextRun({text:'⚕ Documento confidencial — uso médico exclusivo',size:18,color:'BBBBBB'})],alignment:AlignmentType.CENTER}),
    sec('1. IDENTIFICACIÓN DEL PACIENTE'),idTable,
    sec('2. RESUMEN CLÍNICO EJECUTIVO'),
    new Paragraph({children:[new TextRun({text:'Estado actual del paciente — actualizado en cada consulta.',italics:true,size:20,color:'888888'})],spacing:{after:160}}),
    sub('Diagnósticos activos relevantes'),
    ...((ap.enfermedades||[]).filter(e=>e.estado!=='Resuelto').length?(ap.enfermedades||[]).filter(e=>e.estado!=='Resuelto').map(e=>blt(e.diagnostico+(e.fecha?` (desde ${e.fecha})`:''))):[blt('Sin diagnósticos activos registrados')]),
    sub('Alergias conocidas'),
    ...(alergias.length?alergias.map(blt):[blt('Sin alergias registradas')]),
    sub('Cirugías y procedimientos previos'),
    ...((ap.cirugias||[]).length?(ap.cirugias||[]).map(c2=>blt(`${v(c2.procedimiento)} — ${v(c2.fecha)}`)):[blt('Sin cirugías registradas')]),
    sub('Medicación actual'),
    ...(med.length?med.map(m=>blt(`${m.medicamento} — ${v(m.dosis)} — ${v(m.frecuencia)}`)):(ultimaConsulta&&ultimaConsulta.medicacion&&ultimaConsulta.medicacion.length?ultimaConsulta.medicacion.map(m=>blt(`${m.medicamento} — ${v(m.dosis)} — ${v(m.frecuencia)}`)):[blt('Sin medicación registrada')])),
    sub('Contraindicaciones importantes'),
    ...(ultimaConsulta&&ultimaConsulta.contraindicaciones?[blt(ultimaConsulta.contraindicaciones)]:[blt('Ninguna referida')]),
    sec('3. ANTECEDENTES FAMILIARES'),tbl(['Familiar','Enfermedad / Condición','Observaciones'],af.map(f=>[f.familiar,f.enfermedad,f.observaciones]),afW),
    sec('4. ANTECEDENTES PERSONALES'),
    sub('4a. Enfermedades'),
    tbl(['Diagnóstico','Fecha','Estado'],(ap.enfermedades||[]).map(e=>[e.diagnostico,e.fecha,e.estado]),enfW),
    new Paragraph({spacing:{after:200}}),
    sub('4b. Cirugías y Procedimientos'),
    tbl(['Procedimiento','Fecha'],(ap.cirugias||[]).map(c2=>[c2.procedimiento,c2.fecha]),cirW),
    new Paragraph({spacing:{after:200}}),
    sub('4c. Internaciones'),
    tbl(['Motivo','Fecha','Duración / Institución'],(ap.internaciones||[]).map(i=>[i.motivo,i.fecha,i.duracion||i.institucion]),intW),
    sec('5. MEDICACIÓN HABITUAL'),tbl(['Medicamento','Dosis','Frecuencia','Médico prescriptor'],med.map(m=>[m.medicamento,m.dosis,m.frecuencia,m.medico]),medW),
    sec('6. REGISTRO DE ESTUDIOS'),tbl(['Fecha','Tipo de estudio','Resultado / Hallazgo principal'],estudios.map(e=>[e.fecha,e.estudio,e.resultado]),estW),
    sec('7. CONSULTAS MÉDICAS'),...cBlocks,
    sec('8. SEGUIMIENTO DE TRATAMIENTOS'),tbl(['Tratamiento','Fecha inicio','Fecha fin','Resultado / Estado'],seguimiento.map(s=>[s.tratamiento,s.inicio,s.fin,s.resultado]),segW),
    sec('9. AGENDA DE CONTROLES'),tbl(['Especialidad','Fecha de control','Estado'],agenda.map(a=>[a.especialidad,a.fecha,a.estado]),agW),
    new Paragraph({spacing:{after:400}}),
  ]}]});
  return Packer.toBlob(doc);
}

// ═══════════════════════════════════════════════════════════
// DOWNLOAD + DRIVE
// ═══════════════════════════════════════════════════════════
async function downloadHCT(dni){
  const target=dni||currentDni; if(!target){ toast('Seleccioná un paciente','warn'); return; }
  toast('Generando HCT...','info');
  try{
    const blob=await generateHCTBlob(target); if(!blob) return;
    const p=Store.getPatients()[target];
    const filename=`HCT_${p.identificacion.apellido}_${p.identificacion.nombre}_${target}.docx`.replace(/\s+/g,'_');
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url);
    toast('HCT descargada: '+filename,'success');
  }catch(e){ console.error(e); toast('Error: '+e.message,'error'); }
}
async function saveToDrive(){
  if(!currentDni){ toast('Seleccioná un paciente','warn'); return; }
  const cfg=Store.getConfig();

  // 1. Ya tenemos token activo → subir directo
  if(accessToken && cfg.drive_folder_id){
    await uploadToDriveAPI(currentDni, accessToken, cfg.drive_folder_id);
    return;
  }

  // 2. Hay Client ID y carpeta configurados → pedir token automáticamente y subir
  if(cfg.google_client_id && cfg.drive_folder_id){
    if(typeof google==='undefined'||!google.accounts||!google.accounts.oauth2){
      toast('Librería Google no disponible. Recargá la página.','error'); return;
    }
    toast('Solicitando acceso a Google Drive...','info');
    try{
      await new Promise((resolve, reject)=>{
        const client = google.accounts.oauth2.initTokenClient({
          client_id: cfg.google_client_id,
          scope: 'https://www.googleapis.com/auth/drive',
          callback: (resp)=>{
            if(resp.access_token){ accessToken=resp.access_token; updateDriveStatus(true); resolve(); }
            else reject(new Error(resp.error_description||'No se obtuvo autorización'));
          },
          error_callback: (err)=>{ reject(new Error(err.message||'Error de autorización')); }
        });
        client.requestAccessToken();
      });
      await uploadToDriveAPI(currentDni, accessToken, cfg.drive_folder_id);
    } catch(e){
      toast('No se pudo conectar con Drive: '+e.message,'error');
    }
    return;
  }

  // 3. Falta configuración → avisar claramente y ofrecer descarga
  if(!cfg.google_client_id){
    toast('Falta configurar el Google Client ID en Configuración','warn');
  } else if(!cfg.drive_folder_id){
    toast('Falta configurar la URL de la carpeta de Drive en Configuración','warn');
  }
  await downloadHCT(currentDni);
  if(cfg.drive_folder_url){ setTimeout(()=>{ window.open(cfg.drive_folder_url,'_blank'); },1200); }
}
async function findDriveFileId(name, folderId, token){
  const safeName = name.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
  const q = encodeURIComponent(`name='${safeName}' and '${folderId}' in parents and trashed=false`);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`,{headers:{Authorization:`Bearer ${token}`}});
  if(!res.ok) return null;
  const data = await res.json();
  return (data.files && data.files.length) ? data.files[0].id : null;
}
async function uploadToDriveAPI(dni,token,folderId){
  toast('Subiendo a Drive...','info');
  try{
    const blob=await generateHCTBlob(dni); if(!blob) return;
    const p=Store.getPatients()[dni];
    const filename=`HCT_${p.identificacion.apellido}_${p.identificacion.nombre}_${dni}.docx`.replace(/\s+/g,'_');
    const existingId = await findDriveFileId(filename, folderId, token);
    const form=new FormData();
    if(existingId){
      // Ya existe un archivo con ese nombre en la carpeta → actualizar su contenido (no se reenvían parents para no moverlo)
      const metadata={name:filename,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
      form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}));
      form.append('file',blob,filename);
      const res=await fetch(`https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart`,{method:'PATCH',headers:{Authorization:`Bearer ${token}`},body:form});
      if(res.ok){ toast(`✓ "${filename}" actualizado en Drive`,'success'); }
      else{ const err=await res.json(); throw new Error(err.error?.message||'Error Drive API'); }
    } else {
      const metadata={name:filename,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',parents:[folderId]};
      form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}));
      form.append('file',blob,filename);
      const res=await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});
      if(res.ok){ toast(`✓ "${filename}" guardado en Drive`,'success'); }
      else{ const err=await res.json(); throw new Error(err.error?.message||'Error Drive API'); }
    }
  }catch(e){ console.error(e); toast('Error subiendo a Drive: '+e.message,'error'); }
}
function connectDriveOAuth(){
  const cfg=Store.getConfig();
  if(!cfg.google_client_id){ toast('Ingresá el Client ID primero','warn'); return; }
  if(typeof google==='undefined'){ toast('Librería Google no cargada','error'); return; }
  try{
    const client=google.accounts.oauth2.initTokenClient({client_id:cfg.google_client_id,scope:'https://www.googleapis.com/auth/drive',callback: async (resp)=>{
      if(resp.access_token){
        accessToken=resp.access_token; updateDriveStatus(true);
        toast('Drive conectado ✓','success');
        const cfg2=Store.getConfig();
        if(cfg2.drive_folder_id){
          await uploadTestFile(cfg2.drive_folder_id, accessToken);
        } else {
          toast('Conectado, pero falta configurar la carpeta de Drive para poder probar la escritura','warn');
        }
      } else toast('No se pudo obtener token','error');
    }});
    client.requestAccessToken();
  }catch(e){ toast('Error: '+e.message,'error'); }
}
async function uploadTestFile(folderId, token){
  toast('Probando escritura en la carpeta configurada...','info');
  try{
    const user = Store.getCurrentUser();
    const fecha = new Date().toLocaleString('es-AR');
    const content = `HCT Manager — Archivo de prueba de conexión a Google Drive\n\nFecha: ${fecha}\nUsuario: ${user?.email||'desconocido'}\nCarpeta (ID): ${folderId}\n\nSi ves este archivo en la carpeta de Drive configurada, la conexión OAuth y los permisos de escritura funcionan correctamente.\nPodés borrar este archivo, es solo de testeo.`;
    const blob=new Blob([content],{type:'text/plain'});
    const filename=`HCT_test_conexion_${new Date().toISOString().replace(/[:.]/g,'-')}.txt`;
    const metadata={name:filename,mimeType:'text/plain',parents:[folderId]};
    const form=new FormData();
    form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}));
    form.append('file',blob,filename);
    const res=await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});
    if(res.ok){
      const data=await res.json();
      toast(`✓ Prueba exitosa: "${data.name}" se subió a la carpeta`,'success');
      return true;
    } else {
      const err=await res.json().catch(()=>({}));
      throw new Error(err.error?.message || `HTTP ${res.status}`);
    }
  }catch(e){
    console.error('Error en prueba de Drive:', e);
    toast('⚠ Drive conectado, pero falló la prueba de escritura: '+e.message,'error');
    return false;
  }
}

// ═══════════════════════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════════════════════
function saveConfig(){
  const url=document.getElementById('cfg_driveUrl').value.trim();
  const clientId=document.getElementById('cfg_clientId').value.trim();
  let folderId='';
  const m=url.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if(m) folderId=m[1];
  const cfg={...Store.getConfig(),drive_folder_url:url,drive_folder_id:folderId,google_client_id:clientId};
  Store.saveConfig(cfg);
  updateDriveStatus(!!accessToken);
  gisReady=false;
  toast('Configuración guardada'+(folderId?` — Carpeta ID: ${folderId}`:''),'success');
}
function loadConfig(){
  const cfg=Store.getConfig();
  document.getElementById('cfg_driveUrl').value=cfg.drive_folder_url||'';
  document.getElementById('cfg_clientId').value=cfg.google_client_id||'';
  updateDriveStatus(!!accessToken);
}
function updateDriveStatus(connected){
  const cfg=Store.getConfig();
  const dot=document.getElementById('driveStatusDot');
  const txt=document.getElementById('driveStatusText');
  const banner=document.getElementById('driveStatusBanner');
  if(connected&&cfg.drive_folder_id){ dot?.classList.add('connected'); if(txt) txt.textContent='Drive: conectado ✓'; if(banner){ banner.className='drive-badge ok mb-3'; banner.innerHTML='<i class="bi bi-check-circle"></i> Conectado a Google Drive'; } }
  else if(cfg.drive_folder_id){ dot?.classList.remove('connected'); if(txt) txt.textContent='Drive: carpeta configurada'; if(banner){ banner.className='drive-badge warn mb-3'; banner.innerHTML='<i class="bi bi-folder2"></i> Carpeta configurada — Hacé clic en "Conectar Drive"'; } }
  else{ dot?.classList.remove('connected'); if(txt) txt.textContent='Drive: no configurado'; if(banner){ banner.className='drive-badge warn mb-3'; banner.innerHTML='<i class="bi bi-exclamation-circle"></i> No configurado'; } }
}

// ═══════════════════════════════════════════════════════════
// IMPORT / EXPORT
// ═══════════════════════════════════════════════════════════
function exportAllData(){
  const data={patients:Store.getPatients(),config:Store.getConfig(),allowed:Store.getAllowedUsers(),exported_at:new Date().toISOString()};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`HCT_backup_${new Date().toISOString().split('T')[0]}.json`;a.click();
  toast('Backup exportado','success');
}
function importData(input){
  const file=input.files[0]; if(!file) return;
  const reader=new FileReader();
  reader.onload=(e)=>{ try{
    const data=JSON.parse(e.target.result);
    if(data.patients){ const ex=Store.getPatients(); Object.assign(ex,data.patients); Store.savePatients(ex); }
    if(data.config) Store.saveConfig(data.config);
    if(data.allowed){ const ex=Store.getAllowedUsers(); const merged=[...new Set([...ex,...data.allowed])]; Store.saveAllowedUsers(merged); }
    toast(`Datos importados (${Object.keys(data.patients||{}).length} pacientes)`,'success');
    renderPatients();
  }catch{ toast('Error al importar: archivo inválido','error'); }};
  reader.readAsText(file); input.value='';
}
function clearAllData(){
  if(!confirm('¿Borrar TODOS los datos? Esta acción es irreversible.\nAsegurate de haber exportado un backup.')) return;
  localStorage.removeItem('hcpl_patients');
  toast('Datos eliminados','warn'); renderPatients();
}

// ═══════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded',()=>{
  // Pre-cargar datos de ejemplo si es la primera vez
  const patients=Store.getPatients();
  if(Object.keys(patients).length===0){
    patients['30123456']={
      identificacion:{apellido:'García',nombre:'Laura',dni:'30123456',fecha_nacimiento:'1985-03-15',edad:'41',grupo_sanguineo:'',obra_social:'',telefono:'',email:'',contacto_emergencia:'',medico_cabecera:''},
      alergias:[],
      antecedentes_familiares:[{familiar:'Padre',enfermedad:'Infarto agudo de miocardio',observaciones:'2 eventos previos'},{familiar:'Padre',enfermedad:'Arritmias cardíacas',observaciones:''},{familiar:'Padre',enfermedad:'Hipertensión arterial',observaciones:''},{familiar:'Padre',enfermedad:'Hipotiroidismo',observaciones:''}],
      antecedentes_personales:{enfermedades:[{diagnostico:'Sinusitis crónica',fecha:'',estado:'Activo'},{diagnostico:'Alergias respiratorias',fecha:'',estado:'Activo'},{diagnostico:'Enfisema bronquial',fecha:'',estado:'Activo'},{diagnostico:'Ataques de pánico',fecha:'',estado:'Activo'},{diagnostico:'Vértigo posicional',fecha:'',estado:'Activo'}],cirugias:[],internaciones:[]},
      medicacion_habitual:[{medicamento:'Bactrim',dosis:'1 comprimido',frecuencia:'Cada 12 hs x 7-10 días',medico:'Médico Clínico'},{medicamento:'Xalergin gotas nasales',dosis:'Gotas',frecuencia:'Cada 8 hs',medico:'Médico Clínico'},{medicamento:'Budesonida (Hebron 200)',dosis:'1 inhalación',frecuencia:'Una vez al día',medico:'Médico Clínico'},{medicamento:'Betahistina',dosis:'',frecuencia:'Continua',medico:'Médico Clínico'}],
      estudios:[],
      consultas:[{numero:1,fecha:'23/05/2026',profesional:'Médico Clínico',especialidad:'Clínica Médica',motivo:'Control de sinusitis crónica, alergias respiratorias y vértigo.',diagnostico_presuntivo:'Sinusitis crónica en reagudización. Vértigo posicional.',diagnostico_confirmado:'Sinusitis crónica, alergias respiratorias, enfisema bronquial, ataques de pánico, vértigo posicional.',sintomas:'Congestión nasal, alergias, vértigo, contracturas.',examen_fisico:'No especificado.',estudios_revisados:'Tomografía cerebral (revisión).',tratamiento:'Antibioticoterapia, descongestión nasal, kinesiología respiratoria.',medicacion:[{medicamento:'Bactrim',dosis:'1 comprimido',frecuencia:'Cada 12 hs',duracion:'7-10 días'},{medicamento:'Betahistina',dosis:'',frecuencia:'Continua',duracion:''}],contraindicaciones:'Evitar remedios naturales no comprobados.',interconsultas:'Quiropráctico (maniobras vestibulares).',proximos_estudios:'Lavado senos paranasales (condicional).',plan_seguimiento:'Repetir maniobras de otolitos. Continuar kinesiología.',fecha_proximo_control:'30 días.',observaciones:'Padre con antecedentes cardíacos importantes.'}],
      seguimiento_tratamientos:[],
      agenda_controles:[{especialidad:'Clínica Médica',fecha:'Junio 2026',estado:'Pendiente'}],
      created_at:new Date().toISOString(),updated_at:new Date().toISOString()
    };
    Store.savePatients(patients);
  }

  // Pre-cargar Drive URL si no está configurada
  const cfg=Store.getConfig();
  if(!cfg.drive_folder_url){
    cfg.drive_folder_url='https://drive.google.com/drive/folders/1zh-vH6LczkHJYTjWQGE0bvlU7PuU9nG7?usp=sharing';
    cfg.drive_folder_id='1zh-vH6LczkHJYTjWQGE0bvlU7PuU9nG7';
    Store.saveConfig(cfg);
  }

  // Verificar si hay sesión activa
  const currentUser=Store.getCurrentUser();
  if(currentUser){
    showApp();
  } else {
    showLoginScreen();
  }
});
