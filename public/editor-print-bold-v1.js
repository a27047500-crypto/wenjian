/* 20261201 Bold text in printed / exported PDF.
 *
 * Windows ships SimSun (宋体), FangSong and KaiTi without a bold face. On
 * screen Chrome synthesises the bold, but Chrome on Windows drops that
 * synthetic bold when printing / saving as PDF, so bold body text prints as
 * regular text. Just before printing, bold text set in such a font gets a
 * thin same-colour shadow that reproduces the bold; everything is removed
 * again after printing. Nothing is saved into the document.
 */
(() => {
    "use strict";
    if (window.__editorPrintBoldV1) return;
    window.__editorPrintBoldV1 = true;

    const BOLD_CLASS = "print-faux-bold";
    const PLAIN_CLASS = "print-faux-bold-off";
    // Families that Windows installs without a bold face.
    const NO_BOLD_FAMILIES = new Set([
        "simsun", "宋体", "nsimsun", "新宋体", "fangsong", "仿宋", "fangsong_gb2312", "仿宋_gb2312",
        "kaiti", "楷体", "kaiti_gb2312", "楷体_gb2312", "simsun-extb",
    ]);
    // On Chinese Windows the generic "serif" family is SimSun as well.
    NO_BOLD_FAMILIES.add("serif");
    const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui",
        "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong"]);
    const NUMBER_BOLD_CLASS = "para-num-follow-bold";
    const installedCache = new Map();
    let probe = null;

    let applied = false;

    function needsFix() {
        if (window.__forcePrintBoldFix) return true; // test hook
        return /Windows/i.test(navigator.userAgent || "");
    }

    // Canvas width comparison: a family that is not installed renders with
    // the fallback and measures exactly like it.
    function isInstalled(family) {
        if (installedCache.has(family)) return installedCache.get(family);
        probe ||= document.createElement("canvas").getContext("2d");
        const sample = "mmmmmmmmmmlli测试中文字体WWW0123";
        let found = false;
        for (const base of ["monospace", "serif", "sans-serif"]) {
            probe.font = `72px ${base}`;
            const fallback = probe.measureText(sample).width;
            probe.font = `72px "${family.replace(/"/g, "")}", ${base}`;
            if (probe.measureText(sample).width !== fallback) { found = true; break; }
        }
        installedCache.set(family, found);
        return found;
    }

    // The family the browser actually renders with: the first installed (or
    // web-loaded) family of the stack, or the generic family it ends with.
    function effectiveFamily(style) {
        const families = String(style.fontFamily || "").split(",").map((item) => item.trim().replace(/^["']|["']$/g, ""));
        for (const family of families) {
            const key = family.toLowerCase();
            if (!key) continue;
            if (GENERIC_FAMILIES.has(key)) return key;
            if (NO_BOLD_FAMILIES.has(key)) return key;
            if (document.fonts?.check?.(`12px "${family}"`) && [...document.fonts].some((face) => face.family.replace(/"/g, "") === family && face.status === "loaded")) return key;
            if (isInstalled(family)) return key;
        }
        return "";
    }

    function firstFamily(style) {
        return effectiveFamily(style);
    }

    function ownText(element) {
        return Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    }

    // Word behaviour: when every character of a numbered paragraph is bold,
    // its (generated) number is bold too. Display only; never saved.
    function syncNumberBold() {
        document.querySelectorAll("#document-wrapper .para-num").forEach((number) => {
            const block = number.closest(".para-block, .rich-block");
            const content = block && Array.from(block.querySelectorAll(".rich-text-content, .para-text, [contenteditable='true']"))
                .find((element) => !element.contains(number) && !number.contains(element) && element.textContent.trim());
            let allBold = false;
            if (content) {
                const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
                let seen = 0;
                allBold = true;
                for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                    if (!node.textContent.trim()) continue;
                    seen += 1;
                    if (!isBold(getComputedStyle(node.parentElement))) { allBold = false; break; }
                }
                if (!seen) allBold = false;
            }
            number.classList.toggle(NUMBER_BOLD_CLASS, allBold);
        });
    }

    function isBold(style) {
        const weight = style.fontWeight === "bold" ? 700 : Number(style.fontWeight) || 400;
        return weight >= 600;
    }

    function injectStyles() {
        if (document.getElementById("editor-print-bold-style")) return;
        const style = document.createElement("style");
        style.id = "editor-print-bold-style";
        style.textContent = `
#document-wrapper .para-num.${NUMBER_BOLD_CLASS} { font-weight: 700; }
@media print {
  .${BOLD_CLASS} {
    text-shadow: .25px 0 0 currentColor, -.25px 0 0 currentColor, 0 .15px 0 currentColor !important;
  }
  .${PLAIN_CLASS} { text-shadow: none !important; }
}`;
        document.head.appendChild(style);
    }

    function apply() {
        if (applied || !needsFix()) return;
        applied = true;
        syncNumberBold();
        const marked = [];
        document.querySelectorAll("#document-wrapper *").forEach((element) => {
            if (!ownText(element)) return;
            const style = getComputedStyle(element);
            if (!isBold(style) || !NO_BOLD_FAMILIES.has(firstFamily(style))) return;
            if (element.parentElement?.closest(`.${BOLD_CLASS}`)) return; // inherited already
            element.classList.add(BOLD_CLASS);
            marked.push(element);
        });
        // text-shadow inherits: switch it off again inside a bold run for
        // descendants that are explicitly regular weight or in another font.
        marked.forEach((element) => {
            element.querySelectorAll("*").forEach((child) => {
                const style = getComputedStyle(child);
                if (!isBold(style) || !NO_BOLD_FAMILIES.has(firstFamily(style))) child.classList.add(PLAIN_CLASS);
            });
        });
        document.documentElement.dataset.printBoldFix = String(marked.length);
    }

    function cleanup() {
        if (!applied) return;
        applied = false;
        document.querySelectorAll(`.${BOLD_CLASS}, .${PLAIN_CLASS}`).forEach((element) => {
            element.classList.remove(BOLD_CLASS, PLAIN_CLASS);
            if (!element.getAttribute("class")) element.removeAttribute("class");
        });
        delete document.documentElement.dataset.printBoldFix;
    }

    injectStyles();
    let numberTimer = 0;
    const scheduleNumbers = () => {
        window.clearTimeout(numberTimer);
        numberTimer = window.setTimeout(syncNumberBold, 200);
    };
    const startNumberSync = () => {
        const wrapper = document.getElementById("document-wrapper");
        if (!wrapper) return;
        new MutationObserver(scheduleNumbers).observe(wrapper, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] });
        scheduleNumbers();
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startNumberSync, { once: true });
    else startNumberSync();
    window.addEventListener("beforeprint", apply);
    window.addEventListener("afterprint", cleanup);
    const media = window.matchMedia?.("print");
    const onChange = (event) => (event.matches ? apply() : cleanup());
    if (media?.addEventListener) media.addEventListener("change", onChange);
    else media?.addListener?.(onChange);
    // Saved HTML must never carry the temporary classes.
    const originalSanitize = window.sanitizeHTML;
    if (typeof originalSanitize === "function") {
        window.sanitizeHTML = function (html, ...args) {
            const clean = String(html || "")
                .replace(new RegExp(`\\s*\\b${PLAIN_CLASS}\\b`, "g"), "")
                .replace(new RegExp(`\\s*\\b${BOLD_CLASS}\\b`, "g"), "")
                .replace(new RegExp(`\\s*\\b${NUMBER_BOLD_CLASS}\\b`, "g"), "")
                .replace(/\sclass=""/g, "");
            return originalSanitize.call(this, clean, ...args);
        };
    }
    window.editorPrintBold = { apply, cleanup, syncNumberBold, effectiveFamily };
})();
