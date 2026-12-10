(() => {
    "use strict";

    window.getEditorTemplateTabTitle = mode => {
        switch (String(mode || "").trim().toLowerCase()) {
            case "core-fixed": return "模板2";
            case "fully-flexible": return "模板3";
            default: return "模板1";
        }
    };
    const entryParams = new URLSearchParams(location.search);
    if (!entryParams.get("doc")) document.title = window.getEditorTemplateTabTitle(entryParams.get("template"));

    // Hit testing is in viewport pixels. Saved dimensions and page limits use CSS pixels.
    function viewportScale() {
        return window.PlatformDisplay?.layoutScale() || 1;
    }
    // 20261201 perf: one MediaQueryList instead of creating one per measurement.
    const PRINT_MEDIA = matchMedia("print");
    function paperScale(node) {
        const target = node?.commonAncestorContainer || node;
        const element = target?.nodeType === 1 ? target : target?.parentElement;
        const paper = element?.closest(".a4-page, .a4-page-landscape") || element;
        if (paper?.currentCSSZoom) return paper.currentCSSZoom;
        const wrapper = element?.closest("#document-wrapper");
        if (wrapper?.hasAttribute("data-print-scale-measurement")) return 1;
        const documentScale = wrapper && !PRINT_MEDIA.matches ? window.getEditorDocumentZoom?.() || 1 : 1;
        return viewportScale() * documentScale;
    }
    function paperRect(node) {
        const rect = node.getBoundingClientRect();
        const scale = paperScale(node);
        return {
            left: rect.left / scale, right: rect.right / scale,
            top: rect.top / scale, bottom: rect.bottom / scale,
            width: rect.width / scale, height: rect.height / scale,
        };
    }
    function viewportPixels(value) {
        return value / viewportScale() + "px";
    }
    window.EditorGeometry = Object.freeze({paperScale, paperRect, viewportScale, viewportPixels});

    const VERSION = "20260924-table-integrity-v1";
    const PAGE_SELECTOR = ".a4-page, .a4-page-landscape";
    const TABLE_SELECTOR =
        ".editable-table, .premium-matrix, .sipoc-table";
    const PASTED_TABLE_SELECTOR = "table:is(.clipboard-editable-table, .office-imported-table)";
    const CELL_SELECTOR =
        ".editable-table td, .editable-table th, " +
        ".premium-matrix td, .premium-matrix th, " +
        ".sipoc-table td, .sipoc-table th";
    let tableSequence = 0;
    let dragSelection = null;
    let suppressedSelectionClick = null;

    function templateKey(value) {
        const normalized = String(
            value ||
                document.body.dataset.templateKey ||
                new URLSearchParams(location.search).get("template") ||
                "standard-sipoc"
        )
            .trim()
            .toLowerCase();
        if (normalized === "core-fixed") return "core-fixed";
        if (normalized === "fully-flexible") return "fully-flexible";
        return "standard-sipoc";
    }

    function pageOrientation(page) {
        return page?.classList.contains("a4-page-landscape")
            ? "landscape"
            : "portrait";
    }

    function rememberStoredOrientations(root = document) {
        root.querySelectorAll?.(PAGE_SELECTOR).forEach((page) => {
            if (!page.dataset.storedOrientation) {
                page.dataset.storedOrientation = pageOrientation(page);
            }
        });
    }

    function setPageOrientation(
        page,
        orientation,
        manual = false,
        notify = true
    ) {
        if (!page?.matches?.(PAGE_SELECTOR)) return false;
        const next = orientation === "landscape" ? "landscape" : "portrait";
        const changed = pageOrientation(page) !== next;
        page.classList.toggle("a4-page-landscape", next === "landscape");
        page.classList.toggle("a4-page", next === "portrait");
        page.dataset.pageOrientation = next;
        page.dataset.storedOrientation = next;
        if (manual) page.dataset.manualOrientation = next;
        if (changed && notify) {
            window.recalculatePages?.();
            window.paginationV32?.schedule?.("orientation", 20);
        }
        return true;
    }

    function activePage() {
        const selection = window.getSelection();
        if (selection?.rangeCount) {
            let node = selection.getRangeAt(0).commonAncestorContainer;
            if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
            const page = node?.closest?.(PAGE_SELECTOR);
            if (page) return page;
        }
        return (
            document.activeElement?.closest?.(PAGE_SELECTOR) ||
            document.querySelector(`${PAGE_SELECTOR}:not(#page-cover)`)
        );
    }

    function syncOrientationTools() {
        const group = document.getElementById("v32-orientation-tools");
        if (!group) return;
        const flexible = templateKey() === "fully-flexible";
        group.hidden = !flexible;
        if (!flexible) return;
        const orientation = pageOrientation(activePage());
        group.querySelectorAll("[data-page-orientation]").forEach((button) => {
            button.classList.toggle(
                "active",
                button.dataset.pageOrientation === orientation
            );
        });
    }

    function installOrientationTools() {
        if (document.getElementById("v32-orientation-tools")) return;
        const insertGroup = document.getElementById("insert-toolbar-group");
        if (!insertGroup) return;
        const group = document.createElement("div");
        group.id = "v32-orientation-tools";
        group.className = "top-ribbon-group";
        group.hidden = true;
        group.innerHTML = `
            <span class="top-ribbon-title">纸张</span>
            <button type="button" class="top-ribbon-btn" data-page-orientation="portrait">纵向</button>
            <button type="button" class="top-ribbon-btn" data-page-orientation="landscape">横向</button>
        `;
        group.addEventListener("click", (event) => {
            const button = event.target.closest("[data-page-orientation]");
            if (!button || templateKey() !== "fully-flexible") return;
            setPageOrientation(
                activePage(),
                button.dataset.pageOrientation,
                true
            );
            syncOrientationTools();
        });
        insertGroup.insertAdjacentElement("afterend", group);
        document.addEventListener("selectionchange", syncOrientationTools);
        document.addEventListener("focusin", syncOrientationTools);
    }

    function installOrientationApi() {
        window.setPageOrientation = function (
            page,
            orientation,
            manual = true,
            notify = true
        ) {
            const result = setPageOrientation(
                page,
                orientation,
                manual,
                notify
            );
            syncOrientationTools();
            return result;
        };
    }

    function buildTableGrid(table) {
        const rows = Array.from(table?.rows || []);
        const matrix = [];
        const origins = new Map();
        rows.forEach((row, rowIndex) => {
            if (!matrix[rowIndex]) matrix[rowIndex] = [];
            let columnIndex = 0;
            Array.from(row.cells).forEach((cell) => {
                const storedColumn = Number.parseInt(
                    cell.dataset.wordGridStart ||
                        cell.dataset.editorRowFragmentColumn ||
                        cell.dataset.paginationRowFragmentColumn ||
                        "",
                    10
                );
                if (Number.isFinite(storedColumn) && storedColumn >= 0) {
                    columnIndex = storedColumn;
                }
                while (matrix[rowIndex][columnIndex]) columnIndex += 1;
                const rowSpan = Math.max(1, Number(cell.rowSpan || 1));
                const colSpan = Math.max(1, Number(cell.colSpan || 1));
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
            columnCount: Math.max(0, ...matrix.map((row) => row.length)),
        };
    }

    function normalizePercentages(values, count) {
        const result = Array.from({ length: count }, (_, index) => {
            const value = Number(values[index]);
            return Number.isFinite(value) && value > 0 ? value : 0;
        });
        const known = result.reduce((sum, value) => sum + value, 0);
        if (!known) return result.map(() => 100 / Math.max(1, count));
        return result.map((value) => (value / known) * 100);
    }

    function readExplicitRowPercentages(table, grid) {
        for (let rowIndex = 0; rowIndex < grid.rows.length; rowIndex += 1) {
            const row = grid.rows[rowIndex];
            const values = Array.from({ length: grid.columnCount }, () => 0);
            const covered = Array.from(
                { length: grid.columnCount },
                () => false
            );
            let valid = true;

            Array.from(row.cells).forEach((cell) => {
                const origin = grid.origins.get(cell);
                if (!origin || origin.row !== rowIndex) return;
                const rawWidth =
                    cell.style.getPropertyValue("width") ||
                    cell.getAttribute("width") ||
                    "";
                const width = Number.parseFloat(rawWidth);
                if (!(width > 0)) {
                    valid = false;
                    return;
                }
                const perColumn = width / origin.colSpan;
                for (
                    let index = origin.column;
                    index < origin.column + origin.colSpan;
                    index += 1
                ) {
                    values[index] = perColumn;
                    covered[index] = true;
                }
            });

            if (valid && covered.every(Boolean)) {
                return normalizePercentages(values, grid.columnCount);
            }
        }
        return [];
    }

    function readColumnPercentages(table) {
        const grid = buildTableGrid(table);
        const count = grid.columnCount;
        if (!count) return [];

        try {
            const stored = JSON.parse(table.dataset.columnWidthsV32 || "[]");
            if (
                Array.isArray(stored) &&
                stored.length === count &&
                stored.every((value) => Number(value) > 0)
            ) {
                return normalizePercentages(stored, count);
            }
        } catch (_) {}

        const columns = Array.from(
            table.querySelectorAll(":scope > colgroup > col")
        );
        if (columns.length === count) {
            const parsed = columns.map((column) =>
                Number.parseFloat(column.style.width || column.width || "0")
            );
            if (parsed.every((value) => value > 0)) {
                return normalizePercentages(parsed, count);
            }
        }

        const explicit = readExplicitRowPercentages(table, grid);
        if (explicit.length === count) return explicit;

        const estimates = Array.from({ length: count }, () => []);
        grid.origins.forEach((origin, cell) => {
            const width = cell.getBoundingClientRect().width;
            if (!(width > 0)) return;
            const perColumn = width / origin.colSpan;
            for (
                let index = origin.column;
                index < origin.column + origin.colSpan;
                index += 1
            ) {
                estimates[index].push(perColumn);
            }
        });
        const pixels = estimates.map((samples) => {
            if (!samples.length) return 0;
            return (
                samples.reduce((sum, value) => sum + value, 0) /
                samples.length
            );
        });
        return normalizePercentages(pixels, count);
    }

    function applyColumnPercentages(table, rawPercentages) {
        const grid = buildTableGrid(table);
        if (!grid.columnCount) return [];
        const percentages = normalizePercentages(
            rawPercentages,
            grid.columnCount
        );
        let colgroup = table.querySelector(":scope > colgroup");
        if (!colgroup) {
            colgroup = document.createElement("colgroup");
            table.insertBefore(colgroup, table.firstChild);
        }
        while (colgroup.children.length < grid.columnCount) {
            colgroup.appendChild(document.createElement("col"));
        }
        while (colgroup.children.length > grid.columnCount) {
            colgroup.lastElementChild.remove();
        }
        Array.from(colgroup.children).forEach((column, index) => {
            column.style.width = `${percentages[index]}%`;
        });
        table.querySelectorAll("th, td").forEach((cell) => {
            cell.style.removeProperty("width");
            cell.removeAttribute("width");
        });
        table.style.width = "100%";
        table.style.tableLayout = "fixed";
        table.dataset.columnWidthsV32 = JSON.stringify(
            percentages.map((value) => Number(value.toFixed(5)))
        );
        return percentages;
    }

    function stabilizeTable(table) {
        return applyColumnPercentages(table, readColumnPercentages(table));
    }

    function createSplitCell(source) {
        const cell = document.createElement(
            source.tagName.toLowerCase() === "th" ? "th" : "td"
        );
        cell.className = String(source.className || "")
            .split(/\s+/)
            .filter(
                (name) =>
                    name &&
                    !name.startsWith("cell-selection-") &&
                    name !== "cell-selected" &&
                    name !== "resize-hover"
            )
            .join(" ");
        cell.setAttribute("contenteditable", "true");
        cell.innerHTML = "<br>";
        Array.from(source.style).forEach((property) => {
            if (property !== "width") {
                cell.style.setProperty(
                    property,
                    source.style.getPropertyValue(property),
                    source.style.getPropertyPriority(property)
                );
            }
        });
        return cell;
    }

    function insertCellAtLogicalColumn(table, rowIndex, columnIndex, cell) {
        const grid = buildTableGrid(table);
        const row = grid.rows[rowIndex];
        if (!row) return false;
        const ownOrigins = Array.from(row.cells)
            .map((candidate) => ({
                cell: candidate,
                origin: grid.origins.get(candidate),
            }))
            .filter((entry) => entry.origin)
            .sort((left, right) => left.origin.column - right.origin.column);
        const next = ownOrigins.find(
            (entry) => entry.origin.column >= columnIndex
        );
        if (next) row.insertBefore(cell, next.cell);
        else row.appendChild(cell);
        return true;
    }

    function selectedBounds(table) {
        const grid = buildTableGrid(table);
        const selected = Array.from(
            table.querySelectorAll("td.cell-selected, th.cell-selected")
        );
        if (selected.length < 2) return null;
        let minRow = Infinity;
        let minColumn = Infinity;
        let maxRow = -1;
        let maxColumn = -1;
        selected.forEach((cell) => {
            const origin = grid.origins.get(cell);
            if (!origin) return;
            minRow = Math.min(minRow, origin.row);
            minColumn = Math.min(minColumn, origin.column);
            maxRow = Math.max(maxRow, origin.row + origin.rowSpan - 1);
            maxColumn = Math.max(
                maxColumn,
                origin.column + origin.colSpan - 1
            );
        });
        if (!Number.isFinite(minRow)) return null;
        const cells = new Set();
        for (let row = minRow; row <= maxRow; row += 1) {
            for (let column = minColumn; column <= maxColumn; column += 1) {
                const cell = grid.matrix[row]?.[column];
                if (cell) cells.add(cell);
            }
        }
        if (cells.size !== selected.length) return null;
        return {
            grid,
            selected,
            cells,
            minRow,
            minColumn,
            maxRow,
            maxColumn,
        };
    }

    function installStableTableCommands() {
        window.stabilizeEditorTable = stabilizeTable;
        window.bakeTableWidths = function () {
            document.querySelectorAll(TABLE_SELECTOR).forEach(stabilizeTable);
        };

        window.rtMergeSelectedCells = function (uid) {
            const table = document.querySelector(
                `.editable-table[data-uid="${CSS.escape(String(uid || ""))}"]`
            );
            if (!table) return;
            const selectedCell = table.querySelector('.cell-selected');
            if (selectedCell && window.paginationV32?.commandForCell?.('merge', selectedCell)) return;
            const bounds = selectedBounds(table);
            if (!bounds) {
                window.showToast?.("请选择一个连续矩形区域");
                return;
            }
            window.pushUndo?.();
            const widths = readColumnPercentages(table);
            const target =
                bounds.grid.matrix[bounds.minRow]?.[bounds.minColumn];
            if (!target) return;
            const content = [];
            bounds.cells.forEach((cell) => {
                const html = cell.innerHTML.trim();
                if (html && html !== "<br>") content.push(html);
            });
            bounds.cells.forEach((cell) => {
                if (cell !== target) cell.remove();
            });
            target.innerHTML = content.join("<br>") || "<br>";
            target.rowSpan = bounds.maxRow - bounds.minRow + 1;
            target.colSpan = bounds.maxColumn - bounds.minColumn + 1;
            target.classList.remove("cell-selected");
            applyColumnPercentages(table, widths);
            window.showToast?.("单元格已合并");
        };

        window.rtUnmergeCell = function (uid) {
            const table = document.querySelector(
                `.editable-table[data-uid="${CSS.escape(String(uid || ""))}"]`
            );
            if (!table) return;
            const target = table.querySelector(
                "td.cell-selected, th.cell-selected"
            );
            if (target && window.paginationV32?.commandForCell?.('split', target)) return;
            if (!target) {
                window.showToast?.("请先选择已合并的单元格");
                return;
            }
            const rowSpan = Math.max(1, Number(target.rowSpan || 1));
            const colSpan = Math.max(1, Number(target.colSpan || 1));
            if (rowSpan === 1 && colSpan === 1) {
                window.showToast?.("该单元格未合并");
                return;
            }
            const before = buildTableGrid(table);
            const origin = before.origins.get(target);
            if (!origin) return;
            window.pushUndo?.();
            const widths = readColumnPercentages(table);
            target.removeAttribute("rowspan");
            target.removeAttribute("colspan");
            let cursor = target;
            for (let offset = 1; offset < colSpan; offset += 1) {
                const cell = createSplitCell(target);
                cursor.insertAdjacentElement("afterend", cell);
                cursor = cell;
            }
            for (let rowOffset = 1; rowOffset < rowSpan; rowOffset += 1) {
                for (
                    let columnOffset = 0;
                    columnOffset < colSpan;
                    columnOffset += 1
                ) {
                    insertCellAtLogicalColumn(
                        table,
                        origin.row + rowOffset,
                        origin.column + columnOffset,
                        createSplitCell(target)
                    );
                }
            }
            target.classList.remove("cell-selected");
            applyColumnPercentages(table, widths);
            window.showToast?.("单元格已拆分");
        };
    }

    function matrixColumnCount(table) {
        return buildTableGrid(table).columnCount;
    }

    function cleanCellClass(cell, relative = false) {
        const classes = String(cell?.className || "")
            .split(/\s+/)
            .filter(
                (name) =>
                    name &&
                    name !== "cell-selected" &&
                    name !== "resize-hover" &&
                    name !== "relative"
            );
        if (relative) classes.push("relative");
        return classes.join(" ");
    }

    function installResponsibilityRows() {
        const original = window.getMatrixRowHtmlForTable;
        window.getMatrixRowHtmlForTable = function (table, type) {
            if (type !== "responsibility") {
                return original.call(this, table, type);
            }
            const columnCount = matrixColumnCount(table);
            if (!columnCount) return window.getMatrixRowHtml(type);
            const referenceCells = Array.from(
                table.querySelector(":scope > tbody > tr:last-child")?.cells ||
                    table.querySelector("thead tr")?.cells ||
                    []
            );
            const controls = window._rowBtnHtml(type);
            return Array.from({ length: columnCount }, (_, index) => {
                const isLast = index === columnCount - 1;
                const reference =
                    referenceCells[index] ||
                    referenceCells[referenceCells.length - 1];
                const className = cleanCellClass(reference, isLast);
                const classAttribute = className
                    ? ` class="${className}"`
                    : "";
                const content =
                    index === 1
                        ? '<ul class="list-disc pl-4 m-0"><li><br></li></ul>'
                        : "<br>";
                return `<td${classAttribute} contenteditable="true">${content}${
                    isLast ? controls : ""
                }</td>`;
            }).join("");
        };
    }

    function normalizeResponsibilityHeaders(root = document) {
        root.querySelectorAll?.(".matrix-wrapper").forEach((wrapper) => {
            const header = wrapper.querySelector("thead");
            // Any 职责 table, also when the first header cell was renamed (e.g. 角色名称):
            // its saved type, or the same header words the editor uses to recognise it.
            const isResponsibility =
                wrapper.dataset?.matrixType === "responsibility" ||
                wrapper.querySelector("table")?.dataset?.matrixType === "responsibility" ||
                /责任主体|岗位职责|核心职责|职责描述|职责与权限/.test(header?.textContent || "");
            if (!header || !isResponsibility) return;
            // Unwrap list markup, never delete its text/formatting/comment anchors.
            Array.from(header.querySelectorAll("ul, ol, li")).reverse().forEach((node) => {
                if (node.tagName === "LI" && node.nextElementSibling?.tagName === "LI") node.append(document.createElement("br"));
                node.replaceWith(...node.childNodes);
            });
            const cells = header.rows?.[0]?.cells;
            if (cells?.length === 2 && cells[0].textContent.trim() === "责任主体" && !cells[1].textContent.trim()) {
                cells[1].append(document.createTextNode("核心职责与权限描述"));
            }
            header.querySelectorAll("th, td").forEach((cell) => {
                Array.from(cell.childNodes).forEach((node) => {
                    if (node.nodeType === Node.TEXT_NODE) {
                        node.textContent = node.textContent.replace(
                            /^[\s·•]+\s*/,
                            ""
                        );
                    }
                });
            });
        });
    }

    function normalizeLegacySectionKeys(root = document) {
        const used = new Set(
            Array.from(
                root.querySelectorAll?.(
                    "h2.section-title[data-module-key]"
                ) || []
            )
                .map((title) => title.getAttribute("data-module-key"))
                .filter(Boolean)
        );
        const rules = [
            ["purpose-title", /^(?:1[.、]?)?目的$/i],
            ["scope-title", /^(?:2[.、]?)?适用范围$/i],
            ["definition-title", /^(?:3[.、]?)?(?:核心)?定义$/i],
            ["responsibility-title", /^(?:4[.、]?)?职责(?:分配)?$/i],
            ["flowchart-title", /^(?:5[.、]?)?流程图$/i],
            [
                "sipoc-title",
                /^(?:\d+[.、]?)?(?:管理规定与工作内容|工作内容(?:[（(]SIPOC[）)])?)$/i,
            ],
            ["support-title", /^(?:\d+[.、]?)?相关支持性文件$/i],
            ["record-title", /^(?:\d+[.、]?)?记录存档$/i],
            ["attachment-title", /^(?:\d+[.、]?)?附件$/i],
        ];
        root.querySelectorAll?.("h2.section-title").forEach((title) => {
            if (title.hasAttribute("data-module-key")) return;
            const label =
                title.querySelector(".flex-grow")?.textContent ||
                title.textContent ||
                "";
            const normalized = label
                .replace(/\s+/g, "")
                .replace(/[：:]+$/, "")
                .trim();
            const match = rules.find(
                ([key, pattern]) => !used.has(key) && pattern.test(normalized)
            );
            if (!match) return;
            title.setAttribute("data-module-key", match[0]);
            used.add(match[0]);
        });
    }

    function nextTableUid(prefix = "office-table") {
        tableSequence += 1;
        return `${prefix}-${Date.now()}-${tableSequence}`;
    }

    function isImportedOfficeTable(table) {
        return (
            table.matches(
                "table.MsoTableGrid, table[class*='Mso'], table[data-office-imported='true']"
            ) &&
            !table.matches(
                ".print-table, .premium-matrix, .sipoc-table, .editable-table"
            )
        );
    }

    function fragmentHasVisibleContent(fragment) {
        const text = String(fragment?.textContent || "")
            .replace(/\u00a0/g, " ")
            .trim();
        if (text) return true;
        return Boolean(
            fragment?.querySelector?.(
                "img, svg, canvas, video, audio, object, iframe, input, textarea, select, hr, ul, ol"
            )
        );
    }

    function stripFragmentIds(root) {
        if (root?.nodeType === Node.ELEMENT_NODE) root.removeAttribute("id");
        root?.querySelectorAll?.("[id]").forEach((node) =>
            node.removeAttribute("id")
        );
    }

    function clearPaginationIdentity(root) {
        [root, ...Array.from(root?.querySelectorAll?.("*") || [])].forEach(
            (node) => {
                Array.from(node?.attributes || []).forEach((attribute) => {
                    if (attribute.name.startsWith("data-pagination-")) {
                        node.removeAttribute(attribute.name);
                    }
                });
            }
        );
    }

    function markNestedPaginationContainer(node) {
        if (
            !node ||
            node.matches?.(
                ".sipoc-body, .sipoc-container-class, .rich-content-area"
            )
        ) {
            return;
        }
        const page = node.closest?.(PAGE_SELECTOR);
        const contentCell = page?.querySelector(
            ":scope > table.print-table > tbody > tr > td"
        );
        if (contentCell && node !== contentCell) {
            node.dataset.paginationFlowContainer = "true";
        }
    }

    function importedWrappersInsideEditable(editable) {
        return Array.from(
            editable?.querySelectorAll?.(".editable-table-wrapper") || []
        ).filter((wrapper) => {
            const table = wrapper.querySelector(
                ":scope > table[data-office-imported='true'], table[data-office-imported='true']"
            );
            if (!table) return false;
            if (wrapper.parentElement?.closest(".editable-table-wrapper")) {
                return false;
            }
            return wrapper.closest(".rich-text-content") === editable;
        });
    }

    function splitEditableAtWrappers(editable, wrappers) {
        const units = [];
        let previousWrapper = null;
        wrappers.forEach((wrapper) => {
            const range = document.createRange();
            if (previousWrapper) range.setStartAfter(previousWrapper);
            else range.setStart(editable, 0);
            range.setEndBefore(wrapper);
            const textFragment = range.cloneContents();
            stripFragmentIds(textFragment);
            units.push({
                textFragment,
                areaNodes: [wrapper],
            });
            previousWrapper = wrapper;
        });

        const tailRange = document.createRange();
        if (previousWrapper) tailRange.setStartAfter(previousWrapper);
        else tailRange.setStart(editable, 0);
        tailRange.setEnd(editable, editable.childNodes.length);
        const tailFragment = tailRange.cloneContents();
        stripFragmentIds(tailFragment);
        units.push({
            textFragment: tailFragment,
            areaNodes: [],
        });
        return units;
    }

    function buildCanonicalRichBlock(source, shell, unit, isFirst) {
        const block = isFirst ? source : shell.cloneNode(true);
        const editable = block.querySelector(".rich-text-content");
        const area = block.querySelector(".rich-content-area");
        if (!editable || !area) return null;

        if (!isFirst) stripFragmentIds(block);
        clearPaginationIdentity(block);
        if (!isFirst) {
            block.removeAttribute("data-level");
            block.dataset.officeInlineContinuation = "true";
        }
        editable.replaceChildren();
        area.replaceChildren();

        if (fragmentHasVisibleContent(unit.textFragment)) {
            editable.appendChild(unit.textFragment);
        } else {
            editable.innerHTML = "<br>";
        }
        unit.areaNodes.forEach((node) => area.appendChild(node));
        block.dataset.officeCanonicalizedV32 = "true";
        return block;
    }

    function createImportedContinuationRichBlock(source, textFragment) {
        const template = document.getElementById("rich-template-src");
        if (!template || !fragmentHasVisibleContent(textFragment)) return null;
        const block = document.createElement("div");
        block.className =
            "rich-block group/rb flex gap-2 items-start imported-office-continuation";
        block.dataset.officeInlineContinuation = "true";
        block.dataset.officeCanonicalizedV32 = "true";
        block.innerHTML = template.innerHTML;
        stripFragmentIds(block);
        clearPaginationIdentity(block);
        const editable = block.querySelector(".rich-text-content");
        const area = block.querySelector(".rich-content-area");
        if (!editable || !area) return null;
        editable.replaceChildren(textFragment);
        area.replaceChildren();
        return block;
    }

    function canonicalizeImportedOfficeTablesInParaBlock(block) {
        const editable = block.querySelector(".rich-text-content");
        const wrappers = importedWrappersInsideEditable(editable);
        if (
            !editable ||
            !wrappers.length ||
            !block.parentNode ||
            block.dataset.officeCanonicalizedV32
        ) {
            return 0;
        }

        const units = splitEditableAtWrappers(editable, wrappers);
        const firstUnit = units.shift();
        clearPaginationIdentity(block);
        editable.replaceChildren();
        if (fragmentHasVisibleContent(firstUnit?.textFragment)) {
            editable.appendChild(firstUnit.textFragment);
        } else {
            editable.innerHTML = "<br>";
        }
        block.dataset.officeCanonicalizedV32 = "true";

        const promoted = [];
        promoted.push(...(firstUnit?.areaNodes || []));
        units.forEach((unit) => {
            const continuation = createImportedContinuationRichBlock(
                block,
                unit.textFragment
            );
            if (continuation) promoted.push(continuation);
            promoted.push(...unit.areaNodes);
        });

        const parent = block.parentNode;
        const insertionPoint = block.nextSibling;
        markNestedPaginationContainer(parent);
        promoted.forEach((node) => parent.insertBefore(node, insertionPoint));
        return wrappers.length;
    }

    function canonicalizeImportedOfficeTableBlocks(root = document) {
        let canonicalizedTables = 0;
        const richBlocks = Array.from(
            root.querySelectorAll?.(".rich-block") || []
        ).filter(
            (block) =>
                !block.dataset.officeCanonicalizedV32 &&
                importedWrappersInsideEditable(
                    block.querySelector(".rich-text-content")
                ).length
        );

        richBlocks.forEach((block) => {
            const editable = block.querySelector(".rich-text-content");
            const area = block.querySelector(".rich-content-area");
            const wrappers = importedWrappersInsideEditable(editable);
            if (!editable || !area || !wrappers.length || !block.parentNode) {
                return;
            }

            const originalAreaNodes = Array.from(area.children);
            const units = splitEditableAtWrappers(editable, wrappers);
            const tailUnit = units[units.length - 1];
            if (
                tailUnit &&
                !fragmentHasVisibleContent(tailUnit.textFragment) &&
                units.length > 1
            ) {
                units.pop();
                units[units.length - 1].areaNodes.push(...originalAreaNodes);
            } else if (tailUnit) {
                tailUnit.areaNodes.push(...originalAreaNodes);
            }

            const meaningfulUnits = units.filter(
                (unit) =>
                    fragmentHasVisibleContent(unit.textFragment) ||
                    unit.areaNodes.length
            );
            if (!meaningfulUnits.length) return;

            const shell = block.cloneNode(true);
            const insertionPoint = block.nextSibling;
            const parent = block.parentNode;
            markNestedPaginationContainer(parent);
            meaningfulUnits.forEach((unit, index) => {
                const canonicalBlock = buildCanonicalRichBlock(
                    block,
                    shell,
                    unit,
                    index === 0
                );
                if (!canonicalBlock) return;
                if (index > 0) {
                    parent.insertBefore(canonicalBlock, insertionPoint);
                }
            });
            canonicalizedTables += wrappers.length;
        });

        Array.from(root.querySelectorAll?.(".para-block") || [])
            .filter(
                (block) =>
                    !block.dataset.officeCanonicalizedV32 &&
                    importedWrappersInsideEditable(
                        block.querySelector(".rich-text-content")
                    ).length
            )
            .forEach((block) => {
                canonicalizedTables +=
                    canonicalizeImportedOfficeTablesInParaBlock(block);
            });
        return canonicalizedTables;
    }

    function preserveImportedTableInheritedTypography(table) {
        if (!table || table.dataset.inheritedTypographyPreservedV32 === "true") {
            return;
        }

        const properties = [
            "font-family",
            "font-size",
            "font-weight",
            "font-style",
            "line-height",
            "letter-spacing",
            "color",
        ];
        const inherited = new Map();
        let ancestor = table.parentElement;
        while (
            ancestor &&
            !ancestor.matches?.(".rich-text-content, .para-block, .a4-page, .a4-page-landscape")
        ) {
            properties.forEach((property) => {
                if (inherited.has(property)) return;
                const value = ancestor.style?.getPropertyValue(property)?.trim();
                if (value) inherited.set(property, value);
            });
            if (!inherited.has("font-family") && ancestor.matches?.("font[face]")) {
                const face = ancestor.getAttribute("face")?.trim();
                if (face) inherited.set("font-family", face);
            }
            ancestor = ancestor.parentElement;
        }

        inherited.forEach((value, property) => {
            if (!table.style.getPropertyValue(property).trim()) {
                table.style.setProperty(property, value);
            }
        });
        table.dataset.inheritedTypographyPreservedV32 = "true";
    }

    function upgradeImportedOfficeTables(root = document) {
        const candidates = Array.from(
            root.querySelectorAll?.(
                "table.MsoTableGrid, table[class*='Mso'], table[data-office-imported='true']"
            ) || []
        );
        candidates.filter(isImportedOfficeTable).forEach((table) => {
            preserveImportedTableInheritedTypography(table);
            const uid = table.dataset.uid || nextTableUid();
            table.dataset.uid = uid;
            table.dataset.officeImported = "true";
            table.classList.add("editable-table", "office-imported-table");
            table.querySelectorAll("th, td").forEach((cell) => {
                cell.setAttribute("contenteditable", "true");
            });
            let wrapper = table.closest(".editable-table-wrapper");
            if (!wrapper) {
                wrapper = document.createElement("div");
                wrapper.className =
                    "editable-table-wrapper relative group/table";
                table.parentNode.insertBefore(wrapper, table);
                wrapper.appendChild(table);
            }
            wrapper.setAttribute("contenteditable", "false");
            wrapper.dataset.uid = uid;
            stabilizeTable(table);
        });
        return candidates.length;
    }

    function installImportedTableUpgrade() {
        const originalUpgrade = window.upgradeLiveDOM;
        if (typeof originalUpgrade === "function") {
            window.upgradeLiveDOM = function (...args) {
                upgradeImportedOfficeTables(
                    document.getElementById("document-wrapper") || document
                );
                const result = originalUpgrade.apply(this, args);
                upgradeImportedOfficeTables(
                    document.getElementById("document-wrapper") || document
                );
                canonicalizeImportedOfficeTableBlocks(
                    document.getElementById("document-wrapper") || document
                );
                normalizeResponsibilityHeaders(
                    document.getElementById("document-wrapper") || document
                );
                normalizeLegacySectionKeys(
                    document.getElementById("document-wrapper") || document
                );
                return result;
            };
        }
        document.addEventListener("paste", event => {
            const host = event.target.closest?.("[contenteditable=true]");
            const build = window.paginationV32?.buildEditableClipboardTable;
            if (!host?.closest("#document-wrapper") || !build || window.editorCanModifyDocument?.() === false) return;
            if (!/<table[\s>]/i.test(event.clipboardData?.getData("text/html") || "")) return;
            // A mixed native paste into a cell bypasses the block-level paste handler.
            // Limit conversion to new tables in this editing host and this browser edit.
            const before = new Set(host.querySelectorAll("table, .editable-table-wrapper"));
            const normalize = input => {
                if (input.inputType !== "insertFromPaste" || !host.isConnected) return;
                const inserted = Array.from(host.querySelectorAll("table")).filter(table => !before.has(table));
                // Normalize child tables before moving them with their parent cell.
                for (const table of inserted.reverse()) {
                    const wrapper = build(table);
                    if (!wrapper) continue;
                    const nextTable = wrapper.firstElementChild;
                    // The native paste may include an image, a linked label or a nested table.
                    // Retain such content when the standard text-cell converter would flatten it.
                    Array.from(table.rows).forEach((row, r) => Array.from(row.cells).forEach((cell, c) => {
                        if (!cell.querySelector("img, a[href], table, video, audio, svg, math")) return;
                        for (const node of cell.querySelectorAll("span, p, div, b, strong, i, em, u, s, ul, ol, li, font, a")) {
                            if (node.closest("table") !== table || node.matches(".editable-table-wrapper")) continue;
                            for (const name of ["style", "class", "face", "size", "color", "align", "bgcolor"]) node.removeAttribute(name);
                        }
                        nextTable.rows[r].cells[c].replaceChildren(...cell.childNodes);
                    }));
                    const oldWrapper = table.parentElement;
                    table.replaceWith(wrapper);
                    if (oldWrapper !== host && !before.has(oldWrapper) && oldWrapper.matches(".editable-table-wrapper")) {
                        oldWrapper.replaceWith(...oldWrapper.childNodes);
                    }
                }
            };
            host.addEventListener("input", normalize, {capture: true, once: true});
            window.setTimeout(() => host.removeEventListener("input", normalize, true), 0);
        });
    }

    function tableCellFromPoint(x, y) {
        return document
            .elementFromPoint(x, y)
            ?.closest?.(CELL_SELECTOR);
    }

    function selectRectangle(anchor, current) {
        const table = anchor?.closest("table");
        if (!table || current?.closest("table") !== table) return 0;
        const grid = buildTableGrid(table);
        const first = grid.origins.get(anchor);
        const last = grid.origins.get(current);
        if (!first || !last) return 0;
        const minRow = Math.min(first.row, last.row);
        const maxRow = Math.max(
            first.row + first.rowSpan - 1,
            last.row + last.rowSpan - 1
        );
        const minColumn = Math.min(first.column, last.column);
        const maxColumn = Math.max(
            first.column + first.colSpan - 1,
            last.column + last.colSpan - 1
        );
        document
            .querySelectorAll(".cell-selected")
            .forEach((cell) => cell.classList.remove("cell-selected"));
        const selected = new Set();
        for (let row = minRow; row <= maxRow; row += 1) {
            for (let column = minColumn; column <= maxColumn; column += 1) {
                const cell = grid.matrix[row]?.[column];
                if (cell) selected.add(cell);
            }
        }
        selected.forEach((cell) => cell.classList.add("cell-selected"));
        return selected.size;
    }

    function placeToolbarForCells(cells) {
        const toolbar = document.getElementById("rt-toolbar");
        if (!toolbar || !cells.length) return;
        const page = cells[0].closest(PAGE_SELECTOR);
        const pageRect = page?.getBoundingClientRect();
        const rects = cells.map((cell) => cell.getBoundingClientRect());
        const top = Math.min(...rects.map((rect) => rect.top));
        const right = Math.max(...rects.map((rect) => rect.right));
        if (pageRect && window.innerWidth - pageRect.right >= 260) {
            toolbar.style.left = `${(pageRect.right + 150) / viewportScale()}px`;
            toolbar.style.top = `${Math.max(54, top) / viewportScale()}px`;
            toolbar.style.transform = "translate(-50%, 0)";
        } else {
            toolbar.style.left = `${Math.min(
                window.innerWidth - 20,
                right
            ) / viewportScale()}px`;
            toolbar.style.top = `${Math.max(54, top - 8) / viewportScale()}px`;
            toolbar.style.transform = "translate(-100%, -100%)";
        }
        toolbar.classList.remove("opacity-0", "pointer-events-none");
    }

    function caretBoundaryFromPoint(x, y) {
        if (typeof document.caretPositionFromPoint === "function") {
            const position = document.caretPositionFromPoint(x, y);
            if (position?.offsetNode) {
                return { node: position.offsetNode, offset: position.offset };
            }
        }
        if (typeof document.caretRangeFromPoint === "function") {
            const range = document.caretRangeFromPoint(x, y);
            if (range) return { node: range.startContainer, offset: range.startOffset };
        }
        return null;
    }

    function boundaryCell(boundary) {
        const node = boundary?.node;
        const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        return element?.closest?.(CELL_SELECTOR) || null;
    }

    function selectTextBetweenPoints(cell, anchorBoundary, x, y) {
        const focusBoundary = caretBoundaryFromPoint(x, y);
        if (
            !anchorBoundary ||
            !focusBoundary ||
            boundaryCell(anchorBoundary) !== cell ||
            boundaryCell(focusBoundary) !== cell
        ) {
            return null;
        }
        const anchor = document.createRange();
        const focus = document.createRange();
        anchor.setStart(anchorBoundary.node, anchorBoundary.offset);
        anchor.collapse(true);
        focus.setStart(focusBoundary.node, focusBoundary.offset);
        focus.collapse(true);
        const forward = anchor.compareBoundaryPoints(Range.START_TO_START, focus) <= 0;
        const range = document.createRange();
        const start = forward ? anchorBoundary : focusBoundary;
        const end = forward ? focusBoundary : anchorBoundary;
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return range.cloneRange();
    }

    function installMouseTableSelection() {
        document.addEventListener(
            "mousedown",
            (event) => {
                if (event.button !== 0) return;
                const cell = event.target.closest?.(CELL_SELECTOR);
                if (!cell) return;
                const rect = cell.getBoundingClientRect();
                if (rect.right - event.clientX <= 9) return;
                dragSelection = {
                    anchor: cell,
                    current: cell,
                    startX: event.clientX,
                    startY: event.clientY,
                    textAnchor: caretBoundaryFromPoint(event.clientX, event.clientY),
                    textRange: null,
                    active: false,
                };
            },
            true
        );
        document.addEventListener(
            "mousemove",
            (event) => {
                if (!dragSelection) return;
                if (
                    !dragSelection.active &&
                    Math.hypot(
                        event.clientX - dragSelection.startX,
                        event.clientY - dragSelection.startY
                    ) < 6
                ) {
                    return;
                }
                const current = tableCellFromPoint(
                    event.clientX,
                    event.clientY
                );
                if (
                    !current ||
                    current.closest("table") !==
                        dragSelection.anchor.closest("table")
                ) {
                    return;
                }
                // Dragging text inside one cell must remain a native text
                // selection. Rectangle selection begins only after crossing a
                // cell boundary.
                if (!dragSelection.active && current === dragSelection.anchor) {
                    const selectedRange = selectTextBetweenPoints(
                        dragSelection.anchor,
                        dragSelection.textAnchor,
                        event.clientX,
                        event.clientY
                    );
                    if (selectedRange) {
                        dragSelection.textRange = selectedRange;
                        event.preventDefault();
                    }
                    return;
                }
                if (!dragSelection.active) window.getSelection()?.removeAllRanges();
                dragSelection.active = true;
                dragSelection.current = current;
                selectRectangle(dragSelection.anchor, current);
                document.body.classList.add("v32-table-selecting");
                event.preventDefault();
            },
            true
        );
        document.addEventListener(
            "mouseup",
            (event) => {
                if (!dragSelection) return;
                const wasActive = dragSelection.active;
                const textRange = dragSelection.textRange;
                dragSelection = null;
                document.body.classList.remove("v32-table-selecting");
                if (!wasActive) {
                    if (textRange && !textRange.collapsed) {
                        const selection = window.getSelection();
                        selection?.removeAllRanges();
                        selection?.addRange(textRange);
                        event.preventDefault();
                    }
                    return;
                }
                suppressedSelectionClick = {
                    until: Date.now() + 400,
                    x: event.clientX,
                    y: event.clientY,
                };
                const cells = Array.from(
                    document.querySelectorAll(".cell-selected")
                );
                placeToolbarForCells(cells);
                window.getSelection()?.removeAllRanges();
                event.preventDefault();
                event.stopImmediatePropagation();
            },
            true
        );
        document.addEventListener(
            "click",
            (event) => {
                if (!suppressedSelectionClick) return;
                const suppressed = suppressedSelectionClick;
                suppressedSelectionClick = null;
                if (
                    Date.now() > suppressed.until ||
                    Math.abs(event.clientX - suppressed.x) > 4 ||
                    Math.abs(event.clientY - suppressed.y) > 4
                ) {
                    return;
                }
                event.preventDefault();
                event.stopImmediatePropagation();
            },
            true
        );
    }

    function installColumnResizeGuard() {
        window.__editorCompatColumnResizeController = "compat-v34";
        let resizeState = null;
        let suppressResizeClickUntil = 0;

        const clearResizeSelection = () => {
            window.clearTableSelection?.();
            document
                .querySelectorAll(
                    `${CELL_SELECTOR}.cell-selected, ${CELL_SELECTOR}.cell-selection-active, ${CELL_SELECTOR}.is-cell-editing`
                )
                .forEach((cell) => {
                    cell.classList.remove(
                        "cell-selected",
                        "cell-selection-active",
                        "cell-selection-top",
                        "cell-selection-right",
                        "cell-selection-bottom",
                        "cell-selection-left",
                        "is-cell-editing"
                    );
                    if (document.activeElement === cell) cell.blur();
                });
            window.getSelection()?.removeAllRanges();
        };

        const resizeCellAtEvent = (event) => {
            const direct = event.target.closest?.(CELL_SELECTOR);
            if (direct?.classList.contains("resize-hover")) return direct;
            return (
                Array.from(document.querySelectorAll(".resize-hover")).find(
                    (cell) => {
                        const rect = cell.getBoundingClientRect();
                        return (
                            Math.abs(rect.right - event.clientX) <= 10 &&
                            event.clientY >= rect.top &&
                            event.clientY <= rect.bottom
                        );
                    }
                ) || null
            );
        };

        function clipboardEdge(event) {
            const cell = event.target.closest?.("td, th");
            const table = cell?.closest("table");
            if (!table?.matches("#document-wrapper " + PASTED_TABLE_SELECTOR) ||
                window.editorCanModifyDocument?.() === false) return null;
            const rect = cell.getBoundingClientRect();
            const outer = table.getBoundingClientRect();
            if (Math.abs(event.clientX - rect.right) <= 6 && rect.right < outer.right - 2)
                return {cell, table, edge: "right"};
            if (Math.abs(event.clientX - rect.left) <= 6 && rect.left > outer.left + 2)
                return {cell, table, edge: "left"};
            const top = Math.abs(event.clientY - rect.top) <= 4;
            if (!top && Math.abs(event.clientY - rect.bottom) > 4) return null;
            const rowIndex = cell.parentElement.rowIndex + (top ? -1 : cell.rowSpan - 1);
            const row = table.rows[rowIndex];
            // A continuation of a single cell has an automatic page break,
            // rather than an authored row boundary.
            if (!row || row.dataset.editorRowFragmentKey || row.dataset.paginationRowFragmentKey) return null;
            return {cell, table, row, edge: "row"};
        }

        const finish = (event) => {
            if (!resizeState) return;
            const { table, percentages, row } = resizeState;
            resizeState = null;
            if (event) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
            if (!row) {
                const applied = applyColumnPercentages(table, percentages);
                window.paginationV32?.syncTableColumnWidths?.(table, applied);
            }
            document.body.classList.remove("v32-column-resizing");
            delete document.body.dataset.clipboardResizeCursor;
            document.body.style.removeProperty("cursor");
            document
                .querySelectorAll(".resize-hover")
                .forEach((cell) => {
                    cell.classList.remove("resize-hover");
                    cell.style.removeProperty("cursor");
                });
            clearResizeSelection();
            suppressResizeClickUntil = Date.now() + 400;
            window.setTimeout(clearResizeSelection, 0);
            window.setTimeout(clearResizeSelection, 40);
            window.paginationV32?.schedule?.(row ? "table-row-resize" : "table-column-resize", 60);
        };

        function startColumn(event, cell, edge = "right") {
            const table = cell.closest("table");
            const grid = buildTableGrid(table);
            const origin = grid.origins.get(cell);
            if (!table || !origin) return;
            const boundary = origin.column + (edge === "left" ? 0 : origin.colSpan) - 1;
            if (boundary < 0 || boundary >= grid.columnCount - 1) return;
            const percentages = readColumnPercentages(table);
            const tableWidth = table.getBoundingClientRect().width;
            if (!(tableWidth > 0) || percentages.length < 2) return;

            window.pushUndo?.();
            document.body.classList.add("v32-column-resizing");
            document.body.style.cursor = "col-resize";
            resizeState = {
                table,
                boundary,
                startX: event.clientX,
                tableWidth,
                startPercentages: percentages.slice(),
                percentages: percentages.slice(),
            };
            event.preventDefault();
            event.stopImmediatePropagation();
        }

        function moveColumn(event) {
            const {
                table,
                boundary,
                startX,
                tableWidth,
                startPercentages,
            } = resizeState;
            const deltaPercent =
                ((event.clientX - startX) / tableWidth) * 100;
            const pairTotal =
                startPercentages[boundary] +
                startPercentages[boundary + 1];
            const minimumPercent = Math.min(
                pairTotal / 3,
                Math.max(2, (30 / tableWidth) * 100)
            );
            const current = Math.min(
                pairTotal - minimumPercent,
                Math.max(
                    minimumPercent,
                    startPercentages[boundary] + deltaPercent
                )
            );
            const percentages = startPercentages.slice();
            percentages[boundary] = current;
            percentages[boundary + 1] = pairTotal - current;
            resizeState.percentages = applyColumnPercentages(
                table,
                percentages
            );
            event.preventDefault();
            event.stopImmediatePropagation();
        }

        // Claim the actual pasted-table border before any cell selection
        // handler. A click can land on either side without a hover event.
        window.addEventListener("pointerdown", event => {
            if (resizeState || event.button !== 0 || !event.isPrimary) return;
            const hit = clipboardEdge(event);
            if (!hit) return;
            if (hit.row) {
                window.pushUndo?.();
                const scale = paperScale(hit.row);
                resizeState = {row: hit.row, startY: event.clientY, height: hit.row.getBoundingClientRect().height, scale};
                document.body.classList.add("v32-column-resizing");
                event.preventDefault();
                event.stopImmediatePropagation();
            } else {
                startColumn(event, hit.cell, hit.edge);
            }
            if (resizeState) {
                resizeState.pointerId = event.pointerId;
                hit.cell.setPointerCapture(event.pointerId);
            }
        }, true);
        window.addEventListener("pointermove", event => {
            if (!resizeState) {
                const hit = clipboardEdge(event);
                const cursor = hit ? (hit.row ? "row" : "col") : "";
                if (cursor && document.body.dataset.clipboardResizeCursor !== cursor) document.body.dataset.clipboardResizeCursor = cursor;
                if (!cursor && document.body.dataset.clipboardResizeCursor) delete document.body.dataset.clipboardResizeCursor;
                return;
            }
            if (resizeState.pointerId !== event.pointerId) return;
            if (resizeState.row) {
                const {row, height, startY, scale} = resizeState;
                if (!resizeState.moved && event.clientY !== startY) {
                    // Earlier Office imports kept the minimum on the cells.
                    // Store the replacement on the row so it can also shrink.
                    for (const cell of row.cells) {
                        if (cell.rowSpan !== 1) continue;
                        cell.style.removeProperty("height");
                        cell.removeAttribute("height");
                    }
                    resizeState.moved = true;
                }
                row.style.height = Math.max(1, (height + event.clientY - startY) / scale) + "px";
                event.preventDefault();
                event.stopImmediatePropagation();
            } else {
                moveColumn(event);
            }
        }, true);
        const endPointer = event => {
            if (resizeState?.pointerId === event.pointerId) finish(event);
        };
        window.addEventListener("pointerup", endPointer, true);
        window.addEventListener("pointercancel", endPointer, true);
        document.addEventListener("mousedown", event => {
            if (resizeState || event.button !== 0 || window.editorCanModifyDocument?.() === false) return;
            const cell = resizeCellAtEvent(event);
            if (cell && !cell.closest(PASTED_TABLE_SELECTOR)) startColumn(event, cell);
        }, true);
        document.addEventListener("mousemove", event => {
            if (resizeState && resizeState.pointerId == null) moveColumn(event);
        }, true);
        document.addEventListener("mouseup", event => {
            if (resizeState && resizeState.pointerId == null) finish(event);
        }, true);
        window.addEventListener("blur", () => finish());
        document.addEventListener(
            "click",
            (event) => {
                if (Date.now() > suppressResizeClickUntil) return;
                if (!event.target.closest?.(CELL_SELECTOR)) return;
                suppressResizeClickUntil = 0;
                clearResizeSelection();
                event.preventDefault();
                event.stopImmediatePropagation();
            },
            true
        );
    }

    function showToolbarForRange(range) {
        const toolbar = document.getElementById("rt-toolbar");
        if (!toolbar || !range) return;
        let rect = range.getBoundingClientRect();
        if (!rect || (!rect.width && !rect.height)) {
            const common =
                range.commonAncestorContainer.nodeType === Node.TEXT_NODE
                    ? range.commonAncestorContainer.parentElement
                    : range.commonAncestorContainer;
            rect = common
                ?.closest?.("[contenteditable='true']")
                ?.getBoundingClientRect?.();
        }
        if (!rect || (!rect.width && !rect.height)) return;
        const panel = document.getElementById("comment-panel");
        const panelLeft = panel?.classList.contains("open")
            ? panel.getBoundingClientRect().left
            : window.innerWidth;
        toolbar.style.left = window.EditorGeometry.viewportPixels(Math.min(
            panelLeft - 16,
            rect.left + rect.width / 2
        ));
        toolbar.style.top = window.EditorGeometry.viewportPixels(Math.max(52, rect.top - 8));
        toolbar.style.transform = "translate(-50%, -100%)";
        toolbar.classList.remove("opacity-0", "pointer-events-none");
    }

    function selectionEditable(range) {
        let node = range?.commonAncestorContainer;
        if (node?.nodeType === Node.TEXT_NODE) node = node.parentElement;
        return node?.closest?.("[contenteditable='true']") || null;
    }

    function textOffsetWithin(editable, container, offset) {
        const probe = document.createRange();
        probe.selectNodeContents(editable);
        probe.setEnd(container, offset);
        return probe.toString().length;
    }

    function captureSelectionDescriptor(range) {
        const editable = selectionEditable(range);
        if (!editable) return null;
        const allEditables = Array.from(
            document.querySelectorAll(
                "#document-wrapper [contenteditable='true']"
            )
        );
        return {
            editable,
            editableIndex: allEditables.indexOf(editable),
            tagName: editable.tagName,
            className: editable.className || "",
            fullText: editable.textContent || "",
            selectedText: range.toString(),
            start: textOffsetWithin(
                editable,
                range.startContainer,
                range.startOffset
            ),
            end: textOffsetWithin(
                editable,
                range.endContainer,
                range.endOffset
            ),
        };
    }

    function resolveDescriptorEditable(descriptor) {
        if (descriptor?.editable?.isConnected) return descriptor.editable;
        const candidates = Array.from(
            document.querySelectorAll(
                "#document-wrapper [contenteditable='true']"
            )
        ).filter((node) => node.tagName === descriptor?.tagName);
        let best = null;
        let bestScore = -Infinity;
        candidates.forEach((candidate, index) => {
            const text = candidate.textContent || "";
            let score = 0;
            if (text === descriptor.fullText) score += 100;
            if (
                descriptor.fullText &&
                text.startsWith(descriptor.fullText.slice(0, 48))
            ) {
                score += 30;
            }
            if (
                descriptor.selectedText &&
                text.includes(descriptor.selectedText)
            ) {
                score += 20;
            }
            if ((candidate.className || "") === descriptor.className) {
                score += 10;
            }
            score -= Math.abs(index - descriptor.editableIndex) / 1000;
            if (score > bestScore) {
                best = candidate;
                bestScore = score;
            }
        });
        return best;
    }

    function rangeFromTextOffsets(editable, start, end) {
        if (!editable) return null;
        const walker = document.createTreeWalker(
            editable,
            NodeFilter.SHOW_TEXT
        );
        const textNodes = [];
        let total = 0;
        let node;
        while ((node = walker.nextNode())) {
            textNodes.push({
                node,
                start: total,
                end: total + node.textContent.length,
            });
            total += node.textContent.length;
        }
        if (!textNodes.length) return null;
        const clampedStart = Math.max(0, Math.min(Number(start) || 0, total));
        const clampedEnd = Math.max(
            clampedStart,
            Math.min(Number(end) || clampedStart, total)
        );
        const locate = (position) => {
            const record =
                textNodes.find(
                    (candidate) =>
                        position >= candidate.start &&
                        position <= candidate.end
                ) || textNodes[textNodes.length - 1];
            return {
                node: record.node,
                offset: Math.max(
                    0,
                    Math.min(
                        position - record.start,
                        record.node.textContent.length
                    )
                ),
            };
        };
        const first = locate(clampedStart);
        const last = locate(clampedEnd);
        const range = document.createRange();
        range.setStart(first.node, first.offset);
        range.setEnd(last.node, last.offset);
        return range;
    }

    function installCommentToolbarPersistence() {
        // The unified composer owns its logical reference/highlight. The legacy
        // delayed selection restoration would steal focus from its textarea.
        if (window.EditorCommentState) return;
        const original = window.openCommentPanel;
        if (typeof original !== "function") return;
        let activeDescriptor = null;

        const restore = () => {
            if (
                !activeDescriptor ||
                !document
                    .getElementById("comment-panel")
                    ?.classList.contains("open")
            ) {
                return;
            }
            const editable = resolveDescriptorEditable(activeDescriptor);
            const range = rangeFromTextOffsets(
                editable,
                activeDescriptor.start,
                activeDescriptor.end
            );
            if (!range) return;
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            showToolbarForRange(range);
        };

        window.openCommentPanel = function (...args) {
            const selection = window.getSelection();
            const range =
                selection?.rangeCount && !selection.isCollapsed
                    ? selection.getRangeAt(0).cloneRange()
                    : null;
            activeDescriptor = range
                ? captureSelectionDescriptor(range)
                : null;
            const result = original.apply(this, args);
            const toolbar = document.getElementById("rt-toolbar");
            toolbar?.classList.toggle(
                "v32-comment-toolbar-active",
                Boolean(activeDescriptor)
            );
            [20, 50, 75, 120, 180, 280, 420].forEach((delay) =>
                window.setTimeout(restore, delay)
            );
            return result;
        };

        const originalClose = window.closeCommentPanel;
        if (typeof originalClose === "function") {
            window.closeCommentPanel = function (...args) {
                activeDescriptor = null;
                document
                    .getElementById("rt-toolbar")
                    ?.classList.remove("v32-comment-toolbar-active");
                return originalClose.apply(this, args);
            };
        }

        const toolbar = document.getElementById("rt-toolbar");
        if (toolbar) {
            new MutationObserver(() => {
                if (
                    activeDescriptor &&
                    document
                        .getElementById("comment-panel")
                        ?.classList.contains("open") &&
                    (toolbar.classList.contains("opacity-0") ||
                        toolbar.classList.contains("pointer-events-none"))
                ) {
                    queueMicrotask(restore);
                }
            }).observe(toolbar, {
                attributes: true,
                attributeFilter: ["class"],
            });
        }
    }

    function installTocGuard() {
        const original = window.updateTOC;
        if (typeof original !== "function") return;
        window.updateTOC = function (...args) {
            if (!document.getElementById("toc-container")) {
                document.querySelectorAll(PAGE_SELECTOR).forEach((page, index) => {
                    page.querySelectorAll(".page-num-placeholder").forEach(
                        (node) => {
                            node.textContent = `Page: ${index + 1} 页`;
                        }
                    );
                });
                return false;
            }
            return original.apply(this, args);
        };
    }

    function syncBrowserTitle() {
        // The v34 ribbon owns the file name, branch and template label.
        if (typeof window.getEditorTemplateTabTitle === "function") {
            window.syncEditorChromeTitle?.();
            return;
        }
        const title =
            document
                .querySelector("#page-cover h1[contenteditable='true']")
                ?.textContent?.trim() ||
            document
                .querySelector("#document-wrapper h1")
                ?.textContent?.trim() ||
            "流程文件";
        document.title = `${title} · 流程文件`;
    }

    function wrapDocumentLifecycle() {
        const originalApply = window.applyTemplateMode;
        if (typeof originalApply === "function") {
            window.applyTemplateMode = function (mode, ...args) {
                const normalized = templateKey(mode);
                document.body.dataset.templateKey = normalized;
                const result = originalApply.call(this, normalized, ...args);
                syncOrientationTools();
                return result;
            };
        }

        window.enforceSipocPageOrientation = function () {
            rememberStoredOrientations();
            if (templateKey() !== "standard-sipoc") return;
            document.querySelectorAll(PAGE_SELECTOR).forEach((page) => {
                if (
                    page.id !== "page-cover" &&
                    page.querySelector(".sipoc-container-class .sipoc-step")
                ) {
                    setPageOrientation(page, "landscape", false, false);
                }
            });
        };

        const originalRestore = window.restoreAndUpgrade;
        if (typeof originalRestore === "function") {
            window.restoreAndUpgrade = function (...args) {
                const result = originalRestore.apply(this, args);
                rememberStoredOrientations(
                    document.getElementById("document-wrapper") || document
                );
                normalizeResponsibilityHeaders(
                    document.getElementById("document-wrapper") || document
                );
                normalizeLegacySectionKeys(
                    document.getElementById("document-wrapper") || document
                );
                upgradeImportedOfficeTables(
                    document.getElementById("document-wrapper") || document
                );
                canonicalizeImportedOfficeTableBlocks(
                    document.getElementById("document-wrapper") || document
                );
                syncBrowserTitle();
                document.documentElement.classList.remove(
                    "v32-document-loading"
                );
                return result;
            };
        }
    }

    function init() {
        document.body.dataset.editorCompatVersion = VERSION;
        rememberStoredOrientations();
        installOrientationApi();
        installOrientationTools();
        installStableTableCommands();
        installResponsibilityRows();
        installImportedTableUpgrade();
        installMouseTableSelection();
        installColumnResizeGuard();
        installCommentToolbarPersistence();
        installTocGuard();
        wrapDocumentLifecycle();
        normalizeResponsibilityHeaders();
        normalizeLegacySectionKeys();
        upgradeImportedOfficeTables(
            document.getElementById("document-wrapper") || document
        );
        canonicalizeImportedOfficeTableBlocks(
            document.getElementById("document-wrapper") || document
        );
        syncOrientationTools();
        syncBrowserTitle();
        // Loading failures must remain explicit; a timer must not reveal a sample document.
    }

    if (new URLSearchParams(location.search).has("doc")) {
        document.documentElement.classList.add("v32-document-loading");
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }

    window.editorCompatV32 = {
        version: VERSION,
        buildTableGrid,
        stabilizeTable,
        upgradeImportedOfficeTables,
        canonicalizeImportedOfficeTableBlocks,
        setPageOrientation,
    };
})();
