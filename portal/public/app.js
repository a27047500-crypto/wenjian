const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// The portal is laid out at a reference size and scaled to the window, so it keeps the same
// proportions on any monitor size, aspect ratio or browser zoom. The tighter of width and height
// decides, so very wide screens get more columns instead of oversized text. Small windows keep the
// plain responsive layout. Embedded systems are scaled back to their native size (see .embedded-frame).
const PORTAL_REFERENCE = { width: 1536, height: 864, minScale: 0.85, maxScale: 2, responsiveBelow: 1000 };

function syncPortalScale() {
  const portal = $('#portal-root');
  if (!portal) return;
  const viewportWidth = Math.max(1, window.PlatformViewport?.width || window.innerWidth || document.documentElement.clientWidth);
  const viewportHeight = Math.max(1, window.PlatformViewport?.height || window.innerHeight || document.documentElement.clientHeight);
  const { width, height, minScale, maxScale, responsiveBelow } = PORTAL_REFERENCE;
  const fit = Math.min(viewportWidth / width, viewportHeight / height);
  const scale = viewportWidth < responsiveBelow ? 1 : Math.round(Math.min(maxScale, Math.max(minScale, fit)) * 1000) / 1000;
  portal.style.setProperty('--portal-scale', String(scale));
  portal.style.setProperty('--portal-layout-width', `${(window.PlatformViewport?.canvasWidth || viewportWidth) / scale}px`);
  portal.style.setProperty('--portal-layout-height', `${(window.PlatformViewport?.canvasHeight || viewportHeight) / scale}px`);
}

let portalWorkspaceTransitionFrame = 0;

function stabilizePortalWorkspaceLayout(portal) {
  if (!portal) return;
  portal.classList.add('workspace-switching');
  if (portalWorkspaceTransitionFrame) cancelAnimationFrame(portalWorkspaceTransitionFrame);
  portalWorkspaceTransitionFrame = requestAnimationFrame(() => {
    portalWorkspaceTransitionFrame = requestAnimationFrame(() => {
      portal.classList.remove('workspace-switching');
      portalWorkspaceTransitionFrame = 0;
    });
  });
}

const portalState = {
  apps: [],
  appByKey: new Map(),
  tasks: [],
  health: [],
  notifications: [],
  notificationSources: [],
  notificationLoadState: 'loading',
  activities: [],
  activitySources: [],
  activityLoadState: 'loading',
  taskSources: [],
  taskReminders: [],
  taskUpdatedAt: null,
  me: null,
  taskView: 'open',
  sideView: 'dashboard',
  workspaces: new Map(),
  workspaceOrder: [],
  activeWorkspaceKey: 'home',
  lastWorkspaceKey: null,
  sidebarPreference: false
};

const YSP_RELEASE_CHECK_INTERVAL_MS = 30000;
const YSP_RELEASE_CHECK_TIMEOUT_MS = 2500;
const yspReleaseState = {
  manifest: null,
  checkedAt: 0,
  inFlight: null
};
let yspRefreshSequence = 0;
let workspaceNavigationSequence = 0;

const workspaceIcons = {
  dcc: 'i-file',
  qsa: 'i-users',
  ysp: 'i-flag',
  ccc: 'i-shield',
  qms: 'i-monitor',
  cal: 'i-meeting',
  legal: 'i-book',
  admin: 'i-settings'
};

const healthMetricProfiles = {
  dcc: [
    { key: 'total', label: '可见文件', unit: '份' },
    { key: 'completed', label: '已发行', unit: '份' },
    { key: 'pending', label: '流程处理中', unit: '份' },
    { key: 'risk', label: '超期流程', unit: '份' }
  ],
  qsa: [
    { key: 'total', label: '审核计划', unit: '项' },
    { key: 'completed', label: '已完成审核', unit: '项' },
    { key: 'pending', label: '执行中', unit: '项' },
    { key: 'risk', label: '逾期整改', unit: '项' }
  ],
  ysp: [
    { key: 'total', label: '迎审任务', unit: '项' },
    { key: 'completed', label: '已闭环任务', unit: '项' },
    { key: 'pending', label: '待完成任务', unit: '项' },
    { key: 'risk', label: '逾期问题', unit: '项' }
  ],
  ccc: [
    { key: 'total', label: '认证项目', unit: '项' },
    { key: 'completed', label: '已完成项目', unit: '项' },
    { key: 'pending', label: '在办项目', unit: '项' },
    { key: 'risk', label: '到期风险', unit: '项' }
  ],
  qms: [
    { key: 'total', label: '不符合项', unit: '项' },
    { key: 'completed', label: '已关闭案件', unit: '项' },
    { key: 'pending', label: '未关闭案件', unit: '项' },
    { key: 'risk', label: '已逾期案件', unit: '项' }
  ],
  cal: [
    { key: 'total', label: '设备台账', unit: '台' },
    { key: 'completed', label: '已完成校准', unit: '台' },
    { key: 'pending', label: '待校准设备', unit: '台' },
    { key: 'risk', label: '临期或超期', unit: '台' }
  ],
  legal: [
    { key: 'total', label: '法规台账', unit: '项' },
    { key: 'completed', label: '已完成核验', unit: '项' },
    { key: 'pending', label: '待判定或核验', unit: '项' },
    { key: 'risk', label: '未关闭问题', unit: '项' }
  ]
};
const defaultHealthMetrics = [
  { key: 'total', label: '业务对象', unit: '项' },
  { key: 'completed', label: '已完成', unit: '项' },
  { key: 'pending', label: '进行中', unit: '项' },
  { key: 'risk', label: '业务风险', unit: '项' }
];
const healthVisualIcons = {
  dcc: 'i-file',
  qsa: 'i-users',
  ysp: 'i-flag',
  ccc: 'i-shield',
  qms: 'i-monitor',
  cal: 'i-meeting',
  legal: 'i-book'
};

const actionTargets = {
  tasks: { type: 'local', target: '#work-panel' }
};

function icon(id) {
  return `<span class="icon"><svg aria-hidden="true"><use href="#${id}"></use></svg></span>`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/gu, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
}

function portalApiPath(path) {
  return window.location.pathname.startsWith('/portal/') && path.startsWith('/portal-api/')
    ? path.replace('/portal-api/', '/portal/api/')
    : path;
}

let sessionGeneration = 0;
const confirmedReads = new Set();

async function request(path, options) {
  const generation = sessionGeneration;
  const response = await fetch(portalApiPath(path), { cache: 'no-store', ...options });
  if (!response.ok) {
    let payload = null;
    try { payload = await response.json(); } catch {}
    if (generation !== sessionGeneration) throw new DOMException('登录状态已变更', 'AbortError');
    if (response.status === 401 && !path.endsWith('/auth/login')) showAuth();
    throw new Error(payload?.error || `接口请求失败（${response.status}）`);
  }
  const payload = await response.json();
  if (generation !== sessionGeneration) throw new DOMException('登录状态已变更', 'AbortError');
  return payload;
}

function clearAccountState() {
  window.FileWorkspaceEntry?.cancel();
  for (const {frame} of portalState.workspaces.values()) frame.remove();
  portalState.workspaces.clear();
  portalState.workspaceOrder = [];
  portalState.lastWorkspaceKey = null;
  showPortalHome();
  confirmedReads.clear();
  notificationFetch++;
  activityFetch++;
  portalState.notifications = [];
  portalState.notificationSources = [];
  portalState.notificationLoadState = 'loading';
  portalState.activities = [];
  portalState.activitySources = [];
  portalState.activityLoadState = 'loading';
  messageBoard.source = 'all';
  messageBoard.unreadOnly = false;
  messageBoard.selectedId = null;
  for (const id of ['mb-detail', 'mb-list', 'mb-sources', 'mb-unread']) document.getElementById(id).replaceChildren();
  window.PortalFileHeader?.closeNotifications();
  renderNotifications();
  renderFeed();
}

function showAuth(message = '') {
  if (portalState.me) {
    sessionGeneration++;
    portalState.me = null;
    clearAccountState();
  }
  $('#auth-overlay').hidden = false;
  $('#auth-error').textContent = message;
  window.setTimeout(() => $('#auth-username')?.focus(), 0);
}

function hideAuth() {
  $('#auth-overlay').hidden = true;
  $('#auth-error').textContent = '';
  $('#auth-password').value = '';
}

async function loadAuthenticatedModules() {
  await loadMe();
  const modules = [
    loadApps(),
    loadTasks().catch((error) => setModuleError($('#task-list'), error.message, loadTasks)),
    loadDashboard().catch((error) => setModuleError($('#health-list'), error.message, loadDashboard)),
    loadNotifications(),
    loadActivity()
  ];
  await Promise.all(modules);
}

const accountChangeKey = 'portal.account-change';
function broadcastAccountChange() {
  try { localStorage.setItem(accountChangeKey, String(Date.now())); } catch {}
}
function bindAuth() {
  window.addEventListener('storage', event => {
    if (event.key !== accountChangeKey) return;
    sessionGeneration++;
    portalState.me = null;
    clearAccountState();
    window.location.reload();
  });
  $('#auth-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    sessionGeneration++;
    const submit = $('#auth-submit');
    submit.disabled = true;
    $('#auth-error').textContent = '';
    try {
      await request('/portal-api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: $('#auth-username').value.trim(),
          password: $('#auth-password').value,
          remember: $('#auth-remember').checked
        })
      });
      broadcastAccountChange();
      clearAccountState();
      hideAuth();
      await loadAuthenticatedModules();
    } catch (error) {
      if (error.name !== 'AbortError') showAuth(error.message);
    } finally {
      submit.disabled = false;
    }
  });
  $('#user-logout').addEventListener('click', async () => {
    sessionGeneration++;
    portalState.me = null;
    clearAccountState();
    try { await request('/portal-api/auth/logout', { method: 'POST' }); broadcastAccountChange(); } catch {}
    window.location.reload();
  });
}

function setModuleError(root, message, retry) {
  if (!root) return;
  root.innerHTML = `<div class="module-state">${icon('i-monitor')}<strong>暂时无法加载</strong><span>${escapeHtml(message)}</span><button type="button" class="state-retry">重试</button></div>`;
  $('.state-retry', root)?.addEventListener('click', retry);
}

function showToast(message, tone = 'info') {
  const root = $('#toast-root');
  const toast = document.createElement('div');
  toast.className = `toast toast-${tone}`;
  toast.textContent = message;
  root.append(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 180);
  }, 2600);
}

function showDialog({ title, body, targetUrl = '', primaryLabel = '知道了', onPrimary, wide = false }) {
  const dialog = $('#portal-dialog');
  dialog.removeAttribute('data-ysp-update-pending');
  dialog.classList.toggle('is-wide', wide);
  $('#dialog-title').textContent = title;
  $('#dialog-body').innerHTML = body;
  const primary = $('#dialog-primary');
  primary.removeAttribute('data-ysp-update-action');
  primary.textContent = primaryLabel;
  primary.onclick = () => {
    if (onPrimary) onPrimary();
    dialog.close();
  };
  const copy = $('#dialog-copy');
  copy.hidden = !targetUrl;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      showToast('链接已复制', 'success');
    } catch {
      showToast('当前浏览器不允许复制，请手动选择链接', 'warning');
    }
  };
  dialog.showModal();
}

// 账号管理: a page of its own, like 消息 — each system's account entry and how it is linked to the Portal.
let adminBoardLoad = 0;

function showAdminConsole() {
  showPortalHome();
  portalState.sideView = 'admin';
  setNotificationOpen(false);
  $('#dashboard-home').hidden = true;
  $('#admin-board').hidden = false;
  showActiveSideView('admin');
  $('.content')?.scrollTo({ top: 0 });
  void renderAdminBoard();
}

async function renderAdminBoard() {
  const body = $('#ab-body');
  const meta = $('#ab-meta');
  const count = $('#ab-count');
  if (!body) return;
  const sequence = ++adminBoardLoad;
  body.innerHTML = '<div class="module-state module-state-compact"><strong>正在读取账号与接口状态…</strong></div>';
  try {
    const payload = await request('/portal-api/admin/status');
    if (sequence !== adminBoardLoad) return;
    const labels = { unconfigured: '待配置', unchecked: '待检测', ready: '已连接', unsupported: '源系统未提供', unavailable: '不可用' };
    const state = (configured, runtime) => {
      const status = configured ? (runtime?.status || 'unchecked') : 'unconfigured';
      return `<span class="ab-state is-${escapeHtml(status)}">${escapeHtml(labels[status] || '待检测')}</span>`;
    };
    const items = payload.items || [];
    const managed = items.filter((item) => item.accountManagement && item.accountUrl).length;
    const rows = items.map((item) => {
      const app = { code: item.code || appLabel(item.appKey).code, name: item.name || appLabel(item.appKey).name };
      const account = item.accountManagement && item.accountUrl
        ? `<button type="button" class="tt-action ab-account" data-admin-url="${escapeHtml(item.accountUrl)}" data-admin-label="${escapeHtml(app.name)}账号管理" data-admin-app="${escapeHtml(item.appKey)}">管理账号</button>`
        : '<span class="ab-muted">待接入</span>';
      const enter = item.homeUrl
        ? `<button type="button" class="ab-enter" data-admin-url="${escapeHtml(item.homeUrl)}" data-admin-label="进入${escapeHtml(app.name)}" data-admin-app="${escapeHtml(item.appKey)}">进入系统</button>`
        : '<span class="ab-muted">待配置</span>';
      return `<div class="ab-row" style="--tone:${appTones[item.appKey] || '#4a9ee8'}">
          <span class="ab-app"><span class="tt-icon">${icon(healthVisualIcons[item.appKey] || 'i-chart')}</span><span class="ab-name"><strong>${escapeHtml(app.name)}</strong><small>${escapeHtml(app.code || '')}</small></span></span>
          ${account}
          ${state(item.summary, item.summaryState)}${state(item.tasks, item.tasksState)}${state(item.notifications, item.notificationsState)}
          ${enter}
        </div>`;
    }).join('');
    const modeLabel = payload.mode === 'integrated' ? '集成模式' : payload.mode === 'local-integrated' ? '本机联调' : '本地安全验收';
    const identityLabel = payload.identitySource === 'trusted-proxy' ? '可信反向代理' : payload.identitySource === 'local-integration' ? '本机映射账号' : '本地合成账号';
    count.textContent = `${managed} / ${items.length} 个系统可管理账号`;
    meta.innerHTML = `<span>运行模式<b>${modeLabel}</b></span><span>身份来源<b>${identityLabel}</b></span>`;
    body.innerHTML = items.length
      ? `<div class="ab-head"><span>业务系统</span><span>账号权限</span><span>实时数据</span><span>待办事项</span><span>消息通知</span><span>系统入口</span></div><div class="ab-rows">${rows}</div>`
      : '<div class="module-state module-state-compact"><strong>暂无业务系统</strong></div>';
  } catch (error) {
    if (sequence !== adminBoardLoad) return;
    count.textContent = '';
    meta.innerHTML = '';
    setModuleError(body, error.message, () => void renderAdminBoard());
  }
}

