let toastTimer = null;
let currentSession = null;
let documentsCache = [];
let usersCache = [];
let specialBoardOrgCache = {
  loaded: false,
  depts: [],
  deptOrg: {},
  accountDepartments: [],
};
let pendingDepartmentFromUrl = new URLSearchParams(window.location.search).get("department") || "";
const PORTAL_SIDEBAR_STORAGE_KEY = "sop_portal_sidebar_collapsed_v1";
const CUSTOM_FILTER_SELECT_IDS = [
  "departmentFilter",
  "scopeFilter",
  "statusFilter",
  "capabilityFilter",
  "reviewDepartmentFilter",
];
let portalView = "workbench";
let departmentShowEmpty = false;
let detailDocumentId = "";
let detailRequestToken = 0;
let ledgerImportState = null;
let ledgerImportCatalogRevision = null;
let portalCommandResolver = null;
let platformAnnouncements = [];
let workbenchTaskActivity = {
  items: [],
  events: { drafted: [], submitted: [], reviewed: [], returned: [], approved: [] },
  totals: { drafted: 0, submitted: 0, reviewed: 0, returned: 0, approved: 0 },
};
let workbenchTaskActivityRequest = 0;
let workbenchTaskDateRange = getDefaultWorkbenchDateRange();
let workbenchTaskDepartments = [];
let workbenchTaskAvailableDepartments = [];
let portalMessages = [];
let portalMessageMeta = {
  canCreate: false,
};
let portalMessageLoadError = "";

const PORTAL_VIEW_LABELS = Object.freeze({
  workbench: "文件工作台",
  workspace: "文件中心",
  tasks: "文件任务",
  departments: "部门文件",
  special: "文件专项看板",
  ledger: "文件台账",
});

const COUNTERSIGN_WORKFLOW_URL = "https://oa.hollyview.cn/spa/workflow/static4form/index.html?_rdm=1782440387967#/main/workflow/req?iscreate=1&workflowid=186021&isagent=0&beagenter=0&f_weaver_belongto_userid=&f_weaver_belongto_usertype=0&menuIds=1,12&menuPathIds=1,12&preloadkey=1782440387967&timestamp=1782440387967&_key=rcpwry";
const STRUCTURED_EDITOR_PATH = "/editor-v34.html";
const CACHE_CLEANUP_KEY = "sop_client_cache_cleanup_v9_countersign_workflow";
const $ = (id) => document.getElementById(id);

const LEDGER_IMPORT_SCHEMAS = Object.freeze([
  {
    type: "level2",
    label: "二级文件",
    details: ["关联表单", "备注"],
  },
  {
    type: "level3",
    label: "三级文件",
    details: ["文件类型", "文件级别", "规范部门", "关联表单", "备注"],
  },
  {
    type: "sop",
    label: "SOP文件",
    details: ["更新标准文件日期"],
  },
  {
    type: "level4",
    label: "四级文件",
    details: ["文件级别", "备注"],
  },
  {
    type: "enterprise-standard",
    label: "企业标准",
    details: ["产品型号", "内部型号", "更新后标准文件"],
  },
]);

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function closePortalCommand(value = null) {
  const overlay = $("portalCommandOverlay");
  if (overlay) {
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
  }
  const resolve = portalCommandResolver;
  portalCommandResolver = null;
  if (resolve) resolve(value);
}

function requestPortalCommand(options = {}) {
  const overlay = $("portalCommandOverlay");
  const title = $("portalCommandTitle");
  const message = $("portalCommandMessage");
  const field = $("portalCommandField");
  const fieldLabel = $("portalCommandFieldLabel");
  const input = $("portalCommandInput");
  const iconUse = $("portalCommandIconUse");
  const confirmButton = $("portalCommandConfirmBtn");
  const cancelButton = $("portalCommandCancelBtn");
  const closeButton = $("portalCommandCloseBtn");
  const expectsInput = !!options.input;

  if (!overlay || !title || !message || !field || !input || !confirmButton || !cancelButton || !closeButton) {
    return Promise.resolve(expectsInput ? null : false);
  }
  if (portalCommandResolver) closePortalCommand(expectsInput ? null : false);

  title.textContent = options.title || (expectsInput ? "填写信息" : "确认操作");
  message.textContent = options.message || "";
  field.hidden = !expectsInput;
  fieldLabel.textContent = options.fieldLabel || "请输入";
  input.type = options.type === "password" ? "password" : "text";
  input.value = options.defaultValue || "";
  input.placeholder = options.placeholder || "";
  confirmButton.textContent = options.confirmText || "确认";
  confirmButton.classList.toggle("danger", !!options.danger);
  cancelButton.textContent = options.cancelText || "取消";
  if (iconUse) iconUse.setAttribute("href", `#icon-${options.icon || (options.danger ? "trash" : "review")}`);

  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");

  return new Promise((resolve) => {
    portalCommandResolver = resolve;
    const cancelValue = expectsInput ? null : false;
    closeButton.onclick = () => closePortalCommand(cancelValue);
    cancelButton.onclick = () => closePortalCommand(cancelValue);
    confirmButton.onclick = () => closePortalCommand(expectsInput ? input.value : true);
    overlay.onclick = (event) => {
      if (event.target === overlay) closePortalCommand(cancelValue);
    };
    input.onkeydown = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        closePortalCommand(input.value);
      }
    };
    window.setTimeout(() => {
      if (expectsInput) {
        input.focus();
        input.select();
      } else {
        confirmButton.focus();
      }
    }, 0);
  });
}

function portalPrompt(options = {}) {
  return requestPortalCommand({ ...options, input: true });
}

function portalConfirm(options = {}) {
  return requestPortalCommand({ ...options, input: false });
}

function roleLabel(role) {
  if (role === "admin") return "管理员";
  if (role === "viewer") return "只读用户";
  return "编辑用户";
}

function scopeLabel(level) {
  if (level === "company") return "公司共享";
  if (level === "team") return "部门共享";
  return "私有";
}

function statusLabel(status) {
  if (status === "submitted") return "待审核";
  if (status === "returned") return "已退回";
  if (status === "approved") return "已批准";
  return "草稿";
}

function statusBadgeClass(status) {
  if (status === "submitted") return "orange";
  if (status === "returned") return "red";
  if (status === "approved") return "green";
  return "gray";
}

function historyActionLabel(action) {
  if (action === "submit") return "提交审核";
  if (action === "approve") return "审核通过";
  if (action === "return") return "退回修改";
  if (action === "return-approved") return "批准后退回";
  if (action === "start-revision") return "发起修订稿";
  if (action === "start-revision-source") return "已发起修订";
  return "保存版本";
}

function setLoginFeedback(message = "") {
  const feedback = $("loginFeedback");
  if (!feedback) return;
  feedback.textContent = message;
  feedback.hidden = !message;
}

function openLogin() {
  setLoginFeedback();
  $("loginOverlay").classList.add("open");
  $("usernameInput").focus();
}

function closeLogin() {
  $("loginOverlay").classList.remove("open");
}

function getSafeLoginReturnUrl() {
  const raw = new URLSearchParams(window.location.search).get("next");
  if (!raw) return "";
  try {
    const target = new URL(raw, window.location.origin);
    if (target.origin !== window.location.origin) return "";
    const allowedPath = /^\/editor(?:-v\d+)?\.html$/.test(target.pathname)
      || target.pathname === "/special-board.html";
    if (!allowedPath) return "";
    return `${target.pathname}${target.search}${target.hash}`;
  } catch (_) {
    return "";
  }
}

function openHistoryModal() {
  $("historyOverlay").classList.add("open");
}

function closeHistoryModal() {
  $("historyOverlay").classList.remove("open");
}

function openTemplateModal() {
  const overlay = $("templateOverlay");
  if (!overlay) {
    window.open(`${STRUCTURED_EDITOR_PATH}?v=${Date.now()}`, "_blank", "noopener");
    return;
  }
  overlay.classList.add("open");
}

function closeTemplateModal() {
  const overlay = $("templateOverlay");
  if (!overlay) return;
  overlay.classList.remove("open");
}

function openEditorByTemplate(templateKey) {
  const raw = String(templateKey || "standard-sipoc").trim().toLowerCase();
  if (raw === "docx-style-preview") {
    closeTemplateModal();
    showToast("模板4测试中，暂未开放");
    return;
  }
  const mapping = {
    default: "standard-sipoc",
    procurement: "standard-sipoc",
    quality: "standard-sipoc",
    "standard-sipoc": "standard-sipoc",
    "core-fixed": "core-fixed",
    "fully-flexible": "fully-flexible",
  };
  const key = mapping[raw] || "standard-sipoc";
  closeTemplateModal();
  window.open(`${STRUCTURED_EDITOR_PATH}?template=${encodeURIComponent(key)}&v=${Date.now()}`, "_blank", "noopener");
}

async function openDocxStylePreview() {
  closeTemplateModal();
  const previewWindow = window.open("", "_blank", "noopener");
  if (previewWindow) {
    previewWindow.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>正在创建模板4</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f7fb;color:#111827;font:16px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.box{padding:28px 32px;border:1px solid #dfe5ee;border-radius:22px;background:white;box-shadow:0 18px 50px rgba(15,23,42,.12)}</style></head><body><div class="box">正在创建模板4 Word 文档...</div></body></html>`);
    previewWindow.document.close();
  }
  try {
    const selectedDepartment = getDepartmentFilterValue && getDepartmentFilterValue() !== "all"
      ? getDepartmentFilterValue()
      : "";
    let department = "";
    if (currentSession?.role === "admin") {
      department = selectedDepartment;
    } else {
      department = selectedDepartment || currentSession?.department || "";
    }
    if (currentSession?.role === "admin" && !department) {
      const departments = getAvailableDepartments();
      const hint = departments.length ? `\n可选部门：${departments.join("、")}` : "";
      const selected = await portalPrompt({
        title: "设置归属部门",
        message: `请输入这份 Word 文件的归属部门。${hint}`,
        fieldLabel: "归属部门",
        defaultValue: departments[0] || "",
        icon: "department",
        confirmText: "创建文件",
      });
      if (selected === null) {
        if (previewWindow) previewWindow.close();
        return;
      }
      department = selected;
    }
    department = String(department || "").trim();
    if (!department) throw new Error("新建 Word 文件必须指定归属部门");
    if (currentSession?.role === "admin" && !isKnownAccountDepartment(department)) {
      throw new Error(`归属部门「${department}」不在文件专项有效业务部门中`);
    }
    const response = await fetch("/api/docx/create", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateKey: "docx-style-preview",
        department,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `创建失败：${response.status}`);
    const target = `${data.editorUrl}${String(data.editorUrl || "").includes("?") ? "&" : "?"}v=${Date.now()}`;
    if (previewWindow) previewWindow.location.href = target;
    else window.open(target, "_blank", "noopener");
  } catch (error) {
    const message = error?.message || "模板4创建失败";
    if (previewWindow) {
      previewWindow.document.body.innerHTML = `<div class="box">${escapeHtml(message)}</div>`;
    } else {
      showToast(message);
    }
  }
}

function openHistoryVersionInEditor(id, file) {
  const docId = String(id || "").trim();
  const historyFile = String(file || "").trim();
  if (!docId || !historyFile) return;
  window.open(
    `${STRUCTURED_EDITOR_PATH}?doc=${encodeURIComponent(docId)}&historyFile=${encodeURIComponent(historyFile)}&v=${Date.now()}`,
    "_blank",
    "noopener"
  );
}

async function clearLegacyCaches() {
  try {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }

    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch (_) {
  }
}

async function ensureLegacyCachesClearedOnce() {
  try {
    if (localStorage.getItem(CACHE_CLEANUP_KEY) === "1") return;
    await clearLegacyCaches();
    localStorage.setItem(CACHE_CLEANUP_KEY, "1");
  } catch (_) {
  }
}

async function resetClientCacheIfRequested() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("reset_cache")) return false;

  await clearLegacyCaches();
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete("reset_cache");
  cleanUrl.searchParams.set("v", String(Date.now()));
  window.location.replace(cleanUrl.toString());
  return true;
}

function setLoggedInState() {
  const loggedIn = !!currentSession;
  const canCreateDocument = loggedIn && currentSession.role !== "viewer";
  const departmentAccount = loggedIn && currentSession.role === "editor";
  const isAdminSession = loggedIn && currentSession.role === "admin";
  if (!isAdminSession && portalView === "ledger") portalView = "workbench";
  document.body.classList.toggle("logged-in", loggedIn);
  document.body.classList.toggle("logged-out", !loggedIn);
  document.body.classList.toggle("portal-department-account", departmentAccount);
  $("openLoginBtn").hidden = loggedIn;
  $("logoutBtn").hidden = !loggedIn;
  if ($("portalAccount")) $("portalAccount").hidden = !loggedIn;
  $("newDocBtn").hidden = !canCreateDocument;
  const toolbarNewDocBtn = $("toolbarNewDocBtn");
  if (toolbarNewDocBtn) toolbarNewDocBtn.hidden = !canCreateDocument;
  const departmentTemplatePanel = $("departmentTemplatePanel");
  if (departmentTemplatePanel) departmentTemplatePanel.hidden = !(departmentAccount && canCreateDocument);
  const settingsBtn = $("settingsBtn");
  if (settingsBtn) settingsBtn.hidden = true;
  const portalMessageLabel = $("portalMessageLabel");
  const portalMessageButton = $("portalMessageBtn");
  const portalMessageText = isAdminSession ? "收到的留言" : "向管理员留言";
  if (portalMessageLabel) portalMessageLabel.textContent = portalMessageText;
  if (portalMessageButton) portalMessageButton.setAttribute("aria-label", portalMessageText);
  const reviewQueueBtn = $("reviewQueueBtn");
  if (reviewQueueBtn) reviewQueueBtn.hidden = !currentSession || currentSession.role !== "admin";
  updatePortalChrome();
  updateIdentityLine();
}

function updatePortalChrome() {
  const loggedIn = !!currentSession;
  const isAdminSession = currentSession?.role === "admin";
  const canCreateDocument = loggedIn && currentSession.role !== "viewer";
  const quickNew = $("portalQuickNew");
  const departmentNav = $("portalNavDepartment");
  const reviewNav = $("portalNavReview");
  const settingsNav = $("portalNavSettings");
  const ledgerNav = $("portalNavLedger");
  const ledgerSubnav = $("portalLedgerSubnav");
  const workspaceLabel = $("portalWorkspaceLabel");

  if (quickNew) quickNew.hidden = !canCreateDocument || portalView === "departments" || portalView === "special" || portalView === "ledger";
  if (departmentNav) departmentNav.hidden = !loggedIn || !canUseDepartmentOverview();
  if (reviewNav) reviewNav.hidden = !loggedIn || currentSession?.role === "viewer";
  if (settingsNav) settingsNav.hidden = !isAdminSession;
  if (ledgerNav) ledgerNav.hidden = !isAdminSession;
  if (ledgerSubnav) ledgerSubnav.hidden = !isAdminSession;
  if (workspaceLabel) workspaceLabel.textContent = PORTAL_VIEW_LABELS[portalView] || "文件中心";
  document.querySelectorAll("[data-portal-switch]").forEach((button) => {
    const view = button.getAttribute("data-portal-switch");
    button.classList.toggle("active", view === portalView);
    button.hidden = (view === "departments" && (!loggedIn || !canUseDepartmentOverview()))
      || (view === "tasks" && (!loggedIn || currentSession?.role === "viewer"))
      || (view === "special" && !loggedIn)
      || (view === "ledger" && !isAdminSession);
  });
  updatePortalPageTitle();
}

function setPortalActiveNavigation(key) {
  const mapping = {
    workbench: $("portalNavHome"),
    workspace: $("portalNavWorkspace"),
    tasks: $("portalNavReview"),
    departments: $("portalNavDepartment"),
    special: $("portalNavSpecial"),
    ledger: $("portalNavLedger"),
  };
  Object.values(mapping).forEach((item) => item?.classList.remove("active"));
  mapping[key]?.classList.add("active");
}

