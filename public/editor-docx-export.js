/* Capture the physical pages after pagination, in unzoomed CSS pixels. */
(() => {
    'use strict';

    const omit = [
        '.no-print',
        '[hidden]',
        'script',
        'style',
        'template',
        'input',
        'button',
        'option',
        '.block-toolbar',
        '.rich-toolbar',
        '.table-controls',
        '.delete-btn-wrapper',
        '.action-overlay',
        '.action-buttons',
        '.resize-handle',
        '.rotate-handle',
        '.move-handle',
        '.delete-handle',
        '.doc-level-icon',
        '.comment-badge',
        '.katex-mathml',
        '[data-flowchart-runtime-control]',
        '[data-flowchart-empty]',
        '.upload-click-overlay',
        '.cover-hero-bg > .pointer-events-none:empty',
        '.gallery-zone-resize',
        '.slot-actions',
        '.slot-resize',
        '.placeholder-text',
        '.gallery-slot:not(.has-img):not(:has(img[src]))',
        '.upload-zone:not(.has-image):not(:has(img[src]))',
        '.image-gallery-header',
        '.pagination-continuation-label.no-print',
    ].join(',');

    const px = (value) => Number.parseFloat(value) || 0;
    const rounded = (value) => Math.round(value * 100) / 100;

    function pageGeometry(page) {
        const style = getComputedStyle(page);
        const rect = page.getBoundingClientRect();
        const width = px(style.width);
        const height = px(style.height);
        // offsetWidth rounds to a whole pixel. Fractional paper sizes matter on
        // narrow SIPOC columns, especially with the editor and OS display zoom.
        const sx = width / rect.width;
        const sy = height / rect.height;
        return {
            width,
            height,
            box(rectangle) {
                return {
                    x: rounded((rectangle.left - rect.left) * sx + page.scrollLeft),
                    y: rounded((rectangle.top - rect.top) * sy + page.scrollTop),
                    width: rounded(rectangle.width * sx),
                    height: rounded(rectangle.height * sy),
                };
            },
        };
    }

    async function settlePages(wrapper) {
        if (document.fonts?.ready) await document.fonts.ready;
        await Promise.all(
            Array.from(wrapper.querySelectorAll('img[src]'), (img) =>
                img.getAttribute('src') && !img.complete ? img.decode().catch(() => {}) : undefined,
            ),
        );
        // Use the editor's own paper and table fragmentation rules (also used by Print).
        const result = await window.paginationV32?.paginate('print');
        if (result?.deferred || result?.overflow) {
            throw new Error(
                result.overflow ? '存在超出纸面的内容，请检查标红页面后再导出' : '当前正在分页，请稍后重试',
            );
        }
    }

    function color(value) {
        const channels = String(value)
            .match(/[\d.]+/g)
            ?.map(Number);
        if (!channels || channels.length < 3 || channels[3] === 0) return undefined;
        return (
            '#' +
            channels
                .slice(0, 3)
                .map((n) => Math.round(n).toString(16).padStart(2, '0'))
                .join('')
        );
    }

    function runStyle(style) {
        return {
            fontFamily: style.fontFamily
                .split(',')[0]
                .trim()
                .replace(/^['"]|['"]$/g, ''),
            fontSize: px(style.fontSize),
            color: color(style.color),
            bold: Number(style.fontWeight) >= 600,
            italic: style.fontStyle !== 'normal',
            underline: style.textDecorationLine.includes('underline'),
            strike: style.textDecorationLine.includes('line-through'),
        };
    }

    // Browser line fragments include soft wraps, which plain innerText loses.
    // Measure one range per line, using binary search only for wrapped nodes.
    function textLines(node, style, geometry) {
        if (!node.data.trim() && !node.previousSibling && !node.nextSibling) return [];
        const range = document.createRange();
        const lines = [];
        const length = node.data.length;
        const format = runStyle(style);
        if (!format.color) return lines;
        for (let start = 0; start < length; ) {
            range.setStart(node, start);
            range.setEnd(node, length);
            const rects = range.getClientRects();
            if (!rects.length) break;
            let end = length;
            if (rects.length > 1) {
                let low = start + 1,
                    high = length;
                while (low < high) {
                    const mid = Math.ceil((low + high) / 2);
                    range.setEnd(node, mid);
                    if (range.getClientRects().length <= 1) low = mid;
                    else high = mid - 1;
                }
                end = low;
            }
            range.setEnd(node, end);
            const rect = range.getBoundingClientRect();
            let text = node.data.slice(start, end);
            if (!/pre|break-spaces/.test(style.whiteSpace)) text = text.replace(/[\t\n\r ]+/g, ' ');
            text = text.replace(/[\u200b\ufeff]/g, '');
            if (style.textTransform === 'uppercase') text = text.toUpperCase();
            if (style.textTransform === 'lowercase') text = text.toLowerCase();
            if (text && rect.width > 0 && rect.height > 0) {
                lines.push({ type: 'text', ...geometry.box(rect), ...format, text });
            }
            start = end;
        }
        return lines;
    }

    function border(style, side) {
        const width = px(style['border' + side + 'Width']);
        const ink = color(style['border' + side + 'Color']);
        return width && ink && style['border' + side + 'Style'] !== 'none'
            ? { color: ink, width }
            : undefined;
    }

    function decorations(el, style, box, items) {
        // Screen-only handles around editable fields/media do not belong on paper.
        if (
            el.matches(
                '.logo-zone,.upload-zone,.gallery-slot,.image-gallery,.rich-image-zone,.rich-text-content,.print-table,.print-table > :is(thead,tbody) > tr > td',
            )
        )
            return;
        const gradientStart = style.backgroundImage.startsWith('linear-gradient(')
            ? style.backgroundImage.match(/rgba?\([^)]+\)/)?.[0]
            : undefined;
        const fill = color(gradientStart) || color(style.backgroundColor);
        if (fill && (fill !== '#ffffff' || el.closest('.cover-hero-bg'))) {
            items.push({ type: 'rect', ...box, fill });
        }
        for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
            const edge = border(style, side);
            if (!edge) continue;
            const rect = { ...box };
            if (side === 'Top' || side === 'Bottom') {
                rect.height = edge.width;
                if (side === 'Bottom') rect.y += box.height - edge.width;
            } else {
                rect.width = edge.width;
                if (side === 'Right') rect.x += box.width - edge.width;
            }
            items.push({ type: 'rect', ...rect, fill: edge.color });
        }
    }

    function coverBackground(hero, geometry, box) {
        const style = getComputedStyle(hero);
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(box.width * 2);
        canvas.height = Math.ceil(box.height * 2);
        const ctx = canvas.getContext('2d');
        ctx.scale(2, 2);
        ctx.beginPath();
        ctx.roundRect(0, 0, box.width, box.height, px(style.borderRadius));
        ctx.clip();
        ctx.fillStyle = style.backgroundColor;
        ctx.fillRect(0, 0, box.width, box.height);
        for (const ornament of hero.querySelectorAll(':scope > .pointer-events-none:empty')) {
            const paint = getComputedStyle(ornament);
            const b = geometry.box(ornament.getBoundingClientRect());
            ctx.save();
            ctx.globalAlpha = Number(paint.opacity);
            ctx.filter = paint.filter;
            ctx.fillStyle = paint.backgroundColor;
            ctx.beginPath();
            ctx.roundRect(b.x - box.x, b.y - box.y, b.width, b.height, px(paint.borderRadius));
            ctx.fill();
            ctx.restore();
        }
        // Only the decorative layer is a bitmap. Every cover label stays editable.
        return {
            type: 'image',
            ...box,
            background: true,
            src: canvas.toDataURL('image/png'),
            alt: '封面底纹',
        };
    }

    function offset(value, available) {
        return value?.endsWith('%') ? (available * px(value)) / 100 : px(value);
    }

    function captureImage(el, box, page) {
        if (!el.getAttribute('src')) return null;
        if (!el.naturalWidth) throw new Error('有图片尚未加载，请检查图片后重试');
        const style = getComputedStyle(el);
        const w = px(style.width),
            h = px(style.height);
        if (!w || !h) return null;
        let angle = 0;
        for (let n = el; n && n !== page; n = n.parentElement) {
            const transform = getComputedStyle(n).transform;
            if (transform !== 'none') {
                const mat = new DOMMatrixReadOnly(transform);
                angle += Math.atan2(mat.b, mat.a);
            }
        }
        const ratio =
            style.objectFit === 'cover'
                ? Math.max(w / el.naturalWidth, h / el.naturalHeight)
                : Math.min(w / el.naturalWidth, h / el.naturalHeight);
        let dw = w,
            dh = h;
        if (['contain', 'cover', 'scale-down', 'none'].includes(style.objectFit)) {
            const scale =
                style.objectFit === 'none'
                    ? 1
                    : style.objectFit === 'scale-down'
                      ? Math.min(1, ratio)
                      : ratio;
            dw = el.naturalWidth * scale;
            dh = el.naturalHeight * scale;
        }
        const [posX, posY] = style.objectPosition.split(' ');
        const dx = offset(posX, w - dw),
            dy = offset(posY, h - dh);
        const image = { type: 'image', ...box, alt: el.alt || '' };
        const uri = el.currentSrc || el.src;
        if (
            Math.abs(angle) < 0.0001 &&
            dw <= w + 0.01 &&
            dh <= h + 0.01 &&
            /^data:image\/(?:png|jpe?g);base64,/i.test(uri)
        ) {
            const sx = box.width / w,
                sy = box.height / h;
            return {
                ...image,
                x: box.x + dx * sx,
                y: box.y + dy * sy,
                width: dw * sx,
                height: dh * sy,
                src: uri,
            };
        }
        const canvas = document.createElement('canvas');
        const resolution = Math.min(3, 4096 / Math.max(box.width, box.height));
        canvas.width = Math.max(1, Math.ceil(box.width * resolution));
        canvas.height = Math.max(1, Math.ceil(box.height * resolution));
        const ctx = canvas.getContext('2d');
        ctx.scale(canvas.width / box.width, canvas.height / box.height);
        ctx.translate(box.width / 2, box.height / 2);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.rect(-w / 2, -h / 2, w, h);
        ctx.clip();
        ctx.drawImage(el, dx - w / 2, dy - h / 2, dw, dh);
        try {
            return { ...image, src: canvas.toDataURL('image/png') };
        } catch (_) {
            throw new Error('图片来源限制导出，请把该图片粘贴到文档中再试');
        }
    }

    function makeTable(table, geometry, visit, pageItems) {
        const bounds = geometry.box(table.getBoundingClientRect());
        const rows = [];
        const occupied = [];
        const edges = [0];
        let colCount = 0;
        for (const row of table.rows) {
            if (!row.getClientRects().length) continue;
            const rowIndex = rows.length;
            const out = { height: geometry.box(row.getBoundingClientRect()).height, cells: [] };
            rows.push(out);
            let col = 0;
            for (const cell of row.cells) {
                if (!cell.getClientRects().length) continue;
                while (occupied[col] > rowIndex) col++;
                const style = getComputedStyle(cell);
                const b = geometry.box(cell.getBoundingClientRect());
                const colSpan = cell.colSpan;
                const groupRows = row.parentElement.rows;
                const spanLimit = Math.min(
                    groupRows.length,
                    row.sectionRowIndex + (cell.rowSpan || groupRows.length),
                );
                let rowSpan = 1;
                for (let i = row.sectionRowIndex + 1; i < spanLimit; i++) {
                    if (groupRows[i].getClientRects().length) rowSpan++;
                }
                const fragments = [];
                for (const child of cell.childNodes) visit(child, fragments, style);
                const lines = [];
                for (const fragment of fragments) {
                    if (fragment.type !== 'text') {
                        pageItems.push(fragment);
                        continue;
                    }
                    const { x, y, height, width, type, ...run } = fragment;
                    const center = y + height / 2;
                    let line = lines[lines.length - 1];
                    if (!line || Math.abs(center - line.center) > Math.min(height, line.height) / 2) {
                        line = { center, y, height, runs: [] };
                        lines.push(line);
                    }
                    line.height = Math.max(line.height, height);
                    line.runs.push(run);
                }
                out.cells.push({
                    col,
                    rowSpan,
                    colSpan,
                    fill: color(style.backgroundColor),
                    align: style.textAlign,
                    verticalAlign: style.verticalAlign === 'middle' ? 'center' : style.verticalAlign,
                    borders: Object.fromEntries(
                        ['Top', 'Right', 'Bottom', 'Left'].map((s) => [s.toLowerCase(), border(style, s)]),
                    ),
                    padding: Object.fromEntries(
                        ['Top', 'Right', 'Bottom', 'Left'].map((s) => [
                            s.toLowerCase(),
                            px(style['padding' + s]),
                        ]),
                    ),
                    lines: lines.map((line, i) => ({
                        runs: line.runs,
                        height:
                            lines[i + 1] && lines[i + 1].y > line.y
                                ? lines[i + 1].y - line.y
                                : px(style.lineHeight) || line.height,
                    })),
                });
                edges[col] = Math.max(0, b.x - bounds.x);
                edges[col + colSpan] = Math.min(bounds.width, b.x + b.width - bounds.x);
                for (let c = col; c < col + colSpan; c++) occupied[c] = rowIndex + rowSpan;
                col += colSpan;
                colCount = Math.max(colCount, col);
            }
        }
        edges[0] = 0;
        edges[colCount] = bounds.width;
        // A fully merged column has no exposed cell edge in that row.
        for (let i = 1; i < colCount; i++) {
            if (edges[i] !== undefined) continue;
            let end = i + 1;
            while (edges[end] === undefined) end++;
            edges[i] = edges[i - 1] + (edges[end] - edges[i - 1]) / (end - i + 1);
        }
        return {
            type: 'table',
            ...bounds,
            columns: edges.slice(1).map((edge, i) => rounded(edge - edges[i])),
            rows,
        };
    }

    // Capture inline vectors at their rendered size. Embed their resolved paint
    // styles so an SVG using currentColor or class selectors remains portable.
    async function svgImage(el, box, item) {
        const clone = el.cloneNode(true);
        const originals = [el, ...el.querySelectorAll('*')];
        const nodes = [clone, ...clone.querySelectorAll('*')];
        originals.forEach((node, i) => {
            const style = getComputedStyle(node);
            for (const prop of [
                'fill',
                'stroke',
                'stroke-width',
                'stroke-linecap',
                'stroke-linejoin',
                'opacity',
                'font-size',
                'font-family',
                'color',
            ]) {
                nodes[i].style.setProperty(prop, style.getPropertyValue(prop));
            }
        });
        clone.setAttribute('width', box.width);
        clone.setAttribute('height', box.height);
        const svg = new XMLSerializer().serializeToString(clone);
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await image.decode();
        const canvas = document.createElement('canvas');
        const scale = Math.min(3, 4096 / Math.max(box.width, box.height));
        canvas.width = Math.max(1, Math.ceil(box.width * scale));
        canvas.height = Math.max(1, Math.ceil(box.height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        item.src = canvas.toDataURL('image/png');
    }

    function capturePage(page, pending) {
        const geometry = pageGeometry(page);
        const items = [];
        function visit(node, output, parentStyle) {
            if (node.nodeType === Node.TEXT_NODE) {
                output.push(...textLines(node, parentStyle, geometry));
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE || node.matches(omit)) return;
            const style = getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)
                return;
            const box = geometry.box(node.getBoundingClientRect());
            if (node.tagName === 'TABLE' && !node.classList.contains('print-table')) {
                const overlays = [];
                const table = makeTable(node, geometry, visit, overlays);
                if (table.columns.length) output.push(table, ...overlays);
                return;
            }
            if (node.tagName === 'IMG') {
                if (box.width && box.height) {
                    const image = captureImage(node, box, page);
                    if (image) output.push(image);
                }
                return;
            }
            if (node instanceof SVGSVGElement || node instanceof HTMLCanvasElement) {
                if (!box.width || !box.height) return;
                const item = { type: 'image', ...box, alt: node.getAttribute('aria-label') || '' };
                if (node instanceof HTMLCanvasElement) item.src = node.toDataURL('image/png');
                else pending.push(svgImage(node, box, item));
                output.push(item);
                return;
            }
            if (box.width && box.height) {
                if (node.matches('.cover-hero-bg')) output.push(coverBackground(node, geometry, box));
                else decorations(node, style, box, output);
            }
            if (node.tagName === 'SELECT') {
                const text = node.selectedOptions[0]?.textContent.trim();
                if (text)
                    output.push({
                        type: 'text',
                        ...box,
                        x: box.x + px(style.paddingLeft),
                        y: box.y + px(style.paddingTop),
                        ...runStyle(style),
                        text,
                    });
                return;
            }
            for (const child of node.childNodes) visit(child, output, style);
        }
        for (const child of page.childNodes) visit(child, items, getComputedStyle(page));
        return { width: geometry.width, height: geometry.height, items };
    }

    async function capture(wrapper) {
        await settlePages(wrapper);
        if (getComputedStyle(wrapper).visibility === 'hidden') throw new Error('文档正在加载，请稍后重试');
        const pending = [];
        const pages = Array.from(
            wrapper.querySelectorAll(':scope > :is(.a4-page,.a4-page-landscape)'),
            (page) => capturePage(page, pending),
        );
        if (!pages.length) throw new Error('文档中没有可导出的页面');
        await Promise.all(pending);
        return { version: 1, pages };
    }

    let exporting = false;
    window.exportWordDocx = async function () {
        if (exporting) return;
        exporting = true;
        try {
            window.clearTableSelection?.();
            window.renderAllFormulas?.();
            const layout = await capture(document.getElementById('document-wrapper'));
            const fileName = window.getWordExportFileBaseName();
            const response = await fetch('/api/export-docx', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fileName,
                    title: window.getDocumentTitleForSave?.() || fileName,
                    layout,
                }),
            });
            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload.error || 'HTTP ' + response.status);
            }
            const blob = await response.blob();
            const prefix = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
            if (prefix.join(',') !== '80,75,3,4') throw new Error('服务器未返回有效的 DOCX 文件');
            window.downloadBlobFile(blob, fileName + '.docx');
            window.showToast('DOCX 导出成功');
        } catch (error) {
            console.error('DOCX 导出失败', error);
            window.showToast('DOCX 导出失败：' + error.message);
        } finally {
            exporting = false;
        }
    };
})();
