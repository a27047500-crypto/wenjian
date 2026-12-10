(function () {
  "use strict";

  const scriptUrl = document.currentScript?.src || new URL("./unified-login.js", window.location.href).href;
  const assetBase = new URL("./", scriptUrl);
  const productNumbers = [
    "424", "425", "426", "427", "428", "429", "430", "431", "432",
    "433", "434", "435", "436", "437", "438", "439", "440",
  ];
  const productFiles = {
    424: "微信图片_20260711232236_424_1_cutout.webp",
    425: "微信图片_20260711232237_425_1_cutout.webp",
    426: "微信图片_20260711232238_426_1_cutout.webp",
    427: "微信图片_20260711232239_427_1_cutout.webp",
    428: "微信图片_20260711232240_428_1_cutout.webp",
    429: "微信图片_20260711232240_429_1_cutout.webp",
    430: "微信图片_20260711232241_430_1_cutout.webp",
    431: "微信图片_20260711232242_431_1_cutout.webp",
    432: "微信图片_20260711232243_432_1_cutout.webp",
    433: "微信图片_20260711232246_433_1_cutout.webp",
    434: "微信图片_20260711232247_434_1_cutout.webp",
    435: "微信图片_20260711232248_435_1_cutout.webp",
    436: "微信图片_20260711232249_436_1_cutout.webp",
    437: "微信图片_20260711232250_437_1_cutout.webp",
    438: "微信图片_20260711232250_438_1_cutout.webp",
    439: "微信图片_20260711232251_439_1_cutout.webp",
    440: "微信图片_20260711232252_440_1_cutout.webp",
  };

  const assetUrl = (path) => new URL(path, assetBase).href;
  const productUrl = (number) => assetUrl(`auth-products/${productFiles[number]}`);

  function preloadAssets() {
    const sources = [
      ...productNumbers.map(productUrl),
      assetUrl("auth-mascots/damang-step-heart.webp"),
    ];
    sources.forEach((source) => {
      const link = document.createElement("link");
      link.rel = "preload";
      link.as = "image";
      link.href = source;
      document.head.appendChild(link);
      const image = new Image();
      image.decoding = "async";
      image.src = source;
    });
  }

  function createReelWall() {
    const groups = [
      productNumbers.slice(0, 6),
      productNumbers.slice(6, 12),
      productNumbers.slice(12),
    ];
    const wall = document.createElement("div");
    wall.className = "ul-reel-wall";
    wall.setAttribute("aria-hidden", "true");

    groups.forEach((group, index) => {
      const strip = document.createElement("div");
      strip.className = `ul-strip ${index === 1 ? "down" : "up"}`;
      strip.style.setProperty("--ul-dur", ["52s", "66s", "58s"][index]);
      const track = document.createElement("div");
      track.className = "ul-strip-track";

      [0, 1].forEach(() => {
        group.forEach((number) => {
          const frame = document.createElement("div");
          frame.className = "ul-frame";
          const image = document.createElement("img");
          image.src = productUrl(number);
          image.alt = "";
          image.loading = "eager";
          image.decoding = "async";
          if (index < 2) image.fetchPriority = "high";
          const tag = document.createElement("span");
          tag.className = "ul-fno";
          tag.textContent = `FR-${number}`;
          frame.append(image, tag);
          track.appendChild(frame);
        });
      });

      strip.appendChild(track);
      wall.appendChild(strip);
    });
    return wall;
  }

  function createBrand() {
    const brand = document.createElement("div");
    brand.className = "ul-brand";
    brand.innerHTML = `
      <svg viewBox="20 29 104 122" aria-hidden="true">
        <path d="m70 148.127c-22.4 0-42-18.6-46-45.9-4-27.7 8.7-57.4 44.3-69.8 2.9.1 2.3 3.8 2.3 5.8v10c-1.1 2-5.6.8-5.3 3.7 1.7 3.4 4.8 6 7.1 9 3.3 4 7.1 7.7 10.1 12 .9 3-2.4 4.8-3.9 7L61 100.3c-1.9 2.2-4.2-.4-5.4-2-1.9-2.4-4.5-4.4-5.7-7.3.1-2.8 2.8-4.4 4.3-6.6 2.6-3.2 5.6-6 7.8-9.4.6-3-2.8-4.8-4.2-7-2.4-2.5-4.3-5.6-7.1-7.4-2.4-.7-3.7 2.4-5.1 3.9-8.9 12.9-10.1 28.7-5.9 40.1 3.4 11 11.3 21.1 22.3 25.3 2.3 1.1 4.8 1.5 7.2 2.1 2.3 1.6 1.2 4.9 1.5 7.3-.2 2.9.5 6.1-.7 8.8z" fill="#0b0b0b"/>
        <path d="M83 148c-2 .3-5.2 1.9-6.3-.6-.8-3.8-.2-7.8-.4-11.7-.3-2.1 1-4.2 3.3-4.3 2.1-.1 2.7-2.5 1.2-3.8L64.7 108.7c-1.7-2.9 1.8-5.1 3.3-7.2l18-20.7c2-2 4 .6 5.2 2 1.9 2.4 4.4 4.4 5.7 7.2.2 3-2.9 4.8-4.4 7-2.5 3-5.3 5.8-7.5 9-.9 3 2.5 4.8 3.9 7 2.4 2.5 4.4 5.5 7.2 7.6 2.7.6 4.1-2.7 5.6-4.4 7.4-11 9.7-27 4.9-41.2-3.9-11.4-13-21.5-24.9-24.8-2-.6-5.1-.5-5.3-3.2-.1-4.2-.3-8.4.1-12.6.6-2.9 4-1.8 5.9-1.3 28.9 5.8 45.9 38.5 40.4 69.5-4.6 27.3-19.5 41-34.4 43.8-1.7.8-3.6 1.1-5.4 1.6z" fill="#0b0b0b"/>
      </svg>
      <span class="ul-brand__en">HOLLYLAND</span>
      <span class="ul-brand__cn">猛玛</span>
    `;
    return brand;
  }

  function createMascot() {
    const stage = document.createElement("div");
    stage.className = "ul-heart-stage";
    stage.setAttribute("aria-hidden", "true");
    stage.innerHTML = `
      <div class="ul-heart-rise">
        <img src="${assetUrl("auth-mascots/damang-step-heart.webp")}" alt="" loading="eager" fetchpriority="high">
      </div>
    `;
    return stage;
  }

  function normalizeField(input, labelText, placeholder) {
    let holder = input.closest("label,.field,.login-field");
    if (!holder || holder.parentElement === input) {
      holder = document.createElement("div");
      input.parentNode.insertBefore(holder, input);
      holder.appendChild(input);
    }
    holder.classList.add("ul-field");
    let label = holder.tagName === "LABEL" ? holder : holder.querySelector("label");
    if (!label) {
      label = document.createElement("label");
      holder.insertBefore(label, input);
    }
    label.textContent = labelText;
    label.appendChild(input);
    input.classList.add("ul-input");
    input.placeholder = placeholder;
    return holder;
  }

  function mount(config) {
    const root = document.querySelector(config.root);
    if (!root || root.dataset.unifiedMounted) return Boolean(root);
    const form = root.querySelector(config.form);
    const username = root.querySelector(config.username);
    const password = root.querySelector(config.password);
    const submit = root.querySelector(config.submit);
    if (!form || !username || !password || !submit) return false;

    root.dataset.unifiedMounted = "1";
    if (config.hideWhenAuthenticated) root.dataset.ulHideWhenAuthenticated = "1";
    root.classList.add("unified-login");
    root.setAttribute("aria-label", "账号登录");

    const error = config.error ? root.querySelector(config.error) : null;
    const keep = [username, password, submit, error].filter(Boolean);
    Array.from(form.children).forEach((child) => {
      if (!keep.some((node) => node === child || child.contains(node))) child.classList.add("ul-obsolete");
    });
    if (config.hide) root.querySelectorAll(config.hide).forEach((node) => node.classList.add("ul-obsolete"));

    const usernameField = normalizeField(username, "账号", "请输入账号");
    const passwordField = normalizeField(password, "密码", "请输入密码");
    const buttonLabel = submit.querySelector("[data-login-label], span") || submit;
    buttonLabel.setAttribute?.("data-login-label", "");
    buttonLabel.textContent = "登 录";
    submit.querySelectorAll(".portal-icon").forEach((icon) => icon.classList.add("ul-obsolete"));
    submit.classList.add("ul-submit");
    submit.style.setProperty("background", "#3b6cff", "important");
    submit.style.setProperty("color", "#fff", "important");
    submit.style.setProperty("border", "0", "important");
    submit.style.setProperty("border-radius", "12px", "important");
    submit.style.setProperty("box-shadow", "0 12px 28px -10px rgba(59,108,255,.55)", "important");
    if (error) error.classList.add("ul-error");

    const originalSubmitParent = submit.parentElement;
    form.insertBefore(usernameField, form.firstChild);
    usernameField.after(passwordField);
    if (error) passwordField.after(error);
    form.appendChild(submit);
    if (originalSubmitParent && originalSubmitParent !== form && !originalSubmitParent.children.length) {
      originalSubmitParent.classList.add("ul-obsolete");
    }

    const panel = document.createElement("div");
    panel.className = "ul-panel";
    const card = document.createElement("section");
    card.className = "ul-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", "账号登录");
    form.classList.add("ul-form");
    card.append(createBrand(), createMascot(), form);
    panel.appendChild(card);

    Array.from(root.children).forEach((node) => node.classList.add("ul-obsolete"));
    root.append(createReelWall(), panel);

    if (document.body.classList.contains("logged-out") && !username.value) {
      window.requestAnimationFrame(() => username.focus({ preventScroll: true }));
    }
    return true;
  }

  function auto(config) {
    const run = () => mount(config);
    run();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", run, { once: true });
    }
  }

  window.UnifiedLogin = { mount, auto };
  try {
    preloadAssets();
  } catch (error) {
    console.warn("Unified login image preload skipped.", error);
  }

  auto({
    root: "#loginOverlay",
    form: ".login-card",
    username: "#usernameInput",
    password: "#passwordInput",
    submit: "#submitLoginBtn",
    error: "#loginFeedback",
    hide: "#closeLoginBtn",
    hideWhenAuthenticated: true,
  });
})();
