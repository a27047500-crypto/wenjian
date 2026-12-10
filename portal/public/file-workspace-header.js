(() => {
  'use strict';

  const root = document.getElementById('portal-root');
  const dialog = document.getElementById('file-notification-dialog');
  const dismiss = document.getElementById('file-notification-dismiss');
  const notifications = document.getElementById('notification-popover');
  const originalSlot = document.createComment('portal-notifications');
  notifications.before(originalSlot);
  const entries = new Map();
  let workspaces = new Map();
  let current;
  let trigger;
  let pendingOpen = 0;

  function closeNotifications(restoreFocus = true) {
    pendingOpen++;
    if (!dialog.open) return;
    dialog.close();
    setNotificationOpen(false);
    originalSlot.after(notifications);
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && trigger?.isConnected) trigger.focus({preventScroll: true});
    trigger = null;
  }

  function placeNotifications() {
    if (!dialog.open || !trigger?.isConnected || !current?.frame) return;
    const frame = current.frame;
    const bounds = frame.getBoundingClientRect();
    const button = trigger.getBoundingClientRect();
    const scale = bounds.width / frame.clientWidth;
    const margin = 8;
    const x = bounds.left + button.right * scale - dialog.offsetWidth;
    const y = bounds.top + button.bottom * scale + 6;
    dialog.style.left = Math.max(margin, Math.min(x, innerWidth - dialog.offsetWidth - margin)) + 'px';
    dialog.style.top = Math.max(margin, Math.min(y, innerHeight - dialog.offsetHeight - margin)) + 'px';
  }

  function openNotifications(from) {
    if (dialog.open) return;
    trigger = from;
    trigger.setAttribute('aria-expanded', 'true');
    dialog.append(notifications);
    setNotificationOpen(true);
    dialog.showModal();
    placeNotifications();
    dismiss.focus({preventScroll: true});
  }

  dismiss.addEventListener('click', () => closeNotifications());
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeNotifications();
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('.notification-item, #notification-view-all')) {
      closeNotifications(false);
    } else if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) closeNotifications();
    }
  });
  window.addEventListener('resize', placeNotifications);
  new ResizeObserver(placeNotifications).observe(dialog);

  function syncShell() {
    root.toggleAttribute('data-file-workspace', current?.appKey === 'dcc');
    for (const [workspace, entry] of entries) {
      const active = workspace === current || workspace.frame.hasAttribute('data-file-entering');
      if (entry.active !== active) {
        entry.active = active;
        entry.actions.setHostState({active, boardAvailable: false});
      }
    }
  }

  window.PortalFileHeader = {
    closeNotifications,
    preparingChanged: syncShell,
    sync(list, activeKey) {
      workspaces = list;
      const next = list.get(activeKey);
      if (next !== current) closeNotifications(false);
      current = next;
      for (const workspace of entries.keys()) {
        if (list.get(workspace.key) !== workspace) entries.delete(workspace);
      }
      syncShell();
    },
    connect(child, actions) {
      try { if (child.location.origin !== location.origin) return null; }
      catch { return null; }
      const workspace = Array.from(workspaces.values()).find(item =>
        item.appKey === 'dcc' && item.frame.isConnected && item.frame.contentWindow === child
      );
      if (!workspace) return null;
      const entry = {actions};
      entries.set(workspace, entry);
      const active = () => current === workspace && entries.get(workspace) === entry;
      syncShell();
      return {
        getWorkspaceTitle() { return workspace.title; },
        async openNotifications(from) {
          if (!active() || from?.ownerDocument !== child.document || dialog.open) return;
          const attempt = ++pendingOpen;
          const account = portalState.me?.id;
          try {
            const [fileAccount, portalSession] = await Promise.all([
              actions.getNotificationAccount(),
              request('/portal-api/auth/session'),
            ]);
            if (!active() || attempt !== pendingOpen) return;
            if (!fileAccount || !account || fileAccount !== account || portalSession.user?.id !== account) {
              showToast('请使用同一账号登录 Portal 和文件平台后查看通知', 'warning');
              return;
            }
            // Show only a feed freshly verified for this session, including its read state.
            await loadNotifications();
            if (active() && attempt === pendingOpen && portalState.me?.id === account) openNotifications(from);
          } catch {
            if (active() && attempt === pendingOpen) showToast('无法确认当前账号，请稍后重试', 'warning');
          }
        },
        getRailPreference() {
          return active() || (entries.get(workspace) === entry && workspace.frame.hasAttribute('data-file-entering'))
            ? portalState.sidebarPreference : undefined;
        },
        setRailPreference(collapsed) {
          if (!active() || typeof collapsed !== 'boolean') return;
          portalState.sidebarPreference = collapsed;
          const key = (window.PlatformViewport?.maxWidth(899) ?? window.matchMedia('(max-width: 899px)')).matches ? 'portal-home-rail-mobile-collapsed' : 'portal-sidebar-collapsed';
          try { localStorage.setItem(key, collapsed ? '1' : '0'); } catch {}
        },
        refresh() { if (active()) document.getElementById('embedded-refresh').click(); },
        logout() { if (active()) document.getElementById('user-logout').click(); },
        goHome() { if (active()) activateWorkspace('home'); },
        closeTab() { if (active()) closeWorkspace(workspace.key); },
        focusNotice() { if (active()) child.document.getElementById('portalNews')?.focus(); },
        release() {
          if (entries.get(workspace) !== entry) return;
          if (active()) closeNotifications(false);
          entries.delete(workspace);
          syncShell();
        }
      };
    }
  };
})();
