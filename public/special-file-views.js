/* Keep the selected presentation for the current visit to a file collection. */
window.FileViews = (() => {
  const choices = ['grid', 'list'];
  const labels = { grid: '图标视图', list: '列表视图' };
  const paths = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
    list: '<path d="M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1"/>'
  };
  const memory = new Map();
  const defaultMode = 'grid';
  const bindings = new WeakMap();
  const columnChoices = ['auto', ...Array.from({length: 10}, (_, i) => String(i + 1))];
  const temporaryColumns = new Map();
  const pageSize = 30;
  const pagesByScope = new Map();
  const pagerBindings = new WeakMap();
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function resetPage(scope) {
    pagesByScope.delete(scope);
  }
  function pageWindow(scope, total, contextKey = '') {
    const previous = pagesByScope.get(scope);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = previous?.contextKey === contextKey ? Math.min(previous.page, pages) : 1;
    const start = (page - 1) * pageSize;
    const state = {contextKey, page, pages, start, end: Math.min(start + pageSize, total)};
    pagesByScope.set(scope, state);
    return state;
  }
  function pageControl(scope, state) {
    if (!state || state.pages <= 1) return '';
    const arrow = (direction, name, path, disabled) =>
      '<button type="button" data-file-page-step="' + direction + '" aria-label="' + name + '" title="' + name + '"' +
      (disabled ? ' disabled' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg></button>';
    return '<nav class="file-page-control" data-file-pager="' + escape(scope) + '" aria-label="文件分页">' +
      arrow('prev', '上一页', 'm14 6-6 6 6 6', state.page === 1) +
      '<span aria-live="polite" aria-atomic="true">' + state.page + ' / ' + state.pages + '</span>' +
      arrow('next', '下一页', 'm10 6 6 6-6 6', state.page === state.pages) + '</nav>';
  }
  function bindPager(container, scope, onPage) {
    if (!container) return;
    let callbacks = pagerBindings.get(container);
    if (!callbacks) {
      callbacks = new Map();
      pagerBindings.set(container, callbacks);
      container.addEventListener('click', event => {
        const button = event.target.closest?.('[data-file-page-step]');
        if (!button || button.disabled) return;
        const pager = button.closest('[data-file-pager]');
        const key = pager?.dataset.filePager;
        const update = callbacks.get(key);
        const state = pagesByScope.get(key);
        if (!update || !state) return;
        event.stopPropagation();
        const page = state.page + (button.dataset.filePageStep === 'next' ? 1 : -1);
        if (page < 1 || page > state.pages) return;
        state.page = page;
        const restoreFocus = button === document.activeElement;
        update(page);
        if (restoreFocus && (!button.isConnected || button.disabled)) {
          const root = container.isConnected ? container : document;
          const active = root.querySelector('[data-file-pager="' + CSS.escape(key) + '"]');
          const same = active?.querySelector('[data-file-page-step="' + button.dataset.filePageStep + '"]:enabled');
          (same || active?.querySelector('button:enabled'))?.focus({preventScroll: true});
        }
      });
    }
    callbacks.set(scope, onPage);
  }
  function read(key) {
    return memory.get(key) || defaultMode;
  }
  function sync(group, mode) {
    group.querySelectorAll('[data-file-mode]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.fileMode === mode));
    });
    for (const select of document.querySelectorAll('[data-file-column-scope="' + CSS.escape(group.dataset.fileViews) + '"]')) {
      select.closest('label').hidden = mode !== 'grid';
    }
  }
  function columnKey(scope, username) {
    return 'sop_' + scope + '_columns:' + username;
  }
  function readColumns(scope, username) {
    if (!username) return 'auto';
    const key = columnKey(scope, username);
    let saved;
    try { saved = localStorage.getItem(key); } catch (_) {}
    saved = temporaryColumns.get(key) ?? saved;
    return columnChoices.includes(saved) ? saved : 'auto';
  }
  function columnControl(scope, username, id = '') {
    const selected = readColumns(scope, username);
    const options = columnChoices.map(choice => '<option value="' + choice + '"' +
      (choice === selected ? ' selected' : '') + '>' + (choice === 'auto' ? '自动' : choice + ' 份') + '</option>');
    return '<label class="file-column-control"' + (read(scope) === 'grid' ? '' : ' hidden') + '>每行最多' +
      '<select data-file-column-scope="' + escape(scope) + '" data-file-account="' + escape(username) + '"' +
      (id ? ' id="' + escape(id) + '"' : '') + ' aria-label="每行文件数">' + options.join('') + '</select></label>';
  }
  function gridColumnAttrs(scope, username) {
    const value = readColumns(scope, username);
    return 'data-file-grid-scope="' + escape(scope) + '" data-file-account="' + escape(username) + '"' +
      (value === 'auto' ? '' : ' data-file-columns="' + value + '" style="--file-columns:' + value + '"');
  }
  function setGridColumns(grid, value) {
    if (value === 'auto') {
      grid.removeAttribute('data-file-columns');
      grid.style.removeProperty('--file-columns');
    } else {
      grid.dataset.fileColumns = value;
      grid.style.setProperty('--file-columns', value);
    }
  }
  function applyGridColumns(grid, scope, username) {
    if (!grid) return;
    grid.dataset.fileGridScope = scope;
    grid.dataset.fileAccount = username || '';
    setGridColumns(grid, readColumns(scope, username));
  }
  document.addEventListener('change', event => {
    const select = event.target;
    if (!select.matches?.('select[data-file-column-scope]') || !columnChoices.includes(select.value)) return;
    const scope = select.dataset.fileColumnScope;
    const username = select.dataset.fileAccount;
    const value = select.value;
    if (username) {
      const key = columnKey(scope, username);
      try {
        localStorage.setItem(key, value);
        temporaryColumns.delete(key);
      } catch (_) { temporaryColumns.set(key, value); }
    }
    const account = '[data-file-account="' + CSS.escape(username) + '"]';
    for (const grid of document.querySelectorAll('[data-file-grid-scope="' + CSS.escape(scope) + '"]' + account)) {
      setGridColumns(grid, value);
    }
    for (const control of document.querySelectorAll('[data-file-column-scope="' + CSS.escape(scope) + '"]' + account)) {
      control.value = value;
    }
  });
  function reset(key, redraw = false) {
    const keys = key ? [key] : [...memory.keys()];
    for (const collection of keys) {
      if (!memory.delete(collection)) continue;
      for (const group of document.querySelectorAll('[data-file-views="' + CSS.escape(collection) + '"]')) {
        sync(group, defaultMode);
        if (redraw) bindings.get(group)?.(defaultMode);
      }
    }
  }
  function control(key, label) {
    const buttons = choices.map(mode => '<button type="button" data-file-mode="'+mode+'" aria-pressed="'+(read(key)===mode)+'" aria-label="'+labels[mode]+'" title="'+labels[mode]+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+paths[mode]+'</svg></button>');
    return '<div class="file-view-switch" data-file-views="'+escape(key)+'" role="group" aria-label="'+escape(label)+'">'+buttons.join('')+'</div>';
  }
  function bind(container, key, onChange) {
    if (!container) return;
    const selector = '[data-file-views="'+CSS.escape(key)+'"]';
    const group = container.matches?.(selector) ? container : container.querySelector(selector);
    if (!group) return;
    bindings.set(group, onChange);
    sync(group, read(key));
    if (group.dataset.bound) return;
    group.dataset.bound = 'true';
    group.addEventListener('click', event => {
      const button = event.target.closest('[data-file-mode]');
      if (!button || !group.contains(button)) return;
      const mode = button.dataset.fileMode;
      if (!choices.includes(mode) || mode === read(key)) return;
      if (mode === defaultMode) memory.delete(key);
      else memory.set(key, mode);
      sync(group, mode);
      const restoreFocus = group.contains(document.activeElement);
      bindings.get(group)(mode);
      if (restoreFocus && !group.isConnected) document.querySelector(selector+' [data-file-mode="'+mode+'"]')?.focus({preventScroll:true});
    });
    group.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const mode = event.key === 'Home' ? 'grid' : event.key === 'End' ? 'list' : choices.find(value => value !== read(key));
      const target = group.querySelector('[data-file-mode="'+mode+'"]');
      target.focus();
      target.click();
    });
  }
  const glyph = '<svg class="file-view-glyph" viewBox="0 0 36 44" aria-hidden="true"><path d="M6 2.5h15l9 9V40a1.5 1.5 0 0 1-1.5 1.5h-23A1.5 1.5 0 0 1 4 40V4A1.5 1.5 0 0 1 5.5 2.5Z"/><path d="M21 3v9h8M10 20h14M10 25h11"/></svg>';
  const title = value => String(value ?? '').trim().replace(/\.pdf$/i,'').trimEnd();
  function layout(container, key, selector) {
    const target = container?.querySelector(selector);
    if (!target) return;
    const apply = mode => { target.dataset.fileLayout = mode; };
    apply(read(key));
    bind(container, key, apply);
  }
  return {read, reset, control, bind, layout, glyph, title, columnControl, gridColumnAttrs, applyGridColumns,
    pageSize, pageWindow, pageControl, bindPager, resetPage};
})();