function bindAdminBoard() {
  $('#ab-body')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-admin-url]');
    if (!button) return;
    openTarget(button.dataset.adminUrl, button.dataset.adminLabel || '打开业务系统', button.dataset.adminApp);
  });
}

function isTrustedEmbedTarget(target) {
  if (!['http:', 'https:'].includes(target.protocol)) return false;
  if (target.origin === window.location.origin) return true;
  const loopback = (hostname) => ['127.0.0.1', 'localhost'].includes(hostname);
  return loopback(window.location.hostname) && loopback(target.hostname);
}

function setSidebarCollapsed(collapsed, { persist = false, animate = persist } = {}) {
  const portalRoot = $('#portal-root');
  const sidebarToggle = $('#sidebar-toggle');
  if (!portalRoot || !sidebarToggle) return;
  portalRoot.toggleAttribute('data-user-rail-motion', animate);
  portalRoot.classList.toggle('sidebar-collapsed', collapsed);
  sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
  const embedded = portalRoot.classList.contains('app-embedded');
  const toggleLabel = embedded
    ? (collapsed ? '展开目录宽度' : '收起目录宽度')
    : (collapsed ? '展开导航' : '收起导航');
  sidebarToggle.setAttribute('aria-label', toggleLabel);
  sidebarToggle.title = toggleLabel;
  const navTrigger = $('#portal-nav-trigger');
  if (navTrigger && !portalRoot.classList.contains('app-embedded')) {
    navTrigger.setAttribute('aria-expanded', String(!collapsed));
    navTrigger.setAttribute('aria-label', collapsed ? '展开导航' : '收起导航');
    navTrigger.title = collapsed ? '展开导航' : '收起导航';
  }
  if (!persist) return;
  portalState.sidebarPreference = collapsed;
  try {
    window.localStorage.setItem('portal-sidebar-collapsed', collapsed ? '1' : '0');
  } catch {}
}

function setPortalNavigationOpen(open) {
  const portalRoot = $('#portal-root');
  const trigger = $('#portal-nav-trigger');
  const sidebar = $('#portal-sidebar');
  const backdrop = $('#portal-nav-backdrop');
  if (!portalRoot || !trigger || !sidebar || !backdrop) return;
  const embedded = portalRoot.classList.contains('app-embedded');
  const next = embedded && Boolean(open);
  portalRoot.classList.toggle('portal-nav-open', next);
  backdrop.hidden = !next;
  sidebar.inert = embedded && !next;
  sidebar.setAttribute('aria-hidden', String(embedded && !next));
  const expanded = embedded ? next : !portalRoot.classList.contains('sidebar-collapsed');
  trigger.setAttribute('aria-expanded', String(expanded));
  const triggerLabel = embedded
    ? (expanded ? '隐藏 Portal 目录' : '显示 Portal 目录')
    : (expanded ? '收起导航' : '展开导航');
  trigger.setAttribute('aria-label', triggerLabel);
  trigger.title = triggerLabel;
}

function renderWorkspaceTabs() {
  window.PortalFileHeader?.sync(portalState.workspaces, portalState.activeWorkspaceKey);
  const root = $('#workspace-tabs');
  if (!root) return;
  const homeActive = portalState.activeWorkspaceKey === 'home';
  const home = `<div class="workspace-tab${homeActive ? ' is-active' : ''}" data-workspace-tab="home">
    <button class="workspace-tab-main" type="button" data-workspace-activate="home" aria-selected="${homeActive}" title="首页">${icon('i-home')}<span class="workspace-tab-label">首页</span></button>
  </div>`;
  // Returning Home keeps the most recently used system within reach on a narrow tab strip.
  const recent = portalState.lastWorkspaceKey;
  const order = portalState.workspaces.has(recent)
    ? [recent, ...portalState.workspaceOrder.filter(key => key !== recent)]
    : portalState.workspaceOrder;
  const workspaces = order.map((key) => {
    const workspace = portalState.workspaces.get(key);
    if (!workspace) return '';
    const active = portalState.activeWorkspaceKey === key;
    const loading = workspace.status === '正在载入';
    return `<div class="workspace-tab${active ? ' is-active' : ''}${loading ? ' is-loading' : ''}" data-workspace-tab="${escapeHtml(key)}">
      <button class="workspace-tab-main" type="button" data-workspace-activate="${escapeHtml(key)}" aria-selected="${active}" title="${escapeHtml(workspace.title)}">${icon(workspace.icon)}<span class="workspace-tab-label">${escapeHtml(workspace.title)}</span></button>
      <button class="workspace-tab-close" type="button" data-workspace-close="${escapeHtml(key)}" aria-label="关闭${escapeHtml(workspace.title)}" title="关闭">×</button>
    </div>`;
  }).join('');
  root.innerHTML = home + workspaces;
  $$('[data-workspace-activate]', root).forEach((button) => button.addEventListener('click', () => {
    workspaceNavigationSequence += 1;
    activateWorkspace(button.dataset.workspaceActivate);
  }));
  $$('[data-workspace-close]', root).forEach((button) => button.addEventListener('click', () => {
    closeWorkspace(button.dataset.workspaceClose);
  }));
  // Only scroll the tab strip. Scrolling the active tab into view also panned
  // the outer document when the browser was zoomed and the workspace changed.
  const tab = root.querySelector('.workspace-tab.is-active');
  if (tab && root.clientWidth && root.scrollWidth > root.clientWidth) {
    const current = tab.getBoundingClientRect();
    const strip = root.getBoundingClientRect();
    const scale = strip.width / root.offsetWidth || 1;
    if (current.left < strip.left) root.scrollLeft += (current.left - strip.left) / scale;
    else if (current.right > strip.right) root.scrollLeft += (current.right - strip.right) / scale;
  }
}

function setWorkspaceStatus(key, status) {
  const workspace = portalState.workspaces.get(key);
  if (!workspace) return;
  workspace.status = status;
  if (portalState.activeWorkspaceKey === key) $('#embedded-status').textContent = status;
  renderWorkspaceTabs();
}

function getActiveEmbeddedFrame() {
  return portalState.workspaces.get(portalState.activeWorkspaceKey)?.frame || null;
}

function showPortalHome() {
  window.FileWorkspaceEntry?.cancel();
  workspaceNavigationSequence += 1;
  portalState.activeWorkspaceKey = 'home';
  const portalRoot = $('#portal-root');
  stabilizePortalWorkspaceLayout(portalRoot);
  portalRoot.classList.remove('app-embedded');
  setPortalNavigationOpen(false);
  syncPortalScale();
  $('.content').classList.remove('is-embedded');
  $('#embedded-header-nav').hidden = true;
  $('#embedded-workspace').hidden = true;
  $('#dashboard-home').hidden = false;
  $('#message-board').hidden = true;
  $('#admin-board').hidden = true;
  $$('[data-nav-app]').forEach((item) => item.classList.remove('active'));
  portalState.workspaces.forEach((workspace) => workspace.frame.classList.remove('is-active'));
  setSidebarCollapsed(portalState.sidebarPreference);
  $$('.shortcut').forEach((item) => item.classList.remove('is-open'));
  renderWorkspaceTabs();
}

function activateWorkspace(key) {
  if (key === 'home') {
    showPortalHome();
    setTaskView('open');
    setNotificationOpen(false);
    portalState.sideView = 'dashboard';
    showActiveSideView('dashboard');
    return;
  }
  const workspace = portalState.workspaces.get(key);
  if (!workspace) return;
  if (workspace.appKey === 'dcc' && portalState.activeWorkspaceKey === 'home' && window.FileWorkspaceEntry) {
    window.FileWorkspaceEntry.enter(workspace, () => displayWorkspace(workspace));
    return;
  }
  window.FileWorkspaceEntry?.cancel();
  displayWorkspace(workspace);
}

function displayWorkspace(workspace) {
  const key = workspace.key;
  portalState.activeWorkspaceKey = key;
  portalState.lastWorkspaceKey = key;
  const portalRoot = $('#portal-root');
  stabilizePortalWorkspaceLayout(portalRoot);
  portalRoot.classList.add('app-embedded');
  syncPortalScale();
  $('.content').classList.add('is-embedded');
  $('#embedded-header-nav').hidden = false;
  $('#dashboard-home').hidden = true;
  $('#message-board').hidden = true;
  $('#admin-board').hidden = true;
  $('#embedded-workspace').hidden = false;
  $('#embedded-title').textContent = workspace.title;
  const embeddedStatus = $('#embedded-status');
  embeddedStatus.textContent = workspace.status;
  if (workspace.appKey === 'ysp' && workspace.pendingRelease) {
    embeddedStatus.dataset.yspUpdatePending = workspace.pendingRelease.buildId;
  } else {
    embeddedStatus.removeAttribute('data-ysp-update-pending');
  }
  setSidebarCollapsed(true);
  setPortalNavigationOpen(false);
  setNotificationOpen(false);
  portalState.workspaces.forEach((item) => item.frame.classList.toggle('is-active', item.key === key));
  $$('.shortcut').forEach((item) => item.classList.toggle('is-open', item.dataset.app === workspace.appKey));
  $$('[data-side-view]').forEach((item) => item.classList.remove('active'));
  $$('[data-nav-app]').forEach((item) => item.classList.toggle('active', item.dataset.navApp === workspace.appKey));
  renderWorkspaceTabs();
  if (workspace.appKey === 'ysp' && workspace.pendingRelease) {
    window.setTimeout(() => promptYspWorkspaceUpdate(workspace), 0);
  }
}

function closeWorkspace(key) {
  const workspace = portalState.workspaces.get(key);
  if (!workspace) return;
  workspaceNavigationSequence += 1;
  if (workspace.frame.hasAttribute('data-file-entering')) window.FileWorkspaceEntry?.cancel();
  const closingIndex = portalState.workspaceOrder.indexOf(key);
  const wasActive = portalState.activeWorkspaceKey === key;
  workspace.frame.remove();
  portalState.workspaces.delete(key);
  portalState.workspaceOrder = portalState.workspaceOrder.filter((item) => item !== key);
  if (!wasActive) {
    renderWorkspaceTabs();
    return;
  }
  const nextKey = portalState.workspaceOrder[closingIndex - 1] || portalState.workspaceOrder[closingIndex] || 'home';
  activateWorkspace(nextKey);
}

function resolveWorkspaceKey(target, explicitAppKey = '') {
  if (explicitAppKey) return explicitAppKey;
  const app = portalState.apps.find((item) => {
    try {
      const home = new URL(item.homeUrl, window.location.href);
      const homeRoot = `/${home.pathname.split('/').filter(Boolean)[0] || ''}/`;
      return home.origin === target.origin && (target.pathname === home.pathname || target.pathname.startsWith(homeRoot));
    } catch {
      return false;
    }
  });
  if (app) return app.key;
  const pathKey = target.pathname.split('/').filter(Boolean)[0] || target.port || 'workspace';
  return pathKey.toLowerCase().replace(/[^a-z0-9_-]/gu, '') || 'workspace';
}

function yspReleaseApi() {
  return globalThis.PortalYspRelease || null;
}

async function readYspReleaseManifest({ force = false } = {}) {
  const api = yspReleaseApi();
  if (!api?.fetchManifest) return null;
  if (yspReleaseState.inFlight) return yspReleaseState.inFlight;
  const now = Date.now();
  if (!force && yspReleaseState.checkedAt && now - yspReleaseState.checkedAt < YSP_RELEASE_CHECK_INTERVAL_MS) {
    return yspReleaseState.manifest;
  }
  yspReleaseState.checkedAt = now;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), YSP_RELEASE_CHECK_TIMEOUT_MS);
  const request = api.fetchManifest(window.fetch.bind(window), { signal: controller.signal })
    .then((manifest) => {
      yspReleaseState.manifest = manifest;
      return manifest;
    })
    .catch(() => yspReleaseState.manifest)
    .finally(() => {
      window.clearTimeout(timeout);
      if (yspReleaseState.inFlight === request) yspReleaseState.inFlight = null;
    });
  yspReleaseState.inFlight = request;
  return request;
}

function getWorkspaceLiveUrl(workspace) {
  let currentUrl = workspace?.frame?.getAttribute('src') || workspace?.url || '';
  if (workspace?.appKey !== 'ysp') return currentUrl;
  try {
    const liveLocation = workspace.frame.contentWindow?.location;
    if (liveLocation?.href && liveLocation.href !== 'about:blank') currentUrl = liveLocation.href;
  } catch {
    // Local multi-port review can be cross-origin; the recorded URL remains safe.
  }
  return currentUrl;
}