function resetWorkspaceFilters() {
  const search = $("searchInput");
  const globalSearch = $("portalGlobalSearch");
  const department = $("departmentFilter");
  const scope = $("scopeFilter");
  const status = $("statusFilter");
  const capability = $("capabilityFilter");
  if (search) search.value = "";
  if (globalSearch) globalSearch.value = "";
  if (department) department.value = "all";
  if (scope) scope.value = "all";
  if (status) status.value = "all";
  if (capability) capability.value = "all";
  portalView = "workspace";
  setPortalActiveNavigation("workspace");
  renderDocuments();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openCurrentDepartmentWorkspace() {
  const departmentName = String(currentSession?.department || "").trim();
  const select = $("departmentFilter");
  if (!departmentName || !select) return;
  const hasOption = Array.from(select.options || []).some((option) => option.value === departmentName);
  if (!hasOption) {
    showToast("当前账号部门不在可用部门列表中，请联系管理员检查账号配置");
    return;
  }
  select.value = departmentName;
  portalView = "workspace";
  setPortalActiveNavigation("workspace");
  renderDocuments();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updatePortalPageTitle() {
  const title = $("portalPageTitle");
  const workspaceLabel = $("portalWorkspaceLabel");
  if (workspaceLabel) workspaceLabel.textContent = PORTAL_VIEW_LABELS[portalView] || "文件中心";
  if (!title) return;
  if (portalView === "workbench") {
    title.textContent = "文件工作台";
    return;
  }
  if (portalView === "tasks") {
    title.textContent = "待办";
    return;
  }
  if (portalView === "departments") {
    title.textContent = "部门总览";
    return;
  }
  if (portalView === "special") {
    title.textContent = "文件专项看板";
    return;
  }
  if (portalView === "ledger") {
    title.textContent = "文件台账";
    return;
  }
  const department = getDepartmentFilterValue();
  title.textContent = department && department !== "all" ? department : "文件";
}

function setPortalView(view) {
  const next = String(view || "workbench");
  if (next === "departments" && !canUseDepartmentOverview()) return;
  if (next === "tasks" && (!currentSession || currentSession.role === "viewer")) return;
  if (next === "special" && !currentSession) return;
  if (next === "ledger" && currentSession?.role !== "admin") return;
  portalView = ["workbench", "workspace", "tasks", "departments", "special", "ledger"].includes(next) ? next : "workbench";
  setPortalActiveNavigation(portalView);
  updatePortalChrome();
  renderDocuments();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function syncPortalViewControls() {
  const statusStrip = $("statusStrip");
  const toolbar = document.querySelector(".toolbar");
  const dashboard = document.querySelector(".dashboard");
  const workbench = $("portalWorkbenchHome");
  const documentList = $("docList");
  const specialBoardView = $("specialBoardView");
  const ledgerView = $("adminLedgerView");
  const shell = document.querySelector(".shell");
  const canOverview = canUseDepartmentOverview();
  const isSpecial = portalView === "special";
  const isLedger = portalView === "ledger";
  const isWorkbench = portalView === "workbench";
  if (statusStrip) statusStrip.hidden = portalView !== "workspace";
  if (toolbar) toolbar.hidden = portalView === "departments" || isSpecial || isLedger || isWorkbench;
  if (workbench) workbench.hidden = !isWorkbench;
  if (documentList) documentList.hidden = isWorkbench || isLedger;
  if (dashboard) dashboard.hidden = isSpecial || isLedger;
  if (specialBoardView) specialBoardView.hidden = !isSpecial;
  if (ledgerView) ledgerView.hidden = !isLedger;
  if (shell) {
    shell.classList.toggle("special-view-active", isSpecial);
    shell.classList.toggle("ledger-view-active", isLedger);
  }
  if (isSpecial) ensureSpecialBoardFrame();
  if (isLedger) window.AdminLedger?.ensureLoaded();
  if ($("departmentFilter")) $("departmentFilter").hidden = !canOverview;
  if ($("scopeFilter")) $("scopeFilter").hidden = portalView === "tasks";
  if ($("statusFilter")) $("statusFilter").hidden = portalView === "tasks";
  if ($("capabilityFilter")) $("capabilityFilter").hidden = portalView === "tasks";
  syncCustomFilterSelects();
  updatePortalChrome();
}

function ensureSpecialBoardFrame({ reload = false } = {}) {
  const frame = $("specialBoardFrame");
  if (!frame) return;
  const target = `/special-board.html?embedded=portal&v=20260813-special-board-filecenter-v2`;
  if (reload || frame.dataset.loaded !== "1") {
    frame.src = reload ? `${target}&refresh=${Date.now()}` : target;
    frame.dataset.loaded = "1";
  }
}

function refreshPortalCurrentView() {
  if (portalView === "ledger") {
    window.AdminLedger?.refresh();
    return;
  }
  if (portalView === "special") {
    ensureSpecialBoardFrame({ reload: true });
    return;
  }
  fetchDocuments();
}

function mountEmbeddedPortalTools() {
  if (!document.body.classList.contains("portal-embedded")) return;
  const searchMount = document.querySelector(".workbench-metric-search-mount");
  const globalSearch = $("portalGlobalSearch");
  const searchControl = globalSearch?.closest(".top-search");
  if (searchMount && searchControl) {
    searchMount.append(searchControl);
    globalSearch.placeholder = "搜索文件，按回车查看";
  }
}

function initPortalShell() {
  try {
    document.body.classList.toggle("portal-embedded", window.self !== window.top);
  } catch (_) {
    document.body.classList.add("portal-embedded");
  }

  mountEmbeddedPortalTools();

  const shell = document.querySelector(".shell");
  const toggle = $("portalSidebarToggle");
  if (!shell || !toggle) return;
  let collapsed = false;
  try {
    collapsed = localStorage.getItem(PORTAL_SIDEBAR_STORAGE_KEY) === "1";
  } catch (_) {
  }
  setPortalSidebarCollapsed(collapsed);
  initCustomFilterSelects();
}

function setPortalSidebarCollapsed(collapsed) {
  const shell = document.querySelector(".shell");
  const toggle = $("portalSidebarToggle");
  const title = document.querySelector(".portal-sidebar-title");
  if (!shell || !toggle) return;
  const next = !!collapsed;
  shell.classList.toggle("sidebar-collapsed", next);
  const accessibleLabel = next ? "展开导航" : "收起导航";
  toggle.title = accessibleLabel;
  toggle.setAttribute("aria-label", accessibleLabel);
  toggle.setAttribute("aria-expanded", next ? "false" : "true");
  if (title) title.textContent = accessibleLabel;
}

function closeCustomFilterSelects(except = null) {
  document.querySelectorAll(".filter-select-shell.open").forEach((shell) => {
    if (shell === except) return;
    shell.classList.remove("open", "drop-up");
    const trigger = shell.querySelector(".filter-select-trigger");
    const menu = shell.querySelector(".filter-select-menu");
    if (trigger) trigger.setAttribute("aria-expanded", "false");
    if (menu) menu.hidden = true;
  });
}

function syncCustomFilterSelect(select) {
  const shell = select?.closest(".filter-select-shell");
  if (!select || !shell) return;
  const trigger = shell.querySelector(".filter-select-trigger");
  const value = shell.querySelector(".filter-select-value");
  const menu = shell.querySelector(".filter-select-menu");
  if (!trigger || !value || !menu) return;

  const selected = select.selectedOptions?.[0] || select.options?.[0];
  value.textContent = selected?.textContent || "请选择";
  trigger.disabled = !!select.disabled;
  trigger.title = select.title || selected?.textContent || "";
  shell.hidden = !!select.hidden;
  menu.innerHTML = Array.from(select.options || []).map((option, index) => `
    <button class="filter-select-option${option.selected ? " selected" : ""}" type="button"
      role="option" aria-selected="${option.selected ? "true" : "false"}"
      data-filter-option-index="${index}"${option.disabled ? " disabled" : ""}>
      ${portalIcon("check")}<span>${escapeHtml(option.textContent)}</span>
    </button>
  `).join("");

  menu.querySelectorAll("[data-filter-option-index]").forEach((optionButton) => {
    optionButton.addEventListener("click", () => {
      const option = select.options[Number(optionButton.dataset.filterOptionIndex)];
      if (!option || option.disabled) return;
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      syncCustomFilterSelect(select);
      closeCustomFilterSelects();
      trigger.focus();
    });
  });
}

function openCustomFilterSelect(select) {
  const shell = select?.closest(".filter-select-shell");
  if (!select || !shell || select.disabled) return;
  const trigger = shell.querySelector(".filter-select-trigger");
  const menu = shell.querySelector(".filter-select-menu");
  if (!trigger || !menu) return;
  const opening = !shell.classList.contains("open");
  closeCustomFilterSelects(opening ? shell : null);
  shell.classList.toggle("open", opening);
  trigger.setAttribute("aria-expanded", opening ? "true" : "false");
  menu.hidden = !opening;
  if (!opening) return;
  const rect = trigger.getBoundingClientRect();
  shell.classList.toggle("drop-up", window.innerHeight - rect.bottom < 240 && rect.top > 240);
  const selected = menu.querySelector(".filter-select-option.selected") || menu.querySelector(".filter-select-option");
  selected?.scrollIntoView({ block: "nearest" });
}

function enhanceFilterSelect(select) {
  if (!select || select.dataset.customFilterReady === "1") return;
  select.dataset.customFilterReady = "1";
  const shell = document.createElement("div");
  shell.className = "filter-select-shell";
  shell.dataset.filterSelect = select.id;
  select.parentNode.insertBefore(shell, select);
  shell.appendChild(select);
  select.classList.add("filter-select-native");

  const trigger = document.createElement("button");
  trigger.className = "filter-select-trigger";
  trigger.type = "button";
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  trigger.innerHTML = '<span class="filter-select-value"></span><svg class="portal-icon filter-select-chevron"><use href="#icon-chevron-down"/></svg>';
  shell.appendChild(trigger);

  const menu = document.createElement("div");
  menu.className = "filter-select-menu";
  menu.id = `${select.id}Menu`;
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  trigger.setAttribute("aria-controls", menu.id);
  shell.appendChild(menu);

  trigger.addEventListener("click", () => openCustomFilterSelect(select));
  trigger.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!shell.classList.contains("open")) openCustomFilterSelect(select);
    const options = Array.from(menu.querySelectorAll(".filter-select-option:not(:disabled)"));
    if (!options.length) return;
    const activeIndex = options.indexOf(document.activeElement);
    let nextIndex = activeIndex;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = options.length - 1;
    else if (event.key === "ArrowDown") nextIndex = Math.min(options.length - 1, activeIndex < 0 ? 0 : activeIndex + 1);
    else nextIndex = Math.max(0, activeIndex < 0 ? options.length - 1 : activeIndex - 1);
    options[nextIndex]?.focus();
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCustomFilterSelects();
      trigger.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const options = Array.from(menu.querySelectorAll(".filter-select-option:not(:disabled)"));
    const current = options.indexOf(document.activeElement);
    let next = current;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else if (event.key === "ArrowDown") next = Math.min(options.length - 1, current + 1);
    else next = Math.max(0, current - 1);
    options[next]?.focus();
  });
  select.addEventListener("change", () => syncCustomFilterSelect(select));
  new MutationObserver(() => syncCustomFilterSelect(select)).observe(select, {
    attributes: true,
    childList: true,
    subtree: true,
  });
  syncCustomFilterSelect(select);
}

function initCustomFilterSelects() {
  CUSTOM_FILTER_SELECT_IDS.forEach((id) => enhanceFilterSelect($(id)));
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".filter-select-shell")) closeCustomFilterSelects();
  });
}

function syncCustomFilterSelects() {
  CUSTOM_FILTER_SELECT_IDS.forEach((id) => syncCustomFilterSelect($(id)));
}

function updateIdentityLine() {
  const line = $("identityLine");
  if (!currentSession) {
    if (line) line.textContent = "未登录";
    return;
  }
  const name = currentSession.displayName || currentSession.username;
  const department = currentSession.department || roleLabel(currentSession.role);
  if (line) line.textContent = `${name} · ${department}`;
  if ($("portalAccountAvatar")) $("portalAccountAvatar").textContent = String(name || "A").trim().slice(0, 1).toUpperCase();
  if ($("portalAccountName")) $("portalAccountName").textContent = name;
  if ($("portalAccountDepartment")) $("portalAccountDepartment").textContent = department;
  if ($("portalAccountMenuName")) $("portalAccountMenuName").textContent = name;
  if ($("portalAccountMenuMeta")) $("portalAccountMenuMeta").textContent = `${currentSession.username} · ${department}`;
}

function getDepartmentFilterValue() {
  const select = $("departmentFilter");
  return select ? select.value : "all";
}

function canUseDepartmentOverview() {
  return !!currentSession && (currentSession.role === "admin" || !!currentSession.documentViewAll);
}

