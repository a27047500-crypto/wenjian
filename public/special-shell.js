(() => {
    const openMenus = () => document.querySelectorAll('details[name="board-shell-menu"][open]');

    const back = document.getElementById("boardBack");
    const content = document.getElementById("mainContent");
    const nav = document.getElementById("specialNav");
    const indicator = nav.querySelector(".board-tab-indicator");
    const folder = document.getElementById("pdfFolderModal");
    const standalone = window.self === window.top;
    const directory = document.getElementById("deptDirectory");
    const directoryTrigger = directory.querySelector("summary");
    const search = document.getElementById("boardFileSearch");
    const shortcutLabel = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K";
    document.querySelector(".board-standalone-bar").hidden = !standalone;

    const workspace = document.getElementById('boardWorkspace');
    const sidebar = document.getElementById('orgDirectoryPane');
    const tree = document.getElementById('departmentTree');
    const filterHost = tree.parentElement;
    const sidebarHost = document.getElementById('orgDirectoryTreeHost');
    const panorama = document.getElementById('orgPanorama');
    const returnToTree = document.getElementById('orgDirectoryReturn');
    const compactOrg = (window.PlatformViewport?.maxWidth(760) ?? window.matchMedia('(max-width: 760px)'));
    const shellHeader = document.querySelector('.view-header');
    const sharedTools = shellHeader.querySelector('.board-header-actions');
    const locationBar = document.querySelector('.board-location');
    const libraryHeading = document.querySelector('#fileBrowser .ev-library-title');
    const libraryHeader = libraryHeading.parentElement;
    const dockTargets = {
        overview: '.overview-records>header, .overview-record-inspector>header, .overview-distribution-pane>header',
        files: '#fileBrowser .ev-browser-toolbar, #evSourcePane .ev-record-header',
        plan: '.wp-record-heading, #wpPlanInspector .wp-detail-title',
        planDashboard: '.wp-db-page-head',
        orgchart: '.org-workbar, .org-inspector>header',
        dept: '.dept-workbar'
    };
    let dock = null;
    let floatingMenu = null;
    function closeFloatingMenu() {
        if (!floatingMenu) return;
        if (floatingMenu.matches(':popover-open')) floatingMenu.hidePopover();
        floatingMenu.removeAttribute('popover');
        floatingMenu = null;
    }
    // Fixed-position popovers use layout pixels; pointer rectangles use viewport pixels.
    function menuAnchor(trigger) {
        const scale = (window.PlatformDisplay?.layoutScale() || 1);
        const rect = trigger.getBoundingClientRect();
        return {right:rect.right/scale,top:rect.top/scale,bottom:rect.bottom/scale,width:innerWidth/scale,height:innerHeight/scale};
    }
    function positionFloatingMenu() {
        if (!floatingMenu?.isConnected) return;
        const anchor = menuAnchor(floatingMenu.parentElement.querySelector(':scope>summary'));
        const edge = 6;
        const above = anchor.top - 2*edge;
        const below = anchor.height - anchor.bottom - 2*edge;
        const upward = above > below && below < Math.min(floatingMenu.scrollHeight,280);
        floatingMenu.style.setProperty('--menu-available-height',Math.max(1,upward ? above : below)+'px');
        const left = Math.max(edge,Math.min(anchor.right-floatingMenu.offsetWidth,anchor.width-floatingMenu.offsetWidth-edge));
        const top = upward ? anchor.top-edge-floatingMenu.offsetHeight : anchor.bottom+edge;
        floatingMenu.style.setProperty('--menu-left',left+'px');
        floatingMenu.style.setProperty('--menu-top',Math.max(edge,top)+'px');
    }
    sharedTools.addEventListener('toggle',event=>{
        const details = event.target;
        if (!dock || !details.matches('details')) return;
        const panel = details.querySelector(':scope>.board-menu-popup, :scope>form');
        if (!panel?.showPopover) return;
        if (!details.open) {
            if (floatingMenu === panel) closeFloatingMenu();
            return;
        }
        closeFloatingMenu();
        floatingMenu = panel;
        panel.setAttribute('popover','manual');
        panel.showPopover();
        positionFloatingMenu();
    },true);
    window.addEventListener('scroll',positionFloatingMenu,true);
    window.addEventListener('resize',positionFloatingMenu);
    function restorePageTools() {
        if (floatingMenu) {floatingMenu.parentElement.open = false; closeFloatingMenu();}
        dock?.classList.remove('board-tools-dock');
        dock = null;
        if (sharedTools.parentElement !== shellHeader) shellHeader.append(sharedTools);
        if (libraryHeading.parentElement !== libraryHeader) libraryHeader.prepend(libraryHeading);
        if (back.parentElement !== locationBar) locationBar.prepend(returnToTree,back);
    }
    function syncPageTools() {
        if (!document.body.hasAttribute('data-host-board-nav')) {
            if (dock) restorePageTools();
            return;
        }
        const view = document.body.dataset.boardView;
        const treeOnly = compactOrg.matches && !sidebar.hidden && workspace.dataset.orgPane === 'directory';
        const selector = dockTargets[view];
        const target = treeOnly ? sidebar.querySelector('.org-directory-heading') :
            selector && [...content.querySelectorAll(selector)].find(el=>el.getClientRects().length && !el.closest('[hidden]'));
        if (!target) {
            if (dock || !sharedTools.isConnected) restorePageTools();
            return;
        }
        if (dock !== target) {
            dock?.classList.remove('board-tools-dock');
            target.classList.add('board-tools-dock');
            dock = target;
        }
        const headingHost = target.matches('.ev-browser-toolbar') ? target : libraryHeader;
        if (libraryHeading.parentElement !== headingHost) headingHost.prepend(libraryHeading);
        if (sharedTools.parentElement !== target) target.append(sharedTools);
        if (back.parentElement !== sharedTools) sharedTools.prepend(returnToTree,back);
    }
    // Each page owns its controls. Move only the shared controls when its current header changes.
    const toolsObserver = new MutationObserver(syncPageTools);
    toolsObserver.observe(content,{childList:true,subtree:true,attributes:true,attributeFilter:['data-pane','data-analysis','hidden']});
    toolsObserver.observe(workspace,{attributes:true,attributeFilter:['data-org-pane']});
    toolsObserver.observe(document.body,{attributes:true,attributeFilter:['data-host-board-nav','data-board-view']});
    window.addEventListener('resize',syncPageTools);
    function showOrgDirectory() {
        workspace.dataset.orgPane = 'directory';
        if (compactOrg.matches && !sidebar.hidden) {
            const active = sidebar.querySelector('#deptNav [aria-current]') || sidebar.querySelector('#deptDirectorySearch');
            active?.focus({preventScroll:true});
        }
    }
    function showOrgContent() {
        const focusInTree = sidebar.contains(document.activeElement);
        workspace.dataset.orgPane = 'content';
        if (compactOrg.matches && focusInTree) returnToTree.focus({preventScroll:true});
    }
    returnToTree.addEventListener('click',showOrgDirectory);
    sidebar.addEventListener('click', event => {
        if (event.target.closest('#deptNav [data-dept], #deptNav [data-org-dept]')) showOrgContent();
    },true);
    panorama.addEventListener('click', () => {
        showOrgContent();
        window.app.showOrgChartView();
    });
    directory.addEventListener("toggle", () => {
        if (directory.open && directoryTrigger.matches(":focus-visible")) {
            document.getElementById("deptDirectorySearch")?.focus({preventScroll:true});
        }
    });
    tree.addEventListener("keydown", event => {
        if (event.key === "ArrowDown" && event.target.id === "deptDirectorySearch") {
            event.preventDefault();
            tree.querySelector("#deptNav button")?.focus();
        }
    });

    function focusFileSearch() {
        const browser = document.querySelector("#fileBrowser");
        if (window.app?.isCompactFileBrowser() && browser?.querySelector(".ev-workspace[data-pane=detail]")) window.app.returnToDccList();
        browser?.querySelector(".ev-search")?.focus({preventScroll:true});
    }

    async function openFileSearch() {
        const app = window.app;
        if (!app || document.body.classList.contains("special-board-booting")) return;
        const admin = app.isSpecialAdmin();
        const dept = admin ? null : app.currentDept;
        if (!admin && (!dept || app.currentViewType !== "dept")) return;
        await app.openPdfFolder(dept, "");
        focusFileSearch();
    }
    search.addEventListener("click", openFileSearch);
    document.addEventListener("keydown", event => {
        if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "k" || event.isComposing) return;
        if (folder.open || (window.app?.currentViewType === "files" && !document.querySelector("dialog[open]"))) {
            event.preventDefault();
            focusFileSearch();
        } else if (!document.querySelector("dialog[open]") && search.offsetWidth) {
            event.preventDefault();
            openFileSearch();
        }
    });
    nav.addEventListener("keydown", event => {
        const items = Array.from(nav.querySelectorAll("button")).filter(item => item.offsetWidth > 0);
        const index = items.indexOf(event.target);
        if (index < 0) return;
        const offsets = {ArrowLeft:-1, ArrowRight:1};
        if (!(event.key in offsets) && !["Home","End"].includes(event.key)) return;
        event.preventDefault();
        items[event.key === "Home" ? 0 : event.key === "End" ? items.length-1 : (index + offsets[event.key] + items.length) % items.length].focus();
    });
    let activeTools = null;
    function positionTools() {
        if (!activeTools) return;
        const {trigger, menu} = activeTools;
        if (!trigger.isConnected || !menu.matches(':popover-open')) return;
        const edge = 8;
        const anchor = menuAnchor(trigger);
        const left = Math.min(anchor.width-menu.offsetWidth-edge, Math.max(edge,anchor.right-menu.offsetWidth));
        const below = anchor.bottom + 5;
        const top = below+menu.offsetHeight <= anchor.height-edge ? below : Math.max(edge,anchor.top-menu.offsetHeight-5);
        menu.style.left = Math.max(edge,left)+'px';
        menu.style.top = top+'px';
    }
    document.addEventListener('beforetoggle', event => {
        const menu = event.target;
        if (!menu.classList?.contains('board-context-pop')) return;
        const trigger = menu.previousElementSibling;
        const opening = event.newState === 'open';
        trigger.setAttribute('aria-expanded',String(opening));
        if (opening) {
            activeTools = {trigger,menu};
            requestAnimationFrame(() => {
                if (activeTools?.menu === menu) positionTools();
            });
        } else if (activeTools?.menu === menu) {
            activeTools = null;
        }
    }, true);
    document.addEventListener('toggle', event => {
        if (activeTools?.menu !== event.target || event.newState !== 'open') return;
        positionTools();
        const first = event.target.querySelector('button:not(:disabled)');
        if (document.activeElement === activeTools.trigger) first?.focus({preventScroll:true});
    }, true);
    document.addEventListener('click', event => {
        if (activeTools && event.target.closest('.board-context-pop button:not([data-keep-open])')) {
            const {menu,trigger} = activeTools;
            menu.hidePopover();
            trigger.focus({preventScroll:true});
        }
    }, true);
    document.addEventListener('keydown', event => {
        if (!activeTools) return;
        const {trigger,menu} = activeTools;
        if (event.key === 'Escape') {
            event.preventDefault();
            menu.hidePopover();
            trigger.focus({preventScroll:true});
        } else if (['ArrowDown','ArrowUp','Home','End'].includes(event.key) && (menu.contains(event.target) || trigger === event.target)) {
            event.preventDefault();
            const items = [...menu.querySelectorAll('button:not(:disabled)')];
            const index = items.indexOf(document.activeElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length-1 : (index+(event.key === 'ArrowDown' ? 1 : -1)+items.length)%items.length;
            items[next]?.focus();
        }
    });
    window.addEventListener('resize',positionTools);
    document.addEventListener('scroll',positionTools,true);
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let layoutFrame;
    let pageAnimation;
    function positionIndicator() {
        layoutFrame = 0;
        const selected = nav.querySelector(".active");
        for (const button of nav.querySelectorAll("button")) {
            if (button === selected) button.setAttribute("aria-current","page");
            else button.removeAttribute("aria-current");
        }
        indicator.hidden = !selected || !selected.offsetWidth;
        if (!indicator.hidden) {
            for (const [key,value] of Object.entries({x:selected.offsetLeft,y:selected.offsetTop,width:selected.offsetWidth,height:selected.offsetHeight})) {
                indicator.style.setProperty("--pill-" + key, value + "px");
            }
            requestAnimationFrame(() => nav.dataset.ready = "");
        }
    }
    function queueIndicator() {
        if (!layoutFrame) layoutFrame = requestAnimationFrame(positionIndicator);
    }
    const navObserver = new MutationObserver(queueIndicator);
    navObserver.observe(nav,{subtree:true,attributes:true,attributeFilter:["class"]});
    navObserver.observe(document.body,{attributes:true,attributeFilter:["class"]});
    new ResizeObserver(queueIndicator).observe(nav);
    reducedMotion.addEventListener("change", () => { if (reducedMotion.matches) pageAnimation?.cancel(); });
    const labels = {files:"全局文件库", overview:"总览报告", plan:"月度执行计划", planDashboard:"计划看板", orgchart:"组织架构全景"};
    const trail = [];
    let current;
    let origin;
    const tabButtons = new Map([
        ['overview','btnOverview'], ['files','btnGlobalFiles'], ['plan','btnPlan'],
        ['planDashboard','btnPlanDashboard'], ['orgchart','btnOrgChart']
    ].map(([view,id]) => [view, document.getElementById(id)]));
    let hosted = false;
    function permittedTabs() {
        if (!window.__specialSessionUser) return [];
        return [...tabButtons.keys()].filter(view => getComputedStyle(tabButtons.get(view)).display !== 'none');
    }
    function openRequested(view, dept) {
        if (view === 'dept') {
            const user = window.__specialSessionUser;
            const ownDept = window.boardOrgNames.displayName(user?.department);
            if (!user || !window.app.data.depts.includes(dept) ||
                    !(user.role === 'admin' || user.specialBoardViewAll || ownDept === dept)) return false;
            window.app.selectDept(dept);
        } else {
            if (!permittedTabs().includes(view)) return false;
            tabButtons.get(view).click();
        }
        return true;
    }
    function publishTabs() {
        if (standalone || !current || !window.__specialSessionUser || document.body.classList.contains('special-board-booting')) return;
        window.parent.postMessage({
            type:'special-board:nav-state', view:current.view, dept:current.view === 'dept' ? current.scope : '',
            allowed:permittedTabs(), blocked:Boolean(document.querySelector('dialog[open]'))
        }, location.origin);
    }
    if (!standalone) {
        window.addEventListener('message', event => {
            if (event.origin !== location.origin || event.source !== window.parent) return;
            const packet = event.data;
            if (packet?.type === 'special-board:host-ready') {
                hosted = true;
                document.body.setAttribute('data-host-board-nav','');
                publishTabs();
            } else if (packet?.type === 'special-board:host-release') {
                hosted = false;
                document.body.removeAttribute('data-host-board-nav');
            } else if (hosted && packet?.type === 'special-board:reset-file-views') {
                window.FileViews.reset(undefined, true);
            } else if (hosted && packet?.type === 'special-board:navigate' && current &&
                    !document.body.classList.contains('special-board-booting')) {
                if (document.querySelector('dialog[open]') || !openRequested(packet.view, packet.dept)) publishTabs();
            }
        });
        new MutationObserver(publishTabs).observe(document.body,{attributes:true,attributeFilter:['class']});
        const dialogs = new MutationObserver(changes => {
            if (hosted && changes.some(change => change.target instanceof HTMLDialogElement)) publishTabs();
        });
        dialogs.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
    }
    function showBack() {
        const last = trail.at(-1);
        back.hidden = !last;
        back.textContent = last ? "‹ 返回" + (labels[last.view] || last.scope) : "";
    }
    document.addEventListener("click", event => {
        origin = null;
        if (event.target.closest("#specialNav button:not([aria-haspopup])")) {
            trail.length = 0;
            showBack();
        } else if (current && event.target.closest("#mainContent, dialog, #viewTitle")) {
            const trigger = event.target.closest("button, a, [role=button], [onclick]");
            const source = {
                ...current, structure:window.app?.captureStructureState?.(), top:content.scrollTop,
                action:trigger?.getAttribute("onclick"), text:trigger?.textContent.trim()
            };
            if (current.view === 'files') {
                source.fileSearch = content.querySelector('.ev-search')?.value || '';
                source.fileDepartment = window.app._libraryDepartment;
                source.fileDepartments = Array.from(window.app._libraryDepartments || []);
            }
            origin = source;
            setTimeout(() => { if (origin === source) origin = null; }, 0);
        }
    }, true);
    window.boardLocation = {
        restorePageTools,
        openRequested,
        showOrgDirectory,
        enter(view, scope) {
            if (dock && current?.view !== view) restorePageTools();
            document.getElementById("btnGlobalFiles").classList.toggle("active",view === "files");
            if (current?.view === "orgchart" && view !== "orgchart") {
                window.app?._orgMap?.dispose();
                if (window.app) window.app._orgMap = null;
            }
            if (origin && (origin.view !== view || origin.scope !== scope)) {
                trail.push(origin);
                showBack();
            }
            if (current && (current.view !== view || current.scope !== scope)) content.scrollTop = 0;
            if (current && (current.view !== view || current.scope !== scope) && !reducedMotion.matches) {
                pageAnimation?.cancel();
                pageAnimation = content.animate([{opacity:.72,transform:"translateY(4px)"},{opacity:1,transform:"none"}],
                    {duration:170,easing:"cubic-bezier(.22,.74,.22,1)"});
            }
            origin = null;
            const changedView = !current || current.view !== view || current.scope !== scope;
            if (changedView) window.FileViews.reset();
            const switchingFromOrg = current?.view === 'orgchart' || current?.view === 'dept';
            current = {view, scope};
            document.body.dataset.boardView = view;
            publishTabs();
            const inOrganization = view === 'orgchart' || view === 'dept';
            sidebar.hidden = !inOrganization;
            panorama.hidden = !window.app?.isSpecialAdmin();
            if (view === 'orgchart') panorama.setAttribute('aria-current','page');
            else panorama.removeAttribute('aria-current');
            const treeHost = inOrganization ? sidebarHost : filterHost;
            if (tree.parentElement !== treeHost) {
                directory.open = false;
                treeHost.append(tree);
                const field = tree.querySelector('#deptDirectorySearch');
                if (field) field.value = '';
                window.app?.renderNav();
            }
            if (inOrganization && changedView) {
                if (view === 'dept') showOrgContent();
                else if (!switchingFromOrg) workspace.dataset.orgPane = 'directory';
            }
            window.app?.updateDirectorySelection?.(view, scope);
            const label = window.app?.isSpecialAdmin() ? "搜索全部文件" : "搜索部门文件";
            search.setAttribute("aria-label", label);
            search.title = label + " (" + shortcutLabel + ")";
        }
    };
    back.addEventListener("click", async () => {
        const last = trail.pop();
        if (!last) return;
        const app = window.app;
        const restore = {
            files: () => app.openPdfFolder(null,last.fileSearch), overview: () => app.showOverview(), plan: () => app.showPlanView(),
            planDashboard: () => app.showPlanDashboardView(), orgchart: () => app.showOrgChartView(last.structure),
            dept: () => app.selectDept(last.scope,last.structure)
        };
        const loaded = restore[last.view]();
        const destination = current;
        showBack();
        await loaded;
        if (current !== destination) return;
        if (last.view === 'files' && last.fileDepartment) app.setLibraryDepartment(last.fileDepartment,last.fileDepartments);
        requestAnimationFrame(() => {
            if (current !== destination) return;
            content.scrollTop = last.top;
            const targets = content.querySelectorAll("button, a, [role=button], [onclick]");
            const target = Array.from(targets).find(el => el.getAttribute("onclick") === last.action && el.textContent.trim() === last.text);
            if (target) target.focus({preventScroll:true});
            else document.getElementById("viewTitle").focus({preventScroll:true});
        });
    });
    document.addEventListener("click", (event) => {
        const path = event.composedPath();
        for (const menu of openMenus()) {
            if (!path.includes(menu)) menu.open = false;
        }
        const choice = path.find(node => node instanceof HTMLButtonElement);
        if (path.includes(directory) && choice?.matches("[data-dept], [data-org-name], [data-all-depts]")) {
            directory.open = false;
            directoryTrigger.focus({preventScroll:true});
        } else if (choice && path.includes(document.getElementById("boardManageMenu"))) {
            document.getElementById("boardManageMenu").open = false;
        }
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            const open = openMenus()[0];
            if (open) {
                event.preventDefault();
                open.open = false;
                open.querySelector("summary").focus();
            } else if (!event.defaultPrevented && !document.querySelector("dialog[open]") && window.app?.currentViewType === "files"
                && window.app.isCompactFileBrowser() && content.querySelector(".ev-workspace[data-pane=detail]")) {
                event.preventDefault();
                window.app.returnToDccList();
            }
        }
    });
})();
