// The outermost file-platform document owns screen density. An embedded view
// already scales with its frame, and a portal outside the platform owns its own UI.
(() => {
    // Shared by standalone specialty boards and document editors as well as the file platform.
    if (!document.querySelector('script[data-layout-zoom]')) {
        const layout = document.createElement('script');
        layout.dataset.layoutZoom = '';
        layout.src = new URL('layout-zoom.js?v=5c83267816b280a488a7', document.currentScript.src).href;
        layout.async = false;
        document.head.append(layout);
    }
    const platform = navigator.userAgentData?.platform || navigator.platform;
    if (/^Win/i.test(platform)) {
        document.documentElement.dataset.platformOs = 'windows';
    }
    if (/^(Mac|iPhone|iPad|iPod)/i.test(platform) || /Mac OS X|iPhone|iPad/.test(navigator.userAgent || '')) {
        document.documentElement.dataset.platformOs = 'apple';
    }

    let ancestor = window;
    let inherited = false;
    while (ancestor !== ancestor.parent) {
        ancestor = ancestor.parent;
        try {
            if (ancestor.document.documentElement.hasAttribute('data-platform-display')) {
                inherited = true;
                break;
            }
        } catch {
            break;
        }
    }
    document.documentElement.dataset.platformDisplay = inherited ? 'embedded' : 'root';
    window.PlatformDisplay = {
        layoutScale() {
            return Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
        }
    };
})();