function sortDepartmentNames(values) {
  return Array.from(new Set(Array.from(values || []).map((value) => String(value || "").trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
}

function deriveLevelTwoDepartments(depts, deptOrg) {
  const source = sortDepartmentNames(depts);
  const org = deptOrg && typeof deptOrg === "object" ? deptOrg : {};
  const levelTwo = source.filter((department) => {
    const info = org[department] || {};
    const level = Number(info.level || 0);
    const parent = String(info.parent || "").trim();
    return level === 2 || (!level && !!parent);
  });
  return levelTwo.length ? levelTwo : source;
}

function getDocumentDepartments() {
  const set = new Set();
  documentsCache.forEach((item) => {
    if (item && item.department) set.add(String(item.department).trim());
  });
  return sortDepartmentNames(set);
}

function getAvailableDepartments() {
  if (specialBoardOrgCache.accountDepartments.length) {
    return specialBoardOrgCache.accountDepartments.slice();
  }
  if (specialBoardOrgCache.depts.length) {
    return deriveLevelTwoDepartments(specialBoardOrgCache.depts, specialBoardOrgCache.deptOrg);
  }
  return getDocumentDepartments();
}

function isKnownAccountDepartment(department) {
  const value = String(department || "").trim();
  if (!value) return false;
  return getAvailableDepartments().includes(value);
}

async function fetchSpecialBoardOrgMeta() {
  if (!currentSession) {
    specialBoardOrgCache = { loaded: false, depts: [], deptOrg: {}, accountDepartments: [] };
    return specialBoardOrgCache;
  }

  try {
    const response = await fetch("/api/special-board/meta", {
      credentials: "include",
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(data.error || "读取文件专项组织架构失败");

    const deptOrg = data.deptOrg && typeof data.deptOrg === "object" ? data.deptOrg : {};
    const depts = sortDepartmentNames(Array.isArray(data.depts) ? data.depts : []);
    const accountDepartments = sortDepartmentNames(
      Array.isArray(data.accountDepartments) && data.accountDepartments.length
        ? data.accountDepartments
        : deriveLevelTwoDepartments(depts, deptOrg)
    );

    specialBoardOrgCache = {
      loaded: true,
      depts,
      deptOrg,
      accountDepartments,
    };
  } catch (_) {
    specialBoardOrgCache = {
      loaded: true,
      depts: getDocumentDepartments(),
      deptOrg: {},
      accountDepartments: getDocumentDepartments(),
    };
  }
  return specialBoardOrgCache;
}

function syncDepartmentFilterOptions() {
  const select = $("departmentFilter");
  if (!select) return;
  const previous = select.value || "all";
  const departments = getAvailableDepartments();
  const canOverview = canUseDepartmentOverview();

  const options = ['<option value="all">全部部门</option>'];
  departments.forEach((department) => {
    options.push(`<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`);
  });
  select.innerHTML = options.join("");
  select.disabled = !canOverview;
  select.title = canOverview ? "按部门筛选文档工作台" : "仅管理员或全览账号可按部门筛选";

  if (canOverview && pendingDepartmentFromUrl && departments.includes(pendingDepartmentFromUrl)) {
    select.value = pendingDepartmentFromUrl;
    pendingDepartmentFromUrl = "";
  } else if (canOverview && departments.includes(previous)) {
    select.value = previous;
  } else {
    select.value = "all";
  }
}

function renderHero() {
  const heroText = $("heroText");
  if (!currentSession) {
    heroText.textContent = "16 个部门统一在系统内起草、提交和跟踪流程文件，管理员集中审核。";
    return;
  }

  if (currentSession.role === "admin") {
    heroText.textContent = "当前为管理员视角，可集中查看待审核文件、退回修改或审核通过。";
    return;
  }

  heroText.textContent = `${currentSession.department || "所属部门"} 当前已登录，可新建文件、保存并提交管理员审核。`;
}

function renderAccountCard() {
  const accountCard = $("accountCard");
  const sessionArea = $("sessionArea");
  const adminUsersCard = $("adminUsersCard");
  const onlineSessionsCard = $("onlineSessionsCard");
  const aiAdminCard = $("aiAdminCard");
  const settingsBtn = $("settingsBtn");
  updateIdentityLine();

  if (!currentSession) {
    if (accountCard) accountCard.innerHTML = "<strong>未登录</strong><p>请先登录后访问文档库和审核功能。</p>";
    if (sessionArea) sessionArea.innerHTML = '<div class="empty">登录后可查看个人工作区。</div>';
    if (adminUsersCard) adminUsersCard.hidden = true;
    if (onlineSessionsCard) onlineSessionsCard.hidden = true;
    if (aiAdminCard) aiAdminCard.hidden = true;
    if (settingsBtn) settingsBtn.hidden = true;
    return;
  }

  if (accountCard) accountCard.innerHTML = `
    <strong>${escapeHtml(currentSession.displayName)}</strong>
    <p>${escapeHtml(currentSession.username)} · ${escapeHtml(roleLabel(currentSession.role))}</p>
    <p>${escapeHtml(currentSession.department || "未分配部门")}</p>
    ${currentSession.passwordChangeRequired ? '<p style="color:#b45309;">当前账号仍使用初始密码，请联系管理员重置。</p>' : ""}
  `;

  if (sessionArea) sessionArea.innerHTML = `
    <div class="session-card">
      <div class="list-card">
        <strong>当前身份</strong>
        <p>${escapeHtml(currentSession.displayName)}</p>
        <p>${escapeHtml(currentSession.department || "未分配部门")}</p>
        <p>${escapeHtml(roleLabel(currentSession.role))}</p>
        ${currentSession.passwordChangeRequired ? '<p style="color:#b45309;">建议尽快完成密码重置。</p>' : ""}
      </div>
    </div>
  `;

  if (adminUsersCard) adminUsersCard.hidden = currentSession.role !== "admin";
  if (onlineSessionsCard) onlineSessionsCard.hidden = currentSession.role !== "admin";
  if (aiAdminCard) aiAdminCard.hidden = currentSession.role !== "admin";
  if (settingsBtn) settingsBtn.hidden = true;
  if (currentSession.role === "admin") {
    loadOnlineSessions();
    loadAiConfig();
  }
}

function updateStats() {
  const items = currentSession ? getFilteredDocuments({ ignoreStatus: true }) : [];
  $("docCount").textContent = String(items.length);
  $("editCount").textContent = String(items.filter((item) => item.canEdit).length);
  $("pendingCount").textContent = String(items.filter((item) => item.workflow?.status === "submitted").length);
  if ($("draftCount")) $("draftCount").textContent = String(items.filter((item) => (item.workflow?.status || "draft") === "draft").length);
  if ($("returnedCount")) $("returnedCount").textContent = String(items.filter((item) => item.workflow?.status === "returned").length);
  $("approvedCount").textContent = String(items.filter((item) => item.workflow?.status === "approved").length);
  document.querySelectorAll("[data-quick-status]").forEach((button) => {
    button.classList.toggle("active", button.getAttribute("data-quick-status") === $("statusFilter").value);
  });
}

function updateDocumentListHead({ visible, title, meta } = {}) {
  const head = $("documentListHead");
  if (!head) return;
  head.hidden = !visible;
  if (!visible) return;
  const titleEl = $("documentListTitle");
  const metaEl = $("documentListMeta");
  if (titleEl) titleEl.textContent = title || "文件列表";
  if (metaEl) metaEl.textContent = meta || "当前筛选结果。";
}

function updateDepartmentBackButton() {
  const button = $("departmentBackBtn");
  if (!button) return;
  const show = canUseDepartmentOverview() && getDepartmentFilterValue() !== "all";
  button.hidden = !show;
}

function getFilteredDocuments({ ignoreStatus = false } = {}) {
  const keyword = $("searchInput").value.trim().toLowerCase();
  const department = getDepartmentFilterValue();
  const scope = $("scopeFilter").value;
  const status = $("statusFilter").value;
  const capability = $("capabilityFilter").value;

  return documentsCache.filter((item) => {
    const matchedKeyword =
      !keyword ||
      `${item.id} ${item.title} ${item.docNo} ${item.owner} ${item.department} ${item.updatedBy}`
        .toLowerCase()
        .includes(keyword);

    const matchedScope = scope === "all" || item.access?.level === scope;
    const matchedStatus = ignoreStatus || status === "all" || item.workflow?.status === status;
    const matchedDepartment = department === "all" || String(item.department || "").trim() === department;
    const matchedCapability =
      capability === "all" ||
      (capability === "edit" && item.canEdit) ||
      (capability === "view" && !item.canEdit);

    return matchedKeyword && matchedScope && matchedStatus && matchedDepartment && matchedCapability;
  });
}

function getTaskDocuments() {
  const items = getFilteredDocuments({ ignoreStatus: true });
  if (currentSession?.role === "admin") {
    return items.filter((item) => item.canReview || item.workflow?.status === "submitted");
  }
  if (currentSession?.role === "viewer") return [];
  return items.filter((item) => item.canSubmit && ["draft", "returned"].includes(item.workflow?.status || "draft"));
}

function getDocumentsByDepartment(department) {
  const currentDepartment = getDepartmentFilterValue();
  const select = $("departmentFilter");
  if (select) select.value = department;
  const items = getFilteredDocuments();
  if (select) select.value = currentDepartment;
  return items;
}

function openDepartmentDetail(department) {
  const select = $("departmentFilter");
  if (!select || !department) return;
  select.value = department;
  portalView = "workspace";
  setPortalActiveNavigation("workspace");
  renderDocuments();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString("zh-CN") : "-";
}

function formatWorkbenchDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

function workbenchStatusIcon(status) {
  if (status === "submitted") return "clock";
  if (status === "draft") return "edit";
  if (status === "returned") return "return";
  if (status === "approved") return "check-circle";
  return "files";
}

function getWorkbenchTasks() {
  if (!currentSession) return [];
  if (currentSession.role === "admin") {
    return documentsCache.filter((item) => item.canReview || item.workflow?.status === "submitted");
  }
  if (currentSession.role === "viewer") {
    return documentsCache.filter((item) => item.workflow?.status === "approved");
  }
  return documentsCache.filter((item) => item.canSubmit && ["draft", "returned"].includes(item.workflow?.status || "draft"));
}

function renderWorkbenchDocuments(items, emptyText, limit = 7) {
  if (!items.length) return `<div class="workbench-empty">${escapeHtml(emptyText)}</div>`;
  return items.slice(0, limit).map((item) => `
    <button class="workbench-file-row" type="button" data-workbench-document="${escapeHtml(item.id)}">
      <span class="workbench-file-icon">${portalIcon(isOfficeDocumentItem(item) ? "template" : "file")}</span>
      <span class="workbench-file-copy">
        <strong>${escapeHtml(item.title || item.id)}</strong>
        <small>${escapeHtml(item.docNo || "未填写文号")} · ${escapeHtml(item.department || "未分配部门")}</small>
      </span>
      <span class="workbench-file-status ${statusBadgeClass(item.workflow?.status || "draft")}">${escapeHtml(statusLabel(item.workflow?.status || "draft"))}</span>
      <time>${escapeHtml(formatWorkbenchDate(item.updatedAt))}</time>
    </button>
  `).join("");
}

function renderWorkbenchAnnouncements() {
  const mount = $("workbenchAnnouncements");
  if (!mount) return;
  const items = Array.isArray(platformAnnouncements) ? platformAnnouncements : [];
  const count = $("platformAnnouncementCount");
  if (count) count.textContent = String(items.length);
  mount.innerHTML = items.length ? items.map((item, index) => `
    <article class="workbench-announcement ${index === 0 ? "latest" : ""}">
      <div class="workbench-announcement-version">
        <strong>${escapeHtml(item.version || "更新")}</strong>
        <time>${escapeHtml(item.date || "")}</time>
      </div>
      <div>
        <h4>${escapeHtml(item.title || "平台更新")}</h4>
        ${Array.isArray(item.changes)
          ? `<ul>${item.changes.map((change) => `<li>${escapeHtml(change)}</li>`).join("")}</ul>`
          : `<p>${escapeHtml(item.summary || "")}</p>`}
      </div>
    </article>
  `).join("") : '<div class="workbench-empty">暂无平台公告</div>';
}

function renderWorkbenchAnnouncementPreview() {
  const mount = $("workbenchAnnouncementPreview");
  if (!mount) return;
  const items = Array.isArray(platformAnnouncements) ? platformAnnouncements : [];
  const previewItems = currentSession?.role === "editor" ? items.slice(0, 3) : items;
  mount.innerHTML = previewItems.length ? previewItems.map((item) => `
    <button class="workbench-announcement-preview-row" type="button" data-open-announcements>
      <strong>${escapeHtml(item.version || "更新")}</strong>
      <span>${escapeHtml(item.title || "平台更新")}</span>
      <time>${escapeHtml(item.date || "")}</time>
    </button>
  `).join("") : '<div class="workbench-empty">暂无平台公告</div>';
  mount.querySelectorAll("[data-open-announcements]").forEach((button) => {
    button.addEventListener("click", openPlatformAnnouncements);
  });
}

function openPlatformAnnouncements() {
  const overlay = $("platformAnnouncementOverlay");
  if (!overlay) return;
  renderWorkbenchAnnouncements();
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
}

function closePlatformAnnouncements() {
  const overlay = $("platformAnnouncementOverlay");
  if (!overlay) return;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
}

function formatPortalMessageDate(value) {
  const date = new Date(value || "");
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function portalMessageScopeLabel() {
  return "仅本人和管理员可见";
}

function renderPortalMessages() {
  const list = $("portalMessageList");
  const composer = $("portalMessageComposer");
  const count = $("portalMessageCount");
  if (count) count.textContent = String(portalMessages.length);
  const canCreate = Boolean(portalMessageMeta.canCreate);
  if (composer) composer.hidden = !canCreate;
  if (!list) return;
  if (portalMessageLoadError) {
    list.innerHTML = `
      <div class="portal-message-empty is-error">
        ${portalIcon("message")}
        <strong>留言读取失败</strong>
        <span>${escapeHtml(portalMessageLoadError)}</span>
        <button class="portal-action" type="button" data-message-retry>重新读取</button>
      </div>
    `;
    return;
  }
  if (!portalMessages.length) {
    const emptyHint = currentSession?.role === "admin"
      ? "账号提交的意见会显示在这里"
      : (canCreate ? "可在上方提交第一条意见" : "");
    list.innerHTML = `
      <div class="portal-message-empty">
        ${portalIcon("message")}
        <strong>暂无留言</strong>
        ${emptyHint ? `<span>${escapeHtml(emptyHint)}</span>` : ""}
      </div>
    `;
    return;
  }
  list.innerHTML = portalMessages.map((message) => {
    const replies = Array.isArray(message.replies) ? message.replies : [];
    return `
      <article class="portal-message-item" data-message-id="${escapeHtml(message.id)}">
        <header class="portal-message-meta">
          <div><strong>${escapeHtml(message.author || message.authorName)}</strong><time>${escapeHtml(formatPortalMessageDate(message.createdAt))}</time></div>
          <span class="portal-message-scope">${escapeHtml(portalMessageScopeLabel(message.visibility))}</span>
        </header>
        <div class="portal-message-text">${message.emoji ? `<span>${escapeHtml(message.emoji)}</span>` : ""}${escapeHtml(message.text)}</div>
        <div class="portal-message-actions">
          <button type="button" data-message-reply-toggle>${portalIcon("reply")}<span>回复 ${replies.length}</span></button>
          ${message.canDelete ? `<button type="button" data-message-delete class="danger">${portalIcon("delete")}<span>删除</span></button>` : ""}
        </div>
        <div class="portal-message-replies">
          ${replies.map((reply) => `
            <div class="portal-message-reply" data-reply-id="${escapeHtml(reply.id)}">
              <p><strong>${escapeHtml(reply.author || reply.authorName)}</strong><span>${reply.emoji ? `${escapeHtml(reply.emoji)} ` : ""}${escapeHtml(reply.text)}</span></p>
              <time>${escapeHtml(formatPortalMessageDate(reply.createdAt))}</time>
              ${reply.canDelete ? `<button type="button" data-reply-delete title="删除回复" aria-label="删除回复">${portalIcon("close")}</button>` : ""}
            </div>
          `).join("")}
        </div>
        <div class="portal-message-reply-form" hidden>
          <textarea rows="2" maxlength="1000" placeholder="回复留言"></textarea>
          <div><button class="ghost" type="button" data-message-reply-cancel>取消</button><button class="portal-action primary" type="button" data-message-reply-submit>回复</button></div>
        </div>
      </article>
    `;
  }).join("");
}

async function fetchPortalMessages() {
  if (!currentSession) return;
  portalMessageLoadError = "";
  try {
    const response = await fetch("/api/portal/messages", { credentials: "include", cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "读取留言失败");
    portalMessages = Array.isArray(data.items) ? data.items : [];
    portalMessageMeta = {
      canCreate: Boolean(data.canCreate),
    };
    renderPortalMessages();
  } catch (error) {
    portalMessages = [];
    portalMessageLoadError = error.message || "读取留言失败";
    renderPortalMessages();
    showToast(portalMessageLoadError);
  }
}

function openPortalMessages() {
  if (!currentSession) {
    openLogin();
    return;
  }
  const overlay = $("portalMessageOverlay");
  if (!overlay) return;
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  fetchPortalMessages();
}

function closePortalMessages() {
  const overlay = $("portalMessageOverlay");
  if (!overlay) return;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
}

async function requestPortalMessage(url, options = {}) {
  const response = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "操作失败");
  return data;
}

async function publishPortalMessage() {
  const input = $("portalMessageInput");
  const text = input?.value.trim() || "";
  if (!text) {
    showToast("请输入留言内容");
    input?.focus();
    return;
  }
  try {
    await requestPortalMessage("/api/portal/messages", {
      method: "POST",
      body: JSON.stringify({ text }),
    });
    input.value = "";
    await fetchPortalMessages();
    showToast("意见已提交");
  } catch (error) {
    showToast(error.message || "提交意见失败");
  }
}

async function handlePortalMessageAction(event) {
  if (event.target.closest("[data-message-retry]")) {
    await fetchPortalMessages();
    return;
  }
  const item = event.target.closest("[data-message-id]");
  if (!item) return;
  const messageId = item.getAttribute("data-message-id");
  const encodeId = encodeURIComponent(messageId);
  const replyForm = item.querySelector(".portal-message-reply-form");
  if (event.target.closest("[data-message-reply-toggle]")) {
    replyForm.hidden = !replyForm.hidden;
    if (!replyForm.hidden) replyForm.querySelector("textarea")?.focus();
    return;
  }
  if (event.target.closest("[data-message-reply-cancel]")) {
    replyForm.hidden = true;
    return;
  }
  try {
    if (event.target.closest("[data-message-like]")) {
      await requestPortalMessage(`/api/portal/messages/${encodeId}/like`, { method: "POST", body: "{}" });
    } else if (event.target.closest("[data-message-reply-submit]")) {
      const textarea = replyForm.querySelector("textarea");
      const text = textarea?.value.trim() || "";
      if (!text) {
        showToast("请输入回复内容");
        textarea?.focus();
        return;
      }
      await requestPortalMessage(`/api/portal/messages/${encodeId}/replies`, { method: "POST", body: JSON.stringify({ text }) });
    } else if (event.target.closest("[data-reply-delete]")) {
      const replyId = event.target.closest("[data-reply-id]")?.getAttribute("data-reply-id");
      if (!replyId) return;
      await requestPortalMessage(`/api/portal/messages/${encodeId}/replies/${encodeURIComponent(replyId)}`, { method: "DELETE" });
    } else if (event.target.closest("[data-message-delete]")) {
      await requestPortalMessage(`/api/portal/messages/${encodeId}`, { method: "DELETE" });
    } else {
      return;
    }
    await fetchPortalMessages();
  } catch (error) {
    showToast(error.message || "留言操作失败");
  }
}

function closeWorkspaceSwitcher() {
  const switcher = $("portalWorkspaceSwitcher");
  const trigger = $("portalWorkspaceTrigger");
  if (switcher) switcher.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

function toggleWorkspaceSwitcher() {
  const switcher = $("portalWorkspaceSwitcher");
  const trigger = $("portalWorkspaceTrigger");
  if (!switcher || !trigger) return;
  const nextOpen = switcher.hidden;
  switcher.hidden = !nextOpen;
  trigger.setAttribute("aria-expanded", nextOpen ? "true" : "false");
}

function closePortalAccountMenu() {
  const menu = $("portalAccountMenu");
  const trigger = $("portalAccountTrigger");
  if (menu) menu.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

function togglePortalAccountMenu() {
  const menu = $("portalAccountMenu");
  const trigger = $("portalAccountTrigger");
  if (!menu || !trigger) return;
  const opening = menu.hidden;
  menu.hidden = !opening;
  trigger.setAttribute("aria-expanded", opening ? "true" : "false");
}

function closeWorkbenchDatePopover() {
  const popover = $("workbenchTaskDatePopover");
  const trigger = $("workbenchTaskDateTrigger");
  if (popover) popover.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
  closeWorkbenchTaskDepartmentMenu();
}

function openWorkbenchDatePopover() {
  const popover = $("workbenchTaskDatePopover");
  const trigger = $("workbenchTaskDateTrigger");
  if (!popover || !trigger) return;
  if ($("workbenchTaskStartDate")) $("workbenchTaskStartDate").value = workbenchTaskDateRange.start;
  if ($("workbenchTaskEndDate")) $("workbenchTaskEndDate").value = workbenchTaskDateRange.end;
  syncWorkbenchTaskDepartmentOptions();
  popover.hidden = false;
  trigger.setAttribute("aria-expanded", "true");
}

function syncWorkbenchTaskDepartmentOptions() {
  const mount = $("workbenchTaskDepartmentOptions");
  const all = $("workbenchTaskDepartmentAll");
  if (!mount || !all) return;
  const departments = sortDepartmentNames(
    workbenchTaskAvailableDepartments.length ? workbenchTaskAvailableDepartments : getDocumentDepartments()
  );
  workbenchTaskDepartments = workbenchTaskDepartments.filter((department) => departments.includes(department));
  const selected = new Set(workbenchTaskDepartments);
  mount.innerHTML = departments.map((department) => `
    <label class="workbench-department-option">
      <input type="checkbox" data-task-department value="${escapeHtml(department)}" ${selected.has(department) ? "checked" : ""}>
      <span>${escapeHtml(department)}</span>
    </label>
  `).join("");
  all.checked = selected.size === 0;
  updateWorkbenchDepartmentSummary();
}

function getSelectedWorkbenchTaskDepartments() {
  return Array.from(document.querySelectorAll("[data-task-department]:checked"))
    .map((input) => input.value)
    .filter(Boolean);
}

function updateWorkbenchDepartmentSummary(departments = getSelectedWorkbenchTaskDepartments()) {
  const summary = $("workbenchTaskDepartmentSummary");
  if (!summary) return;
  if (!departments.length) summary.textContent = "全部部门";
  else if (departments.length === 1) summary.textContent = departments[0];
  else summary.textContent = `已选 ${departments.length} 个部门`;
}

function closeWorkbenchTaskDepartmentMenu() {
  const menu = $("workbenchTaskDepartmentMenu");
  const trigger = $("workbenchTaskDepartmentTrigger");
  if (menu) menu.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

function toggleWorkbenchTaskDepartmentMenu() {
  const menu = $("workbenchTaskDepartmentMenu");
  const trigger = $("workbenchTaskDepartmentTrigger");
  if (!menu || !trigger) return;
  const opening = menu.hidden;
  menu.hidden = !opening;
  trigger.setAttribute("aria-expanded", opening ? "true" : "false");
}

function workbenchPresetRange(preset, now = new Date()) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  if (preset === "this-month") {
    start.setDate(1);
  } else {
    const weekday = start.getDay() || 7;
    start.setDate(start.getDate() - weekday + 1);
    if (preset === "last-week") {
      start.setDate(start.getDate() - 7);
      end.setTime(start.getTime());
      end.setDate(end.getDate() + 6);
    }
  }
  return { start: formatDateInputValue(start), end: formatDateInputValue(end) };
}

function formatDateInputValue(date) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDefaultWorkbenchDateRange(now = new Date()) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  const weekday = start.getDay() || 7;
  start.setDate(start.getDate() - weekday + 1);
  return { start: formatDateInputValue(start), end: formatDateInputValue(end) };
}

function formatWorkbenchDateRange(range = workbenchTaskDateRange) {
  const format = (value) => {
    const [year, month, day] = String(value || "").split("-");
    return year && month && day ? `${month}/${day}` : "-";
  };
  return `${format(range.start)} - ${format(range.end)}`;
}

function renderWorkbenchTaskCompletion() {
  const mount = $("workbenchTaskCompletion");
  if (!mount) return;
  if (currentSession?.role === "editor") {
    mount.classList.add("is-empty");
    mount.innerHTML = "";
    return;
  }
  const definitions = [
    ["drafted", "起草", "file"],
    ["submitted", "提交", "send"],
    ["reviewed", "我的审核", "review"],
    ["returned", "我的退回", "return"],
    ["approved", "我的批准", "check-circle"],
  ];
  const events = workbenchTaskActivity.events || {};
  const totals = workbenchTaskActivity.totals || {};
  const groups = definitions.map(([key, label, icon]) => {
    const entries = Array.isArray(events[key]) ? events[key] : [];
    const list = entries.length ? entries.map((entry) => `
      <button class="workbench-task-event" type="button" data-task-document="${escapeHtml(entry.id)}" title="${escapeHtml(entry.department)} · ${escapeHtml(entry.title)}">
        <span class="workbench-task-event-title">${escapeHtml(entry.title || entry.id)}</span>
        <span class="workbench-task-event-department">${escapeHtml(entry.department || "未分配部门")}</span>
        <time>${escapeHtml(String(entry.at || "").slice(5, 10).replace("-", "/"))}</time>
      </button>
    `).join("") : '<div class="workbench-task-group-empty">暂无记录</div>';
    return `
      <section class="workbench-task-group ${key}">
        <header>${portalIcon(icon)}<strong>${escapeHtml(label)}</strong><b>${Number(totals[key] || 0)}</b></header>
        <div class="workbench-task-event-list">${list}</div>
      </section>
    `;
  }).join("");
  const hasEvents = definitions.some(([key]) => Array.isArray(events[key]) && events[key].length);
  mount.classList.toggle("is-empty", !hasEvents);
  mount.innerHTML = `<div class="workbench-task-groups">${groups}</div>`;
  mount.querySelectorAll("[data-task-document]").forEach((button) => {
    button.addEventListener("click", () => openDocumentDetail(button.getAttribute("data-task-document")));
  });
  const label = $("workbenchTaskDateLabel");
  if (label) {
    const departmentLabel = workbenchTaskDepartments.length === 1
      ? ` · ${workbenchTaskDepartments[0]}`
      : workbenchTaskDepartments.length > 1
        ? ` · ${workbenchTaskDepartments.length}个部门`
        : "";
    label.textContent = `${formatWorkbenchDateRange()}${departmentLabel}`;
  }
}

async function fetchWorkbenchTaskActivity() {
  if (!currentSession) return;
  if (currentSession.role === "editor") {
    renderWorkbenchTaskCompletion();
    return;
  }
  const token = ++workbenchTaskActivityRequest;
  const params = new URLSearchParams({ start: workbenchTaskDateRange.start, end: workbenchTaskDateRange.end });
  workbenchTaskDepartments.forEach((department) => params.append("department", department));
  try {
    const response = await fetch(`/api/portal/activity?${params.toString()}`, { credentials: "include" });
    const data = await response.json();
    if (token !== workbenchTaskActivityRequest) return;
    if (!response.ok) throw new Error(data.error || "读取任务统计失败");
    workbenchTaskActivity = {
      items: Array.isArray(data.items) ? data.items : [],
      events: data.events || { drafted: [], submitted: [], reviewed: [], returned: [], approved: [] },
      totals: data.totals || { drafted: 0, submitted: 0, reviewed: 0, returned: 0, approved: 0 },
    };
    workbenchTaskAvailableDepartments = Array.isArray(data.availableDepartments) ? data.availableDepartments : [];
    renderWorkbenchTaskCompletion();
  } catch (error) {
    if (token !== workbenchTaskActivityRequest) return;
    workbenchTaskActivity = {
      items: [],
      events: { drafted: [], submitted: [], reviewed: [], returned: [], approved: [] },
      totals: { drafted: 0, submitted: 0, reviewed: 0, returned: 0, approved: 0 },
    };
    renderWorkbenchTaskCompletion();
    showToast(error.message || "读取任务统计失败");
  }
}

function renderWorkbenchAnalytics(items) {
  const mount = $("workbenchAnalytics");
  if (!mount) return;
  const statusRows = [
    ["draft", "草稿"],
    ["submitted", "待审核"],
    ["returned", "已退回"],
    ["approved", "已发布"],
  ].map(([status, label]) => ({
    status,
    label,
    count: items.filter((item) => (item.workflow?.status || "draft") === status).length,
  }));
  const max = Math.max(1, ...statusRows.map((row) => row.count));
  mount.innerHTML = statusRows.map((row) => `
    <button class="workbench-bar-row" type="button" data-workbench-status="${row.status}">
      <span class="workbench-bar-label">${portalIcon(workbenchStatusIcon(row.status))}<span>${row.label}</span></span>
      <span class="workbench-bar-track"><i style="width:${Math.max(row.count ? 8 : 0, Math.round(row.count / max * 100))}%"></i></span>
      <strong>${row.count}</strong>
    </button>
  `).join("");
}

function renderWorkbenchDepartmentAnalytics(items) {
  const mount = $("workbenchDepartmentAnalytics");
  if (!mount) return;
  if (currentSession?.role === "editor") {
    mount.innerHTML = "";
    return;
  }
  const departments = canUseDepartmentOverview()
    ? getAvailableDepartments()
    : sortDepartmentNames([...new Set(items.map((item) => item.department).filter(Boolean))]);
  const rows = departments.map((department) => {
    const departmentItems = items.filter((item) => item.department === department);
    const count = (status) => departmentItems.filter((item) => (item.workflow?.status || "draft") === status).length;
    return {
      department,
      total: departmentItems.length,
      approved: count("approved"),
      submitted: count("submitted"),
      draft: count("draft"),
      returned: count("returned"),
    };
  });
  const max = Math.max(1, ...rows.map((row) => row.total));
  mount.style.setProperty("--department-count", String(Math.max(1, rows.length)));
  mount.innerHTML = rows.map((row) => {
    const height = row.total ? Math.max(12, Math.round(row.total / max * 100)) : 3;
    const barHeight = (value) => value ? Math.max(12, Math.round(value / max * 100)) : 0;
    const statusBar = (key, label, value) => `
      <i class="${key} ${value ? "" : "is-zero"}" title="${label} ${value}" style="height:${barHeight(value)}%"><b>${value}</b></i>
    `;
    const action = canUseDepartmentOverview() ? ` data-workbench-department="${escapeHtml(row.department)}"` : "";
    return `
      <button class="workbench-department-column" type="button"${action} title="${escapeHtml(row.department)}：${row.total} 份文件">
        <span class="workbench-department-stage">
          <span class="workbench-department-total" style="height:${height}%">${row.total ? `<em>${row.total}</em>` : ""}</span>
          <span class="workbench-department-stack">
            ${statusBar("approved", "已发布", row.approved)}
            ${statusBar("submitted", "待审核", row.submitted)}
            ${statusBar("draft", "草稿", row.draft)}
            ${statusBar("returned", "已退回", row.returned)}
          </span>
        </span>
        <strong>${escapeHtml(row.department)}</strong>
      </button>
    `;
  }).join("") || '<div class="workbench-empty">暂无部门数据</div>';
}

function renderPortalWorkbench() {
  const root = $("portalWorkbenchHome");
  if (!root || !currentSession) return;
  const items = documentsCache.slice();
  const tasks = getWorkbenchTasks();
  const recent = [...items].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  const drafts = items.filter((item) => (item.workflow?.status || "draft") === "draft").length;
  const pending = items.filter((item) => item.workflow?.status === "submitted").length;
  const returned = items.filter((item) => item.workflow?.status === "returned").length;
  const approved = items.filter((item) => item.workflow?.status === "approved").length;
  const departmentAccount = currentSession.role === "editor";
  const taskTitle = currentSession.role === "admin"
    ? "待审核"
    : currentSession.role === "viewer"
      ? "最近发布"
      : "需要我处理";
  const departmentHeading = $("departmentWorkbenchHeading");
  if (departmentHeading) departmentHeading.hidden = !departmentAccount;
  if (departmentAccount && $("departmentWorkbenchName")) {
    $("departmentWorkbenchName").textContent = `${currentSession.department || "当前部门"}工作台`;
  }

  $("workbenchMetricTotalLabel").textContent = departmentAccount ? "全部文件" : "可见文件";
  $("workbenchMetricPendingLabel").textContent = departmentAccount ? "审核中" : "待审核";
  $("workbenchMetricDraftLabel").textContent = departmentAccount ? "待续写" : "草稿";
  $("workbenchMetricReturnedLabel").textContent = departmentAccount ? "需修改" : "已退回";
  $("workbenchMetricPublishedLabel").textContent = departmentAccount ? "已发布 / 全部" : "已发布";
  $("workbenchAnalyticsTitle").textContent = departmentAccount ? "文件流转" : "状态分布";
  $("workbenchProgressTitle").textContent = departmentAccount ? "流程队列" : "任务进展";
  $("workbenchTaskDateFilter").hidden = departmentAccount;
  $("workbenchDepartmentTitle").textContent = departmentAccount ? "部门运行概览" : "部门文件状态";
  $("workbenchDepartmentLegend").hidden = departmentAccount;

  $("workbenchMetricTotal").textContent = String(items.length);
  $("workbenchMetricPending").textContent = String(pending);
  $("workbenchMetricDraft").textContent = String(drafts);
  $("workbenchMetricPublished").textContent = departmentAccount ? `${approved} / ${items.length}` : String(approved);
  $("workbenchMetricReturned").textContent = String(returned);
  $("workbenchTaskTitle").textContent = taskTitle;
  $("workbenchTasks").innerHTML = departmentAccount && !tasks.length
    ? `<div class="workbench-department-empty">${portalIcon("check-circle")}<div><strong>当前没有需要处理的文件</strong><span>退回文件和未完成草稿会优先出现在这里</span></div></div>`
    : renderWorkbenchDocuments(tasks, currentSession.role === "viewer" ? "暂无已发布文件" : "暂无待办", departmentAccount ? 5 : 7);
  $("workbenchRecent").innerHTML = renderWorkbenchDocuments(recent, "暂无文件动态", departmentAccount ? 5 : 7);
  renderWorkbenchAnalytics(items);
  renderWorkbenchTaskCompletion();
  renderWorkbenchDepartmentAnalytics(items);
  renderWorkbenchAnnouncements();
  renderWorkbenchAnnouncementPreview();

  root.querySelectorAll("[data-workbench-document]").forEach((button) => {
    button.addEventListener("click", () => openDocumentDetail(button.getAttribute("data-workbench-document")));
  });
  $("workbenchAnalytics").querySelectorAll("[data-workbench-status]").forEach((button) => {
    button.addEventListener("click", () => {
      portalView = "workspace";
      $("statusFilter").value = button.getAttribute("data-workbench-status") || "all";
      setPortalActiveNavigation("workspace");
      renderDocuments();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
  $("workbenchDepartmentAnalytics").querySelectorAll("[data-workbench-department]").forEach((button) => {
    button.addEventListener("click", () => openDepartmentDetail(button.getAttribute("data-workbench-department")));
  });
}

async function fetchPlatformAnnouncements() {
  try {
    const response = await fetch("/platform-announcements.json", { cache: "no-store" });
    const data = await response.json();
    platformAnnouncements = Array.isArray(data.items) ? data.items : [];
  } catch (_) {
    platformAnnouncements = [];
  }
  renderWorkbenchAnnouncements();
  renderWorkbenchAnnouncementPreview();
}

function getDepartmentRows() {
  const departments = getAvailableDepartments();
  const accents = ["#0071e3", "#0d9488", "#34c759", "#667085", "#af52de", "#ff9f0a"];
  return departments.map((department, index) => {
    const items = getDocumentsByDepartment(department);
    return {
      department,
      index,
      items,
      pending: items.filter((item) => item.workflow?.status === "submitted").length,
      approved: items.filter((item) => item.workflow?.status === "approved").length,
      editable: items.filter((item) => item.canEdit).length,
      accent: accents[index % accents.length],
      icon: departmentIcon(department, index),
    };
  });
}

const DEPARTMENT_ICON_BY_NAME = Object.freeze({
  "财务管理中心": "calculator",
  "采购部": "cart",
  "仓储部": "warehouse",
  "工程部": "tool",
  "计划部": "calendar",
  "人力资源管理中心": "users",
  "销售工程部": "handshake",
  "销售管理部": "trend",
  "研发-器件综合部": "circuit",
  "制造部": "factory",
  "质量综合组": "shield-check",
  "专业视频产品线": "camera",
  CQE: "customer-check",
  DQE: "ruler",
  PQE: "clipboard-check",
  SQE: "package-check",
});

const DEPARTMENT_FALLBACK_ICONS = [
  "building", "briefcase", "folder", "department", "server", "scale", "target", "link",
];

function departmentIcon(department, index = 0) {
  const name = String(department || "").trim();
  if (DEPARTMENT_ICON_BY_NAME[name]) return DEPARTMENT_ICON_BY_NAME[name];
  if (/财务|会计/.test(name)) return "calculator";
  if (/采购|供应商|供应链/.test(name)) return "cart";
  if (/仓储|仓库/.test(name)) return "warehouse";
  if (/计划/.test(name)) return "calendar";
  if (/制造|生产/.test(name)) return "factory";
  if (/人力|HR/.test(name)) return "users";
  if (/研发|器件|电子/.test(name)) return "circuit";
  if (/工程/.test(name)) return "tool";
  if (/视频|影像|产品线/.test(name)) return "camera";
  if (/质量/.test(name)) return "shield-check";
  if (/信息/.test(name)) return "server";
  if (/法务/.test(name)) return "scale";
  if (/营销|销售/.test(name)) return "trend";
  if (/战略|总裁|管理中心/.test(name)) return "target";
  if (/委外/.test(name)) return "link";
  return DEPARTMENT_FALLBACK_ICONS[index % DEPARTMENT_FALLBACK_ICONS.length];
}

function renderDashboardSummary(rows) {
  const totalFiles = rows.reduce((sum, row) => sum + row.items.length, 0);
  const totalPending = rows.reduce((sum, row) => sum + row.pending, 0);
  const totalEditable = rows.reduce((sum, row) => sum + row.editable, 0);
  const totalApproved = rows.reduce((sum, row) => sum + row.approved, 0);

  return `
    <div class="department-summary-grid">
      <div class="department-summary-card" style="--dept-accent:#0071e3;">
        <span class="department-summary-icon">${portalIcon("files")}</span>
        <div><strong>${totalFiles}</strong><span>总文件</span><small>全部部门合计</small></div>
      </div>
      <div class="department-summary-card" style="--dept-accent:#f59e0b;">
        <span class="department-summary-icon">${portalIcon("clock")}</span>
        <div><strong>${totalPending}</strong><span>待审核文件</span><small>管理员待处理</small></div>
      </div>
      <div class="department-summary-card" style="--dept-accent:#34c759;">
        <span class="department-summary-icon">${portalIcon("edit")}</span>
        <div><strong>${totalEditable}</strong><span>可编辑文件</span><small>当前账号可操作</small></div>
      </div>
      <div class="department-summary-card" style="--dept-accent:#5856d6;">
        <span class="department-summary-icon">${portalIcon("check-circle")}</span>
        <div><strong>${totalApproved}</strong><span>已批准发布</span><small>完成审核归档</small></div>
      </div>
    </div>
  `;
}

function renderDepartmentHome() {
  document.body.classList.add("department-overview-mode");
  document.body.classList.remove("department-detail-mode");
  updateDocumentListHead({ visible: false });
  const docList = $("docList");
  const rows = getDepartmentRows();
  const visibleRows = departmentShowEmpty ? rows : rows.filter((row) => row.items.length > 0);

  docList.innerHTML = `
    <div class="department-overview-table">
      <div class="department-overview-tools">
        <label><input id="showEmptyDepartmentsToggle" type="checkbox" ${departmentShowEmpty ? "checked" : ""}>显示空部门</label>
      </div>
      <div class="department-overview-head">
        <span>部门</span><span>文件</span><span>草稿</span><span>待审核</span><span>已发布</span><span>操作</span>
      </div>
      ${visibleRows.length ? visibleRows.map((row) => {
        const drafts = row.items.filter((item) => (item.workflow?.status || "draft") === "draft").length;
        return `
          <div class="department-overview-row" role="button" tabindex="0" data-department-row="${escapeHtml(row.department)}" aria-label="查看${escapeHtml(row.department)}文件">
            <span class="department-overview-name"><i>${portalIcon(row.icon)}</i><strong>${escapeHtml(row.department)}</strong></span>
            <span>${row.items.length}</span>
            <span>${drafts}</span>
            <span>${row.pending}</span>
            <span>${row.approved}</span>
            <button type="button" data-department-open="${escapeHtml(row.department)}">查看</button>
          </div>
        `;
      }).join("") : '<div class="empty">暂无部门文件</div>'}
    </div>
  `;

  docList.querySelectorAll("[data-department-open]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      openDepartmentDetail(button.getAttribute("data-department-open"));
    });
  });
  docList.querySelectorAll("[data-department-row]").forEach((row) => {
    const open = () => openDepartmentDetail(row.getAttribute("data-department-row"));
    row.addEventListener("click", (event) => {
      if (event.target.closest("button, a, input, select, textarea, label")) return;
      open();
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      open();
    });
  });
  const showEmptyToggle = $("showEmptyDepartmentsToggle");
  if (showEmptyToggle) {
    showEmptyToggle.addEventListener("change", () => {
      departmentShowEmpty = showEmptyToggle.checked;
      renderDepartmentHome();
    });
  }
}

function isOfficeDocumentItem(item) {
  return String(item?.templateKey || "").trim().toLowerCase() === "office-docx"
    || String(item?.source || "").trim().toLowerCase() === "onlyoffice"
    || String(item?.editorType || "").trim().toLowerCase() === "onlyoffice";
}

function documentTemplateLabel(item) {
  if (isOfficeDocumentItem(item)) return "Word 文件";
  switch (String(item?.templateKey || "").trim().toLowerCase()) {
    case "core-fixed": return "模板2";
    case "fully-flexible": return "模板3";
    default: return "模板1";
  }
}

function canStartCountersignWorkflow(item) {
  return String(item?.workflow?.status || "").trim().toLowerCase() === "approved";
}

function documentOpenUrl(item) {
  return isOfficeDocumentItem(item)
    ? `/docx-editor.html?doc=${encodeURIComponent(item.id)}&v=${Date.now()}`
    : `${STRUCTURED_EDITOR_PATH}?doc=${encodeURIComponent(item.id)}&v=${Date.now()}`;
}

function documentVersionLabel(item) {
  const value = Number(item?.saveVersion || item?.version || 1);
  return `V${String(Number.isFinite(value) && value > 0 ? value : 1).padStart(2, "0")}`;
}

function portalIcon(name) {
  return `<svg class="portal-icon" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
}

function documentLedgerBinding(item) {
  return item && item.ledgerBinding && typeof item.ledgerBinding === "object"
    ? item.ledgerBinding
    : {};
}

function renderDocumentLedgerAction(item) {
  if (currentSession?.role !== "admin") return "";
  const binding = documentLedgerBinding(item);
  const ledgerId = String(binding.ledgerId || "").trim();
  const controlState = String(binding.controlState || "").trim().toLowerCase();

  if (ledgerId && controlState === "controlled") {
    return `<a class="action-link menu-command" href="/api/admin/ledgers/${encodeURIComponent(ledgerId)}/controlled-file" target="_blank" rel="noreferrer">${portalIcon("open")}<span>查看受控版</span></a>`;
  }
  if (ledgerId && controlState === "approval_invalid" && binding.canImport) {
    return `<button class="menu-command" data-ledger-import="${escapeHtml(item.id)}">${portalIcon("files")}<span>重新确认台账</span></button>`;
  }
  if (ledgerId) {
    const label = controlState === "approval_invalid" ? "待重新确认" : "待上传受控版";
    return `<button class="menu-command" data-open-ledger-record="${escapeHtml(ledgerId)}">${portalIcon("files")}<span>${label}</span></button>`;
  }
  if (binding.canImport) {
    return `<button class="menu-command" data-ledger-import="${escapeHtml(item.id)}">${portalIcon("files")}<span>导入台账</span></button>`;
  }
  return "";
}

function closeDocumentLedgerImport() {
  ledgerImportState = null;
  const overlay = $("documentLedgerImportOverlay");
  if (!overlay) return;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  const message = $("documentLedgerImportMessage");
  if (message) message.textContent = "";
}

function splitLedgerDepartment(value) {
  const parts = String(value || "")
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  return {
    primary: parts[0] || "",
    secondary: parts.slice(1).join(" / "),
  };
}

function ledgerImportSchema(type) {
  return LEDGER_IMPORT_SCHEMAS.find((schema) => schema.type === type) || LEDGER_IMPORT_SCHEMAS[0];
}

function renderLedgerImportDetailFields(type) {
  const mount = document.querySelector("#documentLedgerImportForm [data-ledger-import-details]");
  if (!mount) return;
  const schema = ledgerImportSchema(type);
  mount.innerHTML = schema.details.map((label) => `
    <label class="document-ledger-import-field">
      <span>${escapeHtml(label)}</span>
      <input type="text" data-ledger-import-detail="${escapeHtml(label)}" autocomplete="off">
    </label>
  `).join("");
}

async function loadLedgerImportCatalog() {
  const response = await fetch("/api/admin/ledgers", { credentials: "include" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "读取台账信息失败");
  ledgerImportCatalogRevision = Number(data.revision);
  return data;
}

function renderDocumentLedgerImportForm(item) {
  const form = $("documentLedgerImportForm");
  const source = $("documentLedgerImportSource");
  const title = $("documentLedgerImportTitle");
  if (!form || !source || !title) return false;

  const department = splitLedgerDepartment(item.department);
  const binding = documentLedgerBinding(item);
  const reconfirming = !!binding.requiresReconfirmation;
  const approver = String(item.workflow?.reviewedBy || "").trim();
  const approvedAt = String(item.workflow?.reviewedAt || "").slice(0, 10);
  title.textContent = reconfirming ? "重新确认台账" : "导入台账";
  source.innerHTML = `
    <strong>${escapeHtml(item.title || item.id)}</strong>
    <span>${escapeHtml(item.docNo || "未填写文号")} · ${escapeHtml(documentVersionLabel(item))} · ${escapeHtml(item.department || "未分配部门")}</span>
  `;
  form.innerHTML = `
    <div class="document-ledger-import-grid">
      <label class="document-ledger-import-field document-ledger-import-wide">
        <span>目标台账</span>
        <select data-ledger-import-field="ledgerType"${reconfirming ? " disabled" : ""}>
          ${LEDGER_IMPORT_SCHEMAS.map((schema) => `<option value="${escapeHtml(schema.type)}"${schema.type === binding.ledgerType ? " selected" : ""}>${escapeHtml(schema.label)}</option>`).join("")}
        </select>
      </label>
      <label class="document-ledger-import-field document-ledger-import-wide">
        <span>文件名称</span>
        <input type="text" data-ledger-import-field="title" value="${escapeHtml(item.title || "")}" autocomplete="off" required>
      </label>
      <label class="document-ledger-import-field">
        <span>文件编号</span>
        <input type="text" data-ledger-import-field="number" value="${escapeHtml(item.docNo || "")}" autocomplete="off" required>
      </label>
      <label class="document-ledger-import-field">
        <span>版本</span>
        <input type="text" data-ledger-import-field="version" value="${escapeHtml(String(item.saveVersion || item.version || 1))}" autocomplete="off">
      </label>
      <label class="document-ledger-import-field">
        <span>一级部门</span>
        <input type="text" data-ledger-import-field="primaryDepartment" value="${escapeHtml(department.primary)}" autocomplete="off">
      </label>
      <label class="document-ledger-import-field">
        <span>二级部门</span>
        <input type="text" data-ledger-import-field="secondaryDepartment" value="${escapeHtml(department.secondary)}" autocomplete="off">
      </label>
      <label class="document-ledger-import-field">
        <span>负责人</span>
        <input type="text" data-ledger-import-field="owner" value="${escapeHtml(item.owner || "")}" autocomplete="off">
      </label>
      <label class="document-ledger-import-field">
        <span>批准人（审批记录）</span>
        <input type="text" data-ledger-import-field="approver" value="${escapeHtml(approver)}" autocomplete="off" readonly>
      </label>
      <label class="document-ledger-import-field">
        <span>生效日期</span>
        <input type="date" data-ledger-import-field="effectiveAt" value="${escapeHtml(approvedAt)}">
      </label>
      <div class="document-ledger-import-details document-ledger-import-wide" data-ledger-import-details></div>
    </div>
  `;
  const typeSelect = form.querySelector('[data-ledger-import-field="ledgerType"]');
  renderLedgerImportDetailFields(typeSelect.value);
  typeSelect.addEventListener("change", () => renderLedgerImportDetailFields(typeSelect.value));
  return true;
}

async function openDocumentLedgerImport(id) {
  const item = documentsCache.find((entry) => String(entry.id) === String(id));
  if (!item || !documentLedgerBinding(item).canImport) {
    showToast("当前文件不能导入台账");
    return;
  }
  const overlay = $("documentLedgerImportOverlay");
  if (!overlay || !renderDocumentLedgerImportForm(item)) {
    showToast("导入台账界面尚未加载");
    return;
  }
  ledgerImportState = { documentId: String(id), submitting: false };
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  const saveButton = $("documentLedgerImportSaveBtn");
  if (saveButton) saveButton.disabled = true;
  const message = $("documentLedgerImportMessage");
  if (message) message.textContent = "正在核对台账版本…";
  try {
    await loadLedgerImportCatalog();
    if (!ledgerImportState || ledgerImportState.documentId !== String(id)) return;
    if (message) message.textContent = documentLedgerBinding(item).requiresReconfirmation
      ? "确认后原受控文件转为历史版本，并等待重新上传"
      : "导入后状态为“待上传受控版”";
    if (saveButton) saveButton.disabled = false;
  } catch (error) {
    if (message) message.textContent = error.message || "读取台账信息失败";
  }
}

function readLedgerImportPayload(item) {
  const form = $("documentLedgerImportForm");
  if (!form) return null;
  const read = (name) => String(form.querySelector(`[data-ledger-import-field="${name}"]`)?.value || "").trim();
  const details = {};
  form.querySelectorAll("[data-ledger-import-detail]").forEach((input) => {
    const key = input.getAttribute("data-ledger-import-detail");
    const value = String(input.value || "").trim();
    if (key && value) details[key] = value;
  });
  return {
    baseDocumentRevision: item.revision ?? null,
    baseLedgerRevision: Number.isFinite(ledgerImportCatalogRevision) ? ledgerImportCatalogRevision : null,
    ledgerType: read("ledgerType"),
    title: read("title"),
    number: read("number"),
    primaryDepartment: read("primaryDepartment"),
    secondaryDepartment: read("secondaryDepartment"),
    version: read("version"),
    owner: read("owner"),
    approver: read("approver"),
    effectiveAt: read("effectiveAt"),
    details,
  };
}

async function submitDocumentLedgerImport() {
  if (!ledgerImportState || ledgerImportState.submitting) return;
  const item = documentsCache.find((entry) => String(entry.id) === ledgerImportState.documentId);
  if (!item) return;
  const payload = readLedgerImportPayload(item);
  if (!payload?.title || !payload?.number || !payload?.ledgerType) {
    showToast("请填写目标台账、文件名称和文件编号");
    return;
  }

  const saveButton = $("documentLedgerImportSaveBtn");
  const message = $("documentLedgerImportMessage");
  ledgerImportState.submitting = true;
  if (saveButton) saveButton.disabled = true;
  if (message) message.textContent = "正在导入…";
  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(item.id)}/ledger-import`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 409) await fetchDocuments();
      throw new Error(data.error || "导入台账失败");
    }
    closeDocumentLedgerImport();
    showToast(data.reconfirmed ? "台账已重新确认，待上传受控版" : "已导入台账，待上传受控版");
    await fetchDocuments();
    if (detailDocumentId === String(item.id)) openDocumentDetail(item.id);
  } catch (error) {
    if (message) message.textContent = error.message || "导入台账失败";
    showToast(error.message || "导入台账失败");
  } finally {
    if (ledgerImportState) ledgerImportState.submitting = false;
    if (saveButton && ledgerImportState) saveButton.disabled = false;
  }
}

function bindDocumentLedgerButtons(scope) {
  scope.querySelectorAll("[data-ledger-import]").forEach((button) => {
    button.addEventListener("click", () => openDocumentLedgerImport(button.getAttribute("data-ledger-import")));
  });
  scope.querySelectorAll("[data-open-ledger-record]").forEach((button) => {
    button.addEventListener("click", () => {
      closeDocumentDetail();
      setPortalView("ledger");
      window.AdminLedger?.openItem?.(button.getAttribute("data-open-ledger-record"));
    });
  });
}

function renderDocumentSecondaryActions(item, options = {}) {
  const includeHistory = options.includeHistory !== false;
  return `
    ${includeHistory ? `<button class="menu-command" data-history="${escapeHtml(item.id)}">${portalIcon("history")}<span>历史版本</span></button>` : ""}
    ${renderDocumentLedgerAction(item)}
    ${canStartCountersignWorkflow(item) ? `<a class="action-link menu-command" href="${COUNTERSIGN_WORKFLOW_URL}" target="_blank" rel="noreferrer">${portalIcon("users")}<span>文件会签</span></a>` : ""}
    ${item.canStartRevision ? `<button class="menu-command" data-start-revision="${escapeHtml(item.id)}">${portalIcon("edit")}<span>发起修订</span></button>` : ""}
    ${item.canSubmit ? `<button class="menu-command" data-submit="${escapeHtml(item.id)}">${portalIcon("send")}<span>提交审核</span></button>` : ""}
    ${item.canReview ? `<button class="menu-command" data-review="${escapeHtml(item.id)}" data-action="approve">${portalIcon("check-circle")}<span>审核通过</span></button>` : ""}
    ${item.canReview ? `<button class="menu-command" data-review="${escapeHtml(item.id)}" data-action="return">${portalIcon("return")}<span>退回修改</span></button>` : ""}
    ${item.canReturnApproved ? `<button class="menu-command" data-review="${escapeHtml(item.id)}" data-action="return" data-review-source="approved">${portalIcon("return")}<span>批准后退回</span></button>` : ""}
    ${item.canDelete ? `<button class="danger menu-command" data-delete="${escapeHtml(item.id)}">${portalIcon("trash")}<span>删除文件</span></button>` : ""}
  `;
}

function bindDocumentActionHandlers(scope) {
  bindDocumentLedgerButtons(scope);
  bindSubmitButtons(scope);
  bindReviewButtons(scope);
  bindStartRevisionButtons(scope);
  bindHistoryButtons(scope);
  bindDeleteButtons(scope);
}

function closeDocumentMenus(except = null) {
  document.querySelectorAll(".doc-more-menu.open").forEach((menu) => {
    if (menu !== except) menu.classList.remove("open");
  });
}

function renderDocumentRows(container, items) {
  const table = document.createElement("div");
  table.className = "document-table";
  table.innerHTML = `
    <div class="document-table-head">
      <span>文件名称 / 文号</span><span>模板</span><span>起草版本</span><span>部门</span><span>状态</span><span>范围 / 权限</span><span>更新时间</span><span>操作</span>
    </div>
  `;

  items.forEach((item) => {
    const row = document.createElement("article");
    row.className = "doc-row";
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    row.dataset.documentRow = item.id;
    row.setAttribute("aria-label", `查看${item.title || item.id}详情`);
    const officeDoc = isOfficeDocumentItem(item);
    const openUrl = documentOpenUrl(item);
    row.innerHTML = `
      <div class="doc-file-cell">
        <span class="doc-row-icon" title="${officeDoc ? "Word 文件" : "流程文件"}">${portalIcon(officeDoc ? "template" : "file")}</span>
        <div class="doc-row-main">
          <button class="doc-title-button" type="button" data-document-detail="${escapeHtml(item.id)}">${escapeHtml(item.title || item.id)}</button>
          <div class="doc-file-meta">${escapeHtml(item.docNo || "未填写文号")} · ${escapeHtml(item.owner || "-")}</div>
        </div>
      </div>
      <span class="doc-table-cell">${documentTemplateLabel(item)}</span>
      <span class="doc-table-cell">${escapeHtml(documentVersionLabel(item))}</span>
      <span class="doc-table-cell">${escapeHtml(item.department || "-")}</span>
      <div class="doc-row-status">
        <span class="badge ${statusBadgeClass(item.workflow?.status || "draft")}">${escapeHtml(statusLabel(item.workflow?.status || "draft"))}</span>
      </div>
      <span class="doc-table-cell">${escapeHtml(scopeLabel(item.access?.level || "company"))} · ${item.canEdit ? "可编辑" : "只读"}</span>
      <span class="doc-table-cell">${escapeHtml(formatDateTime(item.updatedAt))}</span>
      <div class="doc-row-actions">
        <a class="action-link primary" href="${openUrl}" target="_blank" rel="noreferrer">
          ${portalIcon("open")}<span>${item.canEdit ? "打开编辑" : "打开查看"}</span>
        </a>
        <button class="doc-more-toggle" type="button" data-more-toggle="${escapeHtml(item.id)}" title="更多操作" aria-label="${escapeHtml(item.title || item.id)}的更多操作">
          <svg class="portal-icon"><use href="#icon-more"/></svg>
        </button>
        <div class="doc-more-menu" data-more-menu="${escapeHtml(item.id)}">
          ${renderDocumentSecondaryActions(item)}
        </div>
      </div>
    `;
    table.appendChild(row);
  });

  container.appendChild(table);
  table.querySelectorAll("[data-document-detail]").forEach((button) => {
    button.addEventListener("click", () => openDocumentDetail(button.getAttribute("data-document-detail")));
  });
  table.querySelectorAll("[data-document-row]").forEach((row) => {
    const open = () => openDocumentDetail(row.getAttribute("data-document-row"));
    row.addEventListener("click", (event) => {
      if (event.target.closest("button, a, input, select, textarea, label, .doc-row-actions")) return;
      open();
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      if (event.target.closest("button, a, input, select, textarea")) return;
      event.preventDefault();
      open();
    });
  });
  table.querySelectorAll("[data-more-toggle]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const menu = button.nextElementSibling;
      const opening = menu && !menu.classList.contains("open");
      closeDocumentMenus(menu);
      if (menu) menu.classList.toggle("open", opening);
    });
  });
  bindDocumentActionHandlers(table);
}

function closeDocumentDetail() {
  detailDocumentId = "";
  const overlay = $("documentDetailOverlay");
  if (!overlay) return;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
}

function renderDetailTimeline(item) {
  const workflow = item.workflow || {};
  const entries = [
    { label: "创建", time: item.createdAt, value: item.owner || item.createdBy || "-" },
    { label: "更新", time: item.updatedAt, value: item.updatedBy || item.owner || "-" },
    { label: "提交", time: workflow.submittedAt, value: workflow.submittedBy || "-" },
    { label: workflow.status === "returned" ? "退回" : "审核", time: workflow.reviewedAt, value: workflow.reviewedBy || "-" },
  ].filter((entry) => entry.time);
  if (!entries.length) return '<div class="empty">暂无流程记录</div>';
  return entries.map((entry) => `
    <div class="detail-timeline-item">
      <time>${escapeHtml(new Date(entry.time).toLocaleDateString("zh-CN"))}</time>
      <span><strong>${escapeHtml(entry.label)}</strong> · ${escapeHtml(entry.value)}</span>
    </div>
  `).join("");
}

function renderDocumentDetail(item) {
  const body = $("documentDetailBody");
  if (!body) return;
  const openUrl = documentOpenUrl(item);
  const reviewNote = String(item.workflow?.reviewNote || "").trim();
  body.innerHTML = `
    <section class="detail-section detail-file-section">
      <h4>${portalIcon("file")}<span>文件信息</span></h4>
      <dl class="detail-grid">
        <dt>文件名称</dt><dd class="detail-grid-name">${escapeHtml(item.title || item.id)}</dd>
        <dt>文件编号</dt><dd>${escapeHtml(item.docNo || "未填写文号")}</dd>
        <dt>版本</dt><dd>${escapeHtml(documentVersionLabel(item))}</dd>
        <dt>部门</dt><dd>${escapeHtml(item.department || "-")}</dd>
        <dt>状态</dt><dd>${escapeHtml(statusLabel(item.workflow?.status || "draft"))}</dd>
        <dt>共享范围</dt><dd>${escapeHtml(scopeLabel(item.access?.level || "company"))}</dd>
        <dt>负责人</dt><dd>${escapeHtml(item.owner || "-")}</dd>
        <dt>更新时间</dt><dd>${escapeHtml(formatDateTime(item.updatedAt))}</dd>
        <dt class="detail-grid-wide-label">审核意见</dt><dd class="detail-grid-wide-value">${escapeHtml(reviewNote || "-")}</dd>
      </dl>
      <div class="detail-actions">
        <a class="action-link primary" href="${openUrl}" target="_blank" rel="noreferrer">${portalIcon("open")}<span>${item.canEdit ? "打开编辑" : "打开查看"}</span></a>
        ${renderDocumentSecondaryActions(item, { includeHistory: false })}
      </div>
    </section>
    <section class="detail-section">
      <h4>${portalIcon("review")}<span>流程记录</span></h4>
      <div class="detail-timeline">${renderDetailTimeline(item)}</div>
    </section>
    <section class="detail-section">
      <h4>${portalIcon("history")}<span>历史版本</span></h4>
      <div class="detail-timeline" id="documentDetailVersions"><div class="empty">正在读取...</div></div>
    </section>
  `;
  bindDocumentActionHandlers(body);
}

async function openDocumentDetail(id) {
  const item = documentsCache.find((entry) => String(entry.id) === String(id));
  if (!item) return;
  detailDocumentId = String(id);
  const requestToken = ++detailRequestToken;
  renderDocumentDetail(item);
  const overlay = $("documentDetailOverlay");
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");

  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(id)}/versions`, { credentials: "include" });
    const data = await response.json();
    if (requestToken !== detailRequestToken || detailDocumentId !== String(id)) return;
    const mount = $("documentDetailVersions");
    if (!mount) return;
    if (!response.ok) {
      mount.innerHTML = `<div class="empty">${escapeHtml(data.error || "读取失败")}</div>`;
      return;
    }
    const versions = Array.isArray(data.items) ? data.items.slice(0, 8) : [];
    const officeDoc = isOfficeDocumentItem(item);
    mount.innerHTML = versions.length ? versions.map((version) => `
      <div class="detail-timeline-item">
        <time>${escapeHtml(version.createdAt ? new Date(version.createdAt).toLocaleDateString("zh-CN") : "-")}</time>
        <span><strong>V${String(version.version || 1).padStart(2, "0")}</strong> · ${escapeHtml(historyActionLabel(version.action))}</span>
        ${!officeDoc && version.file ? `<button class="detail-version-open" type="button" data-open-history="${escapeHtml(id)}" data-history-file="${escapeHtml(version.file)}">${portalIcon("open")}<span>打开历史版本</span></button>` : ""}
      </div>
    `).join("") : '<div class="empty">暂无历史版本</div>';
    mount.querySelectorAll("[data-open-history]").forEach((button) => {
      button.addEventListener("click", () => {
        openHistoryVersionInEditor(
          button.getAttribute("data-open-history"),
          button.getAttribute("data-history-file")
        );
      });
    });
  } catch (_) {
    if (requestToken === detailRequestToken && $("documentDetailVersions")) {
      $("documentDetailVersions").innerHTML = '<div class="empty">读取失败</div>';
    }
  }
}

async function openDocumentHistory(id) {
  openHistoryModal();
  $("historyDocMeta").textContent = `${id} · 正在读取历史版本`;
  $("historyList").innerHTML = '<div class="empty">正在读取历史版本...</div>';
  const doc = documentsCache.find((item) => String(item.id) === String(id));
  const officeDoc = isOfficeDocumentItem(doc);

  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(id)}/versions`, {
      credentials: "include",
    });
    const data = await response.json();

    if (!response.ok) {
      $("historyList").innerHTML = `<div class="empty">${escapeHtml(data.error || "读取历史版本失败")}</div>`;
      return;
    }

    const items = Array.isArray(data.items) ? data.items : [];
    $("historyDocMeta").textContent = `${id} · 当前版本 V${String(data.currentVersion || 1).padStart(2, "0")}`;

    if (!items.length) {
      $("historyList").innerHTML = '<div class="empty">这份文件目前还没有历史版本记录。</div>';
      return;
    }

    $("historyList").innerHTML = items
      .map((item) => {
        const time = item.createdAt ? new Date(item.createdAt).toLocaleString("zh-CN") : "-";
        return `
          <article class="history-item">
            <strong class="history-item-title">${portalIcon("history")}<span>V${String(item.version || 1).padStart(2, "0")} · ${escapeHtml(historyActionLabel(item.action))}</span></strong>
            <p>时间：${escapeHtml(time)}</p>
            <p>文件：${escapeHtml(item.file || "-")}</p>
            ${officeDoc ? "" : `<div class="doc-actions" style="margin-top:10px;">
              <button class="primary menu-command" data-open-history="${escapeHtml(id)}" data-history-file="${escapeHtml(item.file || "")}">${portalIcon("open")}<span>打开该历史版本并编辑</span></button>
            </div>`}
          </article>
        `;
      })
      .join("");

    if (!officeDoc) {
      $("historyList").querySelectorAll("[data-open-history]").forEach((button) => {
        button.addEventListener("click", () => {
          openHistoryVersionInEditor(button.getAttribute("data-open-history"), button.getAttribute("data-history-file"));
        });
      });
    }
  } catch (_) {
    $("historyList").innerHTML = '<div class="empty">读取历史版本失败，请稍后重试。</div>';
  }
}
async function submitDocumentReview(id, action, note, fromApproved) {
  const doc = documentsCache.find((item) => String(item.id) === String(id));
  if (action === "return" && !String(note || "").trim()) {
    showToast("退回时请填写审核意见");
    return false;
  }

  const response = await fetch(`/api/documents/${encodeURIComponent(id)}/review`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, note: String(note || ""), baseRevision: doc?.revision ?? null }),
  });
  const data = await response.json();

  if (!response.ok) {
    if (response.status === 409 && data.conflict) {
      showToast(data.error || "文件已更新，请刷新后再审核");
      await fetchDocuments();
      return false;
    }
    showToast(data.error || "审核失败");
    return false;
  }

  showToast(action === "approve" ? "已审核通过" : (fromApproved ? "已退回到可修改状态" : "已退回修改"));
  await fetchDocuments();
  return true;
}

