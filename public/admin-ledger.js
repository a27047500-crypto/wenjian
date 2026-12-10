(function adminLedgerModule() {
  "use strict";

  const PAGE_SIZE = 30;
  // 图表底部预留桶标签、顶部预留数值标签；把 0-100% 映射到真实绘图区，避免满值越界、零值点落在边界。
  const COMBO_PLOT_SCALE = 80;
  const COMBO_LINE_SCALE = 90;
  const COMBO_POINT_FLOOR = 2;
  const MATRIX_POINT_X = 86;
  const FILE_TYPES = new Set([
    "level2",
    "level3",
    "level4",
    "enterprise-standard",
    "external-document",
    "obsolete-document",
    "sop",
  ]);
  const ACTIVE_FILE_TYPE_ORDER = [
    "level2",
    "level3",
    "sop",
    "level4",
    "external-document",
    "enterprise-standard",
  ];
  const ACTIVE_LEDGER_TYPES = new Set(ACTIVE_FILE_TYPE_ORDER);
  const CORE_ANALYSIS_TYPE_ORDER = ["level2", "level3", "level4"];
  const CONTROLLED_CORE_TYPES = new Set(["level2", "level3", "level4"]);
  const LIFECYCLE_DATE_FIELDS = [
    ["建档日期", "createdAt"],
    ["批准日期", "approvedAt"],
    ["发布日期", "publishedAt"],
    ["生效日期", "effectiveAt"],
    ["修订日期", "revisedAt"],
    ["作废日期", "obsoleteAt"],
  ];
  const SECTION_ORDER = [
    "all",
    "level2",
    "level3",
    "sop",
    "level4",
    "enterprise-standard",
    "external-document",
    "obsolete-document",
  ];
  const SECTION_COPY = {
    all: ["总台账", "集中盘点全部受控文件与外来文件"],
    level2: ["二级文件", "公司级程序文件及其受控状态"],
    level3: ["三级文件", "部门制度、规范和管理文件"],
    level4: ["四级文件", "记录、表单及现场执行文件"],
    "enterprise-standard": ["企业标准", "产品与技术标准文件"],
    sop: ["SOP文件", "标准作业程序及更新状态"],
    "external-document": ["外来文件", "法规、标准与客户要求的识别和转化"],
    "obsolete-document": ["作废文件", "旧版文件回收、作废和历史追溯"],
  };
  const VISIBLE_SECTION_TYPES = new Set(SECTION_ORDER.slice(1));
  const state = {
    loaded: false,
    loading: false,
    saving: false,
    uploadingControlledFile: false,
    conflicted: false,
    dirty: false,
    catalog: null,
    items: [],
    filtered: [],
    section: "all",
    granularity: "month",
    periodOffset: 0,
    timeFilterActive: false,
    analyticsExpanded: false,
    page: 1,
    activeId: "",
    selectedId: "",
    creating: false,
    createDraft: null,
    returnFocus: null,
    chartFilter: null,
    chartDrilldowns: new Map(),
    selectedTypeChartTypes: new Set(),
    selectedTypes: new Set(),
    selectedDepartmentTypes: new Set(),
    selectedChartDepartments: new Set(),
    selectedDepartments: new Set(),
    customDateStart: "",
    customDateEnd: "",
  };

  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  function comboPointRatio(fraction) {
    return Math.max(COMBO_POINT_FLOOR, Math.min(COMBO_PLOT_SCALE, Number(fraction || 0) * COMBO_PLOT_SCALE));
  }

  function comboLineY(fraction) {
    return 100 - ((comboPointRatio(fraction) / COMBO_PLOT_SCALE) * COMBO_LINE_SCALE);
  }

  function smoothSvgPath(points) {
    if (!points.length) return "";
    const format = (value) => Number(value.toFixed(2));
    const clampY = (value) => Math.max(0, Math.min(100, value));
    if (points.length === 1) return `M ${format(points[0].x)} ${format(points[0].y)}`;
    const segments = [`M ${format(points[0].x)} ${format(points[0].y)}`];
    points.slice(0, -1).forEach((point, index) => {
      const previous = points[index - 1] || point;
      const next = points[index + 1];
      const after = points[index + 2] || next;
      const controlOneX = point.x + ((next.x - previous.x) / 6);
      const controlOneY = clampY(point.y + ((next.y - previous.y) / 6));
      const controlTwoX = next.x - ((after.x - point.x) / 6);
      const controlTwoY = clampY(next.y - ((after.y - point.y) / 6));
      segments.push(`C ${format(controlOneX)} ${format(controlOneY)}, ${format(controlTwoX)} ${format(controlTwoY)}, ${format(next.x)} ${format(next.y)}`);
    });
    return segments.join(" ");
  }

  function smoothSvgDots(points) {
    return points.map((point) => {
      const x = Number(point.x.toFixed(2));
      const y = Number(point.y.toFixed(2));
      return `<path class="ledger-combo-line-dot ledger-combo-line-dot-path" data-ledger-dot="true" data-ledger-node-x="${x}" data-ledger-node-y="${y}" d="M ${x} ${y} L ${x} ${y}" fill="none" stroke="var(--ledger-combo-line-blue, #6f7780)" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke" style="fill:none;stroke:var(--ledger-combo-line-blue, #6f7780);stroke-width:5px;stroke-linecap:round;vector-effect:non-scaling-stroke"></path>`;
    }).join("");
  }

  function cleanText(value, fallback = "-") {
    const text = String(value ?? "").trim();
    return text || fallback;
  }

  function normalizeDetails(value) {
    if (!Array.isArray(value)) return [];
    return value
      .filter((entry) => entry && String(entry.label || "").trim())
      .slice(0, 64)
      .map((entry) => ({
        label: String(entry.label || "").trim(),
        value: String(entry.value ?? "").trim(),
      }));
  }

  function normalizeControlledFile(value, index = 0) {
    const source = value && typeof value === "object" ? value : {};
    return {
      fileId: String(source.fileId || "").trim(),
      name: String(source.name || `受控文件-${index + 1}.pdf`).trim(),
      size: Math.max(0, Number(source.size || 0)),
      version: Math.max(1, Number(source.version || index + 1)),
      uploadedAt: String(source.uploadedAt || "").trim(),
      uploadedBy: String(source.uploadedBy || "").trim(),
      url: String(source.url || "").trim(),
    };
  }

  function normalizeControl(value) {
    const source = value && typeof value === "object" ? value : {};
    const files = (Array.isArray(source.files) ? source.files : [])
      .map(normalizeControlledFile)
      .filter((file) => file.fileId);
    return {
      state: String(source.state || (source.currentFileId ? "controlled" : "pending_file")).trim(),
      currentFileId: String(source.currentFileId || "").trim(),
      version: Math.max(0, Number(source.version || 0)),
      files,
    };
  }

  // Retain the imported status for calculations and saving historical records.
  function ledgerStatusLabel(status) {
    return String(status || "");
  }

  function normalizeItem(item, index) {
    const value = item && typeof item === "object" ? item : {};
    return {
      id: String(value.id || `ledger-${index + 1}`).trim(),
      ledgerType: String(value.ledgerType || "other").trim(),
      ledgerLabel: String(value.ledgerLabel || value.sourceSheet || "其他台账").trim(),
      group: String(value.group || "other").trim(),
      title: String(value.title || "未命名记录").trim(),
      number: String(value.number || "").trim(),
      department: String(value.department || "").trim(),
      departmentLevel1: String(value.departmentLevel1 || "").trim(),
      departmentLevel2: String(value.departmentLevel2 || "").trim(),
      version: String(value.version || "").trim(),
      owner: String(value.owner || "").trim(),
      effectiveDate: String(value.effectiveDate || "").trim(),
      createdAt: String(value.createdAt || "").trim(),
      approvedAt: String(value.approvedAt || "").trim(),
      publishedAt: String(value.publishedAt || "").trim(),
      effectiveAt: String(value.effectiveAt || "").trim(),
      revisedAt: String(value.revisedAt || "").trim(),
      obsoleteAt: String(value.obsoleteAt || "").trim(),
      status: String(value.status || "登记").trim(),
      risk: String(value.risk || "").trim(),
      sourceSheet: String(value.sourceSheet || value.ledgerLabel || "").trim(),
      sourceRow: Number.isInteger(value.sourceRow) ? value.sourceRow : Number(value.sourceRow || 0),
      details: normalizeDetails(value.details),
      sourceFingerprint: String(value.sourceFingerprint || "").trim(),
      recordRevision: Math.max(0, Number(value.recordRevision || 0)),
      updatedAt: String(value.updatedAt || "").trim(),
      updatedBy: String(value.updatedBy || "").trim(),
      origin: value.origin && typeof value.origin === "object"
        ? {
            kind: String(value.origin.kind || "").trim(),
            sourceDocumentId: String(value.origin.sourceDocumentId || "").trim(),
          }
        : null,
      control: normalizeControl(value.control || value.binding?.control),
    };
  }

  function isApprovedDocumentImport(item) {
    return item?.origin?.kind === "approved-document" && !!item.origin.sourceDocumentId;
  }

  function detailValue(item, labels) {
    const wanted = Array.isArray(labels) ? labels : [labels];
    return item.details.find((entry) => wanted.includes(entry.label))?.value || "";
  }

  function isAttention(item) {
    const text = `${item.risk} ${item.status} ${detailValue(item, ["待办事项", "达成情况"])}`;
    return /(高|中|逾期|异常|风险|未达成|超期|待处理|待评审|待审核|待发行|待同步|未发布|未完成|未上传|未收回|跟踪中)/.test(text);
  }

  function isControlled(item) {
    if (!FILE_TYPES.has(item.ledgerType)) return false;
    const status = String(item.status || "").trim();
    if (/(待|未|异常|跟踪中|预留|编号待使用|作废|失效|归档)/.test(status)) return false;
    return /(^受控$|已发布|已发行|已受控|已完成|有效|正常)/.test(status);
  }

  function isPendingControlledFile(item) {
    // 与顶部“待处理 = 文件总数 - 已发布/受控”完全同源；只依据当前状态是否被识别为已发布或受控。
    return CONTROLLED_CORE_TYPES.has(item.ledgerType) && !isControlled(item);
  }

  function tagTone(value, risk = false) {
    const text = String(value || "");
    if (risk && /(高|逾期|异常|风险|未达成|超期)/.test(text)) return "risk";
    if (/(作废|失效|归档)/.test(text)) return "muted";
    if (/(待|计划|进行|中|未完成|未上传|未受控|未发布|跟踪)/.test(text)) return "warn";
    if (/(发布|批准|完成|有效|受控|登记|正常|低)/.test(text)) return "ok";
    return "";
  }

  function sectionItems() {
    if (state.section === "all") return state.items.filter((item) => ACTIVE_LEDGER_TYPES.has(item.ledgerType));
    return state.items.filter((item) => item.ledgerType === state.section);
  }

  function viewDepartmentLevel1(item) {
    return item?.ledgerType === "sop" ? "供应链中心" : String(item?.departmentLevel1 || "").trim();
  }

  function viewDepartmentLevel2(item) {
    return item?.ledgerType === "sop" ? "工程部" : String(item?.departmentLevel2 || "").trim();
  }

  function departmentPath(item) {
    const levels = [item?.departmentLevel1, item?.departmentLevel2]
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    return levels.length ? levels.join(" / ") : String(item?.department || "").trim();
  }

  function filterDepartmentName(item) {
    const raw = String(viewDepartmentLevel1(item) || item?.department || "未归属").trim() || "未归属";
    return raw.split(/\s*\/\s*/u).filter(Boolean)[0] || "未归属";
  }

  function departmentChartName(item) {
    const level1 = viewDepartmentLevel1(item);
    const level2 = viewDepartmentLevel2(item);
    if (item?.ledgerType === "sop") return `${level1} / ${level2}`;
    return departmentName(level1 || level2 || item?.department);
  }

  function setOptions(select, values, label, currentValue) {
    if (!select) return;
    const unique = Array.from(new Set(values.map((value) => String(value || "").trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, "zh-CN"));
    select.innerHTML = `<option value="all">${escapeHtml(label)}</option>${unique
      .map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`)
      .join("")}`;
    select.value = unique.includes(currentValue) ? currentValue : "all";
  }

  function syncFilters() {
    const base = sectionItems();
    const status = byId("adminLedgerStatusFilter");
    setOptions(status, base.map((item) => ledgerStatusLabel(item.status)), "全部状态", status?.value || "all");
    renderAdvancedFilterPanel();
  }

  function countedOptions(items, accessor) {
    const counts = new Map();
    items.forEach((item) => {
      const key = String(accessor(item) || "").trim();
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    });
    return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right, "zh-CN"));
  }

  function renderAdvancedFilterPanel() {
    const panel = byId("adminLedgerAdvancedFilterPanel");
    if (!panel) return;
    const base = sectionItems();
    const range = selectedPeriodRange();
    const startValue = state.customDateStart || formatLedgerDate(range.start);
    const endValue = state.customDateEnd || formatLedgerDate(range.displayEnd);
    const departmentOptions = countedOptions(base, filterDepartmentName);
    const checked = (set, value) => set.has(value) ? " checked" : "";
    const allDepartmentsChecked = state.selectedDepartments.size === 0 ? " checked" : "";
    const allDepartmentsMarkup = `<label class="ledger-advanced-filter-all"><input type="checkbox" name="ledger-filter-department-all"${allDepartmentsChecked}><span>全部部门</span><b>${base.length}</b></label>`;
    const departmentMarkup = departmentOptions.map(([value, count]) => `<label><input type="checkbox" name="ledger-filter-department" value="${escapeHtml(value)}"${checked(state.selectedDepartments, value)}><span>${escapeHtml(value)}</span><b>${count}</b></label>`).join("");
    panel.innerHTML = `<div class="ledger-advanced-filter-section ledger-advanced-filter-date">
      <div class="ledger-advanced-filter-heading"><strong>日期范围</strong><span><button type="button" class="ledger-advanced-filter-reset" data-ledger-filter-reset>重置</button><button type="button" class="ledger-advanced-filter-apply" data-ledger-filter-apply>应用</button></span></div>
      <div class="ledger-advanced-filter-dates"><label>开始<input id="adminLedgerFilterStartDate" type="date" value="${escapeHtml(startValue)}"></label><i>—</i><label>结束<input id="adminLedgerFilterEndDate" type="date" value="${escapeHtml(endValue)}"></label></div>
      <div class="ledger-advanced-filter-quick" role="group" aria-label="图表时间粒度">${[["year", "年"], ["quarter", "季"], ["month", "月"], ["week", "周"], ["day", "日"]].map(([key, label]) => `<button type="button" data-ledger-filter-granularity="${key}" class="${state.granularity === key ? "active" : ""}" aria-pressed="${state.granularity === key}">${label}</button>`).join("")}</div>
    </div>
    <fieldset class="ledger-advanced-filter-departments"><legend>部门多选</legend><div class="ledger-advanced-filter-options">${allDepartmentsMarkup}${departmentMarkup || '<span class="ledger-filter-empty">暂无部门</span>'}</div></fieldset>`;
  }

  function advancedFilterMenuMarkup() {
    return `<details class="ledger-advanced-filter-menu ledger-chart-filter-menu" id="adminLedgerAdvancedFilterMenu">
      <summary aria-label="打开日期与部门筛选" title="日期与部门筛选"><svg class="portal-icon" aria-hidden="true"><use href="#icon-calendar"/></svg></summary>
      <div class="ledger-advanced-filter-panel" id="adminLedgerAdvancedFilterPanel" aria-label="台账日期与部门筛选"></div>
    </details>`;
  }

  function departmentChartFilterMenuMarkup(items, accessor = coreAnalysisDepartment) {
    const departmentOptions = countedOptions(items, accessor);
    const checked = (value) => state.selectedChartDepartments.has(value) ? " checked" : "";
    const allDepartmentsChecked = state.selectedChartDepartments.size === 0 ? " checked" : "";
    const departmentMarkup = departmentOptions.map(([value, count]) => `<label><input type="checkbox" name="ledger-chart-department" value="${escapeHtml(value)}"${checked(value)}><span>${escapeHtml(value)}</span><b>${count}</b></label>`).join("");
    return `<details class="ledger-advanced-filter-menu ledger-chart-filter-menu" id="adminLedgerDepartmentFilterMenu">
      <summary aria-label="打开部门文件构成筛选" title="部门筛选"><svg class="portal-icon" aria-hidden="true"><use href="#icon-department"/></svg></summary>
      <div class="ledger-advanced-filter-panel ledger-department-chart-filter-panel" id="adminLedgerDepartmentFilterPanel" aria-label="部门文件构成筛选">
        <div class="ledger-advanced-filter-heading"><strong>部门多选</strong><span><button type="button" class="ledger-advanced-filter-reset" data-ledger-chart-department-reset>重置</button><button type="button" class="ledger-advanced-filter-apply" data-ledger-chart-department-apply>应用</button></span></div>
        <div class="ledger-advanced-filter-options"><label class="ledger-advanced-filter-all"><input type="checkbox" name="ledger-chart-department-all"${allDepartmentsChecked}><span>全部部门</span><b>${items.length}</b></label>${departmentMarkup || '<span class="ledger-filter-empty">暂无部门</span>'}</div>
      </div>
    </details>`;
  }

  function positionAdvancedFilterMenu(menu) {
    const panel = menu?.querySelector(".ledger-advanced-filter-panel");
    if (!menu?.open || !panel) return;
    panel.style.removeProperty("left");
    panel.style.removeProperty("top");
    panel.style.removeProperty("transform");
    const scale = window.PlatformDisplay?.layoutScale() || 1;
    const viewportGutter = 12 * scale;
    const cardRect = panel.closest(".ledger-chart-panel")?.getBoundingClientRect();
    const rect = panel.getBoundingClientRect();
    const minimumLeft = Math.max(viewportGutter, cardRect?.left ?? viewportGutter);
    const maximumRight = Math.min(window.innerWidth - viewportGutter, cardRect?.right ?? window.innerWidth - viewportGutter);
    let shiftX = 0;
    if (rect.left < minimumLeft) shiftX = minimumLeft - rect.left;
    else if (rect.right > maximumRight) shiftX = maximumRight - rect.right;
    if (shiftX) panel.style.transform = `translateX(${shiftX / scale}px)`;
  }

  function parseLedgerDate(value) {
    const text = String(value || "").trim();
    let match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!match) match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day, 12);
    if (Number.isNaN(date.getTime()) || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date;
  }

  function formatLedgerDate(value) {
    const date = parseLedgerDate(value);
    if (!date) return "";
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function firstDateEvent(candidates) {
    for (const candidate of candidates) {
      const date = parseLedgerDate(candidate.value);
      if (date) return { date, label: candidate.label, value: formatLedgerDate(candidate.value) };
    }
    return null;
  }

  function primaryEvent(item) {
    if (CONTROLLED_CORE_TYPES.has(item.ledgerType)) {
      return firstDateEvent([
        { label: "生效", value: item.effectiveAt },
        { label: "发布", value: item.publishedAt },
        { label: "生效", value: item.effectiveDate },
      ]);
    }
    if (item.ledgerType === "enterprise-standard") {
      return firstDateEvent([
        { label: "生效", value: item.effectiveAt },
        { label: "发布", value: item.publishedAt },
        { label: "生效", value: item.effectiveDate },
      ]);
    }
    if (item.ledgerType === "external-document") {
      return firstDateEvent([
        { label: "受控", value: detailValue(item, "完成日期") },
        { label: "收集", value: detailValue(item, "收集日期") },
      ]);
    }
    if (item.ledgerType === "obsolete-document") {
      return firstDateEvent([{ label: "作废", value: item.obsoleteAt }]);
    }
    if (item.ledgerType === "sop") {
      return firstDateEvent([
        { label: "发布", value: item.publishedAt },
        { label: "生效", value: item.effectiveAt },
        { label: "生效", value: item.effectiveDate },
        { label: "同步", value: detailValue(item, "更新标准文件日期") },
      ]);
    }
    if (item.ledgerType === "audit-plan") {
      return firstDateEvent([{ label: "计划结束", value: detailValue(item, "计划结束日期") }]);
    }
    if (item.ledgerType === "training-plan") {
      return firstDateEvent([{ label: "计划结束", value: detailValue(item, "计划结束日期") }]);
    }
    if (item.ledgerType === "distribution-recovery") {
      return firstDateEvent([{ label: /回收/.test(item.status) ? "回收" : "发放", value: detailValue(item, "发放日期") }]);
    }
    if (item.ledgerType === "compliance-evaluation") {
      return firstDateEvent([{ label: "法规生效", value: item.effectiveDate }]);
    }
    return firstDateEvent([{ label: "业务", value: item.createdAt }]);
  }

  function publicationEvent(item) {
    if (["level2", "level3", "level4", "enterprise-standard"].includes(item.ledgerType)) {
      return firstDateEvent([
        { label: "生效", value: item.effectiveAt },
        { label: "发布", value: item.publishedAt },
        { label: "生效", value: item.effectiveDate },
      ]);
    }
    if (item.ledgerType === "sop") {
      return firstDateEvent([
        { label: "发布", value: item.publishedAt },
        { label: "生效", value: item.effectiveAt },
        { label: "生效", value: item.effectiveDate },
        { label: "同步", value: detailValue(item, "更新标准文件日期") },
      ]);
    }
    if (item.ledgerType === "external-document") {
      return firstDateEvent([{ label: "受控", value: detailValue(item, "完成日期") }]);
    }
    return null;
  }

  function obsoleteEvent(item) {
    if (item?.ledgerType !== "obsolete-document") return null;
    return firstDateEvent([
      { label: "作废", value: item.obsoleteAt },
      { label: "历史作废", value: item.effectiveDate },
    ]);
  }

  function obsoleteAnalysisType(item) {
    const value = detailValue(item, ["文件类型", "级别", "类别"]);
    if (/二级/.test(value)) return "level2";
    if (/三级|SOP/i.test(value)) return "level3";
    if (/四级/.test(value)) return "level4";
    return "";
  }

  function closingFileStock(publicationItems, obsoleteItems, end, visibleTypes = null) {
    const historicalUndated = publicationItems.filter((item) => {
      return (!visibleTypes || visibleTypes.has(item.ledgerType)) && !publicationEvent(item) && isControlled(item);
    }).length;
    const published = publicationItems.filter((item) => {
      const event = publicationEvent(item);
      return (!visibleTypes || visibleTypes.has(item.ledgerType)) && !!event && event.date < end;
    }).length;
    const obsolete = obsoleteItems.filter((item) => {
      const event = obsoleteEvent(item);
      return !!event && event.date < end;
    }).length;
    return Math.max(0, historicalUndated + published - obsolete);
  }

  function filterDateEvent(item) {
    return state.section === "all" ? publicationEvent(item) : primaryEvent(item);
  }

  function eventTitle(section) {
    if (CONTROLLED_CORE_TYPES.has(section)) return "发布 / 生效";
    return {
      all: "业务事件",
      "enterprise-standard": "发布 / 生效",
      "external-document": "收集 / 受控",
      "obsolete-document": "作废",
      sop: "发布 / 同步",
      "audit-plan": "计划结束",
      "training-plan": "计划结束",
      "distribution-recovery": "发放 / 回收",
      "compliance-evaluation": "法规生效",
    }[section] || "业务事件";
  }

  function startOfWeek(date) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
    return result;
  }

  function addDays(date, days) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    result.setDate(result.getDate() + days);
    return result;
  }

  function shanghaiToday() {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return new Date(Number(values.year), Number(values.month) - 1, Number(values.day), 12);
  }

  function resetPeriodDefaults(section = state.section) {
    state.periodOffset = 0;
    state.timeFilterActive = false;
    const rollingMonths = ["sop", "enterprise-standard", "external-document"].includes(section)
      ? 24
      : section === "obsolete-document" ? 12 : 0;
    if (rollingMonths) {
      const today = shanghaiToday();
      const start = new Date(today.getFullYear(), today.getMonth() - (rollingMonths - 1), 1, 12);
      const end = new Date(today.getFullYear(), today.getMonth() + 1, 0, 12);
      const inputDate = (value) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
      state.granularity = "month";
      state.customDateStart = inputDate(start);
      state.customDateEnd = inputDate(end);
      return;
    }
    if (section === "all" || CONTROLLED_CORE_TYPES.has(section)) {
      const year = shanghaiToday().getFullYear();
      state.granularity = "month";
      state.customDateStart = `${year}-01-01`;
      state.customDateEnd = `${year}-12-31`;
      return;
    }
    state.granularity = "week";
    state.customDateStart = "";
    state.customDateEnd = "";
  }

  function formatShortDate(date, includeYear = false) {
    const prefix = includeYear ? `${date.getFullYear()}/` : "";
    return `${prefix}${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
  }

  function periodName(granularity, offset) {
    const names = {
      day: ["今日", "昨日", "明日", "日"],
      week: ["本周", "上周", "下周", "周"],
      month: ["本月", "上月", "下月", "月"],
      quarter: ["本季", "上季", "下季", "季"],
      year: ["本年", "上年", "下年", "年"],
    }[granularity] || ["本期", "上期", "下期", "期"];
    if (offset === 0) return names[0];
    if (offset === -1) return names[1];
    if (offset === 1) return names[2];
    return offset < 0 ? `前${Math.abs(offset)}${names[3]}` : `后${offset}${names[3]}`;
  }

  function granularityLabel(granularity) {
    return ({ year: "年", quarter: "季", month: "月", week: "周", day: "日" })[granularity] || "月";
  }

  function selectedPeriodRange(granularity = state.granularity, offset = state.periodOffset, today = shanghaiToday()) {
    let start;
    let fullEnd;
    const customStart = parseLedgerDate(state.customDateStart);
    const customEnd = parseLedgerDate(state.customDateEnd);
    if (customStart && customEnd && customStart <= customEnd) {
      start = customStart;
      const end = addDays(customEnd, 1);
      return {
        start,
        end,
        displayEnd: customEnd,
        key: `custom:${state.customDateStart}:${state.customDateEnd}:${granularity}`,
        label: `${formatShortDate(start, true)} - ${formatShortDate(customEnd, true)} · 按${granularityLabel(granularity)}`,
        predicate: (item) => {
          const date = filterDateEvent(item)?.date;
          return !!date && date >= start && date < end;
        },
      };
    }
    if (granularity === "day") {
      start = addDays(today, offset);
      fullEnd = addDays(start, 1);
    } else if (granularity === "year") {
      start = new Date(today.getFullYear() + offset, 0, 1, 12);
      fullEnd = new Date(start.getFullYear() + 1, 0, 1, 12);
    } else if (granularity === "quarter") {
      const currentQuarterMonth = Math.floor(today.getMonth() / 3) * 3;
      start = new Date(today.getFullYear(), currentQuarterMonth + (offset * 3), 1, 12);
      fullEnd = new Date(start.getFullYear(), start.getMonth() + 3, 1, 12);
    } else if (granularity === "month") {
      start = new Date(today.getFullYear(), today.getMonth() + offset, 1, 12);
      fullEnd = new Date(start.getFullYear(), start.getMonth() + 1, 1, 12);
    } else {
      start = addDays(startOfWeek(today), offset * 7);
      fullEnd = addDays(start, 7);
    }
    const end = offset === 0 ? new Date(Math.min(fullEnd.getTime(), addDays(today, 1).getTime())) : fullEnd;
    const displayEnd = addDays(end, -1);
    const includeYear = start.getFullYear() !== today.getFullYear() || displayEnd.getFullYear() !== start.getFullYear();
    return {
      start,
      end,
      displayEnd,
      key: `${granularity}:${offset}:${start.getFullYear()}-${start.getMonth() + 1}-${start.getDate()}`,
      label: `${periodName(granularity, offset)} ${formatShortDate(start, includeYear)} - ${formatShortDate(displayEnd, includeYear)}`,
      predicate: (item) => {
        const date = filterDateEvent(item)?.date;
        return !!date && date >= start && date < end;
      },
    };
  }

  function periodDefinitions(range = selectedPeriodRange()) {
    const periods = [];
    const granularity = state.granularity;
    const rangeLastDay = addDays(range.end, -1);
    const spansYears = range.start.getFullYear() !== rangeLastDay.getFullYear();
    const boundaryAfter = (value) => {
      if (granularity === "year") return new Date(value.getFullYear() + 1, 0, 1, 12);
      if (granularity === "quarter") return new Date(value.getFullYear(), (Math.floor(value.getMonth() / 3) * 3) + 3, 1, 12);
      if (granularity === "month") return new Date(value.getFullYear(), value.getMonth() + 1, 1, 12);
      if (granularity === "week") return addDays(startOfWeek(value), 7);
      return addDays(value, 1);
    };
    const periodLabel = (value, index) => {
      if (granularity === "year") return `${value.getFullYear()}年`;
      if (granularity === "quarter") {
        const quarter = Math.floor(value.getMonth() / 3) + 1;
        return `${spansYears ? `${value.getFullYear()}年` : ""}${quarter}季度`;
      }
      if (granularity === "month") {
        const month = value.getMonth() + 1;
        return spansYears ? `${String(value.getFullYear()).slice(-2)}/${month}` : `${month}月`;
      }
      if (granularity === "week") return `Week ${index + 1}`;
      return `${spansYears ? `${value.getFullYear()}/` : ""}${value.getMonth() + 1}/${value.getDate()}`;
    };
    for (let start = new Date(range.start), index = 0; start < range.end; index += 1) {
      const fullEnd = boundaryAfter(start);
      const end = new Date(Math.min(fullEnd.getTime(), range.end.getTime()));
      periods.push({
        key: `${granularity}:${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`,
        label: periodLabel(start, index),
        start: new Date(start),
        end,
      });
      start = end;
    }
    return periods;
  }

  function registerDrilldown(prefix, label, predicate, { preserveTime = false } = {}) {
    const key = `${prefix}-${state.chartDrilldowns.size + 1}`;
    state.chartDrilldowns.set(key, { key, label, predicate, preserveTime });
    return key;
  }

  function timeBuckets(items, range = selectedPeriodRange()) {
    return periodDefinitions(range).map((period) => ({
      ...period,
      flowPredicate: (item) => {
        const date = primaryEvent(item)?.date;
        return !!date && date >= period.start && date < period.end;
      },
      cumulativePredicate: (item) => {
        const date = primaryEvent(item)?.date;
        return !!date && date < period.end;
      },
    })).map((bucket) => ({
      ...bucket,
      predicate: bucket.flowPredicate,
      value: items.filter(bucket.flowPredicate).length,
      flowCount: items.filter(bucket.flowPredicate).length,
      cumulativeCount: items.filter(bucket.cumulativePredicate).length,
    }));
  }

  function renderPeriodControls(range) {
    return `<div class="ledger-trend-controls">
      <div class="ledger-granularity" role="group" aria-label="时间粒度">
        ${[["year", "年"], ["quarter", "季"], ["month", "月"], ["week", "周"], ["day", "日"]].map(([key, label]) => `<button class="${!state.customDateStart && state.granularity === key ? "active" : ""}" type="button" data-ledger-granularity="${key}" aria-pressed="${!state.customDateStart && state.granularity === key}">${label}</button>`).join("")}
      </div>
      <div class="ledger-granularity ledger-period-nav" role="group" aria-label="相邻周期">
        <button type="button" data-ledger-period-step="-1" aria-label="上一周期">‹</button>
        <button type="button" data-ledger-period-apply aria-pressed="${state.timeFilterActive}" title="应用此周期筛选">${escapeHtml(range.label)}</button>
        <button type="button" data-ledger-period-step="1" aria-label="下一周期">›</button>
      </div>
    </div>`;
  }

  function renderTrendPanel(items) {
    const range = selectedPeriodRange();
    const buckets = timeBuckets(items, range);
    const known = items.filter((item) => primaryEvent(item)).length;
    const inPeriod = items.filter(range.predicate).length;
    const maxFlow = Math.max(1, ...buckets.map((bucket) => bucket.flowCount));
    const maxCumulative = Math.max(1, ...buckets.map((bucket) => bucket.cumulativeCount));
    const linePoints = buckets.map((bucket, index) => {
      const x = (index * 100) + 50;
      const y = comboLineY(bucket.cumulativeCount / maxCumulative);
      return { x, y };
    });
    const columns = buckets.map((bucket, index) => {
      const flowDrill = registerDrilldown("flow", `${bucket.label} · 周期新增`, bucket.flowPredicate, { preserveTime: true });
      const cumulativeDrill = registerDrilldown("cumulative", `${bucket.label} · 截至桶末累计`, bucket.cumulativePredicate);
      return `<div class="ledger-combo-bucket" style="--ledger-bar-ratio:${(bucket.flowCount / maxFlow) * COMBO_PLOT_SCALE}%;--ledger-point-ratio:${comboPointRatio(bucket.cumulativeCount / maxCumulative)}%">
        <button type="button" class="ledger-combo-bar ledger-combo-bar-total" data-ledger-series="flow" data-ledger-count="${bucket.flowCount}" data-ledger-bucket-key="${escapeHtml(bucket.key)}" data-ledger-drill="${flowDrill}" aria-label="${escapeHtml(bucket.label)}周期新增 ${bucket.flowCount} 条"><span></span><strong>${bucket.flowCount}</strong></button>
        <button type="button" class="ledger-combo-point" data-ledger-series="cumulative" data-ledger-count="${bucket.cumulativeCount}" data-ledger-bucket-key="${escapeHtml(bucket.key)}" data-ledger-last="${index === buckets.length - 1}" data-ledger-drill="${cumulativeDrill}" title="截至${escapeHtml(bucket.label)}累计 ${bucket.cumulativeCount} 条" aria-label="截至${escapeHtml(bucket.label)}累计 ${bucket.cumulativeCount} 条"><span class="ledger-combo-point-label">${bucket.cumulativeCount}</span></button>
        <small>${escapeHtml(bucket.label)}</small>
      </div>`;
    }).join("");
    return `<article class="ledger-chart-panel ledger-combo-panel ledger-trend-panel" style="min-height:156px">
      <header><div><h3 id="adminLedgerTrendTitle">${escapeHtml(eventTitle(state.section))}</h3><p id="adminLedgerTrendCoverage">${escapeHtml(range.label)} · ${inPeriod} 条 · 日期 ${known}/${items.length}</p></div></header>
      <div class="ledger-dual-axis-chart" id="adminLedgerFlowCumulativeChart" role="img" aria-label="${escapeHtml(eventTitle(state.section))}；柱为周期新增，折线为截至桶末累计；日期覆盖 ${known}/${items.length}">
        <div class="ledger-combo-legend" aria-hidden="true"><span data-ledger-series="flow">柱 · 周期新增</span><span data-ledger-series="cumulative">线 · 累计文档</span></div>
        <div class="ledger-combo-plot">
          <span class="ledger-combo-axis ledger-combo-axis-left" aria-hidden="true"><b>新增</b><i>${maxFlow}</i><i>0</i></span><span class="ledger-combo-axis ledger-combo-axis-right" aria-hidden="true"><b>累计</b><i>${maxCumulative}</i><i>0</i></span>
          <svg class="ledger-combo-line" viewBox="0 0 ${Math.max(100, buckets.length * 100)} 100" preserveAspectRatio="none" aria-hidden="true"><path class="ledger-combo-line-path" d="${smoothSvgPath(linePoints)}"></path>${smoothSvgDots(linePoints)}</svg>
          <div class="ledger-combo-buckets">${columns || '<div class="ledger-chart-empty">待补数据</div>'}</div>
        </div>
      </div>
    </article>`;
  }

  function departmentName(value) {
    const text = String(value || "").trim();
    if (!text) return "未归属";
    return text.split(/\s*[\/／>]\s*/)[0] || "未归属";
  }

  function isCoreAnalysisItem(item) {
    return CONTROLLED_CORE_TYPES.has(item.ledgerType) || item.ledgerType === "sop";
  }

  function coreAnalysisType(item) {
    return item.ledgerType === "sop" ? "level3" : item.ledgerType;
  }

  function coreAnalysisDepartment(item) {
    return item.ledgerType === "sop" ? "供应链中心工程部" : departmentChartName(item);
  }

  function groupLabel(value, fallback = "待补数据") {
    const text = String(value ?? "").trim();
    return text || fallback;
  }

  function groupedRows(items, accessor, include = () => true, top = 8) {
    const counts = new Map();
    items.filter(include).forEach((item) => {
      const label = groupLabel(accessor(item));
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    const sorted = Array.from(counts, ([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "zh-CN"));
    const rows = sorted.slice(0, top).map((row) => ({
      ...row,
      predicate: (item) => include(item) && groupLabel(accessor(item)) === row.label,
    }));
    if (sorted.length > top) {
      const labels = new Set(sorted.slice(top).map((row) => row.label));
      rows.push({
        label: "其他",
        value: sorted.slice(top).reduce((sum, row) => sum + row.value, 0),
        predicate: (item) => include(item) && labels.has(groupLabel(accessor(item))),
      });
    }
    return rows;
  }

  function renderMatrixCombo({
    id,
    title,
    subtitle,
    items,
    rows,
    outerSeries,
    outerLabel,
    lineSeries,
    lineLabel,
    showLine = true,
    showComponentKey = false,
    pointX = MATRIX_POINT_X,
    groupEnvelope = null,
    lineBand = null,
    bodyTools = "",
    headerTools = "",
    barScale = COMBO_PLOT_SCALE,
    plotMinWidth = 0,
    plotWidth = 0,
  }) {
    const measured = rows.map((row) => {
      const parentPredicate = row.parentPredicate || (() => true);
      const parentCount = items.filter(parentPredicate).length;
      const components = (row.components || []).map((component, index) => {
        const predicate = (item) => parentPredicate(item) && component.predicate(item);
        return {
          ...component,
          index,
          predicate,
          count: items.filter(predicate).length,
        };
      });
      const rowLinePredicate = typeof row.linePredicate === "function" ? row.linePredicate : (() => true);
      const linePredicate = (item) => showLine && parentPredicate(item) && rowLinePredicate(item);
      const lineCount = showLine
        ? (Number.isFinite(row.lineCountValue) ? row.lineCountValue : items.filter(linePredicate).length)
        : 0;
      const denominator = Number.isFinite(row.lineDenominator) ? row.lineDenominator : parentCount;
      const computedLineRate = denominator ? (lineCount / denominator) * 100 : 0;
      return {
        ...row,
        parentPredicate,
        parentCount,
        components,
        linePredicate,
        lineCount,
        lineRate: Number.isFinite(row.lineRateValue) ? row.lineRateValue : computedLineRate,
        lineDisplay: row.lineDisplay || `${(Number.isFinite(row.lineRateValue) ? row.lineRateValue : computedLineRate).toFixed(1)}%`,
      };
    });
    const lineRates = measured.map((row) => row.lineRate);
    const minimumLineRate = Math.min(...lineRates);
    const maximumLineRate = Math.max(...lineRates);
    measured.forEach((row) => {
      if (!lineBand) {
        row.lineY = comboLineY(row.lineRate / 100);
        row.linePointRatio = comboPointRatio(row.lineRate / 100);
        return;
      }
      const top = Number.isFinite(lineBand.top) ? lineBand.top : 24;
      const bottom = Number.isFinite(lineBand.bottom) ? lineBand.bottom : 52;
      const normalized = maximumLineRate > minimumLineRate
        ? (row.lineRate - minimumLineRate) / (maximumLineRate - minimumLineRate)
        : 0.5;
      row.lineY = bottom - (normalized * (bottom - top));
      row.linePointRatio = ((100 - row.lineY) / COMBO_LINE_SCALE) * COMBO_PLOT_SCALE;
    });
    const maxTotal = Math.max(1, ...measured.map((row) => row.parentCount));
    const groupEnvelopeData = groupEnvelope ? (() => {
      const predicate = groupEnvelope.predicate || (() => true);
      const count = items.filter(predicate).length;
      const series = groupEnvelope.series || outerSeries;
      const label = groupEnvelope.label || outerLabel;
      const key = String(groupEnvelope.key || "all");
      const drill = registerDrilldown(series, label, predicate);
      return { predicate, count, series, label, key, drill };
    })() : null;
    const legendComponents = [];
    const legendKeys = new Set();
    measured.forEach((row) => row.components.forEach((component) => {
      if (legendKeys.has(component.key)) return;
      legendKeys.add(component.key);
      legendComponents.push(component);
    }));
    const linePoints = showLine
      ? measured.map((row, index) => ({ x: (index * 100) + pointX, y: row.lineY }))
      : [];
    const columns = measured.map((row, rowIndex) => {
      const parentKey = String(row.key || row.label);
      const simpleTotal = !groupEnvelopeData && row.components.length === 0;
      const outerDrill = groupEnvelopeData ? "" : registerDrilldown(outerSeries, `${row.label} · ${outerLabel}`, row.parentPredicate);
      const lineDrill = showLine
        ? registerDrilldown(lineSeries, `${row.label} · ${lineLabel} ${row.lineDisplay}`, row.linePredicate)
        : "";
      const componentButtons = row.components.map((component) => {
        const series = `${component.key}-component`;
        const drill = registerDrilldown(series, `${row.label} · ${component.label}`, component.predicate);
        const shortLabel = component.shortLabel || component.label;
        return `<button type="button" class="ledger-matrix-inner-bar" data-ledger-series="${escapeHtml(series)}" data-ledger-count="${component.count}" data-ledger-bucket-key="${escapeHtml(parentKey)}" data-ledger-parent-key="${escapeHtml(parentKey)}" data-ledger-drill="${drill}"${component.filteredOut ? ' data-ledger-filtered-out="true"' : ""} title="${escapeHtml(row.label)} · ${escapeHtml(component.label)}：${component.count} 条" aria-label="${escapeHtml(row.label)}${escapeHtml(component.label)} ${component.count} 条" style="--ledger-inner-ratio:${(component.count / maxTotal) * barScale}%;--ledger-inner-index:${component.index};--ledger-inner-total:${row.components.length};--ledger-inner-color-index:${component.colorIndex ?? component.index}"><span class="ledger-matrix-component-label" aria-hidden="true">${escapeHtml(shortLabel)}</span><span class="ledger-matrix-component-count" aria-hidden="true">${component.count}</span></button>`;
      }).join("");
      return `<div class="ledger-combo-bucket ledger-matrix-bucket${simpleTotal ? " ledger-matrix-simple-bucket" : ""}" data-ledger-parent-key="${escapeHtml(parentKey)}"${simpleTotal ? ' data-ledger-simple-total="true"' : ""} style="--ledger-bar-ratio:${(row.parentCount / maxTotal) * barScale}%;--ledger-point-ratio:${row.linePointRatio}%">
        ${groupEnvelopeData ? "" : `<button type="button" class="ledger-combo-bar ledger-combo-bar-total ledger-matrix-outer${simpleTotal ? " ledger-matrix-simple-total" : ""}" data-ledger-series="${escapeHtml(outerSeries)}" data-ledger-matrix-series="matrix-total" data-ledger-source-series="${escapeHtml(outerSeries)}" data-ledger-count="${row.parentCount}" data-ledger-bucket-key="${escapeHtml(parentKey)}"${simpleTotal ? ' data-ledger-simple-total="true"' : ""} data-ledger-drill="${outerDrill}" aria-label="${escapeHtml(row.label)}${escapeHtml(outerLabel)} ${row.parentCount} 条"><span></span><strong class="ledger-matrix-total-value"><span class="ledger-matrix-value-label" aria-hidden="true">总</span><span class="ledger-matrix-value-count" aria-hidden="true">${row.parentCount}</span></strong></button>`}
        <div class="ledger-matrix-inner-bars" role="group" aria-label="${escapeHtml(row.label)}内部构成">${componentButtons}</div>
        ${showLine ? `<button type="button" class="ledger-combo-point ledger-matrix-point ledger-matrix-line-hit" data-ledger-series="${escapeHtml(lineSeries)}" data-ledger-count="${row.lineCount}" data-ledger-rate="${row.lineRate.toFixed(1)}" data-ledger-bucket-key="${escapeHtml(parentKey)}" data-ledger-last="${rowIndex === measured.length - 1}" data-ledger-drill="${lineDrill}" title="${escapeHtml(row.label)}${escapeHtml(lineLabel)} ${escapeHtml(row.lineDisplay)}" aria-label="${escapeHtml(row.label)}${escapeHtml(lineLabel)} ${escapeHtml(row.lineDisplay)}" style="left:${pointX}%"><span class="ledger-combo-point-label">${escapeHtml(row.lineDisplay)}</span></button>` : ""}
        <small title="${escapeHtml(row.label)}">${escapeHtml(row.label)}</small>
      </div>`;
    }).join("");
    const componentKey = showComponentKey && legendComponents.length
      ? `<div class="ledger-matrix-key" aria-label="${escapeHtml(title)}图例">${legendComponents.map((component) => {
        const label = escapeHtml(component.shortLabel || component.label);
        const series = escapeHtml(`${component.key}-component`);
        if (!component.filterValue) return `<span data-ledger-series="${series}" style="--ledger-inner-color-index:${component.colorIndex ?? component.index}">${label}</span>`;
        const value = String(component.filterValue);
        const scope = component.filterScope === "department"
          ? "department"
          : component.filterScope === "type"
            ? "type"
            : "publication";
        const selected = scope === "department"
          ? state.selectedDepartmentTypes
          : scope === "type"
            ? state.selectedTypeChartTypes
            : state.selectedTypes;
        const active = selected.has(value);
        return `<button type="button" class="ledger-matrix-key-filter${active ? " active" : ""}" data-ledger-series="${series}" data-ledger-chart-filter="${scope}" data-ledger-type-toggle="${escapeHtml(value)}" aria-pressed="${active}" style="--ledger-inner-color-index:${component.colorIndex ?? component.index}">${label}</button>`;
      }).join("")}</div>`
      : "";
    const groupEnvelopeMarkup = groupEnvelopeData
      ? `<button type="button" class="ledger-matrix-group-envelope" data-ledger-series="${escapeHtml(groupEnvelopeData.series)}" data-ledger-matrix-series="matrix-total" data-ledger-source-series="${escapeHtml(groupEnvelopeData.series)}" data-ledger-count="${groupEnvelopeData.count}" data-ledger-bucket-key="${escapeHtml(groupEnvelopeData.key)}" data-ledger-parent-key="${escapeHtml(groupEnvelopeData.key)}" data-ledger-drill="${groupEnvelopeData.drill}" aria-label="${escapeHtml(groupEnvelopeData.label)} ${groupEnvelopeData.count} 条"><span class="ledger-matrix-group-envelope-count" aria-hidden="true">${groupEnvelopeData.count}</span></button>`
      : "";
    return `<article class="ledger-chart-panel ledger-combo-panel ledger-matrix-panel" style="min-height:156px"><header><div><div class="ledger-chart-title-row"><h3>${escapeHtml(title)}</h3>${headerTools}</div><p>${escapeHtml(subtitle)}</p>${componentKey}</div><span>组合</span></header>
      <div class="ledger-dual-axis-chart ledger-matrix-chart${bodyTools ? " ledger-matrix-chart-with-tools" : ""}" id="${escapeHtml(id)}" role="img" aria-label="${escapeHtml(title)}；${escapeHtml(outerLabel)}${showLine ? `；${escapeHtml(lineLabel)}` : ""}">
        ${bodyTools}
        <div class="ledger-combo-plot"${plotMinWidth || plotWidth ? ` style="${plotWidth ? `width:${plotWidth}px;` : ""}${plotMinWidth ? `min-width:${plotMinWidth}px;` : ""}${plotWidth ? "margin-inline:auto;" : ""}"` : ""}><span class="ledger-combo-axis ledger-combo-axis-left" aria-hidden="true"><b>数量</b><i>${maxTotal}</i><i>0</i></span><span class="ledger-combo-axis ledger-combo-axis-right" aria-hidden="true"><b>比例</b><i>100%</i><i>0</i></span>
          ${groupEnvelopeMarkup}
          ${showLine ? `<svg class="ledger-combo-line" viewBox="0 0 ${Math.max(100, measured.length * 100)} 100" preserveAspectRatio="none" aria-hidden="true"><path class="ledger-combo-line-path" d="${smoothSvgPath(linePoints)}"></path>${smoothSvgDots(linePoints)}</svg>` : ""}
          <div class="ledger-combo-buckets ledger-matrix-buckets">${columns || '<div class="ledger-chart-empty">待补数据</div>'}</div>
        </div>
      </div>
    </article>`;
  }

  function renderHorizontalPanel({ id, title, subtitle, items, accessor, include, top = 8 }) {
    const rows = groupedRows(items, accessor, include, top);
    const max = Math.max(1, ...rows.map((row) => row.value));
    const content = rows.length ? rows.map((row) => {
      const drill = registerDrilldown(id, `${title}：${row.label}`, row.predicate);
      return `<button type="button" class="ledger-hbar" data-ledger-series="${escapeHtml(`${id}-total`)}" data-ledger-count="${row.value}" data-ledger-bucket-key="${escapeHtml(row.label)}" data-ledger-drill="${drill}" title="${escapeHtml(row.label)}：${row.value} 条" style="width:100%;border:0;background:transparent;padding:0;cursor:pointer;text-align:left">
        <span>${escapeHtml(row.label)}</span><i><b style="width:${(row.value / max) * 100}%"></b></i><strong>${row.value}</strong>
      </button>`;
    }).join("") : '<div class="ledger-chart-empty">待补数据</div>';
    return `<article class="ledger-chart-panel" style="min-height:156px"><header><div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(subtitle || "点击柱形筛选清单")}</p></div><span>下钻</span></header>
      <div class="ledger-horizontal-chart" id="${escapeHtml(id)}" role="img" aria-label="${escapeHtml(title)}">${content}</div></article>`;
  }

  function renderDepartmentPendingCombo(items) {
    const rows = groupedRows(items, departmentChartName, () => true, 8).map((row) => {
      const pendingPredicate = (item) => row.predicate(item) && isPendingControlledFile(item);
      const pendingCount = items.filter(pendingPredicate).length;
      return {
        ...row,
        pendingPredicate,
        pendingCount,
        pendingRate: row.value ? (pendingCount / row.value) * 100 : 0,
      };
    });
    const maxTotal = Math.max(1, ...rows.map((row) => row.value));
    const linePoints = rows.map((row, index) => {
      const x = (index * 100) + 50;
      const y = comboLineY(row.pendingRate / 100);
      return { x, y };
    });
    const columns = rows.map((row, index) => {
      const totalDrill = registerDrilldown("department-total", `${row.label} · 文件总数`, row.predicate);
      const pendingDrill = registerDrilldown("department-pending", `${row.label} · 待处理文件`, row.pendingPredicate);
      const rateDrill = registerDrilldown("pending-rate", `${row.label} · 待处理率 ${row.pendingRate.toFixed(1)}%`, row.pendingPredicate);
      return `<div class="ledger-combo-bucket" style="--ledger-bar-ratio:${(row.value / maxTotal) * COMBO_PLOT_SCALE}%;--ledger-child-ratio:${(row.pendingCount / maxTotal) * COMBO_PLOT_SCALE}%;--ledger-point-ratio:${comboPointRatio(row.pendingRate / 100)}%">
        <button type="button" class="ledger-combo-bar ledger-combo-bar-total" data-ledger-series="department-total" data-ledger-count="${row.value}" data-ledger-rate="100" data-ledger-bucket-key="${escapeHtml(row.label)}" data-ledger-drill="${totalDrill}" aria-label="${escapeHtml(row.label)}文件总数 ${row.value} 条"><span class="ledger-combo-bar-total-fill"></span><strong>${row.value}</strong></button>
        <button type="button" class="ledger-combo-bar ledger-combo-bar-child" data-ledger-series="department-pending" data-ledger-count="${row.pendingCount}" data-ledger-rate="${row.pendingRate.toFixed(1)}" data-ledger-bucket-key="${escapeHtml(row.label)}" data-ledger-drill="${pendingDrill}" aria-label="${escapeHtml(row.label)}待处理文件 ${row.pendingCount} 条"><span class="ledger-combo-bar-child-fill"></span></button>
        <button type="button" class="ledger-combo-point" data-ledger-series="pending-rate" data-ledger-count="${row.pendingCount}" data-ledger-rate="${row.pendingRate.toFixed(1)}" data-ledger-bucket-key="${escapeHtml(row.label)}" data-ledger-last="${index === rows.length - 1}" data-ledger-drill="${rateDrill}" title="${escapeHtml(row.label)}待处理占比 ${row.pendingRate.toFixed(1)}%" aria-label="${escapeHtml(row.label)}待处理占比 ${row.pendingRate.toFixed(1)}%"><span class="ledger-combo-point-label">${row.pendingRate.toFixed(0)}%</span></button>
        <small title="${escapeHtml(row.label)}">${escapeHtml(row.label)}</small>
      </div>`;
    }).join("");
    return `<article class="ledger-chart-panel ledger-combo-panel ledger-department-combo-panel" style="min-height:156px">
      <header><div><h3>部门文件数 / 待处理占比</h3><p>待处理率 = 待处理文件数 ÷ 部门文件总数，与顶部待处理同口径</p></div><span>双轴</span></header>
      <div class="ledger-dual-axis-chart" id="adminLedgerDepartmentPendingChart" role="img" aria-label="柱为部门文件总数及其中待处理文件数，折线为待处理占比">
        <div class="ledger-combo-legend" aria-hidden="true"><span data-ledger-series="department-total">柱 · 文件总数</span><span data-ledger-series="department-pending">内柱 · 待处理</span><span data-ledger-series="pending-rate">线 · 待处理率</span></div>
        <div class="ledger-combo-plot">
          <span class="ledger-combo-axis ledger-combo-axis-left" aria-hidden="true"><b>文件数</b><i>${maxTotal}</i><i>0</i></span><span class="ledger-combo-axis ledger-combo-axis-right" aria-hidden="true"><b>待处理率</b><i>100%</i><i>0</i></span>
          <svg class="ledger-combo-line" viewBox="0 0 ${Math.max(100, rows.length * 100)} 100" preserveAspectRatio="none" aria-hidden="true"><path class="ledger-combo-line-path" d="${smoothSvgPath(linePoints)}"></path>${smoothSvgDots(linePoints)}</svg>
          <div class="ledger-combo-buckets">${columns || '<div class="ledger-chart-empty">待补数据</div>'}</div>
        </div>
      </div>
    </article>`;
  }

  function renderNestedRowsPanel({ id, title, subtitle, items, rows, parentLabel = "总数", childLabel = "子项" }) {
    const measured = rows.map((row) => {
      const parentPredicate = row.parentPredicate || (() => true);
      const childPredicate = (item) => parentPredicate(item) && row.childPredicate(item);
      return {
        ...row,
        parentPredicate,
        childPredicate,
        parentCount: items.filter(parentPredicate).length,
        childCount: items.filter(childPredicate).length,
      };
    });
    const maxParent = Math.max(1, ...measured.map((row) => row.parentCount));
    const content = measured.map((row) => {
      const parentDrill = registerDrilldown(`${id}-parent`, `${row.label} · ${parentLabel}`, row.parentPredicate);
      const childDrill = registerDrilldown(`${id}-child`, `${row.label} · ${childLabel}`, row.childPredicate);
      return `<div class="ledger-nested-row" style="--ledger-parent-ratio:${(row.parentCount / maxParent) * 100}%;--ledger-child-ratio:${(row.childCount / maxParent) * 100}%">
        <span title="${escapeHtml(row.label)}">${escapeHtml(row.label)}</span>
        <div class="ledger-nested-track">
          <button type="button" class="ledger-nested-parent" data-ledger-series="nested-parent" data-ledger-count="${row.parentCount}" data-ledger-bucket-key="${escapeHtml(row.label)}" data-ledger-drill="${parentDrill}" aria-label="${escapeHtml(row.label)}${escapeHtml(parentLabel)} ${row.parentCount} 条"><i></i></button>
          <button type="button" class="ledger-nested-child" data-ledger-series="nested-child" data-ledger-count="${row.childCount}" data-ledger-bucket-key="${escapeHtml(row.label)}" data-ledger-drill="${childDrill}" aria-label="${escapeHtml(row.label)}${escapeHtml(childLabel)} ${row.childCount} 条"><i></i></button>
        </div>
        <strong>${row.parentCount} / ${row.childCount}</strong>
      </div>`;
    }).join("");
    return `<article class="ledger-chart-panel ledger-nested-panel" style="min-height:156px"><header><div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(subtitle || `${parentLabel}包住其真实子集${childLabel}`)}</p></div><span>父 / 子</span></header>
      <div class="ledger-nested-chart" id="${escapeHtml(id)}" role="img" aria-label="${escapeHtml(title)}；外柱${escapeHtml(parentLabel)}，内柱${escapeHtml(childLabel)}"><div class="ledger-nested-legend" aria-hidden="true"><span data-ledger-series="nested-parent">${escapeHtml(parentLabel)}</span><span data-ledger-series="nested-child">${escapeHtml(childLabel)}</span></div>${content || '<div class="ledger-chart-empty">待补数据</div>'}</div></article>`;
  }

  function renderNestedGroupedPanel({ id, title, subtitle, items, accessor, childInclude, parentLabel = "总数", childLabel, top = 8 }) {
    const rows = groupedRows(items, accessor, () => true, top).map((row) => ({
      label: row.label,
      parentPredicate: row.predicate,
      childPredicate: (item) => row.predicate(item) && childInclude(item),
    }));
    return renderNestedRowsPanel({ id, title, subtitle, items, rows, parentLabel, childLabel, });
  }

  function normalizeDocumentNumber(value) {
    return String(value || "").trim().toUpperCase().replace(/[\s　]/g, "").replace(/[‐‑‒–—﹣－]/g, "-");
  }

  function numericDetail(item, label) {
    const text = detailValue(item, label).replace(/[^0-9.-]/g, "");
    return text ? Number(text) : NaN;
  }

  function obsoleteEvidence(item) {
    const number = normalizeDocumentNumber(item.number);
    if (!number) return "待补闭环证据";
    const records = state.items.filter((entry) => entry.ledgerType === "distribution-recovery" && normalizeDocumentNumber(entry.number) === number);
    const issued = records.find((entry) => /发放/.test(entry.status));
    const recovered = records.find((entry) => /回收/.test(entry.status));
    if (!issued || !recovered) return records.length ? "证据不完整" : "待补闭环证据";
    const issuedQuantity = numericDetail(issued, "发放数量");
    const recoveredQuantity = numericDetail(recovered, "回收数量");
    return Number.isFinite(issuedQuantity) && Number.isFinite(recoveredQuantity) && recoveredQuantity >= issuedQuantity
      ? "已关联闭环证据"
      : "证据不完整";
  }

  function statusVersionPanel(items) {
    return renderHorizontalPanel({
      id: "adminLedgerStatusVersionChart",
      title: "状态 / 版本",
      subtitle: "当前状态与版本组合，点击筛选清单",
      items,
      accessor: (item) => `${groupLabel(ledgerStatusLabel(item.status))} · ${groupLabel(item.version, "未标版本")}`,
    });
  }

  function matrixGroupRows(items, accessor, top = 8) {
    return groupedRows(items, accessor, () => true, top).map((row) => ({
      key: row.label,
      label: row.label,
      parentPredicate: row.predicate,
    }));
  }

  function allTypePanel(items) {
    const activeFileItems = items.filter((item) => ACTIVE_FILE_TYPE_ORDER.includes(item.ledgerType));
    const visibleTypes = state.selectedTypeChartTypes.size ? state.selectedTypeChartTypes : new Set(ACTIVE_FILE_TYPE_ORDER);
    const visibleFileItems = activeFileItems.filter((item) => visibleTypes.has(item.ledgerType));
    const shortLabels = {
      level2: "二级",
      level3: "三级",
      sop: "SOP",
      level4: "四级",
      "external-document": "外来",
      "enterprise-standard": "企标",
    };
    const rows = ACTIVE_FILE_TYPE_ORDER.map((type) => ({
      key: type,
      label: SECTION_COPY[type]?.[0] || type,
      parentPredicate: (item) => visibleTypes.has(item.ledgerType),
      components: [{
        key: `type-${type}`,
        label: SECTION_COPY[type]?.[0] || type,
        shortLabel: shortLabels[type],
        filterValue: type,
        filterScope: "type",
        filteredOut: !visibleTypes.has(type),
        predicate: (item) => item.ledgerType === type,
        colorIndex: 0,
      }],
      linePredicate: (item) => item.ledgerType === type,
      lineDenominator: visibleFileItems.length,
    }));
    return renderMatrixCombo({
      id: "adminLedgerTypeControlChart",
      title: "文件数量 / 占比",
      subtitle: "灰色总容器为六类文件总数，红柱为各类别数量，曲线为类别占比",
      items: visibleFileItems,
      rows,
      outerSeries: "type-total",
      outerLabel: "六类文件总数",
      lineSeries: "type-share",
      lineLabel: "类型占比",
      showComponentKey: true,
      pointX: 50,
      groupEnvelope: {
        key: "active-files",
        predicate: (item) => visibleTypes.has(item.ledgerType),
      },
      lineBand: { top: 5, bottom: 17 },
    });
  }

  function allDepartmentPanel(items) {
    const coreAnalysisItems = items.filter(isCoreAnalysisItem);
    const departmentItems = state.selectedChartDepartments.size
      ? coreAnalysisItems.filter((item) => state.selectedChartDepartments.has(coreAnalysisDepartment(item)))
      : coreAnalysisItems;
    const visibleCoreTypes = state.selectedDepartmentTypes.size ? state.selectedDepartmentTypes : new Set(CORE_ANALYSIS_TYPE_ORDER);
    const visibleCoreItems = departmentItems.filter((item) => visibleCoreTypes.has(coreAnalysisType(item)));
    const shortLabels = {
      level2: "二级",
      level3: "三级",
      level4: "四级",
    };
    const rows = matrixGroupRows(departmentItems, coreAnalysisDepartment, departmentItems.length).map((row) => ({
      ...row,
      parentPredicate: (item) => isCoreAnalysisItem(item) && visibleCoreTypes.has(coreAnalysisType(item)) && row.parentPredicate(item),
      components: CORE_ANALYSIS_TYPE_ORDER.map((type, index) => ({
        key: `department-${type}`,
        label: SECTION_COPY[type]?.[0] || type,
        shortLabel: shortLabels[type],
        filterValue: type,
        filterScope: "department",
        filteredOut: !visibleCoreTypes.has(type),
        predicate: (item) => coreAnalysisType(item) === type,
        colorIndex: index,
      })),
      linePredicate: () => true,
      lineDenominator: visibleCoreItems.length,
    }));
    return renderMatrixCombo({
      id: "adminLedgerDepartmentTypeChart",
      title: "部门文件构成 / 占比",
      subtitle: "SOP仅在分析中归入供应链中心工程部三级文件，源台账保持不变",
      items: departmentItems,
      rows,
      outerSeries: "department-total",
      outerLabel: "部门二三四级文件总数",
      plotMinWidth: rows.length * 72 + 16,
      lineSeries: "department-share",
      lineLabel: "部门占比",
      showComponentKey: true,
      headerTools: departmentChartFilterMenuMarkup(coreAnalysisItems),
      pointX: 50,
      lineBand: { top: 5, bottom: 17 },
      barScale: 58,
    });
  }

  function allPublicationTrendPanel(items) {
    let publicationItems = items.filter((item) => ACTIVE_FILE_TYPE_ORDER.includes(item.ledgerType));
    let obsoleteItems = items.filter((item) => item.ledgerType === "obsolete-document");
    if (state.selectedDepartments.size) {
      publicationItems = publicationItems.filter((item) => state.selectedDepartments.has(filterDepartmentName(item)));
      obsoleteItems = obsoleteItems.filter((item) => state.selectedDepartments.has(filterDepartmentName(item)));
    }
    const visibleTypes = state.selectedTypes.size ? state.selectedTypes : new Set(ACTIVE_FILE_TYPE_ORDER);
    if (state.selectedTypes.size) {
      obsoleteItems = obsoleteItems.filter((item) => {
        const type = obsoleteAnalysisType(item);
        return type ? visibleTypes.has(type) : false;
      });
    }
    const knownItems = publicationItems.filter((item) => publicationEvent(item));
    const range = selectedPeriodRange();
    const definitions = periodDefinitions(range);
    const shortLabels = {
      level2: "二级",
      level3: "三级",
      sop: "SOP",
      level4: "四级",
      "external-document": "外来",
      "enterprise-standard": "企标",
    };
    let previousClosingStock = closingFileStock(publicationItems, obsoleteItems, range.start, visibleTypes);
    const rows = definitions.map((period) => {
      const parentPredicate = (item) => {
        const date = publicationEvent(item)?.date;
        return visibleTypes.has(item.ledgerType) && !!date && date >= period.start && date < period.end;
      };
      const currentCount = publicationItems.filter(parentPredicate).length;
      const closingStock = closingFileStock(publicationItems, obsoleteItems, period.end, visibleTypes);
      const growthRate = previousClosingStock
        ? ((closingStock - previousClosingStock) / previousClosingStock) * 100
        : 0;
      const growthDisplay = previousClosingStock
        ? `${growthRate.toFixed(1)}%`
        : (closingStock ? "—" : "0.0%");
      previousClosingStock = closingStock;
      return {
        key: period.key,
        label: period.label,
        parentPredicate,
        components: ACTIVE_FILE_TYPE_ORDER.map((type, componentIndex) => ({
          key: `publication-${type}`,
          label: SECTION_COPY[type]?.[0] || type,
          shortLabel: shortLabels[type],
          filterValue: type,
          filterScope: "publication",
          filteredOut: !visibleTypes.has(type),
          predicate: (item) => item.ledgerType === type,
          colorIndex: componentIndex,
        })),
        linePredicate: parentPredicate,
        lineCountValue: currentCount,
        lineRateValue: growthRate,
        lineDisplay: growthDisplay,
      };
    });
    const inPeriod = publicationItems.filter((item) => {
      const date = publicationEvent(item)?.date;
      return !!date && date >= range.start && date < range.end;
    }).length;
    return renderMatrixCombo({
      id: "adminLedgerPublicationTrendChart",
      title: "文件发布 / 趋势",
      subtitle: `${range.label} · ${inPeriod} 条 · 日期 ${knownItems.length}/${publicationItems.length}`,
      items: publicationItems,
      rows,
      outerSeries: "publication-total",
      outerLabel: "周期发布 / 生效总数",
      lineSeries: "publication-growth-rate",
      lineLabel: "文件增长率",
      showLine: true,
      showComponentKey: true,
      headerTools: advancedFilterMenuMarkup(),
      plotMinWidth: Math.max(900, definitions.length * 110),
      pointX: 50,
      lineBand: { top: 2, bottom: 8 },
      barScale: 48,
    });
  }

  function coreSectionDepartmentPanel(items) {
    const sectionType = state.section;
    const sectionLabel = SECTION_COPY[sectionType]?.[0] || "当前级别";
    const sectionShortLabel = ({ level2: "二级", level3: "三级", level4: "四级", sop: "SOP" })[sectionType] || "文件";
    const departmentItems = state.selectedChartDepartments.size
      ? items.filter((item) => state.selectedChartDepartments.has(departmentChartName(item)))
      : items;
    const rows = matrixGroupRows(departmentItems, departmentChartName, departmentItems.length).map((row) => ({
      ...row,
      components: [{
        key: `section-${sectionType}`,
        label: sectionLabel,
        shortLabel: sectionShortLabel,
        predicate: () => true,
        colorIndex: 0,
      }],
      linePredicate: () => true,
      lineDenominator: departmentItems.length,
    }));
    return renderMatrixCombo({
      id: "adminLedgerDepartmentTypeChart",
      title: "部门文件构成 / 占比",
      subtitle: state.section === "level3"
        ? "三级文件含SOP；SOP映射至供应链中心 / 工程部"
        : `各部门${sectionLabel}数量及其占本级文件总数的比例`,
      items: departmentItems,
      rows,
      outerSeries: "department-total",
      outerLabel: "部门文件总数",
      lineSeries: "department-share",
      lineLabel: "部门占比",
      showComponentKey: true,
      headerTools: departmentChartFilterMenuMarkup(items, departmentChartName),
      pointX: 50,
      lineBand: { top: 5, bottom: 17 },
      barScale: 58,
      plotMinWidth: Math.max(360, rows.length * 39),
    });
  }

  function coreSectionPublicationTrendPanel(items) {
    let publicationItems = items;
    let obsoleteItems = state.items.filter((item) => item.ledgerType === "obsolete-document" && obsoleteAnalysisType(item) === state.section);
    if (state.selectedDepartments.size) {
      publicationItems = publicationItems.filter((item) => state.selectedDepartments.has(filterDepartmentName(item)));
      obsoleteItems = obsoleteItems.filter((item) => state.selectedDepartments.has(filterDepartmentName(item)));
    }
    const range = selectedPeriodRange();
    const definitions = periodDefinitions(range);
    const sectionType = state.section;
    const sectionLabel = SECTION_COPY[sectionType]?.[0] || "当前级别";
    const sectionShortLabel = ({ level2: "二级", level3: "三级", level4: "四级", sop: "SOP", "enterprise-standard": "企标", "external-document": "外来" })[sectionType] || "文件";
    let previousClosingStock = closingFileStock(publicationItems, obsoleteItems, range.start);
    const rows = definitions.map((period) => {
      const parentPredicate = (item) => {
        const date = publicationEvent(item)?.date;
        return !!date && date >= period.start && date < period.end;
      };
      const currentCount = publicationItems.filter(parentPredicate).length;
      const closingStock = closingFileStock(publicationItems, obsoleteItems, period.end);
      const growthRate = previousClosingStock
        ? ((closingStock - previousClosingStock) / previousClosingStock) * 100
        : 0;
      const growthDisplay = previousClosingStock
        ? `${growthRate.toFixed(1)}%`
        : (closingStock ? "—" : "0.0%");
      previousClosingStock = closingStock;
      return {
        key: period.key,
        label: period.label,
        parentPredicate,
        components: [{
          key: `publication-${sectionType}`,
          label: sectionLabel,
          shortLabel: sectionShortLabel,
          predicate: () => true,
          colorIndex: 0,
        }],
        linePredicate: parentPredicate,
        lineCountValue: currentCount,
        lineRateValue: growthRate,
        lineDisplay: growthDisplay,
      };
    });
    const knownItems = publicationItems.filter((item) => publicationEvent(item));
    const inPeriod = publicationItems.filter((item) => {
      const date = publicationEvent(item)?.date;
      return !!date && date >= range.start && date < range.end;
    }).length;
    return renderMatrixCombo({
      id: "adminLedgerPublicationTrendChart",
      title: "文件发布 / 趋势",
      subtitle: `${range.label} · ${inPeriod} 条 · 日期 ${knownItems.length}/${publicationItems.length}`,
      items: publicationItems,
      rows,
      outerSeries: "publication-total",
      outerLabel: "周期发布 / 生效总数",
      lineSeries: "publication-growth-rate",
      lineLabel: "文件增长率",
      showLine: true,
      showComponentKey: true,
      headerTools: advancedFilterMenuMarkup(),
      plotMinWidth: Math.max(360, definitions.length * 34),
      pointX: 50,
      lineBand: { top: 5, bottom: 17 },
    });
  }

  function enterpriseStandardPanel(items) {
    const rows = matrixGroupRows(items, (item) => groupLabel(item.version, "未标年度")).map((row) => ({
      ...row,
      components: [
        { key: "standard-model-map", label: "内部型号已映射", shortLabel: "型号", predicate: (item) => !!detailValue(item, "内部型号"), colorIndex: 0 },
        { key: "standard-file-link", label: "标准文件已关联", shortLabel: "关联", predicate: (item) => !!detailValue(item, "更新后标准文件"), colorIndex: 2 },
      ],
      linePredicate: (item) => !!detailValue(item, "内部型号") && !!detailValue(item, "更新后标准文件"),
    }));
    return renderMatrixCombo({ id: "adminLedgerEnterpriseStandardMatrix", title: "标准关联", subtitle: "小柱为型号映射与标准文件关联，折线为两项均完整比例", items, rows, outerSeries: "standard-total", outerLabel: "标准总数", lineSeries: "standard-completion-rate", lineLabel: "双项完整率" });
  }

  function sopMatrixPanel(items) {
    const rows = matrixGroupRows(items, (item) => groupLabel(item.version, "未标版本")).map((row) => ({
      ...row,
      components: [
        { key: "sop-controlled", label: "发布或受控", shortLabel: "受控", predicate: isControlled, colorIndex: 0 },
        { key: "sop-pending", label: "待同步 / 未发布", shortLabel: "待", predicate: (item) => !isControlled(item), colorIndex: 2 },
      ],
      linePredicate: (item) => !isControlled(item),
    }));
    return renderMatrixCombo({ id: "adminLedgerSopMatrix", title: "版本 / 发布", subtitle: "每个版本按已发布或受控、待处理分组", items, rows, outerSeries: "sop-total", outerLabel: "版本总数", lineSeries: "sop-pending-rate", lineLabel: "待处理率" });
  }

  function externalMatrixPanel(items) {
    const rows = matrixGroupRows(items, (item) => groupLabel(detailValue(item, "来源"), "未登记来源")).map((row) => ({
      ...row,
      components: [],
      linePredicate: row.parentPredicate,
      lineDenominator: items.length,
    }));
    return renderMatrixCombo({
      id: "adminLedgerExternalMatrix",
      title: "外来文件类别 / 占比",
      subtitle: "按来源字段统计外来文件种类、数量及占比",
      items,
      rows,
      outerSeries: "external-total",
      outerLabel: "类别文件数量",
      lineSeries: "external-share",
      lineLabel: "类别占比",
      showLine: true,
      pointX: 50,
      lineBand: { top: 5, bottom: 17 },
      barScale: 58,
      plotMinWidth: Math.max(480, rows.length * 44),
    });
  }

  function obsoleteDepartmentPanel(items) {
    const departmentItems = state.selectedChartDepartments.size
      ? items.filter((item) => state.selectedChartDepartments.has(departmentChartName(item)))
      : items;
    const rows = matrixGroupRows(departmentItems, departmentChartName, departmentItems.length).map((row) => ({
      ...row,
      components: [],
      linePredicate: row.parentPredicate,
      lineDenominator: departmentItems.length,
    }));
    return renderMatrixCombo({
      id: "adminLedgerObsoleteDepartmentChart",
      title: "涉及部门分布 / 占比",
      subtitle: "按作废台账归属部门统计数量及占比",
      items: departmentItems,
      rows,
      outerSeries: "obsolete-department-total",
      outerLabel: "部门作废文件数量",
      lineSeries: "obsolete-department-share",
      lineLabel: "部门占比",
      showLine: true,
      headerTools: departmentChartFilterMenuMarkup(items, departmentChartName),
      pointX: 50,
      lineBand: { top: 5, bottom: 17 },
      barScale: 58,
      plotMinWidth: Math.max(360, rows.length * 40),
    });
  }

  function obsoleteTrendPanel(items) {
    let trendItems = items;
    if (state.selectedDepartments.size) trendItems = trendItems.filter((item) => state.selectedDepartments.has(filterDepartmentName(item)));
    const range = selectedPeriodRange();
    const definitions = periodDefinitions(range);
    let previousClosingStock = trendItems.filter((item) => {
      const date = obsoleteEvent(item)?.date;
      return !!date && date < range.start;
    }).length;
    const rows = definitions.map((period) => {
      const parentPredicate = (item) => {
        const date = obsoleteEvent(item)?.date;
        return !!date && date >= period.start && date < period.end;
      };
      const currentCount = trendItems.filter(parentPredicate).length;
      const closingStock = trendItems.filter((item) => {
        const date = obsoleteEvent(item)?.date;
        return !!date && date < period.end;
      }).length;
      const growthRate = previousClosingStock
        ? ((closingStock - previousClosingStock) / previousClosingStock) * 100
        : 0;
      const growthDisplay = previousClosingStock
        ? `${growthRate.toFixed(1)}%`
        : (closingStock ? "—" : "0.0%");
      previousClosingStock = closingStock;
      return {
        key: period.key,
        label: period.label,
        parentPredicate,
        components: [],
        linePredicate: parentPredicate,
        lineCountValue: currentCount,
        lineRateValue: growthRate,
        lineDisplay: growthDisplay,
      };
    });
    const knownItems = trendItems.filter((item) => obsoleteEvent(item));
    return renderMatrixCombo({
      id: "adminLedgerObsoleteTrendChart",
      title: "作废文件 / 趋势",
      subtitle: `${range.label} · 作废日期 ${knownItems.length}/${trendItems.length}`,
      items: trendItems,
      rows,
      outerSeries: "obsolete-period-total",
      outerLabel: "周期作废数量",
      lineSeries: "obsolete-growth-rate",
      lineLabel: "作废文件增长率",
      showLine: true,
      headerTools: advancedFilterMenuMarkup(),
      pointX: 50,
      lineBand: { top: 5, bottom: 17 },
      barScale: 58,
      plotMinWidth: Math.max(480, definitions.length * 40),
    });
  }

  function complianceMatrixPanel(items) {
    const definitions = [
      ["2024", "2024评价日期"],
      ["2025", "2025评审日期"],
      ["2026", "2026评审日期"],
    ];
    const rows = definitions.map(([year, dateLabel], index) => ({
      key: year,
      label: year,
      parentPredicate: () => true,
      components: [{ key: `evaluation-${year}`, label: "已有评价日期", shortLabel: "已评", predicate: (item) => !!parseLedgerDate(detailValue(item, dateLabel)), colorIndex: index }],
      linePredicate: (item) => !!parseLedgerDate(detailValue(item, dateLabel)),
    }));
    return renderMatrixCombo({ id: "adminLedgerComplianceMatrix", title: "评价覆盖", subtitle: "各年度总条目包住已有评价日期的真实子集", items, rows, outerSeries: "evaluation-total", outerLabel: "年度条目总数", lineSeries: "evaluation-coverage-rate", lineLabel: "评价覆盖率" });
  }

  function analyticsPanels(items) {
    const trend = () => renderTrendPanel(items);
    const statusVersion = () => statusVersionPanel(items);
    if (state.section === "all") return [allTypePanel(items), allDepartmentPanel(items), allPublicationTrendPanel(items)];
    if (CONTROLLED_CORE_TYPES.has(state.section)) {
      return [coreSectionDepartmentPanel(items), coreSectionPublicationTrendPanel(items)];
    }
    if (state.section === "enterprise-standard") return [coreSectionPublicationTrendPanel(items)];
    if (state.section === "sop") return [coreSectionPublicationTrendPanel(items)];
    if (state.section === "external-document") return [externalMatrixPanel(items), coreSectionPublicationTrendPanel(items)];
    if (state.section === "obsolete-document") return [obsoleteDepartmentPanel(items), obsoleteTrendPanel(items)];
    if (state.section === "compliance-evaluation") return [trend(), complianceMatrixPanel(items), statusVersion()];
    return [trend(), statusVersionPanel(items), renderHorizontalPanel({ id: "adminLedgerDepartmentChart", title: "部门分布", items, accessor: departmentChartName })];
  }

  function renderAnalytics(items = null) {
    const target = byId("adminLedgerAnalytics");
    if (!target) return;
    if (!state.analyticsExpanded) {
      state.chartDrilldowns = new Map();
      target.innerHTML = "";
      return;
    }
    const baseItems = Array.isArray(items) ? items : baseFilteredItems();
    state.chartDrilldowns = new Map();
    target.innerHTML = analyticsPanels(baseItems).join("");
  }

  function setMetricCard(id, label, value, hint, accent = false) {
    const node = byId(id);
    if (!node) return;
    node.textContent = String(value);
    const card = node.closest(".ledger-metric");
    const labelNode = card?.querySelector(".ledger-metric-label");
    const hintNode = byId(`${id}Hint`);
    if (labelNode) labelNode.textContent = label;
    if (hintNode) hintNode.textContent = hint || "";
    card?.classList.toggle("ledger-kpi-metric", accent);
  }

  function percentValue(numerator, denominator) {
    return denominator ? `${((numerator / denominator) * 100).toFixed(1)}%` : "待补数据";
  }

  function renderMetrics() {
    const items = sectionItems();
    const dated = items.filter((item) => primaryEvent(item)).length;
    const thisYear = items.filter((item) => primaryEvent(item)?.date.getFullYear() === new Date().getFullYear()).length;
    let metrics;
    if (state.section === "all") {
      const files = items.filter((item) => FILE_TYPES.has(item.ledgerType));
      const controlled = files.filter(isControlled).length;
      const obsolete = state.items.filter((item) => item.ledgerType === "obsolete-document").length;
      metrics = [
        ["在用台账", items.length, "当前在用文件台账"],
        ["文件总数", files.length, "不含作废文件"],
        ["发布或受控", controlled, "当前有效文件"],
        ["待处理", Math.max(0, files.length - controlled), "待处理文件"],
        ["已作废", obsolete, "独立作废文件台账，不计入总数"],
      ];
    } else if (CONTROLLED_CORE_TYPES.has(state.section)) {
      const controlled = items.filter(isControlled).length;
      metrics = [
        ["文件总数", items.length, SECTION_COPY[state.section][0]],
        ["发布或受控", controlled, "当前生命周期状态"],
        ["待处理", Math.max(0, items.length - controlled), "不含风险推断"],
        ["本年发布 / 生效", thisYear, "不是新增文件数"],
        ["事件日期覆盖", percentValue(dated, items.length), `${dated}/${items.length}`],
      ];
    } else if (state.section === "external-document") {
      const sourceTypes = new Set(items.map((item) => detailValue(item, "来源")).filter(Boolean));
      const systems = new Set(items.map((item) => detailValue(item, "适用体系")).filter(Boolean));
      metrics = [
        ["外来文件", items.length, "当前清单"],
        ["来源类别", sourceTypes.size || "待补数据", "按来源字段"],
        ["适用体系", systems.size || "待补数据", "按适用体系字段"],
        ["当前已受控", items.filter((item) => /(^受控$|已完成|已受控|有效|正常)/.test(String(item.status || "").trim())).length, "按当前状态"],
        ["事件日期覆盖", percentValue(dated, items.length), `${dated}/${items.length}`],
      ];
    } else if (state.section === "obsolete-document") {
      const closed = items.filter((item) => obsoleteEvidence(item) === "已关联闭环证据").length;
      metrics = [
        ["作废文件", items.length, "当前作废台账"],
        ["闭环证据已关联", closed, "仅可验证记录"],
        ["闭环证据待补", items.length - closed, "不等于未回收"],
        ["版本已登记", items.filter((item) => item.version).length, "版本字段"],
        ["作废日期覆盖", percentValue(dated, items.length), `${dated}/${items.length}`],
      ];
    } else if (state.section === "sop") {
      metrics = [
        ["SOP总数", items.length, "当前目录"],
        ["已发布", items.filter((item) => /已发布|已发行/.test(item.status)).length, "发布状态"],
        ["待同步", items.filter((item) => /待同步/.test(item.status)).length, "待同步积压"],
        ["未发布", items.filter((item) => /未发布/.test(item.status)).length, "未发布记录"],
        ["同步日期覆盖", percentValue(dated, items.length), `${dated}/${items.length}`],
      ];
    } else if (state.section === "enterprise-standard") {
      metrics = [
        ["企业标准", items.length, "当前目录"],
        ["已发布", items.filter((item) => /已发布|已发行/.test(item.status)).length, "状态快照"],
        ["内部型号已映射", items.filter((item) => detailValue(item, "内部型号")).length, "映射覆盖"],
        ["更新文件已关联", items.filter((item) => detailValue(item, "更新后标准文件")).length, "文本关联"],
        ["发布日期覆盖", percentValue(dated, items.length), `${dated}/${items.length}`],
      ];
    } else if (state.section === "audit-plan" || state.section === "training-plan") {
      metrics = [
        ["计划总数", items.length, SECTION_COPY[state.section][0]],
        ["计划日期已登记", dated, "按计划结束日"],
        ["计划中", items.filter((item) => /计划/.test(item.status)).length, "当前状态"],
        ["负责人已登记", items.filter((item) => item.owner).length, "责任字段"],
        ["实际完成", "待补数据", "缺完成事件日期"],
      ];
    } else if (state.section === "distribution-recovery") {
      metrics = [
        ["业务记录", items.length, "发放与回收"],
        ["发放记录", items.filter((item) => /发放/.test(item.status)).length, "按记录条数"],
        ["回收记录", items.filter((item) => /回收/.test(item.status)).length, "按记录条数"],
        ["数量已登记", items.filter((item) => detailValue(item, /回收/.test(item.status) ? "回收数量" : "发放数量")).length, "份数未跨记录相减"],
        ["业务日期覆盖", percentValue(dated, items.length), `${dated}/${items.length}`],
      ];
    } else if (state.section === "compliance-evaluation") {
      const currentEvaluated = items.filter((item) => parseLedgerDate(detailValue(item, "2026评审日期"))).length;
      metrics = [
        ["合规条目", items.length, "当前目录"],
        ["法规日期已登记", dated, "法规生效事件"],
        ["2026已评价", currentEvaluated, "按评价日期"],
        ["符合状态", items.filter((item) => /符合/.test(item.status)).length, "当前状态"],
        ["开放差距", "待补数据", "缺差距关闭事件"],
      ];
    } else {
      metrics = [
        ["当前目录总数", items.length, "目录记录"],
        ["事件日期已登记", dated, "业务日期"],
        ["本年业务事件", thisYear, "不是系统新增"],
        ["责任人已登记", items.filter((item) => item.owner).length, "责任字段"],
        ["日期覆盖", percentValue(dated, items.length), `${dated}/${items.length}`],
      ];
    }
    const ids = ["adminLedgerMetricAll", "adminLedgerMetricFile", "adminLedgerMetricGovernance", "adminLedgerMetricOperations", "adminLedgerMetricRisk"];
    ids.forEach((id, index) => setMetricCard(id, metrics[index][0], metrics[index][1], metrics[index][2], !!metrics[index][3]));
    // Every active entry in the combined directory is a file.
    byId("adminLedgerMetricFile").closest(".ledger-metric").hidden = state.section === "all" && metrics[0][1] === metrics[1][1];
  }

  function currentFilterValues() {
    return {
      search: String(byId("adminLedgerSearch")?.value || "").trim().toLowerCase(),
      status: byId("adminLedgerStatusFilter")?.value || "all",
    };
  }

  function filterItems(items) {
    const filters = currentFilterValues();
    return items.filter((item) => {
      if (filters.status !== "all" && ledgerStatusLabel(item.status) !== filters.status) return false;
      if (!filters.search) return true;
      const haystack = [
        item.title,
        item.number,
        item.department,
        viewDepartmentLevel1(item),
        viewDepartmentLevel2(item),
        item.owner,
        item.ledgerLabel,
        item.status, ledgerStatusLabel(item.status),
        item.risk,
        ...item.details.flatMap((entry) => [entry.label, entry.value]),
      ].join(" ").toLowerCase();
      return haystack.includes(filters.search);
    });
  }

  function baseFilteredItems() {
    return filterItems(sectionItems());
  }

  function renderDrilldownChip() {
    const container = byId("adminLedgerFilterChips");
    if (!container) return;
    const chips = [];
    if (state.section !== "all" && state.timeFilterActive) {
      const range = selectedPeriodRange();
      chips.push(`<button class="ledger-filter-chip active" id="adminLedgerTimeChip" type="button" aria-current="true" title="清除周期筛选：${escapeHtml(range.label)}">${escapeHtml(eventTitle(state.section))} · ${escapeHtml(range.label)} <span aria-hidden="true">×</span></button>`);
    }
    if (state.section !== "all" && state.selectedDepartments.size) {
      chips.push(`<button class="ledger-filter-chip active" id="adminLedgerDepartmentChip" type="button" aria-current="true" title="清除部门筛选">部门 ${state.selectedDepartments.size} 项 <span aria-hidden="true">×</span></button>`);
    }
    if (state.chartFilter) {
      chips.push(`<button class="ledger-filter-chip active" id="adminLedgerDrillChip" type="button" aria-current="true" title="清除图表筛选：${escapeHtml(state.chartFilter.label)}">${escapeHtml(state.chartFilter.label)} <span aria-hidden="true">×</span></button>`);
    }
    container.hidden = chips.length === 0;
    container.innerHTML = chips.join("");
    byId("adminLedgerTimeChip")?.addEventListener("click", () => clearTimeFilter({ render: true }));
    byId("adminLedgerDepartmentChip")?.addEventListener("click", () => { state.selectedDepartments = new Set(); applyFilters(); });
    byId("adminLedgerDrillChip")?.addEventListener("click", () => clearChartFilter({ render: true }));
  }

  function clearTimeFilter({ render = false } = {}) {
    state.timeFilterActive = false;
    state.periodOffset = 0;
    state.customDateStart = "";
    state.customDateEnd = "";
    state.chartFilter = null;
    if (render) applyFilters();
    else renderDrilldownChip();
  }

  function clearChartFilter({ render = false } = {}) {
    state.chartFilter = null;
    if (render) applyFilters();
    else renderDrilldownChip();
  }

  function activateChartFilter(key) {
    const next = state.chartDrilldowns.get(key);
    if (!next) return;
    state.timeFilterActive = !!next.preserveTime;
    state.chartFilter = next;
    state.page = 1;
    applyFilters({ resetPage: false });
  }

  function applyFilters({ resetPage = true } = {}) {
    const baseItems = baseFilteredItems();
    const analyticsBaseItems = state.section === "level3"
      ? filterItems(state.items.filter((item) => item.ledgerType === "level3" || item.ledgerType === "sop"))
      : baseItems;
    // Level-three analytics intentionally maps SOP into the level-three view.
    // When a chart mark is drilled, use that same analytics universe so the
    // 76 mapped SOP rows remain reachable from the table instead of yielding
    // an empty result against the raw 689-row directory.
    const tableBaseItems = state.section === "level3" && state.chartFilter
      ? analyticsBaseItems
      : baseItems;
    const periodItems = state.section !== "all" && state.timeFilterActive
      ? tableBaseItems.filter(selectedPeriodRange().predicate)
      : tableBaseItems;
    state.filtered = state.chartFilter
      ? periodItems.filter(state.chartFilter.predicate)
      : periodItems;
    if (resetPage) state.page = 1;
    renderList();
    renderAnalytics(state.section === "all" || CONTROLLED_CORE_TYPES.has(state.section) || ["external-document", "obsolete-document"].includes(state.section) ? analyticsBaseItems : periodItems);
    renderDrilldownChip();
    renderAdvancedFilterPanel();
  }

  function renderSubnav() {
    const counts = new Map();
    state.items.forEach((item) => counts.set(item.ledgerType, (counts.get(item.ledgerType) || 0) + 1));
    document.querySelectorAll("#portalLedgerSubnav [data-ledger-count]").forEach((node) => {
      if (node.dataset.ledgerCount === "all") {
        node.textContent = String(state.items.filter((item) => ACTIVE_LEDGER_TYPES.has(item.ledgerType)).length);
      } else {
        node.textContent = String(counts.get(node.dataset.ledgerCount) || 0);
      }
    });
    document.querySelectorAll("[data-ledger-section]").forEach((button) => {
      const active = button.dataset.ledgerSection === state.section;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  }

  function renderSectionHeader() {
    const copy = SECTION_COPY[state.section] || ["台账目录", "文件台账分类记录"];
    if (byId("adminLedgerSectionTitle")) byId("adminLedgerSectionTitle").textContent = copy[0];
    if (byId("adminLedgerSectionDescription")) byId("adminLedgerSectionDescription").textContent = copy[1];
    if (byId("adminLedgerTableTitle")) byId("adminLedgerTableTitle").textContent = copy[0].endsWith("清单") ? copy[0] : `${copy[0]}清单`;
    renderTableHeader();
  }

  function setSection(section) {
    const value = SECTION_COPY[section] ? section : "all";
    if (value !== state.section) window.FileViews?.reset("ledger");
    state.section = value;
    state.page = 1;
    state.chartFilter = null;
    resetPeriodDefaults(value);
    state.selectedTypeChartTypes = new Set();
    state.selectedTypes = new Set();
    state.selectedDepartmentTypes = new Set();
    state.selectedChartDepartments = new Set();
    state.selectedDepartments = new Set();
    renderSubnav();
    renderSectionHeader();
    syncFilters();
    renderMetrics();
    applyFilters();
  }

  function tableSchema(section = state.section) {
    const schema = {
      level: section === "all" ? "级别 / 类别" : "级别",
      owner: "责任人",
      auxiliary: "批准人",
      date: section === "all" ? "生效日期" : "生效 / 发布日期",
    };
    if (section === "enterprise-standard") schema.date = "发布 / 生效日期";
    if (section === "sop") schema.date = "发布 / 更新日期";
    if (section === "external-document") Object.assign(schema, { level: "类别", date: "收集 / 受控日期" });
    if (section === "obsolete-document") schema.date = "作废日期";
    if (section === "audit-plan") Object.assign(schema, { level: "记录类别", owner: "负责人", date: "计划结束日期" });
    if (section === "training-plan") Object.assign(schema, { level: "记录类别", owner: "负责人", date: "计划结束日期" });
    if (section === "distribution-recovery") Object.assign(schema, { level: "记录类别", owner: "经办人", date: "业务日期" });
    if (section === "compliance-evaluation") Object.assign(schema, { level: "记录类别", date: "法规生效日期" });
    return schema;
  }

  function renderTableHeader() {
    const header = document.querySelector(".ledger-table-head");
    if (!header) return;
    const schema = tableSchema();
    const enterpriseModelHeader = state.section === "enterprise-standard" ? "<span>内部型号</span>" : "";
    header.classList.toggle("ledger-enterprise-table", state.section === "enterprise-standard");
    header.innerHTML = `<span>名称</span><span>编号</span><span>${escapeHtml(schema.level)}</span>${enterpriseModelHeader}<span>一级部门</span><span>二级部门</span><span class="ledger-col-version">版本</span><span>${escapeHtml(schema.owner)}</span><span>${escapeHtml(schema.auxiliary)}</span><span>${escapeHtml(schema.date)}</span><span>状态</span>`;
  }

  function rowAuxiliary(item) {
    return detailValue(item, "批准人");
  }

  function controlledFileUrl(id) {
    return `/api/admin/ledgers/${encodeURIComponent(id)}/controlled-file`;
  }

  function currentControlledFile(item) {
    if (item?.control?.state !== "controlled" || !item.control.currentFileId) return null;
    const files = Array.isArray(item?.control?.files) ? item.control.files : [];
    return files.find((file) => file.fileId === item?.control?.currentFileId)
      || null;
  }

  function formatControlledFileSize(value) {
    const bytes = Math.max(0, Number(value || 0));
    if (!bytes) return "-";
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  }

  function formatControlledFileTime(value) {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime())
      ? date.toLocaleString("zh-CN", { hour12: false })
      : "-";
  }

  function renderTile(item) {
    const selected = state.selectedId === item.id;
    const title = window.FileViews.title(item.title);
    const reference = item.number || "";
    return `<button type="button" class="file-view-tile" aria-expanded="${selected}" aria-controls="adminLedgerInspector"
      data-ledger-kind="${escapeHtml(item.ledgerType)}" data-ledger-id="${escapeHtml(item.id)}" title="${escapeHtml(title)}">
      ${window.FileViews.glyph}
      <span class="file-view-name">${escapeHtml(title)}</span>
      ${reference ? `<span class="file-view-meta">${escapeHtml(reference)}</span>` : ""}
    </button>`;
  }

  function renderRow(item) {
    const event = primaryEvent(item);
    const level = state.section === "level3" && item.ledgerType === "sop"
      ? "三级文件"
      : item.ledgerType === "external-document"
      ? detailValue(item, "来源") || item.ledgerLabel
      : detailValue(item, "文件级别") || item.ledgerLabel;
    const auxiliary = rowAuxiliary(item);
    const departmentLevel1 = viewDepartmentLevel1(item);
    const departmentLevel2 = viewDepartmentLevel2(item);
    const internalModel = state.section === "enterprise-standard" ? detailValue(item, "内部型号") : "";
    const enterpriseModelCell = state.section === "enterprise-standard"
      ? `<div class="ledger-cell ledger-col-internal-model" role="cell" title="${escapeHtml(internalModel || "未登记")}">${escapeHtml(cleanText(internalModel || "未登记"))}</div>`
      : "";
    const controlledFile = currentControlledFile(item);
    const title = window.FileViews?.title(item.title) || item.title;
    const titleMarkup = controlledFile
      ? `<a class="ledger-controlled-link" data-ledger-controlled-view href="${controlledFileUrl(item.id)}" target="_blank" rel="noopener" aria-label="查看 ${escapeHtml(title)} 的受控文件">${escapeHtml(title)}</a>`
      : escapeHtml(title);
    return `
      <div class="ledger-row${state.section === "enterprise-standard" ? " ledger-enterprise-row" : ""}" role="button" tabindex="0" aria-controls="adminLedgerInspector" aria-expanded="${state.selectedId === item.id}" data-ledger-id="${escapeHtml(item.id)}" data-ledger-open="${escapeHtml(item.id)}" aria-label="查看 ${escapeHtml(title)}">
        <div class="ledger-cell ledger-col-title" role="cell" title="${escapeHtml(title)}"><span class="ledger-title-icon" aria-hidden="true"><svg class="portal-icon"><use href="#icon-file"/></svg></span><span class="ledger-title-text">${titleMarkup}</span></div>
        <div class="ledger-cell ledger-col-number" role="cell" title="${escapeHtml(item.number)}">${escapeHtml(item.number || "-")}</div>
        <div class="ledger-cell ledger-col-type" role="cell" title="${escapeHtml(level)}">${escapeHtml(cleanText(level))}</div>
        ${enterpriseModelCell}
        <div class="ledger-cell ledger-col-department-level1" role="cell" title="${escapeHtml(departmentLevel1)}">${escapeHtml(cleanText(departmentLevel1))}</div>
        <div class="ledger-cell ledger-col-department-level2" role="cell" title="${escapeHtml(departmentLevel2)}">${escapeHtml(cleanText(departmentLevel2))}</div>
        <div class="ledger-cell ledger-col-version" role="cell">${escapeHtml(cleanText(item.version))}</div>
        <div class="ledger-cell ledger-col-owner" role="cell" title="${escapeHtml(item.owner)}">${escapeHtml(cleanText(item.owner))}</div>
        <div class="ledger-cell ledger-col-approval" role="cell" title="${escapeHtml(auxiliary)}">${escapeHtml(cleanText(auxiliary))}</div>
        <div class="ledger-cell ledger-col-date" role="cell" title="${escapeHtml(event ? `${event.label}：${event.value}` : "待补数据")}">${escapeHtml(event?.value || "-")}</div>
        <div class="ledger-cell ledger-col-status" role="cell"><span class="ledger-tag ${tagTone(item.status)}">${escapeHtml(cleanText(ledgerStatusLabel(item.status)))}</span></div>
      </div>`;
  }

  function renderInspector(item) {
    const panel = byId("adminLedgerInspector");
    panel.hidden = !item;
    state.selectedId = item?.id || "";
    if (!item) return;
    byId("adminLedgerInspectorTitle").textContent = window.FileViews?.title(item.title) || item.title;
    const status = byId("adminLedgerInspectorStatus");
    status.textContent = ledgerStatusLabel(item.status);
    status.hidden = !item.status;
    status.className = `ledger-tag ${tagTone(item.status)}`;
    const reference = byId("adminLedgerInspectorReference");
    reference.innerHTML = [["编号", item.number], ["版本", item.version]].filter(([, value]) => value)
      .map(([label, value]) => `<span><span class="ledger-visually-hidden">${label} </span>${escapeHtml(value)}</span>`).join("");
    reference.hidden = !reference.children.length;
    const schema = tableSchema();
    const fields = [
      ["级别 / 类别", item.ledgerLabel], ["一级部门", viewDepartmentLevel1(item)],
      ["二级部门", viewDepartmentLevel2(item)], [schema.owner, item.owner], [schema.auxiliary, rowAuxiliary(item)],
    ];
    if (item.ledgerType === "enterprise-standard") fields.push(["内部型号", detailValue(item, "内部型号")]);
    const file = currentControlledFile(item);
    byId("adminLedgerInspectorFields").innerHTML = fields.map(([label, value]) =>
      `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(cleanText(value, "—"))}</dd></div>`
    ).join("") + (file ? `<div><dt>受控文件</dt><dd><a href="${controlledFileUrl(item.id)}" target="_blank" rel="noopener">${escapeHtml(file.name)}</a></dd></div>` : "");

    const dates = LIFECYCLE_DATE_FIELDS.filter(([, key]) => parseLedgerDate(item[key]))
      .map(([label, key]) => ({ label: label.replace(/日期$/, ""), value: formatLedgerDate(item[key]) }));
    const event = primaryEvent(item);
    if (event && !dates.some(({ label, value }) => label === event.label && value === event.value)) {
      dates.push({ label: event.label, value: event.value });
    }
    dates.sort((a, b) => parseLedgerDate(a.value) - parseLedgerDate(b.value));
    const milestones = byId("adminLedgerMilestones");
    milestones.hidden = !dates.length;
    milestones.querySelector("ol").innerHTML = dates.map(({ label, value }) =>
      `<li><span>${escapeHtml(label)}</span><time>${escapeHtml(value)}</time></li>`
    ).join("");
  }

  function inspectRow(row) {
    const item = state.filtered.find((entry) => entry.id === row.dataset.ledgerId);
    if (!item) return;
    byId("adminLedgerList").querySelector('[aria-expanded="true"]')?.setAttribute("aria-expanded", "false");
    row.setAttribute("aria-expanded", "true");
    renderInspector(item);
    byId("adminLedgerInspectorTitle").focus({ preventScroll: true });
  }

  function renderList() {
    const list = byId("adminLedgerList");
    const empty = byId("adminLedgerEmpty");
    const count = byId("adminLedgerResultCount");
    const pageLabel = byId("adminLedgerPageLabel");
    const prev = byId("adminLedgerPrevPage");
    const next = byId("adminLedgerNextPage");
    if (!list || !empty) return;
    const totalPages = Math.max(1, Math.ceil(state.filtered.length / PAGE_SIZE));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * PAGE_SIZE;
    const visibleItems = state.filtered.slice(start, start + PAGE_SIZE);
    renderInspector(visibleItems.find((item) => item.id === state.selectedId));
    const grid = window.FileViews?.read("ledger") === "grid";
    const table = list.closest(".ledger-table-inner");
    table.classList.toggle("ledger-icon-view", grid);
    table.querySelector(".ledger-table-head").hidden = grid;
    list.classList.toggle("file-view-grid", grid);
    list.dataset.fileLayout = grid ? "grid" : "list";
    if (grid) window.FileViews.applyGridColumns(list, "ledger", byId("adminLedgerViewMode").dataset.account);
    list.innerHTML = visibleItems.map(grid ? renderTile : renderRow).join("");
    list.hidden = !visibleItems.length;
    empty.hidden = !!visibleItems.length;
    empty.textContent = state.loaded ? "当前筛选条件下暂无记录" : "正在读取台账数据…";
    if (count) count.textContent = `${state.filtered.length} 条记录`;
    if (pageLabel) {
      pageLabel.textContent = `第 ${state.page} / ${totalPages} 页`;
      pageLabel.parentElement.hidden = totalPages <= 1;
    }
    const { search, status } = currentFilterValues();
    const hasChartSelection = [state.selectedTypeChartTypes, state.selectedTypes, state.selectedDepartmentTypes,
      state.selectedChartDepartments, state.selectedDepartments].some((selection) => selection.size);
    byId("adminLedgerResetBtn").hidden = !(search || status !== "all" || state.chartFilter || state.timeFilterActive || hasChartSelection || state.periodOffset);
    if (prev) prev.disabled = state.page <= 1;
    if (next) next.disabled = state.page >= totalPages;
  }

  function renderCatalogMeta() {
    const source = byId("adminLedgerSource");
    const updated = byId("adminLedgerUpdatedAt");
    if (source) source.textContent = state.catalog?.sourceWorkbook || "尚未导入数据";
    if (updated) {
      const dateValue = state.catalog?.updatedAt || state.catalog?.generatedAt;
      const date = dateValue ? new Date(dateValue) : null;
      const operator = state.catalog?.updatedBy ? ` · ${state.catalog.updatedBy}` : "";
      updated.textContent = date && !Number.isNaN(date.getTime())
        ? `更新于 ${date.toLocaleString("zh-CN", { hour12: false })}${operator}`
        : "";
      updated.hidden = !updated.textContent;
    }
  }

  function formField(label, name, value, options = {}) {
    const input = Array.isArray(options.options)
      ? `<select name="${name}"${options.readonly ? " disabled" : ""}>${options.options.map((entry) => `<option value="${escapeHtml(entry.value)}"${entry.value === value ? " selected" : ""}>${escapeHtml(entry.label)}</option>`).join("")}</select>`
      : options.textarea
      ? `<textarea name="${name}" maxlength="${options.maxlength || 2000}">${escapeHtml(value)}</textarea>`
      : `<input name="${name}" type="${options.type || "text"}" value="${escapeHtml(value)}" maxlength="${options.maxlength || 300}" ${options.list ? `list="${escapeHtml(options.list)}"` : ""} ${options.readonly ? "readonly" : ""}>`;
    return `<label class="ledger-form-field ${options.wide ? "wide" : ""}"><span>${escapeHtml(label)}</span>${input}</label>`;
  }

  function departmentDatalistMarkup() {
    const frameworkNodes = Array.isArray(state.catalog?.departmentFramework?.nodes)
      ? state.catalog.departmentFramework.nodes
      : [];
    const level1Values = new Set(frameworkNodes.filter((node) => !node.parentName).map((node) => node.name));
    const level2Values = new Set(frameworkNodes.filter((node) => node.parentName).map((node) => node.name));
    state.items.forEach((item) => {
      if (item.departmentLevel1) level1Values.add(item.departmentLevel1);
      if (item.departmentLevel2) level2Values.add(item.departmentLevel2);
    });
    const options = (values) => [...values]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "zh-CN"))
      .map((value) => `<option value="${escapeHtml(value)}"></option>`)
      .join("");
    return `<datalist id="adminLedgerLevel1Options">${options(level1Values)}</datalist><datalist id="adminLedgerLevel2Options">${options(level2Values)}</datalist>`;
  }

  function lifecycleFields(item) {
    if (!FILE_TYPES.has(item.ledgerType)) return "";
    return `<section><h4>生命周期事件日期</h4><div class="ledger-form-grid">${LIFECYCLE_DATE_FIELDS
      .map(([label, name]) => formField(label, name, formatLedgerDate(item[name]), { type: "date" }))
      .join("")}</div></section>`;
  }

  function controlledFileHistoryMarkup(files) {
    return files.length
      ? files.map((file) => `<div class="ledger-controlled-history-item"><strong>V${file.version}</strong>${file.url
        ? `<a href="${escapeHtml(file.url)}" target="_blank" rel="noopener" title="查看 ${escapeHtml(file.name)}">${escapeHtml(file.name)}</a>`
        : `<span title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</span>`}<time>${escapeHtml(formatControlledFileTime(file.uploadedAt))}</time></div>`).join("")
      : '<p class="ledger-form-empty">暂无历史版本</p>';
  }

  async function refreshControlledFileHistory(id) {
    try {
      const response = await fetch(`/api/admin/ledgers/${encodeURIComponent(id)}/history`, {
        credentials: "include",
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || state.activeId !== id) return;
      const control = normalizeControl(data.binding?.control || data.item?.control);
      const files = control.files.slice().sort((a, b) => b.version - a.version || String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
      const mount = byId("adminLedgerControlledHistory");
      const count = byId("adminLedgerControlledHistoryCount");
      if (mount) mount.innerHTML = controlledFileHistoryMarkup(files);
      if (count) count.textContent = String(files.length);
    } catch (_) {
      // Catalog data remains visible when the optional audit refresh is unavailable.
    }
  }

  function controlledFileSection(item, { creating = false } = {}) {
    if (!FILE_TYPES.has(item.ledgerType)) return "";
    const current = currentControlledFile(item);
    const files = (Array.isArray(item.control?.files) ? item.control.files : [])
      .slice()
      .sort((a, b) => b.version - a.version || String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
    const needsReapproval = item.control?.state === "approval_invalid";
    const isControlled = !!current;
    const currentMeta = current
      ? `V${current.version} · ${formatControlledFileSize(current.size)} · ${formatControlledFileTime(current.uploadedAt)}`
      : needsReapproval
        ? "来源审批状态或版本已变化，历史版本仅供审计"
        : "PDF 受控版尚未上传";
    const currentAction = current
      ? `<a class="ledger-controlled-view" id="adminLedgerControlledViewLink" data-ledger-controlled-view href="${controlledFileUrl(item.id)}" target="_blank" rel="noopener">查看</a>`
      : "";
    const uploadAction = creating
      ? '<span class="ledger-controlled-upload is-disabled" aria-disabled="true">保存后上传</span>'
      : needsReapproval
        ? '<span class="ledger-controlled-upload is-disabled" aria-disabled="true">待重新确认</span>'
      : `<label class="ledger-controlled-upload" id="adminLedgerControlledUploadLabel"><span>${current ? "换版 PDF" : "上传 PDF"}</span><input id="adminLedgerControlledFileInput" data-ledger-controlled-input data-ledger-id="${escapeHtml(item.id)}" type="file" accept="application/pdf,.pdf"></label>`;
    const historyMarkup = controlledFileHistoryMarkup(files);
    return `<section class="ledger-controlled-section" id="adminLedgerControlledSection">
      <h4><span>受控文件</span><span class="ledger-controlled-state${isControlled ? " is-controlled" : ""}" id="adminLedgerControlledStatus">${isControlled ? "已受控" : needsReapproval ? "待重新确认" : "待上传受控版"}</span></h4>
      <div class="ledger-controlled-body">
        <div class="ledger-controlled-current" id="adminLedgerControlledCurrent">
          <span class="ledger-controlled-filemark" aria-hidden="true">PDF</span>
          <span class="ledger-controlled-copy"><strong>${escapeHtml(current?.name || (needsReapproval ? "受控状态已失效" : "待上传受控版"))}</strong><span>${escapeHtml(currentMeta)}</span></span>
          ${currentAction}
        </div>
        <div class="ledger-controlled-upload-row">${uploadAction}<span class="ledger-controlled-message" id="adminLedgerControlledMessage" aria-live="polite">${creating ? "保存记录后即可上传" : "仅支持 PDF"}</span></div>
        <div class="ledger-controlled-history"><div class="ledger-controlled-history-head"><span>版本历史</span><span id="adminLedgerControlledHistoryCount">${files.length}</span></div><div class="ledger-controlled-history-list" id="adminLedgerControlledHistory">${historyMarkup}</div></div>
      </div>
    </section>`;
  }

  function closeDetail({ force = false } = {}) {
    const overlay = byId("adminLedgerDetailOverlay");
    if (state.uploadingControlledFile && !force) {
      setControlledFileMessage("文件上传中，请稍候");
      return;
    }
    if (state.dirty && !force && !window.confirm("当前修改尚未保存，确定关闭吗？")) return;
    state.activeId = "";
    state.creating = false;
    state.createDraft = null;
    state.dirty = false;
    state.conflicted = false;
    if (!overlay) return;
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    state.returnFocus?.focus?.();
    state.returnFocus = null;
  }

  function openItemForm(item, trigger = null, { creating = false } = {}) {
    const overlay = byId("adminLedgerDetailOverlay");
    const title = byId("adminLedgerDetailTitle");
    const body = byId("adminLedgerDetailBody");
    if (!item || !overlay || !title || !body) return;
    state.activeId = creating ? "__new__" : item.id;
    state.creating = creating;
    state.createDraft = creating ? item : null;
    state.dirty = false;
    state.conflicted = false;
    state.returnFocus = trigger || document.activeElement;
    title.textContent = creating ? "新增文件" : item.title;
    const typeOptions = SECTION_ORDER.slice(1).map((type) => ({ value: type, label: SECTION_COPY[type]?.[0] || type }));
    body.innerHTML = `
      <form class="ledger-detail-form" id="adminLedgerDetailForm" autocomplete="off">
        <section><h4>基本信息</h4><div class="ledger-form-grid">
          ${formField("文件 / 记录名称", "title", item.title, { wide: true })}
          ${formField("文件编号", "number", item.number)}
          ${creating
            ? formField("台账分类", "ledgerType", item.ledgerType, { options: typeOptions })
            : formField("台账分类", "ledgerLabel", item.ledgerLabel, { readonly: true })}
          ${formField("历史归属部门", "department", item.department)}
          ${formField("一级部门", "departmentLevel1", item.departmentLevel1, { list: "adminLedgerLevel1Options" })}
          ${formField("二级部门", "departmentLevel2", item.departmentLevel2, { list: "adminLedgerLevel2Options" })}
          ${formField("版本", "version", item.version)}
          ${formField("责任人", "owner", item.owner)}
          ${formField("历史生效 / 发布日期", "effectiveDate", item.effectiveDate)}
          ${formField("状态", "status", ledgerStatusLabel(item.status), { readonly: isApprovedDocumentImport(item) })}
        </div>${departmentDatalistMarkup()}</section>
        ${controlledFileSection(item, { creating })}
        ${lifecycleFields(item)}
        <section><h4>分类专属与历史来源字段</h4><div class="ledger-form-grid">${formField("历史风险 / 备注", "risk", item.risk, { wide: true, textarea: true, maxlength: 2000 })}</div><div class="ledger-detail-fields">${item.details.length
          ? item.details.map((entry, index) => `<label class="ledger-detail-value"><span>${escapeHtml(entry.label)}</span><textarea data-ledger-detail-index="${index}" data-ledger-detail-label="${escapeHtml(entry.label)}" maxlength="2000">${escapeHtml(entry.value)}</textarea></label>`).join("")
          : '<p class="ledger-form-empty">当前记录没有扩展字段</p>'}</div></section>
        ${creating ? "" : `<section><h4>来源与审计</h4><div class="ledger-audit-grid"><div><span>来源工作表</span><strong>${escapeHtml(cleanText(item.sourceSheet))}</strong></div><div><span>原始行号</span><strong>${escapeHtml(cleanText(item.sourceRow))}</strong></div><div><span>记录版本</span><strong>${item.recordRevision || 0}</strong></div><div><span>最近维护</span><strong>${escapeHtml(item.updatedAt ? `${new Date(item.updatedAt).toLocaleString("zh-CN", { hour12: false })} · ${item.updatedBy || "-"}` : "尚无人工维护")}</strong></div></div></section>`}
      </form>`;
    if (byId("adminLedgerSaveMessage")) byId("adminLedgerSaveMessage").textContent = creating ? "新增记录将独立保存，不修改原始导入数据" : "原始导入快照不会被覆盖";
    if (byId("adminLedgerSaveBtn")) byId("adminLedgerSaveBtn").textContent = creating ? "新增文件" : "保存变更";
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    body.querySelector("input:not([readonly]), textarea")?.focus();
    if (!creating && FILE_TYPES.has(item.ledgerType)) void refreshControlledFileHistory(item.id);
  }

  function openDetail(id, trigger = null) {
    openItemForm(state.items.find((entry) => entry.id === id), trigger);
  }

  async function openItem(id, trigger = null) {
    for (let attempt = 0; state.loading && attempt < 100; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    if (!state.loaded) await ensureLoaded();
    let item = state.items.find((entry) => entry.id === String(id));
    if (!item && !state.loading) {
      await ensureLoaded({ force: true });
      item = state.items.find((entry) => entry.id === String(id));
    }
    if (!item) return false;
    openItemForm(item, trigger);
    return true;
  }

  function openCreate(trigger = null) {
    const ledgerType = SECTION_ORDER.slice(1).includes(state.section) ? state.section : "level2";
    const draft = normalizeItem({
      id: "__new__",
      ledgerType,
      ledgerLabel: SECTION_COPY[ledgerType]?.[0] || ledgerType,
      group: ledgerType === "compliance-evaluation" ? "support" : "files",
      title: "",
      status: "登记",
      sourceSheet: "人工新增",
      details: [],
    }, 0);
    draft.title = "";
    openItemForm(draft, trigger, { creating: true });
  }

  function collectFormItem() {
    const form = byId("adminLedgerDetailForm");
    const current = state.creating ? state.createDraft : state.items.find((item) => item.id === state.activeId);
    if (!form || !current) return null;
    const data = new FormData(form);
    const payload = {
      ledgerType: state.creating ? String(data.get("ledgerType") || current.ledgerType).trim() : current.ledgerType,
      title: String(data.get("title") || "").trim(),
      number: String(data.get("number") || "").trim(),
      department: String(data.get("department") || "").trim(),
      departmentLevel1: String(data.get("departmentLevel1") || "").trim(),
      departmentLevel2: String(data.get("departmentLevel2") || "").trim(),
      version: String(data.get("version") || "").trim(),
      owner: String(data.get("owner") || "").trim(),
      effectiveDate: String(data.get("effectiveDate") || "").trim(),
      createdAt: FILE_TYPES.has(current.ledgerType) ? String(data.get("createdAt") || "").trim() : current.createdAt,
      approvedAt: FILE_TYPES.has(current.ledgerType) ? String(data.get("approvedAt") || "").trim() : current.approvedAt,
      publishedAt: FILE_TYPES.has(current.ledgerType) ? String(data.get("publishedAt") || "").trim() : current.publishedAt,
      effectiveAt: FILE_TYPES.has(current.ledgerType) ? String(data.get("effectiveAt") || "").trim() : current.effectiveAt,
      revisedAt: FILE_TYPES.has(current.ledgerType) ? String(data.get("revisedAt") || "").trim() : current.revisedAt,
      obsoleteAt: FILE_TYPES.has(current.ledgerType) ? String(data.get("obsoleteAt") || "").trim() : current.obsoleteAt,
      status: String(data.get("status") || "").trim(),
      risk: String(data.get("risk") || "").trim(),
      details: Array.from(form.querySelectorAll("[data-ledger-detail-label]")).map((control) => ({
        label: control.dataset.ledgerDetailLabel || "",
        value: String(control.value || "").trim(),
      })),
    };
    if (payload.status === ledgerStatusLabel(current.status)) payload.status = current.status;
    if (isApprovedDocumentImport(current)) delete payload.status;
    return payload;
  }

  async function saveActiveItem() {
    if (state.saving || state.uploadingControlledFile || !state.activeId) return;
    const item = collectFormItem();
    const message = byId("adminLedgerSaveMessage");
    const saveButton = byId("adminLedgerSaveBtn");
    if (!item?.title) {
      if (message) message.textContent = "文件或记录名称不能为空";
      byId("adminLedgerDetailForm")?.querySelector('[name="title"]')?.focus();
      return;
    }
    state.saving = true;
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = "保存中…"; }
    if (message) message.textContent = "正在保存维护内容…";
    try {
      const endpoint = state.creating ? "/api/admin/ledgers" : `/api/admin/ledgers/${encodeURIComponent(state.activeId)}`;
      const response = await fetch(endpoint, {
        method: state.creating ? "POST" : "PATCH",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseRevision: Number(state.catalog?.revision || 0),
          ...(state.creating ? {} : {
            baseRecordRevision: Number(state.items.find((entry) => entry.id === state.activeId)?.recordRevision || 0),
            sourceFingerprint: state.items.find((entry) => entry.id === state.activeId)?.sourceFingerprint || "",
          }),
          item,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409) {
          await ensureLoaded({ force: true });
          state.conflicted = true;
          state.dirty = false;
          byId("adminLedgerDetailForm")?.querySelectorAll("input,select,textarea").forEach((control) => { control.disabled = true; });
          throw new Error(`${data.error || "台账已更新"}；当前表单已锁定，请取消后重新打开`);
        }
        throw new Error(data.error || "台账记录保存失败");
      }
      const normalized = normalizeItem(data.item, 0);
      const index = state.items.findIndex((entry) => entry.id === normalized.id);
      if (index >= 0) state.items[index] = normalized;
      else state.items.push(normalized);
      state.catalog.revision = Number(data.revision || state.catalog.revision || 0);
      state.catalog.updatedAt = data.updatedAt || state.catalog.updatedAt;
      state.catalog.updatedBy = data.updatedBy || state.catalog.updatedBy;
      if (Array.isArray(data.sheets)) state.catalog.sheets = data.sheets;
      state.dirty = false;
      renderCatalogMeta();
      renderSubnav();
      renderSectionHeader();
      syncFilters();
      renderMetrics();
      applyFilters({ resetPage: false });
      closeDetail({ force: true });
    } catch (error) {
      if (message) message.textContent = error.message || "台账记录保存失败";
    } finally {
      state.saving = false;
      if (saveButton) {
        saveButton.disabled = state.conflicted;
        saveButton.textContent = state.conflicted ? "请重新打开" : (state.creating ? "新增文件" : "保存变更");
      }
    }
  }

  function setControlledFileMessage(message, { error = false } = {}) {
    const element = byId("adminLedgerControlledMessage");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("is-error", error);
  }

  async function uploadControlledFile(input) {
    const file = input?.files?.[0];
    const id = String(input?.dataset?.ledgerId || state.activeId || "").trim();
    if (!file || !id || id === "__new__" || state.uploadingControlledFile || state.saving) return;
    if (state.dirty) {
      setControlledFileMessage("请先保存当前表单变更", { error: true });
      input.value = "";
      return;
    }
    if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) {
      setControlledFileMessage("请选择 PDF 文件", { error: true });
      input.value = "";
      return;
    }
    const item = state.items.find((entry) => entry.id === id);
    if (!item) {
      setControlledFileMessage("台账记录不存在，请刷新后重试", { error: true });
      input.value = "";
      return;
    }

    const uploadLabel = byId("adminLedgerControlledUploadLabel");
    const saveButton = byId("adminLedgerSaveBtn");
    const returnFocus = state.returnFocus;
    state.uploadingControlledFile = true;
    input.disabled = true;
    uploadLabel?.classList.add("is-busy");
    if (saveButton) saveButton.disabled = true;
    setControlledFileMessage("正在上传…");
    try {
      const response = await fetch(`/api/admin/ledgers/${encodeURIComponent(id)}/controlled-files`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: {
          "Content-Type": "application/pdf",
          "X-File-Name": encodeURIComponent(file.name),
          "X-Base-Revision": String(Number(state.catalog?.revision || 0)),
          "X-Base-Record-Revision": String(Number(item.recordRevision || 0)),
        },
        body: file,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409) await ensureLoaded({ force: true });
        throw new Error(data.error || "受控文件上传失败");
      }
      await ensureLoaded({ force: true });
      const updated = state.items.find((entry) => entry.id === id);
      if (updated) {
        openItemForm(updated, returnFocus);
        setControlledFileMessage("受控文件已更新");
      }
    } catch (error) {
      setControlledFileMessage(error.message || "受控文件上传失败", { error: true });
    } finally {
      state.uploadingControlledFile = false;
      if (input.isConnected) {
        input.disabled = false;
        input.value = "";
      }
      uploadLabel?.classList.remove("is-busy");
      if (saveButton) saveButton.disabled = state.conflicted;
    }
  }

  function renderError(message) {
    const empty = byId("adminLedgerEmpty");
    const list = byId("adminLedgerList");
    if (list) list.hidden = true;
    if (empty) { empty.hidden = false; empty.textContent = message || "台账数据加载失败"; }
  }

  async function ensureLoaded({ force = false, username } = {}) {
    const mode = byId("adminLedgerViewMode");
    if (window.FileViews && username && mode.dataset.account !== username) {
      mode.dataset.account = username;
      mode.innerHTML = window.FileViews.columnControl("ledger", username) + window.FileViews.control("ledger", "台账文件视图");
      window.FileViews.bind(mode, "ledger", renderList);
    }
    if (state.loading || (state.loaded && !force)) return;
    state.loading = true;
    renderError("正在读取台账数据…");
    try {
      const response = await fetch("/api/admin/ledgers", { credentials: "include", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "台账数据加载失败");
      state.catalog = data && typeof data === "object" ? data : {};
      state.items = Array.isArray(data.items) ? data.items.map(normalizeItem) : [];
      state.loaded = true;
      renderCatalogMeta();
      setSection(state.section);
    } catch (error) {
      state.loaded = false;
      state.items = [];
      state.filtered = [];
      renderMetrics();
      renderAnalytics();
      renderError(error.message || "台账数据加载失败");
    } finally {
      state.loading = false;
    }
  }

  function resetFilters() {
    if (byId("adminLedgerSearch")) byId("adminLedgerSearch").value = "";
    if (byId("adminLedgerStatusFilter")) byId("adminLedgerStatusFilter").value = "all";
    state.chartFilter = null;
    resetPeriodDefaults(state.section);
    state.selectedTypeChartTypes = new Set();
    state.selectedTypes = new Set();
    state.selectedDepartmentTypes = new Set();
    state.selectedChartDepartments = new Set();
    state.selectedDepartments = new Set();
    applyFilters();
  }

  function syncAnalyticsToggleAria(expanded) {
    const value = String(!!expanded);
    const action = expanded ? "收起数据分析" : "展开数据分析";
    const metricToggle = byId("adminLedgerMetricAnalysisToggle");
    if (!metricToggle) return;
    metricToggle.setAttribute("aria-controls", "adminLedgerAnalysisShell");
    metricToggle.setAttribute("aria-expanded", value);
    metricToggle.setAttribute("aria-label", action);
    metricToggle.setAttribute("title", action);
  }

  function syncAnalyticsShell(expanded) {
    const analysisShell = byId("adminLedgerAnalysisShell");
    if (!analysisShell) return;
    analysisShell.hidden = !expanded;
  }

  function clear() {
    state.loaded = false;
    state.loading = false;
    state.catalog = null;
    state.items = [];
    state.filtered = [];
    state.section = "all";
    resetPeriodDefaults("all");
    state.analyticsExpanded = false;
    state.page = 1;
    state.chartFilter = null;
    state.chartDrilldowns = new Map();
    state.selectedTypeChartTypes = new Set();
    state.selectedTypes = new Set();
    state.selectedDepartmentTypes = new Set();
    state.selectedChartDepartments = new Set();
    state.selectedDepartments = new Set();
    syncAnalyticsShell(false);
    syncAnalyticsToggleAria(false);
    closeDetail({ force: true });
    renderCatalogMeta();
    renderSubnav();
    renderSectionHeader();
    renderMetrics();
    renderAnalytics();
    renderDrilldownChip();
    renderList();
  }

  function bind() {
    if (document.documentElement.dataset.adminLedgerBound === "2") return;
    document.documentElement.dataset.adminLedgerBound = "2";
    const tools = byId("adminLedgerTools");
    const summary = tools.querySelector("summary");
    document.addEventListener("click", (event) => {
      if (!tools.open) return;
      if (!tools.contains(event.target) || event.target.closest("button")) tools.open = false;
    });
    tools.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !tools.open) return;
      tools.open = false;
      summary.focus();
    });
    byId("adminLedgerInspectorClose").addEventListener("click", () => {
      const row = byId("adminLedgerList").querySelector('[aria-expanded="true"]');
      renderInspector(null);
      row?.setAttribute("aria-expanded", "false");
      row?.focus();
    });
    byId("adminLedgerInspectorEdit").addEventListener("click", (event) => openDetail(state.selectedId, event.currentTarget));
    ["adminLedgerSearch", "adminLedgerStatusFilter"].forEach((id) => {
      const control = byId(id);
      if (control) control.addEventListener(id === "adminLedgerSearch" ? "input" : "change", () => {
        state.chartFilter = null;
        applyFilters();
      });
    });
    byId("adminLedgerResetBtn")?.addEventListener("click", resetFilters);
    byId("adminLedgerCreateBtn")?.addEventListener("click", (event) => openCreate(summary));
    document.addEventListener("click", (event) => {
      ["adminLedgerAdvancedFilterMenu", "adminLedgerDepartmentFilterMenu"].forEach((id) => {
        const menu = byId(id);
        if (menu?.open && !event.target.closest?.(`#${id}`)) menu.open = false;
      });
      const departmentChartPanel = event.target.closest?.("#adminLedgerDepartmentFilterPanel");
      if (departmentChartPanel) {
        const allInput = departmentChartPanel.querySelector('input[name="ledger-chart-department-all"]');
        const itemInputs = [...departmentChartPanel.querySelectorAll('input[name="ledger-chart-department"]')];
        if (event.target === allInput) {
          if (allInput.checked) itemInputs.forEach((input) => { input.checked = false; });
          else if (!itemInputs.some((input) => input.checked)) allInput.checked = true;
          return;
        }
        if (itemInputs.includes(event.target)) {
          allInput.checked = !itemInputs.some((input) => input.checked);
          return;
        }
        if (event.target.closest("[data-ledger-chart-department-reset]")) {
          state.selectedChartDepartments = new Set();
          state.chartFilter = null;
          applyFilters();
          return;
        }
        if (event.target.closest("[data-ledger-chart-department-apply]")) {
          state.selectedChartDepartments = allInput?.checked
            ? new Set()
            : new Set(itemInputs.filter((input) => input.checked).map((input) => input.value));
          state.chartFilter = null;
          applyFilters();
          const menu = byId("adminLedgerDepartmentFilterMenu");
          if (menu) menu.open = false;
          return;
        }
      }
      const panel = event.target.closest?.("#adminLedgerAdvancedFilterPanel");
      if (!panel) return;
      const selectedDepartments = () => new Set([...panel.querySelectorAll('input[name="ledger-filter-department"]:checked')].map((input) => input.value));
      const allDepartmentInput = panel.querySelector('input[name="ledger-filter-department-all"]');
      const departmentInputs = [...panel.querySelectorAll('input[name="ledger-filter-department"]')];
      if (event.target === allDepartmentInput) {
        if (allDepartmentInput.checked) departmentInputs.forEach((input) => { input.checked = false; });
        else if (!departmentInputs.some((input) => input.checked)) allDepartmentInput.checked = true;
        return;
      }
      if (departmentInputs.includes(event.target)) {
        allDepartmentInput.checked = !departmentInputs.some((input) => input.checked);
        return;
      }
      const shortcut = event.target.closest("[data-ledger-filter-granularity]");
      if (shortcut) {
        panel.querySelectorAll("[data-ledger-filter-granularity]").forEach((button) => {
          const active = button === shortcut;
          button.classList.toggle("active", active);
          button.setAttribute("aria-pressed", String(active));
        });
        return;
      }
      const clearSelection = event.target.closest("[data-ledger-filter-clear]");
      if (clearSelection?.dataset.ledgerFilterClear === "department") {
        panel.querySelectorAll('input[name="ledger-filter-department"]:checked').forEach((input) => { input.checked = false; });
        return;
      }
      if (event.target.closest("[data-ledger-filter-reset]")) {
        state.selectedDepartments = new Set();
        resetPeriodDefaults(state.section);
        state.chartFilter = null;
        applyFilters();
        return;
      }
      if (event.target.closest("[data-ledger-filter-apply]")) {
        const startInput = byId("adminLedgerFilterStartDate");
        const endInput = byId("adminLedgerFilterEndDate");
        if (!startInput?.value || !endInput?.value || startInput.value > endInput.value) {
          (startInput?.value ? endInput : startInput)?.focus();
          return;
        }
        state.selectedDepartments = selectedDepartments();
        state.granularity = panel.querySelector("[data-ledger-filter-granularity].active")?.dataset.ledgerFilterGranularity || state.granularity;
        state.customDateStart = startInput.value;
        state.customDateEnd = endInput.value;
        state.periodOffset = 0;
        state.timeFilterActive = true;
        state.chartFilter = null;
        applyFilters();
        const menu = byId("adminLedgerAdvancedFilterMenu");
        if (menu) menu.open = false;
      }
    });
    document.addEventListener("toggle", (event) => {
      if (!["adminLedgerAdvancedFilterMenu", "adminLedgerDepartmentFilterMenu"].includes(event.target?.id) || !event.target.open) return;
      requestAnimationFrame(() => positionAdvancedFilterMenu(event.target));
    }, true);
    byId("portalNavLedger")?.addEventListener("click", () => setSection("all"));
    document.querySelectorAll("[data-ledger-section]").forEach((button) => {
      button.addEventListener("click", () => {
        if (byId("adminLedgerView")?.hidden) byId("portalNavLedger")?.click();
        setSection(button.dataset.ledgerSection || "all");
      });
    });
    const analysisShell = byId("adminLedgerAnalysisShell");
    if (analysisShell) {
      state.analyticsExpanded = false;
      syncAnalyticsShell(false);
      syncAnalyticsToggleAria(false);
      renderAnalytics();
      byId("adminLedgerMetricAnalysisToggle")?.addEventListener("click", () => {
        state.analyticsExpanded = !state.analyticsExpanded;
        syncAnalyticsShell(state.analyticsExpanded);
        syncAnalyticsToggleAria(state.analyticsExpanded);
        applyFilters({ resetPage: false });
      });
    }
    byId("adminLedgerAnalytics")?.addEventListener("click", (event) => {
      const typeToggle = event.target.closest("[data-ledger-type-toggle]");
      if (typeToggle) {
        const type = typeToggle.dataset.ledgerTypeToggle || "";
        const scope = typeToggle.dataset.ledgerChartFilter || "publication";
        const selected = scope === "department"
          ? state.selectedDepartmentTypes
          : scope === "type"
            ? state.selectedTypeChartTypes
            : state.selectedTypes;
        if (selected.has(type)) selected.delete(type);
        else if (type) selected.add(type);
        state.chartFilter = null;
        applyFilters();
        return;
      }
      const granularity = event.target.closest("[data-ledger-granularity]");
      if (granularity) {
        state.granularity = granularity.dataset.ledgerGranularity || "month";
        state.periodOffset = 0;
        state.timeFilterActive = true;
        state.chartFilter = null;
        applyFilters();
        return;
      }
      const periodStep = event.target.closest("[data-ledger-period-step]");
      if (periodStep) {
        const delta = Number(periodStep.dataset.ledgerPeriodStep || 0);
        state.periodOffset = Math.max(-120, Math.min(120, state.periodOffset + delta));
        state.timeFilterActive = true;
        state.chartFilter = null;
        applyFilters();
        return;
      }
      if (event.target.closest("[data-ledger-period-apply]")) {
        state.timeFilterActive = true;
        state.chartFilter = null;
        applyFilters();
        return;
      }
      const drill = event.target.closest("[data-ledger-drill]");
      if (drill) activateChartFilter(drill.dataset.ledgerDrill || "");
    });
    byId("adminLedgerPrevPage")?.addEventListener("click", () => {
      if (state.page <= 1) return;
      state.page -= 1;
      renderList();
      byId("adminLedgerTableScroll")?.scrollTo({ top: 0, behavior: "smooth" });
    });
    byId("adminLedgerNextPage")?.addEventListener("click", () => {
      if (state.page * PAGE_SIZE >= state.filtered.length) return;
      state.page += 1;
      renderList();
      byId("adminLedgerTableScroll")?.scrollTo({ top: 0, behavior: "smooth" });
    });
    byId("adminLedgerList")?.addEventListener("click", (event) => {
      if (event.target.closest?.("[data-ledger-controlled-view]")) {
        event.stopPropagation();
        return;
      }
      const row = event.target.closest?.("[data-ledger-id]");
      if (!row) return;
      const interactive = event.target.closest?.("a, button, input, select, textarea, summary, [contenteditable='true'], [role='button'], [role='link']");
      if (interactive && interactive !== row) return;
      inspectRow(row);
    });
    byId("adminLedgerList")?.addEventListener("keydown", (event) => {
      if (!event.target.matches?.("[data-ledger-id]") || !["Enter", " "].includes(event.key)) return;
      event.preventDefault();
      inspectRow(event.target);
    });
    byId("adminLedgerDetailBody")?.addEventListener("input", (event) => {
      if (event.target.matches?.("[data-ledger-controlled-input]")) return;
      state.dirty = true;
    });
    byId("adminLedgerDetailBody")?.addEventListener("change", (event) => {
      const input = event.target.closest?.("[data-ledger-controlled-input]");
      if (input) uploadControlledFile(input);
    });
    byId("adminLedgerSaveBtn")?.addEventListener("click", saveActiveItem);
    byId("adminLedgerCancelBtn")?.addEventListener("click", () => closeDetail());
    byId("closeAdminLedgerDetailBtn")?.addEventListener("click", () => closeDetail());
    byId("adminLedgerDetailOverlay")?.addEventListener("click", (event) => {
      if (event.target === byId("adminLedgerDetailOverlay")) closeDetail();
    });
    const kpiDialog = byId("adminLedgerKpiDialog");
    byId("adminLedgerKpiDefinitionBtn")?.addEventListener("click", () => kpiDialog?.showModal());
    kpiDialog?.addEventListener("close", () => summary.focus());
    byId("adminLedgerKpiDialogClose")?.addEventListener("click", () => kpiDialog?.close());
    kpiDialog?.addEventListener("click", (event) => { if (event.target === kpiDialog) kpiDialog.close(); });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && byId("adminLedgerDetailOverlay")?.classList.contains("open")) {
        event.preventDefault();
        closeDetail();
      }
    });
  }

  window.AdminLedger = {
    bind,
    ensureLoaded,
    refresh: () => ensureLoaded({ force: true }),
    setGroup: (group) => setSection(SECTION_COPY[group] ? group : "all"),
    setSection,
    openEditor: openDetail,
    openItem,
    openCreate,
    save: saveActiveItem,
    clear,
    closeDetail,
  };
})();
