const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { pipeline } = require("node:stream/promises");

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_DOCUMENT_XML = 8 * 1024 * 1024;
const HEADER_LIMIT = 4096;
const DEFAULT_TITLE = "操作指导 SOP";
const types = new Map([
  [".pdf", ["application/pdf", "pdf", Buffer.from("%PDF-")]],
  [".png", ["image/png", "image", Buffer.from("89504e470d0a1a0a", "hex")]],
  [".jpg", ["image/jpeg", "image", Buffer.from("ffd8ff", "hex")]],
  [".jpeg", ["image/jpeg", "image", Buffer.from("ffd8ff", "hex")]],
  [".docx", ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text", Buffer.from("504b0304", "hex")]],
]);

function wordPreview(buffer, readZipEntryBuffer, decodeXmlText) {
  const xml = readZipEntryBuffer(buffer, "word/document.xml", MAX_DOCUMENT_XML)?.toString("utf8");
  if (!xml || !/<w:document[\s>]/.test(xml)) throw new Error("Invalid Word document");
  const parts = [];
  let inText = false;
  for (const [token] of xml.matchAll(/<[^<>]*>|[^<>]+/g)) {
    if (token.startsWith("<")) {
      inText = /^<w:t(?:\s[^>]*)?>$/.test(token) && !token.endsWith("/>");
      if (token === "</w:p>" || /^<w:(?:br|cr)\b/.test(token)) parts.push("\n");
      if (/^<w:tab\b/.test(token)) parts.push("\t");
    } else if (inText) {
      parts.push(decodeXmlText(token));
    }
  }
  return Buffer.from(parts.join("").trim() || "此文档没有可预览的文字，请下载原文件查看。");
}

function getUploadName(header) {
  try {
    const name = decodeURIComponent(header || "").trim();
    if (!name || /[\/\\\u0000-\u001f\u007f]/.test(name) || Buffer.byteLength(name) > 255) return null;
    return name;
  } catch {
    return null;
  }
}

async function writeAtomic(filePath, content) {
  const tempPath = filePath + "." + randomUUID() + ".tmp";
  try {
    await fs.writeFile(tempPath, content, { flag: "wx", mode: 0o600 });
    await fs.rename(tempPath, filePath);
  } finally {
    await fs.rm(tempPath, { force: true });
  }
}

function createSopGuideHandler({ dataRoot, readBody, readZipEntryBuffer, decodeXmlText, sendJson, isAdmin }) {
  const filePath = path.join(dataRoot, "platform-sop-guide.bin");
  const titlePath = path.join(dataRoot, "platform-sop-guide-title.json");

  async function readTitle() {
    try {
      return JSON.parse(await fs.readFile(titlePath, "utf8")).title;
    } catch (error) {
      if (error.code === "ENOENT") return DEFAULT_TITLE;
      throw error;
    }
  }

  async function upload(req, res, user) {
    const name = getUploadName(req.headers["x-file-name"]);
    const type = name && types.get(path.extname(name).toLowerCase());
    if (!name) return sendJson(res, 400, { error: "请提供有效的文件名称" });
    if (!type) return sendJson(res, 415, { error: "支持 PDF、Word（.docx）、PNG、JPG" });
    const [contentType, previewType, signature] = type;
    let buffer;
    try {
      if (Number(req.headers["content-length"]) > MAX_FILE_SIZE) {
        return sendJson(res, 413, { error: "文件不能超过 20 MB" });
      }
      buffer = await readBody(req, MAX_FILE_SIZE);
    } catch (error) {
      if (error.code === "BODY_TOO_LARGE") return sendJson(res, 413, { error: "文件不能超过 20 MB" });
      throw error;
    }
    if (!buffer.subarray(0, signature.length).equals(signature)) {
      return sendJson(res, 415, { error: "文件内容与扩展名不符" });
    }
    let preview = Buffer.alloc(0);
    if (previewType === "text") {
      try {
        preview = wordPreview(buffer, readZipEntryBuffer, decodeXmlText);
      } catch {
        return sendJson(res, 422, { error: "无法读取 Word 正文，请另存为 PDF 后上传" });
      }
    }
    const item = {
      name, size: buffer.length, contentType, previewType,
      updatedAt: new Date().toISOString(), updatedBy: String(user.username).slice(0, 200),
    };
    const header = Buffer.from(JSON.stringify(item) + "\n");
    await writeAtomic(filePath, [header, buffer, preview]);
    sendJson(res, 200, { title: await readTitle(), item, canUpload: true });
  }

  return async function handleSopGuide(req, res, user, representation) {
    const canUpload = isAdmin(user);
    if (["PUT", "PATCH"].includes(req.method) && req.headers["sec-fetch-site"] === "cross-site") {
      return sendJson(res, 403, { error: "请求来源无效" });
    }
    if (!representation && req.method === "PUT") {
      if (!canUpload) return sendJson(res, 403, { error: "仅管理员可上传操作指导" });
      return upload(req, res, user);
    }
    if (!representation && req.method === "PATCH") {
      if (!canUpload) return sendJson(res, 403, { error: "仅管理员可修改入口名称" });
      let raw;
      try {
        const bytes = await readBody(req, 4096);
        raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))?.title;
      } catch (error) {
        if (error.code === "BODY_TOO_LARGE") return sendJson(res, 413, { error: "请求内容过长" });
        return sendJson(res, 400, { error: "请提交有效的入口名称" });
      }
      const title = typeof raw === "string" ? raw.trim() : "";
      if (!title || [...title].length > 40 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(raw)) {
        return sendJson(res, 400, { error: "入口名称须为 1–40 个字符，且不含换行或控制字符" });
      }
      await writeAtomic(titlePath, JSON.stringify({ title }));
    } else if (req.method !== "GET" && !(representation && req.method === "HEAD")) {
      return sendJson(res, 405, { error: "不支持此操作" }, { Allow: representation ? "GET, HEAD" : "GET, PUT, PATCH" });
    }
    let file;
    try {
      file = await fs.open(filePath, "r");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (!representation) return sendJson(res, 200, { title: await readTitle(), item: null, canUpload });
      return sendJson(res, 404, { error: "暂未上传操作指导" });
    }
    try {
      const header = Buffer.alloc(HEADER_LIMIT);
      const { bytesRead } = await file.read(header, 0, header.length, 0);
      const newline = header.subarray(0, bytesRead).indexOf(10);
      if (newline < 0) throw new Error("操作指导记录读取失败");
      const item = JSON.parse(header.toString("utf8", 0, newline));
      if (!representation) return sendJson(res, 200, { title: await readTitle(), item, canUpload });
      const text = representation === "content" && item.previewType === "text";
      const start = newline + 1 + (text ? item.size : 0);
      const length = text ? (await file.stat()).size - start : item.size;
      const disposition = representation === "download" ? "attachment" : "inline";
      const name = encodeURIComponent(text ? path.parse(item.name).name + ".txt" : item.name)
        .replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
      res.writeHead(200, {
        "Content-Type": text ? "text/plain; charset=utf-8" : item.contentType,
        "Content-Length": length,
        "Content-Disposition": disposition + "; filename*=UTF-8''" + name,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      if (req.method === "HEAD") return res.end();
      await pipeline(file.createReadStream({ start, end: start + length - 1 }), res);
    } catch (error) {
      if (!res.headersSent) throw error;
      res.destroy();
    } finally {
      await file.close();
    }
  };
}

module.exports = { createSopGuideHandler };