function requestDetailReviewNote(button, options) {
  const section = button.closest(".detail-file-section");
  if (!section) return;
  section.querySelector(".detail-inline-review")?.remove();
  const form = document.createElement("form");
  form.className = "detail-inline-review";
  form.innerHTML = `
    <label>
      <span>${escapeHtml(options.fieldLabel)}</span>
      <input type="text" value="${escapeHtml(options.defaultValue)}" autocomplete="off">
    </label>
    <div class="detail-inline-review-actions">
      <button class="ghost" type="button" data-inline-review-cancel>取消</button>
      <button class="btn" type="submit">${escapeHtml(options.confirmText)}</button>
    </div>
  `;
  section.appendChild(form);
  const input = form.querySelector("input");
  input.focus();
  input.select();
  form.querySelector("[data-inline-review-cancel]").addEventListener("click", () => form.remove());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const note = input.value;
    const succeeded = options.onSubmit
      ? await options.onSubmit(note)
      : await submitDocumentReview(options.id, options.action, note, options.fromApproved);
    if (!succeeded) return;
    form.remove();
    if (detailDocumentId === String(options.id)) openDocumentDetail(options.id);
  });
}

function requestDetailConfirmation(button, options) {
  const section = button.closest(".detail-file-section");
  if (!section) return;
  section.querySelector(".detail-inline-review")?.remove();
  const form = document.createElement("form");
  form.className = "detail-inline-review detail-inline-confirmation";
  form.innerHTML = `
    <p>${escapeHtml(options.message)}</p>
    <div class="detail-inline-review-actions">
      <button class="ghost" type="button" data-inline-review-cancel>取消</button>
      <button class="btn ${options.danger ? "danger" : ""}" type="submit">${escapeHtml(options.confirmText)}</button>
    </div>
  `;
  section.appendChild(form);
  form.querySelector("[data-inline-review-cancel]").addEventListener("click", () => form.remove());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const succeeded = await options.onConfirm();
    if (succeeded !== false) form.remove();
  });
}

