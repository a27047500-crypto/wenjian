import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const apps = JSON.parse(await readFile(new URL('../config/apps.json', import.meta.url), 'utf8'));
const state = JSON.parse(await readFile(new URL('../config/local-state.json', import.meta.url), 'utf8'));
const integratedExample = await readFile(new URL('../config/integrated.env.example', import.meta.url), 'utf8');
const frontendScript = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const frontendDocument = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const embeddedFontStylesheet = await readFile(new URL('../public/embedded-font.css', import.meta.url), 'utf8');
const portalHomeStylesheet = await readFile(new URL('../public/portal-home.css', import.meta.url), 'utf8');
const taskAvatarAssets = await readdir(new URL('../public/assets/task-avatars/', import.meta.url));

test('application registry uses unique keys and safe root-relative links', () => {
  assert.equal(new Set(apps.map((app) => app.key)).size, apps.length);
  apps.forEach((app) => {
    assert.match(app.homeUrl, /^(\/|#\/)/u);
    if (app.accountUrl) assert.match(app.accountUrl, /^\//u);
    if (app.localHomeUrl) {
      const local = new URL(app.localHomeUrl);
      assert.equal(local.protocol, 'http:');
      assert.ok(['127.0.0.1', 'localhost'].includes(local.hostname));
    }
    if (app.localAccountUrl) {
      const local = new URL(app.localAccountUrl);
      assert.equal(local.protocol, 'http:');
      assert.ok(['127.0.0.1', 'localhost'].includes(local.hostname));
    }
    assert.ok(!/password|token|secret/iu.test(JSON.stringify(app)));
  });
});

test('YSP registry exposes the synchronized production system entry', () => {
  const ysp = apps.find((app) => app.key === 'ysp');
  assert.equal(ysp?.name, '体系管理');
  assert.equal(ysp?.homeUrl, '/ysp/?v=20260907-ysp-cache-v1#/dashboard');
  assert.equal(ysp?.localHomeUrl, 'http://127.0.0.1:3222/ysp/#/dashboard');
  assert.equal(ysp?.summary, '体系资料、审核项目、问题整改与费用管理');
  assert.match(frontendDocument, /data-app="ysp"[\s\S]*?<span class="shortcut-name">体系管理<\/span>/u);
  assert.doesNotMatch(frontendDocument, /迎审管理/u);
});

test('only systems with verified audited account pages expose account management links', () => {
  const accountSystems = apps.filter((app) => app.accountUrl).map((app) => app.key).sort();
  assert.deepEqual(accountSystems, ['cal', 'ccc', 'legal', 'qms', 'qsa']);
});

test('local state contains no credential-shaped fields', () => {
  const serialized = JSON.stringify(state);
  assert.ok(!/password|passwd|apiKey|secret|token/iu.test(serialized));
});

test('all task and health sources exist in the registry', () => {
  const keys = new Set(apps.map((app) => app.key));
  state.tasks.forEach((item) => assert.ok(keys.has(item.appKey)));
  state.health.forEach((item) => assert.ok(keys.has(item.appKey)));
});

test('integrated configuration example contains routes but no credential values', () => {
  assert.match(integratedExample, /PORTAL_DCC_SUMMARY_URL=\/sop\/api\/portal\/summary/u);
  assert.match(integratedExample, /PORTAL_QSA_SUMMARY_URL=\/qsa\/api\/portal\/summary/u);
  assert.match(integratedExample, /PORTAL_YSP_SUMMARY_URL=\/ysp\/api\/portal\/summary/u);
  assert.match(integratedExample, /PORTAL_CCC_SUMMARY_URL=\/ccc-api\/portal-summary/u);
  assert.match(integratedExample, /PORTAL_QMS_SUMMARY_URL=\/qms\/api\/v1\/portal\/summary/u);
  assert.match(integratedExample, /PORTAL_LEGAL_SUMMARY_URL=\/legal\/api\/portal-summary/u);
  assert.match(integratedExample, /CAL：生产源系统提供 API-Key 保护的 Portal 专用只读接口/u);
  assert.match(integratedExample, /PORTAL_CAL_SUMMARY_URL=\/cal\/api\/portal\/summary/u);
  assert.match(integratedExample, /PORTAL_CAL_TASKS_URL=\/cal\/api\/portal\/tasks/u);
  assert.match(integratedExample, /PORTAL_CAL_NOTIFICATIONS_URL=\/cal\/api\/portal\/notifications/u);
  assert.doesNotMatch(integratedExample, /(?:PASSWORD|TOKEN|_KEY)=[^\s#]+/u);
});

test('application navigation opens in the embedded Portal workspace', () => {
  assert.match(frontendScript, /showEmbeddedWorkspace\(url, label, appKey, navigationSequence\)/u);
  assert.match(frontendScript, /workspace\.frame\.src = target\.href/u);
  assert.match(frontendScript, /\.content'\)\.classList\.add\('is-embedded'\)/u);
  assert.doesNotMatch(frontendScript, /window\.location\.assign\(/u);
  assert.doesNotMatch(frontendScript, /window\.open\(/u);
  assert.match(frontendScript, /document\.createElement\('iframe'\)/u);
  assert.match(frontendScript, /frame\.className = 'embedded-frame'/u);
  assert.match(frontendDocument, /id="embedded-workspace"/u);
  assert.match(frontendDocument, /id="embedded-header-nav"/u);
  assert.doesNotMatch(frontendDocument, /class="embedded-toolbar"/u);
});

test('YSP hash routes are handled by YSP without legacy Portal DOM injection', () => {
  assert.doesNotMatch(frontendScript, /portalView|portalItem|applyEmbeddedTaskHandoff/u);
});

test('workspace tabs keep home fixed, preserve system frames, and expose logo-controlled overlay navigation', () => {
  assert.match(frontendDocument, /id="workspace-tabs"[^>]*aria-label="已打开的工作区"/u);
  assert.match(frontendDocument, /<header class="brandbar">[\s\S]*?<nav class="workspace-tabs" id="workspace-tabs"[\s\S]*?<\/header>/u);
  assert.doesNotMatch(frontendDocument, /<main class="content">\s*<nav class="workspace-tabs"/u);
  assert.match(frontendDocument, /\.workspace-tab \{[\s\S]*?border: 0;[\s\S]*?background: transparent;/u);
  assert.match(frontendDocument, /\.workspace-tab \{[\s\S]*?align-items: flex-end;[\s\S]*?padding-bottom: 1px;/u);
  assert.match(frontendDocument, /\.workspace-tab-main \{[\s\S]*?height: 22px;/u);
  assert.match(frontendDocument, /\.workspace-tab-main \{[\s\S]*?font-size: 10px;/u);
  assert.match(frontendDocument, /\.workspace-tab\.is-active \{[\s\S]*?color: #fff;[\s\S]*?background: transparent;[\s\S]*?box-shadow: none;/u);
  assert.match(frontendDocument, /\.workspace-tab-main \.icon \{[\s\S]*?width: 13px;[\s\S]*?height: 13px;/u);
  assert.match(frontendDocument, /\.workspace-tab-close:hover \{[\s\S]*?background: transparent;/u);
  assert.doesNotMatch(frontendDocument, /id="embedded-back"/u);
  assert.match(frontendDocument, /\.embedded-frame:not\(\.is-active\) \{ display: none; \}/u);
  assert.match(frontendScript, /activeWorkspaceKey: 'home'/u);
  assert.match(frontendScript, /function renderWorkspaceTabs\(\)[\s\S]*?data-workspace-activate="home"[\s\S]*?data-workspace-close=/u);
  assert.doesNotMatch(frontendDocument, /class="announcement"/u);
  assert.doesNotMatch(frontendScript, /has-workspaces/u);
  assert.match(frontendScript, /function closeWorkspace\(key\)[\s\S]*?workspace\.frame\.remove\(\);[\s\S]*?activateWorkspace\(nextKey\);/u);
  assert.match(frontendScript, /function activateWorkspace\(key\)[\s\S]*?setSidebarCollapsed\(true\);/u);
  assert.match(frontendScript, /function setPortalNavigationOpen\(open\)[\s\S]*?portal-nav-open[\s\S]*?sidebar\.inert/u);
  assert.match(frontendScript, /navTrigger\.setAttribute\('aria-controls', 'portal-sidebar'\)/u);
  assert.match(frontendDocument, /id="portal-nav-backdrop"[^>]*hidden/u);
  assert.match(frontendDocument, /id="portal-sidebar"[^>]*aria-hidden="false"/u);
  assert.match(frontendDocument, /--portal-nav-expanded-width: 172px;/u);
  assert.match(frontendDocument, /\.portal\.app-embedded \{[\s\S]*?--portal-floating-nav-width: var\(--portal-nav-expanded-width\)/u);
  assert.match(frontendDocument, /\.portal\.app-embedded\.sidebar-collapsed \{[\s\S]*?--portal-floating-nav-width: var\(--portal-logo-width\)/u);
  assert.match(frontendDocument, /--portal-floating-nav-gap: 10px;/u);
  assert.match(frontendDocument, /\.portal\.app-embedded \.workarea,[\s\S]*?grid-template-columns: 0 0 minmax\(0, 1fr\)/u);
  assert.match(frontendDocument, /\.portal\.app-embedded\.portal-nav-open \.workarea,[\s\S]*?grid-template-columns: var\(--portal-floating-nav-width\) var\(--portal-floating-nav-gap\) minmax\(0, 1fr\)/u);
  assert.match(frontendDocument, /\.portal\.app-embedded \.content \{[\s\S]*?grid-column: 3/u);
  assert.match(frontendDocument, /\.portal\.app-embedded \.sidebar-toggle \{[\s\S]*?display: flex/u);
  assert.match(frontendDocument, /\.portal\.app-embedded \.sidebar \{[\s\S]*?position: fixed;[\s\S]*?top: calc\(var\(--portal-header-height\) \+ var\(--portal-floating-nav-gap\)\);[\s\S]*?bottom: var\(--portal-floating-nav-gap\);[\s\S]*?margin: 0;[\s\S]*?translateY/u);
  assert.match(frontendDocument, /\.portal\.app-embedded \.sidebar \{[\s\S]*?transition: width \.22s ease/u);
  assert.match(frontendDocument, /\.portal\.app-embedded\.portal-nav-open \.sidebar \{[\s\S]*?visibility: visible/u);
  assert.match(frontendDocument, /\.portal-nav-backdrop \{[\s\S]*?display: none/u);
  assert.doesNotMatch(frontendScript, /function setPortalNavigationOpen\(open\)[\s\S]*?if \(next\) setSidebarCollapsed\(true\)/u);
  assert.match(frontendScript, /const toggleLabel = embedded[\s\S]*?展开目录宽度[\s\S]*?收起目录宽度/u);
  assert.match(frontendScript, /const triggerLabel = embedded[\s\S]*?隐藏 Portal 目录[\s\S]*?显示 Portal 目录/u);
  assert.match(frontendScript, /setSidebarCollapsed\(collapsed, \{ persist: !portalRoot\.classList\.contains\('app-embedded'\) \}\)/u);
  assert.match(frontendScript, /function showPortalHome\(\)[\s\S]*?setSidebarCollapsed\(portalState\.sidebarPreference\);/u);
  assert.match(frontendScript, /portalState\.workspaces\.set\(workspaceKey, workspace\);[\s\S]*?portalState\.workspaceOrder\.push\(workspaceKey\);/u);
});

test('Portal home and embedded workspaces share one stable logo size', () => {
  assert.match(frontendDocument, /\.portal\.sidebar-collapsed \.side-badge \{\s*display: none;/u);
  assert.match(frontendDocument, /--portal-logo-width: 56px;/u);
  assert.match(frontendDocument, /--portal-logo-mark-size: 32px;/u);
  assert.match(frontendDocument, /\.brand-logo \{[\s\S]*?width: var\(--portal-logo-width\);[\s\S]*?height: var\(--portal-header-height\);/u);
  assert.match(frontendDocument, /\.brand-logo img \{[\s\S]*?width: var\(--portal-logo-mark-size\);[\s\S]*?object-fit: cover;/u);
  assert.match(frontendDocument, /\.portal \.brand-logo::after \{/u);
});

test('Portal home and DCC directories share one row rhythm and edge gap', () => {
  assert.match(frontendDocument, /\.sidebar \{[\s\S]*?margin: 10px 0;/u);
  assert.match(frontendDocument, /\.sidebar-toggle-row \{[\s\S]*?height: 40px;/u);
  assert.match(frontendDocument, /\.sidebar-toggle \{[\s\S]*?height: 40px;/u);
  assert.match(frontendDocument, /\.side-section \{[\s\S]*?height: 34px;/u);
  assert.match(frontendDocument, /\.side-item \{[\s\S]*?height: 46px;/u);
});

test('personal office menu is collapsible, persistent, and keeps its child layout intact', () => {
  assert.match(frontendDocument, /id="personal-office-toggle"[^>]*aria-expanded="true"/u);
  assert.match(frontendDocument, /\.sidebar\.personal-office-collapsed \.side-menu \{ display: none; \}/u);
  assert.match(frontendScript, /storedPersonalOfficeState = !personalOfficeToggle\.hidden && window\.localStorage\.getItem\('portal-personal-office-collapsed'\) === '1';/u);
  assert.match(frontendScript, /localStorage\.setItem\('portal-personal-office-collapsed', collapsed \? '1' : '0'\)/u);
});

test('workbench navigation restores the open task tab and account management lives in the admin-only sidebar', () => {
  assert.match(frontendScript, /portalState\.sideView = 'dashboard';\s*showActiveSideView\('dashboard'\);\s*setTaskView\('open'\);/u);
  assert.match(frontendScript, /item\.classList\.toggle\('active', item\.dataset\.taskView === view\)/u);
  assert.match(frontendDocument, /id="side-account-admin"[^>]*title="账号管理" hidden/u);
  assert.doesNotMatch(frontendDocument, /id="user-account-admin"/u);
  assert.match(frontendScript, /\$\('#side-account-admin'\)\.hidden = !\(portalState\.me\.roles \|\| \[\]\)\.includes\('portal_admin'\)/u);
});

test('logout is a direct header action without a user popover', () => {
  assert.match(frontendDocument, /<button class="header-logout" id="user-logout" type="button">退出<\/button>/u);
  assert.doesNotMatch(frontendDocument, /id="user-button"|id="user-popover"|user-popover-body/u);
  assert.match(frontendDocument, /\.header-logout \{[\s\S]*?height: 27px;[\s\S]*?margin: 0 14px 0 7px;[\s\S]*?font-size: 9px;/u);
});

test('header and sidebar notifications share unread count and open the message board', () => {
  assert.match(frontendDocument, /data-side-view="notifications"[\s\S]*?id="side-notification-badge" hidden>0<\/span>/u);
  assert.match(frontendScript, /\[\$\('#notification-badge'\), \$\('#side-notification-badge'\)\]\.forEach/u);
  assert.match(frontendScript, /function setNotificationOpen\(open\)[\s\S]*?showActiveSideView\(open \? 'notifications' : /u);
  assert.match(frontendScript, /if \(view === 'notifications'\) \{\s*event\.stopPropagation\(\);\s*showMessageBoard\(\);/u);
  assert.match(frontendScript, /if \(!\$\('\.content'\)\?\.classList\.contains\('is-embedded'\)\) \{\s*showMessageBoard\(\);\s*return;\s*\}\s*setNotificationOpen\(\$\('#notification-popover'\)\.hidden\);/u);
});

test('dashboard focus cards and task tabs share one task view and count', () => {
  assert.match(frontendScript, /function setTaskView\(view, \{ syncSidebar = false \} = \{\}\)[\s\S]*?if \(syncSidebar\) \{\s*portalState\.sideView = 'dashboard';\s*showActiveSideView\('dashboard'\);/u);
  assert.match(frontendScript, /taskFilter = button\.dataset\.focus \|\| null;\s*if \(portalState\.taskView !== 'open'\) setTaskView\('open'\);/u);
  assert.match(frontendScript, /setTaskView\(tab\.dataset\.taskView, \{ syncSidebar: true \}\)/u);
  assert.match(frontendScript, /taskBadge\.textContent = String\(portalState\.tasks\.length\)/u);
});

test('PingFang is the global UI font for content and native controls', () => {
  assert.match(frontendDocument, /--font-ui: "PingFang SC", "PingFang TC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;/u);
  assert.doesNotMatch(frontendDocument, /font-family: "Portal UI"/u);
  assert.match(frontendDocument, /button, input, select, textarea, dialog \{[\s\S]*?font-family: var\(--font-ui\);/u);
  assert.match(embeddedFontStylesheet, /font-family: "PingFang SC", "PingFang TC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif !important/u);
  assert.match(frontendScript, /stylesheet\.dataset\.portalFont = 'pingfang'/u);
});

test('Portal home scales from one reference layout while embedded workspaces keep their native size', () => {
  assert.match(frontendDocument, /--portal-scale: 1;/u);
  assert.match(frontendDocument, /transform: scale\(var\(--portal-scale\)\);/u);
  assert.match(frontendDocument, /--portal-header-height: 48px;/u);
  assert.match(frontendDocument, /\.brandbar \{[\s\S]*?height: var\(--portal-header-height\);/u);
  assert.match(frontendDocument, /\.workarea \{[\s\S]*?height: calc\(100% - var\(--portal-header-height\)\);/u);
  assert.match(frontendDocument, /\.portal\.workspace-switching \.workarea \{[\s\S]*?transition: none;/u);
  assert.match(frontendDocument, /\.portal\.app-embedded\.workspace-switching \.workarea \{[\s\S]*?transition: none;/u);
  assert.match(frontendDocument, /min-width: 0;/u);
  assert.doesNotMatch(frontendDocument, /min-height: 720px;/u);
  assert.match(frontendScript, /function syncPortalScale\(\)/u);
  assert.match(frontendScript, /const PORTAL_REFERENCE = \{ width: 1536, height: 864, minScale: 0\.85, maxScale: 2, responsiveBelow: 1000 \};/u);
  assert.match(frontendScript, /portal\.style\.setProperty\('--portal-scale', String\(scale\)\)/u);
  assert.match(frontendScript, /portal\.style\.setProperty\('--portal-layout-width', `\$\{viewportWidth \/ scale\}px`\)/u);
  assert.match(portalHomeStylesheet, /\.embedded-frame \{[^}]*transform: scale\(calc\(1 \/ var\(--portal-scale, 1\)\)\)/u);
  assert.match(frontendScript, /function stabilizePortalWorkspaceLayout\(portal\)[\s\S]*?classList\.add\('workspace-switching'\)[\s\S]*?requestAnimationFrame/u);
  assert.match(frontendScript, /function showPortalHome\(\)[\s\S]*?stabilizePortalWorkspaceLayout\(portalRoot\)[\s\S]*?classList\.remove\('app-embedded'\)/u);
  assert.match(frontendScript, /function activateWorkspace\(key\)[\s\S]*?stabilizePortalWorkspaceLayout\(portalRoot\)[\s\S]*?classList\.add\('app-embedded'\)/u);
  assert.doesNotMatch(frontendScript, /dashboardScale/u);
  assert.doesNotMatch(frontendScript, /PORTAL_BASE_(?:WIDTH|HEIGHT)/u);
  assert.match(frontendScript, /function showPortalHome\(\) \{[\s\S]*?classList\.remove\('app-embedded'\);[\s\S]*?syncPortalScale\(\);/u);
  assert.match(frontendScript, /function activateWorkspace\(key\) \{[\s\S]*?classList\.add\('app-embedded'\);\s*syncPortalScale\(\);/u);
  assert.doesNotMatch(frontendScript, /Math\.min\(2, Math\.max/u);
  assert.doesNotMatch(frontendDocument, /--font-(?:2xs|xs|sm|md|lg|title):/u);
  assert.match(frontendScript, /weighted\.reduce\(\(sum, row\) => sum \+ row\.completed, 0\) \/ weighted\.reduce\(\(sum, row\) => sum \+ row\.total, 0\) \* 100/u);
  assert.match(frontendScript, /const y = \(value\) => plotBottom - value \/ 100 \* plotHeight;/u);
});

test('task tabs share the same vertical center as the task panel title', () => {
  assert.match(frontendDocument, /\.panel-tab \{[\s\S]*?height: 38px;[\s\S]*?align-items: center;[\s\S]*?justify-content: center;/u);
  assert.match(frontendDocument, /\.panel-tab::after \{[\s\S]*?bottom: 0;[\s\S]*?height: 2px;/u);
  assert.match(frontendDocument, /\.task-tabs \{ height: 38px; display: flex; align-items: center;/u);
});

test('the task table has one row per system with its icon, name and four counts', () => {
  assert.match(frontendScript, /function taskRowsByApp\(\)[\s\S]*?portalState\.taskSources\.forEach[\s\S]*?items: 0, status: source\.status[\s\S]*?row\.items \+= 1;[\s\S]*?return \[\.\.\.rows\.values\(\)\]\.sort/u);
  assert.match(frontendScript, /const total = answered \? portalState\.tasks\.length : null;/u);
  assert.match(frontendDocument, /<span>系统<\/span><span>待办<\/span><span>逾期<\/span>/u);
  assert.match(frontendScript, /const taskSourceNotes = \{ unavailable: '暂不可用', unsupported: '未提供待办', unconfigured: '未接入' \};/u);
  assert.match(frontendScript, /const tasks = taskRowsByApp\(\)/u);
  assert.match(frontendScript, /<span class="tt-app" title="\$\{escapeHtml\(task\.title\)\}"><span class="tt-icon">\$\{icon\(healthVisualIcons\[task\.appKey\] \|\| 'i-chart'\)\}<\/span><strong>\$\{escapeHtml\(app\.name\)\}<\/strong>\$\{note \?/u);
  assert.match(frontendScript, /\$\{cell\('overdue'\)\}\$\{cell\('dueToday'\)\}\$\{cell\('pendingApproval'\)\}\$\{cell\('pendingVerification'\)\}/u);
  assert.match(frontendScript, /<button class="tt-action task-row" type="button" data-url="\$\{escapeHtml\(task\.url\)\}"/u);
});

test('最近动态 shows every system by default and a task row narrows it to one system', () => {
  assert.match(frontendScript, /function activityKey\(\) \{\s*return activityPlatform \|\| null;\s*\}/u);
  assert.match(frontendScript, /\.filter\(\(item\) => !key \|\| item\.appKey === key\)/u);
  assert.match(frontendScript, /activityPlatform = activityPlatform === row\.dataset\.appKey \? null : row\.dataset\.appKey;/u);
  assert.match(frontendDocument, /id="activity-all" type="button" hidden>全部<\/button>/u);
});

test('a selected system shows its own figures, the user to-dos there and its messages; rows show the system figures in grey', () => {
  assert.match(frontendScript, /const figures = \(health\?\.businessMetrics \|\| \[\]\)\.filter\(\(metric\) => metric\.value != null\);/u);
  assert.match(frontendScript, /const todos = \[\.\.\.portalState\.tasks\.filter\(\(task\) => task\.appKey === key\), \.\.\.\(health\?\.highlights \|\| \[\]\)\];/u);
  assert.match(frontendScript, /<h3 class="fd-head">关键数据<\/h3>[\s\S]*?<h3 class="fd-head">待处理[\s\S]*?<h3 class="fd-head">最近动态<\/h3>/u);
  assert.match(frontendScript, /function systemFigures\(appKey\)[\s\S]*?\['attention', 'danger'\]\.includes\(metric\.tone\) && Number\(metric\.value\) > 0/u);
  assert.match(frontendScript, /<span class="tt-figs" title=/u);
});
