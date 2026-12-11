(() => {
    "use strict";

    const VERSION = "20261012-comment-safety-v1";
    const PAGE_SELECTOR = ".a4-page, .a4-page-landscape";
    const AUTO_PAGE_SELECTOR = "[data-pagination-continuation='true']";
    const CONTINUOUS_BODY_VERSION = "20261016-continuous-body-v1";
    const TABLE_FLOW_VERSION = "20261016-table-flow-v1";
    const FLOWCHART_AFTER_TEXT_VERSION = "20261016-flowchart-after-text-v1";
    const FLOWCHART_LAYOUT_VERSION = "20261016-flowchart-layout-v1";
    const PRINT_LAYOUT_VERSION = "20261016-print-stability-v1";
    const PERFORMANCE_VERSION = "20261017-editor-performance-v1";
    const FIRST_OPEN_VERSION = "20261017-first-open-scan-v1";
    const LIVE_INPUT_VERSION = "20261017-live-input-v1";
    const FIXED_TABLE_CELL_SELECTOR =
        ".matrix-wrapper .premium-matrix td, .matrix-wrapper .premium-matrix th, .sipoc-step .sipoc-table td, .sipoc-step .sipoc-table th";
    const RESIZABLE_TABLE_SELECTOR =
        "table.editable-table, table.premium-matrix, table.sipoc-table";
    const MAX_REFLOW_STEPS = 1200;
    // 20261201: 1200 steps ran out on long continuous bodies (30+ pages) and
    // left the remaining content stacked on the last pages. The budget now
    // scales with the pages the root spans, existing plus newly created
    // (120 per page, never below 1200), so roots of up to 10 pages keep
    // exactly the original limit.
    const REFLOW_STEPS_PER_ROOT_PAGE = 120;

    function rootPageSpan(root) {
        const origin = pageOrigin(root);
        let count = 1;
        for (let next = root.nextElementSibling; next && next.dataset.paginationContinuation === "true" && next.dataset.paginationOrigin === origin; next = next.nextElementSibling) count += 1;
        return count;
    }
    const MAX_STAGNANT_REFLOW_STEPS = 12;
    const MAX_TALL_ROW_SPLIT_STEPS = 200;
    const EDITOR_CONTROL_SELECTOR =
        "#pagination-context-dock, #pagination-context-menu, #pagination-color-palette, #pagination-batch-row-popover, #pagination-numbering-palette, #rt-toolbar, #comment-panel, #comment-input-popup, #comment-add-btn, .top-ribbon, .rich-toolbar, .table-controls, .block-toolbar, .sipoc-action-bar";
    const CELL_SELECTION_DECORATION_CLASSES = [
        "cell-selected",
        "cell-selection-top",
        "cell-selection-right",
        "cell-selection-bottom",
        "cell-selection-left",
        "cell-selection-active",
    ];
    const PARAGRAPH_SELECTION_DECORATION_CLASSES = [
        "paragraph-selected",
        "paragraph-selection-anchor",
    ];
    const PARAGRAPH_SELECTOR =
        "#document-wrapper .para-block, #document-wrapper .rich-block";
    const PARAGRAPH_SELECTION_ATTRIBUTE =
        "data-editor-paragraph-selection-id";
    const EXPLICIT_TYPOGRAPHY_ATTRIBUTE =
        "data-v34-typography-explicit";
    const EMPTY_SIPOC_ROOT_CLASS = "pagination-empty-sipoc-root";
    const NUMBER_LEVEL_TO_DATA_LEVEL = {
        1: 2,
        2: 3,
        3: 4,
    };
    const NUMBER_STYLE_OPTIONS = [
        {
            id: "none",
            label: "无",
            preview: ["无"],
        },
        {
            id: "decimal-dot",
            label: "1. 2. 3.",
            preview: ["1.", "2.", "3."],
        },
        {
            id: "decimal-paren",
            label: "1) 2) 3)",
            preview: ["1)", "2)", "3)"],
        },
        {
            id: "decimal-fullparen",
            label: "(1) (2) (3)",
            preview: ["(1)", "(2)", "(3)"],
        },
        {
            id: "chinese-dun",
            label: "一、二、三、",
            preview: ["一、", "二、", "三、"],
        },
        {
            id: "chinese-fullparen",
            label: "（一）（二）（三）",
            preview: ["（一）", "（二）", "（三）"],
        },
        {
            id: "upper-alpha",
            label: "A. B. C.",
            preview: ["A.", "B.", "C."],
        },
        {
            id: "lower-alpha-paren",
            label: "a) b) c)",
            preview: ["a)", "b)", "c)"],
        },
        {
            id: "lower-roman",
            label: "i. ii. iii.",
            preview: ["i.", "ii.", "iii."],
        },
        {
            id: "outline",
            label: "多级编号",
            preview: ["1", "1.1", "1.1.1"],
        },
    ];
    const THEME_COLOR_COLUMNS = [
        ["#ffffff", "#f2f2f2", "#d9d9d9", "#bfbfbf", "#7f7f7f", "#404040"],
        ["#000000", "#808080", "#595959", "#404040", "#262626", "#000000"],
        ["#f2f2ed", "#dddccd", "#c3bf9f", "#938953", "#5f582f", "#3f3a1f"],
        ["#1f4e78", "#d9eaf7", "#9dc3e6", "#5b9bd5", "#2e75b6", "#17365d"],
        ["#4472c4", "#d9e2f3", "#b4c6e7", "#8faadc", "#2f5597", "#203864"],
        ["#c0504d", "#f4cccc", "#e6b8b7", "#d99694", "#953735", "#632423"],
        ["#9bbb59", "#e2f0d9", "#c6e0b4", "#a9d18e", "#548235", "#375623"],
        ["#8064a2", "#e4dfec", "#ccc1d9", "#b1a0c7", "#60497a", "#403152"],
        ["#4bacc6", "#dbeef3", "#b7dde8", "#92cddc", "#31859b", "#215968"],
        ["#f79646", "#fde9d9", "#fbd5b5", "#fac08f", "#e46c0a", "#974806"],
    ];
    const STANDARD_COLORS = [
        "#c00000",
        "#ff0000",
        "#ffc000",
        "#ffff00",
        "#92d050",
        "#00b050",
        "#00b0f0",
        "#0070c0",
        "#002060",
        "#7030a0",
    ];
    let reflowTimer = 0;
    let structuralReflowTimer = 0;
    let structuralMutationGuardUntil = 0;
    // 20261130 jitter fix: typing overflow is paginated in place after a short
    // pause, and guard-window drops are retried once when a page still overflows.
    let liveOverflowTimer = 0;
    let guardRetryTimer = 0;
    let imeComposing = false;
    let forcedOverflowRuns = [];
    let reflowing = false;
    let printIsolationActive = false;
    let printReleaseTimer = 0;
    let printDeferredPaginationReason = null;
    const printMediaQuery = window.matchMedia?.("print");
    let paginationMutationObserver = null;
    let fragmentSequence = 0;
    let statusElement = null;
    let lastReason = "init";
    let contextDock = null;
    let contextDockLayout = null;
    let activeContextBlock = null;
    let activeTableWrapper = null;
    let activeTableCell = null;
    let pendingMergeVerification = null;
    let activeSipocStep = null;
    let activeSipocCell = null;
    let activeMatrixWrapper = null;
    let activeMatrixCell = null;
    let activeContextViewport = null;
    let contextMenu = null;
    let logicalSelectionAnchor = null;
    let pendingLogicalRange = null;
    let pointerTableSelection = null;
    let lastSpanRowHit = null;
    let tableSelectionAutoScrollFrame = 0;
    let suppressLegacyTableClickUntil = 0;
    let suppressLegacyTableClickPoint = null;
    let suppressLegacyTableClickClearsSelection = false;
    let activeEditingCell = null;
    let officeRibbon = null;
    let officeActiveTab = "home";
    let colorPalette = null;
    let colorPaletteMode = "";
    let colorPaletteAnchor = null;
    let savedEditableRange = null;
    let unifiedFormattingCommand = null;
    let formattingSelectionMarkerSequence = 0;
    let formattingControlHold = {
        fontName: "",
        fontSize: "",
        expiresAt: 0,
    };
    let activeUnifiedFormattingCommand = "";
    let paragraphSelectionIds = new Set();
    let paragraphSelectionAnchorId = "";
    let paragraphSelectionSequence = 0;
    let pointerParagraphSelection = null;
    let suppressParagraphClickUntil = 0;
    let batchRowPopover = null;
    let numberingPalette = null;
    let resizeSourceCell = null;
    let resizeLogicalTableId = "";
    let resizeStartPercentages = [];
    let resizeLatestPercentages = [];
    let activeSectionTitle = null;
    let activeSectionPage = null;
    let editorDocumentReady = false;
    let editorUiReady = false;
    let restorePending = false;
    let restoreSequence = 0;
    let lifecycleBridgeInstalled = false;
    let printSelectionSnapshot = [];
    let requestedBlankTailCount = 0;
    let layoutRevision = 0;
    let lastPaginatedLayoutRevision = -1;
    let mediaStabilizationPass = 0;
    let pendingStructuralViewport = null;
    let structuralViewportRestoreTimer = 0;
    const logicalTableWidthOverrides = new Map();

    function captureStructuralViewport(reason = "structural-edit", options = {}) {
        window.clearTimeout(structuralViewportRestoreTimer);
        // Restore to where the user is looking when the action happens. The
        // context viewport recorded at cell activation can be long stale.
        const viewport = { x: window.scrollX, y: window.scrollY };
        pendingStructuralViewport = {
            x: viewport.x,
            y: viewport.y,
            reason,
        };
        document.documentElement.dataset.paginationViewportCaptured = `${reason}:${viewport.y}`;
        structuralViewportRestoreTimer = window.setTimeout(() => {
            restoreStructuralViewport("", { force: true });
        }, 4000);
    }

    function cancelStructuralViewportRestore() {
        pendingStructuralViewport = null;
        window.clearTimeout(structuralViewportRestoreTimer);
        structuralViewportRestoreTimer = 0;
    }

    function restoreStructuralViewport(completedReason = "", options = {}) {
        if (!pendingStructuralViewport) return;
        if (
            !options.force &&
            completedReason &&
            completedReason !== pendingStructuralViewport.reason
        ) {
            return;
        }
        const snapshot = pendingStructuralViewport;
        cancelStructuralViewportRestore();
        const applySnapshot = () => {
            window.scrollTo(snapshot.x, snapshot.y);
            document.documentElement.dataset.paginationViewportRestored =
                `${snapshot.reason}:${window.scrollY}`;
        };
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                applySnapshot();
            });
        });
        window.setTimeout(applySnapshot, 120);
        window.setTimeout(applySnapshot, 320);
    }

    document.addEventListener("pagination-v2:complete", (event) => {
        restoreStructuralViewport(event.detail?.reason || "");
    });

    // Read-only views (approved files and their PDF export) never run the
    // editing passes that refresh the directory, so its saved page numbers
    // would stay stale. Refresh only the numbers; display only, never saved.
    let readOnlyTocFrame = 0;
    const refreshReadOnlyToc = () => {
        if (window.editorCanModifyDocument?.() !== false || readOnlyTocFrame) return;
        readOnlyTocFrame = window.requestAnimationFrame(() => {
            readOnlyTocFrame = 0;
            if (document.documentElement.dataset.editorDocumentState !== "ready") return;
            window.updateTOC?.({ pageNumbersOnly: true, silent: true });
        });
    };
    document.addEventListener("pagination-v2:complete", refreshReadOnlyToc);
    document.addEventListener("editor-visible", refreshReadOnlyToc);
    new MutationObserver(refreshReadOnlyToc).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-pagination-completed-at", "data-editor-document-state"],
    });
    window.addEventListener("beforeprint", () => {
        if (window.editorCanModifyDocument?.() === false) window.updateTOC?.({ pageNumbersOnly: true, silent: true });
    });

    function currentReflowStepLimit() {
        if (document.querySelector('#document-wrapper [data-editor-continuous-body="true"]')) return MAX_REFLOW_STEPS;
        return /column-resize|^init(?:-ready)?(?:-stabilize)?$|^restore(?:-stabilize)?$/.test(lastReason)
            ? 120
            : MAX_REFLOW_STEPS;
    }

    function setDocumentLifecycleState(state) {
        if (state === "loading" || state === "restoring") {
            logicalTableWidthOverrides.clear();
            layoutRevision += 1;
            lastPaginatedLayoutRevision = -1;
        }
        document.documentElement.dataset.editorDocumentState = state;
    }

    function markLayoutDirty(reason = "mutation") {
        layoutRevision += 1;
        document.documentElement.dataset.paginationLayoutRevision =
            String(layoutRevision);
        document.documentElement.dataset.paginationDirtyReason = reason;
    }

    const PAGINATION_NEUTRAL_FORMAT_COMMANDS = new Set([
        "underline",
        "strikethrough",
        "forecolor",
        "hilitecolor",
        "backcolor",
    ]);

    function formatCommandChangesLayout(command = "") {
        return !PAGINATION_NEUTRAL_FORMAT_COMMANDS.has(
            String(command).toLowerCase()
        );
    }

    function reasonChangesLayout(reason = "") {
        return (
            reason === "input" ||
            reason === "live-overflow" ||
            reason === "image" ||
            reason.startsWith("image-") ||
            reason.startsWith("flowchart-") ||
            reason === "mutation" ||
            reason === "column-resize" ||
            reason === "paragraph-numbering" ||
            reason === "paragraph-level" ||
            reason === "delete-block" ||
            (reason.startsWith("format-") &&
                formatCommandChangesLayout(reason.slice(7))) ||
            reason.startsWith("table-") ||
            reason.startsWith("sipoc-") ||
            reason.startsWith("matrix-") ||
            reason.startsWith("insert-") ||
            reason.startsWith("before-") ||
            reason.startsWith("after-") ||
            reason.startsWith("add-")
        );
    }

    // 20261201 long-document mode: remember how long a pagination pass takes.
    let paginationStartedAt = 0;
    let paginationStartReason = "";
    let lastPaginationDuration = 0;
    const LONG_DOCUMENT_MS = 1500;
    const LONG_DOCUMENT_PAGES = 14;
    const GROWING_PAGE_CLASS = "pagination-page-growing";

    function isLongDocument() {
        return lastPaginationDuration > LONG_DOCUMENT_MS ||
            document.querySelectorAll("#document-wrapper > :is(.a4-page, .a4-page-landscape)").length > LONG_DOCUMENT_PAGES;
    }

    function clearGrowingPages() {
        document.querySelectorAll(`#document-wrapper .${GROWING_PAGE_CLASS}`).forEach((page) => page.classList.remove(GROWING_PAGE_CLASS));
    }

    function setPaginationLifecycleState(state, reason = "", overflow = 0) {
        if (state === "working" && !paginationStartedAt) {
            paginationStartedAt = performance.now();
            paginationStartReason = String(reason || "");
        }
        if ((state === "ready" || state === "error") && paginationStartedAt) {
            // Opening/restoring a file includes fonts and images; only edit
            // passes say how expensive a pagination pass is for this document.
            const editPass = !/^(init|restore)/.test(paginationStartReason);
            if (editPass) lastPaginationDuration = performance.now() - paginationStartedAt;
            paginationStartedAt = 0;
            document.documentElement.dataset.paginationLastMs = String(Math.round(lastPaginationDuration));
        }
        const root = document.documentElement;
        root.dataset.paginationState = state;
        if (reason) root.dataset.paginationReason = reason;
        root.dataset.paginationOverflow = String(overflow || 0);
        root.dataset.paginationCompletedAt =
            state === "ready" || state === "error" ? String(Date.now()) : "";
    }

    function installDocumentLifecycleBridge() {
        if (lifecycleBridgeInstalled) return;
        lifecycleBridgeInstalled = true;

        const originalRestore = window.restoreAndUpgrade;
        if (
            typeof originalRestore === "function" &&
            !originalRestore.paginationLifecycleWrapped
        ) {
            const wrappedRestore = function (...args) {
                setDocumentLifecycleState("restoring");
                document.dispatchEvent(
                    new CustomEvent("editor-document-restoring")
                );
                const result = originalRestore.apply(this, args);
                document.dispatchEvent(
                    new CustomEvent("editor-document-restored")
                );
                return result;
            };
            wrappedRestore.paginationLifecycleWrapped = true;
            window.restoreAndUpgrade = wrappedRestore;
        }

        const originalBootstrap = window.bootstrapEditorDocument;
        if (
            typeof originalBootstrap === "function" &&
            !originalBootstrap.paginationLifecycleWrapped
        ) {
            const wrappedBootstrap = async function (...args) {
                setDocumentLifecycleState("loading");
                try {
                    const loaded = await originalBootstrap.apply(this, args);
                    if (loaded === false) throw new Error("文件读取失败，请检查登录或网络后重试");
                    editorDocumentReady = true;
                    document.dispatchEvent(
                        new CustomEvent("editor-document-ready")
                    );
                    revealEditorWhenReady();
                    return true;
                } catch (error) {
                    editorDocumentReady = false;
                    setDocumentLifecycleState("error");
                    const message = document.getElementById("editor-load-message");
                    if (message) message.textContent = error.message || "文件加载失败";
                    const retry = document.getElementById("editor-load-retry");
                    if (retry) retry.hidden = false;
                    return false;
                }
            };
            wrappedBootstrap.paginationLifecycleWrapped = true;
            window.bootstrapEditorDocument = wrappedBootstrap;
        }
    }

    function revealEditorWhenReady() {
        if (!editorDocumentReady || !editorUiReady || restorePending) return;
        setDocumentLifecycleState("ready");
        document.documentElement.classList.remove("pagination-v2-booting");
        document.documentElement.classList.remove("pagination-v2-boot-timeout");
        document.documentElement.classList.add("pagination-v2-visible");
        window.updateTOC?.({ pageNumbersOnly: true, silent: true });
        document.dispatchEvent(new CustomEvent("editor-visible"));
    }

    document.addEventListener(
        "editor-document-ready",
        () => {
            editorDocumentReady = true;
            revealEditorWhenReady();
        },
        { once: true }
    );
    document.addEventListener("editor-document-restored", async () => {
        const sequence = ++restoreSequence;
        restorePending = true;
        editorUiReady = false;
        while (reflowing) {
            await new Promise((resolve) => window.setTimeout(resolve, 16));
        }
        await settleMedia();
        await paginateDocument("restore");
        if (sequence !== restoreSequence) return;
        restorePending = false;
        editorUiReady = true;
        setDocumentLifecycleState("ready");
        window.syncEditorChromeTitle?.();
        document.dispatchEvent(
            new CustomEvent("editor-document-layout-ready", {
                detail: {
                    sequence,
                    pages: document.querySelectorAll(PAGE_SELECTOR).length,
                },
            })
        );
        revealEditorWhenReady();
    });
    window.setTimeout(() => {
        if (document.documentElement.classList.contains("pagination-v2-booting")) {
            document.documentElement.classList.add("pagination-v2-boot-timeout");
            const message = document.getElementById("editor-load-message");
            if (message) message.textContent = "文件打开时间较长，请检查网络或重新加载";
            const retry = document.getElementById("editor-load-retry");
            if (retry) retry.hidden = false;
        }
    }, 30000);

    function injectStylesheet() {
        if (document.querySelector("link[data-pagination-v32]")) return;
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = `./editor-pagination-v32.css?v=${VERSION}`;
        link.dataset.paginationV32 = VERSION;
        document.head.appendChild(link);
    }

    function pageOrientation(page) {
        return page.classList.contains("a4-page-landscape") ? "landscape" : "portrait";
    }

    function canShareConvertedSectionPage(previous, page) {
        // The legacy page-orientation tool records a paper direction without
        // inserting a page break. A former SIPOC sheet now containing ordinary
        // chapters may share the preceding page when their print frames agree.
        if (!previous || page.dataset.moduleKey !== "sipoc-page" || page.id ||
            page.dataset.manualOrientation !== pageOrientation(page) ||
            pageOrientation(previous) !== pageOrientation(page) || editorTemplateMode() !== "fully-flexible" ||
            page.matches("[data-page-break-owner], [data-fixed-module='true'], [data-word-import]") ||
            page.querySelector("[data-core-work-layout], [data-core-work-section], .work-content-container, .work-content-item, .sipoc-container-class, .sipoc-step, .sipoc-table")) return false;
        const cell = getContentCell(page);
        const titles = cell?.querySelectorAll("h1.page-title, h2.section-title");
        if (!titles?.length || !Array.from(titles).every(title => title.parentElement === cell &&
            title.matches("h2[data-module-key^='flex-general-section-']")) ||
            page.className !== previous.className || page.style.cssText !== previous.style.cssText) return false;

        function printFrame(p) {
            const body = getContentCell(p);
            const table = body?.closest("table.print-table");
            if (!table || p.children.length !== 1 || table.children.length !== 2 || !table.tHead ||
                table.tBodies.length !== 1 || table.tBodies[0].rows.length !== 1 || body.parentElement.cells.length !== 1 ||
                Array.from(p.childNodes).some(node => node.nodeType === Node.TEXT_NODE && node.data.trim())) return null;
            const frame = table.cloneNode(false);
            frame.appendChild(table.tHead.cloneNode(true));
            frame.querySelectorAll(".page-num-placeholder").forEach(number => number.replaceChildren());
            const frameBody = frame.appendChild(table.tBodies[0].cloneNode(false));
            const frameRow = frameBody.appendChild(body.parentElement.cloneNode(false));
            const frameCell = frameRow.appendChild(body.cloneNode(false));
            frameCell.classList.remove("relative"); // Anchors editing controls, not the printable margins.
            return frame;
        }
        const precedingFrame = printFrame(previous);
        return !!precedingFrame && precedingFrame.isEqualNode(printFrame(page));
    }

    function hasExplicitBodyPageBreak(page, previous = null) {
        const marked = page.matches("[data-manual-page-break='true'], [data-editor-page-break='manual'], [data-page-break], .manual-page-break") ||
            page.querySelector("[data-manual-page-break='true'], [data-editor-page-break='manual'], [data-page-break], .manual-page-break");
        if (marked || (page.dataset.manualOrientation && !canShareConvertedSectionPage(previous, page))) return true;
        // Inspect inline author intent only, not the generic A4 print stylesheet.
        return [page, ...page.querySelectorAll("[style]")].some((node) =>
            ["break-before", "break-after", "page-break-before", "page-break-after"].some((property) =>
                /^(?:always|page|left|right|recto|verso)$/i.test(node.style.getPropertyValue(property).trim())
            )
        );
    }

    function isContinuousBodyPage(page, previous = null) {
        if (!page || !getContentCell(page) || hasExplicitBodyPageBreak(page, previous)) return false;
        const identity = `${page.id || ""} ${page.dataset.moduleKey || ""}`;
        if (/(?:^|[-_\s])(?:cover|revision|toc|countersign|signoff|signature)(?:[-_\s]|$)/i.test(identity)) return false;
        if (page.querySelector("#main-doc-no, [data-module-key='countersign-title'], [data-module-key='revision-title'], .toc-box")) return false;
        const headings = Array.from(page.querySelectorAll("h1.page-title, h2.section-title"));
        if (headings.some((title) => /修订履历|修订记录|文件会签|会签审批|会签记录/.test(title.textContent))) return false;
        // Old manual extension pages have no identity and an unnumbered title.
        if ((!page.id && !page.dataset.moduleKey && page.dataset.wordImport !== "true") ||
            headings.some((title) => /[（(]承接上页[）)]/.test(title.textContent))) return false;
        return getFlowNodes(getContentCell(page)).some(nodeHasVisibleCellContent);
    }

    function bodyPageLayoutKey(page) {
        return [pageOrientation(page), ...["width", "height", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left"].map(
            (property) => page.style.getPropertyValue(property)
        )].join("|");
    }

    function hasAdjacentContinuousBodyPages(scope = document) {
        const pages = Array.from(scope.querySelectorAll(PAGE_SELECTOR)).filter(
            (page) => page.dataset.paginationContinuation !== "true"
        );
        return pages.some((page, index) => index > 0 && isContinuousBodyPage(page, pages[index - 1]) &&
            isContinuousBodyPage(pages[index - 1]) && bodyPageLayoutKey(page) === bodyPageLayoutKey(pages[index - 1]));
    }

    function preserveBodyModuleScope(page) {
        if (page.dataset.editorContinuousBody === "true") return;
        const cell = getContentCell(page);
        const key = page.dataset.moduleKey;
        if (key === "flowchart-page") {
            const title = cell.querySelector("h2[data-module-key='flowchart-title']");
            if (!title) return;
            let shell = title.closest(".flowchart-module-shell");
            if (!shell) {
                shell = document.createElement("div");
                shell.className = "flowchart-module-shell";
                shell.dataset.moduleKey = "flowchart-shell";
                title.before(shell);
                let node = title;
                while (node && (node === title || !node.matches?.("h1.page-title, h2.section-title"))) {
                    const next = node.nextSibling;
                    shell.appendChild(node);
                    node = next;
                }
            }
            shell.dataset.editorPageModule = key;
            shell.dataset.editorBodyModuleId ||= fragmentKey("body-module");
        } else if (key === "sipoc-page") {
            const shell = document.createElement("div");
            shell.className = "editor-body-module";
            shell.dataset.editorPageModule = key;
            shell.dataset.editorBodyModuleId = fragmentKey("body-module");
            if (cell.hasAttribute("data-core-work-layout")) shell.setAttribute("data-core-work-layout", cell.getAttribute("data-core-work-layout"));
            while (cell.firstChild) shell.appendChild(cell.firstChild);
            cell.appendChild(shell);
        }
    }

    function coalesceContinuousBodyPages(scope) {
        // Old origins must already be normalized and runtime logical IDs cleared.
        // Otherwise independent copied tables can be mistaken for continuation parts.
        const pages = Array.from(scope.querySelectorAll(PAGE_SELECTOR));
        let leader = null;
        for (const page of pages) {
            if (!isContinuousBodyPage(page, leader)) { leader = null; continue; }
            if (!leader || bodyPageLayoutKey(leader) !== bodyPageLayoutKey(page)) { leader = page; continue; }
            preserveBodyModuleScope(leader);
            preserveBodyModuleScope(page);
            const target = getContentCell(leader);
            const source = getContentCell(page);
            const ids = new Set(Array.from(target.querySelectorAll("table[data-pagination-logical-table-id]")).map(
                (table) => table.dataset.paginationLogicalTableId
            ));
            source.querySelectorAll("table[data-pagination-logical-table-id]").forEach((table) => {
                let id = table.dataset.paginationLogicalTableId;
                if (ids.has(id)) {
                    id = fragmentKey("logical-table");
                    table.dataset.paginationLogicalTableId = id;
                    const wrapper = table.closest(".editable-table-wrapper");
                    if (wrapper) wrapper.dataset.paginationLogicalTableId = id;
                }
                ids.add(id);
            });
            while (source.firstChild) target.appendChild(source.firstChild);
            if (leader.dataset.editorContinuousBody !== "true") {
                leader.dataset.editorContinuousBody = "true";
                leader.dataset.moduleKey = fragmentKey("body-flow");
                // Keep legacy body IDs on a logical anchor, never on a merged page.
                if (leader.id) {
                    const anchor = document.createElement("span");
                    anchor.id = leader.id;
                    anchor.hidden = true;
                    target.prepend(anchor);
                    leader.removeAttribute("id");
                }
            }
            page.remove();
        }
    }

    function pageOrigin(page, index = -1) {
        if (page.dataset.paginationOrigin) return page.dataset.paginationOrigin;
        const sourcePages = Array.from(
            document.querySelectorAll(PAGE_SELECTOR)
        ).filter(
            (candidate) =>
                candidate.dataset.paginationContinuation !== "true"
        );
        const sourceIndex = sourcePages.indexOf(page);
        const fallbackIndex = sourceIndex >= 0 ? sourceIndex : index;
        const raw =
            page.dataset.moduleKey ||
            page.id ||
            `page-${Math.max(0, fallbackIndex) + 1}`;
        const origin = String(raw).replace(/[^a-zA-Z0-9_-]+/g, "-");
        page.dataset.paginationOrigin = origin;
        return origin;
    }

    function getContentCell(page) {
        if (!page || page.id === "page-cover") return null;
        return page.querySelector(":scope > table.print-table > tbody > tr > td");
    }

    function isOverlayControl(node) {
        // 20261201 perf: the former third test, node.matches(":scope > .no-print"),
        // can never be true (inside matches() :scope is the node itself) and
        // cost ~18% of a long document's pagination. Behaviour is unchanged.
        return (
            node.nodeType === Node.ELEMENT_NODE &&
            (node.classList.contains("pagination-overlay-control") ||
                node.classList.contains("pagination-continuation-label"))
        );
    }

    function getFlowNodes(cell) {
        if (!cell) return [];
        // Read the live sibling chain once, without copying/indexing its live
        // HTMLCollection. Preserve the exact existing overlay filter and order.
        const nodes = [];
        for (let node = cell.firstElementChild; node; node = node.nextElementSibling) {
            if (!isOverlayControl(node)) nodes.push(node);
        }
        return nodes;
    }

    function isEmptyPrintParagraph(block) {
        if (!block.matches('.para-block[data-level="0"]') || block.hasAttribute("style") ||
            block.querySelector("[data-cid], [data-comment-source], .comment-anchor, .comment-badge")) return false;
        const text = block.querySelector(":scope > .rich-text-content");
        return !!text && !text.hasAttribute("style") && !text.querySelector(":not(br)") &&
            text.querySelectorAll("br").length <= 1 && !text.textContent.trim() &&
            Array.from(block.childNodes).every(node => node === text ||
                (node.nodeType === Node.ELEMENT_NODE
                    ? node.matches(".para-num.hidden, .no-print")
                    : !node.textContent.trim()));
    }

    function blankPrintTail() {
        const pages = Array.from(document.querySelectorAll("#document-wrapper > :is(.a4-page,.a4-page-landscape)"));
        const tail = [];
        for (const page of pages.reverse()) {
            if (!page.matches(AUTO_PAGE_SELECTOR) || hasExplicitBodyPageBreak(page)) break;
            const root = rootPageForNode(page);
            if (!root || isFlowchartFrontPage(root) || hasExplicitBodyPageBreak(root)) break;
            const cell = getContentCell(page);
            if (!cell || Array.from(cell.childNodes).some(node =>
                node.nodeType === Node.TEXT_NODE && node.textContent.trim())) break;
            const blocks = getFlowNodes(cell);
            if (!blocks.length || !blocks.every(isEmptyPrintParagraph)) break;
            tail.push(page);
        }
        return tail;
    }

    function pruneEmptyContinuationPages() {
        pruneEmptyGeneratedTextFragments();
        let removed = 0;
        Array.from(document.querySelectorAll(AUTO_PAGE_SELECTOR))
            .reverse()
            .forEach((page) => {
                if (getFlowNodes(getContentCell(page)).length) return;
                page.remove();
                removed += 1;
            });
        return removed;
    }

    function markPageControls(page) {
        const cell = getContentCell(page);
        if (!cell) return;
        cell.querySelectorAll(".flowchart-module-shell").forEach((container) => {
            const isFlowchartModule =
                container.dataset.moduleKey === "flowchart-shell" ||
                (container.dataset.paginationFragmentType === "nested" &&
                    Boolean(container.dataset.paginationFlowOwnerKey)) ||
                Boolean(
                    container.querySelector(
                        ":scope > .upload-zone, :scope > [data-flowchart-content], :scope > input[type='file']"
                    )
                );
            if (isFlowchartModule) {
                container.dataset.paginationFlowContainer = "true";
            } else {
                delete container.dataset.paginationFlowContainer;
            }
        });
        const atomicFlowSelector = [
            ".page-title",
            ".section-title",
            ".para-block",
            ".rich-block",
            ".matrix-wrapper",
            ".editable-table-wrapper",
            ".sipoc-container-class",
            ".toc-box",
        ].join(",");
        const nestedFlowChildSelector = [
            ".page-title",
            ".section-title",
            ".para-block",
            ".rich-block",
            ".matrix-wrapper",
            ".editable-table-wrapper",
            ".sipoc-container-class",
            ".flowchart-module-shell",
            ".toc-box",
        ].join(",");
        Array.from(cell.children).forEach((container) => {
            if (
                container.matches(atomicFlowSelector) ||
                container.classList.contains("no-print")
            ) {
                return;
            }
            const children = Array.from(container.children).filter(
                (child) => !isOverlayControl(child)
            );
            const containsEditableFlow = children.some((child) =>
                child.matches(nestedFlowChildSelector)
            );
            const containsFlowchartMedia = Boolean(
                container.querySelector(
                    ".upload-zone, [data-flowchart-content], input[type='file']"
                )
            );
            if (containsEditableFlow || containsFlowchartMedia) {
                container.dataset.paginationFlowContainer = "true";
            }
        });
        cell.querySelectorAll(".para-block, .rich-block").forEach((block) => {
            if (!block.dataset.paginationLogicalBlockId) {
                block.dataset.paginationLogicalBlockId =
                    fragmentKey("logical-block");
            }
        });
        cell.querySelectorAll(".editable-table-wrapper").forEach((wrapper) => {
            ensureLogicalTableId(wrapper);
        });
        Array.from(cell.children).forEach((node) => {
            if (node.classList.contains("no-print")) {
                node.classList.add("pagination-overlay-control");
            }
        });
    }

    function annotatePages() {
        const pages = Array.from(document.querySelectorAll(PAGE_SELECTOR));
        pages.forEach((page, index) => {
            pageOrigin(page, index);
            page.dataset.paginationManaged = VERSION;
            markPageControls(page);
        });
    }

    function renderedNodeBottom(node) {
        if (!node) return 0;
        const nodeRect = window.EditorGeometry.paperRect(node);
        return Array.from(
            node.querySelectorAll(
                "table, img, svg, canvas, video, object, iframe, embed"
            )
        ).reduce((bottom, descendant) => {
            if (
                descendant.closest(
                    ".no-print, .pagination-overlay-control"
                )
            ) {
                return bottom;
            }
            const style = getComputedStyle(descendant);
            const rect = window.EditorGeometry.paperRect(descendant);
            if (
                rect.height <= 0.5 ||
                style.display === "none" ||
                style.visibility === "hidden" ||
                style.position === "fixed"
            ) {
                return bottom;
            }
            return Math.max(bottom, rect.bottom);
        }, nodeRect.bottom);
    }

    // 20261201: pages are paginated at the print scale but shown at the
    // platform display scale (0.8 on screen). Windows hints SimSun at small
    // pixel sizes, so a narrow cell can wrap one line more on screen than at
    // the measured scale and push a table past the paper. Keep about one
    // line of headroom when deciding that a page is full.
    const PAGE_BOTTOM_SAFETY = 20;

    function pageOverflowMetrics(page) {
        if (!page || page.id === "page-cover") return null;
        const cell = getContentCell(page);
        const nodes = getFlowNodes(cell);
        if (!cell || !nodes.length) return null;

        const pageRect = window.EditorGeometry.paperRect(page);
        const pageStyle = getComputedStyle(page);
        const printableBottom =
            pageRect.bottom - parseFloat(pageStyle.paddingBottom || "0") - PAGE_BOTTOM_SAFETY;
        const contentBottom = nodes.reduce(
            (bottom, node) => Math.max(bottom, renderedNodeBottom(node)),
            window.EditorGeometry.paperRect(cell).top
        );
        return {
            printableBottom,
            contentBottom,
            overflowBy: contentBottom - printableBottom,
        };
    }

    // 20261201 perf: same rule as pageOverflowMetrics(page).overflowBy > 1
    // (max rendered bottom > printableBottom + 1), but it walks the flow from
    // the page tail and stops at the first node that crosses the limit. While
    // a page is being split it is almost always the last node, so most checks
    // measure one node instead of every node and descendant on the page.
    function renderedNodeBottomExceeds(node, limit) {
        if (!node) return false;
        if (window.EditorGeometry.paperRect(node).bottom > limit) return true;
        for (const descendant of node.querySelectorAll(
            "table, img, svg, canvas, video, object, iframe, embed"
        )) {
            if (descendant.closest(".no-print, .pagination-overlay-control")) continue;
            const style = getComputedStyle(descendant);
            const rect = window.EditorGeometry.paperRect(descendant);
            if (
                rect.height <= 0.5 ||
                style.display === "none" ||
                style.visibility === "hidden" ||
                style.position === "fixed"
            ) {
                continue;
            }
            if (rect.bottom > limit) return true;
        }
        return false;
    }

    function pageOverflows(page) {
        if (!page || page.id === "page-cover") return false;
        const cell = getContentCell(page);
        const nodes = getFlowNodes(cell);
        if (!cell || !nodes.length) return false;
        const pageRect = window.EditorGeometry.paperRect(page);
        const pageStyle = getComputedStyle(page);
        const printableBottom =
            pageRect.bottom - parseFloat(pageStyle.paddingBottom || "0") - PAGE_BOTTOM_SAFETY;
        const limit = printableBottom + 1;
        for (let index = nodes.length - 1; index >= 0; index -= 1) {
            if (renderedNodeBottomExceeds(nodes[index], limit)) return true;
        }
        return window.EditorGeometry.paperRect(cell).top > limit;
    }

    function nodeExceedsPrintablePage(node, page) {
        const cell = getContentCell(page);
        if (!node || !cell) return false;
        const pageRect = window.EditorGeometry.paperRect(page);
        const pageStyle = getComputedStyle(page);
        const cellRect = window.EditorGeometry.paperRect(cell);
        const nodeRect = window.EditorGeometry.paperRect(node);
        const nodeStyle = getComputedStyle(node);
        const availableHeight =
            pageRect.bottom -
            parseFloat(pageStyle.paddingBottom || "0") -
            cellRect.top;
        const isFirstFlowNode = firstFlowNode(cell) === node;
        const leadingHeight = isFirstFlowNode
            ? Math.max(0, nodeRect.top - cellRect.top)
            : parseFloat(nodeStyle.marginTop || "0");
        const renderedHeight = Math.max(
            nodeRect.height,
            renderedNodeBottom(node) - nodeRect.top
        );
        const nodeHeight =
            leadingHeight +
            renderedHeight +
            parseFloat(nodeStyle.marginBottom || "0");
        return nodeHeight > availableHeight + 1;
    }

    function nodesExceedPrintablePage(nodes, page) {
        const cell = getContentCell(page);
        const candidates = Array.from(nodes || []).filter(Boolean);
        if (!cell || !candidates.length) return false;
        const pageRect = window.EditorGeometry.paperRect(page);
        const pageStyle = getComputedStyle(page);
        const availableHeight =
            pageRect.bottom -
            parseFloat(pageStyle.paddingBottom || "0") -
            window.EditorGeometry.paperRect(cell).top;
        const first = candidates[0];
        const last = candidates[candidates.length - 1];
        const firstStyle = getComputedStyle(first);
        const lastStyle = getComputedStyle(last);
        const groupHeight =
            renderedNodeBottom(last) -
            window.EditorGeometry.paperRect(first).top +
            parseFloat(firstStyle.marginTop || "0") +
            parseFloat(lastStyle.marginBottom || "0");
        return groupHeight > availableHeight + 1;
    }

    function stripDuplicateIds(root) {
        root.removeAttribute("id");
        root.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    }

    function firstFlowNode(cell) {
        // 20261201 perf: stop at the first flow node instead of listing all.
        if (!cell) return null;
        for (let node = cell.firstElementChild; node; node = node.nextElementSibling) {
            if (!isOverlayControl(node)) return node;
        }
        return null;
    }

    function insertAtFlowStart(cell, nodes) {
        const reference = firstFlowNode(cell);
        nodes.forEach((node) => cell.insertBefore(node, reference));
    }

    function continuationIndex(origin) {
        return document.querySelectorAll(
            `${AUTO_PAGE_SELECTOR}[data-pagination-origin="${CSS.escape(origin)}"]`
        ).length + 1;
    }

    function cloneContinuationPageShell(sourcePage, contentCell) {
        // Clone the path to the content cell, not its business subtree. Keep
        // every sibling (headers, colgroups, other rows and footers) unchanged.
        let source = contentCell;
        let copy = source.cloneNode(false);
        Array.from(source.childNodes).forEach((node) => {
            // The previous deep clone removed element children only.
            if (node.nodeType !== Node.ELEMENT_NODE) copy.appendChild(node.cloneNode(true));
        });
        while (source !== sourcePage) {
            const parent = source.parentNode;
            if (!parent) return null;
            const shell = parent.cloneNode(false);
            Array.from(parent.childNodes).forEach((node) => {
                shell.appendChild(node === source ? copy : node.cloneNode(true));
            });
            source = parent;
            copy = shell;
        }
        return copy;
    }

    function createContinuationPage(sourcePage) {
        const originalCell = getContentCell(sourcePage);
        if (!originalCell) return null;
        const origin = pageOrigin(sourcePage);
        const nextIndex = continuationIndex(origin);
        const page = cloneContinuationPageShell(sourcePage, originalCell);
        if (!page) return null;
        const sourceCell = getContentCell(page);
        if (!sourceCell) return null;

        page.querySelectorAll(".pagination-continuation-label").forEach(
            (label) => label.remove()
        );
        const sipocBeforeClear = sourcePage.querySelectorAll(".sipoc-step").length;
        const sipocInCellBeforeClear =
            originalCell.querySelectorAll(".sipoc-step").length;
        stripDuplicateIds(page);
        window.__paginationV32ContinuationTrace =
            window.__paginationV32ContinuationTrace || [];
        window.__paginationV32ContinuationTrace.push({
            origin,
            nextIndex,
            sipocBeforeClear,
            sipocInCellBeforeClear,
            sipocAfterClear: page.querySelectorAll(".sipoc-step").length,
            childCountAfterClear: sourceCell.children.length,
        });
        page.dataset.paginationContinuation = "true";
        page.removeAttribute("data-manual-page-break");
        page.removeAttribute("data-editor-page-break");
        page.removeAttribute("data-page-break");
        page.dataset.paginationOrigin = origin;
        page.dataset.paginationManaged = VERSION;
        page.dataset.moduleKey = `${origin}-continuation-${nextIndex}`;
        page.classList.remove("pagination-overflow");

        const label = document.createElement("div");
        label.className = "pagination-continuation-label no-print";
        label.contentEditable = "false";
        label.textContent = "自动续页";
        page.appendChild(label);

        sourcePage.insertAdjacentElement("afterend", page);
        return page;
    }

    function getOrCreateContinuation(page) {
        const origin = pageOrigin(page);
        const next = page.nextElementSibling;
        if (
            next &&
            next.dataset.paginationContinuation === "true" &&
            next.dataset.paginationOrigin === origin
        ) {
            return next;
        }
        return createContinuationPage(page);
    }

    function fragmentKey(prefix) {
        fragmentSequence += 1;
        return `${prefix}-${Date.now()}-${fragmentSequence}`;
    }

    function traceSipoc(event, details = {}) {
        window.__paginationV32SipocTrace =
            window.__paginationV32SipocTrace || [];
        window.__paginationV32SipocCounters =
            window.__paginationV32SipocCounters || {};
        window.__paginationV32SipocCounters[event] =
            (window.__paginationV32SipocCounters[event] || 0) + 1;
        window.__paginationV32SipocTrace.push({ event, ...details });
        if (window.__paginationV32SipocTrace.length > 1000) {
            window.__paginationV32SipocTrace.splice(
                0,
                window.__paginationV32SipocTrace.length - 1000
            );
        }
    }

    function editableTableForWrapper(wrapper) {
        return wrapper?.querySelector?.(":scope > table.editable-table, table.editable-table") || null;
    }

    function ensureLogicalTableId(wrapper) {
        const table = editableTableForWrapper(wrapper);
        if (!wrapper || !table) return "";
        if (
            table.dataset.paginationOriginalRowspans !== "true" &&
            Array.from(table.querySelectorAll("th[rowspan], td[rowspan]")).some(
                (cell) => Math.max(1, cell.rowSpan || 1) > 1
            )
        ) {
            table.dataset.paginationOriginalRowspans = "true";
            wrapper.dataset.paginationOriginalRowspans = "true";
        }
        if (
            !table.dataset.columnWidthsV32 &&
            typeof window.stabilizeEditorTable === "function"
        ) {
            window.stabilizeEditorTable(table);
        }
        const existingLogicalId =
            wrapper.dataset.paginationLogicalTableId ||
            table.dataset.paginationLogicalTableId ||
            "";
        const fragmentIdentity =
            wrapper.dataset.paginationNestedTableKey ||
            wrapper.dataset.paginationFragmentKey ||
            "";
        let logicalId =
            existingLogicalId ||
            fragmentIdentity ||
            table.getAttribute("data-uid") ||
            wrapper.getAttribute("data-uid");
        if (!existingLogicalId && !fragmentIdentity && logicalId) {
            const collision = Array.from(
                document.querySelectorAll(
                    `.editable-table-wrapper[data-pagination-logical-table-id="${CSS.escape(logicalId)}"]`
                )
            ).some((candidate) => candidate !== wrapper);
            if (collision) logicalId = fragmentKey("logical-table");
        }
        if (!logicalId) logicalId = fragmentKey("logical-table");
        if (wrapper.dataset.paginationLogicalTableId !== logicalId) wrapper.dataset.paginationLogicalTableId = logicalId;
        if (table.dataset.paginationLogicalTableId !== logicalId) table.dataset.paginationLogicalTableId = logicalId;
        return logicalId;
    }

    function logicalTableIdForNode(node) {
        const wrapper = node?.closest?.(".editable-table-wrapper");
        return wrapper ? ensureLogicalTableId(wrapper) : "";
    }

    function logicalTableWrappers(wrapper) {
        const logicalId = ensureLogicalTableId(wrapper);
        if (!logicalId) return wrapper ? [wrapper] : [];
        return Array.from(
            document.querySelectorAll(
                `.editable-table-wrapper[data-pagination-logical-table-id="${CSS.escape(logicalId)}"]`
            )
        ).filter((candidate) => editableTableForWrapper(candidate));
    }

    function buildTableGrid(table, proposedRowSpans = null, useStoredColumns = true) {
        const rows = Array.from(table?.rows || []);
        const matrix = [];
        const origins = new Map();
        rows.forEach((row, rowIndex) => {
            if (!matrix[rowIndex]) matrix[rowIndex] = [];
            let columnIndex = 0;
            Array.from(row.cells).forEach((cell) => {
                const storedColumn = useStoredColumns ? storedCellLogicalColumn(cell) : null;
                if (storedColumn !== null) columnIndex = storedColumn;
                while (matrix[rowIndex][columnIndex]) columnIndex += 1;
                const rowSpan = proposedRowSpans?.get(cell) ?? Math.max(
                    1,
                    Number.parseInt(cell.getAttribute("rowspan") || "1", 10) || 1
                );
                const colSpan = Math.max(
                    1,
                    Number.parseInt(cell.getAttribute("colspan") || "1", 10) || 1
                );
                origins.set(cell, {
                    row: rowIndex,
                    column: columnIndex,
                    rowSpan,
                    colSpan,
                });
                for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
                    if (!matrix[rowIndex + rowOffset]) {
                        matrix[rowIndex + rowOffset] = [];
                    }
                    for (
                        let columnOffset = 0;
                        columnOffset < colSpan;
                        columnOffset += 1
                    ) {
                        matrix[rowIndex + rowOffset][columnIndex + columnOffset] =
                            cell;
                    }
                }
                columnIndex += colSpan;
            });
        });
        return {
            rows,
            matrix,
            origins,
            columnCount: Math.max(0, ...matrix.map((row) => row?.length || 0)),
        };
    }

    function logicalTableGrid(wrapper) {
        const wrappers = logicalTableWrappers(wrapper);
        const matrix = [];
        const origins = new Map();
        const rows = [];
        let rowOffset = 0;
        let columnCount = 0;
        wrappers.forEach((candidate) => {
            const grid = buildTableGrid(editableTableForWrapper(candidate));
            grid.rows.forEach((row) => rows.push(row));
            grid.matrix.forEach((row, localRow) => {
                matrix[rowOffset + localRow] = row;
            });
            grid.origins.forEach((origin, cell) => {
                origins.set(cell, {
                    ...origin,
                    row: origin.row + rowOffset,
                });
            });
            rowOffset += grid.matrix.length;
            columnCount = Math.max(columnCount, grid.columnCount);
        });
        return { wrappers, rows, matrix, origins, columnCount };
    }

    function safeTailRows(table) {
        const body = table?.tBodies?.[0];
        const bodyRows = Array.from(body?.rows || []);
        if (bodyRows.length <= 1) return [];
        const grid = buildTableGrid({ rows: bodyRows });
        if (grid.rows.length <= 1) return [];
        let start = grid.rows.length - 1;
        let movedBoundary = true;
        while (movedBoundary) {
            movedBoundary = false;
            grid.origins.forEach((origin) => {
                if (
                    origin.row < start &&
                    origin.row + origin.rowSpan > start
                ) {
                    start = origin.row;
                    movedBoundary = true;
                }
            });
        }
        return start > 0 ? grid.rows.slice(start) : [];
    }

    function ensureRowspanKey(cell) {
        let key = cell.dataset.paginationRowspanKey;
        if (!key) {
            key = fragmentKey("rowspan");
            cell.dataset.paginationRowspanKey = key;
            cell.dataset.paginationRowspanRoot = "true";
        }
        if (!cell.dataset.paginationOriginalRowspan) {
            cell.dataset.paginationOriginalRowspan = String(
                Math.max(1, cell.rowSpan || 1)
            );
        }
        return key;
    }

    function storedCellLogicalColumn(cell) {
        const raw =
            cell?.dataset?.wordGridStart ||
            cell?.dataset?.editorRowFragmentColumn ||
            cell?.dataset?.paginationRowFragmentColumn;
        if (raw === undefined || raw === null || raw === "") return null;
        const column = Number.parseInt(raw, 10);
        return Number.isFinite(column) && column >= 0 ? column : null;
    }

    function setCellLogicalColumn(cell, column) {
        if (!cell || !Number.isFinite(column) || column < 0) return;
        const value = String(column);
        cell.dataset.editorRowFragmentColumn = value;
        cell.dataset.paginationRowFragmentColumn = value;
    }

    function refreshTableLogicalColumns(table) {
        if (!table) return;
        Array.from(table.rows || []).flatMap(row => Array.from(row.cells)).forEach((cell) => {
            delete cell.dataset.wordGridStart;
            delete cell.dataset.editorRowFragmentColumn;
            delete cell.dataset.paginationRowFragmentColumn;
        });
        const grid = buildTableGrid(table);
        grid.origins.forEach((origin, cell) => {
            setCellLogicalColumn(cell, origin.column);
        });
    }

    function cellLogicalColumn(cell, grid = null, fallback = null) {
        const stored = storedCellLogicalColumn(cell);
        if (stored !== null) return stored;
        const origin = grid?.origins?.get?.(cell);
        if (origin && Number.isFinite(origin.column)) return origin.column;
        return Number.isFinite(fallback) ? fallback : null;
    }

    function annotateRowLogicalColumns(row, grid = null) {
        Array.from(row?.cells || []).forEach((cell, index) => {
            const column = cellLogicalColumn(cell, grid, index);
            setCellLogicalColumn(cell, column);
        });
    }

    function rowCellsByLogicalColumn(row, grid = null) {
        const cells = new Map();
        let valid = true;
        Array.from(row?.cells || []).forEach((cell, index) => {
            const column = cellLogicalColumn(cell, grid, index);
            if (column === null || cells.has(column)) {
                valid = false;
                return;
            }
            setCellLogicalColumn(cell, column);
            cells.set(column, cell);
        });
        return { cells, valid };
    }

    function insertCellAtGridColumn(row, cell, column, origins) {
        setCellLogicalColumn(cell, column);
        const grid = { origins };
        const reference = Array.from(row.cells).find((candidate, index) => {
            const candidateColumn = cellLogicalColumn(candidate, grid, index);
            return candidateColumn !== null && candidateColumn > column;
        });
        row.insertBefore(cell, reference || null);
    }

    function normalizedVisibleCellText(value) {
        return String(value || "")
            .replace(/\u00a0/g, " ")
            .replace(/[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "")
            .trim();
    }

    function nodeHasVisibleCellText(node) {
        if (!node) return false;
        if (node.nodeType === Node.TEXT_NODE) {
            return !isNonContentNode(node) && Boolean(normalizedVisibleCellText(node.textContent));
        }
        if (node.nodeType !== Node.ELEMENT_NODE || isNonContentNode(node)) return false;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
            acceptNode(textNode) {
                return !isNonContentNode(textNode) && normalizedVisibleCellText(textNode.textContent)
                    ? NodeFilter.FILTER_ACCEPT
                    : NodeFilter.FILTER_SKIP;
            },
        });
        return Boolean(walker.nextNode());
    }

    function nodeHasVisibleCellContent(node) {
        if (node.nodeType === Node.TEXT_NODE) {
            return nodeHasVisibleCellText(node);
        }
        if (node.nodeType !== Node.ELEMENT_NODE || isNonContentNode(node)) return false;
        if (
            node.matches(
                "img, svg, canvas, video, audio, object, iframe, embed, table, hr, input, textarea, select, math-field, .math-formula, [data-flowchart-slot-id]"
            )
        ) {
            return true;
        }
        if (nodeHasVisibleCellText(node)) {
            return true;
        }
        return Array.from(
            node.querySelectorAll(
                "img, svg, canvas, video, audio, object, iframe, embed, table, hr, input, textarea, select, math-field, .math-formula, [data-flowchart-slot-id]"
            )
        ).some((candidate) => !isNonContentNode(candidate));
    }

    function compactCrossPageRowspanCell(cell) {
        removeGeneratedCellPlaceholders(cell);
        ensureCellFlowPlaceholder(cell);
    }

    function splitCrossingRowspans(grid, start, targetBody) {
        const firstMovedRow = grid.rows[start];
        if (!firstMovedRow) return;
        const crossings = Array.from(grid.origins.entries())
            .filter(
                ([, origin]) =>
                    origin.row < start &&
                    origin.row + origin.rowSpan > start
            )
            .sort((left, right) => left[1].column - right[1].column);

        crossings.forEach(([cell, origin]) => {
            const retainedSpan = start - origin.row;
            const continuedSpan = origin.rowSpan - retainedSpan;
            if (retainedSpan < 1 || continuedSpan < 1) return;

            const key = ensureRowspanKey(cell);
            compactCrossPageRowspanCell(cell);
            cell.rowSpan = retainedSpan;

            const continuation = cell.cloneNode(true);
            stripDuplicateIds(continuation);
            continuation.replaceChildren(createCellFlowPlaceholder());
            continuation.rowSpan = continuedSpan;
            continuation.dataset.paginationRowspanKey = key;
            continuation.dataset.paginationRowspanContinuation = "true";
            delete continuation.dataset.paginationRowspanRoot;

            const existing = targetBody.querySelector(
                `[data-pagination-rowspan-key="${CSS.escape(key)}"][data-pagination-rowspan-continuation="true"]`
            );
            if (existing) {
                continuation.rowSpan += Math.max(1, existing.rowSpan || 1);
                existing.remove();
            }
            insertCellAtGridColumn(
                firstMovedRow,
                continuation,
                origin.column,
                grid.origins
            );
        });
    }

    function splitCrossingRowspansForSharedRow(grid, start, targetRow) {
        if (!targetRow) return;
        const targetBody = targetRow.parentElement;
        const crossings = Array.from(grid.origins.entries())
            .filter(
                ([, origin]) =>
                    origin.row < start &&
                    origin.row + origin.rowSpan > start
            )
            .sort((left, right) => left[1].column - right[1].column);

        crossings.forEach(([cell, origin]) => {
            const retainedSpan = start - origin.row + 1;
            const continuedSpan = origin.rowSpan - (start - origin.row);
            if (retainedSpan < 1 || continuedSpan < 1) return;

            const key = ensureRowspanKey(cell);
            compactCrossPageRowspanCell(cell);
            cell.rowSpan = retainedSpan;

            const continuation = cell.cloneNode(true);
            stripDuplicateIds(continuation);
            continuation.replaceChildren(createCellFlowPlaceholder());
            continuation.rowSpan = continuedSpan;
            continuation.dataset.paginationRowspanKey = key;
            continuation.dataset.paginationRowspanContinuation = "true";
            continuation.dataset.paginationRowspanSharedRow = "true";
            delete continuation.dataset.paginationRowspanRoot;
            setCellLogicalColumn(continuation, origin.column);

            const existingInSharedRow = targetRow.querySelector(
                `[data-pagination-rowspan-key="${CSS.escape(key)}"][data-pagination-rowspan-continuation="true"]`
            );
            const existing = existingInSharedRow || targetBody?.querySelector(
                `[data-pagination-rowspan-key="${CSS.escape(key)}"][data-pagination-rowspan-continuation="true"]`
            );
            if (existing && existing !== continuation) {
                continuation.rowSpan = existingInSharedRow
                    ? Math.max(
                          continuation.rowSpan,
                          Math.max(1, existing.rowSpan || 1)
                      )
                    : continuation.rowSpan +
                      Math.max(1, existing.rowSpan || 1);
                existing.remove();
            }
            const reference = Array.from(targetRow.cells).find(
                (candidate, index) => {
                    const candidateColumn = cellLogicalColumn(
                        candidate,
                        null,
                        index
                    );
                    return (
                        candidateColumn !== null &&
                        candidateColumn > origin.column
                    );
                }
            );
            targetRow.insertBefore(continuation, reference || null);
        });
    }

    function moveSafeTableTail(table, targetBody) {
        const body = table?.tBodies?.[0];
        const rows = Array.from(body?.rows || []);
        if (rows.length <= 1 || !targetBody) return false;

        const grid = buildTableGrid({ rows });
        const start = rows.length - 1;
        splitCrossingRowspans(grid, start, targetBody);
        targetBody.insertBefore(rows[start], targetBody.firstChild);
        return true;
    }

    function mergeSplitRowspans(targetRoot, sourceRoot) {
        if (!targetRoot || !sourceRoot) return;
        const cellsByKey = new Map();
        [targetRoot, sourceRoot].forEach((scope) => {
            scope
                .querySelectorAll(
                    "[data-pagination-rowspan-key]"
                )
                .forEach((cell) => {
                    const key = cell.dataset.paginationRowspanKey;
                    if (!key) return;
                    if (!cellsByKey.has(key)) cellsByKey.set(key, []);
                    if (!cellsByKey.get(key).includes(cell)) {
                        cellsByKey.get(key).push(cell);
                    }
                });
        });
        cellsByKey.forEach((cells) => {
            const root =
                cells.find(
                    (cell) =>
                        cell.dataset.paginationRowspanRoot === "true"
                ) ||
                cells.find(
                    (cell) =>
                        cell.dataset.paginationRowspanContinuation !== "true"
                );
            if (!root) return;
            const continuations = cells.filter(
                (cell) =>
                    cell !== root &&
                    cell.dataset.paginationRowspanContinuation === "true"
            );
            if (!continuations.length) return;
            const structuralContinuations = continuations.filter(
                (continuation) =>
                    continuation.dataset.paginationRowspanSharedRow !==
                    "true"
            );
            const sharedContinuations = continuations.filter(
                (continuation) =>
                    continuation.dataset.paginationRowspanSharedRow ===
                    "true"
            );
            const originalSpan = Math.max(
                0,
                ...cells.map((cell) =>
                    Number(cell.dataset.paginationOriginalRowspan || 0)
                )
            );
            if (originalSpan > 0) {
                root.rowSpan = originalSpan;
            } else {
                root.rowSpan = Math.max(1, root.rowSpan || 1);
                if (structuralContinuations.length) {
                    root.rowSpan += structuralContinuations.reduce(
                        (span, continuation) =>
                            span + Math.max(1, continuation.rowSpan || 1),
                        0
                    );
                } else if (sharedContinuations.length) {
                    root.rowSpan +=
                        Math.max(
                            ...sharedContinuations.map((continuation) =>
                                Math.max(1, continuation.rowSpan || 1)
                            )
                        ) - 1;
                }
            }
            continuations.forEach((continuation) => {
                absorbRowspanContinuation(root, continuation);
                continuation.remove();
            });
        });
    }

    // Continuations are views of a business cell, not independent empty cells.
    // Preserve edits and the selection when those views are joined again.
    const mergedCellTargets = new WeakMap();
    const mergedRowTargets = new WeakMap();
    function absorbRowspanContinuation(root, continuation) {
        mergedCellTargets.set(continuation, root);
        window.EditorCommentState?.mergeSources(root, continuation);
        if (continuation.classList.contains("cell-selected")) root.classList.add("cell-selected");
        if (continuation.classList.contains("cell-selection-active")) root.classList.add("cell-selection-active");
        const nodes = orderedCellContentNodes(continuation);
        if (!nodes.length) return;
        // Independently edited rowspan views retain their existing separator;
        // authored blank lines must also survive when there is no visible text.
        if (editableHasVisibleContent(continuation) && editableHasVisibleContent(root)) {
            root.appendChild(document.createElement("br"));
        }
        removeGeneratedCellPlaceholders(root);
        nodes.forEach((node) => root.appendChild(node));
    }

    function rangeHasVisibleFlowContent(range) {
        const ancestor = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
            ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
        const hasAuthoredParagraph = Array.from(ancestor?.querySelectorAll(".para-block, .rich-block") || []).some((block) => {
            if (isNonContentNode(block)) return false;
            const generatedShell = block.dataset.paginationContinuationFragment === "true" ||
                (block.dataset.paginationFragmentKey && block.dataset.paginationFragmentRoot !== "true");
            if (generatedShell && !nodeHasVisibleCellContent(block)) return false;
            const parent = block.parentNode;
            const index = Array.prototype.indexOf.call(parent.childNodes, block);
            return range.comparePoint(parent, index) === 0 && range.comparePoint(parent, index + 1) === 0;
        });
        if (hasAuthoredParagraph) return true;
        const gap = range.cloneContents();
        gap.querySelectorAll(".no-print, .delete-btn-wrapper, .pagination-continuation-label").forEach((node) => node.remove());
        return Array.from(gap.childNodes).some(nodeHasVisibleCellContent);
    }

    function tableIsAtFlowTail(table, flowRoot) {
        if (!table || !flowRoot?.contains(table)) return false;
        const wrapper = table.closest(".matrix-wrapper, .editable-table-wrapper") || table;
        if (wrapper === flowRoot) return true;
        const range = document.createRange();
        range.setStartAfter(wrapper);
        range.setEnd(flowRoot, flowRoot.childNodes.length);
        return !rangeHasVisibleFlowContent(range);
    }

    function rejoinSamePageTableFragments(scope = document) {
        let joined = 0;
        const tableSelector = "table.editable-table, table.premium-matrix";
        const pages = Array.from(scope.querySelectorAll(PAGE_SELECTOR));
        if (scope.matches?.(PAGE_SELECTOR)) pages.unshift(scope);
        const headingModel = (table) => Array.from(table.tHead?.rows || []).map((row) =>
            Array.from(row.cells).map((cell) => {
                const clone = cell.cloneNode(true);
                clone.querySelectorAll(".no-print, .comment-badge").forEach((node) => node.remove());
                const media = Array.from(clone.querySelectorAll("img, svg, canvas, video, audio, object, iframe, embed"))
                    .map((node) => node.outerHTML);
                return [normalizedVisibleCellText(clone.textContent), cell.colSpan, cell.rowSpan, media];
            }));
        const sameIdentity = (target, source) => {
            const left = target.wrapper.dataset;
            const right = source.wrapper.dataset;
            const leftId = target.table.dataset.paginationLogicalTableId;
            const rightId = source.table.dataset.paginationLogicalTableId;
            if (leftId && rightId && leftId !== rightId) return false;
            let sharedKey = false;
            for (const key of ["paginationFragmentKey", "paginationNestedTableKey"]) {
                if (!left[key] || !right[key]) continue;
                if (left[key] !== right[key]) return false;
                sharedKey = true;
            }
            const isRoot = (data) => data.paginationFragmentRoot === "true" || data.paginationNestedTableRoot === "true";
            if (isRoot(left) && isRoot(right)) return false;
            if (sharedKey) return true;
            const paginationPart = (data) => data.paginationFragmentType === "table" ||
                data.paginationContinuationFragment === "true" || data.paginationNestedTableFragment === "true";
            return Boolean(leftId && leftId === rightId && (paginationPart(left) || paginationPart(right)));
        };
        const hasContentBetween = (target, source) => {
            const range = document.createRange();
            range.setStartAfter(target);
            range.setEndBefore(source);
            return rangeHasVisibleFlowContent(range);
        };
        pages.forEach((page) => {
            let previous = null;
            const parts = Array.from(page.querySelectorAll(tableSelector)).filter((table) => table.closest(PAGE_SELECTOR) === page)
                .map((table) => ({ table, wrapper: table.closest(".matrix-wrapper, .editable-table-wrapper") }))
                .filter(({ table, wrapper }) => wrapper && wrapper.querySelector(":scope > table") === table);
            parts.forEach((source) => {
                const target = previous;
                if (!target || !target.wrapper.isConnected || !source.wrapper.isConnected ||
                    target.table.matches(".premium-matrix") !== source.table.matches(".premium-matrix") ||
                    target.table.tBodies.length !== 1 || source.table.tBodies.length !== 1 ||
                    target.table.tFoot || source.table.tFoot ||
                    target.wrapper.closest("td, th") !== source.wrapper.closest("td, th") ||
                    !sameIdentity(target, source) ||
                    JSON.stringify(headingModel(target.table)) !== JSON.stringify(headingModel(source.table)) ||
                    (target.table.caption?.textContent || "") !== (source.table.caption?.textContent || "") ||
                    hasContentBetween(target.wrapper, source.wrapper)) {
                    previous = source;
                    return;
                }
                // Legacy inline comment anchors in a repeated header must already
                // exist in the retained header; never discard a distinct comment.
                const legacyIds = (head) => Array.from(head?.querySelectorAll("[data-comment-id], [data-comment-ids], [data-cid]") || [])
                    .flatMap((node) => `${node.dataset.commentId || ""} ${node.dataset.commentIds || ""} ${node.dataset.cid || ""}`.split(/[\s,]+/).filter(Boolean));
                const retainedHeaderIds = new Set(legacyIds(target.table.tHead));
                if (legacyIds(source.table.tHead).some((id) => !retainedHeaderIds.has(id))) {
                    previous = source;
                    return;
                }
                const targetHeaders = Array.from(target.table.tHead?.querySelectorAll("th, td") || []);
                Array.from(source.table.tHead?.querySelectorAll("th, td") || []).forEach((cell, index) => {
                    const retained = targetHeaders[index];
                    window.EditorCommentState?.mergeSources(retained, cell);
                    if (cell === activeMatrixCell) activeMatrixCell = retained;
                    if (cell === activeTableCell) activeTableCell = retained;
                    if (cell === logicalSelectionAnchor) logicalSelectionAnchor = retained;
                });
                for (const key of ["paginationFragmentKey", "paginationNestedTableKey"]) {
                    if (!target.wrapper.dataset[key] && source.wrapper.dataset[key]) target.wrapper.dataset[key] = source.wrapper.dataset[key];
                }
                if (source.wrapper.dataset.paginationFragmentRoot === "true") {
                    target.wrapper.dataset.paginationFragmentRoot = "true";
                    delete target.wrapper.dataset.paginationContinuationFragment;
                }
                if (source.wrapper.dataset.paginationNestedTableRoot === "true") {
                    target.wrapper.dataset.paginationNestedTableRoot = "true";
                    delete target.wrapper.dataset.paginationNestedTableFragment;
                }
                // Join only physical table shells. Rowspan/row continuations are
                // resolved by the existing local pass, never by full-span restore.
                const owner = source.wrapper.closest(".rich-block");
                Array.from(source.table.tBodies[0].rows).forEach((row) => target.table.tBodies[0].appendChild(row));
                if (activeMatrixWrapper === source.wrapper) activeMatrixWrapper = target.wrapper;
                if (activeTableWrapper === source.wrapper) activeTableWrapper = target.wrapper;
                source.wrapper.remove();
                if (owner) {
                    const remainder = document.createRange();
                    remainder.selectNodeContents(owner);
                    if (!rangeHasVisibleFlowContent(remainder)) owner.remove();
                }
                joined += 1;
            });
        });
        return joined;
    }

    function rejoinSamePageRowspans(scope = document) {
        const rowParts = new Map();
        scope.querySelectorAll('tr[data-editor-row-fragment-key], tr[data-pagination-row-fragment-key]').forEach(row => {
            const key = row.dataset.editorRowFragmentKey || row.dataset.paginationRowFragmentKey;
            if (!rowParts.has(key)) rowParts.set(key, []);
            rowParts.get(key).push(row);
        });
        scope.querySelectorAll(RESIZABLE_TABLE_SELECTOR).forEach((table) => {
            Array.from(table.tBodies).forEach((body) => {
                const rows = Array.from(body.rows);
                const localRowKeys = new Set();
                const removedRows = new Set();
                const partialRows = new Map();
                rowParts.forEach((parts, key) => {
                    const local = parts.filter(row => row.parentElement === body);
                    if (local.length < 2) return;
                    const first = local[0];
                    const start = rows.indexOf(first);
                    if (local.some((row, index) => rows[start + index] !== row ||
                        (index && row.dataset.editorRowFragmentContinuation !== "true" && row.dataset.paginationRowFragmentContinuation !== "true"))) return;
                    if (local.length < parts.length || (first.dataset.editorRowFragmentRoot !== "true" && first.dataset.paginationRowFragmentRoot !== "true")) {
                        // Keep one identifiable piece per page so a later save
                        // can still rejoin it to its root on another page.
                        const model = row => Array.from(row.cells, (c, i) => [cellLogicalColumn(c, null, i), c.colSpan].join(":")).join("|");
                        const columns = model(first);
                        if (local.some(row => model(row) !== columns)) return;
                        partialRows.set(key, first);
                    }
                    localRowKeys.add(key);
                    local.slice(1).forEach(row => removedRows.add(row));
                });
                const groups = new Map();
                rows.forEach((row, index) => Array.from(row.cells).forEach((cell) => {
                    const key = cell.dataset.paginationRowspanKey;
                    if (!key) return;
                    if (!groups.has(key)) groups.set(key, []);
                    groups.get(key).push({ cell, index });
                }));
                groups.forEach((parts) => {
                    if (parts.length < 2) return;
                    const first = parts[0];
                    let end = first.index + Math.max(1, first.cell.rowSpan);
                    for (const part of parts.slice(1)) {
                        if (part.cell.dataset.paginationRowspanContinuation !== "true" || part.index > end) break;
                        end = Math.max(end, part.index + Math.max(1, part.cell.rowSpan));
                        absorbRowspanContinuation(first.cell, part.cell);
                        part.cell.remove();
                    }
                    first.cell.rowSpan = Math.min(rows.length, end) - first.index;
                });
                if (localRowKeys.size) {
                    // Spans above are physical row counts. Removing a duplicate
                    // display row must reduce every span crossing it, once.
                    // Do not write that display count into originalRowspan.
                    const spans = rows.flatMap((row, index) => Array.from(row.cells).map(cell => ({
                        cell,
                        span: Math.max(1, cell.rowSpan - rows.slice(index, index + cell.rowSpan).filter(part => removedRows.has(part)).length),
                    })));
                    mergeSplitTableRows(table, null, localRowKeys, partialRows);
                    spans.forEach(({cell, span}) => { if (cell.parentElement?.parentElement === body) cell.rowSpan = span; });
                }
            });
            // Partial rows retain their column identity across pages. Ordinary
            // rows in a complete grid must use their final, visible columns.
            const expected = table.querySelectorAll(":scope > colgroup > col").length;
            if (!expected || !table.querySelector("[data-editor-row-fragment-column], [data-pagination-row-fragment-column]") ||
                table.querySelector("[data-word-grid-start]")) return;
            const physical = buildTableGrid(table, null, false);
            if (physical.columnCount !== expected || physical.rows.length !== physical.matrix.length ||
                physical.matrix.some(row => row.length !== expected || Array.from(row).some(cell => !cell))) return;
            physical.origins.forEach(({column}, cell) => {
                const row = cell.parentElement;
                if (!row.dataset.editorRowFragmentKey && !row.dataset.paginationRowFragmentKey &&
                    storedCellLogicalColumn(cell) !== null && storedCellLogicalColumn(cell) !== column) {
                    setCellLogicalColumn(cell, column);
                }
            });
        });
    }

    function cleanupSplitRowspans(root) {
        root
            ?.querySelectorAll?.(
                "[data-pagination-rowspan-key], [data-pagination-rowspan-root], [data-pagination-rowspan-continuation]"
            )
            .forEach((cell) => {
                // A business row may take two physical rows. Once its pieces
                // rejoin, discard the extra physical span along with its key.
                const businessSpan = Number(cell.dataset.paginationOriginalRowspan);
                if (cell.dataset.paginationRowspanRoot === "true" &&
                    Number.isInteger(businessSpan) && businessSpan > 0 && cell.rowSpan > businessSpan) {
                    cell.rowSpan = businessSpan;
                }
                delete cell.dataset.paginationRowspanKey;
                delete cell.dataset.paginationRowspanRoot;
                delete cell.dataset.paginationRowspanContinuation;
                delete cell.dataset.paginationRowspanSharedRow;
                delete cell.dataset.paginationOriginalRowspan;
            });
    }

    function clearSplitTableRowMetadata(root) {
        root
            ?.querySelectorAll?.(
                "[data-editor-row-fragment-key], [data-pagination-row-fragment-key]"
            )
            .forEach((row) => {
                delete row.dataset.editorRowFragmentKey;
                delete row.dataset.editorRowFragmentRoot;
                delete row.dataset.editorRowFragmentContinuation;
                delete row.dataset.paginationRowFragmentKey;
                delete row.dataset.paginationRowFragmentRoot;
                delete row.dataset.paginationRowFragmentContinuation;
                delete row.dataset.paginationGeneratedRow;
            });
        root
            ?.querySelectorAll?.(
                "[data-editor-row-fragment-column], [data-pagination-row-fragment-column]"
            )
            .forEach((cell) => {
                delete cell.dataset.editorRowFragmentColumn;
                delete cell.dataset.paginationRowFragmentColumn;
            });
    }

    function mergeEquivalentInlineRuns(root) {
        const mergeableTags = new Set([
            "SPAN",
            "FONT",
            "B",
            "STRONG",
            "I",
            "EM",
            "U",
            "S",
        ]);
        const attributeSignature = (element) =>
            Array.from(element.attributes || [])
                .map((attribute) => `${attribute.name}=${attribute.value}`)
                .sort()
                .join("|");
        const parents = [root, ...Array.from(root?.querySelectorAll?.("*") || [])];
        parents.reverse().forEach((parent) => {
            let node = parent.firstChild;
            while (node) {
                const next = node.nextSibling;
                if (
                    node.nodeType === Node.TEXT_NODE &&
                    next?.nodeType === Node.TEXT_NODE
                ) {
                    node.textContent += next.textContent || "";
                    next.remove();
                    continue;
                }
                if (
                    node.nodeType === Node.ELEMENT_NODE &&
                    next?.nodeType === Node.ELEMENT_NODE &&
                    node.tagName === next.tagName &&
                    mergeableTags.has(node.tagName) &&
                    attributeSignature(node) === attributeSignature(next)
                ) {
                    while (next.firstChild) node.appendChild(next.firstChild);
                    next.remove();
                    continue;
                }
                node = next;
            }
        });
    }

    function isNonContentNode(node) {
        const element = node?.nodeType === Node.ELEMENT_NODE
            ? node
            : node?.parentElement;
        return Boolean(
            element &&
            (element.matches(".no-print, .delete-btn-wrapper") ||
                element.closest?.(".no-print, .delete-btn-wrapper"))
        );
    }

    function meaningfulCellChildren(cell) {
        return Array.from(cell?.childNodes || []).filter((node) => {
            if (isNonContentNode(node)) return false;
            if (node.nodeType === Node.TEXT_NODE) {
                return Boolean(normalizedVisibleCellText(node.textContent));
            }
            if (node.nodeName === "BR") return false;
            return nodeHasVisibleCellContent(node);
        });
    }

    // Visibility is appropriate for fit candidates, not for moving a DOM
    // sequence. In particular, authored BRs, whitespace and empty paragraphs
    // must stay beside their original text while a cell is split and joined.
    function isGeneratedCellPlaceholder(node) {
        return node?.nodeType === Node.ELEMENT_NODE &&
            node.nodeName === "BR" &&
            node.dataset.paginationCellPlaceholder === "true";
    }

    function orderedCellContentNodes(cell) {
        return Array.from(cell?.childNodes || []).filter((node) =>
            !isNonContentNode(node) && !isGeneratedCellPlaceholder(node)
        );
    }

    function createCellFlowPlaceholder() {
        const placeholder = document.createElement("br");
        placeholder.dataset.paginationCellPlaceholder = "true";
        return placeholder;
    }

    function removeGeneratedCellPlaceholders(cell) {
        Array.from(cell?.childNodes || []).forEach((node) => {
            if (isGeneratedCellPlaceholder(node)) node.remove();
        });
    }

    function ensureCellFlowPlaceholder(cell) {
        if (orderedCellContentNodes(cell).length) {
            removeGeneratedCellPlaceholders(cell);
        } else if (!Array.from(cell?.childNodes || []).some(isGeneratedCellPlaceholder)) {
            cell.appendChild(createCellFlowPlaceholder());
        }
    }

    function rowHasStoredCellFlow(row) {
        return Array.from(row?.cells || []).some((cell) =>
            orderedCellContentNodes(cell).length > 0
        );
    }

    function visibleCellChildren(cell) {
        return Array.from(cell?.childNodes || []).filter(
            (node) => !isNonContentNode(node) && nodeHasVisibleCellContent(node)
        );
    }

    function rowHasVisibleCellContent(row) {
        return Array.from(row?.cells || []).some((cell) =>
            Array.from(cell.childNodes || []).some(
                (node) => !isNonContentNode(node) && nodeHasVisibleCellContent(node)
            )
        );
    }

    function pruneEmptyGeneratedTableFragments(root) {
        if (!root) return 0;
        let removed = 0;
        root
            .querySelectorAll(
                'tr[data-pagination-generated-row="true"], tr[data-editor-row-fragment-continuation="true"], tr[data-pagination-row-fragment-continuation="true"]'
            )
            .forEach((row) => {
                if (rowHasStoredCellFlow(row)) return;
                row.remove();
                removed += 1;
            });
        root
            .querySelectorAll(".matrix-wrapper, .editable-table-wrapper")
            .forEach((wrapper) => {
                const body = wrapper.querySelector(":scope > table tbody, table tbody");
                const generated =
                    (wrapper.dataset.paginationFragmentType === "table" &&
                        wrapper.dataset.paginationFragmentRoot !== "true") ||
                    wrapper.dataset.paginationNestedTableFragment === "true";
                if (!generated || body?.rows?.length) return;
                const owner = wrapper.closest(".rich-block");
                wrapper.remove();
                removeEmptyRichTableOwner(owner || wrapper);
                removed += 1;
            });
        root
            .querySelectorAll(
                '.sipoc-table[data-pagination-sipoc-table-fragment="true"]'
            )
            .forEach((table) => {
                const body = table.tBodies?.[0];
                if (
                    Array.from(body?.rows || []).some(
                        rowHasStoredCellFlow
                    )
                ) {
                    return;
                }
                table.remove();
                removed += 1;
            });
        root
            .querySelectorAll(
                '.sipoc-step[data-pagination-sipoc-step-fragment="true"]'
            )
            .forEach((step) => {
                const body = step.querySelector(":scope > .sipoc-body");
                if (editableHasVisibleContent(body)) return;
                step.remove();
                removed += 1;
            });
        root
            .querySelectorAll(
                '[data-pagination-fragment-type="sipoc"]:not([data-pagination-fragment-root="true"])'
            )
            .forEach((container) => {
                if (editableHasVisibleContent(container)) return;
                container.remove();
                removed += 1;
            });
        return removed;
    }

    function editableHasVisibleContent(editable) {
        if (!editable) return false;
        const text = normalizedVisibleCellText(editable.textContent);
        if (text) return true;
        return Boolean(
            editable.matches?.("[data-flowchart-slot-id]") ||
            editable.querySelector(
                "img, table, svg, canvas, video, audio, iframe, object, embed, hr, input, textarea, select, [data-flowchart-slot-id]"
            )
        );
    }

    function pruneEmptyGeneratedTextFragments() {
        document
            .querySelectorAll(
                "#document-wrapper [data-pagination-fragment-type='text']:not([data-pagination-fragment-root='true'])"
            )
            .forEach((fragment) => {
                if (editableHasVisibleContent(blockTextEditable(fragment))) {
                    return;
                }
                fragment.remove();
            });
    }

    function nestedTailUnit(sourceCell) {
        const sourceChildren = orderedCellContentNodes(sourceCell);
        if (sourceChildren.length !== 1) return null;
        let container = sourceChildren[0];
        while (
            container?.nodeType === Node.ELEMENT_NODE &&
            !container.matches("[data-flowchart-slot-id]") &&
            container.matches(
                "div, section, article, main, aside, ul, ol, blockquote"
            )
        ) {
            const children = orderedCellContentNodes(container);
            if (children.length > 1) return children[children.length - 1];
            if (
                children.length !== 1 ||
                children[0].nodeType !== Node.ELEMENT_NODE
            ) {
                return null;
            }
            container = children[0];
        }
        return null;
    }

    function prependElementBranch(sourceCell, sourceNode, targetCell) {
        if (!sourceCell || !sourceNode || !targetCell) return false;
        const ancestors = [];
        let parent = sourceNode.parentElement;
        while (parent && parent !== sourceCell) {
            ancestors.push(parent);
            parent = parent.parentElement;
        }
        if (parent !== sourceCell) return false;

        let branch = sourceNode;
        ancestors.forEach((ancestor) => {
            const clone = ancestor.cloneNode(false);
            stripDuplicateIds(clone);
            clone.appendChild(branch);
            branch = clone;
        });
        removeGeneratedCellPlaceholders(targetCell);
        targetCell.insertBefore(branch, targetCell.firstChild);
        ancestors.forEach((ancestor) => {
            if (
                ancestor.isConnected &&
                orderedCellContentNodes(ancestor).length === 0
            ) {
                ancestor.remove();
            }
        });
        return true;
    }

    function lastCellFlowNode(root) {
        let node = root;
        while (
            node?.nodeType === Node.ELEMENT_NODE &&
            !node.matches("[data-flowchart-slot-id]")
        ) {
            const children = orderedCellContentNodes(node);
            if (!children.length) break;
            node = children[children.length - 1];
        }
        return node;
    }

    function prependTextBranch(sourceCell, sourceTextNode, targetCell, text) {
        let branch = document.createTextNode(text);
        let parent = sourceTextNode.parentElement;
        while (parent && parent !== sourceCell) {
            const clone = parent.cloneNode(false);
            clone.appendChild(branch);
            branch = clone;
            parent = parent.parentElement;
        }
        removeGeneratedCellPlaceholders(targetCell);
        targetCell.insertBefore(branch, targetCell.firstChild);
    }

    function moveCellTailForFit(sourceCell, targetCell, page) {
        const children = orderedCellContentNodes(sourceCell);
        if (!children.length) return false;
        const last = children[children.length - 1];
        const nestedTail = nestedTailUnit(sourceCell);
        if (
            nestedTail &&
            prependElementBranch(sourceCell, nestedTail, targetCell)
        ) {
            return true;
        }
        // Descend through the real DOM tail, not merely the last text node.
        // A trailing BR/image/empty inline run must move before earlier text.
        const tail = lastCellFlowNode(last);
        const textNode = tail?.nodeType === Node.TEXT_NODE ? tail : null;
        if (
            tail && tail !== last && !textNode &&
            prependElementBranch(sourceCell, tail, targetCell)
        ) {
            return true;
        }
        const text = textNode?.textContent || "";

        const textBlock = textNode?.parentElement?.closest?.(
            "li, p, blockquote, pre, h1, h2, h3, h4, h5, h6"
        );
        if (textNode && text.length > 1) {
            let low = 0;
            let high = text.length - 1;
            let best = -1;
            while (low <= high) {
                const middle = Math.floor((low + high) / 2);
                textNode.textContent = text.slice(0, middle);
                if (pageOverflows(page)) {
                    high = middle - 1;
                } else {
                    best = middle;
                    low = middle + 1;
                }
            }
            if (best > 0 && best < text.length) {
                textNode.textContent = text.slice(0, best);
                prependTextBranch(
                    sourceCell,
                    textNode,
                    targetCell,
                    text.slice(best)
                );
                return true;
            }
            textNode.textContent = text;
        }

        if (
            textBlock &&
            sourceCell.contains(textBlock) &&
            !nodeExceedsPrintablePage(textBlock, page) &&
            prependElementBranch(sourceCell, textBlock, targetCell)
        ) {
            return true;
        }

        if (
            textNode &&
            textNode.parentElement !== sourceCell &&
            prependElementBranch(sourceCell, textNode, targetCell)
        ) {
            return true;
        }

        removeGeneratedCellPlaceholders(targetCell);
        targetCell.insertBefore(last, targetCell.firstChild);
        return true;
    }

    function cloneEmptyContinuationRow(sourceRow) {
        const sourceCells = Array.from(sourceRow.cells);
        let rowKey =
            sourceRow.dataset.editorRowFragmentKey ||
            sourceRow.dataset.paginationRowFragmentKey;
        if (!rowKey) {
            rowKey = fragmentKey("table-row");
            sourceRow.dataset.paginationRowFragmentKey = rowKey;
            sourceRow.dataset.paginationRowFragmentRoot = "true";
            sourceRow.dataset.editorRowFragmentKey = rowKey;
            sourceRow.dataset.editorRowFragmentRoot = "true";
        }
        const row = sourceRow.cloneNode(true);
        if (sourceRow.closest("table:is(.clipboard-editable-table, .office-imported-table)")) row.style.removeProperty("height");
        row.querySelectorAll(".no-print, .delete-btn-wrapper").forEach((node) =>
            node.remove()
        );
        row.dataset.paginationRowFragmentKey = rowKey;
        row.dataset.paginationRowFragmentContinuation = "true";
        delete row.dataset.paginationRowFragmentRoot;
        row.dataset.editorRowFragmentKey = rowKey;
        row.dataset.editorRowFragmentContinuation = "true";
        delete row.dataset.editorRowFragmentRoot;
        row.dataset.paginationGeneratedRow = "true";
        Array.from(row.cells).forEach((cell, index) => {
            const sourceCell = sourceCells[index];
            const column = cellLogicalColumn(sourceCell, null, index);
            setCellLogicalColumn(cell, column);
            cell.replaceChildren();
            cell.contentEditable = "true";
            cell.rowSpan = 1;
            cell.removeAttribute("rowspan");
            delete cell.dataset.paginationRowspanKey;
            delete cell.dataset.paginationRowspanRoot;
            delete cell.dataset.paginationRowspanContinuation;
            delete cell.dataset.paginationRowspanSharedRow;
            delete cell.dataset.paginationOriginalRowspan;
        });
        return row;
    }

    function cellContentHeight(cell) {
        if (!cell) return 0;
        const range = document.createRange();
        range.selectNodeContents(cell);
        const rect = window.EditorGeometry.paperRect(range);
        return Math.max(
            rect.height || 0,
            ...Array.from(cell.children)
                .filter((node) => !isNonContentNode(node))
                .map((node) => window.EditorGeometry.paperRect(node).height || 0),
            0
        );
    }

    function splitTallTableRow(table, targetBody, page) {
        const sourceBody = table?.tBodies?.[0];
        const sourceRow = sourceBody?.rows?.[sourceBody.rows.length - 1];
        if (!sourceRow || !targetBody) return false;
        const sourceRowSnapshot = sourceRow.cloneNode(true);
        const sourceCells = Array.from(sourceRow.cells);
        const grid = buildTableGrid(table);
        const crossingOrigins = Array.from(grid.origins.entries())
            .filter(
                ([, origin]) =>
                    origin.row < grid.rows.length - 1 &&
                    origin.row + origin.rowSpan > grid.rows.length - 1
            )
            .map(([cell, origin]) => ({
                column: origin.column,
                row: origin.row,
                rowSpan: origin.rowSpan,
                continuation:
                    cell.dataset.paginationRowspanContinuation === "true",
                text: String(cell.textContent || "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .slice(0, 80),
            }));
        if (
            crossingOrigins.length ||
            sourceCells.some(
                (cell) =>
                    Math.max(1, cell.rowSpan || 1) > 1 ||
                    cell.dataset.paginationRowspanContinuation === "true"
            )
        ) {
            return false;
        }
        annotateRowLogicalColumns(sourceRow, grid);
        const sourceColumnState = rowCellsByLogicalColumn(sourceRow, grid);
        if (
            !sourceColumnState.valid ||
            sourceColumnState.cells.size !== sourceCells.length
        ) {
            return false;
        }
        const sourceEntries = sourceCells.map((cell, index) => ({
            cell,
            column: cellLogicalColumn(cell, grid, index),
        }));
        const targetRow = cloneEmptyContinuationRow(sourceRow);
        const sharedRowspans = [];
        const sharedRowspanColumns = new Set();
        sourceEntries.forEach(({ cell, column }) => {
            const key = cell.dataset.paginationRowspanKey;
            if (
                !key ||
                cell.dataset.paginationRowspanRoot !== "true"
            ) {
                return;
            }
            const firstTargetRow = targetBody.rows?.[0] || null;
            if (!firstTargetRow) return;
            const existingContinuation = Array.from(
                firstTargetRow.cells
            ).find(
                (candidate, index) =>
                    candidate.parentElement === firstTargetRow &&
                    candidate.closest("tbody") === targetBody &&
                    candidate.dataset.paginationRowspanKey === key &&
                    candidate.dataset.paginationRowspanContinuation ===
                        "true" &&
                    cellLogicalColumn(candidate, null, index) === column
            );
            if (!existingContinuation) return;
            const duplicate = Array.from(targetRow.cells).find(
                (candidate, index) =>
                    cellLogicalColumn(candidate, null, index) === column
            );
            if (!duplicate) return;
            sharedRowspans.push({
                column,
                duplicate,
                existingContinuation,
            });
            sharedRowspanColumns.add(column);
        });
        const targetColumnState = rowCellsByLogicalColumn(targetRow);
        if (
            !targetColumnState.valid ||
            targetColumnState.cells.size !== sourceColumnState.cells.size
        ) {
            return false;
        }
        const targetCells = Array.from(targetRow.cells);
        targetBody.insertBefore(targetRow, targetBody.firstChild);

        const tallRowDebug = {
            logicalId:
                table.dataset.paginationLogicalTableId ||
                table.dataset.uid ||
                "",
            sourceText: String(sourceRow.textContent || "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 240),
            sourceCellCount: sourceCells.length,
            sourceCells: sourceEntries.map(({ cell, column }, index) => ({
                index,
                column,
                rowSpan: Math.max(1, cell.rowSpan || 1),
                continuation:
                    cell.dataset.paginationRowspanContinuation === "true",
                text: String(cell.textContent || "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .slice(0, 80),
            })),
            crossingOrigins,
            targetCellCountBeforeCrossings: targetCells.length,
        };

        let moved = false;
        let safety = 0;
        while (
            pageOverflows(page) &&
            safety < MAX_TALL_ROW_SPLIT_STEPS
        ) {
            const candidates = sourceCells
                .map((cell, index) => {
                    const column = sourceEntries[index]?.column;
                    return {
                        source: cell,
                        target: targetColumnState.cells.get(column),
                        column,
                        height: cellContentHeight(cell),
                        hasContent: orderedCellContentNodes(cell).length > 0,
                    };
                })
                .filter(
                    (entry) =>
                        entry.target &&
                        entry.hasContent &&
                        !sharedRowspanColumns.has(entry.column)
                )
                .sort((left, right) => right.height - left.height);
            const candidate = candidates[0];
            if (
                !candidate ||
                !moveCellTailForFit(
                    candidate.source,
                    candidate.target,
                    page
                )
            ) {
                break;
            }
            moved = true;
            safety += 1;
        }
        if (!moved) {
            targetRow.remove();
            return false;
        }
        if (
            sourceCells.every(
                (cell) => orderedCellContentNodes(cell).length === 0
            )
        ) {
            targetRow.remove();
            const restoreAttributes = (target, snapshot) => {
                Array.from(target.attributes).forEach((attribute) =>
                    target.removeAttribute(attribute.name)
                );
                Array.from(snapshot.attributes).forEach((attribute) =>
                    target.setAttribute(attribute.name, attribute.value)
                );
            };
            restoreAttributes(sourceRow, sourceRowSnapshot);
            const snapshotCells = Array.from(sourceRowSnapshot.cells);
            sourceCells.forEach((cell, index) => {
                const snapshotCell = snapshotCells[index];
                if (!snapshotCell) return;
                restoreAttributes(cell, snapshotCell);
                cell.replaceChildren(
                    ...Array.from(snapshotCell.childNodes).map((node) =>
                        node.cloneNode(true)
                    )
                );
            });
            return false;
        }
        sharedRowspans.forEach(
            ({ column, duplicate, existingContinuation }) => {
                existingContinuation.rowSpan =
                    Math.max(1, existingContinuation.rowSpan || 1) + 1;
                existingContinuation.dataset.paginationRowspanSharedRow =
                    "true";
                setCellLogicalColumn(existingContinuation, column);
                targetRow.insertBefore(existingContinuation, duplicate);
                duplicate.remove();
            }
        );
        splitCrossingRowspansForSharedRow(
            grid,
            grid.rows.length - 1,
            targetRow
        );
        tallRowDebug.targetCellCountAfterCrossings = targetRow.cells.length;
        tallRowDebug.targetCells = Array.from(targetRow.cells).map(
            (cell, index) => ({
                index,
                column:
                    cell.dataset.editorRowFragmentColumn ||
                    cell.dataset.paginationRowFragmentColumn ||
                    "",
                rowSpan: Math.max(1, cell.rowSpan || 1),
                continuation:
                    cell.dataset.paginationRowspanContinuation === "true",
                text: String(cell.textContent || "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .slice(0, 80),
            })
        );
        window.__paginationV32TallRowDebug = Array.from(
            window.__paginationV32TallRowDebug || []
        )
            .concat(tallRowDebug)
            .slice(-200);
        sourceCells.forEach(ensureCellFlowPlaceholder);
        Array.from(targetRow.cells).forEach(ensureCellFlowPlaceholder);
        return true;
    }

    function shouldSplitTailRowIntoRemainingSpace(table, page) {
        if (!table || !page || !pageOverflows(page)) return false;
        const body = table.tBodies?.[0];
        const row = body?.rows?.[body.rows.length - 1];
        if (!row) return false;
        // 20261201 perf: the cheap row-height test runs before the full-page metrics.
        const rowRect = window.EditorGeometry.paperRect(row);
        if (rowRect.height < 72) return false;
        const metrics = pageOverflowMetrics(page);
        if (!metrics) return false;
        const retainedHeight = rowRect.height - metrics.overflowBy;
        if (retainedHeight < 48 || metrics.overflowBy < 8) return false;
        return Array.from(row.cells).some((cell) => {
            const text = (cell.textContent || "")
                .replace(/[\u200B-\u200D\uFEFF]/g, "")
                .trim();
            return text.length > 8 || visibleCellChildren(cell).length > 1;
        });
    }

    function collectSplitTableRowRoots(root) {
        const roots = new Map();
        root
            ?.querySelectorAll?.(
                'tr[data-editor-row-fragment-key][data-editor-row-fragment-root="true"], tr[data-pagination-row-fragment-key][data-pagination-row-fragment-root="true"]'
            )
            .forEach((row) => {
                const key =
                    row.dataset.editorRowFragmentKey ||
                    row.dataset.paginationRowFragmentKey;
                if (key) roots.set(key, row);
            });
        return roots;
    }

    function mergeSplitTableRows(root, preservedRoots = null, onlyKeys = null, partialRows = null) {
        if (!root) return;
        const roots = collectSplitTableRowRoots(root);
        const resolvedKeys = new Set();

        root
            .querySelectorAll(
                'tr[data-editor-row-fragment-key][data-editor-row-fragment-continuation="true"], tr[data-pagination-row-fragment-key][data-pagination-row-fragment-continuation="true"]'
            )
            .forEach((continuation) => {
                const key =
                    continuation.dataset.editorRowFragmentKey ||
                    continuation.dataset.paginationRowFragmentKey;
                if (onlyKeys && !onlyKeys.has(key)) return;
                const source = partialRows?.get(key) || roots.get(key) || preservedRoots?.get(key);
                if (source === continuation) return;
                if (
                    source &&
                    !source.isConnected &&
                    continuation.parentElement
                ) {
                    continuation.parentElement.insertBefore(
                        source,
                        continuation
                    );
                }
                if (!source) return;
                const sourceCells = Array.from(source.cells);
                const sourceCellsByColumn = new Map();
                sourceCells.forEach((cell, index) => {
                    const column = cellLogicalColumn(cell, null, index);
                    if (column !== null && !sourceCellsByColumn.has(column)) {
                        sourceCellsByColumn.set(column, cell);
                    }
                });
                Array.from(continuation.cells).forEach((cell, index) => {
                    const column = cellLogicalColumn(cell, null, index);
                    const target = sourceCellsByColumn.get(column);
                    if (!target) return;
                    mergedCellTargets.set(cell, target);
                    if (cell.classList.contains('cell-selected')) target.classList.add('cell-selected');
                    if (cell.classList.contains('cell-selection-active')) target.classList.add('cell-selection-active');
                    window.EditorCommentState?.mergeSources(target, cell);
                    const children = orderedCellContentNodes(cell);
                    if (!children.length) return;
                    removeGeneratedCellPlaceholders(target);
                    const control = Array.from(target.children).find((node) =>
                        node.matches(".no-print, .delete-btn-wrapper")
                    );
                    children.forEach((node) =>
                        target.insertBefore(node, control || null)
                    );
                });
                mergedRowTargets.set(continuation, source);
                continuation.remove();
                if (!partialRows?.has(key)) resolvedKeys.add(key);
            });

        root
            .querySelectorAll(
                "[data-editor-row-fragment-key], [data-pagination-row-fragment-key]"
            )
            .forEach((row) => {
                const key =
                    row.dataset.editorRowFragmentKey ||
                    row.dataset.paginationRowFragmentKey;
                if (!resolvedKeys.has(key)) return;
                delete row.dataset.paginationRowFragmentKey;
                delete row.dataset.paginationRowFragmentRoot;
                delete row.dataset.paginationRowFragmentContinuation;
                delete row.dataset.editorRowFragmentKey;
                delete row.dataset.editorRowFragmentRoot;
                delete row.dataset.editorRowFragmentContinuation;
            });
        root
            .querySelectorAll("[data-editor-row-fragment-column]")
            .forEach((cell) => {
                if (onlyKeys && (cell.parentElement.dataset.editorRowFragmentKey || cell.parentElement.dataset.paginationRowFragmentKey)) return;
                delete cell.dataset.editorRowFragmentColumn;
            });
    }

    function removeEmptyRichTableOwner(wrapper) {
        const block = wrapper?.closest?.(".rich-block");
        if (!block) return;
        const editable = blockTextEditable(block);
        const area = richContentArea(block);
        if (
            !(editable?.textContent || "").trim() &&
            !Array.from(area?.children || []).some(
                (child) => !isOverlayControl(child)
            )
        ) {
            block.remove();
        }
    }

    function mergeLogicalTableFragments(root, preservedRowRoots = null) {
        if (!root) return;
        mergeSplitTableRows(root, preservedRowRoots);
        const groups = new Map();
        root
            .querySelectorAll(
                "table.editable-table[data-pagination-logical-table-id]"
            )
            .forEach((table) => {
                const logicalId = table.dataset.paginationLogicalTableId;
                if (!logicalId) return;
                const wrapper = table.closest(".editable-table-wrapper");
                if (!wrapper) return;
                if (!groups.has(logicalId)) groups.set(logicalId, []);
                groups.get(logicalId).push({ table, wrapper });
            });

        groups.forEach((parts) => {
            if (parts.length < 2) return;
            const target = parts[0];
            const targetBody = target.table.tBodies?.[0];
            if (!targetBody) return;
            parts.slice(1).forEach((source) => {
                const sourceBody = source.table.tBodies?.[0];
                if (!sourceBody || !source.wrapper.parentNode) return;
                mergeSplitRowspans(target.wrapper, source.wrapper);
                Array.from(sourceBody.rows).forEach((row) =>
                    targetBody.appendChild(row)
                );
                const owner = source.wrapper.closest(".rich-block");
                source.wrapper.remove();
                removeEmptyRichTableOwner(owner || source.wrapper);
            });
            cleanupSplitRowspans(target.wrapper);
        });
    }

    function mergeLogicalBlockFragments(root) {
        if (!root) return;
        const groups = new Map();
        root
            .querySelectorAll(
                ".para-block[data-pagination-logical-block-id], .rich-block[data-pagination-logical-block-id]"
            )
            .forEach((block) => {
                const logicalId = block.dataset.paginationLogicalBlockId;
                if (!logicalId) return;
                if (!groups.has(logicalId)) groups.set(logicalId, []);
                groups.get(logicalId).push(block);
            });

        groups.forEach((blocks) => {
            if (blocks.length < 2) return;
            const target = blocks[0];
            const targetText = blockTextEditable(target);
            const targetArea = richContentArea(target);
            blocks.slice(1).forEach((source) => {
                if (!source.parentNode) return;
                const sourceText = blockTextEditable(source);
                if (targetText && sourceText) {
                    mergeEditableContent(targetText, sourceText);
                }
                const sourceArea = richContentArea(source);
                if (targetArea && sourceArea) {
                    Array.from(sourceArea.children).forEach((node) =>
                        targetArea.appendChild(node)
                    );
                }
                source.remove();
            });
        });
    }

    function uniqueFragmentUid(fragment, suffix) {
        const oldUids = Array.from(
            new Set(
                Array.from(fragment.querySelectorAll("[data-uid]"))
                    .map((node) => node.getAttribute("data-uid"))
                    .filter(Boolean)
            )
        );
        oldUids.forEach((oldUid) => {
            const newUid = `${oldUid}-${suffix}`;
            fragment.querySelectorAll("[onclick]").forEach((control) => {
                const onclick = control.getAttribute("onclick") || "";
                if (onclick.includes(`'${oldUid}'`)) {
                    control.setAttribute(
                        "onclick",
                        onclick.split(`'${oldUid}'`).join(`'${newUid}'`)
                    );
                }
            });
            fragment
                .querySelectorAll(`[data-uid="${CSS.escape(oldUid)}"]`)
                .forEach((node) => node.setAttribute("data-uid", newUid));
        });
    }

    function richContentArea(block) {
        return block.querySelector(".rich-content-area");
    }

    function blockTextEditable(block) {
        if (!block) return null;
        const explicit = block.querySelector(".rich-text-content");
        if (explicit) return explicit;
        return (
            Array.from(block.children || []).find(
                (child) =>
                    child.matches?.(
                        '[contenteditable="true"].flex-grow, .flex-grow'
                    ) &&
                    !child.classList.contains("para-num") &&
                    !child.classList.contains("no-print") &&
                    // A legacy rich block may have no standalone text area.
                    // Never split its table subtree as ordinary paragraph text.
                    !child.querySelector(".rich-content-area, table")
            ) || null
        );
    }

    function mergeEditableContent(target, source) {
        if (!target || !source) return;
        window.EditorCommentState?.mergeSources(target, source);
        const targetHasContent = editableHasVisibleContent(target);
        const sourceHasContent = editableHasVisibleContent(source);
        if (!sourceHasContent) {
            if (!targetHasContent) {
                target.replaceChildren(document.createElement("br"));
            }
            return;
        }
        if (!targetHasContent) target.replaceChildren();
        Array.from(source.childNodes).forEach((node) =>
            target.appendChild(node)
        );
    }

    function markTextContinuationBlock(block) {
        if (!block) return;
        block.dataset.paginationContinuationFragment = "true";
        block.removeAttribute("data-pagination-fragment-root");
        const number = block.querySelector(":scope > .para-num");
        if (number) {
            number.classList.add("hidden");
            number.setAttribute("aria-hidden", "true");
        }
    }

    function ensureRichFragmentKey(block) {
        let key = block.dataset.paginationFragmentKey;
        if (!key) {
            key = fragmentKey("rich");
            block.dataset.paginationFragmentKey = key;
        }
        if (block.dataset.paginationFragmentType !== "rich") {
            block.dataset.paginationFragmentType = "rich";
        }
        if (block.dataset.paginationContinuationFragment !== "true") {
            block.dataset.paginationFragmentRoot = "true";
        }
        return key;
    }

    function getOrCreateRichFragment(block, nextPage, targetContainer = null) {
        const key = ensureRichFragmentKey(block);
        const target = targetContainer || getContentCell(nextPage);
        let fragment = target?.querySelector(
            `:scope > .rich-block[data-pagination-fragment-key="${CSS.escape(key)}"]`
        );
        if (fragment) return { fragment, created: false };

        fragment = block.cloneNode(true);
        stripDuplicateIds(fragment);
        fragment.dataset.paginationFragmentKey = key;
        fragment.dataset.paginationFragmentType = "rich";
        markTextContinuationBlock(fragment);
        blockTextEditable(fragment)?.replaceChildren();
        richContentArea(fragment)?.replaceChildren();
        insertAtFlowStart(target, [fragment]);
        return { fragment, created: true };
    }

    function richFragmentIsEmpty(fragment) {
        const editable = blockTextEditable(fragment);
        const area = richContentArea(fragment);
        return (
            !(editable?.textContent || "").trim() &&
            !editable?.querySelector("[data-flowchart-slot-id]") &&
            !area?.children.length
        );
    }

    function syncRichTableNumberGutter(source, fragment) {
        const number = source?.querySelector(":scope > .para-num");
        const style = number ? getComputedStyle(number) : null;
        const retainsGutter = Boolean(
            number &&
                style?.display !== "none" &&
                number.getBoundingClientRect().width > 0.5
        );
        if (retainsGutter) {
            fragment.dataset.paginationRetainNumberGutter = "true";
        } else {
            delete fragment.dataset.paginationRetainNumberGutter;
        }
    }

    function syncTableFragmentColumnWidths(sourceTable, fragmentTable) {
        if (!sourceTable || !fragmentTable) return;
        const percentages = tableColumnPercentages(sourceTable);
        if (!percentages.length) return;
        applyTableColumnPercentages(sourceTable, percentages);
        applyTableColumnPercentages(fragmentTable, percentages);
    }

    function splitRichTableTail(
        block,
        page,
        nextPage,
        targetContainer = null
    ) {
        const area = richContentArea(block);
        const wrapper = area?.lastElementChild;
        if (!wrapper?.matches(".editable-table-wrapper")) return false;

        const table = wrapper.querySelector(":scope > table, table");
        const body = table?.tBodies?.[0];
        if (!table || !body || !body.rows.length) return false;
        ensureLogicalTableId(wrapper);

        let tableKey = wrapper.dataset.paginationNestedTableKey;
        if (!tableKey) {
            tableKey = fragmentKey("rich-table");
            wrapper.dataset.paginationNestedTableKey = tableKey;
            wrapper.dataset.paginationNestedTableRoot = "true";
        }

        const { fragment } = getOrCreateRichFragment(
            block,
            nextPage,
            targetContainer
        );
        syncRichTableNumberGutter(block, fragment);
        const fragmentArea = richContentArea(fragment);
        if (!fragmentArea) return false;
        let fragmentWrapper = fragmentArea.querySelector(
            `:scope > .editable-table-wrapper[data-pagination-nested-table-key="${CSS.escape(tableKey)}"]`
        );
        if (!fragmentWrapper) {
            fragmentWrapper = wrapper.cloneNode(true);
            stripDuplicateIds(fragmentWrapper);
            fragmentWrapper.dataset.paginationNestedTableKey = tableKey;
            fragmentWrapper.dataset.paginationNestedTableFragment = "true";
            fragmentWrapper.removeAttribute("data-pagination-nested-table-root");
            const fragmentBody = fragmentWrapper.querySelector("table tbody");
            if (!fragmentBody) return false;
            fragmentBody.replaceChildren();
            syncTableFragmentColumnWidths(
                table,
                fragmentWrapper.querySelector("table")
            );
            uniqueFragmentUid(
                fragmentWrapper,
                `page-${continuationIndex(pageOrigin(page))}`
            );
            fragmentArea.insertBefore(fragmentWrapper, fragmentArea.firstChild);
        }

        const fragmentBody = fragmentWrapper.querySelector("table tbody");
        if (
            shouldSplitTailRowIntoRemainingSpace(table, page) &&
            splitTallTableRow(table, fragmentBody, page)
        ) {
            return true;
        }
        return (
            moveSafeTableTail(table, fragmentBody) ||
            splitTallTableRow(table, fragmentBody, page)
        );
    }

    function promoteNestedTableFragment(
        block,
        nextPage,
        targetContainer = null
    ) {
        const area = richContentArea(block);
        const wrapper = area?.lastElementChild;
        const tableKey = wrapper?.dataset?.paginationNestedTableKey;
        const richKey = block?.dataset?.paginationFragmentKey;
        const nextCell = targetContainer || getContentCell(nextPage);
        if (
            !wrapper?.matches(".editable-table-wrapper") ||
            !tableKey ||
            !richKey ||
            !nextCell
        ) {
            return false;
        }
        const fragment = nextCell.querySelector(
            `:scope > .rich-block[data-pagination-fragment-key="${CSS.escape(richKey)}"]:not([data-pagination-fragment-root="true"])`
        );
        const fragmentWrapper = fragment?.querySelector(
            `.editable-table-wrapper[data-pagination-nested-table-key="${CSS.escape(tableKey)}"][data-pagination-nested-table-fragment="true"]`
        );
        const sourceBody = wrapper.querySelector("table tbody");
        const targetBody = fragmentWrapper?.querySelector("table tbody");
        if (!fragmentWrapper || !sourceBody || !targetBody) return false;

        const reference = targetBody.firstChild;
        Array.from(sourceBody.rows).forEach((row) =>
            targetBody.insertBefore(row, reference)
        );
        fragmentWrapper.dataset.paginationNestedTableRoot = "true";
        delete fragmentWrapper.dataset.paginationNestedTableFragment;
        wrapper.remove();

        const hasText = Boolean(
            (blockTextEditable(block)?.textContent || "").trim()
        );
        if (!hasText && !area.children.length) {
            block.dataset.paginationEmptyAnchor = "true";
        }
        return true;
    }

    function splitRichAreaTail(
        block,
        page,
        nextPage,
        targetContainer = null
    ) {
        const area = richContentArea(block);
        if (!area?.children.length) return false;
        if (
            splitRichTableTail(
                block,
                page,
                nextPage,
                targetContainer
            )
        ) {
            return true;
        }
        if (
            promoteNestedTableFragment(
                block,
                nextPage,
                targetContainer
            )
        ) {
            return true;
        }

        const editable = blockTextEditable(block);
        const hasText = Boolean((editable?.textContent || "").trim());
        if (area.children.length <= 1 && !hasText) return false;

        const { fragment } = getOrCreateRichFragment(
            block,
            nextPage,
            targetContainer
        );
        const fragmentArea = richContentArea(fragment);
        if (!fragmentArea) return false;
        fragmentArea.insertBefore(area.lastElementChild, fragmentArea.firstChild);
        return true;
    }

    function nestedFlowChildren(container) {
        return Array.from(container?.children || []).filter(
            (node) => !isOverlayControl(node)
        );
    }

    function getOrCreateNestedFlowFragment(container, nextPage) {
        let key = container.dataset.paginationFragmentKey;
        if (!key) {
            key = fragmentKey("nested-flow");
            container.dataset.paginationFragmentKey = key;
            container.dataset.paginationFragmentType = "nested";
            container.dataset.paginationFragmentRoot = "true";
        }
        let ownerKey = container.dataset.paginationFlowOwnerKey;
        if (!ownerKey) {
            ownerKey = fragmentKey("nested-owner");
            container.dataset.paginationFlowOwnerKey = ownerKey;
        }

        const nextCell = getContentCell(nextPage);
        let fragment = Array.from(nextCell?.children || []).find(
            (node) =>
                node.dataset.paginationFragmentKey === key &&
                node.dataset.paginationFragmentRoot !== "true"
        );
        if (fragment) return fragment;
        if (!nextCell) return null;

        fragment = container.cloneNode(false);
        stripDuplicateIds(fragment);
        fragment.removeAttribute("data-module-key");
        Array.from(fragment.classList).forEach((name) => {
            if (name.startsWith("min-h-[")) fragment.classList.remove(name);
        });
        fragment.style.minHeight = "0";
        fragment.dataset.paginationFragmentKey = key;
        fragment.dataset.paginationFragmentType = "nested";
        fragment.dataset.paginationFlowOwnerKey = ownerKey;
        fragment.dataset.paginationFlowContainer = "true";
        fragment.removeAttribute("data-pagination-fragment-root");
        insertAtFlowStart(nextCell, [fragment]);
        return fragment;
    }

    function splitNestedFlowTail(container, page, nextPage) {
        const children = nestedFlowChildren(container);
        const last = children[children.length - 1];
        if (!last) return false;

        if (children.length > 1) {
            const fragment = getOrCreateNestedFlowFragment(
                container,
                nextPage
            );
            if (!fragment) return false;
            fragment.insertBefore(last, fragment.firstChild);
            return true;
        }
        const containsEditableTable = Boolean(
            last.matches(".rich-block") &&
                last.querySelector(".editable-table-wrapper")
        );
        if (
            !containsEditableTable &&
            !nodeExceedsPrintablePage(last, page)
        ) {
            insertAtFlowStart(getContentCell(nextPage), [container]);
            return true;
        }

        let ownerKey = container.dataset.paginationFlowOwnerKey;
        if (!ownerKey) {
            ownerKey = fragmentKey("nested-owner");
            container.dataset.paginationFlowOwnerKey = ownerKey;
        }
        last.dataset.paginationFlowOwnerKey = ownerKey;

        let split = false;
        if (last.matches(".matrix-wrapper, .editable-table-wrapper")) {
            if (nodeExceedsPrintablePage(last, page)) {
                const fragment = getOrCreateNestedFlowFragment(
                    container,
                    nextPage
                );
                split = Boolean(
                    fragment &&
                        splitTableTail(last, page, nextPage, fragment)
                );
            }
        } else if (last.classList.contains("sipoc-container-class")) {
            split = splitSipocTail(last, page, nextPage);
        } else if (last.classList.contains("toc-box")) {
            split = splitTocTail(last, nextPage);
        } else if (last.classList.contains("rich-block")) {
            split =
                splitRichAreaTail(last, page, nextPage) ||
                splitTextBlockTail(last, page, nextPage);
        } else if (last.classList.contains("para-block")) {
            split = splitTextBlockTail(last, page, nextPage);
        }
        if (!split) delete last.dataset.paginationFlowOwnerKey;
        return split;
    }

    function splitTableTail(wrapper, page, nextPage, fragmentHost = null) {
        const table = wrapper.querySelector(":scope > table, table");
        const body = table && table.tBodies && table.tBodies[0];
        if (!table || !body || !body.rows.length) return false;
        if (table.classList.contains("editable-table")) {
            ensureLogicalTableId(wrapper);
        }

        let key = wrapper.dataset.paginationFragmentKey;
        if (!key) {
            key = fragmentKey("table");
            wrapper.dataset.paginationFragmentKey = key;
            wrapper.dataset.paginationFragmentRoot = "true";
        }

        const nextCell = getContentCell(nextPage);
        const host = fragmentHost || nextCell;
        if (!host) return false;
        let fragment = Array.from(host.children).find(
            (node) =>
                node.dataset.paginationFragmentKey === key &&
                node.dataset.paginationFragmentRoot !== "true"
        );
        if (!fragment) {
            fragment = wrapper.cloneNode(true);
            stripDuplicateIds(fragment);
            fragment.dataset.paginationFragmentKey = key;
            fragment.dataset.paginationFragmentType = "table";
            fragment.removeAttribute("data-pagination-fragment-root");
            const fragmentBody = fragment.querySelector("table tbody");
            if (!fragmentBody) return false;
            fragmentBody.replaceChildren();
            syncTableFragmentColumnWidths(
                table,
                fragment.querySelector("table")
            );
            uniqueFragmentUid(fragment, `page-${continuationIndex(pageOrigin(page))}`);
            if (fragmentHost) {
                fragmentHost.insertBefore(
                    fragment,
                    fragmentHost.firstChild
                );
            } else {
                insertAtFlowStart(nextCell, [fragment]);
            }
        }

        const fragmentBody = fragment.querySelector("table tbody");
        if (
            shouldSplitTailRowIntoRemainingSpace(table, page) &&
            splitTallTableRow(table, fragmentBody, page)
        ) {
            return true;
        }
        return (
            moveSafeTableTail(table, fragmentBody) ||
            splitTallTableRow(table, fragmentBody, page)
        );
    }

    function getOrCreateSipocFragment(container, nextPage) {
        let key = container.dataset.paginationFragmentKey;
        if (!key) {
            key = fragmentKey("sipoc");
            container.dataset.paginationFragmentKey = key;
            container.dataset.paginationFragmentRoot = "true";
        }

        const nextCell = getContentCell(nextPage);
        let fragment = nextCell.querySelector(
            `:scope > [data-pagination-fragment-key="${CSS.escape(key)}"]`
        );
        if (!fragment) {
            fragment = container.cloneNode(false);
            fragment.dataset.paginationFragmentKey = key;
            fragment.dataset.paginationFragmentType = "sipoc";
            fragment.removeAttribute("data-pagination-fragment-root");
            insertAtFlowStart(nextCell, [fragment]);
            traceSipoc("container-fragment-create", {
                key,
                sourceChildren: container.children.length,
            });
        }
        return fragment;
    }

    function getOrCreateSipocStepFragment(step, container, nextPage) {
        let key = step.dataset.paginationSipocStepKey;
        if (!key) {
            key = fragmentKey("sipoc-step");
            step.dataset.paginationSipocStepKey = key;
            step.dataset.paginationSipocStepRoot = "true";
        }
        const containerFragment = getOrCreateSipocFragment(container, nextPage);
        let fragment = containerFragment.querySelector(
            `:scope > .sipoc-step[data-pagination-sipoc-step-key="${CSS.escape(key)}"]`
        );
        if (fragment) return fragment;

        fragment = step.cloneNode(true);
        stripDuplicateIds(fragment);
        fragment.dataset.paginationSipocStepKey = key;
        fragment.dataset.paginationSipocStepFragment = "true";
        fragment.classList.add("pagination-step-heading-hidden");
        fragment.removeAttribute("data-pagination-sipoc-step-root");
        const fragmentBody = fragment.querySelector(".sipoc-body");
        fragmentBody?.replaceChildren();
        const sourceTable = step.querySelector(".sipoc-table");
        if (fragmentBody && sourceTable) {
            let tableKey = sourceTable.dataset.paginationSipocTableKey;
            if (!tableKey) {
                tableKey = fragmentKey("sipoc-table");
                sourceTable.dataset.paginationSipocTableKey = tableKey;
                sourceTable.dataset.paginationSipocTableRoot = "true";
            }
            const tableFragment = sourceTable.cloneNode(true);
            stripDuplicateIds(tableFragment);
            tableFragment.dataset.paginationSipocTableKey = tableKey;
            tableFragment.dataset.paginationSipocTableFragment = "true";
            tableFragment.removeAttribute("data-pagination-sipoc-table-root");
            tableFragment.tBodies?.[0]?.replaceChildren();
            syncTableFragmentColumnWidths(sourceTable, tableFragment);
            fragmentBody.appendChild(tableFragment);
        }
        containerFragment.insertBefore(fragment, containerFragment.firstChild);
        traceSipoc("step-fragment-create", {
            key,
            sourceBodyChildren:
                step.querySelector(".sipoc-body")?.children.length || 0,
            sourceText: (step.textContent || "").trim().slice(0, 80),
        });
        return fragment;
    }

    function getOrCreateSipocTableFragment(step, container, table, nextPage) {
        let key = table.dataset.paginationSipocTableKey;
        if (!key) {
            key = fragmentKey("sipoc-table");
            table.dataset.paginationSipocTableKey = key;
            table.dataset.paginationSipocTableRoot = "true";
        }
        const stepFragment = getOrCreateSipocStepFragment(
            step,
            container,
            nextPage
        );
        const fragmentBody = stepFragment.querySelector(".sipoc-body");
        let fragment = fragmentBody?.querySelector(
            `:scope > .sipoc-table[data-pagination-sipoc-table-key="${CSS.escape(key)}"]`
        );
        if (fragment) return fragment;
        if (!fragmentBody) return null;

        fragment = table.cloneNode(true);
        stripDuplicateIds(fragment);
        fragment.dataset.paginationSipocTableKey = key;
        fragment.dataset.paginationSipocTableFragment = "true";
        fragment.removeAttribute("data-pagination-sipoc-table-root");
        fragment.tBodies?.[0]?.replaceChildren();
        syncTableFragmentColumnWidths(table, fragment);
        fragmentBody.insertBefore(fragment, fragmentBody.firstChild);
        return fragment;
    }

    function sipocStepHasBusinessContent(step) {
        const body = step?.querySelector(":scope > .sipoc-body");
        return Array.from(body?.children || [])
            .filter((node) => !node.classList.contains("no-print"))
            .some((node) => {
                if (node.matches(".sipoc-table")) {
                    return Array.from(node.tBodies?.[0]?.rows || []).some(
                        rowHasVisibleCellContent
                    );
                }
                return editableHasVisibleContent(node);
            });
    }

    function syncEmptySipocRootVisibility(scope = document) {
        const seen = new Set();
        scope.querySelectorAll('.sipoc-step[data-pagination-sipoc-step-key]').forEach((step) => {
            const key = step.dataset.paginationSipocStepKey;
            const hasContent = sipocStepHasBusinessContent(step);
            step.classList.toggle("pagination-step-heading-hidden", seen.has(key) || !hasContent);
            if (hasContent) seen.add(key);
        });
        scope
            .querySelectorAll(
                '.sipoc-step[data-pagination-sipoc-step-root="true"]'
            )
            .forEach((step) => {
                const key = step.dataset.paginationSipocStepKey;
                const searchScope = step.closest("#document-wrapper") || scope;
                const hasContinuation = Boolean(
                    key &&
                        searchScope.querySelector(
                            `.sipoc-step[data-pagination-sipoc-step-key="${CSS.escape(key)}"][data-pagination-sipoc-step-fragment="true"]`
                        )
                );
                step.classList.toggle(
                    EMPTY_SIPOC_ROOT_CLASS,
                    hasContinuation && !sipocStepHasBusinessContent(step)
                );
            });
    }

    function splitSipocStepTail(step, container, page, nextPage) {
        const body = step.querySelector(".sipoc-body");
        const children = Array.from(body?.children || []).filter(
            (node) => !node.classList.contains("no-print")
        );
        const last = children[children.length - 1];
        if (!body || !last) return false;

        if (children.length > 1) {
            const stepFragment = getOrCreateSipocStepFragment(
                step,
                container,
                nextPage
            );
            const fragmentBody = stepFragment.querySelector(".sipoc-body");
            if (!fragmentBody) return false;
            fragmentBody.insertBefore(last, fragmentBody.firstChild);
            syncEmptySipocRootVisibility();
            return true;
        }

        if (
            last.classList.contains("rich-block")
        ) {
            const stepFragment = getOrCreateSipocStepFragment(
                step,
                container,
                nextPage
            );
            const fragmentBody = stepFragment.querySelector(".sipoc-body");
            if (
                fragmentBody &&
                splitRichAreaTail(
                    last,
                    page,
                    nextPage,
                    fragmentBody
                )
            ) {
                syncEmptySipocRootVisibility();
                return true;
            }
            pruneEmptyGeneratedTableFragments(nextPage);
        }
        if (last.matches(".para-block, .rich-block")) {
            const stepFragment = getOrCreateSipocStepFragment(
                step,
                container,
                nextPage
            );
            const fragmentBody = stepFragment.querySelector(".sipoc-body");
            if (
                fragmentBody &&
                splitTextBlockTail(
                    last,
                    page,
                    nextPage,
                    fragmentBody
                )
            ) {
                syncEmptySipocRootVisibility();
                return true;
            }
            pruneEmptyGeneratedTableFragments(nextPage);
        }
        if (last.matches(".sipoc-table")) {
            const tbody = last.tBodies?.[0];
            if (tbody && tbody.rows.length) {
                const fragmentTable = getOrCreateSipocTableFragment(
                    step,
                    container,
                    last,
                    nextPage
                );
                const fragmentBody = fragmentTable?.tBodies?.[0];
                if (!fragmentBody) return false;
                const moved =
                    moveSafeTableTail(last, fragmentBody) ||
                    splitTallTableRow(last, fragmentBody, page);
                if (!moved) {
                    pruneEmptyGeneratedTableFragments(nextPage);
                } else {
                    syncEmptySipocRootVisibility();
                }
                return moved;
            }
        }
        pruneEmptyGeneratedTableFragments(nextPage);
        return false;
    }

    function moveOwnedSipocTail(container, node, nextPage) {
        let key = container.dataset.paginationSipocOwnerKey;
        if (!key) {
            key = fragmentKey("sipoc-owner");
            container.dataset.paginationSipocOwnerKey = key;
        }
        node.dataset.paginationSipocOwnerKey = key;
        traceSipoc("move-owned-tail", {
            key,
            nodeClass: node.className || node.tagName,
            nodeText: (node.textContent || "").trim().slice(0, 80),
        });
        insertAtFlowStart(getContentCell(nextPage), [node]);
        return true;
    }

    function splitSipocTail(container, page, nextPage) {
        const children = Array.from(container.children).filter(
            (node) => !node.classList.contains("no-print")
        );
        const last = children[children.length - 1];
        if (!last) return false;

        if (children.length > 1) {
            const fragment = getOrCreateSipocFragment(
                container,
                nextPage
            );
            if (
                last.classList.contains("sipoc-step") &&
                !nodeExceedsPrintablePage(last, page)
            ) {
                traceSipoc("move-whole-step", {
                    remainingChildren: children.length,
                    childText: (last.textContent || "").trim().slice(0, 80),
                });
                fragment.insertBefore(last, fragment.firstChild);
                return true;
            }
            if (
                last.classList.contains("sipoc-step") &&
                splitSipocStepTail(last, container, page, nextPage)
            ) {
                return true;
            }
            if (
                last.classList.contains("rich-block") &&
                splitRichAreaTail(last, page, nextPage, fragment)
            ) {
                return true;
            }
            traceSipoc("move-tail-child", {
                remainingChildren: children.length,
                childClass: last.className || last.tagName,
                childText: (last.textContent || "").trim().slice(0, 80),
            });
            fragment.insertBefore(last, fragment.firstChild);
            return true;
        }
        const containsEditableTable = Boolean(
            last.matches(".rich-block") &&
                last.querySelector(".editable-table-wrapper")
        );
        if (
            !containsEditableTable &&
            !nodeExceedsPrintablePage(last, page)
        ) {
            traceSipoc("move-single-child-container", {
                childClass: last.className || last.tagName,
                childText: (last.textContent || "").trim().slice(0, 80),
            });
            insertAtFlowStart(getContentCell(nextPage), [container]);
            return true;
        }
        if (last.matches(".matrix-wrapper, .editable-table-wrapper")) {
            const fragment = getOrCreateSipocFragment(container, nextPage);
            if (
                fragment &&
                splitTableTail(last, page, nextPage, fragment)
            ) {
                return true;
            }
        }
        if (
            last.classList.contains("sipoc-step") &&
            splitSipocStepTail(last, container, page, nextPage)
        ) {
            return true;
        }
        if (
            last.classList.contains("rich-block")
        ) {
            const fragment = getOrCreateSipocFragment(
                container,
                nextPage
            );
            if (
                splitRichAreaTail(
                    last,
                    page,
                    nextPage,
                    fragment
                )
            ) {
                return true;
            }
            pruneEmptyGeneratedTableFragments(nextPage);
        }
        if (last.matches(".para-block, .rich-block")) {
            const fragment = getOrCreateSipocFragment(
                container,
                nextPage
            );
            if (
                fragment &&
                splitTextBlockTail(
                    last,
                    page,
                    nextPage,
                    fragment
                )
            ) {
                return true;
            }
            pruneEmptyGeneratedTableFragments(nextPage);
        }
        return false;
    }

    function splitTocTail(container, nextPage) {
        const items = Array.from(container.children).filter((node) =>
            node.classList.contains("toc-item")
        );
        if (items.length <= 1) return false;

        let key = container.dataset.paginationFragmentKey;
        if (!key) {
            key = fragmentKey("toc");
            container.dataset.paginationFragmentKey = key;
            container.dataset.paginationFragmentRoot = "true";
        }

        const nextCell = getContentCell(nextPage);
        let fragment = nextCell.querySelector(
            `:scope > [data-pagination-fragment-key="${CSS.escape(key)}"]`
        );
        if (!fragment) {
            fragment = container.cloneNode(false);
            fragment.dataset.paginationFragmentKey = key;
            fragment.dataset.paginationFragmentType = "toc";
            fragment.removeAttribute("data-pagination-fragment-root");
            insertAtFlowStart(nextCell, [fragment]);
        }
        fragment.insertBefore(items[items.length - 1], fragment.firstChild);
        return true;
    }

    function splitTextBlockTail(
        block,
        page,
        nextPage,
        targetContainer = null
    ) {
        if (lastReason === "input" && block.contains(document.activeElement)) return false;
        const editable = blockTextEditable(block);
        if (!editable) return false;
        const isRichBlock = block.classList.contains("rich-block");

        const meaningfulNodes = Array.from(editable.childNodes).filter((node) => {
            if (node.nodeType === Node.TEXT_NODE) return Boolean(node.textContent);
            return !(node.nodeName === "BR" && editable.childNodes.length === 1);
        });

        let clone;
        let cloneCreated = true;
        if (isRichBlock) {
            const result = getOrCreateRichFragment(
                block,
                nextPage,
                targetContainer
            );
            clone = result.fragment;
            cloneCreated = result.created;
        } else {
            let key = block.dataset.paginationFragmentKey;
            if (!key) {
                key = fragmentKey("text");
                block.dataset.paginationFragmentKey = key;
                block.dataset.paginationFragmentRoot = "true";
            }
            clone = block.cloneNode(true);
            stripDuplicateIds(clone);
            clone.dataset.paginationFragmentKey = key;
            clone.dataset.paginationFragmentType = "text";
            markTextContinuationBlock(clone);
            blockTextEditable(clone)?.replaceChildren();
        }
        const cloneEditable = blockTextEditable(clone);
        if (!cloneEditable) return false;
        const target = targetContainer || getContentCell(nextPage);

        if (meaningfulNodes.length > 1) {
            if (!isRichBlock) insertAtFlowStart(target, [clone]);
            const beforeCount = cloneEditable.childNodes.length;
            while (pageOverflows(page) && editable.childNodes.length > 1) {
                cloneEditable.insertBefore(editable.lastChild, cloneEditable.firstChild);
            }
            if (cloneEditable.childNodes.length === beforeCount) {
                if (cloneCreated && (!isRichBlock || richFragmentIsEmpty(clone))) clone.remove();
                return false;
            }
            return true;
        }

        if (
            editable.childNodes.length === 1 &&
            editable.firstChild.nodeType === Node.TEXT_NODE &&
            editable.textContent.length > 80
        ) {
            const text = editable.textContent;
            let low = 1;
            let high = text.length - 1;
            let best = 0;
            while (low <= high) {
                const middle = Math.floor((low + high) / 2);
                let split = text.lastIndexOf(" ", middle);
                if (split < 1) split = middle;
                editable.textContent = text.slice(0, split);
                if (pageOverflows(page)) {
                    high = split - 1;
                } else {
                    best = split;
                    low = split + 1;
                }
            }
            if (best > 0 && best < text.length) {
                editable.textContent = text.slice(0, best);
                cloneEditable.insertBefore(
                    document.createTextNode(text.slice(best)),
                    cloneEditable.firstChild
                );
                if (!isRichBlock) insertAtFlowStart(target, [clone]);
                return true;
            }
            editable.textContent = text;
        }

        if (
            meaningfulNodes.length === 1 &&
            (editable.textContent || "").length > 1 &&
            moveCellTailForFit(editable, cloneEditable, page)
        ) {
            if (!isRichBlock) {
                insertAtFlowStart(target, [clone]);
            }
            return true;
        }

        if (cloneCreated && (!isRichBlock || richFragmentIsEmpty(clone))) clone.remove();
        return false;
    }

    function rejoinContinuationBeforeWholeMove(node, sourceCell, nextCell) {
        const key = node?.dataset?.paginationFragmentKey;
        if (
            !key ||
            node.dataset.paginationFragmentRoot !== "true" ||
            !sourceCell ||
            !nextCell
        ) {
            return false;
        }
        const fragments = Array.from(
            nextCell.querySelectorAll(
                `:scope > [data-pagination-fragment-key="${CSS.escape(key)}"]:not([data-pagination-fragment-root="true"])`
            )
        );
        if (!fragments.length) return false;
        fragments.forEach((fragment) => sourceCell.appendChild(fragment));
        const sipocOwnerKey = node.dataset.paginationSipocOwnerKey;
        if (sipocOwnerKey) {
            nextCell
                .querySelectorAll(
                    `[data-pagination-sipoc-owner-key="${CSS.escape(sipocOwnerKey)}"]:not(.sipoc-container-class)`
                )
                .forEach((owned) => sourceCell.appendChild(owned));
        }
        // This is only a local rejoin; other pieces can still be on later
        // pages. Keep their rowspan identity until normalizeOrigin rejoins all.
        mergeFragments(sourceCell, {
            mergeRowFragments: false,
            cleanupRowspans: false,
        });
        // The whole block is about to move to the next page. Reconstitute any
        // row that was split only to use the previous page's remaining space;
        // the normal overflow pass can split it again after the move if the
        // complete row still does not fit there.
        const localRowFragmentKeys = new Set(
            Array.from(
                node.querySelectorAll(
                    "tr[data-editor-row-fragment-key], tr[data-pagination-row-fragment-key]"
                )
            )
                .map(
                    (row) =>
                        row.dataset.editorRowFragmentKey ||
                        row.dataset.paginationRowFragmentKey ||
                        ""
                )
                .filter(Boolean)
        );
        const hasExternalRowFragment = Array.from(
            localRowFragmentKeys
        ).some((rowKey) =>
            Array.from(
                document.querySelectorAll(
                    `tr[data-editor-row-fragment-key="${CSS.escape(rowKey)}"], tr[data-pagination-row-fragment-key="${CSS.escape(rowKey)}"]`
                )
            ).some((row) => !node.contains(row))
        );
        if (!hasExternalRowFragment) mergeSplitTableRows(node);
        return true;
    }

    function moveTailUnit(page, nextPage) {
        const cell = getContentCell(page);
        const nextCell = getContentCell(nextPage);
        const nodes = getFlowNodes(cell);
        if (!cell || !nextCell || !nodes.length) return false;
        const last = nodes[nodes.length - 1];

        if (
            last.dataset.paginationFlowContainer === "true" &&
            splitNestedFlowTail(last, page, nextPage)
        ) {
            return { kind: "split", nodes: [last] };
        }

        if (
            last.matches(".matrix-wrapper, .editable-table-wrapper") &&
            splitTableTail(last, page, nextPage)
        ) {
            return { kind: "split", nodes: [last] };
        }

        if (
            last.classList.contains("sipoc-container-class") &&
            splitSipocTail(last, page, nextPage)
        ) {
            return { kind: "split", nodes: [last] };
        }

        if (last.classList.contains("toc-box") && splitTocTail(last, nextPage)) {
            return { kind: "split", nodes: [last] };
        }

        const richTableBody = last.classList.contains("rich-block")
            ? last.querySelector(
                  ".rich-content-area .editable-table-wrapper table.editable-table tbody"
              )
            : null;
        const requiresInternalSplit =
            nodeExceedsPrintablePage(last, page) ||
            Boolean(richTableBody && richTableBody.rows.length > 1);

        if (
            requiresInternalSplit &&
            last.classList.contains("rich-block") &&
            splitRichAreaTail(last, page, nextPage)
        ) {
            return { kind: "split", nodes: [last] };
        }

        if (
            requiresInternalSplit &&
            last.matches(".para-block, .rich-block") &&
            splitTextBlockTail(last, page, nextPage)
        ) {
            return { kind: "split", nodes: [last] };
        }

        rejoinContinuationBeforeWholeMove(last, cell, nextCell);
        const restoredSipocOwner = last.parentElement?.matches?.(
            ".sipoc-container-class"
        )
            ? last.parentElement
            : null;
        if (restoredSipocOwner) {
            moveOwnedSipocTail(restoredSipocOwner, last, nextPage);
            return { kind: "move", nodes: [last] };
        }
        const group = [last];
        const previous = nodes[nodes.length - 2];
        if (
            previous &&
            /^H[12]$/.test(previous.tagName) &&
            !last.matches("h1, h2") &&
            !nodesExceedPrintablePage([previous, last], page)
        ) {
            group.unshift(previous);
        }
        insertAtFlowStart(nextCell, group);
        return { kind: "move", nodes: group };
    }

    function mergeSipocStepFragment(root, fragmentStep) {
        if (
            fragmentStep.dataset.paginationSipocStepFragment !== "true"
        ) {
            root.appendChild(fragmentStep);
            return;
        }
        const key = fragmentStep.dataset.paginationSipocStepKey;
        const searchScope = root.parentElement || root;
        const rootStep = key
            ? searchScope.querySelector(
                  `.sipoc-step[data-pagination-sipoc-step-key="${CSS.escape(key)}"][data-pagination-sipoc-step-root="true"]`
              )
            : null;
        if (!rootStep || rootStep === fragmentStep) {
            root.appendChild(fragmentStep);
            return;
        }

        const targetBody = rootStep.querySelector(".sipoc-body");
        const sourceBody = fragmentStep.querySelector(".sipoc-body");
        if (!targetBody || !sourceBody) {
            fragmentStep.remove();
            return;
        }
        Array.from(sourceBody.children).forEach((child) => {
            const tableKey = child.dataset.paginationSipocTableKey;
            const tableRoot = tableKey
                ? targetBody.querySelector(
                      `:scope > .sipoc-table[data-pagination-sipoc-table-key="${CSS.escape(tableKey)}"][data-pagination-sipoc-table-root="true"]`
                  )
                : null;
            if (tableRoot) {
                const targetRows = tableRoot.tBodies?.[0];
                const sourceRows = child.tBodies?.[0];
                if (targetRows && sourceRows) {
                    mergeSplitRowspans(tableRoot, child);
                    Array.from(sourceRows.rows).forEach((row) =>
                        targetRows.appendChild(row)
                    );
                }
                child.remove();
            } else {
                targetBody.appendChild(child);
            }
        });
        fragmentStep.remove();
    }

    function mergeSipocFragment(root, fragment) {
        Array.from(fragment.children).forEach((child) => {
            if (
                child.classList.contains("sipoc-step") &&
                child.dataset.paginationSipocStepKey &&
                child.dataset.paginationSipocStepFragment === "true"
            ) {
                mergeSipocStepFragment(root, child);
            } else {
                root.appendChild(child);
            }
        });
    }

    function mergeFragments(rootCell, options = {}) {
        const mergeRowFragments = options.mergeRowFragments !== false;
        const cleanupRowspans = options.cleanupRowspans !== false;
        const finalizeMetadata = options.finalizeMetadata === true;
        const preservedRowRoots = options.preservedRowRoots || null;
        // A table split out of a nested module precedes the container that
        // holds its following heading. Rejoin those siblings in reading order
        // before merging the containers removes this page-boundary evidence.
        const looseParts = rootCell.querySelectorAll('[data-pagination-continuation-fragment="true"][data-pagination-flow-owner-key]');
        for (const part of Array.from(looseParts).reverse()) {
            const ownerKey = CSS.escape(part.dataset.paginationFlowOwnerKey);
            const selector = `[data-pagination-flow-container="true"][data-pagination-flow-owner-key="${ownerKey}"]`;
            const following = part.nextElementSibling;
            if (following?.matches(selector) && !part.closest(selector)) following.prepend(part);
        }
        const roots = Array.from(
            rootCell.querySelectorAll("[data-pagination-fragment-root='true']")
        );
        roots.forEach((root) => {
            const key = root.dataset.paginationFragmentKey;
            if (!key) return;
            const fragments = Array.from(
                rootCell.querySelectorAll(
                    `[data-pagination-fragment-key="${CSS.escape(key)}"]:not([data-pagination-fragment-root='true'])`
                )
            );
            const declaredType = root.dataset.paginationFragmentType ||
                fragments[0]?.dataset.paginationFragmentType ||
                (root.matches(".sipoc-container-class") ? "sipoc" :
                    root.matches(".toc-box") ? "toc" :
                        root.matches(".para-block, .rich-block") ? "text" : "table");

            fragments.forEach((fragment) => {
                // Older layouts marked a whole rich block as its first table.
                // Restore its text and all children before discarding the fragment.
                const type = root.matches(".rich-block") && fragment.matches(".rich-block")
                    ? "rich" : declaredType;
                if (type === "table") {
                    const targetBody = root.querySelector("table tbody");
                    const sourceBody = fragment.querySelector("table tbody");
                    if (targetBody && sourceBody) {
                        mergeSplitRowspans(root, fragment);
                        Array.from(sourceBody.rows).forEach((row) => targetBody.appendChild(row));
                    }
                } else if (type === "sipoc") {
                    mergeSipocFragment(root, fragment);
                } else if (type === "toc") {
                    Array.from(fragment.children).forEach((child) => root.appendChild(child));
                } else if (type === "nested") {
                    Array.from(fragment.children).forEach((child) =>
                        root.appendChild(child)
                    );
                } else if (type === "rich") {
                    const targetText = blockTextEditable(root);
                    const sourceText = blockTextEditable(fragment);
                    if (targetText && sourceText) {
                        mergeEditableContent(targetText, sourceText);
                    }

                    const targetArea = richContentArea(root);
                    const sourceArea = richContentArea(fragment);
                    if (targetArea && sourceArea) {
                        Array.from(sourceArea.children).forEach((child) => {
                            const tableKey = child.dataset.paginationNestedTableKey;
                            const tableRoot = tableKey
                                ? rootCell.querySelector(
                                      `[data-pagination-nested-table-key="${CSS.escape(tableKey)}"][data-pagination-nested-table-root="true"]`
                                  )
                                : null;
                            if (tableRoot && !fragment.contains(tableRoot)) {
                                const targetBody = tableRoot.querySelector("table tbody");
                                const sourceBody = child.querySelector("table tbody");
                                if (targetBody && sourceBody) {
                                    mergeSplitRowspans(tableRoot, child);
                                    Array.from(sourceBody.rows).forEach((row) =>
                                        targetBody.appendChild(row)
                                    );
                                }
                                child.remove();
                            } else {
                                targetArea.appendChild(child);
                            }
                        });
                    }
                    delete root.dataset.paginationEmptyAnchor;
                } else if (type === "text") {
                    const target = blockTextEditable(root);
                    const source = blockTextEditable(fragment);
                    if (target && source) {
                        mergeEditableContent(target, source);
                    }
                }
                fragment.remove();
            });
            if (cleanupRowspans) cleanupSplitRowspans(root);
            if (finalizeMetadata) {
                delete root.dataset.paginationFragmentKey;
                delete root.dataset.paginationFragmentRoot;
                delete root.dataset.paginationFragmentType;
            }
        });
        if (mergeRowFragments) {
            mergeSplitTableRows(rootCell, preservedRowRoots);
        }
        rootCell
            .querySelectorAll(
                "[data-pagination-flow-owner-key]:not([data-pagination-flow-container='true'])"
            )
            .forEach((node) => {
                const key = node.dataset.paginationFlowOwnerKey;
                const selector = `[data-pagination-flow-container="true"][data-pagination-flow-owner-key="${CSS.escape(key)}"]`;
                // Several physical parts can share one logical owner. Keep a
                // child already inside its matching part at its authored place;
                // selecting the first part would move it across earlier text.
                const containingOwner = node.closest(selector);
                const owner = containingOwner && rootCell.contains(containingOwner)
                    ? containingOwner
                    : rootCell.querySelector(selector);
                if (owner && !owner.contains(node)) {
                    owner.appendChild(node);
                }
                if (finalizeMetadata) {
                    delete node.dataset.paginationFlowOwnerKey;
                }
            });
        rootCell
            .querySelectorAll(
                "[data-pagination-flow-container='true'][data-pagination-flow-owner-key]"
            )
            .forEach((container) => {
                if (finalizeMetadata) {
                    delete container.dataset.paginationFlowOwnerKey;
                }
            });
        rootCell
            .querySelectorAll(
                "[data-pagination-sipoc-owner-key]:not(.sipoc-container-class)"
            )
            .forEach((node) => {
                const key = node.dataset.paginationSipocOwnerKey;
                const owner = rootCell.querySelector(
                    `.sipoc-container-class[data-pagination-sipoc-owner-key="${CSS.escape(key)}"]`
                );
                if (owner && node.parentElement !== owner) {
                    owner.appendChild(node);
                }
            });
        rootCell
            .querySelectorAll(
                ".sipoc-container-class[data-pagination-sipoc-owner-key]"
            )
            .forEach((container) => {
                const key = container.dataset.paginationSipocOwnerKey;
                const pendingOwner = key
                    ? rootCell.querySelector(
                          `[data-pagination-sipoc-owner-key="${CSS.escape(key)}"]:not(.sipoc-container-class)`
                      )
                    : null;
                if (finalizeMetadata && !pendingOwner) {
                    delete container.dataset.paginationSipocOwnerKey;
                }
            });
        if (finalizeMetadata) {
            rootCell
                .querySelectorAll("[data-pagination-nested-table-key]")
                .forEach((wrapper) => {
                    delete wrapper.dataset.paginationNestedTableKey;
                    delete wrapper.dataset.paginationNestedTableRoot;
                    delete wrapper.dataset.paginationNestedTableFragment;
                });
            rootCell
                .querySelectorAll(
                    "[data-pagination-sipoc-step-key], [data-pagination-sipoc-table-key]"
                )
                .forEach((node) => {
                    delete node.dataset.paginationSipocStepKey;
                    delete node.dataset.paginationSipocStepRoot;
                    delete node.dataset.paginationSipocStepFragment;
                    delete node.dataset.paginationSipocTableKey;
                    delete node.dataset.paginationSipocTableRoot;
                    delete node.dataset.paginationSipocTableFragment;
                    node.classList.remove("pagination-step-heading-hidden");
                });
        }
    }

    function normalizeOrigin(root, options = {}) {
        const origin = pageOrigin(root);
        const rootCell = getContentCell(root);
        if (!rootCell) return;
        let next = root.nextElementSibling;
        while (
            next &&
            next.dataset.paginationContinuation === "true" &&
            next.dataset.paginationOrigin === origin
        ) {
            const following = next.nextElementSibling;
            const nextCell = getContentCell(next);
            getFlowNodes(nextCell).forEach((node) => rootCell.appendChild(node));
            next.remove();
            next = following;
        }
        const preservedRowRoots = collectSplitTableRowRoots(rootCell);
        mergeFragments(rootCell, {
            ...options,
            finalizeMetadata: true,
            cleanupRowspans: false,
            preservedRowRoots,
        });
        mergeLogicalBlockFragments(rootCell);
        mergeLogicalTableFragments(rootCell, preservedRowRoots);
        cleanupSplitRowspans(rootCell);
        rootCell
            .querySelectorAll(`.${EMPTY_SIPOC_ROOT_CLASS}`)
            .forEach((step) => step.classList.remove(EMPTY_SIPOC_ROOT_CLASS));
    }

    function restoreCrossOriginFlow(scope = document) {
        const grouped = new Map();
        scope
            .querySelectorAll("[data-pagination-cross-origin]")
            .forEach((node) => {
                const origin = node.dataset.paginationCrossOrigin;
                if (!origin) return;
                if (!grouped.has(origin)) grouped.set(origin, []);
                grouped.get(origin).push(node);
            });
        grouped.forEach((nodes, origin) => {
            const root = Array.from(scope.querySelectorAll(PAGE_SELECTOR)).find(
                (page) =>
                    page.dataset.paginationContinuation !== "true" &&
                    pageOrigin(page) === origin
            );
            const cell = getContentCell(root);
            if (!cell) return;
            insertAtFlowStart(cell, nodes);
            nodes.forEach((node) => {
                delete node.dataset.paginationCrossOrigin;
            });
        });
    }

    function pruneEmptyReviewLink(wrapper) {
        if (wrapper?.matches("a:not([href]):not([name]):not([id])") &&
            !wrapper.childElementCount && !wrapper.textContent) wrapper.remove();
    }

    function removeCanonicalCommentBadges(root) {
        root.querySelectorAll(".comment-badge").forEach((badge) => {
            const wrapper = badge.parentElement;
            const spacer = badge.nextSibling;
            if (
                spacer?.nodeType === Node.TEXT_NODE &&
                spacer.textContent.startsWith("\u200B")
            ) {
                spacer.textContent = spacer.textContent.slice(1);
                if (!spacer.textContent) spacer.remove();
            }
            badge.remove();
            pruneEmptyReviewLink(wrapper);
        });
    }

    function canonicalCommentWrapper(anchor) {
        const parent = anchor?.parentElement;
        if (!parent?.matches?.("a:not([href]):not([name]):not([id])")) return anchor;
        const onlyReviewContent = Array.from(parent.childNodes).every(
            (node) =>
                node === anchor ||
                (node.nodeType === Node.TEXT_NODE &&
                    !normalizedVisibleCellText(node.textContent))
        );
        return onlyReviewContent ? parent : anchor;
    }

    function canonicalReviewGapNodes(unit, nextUnit) {
        const nodes = [];
        let next = unit?.nextSibling || null;
        while (next && next !== nextUnit) {
            if (
                next.nodeType !== Node.TEXT_NODE ||
                normalizedVisibleCellText(next.textContent)
            ) {
                return null;
            }
            nodes.push(next);
            next = next.nextSibling;
        }
        return next === nextUnit ? nodes : null;
    }

    function absorbCanonicalReviewWrapperWhitespace(anchor, unit) {
        if (!anchor || !unit || unit === anchor) return;
        const children = Array.from(unit.childNodes);
        const anchorIndex = children.indexOf(anchor);
        if (anchorIndex < 0) return;
        const leading = children.slice(0, anchorIndex);
        const trailing = children.slice(anchorIndex + 1);
        if (leading.length) {
            const fragment = document.createDocumentFragment();
            leading.forEach((node) => fragment.appendChild(node));
            anchor.insertBefore(fragment, anchor.firstChild);
        }
        trailing.forEach((node) => anchor.appendChild(node));
    }

    function mergeCanonicalCommentAnchors(root) {
        const groups = new Map();
        root.querySelectorAll(".comment-anchor[data-cid]").forEach((anchor) => {
            const cid = String(anchor.getAttribute("data-cid") || "");
            if (!cid) return;
            if (!normalizedVisibleCellText(anchor.textContent)) {
                const wrapper = anchor.parentElement;
                anchor.replaceWith(...anchor.childNodes);
                pruneEmptyReviewLink(wrapper);
                return;
            }
            if (!groups.has(cid)) groups.set(cid, []);
            groups.get(cid).push(anchor);
        });
        groups.forEach((anchors) => {
            let target = anchors[0] || null;
            let targetUnit = canonicalCommentWrapper(target);
            anchors.slice(1).forEach((source) => {
                const sourceUnit = canonicalCommentWrapper(source);
                absorbCanonicalReviewWrapperWhitespace(target, targetUnit);
                absorbCanonicalReviewWrapperWhitespace(source, sourceUnit);
                const gapNodes = canonicalReviewGapNodes(
                    targetUnit,
                    sourceUnit
                );
                if (
                    !target?.parentNode ||
                    !source?.parentNode ||
                    targetUnit.parentNode !== sourceUnit.parentNode ||
                    gapNodes === null
                ) {
                    target = source;
                    targetUnit = sourceUnit;
                    return;
                }
                gapNodes.forEach((node) => target.appendChild(node));
                while (source.firstChild) target.appendChild(source.firstChild);
                sourceUnit.remove();
            });
        });
    }

    function normalizeCanonicalEditableTableUids(root) {
        root
            .querySelectorAll(".editable-table-wrapper")
            .forEach((wrapper) => {
                const table = wrapper.querySelector(
                    ":scope > table.editable-table, table.editable-table"
                );
                const oldUid =
                    wrapper.getAttribute("data-uid") ||
                    table?.getAttribute("data-uid") ||
                    "";
                const uid = oldUid.replace(
                    /(?:-page-\d+(?:-prefix)?)+$/,
                    ""
                );
                if (!table || !uid) return;
                wrapper.setAttribute("data-uid", uid);
                table.setAttribute("data-uid", uid);
                wrapper.querySelectorAll("[onclick]").forEach((control) => {
                    const onclick = control.getAttribute("onclick") || "";
                    if (oldUid && oldUid !== uid && onclick.includes(`'${oldUid}'`)) {
                        control.setAttribute(
                            "onclick",
                            onclick.split(`'${oldUid}'`).join(`'${uid}'`)
                        );
                    }
                });
            });
    }

    function isEmptySectionPage(page, afterDeletion = false) {
        if (!page?.matches(PAGE_SELECTOR) || !page.dataset.moduleKey || page.id ||
            page.style.cssText || page.matches("[data-word-import], [data-fixed-module='true'], .manual-page-break, [data-page-break], [data-editor-page-break]")) return false;
        const templateSection = ["sipoc-page", "flowchart-page", "core-sections-page", "support-page"].includes(page.dataset.moduleKey);
        // Older editors recorded an isolated chapter's orientation and break,
        // but not its owner. Only template body pages have unambiguous provenance.
        const legacySection = templateSection && page.dataset.manualPageBreak === "true" &&
            ["portrait", "landscape"].includes(page.dataset.manualOrientation);
        if (page.dataset.pageBreakOwner !== "section" && !legacySection &&
            !(afterDeletion && !hasExplicitBodyPageBreak(page))) return false;
        const cell = getContentCell(page);
        if (!cell || Array.from(cell.children).some(node => !node.matches(".no-print:has(button), .pagination-overlay-control"))) return false;
        const table = cell.closest("table.print-table");
        const header = table.querySelector(":scope > thead > tr > td > .page-header");
        if (!header || table.children.length !== 2 || table.tHead.rows.length !== 1 ||
            table.tHead.rows[0].cells.length !== 1 || header.parentElement.children.length !== 1 ||
            table.tBodies.length !== 1 || table.tBodies[0].rows.length !== 1 ||
            cell.parentElement.cells.length !== 1 || page.children.length !== 1 ||
            isFlowchartFrontPage(page) || page.querySelector("[data-cid], .comment-anchor, [data-comment-source], [data-fixed-module='true'], img, svg, canvas, object, iframe, embed, video, audio")) return false;
        // A template shell has no business text outside its standard repeated header.
        const structure = [page, table, table.tHead, header.parentElement.parentElement, header.parentElement,
            table.tBodies[0], cell.parentElement, cell];
        if (structure.some(node => Array.from(node.childNodes).some(child => child.nodeType === Node.TEXT_NODE && child.data.trim()))) return false;
        const headerText = el => {
            const copy = el.cloneNode(true);
            copy.querySelectorAll(".page-num-placeholder").forEach(number => number.remove());
            return copy.textContent.replace(/\s+/gu, " ").trim();
        };
        const text = headerText(header);
        return [page.previousElementSibling, page.nextElementSibling].some(neighbor => {
            const other = neighbor?.querySelector(":scope > table.print-table > thead > tr > td > .page-header");
            return other && headerText(other) === text;
        });
    }

    function pruneOrphanedFlowchartPages(scope) {
        // Older generic module deletion removed the title but kept its empty
        // orientation page. An ordinary body-flow page has no such provenance.
        const liveGroups = new Set(Array.from(
            scope.querySelectorAll("h2.section-title[data-flowchart-orientation-id]"),
            title => title.dataset.flowchartOrientationId
        ));
        const generatedPages = scope.querySelectorAll("[data-module-key^='flowchart-layout-'][data-flowchart-orientation-id^='flowchart-orientation-'][data-manual-page-break='true']");
        generatedPages.forEach(page => {
            if (!page.matches(PAGE_SELECTOR) || liveGroups.has(page.dataset.flowchartOrientationId) ||
                page.id || page.style.cssText || page.dataset.flowchartSourceManualBreak ||
                page.dataset.flowchartSourceManualOrientation ||
                page.matches(".manual-page-break, [data-page-break], [data-editor-page-break]")) return;
            const cell = getContentCell(page);
            if (cell && !cell.childElementCount && !cell.textContent.trim()) {
                removeLegacyFlowchartSpacer(page);
                page.remove();
            }
        });
    }

    function canonicalizeSerializedHtml(html, options = {}) {
        const preserveLogicalTableIds =
            options.preserveLogicalTableIds === true;
        const holder = document.createElement("div");
        holder.innerHTML = String(html || "");
        restoreCrossOriginFlow(holder);
        const roots = Array.from(holder.querySelectorAll(PAGE_SELECTOR)).filter(
            (page) => page.dataset.paginationContinuation !== "true"
        );
        roots.forEach(normalizeOrigin);
        pruneEmptyGeneratedTableFragments(holder);
        clearSplitTableRowMetadata(holder);
        repairCanonicalTableColumns(holder);
        removeCanonicalCommentBadges(holder);
        mergeCanonicalCommentAnchors(holder);
        normalizeCanonicalEditableTableUids(holder);
        mergeEquivalentInlineRuns(holder);
        // Generated editing placeholders are not authored line breaks. Remove
        // them before runtime metadata is stripped, so save/reopen cannot turn
        // one into permanent document content.
        holder
            .querySelectorAll('br[data-pagination-cell-placeholder="true"]')
            .forEach((placeholder) => placeholder.remove());
        holder
            .querySelectorAll(".pagination-continuation-label")
            .forEach((label) => label.remove());
        holder
            .querySelectorAll("[data-pagination-format-selection-marker]")
            .forEach((marker) => marker.remove());
        holder
            .querySelectorAll("[data-flowchart-runtime-control]")
            .forEach((control) => control.remove());
        holder.querySelectorAll("*").forEach((element) => {
            Array.from(element.attributes).forEach((attribute) => {
                const persistentLogicalTableId =
                    preserveLogicalTableIds &&
                    attribute.name === "data-pagination-logical-table-id" &&
                    (element.matches(".editable-table-wrapper") ||
                        element.matches(RESIZABLE_TABLE_SELECTOR));
                if (
                    !persistentLogicalTableId &&
                    (attribute.name.startsWith("data-pagination-") ||
                        attribute.name === PARAGRAPH_SELECTION_ATTRIBUTE)
                ) {
                    element.removeAttribute(attribute.name);
                }
            });
            element.classList.remove(
                GROWING_PAGE_CLASS,
                "pagination-overflow",
                "pagination-overlay-control",
                EMPTY_SIPOC_ROOT_CLASS,
                "pagination-step-heading-hidden",
                "is-cell-editing",
                "resize-hover",
                ...CELL_SELECTION_DECORATION_CLASSES,
                ...PARAGRAPH_SELECTION_DECORATION_CLASSES
            );
        });
        pruneOrphanedFlowchartPages(holder);
        holder.querySelectorAll(PAGE_SELECTOR).forEach(page => {
            if (isEmptySectionPage(page)) page.remove();
        });
        coalesceContinuousBodyPages(holder);
        return holder.innerHTML;
    }

    function rootPages() {
        return Array.from(document.querySelectorAll(PAGE_SELECTOR)).filter(
            (page) => page.dataset.paginationContinuation !== "true"
        );
    }

    function normalizeDocument() {
        const roots = rootPages();
        roots.forEach(normalizeOrigin);
        pruneEmptyContinuationPages();
        updatePageNumbers();
        return {
            pages: roots.length,
            sipocSteps: document.querySelectorAll(
                "#document-wrapper .sipoc-step:not(#sipoc-template-src)"
            ).length,
        };
    }

    function tablePrefixParts(node) {
        if (!node) return null;
        let wrapper = null;
        let wrapperPathIndices = [];
        if (node.matches(".matrix-wrapper, .editable-table-wrapper")) {
            wrapper = node;
        } else if (node.classList.contains("rich-block")) {
            const text = blockTextEditable(node);
            const area = richContentArea(node);
            const children = Array.from(area?.children || []).filter(
                (child) => !isOverlayControl(child)
            );
            if ((text?.textContent || "").trim() || !children.length) {
                return null;
            }
            wrapper = children[0]?.matches(
                ".matrix-wrapper, .editable-table-wrapper"
            )
                ? children[0]
                : null;
        } else {
            let candidate = node;
            let depth = 0;
            while (
                candidate?.nodeType === Node.ELEMENT_NODE &&
                !candidate.matches(
                    ".matrix-wrapper, .editable-table-wrapper"
                ) &&
                depth < 8
            ) {
                const allChildren = Array.from(candidate.children || []);
                const children = allChildren.filter(
                    (child) => !isOverlayControl(child)
                );
                if (!children.length) {
                    candidate = null;
                    break;
                }
                const first = children[0];
                wrapperPathIndices.push(allChildren.indexOf(first));
                candidate = first;
                depth += 1;
            }
            wrapper = candidate?.matches?.(
                ".matrix-wrapper, .editable-table-wrapper"
            )
                ? candidate
                : null;
        }
        const table = wrapper?.querySelector(":scope > table, table");
        const body = table?.tBodies?.[0];
        if (!wrapper || !table || !body?.rows?.length) return null;
        return { node, wrapper, table, body, wrapperPathIndices };
    }

    function rowLooksLikeHeader(row) {
        const cells = Array.from(row?.cells || []);
        if (cells.length < 2) return false;
        return cells.every((cell) => {
            const weight = Number.parseInt(
                getComputedStyle(cell).fontWeight || "400",
                10
            );
            return (
                weight >= 600 ||
                Boolean(cell.querySelector("b, strong")) ||
                /font-weight\s*:\s*(bold|[6-9]00)/i.test(
                    cell.getAttribute("style") || ""
                )
            );
        });
    }

    function safeHeadRowCount(table) {
        const bodyRows = Array.from(table?.tBodies?.[0]?.rows || []);
        const grid = buildTableGrid({ rows: bodyRows });
        if (!grid.rows.length) return 0;
        const boundaries = [];
        for (let boundary = 1; boundary <= grid.rows.length; boundary += 1) {
            let crossing = false;
            grid.origins.forEach((origin) => {
                if (
                    origin.row < boundary &&
                    origin.row + origin.rowSpan > boundary
                ) {
                    crossing = true;
                }
            });
            if (!crossing) boundaries.push(boundary);
        }
        if (!boundaries.length) return 0;
        if (
            !table.tHead?.rows?.length &&
            rowLooksLikeHeader(grid.rows[0]) &&
            grid.rows.length > 1
        ) {
            return boundaries.find((boundary) => boundary > 1) || 0;
        }
        return boundaries[0];
    }

    function topFlowNode(node, cell) {
        let current = node;
        while (current?.parentElement && current.parentElement !== cell) {
            current = current.parentElement;
        }
        return current?.parentElement === cell ? current : null;
    }

    function matchingTailTable(cell, logicalId) {
        if (!logicalId) return null;
        const lastFlow = getFlowNodes(cell).at(-1);
        const tables = Array.from(
            cell.querySelectorAll(
                `:is(table.editable-table, table.premium-matrix)[data-pagination-logical-table-id="${CSS.escape(logicalId)}"]`
            )
        );
        const table = tables.at(-1);
        return table && topFlowNode(table, cell) === lastFlow && tableIsAtFlowTail(table, lastFlow) ? table : null;
    }

    function cloneEmptyTablePrefix(parts) {
        const node = parts.node.cloneNode(true);
        stripDuplicateIds(node);
        let branch = node;
        for (const index of parts.wrapperPathIndices || []) {
            const selected = branch.children?.[index];
            if (!selected) return null;
            Array.from(branch.children).forEach((child) => {
                if (child !== selected) child.remove();
            });
            branch = selected;
        }
        const cloneParts = tablePrefixParts(node);
        if (!cloneParts) return null;
        if (node.classList.contains("rich-block")) {
            const area = richContentArea(node);
            Array.from(area?.children || []).forEach((child) => {
                if (
                    child !== cloneParts.wrapper &&
                    !isOverlayControl(child)
                ) {
                    child.remove();
                }
            });
        }
        cloneParts.body.replaceChildren();
        return cloneParts;
    }

    function removeEmptyTablePrefixSource(parts) {
        if (!parts?.node || !parts?.wrapper) return;
        if (parts.node === parts.wrapper) {
            parts.node.remove();
            return;
        }

        const richOwner = parts.wrapper.closest(".rich-block");
        let parent = parts.wrapper.parentElement;
        parts.wrapper.remove();
        if (richOwner) {
            removeEmptyRichTableOwner(richOwner);
            return;
        }

        while (parent && parent !== parts.node) {
            const next = parent.parentElement;
            if (nestedFlowChildren(parent).length) break;
            parent.remove();
            parent = next;
        }
        if (
            parts.node.isConnected &&
            !nestedFlowChildren(parts.node).length &&
            !(parts.node.textContent || "").trim()
        ) {
            parts.node.remove();
        }
    }

    function restoreRowsAtStart(body, rows) {
        const reference = body.firstChild;
        rows.forEach((row) => body.insertBefore(row, reference));
    }

    function mergeMovedRowspanContinuations(table, movedRows) {
        if (!table || !movedRows?.length) return;
        const movedCells = new Set(
            movedRows.flatMap((row) => Array.from(row.cells || []))
        );
        movedRows.forEach((row) => {
            Array.from(row.cells || []).forEach((continuation) => {
                const key = continuation.dataset.paginationRowspanKey;
                if (
                    !key ||
                    continuation.dataset.paginationRowspanContinuation !==
                        "true"
                ) {
                    return;
                }
                const previous = Array.from(
                    table.querySelectorAll(
                        `[data-pagination-rowspan-key="${CSS.escape(key)}"]`
                    )
                ).find(
                    (candidate) =>
                        !movedCells.has(candidate) &&
                        candidate.closest("table") === table
                );
                if (!previous) return;
                const previousSpan = Math.max(
                    1,
                    previous.rowSpan || 1
                );
                const continuationSpan = Math.max(
                    1,
                    continuation.rowSpan || 1
                );
                const previousRow = previous.closest("tr");
                const continuationRow = continuation.closest("tr");
                const section = previousRow?.parentElement;
                const rows = Array.from(section?.rows || []);
                const previousIndex = rows.indexOf(previousRow);
                const continuationIndex = rows.indexOf(continuationRow);
                previous.rowSpan =
                    section &&
                    section === continuationRow?.parentElement &&
                    previousIndex >= 0 &&
                    continuationIndex > previousIndex
                        ? Math.max(
                              previousSpan,
                              continuationIndex - previousIndex +
                                  continuationSpan
                          )
                        : previousSpan + continuationSpan;
                continuation.remove();
            });
        });
    }

    function markPrefixFragment(source, prefix) {
        // A nested module can already own the outer fragment key. Its table
        // still needs its own identity, particularly fixed matrices without UID.
        // Otherwise canonical rejoin restores the module but leaves two tables.
        if (source.wrapper !== source.node && !source.wrapper.dataset.paginationFragmentKey) {
            const key = fragmentKey("table");
            source.wrapper.dataset.paginationFragmentKey = key;
            source.wrapper.dataset.paginationFragmentType = "table";
            source.wrapper.dataset.paginationFragmentRoot = "true";
            prefix.wrapper.dataset.paginationFragmentKey = key;
            prefix.wrapper.dataset.paginationFragmentType = "table";
            delete prefix.wrapper.dataset.paginationFragmentRoot;
        }
        if (!source.node.dataset.paginationFragmentKey) {
            // The table wrapper has its own key. Its rich owner can also hold
            // text and other tables, all of which must survive canonical rejoin.
            const type = source.node.matches(".rich-block") ? "rich" : "table";
            const key = fragmentKey(type);
            source.node.dataset.paginationFragmentKey = key;
            source.node.dataset.paginationFragmentType = type;
            source.node.dataset.paginationFragmentRoot = "true";
            delete source.node.dataset.paginationContinuationFragment;
            prefix.node.dataset.paginationFragmentKey = key;
            prefix.node.dataset.paginationFragmentType = type;
        }
        if (source.node.dataset.paginationFragmentRoot === "true") {
            delete source.node.dataset.paginationFragmentRoot;
            source.node.dataset.paginationContinuationFragment = "true";
            prefix.node.dataset.paginationFragmentRoot = "true";
            delete prefix.node.dataset.paginationContinuationFragment;
        } else {
            prefix.node.dataset.paginationContinuationFragment = "true";
        }

        if (
            source.wrapper !== source.node &&
            source.wrapper.dataset.paginationFragmentKey
        ) {
            if (
                source.wrapper.dataset.paginationFragmentRoot === "true"
            ) {
                delete source.wrapper.dataset.paginationFragmentRoot;
                source.wrapper.dataset.paginationContinuationFragment =
                    "true";
                prefix.wrapper.dataset.paginationFragmentRoot = "true";
                delete prefix.wrapper.dataset
                    .paginationContinuationFragment;
            } else {
                delete prefix.wrapper.dataset.paginationFragmentRoot;
                prefix.wrapper.dataset.paginationContinuationFragment =
                    "true";
            }
        }

        if (source.wrapper.dataset.paginationNestedTableRoot === "true") {
            delete source.wrapper.dataset.paginationNestedTableRoot;
            source.wrapper.dataset.paginationNestedTableFragment = "true";
            prefix.wrapper.dataset.paginationNestedTableRoot = "true";
            delete prefix.wrapper.dataset.paginationNestedTableFragment;
        } else if (source.wrapper.dataset.paginationNestedTableKey) {
            prefix.wrapper.dataset.paginationNestedTableFragment = "true";
        }
    }

    function firstTableRowFits(page, prefixBody, sourceBody) {
        const sourceRow = sourceBody?.rows?.[0];
        if (!page || !prefixBody || !sourceRow) return false;
        const probe = sourceRow.cloneNode(true);
        stripDuplicateIds(probe);
        Array.from(probe.cells).forEach((cell) => {
            const key = cell.dataset.paginationRowspanKey;
            if (
                key &&
                cell.dataset.paginationRowspanContinuation === "true" &&
                prefixBody.closest("table")?.querySelector(
                    `[data-pagination-rowspan-key="${CSS.escape(key)}"]`
                )
            ) {
                cell.remove();
                return;
            }
            cell.rowSpan = 1;
        });
        prefixBody.appendChild(probe);
        const fits = !pageOverflows(page);
        probe.remove();
        return fits;
    }

    function compactSplitRowFragmentContent(page, prefix, source) {
        if (!source.table?.classList.contains("editable-table")) return false;
        const continuation = source.body?.rows?.[0];
        const key =
            continuation?.dataset.editorRowFragmentKey ||
            continuation?.dataset.paginationRowFragmentKey;
        if (
            !key ||
            continuation.dataset.paginationRowFragmentCompacted === "true" ||
            (continuation.dataset.editorRowFragmentContinuation !== "true" &&
                continuation.dataset.paginationRowFragmentContinuation !==
                    "true")
        ) {
            return false;
        }
        const root = Array.from(prefix.body?.rows || []).find(
            (row) =>
                (row.dataset.editorRowFragmentKey ||
                    row.dataset.paginationRowFragmentKey) === key &&
                (row.dataset.editorRowFragmentRoot === "true" ||
                    row.dataset.paginationRowFragmentRoot === "true")
        );
        if (!root) return false;

        const prefixHtml = prefix.table.innerHTML;
        const sourceHtml = source.table.innerHTML;
        const rootCells = new Map();
        Array.from(root.cells).forEach((cell, index) => {
            const column = cellLogicalColumn(cell, null, index);
            if (column !== null && !rootCells.has(column)) {
                rootCells.set(column, cell);
            }
        });
        const pairs = Array.from(continuation.cells)
            .map((cell, index) => ({
                source: cell,
                target: rootCells.get(cellLogicalColumn(cell, null, index)),
            }))
            .filter(
                ({ source: sourceCell, target }) =>
                    target &&
                    sourceCell.dataset.paginationRowspanContinuation !==
                        "true"
            );
        let moved = false;
        pairs.forEach(({ source: sourceCell, target }) => {
            const nodes = orderedCellContentNodes(sourceCell);
            if (!nodes.length) return;
            removeGeneratedCellPlaceholders(target);
            const control = Array.from(target.children).find((node) =>
                node.matches(".no-print, .delete-btn-wrapper")
            );
            nodes.forEach((node) => target.insertBefore(node, control || null));
            moved = true;
        });
        if (!moved) return false;

        let safety = 0;
        while (
            pageOverflows(page) &&
            safety < MAX_TALL_ROW_SPLIT_STEPS
        ) {
            const candidate = pairs
                .map(({ source: targetCell, target: sourceCell }) => ({
                    source: sourceCell,
                    target: targetCell,
                    height: cellContentHeight(sourceCell),
                    hasContent: orderedCellContentNodes(sourceCell).length > 0,
                }))
                .filter((entry) => entry.hasContent)
                .sort((left, right) => right.height - left.height)[0];
            if (
                !candidate ||
                !moveCellTailForFit(
                    candidate.source,
                    candidate.target,
                    page
                )
            ) {
                break;
            }
            safety += 1;
        }
        pairs.forEach(({ source: sourceCell }) => ensureCellFlowPlaceholder(sourceCell));
        if (
            pageOverflows(page) ||
            (prefix.table.innerHTML === prefixHtml &&
                source.table.innerHTML === sourceHtml)
        ) {
            prefix.table.innerHTML = prefixHtml;
            source.table.innerHTML = sourceHtml;
            prefix.body = prefix.table.tBodies?.[0] || null;
            source.body = source.table.tBodies?.[0] || null;
            return false;
        }
        continuation.dataset.paginationRowFragmentCompacted = "true";
        root.dataset.paginationRowFragmentCompacted = "true";
        return true;
    }

    function moveFirstTableRowAcrossRowspans(source, prefix, page) {
        const sourceRow = source.body?.rows?.[0];
        if (!sourceRow) return false;

        const sourceTableHtml = source.table.innerHTML;
        const prefixTableHtml = prefix.table.innerHTML;

        const fitsAsWholeRow = firstTableRowFits(
            page,
            prefix.body,
            source.body
        );
        const hasForwardRowspan = Array.from(sourceRow.cells || []).some(
            (cell) => Math.max(1, cell.rowSpan || 1) > 1
        );
        if (!hasForwardRowspan) return false;

        const grid = buildTableGrid(source.table);
        const nextRow = source.body.rows?.[1] || null;
        annotateRowLogicalColumns(sourceRow, grid);
        annotateRowLogicalColumns(nextRow, grid);
        const compactDebug = {
            logicalId:
                source.table.dataset.paginationLogicalTableId ||
                source.table.dataset.uid ||
                "",
            sourceText: String(sourceRow.textContent || "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 240),
            sourceCellsBefore: Array.from(sourceRow.cells).map(
                (cell, index) => ({
                    index,
                    column: grid.origins.get(cell)?.column ?? null,
                    rowSpan: Math.max(1, cell.rowSpan || 1),
                    continuation:
                        cell.dataset.paginationRowspanContinuation === "true",
                    text: String(cell.textContent || "")
                        .replace(/\s+/g, " ")
                        .trim()
                        .slice(0, 80),
                })
            ),
            nextCellsBefore: Array.from(nextRow?.cells || []).map(
                (cell, index) => ({
                    index,
                    column: grid.origins.get(cell)?.column ?? null,
                    rowSpan: Math.max(1, cell.rowSpan || 1),
                    continuation:
                        cell.dataset.paginationRowspanContinuation === "true",
                    text: String(cell.textContent || "")
                        .replace(/\s+/g, " ")
                        .trim()
                        .slice(0, 80),
                })
            ),
            actions: [],
            fitsAsWholeRow,
        };
        Array.from(sourceRow.cells).forEach((cell, index) => {
            const origin = grid.origins.get(cell);
            const column = origin?.column ?? index;
            const span = Math.max(1, cell.rowSpan || 1);
            if (span <= 1 || !nextRow) return;

            const key = ensureRowspanKey(cell);
            const continuation = cell.cloneNode(true);
            stripDuplicateIds(continuation);
            continuation.replaceChildren(createCellFlowPlaceholder());
            continuation.rowSpan = span - 1;
            continuation.dataset.paginationRowspanKey = key;
            continuation.dataset.paginationRowspanContinuation = "true";
            delete continuation.dataset.paginationRowspanRoot;
            delete continuation.dataset.paginationRowspanSharedRow;
            setCellLogicalColumn(continuation, column);
            insertCellAtGridColumn(nextRow, continuation, column, grid.origins);

            if (
                cell.dataset.paginationRowspanContinuation === "true"
            ) {
                const prefixCell = prefix.node.querySelector(
                    `[data-pagination-rowspan-key="${CSS.escape(key)}"]`
                );
                if (prefixCell) {
                    if (!fitsAsWholeRow) {
                        compactDebug.actions.push({
                            column,
                            span,
                            kind: "retain-continuation-for-row-split",
                        });
                        cell.rowSpan = 1;
                        return;
                    }
                    compactDebug.actions.push({
                        column,
                        span,
                        kind: "extend-prefix-continuation",
                    });
                    prefixCell.rowSpan =
                        Math.max(1, prefixCell.rowSpan || 1) + 1;
                    cell.remove();
                    return;
                }
            }
            compactDebug.actions.push({
                column,
                span,
                kind: "split-rowspan-root",
            });
            cell.rowSpan = 1;
        });
        prefix.body.appendChild(sourceRow);
        if (
            pageOverflows(page) &&
            !splitTallTableRow(prefix.table, source.body, page)
        ) {
            compactDebug.failure = "row-content-split-failed";
            window.__paginationV32CompactRowDebug = Array.from(
                window.__paginationV32CompactRowDebug || []
            )
                .concat(compactDebug)
                .slice(-500);
            prefix.table.innerHTML = prefixTableHtml;
            source.table.innerHTML = sourceTableHtml;
            prefix.body = prefix.table.tBodies?.[0] || null;
            source.body = source.table.tBodies?.[0] || null;
            return false;
        }
        compactDebug.prefixCellsAfter = Array.from(sourceRow.cells).map(
            (cell, index) => ({
                index,
                rowSpan: Math.max(1, cell.rowSpan || 1),
                continuation:
                    cell.dataset.paginationRowspanContinuation === "true",
                text: String(cell.textContent || "")
                    .replace(/\s+/g, " ")
                    .trim()
                    .slice(0, 80),
            })
        );
        compactDebug.nextCellsAfter = Array.from(
            source.body?.rows?.[0]?.cells || []
        ).map((cell, index) => ({
            index,
            rowSpan: Math.max(1, cell.rowSpan || 1),
            continuation:
                cell.dataset.paginationRowspanContinuation === "true",
            text: String(cell.textContent || "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 80),
        }));
        window.__paginationV32CompactRowDebug = Array.from(
            window.__paginationV32CompactRowDebug || []
        )
            .concat(compactDebug)
            .slice(-500);
        return true;
    }

    function splitFirstTableRowToFit(source, prefix, page) {
        const row = source.body?.rows?.[0];
        if (!row || !prefix.body) return false;
        const reference = row.nextSibling;
        prefix.body.appendChild(row);
        if (!pageOverflows(page)) return true;
        if (
            shouldSplitTailRowIntoRemainingSpace(prefix.table, page) &&
            splitTallTableRow(prefix.table, source.body, page)
        ) {
            return true;
        }
        source.body.insertBefore(row, reference || source.body.firstChild);
        return false;
    }

    function compactSafeTablePrefix(page, nextPage, options = {}) {
        const cell = getContentCell(page);
        const nextCell = getContentCell(nextPage);
        const source = tablePrefixParts(firstFlowNode(nextCell));
        if (!cell || !nextCell || !source) return false;
        if (source.table.classList.contains("sipoc-table")) return false;

        ensureResizableTableLogicalId(source.table);
        const logicalId =
            source.table.dataset.paginationLogicalTableId ||
            source.table.dataset.uid ||
            "";
        const existing = matchingTailTable(cell, logicalId);
        if (options.existingOnly === true && !existing) return false;
        if (options.newOnly === true && existing) return false;
        let prefix = existing
            ? {
                  node: topFlowNode(existing, cell),
                  wrapper: existing.closest(
                      ".matrix-wrapper, .editable-table-wrapper"
                  ),
                  table: existing,
                  body: existing.tBodies?.[0],
              }
            : cloneEmptyTablePrefix(source);
        if (!prefix?.body) return false;

        let created = false;
        if (!existing) {
            cell.appendChild(prefix.node);
            created = true;
        }

        let moved = existing
            ? compactSplitRowFragmentContent(page, prefix, source)
            : false;
        let safety = 0;
        const maxMoves = Number.isFinite(options.maxMoves)
            ? Math.max(1, options.maxMoves)
            : 1000;
        while (
            source.body.rows.length &&
            safety < 1000 &&
            safety < maxMoves
        ) {
            const count = safeHeadRowCount(source.table);
            if (!count) {
                if (
                    moveFirstTableRowAcrossRowspans(
                        source,
                        prefix,
                        page
                    ) || splitFirstTableRowToFit(source, prefix, page)
                ) {
                    moved = true;
                    safety += 1;
                    continue;
                }
                break;
            }
            const rows = Array.from(source.body.rows).slice(0, count);
            rows.forEach((row) => prefix.body.appendChild(row));
            if (pageOverflows(page)) {
                restoreRowsAtStart(source.body, rows);
                if (
                    moveFirstTableRowAcrossRowspans(
                        source,
                        prefix,
                        page
                    ) || splitFirstTableRowToFit(source, prefix, page)
                ) {
                    moved = true;
                    safety += 1;
                    continue;
                }
                break;
            }
            mergeMovedRowspanContinuations(prefix.table, rows);
            moved = true;
            safety += 1;
        }

        if (!moved) {
            if (created) prefix.node.remove();
            return false;
        }

        if (created) {
            markPrefixFragment(source, prefix);
            uniqueFragmentUid(
                prefix.node,
                `page-${continuationIndex(pageOrigin(page))}-prefix`
            );
        }
        if (!source.body.rows.length) removeEmptyTablePrefixSource(source);
        return true;
    }

    function nestedTailTable(container, logicalId) {
        if (!container || !logicalId) return null;
        const last = nestedFlowChildren(container).at(-1);
        if (!last) return null;
        const tables = Array.from(
            last.querySelectorAll(
                `:is(table.editable-table, table.premium-matrix)[data-pagination-logical-table-id="${CSS.escape(logicalId)}"]`
            )
        );
        const table = tables.at(-1);
        return table && tableIsAtFlowTail(table, last) ? table : null;
    }

    function compactSafeNestedTablePrefix(page, current, source) {
        const sourceNode = nestedFlowChildren(source)[0];
        const sourceParts = tablePrefixParts(sourceNode);
        if (
            !sourceParts ||
            sourceParts.table.classList.contains("sipoc-table")
        ) {
            return false;
        }

        ensureResizableTableLogicalId(sourceParts.table);
        const logicalId =
            sourceParts.table.dataset.paginationLogicalTableId || "";
        const existing = nestedTailTable(current, logicalId);
        let prefix = existing
            ? {
                  node: nestedFlowChildren(current).at(-1),
                  wrapper: existing.closest(
                      ".matrix-wrapper, .editable-table-wrapper"
                  ),
                  table: existing,
                  body: existing.tBodies?.[0],
              }
            : cloneEmptyTablePrefix(sourceParts);
        if (!prefix?.body) return false;

        let created = false;
        if (!existing) {
            current.appendChild(prefix.node);
            created = true;
        }

        let moved = existing
            ? compactSplitRowFragmentContent(
                  page,
                  prefix,
                  sourceParts
              )
            : false;
        let safety = 0;
        while (sourceParts.body.rows.length && safety < 1000) {
            const count = safeHeadRowCount(sourceParts.table);
            if (!count) {
                if (
                    moveFirstTableRowAcrossRowspans(
                        sourceParts,
                        prefix,
                        page
                    ) ||
                    splitFirstTableRowToFit(
                        sourceParts,
                        prefix,
                        page
                    )
                ) {
                    moved = true;
                    safety += 1;
                    continue;
                }
                break;
            }
            const rows = Array.from(sourceParts.body.rows).slice(0, count);
            rows.forEach((row) => prefix.body.appendChild(row));
            if (pageOverflows(page)) {
                restoreRowsAtStart(sourceParts.body, rows);
                if (
                    moveFirstTableRowAcrossRowspans(
                        sourceParts,
                        prefix,
                        page
                    ) ||
                    splitFirstTableRowToFit(
                        sourceParts,
                        prefix,
                        page
                    )
                ) {
                    moved = true;
                    safety += 1;
                    continue;
                }
                break;
            }
            mergeMovedRowspanContinuations(prefix.table, rows);
            moved = true;
            safety += 1;
        }

        if (!moved) {
            if (created) prefix.node.remove();
            return false;
        }

        if (created) {
            markPrefixFragment(sourceParts, prefix);
            uniqueFragmentUid(
                prefix.node,
                `page-${continuationIndex(pageOrigin(page))}-nested-prefix`
            );
        }
        if (!sourceParts.body.rows.length) {
            removeEmptyTablePrefixSource(sourceParts);
        }
        if (!nestedFlowChildren(source).length) source.remove();
        return true;
    }

    function compactSafeTableRows(root, options = {}) {
        const reflowLimit = currentReflowStepLimit();
        const origin = pageOrigin(root);
        let page = root;
        let safety = 0;
        while (page && safety < reflowLimit) {
            let next = page.nextElementSibling;
            if (
                !next ||
                next.dataset.paginationContinuation !== "true" ||
                next.dataset.paginationOrigin !== origin
            ) {
                break;
            }
            while (
                compactSafeTablePrefix(page, next, options) &&
                safety < reflowLimit
            ) {
                safety += 1;
            }
            if (!firstFlowNode(getContentCell(next))) {
                const following = next.nextElementSibling;
                next.remove();
                next = following;
            }
            page =
                next &&
                next.dataset.paginationContinuation === "true" &&
                next.dataset.paginationOrigin === origin
                    ? next
                    : null;
            safety += 1;
        }
    }

    function compactSafeTablesAcrossAdjacentPages(options = {}) {
        const reflowLimit = currentReflowStepLimit();
        const pages = Array.from(document.querySelectorAll(PAGE_SELECTOR));
        let safety = 0;
        for (
            let index = 0;
            index < pages.length - 1 && safety < reflowLimit;
            index += 1
        ) {
            const page = pages[index];
            const next = pages[index + 1];
            if (
                pageOrigin(page) !== pageOrigin(next) ||
                pageOrientation(page) !== pageOrientation(next)
            ) {
                continue;
            }
            while (
                compactSafeTablePrefix(page, next, options) &&
                safety < reflowLimit
            ) {
                safety += 1;
            }
            safety += 1;
        }
    }

    function compactSafeNestedFlowPrefix(page, nextPage) {
        const cell = getContentCell(page);
        const nextCell = getContentCell(nextPage);
        const current = getFlowNodes(cell).at(-1);
        const source = firstFlowNode(nextCell);
        const nestedPair =
            !current?.matches?.(
                '[data-pagination-flow-container="true"]'
            ) ||
            !source?.matches?.(
                '[data-pagination-flow-container="true"]'
            )
                ? false
                : true;
        const sipocPair = Boolean(
            current?.matches?.(".sipoc-container-class") &&
                source?.matches?.(".sipoc-container-class")
        );
        if (!nestedPair && !sipocPair) {
            return false;
        }

        const currentKey = current.dataset.paginationFragmentKey || "";
        const sourceKey = source.dataset.paginationFragmentKey || "";
        const currentOwner =
            current.dataset.paginationFlowOwnerKey || "";
        const sourceOwner = source.dataset.paginationFlowOwnerKey || "";
        if (
            (!currentKey || currentKey !== sourceKey) &&
            (!currentOwner || currentOwner !== sourceOwner)
        ) {
            return false;
        }

        const first = nestedFlowChildren(source)[0];
        if (!first) return false;
        if (tablePrefixParts(first)) {
            return compactSafeNestedTablePrefix(page, current, source);
        }
        const reference = first.nextSibling;
        current.appendChild(first);
        if (pageOverflows(page)) {
            source.insertBefore(first, reference || null);
            return false;
        }

        if (!nestedFlowChildren(source).length) source.remove();
        return true;
    }

    function compactSafeNestedFlowPrefixes(root) {
        const reflowLimit = currentReflowStepLimit();
        const origin = pageOrigin(root);
        let page = root;
        let safety = 0;
        while (page && safety < reflowLimit) {
            let next = page.nextElementSibling;
            if (
                !next ||
                next.dataset.paginationContinuation !== "true" ||
                next.dataset.paginationOrigin !== origin
            ) {
                break;
            }
            while (
                compactSafeNestedFlowPrefix(page, next) &&
                safety < reflowLimit
            ) {
                safety += 1;
            }
            if (!firstFlowNode(getContentCell(next))) {
                const following = next.nextElementSibling;
                next.remove();
                next = following;
            }
            page =
                next &&
                next.dataset.paginationContinuation === "true" &&
                next.dataset.paginationOrigin === origin
                    ? next
                    : null;
            safety += 1;
        }
    }

    function canCompactWholeFlowNode(node) {
        if (!node) return false;
        if (node.matches(".sipoc-container-class")) return false;
        if (
            node.matches(".rich-block") &&
            node.dataset.paginationFragmentKey &&
            node.querySelector("table.editable-table")
        ) {
            return false;
        }
        if (
            node.dataset.paginationFragmentType === "table" ||
            node.dataset.paginationFragmentType === "sipoc" ||
            node.dataset.paginationSipocOwnerKey
        ) {
            return false;
        }
        if (
            node.matches(
                ".matrix-wrapper, .editable-table-wrapper, .sipoc-container-class"
            )
        ) {
            return (
                !node.dataset.paginationFragmentKey &&
                !node.querySelector(
                    '[data-pagination-sipoc-step-fragment="true"], [data-pagination-nested-table-fragment="true"], tr[data-editor-row-fragment-continuation="true"], tr[data-pagination-row-fragment-continuation="true"]'
                )
            );
        }
        return true;
    }

    function compactSafeWholeNodes(root) {
        const reflowLimit = currentReflowStepLimit();
        const origin = pageOrigin(root);
        let page = root;
        let safety = 0;
        while (page && safety < reflowLimit) {
            let next = page.nextElementSibling;
            if (
                !next ||
                next.dataset.paginationContinuation !== "true" ||
                next.dataset.paginationOrigin !== origin
            ) {
                break;
            }

            pruneEmptyGeneratedTableFragments(page);
            pruneEmptyGeneratedTableFragments(next);
            const cell = getContentCell(page);
            const nextCell = getContentCell(next);
            const nodes = getFlowNodes(nextCell);
            if (!cell || !nextCell) break;
            if (!nodes.length) {
                next.remove();
                safety += 1;
                continue;
            }

            const first = nodes[0];
            if (!canCompactWholeFlowNode(first)) {
                page = next;
                safety += 1;
                continue;
            }
            const group = [first];
            if (
                /^H[12]$/.test(first.tagName) &&
                nodes[1]
            ) {
                // A split table/SIPOC is compacted by its own guarded path.
                // Do not pull only its heading back and orphan it on this page.
                if (!canCompactWholeFlowNode(nodes[1])) {
                    page = next;
                    safety += 1;
                    continue;
                }
                group.push(nodes[1]);
            }
            group.forEach((node) => cell.appendChild(node));
            if (pageOverflows(page)) {
                let splitSafety = 0;
                while (
                    pageOverflows(page) &&
                    group.some((node) => page.contains(node)) &&
                    splitSafety < reflowLimit
                ) {
                    if (!moveTailUnit(page, next)) break;
                    splitSafety += 1;
                }
                const retained = group.some((node) => page.contains(node));
                if (pageOverflows(page) || !retained) {
                    group.forEach((node) => {
                        if (page.contains(node)) {
                            nextCell.insertBefore(node, firstFlowNode(nextCell));
                        }
                    });
                    page = next;
                }
            }
            safety += 1;
        }
    }

    function supportsCrossOriginFlow(page) {
        if (!page || page.id === "page-cover" || !getContentCell(page)) {
            return false;
        }
        const identity = `${page.id || ""} ${
            page.dataset.moduleKey || ""
        } ${pageOrigin(page)}`.toLowerCase();
        return !/(^|[-_\s])(cover|revision|toc)([-_\s]|$)/.test(identity);
    }

    function compactAcrossAdjacentOrigins() {
        // A source page is a logical module boundary. Moving nodes across that
        // boundary changes chapter order and makes normalization ambiguous.
        return 0;
    }

    function splitOverflowingRoot(root) {
        if (root.id === "page-cover") return 0;
        const maxReflowSteps = currentReflowStepLimit();
        let created = 0;
        let page = root;
        let safety = 0;
        let previousProgressSignature = "";
        let stagnantSteps = 0;

        const startSpan = rootPageSpan(root);
        while (page && safety < Math.max(maxReflowSteps, (startSpan + created) * REFLOW_STEPS_PER_ROOT_PAGE)) {
            pruneEmptyGeneratedTableFragments(page);
            if (safety % 250 === 0) {
                const traceCell = getContentCell(page);
                const traceNodes = getFlowNodes(traceCell);
                const traceLast = traceNodes[traceNodes.length - 1];
                const traceNext = page.nextElementSibling;
                window.__paginationV32MoveTrace =
                    window.__paginationV32MoveTrace || [];
                window.__paginationV32MoveTrace.push({
                    event: "loop-sample",
                    safety,
                    page: page.dataset.moduleKey || page.id || "",
                    flowNodes: traceNodes.length,
                    lastNodeClass: traceLast?.className || "",
                    lastNodeChildren: traceLast?.children?.length || 0,
                    lastFragmentKey:
                        traceLast?.dataset?.paginationFragmentKey || "",
                    lastOwnerKey:
                        traceLast?.dataset?.paginationFlowOwnerKey || "",
                    nextPage:
                        traceNext?.dataset?.moduleKey || traceNext?.id || "",
                    nextFlowNodes: getFlowNodes(
                        getContentCell(traceNext)
                    ).length,
                });
            }
            page.classList.remove("pagination-overflow");
            if (!pageOverflows(page)) {
                previousProgressSignature = "";
                stagnantSteps = 0;
                const next = page.nextElementSibling;
                page =
                    next &&
                    next.dataset.paginationContinuation === "true" &&
                    next.dataset.paginationOrigin === pageOrigin(root)
                        ? next
                        : null;
                safety += 1;
                continue;
            }

            const nextPage = getOrCreateContinuation(page);
            if (!nextPage) {
                page.classList.add("pagination-overflow");
                break;
            }
            if (nextPage.dataset.paginationFresh !== "false") {
                nextPage.dataset.paginationFresh = "false";
                created += 1;
            }
            const moveResult = moveTailUnit(page, nextPage);
            if (!moveResult) {
                window.__paginationV32MoveTrace =
                    window.__paginationV32MoveTrace || [];
                window.__paginationV32MoveTrace.push({
                    event: "move-failed",
                    page: page.dataset.moduleKey || page.id || "",
                    flowNodes: getFlowNodes(getContentCell(page)).length,
                    lastNode:
                        getFlowNodes(getContentCell(page)).at(-1)?.className ||
                        "",
                });
                page.classList.add("pagination-overflow");
                const following = page.nextElementSibling;
                page =
                    following &&
                    following.dataset.paginationContinuation === "true" &&
                    following.dataset.paginationOrigin === pageOrigin(root)
                        ? following
                        : null;
                safety += 1;
                continue;
            }
            const progressCell = getContentCell(page);
            const progressNodes = getFlowNodes(progressCell);
            const progressLast = progressNodes[progressNodes.length - 1];
            const progressSignature = [
                page.dataset.moduleKey || page.id || "",
                progressNodes.length,
                progressLast?.dataset?.paginationFragmentKey || "",
                progressLast?.children?.length || 0,
                progressLast?.querySelectorAll?.("tr")?.length || 0,
                Math.round(
                    (progressLast ? window.EditorGeometry.paperRect(progressLast).height : 0)
                ),
                getFlowNodes(getContentCell(nextPage)).length,
            ].join("|");
            if (progressSignature === previousProgressSignature) {
                stagnantSteps += 1;
            } else {
                previousProgressSignature = progressSignature;
                stagnantSteps = 0;
            }
            if (stagnantSteps >= MAX_STAGNANT_REFLOW_STEPS) {
                window.__paginationV32MoveTrace =
                    window.__paginationV32MoveTrace || [];
                window.__paginationV32MoveTrace.push({
                    event: "stagnant-limit",
                    page: page.dataset.moduleKey || page.id || "",
                    stagnantSteps,
                    signature: progressSignature,
                });
                page.classList.add("pagination-overflow");
                break;
            }
            if (
                moveResult.kind === "move" &&
                !getFlowNodes(getContentCell(page)).length &&
                pageOverflows(nextPage)
            ) {
                window.__paginationV32MoveTrace =
                    window.__paginationV32MoveTrace || [];
                window.__paginationV32MoveTrace.push({
                    event: "empty-page-guard",
                    page: page.dataset.moduleKey || page.id || "",
                    nextPage:
                        nextPage.dataset.moduleKey || nextPage.id || "",
                    movedNodes: moveResult.nodes.length,
                    movedNodeClass: moveResult.nodes[0]?.className || "",
                    movedNodeHeight:
                        (moveResult.nodes[0] ? window.EditorGeometry.paperRect(moveResult.nodes[0]).height : 0),
                    nextFlowNodes:
                        getFlowNodes(getContentCell(nextPage)).length,
                });
                const sourceCell = getContentCell(page);
                moveResult.nodes.forEach((node) => sourceCell.appendChild(node));
                if (!getFlowNodes(getContentCell(nextPage)).length) nextPage.remove();
                page.classList.add("pagination-overflow");
                break;
            }
            safety += 1;
        }

        if (safety >= maxReflowSteps) {
            window.__paginationV32MoveTrace =
                window.__paginationV32MoveTrace || [];
            window.__paginationV32MoveTrace.push({
                event: "safety-limit",
                page: page?.dataset?.moduleKey || page?.id || "",
                safety,
                limit: maxReflowSteps,
            });
            page?.classList.add("pagination-overflow");
        }
        return created;
    }

    function updatePageNumbers() {
        const pages = Array.from(document.querySelectorAll(PAGE_SELECTOR));
        pages.forEach((page, index) => {
            if (index === pages.length - 1) {
                page.dataset.paginationLastPage = "true";
            } else {
                delete page.dataset.paginationLastPage;
            }
            page.querySelectorAll(".page-num-placeholder").forEach((element) => {
                const label = `Page: ${index + 1} 页`;
                if (element.textContent !== label) element.textContent = label;
            });
        });
        return pages.length;
    }

    function setStatus(text, state = "") {
        if (!statusElement) return;
        if (statusElement.textContent !== text) statusElement.textContent = text;
        statusElement.classList.toggle("is-working", state === "working");
        statusElement.classList.toggle("is-error", state === "error");
    }

    async function settleMedia() {
        if (document.fonts?.ready) {
            try {
                await document.fonts.ready;
            } catch (_) {
                // Font readiness is best effort.
            }
        }
        const pending = Array.from(document.images)
            .filter((image) => image.src && !image.complete)
            .map(
                (image) =>
                    new Promise((resolve) => {
                        image.addEventListener("load", resolve, { once: true });
                        image.addEventListener("error", resolve, { once: true });
                    })
            );
        if (pending.length) await Promise.all(pending);
    }

    function activeDocumentEditable() {
        const active = document.activeElement;
        if (!active?.matches?.("#document-wrapper [contenteditable='true']")) {
            return null;
        }
        return active;
    }

    function paginationDebugSnapshot() {
        return {
            pages: document.querySelectorAll(PAGE_SELECTOR).length,
            continuationPages: document.querySelectorAll(AUTO_PAGE_SELECTOR)
                .length,
            sipocSteps: document.querySelectorAll(
                "#document-wrapper .sipoc-step:not(#sipoc-template-src)"
            ).length,
            sipocStepFragments: document.querySelectorAll(
                "#document-wrapper [data-pagination-sipoc-step-fragment='true']"
            ).length,
            fragmentRoots: document.querySelectorAll(
                "#document-wrapper [data-pagination-fragment-root='true']"
            ).length,
            fragments: document.querySelectorAll(
                "#document-wrapper [data-pagination-fragment-key]:not([data-pagination-fragment-root='true'])"
            ).length,
            sipocPages: Array.from(
                document.querySelectorAll(PAGE_SELECTOR)
            )
                .map((page, index) => {
                    const steps = Array.from(
                        page.querySelectorAll(".sipoc-step")
                    );
                    const cell = getContentCell(page);
                    return {
                        page: index + 1,
                        origin: page.dataset.paginationOrigin || "",
                        steps: steps.length,
                        inContent: steps.filter((step) =>
                            cell?.contains(step)
                        ).length,
                        outsideContent: steps.filter(
                            (step) => !cell?.contains(step)
                        ).length,
                        roots: steps.filter(
                            (step) =>
                                step.dataset.paginationSipocStepRoot ===
                                "true"
                        ).length,
                        continuations: steps.filter(
                            (step) =>
                                step.dataset.paginationSipocStepFragment ===
                                "true"
                        ).length,
                    };
                })
                .filter((item) => item.steps),
            continuationTrace: Array.from(
                window.__paginationV32ContinuationTrace || []
            ).slice(-20),
            sipocTrace: Array.from(
                window.__paginationV32SipocTrace || []
            ).slice(0, 40),
            sipocCounters: {
                ...(window.__paginationV32SipocCounters || {}),
            },
        };
    }

    function paginationLayoutSignature() {
        return Array.from(document.querySelectorAll(PAGE_SELECTOR))
            .map((page) => {
                const cell = getContentCell(page);
                const nodes = getFlowNodes(cell);
                const tableRows = Array.from(
                    cell?.querySelectorAll?.("table.editable-table") || []
                ).map((table) => table.tBodies?.[0]?.rows?.length || 0);
                const textLength = nodes.reduce(
                    (total, node) =>
                        total +
                        String(node.textContent || "")
                            .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
                            .replace(/\s+/g, "").length,
                    0
                );
                return [
                    page.dataset.paginationOrigin || "",
                    page.classList.contains("a4-page-landscape") ? "L" : "P",
                    nodes.length,
                    textLength,
                    tableRows.join(","),
                ].join(":");
            })
            .join("|");
    }

    // Evaluate page breaks at the same CSS resolution as printing. Zoomed
    // table borders snap to device pixels and otherwise change the split row.
    function beginPrintScaleMeasurement() {
        const wrapper = document.getElementById("document-wrapper");
        if (!wrapper || Math.abs(window.EditorGeometry.paperScale(wrapper) - 1) < .001) return null;
        const left = window.scrollX;
        const top = window.scrollY;
        wrapper.setAttribute("data-print-scale-measurement", "");
        return () => {
            if (!wrapper.hasAttribute("data-print-scale-measurement")) return;
            wrapper.removeAttribute("data-print-scale-measurement");
            // Keep the browser's scroll anchor on the displayed scale across
            // the synchronous measurement, including mid-document repagination.
            if (window.scrollX !== left || window.scrollY !== top) {
                window.scrollTo({left, top, behavior: "instant"});
            }
        };
    }

    function refreshCurrentPaginationState(reason) {
        const pages = Array.from(document.querySelectorAll(PAGE_SELECTOR));
        const restoreDisplay = beginPrintScaleMeasurement();
        try {
            pages.forEach((page) => {
                page.classList.toggle("pagination-overflow", pageOverflows(page));
            });
        } finally {
            restoreDisplay?.();
        }
        const pageCount = updatePageNumbers();
        const overflow = pages.filter((page) =>
            page.classList.contains("pagination-overflow")
        ).length;
        setPaginationLifecycleState(
            overflow ? "error" : "ready",
            reason,
            overflow
        );
        setStatus(
            overflow
                ? `${pageCount} 页 · ${overflow} 处超长`
                : `${pageCount} 页 · 版面一致`,
            overflow ? "error" : ""
        );
        document.dispatchEvent(
            new CustomEvent("pagination-v2:complete", {
                detail: {
                    pageCount,
                    overflow,
                    reason,
                    reused: true,
                },
            })
        );
        return { pages: pageCount, overflow, reused: true };
    }

    async function paginateDocument(reason = "manual") {
        // Print layers and print-only font/padding changes are not document
        // edits. Never rebuild the physical page tree while it is being painted.
        if (isPrintLayoutActive()) {
            if (document.documentElement.dataset.paginationState === "working") {
                printDeferredPaginationReason = reason;
            }
            return {
                pages: document.querySelectorAll(PAGE_SELECTOR).length,
                overflow: document.querySelectorAll(".pagination-overflow").length,
                deferred: true,
                printing: true,
            };
        }
        if (reflowing) return { pages: updatePageNumbers(), overflow: 0 };
        window.clearTimeout(reflowTimer);
        window.clearTimeout(structuralReflowTimer);
        reflowTimer = 0;
        structuralReflowTimer = 0;
        const immediateReasonForGrowth =
            ["manual", "print", "init", "live-overflow"].includes(reason) || !activeDocumentEditable();
        // A temporarily grown page must be measured at its real paper height.
        if (immediateReasonForGrowth) clearGrowingPages();
        const immediateReason =
            ["manual", "print", "init", "live-overflow"].includes(reason) ||
            reason.startsWith("insert-") ||
            (reason.startsWith("format-") &&
                formatCommandChangesLayout(reason.slice(7))) ||
            reason.startsWith("table-") ||
            reason.startsWith("matrix-") ||
            reason.startsWith("sipoc-") ||
            reason.startsWith("toc-");
        if (
            !immediateReason &&
            activeDocumentEditable()
        ) {
            const pages = updatePageNumbers();
            const overflow = document.querySelectorAll(".pagination-overflow").length;
            setStatus("编辑中 · 离开当前内容后分页");
            return { pages, overflow, deferred: true };
        }
        const initialOrRestoreReason =
            /^init(?:-ready)?(?:-stabilize)?$/.test(reason) ||
            /^restore(?:-stabilize)?$/.test(reason);
        const requiresCanonicalRebuild =
            initialOrRestoreReason ||
            reason === "manual" ||
            reason.startsWith("toc-");
        const columnResizeReason = /column-resize/.test(reason);
        const detachedCanonicalRebuild =
            columnResizeReason || initialOrRestoreReason || hasAdjacentContinuousBodyPages(document);
        const mediaValidationPass = reason === "image";
        if (!mediaValidationPass) mediaStabilizationPass = 0;
        if (
            !requiresCanonicalRebuild &&
            !reasonChangesLayout(reason) &&
            lastPaginatedLayoutRevision >= 0 &&
            layoutRevision === lastPaginatedLayoutRevision
        ) {
            return refreshCurrentPaginationState(reason);
        }
        const formattingSelectionToken = insertFormattingSelectionMarkers();
        const liveCaret = activeDocumentEditable() ? insertLiveCaretMarker() : null;
        window.clearTimeout(liveOverflowTimer);
        liveOverflowTimer = 0;
        reflowing = true;
        structuralMutationGuardUntil = Math.max(
            structuralMutationGuardUntil,
            Date.now() + 1000
        );
        lastReason = reason;
        setPaginationLifecycleState("working", reason);
        setStatus("正在整理分页", "working");

        let paginationResult = null;
        const restoreDisplay = beginPrintScaleMeasurement();
        try {
            const debug = {
                reason,
                beforeNormalize: paginationDebugSnapshot(),
                passes: [],
            };
            if (detachedCanonicalRebuild) {
                const wrapper = document.getElementById("document-wrapper");
                if (wrapper) {
                    wrapper.innerHTML = canonicalizeSerializedHtml(
                        wrapper.innerHTML,
                        { preserveLogicalTableIds: true }
                    );
                    wrapParagraphNumbering();
                }
            } else {
                restoreCrossOriginFlow();
            }
            const roots = rootPages();
            if (!detachedCanonicalRebuild) {
                // Rebuild business rows before another split. Keeping physical
                // row fragments while restoring original rowspans makes their
                // row counts disagree and can grow a merged group each pass.
                roots.forEach((root) => normalizeOrigin(root));
            }
            repairCanonicalTableColumns(document);
            canonicalizeLogicalTableColumnModels();
            applyLogicalTableWidthOverrides();
            pruneEmptyContinuationPages();
            annotatePages();
            window.recalcParaNumbers?.();
            window.recalcSipocNumbers?.();

            let previousSignature = paginationLayoutSignature();
            let pageCount = 0;
            const maxConvergencePasses = 4;
            for (
                let pass = 1;
                pass <= maxConvergencePasses;
                pass += 1
            ) {
                const passDebug = { pass };
                applyLogicalTableWidthOverrides();
                pruneEmptyContinuationPages();
                annotatePages();
                window.recalcParaNumbers?.();
                window.recalcSipocNumbers?.();
                passDebug.afterNormalize = paginationDebugSnapshot();
                roots.forEach((page) =>
                    page.classList.remove("pagination-overflow")
                );
                roots.forEach(splitOverflowingRoot);
                pruneEmptyGeneratedTextFragments();
                pruneEmptyGeneratedTableFragments(document);
                pruneEmptyContinuationPages();
                roots.forEach(compactSafeTableRows);
                roots.forEach(compactSafeNestedFlowPrefixes);
                roots.forEach(compactSafeWholeNodes);
                pruneEmptyContinuationPages();
                passDebug.afterCompact = paginationDebugSnapshot();

                // Compaction can change row heights after moving fragments
                // back. Split once more before comparing the finished layout.
                roots.forEach(splitOverflowingRoot);
                pruneEmptyGeneratedTextFragments();
                pruneEmptyGeneratedTableFragments(document);
                pruneEmptyContinuationPages();

                // The final split can push a borderline table row onto the
                // next page after widths and row heights settle. Re-run the
                // guarded table compactor so that row is pulled back when it
                // actually fits in the printable area.
                roots.forEach(compactSafeTableRows);
                roots.forEach(compactSafeNestedFlowPrefixes);
                pruneEmptyContinuationPages();

                // Legacy tables with complex rowspans can become taller than
                // their one-row probe after continuation cells are rebuilt.
                // Never leave those pages overflowing after final compaction.
                roots.forEach(splitOverflowingRoot);
                pruneEmptyGeneratedTextFragments();
                pruneEmptyGeneratedTableFragments(document);
                pruneEmptyContinuationPages();
                compactAcrossAdjacentOrigins();
                roots.forEach(compactSafeTableRows);
                compactSafeTablesAcrossAdjacentPages();
                roots.forEach(compactSafeNestedFlowPrefixes);
                roots.forEach(compactSafeWholeNodes);
                pruneEmptyGeneratedTableFragments(document);
                pruneEmptyContinuationPages();
                roots.forEach((root) =>
                    compactSafeTableRows(root, { existingOnly: true })
                );
                roots.forEach(compactSafeNestedFlowPrefixes);
                roots.forEach(compactSafeWholeNodes);
                pruneEmptyContinuationPages();
                // The last split can create fresh table fragments after the
                // pre-normalization width pass. Reapply the logical widths so
                // every fragment enters the convergence signature identically.
                applyLogicalTableWidthOverrides();
                normalizeLogicalTableFragmentRoles();
                compactSafeTablesAcrossAdjacentPages({ existingOnly: true });
                syncEmptySipocRootVisibility();
                document.querySelectorAll(PAGE_SELECTOR).forEach((page) => {
                    page.classList.toggle(
                        "pagination-overflow",
                        pageOverflows(page)
                    );
                });
                window.recalcParaNumbers?.();
                window.recalcSipocNumbers?.();
                pageCount = updatePageNumbers();
                const signature = paginationLayoutSignature();
                passDebug.afterFinalSplit = paginationDebugSnapshot();
                passDebug.pageCount = pageCount;
                passDebug.stable = signature === previousSignature;
                debug.passes.push(passDebug);
                if (passDebug.stable) break;
                previousSignature = signature;
            }
            window.__paginationV32Debug =
                window.__paginationV32Debug || [];
            window.__paginationV32Debug.push(debug);
            // Join view cells only after split/compaction has converged. Running
            // this inside that loop feeds physical shared-row spans back into
            // its logical-row calculations and can manufacture extra rows.
            rejoinSamePageTableFragments();
            rejoinSamePageRowspans();
            document.querySelectorAll(PAGE_SELECTOR).forEach(page => {
                page.classList.toggle("pagination-overflow", pageOverflows(page));
            });
            const overflow = document.querySelectorAll(".pagination-overflow").length;
            restoreDisplay?.();
            lastPaginatedLayoutRevision = layoutRevision;
            document.documentElement.dataset.paginationLayoutRevision =
                String(layoutRevision);
            document.documentElement.dataset.paginationCommittedRevision =
                String(lastPaginatedLayoutRevision);
            delete document.documentElement.dataset.paginationDirtyReason;
            if (detachedCanonicalRebuild) {
                setPaginationLifecycleState(
                    "working",
                    `${reason}-media`,
                    overflow
                );
                setStatus("正在等待图片与版面稳定", "working");
            } else if (mediaValidationPass) {
                setPaginationLifecycleState(
                    "working",
                    "image-settle",
                    overflow
                );
                setStatus("正在确认图片与版面稳定", "working");
            } else {
                setPaginationLifecycleState(
                    overflow ? "error" : "ready",
                    reason,
                    overflow
                );
                if (
                    typeof window.updateTOC === "function" &&
                    reason === "manual"
                ) {
                    window.updateTOC();
                }
                setStatus(
                    overflow
                        ? `${pageCount} 页 · ${overflow} 处超长`
                        : `${pageCount} 页 · 版面一致`,
                    overflow ? "error" : ""
                );
                document.dispatchEvent(
                    new CustomEvent("pagination-v2:complete", {
                        detail: { pageCount, overflow, reason },
                    })
                );
            }
            if (activeTableCell?.isConnected) {
                activeTableWrapper = activeTableCell.closest(
                    ".editable-table-wrapper"
                );
                if (activeTableWrapper) {
                    ensureLogicalTableId(activeTableWrapper);
                    syncTableContext();
                }
            }
            paginationResult = { pages: pageCount, overflow };
        } catch (error) {
            setPaginationLifecycleState("error", reason, 1);
            document.documentElement.dataset.paginationError =
                error instanceof Error ? error.message : String(error);
            throw error;
        } finally {
            restoreDisplay?.();
            restoreFormattingSelectionFromMarkers(formattingSelectionToken);
            restoreLiveCaretMarker(liveCaret);
            structuralMutationGuardUntil = Math.max(
                structuralMutationGuardUntil,
                Date.now() + 5000
            );
            paginationMutationObserver?.takeRecords();
            reflowing = false;
        }
        if (
            ["init", "init-ready", "restore"].includes(reason)
        ) {
            await settleMedia();
            return paginateDocument(`${reason}-stabilize`);
        }
        if (detachedCanonicalRebuild) {
            await settleMedia();
            return paginateDocument("image");
        }
        if (mediaValidationPass) {
            await settleMedia();
            await new Promise((resolve) =>
                window.requestAnimationFrame(() =>
                    window.requestAnimationFrame(resolve)
                )
            );
            // Ctrl+P can begin while an earlier image-settle promise is still
            // pending. Its final page-number/state commit must also wait.
            if (isPrintLayoutActive()) {
                printDeferredPaginationReason = reason;
                return {
                    pages: document.querySelectorAll(PAGE_SELECTOR).length,
                    overflow: document.querySelectorAll(".pagination-overflow").length,
                    deferred: true,
                    printing: true,
                };
            }
            if (layoutRevision !== lastPaginatedLayoutRevision) {
                mediaStabilizationPass += 1;
                if (mediaStabilizationPass > 4) {
                    setPaginationLifecycleState("error", "image-unstable", 1);
                    throw new Error(
                        "media layout did not stabilize after 4 pagination passes"
                    );
                }
                return paginateDocument("image");
            }
            mediaStabilizationPass = 0;
            const pageCount = updatePageNumbers();
            const overflow = document.querySelectorAll(
                ".pagination-overflow"
            ).length;
            setPaginationLifecycleState(
                overflow ? "error" : "ready",
                "image",
                overflow
            );
            setStatus(
                overflow
                    ? `${pageCount} 页 · ${overflow} 处超长`
                    : `${pageCount} 页 · 版面一致`,
                overflow ? "error" : ""
            );
            document.dispatchEvent(
                new CustomEvent("pagination-v2:complete", {
                    detail: { pageCount, overflow, reason: "image" },
                })
            );
            return { pages: pageCount, overflow };
        }
        return paginationResult || {
            pages: updatePageNumbers(),
            overflow: document.querySelectorAll(".pagination-overflow").length,
        };
    }

    // 20261201: uses the engine's own pageOverflows() (printable bottom =
    // paper bottom minus bottom padding). An earlier helper of the same name
    // shadowed it and let content run into the bottom margin.
    function documentHasPageOverflow() {
        return Array.from(document.querySelectorAll(PAGE_SELECTOR)).some(pageOverflows);
    }

    function activeEditablePageOverflows() {
        const active = activeDocumentEditable();
        return pageOverflows(active?.closest?.(PAGE_SELECTOR));
    }

    // At most 6 forced overflow passes in 10s: an unsplittable block that
    // stays overflowing must not turn into a pagination loop.
    function allowForcedOverflowRun() {
        const now = Date.now();
        forcedOverflowRuns = forcedOverflowRuns.filter((time) => now - time < 10000);
        if (forcedOverflowRuns.length >= 6) return false;
        forcedOverflowRuns.push(now);
        return true;
    }

    // Only passes that leave a page overflowing count against the cap.
    function runForcedOverflowPagination() {
        return Promise.resolve(paginateDocument("live-overflow"))
            .then(() => {
                if (!documentHasPageOverflow()) forcedOverflowRuns.pop();
            })
            .catch(() => {});
    }

    function forcedOverflowCooldown() {
        const now = Date.now();
        forcedOverflowRuns = forcedOverflowRuns.filter((time) => now - time < 10000);
        return forcedOverflowRuns.length >= 6 ? 10000 - (now - forcedOverflowRuns[0]) : 0;
    }

    function scheduleGuardRetry() {
        if (guardRetryTimer) return;
        const wait = Math.max(
            Math.max(0, structuralMutationGuardUntil - Date.now()),
            forcedOverflowCooldown()
        ) + 60;
        guardRetryTimer = window.setTimeout(() => {
            guardRetryTimer = 0;
            if (reflowing || isPrintLayoutActive()) return scheduleGuardRetry();
            if (Date.now() < structuralMutationGuardUntil) return scheduleGuardRetry();
            if (!documentHasPageOverflow()) return;
            if (activeDocumentEditable()) {
                scheduleLiveOverflowPagination();
                return;
            }
            if (allowForcedOverflowRun()) runForcedOverflowPagination();
            else scheduleGuardRetry();
        }, wait);
    }

    function scheduleLiveOverflowPagination(delay = 650) {
        window.clearTimeout(liveOverflowTimer);
        liveOverflowTimer = window.setTimeout(() => {
            liveOverflowTimer = 0;
            if (imeComposing || reflowing || isPrintLayoutActive()) {
                scheduleLiveOverflowPagination(delay);
                return;
            }
            if (!activeEditablePageOverflows()) return;
            if (isLongDocument()) {
                // Long document: a full pass takes seconds. Let the page grow
                // and paginate once the user leaves the text (blur).
                growActivePage();
                return;
            }
            paginateDocument("live-overflow");
        }, delay);
    }

    function growActivePage() {
        const page = activeDocumentEditable()?.closest?.(PAGE_SELECTOR);
        if (!page || page.classList.contains(GROWING_PAGE_CLASS)) return;
        page.classList.add(GROWING_PAGE_CLASS);
        setStatus("长文档 · 离开正文后统一分页");
    }

    const LIVE_CARET_ATTRIBUTE = "data-editor-live-caret";

    // Collapsed carets are not kept by the formatting markers. A hidden marker
    // keeps the typing position while overflowing content moves to a new page.
    function insertLiveCaretMarker() {
        const selection = window.getSelection();
        if (!selection?.rangeCount) return null;
        const range = selection.getRangeAt(0);
        if (!range.collapsed || !editableRootForNode(range.startContainer)) return null;
        const marker = document.createElement("span");
        marker.setAttribute(LIVE_CARET_ATTRIBUTE, "1");
        marker.setAttribute("contenteditable", "false");
        marker.style.cssText = "display:inline;width:0;height:0;overflow:hidden;";
        range.insertNode(marker);
        return { marker, scrollY: window.scrollY, top: marker.getBoundingClientRect().top };
    }

    function restoreLiveCaretMarker(saved) {
        const markers = Array.from(document.querySelectorAll(`[${LIVE_CARET_ATTRIBUTE}]`));
        if (!saved) {
            markers.forEach((marker) => marker.remove());
            return;
        }
        const marker = saved.marker?.isConnected ? saved.marker : markers[0];
        if (!marker) return;
        const editable = editableRootForNode(marker);
        const parent = marker.parentNode;
        const range = document.createRange();
        range.setStartBefore(marker);
        range.collapse(true);
        const rect = marker.getBoundingClientRect();
        markers.forEach((element) => element.remove());
        parent?.normalize?.();
        if (!editable) return;
        if (document.activeElement !== editable) editable.focus({ preventScroll: true });
        const selection = window.getSelection();
        // Re-resolve the collapsed position after normalize() merged text nodes.
        let restored = range;
        if (!range.startContainer?.isConnected) {
            restored = document.createRange();
            restored.selectNodeContents(editable);
            restored.collapse(false);
        }
        selection?.removeAllRanges();
        selection?.addRange(restored);
        savedEditableRange = null;
        // Keep the typing line at the same screen position: scroll by exactly
        // the distance the caret travelled (e.g. onto the next page).
        const travelled = rect.top - saved.top;
        if (Math.abs(travelled) > 1 && (rect.top || rect.bottom)) {
            window.scrollBy(0, travelled);
        }
    }

    function schedulePagination(reason = "input", delay = 240) {
        if (isPrintLayoutActive()) return;
        lastReason = reason;
        if (reasonChangesLayout(reason)) markLayoutDirty(reason);
        const structuralReason =
            reason.startsWith("table-") ||
            reason.startsWith("matrix-") ||
            reason.startsWith("sipoc-") ||
            reason === "column-resize";
        if (
            (document.body.classList.contains("v32-column-resizing") ||
                document.body.classList.contains("v34-image-resizing") ||
                document.body.classList.contains("v34-flowchart-transforming")) &&
            ["mutation", "resize", "recalculate"].includes(reason)
        ) {
            return;
        }
        if (
            !structuralReason &&
            Date.now() < structuralMutationGuardUntil &&
            ["mutation", "resize", "recalculate", "image"].includes(reason)
        ) {
            // Explicit legacy recalculatePages() calls (SIPOC add row/step,
            // module insert) must not be swallowed while content is clipped.
            if (reason === "recalculate" && documentHasPageOverflow() && allowForcedOverflowRun()) {
                window.clearTimeout(reflowTimer);
                reflowTimer = window.setTimeout(() => {
                    runForcedOverflowPagination();
                }, isLongDocument() ? Math.max(delay, 1200) : delay);
                return;
            }
            scheduleGuardRetry();
            return;
        }
        if (structuralReason) {
            // Long document: coalesce bursts (e.g. several "add row" clicks)
            // into one pass after the user pauses.
            if (isLongDocument()) delay = Math.max(delay, 1200);
            structuralMutationGuardUntil = Date.now() + 500;
            window.clearTimeout(reflowTimer);
            window.clearTimeout(structuralReflowTimer);
            structuralReflowTimer = window.setTimeout(() => {
                window.clearTimeout(reflowTimer);
                paginateDocument(reason);
            }, delay);
            return;
        }
        window.clearTimeout(reflowTimer);
        if (reason === "input") {
            setStatus("编辑中 · 离开段落后分页");
            if (isLongDocument()) {
                const page = activeDocumentEditable()?.closest?.(PAGE_SELECTOR);
                if (page && !page.classList.contains(GROWING_PAGE_CLASS) && page.scrollHeight > page.clientHeight + 1) growActivePage();
                return;
            }
            scheduleLiveOverflowPagination();
            return;
        }
        reflowTimer = window.setTimeout(() => {
            paginateDocument(reason);
        }, delay);
    }

    function paragraphBlocks(root = document) {
        return Array.from(root.querySelectorAll(PARAGRAPH_SELECTOR)).filter(
            (block) => block.closest(PAGE_SELECTOR)
        );
    }

    function ensureParagraphSelectionId(block) {
        if (!block) return "";
        const existing = block.getAttribute(PARAGRAPH_SELECTION_ATTRIBUTE);
        if (existing) return existing;
        const logicalId = block.dataset.paginationLogicalBlockId || "";
        let id = "";
        if (logicalId) {
            const sibling = paragraphBlocks().find(
                (candidate) =>
                    candidate.dataset.paginationLogicalBlockId === logicalId &&
                    candidate.hasAttribute(PARAGRAPH_SELECTION_ATTRIBUTE)
            );
            id = sibling?.getAttribute(PARAGRAPH_SELECTION_ATTRIBUTE) || "";
        }
        if (!id) {
            paragraphSelectionSequence += 1;
            id = `paragraph-${paragraphSelectionSequence}`;
        }
        paragraphBlocks().forEach((candidate) => {
            if (
                candidate === block ||
                (logicalId &&
                    candidate.dataset.paginationLogicalBlockId === logicalId)
            ) {
                candidate.setAttribute(PARAGRAPH_SELECTION_ATTRIBUTE, id);
            }
        });
        return id;
    }

    function selectedParagraphBlocks() {
        if (!paragraphSelectionIds.size) return [];
        return paragraphBlocks().filter((block) =>
            paragraphSelectionIds.has(
                block.getAttribute(PARAGRAPH_SELECTION_ATTRIBUTE) || ""
            )
        );
    }

    function logicalParagraphParts(block) {
        if (!block?.matches(".para-block, .rich-block")) return [block];
        const key = block.dataset.paginationFragmentKey;
        const id = block.dataset.paginationLogicalBlockId;
        if (!key && !id) return [block];
        return paragraphBlocks().filter(part => key
            ? part.dataset.paginationFragmentKey === key
            : part.dataset.paginationLogicalBlockId === id);
    }

    function splitParagraphAtInsertion(block, position, inserted) {
        if (!block?.matches(".para-block, .rich-block") || !["before", "after"].includes(position)) return;
        for (const key of ["paginationFlowOwnerKey", "paginationSipocOwnerKey", "paginationCrossOrigin"]) {
            if (block.dataset[key]) inserted.dataset[key] = block.dataset[key];
        }
        const parts = logicalParagraphParts(block);
        const boundary = parts.indexOf(block) + (position === "after" ? 1 : 0);
        if (boundary <= 0 || boundary >= parts.length) return;
        // An authored block now separates the two runs. Canonical save and
        // reflow must no longer collect the suffix into the preceding run.
        const suffix = parts.slice(boundary);
        const id = fragmentKey("logical-block");
        const key = fragmentKey("paragraph");
        suffix.forEach(part => {
            part.dataset.paginationLogicalBlockId = id;
            part.dataset.paginationFragmentKey = key;
            part.removeAttribute(PARAGRAPH_SELECTION_ATTRIBUTE);
        });
        const root = suffix[0];
        root.dataset.paginationFragmentRoot = "true";
        delete root.dataset.paginationContinuationFragment;
        const number = root.querySelector(":scope > .para-num");
        number?.classList.remove("hidden");
        number?.removeAttribute("aria-hidden");
    }

    function selectedParagraphEditables() {
        return selectedParagraphBlocks()
            .map((block) => blockTextEditable(block))
            .filter(Boolean);
    }

    function syncParagraphSelectionDecorations() {
        paragraphBlocks().forEach((block) => {
            const id = block.getAttribute(PARAGRAPH_SELECTION_ATTRIBUTE) || "";
            const selected = id && paragraphSelectionIds.has(id);
            block.classList.toggle("paragraph-selected", Boolean(selected));
            block.classList.toggle(
                "paragraph-selection-anchor",
                Boolean(selected && id === paragraphSelectionAnchorId)
            );
        });
        document.body.classList.toggle(
            "pagination-paragraph-multi",
            paragraphSelectionIds.size > 1
        );
        if (paragraphSelectionIds.size) {
            document.body.dataset.paginationParagraphSelection = String(
                paragraphSelectionIds.size
            );
        } else {
            document.body.removeAttribute("data-pagination-paragraph-selection");
        }
    }

    function setParagraphSelection(ids, anchorId = paragraphSelectionAnchorId) {
        paragraphSelectionIds = new Set(Array.from(ids || []).filter(Boolean));
        paragraphSelectionAnchorId = paragraphSelectionIds.has(anchorId)
            ? anchorId
            : Array.from(paragraphSelectionIds).at(-1) || "";
        syncParagraphSelectionDecorations();
        syncFormattingControls();
        if (paragraphSelectionIds.size) stabilizeParagraphSelectionTools();
    }

    function refreshParagraphSelectionTools() {
        if (!paragraphSelectionIds.size) return;
        const blocks = selectedParagraphBlocks();
        const active = blocks.at(-1);
        if (!active) return;
        if (
            activeContextBlock !== active ||
            contextDock?.hidden ||
            contextDock?.dataset.mode !== "paragraph"
        ) {
            activateParagraphContext(active);
        }
        document.body.classList.add("pagination-format-toolbar-open");
        positionSelectionToolbar(paragraphSelectionBounds());
    }

    function stabilizeParagraphSelectionTools() {
        [0, 40, 120, 280].forEach((delay) => {
            window.setTimeout(refreshParagraphSelectionTools, delay);
        });
    }

    function clearParagraphSelection({ removeIds = true } = {}) {
        paragraphSelectionIds.clear();
        paragraphSelectionAnchorId = "";
        pointerParagraphSelection = null;
        document.body.classList.remove(
            "pagination-paragraph-selecting",
            "pagination-paragraph-multi"
        );
        paragraphBlocks().forEach((block) => {
            block.classList.remove(...PARAGRAPH_SELECTION_DECORATION_CLASSES);
            if (removeIds) block.removeAttribute(PARAGRAPH_SELECTION_ATTRIBUTE);
        });
        document.body.removeAttribute("data-pagination-paragraph-selection");
        syncFormattingControls();
    }

    function orderedParagraphSelectionIds() {
        const ids = [];
        paragraphBlocks().forEach((block) => {
            const id = ensureParagraphSelectionId(block);
            if (id && !ids.includes(id)) ids.push(id);
        });
        return ids;
    }

    function paragraphRangeIds(startId, endId) {
        const ordered = orderedParagraphSelectionIds();
        const start = ordered.indexOf(startId);
        const end = ordered.indexOf(endId);
        if (start < 0 || end < 0) return endId ? [endId] : [];
        const from = Math.min(start, end);
        const to = Math.max(start, end);
        return ordered.slice(from, to + 1);
    }

    function paragraphBlockAtClientY(clientY) {
        let nearest = null;
        let nearestDistance = Number.POSITIVE_INFINITY;
        paragraphBlocks().forEach((block) => {
            const rect = block.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            if (clientY >= rect.top && clientY <= rect.bottom) {
                nearest = block;
                nearestDistance = 0;
                return;
            }
            const distance = Math.min(
                Math.abs(clientY - rect.top),
                Math.abs(clientY - rect.bottom)
            );
            if (distance < nearestDistance) {
                nearest = block;
                nearestDistance = distance;
            }
        });
        return nearest;
    }

    function isParagraphSelectionHandle(event, block) {
        if (!block) return false;
        const number = event.target.closest?.(".para-num");
        if (number && number.parentElement === block) return true;
        const rect = block.getBoundingClientRect();
        return event.clientX >= rect.left - 18 && event.clientX <= rect.left - 2;
    }

    function paragraphSelectionBounds() {
        const blocks = selectedParagraphBlocks();
        if (!blocks.length) return null;
        const rects = blocks
            .map((block) => block.getBoundingClientRect())
            .filter((rect) => rect.width && rect.height);
        if (!rects.length) return null;
        return {
            left: Math.min(...rects.map((rect) => rect.left)),
            top: Math.min(...rects.map((rect) => rect.top)),
            right: Math.max(...rects.map((rect) => rect.right)),
            bottom: Math.max(...rects.map((rect) => rect.bottom)),
        };
    }

    function installParagraphSelection() {
        if (
            document.body.dataset.paginationParagraphSelectionSystem === VERSION
        ) {
            return;
        }
        document.body.dataset.paginationParagraphSelectionSystem = VERSION;

        document.addEventListener(
            "mousedown",
            (event) => {
                if (event.button !== 0) return;
                if (event.target.closest?.(EDITOR_CONTROL_SELECTOR)) return;
                const block = event.target.closest?.(PARAGRAPH_SELECTOR);
                if (!block || !isParagraphSelectionHandle(event, block)) {
                    savedEditableRange = null;
                    if (paragraphSelectionIds.size) clearParagraphSelection();
                    return;
                }

                const targetId = ensureParagraphSelectionId(block);
                const additive = event.metaKey || event.ctrlKey;
                const rangeAnchor =
                    event.shiftKey && paragraphSelectionAnchorId
                        ? paragraphSelectionAnchorId
                        : targetId;
                const base = additive
                    ? new Set(paragraphSelectionIds)
                    : new Set();
                let next = new Set(base);
                if (event.shiftKey && paragraphSelectionAnchorId) {
                    next = new Set(
                        paragraphRangeIds(paragraphSelectionAnchorId, targetId)
                    );
                } else if (additive && next.has(targetId)) {
                    next.delete(targetId);
                } else {
                    next.add(targetId);
                }
                setParagraphSelection(next, targetId);
                pointerParagraphSelection = {
                    anchorId: rangeAnchor,
                    base,
                    additive,
                    lastId: targetId,
                };
                suppressParagraphClickUntil = Date.now() + 400;
                window.clearTableSelection?.();
                removeCellSelectionDecorations();
                savedEditableRange = null;
                window.getSelection()?.removeAllRanges();
                activateParagraphContext(block);
                document.body.classList.add("pagination-paragraph-selecting");
                positionSelectionToolbar(paragraphSelectionBounds());
                event.preventDefault();
                event.stopPropagation();
            },
            true
        );

        document.addEventListener(
            "mousemove",
            (event) => {
                if (!pointerParagraphSelection) return;
                const block = paragraphBlockAtClientY(event.clientY);
                if (!block) return;
                const targetId = ensureParagraphSelectionId(block);
                if (!targetId || targetId === pointerParagraphSelection.lastId) {
                    return;
                }
                pointerParagraphSelection.lastId = targetId;
                const range = paragraphRangeIds(
                    pointerParagraphSelection.anchorId,
                    targetId
                );
                const next = pointerParagraphSelection.additive
                    ? new Set([...pointerParagraphSelection.base, ...range])
                    : new Set(range);
                setParagraphSelection(next, targetId);
                activateParagraphContext(block);
                positionSelectionToolbar(paragraphSelectionBounds());
                event.preventDefault();
            },
            true
        );

        document.addEventListener(
            "mouseup",
            (event) => {
                if (!pointerParagraphSelection) return;
                pointerParagraphSelection = null;
                suppressParagraphClickUntil = Date.now() + 250;
                document.body.classList.remove("pagination-paragraph-selecting");
                stabilizeParagraphSelectionTools();
                event.preventDefault();
                event.stopPropagation();
            },
            true
        );

        document.addEventListener(
            "click",
            (event) => {
                if (Date.now() > suppressParagraphClickUntil) return;
                const block = event.target.closest?.(PARAGRAPH_SELECTOR);
                if (!block || !isParagraphSelectionHandle(event, block)) return;
                event.preventDefault();
                event.stopImmediatePropagation();
            },
            true
        );

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && paragraphSelectionIds.size) {
                clearParagraphSelection();
                hideSelectionToolbar();
            }
        });
        document.addEventListener("editor-document-restoring", () => {
            clearParagraphSelection({ removeIds: false });
        });
        const wrapper = document.getElementById("document-wrapper");
        if (wrapper) {
            new MutationObserver(() => {
                if (!paragraphSelectionIds.size) return;
                window.requestAnimationFrame(() => {
                    syncParagraphSelectionDecorations();
                    refreshParagraphSelectionTools();
                });
            }).observe(wrapper, { childList: true, subtree: true });
        }
        window.clearParagraphSelection = clearParagraphSelection;
        window.getSelectedParagraphBlocks = selectedParagraphBlocks;
    }

    function hideSelectionToolbar() {
        const toolbar = document.getElementById("rt-toolbar");
        if (toolbar) {
            toolbar.classList.add("opacity-0", "pointer-events-none");
            [
                "display",
                "opacity",
                "visibility",
                "pointer-events",
                "z-index",
            ].forEach((property) => toolbar.style.removeProperty(property));
        }
        document.body.classList.remove("pagination-format-toolbar-open");
    }

    function openCommentPanelRect() {
        const panel = document.getElementById("comment-panel");
        if (!panel?.classList.contains("open")) return null;
        const rect = panel.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? rect : null;
    }

    function selectionToolbarBounds() {
        const selectedCells = Array.from(
            document.querySelectorAll("#document-wrapper .cell-selected")
        );
        if (selectedCells.length > 1) {
            const rects = selectedCells.map((cell) => cell.getBoundingClientRect());
            return {
                left: Math.min(...rects.map((rect) => rect.left)),
                top: Math.min(...rects.map((rect) => rect.top)),
                right: Math.max(...rects.map((rect) => rect.right)),
                bottom: Math.max(...rects.map((rect) => rect.bottom)),
            };
        }
        const paragraphBounds = paragraphSelectionBounds();
        if (paragraphBounds) return paragraphBounds;
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
        const range = captureEditableRange();
        if (!range) return null;
        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) return null;
        return rect;
    }

    function positionSelectionToolbar(bounds = selectionToolbarBounds()) {
        if (window.isCommentEditing?.()) { hideSelectionToolbar(); return; }
        const toolbar = document.getElementById("rt-toolbar");
        if (!toolbar || !bounds) {
            hideSelectionToolbar();
            return;
        }
        const selection = window.getSelection();
        const hasNativeTextSelection = Boolean(
            selection &&
                !selection.isCollapsed &&
                selection.rangeCount &&
                captureEditableRange()
        );
        if (
            hasNativeTextSelection ||
            paragraphSelectionIds.size > 0 ||
            document.querySelectorAll("#document-wrapper .cell-selected").length > 1
        ) {
            document.body.classList.add("pagination-format-toolbar-open");
        }
        const viewportPadding = 12;
        const commentPanelRect = openCommentPanelRect();
        const viewportRight = commentPanelRect
            ? Math.max(viewportPadding * 2 + 160, commentPanelRect.left)
            : innerWidth;
        if (commentPanelRect) {
            toolbar.style.setProperty(
                "max-width",
                window.EditorGeometry.viewportPixels(Math.max(160, viewportRight - viewportPadding * 2)),
                "important"
            );
        } else {
            toolbar.style.removeProperty("max-width");
        }
        toolbar.classList.remove("opacity-0", "pointer-events-none");
        toolbar.style.setProperty("display", "flex", "important");
        toolbar.style.setProperty("opacity", "1", "important");
        toolbar.style.setProperty("visibility", "visible", "important");
        toolbar.style.setProperty("pointer-events", "auto", "important");
        toolbar.style.setProperty("z-index", "2147483000", "important");
        toolbar.style.left = "50%";
        toolbar.style.top = "0";
        const toolbarRect = toolbar.getBoundingClientRect();
        const ribbonBottom = Math.max(
            0,
            document
                .querySelector(".office-ribbon")
                ?.getBoundingClientRect?.().bottom || 0
        );
        const safeTop = Math.max(viewportPadding, ribbonBottom + 8);
        const safeBottom = Math.max(safeTop, innerHeight - viewportPadding);
        const center = (bounds.left + bounds.right) / 2;
        const halfWidth =
            Math.min(
                toolbarRect.width,
                viewportRight - viewportPadding * 2
            ) / 2;
        const left = Math.max(
            viewportPadding + halfWidth,
            Math.min(viewportRight - viewportPadding - halfWidth, center)
        );
        const spaceAbove = Math.max(0, bounds.top - safeTop);
        const spaceBelow = Math.max(0, safeBottom - bounds.bottom);
        const placeAbove = spaceAbove >= toolbarRect.height + 8;
        toolbar.dataset.placement = placeAbove ? "top" : "bottom";
        toolbar.style.left = window.EditorGeometry.viewportPixels(left);
        if (placeAbove) {
            toolbar.style.top = window.EditorGeometry.viewportPixels(Math.min(
                safeBottom,
                Math.max(safeTop + toolbarRect.height, bounds.top - 8)
            ));
        } else if (spaceBelow >= toolbarRect.height + 8) {
            toolbar.style.top = window.EditorGeometry.viewportPixels(Math.min(
                safeBottom - toolbarRect.height,
                Math.max(safeTop, bounds.bottom + 8)
            ));
        } else {
            toolbar.style.top = window.EditorGeometry.viewportPixels(safeTop);
        }
        syncFormattingControls();
    }

    function syncSelectionToolbarPosition() {
        window.requestAnimationFrame(() => {
            const bounds = selectionToolbarBounds();
            if (bounds) positionSelectionToolbar(bounds);
            else if (
                document.querySelectorAll("#document-wrapper .cell-selected").length < 2 &&
                !paragraphSelectionIds.size
            ) {
                hideSelectionToolbar();
            }
        });
    }

    function clearResizeMarkers(keep = null) {
        document.querySelectorAll(".resize-hover").forEach((cell) => {
            if (cell === keep) return;
            cell.classList.remove("resize-hover");
            cell.style.cursor = "";
        });
    }

    function removeCellSelectionDecorations(root = document) {
        root
            .querySelectorAll(
                CELL_SELECTION_DECORATION_CLASSES.map(
                    (className) => `.${className}`
                ).join(", ")
            )
            .forEach((cell) => {
                cell.classList.remove(...CELL_SELECTION_DECORATION_CLASSES);
            });
    }

    function installTableSelectionCleanup() {
        const originalClear = window.clearTableSelection;
        if (
            typeof originalClear !== "function" ||
            originalClear.paginationV2Wrapped
        ) {
            return;
        }
        const wrappedClear = function (...args) {
            const result = originalClear.apply(this, args);
            removeCellSelectionDecorations();
            document.body.classList.remove(
                "pagination-table-multi",
                "pagination-table-selecting"
            );
            document.body.removeAttribute("data-pagination-table-selection");
            return result;
        };
        wrappedClear.paginationV2Wrapped = true;
        window.clearTableSelection = wrappedClear;
    }

    function decorateLogicalSelection(selected, grid, bounds, activeCell) {
        selected.forEach((cell) => {
            const cellBounds = tableCellBounds(grid, cell);
            if (!cellBounds) return;
            cell.classList.add("cell-selected");
            cell.classList.toggle(
                "cell-selection-top",
                cellBounds.top === bounds.top
            );
            cell.classList.toggle(
                "cell-selection-right",
                cellBounds.right === bounds.right
            );
            cell.classList.toggle(
                "cell-selection-bottom",
                cellBounds.bottom === bounds.bottom
            );
            cell.classList.toggle(
                "cell-selection-left",
                cellBounds.left === bounds.left
            );
            cell.classList.toggle("cell-selection-active", cell === activeCell);
        });
    }

    function activeTableUid() {
        const table = editableTableForWrapper(activeTableWrapper);
        if (activeTableWrapper) ensureLogicalTableId(activeTableWrapper);
        return table?.getAttribute("data-uid") ||
            activeTableWrapper?.getAttribute("data-uid") ||
            "";
    }

    function activeCellInLogicalTable(wrapper = activeTableWrapper) {
        if (!wrapper) return null;
        const logicalId = ensureLogicalTableId(wrapper);
        const active = document.activeElement?.closest?.(
            ".editable-table td, .editable-table th"
        );
        if (active && logicalTableIdForNode(active) === logicalId) return active;
        if (
            activeTableCell?.isConnected &&
            logicalTableIdForNode(activeTableCell) === logicalId
        ) {
            return activeTableCell;
        }
        const wrappers = logicalTableWrappers(wrapper);
        for (const selector of [".cell-selection-active", ".cell-selected"]) {
            const hits = wrappers.flatMap(part => Array.from(part.querySelectorAll(selector)));
            if (hits.length === 1) return hits[0];
        }
        return null;
    }

    function tableCellBounds(grid, cell) {
        const origin = grid.origins.get(cell);
        if (!origin) return null;
        return {
            top: origin.row,
            left: origin.column,
            bottom: origin.row + origin.rowSpan - 1,
            right: origin.column + origin.colSpan - 1,
        };
    }

    function applyLogicalRangeSelection(anchor, current, options = {}) {
        const wrapper = current?.closest?.(".editable-table-wrapper");
        if (
            !wrapper ||
            !anchor?.isConnected ||
            logicalTableIdForNode(anchor) !== logicalTableIdForNode(current)
        ) {
            return false;
        }
        const grid = logicalTableGrid(wrapper);
        const anchorBounds = tableCellBounds(grid, anchor);
        const currentBounds = tableCellBounds(grid, current);
        if (!anchorBounds || !currentBounds) return false;

        let minRow = Math.min(anchorBounds.top, currentBounds.top);
        let maxRow = Math.max(anchorBounds.bottom, currentBounds.bottom);
        let minColumn = Math.min(anchorBounds.left, currentBounds.left);
        let maxColumn = Math.max(anchorBounds.right, currentBounds.right);
        let expanded = true;
        while (expanded) {
            expanded = false;
            for (let row = minRow; row <= maxRow; row += 1) {
                for (let column = minColumn; column <= maxColumn; column += 1) {
                    const cell = grid.matrix[row]?.[column];
                    const bounds = cell && tableCellBounds(grid, cell);
                    if (!bounds) continue;
                    if (bounds.top < minRow) {
                        minRow = bounds.top;
                        expanded = true;
                    }
                    if (bounds.bottom > maxRow) {
                        maxRow = bounds.bottom;
                        expanded = true;
                    }
                    if (bounds.left < minColumn) {
                        minColumn = bounds.left;
                        expanded = true;
                    }
                    if (bounds.right > maxColumn) {
                        maxColumn = bounds.right;
                        expanded = true;
                    }
                }
            }
        }

        window.clearTableSelection?.();
        removeCellSelectionDecorations();
        const selected = new Set();
        for (let row = minRow; row <= maxRow; row += 1) {
            for (let column = minColumn; column <= maxColumn; column += 1) {
                const cell = grid.matrix[row]?.[column];
                if (cell) selected.add(cell);
            }
        }
        decorateLogicalSelection(
            selected,
            grid,
            {
                top: minRow,
                right: maxColumn,
                bottom: maxRow,
                left: minColumn,
            },
            current
        );
        window.getSelection()?.removeAllRanges();
        activeTableCell = current;
        activeTableWrapper = current.closest(".editable-table-wrapper");
        document.body.classList.toggle("pagination-table-multi", selected.size > 1);
        document.body.dataset.paginationTableSelection = String(selected.size);
        syncTableContext();
        if (options.showToolbar !== false && selected.size > 1) {
            positionSelectionToolbar();
        }
        return true;
    }

    function fixedTemplateTableCellFromPoint(clientX, clientY) {
        return document
            .elementFromPoint(clientX, clientY)
            ?.closest?.(FIXED_TABLE_CELL_SELECTOR) || null;
    }

    function fixedTemplateTableForCell(cell) {
        return cell?.closest?.(".premium-matrix, .sipoc-table") || null;
    }

    function sameFixedLogicalTable(a, b) {
        return !!a && !!b && ensureResizableTableLogicalId(a) === ensureResizableTableLogicalId(b);
    }

    function fixedLogicalTableGrid(table) {
        const id = ensureResizableTableLogicalId(table);
        const tables = Array.from(document.querySelectorAll(`:is(.premium-matrix,.sipoc-table)[data-pagination-logical-table-id="${CSS.escape(id)}"]`));
        const rows = tables.flatMap((part, index) => Array.from(part.rows).filter(row => !index || row.parentElement !== part.tHead));
        return buildTableGrid({rows});
    }

    function applyFixedTemplateRangeSelection(anchor, current, options = {}) {
        const table = fixedTemplateTableForCell(current);
        if (
            !table ||
            !anchor?.isConnected ||
            !sameFixedLogicalTable(fixedTemplateTableForCell(anchor), table)
        ) {
            return false;
        }
        const grid = fixedLogicalTableGrid(table);
        const anchorBounds = tableCellBounds(grid, anchor);
        const currentBounds = tableCellBounds(grid, current);
        if (!anchorBounds || !currentBounds) return false;

        let minRow = Math.min(anchorBounds.top, currentBounds.top);
        let maxRow = Math.max(anchorBounds.bottom, currentBounds.bottom);
        let minColumn = Math.min(anchorBounds.left, currentBounds.left);
        let maxColumn = Math.max(anchorBounds.right, currentBounds.right);
        let expanded = true;
        while (expanded) {
            expanded = false;
            for (let row = minRow; row <= maxRow; row += 1) {
                for (let column = minColumn; column <= maxColumn; column += 1) {
                    const cell = grid.matrix[row]?.[column];
                    const bounds = cell && tableCellBounds(grid, cell);
                    if (!bounds) continue;
                    if (bounds.top < minRow) {
                        minRow = bounds.top;
                        expanded = true;
                    }
                    if (bounds.bottom > maxRow) {
                        maxRow = bounds.bottom;
                        expanded = true;
                    }
                    if (bounds.left < minColumn) {
                        minColumn = bounds.left;
                        expanded = true;
                    }
                    if (bounds.right > maxColumn) {
                        maxColumn = bounds.right;
                        expanded = true;
                    }
                }
            }
        }

        window.clearTableSelection?.();
        removeCellSelectionDecorations();
        const selected = new Set();
        for (let row = minRow; row <= maxRow; row += 1) {
            for (let column = minColumn; column <= maxColumn; column += 1) {
                const cell = grid.matrix[row]?.[column];
                if (cell) selected.add(cell);
            }
        }
        decorateLogicalSelection(
            selected,
            grid,
            {
                top: minRow,
                right: maxColumn,
                bottom: maxRow,
                left: minColumn,
            },
            current
        );
        window.getSelection()?.removeAllRanges();
        logicalSelectionAnchor = anchor;
        if (table.classList.contains("premium-matrix")) {
            activateMatrixContext(current, { preserveSelection: true });
        } else {
            activateSipocContext(current, { preserveSelection: true });
        }
        document.body.classList.toggle(
            "pagination-table-multi",
            selected.size > 1
        );
        document.body.dataset.paginationTableSelection = String(selected.size);
        if (options.showToolbar !== false && selected.size > 1) {
            positionSelectionToolbar();
        }
        return true;
    }

    function editableTableCellFromPoint(clientX, clientY) {
        return document
            .elementFromPoint(clientX, clientY)
            ?.closest?.(
                ".editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th"
            ) || null;
    }

    function pointerSelectionCellFromPoint(selectionState, clientX, clientY) {
        return selectionState?.kind === "fixed"
            ? fixedTemplateTableCellFromPoint(clientX, clientY)
            : editableTableCellFromPoint(clientX, clientY);
    }

    function pointerSelectionMatchesCell(selectionState, cell) {
        if (!selectionState || !cell) return false;
        if (selectionState.kind === "fixed") {
            return sameFixedLogicalTable(fixedTemplateTableForCell(cell), selectionState.table);
        }
        return logicalTableIdForNode(cell) === selectionState.logicalId;
    }

    function applyPointerTableSelection(selectionState, cell, options = {}) {
        return selectionState?.kind === "fixed"
            ? applyFixedTemplateRangeSelection(
                  selectionState.anchor,
                  cell,
                  options
              )
            : applyLogicalRangeSelection(selectionState.anchor, cell, options);
    }

    function stopTableSelectionAutoScroll() {
        if (tableSelectionAutoScrollFrame) {
            window.cancelAnimationFrame(tableSelectionAutoScrollFrame);
            tableSelectionAutoScrollFrame = 0;
        }
    }

    function runTableSelectionAutoScroll() {
        stopTableSelectionAutoScroll();
        const tick = () => {
            if (!pointerTableSelection) {
                tableSelectionAutoScrollFrame = 0;
                return;
            }
            const edge = 70;
            const y = pointerTableSelection.clientY;
            let delta = 0;
            if (y < edge) {
                delta = -Math.max(8, Math.round((edge - y) / 3));
            } else if (y > innerHeight - edge) {
                delta = Math.max(8, Math.round((y - innerHeight + edge) / 3));
            }
            if (delta) {
                window.scrollBy(0, delta);
                const cell = pointerSelectionCellFromPoint(
                    pointerTableSelection,
                    pointerTableSelection.clientX,
                    pointerTableSelection.clientY
                );
                if (
                    cell &&
                    pointerSelectionMatchesCell(pointerTableSelection, cell)
                ) {
                    pointerTableSelection.current = cell;
                    applyPointerTableSelection(pointerTableSelection, cell, {
                        showToolbar: false,
                    });
                }
            }
            tableSelectionAutoScrollFrame = window.requestAnimationFrame(tick);
        };
        tableSelectionAutoScrollFrame = window.requestAnimationFrame(tick);
    }

    function placeCaretInCell(cell, clientX = null, clientY = null) {
        if (!cell) return;
        const hasEditableContent = Array.from(cell.childNodes).some((node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                return Boolean(
                    String(node.textContent || "")
                        .replace(/[\u200B-\u200D\uFEFF]/g, "")
                        .trim()
                );
            }
            return (
                node.nodeType === Node.ELEMENT_NODE &&
                node.nodeName !== "BR" &&
                !isNonContentNode(node)
            );
        });
        const placeholderOnly = !hasEditableContent;
        if (placeholderOnly) {
            cell.querySelectorAll(":scope > br").forEach((node) => node.remove());
        }
        cell.focus({ preventScroll: true });
        let range = null;
        if (placeholderOnly) {
            range = document.createRange();
            range.setStart(cell, 0);
            range.collapse(true);
        } else if (
            Number.isFinite(clientX) &&
            Number.isFinite(clientY) &&
            typeof document.caretRangeFromPoint === "function"
        ) {
            range = document.caretRangeFromPoint(clientX, clientY);
            if (range && !cell.contains(range.startContainer)) range = null;
        }
        if (!range && Number.isFinite(clientX) && Number.isFinite(clientY)) {
            const position = document.caretPositionFromPoint?.(clientX, clientY);
            if (position && cell.contains(position.offsetNode)) {
                range = document.createRange();
                range.setStart(position.offsetNode, position.offset);
                range.collapse(true);
            }
        }
        if (!range) {
            range = document.createRange();
            range.selectNodeContents(cell);
            range.collapse(false);
        }
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
    }

    function exitTableCellEditing({ keepSelection = true } = {}) {
        const cell = activeEditingCell;
        activeEditingCell = null;
        document.body.classList.remove("pagination-table-cell-editing");
        cell?.classList.remove("is-cell-editing");
        if (cell && document.activeElement === cell) cell.blur();
        if (!keepSelection) window.clearTableSelection?.();
    }

    function enterTableCellEditing(cell, clientX = null, clientY = null) {
        if (!cell?.isConnected) return;
        if (activeEditingCell && activeEditingCell !== cell) {
            exitTableCellEditing();
        }
        window.clearTableSelection?.();
        cell.classList.add(
            "cell-selected",
            "cell-selection-top",
            "cell-selection-right",
            "cell-selection-bottom",
            "cell-selection-left",
            "cell-selection-active",
            "is-cell-editing"
        );
        activeEditingCell = cell;
        activeTableCell = cell;
        activeTableWrapper = cell.closest(".editable-table-wrapper");
        logicalSelectionAnchor = cell;
        document.body.classList.add("pagination-table-cell-editing");
        activateTableContext(cell);
        placeCaretInCell(cell, clientX, clientY);
    }

    function cancelPointerTableSelection() {
        if (!pointerTableSelection) return;
        pointerTableSelection = null;
        stopTableSelectionAutoScroll();
        document.body.classList.remove("pagination-table-selecting");
    }

    function finalizePointerTableSelection(event) {
        if (!pointerTableSelection) return;
        const selectionState = pointerTableSelection;
        cancelPointerTableSelection();
        if (event.shiftKey && selectionState.anchor !== selectionState.current) {
            selectionState.dragged = true;
            exitTableCellEditing();
        }
        if (selectionState.kind === "fixed" && !selectionState.dragged) {
            return;
        }
        const cell =
            pointerSelectionCellFromPoint(
                selectionState,
                event.clientX,
                event.clientY
            ) ||
            selectionState.current;
        if (!selectionState.dragged) {
            if (
                selectionState.kind === "logical" &&
                cell &&
                pointerSelectionMatchesCell(selectionState, cell)
            ) {
                enterTableCellEditing(cell, event.clientX, event.clientY);
            }
            return;
        }
        if (cell && pointerSelectionMatchesCell(selectionState, cell)) {
            applyPointerTableSelection(selectionState, cell);
            logicalSelectionAnchor = selectionState.anchor;
        }
        suppressLegacyTableClickUntil = Date.now() + 400;
        suppressLegacyTableClickPoint = {
            x: event.clientX,
            y: event.clientY,
        };
        suppressLegacyTableClickClearsSelection = false;
        event.preventDefault();
        event.stopPropagation();
    }

    function installLogicalTableSelection() {
        if (document.body.dataset.paginationLogicalSelection === VERSION) return;
        document.body.dataset.paginationLogicalSelection = VERSION;
        document.addEventListener("pointerdown", event => {
            const cell = event.target.closest?.("td, th");
            if (event.button !== 0 || !cell?.closest(RESIZABLE_TABLE_SELECTOR)) return;
            lastSpanRowHit = null;
            if (cell.rowSpan <= 1) return;
            let row = cell.parentElement;
            for (let offset = 0; row && offset < cell.rowSpan; offset++, row = row.nextElementSibling) {
                const bounds = row.getBoundingClientRect();
                if (event.clientY >= bounds.top && event.clientY < bounds.bottom) {
                    lastSpanRowHit = { cell, row };
                    break;
                }
            }
        }, true);

        document.addEventListener(
            "pointerdown",
            (event) => {
                const cell = event.target.closest?.(
                    FIXED_TABLE_CELL_SELECTOR
                );
                if (!cell || event.button !== 0) return;
                if (
                    cell.classList.contains("resize-hover") ||
                    document.body.classList.contains(
                        "pagination-column-resizing"
                    )
                ) {
                    return;
                }
                const table = fixedTemplateTableForCell(cell);
                const anchor =
                    event.shiftKey &&
                    logicalSelectionAnchor?.isConnected &&
                    sameFixedLogicalTable(fixedTemplateTableForCell(logicalSelectionAnchor), table)
                        ? logicalSelectionAnchor
                        : cell;
                logicalSelectionAnchor = anchor;
                pointerTableSelection = {
                    pointerId: event.pointerId,
                    kind: "fixed",
                    anchor,
                    current: cell,
                    table,
                    startX: event.clientX,
                    startY: event.clientY,
                    clientX: event.clientX,
                    clientY: event.clientY,
                    dragged: false,
                };
            },
            true
        );

        document.addEventListener(
            "pointerdown",
            (event) => {
                const cell = event.target.closest?.(
                    ".editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th"
                );
                if (!cell || event.button !== 0) return;
                if (cell.classList.contains("resize-hover")) {
                    return;
                }
                if (document.body.classList.contains("pagination-column-resizing")) {
                    return;
                }
                if (activeEditingCell === cell && document.activeElement === cell) {
                    return;
                }
                const wrapper = cell.closest(".editable-table-wrapper");
                const logicalId = ensureLogicalTableId(wrapper);
                const anchor =
                    event.shiftKey &&
                    logicalSelectionAnchor?.isConnected &&
                    logicalTableIdForNode(logicalSelectionAnchor) ===
                        logicalTableIdForNode(cell)
                        ? logicalSelectionAnchor
                        : cell;
                activeTableCell = cell;
                activeTableWrapper = wrapper;
                logicalSelectionAnchor = anchor;
                pointerTableSelection = {
                    pointerId: event.pointerId,
                    kind: "logical",
                    anchor,
                    current: cell,
                    logicalId,
                    startX: event.clientX,
                    startY: event.clientY,
                    clientX: event.clientX,
                    clientY: event.clientY,
                    dragged: false,
                };
            },
            true
        );

        document.addEventListener(
            "pointermove",
            (event) => {
                if (
                    !pointerTableSelection ||
                    event.pointerId !== pointerTableSelection.pointerId
                ) {
                    return;
                }
                if (!(event.buttons & 1)) {
                    cancelPointerTableSelection();
                    return;
                }
                pointerTableSelection.clientX = event.clientX;
                pointerTableSelection.clientY = event.clientY;
                const cell = pointerSelectionCellFromPoint(
                    pointerTableSelection,
                    event.clientX,
                    event.clientY
                );
                if (
                    !cell ||
                    !pointerSelectionMatchesCell(pointerTableSelection, cell)
                ) {
                    return;
                }
                if (!pointerTableSelection.dragged) {
                    const distance = Math.hypot(
                        event.clientX - pointerTableSelection.startX,
                        event.clientY - pointerTableSelection.startY
                    );
                    if (
                        distance < 6 &&
                        cell === pointerTableSelection.anchor
                    ) {
                        return;
                    }
                    pointerTableSelection.dragged = true;
                    exitTableCellEditing();
                    document.activeElement
                        ?.closest?.(
                            `${FIXED_TABLE_CELL_SELECTOR}, .editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th`
                        )
                        ?.blur?.();
                    window.getSelection()?.removeAllRanges();
                    document.body.classList.add("pagination-table-selecting");
                    runTableSelectionAutoScroll();
                }
                event.preventDefault();
                event.stopPropagation();
                pointerTableSelection.current = cell;
                applyPointerTableSelection(pointerTableSelection, cell, {
                    showToolbar: false,
                });
            },
            true
        );

        document.addEventListener(
            "pointerup",
            (event) => {
                if (
                    pointerTableSelection &&
                    event.pointerId === pointerTableSelection.pointerId
                ) {
                    finalizePointerTableSelection(event);
                }
            },
            true
        );
        // The release can belong to another window or tab after a drag leaves
        // the document. End the gesture without treating it as a cell click.
        const cancelMatchingPointer = (event) => {
            if (pointerTableSelection?.pointerId === event.pointerId) cancelPointerTableSelection();
        };
        document.addEventListener("pointercancel", cancelMatchingPointer, true);
        document.addEventListener("lostpointercapture", cancelMatchingPointer, true);
        document.documentElement.addEventListener("pointerleave", cancelMatchingPointer);
        window.addEventListener("blur", cancelPointerTableSelection);
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) cancelPointerTableSelection();
        });

        document.addEventListener(
            "click",
            (event) => {
                const now = Date.now();
                const suppressSyntheticClick =
                    now <= suppressLegacyTableClickUntil &&
                    suppressLegacyTableClickPoint &&
                    Math.abs(
                        event.clientX - suppressLegacyTableClickPoint.x
                    ) <= 4 &&
                    Math.abs(
                        event.clientY - suppressLegacyTableClickPoint.y
                    ) <= 4;
                if (suppressSyntheticClick) {
                    const clearSelection =
                        suppressLegacyTableClickClearsSelection;
                    suppressLegacyTableClickUntil = 0;
                    suppressLegacyTableClickPoint = null;
                    suppressLegacyTableClickClearsSelection = false;
                    if (clearSelection) {
                        exitTableCellEditing();
                        logicalSelectionAnchor = null;
                        window.clearTableSelection?.();
                        event.target
                            .closest?.(
                                `${FIXED_TABLE_CELL_SELECTOR}, .editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th`
                            )
                            ?.blur?.();
                        window.getSelection()?.removeAllRanges();
                    }
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    return;
                }
                if (now > suppressLegacyTableClickUntil) {
                    suppressLegacyTableClickPoint = null;
                    suppressLegacyTableClickClearsSelection = false;
                }
                const fixedCell = event.target.closest?.(FIXED_TABLE_CELL_SELECTOR);
                if (fixedCell) {
                    if (event.shiftKey && logicalSelectionAnchor?.isConnected &&
                        applyFixedTemplateRangeSelection(logicalSelectionAnchor, fixedCell)) {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                    } else logicalSelectionAnchor = fixedCell;
                    return;
                }
                const cell = event.target.closest?.(
                    ".editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th"
                );
                if (!cell) {
                    if (!event.target.closest?.("#rt-toolbar, .office-ribbon")) {
                        logicalSelectionAnchor = null;
                    }
                    return;
                }
                if (activeEditingCell !== cell) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
            },
            true
        );

        document.addEventListener(
            "dblclick",
            (event) => {
                const cell = event.target.closest?.(
                    ".editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th"
                );
                if (!cell) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                enterTableCellEditing(cell, event.clientX, event.clientY);
            },
            true
        );

        document.addEventListener(
            "keydown",
            (event) => {
                if (activeEditingCell) {
                    if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        const cell = activeEditingCell;
                        exitTableCellEditing();
                        if (cell?.isConnected) {
                            applyLogicalRangeSelection(cell, cell, {
                                showToolbar: false,
                            });
                        }
                    }
                    return;
                }
                const keyboardControl = event.target?.closest?.(
                    "input, textarea, select, button, [contenteditable='true']"
                );
                if (keyboardControl && keyboardControl !== activeTableCell) {
                    return;
                }
                if (
                    !activeTableCell?.isConnected ||
                    !activeTableCell.classList.contains("cell-selected")
                ) {
                    return;
                }
                if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    document.activeElement
                        ?.closest?.(".editable-table td, .editable-table th")
                        ?.blur?.();
                    window.clearTableSelection?.();
                    hideSelectionToolbar();
                    hideEditorContextMenu();
                    hideContextDock();
                    return;
                }
                if (
                    event.isComposing ||
                    event.key === "Process" ||
                    event.key === "Unidentified"
                ) {
                    enterTableCellEditing(activeTableCell);
                    return;
                }
                if (event.key === "Enter" || event.key === "F2") {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    enterTableCellEditing(activeTableCell);
                    return;
                }
                if (
                    event.key.length === 1 &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.altKey
                ) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    window.pushUndo?.();
                    const cell = activeTableCell;
                    cell.textContent = event.key;
                    enterTableCellEditing(cell);
                    // This replacement is programmatic (preventDefault above),
                    // so it has no native input event to mark the layout dirty.
                    schedulePagination("input", 320);
                }
            },
            true
        );

        document.addEventListener(
            "focusout",
            (event) => {
                if (
                    activeEditingCell &&
                    event.target === activeEditingCell &&
                    !event.relatedTarget?.closest?.("#rt-toolbar")
                ) {
                    const cell = activeEditingCell;
                    activeEditingCell = null;
                    document.body.classList.remove(
                        "pagination-table-cell-editing"
                    );
                    cell.classList.remove("is-cell-editing");
                    // The wrapper's shared focusout observer already handles
                    // real edits with the same deferral as ordinary paragraphs.
                    // A table-* reason here forced a full-document structural
                    // reflow even when the user only clicked a different cell.
                }
            },
            true
        );
    }

    function rootPageForNode(node) {
        const page = node?.closest?.(PAGE_SELECTOR);
        if (!page) return null;
        const origin = pageOrigin(page);
        return rootPages().find(
            (candidate) =>
                pageOrigin(candidate) === origin &&
                candidate.dataset.paginationContinuation !== "true"
        ) || page;
    }

    // Resolve a selection in an automatic continuation back to its authored
    // module before applying structural edits. Keep manual page boundaries.
    function prepareModuleRemoval(node) {
        if (!node?.isConnected) return null;
        restoreCrossOriginFlow();
        if (node.dataset.paginationSipocStepFragment === "true") {
            const key = node.dataset.paginationSipocStepKey;
            const stepRoot = key && document.querySelector(
                `#document-wrapper .sipoc-step[data-pagination-sipoc-step-root="true"][data-pagination-sipoc-step-key="${CSS.escape(key)}"]`
            );
            if (!stepRoot) return null;
            node = stepRoot;
        }
        const page = rootPageForNode(node);
        if (!page) return null;
        normalizeOrigin(page);
        return node.isConnected ? node : null;
    }

    function isKnownUnmergedCell(cell) {
        let source = cell;
        const row = cell.parentElement;
        if (row.dataset.editorRowFragmentContinuation === "true" || row.dataset.paginationRowFragmentContinuation === "true") {
            const key = row.dataset.editorRowFragmentKey || row.dataset.paginationRowFragmentKey;
            const column = storedCellLogicalColumn(cell);
            if (!key || column === null) return false;
            const escaped = CSS.escape(key);
            const roots = document.querySelectorAll(
                `tr[data-editor-row-fragment-key="${escaped}"][data-editor-row-fragment-root="true"],` +
                `tr[data-pagination-row-fragment-key="${escaped}"][data-pagination-row-fragment-root="true"]`
            );
            if (roots.length !== 1) return false;
            const candidates = Array.from(roots[0].cells).filter(c => storedCellLogicalColumn(c) === column);
            if (candidates.length !== 1) return false;
            source = candidates[0];
        }
        return source.colSpan === 1 && source.rowSpan === 1 && !source.dataset.paginationRowspanKey &&
            !(Number(source.dataset.paginationOriginalRowspan) > 1);
    }

    function normalizeActiveLogicalTable(command) {
        const trackedCell = activeMatrixCell?.isConnected ? activeMatrixCell
            : activeSipocCell?.isConnected ? activeSipocCell
            : activeTableWrapper?.isConnected ? activeCellInLogicalTable(activeTableWrapper) : null;
        const sourceTable = trackedCell?.closest(RESIZABLE_TABLE_SELECTOR);
        if (!sourceTable) return null;
        if (command === "split" && isKnownUnmergedCell(trackedCell)) {
            window.showToast?.("当前单元格未合并");
            return null;
        }
        // A rowspan continued on this page can belong to a much earlier row.
        // Retain the visible row independently of the canonical merged cell.
        const visibleRow = command === "delete-row" && lastSpanRowHit?.cell === trackedCell &&
            lastSpanRowHit.row.isConnected ? lastSpanRowHit.row : trackedCell.parentElement;
        const continuedSpan = trackedCell.dataset.paginationRowspanContinuation === "true";
        const logicalId = ensureResizableTableLogicalId(sourceTable);
        const rootPage = rootPageForNode(sourceTable);
        if (rootPage) {
            const wasReflowing = reflowing;
            reflowing = true;
            try {
                normalizeOrigin(rootPage);
            } finally {
                reflowing = wasReflowing;
            }
        }
        let cell = trackedCell;
        while (cell && !cell.isConnected) cell = mergedCellTargets.get(cell);
        const table = cell?.closest(RESIZABLE_TABLE_SELECTOR);
        if (!table || ensureResizableTableLogicalId(table) !== logicalId) {
            window.showToast?.("单元格位置已变化，请重新选择");
            schedulePagination("table-selection", 20);
            return null;
        }
        repairCanonicalTableColumns(table.parentElement);
        const wrapper = table.closest('.editable-table-wrapper, .matrix-wrapper, .sipoc-step');
        if (table.matches('.premium-matrix')) {
            activeMatrixWrapper = wrapper; activeMatrixCell = cell;
        } else if (table.matches('.sipoc-table')) {
            activeSipocStep = wrapper; activeSipocCell = cell;
        } else {
            activeTableWrapper = wrapper; activeTableCell = cell;
        }
        let row = visibleRow;
        while (row && !row.isConnected) row = mergedRowTargets.get(row);
        if (!row && !continuedSpan) row = cell.parentElement;
        return { wrapper, table, cell, logicalId, row };
    }

    function setSpan(cell, name, value) {
        if (value > 1) cell.setAttribute(name, String(value));
        else cell.removeAttribute(name);
    }

    function createEmptyTableCell(source = null) {
        const cell = document.createElement(
            source?.tagName?.toLowerCase() === "th" ? "th" : "td"
        );
        cell.contentEditable = "true";
        if (source?.className) {
            cell.className = String(source.className)
                .split(/\s+/)
                .filter(
                    (name) =>
                        name &&
                        !CELL_SELECTION_DECORATION_CLASSES.includes(name) &&
                        name !== "is-cell-editing" &&
                        name !== "resize-hover"
                )
                .join(" ");
        }
        if (source?.getAttribute("style")) {
            cell.setAttribute("style", source.getAttribute("style"));
            cell.style.removeProperty("width");
        }
        if (source?.dataset.clipboardBorder === "true") cell.dataset.clipboardBorder = "true";
        cell.innerHTML = "<br>";
        return cell;
    }

    function insertCellAtLogicalColumn(table, rowIndex, columnIndex, cell) {
        const grid = buildTableGrid(table);
        const row = grid.rows[rowIndex];
        if (!row) return;
        const before = Array.from(row.cells).find((candidate) => {
            const origin = grid.origins.get(candidate);
            return origin && origin.column >= columnIndex;
        });
        if (before) row.insertBefore(cell, before);
        else row.appendChild(cell);
    }

    function insertLogicalRow(
        table,
        referenceCell,
        position,
        { recordUndo = true } = {}
    ) {
        const grid = buildTableGrid(table);
        const reference = grid.origins.get(referenceCell);
        if (!reference || !grid.rows.length) return false;
        const boundary = Math.max(
            0,
            Math.min(
                grid.rows.length,
                position === "before" ? reference.row : reference.row + 1
            )
        );
        if (recordUndo) window.pushUndo?.();
        const row = document.createElement("tr");
        const expanded = new Set();
        for (let column = 0; column < grid.columnCount; column += 1) {
            const above = boundary > 0 ? grid.matrix[boundary - 1]?.[column] : null;
            const origin = above && grid.origins.get(above);
            if (
                origin &&
                origin.row < boundary &&
                origin.row + origin.rowSpan > boundary
            ) {
                if (!expanded.has(above)) {
                    setSpan(above, "rowspan", origin.rowSpan + 1);
                    expanded.add(above);
                }
                continue;
            }
            const source =
                grid.matrix[Math.min(boundary, grid.matrix.length - 1)]?.[column] ||
                grid.matrix[Math.max(0, boundary - 1)]?.[column] ||
                null;
            row.appendChild(createEmptyTableCell(source));
        }
        const beforeRow = grid.rows[boundary];
        if (beforeRow) beforeRow.parentElement.insertBefore(row, beforeRow);
        else grid.rows[grid.rows.length - 1].parentElement.appendChild(row);
        return true;
    }

    function selectedLogicalRowCount(table) {
        const grid = buildTableGrid(table);
        const rows = new Set();
        table.querySelectorAll(".cell-selected").forEach((cell) => {
            const origin = grid.origins.get(cell);
            if (!origin) return;
            for (
                let row = origin.row;
                row < origin.row + origin.rowSpan;
                row += 1
            ) {
                rows.add(row);
            }
        });
        return Math.max(1, rows.size);
    }

    function insertLogicalRows(table, referenceCell, position, count) {
        window.pushUndo?.();
        let inserted = 0;
        for (let index = 0; index < count; index += 1) {
            if (
                !insertLogicalRow(table, referenceCell, position, {
                    recordUndo: false,
                })
            ) {
                break;
            }
            inserted += 1;
        }
        if (inserted) {
            window.showToast?.(`已${position === "before" ? "上方" : "下方"}插入 ${inserted} 行`);
        }
        return inserted;
    }

    function insertLogicalColumnAtBoundary(
        table,
        rawBoundary,
        { recordUndo = true } = {}
    ) {
        const grid = buildTableGrid(table);
        if (!grid.rows.length || !grid.columnCount) return false;
        const currentWidths =
            window.getLogicalTableColumnPercentages?.(table) || [];
        const logicalWidths =
            currentWidths.length === grid.columnCount
                ? currentWidths.slice()
                : Array(grid.columnCount).fill(100 / grid.columnCount);
        const requestedBoundary = Number(rawBoundary);
        if (!Number.isFinite(requestedBoundary)) return false;
        const boundary = Math.max(0, Math.min(grid.columnCount, requestedBoundary));
        if (recordUndo) window.pushUndo?.();
        const expanded = new Set();
        grid.rows.forEach((row, rowIndex) => {
            const left = boundary > 0 ? grid.matrix[rowIndex]?.[boundary - 1] : null;
            const right = grid.matrix[rowIndex]?.[boundary];
            const origin = left && grid.origins.get(left);
            if (
                left &&
                left === right &&
                origin &&
                origin.column < boundary &&
                origin.column + origin.colSpan > boundary
            ) {
                if (!expanded.has(left)) {
                    setSpan(left, "colspan", origin.colSpan + 1);
                    expanded.add(left);
                }
                return;
            }
            const source = right || left || null;
            insertCellAtLogicalColumn(
                table,
                rowIndex,
                boundary,
                createEmptyTableCell(source)
            );
        });
        const insertedWidth = 100 / (logicalWidths.length + 1);
        const retainedScale = (100 - insertedWidth) / 100;
        const adaptiveWidths = logicalWidths.map(
            (width) => width * retainedScale
        );
        adaptiveWidths.splice(boundary, 0, insertedWidth);
        refreshTableLogicalColumns(table);
        syncResizedLogicalTableFromTable(table, adaptiveWidths);
        return true;
    }

    function insertLogicalColumn(table, referenceCell, position) {
        const grid = buildTableGrid(table);
        const reference = grid.origins.get(referenceCell);
        if (!reference) return false;
        const boundary = position === "before"
            ? reference.column
            : reference.column + reference.colSpan;
        return insertLogicalColumnAtBoundary(table, boundary);
    }

    function deleteLogicalRow(table, referenceCell, row) {
        const grid = buildTableGrid(table);
        const reference = grid.origins.get(referenceCell);
        if (!reference || grid.rows.length <= 1) {
            window.showToast?.("至少保留一行");
            return false;
        }
        const rowIndex = grid.rows.indexOf(row);
        if (rowIndex === -1) {
            window.showToast?.("单元格位置已变化，请重新选择");
            return false;
        }
        if (row.parentElement.tagName === "TBODY" && row.parentElement.rows.length <= 1) {
            window.showToast?.("至少保留一行正文");
            return false;
        }
        const cells = new Set(grid.matrix[rowIndex] || []);
        window.pushUndo?.();
        cells.forEach((cell) => {
            const origin = grid.origins.get(cell);
            if (!origin) return;
            if (origin.row < rowIndex) {
                setSpan(cell, "rowspan", origin.rowSpan - 1);
                return;
            }
            if (origin.row === rowIndex && origin.rowSpan > 1) {
                setSpan(cell, "rowspan", origin.rowSpan - 1);
                const nextRow = grid.rows[rowIndex + 1];
                const before = Array.from(nextRow?.cells || []).find((candidate) => {
                    const candidateOrigin = grid.origins.get(candidate);
                    return candidateOrigin && candidateOrigin.column > origin.column;
                });
                if (nextRow) {
                    if (before) nextRow.insertBefore(cell, before);
                    else nextRow.appendChild(cell);
                }
            }
        });
        // Select a surviving cell in the adjacent row so repeated deletes
        // advance in the same row group and do not jump to a merged origin.
        const neighborRow = row.nextElementSibling || row.previousElementSibling;
        row.remove();
        const neighbor = Array.from(neighborRow?.cells || []).reduce((best, candidate) => {
            const distance = cell => Math.abs(grid.origins.get(cell).column - reference.column);
            return !best || distance(candidate) < distance(best) ? candidate : best;
        }, null);
        if (neighbor && table.matches(".editable-table")) {
            applyLogicalRangeSelection(neighbor, neighbor, { showToolbar: false });
        } else if (neighbor && table.matches(".premium-matrix")) {
            activateMatrixContext(neighbor);
        } else if (neighbor && table.matches(".sipoc-table")) {
            activateSipocContext(neighbor);
        }
        return true;
    }

    function deleteLogicalColumn(table, referenceCell) {
        const grid = buildTableGrid(table);
        const reference = grid.origins.get(referenceCell);
        const minimum = table.matches('.sipoc-table') ? 3 : 1;
        if (!reference || grid.columnCount <= minimum) {
            window.showToast?.(minimum === 3 ? "SIPOC 至少保留 3 列" : "至少保留一列");
            return false;
        }
        const widths = tableColumnPercentages(table);
        const cells = new Set(
            grid.matrix
                .map((row) => row?.[reference.column])
                .filter(Boolean)
        );
        window.pushUndo?.();
        cells.forEach((cell) => {
            const origin = grid.origins.get(cell);
            if (!origin) return;
            if (origin.colSpan > 1) {
                setSpan(cell, "colspan", origin.colSpan - 1);
            } else {
                cell.remove();
            }
        });
        widths.splice(reference.column, 1);
        refreshTableLogicalColumns(table);
        syncResizedLogicalTableFromTable(table, widths);
        return true;
    }

    function mergeCellText(cell) {
        const clone = cell.cloneNode(true);
        clone.querySelectorAll('.no-print, .cell-delete-btn, .row-delete-btn').forEach(node => node.remove());
        return clone.textContent.replace(/\s+/g, '');
    }

    function clearMergeVerification(ticket) {
        window.clearTimeout(ticket.timer);
        document.querySelectorAll(`[data-pagination-merge-verification="${CSS.escape(ticket.key)}"]`).forEach(cell => {
            delete cell.dataset.paginationMergeVerification;
        });
        if (pendingMergeVerification === ticket) pendingMergeVerification = null;
    }

    function queueMergeVerification(table, cell, alreadyMerged = false) {
        if (pendingMergeVerification) clearMergeVerification(pendingMergeVerification);
        const grid = buildTableGrid(table), origin = grid.origins.get(cell);
        if (!origin) return;
        const ticket = {key: fragmentKey('merge-check'), tableId: ensureResizableTableLogicalId(table),
            row: origin.row, column: origin.column, rows: cell.rowSpan, columns: cell.colSpan,
            text: mergeCellText(cell), alreadyMerged};
        cell.dataset.paginationMergeVerification = ticket.key;
        pendingMergeVerification = ticket;
        ticket.timer = window.setTimeout(() => {
            if (pendingMergeVerification !== ticket) return;
            clearMergeVerification(ticket);
            window.showToast?.('合并结果尚未完成分页校验，请先检查版面，不要重复合并');
        }, 20000);
    }

    function verifyPendingMerge() {
        const ticket = pendingMergeVerification;
        if (!ticket) return;
        let valid = false;
        try {
            const parts = Array.from(document.querySelectorAll(`[data-pagination-merge-verification="${CSS.escape(ticket.key)}"]`));
            const pages = parts.map(cell => cell.closest(PAGE_SELECTOR));
            const holder = document.createElement('div');
            holder.innerHTML = canonicalizeSerializedHtml(document.getElementById('document-wrapper').innerHTML, {preserveLogicalTableIds: true});
            const table = holder.querySelector(`table[data-pagination-logical-table-id="${CSS.escape(ticket.tableId)}"]`);
            const cell = table && buildTableGrid(table).matrix[ticket.row]?.[ticket.column];
            valid = !!cell && cell.rowSpan === ticket.rows && cell.colSpan === ticket.columns &&
                mergeCellText(cell) === ticket.text && parts.length > 0 && new Set(pages).size === parts.length &&
                parts.every((part, index) => part.colSpan === ticket.columns && part.getBoundingClientRect().width > 0 &&
                    pages[index] && !pageOverflows(pages[index]));
        } catch (error) {
            console.warn('Merge result verification failed', error);
        }
        clearMergeVerification(ticket);
        window.showToast?.(valid
            ? (ticket.alreadyMerged ? '所选区域已合并，分页显示已校验' : '单元格已合并，分页显示已校验')
            : '合并后的分页显示未通过校验，请检查版面，不要重复合并');
    }

    document.addEventListener('pagination-v2:complete', verifyPendingMerge);

    function mergeLogicalCells(table) {
        const grid = buildTableGrid(table);
        const selected = new Set(
            Array.from(table.querySelectorAll(".cell-selected"))
        );
        if (selected.size < 2) {
            const only = selected.values().next().value;
            if (only && (only.rowSpan > 1 || only.colSpan > 1)) queueMergeVerification(table, only, true);
            else window.showToast?.("请拖动鼠标选择连续单元格后再合并");
            return false;
        }
        let minRow = Infinity;
        let maxRow = -1;
        let minColumn = Infinity;
        let maxColumn = -1;
        selected.forEach((cell) => {
            const bounds = tableCellBounds(grid, cell);
            if (!bounds) return;
            minRow = Math.min(minRow, bounds.top);
            maxRow = Math.max(maxRow, bounds.bottom);
            minColumn = Math.min(minColumn, bounds.left);
            maxColumn = Math.max(maxColumn, bounds.right);
        });
        const covered = new Set();
        for (let row = minRow; row <= maxRow; row += 1) {
            for (let column = minColumn; column <= maxColumn; column += 1) {
                const cell = grid.matrix[row]?.[column];
                if (!cell) {
                    window.showToast?.("所选区域包含缺失单元格，不能直接合并");
                    return false;
                }
                covered.add(cell);
            }
        }
        if (Array.from(covered).some((cell) => !selected.has(cell))) {
            window.showToast?.("只能合并一个连续的矩形区域");
            return false;
        }
        const target = grid.matrix[minRow]?.[minColumn];
        if (!target) return false;
        if (Array.from(covered).some(cell => cell.parentElement.parentElement !== target.parentElement.parentElement)) {
            window.showToast?.("表头与正文属于不同区域，请分别合并");
            return false;
        }
        const tableRect = table.getBoundingClientRect();
        const coveredRects = Array.from(covered).map((cell) =>
            cell.getBoundingClientRect()
        );
        const coveredLeft = Math.min(...coveredRects.map((rect) => rect.left));
        const coveredRight = Math.max(...coveredRects.map((rect) => rect.right));
        const mergedWidthPercent =
            tableRect.width > 0
                ? ((coveredRight - coveredLeft) / tableRect.width) * 100
                : 0;
        window.pushUndo?.();
        const contents = [];
        covered.forEach((cell) => {
            const copy = cell.cloneNode(true);
            copy.querySelectorAll('.no-print, .cell-delete-btn, .row-delete-btn').forEach(control => control.remove());
            const html = copy.innerHTML.trim();
            if (html && html !== "<br>") contents.push(html);
        });
        covered.forEach((cell) => {
            if (cell !== target) cell.remove();
            CELL_SELECTION_DECORATION_CLASSES.forEach((className) => {
                cell.classList.remove(className);
            });
        });
        target.innerHTML = contents.join("<br>") || "<br>";
        setSpan(target, "rowspan", maxRow - minRow + 1);
        setSpan(target, "colspan", maxColumn - minColumn + 1);
        if (mergedWidthPercent > 0) {
            target.style.width = `${mergedWidthPercent.toFixed(4)}%`;
        }
        target.classList.add(
            "cell-selected",
            "cell-selection-top",
            "cell-selection-right",
            "cell-selection-bottom",
            "cell-selection-left",
            "cell-selection-active"
        );
        activeTableCell = target;
        logicalSelectionAnchor = target;
        document.activeElement
            ?.closest?.(".editable-table td, .editable-table th")
            ?.blur?.();
        queueMergeVerification(table, target);
        return true;
    }

    function splitLogicalCell(table, referenceCell) {
        const grid = buildTableGrid(table);
        const origin = grid.origins.get(referenceCell);
        if (!origin || (origin.rowSpan === 1 && origin.colSpan === 1)) {
            window.showToast?.("当前单元格未合并");
            return false;
        }
        const widthValue = referenceCell.style.width.trim();
        const widthMatch = widthValue.match(
            /^([0-9]*\.?[0-9]+)(%|px|pt|mm|cm)?$/i
        );
        const splitWidth =
            widthMatch && origin.colSpan > 1
                ? `${(
                      Number.parseFloat(widthMatch[1]) / origin.colSpan
                  ).toFixed(4)}${widthMatch[2] || "px"}`
                : "";
        window.pushUndo?.();
        referenceCell.removeAttribute("rowspan");
        referenceCell.removeAttribute("colspan");
        if (splitWidth) referenceCell.style.width = splitWidth;
        for (let row = origin.row; row < origin.row + origin.rowSpan; row += 1) {
            for (
                let column = origin.column;
                column < origin.column + origin.colSpan;
                column += 1
            ) {
                if (row === origin.row && column === origin.column) continue;
                const cell = createEmptyTableCell(referenceCell);
                if (splitWidth) cell.style.width = splitWidth;
                insertCellAtLogicalColumn(table, row, column, cell);
            }
        }
        referenceCell.classList.add(
            "cell-selected",
            "cell-selection-top",
            "cell-selection-right",
            "cell-selection-bottom",
            "cell-selection-left",
            "cell-selection-active"
        );
        activeTableCell = referenceCell;
        logicalSelectionAnchor = referenceCell;
        document.activeElement
            ?.closest?.(".editable-table td, .editable-table th")
            ?.blur?.();
        window.showToast?.("单元格已拆分");
        return true;
    }

    function contextTitle(block) {
        const text = blockTextEditable(block)
            ?.textContent?.replace(/\s+/g, " ")
            .trim();
        if (!text) return block?.classList.contains("rich-block") ? "富文本段落" : "正文段落";
        return text.length > 16 ? `${text.slice(0, 16)}...` : text;
    }

    function matrixContextTitle(wrapper) {
        const type =
            window._detectMatrixType?.(activeMatrixCell || wrapper) ||
            "support";
        const labels = {
            revision: "修订履历及文件会签",
            countersign: "文件会签",
            definition: "核心定义",
            responsibility: "职责分配",
            support: "支持文件",
            record: "记录与证据",
            attachment: "附件",
        };
        return labels[type] || "业务表格";
    }

    function editorTemplateMode() {
        const candidate =
            window.getCurrentTemplateMode?.() ||
            document.body.dataset.templateKey ||
            document.body.dataset.templateMode ||
            new URLSearchParams(location.search).get("template") ||
            "standard-sipoc";
        return (
            window.normalizeTemplateMode?.(candidate) ||
            String(candidate).trim().toLowerCase() ||
            "standard-sipoc"
        );
    }

    function sectionContextTitle(title) {
        const label = title
            ?.querySelector?.(".flex-grow")
            ?.textContent?.replace(/\s+/g, " ")
            .trim();
        if (label) return label.length > 16 ? `${label.slice(0, 16)}...` : label;
        return title?.textContent?.replace(/\s+/g, " ").trim() || "当前模块";
    }

    function selectedModuleType() {
        return (
            document.getElementById("insert-module-type")?.value || "general"
        );
    }

    function isFlowchartSectionTitle(title) {
        const key = title?.dataset?.moduleKey || "";
        return title?.matches?.("h2.section-title") &&
            (key === "flowchart-title" || /^flex-flowchart-section(?:-|$)/.test(key));
    }

    function isFlowchartFrontPage(page) {
        const identity = `${page?.id || ""} ${page?.dataset.moduleKey || ""}`;
        return !page || /(?:^|[-_\s])(?:cover|revision|toc|countersign|signoff|signature)(?:[-_\s]|$)/i.test(identity) ||
            Boolean(page.querySelector("#main-doc-no, .toc-box, [data-module-key='revision-title'], [data-module-key='countersign-title']"));
    }

    function canOrientFlowchartSection(title) {
        return Boolean(isFlowchartSectionTitle(title) && title.isConnected &&
            title.closest("#document-wrapper") && window.editorCanModifyDocument?.() === true &&
            !window.isFixedModuleElement?.(title) && !isFlowchartFrontPage(title.closest(PAGE_SELECTOR)));
    }

    function isLegacyFlowchartContinuationTitle(title) {
        return title?.matches?.("h2.section-title") && !title.dataset.moduleKey &&
            /^[（(]承接上页[）)]$/.test((title.textContent || "").replace(/\s+/g, ""));
    }

    function flowchartPageHasBusinessContent(cell) {
        const probe = cell.cloneNode(true);
        probe.querySelectorAll(".no-print, .page-header, .para-num, [hidden], [data-flowchart-runtime-control], input, style, script")
            .forEach(node => node.remove());
        probe.querySelectorAll("h2.section-title").forEach(title => {
            if (isLegacyFlowchartContinuationTitle(title)) title.remove();
        });
        return Boolean(normalizedVisibleCellText(probe.textContent) ||
            probe.querySelector("img[src]:not([src='']), svg, canvas, table, hr, video, object"));
    }

    // Split only boundary ancestors. All authored descendants themselves move,
    // preserving image/slot IDs, comment anchors and table cell identity.
    function partitionFlowchartPage(cell, startTitle, endTitle, alreadyStarted, ordinarySection = false) {
        let phase = alreadyStarted ? 1 : 0;
        const split = (node) => {
            if (node === startTitle) phase = 1;
            if (node === endTitle) phase = 2;
            const groups = [[], [], []];
            if (node.nodeType !== Node.ELEMENT_NODE || node === startTitle || node === endTitle ||
                (!node.contains(startTitle) && !node.contains(endTitle))) {
                groups[phase].push(node);
                return groups;
            }
            const ownerHeading = ordinarySection && node.querySelector("h1.page-title, h2.section-title");
            const parts = [[], [], []];
            Array.from(node.childNodes).forEach(child => split(child).forEach((items, index) => parts[index].push(...items)));
            const ownerPart = ownerHeading ? parts.findIndex(items => items.some(item => item.contains(ownerHeading))) : -1;
            const reused = ownerPart >= 0 ? ownerPart : parts[1].length ? 1 : parts.findIndex(items => items.length);
            parts.forEach((items, index) => {
                if (!items.length) return;
                const shell = index === reused ? node : node.cloneNode(false);
                if (shell !== node) {
                    shell.removeAttribute("id");
                    Array.from(shell.attributes).forEach(attribute => {
                        if (attribute.name.startsWith("data-pagination-") || attribute.name === PARAGRAPH_SELECTION_ATTRIBUTE) shell.removeAttribute(attribute.name);
                    });
                }
                if (ordinarySection && shell !== node) {
                    delete shell.dataset.editorBodyModuleId;
                    delete shell.dataset.editorPageModule;
                    delete shell.dataset.moduleKey;
                    delete shell.dataset.flowchartOrientationId;
                    shell.classList.remove("flowchart-module-shell");
                } else if (!ordinarySection && index !== 1 && shell.matches(".flowchart-module-shell, [data-editor-page-module='flowchart-page']")) {
                    shell.classList.remove("min-h-[500px]");
                    delete shell.dataset.editorPageModule;
                    delete shell.dataset.editorBodyModuleId;
                    shell.classList.remove("flowchart-module-shell");
                    if (shell.dataset.moduleKey === "flowchart-shell") delete shell.dataset.moduleKey;
                }
                shell.replaceChildren(...items);
                groups[index].push(shell);
            });
            return groups;
        };
        const groups = [[], [], []];
        Array.from(cell.childNodes).forEach(node => split(node).forEach((items, index) => groups[index].push(...items)));
        return groups;
    }

    // Orientation is temporary for a flowchart. Preserve the source paper and
    // any author-created boundary separately from the break we add around it.
    function restoreFlowchartPageLayout(page) {
        const data = page.dataset;
        window.setPageOrientation(page, data.flowchartSourceOrientation || "portrait", false, false);
        if (data.flowchartSourceManualOrientation) data.manualOrientation = data.flowchartSourceManualOrientation;
        else delete data.manualOrientation;
        if (data.flowchartSourceManualBreak) data.manualPageBreak = data.flowchartSourceManualBreak;
        else delete data.manualPageBreak;
        delete data.flowchartSourceOrientation;
        delete data.flowchartSourceManualOrientation;
        delete data.flowchartSourceManualBreak;
    }

    // Older saves retained a whitespace-only copy of the native chart's
    // 500px flex shell at the split, immediately before its oriented page.
    function removeLegacyFlowchartSpacer(page, title) {
        if (!page?.dataset.flowchartOrientationId || page.dataset.flowchartSourceOrientation ||
            (title && !title.closest(".flowchart-module-shell"))) return;
        const shell = getContentCell(page.previousElementSibling)?.lastElementChild;
        if (shell?.tagName === "DIV" && shell.attributes.length === 1 && shell.classList.length === 3 &&
            ["flex", "flex-col", "min-h-[500px]"].every(name => shell.classList.contains(name)) &&
            !shell.childElementCount && !shell.textContent.trim()) shell.remove();
    }

    function releaseFlowchartSectionOrientation(title) {
        const groupId = title?.dataset.flowchartOrientationId;
        if (!groupId || !canOrientFlowchartSection(title)) return false;
        restoreCrossOriginFlow();
        const pages = rootPages().filter(page => page.dataset.flowchartOrientationId === groupId);
        removeLegacyFlowchartSpacer(pages[0], title);
        for (const page of pages) {
            normalizeOrigin(page);
            restoreFlowchartPageLayout(page);
            delete page.dataset.flowchartOrientationId;
            if (page.dataset.editorPageModule === "flowchart-page") {
                delete page.dataset.editorPageModule;
                delete page.dataset.editorBodyModuleId;
                if (page.querySelector('h2[data-module-key="flowchart-title"]')) {
                    page.dataset.moduleKey = "flowchart-page";
                    preserveBodyModuleScope(page);
                }
            }
        }
        delete title.dataset.flowchartOrientationId;
        return pages.length > 0;
    }

    function isolateFlowchartSectionPages(title) {
        if (!canOrientFlowchartSection(title)) return [];
        restoreCrossOriginFlow();
        let root = rootPageForNode(title);
        removeLegacyFlowchartSpacer(root, title);
        const token = fragmentKey("flowchart-orientation-anchor");
        title.dataset.flowchartOrientationAnchor = token;
        normalizeOrigin(root);
        title = document.querySelector(`[data-flowchart-orientation-anchor="${CSS.escape(token)}"]`);
        if (!title) return [];
        delete title.dataset.flowchartOrientationAnchor;
        const moduleId = title.closest("[data-editor-body-module-id]")?.dataset.editorBodyModuleId || "";
        const groupId = title.dataset.flowchartOrientationId || fragmentKey("flowchart-orientation");
        title.dataset.flowchartOrientationId = groupId;
        const targets = [];
        let started = false;
        while (root) {
            const cell = getContentCell(root);
            if (!cell || isFlowchartFrontPage(root)) break;
            if (started) {
                const sameGroup = root.dataset.flowchartOrientationId === groupId;
                const sameModule = moduleId && [root, ...cell.querySelectorAll("[data-editor-body-module-id]")]
                    .some(node => node.dataset.editorBodyModuleId === moduleId);
                const manual = root.matches("[data-manual-page-break='true'], [data-editor-page-break='manual'], [data-page-break], .manual-page-break") ||
                    Array.from(cell.querySelectorAll("h2.section-title")).some(isLegacyFlowchartContinuationTitle);
                if (!sameGroup && (!sameModule && (!manual || root.id || root.dataset.moduleKey))) break;
                if (!sameGroup && ((root.dataset.editorPageModule && root.dataset.editorPageModule !== "flowchart-page") ||
                    (root.dataset.editorBodyModuleId && root.dataset.editorBodyModuleId !== moduleId))) break;
                normalizeOrigin(root);
                if (!flowchartPageHasBusinessContent(cell)) { root = root.nextElementSibling; continue; }
            }
            const boundaries = Array.from(cell.querySelectorAll("h1.page-title, h2.section-title, [data-editor-page-module], [data-editor-body-module-id]"));
            const endTitle = boundaries.find(node => node !== title && !node.contains(title) && !isNonContentNode(node) &&
                !isLegacyFlowchartContinuationTitle(node) &&
                (node.matches("h1.page-title, h2.section-title") ||
                    (node.dataset.editorPageModule && node.dataset.editorPageModule !== "flowchart-page") ||
                    (node.dataset.editorBodyModuleId && node.dataset.editorBodyModuleId !== moduleId)) &&
                (started || Boolean(title.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)));
            const groups = partitionFlowchartPage(cell, title, endTitle, started);
            const hasContent = parts => parts.some(node => !isNonContentNode(node) && nodeHasVisibleCellContent(node));
            if (!hasContent(groups[1])) {
                cell.replaceChildren(...groups[0], ...groups[1], ...groups[2]);
                break;
            }
            const keepBefore = hasContent(groups[0]), keepAfter = hasContent(groups[2]);
            if (!keepBefore) groups[1].unshift(...groups[0]);
            if (!keepAfter) groups[1].push(...groups[2]);
            const shell = () => {
                const page = root.cloneNode(true);
                getContentCell(page).replaceChildren();
                stripDuplicateIds(page);
                page.querySelectorAll(".pagination-continuation-label").forEach(node => node.remove());
                Array.from(page.attributes).forEach(attribute => {
                    if (attribute.name.startsWith("data-pagination-")) page.removeAttribute(attribute.name);
                });
                delete page.dataset.editorPageModule;
                delete page.dataset.editorBodyModuleId;
                delete page.dataset.flowchartOrientationId;
                page.dataset.moduleKey = fragmentKey("body-flow");
                return page;
            };
            const selectedPage = keepBefore ? shell() : root;
            const afterPage = keepAfter ? shell() : null;
            const nextRoot = root.nextElementSibling;
            if (root.dataset.flowchartOrientationId === groupId) {
                // A chapter inserted alongside an already-rotated diagram
                // must not inherit the diagram's generated paper or break.
                if (keepBefore) restoreFlowchartPageLayout(root);
                if (afterPage) restoreFlowchartPageLayout(afterPage);
            } else {
                selectedPage.dataset.flowchartSourceOrientation = pageOrientation(root);
                if (root.dataset.manualOrientation) selectedPage.dataset.flowchartSourceManualOrientation = root.dataset.manualOrientation;
                if (root.dataset.manualPageBreak) selectedPage.dataset.flowchartSourceManualBreak = root.dataset.manualPageBreak;
            }
            cell.replaceChildren(...(keepBefore ? groups[0] : groups[1]));
            if (keepBefore) {
                delete root.dataset.flowchartOrientationId;
                if (root.dataset.editorPageModule === "flowchart-page") {
                    delete root.dataset.editorPageModule;
                    delete root.dataset.editorBodyModuleId;
                }
                if (root.dataset.moduleKey === "flowchart-page") root.dataset.moduleKey = fragmentKey("body-flow");
            }
            if (selectedPage !== root) { getContentCell(selectedPage).replaceChildren(...groups[1]); root.after(selectedPage); }
            if (afterPage) { getContentCell(afterPage).replaceChildren(...groups[2]); selectedPage.after(afterPage); }
            selectedPage.dataset.manualPageBreak = "true";
            selectedPage.dataset.flowchartOrientationId = groupId;
            if (!selectedPage.querySelector("[data-editor-page-module='flowchart-page']")) {
                selectedPage.dataset.editorPageModule = "flowchart-page";
                selectedPage.dataset.editorBodyModuleId = moduleId || groupId;
            }
            selectedPage.dataset.moduleKey = fragmentKey("flowchart-layout");
            delete selectedPage.dataset.editorContinuousBody;
            delete selectedPage.dataset.paginationOrigin;
            targets.push(selectedPage);
            started = true;
            if (endTitle) break;
            root = nextRoot;
        }
        structuralMutationGuardUntil = Math.max(structuralMutationGuardUntil, Date.now() + 1000);
        activeSectionTitle = title;
        activeSectionPage = targets[0] || title.closest(PAGE_SELECTOR);
        return targets;
    }

    function canCreateFlowchartAppendix(title) {
        return !!window.flowchartV34?.findAppendixCandidate(title, "split-image");
    }

    function canAttachFlowchartToPrevious(title) {
        return !!window.flowchartV34?.findAppendixCandidate(title, "attach-previous");
    }

    function newAppendixPageShell(sourcePage) {
        const page = cloneContinuationPageShell(sourcePage, getContentCell(sourcePage));
        getContentCell(page).replaceChildren();
        stripDuplicateIds(page);
        page.querySelectorAll(".pagination-continuation-label").forEach(label => label.remove());
        for (const name of page.getAttributeNames()) {
            if (/^data-(?:pagination-|flowchart-|editor-(?:page-module|body-module-id|continuous-body)|page-break-owner|manual-page-break)/.test(name)) {
                page.removeAttribute(name);
            }
        }
        page.classList.remove("pagination-overflow");
        page.dataset.moduleKey = fragmentKey("body-flow");
        return page;
    }

    function placeAppendixAfterChapter(owner, appendix) {
        const next = Array.from(document.querySelectorAll("#document-wrapper h1.page-title, #document-wrapper h2.section-title"))
            .find(heading => !isNonContentNode(heading) && !isLegacyFlowchartContinuationTitle(heading) &&
                (owner.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING));
        const root = next?.closest(PAGE_SELECTOR);
        if (!root) {
            rootPages().at(-1).after(appendix);
            return;
        }
        const cell = getContentCell(root);
        if (!cell?.contains(next)) {
            root.before(appendix);
            return;
        }
        // Keep the start of the existing sheet in place. Only split its tail if
        // the next chapter actually shares the sheet with earlier business content.
        const [before, after] = partitionFlowchartPage(cell, next, null, false, true);
        if (!before.some(node => !isNonContentNode(node) && nodeHasVisibleCellContent(node))) {
            cell.replaceChildren(...before, ...after);
            root.before(appendix);
            return;
        }
        const remainder = newAppendixPageShell(root);
        cell.replaceChildren(...before);
        getContentCell(remainder).replaceChildren(...after);
        root.after(appendix, remainder);
    }

    function markFlowchartAppendix(page, ownerKey) {
        delete page.dataset.flowchartOrientationId;
        delete page.dataset.flowchartSourceOrientation;
        delete page.dataset.flowchartSourceManualOrientation;
        delete page.dataset.flowchartSourceManualBreak;
        delete page.dataset.editorPageModule;
        delete page.dataset.editorBodyModuleId;
        delete page.dataset.editorContinuousBody;
        delete page.dataset.pageBreakOwner;
        delete page.dataset.paginationOrigin;
        page.dataset.moduleKey = fragmentKey("flowchart-appendix");
        page.dataset.flowchartAppendixFor = ownerKey;
        page.dataset.manualPageBreak = "true";
        window.setPageOrientation(page, "landscape", true, false);
    }

    function removeOwnedFlowchartAppendices(title) {
        const key = title?.dataset.flowchartSectionId;
        if (!key || document.querySelectorAll('#document-wrapper h2[data-flowchart-section-id="' + CSS.escape(key) + '"]').length !== 1) return;
        const owned = rootPages().filter(page => page.dataset.flowchartAppendixFor === key);
        if (!owned.length) return;
        restoreCrossOriginFlow();
        let keepFollowing = false;
        for (const page of owned) {
            normalizeOrigin(page);
            const cell = getContentCell(page);
            const boundary = Array.from(cell.querySelectorAll("h1.page-title, h2.section-title"))
                .find(heading => !isNonContentNode(heading) && !isLegacyFlowchartContinuationTitle(heading));
            if (!keepFollowing && !boundary) {
                page.remove();
                continue;
            }
            if (!keepFollowing) {
                const [, tail] = partitionFlowchartPage(cell, boundary, null, false, true);
                cell.replaceChildren(...tail);
            }
            keepFollowing = true;
            delete page.dataset.flowchartAppendixFor;
            delete page.dataset.paginationOrigin;
            page.dataset.moduleKey = fragmentKey("body-flow");
        }
    }

    async function moveFlowchartAppendix(title, action, tools) {
        // Reassemble the editable table rows and slots before making a physical
        // paper boundary. Moving a generated fragment would sever its source.
        const token = fragmentKey("flowchart-anchor");
        title.dataset.flowchartOrientationAnchor = token;
        restoreCrossOriginFlow();
        rootPages().forEach(page => normalizeOrigin(page));
        title = document.querySelector('[data-flowchart-orientation-anchor="' + CSS.escape(token) + '"]');
        if (title) delete title.dataset.flowchartOrientationAnchor;
        const candidate = tools.findAppendixCandidate(title, action);
        if (!candidate) return false;
        let ownerKey, pages;
        if (action === "split-image") {
            const page = newAppendixPageShell(candidate.slot.closest(PAGE_SELECTOR));
            ownerKey = tools.ensureAppendixOwner(title);
            markFlowchartAppendix(page, ownerKey);
            placeAppendixAfterChapter(title, page);
            getContentCell(page).appendChild(candidate.slot);
            pages = [page];
        } else {
            // Isolate only the selected independent diagram. Captions, comments
            // and other body nodes on the same sheets stay in their own chapter.
            pages = isolateFlowchartSectionPages(title);
            const liveTitle = pages.flatMap(page => Array.from(page.querySelectorAll("h2.section-title")))
                .find(node => node.dataset.moduleKey === title.dataset.moduleKey);
            if (!liveTitle || !pages.some(page => page.contains(candidate.slot)) ||
                !candidate.ownerTitle.isConnected || !candidate.emptySlots.every(slot => slot.isConnected)) {
                return false;
            }
            ownerKey = tools.ensureAppendixOwner(candidate.ownerTitle);
            candidate.emptySlots.forEach(slot => slot.remove());
            liveTitle.remove();
            pages.forEach(page => markFlowchartAppendix(page, ownerKey));
        }
        tools.fitOrientationPages?.(pages);
        const wrapper = document.getElementById("document-wrapper");
        window.recalcSectionNumbers?.();
        await paginateDocument("insert-flowchart-appendix");
        window.updateTOC?.({skipPagination: true, silent: true});
        activeSectionTitle = wrapper.querySelector('h2[data-flowchart-section-id="' + CSS.escape(ownerKey) + '"]');
        activeSectionPage = activeSectionTitle?.closest(PAGE_SELECTOR);
        if (activeSectionTitle) syncSectionContext();
        return true;
    }

    let changingFlowchartAppendix = false;
    async function applyFlowchartAppendix(title, action) {
        while (reflowing) await new Promise(resolve => window.requestAnimationFrame(resolve));
        const tools = window.flowchartV34;
        if (changingFlowchartAppendix || !tools?.findAppendixCandidate(title, action)) return false;
        const undo = window.prepareEditorUndo();
        if (!undo) return false;
        changingFlowchartAppendix = true;
        try {
            const changed = await moveFlowchartAppendix(title, action, tools);
            if (changed) {
                undo.commit();
                document.getElementById("document-wrapper").dispatchEvent(new Event("change", {bubbles: true}));
            } else {
                undo.restore();
            }
            return changed;
        } catch (error) {
            undo.restore();
            throw error;
        } finally {
            changingFlowchartAppendix = false;
        }
    }

    const createFlowchartAppendix = title => applyFlowchartAppendix(title, "split-image");
    const attachFlowchartToPrevious = title => applyFlowchartAppendix(title, "attach-previous");

    async function setFlowchartSectionOrientation(title, orientation) {
        if (!canOrientFlowchartSection(title) || !["portrait", "landscape"].includes(orientation)) return false;
        while (reflowing) await new Promise(resolve => window.requestAnimationFrame(resolve));
        if (!canOrientFlowchartSection(title)) return false;
        window.pushUndo?.();
        const pages = isolateFlowchartSectionPages(title);
        if (!pages.length) return false;
        pages.forEach(page => window.setPageOrientation?.(page, orientation, true, false));
        window.flowchartV34?.fitOrientationPages?.(pages);
        const groupId = pages[0].dataset.flowchartOrientationId;
        await paginateDocument("insert-flowchart-orientation");
        activeSectionTitle = document.querySelector(`h2.section-title[data-flowchart-orientation-id="${CSS.escape(groupId)}"]`);
        if (activeSectionTitle) {
            activeSectionPage = activeSectionTitle.closest(PAGE_SELECTOR);
            window.updateTOC?.({ skipPagination: true, silent: true });
            syncSectionContext();
            positionContextDock(activeSectionTitle);
        }
        return true;
    }

    function isolateContinuousSectionPage(title) {
        if (!title?.isConnected || window.editorCanModifyDocument?.() === false) return null;
        const root = rootPageForNode(title);
        if (!root || isFlowchartFrontPage(root)) return root;

        // Restore physical continuation pieces before isolating a logical chapter.
        // Moving the existing nodes preserves comment anchors, table and image IDs.
        const wasReflowing = reflowing;
        reflowing = true;
        try {
            normalizeOrigin(root);
        } finally {
            reflowing = wasReflowing;
        }
        const cell = getContentCell(root);
        if (!cell?.contains(title)) return null;
        const headings = Array.from(cell.querySelectorAll("h1.page-title, h2.section-title")).filter(node => !isNonContentNode(node));
        const start = headings.indexOf(title);
        if (start < 0) return null;
        const [before, selected, after] = partitionFlowchartPage(cell, title, headings[start + 1] || null, false, true);
        const hasBusinessContent = (parts) => parts.some((node) =>
            !isNonContentNode(node) && nodeHasVisibleCellContent(node));
        const keepBefore = hasBusinessContent(before);
        const keepAfter = hasBusinessContent(after);
        if (!keepBefore) selected.unshift(...before);
        if (!keepAfter) selected.push(...after);

        const emptyPageShell = () => {
            const page = root.cloneNode(true);
            getContentCell(page).replaceChildren();
            stripDuplicateIds(page);
            page.querySelectorAll(".pagination-continuation-label").forEach((label) => label.remove());
            Array.from(page.attributes).forEach((attribute) => {
                if (attribute.name.startsWith("data-pagination-")) page.removeAttribute(attribute.name);
            });
            page.classList.remove("pagination-overflow");
            delete page.dataset.editorPageModule;
            delete page.dataset.editorBodyModuleId;
            delete page.dataset.flowchartOrientationId;
            delete page.dataset.pageBreakOwner;
            page.dataset.moduleKey = fragmentKey("body-flow");
            return page;
        };
        const selectedPage = keepBefore ? emptyPageShell() : root;
        const afterPage = keepAfter ? emptyPageShell() : null;
        cell.replaceChildren(...(keepBefore ? before : selected));
        if (selectedPage !== root) {
            getContentCell(selectedPage).replaceChildren(...selected);
            root.after(selectedPage);
        }
        if (afterPage) {
            getContentCell(afterPage).replaceChildren(...after);
            selectedPage.after(afterPage);
        }
        // A new chapter boundary belongs to the section. A pre-existing user
        // page break stays independent even if the section changes orientation.
        if (selectedPage !== root || (root.dataset.moduleKey && !hasExplicitBodyPageBreak(root))) {
            selectedPage.dataset.pageBreakOwner = "section";
        }
        selectedPage.dataset.manualPageBreak = "true";
        delete selectedPage.dataset.editorContinuousBody;
        delete selectedPage.dataset.paginationOrigin;
        if (selectedPage !== root || !selectedPage.dataset.moduleKey)
            selectedPage.dataset.moduleKey = fragmentKey("manual-section");
        structuralMutationGuardUntil = Math.max(structuralMutationGuardUntil, Date.now() + 1000);
        activeSectionPage = selectedPage;
        return selectedPage;
    }

    async function setOrdinarySectionOrientation(title, orientation) {
        // Do not split the same DOM tree while an earlier pagination pass is moving it.
        while (reflowing) await new Promise(resolve => window.requestAnimationFrame(resolve));
        if (title !== activeSectionTitle || !title?.isConnected || editorTemplateMode() !== "fully-flexible" ||
            window.editorCanModifyDocument?.() === false) return;
        window.pushUndo?.();
        const root = isolateContinuousSectionPage(title);
        if (!root) return;
        window.setPageOrientation?.(root, orientation, true, false);
        await paginateDocument("insert-section-orientation");
        if (activeSectionTitle === title && title.isConnected) {
            activeSectionPage = title.closest(PAGE_SELECTOR);
            syncSectionContext();
            positionContextDock(title);
        }
    }

    function runSectionCommand(command) {
        if (!activeSectionTitle?.isConnected) return;
        const mode = editorTemplateMode();
        if (command === "flowchart-appendix-create" || command === "flowchart-appendix-attach") {
            const attach = command === "flowchart-appendix-attach";
            const action = attach ? attachFlowchartToPrevious : createFlowchartAppendix;
            action(activeSectionTitle).then(done => {
                window.showToast?.(done ? (attach ? "已归入上一流程" : "已将流程图放到横向附页") : "当前流程图无法执行此操作");
            }).catch(error => {
                console.warn("流程图附页调整失败", error);
                window.showToast?.("流程图附页调整失败，请重新选择流程图章节");
            });
            return;
        }
        if (command === "flowchart-after-text") {
            if (window.allowFlowchartAfterText?.(activeSectionTitle) !== true) return;
            window.insertFlowchartAfterText?.(activeSectionTitle);
            return; // The inserted paragraph owns its own pagination/context rebinding.
        } else if (command === "section-add-below") {
            if (mode === "core-fixed") {
                window.insertCoreWorkSection?.(activeSectionTitle);
            } else if (mode === "fully-flexible") {
                window.insertTemplate3SectionByType?.(
                    activeSectionTitle,
                    selectedModuleType()
                );
            }
        } else if (command === "section-add-numbered") {
            window.insertCoreWorkSection?.(activeSectionTitle);
        } else if (command === "section-delete") {
            if (isFlowchartSectionTitle(activeSectionTitle) &&
                (activeSectionTitle.dataset.flowchartOrientationId || activeSectionTitle.closest(PAGE_SELECTOR)?.dataset.flowchartOrientationId)) {
                window.deleteFlowchartModulePage?.(activeSectionTitle);
            } else if (
                activeSectionTitle.matches(
                    'h1.page-title[data-module-key="countersign-title"]'
                )
            ) {
                window.deleteCountersignModule?.(activeSectionTitle);
            } else {
                window.deleteSectionModule?.(activeSectionTitle);
            }
        } else if (
            command === "section-page-portrait" ||
            command === "section-page-landscape"
        ) {
            if (isFlowchartSectionTitle(activeSectionTitle)) {
                setFlowchartSectionOrientation(activeSectionTitle, command.endsWith("landscape") ? "landscape" : "portrait")
                    .catch(error => console.warn("流程图纸张调整失败：", error));
                return;
            }
            setOrdinarySectionOrientation(activeSectionTitle, command.endsWith("landscape") ? "landscape" : "portrait")
                .catch(error => { console.warn("模块纸张调整失败：", error); window.showToast?.("模块纸张调整失败，请重新选择模块"); });
            return;
        }
        window.requestAnimationFrame(() => {
            if (activeSectionTitle?.isConnected) {
                syncSectionContext();
                positionContextDock(activeSectionTitle);
            } else {
                hideContextDock();
            }
        });
    }

    function clearContextDockPosition() {
        if (!contextDock) return;
        contextDockLayout = null;
        contextDock.style.removeProperty("left");
        contextDock.style.removeProperty("right");
        contextDock.style.removeProperty("top");
        contextDock.style.removeProperty("bottom");
        contextDock.style.removeProperty("width");
        contextDock.style.removeProperty("transform");
        if (document.body.classList.contains("pagination-dock-rail")) {
            document.body.classList.remove("pagination-dock-rail");
            document.body.style.removeProperty("--pagination-dock-shift");
        }
    }

    function positionContextDock(anchor) {
        if (!contextDock || contextDock.hidden || !anchor?.isConnected) return;
        contextDock.__paginationAnchor = anchor;
        const padding = 12;
        const commentPanelRect = openCommentPanelRect();
        const viewportRight = commentPanelRect
            ? Math.max(padding * 2 + 188, commentPanelRect.left)
            : innerWidth;
        if (viewportRight <= 980) {
            const right = Math.max(padding, innerWidth - viewportRight + padding);
            if (contextDockLayout?.bottomRight === right) return;
            clearContextDockPosition();
            contextDock.style.left = `${padding}px`;
            contextDock.style.right = `${right}px`;
            contextDock.style.top = "auto";
            contextDock.style.bottom = `${padding}px`;
            contextDock.style.width = "auto";
            contextDock.style.transform = "none";
            contextDockLayout = { bottomRight: right };
            return;
        }

        const page = anchor.closest(PAGE_SELECTOR);
        const reference = page || anchor;
        const bounds = reference.getBoundingClientRect();
        const dockRect = contextDock.getBoundingClientRect();
        // Compare the paper where it is actually displayed, including its rail
        // offset. A vertical scroll leaves these horizontal bounds unchanged.
        if (
            contextDockLayout?.reference !== reference ||
            contextDockLayout.left !== bounds.left || contextDockLayout.right !== bounds.right ||
            contextDockLayout.viewportRight !== viewportRight || contextDockLayout.width !== dockRect.width
        ) {
            positionContextDockHorizontally(reference, page, viewportRight, padding);
        }

        const ribbonBottom = officeRibbon?.getBoundingClientRect().bottom || padding;
        const top = Math.round(Math.max(
            ribbonBottom + 8,
            Math.min(
                innerHeight - contextDock.getBoundingClientRect().height - padding,
                anchor.getBoundingClientRect().top - 8
            )
        ));
        if (contextDock.style.top !== window.EditorGeometry.viewportPixels(top)) contextDock.style.top = window.EditorGeometry.viewportPixels(top);
    }

    function positionContextDockHorizontally(reference, page, viewportRight, padding) {
        // Only a geometry change requires measuring the paper without the rail.
        clearContextDockPosition();
        contextDock.style.right = "auto";
        contextDock.style.bottom = "auto";
        contextDock.style.transform = "none";
        const width = contextDock.getBoundingClientRect().width;
        const bounds = reference.getBoundingClientRect();
        const gap = 12;
        let left = Math.max(padding, Math.min(viewportRight - width - padding, bounds.right + gap));
        let placed = bounds;

        if (page) {
            if (viewportRight - bounds.right >= width + gap + padding) {
                left = bounds.right + gap;
            } else if (bounds.left >= width + gap + padding) {
                left = bounds.left - width - gap;
            } else {
                left = Math.max(padding, viewportRight - width - padding);
                const shift = Math.max(0, bounds.right + gap - left);
                document.body.classList.add("pagination-dock-rail");
                document.body.style.setProperty(
                    "--pagination-dock-shift",
                    window.EditorGeometry.viewportPixels(Math.ceil(shift))
                );
                placed = reference.getBoundingClientRect();
            }
        }

        contextDock.style.left = window.EditorGeometry.viewportPixels(Math.round(left));
        contextDockLayout = { reference, left: placed.left, right: placed.right, viewportRight, width };
    }

    function installCommentPanelToolSync() {
        const panel = document.getElementById("comment-panel");
        if (!panel) return;
        const positionTools = () => {
                const anchor =
                    activeMatrixCell ||
                    activeTableCell ||
                    activeSipocCell ||
                    activeSectionTitle ||
                    activeContextBlock ||
                    contextDock?.__paginationAnchor ||
                    document.querySelector(
                        "#document-wrapper :is(.cell-selection-active, .cell-selected)"
                    );
                if (anchor && !contextDock?.hidden) {
                    positionContextDock(anchor);
                }
                syncSelectionToolbarPosition();
        };
        const syncTools = () => {
            const startedAt = performance.now();
            const syncFrame = () => {
                positionTools();
                if (
                    panel.classList.contains("open") &&
                    performance.now() - startedAt < 320
                ) {
                    window.requestAnimationFrame(syncFrame);
                }
            };
            window.requestAnimationFrame(syncFrame);
        };
        new MutationObserver(syncTools).observe(panel, {
            attributes: true,
            attributeFilter: ["class"],
        });
        panel.addEventListener("transitionend", syncTools);
    }

    function setContextMode(mode) {
        if (!contextDock) return;
        if (contextDock.hidden) contextDock.hidden = false;
        const modeChanged = contextDock.dataset.mode !== mode;
        if (modeChanged) contextDock.dataset.mode = mode;
        contextDock
            .querySelectorAll(".pagination-context-mode")
            .forEach((panel) => {
                const hidden = panel.dataset.contextMode !== mode;
                if (panel.hidden !== hidden) panel.hidden = hidden;
            });
        const kind = contextDock.querySelector(".pagination-context-kind");
        const title = contextDock.querySelector(".pagination-context-title");
        if (kind && (modeChanged || !kind.firstElementChild)) {
            kind.innerHTML =
                mode === "table" || mode === "matrix" || mode === "sipoc"
                    ? officeIcon("table")
                    : mode === "section"
                      ? officeIcon("module")
                      : officeIcon("wrench");
        }
        if (title && title.textContent !== "工具栏") title.textContent = "工具栏";
    }

    function syncParagraphContext() {
        if (!contextDock || !activeContextBlock) return;
        const level = Number(activeContextBlock.dataset.level || 0);
        contextDock
            .querySelectorAll("[data-context-level]")
            .forEach((button) => {
                const active = Number(button.dataset.contextLevel) === level;
                button.classList.toggle("is-active", active);
                button.setAttribute("aria-pressed", String(active));
            });
        contextDock
            .querySelectorAll(".pagination-context-rich-only")
            .forEach((element) => {
                element.hidden = !activeContextBlock.matches(".para-block, .rich-block");
            });
        officeRibbon
            ?.querySelectorAll("[data-office-level]")
            .forEach((button) => {
                const active = Number(button.dataset.officeLevel) === level;
                button.classList.toggle("is-active", active);
                button.setAttribute("aria-pressed", String(active));
            });
        officeRibbon
            ?.querySelectorAll("[data-numbering-level]")
            .forEach((button) => {
                const dataLevel =
                    NUMBER_LEVEL_TO_DATA_LEVEL[
                        Number(button.dataset.numberingLevel)
                    ];
                const active = dataLevel === level;
                button.classList.toggle("is-active", active);
                button.setAttribute("aria-pressed", String(active));
            });
        const levelSelect = officeRibbon?.querySelector(
            "[data-office-level-select]"
        );
        if (levelSelect) levelSelect.value = String(level);
    }

    function syncTableContext() {
        if (!contextDock || !activeTableWrapper) return;
        const grid = logicalTableGrid(activeTableWrapper);
        const selected = grid.wrappers.reduce(
            (total, wrapper) =>
                total + wrapper.querySelectorAll(".cell-selected").length,
            0
        );
        document.body.classList.toggle("pagination-table-multi", selected > 1);
        if (document.body.dataset.paginationTableSelection !== String(selected)) document.body.dataset.paginationTableSelection = String(selected);
        const rows = grid.rows.length;
        const columns = grid.columnCount;
        const meta = contextDock.querySelector("[data-context-table-meta]");
        if (meta) {
            const selectionText = selected
                ? `已选 ${selected} 格`
                : "请先点击单元格";
            const text = `${selectionText} · ${rows} 行 × ${columns} 列`;
            if (meta.textContent !== text) meta.textContent = text;
        }
        syncOfficeContextMeta("table", {
            selection: selected,
            rows,
            columns,
        });
    }

    function syncSipocContext() {
        if (!contextDock || !activeSipocStep) return;
        const table = activeSipocStep.querySelector(".sipoc-table");
        const rows = table?.tBodies?.[0]?.rows?.length || 0;
        const columns = table?.rows?.[0]?.cells?.length || 0;
        const meta = contextDock.querySelector("[data-context-sipoc-meta]");
        if (meta) meta.textContent = `${rows} 行 × ${columns} 列`;
        syncOfficeContextMeta("sipoc", {
            text: `${rows} 行 × ${columns} 列`,
        });
    }

    function syncMatrixContext() {
        if (!contextDock || !activeMatrixWrapper) return;
        const table =
            activeMatrixCell?.closest?.(".premium-matrix") ||
            activeMatrixWrapper.querySelector(".premium-matrix");
        const rows = table?.tBodies?.[0]?.rows?.length || 0;
        const columns = table ? buildTableGrid(table).columnCount : 0;
        const meta = contextDock.querySelector("[data-context-matrix-meta]");
        if (meta) meta.textContent = `${rows} 行 × ${columns} 列`;
    }

    function syncSectionContext() {
        if (!contextDock || !activeSectionTitle) return;
        const mode = editorTemplateMode();
        const isCountersignTitle = activeSectionTitle.matches(
            'h1.page-title[data-module-key="countersign-title"]'
        );
        const canInsert =
            !isCountersignTitle &&
            (window.allowSectionInsert?.(activeSectionTitle) ??
                activeSectionTitle.dataset.sectionCanInsert === "true");
        const canDelete =
            isCountersignTitle ||
            (window.allowSectionDelete?.(activeSectionTitle) ??
                activeSectionTitle.dataset.sectionCanDelete === "true");
        const meta = contextDock.querySelector("[data-context-section-meta]");
        if (meta) meta.textContent = sectionContextTitle(activeSectionTitle);
        const addBelow = contextDock.querySelector(
            '[data-context-command="section-add-below"]'
        );
        const addNumbered = contextDock.querySelector(
            '[data-context-command="section-add-numbered"]'
        );
        const remove = contextDock.querySelector(
            '[data-context-command="section-delete"]'
        );
        const flowchartAfterText = contextDock.querySelector(
            '[data-context-command="flowchart-after-text"]'
        );
        if (flowchartAfterText) {
            flowchartAfterText.hidden = window.allowFlowchartAfterText?.(activeSectionTitle) !== true;
        }
        contextDock.querySelector('[data-context-command="flowchart-appendix-create"]').hidden =
            !canCreateFlowchartAppendix(activeSectionTitle);
        contextDock.querySelector('[data-context-command="flowchart-appendix-attach"]').hidden =
            !canAttachFlowchartToPrevious(activeSectionTitle);
        if (addBelow) addBelow.hidden = !canInsert;
        if (addNumbered) {
            addNumbered.hidden = !(mode === "core-fixed" && canInsert);
        }
        if (remove) remove.hidden = !canDelete;
        const pageSection = contextDock.querySelector(
            "[data-context-page-orientation]"
        );
        const canSetOrientation =
            (isFlowchartSectionTitle(activeSectionTitle) ? canOrientFlowchartSection(activeSectionTitle) : mode === "fully-flexible") &&
            window.editorCanModifyDocument?.() !== false &&
            activeSectionPage &&
            activeSectionPage.id !== "page-cover";
        if (pageSection) pageSection.hidden = !canSetOrientation;
        const orientation = activeSectionPage
            ? pageOrientation(
                  rootPageForNode(activeSectionPage) || activeSectionPage
              )
            : "portrait";
        contextDock
            .querySelectorAll("[data-section-orientation]")
            .forEach((button) => {
                const active =
                    button.dataset.sectionOrientation === orientation;
                button.classList.toggle("is-active", active);
                button.setAttribute("aria-pressed", String(active));
            });
    }

    function activateSectionContext(target) {
        const title = target?.closest?.(
            "h2.section-title, h1.page-title[data-module-key='countersign-title']"
        );
        if (!title || !document.body.contains(title)) return;
        activeSectionTitle = title;
        activeSectionPage = title.closest(PAGE_SELECTOR);
        activeContextBlock = null;
        activeTableWrapper = null;
        activeTableCell = null;
        activeSipocStep = null;
        activeSipocCell = null;
        activeMatrixWrapper = null;
        activeMatrixCell = null;
        document.body.classList.remove(
            "pagination-table-context",
            "pagination-table-multi",
            "pagination-format-toolbar-open",
            "pagination-sipoc-context",
            "pagination-matrix-context"
        );
        document.body.removeAttribute("data-pagination-table-selection");
        hideSelectionToolbar();
        setContextMode("section");
        setOfficeContext("none");
        syncSectionContext();
        positionContextDock(title);
    }

    function activateParagraphContext(block) {
        if (!block || !document.body.contains(block)) return;
        activeSectionTitle = null;
        activeSectionPage = null;
        activeContextBlock = block;
        activeTableWrapper = null;
        activeTableCell = null;
        activeSipocStep = null;
        activeSipocCell = null;
        activeMatrixWrapper = null;
        activeMatrixCell = null;
        document.body.classList.remove(
            "pagination-table-context",
            "pagination-table-multi",
            "pagination-format-toolbar-open",
            "pagination-sipoc-context",
            "pagination-matrix-context"
        );
        document.body.removeAttribute("data-pagination-table-selection");
        setContextMode("paragraph");
        syncParagraphContext();
        setOfficeContext("paragraph");
        positionContextDock(block);
    }

    window.activateEditorParagraphBlock = function (block) {
        activateParagraphContext(block);
        return activeContextBlock;
    };

    function activateTableContext(target) {
        const wrapper = target?.closest?.(".editable-table-wrapper");
        if (!wrapper || !document.body.contains(wrapper)) return;
        activeContextViewport = { x: window.scrollX, y: window.scrollY };
        activeSectionTitle = null;
        activeSectionPage = null;
        ensureLogicalTableId(wrapper);
        activeTableWrapper = wrapper;
        activeTableCell =
            target.closest?.(".editable-table td, .editable-table th") ||
            activeTableCell;
        activeContextBlock = wrapper.closest(".rich-block");
        activeSipocStep = null;
        activeSipocCell = null;
        activeMatrixWrapper = null;
        activeMatrixCell = null;
        document.body.classList.add("pagination-table-context");
        document.body.classList.remove(
            "pagination-format-toolbar-open",
            "pagination-sipoc-context",
            "pagination-matrix-context"
        );
        hideSelectionToolbar();
        setContextMode("table");
        setOfficeContext("table");
        window.setTimeout(syncTableContext, 0);
        positionContextDock(activeTableCell || wrapper);
    }

    function activateSipocContext(
        target,
        { preserveSelection = false } = {}
    ) {
        const step = target?.closest?.(".sipoc-step");
        if (!step || !document.body.contains(step)) return;
        activeContextViewport = { x: window.scrollX, y: window.scrollY };
        activeSectionTitle = null;
        activeSectionPage = null;
        if (!preserveSelection) window.clearTableSelection?.();
        activeSipocStep = step;
        activeSipocCell =
            target.closest?.(".sipoc-table td, .sipoc-table th") || null;
        if (activeSipocCell) activeSipocCell.classList.add("cell-selected");
        activeContextBlock = null;
        activeTableWrapper = null;
        activeTableCell = null;
        activeMatrixWrapper = null;
        activeMatrixCell = null;
        document.body.classList.remove(
            "pagination-table-context",
            "pagination-format-toolbar-open",
            "pagination-matrix-context"
        );
        const selectedCount = preserveSelection
            ? step.querySelectorAll(".sipoc-table .cell-selected").length
            : 1;
        document.body.classList.toggle(
            "pagination-table-multi",
            preserveSelection && selectedCount > 1
        );
        if (preserveSelection) {
            document.body.dataset.paginationTableSelection =
                String(selectedCount);
        } else {
            document.body.removeAttribute("data-pagination-table-selection");
        }
        document.body.classList.add("pagination-sipoc-context");
        setContextMode("sipoc");
        setOfficeContext("sipoc");
        window.setTimeout(syncSipocContext, 0);
        if (preserveSelection && selectedCount > 1) {
            positionSelectionToolbar();
        } else {
            hideSelectionToolbar();
        }
        positionContextDock(activeSipocCell || step);
    }

    function activateMatrixContext(
        target,
        { preserveSelection = false } = {}
    ) {
        const wrapper = target?.closest?.(".matrix-wrapper");
        const cell = target?.closest?.(".premium-matrix td, .premium-matrix th");
        if (!wrapper || !cell || !document.body.contains(wrapper)) return;
        activeContextViewport = { x: window.scrollX, y: window.scrollY };
        activeSectionTitle = null;
        activeSectionPage = null;
        if (!preserveSelection) {
            window.clearTableSelection?.();
            cell.classList.add("cell-selected");
        }
        activeMatrixWrapper = wrapper;
        activeMatrixCell = cell;
        activeContextBlock = null;
        activeTableWrapper = null;
        activeTableCell = null;
        activeSipocStep = null;
        activeSipocCell = null;
        document.body.classList.remove(
            "pagination-table-context",
            "pagination-format-toolbar-open",
            "pagination-sipoc-context"
        );
        const selectedCount = preserveSelection
            ? wrapper.querySelectorAll(".premium-matrix .cell-selected").length
            : 1;
        document.body.classList.toggle(
            "pagination-table-multi",
            preserveSelection && selectedCount > 1
        );
        document.body.classList.add("pagination-matrix-context");
        if (preserveSelection) {
            document.body.dataset.paginationTableSelection =
                String(selectedCount);
        } else {
            document.body.removeAttribute("data-pagination-table-selection");
        }
        if (preserveSelection && selectedCount > 1) {
            positionSelectionToolbar();
        } else {
            hideSelectionToolbar();
        }
        setContextMode("matrix");
        setOfficeContext("matrix");
        syncMatrixContext();
        positionContextDock(cell);
    }

    function hideContextDock() {
        if (contextDock) contextDock.hidden = true;
        activeContextViewport = null;
        activeSectionTitle = null;
        activeSectionPage = null;
        activeContextBlock = null;
        activeTableWrapper = null;
        activeTableCell = null;
        activeSipocStep = null;
        activeSipocCell = null;
        activeMatrixWrapper = null;
        activeMatrixCell = null;
        document.body.classList.remove(
            "pagination-table-context",
            "pagination-table-multi",
            "pagination-format-toolbar-open",
            "pagination-sipoc-context",
            "pagination-matrix-context"
        );
        document.body.removeAttribute("data-pagination-table-selection");
        clearContextDockPosition();
        hideSelectionToolbar();
        setOfficeContext("none");
    }

    function toAlphabeticNumber(value, upper = true) {
        let number = Math.max(1, Number.parseInt(value, 10) || 1);
        let output = "";
        while (number > 0) {
            number -= 1;
            output = String.fromCharCode(65 + (number % 26)) + output;
            number = Math.floor(number / 26);
        }
        return upper ? output : output.toLowerCase();
    }

    function toRomanNumber(value) {
        let number = Math.max(1, Math.min(3999, Number.parseInt(value, 10) || 1));
        const pairs = [
            [1000, "m"],
            [900, "cm"],
            [500, "d"],
            [400, "cd"],
            [100, "c"],
            [90, "xc"],
            [50, "l"],
            [40, "xl"],
            [10, "x"],
            [9, "ix"],
            [5, "v"],
            [4, "iv"],
            [1, "i"],
        ];
        let output = "";
        pairs.forEach(([amount, token]) => {
            while (number >= amount) {
                output += token;
                number -= amount;
            }
        });
        return output;
    }

    function toChineseNumber(value) {
        const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
        const number = Math.max(0, Math.min(999, Number.parseInt(value, 10) || 0));
        if (number < 10) return digits[number];
        if (number < 20) {
            return `十${number % 10 ? digits[number % 10] : ""}`;
        }
        if (number < 100) {
            return `${digits[Math.floor(number / 10)]}十${
                number % 10 ? digits[number % 10] : ""
            }`;
        }
        const remainder = number % 100;
        return `${digits[Math.floor(number / 100)]}百${
            remainder === 0
                ? ""
                : remainder < 10
                  ? `零${digits[remainder]}`
                  : toChineseNumber(remainder)
        }`;
    }

    function formatParagraphNumber(style, outlineValue) {
        const parts = String(outlineValue || "1")
            .split(".")
            .map((part) => Number.parseInt(part, 10))
            .filter(Number.isFinite);
        const value = parts.at(-1) || 1;
        const formats = {
            "decimal-dot": () => `${value}.`,
            "decimal-paren": () => `${value})`,
            "decimal-fullparen": () => `(${value})`,
            "chinese-dun": () => `${toChineseNumber(value)}、`,
            "chinese-fullparen": () => `（${toChineseNumber(value)}）`,
            "upper-alpha": () => `${toAlphabeticNumber(value)}.`,
            "lower-alpha-paren": () => `${toAlphabeticNumber(value, false)})`,
            "lower-roman": () => `${toRomanNumber(value)}.`,
            outline: () => parts.join(".") || "1",
        };
        return (formats[style] || formats.outline)();
    }

    function applyParagraphNumberStyles(root = document) {
        root
            .querySelectorAll(
                ".para-block[data-level], .rich-block[data-level]"
            )
            .forEach((block) => {
                if (
                    block.dataset.paginationContinuationFragment === "true" ||
                    Number(block.dataset.level || 0) === 0
                ) {
                    return;
                }
                const number = block.querySelector(":scope > .para-num");
                if (!number || number.classList.contains("hidden")) return;
                const outlineValue =
                    number.textContent.trim() ||
                    number.dataset.outlineNumber ||
                    "1";
                number.dataset.outlineNumber = outlineValue;
                number.textContent = formatParagraphNumber(
                    block.dataset.numberStyle || "outline",
                    outlineValue
                );
            });
    }

    function setActiveParagraphNumbering(numberLevel, style = "outline") {
        const selectedBlocks = selectedParagraphBlocks();
        const activeBlock =
            activeContextBlock && document.body.contains(activeContextBlock)
                ? activeContextBlock
                : null;
        const targets = selectedBlocks.length
            ? selectedBlocks
            : activeBlock
              ? [activeBlock]
              : [];
        if (!targets.length) return;
        if (!activeBlock && selectedBlocks.length) {
            activeContextBlock = selectedBlocks.at(-1);
        }
        window.pushUndo?.();
        targets.forEach((block) => {
            if (style === "none" || !NUMBER_LEVEL_TO_DATA_LEVEL[numberLevel]) {
                block.dataset.level = "0";
                delete block.dataset.numberStyle;
            } else {
                block.dataset.level = String(
                    NUMBER_LEVEL_TO_DATA_LEVEL[numberLevel]
                );
                block.dataset.numberStyle = style;
            }
        });
        window.recalcParaNumbers?.();
        if (targets.length > 1) {
            window.showToast?.(
                style === "none"
                    ? `已清除 ${paragraphSelectionIds.size} 个段落的编号`
                    : `已为 ${paragraphSelectionIds.size} 个段落设置 ${numberLevel} 级编号`
            );
        }
        syncParagraphContext();
        schedulePagination("paragraph-numbering", 80);
        window.requestAnimationFrame(() => {
            syncParagraphSelectionDecorations();
            positionSelectionToolbar(paragraphSelectionBounds());
        });
    }

    function hideNumberingPalette() {
        if (numberingPalette) numberingPalette.hidden = true;
    }

    function ensureNumberingPalette() {
        if (numberingPalette) return numberingPalette;
        numberingPalette = document.createElement("div");
        numberingPalette.id = "pagination-numbering-palette";
        numberingPalette.className = "office-numbering-palette no-print";
        numberingPalette.hidden = true;
        numberingPalette.setAttribute("contenteditable", "false");
        numberingPalette.innerHTML = `
            <div class="office-popover-title" data-numbering-title>编号库</div>
            <div class="office-numbering-grid">
                ${NUMBER_STYLE_OPTIONS.map(
                    (option) => `
                        <button type="button" class="office-numbering-option" data-number-style="${option.id}" title="${option.label}">
                            <span class="office-numbering-preview${
                                option.id === "none" ? " is-none" : ""
                            }">
                                ${option.preview
                                    .map(
                                        (token) =>
                                            `<span><b>${token}</b><i></i></span>`
                                    )
                                    .join("")}
                            </span>
                        </button>`
                ).join("")}
            </div>`;
        document.body.appendChild(numberingPalette);
        numberingPalette.addEventListener("mousedown", (event) => {
            event.preventDefault();
            event.stopPropagation();
        });
        numberingPalette.addEventListener("click", (event) => {
            event.stopPropagation();
            const option = event.target.closest("[data-number-style]");
            if (!option) return;
            const level = Number(numberingPalette.dataset.numberingLevel);
            setActiveParagraphNumbering(level, option.dataset.numberStyle);
            hideNumberingPalette();
            hideEditorContextMenu();
        });
        return numberingPalette;
    }

    function openNumberingPalette(numberLevel, anchor) {
        if (!activeContextBlock || !NUMBER_LEVEL_TO_DATA_LEVEL[numberLevel]) {
            return;
        }
        hideColorPalette();
        hideBatchRowPopover();
        const palette = ensureNumberingPalette();
        palette.dataset.numberingLevel = String(numberLevel);
        const title = palette.querySelector("[data-numbering-title]");
        if (title) title.textContent = `${numberLevel}级编号 · 编号库`;
        palette
            .querySelectorAll("[data-number-style]")
            .forEach((option) => {
                option.classList.toggle(
                    "is-active",
                    Number(activeContextBlock.dataset.level || 0) ===
                        NUMBER_LEVEL_TO_DATA_LEVEL[numberLevel] &&
                        (activeContextBlock.dataset.numberStyle || "outline") ===
                            option.dataset.numberStyle
                );
            });
        positionViewportPopover(palette, anchor || activeContextBlock);
    }

    function setActiveParagraphLevel(level) {
        const selectedBlocks = selectedParagraphBlocks();
        if (selectedBlocks.length) {
            if (!activeContextBlock || !document.body.contains(activeContextBlock)) {
                activeContextBlock = selectedBlocks.at(-1);
            }
            window.pushUndo?.();
            selectedBlocks.forEach((block) => {
                block.dataset.level = String(level);
                if (level > 0 && !block.dataset.numberStyle) {
                    block.dataset.numberStyle = "outline";
                }
            });
            window.recalcParaNumbers?.();
            syncParagraphContext();
            schedulePagination("paragraph-level", 80);
            window.requestAnimationFrame(() => {
                syncParagraphSelectionDecorations();
                positionSelectionToolbar(paragraphSelectionBounds());
            });
            return;
        }
        if (!activeContextBlock) return;
        const legacyButton = Array.from(
            activeContextBlock.querySelectorAll(":scope > .block-toolbar button")
        ).find((button) =>
            (button.getAttribute("onclick") || "").includes(`, ${level})`)
        );
        if (legacyButton && typeof window.changeParaLevel === "function") {
            window.changeParaLevel(legacyButton, level);
        } else {
            activeContextBlock.dataset.level = String(level);
            if (level > 0 && !activeContextBlock.dataset.numberStyle) {
                activeContextBlock.dataset.numberStyle = "outline";
            }
            window.recalcParaNumbers?.();
        }
        syncParagraphContext();
        schedulePagination("paragraph-level", 80);
    }

    function ensureRichBlockForInsertion(block) {
        if (!block) return null;
        if (block.classList.contains("rich-block")) return block;
        if (!block.classList.contains("para-block")) return null;

        const logicalId = block.dataset.paginationLogicalBlockId || "";
        if (logicalId) {
            const selector = `[data-pagination-logical-block-id="${CSS.escape(logicalId)}"]`;
            const peers = Array.from(document.querySelectorAll(selector));
            if (peers.length > 1) {
                normalizeDocument();
                const normalizedPeers = Array.from(document.querySelectorAll(selector));
                block = normalizedPeers.find(
                    (candidate) => candidate.dataset.paginationContinuationFragment !== "true"
                ) || normalizedPeers[0] || block;
            }
        }
        if (!block.isConnected || !block.classList.contains("para-block")) return null;

        const editable = blockTextEditable(block);
        const templateShell = document.querySelector("#rich-template-src > .flex-grow");
        const toolbar = Array.from(block.children).find(
            (child) => child.classList?.contains("block-toolbar")
        ) || null;
        if (!editable || !templateShell) return null;

        const shell = templateShell.cloneNode(true);
        const placeholder = shell.querySelector(".rich-text-content");
        if (!placeholder) return null;
        editable.classList.remove("text-black", "p-2", "rounded", "min-h-[1.5em]", "flex-grow");
        placeholder.replaceWith(editable);
        block.classList.remove("para-block", "group/para");
        block.classList.add("rich-block", "group/rb");
        block.insertBefore(shell, toolbar);
        toolbar?.querySelectorAll("button[onclick*='undoableRemove']").forEach((button) => {
            const onclick = button.getAttribute("onclick") || "";
            button.setAttribute("onclick", onclick.replaceAll(".para-block", ".rich-block"));
        });
        return block;
    }

    function insertIntoActiveRichBlock(command) {
        activeContextBlock = ensureRichBlockForInsertion(activeContextBlock);
        if (!activeContextBlock) {
            window.showToast?.("当前段落无法插入该内容，请重试");
            return;
        }
        activateParagraphContext(activeContextBlock);
        if (!activeContextBlock.querySelector(".rich-content-area")) return;
        if (command === "insert-table") window.insertRichTable?.(activeContextBlock);
        else window.insertRichImage?.(activeContextBlock);
        schedulePagination(command, 80);
    }

    function selectedTableBoundary(position = "after") {
        if (!activeTableWrapper || !document.body.classList.contains("pagination-table-context")) return null;
        const parts = logicalTableWrappers(activeTableWrapper);
        return position === "before" ? parts[0] : parts.at(-1);
    }

    function runParagraphCommand(command) {
        const adjacent = ["before-text", "before-rich", "after-text", "after-rich", "add-text", "add-rich"].includes(command);
        const boundary = adjacent ? selectedTableBoundary(command.startsWith("before") ? "before" : "after") : null;
        if (!boundary && (!activeContextBlock || !document.body.contains(activeContextBlock))) {
            hideContextDock();
            return;
        }
        const trigger = boundary || blockTextEditable(activeContextBlock);
        if (command === "insert-table" || command === "insert-image") {
            insertIntoActiveRichBlock(command);
            return;
        }
        if (command === "before-text") {
            window.addOuterText?.(trigger, "before");
        } else if (command === "before-rich") {
            window.addOuterRich?.(trigger, "before");
        } else if (command === "add-text" || command === "after-text") {
            window.addOuterText?.(trigger, "after");
        } else if (command === "add-rich" || command === "after-rich") {
            window.addOuterRich?.(trigger, "after");
        } else if (command === "delete-block") {
            const selector = activeContextBlock.classList.contains("rich-block")
                ? ".rich-block"
                : ".para-block";
            window.undoableRemove?.(activeContextBlock, selector);
            hideContextDock();
            schedulePagination("delete-block", 80);
            return;
        }
        schedulePagination(command, 80);
    }

    function positionViewportPopover(popover, anchor, options = {}) {
        if (!popover || !anchor) return;
        const padding = 10;
        const gap = 6;
        const ribbonBottom =
            document
                .querySelector(".office-ribbon")
                ?.getBoundingClientRect().bottom || 0;
        const minimumTop = Math.max(padding, Math.ceil(ribbonBottom) + 4);
        popover.hidden = false;
        popover.style.left = "0";
        popover.style.top = "0";
        const anchorRect = anchor.getBoundingClientRect();
        const rect = popover.getBoundingClientRect();
        const preferLeft = options.preferLeft === true;
        let left = preferLeft
            ? anchorRect.left - rect.width - gap
            : anchorRect.left;
        if (left + rect.width > innerWidth - padding) {
            left = Math.max(padding, anchorRect.right - rect.width);
        }
        if (left < padding) left = padding;
        const maximumTop = Math.max(
            minimumTop,
            innerHeight - padding - rect.height
        );
        let top = anchorRect.bottom + gap;
        if (top > maximumTop) top = anchorRect.top - rect.height - gap;
        top = Math.min(maximumTop, Math.max(minimumTop, top));
        popover.style.left = window.EditorGeometry.viewportPixels(Math.round(left));
        popover.style.top = window.EditorGeometry.viewportPixels(Math.round(top));
    }

    function hideBatchRowPopover() {
        if (batchRowPopover) batchRowPopover.hidden = true;
    }

    function ensureBatchRowPopover() {
        if (batchRowPopover) return batchRowPopover;
        batchRowPopover = document.createElement("div");
        batchRowPopover.id = "pagination-batch-row-popover";
        batchRowPopover.className = "office-batch-row-popover no-print";
        batchRowPopover.hidden = true;
        batchRowPopover.setAttribute("contenteditable", "false");
        batchRowPopover.innerHTML = `
            <div class="office-popover-title">插入行</div>
            <label class="office-batch-row-count">
                <span>行数</span>
                <input type="number" min="1" max="100" step="1" value="1" required data-batch-row-count>
            </label>
            <div class="office-batch-row-actions">
                <button type="button" data-batch-row-position="before"><span>↑</span>上方插入</button>
                <button type="button" data-batch-row-position="after"><span>↓</span>下方插入</button>
            </div>`;
        document.body.appendChild(batchRowPopover);
        batchRowPopover.addEventListener("mousedown", (event) => {
            event.stopPropagation();
        });
        batchRowPopover.addEventListener("click", (event) => {
            event.stopPropagation();
            const button = event.target.closest("[data-batch-row-position]");
            if (!button) return;
            const input = batchRowPopover.querySelector("[data-batch-row-count]");
            if (!input.reportValidity()) {
                input.focus();
                return;
            }
            const context = normalizeActiveLogicalTable();
            if (!context?.table || !context.cell) {
                hideBatchRowPopover();
                return;
            }
            captureStructuralViewport("table-batch-rows");
            const inserted = insertLogicalRows(
                context.table,
                context.cell,
                button.dataset.batchRowPosition,
                input.valueAsNumber
            );
            hideBatchRowPopover();
            if (!inserted) {
                cancelStructuralViewportRestore();
                return;
            }
            window.bakeTableWidths?.();
            window.recalcParaNumbers?.();
            window.setTimeout(syncTableContext, 0);
            schedulePagination("table-batch-rows", 20);
        });
        return batchRowPopover;
    }

    function openBatchRowPopover(anchor) {
        hideColorPalette();
        hideNumberingPalette();
        ensureSelectedTableCell();
        const context = normalizeActiveLogicalTable();
        if (!context?.table || !context.cell) return;
        const popover = ensureBatchRowPopover();
        const input = popover.querySelector("[data-batch-row-count]");
        if (input) {
            input.value = String(selectedLogicalRowCount(context.table));
        }
        positionViewportPopover(popover, anchor || context.cell);
        input?.focus({ preventScroll: true });
        input?.select();
    }

    function ensureSelectedTableCell() {
        const selectedCell =
            document.querySelector(
                ".editable-table-wrapper .editable-table .cell-selection-active"
            ) ||
            document.querySelector(
                ".editable-table-wrapper .editable-table .cell-selected"
            );
        if (selectedCell) {
            const selectedWrapper = selectedCell.closest(
                ".editable-table-wrapper"
            );
            const selectedLogicalId = logicalTableIdForNode(selectedCell);
            const activeLogicalId = activeTableWrapper?.isConnected
                ? ensureLogicalTableId(activeTableWrapper)
                : "";
            if (
                !activeTableWrapper?.isConnected ||
                selectedLogicalId !== activeLogicalId ||
                !activeTableCell?.isConnected
            ) {
                activeTableCell = selectedCell;
                activeTableWrapper = selectedWrapper;
            }
        }
        if (!activeTableWrapper?.isConnected) return null;
        let cell = activeCellInLogicalTable(activeTableWrapper);
        if (!cell) {
            cell =
                activeTableWrapper.querySelector(
                    ".editable-table td:focus, .editable-table th:focus"
                );
            if (cell) {
                applyLogicalRangeSelection(cell, cell, {
                    showToolbar: false,
                });
            }
        }
        if (cell) {
            activeTableCell = cell;
            activeTableWrapper = cell.closest(".editable-table-wrapper");
        }
        return cell;
    }

    function runTableCommand(command, options = {}) {
        if (!activeTableWrapper?.isConnected && !activeMatrixCell?.isConnected && !activeSipocCell?.isConnected) {
            hideContextDock();
            return;
        }
        ensureSelectedTableCell();
        if (command === "batch-rows") {
            openBatchRowPopover(options.anchor);
            return;
        }
        const context = normalizeActiveLogicalTable(command);
        if (!context?.table || !context.cell) return;
        const { table, cell, wrapper } = context;
        const priorWidths = tableColumnPercentages(table);
        const uid = activeTableUid();
        let changed = false;
        if (command !== "format") {
            captureStructuralViewport(`table-${command}`);
        }
        if (command === "row-before" || command === "row-after") {
            changed = insertLogicalRow(
                table,
                cell,
                command === "row-before" ? "before" : "after"
            );
        } else if (
            command === "column-before" ||
            command === "column-after"
        ) {
            changed = insertLogicalColumn(
                table,
                cell,
                command === "column-before" ? "before" : "after"
            );
        } else if (command === "delete-row") {
            changed = deleteLogicalRow(table, cell, context.row);
            lastSpanRowHit = null;
        } else if (command === "delete-column") {
            changed = deleteLogicalColumn(table, cell);
        } else if (command === "merge") {
            changed = mergeLogicalCells(table);
        } else if (command === "split") {
            changed = splitLogicalCell(table, cell);
        } else if (command === "clear-content") {
            const selected = Array.from(
                table.querySelectorAll("td.cell-selected, th.cell-selected")
            );
            const targets = selected.length ? selected : [cell];
            window.pushUndo?.();
            targets.forEach((target) => {
                target.innerHTML = "<br>";
            });
            changed = true;
        } else if (command === "format") {
            document.body.classList.add("pagination-format-toolbar-open");
            window.batchFormatCells?.(uid);
            document.body.classList.add("pagination-format-toolbar-open");
            window.setTimeout(() => {
                document.body.classList.add("pagination-format-toolbar-open");
                const bounds =
                    selectionToolbarBounds() ||
                    activeTableCell?.getBoundingClientRect?.();
                if (bounds) positionSelectionToolbar(bounds);
            }, 30);
        } else if (command === "delete-table") {
            window.undoableRemove?.(wrapper, ".editable-table-wrapper");
            activeTableCell = null;
            changed = true;
            hideContextDock();
        }
        if (changed) {
            refreshTableLogicalColumns(table);
            const count = buildTableGrid(table).columnCount;
            if (count === priorWidths.length) syncResizedLogicalTableFromTable(table, priorWidths);
            if (table.matches('.premium-matrix')) window.ensureMatrixRowControls?.(table, window._detectMatrixType?.(table));
            window.bakeTableWidths?.();
            window.recalcParaNumbers?.();
        }
        if (command !== "format" && command !== "delete-table") {
            hideSelectionToolbar();
        }
        if (command !== "delete-table") {
            window.setTimeout(() => {
                if (table.matches('.premium-matrix')) syncMatrixContext();
                else if (table.matches('.sipoc-table')) syncSipocContext();
                else syncTableContext();
            }, 0);
        }
        if (changed || (command === 'merge' && pendingMergeVerification?.tableId === context.logicalId)) schedulePagination(`table-${command}`, 20);
        else if (command !== "format") cancelStructuralViewportRestore();
    }

    function ensureSelectedSipocCell() {
        if (!activeSipocStep) return null;
        let cell = activeSipocStep.querySelector(".sipoc-table .cell-selected");
        if (!cell && activeSipocCell?.isConnected) cell = activeSipocCell;
        if (!cell) {
            cell = activeSipocStep.querySelector(".sipoc-table td, .sipoc-table th");
        }
        cell?.classList.add("cell-selected");
        activeSipocCell = cell;
        return cell;
    }

    function runMatrixCommand(command) {
        if (
            !activeMatrixWrapper ||
            !document.body.contains(activeMatrixWrapper) ||
            !activeMatrixCell?.isConnected
        ) {
            hideContextDock();
            return;
        }
        const structural = { 'matrix-row': 'row-after', 'matrix-row-after': 'row-after',
            'matrix-delete-row': 'delete-row', 'matrix-column-before': 'column-before',
            'matrix-column-after': 'column-after', 'matrix-delete-column': 'delete-column' };
        if (structural[command]) return runTableCommand(structural[command]);
        const wrapper = activeMatrixWrapper;
        const table =
            activeMatrixCell.closest(".premium-matrix") ||
            wrapper.querySelector(".premium-matrix");
        const type =
            window._detectMatrixType?.(activeMatrixCell) || "support";
        captureStructuralViewport(command);
        const actions = {
            "matrix-row": () => window.addMatrixRow?.(activeMatrixCell, type),
            "matrix-row-after": () =>
                window.insertMatrixRowAfter?.(activeMatrixCell, type),
            "matrix-delete-row": () =>
                window.smartDeleteRow?.(activeMatrixCell, type),
            "matrix-column-before": () =>
                window.matrixInsertColumn?.(activeMatrixCell, "before"),
            "matrix-column-after": () =>
                window.matrixInsertColumn?.(activeMatrixCell, "after"),
            "matrix-delete-column": () =>
                window.matrixDeleteColumn?.(activeMatrixCell),
            "matrix-before-text": () =>
                window.addOuterText?.(activeMatrixCell, "before"),
            "matrix-before-rich": () =>
                window.addOuterRich?.(activeMatrixCell, "before"),
            "matrix-after-text": () =>
                window.addOuterText?.(activeMatrixCell, "after"),
            "matrix-after-rich": () =>
                window.addOuterRich?.(activeMatrixCell, "after"),
        };
        const insertedBlock = actions[command]?.();
        window.setTimeout(() => {
            if (insertedBlock?.matches?.(".para-block, .rich-block")) {
                const logicalId = insertedBlock.dataset.paginationLogicalBlockId || "";
                const rebound = insertedBlock.isConnected
                    ? insertedBlock
                    : logicalId
                        ? document.querySelector(
                            `[data-pagination-logical-block-id="${CSS.escape(logicalId)}"]:not([data-pagination-continuation-fragment="true"])`
                        )
                        : null;
                if (rebound) {
                    activateParagraphContext(rebound);
                    return;
                }
            }
            if (!wrapper.isConnected) {
                hideContextDock();
                return;
            }
            if (!activeMatrixCell?.isConnected) {
                activeMatrixCell = table?.querySelector(
                    ".premium-matrix tbody td, .premium-matrix thead th"
                ) || table?.querySelector("tbody td, thead th");
            }
            if (activeMatrixCell) {
                activeMatrixCell.classList.add("cell-selected");
                syncMatrixContext();
                positionContextDock(activeMatrixCell);
            }
        }, 0);
        schedulePagination(command, 40);
    }

    function runSipocCommand(command) {
        if (!activeSipocStep || !document.body.contains(activeSipocStep)) {
            hideContextDock();
            return;
        }
        if (command === "sipoc-delete-row") {
            if (window.editorCanModifyDocument?.() === false) return;
            if (!activeSipocStep.contains(activeSipocCell) || !activeSipocCell?.closest(".sipoc-table > tbody")) {
                window.showToast?.("请先选中要删除的正文行");
                return;
            }
            return runTableCommand("delete-row");
        }
        ensureSelectedSipocCell();
        const structural = { 'sipoc-row': 'row-after', 'sipoc-column-before': 'column-before',
            'sipoc-column-after': 'column-after', 'sipoc-delete-column': 'delete-column' };
        if (structural[command]) return runTableCommand(structural[command]);
        captureStructuralViewport(command);
        const commands = {
            "sipoc-row": () => window.addSipocSubRow?.(activeSipocStep),
            "sipoc-column-before": () =>
                window.sipocInsertColumn?.(activeSipocStep, "before"),
            "sipoc-column-after": () =>
                window.sipocInsertColumn?.(activeSipocStep, "after"),
            "sipoc-delete-column": () =>
                window.sipocDeleteColumn?.(activeSipocStep),
            "sipoc-before-text": () =>
                window.addOuterText?.(activeSipocStep, "before"),
            "sipoc-before-rich": () =>
                window.addOuterRich?.(activeSipocStep, "before"),
            "sipoc-inner-text": () =>
                window.addInnerBlock?.(activeSipocStep, "text"),
            "sipoc-inner-rich": () =>
                window.addInnerBlock?.(activeSipocStep, "rich"),
            "sipoc-after-text": () =>
                window.addOuterText?.(activeSipocStep, "after"),
            "sipoc-after-rich": () =>
                window.addOuterRich?.(activeSipocStep, "after"),
            "sipoc-new-step": () =>
                window.addSipocRow?.(activeSipocStep, "after"),
            "sipoc-delete-step": () => {
                if (!window.confirm("确定要删除此 STEP 吗？")) return;
                window.undoableRemove?.(activeSipocStep, ".sipoc-step");
                hideContextDock();
            },
        };
        commands[command]?.();
        if (command !== "sipoc-delete-step") {
            window.setTimeout(syncSipocContext, 0);
        }
        schedulePagination(command, 80);
    }

    function officeRibbonMarkup(state) {
        return `
            <div class="office-titlebar">
                <div class="office-quick-access" role="group" aria-label="快速访问">
                    <button type="button" id="undo-btn" class="office-icon-button" data-office-action="undo" title="撤销 (Ctrl+Z)" aria-label="撤销">↶<span id="undo-count"></span></button>
                    <button type="button" id="redo-btn" class="office-icon-button" data-office-action="redo" title="重做 (Ctrl+Y)" aria-label="重做">↷</button>
                </div>
                <div class="office-document-identity">
                    <span class="office-app-mark" aria-hidden="true">FD</span>
                    <span class="office-document-name">${state.documentName}</span>
                    <span class="office-document-state">编辑中</span>
                    <span id="branch-indicator" class="office-branch">${state.branch}</span>
                </div>
                <div class="office-title-actions">
                    <button type="button" class="office-title-button" data-office-action="save-server">保存</button>
                    <button type="button" class="office-title-button is-primary" data-office-action="export-pdf">导出 PDF</button>
                    <button type="button" class="office-icon-button" data-office-action="ai" title="AI 助手" aria-label="AI 助手">✦</button>
                </div>
            </div>
            <div class="office-tabbar" role="tablist" aria-label="编辑功能区">
                <button type="button" class="office-tab" data-office-tab="file" role="tab">文件</button>
                <button type="button" class="office-tab is-active" data-office-tab="home" role="tab">开始</button>
                <button type="button" class="office-tab" data-office-tab="insert" role="tab">插入</button>
                <button type="button" class="office-tab" data-office-tab="layout" role="tab">布局</button>
                <button type="button" class="office-tab" data-office-tab="review" role="tab">审阅</button>
                <button type="button" class="office-tab" data-office-tab="view" role="tab">视图</button>
                <button type="button" class="office-tab is-contextual" data-office-tab="table" data-office-context-tab hidden role="tab">表格布局</button>
                <button type="button" class="office-tab is-contextual" data-office-tab="sipoc" data-office-context-tab hidden role="tab">SIPOC 工具</button>
                <span class="office-pagination-state" data-pagination-status-host></span>
            </div>
            <div class="office-panels">
                <section class="office-panel" data-office-panel="file" hidden>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <button type="button" id="save-server-btn-top" class="office-large-button" data-office-action="save-server"><span class="office-large-icon">▣</span><span>保存到服务器</span></button>
                            <button type="button" id="save-as-server-btn-top" class="office-large-button" data-office-action="save-as"><span class="office-large-icon">▤</span><span>另存为新文件</span></button>
                            <button type="button" id="start-revision-btn-top" class="office-large-button" data-office-action="start-revision" ${state.startRevisionHidden ? "hidden" : ""}><span class="office-large-icon">↻</span><span>发起修订</span></button>
                        </div>
                        <span class="office-group-label">保存</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-action="save-draft">暂存草稿</button>
                            <button type="button" class="top-ribbon-btn" data-office-action="save-branch">分支另存</button>
                            <button type="button" class="top-ribbon-btn" data-office-action="drafts">草稿箱</button>
                            <button type="button" id="admin-task-card-btn" class="top-ribbon-btn" data-office-action="task-card" ${state.taskCardHidden ? "hidden" : ""}>任务卡草稿</button>
                        </div>
                        <span class="office-group-label">版本</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-action="export-docx">导出 DOCX</button>
                            <button type="button" class="top-ribbon-btn" data-office-action="export-doc">导出 DOC</button>
                            <button type="button" class="top-ribbon-btn" data-office-action="export-json">导出 JSON</button>
                            <button type="button" class="top-ribbon-btn is-accent" data-office-action="export-pdf">导出 PDF</button>
                        </div>
                        <span class="office-group-label">导出</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-action="import-json">导入 JSON</button>
                            <button type="button" id="import-word-docx-btn" class="top-ribbon-btn" data-office-action="import-word">导入 Word</button>
                            <label class="office-field-label" for="document-access-level">共享范围</label>
                            <select id="document-access-level" class="top-ribbon-select">${state.accessOptions}</select>
                        </div>
                        <span class="office-group-label">导入与共享</span>
                    </div>
                </section>
                <section class="office-panel is-active" data-office-panel="home">
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-quick-grid">
                            <button type="button" class="office-icon-command" data-office-action="undo" title="撤销">↶</button>
                            <button type="button" class="office-icon-command" data-office-action="redo" title="重做">↷</button>
                            <button type="button" class="office-icon-command" data-office-action="update-toc" title="刷新目录">☷</button>
                        </div>
                        <span class="office-group-label">编辑</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group office-font-group">
                        <div class="office-group-tools">
                            <div class="office-control-row">
                                <select class="top-ribbon-select office-font-select" data-office-select="fontName" title="字体">
                                    <option value="" selected disabled>字体</option>
                                    <option value="SimSun">宋体</option>
                                    <option value="SimHei">黑体</option>
                                    <option value="Microsoft YaHei">微软雅黑</option>
                                    <option value="KaiTi">楷体</option>
                                    <option value="Arial">Arial</option>
                                </select>
                                <select class="top-ribbon-select office-size-select" data-office-select="fontSize" title="字号">
                                    <option value="" selected disabled>字号</option>
                                    <option value="1">六号</option>
                                    <option value="2">五号</option>
                                    <option value="3">小四</option>
                                    <option value="4">三号</option>
                                    <option value="5">二号</option>
                                    <option value="6">一号</option>
                                </select>
                            </div>
                            <div class="office-control-row">
                                <button type="button" class="office-format-button" data-office-action="format-bold" data-office-preserve-selection title="加粗"><strong>B</strong></button>
                                <button type="button" class="office-format-button" data-office-action="format-italic" data-office-preserve-selection title="斜体"><em>I</em></button>
                                <button type="button" class="office-format-button" data-office-action="format-underline" data-office-preserve-selection title="下划线"><u>U</u></button>
                                <button type="button" class="office-format-button" data-office-action="format-strikeThrough" data-office-preserve-selection title="删除线"><s>S</s></button>
                                <label class="office-color-button" title="文字颜色"><span>A</span><input type="color" value="#000000" data-office-color="text"></label>
                                <label class="office-color-button" title="单元格填充"><span>▨</span><input type="color" value="#fff2cc" data-office-color="fill"></label>
                            </div>
                        </div>
                        <span class="office-group-label">字体</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <div class="office-control-row">
                                <button type="button" class="office-format-button" data-office-action="format-justifyLeft" data-office-preserve-selection title="左对齐">≡</button>
                                <button type="button" class="office-format-button" data-office-action="format-justifyCenter" data-office-preserve-selection title="居中">☰</button>
                                <button type="button" class="office-format-button" data-office-action="format-justifyRight" data-office-preserve-selection title="右对齐">≣</button>
                                <button type="button" class="office-format-button" data-office-action="align-top" data-office-preserve-selection title="顶端对齐">↥</button>
                                <button type="button" class="office-format-button" data-office-action="align-middle" data-office-preserve-selection title="垂直居中">↕</button>
                                <button type="button" class="office-format-button" data-office-action="align-bottom" data-office-preserve-selection title="底端对齐">↧</button>
                            </div>
                            <div class="office-control-row office-level-row">
                                <button type="button" class="office-level-button" data-office-level="0">正文</button>
                                <button type="button" class="office-level-button" data-office-level="2">2.1</button>
                                <button type="button" class="office-level-button" data-office-level="3">2.1.1</button>
                                <button type="button" class="office-level-button" data-office-level="4">2.1.1.1</button>
                            </div>
                        </div>
                        <span class="office-group-label">段落</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-quick-grid">
                            <button type="button" class="office-icon-command" data-office-action="formula" title="插入公式">ƒx</button>
                            <button type="button" class="office-icon-command" data-office-action="comment-add" data-office-preserve-selection title="添加批注">□</button>
                            <button type="button" class="office-icon-command" data-office-action="ai" title="AI 助手">✦</button>
                        </div>
                        <span class="office-group-label">工具</span>
                    </div>
                </section>
                <section class="office-panel" data-office-panel="insert" hidden>
                    <div class="top-ribbon-group office-ribbon-group" id="insert-toolbar-group">
                        <div class="office-group-tools">
                            <select id="insert-module-type" class="top-ribbon-select">
                                ${state.moduleOptions}
                            </select>
                            <button type="button" id="insert-module-btn" class="top-ribbon-btn" data-office-action="insert-module">插入到当前模块下方</button>
                            <button type="button" id="flowchart-after-toc-btn" class="top-ribbon-btn" data-office-action="flowchart-after-toc">目录后插入流程图</button>
                        </div>
                        <span class="office-group-label">模块</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <button type="button" class="office-large-button" data-office-action="paragraph-table"><span class="office-large-icon">▦</span><span>表格</span></button>
                            <button type="button" class="office-large-button" data-office-action="paragraph-image"><span class="office-large-icon">▧</span><span>图片</span></button>
                            <button type="button" class="office-large-button" data-office-action="formula"><span class="office-large-icon">ƒx</span><span>公式</span></button>
                        </div>
                        <span class="office-group-label">内容</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-action="paragraph-add-text">纯文本段落</button>
                            <button type="button" class="top-ribbon-btn" data-office-action="paragraph-add-rich">富文本段落</button>
                        </div>
                        <span class="office-group-label">段落</span>
                    </div>
                </section>
                <section class="office-panel" data-office-panel="layout" hidden>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <button type="button" class="office-large-button" data-office-action="reflow"><span class="office-large-icon">▤</span><span>分页整理</span></button>
                            <button type="button" class="office-large-button" data-office-action="update-toc"><span class="office-large-icon">☷</span><span>生成目录</span></button>
                        </div>
                        <span class="office-group-label">页面</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <label class="top-ribbon-checkbox"><input type="checkbox" id="toc-show-sub-top">目录包含小标题</label>
                        </div>
                        <span class="office-group-label">目录选项</span>
                    </div>
                </section>
                <section class="office-panel" data-office-panel="review" hidden>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <button type="button" class="office-large-button" data-office-action="comment-add" data-office-preserve-selection><span class="office-large-icon">□</span><span>新建批注</span></button>
                            <button type="button" class="office-large-button" data-office-action="comment-list"><span class="office-large-icon">☰</span><span>批注列表</span></button>
                        </div>
                        <span class="office-group-label">批注</span>
                    </div>
                </section>
                <section class="office-panel" data-office-panel="view" hidden>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-action="reflow">分页视图</button>
                            <button type="button" class="top-ribbon-btn" data-office-action="update-toc">刷新目录</button>
                            <button type="button" class="top-ribbon-btn" data-office-action="drafts">版本历史</button>
                        </div>
                        <span class="office-group-label">文档视图</span>
                    </div>
                </section>
                <section class="office-panel office-context-panel" data-office-panel="table" hidden>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-table-meta" data-office-table-meta>请选择表格单元格</div>
                        <span class="office-group-label">表格</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-table-command="row-before">上方插入</button>
                            <button type="button" class="top-ribbon-btn" data-office-table-command="row-after">下方插入</button>
                            <button type="button" class="top-ribbon-btn is-danger" data-office-table-command="delete-row">删除行</button>
                        </div>
                        <span class="office-group-label">行</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-table-command="column-before">左侧插入</button>
                            <button type="button" class="top-ribbon-btn" data-office-table-command="column-after">右侧插入</button>
                            <button type="button" class="top-ribbon-btn is-danger" data-office-table-command="delete-column">删除列</button>
                        </div>
                        <span class="office-group-label">列</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <button type="button" class="office-large-button" data-office-table-command="merge"><span class="office-large-icon">⊞</span><span>合并单元格</span></button>
                            <button type="button" class="office-large-button" data-office-table-command="split"><span class="office-large-icon">⊟</span><span>拆分单元格</span></button>
                            <button type="button" class="office-large-button" data-office-table-command="format"><span class="office-large-icon">A</span><span>单元格格式</span></button>
                        </div>
                        <span class="office-group-label">合并与格式</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools">
                            <button type="button" class="top-ribbon-btn is-danger" data-office-table-command="delete-table">删除表格</button>
                        </div>
                        <span class="office-group-label">表格操作</span>
                    </div>
                </section>
                <section class="office-panel office-context-panel" data-office-panel="sipoc" hidden>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-table-meta" data-office-sipoc-meta>SIPOC 表格</div>
                        <span class="office-group-label">当前步骤</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-row">增加一行</button>
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-column-before">左侧插列</button>
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-column-after">右侧插列</button>
                            <button type="button" class="top-ribbon-btn is-danger" data-office-sipoc-command="sipoc-delete-column">删除列</button>
                        </div>
                        <span class="office-group-label">表格</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-before-text">前置纯文本</button>
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-before-rich">前置富文本</button>
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-after-text">后置纯文本</button>
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-after-rich">后置富文本</button>
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-inner-text">步骤内纯文本</button>
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-inner-rich">步骤内富文本</button>
                        </div>
                        <span class="office-group-label">内容</span>
                    </div>
                    <div class="top-ribbon-group office-ribbon-group">
                        <div class="office-group-tools office-compact-grid">
                            <button type="button" class="top-ribbon-btn" data-office-sipoc-command="sipoc-new-step">新增 STEP</button>
                            <button type="button" class="top-ribbon-btn is-danger" data-office-sipoc-command="sipoc-delete-step">删除 STEP</button>
                        </div>
                        <span class="office-group-label">步骤</span>
                    </div>
                </section>
            </div>`;
    }

    function escapeOfficeMarkup(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    const OFFICE_FONT_CHOICES = [
        ["SimSun", "宋体"],
        ["SimHei", "黑体"],
        ["Microsoft YaHei", "微软雅黑"],
        ["KaiTi", "楷体"],
        ["Arial", "Arial"],
    ];
    const OFFICE_SIZE_CHOICES = [
        ["1", "六号", "8pt"],
        ["2", "五号", "10.5pt"],
        ["3", "小四", "12pt标准"],
        ["4", "三号", "16pt"],
        ["5", "二号", "22pt"],
        ["6", "一号", "26pt"],
        ["7", "初号", "42pt"],
    ];
    const OFFICE_SIZE_POINTS = new Map([
        ["1", 8],
        ["2", 10.5],
        ["3", 12],
        ["4", 16],
        ["5", 22],
        ["6", 26],
        ["7", 42],
    ]);
    const OFFICE_FONT_STACKS = new Map([
        ["SimSun", '"SimSun", "宋体", "Songti SC", STSong, serif'],
        ["SimHei", '"SimHei", "黑体", "Heiti SC", STHeiti, sans-serif'],
        [
            "Microsoft YaHei",
            '"Microsoft YaHei", "微软雅黑", "PingFang SC", sans-serif',
        ],
        ["KaiTi", '"KaiTi", "楷体", "Kaiti SC", STKaiti, serif'],
        ["Arial", 'Arial, sans-serif'],
    ]);

    const relaxedFontName = "PingFang Relaxed SC";
    const defaultDocumentFont = 'var(--file-platform-font-prefix,) "SimSun", "宋体", serif';

    async function enableInstalledWindowsFont() {
        if (document.documentElement.dataset.platformOs !== "windows") return;
        try {
            // A family absent from the FontFaceSet can still pass fonts.check().
            await new FontFace(relaxedFontName, 'local("PingFangRelaxedSC-Regular"), local("PingFang Relaxed SC Regular")').load();
        } catch {
            return;
        }
        OFFICE_FONT_STACKS.set(relaxedFontName, defaultDocumentFont);
        for (const select of document.querySelectorAll('[data-office-select="fontName"], [data-mini-select="fontName"]')) {
            select.add(new Option("开苹方", relaxedFontName), select.options[1]);
        }
        syncFormattingControls();
    }

    function officeChoiceOptions(choices, showDetails = false) {
        return choices
            .map(([value, label, details]) => {
                const text =
                    showDetails && details ? `${label} (${details})` : label;
                return `<option value="${escapeOfficeMarkup(value)}">${escapeOfficeMarkup(text)}</option>`;
            })
            .join("");
    }

    function editableRangeFromSelection() {
        return captureEditableRange();
    }

    function officeFontStack(value) {
        return OFFICE_FONT_STACKS.get(String(value)) || String(value || "");
    }

    function markExplicitTypography(element) {
        if (!element?.setAttribute) return;
        element.setAttribute(EXPLICIT_TYPOGRAPHY_ATTRIBUTE, "true");
    }

    function selectedTextSegments(range) {
        const root = document.getElementById("document-wrapper");
        if (!range || !root || range.collapsed) return [];
        const segments = [];
        const walker = document.createTreeWalker(
            root,
            NodeFilter.SHOW_TEXT,
            {
                acceptNode(node) {
                    if (!node.nodeValue?.length) return NodeFilter.FILTER_REJECT;
                    if (node.parentElement?.closest?.(".math-formula, .no-print")) {
                        return NodeFilter.FILTER_REJECT;
                    }
                    if (
                        !node.parentElement?.closest?.(
                            "#document-wrapper [contenteditable='true']"
                        )
                    ) {
                        return NodeFilter.FILTER_REJECT;
                    }
                    try {
                        return range.intersectsNode(node)
                            ? NodeFilter.FILTER_ACCEPT
                            : NodeFilter.FILTER_REJECT;
                    } catch (_) {
                        return NodeFilter.FILTER_REJECT;
                    }
                },
            }
        );
        while (walker.nextNode()) {
            const node = walker.currentNode;
            const start =
                node === range.startContainer
                    ? range.startOffset
                    : 0;
            const end =
                node === range.endContainer
                    ? range.endOffset
                    : node.nodeValue.length;
            if (end > start) segments.push({ node, start, end });
        }
        return segments;
    }

    function rangeInsideDocument(range) {
        if (!range || range.collapsed || !range.startContainer?.isConnected) {
            return false;
        }
        const common =
            range.commonAncestorContainer.nodeType === Node.TEXT_NODE
                ? range.commonAncestorContainer.parentElement
                : range.commonAncestorContainer;
        return Boolean(common?.closest?.("#document-wrapper"));
    }

    function editableRootForNode(node) {
        const element =
            node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
        return (
            element?.closest?.(
                "#document-wrapper [contenteditable='true']"
            ) || null
        );
    }

    function rangeInsideEditableDocument(range) {
        if (!rangeInsideDocument(range)) return false;
        return Boolean(
            editableRootForNode(range.startContainer) &&
                editableRootForNode(range.endContainer)
        );
    }

    function editableRootsForRange(range) {
        const roots = new Set();
        selectedTextSegments(range).forEach(({ node }) => {
            const editable = editableRootForNode(node);
            if (editable) roots.add(editable);
        });
        [range?.startContainer, range?.endContainer].forEach((node) => {
            const editable = editableRootForNode(node);
            if (editable) roots.add(editable);
        });
        return Array.from(roots).sort((left, right) =>
            left.compareDocumentPosition(right) &
            Node.DOCUMENT_POSITION_FOLLOWING
                ? -1
                : 1
        );
    }

    function formattingRangeFromMarkers(token) {
        if (!token) return null;
        const selector = `[data-pagination-format-selection-marker="${CSS.escape(
            token
        )}"]`;
        const markers = Array.from(document.querySelectorAll(selector));
        const start = markers.find(
            (element) =>
                element.dataset.paginationFormatSelectionEdge === "start"
        );
        const end = markers.find(
            (element) =>
                element.dataset.paginationFormatSelectionEdge === "end"
        );
        if (!start?.isConnected || !end?.isConnected) return null;
        const range = document.createRange();
        range.setStartAfter(start);
        range.setEndBefore(end);
        return range;
    }

    function runFormatCommandAcrossEditableRoots(range, command, value = null) {
        const roots = editableRootsForRange(range);
        if (roots.length < 2) {
            return runFormatCommandOnRange(range, command, value);
        }
        const alignment = alignmentValue(command);
        if (alignment) {
            roots.forEach((editable) => {
                editable.style.textAlign = alignment;
            });
            return true;
        }
        if (command === "fontName" || command === "fontSize") {
            return applyFontFormatToRange(range, command, value);
        }
        const markerToken = insertFormattingSelectionMarkers();
        const markedRange = formattingRangeFromMarkers(markerToken);
        const segments = selectedTextSegments(markedRange);
        let applied = false;
        [...segments].reverse().forEach(({ node, start, end }) => {
            if (!node.isConnected || end <= start) return;
            const segmentRange = document.createRange();
            segmentRange.setStart(node, start);
            segmentRange.setEnd(node, end);
            applied =
                runFormatCommandOnRange(segmentRange, command, value) || applied;
        });
        restoreFormattingSelectionFromMarkers(markerToken);
        return applied;
    }

    function insertFormattingSelectionMarkers() {
        if (window.isCommentEditing?.()) return "";
        const selection = window.getSelection();
        const live = selection?.rangeCount ? selection.getRangeAt(0) : null;
        if (live?.collapsed && editableRootForNode(live.startContainer)) return "";
        const range = rangeInsideDocument(live) ? live : savedEditableRange;
        if (!rangeInsideDocument(range)) return "";
        formattingSelectionMarkerSequence += 1;
        const token = `format-selection-${formattingSelectionMarkerSequence}`;
        const marker = (edge) => {
            const element = document.createElement("span");
            element.hidden = true;
            element.contentEditable = "false";
            element.dataset.paginationFormatSelectionMarker = token;
            element.dataset.paginationFormatSelectionEdge = edge;
            return element;
        };
        const end = marker("end");
        const start = marker("start");
        const endRange = range.cloneRange();
        endRange.collapse(false);
        endRange.insertNode(end);
        const startRange = range.cloneRange();
        startRange.collapse(true);
        startRange.insertNode(start);
        return token;
    }

    function restoreFormattingSelectionFromMarkers(token) {
        if (!token) return false;
        const selector = `[data-pagination-format-selection-marker="${CSS.escape(
            token
        )}"]`;
        const markers = Array.from(document.querySelectorAll(selector));
        const start = markers.find(
            (element) =>
                element.dataset.paginationFormatSelectionEdge === "start"
        );
        const end = [...markers]
            .reverse()
            .find(
                (element) =>
                    element.dataset.paginationFormatSelectionEdge === "end"
            );
        if (!start?.isConnected || !end?.isConnected) {
            markers.forEach((element) => element.remove());
            return false;
        }
        const range = document.createRange();
        range.setStartAfter(start);
        range.setEndBefore(end);
        start.remove();
        end.remove();
        markers.forEach((element) => element.remove());
        if (range.collapsed) return false;
        // Layout can finish while a user is typing a new comment/reply/edit.
        // Remove transient markers, but never restore a body selection then.
        if (window.isCommentEditing?.()) return false;
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        savedEditableRange = range.cloneRange();
        window.requestAnimationFrame(() => {
            positionSelectionToolbar();
            syncFormattingControls();
        });
        return true;
    }

    function applyFontFormatToRange(range, command, value) {
        const segments = selectedTextSegments(range);
        if (!segments.length) return false;
        const wrappers = [];
        [...segments].reverse().forEach(({ node, start, end }) => {
            let selectedNode = node;
            if (end < selectedNode.nodeValue.length) {
                selectedNode.splitText(end);
            }
            if (start > 0) selectedNode = selectedNode.splitText(start);
            const parent = selectedNode.parentElement;
            const meaningfulParentChildren = Array.from(
                parent?.childNodes || []
            ).filter(
                (node) =>
                    node.nodeType !== Node.TEXT_NODE ||
                    Boolean(node.textContent)
            );
            const canReuseParent =
                parent?.tagName === "SPAN" &&
                meaningfulParentChildren.length === 1 &&
                meaningfulParentChildren[0] === selectedNode &&
                !parent.closest(".math-formula, .no-print");
            const wrapper = canReuseParent
                ? parent
                : document.createElement("span");
            if (!canReuseParent && parent) {
                const current = getComputedStyle(parent);
                // A size-only edit must not persist a Windows display preference into a shared file.
                wrapper.style.fontFamily = current.fontFamily.startsWith('"' + relaxedFontName + '",')
                    ? "inherit" : current.fontFamily;
                wrapper.style.fontSize = current.fontSize;
            }
            if (command === "fontName") {
                wrapper.style.fontFamily = officeFontStack(value);
            } else {
                const points = OFFICE_SIZE_POINTS.get(String(value));
                if (!points) return;
                wrapper.style.fontSize = `${points}pt`;
            }
            markExplicitTypography(wrapper);
            if (!canReuseParent) {
                selectedNode.parentNode.insertBefore(wrapper, selectedNode);
                wrapper.appendChild(selectedNode);
            }
            wrappers.push(wrapper);
        });
        if (!wrappers.length) return false;
        wrappers.sort((left, right) =>
            left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING
                ? -1
                : 1
        );
        const firstText = wrappers[0].firstChild;
        const lastText = wrappers[wrappers.length - 1].lastChild;
        const nextRange = document.createRange();
        nextRange.setStart(firstText, 0);
        nextRange.setEnd(lastText, lastText.nodeValue?.length || 0);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(nextRange);
        savedEditableRange = nextRange.cloneRange();
        return true;
    }

    function runFormatCommandOnRange(range, command, value = null) {
        if (!range) return false;
        if (command === "fontName" || command === "fontSize") {
            return applyFontFormatToRange(range, command, value);
        }
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range.cloneRange());
        document.execCommand("styleWithCSS", false, false);
        const applied = document.execCommand(command, false, value);
        if (command === "hiliteColor" && applied && selection?.rangeCount) {
            // The native command splits runs at both selection boundaries.
            // Preserve print metadata on those runs without changing their neighbors' colors.
            const changed = selection.getRangeAt(0);
            const node = changed.commonAncestorContainer;
            const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
            const editable = element.closest?.('[contenteditable="true"]');
            editable?.querySelectorAll(':is(span, font)[style*="background-color"], [data-text-highlight]').forEach(span => {
                if (!changed.intersectsNode(span)) return;
                const color = span.style.backgroundColor;
                if (color && color !== "transparent" && color !== "rgba(0, 0, 0, 0)") {
                    span.style.setProperty("background-color", color, "important");
                    span.dataset.textHighlight = color;
                } else {
                    delete span.dataset.textHighlight;
                }
            });
        }
        return applied;
    }

    function alignmentValue(command) {
        return {
            justifyLeft: "left",
            justifyCenter: "center",
            justifyRight: "right",
            justifyFull: "justify",
        }[command];
    }

    function applyFormatToWholeElement(element, command, value = null) {
        if (!element) return false;
        const alignment = alignmentValue(command);
        if (alignment) {
            element.style.textAlign = alignment;
            return true;
        }
        if (command === "fontName") {
            [element, ...element.querySelectorAll("*")]
                .filter(
                    (node) =>
                        !node.closest?.(".math-formula, .no-print")
                )
                .forEach((node) => {
                      if (node.matches?.("font[face]")) {
                          node.removeAttribute("face");
                      }
                      node.style.fontFamily = officeFontStack(value);
                      markExplicitTypography(node);
                  });
            return true;
        }
        if (command === "fontSize") {
            const points = OFFICE_SIZE_POINTS.get(String(value));
            if (!points) return false;
            [element, ...element.querySelectorAll("*")]
                .filter(
                    (node) =>
                        !node.closest?.(".math-formula, .no-print")
                )
                .forEach((node) => {
                      if (node.matches?.("font[size]")) {
                          node.removeAttribute("size");
                      }
                      node.style.fontSize = `${points}pt`;
                      markExplicitTypography(node);
                  });
            return true;
        }
        const range = document.createRange();
        range.selectNodeContents(element);
        const applied = runFormatCommandOnRange(range, command, value);
        if (!element.textContent?.trim()) {
            if (command === "fontName") {
                element.style.fontFamily = value;
            } else if (command === "fontSize") {
                const points = OFFICE_SIZE_POINTS.get(String(value));
                if (points) element.style.fontSize = `${points}pt`;
            }
        }
        return applied;
    }

    function selectionTextNodes(range, limit = 500) {
        if (!range) return [];
        const root = document.getElementById("document-wrapper");
        if (!root) return [];
        const nodes = [];
        const ancestor = range.commonAncestorContainer;
        const scope = ancestor && root.contains(ancestor) ? ancestor : root;
        const acceptNode = (node) => {
            if (!node.textContent?.trim()) return NodeFilter.FILTER_REJECT;
            if (node.parentElement?.closest?.(".math-formula, .no-print")) return NodeFilter.FILTER_REJECT;
            try {
                return range.intersectsNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
            } catch (_) {
                return NodeFilter.FILTER_REJECT;
            }
        };
        // TreeWalker.nextNode() excludes its root, so retain single-text ranges.
        if (scope.nodeType === Node.TEXT_NODE) {
            if (limit > 0 && acceptNode(scope) === NodeFilter.FILTER_ACCEPT && scope.parentElement) nodes.push(scope.parentElement);
            return nodes;
        }
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, { acceptNode });
        while (nodes.length < limit && walker.nextNode()) {
            nodes.push(walker.currentNode.parentElement);
        }
        return nodes.filter(Boolean);
    }

    function formattingStateElements() {
        const paragraphTargets = selectedParagraphEditables();
        if (paragraphTargets.length) {
            return paragraphTargets.flatMap((target) => {
                const range = document.createRange();
                range.selectNodeContents(target);
                const nodes = selectionTextNodes(range, 120);
                return nodes.length ? nodes : [target];
            });
        }
        const cells = Array.from(
            document.querySelectorAll("#document-wrapper .cell-selected")
        );
        const live = editableRangeFromSelection() || savedEditableRange;
        if (live && cells.length <= 1) {
            const nodes = selectionTextNodes(live);
            if (nodes.length) return nodes;
            const container =
                live.startContainer.nodeType === Node.TEXT_NODE
                    ? live.startContainer.parentElement
                    : live.startContainer;
            return container instanceof Element ? [container] : [];
        }
        if (cells.length) {
            return cells.flatMap((cell) => {
                const range = document.createRange();
                range.selectNodeContents(cell);
                const nodes = selectionTextNodes(range, 120);
                return nodes.length ? nodes : [cell];
            });
        }
        if (!live) return [];
        const nodes = selectionTextNodes(live);
        if (nodes.length) return nodes;
        const container =
            live.startContainer.nodeType === Node.TEXT_NODE
                ? live.startContainer.parentElement
                : live.startContainer;
        return container instanceof Element ? [container] : [];
    }

    function normalizeOfficeFontFamily(value) {
        const font = String(value || "").toLowerCase();
        if (OFFICE_FONT_STACKS.has(relaxedFontName) && font.startsWith('"' + relaxedFontName.toLowerCase() + '"')) return relaxedFontName;
        if (/simsun|宋体|songti/.test(font)) return "SimSun";
        if (/simhei|黑体/.test(font)) return "SimHei";
        if (/microsoft yahei|微软雅黑/.test(font)) return "Microsoft YaHei";
        if (/kaiti|楷体/.test(font)) return "KaiTi";
        if (/arial/.test(font)) return "Arial";
        return "";
    }

    function normalizeOfficeFontSize(value) {
        const pixels = Number.parseFloat(value);
        if (!Number.isFinite(pixels)) return "";
        let best = "";
        let distance = Number.POSITIVE_INFINITY;
        OFFICE_SIZE_POINTS.forEach((points, id) => {
            const candidate = (points * 96) / 72;
            const delta = Math.abs(candidate - pixels);
            if (delta < distance) {
                best = id;
                distance = delta;
            }
        });
        return distance <= 1.1 ? best : "";
    }

    function setFormattingSelectState(select, value, mixed, mixedLabel) {
        const stateOptions = Array.from(select.querySelectorAll("[data-format-state-option]"));
        if (mixed) {
            let option = stateOptions.shift();
            stateOptions.forEach((extra) => extra.remove());
            if (!option) {
                option = document.createElement("option");
                option.dataset.formatStateOption = "true";
            }
            if (option.value !== "__mixed__") option.value = "__mixed__";
            if (!option.disabled) option.disabled = true;
            if (select.firstChild !== option) select.insertBefore(option, select.firstChild);
            if (option.textContent !== mixedLabel) option.textContent = mixedLabel;
            if (select.value !== "__mixed__") select.value = "__mixed__";
            return;
        }
        stateOptions.forEach((option) => option.remove());
        if (value && select.querySelector(`option[value="${CSS.escape(value)}"]`)) {
            if (select.value !== value) select.value = value;
            return;
        }
        if (select.selectedIndex !== 0) select.selectedIndex = 0;
    }

    function syncFormattingControls() {
        const active = document.activeElement;
        if (
            active?.matches?.(
                "[data-office-select], [data-mini-select]"
            )
        ) {
            return;
        }
        const elements = new Set(formattingStateElements());
        const families = new Set();
        const sizes = new Set();
        elements.forEach((element) => {
            const computed = getComputedStyle(element);
            families.add(normalizeOfficeFontFamily(computed.fontFamily));
            sizes.add(normalizeOfficeFontSize(computed.fontSize));
        });
        families.delete("");
        sizes.delete("");
        const holdActive = performance.now() < formattingControlHold.expiresAt;
        const family = holdActive && formattingControlHold.fontName
            ? formattingControlHold.fontName
            : families.size === 1
              ? Array.from(families)[0]
              : "";
        const size = holdActive && formattingControlHold.fontSize
            ? formattingControlHold.fontSize
            : sizes.size === 1
              ? Array.from(sizes)[0]
              : "";
        document
            .querySelectorAll(
                '[data-office-select="fontName"], [data-mini-select="fontName"]'
            )
            .forEach((select) =>
                setFormattingSelectState(
                    select,
                    family,
                    families.size > 1,
                    "多种字体"
                )
            );
        document
            .querySelectorAll(
                '[data-office-select="fontSize"], [data-mini-select="fontSize"]'
            )
            .forEach((select) =>
                setFormattingSelectState(
                    select,
                    size,
                    sizes.size > 1,
                    "多种字号"
                )
            );
    }

    function withParagraphSelectionHidden(callback) {
        const snapshots = paragraphBlocks().map((block) => ({
            block,
            id: block.getAttribute(PARAGRAPH_SELECTION_ATTRIBUTE),
            classes: PARAGRAPH_SELECTION_DECORATION_CLASSES.filter(
                (className) => block.classList.contains(className)
            ),
        }));
        snapshots.forEach(({ block }) => {
            block.classList.remove(...PARAGRAPH_SELECTION_DECORATION_CLASSES);
            block.removeAttribute(PARAGRAPH_SELECTION_ATTRIBUTE);
        });
        try {
            return callback();
        } finally {
            snapshots.forEach(({ block, id, classes }) => {
                if (!block.isConnected) return;
                if (id) block.setAttribute(PARAGRAPH_SELECTION_ATTRIBUTE, id);
                if (classes.length) block.classList.add(...classes);
            });
        }
    }

    function runUnifiedFormattingMutation(command, callback) {
        const previousCommand = activeUnifiedFormattingCommand;
        activeUnifiedFormattingCommand = String(command || "");
        try {
            return callback();
        } finally {
            activeUnifiedFormattingCommand = previousCommand;
            structuralMutationGuardUntil = Math.max(
                structuralMutationGuardUntil,
                Date.now() + 500
            );
            paginationMutationObserver?.takeRecords();
        }
    }

    function settleUnifiedFormatting(command) {
        const reason = `format-${command}`;
        if (!formatCommandChangesLayout(command)) {
            document.documentElement.dataset.paginationInlineFormat =
                `${command}:${Date.now()}`;
            return;
        }
        captureStructuralViewport(reason, { current: true });
        schedulePagination(reason, 100);
    }

    function installUnifiedFormatting() {
        if (window.formatText?.paginationUnifiedFormatting === VERSION) {
            unifiedFormattingCommand = window.formatText;
            return;
        }
        const originalPushUndo = window.pushUndo;
        if (
            typeof originalPushUndo === "function" &&
            !originalPushUndo.paginationParagraphSelectionSafe
        ) {
            const wrappedPushUndo = function (...args) {
                return withParagraphSelectionHidden(() =>
                    originalPushUndo.apply(this, args)
                );
            };
            wrappedPushUndo.paginationParagraphSelectionSafe = true;
            window.pushUndo = wrappedPushUndo;
        }
        ["undo", "redo"].forEach((name) => {
            const original = window[name];
            if (typeof original !== "function" || original.paginationParagraphSafe) {
                return;
            }
            const wrapped = function (...args) {
                clearParagraphSelection();
                return original.apply(this, args);
            };
            wrapped.paginationParagraphSafe = true;
            window[name] = wrapped;
        });

        const unifiedFormatText = function (command, value = null) {
            if (window.isCommentEditing?.()) {
                window.showToast?.('请先收起批注，再修改正文格式');
                return false;
            }
            if (command === "fontName" || command === "fontSize") {
                formattingControlHold[command] = String(value || "");
                formattingControlHold.expiresAt = performance.now() + 1200;
                window.setTimeout(() => {
                    if (performance.now() >= formattingControlHold.expiresAt) {
                        syncFormattingControls();
                    }
                }, 1250);
            }
            const paragraphTargets = selectedParagraphEditables();
            const selectedCells = Array.from(
                document.querySelectorAll("#document-wrapper .cell-selected")
            );
            let nativeRange = editableRangeFromSelection();
            const cellBatch = selectedCells.length > 1;
            if (!paragraphTargets.length && !cellBatch && !nativeRange) {
                restoreEditableRange();
                nativeRange = editableRangeFromSelection();
            }

            if (paragraphTargets.length || cellBatch) {
                window.pushUndo?.();
                const targets = paragraphTargets.length
                    ? paragraphTargets
                    : selectedCells;
                runUnifiedFormattingMutation(command, () => {
                    targets.forEach((target) =>
                        applyFormatToWholeElement(target, command, value)
                    );
                    window.getSelection()?.removeAllRanges();
                });
                syncParagraphSelectionDecorations();
                settleUnifiedFormatting(command);
                window.requestAnimationFrame(() => {
                    positionSelectionToolbar(selectionToolbarBounds());
                    syncFormattingControls();
                });
                return true;
            }

            if (nativeRange) {
                window.pushUndo?.();
                const applied = runUnifiedFormattingMutation(
                    command,
                    () => runFormatCommandAcrossEditableRoots(
                        nativeRange,
                        command,
                        value
                    )
                );
                savedEditableRange = captureEditableRange() || nativeRange;
                settleUnifiedFormatting(command);
                window.requestAnimationFrame(() => {
                    positionSelectionToolbar();
                    syncFormattingControls();
                });
                return applied;
            }

            if (selectedCells.length) {
                window.pushUndo?.();
                runUnifiedFormattingMutation(command, () => {
                    selectedCells.forEach((cell) =>
                        applyFormatToWholeElement(cell, command, value)
                    );
                });
                settleUnifiedFormatting(command);
                window.requestAnimationFrame(syncFormattingControls);
                return true;
            }
            // Apply a typing style at the current caret. The legacy handler
            // also remembers mouse selections and can resurrect an older one.
            if (!captureEditableRange(true)?.collapsed) return false;
            document.execCommand("styleWithCSS", false, false);
            return document.execCommand(command, false, value);
        };
        unifiedFormatText.paginationUnifiedFormatting = VERSION;
        unifiedFormattingCommand = unifiedFormatText;
        window.formatText = unifiedFormatText;
        window.syncFormattingControls = syncFormattingControls;
    }

    function executeUnifiedFormatting(command, value = null) {
        if (typeof unifiedFormattingCommand !== "function") {
            installUnifiedFormatting();
        }
        return typeof unifiedFormattingCommand === "function"
            ? unifiedFormattingCommand(command, value)
            : false;
    }

    const OFFICE_ICON_PATHS = {
        "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
        redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
        save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>',
        copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
        revision: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
        archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v13h16V8"/><path d="M10 12h4"/>',
        recovery: '<path d="M4 13v7h16v-7"/><path d="M4 16h4l2 2h4l2-2h4"/><path d="M7 9a5 5 0 1 1 5 5"/><path d="M7 4v5h5"/>',
        branch: '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
        users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
        history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
        module: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
        table: '<path d="M12 3v18"/><path d="M3 9h18"/><path d="M3 15h18"/><rect width="18" height="18" x="3" y="3" rx="1"/>',
        image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
        formula: '<path d="M18 7V4H6l6 8-6 8h12v-3"/>',
        flowchart: '<rect width="6" height="6" x="3" y="3" rx="1"/><rect width="6" height="6" x="15" y="15" rx="1"/><path d="M9 6h4a4 4 0 0 1 4 4v5"/><path d="m14 12 3 3 3-3"/>',
        "text-before": '<path d="M4 6h16"/><path d="M12 20V9"/><path d="m8 13 4-4 4 4"/>',
        "text-after": '<path d="M4 18h16"/><path d="M12 4v11"/><path d="m8 11 4 4 4-4"/>',
        "rich-before": '<path d="M4 6h16"/><path d="M7 11h10"/><path d="M7 15h7"/><path d="m18 12 3 3-3 3"/>',
        "rich-after": '<path d="M4 18h16"/><path d="M7 5h10"/><path d="M7 9h7"/><path d="m18 6 3 3-3 3"/>',
        "align-left": '<path d="M4 6h16M4 12h10M4 18h16"/>',
        "align-center": '<path d="M4 6h16M7 12h10M5 18h14"/>',
        "align-right": '<path d="M4 6h16M10 12h10M4 18h16"/>',
        "align-middle": '<path d="M4 4h16M4 20h16"/><rect x="7" y="8" width="10" height="8" rx="1"/>',
        numbering: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-1.5 2-3 0-.6-.4-1-1-1H4"/>',
        comment: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/><path d="M8 9h8M8 13h5"/>',
        comments: '<path d="M8 19H5l-3 3V8a4 4 0 0 1 4-4h8"/><path d="M22 15a4 4 0 0 1-4 4h-5l-4 3V10a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4z"/>',
        toc: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3" cy="6" r="1"/><circle cx="3" cy="12" r="1"/><circle cx="3" cy="18" r="1"/>',
        reflow: '<path d="M20 7h-9a4 4 0 0 0 0 8h10"/><path d="m17 3 4 4-4 4"/><path d="m7 13-4 4 4 4"/>',
        sparkles: '<path d="m12 3-1.4 3.6L7 8l3.6 1.4L12 13l1.4-3.6L17 8l-3.6-1.4Z"/><path d="m19 14-.8 2.2L16 17l2.2.8L19 20l.8-2.2L22 17l-2.2-.8Z"/><path d="m5 2-.6 1.4L3 4l1.4.6L5 6l.6-1.4L7 4l-1.4-.6Z"/>',
        upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M20 15v5H4v-5"/>',
        download: '<path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M20 20H4"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16h16V8Z"/><path d="M14 2v6h6"/>',
        braces: '<path d="M8 3H6a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h2"/><path d="M16 3h2a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-2"/>',
        rows: '<rect width="18" height="18" x="3" y="3" rx="1"/><path d="M3 9h18M3 15h18"/>',
        columns: '<rect width="18" height="18" x="3" y="3" rx="1"/><path d="M9 3v18M15 3v18"/>',
        merge: '<path d="M8 7 3 12l5 5"/><path d="M16 7l5 5-5 5"/><path d="M3 12h18"/>',
        split: '<path d="M12 3v18"/><path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/>',
        eraser: '<path d="m7 21-4-4 11-11 4 4Z"/><path d="m14 6 4-4 4 4-4 4"/><path d="M5 19h16"/>',
        wrench: '<path d="M14.7 6.3a4 4 0 0 0-5-5l2.1 2.1-2.8 2.8-2.1-2.1a4 4 0 0 0 5 5L20 17.2a2 2 0 0 1-2.8 2.8Z"/>',
    };

    function officeIcon(name) {
        const paths = OFFICE_ICON_PATHS[name] || OFFICE_ICON_PATHS.file;
        return `<svg class="office-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
    }

    function officeLabeledButton({
        action = "",
        icon = "file",
        label = "",
        id = "",
        className = "",
        attributes = "",
        hidden = false,
        title = label,
    }) {
        return `<button type="button"${id ? ` id="${id}"` : ""} class="office-command-button office-command-labeled ${className}"${action ? ` data-office-action="${action}"` : ""}${hidden ? " hidden" : ""}${attributes ? ` ${attributes}` : ""} title="${escapeOfficeMarkup(title)}">${officeIcon(icon)}<span>${escapeOfficeMarkup(label)}</span></button>`;
    }

    function compactOfficeRibbonMarkup(state) {
        const scrollButton = (direction, label) =>
            `<button type="button" class="office-scroll-control" data-tool-scroll="${direction}" aria-label="${label}" title="${label}" aria-controls="office-commandbar-tools" hidden>${officeIcon("arrow-left")}</button>`;
        return `
            <div class="office-commandbar">
                <span id="branch-indicator" hidden aria-hidden="true">${escapeOfficeMarkup(state.branch)}</span>
                <span class="office-pagination-state" data-pagination-status-host hidden aria-hidden="true"></span>
                ${scrollButton("prev", "向左查看工具")}
                <div id="office-commandbar-tools" class="office-commandbar-tools" role="toolbar" aria-label="文档编辑工具">
                    <div class="office-tool-group office-file-group" aria-label="文件与保存">
                        <div class="office-history-pair" role="group" aria-label="撤销与重做">
                            <button type="button" id="undo-btn" class="office-command-icon" data-office-action="undo" title="撤销 (Ctrl+Z)" aria-label="撤销">${officeIcon("undo")}<span id="undo-count"></span></button>
                            <button type="button" id="redo-btn" class="office-command-icon" data-office-action="redo" title="重做 (Ctrl+Y)" aria-label="重做">${officeIcon("redo")}</button>
                        </div>
                        ${officeLabeledButton({ action: "save-server", icon: "save", label: "保存", id: "save-server-btn-top", className: "is-primary office-file-primary" })}
                        ${officeLabeledButton({ action: "back", icon: "arrow-left", label: "返回", className: "office-file-back", title: "返回文件列表" })}
                        ${officeLabeledButton({ action: "export-pdf", icon: "download", label: "PDF", className: "is-primary office-file-primary", title: "导出 PDF" })}
                        ${officeLabeledButton({ action: "save-as", icon: "copy", label: "另存", id: "save-as-server-btn-top" })}
                        ${officeLabeledButton({ action: "ai", icon: "sparkles", label: "AI", className: "is-primary office-file-primary" })}
                        ${officeLabeledButton({ action: "save-branch", icon: "branch", label: "分支" })}
                        ${officeLabeledButton({ action: "save-draft", icon: "archive", label: "草稿" })}
                        ${officeLabeledButton({ action: "drafts", icon: "history", label: "草稿箱" })}
                        ${officeLabeledButton({ action: "recovery", icon: "recovery", label: "恢复区", id: "editor-recovery-button", attributes: 'disabled aria-haspopup="dialog"', title: "恢复区 · 自动备份尚未启用" })}
                        <label class="office-select-control office-access-control" title="共享范围">
                            ${officeIcon("users")}
                            <select id="document-access-level" class="office-command-select office-access-select" aria-label="共享范围">${state.accessOptions}</select>
                        </label>
                        ${officeLabeledButton({ action: "start-revision", icon: "revision", label: "修订", id: "start-revision-btn-top", hidden: state.startRevisionHidden })}
                        ${officeLabeledButton({ action: "task-card", icon: "file", label: "任务卡", id: "admin-task-card-btn", hidden: state.taskCardHidden })}
                    </div>
                    <div class="office-tool-group office-insert-group" aria-label="插入">
                        <label class="office-select-control office-module-control" title="模块类型">
                            ${officeIcon("module")}
                            <select id="insert-module-type" class="office-command-select office-module-select" aria-label="模块类型">${state.moduleOptions}</select>
                        </label>
                        ${officeLabeledButton({ action: "insert-module", icon: "module", label: "插入模块", id: "insert-module-btn" })}
                        ${officeLabeledButton({ action: "paragraph-table", icon: "table", label: "表格" })}
                        ${officeLabeledButton({ action: "paragraph-image", icon: "image", label: "图片" })}
                        ${officeLabeledButton({ action: "formula", icon: "formula", label: "公式" })}
                        ${officeLabeledButton({ action: "flowchart-after-toc", icon: "flowchart", label: "流程图", id: "flowchart-after-toc-btn", title: "插入流程图，已有流程图时定位到该章" })}
                        ${officeLabeledButton({ action: "paragraph-before-text", icon: "text-before", label: "前文", title: "段前插入纯文本" })}
                        ${officeLabeledButton({ action: "paragraph-before-rich", icon: "rich-before", label: "前富", title: "段前插入富文本" })}
                        ${officeLabeledButton({ action: "paragraph-add-text", icon: "text-after", label: "后文", title: "段后插入纯文本" })}
                        ${officeLabeledButton({ action: "paragraph-add-rich", icon: "rich-after", label: "后富", title: "段后插入富文本" })}
                    </div>
                    <div class="office-tool-group office-format-group" aria-label="文字格式">
                        <select class="office-command-select office-font-select" data-office-select="fontName" title="字体" aria-label="字体">
                            <option value="" selected disabled>字体</option>
                            ${officeChoiceOptions(OFFICE_FONT_CHOICES)}
                        </select>
                        <select class="office-command-select office-size-select" data-office-select="fontSize" title="字号" aria-label="字号">
                            <option value="" selected disabled>字号</option>
                            ${officeChoiceOptions(OFFICE_SIZE_CHOICES)}
                        </select>
                        <button type="button" class="office-command-icon office-letter-icon" data-office-action="format-bold" data-office-preserve-selection title="加粗"><strong>B</strong></button>
                        <button type="button" class="office-command-icon office-letter-icon" data-office-action="format-italic" data-office-preserve-selection title="斜体"><em>I</em></button>
                        <button type="button" class="office-command-icon office-letter-icon" data-office-action="format-underline" data-office-preserve-selection title="下划线"><u>U</u></button>
                        <button type="button" class="office-command-icon office-letter-icon" data-office-action="format-strikeThrough" data-office-preserve-selection title="删除线"><s>S</s></button>
                        <button type="button" class="office-command-color" data-color-palette-trigger="text" data-office-preserve-selection title="文字颜色" aria-label="文字颜色"><span>A</span><i></i></button>
                        <input class="office-native-color-input" type="color" value="#1f2937" data-office-color="text" tabindex="-1" aria-hidden="true">
                        <button type="button" class="office-command-color is-highlight" data-color-palette-trigger="highlight" data-office-preserve-selection title="文字高亮" aria-label="文字高亮"><span>${officeIcon("eraser")}</span><i></i></button>
                        <input class="office-native-color-input" type="color" value="#fff2a8" data-office-color="highlight" tabindex="-1" aria-hidden="true">
                        <button type="button" class="office-command-color is-cell-fill" data-color-palette-trigger="fill" data-office-preserve-selection title="单元格填充" aria-label="单元格填充"><span>${officeIcon("table")}</span><i></i></button>
                        <input class="office-native-color-input" type="color" value="#dbeafe" data-office-color="fill" tabindex="-1" aria-hidden="true">
                        <button type="button" class="office-command-icon office-vertical-center-button" data-office-action="align-middle" data-office-preserve-selection title="垂直居中" aria-label="垂直居中">${officeIcon("align-middle")}</button>
                    </div>
                    <div class="office-tool-group office-paragraph-group" aria-label="段落">
                        <div class="office-paragraph-row office-alignment-row" role="group" aria-label="段落对齐">
                            <button type="button" class="office-command-icon" data-office-action="format-justifyLeft" data-office-preserve-selection title="左对齐">${officeIcon("align-left")}</button>
                            <button type="button" class="office-command-icon" data-office-action="format-justifyCenter" data-office-preserve-selection title="居中">${officeIcon("align-center")}</button>
                            <button type="button" class="office-command-icon" data-office-action="format-justifyRight" data-office-preserve-selection title="右对齐">${officeIcon("align-right")}</button>
                        </div>
                        <div class="office-paragraph-row office-numbering-row" role="group" aria-label="段落编号">
                            <button type="button" class="office-numbering-button" data-numbering-level="1" data-office-preserve-selection aria-haspopup="dialog">${officeIcon("numbering")}<span>1级</span></button>
                            <button type="button" class="office-numbering-button" data-numbering-level="2" data-office-preserve-selection aria-haspopup="dialog">${officeIcon("numbering")}<span>2级</span></button>
                            <button type="button" class="office-numbering-button" data-numbering-level="3" data-office-preserve-selection aria-haspopup="dialog">${officeIcon("numbering")}<span>3级</span></button>
                        </div>
                    </div>
                    <div class="office-tool-group office-review-group" aria-label="审阅与视图">
                        <div class="office-review-row" role="group" aria-label="批注与审阅">
                            ${officeLabeledButton({ action: "comment-add", icon: "comment", label: "新建批注", attributes: "data-office-preserve-selection" })}
                            ${officeLabeledButton({ action: "comment-list", icon: "comments", label: "批注列表" })}
                        </div>
                        <div class="office-review-row" role="group" aria-label="目录与分页">
                            <label class="office-command-toggle" title="目录中显示三级标题"><input id="toc-show-sub-top" type="checkbox" ${document.querySelector("#document-wrapper #toc-container")?.dataset.includeSubheadings === "true" ? "checked" : ""}><span>三级目录</span></label>
                            ${officeLabeledButton({ action: "update-toc", icon: "toc", label: "目录" })}
                            ${officeLabeledButton({ action: "reflow", icon: "reflow", label: "分页" })}
                        </div>
                    </div>
                    <div class="office-tool-group" aria-label="导入导出与共享">
                        ${officeLabeledButton({ action: "import-json", icon: "upload", label: "导入JSON" })}
                        ${officeLabeledButton({ action: "import-word", icon: "upload", label: "导入Word", id: "import-word-docx-btn" })}
                        ${officeLabeledButton({ action: "export-docx", icon: "download", label: "DOCX" })}
                        ${officeLabeledButton({ action: "export-doc", icon: "file", label: "DOC" })}
                        ${officeLabeledButton({ action: "export-json", icon: "braces", label: "JSON" })}
                    </div>
                    <div class="office-context-tools office-tool-group" data-office-context-tools="table" hidden aria-label="表格工具">
                        <span class="office-context-meta" data-office-table-meta>表格</span>
                        <button type="button" class="office-command-button office-command-labeled" data-office-table-command="batch-rows" data-office-preserve-selection title="批量插入行">${officeIcon("rows")}<span>插行</span></button>
                        <button type="button" class="office-command-button office-command-labeled" data-office-table-command="column-after" data-office-preserve-selection title="在右侧插入列">${officeIcon("columns")}<span>插列</span></button>
                        <button type="button" class="office-command-button office-command-labeled" data-office-table-command="delete-row" data-office-preserve-selection title="删除当前行">${officeIcon("rows")}<span>删行</span></button>
                        <button type="button" class="office-command-button office-command-labeled" data-office-table-command="delete-column" data-office-preserve-selection title="删除当前列">${officeIcon("columns")}<span>删列</span></button>
                        <button type="button" class="office-command-button office-command-labeled" data-office-table-command="merge" data-office-preserve-selection title="合并选中的单元格">${officeIcon("merge")}<span>合并</span></button>
                        <button type="button" class="office-command-button office-command-labeled" data-office-table-command="split" data-office-preserve-selection title="拆分当前单元格">${officeIcon("split")}<span>拆分</span></button>
                        <button type="button" class="office-command-button office-command-labeled" data-office-table-command="format" data-office-preserve-selection title="单元格格式">${officeIcon("wrench")}<span>格式</span></button>
                        <button type="button" class="office-command-icon" data-office-action="clear-cell-fill" data-office-preserve-selection title="清除单元格填充">${officeIcon("eraser")}</button>
                    </div>
                    <div class="office-context-tools office-tool-group" data-office-context-tools="sipoc" hidden aria-label="SIPOC工具">
                        <span class="office-context-meta" data-office-sipoc-meta>SIPOC</span>
                        <button type="button" class="office-command-button office-command-labeled" data-office-sipoc-command="sipoc-row" data-office-preserve-selection>${officeIcon("rows")}<span>插行</span></button>
                        <button type="button" class="office-command-button office-command-labeled" data-office-sipoc-command="sipoc-new-step" data-office-preserve-selection>${officeIcon("module")}<span>STEP</span></button>
                    </div>
                </div>
                ${scrollButton("next", "向右查看工具")}
            </div>`;
    }

    function closeOfficeMenus(except = "") {
        if (!officeRibbon) return;
        officeRibbon.querySelectorAll("[data-office-menu]").forEach((menu) => {
            menu.hidden = !except || menu.dataset.officeMenu !== except;
        });
        officeRibbon
            .querySelectorAll("[data-office-menu-toggle]")
            .forEach((button) => {
                const active = !!except && button.dataset.officeMenuToggle === except;
                button.classList.toggle("is-active", active);
                button.setAttribute("aria-expanded", String(active));
            });
        officeActiveTab = except || "home";
    }

    function setOfficeActiveTab(tab) {
        if (!officeRibbon) return;
        const menu = officeRibbon.querySelector(
            `[data-office-menu="${CSS.escape(tab)}"]`
        );
        if (!menu) {
            closeOfficeMenus();
            return;
        }
        closeOfficeMenus(menu.hidden ? tab : "");
    }

    function setOfficeContext(mode) {
        if (!officeRibbon) return;
        let changed = officeRibbon.dataset.officeContext !== mode;
        if (changed) officeRibbon.dataset.officeContext = mode;
        let activeTools = null;
        officeRibbon
            .querySelectorAll("[data-office-context-tools]")
            .forEach((tools) => {
                const active = tools.dataset.officeContextTools === mode ||
                    (tools.dataset.officeContextTools === "table" && (mode === "matrix" || mode === "sipoc"));
                if (tools.hidden !== !active) {
                    tools.hidden = !active;
                    changed = true;
                }
                if (active) activeTools = tools;
            });
        if (activeTools && changed) {
            window.requestAnimationFrame(() => {
                const scroller = officeRibbon.querySelector(
                    ".office-commandbar-tools"
                );
                if (scroller) scroller.scrollLeft = scroller.scrollWidth;
            });
        }
    }

    function syncOfficeContextMeta(mode, data = {}) {
        if (!officeRibbon) return;
        if (mode === "table") {
            const meta = officeRibbon.querySelector("[data-office-table-meta]");
            if (meta) {
                const text = `${data.rows || 0} 行 × ${data.columns || 0} 列 · 已选 ${data.selection || 0} 格`;
                if (meta.textContent !== text) meta.textContent = text;
            }
        } else if (mode === "sipoc") {
            const meta = officeRibbon.querySelector("[data-office-sipoc-meta]");
            if (meta) meta.textContent = data.text || "SIPOC 表格";
        }
    }

    function runOfficeAction(action) {
        if (!action) return;
        if (action.startsWith("format-")) {
            executeUnifiedFormatting(action.slice(7));
            return;
        }
        const actions = {
            back: () => {
                if (window.history.length > 1) {
                    window.history.back();
                    return;
                }
                window.location.assign("/");
            },
            undo: () => window.undo?.(),
            redo: () => window.redo?.(),
            "update-toc": () => window.updateTOC?.(),
            reflow: () => paginateDocument("manual"),
            "save-server": () => window.saveDocumentToServer?.(),
            "save-as": () => window.saveDocumentAsNewFile?.(),
            "start-revision": () => window.startRevisionFromCurrentDocument?.(),
            "save-draft": () => window.saveDraft?.(),
            "save-branch": () => window.saveBranchDraft?.(),
            drafts: () => window.openDraftModal?.(),
            recovery: () => window.EditorRecovery?.open(),
            "task-card": () => window.openTaskCardPanel?.(),
            "export-docx": () => window.exportWordDocx?.(),
            "export-doc": () => window.exportWordDoc?.(),
            "export-json": () => window.exportJSON?.(),
            "export-pdf": () => window.printPreCheck?.(),
            "import-json": () => document.getElementById("import-json-input")?.click(),
            "import-word": () => {
                if (typeof window.openWordImportPicker === "function") {
                    window.openWordImportPicker();
                    return;
                }
                document.getElementById("import-word-docx-input")?.click();
            },
            "insert-module": () => window.insertModuleAtCursor?.(),
            "flowchart-after-toc": () => window.insertFlowchartAfterToc?.(),
            "paragraph-table": () => runParagraphCommand("insert-table"),
            "paragraph-image": () => runParagraphCommand("insert-image"),
            "paragraph-before-text": () =>
                runParagraphCommand("before-text"),
            "paragraph-before-rich": () =>
                runParagraphCommand("before-rich"),
            "paragraph-add-text": () => runParagraphCommand("add-text"),
            "paragraph-add-rich": () => runParagraphCommand("add-rich"),
            formula: () => window.openFormulaDialog?.(),
            "comment-add": () => window.showCommentInputPopup?.(),
            "comment-panel": () => window.toggleAnnotationMode?.(),
            // 20261201: the toolbar button toggles the margin comments (no panel header any more).
            "comment-list": () => (document.getElementById("comment-panel")?.classList.contains("open")
                ? window.closeCommentPanel?.()
                : window.openCommentPanel?.()),
            ai: () => window.openAiAssist?.(),
            "align-top": () => window.setVerticalAlign?.("top"),
            "align-middle": () => window.setVerticalAlign?.("middle"),
            "align-bottom": () => window.setVerticalAlign?.("bottom"),
            "clear-cell-fill": () => window.clearTableCellFill?.(),
            cut: () => document.execCommand("cut"),
            copy: () => document.execCommand("copy"),
        };
        actions[action]?.();
    }

    function captureEditableRange(includeCaret = false, selection = window.getSelection()) {
        if (!selection?.rangeCount) return null;
        const range = selection.getRangeAt(0);
        if (range.collapsed) {
            return includeCaret && editableRootForNode(range.startContainer) ? range.cloneRange() : null;
        }
        if (!rangeInsideEditableDocument(range)) return null;
        return range.cloneRange();
    }

    function restoreEditableRange() {
        if (window.isCommentEditing?.()) return false;
        if (captureEditableRange(true)) return true;
        if (!savedEditableRange?.startContainer.isConnected ||
            !editableRootForNode(savedEditableRange.startContainer)) return false;
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(savedEditableRange.cloneRange());
        return true;
    }

    function clearTextHighlight() {
        restoreEditableRange();
        executeUnifiedFormatting("hiliteColor", "transparent");
    }

    function updateColorControls(mode, color) {
        document
            .querySelectorAll(`[data-color-palette-trigger="${mode}"]`)
            .forEach((control) => {
                control.style.setProperty("--office-active-color", color);
            });
        const inputSelector =
            mode === "text"
                ? '[data-office-color="text"], [data-mini-color="text"]'
                : mode === "highlight"
                  ? '[data-office-color="highlight"], [data-mini-color="highlight"]'
                  : '[data-office-color="fill"], [data-mini-color="fill"]';
        document.querySelectorAll(inputSelector).forEach((input) => {
            if (input instanceof HTMLInputElement) input.value = color;
        });
    }

    function applyPaletteColor(mode, color) {
        if (window.isCommentEditing?.()) return;
        if (mode === "text") {
            if (colorPalette && !colorPalette.hidden) restoreEditableRange();
            executeUnifiedFormatting("foreColor", color);
        } else if (mode === "highlight") {
            if (colorPalette && !colorPalette.hidden) restoreEditableRange();
            executeUnifiedFormatting("hiliteColor", color);
        } else if (mode === "fill") {
            window.applyTableCellFill?.(color);
        }
        updateColorControls(mode, color);
    }

    function clearPaletteColor(mode) {
        if (window.isCommentEditing?.()) return;
        if (mode === "fill") {
            window.clearTableCellFill?.();
        } else if (mode === "highlight") {
            clearTextHighlight();
        } else {
            restoreEditableRange();
            executeUnifiedFormatting("foreColor", "#000000");
            updateColorControls("text", "#000000");
        }
    }

    function colorSwatchMarkup(color, title = color) {
        return `<button type="button" class="office-color-swatch" data-palette-color="${color}" style="--palette-color:${color}" title="${title}" aria-label="${title}"></button>`;
    }

    function hideColorPalette() {
        if (colorPalette) colorPalette.hidden = true;
        colorPaletteAnchor = null;
    }

    function ensureColorPalette() {
        if (colorPalette) return colorPalette;
        colorPalette = document.createElement("div");
        colorPalette.id = "pagination-color-palette";
        colorPalette.className = "office-color-palette no-print";
        colorPalette.hidden = true;
        colorPalette.setAttribute("contenteditable", "false");
        colorPalette.innerHTML = `
            <div class="office-popover-title" data-color-palette-title>填充颜色</div>
            <div class="office-color-section">
                <div class="office-color-section-label">主题颜色</div>
                <div class="office-theme-colors">
                    ${THEME_COLOR_COLUMNS.map(
                        (column) =>
                            `<div class="office-theme-column">${column
                                .map((color) => colorSwatchMarkup(color))
                                .join("")}</div>`
                    ).join("")}
                </div>
            </div>
            <div class="office-color-section">
                <div class="office-color-section-label">标准色</div>
                <div class="office-standard-colors">
                    ${STANDARD_COLORS.map((color) =>
                        colorSwatchMarkup(color)
                    ).join("")}
                </div>
            </div>
            <div class="office-color-actions">
                <button type="button" data-palette-clear><span class="office-no-fill-icon"></span><b data-palette-clear-label>无填充</b></button>
                <label class="office-color-custom"><span>◉</span><b>其他颜色...</b><input type="color" value="#ffffff" data-palette-custom-color></label>
                <button type="button" data-palette-eyedropper><span>⌖</span><b>屏幕取色</b></button>
            </div>`;
        document.body.appendChild(colorPalette);
        colorPalette.addEventListener("mousedown", (event) => {
            if (!event.target.matches("[data-palette-custom-color]")) {
                event.preventDefault();
            }
            event.stopPropagation();
        });
        colorPalette.addEventListener("click", async (event) => {
            event.stopPropagation();
            const swatch = event.target.closest("[data-palette-color]");
            if (swatch) {
                applyPaletteColor(colorPaletteMode, swatch.dataset.paletteColor);
                hideColorPalette();
                hideEditorContextMenu();
                return;
            }
            if (event.target.closest("[data-palette-clear]")) {
                clearPaletteColor(colorPaletteMode);
                hideColorPalette();
                hideEditorContextMenu();
                return;
            }
            if (event.target.closest("[data-palette-eyedropper]")) {
                if (typeof window.EyeDropper !== "function") {
                    window.showToast?.("当前浏览器不支持屏幕取色，已打开自定义颜色");
                    colorPalette
                        .querySelector("[data-palette-custom-color]")
                        ?.click();
                    return;
                }
                try {
                    const result = await new window.EyeDropper().open();
                    if (result?.sRGBHex) {
                        applyPaletteColor(colorPaletteMode, result.sRGBHex);
                        hideColorPalette();
                        hideEditorContextMenu();
                    }
                } catch (error) {
                    if (error?.name !== "AbortError") {
                        window.showToast?.("屏幕取色失败，请使用其他颜色");
                    }
                }
            }
        });
        colorPalette.addEventListener("input", (event) => {
            if (!event.target.matches("[data-palette-custom-color]")) return;
            applyPaletteColor(colorPaletteMode, event.target.value);
        });
        colorPalette.addEventListener("change", (event) => {
            if (!event.target.matches("[data-palette-custom-color]")) return;
            hideColorPalette();
            hideEditorContextMenu();
        });
        return colorPalette;
    }

    function openColorPalette(mode, anchor) {
        hideBatchRowPopover();
        hideNumberingPalette();
        colorPaletteMode = mode;
        colorPaletteAnchor = anchor;
        if (mode !== "fill") {
            savedEditableRange = captureEditableRange(true) || savedEditableRange;
        }
        const palette = ensureColorPalette();
        const title = palette.querySelector("[data-color-palette-title]");
        const clearLabel = palette.querySelector("[data-palette-clear-label]");
        const labels = {
            text: ["字体颜色", "自动颜色"],
            highlight: ["文本突出显示色", "无颜色"],
            fill: ["填充颜色", "无填充"],
        };
        if (title) title.textContent = labels[mode]?.[0] || "颜色";
        if (clearLabel) clearLabel.textContent = labels[mode]?.[1] || "清除";
        positionViewportPopover(palette, anchor, {
            preferLeft: Boolean(anchor?.closest?.("#pagination-context-menu")),
        });
    }

    function installColorPaletteSystem() {
        if (document.body.dataset.paginationColorPalette === VERSION) return;
        document.body.dataset.paginationColorPalette = VERSION;
        document.addEventListener("mousedown", (event) => {
            const trigger = event.target.closest?.(
                "[data-color-palette-trigger]"
            );
            if (trigger) {
                if (trigger.dataset.colorPaletteTrigger !== "fill") {
                    savedEditableRange =
                        captureEditableRange(true) || savedEditableRange;
                }
                event.preventDefault();
                return;
            }
            if (
                !event.target.closest?.("#pagination-color-palette") &&
                !event.target.closest?.("[data-color-palette-trigger]")
            ) {
                hideColorPalette();
            }
        });
        document.addEventListener("click", (event) => {
            const trigger = event.target.closest?.(
                "[data-color-palette-trigger]"
            );
            if (!trigger) return;
            event.preventDefault();
            event.stopPropagation();
            openColorPalette(trigger.dataset.colorPaletteTrigger, trigger);
        });
    }

    function installFloatingPopoverDismissal() {
        if (document.body.dataset.paginationFloatingPopovers === VERSION) return;
        document.body.dataset.paginationFloatingPopovers = VERSION;
        document.addEventListener("mousedown", (event) => {
            if (
                !event.target.closest?.(
                    "#pagination-batch-row-popover, [data-office-table-command='batch-rows'], [data-menu-command='table-batch-rows']"
                )
            ) {
                hideBatchRowPopover();
            }
            if (
                !event.target.closest?.(
                    "#pagination-numbering-palette, [data-numbering-level]"
                )
            ) {
                hideNumberingPalette();
            }
        });
        document.addEventListener("keydown", (event) => {
            if (event.key !== "Escape") return;
            hideColorPalette();
            hideBatchRowPopover();
            hideNumberingPalette();
        });
        window.addEventListener("resize", () => {
            hideColorPalette();
            hideBatchRowPopover();
            hideNumberingPalette();
        });
    }

    function installOfficeMiniToolbar() {
        const toolbar = document.getElementById("rt-toolbar");
        if (!toolbar || toolbar.dataset.officeMiniToolbar === VERSION) return;
        toolbar.dataset.officeMiniToolbar = VERSION;
        toolbar.className =
            "office-mini-toolbar no-print opacity-0 pointer-events-none";
        toolbar.setAttribute("contenteditable", "false");
        toolbar.innerHTML = `
            <select data-mini-select="fontName" title="字体">
                <option value="" selected disabled>字体</option>
                ${officeChoiceOptions(OFFICE_FONT_CHOICES)}
            </select>
            <select data-mini-select="fontSize" title="字号">
                <option value="" selected disabled>字号</option>
                ${officeChoiceOptions(OFFICE_SIZE_CHOICES, true)}
            </select>
            <span class="office-mini-divider"></span>
            <button type="button" data-mini-action="bold" title="加粗"><strong>B</strong></button>
            <button type="button" data-mini-action="italic" title="斜体"><em>I</em></button>
            <button type="button" data-mini-action="underline" title="下划线"><u>U</u></button>
            <button type="button" data-mini-action="strikeThrough" title="删除线"><s>S</s></button>
            <span class="office-mini-divider"></span>
            <button type="button" data-mini-action="justifyLeft" title="左对齐">${officeIcon("align-left")}</button>
            <button type="button" data-mini-action="justifyCenter" title="居中">${officeIcon("align-center")}</button>
            <button type="button" data-mini-action="justifyRight" title="右对齐">${officeIcon("align-right")}</button>
            <button type="button" data-mini-command="align-middle" title="垂直居中">${officeIcon("align-middle")}</button>
            <span class="office-mini-divider"></span>
            <button type="button" class="office-mini-numbering" data-mini-numbering-level="1" title="1级编号" aria-label="1级编号">1级</button>
            <button type="button" class="office-mini-numbering" data-mini-numbering-level="2" title="2级编号" aria-label="2级编号">2级</button>
            <button type="button" class="office-mini-numbering" data-mini-numbering-level="3" title="3级编号" aria-label="3级编号">3级</button>
            <span class="office-mini-divider"></span>
            <button type="button" class="office-mini-color" data-color-palette-trigger="text" title="文字颜色"><span>A</span><i></i></button>
            <input class="office-native-color-input" type="color" value="#000000" data-mini-color="text" tabindex="-1" aria-hidden="true">
            <button type="button" class="office-mini-color is-highlight" data-color-palette-trigger="highlight" title="文字高亮"><span>${officeIcon("eraser")}</span><i></i></button>
            <input class="office-native-color-input" type="color" value="#fff2a8" data-mini-color="highlight" tabindex="-1" aria-hidden="true">
            <button type="button" class="office-mini-color is-cell-fill" data-color-palette-trigger="fill" title="单元格填充"><span>${officeIcon("table")}</span><i></i></button>
            <input class="office-native-color-input" type="color" value="#dbeafe" data-mini-color="fill" tabindex="-1" aria-hidden="true">
            <button type="button" data-mini-command="clear-fill" title="清除单元格填充">${officeIcon("eraser")}</button>`;
        toolbar.addEventListener("mousedown", (event) => {
            const control = event.target.closest("button, select");
            if (!control) return;
            savedEditableRange = captureEditableRange(true) || savedEditableRange;
            if (control.matches("button")) event.preventDefault();
        });
        toolbar.addEventListener("click", (event) => {
            const numbering = event.target.closest(
                "[data-mini-numbering-level]"
            );
            if (numbering) {
                setActiveParagraphNumbering(
                    Number(numbering.dataset.miniNumberingLevel),
                    activeContextBlock?.dataset.numberStyle || "outline"
                );
                return;
            }
            const button = event.target.closest("[data-mini-action]");
            if (button) executeUnifiedFormatting(button.dataset.miniAction);
            const command = event.target.closest("[data-mini-command]");
            if (command?.dataset.miniCommand === "clear-fill") {
                window.clearTableCellFill?.();
            } else if (command?.dataset.miniCommand === "align-middle") {
                restoreEditableRange();
                window.setVerticalAlign?.("middle");
                window.requestAnimationFrame(() => {
                    positionSelectionToolbar();
                    syncFormattingControls();
                });
            }
        });
        toolbar.addEventListener("change", (event) => {
            const select = event.target.closest("[data-mini-select]");
            if (select) {
                restoreEditableRange();
                executeUnifiedFormatting(
                    select.dataset.miniSelect,
                    select.value
                );
                window.requestAnimationFrame(() => {
                    positionSelectionToolbar();
                    syncFormattingControls();
                });
            }
            if (event.target.matches('[data-mini-color="text"]')) {
                applyPaletteColor("text", event.target.value);
            } else if (event.target.matches('[data-mini-color="highlight"]')) {
                applyPaletteColor("highlight", event.target.value);
            } else if (event.target.matches('[data-mini-color="fill"]')) {
                applyPaletteColor("fill", event.target.value);
            }
        });
        document.addEventListener(
            "mousedown",
            (event) => {
                if (
                    event.target.closest?.(
                        "#rt-toolbar, .top-ribbon, #pagination-color-palette"
                    )
                ) {
                    return;
                }
                formattingControlHold = {
                    fontName: "",
                    fontSize: "",
                    expiresAt: 0,
                };
            },
            true
        );
    }

    function installRibbonScrolling(ribbon) {
        const strip = ribbon.querySelector(".office-commandbar-tools");
        const bar = strip.parentElement;
        const previous = bar.querySelector('[data-tool-scroll="prev"]');
        const next = bar.querySelector('[data-tool-scroll="next"]');

        function updateButtons() {
            // Compare against the full row, independent of whether arrows currently take space.
            const style = getComputedStyle(bar);
            const available = bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const overflow = strip.scrollWidth > available + 1;
            previous.hidden = next.hidden = !overflow;
            previous.setAttribute("aria-disabled", String(strip.scrollLeft <= 1));
            next.setAttribute("aria-disabled", String(strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 1));
        }

        for (const button of [previous, next]) {
            // Pointer navigation should leave a text or table selection in the document.
            button.addEventListener("mousedown", event => event.preventDefault());
            button.addEventListener("click", () => {
                if (button.getAttribute("aria-disabled") === "true") return;
                // Keep the seam wider than the widest command, including long select labels.
                const overlap = Math.max(...Array.from(strip.querySelectorAll("button, select, label"), item => item.offsetWidth));
                const step = Math.max(1, strip.clientWidth - overlap - 2);
                strip.scrollLeft += button === previous ? -step : step;
                updateButtons();
            });
        }
        strip.addEventListener("focusin", event => {
            const control = event.target.closest("label") || event.target;
            const bounds = strip.getBoundingClientRect();
            const box = control.getBoundingClientRect();
            const offset = box.left < bounds.left ? box.left - bounds.left : Math.max(0, box.right - bounds.right);
            if (offset && bounds.width) strip.scrollLeft += offset * strip.clientWidth / bounds.width;
        });
        strip.addEventListener("scroll", updateButtons, { passive: true });
        strip.addEventListener("wheel", event => {
            if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
            const before = strip.scrollLeft;
            strip.scrollLeft += event.deltaY;
            if (strip.scrollLeft !== before) event.preventDefault();
        }, { passive: false });
        // Groups also resize when contextual tools appear or a web font finishes loading.
        const observer = new ResizeObserver(updateButtons);
        observer.observe(bar);
        for (const group of strip.children) observer.observe(group);
        updateButtons();
    }

    function installOfficeRibbon() {
        const ribbon = document.querySelector(".top-ribbon");
        if (!ribbon || ribbon.dataset.officeRibbon === VERSION) return;
        const oldAccess = ribbon.querySelector("#document-access-level");
        const oldModule = ribbon.querySelector("#insert-module-type");
        const oldBranch = ribbon.querySelector("#branch-indicator");
        const state = {
            documentName:
                document.querySelector("#page-cover h1")
                    ?.textContent?.trim() || "未命名文件",
            branch: oldBranch?.textContent?.trim() || "分支：主线",
            accessOptions:
                oldAccess?.innerHTML ||
                '<option value="private">仅自己</option><option value="team" selected>部门共享</option><option value="company">公司共享</option>',
            accessValue: oldAccess?.value || "team",
            moduleOptions:
                oldModule?.innerHTML ||
                '<option value="general">通用模块</option><option value="flowchart">流程图模块</option><option value="sipoc">SIPOC 模块</option><option value="countersign">文件会签模块</option>',
            moduleValue: oldModule?.value || "general",
            startRevisionHidden:
                ribbon.querySelector("#start-revision-btn-top")?.hidden !== false,
            taskCardHidden:
                ribbon.querySelector("#admin-task-card-btn")?.hidden !== false,
        };
        const syncBrowserTitle = (preferredName = "") => {
            const titleSource = document.querySelector(
                "#page-cover h1"
            );
            const preferred = String(preferredName || "").trim();
            if (preferred) state.authoritativeDocumentName = preferred;
            const documentName =
                preferred ||
                state.authoritativeDocumentName ||
                titleSource?.textContent?.trim() ||
                state.documentName ||
                "未命名文件";
            const branch =
                document
                    .getElementById("branch-indicator")
                    ?.textContent?.replace(/^分支[：:]\s*/, "")
                    .trim() ||
                state.branch.replace(/^分支[：:]\s*/, "").trim();
            const view = window.getEditorViewContext?.();
            const openingFile = new URLSearchParams(location.search).has("doc");
            if (!openingFile || view?.docId || state.restoredDocument) {
                const mode = view?.docId || view?.ready ? view.templateKey : editorTemplateMode();
                const templateTitle = window.getEditorTemplateTabTitle(mode);
                const showName = openingFile || state.restoredDocument || state.authoritativeDocumentName;
                const tabTitle = showName ? `${documentName} · ${branch} | ${templateTitle}` : templateTitle;
                if (document.title !== tabTitle) document.title = tabTitle;
            }
            const nameLabel = officeRibbon?.querySelector(
                ".office-document-name"
            );
            if (nameLabel) nameLabel.textContent = documentName;
            state.documentName = documentName;
        };
        window.syncEditorChromeTitle = syncBrowserTitle;
        syncBrowserTitle();
        document.addEventListener("input", (event) => {
            if (event.target.closest?.("#page-cover h1")) {
                const titleSource = document.querySelector(
                    "#page-cover h1"
                );
                syncBrowserTitle(titleSource?.textContent?.trim() || "");
            }
        });
        document.addEventListener("editor-document-restored", () => {
            state.restoredDocument = true;
            state.authoritativeDocumentName = "";
            window.requestAnimationFrame(() => syncBrowserTitle());
        });
        document.addEventListener("editor-formal-saved", () => syncBrowserTitle());
        ribbon.dataset.officeRibbon = VERSION;
        ribbon.className = "top-ribbon office-ribbon no-print";
        ribbon.innerHTML = compactOfficeRibbonMarkup(state);
        officeRibbon = ribbon;
        const branchIndicator = ribbon.querySelector("#branch-indicator");
        if (branchIndicator) {
            new MutationObserver(() => syncBrowserTitle()).observe(branchIndicator, {
                childList: true,
                characterData: true,
                subtree: true,
            });
        }
        syncBrowserTitle();
        const access = ribbon.querySelector("#document-access-level");
        const module = ribbon.querySelector("#insert-module-type");
        if (access) access.value = state.accessValue;
        if (module) module.value = state.moduleValue;
        installRibbonScrolling(ribbon);

        ribbon.addEventListener("mousedown", (event) => {
            const select = event.target.closest("[data-office-select]");
            const preserveSelection = event.target.closest(
                "[data-office-preserve-selection], [data-office-table-command], [data-office-sipoc-command]"
            );
            if (select || preserveSelection) {
                savedEditableRange =
                    captureEditableRange(true) || savedEditableRange;
            }
            if (preserveSelection) {
                event.preventDefault();
            }
        });
        ribbon.addEventListener("click", (event) => {
            const menuToggle = event.target.closest("[data-office-menu-toggle]");
            if (menuToggle) {
                setOfficeActiveTab(menuToggle.dataset.officeMenuToggle);
                return;
            }
            const tab = event.target.closest("[data-office-tab]");
            if (tab) {
                setOfficeActiveTab(tab.dataset.officeTab);
                return;
            }
            const numbering = event.target.closest("[data-numbering-level]");
            if (numbering) {
                if (paragraphSelectionIds.size) {
                    setActiveParagraphNumbering(
                        Number(numbering.dataset.numberingLevel),
                        activeContextBlock?.dataset.numberStyle || "outline"
                    );
                }
                openNumberingPalette(
                    Number(numbering.dataset.numberingLevel),
                    numbering
                );
                return;
            }
            const level = event.target.closest("[data-office-level]");
            if (level) {
                setActiveParagraphLevel(Number(level.dataset.officeLevel));
                return;
            }
            const tableCommand = event.target.closest("[data-office-table-command]");
            if (tableCommand) {
                runTableCommand(tableCommand.dataset.officeTableCommand, {
                    anchor: tableCommand,
                });
                return;
            }
            const sipocCommand = event.target.closest("[data-office-sipoc-command]");
            if (sipocCommand) {
                runSipocCommand(sipocCommand.dataset.officeSipocCommand);
                return;
            }
            const action = event.target.closest("[data-office-action]");
            if (action) {
                runOfficeAction(action.dataset.officeAction);
                if (!action.closest(".office-commandbar")) closeOfficeMenus();
            }
        });
        ribbon.addEventListener("change", (event) => {
            const levelSelect = event.target.closest(
                "[data-office-level-select]"
            );
            if (levelSelect) {
                setActiveParagraphLevel(Number(levelSelect.value));
                return;
            }
            const select = event.target.closest("[data-office-select]");
            if (select) {
                restoreEditableRange();
                executeUnifiedFormatting(
                    select.dataset.officeSelect,
                    select.value
                );
                window.requestAnimationFrame(syncFormattingControls);
                return;
            }
            if (event.target.id === "toc-show-sub-top") {
                const legacy = document.getElementById("toc-show-sub");
                if (legacy) legacy.checked = event.target.checked;
            }
        });
        ribbon.addEventListener("input", (event) => {
            if (event.target.matches('[data-office-color="text"]')) {
                applyPaletteColor("text", event.target.value);
            } else if (event.target.matches('[data-office-color="highlight"]')) {
                applyPaletteColor("highlight", event.target.value);
            } else if (event.target.matches('[data-office-color="fill"]')) {
                applyPaletteColor("fill", event.target.value);
            }
        });
        document.addEventListener("pointerdown", (event) => {
            if (!event.target.closest?.(".office-ribbon")) closeOfficeMenus();
        });
        closeOfficeMenus();
        installOfficeMiniToolbar();
        enableInstalledWindowsFont();
        document.dispatchEvent(new CustomEvent("editor-toolbar-ready"));
    }

    function installContextDock() {
        if (document.getElementById("pagination-context-dock")) {
            contextDock = document.getElementById("pagination-context-dock");
            return;
        }

        contextDock = document.createElement("aside");
        contextDock.id = "pagination-context-dock";
        contextDock.className = "pagination-context-dock no-print";
        contextDock.hidden = true;
        contextDock.setAttribute("contenteditable", "false");
        contextDock.setAttribute("aria-label", "当前编辑对象工具");
        contextDock.innerHTML = `
            <div class="pagination-context-head">
                <span class="pagination-context-kind" aria-hidden="true">${officeIcon("wrench")}</span>
                <span class="pagination-context-title">工具栏</span>
                <button type="button" class="pagination-context-close" data-context-close title="收起工具" aria-label="收起工具">×</button>
            </div>
            <div class="pagination-context-body pagination-context-mode" data-context-mode="section" hidden>
                <div class="pagination-context-meta" data-context-section-meta>当前模块</div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">模块</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button is-primary" data-context-command="section-add-below">下方新增</button>
                        <button type="button" class="pagination-context-button" data-context-command="section-add-numbered">新增蓝色序号模块</button>
                        <button type="button" class="pagination-context-button" data-context-command="flowchart-after-text" hidden>流程图后纯文本</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="section-delete">删除模块</button>
                    </div>
                </div>
                <div class="pagination-context-section" data-context-page-orientation hidden>
                    <span class="pagination-context-label">纸张方向</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="section-page-portrait" data-section-orientation="portrait" aria-pressed="false">纵向</button>
                        <button type="button" class="pagination-context-button" data-context-command="section-page-landscape" data-section-orientation="landscape" aria-pressed="false">横向</button>
                        <button type="button" class="pagination-context-button" data-context-command="flowchart-appendix-create" title="将本章的流程图放在单独的横向页面" hidden>图片单独横排</button>
                        <button type="button" class="pagination-context-button" data-context-command="flowchart-appendix-attach" title="保留横向图片，作为上一流程的附图" hidden>归入上一流程</button>
                    </div>
                </div>
            </div>
            <div class="pagination-context-body pagination-context-mode" data-context-mode="paragraph">
                <div class="pagination-context-section">
                    <span class="pagination-context-label">文字序号层级</span>
                    <div class="pagination-context-levels" role="group" aria-label="文字序号层级">
                        <button type="button" class="pagination-context-button" data-context-level="0">${officeIcon("file")}<span>正文</span></button>
                        <button type="button" class="pagination-context-button" data-context-level="2" data-numbering-level="1" aria-haspopup="dialog">${officeIcon("numbering")}<span>1级编号</span></button>
                        <button type="button" class="pagination-context-button" data-context-level="3" data-numbering-level="2" aria-haspopup="dialog">${officeIcon("numbering")}<span>2级编号</span></button>
                        <button type="button" class="pagination-context-button" data-context-level="4" data-numbering-level="3" aria-haspopup="dialog">${officeIcon("numbering")}<span>3级编号</span></button>
                    </div>
                </div>
                <div class="pagination-context-section pagination-context-rich-only">
                    <span class="pagination-context-label">内容</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="insert-table" title="在当前段落插入表格">▦ 插入表格</button>
                        <button type="button" class="pagination-context-button" data-context-command="insert-image" title="在当前段落插入图片">▧ 插入图片</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">段落</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="before-text">↑ 段前纯文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="before-rich">↑ 段前富文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="after-text">↓ 段后纯文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="after-rich">↓ 段后富文本</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="delete-block">删除段落</button>
                    </div>
                </div>
            </div>
            <div class="pagination-context-body pagination-context-mode" data-context-mode="table" hidden>
                <div class="pagination-context-meta" data-context-table-meta>请先点击单元格</div>
                <div class="pagination-context-section pagination-context-fill-section">
                    <span class="pagination-context-label">填充</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button pagination-context-fill-button" data-color-palette-trigger="fill" data-office-preserve-selection title="设置选中单元格填充颜色">${officeIcon("table")}<span>填充颜色</span><i aria-hidden="true"></i></button>
                        <button type="button" class="pagination-context-button" data-context-command="clear-fill">清除填充</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">行与列</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="row-before">↑ 上方插行</button>
                        <button type="button" class="pagination-context-button" data-context-command="row-after">↓ 下方插行</button>
                        <button type="button" class="pagination-context-button" data-context-command="batch-rows">批量插入行...</button>
                        <button type="button" class="pagination-context-button" data-context-command="column-before">← 左侧插列</button>
                        <button type="button" class="pagination-context-button" data-context-command="column-after">→ 右侧插列</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="delete-row">删除当前行</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="delete-column">删除当前列</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">单元格</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="merge">合并选中</button>
                        <button type="button" class="pagination-context-button" data-context-command="split">拆分单元格</button>
                        <button type="button" class="pagination-context-button" data-context-command="format">批量格式</button>
                        <button type="button" class="pagination-context-button" data-context-command="clear-content">清除内容</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="delete-table">删除表格</button>
                    </div>
                </div>
            </div>
            <div class="pagination-context-body pagination-context-mode" data-context-mode="matrix" hidden>
                <div class="pagination-context-meta" data-context-matrix-meta>业务表格</div>
                <div class="pagination-context-section pagination-context-fill-section">
                    <span class="pagination-context-label">填充</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button pagination-context-fill-button" data-color-palette-trigger="fill" data-office-preserve-selection title="设置选中单元格填充颜色">${officeIcon("table")}<span>填充颜色</span><i aria-hidden="true"></i></button>
                        <button type="button" class="pagination-context-button" data-context-command="clear-fill">清除填充</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">行</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button is-primary" data-context-command="matrix-row">＋ 新增行</button>
                        <button type="button" class="pagination-context-button" data-context-command="matrix-row-after">↓ 当前行下方插入</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="matrix-delete-row">删除当前行</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">列</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="matrix-column-before">← 左侧插列</button>
                        <button type="button" class="pagination-context-button" data-context-command="matrix-column-after">→ 右侧插列</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="matrix-delete-column">删除当前列</button>
                        <button type="button" class="pagination-context-button" data-context-command="merge">合并选中</button>
                        <button type="button" class="pagination-context-button" data-context-command="split">拆分单元格</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">表格前后</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="matrix-before-text">↑ 前置纯文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="matrix-before-rich">↑ 前置富文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="matrix-after-text">↓ 后置纯文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="matrix-after-rich">↓ 后置富文本</button>
                    </div>
                </div>
            </div>
            <div class="pagination-context-body pagination-context-mode" data-context-mode="sipoc" hidden>
                <div class="pagination-context-meta" data-context-sipoc-meta>1 行 × 10 列</div>
                <div class="pagination-context-section pagination-context-fill-section">
                    <span class="pagination-context-label">填充</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button pagination-context-fill-button" data-color-palette-trigger="fill" data-office-preserve-selection title="设置选中单元格填充颜色">${officeIcon("table")}<span>填充颜色</span><i aria-hidden="true"></i></button>
                        <button type="button" class="pagination-context-button" data-context-command="clear-fill">清除填充</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">SIPOC 表格</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-row">＋ 增加一行</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="sipoc-delete-row">删除当前行</button>
                        <button type="button" class="pagination-context-button" data-context-command="merge">合并选中</button>
                        <button type="button" class="pagination-context-button" data-context-command="split">拆分单元格</button>
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-column-before">← 左侧插列</button>
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-column-after">→ 右侧插列</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="sipoc-delete-column">删除当前列</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">步骤前后</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-before-text">前置纯文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-before-rich">前置富文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-after-text">后置纯文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-after-rich">后置富文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-inner-text">步骤内纯文本</button>
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-inner-rich">步骤内富文本</button>
                    </div>
                </div>
                <div class="pagination-context-section">
                    <span class="pagination-context-label">STEP</span>
                    <div class="pagination-context-grid">
                        <button type="button" class="pagination-context-button" data-context-command="sipoc-new-step">＋ 新 STEP</button>
                        <button type="button" class="pagination-context-button is-danger" data-context-command="sipoc-delete-step">删除 STEP</button>
                    </div>
                </div>
            </div>`;
        const contextCommandIcons = {
            "insert-table": "table",
            "insert-image": "image",
            "before-text": "text-before",
            "before-rich": "rich-before",
            "after-text": "text-after",
            "after-rich": "rich-after",
            "delete-block": "eraser",
            "row-before": "rows",
            "row-after": "rows",
            "batch-rows": "rows",
            "column-before": "columns",
            "column-after": "columns",
            "delete-row": "eraser",
            "delete-column": "eraser",
            "clear-fill": "eraser",
            merge: "merge",
            split: "split",
            format: "wrench",
            "clear-content": "eraser",
            "delete-table": "eraser",
            "matrix-row": "rows",
            "matrix-row-after": "rows",
            "matrix-delete-row": "eraser",
            "matrix-column-before": "columns",
            "matrix-column-after": "columns",
            "matrix-delete-column": "eraser",
            "matrix-before-text": "text-before",
            "matrix-before-rich": "rich-before",
            "matrix-after-text": "text-after",
            "matrix-after-rich": "rich-after",
            "sipoc-row": "rows",
            "sipoc-delete-row": "eraser",
            "sipoc-column-before": "columns",
            "sipoc-column-after": "columns",
            "sipoc-delete-column": "eraser",
            "sipoc-before-text": "text-before",
            "sipoc-before-rich": "rich-before",
            "sipoc-after-text": "text-after",
            "sipoc-after-rich": "rich-after",
            "sipoc-inner-text": "file",
            "sipoc-inner-rich": "module",
            "sipoc-new-step": "module",
            "sipoc-delete-step": "eraser",
            "section-add-below": "module",
            "section-add-numbered": "module",
            "flowchart-after-text": "text-after",
            "section-delete": "eraser",
            "section-page-portrait": "file",
            "section-page-landscape": "file",
            "flowchart-appendix-create": "flowchart",
            "flowchart-appendix-attach": "module",
        };
        contextDock
            .querySelectorAll("[data-context-command]")
            .forEach((button) => {
                const icon =
                    contextCommandIcons[button.dataset.contextCommand] || "wrench";
                button.insertAdjacentHTML("afterbegin", officeIcon(icon));
            });
        document.body.appendChild(contextDock);

        contextDock.addEventListener("mousedown", (event) => {
            if (event.target.closest("button")) event.preventDefault();
            event.stopPropagation();
        });
        contextDock.addEventListener("click", (event) => {
            event.stopPropagation();
            if (event.target.closest("[data-context-close]")) {
                hideContextDock();
                return;
            }
            const fillTrigger = event.target.closest(
                '[data-color-palette-trigger="fill"]'
            );
            if (fillTrigger) {
                openColorPalette("fill", fillTrigger);
                return;
            }
            const numberingButton = event.target.closest(
                "[data-numbering-level]"
            );
            if (numberingButton) {
                if (paragraphSelectionIds.size) {
                    setActiveParagraphNumbering(
                        Number(numberingButton.dataset.numberingLevel),
                        activeContextBlock?.dataset.numberStyle || "outline"
                    );
                }
                openNumberingPalette(
                    Number(numberingButton.dataset.numberingLevel),
                    numberingButton
                );
                return;
            }
            const levelButton = event.target.closest("[data-context-level]");
            if (levelButton) {
                setActiveParagraphLevel(Number(levelButton.dataset.contextLevel));
                return;
            }
            const commandButton = event.target.closest("[data-context-command]");
            if (!commandButton) return;
            if (commandButton.dataset.contextCommand === "clear-fill") {
                window.clearTableCellFill?.();
                return;
            }
            const mode = contextDock.dataset.mode;
            if (mode === "table" || (['matrix', 'sipoc'].includes(mode) && ['merge', 'split'].includes(commandButton.dataset.contextCommand))) {
                runTableCommand(commandButton.dataset.contextCommand, {
                    anchor: commandButton,
                });
            }
            else if (mode === "matrix") {
                runMatrixCommand(commandButton.dataset.contextCommand);
            }
            else if (mode === "sipoc") {
                runSipocCommand(commandButton.dataset.contextCommand);
            }
            else if (mode === "section") {
                runSectionCommand(commandButton.dataset.contextCommand);
            }
            else runParagraphCommand(commandButton.dataset.contextCommand);
        });

        document.addEventListener("focusin", (event) => {
            const matrixCell = event.target.closest?.(
                ".matrix-wrapper .premium-matrix td, .matrix-wrapper .premium-matrix th"
            );
            if (matrixCell) {
                activateMatrixContext(matrixCell);
                return;
            }
            const cell = event.target.closest?.(
                ".editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th"
            );
            if (cell) {
                activateTableContext(cell);
                return;
            }
            const sipocTarget = event.target.closest?.(
                ".sipoc-step .sipoc-table td, .sipoc-step .sipoc-table th, .sipoc-step .sipoc-header [contenteditable='true']"
            );
            if (sipocTarget) {
                activateSipocContext(sipocTarget);
                return;
            }
            const sectionTitle = event.target.closest?.(
                "h2.section-title, h1.page-title[data-module-key='countersign-title']"
            );
            if (sectionTitle) {
                activateSectionContext(sectionTitle);
                return;
            }
            const block = event.target.closest?.(".para-block, .rich-block");
            if (block) activateParagraphContext(block);
        });

        document.addEventListener("click", (event) => {
            if (event.target.closest?.("#pagination-context-dock")) return;
            const matrixCell = event.target.closest?.(
                ".matrix-wrapper .premium-matrix td, .matrix-wrapper .premium-matrix th"
            );
            if (matrixCell) {
                activateMatrixContext(matrixCell);
                return;
            }
            const cell = event.target.closest?.(
                ".editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th"
            );
            if (cell) {
                activateTableContext(cell);
                return;
            }
            const sipocTarget = event.target.closest?.(
                ".sipoc-step .sipoc-table td, .sipoc-step .sipoc-table th, .sipoc-step .sipoc-header"
            );
            if (sipocTarget) {
                activateSipocContext(sipocTarget);
                return;
            }
            const sectionTitle = event.target.closest?.(
                "h2.section-title, h1.page-title[data-module-key='countersign-title']"
            );
            if (sectionTitle) {
                activateSectionContext(sectionTitle);
                return;
            }
            const block = event.target.closest?.(".para-block, .rich-block");
            if (block) {
                activateParagraphContext(block);
                return;
            }
            const directEditable = event.target.closest?.(
                "[contenteditable='true']"
            );
            if (directEditable) {
                logicalSelectionAnchor = null;
                window.clearTableSelection?.();
                removeCellSelectionDecorations();
                hideSelectionToolbar();
                hideEditorContextMenu();
                hideContextDock();
                return;
            }
            if (
                !event.target.closest?.(
                    ".top-ribbon, #rt-toolbar, #pagination-color-palette, #pagination-numbering-palette, #pagination-batch-row-popover, #comment-panel, #comment-input-popup"
                )
            ) {
                logicalSelectionAnchor = null;
                window.clearTableSelection?.();
                removeCellSelectionDecorations();
                window.getSelection()?.removeAllRanges();
                hideSelectionToolbar();
                hideEditorContextMenu();
                hideContextDock();
            }
        });

        let dockScrollFrame = 0;
        document.addEventListener(
            "scroll",
            (event) => {
                if (contextDock.hidden || dockScrollFrame ||
                    (event.target !== document && event.target.id !== "document-wrapper")) return;
                dockScrollFrame = window.requestAnimationFrame(() => {
                    dockScrollFrame = 0;
                    if (contextDock.hidden) return;
                    positionContextDock(
                        activeMatrixCell || activeTableCell || activeSipocCell ||
                        activeSectionTitle || activeContextBlock || contextDock.__paginationAnchor
                    );
                });
            },
            { capture: true, passive: true }
        );
        window.addEventListener("resize", () => {
            const anchor =
                activeMatrixCell ||
                activeTableCell ||
                activeSipocCell ||
                activeSectionTitle ||
                activeContextBlock;
            if (anchor && !contextDock?.hidden) positionContextDock(anchor);
        });

        let selectionUiFrame = 0;
        document.addEventListener("selectionchange", () => {
            // Native caret movement can emit several selection events before a
            // paint. Read the latest selection once, not once per queued event.
            if (selectionUiFrame) return;
            selectionUiFrame = window.requestAnimationFrame(() => {
                selectionUiFrame = 0;
                const selected = document.querySelectorAll(".cell-selected").length;
                if (activeTableWrapper) syncTableContext();
                const miniToolbar = document.getElementById("rt-toolbar");
                if (
                    document.activeElement &&
                    ((miniToolbar &&
                        miniToolbar.contains(document.activeElement)) ||
                        document.activeElement.matches?.(
                            "[data-office-select], [data-mini-select]"
                        ))
                ) {
                    return;
                }
                const selection = window.getSelection();
                const liveRange = captureEditableRange(true, selection);
                if (liveRange) savedEditableRange = liveRange;
                if (
                    (!selection || selection.isCollapsed) &&
                    selected < 2 &&
                    !paragraphSelectionIds.size
                ) {
                    hideSelectionToolbar();
                    syncFormattingControls();
                } else {
                    positionSelectionToolbar();
                }
            });
        });

        document.addEventListener("mouseup", (event) => {
            if (event.target.closest?.("#rt-toolbar, #pagination-context-menu")) return;
            window.setTimeout(syncSelectionToolbarPosition, 20);
        });

        document.addEventListener("keydown", (event) => {
            if (event.key !== "Escape") return;
            clearResizeMarkers();
            resizeSourceCell = null;
            document.body.classList.remove("pagination-column-resizing");
            window.clearTableSelection?.();
            clearParagraphSelection();
            hideEditorContextMenu();
            hideContextDock();
        });
    }

    function hideEditorContextMenu() {
        if (contextMenu && !contextMenu.hidden) contextMenu.hidden = true;
        if (document.body.classList.contains("pagination-menu-rail")) {
            document.body.classList.remove("pagination-menu-rail");
            document.body.style.removeProperty("--pagination-menu-shift");
        }
    }

    function setEditorContextMenuMode(mode) {
        if (!contextMenu) return;
        contextMenu.dataset.mode = mode;
        contextMenu.querySelectorAll("[data-menu-scope]").forEach((section) => {
            const scopes = (section.dataset.menuScope || "").split(/\s+/);
            section.hidden = !scopes.includes("all") && !scopes.includes(mode);
        });
    }

    function positionEditorContextMenu(clientX, clientY, anchorNode = null) {
        if (!contextMenu) return;
        const padding = 12;
        const page = anchorNode?.closest?.(PAGE_SELECTOR);
        const ribbonBottom =
            officeRibbon?.getBoundingClientRect().bottom || padding;
        contextMenu.hidden = false;
        contextMenu.style.left = "0";
        contextMenu.style.top = "0";
        const rect = contextMenu.getBoundingClientRect();
        const pageRect = page?.getBoundingClientRect();
        let left = Math.max(
            padding,
            Math.min(innerWidth - rect.width - padding, clientX)
        );
        if (pageRect) {
            const rightSpace = innerWidth - pageRect.right;
            const leftSpace = pageRect.left;
            if (rightSpace >= rect.width + padding * 2) {
                left = pageRect.right + padding;
            } else if (leftSpace >= rect.width + padding * 2) {
                left = pageRect.left - rect.width - padding;
            } else {
                document.body.classList.add("pagination-menu-rail");
                left = innerWidth - rect.width - padding;
                const shift = Math.max(
                    0,
                    pageRect.right + padding - left
                );
                document.body.style.setProperty(
                    "--pagination-menu-shift",
                    window.EditorGeometry.viewportPixels(shift)
                );
            }
        }
        const top = Math.max(
            ribbonBottom + 8,
            Math.min(innerHeight - rect.height - padding, clientY)
        );
        contextMenu.style.left = window.EditorGeometry.viewportPixels(left);
        contextMenu.style.top = window.EditorGeometry.viewportPixels(top);
    }

    function runEditorContextMenuCommand(command) {
        if (command.startsWith("format-")) {
            executeUnifiedFormatting(command.slice(7));
        } else if (command.startsWith("table-")) {
            runTableCommand(command.slice(6));
        } else if (command.startsWith("sipoc-")) {
            runSipocCommand(command);
        } else if (command.startsWith("paragraph-")) {
            runParagraphCommand(command.slice(10));
        }
        hideEditorContextMenu();
    }

    function installEditorContextMenu() {
        if (document.getElementById("pagination-context-menu")) {
            contextMenu = document.getElementById("pagination-context-menu");
            return;
        }
        contextMenu = document.createElement("div");
        contextMenu.id = "pagination-context-menu";
        contextMenu.className = "pagination-editor-menu no-print";
        contextMenu.hidden = true;
        contextMenu.setAttribute("contenteditable", "false");
        contextMenu.setAttribute("role", "menu");
        contextMenu.innerHTML = `
            <div class="pagination-editor-menu-section" data-menu-scope="all">
                <div class="pagination-editor-menu-quick" role="toolbar" aria-label="快速格式">
                    <button type="button" data-menu-command="format-bold" title="加粗"><strong>B</strong></button>
                    <button type="button" data-menu-command="format-italic" title="斜体"><em>I</em></button>
                    <button type="button" data-menu-command="format-underline" title="下划线"><u>U</u></button>
                    <button type="button" data-menu-command="format-strikeThrough" title="删除线"><s>S</s></button>
                    <button type="button" data-menu-command="format-justifyLeft" title="左对齐">≡</button>
                    <button type="button" data-menu-command="format-justifyCenter" title="居中">☰</button>
                    <button type="button" data-menu-command="format-justifyRight" title="右对齐">≣</button>
                    <button type="button" class="is-color" data-color-palette-trigger="text" title="文字颜色"><strong>A</strong></button>
                    <button type="button" class="is-highlight" data-color-palette-trigger="highlight" title="文字高亮">▰</button>
                </div>
            </div>
            <div class="pagination-editor-menu-section" data-menu-scope="paragraph">
                <button type="button" class="pagination-editor-menu-row" data-menu-command="paragraph-insert-table"><span>▦</span>插入表格</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="paragraph-insert-image"><span>▧</span>插入图片</button>
                <span class="pagination-editor-menu-separator"></span>
                <button type="button" class="pagination-editor-menu-row has-submenu" data-numbering-level="1"><span>1.</span>1级编号</button>
                <button type="button" class="pagination-editor-menu-row has-submenu" data-numbering-level="2"><span>1.1</span>2级编号</button>
                <button type="button" class="pagination-editor-menu-row has-submenu" data-numbering-level="3"><span>1.1.1</span>3级编号</button>
                <span class="pagination-editor-menu-separator"></span>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="paragraph-before-text"><span>↑</span>段前插入纯文本</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="paragraph-before-rich"><span>↑</span>段前插入富文本</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="paragraph-after-text"><span>↓</span>段后插入纯文本</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="paragraph-after-rich"><span>↓</span>段后插入富文本</button>
            </div>
            <div class="pagination-editor-menu-section" data-menu-scope="table">
                <button type="button" class="pagination-editor-menu-row has-submenu" data-color-palette-trigger="fill"><span class="office-menu-fill-icon"></span>填充颜色</button>
                <span class="pagination-editor-menu-separator"></span>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="table-merge"><span>⊞</span>合并选中单元格</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="table-split"><span>⊟</span>拆分单元格</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="table-row-before"><span>↑</span>在上方插入行</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="table-row-after"><span>↓</span>在下方插入行</button>
                <button type="button" class="pagination-editor-menu-row has-submenu" data-menu-command="table-batch-rows"><span>↕</span>批量插入行...</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="table-column-before"><span>←</span>在左侧插入列</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="table-column-after"><span>→</span>在右侧插入列</button>
                <span class="pagination-editor-menu-separator"></span>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="table-clear-content"><span>⌫</span>清除内容</button>
                <button type="button" class="pagination-editor-menu-row is-danger" data-menu-command="table-delete-row"><span>−</span>删除行</button>
                <button type="button" class="pagination-editor-menu-row is-danger" data-menu-command="table-delete-column"><span>−</span>删除列</button>
                <button type="button" class="pagination-editor-menu-row is-danger" data-menu-command="table-delete-table"><span>×</span>删除表格</button>
            </div>
            <div class="pagination-editor-menu-section" data-menu-scope="sipoc">
                <button type="button" class="pagination-editor-menu-row" data-menu-command="sipoc-row"><span>＋</span>增加一行</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="sipoc-column-before"><span>←</span>左侧插列</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="sipoc-column-after"><span>→</span>右侧插列</button>
                <span class="pagination-editor-menu-separator"></span>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="sipoc-before-text"><span>↑</span>段前插入纯文本</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="sipoc-before-rich"><span>↑</span>段前插入富文本</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="sipoc-after-text"><span>¶</span>段后插入纯文本</button>
                <button type="button" class="pagination-editor-menu-row" data-menu-command="sipoc-after-rich"><span>✚</span>段后插入富文本</button>
            </div>`;
        document.body.appendChild(contextMenu);

        contextMenu.addEventListener("mousedown", (event) => {
            event.preventDefault();
            event.stopPropagation();
        });
        contextMenu.addEventListener("click", (event) => {
            event.stopPropagation();
            const colorTrigger = event.target.closest(
                "[data-color-palette-trigger]"
            );
            if (colorTrigger) {
                openColorPalette(
                    colorTrigger.dataset.colorPaletteTrigger,
                    colorTrigger
                );
                return;
            }
            const numberingTrigger = event.target.closest(
                "[data-numbering-level]"
            );
            if (numberingTrigger) {
                openNumberingPalette(
                    Number(numberingTrigger.dataset.numberingLevel),
                    numberingTrigger
                );
                return;
            }
            const button = event.target.closest("[data-menu-command]");
            if (!button) return;
            if (button.dataset.menuCommand === "table-batch-rows") {
                runTableCommand("batch-rows", { anchor: button });
                return;
            }
            runEditorContextMenuCommand(button.dataset.menuCommand);
        });
        document.addEventListener("contextmenu", (event) => {
            if (event.target.closest?.("#pagination-context-menu")) return;
            hideEditorContextMenu();
        });
        document.addEventListener("click", (event) => {
            if (!event.target.closest?.("#pagination-context-menu")) {
                hideEditorContextMenu();
            }
        });
        document.addEventListener(
            "scroll",
            () => {
                hideEditorContextMenu();
                const toolbar = document.getElementById("rt-toolbar");
                if (
                    toolbar &&
                    !toolbar.classList.contains("opacity-0") &&
                    selectionToolbarBounds()
                ) {
                    positionSelectionToolbar();
                }
            },
            { passive: true }
        );
        window.addEventListener("resize", () => {
            hideEditorContextMenu();
            syncSelectionToolbarPosition();
        });
    }

    const clipboardTextStyles = [
        "color", "font-family", "font-size", "font-style", "font-weight",
        "text-decoration-line", "text-decoration-style", "text-decoration-color",
        "text-align", "line-height", "white-space",
    ];
    const clipboardInlineStyles = [...clipboardTextStyles, "background-color", "vertical-align", "list-style-type", "margin-left", "padding-left"];
    const clipboardSourceStyles = [...clipboardInlineStyles, "width", "height"];

    function clipboardStyleValue(style, property) {
        const value = style?.getPropertyValue(property);
        if (!value || /(?:url|expression|var|attr|env)\s*\(|javascript:|[\\{};]/i.test(value)) return "";
        // Preserve intentional line breaks without forcing source cells beyond the paper width.
        if (property === "white-space" && !["normal", "pre-line", "pre-wrap", "break-spaces"].includes(value)) return "";
        return value;
    }

    // Office HTML uses class rules such as td.xl65, while browser selections usually carry inline CSS.
    // Resolve common tag, class, id and descendant rules within the inert clipboard fragment.
    function inlineClipboardRules(content) {
        const rules = [];
        if (typeof CSSStyleSheet === "undefined" || !CSSStyleSheet.prototype.replaceSync) return;
        for (const style of content.querySelectorAll("style")) {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(style.textContent.replace(/^\s*<!--|-->\s*$/g, ""));
            for (const rule of sheet.cssRules) {
                if (rule.type !== CSSRule.STYLE_RULE) continue;
                for (const selector of rule.selectorText.split(",")) {
                    if (!/^[\w.*#>\s-]+$/.test(selector)) continue;
                    const counts = [/#/g, /\./g, /(?:^|[\s>])[\w-]+/g].map(re => (selector.trim().match(re) || []).length);
                    rules.push({ selector, counts, style: rule.style });
                }
            }
        }
        rules.sort((a,b) => a.counts[0]-b.counts[0] || a.counts[1]-b.counts[1] || a.counts[2]-b.counts[2]);
        const originals = new Map();
        function merge(target, style) {
            for (const property of clipboardSourceStyles) {
                const value = clipboardStyleValue(style, property);
                const priority = style.getPropertyPriority(property);
                if (value && (priority || !target.getPropertyPriority(property))) target.setProperty(property, value, priority);
            }
        }
        for (const rule of rules) {
            for (const node of content.querySelectorAll(rule.selector)) {
                if (!node.style) continue;
                if (!originals.has(node)) originals.set(node, node.style.cssText);
                merge(node.style, rule.style);
            }
        }
        const inline = document.createElement("span").style;
        for (const [node, original] of originals) {
            inline.cssText = original;
            merge(node.style, inline);
        }
    }

    function copyClipboardStyles(source, target, properties) {
        for (const property of properties) {
            const value = clipboardStyleValue(source, property);
            if (!value) continue;
            const priority = ["background-color", "white-space"].includes(property) ? "important" : "";
            target.setProperty(property, value, priority);
        }
    }

    // ---- 20261130 table paste fix helpers ----------------------------------
    function clipboardCellPlainText(cell) {
        const holder = document.createElement("template");
        holder.innerHTML = String(cell?.innerHTML || "")
            .replace(/<br\b[^>]*>/gi, "\n")
            .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n");
        return String(holder.content.textContent || "")
            .replace(/\u00a0/g, " ")
            .replace(/[ \t]*\n[ \t]*/g, "\n")
            .replace(/\n{2,}/g, "\n")
            .trim();
    }

    function isHiddenClipboardNode(node) {
        const style = String(node?.getAttribute?.("style") || "").replace(/\s+/g, "").toLowerCase();
        return style.includes("display:none") || style.includes("visibility:hidden");
    }

    // Expand a clipboard table into a rectangular text grid. Merged cells
    // keep their text in the top-left slot; Excel hidden rows/cells are skipped.
    function clipboardTableTextGrid(table) {
        const grid = [];
        let outRow = 0;
        Array.from(table?.rows || []).forEach((row) => {
            if (isHiddenClipboardNode(row)) return;
            grid[outRow] = grid[outRow] || [];
            let column = 0;
            Array.from(row.cells).forEach((cell) => {
                if (isHiddenClipboardNode(cell)) return;
                while (grid[outRow][column] !== undefined) column += 1;
                const text = clipboardCellPlainText(cell);
                const rowSpan = Math.max(1, Number(cell.rowSpan) || 1);
                const colSpan = Math.max(1, Number(cell.colSpan) || 1);
                for (let dr = 0; dr < rowSpan; dr += 1) {
                    grid[outRow + dr] = grid[outRow + dr] || [];
                    for (let dc = 0; dc < colSpan; dc += 1) {
                        grid[outRow + dr][column + dc] = dr || dc ? "" : text;
                    }
                }
                column += colSpan;
            });
            outRow += 1;
        });
        const width = Math.max(0, ...grid.map((values) => values.length));
        return grid
            .filter(Boolean)
            .map((values) => Array.from({ length: width }, (_, index) => values[index] ?? ""));
    }

    function contentTableCellFor(target) {
        const cell = target?.closest?.("td, th");
        if (!cell || !cell.closest("#document-wrapper")) return null;
        const table = cell.closest("table");
        if (!table || table.classList.contains("print-table")) return null;
        return cell.isContentEditable ? cell : null;
    }

    function placeCaretInside(element) {
        const selection = window.getSelection();
        const current = selection?.rangeCount ? selection.getRangeAt(0) : null;
        if (current && element.contains(current.startContainer)) return;
        const range = document.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
        selection?.removeAllRanges();
        selection?.addRange(range);
    }

    function insertPlainClipboardText(target, text) {
        const editable = target?.isContentEditable
            ? target.closest("[contenteditable='true']") || target
            : null;
        if (!editable) return false;
        if (document.activeElement !== editable) editable.focus({ preventScroll: true });
        placeCaretInside(target.closest("td, th") || editable);
        if (document.execCommand("insertText", false, text)) return true;
        const selection = window.getSelection();
        if (!selection?.rangeCount) return false;
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode(text);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        editable.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
    }

    function setClipboardCellText(cell, text) {
        const nodes = [];
        String(text || "").split("\n").forEach((line, index) => {
            if (index) nodes.push(document.createElement("br"));
            if (line) nodes.push(document.createTextNode(line));
        });
        if (!nodes.length) nodes.push(document.createElement("br"));
        cell.replaceChildren(...nodes);
    }

    // Excel-like paste: fill the existing table from the current cell
    // instead of creating a second table next to it.
    function fillTableFromClipboardGrid(startCell, grid) {
        const table = startCell.closest("table");
        const rows = Array.from(table.rows);
        const firstRow = rows.indexOf(startCell.parentElement);
        const firstColumn = startCell.cellIndex;
        if (firstRow < 0 || firstColumn < 0) return { filled: 0, skipped: 0 };
        let filled = 0;
        let skipped = 0;
        grid.forEach((values, rowOffset) => {
            const row = rows[firstRow + rowOffset];
            values.forEach((value, columnOffset) => {
                const cell = row?.cells[firstColumn + columnOffset];
                if (!cell || !cell.isContentEditable) {
                    if (String(value).trim()) skipped += 1;
                    return;
                }
                setClipboardCellText(cell, value);
                filled += 1;
            });
        });
        return { filled, skipped };
    }
    // ------------------------------------------------------------------------

    function sanitizedClipboardCellHtml(sourceCell, useTableTemplate = false) {
        // Keep the source detached throughout sanitization, including URL-bearing elements.
        const container = document.createElement("template");
        container.innerHTML = sourceCell?.innerHTML || "<br>";
        const content = container.content;
        content.querySelectorAll("script,style,iframe,object,embed,form,input,button,textarea,select,link,meta,svg,math,template,noscript").forEach(node => node.remove());
        // 20261130: nested tables are flattened to readable text. Keep cell
        // boundaries (spaces) and row boundaries (<br>) instead of "A1B1".
        Array.from(content.querySelectorAll("table")).reverse().forEach((nested) => {
            const fragment = document.createDocumentFragment();
            Array.from(nested.rows).forEach((row, index) => {
                if (index) fragment.appendChild(document.createElement("br"));
                const values = Array.from(row.cells)
                    .map((cell) => clipboardCellPlainText(cell).replace(/\s+/g, " ").trim())
                    .filter(Boolean);
                fragment.appendChild(document.createTextNode(values.join("  ")));
            });
            nested.replaceWith(fragment);
        });
        const allowed = new Set(["BR","B","STRONG","I","EM","U","S","STRIKE","SPAN","P","DIV","UL","OL","LI","SUB","SUP","FONT"]);
        for (const node of content.querySelectorAll("*")) {
            if (!allowed.has(node.tagName)) {
                node.replaceWith(...node.childNodes);
                continue;
            }
            const clean = content.ownerDocument.createElement(node.tagName === "FONT" ? "span" : node.localName);
            if (!useTableTemplate) {
                if (node.tagName === "FONT") {
                    clean.style.color = node.getAttribute("color") || "";
                    clean.style.fontFamily = node.getAttribute("face") || "";
                    const fontSizes = ["x-small", "small", "medium", "large", "x-large", "xx-large", "xxx-large"];
                    clean.style.fontSize = fontSizes[Number(node.getAttribute("size")) - 1] || "";
                }
                clean.style.textAlign = node.getAttribute("align") || "";
                copyClipboardStyles(node.style, clean.style, clipboardInlineStyles);
                if (clean.matches("span") && (clean.style.fontFamily || clean.style.fontSize || clean.style.lineHeight)) {
                    clean.dataset.v34TypographyExplicit = "true";
                }
            }
            // Move sanitized nodes inside the inert fragment without connecting source contents to the page.
            clean.replaceChildren(...node.childNodes);
            node.replaceWith(clean);
        }
        return container.innerHTML || "<br>";
    }

    function clipboardDimension(element, property, percentBase = 0) {
        const raw = element.style[property] || element.getAttribute(property) || "";
        const length = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(px|pt|pc|in|cm|mm|%)?\s*$/i.exec(raw);
        if (!length) return 0;
        const scale = { px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, "%": percentBase / 100 };
        return Number(length[1]) * scale[(length[2] || "px").toLowerCase()];
    }

    function importClipboardColumnWidths(source, table) {
        // Clipboard fragments are detached. Use their declarations rather
        // than measuring zero-width DOM nodes or counting a merged heading.
        const grid = buildTableGrid(table);
        if (!grid.columnCount) return;
        const content = getContentCell(document.activeElement?.closest(PAGE_SELECTOR));
        const availableWidth = content?.clientWidth || document.documentElement.clientWidth;
        const base = clipboardDimension(source, "width", availableWidth) || availableWidth;
        const widths = Array(grid.columnCount).fill(0);
        let index = 0;
        for (const col of source.querySelectorAll(":scope > colgroup > col")) {
            const width = clipboardDimension(col, "width", base);
            for (let i = 0; i < col.span && index < widths.length; i++) widths[index++] = width;
        }
        grid.origins.forEach(({row, column, colSpan}, cell) => {
            if (colSpan === 1 && !widths[column]) {
                const src = source.rows[row]?.cells[cell.cellIndex];
                if (src) widths[column] = clipboardDimension(src, "width", base);
            }
        });
        const known = widths.filter(width => width > 0);
        if (!known.length) return;
        const sum = known.reduce((total, width) => total + width, 0);
        const missing = widths.length - known.length;
        const fallback = missing && sum < base ? (base - sum) / missing : sum / known.length;
        applyTableColumnPercentages(table, widths.map(width => width || fallback));
    }

    function buildEditableClipboardTable(sourceTable, index = 0) {
        if (!sourceTable) return null;
        const uid = `clipboard-table-${Date.now()}-${index}-${Math.random()
            .toString(36)
            .slice(2, 7)}`;
        const wrapper = document.createElement("div");
        wrapper.className = "editable-table-wrapper relative group/table";
        wrapper.dataset.uid = uid;
        const table = document.createElement("table");
        table.className = "editable-table clipboard-editable-table template-matrix-table";
        table.dataset.uid = uid;
        table.style.width = "100%";
        table.style.tableLayout = "fixed";
        // Pagination clones the real thead for display and serializes it once.
        const thead = sourceTable.tHead ? table.createTHead() : null;
        const tbody = table.createTBody();
        Array.from(sourceTable.rows || []).forEach((sourceRow) => {
            const row = document.createElement("tr");
            let height = clipboardDimension(sourceRow, "height");
            Array.from(sourceRow.cells || []).forEach((sourceCell) => {
                const tag = sourceCell.tagName === "TH" || sourceRow.parentElement.tagName === "THEAD" ? "th" : "td";
                const cell = document.createElement(tag);
                // A zero span extends through its source row group only.
                const remainingRows = sourceRow.parentElement.rows.length - sourceRow.sectionRowIndex;
                const rowSpan = Math.min(sourceCell.rowSpan || remainingRows, remainingRows);
                const colSpan = Math.max(
                    1,
                    Number.parseInt(sourceCell.getAttribute("colspan") || "1", 10) ||
                        1
                );
                if (rowSpan > 1) cell.rowSpan = rowSpan;
                if (colSpan > 1) cell.colSpan = colSpan;
                cell.contentEditable = "true";
                cell.innerHTML = sanitizedClipboardCellHtml(sourceCell, true);
                // Keep authored whitespace (notably quoted spreadsheet cells) with the template's typography.
                const whiteSpace = clipboardStyleValue(sourceCell.style, "white-space");
                if (whiteSpace && whiteSpace !== "normal") cell.style.setProperty("white-space", whiteSpace, "important");
                if (rowSpan === 1) height = Math.max(height, clipboardDimension(sourceCell, "height"));
                row.appendChild(cell);
            });
            if (height) row.style.height = `${height}px`;
            const group = thead && sourceRow.parentElement === sourceTable.tHead ? thead : tbody;
            group.appendChild(row);
        });
        if (!table.querySelector("td, th")) {
            const row = tbody.rows[0] || tbody.insertRow();
            const cell = row.insertCell();
            cell.contentEditable = "true";
            cell.innerHTML = "<br>";
        }
        importClipboardColumnWidths(sourceTable, table);
        wrapper.appendChild(table);
        ensureLogicalTableId(wrapper);
        return wrapper;
    }

    function tableFromClipboardText(text) {
        const input = String(text || "").replace(/\r\n?/g, "\n");
        if (!input.includes("\t")) return null;
        // Spreadsheet clipboard TSV quotes multiline fields, tabs and double
        // quotes. Consume a complete quoted field before looking for its edge.
        const field = /"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*)/y;
        const rows = [];
        let row = [];
        let pos = 0;
        while (pos <= input.length) {
            field.lastIndex = pos;
            const match = field.exec(input);
            row.push(match[1] === undefined ? match[2] : match[1].replace(/""/g, '"'));
            pos = field.lastIndex;
            const delimiter = input[pos++];
            if (delimiter === "\t") continue;
            rows.push(row);
            row = [];
            if (!delimiter || pos === input.length) break;
        }
        if (!rows.length || rows[0].length < 2 || rows.some(row => row.length !== rows[0].length)) return null;
        // 20261130: a single tabbed line, or text indented with leading tabs
        // (an empty first column), is ordinary text rather than a table.
        if (rows.length < 2) return null;
        const emptyColumn = rows[0].some((_, column) =>
            rows.every((values) => !String(values[column] || "").trim())
        );
        if (emptyColumn) return null;
        const table = document.createElement("table");
        const tbody = document.createElement("tbody");
        rows.forEach((values) => {
            const row = document.createElement("tr");
            values.forEach((value) => {
                const cell = document.createElement("td");
                if (/\s/.test(value)) cell.style.whiteSpace = "pre-wrap";
                const lines = value.split("\n");
                lines.forEach((line, index) => {
                    if (index) cell.appendChild(document.createElement("br"));
                    cell.appendChild(document.createTextNode(line));
                });
                row.appendChild(cell);
            });
            tbody.appendChild(row);
        });
        table.appendChild(tbody);
        return table;
    }

    function createRichBlockForClipboard(target) {
        const block = document.createElement("div");
        block.className = "rich-block group/rb flex gap-2 items-start";
        block.dataset.level = "0";
        const template = document.getElementById("rich-template-src");
        if (template) {
            block.innerHTML = template.innerHTML;
        } else {
            block.innerHTML =
                '<div class="flex-grow min-w-0"><div class="rich-text-content" contenteditable="true"><br></div><div class="rich-content-area"></div></div>';
        }
        const anchor = target?.closest?.(
            ".sipoc-step, .matrix-wrapper, .para-block, .rich-block, .work-content-item, h2.section-title"
        );
        if (anchor?.parentNode) {
            anchor.parentNode.insertBefore(block, anchor.nextSibling);
            splitParagraphAtInsertion(anchor, "after", block);
        } else {
            getContentCell(target?.closest?.(PAGE_SELECTOR))?.appendChild(block);
        }
        return block;
    }

    function clipboardInsertionPoint(target) {
        const currentWrapper = target?.closest?.(".editable-table-wrapper");
        const richBlock = target?.closest?.(".rich-block");
        const area = richBlock?.querySelector(".rich-content-area");
        if (area) {
            return {
                area,
                reference:
                    currentWrapper?.parentElement === area ? currentWrapper : null,
                block: richBlock,
            };
        }
        const block = createRichBlockForClipboard(target);
        return {
            area: block?.querySelector(".rich-content-area") || null,
            reference: null,
            block,
        };
    }

    function unwrapCopiedTablePages(content) {
        // Native copying across our printed pages wraps the selected rows in
        // page-layout tables, including repeated headings on subsequent pages.
        const pages = Array.from(content.querySelectorAll(PAGE_SELECTOR));
        if (pages.length < 2) return;
        const bodies = pages.map(getContentCell);
        if (bodies.some(body => !body)) return;
        const seen = new Set();
        const hasFragments = bodies.some(body =>
            Array.from(body.querySelectorAll(".editable-table-wrapper > table.editable-table[data-pagination-logical-table-id]")).some(table => {
                const id = table.dataset.paginationLogicalTableId;
                if (!id) return false;
                if (seen.has(id)) return true;
                seen.add(id);
                return false;
            })
        );
        if (!hasFragments) return;
        pages.forEach((page, index) => {
            const body = bodies[index];
            body.querySelectorAll(".no-print, .pagination-continuation-label").forEach(node => node.remove());
            page.replaceWith(...body.childNodes);
        });
        mergeLogicalTableFragments(content);
    }

    function clipboardTextAroundTables(content, tables) {
        const range = document.createRange();
        const chunks = [];
        range.selectNodeContents(content);
        for (const table of [...tables, null]) {
            if (table) range.setEndBefore(table);
            else range.setEnd(content, content.childNodes.length);
            const holder = document.createElement("template");
            holder.content.append(range.cloneContents());
            holder.content.querySelectorAll("style, script, title, head").forEach(node => node.remove());
            chunks.push(holder.content.textContent.trim() ? sanitizedClipboardCellHtml(holder) : null);
            if (table) range.setStartAfter(table);
        }
        return chunks;
    }

    function pasteMixedTableBlocks(editable, range, chunks, wrappers) {
        let block = editable.closest(".para-block, .rich-block");
        const tailRange = document.createRange();
        tailRange.selectNodeContents(editable);
        tailRange.setStart(range.endContainer, range.endOffset);
        const tail = tailRange.extractContents();
        range.deleteContents();
        let area = richContentArea(block);
        const oldObjects = Array.from(area?.childNodes || []);
        if (chunks[0]) editable.insertAdjacentHTML("beforeend", chunks[0]);
        wrappers.forEach((wrapper, index) => {
            if (!area || index > 0) {
                block = createRichBlockForClipboard(block);
                area = richContentArea(block);
                if (index && chunks[index]) blockTextEditable(block).innerHTML = chunks[index];
            }
            area.appendChild(wrapper);
        });
        const last = chunks[chunks.length - 1];
        if (last || tail.hasChildNodes() || oldObjects.length) {
            block = createRichBlockForClipboard(block);
            const text = blockTextEditable(block);
            text.innerHTML = last || "";
            text.appendChild(tail);
            richContentArea(block).append(...oldObjects);
        }
    }

    function copyAuthoredText(event) {
        // Native rich copy bakes the paper and editor focus colors into otherwise
        // unhighlighted text. Serialize authored inline content for a text range;
        // let the browser handle objects, structured selections and cut normally.
        const selection = window.getSelection();
        if (event.defaultPrevented || !event.clipboardData || !selection || selection.rangeCount !== 1 ||
            selection.isCollapsed || paragraphSelectionIds.size ||
            document.querySelectorAll("#document-wrapper .cell-selected").length > 1) return;
        const range = selection.getRangeAt(0);
        const host = editableRootForNode(range.startContainer);
        if (!host?.matches(".rich-text-content, td, th") || host !== editableRootForNode(range.endContainer) ||
            !host.contains(event.target) && event.target !== document.body) return;
        const text = selection.toString();
        if (!text) return;
        const objects = ".math-formula, [contenteditable=false], .no-print";
        const inline = "span, font, b, strong, i, em, u, s, strike, sub, sup, mark, br, a";
        let fragment = range.cloneContents();
        if (fragment.querySelector(objects) ||
            Array.from(fragment.querySelectorAll("*")).some(node => !node.matches(inline))) return;
        let source = range.commonAncestorContainer;
        if (source.nodeType !== Node.ELEMENT_NODE) source = source.parentElement;
        while (source && source !== host) {
            if (source.matches(objects) || !source.matches(inline + ", p, div")) return;
            const block = source.matches("p, div");
            const parent = block ? document.createElement("span") : source.cloneNode(false);
            if (block) copyClipboardStyles(source.style, parent.style, clipboardInlineStyles);
            parent.appendChild(fragment);
            fragment = parent;
            source = source.parentElement;
        }
        const holder = document.createElement("div");
        const run = document.createElement("span");
        copyClipboardStyles(getComputedStyle(host), run.style, clipboardTextStyles);
        run.appendChild(fragment);
        holder.appendChild(run);
        for (const node of holder.querySelectorAll("[data-cid], [id]")) {
            node.removeAttribute("id");
            if (node.hasAttribute("data-cid")) {
                node.removeAttribute("data-cid");
                node.classList.remove("comment-anchor", "comment-focus", "resolved");
            }
        }
        event.clipboardData.setData("text/html", holder.innerHTML);
        event.clipboardData.setData("text/plain", text);
        event.preventDefault();
    }

    function installExternalTablePaste() {
        if (document.body.dataset.paginationClipboardTables === VERSION) return;
        document.body.dataset.paginationClipboardTables = VERSION;
        document.addEventListener("copy", copyAuthoredText);
        document.addEventListener(
            "paste",
            (event) => {
                const target = event.target?.closest?.("#document-wrapper *");
                if (!target || target.closest(".logo-zone") || window.editorCanModifyDocument?.() === false) return;
                const html = event.clipboardData?.getData("text/html") || "";
                const text = event.clipboardData?.getData("text/plain") || "";
                const parser = document.createElement("template");
                parser.innerHTML = html;
                unwrapCopiedTablePages(parser.content);
                const sourceTables = Array.from(parser.content.querySelectorAll("table"))
                    .filter(table => !table.parentElement?.closest("table"));
                if (sourceTables.length) inlineClipboardRules(parser.content);
                const chunks = sourceTables.length ? clipboardTextAroundTables(parser.content, sourceTables) : [];
                const mixed = chunks.some(chunk => chunk !== null);
                const editable = target.closest(".rich-text-content");
                const selection = window.getSelection();
                const range = selection?.rangeCount === 1 ? selection.getRangeAt(0) : null;
                const atTextSelection = editable && range && editable.contains(range.commonAncestorContainer) &&
                    blockTextEditable(editable.closest(".para-block, .rich-block")) === editable;
                if (mixed && !atTextSelection) return;
                if (!sourceTables.length) {
                    // Some clipboard providers include a plain HTML <pre> or
                    // <span> with exactly the same TSV alongside text/plain.
                    const compact = value => value.replace(/\s+/g, " ").trim();
                    const plainEquivalent = !html || (!parser.content.querySelector("img, svg, video, audio, object, iframe") &&
                        compact(parser.content.textContent) === compact(text));
                    const textTable = plainEquivalent && tableFromClipboardText(text);
                    if (textTable) sourceTables.push(textTable);
                }
                if (!sourceTables.length) return;

                // ---- 20261130 table paste fix ----
                const contentCell = contentTableCellFor(target);
                const plainOnlyTarget = !contentCell && target.closest(
                    "#page-cover, .page-header, .header-doc-no, .cover-meta-value, h1, h2, h3, h4"
                );
                const grids = mixed ? null : sourceTables.map(clipboardTableTextGrid);
                const singleGrid = grids && grids.length === 1 ? grids[0] : null;
                const singleValue =
                    singleGrid && singleGrid.length === 1 && singleGrid[0].length === 1;
                if (singleValue || plainOnlyTarget) {
                    // One copied spreadsheet cell, or a field that cannot hold
                    // a table (cover, header, headings): paste text in place.
                    let plain = singleValue
                        ? singleGrid[0][0]
                        : (grids || sourceTables.map(clipboardTableTextGrid))
                            .map((grid) => grid.map((values) => values.filter(Boolean).join(" ")).join("\n"))
                            .join("\n");
                    if (plainOnlyTarget) plain = plain.replace(/\s*\n\s*/g, " ").trim();
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    if (!insertPlainClipboardText(target, plain)) {
                        window.showToast?.("当前位置不能粘贴内容");
                    }
                    return;
                }
                if (contentCell && singleGrid) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    window.pushUndo?.();
                    exitTableCellEditing();
                    const result = fillTableFromClipboardGrid(contentCell, singleGrid);
                    window.normalizeTableCellPrintFills?.(contentCell.closest("table"));
                    activeTableCell = contentCell;
                    logicalSelectionAnchor = contentCell;
                    activateTableContext(contentCell);
                    window.showToast?.(
                        result.skipped
                            ? `已填入 ${result.filled} 个单元格，${result.skipped} 个超出表格范围未粘贴，请先插入行或列`
                            : `已填入 ${result.filled} 个单元格`
                    );
                    schedulePagination("table-clipboard", 40);
                    return;
                }
                // ---- end 20261130 ----

                event.preventDefault();
                event.stopImmediatePropagation();
                window.pushUndo?.();
                exitTableCellEditing();
                const insertion = atTextSelection ? null : clipboardInsertionPoint(target);
                if (!atTextSelection && (!insertion.area || !insertion.area.isConnected)) {
                    if (insertion?.block && !insertion.block.isConnected) insertion.block.remove();
                    window.showToast?.("当前区域不能插入表格");
                    return;
                }
                const wrappers = sourceTables
                    .map((table, index) =>
                        buildEditableClipboardTable(table, index)
                    )
                    .filter(Boolean);
                if (atTextSelection) {
                    pasteMixedTableBlocks(editable, range, chunks, wrappers);
                } else {
                    let reference = insertion.reference;
                    wrappers.forEach(wrapper => {
                        if (reference?.parentElement === insertion.area) reference.after(wrapper);
                        else insertion.area.appendChild(wrapper);
                        reference = wrapper;
                    });
                }
                window.upgradeLiveDOM?.();
                wrappers.forEach((wrapper) => {
                    ensureLogicalTableId(wrapper);
                    wrapper
                        .querySelectorAll("td, th")
                        .forEach((cell) => cell.setAttribute("contenteditable", "true"));
                });
                wrappers.forEach(wrapper => window.normalizeTableCellPrintFills?.(wrapper));
                window.bakeTableWidths?.();
                window.recalcParaNumbers?.();
                const firstCell = wrappers[0]?.querySelector("td, th");
                if (firstCell) {
                    applyLogicalRangeSelection(firstCell, firstCell, {
                        showToolbar: false,
                    });
                    activeTableCell = firstCell;
                    logicalSelectionAnchor = firstCell;
                    activateTableContext(firstCell);
                }
                window.showToast?.(
                    sourceTables.length > 1
                        ? `已粘贴 ${sourceTables.length} 个可编辑表格`
                        : "已粘贴为可编辑表格"
                );
                schedulePagination("table-clipboard", 40);
            },
            true
        );
    }

    function tableColumnPercentages(table) {
        if (typeof window.getLogicalTableColumnPercentages === "function") {
            const logical = window.getLogicalTableColumnPercentages(table);
            if (logical.length) return logical;
        }
        const cells = Array.from(table?.rows?.[0]?.cells || []);
        if (cells.length < 2) return [];
        const widths = cells.map((cell) => cell.getBoundingClientRect().width);
        const total = widths.reduce((sum, width) => sum + width, 0);
        if (!total) return [];
        return widths.map((width) => (width / total) * 100);
    }

    function ensureResizableTableLogicalId(table) {
        if (!table?.matches?.(RESIZABLE_TABLE_SELECTOR)) return "";
        const editableWrapper = table.closest(".editable-table-wrapper");
        if (editableWrapper && table.matches("table.editable-table")) {
            return ensureLogicalTableId(editableWrapper);
        }
        let logicalId = table.dataset.paginationLogicalTableId || "";
        if (!logicalId) {
            logicalId = fragmentKey(
                table.matches("table.sipoc-table")
                    ? "sipoc-resizable-table"
                    : "fixed-resizable-table"
            );
            table.dataset.paginationLogicalTableId = logicalId;
        }
        return logicalId;
    }

    function applyTableColumnPercentages(table, percentages) {
        if (!table || !percentages.length) return;
        if (typeof window.applyLogicalTableColumnPercentages === "function") {
            window.applyLogicalTableColumnPercentages(table, percentages);
            return;
        }
        const cells = Array.from(table.rows?.[0]?.cells || []);
        cells.forEach((cell, index) => {
            if (percentages[index]) {
                cell.style.width = `${percentages[index].toFixed(6)}%`;
            }
        });
        const columns = Array.from(table.querySelectorAll(":scope > colgroup > col"));
        columns.forEach((column, index) => {
            if (percentages[index]) {
                column.style.width = `${percentages[index].toFixed(6)}%`;
            }
        });
    }

    function applyResizedLogicalTableWidths(logicalId, percentages) {
        if (!logicalId || !percentages?.length) return;
        document
            .querySelectorAll(
                `:is(${RESIZABLE_TABLE_SELECTOR})[data-pagination-logical-table-id="${CSS.escape(logicalId)}"]`
            )
            .forEach((table) => {
                const wrapper = table.closest(".editable-table-wrapper");
                if (wrapper) {
                    wrapper.dataset.paginationLogicalTableId = logicalId;
                }
                applyTableColumnPercentages(table, percentages);
            });
    }

    function applyLogicalTableWidthOverrides() {
        logicalTableWidthOverrides.forEach((percentages, logicalId) => {
            applyResizedLogicalTableWidths(logicalId, percentages);
        });
    }

    function normalizeLogicalTableFragmentRoles(scope = document) {
        const groups = new Map();
        scope
            .querySelectorAll(
                ".editable-table-wrapper[data-pagination-logical-table-id]"
            )
            .forEach((wrapper) => {
                const logicalId =
                    wrapper.dataset.paginationLogicalTableId || "";
                if (!logicalId || !editableTableForWrapper(wrapper)) return;
                if (!groups.has(logicalId)) groups.set(logicalId, []);
                groups.get(logicalId).push(wrapper);
            });
        groups.forEach((wrappers) => {
            if (wrappers.length < 2) return;
            wrappers.forEach((wrapper, index) => {
                const isRoot = index === 0;
                if (wrapper.dataset.paginationNestedTableKey) {
                    if (isRoot) {
                        wrapper.dataset.paginationNestedTableRoot = "true";
                        delete wrapper.dataset.paginationNestedTableFragment;
                    } else {
                        delete wrapper.dataset.paginationNestedTableRoot;
                        wrapper.dataset.paginationNestedTableFragment = "true";
                    }
                }
                if (wrapper.dataset.paginationFragmentKey) {
                    if (isRoot) {
                        wrapper.dataset.paginationFragmentRoot = "true";
                        delete wrapper.dataset.paginationContinuationFragment;
                    } else {
                        delete wrapper.dataset.paginationFragmentRoot;
                        wrapper.dataset.paginationContinuationFragment = "true";
                    }
                }
            });
        });
    }

    function canonicalizeLogicalTableColumnModels(scope = document) {
        scope
            .querySelectorAll(RESIZABLE_TABLE_SELECTOR)
            .forEach((table) => {
                const percentages = tableColumnPercentages(table);
                if (!percentages.length) return;
                const logicalId = ensureResizableTableLogicalId(table);
                if (logicalId) {
                    const explicitOverride =
                        logicalTableWidthOverrides.get(logicalId);
                    if (!explicitOverride?.length) {
                        logicalTableWidthOverrides.set(
                            logicalId,
                            percentages.slice()
                        );
                    }
                }
                applyTableColumnPercentages(
                    table,
                    logicalTableWidthOverrides.get(logicalId) || percentages
                );
            });
    }

    // Old saves can count both pieces of a split row, extending its merged
    // cells one row into a subsequent row that already supplies every column.
    function repairSavedRowSpanOverrun(table, grid, widths, cols) {
        const count = cols.length;
        const rowWidth = row => Array.from(row.cells).reduce((sum, cell) => sum + cell.colSpan, 0);
        if (!count || grid.columnCount <= count || widths.length !== count ||
            !table.matches("table.editable-table[data-column-widths-v32]") ||
            cols.some((col, i) => col.span !== 1 || !col.style.width.endsWith("%") ||
                Math.abs(parseFloat(col.style.width) - widths[i]) > 0.01 || !(widths[i] > 0)) ||
            rowWidth(grid.rows[0]) !== count ||
            table.querySelector('[data-pagination-rowspan-key], [rowspan="0"], [data-word-grid-start]')) return grid;

        const proposed = new Map();
        for (const [index, row] of grid.rows.entries()) {
            if (grid.matrix[index].length <= count || rowWidth(row) !== count) continue;
            for (const cell of new Set(grid.matrix[index])) {
                const origin = grid.origins.get(cell);
                if (!origin || origin.row >= index) continue;
                if (origin.row + origin.rowSpan !== index + 1 ||
                    row.parentElement !== cell.parentElement.parentElement) return grid;
                proposed.set(cell, index - origin.row);
            }
        }
        if (!proposed.size) return grid;
        // Prove every physical cell has a place in the declared rectangular
        // grid before changing anything. Ragged and truly wider tables survive.
        const repaired = buildTableGrid(table, proposed);
        if (repaired.columnCount !== count || repaired.matrix.length !== repaired.rows.length ||
            repaired.matrix.some(row => row.length !== count || Array.from(row).some(cell => !cell))) return grid;
        for (const [cell, origin] of repaired.origins) {
            for (let r = origin.row; r < origin.row + origin.rowSpan; r++) {
                for (let c = origin.column; c < origin.column + origin.colSpan; c++) {
                    if (repaired.matrix[r][c] !== cell) return grid;
                }
            }
        }
        proposed.forEach((span, cell) => { cell.rowSpan = span; });
        return repaired;
    }

    // Widths must be sampled from business rows, never from temporary pagination gaps.
    function repairCanonicalTableColumns(scope) {
        scope.querySelectorAll(RESIZABLE_TABLE_SELECTOR).forEach(table => {
            if (table.querySelector('[data-editor-row-fragment-key], [data-pagination-rowspan-continuation="true"]')) return;
            let widths;
            try { widths = JSON.parse(table.dataset.columnWidthsV32 || '[]'); } catch (_) { widths = []; }
            const cols = Array.from(table.querySelectorAll(':scope > colgroup > col'));
            if (!widths.length) widths = cols.map(col => Number.parseFloat(col.style.width) || 0);
            Array.from(table.rows).forEach(row => Array.from(row.cells).forEach(cell => {
                delete cell.dataset.editorRowFragmentColumn;
                delete cell.dataset.paginationRowFragmentColumn;
            }));
            const grid = buildTableGrid(table);
            const count = repairSavedRowSpanOverrun(table, grid, widths, cols).columnCount;
            if (!count) return;
            if (widths.length >= count && widths.slice(0, count).every(value => Number(value) > 0)) {
                widths = widths.slice(0, count);
            } else {
                // A legacy table can genuinely contain extra cells outside its
                // declared colgroup. Do not guess-delete them or overwrite its
                // existing proportions while detached (all measured widths = 0).
                return;
            }
            if (widths.length !== count) return;
            applyTableColumnPercentages(table, widths);
            const id = table.dataset.paginationLogicalTableId;
            if (table.isConnected && id) logicalTableWidthOverrides.set(id, widths.slice());
        });
    }

    function rememberResizedLogicalTableFromTable(
        sourceTable,
        suppliedPercentages = null
    ) {
        if (!sourceTable) return null;
        const percentages =
            suppliedPercentages?.length
                ? suppliedPercentages
                : tableColumnPercentages(sourceTable);
        if (!percentages.length) return null;
        const logicalId = ensureResizableTableLogicalId(sourceTable);
        if (logicalId) {
            logicalTableWidthOverrides.set(logicalId, percentages.slice());
            return { logicalId, percentages };
        } else {
            return { logicalId: "", percentages };
        }
    }

    function syncResizedLogicalTableFromTable(
        sourceTable,
        suppliedPercentages = null
    ) {
        const resized = rememberResizedLogicalTableFromTable(
            sourceTable,
            suppliedPercentages
        );
        if (resized?.logicalId) {
            applyResizedLogicalTableWidths(
                resized.logicalId,
                resized.percentages
            );
        } else if (sourceTable && resized?.percentages?.length) {
            applyTableColumnPercentages(sourceTable, resized.percentages);
        }
        return resized;
    }

    function syncResizedLogicalTable(sourceCell) {
        return syncResizedLogicalTableFromTable(
            sourceCell?.closest?.(
                ".editable-table, .premium-matrix, .sipoc-table"
            )
        );
    }

    function percentageDistance(left, right) {
        if (!left?.length || left.length !== right?.length) return -1;
        return left.reduce(
            (distance, value, index) =>
                distance + Math.abs(value - right[index]),
            0
        );
    }

    function captureResizePercentages() {
        const sourceTable = resizeSourceCell?.closest?.(
            ".editable-table, .premium-matrix, .sipoc-table"
        );
        const percentages = tableColumnPercentages(sourceTable);
        if (
            percentages.length &&
            percentageDistance(percentages, resizeStartPercentages) >= 0
        ) {
            resizeLatestPercentages = percentages.slice();
        }
    }

    function liveLogicalTablePercentages(logicalId, startPercentages) {
        if (!logicalId) return [];
        return Array.from(
            document.querySelectorAll(
                `:is(${RESIZABLE_TABLE_SELECTOR})[data-pagination-logical-table-id="${CSS.escape(logicalId)}"]`
            )
        )
            .map((table) => {
                const percentages = tableColumnPercentages(table);
                return {
                    percentages,
                    distance: percentageDistance(
                        percentages,
                        startPercentages
                    ),
                };
            })
            .filter((candidate) => candidate.distance >= 0)
            .sort((left, right) => right.distance - left.distance)[0]
            ?.percentages || [];
    }

    function installResizeStateCleanup() {
        document.addEventListener("mousemove", (event) => {
            if (document.body.classList.contains("pagination-column-resizing")) {
                captureResizePercentages();
                return;
            }
            const current = event.target.closest?.("th.resize-hover, td.resize-hover");
            clearResizeMarkers(current || null);
        });
        document.addEventListener("mousedown", (event) => {
            const cell = event.target.closest?.("th.resize-hover, td.resize-hover");
            if (!cell) return;
            resizeSourceCell = cell;
            const sourceTable = cell.closest(
                ".editable-table, .premium-matrix, .sipoc-table"
            );
            resizeLogicalTableId = ensureResizableTableLogicalId(sourceTable);
            resizeStartPercentages = tableColumnPercentages(sourceTable);
            resizeLatestPercentages = resizeStartPercentages.slice();
            window.clearTableSelection?.();
            document.body.classList.add("pagination-column-resizing");
        });
        const release = (event) => {
            const sourceCell = resizeSourceCell;
            const logicalId = resizeLogicalTableId;
            const startPercentages = resizeStartPercentages.slice();
            captureResizePercentages();
            const latestPercentages = resizeLatestPercentages.slice();
            resizeSourceCell = null;
            resizeLogicalTableId = "";
            resizeStartPercentages = [];
            resizeLatestPercentages = [];
            document.body.classList.remove("pagination-column-resizing");
            clearResizeMarkers();
            if (!sourceCell && !logicalId) return;
            exitTableCellEditing();
            logicalSelectionAnchor = null;
            window.clearTableSelection?.();
            document.activeElement
                ?.closest?.(
                    `${FIXED_TABLE_CELL_SELECTOR}, .editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th`
                )
                ?.blur?.();
            window.getSelection()?.removeAllRanges();
            if (
                Number.isFinite(event?.clientX) &&
                Number.isFinite(event?.clientY)
            ) {
                suppressLegacyTableClickUntil = Date.now() + 400;
                suppressLegacyTableClickPoint = {
                    x: event.clientX,
                    y: event.clientY,
                };
                suppressLegacyTableClickClearsSelection = true;
            }
            window.requestAnimationFrame(() => {
                const livePercentages = liveLogicalTablePercentages(
                    logicalId,
                    startPercentages
                );
                const candidates = [latestPercentages, livePercentages].filter(
                    (percentages) =>
                        percentageDistance(percentages, startPercentages) >= 0
                );
                const finalPercentages = candidates.sort(
                    (left, right) =>
                        percentageDistance(right, startPercentages) -
                        percentageDistance(left, startPercentages)
                )[0] || [];
                let resized = null;
                if (logicalId && finalPercentages.length) {
                    logicalTableWidthOverrides.set(
                        logicalId,
                        finalPercentages.slice()
                    );
                    applyResizedLogicalTableWidths(
                        logicalId,
                        finalPercentages
                    );
                    resized = {
                        logicalId,
                        percentages: finalPercentages,
                    };
                } else if (sourceCell) {
                    resized = syncResizedLogicalTable(sourceCell);
                }
                if (resized?.logicalId) {
                    applyResizedLogicalTableWidths(
                        resized.logicalId,
                        resized.percentages
                    );
                }
                exitTableCellEditing();
                logicalSelectionAnchor = null;
                window.clearTableSelection?.();
                document.activeElement
                    ?.closest?.(
                        `${FIXED_TABLE_CELL_SELECTOR}, .editable-table-wrapper .editable-table td, .editable-table-wrapper .editable-table th`
                    )
                    ?.blur?.();
                window.getSelection()?.removeAllRanges();
                schedulePagination("column-resize", 20);
            });
        };
        document.addEventListener("mouseup", release);
        document.addEventListener("dragend", release);
        window.addEventListener("blur", release);
    }

    function installRibbonControl() {
        const host =
            document.querySelector("[data-pagination-status-host]") ||
            document.querySelector(".top-ribbon .top-ribbon-group");
        if (!host) return;
        statusElement = host.querySelector(".pagination-status");
        if (!statusElement) {
            statusElement = document.createElement("span");
            statusElement.className = "pagination-status";
            statusElement.textContent = "等待分页";
            host.append(statusElement);
        }
    }

    function wrapExistingPageHooks() {
        const originalRecalculate = window.recalculatePages;
        if (
            typeof originalRecalculate === "function" &&
            !originalRecalculate.paginationV2Wrapped
        ) {
            const wrapped = function (...args) {
                const result = originalRecalculate.apply(this, args);
                schedulePagination("recalculate", 80);
                return result;
            };
            wrapped.paginationV2Wrapped = true;
            window.recalculatePages = wrapped;
        }

        const originalPrint = window.printPreCheck;
        if (typeof originalPrint === "function" && !originalPrint.paginationV2Wrapped) {
            const wrappedPrint = async function (...args) {
                setStatus("正在准备 PDF", "working");
                document.activeElement?.blur?.();
                window.getSelection()?.removeAllRanges();
                clearResizeMarkers();
                hideContextDock();
                await settleMedia();
                const result = await paginateDocument("print");
                if (result.overflow) {
                    window.showToast?.("存在无法自动拆分的超长内容，请先检查红色页面");
                    return;
                }
                const tail = blankPrintTail();
                requestedBlankTailCount = 0;
                if (tail.length) {
                    const end = document.querySelectorAll("#document-wrapper > :is(.a4-page,.a4-page-landscape)").length;
                    const pages = tail.length === 1 ? end : `${end - tail.length + 1} 至 ${end}`;
                    if (window.confirm(`第 ${pages} 页仅有空白普通段落。确定在本次 PDF 中省略这些自动续页吗？取消将导出全部页面。编辑内容会保留。`))
                        requestedBlankTailCount = tail.length;
                }
                return originalPrint.apply(this, args);
            };
            wrappedPrint.paginationV2Wrapped = true;
            window.printPreCheck = wrappedPrint;
        }
    }

    function wrapSerializationHook() {
        const originalSanitize = window.sanitizeHTML;
        if (
            typeof originalSanitize !== "function" ||
            originalSanitize.paginationV2Wrapped
        ) {
            return;
        }
        const wrappedSanitize = function (html) {
            const sanitized = originalSanitize.call(this, html);
            return canonicalizeSerializedHtml(sanitized);
        };
        wrappedSanitize.paginationV2Wrapped = true;
        window.sanitizeHTML = wrappedSanitize;
    }

    function normalizeDocumentLevel(value) {
        const normalized = String(value || "").trim().toUpperCase();
        return ["L1", "L2", "L3", "L4"].includes(normalized)
            ? normalized
            : "L1";
    }

    function findDocumentLevelSelect(scope = document) {
        const root =
            scope instanceof Element || scope instanceof Document
                ? scope
                : document;
        const cover =
            root.matches?.("#page-cover")
                ? root
                : root.querySelector?.("#page-cover");
        if (!cover) return null;
        let select = cover.querySelector("[data-document-level-select]");
        if (!(select instanceof HTMLSelectElement)) {
            select = Array.from(cover.querySelectorAll("select")).find(
                (candidate) => {
                    const values = Array.from(candidate.options).map(
                        (option) => option.value
                    );
                    return ["L1", "L2", "L3", "L4"].every((level) =>
                        values.includes(level)
                    );
                }
            );
            select?.setAttribute("data-document-level-select", "");
        }
        return select instanceof HTMLSelectElement ? select : null;
    }

    function syncDocumentLevelState(root = document) {
        const scope =
            root instanceof Element || root instanceof Document ? root : document;
        const wrapper =
            scope.matches?.("#document-wrapper")
                ? scope
                : scope.querySelector?.("#document-wrapper") ||
                  document.getElementById("document-wrapper");
        const cover =
            wrapper?.querySelector?.("#page-cover") ||
            scope.querySelector?.("#page-cover");
        const select = findDocumentLevelSelect(cover || scope);
        if (!(select instanceof HTMLSelectElement)) return "L1";
        const selectedAttributeValue =
            select.querySelector("option[selected]")?.value || "";
        const level = normalizeDocumentLevel(
            cover?.dataset.documentLevel ||
                select.dataset.documentLevel ||
                selectedAttributeValue ||
                select.value
        );
        select.value = level;
        select.dataset.documentLevel = level;
        Array.from(select.options).forEach((option) => {
            if (option.value === level) {
                option.setAttribute("selected", "selected");
            } else {
                option.removeAttribute("selected");
            }
        });
        if (cover) cover.dataset.documentLevel = level;
        if (wrapper) wrapper.dataset.documentLevel = level;
        return level;
    }

    function installDocumentLevelPersistence() {
        syncDocumentLevelState();
        document.addEventListener("change", (event) => {
            if (!event.target.matches?.("[data-document-level-select]")) return;
            const level = normalizeDocumentLevel(event.target.value);
            const cover = event.target.closest("#page-cover");
            const wrapper = event.target.closest("#document-wrapper");
            event.target.dataset.documentLevel = level;
            Array.from(event.target.options).forEach((option) => {
                if (option.value === level) {
                    option.setAttribute("selected", "selected");
                } else {
                    option.removeAttribute("selected");
                }
            });
            if (cover) cover.dataset.documentLevel = level;
            if (wrapper) wrapper.dataset.documentLevel = level;
        });

        const originalPrepare = window.prepareHTMLState;
        if (
            typeof originalPrepare === "function" &&
            !originalPrepare.paginationDocumentLevelWrapped
        ) {
            const wrappedPrepare = function (...args) {
                syncDocumentLevelState();
                return originalPrepare.apply(this, args);
            };
            wrappedPrepare.paginationDocumentLevelWrapped = true;
            window.prepareHTMLState = wrappedPrepare;
        }

        const originalRestore = window.restoreAndUpgrade;
        if (
            typeof originalRestore === "function" &&
            !originalRestore.paginationDocumentLevelWrapped
        ) {
            const wrappedRestore = function (...args) {
                const result = originalRestore.apply(this, args);
                syncDocumentLevelState();
                return result;
            };
            wrappedRestore.paginationDocumentLevelWrapped = true;
            window.restoreAndUpgrade = wrappedRestore;
        }

        window.getDocumentLevel = () => syncDocumentLevelState();
        window.setDocumentLevel = (value) => {
            const select = findDocumentLevelSelect();
            if (!(select instanceof HTMLSelectElement)) return false;
            select.value = normalizeDocumentLevel(value);
            select.dispatchEvent(new Event("change", { bubbles: true }));
            return true;
        };
    }

    function wrapParagraphNumbering() {
        const originalRecalc = window.recalcParaNumbers;
        if (
            typeof originalRecalc !== "function" ||
            originalRecalc.paginationV2Wrapped
        ) {
            return;
        }
        const wrappedRecalc = function (...args) {
            const continuations = Array.from(
                document.querySelectorAll(
                    ".para-block[data-pagination-continuation-fragment='true'], .rich-block[data-pagination-continuation-fragment='true']"
                )
            ).map((block) => ({
                block,
                level: block.getAttribute("data-level"),
            }));
            continuations.forEach(({ block }) => block.setAttribute("data-level", "0"));
            const result = originalRecalc.apply(this, args);
            continuations.forEach(({ block, level }) => {
                if (level === null) block.removeAttribute("data-level");
                else block.setAttribute("data-level", level);
                const number = block.querySelector(".para-num");
                number?.classList.add("hidden");
                number?.setAttribute("aria-hidden", "true");
            });
            applyParagraphNumberStyles();
            return result;
        };
        wrappedRecalc.paginationV2Wrapped = true;
        window.recalcParaNumbers = wrappedRecalc;
    }

    function removeLegacyInlineRowControls(root = document) {
        root
            .querySelectorAll?.(
                "#document-wrapper .delete-btn-wrapper, #document-wrapper .section-actions"
            )
            .forEach((control) => control.remove());
        root
            .querySelectorAll?.(
                '#document-wrapper button[onclick*="insertCoreWorkSection"]'
            )
            .forEach((button) => {
                if (
                    (button.textContent || "").trim() !==
                    "新增蓝色序号模块"
                ) {
                    return;
                }
                const parent = button.parentElement;
                if (
                    parent?.classList.contains("no-print") &&
                    parent.children.length === 1
                ) {
                    parent.remove();
                } else {
                    button.remove();
                }
            });
    }

    function installLegacyInlineActionSuppression() {
        [
            "ensureSectionActionButtons",
            "ensureCountersignModuleActions",
        ].forEach((functionName) => {
            const original = window[functionName];
            if (
                typeof original !== "function" ||
                original.paginationV32InlineActionSuppressed
            ) {
                return;
            }
            const suppressed = function (...args) {
                removeLegacyInlineRowControls(
                    args[0]?.querySelectorAll ? args[0] : document
                );
            };
            suppressed.paginationV32InlineActionSuppressed = true;
            suppressed.paginationV32Original = original;
            window[functionName] = suppressed;
        });
        removeLegacyInlineRowControls();
    }

    function installModalContextGuards() {
        [
            "showCommentInputPopup",
            "openCommentPanel",
            "openFormulaDialog",
            "openAiAssist",
            "openDraftModal",
            "openTaskCardPanel",
        ].forEach((functionName) => {
            const original = window[functionName];
            if (
                typeof original !== "function" ||
                original.paginationV2ContextGuard
            ) {
                return;
            }
            const guarded = function (...args) {
                hideContextDock();
                hideColorPalette();
                hideNumberingPalette();
                closeOfficeMenus();
                return original.apply(this, args);
            };
            guarded.paginationV2ContextGuard = true;
            window[functionName] = guarded;
        });
    }

    function observeDocumentLayoutChanges(mutations) {
        if (
            isPrintLayoutActive() ||
            reflowing ||
            document.body.classList.contains("v32-column-resizing") ||
            document.body.classList.contains("v34-image-resizing") ||
            document.body.classList.contains("v34-flowchart-transforming")
        ) {
            return;
        }
        const relevant = mutations.some((mutation) => {
            const target = mutation.target;
            const activeEditable = document.activeElement?.closest?.(
                "#document-wrapper [contenteditable='true']"
            );
            return (
                target instanceof Element &&
                target.closest?.("#document-wrapper") &&
                !(activeEditable && activeEditable.contains(target)) &&
                !target.closest?.("#comment-store, .page-num-placeholder") &&
                !target.closest?.(".pagination-continuation-label") &&
                !target.closest?.(AUTO_PAGE_SELECTOR)
            );
        });
        if (relevant) schedulePagination("mutation", 160);
    }

    function updateCommentAnchor(callback) {
        if (!paginationMutationObserver) return callback();
        // Deliver earlier content edits first. Only this synchronous, text-preserving
        // wrap/unwrap belongs to the annotation; later edits stay in the observer queue.
        const pending = paginationMutationObserver.takeRecords();
        if (pending.length) observeDocumentLayoutChanges(pending);
        try {
            return callback();
        } finally {
            paginationMutationObserver.takeRecords();
        }
    }

    function installObservers() {
        const wrapper = document.getElementById("document-wrapper");
        if (!wrapper) return;

        wrapper.addEventListener("input", () => {
            if (activeUnifiedFormattingCommand) return;
            schedulePagination("input", 320);
        });
        // Never move DOM nodes while an IME (Chinese input) is composing.
        wrapper.addEventListener("compositionstart", () => {
            imeComposing = true;
        });
        wrapper.addEventListener("compositionend", () => {
            imeComposing = false;
            scheduleLiveOverflowPagination();
        });
        // A clipped page must never be scrolled internally by the browser
        // (caret in the clipped area, scrollIntoView). Reset it if it happens.
        wrapper.addEventListener(
            "scroll",
            (event) => {
                const page = event.target;
                if (!(page instanceof Element) || !page.matches(PAGE_SELECTOR)) return;
                if (page.scrollTop || page.scrollLeft) {
                    page.scrollTop = 0;
                    page.scrollLeft = 0;
                    scheduleLiveOverflowPagination(120);
                }
            },
            true
        );
        // Manual scrolling cancels a pending structural viewport restore.
        ["wheel", "touchmove"].forEach((type) =>
            window.addEventListener(type, () => cancelStructuralViewportRestore(), { passive: true })
        );
        wrapper.addEventListener("focusout", (event) => {
            if (event.relatedTarget?.closest?.(EDITOR_CONTROL_SELECTOR)) return;
            window.requestAnimationFrame(() => {
                if (document.activeElement?.closest?.(EDITOR_CONTROL_SELECTOR)) return;
                schedulePagination("blur", 80);
            });
        });
        wrapper.addEventListener(
            "load",
            (event) => {
                if (event.target instanceof HTMLImageElement) {
                    if (
                        restorePending ||
                        document.documentElement.dataset.editorDocumentState !==
                            "ready" ||
                        event.target.closest(AUTO_PAGE_SELECTOR) ||
                        event.target.closest(".page-header")
                    ) {
                        return;
                    }
                    schedulePagination("image", 80);
                }
            },
            true
        );

        const resizeObserver = new ResizeObserver(() => {
            if (
                !isPrintLayoutActive() &&
                !reflowing &&
                !document.body.classList.contains("v32-column-resizing") &&
                !document.body.classList.contains("v34-image-resizing") &&
                !document.body.classList.contains("v34-flowchart-transforming")
            ) {
                schedulePagination("resize", 160);
            }
        });
        rootPages().forEach((page) => resizeObserver.observe(page));

        paginationMutationObserver = new MutationObserver(observeDocumentLayoutChanges);
        paginationMutationObserver.observe(wrapper, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["style", "src"],
        });
    }

    function isPrintLayoutActive() {
        return printIsolationActive || !!printMediaQuery?.matches;
    }

    function installPrintSelectionIsolation() {
        const begin = () => {
            window.clearTimeout(printReleaseTimer);
            window.clearTimeout(reflowTimer);
            window.clearTimeout(structuralReflowTimer);
            reflowTimer = structuralReflowTimer = 0;
            // Native preview can issue beforeprint more than once. Preserve the
            // first selection snapshot until this entire print session finishes.
            if (printIsolationActive) return;
            printIsolationActive = true;
            window.__v34PrintActive = true;
            if (requestedBlankTailCount) {
                const tail = blankPrintTail();
                if (tail.length === requestedBlankTailCount)
                    tail.forEach(page => page.dataset.paginationPrintOmit = "true");
                requestedBlankTailCount = 0;
            }
            const selectionClasses = [
                ...CELL_SELECTION_DECORATION_CLASSES,
                ...PARAGRAPH_SELECTION_DECORATION_CLASSES,
            ];
            printSelectionSnapshot = Array.from(
                document.querySelectorAll(
                    selectionClasses.map(
                        (className) => `#document-wrapper .${className}`
                    ).join(",")
                )
            ).map((node) => ({
                node,
                classes: selectionClasses.filter(
                    (className) => node.classList.contains(className)
                ),
            }));
            printSelectionSnapshot.forEach(({ node, classes }) => {
                node.classList.remove(...classes);
            });
        };
        const end = () => {
            window.clearTimeout(printReleaseTimer);
            // PDF grid cleanup restores cell styles and paper scrolling in its
            // own afterprint listener. Keep observers paused through that work.
            printReleaseTimer = window.setTimeout(() => {
                if (printMediaQuery?.matches) return;
                printSelectionSnapshot.forEach(({ node, classes }) => {
                    if (node.isConnected) node.classList.add(...classes);
                });
                printSelectionSnapshot = [];
                document.querySelectorAll('#document-wrapper [data-pagination-print-omit]').forEach(page => {
                    delete page.dataset.paginationPrintOmit;
                });
                paginationMutationObserver?.takeRecords();
                structuralMutationGuardUntil = Math.max(
                    structuralMutationGuardUntil,
                    Date.now() + 500
                );
                const wasPrinting = printIsolationActive;
                const resumeReason = printDeferredPaginationReason;
                printDeferredPaginationReason = null;
                printIsolationActive = false;
                window.__v34PrintActive = false;
                if (wasPrinting) document.dispatchEvent(new CustomEvent("editor-print-ended"));
                if (resumeReason) window.setTimeout(() => {
                    // This is suspended work, not a new resize/mutation. The
                    // observer guard must not discard a pending image settle.
                    paginateDocument(resumeReason).catch((error) => {
                        console.error("Unable to resume pagination after printing", error);
                    });
                }, 0);
            }, 0);
        };
        window.addEventListener("beforeprint", begin, true);
        window.addEventListener("afterprint", end, true);
        const mediaChanged = (event) => event.matches ? begin() : end();
        if (printMediaQuery?.addEventListener) printMediaQuery.addEventListener("change", mediaChanged);
        else printMediaQuery?.addListener?.(mediaChanged);
    }

    function installDocumentOnlyZoom() {
        if (document.body.dataset.paginationDocumentZoom === VERSION) return;
        document.body.dataset.paginationDocumentZoom = VERSION;
        const minimum = 0.5;
        const maximum = 1.5;
        const step = 0.1;
        let current = 1;

        const normalize = (value) =>
            Math.max(
                minimum,
                Math.min(maximum, Math.round(Number(value) * 10) / 10)
            );
        const apply = (value) => {
            current = normalize(value);
            document.documentElement.style.setProperty(
                "--editor-document-zoom",
                String(current)
            );
            document.documentElement.dataset.editorDocumentZoom =
                current.toFixed(1);
            syncSelectionToolbarPosition();
            const anchor =
                activeMatrixCell ||
                activeTableCell ||
                activeSipocCell ||
                activeSectionTitle ||
                activeContextBlock;
            if (anchor && !contextDock?.hidden) {
                window.requestAnimationFrame(() => positionContextDock(anchor));
            }
            document.dispatchEvent(
                new CustomEvent("editor-document-zoom", {
                    detail: { value: current },
                })
            );
            return current;
        };

        document.addEventListener(
            "wheel",
            (event) => {
                if (!event.ctrlKey && !event.metaKey) return;
                event.preventDefault();
                apply(current + (event.deltaY < 0 ? step : -step));
            },
            { capture: true, passive: false }
        );
        document.addEventListener(
            "keydown",
            (event) => {
                if (!event.ctrlKey && !event.metaKey) return;
                const key = String(event.key || "");
                if (!["+", "=", "-", "_", "0"].includes(key)) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (key === "0") apply(1);
                else if (key === "+" || key === "=") apply(current + step);
                else apply(current - step);
            },
            true
        );
        window.setEditorDocumentZoom = apply;
        window.getEditorDocumentZoom = () => current;
        apply(1);
    }

    async function init() {
        injectStylesheet();
        document.body.classList.add(
            "pagination-v32-ready",
            "pagination-v2-ready"
        );
        annotatePages();
        wrapParagraphNumbering();
        installTableSelectionCleanup();
        installLegacyInlineActionSuppression();
        removeLegacyInlineRowControls();
        installOfficeRibbon();
        installParagraphSelection();
        installUnifiedFormatting();
        installRibbonControl();
        installLogicalTableSelection();
        installContextDock();
        installCommentPanelToolSync();
        installEditorContextMenu();
        installColorPaletteSystem();
        installFloatingPopoverDismissal();
        installExternalTablePaste();
        installResizeStateCleanup();
        installDocumentLevelPersistence();
        installModalContextGuards();
        installPrintSelectionIsolation();
        installDocumentOnlyZoom();
        wrapExistingPageHooks();
        wrapSerializationHook();
        installObservers();
        await settleMedia();
        if (editorDocumentReady && !restorePending) {
            await paginateDocument("init");
            editorUiReady = true;
            revealEditorWhenReady();
            return;
        }
        document.addEventListener(
            "editor-document-ready",
            async () => {
                if (restorePending || editorUiReady) return;
                await settleMedia();
                await paginateDocument("init-ready");
                editorUiReady = true;
                revealEditorWhenReady();
            },
            { once: true }
        );
    }

    installDocumentLifecycleBridge();
    injectStylesheet();
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }

    window.paginationV32 = {
        version: VERSION,
        continuousBodyVersion: CONTINUOUS_BODY_VERSION,
        tableFlowVersion: TABLE_FLOW_VERSION,
        flowchartAfterTextVersion: FLOWCHART_AFTER_TEXT_VERSION,
        flowchartLayoutVersion: FLOWCHART_LAYOUT_VERSION,
        printLayoutVersion: PRINT_LAYOUT_VERSION,
        performanceVersion: PERFORMANCE_VERSION,
        firstOpenVersion: FIRST_OPEN_VERSION,
        liveInputVersion: LIVE_INPUT_VERSION,
        isPrinting: isPrintLayoutActive,
        setFlowchartSectionOrientation,
        canCreateFlowchartAppendix,
        canAttachFlowchartToPrevious,
        createFlowchartAppendix,
        attachFlowchartToPrevious,
        removeOwnedFlowchartAppendices,
        isolateFlowchartSectionPages,
        releaseFlowchartSectionOrientation,
        prepareModuleRemoval,
        isEmptySectionPage,
        selectedTableBoundary,
        paginate: paginateDocument,
        schedule: schedulePagination,
        updateCommentAnchor,
        normalize: normalizeDocument,
        logicalParagraphParts,
        splitParagraphAtInsertion,
        canonicalize: canonicalizeSerializedHtml,
        isolateContinuousSectionPage,
        rejoinSamePageTableFragments,
        buildEditableClipboardTable,
        insertLogicalColumnAt: insertLogicalColumnAtBoundary,
        syncTableColumnWidths: syncResizedLogicalTableFromTable,
        rememberTableColumnWidths: rememberResizedLogicalTableFromTable,
        commandForCell(command, cell) {
            if (!cell?.isConnected) return false;
            if (cell.closest('.premium-matrix')) activateMatrixContext(cell, {preserveSelection: true});
            else if (cell.closest('.sipoc-table')) activateSipocContext(cell, {preserveSelection: true});
            else if (cell.closest('.editable-table')) activateTableContext(cell);
            else return false;
            runTableCommand(command);
            return true;
        },
        syncSelectedCellFormat(property, value) {
            if (!['verticalAlign', 'textAlign'].includes(property)) return;
            document.querySelectorAll('#document-wrapper .cell-selected').forEach(cell => {
                const key = cell.dataset.paginationRowspanKey;
                if (key) document.querySelectorAll(`[data-pagination-rowspan-key="${CSS.escape(key)}"]`).forEach(part => { part.style[property] = value; });
            });
            schedulePagination('table-format', 20);
        },
    };
})();
