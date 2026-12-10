(() => {
  'use strict';
  if (window.PlatformViewport) return;
  let host;
  if (window !== window.parent) {
    try {
      host = parent.PlatformViewport;
    } catch {
      return;
    }
    if (!host) return;
  }
  const root = document.documentElement;
  const mediaFeature = /\b(min|max)-(width|height)\s*:\s*(\d+(?:\.\d+)?)px\b/gi;
  const viewportUnit = /(-?(?:\d+(?:\.\d+)?|\.\d+))(?:[dsl]v|v)(w|h|min|max)\b/gi;
  const standards = [
    0.25,
    1 / 3,
    0.5,
    2 / 3,
    0.75,
    0.8,
    0.85,
    0.9,
    1,
    1.1,
    1.15,
    1.25,
    1.5,
    1.75,
    2,
    2.5,
    3,
    4,
    5
  ];
  const scanned = new WeakSet();
  const mediaRules = new Map();
  const appliedMedia = new WeakMap();
  const unitRules = [];
  const queries = new Map();
  let previous;
  let printing = false;

  // Keep the layout breakpoint and the real drawable surface independent.
  function referenceLayout(read) {
    const local = () => {
      const active = previous?.zoom < 1 && !root.hasAttribute('data-layout-reference');
      if (!active) return read();
      root.setAttribute('data-layout-reference', '');
      // Ancestor measurement physically narrows this iframe. Its native media
      // queries now see the reference viewport, so do not compensate them twice.
      if (host) updateMedia(1, 1);
      try {
        return read();
      } finally {
        root.removeAttribute('data-layout-reference');
        if (host) updateMedia(previous.width / previous.innerW, previous.height / previous.innerH);
      }
    };
    return host ? host.referenceLayout(local) : local();
  }

  function measure() {
    if (host) {
      const zoom = Math.min(1, host.zoom);
      const frame = window.frameElement;
      const box =
        zoom < 1 && frame ? host.referenceLayout(() => [frame.clientWidth, frame.clientHeight]) : [];
      return {
        width: box[0] || innerWidth,
        height: box[1] || innerHeight,
        zoom,
        dpr: devicePixelRatio,
        innerW: innerWidth,
        innerH: innerHeight,
        outerW: outerWidth,
        outerH: outerHeight,
        hostWidth: host.width,
        hostHeight: host.height
      };
    }

    const dpr = window.devicePixelRatio || 1;
    const screenKey = [screen.width, screen.height, screen.colorDepth].join('-');
    const storageKey = 'platform.logical-viewport.dpr.' + screenKey;
    const last = previous?.screenKey === screenKey ? previous : null;
    let basis = last?.basis || 0;
    if (!basis) {
      try {
        basis = Number(localStorage.getItem(storageKey));
      } catch {}
    }

    // Blink's outerWidth is in screen CSS pixels. Allow desktop frame borders,
    // and reject ambiguous steps on very small windows and docked side panels.
    const ratio = outerWidth / Math.max(1, innerWidth);
    const nearest = standards.reduce((a, b) => (Math.abs(a - ratio) < Math.abs(b - ratio) ? a : b), 1);
    const plausible = (value) => {
      const gap = outerWidth - innerWidth * value;
      return gap >= -2.5 * value && gap <= 18 + 2.5 * value;
    };
    // A browser can clamp its native window to 500px around an emulated
    // 320px screen. That gap is not zoom: vertical geometry and screen size
    // must also be compatible with the candidate native window.
    const clampedWidth = innerWidth === screen.width && outerWidth > screen.width + 20;
    const validHeight = !outerHeight || outerHeight + 3 * nearest >= innerHeight * nearest;
    const reliable =
      outerWidth > 0 &&
      !clampedWidth &&
      validHeight &&
      plausible(nearest) &&
      standards.filter(plausible).length === 1;
    const sameWindow = last && last.outerW === outerWidth && last.outerH === outerHeight;
    const consistentSize = (zoom) =>
      sameWindow &&
      Math.abs(innerWidth * zoom - last.width) <= 2 * Math.max(1, zoom) &&
      Math.abs(innerHeight * zoom - last.height) <= 2 * Math.max(1, zoom);

    let zoom,
      confirmed = false;
    // Chromium can expose zero window bounds during an initial navigation.
    // Calibrate when native dimensions first arrive, even if DPR did not change.
    if (!last || (last.outerW === 0 && reliable)) {
      zoom = reliable ? nearest : basis ? dpr / basis : 1;
      basis = dpr / zoom;
      confirmed = reliable && zoom === 1;
    } else {
      const fromDensity = dpr / basis;
      const densityChanged = Math.abs(dpr - last.dpr) > 0.001;
      if (densityChanged && consistentSize(fromDensity)) {
        // WKWebView may return outerWidth=0. A DPR change paired with the
        // inverse change in both viewport dimensions confirms the native DPR.
        zoom = fromDensity;
        confirmed = true;
      } else if (reliable && (consistentSize(nearest) || densityChanged)) {
        // Safari can keep DPR constant during browser zoom. Use an unchanged
        // physical window plus both layout dimensions to distinguish a resize.
        zoom = nearest;
        basis = dpr / zoom;
        confirmed = zoom === 1;
      } else if (
        densityChanged &&
        Math.abs(innerWidth - last.innerW) <= 1 &&
        Math.abs(innerHeight - last.innerH) <= 1
      ) {
        // Same CSS viewport on a higher/lower DPI monitor.
        zoom = last.zoom;
        basis = dpr / zoom;
        confirmed = zoom === 1;
      } else {
        zoom = densityChanged ? fromDensity : last.zoom;
      }
    }
    if (confirmed) {
      try {
        localStorage.setItem(storageKey, String(basis));
      } catch {}
    }
    zoom = Math.max(0.1, Math.round(zoom * 1000) / 1000);
    // Pinch zoom changes visualViewport.scale; it never changes desktop page zoom.
    const vv = window.visualViewport;
    const width = zoom === 1 ? innerWidth : Math.round((vv && vv.scale === 1 ? vv.width : innerWidth) * zoom);
    const height =
      zoom === 1 ? innerHeight : Math.round((vv && vv.scale === 1 ? vv.height : innerHeight) * zoom);
    const zoomOnly = sameWindow && zoom !== previous.zoom;
    return {
      width: zoomOnly && Math.abs(width - previous.width) <= 2 ? previous.width : width,
      height: zoomOnly && Math.abs(height - previous.height) <= 2 ? previous.height : height,
      zoom,
      basis,
      dpr,
      screenKey,
      innerW: innerWidth,
      innerH: innerHeight,
      outerW: outerWidth,
      outerH: outerHeight
    };
  }

  const gridSelectors = new Set();
  const containerSelectors = new Set();
  const conditions = new Map();
  let supportsStyleQueries;
  function canQueryStyles() {
    if (supportsStyleQueries !== undefined) return supportsStyleQueries;
    const probe = document.createElement('div');
    probe.hidden = true;
    const shadow = probe.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = '@container style(--layout-probe: yes) { i { --layout-result: yes; } }';
    const item = document.createElement('i');
    probe.style.setProperty('--layout-probe', 'yes');
    shadow.append(style, item);
    root.append(probe);
    supportsStyleQueries = getComputedStyle(item).getPropertyValue('--layout-result').trim() === 'yes';
    probe.remove();
    return supportsStyleQueries;
  }
  let layoutFrame = 0;

  // Retain the original CSS query for normal display and reference measurement.
  // When space opens, each actual query container supplies its reference result.
  function stabilizeContainer(rule, index) {
    const query = rule.containerQuery;
    if (
      !query ||
      query.includes('--layout-condition') ||
      !('CSSContainerRule' in window) ||
      !canQueryStyles()
    )
      return rule;
    // Container queries owned by this platform use width ranges and aspect ratios.
    // Delegate their boolean/range syntax to the browser's own media evaluator.
    if (!/width|aspect-ratio/.test(query) || /[^\w\s.,():/<>\-=]/.test(query)) return rule;
    let flag = conditions.get(query);
    if (!flag) {
      flag = { property: '--layout-condition-' + conditions.size, names: new Set() };
      conditions.set(query, flag);
    }
    flag.names.add(rule.containerName || '');
    const block = rule.cssText.slice(rule.cssText.indexOf('{'));
    const name = rule.containerName || '';
    const alternatives = query
      .split(',')
      .map((q) => '(' + q.trim() + ')')
      .join(' or ');
    const condition =
      '(((' +
      alternatives +
      ') and (not style(--layout-measured: yes))) or ' +
      '((width >= 0px) and style(--layout-measured: yes) and style(' +
      flag.property +
      ': yes)))';
    const parent = rule.parentRule || rule.parentStyleSheet;
    try {
      parent.insertRule('@container ' + name + ' ' + condition + ' ' + block, index);
      parent.deleteRule(index + 1);
      return parent.cssRules[index];
    } catch {
      return rule;
    }
  }

  function referenceMatch(query, width, height) {
    if (!width) return false;
    const normalized = query
      .replace(/(\d*\.?\d+)px/g, (_, value) => (Number(value) * innerWidth) / width + 'px')
      .replace(
        /(aspect-ratio\s*:\s*)(\d+)\s*\/\s*(\d+)/g,
        (_, prop, a, b) =>
          prop +
          Math.round((((Number(a) / Number(b)) * innerWidth * height) / (innerHeight * width)) * 1000000) +
          '/1000000'
      );
    return matchMedia(normalized).matches;
  }

  function syncFlexibleTracks() {
    layoutFrame = 0;
    if (printing || previous.zoom >= 1) return;
    referenceLayout(() => {
      if (containerSelectors.size) {
        for (const el of document.querySelectorAll([...containerSelectors].join(','))) {
          const style = getComputedStyle(el);
          if (style.containerType === 'normal') continue;
          const width =
            parseFloat(style.width) -
            (style.boxSizing === 'border-box'
              ? parseFloat(style.paddingLeft) +
                parseFloat(style.paddingRight) +
                parseFloat(style.borderLeftWidth) +
                parseFloat(style.borderRightWidth)
              : 0);
          const height = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
          for (const [query, flag] of conditions) {
            if (!flag.names.has('') && !style.containerName.split(/\s+/).some((name) => flag.names.has(name)))
              continue;
            const value = referenceMatch(query, width, height) ? 'yes' : 'no';
            if (el.style.getPropertyValue(flag.property) !== value)
              el.style.setProperty(flag.property, value);
          }
        }
      }
      if (!gridSelectors.size) return;
      for (const grid of document.querySelectorAll([...gridSelectors].join(','))) {
        const style = getComputedStyle(grid);
        // An element can use a fixed template in list mode and auto-repeat in icon mode.
        const tracks =
          style.display === 'grid' && style.getPropertyValue('--layout-auto-repeat').trim() === 'yes'
            ? style.gridTemplateColumns.match(/[\d.]+px/g) || []
            : [];
        const count = tracks.filter((track) => parseFloat(track) > 0).length;
        grid.toggleAttribute('data-layout-columns', count > 0);
        const value = String(count);
        if (count && grid.style.getPropertyValue('--layout-column-count') !== value)
          grid.style.setProperty('--layout-column-count', value);
      }
    });
  }

  function scheduleTracks() {
    if (!layoutFrame && previous?.zoom < 1 && !printing)
      layoutFrame = requestAnimationFrame(syncFlexibleTracks);
  }

  function registerRules(rules) {
    for (let i = 0; i < rules.length; i++) {
      let rule = rules[i];
      if (rule.containerQuery) rule = stabilizeContainer(rule, i);
      if (rule.type === CSSRule.IMPORT_RULE && rule.styleSheet) {
        try {
          registerSheet(rule.styleSheet);
        } catch {
          /* A cross-origin @import is opaque. */
        }
      }
      if (rule.media) {
        const query = rule.media.mediaText;
        if (query.includes('print') && !query.includes('screen') && !query.includes(',')) continue;
        if (/\b(?:min|max)-(?:width|height)\s*:/.test(query)) mediaRules.set(rule, query);
      }
      if (rule.cssRules) registerRules(rule.cssRules);
      if (!rule.style || rule.type !== CSSRule.STYLE_RULE) continue;
      const columns = rule.style.getPropertyValue('grid-template-columns');
      if (columns) {
        const auto = /repeat\(\s*auto-(fit|fill)/.test(columns);
        rule.style.setProperty(
          '--layout-auto-repeat',
          auto ? 'yes' : 'no',
          rule.style.getPropertyPriority('grid-template-columns')
        );
        if (auto) gridSelectors.add(rule.selectorText);
      }
      if (rule.style.getPropertyValue('container-type') || rule.style.getPropertyValue('container'))
        containerSelectors.add(rule.selectorText);
      for (const name of rule.style) {
        const value = rule.style.getPropertyValue(name);
        if (!/\d(?:[dsl]v|v)(?:w|h|min|max)\b/i.test(value) || value.includes('url(')) continue;
        const converted = value.replace(
          viewportUnit,
          (_, n, axis) => 'calc(' + n + ' * var(--layout-v' + axis.toLowerCase() + '))'
        );
        unitRules.push({
          style: rule.style,
          name,
          value,
          converted,
          priority: rule.style.getPropertyPriority(name)
        });
      }
    }
  }

  function registerSheet(sheet) {
    if (scanned.has(sheet) || sheet.href?.split('?')[0].endsWith('/layout-zoom.css')) return;
    // Access can throw while a sheet is loading or for cross-origin CSS.
    const rules = sheet.cssRules;
    if (!rules.length) return;
    scanned.add(sheet);
    registerRules(rules);
  }
  function collect() {
    for (const sheet of document.styleSheets) {
      try {
        registerSheet(sheet);
      } catch {
        /* Keep sheets owned by other origins untouched. */
      }
    }
  }

  function updateMedia(widthRatio, heightRatio) {
    for (const [rule, original] of mediaRules) {
      const next =
        widthRatio === 1 && heightRatio === 1
          ? original
          : original.replace(mediaFeature, (_, limit, axis, n) => {
              const factor = axis === 'width' ? widthRatio : heightRatio;
              return limit + '-' + axis + ': ' + (Number(n) / (factor || 1)).toFixed(4) + 'px';
            });
      if (appliedMedia.get(rule) === next) continue;
      if (rule.media.mediaText !== next) rule.media.mediaText = next;
      appliedMedia.set(rule, next);
    }
  }
  function updateRules(enabled) {
    if (enabled) collect();
    const x = enabled ? (host ? previous.width / previous.innerW : previous.zoom) : 1;
    const y = enabled ? (host ? previous.height / previous.innerH : previous.zoom) : 1;
    updateMedia(x, y);
    for (const item of unitRules) {
      const next = enabled ? item.converted : item.value;
      if (item.style.getPropertyValue(item.name) !== next)
        item.style.setProperty(item.name, next, item.priority);
    }
  }

  function update(force = false) {
    const last = previous;
    previous = measure();
    const { width, height, zoom } = previous;
    const enabled = zoom !== 1 && !printing;
    root.toggleAttribute('data-browser-zoom', enabled);
    root.toggleAttribute('data-layout-fill', enabled && zoom < 1);
    const canvasWidth = Math.max(width, innerWidth);
    const canvasHeight = Math.max(height, innerHeight);
    if (enabled) {
      const unit = (name, n) => root.style.setProperty('--layout-' + name, n + 'px');
      unit('reference-width', width);
      unit('reference-height', height);
      unit('canvas-width', canvasWidth);
      unit('canvas-height', canvasHeight);
      unit('vw', canvasWidth / 100);
      unit('vh', canvasHeight / 100);
      unit('vmin', Math.min(canvasWidth, canvasHeight) / 100);
      unit('vmax', Math.max(canvasWidth, canvasHeight) / 100);
    } else if (last?.zoom !== 1 || force) {
      for (const suffix of [
        'reference-width',
        'reference-height',
        'canvas-width',
        'canvas-height',
        'vw',
        'vh',
        'vmin',
        'vmax'
      ])
        root.style.removeProperty('--layout-' + suffix);
    }
    const changed = zoom !== last?.zoom || width !== last?.width || height !== last?.height;
    if (force || changed) updateRules(enabled);
    if (force || changed) scheduleTracks();
    for (const q of queries.values()) q.notify();
  }

  // Match existing layout breakpoints against the same dimensions as the CSS.
  function maxWidth(limit) {
    if (queries.has(limit)) return queries.get(limit);
    const result = new EventTarget();
    let matched = previous.width <= limit;
    Object.defineProperties(result, {
      matches: {
        get() {
          refreshMeasurements();
          return matched;
        }
      },
      media: { value: '(max-width: ' + limit + 'px)' }
    });
    result.notify = () => {
      const next = previous.width <= limit;
      if (matched === next) return;
      matched = next;
      result.dispatchEvent(new MediaQueryListEvent('change', { matches: next, media: result.media }));
    };
    queries.set(limit, result);
    return result;
  }

  function refreshMeasurements() {
    if (
      previous.dpr !== (devicePixelRatio || 1) ||
      previous.innerW !== innerWidth ||
      previous.innerH !== innerHeight ||
      previous.outerW !== outerWidth ||
      previous.outerH !== outerHeight ||
      (host && (Math.min(1, host.zoom) !== previous.zoom || host.width !== previous.hostWidth || host.height !== previous.hostHeight))
    )
      update();
  }

  // Background WKWebViews can coalesce or omit resize. A resolution change,
  // a return to the page, or a geometry read must observe the latest values.
  function watchResolution() {
    const observed = window.matchMedia('(resolution: ' + devicePixelRatio + 'dppx)');
    observed.addEventListener(
      'change',
      () => {
        refreshMeasurements();
        watchResolution();
      },
      { once: true }
    );
  }
  update();
  watchResolution();
  window.PlatformViewport = Object.freeze({
    get width() {
      refreshMeasurements();
      return previous.width;
    },
    get height() {
      refreshMeasurements();
      return previous.height;
    },
    get zoom() {
      refreshMeasurements();
      return previous.zoom;
    },
    get canvasWidth() {
      refreshMeasurements();
      return Math.max(previous.width, innerWidth);
    },
    get canvasHeight() {
      refreshMeasurements();
      return Math.max(previous.height, innerHeight);
    },
    referenceLayout,
    maxWidth
  });
  window.addEventListener('resize', refreshMeasurements, { capture: true, passive: true });
  window.visualViewport?.addEventListener('resize', refreshMeasurements, { passive: true });
  window.addEventListener('pageshow', () => update(true));
  window.addEventListener('pagehide', refreshMeasurements);
  document.addEventListener('visibilitychange', refreshMeasurements);
  window.addEventListener('beforeprint', () => {
    printing = true;
    update(true);
  });
  window.addEventListener('afterprint', () => {
    printing = false;
    update(true);
  });
  const refreshSheets = () => {
    if (previous.zoom !== 1 && !printing) {
      updateRules(true);
      scheduleTracks();
    }
  };
  document.addEventListener('DOMContentLoaded', refreshSheets, { once: true });
  window.addEventListener('load', refreshSheets, { once: true });
  document.addEventListener(
    'load',
    (event) => {
      if (event.target?.rel === 'stylesheet') refreshSheets();
    },
    true
  );
  // Lists and density preferences can change without any window resize.
  new MutationObserver(scheduleTracks).observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'class',
      'hidden',
      'open',
      'data-view',
      'data-file-columns',
      'data-presentation',
      'data-portal-view',
      'data-file-layout'
    ]
  });
  document.addEventListener('transitionend', scheduleTracks);
  if (host)
    parent.addEventListener('resize', () => requestAnimationFrame(refreshMeasurements), { passive: true });
  let sheetFrame = 0;
  new MutationObserver((records) => {
    if (previous.zoom === 1 || printing) return;
    let changed = false;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const style = target?.closest('style');
      if (style?.sheet) {
        scanned.delete(style.sheet);
        changed = true;
      }
      if (Array.from(record.addedNodes).some((node) => node.nodeName === 'STYLE')) changed = true;
    }
    if (changed && !sheetFrame)
      sheetFrame = requestAnimationFrame(() => {
        sheetFrame = 0;
        refreshSheets();
      });
  }).observe(document.head, { childList: true, characterData: true, subtree: true });
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('layout-zoom.css?v=8bae6251df134bb6d9a0', document.currentScript.src).href;
  document.head.append(css);
})();