function reloadYspWorkspace(workspace, manifest = yspReleaseState.manifest, requestedUrl = '') {
  const api = yspReleaseApi();
  if (!workspace || workspace.appKey !== 'ysp' || !api?.applyRefresh) return false;
  const nonce = `${Date.now().toString(36)}-${++yspRefreshSequence}`;
  const sourceUrl = requestedUrl || getWorkspaceLiveUrl(workspace);
  const nextUrl = api.applyRefresh(sourceUrl, manifest, nonce, window.location.href);
  if (!nextUrl) return false;
  const recordedUrl = api.applyBuild?.(requestedUrl || workspace.url || nextUrl, manifest, window.location.href);
  workspace.url = recordedUrl || workspace.url || nextUrl;
  workspace.pendingRelease = null;
  workspace.pendingTargetUrl = '';
  workspace.promptedBuildId = '';
  workspace.releaseBuildId = manifest?.buildId || api.getBuildId?.(nextUrl, window.location.href) || '';
  $('#embedded-status')?.removeAttribute('data-ysp-update-pending');
  setWorkspaceStatus(workspace.key, '正在载入');
  workspace.frame.src = nextUrl;
  return true;
}

function promptYspWorkspaceUpdate(workspace) {
  const manifest = workspace?.pendingRelease;
  const dialog = $('#portal-dialog');
  if (!manifest || portalState.activeWorkspaceKey !== workspace.key || dialog?.open) return;
  if (workspace.promptedBuildId === manifest.buildId) return;
  workspace.promptedBuildId = manifest.buildId;
  showDialog({
    title: '体系管理平台有新版本',
    body: '<p>当前页面不会自动刷新，以免丢失未保存内容。请先保存正在编辑的内容，再更新页面。</p>',
    primaryLabel: '我已保存，立即更新',
    onPrimary: () => {
      if (portalState.workspaces.get(workspace.key) !== workspace) return;
      if (!reloadYspWorkspace(workspace, manifest, workspace.pendingTargetUrl)) showToast('暂时无法更新，请稍后重试', 'warning');
    }
  });
  dialog.dataset.yspUpdatePending = manifest.buildId;
  $('#dialog-primary').dataset.yspUpdateAction = 'confirm';
}

function markYspWorkspaceUpdate(workspace, manifest, pendingTargetUrl = '') {
  if (!workspace || !manifest) return;
  if (workspace.pendingRelease?.buildId !== manifest.buildId) workspace.pendingTargetUrl = '';
  workspace.pendingRelease = manifest;
  if (pendingTargetUrl && workspace.pendingTargetUrl !== pendingTargetUrl) {
    workspace.pendingTargetUrl = pendingTargetUrl;
    workspace.promptedBuildId = '';
  }
  const status = $('#embedded-status');
  if (status && portalState.activeWorkspaceKey === workspace.key) {
    status.dataset.yspUpdatePending = manifest.buildId;
  }
  setWorkspaceStatus(workspace.key, '有更新，请先保存');
  promptYspWorkspaceUpdate(workspace);
}

async function checkYspWorkspaceRelease({ force = false } = {}) {
  const workspace = [...portalState.workspaces.values()].find((item) => item.appKey === 'ysp');
  if (!workspace?.frame?.getAttribute('src')) return;
  const manifest = await readYspReleaseManifest({ force });
  if (!manifest || portalState.workspaces.get(workspace.key) !== workspace) return;
  const api = yspReleaseApi();
  if (api?.needsUpdate?.(getWorkspaceLiveUrl(workspace), manifest, window.location.href)) {
    markYspWorkspaceUpdate(workspace, manifest);
    return;
  }
  workspace.pendingRelease = null;
  workspace.pendingTargetUrl = '';
  workspace.promptedBuildId = '';
  if (portalState.activeWorkspaceKey === workspace.key) {
    $('#embedded-status')?.removeAttribute('data-ysp-update-pending');
  }
  if (workspace.status === '有更新，请先保存') setWorkspaceStatus(workspace.key, '已载入');
}

async function showEmbeddedWorkspace(url, label, appKey = '', navigationSequence = workspaceNavigationSequence) {
  let target;
  try {
    target = new URL(url, window.location.href);
  } catch {
    showToast('该入口地址无效', 'warning');
    return;
  }
  if (!isTrustedEmbedTarget(target)) {
    showToast('该入口不允许在 Portal 内嵌打开', 'warning');
    return;
  }
  const workspaceKey = resolveWorkspaceKey(target, appKey);
  const app = portalState.appByKey.get(workspaceKey);
  const resolvedAppKey = app?.key || appKey || workspaceKey;
  const releaseApi = yspReleaseApi();
  let releaseManifest = null;
  if (resolvedAppKey === 'ysp') {
    releaseManifest = await readYspReleaseManifest({ force: !yspReleaseState.manifest });
    if (navigationSequence !== workspaceNavigationSequence) return;
    const versionedUrl = releaseApi?.applyBuild?.(target.href, releaseManifest, window.location.href);
    if (versionedUrl) target = new URL(versionedUrl);
  }
  const title = app?.name || String(label || '业务系统').replace(/^进入/u, '');
  let workspace = portalState.workspaces.get(workspaceKey);
  if (!workspace) {
    const frame = document.createElement('iframe');
    frame.className = 'embedded-frame';
    frame.dataset.workspaceKey = workspaceKey;
    frame.title = title;
    frame.allow = 'clipboard-read; clipboard-write';
    frame.addEventListener('load', () => {
      if (!frame.getAttribute('src')) return;
      const currentWorkspace = portalState.workspaces.get(workspaceKey);
      if (currentWorkspace?.previousFileDocument && frame.contentDocument !== currentWorkspace.previousFileDocument) {
        currentWorkspace.previousFileDocument = null;
      }
      setWorkspaceStatus(workspaceKey, currentWorkspace?.pendingRelease ? '有更新，请先保存' : '已载入');
    });
    $('#embedded-workspace').append(frame);
    workspace = {
      key: workspaceKey,
      appKey: resolvedAppKey,
      title,
      icon: workspaceIcons[resolvedAppKey] || 'i-monitor',
      url: '',
      status: '正在载入',
      releaseBuildId: '',
      pendingRelease: null,
      pendingTargetUrl: '',
      promptedBuildId: '',
      frame
    };
    portalState.workspaces.set(workspaceKey, workspace);
    portalState.workspaceOrder.push(workspaceKey);
  }
  workspace.title = title;
  workspace.frame.title = title;
  if (workspace.appKey !== 'dcc') activateWorkspace(workspaceKey);
  if (workspace.appKey === 'ysp' && workspace.frame.getAttribute('src') && releaseManifest
      && releaseApi?.needsUpdate?.(getWorkspaceLiveUrl(workspace), releaseManifest, window.location.href)) {
    markYspWorkspaceUpdate(workspace, releaseManifest, target.href);
    return;
  }
  if (workspace.url !== target.href || workspace.retryFileLoad) {
    if (workspace.appKey === 'dcc') workspace.previousFileDocument = workspace.frame.contentDocument;
    workspace.retryFileLoad = false;
    workspace.url = target.href;
    if (workspace.appKey === 'ysp') {
      workspace.releaseBuildId = releaseManifest?.buildId || releaseApi?.getBuildId?.(target.href, window.location.href) || '';
      workspace.pendingRelease = null;
      workspace.pendingTargetUrl = '';
      workspace.promptedBuildId = '';
    }
    setWorkspaceStatus(workspaceKey, '正在载入');
    workspace.frame.src = target.href;
  }
  if (workspace.appKey === 'dcc') activateWorkspace(workspaceKey);
}

function openTarget(url, label = '打开业务系统', appKey = '') {
  window.FileWorkspaceEntry?.cancel();
  const navigationSequence = ++workspaceNavigationSequence;
  if (!url) return showToast('该入口尚未配置', 'warning');
  if (url.startsWith('#/')) {
    if (url === '#/admin') {
      showAdminConsole();
      return;
    }
    showDialog({ title: label, body: '<p>该 Portal 内部管理页将在下一阶段接入配置与审计功能。</p>' });
    return;
  }
  void showEmbeddedWorkspace(url, label, appKey, navigationSequence);
}

function appLabel(key) {
  const app = portalState.appByKey.get(key);
  return app ? { name: app.name, code: app.code } : { name: key.toUpperCase(), code: key.toUpperCase() };
}

function bindApplicationNavigation() {
  $$('[data-app]').forEach((button) => {
    button.addEventListener('click', () => {
      const app = portalState.appByKey.get(button.dataset.app);
      if (app) openTarget(app.homeUrl, `进入${app.name}`, app.key);
    });
  });
  $$('[data-action-id]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = actionTargets[button.dataset.actionId];
      if (!action) return showToast('该动作尚未配置', 'warning');
      if (action.type === 'local') {
        $(action.target)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      openTarget(action.url, action.label);
    });
  });
}

function greetingForNow(date = new Date()) {
  const hour = date.getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 13) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

function avatarFace(choice, me) {
  if (typeof choice === 'string' && /^custom:[0-9a-f]{64}$/.test(choice)) {
    return `<img src="${portalApiPath('/portal-api/me/avatar/image')}?v=${choice.slice(7)}" alt="">`;
  }
  if (choice && Object.hasOwn(me.avatarChoices || {}, choice)) {
    return `<img src="./assets/task-avatars/${encodeURIComponent(choice)}.png" alt="">`;
  }
  const initial = Array.from(String(me.displayName || me.id || '').trim())[0] || '我';
  return escapeHtml(initial);
}

async function prepareAvatar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('请选择 JPG、PNG 或 WebP 图片');
  if (file.size > 10 * 1024 * 1024) throw new Error('图片超过 10 MB，请选择较小的图片');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
    return canvas.toDataURL('image/png');
  } catch {
    throw new Error('未能读取这张图片，请重新选择');
  } finally {
    bitmap?.close();
  }
}

function bindAvatarPicker() {
  const trigger = $('#hero-avatar');
  const picker = $('#avatar-picker');
  const choices = $('#avatar-choices');
  const errorText = $('#avatar-error');
  const preview = $('#avatar-preview');
  const fileInput = $('#avatar-file');
  const save = $('#avatar-save');
  const cancel = $('#avatar-cancel');
  let upload = null;
  let selection = 0;
  let saving = false;

  const nameForm = $('#profile-name-form');
  const nameInput = $('#profile-display-name');
  nameForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !portalState.me?.canRename) return;
    saving = true;
    const submit = nameForm.querySelector('button');
    submit.disabled = true;
    try {
      const me = portalState.me;
      const result = await request('/portal-api/me/display-name', { method: 'PUT',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: nameInput.value.trim() }) });
      if (me === portalState.me) {
        me.displayName = result.displayName;
        renderHeroHeader();
        picker.close();
        try { localStorage.setItem('file-profile-name-changed', String(Date.now())); } catch { /* Other tabs refresh on reload. */ }
      }
    } catch (error) {
      errorText.textContent = error.message;
      errorText.hidden = false;
    } finally { saving = false; submit.disabled = false; }
  });
  async function refreshName() {
    const me = portalState.me;
    if (!me?.canRename) return;
    try {
      const profile = await request('/portal-api/me');
      if (me === portalState.me && me.id === profile.id) {
        me.displayName = profile.displayName;
        renderHeroHeader();
      }
    } catch { /* The next sign-in refreshes the profile. */ }
  }
  window.addEventListener('storage', e => { if (e.key === 'file-profile-name-changed') void refreshName(); });
  function resetPreview() {
    upload = null;
    save.hidden = true;
    errorText.hidden = true;
    preview.innerHTML = avatarFace(portalState.me.avatar, portalState.me);
    for (const button of choices.children) {
      button.setAttribute('aria-pressed', String((button.dataset.avatar || null) === portalState.me.avatar));
    }
  }

  trigger.addEventListener('click', () => {
    const me = portalState.me;
    if (!me || picker.open) return;
    nameForm.hidden = !me.canRename;
    nameInput.value = me.displayName || me.id;
    choices.innerHTML = [['', '默认字头像'], ...Object.entries(me.avatarChoices || {})].map(([id, label]) =>
      `<button type="button" class="avatar-choice" data-avatar="${escapeHtml(id)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${avatarFace(id, me)}</button>`
    ).join('');
    resetPreview();
    trigger.setAttribute('aria-expanded', 'true');
    picker.showModal();
  });

  async function saveAvatar(value) {
    if (saving) return;
    const me = portalState.me;
    selection++;
    if (value === me.avatar) return picker.close();
    saving = true;
    picker.querySelectorAll('button').forEach(button => { button.disabled = true; });
    picker.setAttribute('aria-busy', 'true');
    errorText.hidden = true;
    try {
      const result = await request('/portal-api/me/avatar', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ avatar: value })
      });
      if (portalState.me === me) {
        me.avatar = result.avatar;
        renderHeroHeader();
      }
      picker.close();
    } catch {
      errorText.textContent = '头像保存失败，请重试';
      errorText.hidden = false;
    } finally {
      saving = false;
      picker.querySelectorAll('button').forEach(button => { button.disabled = false; });
      picker.removeAttribute('aria-busy');
    }
  }

  choices.addEventListener('click', event => {
    const button = event.target.closest('[data-avatar]');
    if (button) void saveAvatar(button.dataset.avatar || null);
  });
  $('#avatar-upload').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file || saving) return;
    const current = ++selection;
    fileInput.value = '';
    resetPreview();
    try {
      const data = await prepareAvatar(file);
      if (!picker.open || selection !== current) return;
      upload = data;
      const image = new Image();
      image.alt = '';
      image.src = data;
      preview.replaceChildren(image);
      for (const button of choices.children) button.setAttribute('aria-pressed', 'false');
      save.hidden = false;
      save.focus();
    } catch (error) {
      if (!picker.open || selection !== current) return;
      errorText.textContent = error.message;
      errorText.hidden = false;
    }
  });
  save.addEventListener('click', () => { if (upload) void saveAvatar(upload); });
  cancel.addEventListener('click', () => picker.close());
  picker.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  picker.addEventListener('click', event => {
    if (event.target !== picker || saving) return;
    const box = picker.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) picker.close();
  });
  picker.addEventListener('close', () => {
    if (picker.open) return;
    selection++;
    upload = null;
    preview.replaceChildren();
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus({ preventScroll: true });
  });
}

