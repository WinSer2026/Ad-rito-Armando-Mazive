/* ============================================================
   Repositório de Adérito Mazive
   Aplicação estática: autenticação, perfis, pastas e documentos.
   Os metadados ficam em localStorage; os ficheiros enviados,
   em IndexedDB. Os PDFs iniciais são servidos de /arquivos/.
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Configuração e estado ---------- */
  var DB_NAME = 'armazem-db';
  var DB_STORE = 'files';
  var LS_USERS = 'armazem.users';
  var LS_FOLDERS = 'armazem.folders';
  var LS_FILES = 'armazem.files';
  var LS_SESSION = 'armazem.session';
  var LS_THEME = 'armazem.theme';
  var LS_ATTEMPTS = 'armazem.loginAttempts';
  var LS_AUDIT = 'armazem.audit';
  var SEED_VERSION = 'armazem.seed.v3';

  /* ---------- Segurança (endurecimento) ---------- */
  var MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB por ficheiro
  var SESSION_TTL = 8 * 60 * 60 * 1000; // sessão máxima: 8 horas
  var IDLE_TTL = 30 * 60 * 1000; // inatividade máxima: 30 minutos
  var MAX_LOGIN_ATTEMPTS = 5; // tentativas falhadas antes do bloqueio
  var MIN_PASSWORD_LENGTH = 8;
  var BLOCKED_EXTENSIONS = ['html', 'htm', 'xhtml', 'js', 'mjs', 'cjs', 'exe', 'bat', 'cmd', 'sh', 'php', 'jsp', 'asp', 'aspx', 'jar', 'scr', 'com', 'vbs', 'ps1', 'msi', 'dll', 'so', 'dylib'];
  var SEED_PASSWORD_HASH = 'sha256$armazem-seed-v1$0f5035d4efa10a32910111907adcce570abcf725534dd5ec1c40f9d6ef78b18c';

  var ROLES = { tecnico: 'Técnico', simples: 'Simples' };
  var ACCESS = {
    leitura: { label: 'Leitura', canAdd: false },
    'leitura-escrita': { label: 'Leitura e escrita', canAdd: true },
    completo: { label: 'Completo', canAdd: true }
  };
  var SEED_DOCUMENTS = [
    { name: 'Referencias_APA7a.pdf', size: 176099 },
    { name: 'Referencias_APA7b.pdf', size: 293861 },
    { name: 'T1_paginas_relevantes.pdf', size: 460021 },
    { name: 'T2_paginas_relevantes.pdf', size: 666459 },
    { name: 'T3_paginas_relevantes.pdf', size: 453409 },
    { name: 'T4_paginas_relevantes.pdf', size: 771475 },
    { name: 'T5_paginas_relevantes.pdf', size: 1107193 },
    { name: 'T6_paginas_relevantes.pdf', size: 1269098 },
    { name: 'T7_paginas_relevantes.pdf', size: 1590880 },
    { name: 'T8_paginas_relevantes.pdf', size: 780683 },
    { name: 'T9_paginas_relevantes.pdf', size: 1157263 }
  ];

  var state = {
    currentUser: null,
    users: [],
    folders: [],
    files: [],
    activeFolderId: null,
    selectedFileId: null,
    searchTerm: '',
    view: 'profile',
    theme: 'light',
    pendingFiles: [],
    folderSort: 'name-asc',
    fileSort: 'date-desc'
  };
  var dbPromise = null;
  var toastTimer = null;
  var previewObjectUrl = null;
  var previewRequest = 0;
  var lastFocusedElement = null;
  var previewLastFocusedElement = null;
  var folderDownloadPending = {};
  var pendingUploads = {};
  var staticFetches = {};
  var filesRenderKey = '';
  var foldersRenderKey = '';
  var usersRenderKey = '';
  var profilesRenderKey = '';
  var suggestionsRenderKey = '';
  var searchDebounced = debounce(function () {
    if (state.currentUser) renderFiles();
  }, 180);

  /* ---------- Utilitários ---------- */
  function $(id) { return document.getElementById(id); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }
  function debounce(callback, delay) {
    var timer = null;
    function debounced() {
      var args = arguments;
      var context = this;
      clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        callback.apply(context, args);
      }, delay);
    }
    debounced.cancel = function () {
      clearTimeout(timer);
      timer = null;
    };
    return debounced;
  }
  function mapWithConcurrency(items, limit, worker) {
    var results = new Array(items.length);
    var nextIndex = 0;
    var firstError = null;
    function runNext() {
      if (nextIndex >= items.length) return Promise.resolve();
      var index = nextIndex;
      nextIndex += 1;
      return Promise.resolve().then(function () {
        return worker(items[index], index);
      }).then(function (result) {
        results[index] = result;
      }, function (error) {
        if (!firstError) firstError = error;
      }).then(runNext);
    }
    var runners = [];
    var count = items.length ? Math.max(1, Math.min(limit || 1, items.length)) : 0;
    for (var index = 0; index < count; index += 1) runners.push(runNext());
    return Promise.all(runners).then(function () {
      if (firstError) throw firstError;
      return results;
    });
  }
  function icon(name, extraClass) {
    return '<svg class="icon ' + (extraClass || '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }
  function initTheme() {
    var saved = storageGet(LS_THEME);
    state.theme = saved === 'dark' || saved === 'light' ? saved : 'light';
    applyTheme();
  }
  function applyTheme() {
    var dark = state.theme === 'dark';
    var label = dark ? 'Ativar modo claro' : 'Ativar modo escuro';
    document.documentElement.setAttribute('data-theme', state.theme);
    var button = $('themeToggleBtn');
    if (!button) return;
    button.setAttribute('aria-label', label);
    button.setAttribute('title', label);
    button.setAttribute('aria-pressed', dark ? 'true' : 'false');
    $('themeToggleLabel').textContent = label;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#1e1e24' : '#e8e4d9');
  }
  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    storageSet(LS_THEME, state.theme);
    applyTheme();
    toast(state.theme === 'dark' ? 'Modo escuro ativado.' : 'Modo claro ativado.', 'info');
  }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    if (!parts[0]) return '?';
    return (parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase();
  }
  function fmtSize(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }
  function fmtDate(timestamp) {
    if (!timestamp) return '—';
    var date = new Date(timestamp);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('pt-PT') + ' ' + date.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  }
  function fileType(file) {
    var extension = (file.name.split('.').pop() || '').toLowerCase();
    var type = file.type || '';
    if (type === 'application/pdf' || extension === 'pdf') return { label: 'PDF', className: 'file-type-pdf' };
    if (type.indexOf('image/') === 0 || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].indexOf(extension) >= 0) return { label: extension === 'svg' ? 'SVG' : 'IMG', className: 'file-type-image' };
    if (['doc', 'docx', 'odt', 'rtf', 'txt', 'md'].indexOf(extension) >= 0) return { label: extension === 'docx' ? 'DOCX' : extension.toUpperCase(), className: 'file-type-document' };
    if (['xls', 'xlsx', 'csv', 'ods'].indexOf(extension) >= 0) return { label: extension === 'xlsx' ? 'XLSX' : extension.toUpperCase(), className: 'file-type-spreadsheet' };
    if (['ppt', 'pptx', 'odp'].indexOf(extension) >= 0) return { label: extension === 'pptx' ? 'PPTX' : extension.toUpperCase(), className: 'file-type-presentation' };
    if (['zip', 'rar', '7z', 'tar', 'gz'].indexOf(extension) >= 0) return { label: extension.toUpperCase(), className: 'file-type-archive' };
    if (type.indexOf('audio/') === 0 || type.indexOf('video/') === 0 || ['mp3', 'wav', 'mp4', 'mov', 'avi', 'mkv'].indexOf(extension) >= 0) return { label: 'MEDIA', className: 'file-type-media' };
    if (['js', 'css', 'html', 'json', 'py', 'java', 'php', 'sql'].indexOf(extension) >= 0) return { label: extension.toUpperCase(), className: 'file-type-code' };
    return { label: (extension || 'FILE').slice(0, 5).toUpperCase(), className: 'file-type-default' };
  }
  function accessFor(user) { return ACCESS[user.access] || ACCESS['leitura-escrita']; }
  function compareNames(a, b) {
    return String(a || '').localeCompare(String(b || ''), 'pt', { sensitivity: 'base', numeric: true });
  }
  function sortItems(items, mode, dateKey) {
    return items.slice().sort(function (a, b) {
      var result;
      if (mode === 'name-asc' || mode === 'name-desc') {
        result = compareNames(a.name, b.name);
        if (mode === 'name-desc') result = -result;
      } else {
        result = (Number(a[dateKey]) || 0) - (Number(b[dateKey]) || 0);
        if (mode === 'date-desc') result = -result;
      }
      return result;
    });
  }
  function getSortedFolders() { return sortItems(visibleFolders(), state.folderSort, 'createdAt'); }
  function getSortedFiles(files) { return sortItems(files, state.fileSort, 'created'); }
  function updateSortButton(button, mode, criterion) {
    var isName = criterion === 'name';
    var prefix = isName ? 'name-' : 'date-';
    var active = mode.indexOf(prefix) === 0;
    var descending = mode === prefix + 'desc';
    var symbol = button.querySelector('.sort-symbol');
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (symbol) symbol.textContent = isName ? (descending ? 'Z–A' : 'A–Z') : (descending ? '↓' : '↑');
    var label = isName ? 'Ordenar alfabeticamente' : 'Ordenar por data';
    if (active) label += descending ? ' decrescente' : ' crescente';
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  function syncSortControls() {
    updateSortButton($('folderNameSortBtn'), state.folderSort, 'name');
    updateSortButton($('folderDateSortBtn'), state.folderSort, 'date');
    updateSortButton($('fileNameSortBtn'), state.fileSort, 'name');
    updateSortButton($('fileDateSortBtn'), state.fileSort, 'date');
  }
  function resetSortState() {
    state.folderSort = 'name-asc';
    state.fileSort = 'date-desc';
    syncSortControls();
  }
  function toggleSort(criterion, target) {
    var current = target === 'folder' ? state.folderSort : state.fileSort;
    var next;
    if (criterion === 'name') next = current === 'name-asc' ? 'name-desc' : 'name-asc';
    else next = current === 'date-asc' ? 'date-desc' : 'date-asc';
    if (target === 'folder') {
      state.folderSort = next;
      renderFolders();
    } else {
      state.fileSort = next;
      renderFiles();
    }
    syncSortControls();
  }

  /* ---------- Armazenamento local tolerante a erros ---------- */
  function storageGet(key) { try { return window.localStorage.getItem(key); } catch (error) { return null; } }
  function storageSet(key, value) { try { window.localStorage.setItem(key, value); } catch (error) { /* modo privado */ } }
  function storageRemove(key) { try { window.localStorage.removeItem(key); } catch (error) { /* modo privado */ } }
  function loadJSON(key) {
    try { var value = JSON.parse(storageGet(key)); return Array.isArray(value) ? value : []; }
    catch (error) { return []; }
  }
  function saveUsers() { storageSet(LS_USERS, JSON.stringify(state.users)); }
  function saveFolders() { storageSet(LS_FOLDERS, JSON.stringify(state.folders)); }
  function saveFiles() {
    var persisted = state.files.filter(function (file) { return !pendingUploads[file.id]; });
    storageSet(LS_FILES, JSON.stringify(persisted));
  }

  /* ---------- Senhas com hash (nunca em texto simples) ---------- */
  function randomSalt() {
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function fnvHash(text) {
    // Fallback apenas para contextos sem WebCrypto (ex.: file://). Mais fraco que SHA-256.
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return ('0000000' + hash.toString(16)).slice(-8);
  }
  function hashPassword(password) {
    var salt = randomSalt();
    var payload = salt + ':' + String(password);
    if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)).then(function (buffer) {
        var hex = Array.prototype.map.call(new Uint8Array(buffer), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        return 'sha256$' + salt + '$' + hex;
      });
    }
    return Promise.resolve('fnv$' + salt + '$' + fnvHash(payload));
  }
  function verifyPassword(password, stored) {
    if (!stored || typeof stored !== 'string') return Promise.resolve(false);
    var parts = stored.split('$');
    if (parts.length !== 3) return Promise.resolve(false);
    var algorithm = parts[0], salt = parts[1], expected = parts[2];
    var payload = salt + ':' + String(password);
    if (algorithm === 'sha256' && window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)).then(function (buffer) {
        var hex = Array.prototype.map.call(new Uint8Array(buffer), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        return timingSafeEqual(hex, expected);
      }).catch(function () { return false; });
    }
    if (algorithm === 'fnv') return Promise.resolve(timingSafeEqual(fnvHash(payload), expected));
    return Promise.resolve(false);
  }
  function timingSafeEqual(a, b) {
    var left = String(a), right = String(b);
    if (left.length !== right.length) return false;
    var diff = 0;
    for (var i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
    return diff === 0;
  }
  function isHashedPassword(stored) {
    return typeof stored === 'string' && (stored.indexOf('sha256$') === 0 || stored.indexOf('fnv$') === 0);
  }
  function migratePlaintextPasswords() {
    var jobs = state.users.filter(function (user) { return !isHashedPassword(user.password); }).map(function (user) {
      return hashPassword(user.password || '').then(function (hashed) {
        user.password = hashed;
        if (!user.mustChangePassword && user.password === SEED_PASSWORD_HASH) user.mustChangePassword = true;
      });
    });
    return Promise.all(jobs).then(function () { if (jobs.length) saveUsers(); });
  }
  function passwordPolicyError(password, isEdit) {
    if (!password) return isEdit ? '' : 'Defina uma senha.';
    if (String(password).length < MIN_PASSWORD_LENGTH) return 'A senha deve ter pelo menos ' + MIN_PASSWORD_LENGTH + ' caracteres.';
    if (/^\s*$/.test(password)) return 'A senha não pode ser apenas espaços.';
    return '';
  }

  /* ---------- Registo de auditoria (sem segredos) ---------- */
  function loadAudit() {
    try { var value = JSON.parse(storageGet(LS_AUDIT)); return Array.isArray(value) ? value : []; }
    catch (error) { return []; }
  }
  function logEvent(type, detail) {
    try {
      var entries = loadAudit();
      entries.push({
        ts: Date.now(),
        type: String(type || 'evento'),
        user: state.currentUser ? (state.currentUser.username || state.currentUser.name || '') : '',
        detail: String(detail || '').slice(0, 160)
      });
      if (entries.length > 200) entries = entries.slice(entries.length - 200);
      storageSet(LS_AUDIT, JSON.stringify(entries));
    } catch (error) { /* registo indisponível */ }
    renderAudit();
  }
  function renderAudit() {
    var list = $('auditList');
    if (!list) return;
    var entries = loadAudit().slice().reverse();
    list.innerHTML = '';
    if (!entries.length) {
      var empty = document.createElement('li');
      empty.className = 'audit-empty';
      empty.textContent = 'Ainda não há eventos registados.';
      list.appendChild(empty);
      return;
    }
    entries.slice(0, 60).forEach(function (entry) {
      var item = document.createElement('li');
      var time = document.createElement('time');
      time.textContent = fmtDate(entry.ts);
      var type = document.createElement('span');
      type.className = 'audit-type';
      type.textContent = entry.type;
      item.appendChild(time);
      item.appendChild(type);
      if (entry.user) {
        var user = document.createElement('span');
        user.className = 'audit-user';
        user.textContent = '@' + entry.user;
        item.appendChild(user);
      }
      if (entry.detail) {
        var detail = document.createElement('span');
        detail.textContent = entry.detail;
        item.appendChild(detail);
      }
      list.appendChild(item);
    });
  }

  /* ---------- Proteção contra força bruta ---------- */
  function loadAttempts() {
    try { var value = JSON.parse(storageGet(LS_ATTEMPTS)); return value && typeof value === 'object' ? value : { count: 0, lockedUntil: 0 }; }
    catch (error) { return { count: 0, lockedUntil: 0 }; }
  }
  function saveAttempts(attempts) { storageSet(LS_ATTEMPTS, JSON.stringify(attempts)); }
  function loginLockRemaining() {
    var attempts = loadAttempts();
    var remaining = (attempts.lockedUntil || 0) - Date.now();
    return remaining > 0 ? remaining : 0;
  }
  function registerFailedLogin() {
    var attempts = loadAttempts();
    attempts.count = (attempts.count || 0) + 1;
    if (attempts.count >= MAX_LOGIN_ATTEMPTS) {
      var exponent = Math.min(attempts.count - MAX_LOGIN_ATTEMPTS, 4);
      attempts.lockedUntil = Date.now() + 60000 * Math.pow(2, exponent);
    }
    saveAttempts(attempts);
  }
  function clearFailedLogins() { saveAttempts({ count: 0, lockedUntil: 0 }); }

  /* ---------- Dados iniciais, sem apagar dados existentes ---------- */
  function seed() {
    var seeded = storageGet(SEED_VERSION);
    if (!seeded) {
      var goenhaId = uid();
      var folderId = uid();
      state.users = [{
        id: goenhaId, username: 'Goenha', password: SEED_PASSWORD_HASH, name: 'Goenha',
        role: 'tecnico', access: 'completo', createdAt: Date.now(), mustChangePassword: true
      }];
      state.folders = [{ id: folderId, name: 'Documentos', ownerId: goenhaId, createdAt: Date.now() }];
      state.files = SEED_DOCUMENTS.map(function (document, index) {
        return {
          id: uid() + index, name: document.name, type: 'application/pdf', size: document.size,
          folderId: folderId, ownerId: goenhaId, source: 'static', path: 'arquivos/' + document.name,
          created: Date.now() + index
        };
      });
      storageSet(SEED_VERSION, '1');
    } else {
      state.users = loadJSON(LS_USERS);
      state.folders = loadJSON(LS_FOLDERS);
      state.files = loadJSON(LS_FILES);
    }
    normalizeState();
    saveUsers(); saveFolders(); saveFiles();
  }
  function normalizeState() {
    state.users.forEach(function (user) {
      if (!user.id) user.id = uid();
      if (!user.name) user.name = user.username || 'Utilizador';
      if (!user.username) user.username = user.name;
      if (!user.role) user.role = 'simples';
      if (!ACCESS[user.access]) user.access = user.role === 'tecnico' ? 'completo' : 'leitura-escrita';
      if (!user.createdAt) user.createdAt = Date.now();
    });
    if (!state.users.some(function (user) { return user.role === 'tecnico'; })) {
      var id = uid();
      var folderId = uid();
      state.users.push({ id: id, username: 'Goenha', password: SEED_PASSWORD_HASH, name: 'Goenha', role: 'tecnico', access: 'completo', createdAt: Date.now(), mustChangePassword: true });
      state.folders.push({ id: folderId, name: 'Documentos', ownerId: id, createdAt: Date.now() });
    }
  }

  /* ---------- IndexedDB ---------- */
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB indisponível')); return; }
      var request = window.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = function (event) {
        var database = event.target.result;
        if (!database.objectStoreNames.contains(DB_STORE)) database.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      request.onsuccess = function (event) { resolve(event.target.result); };
      request.onerror = function () { reject(request.error || new Error('Não foi possível abrir o armazenamento')); };
    });
    return dbPromise;
  }
  function idbPut(record) {
    return openDB().then(function (database) {
      return new Promise(function (resolve, reject) {
        var transaction = database.transaction(DB_STORE, 'readwrite');
        transaction.objectStore(DB_STORE).put(record);
        transaction.oncomplete = resolve;
        transaction.onerror = function () { reject(transaction.error); };
      });
    });
  }
  function idbGet(id) {
    return openDB().then(function (database) {
      return new Promise(function (resolve, reject) {
        var request = database.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(id);
        request.onsuccess = function () { resolve(request.result || null); };
        request.onerror = function () { reject(request.error); };
      });
    });
  }
  function getFileRecord(file) {
    if (pendingUploads[file.id]) return Promise.resolve({ id: file.id, blob: pendingUploads[file.id] });
    return idbGet(file.id);
  }
  function idbDelete(id) {
    return openDB().then(function (database) {
      return new Promise(function (resolve, reject) {
        var transaction = database.transaction(DB_STORE, 'readwrite');
        transaction.objectStore(DB_STORE).delete(id);
        transaction.oncomplete = resolve;
        transaction.onerror = function () { reject(transaction.error); };
      });
    });
  }

  /* ---------- Sessão e permissões ---------- */
  var idleTimer = null;
  function saveSession() {
    if (!state.currentUser) return;
    var now = Date.now();
    storageSet(LS_SESSION, JSON.stringify({
      userId: state.currentUser.id,
      token: randomSalt(),
      issuedAt: now,
      expiresAt: now + SESSION_TTL,
      lastActivity: now
    }));
    armIdleTimer();
  }
  function loadSession() {
    var raw = storageGet(LS_SESSION);
    if (!raw) return null;
    var session = null;
    try { session = JSON.parse(raw); } catch (error) { session = null; }
    // Compatibilidade: sessões antigas guardavam apenas o id do utilizador.
    if (typeof session === 'string') session = { userId: session, issuedAt: Date.now(), expiresAt: Date.now() + SESSION_TTL, lastActivity: Date.now() };
    if (!session || !session.userId) return null;
    if (session.expiresAt && Date.now() > session.expiresAt) { storageRemove(LS_SESSION); return null; }
    if (session.lastActivity && Date.now() - session.lastActivity > IDLE_TTL) { storageRemove(LS_SESSION); return null; }
    return state.users.find(function (user) { return user.id === session.userId; }) || null;
  }
  function touchSession() {
    var raw = storageGet(LS_SESSION);
    if (!raw) return;
    try {
      var session = JSON.parse(raw);
      if (!session || typeof session !== 'object') return;
      session.lastActivity = Date.now();
      storageSet(LS_SESSION, JSON.stringify(session));
    } catch (error) { /* sessão indisponível */ }
  }
  function armIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (state.currentUser) {
        logEvent('sessao_expirada', 'Sessão terminada por inatividade.');
        showLanding('A sua sessão terminou por inatividade. Entre novamente para continuar.');
      }
    }, IDLE_TTL);
  }
  function isTecnico() { return !!(state.currentUser && state.currentUser.role === 'tecnico'); }
  function canAdd() {
    if (!state.currentUser) return false;
    if (isTecnico()) return true;
    return !!accessFor(state.currentUser).canAdd;
  }
  function canDelete() {
    // A regra é deliberadamente baseada no papel: simples nunca apaga.
    return isTecnico();
  }
  function canDeleteFolder(folder) {
    // A eliminação de pastas e do respetivo conteúdo é exclusiva do técnico.
    return !!(isTecnico() && folder && isFolderVisible(folder));
  }
  function isFolderVisible(folder) {
    return !!folder && visibleFolders().some(function (item) { return item.id === folder.id; });
  }
  function canManageFolder(folder) {
    if (!state.currentUser || !folder || !canAdd()) return false;
    return isFolderVisible(folder);
  }
  function canManageFile(file) {
    return !!(state.currentUser && file && canAdd() && isFileVisible(file));
  }
  function visibleFolders() {
    if (!state.currentUser) return [];
    if (isTecnico()) return state.folders.slice();
    return state.folders.filter(function (folder) { return folder.ownerId === state.currentUser.id; });
  }
  function visibleFiles() {
    if (!state.currentUser) return [];
    if (isTecnico()) return state.files.slice();
    var folderIds = visibleFolders().map(function (folder) { return folder.id; });
    return state.files.filter(function (file) { return folderIds.indexOf(file.folderId) >= 0; });
  }
  function isFileVisible(file) { return visibleFiles().some(function (item) { return item.id === file.id; }); }
  function clearAppData() {
    filesRenderKey = '';
    foldersRenderKey = '';
    usersRenderKey = '';
    profilesRenderKey = '';
    suggestionsRenderKey = '';
    ['filesGrid', 'foldersGrid', 'usersTableBody', 'profilesList', 'fileSuggestions'].forEach(function (id) {
      var element = $(id);
      element.innerHTML = '';
      element.removeAttribute('data-rendered');
      element.setAttribute('aria-busy', 'false');
    });
    $('emptyState').classList.add('hidden');
    $('usersView').classList.add('hidden');
    $('searchInput').value = '';
  }
  function showLogin(message) {
    searchDebounced.cancel();
    state.currentUser = null;
    state.view = 'profile';
    state.activeFolderId = null;
    state.selectedFileId = null;
    state.pendingFiles = [];
    resetSortState();
    storageRemove(LS_SESSION);
    if (idleTimer) clearTimeout(idleTimer);
    closeModal();
    closePreview();
    closeSidebar();
    clearAppData();
    $('appView').classList.add('hidden');
    $('landingView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    $('loginForm').reset();
    clearTimeout(toastTimer);
    $('toast').classList.add('hidden');
    $('loginError').classList.add('hidden');
    $('loginNotice').textContent = message || '';
    $('loginNotice').classList.toggle('hidden', !message);
    $('loginUsername').focus();
  }
  function showLanding(message) {
    searchDebounced.cancel();
    state.currentUser = null;
    state.view = 'profile';
    state.activeFolderId = null;
    state.selectedFileId = null;
    state.pendingFiles = [];
    resetSortState();
    storageRemove(LS_SESSION);
    if (idleTimer) clearTimeout(idleTimer);
    closeModal();
    closePreview();
    closeSidebar();
    clearAppData();
    $('appView').classList.add('hidden');
    $('loginView').classList.add('hidden');
    $('landingView').classList.remove('hidden');
    clearTimeout(toastTimer);
    $('toast').classList.add('hidden');
    if (message) toast(message, 'info');
    window.scrollTo(0, 0);
  }
  function logout() {
    logEvent('logout', 'Sessão terminada pelo utilizador.');
    showLanding('Sessão terminada. Obrigado e até já!');
  }
  function doLogin(event) {
    event.preventDefault();
    var username = $('loginUsername').value.trim();
    var password = $('loginPassword').value;
    var error = $('loginError');
    var submitBtn = $('loginSubmitBtn');
    var lockRemaining = loginLockRemaining();
    if (lockRemaining > 0) {
      var seconds = Math.ceil(lockRemaining / 1000);
      error.textContent = 'Demasiadas tentativas falhadas. Tente novamente em ' + seconds + ' segundos.';
      error.classList.remove('hidden');
      return;
    }
    if (submitBtn) submitBtn.disabled = true;
    migratePlaintextPasswords().then(function () {
      var user = state.users.find(function (item) { return String(item.username).toLowerCase() === username.toLowerCase(); });
      if (!user) {
        // Mesmo caminho de verificação para não revelar se o utilizador existe.
        return verifyPassword(password, SEED_PASSWORD_HASH).then(function () { return null; });
      }
      return verifyPassword(password, user.password).then(function (ok) { return ok ? user : null; });
    }).then(function (user) {
      if (submitBtn) submitBtn.disabled = false;
      if (!user) {
        registerFailedLogin();
        logEvent('login_falha', 'Tentativa de login sem sucesso.');
        var remaining = loginLockRemaining();
        error.textContent = remaining > 0
          ? 'Utilizador ou senha incorretos. Conta bloqueada por ' + Math.ceil(remaining / 1000) + ' segundos.'
          : 'Utilizador ou senha incorretos. Verifique os dados e tente novamente.';
        error.classList.remove('hidden');
        $('loginPassword').focus();
        return;
      }
      clearFailedLogins();
      state.currentUser = user;
      saveSession();
      logEvent('login_sucesso', 'Login efetuado.');
      $('loginView').classList.add('hidden');
      $('landingView').classList.add('hidden');
      $('appView').classList.remove('hidden');
      error.classList.add('hidden');
      $('loginNotice').classList.add('hidden');
      $('loginPassword').value = '';
      initApp();
      toast('Bem-vindo(a), ' + (user.name || user.username) + '!', 'success');
    }).catch(function () {
      if (submitBtn) submitBtn.disabled = false;
      error.textContent = 'Não foi possível verificar as credenciais. Tente novamente.';
      error.classList.remove('hidden');
    });
  }

  /* ---------- Navegação e interface ---------- */
  function initApp() {
    if (!state.currentUser) { showLogin(''); return; }
    searchDebounced.cancel();
    state.activeFolderId = null;
    state.selectedFileId = null;
    state.searchTerm = '';
    $('searchInput').value = '';
    syncSortControls();
    renderSidebar();
    renderUsers();
    renderAudit();
    var banner = $('securityBanner');
    if (banner) banner.classList.toggle('hidden', !state.currentUser.mustChangePassword);
    showView('profile');
    renderFolders();
    renderFiles();
    renderStorage();
  }
  function showView(view) {
    if (view === 'users' && !isTecnico()) view = 'profile';
    state.view = view;
    var isUsers = view === 'users';
    $('profileView').classList.toggle('hidden', isUsers);
    $('usersView').classList.toggle('hidden', !isUsers);
    $('navProfile').classList.toggle('active', !isUsers);
    $('navUsers').classList.toggle('active', isUsers);
    $('searchBox').classList.toggle('hidden', isUsers);
    $('topbarTitle').textContent = isUsers ? 'Utilizadores' : 'O meu perfil';
    if (isUsers) renderUsers();
    closeSidebar();
  }
  function renderSidebar() {
    var user = state.currentUser;
    if (!user) return;
    var profilesKey = JSON.stringify([
      isTecnico(), user.id,
      state.users.map(function (profile) { return [profile.id, profile.name, profile.username]; })
    ]);
    $('userAvatar').textContent = initials(user.name || user.username);
    $('userName').textContent = user.name || user.username;
    var roleBadge = $('userRole');
    roleBadge.textContent = ROLES[user.role] + (user.role === 'simples' ? ' · ' + accessFor(user).label : '');
    roleBadge.className = 'role-badge role-' + user.role;
    $('navUsers').style.display = isTecnico() ? '' : 'none';
    $('navUsersRow').style.display = isTecnico() ? '' : 'none';
    $('profilesSection').style.display = isTecnico() ? '' : 'none';
    $('newFolderBtn').style.display = canAdd() ? '' : 'none';
    $('uploadBtn').style.display = canAdd() ? '' : 'none';

    var list = $('profilesList');
    if (profilesKey === profilesRenderKey && list.getAttribute('data-rendered') === 'true') {
      renderStorage();
      return;
    }
    profilesRenderKey = profilesKey;
    list.setAttribute('data-rendered', 'true');
    list.innerHTML = '';
    if (isTecnico()) {
      state.users.forEach(function (profile) {
        var row = document.createElement('div');
        row.className = 'profile-row';
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'profile-link icon-action';
        var profileName = profile.name || profile.username;
        button.innerHTML = icon('user') + '<span class="sr-only">' + escapeHtml(profileName) + '</span>';
        button.setAttribute('aria-label', 'Entrar como ' + profileName);
        button.title = 'Entrar como ' + profileName + ' — credenciais necessárias';
        button.addEventListener('click', function () { requestProfileLogin(profile); });
        var label = document.createElement('span');
        label.className = 'profile-label';
        label.textContent = profileName;
        row.appendChild(button);
        row.appendChild(label);
        list.appendChild(row);
      });
    }
    renderStorage();
  }
  function renderStorage() {
    var files = visibleFiles();
    var folders = visibleFolders();
    var total = files.reduce(function (sum, file) { return sum + (file.size || 0); }, 0);
    var percentage = Math.min(100, Math.round((total / (50 * 1024 * 1024)) * 100));
    $('storageText').textContent = files.length + ' ficheiros · ' + fmtSize(total);
    $('storageBarFill').style.width = percentage + '%';
    $('statFiles').textContent = files.length;
    $('statFolders').textContent = folders.length;
    $('statStorage').textContent = fmtSize(total);
  }

  /* ---------- Pastas e ficheiros ---------- */
  function folderName(id) {
    var folder = state.folders.find(function (item) { return item.id === id; });
    return folder ? folder.name : '';
  }
  function renderFolders() {
    var grid = $('foldersGrid');
    var folders = getSortedFolders();
    var files = visibleFiles();
    var key = JSON.stringify([
      state.currentUser && state.currentUser.id,
      state.currentUser && state.currentUser.role,
      state.currentUser && state.currentUser.access,
      state.activeFolderId,
      folders.map(function (folder) { return [folder.id, folder.name, folder.ownerId, folder.createdAt]; }),
      files.map(function (file) { return [file.id, file.folderId]; })
    ]);
    $('folderCount').textContent = folders.length + (folders.length === 1 ? ' pasta' : ' pastas');
    grid.classList.toggle('long-list', folders.length > 40);
    if (key === foldersRenderKey && grid.getAttribute('data-rendered') === 'true') return;
    foldersRenderKey = key;
    grid.setAttribute('data-rendered', 'true');
    grid.setAttribute('aria-busy', 'false');
    grid.innerHTML = '';
    if (!folders.length) {
      grid.innerHTML = '<div class="folders-empty">Ainda não tem pastas. ' + (canAdd() ? 'Crie a primeira para organizar os documentos.' : 'Peça ao técnico para criar uma pasta.') + '</div>';
      return;
    }
    folders.forEach(function (folder) {
      var count = files.filter(function (file) { return file.folderId === folder.id; }).length;
      var canManage = canManageFolder(folder);
      var canRemoveFolder = canDeleteFolder(folder);
      var item = document.createElement('div');
      item.className = 'folder-item has-actions' + (canRemoveFolder ? ' has-delete' : '');
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'folder-chip folder-card' + (state.activeFolderId === folder.id ? ' active' : '');
      button.innerHTML =
        '<span class="folder-card-top"><span class="folder-icon-wrap">' + icon('folder') + '</span><span class="folder-arrow">' + icon('chevron-right') + '</span></span>' +
        '<span class="folder-card-info"><span class="folder-name">' + escapeHtml(folder.name) + '</span><span class="folder-meta">' + count + (count === 1 ? ' ficheiro' : ' ficheiros') + '</span></span>';
      button.addEventListener('click', function () {
        state.selectedFileId = null;
        state.activeFolderId = state.activeFolderId === folder.id ? null : folder.id;
        renderFolders();
        renderFiles();
      });
      item.appendChild(button);
      var actions = document.createElement('div');
      actions.className = 'folder-item-actions';
      var downloadButton = document.createElement('button');
      downloadButton.type = 'button';
      downloadButton.className = 'icon-button folder-download';
      downloadButton.setAttribute('data-act', 'download-folder');
      downloadButton.setAttribute('aria-label', 'Baixar pasta completa ' + folder.name);
      downloadButton.title = 'Baixar pasta completa';
      downloadButton.innerHTML = icon('download');
      downloadButton.addEventListener('click', function (event) {
        event.stopPropagation();
        downloadFolder(folder);
      });
      actions.appendChild(downloadButton);
      if (canManage) {
        var renameButton = document.createElement('button');
        renameButton.type = 'button';
        renameButton.className = 'icon-button folder-rename';
        renameButton.setAttribute('data-act', 'rename-folder');
        renameButton.setAttribute('aria-label', 'Renomear pasta ' + folder.name);
        renameButton.title = 'Renomear pasta';
        renameButton.innerHTML = icon('edit');
        renameButton.addEventListener('click', function (event) {
          event.stopPropagation();
          openRenameFolderModal(folder);
        });
        actions.appendChild(renameButton);
      }
      if (canRemoveFolder) {
        var deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'icon-button folder-delete danger';
        deleteButton.setAttribute('data-act', 'delete-folder');
        deleteButton.setAttribute('aria-label', 'Apagar pasta ' + folder.name);
        deleteButton.title = 'Apagar pasta';
        deleteButton.innerHTML = icon('trash');
        deleteButton.addEventListener('click', function (event) {
          event.stopPropagation();
          confirmDeleteFolder(folder);
        });
        actions.appendChild(deleteButton);
      }
      item.appendChild(actions);
      grid.appendChild(item);
    });
  }
  function toggleFileDetails(fileId) {
    state.selectedFileId = state.selectedFileId === fileId ? null : fileId;
    renderFiles();
  }
  function updateFileSuggestions() {
    var list = $('fileSuggestions');
    if (!list) return;
    var seen = Object.create(null);
    var names = getSortedFiles(visibleFiles()).map(function (file) { return file.name; }).filter(function (name) {
      if (!name || seen[name]) return false;
      seen[name] = true;
      return true;
    }).slice(0, 100);
    var key = JSON.stringify(names);
    if (key === suggestionsRenderKey && list.getAttribute('data-rendered') === 'true') return;
    suggestionsRenderKey = key;
    list.setAttribute('data-rendered', 'true');
    list.innerHTML = '';
    names.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      list.appendChild(option);
    });
  }
  function renderFiles() {
    var grid = $('filesGrid');
    var empty = $('emptyState');
    var term = state.searchTerm.toLowerCase();
    var files = getSortedFiles(visibleFiles().filter(function (file) {
      if (state.activeFolderId && file.folderId !== state.activeFolderId) return false;
      if (term && file.name.toLowerCase().indexOf(term) < 0) return false;
      return true;
    }));
    if (state.selectedFileId && !files.some(function (file) { return file.id === state.selectedFileId; })) state.selectedFileId = null;

    var key = JSON.stringify([
      state.currentUser && state.currentUser.id,
      state.currentUser && state.currentUser.role,
      state.currentUser && state.currentUser.access,
      state.activeFolderId,
      state.selectedFileId,
      state.searchTerm,
      state.fileSort,
      state.folders.map(function (folder) { return [folder.id, folder.name]; }),
      files.map(function (file) { return [file.id, file.name, file.size, file.folderId, file.created, file.type, file.source]; })
    ]);
    $('filesCount').textContent = files.length + (files.length === 1 ? ' ficheiro' : ' ficheiros');
    $('filesTitle').textContent = state.activeFolderId ? 'Ficheiros em “' + folderName(state.activeFolderId) + '”' : 'Ficheiros';
    grid.classList.toggle('long-list', files.length > 40);
    updateFileSuggestions();
    if (!files.length) {
      empty.classList.remove('hidden');
      $('emptyTitle').textContent = term ? 'Nenhum resultado encontrado' : 'Nenhum ficheiro encontrado';
      $('emptyHint').textContent = term ? 'Tente pesquisar por outro nome.' : (canAdd() ? 'Carregue o primeiro ficheiro ou arraste-o para esta área.' : 'Não tem permissão para adicionar ficheiros.');
    } else {
      empty.classList.add('hidden');
    }
    if (key === filesRenderKey && grid.getAttribute('data-rendered') === 'true') return;
    filesRenderKey = key;
    grid.setAttribute('data-rendered', 'true');
    grid.setAttribute('aria-busy', 'false');
    grid.innerHTML = '';
    if (!files.length) return;

    files.forEach(function (file) {
      var isSelected = state.selectedFileId === file.id;
      var card = document.createElement('article');
      card.className = 'file-card' + (isSelected ? ' is-selected' : '');
      card.setAttribute('data-file-id', file.id);
      var type = fileType(file);
      var folder = folderName(file.folderId);
      // Data e tipo ficam nos detalhes; o cartão mostra apenas o essencial.
      var meta = fmtSize(file.size);
      if (isTecnico() && folder) meta += ' · ' + folder;
      var detailsId = 'file-details-' + String(file.id).replace(/[^a-zA-Z0-9_-]/g, '');
      var actions = '<button type="button" class="btn btn-secondary btn-sm icon-action" data-act="preview" aria-label="Ver ' + escapeHtml(file.name) + '" title="Ver">' + icon('eye') + '<span class="sr-only">Ver</span></button>' +
        '<button type="button" class="btn btn-secondary btn-sm icon-action" data-act="download" aria-label="Descarregar ' + escapeHtml(file.name) + '" title="Descarregar">' + icon('download') + '<span class="sr-only">Descarregar</span></button>';
      if (canManageFile(file)) actions += '<button type="button" class="icon-button file-rename" data-act="rename" aria-label="Renomear ' + escapeHtml(file.name) + '" title="Renomear ficheiro">' + icon('edit') + '<span class="sr-only">Renomear</span></button>';
      if (canDelete()) actions += '<button type="button" class="btn btn-danger btn-sm icon-action" data-act="delete" aria-label="Apagar ' + escapeHtml(file.name) + '" title="Apagar">' + icon('trash') + '<span class="sr-only">Apagar</span></button>';
      var details = '<div id="' + detailsId + '" class="file-details' + (isSelected ? '' : ' hidden') + '">' +
        '<div class="file-details-meta">' +
          '<span><small>Tipo</small><strong>' + escapeHtml(type.label) + '</strong></span>' +
          '<span><small>Tamanho</small><strong>' + escapeHtml(fmtSize(file.size)) + '</strong></span>' +
          '<span><small>Pasta</small><strong>' + escapeHtml(folder || 'Sem pasta') + '</strong></span>' +
          '<span><small>Adicionado</small><strong>' + escapeHtml(fmtDate(file.created)) + '</strong></span>' +
        '</div>' +
        '<div class="file-actions">' + actions + '</div>' +
      '</div>';
      card.innerHTML =
        '<div class="file-card-top"><span class="file-type ' + type.className + '">' + escapeHtml(type.label) + '</span>' +
        '<div class="file-card-info"><button type="button" class="file-name" data-act="details" aria-expanded="' + (isSelected ? 'true' : 'false') + '" aria-controls="' + detailsId + '" title="' + (isSelected ? 'Ocultar detalhes' : 'Mostrar detalhes') + ' de ' + escapeHtml(file.name) + '">' + escapeHtml(file.name) + '</button>' +
        '<span class="file-expand-indicator" aria-hidden="true">' + icon('chevron-right') + '</span>' +
        '<div class="file-meta">' + escapeHtml(meta) + '</div></div></div>' + details;
      card.querySelectorAll('[data-act]').forEach(function (element) {
        element.addEventListener('click', function (event) {
          event.stopPropagation();
          var action = element.getAttribute('data-act');
          if (action === 'details') toggleFileDetails(file.id);
          else if (action === 'preview') previewFile(file);
          else if (action === 'download') downloadFile(file);
          else if (action === 'rename') openRenameFileModal(file);
          else if (action === 'delete') confirmDelete(file);
        });
      });
      card.addEventListener('click', function (event) {
        if (event.target.closest && event.target.closest('[data-act], .file-details')) return;
        toggleFileDetails(file.id);
      });
      grid.appendChild(card);
    });
  }

  /* ---------- Gestão de utilizadores (somente técnico) ---------- */
  function renderUsers() {
    var body = $('usersTableBody');
    var key = JSON.stringify([
      isTecnico(),
      state.currentUser && state.currentUser.id,
      state.currentUser && state.currentUser.role,
      state.currentUser && state.currentUser.access,
      state.users.map(function (user) { return [user.id, user.username, user.name, user.role, user.access, user.createdAt]; })
    ]);
    if (key === usersRenderKey && body.getAttribute('data-rendered') === 'true') return;
    usersRenderKey = key;
    body.setAttribute('data-rendered', 'true');
    body.setAttribute('aria-busy', 'false');
    body.innerHTML = '';
    if (!isTecnico()) return;
    state.users.forEach(function (user) {
      var row = document.createElement('tr');
      row.className = 'user-row';
      var accessLabel = user.role === 'tecnico' ? 'Administração total' : accessFor(user).label;
      var accessClass = user.role === 'tecnico' ? 'nivel-admin' : (user.access === 'leitura' ? 'nivel-leitura' : (user.access === 'completo' ? 'nivel-completo' : 'nivel-leitura-escrita'));
      var name = user.name || user.username;
      row.innerHTML =
        '<td data-label="Utilizador"><div class="user-cell"><span class="avatar">' + escapeHtml(initials(name)) + '</span><span>' + escapeHtml(name) + '<small>@' + escapeHtml(user.username) + '</small></span></div></td>' +
        '<td data-label="Tipo"><span class="badge ' + user.role + '">' + ROLES[user.role] + '</span></td>' +
        '<td data-label="Nível"><span class="badge ' + accessClass + '">' + escapeHtml(accessLabel) + '</span></td>' +
        '<td data-label="Criado em" class="muted">' + escapeHtml(fmtDate(user.createdAt)) + '</td>' +
        '<td data-label="Ações"><div class="row-actions"><button type="button" class="icon-button" data-act="edit" aria-label="Editar ' + escapeHtml(name) + '" title="Editar">' + icon('edit') + '</button>' +
        (user.id !== state.currentUser.id ? '<button type="button" class="icon-button danger" data-act="delete" aria-label="Remover ' + escapeHtml(name) + '" title="Remover">' + icon('trash') + '</button>' : '') + '</div></td>';
      row.querySelectorAll('[data-act]').forEach(function (element) {
        element.addEventListener('click', function () {
          var action = element.getAttribute('data-act');
          if (action === 'edit') openUserModal(user);
          else if (action === 'delete') confirmDeleteUser(user);
        });
      });
      body.appendChild(row);
    });
  }
  function requestProfileLogin(profile) {
    if (!isTecnico()) return;
    showLogin('Para aceder ao perfil de ' + (profile.name || profile.username) + ', introduza o nome de utilizador e a senha desse perfil.');
  }
  function openUserModal(user) {
    if (!isTecnico()) return;
    var isEdit = !!user;
    var model = user || { name: '', username: '', role: 'simples', access: 'leitura-escrita' };
    openModal(isEdit ? 'Editar utilizador' : 'Novo utilizador',
      '<div class="field"><label for="user_name">Nome completo</label><input id="user_name" type="text" value="' + escapeHtml(model.name) + '" placeholder="Ex.: Ana Silva"></div>' +
      '<div class="field"><label for="user_username">Nome de utilizador</label><input id="user_username" type="text" value="' + escapeHtml(model.username) + '" placeholder="Ex.: ana.silva" autocomplete="off"></div>' +
      '<div class="field"><label for="user_password">' + (isEdit ? 'Nova senha (opcional)' : 'Senha') + '</label><input id="user_password" type="password" value="" autocomplete="new-password" placeholder="' + (isEdit ? 'Deixe em branco para manter a senha atual' : 'Senha de acesso') + '"><span class="hint">As senhas não são mostradas na interface.</span></div>' +
      '<div class="field"><label for="user_role">Tipo de utilizador</label><select id="user_role"><option value="simples"' + (model.role === 'simples' ? ' selected' : '') + '>Simples</option><option value="tecnico"' + (model.role === 'tecnico' ? ' selected' : '') + '>Técnico</option></select></div>' +
      '<div class="field"><label for="user_access">Nível de acesso</label><select id="user_access"><option value="leitura"' + (model.access === 'leitura' ? ' selected' : '') + '>Leitura — ver e descarregar</option><option value="leitura-escrita"' + (model.access === 'leitura-escrita' ? ' selected' : '') + '>Leitura e escrita — adicionar, sem apagar</option><option value="completo"' + (model.access === 'completo' ? ' selected' : '') + '>Completo — adicionar e gerir documentos</option></select><span class="hint">Perfis simples só acedem ao próprio perfil, não veem outros utilizadores e nunca podem apagar ficheiros.</span></div>',
      [
        { label: 'Cancelar', cls: 'btn-secondary', fn: closeModal },
        { label: isEdit ? 'Guardar alterações' : 'Criar utilizador', cls: 'btn-primary', fn: function () {
            var name = $('user_name').value.trim();
            var username = $('user_username').value.trim();
            var password = $('user_password').value;
            var role = $('user_role').value;
            var access = role === 'tecnico' ? 'completo' : $('user_access').value;
            if (!name || !username || (!isEdit && !password)) {
              toast(isEdit ? 'Preencha nome e utilizador.' : 'Preencha nome, utilizador e senha.', 'error');
              return;
            }
            var policyError = passwordPolicyError(password, isEdit);
            if (policyError) { toast(policyError, 'error'); return; }
            var duplicate = state.users.find(function (item) { return item.username.toLowerCase() === username.toLowerCase() && (!user || item.id !== user.id); });
            if (duplicate) { toast('Esse nome de utilizador já existe.', 'error'); return; }
            var editingCurrentUser = !!(user && state.currentUser && user.id === state.currentUser.id);
            function finish(hashedPassword) {
              if (isEdit) {
                user.name = name; user.username = username;
                if (hashedPassword) { user.password = hashedPassword; user.mustChangePassword = false; }
                user.role = role; user.access = access;
                if (editingCurrentUser) state.currentUser = user;
                logEvent('utilizador_editado', 'Utilizador ' + username + ' atualizado.');
              } else {
                var newUser = { id: uid(), name: name, username: username, password: hashedPassword, role: role, access: access, createdAt: Date.now() };
                state.users.push(newUser);
                state.folders.push({ id: uid(), name: 'Documentos', ownerId: newUser.id, createdAt: Date.now() });
                logEvent('utilizador_criado', 'Utilizador ' + username + ' criado.');
              }
              saveUsers(); saveFolders(); closeModal();
              renderSidebar(); renderUsers(); renderFolders(); renderFiles(); renderStorage();
              if (editingCurrentUser && !isTecnico()) showView('profile');
              var banner = $('securityBanner');
              if (banner) banner.classList.toggle('hidden', !state.currentUser.mustChangePassword);
              toast(isEdit ? 'Utilizador atualizado.' : 'Utilizador criado.', 'success');
            }
            if (password) hashPassword(password).then(finish).catch(function () { toast('Não foi possível proteger a senha. Tente novamente.', 'error'); });
            else finish(null);
        } }
      ]);
    var roleSelect = $('user_role');
    var accessSelect = $('user_access');
    function syncAccess() {
      if (roleSelect.value === 'tecnico') accessSelect.value = 'completo';
      accessSelect.disabled = roleSelect.value === 'tecnico';
    }
    roleSelect.addEventListener('change', syncAccess);
    syncAccess();
  }
  function confirmDeleteUser(user) {
    if (!isTecnico()) return;
    if (user.id === state.currentUser.id) { toast('Não pode remover o próprio utilizador.', 'error'); return; }
    openModal('Remover utilizador', '<p>Tem a certeza que quer remover <strong>' + escapeHtml(user.name || user.username) + '</strong>?</p><p>As pastas e os ficheiros deste perfil também serão removidos.</p>', [
      { label: 'Cancelar', cls: 'btn-secondary', fn: closeModal },
      { label: 'Remover utilizador', cls: 'btn-danger', fn: function () {
          state.users = state.users.filter(function (item) { return item.id !== user.id; });
          var folderIds = state.folders.filter(function (folder) { return folder.ownerId === user.id; }).map(function (folder) { return folder.id; });
          state.folders = state.folders.filter(function (folder) { return folder.ownerId !== user.id; });
          var removed = state.files.filter(function (file) { return folderIds.indexOf(file.folderId) >= 0; });
          state.files = state.files.filter(function (file) { return folderIds.indexOf(file.folderId) < 0; });
          removed.forEach(function (file) { if (file.source === 'blob') idbDelete(file.id).catch(function () {}); });
          saveUsers(); saveFolders(); saveFiles(); closeModal();
          logEvent('utilizador_removido', 'Utilizador ' + (user.username || user.name || '') + ' removido.');
          renderUsers(); renderSidebar(); renderFolders(); renderFiles(); renderStorage();
          toast('Utilizador removido.', 'success');
      } }
    ]);
  }

  /* ---------- Renomear pastas e ficheiros ---------- */
  function openRenameFolderModal(folder) {
    if (!canManageFolder(folder)) { toast('Não tem permissão para renomear pastas.', 'error'); return; }
    openModal('Renomear pasta',
      '<div class="field"><label for="renameFolderInput">Novo nome da pasta</label><input id="renameFolderInput" type="text" maxlength="60" value="' + escapeHtml(folder.name) + '" required><span class="hint">Os ficheiros e o conteúdo da pasta serão mantidos.</span></div>',
      [
        { label: 'Cancelar', cls: 'btn-secondary', fn: closeModal },
        { label: 'Guardar nome', cls: 'btn-primary', fn: function () {
            var name = $('renameFolderInput').value.trim();
            if (!name) { toast('Indique um nome para a pasta.', 'error'); return; }
            var duplicate = state.folders.find(function (item) {
              return item.id !== folder.id && item.ownerId === folder.ownerId && String(item.name || '').toLowerCase() === name.toLowerCase();
            });
            if (duplicate) { toast('Já existe uma pasta com esse nome neste perfil.', 'error'); return; }
            folder.name = name;
            saveFolders(); closeModal(); renderFolders(); renderFiles(); renderStorage();
            toast('Pasta renomeada para “' + name + '”.', 'success');
        } }
      ]);
    setTimeout(function () {
      var input = $('renameFolderInput');
      if (input) { input.focus(); input.select(); }
    }, 40);
  }
  function openRenameFileModal(file) {
    if (!canManageFile(file)) { toast('Não tem permissão para renomear ficheiros.', 'error'); return; }
    openModal('Renomear ficheiro',
      '<div class="field"><label for="renameFileInput">Novo nome do ficheiro</label><input id="renameFileInput" type="text" maxlength="255" value="' + escapeHtml(file.name) + '" required><span class="hint">O conteúdo será mantido. O novo nome será usado na interface e no download.</span></div>',
      [
        { label: 'Cancelar', cls: 'btn-secondary', fn: closeModal },
        { label: 'Guardar nome', cls: 'btn-primary', fn: function () {
            var name = $('renameFileInput').value.trim();
            if (!name) { toast('Indique um nome para o ficheiro.', 'error'); return; }
            var duplicate = state.files.find(function (item) {
              return item.id !== file.id && item.folderId === file.folderId && String(item.name || '').toLowerCase() === name.toLowerCase();
            });
            if (duplicate) { toast('Já existe um ficheiro com esse nome nesta pasta.', 'error'); return; }
            file.name = name;
            saveFiles(); closeModal(); renderFiles(); renderStorage();
            toast('Ficheiro renomeado para “' + name + '”.', 'success');
        } }
      ]);
    setTimeout(function () {
      var input = $('renameFileInput');
      if (input) { input.focus(); input.select(); }
    }, 40);
  }

  /* ---------- Pastas ---------- */
  function openFolderModal() {
    if (!canAdd()) { toast('Não tem permissão para criar pastas.', 'error'); return; }
    openModal('Nova pasta',
      '<div class="field"><label for="folderNameInput">Nome da pasta</label><input id="folderNameInput" type="text" maxlength="60" placeholder="Ex.: Trabalhos académicos"><span class="hint">A pasta ficará disponível no seu perfil.</span></div>',
      [
        { label: 'Cancelar', cls: 'btn-secondary', fn: closeModal },
        { label: 'Criar pasta', cls: 'btn-primary', fn: function () {
            var name = $('folderNameInput').value.trim();
            if (!name) { toast('Indique um nome para a pasta.', 'error'); return; }
            var folder = { id: uid(), name: name, ownerId: state.currentUser.id, createdAt: Date.now() };
            state.folders.push(folder);
            state.activeFolderId = folder.id;
            saveFolders(); closeModal(); renderFolders(); renderFiles(); renderStorage();
            toast('Pasta “' + name + '” criada.', 'success');
        } }
      ]);
    setTimeout(function () { if ($('folderNameInput')) $('folderNameInput').focus(); }, 40);
  }

  /* ---------- Carregar ficheiros ---------- */
  function sanitizeFileName(name) {
    var clean = String(name || 'ficheiro').replace(/[\\/]+/g, '_').replace(/[^\S]+/g, ' ').trim();
    clean = clean.replace(/^[\s.]+/, '').replace(/[\x00-\x1f\x7f<>]/g, '');
    if (!clean) clean = 'ficheiro';
    if (clean.length > 200) {
      var dot = clean.lastIndexOf('.');
      var ext = dot > 0 ? clean.slice(dot) : '';
      clean = clean.slice(0, Math.max(1, 200 - ext.length)) + ext;
    }
    return clean;
  }
  function validateUpload(file) {
    if (!file) return 'Ficheiro inválido.';
    if (file.size > MAX_FILE_SIZE) return '“' + file.name + '” excede o limite de ' + fmtSize(MAX_FILE_SIZE) + '.';
    var extension = (String(file.name).split('.').pop() || '').toLowerCase();
    if (BLOCKED_EXTENSIONS.indexOf(extension) >= 0) return '“' + file.name + '” não é permitido por segurança.';
    return '';
  }
  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    if (!canAdd()) { toast('Não tem permissão para adicionar ficheiros.', 'error'); return; }
    var rejected = [];
    files = files.filter(function (file) {
      var error = validateUpload(file);
      if (error) { rejected.push(error); return false; }
      try { file.name = sanitizeFileName(file.name); } catch (e) { /* nome só de leitura */ }
      return true;
    });
    if (rejected.length) {
      toast(rejected[0] + (rejected.length > 1 ? ' (+' + (rejected.length - 1) + ' rejeitado(s))' : ''), 'error');
      logEvent('upload_rejeitado', rejected.length + ' ficheiro(s) rejeitado(s) na validação.');
    }
    if (!files.length) return;
    var folders = getSortedFolders();
    var folderId = state.activeFolderId;
    if (folderId && !folders.some(function (folder) { return folder.id === folderId; })) folderId = null;
    if (!folderId) {
      if (folders.length === 1) folderId = folders[0].id;
      else if (!folders.length) { toast('Crie uma pasta antes de carregar ficheiros.', 'error'); return; }
      else {
        state.pendingFiles = files;
        openModal('Escolher pasta de destino',
          '<p>Selecione a pasta onde quer guardar os ficheiros selecionados.</p><div class="field"><label for="uploadFolderSelect">Pasta</label><select id="uploadFolderSelect">' + folders.map(function (folder) { return '<option value="' + escapeHtml(folder.id) + '">' + escapeHtml(folder.name) + '</option>'; }).join('') + '</select></div>',
          [
            { label: 'Cancelar', cls: 'btn-secondary', fn: function () { state.pendingFiles = []; closeModal(); } },
            { label: 'Carregar ficheiros', cls: 'btn-primary', fn: function () {
                var selected = $('uploadFolderSelect').value;
                var pending = state.pendingFiles;
                state.pendingFiles = [];
                closeModal();
                if (selected && pending.length) uploadFiles(pending, selected);
            } }
          ]);
        return;
      }
    }
    uploadFiles(files, folderId);
  }
  function uploadFiles(files, folderId) {
    if (!state.currentUser || !canAdd()) { toast('A sessão expirou. Entre novamente.', 'error'); return; }
    if (!files.length) return;
    var ownerId = state.currentUser.id;
    var uploads = files.map(function (file) {
      var record = {
        id: uid(), name: file.name, type: file.type || 'application/octet-stream', size: file.size,
        folderId: folderId, ownerId: ownerId, source: 'blob', created: Date.now()
      };
      pendingUploads[record.id] = file;
      state.files.push(record);
      return { record: record, file: file };
    });
    // A interface mostra os ficheiros de imediato; o IndexedDB é confirmado em segundo plano.
    saveFiles();
    renderFiles(); renderFolders(); renderStorage();
    toast(uploads.length === 1 ? 'A guardar ficheiro…' : 'A guardar ficheiros…', 'info');
    var jobs = mapWithConcurrency(uploads, 2, function (upload) {
      var record = upload.record;
      return Promise.resolve().then(function () {
        return idbPut({ id: record.id, blob: upload.file });
      }).then(function () {
        delete pendingUploads[record.id];
        saveFiles();
        return { ok: true, name: record.name };
      }).catch(function (error) {
        delete pendingUploads[record.id];
        state.files = state.files.filter(function (item) { return item.id !== record.id; });
        saveFiles();
        renderFiles(); renderFolders(); renderStorage();
        return { ok: false, name: record.name, error: error };
      });
    });
    jobs.then(function (results) {
      saveFiles();
      renderFiles(); renderFolders(); renderStorage();
      var succeeded = results.filter(function (result) { return result.ok; }).length;
      var failed = results.length - succeeded;
      var message = succeeded ? succeeded + (succeeded === 1 ? ' ficheiro carregado.' : ' ficheiros carregados.') : '';
      if (failed) message += (message ? ' ' : '') + failed + (failed === 1 ? ' ficheiro não foi guardado.' : ' ficheiros não foram guardados.');
      toast(message || 'Não foi possível carregar os ficheiros.', failed ? 'error' : 'success');
    }).catch(function () {
      saveFiles();
      renderFiles(); renderFolders(); renderStorage();
      toast('Não foi possível guardar todos os ficheiros.', 'error');
    });
  }

  /* ---------- Pré-visualização e download ---------- */
  function resetPreview() {
    previewRequest += 1;
    if (previewObjectUrl) { URL.revokeObjectURL(previewObjectUrl); previewObjectUrl = null; }
    var body = $('previewBody');
    body.innerHTML = '';
    body.setAttribute('aria-busy', 'false');
    body.removeAttribute('aria-live');
    $('previewDownload').removeAttribute('href');
    $('previewDownload').removeAttribute('download');
    if ($('modalOverlay').classList.contains('hidden')) document.body.classList.remove('modal-open');
  }
  function closePreview() {
    resetPreview();
    $('previewOverlay').classList.add('hidden');
    if ($('modalOverlay').classList.contains('hidden')) document.body.classList.remove('modal-open');
    if (previewLastFocusedElement && document.contains(previewLastFocusedElement) && previewLastFocusedElement.focus) previewLastFocusedElement.focus();
    previewLastFocusedElement = null;
  }
  function previewUnavailable() {
    var body = $('previewBody');
    body.setAttribute('aria-busy', 'false');
    body.removeAttribute('aria-live');
    body.innerHTML = '<div class="preview-unavailable">' + icon('file') + '<p>Pré-visualização não disponível para este tipo de ficheiro.</p><p class="muted">Utilize o botão Descarregar para abrir o ficheiro.</p></div>';
  }
  function previewLoading() {
    $('previewBody').setAttribute('aria-busy', 'true');
    $('previewBody').setAttribute('aria-live', 'polite');
    $('previewBody').innerHTML = '<div class="preview-loading" role="status"><div class="skeleton-card" aria-hidden="true"><span></span><span></span><span></span></div><span>A carregar pré-visualização…</span></div>';
  }
  function previewReady() {
    $('previewBody').setAttribute('aria-busy', 'false');
    $('previewBody').removeAttribute('aria-live');
  }
  function readBlobText(blob) {
    try {
      if (blob.text) return blob.text();
    } catch (error) {
      return Promise.reject(error);
    }
    return new Promise(function (resolve, reject) {
      if (!window.FileReader) { reject(new Error('Leitura de texto indisponível')); return; }
      var reader = new window.FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsText(blob);
    });
  }
  function previewFile(file) {
    if (!isFileVisible(file)) return;
    resetPreview();
    previewLastFocusedElement = document.activeElement;
    var request = previewRequest;
    var body = $('previewBody');
    var download = $('previewDownload');
    function isCurrent() { return request === previewRequest; }
    function ready() { if (isCurrent()) previewReady(); }
    function fail() { if (isCurrent()) previewUnavailable(); }
    $('previewTitle').textContent = file.name;
    download.setAttribute('download', file.name);
    $('previewOverlay').classList.remove('hidden');
    document.body.classList.add('modal-open');
    previewLoading();

    if (file.source === 'static') {
      body.innerHTML = '';
      var path = file.path || 'arquivos/' + file.name;
      download.href = path;
      var type = file.type || '';
      if (type.indexOf('image/') === 0) {
        var image = document.createElement('img');
        image.alt = file.name; image.loading = 'lazy'; image.decoding = 'async';
        image.addEventListener('error', fail, { once: true });
        image.src = path;
        body.appendChild(image);
        ready();
      } else if (type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        var frame = document.createElement('iframe');
        frame.src = path; frame.title = file.name; frame.loading = 'lazy';
        body.appendChild(frame);
        ready();
      } else fail();
      return;
    }

    getFileRecord(file).then(function (record) {
      if (!isCurrent()) return;
      if (!record || !record.blob) { fail(); return; }
      var url = URL.createObjectURL(record.blob);
      previewObjectUrl = url;
      download.href = url;
      var blobType = record.blob.type || file.type || '';
      if (blobType.indexOf('image/') === 0) {
        body.innerHTML = '';
        var blobImage = document.createElement('img');
        blobImage.alt = file.name; blobImage.loading = 'lazy'; blobImage.decoding = 'async';
        blobImage.addEventListener('error', fail, { once: true });
        blobImage.src = url;
        body.appendChild(blobImage);
        ready();
      } else if (blobType === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        body.innerHTML = '';
        var blobFrame = document.createElement('iframe');
        blobFrame.src = url; blobFrame.title = file.name; blobFrame.loading = 'lazy';
        body.appendChild(blobFrame);
        ready();
      } else if (blobType.indexOf('text/') === 0) {
        readBlobText(record.blob).then(function (text) {
          if (!isCurrent()) return;
          body.innerHTML = '';
          var pre = document.createElement('div');
          pre.className = 'preview-text'; pre.textContent = text;
          body.appendChild(pre);
          ready();
        }).catch(fail);
        return;
      } else if (blobType.indexOf('video/') === 0) {
        body.innerHTML = '';
        var video = document.createElement('video');
        video.src = url; video.controls = true; video.preload = 'metadata';
        body.appendChild(video);
        ready();
      } else if (blobType.indexOf('audio/') === 0) {
        body.innerHTML = '';
        var audio = document.createElement('audio');
        audio.src = url; audio.controls = true; audio.preload = 'metadata';
        body.appendChild(audio);
        ready();
      } else {
        fail();
      }
    }).catch(function () { fail(); });
  }
  /* ---------- Download de pastas completas em ZIP ---------- */
  var crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (var n = 0; n < 256; n += 1) {
        var value = n;
        for (var bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
        crcTable[n] = value >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var index = 0; index < bytes.length; index += 1) crc = crcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function utf8Bytes(value) {
    var string = String(value);
    if (window.TextEncoder) return new window.TextEncoder().encode(string);
    var encoded = encodeURIComponent(string);
    var bytes = [];
    for (var index = 0; index < encoded.length; index += 1) {
      if (encoded.charAt(index) === '%') {
        bytes.push(parseInt(encoded.substr(index + 1, 2), 16));
        index += 2;
      } else bytes.push(encoded.charCodeAt(index));
    }
    return new Uint8Array(bytes);
  }
  function dosDateTime(timestamp) {
    var date = new Date(timestamp || Date.now());
    if (isNaN(date.getTime())) date = new Date();
    var year = Math.max(1980, date.getFullYear());
    return {
      time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
      date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
    };
  }
  function safeZipPart(value) {
    var part = String(value || 'ficheiro').replace(/[\/\\]/g, '_').replace(/^\.+/, '');
    return part || 'ficheiro';
  }
  function uniqueZipName(name, used) {
    var original = name;
    var candidate = name;
    var counter = 2;
    while (used[candidate]) {
      var slash = original.lastIndexOf('/');
      var dot = original.lastIndexOf('.');
      if (dot <= slash) dot = original.length;
      candidate = original.slice(0, dot) + ' (' + counter + ')' + original.slice(dot);
      counter += 1;
    }
    used[candidate] = true;
    return candidate;
  }
  function makeZip(entries) {
    var localParts = [];
    var centralParts = [];
    var offset = 0;
    entries.forEach(function (entry) {
      var nameBytes = utf8Bytes(entry.name);
      var data = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
      var crc = crc32(data);
      var date = dosDateTime(entry.timestamp);
      var local = new Uint8Array(30 + nameBytes.length);
      var localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, date.time, true);
      localView.setUint16(12, date.date, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, nameBytes.length, true);
      localView.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      localParts.push(local, data);

      var central = new Uint8Array(46 + nameBytes.length);
      var centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, date.time, true);
      centralView.setUint16(14, date.date, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint16(30, 0, true);
      centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true);
      centralView.setUint16(36, 0, true);
      centralView.setUint32(38, 0, true);
      centralView.setUint32(42, offset, true);
      central.set(nameBytes, 46);
      centralParts.push(central);
      offset += local.length + data.length;
    });
    var centralSize = centralParts.reduce(function (sum, part) { return sum + part.length; }, 0);
    var centralOffset = offset;
    var end = new Uint8Array(22);
    var endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(4, 0, true);
    endView.setUint16(6, 0, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, centralOffset, true);
    endView.setUint16(20, 0, true);
    var parts = localParts.concat(centralParts, [end]);
    var zip = new Uint8Array(offset + centralSize + end.length);
    var cursor = 0;
    parts.forEach(function (part) { zip.set(part, cursor); cursor += part.length; });
    return zip;
  }
  function blobToArrayBuffer(blob) {
    if (blob.arrayBuffer) {
      try { return blob.arrayBuffer(); }
      catch (error) { return Promise.reject(error); }
    }
    return new Promise(function (resolve, reject) {
      if (!window.FileReader) { reject(new Error('Leitura de ficheiro indisponível')); return; }
      var reader = new window.FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsArrayBuffer(blob);
    });
  }
  function readFileBytes(file) {
    if (file.source === 'static') {
      if (!window.fetch) return Promise.reject(new Error('Download indisponível'));
      var path = file.path || 'arquivos/' + file.name;
      if (staticFetches[path]) return staticFetches[path];
      var controller = window.AbortController ? new window.AbortController() : null;
      var timeout = setTimeout(function () {
        if (controller) controller.abort();
      }, 20000);
      var request = Promise.resolve().then(function () {
        return window.fetch(path, controller ? { signal: controller.signal } : {});
      }).then(function (response) {
        if (!response.ok) throw new Error('Ficheiro não encontrado');
        if (response.arrayBuffer) return response.arrayBuffer();
        return response.blob().then(blobToArrayBuffer);
      }).then(function (buffer) {
        clearTimeout(timeout);
        delete staticFetches[path];
        return buffer;
      }).catch(function (error) {
        clearTimeout(timeout);
        delete staticFetches[path];
        throw error;
      });
      staticFetches[path] = request;
      return request;
    }
    return getFileRecord(file).then(function (record) {
      if (!record || !record.blob) throw new Error('Ficheiro não encontrado');
      return blobToArrayBuffer(record.blob);
    });
  }
  function downloadFolder(folder) {
    if (!isFolderVisible(folder) || folderDownloadPending[folder.id]) return;
    var files = getSortedFiles(visibleFiles().filter(function (file) { return file.folderId === folder.id; }));
    if (!files.length) { toast('A pasta está vazia.', 'info'); return; }
    folderDownloadPending[folder.id] = true;
    toast('A preparar a pasta em ZIP…', 'info');
    mapWithConcurrency(files, 3, function (file) {
      return readFileBytes(file).then(function (buffer) {
        return {
          name: safeZipPart(folder.name) + '/' + safeZipPart(file.name),
          bytes: new Uint8Array(buffer),
          timestamp: file.created || Date.now()
        };
      });
    }).then(function (entries) {
      var used = {};
      entries.forEach(function (entry) { entry.name = uniqueZipName(entry.name, used); });
      var zip = makeZip(entries);
      var url = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
      var link = document.createElement('a');
      link.href = url;
      link.download = safeZipPart(folder.name) + '.zip';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('Pasta “' + folder.name + '” descarregada em ZIP.', 'success');
    }).catch(function () {
      toast('Não foi possível preparar a pasta para download.', 'error');
    }).then(function () {
      delete folderDownloadPending[folder.id];
    });
  }

  function downloadFile(file) {
    if (!isFileVisible(file)) return;
    if (file.source === 'static') {
      var staticLink = document.createElement('a');
      staticLink.href = file.path || 'arquivos/' + file.name;
      staticLink.download = file.name;
      document.body.appendChild(staticLink); staticLink.click(); document.body.removeChild(staticLink);
      return;
    }
    getFileRecord(file).then(function (record) {
      if (!record || !record.blob) { toast('Ficheiro não encontrado no armazenamento.', 'error'); return; }
      var url = URL.createObjectURL(record.blob);
      var link = document.createElement('a');
      link.href = url; link.download = file.name;
      document.body.appendChild(link); link.click(); document.body.removeChild(link);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    }).catch(function () { toast('Não foi possível descarregar o ficheiro.', 'error'); });
  }
  function confirmDelete(file) {
    if (!canDelete()) { toast('Não tem permissão para apagar ficheiros.', 'error'); return; }
    if (!isFileVisible(file)) return;
    openModal('Apagar ficheiro', '<p>Tem a certeza que quer apagar <strong>' + escapeHtml(file.name) + '</strong>?</p><p>Esta ação é irreversível.</p>', [
      { label: 'Cancelar', cls: 'btn-secondary', fn: closeModal },
      { label: 'Apagar ficheiro', cls: 'btn-danger', fn: function () {
          state.files = state.files.filter(function (item) { return item.id !== file.id; });
          if (file.source === 'blob') idbDelete(file.id).catch(function () {});
          saveFiles(); closeModal(); renderFiles(); renderFolders(); renderStorage();
          toast('Ficheiro apagado.', 'success');
      } }
    ]);
  }

  function confirmDeleteFolder(folder) {
    if (!canDeleteFolder(folder)) { toast('Não tem permissão para apagar pastas.', 'error'); return; }
    var folderFiles = state.files.filter(function (file) { return file.folderId === folder.id; });
    var contents = folderFiles.length
      ? ' Serão apagados ' + folderFiles.length + (folderFiles.length === 1 ? ' ficheiro' : ' ficheiros') + ' que contém na pasta.'
      : ' A pasta está vazia.';
    openModal('Apagar pasta',
      '<p>Tem a certeza que quer apagar <strong>' + escapeHtml(folder.name) + '</strong>?</p><p>' + contents + ' Esta ação é irreversível.</p>',
      [
        { label: 'Cancelar', cls: 'btn-secondary', fn: closeModal },
        { label: 'Apagar pasta', cls: 'btn-danger', fn: function () {
            if (!canDeleteFolder(folder)) { closeModal(); toast('Não tem permissão para apagar pastas.', 'error'); return; }
            var removedFiles = state.files.filter(function (file) { return file.folderId === folder.id; });
            state.folders = state.folders.filter(function (item) { return item.id !== folder.id; });
            state.files = state.files.filter(function (file) { return file.folderId !== folder.id; });
            if (state.activeFolderId === folder.id) state.activeFolderId = null;
            if (state.selectedFileId && removedFiles.some(function (file) { return file.id === state.selectedFileId; })) {
              state.selectedFileId = null;
              closePreview();
            }
            removedFiles.forEach(function (file) { if (file.source === 'blob') idbDelete(file.id).catch(function () {}); });
            saveFolders(); saveFiles(); closeModal();
            renderFolders(); renderFiles(); renderStorage(); renderSidebar();
            toast('Pasta “' + folder.name + '” apagada.', 'success');
        } }
      ]);
  }

  /* ---------- Modais ---------- */
  function modalButtonIcon(label) {
    if (/cancel/i.test(label)) return 'close';
    if (/apagar|remover|eliminar/i.test(label)) return 'trash';
    if (/carregar|upload/i.test(label)) return 'upload';
    if (/criar|guardar|salvar/i.test(label)) return 'check';
    return 'chevron-right';
  }
  function openModal(title, bodyHtml, buttons) {
    lastFocusedElement = document.activeElement;
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    var footer = $('modalFooter');
    footer.innerHTML = '';
    (buttons || []).forEach(function (button) {
      var element = document.createElement('button');
      element.type = 'button';
      element.className = 'btn icon-action ' + (button.cls || 'btn-primary');
      element.innerHTML = icon(modalButtonIcon(button.label)) + '<span class="sr-only">' + escapeHtml(button.label) + '</span>';
      element.setAttribute('aria-label', button.label);
      element.title = button.label;
      element.addEventListener('click', button.fn);
      footer.appendChild(element);
    });
    $('modalOverlay').classList.remove('hidden');
    document.body.classList.add('modal-open');
    setTimeout(function () {
      var focusTarget = $('modalBody').querySelector('input, select, textarea, button') || $('modalClose');
      if (focusTarget) focusTarget.focus();
    }, 40);
  }
  function closeModal() {
    $('modalOverlay').classList.add('hidden');
    if ($('previewOverlay').classList.contains('hidden')) document.body.classList.remove('modal-open');
    if (lastFocusedElement && document.contains(lastFocusedElement) && lastFocusedElement.focus) lastFocusedElement.focus();
    lastFocusedElement = null;
  }
  function toast(message, type) {
    var element = $('toast');
    element.textContent = message;
    element.className = 'toast toast-' + (type || 'success');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { element.classList.add('hidden'); }, 3600);
  }

  /* ---------- Menu móvel ---------- */
  function openSidebar() {
    if (window.innerWidth > 1100) return;
    $('sidebar').classList.add('open');
    $('sidebarOverlay').classList.remove('hidden');
    $('mobileMenuBtn').setAttribute('aria-expanded', 'true');
    document.body.classList.add('sidebar-open');
  }
  function closeSidebar() {
    $('sidebar').classList.remove('open');
    $('sidebarOverlay').classList.add('hidden');
    $('mobileMenuBtn').setAttribute('aria-expanded', 'false');
    if ($('modalOverlay').classList.contains('hidden') && $('previewOverlay').classList.contains('hidden')) document.body.classList.remove('sidebar-open');
  }

  /* ---------- Feedback de toque e clique ---------- */
  function bindInteractionEffects() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.addEventListener('pointerdown', function (event) {
      var target = event.target && event.target.closest ? event.target.closest('button, a.btn, .file-name') : null;
      if (!target || target.disabled || target.classList.contains('sidebar-overlay')) return;
      var rect = target.getBoundingClientRect();
      var size = Math.max(rect.width, rect.height, 48) * 1.25;
      var x = (event.clientX || rect.left + rect.width / 2) - rect.left;
      var y = (event.clientY || rect.top + rect.height / 2) - rect.top;
      var ripple = document.createElement('span');
      ripple.className = 'tap-ripple';
      ripple.setAttribute('aria-hidden', 'true');
      ripple.style.width = size + 'px';
      ripple.style.height = size + 'px';
      ripple.style.left = (x - size / 2) + 'px';
      ripple.style.top = (y - size / 2) + 'px';
      target.classList.add('is-pressed');
      target.appendChild(ripple);
      setTimeout(function () {
        ripple.remove();
        target.classList.remove('is-pressed');
      }, 520);
    });
    document.addEventListener('pointerup', function () {
      document.querySelectorAll('.is-pressed').forEach(function (element) { element.classList.remove('is-pressed'); });
    });
    document.addEventListener('pointercancel', function () {
      document.querySelectorAll('.is-pressed').forEach(function (element) { element.classList.remove('is-pressed'); });
    });
  }

  /* ---------- Eventos ---------- */
  function bindEvents() {
    bindInteractionEffects();
    bindHeroParallax();
    $('loginForm').addEventListener('submit', doLogin);
    ['enterBtn', 'heroEnterBtn', 'ctaEnterBtn'].forEach(function (id) {
      var element = $(id);
      if (element) element.addEventListener('click', function () { showLogin(''); });
    });
    var backBtn = $('backToLandingBtn');
    if (backBtn) backBtn.addEventListener('click', function () { showLanding(''); });
    var passwordToggle = $('loginPasswordToggle');
    if (passwordToggle) passwordToggle.addEventListener('click', function () {
      var input = $('loginPassword');
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      passwordToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
      passwordToggle.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
      passwordToggle.title = show ? 'Ocultar senha' : 'Mostrar senha';
      passwordToggle.innerHTML = icon(show ? 'eye-off' : 'eye');
      input.focus();
    });
    var bannerDismiss = $('bannerDismiss');
    if (bannerDismiss) bannerDismiss.addEventListener('click', function () {
      var banner = $('securityBanner');
      if (banner) banner.classList.add('hidden');
    });
    var auditClear = $('auditClearBtn');
    if (auditClear) auditClear.addEventListener('click', function () {
      if (!isTecnico()) { toast('Só o perfil técnico pode limpar o registo.', 'error'); return; }
      storageSet(LS_AUDIT, JSON.stringify([]));
      renderAudit();
      logEvent('auditoria_limpa', 'Registo de segurança limpo pelo perfil técnico.');
      toast('Registo de segurança limpo.', 'info');
    });
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (eventName) {
      document.addEventListener(eventName, function () { if (state.currentUser) touchSession(); }, { passive: true });
    });
    $('themeToggleBtn').addEventListener('click', toggleTheme);
    $('logoutBtn').addEventListener('click', logout);
    $('navProfile').addEventListener('click', function () { showView('profile'); });
    $('navUsers').addEventListener('click', function () { if (isTecnico()) showView('users'); });
    $('mobileMenuBtn').addEventListener('click', function () { if ($('sidebar').classList.contains('open')) closeSidebar(); else openSidebar(); });
    $('sidebarClose').addEventListener('click', closeSidebar);
    $('sidebarOverlay').addEventListener('click', closeSidebar);
    $('newFolderBtn').addEventListener('click', openFolderModal);
    $('uploadBtn').addEventListener('click', function () { $('fileInput').click(); });
    $('fileInput').addEventListener('change', function () { handleFiles(this.files); this.value = ''; });
    $('newUserBtn').addEventListener('click', function () { if (isTecnico()) openUserModal(null); });
    $('searchInput').addEventListener('input', function () {
      state.searchTerm = this.value;
      searchDebounced();
    });
    $('searchInput').addEventListener('search', function () {
      searchDebounced.cancel();
      state.searchTerm = this.value;
      renderFiles();
    });
    $('folderNameSortBtn').addEventListener('click', function () { toggleSort('name', 'folder'); });
    $('folderDateSortBtn').addEventListener('click', function () { toggleSort('date', 'folder'); });
    $('fileNameSortBtn').addEventListener('click', function () { toggleSort('name', 'file'); });
    $('fileDateSortBtn').addEventListener('click', function () { toggleSort('date', 'file'); });
    $('modalClose').addEventListener('click', closeModal);
    $('modalOverlay').addEventListener('click', function (event) { if (event.target === this) closeModal(); });
    $('previewClose').addEventListener('click', closePreview);
    $('previewOverlay').addEventListener('click', function (event) { if (event.target === this) closePreview(); });
    window.addEventListener('resize', function () { if (window.innerWidth > 1100) closeSidebar(); });

    var dragDepth = 0;
    document.addEventListener('dragenter', function (event) {
      if (!state.currentUser || !canAdd()) return;
      event.preventDefault(); dragDepth += 1; $('dropOverlay').classList.remove('hidden');
    });
    document.addEventListener('dragover', function (event) {
      if (!state.currentUser || !canAdd()) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', function (event) {
      if (!state.currentUser || !canAdd()) return;
      event.preventDefault(); dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) $('dropOverlay').classList.add('hidden');
    });
    document.addEventListener('drop', function (event) {
      if (!state.currentUser) return;
      event.preventDefault(); dragDepth = 0; $('dropOverlay').classList.add('hidden');
      if (!canAdd()) { toast('Não tem permissão para adicionar ficheiros.', 'error'); return; }
      if (event.dataTransfer && event.dataTransfer.files) handleFiles(event.dataTransfer.files);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        if (!$('modalOverlay').classList.contains('hidden')) closeModal();
        if (!$('previewOverlay').classList.contains('hidden')) closePreview();
        closeSidebar();
      }
    });
  }

  /* ---------- Parallax leve da maquete (respeita reduced-motion) ---------- */
  function bindHeroParallax() {
    var mock = $('heroMock');
    if (!mock) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var stage = mock.closest('.hero-stage');
    if (!stage) return;
    stage.addEventListener('pointermove', function (event) {
      var rect = stage.getBoundingClientRect();
      var x = (event.clientX - rect.left) / rect.width - 0.5;
      var y = (event.clientY - rect.top) / rect.height - 0.5;
      mock.style.transform = 'rotateX(' + (9 - y * 5) + 'deg) rotateY(' + (-4 + x * 5) + 'deg)';
    });
    stage.addEventListener('pointerleave', function () { mock.style.transform = ''; });
  }

  /* ---------- Arranque ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    initTheme();
    seed();
    bindEvents();
    var year = $('yearNow');
    if (year) year.textContent = String(new Date().getFullYear());
    openDB().catch(function () { /* Se o IndexedDB estiver indisponível, o upload mostrará uma mensagem. */ });
    migratePlaintextPasswords().then(function () {
      var session = loadSession();
      if (session) {
        state.currentUser = session;
        $('landingView').classList.add('hidden');
        $('loginView').classList.add('hidden');
        $('appView').classList.remove('hidden');
        initApp();
        armIdleTimer();
      } else {
        storageRemove(LS_SESSION);
        showLanding('');
      }
    });
  });
})();
