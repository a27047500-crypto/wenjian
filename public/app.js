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
const PORTAL_MOBILE_SIDEBAR_KEY = "sop_workbench_mobile_sidebar_collapsed_v1";
const CUSTOM_FILTER_SELECT_IDS = [
  "departmentFilter",
  "scopeFilter",
  "statusFilter",
  "capabilityFilter",
  "reviewDepartmentFilter",
  "workbenchListStatus",
  "workbenchTemplates",
];
let portalView = "workbench";
let fileViewModule = null;
const BOARD_NAV_VIEWS = ["overview", "files", "plan", "planDashboard", "orgchart"];
let requestedFileId = new URLSearchParams(location.search).get("doc") || "";
let requestedBoardEntry = new URLSearchParams(location.search).get("view") === "special";
let boardNavState = null;
let embeddedBoardTabs = null;
let fileHeader = null;
let hostActive = false;
let hostBoardAvailable = false;
let hostNoticeEngaged = false;
let noticeOpenedFromHeader = false;
let lastHeaderState = "";
let restoringBoardRoute = false;
let departmentShowEmpty = false;
let detailDocumentId = "";
let detailDocumentRecord = null;
let detailInvoker = null;
let detailRequestToken = 0;
let ledgerImportState = null;
let ledgerImportCatalogRevision = null;
let portalCommandResolver = null;
const administratorNotice = {version: "使用帮助", title: "平台任何使用问题，请联系管理员，赵跃or褚宴楠"};
let platformAnnouncements = [administratorNotice];
let templateReleaseHistory = null;
let platformAnnouncementsPaused = false;
const announcementMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const workbenchTimeZone = "Asia/Shanghai";
const workbenchBusinessDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: workbenchTimeZone, year: "numeric", month: "2-digit", day: "2-digit",
});
let workbenchTaskActivity = { state: "loading", cycles: [] };
let workbenchTaskActivityRequest = 0;
let workbenchProgressScope = "all";
let workbenchStatusFilter = "all";
let workbenchTemplateFilter = "all";
// 20261202: display names for usernames found in workbench lifecycle events.
let workbenchActorNames = {};
let workbenchSideTab = "";
const WORKBENCH_PAGE_SIZE = FileViews.pageSize;
let workbenchPage = 1;
let selectedWorkbenchCycleId = "";
let workbenchTaskDateRange = { start: "", end: "" };
let workbenchTaskDepartments = [];
let workbenchTaskAvailableDepartments = [];
let portalMessages = [];
let portalMessageMeta = {
  canCreate: false,
};
let portalMessageLoadError = "";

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
  if (status === "approved") return "已批准 · 待会签";
  if (status === "countersigning") return "会签中";
  if (status === "issued") return "已发行";
  return "草稿";
}

function statusBadgeClass(status) {
  if (status === "submitted") return "orange";
  if (status === "returned") return "red";
  if (status === "issued") return "green";
  if (status === "approved" || status === "countersigning") return "blue";
  return "gray";
}