function renderHeroHeader() {
  const now = new Date();
  const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][now.getDay()];
  const dateEl = $('#hero-date');
  if (dateEl) dateEl.textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · ${week}`;
  const greet = $('#hero-greet');
  if (greet) greet.textContent = greetingForNow(now);
  const name = $('#hero-name');
  if (name && portalState.me) name.textContent = portalState.me.displayName || portalState.me.id || '欢迎回来';
  const avatar = $('#hero-avatar');
  if (avatar && portalState.me) {
    avatar.innerHTML = avatarFace(portalState.me.avatar, portalState.me);
    avatar.disabled = !portalState.me.avatarChoices;
  }
}

function renderMe() {
  if (!portalState.me) return;
  $('#side-account-admin').hidden = !(portalState.me.roles || []).includes('portal_admin');
  renderHeroHeader();
  if (portalState.health.length) renderHealth();
  if (portalState.tasks.length) renderTasks();
}

function animateCount(el, value) {
  if (value == null) { el.textContent = '—'; return; }
  const from = Number(el.dataset.value);
  el.dataset.value = String(value);
  if (Number.isFinite(from) && from === value) { el.textContent = String(value); return; }
  const start = Number.isFinite(from) ? from : 0;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduce || start === value) { el.textContent = String(value); return; }
  const began = performance.now();
  const duration = 650;
  const step = (now) => {
    const t = Math.min(1, (now - began) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = String(Math.round(start + (value - start) * eased));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const appTones = {
  dcc: '#4a9ee8', qsa: '#34b89a', ysp: '#f59d4c', ccc: '#9a7ef0',
  qms: '#ef6f8e', cal: '#5cbf6e', legal: '#6f86f2', admin: '#9aa3b2'
};

// Three filter cards (reference "storage cards"): all / overdue / due today.
const focusKinds = [
  { key: null, label: '全部待办', icon: 'i-monitor' },
  { key: 'overdue', label: '已逾期', icon: 'i-flag' },
  { key: 'dueToday', label: '今日到期', icon: 'i-meeting' }
];
const queueKinds = { overdue: '已逾期', dueToday: '今日到期', pendingApproval: '待审批', pendingVerification: '待验证' };
let taskFilter = null;

function taskCount(task, key) {
  const value = Number(task.attention?.[key]);
  return Number.isFinite(value) ? value : 0;
}

function taskRowsByApp() {
  const rows = new Map();
  portalState.taskSources.forEach(({ appKey, status }) => {
    const app = portalState.appByKey.get(appKey);
    rows.set(appKey, { appKey, title: app?.name || appKey, url: app?.homeUrl || '', attention: {}, items: 0, status });
  });
  portalState.tasks.forEach((task) => {
    const row = rows.get(task.appKey);
    if (!row || row.status !== 'ready') return;
    row.items += 1;
    for (const key of Object.keys(queueKinds)) {
      row.attention[key] = taskCount(row, key) + Number(taskCount(task, key) > 0);
    }
    const app = portalState.appByKey.get(task.appKey);
    row.url = row.items === 1 ? task.url : app?.homeUrl || '';
  });
  const order = [...portalState.appByKey.keys()];
  const rank = (key) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...rows.values()].sort((left, right) => rank(left.appKey) - rank(right.appKey));
}

const taskSourceNotes = { unavailable: '暂不可用', unsupported: '未提供待办', unconfigured: '未接入', 'summary-only': '仅提供汇总' };

// The system's own pending figures from its summary (e.g. 法律法规 待核验法规 12), shown in
// grey beside the name. They are system-wide numbers, so they never go into the personal
// count columns.
function systemFigures(appKey) {
  const health = portalState.health.find((item) => item.appKey === appKey);
  return (health?.businessMetrics || [])
    .filter((metric) => ['attention', 'danger'].includes(metric.tone) && Number(metric.value) > 0)
    .slice(0, 2)
    .map((metric) => `${metric.label} ${formatMetric(metric.value)}${metric.unit === '%' ? '%' : ''}`)
    .join(' · ');
}

function renderHeroSummary(rows) {
  const root = $('#overview-cards');
  if (!root) return;
  const ready = rows.filter((row) => row.status === 'ready');
  const total = ready.reduce((sum, row) => sum + row.items, 0);
  root.innerHTML = focusKinds.map((kind) => {
    const count = kind.key ? ready.reduce((sum, row) => sum + taskCount(row, kind.key), 0) : total;
    const value = ready.length ? count : null;
    const ratio = kind.key ? (total ? Math.min(100, Math.round((value || 0) / total * 100)) : 0) : 100;
    const selected = taskFilter === kind.key;
    return `<button class="focus-card${selected ? ' is-selected' : ''}" type="button" data-focus="${kind.key || ''}" aria-pressed="${selected}" title="已返回个人待办的系统：${ready.length} / ${rows.length}">
      <span class="focus-icon">${icon(kind.icon)}</span>
      <span class="focus-label">${kind.label}</span>
      <span class="focus-ring" style="--target:${ratio}"><b>${value == null ? '—' : value}</b></span>
    </button>`;
  }).join('');
  $$('[data-focus]', root).forEach((button) => button.addEventListener('click', () => {
    taskFilter = button.dataset.focus || null;
    if (portalState.taskView !== 'open') setTaskView('open');
    else renderTasks();
  }));
}

function setTaskView(view, { syncSidebar = false } = {}) {
  portalState.taskView = view;
  $$('[data-task-view]').forEach((item) => item.classList.toggle('active', item.dataset.taskView === view));
  if (syncSidebar) {
    portalState.sideView = 'dashboard';
    showActiveSideView('dashboard');
  }
  renderTasks();
}

function renderTasks() {
  const root = $('#task-list');
  if (!root) return;
  const rows = taskRowsByApp();
  renderHeroSummary(rows);
  const filterTag = $('#queue-filter');
  if (filterTag) {
    filterTag.hidden = !taskFilter || portalState.taskView === 'done';
    filterTag.innerHTML = taskFilter ? `${queueKinds[taskFilter]}<button type="button" aria-label="清除筛选">×</button>` : '';
    filterTag.querySelector('button')?.addEventListener('click', () => { taskFilter = null; renderTasks(); });
  }
  if (portalState.taskView === 'done') {
    root.innerHTML = `<div class="module-state module-state-compact">${icon('i-shield')}<strong>已办事项待接入</strong></div>`;
    renderFeed();
    return;
  }
  const tasks = rows
    .filter((task) => !taskFilter || taskCount(task, taskFilter) > 0)
    .sort((left, right) => taskUrgency(right) - taskUrgency(left) || right.items - left.items);
  if (activityPlatform && !tasks.some((task) => task.appKey === activityPlatform)) activityPlatform = null;
  if (!tasks.length) {
    root.innerHTML = `<div class="module-state module-state-compact">${icon('i-shield')}<strong>${taskFilter ? '没有符合条件的待办' : '当前没有待办'}</strong></div>`;
    renderFeed();
    return;
  }
  root.innerHTML = tasks.map((task) => {
    const app = appLabel(task.appKey);
    const note = taskSourceNotes[task.status];
    const figures = systemFigures(task.appKey);
    const cell = (key) => {
      if (note) return '<span class="tt-num">—</span>';
      const value = taskCount(task, key);
      return `<span class="tt-num${value ? ' is-on' : ''}">${value}</span>`;
    };
    return `<div class="tt-row${task.items ? '' : ' is-idle'}" data-app-key="${escapeHtml(task.appKey)}" style="--tone:${appTones[task.appKey] || '#4a9ee8'}">
      <span class="tt-app" title="${escapeHtml(task.title)}"><span class="tt-icon">${icon(healthVisualIcons[task.appKey] || 'i-chart')}</span><strong>${escapeHtml(app.name)}</strong>${note ? `<em class="tt-state">${note}</em>` : ''}${figures ? `<span class="tt-figs" title="${escapeHtml(figures)}">${escapeHtml(figures)}</span>` : ''}</span>
      ${note ? '<span class="tt-num">—</span>' : `<span class="tt-num tt-total${task.items ? ' is-on' : ''}">${task.items}</span>`}${cell('overdue')}${cell('dueToday')}${cell('pendingApproval')}${cell('pendingVerification')}
      <button class="tt-action task-row" type="button" data-url="${escapeHtml(task.url)}" data-label="进入${escapeHtml(app.name)}" data-app-key="${escapeHtml(task.appKey)}">${task.items ? '处理' : '进入'}</button>
    </div>`;
  }).join('');
  $$('.task-row', root).forEach((row) => row.addEventListener('click', (event) => {
    event.stopPropagation();
    openTarget(row.dataset.url, row.dataset.label, row.dataset.appKey);
  }));
  $$('.tt-row', root).forEach((row) => row.addEventListener('click', () => {
    activityPlatform = activityPlatform === row.dataset.appKey ? null : row.dataset.appKey;
    $('[data-side-tab="feed"]')?.click();
    renderFeed();
  }));
  renderFeed();
}

function formatMetric(value) {
  if (value == null) return '—';
  return Number(value).toLocaleString('zh-CN');
}

function healthNumbers(item) {
  const profile = healthMetricProfiles[item.appKey] || defaultHealthMetrics;
  const label = (key) => profile.find((entry) => entry.key === key) || defaultHealthMetrics.find((entry) => entry.key === key);
  const metric = (key) => {
    const raw = item.metrics?.[key];
    const value = Number(raw);
    return raw != null && Number.isFinite(value) ? value : null;
  };
  return { label, total: metric('total'), completed: metric('completed'), pending: metric('pending'), risk: metric('risk') };
}

function taskUrgency(task) {
  return taskCount(task, 'overdue') * 1000 + taskCount(task, 'dueToday') * 100 + taskCount(task, 'pendingApproval') + taskCount(task, 'pendingVerification');
}

// Left panel: one entry per system; clicking opens it.
function renderSideSystems() {
  const root = $('#side-systems-list');
  if (!root) return;
  const keys = portalState.health.map((item) => item.appKey);
  if ((portalState.me?.roles || []).includes('portal_admin') && portalState.appByKey.has('admin')) keys.push('admin');
  root.innerHTML = keys.map((key) => {
    const app = key === 'admin' ? portalState.appByKey.get('admin') : appLabel(key);
    const iconId = key === 'admin' ? 'i-settings' : (healthVisualIcons[key] || 'i-chart');
    return `<button class="sp-item" type="button" data-system="${escapeHtml(key)}" style="--tone:${appTones[key] || '#4a9ee8'}">
      <span class="sp-icon">${icon(iconId)}</span>
      <strong>${escapeHtml(app.name)}</strong>
      <span class="sp-go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></span>
    </button>`;
  }).join('');
  $$('[data-system]', root).forEach((button) => button.addEventListener('click', () => {
    const app = portalState.appByKey.get(button.dataset.system);
    if (app) openTarget(app.homeUrl, `进入${app.name}`, app.key);
  }));
}

// ---------- 平台分析: one chart per platform, built from its own key figures ----------
const chartSpecs = {
  dcc: { type: 'donut', total: { bk: 'visibleDocuments', gk: 'total', label: '可见文件', unit: '份' },
    parts: [{ bk: 'issuedDocuments', gk: 'completed', label: '已发行', tone: 'sky' }, { bk: 'processingDocuments', gk: 'pending', label: '流程处理中', tone: 'apricot' }],
    chips: [{ bk: 'pendingReview', label: '待我审核', tone: 'primary' }, { bk: 'approvedDocuments', label: '已批准待会签', tone: 'sky' }, { bk: 'countersigningDocuments', label: '会签中', tone: 'primary' }, { bk: 'returnedToMe', label: '退回给我', tone: 'danger' }] },
  qsa: { type: 'stack', total: { bk: 'auditPlans', gk: 'total', label: '审核计划', unit: '项' },
    parts: [{ bk: 'completedAudits', gk: 'completed', label: '已完成', tone: 'mint' }, { bk: 'activeAudits', gk: 'pending', label: '执行中', tone: 'sky' }, { bk: 'overdueAudits', gk: 'risk', label: '逾期', tone: 'strawberry' }],
    chips: [{ bk: 'pendingApproval', label: '待审批', tone: 'primary' }] },
  ysp: { type: 'ring', rate: { num: { bk: 'closedTasks', gk: 'completed' }, den: { bk: 'auditTasks', gk: 'total' }, label: '任务闭环率' },
    bars: [{ bk: 'openTasks', gk: 'pending', label: '待完成任务', tone: 'sky' }, { bk: 'overdueTasks', gk: 'risk', label: '逾期任务', tone: 'strawberry' }, { bk: 'pendingVerification', label: '待验证问题', tone: 'lavender' }] },
  ccc: { type: 'ring', rate: { bk: 'completionRate', num: { gk: 'completed' }, den: { bk: 'certificationProjects', gk: 'total' }, label: '项目完成率' },
    bars: [{ bk: 'activeProjects', gk: 'pending', label: '在办项目', tone: 'sky' }, { bk: 'pendingScope', label: '待范围判定', tone: 'lavender' }, { gk: 'risk', label: '到期风险', tone: 'strawberry' }] },
  qms: { type: 'ring', rate: { bk: 'closureRate', num: { gk: 'completed' }, den: { bk: 'nonconformities', gk: 'total' }, label: '案件闭环率' },
    bars: [{ bk: 'openCases', gk: 'pending', label: '未关闭案件', tone: 'apricot' }, { bk: 'overdueCases', gk: 'risk', label: '逾期未关闭', tone: 'strawberry' }, { bk: 'pendingVerification', label: '待验证任务', tone: 'lavender' }] },
  cal: { type: 'donut', total: { bk: 'equipment', gk: 'total', label: '设备台账', unit: '台' },
    parts: [{ bk: 'completedCalibration', gk: 'completed', label: '已完成校准', tone: 'mint' }, { bk: 'pendingCalibration', gk: 'pending', label: '待校准', tone: 'apricot' }, { bk: 'dueEquipment', gk: 'risk', label: '临期或超期', tone: 'strawberry' }],
    chips: [] },
  legal: { type: 'ring', rate: { bk: 'verificationRate', num: { gk: 'completed' }, den: { bk: 'regulations', gk: 'total' }, label: '核验完成率' },
    bars: [{ bk: 'pendingVerification', label: '待核验法规', tone: 'sky' }, { bk: 'pendingApplicability', label: '待适用判定', tone: 'lavender' }, { bk: 'activeIssues', gk: 'risk', label: '未关闭问题', tone: 'strawberry' }, { bk: 'changes', label: '法规变更', tone: 'mint' }] }
};
const chartColors = { sky: '#4a9ee8', mint: '#34b89a', apricot: '#f59d4c', strawberry: '#ef6f8e', lavender: '#9a7ef0', rest: '#e3e9f2' };

function chartValueReader(item) {
  const business = new Map((item.businessMetrics || []).map((metric) => [metric.key, metric]));
  const number = (raw) => { const value = Number(raw); return raw != null && raw !== '' && Number.isFinite(value) ? value : null; };
  return (entry) => {
    if (!entry) return null;
    if (entry.bk && business.has(entry.bk)) { const value = number(business.get(entry.bk).value); if (value != null) return value; }
    return entry.gk ? number(item.metrics?.[entry.gk]) : null;
  };
}

const shortNames = { dcc: '文件', qsa: '供应商', ysp: '体系', ccc: '认证', qms: '不符合', cal: '校准', legal: '法规' };
const focusMetric = {
  dcc: { bk: 'pendingReview', label: '待我审核' },
  qsa: { bk: 'overdueAudits', gk: 'risk', label: '逾期计划' },
  ysp: { bk: 'pendingVerification', label: '待验证问题' },
  ccc: { bk: 'pendingScope', label: '待范围判定' },
  qms: { bk: 'overdueCases', gk: 'risk', label: '逾期未关闭' },
  cal: { bk: 'dueEquipment', gk: 'risk', label: '临期或超期' },
  legal: { bk: 'pendingApplicability', label: '待适用判定' }
};

function platformRate(item) {
  const spec = chartSpecs[item.appKey];
  const read = chartValueReader(item);
  if (spec?.type === 'ring') {
    const direct = spec.rate.bk ? read({ bk: spec.rate.bk }) : null;
    if (direct != null) return direct;
    const num = read(spec.rate.num);
    const den = read(spec.rate.den);
    return num != null && den ? Math.round(num / den * 100) : null;
  }
  const total = read(spec?.total || { gk: 'total' });
  const done = read(spec?.parts?.[0] || { gk: 'completed' });
  return done != null && total ? Math.round(done / total * 100) : null;
}

const rateNames = { dcc: '文件发行率', qsa: '审核完成率', ysp: '任务闭环率', ccc: '项目完成率', qms: '案件闭环率', cal: '校准完成率', legal: '核验完成率' };

// 平台分析: one combo chart for all systems on a single 0–100% axis —
// completion rate as a smooth line with area, risk rate as bars, weighted average as a reference line.
function analysisEntry(spec, gk) {
  return [...(spec?.parts || []), ...(spec?.bars || [])].find((entry) => entry.gk === gk) || { gk };
}

function analysisRow(item) {
  const spec = chartSpecs[item.appKey];
  const read = chartValueReader(item);
  const rate = platformRate(item);
  if (rate == null) return null;
  const total = read(spec?.total || spec?.rate?.den || { gk: 'total' });
  const completed = read(spec?.rate?.num || analysisEntry(spec, 'completed')) ?? (total != null ? Math.round(total * rate / 100) : null);
  const risk = read(analysisEntry(spec, 'risk'));
  return {
    key: item.appKey,
    name: appLabel(item.appKey).name,
    unit: spec?.total?.unit || '项',
    rate: Math.max(0, Math.min(100, rate)),
    total, completed, risk,
    riskRate: risk != null && total ? Math.min(100, risk / total * 100) : null
  };
}

// Monotone cubic through the points (no overshoot above a real value).
function monotonePath(points) {
  const n = points.length;
  if (!n) return '';
  const r = (value) => Math.round(value * 10) / 10;
  if (n === 1) return `M${r(points[0][0])},${r(points[0][1])}`;
  const slope = [];
  for (let i = 0; i < n - 1; i += 1) slope.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  const tangent = [slope[0]];
  for (let i = 1; i < n - 1; i += 1) tangent.push(slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2);
  tangent.push(slope[n - 2]);
  for (let i = 0; i < n - 1; i += 1) {
    if (slope[i] === 0) { tangent[i] = 0; tangent[i + 1] = 0; continue; }
    const p = tangent[i] / slope[i];
    const q = tangent[i + 1] / slope[i];
    const s = p * p + q * q;
    if (s > 9) { const k = 3 / Math.sqrt(s); tangent[i] = k * p * slope[i]; tangent[i + 1] = k * q * slope[i]; }
  }
  let d = `M${r(points[0][0])},${r(points[0][1])}`;
  for (let i = 0; i < n - 1; i += 1) {
    const h = (points[i + 1][0] - points[i][0]) / 3;
    d += ` C${r(points[i][0] + h)},${r(points[i][1] + tangent[i] * h)} ${r(points[i + 1][0] - h)},${r(points[i + 1][1] - tangent[i + 1] * h)} ${r(points[i + 1][0])},${r(points[i + 1][1])}`;
  }
  return d;
}

let analysisObserver = null;

function renderAnalysis(root) {
  analysisObserver?.disconnect();
  const rows = portalState.health.map(analysisRow).filter(Boolean);
  if (!rows.length) {
    root.innerHTML = `<div class="module-state module-state-compact"><strong>平台数据待接入</strong></div>`;
    return;
  }
  const fmt = (value) => (value == null ? '—' : Number(value).toLocaleString('zh-CN'));
  const pct = (value) => (value == null ? '—' : `${value < 10 && value % 1 ? value.toFixed(1) : Math.round(value)}%`);
  const weighted = rows.filter((row) => row.total && row.completed != null);
  const average = weighted.length
    ? weighted.reduce((sum, row) => sum + row.completed, 0) / weighted.reduce((sum, row) => sum + row.total, 0) * 100
    : rows.reduce((sum, row) => sum + row.rate, 0) / rows.length;

  root.innerHTML = `<div class="an-chart"><div class="an-plotwrap">
      <svg class="an-svg" aria-hidden="true"></svg>
      <div class="an-hits" style="--n:${rows.length}">${rows.map((row, index) => `<button class="an-hit health-row" type="button" data-app-key="${escapeHtml(row.key)}" data-index="${index}" aria-label="${escapeHtml(`进入${row.name}，${row.key === 'dcc' ? '文件发行率' : '完成率'} ${row.rate}%，风险率 ${pct(row.riskRate)}`)}">
          <span class="an-x-name">${escapeHtml(row.name)}</span>
          <span class="an-x-total">${row.total == null ? '' : `${fmt(row.total)} ${escapeHtml(row.unit)}`}</span>
        </button>`).join('')}</div>
      <div class="an-tip" role="tooltip" hidden></div>
    </div></div>`;

  const wrap = $('.an-plotwrap', root);
  const svg = $('.an-svg', root);
  const tip = $('.an-tip', root);
  const geo = { points: [], plotTop: 0, plotBottom: 0 };

  const draw = () => {
    const width = wrap.clientWidth;
    if (!width) return;
    const left = 44;
    let right = 24;
    let slot = (width - left - right) / rows.length;
    if (slot / 2 + right < 74) { right = Math.max(24, 74 - slot / 2); slot = (width - left - right) / rows.length; }
    const plotTop = 24;
    const plotHeight = width < 760 ? 176 : 200;
    const plotBottom = plotTop + plotHeight;
    const y = (value) => plotBottom - value / 100 * plotHeight;
    const x = (index) => left + slot * (index + 0.5);
    const points = rows.map((row, index) => [x(index), y(row.rate)]);
    const line = monotonePath(points);
    const area = `${line} L${points[points.length - 1][0].toFixed(1)},${plotBottom} L${points[0][0].toFixed(1)},${plotBottom} Z`;
    const grid = [0, 25, 50, 75, 100].map((tick) => `<line class="an-grid${tick ? '' : ' is-base'}" x1="${left}" x2="${width - right}" y1="${y(tick)}" y2="${y(tick)}"/><text class="an-ytick" x="${left - 10}" y="${y(tick) + 4}">${tick}%</text>`).join('');
    const barWidth = Math.max(10, Math.min(16, slot * 0.14));
    const bars = rows.map((row, index) => {
      if (!row.riskRate) return '';
      const height = Math.max(2, row.riskRate / 100 * plotHeight);
      const bx = x(index) - barWidth / 2;
      const by = plotBottom - height;
      const radius = Math.min(3, height);
      return `<path class="an-bar" style="--i:${index}" d="M${bx},${plotBottom} V${by + radius} Q${bx},${by} ${bx + radius},${by} H${bx + barWidth - radius} Q${bx + barWidth},${by} ${bx + barWidth},${by + radius} V${plotBottom} Z"/>`;
    }).join('');
    const avgY = y(average);
    const lastX = points[points.length - 1][0];
    const labels = rows.map((row, index) => `<text class="an-val" style="--i:${index}" x="${points[index][0]}" y="${points[index][1] - 13}">${row.rate}%</text>`).join('');
    const dots = rows.map((row, index) => `<circle class="an-dot" data-index="${index}" style="--i:${index}" cx="${points[index][0]}" cy="${points[index][1]}" r="4.5"/>`).join('');
    svg.setAttribute('width', width);
    svg.setAttribute('height', plotBottom + 1);
    svg.setAttribute('viewBox', `0 0 ${width} ${plotBottom + 1}`);
    svg.innerHTML = `<defs><linearGradient id="an-area-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a9ee8" stop-opacity=".26"/><stop offset="1" stop-color="#4a9ee8" stop-opacity=".02"/></linearGradient></defs>
      ${grid}
      <line class="an-cross" x1="0" x2="0" y1="${plotTop - 6}" y2="${plotBottom}" visibility="hidden"/>
      <path class="an-area" d="${area}" fill="url(#an-area-fill)"/>
      <line class="an-avg" x1="${left}" x2="${lastX + 8}" y1="${avgY}" y2="${avgY}"/>
      <text class="an-avg-label" x="${lastX + 14}" y="${avgY + 4}">平均 ${Math.round(average)}%</text>
      ${bars}
      <path class="an-line" d="${line}" pathLength="1"/>
      ${dots}${labels}`;
    wrap.style.setProperty('--an-left', `${left}px`);
    wrap.style.setProperty('--an-right', `${right}px`);
    wrap.style.setProperty('--an-plot-bottom', `${plotBottom}px`);
    Object.assign(geo, { points, plotTop, plotBottom });
  };

  const show = (button) => {
    const index = Number(button.dataset.index);
    const row = rows[index];
    const point = geo.points[index];
    if (!point) return;
    const cross = $('.an-cross', svg);
    cross?.setAttribute('x1', point[0]);
    cross?.setAttribute('x2', point[0]);
    cross?.setAttribute('visibility', 'visible');
    $$('.an-dot', svg).forEach((dot) => dot.classList.toggle('is-active', Number(dot.dataset.index) === index));
    const item = (kind, label, value) => `<li><i class="${kind}"></i><span>${label}</span><b>${value}</b></li>`;
    tip.innerHTML = `<strong>${escapeHtml(row.name)}</strong><ul>
        ${item('lg-line', row.key === 'dcc' ? '文件发行率' : '完成率', `${row.rate}%`)}
        ${item('lg-bar', '风险率', pct(row.riskRate))}
        ${item('', row.key === 'dcc' ? '已发行' : '已完成', row.completed == null ? '—' : `${fmt(row.completed)} / ${fmt(row.total)} ${escapeHtml(row.unit)}`)}
        ${item('', '风险', row.risk == null ? '—' : `${fmt(row.risk)} ${escapeHtml(row.unit)}`)}
      </ul>`;
    tip.hidden = false;
    const flip = index >= rows.length - 2;
    tip.classList.toggle('is-left', flip);
    tip.style.left = `${point[0] + (flip ? -16 : 16)}px`;
    tip.style.top = `${Math.max(0, Math.min(point[1] - 24, geo.plotBottom - tip.offsetHeight))}px`;
  };
  const hide = () => {
    tip.hidden = true;
    $('.an-cross', svg)?.setAttribute('visibility', 'hidden');
    $$('.an-dot.is-active', svg).forEach((dot) => dot.classList.remove('is-active'));
  };
  $$('.an-hit', root).forEach((button) => {
    button.addEventListener('mouseenter', () => show(button));
    button.addEventListener('focus', () => show(button));
    button.addEventListener('mouseleave', hide);
    button.addEventListener('blur', hide);
  });

  draw();
  let lastWidth = wrap.clientWidth;
  analysisObserver = new ResizeObserver(() => {
    if (wrap.clientWidth === lastWidth) return;
    lastWidth = wrap.clientWidth;
    wrap.classList.add('is-static');
    hide();
    draw();
  });
  analysisObserver.observe(wrap);
}

// 业务系统 quick access
function renderQuick() {
  const root = $('#quick-list');
  if (!root) return;
  const keys = portalState.health.map((item) => item.appKey);
  const nav = $('#side-app-menu');
  if (nav) {
    const current = portalState.workspaces.get(portalState.activeWorkspaceKey)?.appKey;
    nav.innerHTML = keys.map((key) => `<button class="side-item side-app${key === current ? ' active' : ''}" type="button" data-nav-app="${escapeHtml(key)}" title="${escapeHtml(appLabel(key).name)}">${icon(healthVisualIcons[key] || 'i-chart')}<span class="side-label">${escapeHtml(appLabel(key).name)}</span></button>`).join('');
  }
  root.innerHTML = keys.map((key) => `<button class="quick-item health-row" type="button" data-app-key="${escapeHtml(key)}" style="--tone:${appTones[key] || '#4a9ee8'}" aria-label="进入${escapeHtml(appLabel(key).name)}">
      <span class="quick-icon"><span class="quick-glyph">${icon(healthVisualIcons[key] || 'i-chart')}</span></span>
      <span class="quick-name">${escapeHtml(appLabel(key).name)}</span>
    </button>`).join('');
}

// 动态: what the systems pushed recently. All systems by default; clicking a row in
// 我的待办 narrows it to that system, clicking the row again (or 全部) widens it back.
let activityPlatform = null;
let feedScope;
let feedLimit;

function activityKey() {
  return activityPlatform || null;
}

function activityNotice(key) {
  if (portalState.activityLoadState === 'error') return '动态读取失败，请重试';
  if (portalState.activityLoadState === 'loading') return '正在读取动态';
  const descriptions = { unavailable: '动态暂时无法读取', unsupported: '尚未提供动态', unconfigured: '动态接口尚未接入' };
  return Object.entries(descriptions).flatMap(([status, label]) => {
    const sources = portalState.activitySources.filter(source => source.status === status && (!key || source.appKey === key));
    return sources.length ? [(key ? '' : sources.map(source => appLabel(source.appKey).name).join('、')) + label] : [];
  }).join('。');
}

function activityTimeLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const minutes = Math.round((now - date) / 60000);
  if (minutes >= 0 && minutes < 1) return '刚刚';
  if (minutes >= 0 && minutes < 60) return `${minutes} 分钟前`;
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (date.toDateString() === now.toDateString()) return `今天 ${time}`;
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${time}`;
  return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}

