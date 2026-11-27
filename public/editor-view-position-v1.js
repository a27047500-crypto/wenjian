(() => {
    "use strict";

    const VERSION = "20261017-editor-view-position-v1";
    const STORAGE_KEY = "wenjian-editor-view-position-v1";
    const MAX_ITEMS = 20;
    const MAX_AGE = 24 * 60 * 60 * 1000;
    const MAX_BYTES = 48000;
    const PAGE_SELECTOR = "#document-wrapper > .a4-page, #document-wrapper > .a4-page-landscape";
    const EDITABLE_SELECTOR = '[contenteditable="true"], [data-editor-original-contenteditable="true"]';
    const EXCLUDED_SELECTOR = ".no-print, .page-header, .para-num, .section-num, [data-flowchart-runtime-control]";
    let finished = false;
    let visibleSeen = document.documentElement.classList.contains("pagination-v2-visible");
    let applying = false;
    let restoreTimer = 0;
    let captureTimer = 0;
    let initialScope = "";
    let activeScope = "";
    let suppressUntil = 0;
    let result = "pending";
    const deadline = Date.now() + 180000;

    function context() {
        try { return window.getEditorViewContext?.() || {}; } catch (_) { return {}; }
    }

    function scopeFor(c) {
        const user = String(c.user || "").trim();
        const recoveryKey = new URLSearchParams(location.search).get("recoveryKey") || "";
        const doc = String(c.docId || "") || (/^[-\w]{12,100}$/.test(recoveryKey) ? `new:${recoveryKey}` : "");
        if (!user || !doc) return "";
        const fields = [user, doc, c.templateKey || "", c.branch || "", c.historyFile || ""].map(value => String(value).slice(0, 300));
        return JSON.stringify(fields);
    }

    function printing() {
        return !!window.__v34PrintActive || !!window.paginationV32?.isPrinting?.() || !!window.matchMedia?.("print").matches;
    }

    function ready(c = context()) {
        return !!c.ready && !printing() &&
            document.documentElement.dataset.paginationState === "ready" &&
            document.documentElement.dataset.tocStabilization !== "working" &&
            !document.documentElement.classList.contains("pagination-v2-booting");
    }

    function canEdit(c) {
        return c.canEdit !== false && new URLSearchParams(location.search).get("acceptance") !== "readonly" &&
            (typeof window.editorCanModifyDocument !== "function" || window.editorCanModifyDocument() !== false);
    }

    function records() {
        try {
            const raw = sessionStorage.getItem(STORAGE_KEY);
            if (!raw || raw.length > MAX_BYTES || new Blob([raw]).size > MAX_BYTES) return [];
            const parsed = JSON.parse(raw), now = Date.now();
            if (!Array.isArray(parsed.items)) return [];
            return parsed.items.filter(item => item && typeof item.key === "string" && item.key.length <= 1600 &&
                Number.isFinite(item.at) && now - item.at >= 0 && now - item.at <= MAX_AGE &&
                Number.isInteger(item.pageIndex) && item.pageIndex >= 0 && item.pageIndex < 10000 &&
                Number.isFinite(item.relativeTop) && Math.abs(item.relativeTop) <= 2)
                .sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS);
        } catch (_) { return []; }
    }

    function store(record) {
        try {
            const items = [record, ...records().filter(item => item.key !== record.key)].slice(0, MAX_ITEMS);
            let value = JSON.stringify({ version: 1, items });
            while (new Blob([value]).size > MAX_BYTES && items.length > 1) {
                items.pop(); value = JSON.stringify({ version: 1, items });
            }
            if (new Blob([value]).size > MAX_BYTES) return false;
            sessionStorage.setItem(STORAGE_KEY, value);
            return true;
        } catch (_) { return false; /* Never block editing or saving. */ }
    }

    function pageOrigin(page) {
        return String(page?.dataset.paginationOrigin || page?.dataset.moduleKey || page?.id || "").slice(0, 160);
    }

    function textParts(editable) {
        const nodes = [], walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                return node.parentElement?.closest(EXCLUDED_SELECTOR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
            },
        });
        let text = "";
        while (walker.nextNode()) {
            nodes.push({ node: walker.currentNode, start: text.length });
            text += walker.currentNode.textContent || "";
        }
        return { nodes, text };
    }

    function textHash(text) {
        let first = 2166136261, second = 5381;
        for (let i = 0; i < text.length; i++) {
            first = Math.imul(first ^ text.charCodeAt(i), 16777619);
            second = Math.imul(second, 33) ^ text.charCodeAt(i);
        }
        return `${first >>> 0}:${second >>> 0}`;
    }

    function caretSnapshot() {
        const selection = window.getSelection();
        if (!selection?.focusNode) return null;
        const element = selection.focusNode.nodeType === Node.ELEMENT_NODE ? selection.focusNode : selection.focusNode.parentElement;
        const editable = element?.closest?.(EDITABLE_SELECTOR);
        const page = editable?.closest?.(".a4-page, .a4-page-landscape");
        if (!editable?.closest("#document-wrapper") || !page || editable.closest(EXCLUDED_SELECTOR)) return null;
        const point = document.createRange();
        try { point.setStart(selection.focusNode, selection.focusOffset); point.collapse(true); } catch (_) { return null; }
        const rect = point.getBoundingClientRect();
        const top = rect.height ? rect.top : editable.getBoundingClientRect().top;
        if (top < 0 || top > innerHeight) return null;
        const parts = textParts(editable);
        let offset = 0;
        const direct = parts.nodes.find(part => part.node === selection.focusNode);
        if (direct) offset = direct.start + Math.min(selection.focusOffset, direct.node.textContent.length);
        else {
            // Element-boundary carets occur on empty/new paragraphs. Count only
            // this editable's text before that boundary, never the document.
            const before = document.createRange();
            try { before.selectNodeContents(editable); before.setEnd(selection.focusNode, selection.focusOffset); }
            catch (_) { return null; }
            for (const part of parts.nodes) {
                if (before.intersectsNode(part.node)) offset += part.node.textContent.length;
            }
        }
        if (!parts.text.trim()) return null;
        return { page, anchor: { tag: editable.tagName, length: parts.text.length, hash: textHash(parts.text), offset,
            before: parts.text.slice(Math.max(0, offset - 24), offset), after: parts.text.slice(offset, offset + 24),
            viewportY: Math.max(0, Math.min(1, top / Math.max(1, innerHeight))) } };
    }

    function visiblePage(pages) {
        const wrapper = document.getElementById("document-wrapper");
        const wrapperRect = wrapper?.getBoundingClientRect();
        const x = Math.max(1, Math.min(innerWidth - 1, wrapperRect ? (Math.max(0, wrapperRect.left) + Math.min(innerWidth, wrapperRect.right)) / 2 : innerWidth / 2));
        const y = Math.max(1, Math.min(innerHeight - 1, innerHeight * 0.4));
        for (const node of document.elementsFromPoint(x, y)) {
            const page = node.closest?.(".a4-page, .a4-page-landscape");
            if (pages.includes(page)) return page;
        }
        return pages.find(page => { const rect = page.getBoundingClientRect(); return rect.bottom > 100 && rect.top < innerHeight; }) || pages[0];
    }

    function capture() {
        clearTimeout(captureTimer); captureTimer = 0;
        const c = context(), key = scopeFor(c);
        if (!finished || applying || performance.now() < suppressUntil || !key || !ready(c)) return false;
        activeScope = key;
        const pages = Array.from(document.querySelectorAll(PAGE_SELECTOR));
        if (!pages.length) return false;
        const caret = caretSnapshot(), page = caret?.page || visiblePage(pages);
        if (!page) return false;
        const rect = page.getBoundingClientRect(), origin = pageOrigin(page);
        if (!rect.height) return false;
        const relativeTop = Math.max(-2, Math.min(2, -rect.top / rect.height));
        return store({ key, at: Date.now(), pageIndex: pages.indexOf(page), origin,
            originIndex: pages.filter(candidate => pageOrigin(candidate) === origin).indexOf(page),
            relativeTop, x: Math.max(0, Math.min(1000000, scrollX)), anchor: caret?.anchor || null });
    }

    function scheduleCapture() {
        if (!finished || applying || captureTimer || printing()) return;
        captureTimer = window.setTimeout(capture, 200);
    }

    function cancelPending(reason) {
        if (finished) return;
        finished = true; result = reason;
        clearTimeout(restoreTimer); restoreTimer = 0;
    }

    function pointFor(parts, offset) {
        for (const part of parts.nodes) {
            const length = part.node.textContent.length;
            if (offset <= part.start + length) return { node: part.node, offset: Math.max(0, offset - part.start) };
        }
        return null;
    }

    function resolveAnchor(anchor) {
        if (!anchor || !Number.isInteger(anchor.offset) || anchor.offset < 0 || anchor.offset > anchor.length ||
            typeof anchor.before !== "string" || anchor.before.length > 24 || typeof anchor.after !== "string" || anchor.after.length > 24 ||
            !Number.isFinite(anchor.viewportY) || anchor.viewportY < 0 || anchor.viewportY > 1) return null;
        let found = null;
        // This one initial restoration may inspect candidates. Capture/typing
        // only ever scans the current editable, not this whole document list.
        for (const editable of document.querySelectorAll(`#document-wrapper ${EDITABLE_SELECTOR.split(", ").join(", #document-wrapper ")}`)) {
            if (editable.tagName !== anchor.tag || editable.closest(EXCLUDED_SELECTOR)) continue;
            const parts = textParts(editable);
            if (parts.text.length !== anchor.length || textHash(parts.text) !== anchor.hash ||
                parts.text.slice(Math.max(0, anchor.offset - 24), anchor.offset) !== anchor.before ||
                parts.text.slice(anchor.offset, anchor.offset + 24) !== anchor.after) continue;
            const point = pointFor(parts, anchor.offset);
            if (!point) continue;
            if (found) return null; // Identical quotes are deliberately not guessed.
            found = { editable, point };
        }
        return found;
    }

    function applyRecord(record, c) {
        const pages = Array.from(document.querySelectorAll(PAGE_SELECTOR));
        const sameOrigin = pages.filter(page => pageOrigin(page) === record.origin);
        const page = sameOrigin[Math.max(0, record.originIndex || 0)] || pages[Math.min(record.pageIndex, pages.length - 1)];
        if (!page) return;
        const matched = resolveAnchor(record.anchor);
        let top = page.getBoundingClientRect().top + scrollY + record.relativeTop * page.getBoundingClientRect().height;
        result = "page";
        if (matched) {
            const range = document.createRange(); range.setStart(matched.point.node, matched.point.offset); range.collapse(true);
            if (canEdit(c)) {
                matched.editable.focus({ preventScroll: true });
                const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
                result = "caret";
            }
            const rect = range.getBoundingClientRect();
            top = (rect.height ? rect.top : matched.editable.getBoundingClientRect().top) + scrollY - record.anchor.viewportY * innerHeight;
        }
        // scrollIntoView can scroll overflow:hidden paper interiors and corrupt
        // subsequent layout/PDF measurements. Move only the window viewport.
        window.scrollTo({ left: Number.isFinite(record.x) ? record.x : 0, top: Math.max(0, top), behavior: "instant" });
    }

    function attemptRestore() {
        clearTimeout(restoreTimer); restoreTimer = 0;
        if (finished) return;
        if (Date.now() > deadline) { cancelPending("timeout"); return; }
        const c = context(), key = scopeFor(c);
        if (visibleSeen && key) {
            if (initialScope && initialScope !== key) { cancelPending("scope-changed"); return; }
            initialScope = key;
        }
        if (visibleSeen && ready(c) && !key) { cancelPending("unscoped"); return; }
        if (!visibleSeen || !key || !ready(c)) { restoreTimer = window.setTimeout(attemptRestore, 250); return; }
        if (initialScope && initialScope !== key) { cancelPending("scope-changed"); return; }
        initialScope = key;
        const record = records().find(item => item.key === key);
        if (!record) { cancelPending("no-record"); activeScope = key; return; }
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (finished) return;
            const latest = context();
            if (scopeFor(latest) !== key) { cancelPending("scope-changed"); return; }
            if (!ready(latest)) { restoreTimer = window.setTimeout(attemptRestore, 250); return; }
            applying = true;
            try { applyRecord(record, latest); } catch (_) { result = "unavailable"; }
            finally {
                finished = true; applying = false; activeScope = key;
                suppressUntil = performance.now() + 400;
            }
        }));
    }

    function userIntent(event) {
        if (!event.isTrusted || applying) return;
        if (event.type === "keydown" && ["Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock", "Fn", "FnLock"].includes(event.key)) return;
        suppressUntil = 0;
        cancelPending("user-interrupted");
    }

    for (const event of ["wheel", "touchstart", "pointerdown", "keydown", "beforeinput", "compositionstart", "input"]) document.addEventListener(event, userIntent, { capture: true, passive: true });
    document.addEventListener("scroll", scheduleCapture, { capture: true, passive: true });
    document.addEventListener("selectionchange", scheduleCapture);
    document.addEventListener("input", scheduleCapture, true);
    for (const event of ["editor-visible", "editor-document-layout-ready", "pagination-v2:complete"]) {
        document.addEventListener(event, () => {
            if (event === "editor-visible") visibleSeen = true;
            if (!finished) attemptRestore();
        });
    }
    document.addEventListener("editor-document-restoring", () => { if (visibleSeen) cancelPending("document-replaced"); });
    window.addEventListener("pagehide", capture);
    window.addEventListener("beforeunload", capture);
    window.EditorViewPosition = Object.freeze({ version: VERSION, flush: capture,
        state: () => ({ finished, result, scope: activeScope || initialScope, applying }) });
    attemptRestore();
})();
