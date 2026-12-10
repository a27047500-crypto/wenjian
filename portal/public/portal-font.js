// Compatibility with Portal entries that load the font through this script.
(() => {
  const href = '/sop/fonts/harmonyos/ui.css?v=9be8a52fe96883fc709b';
  if (Array.from(document.styleSheets).some(sheet => sheet.href === new URL(href, location.origin).href)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
})();
