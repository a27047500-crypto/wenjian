/* Comment references are logical text positions, never a retained browser selection.
 * Existing saved comment spans/data remain unchanged. No network writes here. */
(function (host) {
    'use strict';
    const ATTR = 'data-comment-source';
    const EXCLUDED = '.no-print, .comment-badge, [data-pagination-format-selection-marker], button, input, select, textarea, [contenteditable="false"]:not(.editable-table-wrapper)';
    const ZERO = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/;
    const normalize = s => String(s).split('').filter(c => !ZERO.test(c)).join('').replace(/\u00a0/g, ' ');
    const uid = () => 'cs-' + (host.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2));

    function mergeSources(target, source) {
        if (!target || !source) return;
        const ids = new Set(`${target.getAttribute(ATTR) || ''} ${source.getAttribute(ATTR) || ''}`.split(/\s+/).filter(Boolean));
        if (ids.size) target.setAttribute(ATTR, [...ids].join(' '));
    }

    function includesReferenceText(part, el) {
        if (!el || el.closest(EXCLUDED)) return false;
        const wrapper = el.closest('.editable-table-wrapper[contenteditable="false"]');
        if (!wrapper) return true;
        // The wrapper protects the table structure. Only an editable cell inside it
        // can own this text; a surrounding paragraph must not absorb its contents.
        const cell = el.closest('td, th');
        return cell?.contentEditable === 'true' && wrapper.contains(cell) && cell.contains(part);
    }

    function rootFor(node) {
        const el = node?.nodeType === 3 ? node.parentElement : node;
        const root = el?.closest?.('td[contenteditable], th[contenteditable], .para-text[contenteditable], .rich-text-content[contenteditable], [contenteditable="true"]');
        return root?.closest('#document-wrapper') && includesReferenceText(root, el) ? root : null;
    }

    function logicalPeers(root) {
        const doc = root.ownerDocument;
        const select = (attr, value) => value ? [...doc.querySelectorAll(`[${attr}="${host.CSS.escape(value)}"]`)] : [];
        const rowspan = root.dataset.paginationRowspanKey;
        if (rowspan) return select('data-pagination-rowspan-key', rowspan);
        if (root.matches('td,th')) {
            const row = root.parentElement;
            const key = row.dataset.editorRowFragmentKey || row.dataset.paginationRowFragmentKey;
            const column = root.dataset.editorRowFragmentColumn || root.dataset.paginationRowFragmentColumn;
            if (key && column !== undefined) {
                return [...doc.querySelectorAll('tr')].filter(r => (r.dataset.editorRowFragmentKey || r.dataset.paginationRowFragmentKey) === key)
                    .flatMap(r => [...r.cells].filter(c => (c.dataset.editorRowFragmentColumn || c.dataset.paginationRowFragmentColumn) === column));
            }
        } else {
            const block = root.closest('[data-pagination-logical-block-id]');
            if (block) {
                const selector = root.matches('.para-text') ? '.para-text' : '.rich-text-content';
                const peers = select('data-pagination-logical-block-id', block.dataset.paginationLogicalBlockId)
                    .map(b => b.querySelector(selector)).filter(Boolean);
                if (peers.includes(root)) return peers;
            }
        }
        return [root];
    }

    function partsFor(key, doc = host.document) {
        if (!key) return [];
        return [...doc.querySelectorAll(`#document-wrapper [${ATTR}~="${host.CSS.escape(key)}"]`)]
            .filter(el => !el.parentElement?.closest(`[${ATTR}~="${host.CSS.escape(key)}"]`));
    }

    function textMap(parts) {
        const segments = [];
        let text = '';
        for (const part of parts) {
            const walker = part.ownerDocument.createTreeWalker(part, 4, {
                acceptNode(node) { return includesReferenceText(part, node.parentElement) ? 1 : 2; }
            });
            for (let node; (node = walker.nextNode());) {
                const positions = [];
                let value = '';
                for (let i = 0; i < node.length; i++) {
                    if (ZERO.test(node.data[i])) continue;
                    positions.push(i);
                    value += node.data[i] === '\u00a0' ? ' ' : node.data[i];
                }
                if (!value) continue;
                segments.push({node, part, start: text.length, end: text.length + value.length, positions});
                text += value;
            }
        }
        return {text, segments};
    }

    function capture(range) {
        if (!range || range.collapsed || !range.startContainer.isConnected || !range.endContainer.isConnected) return null;
        const startRoot = rootFor(range.startContainer), endRoot = rootFor(range.endContainer);
        if (!startRoot || !endRoot) return null;
        const peers = logicalPeers(startRoot);
        if (startRoot !== endRoot && !peers.includes(endRoot)) return null;
        if (startRoot !== endRoot) {
            const walker = startRoot.ownerDocument.createTreeWalker(range.commonAncestorContainer, 4);
            for (let node; (node = walker.nextNode());) {
                const owner = rootFor(node);
                if (owner && !peers.includes(owner) && node.textContent.trim() && range.intersectsNode(node)) return null;
            }
        }
        const key = startRoot.getAttribute(ATTR)?.split(' ')[0] || uid();
        peers.forEach(p => { const marker = p.ownerDocument.createElement('span'); marker.setAttribute(ATTR, key); mergeSources(p, marker); });
        const map = textMap(partsFor(key, startRoot.ownerDocument));
        let start = -1, end = -1;
        for (const s of map.segments) {
            if (!range.intersectsNode(s.node)) continue;
            const lo = s.node === range.startContainer ? range.startOffset : 0;
            const hi = s.node === range.endContainer ? range.endOffset : s.node.length;
            const indices = s.positions.map((p, i) => p >= lo && p < hi ? i : -1).filter(i => i >= 0);
            if (!indices.length) continue;
            if (start < 0) start = s.start + indices[0];
            end = s.start + indices.at(-1) + 1;
        }
        const quote = map.text.slice(start, end);
        if (start < 0 || end <= start || !quote.trim()) return null;
        return {version: 1, key, start, end, quote, before: map.text.slice(Math.max(0, start - 32), start), after: map.text.slice(end, end + 32), atStart: start === 0, atEnd: end === map.text.length};
    }

    // Require exact quote AND context, including at the original offset. Never
    // silently retarget another repeated occurrence after the original is edited.
    function locate(text, anchor) {
        if (!anchor?.quote || typeof anchor.quote !== 'string' || typeof anchor.before !== 'string' || typeof anchor.after !== 'string') return -1;
        const matches = [];
        for (let i = text.indexOf(anchor.quote); i >= 0; i = text.indexOf(anchor.quote, i + 1)) {
            const end = i + anchor.quote.length;
            if ((anchor.atStart && i !== 0) || (anchor.atEnd && end !== text.length)) continue;
            if (text.slice(Math.max(0, i - anchor.before.length), i) === anchor.before && text.slice(end, end + anchor.after.length) === anchor.after) matches.push(i);
            if (matches.length > 1) return -1;
        }
        return matches.length === 1 ? matches[0] : -1;
    }

    function resolve(anchor, doc = host.document) {
        if (!anchor || anchor.version !== 1 || typeof anchor.key !== 'string' || !anchor.key) return null;
        const map = textMap(partsFor(anchor.key, doc));
        const start = locate(map.text, anchor);
        if (start < 0) return null;
        const end = start + anchor.quote.length;
        const ranges = map.segments.filter(s => s.end > start && s.start < end).map(s => {
            const range = doc.createRange();
            range.setStart(s.node, s.positions[Math.max(0, start - s.start)]);
            range.setEnd(s.node, s.positions[Math.min(s.positions.length, end - s.start) - 1] + 1);
            return range;
        });
        return ranges.length ? {ranges, text: anchor.quote} : null;
    }

    const PREFIX = 'sop-comment-draft-v1:';
    const LIMITS = {days: 7, entries: 30, bytes: 1024 * 1024, text: 10000};
    function draftStore(storage, context, tab) {
        const base = JSON.stringify([context.user, context.docId || context.templateKey, context.branch || '', tab]);
        const keyFor = slot => PREFIX + base + ':' + slot;
        function prune() {
            const entries = [];
            for (let i = 0; i < storage.length; i++) {
                const key = storage.key(i);
                if (!key?.startsWith(PREFIX)) continue;
                try {
                    const raw = storage.getItem(key), value = JSON.parse(raw);
                    entries.push({key, raw, at: Number(value.at) || 0});
                } catch { entries.push({key, raw: '', at: 0}); }
            }
            entries.sort((a,b) => b.at - a.at);
            let bytes = 0;
            entries.forEach((e, i) => {
                bytes += e.raw.length * 2;
                if (i >= LIMITS.entries || bytes > LIMITS.bytes || e.at < Date.now() - LIMITS.days * 86400000) storage.removeItem(e.key);
            });
        }
        return {
            read(slot) { try { prune(); return JSON.parse(storage.getItem(keyFor(slot)) || 'null')?.value || null; } catch { return null; } },
            write(slot, value) {
                try {
                    if (String(value.text || '').length > LIMITS.text) return false;
                    prune();
                    storage.setItem(keyFor(slot), JSON.stringify({at: Date.now(), value}));
                    prune();
                    return storage.getItem(keyFor(slot)) !== null;
                } catch { return false; }
            },
            remove(slot) { try { storage.removeItem(keyFor(slot)); } catch {} }
        };
    }
    const api = {capture, resolve, mergeSources, normalize, locate, draftStore, LIMITS};
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else host.EditorCommentState = api;
})(typeof window === 'undefined' ? globalThis : window);
