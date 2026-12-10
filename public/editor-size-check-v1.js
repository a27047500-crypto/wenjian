/* 20261202 Font size consistency check.
 *
 * Lists paragraphs and tables whose user-set font size differs from the body
 * size of the document (e.g. one table set to 五号 while the rest is 小四), so
 * the author or reviewer notices before submitting / approving.
 *  - Editor: a small pill appears when there are differences; the panel lists
 *    them with "定位" and, when the file can be edited, "统一为正文字号"
 *    (runs the normal font size command, so undo and pagination still work).
 *  - Portal: editor-v34.html?doc=…&mode=view&sizecheck=1 in a hidden iframe
 *    posts the result to the parent ({ type: "editor-size-check" }).
 * Only sizes coming from inline styling count; sizes designed by the template
 * (titles, headers, badges) are ignored. Nothing is saved into the document.
 */
(() => {
    "use strict";
    if (window.__editorSizeCheckV1) return;
    window.__editorSizeCheckV1 = true;

    const params = new URLSearchParams(location.search);
    const PROBE_MODE = params.get("sizecheck") === "1";
    const MIN_CHARS = 4;
    const SIZE_NAMES = [
        [42, "初号"], [36, "小初"], [26, "一号"], [24, "小一"], [22, "二号"], [18, "小二"],
        [16, "三号"], [15, "小三"], [14, "四号"], [12, "小四"], [10.5, "五号"], [9, "小五"],
        [7.5, "六号"], [6.5, "小六"], [5.5, "七号"], [5, "八号"],
    ];
    // Ids of the editor's font size command (OFFICE_SIZE_POINTS).
    const SIZE_COMMAND_IDS = new Map([[8, "1"], [10.5, "2"], [12, "3"], [16, "4"], [22, "5"], [26, "6"], [42, "7"]]);
    const SKIP = [
        "#page-cover", ".page-header", ".page-footer", ".no-print", ".pagination-continuation-label",
        ".para-num", ".section-num", ".sipoc-step-badge", ".math-formula", ".math-formula-render",
        ".comment-badge", ".upload-zone", ".page-num-placeholder", "h1", "h2", "h3", "[hidden]",
        "#typography-schema-marker", ".cm-margin", "button", "select",
    ].join(",");

    const pt = (px) => Math.round(px * 0.75 * 2) / 2;
    function sizeName(points) {
        const hit = SIZE_NAMES.find(([value]) => Math.abs(value - points) < 0.26);
        return hit ? hit[1] : `${points}pt`;
    }

    function wrapper() {
        return document.getElementById("document-wrapper");
    }

    // Does an inline style (or <font size>) between the text and its page set the size?
    function inlineSized(element, page) {
        for (let node = element; node && node !== page; node = node.parentElement) {
            if (node.style?.fontSize || (node.tagName === "FONT" && node.hasAttribute("size"))) return true;
        }
        return false;
    }

    function groupOf(element) {
        const table = element.closest(".editable-table-wrapper, table");
        if (table) {
            const host = table.closest(".editable-table-wrapper") || table;
            const uid = host.getAttribute("data-uid") || table.getAttribute("data-uid");
            return { key: uid ? `table:${uid}` : host, kind: "table", node: host };
        }
        const block = element.closest(".para-block, .rich-block, .sipoc-step, [contenteditable]");
        return block ? { key: block, kind: "paragraph", node: block } : null;
    }

    function headingBefore(node) {
        const blocks = Array.from(wrapper().querySelectorAll(".para-block, .rich-block, h2.section-title"));
        let label = "";
        for (const block of blocks) {
            if (block === node || block.contains(node) || (node.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
            const number = block.querySelector(".para-num")?.textContent.trim();
            if (number || block.matches("h2")) label = `${number ? number + " " : ""}${(block.matches("h2") ? block : contentOf(block)).textContent.trim().slice(0, 18)}`;
        }
        return label;
    }

    function contentOf(block) {
        return block.querySelector(".rich-text-content")
            || block.querySelector(":is([contenteditable='true'], [data-editor-original-contenteditable='true']):not(.para-num)")
            || block;
    }

    function describe(group) {
        if (group.kind === "table") {
            const heading = headingBefore(group.node);
            const first = group.node.querySelector("td, th")?.textContent.trim().slice(0, 10) || "";
            return heading ? `${heading} · 表格` : `表格「${first}」`;
        }
        const number = group.node.querySelector?.(".para-num")?.textContent.trim();
        const text = contentOf(group.node).textContent.trim().slice(0, 18);
        return `${number ? number + " " : ""}${text}`;
    }

    function analyse() {
        const root = wrapper();
        if (!root) return { body: 0, issues: [] };
        const weights = new Map();
        const runs = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent.replace(/\s+/g, "");
            if (!text) continue;
            const element = node.parentElement;
            const page = element?.closest(".a4-page, .a4-page-landscape");
            if (!page || element.closest(SKIP)) continue;
            const size = pt(parseFloat(getComputedStyle(element).fontSize));
            if (!size) continue;
            weights.set(size, (weights.get(size) || 0) + text.length);
            runs.push({ element, page, size, chars: text.length });
        }
        // Compare like with like: dense tables are often set smaller on
        // purpose, so tables are measured against the usual table size and
        // paragraphs against the usual paragraph size of this document.
        const kindOf = (element) => (element.closest("table") ? "table" : "paragraph");
        const kindWeights = { table: new Map(), paragraph: new Map() };
        runs.forEach((run) => {
            run.kind = kindOf(run.element);
            const map = kindWeights[run.kind];
            map.set(run.size, (map.get(run.size) || 0) + run.chars);
        });
        const modeOf = (map) => {
            let size = 0;
            let most = 0;
            map.forEach((chars, value) => { if (chars > most) { most = chars; size = value; } });
            return size;
        };
        let body = modeOf(weights);
        const expected = {
            paragraph: modeOf(kindWeights.paragraph) || body,
            table: modeOf(kindWeights.table) || body,
        };
        const groups = new Map();
        runs.forEach((run) => {
            if (Math.abs(run.size - expected[run.kind]) < 0.26 || !inlineSized(run.element, run.page)) return;
            const group = groupOf(run.element);
            if (!group) return;
            let entry = groups.get(group.key);
            if (!entry) groups.set(group.key, entry = { ...group, expected: expected[run.kind], sizes: new Map(), elements: new Set(), chars: 0 });
            entry.sizes.set(run.size, (entry.sizes.get(run.size) || 0) + run.chars);
            entry.chars += run.chars;
            entry.elements.add(run.element);
        });
        const issues = [];
        groups.forEach((entry) => {
            if (entry.chars < MIN_CHARS) return;
            const size = [...entry.sizes.entries()].sort((a, b) => b[1] - a[1])[0][0];
            issues.push({
                label: describe(entry),
                kind: entry.kind,
                size,
                sizeName: sizeName(size),
                expected: entry.expected,
                expectedName: sizeName(entry.expected),
                chars: entry.chars,
                node: entry.node,
                elements: [...entry.elements],
            });
        });
        issues.sort((a, b) => (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
        return { body, bodyName: sizeName(body), expected, issues };
    }

    // ---- Portal probe -------------------------------------------------------
    if (PROBE_MODE) {
        const report = () => {
            const result = analyse();
            window.parent?.postMessage({
                type: "editor-size-check",
                doc: params.get("doc") || "",
                body: result.body,
                bodyName: result.bodyName,
                issues: result.issues.map(({ label, kind, size, sizeName: name, expected: want, expectedName, chars }) => ({ label, kind, size, sizeName: name, expected: want, expectedName, chars })),
            }, location.origin);
        };
        // Sizes do not depend on pagination: report as soon as the content is in place.
        let reported = false;
        const once = () => {
            if (reported) return;
            reported = true;
            Promise.resolve(document.fonts?.ready).catch(() => {}).then(() => window.setTimeout(report, 200));
        };
        document.addEventListener("editor-document-ready", once, { once: true });
        const waitReady = () => {
            if (reported) return;
            if (document.documentElement.dataset.editorDocumentState === "ready") { once(); return; }
            window.setTimeout(waitReady, 250);
        };
        waitReady();
        return;
    }

    // ---- Editor UI ----------------------------------------------------------
    let current = { body: 0, issues: [] };
    let pill = null;
    let panel = null;
    let timer = 0;

    function injectStyles() {
        const style = document.createElement("style");
        style.id = "editor-size-check-style";
        style.textContent = `
#size-check-pill { position: fixed; left: 20px; bottom: 20px; z-index: 160; display: none; align-items: center; gap: 6px;
  padding: 7px 12px; border: 0; border-radius: 999px; background: rgba(255,255,255,.96); color: #1d1d1f;
  box-shadow: 0 6px 24px rgba(15,23,42,.14), 0 0 0 1px rgba(15,23,42,.06); font: 500 12px/1.2 var(--file-platform-font-prefix,) -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; cursor: pointer; }
#size-check-pill.visible { display: inline-flex; }
#size-check-pill i { width: 7px; height: 7px; border-radius: 50%; background: #ff9f0a; }
#size-check-panel { position: fixed; left: 20px; bottom: 62px; z-index: 161; width: 340px; max-height: 60vh; display: none; flex-direction: column;
  border-radius: 14px; background: #fff; box-shadow: 0 18px 50px rgba(15,23,42,.18), 0 0 0 1px rgba(15,23,42,.06); overflow: hidden;
  font: 400 12px/1.5 var(--file-platform-font-prefix,) -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; color: #1d1d1f; }
#size-check-panel.open { display: flex; }
#size-check-panel header { padding: 14px 16px 10px; border-bottom: 1px solid #f0f0f3; }
#size-check-panel header strong { display: block; font-size: 14px; font-weight: 600; }
#size-check-panel header span { color: #6e6e73; }
#size-check-panel ul { margin: 0; padding: 6px 8px; list-style: none; overflow-y: auto; }
#size-check-panel li { display: flex; align-items: center; gap: 8px; padding: 8px; border-radius: 10px; }
#size-check-panel li:hover { background: #f5f5f7; }
#size-check-panel li div { flex: 1 1 auto; min-width: 0; }
#size-check-panel li b { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 500; }
#size-check-panel li small { color: #b45309; }
#size-check-panel button { flex: none; border: 0; border-radius: 8px; padding: 4px 10px; background: #f2f2f7; color: #1d1d1f; font: inherit; font-weight: 500; cursor: pointer; }
#size-check-panel button:hover { background: #e5e5ea; }
#size-check-panel button.primary { background: #007aff; color: #fff; }
#size-check-panel button.primary:hover { background: #0071eb; }
#size-check-panel footer { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px 14px; border-top: 1px solid #f0f0f3; }
.size-check-flash { z-index: 159; border: 2px solid #ff9f0a; border-radius: 6px; pointer-events: none; box-shadow: 0 0 0 4px rgba(255,159,10,.18); }
@media print { #size-check-pill, #size-check-panel { display: none !important; } }`;
        document.head.appendChild(style);
    }

    function canFix() {
        return typeof window.formatText === "function" && window.editorCanModifyDocument?.() !== false;
    }

    function render() {
        const count = current.issues.length;
        pill.classList.toggle("visible", count > 0);
        pill.innerHTML = `<i></i>字号不一致 · ${count} 处`;
        if (!count) panel.classList.remove("open");
        if (!panel.classList.contains("open")) return;
        const fixable = canFix();
        panel.innerHTML = `
<header><strong>字号检查</strong><span>以下内容的字号与文件中同类内容不同</span></header>
<ul>${current.issues.map((issue, index) => `
  <li><div><b>${escapeHtml(issue.label)}</b><small>${issue.sizeName}，同类${issue.kind === "table" ? "表格" : "正文"}为${issue.expectedName}</small></div>
  <button type="button" data-locate="${index}">定位</button>
  ${fixable && SIZE_COMMAND_IDS.has(issue.expected) ? `<button type="button" class="primary" data-fix="${index}">改为${issue.expectedName}</button>` : ""}</li>`).join("")}</ul>
<footer>${fixable && count > 1 ? `<button type="button" class="primary" data-fix-all>全部统一</button>` : ""}<button type="button" data-close>关闭</button></footer>`;
    }

    function escapeHtml(value) {
        return String(value).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char]));
    }

    function locate(issue) {
        const target = issue.elements.find((element) => element.isConnected) || issue.node;
        target.scrollIntoView({ block: "center", behavior: "smooth" });
        // Highlight with an overlay outside the document, so pagination and
        // saving never see it.
        const flashTarget = issue.node.isConnected ? issue.node : target;
        window.setTimeout(() => {
            const rect = flashTarget.getBoundingClientRect();
            const zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
            const box = document.createElement("div");
            box.className = "size-check-flash no-print";
            box.style.cssText = `position:fixed;left:${rect.left / zoom - 3}px;top:${rect.top / zoom - 3}px;width:${rect.width / zoom + 6}px;height:${rect.height / zoom + 6}px;`;
            document.body.appendChild(box);
            window.setTimeout(() => box.remove(), 1600);
        }, 450);
    }

    // Uses the editor's own font size command so undo, pagination and the
    // explicit-typography marking behave exactly like a manual change.
    function fix(issue) {
        const id = SIZE_COMMAND_IDS.get(issue.expected);
        if (!id) return;
        document.querySelectorAll("#document-wrapper .cell-selected").forEach((cell) => cell.classList.remove("cell-selected"));
        if (issue.kind === "table") {
            const cells = new Set();
            issue.elements.forEach((element) => {
                const cell = element.closest("td, th");
                if (cell) cells.add(cell);
            });
            const list = [...cells];
            if (list.length === 1) {
                const range = document.createRange();
                range.selectNodeContents(list[0]);
                const selection = getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
            } else {
                list.forEach((cell) => cell.classList.add("cell-selected"));
            }
            window.formatText("fontSize", id);
            list.forEach((cell) => cell.classList.remove("cell-selected"));
        } else {
            const editable = issue.node.matches?.("[contenteditable]") ? issue.node
                : issue.node.querySelector(".rich-text-content, [contenteditable='true']") || issue.node;
            editable.focus?.({ preventScroll: true });
            const range = document.createRange();
            range.selectNodeContents(editable);
            const selection = getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            window.formatText("fontSize", id);
            selection.removeAllRanges();
        }
    }

    function refresh() {
        current = analyse();
        render();
        document.documentElement.dataset.sizeCheckIssues = String(current.issues.length);
    }

    function schedule(delay = 900) {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
            if (document.documentElement.dataset.paginationState === "working") return schedule(600);
            try { refresh(); } catch (error) { document.documentElement.dataset.sizeCheckError = String(error?.message || error); }
        }, delay);
    }

    function install() {
        injectStyles();
        pill = document.createElement("button");
        pill.type = "button";
        pill.id = "size-check-pill";
        pill.className = "no-print";
        pill.title = "查看字号与正文不一致的内容";
        panel = document.createElement("section");
        panel.id = "size-check-panel";
        panel.className = "no-print";
        document.body.append(pill, panel);
        pill.addEventListener("click", () => {
            refresh();
            panel.classList.toggle("open");
            render();
        });
        panel.addEventListener("mousedown", (event) => event.preventDefault());
        panel.addEventListener("click", (event) => {
            const button = event.target.closest("button");
            if (!button) return;
            if (button.hasAttribute("data-close")) { panel.classList.remove("open"); return; }
            if (button.dataset.locate) { locate(current.issues[+button.dataset.locate]); return; }
            if (button.dataset.fix) { fix(current.issues[+button.dataset.fix]); schedule(400); return; }
            if (button.hasAttribute("data-fix-all")) {
                [...current.issues].reverse().forEach(fix);
                schedule(400);
            }
        });
        new MutationObserver(() => {
            if (document.documentElement.dataset.paginationState === "ready") schedule();
        }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-pagination-state", "data-editor-document-state"] });
        const root = wrapper();
        if (root) new MutationObserver(() => schedule(1500)).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style", "size"] });
        schedule(1500);
    }

    window.editorSizeCheck = { analyse, refresh };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true });
    else install();
})();
