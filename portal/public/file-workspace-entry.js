// Keep Home visible until the real destination can replace it in a single paint.
(() => {
  let pending = null;

  function cancel() {
    if (pending) pending();
  }

  function enter(workspace, commit) {
    cancel();
    const frame = workspace.frame;
    const stage = frame.parentElement;
    let observer;
    let timer;
    let paint;

    function release() {
      clearTimeout(timer);
      cancelAnimationFrame(paint);
      frame.removeEventListener('load', watch);
      observer?.disconnect();
      delete stage.dataset.fileEntry;
      frame.removeAttribute('data-file-entering');
      stage.inert = false;
      pending = null;
    }

    function abort() {
      release();
      window.PortalFileHeader?.preparingChanged();
    }

    function finish(doc) {
      if (pending !== abort) return;
      if (frame.contentDocument !== doc) {
        watch();
        return;
      }
      // The bridge already prepared this child. Let commit publish the active
      // workspace before any bridge notification can undock the native header.
      release();
      commit();
    }

    function watch(event) {
      if (pending !== abort) return;
      cancelAnimationFrame(paint);
      observer?.disconnect();
      const doc = frame.contentDocument;
      if (!doc) {
        if (event?.type === 'load') finish(null);
        return;
      }
      if (doc === workspace.previousFileDocument || doc.URL === 'about:blank') return;
      const isFileShell = !!doc.getElementById('loginOverlay');
      // A proxy may serve an HTML error at the normal file-platform URL.
      // Deep-linked documents have their own UI; the home route must be the shell.
      const expectsShell = /^\/sop(?:\/(?:index\.html)?)?$/.test(new URL(doc.URL).pathname);
      if (expectsShell && !isFileShell) return;
      if (isFileShell && doc.documentElement.dataset.appReady !== '1') {
        observer = new MutationObserver(watch);
        observer.observe(doc.documentElement, {attributes: true, attributeFilter: ['data-app-ready']});
        return;
      }
      if (!isFileShell && (doc.readyState !== 'complete' || doc.contentType !== 'text/html')) return;
      // Allow layout and the child's sidebar preference to settle in its final
      // viewport while Home remains on screen. No intermediate frame is shown.
      paint = requestAnimationFrame(() => {
        paint = requestAnimationFrame(() => finish(doc));
      });
    }

    pending = abort;
    stage.dataset.fileEntry = 'preparing';
    stage.inert = true;
    frame.setAttribute('data-file-entering', '');
    window.PortalFileHeader?.preparingChanged();
    frame.addEventListener('load', watch);
    timer = window.setTimeout(() => {
      abort();
      workspace.retryFileLoad = true;
      setWorkspaceStatus(workspace.key, '载入超时');
      showToast('文件中心暂未响应，请重新打开。', 'warning');
    }, 15000);
    watch();
  }

  window.FileWorkspaceEntry = {enter, cancel};
})();