function historyActionLabel(action) {
  if (action === "submit") return "提交审核";
  if (action === "approve") return "体系工程师审核批准";
  if (action === "countersign") return "发起 OA 会签";
  if (action === "issue") return "确认发行";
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
  const boardFrame = $("specialBoardFrame");
  if (!loggedIn && boardFrame?.dataset.loaded === "1") {
    boardNavState = null;
    restoringBoardRoute = false;
    delete boardFrame.dataset.loaded;
    delete boardFrame.dataset.account;
    boardFrame.contentWindow.location.replace("about:blank");
  }
  const canCreateDocument = loggedIn && currentSession.role !== "viewer";
  const departmentAccount = loggedIn && currentSession.role === "editor";
  const isAdminSession = loggedIn && currentSession.role === "admin";
  if (!isAdminSession && portalView === "ledger") portalView = "workbench";
  document.body.classList.toggle("logged-in", loggedIn);
  document.body.classList.toggle("logged-out", !loggedIn);
  window.WorkbenchGuide?.setUser(currentSession);
  if (!loggedIn) {
    closePlatformAnnouncements();
    platformAnnouncementsPaused = false;
  }
  syncPlatformAnnouncement();
  document.body.classList.toggle("portal-department-account", departmentAccount);
  $("openLoginBtn").hidden = loggedIn;
  $("logoutBtn").hidden = !loggedIn;
  if ($("portalAccount")) $("portalAccount").hidden = !loggedIn;
  $("newDocBtn").hidden = !canCreateDocument;
  const toolbarNewDocBtn = $("toolbarNewDocBtn");
  if (toolbarNewDocBtn) toolbarNewDocBtn.hidden = !canCreateDocument;
  const settingsBtn = $("settingsBtn");
  if (settingsBtn) settingsBtn.hidden = true;
  const portalMessageLabel = $("portalMessageLabel");
  const portalMessageButton = $("portalMessageBtn");
  const portalMessageText = isAdminSession ? "收到的留言" : "向管理员留言";
  if (portalMessageLabel) portalMessageLabel.textContent = portalMessageText;
  $("portalMessageTitle").textContent = portalMessageText;
  $("closePortalMessageBtn").setAttribute("aria-label", "关闭" + portalMessageText);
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

  if (quickNew) quickNew.hidden = !canCreateDocument || portalView === "departments" || portalView === "special" || portalView === "ledger";
  $("workbenchTemplateTitle").textContent = canCreateDocument ? "选个模板，开始编制吧" : "文件编制指南";
  if (departmentNav) departmentNav.hidden = !loggedIn || !canUseDepartmentOverview();
  if (reviewNav) reviewNav.hidden = !loggedIn || currentSession?.role === "viewer";
  if (settingsNav) settingsNav.hidden = !isAdminSession;
  if (ledgerNav) ledgerNav.hidden = !isAdminSession;
  if (ledgerSubnav) ledgerSubnav.hidden = !isAdminSession;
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
  for (const [view, item] of Object.entries(mapping)) {
    if (!item) continue;
    item.classList.toggle("active", view === key);
    if (view === key) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
}

function clearDocumentFilters() {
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
}

function resetWorkspaceFilters() {
  window.FileViews?.reset("documents");
  clearDocumentFilters();
  portalView = "workspace";
  setPortalActiveNavigation("workspace");
  renderDocuments();
  scrollPortalWorkspaceToTop();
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
  scrollPortalWorkspaceToTop();
}

function updatePortalPageTitle() {
  const title = $("portalPageTitle");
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

function scrollPortalWorkspaceToTop() {
  const workspace = document.querySelector(".portal-workspace");
  workspace?.scrollTo({ top: 0, behavior: "instant" });
  window.scrollTo({ top: 0, behavior: "instant" });
}

function setPortalView(view) {
  const next = String(view || "workbench");
  if (next === "departments" && !canUseDepartmentOverview()) return;
  if (next === "tasks" && (!currentSession || currentSession.role === "viewer")) return;
  if (next === "special" && !currentSession) return;
  if (next === "ledger" && currentSession?.role !== "admin") return;
  const returningToBoard = next === "special" && portalView !== "special" && $("specialBoardFrame")?.dataset.loaded === "1";
  if (next === "special" && portalView !== next && !boardHostEmbedded() && new URL(location.href).searchParams.get("view") !== "special") {
    history.replaceState({ ...history.state, portalView }, "");
  }
  portalView = ["workbench", "workspace", "tasks", "departments", "special", "ledger"].includes(next) ? next : "workbench";
  setPortalActiveNavigation(portalView);
  updatePortalChrome();
  renderDocuments();
  if (returningToBoard) {
    if (!restoringBoardRoute) announceBoardHost();
    revalidateBoardPreview();
  }
  scrollPortalWorkspaceToTop();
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
  const showDocuments = !isWorkbench && !isSpecial && !isLedger;
  const documentModule = $("documentsModule");
  if (documentModule) documentModule.hidden = !showDocuments;
  if (!isWorkbench && $("documentDetailOverlay")?.open) {
    closeDocumentLedgerImport();
    closeDocumentDetail();
  }
  if ((!showDocuments || portalView === "departments") && $("documentInspectorMount")?.hidden === false) closeDocumentDetail();
  if (statusStrip) statusStrip.hidden = portalView !== "workspace";
  if (toolbar) toolbar.hidden = portalView === "departments" || isSpecial || isLedger || isWorkbench;
  if (workbench) workbench.hidden = !isWorkbench;
  if (documentList) documentList.hidden = isWorkbench || isLedger;
  if (dashboard) dashboard.hidden = isSpecial || isLedger;
  if (specialBoardView) specialBoardView.hidden = !isSpecial;
  if (ledgerView) ledgerView.hidden = !isLedger;
  if (shell) {
    const previousView = shell.dataset.portalView;
    if (currentSession) shell.dataset.portalView = portalView;
    else delete shell.dataset.portalView;
    if (previousView !== shell.dataset.portalView) syncPortalSidebarPreference();
    if (!isSpecial && shell.classList.contains("special-view-active") && !boardHostEmbedded()) {
      const url = new URL(location.href);
      if (url.searchParams.get("view") === "special") {
        ["view", "board", "dept"].forEach(key => url.searchParams.delete(key));
        history[currentSession ? "pushState" : "replaceState"]({ ...history.state, portalView }, "", url);
      }
    }
    shell.classList.toggle("special-view-active", isSpecial);
    shell.classList.toggle("ledger-view-active", isLedger);
  }
  if (isSpecial) ensureSpecialBoardFrame();
  syncBoardRail();
  renderBoardHostNav();
  if (isLedger) window.AdminLedger?.ensureLoaded({ username: currentSession?.username });
  if ($("departmentFilter")) $("departmentFilter").hidden = !canOverview;
  if ($("scopeFilter")) $("scopeFilter").hidden = portalView === "tasks";
  if ($("statusFilter")) $("statusFilter").hidden = portalView === "tasks";
  if ($("capabilityFilter")) $("capabilityFilter").hidden = portalView === "tasks";
  syncCustomFilterSelects();
  const fileFilterMenu = $("documentsFilterMenu");
  if (fileFilterMenu) {
    $("statusFilter").hidden = true; // Workspace status is selected directly on the card header.
    const controls = [...fileFilterMenu.querySelectorAll("select")].filter(select => !select.hidden);
    const active = controls.filter(select => select.value !== "all").length;
    $("documentsFilterToggle").hidden = !controls.length;
    $("documentsFilterCount").textContent = String(active);
    $("documentsFilterCount").hidden = !active;
    $("documentsClearFilters").disabled = !active;
  }
  updatePortalChrome();
}

async function openRequestedFile() {
  if (!requestedFileId || !currentSession) return;
  const id = requestedFileId;
  requestedFileId = "";
  if (!documentsCache.some(item => item.id === id)) {
    showToast("文件不存在或当前账号无权查看");
    return;
  }
  await openDocumentDetail(id);
}

function openRequestedBoard() {
  if (!requestedBoardEntry || !currentSession) return;
  requestedBoardEntry = false;
  setPortalView("special");
}

function boardHostEmbedded() {
  // The integrated frame uses the very same visual shell as the standalone site.
  return window.parent !== window;
}

function setNativeFileHeader(enabled) {
  const body = document.body;
  if (body.classList.contains("file-native-header") === enabled) return;
  const topbar = document.querySelector(".shell > .topbar");
  const nav = topbar.querySelector(".workspace-tabs");
  const brand = document.querySelector(".shell .brand");
  const ticker = $("portalNews");
  const sidebar = document.querySelector(".portal-sidebar");
  if (enabled) {
    topbar.prepend(brand);
    $("filePortalTitle").textContent = fileHeader?.getWorkspaceTitle?.() || "文件中心";
    $("filePortalCloseTab").hidden = typeof fileHeader.closeTab !== "function";
    $("filePortalControls").append(ticker);
  } else {
    sidebar.prepend(brand);
    sidebar.parentElement.before(ticker);
  }
  body.classList.toggle("file-native-header", enabled);
  body.classList.toggle("portal-embedded", !enabled);
  nav.setAttribute("aria-label", enabled ? "Portal 工作区" : "专项导航");
  $("filePortalControls").hidden = !enabled;
  $("filePortalBrandHome").hidden = !enabled;
  if (enabled) {
    $("filePortalRefresh").hidden = typeof fileHeader.refresh !== "function";
    syncPortalSidebarPreference();
  }
}

function publishFileHeader() {
  if (!fileHeader) return;
  const hasBoard = currentSession && portalView === "special" && boardNavState?.allowed.length;
  const docked = typeof fileHeader.goHome === "function" &&
    !!currentSession && !!document.querySelector(".shell[data-portal-view]");
  setNativeFileHeader(docked);
  const state = {
    docked,
    notice: currentSession ? {
      title: administratorNotice.title,
      paused: platformAnnouncementsPaused,
      pauseAvailable: !announcementMotion.matches,
      motionPaused: !hostActive || document.hidden || hostNoticeEngaged || announcementMotion.matches ||
        platformAnnouncementsPaused || $("platformAnnouncementOverlay").classList.contains("open"),
    } : null,
    board: hasBoard ? {
      allowed: [...boardNavState.allowed],
      active: boardNavState.view === "dept" ? "orgchart" : boardNavState.view,
      blocked: boardNavState.blocked,
    } : null,
  };
  const serialized = JSON.stringify(state);
  if (serialized === lastHeaderState) return;
  lastHeaderState = serialized;
  fileHeader.update?.(state);
}

function connectFileHeader() {
  if (fileHeader || !boardHostEmbedded()) return;
  let host;
  try { host = window.parent.PortalFileHeader; } catch { return; }
  if (typeof host?.connect !== "function") return;
  const actions = {
    async getNotificationAccount() {
      const username = currentSession?.username;
      if (!username || !hostActive) return "";
      const response = await fetch("/api/session", {cache: "no-store", credentials: "include"});
      if (!response.ok) return "";
      const {user} = await response.json();
      return hostActive && currentSession?.username === username && user?.username === username ? username : "";
    },
    openNotice() {
      if (!hostActive || !currentSession) return;
      noticeOpenedFromHeader = true;
      openPlatformAnnouncements();
    },
    togglePause() {
      if (hostActive && currentSession && !$("portalNewsPause").hidden) $("portalNewsPause").click();
    },
    setNoticeEngaged(engaged) {
      const next = hostActive && engaged === true;
      if (hostNoticeEngaged === next) return;
      hostNoticeEngaged = next;
      syncPlatformAnnouncement();
    },
    navigateBoard(view) {
      if (!hostActive || !hostBoardAvailable || !currentSession || portalView !== "special" ||
          boardNavState?.blocked || !boardNavState?.allowed.includes(view)) return;
      const button = [...$("portalBoardNav").children].find(item => item.dataset.boardView === view);
      button?.click();
    },
    setHostState({active, boardAvailable}) {
      const nextActive = active === true;
      const nextBoard = nextActive && boardAvailable === true;
      if (hostActive === nextActive && hostBoardAvailable === nextBoard) return;
      hostActive = nextActive;
      hostBoardAvailable = nextBoard;
      if (!hostActive) hostNoticeEngaged = false;
      if (!fileHeader) return; // A host may send its initial layout during connect().
      if (hostActive && currentSession) syncPortalSidebarPreference();
      renderBoardHostNav();
      announceBoardHost();
      syncPlatformAnnouncement();
    },
  };
  fileHeader = host.connect(window, actions);
  if (!fileHeader) { hostActive = hostBoardAvailable = false; return; }
  document.body.classList.add("file-header-connected");
  $("fileLoginHome").hidden = typeof fileHeader.goHome !== "function";
  renderBoardHostNav();
  announceBoardHost();
  syncPlatformAnnouncement();
}

function releaseFileHeader() {
  const connection = fileHeader;
  if (!connection) return;
  setNativeFileHeader(false);
  fileHeader = null;
  hostActive = hostBoardAvailable = hostNoticeEngaged = noticeOpenedFromHeader = false;
  lastHeaderState = "";
  document.body.classList.remove("file-header-connected");
  $("fileLoginHome").hidden = true;
  connection.release();
}

// The company Portal has its own header. Use its native workspace-tab styling
// for this file workspace and let the board own its navigation in smaller hosts.
function createEmbeddedBoardTabs(nav) {
  const owner = window.frameElement;
  const portal = owner?.closest("#portal-root");
  const strip = portal?.querySelector(".brandbar #workspace-tabs");
  if (!strip || !owner.matches("#embedded-workspace > iframe.embedded-frame")) return null;
  const host = strip.ownerDocument.createElement("div");
  host.dataset.sopBoardTabs = "";
  host.setAttribute("role", "group");
  host.setAttribute("aria-label", nav.getAttribute("aria-label"));
  host.style.cssText = "display:flex;align-items:flex-end;flex:none;height:100%;";
  const compactStyle = strip.ownerDocument.createElement("style");
  compactStyle.textContent = `
    @media (max-width: 620px) {
      .portal.app-embedded:has(#embedded-workspace > iframe.is-active[data-sop-board-active]) .brandbar {
        .portal-name, #embedded-status { display: none; }
        .top-search { flex: 0 1 100px; min-width: 62px; width: 26vw; margin-inline: 4px; }
        .top-search input { min-width: 0; }
      }
    }`;
  strip.ownerDocument.head.append(compactStyle);
  const items = [];
  for (const source of nav.querySelectorAll("button[data-board-view]")) {
    const tab = host.ownerDocument.createElement("span");
    tab.className = "workspace-tab";
    const button = source.cloneNode(true);
    button.removeAttribute("aria-controls");
    button.className = "workspace-tab-main";
    // These file tabs live in the parent Portal, outside this document's font styles.
    if (document.documentElement.dataset.platformOs === "windows") {
      button.style.fontFamily = getComputedStyle(source).fontFamily;
    }
    const svg = button.querySelector("svg");
    const symbol = document.querySelector(svg.querySelector("use").getAttribute("href"));
    svg.classList.add("icon");
    svg.setAttribute("viewBox", symbol.getAttribute("viewBox") || "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.7");
    svg.replaceChildren(...Array.from(symbol.children, child => child.cloneNode(true)));
    button.addEventListener("click", () => source.click());
    tab.append(button);
    host.append(tab);
    items.push({source, button, tab});
  }
  host.addEventListener("keydown", event => {
    const buttons = items.filter(item => !item.source.hidden && !item.source.disabled).map(item => item.button);
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    const next = {ArrowLeft: (index - 1 + buttons.length) % buttons.length, ArrowRight: (index + 1) % buttons.length,
      Home: 0, End: buttons.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[next].focus();
  });
  function fits() {
    if (strip.clientWidth < 620) return false;
    const workspaceTabs = Array.from(strip.querySelectorAll(":scope > [data-workspace-tab]"));
    const occupied = workspaceTabs.reduce((width, tab) => width + tab.offsetWidth + 4, 16);
    return strip.clientWidth - occupied >= 360;
  }
  function sync() {
    owner.toggleAttribute("data-sop-board-active", portalView === "special" && !!currentSession);
    if (fileHeader || !fits() || nav.hidden || !portal.classList.contains("app-embedded") || !owner.classList.contains("is-active")) {
      host.remove();
      return;
    }
    for (const {source, button, tab} of items) {
      tab.hidden = source.hidden;
      button.disabled = source.disabled;
      const active = source.getAttribute("aria-current") === "page";
      tab.classList.toggle("is-active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    // Portal rebuilds this strip when the user opens or closes a workspace.
    const active = strip.querySelector(":scope > [data-workspace-tab].is-active");
    if (active && host.previousElementSibling !== active) active.after(host);
  }
  let hadSpace = fits();
  function refresh() {
    const space = fits();
    if (space !== hadSpace) {
      hadSpace = space;
      announceBoardHost();
    }
    renderBoardHostNav();
  }
  const tabsObserver = new MutationObserver(refresh);
  tabsObserver.observe(strip, {childList: true});
  tabsObserver.observe(owner, {attributes: true, attributeFilter: ["class"]});
  tabsObserver.observe(portal, {attributes: true, attributeFilter: ["class"]});
  const sizeObserver = new ResizeObserver(refresh);
  sizeObserver.observe(strip);
  window.addEventListener("pagehide", event => {
    host.remove();
    owner.removeAttribute("data-sop-board-active");
    if (!event.persisted) { tabsObserver.disconnect(); sizeObserver.disconnect(); compactStyle.remove(); }
  });
  window.addEventListener("pageshow", sync);
  return {fits, sync};
}

function currentBoardRoute() {
  const params = new URLSearchParams(location.search);
  const view = params.get("board");
  if (params.get("view") !== "special" || !(BOARD_NAV_VIEWS.includes(view) || view === "dept")) return null;
  return { view, dept: view === "dept" ? params.get("dept") || "" : "" };
}

function writeBoardRoute(replace = false) {
  if (!boardNavState || portalView !== "special" || boardHostEmbedded()) return;
  const url = new URL(location.href);
  url.searchParams.set("view", "special");
  url.searchParams.set("board", boardNavState.view);
  if (boardNavState.view === "dept") url.searchParams.set("dept", boardNavState.dept);
  else url.searchParams.delete("dept");
  if (url.href !== location.href) history[replace ? "replaceState" : "pushState"]({ ...history.state, portalView }, "", url);
}

// Keep the platform rail level with the board's visible content, including its compact directory.
let watchedBoardContent = null;
let boardRailObserver = null;

function syncBoardRail() {
  const frame = $("specialBoardFrame");
  const doc = portalView === "special" && currentSession ? frame?.contentDocument : null;
  const main = doc?.getElementById("mainContent");
  if ((main || null) === watchedBoardContent) return;

  const rail = document.querySelector(".portal-sidebar");
  boardRailObserver?.disconnect();
  boardRailObserver = null;
  watchedBoardContent = main || null;
  if (!rail) return;
  if (!main) {
    rail.style.removeProperty("--special-content-start");
    rail.style.removeProperty("--special-content-end");
    return;
  }

  const regions = [main, doc.getElementById("orgDirectoryPane")].filter(Boolean);
  function alignRail() {
    const boxes = regions.map(region => region.getBoundingClientRect()).filter(box => box.width && box.height);
    if (!boxes.length) return;
    const top = Math.min(...boxes.map(box => box.top));
    const bottom = Math.max(...boxes.map(box => box.bottom));
    rail.style.setProperty("--special-content-start", Math.max(0,top) + "px");
    rail.style.setProperty("--special-content-end", Math.max(0,frame.clientHeight-bottom) + "px");
  }
  boardRailObserver = new ResizeObserver(alignRail);
  for (const region of regions) boardRailObserver.observe(region);
  boardRailObserver.observe(frame);
  alignRail();
}

function announceBoardHost() {
  if (portalView !== "special") return;
  const available = fileHeader ? hostBoardAvailable : !boardHostEmbedded() || embeddedBoardTabs?.fits();
  $("specialBoardFrame")?.contentWindow?.postMessage({ type: available ? "special-board:host-ready" : "special-board:host-release" }, location.origin);
}

function renderBoardHostNav() {
  const nav = $("portalBoardNav");
  if (!nav) return;
  publishFileHeader();
  const space = fileHeader ? hostBoardAvailable : !boardHostEmbedded() || embeddedBoardTabs?.fits();
  nav.hidden = !(portalView === "special" && currentSession && boardNavState?.allowed.length && space);
  if (nav.hidden) { embeddedBoardTabs?.sync(); return; }
  const selected = boardNavState.view === "dept" ? "orgchart" : boardNavState.view;
  for (const button of nav.querySelectorAll("[data-board-view]")) {
    button.hidden = !boardNavState.allowed.includes(button.dataset.boardView);
    button.disabled = boardNavState.blocked;
    if (button.dataset.boardView === selected) {
      button.setAttribute("aria-current", "page");
      const item = button.getBoundingClientRect();
      const strip = nav.getBoundingClientRect();
      // scrollLeft uses layout pixels; viewport rectangles include the platform scale.
      if (strip.width) {
        const layoutPixels = nav.clientWidth / strip.width;
        if (item.right > strip.right) nav.scrollLeft += (item.right - strip.right) * layoutPixels;
        else if (item.left < strip.left) nav.scrollLeft += (item.left - strip.left) * layoutPixels;
      }
    } else button.removeAttribute("aria-current");
  }
  embeddedBoardTabs?.sync();
}

function bindBoardHostNav() {
  const nav = $("portalBoardNav");
  const frame = $("specialBoardFrame");
  if (!frame) return;
  frame.addEventListener("load", syncBoardRail);
  if (!nav) return;
  if (boardHostEmbedded()) {
    connectFileHeader();
    if (!fileHeader) embeddedBoardTabs = createEmbeddedBoardTabs(nav);
    window.addEventListener("pagehide", releaseFileHeader);
    window.addEventListener("pageshow", connectFileHeader);
    window.addEventListener("portal-file-header-ready", connectFileHeader);
  }
  const searchToggle = $("portalBoardSearchToggle");
  if (searchToggle && !boardHostEmbedded()) {
    const closeSearch = () => searchToggle.setAttribute("aria-expanded", "false");
    searchToggle.addEventListener("click", () => {
      const open = searchToggle.getAttribute("aria-expanded") !== "true";
      searchToggle.setAttribute("aria-expanded", String(open));
      if (open) $("portalGlobalSearch").focus();
    });
    searchToggle.parentElement.addEventListener("focusout", event => {
      if (!searchToggle.parentElement.contains(event.relatedTarget)) closeSearch();
    });
    $("portalGlobalSearch").addEventListener("keydown", event => {
      if (event.key === "Escape" && searchToggle.getAttribute("aria-expanded") === "true") {
        event.preventDefault();
        closeSearch();
        searchToggle.focus();
      }
    });
    (window.PlatformViewport?.maxWidth(600) ?? window.matchMedia("(max-width: 600px)")).addEventListener("change", closeSearch);
  }
  frame.addEventListener("load", announceBoardHost);
  window.addEventListener("message", event => {
    const message = event.data;
    if (event.origin !== location.origin || event.source !== frame.contentWindow || !currentSession ||
        frame.dataset.account !== currentSession.username || message?.type !== "special-board:nav-state" ||
        !Array.isArray(message.allowed) || !(BOARD_NAV_VIEWS.includes(message.view) || message.view === "dept")) return;
    const first = !boardNavState;
    boardNavState = {
      allowed: BOARD_NAV_VIEWS.filter(view => message.allowed.includes(view)),
      view: message.view, dept: String(message.dept || ""), blocked: message.blocked === true,
    };
    renderBoardHostNav();
    writeBoardRoute(restoringBoardRoute || (first && new URLSearchParams(location.search).get("view") === "special"));
    restoringBoardRoute = false;
  });
  nav.addEventListener("click", event => {
    const button = event.target.closest("[data-board-view]");
    if (button && !nav.hidden && !button.hidden && !button.disabled) {
      frame.contentWindow.postMessage({ type: "special-board:navigate", view: button.dataset.boardView }, location.origin);
    }
  });
  nav.addEventListener("keydown", event => {
    const items = [...nav.querySelectorAll("button:not([hidden]):enabled")];
    const index = items.indexOf(event.target);
    if (index < 0) return;
    const keys = { ArrowLeft: (index + items.length - 1) % items.length, ArrowRight: (index + 1) % items.length, Home: 0, End: items.length - 1 };
    if (keys[event.key] === undefined) return;
    event.preventDefault();
    items[keys[event.key]].focus();
  });
  if (!boardHostEmbedded()) window.addEventListener("popstate", () => {
    if (!currentSession) return;
    if (new URLSearchParams(location.search).get("view") !== "special") {
      if (portalView === "special") setPortalView(history.state?.portalView || "workbench");
      return;
    }
    const route = currentBoardRoute();
    restoringBoardRoute = true;
    setPortalView("special");
    if (boardNavState && route) frame.contentWindow.postMessage({ type: "special-board:navigate", ...route }, location.origin);
    else announceBoardHost();
  });
  if (frame.dataset.loaded === "1") announceBoardHost();
}

function ensureSpecialBoardFrame({ reload = false } = {}) {
  const frame = $("specialBoardFrame");
  if (!frame || !currentSession) return;
  const sameAccount = frame.dataset.account === currentSession.username;
  if (!reload && sameAccount && frame.dataset.loaded === "1") return;
  const target = new URL("/special-board.html?embedded=portal", location.origin);
  const route = currentBoardRoute() || (sameAccount && boardNavState);
  if (route) {
    target.searchParams.set("view", route.view);
    if (route.view === "dept") target.searchParams.set("dept", route.dept);
  }
  if (reload) target.searchParams.set("refresh", Date.now());
  boardNavState = null;
  if (frame.dataset.loaded === "1") frame.contentWindow.location.replace(target.href);
  else frame.src = target.href;
  frame.dataset.loaded = "1";
  frame.dataset.account = currentSession.username;
}

async function revalidateBoardPreview() {
  const frame = $("specialBoardFrame");
  const board = frame?.contentWindow;
  const revision = board?.document.querySelector('meta[name="board-revision"]')?.content;
  if (!revision || !board.canRefreshBoardPreview?.()) return;
  const activeDocument = board.document;
  try {
    const response = await fetch("/special-board.html", {
      method: "HEAD", cache: "no-store", headers: { "If-None-Match": 'W/"' + revision + '"' },
    });
    if (response.status === 200 && response.headers.has("ETag") && portalView === "special"
        && board.document === activeDocument && board.canRefreshBoardPreview()) {
      const entry = new URL(board.location.href);
      const activeView = board.app?.currentViewType;
      if (BOARD_NAV_VIEWS.includes(activeView) || activeView === "dept") entry.searchParams.set("view", activeView);
      else entry.searchParams.delete("view");
      if (activeView === "dept") entry.searchParams.set("dept", board.app.currentDept);
      else entry.searchParams.delete("dept");
      board.location.replace(entry);
    }
  } catch {
    // The loaded board remains available while the local preview is offline.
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
  // 20261201: the workbench list has its own search; the extra global search
  // box is no longer mounted beside "新增文件" (it is hidden in CSS as well).
  void searchMount; void searchControl;
}

function initPortalShell() {
  try {
    document.body.classList.toggle("portal-embedded", window.self !== window.top);
  } catch (_) {
    document.body.classList.add("portal-embedded");
  }

  if (document.body.classList.contains("portal-embedded")) {
    const brand = document.querySelector(".shell > .topbar > .brand");
    if (brand) document.querySelector(".portal-sidebar").prepend(brand);
    // The host supplies the navigation header. Keep the same live ticker visible inside the frame.
    const ticker = $("portalNews");
    if (ticker) document.querySelector(".portal-shell-body").before(ticker);
  }
  mountEmbeddedPortalTools();

  $("filePortalBrandHome").addEventListener("click", () => fileHeader?.goHome());
  $("filePortalHome").addEventListener("click", () => fileHeader?.goHome());
  $("fileLoginHome").addEventListener("click", () => fileHeader?.goHome());
  $("filePortalCloseTab").addEventListener("click", () => fileHeader?.closeTab?.());
  $("filePortalRefresh").addEventListener("click", () => fileHeader?.refresh?.());
  $("filePortalNotifications").addEventListener("click", event => {
    if (fileHeader?.openNotifications) fileHeader.openNotifications(event.currentTarget);
    else fileHeader?.openTools?.("notifications", event.currentTarget);
  });

  const shell = document.querySelector(".shell");
  const toggle = $("portalSidebarToggle");
  if (!shell || !toggle) return;
  (window.PlatformViewport?.maxWidth(899) ?? window.matchMedia("(max-width: 899px)")).addEventListener("change", () => syncPortalSidebarPreference());
  syncPortalSidebarPreference();
  initCustomFilterSelects();
}

function portalSidebarPreferenceKey() {
  return (window.PlatformViewport?.maxWidth(899) ?? window.matchMedia("(max-width: 899px)")).matches
    ? PORTAL_MOBILE_SIDEBAR_KEY : PORTAL_SIDEBAR_STORAGE_KEY;
}

function syncPortalSidebarPreference() {
  const shared = currentSession && fileHeader?.getRailPreference?.();
  if (typeof shared === "boolean") {
    setPortalSidebarCollapsed(shared);
    return;
  }
  const key = portalSidebarPreferenceKey();
  let collapsed = key === PORTAL_MOBILE_SIDEBAR_KEY;
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) collapsed = saved === "1";
  } catch (_) {
  }
  setPortalSidebarCollapsed(collapsed);
}

function setPortalSidebarCollapsed(collapsed, animate = false) {
  const shell = document.querySelector(".shell");
  const toggle = $("portalSidebarToggle");
  if (!shell || !toggle) return;
  const next = !!collapsed;
  shell.dataset.railMotion = animate ? "user" : "restored";
  shell.classList.toggle("sidebar-collapsed", next);
  const accessibleLabel = next ? "展开导航" : "收起导航";
  toggle.title = accessibleLabel;
  toggle.setAttribute("aria-label", accessibleLabel);
  toggle.setAttribute("aria-expanded", next ? "false" : "true");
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
  const label = select.getAttribute("aria-label");
  if (label) trigger.setAttribute("aria-label", label + "，" + value.textContent);

  // Update options in place so background refreshes preserve keyboard focus.
  while (menu.children.length > select.options.length) menu.lastElementChild.remove();
  Array.from(select.options).forEach((option, index) => {
    let button = menu.children[index];
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.tabIndex = -1;
      button.className = "filter-select-option";
      button.setAttribute("role", "option");
      button.dataset.filterOptionIndex = String(index);
      button.innerHTML = portalIcon("check") + "<span></span>";
      menu.appendChild(button);
    }
    button.lastElementChild.textContent = option.textContent;
    button.disabled = option.disabled;
    button.hidden = option.hidden;
    button.classList.toggle("selected", option.selected);
    button.setAttribute("aria-selected", String(option.selected));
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
  if (select.closest("#portalWorkbenchHome")) closeWorkbenchDatePopover();
  menu.style.removeProperty("max-height");
  const rect = trigger.getBoundingClientRect();
  const menuHeight = menu.getBoundingClientRect().height;
  const spaceBelow = window.innerHeight - rect.bottom;
  const above = spaceBelow < menuHeight + 8 && rect.top > spaceBelow;
  shell.classList.toggle("drop-up", above);
  const available = Math.max(0, (above ? rect.top : spaceBelow) - 8);
  if (menuHeight > available && menuHeight > 0) {
    // The workspace can scale independently of the browser's CSS viewport.
    menu.style.maxHeight = Math.floor(available * menu.offsetHeight / menuHeight) + "px";
  }
  const selected = menu.querySelector(".filter-select-option.selected:not([hidden]):enabled") || menu.querySelector(".filter-select-option:not([hidden]):enabled");
  if (selected) {
    selected.focus({ preventScroll: true });
    if (selected.offsetTop < menu.scrollTop) menu.scrollTop = selected.offsetTop;
    else if (selected.offsetTop + selected.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = selected.offsetTop + selected.offsetHeight - menu.clientHeight;
    }
  }
}

function enhanceFilterSelect(select) {
  if (!select || select.closest("#documentsFilterMenu") || select.dataset.customFilterReady === "1") return;
  select.dataset.customFilterReady = "1";
  const shell = document.createElement("div");
  shell.className = "filter-select-shell";
  shell.dataset.filterSelect = select.id;
  select.parentNode.insertBefore(shell, select);
  shell.appendChild(select);
  select.classList.add("filter-select-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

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
  menu.setAttribute("aria-label", select.getAttribute("aria-label") || select.title || "筛选选项");
  menu.hidden = true;
  trigger.setAttribute("aria-controls", menu.id);
  shell.appendChild(menu);

  menu.addEventListener("click", event => {
    const button = event.target.closest("[data-filter-option-index]");
    if (!button) return;
    const option = select.options[Number(button.dataset.filterOptionIndex)];
    if (!option || option.disabled || option.hidden) return;
    select.value = option.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    closeCustomFilterSelects();
    trigger.focus({ preventScroll: true });
  });
  shell.addEventListener("keydown", event => {
    if (event.key === "Tab" && shell.classList.contains("open")) {
      trigger.focus({ preventScroll: true });
      closeCustomFilterSelects();
    }
  });
  trigger.addEventListener("click", () => openCustomFilterSelect(select));
  trigger.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!shell.classList.contains("open")) openCustomFilterSelect(select);
    const options = Array.from(menu.querySelectorAll(".filter-select-option:not([hidden]):enabled"));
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
    const options = Array.from(menu.querySelectorAll(".filter-select-option:not([hidden]):enabled"));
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
  window.AccountAvatar.setUser(currentSession);
  const line = $("identityLine");
  if (!currentSession) {
    if (line) line.textContent = "未登录";
    return;
  }
  const name = currentSession.displayName || currentSession.username;
  const department = currentSession.department || roleLabel(currentSession.role);
  if (line) line.textContent = `${name} · ${department}`;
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
  $("renameOwnAccount").hidden = currentSession?.role !== "admin";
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
  const counts = { all: items.length, submitted: 0, returned: 0, draft: 0, approved: 0, countersigning: 0, issued: 0 };
  for (const item of items) {
    const status = item.workflow?.status || "draft";
    if (status !== "all" && Object.hasOwn(counts, status)) counts[status]++;
  }
  renderDocumentStatusCards($("statusStrip"), counts, $("statusFilter").value);
}

function updateDepartmentBackButton() {
  const button = $("departmentBackBtn");
  if (!button) return;
  const show = portalView === "workspace" && canUseDepartmentOverview() && getDepartmentFilterValue() !== "all";
  button.hidden = !show;
}

function getFilteredDocuments({ ignoreStatus = false } = {}) {
  const keyword = $("searchInput").value.trim().toLowerCase();
  const department = getDepartmentFilterValue();
  const scope = portalView === "tasks" ? "all" : $("scopeFilter").value;
  const status = $("statusFilter").value;
  const capability = portalView === "tasks" ? "all" : $("capabilityFilter").value;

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

function isPortalTaskDocument(item) {
  if (item.canStartCountersign || item.canIssue) return true;
  if (currentSession?.role === "admin") return Boolean(item.canReview);
  return !!currentSession && currentSession.role !== "viewer" && item.canSubmit
    && ["draft", "returned"].includes(item.workflow?.status || "draft");
}

function getTaskDocuments() {
  return getFilteredDocuments({ ignoreStatus: true }).filter(isPortalTaskDocument);
}

function getDocumentsByDepartment(department) {
  return documentsCache.filter(item => String(item.department || "").trim() === department);
}

function openDepartmentDetail(department) {
  const select = $("departmentFilter");
  if (!select || !department) return;
  clearDocumentFilters();
  select.value = department;
  portalView = "workspace";
  setPortalActiveNavigation("workspace");
  renderDocuments();
  scrollPortalWorkspaceToTop();
}

function formatDateTime(value) {
  return value ? new Date(value).toLocaleString("zh-CN") : "-";
}

function renderAnnouncementArticles(items) {
  return items.map((item, index) => `
    <article class="workbench-announcement ${index === 0 ? "latest" : ""}">
      <div class="workbench-announcement-version">
        <strong>${escapeHtml(item.version || item.date || "更新")}</strong>
        ${item.version && item.date ? `<time>${escapeHtml(item.date)}</time>` : ""}
      </div>
      <div>
        <h4>${escapeHtml(item.title || "平台更新")}</h4>
        ${item.releaseLabel ? `<p>${escapeHtml(item.releaseLabel)}</p>` : ""}
        ${Array.isArray(item.changes)
          ? `<ul>${item.changes.map((change) => `<li>${escapeHtml(change)}</li>`).join("")}</ul>`
          : item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ""}
      </div>
    </article>
  `).join("");
}

function templateUpdatesFor(key) {
  const {templates, maintenance} = templateReleaseHistory;
  return maintenance.filter(item => !key || !item.appliesTo || item.appliesTo.includes(key)).map(item => {
    const details = key ? item.byTemplate?.[key] || [] :
      Object.entries(item.byTemplate || {}).flatMap(([id, changes]) => changes.map(change => `${templates[id]} · ${change}`));
    const label = [...(!key && item.appliesTo ? item.appliesTo.map(id => templates[id]) : []), item.releaseLabel].filter(Boolean);
    return {...item, releaseLabel: label.join(" / "), changes: [...item.changes, ...details]};
  });
}

function renderWorkbenchAnnouncements() {
  const mount = $("workbenchAnnouncements");
  const key = $("announcementSection").value;
  if (key === "maintenance" && templateReleaseHistory) {
    mount.innerHTML = renderAnnouncementArticles(templateUpdatesFor());
  } else if (templateReleaseHistory?.templates[key]) {
    const versions = templateReleaseHistory.versions.filter(item => item.templates[key]).map(item => ({
      ...item, changes: [item.templates[key], ...item.changes]
    }));
    const updates = templateUpdatesFor(key);
    mount.innerHTML = `<h4 class="announcement-subhead">格式版本 · ${versions.length}</h4>${renderAnnouncementArticles(versions)}
      <h4 class="announcement-subhead">发布更新 · ${updates.length}</h4>${renderAnnouncementArticles(updates)}`;
  } else {
    mount.innerHTML = renderAnnouncementArticles(platformAnnouncements);
    if (templateReleaseHistory) {
      const links = Object.entries(templateReleaseHistory.templates).map(([id, name]) =>
        `<button type="button" data-template-history="${escapeHtml(id)}">${escapeHtml(name)}<span>${templateUpdatesFor(id).length} 次更新</span></button>`
      ).join("");
      mount.firstElementChild?.insertAdjacentHTML("afterend",
        `<section class="announcement-history-links"><h4>模板发布记录</h4><div>${links}</div></section>`);
    }
  }
}

function syncPlatformAnnouncement() {
  const ticker = $("portalNews");
  if (!ticker) return;
  ticker.hidden = !currentSession;
  publishFileHeader();
  if (ticker.hidden) return;

  const title = administratorNotice.title;
  const viewport = $("portalNewsTitle");
  if (!viewport.firstElementChild) {
    const track = document.createElement("span");
    track.className = "notice-track";
    const message = document.createElement("span");
    message.textContent = title;
    track.append(message, message.cloneNode(true));
    viewport.setAttribute("aria-hidden", "true");
    viewport.replaceChildren(track);
  }
  $("portalNewsOpen").setAttribute("aria-label", `阅读平台公告，${title}`);
  $("portalNewsOpen").title = title;
  const pause = $("portalNewsPause");
  pause.hidden = announcementMotion.matches;
  pause.setAttribute("aria-pressed", String(platformAnnouncementsPaused));
  pause.title = platformAnnouncementsPaused ? "继续公告轮播" : "暂停公告轮播";
  pause.setAttribute("aria-label", pause.title);
  ticker.toggleAttribute("data-notice-paused", platformAnnouncementsPaused || document.hidden ||
    (fileHeader && (!hostActive || hostNoticeEngaged)) || $("platformAnnouncementOverlay").classList.contains("open"));
}

function openPlatformAnnouncements() {
  const overlay = $("platformAnnouncementOverlay");
  if (!currentSession || !platformAnnouncements.length || !overlay) return;
  $("announcementSection").value = "platform";
  renderWorkbenchAnnouncements();
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  $("closePlatformAnnouncementBtn").focus({preventScroll:true});
  const mount = $("workbenchAnnouncements");
  mount.scrollTop = 0;
  syncPlatformAnnouncement();
}

function closePlatformAnnouncements() {
  const overlay = $("platformAnnouncementOverlay");
  if (!overlay?.classList.contains("open")) return;
  if (currentSession && noticeOpenedFromHeader && hostActive && fileHeader) fileHeader.focusNotice();
  else if (currentSession) $("portalNewsOpen")?.focus({preventScroll:true});
  else if (overlay.contains(document.activeElement)) document.activeElement.blur();
  noticeOpenedFromHeader = false;
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  syncPlatformAnnouncement();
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

function renderPortalMessages() {
  const list = $("portalMessageList");
  const composer = $("portalMessageComposer");
  const count = $("portalMessageCount");
  if (count) {
    count.hidden = portalMessages.length === 0;
    count.textContent = String(portalMessages.length);
    count.title = `共 ${portalMessages.length} 条留言`;
  }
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
          <div><span class="message-avatar" aria-hidden="true">${escapeHtml(Array.from(String(message.authorName || message.author || "用"))[0])}</span><strong>${escapeHtml(message.authorName || message.author)}</strong><time>${escapeHtml(formatPortalMessageDate(message.createdAt))}</time></div>
        </header>
        <div class="portal-message-text">${message.emoji ? `<span>${escapeHtml(message.emoji)}</span>` : ""}${escapeHtml(message.text)}</div>
        <div class="portal-message-actions">
          <button type="button" data-message-reply-toggle>${portalIcon("reply")}<span>回复 ${replies.length}</span></button>
          ${message.canDelete ? `<button type="button" data-message-delete class="danger">${portalIcon("trash")}<span>删除</span></button>` : ""}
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
          <textarea rows="2" maxlength="1000" aria-label="回复内容" placeholder="回复留言"></textarea>
          <div><button class="ghost" type="button" data-message-reply-cancel>取消</button><button class="portal-action primary" type="button" data-message-reply-submit>回复</button></div>
        </div>
      </article>
    `;
  }).join("");
}

async function fetchPortalMessages() {
  if (!currentSession) return;
  const account = currentSession.username;
  portalMessageLoadError = "";
  try {
    const response = await fetch("/api/portal/messages", { credentials: "include", cache: "no-store" });
    const data = await response.json();
    if (currentSession?.username !== account) return;
    if (!response.ok) throw new Error(data.error || "读取留言失败");
    portalMessages = Array.isArray(data.items) ? data.items : [];
    portalMessageMeta = {
      canCreate: Boolean(data.canCreate),
    };
    renderPortalMessages();
  } catch (error) {
    if (currentSession?.username !== account) return;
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
  $("closePortalMessageBtn").focus({preventScroll:true});
  fetchPortalMessages();
}

function closePortalMessages() {
  const overlay = $("portalMessageOverlay");
  if (!overlay?.classList.contains("open")) return;
  $("portalMessageBtn").focus({preventScroll:true});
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
  closeCustomFilterSelects();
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
  const selected = new Set(workbenchTaskDepartments.filter(department => departments.includes(department)));
  mount.innerHTML = departments.map((department) => `
    <label class="desk-department-option">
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
  if (preset === "all") return { start: "", end: "" };
  // Use a UTC calendar for arithmetic on the Shanghai business date, independent of browser DST.
  const end = new Date(`${workbenchBusinessDay.format(now)}T00:00:00Z`);
  const start = new Date(end);
  if (preset === "this-month") {
    start.setUTCDate(1);
  } else {
    const weekday = start.getUTCDay() || 7;
    start.setUTCDate(start.getUTCDate() - weekday + 1);
    if (preset === "last-week") {
      start.setUTCDate(start.getUTCDate() - 7);
      end.setTime(start.getTime());
      end.setUTCDate(end.getUTCDate() + 6);
    }
  }
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function formatWorkbenchDateRange(range = workbenchTaskDateRange) {
  if (!range.start && !range.end) return "所有日期";
  const currentYear = workbenchBusinessDay.format(new Date()).slice(0, 4);
  const showYear = [range.start, range.end].some(value => !value.startsWith(currentYear));
  const format = value => (showYear ? value : value.slice(5)).replaceAll("-", "/");
  return `${format(range.start)} - ${format(range.end)}`;
}

const workbenchCycleLabels = { drafted: "起草", submitted: "提交", returned: "退回", approved: "体系工程师审核批准", countersigning: "发起 OA 会签", issued: "确认发行" };
const workbenchFullNodeTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: workbenchTimeZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset",
});
const workbenchInspectorTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: workbenchTimeZone, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const detailNodeTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: workbenchTimeZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function formatDetailTime(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? detailNodeTime.format(time) : "—";
}

const workbenchCycleStates = {
  all: "全部", submitted: "审核中", returned: "已退回", draft: "编制中", approved: "已批准 · 待会签", countersigning: "会签中", issued: "已发行",
  effective: "已生效", obsolete: "已作废", unknown: "状态未记录",
};
const isCycleDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
function workbenchCycleDay(value) {
  if (isCycleDay(value)) return value;
  const time = Date.parse(value);
  return Number.isFinite(time) ? workbenchBusinessDay.format(time) : "";
}
function compareCycleDates(left, right) {
  if (isCycleDay(left) || isCycleDay(right)) {
    return workbenchCycleDay(left).localeCompare(workbenchCycleDay(right));
  }
  return Date.parse(left) - Date.parse(right);
}
function workbenchElapsed(start, end) {
  if (!start || !end || !workbenchCycleDay(start) || !workbenchCycleDay(end)) return "未记录";
  if (compareCycleDates(start, end) > 0) return "时间待核对";
  if (isCycleDay(start) || isCycleDay(end)) {
    const days = (Date.parse(workbenchCycleDay(end)) - Date.parse(workbenchCycleDay(start))) / 86400000;
    return days === 0 ? "同日" : `跨${days}天`;
  }
  const minutes = Math.floor((Date.parse(end) - Date.parse(start)) / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return `${days}天${hours % 24 ? `${hours % 24}小时` : ""}`;
  if (hours) return `${hours}小时${minutes % 60 ? `${minutes % 60}分` : ""}`;
  return minutes ? `${minutes}分钟` : "不足1分钟";
}
function workbenchCycleSummary(cycle, now = Date.now()) {
  const events = lifecycleNodes(cycle);
  const last = events.at(-1);
  const returns = events.filter(event => event.type === "returned").length;
  const currentTime = new Date(now).toISOString();
  const issued = cycle.status === "issued";
  const statusKey = Object.hasOwn(workbenchCycleStates, cycle.status) ? cycle.status : "unknown";
  const currentType = statusKey === "draft" ? "drafted" : statusKey;
  const stageStartedAt = last?.type === currentType ? last.at : "";
  const duration = issued
    ? workbenchElapsed(cycle.startedAt, cycle.completedAt)
    : workbenchElapsed(stageStartedAt, currentTime);
  return {
    statusKey, statusLabel: workbenchCycleStates[statusKey], returns, duration,
    durationLabel: issued ? "全程" : "停留", stageStartedAt,
    overdue: cycle.overdue === true && !issued,
  };
}

// Icon view (方案B): every file is a coloured file icon; the colour (dcc-portal-theme.css)
// and the white mark on it tell the template.
const WORKBENCH_TEMPLATES = {
  "standard-sipoc": { kind: "t1", name: "模板1 流程型" },
  "core-fixed": { kind: "t2", name: "模板2 制度类" },
  "fully-flexible": { kind: "t3", name: "模板3 全可调整" },
};
const WORKBENCH_WORD_TEMPLATE = { kind: "word", name: "Word 文件" };
const WORKBENCH_UNKNOWN_TEMPLATE = { kind: "none", name: "" };
// Marks on a 24px grid: 流程节点 / 正文行 / 调节滑块 / W.
const WORKBENCH_FILE_MARKS = {
  t1: '<rect x="7.9" y="10.4" width="3.8" height="3" rx=".7"/><rect x="12.3" y="15.9" width="3.8" height="3" rx=".7"/><path d="M9.8 13.4v4h2.5"/>',
  t2: '<path d="M8.5 11.4h7M8.5 14.8h7M8.5 18.2h4.4"/>',
  t3: '<path d="M8.5 12h7M8.5 17h7"/><circle class="k" cx="10.5" cy="12" r="1.5"/><circle class="k" cx="13.7" cy="17" r="1.5"/>',
  word: '<path d="M8.4 11.6l1.5 6 1.6-4.3 1.6 4.3 1.5-6"/>',
};
// Same rule as documentTemplateLabel(): an unknown key counts as 模板1.
function workbenchTemplate(item, cycle) {
  const source = item || cycle || {};
  if (isOfficeDocumentItem(source)) return WORKBENCH_WORD_TEMPLATE;
  if (!item && !source.templateKey) return WORKBENCH_UNKNOWN_TEMPLATE;
  return WORKBENCH_TEMPLATES[String(source.templateKey || "").trim().toLowerCase()] || WORKBENCH_TEMPLATES["standard-sipoc"];
}
function workbenchTemplateIcon(template, className) {
  return `<span class="${className}" data-template="${template.kind}" aria-hidden="true"><svg viewBox="0 0 50 60" focusable="false">`
    + `<path class="page" d="M9 2h22l15 15v37a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z"/><path class="fold" d="M31 2v11a4 4 0 0 0 4 4h11z"/>`
    + `<g class="mark" transform="translate(1.5 8) scale(2)">${WORKBENCH_FILE_MARKS[template.kind] || ""}</g></svg></span>`;
}
const DOC_SUMMARY_ICONS = { all: "files", submitted: "clock", returned: "return" };
const DOC_FLOW_STATES = ["draft", "countersigning", "approved", "issued"];
function renderDocumentStatusCards(mount, counts, selected) {
  if (!mount) return;
  const workbench = mount.id === "workbenchMetrics";
  if (!mount.firstElementChild) {
    const control = workbench ? "workbenchTaskCompletion" : "docList";
    const attrs = key => `type="button" data-status-key="${key}" aria-controls="${control}" ` +
      (workbench ? `data-filter="${key}" data-cycle-status="${key}"` : `data-quick-status="${key}"`);
    const summaries = Object.entries(DOC_SUMMARY_ICONS).map(([key, icon]) => `
      <button class="doc-stat-card" ${attrs(key)}>
        <span class="doc-stat-icon" aria-hidden="true">${portalIcon(icon)}</span>
        <span class="doc-stat-label"></span><strong class="doc-stat-count"></strong>
      </button>`).join("");
    const flow = DOC_FLOW_STATES.map(key => `
      <button class="doc-flow-item" ${attrs(key)}>
        <span class="doc-flow-name"></span><strong></strong>
      </button>`).join("");
    mount.innerHTML = summaries + `<section class="doc-flow-card" aria-label="流程状态">
      <div class="doc-flow-head"><span class="doc-flow-icon" aria-hidden="true">${portalIcon("activity")}</span>
        <h3>流程状态</h3><span class="doc-stat-count" data-flow-total></span></div>
      <div class="doc-flow-grid">${flow}</div>
    </section>`;
  }
  const labels = {
    all: ["全部文件", "当前账号可见的全部文件"],
    submitted: workbench ? ["待我审核", "当前账号可审核的文件"] : ["待审核", "当前可见的待审核文件"],
    returned: ["已退回", "需修改后重新提交"],
    draft: ["编制中", "草稿与修订"],
    approved: ["已批准", "体系工程师已审核批准，等待发起 OA 会签"],
    countersigning: ["会签中", "已登记发起 OA 会签，等待体系工程师确认发行"],
    issued: ["已发行", "已完成 OA 会签并确认发行"],
  };
  for (const button of mount.querySelectorAll("[data-status-key]")) {
    const key = button.dataset.statusKey;
    const [label, hint] = labels[key];
    button.querySelector(".doc-stat-label, .doc-flow-name").textContent = label;
    button.querySelector("strong").textContent = counts ? counts[key] || 0 : "—";
    button.title = hint;
    button.setAttribute("aria-pressed", String(key === selected));
    if (Object.hasOwn(DOC_SUMMARY_ICONS, key)) {
      const share = counts?.all ? (counts[key] || 0) / counts.all : 0;
      button.style.setProperty("--stat-share", `${100 * share}%`);
    }
  }
  const flowTotal = counts ? DOC_FLOW_STATES.reduce((sum, key) => sum + (counts[key] || 0), 0) : null;
  const group = mount.querySelector(".doc-flow-card");
  const total = group.querySelector("[data-flow-total]");
  total.textContent = flowTotal ?? "—";
  total.setAttribute("aria-label", flowTotal == null ? "流程状态合计加载中" : `流程状态合计 ${flowTotal} 份`);
  group.style.setProperty("--stat-share", `${counts?.all ? 100 * flowTotal / counts.all : 0}%`);
}

// Icon view: one tile per file, like Portal's 业务系统 icons. The icon tells the template;
// only the file name sits under it (number, template and status are in the tooltip).
function workbenchFileCard({ cycle, item, summary }, description) {
  const title = FileViews.title(cycle.title || cycle.id);
  const template = workbenchTemplate(item, cycle);
  const selected = cycle.id === selectedWorkbenchCycleId;
  const id = escapeHtml(cycle.id);
  const tip = [title, cycle.docNo, template.name, `${summary.statusLabel}${summary.overdue ? " · 超时" : ""}`].filter(Boolean).join("\n");
  return `<article class="desk-cycle-row wb-tile${selected ? " is-selected" : ""}" role="listitem" data-cycle-id="${id}" data-status="${summary.statusKey}">
    <button type="button" class="wb-tile-main" data-task-document="${id}" aria-pressed="${selected}" aria-controls="workbenchCycleInspector" aria-label="${escapeHtml([description, template.name].filter(Boolean).join(" · "))}" title="${escapeHtml(tip)}">
      <span class="wb-tile-box">${workbenchTemplateIcon(template, "wb-tile-glyph")}</span>
      <span class="wb-tile-name">${escapeHtml(title)}</span>
    </button>
  </article>`;
}

function workbenchTodoStartedAt(item) {
  if (item.canIssue) return item.workflow?.countersignedAt || item.updatedAt || "";
  if (item.canReview) return item.workflow?.submittedAt || item.updatedAt || "";
  return item.workflow?.reviewedAt || item.updatedAt || "";
}

// Use the capabilities returned by the server for this role’s document inbox.
function workbenchTodoItems() {
  if (!currentSession || currentSession.role === "viewer") return [];
  return documentsCache
    .filter(isPortalTaskDocument)
    .sort((a, b) => workbenchTodoStartedAt(b).localeCompare(workbenchTodoStartedAt(a)));
}
const workbenchFeedClock = new Intl.DateTimeFormat("zh-CN", { timeZone: workbenchTimeZone, hour: "2-digit", minute: "2-digit", hour12: false });
function workbenchRelativeTime(at, now = Date.now()) {
  const time = Date.parse(at);
  if (!at || !Number.isFinite(time)) return "";
  const day = workbenchBusinessDay.format(time);
  const today = workbenchBusinessDay.format(now);
  const clock = isCycleDay(at) ? "" : workbenchFeedClock.format(time);
  if (day === today) return clock ? `今天 ${clock}` : "今天";
  if (day === workbenchBusinessDay.format(now - 86400000)) return clock ? `昨天 ${clock}` : "昨天";
  const days = Math.round((Date.parse(today) - Date.parse(day)) / 86400000);
  if (days > 1 && days < 7) return `${days} 天前`;
  return day.slice(0, 4) === today.slice(0, 4) ? day.slice(5).replace("-", "/") : day;
}
function workbenchActorName(username) {
  const key = String(username || "").trim();
  if (!key) return "";
  if (key === currentSession?.username) return "我";
  return workbenchActorNames[key] || usersCache.find(user => user.username === key)?.displayName || key;
}
const WORKBENCH_TODO_LIMIT = 8;
function renderWorkbenchTodo() {
  const mount = $("workbenchTodo");
  if (!mount) return 0;
  const items = workbenchTodoItems();
  if ($("workbenchTodoCount")) {
    $("workbenchTodoCount").textContent = String(items.length);
    $("workbenchTodoCount").hidden = !items.length;
  }
  if (!items.length) {
    mount.innerHTML = `<div class="wb-side-empty">${portalIcon("check-circle")}<span>${currentSession?.role === "viewer" ? "暂无待办" : "暂无待办，已全部处理"}</span></div>`;
    return 0;
  }
  mount.innerHTML = items.slice(0, WORKBENCH_TODO_LIMIT).map(item => {
    const status = item.workflow?.status || "draft";
    const review = Boolean(item.canReview);
    const edit = review || canEditBeforeApproval(item);
    const title = documentDisplayTitle(item);
    const next = documentReleaseAction(item);
    const when = workbenchRelativeTime(workbenchTodoStartedAt(item));
    const meta = [item.department, when].filter(Boolean).join(" · ");
    if (next) return `<button type="button" class="wb-todo-item" data-release-step="${next.step}" data-release-doc="${escapeHtml(item.id)}" title="${escapeHtml(next.label + "：" + title)}"><span class="wb-todo-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(meta)}</small></span><span class="wb-todo-go">${next.label}</span></button>`;
    const action = review ? "审核" : status === "draft" && edit ? "编制" : edit ? "修改" : "查看";
    return `<a class="wb-todo-item ${review ? "review" : "returned"}" href="${escapeHtml(documentOpenUrl(item, edit ? "edit" : "view"))}" target="_blank" rel="noreferrer"${review ? ` data-open-review="${escapeHtml(item.id)}"` : ""} title="${escapeHtml(`${action}：${title}`)}">
      <span class="wb-todo-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(meta)}</small></span>
      <span class="wb-todo-go" aria-hidden="true">${action}</span>
    </a>`;
  }).join("") + (items.length > WORKBENCH_TODO_LIMIT ? `<button type="button" class="wb-side-more" data-todo-all>查看全部 ${items.length} 项</button>` : "");
  bindReleaseButtons(mount);
  return items.length;
}
const WORKBENCH_FEED_VERBS = { submitted: "提交审核", returned: "退回", approved: "审核批准", countersigning: "发起会签", issued: "确认发行" };
const WORKBENCH_FEED_LIMIT = 12;

function renderWorkbenchTrend(events, dateRange) {
  const chart = $("workbenchTrendChart");
  if (!chart) return;
  const today = workbenchBusinessDay.format(Date.now());
  const headerDate = $("workbenchSideDate");
  headerDate.dateTime = today;
  headerDate.textContent = today.slice(5).replace("-", " / ");
  const end = dateRange.end && dateRange.end < today ? dateRange.end : today;
  const days = Array.from({ length: 7 }, (_, index) =>
    new Date(Date.parse(end) - (6 - index) * 86400000).toISOString().slice(0, 10));
  const counts = new Map(days.map(day => [day, 0]));
  $("workbenchTrendRange").textContent = days[0].slice(5).replace("-", "/") + " – " + end.slice(5).replace("-", "/");
  if (!events) {
    chart.innerHTML = '<div class="wb-trend-state" role="status">' + (workbenchTaskActivity.state === "loading" ? "正在读取流转记录…" : "流转记录暂不可用") + '</div>';
    return;
  }
  for (const { day } of events) {
    if (counts.has(day)) counts.set(day, counts.get(day) + 1);
  }
  const max = Math.max(1, ...counts.values());
  const bars = days.map(day => {
    const excluded = dateRange.start && day < dateRange.start;
    const value = counts.get(day);
    const label = day === today ? "今天" : String(Number(day.slice(-2))) + "日";
    const description = day + (excluded ? " 超出所选日期" : " 流转 " + value + " 次");
    return `<li class="wb-trend-day${day === today ? " is-today" : ""}" title="${description}" aria-label="${description}">
      <span aria-hidden="true" class="wb-trend-track"><span style="--height:${100 * value / max}%"></span></span>
      <span aria-hidden="true" class="wb-trend-value">${excluded ? "—" : value}</span>
      <span aria-hidden="true" class="wb-trend-dayname">${label}</span></li>`;
  });
  chart.innerHTML = `<ol class="wb-trend-bars" aria-label="当前文件列表的审核、会签和发行动态">${bars.join("")}</ol>`;
}

function renderWorkbenchFeed(cycles = []) {
  const mount = $("workbenchFeed");
  if (!mount) return;
  const dateRange = workbenchProgressScope === "inbox" ? {} : workbenchTaskDateRange;
  const { state } = workbenchTaskActivity;
  if (state !== "ready") {
    renderWorkbenchTrend(null, dateRange);
    mount.innerHTML = `<li class="wb-side-empty">${state === "loading" ? "正在读取最近动态…" : "最近动态读取失败"}</li>`;
    return;
  }
  const events = [];
  for (const cycle of cycles) {
    for (const event of cycle.events || []) {
      if (!Object.hasOwn(WORKBENCH_FEED_VERBS, event.type)) continue;
      const day = workbenchCycleDay(event.at);
      if (!day || (dateRange.start && day < dateRange.start) || (dateRange.end && day > dateRange.end)) continue;
      events.push({ ...event, cycle, day });
    }
  }
  renderWorkbenchTrend(events, dateRange);
  events.sort((a, b) => compareCycleDates(b.at, a.at));
  if (!events.length) {
    mount.innerHTML = '<li class="wb-side-empty">当前文件暂无流转动态</li>';
    return;
  }
  mount.replaceChildren();
  function appendPage(start) {
    const batch = events.slice(start, start + WORKBENCH_FEED_LIMIT);
    const markup = batch.map(event => {
      const actor = workbenchActorName(event.actor);
      const title = FileViews.title(event.cycle.title || event.cycle.id);
      const hint = [title, event.note && `处理意见：${event.note}`].filter(Boolean).join("\n");
      return `<li class="wb-feed-item ${escapeHtml(event.type)}"><button type="button" data-feed-cycle="${escapeHtml(event.cycle.id)}" title="${escapeHtml(hint)}">
        <span class="wb-feed-dot" aria-hidden="true"></span>
        <span class="wb-feed-copy"><span class="wb-feed-meta"><time datetime="${escapeHtml(event.at)}">${escapeHtml(workbenchRelativeTime(event.at))}</time>
        <span class="wb-feed-verb">${WORKBENCH_FEED_VERBS[event.type]}</span></span>
        <strong>${escapeHtml(title)}</strong>${actor ? `<small>${escapeHtml(actor)}</small>` : ""}</span>
      </button></li>`;
    }).join("");
    mount.insertAdjacentHTML("beforeend", markup);
    const next = start + batch.length;
    if (next < events.length) {
      mount.insertAdjacentHTML("beforeend", '<li><button type="button" class="wb-side-more">查看更多动态</button></li>');
      const more = mount.lastElementChild;
      more.querySelector("button").addEventListener("click", () => {
        more.remove();
        appendPage(next);
        mount.children[next]?.querySelector("button")?.focus({ preventScroll: true });
      });
    }
  }
  appendPage(0);
}
// One panel, two tabs. Until the user picks one, 我的待办 shows when it has items.
function syncWorkbenchSideTab(todoCount) {
  const side = $("workbenchSide");
  if (!side) return;
  const tab = workbenchSideTab || (todoCount ? "todo" : "feed");
  side.querySelectorAll("[data-side-tab]").forEach(button => {
    const active = button.dataset.sideTab === tab;
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  if ($("workbenchTodo")) $("workbenchTodo").hidden = tab !== "todo";
  if ($("workbenchFeed")) $("workbenchFeed").hidden = tab !== "feed";
}
function renderWorkbenchSide(cycles) {
  const todoCount = renderWorkbenchTodo();
  renderWorkbenchFeed(cycles);
  syncWorkbenchSideTab(todoCount);
}

function workbenchFileEntry({ cycle, item, summary }, grid) {
  const title = FileViews.title(cycle.title || cycle.id);
  const number = cycle.docNo || "未编号";
  const duration = `${summary.durationLabel} ${summary.duration}`;
  const description = [title, number, cycle.department, summary.statusLabel, duration,
    summary.returns && `退回 ${summary.returns} 次`, summary.overdue && "超时"].filter(Boolean).join(" · ");
  const selected = cycle.id === selectedWorkbenchCycleId;
  const id = escapeHtml(cycle.id);
  const attrs = `data-cycle-id="${id}" data-status="${summary.statusKey}"`;
  const buttonAttrs = `data-task-document="${id}" aria-pressed="${selected}" aria-controls="workbenchCycleInspector" aria-label="${escapeHtml(description)}"`;
  const selection = selected ? " is-selected" : "";
  if (grid) return workbenchFileCard({ cycle, item, summary }, description);
  const office = isOfficeDocumentItem(item || cycle);
  const metadata = item || cycle;
  const template = item || metadata.templateKey ? documentTemplateLabel(metadata) : "—";
  return `<article class="desk-cycle-row desk-doc-row${selection}" ${attrs} role="row">
    <div class="doc-file-cell" role="cell"><span class="doc-row-icon" aria-hidden="true">${portalIcon(office ? "template" : "file")}</span>
      <div class="doc-row-main"><button type="button" class="doc-title-button" ${buttonAttrs} title="${escapeHtml(title)}">${escapeHtml(title)}</button>
        <span class="doc-file-meta">${escapeHtml(number)}</span></div></div>
    <span class="desk-doc-template" role="cell">${escapeHtml(template)}</span>
    <span class="desk-doc-department" role="cell" title="${escapeHtml(cycle.department || "")}">${escapeHtml(cycle.department || "—")}</span>
    <div class="desk-doc-status" role="cell"><span class="desk-cycle-status ${summary.statusKey}">${summary.statusLabel}</span></div>
    <span class="desk-doc-duration" role="cell"${summary.overdue ? ' data-overdue="true"' : ""}>${escapeHtml(duration)}${summary.overdue ? " · 超时" : ""}</span>
  </article>`;
}

function syncWorkbenchInspector(cycle, item, summary) {
  const pane = $("workbenchCycleInspector");
  const workspace = pane.closest(".desk-cycle-workspace");
  const returnToSearch = !cycle && pane.contains(document.activeElement);
  workspace.dataset.detailOpen = String(Boolean(cycle));
  workspace.dataset.mobileDetail = String(Boolean(cycle));
  pane.hidden = !cycle;
  renderWorkbenchInspector(cycle, item, summary);
  if (returnToSearch) $("workbenchFileSearch")?.focus({ preventScroll: true });
}

function selectWorkbenchCycle(id) {
  const mount = $("workbenchTaskCompletion");
  const cycle = workbenchTaskActivity.cycles.find(entry => entry.id === id) || null;
  const previous = mount.querySelector(".desk-cycle-row.is-selected");
  const next = cycle && mount.querySelector(`[data-cycle-id="${CSS.escape(id)}"]`);
  if (previous !== next) {
    previous?.classList.remove("is-selected");
    previous?.querySelector("[data-task-document]").setAttribute("aria-pressed", "false");
    next?.classList.add("is-selected");
    next?.querySelector("[data-task-document]").setAttribute("aria-pressed", "true");
  }
  selectedWorkbenchCycleId = cycle?.id || "";
  const item = cycle && documentsCache.find(doc => doc.id === id);
  syncWorkbenchInspector(cycle || null, item || null);
  if (cycle && (window.PlatformViewport?.maxWidth(760) ?? window.matchMedia("(max-width: 760px)")).matches) {
    $("workbenchCycleInspector").querySelector("[data-cycle-back]")?.focus();
  }
}

function syncWorkbenchPagination(total, grid) {
  const pages = Math.max(1, Math.ceil(total / WORKBENCH_PAGE_SIZE));
  workbenchPage = Math.min(workbenchPage, pages);
  const pager = $("workbenchFilePager");
  if (!pager) return;
  pager.hidden = !total || (!grid && pages === 1);
  pager.querySelector(".desk-page-controls").hidden = pages === 1;
  pager.querySelector('[data-workbench-page="prev"]').disabled = workbenchPage === 1;
  pager.querySelector('[data-workbench-page="next"]').disabled = workbenchPage === pages;
  $("workbenchPageNumber").textContent = `${workbenchPage} / ${pages}`;
}

function renderWorkbenchTaskCompletion(revealCycleId = "") {
  const mount = $("workbenchTaskCompletion");
  if (!mount) return;
  const inbox = workbenchProgressScope === "inbox";
  $("workbenchTaskDateFilter").hidden = inbox;
  $("workbenchProgressScope")?.querySelectorAll("[data-progress-scope]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.progressScope === workbenchProgressScope));
  });
  const departments = workbenchTaskDepartments;
  const selectedDepartments = departments.length === 1 ? departments[0] : departments.length ? `${departments.length}个部门` : "";
  $("workbenchTaskDateLabel").textContent = [formatWorkbenchDateRange(), selectedDepartments].filter(Boolean).join(" · ");
  const { state, cycles } = workbenchTaskActivity;
  const statusSelect = $("workbenchListStatus");
  statusSelect.value = workbenchStatusFilter;
  syncCustomFilterSelect(statusSelect);
  mount.setAttribute("aria-busy", String(state === "loading"));
  if (state !== "ready") {
    if ($("workbenchFilePager")) $("workbenchFilePager").hidden = true;
    statusSelect.querySelector('[value="unknown"]').hidden = workbenchStatusFilter !== "unknown";
    renderDocumentStatusCards($("workbenchMetrics"), null, workbenchStatusFilter);
    $("workbenchListScope").textContent = "";
    renderWorkbenchFeed();
    mount.innerHTML = state === "loading"
      ? '<div class="desk-empty" role="status">正在读取文件生命周期…</div>'
      : '<div class="desk-empty" role="status">文件生命周期读取失败 <button class="desk-cycle-retry" type="button">重试</button></div>';
    syncWorkbenchInspector(null, null);
    return;
  }
  const query = ($("workbenchFileSearch")?.value || "").trim().toLowerCase();
  const terms = query ? query.split(/\s+/) : [];
  const now = Date.now();
  const counts = { all: 0 };
  const items = new Map(documentsCache.map(item => [item.id, item]));
  const entries = [];
  for (const cycle of cycles) {
    if (terms.length) {
      const text = [cycle.title, cycle.docNo, cycle.department].filter(Boolean).join(" ").toLowerCase();
      if (!terms.every(term => text.includes(term))) continue;
    }
    const item = items.get(cycle.id);
    if (workbenchTemplateFilter !== "all" && workbenchTemplate(item, cycle).kind !== workbenchTemplateFilter) continue;
    const summary = workbenchCycleSummary(cycle, now);
    const filterKey = summary.statusKey;
    counts.all++;
    const matchesCard = filterKey !== "submitted" || !!item?.canReview;
    if (matchesCard) counts[filterKey] = (counts[filterKey] || 0) + 1;
    if (workbenchStatusFilter === "all" || (matchesCard && (filterKey === workbenchStatusFilter || summary.statusKey === workbenchStatusFilter))) {
      entries.push({ cycle, item, summary });
    }
  }
  renderDocumentStatusCards($("workbenchMetrics"), counts, workbenchStatusFilter);
  statusSelect.querySelector('[value="unknown"]').hidden = !counts.unknown && workbenchStatusFilter !== "unknown";
  if ($("workbenchListScope")) {
    $("workbenchListScope").textContent = String(entries.length);
    $("workbenchListScope").title = `共 ${entries.length} 份`;
  }
  const grid = FileViews.read("workbench") === "grid";
  if (revealCycleId) {
    const index = entries.findIndex(({ cycle }) => cycle.id === revealCycleId);
    if (index >= 0) {
      workbenchPage = Math.floor(index / WORKBENCH_PAGE_SIZE) + 1;
      selectedWorkbenchCycleId = revealCycleId;
    }
  }
  syncWorkbenchPagination(entries.length, grid);
  const start = (workbenchPage - 1) * WORKBENCH_PAGE_SIZE;
  const pageEntries = entries.slice(start, start + WORKBENCH_PAGE_SIZE);
  const selected = pageEntries.find(({ cycle }) => cycle.id === selectedWorkbenchCycleId);
  if (!selected) selectedWorkbenchCycleId = "";
  if (!entries.length) {
    const empty = query ? "未找到匹配的文件" : workbenchTemplateFilter !== "all" ? "该模板下暂无符合条件的文件" : workbenchStatusFilter !== "all" ? `暂无${workbenchCycleStates[workbenchStatusFilter]}文件`
      : inbox ? currentSession?.role === "viewer" ? "暂无已发行文件" : "暂无待办文件"
      : workbenchTaskDateRange.start || departments.length ? "所选范围内暂无文件进展" : "暂无可见文件";
    mount.innerHTML = grid
      ? `<div class="desk-empty wb-empty" role="status">${$("workbenchEmptyArt")?.innerHTML || ""}<span>${empty}</span></div>`
      : `<div class="desk-empty" role="status">${empty}</div>`;
  } else {
    const rows = pageEntries.map(entry => workbenchFileEntry(entry, grid)).join("");
    if (grid) {
      mount.innerHTML = `<div class="desk-cycle-list file-view-grid wb-grid" role="list" ${FileViews.gridColumnAttrs("workbench", currentSession?.username)}>${rows}</div>`;
    } else {
      const head = ["文件名称 / 文号", "模板", "部门", "当前状态", "停留 / 周期"]
        .map(label => `<span role="columnheader">${label}</span>`).join("");
      mount.innerHTML = `<div class="desk-doc-scroll"><div class="desk-doc-table" role="table" aria-label="工作台文件列表">
        <div class="desk-doc-head" role="row">${head}</div>${rows}</div></div>`;
    }
  }
  syncWorkbenchInspector(selected?.cycle || null, selected?.item || null, selected?.summary);
  renderWorkbenchSide(entries.map(entry => entry.cycle));
}

async function fetchWorkbenchTaskActivity() {
  if (!currentSession) return;
  const token = ++workbenchTaskActivityRequest;
  workbenchTaskActivity = { state: "loading", cycles: [] };
  renderWorkbenchTaskCompletion();
  const params = new URLSearchParams({ scope: workbenchProgressScope });
  if (workbenchProgressScope === "all") {
    if (workbenchTaskDateRange.start && workbenchTaskDateRange.end) {
      params.set("start", workbenchTaskDateRange.start);
      params.set("end", workbenchTaskDateRange.end);
    }
    workbenchTaskDepartments.forEach(department => params.append("department", department));
  }
  try {
    const response = await fetch(`/api/portal/activity?${params}`, { credentials: "include" });
    const data = await response.json();
    if (token !== workbenchTaskActivityRequest) return;
    if (!response.ok || !Array.isArray(data.cycles)) throw new Error("文件周期读取失败");
    workbenchTaskActivity = { state: "ready", cycles: data.cycles };
    if (data.actorNames && typeof data.actorNames === "object") Object.assign(workbenchActorNames, data.actorNames);
    if (workbenchProgressScope === "all") {
      workbenchTaskAvailableDepartments = Array.isArray(data.availableDepartments) ? data.availableDepartments : [];
    }
  } catch {
    if (token !== workbenchTaskActivityRequest) return;
    workbenchTaskActivity = { state: "error", cycles: [] };
  }
  renderWorkbenchTaskCompletion();
}

let greetingTimer;
function updateWorkbenchGreeting() {
  clearTimeout(greetingTimer);
  const el = $("workbenchGreeting");
  if (!el || !currentSession || document.hidden) return;
  const now = new Date();
  const hour = now.getHours();
  const night = hour < 6 || hour >= 18;
  el.dataset.sky = night ? "night" : "day";
  el.textContent = `${night ? "晚上好" : hour < 12 ? "上午好" : "下午好"}，${currentSession.displayName || currentSession.username}`;
  const next = new Date(now);
  next.setHours(hour < 6 ? 6 : hour < 12 ? 12 : hour < 18 ? 18 : 30, 0, 0, 0);
  greetingTimer = setTimeout(updateWorkbenchGreeting, next.getTime() - now.getTime());
}

function renderPortalWorkbench() {
  const root = $("portalWorkbenchHome");
  if (!root || !currentSession) return;
  const mode = FileViews.read("workbench");
  root.dataset.fileView = mode;
  $("workbenchTemplates").value = workbenchTemplateFilter;
  syncCustomFilterSelect($("workbenchTemplates"));
  const columns = $("workbenchColumnControl");
  if (columns && columns.dataset.account !== currentSession.username) {
    columns.dataset.account = currentSession.username;
    columns.innerHTML = FileViews.columnControl("workbench", currentSession.username, "workbenchPageColumns");
  }
  const views = $("workbenchFileViews");
  if (views && !views.firstElementChild) views.innerHTML = FileViews.control("workbench", "工作台文件视图");
  FileViews.bind(views, "workbench", next => {
    root.dataset.fileView = next;
    renderWorkbenchTaskCompletion();
  });
  const departmentAccount = currentSession.role === "editor";
  const inboxButton = $("workbenchProgressScope")?.querySelector('[data-progress-scope="inbox"]');
  if (inboxButton) inboxButton.textContent = currentSession.role === "viewer" ? "发行清单" : "待我处理";
  $("departmentWorkbenchName").textContent = departmentAccount ? `${currentSession.department || "部门"}文件工作台` : "文件工作台";
  updateWorkbenchGreeting();
  renderWorkbenchTaskCompletion();

}

async function fetchPlatformAnnouncements() {
  const [notices, history] = await Promise.allSettled(
    ["/platform-announcements.json", "/template-release-history.json?v=ff68c0355e80a64d684e"].map(async path => {
      const response = await fetch(path, {cache: "no-store"});
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    })
  );
  const items = notices.value?.items;
  platformAnnouncements = [administratorNotice, ...(Array.isArray(items) ? items.filter(item => item && typeof item === "object") : [])];
  const data = history.value;
  templateReleaseHistory = data?.templates && Array.isArray(data.versions) && Array.isArray(data.maintenance) ? data : null;
  const select = $("announcementSection");
  select.replaceChildren(new Option(`平台公告（${platformAnnouncements.length}）`, "platform"));
  if (templateReleaseHistory) {
    const entries = Object.entries(data.templates);
    for (const [key, name] of entries) {
      const count = data.versions.filter(item => item.templates[key]).length;
      select.add(new Option(`${name}（${count} 个格式版本 / ${templateUpdatesFor(key).length} 次更新）`, key));
    }
    select.add(new Option(`全部发布更新（${data.maintenance.length}）`, "maintenance"));
  }
  syncPlatformAnnouncement();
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
      issued: items.filter(item => item.workflow?.status === "issued").length,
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
  const totalIssued = rows.reduce((sum, row) => sum + row.issued, 0);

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
        <div><strong>${totalIssued}</strong><span>已发行</span><small>完成 OA 会签并确认发行</small></div>
      </div>
    </div>
  `;
}

function documentPageItems(items, scope, filters) {
  const pager = $("documentCollectionPager");
  if (!pager) return items;
  if (pager.dataset.collection !== scope) {
    pager.dataset.collection = scope;
    FileViews.resetPage(scope);
  }
  const page = FileViews.pageWindow(scope, items.length, JSON.stringify([currentSession.username, ...filters]));
  pager.innerHTML = FileViews.pageControl(scope, page);
  pager.hidden = page.pages <= 1;
  FileViews.bindPager(pager, scope, () => {
    $("docList").scrollTop = 0;
    renderDocuments();
  });
  return items.slice(page.start, page.end);
}

function renderDepartmentHome() {
  document.body.classList.add("department-overview-mode");
  document.body.classList.remove("department-detail-mode");
  const docList = $("docList");
  const rows = getDepartmentRows();
  const visibleRows = departmentShowEmpty ? rows : rows.filter((row) => row.items.length > 0);
  const pageRows = documentPageItems(visibleRows, "department-directory", [departmentShowEmpty]);

  const grid = FileViews.read("department-directory") === "grid";
  const directory = grid
    ? `<div class="file-view-grid" ${FileViews.gridColumnAttrs("department-directory", currentSession.username)}>${pageRows.map(row => `
        <button type="button" class="file-view-tile department-folder-tile" data-department-open="${escapeHtml(row.department)}">
          <span class="department-folder-icon">${portalIcon("folder")}${portalIcon(row.icon)}</span><span class="file-view-name">${escapeHtml(row.department)}</span>
          <span class="file-view-meta">${row.items.length} 份文件</span>
        </button>`).join("")}</div>`
    : `<table class="department-file-table">
          <thead><tr><th scope="col">部门</th><th scope="col">文件数</th><th scope="col">草稿</th><th scope="col">待审核</th><th scope="col">已退回</th><th scope="col">已批准</th><th scope="col">会签中</th><th scope="col">已发行</th></tr></thead>
          <tbody>${pageRows.map(row => {
            const count = status => row.items.filter(item => (item.workflow?.status || "draft") === status).length;
            return `<tr><th scope="row"><button type="button" class="department-file-card" data-department-open="${escapeHtml(row.department)}" aria-label="查看${escapeHtml(row.department)}文件">
              ${portalIcon(row.icon)}<span>${escapeHtml(row.department)}</span></button></th>
              <td class="department-file-total">${row.items.length}</td><td>${count("draft")}</td>
              <td>${row.pending}</td><td>${count("returned")}</td><td>${row.approved}</td><td>${count("countersigning")}</td><td>${row.issued}</td></tr>`;
          }).join("")}</tbody>
        </table>`;
  docList.innerHTML = `
    <div class="department-directory">
      <header>
        <h2>部门文件<span class="collection-count">${visibleRows.length}</span></h2>
        <div class="file-view-tools">
          <label><input id="showEmptyDepartmentsToggle" type="checkbox" ${departmentShowEmpty ? "checked" : ""}>显示空部门</label>
          ${FileViews.columnControl("department-directory", currentSession.username)}
          ${FileViews.control("department-directory", "部门目录视图")}
        </div>
      </header>
      <div class="department-directory-scroll">
        ${directory}
        ${visibleRows.length ? "" : '<div class="empty">暂无部门文件</div>'}
      </div>
    </div>`;
  FileViews.bind(docList, "department-directory", renderDepartmentHome);
  docList.querySelector(".department-directory-scroll").addEventListener("click", event => {
    const entry = event.target.closest("[data-department-open]") ||
      event.target.closest("tbody tr")?.querySelector("[data-department-open]");
    if (entry) openDepartmentDetail(entry.dataset.departmentOpen);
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

function documentReleaseAction(item) {
  if (item?.canStartCountersign) return {step: "countersign", label: "发起会签", icon: "users"};
  if (item?.canIssue) return {step: "issue", label: "确认发行", icon: "send"};
  return null;
}

function releaseButton(item, className) {
  const next = documentReleaseAction(item);
  return next ? `<button type="button" class="${className}" data-release-step="${next.step}" data-release-doc="${escapeHtml(item.id)}">${portalIcon(next.icon)}<span>${next.label}</span></button>` : "";
}

function bindReleaseButtons(scope) {
  scope.querySelectorAll("[data-release-step]").forEach(button => {
    button.onclick = () => {
      const item = documentsCache.find(doc => doc.id === button.dataset.releaseDoc);
      const next = documentReleaseAction(item);
      if (!next || next.step !== button.dataset.releaseStep) return;
      const dialog = $("documentReleaseDialog");
      const form = $("documentReleaseForm");
      const issue = next.step === "issue";
      const submit = $("documentReleaseConfirm");
      const error = $("documentReleaseError");
      const checkbox = $("documentReleaseCheck");
      const cancel = $("documentReleaseCancel");
      const close = $("documentReleaseClose");
      let saving = false;
      function syncActions() {
        submit.disabled = saving || !checkbox.checked;
        cancel.disabled = close.disabled = checkbox.disabled = saving;
      }
      form.reset();
      error.hidden = true;
      syncActions();
      checkbox.onchange = syncActions;
      $("documentReleaseIcon").setAttribute("href", issue ? "#icon-send" : "#icon-users");
      $("documentReleaseHeading").textContent = next.label;
      $("documentReleaseTitle").textContent = documentDisplayTitle(item);
      $("documentReleaseHint").textContent = issue
        ? "请核对 OA 会签结果。确认后将记录发行人和发行时间。"
        : "请在 OA 提交会签申请，再回到这里登记。";
      $("documentReleaseOA").hidden = issue;
      $("documentReleaseOA").href = COUNTERSIGN_WORKFLOW_URL;
      $("documentReleaseRef").value = item.workflow?.countersignReference || "";
      $("documentReleaseCheckLabel").textContent = issue ? "我已核对 OA 会签全部通过" : "我已在 OA 提交会签申请";
      submit.textContent = issue ? "确认发行" : "登记已发起";
      dialog.oncancel = event => { if (saving) event.preventDefault(); };
      form.onsubmit = async event => {
        event.preventDefault();
        if (saving || !checkbox.checked) return;
        saving = true;
        syncActions();
        error.hidden = true;
        let response;
        try {
          response = await fetch(`/api/documents/${encodeURIComponent(item.id)}/${next.step}`, {
            method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ baseRevision: item.revision, reference: $("documentReleaseRef").value.trim() }),
          });
          const data = await response.json();
          if (!response.ok && response.status !== 409) throw new Error(data.error || "操作失败，请重试");
        } catch (err) {
          error.textContent = err.message || "操作失败，请重试";
          error.hidden = false;
          return;
        } finally {
          saving = false;
          syncActions();
        }
        dialog.close();
        await fetchDocuments();
        if (detailDocumentId === item.id) await openDocumentDetail(item.id);
        showToast(response.ok ? (issue ? "文件已发行" : "已登记，文件进入会签中") : "文件已更新，请重新核对当前状态");
      };
      close.onclick = cancel.onclick = () => dialog.close();
      dialog.showModal();
    };
  });
}

function documentOpenUrl(item, mode = "edit") {
  const path = isOfficeDocumentItem(item) ? "/docx-editor.html" : STRUCTURED_EDITOR_PATH;
  const params = new URLSearchParams({ doc: item.id, v: String(Date.now()) });
  if (mode !== "edit") params.set("mode", mode);
  return `${path}?${params}`;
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
  if (overlay.open) overlay.close();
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
  const effectiveAt = String(binding.milestones?.effectiveAt || "").slice(0, 10);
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
        <input type="date" data-ledger-import-field="effectiveAt" value="${escapeHtml(effectiveAt)}">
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
  if (!overlay.open) overlay.showModal();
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

function renderDocumentSecondaryActions(item, { includeHistory, includeRevision }) {
  return `
    ${includeHistory ? `<button class="menu-command" data-history="${escapeHtml(item.id)}">${portalIcon("history")}<span>历史版本</span></button>` : ""}
    ${renderDocumentLedgerAction(item)}
    ${includeHistory ? releaseButton(item, "menu-command") : ""}
    ${includeRevision && canReviseIssuedDocument(item) ? `<button class="menu-command" data-start-revision="${escapeHtml(item.id)}">${portalIcon("edit")}<span>发起修订</span></button>` : ""}
    ${item.canSubmit ? `<button class="menu-command" data-submit="${escapeHtml(item.id)}">${portalIcon("send")}<span>提交审核</span></button>` : ""}
    ${item.canReview ? `<button class="menu-command" data-review="${escapeHtml(item.id)}" data-action="approve">${portalIcon("check-circle")}<span>审核通过</span></button>` : ""}
    ${item.canReview ? `<button class="menu-command" data-review="${escapeHtml(item.id)}" data-action="return">${portalIcon("return")}<span>退回修改</span></button>` : ""}
    ${item.canReturnApproved ? `<button class="menu-command" data-review="${escapeHtml(item.id)}" data-action="return" data-review-source="approved">${portalIcon("return")}<span>${item.workflow?.status === "countersigning" ? "会签退回" : "批准后退回"}</span></button>` : ""}
    ${item.canDelete ? `<button class="danger menu-command" data-delete="${escapeHtml(item.id)}">${portalIcon("trash")}<span>删除文件</span></button>` : ""}
  `;
}

function bindDocumentActionHandlers(scope) {
  bindReleaseButtons(scope);
  bindDocumentLedgerButtons(scope);
  bindSubmitButtons(scope);
  bindReviewButtons(scope);
  bindStartRevisionButtons(scope);
  bindHistoryButtons(scope);
  bindDeleteButtons(scope);
}

function documentDisplayTitle(item) {
  const title = String(item.title || item.id).trim();
  return window.FileViews?.title(title).trim() || title;
}

function canEditBeforeApproval(item) {
  return item.canEdit && ["draft", "submitted", "returned"].includes(item.workflow?.status || "draft");
}

function canReviseIssuedDocument(item) {
  return item?.workflow?.status === "issued" && item.canStartRevision === true;
}

function adminCanEditApprovedOriginal(item) {
  return currentSession?.role === "admin" && item.canEdit && item.workflow?.status === "approved";
}

function documentOpenAction(item, className) {
  const status = item.workflow?.status || "draft";
  const review = status === "submitted" && item.canReview;
  const editOriginal = adminCanEditApprovedOriginal(item);
  const edit = review || editOriginal || canEditBeforeApproval(item);
  const label = review ? "点击审核" : editOriginal ? "编辑原文件" : edit ? (status === "draft" ? "继续编制" : "修改文件") : "查看文件";
  const reviewAttribute = review ? ` data-open-review="${escapeHtml(item.id)}"` : "";
  return `<a class="action-link ${className}"${reviewAttribute} href="${escapeHtml(documentOpenUrl(item, edit ? "edit" : "view"))}" target="_blank" rel="noreferrer" title="${label}">${portalIcon(review ? "review" : "open")}<span>${label}</span></a>`;
}

function documentActionMenu(item, context) {
  const workbench = context === "workbench";
  const properties = workbench ? `<button type="button" class="menu-command" data-cycle-properties>${portalIcon("file")}<span>文件属性与历史版本</span></button>` : "";
  const openAction = context === "grid" ? documentOpenAction(item, "menu-command") : "";
  const alternateOpen = adminCanEditApprovedOriginal(item)
    ? `<a class="action-link menu-command" href="${documentOpenUrl(item, "view")}" target="_blank" rel="noreferrer">${portalIcon("open")}<span>查看文件</span></a>` : "";
  const actions = properties + openAction + alternateOpen + renderDocumentSecondaryActions(item, {
    includeHistory: context === "row" || context === "grid", includeRevision: !workbench
  }).trim();
  if (!actions) return "";
  const menuId = `document-actions-${context}-${encodeURIComponent(item.id)}`;
  return `<button class="documents-gear" type="button" popovertarget="${menuId}" aria-label="${escapeHtml(documentDisplayTitle(item))}的操作" title="文件操作">${portalIcon("settings")}</button>
    <div id="${menuId}" class="documents-menu" popover>${actions}</div>`;
}

// A native popover stays outside the scrolling table while preserving focus and light dismissal.
function positionDocumentMenu() {
  const menu = document.querySelector(".documents-menu:popover-open");
  const button = menu?.previousElementSibling;
  if (!button) return;
  const rect = button.getBoundingClientRect();
  const clip = button.closest("#docList, #documentInspectorMount, .document-detail-body, #workbenchCycleInspector")?.getBoundingClientRect();
  if (rect.bottom <= Math.max(0, clip?.top ?? 0) || rect.top >= Math.min(innerHeight, clip?.bottom ?? innerHeight)
      || rect.right <= Math.max(0, clip?.left ?? 0) || rect.left >= Math.min(innerWidth, clip?.right ?? innerWidth)) {
    menu.hidePopover();
    return;
  }
  const scale = window.PlatformDisplay?.layoutScale() || 1;
  const box = menu.getBoundingClientRect();
  const left = Math.max(6, Math.min(rect.right - box.width, innerWidth - box.width - 6));
  const top = rect.bottom + box.height + 6 <= innerHeight ? rect.bottom + 4 : Math.max(6, rect.top - box.height - 4);
  menu.style.left = `${left / scale}px`;
  menu.style.top = `${top / scale}px`;
}

function bindDocumentMenus(scope) {
  scope?.querySelectorAll(".documents-menu").forEach(menu => {
    menu.addEventListener("beforetoggle", event => {
      if (event.newState === "open") requestAnimationFrame(positionDocumentMenu);
    });
    menu.addEventListener("click", event => {
      if (event.target.closest("a,button")) menu.hidePopover();
    });
  });
}

function documentEntryActions(item, context) {
  return `<div class="doc-row-actions">
    ${context === "grid" && portalView !== "tasks" ? "" : documentOpenAction(item, "primary")}
    ${documentActionMenu(item, context)}
  </div>`;
}

function renderDocumentTile(title, number, { template, className, attrs, buttonAttrs, description = title, actions = "" }) {
  return `<article class="file-view-tile document-tile ${className}" role="listitem" ${attrs}>
    <button type="button" class="document-tile-main" ${buttonAttrs} title="${escapeHtml(description)}">
      ${workbenchTemplateIcon(template, "wb-tile-glyph collection-file-icon")}<span class="file-view-name">${escapeHtml(title)}</span><span class="file-view-meta">${escapeHtml(number)}</span>
    </button>${actions}</article>`;
}

// Follow the review queue's actual grid, including per-row settings and browser zoom.
function alignReviewSearch(grid) {
  if (!grid?.isConnected || portalView !== "tasks") return;
  const toolbar = $("searchInput").closest(".documents-toolbar");
  const bar = toolbar.getBoundingClientRect();
  if (!bar.width) return;
  const layout = getComputedStyle(grid);
  const tracks = layout.gridTemplateColumns.split(/\s+/).map(parseFloat);
  const count = Math.min(tracks.length, 3);
  let end = grid.children[count - 1]?.getBoundingClientRect().right;
  if (end == null) {
    // Filters and empty queues can have fewer files than available column tracks.
    const span = tracks.slice(0, count).reduce((sum, width) => sum + width, 0)
      + parseFloat(layout.paddingLeft) + (count - 1) * parseFloat(layout.columnGap);
    end = grid.getBoundingClientRect().left + span * bar.width / parseFloat(getComputedStyle(toolbar).width);
  }
  toolbar.style.setProperty("--review-search-span", (100 * (end - bar.left) / bar.width) + "%");
}
const reviewSearchObserver = new ResizeObserver(([entry]) => alignReviewSearch(entry.target.parentElement));

function renderDocumentCards(container, items, columnScope) {
  const grid = document.createElement("div");
  grid.className = "file-view-grid documents-grid";
  grid.setAttribute("role", "list");
  FileViews.applyGridColumns(grid, columnScope, currentSession.username);
  grid.innerHTML = items.map(item => {
    const id = escapeHtml(item.id);
    const selected = $("documentInspectorMount")?.hidden === false && String(item.id) === detailDocumentId;
    return renderDocumentTile(documentDisplayTitle(item), item.docNo || documentVersionLabel(item), {
      template: workbenchTemplate(item),
      className: selected ? "selected" : "",
      attrs: `tabindex="-1" data-document-row="${id}"`,
      buttonAttrs: `data-document-detail="${id}"`,
      actions: documentEntryActions(item, "grid"),
    });
  }).join("");
  container.appendChild(grid);
  if (columnScope === "tasks" && currentSession.role === "admin") {
    if (grid.firstElementChild) reviewSearchObserver.observe(grid.firstElementChild);
    else {
      alignReviewSearch(grid);
      grid.remove();
    }
  }
}

function renderDocumentRows(container, items) {
  const table = document.createElement("div");
  table.className = "document-table";
  table.setAttribute("role", "table");
  table.setAttribute("aria-label", $("documentListTitle").textContent);
  table.innerHTML = `
    <div class="document-table-head" role="row">
      <span>文件名称 / 文号</span><span>模板</span><span>起草版本</span><span>部门</span><span>状态</span><span>范围 / 权限</span><span>更新时间</span><span>操作</span>
    </div>
  `;

  for (const heading of table.firstElementChild.children) heading.setAttribute("role", "columnheader");

  items.forEach((item) => {
    const row = document.createElement("article");
    row.className = "doc-row";
    row.setAttribute("role", "row");
    row.tabIndex = -1;
    row.dataset.documentRow = item.id;
    row.classList.toggle("selected", $("documentInspectorMount")?.hidden === false && String(item.id) === detailDocumentId);
    row.setAttribute("aria-label", `查看${documentDisplayTitle(item)}详情`);
    const template = workbenchTemplate(item);
    row.innerHTML = `
      <div class="doc-file-cell">
        <span class="doc-row-icon" title="${escapeHtml(template.name)}">${workbenchTemplateIcon(template,"wb-tile-glyph collection-file-icon")}</span>
        <div class="doc-row-main">
          <button class="doc-title-button" type="button" data-document-detail="${escapeHtml(item.id)}" title="${escapeHtml(documentDisplayTitle(item))}">${escapeHtml(documentDisplayTitle(item))}</button>
          <div class="doc-file-meta">${escapeHtml(item.docNo || "未填写文号")} · ${escapeHtml(item.owner || "-")}</div>
        </div>
      </div>
      <span class="doc-table-cell">${documentTemplateLabel(item)}</span>
      <span class="doc-table-cell">${escapeHtml(documentVersionLabel(item))}</span>
      <span class="doc-table-cell" title="${escapeHtml(item.department || "-")}">${escapeHtml(item.department || "-")}</span>
      <div class="doc-row-status">
        <span class="badge ${statusBadgeClass(item.workflow?.status || "draft")}">${escapeHtml(statusLabel(item.workflow?.status || "draft"))}</span>
      </div>
      <span class="doc-table-cell">${escapeHtml(scopeLabel(item.access?.level || "company"))} · ${item.canEdit ? "可编辑" : "只读"}</span>
      <span class="doc-table-cell" title="${escapeHtml(formatDateTime(item.updatedAt))}">${escapeHtml(item.updatedAt ? new Date(item.updatedAt).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-")}</span>
      ${documentEntryActions(item, "row")}
    `;
    for (const cell of row.children) cell.setAttribute("role", "cell");
    table.appendChild(row);
  });

  container.appendChild(table);
}

function bindDocumentEntries(table) {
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
  bindDocumentMenus(table);
  bindDocumentActionHandlers(table);
}

function closeDocumentDetail() {
  const mount = $("documentInspectorMount");
  if (mount && !mount.hidden) {
    const returnRow = $("docList").querySelector("[data-document-row].selected");
    returnRow?.classList.remove("selected");
    const restoreFocus = mount.contains(document.activeElement);
    $("documentDetailOverlay").append($("documentDetailDrawer"));
    mount.hidden = true;
    if (restoreFocus) returnRow?.focus({ preventScroll: true });
  }
  const overlay = $("documentDetailOverlay");
  if (overlay?.open) {
    overlay.close();
    const origin = detailInvoker?.isConnected ? detailInvoker : document.querySelector(`[data-task-document="${CSS.escape(detailDocumentId)}"]`);
    origin?.focus({ preventScroll: true });
  }
  detailInvoker = null;
  detailDocumentId = "";
  detailDocumentRecord = null;
}

function lifecycleNodes(cycle) {
  const events = (Array.isArray(cycle?.events) ? cycle.events : [])
    .filter(event => Object.hasOwn(workbenchCycleLabels, event?.type))
    .map(event => ({ ...event, time: Date.parse(event.at) }))
    .sort((a, b) => (Number.isFinite(a.time) ? a.time : Infinity) - (Number.isFinite(b.time) ? b.time : Infinity));
  let submittedBefore = false;
  return events.map(event => {
    let label = workbenchCycleLabels[event.type];
    if (event.type === "drafted" && cycle.startedByRevision) label = "发起修订";
    if (event.type === "submitted" && submittedBefore) label = "重新提交";
    if (event.type === "submitted" || event.type === "returned") submittedBefore = true;
    return { ...event, label };
  });
}

function renderWorkbenchInspector(cycle, item, summary) {
  const pane = $("workbenchCycleInspector");
  if (!pane) return;
  pane.dataset.documentId = cycle?.id || "";
  if (!cycle) {
    pane.innerHTML = '<div class="desk-empty">暂无选中文件</div>';
    return;
  }
  summary ??= workbenchCycleSummary(cycle);
  const history = lifecycleNodes(cycle);
  let returns = 0;
  for (const event of history) {
    if (event.type === "returned") event.label = `第 ${++returns} 次退回`;
    if (event.label === "提交") event.label = "提交审核";
  }
  // 20261130: inspector redesign — "基本信息" rows + date/time lifecycle timeline.
  let previousDay = "";
  const nodes = history.map(event => {
    const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(event.at);
    const parsed = Date.parse(event.at);
    const valid = dayOnly || Number.isFinite(parsed);
    const parts = valid && !dayOnly ? Object.fromEntries(workbenchInspectorTime.formatToParts(parsed).map(part => [part.type, part.value])) : {};
    const day = dayOnly ? event.at.slice(5).replace("-", "/") : valid ? `${parts.month}/${parts.day}` : "";
    const clock = dayOnly || !valid ? "" : `${parts.hour}:${parts.minute}`;
    const showDay = day && day !== previousDay;
    if (day) previousDay = day;
    const full = dayOnly ? event.at : valid ? workbenchFullNodeTime.format(parsed) : "时间未记录";
    const tone = event.type === "returned" ? "returned"
      : event.type === "issued" ? "done"
      : event.type === "obsolete" ? "obsolete" : "";
    return `<li class="${escapeHtml(event.type)}" data-lifecycle-stage="${escapeHtml(event.type)}"${tone ? ` data-tone="${tone}"` : ""}>
      <time class="desk-stage-when" datetime="${escapeHtml(valid ? event.at : "")}" title="${escapeHtml(full)}"><span class="desk-stage-day">${showDay ? escapeHtml(day) : ""}</span><span class="desk-stage-clock">${escapeHtml(clock || (valid ? "" : "—"))}</span></time>
      <div class="desk-stage-body"><span class="desk-stage-label">${escapeHtml(event.label)}</span>
        ${event.actor ? `<span class="desk-stage-actor">${escapeHtml(workbenchActorName(event.actor))}</span>` : ""}
        ${event.note ? `<p class="desk-stage-note">${escapeHtml(event.note)}</p>` : ""}</div>
    </li>`;
  }).join("");
  const title = FileViews.title(cycle.title || cycle.id);
  const links = item ? renderRevisionLinks(item).trim() : "";
  const version = item ? documentVersionLabel(item) : "";
  const revisionIsPrimary = canReviseIssuedDocument(item);
  const durationTitle = summary.durationLabel === "全程" ? "完整周期" : "节点停留";
  const rows = [
    ["状态", `<span class="desk-cycle-state ${escapeHtml(summary.statusKey)}" data-cycle-fact="status">${escapeHtml(summary.statusLabel)}</span>`],
    ["文件编号", escapeHtml(cycle.docNo || "未编号")],
    ["所属部门", escapeHtml(cycle.department || item?.department || "—")],
    version && ["版本", escapeHtml(version)],
    cycle.effectiveAt && ["台账生效日", escapeHtml(cycle.effectiveAt)],
    cycle.obsoleteAt && ["台账作废日", escapeHtml(cycle.obsoleteAt)],
    item?.workflow?.countersignReference && ["OA 会签单号", escapeHtml(item.workflow.countersignReference)],
    [durationTitle, `<span data-cycle-fact="duration">${escapeHtml(summary.duration)}${summary.overdue ? ' <span class="desk-phase-overdue">超时</span>' : ""}</span>`],
    ["退回次数", `<span data-cycle-fact="returns">${summary.returns} 次</span>`],
  ].filter(Boolean).map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
  pane.innerHTML = `<header class="desk-inspector-head">
      <h4 title="${escapeHtml(title)}">${escapeHtml(title)}</h4>
      <button type="button" class="desk-inspector-close" data-cycle-back aria-label="关闭文件详情" title="关闭">×</button></header>
    <section class="desk-inspector-section"><h5>基本信息</h5>
      <dl class="desk-inspector-facts">${rows}</dl></section>
    <section class="desk-inspector-section"><h5>生命周期</h5>
      ${nodes ? `<ol class="desk-inspector-history">${nodes}</ol>` : '<div class="desk-empty">暂无可追溯的流程记录</div>'}
      ${links ? `<dl class="desk-inspector-relations">${links}</dl>` : ""}</section>
    ${item ? `<footer class="desk-inspector-actions">${documentOpenAction(item, revisionIsPrimary || documentReleaseAction(item) ? "" : "primary")}
      ${releaseButton(item, "primary")}
      ${revisionIsPrimary ? `<button type="button" class="primary" data-start-revision="${escapeHtml(item.id)}" title="基于原文件新建修订稿">发起修订</button>` : ""}
      ${documentActionMenu(item, "workbench")}</footer>` : ""}`;
  const more = pane.querySelector(".desk-inspector-actions > .documents-gear");
  if (more) {
    more.classList.add("desk-inspector-more");
    more.title = "更多操作";
    const menu = document.getElementById(more.getAttribute("popovertarget"));
    menu?.addEventListener("toggle", event => {
      more.classList.toggle("is-open", event.newState === "open");
      more.setAttribute("aria-expanded", String(event.newState === "open"));
    });
  }
  bindDocumentMenus(pane);
  bindDocumentActionHandlers(pane);
  pane.querySelector("[data-cycle-properties]")?.addEventListener("click", () => {
    openDocumentDetail(cycle.id, pane.querySelector(".documents-gear"));
  });
  pane.querySelectorAll("[data-related-document]").forEach(button =>
    button.addEventListener("click", () => openDocumentDetail(button.dataset.relatedDocument, button)));
}

function renderDetailTimeline(cycle) {
  const entries = lifecycleNodes(cycle);
  if (!entries.length) return '<div class="empty">暂无可追溯的流程记录</div>';
  return entries.map(entry => {
    const stamp = Number.isFinite(entry.time)
      ? `<time datetime="${new Date(entry.time).toISOString()}" title="${escapeHtml(workbenchFullNodeTime.format(entry.time))}">${escapeHtml(detailNodeTime.format(entry.time))}</time>`
      : '<span>时间未记录</span>';
    return `<div class="detail-timeline-item" data-lifecycle-stage="${entry.type}">
      ${stamp}<span class="detail-stage-label">${escapeHtml(entry.label)}</span>
      <span class="detail-stage-actor">${escapeHtml(entry.actor || "")}</span>
      ${entry.note ? `<p class="detail-stage-note">${escapeHtml(entry.note)}</p>` : ""}
    </div>`;
  }).join("");
}

function renderRevisionLinks(item) {
  const source = documentsCache.find(doc => doc.id === item.revisionSource?.id && doc.id !== item.id);
  const children = documentsCache.filter(doc => doc.revisionSource?.id === item.id && doc.id !== item.id);
  function link(doc) {
    return `<button type="button" data-related-document="${escapeHtml(doc.id)}">${escapeHtml(documentDisplayTitle(doc))} · ${escapeHtml(documentVersionLabel(doc))}</button>`;
  }
  return `${source ? `<dt>修订来源</dt><dd>${link(source)}</dd>` : ""}
    ${children.length ? `<dt>后续修订</dt><dd class="detail-revisions">${children.map(link).join("")}</dd>` : ""}`;
}

function showDetailCycle(cycle, item) {
  $("documentDetailCycle").innerHTML = renderDetailTimeline(cycle);
  // A legacy note without a dated review still belongs in the file attributes.
  const note = item.workflow?.reviewNote?.trim();
  const appearsOnTimeline = cycle.events?.some(event => event.note?.trim() === note);
  if (appearsOnTimeline) $("documentDetailBody").querySelectorAll("[data-latest-review-note]").forEach(cell => cell.remove());
}

function renderDocumentDetail(item) {
  const body = $("documentDetailBody");
  if (!body) return;
  const reviewNote = String(item.workflow?.reviewNote || "").trim();
  const cachedCycle = portalView === "workbench" && workbenchTaskActivity.cycles.find(cycle => cycle.id === item.id);
  body.innerHTML = `
    <section class="detail-section detail-file-section">
      <header class="document-inspector-head">
        <h4 title="${escapeHtml(documentDisplayTitle(item))}">${portalIcon("file")}<span>${escapeHtml(documentDisplayTitle(item))}</span></h4>
      <div class="document-detail-tools">
        ${documentOpenAction(item, documentReleaseAction(item) ? "" : "primary")}
        ${releaseButton(item, "primary")}
        ${portalView === "workbench" && selectedWorkbenchCycleId === item.id ? "" : documentActionMenu(item, "detail")}
      </div>
      </header>
      <dl class="detail-grid">
        <dt>模板</dt><dd>${documentTemplateLabel(item)}</dd>
        <dt>文件编号</dt><dd>${escapeHtml(item.docNo || "未填写文号")}</dd>
        <dt>版本</dt><dd>${escapeHtml(documentVersionLabel(item))}</dd>
        <dt>部门</dt><dd>${escapeHtml(item.department || "-")}</dd>
        <dt>状态</dt><dd>${escapeHtml(statusLabel(item.workflow?.status || "draft"))}</dd>
        ${item.workflow?.countersignReference ? `<dt>OA 会签单号</dt><dd>${escapeHtml(item.workflow.countersignReference)}</dd>` : ""}
        <dt>共享范围</dt><dd>${escapeHtml(scopeLabel(item.access?.level || "company"))}</dd>
        <dt>负责人</dt><dd>${escapeHtml(item.owner || "-")}</dd>
        <dt>更新时间</dt><dd>${escapeHtml(formatDetailTime(item.updatedAt))}</dd>
        ${renderRevisionLinks(item)}
        ${reviewNote ? `<dt data-latest-review-note>审核意见</dt><dd data-latest-review-note>${escapeHtml(reviewNote)}</dd>` : ""}
      </dl>
    </section>
    <section class="detail-section">
      <h4>${portalIcon("review")}<span>文件生命周期</span></h4>
      <div class="detail-timeline" id="documentDetailCycle"><div class="empty">正在读取…</div></div>
    </section>
    <section class="detail-section">
      <h4>${portalIcon("history")}<span>历史版本</span></h4>
      <div class="detail-timeline" id="documentDetailVersions"><div class="empty">正在读取...</div></div>
    </section>
  `;
  bindDocumentMenus(body);
  bindDocumentActionHandlers(body);
  if (cachedCycle) showDetailCycle(cachedCycle, item);
  body.querySelectorAll("[data-related-document]").forEach(button => {
    button.addEventListener("click", () => {
      openDocumentDetail(button.dataset.relatedDocument);
      $("closeDocumentDetailBtn")?.focus({ preventScroll: true });
    });
  });
}

async function openDocumentDetail(id, invoker) {
  const item = documentsCache.find((entry) => String(entry.id) === String(id));
  if (!item) return;
  detailDocumentId = String(id);
  detailDocumentRecord = item;
  const requestToken = ++detailRequestToken;
  renderDocumentDetail(item);
  const overlay = $("documentDetailOverlay");
  if (!overlay) { window.open(documentOpenUrl(item), "_blank", "noopener"); return; }
  const inline = $("documentInspectorMount") && (portalView === "workspace" || portalView === "tasks");
  if (!inline && !overlay.open) {
    detailInvoker = invoker || document.activeElement;
    detailInvoker?.focus({ preventScroll: true });
    overlay.showModal();
    $("closeDocumentDetailBtn").focus({ preventScroll: true });
  }
  if (inline) {
    const mount = $("documentInspectorMount");
    mount.append($("documentDetailDrawer"));
    mount.hidden = false;
    $("docList").querySelectorAll("[data-document-row]").forEach(row => row.classList.toggle("selected", row.dataset.documentRow === String(id)));
    if ((window.PlatformViewport?.maxWidth(760) ?? window.matchMedia("(max-width: 760px)")).matches) $("closeDocumentDetailBtn").focus();
  }

  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(id)}/versions?include=cycle`, { credentials: "include" });
    const data = await response.json();
    if (requestToken !== detailRequestToken || detailDocumentId !== String(id)) return;
    const mount = $("documentDetailVersions");
    if (!mount) return;
    const cycleMount = $("documentDetailCycle");
    if (response.ok && data.cycle?.id === item.id) showDetailCycle(data.cycle, item);
    else if ([401, 403, 404].includes(response.status) || !cycleMount.querySelector("[data-lifecycle-stage]")) {
      cycleMount.innerHTML = '<div class="empty">生命周期读取失败</div>';
    }
    if (!response.ok) {
      mount.innerHTML = `<div class="empty">${escapeHtml(data.error || "读取失败")}</div>`;
      return;
    }
    const versions = Array.isArray(data.items) ? data.items.slice(0, 8) : [];
    const officeDoc = isOfficeDocumentItem(item);
    mount.innerHTML = versions.length ? versions.map((version) => `
      <div class="detail-timeline-item">
        <time>${escapeHtml(formatDetailTime(version.createdAt))}</time>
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
    if (requestToken === detailRequestToken && detailDocumentId === String(id) && $("documentDetailVersions")) {
      $("documentDetailVersions").innerHTML = '<div class="empty">读取失败</div>';
      const cycleMount = $("documentDetailCycle");
      if (!cycleMount.querySelector("[data-lifecycle-stage]")) cycleMount.innerHTML = '<div class="empty">生命周期读取失败</div>';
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
async function submitDocumentReview(id, action, note, fromApproved, baseRevision = documentsCache.find(item => item.id === id)?.revision) {
  if (action === "return" && !String(note || "").trim()) {
    showToast("退回时请填写审核意见");
    return false;
  }

  const response = await fetch(`/api/documents/${encodeURIComponent(id)}/review`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, note: String(note || ""), baseRevision: baseRevision ?? null }),
  });
  const data = await response.json();

  if (!response.ok) {
    if ([403,404].includes(response.status) || (response.status === 409 && data.conflict)) {
      showToast("文件状态或审核权限已变化，正在刷新清单");
      await fetchDocuments();
      return false;
    }
    showToast(data.error || "审核失败");
    return false;
  }

  showToast(action === "approve" ? "已审核通过" : (fromApproved ? "已退回到可修改状态" : "已退回修改"));
  await fetchDocuments().catch(() => showToast("审核已提交，文件清单刷新失败，请重新载入页面"));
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
      : await submitDocumentReview(options.id, options.action, note, options.fromApproved, options.baseRevision);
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
  await fetchDocuments();
  showToast(data.existing ? "已打开现有修订稿" : "修订稿已创建");
  await openDocumentDetail(data.id);
  return true;
}

// 20261202 Font size consistency check before submit / approve. The editor is
// loaded read-only in an invisible frame (editor-size-check-v1.js reports the
// sizes the reader actually sees). A failed or slow check never blocks.
function checkDocumentFontSizes(item) {
  if (!item?.id || isOfficeDocumentItem(item)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:0;top:0;width:1200px;height:800px;border:0;opacity:0;pointer-events:none;z-index:-1;";
    let done = false;
    let timer = 0;
    const finish = (result) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
      frame.remove();
      resolve(result);
    };
    const onMessage = (event) => {
      if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
      const data = event.data;
      if (data?.type === "editor-size-check" && String(data.doc) === String(item.id)) finish(data);
    };
    window.addEventListener("message", onMessage);
    timer = window.setTimeout(() => finish(null), 30000);
    const params = new URLSearchParams({ doc: item.id, mode: "view", sizecheck: "1", v: String(Date.now()) });
    frame.src = `${STRUCTURED_EDITOR_PATH}?${params}`;
    document.body.appendChild(frame);
  });
}

async function confirmFontSizeConsistency(item, actionLabel) {
  if (!item?.id || isOfficeDocumentItem(item)) return true;
  showToast("正在检查文件字号…");
  const result = await checkDocumentFontSizes(item);
  if (!result?.issues?.length) return true;
  const lines = result.issues.slice(0, 6).map((issue) => `· ${issue.label}：${issue.sizeName}（同类${issue.kind === "table" ? "表格" : "正文"}为${issue.expectedName || result.bodyName}）`);
  if (result.issues.length > 6) lines.push(`· 另有 ${result.issues.length - 6} 处`);
  return portalConfirm({
    title: "字号与正文不一致",
    message: `以下内容的字号与文件中同类内容不同：\n${lines.join("\n")}\n\n如非有意设置，请打开文件，在左下角“字号不一致”中定位并一键修改。`,
    confirmText: `仍然${actionLabel}`,
    cancelText: "返回修改",
    icon: "review",
  });
}

function bindReviewButtons(scope) {
  scope.querySelectorAll("[data-review]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.getAttribute("data-review");
      const action = button.getAttribute("data-action");
      const fromApproved = button.getAttribute("data-review-source") === "approved";
      const listed = documentsCache.find(item => item.id === id);
      let baseRevision = listed?.revision;
      if (!fromApproved) {
        // The reviewer may have saved comments in the regular editor in another tab.
        // Pin the version when the opinion form opens, so later saves still conflict.
        try {
          const latest = (await loadDocumentList()).find(item => item.id === id);
          const sameSubmission = latest?.canReview && listed?.canReview &&
            latest.workflow.submittedAt === listed.workflow.submittedAt;
          if (!sameSubmission || (latest.revision !== baseRevision && latest.updatedBy !== currentSession.username)) {
            showToast("文件状态或版本已变化，请重新查看");
            await fetchDocuments();
            return;
          }
          baseRevision = latest.revision;
        } catch (error) {
          showToast(error.message || "读取文件状态失败，请重试");
          return;
        }
      }
      if (action === "approve" && !(await confirmFontSizeConsistency(listed || { id }, "通过"))) return;
      const returnLabel = listed?.workflow?.status === "countersigning" ? "会签退回" : "批准后退回";
      const defaultNote = action === "return"
        ? (fromApproved ? returnLabel + "修改" : "请根据制度要求补充或修改后重新提交")
        : "审核通过";
      const promptOptions = {
        id,
        action,
        fromApproved,
        baseRevision,
        title: action === "return" ? (fromApproved ? returnLabel : "退回修改") : "审核通过",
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
      await submitDocumentReview(id, action, noteResult, fromApproved, baseRevision);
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
          defaultValue: "根据已发行文件发起修订",
          confirmText: "创建修订稿",
          onSubmit: (reason) => submitDocumentRevision(id, reason),
        });
        return;
      }
      const reasonResult = await portalPrompt({
        title: "发起修订",
        message: "请输入本次修订原因，修订记录将保留在文件历史中。",
        fieldLabel: "修订原因",
        defaultValue: "根据已发行文件发起修订",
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
      if (!(await confirmFontSizeConsistency(doc || { id }, "提交"))) return;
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
        ${documentOpenAction(item, "primary")}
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
  const createCard = document.createElement("details");
  createCard.className = "list-card account-create-card";
  createCard.innerHTML = `
    <summary>${portalIcon("plus")}新增部门账号</summary>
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
    if (user.role === "admin") {
      if (user.username === currentSession.username) {
        const row = document.createElement("div");
        row.className = "list-card account-settings-row";
        row.innerHTML = `<div class="account-identity"><span class="account-symbol" aria-hidden="true">${portalIcon("users")}</span><strong>${escapeHtml(user.displayName)}</strong></div>
          <p>${escapeHtml(user.username)} · 管理员</p><div class="doc-actions"><button type="button">修改显示名称</button></div>`;
        row.querySelector("button").addEventListener("click", editOwnDisplayName);
        userList.appendChild(row);
      }
      return;
    }
    const hasDocumentViewAll = !!user.documentViewAll;
    const hasSpecialBoardViewAll = !!user.specialBoardViewAll;
    const row = document.createElement("div");
    row.className = "list-card account-settings-row";
    row.innerHTML = `
      <div class="account-identity"><span class="account-symbol" aria-hidden="true">${portalIcon("users")}</span><strong>${escapeHtml(user.displayName)}</strong></div>
      <p>${escapeHtml(user.username)} · ${escapeHtml(user.department || "未分配部门")}</p>
      <p class="account-role">${escapeHtml(roleLabel(user.role))}</p>
      <details class="account-edit-tools"><summary title="管理此账号" aria-label="管理${escapeHtml(user.displayName)}">${portalIcon("settings")}</summary>
      <div class="doc-actions">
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
      </div></details>
    `;
    userList.appendChild(row);
  });

  bindUserManageButtons(userList);
  bindCreateUserButton(createCard);
}

async function editOwnDisplayName() {
  if (currentSession?.role !== "admin") return;
  if ($("accountAvatarDialog")?.open) $("accountAvatarDialog").close();
  const value = await portalPrompt({ title: "修改显示名称", fieldLabel: "显示名称",
    defaultValue: currentSession.displayName, confirmText: "保存", icon: "users" });
  if (value === null) return;
  const displayName = value.trim();
  if (!displayName || displayName.length > 64 || /[\u0000-\u001f\u007f]/.test(displayName)) {
    showToast("请输入 1–64 个字符的显示名称");
    return;
  }
  try {
    if (!await updateUserByAdmin(currentSession.username, {displayName})) return;
    await fetchSession();
    updateWorkbenchGreeting();
    await fetchUsersIfNeeded();
    try { localStorage.setItem("file-profile-name-changed", String(Date.now())); } catch { /* Other tabs refresh on reload. */ }
    showToast("显示名称已保存");
  } catch { showToast("暂时无法更新账号资料，请刷新重试"); }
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

// 20261201: search box for 文件分配 (title, 文号, owner, department).
function ensureDocumentAssignmentSearch(list) {
  let bar = document.getElementById("documentAssignmentSearchBar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "documentAssignmentSearchBar";
    bar.className = "document-assignment-search";
    bar.innerHTML = '<input id="documentAssignmentSearch" type="search" placeholder="搜索文件名称、文号、负责人或部门" autocomplete="off" aria-label="搜索要分配的文件"><output id="documentAssignmentSearchCount" aria-live="polite"></output>';
    list.before(bar);
    bar.querySelector("input").addEventListener("input", () => filterDocumentAssignments(list));
  }
  return bar;
}

function filterDocumentAssignments(list) {
  const input = document.getElementById("documentAssignmentSearch");
  const count = document.getElementById("documentAssignmentSearchCount");
  const terms = String(input?.value || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = Array.from(list.querySelectorAll(".document-assignment-row"));
  let shown = 0;
  rows.forEach((row) => {
    const text = (row.querySelector(".document-assignment-main")?.textContent || "").toLowerCase();
    const match = terms.every((term) => text.includes(term));
    row.hidden = !match;
    if (match) shown += 1;
  });
  if (count) count.textContent = terms.length ? `匹配 ${shown} / ${rows.length}` : `共 ${rows.length} 个文件`;
  let empty = list.querySelector(".document-assignment-empty");
  if (rows.length && !shown) {
    if (!empty) {
      empty = document.createElement("div");
      empty.className = "document-assignment-empty";
      empty.textContent = "没有匹配的文件";
      list.appendChild(empty);
    }
  } else empty?.remove();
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
  ensureDocumentAssignmentSearch(list);
  filterDocumentAssignments(list);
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
  reviewSearchObserver.disconnect();
  if (portalView !== "tasks" || currentSession?.role !== "admin") {
    $("searchInput").closest(".documents-toolbar").style.removeProperty("--review-search-span");
  }
  const module = currentSession ? portalView : null;
  if (module !== fileViewModule) {
    workbenchPage = 1;
    fileViewModule = module;
    const collection = {workbench: "workbench", workspace: "documents", tasks: "documents", departments: "department-directory", ledger: "ledger"}[module];
    if (collection) window.FileViews?.reset(collection, module === "ledger");
    const pager = $("documentCollectionPager");
    if (pager) delete pager.dataset.collection;
    if (module === "special" && $("specialBoardFrame")?.dataset.loaded === "1") {
      $("specialBoardFrame").contentWindow.postMessage({type: "special-board:reset-file-views"}, location.origin);
    }
  }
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
    const pager = $("documentCollectionPager");
    if (pager) pager.hidden = true;
    updateDepartmentBackButton();
    documentsCache = [];
    updateStats();
    renderReviewQueue();
    renderUsers();
    docList.innerHTML = '<div class="empty">请先登录后查看文档列表。</div>';
    return;
  }

  const taskCount = documentsCache.filter(isPortalTaskDocument).length;
  $("portalTaskCount").textContent = String(taskCount);
  $("portalTaskCount").hidden = taskCount === 0;
  $("portalNavReview").setAttribute("aria-label", taskCount ? `文件任务，${taskCount} 项待办` : "文件任务");
  updateStats();
  renderReviewQueue();
  renderUsers();

  if (portalView === "workbench") {
    document.body.classList.remove("department-overview-mode");
    document.body.classList.remove("department-detail-mode");
    renderPortalWorkbench();
    return;
  }

  if (portalView === "special") {
    return;
  }

  if (portalView === "ledger") {
    document.body.classList.remove("department-overview-mode");
    document.body.classList.remove("department-detail-mode");
    return;
  }

  if (portalView === "departments" && canUseDepartmentOverview()) {
    renderDepartmentHome();
    return;
  }
  document.body.classList.remove("department-overview-mode");
  document.body.classList.add("department-detail-mode");

  const items = portalView === "tasks" ? getTaskDocuments() : getFilteredDocuments();
  const columnScope = portalView === "tasks" ? "tasks" : selectedDepartment === "all" ? "documents" : "department-documents";
  const visibleItems = documentPageItems(items, columnScope, [
    selectedDepartment, $("searchInput").value.trim(), $("scopeFilter").value,
    $("statusFilter").value, $("capabilityFilter").value
  ]);
  if ($("documentInspectorMount")?.hidden === false) {
    const selected = visibleItems.find(item => String(item.id) === detailDocumentId);
    if (!selected) closeDocumentDetail();
    else if (selected !== detailDocumentRecord) openDocumentDetail(selected.id);
  }
  const title = portalView === "tasks"
    ? "待我处理"
    : selectedDepartment !== "all" ? selectedDepartment : "文件中心";
  $("documentListTitle").textContent = title;
  $("documentResultCount").textContent = String(items.length);
  $("documentResultCount").hidden = portalView === "workspace";
  const switchMount = $("documentViewMode");
  const grid = window.FileViews?.read("documents") === "grid";
  if (switchMount && window.FileViews) {
    const { username } = currentSession;
    if (switchMount.dataset.columnScope !== columnScope || switchMount.dataset.account !== username) {
      switchMount.dataset.columnScope = columnScope;
      switchMount.dataset.account = username;
      switchMount.innerHTML = FileViews.columnControl(columnScope, username) + FileViews.control("documents", "文件显示方式");
      FileViews.bind(switchMount, "documents", renderDocuments);
    }
    switchMount.querySelector(".file-column-control").hidden = !grid;
  }
  docList.innerHTML = "";
  if ((!grid || !items.length) && portalView === "tasks" && currentSession.role === "admin"
      && !$("searchInput").closest(".documents-toolbar").style.getPropertyValue("--review-search-span")) {
    // Measure the same empty tracks before the queue's first result arrives.
    renderDocumentCards(docList, [], columnScope);
  }

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = portalView === "tasks" ? "暂无待办" : "暂无文件";
    docList.appendChild(empty);
    return;
  }

  if (switchMount && grid) renderDocumentCards(docList, visibleItems, columnScope);
  else renderDocumentRows(docList, visibleItems);
  bindDocumentEntries(docList);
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

async function loadDocumentList() {
  const response = await fetch("/api/documents", { credentials: "include" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "读取文档列表失败");
  return Array.isArray(data.items) ? data.items : [];
}

async function fetchDocuments() {
  if (!currentSession) {
    documentsCache = [];
    renderDocuments();
    renderDocumentAssignments();
    return;
  }

  try {
    documentsCache = await loadDocumentList();
  } catch (error) {
    showToast(error.message || "读取文档列表失败");
    return;
  }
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
    await Promise.all([fetchSpecialBoardOrgMeta(), fetchPortalMessages()]);
    await fetchDocuments();
    openRequestedBoard();
    await fetchUsersIfNeeded();
    startHeartbeat();
    if (requestedFileId) await openRequestedFile();
    else showToast("登录成功");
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
    const active = button.dataset.settingsTab === key;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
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
  $("closeSettingsBtn").focus({preventScroll:true});
}

function closeSettings() {
  const overlay = $("settingsOverlay");
  if (!overlay?.classList.contains("open")) return;
  overlay.classList.remove("open");
  $("portalNavSettings").focus({preventScroll:true});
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
  portalMessageLoadError = "";
  renderPortalMessages();
  $("portalTaskCount").hidden = true;
  ++workbenchTaskActivityRequest;
  workbenchTaskActivity = { state: "loading", cycles: [] };
  workbenchTaskDepartments = [];
  workbenchTaskAvailableDepartments = [];
  workbenchProgressScope = "all";
  workbenchStatusFilter = "all";
  workbenchActorNames = {};
  workbenchTemplateFilter = "all";
  workbenchSideTab = "";
  selectedWorkbenchCycleId = "";
  if ($("workbenchFileSearch")) $("workbenchFileSearch").value = "";
  workbenchTaskDateRange = { start: "", end: "" };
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
  $("renameOwnAccount").addEventListener("click", editOwnDisplayName);
  window.addEventListener("storage", async event => {
    if (event.key !== "file-profile-name-changed" || currentSession?.role !== "admin") return;
    await fetchSession();
    updateWorkbenchGreeting();
    await fetchUsersIfNeeded();
  });
  bindBoardHostNav();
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
    $("documentLedgerImportOverlay").addEventListener("cancel", event => {
      event.preventDefault();
      closeDocumentLedgerImport();
    });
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
  $("portalNewsOpen").addEventListener("click", openPlatformAnnouncements);
  $("announcementSection").addEventListener("change", () => {
    renderWorkbenchAnnouncements();
    $("workbenchAnnouncements").scrollTop = 0;
  });
  $("workbenchAnnouncements").addEventListener("click", event => {
    const id = event.target.closest("[data-template-history]")?.dataset.templateHistory;
    if (!id || !templateReleaseHistory?.templates[id]) return;
    const section = $("announcementSection");
    section.value = id;
    section.dispatchEvent(new Event("change"));
    section.focus({preventScroll:true});
  });
  $("portalNewsPause").addEventListener("click", () => {
    platformAnnouncementsPaused = !platformAnnouncementsPaused;
    syncPlatformAnnouncement();
  });
  document.addEventListener("visibilitychange", syncPlatformAnnouncement);
  document.addEventListener("visibilitychange", updateWorkbenchGreeting);
  announcementMotion.addEventListener("change", syncPlatformAnnouncement);
  if ($("closePlatformAnnouncementBtn")) $("closePlatformAnnouncementBtn").addEventListener("click", closePlatformAnnouncements);
  if ($("platformAnnouncementOverlay")) {
    $("platformAnnouncementOverlay").addEventListener("keydown", event => {
      if (event.key !== "Tab") return;
      const first = $("announcementSection");
      const last = $("workbenchAnnouncements").querySelector("[data-template-history]:last-child") || $("workbenchAnnouncements");
      if ((event.shiftKey && event.target === first) || (!event.shiftKey && event.target === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    });
    $("platformAnnouncementOverlay").addEventListener("click", (event) => {
      if (event.target === $("platformAnnouncementOverlay")) closePlatformAnnouncements();
    });
  }
  $("workbenchProgressScope")?.addEventListener("click", event => {
    if (!event.target.closest('[data-progress-scope="inbox"]')) return;
    workbenchProgressScope = workbenchProgressScope === "inbox" ? "all" : "inbox";
    workbenchStatusFilter = "all";
    workbenchPage = 1;
    closeWorkbenchDatePopover();
    fetchWorkbenchTaskActivity();
  });
  $("workbenchFileSearch")?.addEventListener("input", () => {
    workbenchPage = 1;
    renderWorkbenchTaskCompletion();
    $("workbenchTaskCompletion").scrollTop = 0;
  });
  $("workbenchFilePager")?.addEventListener("click", event => {
    const button = event.target.closest("[data-workbench-page]");
    if (!button || button.disabled) return;
    workbenchPage += button.dataset.workbenchPage === "next" ? 1 : -1;
    selectedWorkbenchCycleId = "";
    renderWorkbenchTaskCompletion();
    $("workbenchTaskCompletion").scrollTop = 0;
    if (button.disabled) $("workbenchFilePager").querySelector("[data-workbench-page]:enabled")?.focus({preventScroll:true});
  });
  const templateBar = $("workbenchTemplates");
  templateBar.addEventListener("change", () => {
    workbenchTemplateFilter = templateBar.value;
    workbenchPage = 1;
    renderPortalWorkbench();
    $("workbenchTaskCompletion").scrollTop = 0;
  });
  function selectFileStatus(status) {
    if (!Object.hasOwn(workbenchCycleStates, status) || status === workbenchStatusFilter) return;
    workbenchStatusFilter = status;
    workbenchPage = 1;
    renderWorkbenchTaskCompletion();
    $("workbenchTaskCompletion").scrollTop = 0;
  }
  $("workbenchListStatus").addEventListener("change", event => selectFileStatus(event.target.value));
  $("workbenchMetrics").addEventListener("click", event => {
    const button = event.target.closest("[data-cycle-status]");
    if (button) selectFileStatus(button.dataset.cycleStatus);
  });
  $("workbenchSide")?.addEventListener("click", event => {
    const tab = event.target.closest("[data-side-tab]");
    if (tab) {
      workbenchSideTab = tab.dataset.sideTab;
      syncWorkbenchSideTab(workbenchTodoItems().length);
      return;
    }
    const feed = event.target.closest("[data-feed-cycle]");
    if (feed) {
      renderWorkbenchTaskCompletion(feed.dataset.feedCycle);
      $("workbenchTaskCompletion")?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
      $("workbenchCycleInspector")?.focus({ preventScroll: true });
      return;
    }
    if (event.target.closest("[data-todo-all]")) {
      const wasInbox = workbenchProgressScope === "inbox";
      workbenchProgressScope = "inbox";
      workbenchTemplateFilter = "all";
      workbenchStatusFilter = "all";
      workbenchPage = 1;
      $("workbenchFileSearch").value = "";
      closeWorkbenchDatePopover();
      $("workbenchTemplates").value = workbenchTemplateFilter;
      syncCustomFilterSelect($("workbenchTemplates"));
      if (wasInbox) renderWorkbenchTaskCompletion();
      else fetchWorkbenchTaskActivity();
      $("workbenchProgressScope").querySelector("button")?.focus();
    }
  });
  $("workbenchSide")?.addEventListener("keydown", event => {
    const tab = event.target.closest("[data-side-tab]");
    if (!tab || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const next = tab.dataset.sideTab === "todo" ? "feed" : "todo";
    workbenchSideTab = next;
    syncWorkbenchSideTab(workbenchTodoItems().length);
    $("workbenchSide").querySelector(`[data-side-tab="${next}"]`)?.focus();
    event.preventDefault();
  });
  $("workbenchTaskCompletion")?.addEventListener("click", event => {
    if (event.target.closest(".desk-cycle-retry")) {
      fetchWorkbenchTaskActivity();
      return;
    }
    const row = event.target.closest("[data-cycle-id]");
    if (!row) return;
    row.querySelector("[data-task-document]").focus({ preventScroll: true });
    selectWorkbenchCycle(row.dataset.cycleId);
  });
  function closeWorkbenchInspector() {
    const origin = $("workbenchTaskCompletion").querySelector('[data-task-document][aria-pressed="true"]');
    selectWorkbenchCycle("");
    (origin || $("workbenchFileSearch"))?.focus();
  }
  document.querySelector("[data-workbench-close-detail]")?.addEventListener("click", closeWorkbenchInspector);
  $("workbenchCycleInspector")?.addEventListener("click", event => {
    if (event.target.closest("[data-cycle-back]")) closeWorkbenchInspector();
  });
  if ($("workbenchTaskDateTrigger")) $("workbenchTaskDateTrigger").addEventListener("click", (event) => {
    event.stopPropagation();
    if ($("workbenchTaskDatePopover")?.hidden) openWorkbenchDatePopover();
    else closeWorkbenchDatePopover();
  });
  const datePopover = $("workbenchTaskDatePopover");
  if (datePopover) {
    datePopover.addEventListener("click", event => event.stopPropagation());
    datePopover.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      if (!$("workbenchTaskDepartmentMenu").hidden) {
        closeWorkbenchTaskDepartmentMenu();
        $("workbenchTaskDepartmentTrigger").focus();
      } else {
        closeWorkbenchDatePopover();
        $("workbenchTaskDateTrigger").focus();
      }
    });
  }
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
  $("workbenchTaskDateCancel")?.addEventListener("click", () => {
    closeWorkbenchDatePopover();
    $("workbenchTaskDateTrigger").focus();
  });
  if ($("workbenchTaskDateApply")) $("workbenchTaskDateApply").addEventListener("click", async () => {
    const start = $("workbenchTaskStartDate").value;
    const end = $("workbenchTaskEndDate").value;
    if (Boolean(start) !== Boolean(end) || start > end) {
      showToast("请选择有效的开始和结束日期");
      return;
    }
    workbenchTaskDateRange = { start, end };
    workbenchPage = 1;
    workbenchTaskDepartments = getSelectedWorkbenchTaskDepartments();
    closeWorkbenchDatePopover();
    $("workbenchTaskDateTrigger").focus();
    await fetchWorkbenchTaskActivity();
  });
  if ($("portalNavHome")) $("portalNavHome").addEventListener("click", () => setPortalView("workbench"));
  if ($("portalNavWorkspace")) $("portalNavWorkspace").addEventListener("click", resetWorkspaceFilters);
  if ($("portalNavDepartment")) $("portalNavDepartment").addEventListener("click", () => setPortalView("departments"));
  if ($("portalNavReview")) $("portalNavReview").addEventListener("click", () => setPortalView("tasks"));
  if ($("portalNavSpecial")) $("portalNavSpecial").addEventListener("click", () => setPortalView("special"));
  if ($("portalNavLedger")) $("portalNavLedger").addEventListener("click", () => setPortalView("ledger"));
  if ($("portalNavSettings")) $("portalNavSettings").addEventListener("click", openSettings);
  $("statusStrip")?.addEventListener("click", event => {
    const button = event.target.closest("button[data-quick-status]");
    if (!button) return;
    portalView = "workspace";
    $("statusFilter").value = button.dataset.quickStatus;
    renderDocuments();
  });
  if ($("portalSidebarToggle")) {
    $("portalSidebarToggle").addEventListener("click", () => {
      const shell = document.querySelector(".shell");
      if (!shell) return;
      const collapsed = !shell.classList.contains("sidebar-collapsed");
      setPortalSidebarCollapsed(collapsed, true);
      if (fileHeader?.setRailPreference) {
        fileHeader.setRailPreference(collapsed);
        return;
      }
      try {
        localStorage.setItem(portalSidebarPreferenceKey(), collapsed ? "1" : "0");
      } catch (_) {
      }
    });
  }
  document.addEventListener("click", () => {
    closeWorkbenchDatePopover();
    closeWorkbenchTaskDepartmentMenu();
  });
  bindDocumentMenus(document.querySelector(".documents-toolbar"));
  $("documentsClearFilters")?.addEventListener("click", () => {
    $("documentsFilterMenu").querySelectorAll("select:not([hidden])").forEach(select => { select.value = "all"; });
    renderDocuments();
  });
  window.addEventListener("resize", positionDocumentMenu);
  document.addEventListener("scroll", positionDocumentMenu, true);
  if ($("departmentBackBtn")) {
    $("departmentBackBtn").addEventListener("click", () => {
      const select = $("departmentFilter");
      if (select) select.value = "all";
      setPortalView("departments");
      scrollPortalWorkspaceToTop();
    });
  }
  if ($("reviewQueueBtn")) $("reviewQueueBtn").addEventListener("click", openReviewQueue);
  if ($("closeReviewOverlayBtn")) $("closeReviewOverlayBtn").addEventListener("click", closeReviewQueue);
  if ($("closeDocumentDetailBtn")) $("closeDocumentDetailBtn").addEventListener("click", closeDocumentDetail);
  if ($("refreshReviewQueueBtn")) $("refreshReviewQueueBtn").addEventListener("click", renderReviewQueue);
  if ($("reviewDepartmentFilter")) $("reviewDepartmentFilter").addEventListener("change", renderReviewQueue);
  $("searchInput").addEventListener("input", event => {
    if ($("portalGlobalSearch")) $("portalGlobalSearch").value = event.target.value;
    renderDocuments();
  });
  if ($("portalGlobalSearch")) {
    $("portalGlobalSearch").addEventListener("input", (event) => {
      $("searchInput").value = event.target.value;
      if (boardHostEmbedded()) return;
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
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closePlatformAnnouncements();
    closePortalMessages();
  });
  $("departmentFilter").addEventListener("change", renderDocuments);
  $("scopeFilter").addEventListener("change", renderDocuments);
  $("statusFilter").addEventListener("change", renderDocuments);
  $("capabilityFilter").addEventListener("change", renderDocuments);
  $("portalWorkbenchHome")?.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const { workbenchStatus } = button.dataset;
    if (workbenchStatus) {
      clearDocumentFilters();
      $("statusFilter").value = workbenchStatus;
      setPortalView("workspace");
    }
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
  $("logoutBtn").addEventListener("click", () => {
    if (fileHeader?.logout) fileHeader.logout();
    else void logout();
  });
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
    $("documentDetailOverlay").addEventListener("cancel", event => {
      event.preventDefault();
      closeDocumentDetail();
    });
    $("documentDetailOverlay").addEventListener("click", (event) => {
      if (event.target === $("documentDetailOverlay")) closeDocumentDetail();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const fileMenu = document.querySelector(".documents-menu:popover-open");
      if (fileMenu) {
        event.preventDefault();
        fileMenu.hidePopover();
        fileMenu.previousElementSibling?.focus({ preventScroll: true });
        return;
      }
      // Let the browser dispatch cancel to the topmost modal only.
      if ($("accountAvatarDialog")?.open || $("documentLedgerImportOverlay")?.open || $("documentDetailOverlay")?.open) return;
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
    openRequestedBoard();
    renderDocuments();
    await fetchUsersIfNeeded();
    await openRequestedFile();
    startHeartbeat();
  } else {
    renderDocuments();
    if (requestedBoardEntry || requestedFileId || returnUrl) openLogin();
  }

  document.documentElement.dataset.appReady = "1";
})();
