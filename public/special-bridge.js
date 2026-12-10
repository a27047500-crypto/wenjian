(function () {
  const REMOTE_ENDPOINT = '/api/special-board';
  const REMOTE_CHANGES_ENDPOINT = '/api/special-board/changes';
  const REMOTE_META_ENDPOINT = '/api/special-board/meta';
  const REMOTE_DEPT_ENDPOINT = '/api/special-board/dept';
  const REMOTE_STREAM_ENDPOINT = '/api/special-board/stream';
  const SESSION_ENDPOINT = '/api/session';
  const SPECIAL_BOARD_VERSION = document.querySelector('meta[name=board-release]').content;
  const SPECIAL_BOARD_CACHE_CLEANUP_KEY = 'special_board_cache_cleanup_v2';
  const POLL_INTERVAL_MS = 15000;
  const AUTO_SAVE_DEBOUNCE_MS = 600;
  const REMOTE_FULL_FETCH_TIMEOUT_MS = 120000;
  const INITIAL_SYNC_FETCH_TIMEOUT_MS = 120000;
  const UNSYNCED_BACKUP_KEY = 'special_board_unsynced_backup_v1';
  const STREAM_RETRY_MIN_MS = 1200;
  const STREAM_RETRY_MAX_MS = 15000;

  let bridgeReady = false;
  let initialSyncDone = false;
  let lastSyncAt = '';
  let lastKnownRevision = 0;
  let syncStatusOverride = '';
  let localDirty = false;
  let saveInFlight = false;
  let pollInFlight = false;
  let pollTimer = null;
  let stream = null;
  let streamConnected = false;
  let streamRetryTimer = null;
  let streamRetryDelay = STREAM_RETRY_MIN_MS;
  let autoSaveTimer = null;
  let saveBtnEl = null;
  let baselineHash = '';
  let suppressDirtyWatch = false;
  let lastSaveErrorMessage = '';
  let supportsSpecialBoardChangesApi = true;
  let authRedirecting = false;
  let currentSessionUser = null;
  let deptRevisions = {};
  const loadedDeptNames = new Set();
  let readonlyObserver = null;

  function isCurrentUserAdmin() {
    return currentSessionUser ? currentSessionUser.role === 'admin' : (window.__currentUser?.role === 'admin');
  }

  function canViewAllDepts() {
    if (isCurrentUserAdmin()) return true;
    return !!(currentSessionUser?.specialBoardViewAll || window.__currentUser?.specialBoardViewAll);
  }

  // The board shows editable names; department storage, files and permissions use stable keys.
  const labelsByKey = new Map();
  const keysByLabel = new Map();
  let serverDepartments = new Set();
  const displayName = key => labelsByKey.get(key) || key;
  const storageKey = name => keysByLabel.get(name) || name;

  function mapDepartmentNames(data, map) {
    const result = { ...data };
    if (data.depts) result.depts = data.depts.map(map);
    for (const field of ['arch', 'plans']) {
      if (data[field]) result[field] = data[field].map(row => {
        const dept = map(row.dept);
        return dept === row.dept ? row : { ...row, dept };
      });
    }
    if (data.deptOrg) result.deptOrg = Object.fromEntries(Object.entries(data.deptOrg).map(([key, node]) =>
      [map(key), node?.parent ? { ...node, parent: map(node.parent) } : node]));
    if (data.deptStats) result.deptStats = Object.fromEntries(Object.entries(data.deptStats).map(([key, stats]) => [map(key), stats]));
    return result;
  }

  function presentBoard(data) {
    labelsByKey.clear();
    keysByLabel.clear();
    for (const [key, org] of Object.entries(data.deptOrg || {})) {
      if (!org?.displayName || org.displayName === key) continue;
      labelsByKey.set(key, org.displayName);
      keysByLabel.set(org.displayName, key);
    }
    serverDepartments = new Set(data.depts || []);
    return mapDepartmentNames(data, displayName);
  }
  window.boardOrgNames = {
    displayName, storageKey, presentBoard,
    toStorage: data => mapDepartmentNames(data, storageKey),
    toDisplay: data => mapDepartmentNames(data, displayName)
  };

  function getCurrentUserDept() {
    return displayName((currentSessionUser || window.__currentUser)?.department || '');
  }

  function canEditDept() {
    return isCurrentUserAdmin();
  }

  function canEditCurrentBoardView() {
    return isCurrentUserAdmin();
  }

  function showReadonlyToast() {
    toast('文件专项仅管理员可操作，部门账号只读查看', 'error');
  }

  function applyReadonlyState(app) {
    const readOnly = !canEditCurrentBoardView(app);
    window.__specialBoardReadOnly = readOnly;
    document.body.classList.toggle('special-board-readonly', readOnly);

    const main = document.getElementById('mainContent');
    if (!main) return;

    let banner = document.getElementById('specialReadonlyBanner');
    if (readOnly) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'specialReadonlyBanner';
        banner.textContent = '只读查看';
        main.prepend(banner);
      }
    } else if (banner) {
      banner.remove();
    }

    const editableNodes = main.querySelectorAll('[contenteditable="true"], input, textarea, select');
    editableNodes.forEach((node) => {
      // Search and report filters only change which records are displayed.
      if (node.matches('input[type="search"], #deptFileScope')) return;
      if (readOnly) {
        if (!node.dataset.readonlyOriginalEditable && node.hasAttribute('contenteditable')) {
          node.dataset.readonlyOriginalEditable = node.getAttribute('contenteditable') || 'true';
          node.setAttribute('contenteditable', 'false');
        }
        if (node.matches('input, textarea, select')) {
          node.dataset.readonlyDisabled = '1';
          node.disabled = true;
        }
      } else {
        if (node.dataset.readonlyOriginalEditable) {
          node.setAttribute('contenteditable', node.dataset.readonlyOriginalEditable);
          delete node.dataset.readonlyOriginalEditable;
        }
        if (node.dataset.readonlyDisabled === '1') {
          node.disabled = false;
          delete node.dataset.readonlyDisabled;
        }
      }
    });

    const dangerousButtons = document.querySelectorAll([
      '#modalSubmitBtn',
      'button[onclick*="openModal"]',
      'button[onclick*="deleteModule"]',
      'button[onclick*="deleteProcess"]',
      'button[onclick*="deletePlan"]',
      'button[onclick*="deleteTodo"]',
      'button[onclick*="deletePdf"]',
      'button[onclick*="quickSetOrg"]',
      'button[onclick*="resetData"]',
      'button[onclick*="fileInput"]',
      'button[onclick*="pdfFileInput"]',
      'button[onclick*="dccFileInput"]',
      'button[onclick*="openDccUpload"]',
      'button[onclick*="deleteDcc"]'
    ].join(','));
    dangerousButtons.forEach((button) => {
      if (readOnly) {
        button.dataset.readonlyDisabled = '1';
        button.disabled = true;
        button.title = '文件专项仅管理员可操作';
        button.style.opacity = '0.45';
        button.style.cursor = 'not-allowed';
      } else if (button.dataset.readonlyDisabled === '1') {
        button.disabled = false;
        delete button.dataset.readonlyDisabled;
        button.style.opacity = '';
        button.style.cursor = '';
      }
    });
  }

  function scheduleReadonlyState(app) {
    setTimeout(() => applyReadonlyState(app), 0);
  }

  function isImporting() {
    return window.__specialImporting === true;
  }

  function setLastSaveError(message) {
    lastSaveErrorMessage = String(message || '').trim();
    window.__specialSyncLastError = lastSaveErrorMessage;
  }

  function toast(message, type) {
    if (typeof window.showToast === 'function') {
      window.showToast(message, type);
    } else {
      console.log('[special-bridge]', message);
    }
  }

  async function clearLegacyClientCachesForBoard() {
    try {
      if (localStorage.getItem(SPECIAL_BOARD_CACHE_CLEANUP_KEY) === '1') return;
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((registration) => registration.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      localStorage.setItem(SPECIAL_BOARD_CACHE_CLEANUP_KEY, '1');
    } catch (_) {
      // ignore cache cleanup failure
    }
  }

  function buildSpecialBoardUrlWithCurrentVersion() {
    const url = new URL(window.location.href);
    url.searchParams.set('v', SPECIAL_BOARD_VERSION);
    return url.toString();
  }

  function syncPageVersion() {
    if (new URL(location.href).searchParams.get('v') !== SPECIAL_BOARD_VERSION) {
      history.replaceState(history.state, '', buildSpecialBoardUrlWithCurrentVersion());
    }
  }

  window.canRefreshBoardPreview = () => initialSyncDone && !localDirty && !saveInFlight
    && !isImporting() && !document.querySelector('dialog[open], [contenteditable="true"]:focus');

  function redirectToLogin() {
    if (authRedirecting) return;
    authRedirecting = true;
    const next = encodeURIComponent(buildSpecialBoardUrlWithCurrentVersion());
    window.location.replace(`/?next=${next}`);
  }

  async function ensureSessionReady() {
    const result = await fetchJson(SESSION_ENDPOINT, { method: 'GET' }, 8000);
    if (result.ok && result.data && result.data.user) {
      currentSessionUser = result.data.user;
      window.__currentUser = currentSessionUser;
      window.__specialSessionUser = currentSessionUser;
      if (currentSessionUser.role !== 'admin') {
        document.body.classList.add('non-admin');
      }
      if (currentSessionUser.specialBoardViewAll) {
        document.body.classList.add('board-view-all');
      }
      return true;
    }
    setSyncStatus('未登录，正在跳转登录页');
    setLastSaveError('登录状态已失效，请重新登录');
    renderSyncMeta();
    redirectToLogin();
    return false;
  }

  function normalizeData(raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    return {
      depts: Array.isArray(data.depts) ? data.depts : [],
      arch: Array.isArray(data.arch) ? data.arch : [],
      notes: data.notes && typeof data.notes === 'object' ? data.notes : { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' },
      plans: Array.isArray(data.plans) ? data.plans : [],
      deptOrg: data.deptOrg && typeof data.deptOrg === 'object' ? data.deptOrg : {},
      deptStats: data.deptStats && typeof data.deptStats === 'object' ? data.deptStats : {},
    };
  }

  function hasAnyData(raw) {
    const data = normalizeData(raw);
    return Boolean(
      data.depts.length ||
      data.arch.length ||
      data.plans.length ||
      Object.keys(data.deptOrg || {}).length ||
      Object.values(data.notes || {}).some((v) => String(v || '').trim())
    );
  }

  function unwrapRemoteBoardData(remote) {
    if (!remote || typeof remote !== 'object') return null;

    if (
      Array.isArray(remote.depts) ||
      Array.isArray(remote.arch) ||
      (remote.notes && typeof remote.notes === 'object') ||
      (remote.deptOrg && typeof remote.deptOrg === 'object')
    ) {
      return remote;
    }

    const level1 = remote.data;
    if (!level1 || typeof level1 !== 'object') return null;
    if (
      Array.isArray(level1.depts) ||
      Array.isArray(level1.arch) ||
      (level1.notes && typeof level1.notes === 'object') ||
      (level1.deptOrg && typeof level1.deptOrg === 'object')
    ) {
      return level1;
    }

    const level2 = level1.data;
    if (!level2 || typeof level2 !== 'object') return null;
    if (
      Array.isArray(level2.depts) ||
      Array.isArray(level2.arch) ||
      (level2.notes && typeof level2.notes === 'object') ||
      (level2.deptOrg && typeof level2.deptOrg === 'object')
    ) {
      return level2;
    }

    return null;
  }

  function snapshot(app) {
    return {
      depts: Array.isArray(app.data?.depts) ? app.data.depts : [],
      arch: Array.isArray(app.data?.arch) ? app.data.arch : [],
      notes: app.data?.overviewNotes && typeof app.data.overviewNotes === 'object'
        ? app.data.overviewNotes
        : { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' },
      plans: Array.isArray(app.data?.plans) ? app.data.plans : [],
      deptOrg: app.data?.deptOrg && typeof app.data.deptOrg === 'object' ? app.data.deptOrg : {},
    };
  }

  function stableSerialize(data) {
    try {
      return JSON.stringify(data);
    } catch (_) {
      return '';
    }
  }

  function updateBaseline(app) {
    baselineHash = stableSerialize(snapshot(app));
    localDirty = false;
  }

  function evaluateDirty(app) {
    if (suppressDirtyWatch) return;
    const currentHash = stableSerialize(snapshot(app));
    if (!baselineHash) {
      baselineHash = currentHash;
      localDirty = false;
      return;
    }
    localDirty = currentHash !== baselineHash;
  }

  function refreshView(app) {
    if (app.currentDept && Array.isArray(app.data.depts) && !app.data.depts.includes(app.currentDept)) {
      app.currentDept = app.data.depts[0] || null;
    }
    if (!app.currentDept && app.currentViewType !== 'files') app.currentDept = app.data.depts[0] || null;

    if (typeof app.renderNav === 'function') app.renderNav();
    if (typeof app._setupNavDelegation === 'function') app._setupNavDelegation();
    if (app.currentViewType === 'files' && isCurrentUserAdmin()) return;

    if (isCurrentUserAdmin() && app.currentViewType === 'orgchart') {
      app.showOrgChartView(app.captureStructureState());
      return;
    }
    if (isCurrentUserAdmin() && app.currentViewType === 'planDashboard') {
      app.renderPlanDashboardPage();
      return;
    }
    if (app.currentViewType === 'plan' && typeof app.renderPlanView === 'function') {
      app.renderPlanView();
      return;
    }
    if (app.currentViewType === 'overview' && canViewAllDepts() && typeof app.showOverview === 'function') {
      app.showOverview();
      return;
    }
    if (app.currentDept && typeof app.selectDept === 'function') {
      app.selectDept(app.currentDept);
      return;
    }
    if (canViewAllDepts() && typeof app.showOverview === 'function') app.showOverview();
  }

  function renderSyncMeta() {
    const meta = document.getElementById('specialSyncMeta');
    if (!meta) return;
    if (!initialSyncDone) {
      meta.textContent = '初始化同步中...';
      return;
    }
    if (syncStatusOverride) {
      meta.textContent = syncStatusOverride;
      return;
    }
    if (!lastSyncAt) {
      meta.textContent = lastKnownRevision > 0 ? `已同步 v${lastKnownRevision}` : '未同步';
      return;
    }
    const date = new Date(lastSyncAt);
    const when = Number.isNaN(date.getTime())
      ? '已同步'
      : `已同步 ${date.toLocaleString('zh-CN', { hour12: false })}`;
    meta.textContent = lastKnownRevision > 0 ? `${when} · v${lastKnownRevision}` : when;
  }

  function setSyncStatus(text) {
    syncStatusOverride = text || '';
    renderSyncMeta();
  }

  function markInitialSyncDone() {
    initialSyncDone = true;
    revealBootedBoard();
    if (saveBtnEl) {
      saveBtnEl.disabled = false;
      if (saveBtnEl.dataset.loading !== '1') {
        saveBtnEl.textContent = '保存到服务器';
      }
    }
    renderSyncMeta();
  }

  function revealBootedBoard() {
    document.body.classList.remove('special-board-booting');
    const bootScreen = document.getElementById('specialBoardBootScreen');
    if (bootScreen) {
      setTimeout(() => bootScreen.remove(), 220);
    }
  }

  function withTimeout(promise, timeoutMs, timeoutMessage) {
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error(timeoutMessage || '操作超时')), timeoutMs);
      }),
    ]);
  }

  async function fetchJson(url, options, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
        ...options,
        signal: controller.signal,
      });
      let data = {};
      try {
        data = await res.json();
      } catch (err) {
        return {
          ok: false,
          status: res.status,
          parseError: true,
          data: {
            error: 'Invalid JSON response',
            detail: (err && err.message) || 'JSON parse failed',
          },
        };
      }
      return { ok: res.ok, status: res.status, data, parseError: false };
    } finally {
      clearTimeout(timer);
    }
  }

  function backupUnsynced(app) {
    try {
      const data = snapshot(app);
      localStorage.setItem(
        UNSYNCED_BACKUP_KEY,
        JSON.stringify({
          at: new Date().toISOString(),
          revision: lastKnownRevision,
          data,
        })
      );
    } catch (_) {
      // ignore backup failure
    }
  }

  async function persistLocal(app, originalSave) {
    suppressDirtyWatch = true;
    try {
      await withTimeout(originalSave(), 8000, '本地缓存写入超时');
    } catch (_) {
      // local cache write failure should not block sync flow
    } finally {
      suppressDirtyWatch = false;
    }
    updateBaseline(app);
  }

  function applyRemoteSnapshot(app, remote, noticeText) {
    const boardData = unwrapRemoteBoardData(remote);
    if (!boardData) return false;

    const normalized = normalizeData(presentBoard(boardData));
    suppressDirtyWatch = true;
    try {
      app.data.depts = normalized.depts;
      app.data.arch = normalized.arch;
      app.data.overviewNotes = normalized.notes;
      app.data.plans = normalized.plans;
      app.data.deptOrg = normalized.deptOrg;
      app.data.deptStats = normalized.deptStats;
      loadedDeptNames.clear();
      if (Array.isArray(boardData.arch) && Array.isArray(boardData.plans)) {
        normalized.depts.forEach(name => loadedDeptNames.add(name));
      }
      refreshView(app);
    } finally {
      suppressDirtyWatch = false;
    }

    const revisionCandidate = Number(
      remote.revision || remote?.data?.revision || remote?.data?.data?.revision || 0
    );
    lastKnownRevision = Number.isFinite(revisionCandidate) ? revisionCandidate : 0;
    lastSyncAt = String(remote.updatedAt || remote?.data?.updatedAt || remote?.data?.data?.updatedAt || '');
    setSyncStatus('');
    updateBaseline(app);
    renderSyncMeta();

    if (noticeText) toast(noticeText);
    return true;
  }

  function setupDirtyWatch(app) {
    let timer = null;
    const scheduleCheck = () => {
      if (!initialSyncDone || suppressDirtyWatch || saveInFlight || isImporting()) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!initialSyncDone || isImporting()) return;
        evaluateDirty(app);
        scheduleAutoSave(app);
      }, 160);
    };

    ['input', 'change', 'keyup', 'paste'].forEach((evt) => {
      document.addEventListener(evt, scheduleCheck, true);
    });
    document.addEventListener('click', () => {
      setTimeout(() => {
        if (!initialSyncDone || isImporting()) return;
        evaluateDirty(app);
        scheduleAutoSave(app);
      }, 120);
    }, true);

    setInterval(() => {
      if (!initialSyncDone || isImporting()) return;
      evaluateDirty(app);
      scheduleAutoSave(app);
    }, 1500);
  }

  function ensureSaveDock() {
    // Dock removed: auto-save (600ms) + SSE push handle sync silently.
    // Errors surface via toast notifications.
  }

  async function syncFromServerLatest(
    app,
    originalSave,
    reason = '检测到他人更新，已自动刷新',
    fetchTimeoutMs = REMOTE_FULL_FETCH_TIMEOUT_MS,
    changedDept = null
  ) {
    if (isImporting()) return false;
    const hadDirty = localDirty;
    if (hadDirty) backupUnsynced(app);
    const noticeText = hadDirty ? `${reason}（本地草稿已自动备份）` : reason;

    if (changedDept) {
      changedDept = displayName(changedDept);
      const userDept = getCurrentUserDept();
      if (!canViewAllDepts() && userDept && userDept !== changedDept) {
        return false;
      }

      const deptResult = await fetchDeptData(changedDept, fetchTimeoutMs);
      if (!deptResult.ok || !deptResult.data) {
        return await syncFromServerLatest(app, originalSave, reason, fetchTimeoutMs, null);
      }
      const d = deptResult.data;
      applyDeptSnapshot(app, changedDept, d, true);
      lastKnownRevision = Number(d.revision || d.deptRevision || lastKnownRevision + 1);
      lastSyncAt = String(d.updatedAt || new Date().toISOString());
      setSyncStatus('');
      updateBaseline(app);
      renderSyncMeta();
      if (noticeText) toast(noticeText);
      await persistLocal(app, originalSave);
      return true;
    }

    const fullResult = await fetchJson(REMOTE_ENDPOINT, { method: 'GET' }, fetchTimeoutMs);
    if (!fullResult.ok || !fullResult.data) return false;

    const applied = applyRemoteSnapshot(app, fullResult.data, noticeText);
    if (!applied) {
      setSyncStatus('服务器数据格式异常');
      setLastSaveError('服务器返回的数据格式异常，未应用到页面');
      renderSyncMeta();
      return false;
    }
    await persistLocal(app, originalSave);
    return true;
  }

  async function pollRemote(app, originalSave) {
    if (pollInFlight || saveInFlight || isImporting()) return;
    pollInFlight = true;
    try {
      if (supportsSpecialBoardChangesApi) {
        const changesUrl = `${REMOTE_CHANGES_ENDPOINT}?revision=${encodeURIComponent(
          Number.isFinite(lastKnownRevision) ? lastKnownRevision : 0
        )}&full=0`;
        const changesResult = await fetchJson(changesUrl, { method: 'GET' }, 10000);
        if (!changesResult.ok) {
          if (changesResult.status === 401 || changesResult.status === 403) {
            setSyncStatus('未登录，无法同步');
            setLastSaveError('登录状态已失效，请重新登录');
            redirectToLogin();
          }
          if (changesResult.status === 404) {
            supportsSpecialBoardChangesApi = false;
          }
          return;
        }

        const remoteRevision = Number(changesResult.data?.revision || 0);
        const hasChanged = changesResult.data?.changed === true;
        if (!Number.isFinite(remoteRevision) || remoteRevision <= lastKnownRevision || !hasChanged) return;

        const pollChangedDept = changesResult.data?.changedDept || null;
        await syncFromServerLatest(
          app,
          originalSave,
          localDirty
            ? '检测到他人更新，已自动刷新到最新版本（本地草稿已自动备份）'
            : '检测到他人更新，已自动刷新到最新版本',
          REMOTE_FULL_FETCH_TIMEOUT_MS,
          pollChangedDept
        );
        return;
      }

      const metaResult = await fetchJson(REMOTE_META_ENDPOINT, { method: 'GET' }, 8000);
      if (!metaResult.ok) {
        if (metaResult.status === 401 || metaResult.status === 403) {
          setSyncStatus('未登录，无法同步');
          setLastSaveError('登录状态已失效，请重新登录');
          redirectToLogin();
          return;
        }
        if (metaResult.status === 404) {
          setSyncStatus('服务器接口未就绪');
          setLastSaveError('服务器接口未识别，请确认 server.js 已更新');
        }
        return;
      }

      const remoteRevision = Number(metaResult.data?.revision || 0);
      if (!Number.isFinite(remoteRevision) || remoteRevision <= lastKnownRevision) return;
      await syncFromServerLatest(app, originalSave, '检测到他人更新，已自动刷新到最新版本');
    } catch (_) {
      // polling errors should stay silent to avoid noisy UI
    } finally {
      pollInFlight = false;
    }
  }

  function startPolling(app, originalSave) {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (streamConnected) return;
      pollRemote(app, originalSave);
    }, POLL_INTERVAL_MS);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        pollRemote(app, originalSave);
      }
    });
  }

  function scheduleAutoSave(app) {
    if (!initialSyncDone || suppressDirtyWatch || saveInFlight || !localDirty || isImporting()) return;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(async () => {
      if (!initialSyncDone || suppressDirtyWatch || saveInFlight || !localDirty || isImporting()) return;
      await app.save({ auto: true, silentErrorToast: true });
    }, AUTO_SAVE_DEBOUNCE_MS);
  }

  function startRealtimeStream(app, originalSave) {
    if (typeof EventSource !== 'function') return;
    if (stream) {
      try {
        stream.close();
      } catch (_) {
        // ignore
      }
      stream = null;
    }

    if (streamRetryTimer) {
      clearTimeout(streamRetryTimer);
      streamRetryTimer = null;
    }

    stream = new EventSource(REMOTE_STREAM_ENDPOINT, { withCredentials: true });
    stream.addEventListener('open', () => {
      streamConnected = true;
      streamRetryDelay = STREAM_RETRY_MIN_MS;
    });

    const onRemoteSignal = async (event) => {
      try {
        const payload = JSON.parse(event.data || '{}');
        const revision = Number(payload.revision || 0);
        if (!Number.isFinite(revision) || revision <= lastKnownRevision || saveInFlight || isImporting()) return;
        const sseChangedDept = payload.changedDept || null;
        await syncFromServerLatest(app, originalSave, '检测到他人更新，已自动实时刷新', REMOTE_FULL_FETCH_TIMEOUT_MS, sseChangedDept);
      } catch (_) {
        // ignore malformed event
      }
    };

    stream.addEventListener('ready', onRemoteSignal);
    stream.addEventListener('update', onRemoteSignal);
    stream.onerror = () => {
      streamConnected = false;
      try {
        stream.close();
      } catch (_) {
        // ignore
      }
      stream = null;
      pollRemote(app, originalSave);
      if (!streamRetryTimer) {
        const delay = streamRetryDelay;
        streamRetryDelay = Math.min(STREAM_RETRY_MAX_MS, Math.floor(streamRetryDelay * 1.8));
        streamRetryTimer = setTimeout(() => {
          streamRetryTimer = null;
          startRealtimeStream(app, originalSave);
        }, delay);
      }
    };
  }

  function snapshotDept(app, deptName) {
    const orgVal = app.data?.deptOrg ? app.data.deptOrg[deptName] : undefined;
    return {
      arch: (app.data?.arch || []).filter((m) => m.dept === deptName),
      plans: (app.data?.plans || []).filter((p) => p.dept === deptName),
      deptOrg: orgVal != null ? { [deptName]: orgVal } : {},
    };
  }

  function applyDeptSnapshot(app, deptName, deptData, shouldRefresh = true) {
    if (!deptName || !deptData) return false;
    suppressDirtyWatch = true;
    try {
      if (Array.isArray(deptData.arch)) {
        app.data.arch = (app.data.arch || []).filter((m) => m.dept !== deptName).concat(deptData.arch);
      }
      if (Array.isArray(deptData.plans)) {
        app.data.plans = (app.data.plans || []).filter((p) => p.dept !== deptName).concat(deptData.plans);
      }
      if (deptData.deptOrg && typeof deptData.deptOrg === 'object') {
        Object.assign(app.data.deptOrg || (app.data.deptOrg = {}), deptData.deptOrg);
      }
      loadedDeptNames.add(String(deptName));
      deptRevisions[deptName] = Number(deptData.deptRevision || 0);
      if (shouldRefresh) refreshView(app);
      return true;
    } finally {
      suppressDirtyWatch = false;
    }
  }

  function getDeptHash(app, deptName) {
    try { return JSON.stringify(snapshotDept(app, deptName)); } catch (_) { return ''; }
  }

  function assembleBoardData(metaData, deptsDataMap) {
    const depts = Array.isArray(metaData.depts) ? metaData.depts : [];
    let arch = [], plans = [], deptOrg = {};
    for (const deptName of depts) {
      const d = deptsDataMap[deptName];
      if (!d) continue;
      arch = arch.concat(Array.isArray(d.arch) ? d.arch : []);
      plans = plans.concat(Array.isArray(d.plans) ? d.plans : []);
      if (d.deptOrg && typeof d.deptOrg === 'object') {
        Object.assign(deptOrg, d.deptOrg);
      }
    }
    return {
      revision: Number(metaData.revision || 0),
      updatedAt: String(metaData.updatedAt || ''),
      updatedBy: String(metaData.updatedBy || ''),
      deptStats: metaData.deptStats || {},
      data: { depts, arch, plans, deptOrg, notes: metaData.notes || {}, deptStats: metaData.deptStats || {} },
    };
  }

  async function fetchDeptData(deptName, timeoutMs) {
    const result = await fetchJson(
      `${REMOTE_DEPT_ENDPOINT}/${encodeURIComponent(storageKey(deptName))}`,
      { method: 'GET' },
      timeoutMs || 30000
    );
    if (result.ok && result.data) {
      deptRevisions[deptName] = Number(result.data.deptRevision || 0);
      result.data = mapDepartmentNames(result.data, displayName);
    }
    return result;
  }

  async function bootstrapBridge(app) {
    if (bridgeReady || !app) return;
    bridgeReady = true;

    ensureSaveDock(app);
    setupDirtyWatch(app);

    const originalSave = app.save.bind(app);

    app.commitOrgNode = async function commitOrgNode(action, name, label) {
      if (!initialSyncDone || !isCurrentUserAdmin()) throw new Error('当前账号或同步状态不能修改组织。');
      if (saveInFlight) throw new Error('正在保存其他修改，请稍后重试。');
      if (localDirty && !(await app.save({ manual: true }))) throw new Error('请先保存当前修改。');
      saveInFlight = true;
      try {
        const result = await fetchJson('/api/special-board/org-node', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, key: storageKey(name), name: label, baseRevision: lastKnownRevision })
        }, REMOTE_FULL_FETCH_TIMEOUT_MS);
        if (!result.ok) throw new Error(result.data?.error || '组织修改未保存。');
        app._inspectedOrg = action === 'rename' ? label : undefined;
        applyRemoteSnapshot(app, result.data);
        await persistLocal(app, originalSave);
      } finally {
        saveInFlight = false;
      }
    };

    window.__specialIsDeptLoaded = function isDeptLoaded(deptName) {
      return loadedDeptNames.has(String(deptName || ''));
    };

    window.__specialEnsureDeptLoaded = async function ensureDeptLoaded(deptName, options = {}) {
      const name = String(deptName || '').trim();
      if (!name) return false;
      if (loadedDeptNames.has(name) && !options.force) return true;
      setSyncStatus(`加载 ${name}...`);
      const deptResult = await fetchDeptData(name, options.timeoutMs || 30000);
      if (!deptResult.ok || !deptResult.data) {
        const message = deptResult.data?.error || `${name} 数据加载失败`;
        setSyncStatus('');
        setLastSaveError(message);
        throw new Error(message);
      }
      applyDeptSnapshot(app, name, deptResult.data, false);
      lastKnownRevision = Number(deptResult.data?.revision || lastKnownRevision || 0);
      lastSyncAt = String(deptResult.data?.updatedAt || lastSyncAt || '');
      setSyncStatus('');
      updateBaseline(app);
      if (options.persist !== false) await persistLocal(app, originalSave);
      return true;
    };

    async function ensureAllDeptDataLoaded(timeoutMs = INITIAL_SYNC_FETCH_TIMEOUT_MS) {
      const depts = Array.isArray(app.data?.depts) ? app.data.depts : [];
      const missing = depts.filter(name => serverDepartments.has(storageKey(name)) && !loadedDeptNames.has(name));
      if (!missing.length) return true;
      setSyncStatus(`补齐 ${missing.length} 个部门数据...`);
      const results = await Promise.all(
        missing.map((deptName) =>
          fetchDeptData(deptName, timeoutMs).then((result) => ({ deptName, result }))
        )
      );
      let okCount = 0;
      for (const { deptName, result } of results) {
        if (result.ok && result.data) {
          applyDeptSnapshot(app, deptName, result.data, false);
          okCount += 1;
        }
      }
      setSyncStatus('');
      if (okCount !== missing.length) throw new Error('全量部门数据未加载完整，已停止保存以保护服务器数据');
      updateBaseline(app);
      await persistLocal(app, originalSave);
      return true;
    }

    const mutatingMethods = [
      'openModal',
      'handleModalSubmit',
      'addOrgUnit',
      'removeOrgUnit',
      'quickSetOrg',
      'addTodo',
      'updateTodoField',
      'toggleTodoDone',
      'deleteTodo',
      'deleteModule',
      'deleteProcess',
      'resetData',
      'importData',
      'uploadPdf',
      'deletePdf',
      'openDccUpload',
      'handleDccUpload',
      'editDccPackageMeta',
      'deleteDccFile',
      'deleteDccPackage',
    ];
    mutatingMethods.forEach((methodName) => {
      if (typeof app[methodName] !== 'function') return;
      const originalMethod = app[methodName].bind(app);
      app[methodName] = function guardedMutation(...args) {
        if (!canEditCurrentBoardView(app)) {
          showReadonlyToast();
          scheduleReadonlyState(app);
          return false;
        }
        return originalMethod(...args);
      };
    });

    ['selectDept', 'showOverview', 'renderDeptView', 'renderPlanView', 'reRenderCurrentView', 'renderNav'].forEach((methodName) => {
      if (typeof app[methodName] !== 'function') return;
      const originalMethod = app[methodName].bind(app);
      app[methodName] = function guardedRender(...args) {
        const result = originalMethod(...args);
        scheduleReadonlyState(app);
        return result;
      };
    });

    if (readonlyObserver) readonlyObserver.disconnect();
    readonlyObserver = new MutationObserver(() => scheduleReadonlyState(app));
    const mainContent = document.getElementById('mainContent');
    if (mainContent) readonlyObserver.observe(mainContent, { childList: true, subtree: true });

    async function gzipBytes(text) {
      const bytes = new TextEncoder().encode(text);
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const chunks = [];
      const reader = cs.readable.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { out.set(c, off); off += c.length; }
      return out;
    }

    async function buildSnapshotRequest(data, baseRevision) {
      const rawText = JSON.stringify({ data, baseRevision });
      if (rawText.length > 32768 && typeof CompressionStream === 'function') {
        try {
          const compressed = await gzipBytes(rawText);
          return {
            body: compressed,
            headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
          };
        } catch (_) {
          // fall through to uncompressed
        }
      }
      return {
        body: rawText,
        headers: { 'Content-Type': 'application/json' },
      };
    }

    async function postSnapshotToServer(data, baseRevision, timeoutMs = 20000) {
      const reqPayload = await buildSnapshotRequest(mapDepartmentNames(data, storageKey), baseRevision);
      return fetchJson(
        REMOTE_ENDPOINT,
        {
          method: 'POST',
          headers: reqPayload.headers,
          body: reqPayload.body,
        },
        timeoutMs
      );
    }

    async function postDeptToServer(deptName, deptData, baseDeptRevision, timeoutMs = 20000) {
      deptData = mapDepartmentNames(deptData, storageKey);
      const body = {
        arch: deptData.arch || [],
        plans: deptData.plans || [],
        deptOrg: deptData.deptOrg || {},
        baseDeptRevision: baseDeptRevision != null ? baseDeptRevision : undefined,
      };
      const rawText = JSON.stringify(body);
      let reqBody = rawText;
      let reqHeaders = { 'Content-Type': 'application/json' };
      if (rawText.length > 32768 && typeof CompressionStream === 'function') {
        try {
          const compressed = await gzipBytes(rawText);
          reqBody = compressed;
          reqHeaders = { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' };
        } catch (_) {}
      }
      return fetchJson(
        `${REMOTE_DEPT_ENDPOINT}/${encodeURIComponent(storageKey(deptName))}`,
        { method: 'POST', headers: reqHeaders, body: reqBody },
        timeoutMs
      );
    }

    app.save = async function patchedSave(options = {}) {
      if (!initialSyncDone && !options.manual && !options.force && !options.fromImport) return false;
      if (!isCurrentUserAdmin()) {
        const msg = '文件专项仅管理员可操作，部门账号只读查看';
        setSyncStatus('');
        setLastSaveError(msg);
        scheduleReadonlyState(app);
        if (!options.silentErrorToast && (options.manual || options.force || options.fromImport)) toast(msg, 'error');
        return false;
      }
      if (saveInFlight) {
        if (!options.manual && !options.force) return false;
        const waitStart = Date.now();
        const maxWaitMs = options.fromImport ? 45000 : 18000;
        while (saveInFlight && Date.now() - waitStart < maxWaitMs) {
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        if (saveInFlight) return false;
      }
      saveInFlight = true;
      setLastSaveError('');
      try {
        await originalSave();
        setSyncStatus('同步中...');
        const saveTimeoutMs = Number(options.timeoutMs || 20000);

        let saveResult = null;

        const userDept = getCurrentUserDept();
        const adminActiveDept = isCurrentUserAdmin() && app.currentViewType === 'dept' && app.currentDept && !options.fromImport && !options.force;
        const userActiveDept = !isCurrentUserAdmin() && userDept;
        const saveDeptName = adminActiveDept ? String(app.currentDept) : String(userDept || '');
        const usePerDept = Boolean((adminActiveDept || userActiveDept) && saveDeptName);

        if (usePerDept) {
          const activeDept = app.currentDept ? String(app.currentDept) : saveDeptName;
          if (activeDept && !canEditDept(activeDept)) {
            backupUnsynced(app);
            const msg = '文件专项仅管理员可操作，部门账号只读查看';
            setSyncStatus('');
            setLastSaveError(msg);
            if (!options.silentErrorToast) toast(msg, 'error');
            try {
              await syncFromServerLatest(app, originalSave, '已恢复服务器上的部门数据', 15000, activeDept);
            } catch (_) {}
            return false;
          }
          // Legacy branch retained for older runtime compatibility; current policy blocks non-admin saves above.
          const deptData = snapshotDept(app, saveDeptName);
          const baseDeptRev = deptRevisions[saveDeptName] != null ? deptRevisions[saveDeptName] : undefined;
          saveResult = await postDeptToServer(saveDeptName, deptData, baseDeptRev, saveTimeoutMs);

          if (saveResult && saveResult.status === 409) {
            if (localDirty) backupUnsynced(app);
            try {
              const deptResult = await fetchDeptData(saveDeptName, 15000);
              if (deptResult.ok && deptResult.data) {
                applyDeptSnapshot(app, saveDeptName, deptResult.data, false);
              }
            } catch (_) {}
            setSyncStatus('');
            const msg = '发现新版本，页面已刷新，请再次点击保存到服务器';
            setLastSaveError(msg);
            if (!options.silentErrorToast) toast(msg, 'error');
            return false;
          }

          if (!saveResult || !saveResult.ok) {
            let message = saveResult?.data?.error || '专项看板同步到服务器失败';
            if (saveResult?.status === 401 || saveResult?.status === 403) message = '登录状态已失效，请重新登录后再保存';
            setSyncStatus('同步失败');
            setLastSaveError(message);
            if (!options.silentErrorToast) toast(message, 'error');
            return false;
          }

          deptRevisions[saveDeptName] = Number(saveResult.data?.deptRevision || (deptRevisions[saveDeptName] || 0) + 1);
          lastKnownRevision = Number(saveResult.data?.revision || lastKnownRevision + 1);
          lastSyncAt = String(saveResult.data?.updatedAt || new Date().toISOString());
        } else {
          // Admin (or fallback): POST full snapshot
          if (isCurrentUserAdmin()) {
            await ensureAllDeptDataLoaded(saveTimeoutMs);
          }
          const dataToSave = snapshot(app);
          saveResult = await postSnapshotToServer(dataToSave, lastKnownRevision, saveTimeoutMs);

          if (saveResult && saveResult.status === 409) {
            if (localDirty) backupUnsynced(app);
            try {
              const metaOnConflict = await fetchJson(REMOTE_META_ENDPOINT, { method: 'GET' }, 8000);
              if (metaOnConflict.ok) {
                const rev = Number(metaOnConflict.data?.revision);
                if (Number.isFinite(rev) && rev > lastKnownRevision) {
                  lastKnownRevision = rev;
                  lastSyncAt = String(metaOnConflict.data?.updatedAt || '');
                }
              }
            } catch (_) {}
            const latestResult = await fetchJson(REMOTE_ENDPOINT, { method: 'GET' }, REMOTE_FULL_FETCH_TIMEOUT_MS);
            if (latestResult.ok && latestResult.data) {
              applyRemoteSnapshot(app, latestResult.data, '检测到他人更新，已自动刷新为最新版本');
              await persistLocal(app, originalSave);
            }
            setSyncStatus('');
            const msg = saveResult.data?.blockedEmptyOverwrite
              ? '已阻止空白数据覆盖服务器版本，页面已回滚到最新数据'
              : '发现新版本，页面已刷新，请再次点击保存到服务器';
            setLastSaveError(msg);
            if (!options.silentErrorToast) toast(msg, 'error');
            return false;
          }

          if (!saveResult.ok) {
            let message = saveResult.data?.error || '专项看板同步到服务器失败';
            if (saveResult.status === 401 || saveResult.status === 403) message = '登录状态已失效，请重新登录后再保存';
            else if (saveResult.status === 404) message = '服务器未识别该接口，请确认已部署最新版 server.js 并重启服务';
            else if (saveResult.status === 413) message = '导入数据体积过大，服务器拒绝保存，请联系管理员调大限制';
            setSyncStatus('同步失败');
            setLastSaveError(message);
            if (!options.silentErrorToast) toast(message, 'error');
            return false;
          }

          lastKnownRevision = Number(saveResult.data?.revision || (lastKnownRevision + 1));
          lastSyncAt = String(saveResult.data?.updatedAt || new Date().toISOString());
        }

        setSyncStatus('');
        setLastSaveError('');
        updateBaseline(app);
        renderSyncMeta();

        if (options.manual) {
          toast('已保存到服务器');
        }
        return true;
      } catch (err) {
        // 保存请求超时或网络错误时，服务端可能已处理并推进了 revision；
        // 用轻量 meta 接口刷新 lastKnownRevision，避免下次保存因版本不匹配持续 409
        try {
          const metaOnError = await fetchJson(REMOTE_META_ENDPOINT, { method: 'GET' }, 5000);
          if (metaOnError.ok) {
            const rev = Number(metaOnError.data?.revision);
            if (Number.isFinite(rev) && rev > lastKnownRevision) {
              lastKnownRevision = rev;
              lastSyncAt = String(metaOnError.data?.updatedAt || '');
            }
          }
        } catch (_) {}
        setSyncStatus('同步失败');
        setLastSaveError((err && err.message) || '专项看板同步失败，请检查网络或登录状态');
        if (!options.silentErrorToast) {
          toast((err && err.message) || '专项看板同步失败，请检查网络或登录状态', 'error');
        }
        return false;
      } finally {
        saveInFlight = false;
      }
    };

    try {
      // Single request: get everything in one round trip (saves ~364ms vs meta→dept two-step)
      setSyncStatus('加载数据...');
      const fullResult = await fetchJson(REMOTE_ENDPOINT, { method: 'GET' }, INITIAL_SYNC_FETCH_TIMEOUT_MS);
      if (!fullResult.ok) {
        if (fullResult.status === 401 || fullResult.status === 403) {
          setSyncStatus('未登录，无法同步');
          setLastSaveError('登录状态已失效，请重新登录');
          redirectToLogin();
        } else {
          setSyncStatus('服务器同步失败');
          setLastSaveError(fullResult.data?.error || '无法读取服务器数据');
        }
        updateBaseline(app);
      } else {
        const remoteRevision = Number(fullResult.data?.revision || 0);
        if (!Number.isFinite(remoteRevision) || remoteRevision <= 0) {
          lastKnownRevision = 0;
          lastSyncAt = String(fullResult.data?.updatedAt || '');
          setSyncStatus('服务器暂无数据');
          updateBaseline(app);
          await persistLocal(app, originalSave);
        } else {
          const applied = applyRemoteSnapshot(app, fullResult.data);
          if (applied) {
            await persistLocal(app, originalSave);
            const userDept = getCurrentUserDept();
            const entry = new URLSearchParams(location.search);
            const requestedView = entry.get('view');
            const requestedDept = entry.get('dept');
            const opened = requestedView && window.boardLocation.openRequested(requestedView, requestedDept);
            if (!opened && !canViewAllDepts() && userDept && typeof app.selectDept === 'function') {
              app.selectDept(userDept);
            }
          } else {
            setSyncStatus('服务器数据格式异常');
            setLastSaveError('服务器返回的数据格式异常，未加载');
            updateBaseline(app);
          }
        }
      }
    } catch (err) {
      setSyncStatus('服务器同步失败');
      setLastSaveError((err && err.message) || '无法读取服务器数据');
      updateBaseline(app);
    } finally {
      markInitialSyncDone();
      // Silently migrate any legacy base64 PDFs to server file storage
      if (typeof app.migrateBase64Pdfs === 'function') {
        setTimeout(() => app.migrateBase64Pdfs().catch(() => {}), 2000);
      }
      scheduleReadonlyState(app);
    }

    window.addEventListener('beforeunload', () => {
      if (!initialSyncDone || !localDirty || saveInFlight || isImporting()) return;
      const depts = Array.isArray(app.data?.depts) ? app.data.depts : [];
      if (isCurrentUserAdmin() && depts.some((deptName) => !loadedDeptNames.has(String(deptName)))) return;
      try {
        const payload = JSON.stringify({ data: snapshot(app), baseRevision: lastKnownRevision });
        if (navigator.sendBeacon) {
          const blob = new Blob([payload], { type: 'application/json' });
          navigator.sendBeacon(REMOTE_ENDPOINT, blob);
          return;
        }
        fetch(REMOTE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          credentials: 'include',
          keepalive: true,
        }).catch(() => {});
      } catch (_) {
        // ignore flush errors on close
      }
    });

    startRealtimeStream(app, originalSave);
    startPolling(app, originalSave);
  }

  function waitForApp() {
    if (window.app && typeof window.app.save === 'function') {
      const initPromise = window.__specialAppInitPromise;
      if (initPromise && typeof initPromise.then === 'function') {
        initPromise
          .catch(() => {})
          .then(() => {
            bootstrapBridge(window.app);
          });
        return;
      }
      bootstrapBridge(window.app);
      return;
    }
    setTimeout(waitForApp, 120);
  }

  async function startBridge() {
    await clearLegacyClientCachesForBoard();
    syncPageVersion();
    const sessionReady = await ensureSessionReady();
    if (!sessionReady) return;
    waitForApp();
  }

  startBridge();
})();