async function submitDocumentRevision(id, reason) {
  const doc = documentsCache.find((item) => String(item.id) === String(id));
  if (!String(reason || "").trim()) {
    showToast("发起修订时请填写修订原因");
    return false;
  }
  const response = await fetch(`/api/documents/${encodeURIComponent(id)}/revision`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: String(reason), baseRevision: doc?.revision ?? null }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 409 && data.conflict) await fetchDocuments();
    showToast(data.error || "发起修订失败");
    return false;
  }
  showToast("修订稿已创建，可打开编辑");
  await fetchDocuments();
  return true;
}

function bindReviewButtons(scope) {
  scope.querySelectorAll("[data-review]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.getAttribute("data-review");
      const action = button.getAttribute("data-action");
      const fromApproved = button.getAttribute("data-review-source") === "approved";
      const defaultNote = action === "return"
        ? (fromApproved ? "批准后退回修改" : "请根据制度要求补充或修改后重新提交")
        : "审核通过";
      const promptOptions = {
        id,
        action,
        fromApproved,
        title: action === "return" ? (fromApproved ? "批准后退回" : "退回修改") : "审核通过",
        message: action === "return" ? "请填写退回原因，记录将进入文件流程历史。" : "请填写本次审核意见。",
        fieldLabel: action === "return" ? "退回意见" : "审核意见",
        defaultValue: defaultNote,
        icon: action === "return" ? "return" : "check-circle",
        confirmText: action === "return" ? "确认退回" : "确认通过",
        danger: action === "return",
      };
      if (button.closest("#documentDetailDrawer")) {
        requestDetailReviewNote(button, promptOptions);
        return;
      }
      const noteResult = await portalPrompt({
        ...promptOptions,
      });
      if (noteResult === null) return;
      await submitDocumentReview(id, action, noteResult, fromApproved);
    });
  });
}