function renderFeed() {
  const root = $('#system-timeline');
  if (!root) return;
  const key = activityKey();
  const app = key ? appLabel(key) : null;
  const title = $('#activity-title');
  if (title) title.textContent = app ? app.name : '全部系统';
  const iconEl = $('#activity-icon');
  if (iconEl) { iconEl.innerHTML = key ? icon(healthVisualIcons[key] || 'i-chart') : ''; iconEl.style.setProperty('--tone', appTones[key] || '#4a9ee8'); }
  const open = $('#activity-open');
  if (open) {
    open.hidden = !key;
    open.onclick = () => { const target = portalState.appByKey.get(key); if (target) openTarget(target.homeUrl, `进入${target.name}`, target.key); };
  }
  const all = $('#activity-all');
  if (all) {
    all.hidden = !key;
    all.onclick = () => { activityPlatform = null; renderFeed(); };
  }
  $$('#task-list .tt-row').forEach((row) => row.classList.toggle('is-selected', row.dataset.appKey === key));
  const events = portalState.activities
    .filter((item) => !key || item.appKey === key)
    .sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
  const pageSize = key ? 5 : 8;
  if (feedScope !== key) { feedScope = key; feedLimit = pageSize; }
  const timeline = events.slice(0, feedLimit).map((item, index) => `<button class="act-item${index === 0 ? ' is-latest' : ''}${item.read ? '' : ' unread'}" type="button" data-activity-id="${escapeHtml(item.id)}">
      <span class="act-dot" aria-hidden="true"></span>
      <span class="act-time">${escapeHtml(activityTimeLabel(item.time) || '最近')}${key ? '' : `<em class="act-app" style="--tone:${appTones[item.appKey] || '#4a9ee8'}">${escapeHtml(appLabel(item.appKey || '').name)}</em>`}</span>
      <strong>${escapeHtml(item.title)}</strong>
      ${item.body ? `<span class="act-body">${escapeHtml(item.body)}</span>` : ''}
    </button>`).join('');
  const notice = activityNotice(key);
  const more = events.length > feedLimit ? `<button type="button" class="activity-more" data-more-activity>查看更多动态（剩余 ${events.length - feedLimit} 条）</button>` : '';
  const retryable = portalState.activityLoadState === 'error' || portalState.activitySources.some(source => source.status === 'unavailable' && (!key || key === source.appKey));
  const status = notice ? `<p class="tl-empty" role="status">${escapeHtml(notice)}${retryable ? ' <button type="button" class="activity-more" data-retry-activity>重试</button>' : ''}</p>` : '';
  const feed = (timeline ? `<div class="act">${timeline}</div>` : '') + more + status
    || '<p class="tl-empty">暂无动态</p>';
  if (!key) {
    root.className = 'fd-block';
    root.innerHTML = feed;
  } else {
    // One system: its own figures (from its summary), the user's to-dos there and what it
    // pushed recently. Only what the system really returned is shown; empty parts are left out.
    const health = portalState.health.find((item) => item.appKey === key);
    const figures = (health?.businessMetrics || []).filter((metric) => metric.value != null);
    const todos = portalState.tasks.filter((task) => task.appKey === key && (!taskFilter || taskCount(task, taskFilter) > 0));
    const reminders = [...portalState.taskReminders.filter((item) => item.appKey === key), ...(health?.highlights || [])];
    const flags = (task) => Object.entries(queueKinds).filter(([flag]) => taskCount(task, flag) > 0).map(([flag, label]) => `<em class="fd-flag flag-${flag}">${label}</em>`).join('');
    const parts = [];
    if (figures.length) {
      parts.push(`<section class="fd-block"><h3 class="fd-head">关键数据</h3><div class="fd-figs">${figures.map((metric) => `<div class="fd-fig tone-${escapeHtml(metric.tone || 'neutral')}"><b>${formatMetric(metric.value)}${metric.unit === '%' ? '%' : ''}</b><span>${escapeHtml(metric.label)}</span></div>`).join('')}</div></section>`);
    }
    if (todos.length) {
      parts.push(`<section class="fd-block"><h3 class="fd-head">${queueKinds[taskFilter] || '待处理'}<em>${todos.length}</em></h3><div class="fd-todos">${todos.slice(0, 5).map((task) => `<button class="fd-todo" type="button" data-url="${escapeHtml(task.url || '')}" data-app-key="${escapeHtml(key)}"><strong>${escapeHtml(task.title)}</strong>${task.meta || flags(task) ? `<span>${flags(task)}${escapeHtml(task.meta || '')}</span>` : ''}</button>`).join('')}${todos.length > 5 ? `<button class="fd-todo fd-more" type="button" data-url="${escapeHtml(app.tasksUrl || app.homeUrl || '')}" data-app-key="${escapeHtml(key)}">在${escapeHtml(app.name)}查看全部 ${todos.length} 条</button>` : ''}</div></section>`);
    }
    if (reminders.length) {
      parts.push(`<section class="fd-block"><h3 class="fd-head">系统提醒</h3><div class="fd-todos">${reminders.map((item) => {
        const counts = Object.entries(queueKinds).filter(([flag]) => taskCount(item, flag) > 0)
          .map(([flag, label]) => `${label} ${taskCount(item, flag)}`).join(' · ');
        return `<button class="fd-todo" type="button" data-url="${escapeHtml(item.url || '')}" data-app-key="${escapeHtml(key)}"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(counts || item.meta || '')}</span></button>`;
      }).join('')}</div></section>`);
    }
    parts.push(`<section class="fd-block"><h3 class="fd-head">最近动态</h3>${feed}</section>`);
    root.className = 'fd';
    root.innerHTML = parts.join('') || '<p class="tl-empty">暂无动态</p>';
  }
  $('[data-more-activity]', root)?.addEventListener('click', () => {
    const firstNew = feedLimit;
    feedLimit += pageSize;
    renderFeed();
    $$('.act-item', root)[firstNew]?.focus({ preventScroll: true });
  });
  $('[data-retry-activity]', root)?.addEventListener('click', () => { void loadActivity(); });
  $$('.act-item', root).forEach((button) => button.addEventListener('click', () => {
    const item = events.find(event => event.id === button.dataset.activityId);
    if (!item) return;
    if (!portalState.notifications.some(message => message.id === item.id)) {
      openMessageTarget(item);
      return;
    }
    messageBoard.source = key || 'all';
    messageBoard.unreadOnly = false;
    messageBoard.selectedId = button.dataset.activityId;
    showMessageBoard();
    focusMessageDetail();
    void markNotificationsRead([button.dataset.activityId]);
  }));
  $$('.fd-todo', root).forEach((button) => button.addEventListener('click', () => {
    const appKey = button.dataset.appKey;
    const target = button.dataset.url || portalState.appByKey.get(appKey)?.homeUrl;
    if (target) openTarget(target, appLabel(appKey).name, appKey);
  }));
}

