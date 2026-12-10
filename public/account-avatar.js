(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const dialog = byId("accountAvatarDialog");
  const trigger = byId("portalAccountTrigger");
  const railFace = byId("portalAccountAvatar");
  const preview = byId("accountAvatarPreview");
  const upload = byId("accountAvatarUpload");
  const fileInput = byId("accountAvatarFile");
  const save = byId("accountAvatarSave");
  const choices = byId("accountAvatarChoices");
  const presets = new Map([
    ["dcc", "蓝衣记录员"], ["qsa", "绿衣检查员"], ["ysp", "橙衣联络员"],
    ["ccc", "蓝帽巡检员"], ["qms", "橙衣评审员"], ["cal", "绿衣工程师"], ["legal", "眼镜核验员"]
  ]);
  let account = null;
  let draft = null;
  let selection = 0;
  let preparing = false;

  function drawFace(target, value) {
    if (value === null && account.isCat) {
      target.replaceChildren(byId("adminCatAvatar").content.cloneNode(true));
      return;
    }
    const src = value?.imageData || (presets.has(value?.preset) && "./avatar-preset-" + value.preset + ".png");
    if (src) {
      const image = new Image();
      image.alt = "";
      image.src = src;
      target.replaceChildren(image);
    } else {
      target.textContent = Array.from(account.name.trim())[0] || "我";
    }
  }

  function sameFace(a, b) {
    return a?.preset === b?.preset && a?.imageData === b?.imageData;
  }

  function status(message) {
    const error = byId("accountAvatarError");
    error.textContent = message;
    error.hidden = !message;
  }

  function updateControls() {
    const busy = Boolean(account?.saving);
    const loading = Boolean(account?.loading);
    upload.disabled = busy || loading;
    save.disabled = busy || loading || preparing || sameFace(draft, account?.value);
    byId("accountAvatarCancel").disabled = busy;
    byId("accountAvatarClose").disabled = busy;
    dialog.setAttribute("aria-busy", String(busy || loading || preparing));
    for (const button of choices.children) {
      button.disabled = busy || loading;
      const key = draft?.preset || (!draft ? "default" : "");
      button.setAttribute("aria-pressed", String(button.dataset.avatarChoice === key));
    }
  }

  function selectFace(value) {
    draft = value;
    drawFace(preview, draft);
    updateControls();
  }

  async function request(owner, options) {
    const response = await fetch("/api/me/avatar", {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      ...options,
      headers: {"X-Avatar-Account": encodeURIComponent(owner.id), ...options?.headers}
    });
    const data = await response.json();
    if (!response.ok || !Object.hasOwn(data, "avatar")) throw new Error(data.error || "头像暂时无法读取，请重试");
    return data.avatar;
  }

  function load(owner) {
    if (owner.loading) return owner.loading;
    owner.loading = request(owner).then(value => {
      if (owner !== account) return;
      if (!sameFace(value, owner.value)) {
        owner.value = value;
        drawFace(railFace, value);
      }
      if (dialog.open) selectFace(owner.value);
    }).catch(() => {
      if (owner === account && dialog.open) status("头像暂时无法读取，请关闭后重试");
    }).finally(() => {
      owner.loading = null;
      if (owner === account && dialog.open) updateControls();
    });
    return owner.loading;
  }

  function setUser(user) {
    const id = user?.username;
    if (account?.id === id) return;
    ++selection;
    if (dialog.open) dialog.close();
    account = null;
    railFace.replaceChildren();
    trigger.classList.remove("cat-account");
    if (!id) return;
    const name = String(user.displayName || id);
    account = {id, name, isCat: user.role === "admin" && id.toLowerCase() === "admin", value: null, loading: null, saving: false};
    trigger.classList.toggle("cat-account", account.isCat);
    trigger.setAttribute("aria-label", name + "，更换头像");
    drawFace(railFace, null);
    load(account);
  }

  function makeChoice(key, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.avatarChoice = key;
    button.title = label;
    button.setAttribute("aria-label", label);
    drawFace(button, key === "default" ? null : {preset: key});
    return button;
  }

  trigger.addEventListener("click", () => {
    if (!account || dialog.open) return;
    preparing = false;
    status("");
    byId("portalAccountMenu").open = false;
    choices.replaceChildren(makeChoice("default", "恢复默认头像"), ...Array.from(presets, ([key, label]) => makeChoice(key, label)));
    selectFace(account.value);
    trigger.setAttribute("aria-expanded", "true");
    dialog.showModal();
    load(account);
    updateControls();
  });
  function dismiss() {
    if (!account?.saving) dialog.close();
  }
  byId("accountAvatarClose").addEventListener("click", dismiss);
  byId("accountAvatarCancel").addEventListener("click", dismiss);
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX >= r.right || event.clientY < r.top || event.clientY >= r.bottom) dismiss();
  });
  dialog.addEventListener("cancel", event => { if (account?.saving) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    ++selection;
    fileInput.value = "";
    preparing = false;
    draft = null;
    preview.replaceChildren();
    trigger.setAttribute("aria-expanded", "false");
    if (account) trigger.focus({preventScroll:true});
  });
  choices.addEventListener("click", event => {
    const button = event.target.closest("[data-avatar-choice]");
    if (!button || button.disabled) return;
    ++selection;
    preparing = false;
    status("");
    const key = button.dataset.avatarChoice;
    selectFace(key === "default" ? null : {preset: key});
  });

  // Preserve small animated PNGs. Other photographs use the same square crop as Portal.
  function isAnimatedPng(buffer) {
    const view = new DataView(buffer);
    if (view.byteLength < 33 || view.getUint32(0) !== 0x89504e47) return false;
    for (let offset = 8; offset + 12 <= view.byteLength;) {
      const size = view.getUint32(offset);
      const type = view.getUint32(offset + 4);
      if (size > view.byteLength - offset - 12 || type === 0x49444154) return false;
      if (type === 0x6163544c) return true;
      offset += size + 12;
    }
    return false;
  }

  async function prepareAvatar(file) {
    if (!["image/jpeg", "image/png", "image/apng", "image/webp"].includes(file.type)) throw new Error("请选择 JPG、PNG 或 WebP 图片");
    if (file.size > 10 * 1024 * 1024) throw new Error("图片超过 10 MB，请选择较小的图片");
    if (file.type.includes("png") && isAnimatedPng(await file.arrayBuffer())) {
      if (file.size > 512 * 1024) throw new Error("动态 PNG 超过 512 KB，请选择较小的动图");
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("未能读取图片"));
        reader.readAsDataURL(new Blob([file], {type:"image/png"}));
      });
    }
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const side = Math.min(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 256, 256);
      return canvas.toDataURL("image/png");
    } catch {
      throw new Error("未能读取这张图片，请重新选择");
    } finally {
      bitmap?.close();
    }
  }

  upload.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file || !account || !dialog.open) return;
    const ticket = ++selection;
    fileInput.value = "";
    preparing = true;
    status("");
    updateControls();
    try {
      const imageData = await prepareAvatar(file);
      if (ticket === selection) selectFace({imageData});
    } catch (error) {
      if (ticket === selection) status(error.message);
    } finally {
      if (ticket === selection) { preparing = false; updateControls(); }
    }
  });

  save.addEventListener("click", async () => {
    if (!account || save.disabled) return;
    const owner = account;
    owner.saving = true;
    status("");
    updateControls();
    try {
      const value = await request(owner, {method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({avatar:draft})});
      if (owner !== account) return;
      owner.value = value;
      drawFace(railFace, value);
      dialog.close();
    } catch (error) {
      if (owner === account) status(error.message || "头像保存失败，请重试");
    } finally {
      owner.saving = false;
      if (owner === account) updateControls();
    }
  });

  window.AccountAvatar = {setUser};
})();
