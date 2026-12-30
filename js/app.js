/* ============================================================
   Armazém de Trabalhos — lógica da aplicação
   ------------------------------------------------------------
   · Login com utilizadores técnico e simples
   · O técnico cria utilizadores e define o nível de acesso
   · O simples acede apenas ao seu próprio perfil (pastas)
   · O simples pode ADICIONAR ficheiros, mas NÃO pode apagar
   · Ficheiros enviados ficam em IndexedDB; os documentos
     iniciais (PDFs anexados) são servidos de /arquivos/
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Constantes ---------- */
  var DB_NAME = 'armazem-db';
  var DB_STORE = 'files';
  var LS_USERS = 'armazem.users';
  var LS_FOLDERS = 'armazem.folders';
  var LS_FILES = 'armazem.files';
  var LS_SESSION = 'armazem.session';
  var SEED_VERSION = 'armazem.seed.v3';

  var ROLES = { tecnico: 'Técnico', simples: 'Simples' };
  // O nível define se o utilizador pode adicionar; apagar é reservado ao técnico.
  var ACCESS = {
    leitura: { label: 'Leitura', canAdd: false },
    'leitura-escrita': { label: 'Leitura e escrita', canAdd: true },
    completo: { label: 'Completo', canAdd: true }
  };

  /* Documentos iniciais — PDFs anexados pelo utilizador */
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

  /* ---------- Estado ---------- */
  var state = {
    currentUser: null,
    users: [],
    folders: [],
    files: [],
    activeFolderId: null,
    searchTerm: ''
  };

  /* ---------- IndexedDB (ficheiros grandes) ---------- */
  var db = null;

  function openDB() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = function (e) { db = e.target.result; resolve(db); };
      req.onerror = function (e) { reject(e.target.error); };
    });
  }

  function idbPut(blobRec) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(blobRec);
      tx.oncomplete = resolve;
      tx.onerror = function (e) { reject(e.target.error); };
    });
  }

  function idbGet(id) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(DB_STORE, 'readonly');
      var req = tx.objectStore(DB_STORE).get(id);
      req.onsuccess = function () { resolve(req.result || null); };
      req.onerror = function (e) { reject(e.target.error); };
    });
  }

  function idbDelete(id) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(id);
      tx.oncomplete = resolve;
      tx.onerror = function (e) { reject(e.target.error); };
    });
  }

  /* ---------- Utilitários ---------- */
  function $(id) { return document.getElementById(id); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtSize(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    return d.toLocaleDateString('pt-PT') + ' ' + d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  }
  function fileIcon(name, type) {
    var ext = (name.split('.').pop() || '').toLowerCase();
    if (type && type.indexOf('image/') === 0) return '🖼️';
    if (type === 'application/pdf' || ext === 'pdf') return '📕';
    if (['doc', 'docx', 'odt', 'rtf', 'txt', 'md'].indexOf(ext) >= 0) return '📄';
    if (['xls', 'xlsx', 'csv', 'ods'].indexOf(ext) >= 0) return '📊';
    if (['ppt', 'pptx', 'odp'].indexOf(ext) >= 0) return '📽️';
    if (['zip', 'rar', '7z', 'tar', 'gz'].indexOf(ext) >= 0) return '🗜️';
    if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].indexOf(ext) >= 0) return '🎵';
    if (['mp4', 'webm', 'mov', 'avi', 'mkv'].indexOf(ext) >= 0) return '🎬';
    if (['js', 'css', 'html', 'json', 'py', 'java', 'php', 'sql'].indexOf(ext) >= 0) return '💻';
    return '📎';
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2600);
  }

  /* ---------- Persistência ---------- */
  function saveUsers() { localStorage.setItem(LS_USERS, JSON.stringify(state.users)); }
  function saveFolders() { localStorage.setItem(LS_FOLDERS, JSON.stringify(state.folders)); }
  function saveFiles() { localStorage.setItem(LS_FILES, JSON.stringify(state.files)); }
  function loadUsers() { try { return JSON.parse(localStorage.getItem(LS_USERS)) || []; } catch (e) { return []; } }
  function loadFolders() { try { return JSON.parse(localStorage.getItem(LS_FOLDERS)) || []; } catch (e) { return []; } }
  function loadFiles() { try { return JSON.parse(localStorage.getItem(LS_FILES)) || []; } catch (e) { return []; } }

  /* ---------- Arranque / seed ---------- */
  function seed() {
    var seeded = localStorage.getItem(SEED_VERSION);
    if (!seeded) {
      var goenhaId = uid();
      var docFolderId = uid();
      state.users = [{
        id: goenhaId, username: 'Goenha', password: '0123',
        name: 'Goenha', role: 'tecnico', access: 'completo',
        createdAt: Date.now()
      }];
      state.folders = [{ id: docFolderId, name: 'Documentos', ownerId: goenhaId, createdAt: Date.now() }];
      state.files = SEED_DOCUMENTS.map(function (d, i) {
        return {
          id: uid() + i,
          name: d.name,
          type: 'application/pdf',
          size: d.size,
          folderId: docFolderId,
          ownerId: goenhaId,
          source: 'static',
          path: 'arquivos/' + d.name,
          created: Date.now() + i
        };
      });
      saveUsers(); saveFolders(); saveFiles();
      localStorage.setItem(SEED_VERSION, '1');
      return;
    }
    state.users = loadUsers();
    state.folders = loadFolders();
    state.files = loadFiles();
    // Garante que existe pelo menos um técnico
    if (!state.users.some(function (u) { return u.role === 'tecnico'; })) {
      var id = uid(), fid = uid();
      state.users.push({ id: id, username: 'Goenha', password: '0123', name: 'Goenha', role: 'tecnico', access: 'completo', createdAt: Date.now() });
      state.folders.push({ id: fid, name: 'Documentos', ownerId: id, createdAt: Date.now() });
      saveUsers(); saveFolders();
    }
  }

  /* ---------- Sessão ---------- */
  function saveSession() { if (state.currentUser) localStorage.setItem(LS_SESSION, state.currentUser.id); }
  function loadSession() {
    var id = localStorage.getItem(LS_SESSION);
    if (!id) return null;
    return state.users.find(function (u) { return u.id === id; }) || null;
  }
  function showLogin(message) {
    state.currentUser = null;
    localStorage.removeItem(LS_SESSION);
    closeModal();
    $('previewOverlay').classList.add('hidden');
    $('appView').classList.add('hidden');
    // Não deixar dados de outros perfis ou da administração no DOM da sessão anterior.
    $('filesGrid').innerHTML = '';
    $('foldersGrid').innerHTML = '';
    $('usersTableBody').innerHTML = '';
    $('profilesList').innerHTML = '';
    $('usersView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    $('loginForm').reset();
    $('loginError').classList.add('hidden');
    $('loginNotice').textContent = message || '';
    $('loginNotice').classList.toggle('hidden', !message);
    $('loginUsername').focus();
  }
  function logout() {
    showLogin('Sessão terminada. Introduza as suas credenciais para entrar novamente.');
  }

  /* ---------- Permissões ---------- */
  function canAdd() {
    if (!state.currentUser) return false;
    if (state.currentUser.role === 'tecnico') return true;
    return !!ACCESS[state.currentUser.access].canAdd;
  }
  function canDelete() {
    if (!state.currentUser) return false;
    // Perfis simples nunca podem apagar, mesmo com o nível "Completo".
    return state.currentUser.role === 'tecnico';
  }
  function isTecnico() { return state.currentUser && state.currentUser.role === 'tecnico'; }

  /* Pastas visíveis para o utilizador atual */
  function visibleFolders() {
    if (isTecnico()) return state.folders;
    return state.folders.filter(function (f) { return f.ownerId === state.currentUser.id; });
  }

  /* ---------- Login ---------- */
  function doLogin(e) {
    e.preventDefault();
    var username = $('loginUsername').value.trim();
    var password = $('loginPassword').value;
    var err = $('loginError');
    var user = state.users.find(function (u) { return u.username.toLowerCase() === username.toLowerCase(); });
    if (!user || user.password !== password) {
      err.textContent = 'Utilizador ou senha incorretos.';
      err.classList.remove('hidden');
      return;
    }
    state.currentUser = user;
    saveSession();
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    err.classList.add('hidden');
    $('loginNotice').classList.add('hidden');
    initApp();
    toast('Bem-vindo(a), ' + user.name + '!');
  }

  /* ---------- Renderização ---------- */
  function renderSidebar() {
    var u = state.currentUser;
    $('userAvatar').textContent = (u.name || u.username || '?').charAt(0).toUpperCase();
    $('userName').textContent = u.name || u.username;
    var roleBadge = $('userRole');
    roleBadge.textContent = ROLES[u.role] + (u.role === 'simples' ? ' · ' + ACCESS[u.access].label : '');
    roleBadge.className = 'role-badge role-' + u.role;
    $('navUsers').style.display = isTecnico() ? '' : 'none';
    $('profilesSection').style.display = isTecnico() ? '' : 'none';
    $('newFolderBtn').style.display = canAdd() ? '' : 'none';
    $('uploadBtn').style.display = canAdd() ? '' : 'none';

    var list = $('profilesList');
    list.innerHTML = '';
    if (isTecnico()) {
      state.users.forEach(function (usr) {
        var b = document.createElement('button');
        b.className = 'profile-link';
        b.textContent = (usr.name || usr.username);
        b.title = usr.username + ' · ' + ROLES[usr.role];
        b.addEventListener('click', function () { requestProfileLogin(usr); });
        list.appendChild(b);
      });
    }
    renderStorage();
  }

  function renderStorage() {
    var files = state.files;
    var total = files.reduce(function (s, f) { return s + (f.size || 0); }, 0);
    $('storageText').textContent = files.length + ' ficheiros · ' + fmtSize(total);
    // Barra com referência de 50 MB
    var pct = Math.min(100, Math.round((total / (50 * 1024 * 1024)) * 100));
    $('storageBarFill').style.width = pct + '%';
  }

  function renderFolders() {
    var grid = $('foldersGrid');
    grid.innerHTML = '';
    var folders = visibleFolders();
    if (!folders.length) {
      grid.innerHTML = '<p class="muted">Sem pastas. ' + (canAdd() ? 'Crie uma pasta para organizar os documentos.' : 'Peça ao técnico para criar uma pasta.') + '</p>';
      return;
    }
    folders.forEach(function (f) {
      var count = state.files.filter(function (x) { return x.folderId === f.id; }).length;
      var btn = document.createElement('button');
      btn.className = 'folder-chip' + (state.activeFolderId === f.id ? ' active' : '');
      btn.innerHTML = '<span class="folder-icon">📁</span>' + escapeHtml(f.name) +
        ' <span class="count">(' + count + ')</span>';
      btn.addEventListener('click', function () {
        state.activeFolderId = state.activeFolderId === f.id ? null : f.id;
        renderFolders();
        renderFiles();
      });
      grid.appendChild(btn);
    });
  }

  function renderFiles() {
    var grid = $('filesGrid');
    grid.innerHTML = '';
    var empty = $('emptyState');
    var term = state.searchTerm.toLowerCase();
    var files = state.files.filter(function (f) {
      var inScope = isTecnico() ? true : f.folderId && state.folders.some(function (fo) { return fo.id === f.folderId && fo.ownerId === state.currentUser.id; });
      if (!inScope) return false;
      if (state.activeFolderId && f.folderId !== state.activeFolderId) return false;
      if (term && f.name.toLowerCase().indexOf(term) < 0) return false;
      return true;
    }).sort(function (a, b) { return b.created - a.created; });

    $('filesCount').textContent = files.length + (files.length === 1 ? ' ficheiro' : ' ficheiros');
    $('filesTitle').textContent = state.activeFolderId
      ? 'Ficheiros em “' + (folderName(state.activeFolderId) || '') + '”'
      : 'Ficheiros';

    if (!files.length) {
      empty.classList.remove('hidden');
      $('emptyHint').textContent = canAdd()
        ? 'Arraste ficheiros para aqui ou clique em “Carregar ficheiro”.'
        : 'Não tem permissão para adicionar ficheiros.';
      return;
    }
    empty.classList.add('hidden');

    files.forEach(function (f) {
      var card = document.createElement('div');
      card.className = 'file-card';

      var actions = '';
      actions += '<button class="btn btn-outline btn-sm" data-act="preview">👁 Ver</button>';
      actions += '<button class="btn btn-outline btn-sm" data-act="download">⬇ Descarregar</button>';
      if (canDelete()) {
        actions += '<button class="btn btn-danger btn-sm" data-act="delete">🗑 Apagar</button>';
      }

      card.innerHTML =
        '<div class="file-top">' +
          '<span class="file-icon">' + fileIcon(f.name, f.type) + '</span>' +
          '<div>' +
            '<div class="file-name" data-act="preview">' + escapeHtml(f.name) + '</div>' +
            '<div class="file-meta">' + fmtSize(f.size) + ' · ' + fmtDate(f.created) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="file-actions">' + actions + '</div>';

      card.querySelectorAll('[data-act]').forEach(function (el) {
        el.addEventListener('click', function (e) {
          e.stopPropagation();
          var act = el.getAttribute('data-act');
          if (act === 'preview') previewFile(f);
          else if (act === 'download') downloadFile(f);
          else if (act === 'delete') confirmDelete(f);
        });
      });
      grid.appendChild(card);
    });
  }

  function folderName(id) {
    var f = state.folders.find(function (x) { return x.id === id; });
    return f ? f.name : '';
  }

  function renderUsers() {
    var body = $('usersTableBody');
    body.innerHTML = '';
    // A lista de outros utilizadores é exclusiva da área de gestão do técnico.
    if (!isTecnico()) return;
    state.users.forEach(function (u) {
      var tr = document.createElement('tr');
      var accessLabel = u.role === 'tecnico' ? 'Administração total' : ACCESS[u.access].label;
      var accessClass = u.role === 'tecnico' ? 'nivel-admin' : (u.access === 'leitura' ? 'nivel-leitura' : (u.access === 'completo' ? 'nivel-completo' : 'nivel-leitura-escrita'));
      tr.innerHTML =
        '<td><div class="user-cell"><span class="avatar">' + escapeHtml((u.name || u.username).charAt(0).toUpperCase()) + '</span>' +
        '<span>' + escapeHtml(u.name || u.username) + '<br><small class="muted">@' + escapeHtml(u.username) + '</small></span></div></td>' +
        '<td><span class="badge ' + u.role + '">' + ROLES[u.role] + '</span></td>' +
        '<td><span class="badge ' + accessClass + '">' + accessLabel + '</span></td>' +
        '<td class="muted">' + fmtDate(u.createdAt) + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="icon-btn" data-act="edit" title="Editar">✏️</button>' +
          (u.id !== state.currentUser.id ? '<button class="icon-btn danger" data-act="delete" title="Remover">🗑</button>' : '') +
        '</div></td>';
      tr.querySelectorAll('[data-act]').forEach(function (el) {
        el.addEventListener('click', function () {
          var act = el.getAttribute('data-act');
          if (act === 'edit') openUserModal(u);
          else if (act === 'delete') confirmDeleteUser(u);
        });
      });
      body.appendChild(tr);
    });
  }

  /* ---------- Perfis ---------- */
  function requestProfileLogin(usr) {
    if (!isTecnico()) return;
    showLogin('Para aceder ao perfil de ' + (usr.name || usr.username) +
      ', introduza o nome de utilizador e a senha desse perfil.');
  }

  /* ---------- Ficheiros ---------- */
  function handleFiles(fileList) {
    if (!canAdd()) { toast('Não tem permissão para adicionar ficheiros.'); return; }
    var folderId = state.activeFolderId;
    if (!folderId) {
      var folders = visibleFolders();
      if (folders.length === 1) folderId = folders[0].id;
      else { toast('Escolha uma pasta antes de carregar.'); return; }
    }
    var files = Array.prototype.slice.call(fileList);
    if (!files.length) return;
    var done = 0;
    files.forEach(function (file) {
      var rec = {
        id: uid(),
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        folderId: folderId,
        ownerId: state.currentUser.id,
        source: 'blob',
        created: Date.now()
      };
      idbPut({ id: rec.id, blob: file }).then(function () {
        state.files.push(rec);
        saveFiles();
        done++;
        if (done === files.length) {
          renderFiles(); renderFolders(); renderStorage();
          toast(files.length + ' ficheiro(s) carregado(s).');
        }
      }).catch(function (err) {
        toast('Erro ao guardar “' + file.name + '”: ' + (err && err.message ? err.message : 'armazenamento cheio'));
      });
    });
  }

  function fileUrl(f) {
    if (f.source === 'static') return f.path;
    return null;
  }

  function previewFile(f) {
    var overlay = $('previewOverlay');
    var body = $('previewBody');
    $('previewTitle').textContent = f.name;
    var dl = $('previewDownload');
    dl.setAttribute('download', f.name);
    body.innerHTML = '';

    function showUnavailable() {
      body.innerHTML = '<div class="preview-unavailable"><p>❌ Pré-visualização não disponível para este tipo de ficheiro.</p>' +
        '<p class="muted">Use o botão “Descarregar” para abrir localmente.</p></div>';
    }

    if (f.source === 'static') {
      dl.href = f.path;
      if ((f.type || '').indexOf('image/') === 0) {
        var img = document.createElement('img'); img.src = f.path; img.alt = f.name; body.appendChild(img);
      } else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        var fr = document.createElement('iframe'); fr.src = f.path; body.appendChild(fr);
      } else {
        showUnavailable();
      }
    } else {
      idbGet(f.id).then(function (rec) {
        if (!rec || !rec.blob) { showUnavailable(); return; }
        var url = URL.createObjectURL(rec.blob);
        dl.href = url;
        var type = rec.blob.type || f.type || '';
        if (type.indexOf('image/') === 0) {
          var img = document.createElement('img'); img.src = url; img.alt = f.name; body.appendChild(img);
        } else if (type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
          var fr = document.createElement('iframe'); fr.src = url; body.appendChild(fr);
        } else if (type.indexOf('text/') === 0) {
          rec.blob.text().then(function (t) {
            var pre = document.createElement('div'); pre.className = 'preview-text'; pre.textContent = t; body.appendChild(pre);
          });
        } else if (type.indexOf('video/') === 0) {
          var v = document.createElement('video'); v.src = url; v.controls = true; v.style.width = '100%'; v.style.height = '100%'; body.appendChild(v);
        } else if (type.indexOf('audio/') === 0) {
          var a = document.createElement('audio'); a.src = url; a.controls = true; a.style.margin = '40px auto'; a.style.display = 'block'; body.appendChild(a);
        } else {
          showUnavailable();
        }
      }).catch(showUnavailable);
    }
    overlay.classList.remove('hidden');
  }

  function downloadFile(f) {
    var dl = document.createElement('a');
    dl.download = f.name;
    if (f.source === 'static') {
      dl.href = f.path;
      document.body.appendChild(dl); dl.click(); document.body.removeChild(dl);
      return;
    }
    idbGet(f.id).then(function (rec) {
      if (!rec || !rec.blob) { toast('Ficheiro não encontrado no armazenamento.'); return; }
      var url = URL.createObjectURL(rec.blob);
      dl.href = url;
      document.body.appendChild(dl); dl.click(); document.body.removeChild(dl);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    });
  }

  function confirmDelete(f) {
    if (!canDelete()) { toast('Não tem permissão para apagar ficheiros.'); return; }
    openModal('Apagar ficheiro', '<p>Tem a certeza que quer apagar <strong>' + escapeHtml(f.name) + '</strong>?</p><p class="muted">Esta ação é irreversível.</p>', [
      { label: 'Cancelar', cls: 'btn-outline', fn: closeModal },
      { label: 'Apagar', cls: 'btn-danger', fn: function () {
          var idx = state.files.findIndex(function (x) { return x.id === f.id; });
          if (idx >= 0) state.files.splice(idx, 1);
          if (f.source === 'blob') idbDelete(f.id).catch(function () {});
          saveFiles();
          closeModal();
          renderFiles(); renderFolders(); renderStorage();
          toast('Ficheiro apagado.');
      } }
    ]);
  }

  /* ---------- Pastas ---------- */
  function openFolderModal() {
    if (!canAdd()) { toast('Não tem permissão para criar pastas.'); return; }
    openModal('Nova pasta', '' +
      '<div class="field"><label>Nome da pasta</label>' +
      '<input type="text" id="folderNameInput" placeholder="Ex.: Trabalhos académicos" maxlength="60">' +
      '<div class="hint">A pasta ficará visível no perfil do utilizador atual.</div></div>',
      [
        { label: 'Cancelar', cls: 'btn-outline', fn: closeModal },
        { label: 'Criar pasta', cls: 'btn-primary', fn: function () {
            var name = $('folderNameInput').value.trim();
            if (!name) { toast('Indique um nome.'); return; }
            state.folders.push({ id: uid(), name: name, ownerId: state.currentUser.id, createdAt: Date.now() });
            saveFolders(); closeModal(); renderFolders();
            toast('Pasta “' + name + '” criada.');
        } }
      ]);
    setTimeout(function () { $('folderNameInput').focus(); }, 50);
  }

  /* ---------- Utilizadores (técnico) ---------- */
  function openUserModal(user) {
    if (!isTecnico()) return;
    var isEdit = !!user;
    var u = user || { name: '', username: '', password: '', role: 'simples', access: 'leitura-escrita' };
    openModal(isEdit ? 'Editar utilizador' : 'Novo utilizador', '' +
      '<div class="field"><label>Nome</label><input type="text" id="user_name" value="' + escapeHtml(u.name) + '" placeholder="Nome completo"></div>' +
      '<div class="field"><label>Nome de utilizador</label><input type="text" id="user_username" value="' + escapeHtml(u.username) + '" placeholder="Ex.: ana.silva"></div>' +
      '<div class="field"><label>' + (isEdit ? 'Nova senha (opcional)' : 'Senha') + '</label>' +
      '<input type="password" id="user_password" value="" autocomplete="new-password" placeholder="' +
      (isEdit ? 'Deixe em branco para manter a senha atual' : 'Senha de acesso') + '"></div>' +
      '<div class="field"><label>Tipo de utilizador</label><select id="user_role">' +
        '<option value="simples"' + (u.role === 'simples' ? ' selected' : '') + '>Simples</option>' +
        '<option value="tecnico"' + (u.role === 'tecnico' ? ' selected' : '') + '>Técnico</option>' +
      '</select></div>' +
      '<div class="field"><label>Nível de acesso</label><select id="user_access">' +
        '<option value="leitura"' + (u.access === 'leitura' ? ' selected' : '') + '>Leitura — só ver e descarregar</option>' +
        '<option value="leitura-escrita"' + (u.access === 'leitura-escrita' ? ' selected' : '') + '>Leitura e escrita — adicionar, sem apagar</option>' +
        '<option value="completo"' + (u.access === 'completo' ? ' selected' : '') + '>Completo — adicionar e gerir documentos</option>' +
      '</select><div class="hint">O utilizador simples apenas acede ao seu próprio perfil, não vê outros utilizadores e não pode apagar ficheiros.</div></div>',
      [
        { label: 'Cancelar', cls: 'btn-outline', fn: closeModal },
        { label: isEdit ? 'Guardar' : 'Criar utilizador', cls: 'btn-primary', fn: function () {
            var name = $('user_name').value.trim();
            var username = $('user_username').value.trim();
            var password = $('user_password').value;
            var role = $('user_role').value;
            var access = role === 'tecnico' ? 'completo' : $('user_access').value;
            if (!name || !username || (!isEdit && !password)) {
              toast(isEdit ? 'Preencha nome e utilizador.' : 'Preencha nome, utilizador e senha.');
              return;
            }
            var dup = state.users.find(function (x) { return x.username.toLowerCase() === username.toLowerCase() && (!user || x.id !== user.id); });
            if (dup) { toast('Esse nome de utilizador já existe.'); return; }

            if (isEdit) {
              user.name = name; user.username = username;
              if (password) user.password = password;
              user.role = role; user.access = access;
              if (state.currentUser.id === user.id) state.currentUser = user;
            } else {
              var newUser = { id: uid(), name: name, username: username, password: password, role: role, access: access, createdAt: Date.now() };
              state.users.push(newUser);
              state.folders.push({ id: uid(), name: 'Documentos', ownerId: newUser.id, createdAt: Date.now() });
            }
            saveUsers(); saveFolders(); closeModal();
            renderSidebar(); renderUsers(); renderFolders(); renderFiles();
            toast(isEdit ? 'Utilizador atualizado.' : 'Utilizador criado.');
        } }
      ]);
  }

  function confirmDeleteUser(user) {
    if (!isTecnico()) return;
    if (user.id === state.currentUser.id) { toast('Não pode remover o próprio utilizador.'); return; }
    openModal('Remover utilizador', '<p>Remover <strong>' + escapeHtml(user.name || user.username) + '</strong>?</p><p class="muted">As pastas e ficheiros deste utilizador também serão removidos.</p>', [
      { label: 'Cancelar', cls: 'btn-outline', fn: closeModal },
      { label: 'Remover', cls: 'btn-danger', fn: function () {
          state.users = state.users.filter(function (x) { return x.id !== user.id; });
          var folderIds = state.folders.filter(function (f) { return f.ownerId === user.id; }).map(function (f) { return f.id; });
          state.folders = state.folders.filter(function (f) { return f.ownerId !== user.id; });
          var removed = state.files.filter(function (f) { return folderIds.indexOf(f.folderId) >= 0; });
          state.files = state.files.filter(function (f) { return folderIds.indexOf(f.folderId) < 0; });
          removed.forEach(function (f) { if (f.source === 'blob') idbDelete(f.id).catch(function () {}); });
          saveUsers(); saveFolders(); saveFiles();
          closeModal(); renderUsers(); renderSidebar(); renderFolders(); renderFiles();
          toast('Utilizador removido.');
      } }
    ]);
  }

  /* ---------- Modal genérico ---------- */
  function openModal(title, bodyHtml, buttons) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = bodyHtml;
    var footer = $('modalFooter');
    footer.innerHTML = '';
    (buttons || []).forEach(function (b) {
      var btn = document.createElement('button');
      btn.className = 'btn ' + (b.cls || 'btn-primary');
      btn.textContent = b.label;
      btn.addEventListener('click', b.fn);
      footer.appendChild(btn);
    });
    $('modalOverlay').classList.remove('hidden');
  }
  function closeModal() { $('modalOverlay').classList.add('hidden'); }

  /* ---------- Inicialização ---------- */
  function initApp() {
    var u = state.currentUser;
    $('profileTitle').textContent = 'O meu perfil';
    $('profileSubtitle').textContent = 'As suas pastas e documentos';
    state.activeFolderId = null;
    state.searchTerm = '';
    $('searchInput').value = '';
    renderSidebar();
    renderFolders();
    renderFiles();
    // renderUsers limpa a tabela para perfis simples e só a preenche para técnicos.
    renderUsers();
    $('profileView').classList.remove('hidden');
    $('usersView').classList.add('hidden');
    $('navProfile').classList.add('active');
    $('navUsers').classList.remove('active');
  }

  function bindEvents() {
    $('loginForm').addEventListener('submit', doLogin);
    $('logoutBtn').addEventListener('click', logout);

    $('navProfile').addEventListener('click', function () {
      $('profileView').classList.remove('hidden');
      $('usersView').classList.add('hidden');
      $('navProfile').classList.add('active');
      $('navUsers').classList.remove('active');
    });
    $('navUsers').addEventListener('click', function () {
      if (!isTecnico()) return;
      $('profileView').classList.add('hidden');
      $('usersView').classList.remove('hidden');
      $('navProfile').classList.remove('active');
      $('navUsers').classList.add('active');
      renderUsers();
    });

    $('newFolderBtn').addEventListener('click', openFolderModal);
    $('uploadBtn').addEventListener('click', function () { $('fileInput').click(); });
    $('fileInput').addEventListener('change', function () {
      handleFiles(this.files);
      this.value = '';
    });
    $('newUserBtn').addEventListener('click', function () {
      if (!isTecnico()) return;
      openUserModal(null);
    });

    $('searchInput').addEventListener('input', function () {
      state.searchTerm = this.value;
      renderFiles();
    });

    $('modalClose').addEventListener('click', closeModal);
    $('modalOverlay').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
    $('previewClose').addEventListener('click', function () { $('previewOverlay').classList.add('hidden'); });
    $('previewOverlay').addEventListener('click', function (e) { if (e.target === this) this.classList.add('hidden'); });

    // Arrastar e largar
    var dragDepth = 0;
    ['dragenter', 'dragover'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        e.preventDefault();
        if (!state.currentUser) return;
        dragDepth++;
        $('dropOverlay').classList.remove('hidden');
      });
    });
    document.addEventListener('dragleave', function (e) {
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) $('dropOverlay').classList.add('hidden');
    });
    document.addEventListener('drop', function (e) {
      e.preventDefault();
      dragDepth = 0;
      $('dropOverlay').classList.add('hidden');
      if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeModal(); $('previewOverlay').classList.add('hidden'); }
    });
  }

  /* ---------- Boot ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    seed();
    openDB().catch(function () { /* IndexedDB indisponível — uploads falharão */ });
    bindEvents();
    var session = loadSession();
    if (session) {
      state.currentUser = session;
      $('loginView').classList.add('hidden');
      $('appView').classList.remove('hidden');
      initApp();
    }
  });
})();