function renderHealth() {
  const root = $('#health-list');
  if (!root) return;
  renderQuick();
  renderAnalysis(root);
  $$('.health-row', document).forEach((row) => {
    if (row.dataset.bound) return;
    row.dataset.bound = '1';
    row.addEventListener('click', () => {
      const app = portalState.appByKey.get(row.dataset.appKey);
      if (app) openTarget(app.homeUrl, `进入${app.name}`, app.key);
    });
  });
}

// Right column tabs and header tools placement (home page shows search + bell in the page).
function bindHomeExtras() {
  $('#rail-logo')?.addEventListener('click', () => {
    if ($('#portal-root')?.classList.contains('sidebar-collapsed')) $('#sidebar-toggle')?.click();
  });
  $$('[data-side-tab]').forEach((tab) => tab.addEventListener('click', () => {
    $$('[data-side-tab]').forEach((item) => item.classList.toggle('active', item === tab));
    $$('[data-side-pane]').forEach((pane) => { pane.hidden = pane.dataset.sidePane !== tab.dataset.sideTab; });
  }));
  const search = $('.brandbar .top-search');
  const bell = $('#notification-button');
  const anchor = $('#user-logout');
  const place = () => {
    const embedded = $('.content')?.classList.contains('is-embedded');
    if (!search || !bell || !anchor) return;
    if (embedded) {
      if (search.parentElement !== anchor.parentElement) anchor.before(search);
      if (bell.parentElement !== anchor.parentElement) anchor.before(bell);
    } else {
      $('#dash-search-slot')?.append(search);
      $('#dash-bell-slot')?.append(bell);
    }
  };
  place();
  const content = $('.content');
  if (content) new MutationObserver(place).observe(content, { attributes: true, attributeFilter: ['class'] });
}

let calendarCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedCalendarDate = new Date();

function calendarDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function renderCalendar() {
  const today = new Date();
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const mondayIndex = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(year, month, 1 - mondayIndex);
  const dates = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return date;
  });
  const yearSelect = $('#calendar-year');
  const monthSelect = $('#calendar-month-select');
  if (!yearSelect.options.length) {
    const currentYear = new Date().getFullYear();
    yearSelect.innerHTML = Array.from({ length: 21 }, (_, index) => currentYear - 10 + index)
      .map((optionYear) => `<option value="${optionYear}">${optionYear}年</option>`).join('');
    monthSelect.innerHTML = Array.from({ length: 12 }, (_, index) => `<option value="${index}">${index + 1}月</option>`).join('');
  }
  yearSelect.value = String(year);
  monthSelect.value = String(month);
  const big = $('#calendar-day-big');
  if (big) {
    const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    big.textContent = String(selectedCalendarDate.getDate());
    $('#calendar-day-label').textContent = `${selectedCalendarDate.getFullYear()}年${selectedCalendarDate.getMonth() + 1}月`;
    const isToday = selectedCalendarDate.toDateString() === today.toDateString();
    $('#calendar-weekday-label').textContent = `${week[selectedCalendarDate.getDay()]}${isToday ? ' · 今天' : ''}`;
  }
  $('#calendar-grid').innerHTML = dates.map((date) => {
    const outside = date.getMonth() !== month;
    const isToday = date.toDateString() === today.toDateString();
    const isSelected = date.toDateString() === selectedCalendarDate.toDateString();
    return `<button class="calendar-date${outside ? ' is-outside' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}" type="button" data-calendar-date="${calendarDateKey(date)}" aria-label="${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日" aria-pressed="${isSelected}"${isToday ? ' aria-current="date"' : ''}>${date.getDate()}</button>`;
  }).join('');
}