function bindStartRevisionButtons(scope) {
  scope.querySelectorAll("[data-start-revision]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.getAttribute("data-start-revision");
      if (button.closest("#documentDetailDrawer")) {
        requestDetailReviewNote(button, {
          id,
          fieldLabel: "修订原因",
          defaultValue: "根据已批准文件发起修订",
          confirmText: "创建修订稿",
          onSubmit: (reason) => submitDocumentRevision(id, reason),
        });
        return;
      }
      const reasonResult = await portalPrompt({
        title: "发起修订",
        message: "请输入本次修订原因，修订记录将保留在文件历史中。",
        fieldLabel: "修订原因",
        defaultValue: "根据已批准文件发起修订",
        icon: "edit",
        confirmText: "创建修订稿",
      });
      if (reasonResult === null) return;
      await submitDocumentRevision(id, reasonResult);
    });
  });
}

function bindSubmitButtons(scope) {
  scope.querySelectorAll("[data-submit]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.getAttribute("data-submit");
      const doc = documentsCache.find((item) => String(item.id) === String(id));
      const response = await fetch(`/api/documents/${encodeURIComponent(id)}/submit`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseRevision: doc?.revision ?? null }),
      });
      const data = await response.json();

      if (!response.ok) {
        if (response.status === 409 && data.conflict) {
          showToast(data.error || "文件已更新，请刷新后再提交");
          await fetchDocuments();
          return;
        }
        showToast(data.error || "提交审核失败");
        return;
      }

      showToast("已提交给管理员审核");
      await fetchDocuments();
    });
  });
}

function bindDeleteButtons(scope) {
  scope.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.getAttribute("data-delete");
      const deleteDocument = async () => {
        const response = await fetch(`/api/documents/${encodeURIComponent(id)}`, {
          method: "DELETE",
          credentials: "include",
        });
        const data = await response.json();
        if (!response.ok) {
          showToast(data.error || "删除失败");
          return false;
        }
        showToast("文档已删除");
        closeDocumentDetail();
        await fetchDocuments();
        return true;
      };
      if (button.closest("#documentDetailDrawer")) {
        requestDetailConfirmation(button, {
          message: `确定删除文档“${id}”吗？此操作不可撤销。`,
          confirmText: "确认删除",
          danger: true,
          onConfirm: deleteDocument,
        });
        return;
      }
      const confirmed = await portalConfirm({
        title: "删除文件",
        message: `确定删除文档“${id}”吗？此操作不可撤销。`,
        icon: "trash",
        confirmText: "删除",
        danger: true,
      });
      if (!confirmed) return;
      await deleteDocument();
    });
  });
}

function bindHistoryButtons(scope) {
  scope.querySelectorAll("[data-history]").forEach((button) => {
    button.addEventListener("click", () => {
      openDocumentHistory(button.getAttribute("data-history"));
    });
  });
}

function renderReviewQueue() {
  const reviewList = $("reviewList");
  const reviewDepartmentFilter = $("reviewDepartmentFilter");

  if (!currentSession || currentSession.role !== "admin") {
    if (reviewList) reviewList.innerHTML = "";
    return;
  }

  syncReviewDepartmentFilterOptions();
  const department = reviewDepartmentFilter ? reviewDepartmentFilter.value : "all";
  const items = documentsCache.filter((item) => {
    if (item.workflow?.status !== "submitted") return false;
    if (department === "all") return true;
    return String(item.department || "").trim() === department;
  });

  if (!items.length) {
    if (reviewList) reviewList.innerHTML = '<div class="empty">当前没有待审核文件。</div>';
    return;
  }

  if (!reviewList) return;
  reviewList.innerHTML = "";
  items.slice(0, 10).forEach((item) => {
    const card = document.createElement("div");
    card.className = "review-card";
    card.innerHTML = `
      <div class="review-file-summary">
        <span class="doc-row-icon">${portalIcon(isOfficeDocumentItem(item) ? "template" : "file")}</span>
        <div><strong>${escapeHtml(item.title || item.id)}</strong><p>${escapeHtml(item.docNo || "未填写文号")} · ${escapeHtml(item.department || "-")} · ${escapeHtml(item.owner || "-")}</p></div>
      </div>
      <div class="doc-actions" style="margin-top: 12px;">
        <a class="action-link" href="${STRUCTURED_EDITOR_PATH}?doc=${encodeURIComponent(item.id)}&v=${Date.now()}" target="_blank" rel="noreferrer">${portalIcon("open")}<span>打开</span></a>
        <button class="primary menu-command" data-review="${escapeHtml(item.id)}" data-action="approve">${portalIcon("check-circle")}<span>通过</span></button>
        <button class="menu-command" data-review="${escapeHtml(item.id)}" data-action="return">${portalIcon("return")}<span>退回</span></button>
      </div>
    `;
    reviewList.appendChild(card);
  });

  bindReviewButtons(reviewList);
}

function syncReviewDepartmentFilterOptions() {
  const select = $("reviewDepartmentFilter");
  if (!select) return;
  const previous = select.value || "all";
  const options = ['<option value="all">全部部门</option>'];
  getAvailableDepartments().forEach((department) => {
    options.push(`<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`);
  });
  select.innerHTML = options.join("");
  select.value = Array.from(select.options).some((option) => option.value === previous) ? previous : "all";
}

function openReviewQueue() {
  if (!currentSession || currentSession.role !== "admin") return;
  syncReviewDepartmentFilterOptions();
  renderReviewQueue();
  $("reviewOverlay").classList.add("open");
}

function closeReviewQueue() {
  $("reviewOverlay").classList.remove("open");
}

function renderUsers() {
  const adminUsersCard = $("adminUsersCard");
  const userList = $("userList");

  if (!currentSession || currentSession.role !== "admin") {
    adminUsersCard.hidden = true;
    userList.innerHTML = "";
    return;
  }

  adminUsersCard.hidden = false;
  userList.innerHTML = "";

  const departments = getAvailableDepartments();
  const departmentOptions = departments.length
    ? departments.map((department) => `<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`).join("")
    : '<option value="">请先在文件专项中新增二级部门</option>';
  const createCard = document.createElement("div");
  createCard.className = "list-card account-create-card";
  createCard.innerHTML = `
    <strong>新增部门账号</strong>
    <p>账号只能绑定文件专项组织架构中已有的二级部门；同一二级部门下多个账号权限平等。</p>
    <div class="account-create-grid">
      <input id="newAccountUsername" type="text" placeholder="用户名，如 dept17" autocomplete="off">
      <input id="newAccountDisplayName" type="text" placeholder="显示名，如 质量工程部" autocomplete="off">
      <select id="newAccountDepartmentSelect" ${departments.length ? "" : "disabled"}>
        <option value="">选择文件专项二级部门</option>
        ${departmentOptions}
      </select>
      <input id="newAccountPassword" type="password" placeholder="初始密码，至少 8 位" autocomplete="new-password">
    </div>
    <div class="account-create-options">
      <label><input id="newAccountDocumentViewAll" type="checkbox"> 文档全览</label>
      <label><input id="newAccountSpecialViewAll" type="checkbox"> 专项全览</label>
    </div>
    <div class="doc-actions" style="margin-top:10px;">
      <button class="primary" id="createAccountBtn" type="button">新增账号</button>
    </div>
  `;
  userList.appendChild(createCard);

  usersCache.forEach((user) => {
    if (user.role === "admin") return;
    const hasDocumentViewAll = !!user.documentViewAll;
    const hasSpecialBoardViewAll = !!user.specialBoardViewAll;
    const row = document.createElement("div");
    row.className = "list-card";
    row.innerHTML = `
      <strong>${escapeHtml(user.displayName)}</strong>
      <p>${escapeHtml(user.username)} · ${escapeHtml(user.department || "未分配部门")}</p>
      <p>${escapeHtml(roleLabel(user.role))}</p>
      <div class="doc-actions" style="margin-top:10px;">
        <button data-user-rename="${escapeHtml(user.username)}">改显示名/部门</button>
        <button data-user-reset-password="${escapeHtml(user.username)}">重置密码</button>
        <button data-user-document-viewall="${escapeHtml(user.username)}" data-document-viewall-current="${hasDocumentViewAll}"
          style="border-radius:980px; border:1.5px solid ${hasDocumentViewAll ? 'rgba(14,165,233,0.55)' : 'rgba(0,0,0,0.15)'}; background:${hasDocumentViewAll ? 'rgba(14,165,233,0.08)' : 'transparent'}; color:${hasDocumentViewAll ? '#0369a1' : '#64748b'}; font-size:12px; padding:0 14px; min-height:36px; white-space:nowrap;">
          ${hasDocumentViewAll ? '✓ 文档全览已开' : '开文档全览'}
        </button>
        <button data-user-special-viewall="${escapeHtml(user.username)}" data-special-viewall-current="${hasSpecialBoardViewAll}"
          style="border-radius:980px; border:1.5px solid ${hasSpecialBoardViewAll ? 'rgba(16,185,129,0.6)' : 'rgba(0,0,0,0.15)'}; background:${hasSpecialBoardViewAll ? 'rgba(16,185,129,0.08)' : 'transparent'}; color:${hasSpecialBoardViewAll ? '#059669' : '#64748b'}; font-size:12px; padding:0 14px; min-height:36px; white-space:nowrap;">
          ${hasSpecialBoardViewAll ? '✓ 专项全览已开' : '开专项全览'}
        </button>
      </div>
    `;
    userList.appendChild(row);
  });

  bindUserManageButtons(userList);
  bindCreateUserButton(createCard);
}

