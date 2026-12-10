(() => {
  "use strict";

  const endpoint = "/api/platform/sop-guide";
  const maxSize = 20 * 1024 * 1024;
  const byId = (id) => document.getElementById("workbenchGuide" + id);
  const dialog = byId("Dialog");
  const preview = byId("Preview");
  const upload = byId("Upload");
  const download = byId("Download");
  const fileInput = byId("File");
  const rename = byId("Rename");
  const renameForm = byId("RenameForm");
  const titleInput = byId("TitleInput");
  const heading = byId("Title");
  const defaultTitle = heading.textContent;
  let account = "";
  let guide = null;
  let request;
  let previewRequest;
  let uploading = false;
  let savingTitle = false;

  function message(text, error = false) {
    const status = byId("Message");
    status.textContent = text;
    status.hidden = !text;
    status.dataset.error = String(error);
  }

  function clearPreview() {
    previewRequest?.abort();
    preview.replaceChildren();
  }

  async function readJson(response) {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "请求失败，请重试");
    return data;
  }

  async function showPreview(item) {
    clearPreview();
    const url = endpoint + "/content?v=" + encodeURIComponent(item.updatedAt);
    if (item.previewType === "image") {
      const image = new Image();
      image.alt = item.name;
      image.addEventListener("error", () => {
        if (image.isConnected) message("图片未能载入，可下载原文件查阅。", true);
      });
      preview.append(image);
      image.src = url;
    } else if (item.previewType === "text") {
      const controller = new AbortController();
      previewRequest = controller;
      try {
        message("正在载入正文…");
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const text = await response.text();
        if (controller.signal.aborted) return;
        const contents = document.createElement("pre");
        contents.textContent = text;
        preview.append(contents);
        message("");
      } catch {
        if (!controller.signal.aborted) message("正文未能载入，可下载原文件查阅。", true);
      }
    } else if (item.previewType === "pdf" && navigator.pdfViewerEnabled !== false) {
      const frame = document.createElement("iframe");
      frame.title = item.name;
      frame.src = url;
      preview.append(frame);
    } else {
      message("当前浏览器请下载原文件查阅。");
    }
  }

  function display() {
    const item = guide?.item;
    const canUpload = !!guide?.canUpload;
    const title = guide?.title || defaultTitle;
    byId("Label").textContent = title;
    byId("Open").title = title;
    heading.textContent = title;
    rename.hidden = !canUpload || !renameForm.hidden;
    rename.disabled = uploading || savingTitle;
    if (!dialog.open) return;
    byId("Name").textContent = item?.name || (guide ? "暂未上传操作指导" : "");
    upload.hidden = !canUpload;
    upload.disabled = uploading || savingTitle || !renameForm.hidden;
    upload.textContent = uploading ? "正在上传…" : item ? "更换文件" : "上传文件";
    download.hidden = !item;
    if (item) {
      download.href = endpoint + "/download";
      download.download = item.name;
      message("");
      showPreview(item);
    } else {
      clearPreview();
      download.removeAttribute("href");
      message(guide ? (canUpload ? "支持 PDF、Word（.docx）、PNG、JPG，最大 20 MB。" : "") : "正在读取…");
    }
  }

  async function loadGuide() {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    try {
      const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
      const data = await readJson(response);
      if (controller.signal.aborted) return;
      guide = data;
      display();
    } catch {
      if (controller.signal.aborted) return;
      guide = null;
      display();
      if (dialog.open) message("读取操作指导失败，请关闭后重试。", true);
    }
  }

  byId("Open").addEventListener("click", () => {
    dialog.showModal();
    if (uploading || savingTitle) {
      display();
    } else {
      // Recheck on each visit so readers see replacements made by another account.
      display();
      loadGuide();
    }
  });
  byId("Close").addEventListener("click", () => dialog.close());
  function finishRename(restoreFocus) {
    renameForm.hidden = true;
    heading.hidden = false;
    rename.hidden = !guide?.canUpload;
    upload.disabled = uploading;
    titleInput.setCustomValidity("");
    if (restoreFocus && dialog.open) rename.focus();
  }
  dialog.addEventListener("close", () => {
    clearPreview();
    finishRename(false);
  });
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (!renameForm.hidden) {
      event.preventDefault();
      if (!savingTitle) finishRename(true);
    }
  });
  rename.addEventListener("click", () => {
    if (!guide?.canUpload || uploading || savingTitle) return;
    titleInput.value = guide.title || defaultTitle;
    renameForm.hidden = false;
    heading.hidden = true;
    rename.hidden = true;
    upload.disabled = true;
    titleInput.focus();
    titleInput.select();
  });
  titleInput.addEventListener("input", () => titleInput.setCustomValidity(""));
  byId("CancelRename").addEventListener("click", () => finishRename(true));
  renameForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!guide?.canUpload || savingTitle || uploading) return;
    const title = titleInput.value.trim();
    if (!title || [...title].length > 40 || /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(titleInput.value)) {
      titleInput.setCustomValidity("请输入 1 至 40 个字符的单行名称");
      titleInput.reportValidity();
      return;
    }
    if (title === guide.title) return finishRename(true);
    request?.abort();
    const controller = new AbortController();
    request = controller;
    savingTitle = true;
    Array.from(renameForm.elements).forEach(control => control.disabled = true);
    try {
      const response = await fetch(endpoint, {
        method: "PATCH", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({title}), signal: controller.signal
      });
      const saved = await readJson(response);
      if (controller.signal.aborted) return;
      savingTitle = false;
      guide = saved;
      finishRename(true);
      display();
    } catch (error) {
      if (!controller.signal.aborted) message(error.message || "名称保存失败，请重试。", true);
    } finally {
      if (!controller.signal.aborted) {
        savingTitle = false;
        Array.from(renameForm.elements).forEach(control => control.disabled = false);
      }
    }
  });
  upload.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file || !guide?.canUpload || uploading) return;
    if (!/\.(pdf|docx|png|jpe?g)$/i.test(file.name) || !file.size || file.size > maxSize) {
      message("请选择 20 MB 以内的 PDF、DOCX、PNG 或 JPG 文件。", true);
      return;
    }
    request?.abort();
    const controller = new AbortController();
    request = controller;
    uploading = true;
    upload.disabled = true;
    upload.textContent = "正在上传…";
    message("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
        body: file,
        signal: controller.signal
      });
      const data = await readJson(response);
      if (controller.signal.aborted) return;
      uploading = false;
      guide = data;
      display();
    } catch (error) {
      if (controller.signal.aborted) return;
      uploading = false;
      upload.disabled = false;
      upload.textContent = guide.item ? "更换文件" : "上传文件";
      message(error.message || "上传失败，请重试。", true);
    }
  });

  window.WorkbenchGuide = {
    setUser(user) {
      const next = user ? [user.username, user.role].join("/") : "";
      if (account === next) return;
      account = next;
      request?.abort();
      if (dialog.open) dialog.close();
      clearPreview();
      guide = null;
      uploading = false;
      savingTitle = false;
      Array.from(renameForm.elements).forEach(control => control.disabled = false);
      finishRename(false);
      display();
      if (account) loadGuide();
    }
  };
})();
