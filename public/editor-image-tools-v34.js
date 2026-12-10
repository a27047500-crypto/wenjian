(() => {
    "use strict";

    const VERSION = "20261016-flowchart-layout-v1";
    const ROOT_SELECTOR = "#document-wrapper";
    const UI_ATTRIBUTE = "data-editor-image-ui";
    const IMAGE_ID_ATTRIBUTE = "data-editor-image-id";
    const MIN_WIDTH_PERCENT = 10;
    const MAX_WIDTH_PERCENT = 100;

    let selectedImage = null;
    let selectedImageId = null;
    let selectedTarget = null;
    let selectionLayer = null;
    let toolbar = null;
    let widthInput = null;
    let preview = null;
    let previewImage = null;
    let previewScaleLabel = null;
    let previewScale = 1;
    let previewMode = "fit";
    let previewPanX = 0;
    let previewPanY = 0;
    let previewDrag = null;
    let resizeSession = null;
    let positionFrame = 0;
    let imageIdSequence = 0;
    let replacementSequence = 0;
    const pendingReplacements = new Map();

    function injectStyles() {
        if (document.getElementById("editor-image-tools-v34-style")) return;
        const style = document.createElement("style");
        style.id = "editor-image-tools-v34-style";
        style.textContent = `
            .editor-image-selectable { cursor: zoom-in; }
            body:not(.editor-image-readonly) .editor-image-selectable { cursor: default; }
            .editor-image-selection {
                position: fixed; z-index: 420; display: none; pointer-events: none;
                border: 2px solid #2563eb; background: transparent; outline: none;
                box-shadow: 0 0 0 1px rgba(255,255,255,.9);
            }
            .editor-image-selection.is-visible { display: block; }
            .editor-image-handle {
                position: absolute; width: 10px; height: 10px; border: 1px solid #1d4ed8;
                background: #fff; pointer-events: auto; box-sizing: border-box;
            }
            .editor-image-handle[data-direction="nw"] { left: -6px; top: -6px; cursor: nwse-resize; }
            .editor-image-handle[data-direction="ne"] { right: -6px; top: -6px; cursor: nesw-resize; }
            .editor-image-handle[data-direction="sw"] { left: -6px; bottom: -6px; cursor: nesw-resize; }
            .editor-image-handle[data-direction="se"] { right: -6px; bottom: -6px; cursor: nwse-resize; }
            .editor-image-handle[data-direction="w"] { left: -6px; top: calc(50% - 5px); cursor: ew-resize; }
            .editor-image-handle[data-direction="e"] { right: -6px; top: calc(50% - 5px); cursor: ew-resize; }
            .editor-image-toolbar {
                position: fixed; z-index: 425; display: none; align-items: center; gap: 2px;
                height: 38px; padding: 3px 5px; border: 1px solid #b8c0cc; border-radius: 4px;
                background: #fff; color: #202124; box-shadow: 0 4px 14px rgba(15,23,42,.16);
                font: 13px/1 var(--file-platform-font-prefix,) "PingFang SC","Microsoft YaHei",sans-serif;
            }
            .editor-image-toolbar.is-visible { display: flex; }
            .editor-image-toolbar button {
                width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
                border: 1px solid transparent; border-radius: 3px; background: transparent; color: #283548;
                font: 600 13px/1 var(--file-platform-font-prefix,) "PingFang SC","Microsoft YaHei",sans-serif; cursor: pointer;
            }
            .editor-image-toolbar button:hover { background: #eef3f8; border-color: #d7dde6; }
            .editor-image-toolbar button.danger { color: #c62828; }
            .editor-image-toolbar button.danger:hover { background: #fff1f1; border-color: #f1c2c2; }
            .editor-image-toolbar .editor-image-separator { width: 1px; height: 22px; margin: 0 3px; background: #d9dee7; }
            .editor-image-width-control { height: 30px; display: inline-flex; align-items: center; gap: 4px; padding: 0 5px; color: #475569; white-space: nowrap; }
            .editor-image-width-control input {
                width: 48px; height: 26px; padding: 0 4px; border: 1px solid #b8c0cc; border-radius: 3px;
                background: #fff; color: #1f2937; text-align: right; font: inherit;
            }
            .editor-image-preview {
                position: fixed; inset: 0; z-index: 1000; display: none; flex-direction: column;
                background: rgba(13,18,26,.94); color: #fff; font-family: var(--file-platform-font-prefix,) "PingFang SC","Microsoft YaHei",sans-serif;
            }
            .editor-image-preview.is-open { display: flex; }
            .editor-image-preview-bar {
                height: 50px; flex: 0 0 50px; display: flex; align-items: center; justify-content: center;
                gap: 4px; border-bottom: 1px solid rgba(255,255,255,.16); background: #151b24;
            }
            .editor-image-preview-bar button {
                min-width: 34px; height: 32px; border: 1px solid transparent; border-radius: 3px;
                background: transparent; color: #f8fafc; font: 600 13px/1 var(--file-platform-font-prefix,) "PingFang SC","Microsoft YaHei",sans-serif;
                cursor: pointer;
            }
            .editor-image-preview-bar button:hover { background: #2b3544; border-color: #465267; }
            .editor-image-preview-scale { min-width: 58px; text-align: center; color: #dbe3ee; font-size: 12px; }
            .editor-image-preview-close { position: absolute; right: 12px; top: 9px; }
            .editor-image-preview-stage {
                position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden;
                display: flex; align-items: center; justify-content: center; cursor: grab;
            }
            .editor-image-preview-stage.is-dragging { cursor: grabbing; }
            .editor-image-preview-stage img {
                display: block; max-width: 92vw; max-height: calc(100vh - 76px); width: auto; height: auto;
                object-fit: contain; transform-origin: center center; user-select: none; pointer-events: none;
                box-shadow: 0 8px 28px rgba(0,0,0,.34);
            }
            .editor-image-preview-stage.actual-size img { max-width: none; max-height: none; }
            @media print {
                .editor-image-selection, .editor-image-toolbar, .editor-image-preview { display: none !important; }
            }
        `;
        document.head.appendChild(style);
    }

    function canModifyDocument() {
        const params = new URLSearchParams(window.location.search);
        if (params.get("acceptance") === "readonly") return false;
        if (params.get("acceptance") === "interactive") return true;
        if (typeof window.editorCanModifyDocument === "function") {
            return window.editorCanModifyDocument() !== false;
        }
        return true;
    }

    function validSource(image) {
        const src = image?.getAttribute?.("src") || "";
        return Boolean(src && src !== window.location.href && !src.endsWith("/"));
    }

    function isPreviewableImage(image) {
        if (!(image instanceof HTMLImageElement) || !image.closest(ROOT_SELECTOR)) return false;
        if (!validSource(image)) return false;
        if (image.closest(".logo-zone, .page-header")) return false;
        return true;
    }

    function isEligibleImage(image) {
        return isPreviewableImage(image) && (image.id !== "flowchart-preview" || Boolean(window.flowchartV34?.slotForImage?.(image)));
    }

    function imageFromTarget(target) {
        if (!(target instanceof Element) || target.closest(`[${UI_ATTRIBUTE}]`)) return null;
        let image = target.closest(`${ROOT_SELECTOR} img`);
        if (!image) image = target.closest(`${ROOT_SELECTOR} .gallery-slot.has-img`)?.querySelector("img") || null;
        return isEligibleImage(image) ? image : null;
    }

    function targetForImage(image) {
        return window.flowchartV34?.layoutTarget?.(image) || image?.closest?.(".gallery-slot") || image;
    }

    function imagesWithId(id) {
        if (!id) return [];
        return Array.from(document.querySelectorAll(`${ROOT_SELECTOR} img[${IMAGE_ID_ATTRIBUTE}]`))
            .filter((image) => image.getAttribute(IMAGE_ID_ATTRIBUTE) === id);
    }

    function ensureImageId(image) {
        let id = image.getAttribute(IMAGE_ID_ATTRIBUTE);
        if (!id || imagesWithId(id).length !== 1) {
            id = window.crypto?.randomUUID?.() || `image-${Date.now()}-${++imageIdSequence}`;
            image.setAttribute(IMAGE_ID_ATTRIBUTE, id);
        }
        return id;
    }

    function resolveImage(id) {
        const images = imagesWithId(id);
        return images.length === 1 && isEligibleImage(images[0]) ? images[0] : null;
    }

    function currentSelectedImage() {
        const image = selectedImageId ? resolveImage(selectedImageId) : null;
        if (!image) return null;
        selectedImage = image;
        selectedTarget = targetForImage(image);
        return image;
    }

    function replacementTarget(image) {
        return {
            id: ensureImageId(image),
            source: image.getAttribute("src"),
        };
    }

    function resolveReplacementTarget(target) {
        const image = resolveImage(target.id);
        // Pagination can rebuild the element while a picker or image decoder is open.
        // Match only its unique persisted id, and never overwrite a subsequent edit.
        return image?.getAttribute("src") === target.source ? image : null;
    }

    function targetParent(target) {
        return target?.closest?.(".gallery-slot") ? target.closest(".image-gallery-grid") : target?.parentElement;
    }

    function parentContentWidth(target) {
        const parent = targetParent(target);
        if (!parent) return Math.max(1, target?.getBoundingClientRect?.().width || 1);
        const style = getComputedStyle(parent);
        return Math.max(
            1,
            parent.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
        );
    }

    function targetWidthPercent(target) {
        return Math.max(
            MIN_WIDTH_PERCENT,
            Math.min(MAX_WIDTH_PERCENT, (window.EditorGeometry.paperRect(target).width / parentContentWidth(target)) * 100)
        );
    }

    function createUi() {
        if (selectionLayer) return;
        selectionLayer = document.createElement("div");
        selectionLayer.className = "editor-image-selection no-print";
        selectionLayer.setAttribute(UI_ATTRIBUTE, "selection");
        selectionLayer.tabIndex = -1;
        selectionLayer.setAttribute("aria-label", "已选中图片，按 Delete 或退格键删除");
        ["nw", "ne", "sw", "se", "w", "e"].forEach((direction) => {
            const handle = document.createElement("span");
            handle.className = "editor-image-handle";
            handle.dataset.direction = direction;
            handle.title = direction.length === 1 ? "调整图片宽度" : "等比例调整图片大小";
            selectionLayer.appendChild(handle);
        });

        toolbar = document.createElement("div");
        toolbar.className = "editor-image-toolbar no-print";
        toolbar.setAttribute(UI_ATTRIBUTE, "toolbar");
        toolbar.innerHTML = `
            <button type="button" data-image-command="preview" title="预览图片">⌕</button>
            <span class="editor-image-separator"></span>
            <label class="editor-image-width-control" title="图片宽度占当前内容区域的比例">宽度 <input type="number" min="${MIN_WIDTH_PERCENT}" max="${MAX_WIDTH_PERCENT}" step="1" inputmode="numeric">%</label>
            <button type="button" data-image-command="fit" title="适应页面宽度">↔</button>
            <button type="button" data-image-command="original" title="恢复原始尺寸">1:1</button>
            <button type="button" data-image-command="flow-move" data-flow-only="true" hidden title="按住拖动流程图（限制在纸面内）">✥</button>
            <button type="button" data-image-command="flow-center" data-flow-only="true" hidden title="流程图居中">◎</button>
            <button type="button" data-image-command="flow-rotate" data-flow-only="true" hidden title="流程图顺时针旋转 90°">⟳</button>
            <span class="editor-image-separator"></span>
            <button type="button" data-image-command="replace" title="替换图片">↻</button>
            <button type="button" class="danger" data-image-command="delete" title="删除图片">×</button>
        `;
        widthInput = toolbar.querySelector("input");

        preview = document.createElement("div");
        preview.className = "editor-image-preview no-print";
        preview.setAttribute(UI_ATTRIBUTE, "preview");
        preview.setAttribute("role", "dialog");
        preview.setAttribute("aria-modal", "true");
        preview.setAttribute("aria-hidden", "true");
        preview.innerHTML = `
            <div class="editor-image-preview-bar">
                <button type="button" data-preview-command="zoom-out" title="缩小">−</button>
                <span class="editor-image-preview-scale">100%</span>
                <button type="button" data-preview-command="zoom-in" title="放大">＋</button>
                <button type="button" data-preview-command="fit" title="适应窗口">适应</button>
                <button type="button" data-preview-command="actual" title="原始尺寸">1:1</button>
                <button type="button" class="editor-image-preview-close" data-preview-command="close" title="关闭预览">×</button>
            </div>
            <div class="editor-image-preview-stage"><img alt="图片预览" draggable="false"></div>
        `;
        previewImage = preview.querySelector("img");
        previewScaleLabel = preview.querySelector(".editor-image-preview-scale");

        document.body.append(selectionLayer, toolbar, preview);
        selectionLayer.querySelectorAll(".editor-image-handle").forEach((handle) => {
            handle.addEventListener("pointerdown", startResize);
        });
        toolbar.addEventListener("click", handleToolbarCommand);
        toolbar.querySelector('[data-image-command="flow-move"]').addEventListener("pointerdown", (event) => {
            const image = currentSelectedImage();
            if (image) window.flowchartV34?.beginLayoutGesture?.(image, "move", event);
        });
        widthInput.addEventListener("change", applyToolbarWidth);
        widthInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                applyToolbarWidth();
            }
        });
        preview.addEventListener("click", handlePreviewCommand);
        const stage = preview.querySelector(".editor-image-preview-stage");
        stage.addEventListener("wheel", handlePreviewWheel, { passive: false });
        stage.addEventListener("pointerdown", startPreviewPan);
    }

    function schedulePosition() {
        if (!selectedImageId || positionFrame) return;
        positionFrame = requestAnimationFrame(() => {
            positionFrame = 0;
            positionSelection();
        });
    }

    function positionSelection() {
        if (!currentSelectedImage() || !selectedTarget?.isConnected) {
            clearSelection();
            return;
        }
        const rect = selectedTarget.getBoundingClientRect();
        const visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight;
        if (!visible) {
            selectionLayer.classList.toggle("is-visible", false);
            toolbar.classList.toggle("is-visible", false);
            return;
        }
        const isFlowchart = Boolean(window.flowchartV34?.slotForImage?.(selectedImage));
        toolbar.querySelectorAll("[data-flow-only]").forEach(button => {
            button.toggleAttribute("hidden", !isFlowchart);
            button.style.display = isFlowchart ? "inline-flex" : "none";
        });
        Object.assign(selectionLayer.style, {
            left: window.EditorGeometry.viewportPixels(rect.left),
            top: window.EditorGeometry.viewportPixels(rect.top),
            width: window.EditorGeometry.viewportPixels(rect.width),
            height: window.EditorGeometry.viewportPixels(rect.height),
        });
        selectionLayer.classList.toggle("is-visible", true);
        const toolbarRect = toolbar.getBoundingClientRect();
        const toolbarWidth = toolbarRect.width || 300;
        const left = Math.max(8, Math.min(innerWidth - toolbarWidth - 8, rect.left));
        const top = rect.top >= 48 ? rect.top - 44 : Math.min(innerHeight - 46, rect.bottom + 6);
        Object.assign(toolbar.style, { left: window.EditorGeometry.viewportPixels(left), top: window.EditorGeometry.viewportPixels(Math.max(6, top)) });
        toolbar.classList.toggle("is-visible", true);
        if (document.activeElement !== widthInput) {
            const info = isFlowchart ? window.flowchartV34?.layoutInfo?.(selectedImage) : null;
            widthInput.value = String(Math.round(info?.percent ?? targetWidthPercent(selectedTarget)));
        }
    }

    function markSelectableImages(root = document) {
        root.querySelectorAll?.(`${ROOT_SELECTOR} img`).forEach((image) => {
            if (isEligibleImage(image)) image.classList.add("editor-image-selectable");
        });
        document.body.classList.toggle("editor-image-readonly", !canModifyDocument());
    }

    function selectImage(image) {
        if (!isEligibleImage(image)) return;
        selectedImage = image;
        selectedImageId = ensureImageId(image);
        selectedTarget = targetForImage(image);
        positionSelection();
        // Give the explicit image selection its own keyboard focus instead of
        // leaving a live text caret in the paragraph underneath the image.
        if (canModifyDocument()) selectionLayer.focus({ preventScroll: true });
    }

    function clearSelection() {
        selectedImage = null;
        selectedImageId = null;
        selectedTarget = null;
        selectionLayer?.classList.toggle("is-visible", false);
        toolbar?.classList.toggle("is-visible", false);
    }

    function applyWidthPercent(percent, options = {}) {
        if (!selectedTarget || !selectedImage || !canModifyDocument()) return;
        if (window.flowchartV34?.slotForImage?.(selectedImage)) {
            window.flowchartV34.layoutCommand?.(selectedImage, "width", percent);
            schedulePosition();
            return;
        }
        const value = Math.max(MIN_WIDTH_PERCENT, Math.min(MAX_WIDTH_PERCENT, Number(percent) || 100));
        if (!options.skipUndo) window.pushUndo?.();
        const isSlot = selectedTarget.classList.contains("gallery-slot");
        if (isSlot) {
            const before = selectedTarget.getBoundingClientRect();
            const ratio = before.width > 0 ? before.height / before.width : 1;
            selectedTarget.style.width = `${value}%`;
            if (options.adjustHeight !== false) {
                selectedTarget.style.height = `${Math.max(40, Math.round(parentContentWidth(selectedTarget) * value / 100 * ratio))}px`;
            }
        } else {
            selectedTarget.style.width = `${value}%`;
            selectedTarget.style.height = "auto";
            selectedTarget.style.maxWidth = "100%";
        }
        finishLayoutChange("image-resize");
    }

    function finishLayoutChange(reason) {
        document.body.classList.remove("v34-image-resizing");
        schedulePosition();
        window.paginationV32?.schedule?.(reason, 50);
    }

    function applyToolbarWidth() {
        applyWidthPercent(widthInput.value);
    }

    function applyOriginalSize() {
        if (!selectedImage || !selectedTarget || !canModifyDocument()) return;
        if (window.flowchartV34?.slotForImage?.(selectedImage)) {
            window.flowchartV34.layoutCommand?.(selectedImage, "original");
            schedulePosition();
            return;
        }
        window.pushUndo?.();
        const naturalWidth = selectedImage.naturalWidth || selectedImage.getBoundingClientRect().width;
        const naturalHeight = selectedImage.naturalHeight || selectedImage.getBoundingClientRect().height;
        const maxWidth = parentContentWidth(selectedTarget);
        const width = Math.min(maxWidth, Math.max(1, naturalWidth));
        const percent = Math.max(MIN_WIDTH_PERCENT, Math.min(100, width / maxWidth * 100));
        selectedTarget.style.width = `${percent}%`;
        if (selectedTarget.classList.contains("gallery-slot")) {
            selectedTarget.style.height = `${Math.max(40, Math.round(width * naturalHeight / Math.max(1, naturalWidth)))}px`;
        } else {
            selectedTarget.style.height = "auto";
            selectedTarget.style.maxWidth = "100%";
        }
        finishLayoutChange("image-original-size");
    }

    function startResize(event) {
        if (!selectedImage || !selectedTarget || !canModifyDocument()) return;
        if (window.flowchartV34?.slotForImage?.(selectedImage)) {
            window.flowchartV34.beginLayoutGesture?.(selectedImage, "resize", event, event.currentTarget.dataset.direction);
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        window.pushUndo?.();
        const rect = window.EditorGeometry.paperRect(selectedTarget);
        resizeSession = {
            pointerId: event.pointerId,
            direction: event.currentTarget.dataset.direction,
            startX: event.clientX,
            scale: window.EditorGeometry.paperScale(selectedTarget),
            startWidth: rect.width,
            startHeight: rect.height,
            aspect: rect.width > 0 ? rect.height / rect.width : 1,
            maxWidth: parentContentWidth(selectedTarget),
            isSlot: selectedTarget.classList.contains("gallery-slot"),
        };
        document.body.classList.add("v34-image-resizing");
        event.currentTarget.setPointerCapture?.(event.pointerId);
        document.addEventListener("pointermove", continueResize, true);
        document.addEventListener("pointerup", finishResize, true);
        document.addEventListener("pointercancel", finishResize, true);
    }

    function continueResize(event) {
        if (!resizeSession || !selectedTarget) return;
        event.preventDefault();
        const direction = resizeSession.direction;
        const delta = (event.clientX - resizeSession.startX) / resizeSession.scale;
        const signedDelta = direction.includes("w") ? -delta : delta;
        const width = Math.max(60, Math.min(resizeSession.maxWidth, resizeSession.startWidth + signedDelta));
        selectedTarget.style.width = `${Math.round(width)}px`;
        if (resizeSession.isSlot && direction.length === 2) {
            selectedTarget.style.height = `${Math.max(40, Math.round(width * resizeSession.aspect))}px`;
        } else if (!resizeSession.isSlot) {
            selectedTarget.style.height = "auto";
            selectedTarget.style.maxWidth = "100%";
        }
        schedulePosition();
    }

    function finishResize(event) {
        if (!resizeSession || !selectedTarget) return;
        event?.preventDefault?.();
        const width = window.EditorGeometry.paperRect(selectedTarget).width;
        const percent = Math.max(MIN_WIDTH_PERCENT, Math.min(MAX_WIDTH_PERCENT, width / resizeSession.maxWidth * 100));
        selectedTarget.style.width = `${percent.toFixed(2)}%`;
        resizeSession = null;
        document.removeEventListener("pointermove", continueResize, true);
        document.removeEventListener("pointerup", finishResize, true);
        document.removeEventListener("pointercancel", finishResize, true);
        finishLayoutChange("image-resize");
    }

    function replaceSelectedImage() {
        const image = currentSelectedImage();
        if (!image || !canModifyDocument()) return;
        const flowSlot = window.flowchartV34?.slotForImage?.(image);
        if (flowSlot) {
            window.flowchartV34.openPicker?.(flowSlot);
            return;
        }
        const slot = image.closest(".gallery-slot");
        if (slot?.dataset.sid && typeof window.galleryPickFile === "function") {
            clearSelection();
            window.galleryPickFile(slot.dataset.sid);
            return;
        }
        const input = document.createElement("input");
        const target = replacementTarget(image);
        input.type = "file";
        input.accept = "image/*";
        input.hidden = true;
        // The document's capture-phase click handler must not treat input.click()
        // as a click outside the selected image.
        input.setAttribute(UI_ATTRIBUTE, "replace-picker");
        input.addEventListener("cancel", () => input.remove(), { once: true });
        input.addEventListener("change", () => {
            const file = input.files?.[0];
            input.remove();
            if (!file || !canModifyDocument()) return;
            if (file.type && !file.type.startsWith("image/")) {
                window.showToast?.("请选择图片文件");
                return;
            }
            const currentImage = resolveReplacementTarget(target);
            if (!currentImage) {
                window.showToast?.("原图片已改变，请重新选择需要替换的图片");
                return;
            }
            if (window.flowchartV34?.slotForImage?.(currentImage)) {
                if (window.flowchartV34.replaceImage?.(currentImage, file) !== true) {
                    window.showToast?.("流程图已改变，请重新选择后替换");
                }
                return;
            }
            if (typeof window.compressImage !== "function") {
                window.showToast?.("图片处理暂不可用，请刷新页面后重试");
                return;
            }
            const token = ++replacementSequence;
            pendingReplacements.set(target.id, token);
            try {
                window.compressImage(file, 1600, 0.86, (dataUrl) => {
                    if (pendingReplacements.get(target.id) !== token) return;
                    pendingReplacements.delete(target.id);
                    const destination = resolveReplacementTarget(target);
                    if (!destination || !canModifyDocument() || typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return;
                    window.pushUndo?.();
                    destination.src = dataUrl;
                    if (selectedImageId === target.id) currentSelectedImage();
                    finishLayoutChange("image-replace");
                });
            } catch (error) {
                if (pendingReplacements.get(target.id) === token) pendingReplacements.delete(target.id);
                window.showToast?.("图片处理失败，请重新选择图片");
            }
        }, { once: true });
        document.body.appendChild(input);
        input.click();
    }

    function deleteSelectedImage() {
        const image = currentSelectedImage();
        if (!image || !canModifyDocument()) return false;
        const slot = image.closest(".gallery-slot");
        const flowchartSlot = window.flowchartV34?.slotForImage?.(image);
        if (flowchartSlot && window.flowchartV34.clearImage?.(image) !== true) return false;
        clearSelection();
        if (flowchartSlot) {
            // Flowcharts keep their upload/paste placeholder and own undo entry.
        } else if (slot?.dataset.sid && typeof window.galleryRemoveSlot === "function") {
            window.galleryRemoveSlot(slot.dataset.sid);
        } else {
            window.pushUndo?.();
            image.remove();
        }
        finishLayoutChange("image-delete");
        return true;
    }

    function handleToolbarCommand(event) {
        const command = event.target.closest("[data-image-command]")?.dataset.imageCommand;
        if (!command) return;
        event.preventDefault();
        event.stopPropagation();
        if (command === "preview") openPreview(selectedImage);
        if (command === "fit") {
            if (window.flowchartV34?.slotForImage?.(selectedImage)) window.flowchartV34.layoutCommand?.(selectedImage, "fit");
            else applyWidthPercent(100);
        }
        if (command === "flow-center") window.flowchartV34?.layoutCommand?.(selectedImage, "center");
        if (command === "flow-rotate") window.flowchartV34?.layoutCommand?.(selectedImage, "rotate", 90);
        if (command.startsWith("flow-") || command === "fit") schedulePosition();
        if (command === "original") applyOriginalSize();
        if (command === "replace") replaceSelectedImage();
        if (command === "delete") deleteSelectedImage();
    }

    function renderPreviewTransform() {
        if (!previewImage) return;
        preview.querySelector(".editor-image-preview-stage")?.classList.toggle("actual-size", previewMode === "actual");
        previewImage.style.transform = `translate(${previewPanX}px, ${previewPanY}px) scale(${previewScale})`;
        previewScaleLabel.textContent = `${Math.round(previewScale * 100)}%`;
    }

    function openPreview(image) {
        if (!isPreviewableImage(image)) return;
        previewImage.src = image.currentSrc || image.src;
        previewImage.alt = image.alt || "图片预览";
        previewScale = 1;
        previewMode = "fit";
        previewPanX = 0;
        previewPanY = 0;
        renderPreviewTransform();
        preview.classList.add("is-open");
        preview.setAttribute("aria-hidden", "false");
        document.body.style.overflow = "hidden";
    }

    function closePreview() {
        preview.classList.remove("is-open");
        preview.setAttribute("aria-hidden", "true");
        previewImage.removeAttribute("src");
        document.body.style.overflow = "";
    }

    function adjustPreviewScale(delta) {
        previewScale = Math.max(0.2, Math.min(6, previewScale + delta));
        renderPreviewTransform();
    }

    function handlePreviewCommand(event) {
        const command = event.target.closest("[data-preview-command]")?.dataset.previewCommand;
        if (!command) {
            if (event.target === preview) closePreview();
            return;
        }
        event.preventDefault();
        if (command === "close") closePreview();
        if (command === "zoom-in") adjustPreviewScale(0.2);
        if (command === "zoom-out") adjustPreviewScale(-0.2);
        if (command === "fit" || command === "actual") {
            previewMode = command;
            previewScale = 1;
            previewPanX = 0;
            previewPanY = 0;
            renderPreviewTransform();
        }
    }

    function handlePreviewWheel(event) {
        if (!preview.classList.contains("is-open")) return;
        event.preventDefault();
        adjustPreviewScale(event.deltaY < 0 ? 0.15 : -0.15);
    }

    function startPreviewPan(event) {
        if (event.button !== 0 || !preview.classList.contains("is-open")) return;
        const stage = event.currentTarget;
        previewDrag = { startX: event.clientX, startY: event.clientY, panX: previewPanX, panY: previewPanY };
        stage.classList.add("is-dragging");
        stage.setPointerCapture?.(event.pointerId);
        const onMove = (moveEvent) => {
            if (!previewDrag) return;
            previewPanX = previewDrag.panX + (moveEvent.clientX - previewDrag.startX) / window.EditorGeometry.viewportScale();
            previewPanY = previewDrag.panY + (moveEvent.clientY - previewDrag.startY) / window.EditorGeometry.viewportScale();
            renderPreviewTransform();
        };
        const onUp = () => {
            previewDrag = null;
            stage.classList.remove("is-dragging");
            stage.removeEventListener("pointermove", onMove);
            stage.removeEventListener("pointerup", onUp);
            stage.removeEventListener("pointercancel", onUp);
        };
        stage.addEventListener("pointermove", onMove);
        stage.addEventListener("pointerup", onUp);
        stage.addEventListener("pointercancel", onUp);
    }

    function handleDocumentClick(event) {
        if (event.target.closest?.(`[${UI_ATTRIBUTE}]`)) return;
        const image = imageFromTarget(event.target);
        if (!image) {
            clearSelection();
            return;
        }
        if (!canModifyDocument()) {
            openPreview(image);
            return;
        }
        selectImage(image);
    }

    function handleDocumentDoubleClick(event) {
        const image = imageFromTarget(event.target);
        if (!image) return;
        event.preventDefault();
        event.stopPropagation();
        openPreview(image);
    }

    function handleKeydown(event) {
        if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
        if (event.key === "Escape") {
            if (preview.classList.contains("is-open")) closePreview();
            else clearSelection();
            return;
        }
        const target = event.target;
        if (target.closest?.("input, textarea, select, [role='textbox'], #comment-panel, #comment-input-popup, [role='dialog']")) return;
        if (target.isContentEditable || (target.closest?.(`[${UI_ATTRIBUTE}]`) && target !== selectionLayer)) return;
        if (event.key === "Delete" || event.key === "Backspace") {
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
                resizeSession || document.body.classList.contains("v34-flowchart-transforming") || preview.classList.contains("is-open") || !canModifyDocument()) return;
            if (deleteSelectedImage()) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
            return;
        }
        if (event.key === "Enter" && selectedImage && !preview.classList.contains("is-open")) {
            event.preventDefault();
            openPreview(selectedImage);
        }
    }

    function init() {
        injectStyles();
        createUi();
        markSelectableImages();
        document.addEventListener("click", handleDocumentClick, true);
        document.addEventListener("dblclick", handleDocumentDoubleClick, true);
        document.addEventListener("keydown", handleKeydown, true);
        document.addEventListener("focusin", (event) => {
            // Keyboard navigation into a paragraph, form or comment editor must
            // release image ownership just as clicking away from the image does.
            if (event.target instanceof Element && !event.target.closest(`[${UI_ATTRIBUTE}]`)) clearSelection();
        }, true);
        document.addEventListener("pagination-v2:complete", () => {
            markSelectableImages();
            if (currentSelectedImage()) schedulePosition();
            else clearSelection();
        });
        window.addEventListener("scroll", schedulePosition, true);
        window.addEventListener("resize", schedulePosition);
        new MutationObserver((mutations) => {
            if (mutations.some((mutation) => mutation.addedNodes.length)) markSelectableImages();
        }).observe(document.getElementById("document-wrapper") || document.body, { childList: true, subtree: true });
        window.editorImageTools = {
            version: VERSION,
            refresh: markSelectableImages,
            position: schedulePosition,
            select: selectImage,
            getSelectedImage: currentSelectedImage,
            preview: openPreview,
            clear: clearSelection,
            state: () => ({
                canModify: canModifyDocument(),
                selected: Boolean(selectedImage),
                selectedConnected: Boolean(selectedImage?.isConnected),
                targetConnected: Boolean(selectedTarget?.isConnected),
                width: selectedTarget?.style?.width || "",
                toolbarVisible: toolbar?.classList.contains("is-visible") || false,
                previewOpen: preview?.classList.contains("is-open") || false,
            }),
        };
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
    else init();
})();