function renderNotifications() {
  const root = $('#notification-list');
  const unread = portalState.notifications.filter(item => !item.read).length;
  const displayUnread = unread > 99 ? '99+' : String(unread);
  for (const id of ['notification-badge', 'side-notification-badge', 'home-notification-count']) {
    const badge = document.getElementById(id);
    if (!badge) continue;
    badge.textContent = displayUnread;
    badge.hidden = unread === 0;
    badge.classList.toggle('has-unread', unread > 0);
  }
  $('#notification-unread').textContent = unread ? displayUnread + ' 条未读' : '';
  const messages = [...portalState.notifications].sort((a,b) => (messageDate(b.time) || 0) - (messageDate(a.time) || 0));
  root.innerHTML = messages.map(item => `<button type="button" class="notification-item mb-item${item.read ? '' : ' is-unread unread'}" data-id="${escapeHtml(item.id)}" style="--tone:${appTones[item.appKey] || 'var(--m-sky)'}">
    <span class="mb-item-icon">${icon(healthVisualIcons[item.appKey] || 'i-bell')}</span>
    <span class="mb-item-main"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(appLabel(item.appKey).name)}</small></span>
    <span class="mb-item-side"><time>${escapeHtml(activityTimeLabel(item.time))}</time>${item.read ? '' : '<i class="mb-dot" aria-label="未读"></i>'}</span>
  </button>`).join('') || `<div class="popover-empty" role="status">${portalState.notificationLoadState === 'error' ? '通知暂时无法读取' : portalState.notificationLoadState === 'loading' ? '正在读取通知' : '暂无消息'}</div>`;
  if (portalState.notificationLoadState === 'error') {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'popover-all';
    retry.textContent = '重试';
    retry.onclick = () => void loadNotifications();
    root.firstElementChild.append(retry);
  }
  root.querySelectorAll('.notification-item').forEach(button => button.addEventListener('click', async () => {
    const item = portalState.notifications.find(notice => notice.id === button.dataset.id);
    if (!item) return;
    const account = portalState.me?.id;
    if (!item.read && !await markNotificationsRead([item.id])) return;
    if (account && account === portalState.me?.id) openMessageTarget(item);
  }));
  renderMessageBoard();
}

// 消息: a board of its own — systems on the left, messages grouped by day, the selected message on the right.
const messageBoard = { source: 'all', unreadOnly: false, selectedId: null };

