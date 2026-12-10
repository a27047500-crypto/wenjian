(() => {
    "use strict";

    const VERSION = "20261119-flow-delete-rejoin-v1";
    const WRAPPER_SELECTOR = "#document-wrapper #transform-wrapper";
    const CONTROL_ATTRIBUTE = "data-flowchart-runtime-control";
    const SLOT_ATTRIBUTE = "data-flowchart-slot-id";
    const SLOT_SELECTOR = `#document-wrapper [${SLOT_ATTRIBUTE}]`;
    // 20261130: a chapter whose empty chart box was removed on purpose keeps
    // this mark on its title, so hydrateSlots() does not recreate the box.
    const SLOT_REMOVED_ATTRIBUTE = "data-flowchart-slot-removed";
    let hydrating = false;
    let hydratePending = false;
    let activeSlotId = "";
    let documentGeneration = 0;
    let identitySequence = 0;
    const pendingWrites = new Map();
    const MAX_FILE_BYTES = 10 * 1024 * 1024;
    const MAX_IMAGE_PIXELS = 24 * 1000 * 1000;
    const MAX_IMAGE_EDGE = 8192;
    let layoutSession = null;

    const controls = [
        { key: "move", className: "move-handle", text: "✥", title: "按住自由拖动位置" },
        { key: "delete", className: "delete-handle", text: "×", title: "删除流程图" },
        { key: "rotate", className: "rotate-handle", text: "↻", title: "按住拖动进行旋转" },
        { key: "resize-r", className: "resize-handle resize-r", text: "⇥", title: "横向调整宽度" },
        { key: "resize-b", className: "resize-handle resize-b", text: "⇣", title: "纵向调整高度" },
        { key: "resize-br", className: "resize-handle resize-br", text: "⤡", title: "自由调整宽高" },
        { key: "preview", className: "flowchart-preview-handle", text: "⌕", title: "预览流程图" },
        { key: "replace", className: "flowchart-replace-handle", text: "↺", title: "替换流程图" },
    ];

    function canModifyDocument() {
        const params = new URLSearchParams(window.location.search);
        if (params.get("acceptance") === "readonly") return false;
        if (params.get("acceptance") === "interactive") return true;
        return typeof window.editorCanModifyDocument !== "function" ||
            window.editorCanModifyDocument() !== false;
    }

    function injectStyles() {
        if (document.getElementById("editor-flowchart-v34-style")) return;
        const style = document.createElement("style");
        style.id = "editor-flowchart-v34-style";
        style.textContent = `
            ${WRAPPER_SELECTOR} { position: relative; }
            ${WRAPPER_SELECTOR} > [${CONTROL_ATTRIBUTE}] {
                position: absolute; z-index: 75; display: flex; align-items: center; justify-content: center;
                width: 26px; height: 26px; box-sizing: border-box; padding: 0;
                border: 1px solid #aeb9c8; border-radius: 3px; background: #fff; color: #46566d;
                font: 600 15px/1 var(--file-platform-font-prefix,) Arial,"PingFang SC","Microsoft YaHei",sans-serif;
                box-shadow: 0 2px 7px rgba(15,23,42,.16); opacity: 0; pointer-events: none;
                transition: opacity .12s ease, color .12s ease, border-color .12s ease, background .12s ease;
            }
            ${WRAPPER_SELECTOR}:hover > [${CONTROL_ATTRIBUTE}],
            ${WRAPPER_SELECTOR}:focus-within > [${CONTROL_ATTRIBUTE}] { opacity: 1; pointer-events: auto; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="move"] { top: -13px; left: -13px; cursor: move; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="delete"] { top: -13px; right: -13px; cursor: pointer; color: #dc2626; border-color: #fecaca; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="delete"]:hover { color: #fff; border-color: #dc2626; background: #dc2626; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="rotate"] { top: -39px; left: calc(50% - 13px); border-radius: 50%; cursor: crosshair; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="resize-r"] { top: calc(50% - 11px); right: -11px; width: 22px; height: 22px; cursor: e-resize; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="resize-b"] { bottom: -11px; left: calc(50% - 11px); width: 22px; height: 22px; cursor: s-resize; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="resize-br"] { right: -12px; bottom: -12px; width: 24px; height: 24px; border-radius: 50%; cursor: nwse-resize; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="preview"] { top: -39px; right: -13px; cursor: pointer; color: #1f63c6; border-color: #9eb6d5; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="preview"]:hover { background: #eef5ff; border-color: #1f63c6; }
            ${WRAPPER_SELECTOR} > [data-flowchart-control="replace"] { top: -39px; right: 20px; cursor: pointer; color: #1f63c6; }
            ${SLOT_SELECTOR} { position: relative; max-width: 100%; text-align: center; outline: none; }
            ${SLOT_SELECTOR} .upload-click-overlay { display: none !important; }
            ${SLOT_SELECTOR} > img { max-width: 100%; height: auto; }
            ${SLOT_SELECTOR} #flowchart-preview { pointer-events: auto !important; cursor: zoom-in; }
            body:not(.editor-flowchart-readonly) ${SLOT_SELECTOR} img {
                cursor: grab; pointer-events: auto !important; touch-action: none; user-select: none; -webkit-user-drag: none;
            }
            body.v34-flowchart-transforming ${SLOT_SELECTOR} img { cursor: grabbing; }
            ${SLOT_SELECTOR} [data-flowchart-layout-managed] { transform-origin: center center; }
            ${SLOT_SELECTOR}:focus-visible { outline: 2px solid #2563eb; outline-offset: 4px; }
            [data-flowchart-empty] {
                display: flex; min-height: 150px; flex-direction: column; align-items: center;
                justify-content: center; gap: 10px; margin: 12px 0; padding: 20px;
                border: 1px dashed #b8c8dc; border-radius: 5px; background: #f8fafc;
                color: #64748b; font: 13px/1.5 var(--file-platform-font-prefix,) "PingFang SC","Microsoft YaHei",sans-serif;
            }
            [data-flowchart-upload] { padding: 7px 17px; border: 1px solid #93b4df; border-radius: 4px; background: #fff; color: #1d4f91; cursor: pointer; }
            [data-flowchart-empty] small { font: inherit; font-size: 12px; }
            .flowchart-module-shell:has([data-flowchart-cleared]):not(:has([data-flowchart-empty-state="false"])) { min-height: 0 !important; }
            ${SLOT_SELECTOR}[data-flowchart-cleared] { height: auto !important; min-height: 0 !important; flex-grow: 0; padding-block: 0; margin-block: 4px; }
            ${SLOT_SELECTOR}[data-flowchart-cleared] [data-flowchart-empty] { min-height: 0; margin: 0; padding: 4px 8px; gap: 6px; flex-direction: row; flex-wrap: wrap; }
            body.editor-flowchart-readonly [data-flowchart-empty] { display: none !important; }
            body.editor-flowchart-readonly ${SLOT_SELECTOR}[data-flowchart-empty-state="true"] { display: none !important; }
            body.editor-flowchart-readonly ${SLOT_SELECTOR}.gallery-slot > :is(.slot-actions, .slot-resize) { display: none !important; }
            body.editor-image-readonly ${WRAPPER_SELECTOR} > [${CONTROL_ATTRIBUTE}]:not([data-flowchart-control="preview"]) { display: none !important; }
            @media screen {
                /* The editor hides legacy no-print controls globally after pagination.
                 * Only reusable flowchart galleries retain their original screen tools. */
                body.pagination-v32-ready:not(.editor-flowchart-readonly) ${SLOT_SELECTOR}.gallery-slot > .slot-actions.no-print:not([hidden]) { display: flex !important; }
                body.pagination-v32-ready:not(.editor-flowchart-readonly) ${SLOT_SELECTOR}.gallery-slot > .slot-resize.no-print:not([hidden]) { display: block !important; }
            }
            @media print {
                ${WRAPPER_SELECTOR} > [${CONTROL_ATTRIBUTE}], [data-flowchart-empty],
                ${SLOT_SELECTOR}[data-flowchart-empty-state="true"] { display: none !important; }
                ${SLOT_SELECTOR}:focus-visible { outline: none !important; }
            }
        `;
        document.head.appendChild(style);
    }

    function createControl(definition) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `${definition.className} no-print flowchart-runtime-control`;
        button.setAttribute(CONTROL_ATTRIBUTE, "true");
        button.dataset.flowchartControl = definition.key;
        button.title = definition.title;
        button.textContent = definition.text;
        button.setAttribute("contenteditable", "false");
        return button;
    }

    function adoptControl(control, definition) {
        control.classList.add("no-print", "flowchart-runtime-control");
        control.setAttribute(CONTROL_ATTRIBUTE, "true");
        control.dataset.flowchartControl = definition.key;
        control.title = definition.title;
        control.setAttribute("contenteditable", "false");
        if (definition.key === "delete") control.removeAttribute("onclick");
        return control;
    }

    function findLegacyControl(wrapper, definition) {
        if (definition.key === "preview" || definition.key === "replace") return null;
        const selector = `.${definition.className.split(" ").join(".")}`;
        return wrapper.querySelector(selector);
    }

    function hydrateFlowchartControls(root = document) {
        const wrappers = [];
        if (root instanceof Element && root.matches(WRAPPER_SELECTOR)) wrappers.push(root);
        root.querySelectorAll?.(WRAPPER_SELECTOR).forEach((wrapper) => wrappers.push(wrapper));
        wrappers.forEach((wrapper) => {
            controls.forEach((definition) => {
                const runtimeControl = wrapper.querySelector(`[data-flowchart-control="${definition.key}"]`);
                if (runtimeControl) {
                    adoptControl(runtimeControl, definition);
                    return;
                }
                const legacyControl = findLegacyControl(wrapper, definition);
                if (legacyControl) {
                    adoptControl(legacyControl, definition);
                    return;
                }
                wrapper.appendChild(adoptControl(createControl(definition), definition));
            });
        });
        document.body.classList.toggle("editor-flowchart-readonly", !canModifyDocument());
        return wrappers.length;
    }

    function previewFlowchart(wrapper) {
        const image = wrapper?.querySelector("#flowchart-preview, img[alt='流程图']");
        if (!image?.getAttribute("src")) return;
        window.editorImageTools?.preview?.(image);
    }

    function newIdentity() {
        identitySequence += 1;
        return `flowchart-${window.crypto?.randomUUID?.() || `${Date.now()}-${identitySequence}`}`;
    }

    function liveSlot(id) {
        if (!id) return null;
        const matches = Array.from(document.querySelectorAll(SLOT_SELECTOR)).filter(
            (slot) => slot.getAttribute(SLOT_ATTRIBUTE) === id
        );
        return matches.length === 1 ? matches[0] : null;
    }

    function slotImage(slot) {
        return slot?.querySelector("#flowchart-preview, img") || null;
    }

    function imageSource(image) {
        const source = image?.getAttribute("src") || "";
        return source && source !== window.location.href && !source.endsWith("/") ? source : "";
    }

    function slotForImage(image) {
        const slot = image?.closest?.(`[${SLOT_ATTRIBUTE}]`);
        return slot?.closest("#document-wrapper") ? slot : null;
    }

    function layoutTarget(image) {
        return slotForImage(image) ? image.closest("#transform-wrapper") || image : null;
    }

    function pageScale(page) {
        const rect = page.getBoundingClientRect(), style = getComputedStyle(page);
        return rect.width / (parseFloat(style.width) || page.offsetWidth || rect.width) || 1;
    }

    function layoutBounds(image, expand = false) {
        const slot = slotForImage(image), page = slot?.closest(".a4-page,.a4-page-landscape");
        if (!slot || !page) return null;
        const p = page.getBoundingClientRect(), s = slot.getBoundingClientRect(), css = getComputedStyle(page);
        const scale = pageScale(page), cell = page.querySelector(":scope > .print-table > tbody > tr > td");
        const left = Math.max(s.left, p.left + (parseFloat(css.paddingLeft) || 0) * scale);
        const right = Math.min(s.right, p.right - (parseFloat(css.paddingRight) || 0) * scale);
        const top = Math.max(s.top, cell?.getBoundingClientRect().top || p.top);
        const paperBottom = p.bottom - (parseFloat(css.paddingBottom) || 0) * scale - 4 * scale;
        let bottom = expand ? paperBottom : Math.min(s.bottom, paperBottom);
        let boxTop = top;
        if (!expand) {
            // On a flowchart page the image must also fit below its title (see
            // keepWithTitleHeight). The slot's own vertical padding (template
            // upload zone: 40px each side) is part of that room, so the image
            // gets only the content box.
            const room = keepWithTitleHeight(slot);
            if (room) {
                const slotCss = getComputedStyle(slot);
                const padTop = parseFloat(slotCss.paddingTop) || 0, padBottom = parseFloat(slotCss.paddingBottom) || 0;
                boxTop = Math.max(top, s.top + padTop * scale);
                bottom = Math.min(bottom, s.top + (room - padBottom) * scale);
            }
        }
        return { left, right, top: boxTop, bottom, scale,
            width: Math.max(1, (right - left) / scale), height: Math.max(1, (bottom - boxTop) / scale) };
    }

    function readLayout(image) {
        const target = layoutTarget(image);
        if (!target) return null;
        const matrix = getComputedStyle(target).transform;
        let transform;
        try { transform = matrix !== "none" ? new DOMMatrixReadOnly(matrix) : null; } catch (_) { /* saved legacy transform */ }
        const css = getComputedStyle(target);
        return { width: parseFloat(css.width) || target.offsetWidth || image.naturalWidth || 100, height: parseFloat(css.height) || target.offsetHeight || image.naturalHeight || 100,
            tx: Number(target.dataset.tx) || transform?.m41 || 0, ty: Number(target.dataset.ty) || transform?.m42 || 0,
            angle: Number(target.dataset.angle) || (transform ? Math.atan2(transform.m12, transform.m11) * 180 / Math.PI : 0) };
    }

    function paintLayout(image, state) {
        const target = layoutTarget(image);
        if (!target) return false;
        for (const key of ["width", "height", "tx", "ty", "angle"]) state[key] = Math.round(state[key] * 100) / 100;
        const set = (node, key, value) => { if (node.style[key] !== value) node.style[key] = value; };
        target.dataset.flowchartLayoutManaged = "true";
        for (const key of ["tx", "ty", "angle"]) target.dataset[key] = String(Math.round(state[key] * 100) / 100);
        set(target, "width", `${Math.max(1, state.width)}px`);
        set(target, "height", `${Math.max(1, state.height)}px`);
        set(target, "maxWidth", "none");
        set(target, "transformOrigin", "center center");
        set(target, "transform", `translate(${state.tx}px, ${state.ty}px) rotate(${state.angle}deg)`);
        if (target === image) {
            set(image, "display", "block"); set(image, "marginLeft", "auto"); set(image, "marginRight", "auto"); set(image, "objectFit", "contain");
        } else {
            set(image, "width", "100%"); set(image, "height", "100%"); set(image, "objectFit", "contain");
        }
        return true;
    }

    // A flowchart page holds its title, caption and image together. The image
    // canvas must fit in the space left below them on one page; a canvas as
    // tall as a whole page (e.g. "fit" pressed while the image sat alone on a
    // continuation page) can never return below its title, leaving the title
    // page blank. Returns null when the slot is not on a flowchart page.
    function keepWithTitleHeight(slot) {
        const page = slot.closest(".a4-page,.a4-page-landscape");
        const orientationId = page?.dataset.flowchartOrientationId;
        if (!orientationId) return null;
        const title = document.querySelector(`#document-wrapper h2.section-title[data-flowchart-orientation-id="${CSS.escape(orientationId)}"]`);
        const cell = page.querySelector(":scope > .print-table > tbody > tr > td");
        if (!title || !cell || !(title.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;
        const scale = pageScale(page), css = getComputedStyle(page), pageRect = page.getBoundingClientRect();
        const paperBottom = pageRect.bottom - (parseFloat(css.paddingBottom) || 0) * scale;
        const fullHeight = (paperBottom - cell.getBoundingClientRect().top) / scale;
        // Height of everything from the title up to the image. The title,
        // caption and image may be direct children of the page cell or sit
        // inside a module wrapper (template flowchart shell); walk the
        // containers on the path to the slot (and to the title when pagination
        // left the title on an earlier page).
        const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
        const inRange = (element) => !element.contains(slot) &&
            (element === title || element.contains(title) || (title.compareDocumentPosition(element) & FOLLOWING)) &&
            (element.compareDocumentPosition(slot) & FOLLOWING);
        const counted = new Set();
        const blockHeight = (element) => {
            if (counted.has(element) || element.matches(".pagination-continuation-label, [hidden]")) return 0;
            const style = getComputedStyle(element);
            if (style.display === "none" || style.position === "absolute" || style.position === "fixed") return 0;
            counted.add(element);
            return element.getBoundingClientRect().height / scale + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
        };
        const pathSum = (target, stopCell) => {
            let sum = 0;
            for (let container = target.parentElement; container; container = container.parentElement) {
                for (const child of container.children) {
                    if (child === target || child.contains(target)) continue;
                    if (inRange(child) && !(child.contains(title) && child.contains(slot))) sum += blockHeight(child);
                }
                if (container === stopCell) break;
            }
            return sum;
        };
        const titleCell = title.closest(".print-table > tbody > tr > td");
        let before = pathSum(slot, cell);
        if (titleCell && titleCell !== cell) before += blockHeight(title) + pathSum(title, titleCell);
        const slotStyle = getComputedStyle(slot);
        // Pagination keeps a 20px bottom safety band; stay inside it.
        const room = fullHeight - before - (parseFloat(slotStyle.marginTop) || 0) - (parseFloat(slotStyle.marginBottom) || 0) - 28;
        return room >= 200 ? room : null;
    }

    function preserveLayoutSpace(image, expand = false) {
        const slot = slotForImage(image), bounds = layoutBounds(image, true);
        if (!slot || !bounds) return;
        const available = Math.max(1, bounds.height - (parseFloat(getComputedStyle(slot).marginBottom) || 0) - 4);
        const current = slot.getBoundingClientRect().height / bounds.scale;
        if (!slot.hasAttribute("data-flowchart-layout-canvas")) slot.dataset.flowchartOriginalMinHeight = slot.style.minHeight || "";
        const room = keepWithTitleHeight(slot);
        const wanted = Math.min(available, expand ? available : current);
        const value = Math.floor((room ? Math.min(wanted, room) : wanted) * 100) / 100;
        // Sub-pixel re-measurement under zoom drifts by ~0.01px each pass;
        // rewriting it would restart pagination forever (flowchart-page-fit loop).
        const previous = parseFloat(slot.style.minHeight);
        if (!Number.isFinite(previous) || Math.abs(previous - value) > 0.5) slot.style.minHeight = `${value}px`;
        slot.dataset.flowchartLayoutCanvas = "true";
    }

    function constrainLayout(image, state) {
        if (!paintLayout(image, state)) return false;
        let bounds = layoutBounds(image), rect = layoutTarget(image).getBoundingClientRect();
        if (!bounds || bounds.height < 2 || bounds.width < 2) return false;
        const factor = Math.min(1, bounds.width * bounds.scale / Math.max(1, rect.width), bounds.height * bounds.scale / Math.max(1, rect.height));
        if (factor < 0.9999) {
            state.width *= factor; state.height *= factor;
            paintLayout(image, state); rect = layoutTarget(image).getBoundingClientRect();
        }
        state.tx += (rect.left < bounds.left ? bounds.left - rect.left : rect.right > bounds.right ? bounds.right - rect.right : 0) / bounds.scale;
        state.ty += (rect.top < bounds.top ? bounds.top - rect.top : rect.bottom > bounds.bottom ? bounds.bottom - rect.bottom : 0) / bounds.scale;
        return paintLayout(image, state);
    }

    function layoutInfo(image) {
        const state = readLayout(image), bounds = layoutBounds(image);
        return state && bounds ? { ...state, maxWidth: bounds.width, percent: state.width / bounds.width * 100, scale: bounds.scale } : null;
    }

    function finishLayout(image, reason) {
        const slot = slotForImage(image);
        if (!slot) return;
        slot.dispatchEvent(new Event("input", { bubbles: true }));
        window.editorImageTools?.refresh?.();
        window.paginationV32?.schedule?.(reason, 50);
    }

    function layoutCommand(image, command, value) {
        if (!canModifyDocument() || !imageSource(image) || !layoutTarget(image) || !["width", "original", "rotate", "fit", "center"].includes(command)) return false;
        const state = readLayout(image);
        window.pushUndo?.();
        preserveLayoutSpace(image, command === "fit");
        const bounds = layoutBounds(image);
        if (!bounds) return false;
        if (command === "width" || command === "original") {
            const width = command === "original" ? Math.min(bounds.width, image.naturalWidth || state.width) : bounds.width * Math.max(10, Math.min(100, Number(value) || 100)) / 100;
            state.height *= width / Math.max(1, state.width); state.width = width;
        } else if (command === "rotate") {
            state.angle = (state.angle + (Number(value) || 90)) % 360;
        } else if (command === "fit") {
            const angle = state.angle * Math.PI / 180, ratio = state.height / Math.max(1, state.width);
            const w = Math.abs(Math.cos(angle)) + ratio * Math.abs(Math.sin(angle));
            const h = Math.abs(Math.sin(angle)) + ratio * Math.abs(Math.cos(angle));
            state.width = Math.max(1, Math.min(bounds.width / w, bounds.height / h)); state.height = state.width * ratio;
            state.tx = 0; state.ty = 0;
        } else if (command !== "center") return false;
        constrainLayout(image, state);
        if (command === "center" || command === "fit") {
            const target = layoutTarget(image), rect = target.getBoundingClientRect();
            state.tx += ((bounds.left + bounds.right - rect.left - rect.right) / 2) / bounds.scale;
            state.ty += ((bounds.top + bounds.bottom - rect.top - rect.bottom) / 2) / bounds.scale;
            constrainLayout(image, state);
        }
        finishLayout(image, "flowchart-layout");
        return true;
    }

    function sessionImage(session) {
        const slot = liveSlot(session.id), image = slotImage(slot);
        return image && imageSource(image) === session.source && session.generation === documentGeneration ? image : null;
    }

    function beginLayoutGesture(image, kind, event, direction = "se") {
        if (!canModifyDocument() || !imageSource(image) || !layoutTarget(image) || layoutSession) return false;
        if (event.button !== 0 || event.isPrimary === false) return false;
        const slot = slotForImage(image), bounds = layoutBounds(image);
        if (!bounds || bounds.width < 2 || bounds.height < 2) return false;
        event.preventDefault(); event.stopPropagation();
        const rect = layoutTarget(image).getBoundingClientRect(), canvas = slot.getBoundingClientRect();
        layoutSession = { id: slot.getAttribute(SLOT_ATTRIBUTE), source: imageSource(image), generation: documentGeneration,
            kind, direction, state: readLayout(image), startX: event.clientX, startY: event.clientY, scale: bounds.scale,
            left: rect.left - canvas.left, top: rect.top - canvas.top, width: rect.width, height: rect.height,
            centerX: (rect.left + rect.right) / 2, centerY: (rect.top + rect.bottom) / 2,
            pointerAngle: Math.atan2(event.clientY - (rect.top + rect.bottom) / 2, event.clientX - (rect.left + rect.right) / 2),
            pointerId: event.pointerId, moved: false };
        const capture = event.currentTarget instanceof Element ? event.currentTarget : event.target;
        try { capture.setPointerCapture(event.pointerId); layoutSession.capture = capture; } catch (_) { /* detached control */ }
        return true;
    }

    function resizeWidthDelta(session, dx, dy) {
        const { direction, state } = session;
        const ratio = state.height / Math.max(1, state.width);
        if (direction.startsWith("native-")) {
            const radians = state.angle * Math.PI / 180;
            const localX = dx * Math.cos(radians) + dy * Math.sin(radians);
            const localY = -dx * Math.sin(radians) + dy * Math.cos(radians);
            if (direction === "native-b") return localY / ratio;
            if (direction === "native-r") return localX;
            return (localX + localY * ratio) / (1 + ratio * ratio);
        }
        const x = direction.includes("w") ? -dx : dx;
        const y = direction.includes("n") ? -dy : dy;
        return direction.length === 2 ? (x + y * ratio) / (1 + ratio * ratio) : x;
    }

    function updateLayoutGesture(event) {
        const session = layoutSession;
        if (!session || event.pointerId !== session.pointerId) return;
        const image = sessionImage(session);
        if (!image || !canModifyDocument()) { endLayoutGesture(); return; }
        const deltaX = event.clientX - session.startX, deltaY = event.clientY - session.startY;
        if (!session.moved) {
            if (Math.hypot(deltaX, deltaY) < 3) return;
            window.pushUndo?.();
            preserveLayoutSpace(image);
            session.moved = true;
            document.body.classList.add("v34-flowchart-transforming");
        }
        event.preventDefault();
        const state = { ...session.state }, dx = deltaX / session.scale, dy = deltaY / session.scale;
        if (session.kind === "rotate") {
            state.angle += (Math.atan2(event.clientY - session.centerY, event.clientX - session.centerX) - session.pointerAngle) * 180 / Math.PI;
        } else {
            const slot = slotForImage(image), target = layoutTarget(image);
            let left = session.left + deltaX, top = session.top + deltaY;
            if (session.kind === "resize") {
                const width = state.width + resizeWidthDelta(session, dx, dy);
                state.width = Math.max(30, width);
                state.height *= state.width / Math.max(1, session.state.width);
                paintLayout(image, state);
                const resized = target.getBoundingClientRect();
                left = session.left + (session.direction.includes("w") ? session.width - resized.width : 0);
                top = session.top + (session.direction === "nw" || session.direction === "ne" ? session.height - resized.height : 0);
            }
            // A plain image slot initially hugs its contents. Reserve only the
            // extra space under the image so it can move down without covering text.
            const available = layoutBounds(image, true);
            const needed = (top + target.getBoundingClientRect().height) / session.scale;
            if (needed > slot.getBoundingClientRect().height / session.scale && available) {
                const height = Math.min(needed, available.height);
                if (height > (parseFloat(slot.style.minHeight) || 0)) slot.style.minHeight = height + "px";
            }
            paintLayout(image, state);
            const canvas = slot.getBoundingClientRect(), rect = target.getBoundingClientRect();
            state.tx += (left + canvas.left - rect.left) / session.scale;
            state.ty += (top + canvas.top - rect.top) / session.scale;
        }
        constrainLayout(image, state);
        window.editorImageTools?.position?.();
    }

    function endLayoutGesture(event) {
        const session = layoutSession;
        if (!session || (event?.pointerId != null && event.pointerId !== session.pointerId)) return;
        const image = sessionImage(session);
        layoutSession = null;
        try { session.capture?.releasePointerCapture(session.pointerId); } catch (_) { /* already released */ }
        document.body.classList.remove("v34-flowchart-transforming");
        if (session.moved && image) finishLayout(image, "flowchart-layout");
    }

    function decodeImage(url) {
        return new Promise((resolve, reject) => { const image = new Image(); const timer = setTimeout(() => { image.onload = null; image.onerror = null; image.src = ""; reject(new Error("图片解码超时，请导出为 PNG 后重试")); }, 15000); image.onload = () => { clearTimeout(timer); resolve(image); }; image.onerror = () => { clearTimeout(timer); reject(new Error("图片无法解码，请使用 PNG、JPEG 或 WebP 原图")); }; image.src = url; });
    }

    async function faithfulImage(file) {
        if (!file || !file.size || file.size > MAX_FILE_BYTES) throw new Error("流程图图片须小于 10 MiB；请使用合适分辨率的原图");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const isSvg = /svg/i.test(file.type || "") || /\.svg$/i.test(file.name || "") || /^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(new TextDecoder().decode(bytes.slice(0, 300)));
        let dataUrl;
        if (isSvg) {
            const text = new TextDecoder().decode(bytes);
            if (/<!DOCTYPE|<!ENTITY|@import|\\/i.test(text)) throw new Error("SVG 含外链或不支持的内容，请导出为 PNG 后上传");
            const parsed = new DOMParser().parseFromString(text, "image/svg+xml"), root = parsed.documentElement;
            if (root.localName !== "svg" || parsed.querySelector("parsererror")) throw new Error("SVG 格式无效，请导出为 PNG 后上传");
            if (root.querySelectorAll("*").length > 10000) throw new Error("SVG 对象过多，请导出为 PNG 后上传");
            const allowed = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "textpath", "defs", "clippath", "mask", "lineargradient", "radialgradient", "stop", "marker", "pattern", "use", "symbol", "title", "desc", "style"]);
            for (const node of [root, ...root.querySelectorAll("*")]) {
                if (!allowed.has(node.localName.toLowerCase()) || (node.namespaceURI && node.namespaceURI !== "http://www.w3.org/2000/svg")) throw new Error("SVG 含活动内容或不支持的对象，请导出为 PNG 后上传");
                for (const attribute of node.attributes) {
                    const name = attribute.localName.toLowerCase(), value = attribute.value.trim();
                    if (name.startsWith("on") || name === "base" || value.includes("/*") || ((name === "href" || name === "src") && !/^#[\w:.-]+$/.test(value)) ||
                        /url\s*\((?!\s*['"]?#[\w:.-]+['"]?\s*\))/i.test(value)) throw new Error("SVG 含不安全资源引用，请导出为 PNG 后上传");
                }
            }
            root.querySelectorAll("style").forEach(node => { if (/@|\/\*|url\s*\((?!\s*['"]?#[\w:.-]+['"]?\s*\))/i.test(node.textContent)) throw new Error("SVG 样式不受支持，请导出为 PNG 后上传"); });
            const safe = new XMLSerializer().serializeToString(root), url = URL.createObjectURL(new Blob([safe], { type: "image/svg+xml" }));
            try {
                const image = await decodeImage(url), w = image.naturalWidth, h = image.naturalHeight;
                if (!w || !h || w > MAX_IMAGE_EDGE || h > MAX_IMAGE_EDGE || w * h > MAX_IMAGE_PIXELS) throw new Error("流程图尺寸不能超过单边 8192 像素、总计 24 MP");
                const factor = Math.min(MAX_IMAGE_EDGE / Math.max(w, h), Math.sqrt(MAX_IMAGE_PIXELS / (w * h)), Math.max(2, 3840 / Math.max(w, h)));
                const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(w * factor)); canvas.height = Math.max(1, Math.round(h * factor));
                canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
                dataUrl = canvas.toDataURL("image/png");
                if (dataUrl.length * 0.75 > MAX_FILE_BYTES) throw new Error("SVG 转换后的图片超过 10 MiB，请导出为合适尺寸的 PNG");
            } finally { URL.revokeObjectURL(url); }
        } else {
            const png = bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
            const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
            const ascii = new TextDecoder("ascii").decode(bytes.slice(0, 12));
            const mime = png ? "image/png" : jpeg ? "image/jpeg" : /^RIFF....WEBP/.test(ascii) ? "image/webp" : /^GIF8[79]a/.test(ascii) ? "image/gif" : ascii.startsWith("BM") ? "image/bmp" : "";
            if (!mime) throw new Error("不支持此图片格式，请使用 PNG、JPEG、WebP 或 SVG");
            const view = new DataView(bytes.buffer), dimensions = [];
            if (png && bytes.length >= 24) dimensions.push(view.getUint32(16), view.getUint32(20));
            if (mime === "image/gif" && bytes.length >= 10) dimensions.push(view.getUint16(6, true), view.getUint16(8, true));
            if (mime === "image/bmp" && bytes.length >= 26) dimensions.push(Math.abs(view.getInt32(18, true)), Math.abs(view.getInt32(22, true)));
            if (mime === "image/webp" && bytes.length >= 30) {
                const chunk = new TextDecoder("ascii").decode(bytes.slice(12, 16));
                if (chunk === "VP8X") dimensions.push(1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16), 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16));
                else if (chunk === "VP8L" && bytes[20] === 47) dimensions.push(1 + bytes[21] + ((bytes[22] & 63) << 8), 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 15) << 10));
                else if (chunk === "VP8 " && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) dimensions.push(view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383);
            }
            if (jpeg) for (let i = 2; i + 8 < bytes.length;) {
                if (bytes[i++] !== 255) continue;
                const marker = bytes[i++];
                if (marker === 216 || marker === 217 || marker === 0) continue;
                const length = view.getUint16(i);
                if (length < 2 || i + length > bytes.length) break;
                if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) { dimensions.push(view.getUint16(i + 5), view.getUint16(i + 3)); break; }
                i += length;
            }
            if (dimensions.length && (!dimensions[0] || !dimensions[1] || Math.max(...dimensions) > MAX_IMAGE_EDGE || dimensions[0] * dimensions[1] > MAX_IMAGE_PIXELS)) throw new Error("流程图尺寸不能超过单边 8192 像素、总计 24 MP");
            dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]*;/, `data:${mime};`)); reader.onerror = () => reject(new Error("读取图片失败，请重新选择原图")); reader.readAsDataURL(file); });
            const image = await decodeImage(dataUrl);
            if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > MAX_IMAGE_EDGE || image.naturalHeight > MAX_IMAGE_EDGE || image.naturalWidth * image.naturalHeight > MAX_IMAGE_PIXELS) throw new Error("流程图尺寸不能超过单边 8192 像素、总计 24 MP");
        }
        return dataUrl;
    }

    function markSlot(slot) {
        if (!slot.getAttribute(SLOT_ATTRIBUTE)) slot.setAttribute(SLOT_ATTRIBUTE, newIdentity());
        slot.classList.add("flowchart-image-slot");
        slot.setAttribute("contenteditable", "false");
        slot.tabIndex = canModifyDocument() ? 0 : -1;
        slot.setAttribute("aria-label", "流程图图片区域");
        return slot;
    }

    function owningFlowchartTitle(slot) {
        const root = document.getElementById("document-wrapper");
        if (!root || !slot) return null;
        let owner = null;
        for (const title of sectionTitles(root)) {
            if (title.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING) owner = title;
            else break;
        }
        return isFlowchartTitle(owner) ? owner : null;
    }

    // Only an empty chapter-level box can be removed. Inline flowchart blocks
    // and galleries keep their own placeholders.
    function canRemoveEmptySlot(slot) {
        if (!slot || !canModifyDocument()) return false;
        if (slot.closest("[data-inline-flowchart], .image-gallery") || slot.classList.contains("gallery-slot")) return false;
        if (imageSource(slotImage(slot))) return false;
        if (slot.matches("[data-comment-source]") || slot.querySelector(".comment-anchor, [data-comment-source]")) return false;
        return Boolean(owningFlowchartTitle(slot));
    }

    function removeEmptySlot(slot) {
        if (!canRemoveEmptySlot(slot)) return false;
        const title = owningFlowchartTitle(slot);
        window.pushUndo?.();
        const parent = slot.parentElement;
        pendingWrites.delete(slot.getAttribute(SLOT_ATTRIBUTE));
        slot.remove();
        title.setAttribute(SLOT_REMOVED_ATTRIBUTE, "true");
        (parent || title).dispatchEvent(new Event("input", { bubbles: true }));
        window.paginationV32?.schedule?.("flowchart-slot-removed", 80);
        window.showToast?.("已移除空白流程图框，可按撤销恢复");
        return true;
    }

    function updateEmptyState(slot) {
        const empty = !imageSource(slotImage(slot));
        if (slot.classList.contains("gallery-slot")) {
            slot.classList.toggle("has-img", !empty);
            const legacy = slot.querySelector(".slot-placeholder");
            if (legacy && legacy.style.display !== "none") legacy.style.display = "none";
        }
        const next = String(empty);
        if (slot.dataset.flowchartEmptyState !== next) slot.dataset.flowchartEmptyState = next;
        let placeholder = slot.querySelector("[data-flowchart-empty]");
        if (!empty) {
            delete slot.dataset.flowchartCleared;
            placeholder?.remove();
            return;
        }
        if (placeholder) return;
        placeholder = document.createElement("div");
        placeholder.setAttribute("data-flowchart-empty", "true");
        placeholder.setAttribute(CONTROL_ATTRIBUTE, "true");
        placeholder.className = "no-print";
        placeholder.setAttribute("contenteditable", "false");
        placeholder.innerHTML = '<button type="button" data-flowchart-upload="true">上传流程图图片</button><small>点击此区域后，可按 Ctrl+V / ⌘V 粘贴图片</small>' +
            (canRemoveEmptySlot(slot)
                ? '<button type="button" data-flowchart-remove-empty="true" title="不需要这个流程图框时，可以移除（可撤销）" style="margin-left:8px;font-size:12px;color:#64748b;background:transparent;border:1px solid #cbd5e1;border-radius:4px;padding:2px 8px;cursor:pointer;">移除空白框</button>'
                : "");
        slot.appendChild(placeholder);
    }

    function sectionNodes(title) {
        const nodes = [];
        for (let node = title.nextElementSibling; node; node = node.nextElementSibling) {
            if (node.matches("h2.section-title") || node.querySelector("h2.section-title")) break;
            nodes.push(node);
        }
        return nodes;
    }

    function sectionTitles(root) {
        return Array.from(root.querySelectorAll("h2.section-title")).filter(title =>
            title.hasAttribute("data-module-key") || !/^[（(]承接上页[）)]$/.test(title.textContent.replace(/\s+/g, ""))
        );
    }

    function sectionMatches(title, selector) {
        const root = document.getElementById("document-wrapper");
        const titles = sectionTitles(root);
        const nextTitle = titles.find(candidate =>
            title.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING
        );
        // A chapter can continue on another physical page. Follow document order,
        // rather than treating a title's current page as the complete chapter.
        const owner = hasAmbiguousOwner(title) ? "" : title.dataset.flowchartSectionId;
        return Array.from(root.querySelectorAll(selector)).filter(node => {
            const key = node.closest("[data-flowchart-appendix-for]")?.dataset.flowchartAppendixFor;
            if (key) {
                // A user may add a real chapter after the figure on this sheet.
                // The explicit appendix owns only the portion before that chapter.
                const afterHeading = titles.some(heading =>
                    heading.closest("[data-flowchart-appendix-for]")?.dataset.flowchartAppendixFor === key &&
                    (heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
                );
                if (!afterHeading) return !!owner && key === owner;
            }
            return (title.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                (!nextTitle || (nextTitle.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING));
        });
    }

    function isFlowchartTitle(title) {
        return title?.matches("h2.section-title") &&
            (title.dataset.moduleKey === "flowchart-title" || /^flex-flowchart-section(?:-|$)/.test(title.dataset.moduleKey || ""));
    }

    function hasAmbiguousOwner(title) {
        const key = title.dataset.flowchartSectionId;
        return !!key && title.closest("#document-wrapper").querySelectorAll(
            `h2.section-title[data-flowchart-section-id="${CSS.escape(key)}"]`
        ).length !== 1;
    }

    function ensureAppendixOwner(title) {
        if (!canModifyDocument() || !isFlowchartTitle(title) || !title.closest("#document-wrapper") || hasAmbiguousOwner(title)) return "";
        if (!title.dataset.flowchartSectionId) title.dataset.flowchartSectionId = newIdentity();
        return title.dataset.flowchartSectionId;
    }

    function isRemovableEmptySlot(slot) {
        if (imageSource(slotImage(slot)) || slot.matches("[data-comment-source]") ||
            slot.querySelector(".comment-anchor, [data-comment-source], a[name], a[id]")) return false;
        const probe = slot.cloneNode(true);
        probe.querySelectorAll(".no-print, [data-flowchart-runtime-control], [data-flowchart-empty], #flowchart-text, .slot-placeholder, .resize-handle, .move-handle, .rotate-handle, .delete-handle").forEach(el => el.remove());
        return !probe.textContent.trim() && !probe.querySelector("img[src]:not([src='']), table, video, canvas, object, svg");
    }

    function findAppendixCandidate(title, action) {
        const root = title?.closest?.("#document-wrapper");
        if (!root || !isFlowchartTitle(title) || !canModifyDocument() || isPrinting() ||
            window.isFixedModuleElement?.(title) || hasAmbiguousOwner(title) || title.closest("[data-flowchart-appendix-for]")) return null;
        const slots = sectionMatches(title, `[${SLOT_ATTRIBUTE}]`);
        if (slots.length !== 1 || slots[0].closest("[data-flowchart-appendix-for]")) return null;
        const slot = slots[0], image = slotImage(slot);
        if (action === "split-image") return {title, ownerTitle: title, slot, image, emptySlots: []};
        if (action !== "attach-previous" || !imageSource(image)) return null;
        // Only an explicitly selected, still-default standalone chart title may
        // be removed. A renamed chapter or a reviewed title is meaningful content.
        if (!/^flex-flowchart-section(?:-|$)/.test(title.dataset.moduleKey) ||
            title.matches("[data-comment-source], [data-manual-section-num]") ||
            title.querySelector(".comment-anchor, [data-comment-source], a, img, [data-manual-section-num]")) return null;
        const titleCopy = title.cloneNode(true);
        titleCopy.querySelectorAll(".section-num, .section-actions, .no-print").forEach(el => el.remove());
        if (titleCopy.textContent.trim() !== "流程图模块" || titleCopy.querySelector("br, svg, canvas, video, object")) return null;
        const headings = sectionTitles(root);
        const ownerTitle = headings[headings.indexOf(title) - 1];
        if (!isFlowchartTitle(ownerTitle) || window.isFixedModuleElement?.(ownerTitle) || hasAmbiguousOwner(ownerTitle)) return null;
        const emptySlots = sectionMatches(ownerTitle, `[${SLOT_ATTRIBUTE}]`);
        if (emptySlots.length > 1 ||
            emptySlots.some(el => el.closest("[data-flowchart-appendix-for]") || !isRemovableEmptySlot(el))) return null;
        return {title, ownerTitle, slot, image, emptySlots};
    }

    function fitOversizedSlot(slot) {
        if (document.body.classList.contains("v34-flowchart-transforming")) return false;
        const image = slotImage(slot);
        if (!imageSource(image)) return false;
        const managed = layoutTarget(image);
        if (managed?.hasAttribute("data-flowchart-layout-managed")) {
            if (document.documentElement.dataset.paginationState !== "ready") return false;
            const ownerPage = slot.closest(".a4-page,.a4-page-landscape"), paper = layoutBounds(image, true);
            // normalize() temporarily joins many physical pages into one long root.
            // Never interpret that intermediate off-paper slot as a 1px canvas.
            if (!ownerPage || ownerPage.scrollHeight > ownerPage.clientHeight + 2 || !paper || paper.height < 30) return false;
            const before = managed.getAttribute("style") + slot.getAttribute("style");
            preserveLayoutSpace(image);
            constrainLayout(image, readLayout(image));
            return before !== managed.getAttribute("style") + slot.getAttribute("style");
        }
        const page = slot.closest(".a4-page, .a4-page-landscape");
        const cell = page?.querySelector(":scope > .print-table > tbody > tr > td");
        const target = slot.querySelector("#transform-wrapper") || image;
        if (!imageSource(image) || !cell || !target?.offsetHeight || !page.offsetHeight) return false;
        const pageRect = page.getBoundingClientRect();
        const zoom = pageRect.height / page.offsetHeight;
        if (!Number.isFinite(zoom) || zoom <= 0) return false;
        const paddingBottom = parseFloat(getComputedStyle(page).paddingBottom) || 0;
        // Use a whole page, never the space remaining below preceding content.
        // An atomic image moves to a continuation page before it is scaled.
        const start = page.dataset.flowchartOrientationId ? Math.max(cell.getBoundingClientRect().top, slot.getBoundingClientRect().top) : cell.getBoundingClientRect().top;
        const available = (pageRect.bottom - start) / zoom - paddingBottom;
        const slotStyle = getComputedStyle(slot);
        const overhead = Math.max(0, slot.offsetHeight - target.offsetHeight) +
            (parseFloat(slotStyle.marginTop) || 0) + (parseFloat(slotStyle.marginBottom) || 0);
        const limit = Math.floor(available - overhead - 24);
        const height = target.offsetHeight;
        if (limit < 100 || height <= limit + 1) return false;
        const width = target.offsetWidth;
        if (!width) return false;
        target.style.width = `${Math.round(width * limit / height * 100) / 100}px`;
        target.style.height = `${limit}px`;
        return true;
    }

    // Runs inside the caller's already-recorded orientation transaction. Unlike
    // a generic resize this only considers explicitly isolated flowchart pages.
    function isPrinting() {
        return !!window.__v34PrintActive || !!window.paginationV32?.isPrinting?.() || !!window.matchMedia?.("print").matches;
    }

    function fitOrientationPages(pages) {
        if (isPrinting() || !canModifyDocument()) return false;
        let changed = false;
        for (const page of pages || []) {
            if (!page?.isConnected || (!page.dataset.flowchartOrientationId && !page.dataset.flowchartAppendixFor)) continue;
            for (const slot of page.querySelectorAll(`[${SLOT_ATTRIBUTE}]`)) {
                const image = slotImage(slot), target = layoutTarget(image), bounds = image && layoutBounds(image, true);
                if (!imageSource(image) || !target || !bounds || bounds.height < 100) continue;
                const before = target.getAttribute("style") + slot.getAttribute("style");
                if (target.hasAttribute("data-flowchart-layout-managed")) {
                    preserveLayoutSpace(image);
                    constrainLayout(image, readLayout(image));
                } else {
                    const width = target.offsetWidth, height = target.offsetHeight;
                    const overhead = Math.max(0, slot.offsetHeight - height) + (parseFloat(getComputedStyle(slot).marginBottom) || 0) + 8;
                    const safeHeight = bounds.height - overhead;
                    if (width > 0 && height > 0 && safeHeight >= 100) {
                        const factor = Math.min(1, bounds.width / width, safeHeight / height);
                        if (factor < 0.9999) { target.style.width = `${Math.floor(width * factor * 100) / 100}px`; target.style.height = `${Math.floor(height * factor * 100) / 100}px`; }
                    }
                }
                changed = before !== target.getAttribute("style") + slot.getAttribute("style") || changed;
                break; // Only the first diagram must stay with the chapter title.
            }
        }
        return changed;
    }

    function hydrateSlots() {
        if (hydrating || isPrinting()) return;
        const root = document.getElementById("document-wrapper");
        if (!root) return;
        hydrating = true;
        let fitted = false;
        try {
            // Older inline modules were saved as ordinary rich blocks with this template prompt.
            root.querySelectorAll(".rich-block:not([data-inline-flowchart]) .rich-text-content > strong:first-child").forEach(label => {
                if (label.textContent !== "流程图模块" ||
                    !label.parentElement.textContent.startsWith("流程图模块在下方点击“插入图片”可添加流程图，也可以继续输入说明内容。")) return;
                label.closest(".rich-block").setAttribute("data-inline-flowchart", "true");
            });
            root.querySelectorAll("[data-inline-flowchart] > div > .rich-content-area").forEach(area => {
                area.querySelectorAll(".gallery-slot").forEach(markSlot);
                area.querySelectorAll("img").forEach(image => {
                    if (slotForImage(image) || image.closest("table")) return;
                    const slot = markSlot(document.createElement("div"));
                    image.before(slot);
                    slot.appendChild(image);
                });
                if (!area.querySelector(`[${SLOT_ATTRIBUTE}], .image-gallery`)) area.appendChild(markSlot(document.createElement("div")));
            });
            const titles = Array.from(root.querySelectorAll("h2.section-title")).filter((title) =>
                title.dataset.moduleKey === "flowchart-title" ||
                /^flex-flowchart-section/.test(title.dataset.moduleKey || "")
            );
            titles.forEach((title) => {
                const nodes = sectionNodes(title);
                // Legacy Word-import galleries inside this chapter share the same
                // destination identity and faithful upload path, without wrapping.
                sectionMatches(title, ".gallery-slot").forEach(markSlot);
                sectionMatches(title, "img").forEach((image) => {
                        if (image.closest(".logo-zone, .page-header, .gallery-slot") || slotForImage(image)) return;
                        const nativeZone = image.closest(".upload-zone");
                        if (image.id === "flowchart-preview" && nativeZone) {
                            markSlot(nativeZone);
                            return;
                        }
                        const slot = markSlot(document.createElement("div"));
                        image.before(slot);
                        slot.appendChild(image);
                });
                sectionMatches(title, ".upload-zone").forEach((zone) => {
                    if (zone.querySelector("#transform-wrapper")) markSlot(zone);
                });
                const hasSlot = sectionMatches(title, `[${SLOT_ATTRIBUTE}]`).length > 0;
                const hasGallery = sectionMatches(title, ".image-gallery").length > 0;
                if (!hasSlot && !hasGallery && title.getAttribute(SLOT_REMOVED_ATTRIBUTE) !== "true") {
                    const slot = markSlot(document.createElement("div"));
                    (nodes[nodes.length - 1] || title).after(slot);
                }
            });
            const seenIds = new Set();
            root.querySelectorAll(`[${SLOT_ATTRIBUTE}]`).forEach((slot) => {
                markSlot(slot);
                const id = slot.getAttribute(SLOT_ATTRIBUTE);
                if (seenIds.has(id)) {
                    // A pasted copy is a new destination; invalidate any ambiguous pending write.
                    pendingWrites.delete(id);
                    slot.setAttribute(SLOT_ATTRIBUTE, newIdentity());
                }
                seenIds.add(slot.getAttribute(SLOT_ATTRIBUTE));
                // The native placeholder is superseded by the shared, paste-capable empty UI.
                const oldText = slot.querySelector("#flowchart-text");
                if (oldText && oldText.style.display !== "none") oldText.style.display = "none";
                updateEmptyState(slot);
                fitted = fitOversizedSlot(slot) || fitted;
            });
            document.body.classList.toggle("editor-flowchart-readonly", !canModifyDocument());
        } finally {
            hydrating = false;
        }
        if (fitted) window.paginationV32?.schedule?.("flowchart-page-fit", 80);
    }

    function scheduleHydrate() {
        if (hydratePending || isPrinting()) return;
        hydratePending = true;
        queueMicrotask(() => {
            hydratePending = false;
            if (isPrinting()) return;
            hydrateSlots();
            hydrateFlowchartControls();
            hydrateUploadTriggers();
        });
    }

    function signalChange(slot, reason) {
        updateEmptyState(slot);
        window.editorImageTools?.refresh?.();
        slot.dispatchEvent(new Event("input", { bubbles: true }));
        window.paginationV32?.schedule?.(reason, 80);
    }

    function clearImage(image) {
        const slot = slotForImage(image);
        if (!slot || !canModifyDocument() || !imageSource(image)) return false;
        window.pushUndo?.();
        const id = slot.getAttribute(SLOT_ATTRIBUTE);
        pendingWrites.delete(id);
        const wrapper = image.closest("#transform-wrapper");
        if (wrapper) {
            image.removeAttribute("src");
            wrapper.classList.add("hidden");
            wrapper.classList.remove("inline-block");
            wrapper.style.width = "";
            wrapper.style.height = "";
            wrapper.dataset.tx = "0";
            wrapper.dataset.ty = "0";
            wrapper.dataset.angle = "0";
            wrapper.style.transform = "translate(0px, 0px) rotate(0deg)";
            delete wrapper.dataset.flowchartLayoutManaged;
            slot.classList.remove("has-image");
        } else {
            image.remove();
        }
        if (slot.hasAttribute("data-flowchart-layout-canvas")) {
            slot.style.minHeight = slot.dataset.flowchartOriginalMinHeight || "";
            delete slot.dataset.flowchartOriginalMinHeight;
            delete slot.dataset.flowchartLayoutCanvas;
        }
        window.editorImageTools?.clear?.();
        activeSlotId = id;
        slot.dataset.flowchartCleared = "true";
        const page = slot.closest(".a4-page,.a4-page-landscape");
        const group = !page?.dataset.flowchartAppendixFor && page?.dataset.flowchartOrientationId;
        const title = group && document.querySelector(`#document-wrapper h2.section-title[data-flowchart-orientation-id="${CSS.escape(group)}"]`);
        if (title && !sectionMatches(title, `[${SLOT_ATTRIBUTE}]`).some(item => imageSource(slotImage(item)))) {
            window.paginationV32?.releaseFlowchartSectionOrientation?.(title);
        }
        signalChange(slot, "flowchart-delete");
        slot.focus({ preventScroll: true });
        return true;
    }

    function beginWrite(slot) {
        const id = slot?.getAttribute(SLOT_ATTRIBUTE);
        if (!id || !canModifyDocument()) return null;
        const token = { id, generation: documentGeneration, source: imageSource(slotImage(slot)) };
        pendingWrites.set(id, token);
        return token;
    }

    function resolveWrite(token) {
        if (!token || pendingWrites.get(token.id) !== token || token.generation !== documentGeneration || !canModifyDocument()) return null;
        const slot = liveSlot(token.id);
        return slot && imageSource(slotImage(slot)) === token.source ? slot : null;
    }

    function writeFile(token, file) {
        if (!file) {
            window.showToast?.("请选择图片文件");
            return false;
        }
        if (!resolveWrite(token)) return false;
        faithfulImage(file).then((dataUrl) => {
            const slot = resolveWrite(token);
            if (!slot) {
                window.showToast?.("原图片位置已变化，请重新选择图片后操作");
                return;
            }
            if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
                pendingWrites.delete(token.id);
                window.showToast?.("图片处理失败，请重新选择图片");
                return;
            }
            pendingWrites.delete(token.id);
            window.pushUndo?.();
            let image = slotImage(slot);
            const wrapper = slot.querySelector("#transform-wrapper");
            if (!image) {
                image = document.createElement("img");
                image.alt = "流程图";
                if (slot.classList.contains("gallery-slot")) image.style.width = "100%";
                else image.style.maxWidth = "100%";
                image.style.height = "auto";
                slot.prepend(image);
            }
            if (wrapper) {
                image.addEventListener("load", () => {
                    if (!image.isConnected) return;
                    if (!wrapper.style.width) {
                        const style = getComputedStyle(slot);
                        const available = slot.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
                        const width = Math.min(700, Math.max(1, available), Math.max(1, image.naturalWidth || 400));
                        wrapper.style.width = `${width}px`;
                        wrapper.style.height = `${Math.round(width * (image.naturalHeight || 225) / (image.naturalWidth || 400))}px`;
                    }
                    window.paginationV32?.schedule?.("flowchart-image-load", 80);
                }, { once: true });
                wrapper.classList.remove("hidden");
                wrapper.classList.add("inline-block");
                slot.classList.add("has-image");
            }
            image.src = dataUrl;
            activeSlotId = token.id;
            signalChange(slot, "flowchart-upload");
        }).catch((error) => {
            if (pendingWrites.get(token.id) !== token) return;
            pendingWrites.delete(token.id);
            window.showToast?.(error.message || "图片处理失败，原流程图未改变");
        });
        return true;
    }

    function replaceImage(image, file) {
        const slot = slotForImage(image);
        return slot ? writeFile(beginWrite(slot), file) : false;
    }

    function openFlowchartPicker(trigger) {
        if (!canModifyDocument()) return;
        hydrateSlots();
        const slot = trigger?.closest?.(`[${SLOT_ATTRIBUTE}]`) || liveSlot(activeSlotId);
        const token = beginWrite(slot);
        if (!token) return;
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.hidden = true;
        input.setAttribute("data-editor-image-ui", "file-picker");
        input.addEventListener("change", () => {
            const file = input.files?.[0];
            input.remove();
            if (file) writeFile(token, file);
            else if (pendingWrites.get(token.id) === token) pendingWrites.delete(token.id);
        }, { once: true });
        input.addEventListener("cancel", () => {
            input.remove();
            if (pendingWrites.get(token.id) === token) pendingWrites.delete(token.id);
        }, { once: true });
        document.body.appendChild(input);
        input.click();
    }

    function hydrateUploadTriggers(root = document) {
        const zones = [];
        if (root instanceof Element && root.matches(".upload-zone")) zones.push(root);
        root.querySelectorAll?.("[data-module-key='flowchart-shell'] .upload-zone").forEach((zone) => zones.push(zone));
        zones.forEach((zone) => {
            zone.classList.add("relative");
            const overlay = zone.querySelector(".upload-click-overlay");
            if (overlay) {
                overlay.classList.add("no-print");
                overlay.setAttribute("contenteditable", "false");
                overlay.removeAttribute("onclick");
            }
            const button = zone.querySelector(".flowchart-upload-btn");
            if (button) {
                button.classList.add("no-print");
                button.setAttribute("contenteditable", "false");
                button.removeAttribute("onclick");
            }
        });
        return zones.length;
    }

    function handleControlClick(event) {
        const removeEmpty = event.target.closest?.("[data-flowchart-remove-empty]");
        if (removeEmpty) {
            event.preventDefault();
            event.stopPropagation();
            removeEmptySlot(removeEmpty.closest(`[${SLOT_ATTRIBUTE}]`));
            return;
        }
        const uploadTrigger = event.target.closest?.("[data-flowchart-upload], .upload-click-overlay, .flowchart-upload-btn");
        if (uploadTrigger) {
            event.preventDefault();
            event.stopPropagation();
            openFlowchartPicker(uploadTrigger);
            return;
        }
        const emptyGallery = event.target.closest?.(`.gallery-slot[${SLOT_ATTRIBUTE}][data-flowchart-empty-state="true"]`);
        if (emptyGallery && !event.target.closest("button,.slot-actions,.slot-resize")) {
            // A tap selects this paste destination. The upload button still opens the file chooser.
            event.stopPropagation();
            emptyGallery.focus({ preventScroll: true });
            return;
        }
        const control = event.target.closest?.(`[${CONTROL_ATTRIBUTE}]`);
        if (!control) return;
        const wrapper = control.closest("#transform-wrapper");
        const action = control.dataset.flowchartControl;
        if (action === "preview") {
            event.preventDefault();
            event.stopPropagation();
            previewFlowchart(wrapper);
            return;
        }
        if (action === "delete" && canModifyDocument()) {
            event.preventDefault();
            event.stopPropagation();
            clearImage(wrapper?.querySelector("img"));
        }
        if (action === "replace") {
            event.preventDefault();
            event.stopPropagation();
            openFlowchartPicker(control);
        }
    }

    function pasteDestinations(target) {
        if (!target?.closest || target.closest("input,textarea,select,[role='dialog']")) return [];
        const slot = target.closest(`[${SLOT_ATTRIBUTE}]`);
        if (slot) return [slot];
        if (target.closest('[data-editor-image-ui="selection"]')) {
            const selected = slotForImage(window.editorImageTools?.getSelectedImage?.());
            return selected ? [selected] : [];
        }
        const title = target.closest("h2.section-title");
        if (title && (title.dataset.moduleKey === "flowchart-title" || /^flex-flowchart-section(?:-|$)/.test(title.dataset.moduleKey || ""))) {
            return sectionMatches(title, `[${SLOT_ATTRIBUTE}]`);
        }
        const inline = target.closest('[data-inline-flowchart]');
        return inline?.contains(target.closest(".rich-text-content")) ?
            Array.from(inline.querySelectorAll(":scope > div > .rich-content-area [data-flowchart-slot-id]")) : [];
    }

    function clipboardImage(data) {
        const file = Array.from(data?.items || []).find(item => item.kind === "file" && item.type.startsWith("image/"))?.getAsFile() ||
            Array.from(data?.files || []).find(item => item.type.startsWith("image/"));
        if (file) return file;
        const html = data?.getData("text/html");
        if (!html || !/data:image\//i.test(html)) return null;
        // Parse in an inert template. Only accept a single embedded picture with no accompanying text.
        const fragment = document.createElement("template");
        fragment.innerHTML = html;
        const images = fragment.content.querySelectorAll("img");
        if (images.length !== 1 || fragment.content.textContent.trim() || fragment.content.querySelector("table,script,style")) return null;
        const src = images[0].getAttribute("src") || "";
        const match = /^data:(image\/[\w.+-]+);base64,/i.exec(src);
        if (!match) return null;
        const encoded = src.slice(match[0].length).replace(/\s/g, "");
        if (encoded.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw new Error("流程图图片须小于 10 MiB");
        const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
        return new Blob([bytes], { type: match[1] });
    }

    function handleSlotPaste(event) {
        if (event.defaultPrevented || window.editorImageTools?.state?.().previewOpen) return;
        const slots = pasteDestinations(event.target === document.body ? document.activeElement : event.target);
        if (!slots.length || !slots[0].closest("#document-wrapper")) return;
        let file;
        try {
            file = clipboardImage(event.clipboardData);
        } catch (error) {
            event.preventDefault();
            event.stopImmediatePropagation();
            window.showToast?.(error.message || "无法读取剪贴板图片");
            return;
        }
        if (!file) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!canModifyDocument()) return;
        if (slots.length > 1) window.showToast?.("请先点击要粘贴图片的图位，再粘贴");
        else writeFile(beginWrite(slots[0]), file);
    }

    function handleSlotKeydown(event) {
        if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || window.editorImageTools?.state?.().previewOpen) return;
        const slot = event.target.closest?.(`[${SLOT_ATTRIBUTE}]`);
        if (!slot || event.target.closest("input,textarea,select") || event.target.isContentEditable || !canModifyDocument()) return;
        if (event.key === "Enter" && slot.dataset.flowchartEmptyState === "true") {
            event.preventDefault();
            openFlowchartPicker(slot);
        }
        if ((event.key === "Delete" || event.key === "Backspace") && slot.dataset.flowchartEmptyState === "true" && canRemoveEmptySlot(slot)) {
            event.preventDefault();
            event.stopPropagation();
            removeEmptySlot(slot);
            return;
        }
        if ((event.key === "Delete" || event.key === "Backspace") && slot.querySelector("#transform-wrapper")) {
            event.preventDefault();
            event.stopPropagation();
            clearImage(slotImage(slot));
        }
    }

    function installLifecycleHooks() {
        const originalGalleryPicker = window.galleryPickFile;
        const originalGalleryLoader = window._loadImageIntoSlot;
        const originalGalleryRemove = window.galleryRemoveSlot;
        const flowGallery = (slot) => {
            if (!slot?.closest("#document-wrapper")) return false;
            if (slot.hasAttribute(SLOT_ATTRIBUTE)) return true;
            const titles = Array.from(document.querySelectorAll("#document-wrapper h2.section-title")).filter(title =>
                title.dataset.moduleKey === "flowchart-title" || /^flex-flowchart-section/.test(title.dataset.moduleKey || ""));
            if (!titles.some(title => sectionMatches(title, ".gallery-slot").includes(slot))) return false;
            markSlot(slot); updateEmptyState(slot);
            return true;
        };
        if (typeof originalGalleryPicker === "function") window.galleryPickFile = function (id) {
            const slots = Array.from(document.querySelectorAll("#document-wrapper .gallery-slot")).filter(slot => slot.dataset.sid === id);
            if (slots.length === 1 && flowGallery(slots[0])) return openFlowchartPicker(slots[0]);
            return originalGalleryPicker.apply(this, arguments);
        };
        if (typeof originalGalleryLoader === "function") window._loadImageIntoSlot = function (slot, file) {
            if (flowGallery(slot)) return writeFile(beginWrite(slot), file);
            return originalGalleryLoader.apply(this, arguments);
        };
        if (typeof originalGalleryRemove === "function") window.galleryRemoveSlot = function (id) {
            const slots = Array.from(document.querySelectorAll("#document-wrapper .gallery-slot")).filter(slot => slot.dataset.sid === id);
            if (slots.length === 1 && flowGallery(slots[0])) return clearImage(slotImage(slots[0]));
            return originalGalleryRemove.apply(this, arguments);
        };
        ["undo", "redo", "restoreAndUpgrade"].forEach((name) => {
            const original = window[name];
            if (typeof original !== "function" || original.flowchartSlots === VERSION) return;
            const wrapped = function (...args) {
                layoutSession = null;
                document.body.classList.remove("v34-flowchart-transforming");
                documentGeneration += 1;
                pendingWrites.clear();
                const result = original.apply(this, args);
                scheduleHydrate();
                return result;
            };
            wrapped.flowchartSlots = VERSION;
            window[name] = wrapped;
        });
        window.deleteFlowchart = (event) => {
            event?.stopPropagation?.();
            const slot = event?.target?.closest?.(`[${SLOT_ATTRIBUTE}]`) || liveSlot(activeSlotId);
            return clearImage(slotImage(slot));
        };
        window.fixFlowchartState = () => {
            hydrateSlots();
            document.querySelectorAll(SLOT_SELECTOR).forEach((slot) => {
                const wrapper = slot.querySelector("#transform-wrapper");
                if (!wrapper) return;
                const hasImage = Boolean(imageSource(slotImage(slot)));
                wrapper.classList.toggle("hidden", !hasImage);
                wrapper.classList.toggle("inline-block", hasImage);
                slot.classList.toggle("has-image", hasImage);
                updateEmptyState(slot);
            });
        };
    }

    function init() {
        injectStyles();
        hydrateSlots();
        hydrateFlowchartControls();
        hydrateUploadTriggers();
        installLifecycleHooks();
        document.addEventListener("click", handleControlClick, true);
        document.addEventListener("pointerdown", (event) => {
            const handle = event.target.closest?.(".move-handle,.rotate-handle,.resize-handle,.gallery-slot .move-btn,.gallery-slot .slot-resize");
            const image = handle?.closest("#transform-wrapper,.gallery-slot")?.querySelector("img");
            if (!handle) {
                const direct = event.target.closest?.("img");
                if (slotForImage(direct) && beginLayoutGesture(direct, "move", event)) {
                    activeSlotId = slotForImage(direct).getAttribute(SLOT_ATTRIBUTE);
                    window.editorImageTools?.select?.(direct);
                }
                return;
            }
            if (!slotForImage(image) || !canModifyDocument() || event.button !== 0) return;
            event.preventDefault(); event.stopImmediatePropagation();
            const kind = handle.classList.contains("move-handle") || handle.classList.contains("move-btn") ? "move" : handle.classList.contains("rotate-handle") ? "rotate" : "resize";
            const direction = handle.closest("#transform-wrapper") ? handle.classList.contains("resize-b") ? "native-b" : handle.classList.contains("resize-r") ? "native-r" : "native-br" : "se";
            beginLayoutGesture(image, kind, event, direction);
        }, true);
        // Legacy HTML mouse handlers must never run alongside the unified path.
        document.addEventListener("mousedown", (event) => {
            const handle = event.target.closest?.(".move-handle,.rotate-handle,.resize-handle,.gallery-slot .move-btn,.gallery-slot .slot-resize");
            const image = handle?.closest("#transform-wrapper,.gallery-slot")?.querySelector("img");
            if (slotForImage(image)) { event.preventDefault(); event.stopImmediatePropagation(); }
        }, true);
        document.addEventListener("pointermove", updateLayoutGesture, true);
        document.addEventListener("pointerup", endLayoutGesture, true);
        document.addEventListener("pointercancel", endLayoutGesture, true);
        window.addEventListener("blur", endLayoutGesture);
        document.addEventListener("visibilitychange", () => { if (document.hidden) endLayoutGesture(); });
        document.addEventListener("click", (event) => {
            const slot = event.target.closest?.(`[${SLOT_ATTRIBUTE}]`);
            if (!slot) return;
            activeSlotId = slot.getAttribute(SLOT_ATTRIBUTE);
            const selectedImage = window.editorImageTools?.getSelectedImage?.();
            if (selectedImage && selectedImage === slotImage(slot)) return;
            if (!event.target.closest("button") && (!imageSource(slotImage(slot)) || slot.querySelector("#transform-wrapper"))) slot.focus({ preventScroll: true });
        });
        window.addEventListener("paste", handleSlotPaste, true);
        document.addEventListener("keydown", handleSlotKeydown, true);
        document.addEventListener("pagination-v2:complete", () => {
            scheduleHydrate();
        });
        document.addEventListener("editor-document-ready", scheduleHydrate);
        document.addEventListener("editor-print-ended", scheduleHydrate);
        document.addEventListener("load", (event) => {
            if (event.target.tagName === "IMG" && slotForImage(event.target)) scheduleHydrate();
        }, true);
        new MutationObserver((mutations) => {
            if (mutations.some((mutation) => mutation.addedNodes.length)) {
                scheduleHydrate();
            }
        }).observe(document.getElementById("document-wrapper") || document.body, { childList: true, subtree: true });
        window.openFlowchartPicker = openFlowchartPicker;
        window.hydrateFlowchartControls = hydrateFlowchartControls;
        window.flowchartV34 = {
            version: VERSION,
            hydrate: hydrateFlowchartControls,
            hydrateUploads: hydrateUploadTriggers,
            hydrateSlots,
            slotForImage,
            clearImage,
            replaceImage,
            layoutTarget,
            layoutInfo,
            layoutCommand,
            fitOrientationPages,
            findAppendixCandidate,
            ensureAppendixOwner,
            beginLayoutGesture,
            endLayoutGesture,
            faithfulImage,
            openPicker: openFlowchartPicker,
            preview: previewFlowchart,
            state: () => ({
                wrappers: document.querySelectorAll(WRAPPER_SELECTOR).length,
                controls: document.querySelectorAll(`${WRAPPER_SELECTOR} > [${CONTROL_ATTRIBUTE}]`).length,
                slots: document.querySelectorAll(SLOT_SELECTOR).length,
                canModify: canModifyDocument(),
            }),
        };
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
    else init();
})();