async function updateUserByAdmin(username, payload) {
  const response = await fetch(`/api/users/${encodeURIComponent(username)}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    showToast(data.error || "账号更新失败");
    return false;
  }
  return true;
}

async function createUserByAdmin(payload) {
  const response = await fetch("/api/users", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    showToast(data.error || "新增账号失败");
    return false;
  }
  return true;
}

async function assignDocumentDepartment(id, department, baseRevision) {
  const response = await fetch(`/api/documents/${encodeURIComponent(id)}/department`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ department, baseRevision }),
  });
  const data = await response.json();
  if (!response.ok) {
    showToast(data.error || "文件分配失败");
    return false;
  }
  return true;
}

function renderDocumentAssignments() {
  const card = $("documentAssignmentCard");
  const list = $("documentAssignmentList");
  if (!card || !list) return;

  if (!currentSession || currentSession.role !== "admin") {
    card.hidden = true;
    list.innerHTML = "";
    return;
  }

  card.hidden = false;
  const departments = getAvailableDepartments();
  const options = departments
    .map((department) => `<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`)
    .join("");
  const items = [...documentsCache].sort((a, b) => {
    const deptCompare = String(a.department || "").localeCompare(String(b.department || ""), "zh-Hans-CN");
    if (deptCompare) return deptCompare;
    return String(a.title || "").localeCompare(String(b.title || ""), "zh-Hans-CN");
  });

  if (!items.length) {
    list.innerHTML = '<div class="empty">当前没有可分配的首页文件。</div>';
    return;
  }

  list.innerHTML = items
    .map((doc) => {
      const department = String(doc.department || "").trim();
      const currentOption = department && !departments.includes(department)
        ? `<option value="${escapeHtml(department)}">${escapeHtml(department)}（当前值）</option>`
        : "";
      const status = departments.includes(department) ? "" : '<span class="assignment-warning">部门不在文件专项二级部门内</span>';
      return `
        <div class="document-assignment-row" data-document-id="${escapeHtml(doc.id)}" data-document-revision="${escapeHtml(String(doc.revision || ""))}">
          <div class="document-assignment-main">
            <strong>${escapeHtml(doc.title || doc.docNo || doc.id)}</strong>
            <p>${escapeHtml(doc.docNo || "未填写文号")} · ${escapeHtml(doc.owner || "-")} · 当前：${escapeHtml(department || "未分配")}</p>
            ${status}
          </div>
          <select class="select document-assignment-select" ${departments.length ? "" : "disabled"}>
            ${currentOption}
            ${options}
          </select>
          <button class="ghost document-assignment-btn" type="button" ${departments.length ? "" : "disabled"}>分配</button>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".document-assignment-row").forEach((row) => {
    const currentDepartment = documentsCache.find((doc) => doc.id === row.getAttribute("data-document-id"))?.department || "";
    const select = row.querySelector(".document-assignment-select");
    if (select && currentDepartment) select.value = currentDepartment;
  });

  bindDocumentAssignmentButtons(list);
}

function bindDocumentAssignmentButtons(scope) {
  scope.querySelectorAll(".document-assignment-btn").forEach((button) => {
    button.addEventListener("click", async () => {
      const row = button.closest(".document-assignment-row");
      const id = row?.getAttribute("data-document-id") || "";
      const baseRevision = row?.getAttribute("data-document-revision") || "";
      const select = row?.querySelector(".document-assignment-select");
      const department = select?.value.trim() || "";
      if (!id || !department) {
        showToast("请选择文件和目标部门");
        return;
      }
      if (!isKnownAccountDepartment(department)) {
        showToast("目标部门不在文件专项二级部门内");
        return;
      }
      const currentDepartment = documentsCache.find((doc) => doc.id === id)?.department || "";
      if (currentDepartment === department) {
        showToast("目标部门与当前部门一致");
        return;
      }
      const confirmed = await portalConfirm({
        title: "分配文件",
        message: `确认将该文件分配到「${department}」？\n\n分配后该部门账号登录首页即可看到。`,
        icon: "department",
        confirmText: "确认分配",
      });
      if (!confirmed) return;

      button.disabled = true;
      try {
        const ok = await assignDocumentDepartment(id, department, baseRevision);
        if (!ok) return;
        showToast(`已分配到 ${department}`);
        await fetchDocuments();
      } finally {
        button.disabled = false;
      }
    });
  });
}

function bindCreateUserButton(scope) {
  const button = scope.querySelector("#createAccountBtn");
  if (!button) return;
  button.addEventListener("click", async () => {
    const username = scope.querySelector("#newAccountUsername")?.value.trim() || "";
    const displayName = scope.querySelector("#newAccountDisplayName")?.value.trim() || "";
    const selectedDepartment = scope.querySelector("#newAccountDepartmentSelect")?.value.trim() || "";
    const department = selectedDepartment;
    const password = scope.querySelector("#newAccountPassword")?.value.trim() || "";
    const documentViewAll = !!scope.querySelector("#newAccountDocumentViewAll")?.checked;
    const specialBoardViewAll = !!scope.querySelector("#newAccountSpecialViewAll")?.checked;

    if (!username || !displayName || !department || password.length < 8) {
      showToast("请完整填写用户名、显示名、部门和至少 8 位密码");
      return;
    }
    if (!isKnownAccountDepartment(department)) {
      showToast("请先在文件专项中新增该二级部门，再创建账号");
      return;
    }

    button.disabled = true;
    try {
      const ok = await createUserByAdmin({
        username,
        displayName,
        department,
        password,
        role: "editor",
        documentViewAll,
        specialBoardViewAll,
      });
      if (!ok) return;
      showToast(`已新增账号 ${username}`);
      await fetchUsersIfNeeded();
    } finally {
      button.disabled = false;
    }
  });
}

function bindUserManageButtons(scope) {
  scope.querySelectorAll("[data-user-rename]").forEach((button) => {
    button.addEventListener("click", async () => {
      const username = button.getAttribute("data-user-rename");
      const user = usersCache.find((item) => item.username === username);
      const nextDisplayName = await portalPrompt({
        title: "修改账号信息",
        message: `正在修改账号 ${username}。`,
        fieldLabel: "显示名",
        defaultValue: user?.displayName || "",
        icon: "users",
        confirmText: "下一步",
      });
      if (nextDisplayName === null) return;
      const displayNameValue = String(nextDisplayName || "").trim();
      if (!displayNameValue) {
        showToast("显示名不能为空");
        return;
      }

      const allowedDepartments = getAvailableDepartments();
      const nextDepartment = await portalPrompt({
        title: "绑定部门",
        message: `请输入新的绑定部门（必须是文件专项已有二级部门）\n\n可选：${allowedDepartments.join("、")}`,
        fieldLabel: "绑定部门",
        defaultValue: user?.department || "",
        icon: "department",
        confirmText: "保存",
      });
      if (nextDepartment === null) return;
      const departmentValue = String(nextDepartment || "").trim();
      if (!departmentValue) {
        showToast("部门名称不能为空");
        return;
      }
      if (!isKnownAccountDepartment(departmentValue)) {
        showToast("该部门不在文件专项二级部门内，请先去文件专项新增");
        return;
      }

      const oldDepartment = String(user?.department || "").trim();

      const ok = await updateUserByAdmin(username, {
        displayName: displayNameValue,
        department: departmentValue,
        syncDepartmentGlobally: false,
      });
      if (!ok) return;

      if (oldDepartment && oldDepartment !== departmentValue) {
        showToast(`账号已绑定到 ${departmentValue}`);
      } else {
        showToast("账号信息已更新");
      }
      await fetchSession();
      await fetchSpecialBoardOrgMeta();
      await fetchUsersIfNeeded();
      await fetchDocuments();
    });
  });

  scope.querySelectorAll("[data-user-reset-password]").forEach((button) => {
    button.addEventListener("click", async () => {
      const username = button.getAttribute("data-user-reset-password");
      const nextPassword = await portalPrompt({
        title: "重置密码",
        message: `请输入 ${username} 的新密码，密码至少 8 位。`,
        fieldLabel: "新密码",
        type: "password",
        icon: "settings",
        confirmText: "重置密码",
      });
      if (nextPassword === null) return;
      const value = String(nextPassword || "").trim();
      if (value.length < 8) {
        showToast("新密码至少 8 位");
        return;
      }
      const ok = await updateUserByAdmin(username, { password: value });
      if (!ok) return;
      showToast(`已重置 ${username} 的密码`);
    });
  });

  scope.querySelectorAll("[data-user-document-viewall]").forEach((button) => {
    button.addEventListener("click", async () => {
      const username = button.getAttribute("data-user-document-viewall");
      const current = button.getAttribute("data-document-viewall-current") === "true";
      const next = !current;
      const label = next ? "开放" : "关闭";
      const confirmed = await portalConfirm({
        title: `${label}文档全览权限`,
        message: `确认${label} ${username} 的文档文件全览权限？\n\n开放后：可以看其他部门文档，但编辑权限仍按原规则控制。`,
        icon: "file",
        confirmText: `确认${label}`,
      });
      if (!confirmed) return;
      const ok = await updateUserByAdmin(username, { documentViewAll: next });
      if (!ok) return;
      showToast(`已${label} ${username} 的文档全览权限`);
      await fetchSession();
      await fetchUsersIfNeeded();
      await fetchDocuments();
    });
  });

  scope.querySelectorAll("[data-user-special-viewall]").forEach((button) => {
    button.addEventListener("click", async () => {
      const username = button.getAttribute("data-user-special-viewall");
      const current = button.getAttribute("data-special-viewall-current") === "true";
      const next = !current;
      const label = next ? "开放" : "关闭";
      const confirmed = await portalConfirm({
        title: `${label}专项全览权限`,
        message: `确认${label} ${username} 的文件专项全览权限？\n\n开放后：只能查看其他部门专项数据，不能保存其他部门修改。`,
        icon: "board",
        confirmText: `确认${label}`,
      });
      if (!confirmed) return;
      const ok = await updateUserByAdmin(username, { specialBoardViewAll: next });
      if (!ok) return;
      showToast(`已${label} ${username} 的专项全览权限`);
      await fetchUsersIfNeeded();
    });
  });
}

function renderDocuments() {
  const docList = $("docList");
  syncDepartmentFilterOptions();
  syncPortalViewControls();
  updateDepartmentBackButton();
  const selectedDepartment = getDepartmentFilterValue();
  setPortalActiveNavigation(portalView);
  updatePortalPageTitle();

  if (!currentSession) {
    document.body.classList.remove("department-overview-mode");
    document.body.classList.remove("department-detail-mode");
    updateDocumentListHead({ visible: false });
    updateDepartmentBackButton();
    documentsCache = [];
    updateStats();
    renderReviewQueue();
    renderUsers();
    docList.innerHTML = '<div class="empty">请先登录后查看文档列表。</div>';
    return;
  }

  updateStats();
  renderReviewQueue();
  renderUsers();

  if (portalView === "workbench") {
    document.body.classList.remove("department-overview-mode");
    document.body.classList.remove("department-detail-mode");
    updateDocumentListHead({ visible: false });
    renderPortalWorkbench();
    return;
  }

  if (portalView === "special") {
    updateDocumentListHead({ visible: false });
    return;
  }

  if (portalView === "ledger") {
    document.body.classList.remove("department-overview-mode");
    document.body.classList.remove("department-detail-mode");
    updateDocumentListHead({ visible: false });
    return;
  }

  if (portalView === "departments" && canUseDepartmentOverview()) {
    renderDepartmentHome();
    return;
  }
  document.body.classList.remove("department-overview-mode");
  document.body.classList.add("department-detail-mode");

  const items = portalView === "tasks" ? getTaskDocuments() : getFilteredDocuments();
  const title = portalView === "tasks"
    ? "待办"
    : selectedDepartment !== "all" ? selectedDepartment : "文件";
  updateDocumentListHead({
    visible: true,
    title,
    meta: `${items.length} 份`,
  });
  docList.innerHTML = "";

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = portalView === "tasks" ? "暂无待办" : "暂无文件";
    docList.appendChild(empty);
    return;
  }

  renderDocumentRows(docList, items);
}

async function fetchSession() {
  const response = await fetch("/api/session", { credentials: "include" });
  const data = await response.json();
  currentSession = data.user || null;
  setLoggedInState();
  renderHero();
  renderAccountCard();
  return currentSession;
}

async function fetchUsersIfNeeded() {
  if (!currentSession || currentSession.role !== "admin") {
    usersCache = [];
    syncDepartmentFilterOptions();
    renderUsers();
    renderDocumentAssignments();
    return;
  }

  const response = await fetch("/api/users", { credentials: "include" });
  const data = await response.json();
  if (!response.ok) {
    usersCache = [];
    syncDepartmentFilterOptions();
    renderUsers();
    renderDocumentAssignments();
    return;
  }

  usersCache = Array.isArray(data.items) ? data.items : [];
  syncDepartmentFilterOptions();
  renderUsers();
  renderDocumentAssignments();
  renderDocuments();
}

async function fetchDocuments() {
  if (!currentSession) {
    documentsCache = [];
    renderDocuments();
    renderDocumentAssignments();
    return;
  }

  const response = await fetch("/api/documents", { credentials: "include" });
  const data = await response.json();

  if (!response.ok) {
    showToast(data.error || "读取文档列表失败");
    return;
  }

  documentsCache = Array.isArray(data.items) ? data.items : [];
  renderDocuments();
  renderDocumentAssignments();
  await fetchWorkbenchTaskActivity();
}

