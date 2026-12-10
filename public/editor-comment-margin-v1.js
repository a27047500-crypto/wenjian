/* 20261201 Word-style margin comments.
 *
 * Reuses the existing comment panel (#comment-panel), its data, cards and
 * actions. On wide screens the panel becomes a column beside the paper and
 * every card is placed next to the text it refers to; cards never overlap and
 * the active card is joined to its text by a dashed leader line.
 * Narrow screens keep the original side/bottom panel. Nothing here is saved
 * into the document: the column and the leader layer live outside
 * #document-wrapper. Styling follows the workbench (iOS) look.
 */
(() => {
    "use strict";
    if (window.__editorCommentMarginV1) return;
    window.__editorCommentMarginV1 = true;

    const COLUMN_WIDTH = 296;
    const COLUMN_GAP = 28;
    const CARD_GAP = 10;
    const SIDE_PADDING = 24;
    const MODE_CLASS = "comment-margin-mode";

    let activeCid = "";
    let layoutFrame = 0;
    let mutationTimer = 0;
    let autoOpened = false;
    let userClosed = false;

    const $ = (id) => document.getElementById(id);
    const panel = () => $("comment-panel");
    const list = () => $("comment-panel-list");
    const wrapper = () => $("document-wrapper");
    const pages = () => Array.from(document.querySelectorAll("#document-wrapper > :is(.a4-page, .a4-page-landscape)"));

    function injectStyles() {
        if ($("editor-comment-margin-style")) return;
        const style = document.createElement("style");
        style.id = "editor-comment-margin-style";
        style.textContent = `
body.${MODE_CLASS}.comment-panel-open { padding-right: 0 !important; padding-bottom: 0 !important; }
body.${MODE_CLASS}.comment-panel-open #document-wrapper { overflow-x: visible; }
body.${MODE_CLASS}.comment-panel-open #document-wrapper > :is(.a4-page, .a4-page-landscape) {
  margin-left: max(${SIDE_PADDING}px, calc((100% - var(--comment-paper-width, 210mm) - ${COLUMN_WIDTH + COLUMN_GAP}px) / 2)) !important;
}
body.${MODE_CLASS} #comment-panel {
  zoom: var(--editor-document-zoom, 1);
  position: absolute !important; right: auto !important; bottom: auto !important; transform: none !important;
  width: ${COLUMN_WIDTH}px !important; max-height: none !important; display: block;
  background: transparent; border: 0; box-shadow: none; z-index: 60; overflow: visible;
  font-family: var(--file-platform-font-prefix,) -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
}
body.${MODE_CLASS} #comment-panel:not(.open) { display: none; }
body.${MODE_CLASS} #comment-panel-header { display: none !important; }
body.${MODE_CLASS} #comment-panel-list { position: relative; display: block; overflow: visible; padding: 0; }
body.${MODE_CLASS} #comment-panel-list > :not(.comment-card) { display: none; }
body.${MODE_CLASS} .comment-card {
  position: absolute; left: 0; right: 0; margin: 0; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 12px;
  background: #fff; box-shadow: 0 1px 2px rgba(15,23,42,.04), 0 4px 16px rgba(15,23,42,.06);
  transition: top .18s ease, box-shadow .15s ease, border-color .15s ease, transform .15s ease;
}
body.${MODE_CLASS} .comment-card.cm-active, body.${MODE_CLASS} .comment-card.comment-focus {
  border-color: #007aff; box-shadow: 0 0 0 3px rgba(0,122,255,.14), 0 8px 24px rgba(15,23,42,.10); transform: translateX(-4px); z-index: 1;
}
body.${MODE_CLASS} .comment-card.resolved { background: #fbfbfd; opacity: .72; }
body.${MODE_CLASS} .comment-card .cc-avatar { background: #007aff; width: 20px; height: 20px; font-size: 11px; }
body.${MODE_CLASS} .comment-card.resolved .cc-avatar { background: #34c759; }
body.${MODE_CLASS} .comment-card .cc-author { color: #1d1d1f; font-size: 12px; }
body.${MODE_CLASS} .comment-card .cc-time { color: #8e8e93; font-size: 11px; }
body.${MODE_CLASS} .comment-card .cc-header + div[style*="fef9c3"] {
  color: #3c3c43 !important; background: #f2f2f7 !important; border-left: 2px solid #007aff; border-radius: 4px !important; padding: 3px 8px !important;
}
body.${MODE_CLASS} .comment-card :is(.cc-text, .cc-reply-text) {
  font-family: var(--cm-doc-font, inherit) !important; color: var(--cm-doc-color, #000) !important;
  font-weight: 400 !important; font-size: 13px; line-height: 1.6; margin-bottom: 8px;
}
body.${MODE_CLASS} .comment-card .cc-header + div[style*="fef9c3"] { font-family: var(--cm-doc-font, inherit) !important; font-weight: 400 !important; }
body.${MODE_CLASS} .comment-card .cc-replies { margin: 6px 0 8px; padding-left: 10px; border-left: 2px solid #e5e5ea; }
body.${MODE_CLASS} .comment-card .cc-reply-item { background: transparent; border: 0; padding: 2px 0; }
body.${MODE_CLASS} .comment-card .cc-btns { gap: 2px; margin: 0 -4px -2px; }
body.${MODE_CLASS} .comment-card .cc-btn {
  border: 0 !important; background: transparent !important; color: #007aff !important; font-weight: 500; font-size: 11.5px; padding: 2px 6px; border-radius: 6px;
}
body.${MODE_CLASS} .comment-card .cc-btn:hover { background: #eaf4ff !important; }
body.${MODE_CLASS} .comment-card .cc-btn.cc-delete { color: #ff3b30 !important; margin-left: auto; }
body.${MODE_CLASS} .comment-card .cc-btn.cc-delete:hover { background: #fff1f0 !important; }
body.${MODE_CLASS} .comment-card span.cc-btn { color: #8e8e93 !important; }
body.${MODE_CLASS} #comment-input-popup {
  position: absolute !important; left: 0; right: 0; z-index: 4; width: auto; max-height: none;
  border: 1px solid #007aff; border-radius: 12px; background: #fff; box-shadow: 0 0 0 3px rgba(0,122,255,.14), 0 10px 30px rgba(15,23,42,.14);
}
body.${MODE_CLASS} #comment-input-popup .ci-submit { background: #007aff; border-radius: 8px; }
body.${MODE_CLASS} #comment-input-popup .ci-submit:hover { background: #0071eb; }
body.${MODE_CLASS} #comment-input-popup :is(input, textarea):focus { border-color: #007aff; box-shadow: 0 0 0 3px rgba(0,122,255,.15); }
body.${MODE_CLASS} #document-wrapper .comment-anchor { border-bottom-color: #ffcc00; background: rgba(255,204,0,.12); color: inherit !important; font-weight: inherit !important; }
body.${MODE_CLASS} #document-wrapper .comment-anchor.cm-active, body.${MODE_CLASS} #document-wrapper .comment-anchor.comment-focus { border-bottom-color: #007aff; background: rgba(0,122,255,.12); }
[data-office-action="comment-list"].cm-toggle-on { color: #007aff !important; background: #eaf4ff !important; border-color: transparent !important; }
#comment-margin-links { position: absolute; left: 0; top: 0; pointer-events: none; z-index: 55; overflow: visible; }
#comment-margin-links path { fill: none; stroke: #007aff; stroke-width: 1.2; stroke-dasharray: 3 3; }
#comment-margin-links circle { fill: #007aff; }
body:not(.${MODE_CLASS}) #comment-margin-links { display: none; }
@media print {
  #comment-margin-links { display: none !important; }
  /* Exported PDF: commented text prints exactly like the surrounding body text. */
  .comment-anchor, .comment-anchor.cm-active, .comment-anchor.comment-focus {
    background: transparent !important; border-bottom: 0 !important; box-shadow: none !important; text-decoration: none !important;
  }
}
`;
        document.head.appendChild(style);
    }

    function layoutZoom(element) {
        const rect = element.getBoundingClientRect();
        return element.offsetWidth ? rect.width / element.offsetWidth || 1 : 1;
    }

    function widestPaper() {
        return Math.max(0, ...pages().map((page) => page.offsetWidth));
    }

    function fitsMargin() {
        const docWrapper = wrapper();
        if (!docWrapper || !pages().length) return false;
        // The legacy side panel pads <body> while open; that space is ours.
        const bodyPadding = document.body.classList.contains(MODE_CLASS)
            ? 0
            : parseFloat(getComputedStyle(document.body).paddingRight) || 0;
        return docWrapper.clientWidth + bodyPadding >= widestPaper() + COLUMN_GAP + COLUMN_WIDTH + SIDE_PADDING * 2;
    }

    function panelIsOpen() {
        return Boolean(panel()?.classList.contains("open"));
    }

    function syncMode() {
        const want = panelIsOpen() && fitsMargin();
        document.body.classList.toggle(MODE_CLASS, want);
        if (!want) {
            const commentPanel = panel();
            commentPanel?.style.removeProperty("left");
            commentPanel?.style.removeProperty("top");
            commentPanel?.style.removeProperty("height");
            list()?.style.removeProperty("height");
            list()?.querySelectorAll(".comment-card").forEach((card) => card.style.removeProperty("top"));
            const popup = $("comment-input-popup");
            popup?.style.removeProperty("top");
            clearLinks();
        }
        return want;
    }

    function anchorFor(cid) {
        const anchors = Array.from(document.querySelectorAll(`#document-wrapper .comment-anchor[data-cid="${CSS.escape(String(cid))}"]`));
        return anchors.find((anchor) => anchor.textContent.replace(/[\s​]/g, "")) || anchors[0] || null;
    }

    function draftReferenceRect() {
        const highlight = window.CSS?.highlights?.get?.("comment-draft-reference");
        if (!highlight) return null;
        for (const range of highlight) {
            const rect = range.getBoundingClientRect?.();
            if (rect && (rect.width || rect.height)) return rect;
        }
        return null;
    }

    function scheduleLayout() {
        if (layoutFrame) return;
        layoutFrame = window.requestAnimationFrame(() => {
            layoutFrame = 0;
            layout();
        });
    }

    // Rendered scale of an element (root zoom x its own zoom). Lengths set on
    // the element are multiplied by this factor on screen.
    function renderedScale(element) {
        const rect = element.getBoundingClientRect();
        return element.offsetWidth ? rect.width / element.offsetWidth || 1 : 1;
    }

    // Move an absolutely positioned element so its box starts at the given
    // viewport point. Measuring and correcting works for any mix of root zoom,
    // document zoom and scrolling.
    function placeAt(element, visualLeft, visualTop, scale) {
        const rect = element.getBoundingClientRect();
        const currentLeft = parseFloat(element.style.left) || 0;
        const currentTop = parseFloat(element.style.top) || 0;
        element.style.setProperty("left", `${currentLeft + (visualLeft - rect.left) / scale}px`, "important");
        element.style.setProperty("top", `${currentTop + (visualTop - rect.top) / scale}px`, "important");
    }

    function syncDocumentTypography(commentPanel) {
        const sample = document.querySelector("#document-wrapper :is(.rich-text-content, .para-text, td)[contenteditable='true']");
        if (!sample) return;
        const style = getComputedStyle(sample);
        commentPanel.style.setProperty("--cm-doc-font", style.fontFamily);
        commentPanel.style.setProperty("--cm-doc-color", style.color);
    }

    function layout() {
        if (!syncMode()) return;
        const docWrapper = wrapper();
        const commentPanel = panel();
        const cardList = list();
        if (!docWrapper || !commentPanel || !cardList) return;
        syncDocumentTypography(commentPanel);
        const wrapperRect = docWrapper.getBoundingClientRect();
        const paperRightVisual = Math.max(...pages().map((page) => page.getBoundingClientRect().right));
        // The column carries the document zoom, so it scales with the paper.
        const scale = renderedScale(commentPanel);
        commentPanel.style.setProperty("height", `${wrapperRect.height / scale}px`, "important");
        placeAt(commentPanel, paperRightVisual + COLUMN_GAP * scale, wrapperRect.top, scale);

        const listRect = cardList.getBoundingClientRect();
        const floor = Array.from(cardList.children)
            .filter((child) => !child.classList.contains("comment-card") && child.offsetParent)
            .reduce((sum, child) => sum + child.offsetHeight + 8, 0);
        const items = Array.from(cardList.querySelectorAll(".comment-card")).map((card) => {
            const anchor = anchorFor(card.dataset.cid);
            const rect = anchor?.getBoundingClientRect();
            const y = rect && (rect.width || rect.height) ? (rect.top - listRect.top) / scale - 6 : Infinity;
            return { card, cid: card.dataset.cid, y, height: card.offsetHeight };
        });
        items.sort((left, right) => left.y - right.y);

        // Pass 1: natural positions pushed down so cards never overlap.
        let cursor = floor;
        items.forEach((item) => {
            item.top = Number.isFinite(item.y) ? Math.max(item.y, cursor) : cursor;
            cursor = item.top + item.height + CARD_GAP;
        });
        // Pass 2: the active card sits exactly beside its text; earlier cards
        // move up (never above the floor) and later cards move down.
        const activeIndex = items.findIndex((item) => item.cid === activeCid && Number.isFinite(item.y));
        if (activeIndex >= 0) {
            const active = items[activeIndex];
            active.top = Math.max(floor, active.y);
            for (let index = activeIndex - 1; index >= 0; index -= 1) {
                const next = items[index + 1];
                items[index].top = Math.min(items[index].top, next.top - items[index].height - CARD_GAP);
            }
            const overflow = floor - (items[0]?.top ?? floor);
            if (overflow > 0) items.slice(0, activeIndex + 1).forEach((item) => { item.top += overflow; });
            for (let index = activeIndex + 1; index < items.length; index += 1) {
                const previous = items[index - 1];
                items[index].top = Math.max(
                    Number.isFinite(items[index].y) ? items[index].y : 0,
                    previous.top + previous.height + CARD_GAP
                );
            }
        }
        items.forEach((item) => { item.card.style.top = `${Math.round(item.top)}px`; });
        const last = items.at(-1);
        cardList.style.height = `${Math.max(floor, last ? last.top + last.height : 0)}px`;

        const popup = $("comment-input-popup");
        if (popup && popup.style.display === "block") {
            const panelRect = commentPanel.getBoundingClientRect();
            const reference = draftReferenceRect();
            const top = reference ? (reference.top - panelRect.top) / scale - 6 : (120 - panelRect.top) / scale;
            popup.style.top = `${Math.max(0, Math.round(top))}px`;
        }
        drawLinks(items, scale, paperRightVisual);
    }

    function linkLayer() {
        let svg = $("comment-margin-links");
        if (!svg) {
            svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.id = "comment-margin-links";
            svg.classList.add("no-print");
            svg.setAttribute("aria-hidden", "true");
            document.body.appendChild(svg);
        }
        return svg;
    }

    function clearLinks() {
        const svg = $("comment-margin-links");
        if (svg) svg.replaceChildren();
    }

    function drawLinks(items, scale, paperRightVisual) {
        const svg = linkLayer();
        const docWrapper = wrapper();
        const wrapperRect = docWrapper.getBoundingClientRect();
        const panelRect = panel().getBoundingClientRect();
        // The leader layer is drawn in root-zoom units only.
        svg.setAttribute("width", String(Math.max(1, Math.round((panelRect.left - wrapperRect.left) / layoutZoom(document.body) + 12))));
        svg.setAttribute("height", String(Math.max(1, Math.round(wrapperRect.height / layoutZoom(document.body)))));
        svg.style.width = `${svg.getAttribute("width")}px`;
        svg.style.height = `${svg.getAttribute("height")}px`;
        const svgScale = layoutZoom(document.body); // SVG has no offsetWidth; it only carries the root zoom.
        placeAt(svg, wrapperRect.left, wrapperRect.top, svgScale);
        svg.replaceChildren();
        const item = items.find((entry) => entry.cid === activeCid && Number.isFinite(entry.y));
        if (!item) return;
        const anchor = anchorFor(item.cid);
        const rects = anchor ? Array.from(anchor.getClientRects()).filter((rect) => rect.width) : [];
        const rect = rects.at(-1);
        // Use the card's settled position (its top animates), not its current rect.
        const listRect = list().getBoundingClientRect();
        if (!rect || !listRect.width) return;
        const box = svg.getBoundingClientRect();
        const x = (value) => (value - box.left) / svgScale;
        const y = (value) => (value - box.top) / svgScale;
        const startX = x(rect.right + 2);
        const startY = y(rect.bottom - 1);
        const elbowX = x(paperRightVisual + 10 * scale);
        const endX = x(listRect.left - 4 * scale - 2); // active card shifts 4px left
        const endY = y(listRect.top + (item.top + 16) * scale);
        const path = document.createElementNS(svg.namespaceURI, "path");
        path.setAttribute("d", `M${startX},${startY} H${elbowX} L${endX},${endY}`);
        const dot = document.createElementNS(svg.namespaceURI, "circle");
        dot.setAttribute("cx", String(startX));
        dot.setAttribute("cy", String(startY));
        dot.setAttribute("r", "2");
        svg.append(path, dot);
    }

    function setActive(cid) {
        const next = String(cid || "");
        if (next === activeCid) return;
        document.querySelectorAll(".comment-card.cm-active, .comment-anchor.cm-active").forEach((element) => element.classList.remove("cm-active"));
        activeCid = next;
        if (activeCid) {
            document.querySelector(`.comment-card[data-cid="${CSS.escape(activeCid)}"]`)?.classList.add("cm-active");
            document.querySelectorAll(`#document-wrapper .comment-anchor[data-cid="${CSS.escape(activeCid)}"]`).forEach((anchor) => anchor.classList.add("cm-active"));
        }
        scheduleLayout();
    }

    function wrapCommentApi() {
        const originalRender = window.renderCommentPanel;
        if (typeof originalRender === "function" && !originalRender.__marginWrapped) {
            const render = function (...args) {
                const result = originalRender.apply(this, args);
                if (activeCid) document.querySelector(`.comment-card[data-cid="${CSS.escape(activeCid)}"]`)?.classList.add("cm-active");
                scheduleLayout();
                return result;
            };
            render.__marginWrapped = true;
            window.renderCommentPanel = render;
        }
        const originalOpen = window.openCommentPanel;
        if (typeof originalOpen === "function" && !originalOpen.__marginWrapped) {
            const open = function (...args) {
                userClosed = false;
                const result = originalOpen.apply(this, args);
                scheduleLayout();
                return result;
            };
            open.__marginWrapped = true;
            window.openCommentPanel = open;
        }
        const originalClose = window.closeCommentPanel;
        if (typeof originalClose === "function" && !originalClose.__marginWrapped) {
            const close = function (...args) {
                userClosed = true;
                const result = originalClose.apply(this, args);
                setActive("");
                syncMode();
                return result;
            };
            close.__marginWrapped = true;
            window.closeCommentPanel = close;
        }
        const originalCompose = window.showCommentInputPopup;
        if (typeof originalCompose === "function" && !originalCompose.__marginWrapped) {
            const compose = function (...args) {
                // A new comment is being written: no existing card stays linked.
                setActive("");
                return originalCompose.apply(this, args);
            };
            compose.__marginWrapped = true;
            window.showCommentInputPopup = compose;
        }
        const originalFocus = window.focusComment;
        if (typeof originalFocus === "function" && !originalFocus.__marginWrapped) {
            const focus = function (cid, ...args) {
                setActive(cid);
                return originalFocus.call(this, cid, ...args);
            };
            focus.__marginWrapped = true;
            window.focusComment = focus;
        }
    }

    function documentHasComments() {
        try {
            return JSON.parse($("comment-store")?.textContent || "[]").length > 0;
        } catch {
            return false;
        }
    }

    function maybeAutoOpen() {
        if (autoOpened || userClosed || panelIsOpen()) return;
        if (document.documentElement.dataset.editorDocumentState !== "ready") return;
        if (!documentHasComments() || !fitsMargin()) return;
        autoOpened = true;
        window.openCommentPanel?.();
    }

    function installEvents() {
        const cardList = list();
        cardList?.addEventListener("mouseover", (event) => {
            const card = event.target.closest?.(".comment-card");
            if (card && document.body.classList.contains(MODE_CLASS) && !document.body.classList.contains("comment-composing")) setActive(card.dataset.cid);
        });
        cardList?.addEventListener("focusin", (event) => {
            const card = event.target.closest?.(".comment-card");
            if (card) setActive(card.dataset.cid);
        });
        document.addEventListener("click", (event) => {
            if (!document.body.classList.contains(MODE_CLASS)) return;
            const anchor = event.target.closest?.("#document-wrapper .comment-anchor[data-cid]");
            if (anchor) {
                setActive(anchor.dataset.cid);
                return;
            }
            if (!event.target.closest?.("#comment-panel")) setActive("");
        }, true);
        window.addEventListener("resize", scheduleLayout);
        // Ctrl+wheel zooms only the document; re-anchor once the zoom has applied.
        document.addEventListener("editor-document-zoom", () => {
            scheduleLayout();
            window.setTimeout(scheduleLayout, 120);
        });
        document.addEventListener("pagination-v2:complete", () => {
            scheduleLayout();
            maybeAutoOpen();
        });
        document.fonts?.ready?.then(scheduleLayout);
        const docWrapper = wrapper();
        if (docWrapper) {
            new ResizeObserver(scheduleLayout).observe(docWrapper);
            new MutationObserver(() => {
                window.clearTimeout(mutationTimer);
                mutationTimer = window.setTimeout(scheduleLayout, 120);
            }).observe(docWrapper, { childList: true, subtree: true, characterData: true });
        }
        if (cardList) new MutationObserver(scheduleLayout).observe(cardList, { childList: true });
        const popup = $("comment-input-popup");
        if (popup) new MutationObserver(scheduleLayout).observe(popup, { attributes: true, attributeFilter: ["style"] });
        new MutationObserver(() => {
            scheduleLayout();
            maybeAutoOpen();
        }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-editor-document-state"] });
        const commentPanel = panel();
        const syncToggle = () => {
            const open = panelIsOpen();
            document.querySelectorAll('[data-office-action="comment-list"]').forEach((button) => {
                button.classList.toggle("cm-toggle-on", open);
                button.setAttribute("aria-pressed", String(open));
                button.title = open ? "隐藏批注" : "显示批注";
            });
        };
        if (commentPanel) new MutationObserver(() => { syncToggle(); scheduleLayout(); }).observe(commentPanel, { attributes: true, attributeFilter: ["class"] });
        syncToggle();
    }

    function init() {
        if (!panel() || !wrapper()) return;
        injectStyles();
        wrapCommentApi();
        installEvents();
        scheduleLayout();
        window.setTimeout(maybeAutoOpen, 800);
        window.editorCommentMargin = { layout: scheduleLayout, setActive, fitsMargin };
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
    else init();
})();
