// Extracted from special-board.html for faster first paint.
    let chartLoaderPromise = null;

    const loadDeferredScript = (src) => new Promise((resolve, reject) => {
        const existing = document.querySelector(`script[data-lazy-src="${src}"]`);
        if (existing) {
            if (existing.dataset.loaded === '1') resolve();
            else existing.addEventListener('load', resolve, { once: true });
            return;
        }
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.dataset.lazySrc = src;
        script.onload = () => {
            script.dataset.loaded = '1';
            resolve();
        };
        script.onerror = () => reject(new Error(`Failed to load ${src}`));
        document.head.appendChild(script);
    });

    // Chart.js uses pointer offsets in visual pixels under CSS zoom, but its plots use layout pixels.
    const planChartPointer = {
        id:'planScreenCoordinates',
        beforeEvent(chart, args) {
            if ((window.PlatformDisplay?.layoutScale() || 1) === 1) return;
            const event = args.event;
            const native = event.native;
            const point = native?.touches?.[0] || native?.changedTouches?.[0] || native;
            if (!point || event.type === 'mouseout' || !Number.isFinite(point.clientX)) return;
            const rect = chart.canvas.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            event.x = (point.clientX-rect.left)*chart.width/rect.width;
            event.y = (point.clientY-rect.top)*chart.height/rect.height;
            args.inChartArea = chart.isPointInArea(event);
        }
    };

    const registerChartDataLabels = () => {
        try {
            if (typeof window.Chart !== 'undefined' && typeof window.ChartDataLabels !== 'undefined') {
                window.Chart.register(window.ChartDataLabels);
            }
        } catch (e) {
            console.warn("ChartJS plugin register delayed.");
        }
    };

    const ensureChartLibraries = async () => {
        if (window.Chart) {
            registerChartDataLabels();
            return true;
        }
        if (!chartLoaderPromise) {
            chartLoaderPromise = loadDeferredScript('/vendor/special-charts/chart-4.6.2.min.js')
                .then(() => loadDeferredScript('/vendor/special-charts/datalabels-2.2.0.min.js'))
                .then(() => {
                    registerChartDataLabels();
                    return true;
                })
                .catch((err) => {
                    chartLoaderPromise = null;
                    console.warn('ChartJS lazy load failed', err);
                    return false;
                });
        }
        return chartLoaderPromise;
    };

    // 强制安全字符串处理函数
    const safeString = (val) => (val === null || val === undefined) ? '' : String(val);
    
    // Keep the original filename for downloads, search and file-type icons.
    function displayFileName(name) {
        return safeString(name).trim().replace(/\.pdf$/i, '').trimEnd() || '未命名文件';
    }

    function boardFileAccount() {
        return window.__specialSessionUser?.username || window.__currentUser?.username || '';
    }

    function boardColumnFooter(scope, page) {
        return `<footer class="board-file-density">${FileViews.columnControl(scope, boardFileAccount())}${FileViews.pageControl(scope, page)}</footer>`;
    }

    function boardGridAttrs(scope) {
        return FileViews.gridColumnAttrs(scope, boardFileAccount());
    }

    // Slice across group boundaries so each file counts once, even on a mixed-department or mixed-date page.
    function pageBoardGroups(groups, scope, contextKey) {
        const total = groups.reduce((sum, [, rows]) => sum + rows.length, 0);
        const page = FileViews.pageWindow(scope, total, contextKey);
        const visible = [];
        let offset = 0;
        for (const [key, rows] of groups) {
            const from = Math.max(0, page.start - offset);
            const to = Math.min(rows.length, page.end - offset);
            if (from < to) visible.push([key, rows.slice(from, to)]);
            offset += rows.length;
            if (offset >= page.end) break;
        }
        return {page, visible, total};
    }

    const getLocalDate = (dateStr) => {
        if (!dateStr) return new Date();
        const parts = safeString(dateStr).split('-');
        if(parts.length !== 3) return new Date();
        return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    };
    const formatLocalDate = (dateObj) => {
        const pad = n => String(n).padStart(2, '0');
        return `${dateObj.getFullYear()}-${pad(dateObj.getMonth()+1)}-${pad(dateObj.getDate())}`;
    };

    const sipocMetaFields = [
        { key:'owner', label:'过程所有者', input:'metaOwner', hint:'填岗位' },
        { key:'start', label:'流程起点', input:'metaStart', hint:'何时触发？' },
        { key:'end', label:'流程终点', input:'metaEnd', hint:'何时结束？' },
        { key:'kpi', label:'关键指标（KPI）', input:'metaKpi', hint:'如：及时率>98%' },
        { key:'iso', label:'适用 ISO 标准', input:'metaIso', hint:'' }
    ];
    const sipocStepFields = [
        { key:'s', label:'供方 (S)', hint:'【角色】如: 仓管' },
        { key:'i', label:'输入 (I)', hint:'【名词】如: 待检物料' },
        { key:'i_req', label:'输入要求', hint:'满足什么条件' },
        { key:'p', label:'步骤 (P)', hint:'【动宾】如: 检验物料' },
        { key:'action', label:'动作描述', hint:'具体怎么做' },
        { key:'control', label:'控制依据', hint:'【依据】如: SOP' },
        { key:'role', label:'责任人', hint:'【岗位】' },
        { key:'evidence', label:'记录/证据', hint:'【留痕】如: 检验单' },
        { key:'o', label:'输出 (O)', hint:'【名词】如: 合格品' },
        { key:'o_req', label:'输出要求', hint:'合格标准' },
        { key:'c', label:'客户 (C)', hint:'【下游角色】' }
    ];

    const processMilestones = [
        { key:'dateId', input:'inpDateId', label:'流程识别' },
        { key:'dateSipoc', input:'inpDateSipoc', label:'SIPOC 梳理' },
        { key:'dateDoc', input:'inpDateDoc', label:'文件编制/定稿' },
        { key:'dateFinal', input:'inpDateFinal', label:'签发上传发布' }
    ];
    const processMilestoneDate = (process, key) => process[key] || (key === 'dateId' ? process.startTime : '') || '';

    const getDefaultDates = () => {
        let base = formatLocalDate(new Date());
        let d1 = getLocalDate(base); d1.setDate(d1.getDate() + 2); let sipoc = formatLocalDate(d1);
        let d2 = getLocalDate(sipoc); d2.setDate(d2.getDate() + 4); let doc = formatLocalDate(d2);
        let d3 = getLocalDate(doc); d3.setDate(d3.getDate() + 3); let final = formatLocalDate(d3);
        return { dateId: base, dateSipoc: sipoc, dateDoc: doc, dateFinal: final };
    };

    // Workflow keys in saved board data also drive reports and filters.

    const escapeHTML = (str) => {
        const s = safeString(str);
        if (!s) return '';
        return s.replace(/[&<>'"]/g, tag => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'}[tag] || tag));
    };

    const escapeJSStr = (str) => {
        const s = safeString(str);
        if (!s) return '';
        return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
    };

    // 将 data:URL 转为 Blob 用于安全下载（避免浏览器截断大文件）
    const dataURLtoBlob = (dataURL) => {
        const parts = dataURL.split(',');
        const mime = parts[0].match(/:(.*?);/)[1];
        const raw = atob(parts[1]);
        const arr = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
        return new Blob([arr], { type: mime });
    };

    const downloadBlobFile = (dataURL, fileName) => {
        const blob = dataURLtoBlob(dataURL);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    let noticeTimer;
    window.showToast = (message, type = 'success') => {
        clearTimeout(noticeTimer);
        document.getElementById('boardNotice')?.remove();
        const notice = document.createElement('div');
        notice.id = 'boardNotice';
        notice.className = type === 'error' ? 'board-notice-error' : 'board-notice-success';
        notice.setAttribute('role',type === 'error' ? 'alert' : 'status');
        notice.setAttribute('popover','manual');
        notice.textContent = message;
        document.body.appendChild(notice);
        notice.showPopover?.();
        noticeTimer = setTimeout(() => notice.remove(), type === 'error' ? 5500 : 3000);
    };

    window.customConfirm = (action, message, callback) => {
        const modal = document.getElementById('confirmModal');
        const button = document.getElementById('confirmYesBtn');
        document.getElementById('confirmTitle').textContent = action;
        document.getElementById('confirmText').textContent = message;
        button.textContent = action;
        button.onclick = () => { modal.close(); callback(); };
        modal.showModal();
    };

    window.openGuide = () => { document.getElementById('guideModal').showModal(); };

    // ==========================================
    // 航母级存储升级：IndexedDB 底层防爆引擎
    // ==========================================
    const idb = {
        dbName: "BPM_StorageDB",
        _db: null,
        async init() {
            if (this._db) return this._db;
            return new Promise((resolve, reject) => {
                const req = indexedDB.open(this.dbName, 1);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains("store")) {
                        db.createObjectStore("store");
                    }
                };
                req.onsuccess = (e) => { this._db = e.target.result; resolve(this._db); };
                req.onerror = (e) => reject("IndexedDB error: " + e.target.errorCode);
            });
        },
        async setMany(entries) {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction("store", "readwrite");
                const store = tx.objectStore("store");
                entries.forEach(([key, value]) => store.put(value, key));
                tx.oncomplete = () => resolve();
                tx.onerror = (e) => reject(e.target.error);
            });
        },
        async set(key, value) {
            return this.setMany([[key, value]]);
        },
        async getMany(keys) {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction("store", "readonly");
                const store = tx.objectStore("store");
                const results = {};
                let pending = keys.length;
                keys.forEach(key => {
                    const req = store.get(key);
                    req.onsuccess = () => { results[key] = req.result; if (--pending === 0) resolve(results); };
                    req.onerror = (e) => reject(e.target.error);
                });
            });
        },
        async get(key) {
            const r = await this.getMany([key]);
            return r[key];
        }
    };

    const app = {
        data: { currentDept: null, depts: [], arch: [], overviewNotes: { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' }, plans: [], deptOrg: {} },
        deletedStack: [],
        currentOverviewTab: 'published',
        overviewFilterDepts: null,
        overviewSection: 'progress',
        currentPlanMonth: formatLocalDate(new Date()).slice(0, 7),
        currentPlanDept: '',
        currentPlanStatus: '',
        currentPlanPriority: '',
        currentPlanReportMode: 'all',
        currentPlanReportDept: '',
        currentPlanReportDepts: [],
        currentPlanReportMonths: [],
        currentPlanReportPendingMonths: [],
        currentPlanReportPendingDepts: null,
        currentPlanReportDeptScrollLeft: 0,
        currentViewType: 'dept',
        
        currentPdfTarget: null, 
        charts: {}, 

        defaultData: {
            depts: ["供应链ISC", "研发IPD", "销售IPMS"],
            overviewNotes: { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' },
            plans: [],
            arch: [
                { id: 1700001, dept: "供应链ISC", l1: "主计划", level: "L1", archDate: "2026-02-04", subs: [
                    { id: 1, l2: "制定MPS计划", level: "L3", status: "梳理中", progress: 45, dateId: "2026-02-05", sipoc: {}, todos: [] },
                    { id: 2, l2: "制定年度生产计划", level: "L3", status: "未开始", progress: 0, sipoc: {}, todos: [] }
                ]}
            ]
        },

        async init() {
            try {
                // 优先读取快照嵌入的数据（离线模式）
                if (window.__BPM_SNAPSHOT_DATA__) {
                    const snap = window.__BPM_SNAPSHOT_DATA__;
                    this.data.depts = Array.isArray(snap.depts) ? snap.depts : [];
                    this.data.arch = Array.isArray(snap.arch) ? snap.arch : [];
                    this.data.overviewNotes = snap.notes || { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' };
                    this.data.plans = Array.isArray(snap.plans) ? snap.plans : [];
                    this.data.deptOrg = snap.deptOrg || {};
                    // 快照数据写入本地 IndexedDB 以便后续编辑持久化
                    try { await this.save(); } catch(e) {}
                    delete window.__BPM_SNAPSHOT_DATA__;
                } else {
                    const params = new URLSearchParams(window.location.search || '');
                    const allowLocalBootstrap = params.get('local') === '1';
                    if (allowLocalBootstrap) {
                        const saved = await idb.getMany(['bpm_depts', 'bpm_arch', 'bpm_notes', 'bpm_plans', 'bpm_deptOrg']);
                        if (saved.bpm_depts && saved.bpm_arch) {
                            this.data.depts = Array.isArray(saved.bpm_depts) ? saved.bpm_depts : [];
                            this.data.arch = Array.isArray(saved.bpm_arch) ? saved.bpm_arch : [];
                            this.data.overviewNotes = saved.bpm_notes || { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' };
                            this.data.plans = Array.isArray(saved.bpm_plans) ? saved.bpm_plans : [];
                            this.data.deptOrg = saved.bpm_deptOrg || {};
                        } else {
                            this.loadEmpty();
                        }
                    } else {
                        // 稳定版：默认仅等待服务器同步，避免历史本地缓存污染
                        this.loadEmpty();
                    }
                }
            } catch(e) {
                console.error("Init error", e);
                this.loadEmpty();
            }
            
            if (!this.data.overviewNotes) this.data.overviewNotes = { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' };
            if (!this.data.plans) this.data.plans = [];
            if (!this.data.deptOrg) this.data.deptOrg = {};
            
            this.currentDept = this.data.depts[0] || null; 
            this.renderNav();
            this._setupNavDelegation();
            if (this.currentDept) this.selectDept(this.currentDept); else this.showOverview();
        },
        
        loadDefault() { 
            this.data.depts = [...this.defaultData.depts]; 
            this.data.arch = JSON.parse(JSON.stringify(this.defaultData.arch)); 
            this.data.overviewNotes = { ...this.defaultData.overviewNotes };
            this.data.plans = [];
        },

        loadEmpty() {
            this.data.depts = [];
            this.data.arch = [];
            this.data.overviewNotes = { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' };
            this.data.plans = [];
            this.data.deptOrg = {};
        },
        
        async save() { 
            try {
                this.normalizeDeptOrgBusinessFlags();
                await idb.setMany([
                    ['bpm_depts', this.data.depts],
                    ['bpm_arch', this.data.arch],
                    ['bpm_notes', this.data.overviewNotes],
                    ['bpm_plans', this.data.plans],
                    ['bpm_deptOrg', this.data.deptOrg]
                ]);
            } catch (e) {
                console.error("Save error:", e);
                showToast("本地数据库存储空间已满，请删除部分 PDF 文件释放空间。", "error");
                throw e; 
            }
        },

        downloadLocalVersion() {
            try {
                window.boardLocation.restorePageTools();
                const clonedDoc = document.documentElement.cloneNode(true);
                clonedDoc.querySelector('body').removeAttribute('data-host-board-nav');

                // 剥离 Gemini Canvas 框架注入的脚本（含 Firebase 凭证、API 拦截器等）
                const headEl = clonedDoc.querySelector('head');
                if (headEl) {
                    const scripts = headEl.querySelectorAll('script');
                    scripts.forEach(s => {
                        const text = s.textContent || '';
                        if (text.includes('__firebase_config') || text.includes('firebaseAuthBridge') ||
                            text.includes('realOriginalGetUserMedia') || text.includes('requestFetch') ||
                            text.includes('MAKE_SCREENSHOT') || text.includes('originalConsoleLog') ||
                            text.includes('RESOLVE_NEW_FIREBASE_TOKEN')) {
                            s.remove();
                        }
                    });
                }

                // 将当前 IndexedDB 数据序列化嵌入快照，确保离线可用
                const snapshotData = JSON.stringify({
                    depts: this.data.depts,
                    arch: this.data.arch,
                    notes: this.data.overviewNotes,
                    plans: this.data.plans,
                    deptOrg: this.data.deptOrg
                });
                const dataScript = document.createElement('script');
                dataScript.textContent = `window.__BPM_SNAPSHOT_DATA__ = ${snapshotData};`;
                const bodyEl = clonedDoc.querySelector('body');
                if (bodyEl && bodyEl.firstChild) bodyEl.insertBefore(dataScript, bodyEl.firstChild);

                const htmlContent = "<!DOCTYPE html>\n<html lang=\"zh-CN\">\n" + clonedDoc.innerHTML + "\n</html>";
                const blob = new Blob(['\ufeff' + htmlContent], { type: 'text/html;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = `文件专项_快照_${new Date().toISOString().split('T')[0]}.html`;
                document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
                showToast("快照导出成功，数据已嵌入可独立运行");
            } catch(e) { console.error(e); showToast("导出失败", "error"); }
        },
        
        exportData() {
            try {
                const dataStr = JSON.stringify(window.boardOrgNames.toStorage({ depts: this.data.depts, arch: this.data.arch, notes: this.data.overviewNotes, plans: this.data.plans, deptOrg: this.data.deptOrg, version: "14.0" }), null, 2);
                const blob = new Blob([dataStr], {type: "application/json"}); const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = `文件专项数据_${new Date().toISOString().split('T')[0]}.json`;
                a.click(); showToast("JSON 数据已导出");
            } catch(e) { showToast("导出失败", "error"); }
        },
        
        async importData(input) {
            const file = input.files[0]; if (!file) return; const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const json = window.boardOrgNames.toDisplay(JSON.parse(e.target.result));
                    if (json.depts && json.arch) { 
                        customConfirm("合并数据", "是否执行【智能合并】？\n\n将以导入文件为基准，安全合并本地新增的数据。\n（已存在的记录以导入文件为准更新，本地独有的记录保留）", async () => { 
                            window.__specialImporting = true;
                            try {
                                // 部门去重合并（保留顺序：导入文件优先 + 本地独有的追加在后）
                                const importedDeptSet = new Set(json.depts);
                                const localOnly = this.data.depts.filter(d => !importedDeptSet.has(d));
                                this.data.depts = [...json.depts, ...localOnly];
                                
                                // Notes：导入覆盖（如果有值），本地独有字段保留
                                if (json.notes || json.overviewNotes) {
                                    const importedNotes = json.notes || json.overviewNotes || {};
                                    this.data.overviewNotes = { ...this.data.overviewNotes, ...importedNotes };
                                }
                                
                                // Plans：按 id 去重合并，已存在的以导入为准更新，本地独有的保留
                                if (Array.isArray(json.plans)) {
                                    const importedPlanMap = new Map(json.plans.map(p => [String(p.id), p]));
                                    // 保留本地独有的计划（id 不在导入文件中的）
                                    const localOnlyPlans = this.data.plans.filter(p => !importedPlanMap.has(String(p.id)));
                                    this.data.plans = [...json.plans, ...localOnlyPlans];
                                }

                                // Arch：按 id 去重合并
                                const importedArchMap = new Map(json.arch.map(m => [String(m.id), m]));
                                // 保留本地独有的模块
                                const localOnlyArch = this.data.arch.filter(m => !importedArchMap.has(String(m.id)));
                                
                                json.arch.forEach(importedMod => {
                                    let localMod = this.data.arch.find(m => String(m.id) === String(importedMod.id));
                                    if (!localMod) return; // 纯新增的，直接用导入的
                                    
                                    // 已存在：以导入为基准，但保留本地独有的子流程
                                    if (Array.isArray(localMod.subs) && Array.isArray(importedMod.subs)) {
                                        const importedSubIds = new Set(importedMod.subs.map(s => String(s.id)));
                                        const localOnlySubs = localMod.subs.filter(s => !importedSubIds.has(String(s.id)));
                                        importedMod.subs = [...importedMod.subs, ...localOnlySubs];
                                    }
                                });
                                
                                this.data.arch = [...json.arch, ...localOnlyArch];
                                
                                // DeptOrg: 导入覆盖+本地独有保留
                                if (json.deptOrg) {
                                    this.data.deptOrg = { ...this.data.deptOrg, ...json.deptOrg };
                                }

                                const saveOk = await this.save({ manual: true, fromImport: true, force: true, timeoutMs: 45000 }); 
                                if (saveOk === false) {
                                    const reason = window.__specialSyncLastError || "数据已导入本机，但同步到服务器失败，请稍后重试";
                                    showToast(reason, "error");
                                    return;
                                }
                                try {
                                    const remoteRes = await fetch('/api/special-board', { method: 'GET', credentials: 'include', cache: 'no-store' });
                                    const remoteJson = await remoteRes.json().catch(() => ({}));
                                    if (remoteRes.ok && remoteJson && remoteJson.data) {
                                        const r = window.boardOrgNames.presentBoard(remoteJson.data);
                                        this.data.depts = Array.isArray(r.depts) ? r.depts : [];
                                        this.data.arch = Array.isArray(r.arch) ? r.arch : [];
                                        this.data.overviewNotes = r.notes || { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' };
                                        this.data.plans = Array.isArray(r.plans) ? r.plans : [];
                                        this.data.deptOrg = r.deptOrg || {};
                                    }
                                } catch (_) {
                                    // ignore read-back failure; UI will keep current merged data
                                }
                                const nextDept =
                                    (this.currentDept && this.data.depts.includes(this.currentDept))
                                        ? this.currentDept
                                        : (this.data.depts[0] || null);
                                this.currentDept = nextDept;
                                this.renderNav();
                                this._setupNavDelegation();
                                if (this.currentViewType === 'dept') {
                                    if (this.currentDept) this.selectDept(this.currentDept);
                                    else this.showOverview();
                                } else {
                                    this.reRenderCurrentView();
                                }
                                showToast("数据合并成功（已同步服务器）");
                            } catch(err) {
                                console.error("Import error:", err);
                                showToast("合并失败：存储空间不足或数据损坏", "error");
                            } finally {
                                window.__specialImporting = false;
                            }
                        }); 
                    } else { showToast("格式不正确", "error"); }
                } catch(err) { showToast("解析失败", "error"); }
            }; reader.readAsText(file); input.value = ''; 
        },
        
        resetData() { 
            customConfirm("恢复默认数据", "⚠️ 确定要恢复默认数据吗？这将清空所有 PDF 附件！", async () => { 
                try {
                    this.loadDefault();
                    const saveOk = await this.save({ manual: true, force: true, timeoutMs: 30000 });
                    if (saveOk === false) {
                        const reason = window.__specialSyncLastError || "默认数据已写入本机，但同步到服务器失败，请稍后重试";
                        showToast(reason, "error");
                        return;
                    }
                    this.currentDept = this.data.depts[0] || null;
                    this.renderNav();
                    this._setupNavDelegation();
                    if (this.currentDept) this.selectDept(this.currentDept); else this.showOverview();
                    showToast("系统已重置，空间已释放！"); 
                } catch (e) { showToast("重置失败", "error"); }
            }); 
        },

        // --- 手动拖拽系统（解决 draggable="true" 吞掉 click 事件的问题） ---
        _dragState: null,

        _navMouseDown(e, idx) {
            // 只响应拖拽手柄（⣿ 图标）上的按下
            if (!e.target.classList.contains('drag-handle')) return;
            e.preventDefault();
            this._dragState = { idx, startY: e.clientY, started: false, el: e.target.closest('.nav-item') };
            
            const onMove = (ev) => {
                if (!this._dragState) return;
                if (!this._dragState.started && Math.abs(ev.clientY - this._dragState.startY) > 5) {
                    this._dragState.started = true;
                    this._dragState.el.style.opacity = '0.5';
                }
                if (this._dragState.started) {
                    const items = document.querySelectorAll('#deptNav .nav-item');
                    items.forEach((item, i) => {
                        const rect = item.getBoundingClientRect();
                        if (ev.clientY > rect.top && ev.clientY < rect.bottom && i !== this._dragState.idx) {
                            item.style.borderTop = ev.clientY < rect.top + rect.height / 2 ? '2px solid var(--primary)' : '';
                            item.style.borderBottom = ev.clientY >= rect.top + rect.height / 2 ? '2px solid var(--primary)' : '';
                        } else {
                            item.style.borderTop = '';
                            item.style.borderBottom = '';
                        }
                    });
                }
            };
            
            const onUp = async (ev) => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                if (!this._dragState) return;
                
                if (this._dragState.started) {
                    const items = document.querySelectorAll('#deptNav .nav-item');
                    let targetIdx = -1;
                    items.forEach((item, i) => {
                        const rect = item.getBoundingClientRect();
                        if (ev.clientY > rect.top && ev.clientY < rect.bottom && i !== this._dragState.idx) {
                            targetIdx = i;
                        }
                        item.style.borderTop = '';
                        item.style.borderBottom = '';
                    });
                    
                    if (targetIdx >= 0 && targetIdx !== this._dragState.idx) {
                        const moved = this.data.depts.splice(this._dragState.idx, 1)[0];
                        this.data.depts.splice(targetIdx, 0, moved);
                        await this.save();
                        this.renderNav();
                    } else {
                        this._dragState.el.style.opacity = '';
                    }
                }
                this._dragState = null;
            };
            
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        },

        renameDept(idx) {
            return this.renameOrgNode(this.data.depts[idx]);
        },

        renameOrgNode(name) {
            if (!name || !this.isSpecialAdmin()) return;
            const modal = document.getElementById('appModal');
            modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal');
            const title = this.isBusinessDept(name) ? '修改部门名称' : '修改组织名称';
            document.getElementById('modalTitle').textContent = title;
            const body = document.getElementById('modalFormContainer');
            body.style.display = 'block';
            body.innerHTML = '<form id="orgRenameForm" class="form-group"><label for="orgNewName" class="form-label">新名称</label><input required maxlength="120" id="orgNewName" class="form-input"><div id="orgRenameError" role="alert"></div></form>';
            const input = body.querySelector('input');
            input.value = name;
            document.getElementById('modalFooter').innerHTML = '<button type="button" class="btn btn-outline" id="orgRenameCancel">取消</button><button type="submit" form="orgRenameForm" class="btn btn-primary">保存</button>';
            document.getElementById('orgRenameCancel').onclick = () => modal.close();
            body.querySelector('form').onsubmit = async event => {
                event.preventDefault();
                const label = input.value.trim();
                if (!label) { body.querySelector('[role="alert"]').textContent = '请输入新名称。'; input.focus(); return; }
                if (label === name) { modal.close(); return; }
                const submit = modal.querySelector('button[type="submit"]');
                submit.disabled = true;
                try {
                    await this.commitOrgNode('rename', name, label);
                    modal.close();
                    showToast('名称已保存');
                } catch (error) {
                    body.querySelector('[role="alert"]').textContent = error.message;
                } finally { submit.disabled = false; }
            };
            modal.showModal();
            input.focus();
            input.select();
        },

        renderNav() {
            try {
                const nav = document.getElementById('deptNav');
                if (!nav) return;
                this.normalizeDeptOrgBusinessFlags();
                const library = document.body.dataset.boardView === 'files';
                nav.dataset.library = String(library);
                this._navCollapsed ||= new Set();
                let search = document.getElementById('deptDirectorySearch');
                if (!search) {
                    search = document.createElement('input');
                    search.id = 'deptDirectorySearch';
                    search.className = 'form-input';
                    search.type = 'search';
                    search.placeholder = '搜索部门名称';
                    search.setAttribute('aria-label', '搜索部门名称');
                    search.oninput = () => { this._navSearchCollapsed = new Set(); this.renderNav(); };
                    nav.before(search);
                }
                const term = search.value.trim().toLocaleLowerCase();
                const collapsed = term ? (this._navSearchCollapsed ||= new Set()) : this._navCollapsed;
                const icon = id => `<svg class="board-icon nav-folder-icon" aria-hidden="true"><use href="#bi-${id}"/></svg>`;
                this._navBranches = new Map();
                const renderNode = (node, parentMatches = false) => {
                    const name = escapeHTML(node.name);
                    const matches = parentMatches || !term || node.name.toLocaleLowerCase().includes(term);
                    const children = node.children.map(child => renderNode(child,matches)).join('');
                    if (!matches && !children) return '';
                    const copy = `<span class="nav-item-label">${icon(node.isBizDept ? 'building' : 'organization')}<span class="nav-name" title="${name}">${name}</span></span>`;
                    if (!node.children.length && node.isBizDept) return `<button type="button" class="nav-item nav-tree-item" data-dept="${name}">${copy}</button>`;
                    this._navBranches.set(node.name,node);
                    const toggle = `data-org-toggle="${name}" aria-expanded="${!collapsed.has(node.name)}"`;
                    const caret = '<span class="nav-caret" aria-hidden="true"></span>';
                    let row;
                    if (node.children.length && !library && !node.isBizDept) {
                        row = `<button type="button" class="nav-org-row" ${toggle}>${caret}${copy}</button>`;
                    } else {
                        const expand = node.children.length ? `<button type="button" class="nav-branch-toggle" ${toggle} aria-label="展开或收起 ${name}">${caret}</button>` : '';
                        const open = (library || node.isBizDept) ? `<button type="button" class="nav-org-row" data-org-name="${name}" ${node.isBizDept ? `data-org-dept="${name}"` : ''}>${copy}</button>` : `<span class="nav-org-row">${copy}</span>`;
                        row = `<div class="nav-branch-row">${expand}${open}</div>`;
                    }
                    return `<div class="nav-org-group">${row}${node.children.length ? `<div class="nav-children" ${collapsed.has(node.name) ? 'hidden' : ''}>${children}</div>` : ''}</div>`;
                };
                const tree = this.buildOrgTree().map(node=>renderNode(node)).join('');
                const all = library ? `<button type="button" class="nav-item nav-tree-item" data-all-depts>${icon('organization')}<span class="nav-name">全部部门</span></button>` : '';
                nav.innerHTML = all + (tree || `<div class="structure-empty" role="status">${term ? '未找到匹配部门' : '暂无可查看的部门'}</div>`);
                this.updateDirectorySelection(document.body.dataset.boardView, this.currentDept);
            } catch(e) { console.error("Nav render error:", e); }
        },

        updateDirectorySelection(view, department) {
            const filtering = view === 'files';
            const chosen = filtering ? (this._libraryDepartment || '') : view === 'dept' ? department : null;
            for (const row of document.querySelectorAll('#deptNav [data-dept], #deptNav [data-org-name], #deptNav [data-all-depts]')) {
                const selected = (row.dataset.dept ?? row.dataset.orgName ?? '') === chosen;
                row.classList.toggle('active', selected);
                if (selected) row.setAttribute('aria-current','true'); else row.removeAttribute('aria-current');
            }
        },

        _toggleNavNode(button) {
            const children = button.closest('.nav-org-group')?.querySelector(':scope > .nav-children');
            if (!children) return;
            const collapsed = document.getElementById('deptDirectorySearch').value.trim() ? this._navSearchCollapsed : this._navCollapsed;
            children.hidden = !children.hidden;
            button.setAttribute('aria-expanded',String(!children.hidden));
            if (children.hidden) collapsed.add(button.dataset.orgToggle); else collapsed.delete(button.dataset.orgToggle);
        },

        _setupNavDelegation() {
            const nav = document.getElementById('deptNav');
            if (!nav || nav._delegated) return;
            nav._delegated = true;
            nav.addEventListener('click', event => {
                const button = event.target.closest('button');
                if (!button) return;
                if (button.hasAttribute('data-org-toggle')) { this._toggleNavNode(button); return; }
                const name = button.dataset.dept ?? button.dataset.orgName ?? '';
                if (this.currentViewType === 'files' && nav.dataset.library === 'true') {
                    const departments = [];
                    const collect = node => {
                        if (node.isBizDept) departments.push(node.name);
                        node.children.forEach(collect);
                    };
                    const branch = this._navBranches.get(name);
                    if (branch) collect(branch); else if (name) departments.push(name);
                    this.setLibraryDepartment(name, departments);
                    this.updateDirectorySelection('files');
                } else if (name) {
                    this.selectDept(name);
                }
            });
            nav.addEventListener('keydown', event => {
                const button = event.target.closest('button');
                if (!button || !['ArrowDown','ArrowUp','Home','End','ArrowLeft','ArrowRight'].includes(event.key)) return;
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    const group = button.closest('.nav-org-group');
                    const parentToggle = button.closest('.nav-children')?.parentElement.querySelector('[data-org-toggle]');
                    const toggle = button.hasAttribute('data-org-toggle') ? button : button.closest('.nav-branch-row')?.querySelector('[data-org-toggle]');
                    if (toggle && (event.key === 'ArrowRight') === (toggle.getAttribute('aria-expanded') === 'false')) this._toggleNavNode(toggle);
                    else if (event.key === 'ArrowLeft') parentToggle?.focus();
                    else if (toggle) group.querySelector(':scope > .nav-children button')?.focus();
                    event.preventDefault();
                    return;
                }
                const rows = [...nav.querySelectorAll('button')].filter(row => row.offsetWidth);
                const index = rows.indexOf(button);
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length-1 : index + (event.key === 'ArrowUp' ? -1 : 1);
                rows[Math.max(0,Math.min(rows.length-1,next))]?.focus();
                event.preventDefault();
            });
        },

        selectDept(name, state) {
            this._structureState = state || {};
            this._deptModuleId = state?.selected;

            const requested = Symbol();
            this._deptRequest = requested;
            const renderIfCurrent = () => {
                if (this._deptRequest === requested && this.currentViewType === 'dept' && this.currentDept === name) this.renderDeptView();
            };
            try {
                window.boardLocation.enter('dept', name);
                this.currentViewType = 'dept';
                this.currentDept = name;
                this._groupDeptFilter = null;
                
                document.getElementById('btnOverview').classList.remove('active'); 
                document.getElementById('btnPlan').classList.remove('active'); document.getElementById('btnOrgChart').classList.add('active'); document.getElementById('btnPlanDashboard')?.classList.remove('active'); 
                
                document.getElementById('viewTitle').textContent = name;

                const ensureDeptLoaded = window.__specialEnsureDeptLoaded;
                const isDeptLoaded = window.__specialIsDeptLoaded;
                if (typeof ensureDeptLoaded === 'function' && typeof isDeptLoaded === 'function' && !isDeptLoaded(name)) {
                    const container = document.getElementById('mainContent');
                    if (container) {
                        container.innerHTML = `
                            <div class="structure-empty" role="status">正在加载 ${escapeHTML(name)} 数据…</div>
                        `;
                    }
                    return ensureDeptLoaded(name)
                        .catch((err) => {
                            console.error(err);
                            showToast(err?.message || '部门数据加载失败', 'error');
                        })
                        .finally(renderIfCurrent);
                }
                
                // Once loaded, switch the department and its selectable records together.
                renderIfCurrent();
                return Promise.resolve();
            } catch (e) { 
                console.error(e); 
            }
        },
        showOverview() {
            try {
                window.boardLocation.enter('overview');
                this.currentViewType = 'overview';
                this.currentDept = null;
                // 只更新高亮，不重建 DOM
                document.getElementById('btnOverview').classList.add('active'); 
                document.getElementById('btnPlan').classList.remove('active'); document.getElementById('btnOrgChart').classList.remove('active'); document.getElementById('btnPlanDashboard')?.classList.remove('active'); 
                document.getElementById('viewTitle').innerText = "总览报告";
                this.renderOverview();
            } catch (e) { console.error(e); }
        },

        showPlanView() {
            this._planPane = 'list';
            try {
                window.boardLocation.enter('plan');
                this.currentViewType = 'plan';
                this.currentDept = null;
                ['btnOverview', 'btnPlan', 'btnOrgChart', 'btnPlanDashboard'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.classList.toggle('active', id === 'btnPlan');
                });
                
                document.getElementById('viewTitle').textContent = '月度执行计划';
                this.renderPlanView();
                document.getElementById('mainContent').scrollTop = 0;
            } catch(e) { console.error(e); }
        },

        // ==========================================
        // 组织架构全景图
        // ==========================================
        openOrganization() {
            if (this.isSpecialAdmin()) this.showOrgChartView();
            else {
                const dept = this.data.depts.includes(this.currentDept) ? this.currentDept : this.data.depts[0];
                if (dept) this.selectDept(dept);
            }
            window.boardLocation.showOrgDirectory();
        },

        showOrgChartView(state) {
            this._structureState = state || {};
            this._inspectedOrg = state?.selected;
            this._orgClosed = new Set(state?.closed || []);
            this._orgMode = state?.orgMode || 'graph';

            try {
                window.boardLocation.enter('orgchart');
                this.currentViewType = 'orgchart';
                this.currentDept = null;
                document.getElementById('btnOverview').classList.remove('active');
                document.getElementById('btnPlan').classList.remove('active'); document.getElementById('btnOrgChart').classList.remove('active'); document.getElementById('btnPlanDashboard')?.classList.remove('active');
                document.getElementById('btnOrgChart').classList.add('active');
                document.getElementById('viewTitle').innerText = '组织架构全景';
                this.renderOrgChartView();
            } catch(e) { console.error(e); }
        },

        getDeptOrg(name) {
            return this.data.deptOrg[name] || { level: 1, parent: '' };
        },

        // 获取所有组织单元名称（sidebar部门 + 纯组织单元）
        getAllOrgNames() {
            const names = new Set(this.data.depts);
            Object.keys(this.data.deptOrg).forEach(k => {
                names.add(k);
                if (this.data.deptOrg[k].parent) names.add(this.data.deptOrg[k].parent);
            });
            return [...names];
        },

        hasDeptContent(name) {
            return (this.data.arch || []).some(m => m.dept === name) ||
                (this.data.plans || []).some(p => p.dept === name);
        },

        normalizeDeptOrgBusinessFlags() {
            if (!Array.isArray(this.data.depts)) this.data.depts = [];
            if (!this.data.deptOrg) this.data.deptOrg = {};

            this.data.depts.forEach((deptName) => {
                if (!deptName) return;
                this.data.deptOrg[deptName] = {
                    ...(this.data.deptOrg[deptName] || { level: 1, parent: '' }),
                    businessEnabled: true
                };
            });

            const childCountMap = {};
            Object.entries(this.data.deptOrg).forEach(([name, org]) => {
                if (!org || !org.parent) return;
                childCountMap[org.parent] = (childCountMap[org.parent] || 0) + 1;
                if (!this.data.deptOrg[org.parent]) {
                    this.data.deptOrg[org.parent] = {
                        level: Math.max(1, Number(org.level || 2) - 1),
                        parent: '',
                        businessEnabled: false,
                        businessLocked: true
                    };
                }
            });

            Object.entries(this.data.deptOrg).forEach(([name, org]) => {
                if (!org || org.businessEnabled !== false || org.businessLocked === true) return;
                if ((childCountMap[name] || 0) > 0 || !org.parent) return;
                const parentOrg = this.data.deptOrg[org.parent] || {};
                const parentLooksBusiness = this.data.depts.includes(org.parent) ||
                    this.hasDeptContent(org.parent) ||
                    parentOrg.businessEnabled === true;
                if (!parentLooksBusiness) return;
                org.businessEnabled = true;
                if (!this.data.depts.includes(name)) this.data.depts.push(name);
            });
        },

        isBusinessDept(name) {
            if (!name) return false;
            if ((this.data.depts || []).includes(name)) return true;
            if (this.hasDeptContent(name)) return true;
            const org = this.data.deptOrg ? this.data.deptOrg[name] : null;
            return !!(org && org.businessEnabled === true);
        },

        async addOrgUnit() {
            const allNames = this.getAllOrgNames();
            const dlId = 'addOrgDL_' + Date.now();
            const modal = document.getElementById('appModal');
            const title = document.getElementById('modalTitle');
            const body = document.getElementById('modalFormContainer');
            modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal');
            title.innerText = '新增组织单元';
            body.innerHTML = `
                <div class="form-group">
                    <label class="form-label" for="inpNewOrgName">组织单元名称</label>
                    <input type="text" id="inpNewOrgName" class="form-input" placeholder="例如：行政部">
                </div>
                <div class="form-group">
                    <label class="form-label" for="inpNewOrgKind">节点类型</label>
                    <select id="inpNewOrgKind" class="form-select">
                        <option value="dept" selected>业务部门（可管理文件）</option>
                        <option value="org">组织单元（用于分组）</option>
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label" for="inpNewOrgLevel">组织层级</label>
                    <select id="inpNewOrgLevel" class="form-select" onchange="document.getElementById('newOrgParentRow').hidden=this.value==='1'">
                        <option value="1">一级（最高层）</option>
                        <option value="2" selected>二级</option>
                        <option value="3">三级</option>
                        <option value="4">四级</option>
                    </select>
                </div>
                <div class="form-group" id="newOrgParentRow">
                    <label class="form-label" for="inpNewOrgParent">上级部门</label>
                    <input type="text" id="inpNewOrgParent" class="form-input" list="${dlId}" placeholder="输入或选择上级部门名称">
                    <datalist id="${dlId}">${allNames.map(d => `<option value="${escapeHTML(d)}">`).join('')}</datalist>
                </div>
            `;
            document.getElementById('modalFooter').innerHTML = `
                <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button>
                <button class="btn btn-primary" id="modalSubmitBtn">保存</button>
            `;
            document.getElementById('modalSubmitBtn').onclick = async () => {
                const n = document.getElementById('inpNewOrgName').value.trim();
                const kind = document.getElementById('inpNewOrgKind').value || 'dept';
                const level = parseInt(document.getElementById('inpNewOrgLevel').value, 10) || 1;
                const parent = level === 1 ? '' : document.getElementById('inpNewOrgParent').value.trim();
                const isDept = kind === 'dept';
                if (!n) { showToast('请输入组织单元名称', 'error'); return; }
                if (this.data.deptOrg[n] || this.data.depts.includes(n) || window.boardOrgNames.displayName(n) !== n) { showToast('该名称已存在', 'error'); return; }
                this.data.deptOrg[n] = { level, parent, businessEnabled: isDept, businessLocked: !isDept };
                if (isDept && !this.data.depts.includes(n)) this.data.depts.push(n);
                if (parent && !this.data.depts.includes(parent) && !this.data.deptOrg[parent]) {
                    this.data.deptOrg[parent] = { level: Math.max(1, level - 1), parent: '', businessEnabled: false, businessLocked: true };
                }
                await this.save();
                modal.close();
                this.renderNav();
                this.renderOrgChartView();
                showToast(`已添加${isDept ? '部门' : '组织分组'}: ${n}`);
            };
            modal.showModal();
            setTimeout(() => document.getElementById('inpNewOrgName')?.focus(), 30);
        },

        removeOrgUnit(name) {
            if (!name || !this.isSpecialAdmin()) return;
            const title = this.isBusinessDept(name) ? '删除部门' : '删除组织单元';
            customConfirm(title, `确定删除「${name}」？直属下级、关联账号及部门内容须先转移。`, async () => {
                try {
                    await this.commitOrgNode('delete', name);
                    showToast('组织节点已删除');
                } catch (error) {
                    const detail = document.querySelector('#orgNodeDetails .structure-detail');
                    if (!detail) { showToast(error.message, 'error'); return; }
                    let alert = detail.querySelector('[role="alert"]');
                    if (!alert) {
                        alert = document.createElement('p');
                        alert.setAttribute('role', 'alert');
                        detail.append(alert);
                    }
                    alert.textContent = error.message;
                }
            });
        },

        async setDeptLevel(deptName) {
            const org = this.getDeptOrg(deptName);
            const allNames = this.getAllOrgNames().filter(d => d !== deptName);
            const isSidebarDept = this.data.depts.includes(deptName);
            const modal = document.getElementById('appModal');
            const title = document.getElementById('modalTitle');
            const body = document.getElementById('modalFormContainer');
            document.getElementById('modalFooter').innerHTML = `
                ${!isSidebarDept ? `<button class="btn btn-outline" data-name="${escapeHTML(deptName)}" onclick="document.getElementById('appModal').close();app.removeOrgUnit(this.dataset.name)">删除此单元</button>` : ''}
                <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button>
                <button class="btn btn-primary" id="modalSubmitBtn">保存</button>
            `;
            modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal');
            title.innerText = `调整组织关系 · ${deptName}`;
            const dlId = 'dl_' + Date.now();
            const currentKind = this.isBusinessDept(deptName) ? 'dept' : 'org';
            body.innerHTML = `
                <div class="form-group"><label class="form-label" for="inpDeptKind">节点类型</label>
                    <select id="inpDeptKind" class="form-select">
                        <option value="dept" ${currentKind === 'dept' ? 'selected' : ''}>业务部门（可管理文件）</option>
                        <option value="org" ${currentKind === 'org' ? 'selected' : ''}>组织单元（用于分组）</option>
                    </select>
                </div>
                <div class="form-group"><label class="form-label" for="inpDeptLevel">组织层级</label>
                    <select id="inpDeptLevel" class="form-select" onchange="document.getElementById('parentRow').hidden=this.value==='1'">
                        <option value="1" ${org.level===1?'selected':''}>一级（最高层）</option>
                        <option value="2" ${org.level===2?'selected':''}>二级</option>
                        <option value="3" ${org.level===3?'selected':''}>三级</option>
                        <option value="4" ${org.level===4?'selected':''}>四级</option>
                    </select>
                </div>
                <div class="form-group" id="parentRow" ${org.level===1?'hidden':''}>
                    <label class="form-label" for="inpDeptParent">上级部门</label>
                    <input type="text" id="inpDeptParent" class="form-input" list="${dlId}" value="${escapeHTML(org.parent)}" placeholder="输入或选择上级部门名称">
                    <datalist id="${dlId}">${allNames.map(d => `<option value="${escapeHTML(d)}">`).join('')}</datalist>
                </div>
            `;
            document.getElementById('modalSubmitBtn').onclick = async () => {
                const kind = document.getElementById('inpDeptKind')?.value || 'dept';
                const level = parseInt(document.getElementById('inpDeptLevel').value);
                const parentVal = document.getElementById('inpDeptParent').value.trim();
                const parent = level === 1 ? '' : parentVal;
                if (kind === 'org' && this.hasDeptContent(deptName)) {
                    showToast('该节点已有模块或计划，不能设为纯组织分组', 'error');
                    return;
                }
                this.data.deptOrg[deptName] = {
                    ...(this.data.deptOrg[deptName] || {}),
                    level,
                    parent,
                    businessEnabled: kind === 'dept',
                    businessLocked: kind === 'org'
                };
                if (kind === 'dept') {
                    if (!this.data.depts.includes(deptName)) this.data.depts.push(deptName);
                } else {
                    this.data.depts = this.data.depts.filter(d => d !== deptName);
                    if (this.currentDept === deptName) this.currentDept = this.data.depts[0] || null;
                }
                // 如果输入了一个新的 parent 名称，自动创建为组织单元
                if (parent && !this.data.depts.includes(parent) && !this.data.deptOrg[parent]) {
                    this.data.deptOrg[parent] = { level: Math.max(1, level - 1), parent: '', businessEnabled: false, businessLocked: true };
                }
                await this.save();
                modal.close();
                this.renderNav();
                this.renderOrgChartView();
                showToast(`${deptName} 已更新`);
            };
            modal.showModal();
        },

        buildOrgTree() {
            // 收集所有组织单元（sidebar 部门 + 纯组织单元）
            const allNames = this.getAllOrgNames();
            const nodes = allNames.map(d => ({ name: d, ...this.getDeptOrg(d), isBizDept: this.isBusinessDept(d), children: [] }));
            const map = {};
            nodes.forEach(n => map[n.name] = n);
            const roots = [];
            nodes.forEach(n => {
                if (n.parent && map[n.parent]) map[n.parent].children.push(n);
                else roots.push(n);
            });
            // 排序：组织单元在前，业务部门在后
            const sortKids = (list) => {
                list.sort((a, b) => {
                    if (a.children.length !== b.children.length) return b.children.length - a.children.length;
                    return a.name.localeCompare(b.name);
                });
                list.forEach(n => sortKids(n.children));
            };
            sortKids(roots);
            return roots;
        },

        captureStructureState() {
            const workspace = document.querySelector('.structure-workspace');
            if (!workspace) return;
            const state = { ...this._structureState, pane:workspace.dataset.pane };
            state.selected = this.currentViewType === 'orgchart' ? this._inspectedOrg : this._deptModuleId;
            if (this.currentViewType === 'orgchart') {
                state.closed = [...(this._orgClosed || [])];
                state.orgMode = this._orgMode;
                if (this._orgMode === 'graph') Object.assign(state, this._orgMap?.snapshot());
            }
            const primary = workspace.querySelector('.structure-master');
            if (primary.offsetWidth) {
                state.listScroll = primary.querySelector('.structure-list-scroll').scrollTop;
                state.pageScroll = document.getElementById('mainContent').scrollTop;
            }
            return state;
        },

        showStructureDetail(panel, reveal) {
            if (!reveal) return;
            this._structureState = this.captureStructureState();
            this._structureState.pane = 'detail';
            panel.closest('.structure-workspace').dataset.pane = 'detail';
            if ((window.PlatformViewport?.maxWidth(760) ?? window.matchMedia('(max-width: 760px)')).matches) {
                panel.scrollIntoView({block:'start'});
                panel.querySelector('.structure-list-back').focus({preventScroll:true});
            }
        },

        returnToStructureList(button) {
            const workspace = button.closest('.structure-workspace');
            workspace.dataset.pane = 'list';
            this._structureState.pane = 'list';
            const graph = workspace.dataset.orgMode === 'graph';
            const list = workspace.querySelector(graph ? '#orgGraphViewport' : '.structure-list-scroll');
            const merged = this._structureState.recordKey && list.querySelector(`[data-process-key="${CSS.escape(this._structureState.recordKey)}"] .dept-file-name`);
            const selected = list.querySelector('[aria-pressed=true]') || merged || workspace.querySelector('#deptFileScope');
            if (selected) {
                for (let group = selected.closest('ul[hidden]'); group; group = selected.closest('ul[hidden]')) {
                    this.toggleOrgBranch(group.parentElement.querySelector('.structure-branch'));
                }
                selected.focus({preventScroll:true});
            }
            if (graph) list.scrollTo(this._structureState.graphX || 0, this._structureState.graphY || 0);
            else list.scrollTop = this._structureState.listScroll || 0;
            document.getElementById('mainContent').scrollTop = this._structureState.pageScroll || 0;
            if (selected && this._structureState.listScroll == null) selected.scrollIntoView({block:'nearest'});
        },

        contextActions(label, items, extraClass = '') {
            this._actionMenuId = (this._actionMenuId || 0) + 1;
            const id = 'board-tools-' + this._actionMenuId;
            return `<span class="board-context ${extraClass}">
                <button type="button" class="board-context-trigger board-gear" popovertarget="${id}" aria-controls="${id}" aria-expanded="false" aria-label="${escapeHTML(label)}" title="${escapeHTML(label)}"><svg class="board-icon" aria-hidden="true"><use href="#bi-settings"/></svg></button>
                <span class="board-context-pop" id="${id}" role="group" aria-label="${escapeHTML(label)}" popover="auto">${items}</span>
            </span>`;
        },

        renderOrgChartView() {
            const roots = this.buildOrgTree();
            const allNames = this.getAllOrgNames();
            const departmentCount = allNames.filter(name => this.isBusinessDept(name)).length;
            const admin = this.isSpecialAdmin();
            const renderNode = node => {
                const name = escapeHTML(node.name);
                const children = node.children || [];
                const closed = this._orgClosed?.has(node.name);
                return `<li>
                    <div class="structure-node-row">
                        ${children.length ? `<button class="structure-branch" aria-label="${closed ? '展开' : '折叠'} ${name}" aria-expanded="${!closed}" onclick="app.toggleOrgBranch(this)">${closed ? '›' : '⌄'}</button>` : '<span class="structure-leaf"></span>'}
                        <button class="structure-node" title="${name}" data-org-node="${name}" onclick="app.inspectOrgNode(this.dataset.orgNode,true)">
                            <span>${name}</span><small>${this.isBusinessDept(node.name) ? '业务部门' : '组织单元'}</small>
                        </button>
                    </div>
                    ${children.length ? `<ul ${closed ? 'hidden' : ''}>${children.map(renderNode).join('')}</ul>` : ''}
                </li>`;
            };
            this._orgMap?.dispose();
            const icon = id => `<svg class="board-icon" aria-hidden="true"><use href="#bi-${id}"/></svg>`;
            const mode = this._orgMode || 'graph';
            document.getElementById('mainContent').innerHTML = `
                <section class="structure-workspace org-workspace" data-org-mode="${mode}" data-pane="${mode === 'list' && this._structureState?.pane === 'detail' ? 'detail' : 'list'}">
                    <div class="org-workbar">
                        <div class="org-count">${icon('organization')}<span><b>${allNames.length}</b> 个节点</span><span>${departmentCount} 个业务部门</span></div>
                        ${admin ? this.contextActions('组织操作', `
                            <button onclick="app.addOrgUnit()">新增组织单元</button>
                            <button onclick="app.openOrgSettingsModal()">快捷设置</button>
                            <button onclick="app.openDeptTransferModal()">内容转移</button>
                            <button onclick="app.save({manual:true})">保存到服务器</button>`) : ''}
                    </div>
                    <div class="structure-split org-split${mode === 'list' ? ' board-record-workspace' : ''}">
                        <section class="structure-panel structure-master org-map-panel${mode === 'list' ? ' board-record-browser' : ''}">
                            <header><div class="org-mode-switch" role="group" aria-label="组织呈现方式">
                                <button type="button" data-org-mode="graph" aria-pressed="${mode === 'graph'}" onclick="app.setOrgMode('graph')">${icon('organization')}关系图</button>
                                <button type="button" data-org-mode="list" aria-pressed="${mode === 'list'}" onclick="app.setOrgMode('list')">${icon('list')}目录</button>
                            </div>
                                ${roots.length ? this.contextActions('关系图工具', `
                                    <output id="orgMapScale" aria-label="当前缩放比例">100%</output>
                                    <button type="button" data-keep-open aria-label="放大关系图" onclick="app._orgMap.zoom(0.15)">放大</button>
                                    <button type="button" data-keep-open aria-label="缩小关系图" onclick="app._orgMap.zoom(-0.15)">缩小</button>
                                    <button type="button" aria-label="还原关系图缩放" onclick="app._orgMap.reset()">还原 100%</button>
                                    <button type="button" aria-label="适配全图" onclick="app._orgMap.zoom(0)">适配全图</button>`, 'org-map-controls') : ''}
                                ${this.contextActions('组织目录工具', `<button type="button" data-keep-open aria-label="放大组织树" onclick="app.zoomOrgTree(0.15)">放大</button><button type="button" data-keep-open aria-label="缩小组织树" onclick="app.zoomOrgTree(-0.15)">缩小</button><button type="button" aria-label="还原组织树缩放" onclick="app.zoomOrgTree(0)">还原 <output id="orgZoomLabel"></output></button>`, 'org-list-options')}
                            </header>
                            <div class="org-graph-container" ${mode !== 'graph' ? 'hidden':''}>
                                <div class="org-graph-viewport" id="orgGraphViewport" tabindex="0" role="group" aria-label="组织关系图，选择节点查看详情">
                                    <div class="org-graph-paper" ${roots.length ? '' : 'hidden'}><div class="org-graph-scene"></div></div>
                                    ${roots.length ? '' : '<p class="structure-empty">暂无组织关系</p>'}
                                </div>

                            </div>
                            <div class="org-list-container" ${mode !== 'list' ? 'hidden':''}>
                                
                                <div class="structure-tree-scroll structure-list-scroll">
                                    <ul class="structure-tree" id="orgTreeInner">${roots.map(renderNode).join('')}</ul>
                                    ${roots.length ? '' : '<div class="structure-empty">暂无组织单元</div>'}
                                </div>
                            </div>
                        </section>
                        <section class="structure-panel structure-detail-pane${mode === 'list' ? ' board-record-inspector' : ''}" id="orgNodeDetails" aria-label="节点详情"></section>
                    </div>
                </section>`;
            const viewport = document.getElementById('orgGraphViewport');
            this._orgMap = window.createOrganizationMap(viewport, roots, this.data.arch || [], name => this.inspectOrgNode(name,true), this._structureState);
            this.zoomOrgTree(null);
            if (!roots.length) document.querySelector('.structure-workspace').dataset.pane = 'list';
            this.inspectOrgNode(allNames.includes(this._inspectedOrg) ? this._inspectedOrg : roots[0]?.name);
            document.querySelector('.structure-tree-scroll').scrollTop = this._structureState?.listScroll || 0;
        },

        toggleOrgBranch(button) {
            const list = button.closest('li').querySelector(':scope > ul');
            list.hidden = !list.hidden;
            const name = button.nextElementSibling.dataset.orgNode;
            if (list.hidden) this._orgClosed.add(name); else this._orgClosed.delete(name);
            button.setAttribute('aria-expanded', String(!list.hidden));
            button.setAttribute('aria-label', (list.hidden ? '展开 ' : '折叠 ') + button.nextElementSibling.dataset.orgNode);
            button.textContent = list.hidden ? '›' : '⌄';
        },

        setOrgMode(mode) {
            this._orgMode = mode;
            const workspace = document.querySelector('.org-workspace');
            workspace.dataset.orgMode = mode;
            if (mode === 'graph') workspace.dataset.pane = 'list';
            workspace.querySelector('.org-split').classList.toggle('board-record-workspace',mode === 'list');
            workspace.querySelector('.org-map-panel').classList.toggle('board-record-browser',mode === 'list');
            workspace.querySelector('#orgNodeDetails').classList.toggle('board-record-inspector',mode === 'list');
            workspace.querySelector('.org-graph-container').hidden = mode !== 'graph';
            workspace.querySelector('.org-list-container').hidden = mode !== 'list';
            workspace.querySelectorAll('button[data-org-mode]').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.orgMode === mode));
            });
            const back = workspace.querySelector('.structure-list-back');
            if (back) back.textContent = mode === 'graph' ? '‹ 返回关系图' : '‹ 返回组织列表';
        },

        zoomOrgTree(delta) {
            const current = this._orgChartScale || 1;
            const scale = delta === null ? current : delta === 0 ? 1 : Math.min(3, Math.max(0.3, current + delta));
            this._orgChartScale = scale;
            document.getElementById('orgTreeInner').style.zoom = scale;
            document.getElementById('orgZoomLabel').textContent = Math.round(scale * 100) + '%';
        },

        inspectOrgNode(name, reveal = false) {
            this._inspectedOrg = name;
            this._orgMap?.select(name);
            const detail = document.getElementById('orgNodeDetails');
            const buttons = document.querySelectorAll('[data-org-node]');
            buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.orgNode === name)));
            if (!name) { detail.innerHTML = '<header><h3>节点详情</h3></header><div class="structure-empty">暂无可查看的节点</div>'; return; }
            const org = this.getDeptOrg(name);
            const biz = this.isBusinessDept(name);
            const safeName = escapeHTML(name);
            const modules = this.data.arch.filter(m => m.dept === name);
            const children = this.getAllOrgNames().filter(n => this.getDeptOrg(n).parent === name);
            const linked = (item, attribute, method, count) => `<button class="structure-link-row" title="${escapeHTML(count.label)}" ${attribute}="${escapeHTML(item)}" onclick="${method}"><span>${escapeHTML(count.label)}</span><small>${escapeHTML(count.detail)} ›</small></button>`;
            detail.innerHTML = `<button class="structure-list-back" onclick="app.returnToStructureList(this)">‹ ${this._orgMode === 'graph' ? '返回关系图' : '返回组织列表'}</button><header><h3 class="structure-node-title"><strong title="${safeName}">${safeName}</strong><span>${biz ? '业务部门' : '组织单元'}</span></h3>${this.isSpecialAdmin() ? this.contextActions('节点操作',`<button data-name="${safeName}" onclick="app.renameOrgNode(this.dataset.name)">修改${biz ? '部门' : '组织'}名称</button><button data-name="${safeName}" onclick="app.setDeptLevel(this.dataset.name)">调整组织关系</button><button data-name="${safeName}" onclick="app.removeOrgUnit(this.dataset.name)">删除${biz ? '部门' : '组织单元'}</button>`) : ''}</header>
                <div class="structure-detail">
                    <dl><div><dt>层级</dt><dd>${['一级','二级','三级','四级'][(org.level || 1) - 1] || '未分级'}</dd></div><div><dt>上级</dt><dd title="${escapeHTML(org.parent || '无')}">${escapeHTML(org.parent || '无')}</dd></div></dl>
                    ${biz ? `<button class="btn btn-primary btn-small" data-name="${safeName}" onclick="app.selectDept(this.dataset.name)">进入部门业务架构</button>` : ''}
                </div>
                ${children.length ? `<div class="org-related"><h4>直属组织</h4><div>${children.map(n => linked(n, 'data-name', 'app.inspectOrgNode(this.dataset.name,true)', { label:n, detail:this.isBusinessDept(n) ? '业务部门' : '组织单元' })).join('')}</div></div>` : ''}
                ${biz ? `<div class="org-related"><h4>业务模块</h4><div>${modules.map(m => linked(m.id, 'data-id', 'app.navigateToProcess(this.dataset.id,null)', { label:m.l1, detail:`${(m.subs || []).length} 个流程` })).join('') || '<div class="structure-empty">暂无业务模块</div>'}</div></div>` : ''}`;
            if (this._orgMode === 'list') this.showStructureDetail(detail, reveal);
        },

        openOrgSettingsModal() {
            const modal = document.getElementById('appModal');
            const title = document.getElementById('modalTitle');
            const body = document.getElementById('modalFormContainer');
            if (!modal || !title || !body) return;
            const lvlNames = ['','一级','二级','三级','四级'];
            const allNames = this.getAllOrgNames().sort((a,b) => {
                const la = (this.getDeptOrg(a).level||1), lb = (this.getDeptOrg(b).level||1);
                return la - lb || a.localeCompare(b, 'zh-Hans-CN');
            });
            const dlId = 'orgSettingsDL_' + Date.now();
            const rows = allNames.map(d => {
                const org = this.getDeptOrg(d);
                const isBiz = this.isBusinessDept(d);
                const lvOpts = [1,2,3,4].map(v => `<option value="${v}" ${(org.level||1)===v?'selected':''}>${lvlNames[v]}</option>`).join('');
                return `<div class="org-settings-row">
                    <div class="org-settings-name">
                        <strong>${escapeHTML(d)}</strong>
                    </div>
                    <select class="form-select" aria-label="${escapeHTML(d)}层级" data-name="${escapeHTML(d)}" onchange="app.quickSetOrg(this.dataset.name,'level',parseInt(this.value,10))">${lvOpts}</select>
                    <select class="form-select" aria-label="${escapeHTML(d)}类型" data-name="${escapeHTML(d)}" onchange="app.quickSetOrg(this.dataset.name,'kind',this.value)">
                        <option value="dept" ${isBiz ? 'selected' : ''}>部门</option>
                        <option value="org" ${!isBiz ? 'selected' : ''}>组织</option>
                    </select>
                    <input type="text" class="form-input" aria-label="${escapeHTML(d)}上级" list="${dlId}" value="${escapeHTML(org.parent)}" placeholder="上级部门" data-name="${escapeHTML(d)}" onchange="app.quickSetOrg(this.dataset.name,'parent',this.value.trim())">
                </div>`;
            }).join('');
            title.innerText = '组织快捷设置';
            modal.classList.remove('wide-modal', 'guide-modal', 'org-transfer-modal', 'plan-report-wide-modal');
            modal.classList.add('org-settings-modal');
            modal.style.height = 'auto';
            body.style.display = 'block';
            body.innerHTML = `
                <datalist id="${dlId}">${allNames.map(d => `<option value="${escapeHTML(d)}">`).join('')}</datalist>
                <p class="org-modal-hint">修改后自动保存。新上级将创建为组织单元。</p>
                <div class="org-settings-grid">
                    <div class="org-settings-head"><span>名称</span><span>层级</span><span>类型</span><span>上级</span></div>
                    ${rows || '<div class="org-empty">暂无组织单元</div>'}
                </div>
            `;
            document.getElementById('modalFooter').innerHTML = `
                <button class="btn btn-primary" onclick="document.getElementById('appModal').close();app.renderOrgChartView();">完成</button>
            `;
            modal.showModal();
        },

        openDeptTransferModal() {
            const modal = document.getElementById('appModal');
            const title = document.getElementById('modalTitle');
            const body = document.getElementById('modalFormContainer');
            if (!modal || !title || !body) return;
            const sourceDefault = this.currentDept && this.data.depts.includes(this.currentDept)
                ? this.currentDept
                : (this.data.depts[0] || '');
            const allNames = this.getAllOrgNames().sort((a,b) => a.localeCompare(b, 'zh-Hans-CN'));
            title.innerText = '内容转移';
            modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'plan-report-wide-modal');
            modal.classList.add('org-transfer-modal');
            modal.style.height = 'auto';
            body.style.display = 'block';
            body.innerHTML = `
                <datalist id="orgTransferTargetDL">${allNames.map(d => `<option value="${escapeHTML(d)}">`).join('')}</datalist>
                <div class="org-transfer-grid">
                    <label class="form-group">
                        <span class="form-label">来源部门</span>
                        <select id="transferSourceDept" class="form-select" onchange="app._renderTransferPreview()">
                            ${this.data.depts.map(d => `<option value="${escapeHTML(d)}" ${d === sourceDefault ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="form-group">
                        <span class="form-label">目标部门 / 二级部门</span>
                        <input id="transferTargetDept" class="form-input" list="orgTransferTargetDL" placeholder="例如：行政部" onchange="app._renderTransferPreview()">
                    </label>
                </div>
                <div id="transferPreview" class="org-transfer-preview"></div>
            `;
            document.getElementById('modalFooter').innerHTML = `
                <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button>
                <button class="btn btn-primary" onclick="app.executeDeptTransfer()">确认转移</button>
            `;
            modal.showModal();
            setTimeout(() => this._renderTransferPreview(), 0);
        },

        _renderTransferPreview() {
            const source = document.getElementById('transferSourceDept')?.value || '';
            const target = document.getElementById('transferTargetDept')?.value.trim() || '';
            const box = document.getElementById('transferPreview');
            if (!box) return;
            const modules = (this.data.arch || []).filter(m => m.dept === source);
            const plans = (this.data.plans || []).filter(p => p.dept === source);
            const moduleRows = modules.map((m, idx) => {
                const subCount = Array.isArray(m.subs) ? m.subs.length : 0;
                const dccCount = this.countDccFiles(m) + (Array.isArray(m.subs) ? m.subs.reduce((sum, s) => sum + this.countDccFiles(s), 0) : 0);
                return `<label class="org-transfer-item">
                    <input type="checkbox" class="transfer-module-check" value="${escapeHTML(String(m.id))}" checked>
                    <span>
                        <strong>${escapeHTML(m.l1 || `模块 ${idx + 1}`)}</strong>
                        <small>${subCount} 个流程，${dccCount} 份 DCC 文件</small>
                    </span>
                </label>`;
            }).join('');
            box.innerHTML = `
                <div class="org-transfer-summary">
                    <span>来源：${source ? escapeHTML(source) : '未选择'}</span>
                    <span>目标：${target ? escapeHTML(target) : '未填写'}</span>
                    <span>${modules.length} 个业务模块</span>
                    <span>${plans.length} 条月度计划</span>
                </div>
                <div class="org-transfer-section">
                    <div class="org-transfer-section-head">
                        <strong>业务模块 / 流程 / DCC 文件库</strong>
                        <button class="btn btn-outline btn-small" type="button" onclick="document.querySelectorAll('.transfer-module-check').forEach(i=>i.checked=true)">全选</button>
                    </div>
                    ${moduleRows || '<div class="org-transfer-empty">来源部门暂无业务模块。</div>'}
                </div>
                <label class="org-transfer-item">
                    <input type="checkbox" id="transferPlansCheck" ${plans.length ? 'checked' : ''}>
                    <span>
                        <strong>月度执行计划</strong>
                        <small>转移 ${plans.length} 条计划到目标部门</small>
                    </span>
                </label>
                <div class="org-transfer-warning">转移会修改所选内容的部门归属。附件本体不会移动，DCC 文件库会跟随所属模块或流程一起显示到目标部门。</div>
            `;
        },

        executeDeptTransfer() {
            const source = document.getElementById('transferSourceDept')?.value || '';
            const target = document.getElementById('transferTargetDept')?.value.trim() || '';
            if (!source || !target) return showToast('请选择来源部门并填写目标部门', 'error');
            if (source === target) return showToast('来源和目标不能相同', 'error');
            const moduleIds = Array.from(document.querySelectorAll('.transfer-module-check:checked')).map(i => String(i.value));
            const movePlans = !!document.getElementById('transferPlansCheck')?.checked;
            const moduleCount = moduleIds.length;
            const planCount = movePlans ? (this.data.plans || []).filter(p => p.dept === source).length : 0;
            if (!moduleCount && !planCount) return showToast('请选择至少一类要转移的内容', 'error');
            customConfirm("转移内容", `确认把 ${moduleCount} 个业务模块和 ${planCount} 条月度计划从「${source}」转移到「${target}」吗？`, async () => {
                try {
                    if (!this.data.depts.includes(target)) this.data.depts.push(target);
                    const sourceOrg = this.getDeptOrg(source);
                    if (!this.data.deptOrg[target]) {
                        this.data.deptOrg[target] = {
                            level: Math.min(4, Math.max(2, Number(sourceOrg.level || 1) + 1)),
                            parent: source,
                        };
                    }
                    this.data.deptOrg[target] = {
                        ...this.data.deptOrg[target],
                        businessEnabled: true
                    };
                    (this.data.arch || []).forEach(m => {
                        if (m.dept === source && moduleIds.includes(String(m.id))) m.dept = target;
                    });
                    if (movePlans) {
                        (this.data.plans || []).forEach(p => {
                            if (p.dept === source) p.dept = target;
                        });
                    }
                    const saveOk = await this.save({ manual: true, force: true, timeoutMs: 45000 });
                    if (saveOk === false) {
                        showToast(window.__specialSyncLastError || '转移已在本机完成，但同步服务器失败，请刷新确认', 'error');
                        return;
                    }
                    document.getElementById('appModal').close();
                    this.currentDept = target;
                    this.renderNav();
                    this.renderOrgChartView();
                    showToast('内容转移完成');
                } catch (err) {
                    console.error(err);
                    showToast('内容转移失败', 'error');
                }
            });
        },

        async quickSetOrg(deptName, field, value) {
            if (!this.data.deptOrg[deptName]) this.data.deptOrg[deptName] = { level: 1, parent: '' };
            if (field === 'kind') {
                if (value === 'dept') {
                    this.data.deptOrg[deptName].businessEnabled = true;
                    this.data.deptOrg[deptName].businessLocked = false;
                    if (!this.data.depts.includes(deptName)) this.data.depts.push(deptName);
                } else if (value === 'org') {
                    if (this.hasDeptContent(deptName)) {
                        showToast('该节点已有模块或计划，不能设为纯组织单元', 'error');
                        this.renderNav();
                        this.renderOrgChartView();
                        return;
                    }
                    this.data.deptOrg[deptName].businessEnabled = false;
                    this.data.deptOrg[deptName].businessLocked = true;
                    this.data.depts = this.data.depts.filter(d => d !== deptName);
                    if (this.currentDept === deptName) this.currentDept = this.data.depts[0] || null;
                }
                await this.save();
                this.renderNav();
                this.renderOrgChartView();
                return;
            }
            this.data.deptOrg[deptName][field] = value;
            if (field === 'level' && value === 1) this.data.deptOrg[deptName].parent = '';
            // 自动创建输入的上级部门（如果不存在）
            if (field === 'parent' && value && !this.data.depts.includes(value) && !this.data.deptOrg[value]) {
                const childLevel = this.data.deptOrg[deptName].level || 1;
                this.data.deptOrg[value] = { level: Math.max(1, childLevel - 1), parent: '', businessEnabled: false, businessLocked: true };
            }
            await this.save();
            this.renderNav();
            this.renderOrgChartView();
        },
        
        getDeptTodoCount(deptName) {
            let count = 0;
            if (Array.isArray(this.data.arch)) {
                this.data.arch.filter(m => m.dept === deptName).forEach(m => {
                    if (Array.isArray(m.subs)) { m.subs.forEach(s => { if (Array.isArray(s.todos)) { count += s.todos.filter(t => !t.done).length; } }); }
                });
            }
            return count;
        },

        jumpToOverviewTodo(deptName) {
            this.showOverview();
            setTimeout(() => {
                const el = document.getElementById(`todo-card-${deptName}`);
                if (el) {
                    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
                    const originalTrans = el.style.transition; el.style.transition = 'all 0.3s ease'; el.style.boxShadow = '0 0 0 4px var(--primary)';
                    setTimeout(() => { el.style.boxShadow = ''; el.style.transition = originalTrans; }, 1500);
                }
            }, 100);
        },

        planValue(p, keys, fallback = '') {
            for (const key of keys) {
                const value = p && p[key];
                if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim();
            }
            return fallback;
        },

        getPlanMonth(p) { return this.planValue(p, ['month', 'planMonth'], this.currentPlanMonth); },
        getPlanFileName(p) { return this.planValue(p, ['fileName', 'content', 'title'], '未命名文件'); },
        hasPlanFileName(p) { return !!this.planValue(p, ['fileName', 'content', 'title'], ''); },
        getPlanStatus(p) { return this.planValue(p, ['currentStatus', 'status'], '未开始'); },
        getPlanPriority(p) { return this.planValue(p, ['priority'], '普通'); },
        getPlanOwner(p) { return this.planValue(p, ['owner', 'responsible', 'assignee'], '-'); },
        formatPlanDate(value) { return String(value || '').slice(0, 10) || '-'; },

        getPlanTodoCount(plan) {
            const dept = String(plan?.dept || '').trim();
            if (!dept) return 0;
            return (this.data.arch || [])
                .filter(m => m.dept === dept)
                .flatMap(m => m.subs || [])
                .flatMap(s => s.todos || [])
                .filter(t => !t.done).length;
        },

        getPlanStageDefs() {
            return [
                { key: 'draft', label: '初稿', dueKeys: ['draftDue', 'dateSipoc'], actualKeys: ['draftActual', 'actSipoc', 'draftDoneAt'] },
                { key: 'review', label: '评审', dueKeys: ['reviewDue', 'dateDoc'], actualKeys: ['reviewActual', 'actDoc', 'reviewDoneAt'] },
                { key: 'release', label: '发文', dueKeys: ['releaseDue', 'datePub', 'dateFinal'], actualKeys: ['releaseActual', 'actPub', 'actFinal', 'publishDoneAt', 'releaseDoneAt'] },
                { key: 'training', label: '培训', dueKeys: ['trainingPlanDate', 'trainingDueDate', 'trainingDueTarget'], actualKeys: ['trainingActual', 'trainingDoneAt', 'trainingDue'] },
                { key: 'audit', label: '可稽核', dueKeys: ['auditDue', 'auditDueDate', 'auditPlanDate'], actualKeys: ['auditActual', 'auditableDoneAt', 'auditReadyDate'] },
            ];
        },

        parsePlanDate(value) {
            const raw = String(value || '').trim();
            if (!raw || raw === '-') return null;
            const normalized = raw.length <= 10 ? `${raw.slice(0, 10)}T00:00:00` : raw;
            const date = new Date(normalized);
            return Number.isNaN(date.getTime()) ? null : date;
        },

        formatPlanDateTime(value) {
            const date = this.parsePlanDate(value);
            if (!date) return '-';
            const pad = n => String(n).padStart(2, '0');
            return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
        },

        getPlanStageDate(plan, keys) {
            for (const key of keys) {
                const value = plan && plan[key];
                if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim();
            }
            return '';
        },

        isPlanStageDone(plan, stage) {
            return !!this.getPlanStageDate(plan, stage.actualKeys);
        },

        getPlanStageState(plan, stage, today = new Date()) {
            const dueRaw = this.getPlanStageDate(plan, stage.dueKeys);
            const actualRaw = this.getPlanStageDate(plan, stage.actualKeys);
            const due = this.parsePlanDate(dueRaw);
            const actual = this.parsePlanDate(actualRaw);
            if (due) due.setHours(23, 59, 59, 999);
            const done = !!actualRaw;
            const hasDue = !!due;
            const onTime = done && !!actual && !!due && actual.getTime() <= due.getTime();
            const lateDone = done && !!actual && !!due && actual.getTime() > due.getTime();
            const overdue = !done && !!due && due.getTime() < today.getTime();
            return {
                dueRaw,
                actualRaw,
                done,
                hasDue,
                onTime,
                lateDone,
                overdue,
                missing: !done,
            };
        },

        isPlanStageOverdue(plan, stage, today = new Date()) {
            return this.getPlanStageState(plan, stage, today).overdue;
        },

        isPlanStageOnTime(plan, stage) {
            return this.getPlanStageState(plan, stage).onTime;
        },

        getPlanSubmittedDate(plan) {
            const raw = this.planValue(plan, ['submittedAt', 'createdAt', 'createdTime', 'updatedAt', 'updatedTime']);
            const parsed = this.parsePlanDate(raw);
            if (parsed) return parsed;
            const idNum = Number(plan && plan.id);
            if (Number.isFinite(idNum) && idNum > 946684800000) {
                const date = new Date(idNum);
                if (!Number.isNaN(date.getTime())) return date;
            }
            return null;
        },

        getPlanCollectionDeadline(month) {
            const safeMonth = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : formatLocalDate(new Date()).slice(0, 7);
            const deadline = new Date(`${safeMonth}-03T23:59:59`);
            return Number.isNaN(deadline.getTime()) ? null : deadline;
        },

        getPlanDeptScope() {
            if (this.currentPlanDept) return [this.currentPlanDept];
            return (this.data.depts || []).filter(Boolean);
        },

        getMonthScopedPlans() {
            const deptScope = new Set(this.getPlanDeptScope());
            return (this.data.plans || []).filter(p => {
                if (this.currentPlanMonth && this.getPlanMonth(p) !== this.currentPlanMonth) return false;
                if (deptScope.size && !deptScope.has(p.dept)) return false;
                return true;
            });
        },

        getPlanReportModes(report = null) {
            const nodes = report && Array.isArray(report.timelineNodes) && report.timelineNodes.length
                ? report.timelineNodes
                : [{ key: 'collection', label: '计划收集' }, ...this.getPlanStageDefs()];
            return [{ key: 'all', label: '全部' }, ...nodes.map(node => ({ key: node.key, label: node.label }))];
        },

        setPlanReportMode(mode) {
            const validModes = this.getPlanReportModes().map(item => item.key);
            this.currentPlanReportMode = validModes.includes(mode) ? mode : 'all';
            this.refreshPlanCompletionReport();
        },

        getPlanReportSelectedDepts() {
            const legacyDept = this.currentPlanReportDept ? [this.currentPlanReportDept] : [];
            const selected = Array.isArray(this.currentPlanReportDepts) ? this.currentPlanReportDepts : legacyDept;
            const valid = new Set((this.data.depts || []).filter(Boolean));
            return selected.filter(dept => valid.has(dept));
        },

        getPlanReportDeptLabel(report = null) {
            const selected = report && Array.isArray(report.selectedDepts) ? report.selectedDepts : this.getPlanReportSelectedDepts();
            if (!selected.length) return '全部部门';
            if (selected.length === 1) return selected[0];
            const preview = selected.slice(0, 3).join('、');
            return selected.length > 3 ? `${selected.length} 个部门：${preview}...` : `${selected.length} 个部门：${preview}`;
        },

        getPlanReportAvailableMonths() {
            const months = new Set([this.currentPlanMonth || formatLocalDate(new Date()).slice(0, 7)]);
            (this.data.plans || []).forEach(plan => {
                const month = this.getPlanMonth(plan);
                if (/^\d{4}-\d{2}$/.test(String(month || ''))) months.add(month);
            });
            return [...months].sort();
        },

        getPlanReportSelectedMonths() {
            const available = new Set(this.getPlanReportAvailableMonths());
            const selected = Array.isArray(this.currentPlanReportMonths) ? this.currentPlanReportMonths : [];
            const valid = selected.filter(month => available.has(month));
            if (valid.length) return valid;
            const fallback = this.currentPlanMonth || formatLocalDate(new Date()).slice(0, 7);
            return available.has(fallback) ? [fallback] : [...available].slice(-1);
        },

        getPlanReportMonthLabel(report = null) {
            const months = report && Array.isArray(report.months) ? report.months : this.getPlanReportSelectedMonths();
            if (!months.length) return '-';
            if (months.length === 1) return `${months[0].slice(0, 4)}年${months[0].slice(5)}月`;
            const preview = months.slice(0, 3).map(month => `${month.slice(0, 4)}年${month.slice(5)}月`).join('、');
            return months.length > 3 ? `${months.length} 个月：${preview}...` : preview;
        },

        getPlanReportPendingMonths(fallbackMonths = null) {
            const available = new Set(this.getPlanReportAvailableMonths());
            const source = Array.isArray(this.currentPlanReportPendingMonths) && this.currentPlanReportPendingMonths.length
                ? this.currentPlanReportPendingMonths
                : (Array.isArray(fallbackMonths) && fallbackMonths.length ? fallbackMonths : this.getPlanReportSelectedMonths());
            const valid = [...new Set(source)].filter(month => available.has(month)).sort();
            return valid.length ? valid : this.getPlanReportSelectedMonths();
        },

        togglePlanReportMonth(month) {
            if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return;
            const available = new Set(this.getPlanReportAvailableMonths());
            if (!available.has(month)) return;
            const selected = this.getPlanReportPendingMonths();
            if (selected.includes(month)) {
                this.currentPlanReportPendingMonths = selected.length > 1 ? selected.filter(item => item !== month) : selected;
            } else {
                this.currentPlanReportPendingMonths = [...selected, month].sort();
            }
            this.updatePlanReportMonthDraftUI();
        },

        updatePlanReportMonthDraftUI() {
            const pending = this.getPlanReportPendingMonths();
            const pendingSet = new Set(pending);
            document.querySelectorAll('.wp-month-options button[data-month]').forEach(button => {
                const selected = pendingSet.has(button.dataset.month);
                button.classList.toggle('active', selected);
                button.dataset.selected = selected ? 'true' : 'false';
            });
            const count = document.querySelector('.wp-month-draft-count');
            if (count) count.textContent = `${pending.length}个月`;
        },

        cancelPlanReportMonths() {
            this.currentPlanReportPendingMonths = [...this.getPlanReportSelectedMonths()];
            this.updatePlanReportMonthDraftUI();
            const menu = document.querySelector('.wp-month-menu');
            if (menu) menu.removeAttribute('open');
        },

        applyPlanReportMonths() {
            const selected = this.getPlanReportPendingMonths();
            this.currentPlanReportMonths = [...selected];
            this.currentPlanReportMode = 'all';
            const menu = document.querySelector('.wp-month-menu');
            if (menu) menu.removeAttribute('open');
            this.refreshPlanCompletionReport();
        },

        getPlanReportPendingDepts(fallbackDepts = null) {
            const valid = new Set((this.data.depts || []).filter(Boolean));
            const source = Array.isArray(this.currentPlanReportPendingDepts)
                ? this.currentPlanReportPendingDepts
                : (Array.isArray(fallbackDepts) ? fallbackDepts : this.getPlanReportSelectedDepts());
            return [...new Set(source)].filter(dept => valid.has(dept));
        },

        togglePlanReportDeptDraft(dept) {
            const valid = new Set((this.data.depts || []).filter(Boolean));
            if (dept && !valid.has(dept)) return;
            if (!dept) {
                this.currentPlanReportPendingDepts = [];
            } else {
                const selected = this.getPlanReportPendingDepts();
                this.currentPlanReportPendingDepts = selected.includes(dept)
                    ? selected.filter(item => item !== dept)
                    : [...selected, dept];
            }
            this.updatePlanReportDeptDraftUI();
        },

        updatePlanReportDeptDraftUI() {
            const pending = this.getPlanReportPendingDepts();
            const pendingSet = new Set(pending);
            document.querySelectorAll('.wp-dept-options button[data-dept]').forEach(button => {
                const selected = pendingSet.has(button.dataset.dept);
                button.classList.toggle('active', selected);
                button.dataset.selected = selected ? 'true' : 'false';
            });
            const allButton = document.querySelector('.wp-dept-options button[data-all="true"]');
            if (allButton) {
                const allSelected = pending.length === 0;
                allButton.classList.toggle('active', allSelected);
                allButton.dataset.selected = allSelected ? 'true' : 'false';
            }
            const count = document.querySelector('.wp-dept-draft-count');
            if (count) count.textContent = pending.length ? `${pending.length}个部门` : '全部部门';
        },

        cancelPlanReportDepts() {
            this.currentPlanReportPendingDepts = [...this.getPlanReportSelectedDepts()];
            this.updatePlanReportDeptDraftUI();
            const menu = document.querySelector('.wp-dept-menu');
            if (menu) menu.removeAttribute('open');
        },

        applyPlanReportDepts() {
            const selected = this.getPlanReportPendingDepts();
            this.currentPlanReportDepts = [...selected];
            this.currentPlanReportDept = selected[0] || '';
            this.currentPlanReportMode = 'all';
            const menu = document.querySelector('.wp-dept-menu');
            if (menu) menu.removeAttribute('open');
            this.refreshPlanCompletionReport();
        },

        capturePlanReportDeptScroll() {
            const chips = document.querySelector('.wp-dept-control .plan-report-chips');
            if (chips) this.currentPlanReportDeptScrollLeft = chips.scrollLeft || 0;
        },

        restorePlanReportDeptScroll() {
            const chips = document.querySelector('.wp-dept-control .plan-report-chips');
            if (!chips) return;
            const left = Number(this.currentPlanReportDeptScrollLeft || 0);
            requestAnimationFrame(() => {
                chips.scrollLeft = left;
            });
        },

        setPlanReportDept(dept) {
            this.capturePlanReportDeptScroll();
            if (!Array.isArray(this.currentPlanReportDepts)) {
                this.currentPlanReportDepts = this.currentPlanReportDept ? [this.currentPlanReportDept] : [];
            }
            if (!dept) {
                this.currentPlanReportDepts = [];
            } else if (this.currentPlanReportDepts.includes(dept)) {
                this.currentPlanReportDepts = this.currentPlanReportDepts.filter(item => item !== dept);
            } else {
                this.currentPlanReportDepts = [...this.currentPlanReportDepts, dept];
            }
            this.currentPlanReportDept = this.currentPlanReportDepts[0] || '';
            this.refreshPlanCompletionReport();
        },

        setPlanReportMonth(month) {
            if (/^\d{4}-\d{2}$/.test(String(month || ''))) {
                this.currentPlanMonth = month;
                this.currentPlanReportMonths = [month];
                this.currentPlanReportMode = 'all';
                this.refreshPlanCompletionReport();
            }
        },

        async refreshPlanReportData() {
            try {
                const res = await fetch('/api/special-board', { method: 'GET', credentials: 'include', cache: 'no-store' });
                const json = await res.json().catch(() => ({}));
                if (!res.ok || !json || !json.data) throw new Error(json.message || '刷新失败');
                const data = window.boardOrgNames.presentBoard(json.data);
                this.data.depts = Array.isArray(data.depts) ? data.depts : [];
                this.data.arch = Array.isArray(data.arch) ? data.arch : [];
                this.data.overviewNotes = data.notes || { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' };
                this.data.plans = Array.isArray(data.plans) ? data.plans : [];
                this.data.deptOrg = data.deptOrg || {};
                this.renderNav();
                this.refreshPlanCompletionReport();
                showToast('报表数据已刷新');
            } catch (err) {
                showToast(err.message || '刷新数据失败', 'error');
            }
        },

        exportPlanCompletionReport() {
            const report = this.calculatePlanCompletionReport();
            const activeNode = this.getActivePlanReportNode(report);
            const rows = activeNode
                ? this.getPlanReportDeptRows(report, activeNode).map(row => ({
                    scope: activeNode.label,
                    dept: row.dept,
                    planTotal: row.plan.total,
                    planProvided: row.plan.provided,
                    planOnTime: row.plan.onTime,
                    planMissing: row.plan.missing,
                    planLate: row.plan.late,
                    actualTotal: row.actual.total,
                    actualDone: row.actual.done,
                    actualOnTime: row.actual.onTime,
                    actualMissing: row.actual.missing,
                    actualLate: Number(row.actual.lateDone || 0) + Number(row.actual.overdue || 0),
                }))
                : (report.timelineNodes || []).map(node => ({
                    scope: node.label,
                    dept: this.getPlanReportDeptLabel(report),
                    planTotal: node.plan.total,
                    planProvided: node.plan.provided,
                    planOnTime: node.plan.onTime,
                    planMissing: node.plan.missing,
                    planLate: node.plan.late,
                    actualTotal: node.actual.total,
                    actualDone: node.actual.done,
                    actualOnTime: node.actual.onTime,
                    actualMissing: node.actual.missing,
                    actualLate: Number(node.actual.lateDone || 0) + Number(node.actual.overdue || 0),
                }));
            const header = ['月份', '范围', '部门', '应收/应填', '已收/已填', '按时收集', '未收/未填', '逾期收集', '应完成', '已完成', '按时完成', '未完成', '逾期/超期'];
            const csvEscape = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
            const body = rows.map(row => [
                report.monthLabel || report.month,
                row.scope,
                row.dept,
                row.planTotal,
                row.planProvided,
                row.planOnTime,
                row.planMissing,
                row.planLate,
                row.actualTotal,
                row.actualDone,
                row.actualOnTime,
                row.actualMissing,
                row.actualLate,
            ].map(csvEscape).join(',')).join('\n');
            const blob = new Blob([`\ufeff${header.map(csvEscape).join(',')}\n${body}`], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `计划完成报表-${String(report.monthLabel || report.month).replace(/[\\/:*?"<>|]/g, '-')}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        },

        refreshPlanCompletionReport() {
            const modal = document.getElementById('appModal');
            const body = document.getElementById('modalFormContainer');
            if (modal && modal.open && body && body.querySelector('.plan-report-shell')) {
                this.renderPlanCompletionReportBody();
            }
        },

        calculatePlanCompletionReport(options = {}) {
            const selectedMonths = Array.isArray(options.months) && options.months.length
                ? options.months.filter(month => /^\d{4}-\d{2}$/.test(String(month || ''))).sort()
                : this.getPlanReportSelectedMonths();
            const months = selectedMonths.length ? selectedMonths : [this.currentPlanMonth || formatLocalDate(new Date()).slice(0, 7)];
            const monthSet = new Set(months);
            const month = months[months.length - 1] || this.currentPlanMonth || formatLocalDate(new Date()).slice(0, 7);
            const monthLabel = this.getPlanReportMonthLabel({ months });
            const deadline = null;
            const today = new Date();
            const allDepts = (this.data.depts || []).filter(Boolean);
            const optionDepts = Array.isArray(options.depts)
                ? options.depts.filter(Boolean)
                : (options.dept ? [options.dept] : null);
            const selectedDepts = optionDepts !== null ? optionDepts : this.getPlanReportSelectedDepts();
            const deptScope = selectedDepts.length ? allDepts.filter(dept => selectedDepts.includes(dept)) : allDepts;
            const deptScopeSet = new Set(deptScope);
            const monthPlans = (this.data.plans || []).filter(p => {
                if (!monthSet.has(this.getPlanMonth(p))) return false;
                if (deptScopeSet.size && !deptScopeSet.has(p.dept)) return false;
                return true;
            });
            const filteredPlans = monthPlans
                .filter(plan => this.hasPlanFileName(plan))
                .sort((a, b) => String(a.dept || '').localeCompare(String(b.dept || ''), 'zh-Hans-CN'));
            const stages = this.getPlanStageDefs();
            const pct = (done, total) => total > 0 ? Math.round((done / total) * 100) : 0;
            const makePlanMetric = (total, provided, onTime) => {
                const safeProvided = Math.min(provided, total);
                const safeOnTime = Math.min(onTime, safeProvided);
                return {
                    total,
                    provided: safeProvided,
                    onTime: safeOnTime,
                    late: Math.max(safeProvided - safeOnTime, 0),
                    missing: Math.max(total - safeProvided, 0),
                    rate: pct(safeProvided, total),
                    onTimeRate: pct(safeOnTime, total),
                };
            };
            const formatDeptMonthLabel = (dept, targetMonth) => {
                if (months.length <= 1) return dept;
                return `${dept} · ${targetMonth.slice(5)}月`;
            };
            const makeActualMetric = (total, done, onTime, lateDone = 0, overdue = 0) => {
                const safeDone = Math.min(done, total);
                const safeOnTime = Math.min(onTime, safeDone);
                return {
                    total,
                    done: safeDone,
                    onTime: safeOnTime,
                    lateDone,
                    overdue,
                    missing: Math.max(total - safeDone, 0),
                    rate: pct(safeDone, total),
                    onTimeRate: pct(safeOnTime, total),
                };
            };
            const formatPlanCollectionLabel = (plan, index = 0) => {
                const planMonth = this.getPlanMonth(plan);
                const monthText = months.length <= 1 ? '' : ` · ${String(planMonth || '').slice(5)}月`;
                const name = this.hasPlanFileName(plan) ? this.getPlanFileName(plan) : `未填写文件名称 #${index + 1}`;
                return `${plan.dept || '-'}${monthText} · ${name}`;
            };

            const deptRows = deptScope.map(dept => {
                const deptRawPlans = monthPlans.filter(p => p.dept === dept);
                const deptPlans = filteredPlans.filter(p => p.dept === dept);
                const collectionItems = deptRawPlans.map((plan, index) => {
                    const targetMonth = this.getPlanMonth(plan);
                    const submitted = this.hasPlanFileName(plan);
                    return {
                        month: targetMonth,
                        submitted,
                        label: formatPlanCollectionLabel(plan, index),
                        deptMonthLabel: formatDeptMonthLabel(dept, targetMonth),
                        fileCount: submitted ? 1 : 0,
                        fileLabels: submitted ? [formatPlanCollectionLabel(plan, index)] : [],
                    };
                });
                const submittedCount = collectionItems.filter(item => item.submitted).length;
                const missingCollection = collectionItems.filter(item => !item.submitted);
                const submittedCollection = collectionItems.filter(item => item.submitted);
                const stageMetrics = {};

                stages.forEach(stage => {
                    const states = deptPlans.map(plan => this.getPlanStageState(plan, stage, today));
                    const planProvided = states.filter(s => s.hasDue).length;
                    const planOnTime = planProvided;
                    const actualDone = states.filter(s => s.done).length;
                    const actualOnTime = states.filter(s => s.onTime).length;
                    const lateDone = states.filter(s => s.lateDone).length;
                    const overdue = states.filter(s => s.overdue).length;
                    stageMetrics[stage.key] = {
                        plan: makePlanMetric(deptPlans.length, planProvided, planOnTime),
                        actual: makeActualMetric(deptPlans.length, actualDone, actualOnTime, lateDone, overdue),
                    };
                });

                const collectionPlan = makePlanMetric(collectionItems.length, submittedCount, submittedCount);
                const collectionActual = makeActualMetric(collectionItems.length, submittedCount, submittedCount, 0, 0);
                const stagePlanTotals = Object.values(stageMetrics).reduce((sum, metric) => ({
                    total: sum.total + metric.plan.total,
                    provided: sum.provided + metric.plan.provided,
                    onTime: sum.onTime + metric.plan.onTime,
                }), { total: 0, provided: 0, onTime: 0 });
                const stageActualTotals = Object.values(stageMetrics).reduce((sum, metric) => ({
                    total: sum.total + metric.actual.total,
                    done: sum.done + metric.actual.done,
                    onTime: sum.onTime + metric.actual.onTime,
                    lateDone: sum.lateDone + metric.actual.lateDone,
                    overdue: sum.overdue + metric.actual.overdue,
                }), { total: 0, done: 0, onTime: 0, lateDone: 0, overdue: 0 });
                const planSummary = makePlanMetric(
                    collectionPlan.total + stagePlanTotals.total,
                    collectionPlan.provided + stagePlanTotals.provided,
                    collectionPlan.onTime + stagePlanTotals.onTime
                );
                const actualSummary = makeActualMetric(
                    collectionActual.total + stageActualTotals.total,
                    collectionActual.done + stageActualTotals.done,
                    collectionActual.onTime + stageActualTotals.onTime,
                    collectionActual.lateDone + stageActualTotals.lateDone,
                    collectionActual.overdue + stageActualTotals.overdue
                );

                return {
                    dept,
                    submitted: collectionItems.length > 0 && missingCollection.length === 0,
                    submittedAt: null,
                    onTime: collectionItems.length > 0 && missingCollection.length === 0,
                    late: false,
                    collectionOverdue: false,
                    collectionSubmittedLabels: submittedCollection.map(item => item.label),
                    collectionMissingLabels: missingCollection.map(item => item.label),
                    collectionLateLabels: [],
                    planCount: deptPlans.length,
                    collectionPlan,
                    collectionActual,
                    stageMetrics,
                    expectedNodes: actualSummary.total,
                    completedNodes: actualSummary.done,
                    onTimeNodes: actualSummary.onTime,
                    lateNodes: actualSummary.lateDone + actualSummary.overdue,
                    missingNodes: actualSummary.missing,
                    completionRate: actualSummary.rate,
                    onTimeRate: actualSummary.onTimeRate,
                    planSummary,
                    actualSummary,
                };
            });

            const expected = deptRows.reduce((sum, row) => sum + row.collectionPlan.total, 0);
            const submitted = deptRows.reduce((sum, row) => sum + row.collectionPlan.provided, 0);
            const onTime = submitted;
            const late = 0;
            const missing = Math.max(expected - submitted, 0);
            const collectionOverdue = 0;
	            const collectionNode = {
	                key: 'collection',
	                label: '计划收集',
	                entity: '计划项',
                total: expected,
                done: submitted,
                onTime,
                lateDone: late,
                overdue: collectionOverdue,
                missing,
                rate: pct(submitted, expected),
                onTimeRate: pct(onTime, expected),
                hint: '填写文件名称即收集',
                plan: makePlanMetric(expected, submitted, onTime),
                actual: makeActualMetric(expected, submitted, onTime, late, collectionOverdue),
            };

            const stageTotals = stages.map(stage => {
                const states = filteredPlans.map(plan => this.getPlanStageState(plan, stage, today));
                const planProvided = states.filter(s => s.hasDue).length;
                const planOnTime = planProvided;
                const done = states.filter(s => s.done).length;
                const onTimeCount = states.filter(s => s.onTime).length;
                const lateDone = states.filter(s => s.lateDone).length;
                const overdue = states.filter(s => s.overdue).length;
                const missingCount = states.filter(s => s.missing).length;
                const noDue = states.filter(s => !s.hasDue).length;
                const plan = makePlanMetric(filteredPlans.length, planProvided, planOnTime);
                const actual = makeActualMetric(filteredPlans.length, done, onTimeCount, lateDone, overdue);
                return {
                    ...stage,
                    entity: '文件',
                    total: filteredPlans.length,
                    done,
                    onTime: onTimeCount,
                    lateDone,
                    overdue,
                    missing: missingCount,
                    noDue,
                    rate: pct(done, filteredPlans.length),
                    onTimeRate: pct(onTimeCount, filteredPlans.length),
                    plan,
                    actual,
                };
            });

            const timelineNodes = [collectionNode, ...stageTotals];
            const overallPlanTotal = timelineNodes.reduce((sum, item) => sum + item.plan.total, 0);
            const overallPlanProvided = timelineNodes.reduce((sum, item) => sum + item.plan.provided, 0);
            const overallPlanOnTime = timelineNodes.reduce((sum, item) => sum + item.plan.onTime, 0);
            const overallTotal = timelineNodes.reduce((sum, item) => sum + item.actual.total, 0);
            const overallDone = timelineNodes.reduce((sum, item) => sum + item.actual.done, 0);
            const overallOnTime = timelineNodes.reduce((sum, item) => sum + item.actual.onTime, 0);
            const overallOverdue = timelineNodes.reduce((sum, item) => sum + item.actual.lateDone + item.actual.overdue, 0);
            const overallMissing = timelineNodes.reduce((sum, item) => sum + item.actual.missing, 0);

            return {
                month,
                months,
                monthLabel,
                deadline,
                allDepts,
                selectedDepts,
                scopedDepts: deptScope,
                isDeptFiltered: selectedDepts.length > 0,
                deptRows,
                stages,
                stageTotals,
                timelineNodes,
                filteredPlans,
                monthPlans,
                overall: {
                    total: overallTotal,
                    done: overallDone,
                    onTime: overallOnTime,
                    overdue: overallOverdue,
                    missing: overallMissing,
                    rate: pct(overallDone, overallTotal),
                    onTimeRate: pct(overallOnTime, overallTotal),
                    planTotal: overallPlanTotal,
                    planProvided: overallPlanProvided,
                    planOnTime: overallPlanOnTime,
                    planMissing: Math.max(overallPlanTotal - overallPlanProvided, 0),
                    planRate: pct(overallPlanProvided, overallPlanTotal),
                    planOnTimeRate: pct(overallPlanOnTime, overallPlanTotal),
                },
                collection: {
                    expected,
                    submitted,
                    missing,
                    onTime,
                    late,
                    overdue: collectionOverdue,
                    completionRate: pct(submitted, expected),
                    onTimeRate: pct(onTime, expected),
                },
                status: {
                    total: filteredPlans.length,
                    active: filteredPlans.filter(p => this.getPlanStatus(p) === '进行中').length,
                    delayed: filteredPlans.filter(p => this.getPlanStatus(p) === '已延误').length,
                    finished: filteredPlans.filter(p => ['已完成', '已发文'].includes(this.getPlanStatus(p))).length,
                },
            };
        },

        getActivePlanReportNode(report) {
            const validModes = this.getPlanReportModes(report).map(item => item.key);
            if (!validModes.includes(this.currentPlanReportMode)) this.currentPlanReportMode = 'all';
            if (this.currentPlanReportMode === 'all') return null;
            return (report.timelineNodes || []).find(node => node.key === this.currentPlanReportMode) || null;
        },

        getPlanReportDeptRows(report, activeNode) {
            const node = activeNode || this.getActivePlanReportNode(report);
            if (!node) {
                return report.deptRows.map(row => ({
                    dept: row.dept,
                    plan: row.planSummary,
                    actual: row.actualSummary,
                    total: row.actualSummary.total,
                    done: row.actualSummary.done,
                    onTime: row.actualSummary.onTime,
                    overdue: row.actualSummary.lateDone + row.actualSummary.overdue,
                    missing: row.actualSummary.missing,
                    rate: row.actualSummary.rate,
                    onTimeRate: row.actualSummary.onTimeRate,
                    planCount: row.planCount,
                    collectionSubmittedLabels: row.collectionSubmittedLabels || [],
                    collectionMissingLabels: row.collectionMissingLabels || [],
                    collectionLateLabels: row.collectionLateLabels || [],
                }));
            }
            if (node.key === 'collection') {
                return report.deptRows.map(row => {
                    return {
                        dept: row.dept,
                        plan: row.collectionPlan,
                        actual: row.collectionActual,
                        total: row.collectionActual.total,
                        done: row.collectionActual.done,
                        onTime: row.collectionActual.onTime,
                        overdue: row.collectionActual.lateDone + row.collectionActual.overdue,
                        missing: row.collectionActual.missing,
                        rate: row.collectionActual.rate,
                        onTimeRate: row.collectionActual.onTimeRate,
                        planCount: row.planCount,
                        collectionSubmittedLabels: row.collectionSubmittedLabels || [],
                        collectionMissingLabels: row.collectionMissingLabels || [],
                        collectionLateLabels: row.collectionLateLabels || [],
                    };
                });
            }
            return report.deptRows.map(row => {
                const metric = row.stageMetrics[node.key] || {
                    plan: { total: 0, provided: 0, onTime: 0, late: 0, missing: 0, rate: 0, onTimeRate: 0 },
                    actual: { total: 0, done: 0, onTime: 0, lateDone: 0, overdue: 0, missing: 0, rate: 0, onTimeRate: 0 },
                };
                return {
                    dept: row.dept,
                    plan: metric.plan,
                    actual: metric.actual,
                    total: metric.actual.total,
                    done: metric.actual.done,
                    onTime: metric.actual.onTime,
                    overdue: metric.actual.lateDone + metric.actual.overdue,
                    missing: metric.actual.missing,
                    rate: metric.actual.rate,
                    onTimeRate: metric.actual.onTimeRate,
                    planCount: row.planCount,
                    collectionSubmittedLabels: row.collectionSubmittedLabels || [],
                    collectionMissingLabels: row.collectionMissingLabels || [],
                    collectionLateLabels: row.collectionLateLabels || [],
                };
            });
        },

        getPlanReportStructureRows(report, activeNode = null) {
            if (!activeNode) {
                return (report.timelineNodes || []).map(node => ({
                    label: node.label,
                    planMissing: node.plan.missing,
                    actualOverdue: node.actual.lateDone + node.actual.overdue,
                    actualMissing: node.actual.missing,
                    total: node.actual.total,
                }));
            }
            return this.getPlanReportDeptRows(report, activeNode).map(row => ({
                label: row.dept,
                planMissing: row.plan.missing,
                actualOverdue: row.actual.lateDone + row.actual.overdue,
                actualMissing: row.actual.missing,
                total: row.total,
            }));
        },

        getPlanReportExceptions(report, activeNode = null) {
            const rows = [];
            const includeAll = !activeNode;
            if (includeAll || activeNode.key === 'collection') {
                report.deptRows.forEach(row => {
                    (row.collectionMissingLabels || []).forEach(label => {
                        rows.push({
                            dept: label,
                            node: '计划收集',
                            type: '文件名称',
                            target: '月度执行计划',
                            planDate: '填写文件名称',
                            actualDate: '-',
                            status: '未提交',
                        });
                    });
                });
            }
            (report.filteredPlans || []).forEach(plan => {
                report.stages.forEach(stage => {
                    if (!includeAll && activeNode.key !== stage.key) return;
                    const state = this.getPlanStageState(plan, stage);
                    if (!state.done && !state.hasDue) {
                        rows.push({
                            dept: plan.dept || '-',
                            node: stage.label,
                            type: '时间计划',
                            target: this.getPlanFileName(plan),
                            planDate: '填写计划日期',
                            actualDate: '-',
                            status: '未提供计划时间',
                        });
                    }
                    if (!state.done || state.lateDone || state.overdue) {
                        rows.push({
                            dept: plan.dept || '-',
                            node: stage.label,
                            type: '实际完成',
                            target: this.getPlanFileName(plan),
                            planDate: this.formatPlanDate(state.dueRaw),
                            actualDate: this.formatPlanDate(state.actualRaw),
                            status: state.done ? '逾期完成' : (state.overdue ? '已超期未完成' : '未完成'),
                        });
                    }
                });
            });
            return rows;
        },

        renderPlanReportFilters(report) {
            const depts = (this.data.depts || []).filter(Boolean);
            const selectedDepts = report && Array.isArray(report.selectedDepts) ? report.selectedDepts : this.getPlanReportSelectedDepts();
            this.currentPlanReportPendingDepts = this.getPlanReportPendingDepts(selectedDepts);
            const pendingDeptSet = new Set(this.currentPlanReportPendingDepts);
            const availableMonths = this.getPlanReportAvailableMonths();
            const selectedMonths = report && Array.isArray(report.months) ? report.months : this.getPlanReportSelectedMonths();
            this.currentPlanReportPendingMonths = this.getPlanReportPendingMonths(selectedMonths);
            const pendingMonthSet = new Set(this.currentPlanReportPendingMonths);
            const monthOptions = availableMonths.map(month => {
                const selected = pendingMonthSet.has(month);
                const label = `${month.slice(0, 4)}年${month.slice(5)}月`;
                return `<button type="button" class="${selected ? 'active' : ''}" data-month="${escapeHTML(month)}" data-selected="${selected ? 'true' : 'false'}" onclick="app.togglePlanReportMonth('${escapeJSStr(month)}')">${escapeHTML(label)}</button>`;
            }).join('');
            const monthSummary = selectedMonths.length === 1
                ? `${selectedMonths[0].slice(0, 4)}年${selectedMonths[0].slice(5)}月`
                : `${selectedMonths.length}个月`;
            const deptSummary = selectedDepts.length === 1 ? selectedDepts[0] : selectedDepts.length ? `${selectedDepts.length}个部门` : '全部部门';
            const deptOptions = [
                `<button type="button" class="${this.currentPlanReportPendingDepts.length ? '' : 'active'}" data-all="true" data-selected="${this.currentPlanReportPendingDepts.length ? 'false' : 'true'}" onclick="app.togglePlanReportDeptDraft('')">全部部门</button>`,
                ...depts.map(dept => {
                    const selected = pendingDeptSet.has(dept);
                    return `<button type="button" class="${selected ? 'active' : ''}" data-dept="${escapeHTML(dept)}" data-selected="${selected ? 'true' : 'false'}" onclick="app.togglePlanReportDeptDraft('${escapeHTML(escapeJSStr(dept))}')">${escapeHTML(dept)}</button>`;
                }),
            ].join('');
            return `
                <div class="wp-controlbar">
                    <div class="wp-month-control">
                        <span>月份</span>
                        <details class="wp-month-menu" name="report-scope">
                            <summary><strong>${escapeHTML(monthSummary)}</strong></summary>
	                            <div class="wp-month-popover">
	                                <div class="wp-month-popover-head">选择月份</div>
	                                <div class="wp-month-options">${monthOptions}</div>
                                    <div class="wp-month-actions">
                                        <span>已选 <b class="wp-month-draft-count">${this.currentPlanReportPendingMonths.length}个月</b></span>
                                        <button type="button" class="ghost" onclick="app.cancelPlanReportMonths()">取消</button>
                                        <button type="button" class="primary" onclick="app.applyPlanReportMonths()">确定</button>
                                    </div>
	                            </div>
	                        </details>
                    </div>
	                    <div class="wp-dept-control">
	                        <span>部门</span>
	                        <details class="wp-dept-menu" name="report-scope">
	                            <summary><strong>${escapeHTML(deptSummary)}</strong></summary>
                                <div class="wp-dept-popover">
                                    <div class="wp-month-popover-head">选择部门</div>
                                    <div class="wp-dept-options">${deptOptions}</div>
                                    <div class="wp-dept-actions">
                                        <span>已选 <b class="wp-dept-draft-count">${this.currentPlanReportPendingDepts.length ? `${this.currentPlanReportPendingDepts.length}个部门` : '全部部门'}</b></span>
                                        <button type="button" class="ghost" onclick="app.cancelPlanReportDepts()">取消</button>
                                        <button type="button" class="primary" onclick="app.applyPlanReportDepts()">确定</button>
                                    </div>
                                </div>
	                        </details>
	                    </div>
                    <div class="wp-actions">
                        ${this.renderPlanTools('完成报表工具', `<button type="button" onclick="app.exportPlanCompletionReport()">导出</button><button type="button" onclick="app.refreshPlanReportData()">刷新</button>`)}
                    </div>
                </div>
            `;
        },

        renderPlanReportDetailTable(report, activeNode) {
            const rows = activeNode
                ? this.getPlanReportDeptRows(report, activeNode).map(row => ({
                    name: row.dept,
                    plan: row.plan,
                    actual: row.actual,
                }))
                : (report.timelineNodes || []).map(node => ({
                    name: node.label,
                    plan: node.plan,
                    actual: node.actual,
                }));
            if (!rows.length) return '<div class="wp-empty">暂无统计数据</div>';
            return `
                <table class="wp-table wp-data-table">
                    <thead><tr><th>${activeNode ? '部门' : '节点'}</th><th>应提供时间</th><th>已提供</th><th>按时提供</th><th>时间收集率</th><th>应完成</th><th>已完成</th><th>按时完成</th><th>完成率</th><th>按时完成率</th></tr></thead>
                    <tbody>
                        ${rows.map(row => `
                            <tr>
                                <td>${escapeHTML(row.name)}</td>
                                <td>${row.plan.total}</td>
                                <td>${row.plan.provided}</td>
                                <td>${row.plan.onTime}</td>
                                <td><strong>${row.plan.rate}%</strong></td>
                                <td>${row.actual.total}</td>
                                <td>${row.actual.done}</td>
                                <td>${row.actual.onTime}</td>
                                <td><strong>${row.actual.rate}%</strong></td>
                                <td><strong>${row.actual.onTimeRate}%</strong></td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;
        },

        renderPlanReportExceptionTable(report, activeNode) {
            const allRows = this.getPlanReportExceptions(report, activeNode);
            const scope = JSON.stringify([boardFileAccount(), report.months, report.selectedDepts, activeNode?.key]);
            const page = FileViews.pageWindow('board-report-exceptions', allRows.length, scope);
            const rows = allRows.slice(page.start, page.end);
            if (!rows.length) return '<div class="wp-empty">当前筛选下暂无异常</div>';
            return `
                <div class="wp-table-scroll"><table class="wp-table wp-data-table compact">
                    <thead><tr><th>部门</th><th>节点</th><th>类型</th><th>对象</th><th>应完成/截止</th><th>实际/已填</th><th>状态</th></tr></thead>
                    <tbody>
                        ${rows.map(row => `
                            <tr>
                                <td>${escapeHTML(row.dept)}</td>
                                <td>${escapeHTML(row.node)}</td>
                                <td>${escapeHTML(row.type || '-')}</td>
                                <td>${escapeHTML(row.target)}</td>
                                <td>${escapeHTML(row.planDate)}</td>
                                <td>${escapeHTML(row.actualDate)}</td>
                                <td><span class="wp-status warn">${escapeHTML(row.status)}</span></td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table></div>
                ${FileViews.pageControl('board-report-exceptions', page)}
            `;
        },

        getPlanReportHeatmapRows(report) {
            const pct = (done, total) => total > 0 ? Math.round((done / total) * 100) : 0;
            return (report.deptRows || []).map(row => {
                const nodes = (report.timelineNodes || []).map(node => {
                    if (node.key === 'collection') {
                        return {
                            key: node.key,
                            label: node.label,
                            total: row.collectionActual.total,
                            value: row.collectionActual.onTime,
                            rate: row.collectionActual.onTimeRate,
                        };
                    }
                    const metric = row.stageMetrics[node.key] || { actual: { total: 0, onTime: 0, onTimeRate: 0 } };
                    return {
                        key: node.key,
                        label: node.label,
                        total: metric.actual.total,
                        value: metric.actual.onTime,
                        rate: metric.actual.onTimeRate,
                    };
                });
                return { dept: row.dept, nodes };
            });
        },

        getPlanReportRateTone(rate, total) {
            if (!total) return 'empty';
            if (rate >= 90) return 'good';
            if (rate >= 70) return 'ok';
            if (rate >= 40) return 'warn';
            return 'bad';
        },

        renderPlanReportHeatmap(report) {
            const rows = this.getPlanReportHeatmapRows(report);
            const nodes = report.timelineNodes || [];
            if (!rows.length || !nodes.length) return '<div class="wp-empty">暂无热力数据</div>';
            return `
                <div class="plan-report-heatmap" style="--node-count:${nodes.length}">
                    <div class="plan-report-heatmap-head">
                        <span>部门</span>
                        ${nodes.map(node => `<span title="${escapeHTML(node.label)}">${escapeHTML(node.label)}</span>`).join('')}
                    </div>
                    ${rows.map(row => `
                        <div class="plan-report-heatmap-row">
                            <strong title="${escapeHTML(row.dept)}">${escapeHTML(row.dept)}</strong>
                            ${row.nodes.map(node => {
                                const tone = this.getPlanReportRateTone(node.rate, node.total);
                                return `<span class="heat ${tone}" title="${escapeHTML(row.dept)} · ${escapeHTML(node.label)}：${node.rate}%">${node.rate}%</span>`;
                            }).join('')}
                        </div>
                    `).join('')}
                </div>
            `;
        },

        getPlanReportBoardNodes(report, kind = 'plan') {
            const sourceNodes = kind === 'actual'
                ? (report.stageTotals || [])
                : (report.timelineNodes || []);
            return sourceNodes.map(node => {
                const metric = kind === 'actual' ? node.actual : node.plan;
                const total = Number(metric?.total || 0);
                const value = kind === 'actual'
                    ? Number(metric?.done || 0)
                    : Number(metric?.provided || 0);
                const onTime = Number(metric?.onTime || 0);
                const late = kind === 'actual'
                    ? Number(metric?.lateDone || 0) + Number(metric?.overdue || 0)
                    : Number(metric?.late || 0);
                const missing = Number(metric?.missing || 0);
                const rate = total > 0 ? Math.round((value / total) * 100) : 0;
                const onTimeRate = total > 0 ? Math.round((onTime / total) * 100) : 0;
                const isCollection = node.key === 'collection';
                return {
                    key: node.key,
                    label: kind === 'actual'
                        ? `${node.label}完成`
                        : (isCollection ? '计划文件收集' : `${node.label}时间收集`),
                    caption: kind === 'actual'
                        ? '按计划节点完成'
                        : (isCollection ? '填写文件名称' : '计划中填写时间'),
                    total,
                    value,
                    onTime,
                    late,
                    missing,
                    rate,
                    onTimeRate,
                    valueLabel: kind === 'actual'
                        ? '已完成'
                        : (isCollection ? '已提交' : '已提供'),
                    missingLabel: kind === 'actual'
                        ? '未完成'
                        : (isCollection ? '未提交' : '未提供'),
                    lateLabel: kind === 'actual'
                        ? '逾期/超期'
                        : '逾期',
                };
            });
        },

        renderPlanReportProgressBoard(report, kind = 'plan') {
            const nodes = this.getPlanReportBoardNodes(report, kind);
            if (!nodes.length) return '';
            const summary = nodes.reduce((acc, node) => {
                acc.total += node.total;
                acc.value += node.value;
                acc.onTime += node.onTime;
                acc.late += node.late;
                acc.missing += node.missing;
                return acc;
            }, { total: 0, value: 0, onTime: 0, late: 0, missing: 0 });
            const rate = summary.total > 0 ? Math.round((summary.value / summary.total) * 100) : 0;
            const onTimeRate = summary.total > 0 ? Math.round((summary.onTime / summary.total) * 100) : 0;
            const title = kind === 'actual' ? '实际文件完成情况' : '计划收集完成情况';
            const sub = kind === 'actual'
                ? '看各节点实际完成、按期完成和未完成缺口'
                : '看月度计划和各节点计划时间是否按时收集齐';
            const rateLabel = kind === 'actual' ? '完成率' : '收集率';
            const valueLabel = kind === 'actual' ? '已完成' : '已收集';
            const activeMode = this.currentPlanReportMode || 'all';
            const columns = nodes.map(node => {
                const fillHeight = node.total > 0 && node.value > 0 ? Math.max(node.rate, 6) : 0;
                const onTimeHeight = node.total > 0 && node.onTime > 0 ? Math.max(node.onTimeRate, 4) : 0;
                const alertCount = node.late + node.missing;
                const active = activeMode === node.key;
                return `
                    <button type="button" class="plan-report-progress-column ${kind} ${active ? 'active' : ''}"
                        aria-pressed="${active ? 'true' : 'false'}"
                        onclick="app.setPlanReportMode('${escapeJSStr(node.key)}')">
                        <div class="plan-report-column-meta">
                            <strong>${escapeHTML(node.label)}</strong>
                            <span>${escapeHTML(node.caption)}</span>
                        </div>
                        <div class="plan-report-pillar-wrap">
                            <div class="plan-report-pillar-total">总 ${node.total}</div>
                            <div class="plan-report-pillar" style="--fill:${fillHeight}%;--ontime:${onTimeHeight}%;">
                                <div class="plan-report-pillar-fill">
                                    <strong>${node.value}</strong>
                                    <span>${escapeHTML(node.valueLabel)}</span>
                                </div>
                                <div class="plan-report-pillar-ontime"><span>按时 ${node.onTime}</span></div>
                            </div>
                        </div>
                        <div class="plan-report-column-rate">
                            <strong>${node.rate}%</strong>
                            <span>${escapeHTML(rateLabel)} · 按时 ${node.onTimeRate}%</span>
                        </div>
                        <div class="plan-report-column-breakdown">
                            <span>${escapeHTML(node.missingLabel)} ${node.missing}</span>
                            <span class="${alertCount ? 'warn' : 'ok'}">${escapeHTML(node.lateLabel)} ${node.late}</span>
                        </div>
                    </button>
                `;
            }).join('');
            return `
                <section class="plan-report-board ${kind}">
                    <div class="plan-report-board-head">
                        <div>
                            <strong>${escapeHTML(title)}</strong>
                            <span>${escapeHTML(sub)}</span>
                        </div>
                        <div class="plan-report-board-kpis">
                            <div><b>${summary.total}</b><span>总项</span></div>
                            <div><b>${summary.value}</b><span>${escapeHTML(valueLabel)}</span></div>
                            <div><b>${summary.missing}</b><span>缺口</span></div>
                            <div><b>${rate}%</b><span>${escapeHTML(rateLabel)}</span></div>
                            <div><b>${onTimeRate}%</b><span>按时率</span></div>
                        </div>
                    </div>
                    <div class="plan-report-progress-scroll">
                        <div class="plan-report-progress-chart" style="--node-count:${nodes.length}">
                            ${columns}
                        </div>
                    </div>
                </section>
            `;
        },

        getPlanReportIntegratedNodes(report) {
            const planNodes = this.getPlanReportBoardNodes(report, 'plan').map(node => ({
                ...node,
                group: '计划收集',
                type: 'plan',
                metricLabel: node.key === 'collection' ? '收集率' : '时间收集率',
                onTimeMetricLabel: node.key === 'collection' ? '按时收集率' : '按时提供率',
                selectKey: node.key,
            }));
            const actualNodes = this.getPlanReportBoardNodes(report, 'actual').map(node => ({
                ...node,
                group: '实际完成',
                type: 'actual',
                metricLabel: '完成率',
                onTimeMetricLabel: '按时完成率',
                selectKey: node.key,
            }));
            return [...planNodes, ...actualNodes];
        },

        renderPlanReportIntegratedTable(report) {
            const nodes = this.getPlanReportIntegratedNodes(report);
            if (!nodes.length) return '<div class="wp-empty">暂无统计数据</div>';
            const activeMode = this.currentPlanReportMode || 'all';
            const width = nodes.length * 100;
            const height = 224;
            const yFor = rate => Math.max(16, Math.min(height - 18, height - 18 - (Number(rate || 0) / 100) * (height - 42)));
            const ratePoints = nodes.map((node, index) => `${index * 100 + 50},${yFor(node.rate)}`).join(' ');
            const onTimePoints = nodes.map((node, index) => `${index * 100 + 50},${yFor(node.onTimeRate)}`).join(' ');
            const rateDots = nodes.map((node, index) => `<circle cx="${index * 100 + 50}" cy="${yFor(node.rate)}" r="4"></circle>`).join('');
            const onTimeDots = nodes.map((node, index) => `<circle cx="${index * 100 + 50}" cy="${yFor(node.onTimeRate)}" r="4"></circle>`).join('');
            const metricRows = [
                { label: '应完成/应收集', get: node => node.total },
                { label: '已完成/已收集', get: node => node.value },
                { label: '按时完成/按时收集', get: node => node.onTime },
                { label: '未完成/未收集', get: node => node.missing },
                { label: '逾期/超期', get: node => node.late },
                { label: '完成率/收集率', get: node => `${node.rate}%`, strong: true },
                { label: '按时率', get: node => `${node.onTimeRate}%`, strong: true },
            ];
            const metricRowHtml = metricRows.map(row => `
                <div class="plan-report-integrated-row metric">
                    <div class="plan-report-integrated-cell row-head">${escapeHTML(row.label)}</div>
                    ${nodes.map(node => `
                        <button type="button"
                            class="plan-report-integrated-cell value ${row.strong ? 'strong' : ''} ${activeMode === node.selectKey ? 'active' : ''}"
                            onclick="app.setPlanReportMode('${escapeJSStr(node.selectKey)}')">
                            ${escapeHTML(String(row.get(node)))}
                        </button>
                    `).join('')}
                </div>
            `).join('');
            return `
                <section class="plan-report-integrated-card">
                    <div class="plan-report-panel-head">
                        <div>
                            <strong>计划完成综合表</strong>
                            <span>柱形看数量，蓝线看收集/完成率，绿线看按时率；部门组合筛选后整表同步刷新</span>
                        </div>
                        <div class="plan-report-integrated-legend">
                            <span class="bar">已完成/已收集</span>
                            <span class="rate">完成率/收集率</span>
                            <span class="ontime">按时率</span>
                        </div>
                    </div>
                    <div class="plan-report-integrated-scroll">
                        <div class="plan-report-integrated-table" style="--node-count:${nodes.length}">
                            <div class="plan-report-integrated-row header">
                                <div class="plan-report-integrated-cell corner">节点</div>
                                ${nodes.map(node => `
                                    <button type="button"
                                        class="plan-report-integrated-cell node ${node.type} ${activeMode === node.selectKey ? 'active' : ''}"
                                        onclick="app.setPlanReportMode('${escapeJSStr(node.selectKey)}')">
                                        <em>${escapeHTML(node.group)}</em>
                                        <strong>${escapeHTML(node.label)}</strong>
                                    </button>
                                `).join('')}
                            </div>
                            <div class="plan-report-integrated-row chart">
                                <div class="plan-report-integrated-cell row-head">图表</div>
                                <div class="plan-report-integrated-chart-area">
                                    <svg class="plan-report-integrated-lines" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
                                        <polyline class="rate-line" points="${ratePoints}"></polyline>
                                        <g class="rate-dots">${rateDots}</g>
                                        <polyline class="ontime-line" points="${onTimePoints}"></polyline>
                                        <g class="ontime-dots">${onTimeDots}</g>
                                    </svg>
                                    <div class="plan-report-integrated-bars">
                                        ${nodes.map(node => {
                                            const fill = node.total > 0 && node.value > 0 ? Math.max(node.rate, 4) : 0;
                                            const onTime = node.total > 0 && node.onTime > 0 ? Math.max(node.onTimeRate, 4) : 0;
                                            return `
                                                <button type="button"
                                                    class="plan-report-integrated-bar ${node.type} ${activeMode === node.selectKey ? 'active' : ''}"
                                                    style="--fill:${fill}%;--ontime:${onTime}%;"
                                                    onclick="app.setPlanReportMode('${escapeJSStr(node.selectKey)}')">
                                                    <span class="total">总 ${node.total}</span>
                                                    <span class="bar-track">
                                                        <span class="bar-fill"><b>${node.value}</b></span>
                                                        <span class="ontime-mark"><i>${node.onTime}</i></span>
                                                    </span>
                                                    <span class="rate-label">${node.rate}%</span>
                                                </button>
                                            `;
                                        }).join('')}
                                    </div>
                                </div>
                            </div>
                            ${metricRowHtml}
                        </div>
                    </div>
                </section>
            `;
        },

        renderPlanRate(value, label = '完成率') {
            return `<span class="wp-rate"><meter min="0" max="100" value="${Number(value)}" aria-label="${escapeHTML(label)}"></meter>${Number(value)}%</span>`;
        },

        renderPlanReportStageTable(report, kind) {
            const collection = kind === 'plan';
            const nodes = this.getPlanReportBoardNodes(report, kind);
            const rate = collection ? '收集率' : '完成率';
            const rows = nodes.map(node => `<tr>
                <th scope="row"><button class="wp-link" onclick="app.setPlanReportMode('${escapeJSStr(node.key)}')">${escapeHTML(node.label)}</button></th>
                <td>${node.total}</td><td>${node.value}</td><td>${node.missing}</td><td class="${node.late ? 'wp-late' : ''}">${node.late}</td>
                <td>${this.renderPlanRate(node.rate, rate)}</td><td>${node.onTimeRate}%</td></tr>`).join('');
            return `<section class="wp-report-panel"><h3>${collection ? '计划收集' : '实际文件完成'}</h3>
                <div class="wp-table-scroll"><table class="wp-table wp-report-stages"><thead><tr><th>节点</th><th>${collection ? '应收' : '应完'}</th><th>${collection ? '已收' : '已完'}</th><th>${collection ? '未收' : '未完'}</th><th>逾期</th><th>${rate}</th><th>按时率</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
        },

        getPlanReportSummaryCardData(report, kind = 'plan') {
            const activeNode = this.getActivePlanReportNode(report);
            const nodes = kind === 'actual' ? (report.stageTotals || []) : (report.timelineNodes || []);
            const fallback = kind === 'actual'
                ? (nodes[0] || null)
                : ((report.timelineNodes || []).find(node => node.key === 'collection') || nodes[0] || null);
            const node = activeNode && (kind === 'plan' || activeNode.key !== 'collection') ? activeNode : fallback;
            const rows = node ? this.getPlanReportDeptRows(report, node) : [];
            const sums = rows.reduce((acc, row) => {
                const plan = row.plan || {};
                const actual = row.actual || {};
                if (kind === 'plan') {
                    acc.done += Number(plan.provided || 0);
                    acc.missing += Number(plan.missing || 0);
                    acc.late += Number(plan.late || 0);
                    if (Number(plan.provided || 0) > 0) {
                        acc.doneDepts.push(...(node?.key === 'collection' ? (row.collectionSubmittedLabels || []) : [row.dept]));
                    }
                    if (Number(plan.missing || 0) > 0) {
                        acc.missingDepts.push(...(node?.key === 'collection' ? (row.collectionMissingLabels || []) : [row.dept]));
                    }
                    if (Number(plan.late || 0) > 0) {
                        acc.lateDepts.push(...(node?.key === 'collection' ? (row.collectionLateLabels || []) : [row.dept]));
                    }
                } else {
                    const late = Number(actual.lateDone || 0) + Number(actual.overdue || 0);
                    acc.done += Number(actual.done || 0);
                    acc.missing += Number(actual.missing || 0);
                    acc.late += late;
                    if (Number(actual.done || 0) > 0) acc.doneDepts.push(row.dept);
                    if (Number(actual.missing || 0) > 0) acc.missingDepts.push(row.dept);
                    if (late > 0) acc.lateDepts.push(row.dept);
                }
                return acc;
            }, { done: 0, missing: 0, late: 0, doneDepts: [], missingDepts: [], lateDepts: [] });
            return {
                node,
                ...sums,
                title: kind === 'plan' ? '计划收集明细' : '实际完成明细',
                doneLabel: kind === 'plan' ? '已收' : '已完',
                missingLabel: kind === 'plan' ? '未收' : '未完',
                lateLabel: '逾期',
                doneTone: kind === 'plan' ? 'blue' : 'green',
                missingTone: 'red',
                lateTone: 'orange',
                lateDeptLabel: kind === 'plan' ? '逾期项目' : '逾期部门',
                missingDeptLabel: kind === 'plan' ? '未收项目' : '未完成部门',
            };
        },

        renderPlanReportSummaryCard(report, kind = 'plan') {
            const data = this.getPlanReportSummaryCardData(report, kind);
            const group = (label, items) => `<details class="wp-issues"><summary>${escapeHTML(label)} <span>${items.length}</span></summary>
                ${items.length ? `<ul>${items.map(item => `<li>${escapeHTML(item)}</li>`).join('')}</ul>` : '<p>暂无记录</p>'}</details>`;
            return `<section class="wp-report-panel">
                <h3>${escapeHTML(data.title)} <span>${escapeHTML(data.node?.label || '当前筛选')}</span></h3>
                <dl class="wp-report-totals wp-metric-strip">${[[data.doneLabel,data.done],[data.missingLabel,data.missing],[data.lateLabel,data.late]].map(([label,n]) => `<div><dt>${escapeHTML(label)}</dt><dd>${n}</dd></div>`).join('')}</dl>
                ${group(data.lateDeptLabel, data.lateDepts)}${group(data.missingDeptLabel, data.missingDepts)}
            </section>`;
        },

        renderPlanReportNodeLists(report, activeNode) {
            if (!activeNode) return '';
            const rows = this.getPlanReportDeptRows(report, activeNode);
            const chipList = (items) => items.length
                ? items.map(item => `<span>${escapeHTML(item)}</span>`).join('')
                : '<em>暂无</em>';
            let groups;
	            if (activeNode.key === 'collection') {
	                groups = [
	                    { title: '已收文件', tone: 'ok', items: rows.flatMap(row => row.collectionSubmittedLabels || []) },
	                    { title: '未收计划项', tone: 'bad', items: rows.flatMap(row => row.collectionMissingLabels || []) },
	                    { title: '按时收集', tone: 'good', items: rows.flatMap(row => row.collectionSubmittedLabels || []) },
	                    { title: '逾期收集', tone: 'warn', items: rows.flatMap(row => row.collectionLateLabels || []) },
	                ];
            } else {
                groups = [
                    { title: '已提供时间', tone: 'ok', items: rows.filter(row => row.plan.provided > 0).map(row => `${row.dept} ${row.plan.provided}/${row.plan.total}`) },
                    { title: '未提供时间', tone: 'bad', items: rows.filter(row => row.plan.missing > 0).map(row => `${row.dept} ${row.plan.missing}/${row.plan.total}`) },
                    { title: '已完成', tone: 'good', items: rows.filter(row => row.actual.done > 0).map(row => `${row.dept} ${row.actual.done}/${row.actual.total}`) },
                    { title: '未完成/逾期', tone: 'warn', items: rows.filter(row => row.actual.missing + row.actual.lateDone + row.actual.overdue > 0).map(row => `${row.dept} ${row.actual.missing + row.actual.lateDone + row.actual.overdue}/${row.actual.total}`) },
                ];
            }
            return `
                <section class="wp-report-panel">
                    <h3>${escapeHTML(activeNode.label)}部门清单</h3>
                    <div class="wp-issue-grid">
                        ${groups.map(group => `
                            <details class="wp-issues">
                                <summary>${escapeHTML(group.title)} <span>${group.items.length}</span></summary>
                                <div class="wp-issue-tags">${chipList(group.items)}</div>
                            </details>
                        `).join('')}
                    </div>
                </section>
            `;
        },

        renderPlanCompletionSummary(report) {
            const activeNode = this.getActivePlanReportNode(report);
            return `<div class="plan-report-shell wp-report">
                ${this.renderPlanReportFilters(report)}
                ${activeNode ? `<div class="wp-head"><h2>${escapeHTML(activeNode.label)}明细</h2><button type="button" class="btn btn-outline" onclick="app.setPlanReportMode('all')">返回全部节点</button></div>
                    ${this.renderPlanReportNodeLists(report, activeNode)}
                    <section class="wp-report-panel"><h3>部门明细</h3><div class="wp-table-scroll">${this.renderPlanReportDetailTable(report, activeNode)}</div></section>` :
                    `<div class="wp-report-grid">${this.renderPlanReportStageTable(report, 'plan')}${this.renderPlanReportStageTable(report, 'actual')}</div>
                     <details class="wp-drawer"><summary>节点明细</summary><div class="wp-table-scroll">${this.renderPlanReportDetailTable(report, null)}</div></details>`}
                <div class="wp-report-grid wp-report-cards">${this.renderPlanReportSummaryCard(report,'plan')}${this.renderPlanReportSummaryCard(report,'actual')}</div>
                <details class="wp-drawer wp-report-exceptions" ${activeNode ? 'open' : ''}><summary>异常清单</summary><div class="wp-exception-rows">${this.renderPlanReportExceptionTable(report, activeNode)}</div></details>
            </div>`;
        },

        renderPlanCompletionReportBody() {
            const body = document.getElementById('modalFormContainer');
            if (!body) return;
            const report = this.calculatePlanCompletionReport();
            const exceptionsOpen = body.querySelector('.wp-report-exceptions')?.open;
            body.innerHTML = this.renderPlanCompletionSummary(report);
            const exceptions = body.querySelector('.wp-report-exceptions');
            if (exceptionsOpen) exceptions.open = true;
            FileViews.bindPager(exceptions, 'board-report-exceptions', () => {
                exceptions.querySelector('.wp-exception-rows').innerHTML =
                    this.renderPlanReportExceptionTable(report, this.getActivePlanReportNode(report));
            });
            this.restorePlanReportDeptScroll();
        },

        // ===== 月度计划看板（v6 整页） =====
        showPlanDashboardView() {
            if (!this.isSpecialAdmin()) {
                if (typeof showToast === 'function') showToast('计划看板仅管理员可查看', 'error');
                return;
            }
            try {
                window.boardLocation.enter('planDashboard');
                this.currentViewType = 'planDashboard';
                this.currentDept = null;
                ['btnOverview', 'btnPlan', 'btnOrgChart', 'btnPlanDashboard'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.classList.toggle('active', id === 'btnPlanDashboard');
                });
                document.getElementById('viewTitle').innerText = '计划看板';
                this.renderPlanDashboardPage();
                document.getElementById('mainContent').scrollTop = 0;
            } catch (e) { console.error(e); }
        },

        setPlanDashboardTab(tab) {
            if (tab === (this.planDashboardTab || 'work')) return;
            this.planDashboardTab = tab;
            document.querySelector('.wp-dashboard')?.setAttribute('data-pane','list');
            const forward = document.querySelector('.wp-dashboard-forward');
            if (forward) forward.textContent = this.planDashboardDetailLabel() + ' ›';
            document.querySelectorAll('.wp-tabs [data-plan-tab]').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.planTab === tab));
            });
            return this.renderPlanDashboardPage(true);
        },

        async renderPlanDashboardPage(sectionOnly = false) {
            const container = document.getElementById('mainContent');
            if (!container || this.currentViewType !== 'planDashboard') return;
            const panel = sectionOnly && container.querySelector('.wp-dashboard-panel');
            (panel || container).querySelectorAll('canvas').forEach(canvas => window.Chart?.getChart(canvas)?.destroy());
            if (panel) panel.innerHTML = this.renderPlanDashboardHtml(true);
            else container.innerHTML = this.renderPlanDashboardHtml();
            this.bindPlanDashboardOutsideClose();
            FileViews.layout(container,"board-agenda","#wp-follow-items");
            const queue = container.querySelector('.wp-work-queue');
            if (queue) FileViews.bindPager(queue, "board-agenda", () => this.refreshPlanAgendaPage(queue));
            if (this.planDashboardTab === 'history' && !this.planPublishedWeeklyStats && !this.planPublishedWeeklyStatsError) {
                await this.loadPlanPublishedWeeklyStats();
                if (this.currentViewType !== 'planDashboard' || this.planDashboardTab !== 'history') return;
                container.querySelector('.wp-dashboard-panel').innerHTML = this.renderPlanPublishedWeeklyStatsTable(this.planPublishedWeeklyStats);
            }
            if (this.planDashboardTab === 'history') {
                const panel = container.querySelector('.wp-dashboard-panel');
                FileViews.bindPager(panel, 'board-release-history', () => {
                    panel.innerHTML = this.renderPlanPublishedWeeklyStatsTable(this.planPublishedWeeklyStats);
                });
            }
            if (this.planDashboardTab === 'analysis' && await ensureChartLibraries()
                && this.currentViewType === 'planDashboard' && this.planDashboardTab === 'analysis') {
                this.renderPlanDashboardCharts();
            }
        },

        async loadPlanPublishedWeeklyStats(force = false) {
            if (!force && this.planPublishedWeeklyStats) return this.planPublishedWeeklyStats;
            if (this._planPublishedWeeklyStatsLoading) return this.planPublishedWeeklyStats || null;
            this._planPublishedWeeklyStatsLoading = true;
            this.planPublishedWeeklyStatsError = '';
            try {
                const res = await fetch('/api/special-board/published-weekly', { method: 'GET', credentials: 'include', cache: 'no-store' });
                const json = await res.json().catch(() => ({}));
                if (!res.ok || !json || !json.ok) throw new Error(json.error || json.message || '发布统计加载失败');
                const files = [...(json.noDateFiles || []), ...(json.futureFiles || []), ...(json.rows || []).flatMap(row => row.files || [])];
                files.forEach(file => { file.dept = window.boardOrgNames.displayName(file.dept); });
                this.planPublishedWeeklyStats = json;
                return json;
            } catch (err) {
                this.planPublishedWeeklyStatsError = err.message || '发布统计加载失败';
                return null;
            } finally {
                this._planPublishedWeeklyStatsLoading = false;
            }
        },

        async refreshPlanPublishedWeeklyStats() {
            await this.loadPlanPublishedWeeklyStats(true);
            await this.renderPlanDashboardPage();
            if (this.planPublishedWeeklyStatsError) showToast(this.planPublishedWeeklyStatsError, 'error');
            else showToast('历史发布统计已刷新');
        },

        bindPlanDashboardOutsideClose() {
            if (this._planDashboardOutsideBound) return;
            this._planDashboardOutsideBound = true;
            document.addEventListener('click', (e) => {
                if (this.currentViewType !== 'planDashboard') return;
                const insideFilter = e.target.closest('.pdb-filter');
                if (insideFilter) return;
                document.querySelectorAll('.pdb-filter[open]').forEach(d => { d.open = false; });
                const f = this.getPlanDashboardFilters();
                if (f.openPopover) f.openPopover = null;
            });
            document.addEventListener('keydown', (e) => {
                if (this.currentViewType !== 'planDashboard') return;
                if (e.key !== 'Escape') return;
                document.querySelectorAll('.pdb-filter[open]').forEach(d => { d.open = false; });
                const f = this.getPlanDashboardFilters();
                if (f.openPopover) f.openPopover = null;
            });
        },

        getPlanDashboardFilters() {
            if (!this._planDashboardFilters) {
                this._planDashboardFilters = { months: [], depts: [], openPopover: null };
            }
            return this._planDashboardFilters;
        },

        togglePlanDashboardMonth(month) {
            const f = this.getPlanDashboardFilters();
            const idx = f.months.indexOf(month);
            if (idx >= 0) f.months.splice(idx, 1); else f.months.push(month);
            f.openPopover = 'month';
            this.renderPlanDashboardPage();
        },
        togglePlanDashboardDept(dept) {
            const f = this.getPlanDashboardFilters();
            const idx = f.depts.indexOf(dept);
            if (idx >= 0) f.depts.splice(idx, 1); else f.depts.push(dept);
            f.openPopover = 'dept';
            this.renderPlanDashboardPage();
        },
        clearPlanDashboardMonths() { this.getPlanDashboardFilters().months = []; this.renderPlanDashboardPage(); },
        clearPlanDashboardDepts() { this.getPlanDashboardFilters().depts = []; this.renderPlanDashboardPage(); },
        clearPlanDashboardScope() {
            this._planDashboardFilters = { months: [], depts: [], openPopover: null };
            this.renderPlanDashboardPage();
        },
        setPlanDashboardPopover(element, which) {
            if (!element.isConnected) return;
            const filters = this.getPlanDashboardFilters();
            if (element.open) filters.openPopover = which;
            else if (filters.openPopover === which) filters.openPopover = null;
        },

        getPlanDashboardAvailableMonths() {
            const plans = Array.isArray(this.data.plans) ? this.data.plans : [];
            const set = new Set();
            plans.forEach(p => { const m = this.getPlanMonth(p); if (m) set.add(m); });
            return Array.from(set).sort().reverse();
        },

        // 数据收集器（统一口径）：
        //   有效计划数 effectiveTotal = total - cancelled（已取消不算分母）
        //   按时完成 onTimePlanDone = isDone && 所有阶段无 overdue/lateDone
        //   按时率 onTimeRate = onTimePlanDone / effectiveTotal
        //   逾期/到期 KPI 按计划数去重（一个 plan 有多个逾期阶段算 1 个 plan）
        //   月度趋势 finished + delayed 都按 plan.month 归因（口径一致）
        collectPlanDashboardData() {
            let plans = Array.isArray(this.data.plans) ? this.data.plans : [];
            const filters = this.getPlanDashboardFilters();
            if (filters.months.length) plans = plans.filter(p => filters.months.includes(this.getPlanMonth(p)));
            if (filters.depts.length) plans = plans.filter(p => filters.depts.includes(p.dept));

            const stages = this.getPlanStageDefs();
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const weekEnd = new Date(today); weekEnd.setDate(weekEnd.getDate() + 7);
            const parseDate = (s) => {
                if (!s) return null;
                const d = new Date(String(s).length <= 10 ? `${s}T00:00:00` : s);
                return isNaN(d) ? null : d;
            };
            const STATUS_FINISH = ['已完成', '已发文'];
            const STATUS_CANCEL = ['已取消'];

            let kpi = {
                total: 0, done: 0, delayed: 0, inProgress: 0, notStarted: 0, cancelled: 0,
                effectiveTotal: 0,
                dueThisWeek: 0, overdue: 0,
                dueThisWeekStages: 0, overdueStages: 0,
                onTimeRate: 0, avgCycleDays: 0,
            };
            const stageStats = stages.map(s => ({ key: s.key, label: s.label, planned: 0, done: 0, onTime: 0, lateDone: 0, overdue: 0, pending: 0 }));
            const statusCount = { '已完成': 0, '已发文': 0, '进行中': 0, '未开始': 0, '已延误': 0, '已取消': 0, '其他': 0 };
            const priorityCount = { '高': 0, '中': 0, '普通': 0, '低': 0, '未设': 0 };

            const deptAgg = new Map();
            const monthAgg = new Map();
            for (let i = 0; i < 12; i++) {
                const d = new Date(today.getFullYear(), today.getMonth() - 11 + i, 1);
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                monthAgg.set(key, { month: key, finished: 0, delayed: 0 });
            }

            const dueThisWeekRows = [];
            const overdueRows = [];
            const recentDoneRows = [];
            const overduePlanIds = new Set();
            const dueWeekPlanIds = new Set();

            let cycleSum = 0, cycleCount = 0;
            let onTimePlansDone = 0;

            for (const p of plans) {
                kpi.total++;
                const status = this.getPlanStatus(p);
                const priority = this.getPlanPriority(p) || '';
                const dept = p.dept || '-';
                const fileName = this.getPlanFileName(p);
                const owner = this.getPlanOwner(p);

                if (statusCount[status] !== undefined) statusCount[status]++;
                else statusCount['其他']++;
                if (priorityCount[priority] !== undefined) priorityCount[priority]++;
                else if (!priority) priorityCount['未设']++;
                else priorityCount['普通']++;

                const isDone = STATUS_FINISH.includes(status);
                const isCancel = STATUS_CANCEL.includes(status);
                const isDelayed = status === '已延误';
                if (isDone) kpi.done++;
                if (isDelayed) kpi.delayed++;
                if (status === '进行中') kpi.inProgress++;
                if (status === '未开始') kpi.notStarted++;
                if (isCancel) kpi.cancelled++;

                if (!deptAgg.has(dept)) deptAgg.set(dept, { dept, total: 0, effective: 0, done: 0, delayed: 0, inProgress: 0, onTimeDone: 0 });
                const da = deptAgg.get(dept);
                da.total++;
                if (!isCancel) da.effective++;
                if (isDone) da.done++;
                if (isDelayed) da.delayed++;
                if (status === '进行中') da.inProgress++;

                // 阶段统计 —— 已取消计划完全排除
                let allOnTime = true;
                let lastActualDate = null;
                stages.forEach((stage, idx) => {
                    const state = this.getPlanStageState(p, stage, today);
                    if (!isCancel) {
                        if (state.hasDue) stageStats[idx].planned++;
                        if (state.done) stageStats[idx].done++;
                        if (state.onTime) stageStats[idx].onTime++;
                        if (state.lateDone) { stageStats[idx].lateDone++; allOnTime = false; }
                        if (state.overdue) { stageStats[idx].overdue++; allOnTime = false; }
                        if (!state.done && !state.overdue && state.hasDue) stageStats[idx].pending++;
                    }

                    const due = parseDate(state.dueRaw);
                    if (due && !state.done && !isCancel) {
                        if (due.getTime() < today.getTime()) {
                            overdueRows.push({ id: p.id, dept, fileName, owner, status, stage: stage.label, due: state.dueRaw, daysOver: Math.floor((today - due) / 86400000) });
                            overduePlanIds.add(p.id);
                            kpi.overdueStages++;
                        } else if (due.getTime() <= weekEnd.getTime()) {
                            dueThisWeekRows.push({ id: p.id, dept, fileName, owner, status, stage: stage.label, due: state.dueRaw, daysLeft: Math.ceil((due - today) / 86400000) });
                            dueWeekPlanIds.add(p.id);
                            kpi.dueThisWeekStages++;
                        }
                    }
                    const act = parseDate(state.actualRaw);
                    if (act && (!lastActualDate || act > lastActualDate)) lastActualDate = act;
                });

                if (isDone && !isCancel) {
                    if (allOnTime) { onTimePlansDone++; da.onTimeDone++; }
                    const created = parseDate(p.createdAt || p.submittedAt);
                    if (created && lastActualDate) {
                        const days = (lastActualDate - created) / 86400000;
                        if (days >= 0 && days < 365 * 2) { cycleSum += days; cycleCount++; }
                    }
                    if (lastActualDate) recentDoneRows.push({ id: p.id, dept, fileName, owner, status, doneAt: lastActualDate.toISOString() });
                }

                // 月度趋势：统一按计划月份归因
                const planMonth = this.getPlanMonth(p) || '';
                if (monthAgg.has(planMonth)) {
                    if (isDone) monthAgg.get(planMonth).finished++;
                    if (isDelayed) monthAgg.get(planMonth).delayed++;
                }
            }

            kpi.effectiveTotal = kpi.total - kpi.cancelled;
            kpi.dueThisWeek = dueWeekPlanIds.size;
            kpi.overdue = overduePlanIds.size;
            kpi.onTimePlansDone = onTimePlansDone;
            kpi.onTimeRate = kpi.effectiveTotal ? Math.round((onTimePlansDone / kpi.effectiveTotal) * 100) : 0;
            kpi.avgCycleDays = cycleCount ? Math.round(cycleSum / cycleCount) : 0;

            // 部门：分母排除已取消
            const deptRows = Array.from(deptAgg.values()).map(d => ({
                ...d,
                onTimeRate: d.effective ? Math.round((d.onTimeDone / d.effective) * 100) : 0,
                finishRate: d.effective ? Math.round((d.done / d.effective) * 100) : 0,
            })).sort((a, b) => b.delayed - a.delayed || a.onTimeRate - b.onTimeRate);

            overdueRows.sort((a, b) => b.daysOver - a.daysOver);
            dueThisWeekRows.sort((a, b) => a.daysLeft - b.daysLeft);
            recentDoneRows.sort((a, b) => new Date(b.doneAt) - new Date(a.doneAt));

            return {
                kpi, stageStats, statusCount, priorityCount, deptRows,
                monthRows: Array.from(monthAgg.values()),
                dueThisWeekRows, overdueRows, recentDoneRows,
                allPlans: plans,
            };
        },

        renderPlanPublishedWeeklyStatsTable(stats) {
            if (this.planPublishedWeeklyStatsError) {
                return `
                    <div class="wp-dashboard-main pdb-release-empty">
                        <div class="pdb-release-empty-title">发布统计加载失败</div>
                        <div class="muted">${escapeHTML(this.planPublishedWeeklyStatsError)}</div>
                        <button type="button" class="pdb-release-refresh" onclick="app.refreshPlanPublishedWeeklyStats()">重新加载</button>
                    </div>
                `;
            }
            if (!stats) {
                return `
                    <div class="wp-dashboard-main pdb-release-empty" role="status">正在加载…</div>
                `;
            }
            const rows = Array.isArray(stats.rows) ? stats.rows : [];
            const groups = rows.map(row => [row, Array.isArray(row.files) ? row.files : []]);
            groups.push([null, Array.isArray(stats.noDateFiles) ? stats.noDateFiles : []]);
            const {months, depts} = this.getPlanDashboardFilters();
            const {page, visible} = pageBoardGroups(groups, 'board-release-history', JSON.stringify([boardFileAccount(), months, depts]));
            const weeks = visible.filter(([row]) => row);
            const missingDateFiles = visible.find(([row]) => !row)?.[1] || [];
            const openWeeks = new Set(Array.from(document.querySelectorAll('.wp-week-files[open][data-week]'), el => el.dataset.week));
            const generatedAt = stats.generatedAt ? new Date(stats.generatedAt) : null;
            const generatedLabel = generatedAt && !Number.isNaN(generatedAt.getTime())
                ? `${generatedAt.getFullYear()}-${String(generatedAt.getMonth() + 1).padStart(2, '0')}-${String(generatedAt.getDate()).padStart(2, '0')} ${String(generatedAt.getHours()).padStart(2, '0')}:${String(generatedAt.getMinutes()).padStart(2, '0')}`
                : '';
            const fileRows = (files) => (Array.isArray(files) ? files : []).map(file => `
                <tr>
                    <td class="pdb-release-date">${escapeHTML(file.date || '-')}</td>
                    <td>${escapeHTML(file.dept || '-')}</td>
                    <td>${escapeHTML(file.level || '-')}</td>
                    <td title="${escapeHTML(file.name || '')}">${escapeHTML(file.name || '-')}</td>
                    <td title="${escapeHTML(file.module || '')}">${escapeHTML(file.module || '-')}</td>
                </tr>
            `).join('');
            const noDateRows = missingDateFiles.length ? `
                <tr class="pdb-release-issue-row">
                    <td><span class="pdb-release-tag issue">日期缺失</span></td>
                    <td class="num issue">${stats.noDateFiles.length}</td>
                    <td><div class="wp-table-scroll">
                        <table class="pdb-release-file-table">
                            <thead><tr><th>日期</th><th>部门</th><th>层级</th><th>文件名称</th><th>业务模块</th></tr></thead>
                            <tbody>${fileRows(missingDateFiles)}</tbody>
                        </table></div>
                    </td>
                </tr>
            ` : '';
            const main = `<div class="pdb-release-history"><div class="pdb-release-table-wrap">
                        <table class="wp-db-tbl pdb-release-week-table">
                            <thead>
                                <tr><th style="width:180px;">周期间</th><th class="num" style="width:86px;">发布数</th><th>本周发布文件</th></tr>
                            </thead>
                            <tbody>
                                ${weeks.map(([row, files]) => `
                                    <tr class="${row.isFuture ? 'pdb-release-future-row' : ''}">
                                        <td>
                                            <div class="pdb-release-week">${escapeHTML(row.weekLabel || `${row.weekStart || ''}~${row.weekEnd || ''}`)}</div>
                                            ${row.isFuture ? '<span class="pdb-release-tag issue">未来日期</span>' : ''}
                                        </td>
                                        <td class="num strong">${Number(row.count || 0)}</td>
                                        <td>
                                            <details class="wp-week-files" data-week="${escapeHTML(row.weekStart)}" ${openWeeks.has(row.weekStart) ? 'open' : ''}><summary aria-label="查看文件，${escapeHTML(row.weekLabel || [row.weekStart,row.weekEnd].filter(Boolean).join(' 至 '))}">查看文件</summary><div class="wp-table-scroll"><table class="pdb-release-file-table">
                                                <thead><tr><th>发布日期</th><th>部门</th><th>层级</th><th>文件名称</th><th>业务模块</th></tr></thead>
                                                <tbody>${fileRows(files)}</tbody>
                                            </table></div></details>
                                        </td>
                                    </tr>
                                `).join('') || (!missingDateFiles.length ? '<tr><td colspan="3" class="muted" style="text-align:center;padding:24px;">暂无发布记录</td></tr>' : '')}
                                ${noDateRows}
                            </tbody>
                        </table>
                    </div>${FileViews.pageControl('board-release-history', page)}</div>`;
            const side = `<div class="wp-release-facts"><h3>发布概况</h3>
                <dl class="pdb-release-summary wp-metric-strip">
                        <div><dt>专项已发布文件</dt><dd>${Number(stats.totalPublished || 0)}<small>份</small></dd></div>
                        <div><dt>覆盖周数</dt><dd>${Number(stats.weekCount || 0)}<small>周</small></dd></div>
                        <div><dt>未来日期</dt><dd class="${Number(stats.futureCount || 0) ? 'issue' : ''}">${Number(stats.futureCount || 0)}<small>份</small></dd></div>
                        <div><dt>日期缺失</dt><dd class="${Number(stats.noDateCount || 0) ? 'issue' : ''}">${Number(stats.noDateCount || 0)}<small>份</small></dd></div>
                    </dl>
                <div class="wp-week-heading">${generatedLabel ? `<time datetime="${generatedAt.toISOString()}">更新于 ${escapeHTML(generatedLabel)}</time>` : ''}
                    <button type="button" class="btn btn-outline pdb-release-refresh" onclick="app.refreshPlanPublishedWeeklyStats()">刷新</button></div></div>`;
            return this.renderPlanDashboardSplit(main,side);
        },

        getPlanDashboardCharts(data) {
            const pct = (value, total) => total ? Math.round(value * 100 / total) : 0;
            const group = counts => Object.entries(counts).filter(([, value]) => value > 0);
            const positions = data.deptRows.filter(row => row.total > 0).sort((a,b) => b.finishRate-a.finishRate || b.total-a.total || a.dept.localeCompare(b.dept,'zh-Hans-CN')).slice(0,14);
            const progressColumns = ['计划','已完成','按时率','完成率'];
            return [
                { key:'trend', title:'月度完成与延误', kind:'trend', columns:['已完成','已延误'], unit:'项',
                    note:`${data.monthRows[0]?.month || ''} 至 ${data.monthRows.at(-1)?.month || ''}`,
                    rows:data.monthRows.map(row => [row.month,row.finished,row.delayed]) },
                { key:'funnel', title:'各阶段执行进度', kind:'progress', columns:progressColumns, unit:'项 / %',
                    rows:data.stageStats.map(row => [row.label,row.planned,row.done,pct(row.onTime,row.planned),pct(row.done,row.planned)]) },
                { key:'status', title:'状态分布', kind:'distribution', columns:['计划'], unit:'项', rows:group(data.statusCount) },
                { key:'dept', title:'部门完成率排行', kind:'ranking', columns:[...progressColumns,'已延误'], note:data.deptRows.length>14 ? '前 14 个部门' : '', unit:'项 / %',
                    rows:positions.map(row => [row.dept,row.total,row.done,row.onTimeRate,row.finishRate,row.delayed]) },
                { key:'priority', title:'优先级构成', kind:'composition', columns:['计划'], unit:'项', rows:group(data.priorityCount) }
            ];
        },

        readPlanPriority(button) {
            const chart = button.closest('.wp-db-chart-cell');
            chart.querySelectorAll('[data-priority-entry]').forEach(row => row.setAttribute('aria-pressed',String(row === button)));
            chart.querySelectorAll('.wp-priority-stack i').forEach(segment => {
                segment.classList.toggle('wp-picked', segment.dataset.priority === button.dataset.priority);
            });
        },

        renderPlanChartCard(chart) {
            const hasValues = chart.rows.some(row => row.slice(1).some(Number));
            const id = 'pdb-chart-' + chart.key;
            let plot = '';
            if (!hasValues) {
                plot = `<div class="wp-chart-empty">${chart.kind === 'trend' ? '当前范围内没有完成或延误记录' : '当前范围内没有可绘制的数值'}</div>`;
            } else if (chart.kind === 'composition') {
                const sum = chart.rows.reduce((n,row) => n + row[1],0);
                const segments = chart.rows.map(([label,n]) => `<i data-priority="${escapeHTML(label)}" style="flex:${n}"></i>`).join('');
                const entries = chart.rows.map(([label,n]) => {
                    const percent = Math.round(100*n/sum);
                    return `<button type="button" data-priority-entry data-priority="${escapeHTML(label)}" aria-pressed="false" aria-label="${escapeHTML(label)}优先级，${n}项，占${percent}%" onclick="app.readPlanPriority(this)"><i></i><span>${escapeHTML(label)}</span><strong>${n} 项</strong><small>${percent}%</small></button>`;
                }).join('');
                plot = `<div class="wp-priority-plot" id="${id}"><div class="wp-priority-stack" aria-hidden="true">${segments}</div>${entries}</div>`;
            } else {
                const size = chart.kind === 'ranking' ? ` style="height:${Math.max(190,chart.rows.length*27)}px"` : '';
                plot = `<div class="wp-db-chart-box"${size}><canvas id="${id}" role="img" aria-labelledby="${id}-title" aria-describedby="${id}-summary"></canvas></div>`;
            }
            return `<section class="wp-db-chart-cell wp-plot-${chart.kind}" aria-labelledby="${id}-title">
                <div class="wp-db-chart-head"><h3 id="${id}-title">${escapeHTML(chart.title)}</h3>${chart.kind !== 'composition' ? `<span>${escapeHTML([chart.unit,chart.note].filter(Boolean).join(' · '))}</span>` : ''}</div>
                ${plot}${chart.kind !== 'composition' ? `<output class="wp-chart-readout" role="status" aria-live="polite" id="${id}-readout" hidden></output>
                <details class="wp-chart-data"><summary id="${id}-summary" aria-label="查看${escapeHTML(chart.title)}数据，共 ${chart.rows.length} 行">查看数据</summary>
                    <div class="wp-table-scroll"><table class="wp-table"><thead><tr><th>${chart.kind === 'trend' ? '月份' : chart.key === 'dept' ? '部门' : '类别'}</th>${chart.columns.map(label => `<th>${label}</th>`).join('')}</tr></thead>
                    <tbody>${chart.rows.map(([label,...values]) => `<tr><th scope="row">${escapeHTML(label)}</th>${values.map((value,index) => `<td>${value}${chart.columns[index].endsWith('率') ? '%' : ''}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${chart.columns.length+1}">暂无记录</td></tr>`}</tbody></table></div>
                </details>` : ''}</section>`;
        },

        renderPlanTools(label, buttons) {
            return `<details class="wp-list-tools" name="board-shell-menu"><summary class="board-gear" aria-label="${escapeHTML(label)}" title="${escapeHTML(label)}"><svg class="board-icon" aria-hidden="true"><use href="#bi-settings"/></svg></summary>
                <div onclick="this.parentElement.open=false">${buttons}</div></details>`;
        },

        focusPlanFollowUp(key) {
            this.planFollowUp = key;
            this.planAgendaDay = '';
            this.planAgendaMonth = '';
            this.renderPlanDashboardPage(true);
            document.querySelector(`[data-plan-follow="${key}"]`)?.focus({preventScroll:true});
        },

        setPlanDashboardPane(pane) {
            const board = document.querySelector('.wp-dashboard');
            if (!board) return;
            board.dataset.pane = pane;
            board.querySelector(pane === 'detail' ? '.wp-dashboard-back' : '.wp-dashboard-forward')?.focus({preventScroll:true});
        },

        planDashboardDetailLabel() {
            return {work:'日历与进度',analysis:'状态与优先级',history:'发布概况'}[this.planDashboardTab || 'work'];
        },

        renderPlanDashboardSplit(main, side, classes = '') {
            return `<section class="wp-dashboard-main ${classes}">${main}</section>
                <aside class="wp-dashboard-side" id="wpDashboardInspector" aria-label="${this.planDashboardDetailLabel()}">
                    <button type="button" class="wp-dashboard-back wp-link" onclick="app.setPlanDashboardPane('list')">‹ 返回列表</button>
                    ${side}</aside>`;
        },

        selectPlanAgendaDate(value, monthOnly = false) {
            const lastDay = this.planAgendaDay;
            if (monthOnly) this.planAgendaMonth = value;
            this.planAgendaDay = monthOnly || value === this.planAgendaDay ? '' : value;
            this.renderPlanDashboardPage(true);
            const calendar = document.querySelector('.wp-agenda-calendar');
            if (!calendar) return;
            const board = calendar.closest('.wp-dashboard');
            if (!monthOnly && board.dataset.pane === 'detail' && board.querySelector('.wp-dashboard-back')?.getClientRects().length) {
                this.setPlanDashboardPane('list');
                return;
            }
            if (!calendar.getClientRects().length) {
                board.querySelector('.wp-dashboard-forward')?.focus({preventScroll:true});
                return;
            }
            const target = this.planAgendaDay || value || lastDay;
            const focus = monthOnly ? calendar.querySelector('[data-calendar-month]:not(:disabled)')
                : calendar.querySelector(`[data-agenda-day="${target}"]`);
            (focus || calendar.querySelector('[data-agenda-day]') || calendar.querySelector('h3'))?.focus({preventScroll:true});
        },

        renderPlanAgendaCalendar(groups) {
            const days = [...groups.keys()].filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day));
            const months = [...new Set(days.map(day => day.slice(0,7)))].sort();
            const month = months.includes(this.planAgendaMonth) ? this.planAgendaMonth : (days[0] || formatLocalDate(new Date())).slice(0,7);
            const [year, m] = month.split('-').map(Number);
            const weekday = (new Date(year,m-1,1).getDay()+6)%7;
            const length = new Date(year,m,0).getDate();
            const index = months.indexOf(month);
            const arrow = (step, label) => {
                const next = months[index+step];
                return `<button type="button" data-calendar-month aria-label="${label}" ${next ? `onclick="app.selectPlanAgendaDate('${next}',true)"` : 'disabled'}>${step<0?'‹':'›'}</button>`;
            };
            const current = formatLocalDate(new Date());
            const cells = Array.from({length},(_,i)=>{
                const key = month+'-'+String(i+1).padStart(2,'0');
                const count = groups.get(key)?.length || 0;
                if (!count) return `<span${current===key?' class="wp-today"':''}>${i+1}</span>`;
                return `<button type="button" data-agenda-day="${key}" aria-label="${key}，${count} 项计划" aria-pressed="${key===this.planAgendaDay}" class="${current===key?'wp-today':''}" onclick="app.selectPlanAgendaDate('${key}')">${i+1}</button>`;
            }).join('');
            return `<section class="wp-agenda-calendar" aria-label="按日期查看"><div class="wp-calendar-pane">
                <header><h3>${year} 年 ${m} 月</h3><div>${arrow(-1,'上一个有计划的月份')}${arrow(1,'下一个有计划的月份')}</div></header>
                <div class="wp-calendar-grid">${[...'一二三四五六日'].map(s=>`<b aria-hidden="true">${s}</b>`).join('')}${'<i aria-hidden="true"></i>'.repeat(weekday)}${cells}</div></div></section>`;
        },

        inspectQueuePlan(button) {
            this._queuePlanId = button.dataset.planId;
            const queue = button.closest('.wp-work-queue');
            queue.querySelectorAll('.wp-queue-row').forEach(row => row.setAttribute('aria-pressed', String(row === button)));
            this.openModal('planDetail', this._queuePlanId);
        },

        planAgendaPage(selected, name) {
            const term = (this._planQueueSearch || '').trim().toLocaleLowerCase();
            const matching = [];
            for (const [day, rows] of this._planAgendaGroups) {
                if (this.planAgendaDay && this.planAgendaDay !== day) continue;
                const found = term ? rows.filter(({item, stages}) =>
                    [item.fileName,item.dept,item.owner,stages.join('、'),item.status]
                        .join(' ').toLocaleLowerCase().includes(term)) : rows;
                if (found.length) matching.push([day, found]);
            }
            const {months, depts} = this.getPlanDashboardFilters();
            const key = JSON.stringify([boardFileAccount(), selected, this.planAgendaDay, months, depts, term]);
            const {page, visible} = pageBoardGroups(matching, "board-agenda", key);
            const schedule = visible.map(([day,rows])=>{
                const date = new Date(day+'T00:00:00');
                const heading = Number.isNaN(+date) ? day : date.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long',year:'numeric'});
                const dateLabel = Number.isNaN(+date) ? day : date.toLocaleDateString('zh-CN', {
                    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
                    month:'long', day:'numeric'
                }) + '（' + date.toLocaleDateString('zh-CN',{weekday:'short'}) + '）';
                const r = rows[0].item;
                const timing = selected==='overdue' ? `逾期 ${r.daysOver} 天` : selected==='due' ? (r.daysLeft ? `${r.daysLeft} 天后到期` : '今天到期') : '';
                const entries = rows.map(({item:r,stages})=>{
                    return `<li><button type="button" class="wp-queue-row wp-file" data-plan-id="${escapeHTML(r.id)}" aria-pressed="${String(r.id)===this._queuePlanId}" onclick="app.inspectQueuePlan(this)">
                        <span class="wp-record-icon" aria-hidden="true"><svg class="board-icon"><use href="#bi-list"/></svg>${FileViews.glyph}</span>
                        <span class="wp-queue-identity"><strong title="${escapeHTML(r.fileName)}">${escapeHTML(r.fileName)}</strong><small>${escapeHTML([r.dept,r.owner].filter(Boolean).join(' · '))}</small></span>
                        <span class="wp-queue-stage" title="${escapeHTML(stages.join('、'))}">${escapeHTML(stages.join('、'))}</span>
                        <span class="wp-status" data-state="${escapeHTML(r.status)}">${escapeHTML(r.status)}</span><span class="wp-chevron" aria-hidden="true"></span></button></li>`;
                }).join('');
                return `<section class="wp-agenda-day"><h4><time datetime="${escapeHTML(day)}" aria-label="${escapeHTML(heading)}" title="${escapeHTML(heading)}">${escapeHTML(dateLabel)}</time>${timing ? `<span class="wp-queue-date">${timing}</span>` : ''}</h4><ul class="wp-queue-rows" ${boardGridAttrs("board-agenda")}>${entries}</ul></section>`;
            }).join('');
            const empty = term ? '<p class="wp-queue-no-match wp-empty" role="status">没有匹配的跟进计划</p>'
                : `<p class="wp-empty">当前范围没有${name}的计划</p>`;
            return {schedule: schedule || empty, page};
        },

        refreshPlanAgendaPage(queue) {
            const {schedule, page} = this.planAgendaPage(queue.dataset.queue, queue.dataset.queueName);
            const list = queue.querySelector('#wp-follow-items');
            list.innerHTML = schedule;
            list.scrollTop = 0;
            queue.querySelector('.board-file-density').outerHTML = boardColumnFooter("board-agenda", page);
        },

        searchPlanQueue(input) {
            this._planQueueSearch = input.value;
            this.refreshPlanAgendaPage(input.closest('.wp-work-queue'));
        },

        renderPlanFollowUp(data) {
            const queues = {
                overdue: {name:'已逾期', icon:'clock', rows:data.overdueRows},
                due: {name:'本周到期', icon:'calendar', rows:data.dueThisWeekRows},
                recent: {name:'最近完成', icon:'check', rows:data.recentDoneRows}
            };
            const selected = this.planFollowUp || Object.keys(queues).find(key=>queues[key].rows.length) || 'overdue';
            const queue = queues[selected];
            const byPlan = new Map();
            for (const item of queue.rows) {
                const key = String(item.id);
                if (!byPlan.has(key)) byPlan.set(key,{item,stages:[]});
                if (item.stage) byPlan.get(key).stages.push(item.stage);
            }
            const groups = new Map();
            for (const entry of byPlan.values()) {
                const r = entry.item;
                const day = r.due ? this.formatPlanDate(r.due) : formatLocalDate(new Date(r.doneAt));
                if (!groups.has(day)) groups.set(day,[]);
                groups.get(day).push(entry);
            }
            if (!groups.has(this.planAgendaDay)) this.planAgendaDay = '';
            const icons = {clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 6.5v6l3.5 2"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',check:'<circle cx="12" cy="12" r="8.5"/><path d="m7.5 12 3 3 6-6"/>'};
            const tabs = Object.entries(queues).map(([key,entry])=>{
                const count = new Set(entry.rows.map(row=>String(row.id))).size;
                return `<button type="button" data-plan-follow="${key}" aria-controls="wp-follow-items" aria-label="${entry.name}，${count} 份计划" aria-pressed="${selected===key}" onclick="app.focusPlanFollowUp('${key}')"><svg aria-hidden="true" viewBox="0 0 24 24">${icons[entry.icon]}</svg><span>${entry.name}</span><b>${count}</b></button>`;
            }).join('');
            this._planAgendaGroups = groups;
            const {schedule, page} = this.planAgendaPage(selected, queue.name);
            const k = data.kpi;
            const completion = k.effectiveTotal ? Math.round(100*k.done/k.effectiveTotal) : null;
            const main = `<div class="wp-work-queue" data-queue="${selected}" data-queue-name="${queue.name}">
                <div class="wp-schedule-surface">
                    <div class="wp-queue-tabs" role="group" aria-label="按跟进状态查看">${tabs}</div>
                    <label class="wp-plan-search wp-queue-search"><svg class="board-icon" aria-hidden="true"><use href="#bi-search"/></svg><input type="search" placeholder="搜索当前日程" aria-label="搜索当前日程" value="${escapeHTML(this._planQueueSearch || '')}" oninput="app.searchPlanQueue(this)"></label>
                    <header class="wp-work-head"><h3>${selected==='recent'?'完成日程':'到期日程'}</h3>${FileViews.control('board-agenda','日程文件视图')}${this.planAgendaDay?`<button class="wp-link" onclick="app.selectPlanAgendaDate('')">全部日期</button>`:''}</header>
                    <div id="wp-follow-items">${schedule}</div>
                    ${boardColumnFooter("board-agenda", page)}
                </div></div>`;
            const side = `<div class="wp-agenda-rail">${this.renderPlanAgendaCalendar(groups)}
                <section class="wp-work-summary"><div class="wp-completion-number"><h3>执行进度</h3>
                    <div class="wp-completion-meter" aria-hidden="true"><i style="width:${completion||0}%"></i></div>
                    <strong aria-label="计划完成率 ${completion===null?'暂无数据':completion+'%'}">${completion ?? '—'}${completion!==null?'<small>%</small>':''}</strong></div><p>已完成 <b>${k.done}</b> / 有效计划 <b>${k.effectiveTotal}</b> 项</p>
                    <dl>${[['全部计划',k.total,'项'],['进行中',k.inProgress,'项'],['已延误',k.delayed,'项'],['按时完成率',k.effectiveTotal?k.onTimeRate:'—',k.effectiveTotal?'%':''],['平均周期',k.avgCycleDays,'天']].map(([label,n,unit])=>`<div><dt>${label}</dt><dd>${n}<small>${unit}</small></dd></div>`).join('')}</dl></section></div>`;
            return this.renderPlanDashboardSplit(main,side,'wp-agenda');
        },

        renderPlanDashboardHtml(sectionOnly = false) {
            const d = this.collectPlanDashboardData();
            const deptTblHtml = `
                <h3 class="wp-db-h">各部门执行情况</h3>
                <div class="wp-db-card wp-dept-stats" tabindex="0" role="region" aria-label="各部门执行情况">
                    <table class="wp-db-tbl">
                        <thead><tr><th>部门</th><th class="num">总计划</th><th class="num">已完成</th><th class="num">进行中</th><th class="num">已延误</th><th>按时率</th><th>完成率</th></tr></thead>
                        <tbody>${d.deptRows.map(r => `
                            <tr>
                                <td class="strong">${escapeHTML(r.dept)}</td>
                                <td class="num">${r.total}</td>
                                <td class="num ok">${r.done}</td>
                                <td class="num">${r.inProgress}</td>
                                <td class="num ${r.delayed ? 'issue' : ''}">${r.delayed}</td>
                                <td class="wp-db-rate-cell">${this.renderPlanRate(r.onTimeRate,'按时率')}</td>
                                <td class="wp-db-rate-cell">${this.renderPlanRate(r.finishRate)}</td>
                            </tr>`).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:20px;">暂无数据</td></tr>'}
                    </tbody></table>
                </div>`;

            let section;
            if (this.planDashboardTab === 'analysis') {
                const plots = this.getPlanDashboardCharts(d);
                const distribution = chart => chart.kind === 'composition' || chart.kind === 'distribution';
                const charts = subset => subset.map(chart => this.renderPlanChartCard(chart)).join('');
                section = this.renderPlanDashboardSplit(
                    `<div class="wp-db-charts">${charts(plots.filter(chart => !distribution(chart)))}</div>${deptTblHtml}`,
                    `<div class="wp-analysis-distributions">${charts(plots.filter(distribution))}</div>`
                );
            } else if (this.planDashboardTab === 'history') {
                section = this.renderPlanPublishedWeeklyStatsTable(this.planPublishedWeeklyStats);
            } else {
                section = this.renderPlanFollowUp(d);
            }
            if (sectionOnly) return section;
            const filters = this.getPlanDashboardFilters();
            const availableMonths = this.getPlanDashboardAvailableMonths();
            const allDeptsList = Array.isArray(this.data.depts) ? this.data.depts : [];
            const monthSummary = filters.months.length === 1 ? filters.months[0] : filters.months.length ? `${filters.months.length} 个月` : '全部月份';
            const deptSummary = filters.depts.length === 1 ? filters.depts[0] : filters.depts.length ? `${filters.depts.length} 个部门` : '全部部门';
            const monthChips = availableMonths.map(m => {
                const active = filters.months.includes(m);
                const label = `${m.slice(0, 4)}年${m.slice(5)}月`;
                return `<button type="button" aria-pressed="${active}" class="pdb-chip ${active ? 'active' : ''}" onclick="app.togglePlanDashboardMonth('${escapeHTML(escapeJSStr(m))}')">${escapeHTML(label)}</button>`;
            }).join('');
            const deptChips = allDeptsList.map(dept => {
                const active = filters.depts.includes(dept);
                return `<button type="button" aria-pressed="${active}" class="pdb-chip ${active ? 'active' : ''}" onclick="app.togglePlanDashboardDept('${escapeHTML(escapeJSStr(dept))}')">${escapeHTML(dept)}</button>`;
            }).join('');
            const monthOpen = filters.openPopover === 'month' ? 'open' : '';
            const deptOpen = filters.openPopover === 'dept' ? 'open' : '';
            const filterBar = `
                <div class="pdb-filter-bar">
                    <details class="pdb-filter" ${monthOpen} name="plan-scope" ontoggle="app.setPlanDashboardPopover(this,'month')">
                        <summary>${filters.months.length ? '<span class="pdb-filter-lbl">月份</span>' : ''}<strong>${escapeHTML(monthSummary)}</strong><i class="pdb-arrow">▾</i></summary>
                        <div class="pdb-popover">
                            <div class="pdb-pop-head">选择月份（可多选）<button type="button" onclick="event.preventDefault(); app.clearPlanDashboardMonths()">清空</button></div>
                            <div class="pdb-chips">${monthChips || '<span class="muted">无可用月份</span>'}</div>
                        </div>
                    </details>
                    <details class="pdb-filter" ${deptOpen} name="plan-scope" ontoggle="app.setPlanDashboardPopover(this,'dept')">
                        <summary>${filters.depts.length ? '<span class="pdb-filter-lbl">部门</span>' : ''}<strong>${escapeHTML(deptSummary)}</strong><i class="pdb-arrow">▾</i></summary>
                        <div class="pdb-popover">
                            <div class="pdb-pop-head">选择部门（可多选）<button type="button" onclick="event.preventDefault(); app.clearPlanDashboardDepts()">清空</button></div>
                            <div class="pdb-chips">${deptChips}</div>
                        </div>
                    </details>
                    ${(filters.months.length + filters.depts.length) ? `<button class="pdb-clear-all" onclick="app.clearPlanDashboardScope()">清空全部</button>` : ''}
                </div>`;

            return `
                <div class="wp-db-page wp-dashboard" data-pane="list"><div class="wp-dashboard-frame">
                    <header class="wp-db-page-head">
                    <nav class="wp-tabs" aria-label="计划看板内容">
                        ${[['work','跟进事项','跟进'],['analysis','执行分析','分析'],['history','发布周统计','周统计']].map(([key,label,short]) => `<button type="button" aria-label="${label}" aria-controls="planDashboardPanel" data-plan-tab="${key}" aria-pressed="${key === (this.planDashboardTab || 'work')}" onclick="app.setPlanDashboardTab('${key}')"><span data-full-label>${label}</span><span data-compact-label aria-hidden="true">${short}</span></button>`).join('')}
                    </nav>
                        <div class="wp-db-page-actions">
                            ${this.renderPlanTools('计划看板工具', `<button type="button" onclick="app.openPlanCompletionReport()">完成报表</button><button type="button" onclick="app.showPlanView()">计划清单</button>`)}
                        </div>
                        ${filterBar}
                        <button type="button" class="wp-dashboard-forward wp-link" aria-controls="wpDashboardInspector" onclick="app.setPlanDashboardPane('detail')">${this.planDashboardDetailLabel()} ›</button>
                    </header>
                    <div class="wp-dashboard-panel" id="planDashboardPanel">${section}</div></div>
                </div>`;
        },

        renderPlanDashboardCharts() {
            const Chart = window.Chart;
            const board = document.querySelector('.wp-dashboard');
            if (!Chart || !board) return;
            const style = getComputedStyle(board);
            const font = { family: style.fontFamily, size: parseFloat(style.getPropertyValue('--wb-caption')) || 10 };
            const muted = style.getPropertyValue('--wb-muted').trim();
            const palette = { planned:'#d7dce1', done:'#4b775b', rate:'#537796', late:style.getPropertyValue('--wb-accent').trim(), warn:'#ad751f', neutral:'#8e97a4' };
            const categoryColors = { '已完成':palette.done,'已发文':'#528c89','进行中':palette.rate,'已延误':palette.late,'未开始':'#adb5bc','已取消':'#757d85','其他':palette.warn,
                '高':palette.late,'中':palette.warn,'普通':palette.rate,'低':'#769a83','未设':palette.neutral };
            const grid = { color:'rgba(65,78,92,.10)', drawTicks:false };
            const valueAxis = { beginAtZero:true, grace:'12%', border:{ display:false }, grid, ticks:{ precision:0, color:muted, font } };
            for (const spec of this.getPlanDashboardCharts(this.collectPlanDashboardData())) {
                if (spec.kind === 'composition') continue;
                const canvas = document.getElementById('pdb-chart-' + spec.key);
                if (!canvas) continue;
                Chart.getChart(canvas)?.destroy();
                const values = index => spec.rows.map(row => row[index]);
                const short = (str, n) => [...String(str)].length > n ? [...String(str)].slice(0,n-1).join('')+'…' : str;
                const crowded = canvas.parentElement.clientWidth < 480 && spec.rows.length > 7;
                const detail = (row, i) => `${spec.columns[i]} ${row[i+1]}${spec.columns[i].endsWith('率') ? '%' : ''}`;
                const config = {
                    type:'bar', plugins:[planChartPointer], data:{labels:values(0),datasets:[]}, options:{
                        responsive:true, maintainAspectRatio:false,
                        animation:matchMedia('(prefers-reduced-motion: reduce)').matches ? false : {duration:240},
                        interaction:{mode:'index',intersect:false},
                        onClick:(_event, hits) => {
                            if (!hits.length) return;
                            const row = spec.rows[hits[0].index];
                            const output = document.getElementById(canvas.id+'-readout');
                            output.textContent = [row[0], ...spec.columns.map((_, i) => detail(row, i))].join(' · ');
                            output.hidden = false;
                        },
                        plugins:{
                            legend:{position:'bottom',labels:{font,color:muted,usePointStyle:true,pointStyle:'circle',boxWidth:7,boxHeight:7,padding:10}},
                            tooltip:{titleFont:font,bodyFont:font,callbacks:{
                                title:items => spec.rows[items[0].dataIndex][0],
                                label:ctx => detail(spec.rows[ctx.dataIndex],ctx.datasetIndex)
                            }},
                            datalabels:{font,display:false}
                        }
                    }
                };
                const options = config.options;
                if (spec.kind === 'distribution') {
                    config.type='doughnut';
                    options.cutout='75%';
                    options.interaction={mode:'nearest',intersect:true};
                    const total = values(1).reduce((sum,n) => sum+n,0);
                    config.plugins.push({id:'planStatusTotal',afterDraw(chart) {
                        const arc=chart.getDatasetMeta(0).data[0];
                        if (!arc || arc.innerRadius<28) return;
                        const ctx=chart.ctx;
                        ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
                        ctx.fillStyle=style.color;ctx.font='600 '+style.getPropertyValue('--wb-heading').trim()+' '+font.family;
                        ctx.fillText('共 '+total+' 项',arc.x,arc.y,Math.max(22,arc.innerRadius*1.7));ctx.restore();
                    }});
                    config.data.datasets=[{data:values(1),backgroundColor:values(0).map(label => categoryColors[label] || palette.neutral),borderColor:'#fff',borderWidth:2,
                        datalabels:{display:ctx=>values(1)[ctx.dataIndex]/total>=.1,font,color:'#fff',formatter:value=>value}}];
                } else if (spec.kind === 'ranking') {
                    options.indexAxis='y';
                    options.scales={
                        y:{grid:{display:false},border:{display:false},ticks:{font,color:muted,callback(value){return short(this.getLabelForValue(value), crowded ? 6 : 10);}}},
                        x:{...valueAxis,min:0,max:100,ticks:{color:muted,font,maxTicksLimit:5,callback:value=>value+'%'}}
                    };
                    options.plugins.legend.display=false;
                    options.plugins.tooltip.callbacks.label=ctx => detail(spec.rows[ctx.dataIndex],3);
                    options.plugins.tooltip.callbacks.afterLabel=ctx => `已完成 ${spec.rows[ctx.dataIndex][2]} / 总计划 ${spec.rows[ctx.dataIndex][1]}`;
                    config.data.datasets=[{label:'完成率',data:values(4),backgroundColor:palette.done,borderRadius:6,maxBarThickness:13,minBarLength:1,
                        datalabels:{display:true,anchor:'end',align:ctx=>values(4)[ctx.dataIndex]>83?'start':'end',color:ctx=>values(4)[ctx.dataIndex]>83?'#fff':muted,font,formatter:n=>n+'%'}}];
                } else {
                    options.scales={
                        x:{border:{display:false},grid:{display:false},ticks:{color:muted,font,maxRotation:0,autoSkip:true, callback(value) {
                            const label = this.getLabelForValue(value);
                            return spec.kind === 'trend' ? label.slice(2) : short(label, crowded ? 4 : 7);
                        }}},
                        y:valueAxis
                    };
                    if (spec.kind === 'progress') {
                        options.scales.rate={beginAtZero:true,max:100,position:'right',border:{display:false},grid:{display:false},ticks:{color:muted,font,maxTicksLimit:4,callback:v=>v+'%'}};
                        const bar = (index,color) => ({type:'bar',label:spec.columns[index-1],data:values(index),backgroundColor:color,yAxisID:'y',borderRadius:3,
                            maxBarThickness:32,datalabels:{display:!crowded,anchor:'end',align:'top',offset:1,font,color:muted,formatter:v=>v||''}});
                        config.data.datasets=[bar(1,palette.planned),bar(2,palette.done),
                            {type:'line',label:'按时率',data:values(3),yAxisID:'rate',borderColor:palette.rate,backgroundColor:palette.rate,
                            pointRadius:3,borderWidth:2,tension:.15,order:-1}];
                        options.plugins.tooltip.callbacks.afterBody=items => {
                            const row=spec.rows[items[0].dataIndex];
                            return spec.columns.slice(3).map((_,i)=>detail(row,i+3));
                        };
                    } else {
                        config.type='line';
                        config.data.datasets=[palette.done,palette.late].map((color,i)=>({
                            label:spec.columns[i],data:values(i+1),borderColor:color,backgroundColor:color+'17',fill:true,pointBackgroundColor:color,pointRadius:3,borderWidth:2,tension:.15,
                            datalabels:{display:ctx=>!crowded && ctx.dataset.data[ctx.dataIndex]>0,anchor:'end',align:i?'bottom':'top',font,color,formatter:v=>v}
                        }));
                    }
                }
                new Chart(canvas,config);
            }
        },

        openPlanCompletionReport() {
            FileViews.resetPage('board-report-exceptions');
            const modal = document.getElementById('appModal');
            const title = document.getElementById('modalTitle');
            const body = document.getElementById('modalFormContainer');
            const footer = document.getElementById('modalFooter');
            if (!modal || !title || !body || !footer) return;
            const scope = this.currentViewType === 'planDashboard'
                ? this.getPlanDashboardFilters()
                : { months: [this.currentPlanMonth].filter(Boolean), depts: [this.currentPlanDept].filter(Boolean) };
            this.currentPlanReportMonths = scope.months.length ? [...scope.months] : this.getPlanReportAvailableMonths();
            this.currentPlanReportDepts = [...scope.depts];
            this.currentPlanReportMode = 'all';
            this.currentPlanReportPendingMonths = null;
            this.currentPlanReportPendingDepts = null;
            modal.classList.remove('guide-modal', 'org-settings-modal', 'org-transfer-modal');
            modal.classList.add('wide-modal', 'plan-report-wide-modal');
            modal.style.height = '';
            body.style.display = 'block';
            title.textContent = '计划完成报表';
            footer.innerHTML = `<button class="btn btn-outline" onclick="document.getElementById('appModal').close()">关闭报表</button>`;
            modal.showModal();
            this.renderPlanCompletionReportBody();
        },

        getFilteredPlans(scope = this.getPlanListFilters()) {
            const term = (this.planSearch || '').trim().toLocaleLowerCase();
            return (this.data.plans || []).filter(p => {
                if (term && ![this.getPlanFileName(p),p.dept,this.getPlanOwner(p)].some(value => String(value || '').toLocaleLowerCase().includes(term))) return false;
                if (scope.month && this.planValue(p, ['month','planMonth'], scope.month) !== scope.month) return false;
                if (scope.dept && p.dept !== scope.dept) return false;
                if (scope.status && this.getPlanStatus(p) !== scope.status) return false;
                if (scope.priority && this.getPlanPriority(p) !== scope.priority) return false;
                return true;
            }).sort((a, b) => String(a.dept || '').localeCompare(String(b.dept || ''), 'zh-Hans-CN'));
        },

        buildPlanReminderText(plan) {
            const trainingStage = this.getPlanStageDefs().find(stage => stage.key === 'training');
            const auditStage = this.getPlanStageDefs().find(stage => stage.key === 'audit');
            const lines = [
                `### ${this.getPlanFileName(plan)}`,
                `- 部门：${plan.dept || '-'}`,
                `- 责任人：${this.getPlanOwner(plan)}`,
                `- 优先级：${this.getPlanPriority(plan)}`,
                `- 当前状态：${this.getPlanStatus(plan)}`,
                `- 初稿完成：${this.formatPlanDate(plan.draftDue || plan.dateSipoc)} / 实际 ${this.formatPlanDate(plan.draftActual || plan.actSipoc)}`,
                `- 评审完成：${this.formatPlanDate(plan.reviewDue || plan.dateDoc)} / 实际 ${this.formatPlanDate(plan.reviewActual || plan.actDoc)}`,
                `- 发文完成：${this.formatPlanDate(plan.releaseDue || plan.datePub || plan.dateFinal)} / 实际 ${this.formatPlanDate(plan.releaseActual || plan.actPub || plan.actFinal)}`,
                `- 培训完成：${this.formatPlanDate(this.getPlanStageDate(plan, trainingStage.dueKeys))} / 实际 ${this.formatPlanDate(this.getPlanStageDate(plan, trainingStage.actualKeys))}`,
                `- 可稽核：${this.formatPlanDate(this.getPlanStageDate(plan, auditStage.dueKeys))} / 实际 ${this.formatPlanDate(this.getPlanStageDate(plan, auditStage.actualKeys))}`,
            ];
            if (plan.remark) lines.push(`- 备注：${plan.remark}`);
            return lines.join('\n');
        },

        async sendPlanReminder(id) {
            const plan = (this.data.plans || []).find(p => String(p.id) === String(id));
            if (!plan) return showToast('计划不存在', 'error');
            const mobilesText = prompt('请输入需要 @ 的手机号，多个用逗号分隔；留空则不 @');
            if (mobilesText === null) return;
            const atMobiles = mobilesText.split(/[,，\s]+/).map(x => x.trim()).filter(Boolean);
            const userIdsText = prompt('请输入需要 @ 的钉钉用户 ID，多个用逗号分隔；留空则不使用用户 ID @', '');
            if (userIdsText === null) return;
            const atUserIds = userIdsText.split(/[,，\s]+/).map(x => x.trim()).filter(Boolean);
            try {
                const res = await fetch('/api/dingtalk/remind', {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        planId: plan.id,
                        dept: window.boardOrgNames.storageKey(plan.dept),
                        title: `月度文件计划提醒 - ${plan.dept || ''}`,
                        message: this.buildPlanReminderText(plan),
                        atMobiles,
                        atUserIds,
                    }),
                });
                const result = await res.json().catch(() => ({}));
                if (!res.ok || result.ok === false) throw new Error(result.error || '钉钉提醒失败');
                showToast('钉钉提醒已发送');
            } catch (err) {
                showToast(err.message || '钉钉提醒失败', 'error');
            }
        },

        async batchRemindPlans() {
            const plans = this.getFilteredPlans();
            if (!plans.length) return showToast('当前筛选下没有可提醒计划', 'error');
            const ok = confirm(`将按当前筛选结果提醒 ${plans.length} 条计划，是否继续？`);
            if (!ok) return;
            const atMobilesText = prompt('请输入需要统一 @ 的手机号，多个用逗号分隔；留空则不 @');
            if (atMobilesText === null) return;
            const atMobiles = atMobilesText.split(/[,，\s]+/).map(x => x.trim()).filter(Boolean);
            const atUserIdsText = prompt('请输入需要统一 @ 的钉钉用户 ID，多个用逗号分隔；留空则不使用用户 ID @', '');
            if (atUserIdsText === null) return;
            const atUserIds = atUserIdsText.split(/[,，\s]+/).map(x => x.trim()).filter(Boolean);
            const message = plans.map(p => this.buildPlanReminderText(p)).join('\n\n---\n\n');
            try {
                const res = await fetch('/api/dingtalk/remind', {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        title: `月度文件计划批量提醒 - ${this.currentPlanMonth || ''}`,
                        message,
                        atMobiles,
                        atUserIds,
                    }),
                });
                const result = await res.json().catch(() => ({}));
                if (!res.ok || result.ok === false) throw new Error(result.error || '批量提醒失败');
                showToast('批量提醒已发送');
            } catch (err) {
                showToast(err.message || '批量提醒失败', 'error');
            }
        },

        async openDingTalkConfig() {
            try {
                const res = await fetch('/api/dingtalk/config', { credentials: 'include', cache: 'no-store' });
                const config = await res.json().catch(() => ({}));
                if (!res.ok || config.ok === false) throw new Error(config.error || '读取钉钉配置失败');
                const modal = document.getElementById('appModal');
                modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal');
                modal.style.height = 'auto';
                document.getElementById('modalTitle').textContent = '钉钉提醒配置';
                document.getElementById('modalFormContainer').innerHTML = `
                    <div class="form-group">
                        <label class="form-label">启用钉钉提醒</label>
                        <select class="form-select" id="dingEnabled">
                            <option value="true" ${config.enabled ? 'selected' : ''}>启用</option>
                            <option value="false" ${!config.enabled ? 'selected' : ''}>停用</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">钉钉机器人 Webhook</label>
                        <input class="form-input" id="dingWebhook" placeholder="${config.webhookConfigured ? '已配置，留空保持不变' : '请输入 Webhook'}">
                        ${config.webhookPreview ? `<div class="wp-help">当前：${escapeHTML(config.webhookPreview)}</div>` : ''}
                    </div>
                    <div class="form-group">
                        <label class="form-label">加签 Secret</label>
                        <input class="form-input" id="dingSecret" placeholder="${config.secretConfigured ? '已配置，留空保持不变' : '请输入 Secret'}">
                    </div>
                `;
                document.getElementById('modalFooter').innerHTML = `<button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button><button class="btn btn-primary" id="modalSubmitBtn">保存配置</button>`;
                const submit = document.getElementById('modalSubmitBtn');
                submit.onclick = async () => {
                    try {
                        const enabled = document.getElementById('dingEnabled').value === 'true';
                        const webhookUrl = document.getElementById('dingWebhook').value.trim();
                        const secret = document.getElementById('dingSecret').value.trim();
                        const saveRes = await fetch('/api/dingtalk/config', {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ enabled, webhookUrl, secret }),
                        });
                        const saved = await saveRes.json().catch(() => ({}));
                        if (!saveRes.ok || saved.ok === false) throw new Error(saved.error || '保存钉钉配置失败');
                        modal.close();
                        showToast('钉钉配置已保存');
                    } catch (err) {
                        showToast(err.message || '保存钉钉配置失败', 'error');
                    }
                };
                modal.showModal();
            } catch (err) {
                showToast(err.message || '钉钉配置失败', 'error');
            }
        },

        renderPlanDetails(plan, inspector = false) {
            const facts = [
                ['计划月份', this.getPlanMonth(plan)], ['责任部门', plan.dept], ['责任人', this.getPlanOwner(plan)],
                ['文件类型', plan.fileType], ['新建 / 修订', plan.changeType], ['优先级', this.getPlanPriority(plan)]
            ];
            const notes = [
                ['梳理原因', this.planValue(plan, ['reason', '梳理原因'])], ['现状 / 问题', this.planValue(plan, ['currentSituation','situation'])],
                ['是否需体系协助', plan.needHelp], ['协助方式', plan.helpMethod], ['配套记录 / 表单状态', plan.recordStatus],
                ['关联流程 / 系统', plan.relatedProcess], ['备注', this.planValue(plan, ['remark','Remark'])]
            ].filter(([, value]) => value);
            const fields = items => items.map(([key, value]) => `<div><dt>${escapeHTML(key)}</dt><dd>${escapeHTML(value || '—')}</dd></div>`).join('');
            const stages = this.getPlanStageDefs().map(stage => {
                const state = this.getPlanStageState(plan, stage);
                const label = state.done ? '已完成' : state.overdue ? '已逾期' : state.hasDue ? '待完成' : '未排期';
                if (inspector) {
                    const due = state.hasDue ? this.formatPlanDate(state.dueRaw) : '';
                    const actual = state.actualRaw ? this.formatPlanDate(state.actualRaw) : '';
                    return `<li data-stage-state="${label}"><i aria-hidden="true"></i><div><strong>${stage.label}</strong><small>${due ? `<span>计划 <time>${escapeHTML(due)}</time></span>` : ''}${actual ? `<span>实际 <time>${escapeHTML(actual)}</time></span>` : ''}</small></div><span class="wp-status" data-state="${label}">${label}</span></li>`;
                }
                return `<tr><th scope="row">${stage.label}</th><td>${escapeHTML(this.formatPlanDate(state.dueRaw))}</td><td>${escapeHTML(this.formatPlanDate(state.actualRaw))}</td><td><span class="wp-status" data-state="${label}">${label}</span></td></tr>`;
            }).join('');
            const id = escapeHTML(escapeJSStr(plan.id));
            const tools = this.isSpecialAdmin() ? this.renderPlanTools('当前计划工具', `<button type="button" onclick="app.openModal('editPlan','${id}')">编辑计划</button>
                <button type="button" onclick="app.sendPlanReminder('${id}')">发送提醒</button><button type="button" class="wp-delete" onclick="app.deletePlan('${id}')">删除计划</button>`) : '';
            const todos = inspector ? this.getPlanTodoCount(plan) : 0;
            const todoLink = todos ? `<div><dt>部门待办</dt><dd><button type="button" class="wp-link" data-dept="${escapeHTML(plan.dept)}" onclick="app.jumpToOverviewTodo(this.dataset.dept)">${todos} 项 ›</button></dd></div>` : '';
            const planName = escapeHTML(this.getPlanFileName(plan));
            const profile = `<header class="wp-detail-title"><h3 title="${planName}">${planName}</h3><span class="wp-status" data-state="${escapeHTML(this.getPlanStatus(plan))}">${escapeHTML(this.getPlanStatus(plan))}</span>${tools}</header>
                <dl class="wp-facts${inspector ? ' ev-facts' : ''}">${fields(facts)}${todoLink}</dl>`;
            return `<div class="wp-detail">
                ${inspector ? `<div class="wp-plan-profile">${profile}</div>` : profile}
                <section><h4>节点进度</h4>${inspector ? `<ol class="wp-stage-sequence">${stages}</ol>` : `<div class="wp-table-scroll"><table class="wp-table"><thead><tr><th>节点</th><th>计划日期</th><th>实际日期</th><th>进展</th></tr></thead><tbody>${stages}</tbody></table></div>`}</section>
                ${!inspector && notes.length ? `<section><h4>执行说明</h4><dl class="wp-notes">${fields(notes)}</dl></section>` : ''}
            </div>`;
        },

        getPlanListFilters() {
            return { month: this.currentPlanMonth || '', dept: this.currentPlanDept || '',
                status: this.currentPlanStatus || '', priority: this.currentPlanPriority || '' };
        },

        applyPlanListFilters(form) {
            const filters = form ? new FormData(form) : new FormData();
            this.currentPlanMonth = filters.get('month') || '';
            this.currentPlanDept = filters.get('dept') || '';
            this.currentPlanStatus = filters.get('status') || '';
            this.currentPlanPriority = filters.get('priority') || '';
            this.renderPlanView();
        },

        renderPlanFilterFields(scope, compact = false) {
            const select = (name, label, values) => `<label>${label}<select name="${name}" aria-label="${label}">
                <option value="">全部</option>${values.map(v => `<option value="${escapeHTML(v)}" ${scope[name] === v ? 'selected' : ''}>${escapeHTML(v)}</option>`).join('')}</select></label>`;
            return `${compact ? `<input type="hidden" name="month" value="${escapeHTML(scope.month)}">` : `<label>月份<input type="month" name="month" aria-label="月份" value="${escapeHTML(scope.month)}"></label>`}
                ${select('dept', '部门', this.data.depts || [])}
                ${select('status', '状态', ['未开始','进行中','已完成','已延误','已发文','已取消'])}
                ${select('priority', '优先级', ['高','中','普通','低'])}`;
        },

        updatePlanFilterPreview(form) {
            const filters = Object.fromEntries(new FormData(form));
            const count = Object.values(filters).filter(Boolean).length;
            form.querySelector('output').textContent = `${count} 项条件 · ${this.getFilteredPlans(filters).length} 条计划`;
        },

        ensurePlanSelection(plans) {
            let selected = plans.find(plan => String(plan.id) === this._selectedPlanId);
            if (!selected) {
                selected = plans[0];
                this._selectedPlanId = selected ? String(selected.id) : null;
                this._planPane = 'list';
            }
            return selected;
        },

        renderPlanRows(plans) {
            return plans.map(plan => {
                const name = this.getPlanFileName(plan);
                const status = this.getPlanStatus(plan);
                const month = this.getPlanMonth(plan);
                const next = this.getPlanStageDefs().find(stage => !this.isPlanStageDone(plan,stage));
                const date = next && this.getPlanStageDate(plan,next.dueKeys);
                const meta = [plan.dept,this.getPlanOwner(plan),!this.currentPlanMonth && month].filter(Boolean).join(' · ');
                return `<li><button class="wp-record-row wp-file" type="button" aria-label="${escapeHTML(name)}"
                        aria-pressed="${this._selectedPlanId === String(plan.id)}" aria-controls="wpPlanInspector" data-plan-id="${escapeHTML(plan.id)}" onclick="app.inspectPlanRecord(this.dataset.planId)">
                    <span class="wp-record-icon" aria-hidden="true"><svg class="board-icon"><use href="#bi-list"/></svg>${FileViews.glyph}</span>
                    <span class="wp-record-name"><strong title="${escapeHTML(name)}">${escapeHTML(name)}</strong><small title="${escapeHTML(meta)}">${escapeHTML(meta)}</small></span>
                    <span class="wp-record-stage">${escapeHTML(next?.label || '已全部完成')}${date ? `<small>${escapeHTML(this.formatPlanDate(date))}</small>` : ''}</span>
                    <span class="wp-status" data-state="${escapeHTML(status)}">${escapeHTML(status)}</span>
                </button></li>`;
            }).join('') || '<li class="wp-empty">当前条件下没有计划</li>';
        },

        renderPlanInspector(plan) {
            if (!plan) return '';
            return `<button type="button" class="wp-inspector-back wp-link" aria-label="返回清单" onclick="app.returnToPlanList()">‹ 返回清单</button>${this.renderPlanDetails(plan,true)}`;
        },

        inspectPlanRecord(id) {
            const workspace = document.querySelector('.wp-list .board-record-workspace');
            const plan = this.getFilteredPlans().find(item => String(item.id) === id);
            if (!workspace || !plan) return;
            this._selectedPlanId = id;
            this._planPane = 'detail';
            workspace.dataset.pane = 'detail';
            for (const row of workspace.querySelectorAll('.wp-file')) row.setAttribute('aria-pressed', String(row.dataset.planId === id));
            const inspector = workspace.querySelector('#wpPlanInspector');
            inspector.innerHTML = this.renderPlanInspector(plan);
            inspector.scrollTop = 0;
            const back = inspector.querySelector('.wp-inspector-back');
            if (back.offsetWidth) back.focus({ preventScroll:true });
        },

        returnToPlanList() {
            const workspace = document.querySelector('.wp-list .board-record-workspace');
            if (!workspace) return;
            this._planPane = 'list';
            workspace.dataset.pane = 'list';
            workspace.querySelector('.wp-file[aria-pressed="true"]')?.focus({preventScroll:true});
        },

        stepPlanMonth(direction) {
            const [year,month] = (this.currentPlanMonth || formatLocalDate(new Date()).slice(0,7)).split('-').map(Number);
            this.currentPlanMonth = formatLocalDate(new Date(year,month-1+direction,1)).slice(0,7);
            this.renderPlanView();
            document.querySelector(`[data-step-month="${direction}"]`)?.focus({preventScroll:true});
        },

        focusPlanStatus(status) {
            this.currentPlanStatus = this.currentPlanStatus === status ? '' : status;
            this.renderPlanView();
            document.querySelector(`[data-month-status="${CSS.escape(status)}"]`)?.focus({preventScroll:true});
        },

        renderMonthSegments(plans) {
            const monthPlans = this.currentPlanStatus ? this.getFilteredPlans({...this.getPlanListFilters(),status:''}) : plans;
            const counts = new Map();
            for (const plan of monthPlans) {
                const status = this.getPlanStatus(plan) || '未设';
                counts.set(status,(counts.get(status) || 0) + 1);
            }
            const order = ['进行中','已延误','未开始','已完成','已发文','已取消'];
            const statuses = new Set([...order,...counts.keys()]);
            return [...statuses].filter(status => counts.has(status)).map(status => {
                const count = counts.get(status);
                const label = escapeHTML(status + ' · ' + count + ' 条计划');
                return `<button type="button" data-month-status="${escapeHTML(status)}" style="flex-grow:${count}"
                    aria-label="${label}" title="${label}" aria-pressed="${this.currentPlanStatus===status}" aria-controls="wpPlanRows"
                    onclick="app.focusPlanStatus(this.dataset.monthStatus)"></button>`;
            }).join('');
        },

        monthlyPlanPage(plans) {
            const key = JSON.stringify([boardFileAccount(), this.getPlanListFilters(), this.planSearch || '']);
            const page = FileViews.pageWindow("board-plan", plans.length, key);
            const rows = plans.slice(page.start, page.end);
            return {page, rows, selected: this.ensurePlanSelection(rows)};
        },

        searchPlanList(value) {
            this.planSearch = value;
            const plans = this.getFilteredPlans();
            const {page, rows, selected} = this.monthlyPlanPage(plans);
            const list = document.querySelector('.wp-list');
            list.querySelector('.wp-plan-rows').innerHTML = this.renderPlanRows(rows);
            list.querySelector('.wp-record-scroll').scrollTop = 0;
            list.querySelector('.board-file-density').outerHTML = boardColumnFooter("board-plan", page);
            list.querySelector('#wpPlanInspector').innerHTML = this.renderPlanInspector(selected);
            list.querySelector('.board-record-workspace').dataset.pane = this._planPane || 'list';
            list.querySelector('.wp-month-track').innerHTML = this.renderMonthSegments(plans);
            list.querySelector('.wp-search-feedback').textContent = plans.length ? `找到 ${plans.length} 条计划` : '没有匹配的计划';
        },

        renderPlanView() {
            const old = document.querySelector('.wp-list');
            const scroll = old?.querySelector('.wp-record-scroll')?.scrollTop || 0;
            const inspectorScroll = old?.querySelector('#wpPlanInspector')?.scrollTop || 0;
            const plans = this.getFilteredPlans();
            const previous = this._selectedPlanId;
            const {page, rows, selected} = this.monthlyPlanPage(plans);
            const filters = this.getPlanListFilters();
            const applied = [filters.dept,filters.status,filters.priority].filter(Boolean);
            const [year,month] = (filters.month || '').split('-');
            const tools = this.renderPlanTools('计划工具', `${this.isSpecialAdmin() ? '<button type="button" onclick="app.openModal(\'addPlan\')">新建计划</button>' : ''}
                <button type="button" onclick="app.showPlanDashboardView()">计划看板</button><button type="button" onclick="app.openPlanCompletionReport()">完成报表</button>
                ${this.isSpecialAdmin() ? '<button type="button" onclick="app.batchRemindPlans()">批量提醒</button><button type="button" onclick="app.openDingTalkConfig()">提醒配置</button>' : ''}`);
            document.getElementById('mainContent').innerHTML = `<section class="wp-list">
                <div class="board-record-workspace wp-record-workspace" data-pane="${this._planPane || 'list'}">
                    <section class="board-record-browser wp-record-browser" aria-label="计划清单">
                        <div class="wp-register-toolbar">
                            <div class="wp-register-controls"><header class="wp-record-heading"><div class="wp-month-heading">
                            <button type="button" data-step-month="-1" aria-label="上个月" onclick="app.stepPlanMonth(-1)">‹</button>
                            <div class="wp-month-title"><h3>${month ? `${year} 年 ${Number(month)} 月` : '全部月份'}</h3><input type="month" aria-label="选择计划月份" value="${escapeHTML(filters.month)}" onchange="app.currentPlanMonth=this.value;app.renderPlanView()"></div>
                            <button type="button" data-step-month="1" aria-label="下个月" onclick="app.stepPlanMonth(1)">›</button></div>
                            <div class="file-view-tools">${FileViews.control("board-plan","月度文件计划视图")}${tools}</div></header>
                        <div class="wp-toolrow"><label class="wp-plan-search"><svg class="board-icon" aria-hidden="true"><use href="#bi-search"/></svg><input type="search" aria-label="搜索计划" placeholder="搜索文件、部门或责任人" value="${escapeHTML(this.planSearch || '')}" oninput="app.searchPlanList(this.value)"></label>
                            <button class="wp-filter-trigger" type="button" aria-haspopup="dialog" onclick="app.openModal('planFilters')">筛选${applied.length ? `<b>${applied.length}</b>` : ''}</button></div></div>
                        <div class="wp-month-track" role="group" aria-label="按状态筛选计划">${this.renderMonthSegments(plans)}</div>
                        <output class="wp-search-feedback" aria-live="polite"></output>
                        ${applied.length ? `<div class="wp-record-scope">${escapeHTML(applied.join(' · '))}<button type="button" class="wp-link" onclick="app.currentPlanDept=app.currentPlanStatus=app.currentPlanPriority='';app.renderPlanView()">清除筛选</button></div>` : ''}
                        </div>
                        <div class="wp-record-scroll"><ul class="wp-plan-rows" id="wpPlanRows" aria-label="计划记录" ${boardGridAttrs("board-plan")}>${this.renderPlanRows(rows)}</ul></div>
                        ${boardColumnFooter("board-plan", page)}
                    </section>
                    <aside id="wpPlanInspector" aria-label="计划详情" class="board-record-inspector wp-record-inspector">${this.renderPlanInspector(selected)}</aside>
                </div></section>`;
            const list = document.querySelector('.wp-list');
            FileViews.layout(list,"board-plan",".wp-plan-rows");
            FileViews.bindPager(list, "board-plan", () => this.searchPlanList(this.planSearch || ''));
            list.querySelector('.wp-record-scroll').scrollTop = scroll;
            if (previous === this._selectedPlanId) list.querySelector('#wpPlanInspector').scrollTop = inspectorScroll;
        },

        async deletePlan(id) {
            customConfirm("删除计划", `确定删除「${this.data.plans.find(p => String(p.id) === String(id))?.fileName || '这条执行计划'}」吗？`, async () => {
                try {
                    const previous = this.data.plans;
                    const pending = previous.filter(p => String(p.id) !== String(id));
                    this.data.plans = pending;
                    if (await this.save() === false) {
                        if (this.data.plans === pending) this.data.plans = previous;
                        this.reRenderCurrentView();
                        return;
                    }
                    const modal = document.getElementById('appModal');
                    if (modal.open && modal.querySelector('.wp-detail')) modal.close();
                    if (this.currentViewType === 'planDashboard') this.renderPlanDashboardPage();
                    else this.renderPlanView();
                    showToast("计划已删除");
                } catch(e) { console.error(e); }
            });
        },

        reRenderCurrentView() {
            if (this.currentViewType === 'dept') this.renderDeptView();
            else if (this.currentViewType === 'overview') this.renderOverview();
            else if (this.currentViewType === 'plan') this.renderPlanView();
            else if (this.currentViewType === 'orgchart') this.renderOrgChartView();
        },
        
        async navigateToProcess(moduleId, processId) {
            const module = this.data.arch.find(item => String(item.id) === String(moduleId));
            if (!module) return;
            const previous = this.currentViewType === 'dept' && this.currentDept === module.dept ? this.captureStructureState() : null;
            const hasProcess = processId != null && processId !== 'null';
            const recordKey = JSON.stringify([String(module.id),hasProcess ? String(processId) : null]);
            await this.selectDept(module.dept, { ...previous, recordKey, fileScope:recordKey, selected:module.id, pane:'detail', deptSection:'directory' });
            if (this.currentViewType !== 'dept' || this.currentDept !== module.dept) return;
            const target = document.getElementById(hasProcess ? `process-${processId}` : `module-${moduleId}`);
            if (target) {
                target.scrollIntoView({block:'nearest'});
                target.focus({preventScroll:true});
            }
        },

        showMindMap() {
            const modal = document.getElementById('mindMapModal');
            if (modal.open) return;
            const modules = (this.data.arch || []).filter(module => module.dept === this.currentDept);
            document.getElementById('mindMapTools').innerHTML = this.contextActions('架构图工具', `
                <output id="mindMapScaleLabel" aria-label="缩放比例"></output>
                <button type="button" data-keep-open onclick="app._departmentMap.zoom(0.2)">放大</button>
                <button type="button" data-keep-open onclick="app._departmentMap.zoom(-0.2)">缩小</button>
                <button type="button" data-keep-open onclick="app._departmentMap.reset()">还原大小</button>
                <button type="button" onclick="app._departmentMap.zoom(0)">适配全图</button>`, 'structure-modal-tools');
            this._departmentMap?.dispose();
            modal.showModal();
            this._departmentMap = window.createDepartmentMap(document.getElementById('mindMapWrapper'), this.currentDept,
                modules, node => {
                    modal.close();
                    this.navigateToProcess(node.mid, node.pid);
                }, document.getElementById('mindMapScaleLabel'));
            modal.onclose = () => {
                if (modal.open) return;
                this._departmentMap?.dispose();
                this._departmentMap = null;
            };
        },

        openPdfManager(moduleId, pId) { return this.openDccManager(moduleId, pId); },

        getDccNode(target = this.currentPdfTarget) {
            if (!target) return null;
            const { moduleId, pId } = target;
            const isModule = !pId || pId === 'null';
            const m = this.data.arch.find(a => String(a.id) === String(moduleId));
            return isModule ? m : (Array.isArray(m?.subs) ? m.subs.find(s => String(s.id) === String(pId)) : null);
        },

        getDccTargetMeta(target = this.currentPdfTarget) {
            const { moduleId, pId } = target || {};
            const isModule = !pId || pId === 'null';
            const m = this.data.arch.find(a => String(a.id) === String(moduleId));
            const s = isModule ? null : (Array.isArray(m?.subs) ? m.subs.find(item => String(item.id) === String(pId)) : null);
            return {
                dept: m?.dept || this.currentDept || '',
                moduleId: moduleId || '',
                processId: isModule ? '' : (pId || ''),
                moduleName: m?.l1 || '',
                processName: s?.l2 || '',
                isModule,
            };
        },

        normalizeDccFile(file, fallbackRole = 'pdf', fallbackId = 'legacy-main') {
            if (!file) return null;
            return {
                id: file.id || file.fileId || fallbackId,
                fileId: file.fileId || '',
                name: file.name || '未命名文件',
                docNo: file.docNo || file.fileNo || '',
                fileNo: file.fileNo || file.docNo || '',
                kind: file.kind || fallbackRole,
                role: file.role || fallbackRole,
                size: Number(file.size || 0),
                date: file.date || file.uploadedAt || '',
                version: file.version || '',
                status: file.currentStatus || file.lifecycleStatus || file.status || '',
                data: file.data || '',
                uploadedBy: file.uploadedBy || '',
            };
        },

        normalizeDccTitleKey(value) {
            return String(value || '')
                .trim()
                .toLowerCase()
                .replace(/\.[a-z0-9]+$/i, '')
                .replace(/[-_ ]?0[0-9]版$/i, '')
                .replace(/[-_ ]?v?\d+(?:\.\d+)*$/i, '')
                .replace(/[＿_]/g, '-')
                .replace(/[－–—]/g, '-')
                .replace(/\s+/g, '');
        },

        getDccFileIdentity(file) {
            if (!file) return '';
            if (file.fileId) return `file:${file.fileId}`;
            if (file.data) return file.data;
            if (file.id) return `id:${file.id}`;
            return `name:${this.normalizeDccTitleKey(file.name || '')}:${file.date || ''}:${file.role || file.kind || ''}`;
        },

        uniqueDccFiles(files) {
            const seen = new Set();
            const result = [];
            (Array.isArray(files) ? files : []).forEach((file) => {
                const key = this.getDccFileIdentity(file);
                if (!key || seen.has(key)) return;
                seen.add(key);
                result.push(file);
            });
            return result;
        },

        uniqueDccPackages(packages) {
            const map = new Map();
            (Array.isArray(packages) ? packages : []).forEach((pkg) => {
                const key = pkg?.id;
                if (!key) return;
                const existing = map.get(key);
                if (!existing) {
                    map.set(key, pkg);
                    return;
                }
                const preferIncoming = existing.legacy && !pkg.legacy;
                const target = preferIncoming ? pkg : existing;
                const previous = preferIncoming ? existing : pkg;
                target.mainFiles = this.uniqueDccFiles([
                    ...(target.mainFiles || []),
                    ...(previous.mainFiles || []),
                ]);
                target.attachments = this.uniqueDccFiles([
                    ...(target.attachments || []),
                    ...(previous.attachments || []),
                ]);
                target.versionHistory = this.uniqueDccFiles([
                    ...(target.versionHistory || []),
                    ...(previous.versionHistory || []),
                ]);
                target.legacy = !!target.legacy && !!previous.legacy;
                map.set(key, target);
            });
            return [...map.values()];
        },

        normalizeDccPackage(item, index = 0) {
            const source = item && typeof item === 'object' ? item : {};
            const id = source.id || 'legacy-package-' + index;
            const files = (group,role) => this.uniqueDccFiles(this.getDccPackageFiles(source,group).map((file,offset) =>
                this.normalizeDccFile(file,file.role || file.kind || role,id + '-' + group + '-' + offset)));
            const mainFiles = files('mainFiles','pdf'), attachments = files('attachments','form'), versionHistory = files('versionHistory','pdf');
            if (!mainFiles.length && (source.fileId || source.data || source.name)) {
                mainFiles.push(this.normalizeDccFile(source, source.role || source.kind || 'pdf',id+'-main'));
            }
            return {
                id,
                title: source.title || source.name || mainFiles[0]?.name || 'DCC 文件库',
                docNo: source.docNo || mainFiles[0]?.docNo || mainFiles[0]?.fileNo || '',
                version: source.version || '',
                status: source.status || '',
                currentStatus: source.currentStatus || source.lifecycleStatus || '',
                lifecycleStatus: source.lifecycleStatus || source.currentStatus || '',
                effectiveDate: source.effectiveDate || source.createdAt || source.date || '',
                reviewDate: source.reviewDate || '',
                owner: source.owner || '',
                uploadDate: source.uploadDate || source.uploadedAt || mainFiles[0]?.date || source.createdAt || source.date || '',
                createdAt: source.createdAt || source.date || '',
                migratedFromLegacyPdf: !!source.migratedFromLegacyPdf,
                legacy: !!source.legacy,
                versionHistory,
                mainFiles,
                attachments,
            };
        },

        getDccPackageFiles(pkg, field) {
            return Array.isArray(pkg?.[field]) ? pkg[field].filter(Boolean) : [];
        },

        dccRoleLabel(role) {
            return ({ pdf: '当前版本', form: 'Excel 表单', word: 'Word 文件', image: '图片', flowchart: '流程图' })[role] || '附件';
        },

        getDccReadCount(file) {
            const records = Array.isArray(this._dccReadRecords) ? this._dccReadRecords : [];
            const key = file?.fileId || file?.id || '';
            if (!key) return 0;
            return records.filter(item => String(item.fileId || '') === String(key)).length;
        },

        getDccReviewHint(pkg) {
            if (!pkg.reviewDate) return '未设置复审日';
            const today = getLocalDate(formatLocalDate(new Date()));
            const review = getLocalDate(pkg.reviewDate);
            const days = Math.ceil((review - today) / 86400000);
            if (days < 0) return `已超期 ${Math.abs(days)} 天`;
            return `${days} 天后复审`;
        },

        ensureDccFiles(node) {
            if (!node) return [];
            if (!Array.isArray(node.dccFiles)) node.dccFiles = [];
            return node.dccFiles;
        },

        createLegacyDccPackage(node) {
            if (!node || !node.pdf || (!node.pdf.fileId && !node.pdf.data)) return null;
            const dccFiles = this.ensureDccFiles(node);
            const legacyAlreadyExists = dccFiles.find(pkg =>
                Array.isArray(pkg.mainFiles) && pkg.mainFiles.some(file =>
                    (node.pdf.fileId && file.fileId === node.pdf.fileId) ||
                    (!node.pdf.fileId && node.pdf.data && file.data === node.pdf.data)
                )
            );
            if (legacyAlreadyExists) return legacyAlreadyExists;

            const pkg = {
                id: `dcc-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                title: node.pdf.name || '历史 PDF 文件',
                createdAt: node.pdf.date || formatLocalDate(new Date()),
                version: 'V1.0',
                status: '已发布',
                effectiveDate: node.pdf.date || '',
                reviewDate: '',
                migratedFromLegacyPdf: true,
                versionHistory: [],
                mainFiles: [this.normalizeDccFile({ ...node.pdf, id: node.pdf.fileId || `legacy-main-${Date.now()}`, role: 'pdf', kind: 'pdf' }, 'pdf')],
                attachments: [],
            };
            dccFiles.push(pkg);
            return pkg;
        },

        getWritableDccPackage(node, pkgId) {
            if (!node) return null;
            if (pkgId === 'legacy-pdf') return this.createLegacyDccPackage(node);
            const packages = this.ensureDccFiles(node);
            const index = packages.findIndex((item,i) => String(item.id || 'legacy-package-'+i) === String(pkgId));
            const pkg = packages[index];
            if (!pkg) return null;
            // On edit, give historical records the same identities used by the read-only browser.
            const display = this.normalizeDccPackage(pkg,index);
            pkg.id ||= display.id;
            for (const field of ['mainFiles','attachments','versionHistory']) {
                if (!Array.isArray(pkg[field]) || !pkg[field].length) pkg[field] = display[field];
                pkg[field].forEach((file,i) => {
                    if (file && !file.id) file.id = file.fileId || pkg.id+'-'+field+'-'+i;
                });
            }
            return pkg;
        },

        matchesLegacyDccFile(legacy,file) {
            if (!legacy || !file) return false;
            if (legacy.fileId) return file.fileId === legacy.fileId;
            if (legacy.data) return file.data === legacy.data;
            return !!legacy.name && String(file.name || '').trim().toLowerCase() === String(legacy.name).trim().toLowerCase();
        },

        getDccFilePackages(node) {
            if (!node) return [];
            const packages = this.uniqueDccPackages((Array.isArray(node.dccFiles) ? node.dccFiles : [])
                .map((item,index) => this.normalizeDccPackage(item,index))
                .filter(pkg => this.getDccPackageFiles(pkg, 'mainFiles').length || this.getDccPackageFiles(pkg, 'attachments').length));

            const legacy = node.pdf;
            if (!legacy || !(legacy.fileId || legacy.data || legacy.name)) return packages;
            const duplicate = packages.some(pkg => pkg.mainFiles.some(file=>this.matchesLegacyDccFile(legacy,file)));
            if (!duplicate) {
                packages.unshift({
                    id: 'legacy-pdf',
                    title: node.pdf.name || '历史 PDF 文件',
                    docNo: legacy.docNo || legacy.fileNo || '',
                    version: legacy.version || '',
                    status: legacy.status || '',
                    effectiveDate: node.pdf.date || '',
                    reviewDate: '',
                    createdAt: node.pdf.date || '',
                    legacy: true,
                    versionHistory: [],
                    mainFiles: [this.normalizeDccFile({ ...node.pdf, role: 'pdf', kind: 'pdf' }, 'pdf')],
                    attachments: [],
                });
            }
            return packages;
        },

        countDccFiles(node) {
            return this.countDccFileParts(node).total;
        },

        countDccFileParts(node) {
            const counts = { main: 0, attachments: 0, total: 0 };
            this.getDccFilePackages(node).forEach(pkg => {
                counts.main += this.getDccPackageFiles(pkg, 'mainFiles').length;
                counts.attachments += this.getDccPackageFiles(pkg, 'attachments').length;
            });
            counts.total = counts.main + counts.attachments;
            return counts;
        },

        async openDccManager(moduleId, pId) {
            try {
                FileViews.reset('board-package');
                FileViews.resetPage('board-package');
                this._expandedDccHistories = new Set();
                this.currentPdfTarget = { moduleId, pId };
                this._dccReadRecords = [];
                this.renderDccManager();
                const manager = document.getElementById('pdfManagerModal');
                const folder = document.getElementById('pdfFolderModal');
                const returnToFolder = folder.open;
                const browser = document.getElementById('fileBrowser');
                const returnControl = browser?.querySelector('.ev-origin button');
                const close = manager.querySelector('.modal-header button');
                if (returnToFolder || this.currentViewType === 'files') {
                    if (returnToFolder) folder.close();
                    close.textContent = '返回文件详情';
                    manager.addEventListener('close', () => {
                        close.textContent = '关闭';
                        if (returnToFolder) folder.showModal();
                        returnControl?.focus({preventScroll:true});
                    }, {once:true});
                }
                manager.showModal();
                await this.refreshDccReads(false);
            } catch(e) { console.error(e); }
        },

        dccToolsMenu(label, controls, className = '') {
            return `<details name="board-shell-menu" class="ev-menu ${className}"><summary class="board-gear" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#bi-settings"/></svg></summary><div class="ev-menu-body" onclick="if(event.target.closest('button')) app.closeDccTools(this.parentElement)">${controls}</div></details>`;
        },

        closeDccTools(menu) {
            menu.open = false;
            const trigger = menu.querySelector('summary');
            const child = document.querySelector('#appModal[open],#confirmModal[open]');
            if (child) {
                child.addEventListener('close',()=>{if(trigger.isConnected) trigger.focus({preventScroll:true});},{once:true});
            } else trigger.focus({preventScroll:true});
        },

        renderDccReads() {
            const panel = document.getElementById('evReadResults');
            if (!panel) return;
            const records = this._dccReadRecords || [];
            const reads = records.slice(0,20).map(item => `<tr>
                <td>${escapeHTML(item.at || '—')}</td><td>${escapeHTML(item.displayName || item.username || '—')}</td>
                <td>${escapeHTML(item.department || '—')}</td><td>${escapeHTML(item.fileName ? displayFileName(item.fileName) : '—')}</td></tr>`).join('');
            panel.innerHTML = reads ? `<div class="ev-scroll"><table class="ev-table"><thead><tr><th>查阅时间</th><th>查阅人</th><th>部门</th><th>文件</th></tr></thead><tbody>${reads}</tbody></table></div>` : '<p class="ev-empty">暂无记录</p>';
            for (const count of document.querySelectorAll('#pdfManagerContent [data-read-file]')) {
                count.textContent = '查阅 '+this.getDccReadCount({id:count.dataset.readFile})+' 次';
            }
        },

        toggleDccHistory(id) {
            if (this._expandedDccHistories.has(id)) this._expandedDccHistories.delete(id);
            else this._expandedDccHistories.add(id);
            this.renderDccManager();
            const content = document.getElementById('pdfManagerContent');
            const summary = content.querySelector(`[data-history-toggle="${CSS.escape(id)}"]`);
            (summary || content.querySelector('summary'))?.focus({preventScroll:true});
        },

        renderDccManager() {
            const node = this.getDccNode();
            const meta = this.getDccTargetMeta();
            const canEdit = !window.__specialBoardReadOnly && this.isSpecialAdmin();
            const packages = this.getDccFilePackages(node);
            const ownerNode = meta.processName || meta.moduleName;
            const title = document.getElementById('pdfManagerTitle');
            title.textContent = ownerNode ? ownerNode + ' · 文件包' : '节点文件包';
            title.title = title.textContent;
            const context = [meta.dept, meta.processName && meta.moduleName].filter(Boolean).join(' / ');

            const fileRow = (file, pkg, label, mergedTitle = false, combinedDate = false) => `
                <div class="ev-file-row">
                    ${this.dccLedgerFileIcon(file.name)}${FileViews.glyph}
                    <div class="ev-file-info"><strong${mergedTitle ? ' class="ev-merged-name"' : ''}>${escapeHTML(displayFileName(file.name))}</strong>
                        <small class="ev-file-context">${label ? `<span>${escapeHTML(label)}</span>` : ''}<span data-read-file="${escapeHTML(file.fileId || file.id || '')}">查阅 ${this.getDccReadCount(file)} 次</span>${file.date && !combinedDate ? `<time>上传 ${escapeHTML(file.date)}</time>` : ''}</small></div>
                    <div class="ev-actions">
                        ${file.fileId || file.data ? `<button class="ev-link ev-read-file" onclick="app.viewDccFile('${escapeJSStr(pkg.id)}','${escapeJSStr(file.id)}')">查阅</button>` : '<small>暂无原文件</small>'}
                    </div>
                </div>`;
            const groups = packages.map(pkg => ({
                pkg, mainFiles:this.getDccPackageFiles(pkg,'mainFiles'),
                history:this.getDccPackageFiles(pkg,'versionHistory'),
                attachments:this.getDccPackageFiles(pkg,'attachments'),
                expanded:this._expandedDccHistories?.has(String(pkg.id))
            }));
            const total = groups.reduce((n,g) => n + g.mainFiles.length + g.attachments.length +
                (g.expanded ? g.history.length : 0), 0);
            const page = FileViews.pageWindow('board-package', total, JSON.stringify(this.currentPdfTarget));
            let offset = 0;
            const slice = files => {
                const start = offset;
                offset += files.length;
                return files.slice(Math.max(0, page.start-start), Math.max(0, page.end-start));
            };
            const cards = groups.map(({pkg,mainFiles,history,attachments,expanded}) => {
                const mainPage = slice(mainFiles);
                const historyAnchor = Math.min(offset, total - 1);
                const historyPage = expanded ? slice(history) : [];
                const attachmentPage = slice(attachments);
                const historyToggle = history.length && (historyPage.length ||
                    (!expanded && (!total || (historyAnchor >= page.start && historyAnchor < page.end))));
                const emptyGroup = !mainFiles.length && !history.length && !attachments.length;
                if (!mainPage.length && !attachmentPage.length && !historyToggle &&
                    !(emptyGroup && (!total || (historyAnchor >= page.start && historyAnchor < page.end)))) return '';
                const current = mainFiles[0];
                const primaryName = String(current?.name || '').trim();
                const mergedTitle = !!primaryName && displayFileName(primaryName) === displayFileName(pkg.title);
                const combinedDate = mergedTitle && current.date === pkg.effectiveDate && current.date === pkg.uploadDate;
                const review = this.getDccReviewHint(pkg);
                const id = escapeJSStr(pkg.id);
                const packageMenu = canEdit ? this.dccToolsMenu('管理文件包',`
                    <button type="button" onclick="app.editDccPackageMeta('${id}')">编辑元数据</button>
                    <button type="button" onclick="app.openDccUpload('replacePdf','${id}')">升版 / 替换</button>
                    <label class="ev-add-attachment"><select aria-label="添加附件" onchange="if(this.value){this.closest('details').open=false;app.openDccUpload(this.value,'${id}');this.selectedIndex=0;}"><option value="">添加附件</option>${Object.entries({form:'Excel',word:'Word',image:'图片',flowchart:'流程图'}).map(([role,label])=>`<option value="${role}">${label}</option>`).join('')}</select></label>
                    ${!pkg.legacy ? `<details class="ev-remove-files"><summary>移除文件</summary>${[...this.getDccPackageFiles(pkg,'mainFiles'),...history,...attachments].map(file=>`<button type="button" class="ev-danger" onclick="app.deleteDccFile('${id}','${escapeJSStr(file.id)}')">${escapeHTML(displayFileName(file.name))}</button>`).join('')}</details>
                    <button type="button" class="ev-danger" onclick="app.deleteDccPackage('${id}')">删除文件包</button>` : ''}`) : '';
                return `<article class="ev-package">
                    <header class="ev-section-head">
                        <div class="ev-package-heading"><h4>${escapeHTML(displayFileName(mergedTitle ? primaryName : pkg.title))}</h4>
                            ${pkg.docNo ? `<span class="ev-code">${escapeHTML(pkg.docNo)}</span>` : ''}
                            <span class="ev-version">${escapeHTML(pkg.version || '未标版本')}</span>
                            <span class="ev-status">${escapeHTML(pkg.status)}</span>
                        </div>${packageMenu}</header>
                    <div class="ev-package-meta">
                        <span class="ev-package-date">${pkg.effectiveDate ? `${combinedDate ? '生效及上传' : '生效'} ${escapeHTML(pkg.effectiveDate)}` : '未设置生效日'}</span>
                        <span>${escapeHTML(review)}</span>
                    </div>
                    <div class="ev-package-body" ${boardGridAttrs("board-package")}>${mainPage.map(file => fileRow(file,pkg,file === current && mergedTitle ? '' : '主文件',file === current && mergedTitle,file === current && combinedDate)).join('') || (!mainFiles.length ? '<p class="ev-empty">暂无主文件</p>' : '')}
                        ${historyToggle ? `<details class="ev-disclosure" ${expanded ? 'open' : ''} ${boardGridAttrs("board-package")}><summary data-history-toggle="${escapeHTML(pkg.id)}" onclick="event.preventDefault();app.toggleDccHistory(this.dataset.historyToggle)">历史版本（${history.length}）</summary>${historyPage.map(file => fileRow(file, pkg, '')).join('')}</details>` : ''}
                        ${attachmentPage.length || !attachments.length ? `<div class="ev-section-head ev-attachments-head">${attachments.length ? `<h5>附件（${attachments.length}）</h5>` : '<span>暂无附件</span>'}</div>` : ''}
                        ${attachmentPage.map(file => fileRow(file, pkg, this.dccRoleLabel(file.role))).join('')}
                    </div>
                    </article>`;
            }).join('');
            const counts = this.countDccFileParts(node);
            document.getElementById('pdfManagerContent').innerHTML = `
                <div class="ev-tools"><div class="ev-node-context">
                        ${context ? `<span id="pdfManagerSubTitle" tabindex="0" title="${escapeHTML(context)}">${escapeHTML(context)}</span>` : ''}
                        <span class="ev-part-count">${counts.main} 份主文件${counts.attachments ? ` · ${counts.attachments} 个附件` : ''}</span></div>
                    ${FileViews.control("board-package","节点文件视图")}${this.dccToolsMenu('节点文件工具',`<button type="button" onclick="app.exportDccLedger()">导出台账</button>
                        ${canEdit ? `<button type="button" onclick="app.openDccUpload('pdf')">新增 PDF 文件</button>` : ''}`)}</div>
                <div class="ev-node-layout"><section class="ev-packages" aria-label="文件包">${cards || '<p class="ev-empty">此节点暂无文件包</p>'}${boardColumnFooter("board-package", page)}</section>
                <section class="ev-reads"><div class="ev-section-head"><h4>查阅记录</h4>
                    ${this.dccToolsMenu('查阅记录工具','<button type="button" aria-label="刷新记录" onclick="app.refreshDccReads()">刷新</button><button type="button" onclick="app.exportDccReads()">导出 CSV</button>')}</div>
                    <div id="evReadResults"></div></section></div>`;
            const content = document.getElementById('pdfManagerContent');
            FileViews.layout(content, 'board-package', '.ev-packages');
            FileViews.bindPager(content, 'board-package', () => {
                this.renderDccManager();
                content.scrollTop = 0;
            });
            this.renderDccReads();
        },

        async editDccPackageMeta(pkgId) {
            try {
                if (window.__specialBoardReadOnly || !(window.__specialSessionUser?.role === 'admin' || window.__currentUser?.role === 'admin')) {
                    return showToast('文件专项仅管理员可操作，部门账号只读查看', 'error');
                }
                const node = this.getDccNode();
                const pkg = this.getWritableDccPackage(node, pkgId);
                if (!pkg) return showToast('未找到 DCC 文件库', 'error');
                const modal = document.getElementById('appModal');
                modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal');
                modal.style.height = 'fit-content';
                document.getElementById('modalFooter').innerHTML = `<button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button><button class="btn btn-primary" id="modalSubmitBtn" aria-label="保存元数据">保存</button>`;
                const statusOptions = ['草稿', '审核中', '已批准', '已发布', '作废'];
                const currentStatusOptions = ['在用', '作废', '呆滞'];
                document.getElementById('modalTitle').textContent = '编辑文件资料';
                document.getElementById('modalFormContainer').innerHTML = `<div class="ev-metadata">
                    <fieldset><legend>标识与负责人</legend><div class="form-group"><label class="form-label" for="dccMetaDocNo">文件编号</label><input class="form-input" id="dccMetaDocNo" value="${escapeHTML(pkg.docNo || '')}"></div>
                    <div class="form-group"><label class="form-label" for="dccMetaOwner">文件负责人</label><input class="form-input" id="dccMetaOwner" value="${escapeHTML(pkg.owner || '')}"></div>
                    <div class="form-group"><label class="form-label" for="dccMetaVersion">版本号</label><input class="form-input" id="dccMetaVersion" value="${escapeHTML(pkg.version || '未标版本')}"></div>
                    </fieldset><fieldset><legend>文件状态</legend><div class="form-group"><label class="form-label" for="dccMetaStatus">发布状态</label><select class="form-select" id="dccMetaStatus">${statusOptions.map(status => `<option value="${escapeHTML(status)}" ${status === (pkg.status || '已发布') ? 'selected' : ''}>${status === '已发布' ? '已批准（已发文）' : escapeHTML(status)}</option>`).join('')}</select></div>
                    <div class="form-group"><label class="form-label" for="dccMetaCurrentStatus">使用状态</label><select class="form-select" id="dccMetaCurrentStatus">${currentStatusOptions.map(status => `<option value="${escapeHTML(status)}" ${status === (pkg.currentStatus || pkg.lifecycleStatus || '在用') ? 'selected' : ''}>${escapeHTML(status)}</option>`).join('')}</select></div>
                    </fieldset><fieldset class="ev-meta-dates"><legend>日期</legend><div class="form-group"><label class="form-label" for="dccMetaEffective">生效日期</label><input class="form-input" type="date" id="dccMetaEffective" value="${escapeHTML(pkg.effectiveDate || '')}"></div>
                    <div class="form-group"><label class="form-label" for="dccMetaUpload">上传日期</label><input class="form-input" type="date" id="dccMetaUpload" value="${escapeHTML(pkg.uploadDate || pkg.uploadedAt || this.getDccPackageFiles(pkg, 'mainFiles')[0]?.date || pkg.createdAt || '')}"></div>
                    <div class="form-group"><label class="form-label" for="dccMetaReview">复审日期</label><input class="form-input" type="date" id="dccMetaReview" value="${escapeHTML(pkg.reviewDate || '')}"></div>
                </fieldset></div>`;
                const submit = document.getElementById('modalSubmitBtn');
                submit.onclick = async () => {
                    try {
                        pkg.docNo = document.getElementById('dccMetaDocNo').value.trim();
                        pkg.owner = document.getElementById('dccMetaOwner').value.trim();
                        pkg.version = document.getElementById('dccMetaVersion').value.trim() || 'V1.0';
                        pkg.status = document.getElementById('dccMetaStatus').value || '已发布';
                        pkg.currentStatus = document.getElementById('dccMetaCurrentStatus').value || '在用';
                        pkg.lifecycleStatus = pkg.currentStatus;
                        pkg.effectiveDate = document.getElementById('dccMetaEffective').value.trim();
                        pkg.uploadDate = document.getElementById('dccMetaUpload').value.trim();
                        pkg.reviewDate = document.getElementById('dccMetaReview').value.trim();
                        pkg.updatedAt = new Date().toISOString();
                        await this.save();
                        modal.close();
                        showToast('DCC 元数据已保存');
                        this.renderDccManager();
                        this.reRenderCurrentView();
                    } catch (err) {
                        showToast(err.message || '元数据保存失败', 'error');
                    }
                };
                modal.showModal();
            } catch (e) {
                showToast('元数据保存失败', 'error');
            }
        },

        exportDccLedger() {
            try {
                const node = this.getDccNode();
                const meta = this.getDccTargetMeta();
                const rows = [['部门', '模块', '流程', 'PDF文件', '版本', '状态', '生效日', '复审日', '附件数', '查阅次数', '附件清单']];
                this.getDccFilePackages(node).forEach(pkg => {
                    const attachments = this.getDccPackageFiles(pkg, 'attachments');
                    const primary = this.getDccPackageFiles(pkg, 'mainFiles')[0] || {};
                    rows.push([
                        meta.dept,
                        meta.moduleName,
                        meta.processName,
                        primary.name || pkg.title,
                        pkg.version || '',
                        pkg.status || '',
                        pkg.effectiveDate || '',
                        pkg.reviewDate || '',
                        String(attachments.length),
                        String(primary ? this.getDccReadCount(primary) : 0),
                        attachments.map(file => `${this.dccRoleLabel(file.role)}:${file.name}`).join('；'),
                    ]);
                });
                const csv = '\ufeff' + rows.map(row => row.map(cell => `"${String(cell || '').replace(/"/g, '""')}"`).join(',')).join('\n');
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `DCC台账-${meta.processName || meta.moduleName || '当前节点'}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                showToast('DCC 台账已导出');
            } catch (e) {
                showToast('台账导出失败', 'error');
            }
        },

        openDccUpload(kind, dccId = '') {
            if (window.__specialBoardReadOnly || !(window.__specialSessionUser?.role === 'admin' || window.__currentUser?.role === 'admin')) {
                showToast('文件专项仅管理员可操作，部门账号只读查看', 'error');
                return;
            }
            this._dccUploadContext = { kind, dccId };
            const input = document.getElementById('dccFileInput');
            input.accept =
                (kind === 'pdf' || kind === 'replacePdf') ? '.pdf' :
                kind === 'form' ? '.xlsx,.xls,.csv' :
                kind === 'word' ? '.doc,.docx' :
                kind === 'image' ? '.png,.jpg,.jpeg,.svg' :
                '.pdf,.png,.jpg,.jpeg,.svg,.drawio,.vsdx';
            input.click();
        },

        async handlePdfUpload(input) {
            this._dccUploadContext = { kind: 'pdf', dccId: '' };
            return this.handleDccUpload(input);
        },

        async handleDccUpload(input) {
            const file = input.files[0];
            if (!file) return;
            const ctx = this._dccUploadContext || { kind: 'pdf', dccId: '' };
            const kind = ctx.kind || 'pdf';
            const uploadKind = kind === 'replacePdf' ? 'pdf' : kind;
            try {
                if (window.__specialBoardReadOnly || !(window.__specialSessionUser?.role === 'admin' || window.__currentUser?.role === 'admin')) {
                    throw new Error('文件专项仅管理员可操作，部门账号只读查看');
                }
                showToast("DCC 文件上传中...");
                const res = await fetch('/api/dcc/upload', {
                    method: 'POST',
                    credentials: 'include',
                    headers: {
                        'Content-Type': 'application/octet-stream',
                        'X-File-Name': encodeURIComponent(file.name),
                        'X-Dcc-Kind': uploadKind,
                    },
                    body: file,
                });
                const result = await res.json();
                if (!result.ok) throw new Error(result.error || '服务器拒绝上传');

                const { moduleId, pId } = this.currentPdfTarget;
                const isModule = !pId || pId === 'null';
                const node = this.getDccNode();
                if (!node) return;

                const uploaded = this.normalizeDccFile({
                    id: result.fileId,
                    fileId: result.fileId,
                    name: result.name,
                    kind: uploadKind,
                    role: uploadKind,
                    size: result.size,
                    date: formatLocalDate(new Date()),
                    uploadedBy: result.uploadedBy,
                }, uploadKind);

                const dccFiles = this.ensureDccFiles(node);
                let savedPackage = null;
                let boundRole = uploadKind;
                if (kind === 'pdf') {
                    const pkg = {
                        id: `dcc-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                        title: result.name,
                        createdAt: formatLocalDate(new Date()),
                        uploadDate: formatLocalDate(new Date()),
                        version: 'V1.0',
                        status: '已发布',
                        currentStatus: '在用',
                        lifecycleStatus: '在用',
                        effectiveDate: formatLocalDate(new Date()),
                        reviewDate: '',
                        mainFiles: [uploaded],
                        attachments: [],
                    };
                    dccFiles.push(pkg);
                    savedPackage = pkg;
                    boundRole = 'main';
                    if (!node.pdf) {
                        node.pdf = { name: result.name, fileId: result.fileId, date: formatLocalDate(new Date()) };
                    }
                    if (!isModule && node.status !== '已发布') node.status = '已发布';
                } else if (kind === 'replacePdf') {
                    const pkg = this.getWritableDccPackage(node, ctx.dccId);
                    if (!pkg) throw new Error('未找到要替换的 DCC 文件库');
                    if (!Array.isArray(pkg.versionHistory)) pkg.versionHistory = [];
                    if (Array.isArray(pkg.mainFiles) && pkg.mainFiles[0]) {
                        pkg.versionHistory.unshift({ ...pkg.mainFiles[0], archivedAt: new Date().toISOString() });
                    }
                    pkg.mainFiles = [uploaded];
                    pkg.title = result.name;
                    pkg.version = prompt('请输入替换后的版本号', pkg.version || 'V1.0') || pkg.version || 'V1.0';
                    pkg.status = '已发布';
                    pkg.currentStatus = '在用';
                    pkg.lifecycleStatus = '在用';
                    pkg.effectiveDate = formatLocalDate(new Date());
                    pkg.uploadDate = formatLocalDate(new Date());
                    savedPackage = pkg;
                    boundRole = 'main';
                } else {
                    const pkg = this.getWritableDccPackage(node, ctx.dccId);
                    if (!pkg) throw new Error('未找到要挂载的 DCC 文件库');
                    if (!Array.isArray(pkg.attachments)) pkg.attachments = [];
                    pkg.attachments.push(uploaded);
                    savedPackage = pkg;
                    boundRole = uploadKind;
                }

                const saveResult = await this.save({ manual: true });
                if (saveResult === false) throw new Error('DCC 文件已上传，但业务数据保存失败，请刷新后确认');
                await this.bindDccFiles([uploaded], savedPackage, boundRole);
                showToast("DCC 文件已保存");
                this.renderDccManager();
                this.reRenderCurrentView();
            } catch (err) {
                showToast("上传失败: " + (err.message || '请检查网络'), "error");
            } finally {
                input.value = '';
                this._dccUploadContext = null;
            }
        },

        async bindDccFiles(files, pkg, role) {
            const fileIds = (Array.isArray(files) ? files : [])
                .map(file => file?.fileId || file?.id)
                .filter(Boolean);
            if (!fileIds.length) return;
            try {
                const meta = this.getDccTargetMeta();
                await fetch('/api/attachments/bind', {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        fileIds,
                        context: {
                            source: 'dcc',
                            dept: window.boardOrgNames.storageKey(meta.dept),
                            moduleId: meta.moduleId,
                            processId: meta.processId,
                            dccId: pkg?.id || '',
                            role: role || '',
                        },
                    }),
                });
            } catch (_) {}
        },

        findDccFile(pkgId, fileId, target = this.currentPdfTarget) {
            const node = this.getDccNode(target);
            const pkg = this.getDccFilePackages(node).find(item => String(item.id) === String(pkgId));
            if (!pkg) return { pkg: null, file: null };
            const file = [...this.getDccPackageFiles(pkg, 'mainFiles'), ...this.getDccPackageFiles(pkg, 'attachments'), ...this.getDccPackageFiles(pkg, 'versionHistory')].find(item => String(item.id) === String(fileId));
            return { pkg, file };
        },

        async recordDccRead(file, pkg, action = 'view', target = this.currentPdfTarget) {
            try {
                const meta = this.getDccTargetMeta(target);
                await fetch('/api/dcc/reads', {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        dept: window.boardOrgNames.storageKey(meta.dept),
                        moduleId: meta.moduleId,
                        processId: meta.processId,
                        dccId: pkg?.id || '',
                        fileId: file?.fileId || file?.id || '',
                        fileName: file?.name || '',
                        fileRole: file?.role || file?.kind || '',
                        action,
                    }),
                });
                const manager = document.getElementById('pdfManagerModal');
                if (manager?.open && String(target?.moduleId) === String(this.currentPdfTarget?.moduleId) && String(target?.pId || '') === String(this.currentPdfTarget?.pId || '')) await this.refreshDccReads(false);
            } catch (_) {}
        },

        async viewDccFile(pkgId, fileId, target = this.currentPdfTarget) {
            try {
                const { pkg, file } = this.findDccFile(pkgId, fileId,target);
                if (!file) return;
                if (file.fileId) {
                    window.open('/api/attachments/' + encodeURIComponent(file.fileId), '_blank', 'noopener');
                } else if (file.data) {
                    downloadBlobFile(file.data, file.name);
                } else return;
                this.recordDccRead(file, pkg, 'view',target);
            } catch(e) { console.error(e); showToast("查阅失败", "error"); }
        },

        downloadPdf() {
            const node = this.getDccNode();
            const firstPkg = this.getDccFilePackages(node)[0];
            const firstFile = firstPkg && this.getDccPackageFiles(firstPkg, 'mainFiles')[0];
            if (firstPkg && firstFile) return this.viewDccFile(firstPkg.id, firstFile.id);
        },

        deletePdf() {
            if (window.__specialBoardReadOnly || !(window.__specialSessionUser?.role === 'admin' || window.__currentUser?.role === 'admin')) {
                showToast('文件专项仅管理员可操作，部门账号只读查看', 'error');
                return;
            }
            customConfirm("删除历史附件", "确定要删除此节点上的历史 PDF 附件吗？", async () => {
                try {
                    const node = this.getDccNode();
                    if(node) delete node.pdf;
                    await this.save();
                    showToast("PDF 附件已删除");
                    this.renderDccManager();
                    this.reRenderCurrentView();
                } catch(e){ showToast("删除失败", "error"); }
            });
        },

        deleteDccFile(pkgId, fileId) {
            if (window.__specialBoardReadOnly || !(window.__specialSessionUser?.role === 'admin' || window.__currentUser?.role === 'admin')) {
                showToast('文件专项仅管理员可操作，部门账号只读查看', 'error');
                return;
            }
            customConfirm("删除附件", "确定删除这个 DCC 附件吗？", async () => {
                try {
                    const node = this.getDccNode();
                    const dccFiles = this.ensureDccFiles(node);
                    const pkg = this.getWritableDccPackage(node,pkgId);
                    if (!pkg) return;
                    const matchesFile = (file) => String(file?.id || file?.fileId || '') === String(fileId);
                    const removedFiles = [
                        ...(Array.isArray(pkg.mainFiles) ? pkg.mainFiles : []),
                        ...(Array.isArray(pkg.attachments) ? pkg.attachments : []),
                        ...(Array.isArray(pkg.versionHistory) ? pkg.versionHistory : []),
                    ].filter(matchesFile);
                    pkg.mainFiles = (Array.isArray(pkg.mainFiles) ? pkg.mainFiles : []).filter(file => String(file.id || file.fileId) !== String(fileId));
                    pkg.attachments = (Array.isArray(pkg.attachments) ? pkg.attachments : []).filter(file => String(file.id || file.fileId) !== String(fileId));
                    pkg.versionHistory = (Array.isArray(pkg.versionHistory) ? pkg.versionHistory : []).filter(file => String(file.id || file.fileId) !== String(fileId));
                    if (removedFiles.some(file=>this.matchesLegacyDccFile(node.pdf,file))) {
                        delete node.pdf;
                    }
                    if (!pkg.mainFiles.length && !pkg.attachments.length) {
                        node.dccFiles = dccFiles.filter(item => String(item.id) !== String(pkgId));
                    }
                    await this.save();
                    showToast("DCC 附件已删除");
                    this.renderDccManager();
                    this.reRenderCurrentView();
                } catch(e){ showToast("删除失败", "error"); }
            });
        },

        deleteDccPackage(pkgId) {
            if (window.__specialBoardReadOnly || !(window.__specialSessionUser?.role === 'admin' || window.__currentUser?.role === 'admin')) {
                showToast('文件专项仅管理员可操作，部门账号只读查看', 'error');
                return;
            }
            customConfirm("删除文件包", "确定删除整个 DCC 文件库吗？", async () => {
                try {
                    const node = this.getDccNode();
                    node.dccFiles = this.ensureDccFiles(node).filter((item,index) => String(item.id || 'legacy-package-'+index) !== String(pkgId));
                    await this.save();
                    showToast("DCC 文件库已删除");
                    this.renderDccManager();
                    this.reRenderCurrentView();
                } catch(e){ showToast("删除失败", "error"); }
            });
        },

        async refreshDccReads(showMessage = true) {
            try {
                const meta = this.getDccTargetMeta();
                const params = new URLSearchParams({ dept: window.boardOrgNames.storageKey(meta.dept), moduleId: meta.moduleId });
                if (meta.processId) params.set('processId', meta.processId);
                const res = await fetch('/api/dcc/reads?' + params.toString(), { credentials: 'include' });
                const result = await res.json();
                if (!result.ok) throw new Error(result.error || '读取查阅记录失败');
                const current = this.getDccTargetMeta();
                if (current.moduleId !== meta.moduleId || current.processId !== meta.processId) return;
                this._dccReadRecords = result.items || [];
                this.renderDccReads();
                if (showMessage) showToast('查阅记录已刷新');
            } catch (err) {
                if (showMessage) showToast(err.message || '查阅记录读取失败', 'error');
            }
        },

        exportDccReads() {
            const meta = this.getDccTargetMeta();
            const params = new URLSearchParams({ dept: window.boardOrgNames.storageKey(meta.dept), moduleId: meta.moduleId });
            if (meta.processId) params.set('processId', meta.processId);
            window.open('/api/dcc/reads.csv?' + params.toString(), '_blank');
        },

        async migrateBase64Pdfs() {
            if (!(window.__specialSessionUser?.role === 'admin' || window.__currentUser?.role === 'admin')) return 0;
            if (!Array.isArray(this.data.arch)) return 0;
            let migrated = 0;
            const allNodes = [];
            for (const m of this.data.arch) {
                allNodes.push(m);
                if (Array.isArray(m.subs)) m.subs.forEach(s => allNodes.push(s));
            }
            for (const node of allNodes) {
                if (node.pdf && node.pdf.data && !node.pdf.fileId) {
                    try {
                        const b64 = node.pdf.data.includes(',') ? node.pdf.data.split(',')[1] : node.pdf.data;
                        const byteStr = atob(b64);
                        const bytes = new Uint8Array(byteStr.length);
                        for (let i = 0; i < byteStr.length; i++) bytes[i] = byteStr.charCodeAt(i);
                        const res = await fetch('/api/attachments/upload', {
                            method: 'POST', credentials: 'include',
                            headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(node.pdf.name || 'document.pdf') },
                            body: new Blob([bytes], { type: 'application/pdf' }),
                        });
                        const result = await res.json();
                        if (result.ok) {
                            node.pdf = { name: node.pdf.name, fileId: result.fileId, date: node.pdf.date };
                            migrated++;
                        }
                    } catch (_) {}
                }
            }
            if (migrated > 0) {
                try { await this.save(); } catch(_) {}
                console.log('[PDF Migration] Migrated ' + migrated + ' PDFs to server storage');
            }
            return migrated;
        },

        isCompactFileBrowser() {
            const body = this._fileBrowser?.querySelector('#pdfFolderBody');
            return !!body && getComputedStyle(body).getPropertyValue('--ev-compact').trim() === '1';
        },

        setLibraryDepartment(name, departments = [name]) {
            if (this.currentViewType !== 'files') return;
            this._libraryDepartment = name || '';
            this._libraryDepartments = name ? new Set(departments.map(dept => window.boardOrgNames.displayName(dept))) : null;
            const browser = this._fileBrowser;
            const select = browser?.querySelector('#evDepartment');
            if (select) {
                select.querySelector('[data-branch]')?.remove();
                if (name && !Array.from(select.options).some(option => option.value === name)) {
                    const branch = new Option(name, name);
                    branch.dataset.branch = '';
                    select.append(branch);
                }
                select.value = name || '';
            }
            if (browser?.querySelector('.ev-workspace')) {
                browser.querySelector('.ev-workspace').dataset.pane = 'list';
                this.filterDccFolder();
            }
        },

        async openPdfFolder(deptName, initialQuery = '') {
            if (!deptName && !this.isSpecialAdmin()) return;
            window.boardLocation.restorePageTools();
            const browser = this._fileBrowser ||= document.getElementById('fileBrowser');
            const modal = document.getElementById('pdfFolderModal');
            const content = document.getElementById('mainContent');
            const body = browser.querySelector('#pdfFolderBody');
            const request = this._pdfFolderRequest = Symbol();
            const active = () => request === this._pdfFolderRequest && (deptName ? modal.open : this.currentViewType === 'files' && content.contains(browser));
            try {
                browser.dataset.libraryScope = deptName ? 'department' : 'global';
                if (deptName) {
                    if (!modal.open) FileViews.reset('board-library');
                    modal.append(browser);
                    if (!modal.open) modal.showModal();
                } else {
                    if (modal.open) modal.close();
                    window.boardLocation.enter('files');
                    this.currentViewType = 'files';
                    this.currentDept = null;
                    this._libraryDepartment = '';
                    this._libraryDepartments = null;
                    document.querySelectorAll('#specialNav .active:not(#btnGlobalFiles)').forEach(button => button.classList.remove('active'));
                    document.getElementById('viewTitle').textContent = '全局文件库';
                    content.replaceChildren(browser);
                    content.scrollTop = 0;
                    this.renderNav();
                }
                browser.querySelector('#pdfFolderTitle').textContent = deptName ? `${deptName}文件库` : '全局文件库';
                browser.querySelector('#evLedgerCount').textContent = '';
                body.innerHTML = '<div class="board-load-state" role="status"><i aria-hidden="true"></i>正在读取文件台账…</div>';
                const params = new URLSearchParams();
                if (deptName) params.set('dept', window.boardOrgNames.storageKey(deptName));
                const res = await fetch('/api/dcc/files' + (params.toString() ? `?${params.toString()}` : ''), {
                    credentials: 'include',
                    cache: 'no-store',
                });
                let result = {};
                try { result = await res.json(); } catch (_) {}
                if (!active()) return;
                if (!res.ok || result.ok === false) {
                    throw new Error(result.error || '文件库加载失败');
                }

                const packages = Array.isArray(result.packages)
                    ? result.packages
                    : (Array.isArray(result.items) ? result.items.map(item => ({
                        ...item,
                        id: item.dccId || item.fileId || item.name,
                        fileName: item.name,
                        name: item.name,
                        docNo: item.docNo || '',
                        level: item.level || '',
                        dept: item.dept || '',
                        owner: item.uploadedBy || '',
                        effectiveDate: item.date || '',
                        version: item.dccVersion || '',
                        currentStatus: item.dccStatus || '在用',
                        module: item.module || '',
                        process: item.process || '',
                        mountPoint: item.process && item.process !== '-' ? `${item.module} / ${item.process}` : item.module,
                        uploadDate: item.date || '',
                        mainFile: item,
                        attachments: [],
                    })) : []);
                const fileCards = [];
                const seenLegacyItems = new Set();
                packages.forEach(pkg => {
                    const mainFiles = Array.isArray(pkg.mainFiles) && pkg.mainFiles.length
                        ? pkg.mainFiles : [pkg.mainFile].filter(Boolean);
                    if (!mainFiles.length) return;
                    const mainFile = mainFiles[0];
                    const fileName = pkg.fileName || pkg.name || mainFile.name || '';
                    if (!Array.isArray(result.packages)) {
                        const key = JSON.stringify([pkg.dept, pkg.module, pkg.process, pkg.docNo, fileName, mainFile.fileId, pkg.version]);
                        if (seenLegacyItems.has(key)) return;
                        seenLegacyItems.add(key);
                    }
                    fileCards.push({
                        ...pkg,
                        dept: window.boardOrgNames.displayName(pkg.dept),
                        fileName,
                        name: pkg.name || fileName,
                        mainFile,
                        mainFiles: [mainFile],
                        attachments: Array.isArray(pkg.attachments) ? pkg.attachments : [],
                        versionHistory: [
                            ...(Array.isArray(pkg.versionHistory) ? pkg.versionHistory : []),
                            ...mainFiles.slice(1),
                        ],
                    });
                });
                FileViews.resetPage('board-library');
                this._pdfFolderPackages = fileCards;
                this._pdfFolderIndex = -1;
                const departments = [...new Set(fileCards.map(pkg => pkg.dept).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'zh-CN'));
                const department = !deptName && departments.length > 1
                    ? `<select id="evDepartment" aria-label="按归属部门筛选" onchange="app.setLibraryDepartment(this.value);app.updateDirectorySelection('files')"><option value="">全部部门</option>${departments.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('')}</select>` : '';
                const gallery = FileViews.read('board-library') === 'grid';
                const showBrowser = fileCards.length > 0 || !deptName;
                body.innerHTML = showBrowser ? `
                    <div class="ev-workspace" data-pane="list" data-presentation="${gallery ? 'gallery' : 'list'}">
                        <section class="ev-ledger" aria-label="文件列表">
                            <header class="ev-browser-toolbar">
                                <label class="ev-search-wrap"><svg aria-hidden="true"><use href="#ev-search"/></svg><input class="ev-search" type="search" placeholder="搜索文件" title="搜索文件名、文号或附件" aria-label="搜索文件" oninput="app.filterDccFolder()"></label>
                                <div class="ev-browse-options">
                                    ${FileViews.control('board-library','文件显示方式')}
                                    ${department}
                                    ${this.dccToolsMenu('文件显示选项',`<label class="ev-sort"><span>排序</span>
                                        <select aria-label="文件排序" onchange="app.filterDccFolder();app.closeDccTools(this.closest('.ev-menu'))"><option value="original">默认顺序</option><option value="name">按名称</option><option value="date">最近上传</option></select>
                                    </label>`,'ev-display-menu')}
                                </div>
                            </header>
                            <div class="ev-scroll"><div class="ev-record-format"></div>
                            <div id="evLedgerEmpty" class="ev-empty" hidden>${fileCards.length ? '<p>没有匹配的文件</p><button type="button" class="btn btn-outline" onclick="app.clearDccSearch()">清除搜索</button>' : '暂无已挂载的文件'}</div></div>
                            ${boardColumnFooter('board-library')}
                        </section>
                        <section id="evSourcePane" aria-label="文件详情"></section>
                    </div>` : '<p class="ev-empty">暂无已挂载的文件</p>';
                if (showBrowser) {
                    FileViews.bind(body,'board-library',mode => this.switchDccFileView(mode === 'grid' ? 'gallery' : 'list'));
                    for (const button of body.querySelectorAll('[data-file-mode]')) {
                        button.dataset.fileView = button.dataset.fileMode === 'grid' ? 'gallery' : 'list';
                    }
                    body.querySelector('.ev-scroll').addEventListener('click', event => {
                        if (event.target.closest('.ev-table-attachments,.ev-table-download')) return;
                        const row = event.target.closest('.ev-ledger-entry');
                        if (row) this.showDccSourceData(Number(row.dataset.record), !event.target.closest('.ev-file-title'));
                    });
                    FileViews.bindPager(body, 'board-library', () => this.filterDccFolder());
                    body.querySelector('.ev-search').value = initialQuery;
                    if (!deptName && this._libraryDepartment) this.setLibraryDepartment(this._libraryDepartment, [...this._libraryDepartments]);
                    else this.filterDccFolder();

                }
            } catch(e) {
                if (!active()) return;
                console.error(e);
                body.innerHTML = `<div class="ev-empty ev-danger" role="alert"><strong>文件库加载失败</strong><p>${escapeHTML(e.message || '请重试')}</p><button type="button" class="btn btn-outline">重新加载</button></div>`;
                body.querySelector('button').onclick = () => this.openPdfFolder(deptName, initialQuery);
            }
        },

        dccFileRecords(indices, fullList) {
            const rows = indices.map(index => {
                const pkg = this._pdfFolderPackages[index];
                const name = pkg.fileName || pkg.mainFile.name || '未命名文件';
                const label = displayFileName(name);
                const title = this.dccLedgerLink(index, 'mainFiles', 0, label, 'ev-file-title');
                const attrs = `class="ev-ledger-entry" data-record="${index}" data-dept="${escapeHTML(pkg.dept || '')}"`;
                const select = `type="button" class="ev-location" aria-label="来源详情：${escapeHTML(label)}" aria-controls="evSourcePane"`;
                if (!fullList) return `<article ${attrs}>${this.dccLedgerCardBody(name, title, pkg.docNo, pkg.version)}<button ${select}></button></article>`;
                const nameCell = `<div class="ev-table-name"><button ${select}>${this.dccLedgerFileIcon(name)}</button>${title || escapeHTML(label)}</div>`;
                return `<tr ${attrs}><td>${nameCell}${this.dccTableAttachments(pkg.attachments, index)}</td>${this.dccTableFields(pkg, index)}</tr>`;
            }).join('');
            if (!fullList) return `<div class="ev-records" ${boardGridAttrs("board-library")}>${rows}</div>`;
            const columns = ['文件名称','文件编号','层级','归属部门','Owner','生效时间','当前版本','当前状态','架构挂载点','上传时间','操作'];
            return `<table class="ev-file-table" aria-label="文件列表"><thead><tr>${columns.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody class="ev-records">${rows}</tbody></table>`;
        },

        dccTableFields(pkg, index) {
            const main = pkg.mainFile;
            const date = value => String(value || '').slice(0, 10) || '-';
            const path = pkg.mountPath ? [pkg.mountPath] : [pkg.module, pkg.process, pkg.mountPoint];
            const parts = path.flatMap(value => String(value || '').split(/[>\\/]+/)).map(part => part.trim()).filter(part => part && part !== '-');
            const fields = [pkg.docNo, pkg.level, pkg.dept, pkg.owner || main.uploadedBy,
                date(pkg.effectiveDate || pkg.createdAt || main.date), pkg.version, pkg.currentStatus || pkg.lifecycleStatus || '在用',
                [...new Set(parts)].join(' / '), date(pkg.uploadDate || pkg.uploadedAt || main.date)];
            const cells = fields.map(value => `<td>${escapeHTML(value || '-')}</td>`).join('');
            return cells + `<td>${this.dccLedgerLink(index, 'mainFiles', 0, '下载', 'ev-table-download', '', true) || '-'}</td>`;
        },

        dccTableAttachments(files, index) {
            if (!files.length) return '';
            const items = files.map((file, offset) => {
                const type = String(file.type || file.role || file.kind || file.name || '').toLowerCase();
                const kind = type.includes('pdf') ? 'PDF' : /excel|\.xlsx?$/.test(type) ? 'Excel' :
                    /word|\.docx?$/.test(type) ? 'Word' : /image|\.(png|jpe?g|gif|webp|bmp)$/.test(type) ? '图片' : type.includes('flow') ? '流程图' : '附件';
                const name = displayFileName(file.name || '未命名附件');
                const download = this.dccLedgerLink(index, 'attachments', offset, '下载', 'ev-table-download', '', true);
                return `<li><span>${kind}</span><span>${escapeHTML(name)}</span>${download || '-'}</li>`;
            }).join('');
            return `<details class="ev-table-attachments"><summary>下挂附件 ${files.length}</summary><ul>${items}</ul></details>`;
        },

        switchDccFileView(mode) {
            const workspace = document.querySelector('#pdfFolderBody .ev-workspace');
            if (!workspace || !['list','gallery'].includes(mode) || workspace.dataset.presentation === mode) return;
            workspace.dataset.presentation = mode;
            workspace.querySelector('.ev-scroll').scrollLeft = 0;
            this.filterDccFolder();
            for (const button of workspace.querySelectorAll('[data-file-view]')) {
                button.setAttribute('aria-pressed',String(button.dataset.fileView === mode));
            }
        },

        dccLedgerCardBody(name, title, code, version) {
            return `<div class="ev-ledger-row">
                ${this.dccLedgerFileIcon(name)}
                <div class="ev-file-info">${title || `<strong title="${escapeHTML(displayFileName(name))}">${escapeHTML(displayFileName(name))}</strong>`}
                    <span class="ev-card-meta">
                        <span class="ev-code" title="${escapeHTML(code || '未登记文号')}">${escapeHTML(code || '—')}</span>
                        <span class="ev-version" title="${escapeHTML(version || '未标版本')}">${escapeHTML(version || '—')}</span>
                    </span>
                </div></div>`;
        },

        dccLedgerFileIcon(name) {
            const extension = (String(name).match(/\.([A-Za-z0-9]{1,6})$/)?.[1] || '').toLowerCase();
            const type = ['csv','xlsx','xls'].includes(extension) ? 'sheet' : ['png','jpg','jpeg','svg','webp'].includes(extension) ? 'image' : extension==='pdf' ? 'pdf' : 'doc';
            const symbol = type === 'pdf' ? 'doc' : type;
            return `<span class="ev-record-icon" data-kind="${type}" aria-hidden="true"><svg><use href="#ev-${symbol}"/></svg><b>${escapeHTML(extension.toUpperCase() || 'FILE')}</b></span>`;
        },

        dccLedgerLink(index, group, offset, label, style, icon = '', download = false) {
            const file = this._pdfFolderPackages[index]?.[group]?.[offset];
            const text = (icon ? `<svg aria-hidden="true"><use href="#ev-${icon}"/></svg>` : '') + escapeHTML(label);
            if (file?.fileId) {
                const action = download ? `download="${escapeHTML(file.name || '')}"` : 'target="_blank" rel="noopener"';
                return `<a class="${style}" title="${escapeHTML(label)}" href="/api/attachments/${encodeURIComponent(file.fileId)}" ${action}>${text}</a>`;
            }
            if (file?.data) return `<button type="button" class="${style}" title="${escapeHTML(label)}" onclick="app.downloadDccLedgerFile(${index},'${group}',${offset})">${text}</button>`;
            return '';
        },

        downloadDccLedgerFile(index, group, offset) {
            const file = this._pdfFolderPackages[index]?.[group]?.[offset];
            if (file?.data) downloadBlobFile(file.data, file.name);
        },

        clearDccSearch() {
            const input = document.querySelector('#pdfFolderBody input[type="search"]');
            if (!input) return;
            input.value = '';
            const dept = document.getElementById('evDepartment');
            if (dept) dept.value = '';
            if (this.currentViewType === 'files') { this.setLibraryDepartment(''); this.updateDirectorySelection('files'); }
            else this.filterDccFolder();
            input.focus();
        },

        filterDccFolder() {
            const body = document.getElementById('pdfFolderBody');
            const query = body.querySelector('.ev-search')?.value.trim().toLowerCase() || '';
            const departments = this._fileBrowser.dataset.libraryScope === 'global' ? this._libraryDepartments : null;
            const packages = this._pdfFolderPackages;
            const order = body.querySelector('.ev-sort select')?.value || 'original';
            const indices = [];
            packages.forEach((pkg, index) => {
                if (departments && !departments.has(pkg.dept)) return;
                if (query) {
                    const search = [pkg.fileName, pkg.docNo, pkg.dept, pkg.mountPath || pkg.mountPoint,
                        ...pkg.attachments.map(file => file.name)].filter(Boolean).join(' ').toLowerCase();
                    if (!search.includes(query)) return;
                }
                indices.push(index);
            });
            if (order === 'name') {
                const collator = new Intl.Collator('zh-CN', {numeric:true});
                indices.sort((a,b) => collator.compare(packages[a].fileName, packages[b].fileName) || a-b);
            } else if (order === 'date') {
                const date = pkg => {
                    const stamp = Date.parse(pkg.uploadDate || pkg.uploadedAt || pkg.mainFile?.date || '');
                    return Number.isFinite(stamp) ? stamp : -Infinity;
                };
                indices.sort((a,b) => date(packages[b])-date(packages[a]) || a-b);
            }
            const key = JSON.stringify([boardFileAccount(), query, order, ...(departments || [])]);
            const page = FileViews.pageWindow('board-library', indices.length, key);
            const visible = indices.slice(page.start, page.end);
            const workspace = body.querySelector('.ev-workspace');
            workspace.querySelector('.ev-record-format').innerHTML = this.dccFileRecords(visible, workspace.dataset.presentation === 'list');
            workspace.querySelector('.board-file-density').outerHTML = boardColumnFooter('board-library', page);
            workspace.querySelector('.ev-scroll').scrollTop = 0;
            document.getElementById('evLedgerCount').textContent = (query || departments) && indices.length ? `${indices.length} 份文件` : '';
            document.getElementById('evLedgerEmpty').hidden = !!indices.length;
            const current = visible.includes(this._pdfFolderIndex) ? this._pdfFolderIndex : visible[0];
            if (current !== undefined) this.showDccSourceData(current, false);
            else {
                this._pdfFolderIndex = -1;
                const panel = document.getElementById('evSourcePane');
                panel.replaceChildren();
                body.querySelector('.ev-workspace').dataset.pane = 'list';
            }
        },

        showDccSourceData(index, openDetail = true) {
            const pkg = this._pdfFolderPackages[index];
            if (!pkg) return;
            const body = document.getElementById('pdfFolderBody');
            const pane = document.getElementById('evSourcePane');
            this._pdfFolderIndex = index;
            body.querySelectorAll('[data-record]').forEach(entry => {
                const selected = Number(entry.dataset.record) === index;
                entry.classList.toggle('is-selected', selected);
                entry.querySelector('.ev-location').setAttribute('aria-current',String(selected));
            });
            const name = pkg.fileName || pkg.mainFile.name || '未命名文件';
            const status = pkg.currentStatus || pkg.lifecycleStatus || '在用';
            const mount = pkg.mountPath || pkg.mountPoint || [pkg.module,pkg.process].filter(x => x && x !== '-').join(' / ');
            const source = {dcc:'节点文件包', 'legacy-module':'历史模块附件', 'legacy-process':'历史流程附件'}[pkg.source] || pkg.source;
            const effective = pkg.effectiveDate || pkg.createdAt;
            const uploaded = pkg.uploadDate || pkg.uploadedAt || pkg.mainFile.date;
            const dates = effective && effective === uploaded ? {'生效及上传':effective} : {'生效日期':effective, '上传日期':uploaded};
            const fields = Object.entries({'归属部门':pkg.dept,'文件层级':pkg.level,'负责人':pkg.owner || pkg.mainFile.uploadedBy, ...dates})
                .map(([key,value]) => `<div><dt>${key}</dt><dd>${escapeHTML(value || '—')}</dd></div>`).join('');
            const node = pkg.moduleId && this.getDccNode({moduleId:pkg.moduleId, pId:pkg.processId});
            const related = (group, title, icon) => {
                if (!pkg[group].length) return '';
                const items = pkg[group].map((file, offset) => {
                    const label = displayFileName(file.name);
                    return `<li>${this.dccLedgerLink(index,group,offset,label,'ev-link','open') || escapeHTML(label)}</li>`;
                }).join('');
                return `<section class="ev-related"><h4><svg aria-hidden="true"><use href="#ev-${icon}"/></svg>${title} <span>${pkg[group].length}</span></h4><ul>${items}</ul></section>`;
            };
            pane.innerHTML = `<div class="ev-inspector">
                <button class="ev-list-back" type="button" onclick="app.returnToDccList()"><svg aria-hidden="true"><use href="#ev-back"/></svg>文件列表</button>
                <header class="ev-record-header">
                    <div class="ev-identity-type">${this.dccLedgerFileIcon(name)}<span class="ev-status">${escapeHTML(status)}</span></div>
                    <h3 tabindex="-1">${escapeHTML(displayFileName(name))}</h3>
                    <div class="ev-record-identity"><span class="ev-code">${escapeHTML(pkg.docNo || '未登记文号')}</span><span class="ev-version">${escapeHTML(pkg.version || '未标版本')}</span>${this.dccLedgerLink(index,'mainFiles',0,'打开文件','ev-open','open') || '<span class="ev-version">暂无原文件</span>'}</div>
                </header>
                <div class="ev-source"><dl class="ev-facts" aria-label="文件信息">${fields}</dl></div>
                <section class="ev-origin"><h4><svg aria-hidden="true"><use href="#ev-link"/></svg>来源位置</h4>
                    <div><span>${source && !(node && source === '节点文件包') ? `${escapeHTML(source)} · ` : ''}${escapeHTML(mount || '未登记')}</span>${node ? `<button class="ev-link" data-module="${escapeHTML(pkg.moduleId)}" data-process="${escapeHTML(pkg.processId || '')}" onclick="app.openDccManager(this.dataset.module,this.dataset.process)">节点文件包<span aria-hidden="true"> ›</span></button>` : ''}</div></section>
                ${related('attachments','附件','clip')}${related('versionHistory','历史版本','clock')}
                </div>`;
            pane.scrollTop = 0;
            if (openDetail) {
                body.querySelector('.ev-workspace').dataset.pane = 'detail';
                if (this.isCompactFileBrowser()) pane.querySelector('h3').focus({preventScroll:true});
            }
        },

        returnToDccList() {
            const body = document.getElementById('pdfFolderBody');
            body.querySelector('.ev-workspace').dataset.pane = 'list';
            body.querySelector(`[data-record="${this._pdfFolderIndex}"] .ev-location`)?.focus({preventScroll:true});
        },

        showDeptMatches(button) {
            const workspace = button.closest('.structure-workspace');
            const panel = workspace.querySelector('.structure-matches');
            const kind = button.dataset.kind, value = button.dataset.value;
            const wasOpen = button.getAttribute('aria-pressed') === 'true';
            workspace.querySelectorAll('[data-match]').forEach(item => item.setAttribute('aria-pressed', String(item === button && !wasOpen)));
            panel.hidden = wasOpen;
            if (wasOpen) return;
            const rows = [];
            const add = (module, process, title, meta, files = false) => {
                const action = files ? 'app.openPdfManager(this.dataset.mid,this.dataset.pid||null)' : 'app.navigateToProcess(this.dataset.mid,this.dataset.pid||null)';
                rows.push(`<li><button class="structure-link-row" data-mid="${escapeHTML(module.id)}" data-pid="${escapeHTML(process?.id ?? '')}" onclick="${action}"><span>${escapeHTML(title)}</span><small>${escapeHTML(meta)} ›</small></button></li>`);
            };
            const modules = (this.data.arch || []).filter(module => module.dept === this.currentDept);
            for (const module of modules) {
                const processes = Array.isArray(module.subs) ? module.subs : [];
                if (kind === 'module') add(module,null,module.l1,`${processes.length} 个流程`);
                for (const node of [module,...processes]) {
                    const isProcess = node !== module;
                    const title = isProcess ? node.l2 : node.l1;
                    const process = isProcess ? node : null;
                    const path = isProcess ? module.l1 : '业务模块';
                    if (kind === 'main' || kind === 'attachment' || (kind === 'level' && value === 'L4')) {
                        const parts = this.countDccFileParts(node);
                        const count = kind === 'main' ? parts.main : parts.attachments;
                        if (count) add(module,process,title,`${path} · ${count} 份${kind === 'main' ? '主文件' : '附件'}`,true);
                    }
                    const status = ['已发布','已定稿','梳理中'].includes(node.status) ? node.status : '未开始';
                    const matchingProcess = isProcess && (kind === 'process' ||
                        (kind === 'status' && status === value) ||
                        (kind === 'sipoc' && Array.isArray(node.sipoc?.steps) && node.sipoc.steps.some(step => String(step?.p || '').trim())));
                    if (matchingProcess || (kind === 'level' && node.level === value)) add(module,process,title,path);
                }
            }
            const source = button.dataset.title || value;
            panel.innerHTML = `<header><h3 tabindex="-1">${escapeHTML(source)}明细</h3><button class="btn btn-outline btn-small" onclick="app.closeDeptMatches(this)">收起明细</button></header>
                ${rows.length ? `<ul>${rows.join('')}</ul>` : '<div class="structure-empty">暂无匹配记录</div>'}`;
            panel.scrollIntoView({block:'nearest'});
            panel.querySelector('h3').focus({preventScroll:true});
        },

        closeDeptMatches(button) {
            const workspace = button.closest('.structure-workspace');
            const selected = workspace.querySelector('[data-match][aria-pressed=true]');
            workspace.querySelector('.structure-matches').hidden = true;
            selected?.setAttribute('aria-pressed','false');
            selected?.focus();
        },

        renderDeptView() {
            const modules = (this.data.arch || []).filter(m => m.dept === this.currentDept);
            const stats = this.calcStats(modules);
            const metricButton = (label, count, unit, kind, value = label, maximum = null) => {
                const bar = maximum === null ? '' : `<span class="dept-quantity-bar" aria-hidden="true"><i style="width:${maximum ? Math.min(100,100*count/maximum) : 0}%"></i></span>`;
                return `<button data-match aria-controls="deptMetricMatches" data-kind="${kind}" data-title="${label}" data-value="${value}" aria-pressed="false" onclick="app.showDeptMatches(this)"><span>${label}</span>${bar}<strong>${count} <small>${unit}</small></strong></button>`;
            };
            const levels = [['L1',stats.l1],['L2',stats.l2],['L3',stats.l3],['L4',stats.l4]];
            const states = [['已发布',stats.published],['已定稿',stats.done],['梳理中',stats.doing],['未开始',stats.todo]];
            const statusStrip = `<span class="dept-status-strip" aria-hidden="true">${states.map(([,count],i) => count ? `<i data-state="${i}" style="flex-grow:${count}"></i>` : '').join('')}</span>`;
            const bars = (values, kind, unit) => {
                const max = Math.max(...values.map(entry => entry[1]), 1);
                return values.map(([label, count]) => `<button class="structure-bar" data-match aria-controls="deptMetricMatches" data-kind="${kind}" data-value="${label}" aria-pressed="false" onclick="app.showDeptMatches(this)"><span>${label}</span><meter aria-hidden="true" min="0" max="${max}" value="${count}"></meter><strong>${count} ${unit}</strong></button>`).join('');
            };
            const dept = escapeHTML(this.currentDept);
            document.getElementById('mainContent').innerHTML = `
                <section class="structure-workspace dept-workspace" data-dept-section="${this._structureState?.deptSection || 'directory'}" data-pane="${this._structureState?.pane === 'detail' ? 'detail' : 'list'}">
                    <div class="dept-workbar"><div class="dept-view-switch" role="group" aria-label="部门视图">
                        <button type="button" data-dept-section="directory" onclick="app.setDeptSection('directory')">业务流程</button>
                        <button type="button" data-dept-section="statistics" onclick="app.setDeptSection('statistics')">数据概况</button>
                        <button type="button" class="dept-map-trigger" aria-haspopup="dialog" aria-controls="mindMapModal" onclick="app.showMindMap()"><svg class="board-icon" aria-hidden="true"><use href="#bi-organization"/></svg>架构图</button>
                    </div>${this.contextActions('部门工具', `
                        <button type="button" aria-label="部门 PDF 文件库" data-dept="${dept}" onclick="app.openPdfFolder(this.dataset.dept)">部门文件库</button>
                        ${this.isSpecialAdmin() ? `<button type="button" onclick="app.openModal('addL1')">新增业务模块</button>` : ''}`)}
                    </div>
                    <section class="structure-panel dept-summary">
                        <header><h3>流程覆盖</h3></header>
                        <div class="structure-metrics">
                            <div class="dept-process-metrics">
                                ${metricButton('流程文件',stats.flowTotal,'个','process','流程文件',stats.flowTotal)}
                                ${metricButton('已梳理 SIPOC',stats.sipocDone,'个','sipoc','已梳理 SIPOC',stats.flowTotal)}
                                ${metricButton('正式发布',stats.published,'个','status','已发布',stats.flowTotal)}
                            </div>
                            <div class="dept-support-metrics">
                                ${metricButton('业务模块',stats.moduleTotal,'个','module')}${metricButton('DCC 主文件',stats.dccMain,'份','main')}
                                ${metricButton('管控节点',stats.total,'个','process')}${metricButton('下挂附件',stats.dccAttachments,'份','attachment')}
                            </div>
                        </div>
                        <details class="structure-distribution"><summary>流程状态与文件层级<span class="dept-status-preview" title="流程状态分布">${statusStrip}</span></summary><div><section><h4>流程状态</h4>
                            ${statusStrip}
                            <div class="dept-state-key">${bars(states,'status','个')}</div></section><section><h4>文件层级</h4>${bars(levels,'level','项')}</section></div></details>
                    </section>
                    <section id="deptMetricMatches" class="structure-panel structure-matches" aria-label="数据明细" hidden></section>
                    <div class="structure-split dept-modules board-record-workspace">
                        <section class="structure-panel structure-master board-record-browser">
                            <header><h3>业务模块</h3>${FileViews.control("board-department","部门文件视图")}
                                <select id="deptFileScope" aria-label="按业务模块或流程查看" title="按业务模块或流程查看"><option value="">全部业务模块</option></select>
                            </header>
                            <div class="structure-list-scroll dept-file-list" role="region" aria-label="业务模块与流程文件">
                                <div class="dept-file-groups"></div>
                                <p class="ev-empty" hidden>暂无挂载文件</p>
                            </div>
                            ${boardColumnFooter("board-department")}
                        </section>
                        <section class="structure-panel structure-module-detail structure-detail-pane board-record-inspector" aria-label="所选对象属性" id="deptModuleDetail"></section>
                    </div>
                </section>`;
            if (!modules.length) document.querySelector('.structure-workspace').dataset.pane = 'list';
            this.setDeptSection(this._structureState?.deptSection || 'directory');
            this.renderDepartmentDirectory(modules);
            FileViews.layout(document, "board-department", ".dept-file-list");
            document.querySelector('.dept-file-list').scrollTop = this._structureState?.listScroll || 0;
        },

        setDeptSection(section) {
            const workspace = document.querySelector('.dept-workspace');
            if (!workspace) return;
            this._structureState.deptSection = section;
            workspace.dataset.deptSection = section;
            workspace.querySelectorAll('.dept-view-switch [data-dept-section]').forEach(button => {
                button.setAttribute('aria-pressed',String(section === button.dataset.deptSection));
            });
        },

        departmentMounts(node) {
            return this.getDccFilePackages(node).flatMap(pkg => ['mainFiles','attachments'].flatMap(field =>
                this.getDccPackageFiles(pkg,field).map(file => ({pkg,file,group:field==='mainFiles'?'main':'attachment',key:[pkg.id,field,file.id]}))));
        },

        renderDepartmentDirectory(modules) {
            const list = document.querySelector('.dept-file-list');
            const scope = document.getElementById('deptFileScope');
            const state = this._structureState;
            this._deptRecords = new Map();
            const register = (module, process, mount) => {
                const kind = mount ? 'file' : process ? 'process' : 'module';
                const path = [String(module.id),process ? String(process.id) : null];
                const nodeKey = JSON.stringify(path);
                const key = mount ? JSON.stringify([...path,...mount.key]) : nodeKey;
                const name = mount ? displayFileName(mount.file.name || mount.pkg.title) : process ? process.l2 : module.l1;
                const record = {key,nodeKey,kind,name,module,process,mount};
                this._deptRecords.set(key,record);
                return record;
            };
            const moduleList = modules.map(module => {
                const makeNode = process => ({
                    record:register(module,process,null),
                    files:this.departmentMounts(process || module).map(mount => register(module,process,mount))
                });
                return {root:makeNode(null), processes:(Array.isArray(module.subs) ? module.subs : []).map(makeNode)};
            });
            const option = ({record}) => `<option value="${escapeHTML(record.key)}" data-kind="${record.kind}" title="${escapeHTML(record.name)}">${escapeHTML(record.name)}</option>`;
            scope.insertAdjacentHTML('beforeend',moduleList.map(({root,processes}) =>
                `<optgroup label="${escapeHTML(root.record.name)}">${[root,...processes].map(option).join('')}</optgroup>`).join(''));
            scope.hidden = !modules.length;
            scope.onchange = () => this.showDepartmentFileScope(scope.value, null, Boolean(scope.value));
            this._deptFileGroups = moduleList;
            list.onclick = event => {
                const button = event.target.closest('[data-dept-key]');
                if (button) this.selectDepartmentRecord(button.dataset.deptKey, true);
            };
            FileViews.bindPager(list.parentElement, 'board-department', () => {
                this.showDepartmentFileScope(state.fileScope, null, false);
                list.scrollTop = 0;
            });
            this.showDepartmentFileScope(state.fileScope, state.recordKey, false);
        },

        showDepartmentFileScope(scopeKey, selectedKey, reveal) {
            const scope = this._deptRecords.get(scopeKey);
            const list = document.querySelector('.dept-file-list');
            this._structureState.fileScope = scope?.key || '';
            document.getElementById('deptFileScope').value = this._structureState.fileScope;
            const groups = this._deptFileGroups.filter(({root}) => !scope || scope.module === root.record.module)
                .map(({root, processes}) => ({
                    root, files:scope?.process ? [] : root.files,
                    processes:processes.filter(({record}) => !scope?.process || scope.process === record.process)
                }));
            const total = groups.reduce((count, group) =>
                count + group.files.length + group.processes.reduce((n, process) => n + process.files.length, 0), 0);
            const key = JSON.stringify([boardFileAccount(), this.currentDept, scope?.key || '']);
            const page = FileViews.pageWindow('board-department', total, key);
            const onPage = new Map();
            let offset = 0;
            const slice = files => {
                const start = offset;
                offset += files.length;
                return files.slice(Math.max(0, page.start-start), Math.max(0, page.end-start));
            };
            // Keep nodes without files selectable on the page nearest their position in the hierarchy.
            const showEmpty = () => !total || (Math.min(offset,total-1) >= page.start && Math.min(offset,total-1) < page.end);
            const fileCards = (files, grid = false) => {
                if (!files.length) return '';
                return `<div class="dept-file-cards" ${grid ? boardGridAttrs("board-department") : ""}>${files.map(({name,key,mount}) => {
                    const {file,pkg,group} = mount;
                    const code = file.docNo || file.fileNo || (group==='main' && pkg.docNo);
                    const version = file.version || (group==='main' && pkg.version);
                    const label = escapeHTML([name,code,version].filter(Boolean).join(' · '));
                    return `<button type="button" class="dept-file-name" data-kind="file" data-dept-key="${escapeHTML(key)}"
                        title="${escapeHTML(name)}" aria-label="${label}" aria-controls="deptModuleDetail" aria-pressed="false">
                        <svg class="board-icon" aria-hidden="true"><use href="#ev-doc"/></svg>${FileViews.glyph}<span class="dept-file-label">${escapeHTML(name)}</span><small class="dept-file-code">${escapeHTML([code,version].filter(Boolean).join(" · "))}</small></button>`;
                }).join('')}</div>`;
            };
            const heading = record => `<button type="button" class="dept-group-record" data-kind="${record.kind}" data-dept-key="${escapeHTML(record.key)}"
                aria-controls="deptModuleDetail" aria-pressed="false" title="${escapeHTML(record.name)}">
                <svg class="board-icon" aria-hidden="true"><use href="#bi-${record.kind === 'module' ? 'folder' : 'list'}"/></svg>
                <span>${escapeHTML(record.name)}</span></button>`;
            const stem = name => String(name || '').trim().replace(/\.(?:pdf|docx?|xlsx?|xlsm|csv|pptx?|txt|rtf|odt|ods|odp|png|jpe?g|gif|svg|webp|drawio|vsdx?)$/i,'').trim();
            const processGroup = ({record,files}) => {
                const name = stem(record.name);
                const matching = name ? files.filter(({mount}) => stem(mount.file.name) === name) : [];
                const primary = matching.find(({mount}) => mount.group === 'main') || matching[0];
                const visible = slice(primary ? [primary,...files.filter(file => file !== primary)] : files);
                if (!visible.length && (files.length || !showEmpty())) return '';
                onPage.set(record.key, record);
                visible.forEach(file => onPage.set(file.key, file));
                return `<section class="dept-process-group" data-process-key="${escapeHTML(record.key)}" aria-label="${escapeHTML(record.name)}">
                    ${primary && visible.includes(primary) ? '' : `<h5>${heading(record)}</h5>`}${fileCards(visible)}
                </section>`;
            };
            list.querySelector('.dept-file-groups').innerHTML = groups.map(({root,files,processes}) => {
                const visible = slice(files);
                visible.forEach(file => onPage.set(file.key, file));
                const children = processes.map(processGroup).join('');
                if (!visible.length && !children && (files.length || processes.length || !showEmpty())) return '';
                onPage.set(root.record.key, root.record);
                return `<section class="dept-file-group" data-module-key="${escapeHTML(root.record.key)}">
                    <h4>${heading(root.record)}</h4>${fileCards(visible, true)}
                    <div class="dept-process-groups" ${boardGridAttrs("board-department")}>${children}</div>
                </section>`;
            }).join('');
            list.parentElement.querySelector('.board-file-density').outerHTML = boardColumnFooter('board-department', page);
            const empty = list.querySelector('.ev-empty');
            empty.hidden = total > 0;
            empty.textContent = groups.length ? '暂无挂载文件' : '暂无业务模块';
            const selected = onPage.get(selectedKey) || (reveal && scope) ||
                [...onPage.values()].find(record => record.kind === 'file') || scope || onPage.values().next().value;
            if (selected) this.selectDepartmentRecord(selected.key,reveal);
            else {
                const detail = document.getElementById('deptModuleDetail');
                detail.removeAttribute('data-kind');
                detail.innerHTML = '<p class="ev-empty">暂无所选文件</p>';
                const workspace = detail.closest('.structure-workspace');
                this._structureState.pane = workspace.dataset.pane = 'list';
            }
        },

        openDepartmentSipoc() {
            const record = this._deptRecords?.get(this._structureState.recordKey);
            if (!record?.process) return;
            if (this.isSpecialAdmin()) {
                this.openModal('sipoc', {moduleId:record.module.id, pId:record.process.id});
                return;
            }
            const dialog = document.getElementById('departmentSipocDialog');
            const panel = dialog.querySelector('.dept-sipoc-body');
            document.getElementById('departmentSipocTitle').textContent = record.process.l2 + ' · SIPOC';
            const sipoc = record.process.sipoc || {};
            const present = value => String(value ?? '').trim().length > 0;
            const facts = (fields, values) => fields.filter(({key}) => present(values?.[key]))
                .map(({key,label}) => `<div><dt>${label}</dt><dd>${escapeHTML(values[key])}</dd></div>`).join('');
            const meta = facts(sipocMetaFields,sipoc.meta);
            const steps = (Array.isArray(sipoc.steps) ? sipoc.steps : [])
                .filter(step => sipocStepFields.some(({key}) => present(step?.[key])));
            const rows = steps.map((step,index) => {
                const fields = facts(sipocStepFields.filter(({key}) => key !== 'p'),step);
                return `<li><h5><span>${index+1}</span>${escapeHTML(step.p || '步骤')}</h5>${fields ? `<dl>${fields}</dl>` : ''}</li>`;
            }).join('');
            panel.innerHTML = meta || rows ? (meta ? '<dl>'+meta+'</dl>' : '') + (rows ? '<ol>'+rows+'</ol>' : '') : '<p>暂无 SIPOC 记录</p>';
            dialog.showModal();
        },

        renderDepartmentMilestones(process) {
            const facts = [
                ['层级',process.level], ['状态',process.status],
                ['进度',process.progress != null && process.progress !== '' ? process.progress+'%' : '']
            ];
            const summary = facts.map(([label,value]) => `<span>${label} <b>${escapeHTML(value || '—')}</b></span>`).join('');
            const stages = processMilestones.map(({key,label}) => {
                const date = processMilestoneDate(process,key);
                const when = date ? `<time datetime="${escapeHTML(date)}">${escapeHTML(date)}</time>` : '未填写';
                return `<li data-milestone="${key}"><i aria-hidden="true"></i><strong>${label}</strong><small>${when}</small></li>`;
            }).join('');
            return `<section class="dept-process-card" aria-label="流程节点"><h4>流程节点</h4>
                <div class="dept-flow-summary">${summary}</div>
                <ol class="wp-stage-sequence dept-flow-sequence">${stages}</ol></section>`;
        },

        selectDepartmentRecord(key,reveal) {
            const record = this._deptRecords?.get(key);
            const panel = document.getElementById('deptModuleDetail');
            if (!record || !panel) return;
            const enteringFromFile = panel.querySelector('.dept-process-link:focus');
            const {kind,name,module,process,mount} = record;
            panel.dataset.kind = kind;
            this._deptModuleId = module.id;
            this._structureState.recordKey = key;
            this._structureState.selected = module.id;
            const list = document.querySelector('.dept-file-list');
            const previous = list.querySelector('[aria-pressed=true]');
            previous?.setAttribute('aria-pressed','false');
            const button = list.querySelector(`[data-dept-key="${CSS.escape(key)}"]`);
            button?.setAttribute('aria-pressed','true');
            const mid = escapeHTML(module.id), pid = escapeHTML(process?.id ?? '');
            const target = `data-mid="${mid}" data-pid="${pid}"`;
            const filePackage = `<button type="button" class="btn btn-outline" ${target} onclick="app.openPdfManager(this.dataset.mid,this.dataset.pid||null)">节点文件包</button>`;
            let info,tools='',open='';
            if (mount) {
                const {file,pkg,group} = mount;
                info = [['文号',file.docNo || file.fileNo || (group==='main' && pkg?.docNo)],['版本',file.version || (group==='main' && pkg?.version)],
                    ['状态',file.currentStatus || file.lifecycleStatus || file.status || pkg?.currentStatus || pkg?.lifecycleStatus || pkg?.status],
                    ['业务模块',module.l1],['所属流程',process?.l2],['文件类型',group==='main' ? '主文件' : '附件'],['上传日期',file.date || file.uploadedAt],['负责人',file.uploadedBy || pkg?.owner]];
                if (file.fileId || file.data) open='<button class="btn btn-primary" type="button" onclick="app.openDepartmentFile()">打开原文件</button>';
            } else if (process) {
                info=[['业务模块',module.l1],['挂载文件',this.departmentMounts(process).length+' 份']];
            } else {
                info=[['归属部门',module.dept],['模块层级',module.level],['下级流程',(module.subs||[]).length+' 个'],['架构确认',module.archDate],['模块文件',this.departmentMounts(module).length+' 份']];
                if (this.isSpecialAdmin()) tools=this.contextActions('模块操作 · '+name,`
                    <button ${target} onclick="app.openModal('editL1',{moduleId:this.dataset.mid})">编辑模块</button>
                    <button ${target} onclick="app.openModal('addProcess',{moduleId:this.dataset.mid})">新增流程</button>
                    <button class="board-destructive" ${target} onclick="app.deleteModule(this.dataset.mid)">删除模块</button>`);
            }
            if (process) {
                const sipoc = '<button type="button" class="btn-sipoc" onclick="app.openDepartmentSipoc()">SIPOC</button>';
                const admin = this.isSpecialAdmin();
                const edit = admin ? `<button class="btn-edit-process" ${target} onclick="app.openModal('editProcess',{moduleId:this.dataset.mid,pId:this.dataset.pid})">编辑流程</button>` : '';
                const todo = admin ? `<button class="btn-todo" ${target} onclick="app.openModal('todo',{moduleId:this.dataset.mid,pId:this.dataset.pid})">待办 <b>${(process.todos||[]).filter(t=>!t.done).length}</b></button>` : '';
                const remove = admin && !mount ? `<button class="board-destructive" ${target} onclick="app.deleteProcess(this.dataset.mid,this.dataset.pid)">删除流程</button>` : '';
                tools = this.contextActions('流程操作 · '+process.l2, edit+sipoc+todo+remove);
            }
            const fields=info.filter(([label,value])=>value || ['文号','版本','状态'].includes(label));
            const fieldValue = (label,value) => label === '所属流程' && process
                ? `<button type="button" class="dept-process-link" data-kind="process" data-dept-key="${escapeHTML(record.nodeKey)}"
                    title="查看流程属性" onclick="app.selectDepartmentRecord(this.dataset.deptKey,true)">${escapeHTML(value)}</button>`
                : escapeHTML(value || '—');
            const headingId=process ? 'process-'+pid : 'module-'+mid;
            panel.innerHTML=`<button type="button" class="structure-list-back" onclick="app.returnToStructureList(this)">‹ 返回流程文件</button>
                <header id="${headingId}" tabindex="-1" class="${kind==='process' ? 'structure-process-inspector' : ''}"><div class="structure-module-title"><h3 title="${escapeHTML(name)}">${escapeHTML(name)}</h3></div>${tools}</header>
                <dl class="dept-module-facts">${fields.map(([label,value])=>`<div><dt>${label}</dt><dd>${fieldValue(label,value)}</dd></div>`).join('')}</dl>
                ${process ? this.renderDepartmentMilestones(process) : ''}
                <div class="dept-property-actions">${open}${filePackage}</div>`;
            this.showStructureDetail(panel,reveal);
            if (enteringFromFile && !(window.PlatformViewport?.maxWidth(760) ?? window.matchMedia('(max-width: 760px)')).matches) panel.querySelector('header').focus({preventScroll:true});
        },

        openDepartmentFile() {
            const record = this._deptRecords?.get(this._structureState.recordKey);
            if (!record?.mount) return;
            const {file,pkg} = record.mount;
            return this.viewDccFile(pkg.id,file.id,{moduleId:record.module.id,pId:record.process?.id});
        },

        inspectOverviewRecord(index) {
            const record = this.overviewRecords[index];
            const panels = document.querySelector('.overview-columns');
            if (!record || !panels) return;
            const inspector = panels.querySelector('#overviewRecordInspector');
            const narrow = (window.PlatformViewport?.maxWidth(700) ?? window.matchMedia('(max-width: 700px)')).matches;
            const scroller = panels.closest('.content-wrapper');
            if (narrow && panels.dataset.analysis !== 'record' && scroller) this.overviewListOffset = scroller.scrollTop;
            const title = inspector.querySelector('h2');
            title.textContent = record.label;
            inspector.querySelector('dl').innerHTML = record.facts.map(([name,value]) =>
                `<div><dt>${escapeHTML(name)}</dt><dd>${escapeHTML(String(value))}</dd></div>`).join('');
            const open = inspector.querySelector('[data-overview-open]');
            open.textContent = record.openLabel;
            open.onclick = () => panels.querySelector(`[data-record="${index}"] .overview-record-name`).click();
            const picked = panels.querySelector('.overview-record-select[aria-pressed=true]');
            picked?.setAttribute('aria-pressed','false');
            const trigger = panels.querySelector(`[data-record="${index}"] .overview-record-select`);
            trigger.setAttribute('aria-pressed','true');
            this.overviewAnalysis = 'detail';
            panels.dataset.analysis = 'record';
            panels.querySelector('.overview-distribution-pane').hidden = true;
            inspector.hidden = false;
            if (narrow) {
                const back = inspector.querySelector('[data-overview-back]');
                back.focus({preventScroll:true});
                const bounds = back.getBoundingClientRect();
                const nav = document.querySelector('#specialNav');
                const bottom = (window.PlatformViewport?.maxWidth(620) ?? window.matchMedia('(max-width: 620px)')).matches && nav?.offsetHeight ? nav.getBoundingClientRect().top : innerHeight;
                if (bounds.top < (scroller?.getBoundingClientRect().top || 0) || bounds.bottom > bottom) {
                    inspector.scrollIntoView({block:'start',behavior:'instant'});
                }
            }
        },

        closeOverviewRecord(returnFocus = true) {
            const panels = document.querySelector('.overview-columns');
            if (panels?.dataset.analysis !== 'record') return;
            const record = panels.querySelector('.overview-record-select[aria-pressed=true]');
            panels.querySelector('#overviewRecordInspector').hidden = true;
            panels.querySelector('.overview-distribution-pane').hidden = false;
            panels.dataset.analysis = this.overviewAnalysis || 'detail';
            record?.setAttribute('aria-pressed','false');
            if (returnFocus) {
                if (this.overviewListOffset != null && (window.PlatformViewport?.maxWidth(700) ?? window.matchMedia('(max-width: 700px)')).matches) {
                    panels.closest('.content-wrapper')?.scrollTo({top:this.overviewListOffset,behavior:'instant'});
                }
                record?.focus({preventScroll:true});
            }
            this.overviewListOffset = null;
        },

        filterOverviewRecords(value) {
            this.overviewSearch = value;
            const report = document.querySelector('.overview-report');
            const term = value.trim().toLocaleLowerCase();
            const list = report.querySelector('.overview-detail-list');
            const fileStage = list.hasAttribute('data-file-grid-scope');
            const groups = new Map();
            let total = 0;
            for (const record of this.overviewRecords) {
                if ((this.overviewChartDept && record.dept !== this.overviewChartDept) || !record.search.includes(term)) continue;
                if (!groups.has(record.dept)) groups.set(record.dept, []);
                groups.get(record.dept).push(record);
                total++;
            }
            let visible = [...groups];
            if (fileStage) {
                const key = JSON.stringify([boardFileAccount(), this.currentOverviewTab, this.overviewPendingOnly, this.overviewFilterDepts, this.overviewChartDept, term]);
                const result = pageBoardGroups(visible, "board-overview", key);
                visible = result.visible;
                report.querySelector('.overview-records .board-file-density').outerHTML = boardColumnFooter("board-overview", result.page);
            }
            const picked = list.querySelector('.overview-record-select[aria-pressed=true]')?.closest('[data-record]');
            const selected = picked ? Number(picked.dataset.record) : -1;
            const rows = visible.map(([dept, records]) => `<div data-detail-dept="${escapeHTML(dept)}">${records.map(({index,label,action,openLabel,context}) => {
                    const fileIcon = fileStage ? '<svg class="overview-doc-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h8l4 4v13H6zM14 3.5v5h4M9 13h6m-6 3h5"/></svg>' : '';
                    return `<article data-record="${index}" class="overview-detail-row">
                         ${fileIcon}${fileStage ? FileViews.glyph : ''}<button type="button" class="overview-record-name" title="${escapeHTML(openLabel+' · '+label)}" onclick="app.inspectOverviewRecord(${index});${escapeHTML(action)}"><span>${escapeHTML(label)}</span></button>${context ? `<small class="overview-record-code">${escapeHTML(context)}</small>` : ''}
                        ${this.currentOverviewTab !== 'depts' && dept ? `<span class="overview-row-dept" title="${escapeHTML(dept)}">${escapeHTML(dept)}</span>` : ''}
                        <button type="button" class="overview-record-select" aria-label="查看资料 · ${escapeHTML(label)}" aria-pressed="${index === selected}" aria-controls="overviewRecordInspector" onclick="app.inspectOverviewRecord(${index})"></button></article>`;
                }).join('')}</div>`).join('');
            list.innerHTML = rows + `<div class="overview-empty overview-chart-empty" ${total ? 'hidden' : ''}><span>${term ? '没有找到匹配的记录' : '暂无相关明细'}</span><button type="button" ${term ? '' : 'hidden'} onclick="const input=document.querySelector('.overview-record-search input');input.value='';app.filterOverviewRecords('');input.focus()">清除搜索</button></div>`;
            report.querySelector('.overview-result-count').textContent = (term || this.overviewChartDept) && total ? total + ' 条' : '';
            list.scrollTop = 0;
            if (selected >= 0 && !list.querySelector('.overview-record-select[aria-pressed=true]')) this.closeOverviewRecord(false);
        },

        selectOverviewChartDept(dept, restore = false) {
            const report = document.querySelector('.overview-report');
            if (!report) return;
            const buttons = Array.from(report.querySelectorAll('[data-chart-dept]'));
            const selected = (!restore && this.overviewChartDept === dept) ? null : buttons.find(button => button.dataset.chartDept === dept);
            const previous = this.overviewChartDept;
            this.overviewChartDept = selected?.dataset.chartDept || '';
            buttons.forEach(button => button.setAttribute('aria-pressed', String(button === selected)));
            report.querySelectorAll('[data-ring-dept]').forEach(arc => {
                arc.classList.toggle('muted',!!selected && arc.dataset.ringDept !== selected.dataset.chartDept);
            });
            const shareCenter = report.querySelector('.overview-share-center');
            if (shareCenter) {
                const all = Number(shareCenter.dataset.total);
                const amount = selected && Number(selected.dataset.count);
                shareCenter.querySelector('b').textContent = selected && all ? Math.round(100 * amount / all) : all;
                shareCenter.querySelector('small').textContent = selected && all ? '%' : shareCenter.dataset.unit;
                shareCenter.setAttribute('aria-label', selected && all ? `${selected.dataset.chartDept}占比 ${Math.round(100 * amount / all)}%` : `合计 ${all} ${shareCenter.dataset.unit}`);
            }
            const filter = report.querySelector('.overview-chart-filter');
            filter.hidden = !selected;
            filter.querySelector('strong').textContent = this.overviewChartDept;
            this.filterOverviewRecords(this.overviewSearch || '');
            if (restore) return;
            const compact = (window.PlatformViewport?.maxWidth(700) ?? window.matchMedia('(max-width: 700px)')).matches;
            if (selected && compact) {
                this.showOverviewAnalysis('detail');
                filter.querySelector('button').focus({preventScroll:true});
            } else if (!selected) {
                if (compact) this.showOverviewAnalysis('distribution');
                (buttons.find(button => button.dataset.chartDept === previous) || buttons[0])?.focus({preventScroll:true});
            }
        },

        switchOverviewTab(tabName, pendingOnly = false) {
            this.overviewPendingOnly = pendingOnly && tabName === 'drafting';
            this.currentOverviewTab = tabName;
            this.overviewChartDept = '';
            this.overviewSearch = '';
            this.renderOverview();
            const trigger = this.overviewPendingOnly ? '[data-pending-files]' : `[data-overview-metric="${CSS.escape(tabName)}"]`;
            document.querySelector(trigger)?.focus({preventScroll:true});
        },

        applyOverviewScope(form) {
            const selected = new FormData(form).getAll('dept');
            if (!selected.length && this.data.depts.length) {
                form.querySelector('[role="status"]').textContent = '请至少选择一个部门，或点击全选';
                form.querySelector('input')?.focus();
                return;
            }
            this.overviewFilterDepts = selected.length < this.data.depts.length ? selected : null;
            this.renderOverview();
            document.querySelector('#overviewScopeHost summary')?.focus();
        },

        showOverviewAnalysis(view) {
            const panels = document.querySelector('.overview-columns');
            if (!panels || !['distribution','detail'].includes(view)) return;
            this.closeOverviewRecord(false);
            this.overviewAnalysis = view;
            panels.dataset.analysis = view;
            if ((window.PlatformViewport?.maxWidth(700) ?? window.matchMedia('(max-width: 700px)')).matches) {
                panels.querySelector('[data-analysis-pane="' + view + '"] h2')?.focus({preventScroll:true});
            }
        },

        openOverviewCalendarDay(button) {
            const date = button.dataset.calendarDate;
            const events = this._overviewCalendarDays?.get(date);
            const dialog = document.getElementById('overviewDayDialog');
            if (!events?.length || !dialog || dialog.open) return;
            const title = dialog.querySelector('h2');
            title.textContent = new Date(date + 'T00:00:00').toLocaleDateString('zh-CN',
                {year:'numeric', month:'long', day:'numeric', weekday:'long'});
            dialog.dataset.calendarDate = date;
            dialog.querySelector('ul').innerHTML = events.map(event => `<li><button type="button" class="overview-day-row"
                data-module-id="${escapeHTML(event.moduleId)}" data-process-id="${escapeHTML(event.processId ?? '')}"
                onclick="app.openOverviewDayEvent(this)"><strong>${escapeHTML(event.title)}</strong>
                <span>${escapeHTML(event.dept)}</span><i aria-hidden="true">›</i></button></li>`).join('');
            dialog.addEventListener('close', () => {
                if (button.isConnected) button.focus({preventScroll:true});
            }, {once:true});
            dialog.showModal();
            title.focus({preventScroll:true});
        },

        openOverviewDayEvent(button) {
            const dialog = button.closest('dialog');
            this._overviewReturnDate = dialog.dataset.calendarDate;
            dialog.close();
            this.navigateToProcess(button.dataset.moduleId, button.dataset.processId || null);
        },

        showOverviewMonth(offset) {
            this.overviewMonthOffset = offset;
            document.querySelectorAll('[data-month-choice]').forEach(button => {
                button.setAttribute('aria-pressed', String(Number(button.dataset.monthChoice) === offset));
            });
            document.querySelectorAll('[data-calendar-month]').forEach(month => {
                month.hidden = Number(month.dataset.calendarMonth) !== offset;
                if (!month.hidden) document.getElementById('overviewCalendarYear').textContent = month.dataset.year + '年';
            });
        },

        showOverviewSection(section) {
            this.overviewSection = section;
            document.querySelectorAll('[data-overview-section]').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.overviewSection === section));
            });
            document.querySelectorAll('[data-overview-pane]').forEach(pane => {
                pane.hidden = pane.dataset.overviewPane !== section;
            });
        },

        async updateOverviewNote(tabName, value) {
            try {
                if (!this.data.overviewNotes) this.data.overviewNotes = {};
                this.data.overviewNotes[tabName] = value;
                await this.save();
            } catch(e) { console.error(e); }
        },

        renderOverview() {
            try {
                const container = document.getElementById('mainContent');

                const allDepts = Array.isArray(this.data.depts) ? this.data.depts : [];
                const activeDepts = this.overviewFilterDepts && this.overviewFilterDepts.length > 0
                    ? allDepts.filter(d => this.overviewFilterDepts.includes(d))
                    : allDepts;

                let totalDepts = activeDepts.length;
                let totalModules = 0;
                let totalFlows = 0, sipocDone = 0, docsDrafting = 0, docsFinal = 0, docsPublished = 0;
                const serverDeptStats = this.data && this.data.deptStats && typeof this.data.deptStats === 'object' ? this.data.deptStats : {};
                const hasServerDeptStats = Object.keys(serverDeptStats).length > 0;

                const today = new Date();
                const currentYear = today.getFullYear();
                const currentMonth = today.getMonth();

                const deptStats = activeDepts.map(d => {
                    const s = serverDeptStats[d] || {};
                    return {
                        name: d,
                        modules: Number(s.modules || 0),
                        flows: Number(s.flows || 0),
                        sipoc: Number(s.sipoc || 0),
                        drafting: Number(s.drafting || 0),
                        final: Number(s.final || 0),
                        published: Number(s.published || 0),
                        l1: Number(s.l1 || 0),
                        l2: Number(s.l2 || 0),
                        l3: Number(s.l3 || 0),
                        l4: Number(s.l4 || 0),
                    };
                });
                const calEvents = [];
                let allTodos = [];
                const monthNames = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"];

                if (hasServerDeptStats) {
                    totalModules = deptStats.reduce((sum, item) => sum + item.modules, 0);
                    totalFlows = deptStats.reduce((sum, item) => sum + item.flows, 0);
                    sipocDone = deptStats.reduce((sum, item) => sum + item.sipoc, 0);
                    docsDrafting = deptStats.reduce((sum, item) => sum + item.drafting, 0);
                    docsFinal = deptStats.reduce((sum, item) => sum + item.final, 0);
                    docsPublished = deptStats.reduce((sum, item) => sum + item.published, 0);
                }

                // Server summaries supply totals; activity details and calendar events still come from the process records.
                if (Array.isArray(this.data.arch)) {
                    this.data.arch.forEach(m => {
                        if (!activeDepts.includes(m.dept)) return;
                        const dStat = !hasServerDeptStats && deptStats.find(d => d.name === m.dept);
                        if (dStat) {
                            dStat.modules++;
                            totalModules++;
                            if(m.level === 'L1') dStat.l1++;
                            else if(m.level === 'L2') dStat.l2++;
                            else if(m.level === 'L3') dStat.l3++;
                            else if(m.level === 'L4') dStat.l4++;
                        }

                        let archDateStr = m.archDate;
                        if (!archDateStr && Array.isArray(m.subs) && m.subs.length > 0) {
                            let earliestStr = null;
                            m.subs.forEach(s => {
                                const sd = s.dateId || s.startTime;
                                if (sd && (!earliestStr || sd < earliestStr)) earliestStr = sd;
                            });
                            if(earliestStr) {
                                const d = getLocalDate(earliestStr); d.setDate(d.getDate() - 1); archDateStr = formatLocalDate(d);
                            }
                        }
                        if(archDateStr) calEvents.push({ type: 'arch', dateStr: archDateStr, title: `[架构] ${m.l1}`, badge: '架构', dept: m.dept, moduleId: m.id });

                        if (Array.isArray(m.subs)) {
                            m.subs.forEach(s => {
                                if (!hasServerDeptStats) totalFlows++;
                                if(dStat) {
                                    dStat.flows++;
                                    if(s.level === 'L1') dStat.l1++;
                                    else if(s.level === 'L2') dStat.l2++;
                                    else if(s.level === 'L3') dStat.l3++;
                                    else if(s.level === 'L4') dStat.l4++;
                                }

                                const sDateIdStr = s.dateId || s.startTime;
                                if (sDateIdStr) {
                                    calEvents.push({ type: 'id', dateStr: sDateIdStr, title: `[识别] ${s.l2}`, badge: '识别', dept: m.dept, moduleId: m.id, processId: s.id });
                                }

                                const hasSipoc = s.sipoc && Array.isArray(s.sipoc.steps) && s.sipoc.steps.some(step => step.p && String(step.p).trim() !== '');
                                if (hasSipoc) {
                                    if (!hasServerDeptStats) sipocDone++;
                                    if(dStat) dStat.sipoc++;
                                    if (s.dateSipoc) calEvents.push({ type: 'sipoc', dateStr: s.dateSipoc, title: `[SIPOC] ${s.l2}`, badge: 'SIPOC', dept: m.dept, moduleId: m.id, processId: s.id });
                                } else {
                                    if (s.dateSipoc) calEvents.push({ type: 'sipoc', dateStr: s.dateSipoc, title: `计划 SIPOC: ${s.l2}`, badge: '计划', dept: m.dept, moduleId: m.id, processId: s.id });
                                }

                                if (s.status === '梳理中' || s.status === '已定稿' || s.status === '已发布') {
                                    if (!hasServerDeptStats) docsDrafting++;
                                    if(dStat) dStat.drafting++;
                                    if(s.status === '梳理中' && s.dateDoc) calEvents.push({ type: 'doc', dateStr: s.dateDoc, title: `📝编制: ${s.l2}`, badge: '编制', dept: m.dept, moduleId: m.id, processId: s.id });
                                }
                                
                                if (s.status === '已定稿' || s.status === '已发布') {
                                    if (!hasServerDeptStats) docsFinal++;
                                    if(dStat) dStat.final++;
                                    if (s.status === '已定稿' && s.dateDoc) {
                                        calEvents.push({ type: 'doc', dateStr: s.dateDoc, title: `✅ [定稿] ${s.l2}`, badge: '定稿', dept: m.dept, moduleId: m.id, processId: s.id });
                                    }
                                }

                                if (s.status === '已发布') {
                                    if (!hasServerDeptStats) docsPublished++;
                                    if(dStat) dStat.published++;
                                    if (s.dateFinal) {
                                        calEvents.push({ type: 'final', dateStr: s.dateFinal, title: `🚀 [发布] ${s.l2}`, badge: '发布', dept: m.dept, moduleId: m.id, processId: s.id });
                                    }
                                } else if (hasSipoc || s.status === '梳理中' || s.status === '已定稿') {
                                    if (s.dateFinal) calEvents.push({ type: 'final', dateStr: s.dateFinal, title: `计划发布: ${s.l2}`, badge: '计划', dept: m.dept, moduleId: m.id, processId: s.id });
                                }

                                if (Array.isArray(s.todos) && s.todos.length > 0) {
                                    s.todos.forEach(t => {
                                        allTodos.push({ dept: m.dept, moduleName: m.l1, processName: s.l2, moduleId: m.id, processId: s.id, ...t });
                                    });
                                }
                            });
                        }
                    });
                }

                if (!this.currentOverviewTab) this.currentOverviewTab = 'published';
                const metrics = [
                    ['depts', '覆盖部门', totalDepts, '个'], ['modules', '架构梳理', totalModules, '个'],
                    ['flows', '流程识别', totalFlows, '项'], ['sipoc', 'SIPOC 梳理', sipocDone, '项'],
                    ['drafting', '文件编制', docsDrafting, '份'], ['final', '内部定稿', docsFinal, '份'],
                    ['published', '正式发布', docsPublished, '份']
                ];
                const scopeHost = document.getElementById('overviewScopeHost');
                if (scopeHost) {
                    scopeHost.innerHTML = this.isSpecialAdmin() ? `
                        <details class="overview-scope" name="board-shell-menu" ontoggle="if (!this.open) this.querySelector('form').reset()">
                            <summary title="统计范围"><b>${this.overviewFilterDepts ? '已选 ' + activeDepts.length + ' 个部门' : '全部部门'}</b></summary>
                            <form onsubmit="event.preventDefault(); app.applyOverviewScope(this)" oninput="this.querySelector('[role=status]').textContent=''" onreset="this.querySelector('[role=status]').textContent=''">
                                <fieldset aria-label="统计部门">
                                    ${allDepts.map(d => `<label><input type="checkbox" name="dept" value="${escapeHTML(d)}" ${activeDepts.includes(d) ? 'checked' : ''}>${escapeHTML(d)}</label>`).join('')}
                                </fieldset>
                                <p role="status" class="overview-scope-error"></p>
                                <footer><button type="button" onclick="this.form.querySelectorAll('input').forEach(el => el.checked = true); this.form.querySelector('[role=status]').textContent=''">全选</button><button type="submit">应用</button></footer>
                            </form>
                        </details>` : '';
                }
                const tab = this.currentOverviewTab;
                const pending = tab === 'drafting' && this.overviewPendingOnly;
                const metricLabel = metrics.find(([key]) => key === tab)[1];
                const comparable = docsDrafting > 0 && docsPublished >= 0 && docsPublished <= docsDrafting;
                const share = comparable ? Math.round(100 * docsPublished / docsDrafting) : null;
                const stages = metrics.slice(4);
                const metricSymbols = {
                    depts:'<path d="M3 20h18M6 20V6l8-3v17m0-13h4v13M9 8v2m0 3v2"/>',
                    modules:'<path d="m12 4 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
                    flows:'<rect x="2.5" y="4" width="7" height="6" rx="1.5"/><rect x="14.5" y="14" width="7" height="6" rx="1.5"/><path d="M9.5 7h4a4 4 0 0 1 4 4v3"/>',
                    sipoc:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M8 9v11m5-6 2 2 3-4"/>'
                };
                const metricButton = ([key,label,count,unit], withChart = false) => `<button type="button" data-overview-metric="${key}" aria-pressed="${!pending && key === tab}" aria-controls="overviewChartDetails" onclick="app.switchOverviewTab('${key}')">
                    ${withChart ? '' : `<svg class="coverage-icon" viewBox="0 0 24 24" aria-hidden="true">${metricSymbols[key]}</svg>`}<span class="overview-metric-label">${label}</span>
                    ${withChart ? `<span class="overview-matrix-line">${renderFileMetricMatrix(activeDepts.length ? count : null, label+' '+count+' 份', '份', escapeHTML)}</span>` : ''}
                    <span class="overview-metric-value"><strong>${count}</strong><small>${unit}</small></span></button>`;
                const releaseCell = `<div class="overview-stage-intro">
                    <span class="overview-metric-label">专项文件发布率</span>
                    ${comparable ? `<button type="button" data-pending-files aria-label="查看待发布 ${docsDrafting-docsPublished} 份文件" aria-pressed="${!!pending}" aria-controls="overviewChartDetails" onclick="app.switchOverviewTab('drafting',true)">待发布 <strong>${docsDrafting - docsPublished}</strong> 份</button>` : ''}
                    <span class="overview-release-share" title="${docsPublished} 份已发布 / ${docsDrafting} 份已编制"><b>${share === null ? '—' : share}<small>${share === null ? '' : '%'}</small></b></span>
                    <div class="overview-matrix-line">${renderFileMetricMatrix(share, docsPublished+' 份已发布 / '+docsDrafting+' 份已编制，发布率 '+share+'%', '个百分点', escapeHTML)}</div>
                </div>`;
                const metricsHtml = `<section class="overview-metrics overview-stage-panel" aria-label="专项指标">
                    <div class="overview-metric-table">
                        ${metrics.slice(0,4).map((metric,index) => `<div class="overview-metric-pair">
                            ${index === 0 ? releaseCell : `<div class="overview-stage-chart overview-metric-grid">${metricButton(stages[index-1],true)}</div>`}
                            <div class="overview-coverage overview-metric-grid">${metricButton(metric)}</div>
                        </div>`).join('')}
                    </div>
                </section>`;
                const fileStage = ['drafting','final','published'].includes(tab);
                this.overviewRecords = [];
                const addRecord = (label, action, openLabel, facts, context = '', dept = '', extraSearch = '') => {
                    const index = this.overviewRecords.length;
                    const search = [label,context,dept,extraSearch].join(' ').toLocaleLowerCase();
                    this.overviewRecords.push({index,label,action,openLabel,context,dept,search,facts:facts.filter(([,v])=>v!=null && v!=='')});
                };
                const deptAction = name => `app.selectDept(${JSON.stringify(name)})`;
                for (const dept of activeDepts) {
                    if (tab === 'depts') {
                        const stats = deptStats.find(item=>item.name===dept);
                        addRecord(dept,deptAction(dept),'进入部门',[['业务模块',stats.modules],['流程',stats.flows],['正式发布',stats.published]],'',dept);
                        continue;
                    }
                    for (const m of this.data.arch || []) {
                        if (m.dept !== dept) continue;
                        const moduleId = JSON.stringify(m.id);
                        if (tab === 'modules') {
                            addRecord(m.l1,`app.navigateToProcess(${moduleId},null)`,'进入模块',[['归属部门',dept],['层级',m.level || 'L1'],['下级流程',m.subs?.length || 0]],'',dept);
                            continue;
                        }
                        for (const process of m.subs || []) {
                            const processId = JSON.stringify(process.id);
                            let action = `app.navigateToProcess(${moduleId},${processId})`;
                            let openLabel = '进入流程';
                            if (tab === 'sipoc') {
                                if (!process.sipoc?.steps?.some(step => String(step.p || '').trim())) continue;
                                if (this.isSpecialAdmin()) {
                                    action = `app.openModal('sipoc', {moduleId:${moduleId},pId:${processId}})`;
                                    openLabel = '查看 SIPOC';
                                } else {
                                    openLabel = '进入流程';
                                }
                            } else if (fileStage) {
                                const accepted = tab === 'drafting' ? ['梳理中','已定稿','已发布'] : tab === 'final' ? ['已定稿','已发布'] : ['已发布'];
                                if (!accepted.includes(process.status) || (pending && process.status === '已发布')) continue;
                            }
                            const packages = fileStage ? this.getDccFilePackages(process) : [];
                            if (tab === 'published' && packages.some(pkg => pkg.mainFiles?.length || pkg.attachments?.length)) {
                                action = `app.openPdfManager(${moduleId},${processId})`;
                                openLabel = '打开文件包';
                            }
                            const docNos = packages.map(pkg => pkg.docNo).filter(Boolean).join(' / ');
                            const names = packages.flatMap(pkg => (pkg.mainFiles || []).map(file => file.name)).filter(Boolean).join(' ');
                            const facts = [['归属部门',dept],['业务模块',m.l1],['层级',process.level || 'L3'],['状态',process.status],['文号',docNos]];
                            addRecord(process.l2,action,openLabel,facts,docNos || m.l1,dept,names);
                        }
                    }
                }

                const unit = {depts:'个流程',modules:'个模块',flows:'项流程',sipoc:'项',drafting:'份',final:'份',published:'份'}[tab];
                const value = dept => pending ? Math.max(0,dept.drafting - dept.published) : (tab === 'depts' ? dept.flows : dept[tab]) || 0;
                const ranked = [...deptStats].sort((a,b) => value(b) - value(a));
                const maxValue = Math.max(0, ...ranked.map(value));
                const total = ranked.reduce((sum,dept) => sum + value(dept),0);
                const asShare = ranked.length > 0 && ranked.length <= 6;
                const colors = ['var(--wb-accent)','#168695','var(--wb-blue-mid)','#666db1','#536b80','#74b8d0'];
                const colorOrder = allDepts.length <= colors.length ? allDepts : activeDepts;
                const deptColors = new Map(colorOrder.map((name,i) => [name,colors[i]]));
                let cumulative = 0;
                const arcs = asShare && total ? ranked.map(dept => {
                    const rate = 100 * value(dept) / total;
                    const start = cumulative;
                    cumulative += rate;
                    return rate ? `<circle data-ring-dept="${escapeHTML(dept.name)}" cx="60" cy="60" r="50" pathLength="100" stroke="${deptColors.get(dept.name)}" stroke-dasharray="${rate} ${100-rate}" stroke-dashoffset="${-start}" onclick="app.selectOverviewChartDept(this.dataset.ringDept)"><title>${escapeHTML(dept.name)} · ${value(dept)} ${unit} · ${Math.round(rate)}%</title></circle>` : '';
                }).join('') : '';
                const shareChart = asShare ? `<div class="overview-share-chart">
                    <svg viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(-90 60 60)" fill="none" stroke-width="13"><circle cx="60" cy="60" r="50" stroke="var(--wb-line)"/>${arcs}</g></svg>
                    <span class="overview-share-center" data-total="${total}" data-unit="${escapeHTML(unit)}"><b>${total}</b><small>${escapeHTML(unit)}</small></span>
                </div>` : '';
                const chart = ranked.map(dept => {
                    const n = value(dept);
                    const width = maxValue ? 100 * n / maxValue : 0;
                    const name = escapeHTML(dept.name);
                    return `<button type="button" class="overview-bar-row" data-count="${n}" data-chart-dept="${name}" aria-pressed="false" aria-controls="overviewChartDetails" onclick="app.selectOverviewChartDept(this.dataset.chartDept)">
                        ${asShare ? `<i class="overview-dept-key" style="background:${deptColors.get(dept.name)}" aria-hidden="true"></i>` : ''}<span class="overview-bar-name" title="${name}">${name}</span>
                        ${asShare ? '' : `<span class="overview-bar-track" aria-hidden="true"><i style="width:${width}%"></i></span>`}
                        <span class="overview-bar-value"><b>${n}</b> ${unit}</span>
                        ${tab === 'flows' ? `<small title="层级节点">L2 ${dept.l2} · L3 ${dept.l3} · L4 ${dept.l4}</small>` : ''}
                    </button>`;
                }).join('');
                const detailFilter = `<div class="overview-chart-filter" hidden><span>部门 · <strong></strong></span>
                    <button type="button" onclick="app.selectOverviewChartDept(null)">全部部门</button></div>`;
                const detailTitle = pending ? '待发布文件' : {depts:'覆盖部门',modules:'业务模块',flows:'已识别流程',sipoc:'已梳理 SIPOC',drafting:'编制文件',final:'定稿文件',published:'专项已发布文件'}[tab];
                const note = this.data.overviewNotes?.[tab] || '';
                const noteTool = !pending && (note || this.isSpecialAdmin()) ? `<details class="overview-note" name="board-shell-menu">
                    <summary aria-label="${metricLabel}备注" title="${metricLabel}备注"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14v11l-4 4H5zM15 19.5v-4h4M8 9h8m-8 3.5h6"/></svg></summary>
                    <div class="overview-note-popup">
                        <div><label for="overviewMetricNote">${metricLabel}备注</label><button type="button" onclick="const menu=this.closest('details');menu.open=false;menu.querySelector('summary').focus()">完成</button></div>
                        <textarea id="overviewMetricNote" aria-label="${metricLabel}备注" ${this.isSpecialAdmin() ? '' : 'readonly'} onchange="app.updateOverviewNote('${tab}', this.value)">${escapeHTML(note)}</textarea>
                    </div>
                </details>` : '';
                const analysis = this.overviewAnalysis || 'detail';
                const detailPanelHtml = `
                    <div class="overview-columns board-record-workspace" data-analysis="${analysis}">
                        <section class="overview-widget overview-records board-record-browser" data-analysis-pane="detail">
                            <header><div class="overview-widget-title"><h2 tabindex="-1">${detailTitle}</h2><span class="overview-result-count" role="status"></span></div>
                                <label class="overview-record-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input type="search" aria-label="搜索当前明细" placeholder="筛选当前列表" value="${escapeHTML(this.overviewSearch || '')}" oninput="app.filterOverviewRecords(this.value)"></label><div class="overview-pane-tools">${fileStage ? FileViews.control("board-overview","文件明细视图") : ""}<button type="button" class="overview-pane-link" data-overview-analysis="distribution" onclick="app.showOverviewAnalysis('distribution')">部门分布</button>${noteTool}</div></header>
                            ${detailFilter}<div class="overview-detail-list" id="overviewChartDetails" ${fileStage ? boardGridAttrs("board-overview") : ""}></div>
                            ${fileStage ? boardColumnFooter("board-overview") : ""}
                        </section>
                        <section class="overview-widget overview-distribution-pane board-record-inspector" data-analysis-pane="distribution">
                            <header><h2 tabindex="-1">${tab === 'depts' ? '各部门流程数' : '部门分布'}</h2><button type="button" class="overview-pane-link" data-overview-analysis="detail" aria-label="指标明细" onclick="app.showOverviewAnalysis('detail')">‹ 返回明细</button></header>
                            <div class="overview-dept-graphic ${asShare ? 'with-share-chart' : ''}">${shareChart}<div class="overview-distribution">${deptStats.length ? chart : '<p class="overview-empty">暂无部门</p>'}</div></div>
                        </section>
                        <section id="overviewRecordInspector" class="overview-widget overview-record-inspector board-record-inspector" aria-label="记录资料" hidden>
                            <header><h2></h2><button type="button" data-overview-back onclick="app.closeOverviewRecord()"><span class="overview-wide-back">‹ 部门分布</span><span class="overview-small-back">‹ 返回列表</span></button></header>
                            <dl></dl><button type="button" data-overview-open></button>
                        </section>
                    </div>`;

                const progressLabels = ['架构模块','流程','SIPOC','定稿','已发布'];
                const progressCells = values => values.map((value,index) => `<td data-label="${progressLabels[index]}">${value}</td>`).join('');
                const deptsTableHtml = `<table class="overview-progress-table">
                    <thead><tr>${['部门名称','架构模块 (L1)','流程总数 (L2–L4)','SIPOC 完成','内部已定稿','已正式发布'].map((label,i) => `<th scope="col" aria-label="${label}" title="${label}"><span class="wide-heading">${label}</span><span class="narrow-heading">${['部门',...progressLabels][i]}</span></th>`).join('')}</tr></thead>
                    <tbody>${deptStats.map(d => `<tr><td><button type="button" onclick="${escapeHTML(deptAction(d.name))}">${escapeHTML(d.name)}</button></td>${progressCells([d.modules,d.flows,d.sipoc,d.final,d.published])}</tr>`).join('') || '<tr><td colspan="6" class="overview-empty">暂无部门数据</td></tr>'}</tbody>
                    <tfoot><tr><td>合计</td>${progressCells([totalModules,totalFlows,sipocDone,docsFinal,docsPublished])}</tr></tfoot>
                </table>`;

                allTodos.sort((a, b) => {
                    if (a.done !== b.done) return a.done ? 1 : -1;
                    const dateA = String(a.dueDate || '');
                    const dateB = String(b.dueDate || '');
                    return dateA.localeCompare(dateB);
                });

                const deptTodosHtml = `<div class="overview-todo-grid">${activeDepts.map(name => {
                    const todos = allTodos.filter(todo => todo.dept === name);
                    if (!todos.length) return '';
                    const pending = todos.filter(todo => !todo.done).length;
                    const rows = todos.map(todo => {
                        const jump = `app.navigateToProcess(${JSON.stringify(todo.moduleId)},${JSON.stringify(todo.processId)})`;
                        return `<tr><td><button type="button" title="${escapeHTML([todo.moduleName,todo.processName].filter(Boolean).join(' / '))}" onclick="${escapeHTML(jump)}">${escapeHTML(todo.processName)}</button></td>
                            <td>${escapeHTML(todo.desc)}</td><td>${escapeHTML(todo.owner || '—')}</td><td>${escapeHTML(todo.dueDate || '—')}</td>
                            <td><span class="${todo.done ? 'closed' : 'pending'}">${todo.done ? '已闭环' : '待解决'}</span></td></tr>`;
                    }).join('');
                    return `<section class="dept-todo-card"><header><h3>${escapeHTML(name)}</h3><span>${pending ? pending + ' 项待办' : '已全部闭环'}</span></header>
                        <div class="overview-todo-table"><table><thead><tr>${['所属流程','问题描述','责任人','预计完成','状态'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
                }).join('')}</div>`;

                const todosHtml = allTodos.length ? deptTodosHtml : '<p class="overview-empty">暂无待办</p>';

                const calendarDays = new Map();
                for (const event of calEvents) {
                    if (!calendarDays.has(event.dateStr)) calendarDays.set(event.dateStr, []);
                    calendarDays.get(event.dateStr).push(event);
                }
                this._overviewCalendarDays = calendarDays;
                let calendarsHtml = '';
                const monthChoices = [];
                const shownMonth = this.overviewMonthOffset || 0;
                for (let i = -1; i <= 1; i++) {
                    const targetDate = new Date(currentYear, currentMonth + i, 1);
                    const tYear = targetDate.getFullYear(); const tMonth = targetDate.getMonth();
                    const daysInMonth = new Date(tYear, tMonth + 1, 0).getDate();
                    let startOffset = new Date(tYear, tMonth, 1).getDay(); startOffset = startOffset === 0 ? 6 : startOffset - 1; 

                    let gridHtml = '';
                    ['周一','周二','周三','周四','周五','周六','周日'].forEach(d => gridHtml += `<div class="mb-day-header">${d}</div>`);
                    for(let k=0; k<startOffset; k++) gridHtml += `<div class="mb-cell" style="background:#f8fafc;"></div>`;
                    
                    for(let day=1; day<=daysInMonth; day++) {
                        const dateStr = `${tYear}-${String(tMonth+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
                        const isToday = (dateStr === formatLocalDate(today));
                        const daysEvents = calendarDays.get(dateStr) || [];
                        
                        let cellClass = '';
                        if (daysEvents.length > 0) {
                            if (daysEvents.some(e => e.type === 'final' || e.type === 'pub')) cellClass = 'cell-final'; 
                            else if (daysEvents.some(e => e.type === 'doc')) cellClass = 'cell-doc';
                            else if (daysEvents.some(e => e.type === 'sipoc')) cellClass = 'cell-sipoc';
                            else if (daysEvents.some(e => e.type === 'arch')) cellClass = 'cell-arch';
                            else if (daysEvents.some(e => e.type === 'id')) cellClass = 'cell-id';
                        }

                        const dayNumber = `<span class="mb-day-num">${day}</span>`;
                        const dateTrigger = daysEvents.length ? `<button type="button" class="mb-event-count" data-calendar-date="${dateStr}"
                            aria-label="${dateStr}，${daysEvents.length} 个事件" aria-controls="overviewDayDialog" aria-haspopup="dialog"
                            onclick="app.openOverviewCalendarDay(this)">${dayNumber}<b>${daysEvents.length}</b></button>` : dayNumber;
                        const preview = daysEvents.slice(0,2).map(e => `<button type="button" class="mb-event ev-${e.type}"
                            title="${escapeHTML(e.title)} · ${escapeHTML(e.dept)}" aria-label="${escapeHTML(e.title)}，${escapeHTML(e.dept)}"
                            onclick="${escapeHTML(`app.navigateToProcess(${JSON.stringify(e.moduleId)},${JSON.stringify(e.processId ?? null)})`)}">${escapeHTML(e.title)}</button>`).join('');
                        gridHtml += `<div class="mb-cell ${isToday?'today':''} ${cellClass}">${dateTrigger}${preview}</div>`;
                    }
                    const label = `${tYear}年 ${monthNames[tMonth]}`;
                    const relative = ['上月','本月','下月'][i + 1];
                    monthChoices.push(`<button type="button" data-month-choice="${i}" aria-label="${relative} · ${label}" title="${relative} · ${label}" aria-pressed="${shownMonth === i}" onclick="app.showOverviewMonth(${i})">${tMonth + 1}月</button>`);
                    calendarsHtml += `<section class="month-block" data-calendar-month="${i}" data-year="${tYear}" ${shownMonth === i ? '' : 'hidden'} aria-label="${label}"><div class="mb-grid">${gridHtml}</div></section>`;
                }

                const finalCalendarHtml = `
                    <div class="calendar-section">
                        <div class="calendar-title">
                            <h4 class="mb-header" id="overviewCalendarYear">${new Date(currentYear,currentMonth+shownMonth,1).getFullYear()}年</h4>
                            <div class="overview-month-switch" role="group" aria-label="选择月份">${monthChoices.join('')}</div>
                            <div class="cal-legend">
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-arch" style="background:#8b5cf6"></span> 架构</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-id" style="background:#3b82f6"></span> 识别</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-sipoc" style="background:#f59e0b"></span> SIPOC</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-doc" style="background:#06b6d4"></span> 编制</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-final" style="background:#6366f1"></span> 定稿/发布</span>
                            </div>
                        </div>
                        <div class="quarter-grid">${calendarsHtml}</div>
                        <dialog id="overviewDayDialog" aria-labelledby="overviewDayTitle">
                            <header><h2 id="overviewDayTitle" tabindex="-1"></h2><button type="button" class="board-close" aria-label="关闭当日日程" onclick="this.closest('dialog').close()">×</button></header>
                            <div class="overview-day-events" tabindex="0" aria-label="当日事件"><ul></ul></div>
                        </dialog>
                    </div>
                `;

                const sections = [['progress','进度',deptsTableHtml],['todos','待办',todosHtml],['calendar','日历',finalCalendarHtml]];
                if (this._overviewReturnDate) {
                    const date = this._overviewReturnDate;
                    this._overviewReturnDate = null;
                    requestAnimationFrame(() => requestAnimationFrame(() => {
                        const trigger = container.querySelector(`button[data-calendar-date="${CSS.escape(date)}"]`);
                        if (trigger?.offsetWidth) trigger.focus({preventScroll:true});
                    }));
                }
                container.innerHTML = `<div class="overview-report">
                    ${metricsHtml}${detailPanelHtml}
                    <section class="overview-lower"><div class="overview-lower-heading"><h2>部门执行情况</h2><nav aria-label="进度、待办与日历">
                        ${sections.map(([key,title]) => `<button type="button" data-overview-section="${key}" aria-pressed="${key === this.overviewSection}" onclick="app.showOverviewSection('${key}')">${title}</button>`).join('')}
                    </nav></div>${sections.map(([key,,markup]) => `<div data-overview-pane="${key}" ${key === this.overviewSection ? '' : 'hidden'}>${markup}</div>`).join('')}</section>
                </div>`;
                if (fileStage) {
                    FileViews.layout(container,"board-overview","#overviewChartDetails");
                    FileViews.bindPager(container, "board-overview", () => this.filterOverviewRecords(this.overviewSearch || ''));
                }
                this.selectOverviewChartDept(this.overviewChartDept, true);

            } catch(e) {
                console.error("Overview render error:", e);
                document.getElementById('mainContent').innerHTML = `<div style="padding:50px; text-align:center; color:var(--danger); font-weight:bold;">渲染总览失败</div>`;
            }
        },

        findProcess(pId, moduleId) { 
            try {
                if(Array.isArray(this.data.arch)) {
                    for (let m of this.data.arch) { 
                        if (moduleId != null && String(m.id) !== String(moduleId)) continue;
                        if (Array.isArray(m.subs)) { 
                            let p = m.subs.find(s => String(s.id) === String(pId)); 
                            if (p) return p; 
                        } 
                    } 
                }
            } catch(e) { console.error(e); }
            return null; 
        },

        isSpecialAdmin() {
            return (
                (window.__specialSessionUser && window.__specialSessionUser.role === 'admin') ||
                (window.__currentUser && window.__currentUser.role === 'admin')
            );
        },

        currentModalAction: null, currentModalData: null,

        openModal(mode, data = {}) {
            try {
                const modal = document.getElementById('appModal');
                const title = document.getElementById('modalTitle');
                const body = document.getElementById('modalFormContainer');
                
                this.currentModalAction = mode; this.currentModalData = data;
                modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal'); body.style.display = 'block';
                modal.style.height = ['addProcess','editProcess','todo','sipoc'].includes(mode) ? 'fit-content' : 'auto';

                // 每次打开都还原 footer 到默认状态，防止 todo/sipoc 模式修改后污染后续调用
                document.getElementById('modalFooter').innerHTML = `
                    <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button>
                    <button class="btn btn-primary" id="modalSubmitBtn">保存</button>
                `;
                const btn = document.getElementById('modalSubmitBtn');
                btn.onclick = () => {
                    if ((mode === 'addPlan' || mode === 'editPlan') && [...body.querySelectorAll('[required]')].some(field => !field.reportValidity())) return;
                    this.handleModalSubmit();
                };

                let html = '';
                let sipocRows;
                if (mode === 'addDept') { title.innerText = "新增部门"; html = `<input type="text" id="inpName" class="form-input" placeholder="输入部门名称">`; } 
                else if (mode === 'addL1' || mode === 'editL1') {
                    title.innerText = mode === 'addL1' ? "新增业务模块" : "编辑业务模块"; 
                    let mName = "", mDate = formatLocalDate(new Date()), mLevel = "L1";
                    if (mode === 'editL1') { 
                        const m = this.data.arch.find(a => String(a.id) === String(data.moduleId)); 
                        mName = m.l1; 
                        if(m.archDate) mDate = m.archDate;
                        if(m.level) mLevel = m.level;
                    }
                    html = `
                        <div class="form-group"><label class="form-label" for="inpName">模块名称</label><input type="text" id="inpName" class="form-input" value="${escapeHTML(mName)}"></div>
                        <div class="form-group"><label class="form-label" for="inpLevel">模块文件层级</label>
                            <select id="inpLevel" class="form-select">
                                <option value="L1" ${mLevel==='L1'?'selected':''}>L1 (架构手册)</option>
                                <option value="L2" ${mLevel==='L2'?'selected':''}>L2 (程序文件)</option>
                                <option value="L3" ${mLevel==='L3'?'selected':''}>L3 (作业指导书)</option>
                                <option value="L4" ${mLevel==='L4'?'selected':''}>L4 (表单/记录)</option>
                            </select>
                        </div>
                        <div class="form-group"><label class="form-label" for="inpArchDate">架构确认日期</label><input type="date" id="inpArchDate" class="form-input" value="${escapeHTML(mDate)}"></div>
                    `;
                } 
                else if (mode === 'addProcess' || mode === 'editProcess') {
                    title.innerText = mode === 'addProcess' ? "新增流程" : "编辑流程属性";
                    const def = mode === 'addProcess'
                        ? { l2:'', level:'L3', status:'未开始', progress:0, ...getDefaultDates() }
                        : this.data.arch.find(m => String(m.id) === String(data.moduleId)).subs.find(p => String(p.id) === String(data.pId));
                    const dateInput = ({key,input,label}) => `<div class="form-group"><label class="form-label" for="${input}">${label}</label><input type="date" id="${input}" class="form-input" value="${escapeHTML(processMilestoneDate(def,key))}"></div>`;
                    const dateRows = [processMilestones.slice(0,2), processMilestones.slice(2)]
                        .map(pair => `<div class="structure-form-pair">${pair.map(dateInput).join('')}</div>`).join('');
                    html = `
                        <section class="dept-process-settings"><div class="form-group"><label class="form-label" for="inpName">流程名称</label><input type="text" id="inpName" class="form-input" value="${escapeHTML(def.l2)}"></div>
                        <div class="structure-form-pair">
                            <div class="form-group"><label class="form-label" for="inpLevel">文件层级</label>
                                <select id="inpLevel" class="form-select">
                                    <option value="L1" ${def.level==='L1'?'selected':''}>L1 (架构手册)</option>
                                    <option value="L2" ${def.level==='L2'?'selected':''}>L2 (程序文件)</option>
                                    <option value="L3" ${def.level==='L3'?'selected':''}>L3 (作业指导书)</option>
                                    <option value="L4" ${def.level==='L4'?'selected':''}>L4 (表单/记录)</option>
                                </select>
                            </div>
                            <div class="form-group"><label class="form-label" for="inpStatus">当前状态</label>
                                <select id="inpStatus" class="form-select">
                                    <option value="未开始" ${def.status==='未开始'?'selected':''}>未开始</option>
                                    <option value="梳理中" ${def.status==='梳理中'?'selected':''}>梳理中</option>
                                    <option value="已定稿" ${def.status==='已定稿'?'selected':''}>已定稿</option>
                                    <option value="已发布" ${def.status==='已发布'?'selected':''}>已发布</option>
                                </select>
                            </div>
                        </div>
                        <div class="dept-edit-progress"><label class="form-label" for="inpProg">整体进度</label><div><progress aria-label="整体进度" max="100" value="${escapeHTML(def.progress)}"></progress><input type="number" id="inpProg" class="form-input" min="0" max="100" value="${escapeHTML(def.progress)}" oninput="this.previousElementSibling.value=this.value"><span>%</span></div></div></section>
                        <section class="structure-milestones"><h4>里程碑日期 <small>同步至日历</small></h4>${dateRows}</section>
                    `;
                }
                else if (mode === 'todo') {
                    modal.classList.add('guide-modal'); const p = this.findProcess(data.pId,data.moduleId);
                    title.textContent = `流程待办 · ${p.l2}`;
                    html = `
                        <section class="structure-todo-entry"><div class="form-group"><label class="form-label" for="newTodoDesc">待办事项（必填）</label><input type="text" id="newTodoDesc" class="form-input" placeholder="填写待处理的问题" onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><div class="form-group"><label class="form-label" for="newTodoOwner">责任人</label><input type="text" id="newTodoOwner" class="form-input" placeholder="填写姓名" onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><div class="form-group"><label class="form-label" for="newTodoDate">预计完成时间</label><input type="date" id="newTodoDate" class="form-input" onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><div class="form-group"><label class="form-label" for="newTodoProgress">当前进度</label><input type="text" id="newTodoProgress" class="form-input" placeholder="如 50%" onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><button class="btn btn-primary" onclick="app.addTodo('${p.id}')">添加待办</button></section>
                        <h3 class="dept-form-title">待办清单</h3><div id="todoListContainer">${this.generateTodoHtml(p)}</div>
                    `;
                    document.getElementById('modalFooter').innerHTML = `<button class="btn btn-primary" onclick="document.getElementById('appModal').close()">关闭</button>`;
                } 
                else if (mode === 'sipoc') {
                    modal.classList.add('wide-modal'); const m = this.data.arch.find(a => String(a.id) === String(data.moduleId)); const p = m.subs.find(s => String(s.id) === String(data.pId));
                    const savedSteps = p.sipoc?.steps;
                    sipocRows = Array.isArray(savedSteps) && savedSteps.length ? savedSteps : [{}];
                    
                    const safeMeta = p.sipoc && p.sipoc.meta ? p.sipoc.meta : {};

                    title.textContent = `SIPOC · ${p.l2}`; body.style.display = 'flex';
                    html = `
                        <div class="sipoc-modal-layout">
                            <h4>过程定义</h4>
                            <div class="meta-bar">
                                ${sipocMetaFields.map(({key,label,input,hint}) => `<label class="meta-item"><span class="meta-label">${label}</span><input type="text" class="meta-input" id="${input}" value="${escapeHTML(safeMeta[key] ?? '')}" placeholder="${hint}"></label>`).join('')}
                            </div>
                            
                            <div class="structure-section-tools"><h4>步骤</h4>${this.contextActions('SIPOC 工具', `
                                <button type="button" onclick="app.addSipocRow()">新增步骤</button>
                                <button type="button" onclick="openGuide()">填写规范</button>`, 'structure-modal-tools')}</div>
                            <div class="sipoc-table-wrapper">
                                <table class="sipoc-table" id="sipocTable">
                                    <thead>
                                        <tr>
                                            <th>供方 (S)<span class="th-help-icon" title="谁提供输入物？通常是上游岗位或部门。">?<div class="th-tooltip">谁提供输入物？通常是上游岗位或部门。</div></span></th>
                                            <th>输入 (I)<span class="th-help-icon" title="必须是带状态的实体名词，如‘已签字订单’。">?<div class="th-tooltip">必须是带状态的实体名词。如“已签字订单”。</div></span></th>
                                            <th>输入要求<span class="th-help-icon" title="对输入物的质量要求，不达标则无法开展下一步。">?<div class="th-tooltip">对输入物的质量要求，不达标则无法开展下一步。</div></span></th>
                                            <th>步骤 (P)<span class="th-help-icon" title="核心动作！必须是‘动宾结构’。如：核对单据。">?<div class="th-tooltip">核心动作！必须是“动宾结构”。如：核对单据。</div></span></th>
                                            <th>动作描述</th>
                                            <th>控制依据<span class="th-help-icon" title="如何保证做对？必须是客观事物：如SOP标准、防呆治具。">?<div class="th-tooltip">如何保证做对？必须是客观事物：如SOP标准、防呆治具。</div></span></th>
                                            <th>责任人</th>
                                            <th>记录/证据<span class="th-help-icon" title="做完留下的痕迹。如：检验报告、系统审批日志。">?<div class="th-tooltip">做完留下的痕迹。如：检验报告、系统审批日志。</div></span></th>
                                            <th>输出 (O)<span class="th-help-icon" title="这一步产出了什么实体结果？将作为下游的输入。">?<div class="th-tooltip">这一步产出了什么实体结果？将作为下游的输入。</div></span></th>
                                            <th>输出要求</th>
                                            <th>客户 (C)<span class="th-help-icon" title="谁接收你的输出物？下游岗位/部门。">?<div class="th-tooltip">谁接收你的输出物？下游岗位/部门。</div></span></th>
                                            <th>操作</th>
                                        </tr>
                                    </thead>
                                    <tbody id="sipocTbody"></tbody>
                                </table>
                            </div>

                        </div>
                    `;

                }
                else if (mode === 'planFilters') {
                    const scope = this.getPlanListFilters();
                    const count = Object.values(scope).filter(Boolean).length;
                    title.textContent = '筛选计划';
                    modal.style.height = 'fit-content';
                    html = `<form class="wp-filter-sheet" id="planFilterSheet" onsubmit="return false" onchange="app.updatePlanFilterPreview(this)">
                        <div class="wp-sheet-fields">${this.renderPlanFilterFields(scope)}</div>
                        <div class="wp-sheet-summary"><button class="wp-link" type="button" onclick="for(const field of this.form.elements) if(field.name) field.value=''; app.updatePlanFilterPreview(this.form)">清除全部</button>
                            <output aria-live="polite">${count} 项条件 · ${this.getFilteredPlans().length} 条计划</output></div>
                    </form>`;
                    document.getElementById('modalFooter').innerHTML = `
                        <button type="button" class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button>
                        <button type="button" class="btn btn-primary" onclick="app.applyPlanListFilters(document.getElementById('planFilterSheet')); document.getElementById('appModal').close()">应用</button>`;
                    modal.addEventListener('close', () => {
                        if (modal.open) return;
                        document.querySelector('.wp-filter-trigger')?.focus({ preventScroll: true });
                    }, { once: true });
                }
                else if (mode === 'planDetail') {
                    const plan = (this.data.plans || []).find(item => String(item.id) === String(data));
                    if (!plan) return;
                    title.textContent = '计划详情';
                    html = this.renderPlanDetails(plan);
                    document.getElementById('modalFooter').innerHTML = `
                        <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">返回${this.currentViewType === 'planDashboard' ? '看板' : '清单'}</button>`;
                }
                else if (mode === 'addPlan' || mode === 'editPlan') {
                    const fromDetail = !!body.querySelector('.wp-detail') && modal.open;
                    const fromInspector = mode === 'editPlan' && this.currentViewType === 'plan' && this._selectedPlanId === String(data) && !modal.open;
                    if (fromInspector) {
                        const back = document.querySelector('#modalFooter .btn-outline');
                        back.textContent = '返回详情';
                        back.onclick = () => modal.close();
                        modal.addEventListener('close', () => {
                            const target = document.querySelector('#wpPlanInspector .wp-list-tools summary');
                            if (target?.offsetWidth) target.focus({preventScroll:true});
                        }, {once:true});
                    }
                    if (fromDetail) {
                        document.querySelector('#modalFooter .btn-outline').onclick = () => this.openModal('planDetail', data);
                        document.querySelector('#modalFooter .btn-outline').textContent = '返回详情';
                    }
                    title.innerText = mode === 'addPlan' ? "新增月度梳理计划" : "编辑月度计划"; 
                    let p = { month: this.currentPlanMonth || formatLocalDate(new Date()).slice(0, 7), dept: this.currentPlanDept || this.data.depts[0] || '', fileName: '', content: '', currentStatus: '未开始' };
                    if (mode === 'editPlan') {
                        const existingPlan = this.data.plans.find(x => String(x.id) === String(data));
                        if (existingPlan) p = { ...existingPlan };
                    }
                    const selected = (value, current) => String(value || '') === String(current || '') ? 'selected' : '';
                    const textValue = (keys, fallback = '') => escapeHTML(this.planValue(p, keys, fallback));
                    const planStatus = this.getPlanStatus(p);
                    html = `
                        <section class="plan-form-section">
                            <h3 class="plan-form-title">基本信息</h3>
                            <div class="plan-form-grid">
                                <div class="form-group"><label for="inpPlanMonth" class="form-label">计划月份</label><input type="month" id="inpPlanMonth" required class="form-input" value="${textValue(['month','planMonth'])}"></div>
                                <div class="form-group"><label for="inpPlanDept" class="form-label">责任部门</label>
                            <select id="inpPlanDept" required class="form-select">
                                ${this.data.depts.map(d => `<option value="${escapeHTML(d)}" ${p.dept === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}
                            </select>
                                </div>
                                <div class="form-group"><label for="inpPlanFileName" class="form-label">文件名称</label><input type="text" id="inpPlanFileName" required pattern=".*\\S.*" class="form-input" value="${textValue(['fileName','content'])}" placeholder="如：供应商管理程序"></div>
                                <div class="form-group"><label for="inpPlanFileType" class="form-label">文件类型</label><input type="text" id="inpPlanFileType" class="form-input" value="${textValue(['fileType'])}" placeholder="程序文件 / 指导书 / 表单"></div>
                                <div class="form-group"><label for="inpPlanChangeType" class="form-label">新建/修订</label>
                                    <select id="inpPlanChangeType" class="form-select">
                                        <option value="">未选择</option>
                                        <option value="新建" ${selected('新建', p.changeType)}>新建</option>
                                        <option value="修订" ${selected('修订', p.changeType)}>修订</option>
                                    </select>
                                </div>
                                <div class="form-group"><label for="inpPlanOwner" class="form-label">责任人</label><input type="text" id="inpPlanOwner" class="form-input" value="${textValue(['owner','responsible'])}" placeholder="责任人"></div>
                                <div class="form-group"><label for="inpPlanPriority" class="form-label">优先级</label>
                                    <select id="inpPlanPriority" class="form-select">
                                        <option value="">未设置</option>
                                        ${[...new Set(['高','中','低',p.priority].filter(Boolean))].map(v => `<option value="${v}" ${selected(v, p.priority)}>${v}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="form-group"><label for="inpPlanReason" class="form-label">梳理原因</label><textarea id="inpPlanReason" class="form-input" rows="2">${textValue(['reason'])}</textarea></div>
                            <div class="form-group"><label for="inpPlanCurrentSituation" class="form-label">现状 / 问题</label><textarea id="inpPlanCurrentSituation" class="form-input" rows="2">${textValue(['currentSituation','situation'])}</textarea></div>
                        </section>
                        <section class="plan-form-section">
                            <h3 class="plan-form-title">节点日期</h3>
                            <div class="plan-node-grid">
                                <label>初稿计划<input type="date" id="inpPlanDraftDue" class="form-input" value="${textValue(['draftDue','dateSipoc'])}"></label>
                                <label>初稿实际<input type="date" id="inpPlanDraftActual" class="form-input" value="${textValue(['draftActual','actSipoc'])}"></label>
                                <label>评审计划<input type="date" id="inpPlanReviewDue" class="form-input" value="${textValue(['reviewDue','dateDoc'])}"></label>
                                <label>评审实际<input type="date" id="inpPlanReviewActual" class="form-input" value="${textValue(['reviewActual','actDoc'])}"></label>
                                <label>发文计划<input type="date" id="inpPlanReleaseDue" class="form-input" value="${textValue(['releaseDue','datePub','dateFinal'])}"></label>
                                <label>发文实际<input type="date" id="inpPlanReleaseActual" class="form-input" value="${textValue(['releaseActual','actPub','actFinal'])}"></label>
                                <label>培训计划<input type="date" id="inpPlanTrainingDue" class="form-input" value="${textValue(['trainingPlanDate','trainingDueDate'])}"></label>
                                <label>培训实际<input type="date" id="inpPlanTrainingActual" class="form-input" value="${textValue(['trainingActual','trainingDoneAt','trainingDue'])}"></label>
                                <label>可稽核计划<input type="date" id="inpPlanAuditDue" class="form-input" value="${textValue(['auditDue','auditDueDate','auditPlanDate'])}"></label>
                                <label>可稽核实际<input type="date" id="inpPlanAuditActual" class="form-input" value="${textValue(['auditActual','auditableDoneAt','auditReadyDate'])}"></label>
                            </div>
                        </section>
                        <section class="plan-form-section">
                            <h3 class="plan-form-title">协助与进展</h3>
                            <div class="plan-form-grid">
                                <div class="form-group"><label for="inpPlanNeedHelp" class="form-label">是否需体系协助</label><input type="text" id="inpPlanNeedHelp" class="form-input" value="${textValue(['needHelp'])}" placeholder="是 / 否"></div>
                                <div class="form-group"><label for="inpPlanHelpMethod" class="form-label">协助方式</label><input type="text" id="inpPlanHelpMethod" class="form-input" value="${textValue(['helpMethod'])}"></div>
                                <div class="form-group"><label for="inpPlanRecordStatus" class="form-label">配套记录/表单状态</label><input type="text" id="inpPlanRecordStatus" class="form-input" value="${textValue(['recordStatus'])}"></div>
                                <div class="form-group"><label for="inpPlanRelated" class="form-label">关联流程/系统</label><input type="text" id="inpPlanRelated" class="form-input" value="${textValue(['relatedProcess'])}"></div>
                                <div class="form-group"><label for="inpPlanStatus" class="form-label">当前状态</label>
                                    <select id="inpPlanStatus" class="form-select">
                                        ${[...new Set(['未开始','进行中','已延误','已完成','已取消',planStatus])].map(v => `<option value="${v}" ${selected(v, planStatus)}>${v}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="form-group"><label for="inpPlanRemark" class="form-label">备注</label><textarea id="inpPlanRemark" class="form-input" rows="2">${textValue(['remark','Remark'])}</textarea></div>
                        </section>
                    `;
                }

                body.innerHTML = html;
                if (sipocRows) {
                    const tbody = body.querySelector('#sipocTbody');
                    for (const row of sipocRows) tbody.appendChild(this.createSipocRow(row));
                }
                modal.showModal();
            } catch (err) {
                console.error(err);
                showToast("打开面板失败", "error");
            }
        },

        generateTodoHtml(p) {
            if (!p.todos?.length) return '<div class="structure-empty">暂无待办事项</div>';
            const fields = [
                {key:'desc',label:'待办事项描述'}, {key:'owner',label:'责任人'},
                {key:'dueDate',label:'预计完成日期',type:'date'}, {key:'progress',label:'当前进度'}
            ];
            const pid = escapeHTML(p.id);
            const rows = p.todos.map(t => {
                const id = escapeHTML(t.id);
                return `<tr class="${t.done ? 'is-done' : ''}">
                    <td data-label="已完成"><label><input aria-label="已完成" type="checkbox" ${t.done ? 'checked' : ''} data-pid="${pid}" data-id="${id}" onchange="app.toggleTodo(this.dataset.pid,this.dataset.id,this.checked)"></label></td>
                    ${fields.map(f => `<td data-label="${f.label}"><input type="${f.type || 'text'}" value="${escapeHTML(t[f.key] || '')}" aria-label="${f.label}" placeholder="${f.label}" data-pid="${pid}" data-id="${id}" data-field="${f.key}" onchange="app.updateTodoField(this.dataset.pid,this.dataset.id,this.dataset.field,this.value)" ${t.done ? 'disabled' : ''}></td>`).join('')}
                    <td><button type="button" class="structure-text-action" aria-label="删除待办" title="删除待办" data-pid="${pid}" data-id="${id}" onclick="app.deleteTodo(this.dataset.pid,this.dataset.id)"><svg class="board-icon" aria-hidden="true"><use href="#bi-trash"/></svg></button></td>
                </tr>`;
            }).join('');
            return `<table class="structure-todo-table"><thead><tr><th>完成</th>${fields.map(f => `<th>${f.label}</th>`).join('')}<th>操作</th></tr></thead><tbody>${rows}</tbody></table>`;
        },

        async addTodo(pId) {
            try {
                const descInp = document.getElementById('newTodoDesc'); const ownerInp = document.getElementById('newTodoOwner'); const dateInp = document.getElementById('newTodoDate'); const progInp = document.getElementById('newTodoProgress');
                const desc = descInp.value.trim(); const owner = ownerInp.value.trim(); const dueDate = dateInp.value; const progress = progInp.value.trim();
                if (!desc) return showToast("请输入待办问题描述", "error");
                const p = this.findProcess(pId,this.currentModalData?.moduleId); if (!p) return; if (!Array.isArray(p.todos)) p.todos = [];
                p.todos.push({ id: Date.now(), desc, owner, dueDate, progress, done: false }); 
                await this.save();
                descInp.value = ''; ownerInp.value = ''; dateInp.value = ''; progInp.value = '';
                document.getElementById('todoListContainer').innerHTML = this.generateTodoHtml(p); this.reRenderCurrentView(); 
            } catch(e) { console.error(e); }
        },
        async updateTodoField(pId, todoId, field, val) {
            try {
                const p = this.findProcess(pId,this.currentModalData?.moduleId); 
                if (!p || !Array.isArray(p.todos)) return; 
                const t = p.todos.find(x => String(x.id) === String(todoId)); 
                if (t) { t[field] = val.trim(); await this.save(); showToast("已自动保存修改"); this.reRenderCurrentView(); } 
            } catch(e) { console.error(e); }
        },
        async toggleTodo(pId, todoId, isDone) { 
            try {
                const p = this.findProcess(pId,this.currentModalData?.moduleId); 
                if (!p || !Array.isArray(p.todos)) return; 
                const t = p.todos.find(x => String(x.id) === String(todoId)); 
                if (t) { t.done = isDone; await this.save(); document.getElementById('todoListContainer').innerHTML = this.generateTodoHtml(p); this.reRenderCurrentView(); } 
            } catch(e) { console.error(e); }
        },
        deleteTodo(pId, todoId) { 
            customConfirm("删除待办", "确定要删除这条遗留待办事项吗？此操作不可恢复。", async () => {
                try {
                    const p = this.findProcess(pId,this.currentModalData?.moduleId); if (!p || !Array.isArray(p.todos)) return; 
                    p.todos = p.todos.filter(x => String(x.id) !== String(todoId)); 
                    await this.save(); document.getElementById('todoListContainer').innerHTML = this.generateTodoHtml(p); this.reRenderCurrentView(); showToast("待办已删除");
                } catch(e) { console.error(e); }
            });
        },

        createSipocRow(data = {}) {
            const tr = document.createElement('tr'); tr.className = 'sipoc-row';
            tr.innerHTML = `${sipocStepFields.map(({key,label,hint}) =>
                `<td data-label="${label}"><textarea aria-label="${label}" name="${key}" placeholder="${hint}">${escapeHTML(data?.[key] ?? '')}</textarea></td>`).join('')}
                <td><button type="button" class="structure-text-action" aria-label="删除本步骤" title="删除本步骤" onclick="app.deleteSipocRow(this)"><svg class="board-icon" aria-hidden="true"><use href="#bi-trash"/></svg></button></td>
            `;
            return tr;
        },
        addSipocRow() {
            const row = this.createSipocRow();
            document.getElementById('sipocTbody').append(row);
            row.querySelector('textarea').focus();
        },
        deleteSipocRow(btn) {
            const row = btn.closest('tr');
            const next = (row.nextElementSibling || row.previousElementSibling)?.querySelector('.structure-text-action')
                || document.querySelector('.sipoc-modal-layout .board-context-trigger');
            row.remove();
            next?.focus();
        },
        
        async handleModalSubmit() {
            try {
                const mode = this.currentModalAction; const data = this.currentModalData;
                if (mode === 'addDept') {
                    const name = document.getElementById('inpName').value.trim(); 
                    if(name) { this.data.depts.push(name); await this.save(); this.renderNav(); }
                } else if (mode === 'addL1' || mode === 'editL1') {
                    const name = document.getElementById('inpName').value.trim(); const aDate = document.getElementById('inpArchDate').value; const mLevel = document.getElementById('inpLevel').value;
                    if(!name) { showToast("请输入模块名称", "error"); return; }
                    if (mode === 'addL1') { this.data.arch.push({ id: Date.now(), dept: this.currentDept, l1: name, archDate: aDate, level: mLevel, subs: [] }); showToast("模块添加成功");}
                    else { const m = this.data.arch.find(a => String(a.id) === String(data.moduleId)); if (m) { m.l1 = name; m.archDate = aDate; m.level = mLevel; showToast("模块修改成功");} }
                    await this.save(); this.renderDeptView();
                } else if (mode === 'addProcess' || mode === 'editProcess') {
                    const name = document.getElementById('inpName').value.trim(); 
                    if(!name) { showToast("请输入流程名称", "error"); return; }
                    const newData = { l2: name, level: document.getElementById('inpLevel').value, status: document.getElementById('inpStatus').value, ...Object.fromEntries(processMilestones.map(({key,input}) => [key,document.getElementById(input).value])), progress: parseInt(document.getElementById('inpProg').value) || 0 };
                    const moduleIdx = this.data.arch.findIndex(a => String(a.id) === String(data.moduleId)); 
                    if (moduleIdx === -1) return;
                    if (mode === 'addProcess') { newData.id = Date.now(); newData.sipoc = {}; newData.todos = []; if (!Array.isArray(this.data.arch[moduleIdx].subs)) this.data.arch[moduleIdx].subs = []; this.data.arch[moduleIdx].subs.push(newData); } 
                    else {
                        const existing = this.data.arch[moduleIdx].subs.find(s => String(s.id) === String(data.pId));
                        if (existing) {
                            if ('startTime' in existing) existing.startTime = newData.dateId;
                            Object.assign(existing, newData);
                        }
                    }
                    await this.save(); this.renderDeptView(); showToast("保存成功");
                } else if (mode === 'sipoc') {
                    const metaOwnerEl = document.getElementById('metaOwner'); 
                    if (metaOwnerEl) {
                        const meta = { owner: metaOwnerEl.value, start: document.getElementById('metaStart').value, end: document.getElementById('metaEnd').value, kpi: document.getElementById('metaKpi').value, iso: document.getElementById('metaIso').value };
                        const steps = []; document.querySelectorAll('#sipocTbody tr').forEach(row => { const step = {}; row.querySelectorAll('textarea').forEach(input => step[input.name] = input.value.trim()); steps.push(step); });
                        const mIdx = this.data.arch.findIndex(a => String(a.id) === String(data.moduleId)); const sIdx = this.data.arch[mIdx].subs.findIndex(s => String(s.id) === String(data.pId));
                        if (sIdx !== -1) { 
                            const validSteps = steps.filter(step => step.p && String(step.p).trim() !== '');
                            this.data.arch[mIdx].subs[sIdx].sipoc = { meta, steps }; 
                            if(this.data.arch[mIdx].subs[sIdx].status === '未开始' && validSteps.length > 0) {
                                this.data.arch[mIdx].subs[sIdx].status = '梳理中';
                            }
                            await this.save(); this.renderDeptView(); showToast("SIPOC 保存成功");
                        }
                    }
                } else if (mode === 'addPlan' || mode === 'editPlan') {
                    const read = (id) => (document.getElementById(id)?.value || '').trim();
                    const month = document.getElementById('inpPlanMonth').value;
                    const dept = document.getElementById('inpPlanDept').value;
                    const fileName = read('inpPlanFileName');
                    if (!month || !dept || !fileName) { showToast("月份、部门和文件名称必填！", "error"); return; }
                    const nowIso = new Date().toISOString();
                    const existingForEdit = mode === 'editPlan'
                        ? this.data.plans.find(x => String(x.id) === String(data))
                        : null;
                    
                    const pData = {
                        month,
                        planMonth: month,
                        dept,
                        fileName,
                        content: fileName,
                        fileType: read('inpPlanFileType'),
                        changeType: read('inpPlanChangeType'),
                        reason: read('inpPlanReason'),
                        currentSituation: read('inpPlanCurrentSituation'),
                        owner: read('inpPlanOwner'),
                        needHelp: read('inpPlanNeedHelp'),
                        helpMethod: read('inpPlanHelpMethod'),
                        priority: read('inpPlanPriority'),
                        draftDue: read('inpPlanDraftDue'),
                        draftActual: read('inpPlanDraftActual'),
                        reviewDue: read('inpPlanReviewDue'),
                        reviewActual: read('inpPlanReviewActual'),
                        releaseDue: read('inpPlanReleaseDue'),
                        releaseActual: read('inpPlanReleaseActual'),
                        trainingPlanDate: read('inpPlanTrainingDue'),
                        trainingDueDate: read('inpPlanTrainingDue'),
                        trainingActual: read('inpPlanTrainingActual'),
                        trainingDoneAt: read('inpPlanTrainingActual'),
                        trainingDue: read('inpPlanTrainingActual'),
                        auditDue: read('inpPlanAuditDue'),
                        auditDueDate: read('inpPlanAuditDue'),
                        auditActual: read('inpPlanAuditActual'),
                        auditableDoneAt: read('inpPlanAuditActual'),
                        auditReadyDate: read('inpPlanAuditActual'),
                        recordStatus: read('inpPlanRecordStatus'),
                        relatedProcess: read('inpPlanRelated'),
                        currentStatus: read('inpPlanStatus'),
                        status: read('inpPlanStatus'),
                        remark: read('inpPlanRemark'),
                        dateSipoc: read('inpPlanDraftDue'),
                        actSipoc: read('inpPlanDraftActual'),
                        dateDoc: read('inpPlanReviewDue'),
                        actDoc: read('inpPlanReviewActual'),
                        dateFinal: read('inpPlanReleaseDue'),
                        actFinal: read('inpPlanReleaseActual'),
                        datePub: read('inpPlanReleaseDue'),
                        actPub: read('inpPlanReleaseActual'),
                        createdAt: existingForEdit?.createdAt || existingForEdit?.submittedAt || nowIso,
                        submittedAt: existingForEdit?.submittedAt || existingForEdit?.createdAt || nowIso,
                        updatedAt: nowIso,
                    };
                    
                    if (mode === 'addPlan') {
                        pData.id = Date.now();
                        this.data.plans.push(pData);
                        showToast("执行计划已添加");
                    } else {
                        const idx = this.data.plans.findIndex(x => String(x.id) === String(data));
                        if (idx !== -1) this.data.plans[idx] = { ...this.data.plans[idx], ...pData };
                        showToast("计划进度已更新");
                    }
                    await this.save();
                    if (this.currentViewType === 'planDashboard') this.renderPlanDashboardPage();
                    else this.renderPlanView();
                }
            } catch(e) {
                console.error("Submit Error:", e);
                showToast("保存时发生错误，请重试", "error");
            } finally {
                document.getElementById('appModal').close();
            }
        },
        
        deleteDept(idx) {
            return this.removeOrgUnit(this.data.depts[idx]);
        },
        deleteModule(mid) { customConfirm("删除模块", `确定删除「${this.data.arch.find(m => String(m.id) === String(mid))?.l1 || '此业务模块'}」及其流程吗？`, async () => { try { this.data.arch = this.data.arch.filter(a => String(a.id) !== String(mid)); await this.save(); this.renderDeptView(); } catch(e){} }); },
        deleteProcess(mid, pid) { customConfirm("删除流程", `确定删除「${this.findProcess(pid,mid)?.l2 || '此流程文件'}」吗？`, async () => { try { const midx = this.data.arch.findIndex(a => String(a.id) === String(mid)); this.data.arch[midx].subs = this.data.arch[midx].subs.filter(s => String(s.id) !== String(pid)); await this.save(); this.renderDeptView(); } catch(e){} }); },
        
        calcStats(deptData) { 
            const s = {
                total: 0, flowTotal: 0, moduleTotal: 0, sipocDone: 0,
                done: 0, doing: 0, todo: 0, published: 0,
                l1: 0, l2: 0, l3: 0, l4: 0,
                dccMain: 0, dccAttachments: 0,
            };
            const addLevel = (level, amount = 1) => {
                if (level === 'L1') s.l1 += amount;
                else if (level === 'L2') s.l2 += amount;
                else if (level === 'L3') s.l3 += amount;
                else if (level === 'L4') s.l4 += amount;
            };
            const countDcc = (node) => {
                const parts = this.countDccFileParts(node);
                s.dccMain += parts.main;
                s.dccAttachments += parts.attachments;
                s.l4 += parts.attachments;
            };
            deptData.forEach(m => {
                s.moduleTotal++;
                if (m.level) addLevel(m.level);
                countDcc(m);
                if (Array.isArray(m.subs)) m.subs.forEach(i => {
                    s.flowTotal++;
                    if (i.status === '已发布') s.published++;
                    else if (i.status === '已定稿') s.done++;
                    else if (i.status === '梳理中') s.doing++;
                    else s.todo++;
                    if (i.sipoc && Array.isArray(i.sipoc.steps) && i.sipoc.steps.some(step => step.p && String(step.p).trim() !== '')) s.sipocDone++;
                    if (i.level) addLevel(i.level);
                    countDcc(i);
                });
            });
            s.total = s.flowTotal;
            return s; 
        },
        getConicGradient(s) { 
            if (s.total === 0) return '#e2e8f0'; 
            const pPublished = (s.published/s.total)*100;
            const pDone = (s.done/s.total)*100; 
            const pDoing = (s.doing/s.total)*100; 
            return `conic-gradient(#10b981 0% ${pPublished}%, #3b82f6 ${pPublished}% ${pPublished+pDone}%, #f59e0b ${pPublished+pDone}% ${pPublished+pDone+pDoing}%, #cbd5e1 ${pPublished+pDone+pDoing}% 100%)`; 
        },
        getBarRow(label, val, max, color) { const w = max === 0 ? 0 : (val/max)*100; return `<div class="bar-row"><div class="bar-label">${label}</div><div class="bar-track"><div class="bar-fill" style="width:${w}%; background:${color.startsWith('bg')?`var(--${color.split('-')[1]})`:color}"></div></div><div class="bar-val">${val}</div></div>`; }
    };
    
    window.app = app;
    window.__specialAppInitPromise = Promise.resolve().then(() => app.init());
