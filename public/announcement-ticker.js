(() => {
  "use strict";
  const viewport = document.getElementById("portalNewsTitle");
  const text = document.createElement("span");
  viewport.replaceChildren(text);
  let movement;
  let distance = -1;
  let paused = false;

  function measure() {
    if (!viewport.clientWidth) return;
    const overflow = Math.max(0, text.offsetWidth - viewport.clientWidth);
    if (distance === overflow) return;
    distance = overflow;
    movement?.cancel();
    movement = null;
    if (!overflow || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    movement = text.animate([
      { transform: "translateX(0)", offset: 0 },
      { transform: "translateX(0)", offset: .14 },
      { transform: "translateX(-" + overflow + "px)", offset: .84 },
      { transform: "translateX(-" + overflow + "px)", offset: 1 }
    ], { duration: 7400, fill: "both" });
    if (paused) movement.pause();
  }

  function show(title) {
    if (text.textContent !== title) {
      distance = -1;
      text.textContent = title;
      viewport.title = title;
    }
    measure();
  }

  function setPaused(value) {
    paused = Boolean(value);
    if (!movement) return;
    if (paused && movement.playState === "running") movement.pause();
    if (!paused && movement.playState === "paused") movement.play();
  }
  const observer = new ResizeObserver(measure);
  observer.observe(viewport);
  observer.observe(text);
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => {
    distance = -1;
    measure();
  });
  window.FileAnnouncementTicker = {show, setPaused};
})();
