(function () {
    'use strict';
    const VERSION = '20261201-print-strokes-v1';
    const TABLES = 'table.editable-table, table.premium-matrix, table.sipoc-table';
    const NS = 'http://www.w3.org/2000/svg';
    // One filled vector path avoids PDF readers' per-stroke pixel-width adjustment.
    // Coordinates retain the fractional width; there is no CSS border rounding.
    const WIDTH = 4 / 3; // True 1pt vectors, shared by horizontal, vertical and outer edges.
    // 20261201: a medium gray that stays visible on paper and at 100% PDF zoom.
    const COLOR = '#8c95a3';
    const ATTRIBUTE = 'data-pdf-grid-table';
    const ARTIFACT = 'data-pdf-grid-artifact';
    const changed = [];
    const pageScroll = new Map();
    let active = false;

    function resetPageScroll(pages) {
        for (const page of pages) {
            if (!pageScroll.has(page)) pageScroll.set(page, {left: page.scrollLeft, top: page.scrollTop});
            // Hidden A4 containers can still be scrolled by native caret/focus.
            // Measure and paint in the same unscrolled paper coordinate space.
            page.scrollLeft = 0;
            page.scrollTop = 0;
        }
    }

    function restorePageScroll() {
        const saved = [...pageScroll];
        pageScroll.clear();
        for (const [page, position] of saved) {
            if (!page.isConnected) continue;
            page.scrollLeft = position.left;
            page.scrollTop = position.top;
        }
    }

    function mergeIntervals(intervals) {
        const result = [];
        for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
            const last = result[result.length - 1];
            if (last && start <= last[1] + 0.05) last[1] = Math.max(last[1], end);
            else result.push([start, end]);
        }
        return result;
    }

    function subtractIntervals(intervals, masks) {
        let result = intervals;
        for (const [start, end] of masks) {
            result = result.flatMap(([a, b]) => {
                if (end <= a || start >= b) return [[a, b]];
                return [[a, Math.min(start, b)], [Math.max(end, a), b]].filter(([x, y]) => y - x > 0.05);
            });
        }
        return result;
    }

    function pageCoordinates(page) {
        const rect = page.getBoundingClientRect(), style = getComputedStyle(page);
        const dimension = (name, sides) => {
            let value = parseFloat(style[name]);
            if (!Number.isFinite(value)) return name === 'width' ? page.offsetWidth : page.offsetHeight;
            if (style.boxSizing !== 'border-box') for (const side of sides) {
                value += (parseFloat(style['padding' + side]) || 0) + (parseFloat(style['border' + side + 'Width']) || 0);
            }
            return value;
        };
        const width = dimension('width', ['Left', 'Right']), height = dimension('height', ['Top', 'Bottom']);
        const scaleX = width / rect.width, scaleY = height / rect.height;
        let left = rect.left, top = rect.top;
        const anchor = page.querySelector?.(':scope > .print-table');
        if (anchor?.offsetParent === page && Number.isFinite(scaleX) && Number.isFinite(scaleY) && scaleX > 0 && scaleY > 0) {
            const anchorStyle = getComputedStyle(anchor);
            const marginLeft = parseFloat(anchorStyle.marginLeft), marginTop = parseFloat(anchorStyle.marginTop);
            if (anchorStyle.transform === 'none' && marginLeft === 0 && marginTop === 0) {
                // Chromium's print fragment can retain a scrolled viewport origin
                // even after scrollLeft/Top AND offsetLeft/Top report zero. This
                // protected layout table starts at the paper's content-box origin.
                const r = anchor.getBoundingClientRect();
                if ([r.left, r.top, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0) {
                    const x = r.left - ((parseFloat(style.paddingLeft) || 0) + (parseFloat(style.borderLeftWidth) || 0)) / scaleX;
                    const y = r.top - ((parseFloat(style.paddingTop) || 0) + (parseFloat(style.borderTopWidth) || 0)) / scaleY;
                    // Preserve normal geometry byte-for-byte; subpixel layout rounding
                    // is not evidence of a stale print-fragment origin.
                    if (Math.abs((x - left) * scaleX) > 1) left = x;
                    if (Math.abs((y - top) * scaleY) > 1) top = y;
                }
            }
        }
        return {left, top, width, height, scaleX, scaleY};
    }

    function relativeRect(element, origin) {
        const r = element.getBoundingClientRect();
        const sx = origin.scaleX || 1, sy = origin.scaleY || 1;
        return {left:(r.left-origin.left)*sx, top:(r.top-origin.top)*sy, width:r.width*sx, height:r.height*sy};
    }

    function tableSegments(cells, origin) {
        const axes = {h: new Map(), v: new Map()};
        const add = (axis, at, start, end, hidden = false) => {
            // Cells on the same collapsed grid edge share layout coordinates.
            const key = Math.round(at * 64) / 64;
            if (!axes[axis].has(key)) axes[axis].set(key, {visible: [], hidden: []});
            axes[axis].get(key)[hidden ? 'hidden' : 'visible'].push([start, end]);
        };
        for (const cell of cells) {
            const r = relativeRect(cell, origin);
            const s = getComputedStyle(cell);
            if (!r.width || !r.height || s.visibility === 'hidden' || s.visibility === 'collapse') continue;
            const x = r.left, y = r.top;
            const transparent = side => s['border' + side + 'Style'] === 'none' || s['border' + side + 'Style'] === 'hidden' || s['border' + side + 'Color'] === 'transparent' || /,\s*0\)$/.test(s['border' + side + 'Color']);
            add('h', y, x, x + r.width, transparent('Top'));
            add('h', y + r.height, x, x + r.width, transparent('Bottom'));
            add('v', x, y, y + r.height, transparent('Left'));
            add('v', x + r.width, y, y + r.height, transparent('Right'));
        }
        const segments = [];
        for (const [axis, lines] of Object.entries(axes)) {
            for (const [at, {visible, hidden}] of lines) {
                for (const [start, end] of subtractIntervals(mergeIntervals(visible), mergeIntervals(hidden))) {
                    segments.push(axis === 'h' ? [start, at, end, at] : [at, start, at, end]);
                }
            }
        }
        // Use one page-wide coordinate grid instead of independently rounded cell edges.
        // Alignment changes are <= 0.5 CSS px and never change cell/text layout.
        return segments.map(segment => segment.map(Math.round));
    }

    function printFill(cell) {
        const s = getComputedStyle(cell);
        const channels = s.backgroundColor.match(/[\d.]+/g)?.map(Number);
        const text = s.color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
        if (!channels || (channels.length === 4 && channels[3] < 0.99) || s.backgroundImage !== 'none') return null;
        const rgb = channels.slice(0, 3);
        // Only dark/mid neutral gray fills. Keep colored fills, pale gray and white text backgrounds intact.
        if (Math.max(...rgb) - Math.min(...rgb) <= 12 && Math.min(...rgb) >= 80 && Math.max(...rgb) < 245 && text && Math.max(...text) < 180) return '#f5f5f5';
        return null;
    }

    function tableFills(cells, origin) {
        return cells.flatMap(cell => {
            const s = getComputedStyle(cell), r = relativeRect(cell, origin);
            const channels = s.backgroundColor.match(/[\d.]+/g)?.map(Number);
            if (!r.width || !r.height || s.visibility === 'hidden' || s.visibility === 'collapse' || s.backgroundImage !== 'none' || !channels || (channels.length === 4 && channels[3] < 0.99)) return [];
            const left = Math.round(r.left), top = Math.round(r.top);
            return [{left, top, width: Math.round(r.left + r.width) - left,
                height: Math.round(r.top + r.height) - top,
                fill: printFill(cell) || s.backgroundColor}];
        });
    }

    function extendTableFills(table, cells, origin) {
        const fills = tableFills(cells, origin);
        if (!fills.length) return;
        const r = relativeRect(table, origin), s = getComputedStyle(table);
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('xmlns', NS);
        svg.setAttribute('viewBox', `${r.left} ${r.top} ${r.width} ${r.height}`);
        svg.setAttribute('width', String(r.width));
        svg.setAttribute('height', String(r.height));
        for (const item of fills) {
            const rect = document.createElementNS(NS, 'rect');
            for (const [name, value] of Object.entries({x:item.left, y:item.top, width:item.width, height:item.height, fill:item.fill})) rect.setAttribute(name, String(value));
            svg.append(rect);
        }
        // Paint underneath cells, using the SAME snapped edge coordinates as the grid.
        // Native collapsed-border background clipping cannot leave a white seam here.
        // This is a table background, never a foreground overlay over text or images.
        const previous = Object.fromEntries(['image','size','position','repeat','origin','clip'].map(key => [key, s.getPropertyValue('background-' + key)]));
        changed.push({cell:table, style:table.getAttribute('style')});
        const values = {image:`url("data:image/svg+xml,${encodeURIComponent(svg.outerHTML)}")`, size:'100% 100%', position:'0px 0px', repeat:'no-repeat', origin:'border-box', clip:'border-box'};
        for (const [key, value] of Object.entries(values)) table.style.setProperty('background-' + key, `${value}, ${previous[key]}`, 'important');
    }

    function cleanup(options) {
        document.querySelectorAll('[' + ARTIFACT + ']').forEach(node => node.remove());
        document.querySelectorAll('[' + ATTRIBUTE + ']').forEach(node => node.removeAttribute(ATTRIBUTE));
        for (const {cell, style} of changed.splice(0)) {
            if (style === null) {
                cell.removeAttribute('style');
                // Flush Chromium's pending inline-CSS serialization: it may
                // otherwise materialize an empty style attribute after removal.
                if (cell.getAttribute('style') !== null) cell.removeAttribute('style');
            }
            else cell.setAttribute('style', style);
        }
        active = false;
        if (options?.restoreScroll !== false) {
            restorePageScroll();
        }
    }

    function prepare() {
        // beforeprint and the print-media transition both rebuild the vectors.
        // Keep the original screen scroll snapshot until the print transaction ends.
        cleanup({restoreScroll: false});
        try {
            const pages = document.querySelectorAll('#document-wrapper > .a4-page, #document-wrapper > .a4-page-landscape');
            resetPageScroll(pages);
            const plans = [];
            for (const page of pages) {
                // Native print preview may return viewport rectangles divided by display scale.
                // Convert all fills and edges back to the page's CSS layout pixels, not DPR.
                const bounds = pageCoordinates(page);
                if (!bounds.width || !bounds.height) continue;
                // Native borders retain the source colors, widths and dash patterns for styled clipboard tables.
                const tables = [...page.querySelectorAll(TABLES)].filter(table => !table.querySelector('[data-clipboard-border="true"]')).map(table => {
                    const cells = [...table.querySelectorAll('td, th')].filter(cell => cell.closest('table') === table);
                    return {table, cells, segments: tableSegments(cells, bounds)};
                }).filter(item => item.segments.length);
                if (!tables.length) continue;
                plans.push({page, bounds, tables});
            }
            if (!plans.length) return;
            for (const {page, bounds, tables} of plans) {
                const svg = document.createElementNS(NS, 'svg');
                svg.setAttribute(ARTIFACT, VERSION);
                svg.setAttribute('aria-hidden', 'true');
                svg.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);
                svg.style.cssText = `position:absolute!important;left:0!important;top:0!important;width:${bounds.width}px!important;height:${bounds.height}px!important;overflow:visible!important;pointer-events:none!important;z-index:100!important;`;
                const path = document.createElementNS(NS, 'path');
                // 20261201: real strokes instead of thin filled rectangles. PDF
                // readers apply stroke adjustment to strokes, so every grid line
                // renders with the same width at any viewer zoom; fractional
                // filled rectangles rendered as 1px or 2px (or almost vanished)
                // depending on where they fell on the pixel grid.
                path.setAttribute('d', tables.flatMap(item => item.segments).map(([x1, y1, x2, y2]) =>
                    `M${x1} ${y1}L${x2} ${y2}`).join(' '));
                path.setAttribute('fill', 'none');
                path.setAttribute('stroke', COLOR);
                path.setAttribute('stroke-width', String(WIDTH));
                path.setAttribute('stroke-linecap', 'square');
                path.setAttribute('data-grid-width', String(WIDTH));
                svg.append(path);
                page.append(svg);
                for (const {table, cells} of tables) {
                    extendTableFills(table, cells, bounds);
                    table.setAttribute(ATTRIBUTE, 'true');
                    for (const cell of cells) {
                        const fill = printFill(cell);
                        changed.push({cell, style: cell.getAttribute('style')});
                        // Do not repaint the darker saved fill on top of the lightened print fill.
                        cell.style.setProperty('box-shadow', 'none', 'important');
                        if (fill) cell.style.setProperty('background-color', fill, 'important');
                    }
                }
            }
            // Only suppress fallback borders once every vector layer has been built successfully.
            const style = document.createElement('style');
            style.setAttribute(ARTIFACT, VERSION);
            style.textContent = `#document-wrapper table[${ATTRIBUTE}] > :is(thead,tbody,tfoot) > tr > :is(td,th),#document-wrapper table[${ATTRIBUTE}] > tr > :is(td,th){border-color:transparent!important}`;
            document.head.append(style);
            active = true;
        } catch (error) {
            // Preserve native borders on failure, but do not re-scroll the paper
            // while print painting is still active. afterprint restores the screen.
            cleanup({restoreScroll: !(printRequested || window.__v34PrintActive === true || window.matchMedia?.('print')?.matches)});
            console.error('PDF table grid preparation failed', error);
        }
    }

    // Never store print layers or temporary cell styles in a document snapshot.
    function cleanSnapshot(html) {
        if (!active || typeof html !== 'string') return html;
        const host = document.createElement('template');
        host.innerHTML = html;
        host.content.querySelectorAll('[' + ARTIFACT + ']').forEach(node => node.remove());
        host.content.querySelectorAll('[' + ATTRIBUTE + ']').forEach(node => node.removeAttribute(ATTRIBUTE));
        // Callers serialize the wrapper in DOM order; data-uid is not unique across paginated cells.
        const originals = [...document.querySelectorAll('#document-wrapper :is(table,td,th)')];
        const copies = [...host.content.querySelectorAll('#document-wrapper :is(table,td,th)')];
        const target = copies.length ? copies : [...host.content.querySelectorAll('table,td,th')];
        if (target.length === originals.length) {
            const saved = new Map(changed.map(item => [item.cell, item.style]));
            originals.forEach((cell, index) => {
                if (!saved.has(cell)) return;
                const style = saved.get(cell);
                if (style === null) target[index].removeAttribute('style');
                else target[index].setAttribute('style', style);
            });
        }
        return host.innerHTML;
    }

    let printRequested = false;
    window.addEventListener('beforeprint', () => {
        printRequested = true;
        prepare();
    });
    window.addEventListener('afterprint', () => {
        printRequested = false;
        cleanup();
    });
    // Chromium fires beforeprint while screen CSS is still active. Its print
    // media change runs before PDF painting, after print borders/padding/zoom
    // have taken effect. Rebuild from that FINAL geometry, restoring the old
    // temporary layers first. Do not change the native layout or vector width.
    const printMedia = window.matchMedia?.('print');
    const onPrintMediaChange = event => {
        if (!printRequested) return;
        if (event.matches) prepare();
        else {
            printRequested = false;
            cleanup();
        }
    };
    if (printMedia?.addEventListener) printMedia.addEventListener('change', onPrintMediaChange);
    else if (printMedia?.addListener) printMedia.addListener(onPrintMediaChange);
    const originalSanitize = window.sanitizeHTML;
    if (typeof originalSanitize === 'function') {
        window.sanitizeHTML = function (html, ...args) {
            return originalSanitize.call(this, cleanSnapshot(html), ...args);
        };
    }
    window.PDFTableGrid = Object.freeze({version: VERSION, prepare, cleanup, pageCoordinates, tableSegments, tableFills, mergeIntervals, subtractIntervals});
})();