function messageDate(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function messageDayLabel(date) {
  if (!date) return '更早';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return '今天';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return '昨天';
  return date.getFullYear() === now.getFullYear() ? `${date.getMonth() + 1}月${date.getDate()}日` : `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function messageClock(date) {
  return date ? `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : '';
}

function messageBoardItems() {
  return [...portalState.notifications]
    .sort((a, b) => (messageDate(b.time)?.getTime() || 0) - (messageDate(a.time)?.getTime() || 0))
    .filter((item) => messageBoard.source === 'all' || item.appKey === messageBoard.source);
}

async function markNotificationsRead(ids) {
  const targets = ids.filter((id) => portalState.notifications.some((item) => item.id === id && !item.read));
  if (!targets.length) return true;
  const account = portalState.me?.id;
  const results = await Promise.allSettled(targets.map(id => request(`/portal-api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({expectedAccountId: account})
  })));
  if (!account || account !== portalState.me?.id) return false;
  const done = new Set(targets.filter((id, index) => {
    const result = results[index];
    return result.status === 'fulfilled' && result.value.accountId === account && result.value.id === id && result.value.read === true;
  }));
  for (const id of done) confirmedReads.add(id);
  if (done.size < targets.length) showToast('部分消息未能标记为已读，请稍后重试', 'warning');
  portalState.notifications = portalState.notifications.map((item) => (done.has(item.id) ? { ...item, read: true } : item));
  renderNotifications();
  return done.size === targets.length;
}

function showMessageBoard() {
  showPortalHome();
  portalState.sideView = 'notifications';
  setNotificationOpen(false);
  $('#dashboard-home').hidden = true;
  $('#message-board').hidden = false;
  showActiveSideView('notifications');
  $('.content')?.scrollTo({ top: 0 });
  renderMessageBoard();
}

function openMessageTarget(item) {
  const app = portalState.appByKey.get(item.appKey);
  if (item.url) openTarget(item.url, item.title, item.appKey);
  else if (app) openTarget(app.homeUrl, `进入${app.name}`, app.key);
}

function focusMessageDetail() {
  const detail = $('#mb-detail');
  detail.scrollTop = 0;
  detail.focus({ preventScroll: true });
  if (getComputedStyle(detail).position === 'static') detail.scrollIntoView({ block: 'start', inline: 'nearest' });
}

function renderMessageBoard() {
  const board = $('#message-board');
  if (!board || board.hidden) return;
  const all = portalState.notifications;
  const keys = [...new Set([...portalState.notificationSources.map((item) => item.appKey), ...portalState.health.map((item) => item.appKey), ...all.map((item) => item.appKey).filter(Boolean)])];
  if (messageBoard.source !== 'all' && !keys.includes(messageBoard.source)) messageBoard.source = 'all';
  const unreadOf = (key) => all.filter((item) => !item.read && (key === 'all' || item.appKey === key)).length;
  const totalUnread = unreadOf('all');
  const unreadChip = $('#mb-unread');
  unreadChip.textContent = totalUnread ? `${totalUnread > 99 ? '99+' : totalUnread} 条未读` : '已全部读完';
  unreadChip.classList.toggle('is-clear', !totalUnread);
  $$('[data-mb-filter]', board).forEach((tab) => {
    const active = (tab.dataset.mbFilter === 'unread') === messageBoard.unreadOnly;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  const source = (key, name, iconId, tone) => {
    const count = unreadOf(key);
    const total = key === 'all' ? all.length : all.filter(item => item.appKey === key).length;
    return `<button aria-pressed="${messageBoard.source === key}" aria-label="${escapeHtml(name)}，${total} 条消息，${count} 条未读" class="mb-source${messageBoard.source === key ? ' is-active' : ''}" type="button" data-mb-source="${escapeHtml(key)}" style="--tone:${tone}">
      <span class="mb-source-icon">${icon(iconId)}</span><span class="mb-source-name">${escapeHtml(name)}</span><span class="${count ? 'mb-count' : 'mb-state'}">${count || total}</span>
    </button>`;
  };
  $('#mb-sources').innerHTML = source('all', '全部消息', 'i-bell', '#4a9ee8')
    + keys.map((key) => source(key, appLabel(key).name, healthVisualIcons[key] || 'i-chart', appTones[key] || '#4a9ee8')).join('');

  const scoped = messageBoardItems();
  const visible = scoped.filter((item) => !messageBoard.unreadOnly || !item.read || item.id === messageBoard.selectedId);
  if (!visible.some((item) => item.id === messageBoard.selectedId)) messageBoard.selectedId = visible[0]?.id ?? null;
  $('#mb-readall').disabled = !scoped.some((item) => !item.read);

  const module = messageBoard.source === 'all' ? null : appLabel(messageBoard.source);
  const status = portalState.notificationSources.find(source => source.appKey === messageBoard.source)?.status;
  const empty = portalState.notificationLoadState === 'error' || status === 'unavailable' ? '通知暂时无法读取'
    : portalState.notificationLoadState === 'loading' ? '正在读取通知'
    : status === 'unsupported' || status === 'unconfigured' ? '此模块尚未接入个人通知'
    : messageBoard.unreadOnly ? '没有未读消息' : module ? '此模块暂无发给当前账号的消息' : '当前账号暂无消息';
  let lastDay = null;
  $('#mb-list').innerHTML = visible.map((item) => {
    const date = messageDate(item.time);
    const day = messageDayLabel(date);
    const head = day !== lastDay ? `<p class="mb-day">${day}</p>` : '';
    lastDay = day;
    return `${head}<button class="mb-item${item.read ? '' : ' is-unread'}${item.id === messageBoard.selectedId ? ' is-selected' : ''}" type="button" data-mb-id="${escapeHtml(item.id)}" style="--tone:${appTones[item.appKey] || '#4a9ee8'}">
      <span class="mb-item-icon">${icon(healthVisualIcons[item.appKey] || 'i-bell')}</span>
      <span class="mb-item-main"><strong>${escapeHtml(item.title)}</strong>${item.body ? `<span>${escapeHtml(item.body)}</span>` : ''}</span>
      <span class="mb-item-side"><time>${escapeHtml(messageClock(date))}</time>${item.read ? '' : '<i class="mb-dot" aria-label="未读"></i>'}</span>
    </button>`;
  }).join('') || `<div class="mb-empty">${escapeHtml(empty)}</div>`;

  const selected = visible.find((item) => item.id === messageBoard.selectedId);
  const detail = $('#mb-detail');
  detail.hidden = !selected && !module;
  if (!selected) {
    detail.innerHTML = '';
    if (!module) return;
    const key = messageBoard.source;
    const app = portalState.appByKey.get(key);
    if (!app) return;
    // Only the resource-filtered feeds may surface here for regular accounts.
    // Other legacy APIs expose module-wide activity, which belongs on the administrator dashboard.
    const scopedActivity = ['dcc', 'qsa', 'ysp', 'qms'].includes(key);
    const mayShowActivity = scopedActivity || portalState.me?.roles?.includes('portal_admin');
    const inboxIds = new Set(all.map(item => item.id));
    const events = mayShowActivity ? portalState.activities.filter(item => item.appKey === key && !inboxIds.has(item.id))
      .sort((a, b) => (messageDate(b.time)?.getTime() || 0) - (messageDate(a.time)?.getTime() || 0)) : [];
    detail.innerHTML = `<div class="mb-detail-head" style="--tone:${appTones[key] || '#4a9ee8'}"><span class="mb-detail-icon">${icon(healthVisualIcons[key] || 'i-bell')}</span>
      <span class="mb-detail-meta"><strong>${escapeHtml(module.name)}</strong></span></div>
      ${events.length ? `<section class="mb-sec"><h3>模块动态</h3>${events.map(item => `<button class="mb-item" type="button" data-module-activity="${escapeHtml(item.id)}"><span class="mb-item-main"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.body || '')}</span></span><time>${escapeHtml(activityTimeLabel(item.time))}</time></button>`).join('')}</section>` : ''}
      <div class="mb-actions"><button type="button" class="mb-primary" data-mb-module>进入${escapeHtml(module.name)}</button></div>`;
    return;
  }
  const app = appLabel(selected.appKey);
  const date = messageDate(selected.time);
  const week = ['日', '一', '二', '三', '四', '五', '六'];
  const when = date ? `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 星期${week[date.getDay()]} ${messageClock(date)}` : '';
  const target = portalState.appByKey.get(selected.appKey);
  const fmt = (value) => (Number.isFinite(Number(value)) && value !== '' ? Number(value).toLocaleString('zh-CN') : escapeHtml(value));
  const fields = Array.isArray(selected.fields) ? selected.fields.filter((field) => field?.label && field.value != null && field.value !== '') : [];
  const content = String(selected.content || '').trim();
  const task = taskRowsByApp().find((item) => item.appKey === selected.appKey);
  const health = portalState.health.find((item) => item.appKey === selected.appKey);
  const rate = health ? platformRate(health) : null;
  const metrics = (health?.businessMetrics || []).filter((metric) => metric?.label && metric.value != null && metric.value !== '').slice(0, 6);
  const tile = (key, label) => {
    const value = task?.status === 'ready' ? taskCount(task, key) : null;
    return `<span class="mb-tile${value ? ' is-on' : ''}"><b>${value ?? '—'}</b><small>${label}</small></span>`;
  };
  detail.innerHTML = `<div class="mb-detail-head" style="--tone:${appTones[selected.appKey] || '#4a9ee8'}">
      <span class="mb-detail-icon">${icon(healthVisualIcons[selected.appKey] || 'i-bell')}</span>
      <span class="mb-detail-meta"><strong>${escapeHtml(app.name)}</strong>${when ? `<time>${when}</time>` : ''}</span>
      <span class="mb-state${selected.read ? '' : ' is-unread'}">${selected.read ? '已读' : '未读'}</span>
    </div>
    <h2 class="mb-detail-title">${escapeHtml(selected.title)}</h2>
    ${selected.body && selected.body !== selected.title && selected.body !== content ? `<p class="mb-detail-body">${escapeHtml(selected.body)}</p>` : ''}
    ${fields.length || content ? `<section class="mb-sec"><h3>详细内容</h3>
      ${fields.length ? `<dl class="mb-fields">${fields.map((field) => `<div><dt>${escapeHtml(field.label)}</dt><dd>${escapeHtml(field.value)}</dd></div>`).join('')}</dl>` : ''}
      ${content ? `<p class="mb-content">${escapeHtml(content)}</p>` : ''}
    </section>` : ''}
    <section class="mb-sec"><h3>${escapeHtml(app.name)}当前情况</h3>
      <div class="mb-tiles">${tile('overdue', '逾期')}${tile('dueToday', '今日到期')}${tile('pendingApproval', '待审批')}${tile('pendingVerification', '待验证')}</div>
      ${metrics.length ? `<dl class="mb-metrics">${metrics.map((metric) => `<div><dt>${escapeHtml(metric.label)}</dt><dd><b>${fmt(metric.value)}</b>${metric.unit ? ` ${escapeHtml(metric.unit)}` : ''}</dd></div>`).join('')}</dl>` : ''}
      ${rate != null ? `<div class="mb-rate"><span>${rateNames[selected.appKey] || '完成率'}</span><span class="mb-rate-bar"><i style="width:${rate}%"></i></span><b>${rate}%</b></div>` : ''}
    </section>
    <div class="mb-actions">
      ${selected.url || target ? `<button class="mb-primary" type="button" data-mb-open>${selected.url ? '前往处理' : `进入${escapeHtml(app.name)}`}</button>` : ''}
      ${selected.read ? '' : '<button class="mb-secondary" type="button" data-mb-read>标为已读</button>'}
    </div>`;
}

function bindNavApps() {
  $('#side-app-menu')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-nav-app]');
    const app = button ? portalState.appByKey.get(button.dataset.navApp) : null;
    if (app) openTarget(app.homeUrl, `进入${app.name}`, app.key);
  });
  $('#notification-view-all')?.addEventListener('click', (event) => {
    event.stopPropagation();
    showMessageBoard();
  });
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const syncMotion = () => $$('#work-art svg').forEach((svg) => (motion?.matches ? svg.pauseAnimations?.() : svg.unpauseAnimations?.()));
  syncMotion();
  motion?.addEventListener?.('change', syncMotion);
}

function bindMessageBoard() {
  const board = $('#message-board');
  if (!board) return;
  $('#mb-sources').addEventListener('click', (event) => {
    const button = event.target.closest('[data-mb-source]');
    if (!button) return;
    messageBoard.source = button.dataset.mbSource;
    messageBoard.selectedId = null;
    renderMessageBoard();
  });
  $$('[data-mb-filter]', board).forEach((tab) => tab.addEventListener('click', () => {
    messageBoard.unreadOnly = tab.dataset.mbFilter === 'unread';
    messageBoard.selectedId = null;
    renderMessageBoard();
  }));
  $('#mb-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-mb-id]');
    if (!button) return;
    messageBoard.selectedId = button.dataset.mbId;
    renderMessageBoard();
    focusMessageDetail();
    void markNotificationsRead([button.dataset.mbId]);
  });
  $('#mb-detail').addEventListener('click', (event) => {
    const key = messageBoard.source;
    if (event.target.closest('[data-mb-module]')) {
      const app = portalState.appByKey.get(key);
      if (app) openTarget(app.homeUrl, `进入${app.name}`, app.key);
      return;
    }
    const activity = event.target.closest('[data-module-activity]');
    if (activity) {
      const item = portalState.activities.find(item => item.appKey === key && item.id === activity.dataset.moduleActivity);
      if (item) openMessageTarget(item);
      return;
    }
    const selected = portalState.notifications.find((item) => item.id === messageBoard.selectedId);
    if (!selected) return;
    if (event.target.closest('[data-mb-read]')) void markNotificationsRead([selected.id]);
    if (event.target.closest('[data-mb-open]')) {
      void markNotificationsRead([selected.id]);
      openMessageTarget(selected);
    }
  });
  $('#mb-readall').addEventListener('click', () => {
    void markNotificationsRead(messageBoardItems().filter((item) => !item.read).map((item) => item.id));
  });
}

function showActiveSideView(view) {
  $$('[data-side-view]').forEach((item) => item.classList.toggle('active', item.dataset.sideView === view));
}

function setNotificationOpen(open) {
  const popover = $('#notification-popover');
  const button = $('#notification-button');
  $('#search-results').hidden = true;
  popover.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  // While a system is open in the workspace, its own nav entry is the highlighted one.
  showActiveSideView(open ? 'notifications' : ($('.content').classList.contains('is-embedded') ? '' : portalState.sideView));
}

let searchTimer;
async function runSearch(value) {
  const q = String(value || '').trim();
  const panel = $('#search-results');
  if (!q) {
    panel.hidden = true;
    panel.innerHTML = '';
    return;
  }
  panel.hidden = false;
  panel.innerHTML = '<div class="search-loading">正在检索…</div>';
  try {
    const payload = await request(`/portal-api/search?q=${encodeURIComponent(q)}`);
    panel.innerHTML = payload.items.length ? payload.items.map((item) => `<button type="button" class="search-result" data-url="${escapeHtml(item.url)}" data-label="${escapeHtml(item.title)}" data-app-key="${escapeHtml(item.appKey || '')}"><span>${escapeHtml(item.type === 'app' ? '系统' : '任务')}</span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.meta)}</small></button>`).join('') : '<div class="popover-empty">没有匹配结果</div>';
    $$('.search-result', panel).forEach((row) => row.addEventListener('click', () => {
      panel.hidden = true;
      openTarget(row.dataset.url, row.dataset.label, row.dataset.appKey);
    }));
  } catch (error) {
    panel.innerHTML = `<div class="popover-empty">${escapeHtml(error.message)}</div>`;
  }
}

function bindUi() {
  bindApplicationNavigation();
  const portalRoot = $('#portal-root');
  const sidebar = $('.sidebar');
  const sidebarToggle = $('#sidebar-toggle');
  const personalOfficeToggle = $('#personal-office-toggle');
  const navTrigger = $('.brand-logo');
  const navBackdrop = $('#portal-nav-backdrop');
  navTrigger.id = 'portal-nav-trigger';
  navTrigger.setAttribute('role', 'button');
  navTrigger.setAttribute('tabindex', '0');
  navTrigger.setAttribute('aria-controls', 'portal-sidebar');
  let storedSidebarState = false;
  try {
    storedSidebarState = window.localStorage.getItem('portal-sidebar-collapsed') === '1';
  } catch {}
  portalState.sidebarPreference = storedSidebarState;
  setSidebarCollapsed(storedSidebarState);
  setPortalNavigationOpen(false);
  const togglePortalNavigation = () => {
    if (portalRoot.classList.contains('app-embedded')) {
      setPortalNavigationOpen(!portalRoot.classList.contains('portal-nav-open'));
      return;
    }
    sidebarToggle.click();
  };
  navTrigger.addEventListener('click', togglePortalNavigation);
  navTrigger.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    togglePortalNavigation();
  });
  navBackdrop.addEventListener('click', () => setPortalNavigationOpen(false));
  sidebar.addEventListener('click', (event) => {
    if (event.target.closest('.side-item')) setPortalNavigationOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setPortalNavigationOpen(false);
  });
  sidebarToggle.addEventListener('click', () => {
    const collapsed = !portalRoot.classList.contains('sidebar-collapsed');
    setSidebarCollapsed(collapsed, { persist: !portalRoot.classList.contains('app-embedded') });
    setPortalNavigationOpen(portalRoot.classList.contains('portal-nav-open'));
  });
  renderWorkspaceTabs();
  const setPersonalOfficeCollapsed = (collapsed) => {
    sidebar.classList.toggle('personal-office-collapsed', collapsed);
    personalOfficeToggle.setAttribute('aria-expanded', String(!collapsed));
    personalOfficeToggle.setAttribute('aria-label', collapsed ? '展开个人办公' : '收起个人办公');
    personalOfficeToggle.title = collapsed ? '展开个人办公' : '收起个人办公';
  };
  // The 个人办公 toggle is hidden in the current layout, so a collapsed state saved by
  // the old layout would hide 工作台, 消息通知 and every system with no way back.
  // Only honour the saved state while the toggle is actually shown.
  let storedPersonalOfficeState = false;
  try {
    storedPersonalOfficeState = !personalOfficeToggle.hidden && window.localStorage.getItem('portal-personal-office-collapsed') === '1';
  } catch {}
  setPersonalOfficeCollapsed(storedPersonalOfficeState);
  personalOfficeToggle.addEventListener('click', () => {
    const collapsed = !sidebar.classList.contains('personal-office-collapsed');
    setPersonalOfficeCollapsed(collapsed);
    try {
      window.localStorage.setItem('portal-personal-office-collapsed', collapsed ? '1' : '0');
    } catch {}
  });
  $('#global-search').addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(event.target.value), 180);
  });
  $('#global-search').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.currentTarget.value = '';
      runSearch('');
    }
  });
  $('#notification-button').addEventListener('click', (event) => {
    event.stopPropagation();
    if (!$('.content')?.classList.contains('is-embedded')) {
      showMessageBoard();
      return;
    }
    setNotificationOpen($('#notification-popover').hidden);
  });
  $$('[data-side-view]').forEach((button) => button.addEventListener('click', (event) => {
    const view = button.dataset.sideView;
    if (view === 'notifications') {
      event.stopPropagation();
      showMessageBoard();
      return;
    }
    if (view === 'admin') {
      event.stopPropagation();
      showAdminConsole();
      return;
    }
    showPortalHome();
    setNotificationOpen(false);
    portalState.sideView = 'dashboard';
    showActiveSideView('dashboard');
    setTaskView('open');
    $('.content')?.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  $$('[data-task-view]').forEach((tab) => tab.addEventListener('click', () => {
    setNotificationOpen(false);
    setTaskView(tab.dataset.taskView, { syncSidebar: true });
  }));
  const selectCalendarMonth = () => {
    calendarCursor = new Date(Number($('#calendar-year').value), Number($('#calendar-month-select').value), 1);
    renderCalendar();
  };
  $('#calendar-year').addEventListener('change', selectCalendarMonth);
  $('#calendar-month-select').addEventListener('change', selectCalendarMonth);
  $('#calendar-grid').addEventListener('click', (event) => {
    const button = event.target.closest('[data-calendar-date]');
    if (!button) return;
    const [year, month, date] = button.dataset.calendarDate.split('-').map(Number);
    selectedCalendarDate = new Date(year, month - 1, date);
    calendarCursor = new Date(year, month - 1, 1);
    renderCalendar();
  });
  $('#embedded-refresh').addEventListener('click', async () => {
    const workspace = portalState.workspaces.get(portalState.activeWorkspaceKey);
    const frame = workspace?.frame || null;
    if (!frame) return;
    const source = frame.getAttribute('src');
    if (!source) return;
    if (workspace.appKey === 'ysp') {
      const manifest = await readYspReleaseManifest({ force: true });
      if (reloadYspWorkspace(workspace, manifest)) return;
    }
    setWorkspaceStatus(frame.dataset.workspaceKey, '正在载入');
    frame.src = source;
  });
  $('#dialog-cancel').addEventListener('click', () => $('#portal-dialog').close());
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.top-popover') && !event.target.closest('.header-action')) {
      setNotificationOpen(false);
    }
    if (!event.target.closest('.top-search')) $('#search-results').hidden = true;
  });
}

async function loadMe() {
  portalState.me = await request('/portal-api/me');
  renderMe();
}

async function loadApps() {
  const payload = await request('/portal-api/apps');
  portalState.apps = payload.items;
  portalState.appByKey = new Map(payload.items.map((app) => [app.key, app]));
  $$('[data-app]').forEach((button) => { button.hidden = !portalState.appByKey.has(button.dataset.app); });
  if (portalState.health.length) renderHealth();
  if (portalState.tasks.length || portalState.taskSources.length) renderTasks();
  else if (portalState.activities.length) renderFeed();
}

async function loadTasks() {
  const payload = await request('/portal-api/tasks');
  portalState.tasks = Array.isArray(payload.items) ? payload.items : [];
  portalState.taskSources = Array.isArray(payload.sources) ? payload.sources : [];
  portalState.taskReminders = Array.isArray(payload.reminders) ? payload.reminders : [];
  portalState.taskUpdatedAt = payload.updatedAt || null;
  const taskBadge = $('[data-side-view="tasks"] .side-badge');
  if (taskBadge) taskBadge.textContent = String(portalState.tasks.length);
  renderTasks();
  renderMessageBoard();
}

async function loadDashboard() {
  const payload = await request('/portal-api/dashboard');
  portalState.health = payload.health;
  renderHealth();
  if (portalState.tasks.length || portalState.taskSources.length) renderTasks();
  else renderFeed();
  const updated = payload.updatedAt ? new Date(payload.updatedAt) : null;
  $('#business-data-time').textContent = updated && !Number.isNaN(updated.getTime()) ? updated.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '待接入';
}

let notificationFetch = 0;
let activityFetch = 0;
async function loadNotifications() {
  const ticket = ++notificationFetch;
  const account = portalState.me?.id;
  if (!account) return false;
  try {
    const payload = await request('/portal-api/notifications');
    if (ticket !== notificationFetch || account !== portalState.me?.id) return false;
    if (payload.accountId !== account) throw new Error('账号已变更');
    portalState.notifications = payload.items.map(item => confirmedReads.has(item.id) ? {...item, read:true} : item);
    portalState.notificationSources = payload.sources || [];
    portalState.notificationLoadState = 'ready';
  } catch {
    if (ticket !== notificationFetch || account !== portalState.me?.id) return false;
    portalState.notifications = [];
    portalState.notificationSources = [];
    portalState.notificationLoadState = 'error';
  }
  renderNotifications();
  return portalState.notificationLoadState === 'ready';
}

async function loadActivity() {
  const ticket = ++activityFetch;
  const account = portalState.me?.id;
  if (!account) return;
  try {
    const payload = await request('/portal-api/activity');
    if (ticket !== activityFetch || account !== portalState.me?.id) return;
    if (payload.accountId !== account) throw new Error('账号已变更');
    portalState.activities = payload.items;
    portalState.activitySources = payload.sources || [];
    portalState.activityLoadState = 'ready';
  } catch {
    if (ticket !== activityFetch || account !== portalState.me?.id) return;
    portalState.activities = [];
    portalState.activitySources = [];
    portalState.activityLoadState = 'error';
  }
  renderFeed();
  renderMessageBoard();
}

async function boot() {
  syncPortalScale();
  window.addEventListener('resize', syncPortalScale, { passive: true });
  renderHeroHeader();
  renderCalendar();
  bindHomeExtras();
  bindAvatarPicker();
  bindMessageBoard();
  bindAdminBoard();
  bindNavApps();
  bindAuth();
  bindUi();
  try {
    const session = await request('/portal-api/auth/session');
    if (!session.authenticated) {
      showAuth();
    } else {
      hideAuth();
      await loadAuthenticatedModules();
    }
  } catch (error) {
    if (error.name !== 'AbortError') showAuth(error.message);
  }
  const refreshLiveModules = () => {
    if (document.hidden || !$('#auth-overlay').hidden) return;
    Promise.allSettled([loadDashboard(), loadTasks(), loadNotifications(), loadActivity()]);
    void checkYspWorkspaceRelease();
  };
  window.setInterval(refreshLiveModules, 30000);
  window.addEventListener('focus', refreshLiveModules);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshLiveModules();
  });
}

boot();
