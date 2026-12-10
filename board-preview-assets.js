const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { Readable } = require("node:stream");

const digest = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 20);
const assetPath = /^\/(?:app|special-[a-z-]+)\.(?:css|js)$/;
const assetReference = /\b(src|href)="(\/(?:app|special-[a-z-]+)\.(?:css|js))(?:\?v=[^"]*)?"/g;
const files = new Map();

function readPreviewFile(directory, pathname) {
  const filename = path.join(directory, pathname);
  const stat = fs.statSync(filename, { bigint: true });
  const key = [stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join("-");
  const cached = files.get(filename);
  if (cached?.key === key) return cached;
  const bytes = fs.readFileSync(filename);
  const file = { key, bytes, hash: digest(bytes) };
  files.set(filename, file);
  return file;
}

// The board HTML, its SVG symbols, and the scripts referencing them must load as one revision.
function serveBoardPreview(req, res, directory, pathname, mimeTypes) {
  const html = pathname === "/index.html" || pathname === "/special-board.html";
  if (!html && !assetPath.test(pathname)) return false;
  let file;
  try {
    file = readPreviewFile(directory, pathname);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  let { bytes, hash } = file;
  if (html) {
    const source = bytes.toString("utf8").replace(assetReference, (_, attr, url) => {
      return attr + '="' + url + '?v=' + readPreviewFile(directory, url).hash + '"';
    });
    hash = digest(source);
    bytes = Buffer.from(source.replace('content="BOARD_PREVIEW_REVISION"', 'content="' + hash + '"'));
  }
  const version = new URL(req.url, "http://localhost").searchParams.get("v");
  const headers = {
    "Content-Type": mimeTypes[path.extname(pathname)],
    "Cache-Control": !html && version === hash ? "public, max-age=31536000, immutable" : "no-cache",
    "ETag": 'W/"' + hash + '"',
    "Vary": "Accept-Encoding",
  };
  if (req.headers["if-none-match"] === headers.ETag) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  const gzip = bytes.length > 1024 && /\bgzip\b/.test(req.headers["accept-encoding"] || "");
  if (gzip) headers["Content-Encoding"] = "gzip";
  res.writeHead(200, headers);
  if (req.method === "HEAD") res.end();
  else if (gzip) Readable.from([bytes]).pipe(zlib.createGzip()).pipe(res);
  else res.end(bytes);
  return true;
}

module.exports = { serveBoardPreview };
