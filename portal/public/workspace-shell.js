(() => {
  const portal = document.getElementById('portal-root');
  const menu = document.getElementById('personal-office-menu');
  const toggle = document.getElementById('sidebar-toggle');
  if (!portal || !menu || !toggle || typeof setSidebarCollapsed !== 'function') return;

  const heading = document.createElement('span');
  heading.className = 'shell-rail-heading';
  heading.textContent = '工作';
  heading.setAttribute('aria-hidden', 'true');
  menu.prepend(heading);

  // Move the existing controls so their original bindings and native tab order travel with them.
  const footer = document.createElement('div');
  footer.className = 'shell-account-tools';
  portal.querySelector('.side-rail').append(footer);
  const originals = [
    toggle.closest('.sidebar-toggle-row'),
    menu.querySelector('[data-side-view="notifications"]'),
    document.getElementById('side-account-admin'),
    document.getElementById('hero-avatar')
  ].filter(Boolean).map(element => {
    const origin = document.createComment('portal-control-origin');
    element.before(origin);
    return { origin, element };
  });
  let docked = null;
  function placeFooter() {
    const home = !portal.classList.contains('app-embedded');
    if (home === docked) return;
    docked = home;
    heading.hidden = !home;
    footer.hidden = !home;
    for (const { origin, element } of originals) {
      if (home) footer.append(element);
      else origin.after(element);
    }
  }
  new MutationObserver(placeFooter).observe(portal, { attributes: true, attributeFilter: ['class'] });
  placeFooter();

  const narrow = (window.PlatformViewport?.maxWidth(899) ?? window.matchMedia('(max-width: 899px)'));
  const mobileKey = 'portal-home-rail-mobile-collapsed';
  function preference(key, fallback) {
    try {
      const saved = localStorage.getItem(key);
      return saved === null ? fallback : saved === '1';
    } catch { return fallback; }
  }
  function applyBreakpoint() {
    const collapsed = narrow.matches ? preference(mobileKey, true) : preference('portal-sidebar-collapsed', false);
    portalState.sidebarPreference = collapsed;
    if (!portal.classList.contains('app-embedded')) setSidebarCollapsed(collapsed);
  }
  // The narrow rail opens over the page. Its preference is separate from the desktop layout.
  toggle.addEventListener('click', (event) => {
    if (!narrow.matches || portal.classList.contains('app-embedded')) return;
    event.stopImmediatePropagation();
    const next = !portal.classList.contains('sidebar-collapsed');
    portalState.sidebarPreference = next;
    setSidebarCollapsed(next, {animate: true});
    try { localStorage.setItem(mobileKey, next ? '1' : '0'); } catch {}
  }, true);
  narrow.addEventListener('change', applyBreakpoint);
  applyBreakpoint();
})();