async function login() {
  const username = $("usernameInput").value.trim();
  const password = $("passwordInput").value;
  const button = $("submitLoginBtn");
  const buttonLabel = button?.querySelector("[data-login-label]");

  if (!button || button.disabled) return;

  setLoginFeedback();

  if (!username || !password) {
    setLoginFeedback("请输入用户名和密码");
    return;
  }

  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  if (buttonLabel) buttonLabel.textContent = "正在登录";

  try {
    const response = await fetch("/api/login", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json();

    if (!response.ok) {
      const message = response.status === 401 ? "用户名或密码错误" : (data.error || "登录失败");
      setLoginFeedback(message);
      return;
    }

    currentSession = data.user;
    const returnUrl = getSafeLoginReturnUrl();
    if (returnUrl) {
      window.location.assign(returnUrl);
      return;
    }
    closeLogin();
    setLoggedInState();
    renderHero();
    renderAccountCard();
    await fetchSpecialBoardOrgMeta();
    await fetchDocuments();
    await fetchUsersIfNeeded();
    startHeartbeat();
    showToast("登录成功");
  } catch (_) {
    setLoginFeedback("登录请求失败，请检查服务是否启动");
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (buttonLabel) buttonLabel.textContent = "登 录";
  }
}

function mountSettingsPanels() {
  const pairs = [
    ["adminUsersCard", "settingsUsersMount"],
    ["documentAssignmentCard", "settingsDocumentsMount"],
    ["onlineSessionsCard", "settingsOnlineMount"],
    ["aiAdminCard", "settingsAiMount"],
  ];
  pairs.forEach(([cardId, mountId]) => {
    const card = $(cardId);
    const mount = $(mountId);
    if (card && mount && card.parentElement !== mount) mount.appendChild(card);
  });
}

function setSettingsTab(tab) {
  const key = tab || "users";
  document.querySelectorAll("[data-settings-tab]").forEach((button) => {
    button.classList.toggle("active", button.getAttribute("data-settings-tab") === key);
  });
  ["users", "documents", "online", "ai"].forEach((name) => {
    const pane = $(`settingsPane${name.charAt(0).toUpperCase()}${name.slice(1)}`);
    if (pane) pane.hidden = name !== key;
  });
  if (key === "documents") renderDocumentAssignments();
  if (key === "online") loadOnlineSessions();
  if (key === "ai") loadAiConfig();
}

async function openSettings() {
  if (!currentSession || currentSession.role !== "admin") return;
  mountSettingsPanels();
  if (!specialBoardOrgCache.loaded) await fetchSpecialBoardOrgMeta();
  if (!documentsCache.length) await fetchDocuments();
  renderUsers();
  renderDocumentAssignments();
  $("settingsOverlay").classList.add("open");
  setSettingsTab("users");
}

function closeSettings() {
  const overlay = $("settingsOverlay");
  if (overlay) overlay.classList.remove("open");
}

async function logout() {
  await fetch("/api/logout", {
    method: "POST",
    credentials: "include",
  });

  currentSession = null;
  usersCache = [];
  documentsCache = [];
  portalMessages = [];
  portalMessageMeta = { canCreate: false };
  workbenchTaskActivity = { items: [], totals: { drafted: 0, submitted: 0, reviewed: 0, returned: 0, approved: 0 } };
  specialBoardOrgCache = { loaded: false, depts: [], deptOrg: {}, accountDepartments: [] };
  portalView = "workbench";
  window.AdminLedger?.clear();
  closeDocumentDetail();
  closeDocumentLedgerImport();
  setLoggedInState();
  stopHeartbeat();
  renderHero();
  renderAccountCard();
  renderDocuments();
  closeSettings();
  showToast("已退出登录");
}

function bindEvents() {
  window.AdminLedger?.bind();
  mountSettingsPanels();
  if ($("documentLedgerImportCloseBtn")) $("documentLedgerImportCloseBtn").addEventListener("click", closeDocumentLedgerImport);
  if ($("documentLedgerImportCancelBtn")) $("documentLedgerImportCancelBtn").addEventListener("click", closeDocumentLedgerImport);
  if ($("documentLedgerImportForm")) {
    $("documentLedgerImportForm").addEventListener("submit", (event) => {
      event.preventDefault();
      submitDocumentLedgerImport();
    });
  }
  if ($("documentLedgerImportOverlay")) {
    $("documentLedgerImportOverlay").addEventListener("click", (event) => {
      if (event.target === $("documentLedgerImportOverlay")) closeDocumentLedgerImport();
    });
  }
  $("newDocBtn").addEventListener("click", () => {
    openTemplateModal();
  });
  document.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-open-template]");
    if (!trigger) return;
    event.preventDefault();
    openTemplateModal();
  });
  $("refreshDocsBtn").addEventListener("click", fetchDocuments);
  if ($("portalQuickRefresh")) $("portalQuickRefresh").addEventListener("click", refreshPortalCurrentView);
  if ($("portalQuickNew")) $("portalQuickNew").addEventListener("click", openTemplateModal);
  if ($("portalWorkspaceTrigger")) $("portalWorkspaceTrigger").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleWorkspaceSwitcher();
  });
  document.querySelectorAll("[data-portal-switch]").forEach((button) => {
    button.addEventListener("click", () => {
      const view = button.getAttribute("data-portal-switch") || "workbench";
      closeWorkspaceSwitcher();
      setPortalView(view);
    });
  });
  if ($("portalMessageBtn")) $("portalMessageBtn").addEventListener("click", openPortalMessages);
  if ($("closePortalMessageBtn")) $("closePortalMessageBtn").addEventListener("click", closePortalMessages);
  if ($("portalMessageOverlay")) {
    $("portalMessageOverlay").addEventListener("click", (event) => {
      if (event.target === $("portalMessageOverlay")) closePortalMessages();
    });
  }
  if ($("publishPortalMessageBtn")) $("publishPortalMessageBtn").addEventListener("click", publishPortalMessage);
  document.querySelectorAll("[data-message-emoji]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = $("portalMessageInput");
      if (!input) return;
      input.value += button.getAttribute("data-message-emoji") || "";
      input.focus();
    });
  });
  if ($("portalMessageList")) $("portalMessageList").addEventListener("click", handlePortalMessageAction);
  document.querySelectorAll("[data-open-announcements]").forEach((button) => button.addEventListener("click", openPlatformAnnouncements));
  if ($("closePlatformAnnouncementBtn")) $("closePlatformAnnouncementBtn").addEventListener("click", closePlatformAnnouncements);
  if ($("platformAnnouncementOverlay")) {
    $("platformAnnouncementOverlay").addEventListener("click", (event) => {
      if (event.target === $("platformAnnouncementOverlay")) closePlatformAnnouncements();
    });
  }
  if ($("workbenchTaskDateTrigger")) $("workbenchTaskDateTrigger").addEventListener("click", (event) => {
    event.stopPropagation();
    if ($("workbenchTaskDatePopover")?.hidden) openWorkbenchDatePopover();
    else closeWorkbenchDatePopover();
  });
  if ($("workbenchTaskDatePopover")) $("workbenchTaskDatePopover").addEventListener("click", (event) => event.stopPropagation());
  if ($("workbenchTaskDepartmentTrigger")) $("workbenchTaskDepartmentTrigger").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleWorkbenchTaskDepartmentMenu();
  });
  if ($("workbenchTaskDepartmentMenu")) {
    $("workbenchTaskDepartmentMenu").addEventListener("click", (event) => event.stopPropagation());
    $("workbenchTaskDepartmentMenu").addEventListener("change", (event) => {
      if (event.target === $("workbenchTaskDepartmentAll")) {
        if (event.target.checked) document.querySelectorAll("[data-task-department]").forEach((input) => { input.checked = false; });
      } else if (event.target.matches("[data-task-department]")) {
        $("workbenchTaskDepartmentAll").checked = getSelectedWorkbenchTaskDepartments().length === 0;
      }
      updateWorkbenchDepartmentSummary();
    });
  }
  if ($("workbenchTaskDepartmentDone")) {
    $("workbenchTaskDepartmentDone").addEventListener("click", closeWorkbenchTaskDepartmentMenu);
  }
  document.querySelectorAll("[data-task-date-preset]").forEach((button) => {
    button.addEventListener("click", () => {
      const range = workbenchPresetRange(button.getAttribute("data-task-date-preset"));
      $("workbenchTaskStartDate").value = range.start;
      $("workbenchTaskEndDate").value = range.end;
    });
  });
  if ($("workbenchTaskDateCancel")) $("workbenchTaskDateCancel").addEventListener("click", closeWorkbenchDatePopover);
  if ($("workbenchTaskDateApply")) $("workbenchTaskDateApply").addEventListener("click", async () => {
    const start = $("workbenchTaskStartDate").value;
    const end = $("workbenchTaskEndDate").value;
    if (!start || !end || start > end) {
      showToast("请选择有效的开始和结束日期");
      return;
    }
    workbenchTaskDateRange = { start, end };
    workbenchTaskDepartments = getSelectedWorkbenchTaskDepartments();
    closeWorkbenchDatePopover();
    closeWorkbenchTaskDepartmentMenu();
    renderWorkbenchTaskCompletion();
    await fetchWorkbenchTaskActivity();
  });
  if ($("portalAccountTrigger")) $("portalAccountTrigger").addEventListener("click", (event) => {
    event.stopPropagation();
    togglePortalAccountMenu();
  });
  if ($("portalAccountMenu")) $("portalAccountMenu").addEventListener("click", (event) => event.stopPropagation());
  if ($("portalNavHome")) $("portalNavHome").addEventListener("click", () => setPortalView("workbench"));
  if ($("portalNavWorkspace")) $("portalNavWorkspace").addEventListener("click", resetWorkspaceFilters);
  if ($("portalNavDepartment")) $("portalNavDepartment").addEventListener("click", () => setPortalView("departments"));
  if ($("portalNavReview")) $("portalNavReview").addEventListener("click", () => setPortalView("tasks"));
  if ($("portalNavSpecial")) $("portalNavSpecial").addEventListener("click", () => setPortalView("special"));
  if ($("portalNavLedger")) $("portalNavLedger").addEventListener("click", () => setPortalView("ledger"));
  if ($("portalNavSettings")) $("portalNavSettings").addEventListener("click", openSettings);
  document.querySelectorAll("[data-workbench-open]").forEach((button) => {
    button.addEventListener("click", () => setPortalView(button.getAttribute("data-workbench-open")));
  });
  document.querySelectorAll("[data-quick-status]").forEach((button) => {
    button.addEventListener("click", () => {
      portalView = "workspace";
      $("statusFilter").value = button.getAttribute("data-quick-status") || "all";
      renderDocuments();
    });
  });
  if ($("portalSidebarToggle")) {
    $("portalSidebarToggle").addEventListener("click", () => {
      const shell = document.querySelector(".shell");
      if (!shell) return;
      const collapsed = !shell.classList.contains("sidebar-collapsed");
      setPortalSidebarCollapsed(collapsed);
      try {
        localStorage.setItem(PORTAL_SIDEBAR_STORAGE_KEY, collapsed ? "1" : "0");
      } catch (_) {
      }
    });
  }
  document.addEventListener("click", () => {
    closeWorkbenchDatePopover();
    closeWorkbenchTaskDepartmentMenu();
    closePortalAccountMenu();
  });
  if ($("departmentBackBtn")) {
    $("departmentBackBtn").addEventListener("click", () => {
      const select = $("departmentFilter");
      if (select) select.value = "all";
      renderDocuments();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
  if ($("reviewQueueBtn")) $("reviewQueueBtn").addEventListener("click", openReviewQueue);
  if ($("closeReviewOverlayBtn")) $("closeReviewOverlayBtn").addEventListener("click", closeReviewQueue);
  if ($("closeDocumentDetailBtn")) $("closeDocumentDetailBtn").addEventListener("click", closeDocumentDetail);
  if ($("refreshReviewQueueBtn")) $("refreshReviewQueueBtn").addEventListener("click", renderReviewQueue);
  if ($("reviewDepartmentFilter")) $("reviewDepartmentFilter").addEventListener("change", renderReviewQueue);
  $("searchInput").addEventListener("input", renderDocuments);
  if ($("portalGlobalSearch")) {
    $("portalGlobalSearch").addEventListener("input", (event) => {
      $("searchInput").value = event.target.value;
      if (document.body.classList.contains("portal-embedded")) return;
      portalView = "workspace";
      setPortalActiveNavigation("workspace");
      renderDocuments();
    });
    $("portalGlobalSearch").addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      $("searchInput").value = event.currentTarget.value;
      setPortalView("workspace");
    });
  }
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#portalWorkspaceTrigger, #portalWorkspaceSwitcher")) closeWorkspaceSwitcher();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closeWorkspaceSwitcher();
    closePlatformAnnouncements();
    closePortalMessages();
  });
  $("departmentFilter").addEventListener("change", renderDocuments);
  $("scopeFilter").addEventListener("change", renderDocuments);
  $("statusFilter").addEventListener("change", renderDocuments);
  $("capabilityFilter").addEventListener("change", renderDocuments);
  document.querySelectorAll("#portalWorkbenchHome .workbench-metrics [data-workbench-status]").forEach((button) => {
    button.addEventListener("click", () => {
      portalView = "workspace";
      $("statusFilter").value = button.getAttribute("data-workbench-status") || "all";
      setPortalActiveNavigation("workspace");
      renderDocuments();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
  $("openLoginBtn").addEventListener("click", openLogin);
  $("closeLoginBtn").addEventListener("click", closeLogin);
  if ($("settingsBtn")) $("settingsBtn").addEventListener("click", openSettings);
  if ($("closeSettingsBtn")) $("closeSettingsBtn").addEventListener("click", closeSettings);
  document.querySelectorAll("[data-settings-tab]").forEach((button) => {
    button.addEventListener("click", () => setSettingsTab(button.getAttribute("data-settings-tab")));
  });
  $("closeHistoryBtn").addEventListener("click", closeHistoryModal);
  if ($("closeTemplateBtn")) $("closeTemplateBtn").addEventListener("click", closeTemplateModal);
  document.querySelectorAll("[data-template]").forEach((button) => {
    button.addEventListener("click", () => {
      openEditorByTemplate(button.getAttribute("data-template"));
    });
  });
  $("submitLoginBtn").addEventListener("click", login);
  $("logoutBtn").addEventListener("click", logout);
  $("historyOverlay").addEventListener("click", (event) => {
    if (event.target === $("historyOverlay")) closeHistoryModal();
  });
  if ($("templateOverlay")) {
    $("templateOverlay").addEventListener("click", (event) => {
      if (event.target === $("templateOverlay")) closeTemplateModal();
    });
  }
  if ($("settingsOverlay")) {
    $("settingsOverlay").addEventListener("click", (event) => {
      if (event.target === $("settingsOverlay")) closeSettings();
    });
  }
  if ($("reviewOverlay")) {
    $("reviewOverlay").addEventListener("click", (event) => {
      if (event.target === $("reviewOverlay")) closeReviewQueue();
    });
  }
  if ($("documentDetailOverlay")) {
    $("documentDetailOverlay").addEventListener("click", (event) => {
      if (event.target === $("documentDetailOverlay")) closeDocumentDetail();
    });
  }
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".doc-row-actions")) closeDocumentMenus();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if ($("portalCommandOverlay")?.classList.contains("open")) {
        closePortalCommand(null);
        return;
      }
      closeLogin();
      closeHistoryModal();
      closeTemplateModal();
      closeSettings();
      closeReviewQueue();
      closeDocumentDetail();
      closeDocumentLedgerImport();
    }
    if (event.key === "Enter" && (document.body.classList.contains("logged-out") || $("loginOverlay").classList.contains("open"))) {
      if (document.activeElement === $("usernameInput") || document.activeElement === $("passwordInput")) {
        login();
      }
    }
  });
}

// ── 心跳 ──────────────────────────────────────────────────────────────────────
let _heartbeatTimer = null;
function startHeartbeat() {
  if (_heartbeatTimer) return;
  const ping = () => { if (currentSession) fetch("/api/heartbeat", { method: "POST", credentials: "include" }).catch(() => {}); };
  ping();
  _heartbeatTimer = setInterval(ping, 30000);
}
function stopHeartbeat() {
  clearInterval(_heartbeatTimer);
  _heartbeatTimer = null;
}

// ── 在线账号监控 ──────────────────────────────────────────────────────────────
async function loadOnlineSessions() {
  const el = $("onlineSessionsList");
  if (!el) return;
  try {
    const res = await fetch("/api/admin/online-sessions", { credentials: "include" });
    const data = await res.json();
    if (!res.ok) { el.innerHTML = `<div class="empty">加载失败：${escapeHtml(data.error || "未知错误")}</div>`; return; }
    renderOnlineSessions(data);
  } catch (e) {
    el.innerHTML = `<div class="empty">请求失败：${escapeHtml(e.message)}</div>`;
  }
}

function renderOnlineSessions(data) {
  const el = $("onlineSessionsList");
  if (!el) return;
  const { byUser = [], total = 0 } = data;
  if (byUser.length === 0) {
    el.innerHTML = '<div class="empty">暂无在线账号（心跳 90 秒内算在线）</div>';
    return;
  }
  const rows = byUser.map(u => {
    const multi = u.onlineCount > 1;
    const badge = u.onlineCount > 0
      ? `<span style="background:${multi ? '#fee2e2' : '#dcfce7'};color:${multi ? '#ef4444' : '#16a34a'};padding:2px 8px;border-radius:12px;font-size:11px;font-weight:700;">${u.onlineCount > 0 ? `在线 ${u.onlineCount} 会话` : '离线'}${multi ? ' ⚠️多设备' : ''}</span>`
      : `<span style="background:#f1f5f9;color:#94a3b8;padding:2px 8px;border-radius:12px;font-size:11px;">离线</span>`;
    const deviceRows = u.sessions.map(s => {
      const t = s.lastSeenAt ? new Date(s.lastSeenAt).toLocaleString("zh-CN") : "-";
      const ua = s.userAgent ? s.userAgent.slice(0, 60) : "-";
      return `<div style="font-size:11px;color:#64748b;padding:2px 0 2px 12px;border-left:2px solid ${s.online ? '#22c55e' : '#e2e8f0'};">
        ${s.online ? '🟢' : '⚪'} IP: ${escapeHtml(s.ip)} · 最后活跃: ${t}<br><span style="color:#94a3b8">${escapeHtml(ua)}</span></div>`;
    }).join('');
    return `<div style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
        <strong style="font-size:13px;">${escapeHtml(u.displayName)}</strong>
        <span style="font-size:11px;color:#94a3b8;">${escapeHtml(u.username)} · ${escapeHtml(u.department || '未分配')}</span>
        ${badge}
      </div>
      ${deviceRows}
    </div>`;
  }).join('');
  el.innerHTML = `<div style="font-size:12px;color:#64748b;margin-bottom:8px;">当前在线总会话数：<strong>${total}</strong></div>${rows}
    <button class="ghost" style="margin-top:10px;font-size:12px;" onclick="loadOnlineSessions()">刷新</button>`;
}

// ── AI 管理 ────────────────────────────────────────────────────────────────────
async function loadAiConfig() {
  try {
    const res = await fetch("/api/admin/ai-config", { credentials: "include" });
    const data = await res.json();
    if (!res.ok) return;
    const cfg = data.config || {};
    const enabled = $("aiEnabled");
    const defModel = $("aiDefaultModel");
    const allowed = $("aiAllowedModels");
    const limitUser = $("aiLimitPerUser");
    const limitDept = $("aiLimitPerDept");
    if (enabled) enabled.value = cfg.enabled !== false ? "true" : "false";
    if (defModel) defModel.value = cfg.defaultModel || "deepseek-chat";
    if (allowed) allowed.value = Array.isArray(cfg.allowedModels) ? cfg.allowedModels.join(",") : "deepseek-chat,deepseek-reasoner";
    if (limitUser) limitUser.value = cfg.limitPerUser || 0;
    if (limitDept) limitDept.value = cfg.limitPerDept || 0;
    const logPanel = $("aiLogPanel");
    if (logPanel) logPanel.innerHTML = '<div class="empty">点击「刷新日志」查看调用记录</div>';
  } catch (_) {}
}

async function saveAiConfig() {
  const enabled = $("aiEnabled")?.value === "true";
  const defaultModel = $("aiDefaultModel")?.value.trim() || "deepseek-chat";
  const allowedModels = ($("aiAllowedModels")?.value || "").split(",").map(s => s.trim()).filter(Boolean);
  const limitPerUser = Number($("aiLimitPerUser")?.value) || 0;
  const limitPerDept = Number($("aiLimitPerDept")?.value) || 0;
  try {
    const res = await fetch("/api/admin/ai-config", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled, defaultModel, allowedModels, limitPerUser, limitPerDept }),
    });
    const data = await res.json();
    showToast(res.ok ? "AI 配置已保存" : (data.error || "保存失败"));
  } catch (e) {
    showToast("请求失败：" + e.message);
  }
}

async function loadAiLogs() {
  const logPanel = $("aiLogPanel");
  if (!logPanel) return;
  logPanel.innerHTML = '<div class="empty">加载中...</div>';
  try {
    const res = await fetch("/api/admin/ai-logs", { credentials: "include" });
    const data = await res.json();
    if (!res.ok) { logPanel.innerHTML = `<div class="empty">加载失败</div>`; return; }
    const logs = data.logs || [];
    if (logs.length === 0) { logPanel.innerHTML = '<div class="empty">暂无调用记录</div>'; return; }
    logPanel.innerHTML = logs.map(l => {
      const t = l.ts ? new Date(l.ts).toLocaleString("zh-CN") : "-";
      return `<div style="padding:3px 0;border-bottom:1px solid #e2e8f0;">${t} · <strong>${escapeHtml(l.username)}</strong> [${escapeHtml(l.dept || "-")}] · ${escapeHtml(l.model || "-")} · ${escapeHtml(l.action || "-")} · ${l.ms || 0}ms</div>`;
    }).join('');
  } catch (e) {
    logPanel.innerHTML = `<div class="empty">请求失败</div>`;
  }
}

(async function init() {
  const redirected = await resetClientCacheIfRequested();
  if (redirected) return;
  await ensureLegacyCachesClearedOnce();

  initPortalShell();
  bindEvents();
  await fetchPlatformAnnouncements();

  await fetchSession();

  const returnUrl = getSafeLoginReturnUrl();
  if (currentSession && returnUrl) {
    window.location.replace(returnUrl);
    return;
  }

  if (currentSession) {
    await Promise.all([fetchSpecialBoardOrgMeta(), fetchDocuments(), fetchPortalMessages()]);
    renderDocuments();
    await fetchUsersIfNeeded();
    startHeartbeat();
  } else {
    renderDocuments();
  }

  document.documentElement.dataset.appReady = "1";
})();
