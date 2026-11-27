(() => {
    "use strict";

    const VERSION = "20260730-30";
    const PAGE_SELECTOR = ".a4-page, .a4-page-landscape";
    const AUTO_PAGE_SELECTOR = "[data-pagination-continuation='true']";
    const FIXED_TABLE_CELL_SELECTOR =
        ".matrix-wrapper .premium-matrix td, .matrix-wrapper .premium-matrix th, .sipoc-step .sipoc-table td, .sipoc-step .sipoc-table th";
    const MAX_REFLOW_STEPS = 500;
    const EDITOR_CONTROL_SELECTOR =
        "#pagination-context-dock, #pagination-context-menu, #pagination-color-palette, #pagination-batch-row-popover, #pagination-numbering-palette, #rt-toolbar, .top-ribbon, .rich-toolbar, .table-controls, .block-toolbar, .sipoc-action-bar";
    const CELL_SELECTION_DECORATION_CLASSES = [
        "cell-selected",
        "cell-selection-top",
        "cell-selection-right",
        "cell-selection-bottom",
        "cell-selection-left",
        "cell-selection-active",
    ];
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
    let reflowing = false;
    let fragmentSequence = 0;
    let statusElement = null;
    let lastReason = "init";
    let contextDock = null;
    let activeContextBlock = null;
    let activeTableWrapper = null;
    let activeTableCell = null;
    let activeSipocStep = null;
    let activeSipocCell = null;
    let activeMatrixWrapper = null;
    let activeMatrixCell = null;
    let contextMenu = null;
    let logicalSelectionAnchor = null;
    let pendingLogicalRange = null;
    let pointerTableSelection = null;
    let tableSelectionAutoScrollFrame = 0;
    let suppressLegacyTableClickUntil = 0;
    let suppressLegacyTableClickPoint = null;
    let activeEditingCell = null;
    let officeRibbon = null;
    let officeActiveTab = "home";
    let colorPalette = null;
    let colorPaletteMode = "";
    let colorPaletteAnchor = null;
    let savedEditableRange = null;
    let batchRowPopover = null;
    let numberingPalette = null;
    let resizeSourceCell = null;

    function injectStylesheet() {
        if (document.querySelector("link[data-pagination-v2]")) return;
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = `./editor-pagination-v2.css?v=${VERSION}`;
        link.dataset.paginationV2 = VERSION;
        document.head.appendChild(link);
    }

    function pageOrientation(page) {
        return page.classList.contains("a4-page-landscape") ? "landscape" : "portrait";
    }

    function pageOrigin(page, index = 0) {
        if (page.dataset.paginationOrigin) return page.dataset.paginationOrigin;
        const raw = page.dataset.moduleKey || page.id || `page-${index + 1}`;
        const origin = String(raw).replace(/[^a-zA-Z0-9_-]+/g, "-");
        page.dataset.paginationOrigin = origin;
        return origin;
    }

    function getContentCell(page) {
        if (!page || page.id === "page-cover") return null;
        return page.querySelector(":scope > table.print-table > tbody > tr > td");
    }

    function isOverlayControl(node) {
        return (
            node.nodeType === Node.ELEMENT_NODE &&
            (node.classList.contains("pagination-overlay-control") ||
                node.classList.contains("pagination-continuation-label") ||
                node.matches(":scope > .no-print"))
        );
    }

    function getFlowNodes(cell) {
        if (!cell) return [];
        return Array.from(cell.children).filter((node) => !isOverlayControl(node));
    }

    function pruneEmptyContinuationPages() {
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

    function pageOverflows(page) {
        if (!page || page.id === "page-cover") return false;
        const cell = getContentCell(page);
        const nodes = getFlowNodes(cell);
        if (!cell || !nodes.length) return false;

        const pageRect = page.getBoundingClientRect();
        const pageStyle = getComputedStyle(page);
        const printableBottom =
            pageRect.bottom - parseFloat(pageStyle.paddingBottom || "0");
        const contentBottom = nodes.reduce((bottom, node) => {
            const rect = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            return Math.max(
                bottom,
                rect.bottom + parseFloat(style.marginBottom || "0")
            );
        }, cell.getBoundingClientRect().top);
        return contentBottom > printableBottom + 1;
    }

    function stripDuplicateIds(root) {
        root.removeAttribute("id");
        root.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    }

    function firstFlowNode(cell) {
        return getFlowNodes(cell)[0] || null;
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

    function createContinuationPage(sourcePage) {
        const origin = pageOrigin(sourcePage);
        const nextIndex = continuationIndex(origin);
        const page = sourcePage.cloneNode(true);
        const sourceCell = getContentCell(page);
        if (!sourceCell) return null;

        stripDuplicateIds(page);
        Array.from(sourceCell.children).forEach((node) => node.remove());
        page.dataset.paginationContinuation = "true";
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

    function editableTableForWrapper(wrapper) {
        return wrapper?.querySelector?.(":scope > table.editable-table, table.editable-table") || null;
    }

    function ensureLogicalTableId(wrapper) {
        const table = editableTableForWrapper(wrapper);
        if (!wrapper || !table) return "";
        let logicalId =
            wrapper.dataset.paginationLogicalTableId ||
            table.dataset.paginationLogicalTableId ||
            wrapper.dataset.paginationNestedTableKey ||
            wrapper.dataset.paginationFragmentKey ||
            table.getAttribute("data-uid") ||
            wrapper.getAttribute("data-uid");
        if (!logicalId) logicalId = fragmentKey("logical-table");
        wrapper.dataset.paginationLogicalTableId = logicalId;
        table.dataset.paginationLogicalTableId = logicalId;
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

    function buildTableGrid(table) {
        const rows = Array.from(table?.rows || []);
        const matrix = [];
        const origins = new Map();
        rows.forEach((row, rowIndex) => {
            if (!matrix[rowIndex]) matrix[rowIndex] = [];
            let columnIndex = 0;
            Array.from(row.cells).forEach((cell) => {
                while (matrix[rowIndex][columnIndex]) columnIndex += 1;
                const rowSpan = Math.max(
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
        const grid = buildTableGrid(table);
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

    function moveSafeTableTail(table, targetBody) {
        const rows = safeTailRows(table);
        if (!rows.length || !targetBody) return false;
        const reference = targetBody.firstChild;
        rows.forEach((row) => targetBody.insertBefore(row, reference));
        return true;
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

    function getOrCreateRichFragment(block, nextPage) {
        const key = ensureRichFragmentKey(block);
        const nextCell = getContentCell(nextPage);
        let fragment = nextCell.querySelector(
            `:scope > .rich-block[data-pagination-fragment-key="${CSS.escape(key)}"]`
        );
        if (fragment) return { fragment, created: false };

        fragment = block.cloneNode(true);
        stripDuplicateIds(fragment);
        fragment.dataset.paginationFragmentKey = key;
        fragment.dataset.paginationFragmentType = "rich";
        fragment.dataset.paginationContinuationFragment = "true";
        fragment.removeAttribute("data-pagination-fragment-root");
        fragment.querySelector(".rich-text-content")?.replaceChildren();
        richContentArea(fragment)?.replaceChildren();
        insertAtFlowStart(nextCell, [fragment]);
        return { fragment, created: true };
    }

    function richFragmentIsEmpty(fragment) {
        const editable = fragment.querySelector(".rich-text-content");
        const area = richContentArea(fragment);
        return !(editable?.textContent || "").trim() && !area?.children.length;
    }

    function splitRichTableTail(block, page, nextPage) {
        const area = richContentArea(block);
        const wrapper = area?.lastElementChild;
        if (!wrapper?.matches(".editable-table-wrapper")) return false;

        const table = wrapper.querySelector(":scope > table, table");
        const body = table?.tBodies?.[0];
        if (!table || !body || body.rows.length <= 1) return false;
        if (!safeTailRows(table).length) return false;
        ensureLogicalTableId(wrapper);

        let tableKey = wrapper.dataset.paginationNestedTableKey;
        if (!tableKey) {
            tableKey = fragmentKey("rich-table");
            wrapper.dataset.paginationNestedTableKey = tableKey;
            wrapper.dataset.paginationNestedTableRoot = "true";
        }

        const { fragment } = getOrCreateRichFragment(block, nextPage);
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
            uniqueFragmentUid(
                fragmentWrapper,
                `page-${continuationIndex(pageOrigin(page))}`
            );
            fragmentArea.insertBefore(fragmentWrapper, fragmentArea.firstChild);
        }

        const fragmentBody = fragmentWrapper.querySelector("table tbody");
        return moveSafeTableTail(table, fragmentBody);
    }

    function promoteNestedTableFragment(block, nextPage) {
        const area = richContentArea(block);
        const wrapper = area?.lastElementChild;
        const tableKey = wrapper?.dataset?.paginationNestedTableKey;
        const richKey = block?.dataset?.paginationFragmentKey;
        const nextCell = getContentCell(nextPage);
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
            (block.querySelector(".rich-text-content")?.textContent || "").trim()
        );
        if (!hasText && !area.children.length) {
            fragment.dataset.paginationFragmentRoot = "true";
            delete fragment.dataset.paginationContinuationFragment;
            block.remove();
        }
        return true;
    }

    function splitRichAreaTail(block, page, nextPage) {
        const area = richContentArea(block);
        if (!area?.children.length) return false;
        if (splitRichTableTail(block, page, nextPage)) return true;
        if (promoteNestedTableFragment(block, nextPage)) return true;

        const editable = block.querySelector(".rich-text-content");
        const hasText = Boolean((editable?.textContent || "").trim());
        if (area.children.length <= 1 && !hasText) return false;

        const { fragment } = getOrCreateRichFragment(block, nextPage);
        const fragmentArea = richContentArea(fragment);
        if (!fragmentArea) return false;
        fragmentArea.insertBefore(area.lastElementChild, fragmentArea.firstChild);
        return true;
    }

    function splitTableTail(wrapper, page, nextPage) {
        const table = wrapper.querySelector(":scope > table, table");
        const body = table && table.tBodies && table.tBodies[0];
        if (!table || !body || body.rows.length <= 1) return false;
        if (!safeTailRows(table).length) return false;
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
        let fragment = nextCell.querySelector(
            `:scope > [data-pagination-fragment-key="${CSS.escape(key)}"]`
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
            uniqueFragmentUid(fragment, `page-${continuationIndex(pageOrigin(page))}`);
            insertAtFlowStart(nextCell, [fragment]);
        }

        const fragmentBody = fragment.querySelector("table tbody");
        return moveSafeTableTail(table, fragmentBody);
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
        fragment.removeAttribute("data-pagination-sipoc-step-root");
        fragment.querySelector(".sipoc-body")?.replaceChildren();
        containerFragment.insertBefore(fragment, containerFragment.firstChild);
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
        fragmentBody.insertBefore(fragment, fragmentBody.firstChild);
        return fragment;
    }

    function splitSipocStepTail(step, container, page, nextPage) {
        const body = step.querySelector(".sipoc-body");
        const children = Array.from(body?.children || []).filter(
            (node) => !node.classList.contains("no-print")
        );
        const last = children[children.length - 1];
        if (!body || !last) return false;

        if (
            last.classList.contains("rich-block") &&
            splitRichAreaTail(last, page, nextPage)
        ) {
            return true;
        }
        if (
            last.matches(".para-block, .rich-block") &&
            splitTextBlockTail(last, page, nextPage)
        ) {
            return true;
        }
        if (last.matches(".sipoc-table")) {
            const tbody = last.tBodies?.[0];
            if (tbody && tbody.rows.length > 1 && safeTailRows(last).length) {
                const fragmentTable = getOrCreateSipocTableFragment(
                    step,
                    container,
                    last,
                    nextPage
                );
                const fragmentBody = fragmentTable?.tBodies?.[0];
                if (!fragmentBody) return false;
                return moveSafeTableTail(last, fragmentBody);
            }
        }
        if (children.length <= 1) return false;

        const stepFragment = getOrCreateSipocStepFragment(
            step,
            container,
            nextPage
        );
        const fragmentBody = stepFragment.querySelector(".sipoc-body");
        if (!fragmentBody) return false;
        fragmentBody.insertBefore(last, fragmentBody.firstChild);
        return true;
    }

    function moveOwnedSipocTail(container, node, nextPage) {
        let key = container.dataset.paginationSipocOwnerKey;
        if (!key) {
            key = fragmentKey("sipoc-owner");
            container.dataset.paginationSipocOwnerKey = key;
        }
        node.dataset.paginationSipocOwnerKey = key;
        insertAtFlowStart(getContentCell(nextPage), [node]);
        return true;
    }

    function splitSipocTail(container, page, nextPage) {
        const children = Array.from(container.children).filter(
            (node) => !node.classList.contains("no-print")
        );
        const last = children[children.length - 1];
        if (!last) return false;

        if (
            children.length > 1 &&
            last.matches(".para-block, .rich-block")
        ) {
            return moveOwnedSipocTail(container, last, nextPage);
        }
        if (
            last.classList.contains("sipoc-step") &&
            splitSipocStepTail(last, container, page, nextPage)
        ) {
            return true;
        }
        if (
            last.classList.contains("rich-block") &&
            splitRichAreaTail(last, page, nextPage)
        ) {
            return true;
        }
        if (
            last.matches(".para-block, .rich-block") &&
            splitTextBlockTail(last, page, nextPage)
        ) {
            return true;
        }
        if (children.length <= 1) return false;

        const fragment = getOrCreateSipocFragment(container, nextPage);
        fragment.insertBefore(last, fragment.firstChild);
        return true;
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

    function splitTextBlockTail(block, page, nextPage) {
        if (lastReason === "input" && block.contains(document.activeElement)) return false;
        const editable = block.querySelector(".rich-text-content");
        if (!editable) return false;
        const isRichBlock = block.classList.contains("rich-block");

        const meaningfulNodes = Array.from(editable.childNodes).filter((node) => {
            if (node.nodeType === Node.TEXT_NODE) return Boolean(node.textContent);
            return !(node.nodeName === "BR" && editable.childNodes.length === 1);
        });

        let clone;
        let cloneCreated = true;
        if (isRichBlock) {
            const result = getOrCreateRichFragment(block, nextPage);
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
            clone.removeAttribute("data-pagination-fragment-root");
            clone.querySelector(".rich-text-content")?.replaceChildren();
        }
        const cloneEditable = clone.querySelector(".rich-text-content");
        if (!cloneEditable) return false;

        if (meaningfulNodes.length > 1) {
            if (!isRichBlock) insertAtFlowStart(getContentCell(nextPage), [clone]);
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
                if (!isRichBlock) insertAtFlowStart(getContentCell(nextPage), [clone]);
                return true;
            }
            editable.textContent = text;
        }

        if (cloneCreated && (!isRichBlock || richFragmentIsEmpty(clone))) clone.remove();
        return false;
    }

    function rejoinContinuationBeforeWholeMove(node, sourceCell, nextCell) {
        const key = node?.dataset?.paginationFragmentKey;
        if (!key || !sourceCell || !nextCell) return false;
        const fragments = Array.from(
            nextCell.querySelectorAll(
                `:scope > [data-pagination-fragment-key="${CSS.escape(key)}"]:not([data-pagination-fragment-root="true"])`
            )
        );
        if (!fragments.length) return false;
        fragments.forEach((fragment) => sourceCell.appendChild(fragment));
        mergeFragments(sourceCell);
        return true;
    }

    function moveTailUnit(page, nextPage) {
        const cell = getContentCell(page);
        const nextCell = getContentCell(nextPage);
        const nodes = getFlowNodes(cell);
        if (!cell || !nextCell || !nodes.length) return false;
        const last = nodes[nodes.length - 1];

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

        if (
            last.classList.contains("rich-block") &&
            splitRichAreaTail(last, page, nextPage)
        ) {
            return { kind: "split", nodes: [last] };
        }

        if (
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
            !last.matches("h1, h2")
        ) {
            group.unshift(previous);
        }
        insertAtFlowStart(nextCell, group);
        return { kind: "move", nodes: group };
    }

    function mergeSipocStepFragment(root, fragmentStep) {
        const key = fragmentStep.dataset.paginationSipocStepKey;
        const rootStep = key
            ? root.querySelector(
                  `:scope > .sipoc-step[data-pagination-sipoc-step-key="${CSS.escape(key)}"][data-pagination-sipoc-step-root="true"]`
              )
            : null;
        if (!rootStep) {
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
                child.dataset.paginationSipocStepKey
            ) {
                mergeSipocStepFragment(root, child);
            } else {
                root.appendChild(child);
            }
        });
    }

    function mergeFragments(rootCell) {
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
            const type = root.dataset.paginationFragmentType ||
                fragments[0]?.dataset.paginationFragmentType ||
                (root.matches(".sipoc-container-class") ? "sipoc" :
                    root.matches(".toc-box") ? "toc" :
                        root.matches(".para-block, .rich-block") ? "text" : "table");

            fragments.forEach((fragment) => {
                if (type === "table") {
                    const targetBody = root.querySelector("table tbody");
                    const sourceBody = fragment.querySelector("table tbody");
                    if (targetBody && sourceBody) {
                        Array.from(sourceBody.rows).forEach((row) => targetBody.appendChild(row));
                    }
                } else if (type === "sipoc") {
                    mergeSipocFragment(root, fragment);
                } else if (type === "toc") {
                    Array.from(fragment.children).forEach((child) => root.appendChild(child));
                } else if (type === "rich") {
                    const targetText = root.querySelector(".rich-text-content");
                    const sourceText = fragment.querySelector(".rich-text-content");
                    if (targetText && sourceText) {
                        Array.from(sourceText.childNodes).forEach((child) =>
                            targetText.appendChild(child)
                        );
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
                } else if (type === "text") {
                    const target = root.querySelector(".rich-text-content");
                    const source = fragment.querySelector(".rich-text-content");
                    if (target && source) {
                        Array.from(source.childNodes).forEach((child) => target.appendChild(child));
                    }
                }
                fragment.remove();
            });
            delete root.dataset.paginationFragmentKey;
            delete root.dataset.paginationFragmentRoot;
            delete root.dataset.paginationFragmentType;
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
                if (owner) {
                    if (node.parentElement !== owner) {
                        owner.appendChild(node);
                    }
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
                if (!pendingOwner) {
                    delete container.dataset.paginationSipocOwnerKey;
                }
            });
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
            });
    }

    function normalizeOrigin(root) {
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
        mergeFragments(rootCell);
    }

    function canonicalizeSerializedHtml(html) {
        const holder = document.createElement("div");
        holder.innerHTML = String(html || "");
        const roots = Array.from(holder.querySelectorAll(PAGE_SELECTOR)).filter(
            (page) => page.dataset.paginationContinuation !== "true"
        );
        roots.forEach(normalizeOrigin);
        holder
            .querySelectorAll(".pagination-continuation-label")
            .forEach((label) => label.remove());
        holder.querySelectorAll("*").forEach((element) => {
            Array.from(element.attributes).forEach((attribute) => {
                if (attribute.name.startsWith("data-pagination-")) {
                    element.removeAttribute(attribute.name);
                }
            });
            element.classList.remove(
                "pagination-overflow",
                "pagination-overlay-control",
                "is-cell-editing",
                "resize-hover",
                ...CELL_SELECTION_DECORATION_CLASSES
            );
        });
        return holder.innerHTML;
    }

    function rootPages() {
        return Array.from(document.querySelectorAll(PAGE_SELECTOR)).filter(
            (page) => page.dataset.paginationContinuation !== "true"
        );
    }

    function splitOverflowingRoot(root) {
        if (root.id === "page-cover") return 0;
        let created = 0;
        let page = root;
        let safety = 0;

        while (page && safety < MAX_REFLOW_STEPS) {
            page.classList.remove("pagination-overflow");
            if (!pageOverflows(page)) {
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
                page.classList.add("pagination-overflow");
                break;
            }
            if (
                moveResult.kind === "move" &&
                !getFlowNodes(getContentCell(page)).length &&
                pageOverflows(nextPage)
            ) {
                const sourceCell = getContentCell(page);
                moveResult.nodes.forEach((node) => sourceCell.appendChild(node));
                if (!getFlowNodes(getContentCell(nextPage)).length) nextPage.remove();
                page.classList.add("pagination-overflow");
                break;
            }
            safety += 1;
        }

        if (safety >= MAX_REFLOW_STEPS) {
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
        statusElement.textContent = text;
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

    async function paginateDocument(reason = "manual") {
        if (reflowing) return { pages: updatePageNumbers(), overflow: 0 };
        const immediateReason =
            ["manual", "print", "init"].includes(reason) ||
            reason.startsWith("table-") ||
            reason.startsWith("sipoc-");
        if (
            !immediateReason &&
            activeDocumentEditable()
        ) {
            const pages = updatePageNumbers();
            const overflow = document.querySelectorAll(".pagination-overflow").length;
            setStatus("编辑中 · 离开当前内容后分页");
            return { pages, overflow, deferred: true };
        }
        reflowing = true;
        lastReason = reason;
        setStatus("正在整理分页", "working");

        try {
            annotatePages();
            const roots = rootPages();
            roots.forEach(normalizeOrigin);
            roots.forEach((page) => page.classList.remove("pagination-overflow"));
            roots.forEach(splitOverflowingRoot);
            pruneEmptyContinuationPages();
            window.recalcParaNumbers?.();
            window.recalcSipocNumbers?.();
            const pageCount = updatePageNumbers();
            const overflow = document.querySelectorAll(".pagination-overflow").length;
            if (typeof window.updateTOC === "function" && reason === "manual") {
                window.updateTOC();
            }
            setStatus(
                overflow ? `${pageCount} 页 · ${overflow} 处超长` : `${pageCount} 页 · 版面一致`,
                overflow ? "error" : ""
            );
            document.dispatchEvent(
                new CustomEvent("pagination-v2:complete", {
                    detail: { pageCount, overflow, reason },
                })
            );
            if (activeTableCell?.isConnected) {
                activeTableWrapper = activeTableCell.closest(
                    ".editable-table-wrapper"
                );
                if (activeTableWrapper) {
                    ensureLogicalTableId(activeTableWrapper);
                    syncTableContext();
                }
            }
            return { pages: pageCount, overflow };
        } finally {
            reflowing = false;
        }
    }

    function schedulePagination(reason = "input", delay = 240) {
        lastReason = reason;
        const structuralReason =
            reason.startsWith("table-") || reason.startsWith("sipoc-");
        if (
            !structuralReason &&
            Date.now() < structuralMutationGuardUntil &&
            ["mutation", "resize", "recalculate"].includes(reason)
        ) {
            return;
        }
        if (structuralReason) {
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
            return;
        }
        reflowTimer = window.setTimeout(() => {
            paginateDocument(reason);
        }, delay);
    }

    function hideSelectionToolbar() {
        const toolbar = document.getElementById("rt-toolbar");
        toolbar?.classList.add("opacity-0", "pointer-events-none");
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
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
        const range = selection.getRangeAt(0);
        const common =
            range.commonAncestorContainer.nodeType === Node.TEXT_NODE
                ? range.commonAncestorContainer.parentElement
                : range.commonAncestorContainer;
        if (!common?.closest?.("#document-wrapper [contenteditable='true']")) {
            return null;
        }
        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) return null;
        return rect;
    }

    function positionSelectionToolbar(bounds = selectionToolbarBounds()) {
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
        if (hasNativeTextSelection) {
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
                `${Math.max(160, viewportRight - viewportPadding * 2)}px`,
                "important"
            );
        } else {
            toolbar.style.removeProperty("max-width");
        }
        toolbar.classList.remove("opacity-0", "pointer-events-none");
        toolbar.style.left = "50%";
        toolbar.style.top = "0";
        const toolbarRect = toolbar.getBoundingClientRect();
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
        const placeAbove = bounds.top >= toolbarRect.height + viewportPadding + 8;
        toolbar.dataset.placement = placeAbove ? "top" : "bottom";
        toolbar.style.left = `${left}px`;
        toolbar.style.top = `${
            placeAbove ? bounds.top - 8 : bounds.bottom + 8
        }px`;
    }

    function syncSelectionToolbarPosition() {
        window.requestAnimationFrame(() => {
            const bounds = selectionToolbarBounds();
            if (bounds) positionSelectionToolbar(bounds);
            else if (
                document.querySelectorAll("#document-wrapper .cell-selected").length < 2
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
                CELL_SELECTION_DECORATION_CLASSES.forEach((className) => {
                    cell.classList.remove(className);
                });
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
        return logicalTableWrappers(wrapper)
            .map((candidate) =>
                candidate.querySelector(
                    ".editable-table .cell-selected, .editable-table td, .editable-table th"
                )
            )
            .find(Boolean) || null;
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

    function applyFixedTemplateRangeSelection(anchor, current, options = {}) {
        const table = fixedTemplateTableForCell(current);
        if (
            !table ||
            !anchor?.isConnected ||
            fixedTemplateTableForCell(anchor) !== table
        ) {
            return false;
        }
        const grid = buildTableGrid(table);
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
            return fixedTemplateTableForCell(cell) === selectionState.table;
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
        cell.focus({ preventScroll: true });
        let range = null;
        if (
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

    function finalizePointerTableSelection(event) {
        if (!pointerTableSelection) return;
        const selectionState = pointerTableSelection;
        pointerTableSelection = null;
        stopTableSelectionAutoScroll();
        document.body.classList.remove("pagination-table-selecting");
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
        if (cell && pointerSelectionMatchesCell(selectionState, cell)) {
            applyPointerTableSelection(selectionState, cell);
            logicalSelectionAnchor = selectionState.anchor;
        }
        suppressLegacyTableClickUntil = Date.now() + 400;
        suppressLegacyTableClickPoint = {
            x: event.clientX,
            y: event.clientY,
        };
        event.preventDefault();
        event.stopPropagation();
    }

    function installLogicalTableSelection() {
        if (document.body.dataset.paginationLogicalSelection === VERSION) return;
        document.body.dataset.paginationLogicalSelection = VERSION;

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
                    fixedTemplateTableForCell(logicalSelectionAnchor) === table
                        ? logicalSelectionAnchor
                        : cell;
                logicalSelectionAnchor = anchor;
                pointerTableSelection = {
                    pointerId: event.pointerId,
                    kind: "fixed",
                    anchor,
                    current: cell,
                    table,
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
                event.preventDefault();
                event.stopPropagation();
                exitTableCellEditing();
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
                activateTableContext(cell);
                applyLogicalRangeSelection(anchor, cell, {
                    showToolbar: false,
                });
                pointerTableSelection = {
                    pointerId: event.pointerId,
                    kind: "logical",
                    anchor,
                    current: cell,
                    logicalId,
                    clientX: event.clientX,
                    clientY: event.clientY,
                    dragged: true,
                };
                document.body.classList.add("pagination-table-selecting");
                runTableSelectionAutoScroll();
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
                if (
                    pointerTableSelection.kind === "fixed" &&
                    !pointerTableSelection.dragged
                ) {
                    if (cell === pointerTableSelection.anchor) return;
                    pointerTableSelection.dragged = true;
                    document.activeElement
                        ?.closest?.(FIXED_TABLE_CELL_SELECTOR)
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
        document.addEventListener(
            "pointercancel",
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
                    suppressLegacyTableClickUntil = 0;
                    suppressLegacyTableClickPoint = null;
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    return;
                }
                if (now > suppressLegacyTableClickUntil) {
                    suppressLegacyTableClickPoint = null;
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
                    schedulePagination("table-cell-edit", 100);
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

    function normalizeActiveLogicalTable() {
        if (!activeTableWrapper?.isConnected) return null;
        const logicalId = ensureLogicalTableId(activeTableWrapper);
        const trackedCell = activeCellInLogicalTable(activeTableWrapper);
        const rootPage = rootPageForNode(activeTableWrapper);
        if (rootPage) {
            const wasReflowing = reflowing;
            reflowing = true;
            try {
                normalizeOrigin(rootPage);
            } finally {
                reflowing = wasReflowing;
            }
        }
        const wrapper =
            trackedCell?.isConnected
                ? trackedCell.closest(".editable-table-wrapper")
                : document.querySelector(
                      `.editable-table-wrapper[data-pagination-logical-table-id="${CSS.escape(logicalId)}"]`
                  );
        if (!wrapper) return null;
        ensureLogicalTableId(wrapper);
        activeTableWrapper = wrapper;
        activeTableCell =
            trackedCell?.isConnected
                ? trackedCell
                : wrapper.querySelector(
                      ".editable-table .cell-selected, .editable-table td, .editable-table th"
                  );
        return {
            wrapper,
            table: editableTableForWrapper(wrapper),
            cell: activeTableCell,
            logicalId,
        };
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

    function insertLogicalRows(table, referenceCell, position, rawCount) {
        const count = Math.max(
            1,
            Math.min(100, Number.parseInt(rawCount, 10) || 1)
        );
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

    function insertLogicalColumn(table, referenceCell, position) {
        const grid = buildTableGrid(table);
        const reference = grid.origins.get(referenceCell);
        if (!reference || !grid.rows.length) return false;
        const boundary = Math.max(
            0,
            Math.min(
                grid.columnCount,
                position === "before"
                    ? reference.column
                    : reference.column + reference.colSpan
            )
        );
        window.pushUndo?.();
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
        table.querySelectorAll("th, td").forEach((cell) => {
            cell.style.removeProperty("width");
        });
        return true;
    }

    function deleteLogicalRow(table, referenceCell) {
        const grid = buildTableGrid(table);
        const reference = grid.origins.get(referenceCell);
        if (!reference || grid.rows.length <= 1) {
            window.showToast?.("至少保留一行");
            return false;
        }
        const rowIndex = reference.row;
        const row = grid.rows[rowIndex];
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
        row.remove();
        return true;
    }

    function deleteLogicalColumn(table, referenceCell) {
        const grid = buildTableGrid(table);
        const reference = grid.origins.get(referenceCell);
        if (!reference || grid.columnCount <= 1) {
            window.showToast?.("至少保留一列");
            return false;
        }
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
        return true;
    }

    function mergeLogicalCells(table) {
        const grid = buildTableGrid(table);
        const selected = new Set(
            Array.from(table.querySelectorAll(".cell-selected"))
        );
        if (selected.size < 2) {
            window.showToast?.("请拖动鼠标选择连续单元格后再合并");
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
                if (cell) covered.add(cell);
            }
        }
        if (Array.from(covered).some((cell) => !selected.has(cell))) {
            window.showToast?.("只能合并一个连续的矩形区域");
            return false;
        }
        const target = grid.matrix[minRow]?.[minColumn];
        if (!target) return false;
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
            const html = cell.innerHTML.trim();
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
        window.showToast?.("单元格已合并");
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
        const text = block
            ?.querySelector(".rich-text-content")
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

    function clearContextDockPosition() {
        if (!contextDock) return;
        contextDock.style.removeProperty("left");
        contextDock.style.removeProperty("right");
        contextDock.style.removeProperty("top");
        contextDock.style.removeProperty("bottom");
        contextDock.style.removeProperty("width");
        contextDock.style.removeProperty("transform");
        document.body.classList.remove("pagination-dock-rail");
        document.body.style.removeProperty("--pagination-dock-shift");
    }

    function positionContextDock(anchor) {
        if (!contextDock || contextDock.hidden || !anchor?.isConnected) return;
        contextDock.__paginationAnchor = anchor;
        clearContextDockPosition();
        const padding = 12;
        const gap = 12;
        const commentPanelRect = openCommentPanelRect();
        const viewportRight = commentPanelRect
            ? Math.max(padding * 2 + 188, commentPanelRect.left)
            : innerWidth;
        if (viewportRight <= 980) {
            contextDock.style.left = `${padding}px`;
            contextDock.style.right = `${
                Math.max(padding, innerWidth - viewportRight + padding)
            }px`;
            contextDock.style.top = "auto";
            contextDock.style.bottom = `${padding}px`;
            contextDock.style.width = "auto";
            contextDock.style.transform = "none";
            return;
        }

        contextDock.style.left = "0";
        contextDock.style.right = "auto";
        contextDock.style.top = "0";
        contextDock.style.bottom = "auto";
        contextDock.style.transform = "none";
        const rect = contextDock.getBoundingClientRect();
        const pageRect = anchor.closest?.(PAGE_SELECTOR)?.getBoundingClientRect();
        const anchorRect = anchor.getBoundingClientRect();
        const ribbonBottom =
            officeRibbon?.getBoundingClientRect().bottom || padding;
        let left = Math.max(
            padding,
            Math.min(
                viewportRight - rect.width - padding,
                anchorRect.right + gap
            )
        );

        if (pageRect) {
            const rightSpace = viewportRight - pageRect.right;
            const leftSpace = pageRect.left;
            if (rightSpace >= rect.width + gap + padding) {
                left = pageRect.right + gap;
            } else if (leftSpace >= rect.width + gap + padding) {
                left = pageRect.left - rect.width - gap;
            } else {
                left = Math.max(
                    padding,
                    viewportRight - rect.width - padding
                );
                const shift = Math.max(0, pageRect.right + gap - left);
                document.body.classList.add("pagination-dock-rail");
                document.body.style.setProperty(
                    "--pagination-dock-shift",
                    `${Math.ceil(shift)}px`
                );
            }
        }

        const top = Math.max(
            ribbonBottom + 8,
            Math.min(
                innerHeight - rect.height - padding,
                anchorRect.top - 8
            )
        );
        contextDock.style.left = `${Math.round(left)}px`;
        contextDock.style.top = `${Math.round(top)}px`;
    }

    function installCommentPanelToolSync() {
        const panel = document.getElementById("comment-panel");
        if (!panel) return;
        const positionTools = () => {
                const anchor =
                    activeMatrixCell ||
                    activeTableCell ||
                    activeSipocCell ||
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
        contextDock.hidden = false;
        contextDock.dataset.mode = mode;
        contextDock
            .querySelectorAll(".pagination-context-mode")
            .forEach((panel) => {
                panel.hidden = panel.dataset.contextMode !== mode;
            });
        const kind = contextDock.querySelector(".pagination-context-kind");
        const title = contextDock.querySelector(".pagination-context-title");
        if (kind) {
            kind.innerHTML =
                mode === "table" || mode === "matrix" || mode === "sipoc"
                    ? officeIcon("table")
                    : officeIcon("wrench");
        }
        if (title) title.textContent = "工具栏";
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
                element.hidden = !activeContextBlock.classList.contains("rich-block");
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
        document.body.dataset.paginationTableSelection = String(selected);
        const rows = grid.rows.length;
        const columns = grid.columnCount;
        const meta = contextDock.querySelector("[data-context-table-meta]");
        if (meta) {
            const selectionText = selected
                ? `已选 ${selected} 格`
                : "请先点击单元格";
            meta.textContent = `${selectionText} · ${rows} 行 × ${columns} 列`;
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

    function activateParagraphContext(block) {
        if (!block || !document.body.contains(block)) return;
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

    function activateTableContext(target) {
        const wrapper = target?.closest?.(".editable-table-wrapper");
        if (!wrapper || !document.body.contains(wrapper)) return;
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
        if (!preserveSelection) window.clearTableSelection?.();
        activeSipocStep = step;
        activeSipocCell =
            target.closest?.(".sipoc-table td, .sipoc-table th") || activeSipocCell;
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
        setOfficeContext("none");
        syncMatrixContext();
        positionContextDock(cell);
    }

    function hideContextDock() {
        if (contextDock) contextDock.hidden = true;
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
        if (!activeContextBlock || !document.body.contains(activeContextBlock)) {
            return;
        }
        window.pushUndo?.();
        if (style === "none" || !NUMBER_LEVEL_TO_DATA_LEVEL[numberLevel]) {
            activeContextBlock.dataset.level = "0";
            delete activeContextBlock.dataset.numberStyle;
        } else {
            activeContextBlock.dataset.level = String(
                NUMBER_LEVEL_TO_DATA_LEVEL[numberLevel]
            );
            activeContextBlock.dataset.numberStyle = style;
        }
        window.recalcParaNumbers?.();
        syncParagraphContext();
        schedulePagination("paragraph-numbering", 80);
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

    function insertIntoActiveRichBlock(command) {
        if (!activeContextBlock?.classList.contains("rich-block")) return;
        const selector =
            command === "insert-table"
                ? "button[onclick*='insertRichTable']"
                : "button[onclick*='insertRichImage']";
        const button = activeContextBlock.querySelector(`.rich-toolbar ${selector}`);
        if (!button) return;
        if (command === "insert-table") window.insertRichTable?.(button);
        else window.insertRichImage?.(button);
        schedulePagination(command, 80);
    }

    function runParagraphCommand(command) {
        if (!activeContextBlock || !document.body.contains(activeContextBlock)) {
            hideContextDock();
            return;
        }
        const trigger = activeContextBlock.querySelector(".rich-text-content");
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
        popover.style.left = `${Math.round(left)}px`;
        popover.style.top = `${Math.round(top)}px`;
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
                <input type="number" min="1" max="100" step="1" value="1" data-batch-row-count>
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
            const context = normalizeActiveLogicalTable();
            if (!context?.table || !context.cell) {
                hideBatchRowPopover();
                return;
            }
            const count = batchRowPopover.querySelector(
                "[data-batch-row-count]"
            )?.value;
            const inserted = insertLogicalRows(
                context.table,
                context.cell,
                button.dataset.batchRowPosition,
                count
            );
            hideBatchRowPopover();
            if (!inserted) return;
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
        if (!activeTableWrapper) return null;
        let cell = activeCellInLogicalTable(activeTableWrapper);
        if (!cell) {
            cell =
                activeTableWrapper.querySelector(
                    ".editable-table td:focus, .editable-table th:focus"
                ) || activeTableWrapper.querySelector(".editable-table td, .editable-table th");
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
        if (!activeTableWrapper || !document.body.contains(activeTableWrapper)) {
            hideContextDock();
            return;
        }
        ensureSelectedTableCell();
        if (command === "batch-rows") {
            openBatchRowPopover(options.anchor);
            return;
        }
        const context = normalizeActiveLogicalTable();
        if (!context?.table || !context.cell) return;
        const { table, cell, wrapper } = context;
        const uid = activeTableUid();
        let changed = false;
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
            changed = deleteLogicalRow(table, cell);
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
            window.bakeTableWidths?.();
            window.recalcParaNumbers?.();
        }
        if (command !== "format" && command !== "delete-table") {
            hideSelectionToolbar();
        }
        if (command !== "delete-table") {
            window.setTimeout(syncTableContext, 0);
        }
        if (changed) schedulePagination(`table-${command}`, 20);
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
        const wrapper = activeMatrixWrapper;
        const table =
            activeMatrixCell.closest(".premium-matrix") ||
            wrapper.querySelector(".premium-matrix");
        const type =
            window._detectMatrixType?.(activeMatrixCell) || "support";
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
        actions[command]?.();
        window.setTimeout(() => {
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
        ensureSelectedSipocCell();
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
                            <button type="button" class="office-icon-command" data-office-action="comment-add" title="添加批注">□</button>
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
                            <button type="button" class="office-large-button" data-office-action="comment-add"><span class="office-large-icon">□</span><span>新建批注</span></button>
                            <button type="button" id="annotation-mode-btn-top" class="office-large-button" data-office-action="comment-panel"><span class="office-large-icon">▥</span><span>批注面板</span></button>
                            <button type="button" class="office-large-button" data-office-action="comment-list"><span class="office-large-icon">☰</span><span>查看批注</span></button>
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

    function officeChoiceOptions(choices, showDetails = false) {
        return choices
            .map(([value, label, details]) => {
                const text =
                    showDetails && details ? `${label} (${details})` : label;
                return `<option value="${escapeOfficeMarkup(value)}">${escapeOfficeMarkup(text)}</option>`;
            })
            .join("");
    }

    const OFFICE_ICON_PATHS = {
        "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
        redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
        save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>',
        copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
        revision: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
        archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v13h16V8"/><path d="M10 12h4"/>',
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
        return `
            <div class="office-commandbar">
                <span id="branch-indicator" hidden aria-hidden="true">${escapeOfficeMarkup(state.branch)}</span>
                <span class="office-pagination-state" data-pagination-status-host hidden aria-hidden="true"></span>
                <div class="office-commandbar-tools" role="toolbar" aria-label="文档编辑工具">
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
                        ${officeLabeledButton({ action: "flowchart-after-toc", icon: "flowchart", label: "流程图", id: "flowchart-after-toc-btn", title: "将流程图置于目录后" })}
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
                            ${officeLabeledButton({ action: "comment-add", icon: "comment", label: "批注" })}
                            ${officeLabeledButton({ action: "comment-list", icon: "comments", label: "列表" })}
                            ${officeLabeledButton({ action: "comment-panel", icon: "comments", label: "审阅" })}
                        </div>
                        <div class="office-review-row" role="group" aria-label="目录与分页">
                            <label class="office-command-toggle" title="目录中显示三级标题"><input id="toc-show-sub-top" type="checkbox" checked><span>三级目录</span></label>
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
        officeRibbon.dataset.officeContext = mode;
        let activeTools = null;
        officeRibbon
            .querySelectorAll("[data-office-context-tools]")
            .forEach((tools) => {
                const active = tools.dataset.officeContextTools === mode;
                tools.hidden = !active;
                if (active) activeTools = tools;
            });
        if (activeTools) {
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
                meta.textContent = `${data.rows || 0} 行 × ${data.columns || 0} 列 · 已选 ${data.selection || 0} 格`;
            }
        } else if (mode === "sipoc") {
            const meta = officeRibbon.querySelector("[data-office-sipoc-meta]");
            if (meta) meta.textContent = data.text || "SIPOC 表格";
        }
    }

    function runOfficeAction(action) {
        if (!action) return;
        if (action.startsWith("format-")) {
            window.formatText?.(action.slice(7));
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
            "task-card": () => window.openTaskCardPanel?.(),
            "export-docx": () => window.exportWordDocx?.(),
            "export-doc": () => window.exportWordDoc?.(),
            "export-json": () => window.exportJSON?.(),
            "export-pdf": () => window.printPreCheck?.(),
            "import-json": () => document.getElementById("import-json-input")?.click(),
            "import-word": () =>
                document.getElementById("import-word-docx-input")?.click(),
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
            "comment-list": () => window.openCommentPanel?.(),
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

    function applyTextHighlight(color) {
        window.formatText?.("hiliteColor", color);
        const selection = window.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return;
        const range = selection.getRangeAt(0);
        const common =
            range.commonAncestorContainer.nodeType === Node.TEXT_NODE
                ? range.commonAncestorContainer.parentElement
                : range.commonAncestorContainer;
        const editable = common?.closest?.(
            "#document-wrapper [contenteditable='true']"
        );
        if (!editable) return;
        const highlighted = [
            editable,
            ...editable.querySelectorAll(
                "[style*='background'], [bgcolor]"
            ),
        ].filter((element) => {
            if (element !== editable && !range.intersectsNode(element)) {
                return false;
            }
            return Boolean(
                element.style.backgroundColor ||
                    element.style.background ||
                    element.getAttribute("bgcolor")
            );
        });
        highlighted.forEach((element) => {
            element.style.setProperty("background-color", color, "important");
            element.dataset.textHighlight = color;
        });
    }

    function captureEditableRange() {
        const selection = window.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return null;
        const range = selection.getRangeAt(0);
        const common =
            range.commonAncestorContainer.nodeType === Node.TEXT_NODE
                ? range.commonAncestorContainer.parentElement
                : range.commonAncestorContainer;
        if (!common?.closest?.("#document-wrapper [contenteditable='true']")) {
            return null;
        }
        return range.cloneRange();
    }

    function restoreEditableRange() {
        if (!savedEditableRange) return false;
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(savedEditableRange.cloneRange());
        return true;
    }

    function clearTextHighlight() {
        restoreEditableRange();
        const selection = window.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return;
        const range = selection.getRangeAt(0).cloneRange();
        window.formatText?.("hiliteColor", "transparent");
        const common =
            range.commonAncestorContainer.nodeType === Node.TEXT_NODE
                ? range.commonAncestorContainer.parentElement
                : range.commonAncestorContainer;
        const editable = common?.closest?.(
            "#document-wrapper [contenteditable='true']"
        );
        if (!editable) return;
        [editable, ...editable.querySelectorAll("[data-text-highlight]")].forEach(
            (element) => {
                if (element !== editable && !range.intersectsNode(element)) return;
                element.style.removeProperty("background-color");
                delete element.dataset.textHighlight;
            }
        );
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
        if (mode === "text") {
            if (colorPalette && !colorPalette.hidden) restoreEditableRange();
            window.formatText?.("foreColor", color);
        } else if (mode === "highlight") {
            if (colorPalette && !colorPalette.hidden) restoreEditableRange();
            applyTextHighlight(color);
        } else if (mode === "fill") {
            window.applyTableCellFill?.(color);
        }
        updateColorControls(mode, color);
    }

    function clearPaletteColor(mode) {
        if (mode === "fill") {
            window.clearTableCellFill?.();
        } else if (mode === "highlight") {
            clearTextHighlight();
        } else {
            restoreEditableRange();
            window.formatText?.("foreColor", "#000000");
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
            savedEditableRange = captureEditableRange() || savedEditableRange;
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
                        captureEditableRange() || savedEditableRange;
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
            savedEditableRange = captureEditableRange() || savedEditableRange;
            if (control.matches("button")) event.preventDefault();
        });
        toolbar.addEventListener("click", (event) => {
            const button = event.target.closest("[data-mini-action]");
            if (button) window.formatText?.(button.dataset.miniAction);
            const command = event.target.closest("[data-mini-command]");
            if (command?.dataset.miniCommand === "clear-fill") {
                window.clearTableCellFill?.();
            }
        });
        toolbar.addEventListener("change", (event) => {
            const select = event.target.closest("[data-mini-select]");
            if (select) {
                restoreEditableRange();
                window.formatText?.(select.dataset.miniSelect, select.value);
                select.selectedIndex = 0;
                window.requestAnimationFrame(() => positionSelectionToolbar());
            }
            if (event.target.matches('[data-mini-color="text"]')) {
                applyPaletteColor("text", event.target.value);
            } else if (event.target.matches('[data-mini-color="highlight"]')) {
                applyPaletteColor("highlight", event.target.value);
            } else if (event.target.matches('[data-mini-color="fill"]')) {
                applyPaletteColor("fill", event.target.value);
            }
        });
    }

    function installOfficeRibbon() {
        const ribbon = document.querySelector(".top-ribbon");
        if (!ribbon || ribbon.dataset.officeRibbon === VERSION) return;
        const oldAccess = ribbon.querySelector("#document-access-level");
        const oldModule = ribbon.querySelector("#insert-module-type");
        const oldBranch = ribbon.querySelector("#branch-indicator");
        const state = {
            documentName:
                document.querySelector("#page-cover h1[contenteditable='true']")
                    ?.textContent?.trim() || "流程文件模板",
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
        const titleSource = document.querySelector(
            "#page-cover h1[contenteditable='true']"
        );
        const syncBrowserTitle = () => {
            const documentName =
                titleSource?.textContent?.trim() ||
                state.documentName ||
                "流程文件模板";
            const branch =
                document
                    .getElementById("branch-indicator")
                    ?.textContent?.replace(/^分支[：:]\s*/, "")
                    .trim() ||
                state.branch.replace(/^分支[：:]\s*/, "").trim();
            document.title = `${documentName} · ${branch} | 流程文件模板`;
        };
        syncBrowserTitle();
        titleSource?.addEventListener("input", syncBrowserTitle);
        ribbon.dataset.officeRibbon = VERSION;
        ribbon.className = "top-ribbon office-ribbon no-print";
        ribbon.innerHTML = compactOfficeRibbonMarkup(state);
        officeRibbon = ribbon;
        const branchIndicator = ribbon.querySelector("#branch-indicator");
        if (branchIndicator) {
            new MutationObserver(syncBrowserTitle).observe(branchIndicator, {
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
        const toolStrip = ribbon.querySelector(".office-commandbar-tools");
        toolStrip?.addEventListener(
            "wheel",
            (event) => {
                if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
                toolStrip.scrollLeft += event.deltaY;
                event.preventDefault();
            },
            { passive: false }
        );

        ribbon.addEventListener("mousedown", (event) => {
            if (
                event.target.closest(
                    "[data-office-preserve-selection], [data-office-table-command], [data-office-sipoc-command]"
                )
            ) {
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
                window.formatText?.(select.dataset.officeSelect, select.value);
                select.selectedIndex = 0;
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
                        <button type="button" class="pagination-context-button" data-context-command="insert-table" title="在当前富文本段落插入表格">▦ 插入表格</button>
                        <button type="button" class="pagination-context-button" data-context-command="insert-image" title="在当前富文本段落插入图片">▧ 插入图片</button>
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
            if (mode === "table") {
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
            const block = event.target.closest?.(".para-block, .rich-block");
            if (block) {
                activateParagraphContext(block);
                return;
            }
            if (
                !event.target.closest?.(
                    ".top-ribbon, #rt-toolbar, #pagination-color-palette, #pagination-numbering-palette, #pagination-batch-row-popover, #comment-panel, #comment-input-popup"
                )
            ) {
                hideContextDock();
            }
        });

        document.addEventListener(
            "scroll",
            () => {
                const anchor =
                    activeMatrixCell ||
                    activeTableCell ||
                    activeSipocCell ||
                    activeContextBlock;
                if (anchor && !contextDock?.hidden) {
                    window.requestAnimationFrame(() =>
                        positionContextDock(anchor)
                    );
                }
            },
            { passive: true }
        );
        window.addEventListener("resize", () => {
            const anchor =
                activeMatrixCell ||
                activeTableCell ||
                activeSipocCell ||
                activeContextBlock;
            if (anchor && !contextDock?.hidden) positionContextDock(anchor);
        });

        document.addEventListener("selectionchange", () => {
            window.requestAnimationFrame(() => {
                const selected = document.querySelectorAll(".cell-selected").length;
                if (activeTableWrapper) syncTableContext();
                const miniToolbar = document.getElementById("rt-toolbar");
                if (
                    miniToolbar &&
                    document.activeElement &&
                    miniToolbar.contains(document.activeElement)
                ) {
                    return;
                }
                const selection = window.getSelection();
                if ((!selection || selection.isCollapsed) && selected < 2) {
                    hideSelectionToolbar();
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
            hideEditorContextMenu();
            hideContextDock();
        });
    }

    function hideEditorContextMenu() {
        if (contextMenu) contextMenu.hidden = true;
        document.body.classList.remove("pagination-menu-rail");
        document.body.style.removeProperty("--pagination-menu-shift");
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
                    `${shift}px`
                );
            }
        }
        const top = Math.max(
            ribbonBottom + 8,
            Math.min(innerHeight - rect.height - padding, clientY)
        );
        contextMenu.style.left = `${left}px`;
        contextMenu.style.top = `${top}px`;
    }

    function runEditorContextMenuCommand(command) {
        if (command.startsWith("format-")) {
            window.formatText?.(command.slice(7));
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

    function sanitizedClipboardCellHtml(sourceCell) {
        const container = document.createElement("div");
        container.innerHTML = sourceCell?.innerHTML || "<br>";
        container
            .querySelectorAll(
                "script, style, iframe, object, embed, form, input, button, textarea, select, link, meta"
            )
            .forEach((node) => node.remove());
        const allowed = new Set([
            "BR",
            "B",
            "STRONG",
            "I",
            "EM",
            "U",
            "S",
            "STRIKE",
            "SPAN",
            "P",
            "DIV",
            "UL",
            "OL",
            "LI",
            "SUB",
            "SUP",
        ]);
        const safeStyle = new Set([
            "color",
            "font-weight",
            "font-style",
            "text-decoration",
            "text-align",
            "list-style-type",
            "margin-left",
            "padding-left",
        ]);
        Array.from(container.querySelectorAll("*")).forEach((node) => {
            if (!allowed.has(node.tagName)) {
                node.replaceWith(...node.childNodes);
                return;
            }
            const styleValues = [];
            safeStyle.forEach((property) => {
                const value = node.style.getPropertyValue(property);
                if (
                    value &&
                    !/url\s*\(|expression\s*\(|javascript:/i.test(value)
                ) {
                    styleValues.push(`${property}:${value}`);
                }
            });
            Array.from(node.attributes).forEach((attribute) =>
                node.removeAttribute(attribute.name)
            );
            if (styleValues.length) {
                node.setAttribute("style", styleValues.join(";"));
            }
        });
        return container.innerHTML.trim() || "<br>";
    }

    function safeClipboardColor(value) {
        const color = String(value || "").trim();
        if (
            !color ||
            /url\s*\(|expression\s*\(|javascript:/i.test(color) ||
            color.length > 80
        ) {
            return "";
        }
        return color;
    }

    function sourceColumnWeights(sourceTable) {
        const sourceCells = Array.from(sourceTable?.rows?.[0]?.cells || []);
        if (!sourceCells.length) return [];
        const weights = sourceCells.map((cell) => {
            const raw =
                cell.style.width ||
                cell.getAttribute("width") ||
                cell.getBoundingClientRect?.().width ||
                1;
            return Math.max(1, Number.parseFloat(raw) || 1);
        });
        const total = weights.reduce((sum, weight) => sum + weight, 0);
        return weights.map((weight) => (weight / total) * 100);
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
        table.className = "editable-table clipboard-editable-table";
        table.dataset.uid = uid;
        table.style.width = "100%";
        table.style.tableLayout = "fixed";
        const tbody = document.createElement("tbody");
        const weights = sourceColumnWeights(sourceTable);
        Array.from(sourceTable.rows || []).forEach((sourceRow, rowIndex) => {
            const row = document.createElement("tr");
            Array.from(sourceRow.cells || []).forEach((sourceCell, cellIndex) => {
                const tag = sourceCell.tagName === "TH" ? "th" : "td";
                const cell = document.createElement(tag);
                const rowSpan = Math.max(
                    1,
                    Number.parseInt(sourceCell.getAttribute("rowspan") || "1", 10) ||
                        1
                );
                const colSpan = Math.max(
                    1,
                    Number.parseInt(sourceCell.getAttribute("colspan") || "1", 10) ||
                        1
                );
                if (rowSpan > 1) cell.rowSpan = rowSpan;
                if (colSpan > 1) cell.colSpan = colSpan;
                cell.contentEditable = "true";
                cell.innerHTML = sanitizedClipboardCellHtml(sourceCell);
                const textAlign = sourceCell.style.textAlign;
                const verticalAlign = sourceCell.style.verticalAlign;
                if (textAlign) cell.style.textAlign = textAlign;
                if (verticalAlign) cell.style.verticalAlign = verticalAlign;
                const fill = safeClipboardColor(
                    sourceCell.style.backgroundColor ||
                        sourceCell.getAttribute("bgcolor")
                );
                if (fill) {
                    cell.dataset.cellFill = fill;
                    cell.style.backgroundColor = fill;
                }
                if (rowIndex === 0 && weights[cellIndex]) {
                    cell.style.width = `${weights[cellIndex].toFixed(4)}%`;
                }
                row.appendChild(cell);
            });
            if (row.cells.length) tbody.appendChild(row);
        });
        if (!tbody.rows.length) {
            const row = tbody.insertRow();
            const cell = row.insertCell();
            cell.contentEditable = "true";
            cell.innerHTML = "<br>";
        }
        table.appendChild(tbody);
        wrapper.appendChild(table);
        ensureLogicalTableId(wrapper);
        return wrapper;
    }

    function tableFromClipboardText(text) {
        const rows = String(text || "")
            .replace(/\r\n?/g, "\n")
            .split("\n")
            .filter((row, index, all) => row.length || index < all.length - 1)
            .map((row) => row.split("\t"));
        if (!rows.length || !rows.some((row) => row.length > 1)) return null;
        const table = document.createElement("table");
        const tbody = document.createElement("tbody");
        rows.forEach((values) => {
            const row = document.createElement("tr");
            values.forEach((value) => {
                const cell = document.createElement("td");
                cell.textContent = value;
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

    function installExternalTablePaste() {
        if (document.body.dataset.paginationClipboardTables === VERSION) return;
        document.body.dataset.paginationClipboardTables = VERSION;
        document.addEventListener(
            "paste",
            (event) => {
                const target = event.target?.closest?.("#document-wrapper *");
                if (!target || target.closest(".logo-zone")) return;
                const html = event.clipboardData?.getData("text/html") || "";
                const text = event.clipboardData?.getData("text/plain") || "";
                const parser = document.createElement("template");
                parser.innerHTML = html;
                const sourceTables = Array.from(
                    parser.content.querySelectorAll("table")
                );
                if (!sourceTables.length) {
                    const textTable = tableFromClipboardText(text);
                    if (textTable) sourceTables.push(textTable);
                }
                if (!sourceTables.length) return;

                event.preventDefault();
                event.stopImmediatePropagation();
                exitTableCellEditing();
                const insertion = clipboardInsertionPoint(target);
                if (!insertion.area) {
                    window.showToast?.("当前区域不能插入表格");
                    return;
                }
                window.pushUndo?.();
                let reference = insertion.reference;
                const wrappers = sourceTables
                    .map((table, index) =>
                        buildEditableClipboardTable(table, index)
                    )
                    .filter(Boolean);
                wrappers.forEach((wrapper) => {
                    if (reference?.parentElement === insertion.area) {
                        reference.insertAdjacentElement("afterend", wrapper);
                    } else {
                        insertion.area.appendChild(wrapper);
                    }
                    reference = wrapper;
                });
                window.upgradeLiveDOM?.();
                wrappers.forEach((wrapper) => {
                    ensureLogicalTableId(wrapper);
                    wrapper
                        .querySelectorAll("td, th")
                        .forEach((cell) => cell.setAttribute("contenteditable", "true"));
                });
                window.normalizeTableCellPrintFills?.(insertion.area);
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
        const cells = Array.from(table?.rows?.[0]?.cells || []);
        if (cells.length < 2) return [];
        const widths = cells.map((cell) => cell.getBoundingClientRect().width);
        const total = widths.reduce((sum, width) => sum + width, 0);
        if (!total) return [];
        return widths.map((width) => (width / total) * 100);
    }

    function applyTableColumnPercentages(table, percentages) {
        if (!table || !percentages.length) return;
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

    function syncResizedLogicalTable(sourceCell) {
        const sourceTable = sourceCell?.closest?.(
            ".editable-table, .premium-matrix, .sipoc-table"
        );
        if (!sourceTable) return;
        const percentages = tableColumnPercentages(sourceTable);
        if (!percentages.length) return;
        const wrapper = sourceTable.closest(".editable-table-wrapper");
        if (wrapper) {
            logicalTableWrappers(wrapper).forEach((candidate) => {
                applyTableColumnPercentages(
                    editableTableForWrapper(candidate),
                    percentages
                );
            });
        } else {
            applyTableColumnPercentages(sourceTable, percentages);
        }
    }

    function installResizeStateCleanup() {
        document.addEventListener("mousemove", (event) => {
            if (document.body.classList.contains("pagination-column-resizing")) return;
            const current = event.target.closest?.("th.resize-hover, td.resize-hover");
            clearResizeMarkers(current || null);
        });
        document.addEventListener("mousedown", (event) => {
            const cell = event.target.closest?.("th.resize-hover, td.resize-hover");
            if (!cell) return;
            resizeSourceCell = cell;
            window.clearTableSelection?.();
            document.body.classList.add("pagination-column-resizing");
        });
        const release = () => {
            const sourceCell = resizeSourceCell;
            resizeSourceCell = null;
            document.body.classList.remove("pagination-column-resizing");
            clearResizeMarkers();
            if (!sourceCell?.isConnected) return;
            window.requestAnimationFrame(() => {
                syncResizedLogicalTable(sourceCell);
                window.bakeTableWidths?.();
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
        const select =
            cover?.querySelector?.("[data-document-level-select]") ||
            scope.querySelector?.("[data-document-level-select]");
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
            const select = document.querySelector(
                "#page-cover [data-document-level-select]"
            );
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
            .querySelectorAll?.("#document-wrapper .delete-btn-wrapper")
            .forEach((control) => control.remove());
    }

    function installModalContextGuards() {
        [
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

    function installObservers() {
        const wrapper = document.getElementById("document-wrapper");
        if (!wrapper) return;

        wrapper.addEventListener("input", () => schedulePagination("input", 320));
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
                    schedulePagination("image", 80);
                }
            },
            true
        );

        const resizeObserver = new ResizeObserver(() => {
            if (!reflowing) schedulePagination("resize", 160);
        });
        rootPages().forEach((page) => resizeObserver.observe(page));

        const mutationObserver = new MutationObserver((mutations) => {
            if (reflowing) return;
            if (mutations.some((mutation) => mutation.addedNodes.length)) {
                removeLegacyInlineRowControls();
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
                    !target.closest?.(".page-num-placeholder") &&
                    !target.closest?.(".pagination-continuation-label") &&
                    !target.closest?.(AUTO_PAGE_SELECTOR)
                );
            });
            if (relevant) schedulePagination("mutation", 160);
        });
        mutationObserver.observe(wrapper, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["style", "src"],
        });
    }

    async function init() {
        injectStylesheet();
        document.body.classList.add("pagination-v2-ready");
        annotatePages();
        wrapParagraphNumbering();
        installTableSelectionCleanup();
        removeLegacyInlineRowControls();
        installOfficeRibbon();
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
        wrapExistingPageHooks();
        wrapSerializationHook();
        installObservers();
        await settleMedia();
        await paginateDocument("init");
    }

    injectStylesheet();
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }

    window.paginationV2 = {
        version: VERSION,
        paginate: paginateDocument,
        schedule: schedulePagination,
    };
})();
