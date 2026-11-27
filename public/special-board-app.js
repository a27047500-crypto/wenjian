// Extracted from special-board.html for faster first paint. Version: 20260517-audit-compact-table-ui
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
            chartLoaderPromise = loadDeferredScript('https://cdn.jsdelivr.net/npm/chart.js')
                .then(() => loadDeferredScript('https://cdn.jsdelivr.net/npm/chartjs-plugin-datalabels@2'))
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

    const getDefaultDates = () => {
        let base = formatLocalDate(new Date());
        let d1 = getLocalDate(base); d1.setDate(d1.getDate() + 2); let sipoc = formatLocalDate(d1);
        let d2 = getLocalDate(sipoc); d2.setDate(d2.getDate() + 4); let doc = formatLocalDate(d2);
        let d3 = getLocalDate(doc); d3.setDate(d3.getDate() + 3); let final = formatLocalDate(d3);
        return { dateId: base, dateSipoc: sipoc, dateDoc: doc, dateFinal: final };
    };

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

    window.showToast = (msg, type='success') => {
        const t = document.createElement('div');
        t.style.cssText = `position:fixed; top:20px; left:50%; transform:translateX(-50%); background:${type==='error'?'#ef4444':'#10b981'}; color:white; padding:10px 24px; border-radius:8px; z-index:99999; box-shadow:0 4px 12px rgba(0,0,0,0.2); font-size:13px; font-weight:600; transition:all 0.3s ease; opacity:0; margin-top:-10px; pointer-events:none;`;
        t.innerText = msg; document.body.appendChild(t);
        requestAnimationFrame(() => { t.style.opacity = '1'; t.style.marginTop = '0'; });
        setTimeout(() => { t.style.opacity = '0'; t.style.marginTop = '-10px'; setTimeout(() => t.remove(), 300); }, 3000);
    };

    window.customConfirm = (msg, callback) => {
        const m = document.getElementById('confirmModal');
        document.getElementById('confirmText').innerText = msg;
        document.getElementById('confirmYesBtn').onclick = () => { m.close(); callback(); };
        m.showModal();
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
        currentOverviewTab: 'depts',
        overviewFilterDepts: null,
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
        
        mindMapScale: 1, isDragging: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0,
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
                const clonedDoc = document.documentElement.cloneNode(true);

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
                const dataStr = JSON.stringify({ depts: this.data.depts, arch: this.data.arch, notes: this.data.overviewNotes, plans: this.data.plans, deptOrg: this.data.deptOrg, version: "14.0" }, null, 2);
                const blob = new Blob([dataStr], {type: "application/json"}); const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = `文件专项数据_${new Date().toISOString().split('T')[0]}.json`;
                a.click(); showToast("JSON 数据已导出");
            } catch(e) { showToast("导出失败", "error"); }
        },
        
        async importData(input) {
            const file = input.files[0]; if (!file) return; const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const json = JSON.parse(e.target.result);
                    if (json.depts && json.arch) { 
                        customConfirm("是否执行【智能合并】？\n\n将以导入文件为基准，安全合并本地新增的数据。\n（已存在的记录以导入文件为准更新，本地独有的记录保留）", async () => { 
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
                                        const r = remoteJson.data;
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
            customConfirm("⚠️ 确定要恢复默认数据吗？这将清空所有 PDF 附件！", async () => { 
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

        async renameDept(idx) {
            const oldName = this.data.depts[idx];
            const newName = prompt("📝 请输入新的部门名称：", oldName);
            if (newName && newName.trim() !== "" && newName !== oldName) {
                const trimmedName = newName.trim();
                if (this.data.depts.includes(trimmedName)) {
                    showToast("该部门名称已存在！", "error");
                    return;
                }
                
                // Update Name
                this.data.depts[idx] = trimmedName;
                
                // Sync Architecture Data
                if (Array.isArray(this.data.arch)) {
                    this.data.arch.forEach(m => {
                        if (m.dept === oldName) m.dept = trimmedName;
                    });
                }
                
                // Sync Plan Data
                if (Array.isArray(this.data.plans)) {
                    this.data.plans.forEach(p => {
                        if (p.dept === oldName) p.dept = trimmedName;
                    });
                }
                
                await this.save();
                if (this.currentDept === oldName) this.currentDept = trimmedName;
                this.renderNav();
                this.reRenderCurrentView();
                showToast("部门名称及其下属数据已同步更新！");
            }
        },

        renderNav() {
            try {
                const nav = document.getElementById('deptNav');
                if (!nav) return;
                this.normalizeDeptOrgBusinessFlags();
                nav.innerHTML = '';
                this._navCollapsed = this._navCollapsed || {};
                const roots = this.buildOrgTree();
                const hasTree = roots.some(node => node.children && node.children.length);
                const maxDepth = 4;
                const renderDeptItem = (node, depth, options = {}) => {
                    const d = node.name;
                    const idx = this.data.depts.indexOf(d);
                    const active = this.currentViewType === 'dept' && this.currentDept === d;
                    const safeDept = escapeHTML(d);
                    const hasChildren = options.hasChildren === true;
                    const collapsed = options.collapsed === true;
                    const caret = hasChildren
                        ? `<span class="nav-caret" data-org-toggle="${safeDept}">${collapsed ? '›' : '⌄'}</span>`
                        : `<span class="nav-caret nav-caret-placeholder"></span>`;
                    return `
                        <div class="nav-item nav-tree-item nav-depth-${Math.min(depth, maxDepth)} ${active ? 'active' : ''}" data-dept="${safeDept}" data-idx="${idx}" style="--nav-depth:${Math.min(depth, maxDepth)}">
                            <span class="nav-item-label">
                                ${caret}
                                <span class="nav-folder-icon">📂</span>
                                <span class="nav-name">${safeDept}</span>
                            </span>
                        </div>
                    `;
                };
                const renderOrgHeader = (node, depth, options = {}) => {
                    const collapsed = options.collapsed === true;
                    const active = this.currentViewType === 'dept' && this.currentDept === node.name;
                    const safeName = escapeHTML(node.name);
                    const deptAttr = node.isBizDept ? ` data-org-dept="${safeName}"` : '';
                    return `
                        <button class="nav-org-row ${active ? 'active' : ''}" type="button" data-org-name="${safeName}"${deptAttr}>
                            <span class="nav-caret" data-org-toggle="${safeName}">${collapsed ? '›' : '⌄'}</span>
                            <span class="nav-org-icon">▦</span>
                            <span class="nav-name">${safeName}</span>
                        </button>
                    `;
                };
                const renderNode = (node, depth = 0) => {
                    const children = Array.isArray(node.children) ? node.children : [];
                    const collapsed = this._navCollapsed[node.name] === true;
                    const safeName = escapeHTML(node.name);
                    if (children.length) {
                        return `
                            <div class="nav-org-group nav-depth-${Math.min(depth, maxDepth)}" style="--nav-depth:${Math.min(depth, maxDepth)}">
                                ${renderOrgHeader(node, depth, { collapsed })}
                                <div class="nav-children" ${collapsed ? 'hidden' : ''}>
                                    ${children.map(child => renderNode(child, depth + 1)).join('')}
                                </div>
                            </div>
                        `;
                    }
                    if (node.isBizDept) return renderDeptItem(node, depth);
                    return `
                        <div class="nav-org-group nav-depth-${Math.min(depth, maxDepth)}" style="--nav-depth:${Math.min(depth, maxDepth)}">
                            <button class="nav-org-row nav-org-row-static" type="button">
                                <span class="nav-caret"></span>
                                <span class="nav-org-icon">▦</span>
                                <span class="nav-name">${safeName}</span>
                            </button>
                        </div>
                    `;
                };
                nav.innerHTML = hasTree ? roots.map(root => renderNode(root, 0)).join('') : this.data.depts.map((d) => renderDeptItem({ name: d, isBizDept: true }, 0)).join('');
            } catch(e) { console.error("Nav render error:", e); }
        },

        _toggleNavNode(name) {
            this._navCollapsed = this._navCollapsed || {};
            this._navCollapsed[name] = this._navCollapsed[name] !== true;
            this.renderNav();
        },

        _setupNavDelegation() {
            const nav = document.getElementById('deptNav');
            if (!nav || nav._delegated) return;
            nav._delegated = true;
            nav.addEventListener('click', (e) => {
                // 拖拽手柄不响应点击
                if (e.target.classList.contains('drag-handle')) return;

                const orgToggle = e.target.closest('.nav-caret[data-org-toggle]');
                if (orgToggle) {
                    e.stopPropagation();
                    this._toggleNavNode(orgToggle.getAttribute('data-org-toggle'));
                    return;
                }

                const orgRow = e.target.closest('.nav-org-row');
                if (orgRow && orgRow.dataset.orgDept) {
                    this.selectDept(orgRow.dataset.orgDept);
                    return;
                }

                // 操作按钮（重命名/删除）
                const actionEl = e.target.closest('[data-action]');
                if (actionEl) {
                    e.stopPropagation();
                    const navItem = actionEl.closest('.nav-item');
                    if (!navItem) return;
                    const idx = parseInt(navItem.dataset.idx);
                    if (actionEl.dataset.action === 'rename') this.renameDept(idx);
                    else if (actionEl.dataset.action === 'delete') this.deleteDept(idx);
                    return;
                }
                
                // 点击行项目 → 跳转部门
                const navItem = e.target.closest('.nav-item');
                if (navItem && navItem.dataset.dept) {
                    this.selectDept(navItem.dataset.dept);
                }
            });
        },

        _selecting: false,
        selectDept(name) {
            // 防重入：如果正在渲染中，忽略重复点击
            if (this._selecting) return;
            this._selecting = true;
            try {
                this.currentViewType = 'dept';
                this.currentDept = name;
                this._groupDeptFilter = null;
                
                // 立即更新导航高亮（不重建 DOM，只切换 class）
                document.querySelectorAll('#deptNav .nav-item, #deptNav .nav-org-row').forEach(el => {
                    const nodeName = el.dataset.dept || el.dataset.orgDept || '';
                    el.classList.toggle('active', nodeName === name && this.isBusinessDept(name));
                });
                
                document.getElementById('btnOverview').classList.remove('active'); 
                document.getElementById('btnPlan').classList.remove('active'); document.getElementById('btnOrgChart').classList.remove('active'); document.getElementById('btnAuditOverview')?.classList.remove('active'); document.getElementById('btnPlanDashboard')?.classList.remove('active'); 
                document.getElementById('headerAddBtn').style.display = 'block';
                
                document.getElementById('viewTitle').innerHTML = `
                    <span>${escapeHTML(name)} 业务架构</span>
                    <button class="btn btn-outline btn-small" onclick="app.showMindMap()" style="margin-left: 15px; border-radius: 20px; font-weight:bold; color:var(--primary); border-color:var(--primary); background:var(--primary-light);">
                        🧭 架构组织全景图
                    </button>
                `;

                const ensureDeptLoaded = window.__specialEnsureDeptLoaded;
                const isDeptLoaded = window.__specialIsDeptLoaded;
                if (typeof ensureDeptLoaded === 'function' && typeof isDeptLoaded === 'function' && !isDeptLoaded(name)) {
                    const container = document.getElementById('mainContent');
                    if (container) {
                        container.innerHTML = `
                            <div style="padding:70px 20px;text-align:center;color:#64748b;">
                                <div style="font-size:26px;margin-bottom:12px;">⏳</div>
                                <div style="font-weight:800;color:#0f172a;margin-bottom:6px;">正在加载 ${escapeHTML(name)} 数据</div>
                                <div style="font-size:13px;">只加载当前部门，减少进入文件专项的等待时间。</div>
                            </div>
                        `;
                    }
                    ensureDeptLoaded(name)
                        .catch((err) => {
                            console.error(err);
                            showToast(err?.message || '部门数据加载失败', 'error');
                        })
                        .finally(() => {
                            this.renderDeptView();
                            this._selecting = false;
                        });
                    return;
                }
                
                // 异步渲染部门内容，释放主线程让后续点击能响应
                requestAnimationFrame(() => {
                    this.renderDeptView();
                    this._selecting = false;
                });
            } catch (e) { 
                console.error(e); 
                this._selecting = false; 
            }
        },
        showOverview() {
            try {
                this.currentViewType = 'overview';
                this.currentDept = null;
                // 只更新高亮，不重建 DOM
                document.querySelectorAll('#deptNav .nav-item, #deptNav .nav-org-row').forEach(el => el.classList.remove('active'));
                document.getElementById('btnOverview').classList.add('active'); 
                document.getElementById('btnPlan').classList.remove('active'); document.getElementById('btnOrgChart').classList.remove('active'); document.getElementById('btnAuditOverview')?.classList.remove('active'); document.getElementById('btnPlanDashboard')?.classList.remove('active'); 
                document.getElementById('headerAddBtn').style.display = 'none';
                document.getElementById('viewTitle').innerText = "总览报告";
                this.renderOverview();
            } catch (e) { console.error(e); }
        },

        showPlanView() {
            try {
                this.currentViewType = 'plan';
                this.currentDept = null;
                document.querySelectorAll('#deptNav .nav-item, #deptNav .nav-org-row').forEach(el => el.classList.remove('active'));
                ['btnOverview', 'btnPlan', 'btnOrgChart', 'btnAuditOverview', 'btnPlanDashboard'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.classList.toggle('active', id === 'btnPlan');
                });
                document.getElementById('headerAddBtn').style.display = 'none';
                
                document.getElementById('viewTitle').innerHTML = `
                    <span>月度执行计划</span>
                    <button class="btn btn-primary btn-small" onclick="app.openModal('addPlan')" style="margin-left: 15px;">+ 新建计划</button>
                `;
                this.renderPlanView();
            } catch(e) { console.error(e); }
        },

        filterPlanMonth(val) { this.currentPlanMonth = val; this.renderPlanView(); },
        filterPlanDept(val) { this.currentPlanDept = val || ''; this.renderPlanView(); },
        filterPlanStatus(val) { this.currentPlanStatus = val || ''; this.renderPlanView(); },
        filterPlanPriority(val) { this.currentPlanPriority = val || ''; this.renderPlanView(); },

        // ==========================================
        // 组织架构全景图
        // ==========================================
        showOrgChartView() {
            try {
                this.currentViewType = 'orgchart';
                this.currentDept = null;
                document.querySelectorAll('#deptNav .nav-item, #deptNav .nav-org-row').forEach(el => el.classList.remove('active'));
                document.getElementById('btnOverview').classList.remove('active');
                document.getElementById('btnPlan').classList.remove('active'); document.getElementById('btnOrgChart').classList.remove('active'); document.getElementById('btnAuditOverview')?.classList.remove('active'); document.getElementById('btnPlanDashboard')?.classList.remove('active');
                document.getElementById('btnOrgChart').classList.add('active');
                document.getElementById('headerAddBtn').style.display = 'none';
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
            modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal', 'audit-modal');
            title.innerText = '新增组织单元';
            body.innerHTML = `
                <div class="form-group">
                    <label class="form-label">组织单元名称</label>
                    <input type="text" id="inpNewOrgName" class="form-input" placeholder="例如：行政部">
                </div>
                <div class="form-group" style="margin-top:10px;">
                    <label class="form-label">节点类型</label>
                    <select id="inpNewOrgKind" class="form-select">
                        <option value="dept" selected>部门（可挂文件，可点击）</option>
                        <option value="org">组织分组（只展开层级）</option>
                    </select>
                </div>
                <div class="form-group" style="margin-top:10px;">
                    <label class="form-label">组织层级</label>
                    <select id="inpNewOrgLevel" class="form-select" onchange="document.getElementById('newOrgParentRow').style.display=this.value==='1'?'none':'block'">
                        <option value="1">一级（最高层）</option>
                        <option value="2" selected>二级</option>
                        <option value="3">三级</option>
                        <option value="4">四级</option>
                    </select>
                </div>
                <div class="form-group" id="newOrgParentRow" style="margin-top:10px;">
                    <label class="form-label">上级部门</label>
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
                if (this.data.deptOrg[n] || this.data.depts.includes(n)) { showToast('该名称已存在', 'error'); return; }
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

        async removeOrgUnit(name) {
            // 只能删除纯组织单元（不在 sidebar depts 里的）
            if (this.data.depts.includes(name)) { showToast('业务部门请在侧边栏删除', 'error'); return; }
            customConfirm(`确定删除组织单元 [${name}] 吗？其下级将变为顶级。`, async () => {
                delete this.data.deptOrg[name];
                // 将引用该 parent 的子部门清空 parent
                Object.keys(this.data.deptOrg).forEach(k => {
                    if (this.data.deptOrg[k].parent === name) this.data.deptOrg[k].parent = '';
                });
                await this.save();
                this.renderOrgChartView();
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
                ${!isSidebarDept ? `<button class="btn btn-outline" style="color:#ef4444;border-color:#ef4444;margin-right:auto;" onclick="document.getElementById('appModal').close();app.removeOrgUnit('${escapeJSStr(deptName)}')">删除此单元</button>` : ''}
                <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button>
                <button class="btn btn-primary" id="modalSubmitBtn">保存</button>
            `;
            modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal', 'audit-modal');
            title.innerText = `设置层级 — ${deptName}`;
            const dlId = 'dl_' + Date.now();
            const currentKind = this.isBusinessDept(deptName) ? 'dept' : 'org';
            body.innerHTML = `
                <div class="form-group"><label class="form-label">节点类型</label>
                    <select id="inpDeptKind" class="form-select">
                        <option value="dept" ${currentKind === 'dept' ? 'selected' : ''}>部门（可挂文件，可点击）</option>
                        <option value="org" ${currentKind === 'org' ? 'selected' : ''}>组织分组（只展开层级）</option>
                    </select>
                </div>
                <div class="form-group"><label class="form-label">组织层级</label>
                    <select id="inpDeptLevel" class="form-select" onchange="document.getElementById('parentRow').style.display=this.value==='1'?'none':'block'">
                        <option value="1" ${org.level===1?'selected':''}>一级（最高层）</option>
                        <option value="2" ${org.level===2?'selected':''}>二级</option>
                        <option value="3" ${org.level===3?'selected':''}>三级</option>
                        <option value="4" ${org.level===4?'selected':''}>四级</option>
                    </select>
                </div>
                <div class="form-group" id="parentRow" style="margin-top:10px;display:${org.level===1?'none':'block'}">
                    <label class="form-label">上级部门（可选择或输入新名称）</label>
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

        renderOrgChartView() {
            try {
                const container = document.getElementById('mainContent');
                const roots = this.buildOrgTree();
                const lvlNames = ['','一级','二级','三级','四级'];
                const allNames = this.getAllOrgNames().sort((a,b) => {
                    const la = (this.getDeptOrg(a).level||1), lb = (this.getDeptOrg(b).level||1);
                    return la - lb || a.localeCompare(b, 'zh-Hans-CN');
                });
                const bizCount = allNames.filter(d => this.isBusinessDept(d)).length;
                const orgOnlyCount = allNames.filter(d => !this.isBusinessDept(d)).length;

                const renderNode = (node) => {
                    const lv = node.level || 1;
                    const hasKids = node.children && node.children.length > 0;
                    const nodeId = `orgn-${Date.now()}-${Math.random().toString(36).substr(2,4)}`;
                    let archHtml = '';
                    if (this.isBusinessDept(node.name)) {
                        const modules = (this.data.arch || []).filter(m => m.dept === node.name);
                        if (modules.length > 0) {
                            const modItems = modules.map(m => {
                                const subCount = Array.isArray(m.subs) ? m.subs.length : 0;
                                return `<li><div class="oc-node oc-process" data-level="4" onclick="event.stopPropagation();app.navigateToProcess('${m.id}',null);">
                                    <span class="oc-title">${escapeHTML(m.l1)}</span>
                                    <span class="oc-process-count">${subCount} 流程</span>
                                </div></li>`;
                            }).join('');
                            archHtml = `<ul class="vertical-stack">${modItems}</ul>`;
                        }
                    }

                    let childrenHtml = '';
                    if (hasKids || archHtml) {
                        const kidItems = hasKids ? node.children.map(c => `<li>${renderNode(c)}</li>`).join('') : '';
                        if (hasKids && archHtml) {
                            childrenHtml = `<ul id="${nodeId}-kids">${kidItems}</ul>${archHtml}`;
                        } else if (hasKids) {
                            childrenHtml = `<ul id="${nodeId}-kids">${kidItems}</ul>`;
                        } else {
                            childrenHtml = archHtml;
                        }
                    }

                    const toggleBtn = hasKids ? `<button class="oc-toggle" type="button" onclick="event.stopPropagation();var ul=document.getElementById('${nodeId}-kids');if(ul){ul.style.display=ul.style.display==='none'?'':'none';this.textContent=ul.style.display==='none'?'›':'⌄';}">⌄</button>` : '';
                    const typeLabel = this.isBusinessDept(node.name) ? '部门' : '组织';

                    return `<div class="oc-node" data-level="${Math.min(Math.max(lv, 1), 4)}" onclick="app.setDeptLevel('${escapeJSStr(node.name)}')">
                        <span class="oc-type">${typeLabel}</span>
                        <span class="oc-title">${escapeHTML(node.name)}</span>
                        <span class="oc-level">${lvlNames[lv] || '未分级'}</span>
                        ${toggleBtn}
                    </div>${childrenHtml}`;
                };

                let treeHtml = '';
                if (roots.length === 0) {
                    treeHtml = '<div class="org-empty">请点击「新增组织单元」开始构建组织架构。</div>';
                } else {
                    const rootChildren = roots.map(r => `<li>${renderNode(r)}</li>`).join('');
                    treeHtml = `<div class="org-chart">
                        <ul><li>
                            <div class="oc-node oc-root">公司组织架构</div>
                            <ul>${rootChildren}</ul>
                        </li></ul>
                    </div>`;
                }

                const dlId = 'orgDL_' + Date.now();
                const datalistHtml = `<datalist id="${dlId}">${allNames.map(d => `<option value="${escapeHTML(d)}">`).join('')}</datalist>`;
                const tableRows = allNames.map(d => {
                    const org = this.getDeptOrg(d);
                    const isBiz = this.isBusinessDept(d);
                    const lvOpts = [1,2,3,4].map(v => `<option value="${v}" ${(org.level||1)===v?'selected':''}>${lvlNames[v]}</option>`).join('');
                    return `<div class="org-settings-row">
                        <div class="org-settings-name">
                            <strong>${escapeHTML(d)}</strong>
                            <span>${isBiz ? '业务部门' : '组织单元'}</span>
                        </div>
                        <select class="form-select" onchange="app.quickSetOrg('${escapeJSStr(d)}','level',parseInt(this.value,10))">${lvOpts}</select>
                        <select class="form-select" onchange="app.quickSetOrg('${escapeJSStr(d)}','kind',this.value)">
                            <option value="dept" ${isBiz ? 'selected' : ''}>部门</option>
                            <option value="org" ${!isBiz ? 'selected' : ''}>组织</option>
                        </select>
                        <input type="text" class="form-input" list="${dlId}" value="${escapeHTML(org.parent)}" placeholder="上级部门" onchange="app.quickSetOrg('${escapeJSStr(d)}','parent',this.value.trim())">
                    </div>`;
                }).join('');

                this._orgChartScale = this._orgChartScale || 1;

                container.innerHTML = `
                    ${datalistHtml}
                    <div class="org-workspace">
                        <section class="org-hero">
                            <div>
                                <h3 class="org-hero-title">组织架构全景</h3>
                                <p class="org-hero-sub">${bizCount} 个业务部门，${orgOnlyCount} 个组织单元。点击节点可调整层级，所有变更保存到服务器后刷新仍保留。</p>
                            </div>
                            <div class="org-hero-actions">
                                <button class="btn btn-primary btn-small" onclick="app.addOrgUnit()">新增组织单元</button>
                                <button class="btn btn-outline btn-small" onclick="app.openDeptTransferModal()">内容转移</button>
                                <button class="btn btn-outline btn-small" onclick="app.openOrgSettingsModal()">快捷设置</button>
                                <button class="btn btn-outline btn-small" onclick="app.save({ manual: true })">保存到服务器</button>
                            </div>
                        </section>
                        <section class="org-layout">
                            <div class="org-canvas-shell">
                                <div class="org-canvas-toolbar">
                                    <span>画布可拖拽滚动，缩放仅影响当前视图。</span>
                                    <div class="org-zoom-actions">
                                        <button class="btn btn-outline btn-small" onclick="app._orgChartScale=Math.min(3,app._orgChartScale+0.15);document.getElementById('orgTreeInner').style.transform='scale('+app._orgChartScale+')'">放大</button>
                                        <button class="btn btn-outline btn-small" onclick="app._orgChartScale=Math.max(0.3,app._orgChartScale-0.15);document.getElementById('orgTreeInner').style.transform='scale('+app._orgChartScale+')'">缩小</button>
                                        <button class="btn btn-outline btn-small" onclick="app._orgChartScale=1;document.getElementById('orgTreeInner').style.transform='scale(1)'">还原</button>
                                    </div>
                                </div>
                                <div class="org-canvas" onmousedown="if(event.target.closest('.oc-node,.btn,.form-input,.form-select'))return;this._drag=true;this._sx=event.pageX;this._sy=event.pageY;this._sl=this.scrollLeft;this._st=this.scrollTop" onmousemove="if(this._drag){this.scrollLeft=this._sl-(event.pageX-this._sx);this.scrollTop=this._st-(event.pageY-this._sy)}" onmouseup="this._drag=false" onmouseleave="this._drag=false">
                                    <div id="orgTreeInner" class="org-tree-inner">
                                        ${treeHtml}
                                    </div>
                                </div>
                            </div>
                        </section>
                    </div>
                `;
                requestAnimationFrame(() => {
                    const inner = document.getElementById('orgTreeInner');
                    if (inner) inner.style.transform = `scale(${this._orgChartScale})`;
                });
            } catch(e) { console.error("Org chart render error:", e); }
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
                        <span>${isBiz ? '业务部门' : '组织单元'}</span>
                    </div>
                    <select class="form-select" onchange="app.quickSetOrg('${escapeJSStr(d)}','level',parseInt(this.value,10))">${lvOpts}</select>
                    <select class="form-select" onchange="app.quickSetOrg('${escapeJSStr(d)}','kind',this.value)">
                        <option value="dept" ${isBiz ? 'selected' : ''}>部门</option>
                        <option value="org" ${!isBiz ? 'selected' : ''}>组织</option>
                    </select>
                    <input type="text" class="form-input" list="${dlId}" value="${escapeHTML(org.parent)}" placeholder="上级部门" onchange="app.quickSetOrg('${escapeJSStr(d)}','parent',this.value.trim())">
                </div>`;
            }).join('');
            title.innerText = '组织快捷设置';
            modal.classList.remove('wide-modal', 'guide-modal', 'org-transfer-modal', 'plan-report-wide-modal', 'audit-modal');
            modal.classList.add('org-settings-modal');
            modal.style.height = 'auto';
            body.style.display = 'block';
            body.innerHTML = `
                <datalist id="${dlId}">${allNames.map(d => `<option value="${escapeHTML(d)}">`).join('')}</datalist>
                <p class="org-modal-hint">直接调整层级和上级部门；输入不存在的上级部门会自动创建为组织单元。修改会立即保存并刷新组织图。</p>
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
            modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'plan-report-wide-modal', 'audit-modal');
            modal.classList.add('org-transfer-modal');
            modal.style.height = 'auto';
            body.style.display = 'block';
            body.innerHTML = `
                <p class="org-modal-hint">用于把一级部门下的业务模块、DCC 文件库和月度计划手动迁移到二级部门。新增组织不会自动搬数据，必须在这里确认。</p>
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
            customConfirm(`确认把 ${moduleCount} 个业务模块和 ${planCount} 条月度计划从「${source}」转移到「${target}」吗？`, async () => {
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
                    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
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

        renderPlanDatePair(plan, dueKeys, actualKeys) {
            const due = this.planValue(plan, dueKeys);
            const actual = this.planValue(plan, actualKeys);
            return `
                <div class="plan-date-pair">
                    <span>计 ${escapeHTML(this.formatPlanDate(due))}</span>
                    <span class="${actual ? 'is-done' : ''}">实 ${escapeHTML(this.formatPlanDate(actual))}</span>
                </div>
            `;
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
            document.querySelectorAll('.plan-report-month-options button[data-month]').forEach(button => {
                const selected = pendingSet.has(button.dataset.month);
                button.classList.toggle('active', selected);
                button.dataset.selected = selected ? 'true' : 'false';
            });
            const count = document.querySelector('.plan-report-month-draft-count');
            if (count) count.textContent = `${pending.length}个月`;
        },

        cancelPlanReportMonths() {
            this.currentPlanReportPendingMonths = [...this.getPlanReportSelectedMonths()];
            const menu = document.querySelector('.plan-report-month-menu');
            if (menu) menu.removeAttribute('open');
        },

        applyPlanReportMonths() {
            const selected = this.getPlanReportPendingMonths();
            this.currentPlanReportMonths = [...selected];
            this.currentPlanMonth = selected[selected.length - 1] || this.currentPlanMonth;
            this.currentPlanReportMode = 'all';
            const menu = document.querySelector('.plan-report-month-menu');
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
            document.querySelectorAll('.plan-report-dept-options button[data-dept]').forEach(button => {
                const selected = pendingSet.has(button.dataset.dept);
                button.classList.toggle('active', selected);
                button.dataset.selected = selected ? 'true' : 'false';
            });
            const allButton = document.querySelector('.plan-report-dept-options button[data-all="true"]');
            if (allButton) {
                const allSelected = pending.length === 0;
                allButton.classList.toggle('active', allSelected);
                allButton.dataset.selected = allSelected ? 'true' : 'false';
            }
            const count = document.querySelector('.plan-report-dept-draft-count');
            if (count) count.textContent = pending.length ? `${pending.length}个部门` : '全部部门';
        },

        cancelPlanReportDepts() {
            this.currentPlanReportPendingDepts = [...this.getPlanReportSelectedDepts()];
            const menu = document.querySelector('.plan-report-dept-menu');
            if (menu) menu.removeAttribute('open');
        },

        applyPlanReportDepts() {
            const selected = this.getPlanReportPendingDepts();
            this.currentPlanReportDepts = [...selected];
            this.currentPlanReportDept = selected[0] || '';
            this.currentPlanReportMode = 'all';
            const menu = document.querySelector('.plan-report-dept-menu');
            if (menu) menu.removeAttribute('open');
            this.refreshPlanCompletionReport();
        },

        capturePlanReportDeptScroll() {
            const chips = document.querySelector('.plan-report-dept-control .plan-report-chips');
            if (chips) this.currentPlanReportDeptScrollLeft = chips.scrollLeft || 0;
        },

        restorePlanReportDeptScroll() {
            const chips = document.querySelector('.plan-report-dept-control .plan-report-chips');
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
                const data = json.data;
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
            const deptSummary = selectedDepts.length ? `${selectedDepts.length}个部门` : '全部部门';
            const deptOptions = [
                `<button type="button" class="${this.currentPlanReportPendingDepts.length ? '' : 'active'}" data-all="true" data-selected="${this.currentPlanReportPendingDepts.length ? 'false' : 'true'}" onclick="app.togglePlanReportDeptDraft('')">全部部门</button>`,
                ...depts.map(dept => {
                    const selected = pendingDeptSet.has(dept);
                    return `<button type="button" class="${selected ? 'active' : ''}" data-dept="${escapeHTML(dept)}" data-selected="${selected ? 'true' : 'false'}" onclick="app.togglePlanReportDeptDraft('${escapeJSStr(dept)}')">${escapeHTML(dept)}</button>`;
                }),
            ].join('');
            return `
                <div class="plan-report-controlbar">
                    <div class="plan-report-month-control">
                        <span>月份</span>
                        <details class="plan-report-month-menu">
                            <summary><i aria-hidden="true"></i><strong>${escapeHTML(monthSummary)}</strong></summary>
	                            <div class="plan-report-month-popover">
	                                <div class="plan-report-month-popover-head">选择月份</div>
	                                <div class="plan-report-month-options">${monthOptions}</div>
                                    <div class="plan-report-month-actions">
                                        <span>已选 <b class="plan-report-month-draft-count">${this.currentPlanReportPendingMonths.length}个月</b></span>
                                        <button type="button" class="ghost" onclick="app.cancelPlanReportMonths()">取消</button>
                                        <button type="button" class="primary" onclick="app.applyPlanReportMonths()">确定</button>
                                    </div>
	                            </div>
	                        </details>
                    </div>
	                    <div class="plan-report-dept-control">
	                        <span>部门</span>
	                        <details class="plan-report-dept-menu">
	                            <summary><i aria-hidden="true"></i><strong>${escapeHTML(deptSummary)}</strong></summary>
                                <div class="plan-report-dept-popover">
                                    <div class="plan-report-month-popover-head">选择部门</div>
                                    <div class="plan-report-dept-options">${deptOptions}</div>
                                    <div class="plan-report-dept-actions">
                                        <span>已选 <b class="plan-report-dept-draft-count">${this.currentPlanReportPendingDepts.length ? `${this.currentPlanReportPendingDepts.length}个部门` : '全部部门'}</b></span>
                                        <button type="button" class="ghost" onclick="app.cancelPlanReportDepts()">取消</button>
                                        <button type="button" class="primary" onclick="app.applyPlanReportDepts()">确定</button>
                                    </div>
                                </div>
	                        </details>
	                    </div>
                    <div class="plan-report-actions">
                        <button type="button" onclick="app.exportPlanCompletionReport()">导出</button>
                        <button type="button" onclick="app.refreshPlanReportData()">刷新</button>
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
            if (!rows.length) return '<div class="plan-report-empty">暂无统计数据</div>';
            return `
                <table class="plan-report-data-table">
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
            const rows = this.getPlanReportExceptions(report, activeNode).slice(0, 80);
            if (!rows.length) return '<div class="plan-report-empty">当前筛选下暂无异常</div>';
            return `
                <table class="plan-report-data-table compact">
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
                                <td><span class="plan-report-status warn">${escapeHTML(row.status)}</span></td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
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
            if (!rows.length || !nodes.length) return '<div class="plan-report-empty">暂无热力数据</div>';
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
            if (!nodes.length) return '<div class="plan-report-empty">暂无统计数据</div>';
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

        getPlanReportSplitComboNodes(report, kind = 'plan') {
            return this.getPlanReportBoardNodes(report, kind).map(node => ({
                ...node,
                type: kind,
                selectKey: node.key,
                totalLabel: kind === 'plan' ? '应收' : '应完',
                valueLabel: kind === 'plan'
                    ? (node.key === 'collection' ? '已收' : '已填')
                    : '已完',
                missingLabel: kind === 'plan'
                    ? (node.key === 'collection' ? '未收' : '未填')
                    : '未完',
                lateLabel: '逾期',
                rateLabel: kind === 'plan' ? '收集率' : '完成率',
                onTimeRateLabel: kind === 'plan' ? '按时收集率' : '按时完成率',
            }));
        },

        renderPlanReportLegend(items) {
            return `
                <div class="plan-report-combo-legend">
                    ${items.map(item => `<span class="${escapeHTML(item.key)}"><i></i>${escapeHTML(item.label)}</span>`).join('')}
                </div>
            `;
        },

        renderPlanReportSplitComboChart(report, kind = 'plan') {
            const nodes = this.getPlanReportSplitComboNodes(report, kind);
            if (!nodes.length) return '';
            const activeMode = this.currentPlanReportMode || 'all';
            const width = Math.max(nodes.length * 150, 900);
            const lineHeight = 118;
            const lineTop = 16;
            const lineBase = lineHeight - 16;
            const barMaxHeight = 168;
            const maxTotal = Math.max(1, ...nodes.map(node => Number(node.total || 0)));
            const niceAxis = (value) => {
                const raw = Math.max(1, Number(value || 1));
                if (raw <= 10) return 10;
                if (raw <= 20) return 20;
                if (raw <= 50) return Math.ceil(raw / 10) * 10;
                if (raw <= 100) return Math.ceil(raw / 20) * 20;
                return Math.ceil(raw / 50) * 50;
            };
            const axisMax = niceAxis(maxTotal);
            const axisMid = Math.round(axisMax / 2);
            const xFor = (index) => Math.round((width / nodes.length) * (index + .5));
            const yForRate = (rate) => Math.round(lineBase - (Math.max(0, Math.min(100, Number(rate || 0))) / 100) * (lineBase - lineTop));
            const ratePoints = nodes.map((node, index) => `${xFor(index)},${yForRate(node.rate)}`).join(' ');
            const onTimePoints = nodes.map((node, index) => `${xFor(index)},${yForRate(node.onTimeRate)}`).join(' ');
            const rateDots = nodes.map((node, index) => `
                <g>
                    <circle cx="${xFor(index)}" cy="${yForRate(node.rate)}" r="4.5"></circle>
                    <text class="rate-label" x="${xFor(index)}" y="${Math.max(14, yForRate(node.rate) - 11)}">${node.rate}%</text>
                </g>
            `).join('');
            const onTimeDots = nodes.map((node, index) => `
                <g>
                    <circle cx="${xFor(index)}" cy="${yForRate(node.onTimeRate)}" r="4"></circle>
                    <text class="ontime-label" x="${xFor(index)}" y="${Math.min(lineBase - 7, yForRate(node.onTimeRate) + 18)}">${node.onTimeRate}%</text>
                </g>
            `).join('');
            const title = kind === 'plan' ? '计划收集完成情况' : '实际文件完成情况';
            const legendItems = kind === 'plan'
                ? [
                    { key: 'total', label: '应收' },
                    { key: 'done', label: '已收' },
                    { key: 'missing', label: '未收' },
                    { key: 'late', label: '逾期' },
                    { key: 'rate', label: '收集率' },
                    { key: 'ontime', label: '按时收集率' },
                ]
                : [
                    { key: 'total', label: '应完' },
                    { key: 'done', label: '已完' },
                    { key: 'missing', label: '未完' },
                    { key: 'late', label: '逾期' },
                    { key: 'rate', label: '完成率' },
                    { key: 'ontime', label: '按时完成率' },
                ];
            const barHtml = nodes.map(node => {
                const total = Math.max(0, Number(node.total || 0));
                const totalHeight = total > 0 ? Math.max(12, Math.round((total / axisMax) * barMaxHeight)) : 4;
                const valueToHeight = (value) => value > 0 ? Math.max(7, Math.round((Number(value || 0) / axisMax) * barMaxHeight)) : 4;
                const doneHeight = valueToHeight(node.value);
                const missingHeight = valueToHeight(node.missing);
                const lateHeight = valueToHeight(node.late);
                const active = activeMode === node.selectKey;
                return `
                    <button type="button" class="plan-report-continuous-group ${kind} ${active ? 'active' : ''}"
                        onclick="app.setPlanReportMode('${escapeJSStr(node.selectKey)}')">
                        <div class="plan-report-total-column" style="--total-h:${totalHeight}px;">
                            <span class="total-badge">${node.total}</span>
                            <div class="inner-bars">
                                <span class="inner-bar done ${node.value ? '' : 'zero'}" style="--bar-h:${doneHeight}px;"><b>${node.value}</b><i>${escapeHTML(node.valueLabel)}</i></span>
                                <span class="inner-bar missing ${node.missing ? '' : 'zero'}" style="--bar-h:${missingHeight}px;"><b>${node.missing}</b><i>${escapeHTML(node.missingLabel)}</i></span>
                                <span class="inner-bar late ${node.late ? '' : 'zero'}" style="--bar-h:${lateHeight}px;"><b>${node.late}</b><i>${escapeHTML(node.lateLabel)}</i></span>
                            </div>
                        </div>
                        <div class="plan-report-combo-label">${escapeHTML(node.label)}</div>
                    </button>
                `;
            }).join('');
            return `
                <section class="plan-report-combo-card ${kind} plan-report-continuous-card">
                    <div class="plan-report-combo-head">
                        <div>
                            <strong>${escapeHTML(title)}</strong>
                        </div>
                        ${this.renderPlanReportLegend(legendItems)}
                    </div>
                    <div class="plan-report-combo-scroll">
                        <div class="plan-report-combo-stage" style="--node-count:${nodes.length};--chart-width:${width}px;">
	                            <div class="plan-report-combo-axis axis-left">
	                                <span>数量（份）</span>
	                                <b>${axisMax}</b>
	                                <b>${axisMid}</b>
	                                <b>0</b>
	                            </div>
                            <div class="plan-report-combo-axis axis-right">
                                <span>比例（%）</span>
                                <b>100%</b>
                                <b>50%</b>
                                <b>0%</b>
                            </div>
                            <div class="plan-report-combo-line-zone">
                                <svg viewBox="0 0 ${width} ${lineHeight}" preserveAspectRatio="none" aria-hidden="true">
                                    <polyline class="rate-line" points="${ratePoints}"></polyline>
                                    <polyline class="ontime-line" points="${onTimePoints}"></polyline>
                                    <g class="rate-dots">${rateDots}</g>
                                    <g class="ontime-dots">${onTimeDots}</g>
                                </svg>
                            </div>
                            <div class="plan-report-combo-zero-line"><span>0%</span></div>
                            <div class="plan-report-combo-bars">
                                ${barHtml}
                            </div>
                        </div>
                    </div>
                </section>
            `;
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
            const chipList = (items, tone) => items.length
                ? items.map(item => `<span class="${tone}">${escapeHTML(item)}</span>`).join('')
                : '<em>暂无</em>';
            return `
                <section class="plan-report-side-card ${kind}">
                    <div class="plan-report-side-title">
                        <strong>${escapeHTML(data.title)}</strong>
                        <span>${escapeHTML(data.node?.label || '当前筛选')}</span>
                    </div>
                    <div class="plan-report-side-stats">
                        <div class="${data.doneTone}"><i></i><span>${escapeHTML(data.doneLabel)}</span><b>${data.done}</b></div>
                        <div class="${data.missingTone}"><i></i><span>${escapeHTML(data.missingLabel)}</span><b>${data.missing}</b></div>
                        <div class="${data.lateTone}"><i></i><span>${escapeHTML(data.lateLabel)}</span><b>${data.late}</b></div>
                    </div>
                    <div class="plan-report-side-tags">
                        <p>${escapeHTML(data.lateDeptLabel)}（${data.lateDepts.length}）</p>
                        <div>${chipList(data.lateDepts, 'orange')}</div>
                        <p>${escapeHTML(data.missingDeptLabel)}（${data.missingDepts.length}）</p>
                        <div>${chipList(data.missingDepts, 'red')}</div>
                    </div>
                </section>
            `;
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
                <section class="plan-report-panel">
                    <div class="plan-report-panel-head"><div><strong>${escapeHTML(activeNode.label)}部门清单</strong><span>按当前部门组合筛选</span></div></div>
                    <div class="plan-report-node-lists">
                        ${groups.map(group => `
                            <div class="plan-report-node-list ${group.tone}">
                                <strong>${escapeHTML(group.title)}</strong>
                                <div>${chipList(group.items)}</div>
                            </div>
                        `).join('')}
                    </div>
                </section>
            `;
        },

        renderPlanCompletionSummary(report, options = {}) {
            const activeNode = this.getActivePlanReportNode(report);
            return `
                <div class="plan-report-shell" data-version="20260510-plan-report-entry-metrics">
                    ${this.renderPlanReportFilters(report)}
                    <div class="plan-report-split-combo-layout">
                        <div class="plan-report-split-main">
                            ${this.renderPlanReportSplitComboChart(report, 'plan')}
                            ${this.renderPlanReportSplitComboChart(report, 'actual')}
                        </div>
                        <aside class="plan-report-split-side">
                            ${this.renderPlanReportSummaryCard(report, 'plan')}
                            ${this.renderPlanReportSummaryCard(report, 'actual')}
                        </aside>
                    </div>
                    <details class="plan-report-detail-drawer">
                        <summary>
                            <span>查看明细</span>
                            <em>${activeNode ? `${activeNode.label} · 当前筛选` : '节点明细 · 异常清单'}</em>
                        </summary>
                        ${this.renderPlanReportNodeLists(report, activeNode)}
                        <div class="plan-report-bottom-grid">
                            <section class="plan-report-panel">
                                <div class="plan-report-panel-head"><div><strong>${activeNode ? '部门明细' : '节点明细'}</strong><span>当前筛选口径</span></div></div>
                                <div class="plan-report-table-scroll">${this.renderPlanReportDetailTable(report, activeNode)}</div>
                            </section>
                            <section class="plan-report-panel">
                                <div class="plan-report-panel-head"><div><strong>异常清单</strong><span>未按期、未完成、未排期</span></div></div>
                                <div class="plan-report-table-scroll">${this.renderPlanReportExceptionTable(report, activeNode)}</div>
                            </section>
                        </div>
                    </details>
                </div>
            `;
        },

        async renderPlanReportCharts(report, mainChartId = 'planReportMainChart', structureChartId = 'planReportStructureChart') {
            try {
                if (!window.Chart) {
                    const ready = await ensureChartLibraries();
                    if (!ready || !window.Chart) return;
                }
                registerChartDataLabels();
                window.Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
                window.Chart.defaults.color = '#667085';
                const activeNode = this.getActivePlanReportNode(report);
                this.renderPlanReportMainChart(report, activeNode, mainChartId);
                this.renderPlanReportStructureChart(report, activeNode, structureChartId);
            } catch (err) {
                console.error('Plan report charts rendering failed', err);
            }
        },

        renderPlanReportMainChart(report, activeNode, chartId) {
            const canvas = document.getElementById(chartId);
            if (!canvas || !window.Chart) return;
            const chartKey = `${chartId}-main`;
            if (this.charts[chartKey]) { try { this.charts[chartKey].destroy(); } catch(e) {} }
            const plugins = window.ChartDataLabels ? [window.ChartDataLabels] : [];
            const palette = this.getPlanReportPalette();
            const rows = activeNode
                ? this.getPlanReportDeptRows(report, activeNode)
                : (report.timelineNodes || []).map(node => ({ dept: node.label, plan: node.plan, actual: node.actual }));
            const labels = rows.map(row => row.dept);
            this.preparePlanReportComboCanvas(canvas, labels.length, activeNode ? 112 : 132);
            this.charts[chartKey] = new window.Chart(canvas, {
                type: 'bar',
                plugins,
                data: {
                    labels,
                    datasets: [
                        { type: 'bar', yAxisID: 'count', label: '应提供/应完成', data: rows.map(row => row.plan.total), backgroundColor: 'rgba(102, 112, 133, .22)', borderRadius: 8, maxBarThickness: 24 },
                        { type: 'bar', yAxisID: 'count', label: '已提供时间', data: rows.map(row => row.plan.provided), backgroundColor: 'rgba(10, 132, 255, .62)', borderRadius: 8, maxBarThickness: 24 },
                        { type: 'bar', yAxisID: 'count', label: '已实际完成', data: rows.map(row => row.actual.done), backgroundColor: 'rgba(52, 199, 89, .62)', borderRadius: 8, maxBarThickness: 24 },
                        { type: 'line', yAxisID: 'rate', label: '时间收集率', data: rows.map(row => row.plan.rate), borderColor: palette[0], backgroundColor: palette[0], tension: .32, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2 },
                        { type: 'line', yAxisID: 'rate', label: '按时收集率', data: rows.map(row => row.plan.onTimeRate), borderColor: palette[5], backgroundColor: palette[5], tension: .32, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2, borderDash: [5, 4] },
                        { type: 'line', yAxisID: 'rate', label: '实际完成率', data: rows.map(row => row.actual.rate), borderColor: palette[1], backgroundColor: palette[1], tension: .32, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2 },
                        { type: 'line', yAxisID: 'rate', label: '按时完成率', data: rows.map(row => row.actual.onTimeRate), borderColor: palette[2], backgroundColor: palette[2], tension: .32, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2, borderDash: [5, 4] },
                    ],
                },
                options: this.getPlanReportComboChartOptions(),
            });
        },

        renderPlanReportStructureChart(report, activeNode, chartId) {
            const canvas = document.getElementById(chartId);
            if (!canvas || !window.Chart) return;
            const chartKey = `${chartId}-structure`;
            if (this.charts[chartKey]) { try { this.charts[chartKey].destroy(); } catch(e) {} }
            const rows = this.getPlanReportStructureRows(report, activeNode);
            const totals = rows.reduce((sum, row) => {
                sum.planMissing += Number(row.planMissing || 0);
                sum.actualOverdue += Number(row.actualOverdue || 0);
                sum.actualMissing += Number(row.actualMissing || 0);
                return sum;
            }, { planMissing: 0, actualOverdue: 0, actualMissing: 0 });
            this.preparePlanReportFixedCanvas(canvas);
            this.charts[chartKey] = new window.Chart(canvas, {
                type: 'bar',
                plugins: window.ChartDataLabels ? [window.ChartDataLabels] : [],
                data: {
                    labels: ['未提供时间', '逾期/超期', '未完成'],
                    datasets: [
                        { label: '风险项', data: [totals.planMissing, totals.actualOverdue, totals.actualMissing], backgroundColor: ['#ff9f0a', '#ff375f', '#d0d5dd'], borderRadius: 12, maxBarThickness: 54 },
                    ],
                },
                options: this.getPlanReportRiskChartOptions(),
            });
        },

        getPlanReportPalette() {
            return ['#0a84ff', '#34c759', '#ff9f0a', '#5856d6', '#af52de', '#00c7be', '#ff375f', '#5e5ce6', '#30b0c7', '#64d2ff'];
        },

        preparePlanReportComboCanvas(canvas, labelCount, pxPerLabel = 112) {
            const box = canvas.closest('.plan-report-chart-box');
            const baseWidth = box ? Math.max(box.clientWidth - 28, 720) : 900;
            const width = Math.max(baseWidth, Math.max(labelCount, 1) * pxPerLabel);
            const height = box ? Math.max(box.clientHeight - 32, 300) : 340;
            if (box) box.style.overflowX = 'auto';
            canvas.width = width;
            canvas.height = height;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
        },

        preparePlanReportFixedCanvas(canvas) {
            const box = canvas.closest('.plan-report-chart-box');
            const width = box ? Math.max(box.clientWidth - 28, 320) : 420;
            const height = box ? Math.max(box.clientHeight - 32, 260) : 320;
            if (box) box.style.overflowX = 'hidden';
            canvas.width = width;
            canvas.height = height;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
        },

        getPlanReportRadarOptions() {
            return {
                responsive: true,
                maintainAspectRatio: false,
                layout: { padding: { top: 10, right: 24, bottom: 10, left: 24 } },
                scales: {
                    r: {
                        min: 0,
                        max: 100,
                        angleLines: { color: '#edf2f7' },
                        grid: { color: '#edf2f7' },
                        pointLabels: { color: '#344054', font: { size: 12, weight: '700' } },
                        ticks: {
                            backdropColor: 'transparent',
                            color: '#98a2b3',
                            stepSize: 20,
                            callback: value => `${value}%`,
                        },
                    },
                },
                plugins: {
                    legend: { display: true, position: 'top', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8 } },
                    datalabels: { display: false },
                    tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${ctx.parsed.r}%` } },
                },
            };
        },

        getPlanReportComboChartOptions() {
            return {
                responsive: false,
                maintainAspectRatio: false,
                layout: { padding: { top: 18, right: 18, bottom: 0, left: 0 } },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: {
                            color: '#667085',
                            autoSkip: false,
                            maxRotation: 0,
                            minRotation: 0,
                            font: { size: 11, weight: '700' },
                            callback: function(value) {
                                const label = this.getLabelForValue ? this.getLabelForValue(value) : value;
                                return String(label).length > 8 ? `${String(label).slice(0, 8)}...` : label;
                            },
                        },
                    },
                    count: {
                        type: 'linear',
                        position: 'left',
                        beginAtZero: true,
                        grid: { color: '#edf2f7' },
                        ticks: { precision: 0, color: '#667085' },
                        title: { display: true, text: '数量', color: '#667085', font: { size: 11, weight: '700' } },
                    },
                    rate: {
                        type: 'linear',
                        position: 'right',
                        beginAtZero: true,
                        max: 100,
                        grid: { drawOnChartArea: false },
                        ticks: { callback: value => `${value}%`, color: '#667085' },
                        title: { display: true, text: '比例', color: '#667085', font: { size: 11, weight: '700' } },
                    },
                },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 12, font: { size: 11, weight: '700' } },
                    },
                    datalabels: { display: false },
                    tooltip: {
                        callbacks: {
                            title: items => items && items.length ? items[0].label : '',
                            label: ctx => {
                                const suffix = ctx.dataset.yAxisID === 'rate' ? '%' : '';
                                return `${ctx.dataset.label}: ${ctx.parsed.y}${suffix}`;
                            },
                        },
                    },
                },
            };
        },

        getPlanReportRiskChartOptions() {
            return {
                responsive: false,
                maintainAspectRatio: false,
                indexAxis: 'y',
                layout: { padding: { top: 12, right: 18, bottom: 0, left: 0 } },
                scales: {
                    x: {
                        beginAtZero: true,
                        grid: { color: '#edf2f7' },
                        ticks: { precision: 0, color: '#667085' },
                    },
                    y: {
                        grid: { display: false },
                        ticks: { color: '#667085', font: { size: 12, weight: '760' } },
                    },
                },
                plugins: {
                    legend: { display: false },
                    datalabels: {
                        display: ctx => Number(ctx.dataset.data[ctx.dataIndex]) > 0,
                        color: '#344054',
                        anchor: 'end',
                        align: 'right',
                        font: { weight: '800', size: 11 },
                    },
                    tooltip: { callbacks: { label: ctx => `${ctx.label}: ${ctx.parsed.x}` } },
                },
            };
        },

        getPlanReportChartOptions({ line = false, horizontal = false, stacked = false, percent = false } = {}) {
            return {
                responsive: true,
                maintainAspectRatio: false,
                indexAxis: horizontal ? 'y' : 'x',
                layout: { padding: { top: 18, right: 14, bottom: 4, left: 4 } },
                scales: {
                    x: {
                        beginAtZero: true,
                        max: percent && horizontal ? 100 : undefined,
                        stacked,
                        grid: { display: !horizontal, color: '#edf2f7' },
                        ticks: {
                            callback: function(value) {
                                if (percent && horizontal) return `${value}%`;
                                return this.getLabelForValue ? this.getLabelForValue(value) : value;
                            },
                            precision: 0,
                        },
                    },
                    y: {
                        beginAtZero: true,
                        max: line || (percent && !horizontal) ? 100 : undefined,
                        stacked,
                        grid: { color: '#edf2f7' },
                        ticks: {
                            callback: function(value) {
                                if (line) return `${value}%`;
                                return this.getLabelForValue ? this.getLabelForValue(value) : value;
                            },
                            precision: 0,
                        },
                    },
                },
                plugins: {
                    legend: { display: true, position: 'top', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8 } },
                    datalabels: {
                        display: ctx => !line && Number(ctx.dataset.data[ctx.dataIndex]) > 0,
                        color: '#344054',
                        anchor: 'end',
                        align: 'right',
                        font: { weight: '700', size: 10 },
                        formatter: value => percent ? `${value}%` : value,
                    },
                    tooltip: {
                        callbacks: {
                            label: ctx => `${ctx.dataset.label}: ${ctx.parsed.x !== undefined && horizontal ? ctx.parsed.x : ctx.parsed.y}${percent || line ? '%' : ''}`,
                        },
                    },
                },
            };
        },

        renderPlanCompletionReportBody() {
            const body = document.getElementById('modalFormContainer');
            if (!body) return;
            const report = this.calculatePlanCompletionReport();
            body.innerHTML = this.renderPlanCompletionSummary(report);
            this.restorePlanReportDeptScroll();
        },

        // ===== 月度计划看板（v6 整页） =====
        showPlanDashboardView() {
            if (!this.isSpecialAdmin()) {
                if (typeof showToast === 'function') showToast('计划看板仅管理员可查看', 'error');
                return;
            }
            try {
                this.currentViewType = 'planDashboard';
                this.currentDept = null;
                document.querySelectorAll('#deptNav .nav-item, #deptNav .nav-org-row').forEach(el => el.classList.remove('active'));
                ['btnOverview', 'btnPlan', 'btnOrgChart', 'btnAuditOverview', 'btnPlanDashboard'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.classList.toggle('active', id === 'btnPlanDashboard');
                });
                document.getElementById('headerAddBtn').style.display = 'none';
                document.getElementById('viewTitle').innerText = '📅 计划看板';
                this.renderPlanDashboardPage();
            } catch (e) { console.error(e); }
        },

        async renderPlanDashboardPage() {
            const container = document.getElementById('mainContent');
            if (!container) return;
            await this.loadPlanPublishedWeeklyStats();
            container.innerHTML = this.renderPlanDashboardHtml();
            await new Promise(r => requestAnimationFrame(r));
            if (typeof ensureChartLibraries === 'function') {
                try { await ensureChartLibraries(); } catch (_) {}
            }
            this.renderPlanDashboardCharts();
            this.bindPlanDashboardOutsideClose();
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
        setPlanDashboardPopover(which) {
            const f = this.getPlanDashboardFilters();
            f.openPopover = f.openPopover === which ? null : which;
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
                            overdueRows.push({ id: p.id, dept, fileName, owner, stage: stage.label, due: state.dueRaw, daysOver: Math.floor((today - due) / 86400000) });
                            overduePlanIds.add(p.id);
                            kpi.overdueStages++;
                        } else if (due.getTime() <= weekEnd.getTime()) {
                            dueThisWeekRows.push({ id: p.id, dept, fileName, owner, stage: stage.label, due: state.dueRaw, daysLeft: Math.ceil((due - today) / 86400000) });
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
                    if (lastActualDate) recentDoneRows.push({ id: p.id, dept, fileName, owner, doneAt: lastActualDate.toISOString() });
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
                    <h3 class="aov-h">📚 历史文件发布周统计</h3>
                    <div class="aov-card pdb-release-empty">
                        <div class="pdb-release-empty-title">发布统计加载失败</div>
                        <div class="muted">${escapeHTML(this.planPublishedWeeklyStatsError)}</div>
                        <button type="button" class="pdb-release-refresh" onclick="app.refreshPlanPublishedWeeklyStats()">重新加载</button>
                    </div>
                `;
            }
            if (!stats) {
                return `
                    <h3 class="aov-h">📚 历史文件发布周统计</h3>
                    <div class="aov-card pdb-release-empty"><div class="muted">正在加载历史发布统计...</div></div>
                `;
            }
            const rows = Array.isArray(stats.rows) ? stats.rows : [];
            const generatedAt = stats.generatedAt ? new Date(stats.generatedAt) : null;
            const generatedLabel = generatedAt && !Number.isNaN(generatedAt.getTime())
                ? `${generatedAt.getFullYear()}-${String(generatedAt.getMonth() + 1).padStart(2, '0')}-${String(generatedAt.getDate()).padStart(2, '0')} ${String(generatedAt.getHours()).padStart(2, '0')}:${String(generatedAt.getMinutes()).padStart(2, '0')}`
                : '-';
            const fileRows = (files) => (Array.isArray(files) ? files : []).map(file => `
                <tr>
                    <td class="pdb-release-date">${escapeHTML(file.date || '-')}</td>
                    <td>${escapeHTML(file.dept || '-')}</td>
                    <td>${escapeHTML(file.level || '-')}</td>
                    <td title="${escapeHTML(file.name || '')}">${escapeHTML(file.name || '-')}</td>
                    <td title="${escapeHTML(file.module || '')}">${escapeHTML(file.module || '-')}</td>
                </tr>
            `).join('');
            const noDateRows = Array.isArray(stats.noDateFiles) && stats.noDateFiles.length ? `
                <tr class="pdb-release-issue-row">
                    <td><span class="pdb-release-tag issue">日期缺失</span></td>
                    <td class="num issue">${stats.noDateFiles.length}</td>
                    <td>
                        <table class="pdb-release-file-table">
                            <thead><tr><th>日期</th><th>部门</th><th>层级</th><th>文件名称</th><th>业务模块</th></tr></thead>
                            <tbody>${fileRows(stats.noDateFiles)}</tbody>
                        </table>
                    </td>
                </tr>
            ` : '';
            return `
                <h3 class="aov-h">📚 历史文件发布周统计<span class="aov-cnt">${Number(stats.totalPublished || 0)}份</span></h3>
                <div class="aov-card pdb-release-history">
                    <div class="pdb-release-summary">
                        <div><strong>正式发布总数</strong><b>${Number(stats.totalPublished || 0)}</b></div>
                        <div><strong>覆盖周数</strong><b>${Number(stats.weekCount || 0)}</b></div>
                        <div><strong>未来日期</strong><b class="${Number(stats.futureCount || 0) ? 'issue' : ''}">${Number(stats.futureCount || 0)}</b></div>
                        <div><strong>日期缺失</strong><b class="${Number(stats.noDateCount || 0) ? 'issue' : ''}">${Number(stats.noDateCount || 0)}</b></div>
                        <button type="button" class="pdb-release-refresh" onclick="app.refreshPlanPublishedWeeklyStats()">刷新</button>
                    </div>
                    <div class="pdb-release-meta">数据源：服务器专项部门文件 · 统计口径：状态为“已发布”的流程文件 · 生成时间：${escapeHTML(generatedLabel)}</div>
                    <div class="pdb-release-table-wrap">
                        <table class="aov-tbl pdb-release-week-table">
                            <thead>
                                <tr><th style="width:180px;">周期间</th><th class="num" style="width:86px;">发布数</th><th>本周发布文件</th></tr>
                            </thead>
                            <tbody>
                                ${rows.map(row => `
                                    <tr class="${row.isFuture ? 'pdb-release-future-row' : ''}">
                                        <td>
                                            <div class="pdb-release-week">${escapeHTML(row.weekLabel || `${row.weekStart || ''}~${row.weekEnd || ''}`)}</div>
                                            ${row.isFuture ? '<span class="pdb-release-tag issue">未来日期</span>' : ''}
                                        </td>
                                        <td class="num strong">${Number(row.count || 0)}</td>
                                        <td>
                                            <table class="pdb-release-file-table">
                                                <thead><tr><th>发布日期</th><th>部门</th><th>层级</th><th>文件名称</th><th>业务模块</th></tr></thead>
                                                <tbody>${fileRows(row.files)}</tbody>
                                            </table>
                                        </td>
                                    </tr>
                                `).join('') || '<tr><td colspan="3" class="muted" style="text-align:center;padding:24px;">暂无发布记录</td></tr>'}
                                ${noDateRows}
                            </tbody>
                        </table>
                    </div>
                </div>
            `;
        },

        renderPlanDashboardHtml() {
            const d = this.collectPlanDashboardData();
            const k = d.kpi;
            const fmtDate = (s) => { if (!s) return '-'; const dt = new Date(s); if (isNaN(dt)) return s; const p = n => String(n).padStart(2, '0'); return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`; };

            const dueWeekHtml = `
                <div class="aov-card aov-mini-card">
                    <div class="aov-mini-head">⏰ 本周到期<span class="aov-cnt">${d.dueThisWeekRows.length}</span></div>
                    <div class="aov-mini-wrap">
                        <table class="aov-tbl aov-mini-tbl">
                            <thead><tr><th>剩余</th><th>部门</th><th>文件</th><th>阶段</th></tr></thead>
                            <tbody>${d.dueThisWeekRows.slice(0, 30).map(r => `
                                <tr>
                                    <td><span class="pdb-days-left">${r.daysLeft}天</span></td>
                                    <td>${escapeHTML(r.dept)}</td>
                                    <td title="${escapeHTML(r.fileName)}">${escapeHTML(r.fileName.length > 18 ? r.fileName.slice(0, 18) + '…' : r.fileName)}</td>
                                    <td>${escapeHTML(r.stage)}</td>
                                </tr>`).join('') || '<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">本周无到期 ✓</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                </div>`;

            const overdueHtml = `
                <div class="aov-card aov-mini-card">
                    <div class="aov-mini-head">🛠 已逾期<span class="aov-cnt">${d.overdueRows.length}</span></div>
                    <div class="aov-mini-wrap">
                        <table class="aov-tbl aov-mini-tbl">
                            <thead><tr><th>逾期</th><th>部门</th><th>文件</th><th>阶段</th></tr></thead>
                            <tbody>${d.overdueRows.slice(0, 30).map(r => `
                                <tr>
                                    <td><span class="pdb-days-over">${r.daysOver}天</span></td>
                                    <td>${escapeHTML(r.dept)}</td>
                                    <td title="${escapeHTML(r.fileName)}">${escapeHTML(r.fileName.length > 18 ? r.fileName.slice(0, 18) + '…' : r.fileName)}</td>
                                    <td>${escapeHTML(r.stage)}</td>
                                </tr>`).join('') || '<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">无逾期 🎉</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                </div>`;

            const recentHtml = `
                <div class="aov-card aov-mini-card">
                    <div class="aov-mini-head">📅 最近完成<span class="aov-cnt">${d.recentDoneRows.length}</span></div>
                    <div class="aov-mini-wrap">
                        <table class="aov-tbl aov-mini-tbl">
                            <thead><tr><th>完成日</th><th>部门</th><th>文件</th><th>责任人</th></tr></thead>
                            <tbody>${d.recentDoneRows.slice(0, 10).map(r => `
                                <tr>
                                    <td>${fmtDate(r.doneAt)}</td>
                                    <td>${escapeHTML(r.dept)}</td>
                                    <td title="${escapeHTML(r.fileName)}">${escapeHTML(r.fileName.length > 16 ? r.fileName.slice(0, 16) + '…' : r.fileName)}</td>
                                    <td>${escapeHTML(r.owner)}</td>
                                </tr>`).join('') || '<tr><td colspan="4" class="muted" style="text-align:center;padding:18px;">暂无完成记录</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                </div>`;

            const deptTblHtml = `
                <h3 class="aov-h">📋 各部门执行情况<span class="aov-cnt">${d.deptRows.length}</span></h3>
                <div class="aov-card">
                    <table class="aov-tbl">
                        <thead><tr><th>部门</th><th class="num">总计划</th><th class="num">已完成</th><th class="num">进行中</th><th class="num">已延误</th><th>按时率</th><th>完成率</th></tr></thead>
                        <tbody>${d.deptRows.map(r => `
                            <tr>
                                <td class="strong">${escapeHTML(r.dept)}</td>
                                <td class="num">${r.total}</td>
                                <td class="num ok">${r.done}</td>
                                <td class="num">${r.inProgress}</td>
                                <td class="num ${r.delayed ? 'issue' : ''}">${r.delayed}</td>
                                <td class="aov-rate-cell">${this.aovBarHtml(r.onTimeRate)}</td>
                                <td class="aov-rate-cell">${this.aovBarHtml(r.finishRate)}</td>
                            </tr>`).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:20px;">暂无数据</td></tr>'}
                    </tbody></table>
                </div>`;

            const filters = this.getPlanDashboardFilters();
            const availableMonths = this.getPlanDashboardAvailableMonths();
            const allDeptsList = Array.isArray(this.data.depts) ? this.data.depts : [];
            const monthSummary = filters.months.length ? `${filters.months.length} 个月` : '全部月份';
            const deptSummary = filters.depts.length ? `${filters.depts.length} 个部门` : '全部部门';
            const monthChips = availableMonths.map(m => {
                const active = filters.months.includes(m);
                const label = `${m.slice(0, 4)}年${m.slice(5)}月`;
                return `<button type="button" class="pdb-chip ${active ? 'active' : ''}" onclick="app.togglePlanDashboardMonth('${escapeJSStr(m)}')">${escapeHTML(label)}</button>`;
            }).join('');
            const deptChips = allDeptsList.map(dept => {
                const active = filters.depts.includes(dept);
                return `<button type="button" class="pdb-chip ${active ? 'active' : ''}" onclick="app.togglePlanDashboardDept('${escapeJSStr(dept)}')">${escapeHTML(dept)}</button>`;
            }).join('');
            const monthOpen = filters.openPopover === 'month' ? 'open' : '';
            const deptOpen = filters.openPopover === 'dept' ? 'open' : '';
            const filterBar = `
                <div class="pdb-filter-bar">
                    <details class="pdb-filter" ${monthOpen} ontoggle="app.setPlanDashboardPopover(this.open ? 'month' : null)">
                        <summary><span class="pdb-filter-lbl">月份</span><strong>${escapeHTML(monthSummary)}</strong><i class="pdb-arrow">▾</i></summary>
                        <div class="pdb-popover">
                            <div class="pdb-pop-head">选择月份（可多选）<button type="button" onclick="event.preventDefault(); app.clearPlanDashboardMonths()">清空</button></div>
                            <div class="pdb-chips">${monthChips || '<span class="muted">无可用月份</span>'}</div>
                        </div>
                    </details>
                    <details class="pdb-filter" ${deptOpen} ontoggle="app.setPlanDashboardPopover(this.open ? 'dept' : null)">
                        <summary><span class="pdb-filter-lbl">部门</span><strong>${escapeHTML(deptSummary)}</strong><i class="pdb-arrow">▾</i></summary>
                        <div class="pdb-popover">
                            <div class="pdb-pop-head">选择部门（可多选）<button type="button" onclick="event.preventDefault(); app.clearPlanDashboardDepts()">清空</button></div>
                            <div class="pdb-chips">${deptChips}</div>
                        </div>
                    </details>
                    ${(filters.months.length + filters.depts.length) ? `<button class="pdb-clear-all" onclick="app.clearPlanDashboardMonths(); app.clearPlanDashboardDepts()">清空全部</button>` : ''}
                </div>`;

            return `
                <div class="aov-page" data-version="20260611-plan-dashboard-v2">
                    <header class="aov-page-head">
                        <div class="aov-page-title">
                            <h2>📅 计划看板</h2>
                            <span class="aov-scope">月度执行计划</span>
                        </div>
                        <div class="aov-page-actions">
                            <button class="aov-export-btn" onclick="app.showPlanView()">📋 计划清单</button>
                        </div>
                    </header>

                    ${filterBar}

                    <div class="aov-kpi-strip">
                        <div class="aov-kpi" title="所有计划，含已取消"><div class="lbl">总计划</div><div class="val">${k.total}</div></div>
                        <div class="aov-kpi" title="状态为已完成/已发文"><div class="lbl">已完成</div><div class="val ok">${k.done}</div></div>
                        <div class="aov-kpi"><div class="lbl">进行中</div><div class="val">${k.inProgress}</div></div>
                        <div class="aov-kpi" title="状态为已延误"><div class="lbl">已延误</div><div class="val issue">${k.delayed}</div></div>
                        <div class="aov-kpi" title="按计划数去重 — ${k.dueThisWeekStages}个阶段涉及"><div class="lbl">本周到期</div><div class="val warn">${k.dueThisWeek}</div></div>
                        <div class="aov-kpi" title="按计划数去重 — ${k.overdueStages}个阶段逾期"><div class="lbl">逾期计划</div><div class="val issue">${k.overdue}</div></div>
                        <div class="aov-kpi" title="按时完成 / 有效计划（${k.onTimePlansDone}/${k.effectiveTotal}），已取消不算分母"><div class="lbl">按时完成率</div><div class="val rate">${k.onTimeRate}<em>%</em></div></div>
                        <div class="aov-kpi" title="从 createdAt 到最后一个 actual"><div class="lbl">平均周期</div><div class="val">${k.avgCycleDays}<em>天</em></div></div>
                    </div>

                    <h3 class="aov-h">📊 数据分析</h3>
                    <div class="aov-charts">
                        <div class="aov-chart-cell aov-chart-w2"><div class="aov-chart-head">5 阶段总分柱图（灰=计划数，蓝=已完成，绿线=按时率%）</div><div class="aov-chart-box" style="height:320px"><canvas id="pdb-chart-funnel"></canvas></div></div>
                        <div class="aov-chart-cell"><div class="aov-chart-head">状态分布</div><div class="aov-chart-box"><canvas id="pdb-chart-status"></canvas></div></div>
                        <div class="aov-chart-cell aov-chart-w2"><div class="aov-chart-head">各部门总分柱图（灰=应做，蓝=已完成，绿线=按时率%）</div><div class="aov-chart-box" style="height:340px"><canvas id="pdb-chart-dept"></canvas></div></div>
                        <div class="aov-chart-cell"><div class="aov-chart-head">优先级分布</div><div class="aov-chart-box"><canvas id="pdb-chart-priority"></canvas></div></div>
                        <div class="aov-chart-cell aov-chart-w3"><div class="aov-chart-head">近 12 个月完成 / 延误趋势</div><div class="aov-chart-box"><canvas id="pdb-chart-trend"></canvas></div></div>
                    </div>

                    <h3 class="aov-h">🔧 工作面板</h3>
                    <div class="aov-sec-grid">
                        ${dueWeekHtml}
                        ${overdueHtml}
                        ${recentHtml}
                    </div>

                    ${this.renderPlanPublishedWeeklyStatsTable(this.planPublishedWeeklyStats)}

                    ${deptTblHtml}
                </div>`;
        },

        renderPlanDashboardCharts() {
            const d = this.collectPlanDashboardData();
            const Chart = window.Chart;
            if (!Chart) return;
            ['pdb-chart-funnel', 'pdb-chart-status', 'pdb-chart-dept', 'pdb-chart-priority', 'pdb-chart-trend'].forEach(id => {
                const c = Chart.getChart(id); if (c) c.destroy();
            });
            const baseFont = { family: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif', size: 11 };

            // 1) 5 阶段：灰大柱(总=计划数) 内套 蓝窄柱(分=已完成) + 折线(按时率%)
            const ctxFunnel = document.getElementById('pdb-chart-funnel')?.getContext('2d');
            if (ctxFunnel) {
                const planned = d.stageStats.map(s => s.planned);
                const done = d.stageStats.map(s => s.done);
                const onTimeRate = d.stageStats.map(s => s.planned ? Math.round((s.onTime / s.planned) * 100) : 0);
                const finishRate = d.stageStats.map(s => s.planned ? Math.round((s.done / s.planned) * 100) : 0);
                new Chart(ctxFunnel, {
                    data: {
                        labels: d.stageStats.map(s => s.label),
                        datasets: [
                            { type: 'bar', label: '计划数（总）', data: planned, backgroundColor: '#e5e7eb', borderRadius: 3, yAxisID: 'y', order: 3, grouped: false, barPercentage: 0.92, categoryPercentage: 0.85,
                              datalabels: window.ChartDataLabels ? { anchor: 'end', align: 'end', offset: 2, color: '#595959', font: { size: 11, weight: '500' }, formatter: v => v } : undefined },
                            { type: 'bar', label: '已完成（分）', data: done, backgroundColor: '#1677ff', borderRadius: 3, yAxisID: 'y', order: 2, grouped: false, barPercentage: 0.48, categoryPercentage: 0.85,
                              datalabels: window.ChartDataLabels ? { anchor: 'center', align: 'center', color: '#fff', font: { size: 12, weight: '700' }, formatter: (v, ctx) => v > 0 ? `${v}\n${finishRate[ctx.dataIndex]}%` : '' } : undefined },
                            { type: 'line', label: '按时率%', data: onTimeRate, borderColor: '#52c41a', backgroundColor: '#52c41a', borderWidth: 2.5, tension: 0.3, pointRadius: 4, yAxisID: 'rate', order: 0,
                              datalabels: window.ChartDataLabels ? { display: false } : undefined },
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        interaction: { mode: 'index', intersect: false },
                        plugins: {
                            legend: { position: 'top', labels: { font: baseFont, usePointStyle: true, boxWidth: 8 } },
                            tooltip: {
                                callbacks: {
                                    label: (ctx) => {
                                        const i = ctx.dataIndex;
                                        if (ctx.dataset.label.startsWith('计划数')) return `计划数：${planned[i]}`;
                                        if (ctx.dataset.label.startsWith('已完成')) return `已完成：${done[i]} (${finishRate[i]}%)`;
                                        return `按时率：${onTimeRate[i]}%`;
                                    }
                                }
                            },
                        },
                        scales: {
                            x: { ticks: { font: { ...baseFont, size: 13 } }, grid: { display: false } },
                            y: { beginAtZero: true, position: 'left', title: { display: true, text: '数量', font: baseFont }, grid: { color: '#f0f0f0' }, ticks: { precision: 0, font: baseFont } },
                            rate: { beginAtZero: true, max: 110, position: 'right', title: { display: true, text: '按时率 %', font: baseFont }, grid: { drawOnChartArea: false }, ticks: { callback: v => v + '%', font: baseFont } },
                        },
                    }
                });
            }

            // 2) 状态分布
            const ctxStatus = document.getElementById('pdb-chart-status')?.getContext('2d');
            if (ctxStatus) {
                const entries = Object.entries(d.statusCount).filter(([k, v]) => v > 0);
                const colorMap = { '已完成': '#52c41a', '已发文': '#13c2c2', '进行中': '#1677ff', '已延误': '#ff4d4f', '未开始': '#bfbfbf', '已取消': '#8c8c8c', '其他': '#faad14' };
                new Chart(ctxStatus, {
                    type: 'doughnut',
                    data: {
                        labels: entries.map(e => e[0]),
                        datasets: [{
                            data: entries.map(e => e[1]),
                            backgroundColor: entries.map(e => colorMap[e[0]] || '#bfbfbf'),
                            borderWidth: 2, borderColor: '#fff',
                        }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'right', labels: { font: baseFont } } } }
                });
            }

            // 3) 部门：灰大柱(总=应做) 内套 蓝窄柱(分=已完成) + 折线(按时率%)
            const ctxDept = document.getElementById('pdb-chart-dept')?.getContext('2d');
            if (ctxDept) {
                const top = d.deptRows.filter(r => r.total > 0).slice(0, 14);
                const planned = top.map(r => r.total);
                const done = top.map(r => r.done);
                const onTimeRate = top.map(r => r.onTimeRate);
                const finishRate = top.map(r => r.finishRate);
                new Chart(ctxDept, {
                    data: {
                        labels: top.map(r => r.dept),
                        datasets: [
                            { type: 'bar', label: '应做（总）', data: planned, backgroundColor: '#e5e7eb', borderRadius: 3, yAxisID: 'y', order: 3, grouped: false, barPercentage: 0.92, categoryPercentage: 0.85,
                              datalabels: window.ChartDataLabels ? { anchor: 'end', align: 'end', offset: 2, color: '#595959', font: { size: 11, weight: '500' }, formatter: v => v } : undefined },
                            { type: 'bar', label: '已完成（分）', data: done, backgroundColor: '#1677ff', borderRadius: 3, yAxisID: 'y', order: 2, grouped: false, barPercentage: 0.48, categoryPercentage: 0.85,
                              datalabels: window.ChartDataLabels ? { anchor: 'center', align: 'center', color: '#fff', font: { size: 11, weight: '700' }, formatter: (v, ctx) => v > 0 ? `${v}\n${finishRate[ctx.dataIndex]}%` : '' } : undefined },
                            { type: 'line', label: '按时率%', data: onTimeRate, borderColor: '#52c41a', backgroundColor: '#52c41a', borderWidth: 2.5, tension: 0.3, pointRadius: 4, yAxisID: 'rate', order: 0,
                              datalabels: window.ChartDataLabels ? { display: false } : undefined },
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        interaction: { mode: 'index', intersect: false },
                        plugins: {
                            legend: { position: 'top', labels: { font: baseFont, usePointStyle: true, boxWidth: 8 } },
                            tooltip: {
                                callbacks: {
                                    label: (ctx) => {
                                        const i = ctx.dataIndex; const r = top[i];
                                        if (ctx.dataset.label.startsWith('应做')) return `应做：${r.total}`;
                                        if (ctx.dataset.label.startsWith('已完成')) return `已完成：${r.done} (${r.finishRate}%)`;
                                        return `按时率：${r.onTimeRate}%  · 延误：${r.delayed}`;
                                    }
                                }
                            },
                        },
                        scales: {
                            x: { ticks: { font: baseFont, autoSkip: false, maxRotation: 30, minRotation: 30 }, grid: { display: false } },
                            y: { beginAtZero: true, position: 'left', title: { display: true, text: '数量', font: baseFont }, grid: { color: '#f0f0f0' }, ticks: { precision: 0, font: baseFont } },
                            rate: { beginAtZero: true, max: 110, position: 'right', title: { display: true, text: '按时率 %', font: baseFont }, grid: { drawOnChartArea: false }, ticks: { callback: v => v + '%', font: baseFont } },
                        },
                    }
                });
            }

            // 4) 优先级饼图
            const ctxPri = document.getElementById('pdb-chart-priority')?.getContext('2d');
            if (ctxPri) {
                const entries = Object.entries(d.priorityCount).filter(([k, v]) => v > 0);
                const colorMap = { '高': '#ff4d4f', '中': '#faad14', '普通': '#1677ff', '低': '#a0d911', '未设': '#bfbfbf' };
                new Chart(ctxPri, {
                    type: 'doughnut',
                    data: {
                        labels: entries.map(e => e[0]),
                        datasets: [{
                            data: entries.map(e => e[1]),
                            backgroundColor: entries.map(e => colorMap[e[0]] || '#bfbfbf'),
                            borderWidth: 2, borderColor: '#fff',
                        }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'right', labels: { font: baseFont } } } }
                });
            }

            // 5) 月度趋势
            const ctxTrend = document.getElementById('pdb-chart-trend')?.getContext('2d');
            if (ctxTrend) {
                const rows = d.monthRows;
                new Chart(ctxTrend, {
                    type: 'line',
                    data: {
                        labels: rows.map(r => r.month),
                        datasets: [
                            { label: '本月完成', data: rows.map(r => r.finished), borderColor: '#52c41a', backgroundColor: 'rgba(82,196,26,.12)', tension: 0.3, fill: true, pointRadius: 3 },
                            { label: '本月延误', data: rows.map(r => r.delayed), borderColor: '#ff4d4f', backgroundColor: 'rgba(255,77,79,.10)', tension: 0.3, fill: true, pointRadius: 3 },
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        plugins: { legend: { position: 'top', labels: { font: baseFont } } },
                        scales: { x: { ticks: { font: baseFont } }, y: { beginAtZero: true, ticks: { precision: 0, font: baseFont }, grid: { color: '#f0f0f0' } } },
                    }
                });
            }
        },

        openPlanCompletionReport() {
            const modal = document.getElementById('appModal');
            const title = document.getElementById('modalTitle');
            const body = document.getElementById('modalFormContainer');
            const footer = document.getElementById('modalFooter');
            if (!modal || !title || !body || !footer) return;
            if (!this.currentPlanReportMode) this.currentPlanReportMode = 'all';
            modal.classList.remove('guide-modal', 'org-settings-modal', 'org-transfer-modal');
            modal.classList.add('wide-modal', 'plan-report-wide-modal');
            modal.style.height = '88vh';
            body.style.display = 'block';
            title.textContent = '计划完成报表';
            footer.innerHTML = `<button class="btn btn-primary" onclick="document.getElementById('appModal').close(); app.reRenderCurrentView();">关闭</button>`;
            modal.showModal();
            this.renderPlanCompletionReportBody();
        },

        getFilteredPlans() {
            return (this.data.plans || []).filter(p => {
                if (this.currentPlanMonth && this.getPlanMonth(p) !== this.currentPlanMonth) return false;
                if (this.currentPlanDept && p.dept !== this.currentPlanDept) return false;
                if (this.currentPlanStatus && this.getPlanStatus(p) !== this.currentPlanStatus) return false;
                if (this.currentPlanPriority && this.getPlanPriority(p) !== this.currentPlanPriority) return false;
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
                        dept: plan.dept,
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
                modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal', 'audit-modal');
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
                        ${config.webhookPreview ? `<div style="font-size:12px;color:#64748b;">当前：${escapeHTML(config.webhookPreview)}</div>` : ''}
                    </div>
                    <div class="form-group">
                        <label class="form-label">加签 Secret</label>
                        <input class="form-input" id="dingSecret" placeholder="${config.secretConfigured ? '已配置，留空保持不变' : '请输入 Secret'}">
                    </div>
                `;
                const submit = document.getElementById('modalSubmitBtn');
                submit.textContent = '保存配置';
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

        renderPlanView() {
            try {
                const container = document.getElementById('mainContent');
                const plans = this.getFilteredPlans();
                const deptOptions = (this.data.depts || []).map(d => `<option value="${escapeHTML(d)}" ${this.currentPlanDept === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('');
                const statusOptions = ['未开始', '进行中', '已完成', '已延误', '已发文'].map(s => `<option value="${s}" ${this.currentPlanStatus === s ? 'selected' : ''}>${s}</option>`).join('');
                const priorityOptions = ['高', '中', '普通', '低'].map(s => `<option value="${s}" ${this.currentPlanPriority === s ? 'selected' : ''}>${s}</option>`).join('');
                const trainingStage = this.getPlanStageDefs().find(stage => stage.key === 'training');
                const auditStage = this.getPlanStageDefs().find(stage => stage.key === 'audit');

                const rows = plans.length ? plans.map(p => {
                    const todoCount = this.getPlanTodoCount(p);
                    const status = this.getPlanStatus(p);
                    const priority = this.getPlanPriority(p);
                    return `
                        <tr>
                            <td>${escapeHTML(p.dept || '-')}</td>
                            <td>
                                <div class="plan-file-name">${escapeHTML(this.getPlanFileName(p))}</div>
                                <div class="plan-file-sub">${escapeHTML(this.planValue(p, ['reason', '梳理原因']))}</div>
                            </td>
                            <td>${escapeHTML(this.planValue(p, ['fileType'], '-'))}</td>
                            <td>${escapeHTML(this.planValue(p, ['changeType'], '-'))}</td>
                            <td>${escapeHTML(this.getPlanOwner(p))}</td>
                            <td><span class="plan-priority">${escapeHTML(priority)}</span></td>
                            <td>${this.renderPlanDatePair(p, ['draftDue', 'dateSipoc'], ['draftActual', 'actSipoc'])}</td>
                            <td>${this.renderPlanDatePair(p, ['reviewDue', 'dateDoc'], ['reviewActual', 'actDoc'])}</td>
                            <td>${this.renderPlanDatePair(p, ['releaseDue', 'datePub', 'dateFinal'], ['releaseActual', 'actPub', 'actFinal'])}</td>
                            <td>${this.renderPlanDatePair(p, trainingStage.dueKeys, trainingStage.actualKeys)}</td>
                            <td>${this.renderPlanDatePair(p, auditStage.dueKeys, auditStage.actualKeys)}</td>
                            <td><span class="plan-status-pill">${escapeHTML(status)}</span></td>
                            <td>${todoCount > 0 ? `<button class="plan-link-btn" onclick="app.jumpToOverviewTodo('${escapeJSStr(p.dept)}')">${todoCount} 项</button>` : '<span class="plan-ok">-</span>'}</td>
                            <td class="plan-row-actions">
                                <button class="btn btn-outline btn-small" onclick="app.sendPlanReminder('${escapeJSStr(p.id)}')">提醒</button>
                                <button class="btn btn-outline btn-small" onclick="app.openModal('editPlan','${escapeJSStr(p.id)}')">编辑</button>
                                <button class="btn btn-outline btn-small danger" onclick="app.deletePlan('${escapeJSStr(p.id)}')">删除</button>
                            </td>
                        </tr>
                    `;
                }).join('') : `<tr><td colspan="14" class="plan-empty">当前筛选条件下暂无计划。</td></tr>`;

                container.innerHTML = `
                    <section class="plan-dashboard">
                        <div class="plan-board-head">
                            <div class="plan-board-copy">
                                <div class="plan-board-title">月度执行计划</div>
                                <div class="plan-board-sub">按月份、部门、状态和优先级筛选，管理员可统一触发钉钉提醒。</div>
                            </div>
                            <div class="plan-toolbar-actions">
                                <button class="btn btn-primary btn-small" onclick="app.showPlanDashboardView()">📊 计划看板</button>
                                <button class="btn btn-outline btn-small" onclick="app.openDingTalkConfig()">钉钉配置</button>
                                <button class="btn btn-outline btn-small" onclick="app.batchRemindPlans()">批量提醒</button>
                                <button class="btn btn-primary btn-small" onclick="app.openModal('addPlan')">新建计划</button>
                            </div>
                        </div>
                        <div class="plan-toolbar">
                            <label class="plan-filter-field plan-filter-month"><span>月份</span><input type="month" class="form-input" value="${escapeHTML(this.currentPlanMonth)}" onchange="app.filterPlanMonth(this.value)"></label>
                            <label class="plan-filter-field"><span>部门</span><select class="form-select" onchange="app.filterPlanDept(this.value)"><option value="">全部部门</option>${deptOptions}</select></label>
                            <label class="plan-filter-field"><span>状态</span><select class="form-select" onchange="app.filterPlanStatus(this.value)"><option value="">全部状态</option>${statusOptions}</select></label>
                            <label class="plan-filter-field"><span>优先级</span><select class="form-select" onchange="app.filterPlanPriority(this.value)"><option value="">全部优先级</option>${priorityOptions}</select></label>
                        </div>
                    <div class="plan-table-wrap">
                        <table class="plan-table-modern">
                                <thead><tr>
                                    <th>部门</th><th>文件名称</th><th>类型</th><th>新建/修订</th><th>责任人</th><th>优先级</th>
                                    <th>初稿</th><th>评审</th><th>发文</th><th>培训</th><th>可稽核</th><th>状态</th><th>待办</th><th>操作</th>
                                </tr></thead>
                                <tbody>${rows}</tbody>
                            </table>
                        </div>
                    </section>
                `;
            } catch(e) { console.error("Render plan error", e); }
        },
        
        async deletePlan(id) {
            customConfirm("确定要删除这条执行计划吗？", async () => {
                try {
                    this.data.plans = this.data.plans.filter(p => String(p.id) !== String(id));
                    await this.save(); this.renderPlanView(); showToast("计划已删除");
                } catch(e) { console.error(e); }
            });
        },

        reRenderCurrentView() {
            if (this.currentViewType === 'dept') this.renderDeptView();
            else if (this.currentViewType === 'overview') this.renderOverview();
            else if (this.currentViewType === 'plan') this.renderPlanView();
            else if (this.currentViewType === 'orgchart') this.renderOrgChartView();
        },
        
        navigateToProcess(moduleId, processId) {
            try {
                const m = this.data.arch.find(a => String(a.id) === String(moduleId));
                if (!m) return;
                this.selectDept(m.dept);
                setTimeout(() => {
                    const targetId = processId !== 'null' && processId ? `process-${processId}` : `module-${moduleId}`;
                    const el = document.getElementById(targetId);
                    if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        const originalBg = el.style.backgroundColor; const originalTransition = el.style.transition;
                        el.style.transition = 'all 0.5s ease'; el.style.backgroundColor = '#fef08a'; el.style.transform = 'scale(1.02)'; el.style.boxShadow = '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)'; el.style.zIndex = '10';
                        setTimeout(() => { el.style.backgroundColor = originalBg || ''; el.style.transform = ''; el.style.boxShadow = ''; el.style.zIndex = ''; setTimeout(() => { el.style.transition = originalTransition || ''; }, 500); }, 1500);
                    }
                }, 100); 
            } catch (e) { console.error(e); }
        },

        zoomMindMap(delta) {
            this.mindMapScale += delta;
            if (this.mindMapScale < 0.2) this.mindMapScale = 0.2;
            if (this.mindMapScale > 3) this.mindMapScale = 3;
            document.getElementById('mindMapContainer').style.transform = `scale(${this.mindMapScale})`;
        },
        resetZoom() {
            this.mindMapScale = 1; document.getElementById('mindMapContainer').style.transform = `scale(1)`;
        },
        handleWheel(e) {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const delta = e.deltaY > 0 ? -0.1 : 0.1;
                this.zoomMindMap(delta);
            }
        },
        startDrag(e) {
            if (e.target.closest('.oc-node')) return;
            const wrapper = document.getElementById('mindMapWrapper');
            this.isDragging = true; wrapper.style.cursor = 'grabbing';
            this.startX = e.pageX - wrapper.offsetLeft; this.startY = e.pageY - wrapper.offsetTop;
            this.scrollLeft = wrapper.scrollLeft; this.scrollTop = wrapper.scrollTop;
        },
        stopDrag() { this.isDragging = false; const wrapper = document.getElementById('mindMapWrapper'); if(wrapper) wrapper.style.cursor = 'grab'; },
        doDrag(e) {
            if (!this.isDragging) return; e.preventDefault();
            const wrapper = document.getElementById('mindMapWrapper');
            const x = e.pageX - wrapper.offsetLeft; const y = e.pageY - wrapper.offsetTop;
            const walkX = (x - this.startX) * 1.5; const walkY = (y - this.startY) * 1.5;
            wrapper.scrollLeft = this.scrollLeft - walkX; wrapper.scrollTop = this.scrollTop - walkY;
        },

        showMindMap() {
            try {
                const deptData = this.data.arch.filter(m => m.dept === this.currentDept);
                let html = `<div class="org-chart"><ul><li>`;
                html += `<div class="oc-node oc-root">🏢 ${escapeHTML(this.currentDept)}</div>`;
                if (deptData.length > 0) {
                    html += `<ul>`;
                    deptData.forEach(m => {
                        const hasSubs = Array.isArray(m.subs) && m.subs.length > 0;
                        // 修复：传入 ID 时带上单引号
                        html += `<li><div class="oc-node oc-l1" onclick="app.navigateToProcess('${m.id}', null); document.getElementById('mindMapModal').close();">📦 ${escapeHTML(m.l1)}</div>`;
                        if (hasSubs) {
                            html += `<ul class="vertical-stack">`;
                            m.subs.forEach(s => {
                                const dotColor = s.status === '已发布' ? '#10b981' : (s.status === '已定稿' ? '#3b82f6' : (s.status === '梳理中' ? '#f59e0b' : '#cbd5e1'));
                                // 修复：传入 ID 时带上单引号
                                html += `<li><div class="oc-node oc-l2" onclick="app.navigateToProcess('${m.id}', '${s.id}'); document.getElementById('mindMapModal').close();"><div style="background:${dotColor}; width:8px; height:8px; border-radius:50%; flex-shrink:0; margin-top:2px;"></div><span style="flex:1; text-align:left; font-size:12px;">${escapeHTML(s.l2)}</span><span style="color:#94a3b8; font-size:10px; margin-left:5px; flex-shrink:0;">[${escapeHTML(s.level)}]</span></div></li>`;
                            });
                            html += `</ul>`;
                        }
                        html += `</li>`;
                    });
                    html += `</ul>`;
                }
                html += `</li></ul></div>`;
                document.getElementById('mindMapContainer').innerHTML = html;
                this.resetZoom(); document.getElementById('mindMapModal').showModal();
            } catch (e) { console.error(e); }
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

        normalizeDccFile(file, fallbackRole = 'pdf') {
            if (!file) return null;
            return {
                id: file.id || file.fileId || `file-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                fileId: file.fileId || '',
                name: file.name || '未命名文件',
                docNo: file.docNo || file.fileNo || '',
                fileNo: file.fileNo || file.docNo || '',
                kind: file.kind || fallbackRole,
                role: file.role || fallbackRole,
                size: Number(file.size || 0),
                date: file.date || file.uploadedAt || formatLocalDate(new Date()),
                data: file.data || '',
                uploadedBy: file.uploadedBy || '',
            };
        },

        normalizeDccDocKey(value) {
            return String(value || '')
                .trim()
                .toUpperCase()
                .replace(/[＿_]/g, '-')
                .replace(/[－–—]/g, '-')
                .replace(/\s+/g, '')
                .replace(/-?0[0-9]版$/i, '')
                .replace(/-?V\d+(?:\.\d+)*$/i, '');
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

        getDccFileIdentity(file, mainFile = false) {
            if (!file) return '';
            if (mainFile) {
                const docKey = this.normalizeDccDocKey(file.docNo || file.fileNo || '');
                if (docKey) return `doc:${docKey}`;
                const titleKey = this.normalizeDccTitleKey(file.name || '');
                if (titleKey) return `name:${titleKey}`;
            }
            if (file.fileId) return `file:${file.fileId}`;
            if (file.data) return `data:${String(file.data).slice(0, 300)}`;
            return `name:${this.normalizeDccTitleKey(file.name || '')}:${file.date || ''}:${file.role || file.kind || ''}`;
        },

        uniqueDccFiles(files, mainFile = false) {
            const seen = new Set();
            const result = [];
            (Array.isArray(files) ? files : []).forEach((file) => {
                const key = this.getDccFileIdentity(file, mainFile);
                if (!key || seen.has(key)) return;
                seen.add(key);
                result.push(file);
            });
            return result;
        },

        getDccPackageIdentity(pkg) {
            if (!pkg) return '';
            const primary = this.getDccPackageFiles(pkg, 'mainFiles')[0] || {};
            const docKey = this.normalizeDccDocKey(pkg.docNo || primary.docNo || primary.fileNo || '');
            if (docKey) return `doc:${docKey}`;
            if (primary.fileId || primary.id) return `file:${primary.fileId || primary.id}`;
            const titleKey = this.normalizeDccTitleKey(pkg.title || primary.name || '');
            if (titleKey) return `name:${titleKey}`;
            const id = String(pkg.id || '').trim();
            return id && id !== 'legacy-pdf' ? `pkg:${id}` : '';
        },

        uniqueDccPackages(packages) {
            const map = new Map();
            (Array.isArray(packages) ? packages : []).forEach((pkg) => {
                const key = this.getDccPackageIdentity(pkg);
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
                ], true);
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

        normalizeDccPackage(item) {
            const source = item && typeof item === 'object' ? item : {};
            const mainFiles = this.uniqueDccFiles((Array.isArray(source.mainFiles) ? source.mainFiles : []).map(f => this.normalizeDccFile(f, 'pdf')).filter(Boolean), true);
            const attachments = this.uniqueDccFiles((Array.isArray(source.attachments) ? source.attachments : []).map(f => this.normalizeDccFile(f, (f && (f.role || f.kind)) || 'form')).filter(Boolean));
            const versionHistory = this.uniqueDccFiles((Array.isArray(source.versionHistory) ? source.versionHistory : []).map(f => this.normalizeDccFile(f, 'pdf')).filter(Boolean), true);
            if (!mainFiles.length && (source.fileId || source.data || source.name)) {
                const fallbackFile = this.normalizeDccFile(source, source.role || source.kind || 'pdf');
                if (fallbackFile) mainFiles.push(fallbackFile);
            }
            return {
                id: source.id || `dcc-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                title: source.title || source.name || mainFiles[0]?.name || 'DCC 文件库',
                docNo: source.docNo || mainFiles[0]?.docNo || mainFiles[0]?.fileNo || '',
                version: source.version || 'V1.0',
                status: source.status || '已发布',
                currentStatus: source.currentStatus || source.lifecycleStatus || '',
                lifecycleStatus: source.lifecycleStatus || source.currentStatus || '',
                effectiveDate: source.effectiveDate || source.createdAt || source.date || '',
                reviewDate: source.reviewDate || '',
                owner: source.owner || '',
                uploadDate: source.uploadDate || source.uploadedAt || source.createdAt || source.date || '',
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

        dccStatusStyle(status) {
            const map = {
                '草稿': ['#64748b', '#f1f5f9'],
                '审核中': ['#f59e0b', '#fff7ed'],
                '已批准': ['#2563eb', '#eff6ff'],
                '已发布': ['#16a34a', '#f0fdf4'],
                '作废': ['#dc2626', '#fef2f2'],
            };
            return map[status] || map['已发布'];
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
            if (!pkg.reviewDate) return { text: '未设置复审日', color: '#64748b' };
            const today = getLocalDate(formatLocalDate(new Date()));
            const review = getLocalDate(pkg.reviewDate);
            const days = Math.ceil((review - today) / 86400000);
            if (days < 0) return { text: `已超期 ${Math.abs(days)} 天`, color: '#dc2626' };
            if (days <= 30) return { text: `${days} 天后复审`, color: '#f59e0b' };
            return { text: `${days} 天后复审`, color: '#16a34a' };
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
            const pkg = this.ensureDccFiles(node).find(item => String(item.id) === String(pkgId));
            if (!pkg) return null;
            if (!Array.isArray(pkg.mainFiles)) pkg.mainFiles = [];
            if (!Array.isArray(pkg.attachments)) pkg.attachments = [];
            if (!Array.isArray(pkg.versionHistory)) pkg.versionHistory = [];
            return pkg;
        },

        getDccFilePackages(node) {
            if (!node) return [];
            const packages = this.uniqueDccPackages((Array.isArray(node.dccFiles) ? node.dccFiles : [])
                .map(item => this.normalizeDccPackage(item))
                .filter(pkg => this.getDccPackageFiles(pkg, 'mainFiles').length || this.getDccPackageFiles(pkg, 'attachments').length));

            const knownFileIds = new Set();
            const knownData = new Set();
            const knownNames = new Set();
            packages.forEach(pkg => this.getDccPackageFiles(pkg, 'mainFiles').forEach(file => file.fileId && knownFileIds.add(file.fileId)));
            packages.forEach(pkg => this.getDccPackageFiles(pkg, 'mainFiles').forEach(file => file.data && knownData.add(file.data)));
            packages.forEach(pkg => this.getDccPackageFiles(pkg, 'mainFiles').forEach(file => file.name && knownNames.add(String(file.name).trim().toLowerCase())));
            const legacyAlreadyShown = packages.some(pkg =>
                this.getDccPackageFiles(pkg, 'mainFiles').some(file =>
                    (node.pdf?.fileId && file.fileId === node.pdf.fileId) ||
                    (!node.pdf?.fileId && node.pdf?.data && file.data === node.pdf.data) ||
                    (node.pdf?.name && String(file.name || '').trim().toLowerCase() === String(node.pdf.name).trim().toLowerCase())
                )
            );
            if (node.pdf && (node.pdf.fileId || node.pdf.data || node.pdf.name) && !legacyAlreadyShown && (!node.pdf.fileId || !knownFileIds.has(node.pdf.fileId)) && (!node.pdf.data || !knownData.has(node.pdf.data)) && (!node.pdf.name || !knownNames.has(String(node.pdf.name).trim().toLowerCase()))) {
                packages.unshift({
                    id: 'legacy-pdf',
                    title: node.pdf.name || '历史 PDF 文件',
                    docNo: '',
                    version: 'V1.0',
                    status: '已发布',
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
                this.currentPdfTarget = { moduleId, pId };
                this._dccReadRecords = [];
                this.renderDccManager();
                document.getElementById('pdfManagerModal').showModal();
                await this.refreshDccReads();
            } catch(e) { console.error(e); }
        },

        renderDccManager() {
            const node = this.getDccNode();
            const meta = this.getDccTargetMeta();
            const canEdit = !!(
                (window.__specialSessionUser && window.__specialSessionUser.role === 'admin') ||
                (window.__currentUser && window.__currentUser.role === 'admin')
            );
            const packages = this.getDccFilePackages(node);
            const records = Array.isArray(this._dccReadRecords) ? this._dccReadRecords : [];
            document.getElementById('pdfManagerTitle').textContent = `📚 DCC 文件库`;
            document.getElementById('pdfManagerSubTitle').textContent = `${meta.processName || meta.moduleName || '当前节点'} · PDF / Excel / Word / 图片 / 流程图 / 查阅记录`;

            const fileRow = (file, pkg, index, typeLabel) => `
                <div style="display:grid;grid-template-columns:36px 1fr auto auto;gap:10px;align-items:center;padding:10px 0;border-top:${index === 0 ? '0' : '1px solid #edf2f7'};">
                    <div style="width:34px;height:34px;border-radius:11px;background:#eff6ff;color:#2563eb;display:flex;align-items:center;justify-content:center;font-weight:800;">${file.role === 'word' ? 'W' : file.role === 'image' ? '图' : file.role === 'flowchart' ? '流' : file.role === 'form' ? '表' : 'P'}</div>
                    <div style="min-width:0;">
                        <div style="font-weight:700;color:#1f2937;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHTML(file.name)}</div>
                        <div style="font-size:12px;color:#94a3b8;">${escapeHTML(typeLabel)} · ${escapeHTML(file.date || '')} · 查阅 ${this.getDccReadCount(file)} 次</div>
                    </div>
                    <button class="btn btn-outline btn-small" onclick="app.viewDccFile('${escapeJSStr(pkg.id)}','${escapeJSStr(file.id)}')">查阅</button>
                    ${canEdit && !pkg.legacy ? `<button class="btn btn-outline btn-small" style="color:var(--danger);border-color:rgba(239,68,68,.35);" onclick="app.deleteDccFile('${escapeJSStr(pkg.id)}','${escapeJSStr(file.id)}')">删除</button>` : ''}
                </div>
            `;

            let html = `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap;">
                    <div style="color:#64748b;">当前节点共 <b style="color:#0f172a;">${packages.length}</b> 份 PDF，<b style="color:#0f172a;">${this.countDccFiles(node)}</b> 个文件对象。</div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <button class="btn btn-outline btn-small" onclick="app.exportDccLedger()">导出 DCC 台账</button>
                      ${canEdit ? `<button class="btn btn-primary" onclick="app.openDccUpload('pdf')">+ 新增 PDF 文件</button>` : `<span style="font-size:12px;color:#f59e0b;font-weight:700;">只读查看，仅管理员可上传或删除</span>`}
                    </div>
                </div>
            `;

            if (packages.length === 0) {
                html += `
                    <div style="padding:34px;text-align:center;border:1px dashed #cbd5e1;border-radius:16px;background:#f8fafc;color:#64748b;">
                        <div style="font-size:34px;margin-bottom:8px;">📭</div>
                        <div style="font-weight:700;color:#334155;margin-bottom:4px;">还没有 DCC 文件</div>
                        <div>可先新增一份 PDF 文件，再在该文件下挂 Excel、Word、图片或流程图。</div>
                    </div>
                `;
            } else {
                html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:14px;">`;
                html += packages.map(rawPkg => {
                    const pkg = this.normalizeDccPackage(rawPkg);
                    const mainFiles = this.getDccPackageFiles(pkg, 'mainFiles');
                    const attachments = this.getDccPackageFiles(pkg, 'attachments');
                    const versionHistory = this.getDccPackageFiles(pkg, 'versionHistory');
                    const statusStyle = this.dccStatusStyle(pkg.status);
                    const reviewHint = this.getDccReviewHint(pkg);
                    const primaryFile = mainFiles[0];
                    return `
                    <section style="border:1px solid #e5e7eb;border-radius:20px;background:#fff;overflow:hidden;box-shadow:0 18px 45px rgba(15,23,42,.07);">
                        <div style="padding:16px 18px;background:linear-gradient(135deg,#f8fafc,#ffffff);border-bottom:1px solid #eef2f7;">
                            <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;">
                                <div style="min-width:0;">
                                    <div style="font-size:16px;font-weight:900;color:#111827;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHTML(pkg.title)}</div>
                                    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;font-size:12px;color:#64748b;">
                                        <span style="padding:4px 9px;border-radius:999px;background:${statusStyle[1]};color:${statusStyle[0]};font-weight:800;">${escapeHTML(pkg.status)}</span>
                                        <span>${escapeHTML(pkg.version || 'V1.0')}</span>
                                        <span>${escapeHTML(pkg.effectiveDate || pkg.createdAt || '未设置生效日')}</span>
                                        <span style="color:${reviewHint.color};font-weight:800;">${escapeHTML(reviewHint.text)}</span>
                                    </div>
                                </div>
                                <div style="display:flex;gap:7px;flex-wrap:wrap;justify-content:flex-end;">
                                    ${primaryFile ? `<button class="btn btn-primary btn-small" onclick="app.viewDccFile('${escapeJSStr(pkg.id)}','${escapeJSStr(primaryFile.id)}')">查阅PDF</button>` : ''}
                                    ${canEdit ? `<button class="btn btn-outline btn-small" onclick="app.editDccPackageMeta('${escapeJSStr(pkg.id)}')">元数据</button>` : ''}
                                </div>
                            </div>
                        </div>
                        <div style="padding:14px 18px;">
                            <div style="font-size:12px;font-weight:900;color:#64748b;margin-bottom:6px;">当前文件</div>
                            ${primaryFile ? fileRow(primaryFile, pkg, 0, '当前版本') : '<div style="color:#94a3b8;padding:8px 0;">暂无当前版本</div>'}
                            ${versionHistory.length ? `<details style="margin-top:8px;"><summary style="cursor:pointer;color:#64748b;font-size:12px;font-weight:800;">历史版本 ${versionHistory.length}</summary>${versionHistory.map((file, i) => fileRow(file, pkg, i, '历史 PDF')).join('')}</details>` : ''}
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:14px 0 6px;">
                                <div style="font-size:12px;font-weight:900;color:#64748b;">下挂附件</div>
                                ${canEdit ? `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                                    <button class="btn btn-outline btn-small" onclick="app.openDccUpload('form','${escapeJSStr(pkg.id)}')">+ Excel</button>
                                    <button class="btn btn-outline btn-small" onclick="app.openDccUpload('word','${escapeJSStr(pkg.id)}')">+ Word</button>
                                    <button class="btn btn-outline btn-small" onclick="app.openDccUpload('image','${escapeJSStr(pkg.id)}')">+ 图片</button>
                                    <button class="btn btn-outline btn-small" onclick="app.openDccUpload('flowchart','${escapeJSStr(pkg.id)}')">+ 流程图</button>
                                </div>` : ''}
                            </div>
                            ${attachments.length ? attachments.map((file, i) => fileRow(file, pkg, i, this.dccRoleLabel(file.role))).join('') : '<div style="color:#94a3b8;padding:10px;border:1px dashed #dbe3ef;border-radius:12px;background:#f8fafc;">暂无附件</div>'}
                        </div>
                        <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:12px 18px;border-top:1px solid #eef2f7;background:#fbfdff;">
                            <div style="font-size:12px;color:#94a3b8;">查阅 ${primaryFile ? this.getDccReadCount(primaryFile) : 0} 次 · 附件 ${attachments.length} 个</div>
                            ${canEdit ? `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
                                <button class="btn btn-outline btn-small" onclick="app.openDccUpload('replacePdf','${escapeJSStr(pkg.id)}')">升版/替换</button>
                                ${!pkg.legacy ? `<button class="btn btn-outline btn-small" style="color:var(--danger);border-color:rgba(239,68,68,.35);" onclick="app.deleteDccPackage('${escapeJSStr(pkg.id)}')">删除</button>` : ''}
                            </div>` : ''}
                        </div>
                    </section>`;
                }).join('');
                html += `</div>`;
            }

            html += `
                <section style="border:1px solid #e5e7eb;border-radius:16px;background:#fff;margin-top:16px;overflow:hidden;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 16px;background:#f8fafc;border-bottom:1px solid #e5e7eb;">
                        <div style="font-weight:800;color:#0f172a;">查阅记录</div>
                        <div style="display:flex;gap:8px;">
                            <button class="btn btn-outline btn-small" onclick="app.refreshDccReads()">刷新记录</button>
                            <button class="btn btn-outline btn-small" onclick="app.exportDccReads()">导出 CSV</button>
                        </div>
                    </div>
                    <div style="padding:0 16px 12px;">
                        ${records.length ? records.slice(0, 20).map(item => `
                            <div style="display:grid;grid-template-columns:1.2fr 1fr 1.2fr 1.5fr;gap:10px;padding:10px 0;border-bottom:1px solid #f1f5f9;color:#475569;">
                                <div>${escapeHTML(item.at || '')}</div>
                                <div>${escapeHTML(item.displayName || item.username || '')}</div>
                                <div>${escapeHTML(item.department || '')}</div>
                                <div>${escapeHTML(item.fileName || '')}</div>
                            </div>
                        `).join('') : '<div style="padding:22px;text-align:center;color:#94a3b8;">暂无查阅记录</div>'}
                    </div>
                </section>
            `;
            document.getElementById('pdfManagerContent').innerHTML = html;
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
                const statusOptions = ['草稿', '审核中', '已批准', '已发布', '作废'];
                const currentStatusOptions = ['在用', '作废', '呆滞'];
                document.getElementById('modalTitle').textContent = 'DCC 元数据';
                document.getElementById('modalFormContainer').innerHTML = `
                    <div class="form-group"><label class="form-label">文件编号</label><input class="form-input" id="dccMetaDocNo" value="${escapeHTML(pkg.docNo || '')}"></div>
                    <div class="form-group"><label class="form-label">Owner / 文件负责人</label><input class="form-input" id="dccMetaOwner" value="${escapeHTML(pkg.owner || '')}"></div>
                    <div class="form-group"><label class="form-label">版本号</label><input class="form-input" id="dccMetaVersion" value="${escapeHTML(pkg.version || 'V1.0')}"></div>
                    <div class="form-group"><label class="form-label">状态</label><select class="form-select" id="dccMetaStatus">${statusOptions.map(status => `<option value="${escapeHTML(status)}" ${status === (pkg.status || '已发布') ? 'selected' : ''}>${escapeHTML(status)}</option>`).join('')}</select></div>
                    <div class="form-group"><label class="form-label">当前状态</label><select class="form-select" id="dccMetaCurrentStatus">${currentStatusOptions.map(status => `<option value="${escapeHTML(status)}" ${status === (pkg.currentStatus || pkg.lifecycleStatus || '在用') ? 'selected' : ''}>${escapeHTML(status)}</option>`).join('')}</select></div>
                    <div class="form-group"><label class="form-label">生效日期</label><input class="form-input" type="date" id="dccMetaEffective" value="${escapeHTML(pkg.effectiveDate || '')}"></div>
                    <div class="form-group"><label class="form-label">上传时间</label><input class="form-input" type="date" id="dccMetaUpload" value="${escapeHTML(pkg.uploadDate || pkg.createdAt || '')}"></div>
                    <div class="form-group"><label class="form-label">复审日期</label><input class="form-input" type="date" id="dccMetaReview" value="${escapeHTML(pkg.reviewDate || '')}"></div>
                `;
                const submit = document.getElementById('modalSubmitBtn');
                submit.textContent = '保存元数据';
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
                            dept: meta.dept,
                            moduleId: meta.moduleId,
                            processId: meta.processId,
                            dccId: pkg?.id || '',
                            role: role || '',
                        },
                    }),
                });
            } catch (_) {}
        },

        findDccFile(pkgId, fileId) {
            const node = this.getDccNode();
            const pkg = this.getDccFilePackages(node).find(item => String(item.id) === String(pkgId));
            if (!pkg) return { pkg: null, file: null };
            const file = [...this.getDccPackageFiles(pkg, 'mainFiles'), ...this.getDccPackageFiles(pkg, 'attachments')].find(item => String(item.id) === String(fileId));
            return { pkg, file };
        },

        async recordDccRead(file, pkg, action = 'view') {
            try {
                const meta = this.getDccTargetMeta();
                await fetch('/api/dcc/reads', {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        dept: meta.dept,
                        moduleId: meta.moduleId,
                        processId: meta.processId,
                        dccId: pkg?.id || '',
                        fileId: file?.fileId || file?.id || '',
                        fileName: file?.name || '',
                        fileRole: file?.role || file?.kind || '',
                        action,
                    }),
                });
                await this.refreshDccReads(false);
            } catch (_) {}
        },

        async viewDccFile(pkgId, fileId) {
            try {
                const { pkg, file } = this.findDccFile(pkgId, fileId);
                if (!file) return;
                if (file.fileId) {
                    window.open('/api/attachments/' + file.fileId, '_blank');
                } else if (file.data) {
                    downloadBlobFile(file.data, file.name);
                }
                this.recordDccRead(file, pkg, 'view');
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
            customConfirm("确定要删除此节点上的历史 PDF 附件吗？", async () => {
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
            customConfirm("确定删除这个 DCC 附件吗？", async () => {
                try {
                    const node = this.getDccNode();
                    const dccFiles = this.ensureDccFiles(node);
                    const pkg = dccFiles.find(item => String(item.id) === String(pkgId));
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
                    if (node.pdf && removedFiles.some(file =>
                        (node.pdf.fileId && file.fileId && String(node.pdf.fileId) === String(file.fileId)) ||
                        (node.pdf.data && file.data && String(node.pdf.data) === String(file.data)) ||
                        (node.pdf.name && file.name && String(node.pdf.name).trim().toLowerCase() === String(file.name).trim().toLowerCase())
                    )) {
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
            customConfirm("确定删除整个 DCC 文件库吗？", async () => {
                try {
                    const node = this.getDccNode();
                    node.dccFiles = this.ensureDccFiles(node).filter(item => String(item.id) !== String(pkgId));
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
                const params = new URLSearchParams({ dept: meta.dept, moduleId: meta.moduleId });
                if (meta.processId) params.set('processId', meta.processId);
                const res = await fetch('/api/dcc/reads?' + params.toString(), { credentials: 'include' });
                const result = await res.json();
                if (!result.ok) throw new Error(result.error || '读取查阅记录失败');
                this._dccReadRecords = result.items || [];
                this.renderDccManager();
                if (showMessage) showToast('查阅记录已刷新');
            } catch (err) {
                if (showMessage) showToast(err.message || '查阅记录读取失败', 'error');
            }
        },

        exportDccReads() {
            const meta = this.getDccTargetMeta();
            const params = new URLSearchParams({ dept: meta.dept, moduleId: meta.moduleId });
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

        // ===== 跨节点稽核总览 =====
        collectAuditOverviewData(scope = 'all') {
            const allDepts = scope === 'all'
                ? null
                : (Array.isArray(scope) ? scope : [scope]);
            const modules = Array.isArray(this.data.arch)
                ? this.data.arch.filter(m => !allDepts || allDepts.includes(m.dept))
                : [];

            let totalChecks = 0, totalOk = 0, totalIssues = 0, totalNa = 0, totalUnchecked = 0, totalEvidence = 0;
            const sevTotals = { major: 0, normal: 0, minor: 0 };
            const moduleRows = [];
            const issueRows = [];
            const deptAgg = new Map();
            let auditedNodes = 0, totalNodes = 0;

            for (const m of modules) {
                const subs = Array.isArray(m.subs) ? m.subs : [];
                let modChecks = 0, modOk = 0, modIssues = 0, modNa = 0, modUnchecked = 0;
                let modAuditedNodes = 0;
                const processRows = [];
                for (const s of subs) {
                    totalNodes++;
                    const items = this.getExecutionAuditItems(s);
                    const stats = this.getExecutionAuditStats(items);
                    const hasRecord = !!(s.executionAudit && s.executionAudit.updatedAt);
                    if (hasRecord) { auditedNodes++; modAuditedNodes++; }
                    modChecks += stats.total;
                    modOk += stats.ok;
                    modIssues += stats.issues;
                    modNa += stats.na;
                    modUnchecked += (stats.total - stats.checked);
                    totalEvidence += stats.evidenceCount;
                    sevTotals.major += stats.bySeverity?.major || 0;
                    sevTotals.normal += stats.bySeverity?.normal || 0;
                    sevTotals.minor += stats.bySeverity?.minor || 0;

                    processRows.push({
                        moduleId: m.id, pId: s.id,
                        process: s.l2 || '未命名流程', level: s.level || '',
                        status: s.status || '',
                        total: stats.total, ok: stats.ok, issues: stats.issues, unchecked: stats.total - stats.checked,
                        rate: stats.total ? Math.round((stats.ok / stats.total) * 100) : 0,
                        hasRecord, updatedAt: s.executionAudit?.updatedAt || '',
                    });

                    items.forEach(item => {
                        if (['partial', 'issue', 'evidence'].includes(item.result)) {
                            issueRows.push({
                                dept: m.dept || '-',
                                module: m.l1 || '-',
                                process: s.l2 || '-',
                                moduleId: m.id, pId: s.id,
                                category: this.auditCategoryLabel(this.inferExecutionAuditCategory(item)),
                                task: item.task || '',
                                owner: item.owner || '',
                                result: this.auditResultLabel(item.result),
                                resultRaw: item.result,
                                severity: this.auditSeverityLabel(item.severity),
                                severityRaw: item.severity,
                                issue: item.issue || '',
                                action: item.action || '',
                                due: item.due || '',
                                auditNote: item.auditNote || '',
                                evidenceCount: Array.isArray(item.evidenceFiles) ? item.evidenceFiles.length : 0,
                            });
                        }
                    });
                }
                totalChecks += modChecks; totalOk += modOk; totalIssues += modIssues; totalNa += modNa; totalUnchecked += modUnchecked;
                moduleRows.push({
                    id: m.id, dept: m.dept || '-', module: m.l1 || '-', processes: subs.length,
                    auditedNodes: modAuditedNodes,
                    total: modChecks, ok: modOk, issues: modIssues, unchecked: modUnchecked,
                    rate: modChecks ? Math.round((modOk / modChecks) * 100) : 0,
                    processRows,
                });

                const d = m.dept || '-';
                if (!deptAgg.has(d)) deptAgg.set(d, { dept: d, modules: 0, total: 0, ok: 0, issues: 0, audited: 0, nodes: 0 });
                const da = deptAgg.get(d);
                da.modules++; da.total += modChecks; da.ok += modOk; da.issues += modIssues;
                da.audited += modAuditedNodes; da.nodes += subs.length;
            }

            // 责任部门 × 严重度 堆叠（按 issue.owner 文本拆分）
            const ownerSevAgg = new Map();
            issueRows.forEach(i => {
                const owner = (i.owner || '').split(/[/、,，;；]/)[0].trim() || '未填责任';
                if (!ownerSevAgg.has(owner)) ownerSevAgg.set(owner, { owner, major: 0, normal: 0, minor: 0, none: 0 });
                const a = ownerSevAgg.get(owner);
                if (a[i.severityRaw] !== undefined) a[i.severityRaw]++;
                else a.none++;
            });
            const ownerSevRows = Array.from(ownerSevAgg.values())
                .sort((a, b) => (b.major * 3 + b.normal * 2 + b.minor) - (a.major * 3 + a.normal * 2 + a.minor))
                .slice(0, 10);

            // 时间趋势（按 plan.auditActual / executionAudit.updatedAt 月份分组）
            const monthAgg = new Map();
            const today = new Date(); const minM = today.getMonth() - 11; const minY = today.getFullYear();
            for (let i = 0; i < 12; i++) {
                const d = new Date(today.getFullYear(), today.getMonth() - 11 + i, 1);
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                monthAgg.set(key, { month: key, audited: 0, issues: 0 });
            }
            modules.forEach(m => (m.subs || []).forEach(s => {
                if (s.executionAudit?.updatedAt) {
                    const d = new Date(s.executionAudit.updatedAt);
                    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                    if (monthAgg.has(key)) {
                        monthAgg.get(key).audited++;
                        const items = Array.isArray(s.executionAudit.items) ? s.executionAudit.items : [];
                        monthAgg.get(key).issues += items.filter(it => ['partial', 'issue', 'evidence'].includes(it.result)).length;
                    }
                }
            }));
            const trendRows = Array.from(monthAgg.values());

            // 待稽核流程节点（无 executionAudit.updatedAt）+ 稽核员个人最近完成
            const pendingNodes = [];
            const recentAudits = [];
            modules.forEach(m => (m.subs || []).forEach(s => {
                const has = !!s.executionAudit?.updatedAt;
                if (!has) {
                    pendingNodes.push({ dept: m.dept, module: m.l1, process: s.l2, status: s.status || '', moduleId: m.id, pId: s.id });
                } else {
                    recentAudits.push({ dept: m.dept, module: m.l1, process: s.l2, updatedAt: s.executionAudit.updatedAt, moduleId: m.id, pId: s.id });
                }
            }));
            recentAudits.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

            // 未关闭问题（按截止日升序，无截止日排最后）
            const openIssues = issueRows.slice().sort((a, b) => {
                const da = a.due ? new Date(a.due).getTime() : Infinity;
                const db = b.due ? new Date(b.due).getTime() : Infinity;
                return da - db;
            });

            return {
                kpi: {
                    modules: modules.length,
                    nodes: totalNodes,
                    auditedNodes,
                    auditRate: totalNodes ? Math.round((auditedNodes / totalNodes) * 100) : 0,
                    total: totalChecks,
                    ok: totalOk,
                    issues: totalIssues,
                    na: totalNa,
                    unchecked: totalUnchecked,
                    passRate: totalChecks ? Math.round((totalOk / totalChecks) * 100) : 0,
                    evidence: totalEvidence,
                    sev: sevTotals,
                },
                moduleRows: moduleRows.sort((a, b) => b.issues - a.issues || b.total - a.total),
                issueRows,
                deptRows: Array.from(deptAgg.values()).sort((a, b) => b.issues - a.issues || b.total - a.total),
                ownerSevRows,
                trendRows,
                pendingNodes,
                recentAudits,
                openIssues,
            };
        },

        renderAuditOverviewHtml(scope) {
            const data = this.collectAuditOverviewData(scope);
            const k = data.kpi;
            const scopeLabel = (scope === 'all' || !scope) ? '全公司' : (Array.isArray(scope) ? scope.join(' / ') : scope);

            const showDeptCol = scope === 'all' || (Array.isArray(scope) && scope.length > 1);
            const showDeptChart = showDeptCol;
            const fmtDate = (s) => { if (!s) return '-'; const d = new Date(s); if (isNaN(d)) return s; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
            const fmtDateTime = (s) => { if (!s) return '-'; const d = new Date(s); if (isNaN(d)) return s; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
            const isOverdue = (s) => s && new Date(s).getTime() < Date.now();

            // ---- 部门汇总表（仅多部门 scope）----
            const deptTblHtml = showDeptCol ? `
                <h3 class="aov-h">📋 按部门汇总<span class="aov-cnt">${data.deptRows.length}</span></h3>
                <div class="aov-card">
                    <table class="aov-tbl">
                        <thead><tr><th>部门</th><th class="num">业务模块</th><th class="num">已稽核 / 总节点</th><th class="num">检查项</th><th class="num">已执行</th><th class="num">问题项</th><th>合格率</th></tr></thead>
                        <tbody>${data.deptRows.map(d => `
                            <tr>
                                <td class="strong">${escapeHTML(d.dept)}</td>
                                <td class="num">${d.modules}</td>
                                <td class="num">${d.audited} / ${d.nodes}</td>
                                <td class="num">${d.total}</td>
                                <td class="num ok">${d.ok}</td>
                                <td class="num ${d.issues ? 'issue' : ''}">${d.issues}</td>
                                <td class="aov-rate-cell">${d.total ? this.aovBarHtml(Math.round(d.ok / d.total * 100)) : '<span class="muted">-</span>'}</td>
                            </tr>`).join('') || '<tr><td colspan="7" class="muted">暂无数据</td></tr>'}
                        </tbody>
                    </table>
                </div>` : '';

            // ---- 模块汇总（可展开）----
            const moduleTblHtml = `
                <h3 class="aov-h">📦 按业务模块汇总（按问题数倒序）<span class="aov-cnt">${data.moduleRows.length}</span></h3>
                <div class="aov-card">
                    <table class="aov-tbl">
                        <thead><tr>${showDeptCol ? '<th>部门</th>' : ''}<th>业务模块</th><th class="num">流程节点</th><th class="num">已稽核</th><th class="num">检查项</th><th class="num">问题</th><th>合格率</th><th></th></tr></thead>
                        <tbody>${data.moduleRows.map(m => `
                            <tr class="aov-mod-row" data-mod="${escapeHTML(m.id)}" onclick="app.toggleAuditOverviewModule('${escapeJSStr(m.id)}')">
                                ${showDeptCol ? `<td>${escapeHTML(m.dept)}</td>` : ''}
                                <td class="strong">${escapeHTML(m.module)}</td>
                                <td class="num">${m.processes}</td>
                                <td class="num">${m.auditedNodes} / ${m.processes}</td>
                                <td class="num">${m.total}</td>
                                <td class="num ${m.issues ? 'issue' : ''}">${m.issues}</td>
                                <td class="aov-rate-cell">${m.total ? this.aovBarHtml(m.rate) : '<span class="muted">-</span>'}</td>
                                <td class="aov-expand-cell"><span class="aov-expand-ic">▸</span></td>
                            </tr>
                            <tr class="aov-mod-detail" data-mod-detail="${escapeHTML(m.id)}" hidden>
                                <td colspan="${showDeptCol ? 8 : 7}" class="aov-mod-detail-cell">
                                    <table class="aov-tbl aov-sub-tbl">
                                        <thead><tr><th>流程节点</th><th>层级</th><th>状态</th><th class="num">检查项</th><th class="num">已执行</th><th class="num">问题</th><th class="num">未检查</th><th>合格率</th><th>记录</th><th></th></tr></thead>
                                        <tbody>${m.processRows.map(p => `
                                            <tr>
                                                <td>${escapeHTML(p.process)}</td>
                                                <td>${escapeHTML(p.level)}</td>
                                                <td>${escapeHTML(p.status)}</td>
                                                <td class="num">${p.total}</td>
                                                <td class="num ok">${p.ok}</td>
                                                <td class="num ${p.issues ? 'issue' : ''}">${p.issues}</td>
                                                <td class="num ${p.unchecked ? 'warn' : ''}">${p.unchecked}</td>
                                                <td class="aov-rate-cell">${p.total ? this.aovBarHtml(p.rate) : '<span class="muted">-</span>'}</td>
                                                <td>${p.hasRecord ? '<span class="aov-tag-ok">已稽核</span>' : '<span class="aov-tag-todo">未稽核</span>'}</td>
                                                <td><button class="aov-jump-btn" onclick="event.stopPropagation(); app.jumpToAuditFromOverview('${escapeJSStr(m.id)}', '${escapeJSStr(p.pId)}')">→ 稽核</button></td>
                                            </tr>`).join('')}
                                        </tbody>
                                    </table>
                                </td>
                            </tr>`).join('')}
                        </tbody>
                    </table>
                </div>`;

            // ---- 问题清单 ----
            const issueTblHtml = `
                <h3 class="aov-h">
                    🛠 问题清单<span class="aov-cnt">${data.issueRows.length}</span>
                    <span class="aov-h-actions">
                            <select class="aov-filter" onchange="app.filterAuditOverviewIssues(this)">
                                <option value="">全部判定</option>
                                <option value="partial">部分执行</option>
                                <option value="issue">未执行</option>
                                <option value="evidence">无证据</option>
                            </select>
                            <select class="aov-filter" onchange="app.filterAuditOverviewIssues(this)" data-aov-filter="severity">
                                <option value="">全部严重度</option>
                                <option value="major">重大</option>
                                <option value="normal">一般</option>
                                <option value="minor">轻微</option>
                            </select>
                        <button class="aov-export-btn-sm" onclick="app.exportAuditOverviewIssues()">📤 导出</button>
                    </span>
                </h3>
                <div class="aov-card">
                    <div class="aov-issue-wrap">
                        <table class="aov-tbl" id="aovIssueTbl">
                            <thead><tr>${showDeptCol ? '<th>部门</th>' : ''}<th>业务模块</th><th>流程节点</th><th>类别</th><th>检查重点</th><th>责任</th><th>判定</th><th>等级</th><th>问题描述</th><th>整改要求</th><th>截止</th><th class="num">证据</th><th></th></tr></thead>
                            <tbody>${data.issueRows.map(i => `
                                <tr data-result="${escapeHTML(i.resultRaw)}" data-severity="${escapeHTML(i.severityRaw || '')}">
                                    ${showDeptCol ? `<td>${escapeHTML(i.dept)}</td>` : ''}
                                    <td>${escapeHTML(i.module)}</td>
                                    <td>${escapeHTML(i.process)}</td>
                                    <td>${escapeHTML(i.category)}</td>
                                    <td class="strong">${escapeHTML(i.task)}</td>
                                    <td>${escapeHTML(i.owner)}</td>
                                    <td><span class="aov-pill result-${escapeHTML(i.resultRaw)}">${escapeHTML(i.result)}</span></td>
                                    <td><span class="aov-pill severity-${escapeHTML(i.severityRaw || 'none')}">${escapeHTML(i.severity)}</span></td>
                                    <td>${escapeHTML(i.issue)}</td>
                                    <td>${escapeHTML(i.action)}</td>
                                    <td class="${isOverdue(i.due) ? 'aov-overdue' : ''}">${escapeHTML(i.due)}</td>
                                    <td class="num">${i.evidenceCount}</td>
                                    <td><button class="aov-jump-btn" onclick="app.jumpToAuditFromOverview('${escapeJSStr(i.moduleId)}', '${escapeJSStr(i.pId)}')">→</button></td>
                                </tr>`).join('') || `<tr><td colspan="${showDeptCol ? 13 : 12}" class="muted" style="text-align:center;padding:24px;">无未通过项 🎉</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>`;

            // ---- 待稽核 + 未关闭 + 最近稽核（部门 / 稽核员视角）----
            const pendingHtml = `
                <div class="aov-card aov-mini-card">
                    <div class="aov-mini-head">⏳ 待稽核流程节点<span class="aov-cnt">${data.pendingNodes.length}</span></div>
                    <div class="aov-mini-wrap">
                        <table class="aov-tbl aov-mini-tbl">
                            <thead><tr>${showDeptCol ? '<th>部门</th>' : ''}<th>业务模块</th><th>流程节点</th><th>状态</th><th></th></tr></thead>
                            <tbody>${data.pendingNodes.slice(0, 50).map(p => `
                                <tr>
                                    ${showDeptCol ? `<td>${escapeHTML(p.dept)}</td>` : ''}
                                    <td>${escapeHTML(p.module || '-')}</td>
                                    <td>${escapeHTML(p.process || '-')}</td>
                                    <td>${escapeHTML(p.status || '-')}</td>
                                    <td><button class="aov-jump-btn" onclick="app.jumpToAuditFromOverview('${escapeJSStr(p.moduleId)}', '${escapeJSStr(p.pId)}')">开始稽核</button></td>
                                </tr>`).join('') || `<tr><td colspan="${showDeptCol ? 5 : 4}" class="muted" style="text-align:center;padding:18px;">全部节点已完成稽核 🎉</td></tr>`}
                            </tbody>
                        </table>
                        ${data.pendingNodes.length > 50 ? `<div class="aov-more">还有 ${data.pendingNodes.length - 50} 条未显示，请用部门视图筛选</div>` : ''}
                    </div>
                </div>`;

            const openIssuesHtml = `
                <div class="aov-card aov-mini-card">
                    <div class="aov-mini-head">🛠 未关闭问题（按截止日）<span class="aov-cnt">${data.openIssues.length}</span></div>
                    <div class="aov-mini-wrap">
                        <table class="aov-tbl aov-mini-tbl">
                            <thead><tr><th>截止</th>${showDeptCol ? '<th>部门</th>' : ''}<th>流程</th><th>责任</th><th>问题</th><th></th></tr></thead>
                            <tbody>${data.openIssues.slice(0, 30).map(i => `
                                <tr>
                                    <td class="${isOverdue(i.due) ? 'aov-overdue' : ''}">${escapeHTML(i.due || '-')}</td>
                                    ${showDeptCol ? `<td>${escapeHTML(i.dept)}</td>` : ''}
                                    <td>${escapeHTML(i.process)}</td>
                                    <td>${escapeHTML(i.owner)}</td>
                                    <td>${escapeHTML(i.issue || i.task)}</td>
                                    <td><button class="aov-jump-btn" onclick="app.jumpToAuditFromOverview('${escapeJSStr(i.moduleId)}', '${escapeJSStr(i.pId)}')">→</button></td>
                                </tr>`).join('') || `<tr><td colspan="${showDeptCol ? 6 : 5}" class="muted" style="text-align:center;padding:18px;">没有未关闭问题</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>`;

            const recentHtml = `
                <div class="aov-card aov-mini-card">
                    <div class="aov-mini-head">📅 最近稽核记录<span class="aov-cnt">${data.recentAudits.length}</span></div>
                    <div class="aov-mini-wrap">
                        <table class="aov-tbl aov-mini-tbl">
                            <thead><tr><th>时间</th>${showDeptCol ? '<th>部门</th>' : ''}<th>业务模块</th><th>流程节点</th><th></th></tr></thead>
                            <tbody>${data.recentAudits.slice(0, 10).map(r => `
                                <tr>
                                    <td>${fmtDateTime(r.updatedAt)}</td>
                                    ${showDeptCol ? `<td>${escapeHTML(r.dept)}</td>` : ''}
                                    <td>${escapeHTML(r.module || '-')}</td>
                                    <td>${escapeHTML(r.process || '-')}</td>
                                    <td><button class="aov-jump-btn" onclick="app.jumpToAuditFromOverview('${escapeJSStr(r.moduleId)}', '${escapeJSStr(r.pId)}')">→</button></td>
                                </tr>`).join('') || `<tr><td colspan="${showDeptCol ? 5 : 4}" class="muted" style="text-align:center;padding:18px;">暂无稽核记录</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>`;

            return `
                <div class="aov-page" data-version="20260611-audit-overview-flat-v3">
                    <header class="aov-page-head">
                        <div class="aov-page-title">
                            <h2>🔍 稽核总览</h2>
                            <span class="aov-scope">${escapeHTML(scopeLabel)}</span>
                        </div>
                        <div class="aov-page-actions">
                            <button class="aov-export-btn" onclick="app.exportAuditOverviewIssues()">📤 导出问题清单</button>
                        </div>
                    </header>

                    <div class="aov-kpi-strip">
                        <div class="aov-kpi"><div class="lbl">业务模块</div><div class="val">${k.modules}</div></div>
                        <div class="aov-kpi"><div class="lbl">流程节点</div><div class="val">${k.nodes}</div></div>
                        <div class="aov-kpi"><div class="lbl">已稽核节点</div><div class="val">${k.auditedNodes}<em>/${k.nodes}</em></div></div>
                        <div class="aov-kpi"><div class="lbl">检查项</div><div class="val">${k.total}</div></div>
                        <div class="aov-kpi"><div class="lbl">已执行</div><div class="val ok">${k.ok}</div></div>
                        <div class="aov-kpi"><div class="lbl">问题项</div><div class="val issue">${k.issues}</div></div>
                        <div class="aov-kpi"><div class="lbl">未检查</div><div class="val warn">${k.unchecked}</div></div>
                        <div class="aov-kpi"><div class="lbl">合格率</div><div class="val rate">${k.passRate}<em>%</em></div></div>
                    </div>

                    <h3 class="aov-h">📊 数据分析</h3>
                    <div class="aov-charts">
                        ${showDeptChart ? `
                        <div class="aov-chart-cell aov-chart-w2"><div class="aov-chart-head">各部门稽核合格率 / 覆盖率 / 问题数</div><div class="aov-chart-box"><canvas id="aov-chart-dept"></canvas></div></div>
                        <div class="aov-chart-cell"><div class="aov-chart-head">问题严重度分布</div><div class="aov-chart-box"><canvas id="aov-chart-sev"></canvas></div></div>
                        ` : `
                        <div class="aov-chart-cell"><div class="aov-chart-head">问题严重度分布</div><div class="aov-chart-box"><canvas id="aov-chart-sev"></canvas></div></div>
                        <div class="aov-chart-cell"><div class="aov-chart-head">节点稽核覆盖率</div><div class="aov-chart-box aov-cov-chart-wrap"><canvas id="aov-chart-coverage"></canvas><div class="aov-cov-center"><b>${k.auditRate}%</b><span>${k.auditedNodes} / ${k.nodes}</span></div></div></div>
                        <div class="aov-chart-cell"><div class="aov-chart-head">附加指标</div><div class="aov-side-kpis">
                            <div class="aov-side-kpi sev-major"><b>${k.sev.major}</b><span>重大</span></div>
                            <div class="aov-side-kpi sev-normal"><b>${k.sev.normal}</b><span>一般</span></div>
                            <div class="aov-side-kpi sev-minor"><b>${k.sev.minor}</b><span>轻微</span></div>
                            <div class="aov-side-kpi sev-evi"><b>${k.evidence}</b><span>证据数</span></div>
                        </div></div>
                        `}
                        <div class="aov-chart-cell aov-chart-w2"><div class="aov-chart-head">业务模块问题数 TOP 10</div><div class="aov-chart-box"><canvas id="aov-chart-mod"></canvas></div></div>
                        <div class="aov-chart-cell"><div class="aov-chart-head">责任部门 × 严重度（堆叠）</div><div class="aov-chart-box"><canvas id="aov-chart-ownerSev"></canvas></div></div>
                        <div class="aov-chart-cell aov-chart-w3"><div class="aov-chart-head">近 12 个月稽核活动趋势</div><div class="aov-chart-box"><canvas id="aov-chart-trend"></canvas></div></div>
                    </div>

                    <h3 class="aov-h">🔧 工作面板</h3>
                    <div class="aov-sec-grid">
                        ${pendingHtml}
                        ${openIssuesHtml}
                        ${recentHtml}
                    </div>

                    ${deptTblHtml}
                    ${moduleTblHtml}
                    ${issueTblHtml}
                </div>`;
        },

        aovBarHtml(pct, size) {
            const cls = size === 'lg' ? 'aov-bar-lg' : '';
            const safePct = Math.max(0, Math.min(100, pct || 0));
            return `<div class="aov-bar ${cls}"><i style="width:${safePct}%"></i><span>${safePct}%</span></div>`;
        },

        toggleAuditOverviewModule(modId) {
            const detail = document.querySelector(`tr[data-mod-detail="${CSS.escape(modId)}"]`);
            const ic = document.querySelector(`tr[data-mod="${CSS.escape(modId)}"] .aov-expand-ic`);
            if (!detail) return;
            detail.hidden = !detail.hidden;
            if (ic) ic.textContent = detail.hidden ? '▸' : '▾';
        },

        filterAuditOverviewIssues(select) {
            const isSeverity = select.dataset.aovFilter === 'severity';
            const value = select.value;
            const tbl = document.getElementById('aovIssueTbl');
            if (!tbl) return;
            tbl.querySelectorAll('tbody tr').forEach(tr => {
                const matchResult = isSeverity ? true : (!value || tr.dataset.result === value);
                const matchSev = isSeverity ? (!value || tr.dataset.severity === value) : true;
                // 复合筛选：保留两个 select 当前值
                const allFilters = Array.from(tbl.parentElement.parentElement.querySelectorAll('.aov-filter'));
                let visible = true;
                for (const f of allFilters) {
                    if (!f.value) continue;
                    if (f.dataset.aovFilter === 'severity') {
                        if (tr.dataset.severity !== f.value) visible = false;
                    } else {
                        if (tr.dataset.result !== f.value) visible = false;
                    }
                }
                tr.hidden = !visible;
            });
        },

        exportAuditOverviewIssues() {
            const tbl = document.getElementById('aovIssueTbl');
            if (!tbl) return;
            const headers = Array.from(tbl.querySelectorAll('thead th')).map(th => th.textContent.trim()).slice(0, -1);
            const rows = Array.from(tbl.querySelectorAll('tbody tr')).filter(tr => !tr.hidden).map(tr => {
                return Array.from(tr.querySelectorAll('td')).slice(0, headers.length).map(td => td.textContent.trim());
            });
            if (!rows.length) {
                if (typeof showToast === 'function') showToast('当前筛选下没有问题项', 'info');
                return;
            }
            const csv = '﻿' + [headers, ...rows].map(r => r.map(c => {
                const s = String(c ?? '').replace(/"/g, '""');
                return /[",\n\r]/.test(s) ? `"${s}"` : s;
            }).join(',')).join('\r\n');
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const stamp = new Date().toISOString().slice(0, 10);
            a.href = url;
            a.download = `稽核总览_问题清单_${stamp}.csv`;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        },

        jumpToAuditFromOverview(moduleId, pId) {
            this.openModal('executionAudit', { moduleId, pId });
        },

        openAuditOverview(scope) { this.showAuditOverviewView(scope); },

        async renderAuditOverviewPage(scope) {
            const container = document.getElementById('mainContent');
            if (!container) return;
            const html = this.renderAuditOverviewHtml(scope);
            container.innerHTML = html;
            // 等下一帧确保 DOM 挂上再画
            await new Promise(r => requestAnimationFrame(r));
            if (typeof ensureChartLibraries === 'function') {
                try { await ensureChartLibraries(); } catch (_) {}
            }
            this.renderAuditOverviewCharts(scope);
        },

        renderAuditOverviewCharts(scope) {
            const data = this.collectAuditOverviewData(scope);
            const Chart = window.Chart;
            if (!Chart) return;
            ['aov-chart-dept', 'aov-chart-sev', 'aov-chart-mod', 'aov-chart-coverage', 'aov-chart-ownerSev', 'aov-chart-trend'].forEach(id => {
                const c = Chart.getChart(id);
                if (c) c.destroy();
            });
            const baseFont = { family: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif', size: 11 };

            const showDeptChart = scope === 'all' || (Array.isArray(scope) && scope.length > 1);

            // 1) 各部门稽核合格率 vs 覆盖率（双柱）
            if (showDeptChart) {
                const ctx = document.getElementById('aov-chart-dept')?.getContext('2d');
                if (ctx) {
                    const top = data.deptRows.slice(0, 12);
                    new Chart(ctx, {
                        type: 'bar',
                        data: {
                            labels: top.map(d => d.dept),
                            datasets: [
                                { label: '合格率%', data: top.map(d => d.total ? Math.round(d.ok / d.total * 100) : 0), backgroundColor: '#52c41a', borderRadius: 4 },
                                { label: '覆盖率%（已稽核节点比例）', data: top.map(d => d.nodes ? Math.round(d.audited / d.nodes * 100) : 0), backgroundColor: '#1677ff', borderRadius: 4 },
                                { label: '问题数', data: top.map(d => d.issues), backgroundColor: '#ff4d4f', borderRadius: 4, yAxisID: 'y1' },
                            ]
                        },
                        options: {
                            responsive: true, maintainAspectRatio: false,
                            plugins: { legend: { position: 'top', labels: { font: { size: 11 } } } },
                            scales: {
                                y: { beginAtZero: true, max: 100, position: 'left', title: { display: true, text: '百分比 %', font: { size: 11 } }, grid: { color: '#f0f0f0' } },
                                y1: { beginAtZero: true, position: 'right', title: { display: true, text: '问题数', font: { size: 11 } }, grid: { drawOnChartArea: false } },
                                x: { ticks: { font: { size: 11 }, autoSkip: false, maxRotation: 30, minRotation: 30 } },
                            },
                        }
                    });
                }
            }

            // 2) 严重度分布饼图
            const ctxSev = document.getElementById('aov-chart-sev')?.getContext('2d');
            if (ctxSev) {
                const sev = data.kpi.sev;
                const total = sev.major + sev.normal + sev.minor;
                new Chart(ctxSev, {
                    type: 'doughnut',
                    data: {
                        labels: ['重大', '一般', '轻微'],
                        datasets: [{
                            data: [sev.major, sev.normal, sev.minor],
                            backgroundColor: ['#ff4d4f', '#faad14', '#a0d911'],
                            borderWidth: 2, borderColor: '#fff',
                        }],
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false, cutout: '60%',
                        plugins: {
                            legend: { position: 'right', labels: { font: { size: 12 } } },
                            tooltip: { callbacks: { label: (c) => `${c.label}: ${c.parsed} ${total ? `(${Math.round(c.parsed / total * 100)}%)` : ''}` } },
                        },
                    }
                });
            }

            // 3) 模块问题 Top 10 柱图
            const ctxMod = document.getElementById('aov-chart-mod')?.getContext('2d');
            if (ctxMod) {
                const top = data.moduleRows.filter(m => m.issues > 0).slice(0, 10);
                new Chart(ctxMod, {
                    type: 'bar',
                    data: {
                        labels: top.map(m => `${m.dept} · ${m.module}`),
                        datasets: [{ label: '问题项', data: top.map(m => m.issues), backgroundColor: '#ff4d4f', borderRadius: 4 }],
                    },
                    options: {
                        indexAxis: 'y',
                        responsive: true, maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        scales: {
                            x: { beginAtZero: true, ticks: { stepSize: 1, font: { size: 11 } }, grid: { color: '#f0f0f0' } },
                            y: { ticks: { font: { size: 11 } } },
                        },
                    }
                });
            }

            // 4) 节点覆盖率甜甜圈
            const ctxCov = document.getElementById('aov-chart-coverage')?.getContext('2d');
            if (ctxCov) {
                const k = data.kpi;
                new Chart(ctxCov, {
                    type: 'doughnut',
                    data: {
                        labels: ['已稽核节点', '未稽核节点'],
                        datasets: [{
                            data: [k.auditedNodes, Math.max(0, k.nodes - k.auditedNodes)],
                            backgroundColor: ['#1677ff', '#f0f0f0'],
                            borderWidth: 2, borderColor: '#fff',
                        }],
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false, cutout: '72%',
                        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.label}: ${c.parsed}` } } },
                    }
                });
            }

            // 5) 责任部门 × 严重度 堆叠柱图
            const ctxOwnerSev = document.getElementById('aov-chart-ownerSev')?.getContext('2d');
            if (ctxOwnerSev) {
                const top = data.ownerSevRows || [];
                new Chart(ctxOwnerSev, {
                    type: 'bar',
                    data: {
                        labels: top.map(r => r.owner),
                        datasets: [
                            { label: '重大', data: top.map(r => r.major), backgroundColor: '#ff4d4f', borderRadius: 4, stack: 's' },
                            { label: '一般', data: top.map(r => r.normal), backgroundColor: '#faad14', borderRadius: 4, stack: 's' },
                            { label: '轻微', data: top.map(r => r.minor), backgroundColor: '#a0d911', borderRadius: 4, stack: 's' },
                            { label: '未分级', data: top.map(r => r.none), backgroundColor: '#bfbfbf', borderRadius: 4, stack: 's' },
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        plugins: { legend: { position: 'top', labels: { font: baseFont } } },
                        scales: {
                            x: { stacked: true, ticks: { font: baseFont, autoSkip: false, maxRotation: 35, minRotation: 25 } },
                            y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1, font: baseFont }, grid: { color: '#f0f0f0' } },
                        },
                    }
                });
            }

            // 6) 月度活动趋势（已稽核节点数 + 问题数）
            const ctxTrend = document.getElementById('aov-chart-trend')?.getContext('2d');
            if (ctxTrend) {
                const rows = data.trendRows || [];
                new Chart(ctxTrend, {
                    type: 'line',
                    data: {
                        labels: rows.map(r => r.month),
                        datasets: [
                            { label: '本月已稽核节点', data: rows.map(r => r.audited), borderColor: '#1677ff', backgroundColor: 'rgba(22,119,255,.12)', tension: 0.3, fill: true, pointRadius: 3 },
                            { label: '本月新增问题', data: rows.map(r => r.issues), borderColor: '#ff4d4f', backgroundColor: 'rgba(255,77,79,.10)', tension: 0.3, fill: true, pointRadius: 3 },
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        plugins: { legend: { position: 'top', labels: { font: baseFont } } },
                        scales: {
                            x: { ticks: { font: baseFont } },
                            y: { beginAtZero: true, ticks: { stepSize: 1, font: baseFont }, grid: { color: '#f0f0f0' } },
                        },
                    }
                });
            }
        },

        showAuditOverviewView(scope) {
            if (!this.isSpecialAdmin()) {
                if (typeof showToast === 'function') showToast('稽核总览仅管理员可查看', 'error');
                return;
            }
            try {
                this.currentViewType = 'auditOverview';
                this.currentAuditOverviewScope = scope || 'all';
                this.currentDept = null;
                document.querySelectorAll('#deptNav .nav-item, #deptNav .nav-org-row').forEach(el => el.classList.remove('active'));
                ['btnOverview', 'btnPlan', 'btnOrgChart', 'btnAuditOverview'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.classList.toggle('active', id === 'btnAuditOverview');
                });
                document.getElementById('headerAddBtn').style.display = 'none';
                const scopeLabel = (scope === 'all' || !scope) ? '全公司' : (Array.isArray(scope) ? scope.join(' / ') : scope);
                document.getElementById('viewTitle').innerText = `🔍 稽核总览 · ${scopeLabel}`;
                this.renderAuditOverviewPage(scope);
            } catch (e) { console.error(e); }
        },

        async openPdfFolder(deptName) {
            try {
                document.getElementById('pdfFolderTitle').innerText = deptName ? `${deptName} 文件库` : `公司全局文件库`;
                document.getElementById('pdfFolderBody').innerHTML = `<div class="dcc-ledger-loading">正在加载文件台账...</div>`;
                document.getElementById('pdfFolderModal').showModal();

                const params = new URLSearchParams();
                if (deptName) params.set('dept', deptName);
                const res = await fetch('/api/dcc/files' + (params.toString() ? `?${params.toString()}` : ''), {
                    credentials: 'include',
                    cache: 'no-store',
                });
                let result = {};
                try { result = await res.json(); } catch (_) {}
                if (!res.ok || result.ok === false) {
                    throw new Error(result.error || '文件库加载失败');
                }

                const packages = Array.isArray(result.packages)
                    ? result.packages
                    : (Array.isArray(result.items) ? result.items.map(item => ({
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
                const seenFileCards = new Set();
                const normalizeFileCardDocKey = (value) => String(value || '')
                    .trim()
                    .toUpperCase()
                    .replace(/[＿_]/g, '-')
                    .replace(/[－–—]/g, '-')
                    .replace(/\s+/g, '')
                    .replace(/-?0[0-9]版$/i, '')
                    .replace(/-?V\d+(?:\.\d+)*$/i, '');
                const normalizeFileCardTitleKey = (value) => String(value || '')
                    .trim()
                    .toUpperCase()
                    .replace(/[＿_]/g, '-')
                    .replace(/[－–—]/g, '-')
                    .replace(/\s+/g, '')
                    .replace(/\.[A-Z0-9]+$/i, '')
                    .replace(/-?0[0-9]版$/i, '')
                    .replace(/-?V\d+(?:\.\d+)*$/i, '');
                packages.forEach((pkg) => {
                    const mainFiles = Array.isArray(pkg.mainFiles) && pkg.mainFiles.length
                        ? pkg.mainFiles
                        : [pkg.mainFile].filter(Boolean);
                    if (!mainFiles.length) return;
                    const mainFile = mainFiles[0];
                    const fileName = pkg.fileName || pkg.name || mainFile.name || '';
                    const rawStrongId = String(pkg.id || pkg.dccId || '').trim();
                    const strongId = rawStrongId && rawStrongId !== 'legacy-pdf' ? rawStrongId : '';
                    const fileId = String(mainFile.fileId || mainFile.id || '').trim();
                    const docKey = normalizeFileCardDocKey(pkg.docNo || mainFile.docNo || mainFile.fileNo);
                    const cardKey = docKey
                        ? `doc:${normalizeFileCardDocKey(pkg.dept)}:${docKey}`
                        : fileId
                            ? `file:${fileId}`
                            : [
                                normalizeFileCardDocKey(pkg.dept),
                                normalizeFileCardTitleKey(pkg.mountPath || pkg.mountPoint || `${pkg.module || ''}/${pkg.process || ''}`),
                                normalizeFileCardTitleKey(fileName || mainFile.name),
                                strongId ? `pkg:${strongId}` : '',
                            ].join('|');
                    if (seenFileCards.has(cardKey)) return;
                    seenFileCards.add(cardKey);
                    fileCards.push({
                        ...pkg,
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
                this._pdfFolderPackages = fileCards;
                this._pdfFolderDownloadFiles = [];

                const downloadButton = (file) => {
                    if (!file) return '<span class="dcc-muted">-</span>';
                    if (file.fileId) {
                        return `<a class="dcc-download" href="/api/attachments/${encodeURIComponent(file.fileId)}" target="_blank">下载</a>`;
                    }
                    if (file.data) {
                        const index = this._pdfFolderDownloadFiles.push(file) - 1;
                        return `<a class="dcc-download" href="javascript:void(0)" onclick="downloadBlobFile(app._pdfFolderDownloadFiles[${index}].data, app._pdfFolderDownloadFiles[${index}].name)">下载</a>`;
                    }
                    return '<span class="dcc-muted">-</span>';
                };

                const fileTypeLabel = (file) => {
                    const raw = String(file?.type || file?.role || file?.kind || file?.name || '文件').toLowerCase();
                    if (raw.includes('pdf')) return 'PDF';
                    if (raw.includes('excel') || raw.endsWith('.xlsx') || raw.endsWith('.xls')) return 'Excel';
                    if (raw.includes('word') || raw.endsWith('.docx') || raw.endsWith('.doc')) return 'Word';
                    if (raw.includes('image') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(raw)) return '图片';
                    if (raw.includes('flow')) return '流程图';
                    return '附件';
                };

                const cleanDate = (value) => String(value || '').slice(0, 10) || '-';
                const renderMount = (pkg) => {
                    const rawValues = pkg.mountPath ? [pkg.mountPath] : [pkg.module, pkg.process, pkg.mountPoint];
                    const pieces = [];
                    rawValues.forEach((value) => {
                        String(value || '')
                            .replace(/[>\\]+/g, '/')
                            .split('/')
                            .map(part => part.trim())
                            .filter(part => part && part !== '-')
                            .forEach((part) => {
                                if (!pieces.includes(part)) pieces.push(part);
                            });
                    });
                    return pieces.length ? pieces.join(' / ') : '-';
                };
                const renderAttachmentList = (attachments) => {
                    if (!attachments.length) return '<div class="dcc-attachment-empty">无下挂附件</div>';
                    return `
                        <details class="dcc-attachments">
                            <summary>下挂附件 ${attachments.length}</summary>
                            <div class="dcc-attachment-list">
                                ${attachments.map((file) => `
                                    <div class="dcc-attachment-item">
                                        <span class="dcc-file-type">${escapeHTML(fileTypeLabel(file))}</span>
                                        <span class="dcc-attachment-name" title="${escapeHTML(file.name || '未命名附件')}">${escapeHTML(file.name || '未命名附件')}</span>
                                        ${downloadButton(file)}
                                    </div>
                                `).join('')}
                            </div>
                        </details>
                    `;
                };
                
                let bodyHtml = '';
                if (fileCards.length === 0) {
                    bodyHtml = `<div class="dcc-ledger-empty">暂未发现任何已挂载的 DCC 文件</div>`;
                } else {
                    const rows = fileCards.map((pkg, index) => {
                        const mainFile = pkg.mainFile || {};
                        const attachments = Array.isArray(pkg.attachments) ? pkg.attachments : [];
                        const fileName = pkg.fileName || pkg.name || mainFile.name || '未命名文件';
                        return `
                            <article class="dcc-ledger-row">
                                <div class="dcc-ledger-file">
                                    <a class="dcc-file-name" title="${escapeHTML(fileName)}">${escapeHTML(fileName)}</a>
                                    ${renderAttachmentList(attachments)}
                                </div>
                                <div>${escapeHTML(pkg.docNo || '-')}</div>
                                <div><span class="dcc-tag">${escapeHTML(pkg.level || '-')}</span></div>
                                <div>${escapeHTML(pkg.dept || '-')}</div>
                                <div>${escapeHTML(pkg.owner || mainFile.uploadedBy || '-')}</div>
                                <div>${escapeHTML(cleanDate(pkg.effectiveDate || pkg.createdAt || mainFile.date))}</div>
                                <div>${escapeHTML(pkg.version || '-')}</div>
                                <div><span class="dcc-status">${escapeHTML(pkg.currentStatus || pkg.lifecycleStatus || '在用')}</span></div>
                                <div class="dcc-mount" title="${escapeHTML(renderMount(pkg))}">${escapeHTML(renderMount(pkg))}</div>
                                <div>${escapeHTML(cleanDate(pkg.uploadDate || pkg.uploadedAt || mainFile.date))}</div>
                                <div class="dcc-operation">
                                    ${downloadButton(mainFile)}
                                </div>
                            </article>
                        `;
                    }).join('');

                    bodyHtml = `
                        <div class="dcc-ledger-summary">共 ${fileCards.length} 份主文件。Excel、Word、图片、流程图显示在对应主文件下。</div>
                        <div class="dcc-ledger-scroll">
                            <div class="dcc-ledger-grid">
                                <div class="dcc-ledger-head">
                                    <span>文件名称</span>
                                    <span>文件编号</span>
                                    <span>层级</span>
                                    <span>归属部门</span>
                                    <span>Owner</span>
                                    <span>生效时间</span>
                                    <span>当前版本</span>
                                    <span>当前状态</span>
                                    <span>架构挂载点</span>
                                    <span>上传时间</span>
                                    <span>操作</span>
                                </div>
                                ${rows}
                            </div>
                        </div>
                    `;
                }
                document.getElementById('pdfFolderBody').innerHTML = bodyHtml;
            } catch(e) {
                console.error(e);
                document.getElementById('pdfFolderBody').innerHTML = `<div style="padding:50px; text-align:center; color:#ef4444;">${escapeHTML(e.message || '文件库加载失败')}</div>`;
                showToast(e.message || '文件库加载失败', 'error');
            }
        },

        showDccSourceData(index) {
            const pkg = Array.isArray(this._pdfFolderPackages) ? this._pdfFolderPackages[index] : null;
            if (!pkg) return showToast('未找到源数据', 'error');
            const mainFile = pkg.mainFile || {};
            const source = {
                dept: pkg.dept || '',
                module: pkg.module || '',
                process: pkg.process || '',
                moduleId: pkg.moduleId || '',
                processId: pkg.processId || '',
                dccId: pkg.dccId || pkg.id || '',
                source: pkg.source || '',
                legacy: !!pkg.legacy,
                mountPath: pkg.mountPath || pkg.mountPoint || '',
                fileId: mainFile.fileId || mainFile.id || '',
                fileName: pkg.fileName || pkg.name || mainFile.name || '',
                docNo: pkg.docNo || mainFile.docNo || mainFile.fileNo || '',
                mainFiles: (pkg.mainFiles || []).map(file => ({
                    id: file.id || '',
                    fileId: file.fileId || '',
                    name: file.name || '',
                    role: file.role || file.kind || '',
                })),
                attachments: (pkg.attachments || []).map(file => ({
                    id: file.id || '',
                    fileId: file.fileId || '',
                    name: file.name || '',
                    role: file.role || file.kind || '',
                })),
            };
            alert(JSON.stringify(source, null, 2));
        },

        renderDeptView() {
            try {
                const container = document.getElementById('mainContent');
                const deptData = Array.isArray(this.data.arch)
                    ? this.data.arch.filter(m => m.dept === this.currentDept)
                    : [];
                const stats = this.calcStats(deptData);
                const viewLabel = '部门数据概览';
                const auditOverviewButton = this.isSpecialAdmin() ? `<button class="btn btn-outline btn-small" onclick="app.openAuditOverview('${escapeJSStr(this.currentDept)}')" style="margin-right:8px;">📊 稽核总览</button>` : '';
                const pdfButton = `<button class="btn btn-outline btn-small" onclick="app.openPdfFolder('${escapeJSStr(this.currentDept)}')">📂 部门 PDF 文件库</button>`;
                
                const maxLevel = Math.max(stats.l1, stats.l2, stats.l3, stats.l4, 1);
                const maxStatus = Math.max(stats.published, stats.done, stats.doing, stats.todo, 1);
                const flowItems = [
                    { label: '管控节点', value: stats.total, sub: 'L2/L3' },
                    { label: '业务模块', value: stats.moduleTotal, sub: '架构' },
                    { label: '流程文件', value: stats.flowTotal, sub: '业务流' },
                    { label: 'SIPOC', value: stats.sipocDone, sub: '已梳理' },
                    { label: '主文件', value: stats.dccMain, sub: 'DCC' },
                    { label: '下挂附件', value: stats.dccAttachments, sub: 'L4' },
                    { label: '正式发布', value: stats.published, sub: '生效' },
                ];
                
                const dashHtml = `
                    <div class="dashboard-panel">
                        <div class="dash-header">
                            <span>📈 ${viewLabel}</span>
                            <div style="display:flex; gap:0; align-items:center;">${auditOverviewButton}${pdfButton}</div>
                        </div>
                        <div class="dash-body compact-dash-body">
                            <div class="dept-flow-strip">
                                ${flowItems.map(item => `
                                    <div class="dept-flow-item">
                                        <strong>${item.value}</strong>
                                        <span>${item.label}</span>
                                        <em>${item.sub}</em>
                                    </div>
                                `).join('')}
                            </div>
                            <div class="dept-bars">
                                <div class="dept-bar-panel">
                                    <div class="chart-label">状态分布</div>
                                    ${this.getBarRow('已发布', stats.published, maxStatus, '#10b981')}
                                    ${this.getBarRow('已定稿', stats.done, maxStatus, '#3b82f6')}
                                    ${this.getBarRow('梳理中', stats.doing, maxStatus, '#f59e0b')}
                                    ${this.getBarRow('未开始', stats.todo, maxStatus, '#cbd5e1')}
                                </div>
                                <div class="dept-bar-panel">
                                    <div class="chart-label">文件层级结构分布</div>
                                    ${this.getBarRow('L1', stats.l1, maxLevel, '#8b5cf6')}
                                    ${this.getBarRow('L2', stats.l2, maxLevel, '#f59e0b')}
                                    ${this.getBarRow('L3', stats.l3, maxLevel, '#10b981')}
                                    ${this.getBarRow('L4', stats.l4, maxLevel, '#6366f1')}
                                </div>
                            </div>
                        </div>
                    </div>
                `;

                let gridHtml = '<div class="arch-grid">';
                if (deptData.length === 0) {
                    gridHtml += `<div style="grid-column:1/-1; text-align:center; padding:60px; color:#94a3b8; border:2px dashed #e2e8f0; border-radius:12px;"><div>暂无业务模块，请点击右上角新增</div></div>`;
                } else {
                    deptData.forEach(m => {
                        const mDccCount = this.countDccFiles(m);
                        const mHasPdf = mDccCount > 0;
                        
                        gridHtml += `
                            <div class="module-card" id="module-${m.id}">
                                <div class="module-header">
                                    <div class="module-title">
                                        📦 ${escapeHTML(m.l1)} 
                                        <span class="pi-badge" style="margin-left: 8px; cursor: pointer;" onclick="app.openModal('editL1', {moduleId: '${m.id}'})">${escapeHTML(m.level || 'L1')}</span>
                                    </div>
                                    <div class="module-actions">
                                        <button class="btn-icon" title="${mHasPdf ? '查看 DCC 文件库' : '进入 DCC 文件库'}" onclick="app.openPdfManager('${m.id}', null)" style="color:${mHasPdf?'var(--success)':''};">📚</button>
                                        <button class="btn-icon" title="编辑模块属性" onclick="app.openModal('editL1', {moduleId: '${m.id}'})">✏️</button>
                                        <button class="btn-icon" title="新增下级流程" onclick="app.openModal('addProcess', {moduleId: '${m.id}'})">➕</button>
                                        <button class="btn-icon del-icon" title="删除模块" onclick="app.deleteModule('${m.id}')">🗑️</button>
                                    </div>
                                </div>
                                <div class="module-body">
                                    ${(Array.isArray(m.subs) && m.subs.length > 0) ? '' : '<div style="font-size:12px;color:#cbd5e1;text-align:center;">暂无下级流程文件</div>'}
                                    ${(Array.isArray(m.subs) ? m.subs : []).map(s => {
                                        const statusClass = s.status === '已发布' ? 'c-published' : (s.status === '已定稿' ? 'c-done' : (s.status === '梳理中' ? 'c-draft' : 'c-todo'));
                                        const dotColor = s.status === '已发布' ? '#10b981' : (s.status === '已定稿' ? '#3b82f6' : (s.status === '梳理中' ? '#f59e0b' : '#cbd5e1'));
                                        const hasSipoc = s.sipoc && Array.isArray(s.sipoc.steps) && s.sipoc.steps.some(step => step.p && String(step.p).trim() !== '');
	                                        const dccCount = app.countDccFiles(s);
	                                        const hasDoc = dccCount > 0;
	                                        const pendingCount = Array.isArray(s.todos) ? s.todos.filter(t => !t.done).length : 0;
	                                        const auditIssueCount = app.countExecutionAuditIssues(s);

	                                        return `
	                                        <div class="process-item" id="process-${s.id}" onclick="window.__specialBoardReadOnly ? app.openPdfManager('${m.id}', '${s.id}') : app.openModal('editProcess', {moduleId: '${m.id}', pId: '${s.id}'})">
	                                            <div class="pi-delete" onclick="event.stopPropagation(); app.deleteProcess('${m.id}', '${s.id}')">🗑️</div>
	                                            <div class="pi-header">
	                                                <div class="pi-title-box">
	                                                    <div class="pi-title">${escapeHTML(s.l2)}</div>
	                                                    <button class="btn-sipoc" onclick="event.stopPropagation(); app.openModal('sipoc', {moduleId: '${m.id}', pId: '${s.id}'})">⚡ SIPOC</button>
	                                                    <button class="btn-doc ${hasDoc ? 'has-doc' : ''}" onclick="event.stopPropagation(); app.openPdfManager('${m.id}', '${s.id}')">📚 DCC ${hasDoc ? `<span class="todo-badge">${dccCount}</span>` : ''}</button>
	                                                    <button class="btn-todo ${pendingCount > 0 ? 'has-todo' : ''}" onclick="event.stopPropagation(); app.openModal('todo', {pId: '${s.id}'})">📌 待办 ${pendingCount > 0 ? `<span class="todo-badge">${pendingCount}</span>` : ''}</button>
	                                                    <button class="btn-audit ${auditIssueCount > 0 ? 'has-issue' : ''}" onclick="event.stopPropagation(); app.openModal('executionAudit', {moduleId: '${m.id}', pId: '${s.id}'})">稽核${auditIssueCount > 0 ? `<span class="audit-badge">${auditIssueCount}</span>` : ''}</button>
	                                                </div>
	                                            </div>
                                            <div class="pi-meta">
                                                <div class="status-pill ${statusClass}"><div class="status-dot" style="background:${dotColor}"></div> ${escapeHTML(s.status)}</div>
                                                <div class="pi-badge" onclick="event.stopPropagation(); app.openModal('editProcess', {moduleId: '${m.id}', pId: '${s.id}'})">${escapeHTML(s.level || 'L3')}</div>
                                            </div>
                                            <div class="pi-progress"><div class="pi-fill" style="width:${s.progress}%; background:${s.progress===100?'var(--success)':'var(--primary)'}"></div></div>
                                        </div>`;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    });
                }
                gridHtml += '</div>'; container.innerHTML = dashHtml + gridHtml;
            } catch(err) {
                console.error("Dept render error:", err);
                document.getElementById('mainContent').innerHTML = `<div style="padding:50px; text-align:center; color:var(--danger); font-weight:bold;">渲染部门数据失败，发现破损旧数据：<br>${err.message}</div>`;
            }
        },

        switchOverviewTab(tabName) {
            this.currentOverviewTab = tabName;
            this.renderOverview();
        },

        toggleOverviewDeptFilter(dept) {
            const allDepts = Array.isArray(this.data.depts) ? this.data.depts : [];
            let current = this.overviewFilterDepts ? [...this.overviewFilterDepts] : [...allDepts];
            const idx = current.indexOf(dept);
            if (idx === -1) current.push(dept);
            else current.splice(idx, 1);
            if (current.length === 0) current = [...allDepts];
            this.overviewFilterDepts = current.length === allDepts.length ? null : current;
            this.renderOverview();
        },

        resetOverviewDeptFilter() {
            this.overviewFilterDepts = null;
            this.renderOverview();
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

                if(!hasServerDeptStats && Array.isArray(this.data.arch)) {
                    this.data.arch.forEach(m => {
                        if (!activeDepts.includes(m.dept)) return;
                        const dStat = deptStats.find(d => d.name === m.dept);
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
                        if(archDateStr) calEvents.push({ type: 'arch', dateStr: archDateStr, title: `[架构] ${escapeHTML(m.l1)}`, badge: '架构', dept: m.dept, moduleId: m.id });

                        if (Array.isArray(m.subs)) {
                            m.subs.forEach(s => {
                                totalFlows++;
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
                                    sipocDone++;
                                    if(dStat) dStat.sipoc++;
                                    if (s.dateSipoc) calEvents.push({ type: 'sipoc', dateStr: s.dateSipoc, title: `[SIPOC] ${s.l2}`, badge: 'SIPOC', dept: m.dept, moduleId: m.id, processId: s.id });
                                } else {
                                    if (s.dateSipoc) calEvents.push({ type: 'sipoc', dateStr: s.dateSipoc, title: `计划 SIPOC: ${escapeHTML(s.l2)}`, badge: '计划', dept: m.dept, moduleId: m.id, processId: s.id });
                                }

                                if (s.status === '梳理中' || s.status === '已定稿' || s.status === '已发布') {
                                    docsDrafting++;
                                    if(dStat) dStat.drafting++;
                                    if(s.status === '梳理中' && s.dateDoc) calEvents.push({ type: 'doc', dateStr: s.dateDoc, title: `📝编制: ${escapeHTML(s.l2)}`, badge: '编制', dept: m.dept, moduleId: m.id, processId: s.id });
                                }
                                
                                if (s.status === '已定稿' || s.status === '已发布') {
                                    docsFinal++;
                                    if(dStat) dStat.final++;
                                    if (s.status === '已定稿' && s.dateDoc) {
                                        calEvents.push({ type: 'doc', dateStr: s.dateDoc, title: `✅ [定稿] ${s.l2}`, badge: '定稿', dept: m.dept, moduleId: m.id, processId: s.id });
                                    }
                                }

                                if (s.status === '已发布') {
                                    docsPublished++;
                                    if(dStat) dStat.published++;
                                    if (s.dateFinal) {
                                        calEvents.push({ type: 'final', dateStr: s.dateFinal, title: `🚀 [发布] ${s.l2}`, badge: '发布', dept: m.dept, moduleId: m.id, processId: s.id });
                                    }
                                } else if (hasSipoc || s.status === '梳理中' || s.status === '已定稿') {
                                    if (s.dateFinal) calEvents.push({ type: 'final', dateStr: s.dateFinal, title: `计划发布: ${escapeHTML(s.l2)}`, badge: '计划', dept: m.dept, moduleId: m.id, processId: s.id });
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

                if (!this.currentOverviewTab) this.currentOverviewTab = 'depts';
                const isActive = (tab) => this.currentOverviewTab === tab ? 'tab-active' : '';

                // 0. 部门筛选栏 (仅 admin 可见)
                const isFiltered = !!this.overviewFilterDepts;
                const deptFilterHtml = `
                    <div class="overview-dept-filter admin-only-el" style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 16px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; margin-bottom:16px;">
                        <span style="font-size:12px; color:#64748b; font-weight:600; white-space:nowrap;">筛选部门：</span>
                        ${allDepts.map(d => {
                            const on = !isFiltered || activeDepts.includes(d);
                            return `<span onclick="app.toggleOverviewDeptFilter('${escapeJSStr(d)}')" style="cursor:pointer; padding:4px 12px; border-radius:20px; font-size:12px; font-weight:600; transition:0.2s; user-select:none; ${on ? 'background:var(--primary); color:#fff; border:1px solid var(--primary);' : 'background:#fff; color:#94a3b8; border:1px solid #e2e8f0;'}">${escapeHTML(d)}</span>`;
                        }).join('')}
                        ${isFiltered ? `<span onclick="app.resetOverviewDeptFilter()" style="cursor:pointer; padding:4px 12px; border-radius:20px; font-size:12px; font-weight:600; background:#fee2e2; color:#ef4444; border:1px solid #fecaca; margin-left:4px; user-select:none;">✕ 重置全选</span>` : ''}
                    </div>
                `;

                // 1. 漏斗置顶并支持交互
                const funnelHtml = `
                    <div class="funnel-container">
                        <div class="funnel-line" style="left: 7%; right: 7%;"></div>
                        <div class="funnel-step ${isActive('depts')}" onclick="app.switchOverviewTab('depts')"><div class="fs-circle" style="background:#f8fafc; color:#64748b; border-color:#e2e8f0;">${totalDepts}</div><div class="fs-title">覆盖部门</div><div class="fs-desc">已接入部门</div></div>
                        <div class="funnel-step ${isActive('modules')}" onclick="app.switchOverviewTab('modules')"><div class="fs-circle" style="background:#f3e8ff; color:#8b5cf6; border-color:#d8b4fe;">${totalModules}</div><div class="fs-title">架构梳理</div><div class="fs-desc">业务模块</div></div>
                        <div class="funnel-step ${isActive('flows')}" onclick="app.switchOverviewTab('flows')"><div class="fs-circle" style="background:${totalFlows>0?'#eff6ff':'#f8fafc'}; color:${totalFlows>0?'#3b82f6':'#cbd5e1'}; border-color:${totalFlows>0?'#bfdbfe':'white'};">${totalFlows}</div><div class="fs-title">流程识别</div><div class="fs-desc">流程清单</div></div>
                        <div class="funnel-step ${isActive('sipoc')}" onclick="app.switchOverviewTab('sipoc')"><div class="fs-circle" style="background:${sipocDone>0?'#fffbeb':'#f8fafc'}; color:${sipocDone>0?'#f59e0b':'#cbd5e1'}; border-color:${sipocDone>0?'#fde68a':'white'};">${sipocDone}</div><div class="fs-title">SIPOC梳理</div><div class="fs-desc">要素定义</div></div>
                        <div class="funnel-step ${isActive('drafting')}" onclick="app.switchOverviewTab('drafting')"><div class="fs-circle" style="background:${docsDrafting>0?'#ecfeff':'#f8fafc'}; color:${docsDrafting>0?'#06b6d4':'#cbd5e1'}; border-color:${docsDrafting>0?'#a5f3fc':'white'};">${docsDrafting}</div><div class="fs-title">文件编制</div><div class="fs-desc">编制修订</div></div>
                        <div class="funnel-step ${isActive('final')}" onclick="app.switchOverviewTab('final')"><div class="fs-circle" style="background:${docsFinal>0?'#e0e7ff':'#f8fafc'}; color:${docsFinal>0?'#6366f1':'#cbd5e1'}; border-color:${docsFinal>0?'#c7d2fe':'white'};">${docsFinal}</div><div class="fs-title">内部定稿</div><div class="fs-desc">内容确认</div></div>
                        <div class="funnel-step ${isActive('published')}" onclick="app.switchOverviewTab('published')"><div class="fs-circle" style="background:${docsPublished>0?'#dcfce7':'#f8fafc'}; color:${docsPublished>0?'#10b981':'#cbd5e1'}; border-color:${docsPublished>0?'#bbf7d0':'white'};">${docsPublished}</div><div class="fs-title">正式发布</div><div class="fs-desc">签发上传</div></div>
                    </div>
                `;

                // 2. 生成对应的数据明细列表 HTML
                let detailListHtml = '';
                let chartTitle = '';
                
                const groupDataByDept = (filterFn, mapFn) => {
                    let html = '';
                    activeDepts.forEach(dept => {
                        let items = [];
                        this.data.arch.filter(m => m.dept === dept).forEach(m => {
                            if (filterFn(m, null)) items.push(mapFn(m, null));
                            if (m.subs) m.subs.forEach(s => { if(filterFn(m, s)) items.push(mapFn(m, s)); });
                        });
                        if (items.length > 0) {
                            html += `<div class="dl-group"><div class="dl-dept-name">🏢 ${escapeHTML(dept)}</div>${items.join('')}</div>`;
                        }
                    });
                    return html || '<div style="color:#94a3b8; text-align:center; padding:30px;">暂无相关明细数据</div>';
                };

                if (this.currentOverviewTab === 'depts') {
                    chartTitle = `部门覆盖全景`;
                    detailListHtml = `<div class="dl-group"><div class="dl-dept-name">已接入部门清单</div>` + activeDepts.map(d => `<div class="dl-item" onclick="app.selectDept('${escapeJSStr(d)}')"><span style="font-weight:600; color:var(--primary);">${escapeHTML(d)}</span><span class="dl-badge">进入架构看板</span></div>`).join('') + `</div>`;
                } 
                else if (this.currentOverviewTab === 'modules') {
                    chartTitle = `架构模块分布`;
                    detailListHtml = groupDataByDept(
                        (m, s) => s === null, 
                        (m, s) => `<div class="dl-item" onclick="app.navigateToProcess('${m.id}', null)"><span>📦 ${escapeHTML(m.l1)}</span><span class="dl-badge">${m.level || 'L1'}</span></div>`
                    );
                } 
                else if (this.currentOverviewTab === 'flows') {
                    chartTitle = `业务流程识别`;
                    detailListHtml = groupDataByDept(
                        (m, s) => s !== null, 
                        (m, s) => `<div class="dl-item" onclick="app.navigateToProcess('${m.id}', '${s.id}')"><div><div style="font-size:10px;color:#94a3b8;">${escapeHTML(m.l1)}</div><div style="font-weight:600;">${escapeHTML(s.l2)}</div></div><span class="dl-badge">${s.level || 'L3'}</span></div>`
                    );
                }
                else if (this.currentOverviewTab === 'sipoc') {
                    chartTitle = `SIPOC 梳理产出`;
                    detailListHtml = groupDataByDept(
                        (m, s) => s !== null && s.sipoc && s.sipoc.steps && s.sipoc.steps.some(step => step.p && String(step.p).trim() !== ''), 
                        (m, s) => `<div class="dl-item" onclick="app.openModal('sipoc', {moduleId: '${m.id}', pId: '${s.id}'})"><span>⚡ ${escapeHTML(s.l2)}</span><span class="dl-badge" style="background:#fef3c7; color:#d97706;">查看 SIPOC</span></div>`
                    );
                }
                else if (this.currentOverviewTab === 'drafting') {
                    chartTitle = `文件编制进度`;
                    detailListHtml = groupDataByDept(
                        (m, s) => s !== null && (s.status === '梳理中' || s.status === '已定稿' || s.status === '已发布'), 
                        (m, s) => `<div class="dl-item" onclick="app.navigateToProcess('${m.id}', '${s.id}')"><span>📝 ${escapeHTML(s.l2)}</span><span class="dl-badge" style="background:#cffafe; color:#0891b2;">${s.status}</span></div>`
                    );
                }
                else if (this.currentOverviewTab === 'final') {
                    chartTitle = `内部已定稿文件`;
                    detailListHtml = groupDataByDept(
                        (m, s) => s !== null && (s.status === '已定稿' || s.status === '已发布'), 
                        (m, s) => `<div class="dl-item" onclick="app.navigateToProcess('${m.id}', '${s.id}')"><span>✅ ${escapeHTML(s.l2)}</span><span class="dl-badge" style="background:#e0e7ff; color:#4f46e5;">已定稿</span></div>`
                    );
                }
                else if (this.currentOverviewTab === 'published') {
                    chartTitle = `已正式发布文件`;
                    detailListHtml = groupDataByDept(
                        (m, s) => s !== null && s.status === '已发布' && s.pdf && (s.pdf.fileId || s.pdf.data), 
                        (m, s) => `<div class="dl-item" onclick="app.openPdfManager('${m.id}', '${s.id}')"><span>🚀 ${escapeHTML(s.l2)}</span><span class="dl-badge" style="background:#dcfce7; color:#16a34a;">在线查阅</span></div>`
                    );
                }

                if (!this.data.overviewNotes) this.data.overviewNotes = { depts: '', modules: '', flows: '', sipoc: '', drafting: '', final: '', published: '' };
                const noteContent = escapeHTML(this.data.overviewNotes[this.currentOverviewTab] || '');

                let panelChartContent = `<canvas id="detailChart"></canvas>`;
                if (this.currentOverviewTab === 'depts') {
                    const colors = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#f97316', '#475569'];
                    const tags = activeDepts.map((d, i) => {
                        const sizes = [14, 18, 16, 22, 15, 20];
                        const size = sizes[i % sizes.length]; 
                        const color = colors[i % colors.length];
                        return `<span style="font-size:${size}px; font-weight:800; color:${color}; padding:8px 16px; margin:6px; background:${color}15; border:1px solid ${color}30; border-radius:30px; transition:0.3s; cursor:pointer; display:inline-block;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'" onclick="app.selectDept('${escapeJSStr(d)}')">${escapeHTML(d)}</span>`;
                    }).join('');
                    panelChartContent = `<div style="display:flex; flex-wrap:wrap; align-content:center; justify-content:center; width:100%; height:100%; padding:20px; box-sizing:border-box;">${tags}</div>`;
                }

                // 严守左右分栏经典布局
                const detailPanelHtml = `
                    <div class="overview-detail-panel">
                        <div class="detail-section-title">数据穿透明细 — ${chartTitle}</div>
                        <div class="panel-stack-layout">
                            <div class="scrollable-chart-wrapper">
                                <div class="panel-chart-container" style="height: 320px; position: relative;">
                                    ${panelChartContent}
                                </div>
                            </div>
                            <div class="detail-list-container">
                                ${detailListHtml}
                            </div>
                        </div>
                        <textarea class="detail-notes-area" placeholder="📝 在这里记录备注..." onchange="app.updateOverviewNote('${this.currentOverviewTab}', this.value)">${noteContent}</textarea>
                    </div>
                `;

                // === 各部门详细进度表（全新设计） ===
                const deptsTableHtml = `
                    <div style="margin-top:20px; margin-bottom:30px;">
                        <div style="display:flex; align-items:center; gap:8px; margin-bottom:15px;">
                            <div style="width:4px; height:20px; background:var(--primary); border-radius:2px;"></div>
                            <h3 style="margin:0; font-size:15px; font-weight:700; color:var(--text-main);">各部门详细进度</h3>
                        </div>
                        <div style="background:white; border:1px solid var(--border); border-radius:12px; overflow:hidden; box-shadow:var(--shadow-sm);">
                            <table style="width:100%; border-collapse:collapse; font-size:13px;">
                                <thead>
                                    <tr style="background:linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);">
                                        <th style="padding:14px 20px; text-align:left; color:#475569; font-weight:700; font-size:12px; border-bottom:2px solid #e2e8f0; white-space:nowrap;">部门名称</th>
                                        <th style="padding:14px 20px; text-align:center; color:#475569; font-weight:700; font-size:12px; border-bottom:2px solid #e2e8f0; white-space:nowrap;">架构模块 (L1)</th>
                                        <th style="padding:14px 20px; text-align:center; color:#475569; font-weight:700; font-size:12px; border-bottom:2px solid #e2e8f0; white-space:nowrap;">流程总数 (L2-L4)</th>
                                        <th style="padding:14px 20px; text-align:center; color:#475569; font-weight:700; font-size:12px; border-bottom:2px solid #e2e8f0; white-space:nowrap;">SIPOC 完成</th>
                                        <th style="padding:14px 20px; text-align:center; color:#475569; font-weight:700; font-size:12px; border-bottom:2px solid #e2e8f0; white-space:nowrap;">内部已定稿</th>
                                        <th style="padding:14px 20px; text-align:center; color:#475569; font-weight:700; font-size:12px; border-bottom:2px solid #e2e8f0; white-space:nowrap;">已正式发布</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${deptStats.length === 0 ? '<tr><td colspan="6" style="text-align:center;padding:40px;color:#94a3b8;">暂无部门数据</td></tr>' : 
                                      deptStats.map((d, i) => {
                                        const rowBg = i % 2 === 0 ? '#ffffff' : '#fafbfc';
                                        const cellNum = (val, color) => {
                                            if (val === 0) return '<span style="color:#cbd5e1; font-weight:400;">0</span>';
                                            return `<span style="color:${color}; font-weight:700; font-size:14px;">${val}</span>`;
                                        };
                                        return `
                                        <tr style="background:${rowBg}; transition:background 0.15s;" onmouseover="this.style.background='#f0f7ff'" onmouseout="this.style.background='${rowBg}'">
                                            <td style="padding:13px 20px; border-bottom:1px solid #f1f5f9; font-weight:600; color:var(--text-main); cursor:pointer;" onclick="app.selectDept('${escapeJSStr(d.name)}')">${escapeHTML(d.name)}</td>
                                            <td style="padding:13px 20px; border-bottom:1px solid #f1f5f9; text-align:center;">${cellNum(d.modules, '#0f172a')}</td>
                                            <td style="padding:13px 20px; border-bottom:1px solid #f1f5f9; text-align:center;">${cellNum(d.flows, '#0f172a')}</td>
                                            <td style="padding:13px 20px; border-bottom:1px solid #f1f5f9; text-align:center;">${cellNum(d.sipoc, '#f59e0b')}</td>
                                            <td style="padding:13px 20px; border-bottom:1px solid #f1f5f9; text-align:center;">${cellNum(d.final, '#6366f1')}</td>
                                            <td style="padding:13px 20px; border-bottom:1px solid #f1f5f9; text-align:center;">${cellNum(d.published, '#10b981')}</td>
                                        </tr>`;
                                      }).join('')
                                    }
                                    <tr style="background:#f8fafc; font-weight:700;">
                                        <td style="padding:13px 20px; border-top:2px solid #e2e8f0; color:var(--text-main);">合计</td>
                                        <td style="padding:13px 20px; border-top:2px solid #e2e8f0; text-align:center; color:var(--text-main); font-size:14px;">${totalModules}</td>
                                        <td style="padding:13px 20px; border-top:2px solid #e2e8f0; text-align:center; color:var(--text-main); font-size:14px;">${totalFlows}</td>
                                        <td style="padding:13px 20px; border-top:2px solid #e2e8f0; text-align:center; color:#f59e0b; font-size:14px;">${sipocDone}</td>
                                        <td style="padding:13px 20px; border-top:2px solid #e2e8f0; text-align:center; color:#6366f1; font-size:14px;">${docsFinal}</td>
                                        <td style="padding:13px 20px; border-top:2px solid #e2e8f0; text-align:center; color:#10b981; font-size:14px;">${docsPublished}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                `;

                allTodos.sort((a, b) => {
                    if (a.done !== b.done) return a.done ? 1 : -1;
                    const dateA = String(a.dueDate || '');
                    const dateB = String(b.dueDate || '');
                    return dateA.localeCompare(dateB);
                });

                let deptTodosHtml = '<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 20px; margin-bottom: 30px;">';
                if(activeDepts.length > 0) {
                    activeDepts.forEach(deptName => {
                        const deptTodos = allTodos.filter(t => t.dept === deptName);
                        const pendingCount = deptTodos.filter(t => !t.done).length;
                        let tableHtml = '';
                        if (deptTodos.length === 0) {
                            tableHtml = `<div style="padding: 40px 20px; text-align: center; color: #94a3b8; font-size: 13px; background: #fff;">🎉 该部门当前无遗留待办事项</div>`;
                        } else {
                            let trs = deptTodos.map(t => {
                                const isDone = !!t.done;
                                const bg = isDone ? '#f8fafc' : '#ffffff';
                                const op = isDone ? '0.5' : '1';
                                const badgeBg = isDone ? '#dcfce7' : '#fee2e2';
                                const badgeColor = isDone ? '#16a34a' : '#ef4444';
                                const statusTxt = isDone ? '已闭环' : '待解决';
                                return `
                                    <tr style="background:${bg}; opacity:${op}; border-bottom:1px solid #f1f5f9;">
                                        <td style="padding:10px 12px; cursor:pointer;" onclick="app.navigateToProcess('${t.moduleId}', '${t.processId}')">
                                            <div style="font-size:10px; color:#94a3b8;">${escapeHTML(t.moduleName)}</div>
                                            <div style="font-weight:600; color:var(--primary-dark); font-size:12px; margin-top:2px;">${escapeHTML(t.processName)}</div>
                                        </td>
                                        <td style="padding:10px 12px; color:#0f172a; font-size:12px; line-height:1.4;">${escapeHTML(t.desc)}</td>
                                        <td style="padding:10px 12px; color:#0f172a; font-size:12px; white-space:nowrap;">${escapeHTML(t.owner || '-')}</td>
                                        <td style="padding:10px 12px; font-size:11px; white-space:nowrap; color:#64748b;">${escapeHTML(t.dueDate || '-')}</td>
                                        <td style="padding:10px 12px; text-align:center;">
                                            <span style="padding:3px 6px; border-radius:4px; font-size:10px; font-weight:bold; background:${badgeBg}; color:${badgeColor}; white-space:nowrap;">${statusTxt}</span>
                                        </td>
                                    </tr>
                                `;
                            }).join('');
                            tableHtml = `
                                <table style="width: 100%; border-collapse: collapse; text-align: left;">
                                    <thead>
                                        <tr style="background: #f1f5f9; color: var(--text-sub); font-size: 11px;">
                                            <th style="padding: 10px 12px; font-weight: 600; width: 25%;">所属流程</th>
                                            <th style="padding: 10px 12px; font-weight: 600; width: 35%;">问题描述</th>
                                            <th style="padding: 10px 12px; font-weight: 600; width: 15%;">责任人</th>
                                            <th style="padding: 10px 12px; font-weight: 600; width: 15%;">预计完成</th>
                                            <th style="padding: 10px 12px; font-weight: 600; width: 10%; text-align:center;">状态</th>
                                        </tr>
                                    </thead>
                                    <tbody>${trs}</tbody>
                                </table>
                            `;
                        }
                        deptTodosHtml += `
                            <div class="dept-todo-card" id="todo-card-${escapeHTML(deptName)}">
                                <div class="dtc-header">
                                    <span style="font-weight: 700; color: var(--text-main); font-size: 14px; display:flex; align-items:center; gap:6px;">🏢 ${escapeHTML(deptName)}</span>
                                    ${pendingCount > 0 ? `<span style="background: #fee2e2; color: #ef4444; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: bold;">${pendingCount} 项待办</span>` : `<span style="background: #dcfce7; color: #16a34a; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: bold;">全部清零</span>`}
                                </div>
                                <div class="dtc-body">${tableHtml}</div>
                            </div>
                        `;
                    });
                }
                deptTodosHtml += '</div>';

                const todosHtml = `
                    <div style="margin-top:30px; margin-bottom:15px;">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <div style="display:flex; align-items:center; gap:8px;">
                                <div style="width:4px; height:20px; background:var(--danger); border-radius:2px;"></div>
                                <h3 style="margin:0; font-size:15px; font-weight:700; color:var(--text-main);">部门遗留待办看板</h3>
                            </div>
                            <span style="font-size:12px; font-weight:normal; color:var(--text-sub);">全公司共 <strong style="color:var(--danger)">${allTodos.length}</strong> 项，已闭环 <strong style="color:var(--success)">${allTodos.filter(t=>t.done).length}</strong> 项</span>
                        </div>
                    </div>
                    ${deptTodosHtml}
                `;

                // 日历生成
                let calendarsHtml = '';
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
                        const daysEvents = calEvents.filter(e => e.dateStr === dateStr);
                        
                        let cellClass = '';
                        if (daysEvents.length > 0) {
                            if (daysEvents.some(e => e.type === 'final' || e.type === 'pub')) cellClass = 'cell-final'; 
                            else if (daysEvents.some(e => e.type === 'doc')) cellClass = 'cell-doc';
                            else if (daysEvents.some(e => e.type === 'sipoc')) cellClass = 'cell-sipoc';
                            else if (daysEvents.some(e => e.type === 'arch')) cellClass = 'cell-arch';
                            else if (daysEvents.some(e => e.type === 'id')) cellClass = 'cell-id';
                        }

                        // 给日历 onClick 加上引号
                        gridHtml += `
                            <div class="mb-cell ${isToday?'today':''} ${cellClass}">
                                <div class="mb-day-num">${day}</div>
                                ${daysEvents.map(e => `<div class="mb-event ev-${e.type}" title="【${escapeHTML(e.dept)}】${e.title}" onclick="app.navigateToProcess('${e.moduleId}', '${e.processId || 'null'}'); event.stopPropagation();"><span style="opacity:0.8; margin-right:3px;">[${escapeHTML(e.dept)}]</span>${e.title}</div>`).join('')}
                            </div>
                        `;
                    }
                    let timeTag = i === -1 ? "已过" : (i === 0 ? "本月" : "下月");
                    let tagColor = i === -1 ? "gray" : (i === 0 ? "primary" : "warning");
                    calendarsHtml += `<div class="month-block"><div class="mb-header"><span>${tYear}年 ${monthNames[tMonth]}</span><span class="tag" style="color:var(--${tagColor}); background:var(--${tagColor}-light);">${timeTag}</span></div><div class="mb-grid">${gridHtml}</div></div>`;
                }

                const finalCalendarHtml = `
                    <div class="calendar-section">
                        <div class="calendar-title">
                            执行日历
                            <div class="cal-legend">
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-arch" style="background:#8b5cf6"></span> 架构</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-id" style="background:#3b82f6"></span> 识别</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-sipoc" style="background:#f59e0b"></span> SIPOC</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-doc" style="background:#06b6d4"></span> 编制</span>
                                <span style="display:flex;align-items:center;"><span class="cal-dot dot-final" style="background:#6366f1"></span> 定稿/发布</span>
                            </div>
                        </div>
                        <div class="quarter-grid">${calendarsHtml}</div>
                    </div>
                `;

                // 拼装全景页面
                container.innerHTML = deptFilterHtml + funnelHtml + detailPanelHtml + deptsTableHtml + todosHtml + finalCalendarHtml;
                
                // === 强力重构：除了 depts 外，全部使用 Bar (柱形图) ===
                const tryRenderChart = async () => {
                    try {
                        if (this.currentOverviewTab === 'depts') return;

                        if (!window.Chart) {
                            const ready = await ensureChartLibraries();
                            if (!ready || !window.Chart) {
                                const chartBox = document.getElementById('detailChart')?.parentElement;
                                if (chartBox) {
                                    chartBox.innerHTML = '<div style="height:100%;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-weight:700;">图表加载失败，可查看右侧明细</div>';
                                }
                                return;
                            }
                        }
                        this._chartRetry = 0;
                        registerChartDataLabels();
                        if (this.charts.detail) { try { this.charts.detail.destroy(); } catch(e){} this.charts.detail = null; }
                        
                        const ctxDetail = document.getElementById('detailChart');
                        if (!ctxDetail) return;

                        window.Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
                        window.Chart.defaults.color = '#64748b';
                        
                        const pluginConfig = window.ChartDataLabels ? [window.ChartDataLabels] : [];
                        const labels = deptStats.map(d => escapeHTML(d.name));
                        
                        let config = {
                            type: 'bar',
                            plugins: pluginConfig,
                            options: { 
                                responsive: true, maintainAspectRatio: false, 
                                layout: { padding: { top: 30 } }, 
                                scales: { 
                                    y: { grid: { borderDash: [4,4], color: '#e2e8f0' }, beginAtZero: true, ticks: { precision: 0 } }, 
                                    x: { grid: { display: false } } 
                                },
                                plugins: { 
                                    legend: { display: false }, 
                                    datalabels: { anchor: 'end', align: 'top', color: '#64748b', font: { weight: 'bold' }, formatter: v => v > 0 ? v : '' } 
                                }
                            }
                        };

                        if (this.currentOverviewTab === 'modules') {
                            config.data = { labels, datasets: [{ label:'架构模块(L1)', data: deptStats.map(d=>d.modules), backgroundColor: '#8b5cf6', borderRadius: 4 }] };
                        } 
                        else if (this.currentOverviewTab === 'flows') {
                            config.data = { labels, datasets: [
                                {label:'L2 (程序)', data: deptStats.map(d=>d.l2), backgroundColor: '#f59e0b', borderRadius: 4}, 
                                {label:'L3 (指导书)', data: deptStats.map(d=>d.l3), backgroundColor: '#10b981', borderRadius: 4}, 
                                {label:'L4 (表单)', data: deptStats.map(d=>d.l4), backgroundColor: '#6366f1', borderRadius: 4}
                            ]};
                            config.options.scales.x.stacked = true;
                            config.options.scales.y.stacked = true;
                            config.options.plugins.legend = { display: true, position: 'top', labels:{usePointStyle:true} };
                            config.options.plugins.datalabels = { color: '#fff', font: { size: 10, weight: 'bold' }, formatter: v => v > 0 ? v : '', display: ctx => ctx.dataset.data[ctx.dataIndex] > 0 };
                        }
                        else if (this.currentOverviewTab === 'sipoc') {
                            config.data = { labels, datasets: [{ label:'SIPOC 完成数', data: deptStats.map(d=>d.sipoc), backgroundColor: '#f59e0b', borderRadius: 4 }] };
                        }
                        else if (this.currentOverviewTab === 'drafting') {
                            config.data = { labels, datasets: [{ label:'文件编制中', data: deptStats.map(d=>d.drafting), backgroundColor: '#06b6d4', borderRadius: 4 }] };
                        }
                        else if (this.currentOverviewTab === 'final') {
                            config.data = { labels, datasets: [{ label:'内部已定稿', data: deptStats.map(d=>d.final), backgroundColor: '#6366f1', borderRadius: 4 }] };
                        }
                        else if (this.currentOverviewTab === 'published') {
                            config.data = { labels, datasets: [{ label:'已正式发布', data: deptStats.map(d=>d.published), backgroundColor: '#10b981', borderRadius: 4 }] };
                        }

                        this.charts.detail = new window.Chart(ctxDetail, config);
                        
                    } catch(chartErr) { console.error("Chart rendering failed", chartErr); }
                };
                setTimeout(tryRenderChart, 50);

            } catch(e) {
                console.error("Overview render error:", e);
                document.getElementById('mainContent').innerHTML = `<div style="padding:50px; text-align:center; color:var(--danger); font-weight:bold;">渲染总览失败</div>`;
            }
        },

        findProcess(pId) { 
            try {
                if(Array.isArray(this.data.arch)) {
                    for (let m of this.data.arch) { 
                        if (Array.isArray(m.subs)) { 
                            let p = m.subs.find(s => String(s.id) === String(pId)); 
                            if (p) return p; 
                        } 
                    } 
                }
            } catch(e) { console.error(e); }
            return null; 
        },

        findModuleProcess(moduleId, pId) {
            const m = Array.isArray(this.data.arch)
                ? this.data.arch.find(a => String(a.id) === String(moduleId))
                : null;
            const p = m && Array.isArray(m.subs)
                ? m.subs.find(s => String(s.id) === String(pId))
                : null;
            return { m, p };
        },

        isSpecialAdmin() {
            return (
                (window.__specialSessionUser && window.__specialSessionUser.role === 'admin') ||
                (window.__currentUser && window.__currentUser.role === 'admin')
            );
        },

        countExecutionAuditIssues(processNode) {
            const items = processNode?.executionAudit && Array.isArray(processNode.executionAudit.items)
                ? processNode.executionAudit.items
                : [];
            return items.filter(item => ['partial', 'issue', 'evidence'].includes(item.result)).length;
        },

        getExecutionAuditCategoryDefs() {
            return [
                { key: 'all', label: '全部检查项' },
                { key: 'responsibility', label: '责任执行' },
                { key: 'input', label: '输入触发' },
                { key: 'output', label: '输出证据' },
                { key: 'record', label: '记录留痕' },
                { key: 'issue', label: '异常整改' },
            ];
        },

        auditCategoryLabel(key) {
            const hit = this.getExecutionAuditCategoryDefs().find(item => item.key === key);
            return hit ? hit.label : '责任执行';
        },

        inferExecutionAuditCategory(item = {}) {
            if (item.category) return item.category;
            if (['partial', 'issue', 'evidence'].includes(item.result) || item.issue || item.action) return 'issue';
            const text = [item.output, item.method, item.task].join(' ');
            if (/记录|证据|留痕|表|单|报告|系统|DCC/i.test(text)) return 'record';
            if (item.output) return 'output';
            if (item.input) return 'input';
            return 'responsibility';
        },

        getAuditOperatorName() {
            const user = window.__specialSessionUser || window.__currentUser || {};
            return user.displayName || user.username || user.name || '管理员';
        },

        formatAuditDate(value) {
            if (!value) return '-';
            try {
                return new Date(value).toLocaleDateString('zh-CN', { hour12: false });
            } catch (e) {
                return value;
            }
        },

        getExecutionAuditItems(processNode) {
            const savedItems = processNode?.executionAudit && Array.isArray(processNode.executionAudit.items)
                ? processNode.executionAudit.items
                : [];
            const savedMap = new Map(savedItems.map(item => [item.sourceKey || item.id, item]));
            const sipocSteps = processNode?.sipoc && Array.isArray(processNode.sipoc.steps)
                ? processNode.sipoc.steps.filter(step => {
                    return ['p', 'action', 'role', 'evidence', 'o'].some(key => String(step?.[key] || '').trim());
                })
                : [];

            const generated = sipocSteps.map((step, idx) => {
                const sourceKey = `sipoc-${idx}`;
                const previous = savedMap.get(sourceKey) || {};
                const taskText = [step.p, step.action].filter(v => String(v || '').trim()).join('：');
                const outputText = [step.o, step.evidence].filter(v => String(v || '').trim()).join(' / ');
                return {
                    source: 'SIPOC',
                    sourceKey,
                    category: previous.category || 'responsibility',
                    owner: previous.owner ?? step.role ?? step.s ?? processNode?.sipoc?.meta?.owner ?? '',
                    task: previous.task ?? taskText,
                    input: previous.input ?? step.i ?? '',
                    output: previous.output ?? outputText,
                    method: previous.method ?? (step.evidence ? '抽查记录/证据' : '访谈确认执行'),
                    result: previous.result || 'not_checked',
                    issue: previous.issue || '',
                    severity: previous.severity || '',
                    action: previous.action || '',
                    due: previous.due || '',
                    auditNote: previous.auditNote || '',
                    evidenceFiles: Array.isArray(previous.evidenceFiles) ? previous.evidenceFiles : [],
                };
            });

            const manual = savedItems
                .filter(item => !String(item.sourceKey || '').startsWith('sipoc-'))
                .map(item => ({
                    ...item,
                    source: item.source || '人工',
                    category: item.category || this.inferExecutionAuditCategory(item),
                    auditNote: item.auditNote || '',
                    evidenceFiles: Array.isArray(item.evidenceFiles) ? item.evidenceFiles : [],
                }));

            return generated.concat(manual).map(item => ({
                ...item,
                category: this.inferExecutionAuditCategory(item),
            }));
        },

        getExecutionAuditStats(items) {
            const total = items.length;
            const checked = items.filter(item => item.result && item.result !== 'not_checked').length;
            const issues = items.filter(item => ['partial', 'issue', 'evidence'].includes(item.result)).length;
            const ok = items.filter(item => item.result === 'ok').length;
            const na = items.filter(item => item.result === 'na').length;
            const pending = items.filter(item => item.result === 'pending').length;
            const progress = total ? Math.round((checked / total) * 100) : 0;
            const byCategory = {};
            this.getExecutionAuditCategoryDefs().filter(c => c.key !== 'all').forEach(c => {
                byCategory[c.key] = { label: c.label, total: 0, issues: 0 };
            });
            items.forEach(item => {
                const cat = this.inferExecutionAuditCategory(item);
                if (!byCategory[cat]) byCategory[cat] = { label: this.auditCategoryLabel(cat), total: 0, issues: 0 };
                byCategory[cat].total++;
                if (['partial', 'issue', 'evidence'].includes(item.result)) byCategory[cat].issues++;
            });
            const bySeverity = { major: 0, normal: 0, minor: 0 };
            items.forEach(item => {
                if (['partial', 'issue', 'evidence'].includes(item.result) && bySeverity[item.severity] !== undefined) {
                    bySeverity[item.severity]++;
                }
            });
            const evidenceCount = items.reduce((sum, item) => sum + (Array.isArray(item.evidenceFiles) ? item.evidenceFiles.length : 0), 0);
            return { total, checked, issues, ok, na, pending, progress, byCategory, bySeverity, evidenceCount };
        },

        auditResultOptions(selected = 'not_checked') {
            const options = [
                ['not_checked', '未检查'],
                ['ok', '已执行'],
                ['partial', '部分执行'],
                ['issue', '未执行'],
                ['evidence', '无证据'],
                ['na', '不适用'],
                ['pending', '待确认'],
            ];
            return options.map(([value, label]) => `<option value="${value}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
        },

        auditSeverityOptions(selected = '') {
            const options = [
                ['', '-'],
                ['major', '重大'],
                ['normal', '一般'],
                ['minor', '轻微'],
            ];
            return options.map(([value, label]) => `<option value="${value}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
        },

        auditCategoryOptions(selected = 'responsibility') {
            return this.getExecutionAuditCategoryDefs()
                .filter(item => item.key !== 'all')
                .map(item => `<option value="${item.key}" ${selected === item.key ? 'selected' : ''}>${item.label}</option>`)
                .join('');
        },

        auditResultLabel(value = 'not_checked') {
            const labels = {
                not_checked: '未检查',
                ok: '已执行',
                partial: '部分执行',
                issue: '未执行',
                evidence: '无证据',
                na: '不适用',
                pending: '待确认',
            };
            return labels[value] || labels.not_checked;
        },

        auditSeverityLabel(value = '') {
            const labels = {
                major: '重大',
                normal: '一般',
                minor: '轻微',
            };
            return labels[value] || '-';
        },

        auditSummaryText(value = '', fallback = '-') {
            const text = String(value || '').replace(/\s+/g, ' ').trim();
            return text || fallback;
        },

        createAuditHiddenField(field, value = '') {
            return `<textarea class="audit-hidden-field" data-field="${escapeHTML(field)}">${escapeHTML(value || '')}</textarea>`;
        },

        createAuditEvidenceTagHtml(file) {
            const id = escapeHTML(file.fileId || file.id || '');
            const name = escapeHTML(file.name || file.fileName || '证据');
            const isImg = /image\//i.test(file.mime || '') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(name);
            const url = `/api/attachments/${encodeURIComponent(file.fileId || file.id)}`;
            const inner = isImg
                ? `<img src="${url}" alt="${name}" loading="lazy">`
                : `<span class="audit-evi-doc" title="${name}">📄 ${name.length > 14 ? name.slice(0, 14) + '…' : name}</span>`;
            return `<div class="audit-evi-tag" data-evi-id="${id}">
                <a href="${url}" target="_blank" rel="noopener">${inner}</a>
                <button type="button" class="audit-evi-del" title="移除" onclick="event.stopPropagation(); app.removeAuditEvidence(this)">×</button>
            </div>`;
        },

        createExecutionAuditRowHtml(item = {}, index = 0) {
            const sourceKey = item.sourceKey || `manual-${Date.now()}-${index}`;
            const source = item.source || '人工';
            const category = this.inferExecutionAuditCategory(item);
            const result = item.result || 'not_checked';
            const severity = item.severity || '';
            const isManual = !String(sourceKey).startsWith('sipoc-');
            const evidenceFiles = Array.isArray(item.evidenceFiles) ? item.evidenceFiles : [];
            const evidenceHtml = evidenceFiles.map(f => this.createAuditEvidenceTagHtml(f)).join('');
            return `
                <tr class="ax-row result-${escapeHTML(result)}" data-source-key="${escapeHTML(sourceKey)}" data-source="${escapeHTML(source)}" data-category="${escapeHTML(category)}" data-result="${escapeHTML(result)}" data-severity="${escapeHTML(severity)}">
                    <td class="ax-num">${index + 1}</td>
                    <td class="ax-src"><span class="tag tag-info">${escapeHTML(source)}</span></td>
                    <td><select class="ax-cell ax-cat" data-field="category" onchange="app.updateAuditCardField(this, 'category')">${this.auditCategoryOptions(category)}</select></td>
                    <td><textarea class="ax-cell ax-task" data-field="task" rows="1" placeholder="检查重点" oninput="app.updateAuditCardField(this, 'task'); app.autoGrowAuditCell(this)">${escapeHTML(item.task || '')}</textarea></td>
                    <td><input type="text" class="ax-cell" data-field="owner" value="${escapeHTML(item.owner || '')}" placeholder="责任" oninput="app.updateAuditCardField(this, 'owner')"></td>
                    <td><textarea class="ax-cell" data-field="output" rows="1" placeholder="输出/证据" oninput="app.updateAuditCardField(this, 'output'); app.autoGrowAuditCell(this)">${escapeHTML(item.output || '')}</textarea></td>
                    <td><input type="text" class="ax-cell" data-field="method" value="${escapeHTML(item.method || '')}" placeholder="抽样/方法" oninput="app.updateAuditCardField(this, 'method')"></td>
                    <td><select class="ax-cell ax-result result-${escapeHTML(result)}" data-field="result" onchange="app.updateAuditCardField(this, 'result')">${this.auditResultOptions(result)}</select></td>
                    <td><select class="ax-cell ax-sev severity-${escapeHTML(severity || 'none')}" data-field="severity" onchange="app.updateAuditCardField(this, 'severity')">${this.auditSeverityOptions(severity)}</select></td>
                    <td><textarea class="ax-cell" data-field="auditNote" rows="1" placeholder="实际执行情况/发现" oninput="app.updateAuditCardField(this, 'auditNote'); app.autoGrowAuditCell(this)">${escapeHTML(item.auditNote || '')}</textarea></td>
                    <td><textarea class="ax-cell" data-field="issue" rows="1" placeholder="问题描述" oninput="app.updateAuditCardField(this, 'issue'); app.autoGrowAuditCell(this)">${escapeHTML(item.issue || '')}</textarea></td>
                    <td><textarea class="ax-cell" data-field="action" rows="1" placeholder="整改要求" oninput="app.updateAuditCardField(this, 'action'); app.autoGrowAuditCell(this)">${escapeHTML(item.action || '')}</textarea></td>
                    <td><input type="date" class="ax-cell ax-date" data-field="due" value="${escapeHTML(item.due || '')}" oninput="app.updateAuditCardField(this, 'due')"></td>
                    <td class="ax-evi" tabindex="0" onpaste="app.handleAuditPaste(event, this)" ondragover="event.preventDefault(); this.classList.add('is-drop')" ondragleave="this.classList.remove('is-drop')" ondrop="app.handleAuditDrop(event, this)" title="粘贴截图 / 拖拽 / 点击上传">
                        <div class="ax-evi-grid" data-evidence-grid>${evidenceHtml}</div>
                        <label class="ax-evi-upload" title="上传">+<input type="file" multiple style="display:none" onchange="app.handleAuditFileInput(event, this)"></label>
                    </td>
                    <td class="ax-act"><button type="button" class="ax-del" title="删除" onclick="app.deleteExecutionAuditRow(this)">×</button></td>
                    <td class="audit-card-hidden">${this.createAuditHiddenField('input', item.input || '')}</td>
                </tr>`;
        },

        autoGrowAuditCell(el) {
            if (!el) return;
            el.style.height = 'auto';
            el.style.height = Math.min(el.scrollHeight, 180) + 'px';
        },

        renderAuditDashboardHtml(moduleNode, processNode, items, stats) {
            const passRate = stats.total ? Math.round((stats.ok / stats.total) * 100) : 0;
            const catRows = Object.values(stats.byCategory)
                .filter(c => c.total > 0)
                .sort((a, b) => b.issues - a.issues || b.total - a.total)
                .map(c => {
                    const okPct = c.total ? Math.round(((c.total - c.issues) / c.total) * 100) : 0;
                    return `<tr>
                        <td>${escapeHTML(c.label)}</td>
                        <td class="adb-bar-cell"><div class="adb-bar"><i style="width:${okPct}%"></i></div></td>
                        <td class="num">${c.total - c.issues}/${c.total}</td>
                        <td class="num">${okPct}%</td>
                    </tr>`;
                }).join('') || '<tr><td colspan="4" class="adb-empty">暂无数据</td></tr>';
            const sev = stats.bySeverity || { major: 0, normal: 0, minor: 0 };
            const moduleId = moduleNode?.id ?? '';
            const pId = processNode?.id ?? '';
            return `
                <section class="adb-card">
                    <div class="adb-head">
                        <div class="adb-title">
                            <h4>文件稽核结果看板</h4>
                            <span class="adb-sub">${escapeHTML(processNode?.l2 || '')} · ${escapeHTML(moduleNode?.dept || '')}</span>
                        </div>
                        <button type="button" class="adb-export" onclick="app.exportAuditIssues('${escapeJSStr(moduleId)}','${escapeJSStr(pId)}')">导出问题清单</button>
                    </div>
                    <div class="adb-stats">
                        <div class="adb-stat"><div class="lbl">检查项</div><div class="val">${stats.total}</div></div>
                        <div class="adb-stat"><div class="lbl">已执行</div><div class="val ok">${stats.ok}</div></div>
                        <div class="adb-stat"><div class="lbl">问题项</div><div class="val issue">${stats.issues}</div></div>
                        <div class="adb-stat"><div class="lbl">不适用</div><div class="val">${stats.na}</div></div>
                        <div class="adb-stat"><div class="lbl">未检查</div><div class="val warn">${stats.total - stats.checked}</div></div>
                        <div class="adb-stat"><div class="lbl">合格率</div><div class="val rate">${passRate}<em>%</em></div></div>
                    </div>
                    <div class="adb-split">
                        <div class="adb-panel">
                            <div class="adb-panel-title">类别合格率</div>
                            <table class="adb-tbl"><tbody>${catRows}</tbody></table>
                        </div>
                        <div class="adb-panel">
                            <div class="adb-panel-title">问题严重度分布</div>
                            <div class="adb-sev">
                                <div class="adb-sev-item sev-major"><div class="num">${sev.major || 0}</div><div class="lbl">重大</div></div>
                                <div class="adb-sev-item sev-normal"><div class="num">${sev.normal || 0}</div><div class="lbl">一般</div></div>
                                <div class="adb-sev-item sev-minor"><div class="num">${sev.minor || 0}</div><div class="lbl">轻微</div></div>
                                <div class="adb-sev-item sev-evi"><div class="num">${stats.evidenceCount}</div><div class="lbl">证据数</div></div>
                            </div>
                        </div>
                    </div>
                </section>`;
        },

        renderExecutionAuditHtml(moduleNode, processNode) {
            const items = this.getExecutionAuditItems(processNode);
            const stats = this.getExecutionAuditStats(items);
            const dccCount = this.countDccFiles(processNode);
            const operator = this.getAuditOperatorName();
            const updatedAt = processNode?.executionAudit?.updatedAt
                ? new Date(processNode.executionAudit.updatedAt).toLocaleString('zh-CN', { hour12: false })
                : '尚未保存稽核记录';
            const rowsHtml = items.length
                ? items.map((item, index) => this.createExecutionAuditRowHtml(item, index)).join('')
                : '';
            const categoryTabs = this.getExecutionAuditCategoryDefs().map((item, index) => {
                const count = item.key === 'all' ? items.length : items.filter(row => this.inferExecutionAuditCategory(row) === item.key).length;
                return `<button type="button" class="audit-tab-btn ${index === 0 ? 'active' : ''}" data-audit-filter="${item.key}" onclick="app.filterExecutionAuditCategory('${item.key}')">${item.label} <span>${count}</span></button>`;
            }).join('');
            const statusText = processNode?.executionAudit?.updatedAt ? '已保存稽核记录' : '尚未保存稽核记录';
            const statusClass = processNode?.executionAudit?.updatedAt ? 'saved' : 'draft';

            return `
                <div class="audit-shell audit-shell-v2" data-version="20260611-audit-checklist-board">
                    <section class="audit-topbar">
                        ${this.renderAuditDashboardHtml(moduleNode, processNode, items, stats)}
                        <aside class="audit-file-side">
                            <div class="audit-file-side-head">
                                <div class="audit-file-icon">稽</div>
                                <div>
                                    <h3>${escapeHTML(processNode?.l2 || '未命名流程')}</h3>
                                    <span class="audit-file-status">${escapeHTML(processNode?.status || '未开始')}</span>
                                </div>
                            </div>
                            <ul class="audit-file-side-meta">
                                <li><span>所属部门</span><b>${escapeHTML(moduleNode?.dept || '-')}</b></li>
                                <li><span>业务模块</span><b>${escapeHTML(moduleNode?.l1 || '-')}</b></li>
                                <li><span>文件层级</span><b>${escapeHTML(processNode?.level || '-')}</b></li>
                                <li><span>DCC 文件</span><b>${dccCount}</b></li>
                                <li><span>稽核人</span><b>${escapeHTML(operator)}</b></li>
                                <li><span>稽核日期</span><b>${this.formatAuditDate(new Date())}</b></li>
                                <li class="audit-file-side-status"><span>记录状态</span><b class="audit-status-${statusClass}">${escapeHTML(statusText)}</b></li>
                                <li class="audit-file-side-updated"><span>上次更新</span><b>${escapeHTML(updatedAt)}</b></li>
                            </ul>
                        </aside>
                    </section>

                    <section class="audit-tabbar">
                        ${categoryTabs}
                        <div class="audit-tab-spacer"></div>
                        <button type="button" class="audit-add-btn" onclick="app.addExecutionAuditManualRow()">+ 新增人工检查项</button>
                    </section>

                    <div class="ax-wrap">
                        <table class="ax-tbl">
                            <colgroup>
                                <col style="width:42px"><col style="width:60px"><col style="width:96px">
                                <col style="width:260px"><col style="width:96px"><col style="width:200px">
                                <col style="width:140px"><col style="width:100px"><col style="width:80px">
                                <col style="width:220px"><col style="width:200px"><col style="width:200px">
                                <col style="width:130px"><col style="width:170px"><col style="width:42px">
                            </colgroup>
                            <thead>
                                <tr>
                                    <th>#</th><th>来源</th><th>类别</th><th>检查重点</th><th>责任对象</th>
                                    <th>输出 / 证据要求</th><th>抽样 / 方法</th><th>执行判定</th><th>等级</th>
                                    <th>稽核记录</th><th>问题描述</th><th>整改要求</th><th>整改截止</th>
                                    <th>证据</th><th></th>
                                </tr>
                            </thead>
                            <tbody id="executionAuditRows">
                                ${rowsHtml || `<tr><td colspan="15" class="audit-empty">当前节点还没有可稽核检查项。可以先补 SIPOC 的责任 / 动作 / 输出，或点上方「新增人工检查项」。</td></tr>`}
                            </tbody>
                        </table>
                    </div>
                </div>`;
        },

        filterExecutionAuditCategory(category) {
            document.querySelectorAll('.audit-tab-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.auditFilter === category);
            });
            document.querySelectorAll('#executionAuditRows .ax-row').forEach(row => {
                row.hidden = category !== 'all' && row.dataset.category !== category;
            });
        },

        updateAuditCardField(control, field) {
            const row = control?.closest('.ax-row');
            if (!row) return;
            const value = control.value || '';
            if (field === 'result') {
                row.dataset.result = value;
                row.classList.forEach(c => { if (c.startsWith('result-')) row.classList.remove(c); });
                row.classList.add('result-' + value);
                control.className = 'ax-cell ax-result result-' + value;
            } else if (field === 'severity') {
                row.dataset.severity = value;
                control.className = 'ax-cell ax-sev severity-' + (value || 'none');
            } else if (field === 'category') {
                row.dataset.category = value;
            }
        },

        addExecutionAuditManualRow() {
            const tbody = document.getElementById('executionAuditRows');
            if (!tbody) return;
            const empty = tbody.querySelector(':scope > tr > .audit-empty');
            if (empty) empty.closest('tr').remove();
            const index = tbody.querySelectorAll('.ax-row').length;
            tbody.insertAdjacentHTML('beforeend', this.createExecutionAuditRowHtml({
                source: '人工',
                sourceKey: `manual-${Date.now()}-${index}`,
                category: 'responsibility',
                result: 'not_checked',
                method: '现场抽查 / 访谈确认',
            }, index));
            this.filterExecutionAuditCategory('all');
            const rows = tbody.querySelectorAll('.ax-row');
            const newRow = rows[rows.length - 1];
            if (newRow) {
                newRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
                newRow.querySelectorAll('textarea').forEach(t => this.autoGrowAuditCell(t));
            }
        },

        deleteExecutionAuditRow(button) {
            const row = button?.closest('.ax-row');
            if (!row) return;
            if (!confirm('删除该检查项？')) return;
            row.remove();
            document.querySelectorAll('#executionAuditRows .ax-row .ax-num').forEach((cell, idx) => {
                cell.textContent = String(idx + 1);
            });
        },

        _detectAuditFileKind(file) {
            const mime = (file.type || '').toLowerCase();
            const name = (file.name || '').toLowerCase();
            if (mime.startsWith('image/') || /\.(png|jpe?g|svg|gif|webp|bmp)$/.test(name)) return 'image';
            if (mime === 'application/pdf' || /\.pdf$/.test(name)) return 'pdf';
            if (/sheet|excel|csv/.test(mime) || /\.(xlsx|xls|csv)$/.test(name)) return 'form';
            if (/word|officedocument\.wordprocessingml/.test(mime) || /\.(docx|doc)$/.test(name)) return 'word';
            return 'image';
        },

        async _uploadAuditFile(file) {
            const kind = this._detectAuditFileKind(file);
            let name = file.name || `paste-${Date.now()}.${kind === 'image' ? 'png' : 'bin'}`;
            if (/^image\.(png|jpe?g)$/i.test(name)) {
                name = `paste-${Date.now()}.${name.split('.').pop()}`;
            }
            const res = await fetch('/api/dcc/upload', {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'Content-Type': file.type || 'application/octet-stream',
                    'X-File-Name': encodeURIComponent(name),
                    'X-Dcc-Kind': kind,
                },
                body: file,
            });
            if (!res.ok) {
                let msg = '上传失败 ' + res.status;
                try { const j = await res.json(); if (j.error) msg = j.error; } catch (_) {}
                throw new Error(msg);
            }
            const json = await res.json();
            return {
                fileId: json.fileId || json.id,
                name: json.name || name,
                mime: json.contentType || json.mime || file.type || '',
                size: json.size || file.size || 0,
                kind,
            };
        },

        async _appendAuditEvidence(row, files) {
            if (!row || !files || !files.length) return;
            const grid = row.querySelector('[data-evidence-grid]');
            if (!grid) return;
            for (const file of files) {
                const placeholder = document.createElement('div');
                placeholder.className = 'audit-evi-tag audit-evi-uploading';
                placeholder.textContent = '…';
                grid.appendChild(placeholder);
                try {
                    const meta = await this._uploadAuditFile(file);
                    placeholder.outerHTML = this.createAuditEvidenceTagHtml(meta);
                } catch (e) {
                    placeholder.textContent = '失败';
                    placeholder.classList.add('audit-evi-failed');
                    if (typeof showToast === 'function') showToast(e.message || '证据上传失败', 'error');
                }
            }
        },

        handleAuditPaste(event, zone) {
            const items = event.clipboardData?.items;
            if (!items) return;
            const files = [];
            for (const it of items) {
                if (it.kind === 'file') {
                    const f = it.getAsFile();
                    if (f) files.push(f);
                }
            }
            if (!files.length) return;
            event.preventDefault();
            const row = zone.closest('.ax-row');
            this._appendAuditEvidence(row, files);
        },

        handleAuditDrop(event, zone) {
            event.preventDefault();
            zone.classList.remove('is-drop');
            const files = Array.from(event.dataTransfer?.files || []);
            if (!files.length) return;
            const row = zone.closest('.ax-row');
            this._appendAuditEvidence(row, files);
        },

        handleAuditFileInput(event, input) {
            const row = input.closest('.ax-row');
            const files = Array.from(input.files || []);
            this._appendAuditEvidence(row, files);
            input.value = '';
        },

        removeAuditEvidence(button) {
            const tag = button?.closest('.audit-evi-tag');
            if (!tag) return;
            tag.remove();
        },

        exportAuditIssues(moduleId, pId) {
            const { m, p } = this.findModuleProcess(moduleId, pId);
            if (!m || !p) {
                if (typeof showToast === 'function') showToast('未找到流程节点', 'error');
                return;
            }
            let items = this.collectAuditCardsFromDom();
            if (!items.length) items = this.getExecutionAuditItems(p);
            const issues = items.filter(i => ['partial', 'issue', 'evidence'].includes(i.result));
            if (!issues.length) {
                if (typeof showToast === 'function') showToast('当前没有需要导出的问题项', 'info');
                return;
            }
            const headers = ['序号', '类别', '检查重点', '责任对象', '执行判定', '问题等级', '稽核记录', '问题描述', '整改要求', '整改截止', '证据数', '抽样方法'];
            const rows = issues.map((it, idx) => [
                idx + 1,
                this.auditCategoryLabel(this.inferExecutionAuditCategory(it)),
                it.task || '',
                it.owner || '',
                this.auditResultLabel(it.result),
                this.auditSeverityLabel(it.severity),
                it.auditNote || '',
                it.issue || '',
                it.action || '',
                it.due || '',
                Array.isArray(it.evidenceFiles) ? it.evidenceFiles.length : 0,
                it.method || '',
            ]);
            const csv = '﻿' + [headers, ...rows].map(r => r.map(c => {
                const s = String(c ?? '').replace(/"/g, '""');
                return /[",\n\r]/.test(s) ? `"${s}"` : s;
            }).join(',')).join('\r\n');
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const stamp = new Date().toISOString().slice(0, 10);
            a.href = url;
            a.download = `稽核问题清单_${m.dept || ''}_${p.l2 || ''}_${stamp}.csv`;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        },

        collectAuditCardsFromDom() {
            const rows = Array.from(document.querySelectorAll('#executionAuditRows .ax-row'));
            return rows.map((row, idx) => {
                const read = (field) => (row.querySelector(`[data-field="${field}"]`)?.value || '').trim();
                const evidenceFiles = Array.from(row.querySelectorAll('.audit-evi-tag[data-evi-id]')).map(tag => ({
                    fileId: tag.dataset.eviId,
                    name: tag.querySelector('img')?.alt || tag.querySelector('.audit-evi-doc')?.textContent || '证据',
                    mime: tag.querySelector('img') ? 'image/*' : '',
                }));
                const sourceKey = row.dataset.sourceKey || `audit-${Date.now()}-${idx}`;
                return {
                    id: sourceKey,
                    sourceKey,
                    source: row.dataset.source || '人工',
                    category: read('category') || row.dataset.category || 'responsibility',
                    owner: read('owner'),
                    task: read('task'),
                    input: read('input'),
                    output: read('output'),
                    method: read('method'),
                    result: read('result') || 'not_checked',
                    issue: read('issue'),
                    severity: read('severity'),
                    action: read('action'),
                    due: read('due'),
                    auditNote: read('auditNote'),
                    evidenceFiles,
                };
            });
        },

        async saveExecutionAudit(moduleId, pId) {
            if (window.__specialBoardReadOnly || !this.isSpecialAdmin()) {
                showToast('文件稽核仅管理员可保存', 'error');
                return false;
            }
            const { p } = this.findModuleProcess(moduleId, pId);
            if (!p) {
                showToast('未找到当前流程节点', 'error');
                return false;
            }
            const items = this.collectAuditCardsFromDom().filter(item =>
                item.owner || item.task || item.output || item.issue || item.action || item.auditNote || (item.evidenceFiles && item.evidenceFiles.length)
            );

            p.executionAudit = {
                updatedAt: new Date().toISOString(),
                items,
            };
            await this.save();
            this.renderDeptView();
            document.getElementById('appModal')?.close();
            showToast('文件稽核记录已保存');
            return true;
        },

        currentModalAction: null, currentModalData: null,

        openModal(mode, data = {}) {
            try {
                const modal = document.getElementById('appModal');
                const title = document.getElementById('modalTitle');
                const body = document.getElementById('modalFormContainer');
                
                this.currentModalAction = mode; this.currentModalData = data;
                modal.classList.remove('wide-modal', 'guide-modal', 'org-settings-modal', 'org-transfer-modal', 'plan-report-wide-modal', 'audit-modal'); body.style.display = 'block'; modal.style.height = 'auto';

                // 每次打开都还原 footer 到默认状态，防止 todo/sipoc 模式修改后污染后续调用
                document.getElementById('modalFooter').innerHTML = `
                    <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">取消</button>
                    <button class="btn btn-primary" id="modalSubmitBtn">保存</button>
                `;
                const btn = document.getElementById('modalSubmitBtn');
                btn.onclick = () => this.handleModalSubmit();

                let html = '';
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
                        <div class="form-group"><label class="form-label">模块名称</label><input type="text" id="inpName" class="form-input" value="${escapeHTML(mName)}"></div>
                        <div class="form-group" style="margin-top:10px;"><label class="form-label">模块文件层级</label>
                            <select id="inpLevel" class="form-select">
                                <option value="L1" ${mLevel==='L1'?'selected':''}>L1 (架构手册)</option>
                                <option value="L2" ${mLevel==='L2'?'selected':''}>L2 (程序文件)</option>
                                <option value="L3" ${mLevel==='L3'?'selected':''}>L3 (作业指导书)</option>
                                <option value="L4" ${mLevel==='L4'?'selected':''}>L4 (表单/记录)</option>
                            </select>
                        </div>
                        <div class="form-group" style="margin-top:10px;"><label class="form-label">架构确认日期</label><input type="date" id="inpArchDate" class="form-input" value="${escapeHTML(mDate)}"></div>
                    `;
                } 
                else if (mode === 'addProcess' || mode === 'editProcess') {
                    title.innerText = mode === 'addProcess' ? "新增流程" : "编辑流程属性"; let def = { l2:'', level:'L3', status:'未开始', progress:0 }; let dates = { dateId:'', dateSipoc:'', dateDoc:'', dateFinal:'' }; 
                    if (mode === 'addProcess') { dates = getDefaultDates(); } else if (mode === 'editProcess') { const m = this.data.arch.find(a => String(a.id) === String(data.moduleId)); const s = m.subs.find(sub => String(sub.id) === String(data.pId)); def = { ...s }; dates = { dateId: s.dateId || s.startTime || '', dateSipoc: s.dateSipoc || '', dateDoc: s.dateDoc || '', dateFinal: s.dateFinal || '' }; }
                    html = `
                        <div class="form-group"><label class="form-label">流程名称</label><input type="text" id="inpName" class="form-input" value="${escapeHTML(def.l2)}"></div>
                        <div style="display:flex; gap:15px; margin-top:10px;">
                            <div class="form-group" style="flex:1"><label class="form-label">文件层级</label>
                                <select id="inpLevel" class="form-select">
                                    <option value="L1" ${def.level==='L1'?'selected':''}>L1 (架构手册)</option>
                                    <option value="L2" ${def.level==='L2'?'selected':''}>L2 (程序文件)</option>
                                    <option value="L3" ${def.level==='L3'?'selected':''}>L3 (作业指导书)</option>
                                    <option value="L4" ${def.level==='L4'?'selected':''}>L4 (表单/记录)</option>
                                </select>
                            </div>
                            <div class="form-group" style="flex:1"><label class="form-label">当前状态</label>
                                <select id="inpStatus" class="form-select">
                                    <option value="未开始" ${def.status==='未开始'?'selected':''}>未开始</option>
                                    <option value="梳理中" ${def.status==='梳理中'?'selected':''}>梳理中</option>
                                    <option value="已定稿" ${def.status==='已定稿'?'selected':''}>已定稿</option>
                                    <option value="已发布" ${def.status==='已发布'?'selected':''}>已发布</option>
                                </select>
                            </div>
                        </div>
                        <div style="margin-top:20px; padding-top:15px; border-top:1px dashed #e2e8f0;"><div style="font-size:11px; color:#64748b; font-weight:700; margin-bottom:10px;">📅 里程碑日历 (留空则不显示在日历上)</div><div style="display:flex; gap:15px; margin-bottom:10px;"><div class="form-group" style="flex:1"><label class="form-label">流程识别</label><input type="date" id="inpDateId" class="form-input" value="${escapeHTML(dates.dateId)}"></div><div class="form-group" style="flex:1"><label class="form-label">SIPOC梳理</label><input type="date" id="inpDateSipoc" class="form-input" value="${escapeHTML(dates.dateSipoc)}"></div></div><div style="display:flex; gap:15px; margin-bottom:10px;"><div class="form-group" style="flex:1"><label class="form-label">文件编制/定稿</label><input type="date" id="inpDateDoc" class="form-input" value="${escapeHTML(dates.dateDoc)}"></div><div class="form-group" style="flex:1"><label class="form-label">签发上传发布</label><input type="date" id="inpDateFinal" class="form-input" value="${escapeHTML(dates.dateFinal)}"></div></div><div class="form-group"><label class="form-label">整体进度 (0-100%)</label><input type="number" id="inpProg" class="form-input" min="0" max="100" value="${def.progress}"></div></div>
                    `;
                }
                else if (mode === 'todo') {
                    modal.classList.add('guide-modal'); const p = this.findProcess(data.pId);
                    title.innerHTML = `📌 遗留待办事项 - <span style="color:var(--primary);">${escapeHTML(p.l2)}</span>`; body.style.display = 'flex';
                    html = `
                        <div style="background:#f8fafc; padding:15px; border-radius:8px; margin-bottom:15px; border:1px solid #e2e8f0; display:flex; gap:10px; align-items:flex-end;"><div class="form-group" style="flex:1.5;"><label class="form-label">问题描述 / 遗留项 <span style="color:var(--danger)">*</span></label><input type="text" id="newTodoDesc" class="form-input" placeholder="输入发现的断点或问题..." onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><div class="form-group" style="flex:1;"><label class="form-label">责任人</label><input type="text" id="newTodoOwner" class="form-input" placeholder="如: 张三" onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><div class="form-group" style="flex:1;"><label class="form-label">预计完成时间</label><input type="date" id="newTodoDate" class="form-input" onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><div class="form-group" style="flex:1;"><label class="form-label">当前进度</label><input type="text" id="newTodoProgress" class="form-input" placeholder="如: 处理中/50%" onkeydown="if(event.key==='Enter') app.addTodo('${p.id}')"></div><button class="btn btn-primary" onclick="app.addTodo('${p.id}')" style="height:38px; padding: 0 20px; white-space:nowrap;">+ 添 加</button></div>
                        <div id="todoListContainer" style="max-height: 400px; overflow-y: auto; border:1px solid #e2e8f0; border-radius:8px;">${this.generateTodoHtml(p)}</div>
                    `;
                    document.getElementById('modalFooter').innerHTML = `<button class="btn btn-primary" onclick="document.getElementById('appModal').close()">关闭面板</button>`;
                } 
                else if (mode === 'executionAudit') {
                    modal.classList.add('audit-modal');
                    const { m, p } = this.findModuleProcess(data.moduleId, data.pId);
                    if (!m || !p) {
                        title.innerText = '文件稽核 / 稽核 Checklist';
                        html = `<div class="audit-empty">未找到当前业务节点，请刷新后重试。</div>`;
                        document.getElementById('modalFooter').innerHTML = `<button class="btn btn-primary" onclick="document.getElementById('appModal').close()">关闭</button>`;
                    } else {
                        title.innerHTML = `<span>文件稽核 / 稽核 Checklist（文件条款执行稽核）</span>`;
                        html = this.renderExecutionAuditHtml(m, p);
                        document.getElementById('modalFooter').innerHTML = `
                            <button class="btn btn-outline" onclick="document.getElementById('appModal').close()">关闭</button>
                            <button class="btn btn-outline" onclick="app.saveExecutionAudit('${escapeJSStr(m.id)}', '${escapeJSStr(p.id)}')">暂存</button>
                            <button class="btn btn-primary" onclick="app.saveExecutionAudit('${escapeJSStr(m.id)}', '${escapeJSStr(p.id)}')">保存稽核记录</button>
                        `;
                        setTimeout(() => {
                            document.querySelectorAll('#executionAuditRows textarea.ax-cell').forEach(t => app.autoGrowAuditCell(t));
                        }, 0);
                    }
                }
                else if (mode === 'sipoc') {
                    modal.classList.add('wide-modal'); const m = this.data.arch.find(a => String(a.id) === String(data.moduleId)); const p = m.subs.find(s => String(s.id) === String(data.pId));
                    let steps = p.sipoc && Array.isArray(p.sipoc.steps) ? p.sipoc.steps : [];
                    if (steps.length === 0) steps.push({ s:'', i:'', i_req:'', p:'', action:'', control:'', role:'', evidence:'', o:'', o_req:'', c:'' });
                    
                    const safeMeta = p.sipoc && p.sipoc.meta ? p.sipoc.meta : {};

                    title.innerHTML = `<span>SIPOC 定义 - ${escapeHTML(p.l2)}</span>`; body.style.display = 'flex';
                    html = `
                        <div class="sipoc-modal-layout">
                            <div class="proc-name-section">
                                <div>
                                    <div class="proc-name-title">过程名称 (PROCESS NAME)</div>
                                    <div class="proc-name-val">${escapeHTML(p.l2)}</div>
                                </div>
                                <button class="btn btn-small btn-guide" onclick="openGuide()">📖 查看 SIPOC 填写规范 (红黑榜)</button>
                            </div>
                            
                            <div class="meta-bar">
                                <div class="meta-item"><span class="meta-label">过程所有者(Owner)</span><input type="text" class="meta-input" id="metaOwner" value="${escapeHTML(safeMeta.owner || '')}" placeholder="填岗位"></div>
                                <div class="meta-item"><span class="meta-label">起点(START)</span><input type="text" class="meta-input" id="metaStart" value="${escapeHTML(safeMeta.start || '')}" placeholder="何时触发？"></div>
                                <div class="meta-item"><span class="meta-label">终点(END)</span><input type="text" class="meta-input" id="metaEnd" value="${escapeHTML(safeMeta.end || '')}" placeholder="何时结束？"></div>
                                <div class="meta-item"><span class="meta-label">关键KPI</span><input type="text" class="meta-input" id="metaKpi" value="${escapeHTML(safeMeta.kpi || '')}" placeholder="如：及时率>98%"></div>
                                <div class="meta-item"><span class="meta-label">适用ISO</span><input type="text" class="meta-input" id="metaIso" value="${escapeHTML(safeMeta.iso || '')}"></div>
                            </div>
                            
                            <div class="sipoc-table-wrapper">
                                <table class="sipoc-table" id="sipocTable">
                                    <thead>
                                        <tr>
                                            <th class="th-s">供方 (S)<span class="th-help-icon" title="谁提供输入物？通常是上游岗位或部门。">?<div class="th-tooltip">谁提供输入物？通常是上游岗位或部门。</div></span></th>
                                            <th class="th-i">输入 (I)<span class="th-help-icon" title="必须是带状态的实体名词，如‘已签字订单’。">?<div class="th-tooltip">必须是带状态的实体名词。如“已签字订单”。</div></span></th>
                                            <th class="th-i">输入要求<span class="th-help-icon" title="对输入物的质量要求，不达标则无法开展下一步。">?<div class="th-tooltip">对输入物的质量要求，不达标则无法开展下一步。</div></span></th>
                                            <th class="th-p">步骤 (P)<span class="th-help-icon" title="核心动作！必须是‘动宾结构’。如：核对单据。">?<div class="th-tooltip">核心动作！必须是“动宾结构”。如：核对单据。</div></span></th>
                                            <th class="th-p">动作描述</th>
                                            <th class="th-other">控制依据<span class="th-help-icon" title="如何保证做对？必须是客观事物：如SOP标准、防呆治具。">?<div class="th-tooltip">如何保证做对？必须是客观事物：如SOP标准、防呆治具。</div></span></th>
                                            <th class="th-other">责任人</th>
                                            <th class="th-other">记录/证据<span class="th-help-icon" title="做完留下的痕迹。如：检验报告、系统审批日志。">?<div class="th-tooltip">做完留下的痕迹。如：检验报告、系统审批日志。</div></span></th>
                                            <th class="th-o">输出 (O)<span class="th-help-icon" title="这一步产出了什么实体结果？将作为下游的输入。">?<div class="th-tooltip">这一步产出了什么实体结果？将作为下游的输入。</div></span></th>
                                            <th class="th-o">输出要求</th>
                                            <th class="th-c">客户 (C)<span class="th-help-icon" title="谁接收你的输出物？下游岗位/部门。">?<div class="th-tooltip">谁接收你的输出物？下游岗位/部门。</div></span></th>
                                            <th>操作</th>
                                        </tr>
                                    </thead>
                                    <tbody id="sipocTbody"></tbody>
                                </table>
                            </div>
                            <div class="undo-container"><button class="btn btn-outline btn-small" onclick="app.addSipocRow()">+ 增加步骤</button></div>
                        </div>
                    `;
                    setTimeout(() => { const tbody = document.getElementById('sipocTbody'); if(tbody) steps.forEach(step => tbody.appendChild(this.createSipocRow(step))); }, 0);
                }
                else if (mode === 'addPlan' || mode === 'editPlan') {
                    title.innerText = mode === 'addPlan' ? "新增月度梳理计划" : "编辑月度计划"; 
                    let p = { month: this.currentPlanMonth, dept: this.data.depts[0] || '', fileName: '', content: '', currentStatus: '未开始' };
                    if (mode === 'editPlan') {
                        const existingPlan = this.data.plans.find(x => String(x.id) === String(data));
                        if (existingPlan) p = { ...existingPlan };
                    }
                    const selected = (value, current) => String(value || '') === String(current || '') ? 'selected' : '';
                    const textValue = (keys, fallback = '') => escapeHTML(this.planValue(p, keys, fallback));
                    const planStatus = this.getPlanStatus(p);
                    html = `
                        <div class="plan-form-section">
                            <div class="plan-form-grid">
                                <div class="form-group"><label class="form-label">计划月份</label><input type="month" id="inpPlanMonth" class="form-input" value="${textValue(['month','planMonth'])}"></div>
                                <div class="form-group"><label class="form-label">责任部门</label>
                            <select id="inpPlanDept" class="form-select">
                                ${this.data.depts.map(d => `<option value="${escapeHTML(d)}" ${p.dept === d ? 'selected' : ''}>${escapeHTML(d)}</option>`).join('')}
                            </select>
                                </div>
                                <div class="form-group"><label class="form-label">文件名称</label><input type="text" id="inpPlanFileName" class="form-input" value="${textValue(['fileName','content'])}" placeholder="如：供应商管理程序"></div>
                                <div class="form-group"><label class="form-label">文件类型</label><input type="text" id="inpPlanFileType" class="form-input" value="${textValue(['fileType'])}" placeholder="程序文件 / 指导书 / 表单"></div>
                                <div class="form-group"><label class="form-label">新建/修订</label>
                                    <select id="inpPlanChangeType" class="form-select">
                                        <option value="">未选择</option>
                                        <option value="新建" ${selected('新建', p.changeType)}>新建</option>
                                        <option value="修订" ${selected('修订', p.changeType)}>修订</option>
                                    </select>
                                </div>
                                <div class="form-group"><label class="form-label">责任人</label><input type="text" id="inpPlanOwner" class="form-input" value="${textValue(['owner','responsible'])}" placeholder="责任人"></div>
                                <div class="form-group"><label class="form-label">优先级</label>
                                    <select id="inpPlanPriority" class="form-select">
                                        <option value="">未设置</option>
                                        ${['高','中','低'].map(v => `<option value="${v}" ${selected(v, p.priority)}>${v}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="form-group" style="margin-top:12px;"><label class="form-label">梳理原因</label><textarea id="inpPlanReason" class="form-input" rows="2">${textValue(['reason'])}</textarea></div>
                            <div class="form-group" style="margin-top:12px;"><label class="form-label">现状 / 问题</label><textarea id="inpPlanCurrentSituation" class="form-input" rows="2">${textValue(['currentSituation','situation'])}</textarea></div>
                        </div>
                        <div class="plan-form-section">
                            <div class="plan-form-title">节点计划</div>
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
                        </div>
                        <div class="plan-form-section">
                            <div class="plan-form-grid">
                                <div class="form-group"><label class="form-label">是否需体系协助</label><input type="text" id="inpPlanNeedHelp" class="form-input" value="${textValue(['needHelp'])}" placeholder="是 / 否"></div>
                                <div class="form-group"><label class="form-label">协助方式</label><input type="text" id="inpPlanHelpMethod" class="form-input" value="${textValue(['helpMethod'])}"></div>
                                <div class="form-group"><label class="form-label">配套记录/表单状态</label><input type="text" id="inpPlanRecordStatus" class="form-input" value="${textValue(['recordStatus'])}"></div>
                                <div class="form-group"><label class="form-label">关联流程/系统</label><input type="text" id="inpPlanRelated" class="form-input" value="${textValue(['relatedProcess'])}"></div>
                                <div class="form-group"><label class="form-label">当前状态</label>
                                    <select id="inpPlanStatus" class="form-select">
                                        ${['未开始','进行中','已延误','已完成','已取消'].map(v => `<option value="${v}" ${selected(v, planStatus)}>${v}</option>`).join('')}
                                    </select>
                                </div>
                            </div>
                            <div class="form-group" style="margin-top:12px;"><label class="form-label">Remark</label><textarea id="inpPlanRemark" class="form-input" rows="2">${textValue(['remark','Remark'])}</textarea></div>
                        </div>
                    `;
                }

                body.innerHTML = html; 
                modal.showModal();
            } catch (err) {
                console.error(err);
                showToast("打开面板失败", "error");
            }
        },

        generateTodoHtml(p) {
            if (!p.todos || p.todos.length === 0) return `<div style="text-align:center; color:#94a3b8; padding:40px; font-size:13px;">暂无待办事项，请在上方录入。</div>`;
            let tbody = p.todos.map(t => {
                const isDone = t.done;
                const txtColor = isDone ? '#94a3b8' : '#0f172a';
                const textDeco = isDone ? 'line-through' : 'none';
                
                return `
                <tr style="background:${isDone?'#f8fafc':'#fff'}; transition:0.2s;">
                    <td style="text-align:center; vertical-align:middle; width:40px;"><input type="checkbox" ${isDone ? 'checked' : ''} onchange="app.toggleTodo('${p.id}', '${t.id}', this.checked)" style="width:16px; height:16px; cursor:pointer; accent-color:var(--success);"></td>
                    <td style="width: 35%;"><input type="text" value="${escapeHTML(t.desc)}" class="inline-edit-input" style="text-decoration:${textDeco}; color:${txtColor}; font-weight:500;" placeholder="问题描述" onchange="app.updateTodoField('${p.id}', '${t.id}', 'desc', this.value)" ${isDone?'disabled':''}></td>
                    <td style="width: 15%;"><input type="text" value="${escapeHTML(t.owner || '')}" class="inline-edit-input" style="text-decoration:${textDeco}; color:${txtColor};" placeholder="责任人" onchange="app.updateTodoField('${p.id}', '${t.id}', 'owner', this.value)" ${isDone?'disabled':''}></td>
                    <td style="width: 18%;"><input type="date" value="${escapeHTML(t.dueDate || '')}" class="inline-edit-input" style="text-decoration:${textDeco}; color:${txtColor}; cursor:text;" onchange="app.updateTodoField('${p.id}', '${t.id}', 'dueDate', this.value)" ${isDone?'disabled':''}></td>
                    <td style="width: 18%;"><input type="text" value="${escapeHTML(t.progress || '')}" class="inline-edit-input" style="color:${txtColor};" placeholder="填写进度..." onchange="app.updateTodoField('${p.id}', '${t.id}', 'progress', this.value)" ${isDone?'disabled':''}></td>
                    <td style="text-align:center; vertical-align:middle; width:50px;"><button onclick="app.deleteTodo('${p.id}', '${t.id}')" title="删除此待办" style="background:none; border:none; color:#cbd5e1; cursor:pointer; font-size:18px; line-height:1; transition:0.2s;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='#cbd5e1'">🗑️</button></td>
                </tr>
                `;
            }).join('');
            return `<table class="plan-table" style="margin:0; border:none; border-radius:0; table-layout:fixed;"><thead style="position:sticky; top:0; z-index:1; box-shadow:0 1px 2px rgba(0,0,0,0.05);"><tr><th style="text-align:center; width:40px;">状态</th><th style="width:35%;">待办事项描述</th><th style="width:15%;">责任人</th><th style="width:18%;">预计完成日期</th><th style="width:18%;">当前处理进度</th><th style="text-align:center; width:50px;">操作</th></tr></thead><tbody>${tbody}</tbody></table>`;
        },
        
        async addTodo(pId) {
            try {
                const descInp = document.getElementById('newTodoDesc'); const ownerInp = document.getElementById('newTodoOwner'); const dateInp = document.getElementById('newTodoDate'); const progInp = document.getElementById('newTodoProgress');
                const desc = descInp.value.trim(); const owner = ownerInp.value.trim(); const dueDate = dateInp.value; const progress = progInp.value.trim();
                if (!desc) return showToast("请输入待办问题描述", "error");
                const p = this.findProcess(pId); if (!p) return; if (!Array.isArray(p.todos)) p.todos = [];
                p.todos.push({ id: Date.now(), desc, owner, dueDate, progress, done: false }); 
                await this.save();
                descInp.value = ''; ownerInp.value = ''; dateInp.value = ''; progInp.value = '';
                document.getElementById('todoListContainer').innerHTML = this.generateTodoHtml(p); this.reRenderCurrentView(); 
            } catch(e) { console.error(e); }
        },
        async updateTodoField(pId, todoId, field, val) {
            try {
                const p = this.findProcess(pId); 
                if (!p || !Array.isArray(p.todos)) return; 
                const t = p.todos.find(x => String(x.id) === String(todoId)); 
                if (t) { t[field] = val.trim(); await this.save(); showToast("已自动保存修改"); this.reRenderCurrentView(); } 
            } catch(e) { console.error(e); }
        },
        async toggleTodo(pId, todoId, isDone) { 
            try {
                const p = this.findProcess(pId); 
                if (!p || !Array.isArray(p.todos)) return; 
                const t = p.todos.find(x => String(x.id) === String(todoId)); 
                if (t) { t.done = isDone; await this.save(); document.getElementById('todoListContainer').innerHTML = this.generateTodoHtml(p); this.reRenderCurrentView(); } 
            } catch(e) { console.error(e); }
        },
        deleteTodo(pId, todoId) { 
            customConfirm("确定要删除这条遗留待办事项吗？此操作不可恢复。", async () => {
                try {
                    const p = this.findProcess(pId); if (!p || !Array.isArray(p.todos)) return; 
                    p.todos = p.todos.filter(x => String(x.id) !== String(todoId)); 
                    await this.save(); document.getElementById('todoListContainer').innerHTML = this.generateTodoHtml(p); this.reRenderCurrentView(); showToast("待办已删除");
                } catch(e) { console.error(e); }
            });
        },

        createSipocRow(data = {}) {
            const tr = document.createElement('tr'); tr.className = 'sipoc-row';
            tr.innerHTML = `
                <td><textarea name="s" placeholder="【角色】如: 仓管">${escapeHTML(data.s || '')}</textarea></td>
                <td><textarea name="i" placeholder="【名词】如: 待检物料">${escapeHTML(data.i || '')}</textarea></td>
                <td><textarea name="i_req" placeholder="满足什么条件">${escapeHTML(data.i_req || '')}</textarea></td>
                <td><textarea name="p" placeholder="【动宾】如: 检验物料">${escapeHTML(data.p || '')}</textarea></td>
                <td><textarea name="action" placeholder="具体怎么做">${escapeHTML(data.action || '')}</textarea></td>
                <td><textarea name="control" placeholder="【依据】如: SOP">${escapeHTML(data.control || '')}</textarea></td>
                <td><textarea name="role" placeholder="【岗位】">${escapeHTML(data.role || '')}</textarea></td>
                <td><textarea name="evidence" placeholder="【留痕】如: 检验单">${escapeHTML(data.evidence || '')}</textarea></td>
                <td><textarea name="o" placeholder="【名词】如: 合格品">${escapeHTML(data.o || '')}</textarea></td>
                <td><textarea name="o_req" placeholder="合格标准">${escapeHTML(data.o_req || '')}</textarea></td>
                <td><textarea name="c" placeholder="【下游角色】">${escapeHTML(data.c || '')}</textarea></td>
                <td><div class="cell-delete-btn" onclick="app.deleteSipocRow(this)">×</div></td>
            `;
            return tr;
        },
        addSipocRow() { document.getElementById('sipocTbody').appendChild(this.createSipocRow()); const w = document.querySelector('.sipoc-table-wrapper'); w.scrollTop = w.scrollHeight; },
        deleteSipocRow(btn) { btn.closest('tr').remove(); },
        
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
                    const newData = { l2: name, level: document.getElementById('inpLevel').value, status: document.getElementById('inpStatus').value, dateId: document.getElementById('inpDateId').value, dateSipoc: document.getElementById('inpDateSipoc').value, dateDoc: document.getElementById('inpDateDoc').value, dateFinal: document.getElementById('inpDateFinal').value, progress: parseInt(document.getElementById('inpProg').value) || 0 };
                    const moduleIdx = this.data.arch.findIndex(a => String(a.id) === String(data.moduleId)); 
                    if (moduleIdx === -1) return;
                    if (mode === 'addProcess') { newData.id = Date.now(); newData.sipoc = {}; newData.todos = []; if (!Array.isArray(this.data.arch[moduleIdx].subs)) this.data.arch[moduleIdx].subs = []; this.data.arch[moduleIdx].subs.push(newData); } 
                    else { const subIdx = this.data.arch[moduleIdx].subs.findIndex(s => String(s.id) === String(data.pId)); if (subIdx !== -1) this.data.arch[moduleIdx].subs[subIdx] = { ...this.data.arch[moduleIdx].subs[subIdx], ...newData }; }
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
                    await this.save(); this.renderPlanView();
                }
            } catch(e) {
                console.error("Submit Error:", e);
                showToast("保存时发生错误，请重试", "error");
            } finally {
                document.getElementById('appModal').close();
            }
        },
        
        async deleteDept(idx) { 
            const deptName = this.data.depts[idx];
            customConfirm(`确定要删除部门 [${escapeHTML(deptName)}] 吗？`, async () => {
                try {
                    this.data.depts.splice(idx, 1); this.data.arch = this.data.arch.filter(m => m.dept !== deptName);
                    await this.save(); if (this.currentDept === deptName) this.currentDept = this.data.depts[0] || null;
                    this.renderNav(); if(this.currentDept) this.selectDept(this.currentDept); 
                    else { document.getElementById('mainContent').innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">暂无部门</div>'; document.getElementById('viewTitle').innerText = '未选择部门'; }
                } catch(e) { console.error(e); }
            });
        },
        deleteModule(mid) { customConfirm("确定要删除此业务模块吗？", async () => { try { this.data.arch = this.data.arch.filter(a => String(a.id) !== String(mid)); await this.save(); this.renderDeptView(); } catch(e){} }); },
        deleteProcess(mid, pid) { customConfirm("确定要删除此流程文件吗？", async () => { try { const midx = this.data.arch.findIndex(a => String(a.id) === String(mid)); this.data.arch[midx].subs = this.data.arch[midx].subs.filter(s => String(s.id) !== String(pid)); await this.save(); this.renderDeptView(); } catch(e){} }); },
        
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
