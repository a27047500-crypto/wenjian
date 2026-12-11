const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { URL } = require("url");

const APP_NAME = process.env.APP_NAME || "Flow Docs";
const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3100);
const APP_VERSION = process.env.APP_VERSION || "20260729-editor-server-drafts-v1";

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const TEMPLATE_DIR = path.join(ROOT, "templates");
const DOCX_TEMPLATE1_FILE = path.join(TEMPLATE_DIR, "template1.docx");
const DATA_ROOT = path.resolve(process.env.DATA_ROOT || path.join(ROOT, "data"));
const { createAvatarHandler } = require("./account-avatar.cjs");
const { createSopGuideHandler } = require("./platform-sop-guide");
const DOCUMENTS_DIR = path.join(DATA_ROOT, "documents");
const HISTORY_DIR = path.join(DATA_ROOT, "history");
const METADATA_DIR = path.join(DATA_ROOT, "metadata");
const EDITOR_DRAFTS_DIR = path.join(DATA_ROOT, "editor-drafts");
const { RecoveryStore } = require("./editor-recovery-store");
const editorRecovery = new RecoveryStore(path.join(DATA_ROOT, "editor-recovery"));
setInterval(() => {
  try { editorRecovery.cleanup(); } catch (_) { console.error("[Recovery] Cleanup failed; existing recovery data retained"); }
}, 60 * 60 * 1000).unref();
const USERS_FILE = path.join(DATA_ROOT, "users.json");
const PORTAL_MESSAGES_FILE = path.join(DATA_ROOT, "portal-messages.json");
const ADMIN_LEDGERS_FILE = path.join(DATA_ROOT, "admin-ledgers.json");
const ADMIN_LEDGER_OVERRIDES_FILE = path.join(DATA_ROOT, "admin-ledger-overrides.json");
const ADMIN_LEDGER_DEPARTMENTS_FILE = path.join(DATA_ROOT, "admin-ledger-departments.json");
const SPECIAL_BOARD_FILE = path.join(DATA_ROOT, "special-board.json");
const SPECIAL_BOARD_META_FILE = path.join(DATA_ROOT, "special-board-meta.json");
const SPECIAL_BOARD_DEPTS_DIR = path.join(DATA_ROOT, "special-board-depts");
const ATTACHMENTS_DIR = path.join(DATA_ROOT, "attachments");
const ATTACHMENTS_META_FILE = path.join(DATA_ROOT, "attachments-meta.json");
const CONTROLLED_FILES_DIR = path.join(DATA_ROOT, "controlled-files");
const DCC_READS_FILE = path.join(DATA_ROOT, "dcc-read-records.json");
const DINGTALK_CONFIG_FILE = path.join(DATA_ROOT, "dingtalk-reminder-config.json");
const DINGTALK_LOG_FILE = path.join(DATA_ROOT, "dingtalk-reminder-logs.json");
const AI_CONFIG_FILE = path.join(DATA_ROOT, "ai-config.json");
const AI_LOGS_FILE = path.join(DATA_ROOT, "ai-logs.json");
const DOCX_ROOT = path.join(DATA_ROOT, "docx");
const DOCX_DRAFTS_DIR = path.join(DOCX_ROOT, "drafts");
const DOCX_VERSIONS_DIR = path.join(DOCX_ROOT, "versions");
const DOCX_INDEX_FILE = path.join(DOCX_ROOT, "docs.json");
const ONLYOFFICE_SECRET_FILE = path.join(DOCX_ROOT, "onlyoffice-jwt-secret.txt");
const HEARTBEAT_TIMEOUT_MS = 90 * 1000;
const SPECIAL_BOARD_STORAGE = String(process.env.SPECIAL_BOARD_STORAGE || "file").toLowerCase();
const PG_SSL = String(process.env.PG_SSL || "").toLowerCase() === "true";

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "sop_session";
const SESSION_COOKIE_SECURE = process.env.SESSION_COOKIE_SECURE === "true";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const PORTAL_TOKEN = String(process.env.DCC_PORTAL_TOKEN || "");

const MAX_BODY_SIZE = Number(process.env.MAX_BODY_SIZE || 200 * 1024 * 1024);
const MAX_ATTACHMENT_SIZE = Number(process.env.MAX_ATTACHMENT_SIZE || 30 * 1024 * 1024);
const MAX_CONTROLLED_FILE_SIZE = Number.isFinite(MAX_ATTACHMENT_SIZE) && MAX_ATTACHMENT_SIZE > 0
  ? Math.min(MAX_ATTACHMENT_SIZE, 30 * 1024 * 1024)
  : 30 * 1024 * 1024;
const DOCX_IMPORT_MAX_IMAGE_SIZE = Number(process.env.DOCX_IMPORT_MAX_IMAGE_SIZE || 5 * 1024 * 1024);
const MAX_EDITOR_DRAFT_HTML_SIZE = Number(process.env.MAX_EDITOR_DRAFT_HTML_SIZE || 80 * 1024 * 1024);
const PASSWORD_PBKDF2_ITERATIONS = Number(process.env.PASSWORD_PBKDF2_ITERATIONS || 210000);
const PASSWORD_PBKDF2_KEYLEN = 32;
const PASSWORD_PBKDF2_DIGEST = "sha256";
const INITIAL_ADMIN_PASSWORD = process.env.INITIAL_ADMIN_PASSWORD || process.env.DEFAULT_ADMIN_PASSWORD || "";
const INITIAL_DEPARTMENT_PASSWORD = process.env.INITIAL_DEPARTMENT_PASSWORD || "";
const BUILTIN_INITIAL_PASSWORDS =
  !process.env.INITIAL_ADMIN_PASSWORD &&
  !process.env.DEFAULT_ADMIN_PASSWORD &&
  !process.env.INITIAL_DEPARTMENT_PASSWORD;
const LOGIN_ATTEMPT_WINDOW_MS = Number(process.env.LOGIN_ATTEMPT_WINDOW_MS || 15 * 60 * 1000);
const LOGIN_MAX_ATTEMPTS = Number(process.env.LOGIN_MAX_ATTEMPTS || 10);
const LOGIN_BLOCK_MS = Number(process.env.LOGIN_BLOCK_MS || 15 * 60 * 1000);
const VALID_AI_MODELS = ["deepseek-chat", "deepseek-reasoner"];

const WORKFLOW_STATUSES = ["draft", "submitted", "returned", "approved", "countersigning", "issued"];
const FROZEN_WORKFLOW_STATUSES = ["countersigning", "issued"];
const APPROVED_WORKFLOW_STATUSES = ["approved", ...FROZEN_WORKFLOW_STATUSES];
const ACCESS_LEVELS = ["private", "team", "company"];
const OFFICE_DOCX_TEMPLATE_KEY = "office-docx";
const TEMPLATE_KEYS = ["standard-sipoc", "core-fixed", "fully-flexible", "default", "procurement", "quality", OFFICE_DOCX_TEMPLATE_KEY];

const DEPARTMENTS = [
  "General Management",
  "Human Resources",
  "Finance",
  "Procurement",
  "Production",
  "Quality",
  "Engineering",
  "R&D",
  "Sales",
  "Marketing",
  "Warehouse & Logistics",
  "IT",
  "Equipment",
  "EHS",
  "Customer Service",
  "Legal & Audit",
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

fs.mkdirSync(DATA_ROOT, { recursive: true });
fs.mkdirSync(DOCUMENTS_DIR, { recursive: true });
fs.mkdirSync(HISTORY_DIR, { recursive: true });
fs.mkdirSync(METADATA_DIR, { recursive: true });
fs.mkdirSync(EDITOR_DRAFTS_DIR, { recursive: true });
fs.mkdirSync(SPECIAL_BOARD_DEPTS_DIR, { recursive: true });
fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });
fs.mkdirSync(CONTROLLED_FILES_DIR, { recursive: true });
fs.mkdirSync(DOCX_DRAFTS_DIR, { recursive: true });
fs.mkdirSync(DOCX_VERSIONS_DIR, { recursive: true });

const sessions = new Map();
const loginAttempts = new Map();
const specialBoardStreamClients = new Map();
let specialBoardPgPool = null;
let specialBoardDbReady = false;
let lastSpecialBoardChangedDept = null;

// In-memory caches — eliminates per-request disk scans
const docMetaCache = new Map(); // docId → buildDocumentMeta() result
let docMetaCacheReady = false;
let specialBoardStoreCache = null; // assembled store object, null = stale

function writeSseFrame(res, event, payload) {
  try {
    if (event) res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch (_) {
    return false;
  }
}

function broadcastSpecialBoardUpdate(store, changedDept = null) {
  const payload = {
    revision: Number(store?.revision || 0),
    updatedAt: String(store?.updatedAt || ""),
    updatedBy: String(store?.updatedBy || ""),
  };
  if (changedDept) payload.changedDept = String(changedDept);
  for (const [client, user] of [...specialBoardStreamClients.entries()]) {
    const canSeeChangedDept = !changedDept
      || isAdmin(user)
      || user?.specialBoardViewAll
      || String(user?.department || "") === String(changedDept);
    const visiblePayload = canSeeChangedDept ? payload : {
      revision: payload.revision,
      updatedAt: payload.updatedAt,
      updatedBy: payload.updatedBy,
    };
    const ok = writeSseFrame(client, "update", visiblePayload);
    if (!ok) {
      specialBoardStreamClients.delete(client);
    }
  }
}

function hashPasswordLegacy(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function hashPassword(value) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .pbkdf2Sync(String(value), salt, PASSWORD_PBKDF2_ITERATIONS, PASSWORD_PBKDF2_KEYLEN, PASSWORD_PBKDF2_DIGEST)
    .toString("hex");
  return `pbkdf2$${PASSWORD_PBKDF2_ITERATIONS}$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
  const raw = String(storedHash || "").trim();
  if (!raw) return { ok: false, needsUpgrade: false };

  if (raw.startsWith("pbkdf2$")) {
    const parts = raw.split("$");
    if (parts.length !== 4) return { ok: false, needsUpgrade: false };

    const iterations = Number(parts[1]);
    const salt = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 100000 || !salt || !/^[a-f0-9]+$/i.test(expectedHex)) {
      return { ok: false, needsUpgrade: false };
    }

    const actualHex = crypto
      .pbkdf2Sync(String(password), salt, iterations, PASSWORD_PBKDF2_KEYLEN, PASSWORD_PBKDF2_DIGEST)
      .toString("hex");

    const expected = Buffer.from(expectedHex, "hex");
    const actual = Buffer.from(actualHex, "hex");
    if (expected.length !== actual.length || expected.length === 0) {
      return { ok: false, needsUpgrade: false };
    }

    return {
      ok: crypto.timingSafeEqual(expected, actual),
      needsUpgrade: iterations < PASSWORD_PBKDF2_ITERATIONS,
    };
  }

  if (!/^[a-f0-9]{64}$/i.test(raw)) return { ok: false, needsUpgrade: false };
  const expected = Buffer.from(raw.toLowerCase(), "hex");
  const actual = Buffer.from(hashPasswordLegacy(password), "hex");
  if (expected.length !== actual.length || expected.length === 0) {
    return { ok: false, needsUpgrade: false };
  }

  return {
    ok: crypto.timingSafeEqual(expected, actual),
    needsUpgrade: true,
  };
}

function readAiConfig() {
  try {
    if (fs.existsSync(AI_CONFIG_FILE)) return normalizeAiConfig(JSON.parse(fs.readFileSync(AI_CONFIG_FILE, "utf8")));
  } catch (_) {}
  return normalizeAiConfig({
    enabled: process.env.AI_ENABLED !== "false",
    defaultModel: process.env.DEEPSEEK_DEFAULT_MODEL || "deepseek-chat",
    allowedModels: VALID_AI_MODELS,
    limitPerUser: 0,
    limitPerDept: 0,
  });
}

function normalizeAiConfig(cfg = {}) {
  const allowedModels = Array.isArray(cfg.allowedModels)
    ? cfg.allowedModels.filter((model) => VALID_AI_MODELS.includes(model))
    : [...VALID_AI_MODELS];
  if (!allowedModels.length) allowedModels.push(...VALID_AI_MODELS);
  return {
    enabled: cfg.enabled !== false,
    defaultModel: VALID_AI_MODELS.includes(cfg.defaultModel) ? cfg.defaultModel : "deepseek-chat",
    allowedModels,
    limitPerUser: Math.max(0, Number(cfg.limitPerUser) || 0),
    limitPerDept: Math.max(0, Number(cfg.limitPerDept) || 0),
  };
}

function buildRuntimeInfo() {
  return {
    version: APP_VERSION,
    storage: SPECIAL_BOARD_STORAGE,
    limits: {
      maxBodySize: MAX_BODY_SIZE,
      maxAttachmentSize: MAX_ATTACHMENT_SIZE,
      loginMaxAttempts: LOGIN_MAX_ATTEMPTS,
    },
    security: {
      builtinInitialPasswords: BUILTIN_INITIAL_PASSWORDS,
      passwordIterations: PASSWORD_PBKDF2_ITERATIONS,
      sessionCookieSecure: SESSION_COOKIE_SECURE,
    },
  };
}

function writeAiConfig(cfg) {
  fs.writeFileSync(AI_CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

function appendAiLog(entry) {
  let logs = [];
  try {
    if (fs.existsSync(AI_LOGS_FILE)) logs = JSON.parse(fs.readFileSync(AI_LOGS_FILE, "utf8"));
  } catch (_) {}
  logs.push({ ts: new Date().toISOString(), ...entry });
  if (logs.length > 500) logs = logs.slice(-500);
  try { fs.writeFileSync(AI_LOGS_FILE, JSON.stringify(logs)); } catch (_) {}
}

function todayAiUsageByUser(username) {
  try {
    if (!fs.existsSync(AI_LOGS_FILE)) return 0;
    const logs = JSON.parse(fs.readFileSync(AI_LOGS_FILE, "utf8"));
    const today = new Date().toISOString().slice(0, 10);
    return logs.filter(l => l.username === username && String(l.ts || "").slice(0, 10) === today).length;
  } catch (_) { return 0; }
}

function todayAiUsageByDept(dept) {
  try {
    if (!fs.existsSync(AI_LOGS_FILE)) return 0;
    const logs = JSON.parse(fs.readFileSync(AI_LOGS_FILE, "utf8"));
    const today = new Date().toISOString().slice(0, 10);
    return logs.filter(l => l.dept === dept && String(l.ts || "").slice(0, 10) === today).length;
  } catch (_) { return 0; }
}

function createDefaultUsers() {
  if (!INITIAL_ADMIN_PASSWORD || !INITIAL_DEPARTMENT_PASSWORD) {
    throw new Error("Set INITIAL_ADMIN_PASSWORD and INITIAL_DEPARTMENT_PASSWORD to provision initial accounts.");
  }
  const admin = {
    username: "admin",
    displayName: "System Admin",
    role: "admin",
    department: "Management Center",
    passwordHash: hashPassword(INITIAL_ADMIN_PASSWORD),
    passwordChangeRequired: BUILTIN_INITIAL_PASSWORDS,
  };

  const departmentUsers = DEPARTMENTS.map((department, index) => {
    const no = String(index + 1).padStart(2, "0");
    return {
      username: `dept${no}`,
      displayName: `${department} Officer`,
      role: "editor",
      department,
      passwordHash: hashPassword(INITIAL_DEPARTMENT_PASSWORD),
      passwordChangeRequired: BUILTIN_INITIAL_PASSWORDS,
    };
  });

  return [admin, ...departmentUsers];
}

function normalizeUserRecord(user) {
  const record = {
    username: String(user?.username || "").trim(),
    displayName: String(user?.displayName || user?.username || "").trim(),
    role: user?.role === "admin" ? "admin" : user?.role === "viewer" ? "viewer" : "editor",
    department: String(user?.department || "").trim(),
    passwordHash: String(user?.passwordHash || "").trim(),
  };
  if (user?.documentViewAll) record.documentViewAll = true;
  if (user?.specialBoardViewAll) record.specialBoardViewAll = true;
  if (user?.passwordChangeRequired) record.passwordChangeRequired = true;
  return record;
}

function ensureUsersFile() {
  if (!fs.existsSync(USERS_FILE)) {
    writeJsonAtomic(USERS_FILE, createDefaultUsers());
  }
}

function readUsers({ readOnly = false } = {}) {
  if (!readOnly) ensureUsersFile();
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, "utf8"))
      .map(normalizeUserRecord)
      .filter((item) => item.username && item.passwordHash);
  } catch (_) {
    return [];
  }
}

function saveUsers(users) {
  const normalized = Array.isArray(users) ? users.map(normalizeUserRecord) : [];
  writeJsonAtomic(USERS_FILE, normalized);
}

function publicUser(user) {
  if (!user) return null;
  return {
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    department: user.department || "",
    documentViewAll: !!user.documentViewAll,
    specialBoardViewAll: !!user.specialBoardViewAll,
    passwordChangeRequired: !!user.passwordChangeRequired,
  };
}

function sanitizeId(value) {
  const raw = String(value || "").trim().toLowerCase();
  const normalized = raw
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized || `doc-${Date.now()}`;
}

function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(String(value || ""));
  } catch (_) {
    return String(value || "");
  }
}

function documentPath(id) {
  return path.join(DOCUMENTS_DIR, `${sanitizeId(id)}.json`);
}

function historyDir(id) {
  return path.join(HISTORY_DIR, sanitizeId(id));
}

function metadataPath(id) {
  return path.join(METADATA_DIR, `${sanitizeId(id)}.json`);
}

function editorDraftPath(id) {
  return path.join(EDITOR_DRAFTS_DIR, `${sanitizeId(id)}.json`);
}

function writeJsonAtomic(filePath, value, spaces = 2) {
  const dir = path.dirname(filePath);
  const tempPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  fs.writeFileSync(tempPath, JSON.stringify(value, null, spaces), "utf8");
  fs.renameSync(tempPath, filePath);
}

function stableJson(value) {
  if (Array.isArray(value)) return value.map(stableJson);
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        if (key !== "checksum") acc[key] = stableJson(value[key]);
        return acc;
      }, {});
  }
  return value;
}

function checksumJson(value) {
  return crypto.createHash("sha256").update(JSON.stringify(stableJson(value))).digest("hex");
}

function xmlEscape(value) {
  return String(value == null ? "" : value)
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Buffer(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

function createStoredZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { dosTime, dosDate } = dosDateTime();

  for (const file of files) {
    const nameBuffer = Buffer.from(file.name, "utf8");
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data), "utf8");
    const crc = crc32Buffer(data);

    const local = Buffer.alloc(30 + nameBuffer.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    nameBuffer.copy(local, 30);
    localParts.push(local, data);

    const central = Buffer.alloc(46 + nameBuffer.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuffer.copy(central, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function createBlankDocxBuffer(title, user) {
  const safeTitle = xmlEscape(title || "未命名文档");
  const creator = xmlEscape(user?.displayName || user?.username || "系统");
  const now = new Date().toISOString();
  return createStoredZip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`,
    },
    {
      name: "word/document.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
<w:p><w:r><w:t>${safeTitle}</w:t></w:r></w:p>
<w:p><w:r><w:t>请在此编辑正文。</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
</w:body>
</w:document>`,
    },
    {
      name: "word/_rels/document.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`,
    },
    {
      name: "docProps/core.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
<dc:title>${safeTitle}</dc:title><dc:creator>${creator}</dc:creator><dcterms:created>${now}</dcterms:created><dcterms:modified>${now}</dcterms:modified>
</cp:coreProperties>`,
    },
    {
      name: "docProps/app.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Flow Docs</Application></Properties>`,
    },
  ]);
}

function createTemplateOnePreviewDocxBuffer(title, user) {
  const recordTitle = title || "模板4 Word 样式预览";
  const creator = user?.displayName || user?.username || "系统";
  const now = new Date().toISOString();
  const coverTitle = "采购控制程序";
  const coverDesc = "规范物料及服务采购的标准化流程管控";
  const docNo = "QMS-P-005";
  const confidentiality = "本文中的所有信息均为深圳市昊一源科技有限公司内部信息，不得向外传播";
  const W = {
    portrait: 9026,
    landscape: 13766,
    blue: "2563EB",
    blueText: "1D4ED8",
    lightBlue: "EFF3F8",
    paleBlue: "F8FAFC",
    border: "CBD5E1",
    text: "0F172A",
    muted: "64748B",
    green: "059669",
  };
  const run = (textValue, options = {}) => {
    const font = options.font || "Microsoft YaHei";
    const size = Number(options.size || 22);
    const bold = options.bold ? "<w:b/>" : "";
    const italic = options.italic ? "<w:i/>" : "";
    const color = options.color ? `<w:color w:val="${xmlEscape(options.color)}"/>` : "";
    const highlight = options.highlight ? `<w:highlight w:val="${xmlEscape(options.highlight)}"/>` : "";
    return `<w:r><w:rPr><w:rFonts w:ascii="${xmlEscape(font)}" w:hAnsi="${xmlEscape(font)}" w:eastAsia="${xmlEscape(font)}"/>${bold}${italic}${color}${highlight}<w:sz w:val="${size}"/><w:noProof/></w:rPr><w:t xml:space="preserve">${xmlEscape(textValue)}</w:t></w:r>`;
  };
  const p = (textValue = "", options = {}) => {
    const jc = options.align ? `<w:jc w:val="${xmlEscape(options.align)}"/>` : "";
    const spacing = `<w:spacing w:before="${Number(options.before || 0)}" w:after="${Number(options.after ?? 120)}" w:line="${Number(options.line || 300)}" w:lineRule="auto"/>`;
    const pageBreak = options.pageBreakBefore ? "<w:pageBreakBefore/>" : "";
    const indent = options.indent ? `<w:ind w:left="${Number(options.indent)}"/>` : "";
    return `<w:p><w:pPr>${pageBreak}${jc}${spacing}${indent}</w:pPr>${run(textValue, options)}</w:p>`;
  };
  const pRuns = (runs, options = {}) => {
    const jc = options.align ? `<w:jc w:val="${xmlEscape(options.align)}"/>` : "";
    const spacing = `<w:spacing w:before="${Number(options.before || 0)}" w:after="${Number(options.after ?? 120)}" w:line="${Number(options.line || 300)}" w:lineRule="auto"/>`;
    return `<w:p><w:pPr>${jc}${spacing}</w:pPr>${runs.join("")}</w:p>`;
  };
  const blank = (height = 240) => `<w:p><w:pPr><w:spacing w:after="${height}"/></w:pPr></w:p>`;
  const borders = (color = W.border, size = 6) => `<w:tblBorders><w:top w:val="single" w:sz="${size}" w:color="${color}"/><w:left w:val="single" w:sz="${size}" w:color="${color}"/><w:bottom w:val="single" w:sz="${size}" w:color="${color}"/><w:right w:val="single" w:sz="${size}" w:color="${color}"/><w:insideH w:val="single" w:sz="${size}" w:color="${color}"/><w:insideV w:val="single" w:sz="${size}" w:color="${color}"/></w:tblBorders>`;
  const noBorders = () => `<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>`;
  const cell = (content, options = {}) => {
    const width = Number(options.width || 1800);
    const fill = options.fill ? `<w:shd w:fill="${xmlEscape(options.fill)}"/>` : "";
    const gridSpan = options.gridSpan ? `<w:gridSpan w:val="${Number(options.gridSpan)}"/>` : "";
    const vMerge = options.vMerge ? `<w:vMerge${options.vMerge === "restart" ? ' w:val="restart"' : ""}/>` : "";
    const padding = options.padding || 120;
    const paras = Array.isArray(content)
      ? content.join("")
      : p(String(content ?? ""), {
          bold: options.bold,
          color: options.color || W.text,
          size: options.size || 20,
          align: options.align,
          font: options.font,
          after: 0,
          line: options.line || 280,
        });
    return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${gridSpan}${vMerge}${fill}<w:vAlign w:val="${options.valign || "center"}"/><w:tcMar><w:top w:w="${padding}" w:type="dxa"/><w:left w:w="${padding}" w:type="dxa"/><w:bottom w:w="${padding}" w:type="dxa"/><w:right w:w="${padding}" w:type="dxa"/></w:tcMar></w:tcPr>${paras}</w:tc>`;
  };
  const table = (rows, widths, options = {}) => `<w:tbl>
<w:tblPr><w:tblW w:w="${Number(options.width || widths.reduce((sum, item) => sum + item, 0))}" w:type="dxa"/><w:tblLayout w:type="fixed"/>${options.borderless ? noBorders() : borders(options.borderColor || W.border, options.borderSize || 6)}<w:tblCellMar><w:top w:w="${Number(options.padding || 120)}" w:type="dxa"/><w:left w:w="${Number(options.padding || 120)}" w:type="dxa"/><w:bottom w:w="${Number(options.padding || 120)}" w:type="dxa"/><w:right w:w="${Number(options.padding || 120)}" w:type="dxa"/></w:tblCellMar></w:tblPr>
<w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${Number(width)}"/>`).join("")}</w:tblGrid>
${rows.map((row) => `<w:tr>${row.join("")}</w:tr>`).join("")}
</w:tbl>`;
  const pageBreak = () => `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
  const sectionBreak = (orientation = "portrait") => {
    const landscape = orientation === "landscape";
    const width = landscape ? 16838 : 11906;
    const height = landscape ? 11906 : 16838;
    return `<w:p><w:pPr><w:sectPr><w:pgSz w:w="${width}" w:h="${height}"${landscape ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:pPr></w:p>`;
  };
  const pageHeader = (pageNo, usable = W.portrait) => table([[
    cell(docNo, { width: 1600, size: 15, padding: 0, align: "left" }),
    cell(confidentiality, { width: usable - 3200, size: 15, color: "94A3B8", padding: 0, align: "center" }),
    cell(`Page: ${pageNo} 页`, { width: 1600, size: 15, padding: 0, align: "right", font: "Consolas" }),
  ]], [1600, usable - 3200, 1600], { borderless: true, padding: 0 });
  const sectionTitle = (badge, textValue, level = 1) => pRuns([
    run(badge, { bold: true, color: "FFFFFF", size: 22 }),
    run(`  ${textValue}`, { bold: true, color: "000000", size: level === 1 ? 30 : 26 }),
  ], { after: 180, before: 220 });
  const labelCell = (textValue, width) => cell(textValue, { width, fill: "F1F5F9", bold: true, size: 20 });
  const bodyCell = (textValue, width, options = {}) => cell(textValue, { width, size: options.size || 20, align: options.align, color: options.color });
  const matrixHeader = (items, widths) => items.map((item, index) => cell(item, { width: widths[index], fill: "F8FAFC", bold: true, size: 18, align: "center" }));
  const bullet = (textValue) => p(`· ${textValue}`, { size: 20, after: 70, indent: 240 });
  const coverMeta = table([
    [labelCell("文件编号", 1800), bodyCell(docNo, 2713, { color: W.blueText }), labelCell("版本 / 状态", 1800), cell([pRuns([run("00", { size: 20 }), run("  现行有效", { size: 18, bold: true, color: W.green })], { after: 0 })], { width: 2713 })],
    [labelCell("生效日期", 1800), bodyCell("2026-04-01", 2713), labelCell("主导部门", 1800), bodyCell("供应链管理中心", 2713)],
  ], [1800, 2713, 1800, 2713], { borderColor: "E2E8F0" });
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>
${p("深圳市昊一源科技有限公司", { size: 24, color: "1E293B", after: 80 })}
${table([[cell("", { width: 6200, padding: 0 }), cell("Ctrl+V 粘贴 Logo", { width: 2826, align: "center", color: "94A3B8", size: 18, padding: 160 })]], [6200, 2826], { borderless: true, padding: 0 })}
${blank(2100)}
${table([[
  cell([
    p("STANDARD OPERATING PROCEDURE", { size: 18, bold: true, color: "60A5FA", after: 220 }),
    pRuns([run(coverTitle, { size: 52, color: "1E293B" }), run("  L1", { size: 20, bold: true, color: "FFFFFF", highlight: "blue" })], { after: 240 }),
    p(coverDesc, { size: 22, color: W.muted, bold: true, after: 0 }),
  ], { width: W.portrait, fill: W.lightBlue, padding: 520, valign: "center" }),
]], [W.portrait], { borderless: true })}
${blank(1650)}
${coverMeta}
${pageBreak()}
${pageHeader(2)}
${sectionTitle("R", "修订履历")}
${table([
  matrixHeader(["版本", "修订日期", "修订内容摘要", "编制人", "审核", "批准"], [900, 1300, 3300, 1100, 1100, 1100]),
  [bodyCell("00", 900, { align: "center" }), bodyCell("2026-03-01", 1300, { align: "center" }), bodyCell("初始版本发布。", 3300), bodyCell("李四", 1100, { align: "center" }), bodyCell("赵总监", 1100, { align: "center" }), bodyCell("王总", 1100, { align: "center" })],
  [bodyCell("", 900), bodyCell("", 1300), bodyCell("", 3300), bodyCell("", 1100), bodyCell("", 1100), bodyCell("", 1100)],
], [900, 1300, 3300, 1100, 1100, 1100])}
${sectionTitle("S", "文件会签")}
${table([
  matrixHeader(["会签部门", "会签意见", "签名 / 日期"], [2300, 4500, 2226]),
  ...["总裁办", "研发管理中心", "信息法务中心", "财务管理中心", "营销管理中心", "人力资源中心", "质量管理中心", "战略管理中心", "供应链管理中心", "音频产品线", "相机产品线", "内通产品线"].map((name) => [bodyCell(name, 2300), bodyCell("", 4500), bodyCell("", 2226)]),
], [2300, 4500, 2226])}
${pageBreak()}
${pageHeader(3)}
${sectionTitle("T", "目录")}
${table([
  [bodyCell("R", 800, { align: "center", color: W.blueText }), bodyCell("修订履历", 6500), bodyCell("2", 1000, { align: "right" })],
  [bodyCell("S", 800, { align: "center", color: W.blueText }), bodyCell("文件会签", 6500), bodyCell("2", 1000, { align: "right" })],
  [bodyCell("1", 800, { align: "center", color: W.blueText }), bodyCell("目的", 6500), bodyCell("4", 1000, { align: "right" })],
  [bodyCell("2", 800, { align: "center", color: W.blueText }), bodyCell("适用范围", 6500), bodyCell("4", 1000, { align: "right" })],
  [bodyCell("3", 800, { align: "center", color: W.blueText }), bodyCell("核心定义", 6500), bodyCell("4", 1000, { align: "right" })],
  [bodyCell("4", 800, { align: "center", color: W.blueText }), bodyCell("职责分配", 6500), bodyCell("4", 1000, { align: "right" })],
  [bodyCell("5", 800, { align: "center", color: W.blueText }), bodyCell("流程图", 6500), bodyCell("5", 1000, { align: "right" })],
  [bodyCell("6", 800, { align: "center", color: W.blueText }), bodyCell("工作内容 (SIPOC)", 6500), bodyCell("6", 1000, { align: "right" })],
  [bodyCell("7", 800, { align: "center", color: W.blueText }), bodyCell("相关支持性文件", 6500), bodyCell("7", 1000, { align: "right" })],
  [bodyCell("8", 800, { align: "center", color: W.blueText }), bodyCell("记录存档", 6500), bodyCell("7", 1000, { align: "right" })],
  [bodyCell("9", 800, { align: "center", color: W.blueText }), bodyCell("附件", 6500), bodyCell("7", 1000, { align: "right" })],
], [800, 6500, 1000], { borderless: true })}
${pageBreak()}
${pageHeader(4)}
${sectionTitle("1", "目的", 2)}
${bullet("规范物料及服务采购的标准化流程管控，确保采购需求、供应商选择、价格确认、订单执行和到货验收过程受控。")}
${sectionTitle("2", "适用范围", 2)}
${bullet("适用于公司生产物料、服务采购及外协资源相关采购活动。")}
${sectionTitle("3", "核心定义", 2)}
${table([
  matrixHeader(["术语", "定义"], [1800, 7226]),
  [bodyCell("合格供应商", 1800), bodyCell("经资质、交付、质量、服务等维度评估并纳入名录的供应商。", 7226)],
  [bodyCell("采购订单", 1800), bodyCell("采购部门与供应商确认采购标的、数量、价格、交期后的执行凭证。", 7226)],
], [1800, 7226])}
${sectionTitle("4", "职责分配", 2)}
${table([
  matrixHeader(["角色", "职责"], [1800, 7226]),
  [bodyCell("需求部门", 1800), bodyCell("提出采购需求，明确规格、数量、到货时间和验收标准。", 7226)],
  [bodyCell("采购部", 1800), bodyCell("执行询价、比价、下单、交付跟进及异常协调。", 7226)],
  [bodyCell("质量部", 1800), bodyCell("参与供应商质量评估及到货质量异常处理。", 7226)],
], [1800, 7226])}
${pageBreak()}
${pageHeader(5)}
${sectionTitle("5", "流程图", 2)}
${table([[
  cell([
    p("点击上传流程图", { align: "center", bold: true, color: W.blueText, size: 26, after: 180 }),
    p("支持 JPG / PNG / SVG 格式。此区域对应模板1中的流程图上传占位区。", { align: "center", color: W.muted, size: 20, after: 0 }),
  ], { width: W.portrait, fill: "F8FAFC", padding: 900, align: "center" }),
]], [W.portrait], { borderColor: "DBEAFE", borderSize: 8 })}
${sectionBreak("landscape")}
${pageHeader(6, W.landscape)}
${sectionTitle("6", "工作内容 (SIPOC)", 2)}
${pRuns([run("STEP 01", { size: 17, bold: true, color: W.blueText }), run("  准备文件资料", { size: 22, bold: true })], { after: 100 })}
${table([
  matrixHeader(["供应商", "输入", "输入要求", "过程", "工作流/活动", "执行角色", "记录/证据", "输出", "输出要求", "顾客"], [1220, 1350, 1350, 1620, 1900, 1220, 1350, 1350, 1080, 1086]),
  [
    bodyCell("需求部门", 1220),
    bodyCell("计划单", 1350),
    bodyCell("准确", 1350),
    cell("发起", { width: 1620, fill: "FEFCFC", size: 18 }),
    cell("注明规格", { width: 1900, fill: "FEFCFC", size: 18 }),
    bodyCell("采购员", 1220),
    bodyCell("申请单", 1350),
    bodyCell("单据", 1350),
    bodyCell("提交", 1080),
    bodyCell("主管", 1086),
  ],
], [1220, 1350, 1350, 1620, 1900, 1220, 1350, 1350, 1080, 1086], { width: W.landscape })}
${sectionBreak("portrait")}
${pageHeader(7)}
${sectionTitle("7", "相关支持性文件", 2)}
${table([
  matrixHeader(["文件名称", "文件编号", "关联说明"], [3000, 2250, 3776]),
  [bodyCell("《供应商管理程序》", 3000), bodyCell("QMS-P-006", 2250), bodyCell("导入及考核。", 3776)],
], [3000, 2250, 3776])}
${sectionTitle("8", "记录存档", 2)}
${table([
  matrixHeader(["记录/表单名称", "文件编号", "保存部门", "保存期限"], [3000, 2250, 1500, 2276]),
  [bodyCell("《采购申请单》", 3000), bodyCell("FM-PUR-01", 2250), bodyCell("采购部", 1500, { align: "center" }), bodyCell("3 年", 2276, { align: "center" })],
], [3000, 2250, 1500, 2276])}
${sectionTitle("9", "附件", 2)}
${table([
  matrixHeader(["序号", "附件名称", "备注"], [1500, 4500, 3026]),
  [bodyCell("01", 1500, { align: "center" }), bodyCell("标准《采购订单》模板", 4500), bodyCell("ERP格式", 3026, { align: "center" })],
], [1500, 4500, 3026])}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
</w:body>
</w:document>`;
  return createStoredZip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`,
    },
    { name: "word/document.xml", data: docXml },
    {
      name: "word/_rels/document.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
</Relationships>`,
    },
    {
      name: "word/settings.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:proofState w:spelling="clean" w:grammar="clean"/><w:defaultTabStop w:val="720"/></w:settings>`,
    },
    {
      name: "docProps/core.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
<dc:title>${xmlEscape(recordTitle)}</dc:title><dc:creator>${xmlEscape(creator)}</dc:creator><dcterms:created>${now}</dcterms:created><dcterms:modified>${now}</dcterms:modified>
</cp:coreProperties>`,
    },
    {
      name: "docProps/app.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Flow Docs</Application></Properties>`,
    },
  ]);
}

function createDocxBufferByTemplate(title, user, templateKey) {
  const key = normalizeTemplateKey(templateKey, "");
  if (key === OFFICE_DOCX_TEMPLATE_KEY) {
    if (fs.existsSync(DOCX_TEMPLATE1_FILE)) {
      return fs.readFileSync(DOCX_TEMPLATE1_FILE);
    }
    return createTemplateOnePreviewDocxBuffer(title, user);
  }
  return createBlankDocxBuffer(title, user);
}

function decodeHtmlEntityText(value) {
  return String(value == null ? "" : value)
    .replace(/&#(\d+);/g, (_, code) => {
      const number = Number(code);
      return Number.isFinite(number) ? String.fromCodePoint(number) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const number = Number.parseInt(code, 16);
      return Number.isFinite(number) ? String.fromCodePoint(number) : _;
    })
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function getHtmlAttribute(fragment, name) {
  const escaped = String(name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(fragment || "").match(new RegExp(`\\b${escaped}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? decodeHtmlEntityText(match[2] || match[3] || match[4] || "") : "";
}

function sanitizeDocxExportFileName(value) {
  return (
    safeDecodeURIComponent(String(value || "流程文件.docx"))
      .replace(/[\/\\?%*:|"<>]+/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\.docx$/i, "")
      .slice(0, 180) || "流程文件"
  );
}

function cssColorToHex(value) {
  const raw = String(value || "").trim();
  const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const color = hex[1];
    return color.length === 3 ? color.split("").map((char) => char + char).join("").toUpperCase() : color.toUpperCase();
  }
  const rgb = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgb) {
    return [rgb[1], rgb[2], rgb[3]]
      .map((part) => Math.max(0, Math.min(255, Number(part) || 0)).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  }
  return "";
}

function cssClassColorToHex(value) {
  const match = String(value || "").match(/\bbg-\[#([0-9a-f]{3}|[0-9a-f]{6})\]/i);
  if (!match) return "";
  const color = match[1];
  return color.length === 3 ? color.split("").map((char) => char + char).join("").toUpperCase() : color.toUpperCase();
}

function extractCssStyleValue(style, property) {
  const escaped = String(property || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(style || "").match(new RegExp(`${escaped}\\s*:\\s*([^;]+)`, "i"));
  return match ? match[1].trim() : "";
}

function hasHtmlClass(fragment, className) {
  const classes = getHtmlAttribute(fragment, "class")
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return classes.includes(className);
}

function isDocxExportContentTableTag(tag) {
  return /<table\b/i.test(String(tag || "")) && (
    hasHtmlClass(tag, "premium-matrix") ||
    hasHtmlClass(tag, "sipoc-table") ||
    hasHtmlClass(tag, "editable-table")
  );
}

function normalizeHtmlForDocxExport(html) {
  return String(html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<math\b[\s\S]*?<\/math>/gi, "")
    .replace(/<button\b[\s\S]*?<\/button>/gi, "")
    .replace(/<select\b[\s\S]*?<\/select>/gi, "")
    .replace(/<textarea\b[\s\S]*?<\/textarea>/gi, "")
    .replace(/<input\b[^>]*>/gi, "")
    .replace(/\sdata-[\w-]+="[^"]*"/gi, "")
    .replace(/\scontenteditable="[^"]*"/gi, "");
}

function docxInlineFormat(tag, name, inherited) {
  const style = getHtmlAttribute(tag, "style");
  if (!style && !/^(b|strong|i|em|u)$/.test(name)) return inherited;
  const format = { ...inherited };
  if (name === "b" || name === "strong") format.bold = true;
  if (name === "i" || name === "em") format.italic = true;
  if (name === "u") format.underline = true;
  const weight = extractCssStyleValue(style, "font-weight").toLowerCase();
  if (/^(normal|bold|[1-9]00)$/.test(weight)) format.bold = weight === "bold" || Number(weight) >= 600;
  const slant = extractCssStyleValue(style, "font-style").toLowerCase();
  if (/^(normal|italic|oblique)$/.test(slant)) format.italic = slant !== "normal";
  const decoration = extractCssStyleValue(style, "text-decoration-line") || extractCssStyleValue(style, "text-decoration");
  if (decoration) format.underline = !!inherited.underline || /\bunderline\b/i.test(decoration);
  return format;
}

// Work on the normalized HTML generated by the editor. Keep run boundaries next
// to their text, including nested spans and the text immediately after an image.
function docxFormattedLines(html, stack = [], limit = Infinity) {
  const lines = [];
  let runs = [];
  let length = 0;
  function finishLine() {
    const last = runs.at(-1);
    if (last) {
      const trimmed = last.text.trimEnd();
      length -= last.text.length - trimmed.length;
      last.text = trimmed;
      if (!trimmed) runs.pop();
    }
    if (runs.length) {
      lines.push(runs);
      runs = [];
      length++; // separator in a multi-line cell
    }
  }
  const defaultFormat = {};
  const tokens = /<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g;
  for (const [token] of html.matchAll(tokens)) {
    if (length >= limit) break;
    const tag = /^<(\/?)([\w:-]+)/.exec(token);
    if (tag) {
      const name = tag[2].toLowerCase();
      if (tag[1]) {
        if (/^(p|div|section|article|h[1-6]|li|tr|table)$/.test(name)) finishLine();
        if (stack.at(-1)?.name === name) stack.pop();
      } else if (name === "br") {
        finishLine();
      } else if (!/^(area|base|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(name) && !token.endsWith("/>")) {
        stack.push({ name, format: docxInlineFormat(token, name, stack.at(-1)?.format || defaultFormat) });
      }
      continue;
    }
    if (token.startsWith("<!")) continue;
    const format = stack.at(-1)?.format || defaultFormat;
    const parts = decodeHtmlEntityText(token).split("\n");
    for (const [i, part] of parts.entries()) {
      if (i) finishLine();
      const previous = runs.at(-1);
      let text = part.replace(/\s+/g, " ");
      if (!previous || previous.text.endsWith(" ")) text = text.trimStart();
      text = text.slice(0, Math.max(0, limit - length));
      if (!text) continue;
      if (previous?.format === format) previous.text += text;
      else runs.push({ text, format });
      length += text.length;
    }
  }
  finishLine();
  return lines;
}

function docxExportRun(textValue, options = {}) {
  const size = Number(options.size || 22);
  const bold = options.bold ? "<w:b/>" : "";
  const italic = options.italic ? "<w:i/>" : "";
  const underline = options.underline ? '<w:u w:val="single"/>' : "";
  const color = options.color ? `<w:color w:val="${xmlEscape(options.color)}"/>` : "";
  return `<w:r><w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei"/>${bold}${italic}${color}<w:sz w:val="${size}"/>${underline}<w:noProof/></w:rPr><w:t xml:space="preserve">${xmlEscape(textValue)}</w:t></w:r>`;
}

function docxExportParagraph(content = "", options = {}) {
  const align = options.align ? `<w:jc w:val="${xmlEscape(options.align)}"/>` : "";
  const spacing = `<w:spacing w:before="${Number(options.before || 0)}" w:after="${Number(options.after ?? 120)}" w:line="${Number(options.line || 300)}" w:lineRule="auto"/>`;
  const runs = Array.isArray(content)
    ? content.map(run => docxExportRun(run.text, { ...options, ...run.format })).join("")
    : docxExportRun(content, options);
  return `<w:p><w:pPr>${align}${spacing}</w:pPr>${runs}</w:p>`;
}

function docxExportCell(contentXml, width, options = {}) {
  const fill = options.fill ? `<w:shd w:fill="${xmlEscape(options.fill)}"/>` : "";
  const gridSpan = options.gridSpan && Number(options.gridSpan) > 1 ? `<w:gridSpan w:val="${Number(options.gridSpan)}"/>` : "";
  return `<w:tc><w:tcPr><w:tcW w:w="${Math.max(240, Math.trunc(Number(width) || 1200))}" w:type="dxa"/>${gridSpan}${fill}<w:vAlign w:val="top"/><w:tcMar><w:top w:w="90" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tcMar></w:tcPr>${contentXml || docxExportParagraph("", { after: 0 })}</w:tc>`;
}

function sumDocxWidths(widths, start, span) {
  const safeWidths = Array.isArray(widths) && widths.length ? widths : [9026];
  let total = 0;
  for (let i = 0; i < Math.max(1, Number(span) || 1); i += 1) {
    total += Number(safeWidths[start + i] || safeWidths[safeWidths.length - 1] || 1200);
  }
  return Math.max(240, Math.trunc(total));
}

function normalizeDocxColumnWidths(ratios, usableWidth) {
  const width = Math.max(2400, Number(usableWidth) || 9026);
  const safeRatios = Array.isArray(ratios) && ratios.length ? ratios.map((value) => Math.max(1, Number(value) || 1)) : [1];
  const total = safeRatios.reduce((sum, value) => sum + value, 0) || 1;
  let assigned = 0;
  return safeRatios.map((value, index) => {
    if (index === safeRatios.length - 1) return Math.max(240, Math.trunc(width - assigned));
    const col = Math.max(240, Math.trunc((width * value) / total));
    assigned += col;
    return col;
  });
}

function getDocxTableHeaderText(rows) {
  return (Array.isArray(rows) ? rows.slice(0, 2) : [])
    .flat()
    .map((cell) => String(cell?.text || "").replace(/\s+/g, ""))
    .join("|");
}

function parseDocxWidthRatio(value) {
  const raw = String(value || "").trim();
  if (!raw) return 0;
  const percent = raw.match(/^([\d.]+)\s*%$/);
  if (percent) return Math.max(0, Number(percent[1]) || 0);
  const px = raw.match(/^([\d.]+)\s*px$/i);
  if (px) return Math.max(0, Number(px[1]) || 0);
  const pt = raw.match(/^([\d.]+)\s*pt$/i);
  if (pt) return Math.max(0, (Number(pt[1]) || 0) * 1.333);
  const mm = raw.match(/^([\d.]+)\s*mm$/i);
  if (mm) return Math.max(0, (Number(mm[1]) || 0) * 3.7795);
  const numeric = raw.match(/^([\d.]+)$/);
  return numeric ? Math.max(0, Number(numeric[1]) || 0) : 0;
}

function getDocxTableExplicitColumnRatios(tableHtml, maxCols) {
  const source = String(tableHtml || "");
  const colRatios = [];
  for (const match of source.matchAll(/<col\b[^>]*>/gi)) {
    const tag = match[0];
    const width = parseDocxWidthRatio(extractCssStyleValue(getHtmlAttribute(tag, "style"), "width") || getHtmlAttribute(tag, "width"));
    if (width > 0) colRatios.push(width);
  }
  if (colRatios.length) return colRatios.slice(0, maxCols);

  const firstRow = (source.match(/<tr\b[\s\S]*?<\/tr>/i) || [""])[0];
  const cellMatches = firstRow.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || [];
  for (const cellHtml of cellMatches) {
    const openTag = (cellHtml.match(/^<t[dh]\b[^>]*>/i) || [""])[0];
    const span = Math.max(1, Number(getHtmlAttribute(openTag, "colspan")) || 1);
    const width = parseDocxWidthRatio(extractCssStyleValue(getHtmlAttribute(openTag, "style"), "width") || getHtmlAttribute(openTag, "width"));
    if (width > 0) {
      const perCol = width / span;
      for (let i = 0; i < span; i += 1) colRatios.push(perCol);
    }
  }
  return colRatios.slice(0, maxCols);
}

function getDocxTableColumnWidths(rows, usableWidth, tableHtml = "") {
  const safeRows = Array.isArray(rows) ? rows.filter((row) => Array.isArray(row) && row.length) : [];
  const maxCols = Math.max(1, ...safeRows.map((row) => row.reduce((sum, cell) => sum + Math.max(1, Number(cell.colSpan || 1)), 0)));
  const headerText = getDocxTableHeaderText(safeRows);
  const explicitRatios = getDocxTableExplicitColumnRatios(tableHtml, maxCols);

  if (explicitRatios.length >= maxCols) {
    return normalizeDocxColumnWidths(explicitRatios.slice(0, maxCols), usableWidth);
  }

  if (
    maxCols >= 9 &&
    /供应商/.test(headerText) &&
    /输入要求/.test(headerText) &&
    /工作流\/?活动/.test(headerText) &&
    /输出要求/.test(headerText)
  ) {
    return normalizeDocxColumnWidths([1.05, 1.05, 1.3, 1.05, 1.65, 1.05, 1.25, 1.05, 1.25, 1.05].slice(0, maxCols), usableWidth);
  }

  if (maxCols === 6 && /修订履历|修订日期|修订内容摘要|编制人|审核|批准/.test(headerText)) {
    return normalizeDocxColumnWidths([0.9, 1.2, 2.25, 1, 1, 1], usableWidth);
  }

  if (maxCols === 4 && /文件编号|版本|生效日期|主导部门|文件名称|关联说明/.test(headerText)) {
    return normalizeDocxColumnWidths([1.4, 2.1, 1.25, 2.1], usableWidth);
  }

  if (maxCols === 3 && /会签部门|会签意见|签名|文件名称|文件编号|备注/.test(headerText)) {
    return normalizeDocxColumnWidths([1.45, 2.15, 1.65], usableWidth);
  }

  return normalizeDocxColumnWidths(Array.from({ length: maxCols }, () => 1), usableWidth);
}

function docxExportTable(rows, usableWidth, tableHtml = "") {
  const safeRows = Array.isArray(rows) ? rows.filter((row) => Array.isArray(row) && row.length) : [];
  if (!safeRows.length) return "";
  const maxCols = Math.max(1, ...safeRows.map((row) => row.reduce((sum, cell) => sum + Math.max(1, Number(cell.colSpan || 1)), 0)));
  const colWidths = getDocxTableColumnWidths(safeRows, usableWidth, tableHtml);
  const tableWidth = colWidths.reduce((sum, value) => sum + value, 0);
  const grid = colWidths.map((width) => `<w:gridCol w:w="${Math.trunc(width)}"/>`).join("");
  const borderColor = "CBD5E1";
  return `<w:tbl>
<w:tblPr><w:tblW w:w="${tableWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="6" w:color="${borderColor}"/><w:left w:val="single" w:sz="6" w:color="${borderColor}"/><w:bottom w:val="single" w:sz="6" w:color="${borderColor}"/><w:right w:val="single" w:sz="6" w:color="${borderColor}"/><w:insideH w:val="single" w:sz="6" w:color="${borderColor}"/><w:insideV w:val="single" w:sz="6" w:color="${borderColor}"/></w:tblBorders></w:tblPr>
<w:tblGrid>${grid}</w:tblGrid>
${safeRows
  .map((row, rowIndex) => {
    let colIndex = 0;
    return `<w:tr>${row
    .map((cell) => {
      const span = Math.max(1, Number(cell.colSpan || 1));
      const paragraphs = cell.lines;
      const cellWidth = sumDocxWidths(colWidths, colIndex, span);
      colIndex += span;
      const body = paragraphs.length
        ? paragraphs.map((line) => docxExportParagraph(line, { after: 0, line: 260, size: maxCols >= 8 ? 16 : 18, bold: rowIndex === 0 || cell.header })).join("")
        : docxExportParagraph("", { after: 0 });
      const fill = cell.fill || (rowIndex === 0 || cell.header ? "F8FAFC" : "");
      return docxExportCell(body, cellWidth, { fill, gridSpan: span });
    })
    .join("")}</w:tr>`;
  })
  .join("")}
</w:tbl>`;
}

function parseHtmlTableRowsForDocx(tableHtml) {
  const rows = [];
  const rowMatches = String(tableHtml || "").match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  for (const rowHtml of rowMatches) {
    const cells = [];
    const cellMatches = rowHtml.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || [];
    for (const cellHtml of cellMatches) {
      const openTag = (cellHtml.match(/^<t[dh]\b[^>]*>/i) || [""])[0];
      const style = getHtmlAttribute(openTag, "style");
      const fill =
        cssColorToHex(extractCssStyleValue(style, "background-color") || extractCssStyleValue(style, "background")) ||
        cssClassColorToHex(getHtmlAttribute(openTag, "class"));
      const colSpan = Math.max(1, Number(getHtmlAttribute(openTag, "colspan")) || 1);
      const lines = docxFormattedLines(cellHtml, [], 5000);
      const text = lines.map(runs => runs.map(run => run.text).join("")).join("\n");
      cells.push({ text, lines, colSpan, fill, header: /^<th\b/i.test(openTag) });
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function splitHtmlByTables(html, predicate = () => true) {
  const source = String(html || "");
  const parts = [];
  const tagRe = /<\/?table\b[^>]*>/gi;
  let cursor = 0;
  let tableStart = -1;
  let depth = 0;
  let match;
  while ((match = tagRe.exec(source))) {
    const tag = match[0];
    const isClose = /^<\//.test(tag);
    if (!isClose) {
      if (depth === 0) tableStart = match.index;
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0 && tableStart >= 0) {
        const end = tagRe.lastIndex;
        const tableHtml = source.slice(tableStart, end);
        const openTag = (tableHtml.match(/^<table\b[^>]*>/i) || [""])[0];
        if (predicate(openTag, tableHtml)) {
          if (tableStart > cursor) {
            parts.push({ type: "html", html: source.slice(cursor, tableStart) });
          }
          parts.push({ type: "table", html: tableHtml, tag: openTag });
          cursor = end;
        }
        tableStart = -1;
      }
    }
  }
  if (cursor < source.length) parts.push({ type: "html", html: source.slice(cursor) });
  return parts.length ? parts : [{ type: "html", html: source }];
}

function splitHtmlByTopLevelTables(html) {
  return splitHtmlByTables(html);
}

function splitHtmlByDocxContentTables(html) {
  const source = String(html || "");
  const parts = [];
  const tagRe = /<\/?table\b[^>]*>/gi;
  let cursor = 0;
  let tableStart = -1;
  let depth = 0;
  let match;

  while ((match = tagRe.exec(source))) {
    const tag = match[0];
    const isClose = /^<\//.test(tag);
    if (tableStart < 0) {
      if (!isClose && isDocxExportContentTableTag(tag)) {
        if (match.index > cursor) {
          parts.push({ type: "html", html: source.slice(cursor, match.index) });
        }
        tableStart = match.index;
        depth = 1;
      }
      continue;
    }

    if (!isClose) {
      depth += 1;
    } else {
      depth -= 1;
      if (depth === 0) {
        const end = tagRe.lastIndex;
        const tableHtml = source.slice(tableStart, end);
        const openTag = (tableHtml.match(/^<table\b[^>]*>/i) || [""])[0];
        parts.push({ type: "table", html: tableHtml, tag: openTag });
        cursor = end;
        tableStart = -1;
      }
    }
  }

  if (cursor < source.length) parts.push({ type: "html", html: source.slice(cursor) });
  return parts.length ? parts : [{ type: "html", html: source }];
}

function cleanupDocxExportPageHtml(html) {
  return normalizeHtmlForDocxExport(html)
    .replace(/<div\b[^>]*class\s*=\s*["'][^"']*\bpage-header\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<div\b[^>]*class\s*=\s*["'][^"']*\bpage-break-ruler\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, "");
}

function getImageSizeFromTag(tag, orientation) {
  const style = getHtmlAttribute(tag, "style");
  const widthAttr = getHtmlAttribute(tag, "width");
  const heightAttr = getHtmlAttribute(tag, "height");
  const widthStyle = extractCssStyleValue(style, "width");
  const heightStyle = extractCssStyleValue(style, "height");
  const parsePx = (value) => {
    const match = String(value || "").match(/([\d.]+)\s*px?/i);
    return match ? Number(match[1]) : 0;
  };
  const maxWidth = orientation === "landscape" ? 980 : 640;
  let widthPx = parsePx(widthAttr) || parsePx(widthStyle) || maxWidth;
  let heightPx = parsePx(heightAttr) || parsePx(heightStyle) || Math.round(widthPx * 0.56);
  if (!Number.isFinite(widthPx) || widthPx <= 0) widthPx = maxWidth;
  if (!Number.isFinite(heightPx) || heightPx <= 0) heightPx = Math.round(widthPx * 0.56);
  if (widthPx > maxWidth) {
    const ratio = maxWidth / widthPx;
    widthPx = maxWidth;
    heightPx = Math.max(60, Math.round(heightPx * ratio));
  }
  return { widthEmu: Math.round(widthPx * 9525), heightEmu: Math.round(heightPx * 9525) };
}

function docxExportImageParagraph(image, index) {
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="160"/></w:pPr><w:r><w:drawing>
<wp:inline distT="0" distB="0" distL="0" distR="0">
<wp:extent cx="${image.widthEmu}" cy="${image.heightEmu}"/><wp:docPr id="${index}" name="${xmlEscape(image.name)}"/><wp:cNvGraphicFramePr/>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:pic><pic:nvPicPr><pic:cNvPr id="${index}" name="${xmlEscape(image.name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${xmlEscape(image.rId)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${image.widthEmu}" cy="${image.heightEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>
</a:graphicData></a:graphic>
</wp:inline></w:drawing></w:r></w:p>`;
}

function appendDocxTextAndImagesFromHtml(segmentHtml, ctx, orientation) {
  const imageRe = /<img\b[^>]*src\s*=\s*["']data:image\/([^;"']+)(?:;[^,"']*)?;base64,([^"']+)["'][^>]*>/gi;
  const stack = [];
  function appendText(html) {
    for (const runs of docxFormattedLines(html, stack)) {
      const line = runs.map(run => run.text).join("");
      ctx.parts.push(docxExportParagraph(runs, { size: line.length <= 42 ? 22 : 20, bold: /^(第?\d+|[一二三四五六七八九十]+[、.．]|[A-Z]\b)/.test(line) }));
    }
  }
  let cursor = 0;
  let match;
  while ((match = imageRe.exec(segmentHtml))) {
    appendText(segmentHtml.slice(cursor, match.index));
    const extRaw = String(match[1] || "").toLowerCase().replace("jpeg", "jpg").replace("svg+xml", "svg");
    if (["png", "jpg", "gif", "svg"].includes(extRaw)) {
      try {
        const data = Buffer.from(String(match[2] || "").replace(/\s+/g, ""), "base64");
        if (data.length > 0) {
          const rId = `rIdImage${ctx.images.length + 1}`;
          const name = `image${ctx.images.length + 1}.${extRaw}`;
          const size = getImageSizeFromTag(match[0], orientation);
          ctx.images.push({ rId, name, ext: extRaw, data, ...size });
          ctx.parts.push(docxExportImageParagraph({ rId, name, ...size }, ctx.images.length));
        }
      } catch (_) {
        ctx.parts.push(docxExportParagraph("[图片导出失败]", { color: "DC2626" }));
      }
    } else {
      ctx.parts.push(docxExportParagraph(`[图片格式 ${extRaw || "unknown"} 暂未写入 DOCX]`, { color: "64748B" }));
    }
    cursor = match.index + match[0].length;
  }
  appendText(segmentHtml.slice(cursor));
}

function appendDocxBlocksFromHtml(pageHtml, ctx, orientation) {
  const html = cleanupDocxExportPageHtml(pageHtml);
  const usableWidth = orientation === "landscape" ? 13766 : 9026;
  for (const part of splitHtmlByDocxContentTables(html)) {
    if (part.type !== "table") {
      appendDocxTextAndImagesFromHtml(part.html, ctx, orientation);
      continue;
    }
    const rows = parseHtmlTableRowsForDocx(part.html);
    if (rows.length) {
      ctx.parts.push(docxExportTable(rows, usableWidth, part.html));
      ctx.parts.push(docxExportParagraph("", { after: 160 }));
    }
  }
}

function htmlHasWideDocxTable(html) {
  const source = cleanupDocxExportPageHtml(html);
  for (const part of splitHtmlByDocxContentTables(source)) {
    if (part.type !== "table") continue;
    const rows = parseHtmlTableRowsForDocx(part.html);
    const maxCols = rows.reduce((max, row) => Math.max(max, row.reduce((sum, cell) => sum + Math.max(1, Number(cell.colSpan || 1)), 0)), 0);
    const headerText = getDocxTableHeaderText(rows);
    if (
      maxCols >= 8 ||
      (/供应商/.test(headerText) && /输入要求/.test(headerText) && /工作流\/?活动/.test(headerText) && /输出要求/.test(headerText))
    ) {
      return true;
    }
  }
  return false;
}

function inferDocxPageOrientation(markerTag, pageHtml) {
  const raw = `${markerTag || ""}\n${pageHtml || ""}`;
  if (/a4-page-landscape|data-orientation=["']landscape["']|page-orientation-landscape/i.test(raw)) return "landscape";
  if (htmlHasWideDocxTable(raw)) return "landscape";
  return "portrait";
}

function parseHtmlPagesForDocx(html) {
  const source = normalizeHtmlForDocxExport(html);
  const markerRe = /<div\b[^>]*class\s*=\s*["'][^"']*\ba4-page(?:-landscape)?\b[^"']*["'][^>]*>/gi;
  const markers = [];
  let match;
  while ((match = markerRe.exec(source))) {
    markers.push({ index: match.index, tag: match[0] });
  }
  if (!markers.length) {
    return [{ orientation: inferDocxPageOrientation("", source), html: source }];
  }
  return markers.map((item, index) => {
    const next = markers[index + 1];
    const pageHtml = source.slice(item.index, next ? next.index : source.length);
    return {
      orientation: inferDocxPageOrientation(item.tag, pageHtml),
      html: pageHtml,
    };
  });
}

function docxExportSectionPr(orientation, nextPage = false) {
  const landscape = orientation === "landscape";
  const width = landscape ? 16838 : 11906;
  const height = landscape ? 11906 : 16838;
  return `<w:sectPr>${nextPage ? '<w:type w:val="nextPage"/>' : ""}<w:pgSz w:w="${width}" w:h="${height}"${landscape ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;
}

function ensureDocxContentTypeDefault(xml, ext, contentType) {
  const source = String(xml || "");
  const safeExt = String(ext || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`<Default\\s+Extension=["']${safeExt}["']`, "i").test(source)) return source;
  return source.replace(
    /<\/Types>\s*$/i,
    `<Default Extension="${xmlEscape(ext)}" ContentType="${xmlEscape(contentType)}"/></Types>`
  );
}

function buildDocxCoreProperties(title, creator, now) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
<dc:title>${xmlEscape(title)}</dc:title><dc:creator>${xmlEscape(creator)}</dc:creator><dcterms:created>${now}</dcterms:created><dcterms:modified>${now}</dcterms:modified>
</cp:coreProperties>`;
}

function buildDocxAppProperties() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Flow Docs</Application></Properties>`;
}

function createDocxExportPackageFromTemplate(documentXml, ctx, options = {}) {
  if (!fs.existsSync(DOCX_TEMPLATE1_FILE)) return null;
  let entries;
  try {
    entries = readZipEntries(fs.readFileSync(DOCX_TEMPLATE1_FILE));
  } catch (err) {
    console.warn("read docx template package failed:", err.message || err);
    return null;
  }

  const title = String(options.title || options.fileName || "流程文件").slice(0, 160);
  const creator = String(options.creator || "系统").slice(0, 80);
  const now = options.now || new Date().toISOString();
  const images = Array.isArray(ctx?.images) ? ctx.images : [];
  const contentTypeByExt = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
  };

  let contentTypes = (entries.get("[Content_Types].xml") || Buffer.from("")).toString("utf8");
  if (!contentTypes) return null;
  for (const image of images) {
    const ext = String(image.ext || "").toLowerCase();
    if (contentTypeByExt[ext]) {
      contentTypes = ensureDocxContentTypeDefault(contentTypes, ext, contentTypeByExt[ext]);
    }
  }

  let rels = (entries.get("word/_rels/document.xml.rels") || Buffer.from("")).toString("utf8");
  if (!rels) {
    rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
  }
  const imageRels = images
    .map((image) => `<Relationship Id="${xmlEscape(image.rId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${xmlEscape(image.name)}"/>`)
    .join("");
  rels = rels.replace(/<\/Relationships>\s*$/i, `${imageRels}</Relationships>`);

  const skip = new Set([
    "[Content_Types].xml",
    "word/document.xml",
    "word/_rels/document.xml.rels",
    "docProps/core.xml",
    "docProps/app.xml",
    ...images.map(image => `word/media/${image.name}`),
  ]);
  const files = [];
  for (const [name, data] of entries) {
    if (skip.has(name)) continue;
    files.push({ name, data });
  }
  files.push(
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "word/document.xml", data: documentXml },
    { name: "word/_rels/document.xml.rels", data: rels },
    { name: "docProps/core.xml", data: buildDocxCoreProperties(title, creator, now) },
    { name: "docProps/app.xml", data: buildDocxAppProperties() },
    ...images.map((image) => ({ name: `word/media/${image.name}`, data: image.data }))
  );
  return createStoredZip(files);
}

const { documentFromLayout, LayoutError } = require("./docx-page-layout");

function createDocxBufferFromLayout(layout, options = {}) {
  const { documentXml, images } = documentFromLayout(layout);
  return packageDocxDocument(documentXml, { images }, options);
}

function createDocxBufferFromExportHtml(html, options = {}) {
  const title = String(options.title || options.fileName || "流程文件").slice(0, 160);
  const creator = String(options.creator || "系统").slice(0, 80);
  const pages = parseHtmlPagesForDocx(html).filter((page) => String(page.html || "").trim());
  const ctx = { parts: [], images: [] };
  const safePages = pages.length ? pages : [{ orientation: "portrait", html: html || "" }];

  safePages.forEach((page, index) => {
    appendDocxBlocksFromHtml(page.html, ctx, page.orientation);
    if (index < safePages.length - 1) {
      ctx.parts.push(`<w:p><w:pPr>${docxExportSectionPr(page.orientation, true)}</w:pPr></w:p>`);
    }
  });
  const finalOrientation = safePages[safePages.length - 1]?.orientation || "portrait";
  const now = new Date().toISOString();
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body>
${ctx.parts.join("\n") || docxExportParagraph(title)}
${docxExportSectionPr(finalOrientation, false)}
</w:body>
</w:document>`;
  return packageDocxDocument(documentXml, ctx, { title, creator, now });
}

function packageDocxDocument(documentXml, ctx, options) {
  const title = String(options.title || options.fileName || "流程文件").slice(0, 160);
  const creator = String(options.creator || "系统").slice(0, 80);
  const now = options.now || new Date().toISOString();
  const contentTypeByExt = {
    png: "image/png",
    jpg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
  };
  const imageDefaults = [...new Set(ctx.images.map((image) => image.ext))]
    .map((ext) => `<Default Extension="${xmlEscape(ext)}" ContentType="${xmlEscape(contentTypeByExt[ext] || "application/octet-stream")}"/>`)
    .join("\n");
  const imageRels = ctx.images
    .map((image) => `<Relationship Id="${xmlEscape(image.rId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${xmlEscape(image.name)}"/>`)
    .join("\n");
  const templatePackage = createDocxExportPackageFromTemplate(documentXml, ctx, { title, creator, now });
  if (templatePackage) return templatePackage;
  return createStoredZip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${imageDefaults}
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`,
    },
    { name: "word/document.xml", data: documentXml },
    {
      name: "word/_rels/document.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${imageRels}
</Relationships>`,
    },
    {
      name: "word/styles.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei"/><w:sz w:val="22"/></w:rPr></w:style></w:styles>`,
    },
    {
      name: "word/settings.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:proofState w:spelling="clean" w:grammar="clean"/><w:defaultTabStop w:val="720"/></w:settings>`,
    },
    {
      name: "docProps/core.xml",
      data: buildDocxCoreProperties(title, creator, now),
    },
    {
      name: "docProps/app.xml",
      data: buildDocxAppProperties(),
    },
    ...ctx.images.map((image) => ({ name: `word/media/${image.name}`, data: image.data })),
  ]);
}

function readZipEntryBuffer(zipBuffer, entryName, maxOutputLength) {
  if (!Buffer.isBuffer(zipBuffer)) return null;
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65558);
  for (let offset = zipBuffer.length - 22; offset >= minOffset; offset -= 1) {
    if (zipBuffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const centralSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const centralOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  let cursor = centralOffset;
  const centralEnd = centralOffset + centralSize;

  while (cursor + 46 <= centralEnd && cursor + 46 <= zipBuffer.length) {
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const fileNameLength = zipBuffer.readUInt16LE(cursor + 28);
    const extraLength = zipBuffer.readUInt16LE(cursor + 30);
    const commentLength = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.slice(cursor + 46, cursor + 46 + fileNameLength).toString("utf8");

    if (name === entryName) {
      if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;
      const localNameLength = zipBuffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = zipBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
      if (dataStart + compressedSize > zipBuffer.length) return null;
      const data = zipBuffer.slice(dataStart, dataStart + compressedSize);
      if (method === 0) return maxOutputLength && data.length > maxOutputLength ? null : data;
      if (method === 8) return zlib.inflateRawSync(data, maxOutputLength ? { maxOutputLength } : undefined);
      return null;
    }

    cursor += 46 + fileNameLength + extraLength + commentLength;
  }

  return null;
}

function xmlDecode(value) {
  return String(value || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'");
}

function extractDocxTextNodes(buffer) {
  const xmlBuffer = readZipEntryBuffer(buffer, "word/document.xml");
  if (!xmlBuffer) return [];
  const xml = xmlBuffer.toString("utf8");
  return Array.from(xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g))
    .map((match) => xmlDecode(match[1]).trim())
    .filter(Boolean);
}

function extractOfficeTemplateMeta(buffer) {
  const texts = extractDocxTextNodes(buffer);
  const valueAfter = (label) => {
    const index = texts.findIndex((text) => text.replace(/\s+/g, "") === label.replace(/\s+/g, ""));
    return index >= 0 ? String(texts[index + 1] || "").trim() : "";
  };
  const docNo = valueAfter("文件编号") || texts.find((text) => /^[A-Z]{2,}[-_][A-Z0-9][A-Z0-9._-]*$/i.test(text)) || "";
  const department = valueAfter("主导部门");
  const title = texts.find((text, index) => {
    if (index > 20) return false;
    if (/公司|STANDARD OPERATING PROCEDURE|^L\d+$|文件编号|版本|状态|生效日期|主导部门/i.test(text)) return false;
    return /[\u4e00-\u9fa5]/.test(text) && text.length >= 4 && text.length <= 60;
  }) || "";
  return {
    title,
    docNo,
    department,
  };
}

function safeSecretEqual(expected, supplied) {
  const expectedDigest = crypto.createHash("sha256").update(String(expected || "")).digest();
  const suppliedDigest = crypto.createHash("sha256").update(String(supplied || "")).digest();
  return crypto.timingSafeEqual(expectedDigest, suppliedDigest);
}

function decodePortalHeader(req, name) {
  try {
    return decodeURIComponent(String(req.headers[name] || "")).trim();
  } catch (_) {
    return "";
  }
}

function getPortalUser(req, res, options) {
  if (!PORTAL_TOKEN) {
    sendJson(res, 503, { error: "Portal integration is not configured" });
    return null;
  }
  if (!safeSecretEqual(PORTAL_TOKEN, req.headers["x-portal-token"])) {
    sendJson(res, 403, { error: "Invalid Portal credential" });
    return null;
  }
  const userId = decodePortalHeader(req, "x-portal-user-id");
  if (!userId || userId.length > 128) {
    sendJson(res, 400, { error: "Invalid Portal user identity" });
    return null;
  }
  const apps = String(req.headers["x-portal-apps"] || "")
    .split(",")
    .map((value) => {
      try { return decodeURIComponent(value).trim().toLowerCase(); }
      catch (_) { return ""; }
    })
    .filter(Boolean);
  if (!apps.includes("dcc")) {
    sendJson(res, 403, { error: "Portal user is not allowed to access DCC" });
    return null;
  }
  const user = readUsers(options).find((item) => item.username === userId);
  if (!user) {
    sendJson(res, 403, { error: "Portal user is not mapped to a DCC account" });
    return null;
  }
  return publicUser(user);
}

// Only the authenticated Portal process may read or rename its mapped administrator.
async function handlePortalSelfProfile(req, res) {
  if (req.method !== "GET" && req.method !== "PUT") return sendJson(res, 405, { error: "Method not allowed" });
  const peer = req.socket.remoteAddress;
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer)) {
    return sendJson(res, 403, { error: "Forbidden" });
  }
  let profileKey;
  try {
    profileKey = fs.readFileSync(process.env.WENJIAN_PORTAL_PROFILE_KEY_FILE || "/etc/wenjian-portal/self-profile.key", "utf8").trim();
  } catch (_) {
    return sendJson(res, 503, { error: "Profile service is not configured" });
  }
  if (profileKey.length < 32 || safeSecretEqual(PORTAL_TOKEN, profileKey)) {
    return sendJson(res, 503, { error: "Profile service is not configured" });
  }
  if (!safeSecretEqual(profileKey, req.headers["x-portal-profile-key"])
      || req.headers["x-portal-apps"] !== "dcc" || req.headers["x-portal-roles"] !== "portal_admin") {
    return sendJson(res, 403, { error: "Forbidden" });
  }
  const username = decodePortalHeader(req, "x-portal-user-id");
  if (!username || username.length > 128) return sendJson(res, 403, { error: "Forbidden" });
  let displayName;
  if (req.method === "PUT") {
    let body;
    try {
      body = JSON.parse((await readBody(req, 2048)).toString("utf8"));
    } catch (_) {
      return sendJson(res, 400, { error: "Invalid profile update" });
    }
    if (!body || Object.keys(body).length !== 1 || typeof body.displayName !== "string"
        || /[\u0000-\u001f\u007f]/.test(body.displayName)) {
      return sendJson(res, 400, { error: "Invalid profile update" });
    }
    displayName = body.displayName.trim();
    if (!displayName || displayName.length > 64) return sendJson(res, 400, { error: "Invalid display name" });
  }

  // Re-read after the request body so a concurrent role or account change wins.
  // Preserve every other account field exactly as stored.
  let users;
  try { users = JSON.parse(fs.readFileSync(USERS_FILE, "utf8")); }
  catch (_) { return sendJson(res, 503, { error: "User store unavailable" }); }
  if (!Array.isArray(users)) return sendJson(res, 503, { error: "User store unavailable" });
  const matches = users.filter(user => user?.username === username);
  if (matches.length !== 1 || !isAdmin(matches[0]) || !matches[0].passwordHash) {
    return sendJson(res, 403, { error: "Forbidden" });
  }
  const user = matches[0];
  if (displayName !== undefined && user.displayName !== displayName) {
    user.displayName = displayName;
    writeJsonAtomic(USERS_FILE, users);
  }
  return sendJson(res, 200, { username, displayName: user.displayName || username });
}

function readOfficeTemplateBuffer() {
  if (!fs.existsSync(DOCX_TEMPLATE1_FILE)) return null;
  try {
    return fs.readFileSync(DOCX_TEMPLATE1_FILE);
  } catch (_) {
    return null;
  }
}

function normalizeRevision(value, fallback = 0) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return Math.max(0, Number(fallback) || 0);
  return Math.trunc(number);
}

function normalizeSpecialBoardData(input = {}) {
  const raw = input && typeof input === "object" ? input : {};
  const depts = Array.isArray(raw.depts) ? raw.depts.map((v) => String(v || "").trim()).filter(Boolean) : [];
  const arch = Array.isArray(raw.arch) ? raw.arch : [];
  const plans = Array.isArray(raw.plans) ? raw.plans : [];
  const notes =
    raw.notes && typeof raw.notes === "object"
      ? raw.notes
      : { depts: "", modules: "", flows: "", sipoc: "", drafting: "", final: "", published: "" };
  const deptOrg = raw.deptOrg && typeof raw.deptOrg === "object" ? raw.deptOrg : {};
  return {
    depts,
    arch,
    notes,
    plans,
    deptOrg,
  };
}

function sanitizeDeptFileName(name) {
  return String(name || "")
    .trim()
    .replace(/[/\\?%*:|"<>\s]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 120) || "dept";
}

function getDeptFilePath(deptName) {
  const safe = sanitizeDeptFileName(deptName);
  const resolved = path.resolve(SPECIAL_BOARD_DEPTS_DIR, safe + ".json");
  if (!resolved.startsWith(path.resolve(SPECIAL_BOARD_DEPTS_DIR) + path.sep)) {
    throw new Error("Invalid dept name");
  }
  return resolved;
}

function readSpecialBoardMetaFromFile() {
  if (!fs.existsSync(SPECIAL_BOARD_META_FILE)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(SPECIAL_BOARD_META_FILE, "utf8"));
    return {
      revision: Math.max(0, Math.trunc(Number(raw.revision) || 0)),
      updatedAt: String(raw.updatedAt || ""),
      updatedBy: String(raw.updatedBy || ""),
      depts: Array.isArray(raw.depts) ? raw.depts.map((v) => String(v || "").trim()).filter(Boolean) : [],
      notes: raw.notes && typeof raw.notes === "object"
        ? raw.notes
        : { depts: "", modules: "", flows: "", sipoc: "", drafting: "", final: "", published: "" },
      deptOrg: raw.deptOrg && typeof raw.deptOrg === "object" ? raw.deptOrg : {},
    };
  } catch (_) {
    return { revision: 0, updatedAt: "", updatedBy: "", depts: [], notes: {}, deptOrg: {} };
  }
}

function readDeptStoreFromFile(deptName) {
  try {
    const filePath = getDeptFilePath(deptName);
    if (!fs.existsSync(filePath)) {
      return { revision: 0, updatedAt: "", updatedBy: "", arch: [], plans: [], deptOrg: {} };
    }
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return {
      revision: Math.max(0, Math.trunc(Number(raw.revision) || 0)),
      updatedAt: String(raw.updatedAt || ""),
      updatedBy: String(raw.updatedBy || ""),
      arch: Array.isArray(raw.arch) ? raw.arch : [],
      plans: Array.isArray(raw.plans) ? raw.plans : [],
      deptOrg: raw.deptOrg && typeof raw.deptOrg === "object" ? raw.deptOrg : {},
    };
  } catch (_) {
    return { revision: 0, updatedAt: "", updatedBy: "", arch: [], plans: [], deptOrg: {} };
  }
}

function assembleSpecialBoardFromPerDept(meta) {
  const depts = Array.isArray(meta.depts) ? meta.depts : [];
  let arch = [], plans = [], deptOrg = meta.deptOrg && typeof meta.deptOrg === "object" ? { ...meta.deptOrg } : {};
  for (const deptName of depts) {
    const d = readDeptStoreFromFile(deptName);
    arch = arch.concat(d.arch);
    plans = plans.concat(d.plans);
    if (d.deptOrg && typeof d.deptOrg === "object") {
      Object.assign(deptOrg, d.deptOrg);
    }
  }
  return {
    revision: meta.revision,
    updatedAt: meta.updatedAt,
    updatedBy: meta.updatedBy,
    data: normalizeSpecialBoardData({ depts, arch, plans, deptOrg, notes: meta.notes }),
  };
}

function migrateToPerDeptStorage() {
  if (fs.existsSync(SPECIAL_BOARD_META_FILE)) return;
  if (!fs.existsSync(SPECIAL_BOARD_FILE)) return;
  try {
    const old = JSON.parse(fs.readFileSync(SPECIAL_BOARD_FILE, "utf8"));
    const revision = Math.max(0, Math.trunc(Number(old.revision) || 0));
    const data = normalizeSpecialBoardData(old.data || {});
    const now = String(old.updatedAt || new Date().toISOString());
    const by = String(old.updatedBy || "system");

    const newMeta = {
      revision,
      updatedAt: now,
      updatedBy: by,
      depts: data.depts,
      notes: data.notes,
      deptOrg: data.deptOrg,
    };
    fs.writeFileSync(SPECIAL_BOARD_META_FILE, JSON.stringify(newMeta, null, 2), "utf8");

    for (const deptName of data.depts) {
      const deptData = {
        revision,
        updatedAt: now,
        updatedBy: by,
        arch: data.arch.filter((m) => m.dept === deptName),
        plans: data.plans.filter((p) => p.dept === deptName),
        deptOrg: data.deptOrg[deptName] != null ? { [deptName]: data.deptOrg[deptName] } : {},
      };
      fs.writeFileSync(getDeptFilePath(deptName), JSON.stringify(deptData), "utf8");
    }
    console.log(`[SpecialBoard] Migrated to per-dept storage: ${data.depts.length} depts`);
  } catch (err) {
    console.error("[SpecialBoard] Migration failed:", err.message);
  }
}

function writeDeptStoreToFile(deptName, deptData, user, options = {}) {
  migrateToPerDeptStorage();
  const currentMeta = readSpecialBoardMetaFromFile() || {
    revision: 0, updatedAt: "", updatedBy: "", depts: [], notes: {}, deptOrg: {},
  };
  const currentDept = readDeptStoreFromFile(deptName);

  if (options.expectedDeptRevision !== undefined && options.expectedDeptRevision !== null) {
    const expected = Number(options.expectedDeptRevision);
    if (Number.isFinite(expected) && expected >= 0 && Math.trunc(expected) !== currentDept.revision) {
      return { conflict: true, currentDeptRevision: currentDept.revision, currentGlobalRevision: currentMeta.revision };
    }
  }

  const now = new Date().toISOString();
  const updatedBy = String(user?.username || "system");
  const newDeptRevision = currentDept.revision + 1;
  const newGlobalRevision = currentMeta.revision + 1;

  const newDeptStore = {
    revision: newDeptRevision,
    updatedAt: now,
    updatedBy,
    arch: Array.isArray(deptData.arch) ? deptData.arch.map((item) => ({ ...item, dept: deptName })) : [],
    plans: Array.isArray(deptData.plans) ? deptData.plans.map((item) => ({ ...item, dept: deptName })) : [],
    deptOrg:
      deptData.deptOrg && typeof deptData.deptOrg === "object" && deptData.deptOrg[deptName] !== undefined
        ? { [deptName]: deptData.deptOrg[deptName] }
        : {},
  };
  fs.writeFileSync(getDeptFilePath(deptName), JSON.stringify(newDeptStore), "utf8");

  const newMeta = {
    ...currentMeta,
    revision: newGlobalRevision,
    updatedAt: now,
    updatedBy,
  };
  if (deptData.deptOrg && typeof deptData.deptOrg === "object") {
    const mergedMetaDeptOrg = { ...(newMeta.deptOrg || {}) };
    Object.keys(deptData.deptOrg).forEach((key) => {
      if (key !== deptName) mergedMetaDeptOrg[key] = deptData.deptOrg[key];
    });
    newMeta.deptOrg = mergedMetaDeptOrg;
  }
  if (!newMeta.depts.includes(deptName)) {
    newMeta.depts = [...newMeta.depts, deptName];
  }
  fs.writeFileSync(SPECIAL_BOARD_META_FILE, JSON.stringify(newMeta, null, 2), "utf8");

  specialBoardStoreCache = null; // invalidate cache
  lastSpecialBoardChangedDept = deptName;
  broadcastSpecialBoardUpdate({ revision: newGlobalRevision, updatedAt: now, updatedBy }, deptName);

  return {
    conflict: false,
    revision: newGlobalRevision,
    deptRevision: newDeptRevision,
    updatedAt: now,
    updatedBy,
  };
}

// Names used by accounts, controlled files and per-department storage are stable keys.
function boardNodeKeys(data) {
  return new Set([...data.depts, ...Object.keys(data.deptOrg),
    ...Object.values(data.deptOrg).map(node => node?.parent).filter(Boolean)]);
}

function boardNodeDeletionBlock(key, current, next) {
  if (Object.values(next.deptOrg).some(node => node?.parent === key)) return "仍有直属下级，请先调整下级的上级组织。";
  if (current.arch.some(module => module.dept === key) || current.plans.some(plan => plan.dept === key))
    return "仍有业务模块或月度计划，请先转移或移除部门内容。";
  if (readUsers().some(user => user.department === key)) return "仍有关联账号，请先在账号管理中调整部门归属。";
  if (listEditorDrafts({ role: "admin" }).some(draft => draft.department === key)) return "仍有归属此部门的编辑草稿，请先调整草稿归属。";
  if (listStoredDocuments({ role: "admin" }).some(doc => doc.department === key)) return "仍有归属此部门的文件，请先调整文件归属。";
  if (Object.values(readAttachmentMeta()).some(file => file.bindings?.some(binding => binding.dept === key)))
    return "仍有绑定此部门的附件，请先调整附件归属。";
  return "";
}

function isBoardDisplayName(label) {
  return typeof label === "string" && label === label.trim() && label.length > 0 && label.length <= 120 &&
    !/[\x00-\x1f\x7f]/.test(label) && !Object.hasOwn(Object.prototype, label) && label !== "prototype";
}

function checkBoardStructureSave(previous, next) {
  const nextKeys = boardNodeKeys(next);
  const previousKeys = boardNodeKeys(previous);
  const labels = new Map();
  for (const key of nextKeys) {
    const savedLabel = previous.deptOrg[key]?.displayName;
    const incomingLabel = next.deptOrg[key]?.displayName;
    if (!savedLabel && incomingLabel && (previousKeys.has(key) ||
        !isBoardDisplayName(incomingLabel) || readUsers().some(user => user.department === incomingLabel && incomingLabel !== key)))
      return "请在组织节点操作中修改名称。";
    const label = savedLabel || incomingLabel || key;
    if ((label !== key && nextKeys.has(label)) || labels.has(label))
      return "组织名称与现有节点或部门标识重复。";
    labels.set(label, key);
    if (previous.deptOrg[key]?.displayName)
      next.deptOrg[key] = { ...next.deptOrg[key], displayName: label };
  }
  if (new Set(next.depts).size !== next.depts.length) return "部门名称与已有部门的固定标识重复。";
  for (const key of previousKeys) {
    const lostBusiness = previous.depts.includes(key) && !next.depts.includes(key);
    if (nextKeys.has(key) && !lostBusiness) continue;
    const reason = boardNodeDeletionBlock(key, previous, nextKeys.has(key) ? next : previous);
    if (reason) return reason;
  }
  return "";
}

function filterSpecialBoardDataForUser(store, user) {
  if (user && (user.role === "admin" || user.specialBoardViewAll)) return store;
  if (!user || !String(user.department || "").trim()) {
    return {
      ...store,
      data: { depts: [], arch: [], plans: [], deptOrg: {}, notes: {} },
    };
  }
  const dept = user.department;
  const d = store.data || {};
  return {
    ...store,
    data: {
      depts: (d.depts || []).filter((n) => n === dept),
      arch: (d.arch || []).filter((m) => m.dept === dept),
      plans: (d.plans || []).filter((p) => p.dept === dept),
      deptOrg: d.deptOrg != null && d.deptOrg[dept] != null
        ? { [dept]: d.deptOrg[dept] }
        : {},
      notes: {},
    },
  };
}

function hasSpecialBoardData(input = {}) {
  const data = normalizeSpecialBoardData(input);
  return Boolean(
    data.depts.length ||
      data.arch.length ||
      data.plans.length ||
      Object.keys(data.deptOrg || {}).length ||
      Object.values(data.notes || {}).some((value) => String(value || "").trim())
  );
}

function readSpecialBoardStoreFromFile() {
  // Fast path: serve from in-memory cache
  if (specialBoardStoreCache !== null) return specialBoardStoreCache;

  migrateToPerDeptStorage();
  const meta = readSpecialBoardMetaFromFile();
  let store;
  if (meta) {
    store = assembleSpecialBoardFromPerDept(meta);
  } else if (!fs.existsSync(SPECIAL_BOARD_FILE)) {
    store = { revision: 0, updatedAt: "", updatedBy: "", data: normalizeSpecialBoardData({}) };
  } else {
    try {
      const raw = JSON.parse(fs.readFileSync(SPECIAL_BOARD_FILE, "utf8"));
      const parsedRevision = Number(raw.revision);
      const revision =
        Number.isFinite(parsedRevision) && parsedRevision >= 0
          ? Math.trunc(parsedRevision)
          : raw.updatedAt ? 1 : 0;
      store = {
        revision,
        updatedAt: String(raw.updatedAt || ""),
        updatedBy: String(raw.updatedBy || ""),
        data: normalizeSpecialBoardData(raw.data),
      };
    } catch (_) {
      store = { revision: 0, updatedAt: "", updatedBy: "", data: normalizeSpecialBoardData({}) };
    }
  }
  specialBoardStoreCache = store;
  return store;
}

function buildSpecialBoardChangesPayloadFromStore(store, queryRevision, includeData = false) {
  const parsedRevision = Number(queryRevision);
  const knownRevision = Number.isFinite(parsedRevision) ? Math.max(0, Math.trunc(parsedRevision)) : null;
  const changed = knownRevision === null || store.revision > knownRevision;

  return {
    changed,
    revision: Number(store.revision || 0),
    updatedAt: String(store.updatedAt || ""),
    updatedBy: String(store.updatedBy || ""),
    ...(changed && includeData ? { data: store.data } : {}),
  };
}

function writeSpecialBoardStoreToFile(data, user, options = {}) {
  migrateToPerDeptStorage();
  const currentMeta = readSpecialBoardMetaFromFile();
  const currentRevision = currentMeta ? currentMeta.revision : 0;
  const normalizedData = normalizeSpecialBoardData(data);

  const incomingHasData = hasSpecialBoardData(normalizedData);
  if (currentMeta && !incomingHasData && !options.allowEmptyOverwrite) {
    const assembled = assembleSpecialBoardFromPerDept(currentMeta);
    if (hasSpecialBoardData(assembled.data)) {
      return { conflict: true, current: assembled, blockedEmptyOverwrite: true };
    }
  }

  const hasExpectedRevision =
    options.expectedRevision !== undefined &&
    options.expectedRevision !== null &&
    options.expectedRevision !== "";
  if (hasExpectedRevision) {
    const expectedRevision = Number(options.expectedRevision);
    if (Number.isFinite(expectedRevision) && expectedRevision >= 0 && Math.trunc(expectedRevision) !== currentRevision) {
      const current = currentMeta
        ? assembleSpecialBoardFromPerDept(currentMeta)
        : { revision: 0, updatedAt: "", updatedBy: "", data: normalizeSpecialBoardData({}) };
      return { conflict: true, current };
    }
  }

  const newRevision = currentRevision + 1;
  const now = new Date().toISOString();
  const updatedBy = String(user?.username || "system");

  const newMeta = {
    revision: newRevision,
    updatedAt: now,
    updatedBy,
    depts: normalizedData.depts,
    notes: normalizedData.notes,
    deptOrg: normalizedData.deptOrg,
  };
  fs.writeFileSync(SPECIAL_BOARD_META_FILE, JSON.stringify(newMeta, null, 2), "utf8");

  for (const deptName of normalizedData.depts) {
    const deptData = {
      revision: newRevision,
      updatedAt: now,
      updatedBy,
      arch: normalizedData.arch.filter((m) => m.dept === deptName),
      plans: normalizedData.plans.filter((p) => p.dept === deptName),
      deptOrg: normalizedData.deptOrg[deptName] != null
        ? { [deptName]: normalizedData.deptOrg[deptName] }
        : {},
    };
    fs.writeFileSync(getDeptFilePath(deptName), JSON.stringify(deptData), "utf8");
  }

  const payload = { revision: newRevision, updatedAt: now, updatedBy };
  specialBoardStoreCache = null; // invalidate cache
  lastSpecialBoardChangedDept = null;
  broadcastSpecialBoardUpdate(payload, null);
  return { conflict: false, current: { ...payload, data: normalizedData } };
}

function getSpecialBoardPgPool() {
  if (specialBoardPgPool) return specialBoardPgPool;
  let PoolCtor = null;
  try {
    ({ Pool: PoolCtor } = require("pg"));
  } catch (error) {
    throw new Error("SPECIAL_BOARD_STORAGE=postgres requires package 'pg'. Run: npm install pg");
  }

  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);
  const poolConfig = hasDatabaseUrl
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: PG_SSL ? { rejectUnauthorized: false } : false,
      }
    : {
        host: process.env.PGHOST || "127.0.0.1",
        port: Number(process.env.PGPORT || 5432),
        database: process.env.PGDATABASE || "sop_company_app",
        user: process.env.PGUSER || "sopapp",
        password: process.env.PGPASSWORD || "",
        ssl: PG_SSL ? { rejectUnauthorized: false } : false,
      };
  specialBoardPgPool = new PoolCtor(poolConfig);
  return specialBoardPgPool;
}

async function ensureSpecialBoardDbReady() {
  if (specialBoardDbReady) return;
  const pool = getSpecialBoardPgPool();
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS special_board_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision BIGINT NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT '',
        updated_by TEXT NOT NULL DEFAULT '',
        data JSONB NOT NULL DEFAULT '{}'::jsonb
      )
    `);
    await client.query(`
      INSERT INTO special_board_state (id, revision, updated_at, updated_by, data)
      VALUES (1, 0, '', '', '{}'::jsonb)
      ON CONFLICT (id) DO NOTHING
    `);

    // one-time seed from legacy file if DB is still empty
    const rowRes = await client.query(
      "SELECT revision, updated_at, updated_by, data FROM special_board_state WHERE id = 1 LIMIT 1"
    );
    const row = rowRes.rows[0] || null;
    const dbRevision = row ? Number(row.revision || 0) : 0;
    const dbHasData = hasSpecialBoardData(row?.data || {});
    if (dbRevision <= 0 && !dbHasData && fs.existsSync(SPECIAL_BOARD_FILE)) {
      const fileStore = readSpecialBoardStoreFromFile();
      if (Number(fileStore.revision || 0) > 0 || hasSpecialBoardData(fileStore.data)) {
        await client.query(
          `
            UPDATE special_board_state
               SET revision = $1,
                   updated_at = $2,
                   updated_by = $3,
                   data = $4::jsonb
             WHERE id = 1
          `,
          [
            Number(fileStore.revision || 0),
            String(fileStore.updatedAt || ""),
            String(fileStore.updatedBy || ""),
            JSON.stringify(normalizeSpecialBoardData(fileStore.data)),
          ]
        );
      }
    }
    specialBoardDbReady = true;
  } finally {
    client.release();
  }
}

function normalizeSpecialBoardRow(row) {
  return {
    revision: Number(row?.revision || 0),
    updatedAt: String(row?.updated_at || ""),
    updatedBy: String(row?.updated_by || ""),
    data: normalizeSpecialBoardData(row?.data),
  };
}

async function readSpecialBoardStore() {
  // Shared in-memory cache works for both file and postgres paths
  if (specialBoardStoreCache !== null) return specialBoardStoreCache;

  if (SPECIAL_BOARD_STORAGE !== "postgres") {
    return readSpecialBoardStoreFromFile();
  }
  await ensureSpecialBoardDbReady();
  const pool = getSpecialBoardPgPool();
  const result = await pool.query(
    "SELECT revision, updated_at, updated_by, data FROM special_board_state WHERE id = 1 LIMIT 1"
  );
  const store = result.rows.length
    ? normalizeSpecialBoardRow(result.rows[0])
    : { revision: 0, updatedAt: "", updatedBy: "", data: normalizeSpecialBoardData({}) };
  specialBoardStoreCache = store;
  return store;
}

async function buildSpecialBoardChangesPayload(queryRevision, includeData = false) {
  const store = await readSpecialBoardStore();
  return buildSpecialBoardChangesPayloadFromStore(store, queryRevision, includeData);
}

async function writeSpecialBoardStore(data, user, options = {}) {
  if (SPECIAL_BOARD_STORAGE !== "postgres") {
    return writeSpecialBoardStoreToFile(data, user, options);
  }

  await ensureSpecialBoardDbReady();
  const pool = getSpecialBoardPgPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const currentRes = await client.query(
      "SELECT revision, updated_at, updated_by, data FROM special_board_state WHERE id = 1 FOR UPDATE"
    );
    const current = normalizeSpecialBoardRow(currentRes.rows[0] || {});
    const normalizedData = normalizeSpecialBoardData(data);
    const currentHasData = hasSpecialBoardData(current.data);
    const incomingHasData = hasSpecialBoardData(normalizedData);
    if (currentHasData && !incomingHasData && !options.allowEmptyOverwrite) {
      await client.query("ROLLBACK");
      return { conflict: true, current, blockedEmptyOverwrite: true };
    }

    const hasExpectedRevision =
      options.expectedRevision !== undefined &&
      options.expectedRevision !== null &&
      options.expectedRevision !== "";
    if (hasExpectedRevision) {
      const expectedRevision = Number(options.expectedRevision);
      if (
        Number.isFinite(expectedRevision) &&
        expectedRevision >= 0 &&
        Math.trunc(expectedRevision) !== Math.trunc(current.revision)
      ) {
        await client.query("ROLLBACK");
        return { conflict: true, current };
      }
    }

    const payload = {
      revision: Math.trunc(Number(current.revision || 0)) + 1,
      updatedAt: new Date().toISOString(),
      updatedBy: String(user?.username || "system"),
      data: normalizedData,
    };
    await client.query(
      `
        UPDATE special_board_state
           SET revision = $1,
               updated_at = $2,
               updated_by = $3,
               data = $4::jsonb
         WHERE id = 1
      `,
      [payload.revision, payload.updatedAt, payload.updatedBy, JSON.stringify(payload.data)]
    );
    await client.query("COMMIT");
    specialBoardStoreCache = null; // invalidate cache
    broadcastSpecialBoardUpdate(payload);
    return { conflict: false, current: payload };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      // ignore rollback error
    }
    throw error;
  } finally {
    client.release();
  }
}

function sendJson(res, statusCode, payload, headers = {}, reqOverride = null) {
  const body = JSON.stringify(payload);
  const req = reqOverride || res.req || null;
  const acceptEncoding = String(req?.headers?.["accept-encoding"] || "");
  const canGzip =
    body.length >= 2048 &&
    /\bgzip\b/i.test(acceptEncoding) &&
    !Object.keys(headers).some((key) => key.toLowerCase() === "content-encoding");

  if (canGzip) {
    const gzipped = zlib.gzipSync(body, { level: 5 });
    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Encoding": "gzip",
      Vary: "Accept-Encoding",
      ...headers,
    });
    res.end(gzipped);
    return;
  }

  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(text);
}

function readBody(req, maxBytes = MAX_BODY_SIZE) {
  return new Promise((resolve, reject) => {
    let done = false;
    let total = 0;
    const chunks = [];

    const fail = (error) => {
      if (done) return;
      done = true;
      reject(error);
    };

    const finish = () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    };

    req.on("data", (chunk) => {
      if (done) return;
      total += chunk.length;
      if (total > maxBytes) {
        const error = new Error("Request body too large");
        error.code = "BODY_TOO_LARGE";
        fail(error);
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", finish);
    req.on("error", fail);
  });
}

function isPdfBuffer(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
}

const DCC_FILE_TYPES = {
  pdf: {
    label: "PDF",
    extensions: [".pdf"],
    mime: "application/pdf",
    validate(buffer) {
      return isPdfBuffer(buffer);
    },
  },
  form: {
    label: "Excel/Form",
    extensions: [".xlsx", ".xls", ".csv"],
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    validate(buffer, ext) {
      if (ext === ".csv") return Buffer.isBuffer(buffer) && buffer.length > 0;
      return Buffer.isBuffer(buffer) && buffer.length >= 4;
    },
  },
  word: {
    label: "Word",
    extensions: [".docx", ".doc"],
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    validate(buffer) {
      return Buffer.isBuffer(buffer) && buffer.length >= 4;
    },
  },
  image: {
    label: "Image",
    extensions: [".png", ".jpg", ".jpeg", ".svg"],
    mime: "image/png",
    validate(buffer) {
      return Buffer.isBuffer(buffer) && buffer.length > 0;
    },
  },
  flowchart: {
    label: "Flowchart",
    extensions: [".pdf", ".png", ".jpg", ".jpeg", ".svg", ".drawio", ".vsdx"],
    mime: "application/octet-stream",
    validate(buffer) {
      return Buffer.isBuffer(buffer) && buffer.length > 0;
    },
  },
};

function safeAttachmentFileName(value) {
  return (
    safeDecodeURIComponent(String(value || "file"))
      .replace(/[/\\\0]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200) || "file"
  );
}

function getFileExtension(fileName) {
  const ext = path.extname(String(fileName || "")).toLowerCase();
  return ext || "";
}

function inferAttachmentContentType(ext, fallback = "application/octet-stream") {
  const map = {
    ".pdf": "application/pdf",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xls": "application/vnd.ms-excel",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".csv": "text/csv; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml; charset=utf-8",
    ".drawio": "application/xml; charset=utf-8",
    ".vsdx": "application/vnd.visio",
  };
  return map[ext] || fallback;
}

function readAttachmentMeta() {
  try {
    if (!fs.existsSync(ATTACHMENTS_META_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(ATTACHMENTS_META_FILE, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeAttachmentMeta(meta) {
  writeJsonAtomic(ATTACHMENTS_META_FILE, meta || {});
}

function registerAttachmentMeta(record) {
  const meta = readAttachmentMeta();
  meta[record.fileId] = {
    bound: false,
    bindings: [],
    ...record,
  };
  writeAttachmentMeta(meta);
}

function markAttachmentsBound(fileIds = [], binding = {}, user = null) {
  const ids = Array.isArray(fileIds) ? fileIds.map((id) => String(id || "").trim()).filter(Boolean) : [];
  if (!ids.length) return [];

  const meta = readAttachmentMeta();
  const now = new Date().toISOString();
  const updated = [];
  for (const fileId of ids) {
    const record = meta[fileId];
    if (!record) continue;
    const nextBinding = {
      source: String(binding.source || "").slice(0, 60),
      dept: String(binding.dept || "").slice(0, 120),
      moduleId: String(binding.moduleId || "").slice(0, 120),
      processId: String(binding.processId || "").slice(0, 120),
      dccId: String(binding.dccId || "").slice(0, 120),
      role: String(binding.role || "").slice(0, 60),
      boundAt: now,
      boundBy: user?.username || "",
    };
    const bindings = Array.isArray(record.bindings) ? record.bindings : [];
    record.bound = true;
    record.boundAt = now;
    record.boundBy = user?.username || "";
    record.bindings = [
      ...bindings.filter(
        (item) =>
          !(
            item &&
            item.source === nextBinding.source &&
            item.dept === nextBinding.dept &&
            item.moduleId === nextBinding.moduleId &&
            item.processId === nextBinding.processId &&
            item.dccId === nextBinding.dccId &&
            item.role === nextBinding.role
          )
      ),
      nextBinding,
    ].slice(-20);
    updated.push(record);
  }
  if (updated.length) writeAttachmentMeta(meta);
  return updated;
}

function getAttachmentRecord(fileId) {
  const meta = readAttachmentMeta();
  const record = meta[fileId];
  if (record && record.storageName) {
    const filePath = path.resolve(path.join(ATTACHMENTS_DIR, record.storageName));
    if (filePath.startsWith(path.resolve(ATTACHMENTS_DIR)) && fs.existsSync(filePath)) {
      return {
        ...record,
        filePath,
        contentType: record.contentType || inferAttachmentContentType(record.ext),
      };
    }
  }

  const legacyPath = path.resolve(path.join(ATTACHMENTS_DIR, `${fileId}.pdf`));
  if (legacyPath.startsWith(path.resolve(ATTACHMENTS_DIR)) && fs.existsSync(legacyPath)) {
    return {
      fileId,
      filePath: legacyPath,
      name: "document.pdf",
      ext: ".pdf",
      contentType: "application/pdf",
      legacy: true,
    };
  }
  return null;
}

function saveDccAttachment(buffer, fileName, rawKind, user) {
  const kind = Object.prototype.hasOwnProperty.call(DCC_FILE_TYPES, rawKind) ? rawKind : "pdf";
  const config = DCC_FILE_TYPES[kind];
  const name = safeAttachmentFileName(fileName || `dcc-${kind}`);
  const ext = getFileExtension(name);
  if (!config.extensions.includes(ext)) {
    const error = new Error(`${config.label} 文件格式不支持`);
    error.code = "UNSUPPORTED_TYPE";
    throw error;
  }
  if (!config.validate(buffer, ext)) {
    const error = new Error(`${config.label} 文件内容校验失败`);
    error.code = "INVALID_FILE";
    throw error;
  }

  const fileId = crypto.randomBytes(16).toString("hex");
  const storageName = `${fileId}${ext}`;
  const filePath = path.join(ATTACHMENTS_DIR, storageName);
  fs.writeFileSync(filePath, buffer);

  const record = {
    fileId,
    name,
    ext,
    kind,
    storageName,
    size: buffer.length,
    contentType: inferAttachmentContentType(ext, config.mime),
    uploadedAt: new Date().toISOString(),
    uploadedBy: user?.username || "",
    bound: false,
    bindings: [],
  };
  registerAttachmentMeta(record);
  return record;
}

function readDccReadRecords() {
  try {
    if (!fs.existsSync(DCC_READS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(DCC_READS_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function writeDccReadRecords(records) {
  const safeRecords = Array.isArray(records) ? records.slice(-20000) : [];
  writeJsonAtomic(DCC_READS_FILE, safeRecords);
}

function readDingTalkConfig() {
  try {
    if (!fs.existsSync(DINGTALK_CONFIG_FILE)) return { enabled: false, webhookUrl: "", secret: "", departmentTargets: {} };
    const parsed = JSON.parse(fs.readFileSync(DINGTALK_CONFIG_FILE, "utf8"));
    const webhookUrl =
      parsed.webhookUrl ||
      parsed.webhook ||
      parsed.url ||
      parsed.robotWebhook ||
      parsed.dingtalkWebhook ||
      parsed.dingTalkWebhook ||
      parsed.webhook_url ||
      "";
    const secret =
      parsed.secret ||
      parsed.signSecret ||
      parsed.robotSecret ||
      parsed.dingtalkSecret ||
      parsed.dingTalkSecret ||
      parsed.secretKey ||
      "";
    return {
      enabled: !!parsed.enabled,
      webhookUrl: String(webhookUrl || ""),
      secret: String(secret || ""),
      departmentTargets: parsed.departmentTargets && typeof parsed.departmentTargets === "object" ? parsed.departmentTargets : {},
      updatedAt: String(parsed.updatedAt || ""),
      updatedBy: String(parsed.updatedBy || ""),
    };
  } catch (_) {
    return { enabled: false, webhookUrl: "", secret: "", departmentTargets: {} };
  }
}

function sanitizeDingTalkConfigForClient(config) {
  const url = String(config.webhookUrl || "");
  return {
    enabled: !!config.enabled,
    webhookConfigured: !!url,
    webhookPreview: url ? `${url.slice(0, 36)}...${url.slice(-8)}` : "",
    secretConfigured: !!config.secret,
    departmentTargets: config.departmentTargets || {},
    updatedAt: config.updatedAt || "",
    updatedBy: config.updatedBy || "",
  };
}

function writeDingTalkConfig(next, user) {
  const current = readDingTalkConfig();
  const payload = {
    enabled: !!next.enabled,
    webhookUrl: String(next.webhookUrl || current.webhookUrl || "").trim(),
    secret: String(next.secret || current.secret || "").trim(),
    departmentTargets: next.departmentTargets && typeof next.departmentTargets === "object" ? next.departmentTargets : current.departmentTargets || {},
    updatedAt: new Date().toISOString(),
    updatedBy: user?.username || "",
  };
  writeJsonAtomic(DINGTALK_CONFIG_FILE, payload);
  return payload;
}

function readDingTalkLogs() {
  try {
    if (!fs.existsSync(DINGTALK_LOG_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(DINGTALK_LOG_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function appendDingTalkLog(record) {
  const logs = readDingTalkLogs();
  logs.push(record);
  writeJsonAtomic(DINGTALK_LOG_FILE, logs.slice(-1000));
}

async function sendDingTalkMarkdown(config, { title, text, atMobiles = [], atUserIds = [], isAtAll = false }) {
  if (!config.enabled || !config.webhookUrl) {
    const error = new Error("钉钉提醒未启用或未配置 Webhook");
    error.statusCode = 400;
    throw error;
  }
  let targetUrl = config.webhookUrl;
  if (config.secret) {
    const timestamp = Date.now();
    const sign = crypto
      .createHmac("sha256", config.secret)
      .update(`${timestamp}\n${config.secret}`)
      .digest("base64");
    const url = new URL(targetUrl);
    url.searchParams.set("timestamp", String(timestamp));
    url.searchParams.set("sign", sign);
    targetUrl = url.toString();
  }
  const payload = {
    msgtype: "markdown",
    markdown: {
      title: String(title || "文件梳理计划提醒").slice(0, 80),
      text: String(text || "").slice(0, 6000),
    },
    at: {
      atMobiles: Array.isArray(atMobiles) ? atMobiles.map((v) => String(v || "").trim()).filter(Boolean) : [],
      atUserIds: Array.isArray(atUserIds) ? atUserIds.map((v) => String(v || "").trim()).filter(Boolean) : [],
      isAtAll: !!isAtAll,
    },
  };
  const response = await fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(body); } catch (_) {}
  if (!response.ok || (parsed && parsed.errcode !== 0)) {
    const error = new Error(parsed?.errmsg || body || "钉钉提醒发送失败");
    error.statusCode = 502;
    throw error;
  }
  return parsed || { ok: true };
}

function canViewSpecialDept(user, deptName) {
  if (!user) return false;
  if (isAdmin(user) || user.specialBoardViewAll) return true;
  return !!deptName && !!user.department && String(user.department) === String(deptName);
}

function normalizeAttachmentBindingContext(input = {}, file = null) {
  const source = input && typeof input === "object" ? input : {};
  return {
    dept: String(source.dept || "").trim().slice(0, 120),
    moduleId: String(source.moduleId || "").trim().slice(0, 120),
    processId: String(source.processId || "").trim().slice(0, 120),
    dccId: String(source.dccId || "").trim().slice(0, 120),
    role: String(source.role || file?.role || file?.kind || "").trim().slice(0, 60),
    fileName: String(file?.name || source.fileName || "").trim().slice(0, 240),
  };
}

function collectAttachmentAuthorizationContexts(fileId, attachment, store) {
  const metaContexts = [];
  const storeContexts = [];
  const addContext = (target, seen, input, file = null) => {
    const context = normalizeAttachmentBindingContext(input, file);
    if (!context.dept) return;
    const key = [context.dept, context.moduleId, context.processId, context.dccId, context.role].join("\u0000");
    if (seen.has(key)) return;
    seen.add(key);
    target.push(context);
  };

  const metaSeen = new Set();
  for (const binding of Array.isArray(attachment?.bindings) ? attachment.bindings : []) {
    addContext(metaContexts, metaSeen, binding, attachment);
  }

  if (store) {
    const storeSeen = new Set();
    const index = buildDccFileIndexFromStore(store, { role: "admin", specialBoardViewAll: true }, "");
    for (const pkg of index.packages || []) {
      const files = [
        ...(Array.isArray(pkg.mainFiles) ? pkg.mainFiles : []),
        ...(Array.isArray(pkg.attachments) ? pkg.attachments : []),
        ...(Array.isArray(pkg.versionHistory) ? pkg.versionHistory : []),
      ];
      for (const file of files) {
        if (String(file?.fileId || file?.id || "") !== String(fileId || "")) continue;
        addContext(storeContexts, storeSeen, {
          dept: pkg.dept,
          moduleId: pkg.moduleId,
          processId: pkg.processId,
          dccId: pkg.dccId,
          role: file?.role || file?.kind,
        }, file);
      }
    }
  }

  // The live board is authoritative. Metadata bindings are only a legacy
  // fallback for records that have not yet been represented in the board.
  return storeContexts.length ? storeContexts : metaContexts;
}

function findMatchingAttachmentContext(contexts, requested = {}) {
  const expected = normalizeAttachmentBindingContext(requested);
  return (Array.isArray(contexts) ? contexts : []).find((context) => {
    if (!expected.dept || context.dept !== expected.dept) return false;
    for (const key of ["moduleId", "processId", "dccId"]) {
      if (expected[key] && context[key] !== expected[key]) return false;
    }
    return true;
  }) || null;
}

function sanitizeDccReadQuery(query) {
  const result = {};
  for (const key of ["dept", "moduleId", "processId", "dccId", "fileId"]) {
    const value = String(query.get(key) || "").trim();
    if (value) result[key] = value.slice(0, 200);
  }
  return result;
}

function filterDccReadRecords(records, filter) {
  return records.filter((item) => {
    for (const [key, value] of Object.entries(filter || {})) {
      if (String(item[key] || "") !== String(value)) return false;
    }
    return true;
  });
}

function normalizeDccIndexFile(file, fallbackRole = "pdf") {
  if (!file || typeof file !== "object") return null;
  const fileId = String(file.fileId || "").trim();
  const data = String(file.data || "").trim();
  const rawName = String(file.name || "").trim();
  if (!fileId && !data && !rawName) return null;
  const name = rawName || "未命名文件";
  return {
    id: String(file.id || fileId || crypto.createHash("sha1").update(`${name}:${data.slice(0, 80)}`).digest("hex")).slice(0, 120),
    fileId,
    name,
    docNo: String(file.docNo || file.fileNo || "").trim(),
    fileNo: String(file.fileNo || file.docNo || "").trim(),
    kind: String(file.kind || file.role || fallbackRole || "pdf").trim(),
    role: String(file.role || file.kind || fallbackRole || "pdf").trim(),
    size: Number(file.size || 0),
    date: String(file.date || file.uploadedAt || "").trim(),
    data,
    uploadedBy: String(file.uploadedBy || "").trim(),
  };
}

function deriveDccDocNo(value) {
  const text = String(value || "").trim().replace(/\.[^.]+$/, "");
  const match = text.match(/^([A-Za-z0-9]+(?:[-_][A-Za-z0-9]+){2,})/);
  return match ? match[1].replace(/_/g, "-").slice(0, 120) : "";
}

function normalizeDccLifecycleStatus(value) {
  const text = String(value || "").trim();
  if (/作废|obsolete|invalid|cancel/i.test(text)) return "作废";
  if (/呆滞|idle|stale/i.test(text)) return "呆滞";
  return "在用";
}

function normalizeDccPathPiece(value) {
  return String(value || "")
    .replace(/[\\]+/g, "/")
    .split("/")
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildDccMountPath(moduleName, processName, mountPoint) {
  const pieces = [
    ...normalizeDccPathPiece(moduleName),
    ...normalizeDccPathPiece(processName === "-" ? "" : processName),
    ...normalizeDccPathPiece(mountPoint),
  ];
  const result = [];
  for (const piece of pieces) {
    if (!piece || result[result.length - 1] === piece || result.includes(piece)) continue;
    result.push(piece);
  }
  return result.join(" / ");
}

function normalizeDccDocKey(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/_/g, "-")
    .replace(/\s+/g, "")
    .replace(/-?0[0-9]版$/i, "")
    .replace(/-?V\d+(?:\.\d+)*$/i, "");
}

function normalizeDccNameKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_ ]?0[0-9]版$/i, "")
    .replace(/[-_ ]?v?\d+(?:\.\d+)*$/i, "")
    .replace(/\s+/g, "");
}

function normalizeDccFileTitleKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_ ]?0[0-9]版$/i, "")
    .replace(/[-_ ]?v\d+(?:\.\d+)*$/i, "")
    .replace(/[＿_]/g, "-")
    .replace(/[－–—]/g, "-")
    .replace(/\s+/g, "");
}

function getDccFileIdentity(file) {
  if (!file) return "";
  if (file.fileId) return `file:${file.fileId}`;
  if (file.data) return `data:${crypto.createHash("sha1").update(String(file.data).slice(0, 300)).digest("hex")}`;
  return `name:${normalizeDccNameKey(file.name)}:${String(file.date || "")}:${String(file.role || file.kind || "")}`;
}

function uniqueDccFiles(files) {
  const seen = new Set();
  const result = [];
  for (const file of Array.isArray(files) ? files : []) {
    const key = getDccFileIdentity(file);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(file);
  }
  return result;
}

function getDccMainFileIdentity(file) {
  if (!file) return "";
  const docKey = normalizeDccDocKey(file.docNo || file.fileNo || "");
  if (docKey) return `doc:${docKey}`;
  if (file.fileId) return `file:${file.fileId}`;
  const nameKey = normalizeDccFileTitleKey(file.name);
  if (nameKey) return `name:${nameKey}`;
  return getDccFileIdentity(file);
}

function uniqueDccMainFiles(files) {
  const seen = new Set();
  const result = [];
  for (const file of Array.isArray(files) ? files : []) {
    const key = getDccMainFileIdentity(file);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(file);
  }
  return result;
}

function normalizeDccIndexPackage(raw, nodePdf = null) {
  const source = raw && typeof raw === "object" ? raw : {};
  const mainFiles = uniqueDccMainFiles((Array.isArray(source.mainFiles) ? source.mainFiles : [])
    .map((file) => normalizeDccIndexFile(file, "pdf"))
    .filter(Boolean));
  const attachments = (Array.isArray(source.attachments) ? source.attachments : [])
    .map((file) => normalizeDccIndexFile(file, file?.role || file?.kind || "form"))
    .filter(Boolean);
  const versionHistory = (Array.isArray(source.versionHistory) ? source.versionHistory : [])
    .map((file) => normalizeDccIndexFile(file, "pdf"))
    .filter(Boolean);

  if (!mainFiles.length && (source.fileId || source.data || source.name)) {
    const fallbackFile = normalizeDccIndexFile(source, source.role || source.kind || "pdf");
    if (fallbackFile) mainFiles.push(fallbackFile);
  }

  return {
    id: String(source.id || nodePdf?.fileId || `dcc-${crypto.randomBytes(6).toString("hex")}`).slice(0, 120),
    title: String(source.title || source.name || mainFiles[0]?.name || "DCC 文件库").slice(0, 240),
    docNo: String(source.docNo || "").slice(0, 120),
    version: String(source.version || "V1.0").slice(0, 60),
    status: String(source.status || "已发布").slice(0, 40),
    currentStatus: String(source.currentStatus || source.lifecycleStatus || "").slice(0, 40),
    lifecycleStatus: String(source.lifecycleStatus || source.currentStatus || "").slice(0, 40),
    owner: String(source.owner || source.maintainer || "").slice(0, 120),
    uploadDate: String(source.uploadDate || source.uploadedAt || "").slice(0, 80),
    createdAt: String(source.createdAt || source.date || nodePdf?.date || "").slice(0, 80),
    effectiveDate: String(source.effectiveDate || source.createdAt || source.date || nodePdf?.date || "").slice(0, 80),
    legacy: !!source.legacy,
    migratedFromLegacyPdf: !!source.migratedFromLegacyPdf,
    mainFiles,
    attachments,
    versionHistory,
  };
}

function collectDccIndexPackages(node) {
  if (!node || typeof node !== "object") return [];
  const packages = (Array.isArray(node.dccFiles) ? node.dccFiles : [])
    .map((pkg) => normalizeDccIndexPackage(pkg, node.pdf))
    .filter((pkg) => pkg.mainFiles.length || pkg.attachments.length);

  const knownFileIds = new Set();
  const knownData = new Set();
  const knownNames = new Set();
  for (const pkg of packages) {
    for (const file of pkg.mainFiles) {
      if (file.fileId) knownFileIds.add(file.fileId);
      if (file.data) knownData.add(file.data);
      if (file.name) knownNames.add(String(file.name).trim().toLowerCase());
    }
  }

  const pdf = node.pdf && typeof node.pdf === "object" ? node.pdf : null;
  const hasLegacyPdf = pdf && (pdf.fileId || pdf.data);
  const legacyAlreadyShown =
    hasLegacyPdf &&
    ((pdf.fileId && knownFileIds.has(String(pdf.fileId))) ||
      (pdf.data && knownData.has(String(pdf.data))) ||
      (pdf.name && knownNames.has(String(pdf.name).trim().toLowerCase())));

  if (hasLegacyPdf && !legacyAlreadyShown) {
    packages.unshift({
      id: "legacy-pdf",
      title: String(pdf.name || "历史 PDF 文件").slice(0, 240),
      docNo: "",
      version: "V1.0",
      status: "已发布",
      createdAt: String(pdf.date || "").slice(0, 80),
      effectiveDate: String(pdf.date || "").slice(0, 80),
      legacy: true,
      migratedFromLegacyPdf: false,
      mainFiles: [normalizeDccIndexFile({ ...pdf, role: "pdf", kind: "pdf" }, "pdf")].filter(Boolean),
      attachments: [],
      versionHistory: [],
    });
  }

  return packages;
}

function buildDccFileIndexFromStore(store, user, requestedDept = "") {
  const data = normalizeSpecialBoardData(store?.data || {});
  const deptFilter = String(requestedDept || "").trim();
  const visibleDept =
    deptFilter ||
    (isAdmin(user) || user?.specialBoardViewAll ? "" : String(user?.department || "").trim());

  if (deptFilter && !canViewSpecialDept(user, deptFilter)) {
    const error = new Error("Access denied to this department");
    error.statusCode = 403;
    throw error;
  }

  const canSeeAll = isAdmin(user) || user?.specialBoardViewAll;
  const canSeeDept = (deptName) => {
    if (!deptName) return canSeeAll;
    if (visibleDept) return String(deptName) === String(visibleDept);
    return canSeeAll || String(deptName) === String(user?.department || "");
  };

  const packageKeyMap = new Map();
  const packages = [];

  const typeMap = {
    pdf: "PDF",
    form: "Excel",
    word: "Word",
    image: "Image",
    flowchart: "Flowchart",
  };

  const serializeFile = (file, fallbackRole = "pdf") => {
    if (!file) return null;
    const role = String(file.role || file.kind || fallbackRole || "pdf");
    return {
      id: String(file.id || file.fileId || ""),
      name: String(file.name || "未命名文件"),
      docNo: String(file.docNo || file.fileNo || ""),
      fileNo: String(file.fileNo || file.docNo || ""),
      fileId: file.fileId || null,
      data: file.data || null,
      date: String(file.date || ""),
      type: typeMap[role] || "DCC",
      role,
      kind: file.kind || role,
      size: Number(file.size || 0),
      uploadedBy: String(file.uploadedBy || ""),
    };
  };

  const addPackage = ({ dept, module, process, level, moduleId, processId, pkg, source }) => {
    if (!pkg || !canSeeDept(dept)) return;
    const mainFiles = uniqueDccMainFiles((pkg.mainFiles || []).map((file) => serializeFile(file, "pdf")).filter(Boolean));
    const attachments = (pkg.attachments || []).map((file) => serializeFile(file, file?.role || file?.kind || "form")).filter(Boolean);
    const versionHistory = (pkg.versionHistory || []).map((file) => serializeFile(file, "pdf")).filter(Boolean);
    const primary = mainFiles[0] || attachments[0] || null;
    if (!primary) return;

    const fileName = String(primary.name || pkg.title || "未命名文件");
    const docNo = String(pkg.docNo || primary.docNo || primary.fileNo || deriveDccDocNo(fileName));
    const mountPath = buildDccMountPath(module, process, process && process !== "-" ? `${module} / ${process}` : module);
    const dccId = String(pkg.id || "");
    const stableDccId = dccId && dccId !== "legacy-pdf" ? dccId : "";
    const docKey = normalizeDccDocKey(docNo);
    const primaryFileId = String(primary.fileId || primary.id || "");
    const titleKey = normalizeDccFileTitleKey(fileName || pkg.title);
    const fallbackMount = buildDccMountPath(module, process, "");
    const canonicalIdentity = docKey
      ? `doc:${docKey}`
      : primaryFileId
        ? `file:${primaryFileId}`
        : titleKey
          ? `${fallbackMount}|name:${titleKey}`
          : `pkg:${stableDccId}`;
    const canonicalKey = [String(dept || ""), canonicalIdentity].join("|");
    const effectiveDate = String(pkg.effectiveDate || primary.date || pkg.createdAt || "");
    const uploadDate = String(pkg.uploadDate || primary.date || pkg.createdAt || "");
    const row = {
      _canonicalKey: canonicalKey,
      id: stableDccId || primary.id || canonicalKey,
      dept: String(dept || ""),
      module: String(module || ""),
      process: String(process || "-"),
      level: String(level || ""),
      name: fileName,
      fileName,
      docNo,
      owner: String(pkg.owner || primary.uploadedBy || ""),
      effectiveDate,
      version: String(pkg.version || "V1.0"),
      currentStatus: normalizeDccLifecycleStatus(pkg.lifecycleStatus || pkg.currentStatus || pkg.status),
      dccStatus: String(pkg.status || ""),
      status: normalizeDccLifecycleStatus(pkg.lifecycleStatus || pkg.currentStatus || pkg.status),
      moduleId: String(moduleId || ""),
      processId: String(processId || ""),
      dccId,
      dccTitle: String(pkg.title || fileName),
      uploadDate,
      uploadedAt: uploadDate,
      mountPoint: mountPath,
      mountPath,
      source: String(source || "dcc"),
      legacy: !!pkg.legacy,
      mainFile: primary,
      mainFiles,
      attachments,
      versionHistory,
      attachmentCount: attachments.length,
    };

    const existing = packageKeyMap.get(canonicalKey);
    if (existing) {
      const preferIncoming = existing.legacy && !row.legacy;
      const mergedMainFiles = uniqueDccMainFiles(preferIncoming ? [...row.mainFiles, ...existing.mainFiles] : [...existing.mainFiles, ...row.mainFiles]);
      const mergedAttachments = uniqueDccFiles([...existing.attachments, ...row.attachments]);
      const mergedHistory = uniqueDccFiles([
        ...existing.versionHistory,
        ...row.versionHistory,
        ...(preferIncoming && existing.mainFile ? [existing.mainFile] : []),
        ...(!preferIncoming && row.mainFile ? [row.mainFile] : []),
      ]);
      if (preferIncoming) {
        Object.assign(existing, row);
      }
      existing.mainFiles = mergedMainFiles;
      existing.mainFile = mergedMainFiles[0] || existing.mainFile || row.mainFile;
      existing.attachments = mergedAttachments;
      existing.versionHistory = mergedHistory;
      existing.attachmentCount = mergedAttachments.length;
      existing.legacy = existing.legacy && row.legacy;
      return;
    }
    packageKeyMap.set(canonicalKey, row);
    packages.push(row);
  };

  const makeLegacyItem = (row) => {
    const file = row.mainFile || {};
    const role = String(file.role || file.kind || "pdf");
    const typeMap = {
      pdf: "PDF",
      form: "Excel",
      word: "Word",
      image: "Image",
      flowchart: "Flowchart",
    };
    return {
      dept: row.dept,
      module: row.module,
      process: row.process,
      level: row.level,
      name: row.fileName,
      docNo: row.docNo,
      fileId: file.fileId || null,
      data: file.data || null,
      date: row.uploadDate || row.effectiveDate || file.date || "",
      type: typeMap[role] || "DCC",
      role,
      kind: file.kind || role,
      moduleId: row.moduleId,
      processId: row.processId,
      dccId: row.dccId,
      dccTitle: row.dccTitle,
      dccVersion: row.version,
      dccStatus: row.dccStatus,
      source: row.source,
      size: Number(file.size || 0),
      uploadedBy: String(file.uploadedBy || ""),
    };
  };

  for (const module of data.arch || []) {
    const dept = String(module?.dept || "");
    if (!canSeeDept(dept)) continue;
    const moduleId = String(module?.id || "");
    const moduleName = String(module?.l1 || "");
    for (const pkg of collectDccIndexPackages(module)) {
      addPackage({ dept, module: moduleName, process: "-", level: module.level || "L1", moduleId, processId: "", pkg, source: pkg.legacy ? "legacy-module" : "dcc" });
    }

    for (const process of Array.isArray(module.subs) ? module.subs : []) {
      const processId = String(process?.id || "");
      const processName = String(process?.l2 || "");
      for (const pkg of collectDccIndexPackages(process)) {
        addPackage({ dept, module: moduleName, process: processName, level: process.level || "L3", moduleId, processId, pkg, source: pkg.legacy ? "legacy-process" : "dcc" });
      }
    }
  }

  packages.sort((a, b) =>
    String(a.dept).localeCompare(String(b.dept), "zh-Hans-CN") ||
    String(a.module).localeCompare(String(b.module), "zh-Hans-CN") ||
    String(a.process).localeCompare(String(b.process), "zh-Hans-CN") ||
    String(a.fileName).localeCompare(String(b.fileName), "zh-Hans-CN")
  );

  const publicPackages = packages.map(({ _canonicalKey, ...row }) => row);

  return {
    dept: visibleDept || "",
    total: publicPackages.length,
    packages: publicPackages,
    items: publicPackages.map(makeLegacyItem),
  };
}

function csvCell(value) {
  const text = String(value == null ? "" : value);
  return `"${text.replace(/"/g, '""')}"`;
}

async function readJsonBody(req, res) {
  try {
    const rawBuffer = await readBody(req);
    const encoding = String(req.headers["content-encoding"] || "").toLowerCase();
    let jsonText = "";
    const hasGzipMagic = rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b;

    if (!encoding || encoding === "identity") {
      if (hasGzipMagic) {
        try {
          jsonText = zlib.gunzipSync(rawBuffer).toString("utf8");
        } catch (_) {
          jsonText = rawBuffer.toString("utf8");
        }
      } else {
        jsonText = rawBuffer.toString("utf8");
      }
    } else if (encoding.includes("gzip")) {
      try {
        jsonText = zlib.gunzipSync(rawBuffer).toString("utf8");
      } catch (_) {
        jsonText = rawBuffer.toString("utf8");
      }
    } else {
      sendJson(res, 415, { error: `Unsupported Content-Encoding: ${encoding}` });
      return { ok: false, body: null };
    }

    try {
      return { ok: true, body: JSON.parse(jsonText) };
    } catch (_) {
      if (!rawBuffer) {
        console.error("[SpecialBoard] empty request body", req.url);
      } else {
        const preview = String(jsonText || "").slice(0, 280).replace(/\r?\n/g, "\\n");
        console.error(`[SpecialBoard] invalid json payload`, {
          url: req.url,
          encoding,
          length: rawBuffer.length,
          preview,
        });
      }
      const trimmed = String(jsonText).trim();
      if (trimmed.charCodeAt(0) === 0xfeff) {
        jsonText = trimmed.slice(1);
      }
      return { ok: true, body: JSON.parse(trimmed) };
    }
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") {
      sendJson(res, 413, { error: `Request body too large (max ${MAX_BODY_SIZE} bytes)` });
    } else {
      sendJson(res, 400, { error: "Invalid JSON payload" });
    }
    return { ok: false, body: null };
  }
}

function escapeHtmlText(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeXmlText(value) {
  return String(value == null ? "" : value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function getXmlAttribute(fragment, name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(fragment || "").match(new RegExp(`\\b${escaped}=["']([^"']*)["']`, "i"));
  return match ? decodeXmlText(match[1]) : "";
}

function htmlToPlainText(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function findZipEndOfCentralDirectory(buffer) {
  const min = Math.max(0, buffer.length - 0xffff - 22);
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function readZipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error("Invalid DOCX file");
  }
  const eocd = findZipEndOfCentralDirectory(buffer);
  if (eocd < 0) throw new Error("Invalid DOCX zip directory");

  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const centralDirOffset = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const fileName = buffer.subarray(cursor + 46, cursor + 46 + fileNameLength).toString("utf8");

    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid DOCX local header: ${fileName}`);
    }
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = zlib.inflateRawSync(compressed);
    else {
      cursor += 46 + fileNameLength + extraLength + commentLength;
      continue;
    }
    entries.set(fileName.replace(/\\/g, "/"), data);
    cursor += 46 + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

function resolveDocxTarget(baseDir, target) {
  const raw = String(target || "").replace(/\\/g, "/");
  if (!raw || /^[a-z]+:/i.test(raw)) return "";
  if (raw.startsWith("/")) return raw.replace(/^\/+/, "");
  return path.posix.normalize(path.posix.join(baseDir, raw)).replace(/^(\.\.\/)+/, "");
}

function getImageMimeByPath(filePath) {
  const ext = path.extname(String(filePath || "")).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  if (ext === ".svg") return "image/svg+xml";
  return "image/png";
}

function parseDocxRelationships(xml) {
  const rels = new Map();
  String(xml || "").replace(/<Relationship\b[^>]*>/g, (tag) => {
    const id = getXmlAttribute(tag, "Id");
    const type = getXmlAttribute(tag, "Type");
    const target = getXmlAttribute(tag, "Target");
    if (id && target && /\/image$/i.test(type)) {
      rels.set(id, resolveDocxTarget("word", target));
    }
    return tag;
  });
  return rels;
}

function readXmlElement(xml, startIndex, tagName) {
  const openEnd = xml.indexOf(">", startIndex);
  if (openEnd < 0) return null;
  const closeToken = `</${tagName}>`;
  let depth = 1;
  let cursor = openEnd + 1;
  while (depth > 0) {
    const nextOpen = findXmlTagStart(xml, tagName, cursor);
    const nextClose = xml.indexOf(closeToken, cursor);
    if (nextClose < 0) return null;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth += 1;
      cursor = nextOpen + tagName.length + 1;
    } else {
      depth -= 1;
      cursor = nextClose + closeToken.length;
    }
  }
  return { xml: xml.slice(startIndex, cursor), nextIndex: cursor };
}

function findXmlTagStart(xml, tagName, fromIndex = 0) {
  const escaped = String(tagName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`<${escaped}(?=[\\s>/])`, "g");
  re.lastIndex = Math.max(0, Number(fromIndex) || 0);
  const match = re.exec(String(xml || ""));
  return match ? match.index : -1;
}

function hasEnabledRunProp(runXml, propName) {
  const propMatch = String(runXml || "").match(new RegExp(`<w:${propName}\\b[^>]*>`, "i"));
  if (!propMatch) return false;
  const val = getXmlAttribute(propMatch[0], "w:val") || getXmlAttribute(propMatch[0], "val");
  return !/^(0|false|off)$/i.test(val);
}

function parseDocxTextTokensHtml(xml) {
  const parts = [];
  String(xml || "").replace(/<w:t\b[^>]*>[\s\S]*?<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g, (token) => {
    if (/^<w:t\b/i.test(token)) {
      const textMatch = token.match(/^<w:t\b[^>]*>([\s\S]*?)<\/w:t>$/i);
      parts.push(escapeHtmlText(decodeXmlText(textMatch ? textMatch[1] : "")));
    } else if (/^<w:tab\b/i.test(token)) {
      parts.push("&nbsp;&nbsp;&nbsp;&nbsp;");
    } else {
      parts.push("<br>");
    }
    return token;
  });
  return parts.join("");
}

function applyDocxRunFormatting(html, runXml) {
  let formatted = String(html || "");
  if (!formatted) return "";
  if (hasEnabledRunProp(runXml, "b")) formatted = `<strong>${formatted}</strong>`;
  if (hasEnabledRunProp(runXml, "i")) formatted = `<em>${formatted}</em>`;
  if (hasEnabledRunProp(runXml, "u")) formatted = `<u>${formatted}</u>`;
  return formatted;
}

function parseDocxRunHtml(runXml) {
  let html = parseDocxTextTokensHtml(runXml);
  if (!html) return "";
  return applyDocxRunFormatting(html, runXml);
}

function docxImageInlineRun(rid, rels, entries) {
  const target = rels.get(rid);
  const data = target ? entries.get(target) : null;
  if (!target || !data) return null;
  if (data.length > DOCX_IMPORT_MAX_IMAGE_SIZE) {
    return {
      type: "unsupported",
      reason: `图片过大，已跳过：${path.basename(target)} (${Math.round(data.length / 1024 / 1024)}MB)`,
    };
  }
  return {
    type: "image",
    relationshipId: rid,
    name: path.basename(target),
    mime: getImageMimeByPath(target),
    dataUrl: `data:${getImageMimeByPath(target)};base64,${data.toString("base64")}`,
    size: data.length,
  };
}

function parseDocxShapeInlineRuns(shapeXml, rels, entries, state) {
  const events = [];
  const source = String(shapeXml || "");
  for (const match of source.matchAll(/\br:embed=["']([^"']+)["']/g)) {
    events.push({ index: match.index || 0, kind: "image", rid: match[1] });
  }
  for (const match of source.matchAll(/<v:imagedata\b[^>]*\br:id=["']([^"']+)["'][^>]*>/g)) {
    events.push({ index: match.index || 0, kind: "image", rid: match[1] });
  }
  let textboxCursor = 0;
  while (textboxCursor < source.length) {
    const start = findXmlTagStart(source, "w:txbxContent", textboxCursor);
    if (start < 0) break;
    const element = readXmlElement(source, start, "w:txbxContent");
    if (!element) break;
    events.push({ index: start, kind: "textbox", xml: element.xml });
    textboxCursor = element.nextIndex;
  }
  events.sort((left, right) => left.index - right.index);
  const runs = [];
  events.forEach((event) => {
    if (event.kind === "image") {
      if (state.imageRefs.has(event.rid)) return;
      state.imageRefs.add(event.rid);
      const image = docxImageInlineRun(event.rid, rels, entries);
      if (image) runs.push(image);
      return;
    }
    const html = parseDocxTextTokensHtml(event.xml);
    const text = htmlToPlainText(html);
    const signature = text.replace(/\s+/g, "").trim();
    if (!signature || state.shapeTexts.has(signature)) return;
    state.shapeTexts.add(signature);
    runs.push({ type: "text", html, text, source: "textbox" });
  });
  return runs;
}

function parseDocxRunInlineRuns(runXml, rels, entries, state) {
  const source = String(runXml || "");
  const runs = [];
  let textHtml = "";
  const flushText = () => {
    if (!textHtml) return;
    const html = applyDocxRunFormatting(textHtml, runXml);
    runs.push({ type: "text", html, text: htmlToPlainText(html) });
    textHtml = "";
  };
  let cursor = 0;
  while (cursor < source.length) {
    const candidates = [
      { tag: "w:drawing", index: findXmlTagStart(source, "w:drawing", cursor), shape: true },
      { tag: "w:pict", index: findXmlTagStart(source, "w:pict", cursor), shape: true },
      { tag: "w:t", index: findXmlTagStart(source, "w:t", cursor) },
      { tag: "w:tab", index: findXmlTagStart(source, "w:tab", cursor), selfClosing: true },
      { tag: "w:br", index: findXmlTagStart(source, "w:br", cursor), selfClosing: true },
      { tag: "w:cr", index: findXmlTagStart(source, "w:cr", cursor), selfClosing: true },
    ].filter((candidate) => candidate.index >= 0).sort((left, right) => left.index - right.index);
    const next = candidates[0];
    if (!next) break;
    if (next.shape) {
      const element = readXmlElement(source, next.index, next.tag);
      if (!element) break;
      flushText();
      runs.push(...parseDocxShapeInlineRuns(element.xml, rels, entries, state));
      cursor = element.nextIndex;
      continue;
    }
    if (next.selfClosing) {
      const end = source.indexOf(">", next.index);
      if (end < 0) break;
      textHtml += next.tag === "w:tab" ? "&nbsp;&nbsp;&nbsp;&nbsp;" : "<br>";
      cursor = end + 1;
      continue;
    }
    const element = readXmlElement(source, next.index, next.tag);
    if (!element) break;
    const textMatch = element.xml.match(/^<w:t\b[^>]*>([\s\S]*?)<\/w:t>$/i);
    textHtml += escapeHtmlText(decodeXmlText(textMatch ? textMatch[1] : ""));
    cursor = element.nextIndex;
  }
  flushText();
  return runs;
}

function parseDocxParagraphInlineRuns(paragraphXml, rels, entries) {
  const source = String(paragraphXml || "");
  const state = { imageRefs: new Set(), shapeTexts: new Set() };
  const runs = [];
  let cursor = 0;
  while (cursor < source.length) {
    const start = findXmlTagStart(source, "w:r", cursor);
    if (start < 0) break;
    const element = readXmlElement(source, start, "w:r");
    if (!element) break;
    runs.push(...parseDocxRunInlineRuns(element.xml, rels, entries, state));
    cursor = element.nextIndex;
  }
  return runs;
}

function parseDocxStyles(xml) {
  const styles = new Map();
  String(xml || "").replace(/<w:style\b[\s\S]*?<\/w:style>/g, (styleXml) => {
    const openTag = styleXml.match(/^<w:style\b[^>]*>/i)?.[0] || "";
    const styleId = getXmlAttribute(openTag, "w:styleId") || getXmlAttribute(openTag, "styleId");
    if (!styleId) return styleXml;
    const nameTag = styleXml.match(/<w:name\b[^>]*>/i)?.[0] || "";
    const outlineTag = styleXml.match(/<w:outlineLvl\b[^>]*>/i)?.[0] || "";
    const name = getXmlAttribute(nameTag, "w:val") || getXmlAttribute(nameTag, "val") || styleId;
    const outlineLevel = Number(getXmlAttribute(outlineTag, "w:val") || getXmlAttribute(outlineTag, "val"));
    styles.set(styleId, {
      id: styleId,
      name,
      outlineLevel: Number.isFinite(outlineLevel) ? outlineLevel + 1 : null,
    });
    return styleXml;
  });
  return styles;
}

function parseDocxNumbering(xml) {
  const abstracts = new Map();
  const numberings = new Map();
  String(xml || "").replace(/<w:abstractNum\b[\s\S]*?<\/w:abstractNum>/g, (abstractXml) => {
    const openTag = abstractXml.match(/^<w:abstractNum\b[^>]*>/i)?.[0] || "";
    const abstractId = getXmlAttribute(openTag, "w:abstractNumId") || getXmlAttribute(openTag, "abstractNumId");
    if (!abstractId) return abstractXml;
    const levels = new Map();
    String(abstractXml).replace(/<w:lvl\b[\s\S]*?<\/w:lvl>/g, (levelXml) => {
      const levelTag = levelXml.match(/^<w:lvl\b[^>]*>/i)?.[0] || "";
      const level = Number(getXmlAttribute(levelTag, "w:ilvl") || getXmlAttribute(levelTag, "ilvl") || 0);
      const formatTag = levelXml.match(/<w:numFmt\b[^>]*>/i)?.[0] || "";
      const textTag = levelXml.match(/<w:lvlText\b[^>]*>/i)?.[0] || "";
      const startTag = levelXml.match(/<w:start\b[^>]*>/i)?.[0] || "";
      levels.set(level, {
        format: getXmlAttribute(formatTag, "w:val") || getXmlAttribute(formatTag, "val") || "decimal",
        text: getXmlAttribute(textTag, "w:val") || getXmlAttribute(textTag, "val") || "%1.",
        start: Math.max(1, Number(getXmlAttribute(startTag, "w:val") || getXmlAttribute(startTag, "val") || 1)),
      });
      return levelXml;
    });
    abstracts.set(String(abstractId), levels);
    return abstractXml;
  });
  String(xml || "").replace(/<w:num\b[\s\S]*?<\/w:num>/g, (numXml) => {
    const openTag = numXml.match(/^<w:num\b[^>]*>/i)?.[0] || "";
    const numId = getXmlAttribute(openTag, "w:numId") || getXmlAttribute(openTag, "numId");
    const abstractTag = numXml.match(/<w:abstractNumId\b[^>]*>/i)?.[0] || "";
    const abstractId = getXmlAttribute(abstractTag, "w:val") || getXmlAttribute(abstractTag, "val");
    if (numId != null && abstractId != null) numberings.set(String(numId), abstracts.get(String(abstractId)) || new Map());
    return numXml;
  });
  return numberings;
}

function getDocxHeadingLevel(styleVal, styleInfo, text) {
  if (styleInfo && Number.isFinite(styleInfo.outlineLevel)) return Math.max(1, Math.min(6, styleInfo.outlineLevel));
  const combined = `${styleVal || ""} ${styleInfo?.name || ""}`;
  const styleLevel = combined.match(/(?:heading|标题|^h)\s*([1-6])/i)?.[1];
  if (styleLevel) return Number(styleLevel);
  const prefix = String(text || "").match(/^(\d+(?:\.\d+)*)[、.．\s]+/);
  if (prefix) return Math.max(1, Math.min(6, prefix[1].split(".").length));
  return null;
}

function parseDocxParagraphElement(paragraphXml, rels, entries, context = {}) {
  const styleMatch = String(paragraphXml || "").match(/<w:pStyle\b[^>]*>/i);
  const styleVal = styleMatch ? (getXmlAttribute(styleMatch[0], "w:val") || getXmlAttribute(styleMatch[0], "val")) : "";
  const styleInfo = context.styles?.get(styleVal) || null;
  const inlineRuns = parseDocxParagraphInlineRuns(paragraphXml, rels, entries);
  const html = inlineRuns
    .filter((run) => run.type === "text")
    .map((run) => run.html || escapeHtmlText(run.text || ""))
    .join("")
    .trim();
  const text = htmlToPlainText(html);
  const images = inlineRuns.filter((run) => run.type === "image" || run.type === "unsupported");
  const numPr = String(paragraphXml || "").match(/<w:numPr\b[\s\S]*?<\/w:numPr>/i)?.[0] || "";
  const numIdTag = numPr.match(/<w:numId\b[^>]*>/i)?.[0] || "";
  const levelTag = numPr.match(/<w:ilvl\b[^>]*>/i)?.[0] || "";
  const numId = getXmlAttribute(numIdTag, "w:val") || getXmlAttribute(numIdTag, "val") || "";
  const listLevel = Math.max(0, Number(getXmlAttribute(levelTag, "w:val") || getXmlAttribute(levelTag, "val") || 0));
  let list = null;
  if (numId) {
    const definition = context.numberings?.get(String(numId))?.get(listLevel) || null;
    const format = definition?.format || (/bullet/i.test(styleVal) ? "bullet" : "decimal");
    list = {
      numId: String(numId),
      level: listLevel,
      type: /bullet/i.test(format) ? "bullet" : "number",
      format,
      text: definition?.text || (format === "bullet" ? "•" : "%1."),
      start: definition?.start || 1,
    };
  } else if (/list\s*bullet|项目符号/i.test(`${styleVal} ${styleInfo?.name || ""}`)) {
    list = { numId: styleVal || "style-bullet", level: 0, type: "bullet", format: "bullet", text: "•", start: 1 };
  } else if (/list\s*number|编号/i.test(`${styleVal} ${styleInfo?.name || ""}`)) {
    list = { numId: styleVal || "style-number", level: 0, type: "number", format: "decimal", text: "%1.", start: 1 };
  }
  const headingLevel = getDocxHeadingLevel(styleVal, styleInfo, text);
  const isHeadingStyle = !!headingLevel || /heading|标题|^h[1-6]$|^[1-6]$/i.test(`${styleVal} ${styleInfo?.name || ""}`);
  const isHeadingText = text.length > 0 && text.length <= 80 && /^(\d+(\.\d+)*[、.．\s]+|[一二三四五六七八九十]+[、.．\s]+|第[一二三四五六七八九十\d]+[章节条])/.test(text);
  const type = list ? "list-item" : ((isHeadingStyle || isHeadingText) ? "heading" : "paragraph");
  return { type, html, text, inlineRuns, style: styleVal, styleName: styleInfo?.name || styleVal, headingLevel: headingLevel || (isHeadingText ? getDocxHeadingLevel("", null, text) : null), list, images };
}

function parseDocxTableElement(tableXml, rels, entries, context = {}) {
  const rawRows = [];
  const gridWidths = [];
  const gridXml = String(tableXml || "").match(/<w:tblGrid\b[\s\S]*?<\/w:tblGrid>/i)?.[0] || "";
  String(gridXml).replace(/<w:gridCol\b[^>]*>/g, (tag) => {
    const width = Number(getXmlAttribute(tag, "w:w") || getXmlAttribute(tag, "w") || 0);
    gridWidths.push(Number.isFinite(width) ? width : 0);
    return tag;
  });
  String(tableXml || "").replace(/<w:tr\b[\s\S]*?<\/w:tr>/g, (rowXml) => {
    const cells = [];
    const gridBeforeTag = String(rowXml).match(/<w:gridBefore\b[^>]*>/i)?.[0] || "";
    let gridStart = Math.max(0, Number(
      getXmlAttribute(gridBeforeTag, "w:val") || getXmlAttribute(gridBeforeTag, "val") || 0
    ));
    String(rowXml).replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, (cellXml) => {
      const paragraphs = [];
      const blocks = [];
      String(cellXml).replace(/<w:p\b[\s\S]*?<\/w:p>/g, (paragraphXml) => {
        const parsed = parseDocxParagraphElement(paragraphXml, rels, entries, context);
        if (parsed.html || parsed.text) paragraphs.push(parsed.html || escapeHtmlText(parsed.text));
        if (parsed.inlineRuns.length || parsed.html || parsed.text) {
          blocks.push({
            type: parsed.type,
            html: parsed.html || escapeHtmlText(parsed.text),
            text: parsed.text,
            inlineRuns: parsed.inlineRuns,
          });
        }
        return paragraphXml;
      });
      const spanMatch = String(cellXml).match(/<w:gridSpan\b[^>]*>/i);
      const colspan = spanMatch ? Math.max(1, Number(getXmlAttribute(spanMatch[0], "w:val") || getXmlAttribute(spanMatch[0], "val") || 1)) : 1;
      const mergeTag = String(cellXml).match(/<w:vMerge\b[^>]*\/?>/i)?.[0] || "";
      const mergeVal = getXmlAttribute(mergeTag, "w:val") || getXmlAttribute(mergeTag, "val");
      const vMerge = mergeTag ? (/restart/i.test(mergeVal) ? "restart" : "continue") : null;
      const widthTag = String(cellXml).match(/<w:tcW\b[^>]*>/i)?.[0] || "";
      const width = Number(getXmlAttribute(widthTag, "w:w") || getXmlAttribute(widthTag, "w") || 0);
      cells.push({
        html: paragraphs.join("<br>") || "<br>",
        blocks,
        colspan,
        rowspan: 1,
        gridStart,
        vMerge,
        width: Number.isFinite(width) && width > 0 ? width : null,
      });
      gridStart += colspan;
      return cellXml;
    });
    if (cells.length) rawRows.push(cells);
    return rowXml;
  });

  const activeMerges = new Map();
  const placedRows = rawRows.map((row) => {
    const output = [];
    row.forEach((cell) => {
      if (cell.vMerge === "continue") {
        const origin = activeMerges.get(cell.gridStart);
        if (origin) {
          origin.rowspan += 1;
          return;
        }
        // Preserve a malformed/unmatched continuation instead of dropping it and
        // shifting every following cell one logical column to the left.
        cell.vMerge = null;
      }
      for (let col = cell.gridStart; col < cell.gridStart + cell.colspan; col += 1) activeMerges.delete(col);
      if (cell.vMerge === "restart") {
        for (let col = cell.gridStart; col < cell.gridStart + cell.colspan; col += 1) activeMerges.set(col, cell);
      }
      output.push(cell);
    });
    return output;
  }).filter((row) => row.length);
  // Vertical merge rowspans are accumulated on the raw origin objects above.
  // Only materialize the public cells after that pass so the final rowspan and
  // the Word logical grid position are both retained.
  const rows = placedRows.map((row) => row.map((cell) => {
    const clean = {
      html: cell.html,
      blocks: cell.blocks,
      colspan: cell.colspan,
      rowspan: cell.rowspan,
      gridStart: cell.gridStart,
    };
    if (cell.width) clean.width = cell.width;
    return clean;
  }));
  const totalWidth = gridWidths.reduce((sum, width) => sum + width, 0);
  const columnWidths = totalWidth > 0 ? gridWidths.map((width) => Number(((width / totalWidth) * 100).toFixed(4))) : [];
  return { type: "table", rows, columnWidths, images: [] };
}

function getDocxTableTextRows(table) {
  return (Array.isArray(table?.rows) ? table.rows : []).map((row) =>
    (Array.isArray(row) ? row : []).map((cell) => htmlToPlainText(cell?.html || "").replace(/\s+/g, " ").trim())
  );
}

const DOCX_META_LABELS = [
  "文件编号", "文号", "版本", "版本/状态", "版本／状态", "生效日期", "发布日期",
  "主导部门", "责任部门", "部门", "文件层级", "适用模板", "模板判断", "文件名称",
  "文件主题", "文件标题", "文件来源", "编制", "审核", "批准", "责任人",
];

function normalizeDocxLabel(value) {
  return String(value || "").replace(/[\s　]+/g, "").replace(/[／]/g, "/").replace(/[:：]+$/g, "").trim();
}

function getDocxTableLabelValue(table, labels) {
  const expected = new Set((Array.isArray(labels) ? labels : [labels]).map(normalizeDocxLabel).filter(Boolean));
  if (!expected.size) return "";
  const knownLabels = new Set(DOCX_META_LABELS.map(normalizeDocxLabel));
  const rows = getDocxTableTextRows(table);
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    for (let index = 0; index < row.length; index += 1) {
      if (!expected.has(normalizeDocxLabel(row[index]))) continue;
      const sameRowValue = String(row[index + 1] || "").replace(/\s+/g, " ").trim();
      if (sameRowValue && !knownLabels.has(normalizeDocxLabel(sameRowValue))) return sameRowValue;

      // Some Word cover tables place a merged value directly below its label. Only
      // inspect the same logical column and never cross another metadata label.
      for (let offset = 1; offset <= 2 && rowIndex + offset < rows.length; offset += 1) {
        const candidate = String(rows[rowIndex + offset]?.[index] || "").replace(/\s+/g, " ").trim();
        if (!candidate) continue;
        if (knownLabels.has(normalizeDocxLabel(candidate))) break;
        return candidate;
      }
    }
  }
  return "";
}

const DOCX_REVIEW_MARKER_SOURCE = "[（(](?:新增|增加|补充|修改(?:建议|意见)?|建议|批注|审核(?:意见)?|删除)[）)]";

function extractDocxReviewNotesFromText(value) {
  const text = String(value || "").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  const markerPattern = new RegExp(DOCX_REVIEW_MARKER_SOURCE, "gi");
  const starts = [];
  let match;
  while ((match = markerPattern.exec(text))) starts.push(match.index);
  return starts.map((start, index) => {
    const end = starts[index + 1] == null ? text.length : starts[index + 1];
    return text.slice(start, end).replace(/\s+/g, " ").trim();
  }).filter(Boolean);
}

function stripDocxReviewNotes(value) {
  const text = String(value || "").replace(/\r\n?/g, "\n");
  const markerPattern = new RegExp(DOCX_REVIEW_MARKER_SOURCE, "i");
  return text
    .split("\n")
    .map((line) => line.split(markerPattern, 1)[0].trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function getDocxBlockReviewNotes(block) {
  if (!block) return [];
  const values = block.type === "table"
    ? (Array.isArray(block.rows) ? block.rows : []).flatMap((row) =>
      (Array.isArray(row) ? row : []).map((cell) => htmlToPlainText(cell?.html || "")))
    : [String(block.text || htmlToPlainText(block.html || ""))];
  return [...new Set(values.flatMap(extractDocxReviewNotesFromText).filter(Boolean))];
}

function annotateDocxReviewNotes(blocks) {
  blocks.forEach((block) => {
    const notes = getDocxBlockReviewNotes(block);
    if (notes.length) block.reviewNotes = notes;
  });
  return blocks;
}

function cleanDocxDocumentMetaValue(value) {
  const text = stripDocxReviewNotes(value);
  if (/^(?:原文未描述|未描述|无|不适用|N\/?A|[-—/])$/i.test(text)) return "";
  return text;
}

function parseDocxDocumentLevel(value) {
  const compact = String(value || "").replace(/\s+/g, "").toUpperCase();
  const latin = compact.match(/^L([1-4])$/);
  if (latin) return `L${latin[1]}`;
  const chinese = compact.match(/^([一二三四])级(?:文件)?$/);
  if (!chinese) return "";
  return `L${({ 一: 1, 二: 2, 三: 3, 四: 4 })[chinese[1]]}`;
}

function normalizeDocxSourceTitle(fileName) {
  return path.basename(String(fileName || ""), path.extname(String(fileName || "")))
    .replace(/(?:[_\-（(]\s*)?(?:流程|制度|文件)?模板转换审核版[）)]?$/i, "")
    .replace(/_(?:流程模板|制度模板|按流程文件模板|流程文件模板|PDF原版式|原文排版|排版优化|可编辑|红字批注|批注修改|执行性稽核).+$/i, "")
    .replace(/[_\-](?:原文排版|排版优化|红字批注|批注审核|排版批注|可编辑批注)(?:审核|批注|修正|排版|全文保留)*(?:版|稿)?$/i, "")
    .replace(/(?:[_\-（(]\s*)?(?:排版优化|批注|审核|转换)(?:版|稿)?[）)]?$/i, "")
    .replace(/[_\-\s]+副本(?:\s*\(\d+\))?$/i, "")
    .replace(/[\s　]+/g, " ")
    .trim();
}

function normalizeDocxTitleComparable(value) {
  return String(value || "")
    .replace(/[\s　]+/g, "")
    .replace(/[《》【】\[\]（）()“”"'、，。,:：；;\-–—_]/g, "")
    .toLowerCase();
}

function scoreDocxTitleCandidate(text, index, block, fileName) {
  if (!isLikelyDocxDocumentTitle(text)) return -Infinity;
  const comparable = normalizeDocxTitleComparable(text);
  const sourceComparable = normalizeDocxTitleComparable(normalizeDocxSourceTitle(fileName));
  let score = Math.max(0, 36 - index * 3);
  if (sourceComparable && comparable === sourceComparable) score += 160;
  else if (sourceComparable && (sourceComparable.includes(comparable) || comparable.includes(sourceComparable))) score += 90;
  if (/^(?:title|标题)$/i.test(String(block?.styleName || block?.style || ""))) score += 70;
  if (text.length <= 32) score += 20;
  if (/[。；;]$/.test(text) || /[,，；;。]/.test(text) && text.length > 30) score -= 45;
  if (/^(?:模板判断|文件来源|适用模板|原文未描述)/.test(text)) score -= 100;
  return score;
}

function isLikelyDocxDocumentTitle(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const compact = text.replace(/[\s　]+/g, "");
  if (text.length < 4 || text.length > 120) return false;
  if (parseDocxDocumentLevel(text)) return false;
  if (/^(?:STANDARD\s+OPERATING\s+PROCEDURE|MATERIAL\s+RECEIVING\s+PROCESS(?:\s*\([^)]*\))?)$/i.test(text)) return false;
  if (/^(?:深圳市)?[^\n]{0,40}(?:有限责任公司|有限公司|股份公司|集团|COMPANY|CORPORATION)$/i.test(compact)) return false;
  if (/^(?:文件编号|版本|生效日期|主导部门|分发及审批|文件修订记录|修订履历|各相关部门会签|目录)$/i.test(text)) return false;
  if (/点击.*(?:生成|更新)目录|打开Word后.*更新目录|目录采用自动域|原文未描述/i.test(text)) return false;
  if (/^(?:STEP\s*\d+|第?\d+(?:\.\d+)*[、.．\s]|[RST][：:、.．\-\s])/i.test(text)) return false;
  return /[\u3400-\u9fffA-Za-z]/.test(text);
}

function classifyDocxTableRole(table) {
  const rowTexts = getDocxTableTextRows(table).map((row) => row.filter(Boolean));
  const text = rowTexts.flat().join(" ").replace(/\s+/g, " ").trim();
  const compact = text.replace(/\s+/g, "");
  if (!compact) return null;
  if (/Page[:：]?\d+/.test(compact) && /不得向外传播|内部信息/.test(compact)) return { role: "layout-header" };
  if (/目录/.test(compact) && rowTexts.length <= 2 && compact.length < 80) return { role: "layout-toc" };
  if (rowTexts.length >= 3
      && /章节/.test(normalizeDocxLabel(rowTexts[0]?.[0]))
      && /标题/.test(normalizeDocxLabel(rowTexts[0]?.[1]))
      && rowTexts.slice(1).filter((row) => /^\d+(?:\.\d+)*$/.test(normalizeDocxLabel(row[0]))).length >= 2) {
    return { role: "layout-toc", semanticConfidence: 0.98, semanticEvidence: "chapter-title-index-table" };
  }
  // Business matrices can contain labels such as 文件名称/文件编号/部门.
  // They must be classified by their complete header contract, not as cover metadata.
  if (detectDocxMatrixTable(table)) return null;
  const coverSignals = [
    /文件编号/.test(compact),
    /版本(?:\/?状态)?/.test(compact),
    /生效日期/.test(compact),
    /(?:主导|责任)?部门/.test(compact),
    /文件层级|适用模板|模板判断/.test(compact),
  ].filter(Boolean).length;
  const hasDocumentNumber = /文件编号|文号/.test(compact);
  const hasDocumentTitle = /文件主题|文件名称|文件标题/.test(compact);
  if ((hasDocumentNumber && coverSignals >= 3)
      || (hasDocumentTitle && coverSignals >= 2)) {
    return { role: "document-meta" };
  }
  if (rowTexts.length <= 2) {
    const values = rowTexts[0] || [];
    const first = values[0] || "";
    const title = values.slice(1).filter(Boolean).join(" ").trim() || values[values.length - 1] || "";
    if (/^STEP\s*\d+/i.test(first)) return { role: "step-heading", title, marker: first };
    if (/^(?:[RST]|\d{1,2})$/i.test(first) && title && title.length <= 80) return { role: "section-heading", title, marker: first };
  }
  return null;
}

const DOCX_SIPOC_COLUMNS = [
  ["供应商", "提供方"],
  ["输入", "输入物"],
  ["输入要求", "输入标准"],
  ["过程", "流程节点", "步骤"],
  ["工作流/活动", "工作流活动", "工作内容", "作业活动"],
  ["执行角色", "责任人", "责任部门", "执行人"],
  ["记录/证据", "记录证据", "记录", "证据", "凭证"],
  ["输出", "输出物"],
  ["输出要求", "输出标准"],
  ["顾客", "客户", "接收方"],
];

const DOCX_MATRIX_SCHEMAS = [
  { kind: "revision-matrix", canonical: "revision-title", title: "修订履历", groups: [[/版本/], [/修订日期|生效日期/], [/修订内容/], [/编制人|修订人|修改人/]] },
  { kind: "countersign-matrix", canonical: "countersign-title", title: "文件会签", groups: [[/会签部门|部门/], [/会签意见/], [/签名|日期/]] },
  { kind: "definition-matrix", canonical: "definition-title", title: "核心定义", groups: [[/专业术语|术语/], [/定义|解释/]] },
  { kind: "responsibility-matrix", canonical: "responsibility-title", title: "职责分配", groups: [[/责任主体|责任部门|角色/], [/核心职责|职责描述|职责/]] },
  { kind: "support-matrix", canonical: "support-title", title: "相关支持性文件", groups: [[/文件名称/], [/文件编号/], [/关联说明|说明/]] },
  { kind: "record-matrix", canonical: "record-title", title: "记录存档", groups: [[/记录|表单名称/], [/文件编号|表单编号/], [/保存部门|保存地点/], [/保存期限/]] },
  { kind: "attachment-matrix", canonical: "attachment-title", title: "附件", groups: [[/序号/], [/附件名称|文件名称/], [/备注/]] },
];

function detectDocxMatrixTable(table) {
  const firstRow = getDocxTableTextRows(table)[0] || [];
  const cells = firstRow.map((value) => normalizeDocxLabel(value));
  if (!cells.length) return null;
  for (const schema of DOCX_MATRIX_SCHEMAS) {
    const matched = schema.groups.filter((patterns) => cells.some((cell) => patterns.some((pattern) => pattern.test(cell)))).length;
    if (matched !== schema.groups.length) continue;
    return {
      kind: schema.kind,
      canonical: schema.canonical,
      title: schema.title,
      confidence: 0.96,
      evidence: `matched-${matched}-matrix-header-groups`,
    };
  }
  return null;
}

function detectDocxSipocTable(table) {
  const rows = getDocxTableTextRows(table);
  const normalizeHeader = (value) => normalizeDocxLabel(value)
    .split(/[（(](?:新增|修改|建议|批注|审核)/, 1)[0]
    .replace(/[|｜]/g, "")
    .trim();
  const getHeaderMap = (row) => {
    const columnMap = {};
    row.forEach((cell, sourceIndex) => {
      const normalized = normalizeHeader(cell);
      const semanticIndex = DOCX_SIPOC_COLUMNS.findIndex((aliases) => aliases.some((alias) => normalizeDocxLabel(alias) === normalized));
      if (semanticIndex >= 0 && columnMap[semanticIndex] == null) columnMap[semanticIndex] = sourceIndex;
    });
    return columnMap;
  };
  let best = null;
  rows.slice(0, 4).forEach((row, rowIndex) => {
    const columnMap = getHeaderMap(row);
    const hits = Object.keys(columnMap).length;
    if (!best || hits > best.hits) best = { headerRowIndex: rowIndex, hits, columnMap };
  });
  if (!best || best.hits < 8) return null;
  const hasCoreColumns = [0, 1, 3, 4, 5, 7, 9].every((index) => best.columnMap[index] != null);
  if (!hasCoreColumns) return null;
  const bodyRows = rows.slice(best.headerRowIndex + 1);
  const logicalStepCount = bodyRows.filter((row) => {
    if (Object.keys(getHeaderMap(row)).length >= 8) return false;
    const populated = row.map((value) => String(value || "").replace(/\s+/g, " ").trim()).filter(Boolean);
    if (populated.length <= 2 && /^STEP\s*0*\d+\b/i.test(populated.join(" "))) return false;
    return Object.values(best.columnMap).some((sourceIndex) => String(row[sourceIndex] || "").replace(/\s+/g, "").trim());
  }).length;
  if (!logicalStepCount) return null;
  return {
    kind: "sipoc",
    confidence: best.hits === 10 ? 1 : Number((0.82 + best.hits * 0.016).toFixed(2)),
    evidence: `matched-${best.hits}-of-10-headers`,
    headerRowIndex: best.headerRowIndex,
    columnMap: best.columnMap,
    logicalStepCount,
  };
}

function classifyDocxParagraphRole(paragraph, sourceIndex) {
  const compact = String(paragraph.text || "").replace(/\s+/g, "");
  const styleLabel = `${paragraph.style || ""} ${paragraph.styleName || ""}`.trim();
  const styleNames = [paragraph.style, paragraph.styleName].map((value) => String(value || "").trim()).filter(Boolean);
  if (!compact) return null;
  if (/(?:^|\s)(?:toc|table\s*of\s*contents)\s*[1-9](?:\s|$)/i.test(styleLabel)
      || /目录\s*[1-9]/.test(styleLabel)) return "layout-toc";
  if (/^Page[:：]?\d+/.test(compact)) return "layout-header";
  if (sourceIndex < 4 && /文件编号/.test(compact) && /版本|生效日期|主导部门/.test(compact)) return "document-meta";
  if (sourceIndex < 8
      && styleNames.some((value) => /^(?:title|标题)$/i.test(value))
      && isLikelyDocxDocumentTitle(paragraph.text)) return "document-title";
  if (sourceIndex < 8 && styleNames.some((value) => /^(?:subtitle|副标题)$/i.test(value))) return "document-subtitle";
  if (sourceIndex < 8 && /^L[1-4]$/i.test(compact)) return "document-level";
  if (/^STEP\s*0*\d+\b/i.test(String(paragraph.text || "").trim())) return "step-heading";
  return null;
}

function annotateDocxLeadingDocumentMeta(blocks, fileName = "") {
  const getText = (block) => String(block?.text || "").replace(/[\u00a0\u3000]+/g, " ").replace(/\s+/g, " ").trim();
  const getTableText = (block) => getDocxTableTextRows(block).flat().filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const usable = (block) => block
    && block.type !== "table"
    && block.role !== "document-meta"
    && !/^layout-/.test(String(block.role || ""));
  const looksLikeBodyHeading = (text) => /^(?:STEP\s*\d+|[RST][：:、.．\-\s]|(?:第)?\d+(?:\.\d+)*[、.．\s])/i.test(text);
  const candidates = [];

  const metadataTable = blocks.find((block) => block.type === "table" && block.role === "document-meta");
  const embeddedMetadataBlock = blocks.find((block) => block.type !== "table" && block.role === "document-meta");
  if (embeddedMetadataBlock && /STANDARD\s*OPERATING\s*PROCEDURE/i.test(getText(embeddedMetadataBlock))) {
    embeddedMetadataBlock.semanticConfidence = 1;
    embeddedMetadataBlock.semanticEvidence = "embedded-cover-metadata";
    return blocks;
  }
  const metadataTitle = cleanDocxDocumentMetaValue(getDocxTableLabelValue(metadataTable, ["文件名称", "文件主题", "文件标题"]));
  let titleBlock = blocks.find((block) => block.role === "document-title");
  if (!titleBlock) {
    const metadataIndex = metadataTable ? blocks.indexOf(metadataTable) : Math.min(blocks.length, 10);
    const leadingCoverTable = blocks.slice(0, Math.max(0, metadataIndex))
      .find((block) => {
        const text = getTableText(block);
        return block.type === "table"
          && /(?:^|\s)L[1-4](?:\s|$)/i.test(text)
          && /[\u3400-\u9fff]/.test(text);
      });
    if (leadingCoverTable) {
      const coverText = getTableText(leadingCoverTable);
      const afterEyebrow = coverText
        .replace(/^[（(](?:新增|修改|建议)[）)]\s*/i, "")
        .replace(/^.*?STANDARD\s*OPERATING\s*PROCEDURE\s*/i, "")
        .trim();
      const levelMatch = afterEyebrow.match(/\s+(L[1-4])(?:\s+|$)/i);
      const sourceTitle = normalizeDocxSourceTitle(fileName);
      const beforeLevel = String(levelMatch ? afterEyebrow.slice(0, levelMatch.index) : "").trim();
      const inferredTitle = String(beforeLevel
        .replace(/^[A-Z][A-Z0-9\s/()（）\-–—&]+(?=[\u3400-\u9fff])/i, "")
        .trim() || sourceTitle).trim();
      const inferredSubtitle = stripDocxReviewNotes(levelMatch ? afterEyebrow.slice(levelMatch.index + levelMatch[0].length) : "");
      if (isLikelyDocxDocumentTitle(inferredTitle)) {
        leadingCoverTable.role = "document-title";
        leadingCoverTable.documentTitle = inferredTitle;
        leadingCoverTable.documentLevel = String(levelMatch?.[1] || "").toUpperCase();
        leadingCoverTable.documentSubtitle = inferredSubtitle;
        leadingCoverTable.semanticConfidence = 0.98;
        leadingCoverTable.semanticEvidence = "embedded-cover-table";
        titleBlock = leadingCoverTable;
      }
    }
  }
  if (!titleBlock && metadataTitle) {
    const expected = normalizeDocxTitleComparable(metadataTitle);
    titleBlock = blocks.find((block) => usable(block) && normalizeDocxTitleComparable(getText(block)) === expected);
    if (titleBlock) {
      titleBlock.role = "document-title";
      titleBlock.documentTitle = metadataTitle;
      titleBlock.semanticConfidence = 1;
      titleBlock.semanticEvidence = "cover-metadata-title";
    }
  }
  if (!titleBlock) {
    titleBlock = blocks.find((block, index) => index < 16
      && usable(block)
      && /^(?:title|标题)$/i.test(String(block.styleName || block.style || ""))
      && isLikelyDocxDocumentTitle(getText(block)));
    if (titleBlock) {
      titleBlock.role = "document-title";
      titleBlock.documentTitle = getText(titleBlock);
    }
  }
  blocks.forEach((block, index) => {
    if (!usable(block)) return;
    const text = getText(block);
    const compact = text.replace(/\s+/g, "");
    if (!text || looksLikeBodyHeading(text)) return;
    const standaloneLevel = parseDocxDocumentLevel(compact);
    const inline = text.length <= 240 ? text.match(/^(.{2,}?)[\s　]+(L[1-4])(?:[\s　]+(.+))?$/i) : null;
    if (!standaloneLevel && !inline) return;
    const previousText = getText(blocks[index - 1]);
    const nextText = getText(blocks[index + 1]);
    let score = standaloneLevel ? 100 : 80;
    if (inline && /[\u3400-\u9fff]/.test(inline[1])) score += 35;
    if (/^[A-Z0-9\s()（）/\-–—]+$/.test(previousText) && /[A-Z]/.test(previousText)) score += 15;
    if (nextText && nextText.length <= 180 && !looksLikeBodyHeading(nextText)) score += 10;
    if (/^(?:title|标题)$/i.test(String(block.styleName || block.style || ""))) score += 15;
    candidates.push({ index, block, text, standaloneLevel, inline, score });
  });

  if (!titleBlock) {
    const leadingLimit = Math.min(blocks.length, 16);
    const leadingTitles = blocks.slice(0, leadingLimit)
      .map((block, index) => ({ block, index, text: getText(block) }))
      .filter((item) => usable(item.block) && isLikelyDocxDocumentTitle(item.text))
      .map((item) => ({ ...item, score: scoreDocxTitleCandidate(item.text, item.index, item.block, fileName) }))
      .sort((left, right) => right.score - left.score || left.index - right.index);
    titleBlock = leadingTitles[0]?.block || null;
    if (titleBlock) {
      titleBlock.role = "document-title";
      titleBlock.documentTitle = getText(titleBlock);
      titleBlock.semanticConfidence = leadingTitles[0].score >= 120 ? 0.95 : 0.72;
      titleBlock.semanticEvidence = leadingTitles[0].score >= 120 ? "source-filename-title-match" : "leading-title-score";
    }
  }

  const annotateSubtitle = () => {
    if (!titleBlock || blocks.some((block) => block.role === "document-subtitle")) return;
    const titleIndex = blocks.indexOf(titleBlock);
    for (let index = titleIndex + 1; index <= titleIndex + 3 && index < blocks.length; index += 1) {
      const block = blocks[index];
      const text = getText(block);
      if (block?.type === "table") break;
      if (!usable(block) || !text || block.role) continue;
      if (looksLikeBodyHeading(text)
          || /^(?:模板判断|文件编号|版本|生效日期|主导部门|分发及审批|文件修订记录|修订履历|各相关部门会签|文件会签|目录)$/.test(text)) break;
      if (text.length > 180) break;
      block.role = "document-subtitle";
      block.semanticConfidence = 0.72;
      block.semanticEvidence = "adjacent-to-document-title";
      break;
    }
  };

  if (!candidates.length) {
    annotateSubtitle();
    return blocks;
  }
  candidates.sort((left, right) => right.score - left.score || left.index - right.index);
  const selected = candidates[0];
  const levelIndex = selected.index;

  if (selected.standaloneLevel) {
    selected.block.role = "document-level";
    selected.block.documentLevel = selected.standaloneLevel;
    if (!blocks.some((block) => block.role === "document-title")) {
      const preferNext = !/^L[1-4]$/i.test(selected.text);
      const adjacentIndexes = preferNext
        ? [levelIndex + 1, levelIndex - 1]
        : [levelIndex - 1, levelIndex + 1];
      for (const index of adjacentIndexes) {
        const block = blocks[index];
        const text = getText(block);
        if (!usable(block) || !isLikelyDocxDocumentTitle(text)) continue;
        block.role = "document-title";
        block.documentTitle = text;
        break;
      }
    }
  } else {
    selected.block.role = "document-title";
    let selectedTitle = selected.inline[1].trim();
    const nextFragment = blocks[levelIndex + 1];
    const nextFragmentText = getText(nextFragment);
    if (usable(nextFragment)
        && !nextFragment.role
        && /^[\u3400-\u9fff]{1,4}$/.test(nextFragmentText)) {
      const combinedTitle = `${selectedTitle}${nextFragmentText}`;
      const sourceComparable = normalizeDocxTitleComparable(normalizeDocxSourceTitle(fileName));
      const combinedComparable = normalizeDocxTitleComparable(combinedTitle);
      if (sourceComparable && (sourceComparable === combinedComparable || sourceComparable.includes(combinedComparable))) {
        selectedTitle = combinedTitle;
        nextFragment.role = "document-title-fragment";
        nextFragment.semanticConfidence = 0.95;
        nextFragment.semanticEvidence = "split-title-fragment";
      }
    }
    selected.block.documentTitle = selectedTitle;
    selected.block.documentLevel = selected.inline[2].toUpperCase();
    selected.block.documentSubtitle = stripDocxReviewNotes(selected.inline[3] || "");
    const previous = blocks[levelIndex - 1];
    const previousText = getText(previous);
    if (usable(previous)
        && !previous.role
        && previousText.length <= 200
        && /^[A-Z0-9\s()（）/\-–—]+$/.test(previousText)
        && /[A-Z]/.test(previousText)) {
      previous.role = "document-eyebrow";
    }
  }

  for (let index = levelIndex + 1; index < blocks.length; index += 1) {
    const block = blocks[index];
    const text = getText(block);
    if (!text || !usable(block)) continue;
    if (block.role === "document-title-fragment") continue;
    if (!block.role && !looksLikeBodyHeading(text) && text.length <= 180) block.role = "document-subtitle";
    break;
  }
  annotateSubtitle();
  return blocks;
}

function normalizeDocxSectionSignature(value) {
  return String(value || "")
    .replace(/[\s　]+/g, "")
    .replace(/[、.．:：\-–—]+$/g, "")
    .replace(/\d+\s*$/g, "")
    .toLowerCase();
}

function annotateDocxTocBlocks(blocks) {
  const textOf = (block) => String(block?.text || block?.title || "").replace(/[\s　]+/g, " ").trim();
  for (let markerIndex = 0; markerIndex < blocks.length; markerIndex += 1) {
    const marker = blocks[markerIndex];
    const markerText = textOf(marker).replace(/\s+/g, "");
    if (!(marker.role === "layout-toc" || /^(?:T[：:、.．\-]?)?目录$/i.test(markerText))) continue;
    marker.role = "layout-toc";
    marker.semanticConfidence = 1;
    marker.semanticEvidence = "explicit-toc-marker";

    const firstSeen = new Map();
    const candidateIndexes = [];
    let headingCount = 0;
    let duplicateStart = -1;
    for (let index = markerIndex + 1; index < Math.min(blocks.length, markerIndex + 45); index += 1) {
      const block = blocks[index];
      const text = textOf(block);
      const helper = /点击.*生成目录.*获取|打开Word后.*更新目录|目录采用自动域|定稿前.*更新页码/i.test(text);
      if (block.type === "table" || block.type === "image") {
        if (headingCount >= 3) break;
        continue;
      }
      if (!text || helper) {
        candidateIndexes.push(index);
        if (helper) {
          block.role = "layout-toc-entry";
          block.semanticConfidence = 1;
          block.semanticEvidence = "toc-instruction";
        }
        continue;
      }
      if (block.type !== "heading") {
        if (headingCount >= 3) break;
        continue;
      }
      const signature = normalizeDocxSectionSignature(text);
      if (!signature) continue;
      if (firstSeen.has(signature) && headingCount >= 3) {
        duplicateStart = index;
        break;
      }
      firstSeen.set(signature, index);
      candidateIndexes.push(index);
      headingCount += 1;
    }
    if (duplicateStart >= 0) {
      candidateIndexes.filter((index) => index < duplicateStart).forEach((index) => {
        blocks[index].role = "layout-toc-entry";
        blocks[index].semanticConfidence = 0.98;
        blocks[index].semanticEvidence = "heading-repeated-after-toc";
      });
    } else {
      candidateIndexes.forEach((index) => {
        const block = blocks[index];
        if (/toc|目录/i.test(`${block.style || ""} ${block.styleName || ""}`)) {
          block.role = "layout-toc-entry";
          block.semanticConfidence = 0.95;
          block.semanticEvidence = "word-toc-style";
        }
      });
    }
  }
  return blocks;
}

function annotateDocxTableSemantics(blocks) {
  let groupCounter = 0;
  blocks.forEach((block, index) => {
    if (block.type !== "table") return;
    const sipoc = detectDocxSipocTable(block);
    if (!sipoc) {
      if (!block.role) {
        const matrix = detectDocxMatrixTable(block);
        if (matrix) {
          block.semanticType = matrix.kind;
          block.semanticCanonical = matrix.canonical;
          block.semanticTitle = matrix.title;
          block.semanticConfidence = matrix.confidence;
          block.semanticEvidence = matrix.evidence;
        }
      }
      return;
    }
    block.semanticType = "sipoc";
    block.semanticConfidence = sipoc.confidence;
    block.semanticEvidence = sipoc.evidence;
    block.sipoc = sipoc;
    let heading = null;
    for (let cursor = index - 1; cursor >= Math.max(0, index - 3); cursor -= 1) {
      const candidate = blocks[cursor];
      if (candidate.role === "step-heading") {
        heading = candidate;
        break;
      }
      if (candidate.type === "table" || candidate.type === "image" || String(candidate.text || "").trim()) break;
    }
    if (heading) {
      groupCounter += 1;
      const groupId = `sipoc-${groupCounter}`;
      block.semanticGroupId = groupId;
      block.stepMarker = heading.marker || "";
      block.stepTitle = heading.title || "";
      heading.semanticType = "sipoc-step-heading";
      heading.semanticConfidence = 1;
      heading.semanticGroupId = groupId;
    }
  });
  return blocks;
}

function annotateDocxCoverCompanions(blocks) {
  const titleIndex = blocks.findIndex((block) => block.role === "document-title");
  if (titleIndex <= 0) return blocks;
  for (let index = 0; index < titleIndex; index += 1) {
    const block = blocks[index];
    if (!block || block.type === "table" || block.role) continue;
    const text = String(block.text || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const compact = text.replace(/[\s　]+/g, "");
    if (parseDocxDocumentLevel(text)) {
      block.role = "document-level";
      block.documentLevel = parseDocxDocumentLevel(text);
      block.semanticConfidence = 0.98;
      block.semanticEvidence = "leading-document-level";
    } else if (/(?:有限责任公司|有限公司|股份公司|集团|COMPANY|CORPORATION)$/i.test(compact)) {
      block.role = "document-company";
      block.semanticConfidence = 0.95;
      block.semanticEvidence = "leading-company-name";
    } else if (/^[A-Z0-9\s()（）/\-–—&]+$/.test(text) && /[A-Z]{3}/.test(text)) {
      block.role = "document-eyebrow";
      block.semanticConfidence = 0.92;
      block.semanticEvidence = "leading-uppercase-eyebrow";
    }
  }
  return blocks;
}

function annotateDocxRepeatedRunningText(blocks) {
  const occurrences = new Map();
  blocks.forEach((block, index) => {
    if (!block || block.type === "table") return;
    const text = String(block.text || "").replace(/[\s　]+/g, " ").trim();
    const signature = text.replace(/\s+/g, "").toLowerCase();
    if (!signature || signature.length > 160) return;
    if (!occurrences.has(signature)) occurrences.set(signature, []);
    occurrences.get(signature).push(index);
  });
  occurrences.forEach((indexes, signature) => {
    if (indexes.length < 3) return;
    if (!/^(?:表单编号[:：]?|page[:：]?\d*)|有限责任公司|有限公司|内部信息|不得向外传播/i.test(signature)) return;
    indexes.forEach((index) => {
      const block = blocks[index];
      if (/^document-/.test(String(block.role || ""))) return;
      block.role = "layout-running-text";
      block.semanticConfidence = 0.98;
      block.semanticEvidence = `repeated-running-text-${indexes.length}`;
    });
  });
  return blocks;
}

function classifyDocxCanonicalSectionTitle(value) {
  const compact = String(value || "").replace(/[\s　]+/g, "").replace(/^\d+(?:\.\d+)*[、.．]?/, "");
  if (/^(?:编制|文件|管理)?目的/.test(compact)) return { canonical: "purpose-title", title: "目的" };
  if (/^(?:适用)?范围|适用对象|应用范围/.test(compact)) return { canonical: "scope-title", title: "适用范围" };
  if (/^(?:核心)?定义|术语|名词解释/.test(compact)) return { canonical: "definition-title", title: "核心定义" };
  if (/^职责|责任|权责/.test(compact)) return { canonical: "responsibility-title", title: "职责分配" };
  return null;
}

function annotateDocxImplicitCanonicalBlocks(blocks) {
  const tocIndex = blocks.findIndex((block) => block.type === "table" && block.role === "layout-toc");
  if (tocIndex < 0) return blocks;
  const tocRows = getDocxTableTextRows(blocks[tocIndex]);
  const tocCanonicals = tocRows
    .slice(1)
    .map((row) => classifyDocxCanonicalSectionTitle(row.slice(1).join(" ")))
    .filter(Boolean);
  const definitionIndex = blocks.findIndex((block, index) => index > tocIndex && block.semanticCanonical === "definition-title");
  if (definitionIndex < 0) return blocks;
  const expected = tocCanonicals.filter((item) => ["purpose-title", "scope-title"].includes(item.canonical));
  const candidates = blocks.slice(tocIndex + 1, definitionIndex)
    .filter((block) => !block.role
      && !block.semanticCanonical
      && ["paragraph", "heading", "list-item"].includes(block.type)
      && String(block.text || "").trim());
  if (expected.length !== 2 || candidates.length !== 2) return blocks;
  candidates.forEach((block, index) => {
    block.semanticCanonical = expected[index].canonical;
    block.semanticTitle = expected[index].title;
    block.semanticConfidence = 0.84;
    block.semanticEvidence = "toc-order-before-definition-matrix";
  });
  return blocks;
}

function parseDocxBlocks(documentXml, rels, entries, context = {}) {
  const bodyMatch = String(documentXml || "").match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i);
  const body = bodyMatch ? bodyMatch[1] : String(documentXml || "");
  const blocks = [];
  const listCounters = new Map();
  let cursor = 0;
  while (cursor < body.length) {
    const nextP = findXmlTagStart(body, "w:p", cursor);
    const nextTbl = findXmlTagStart(body, "w:tbl", cursor);
    if (nextP < 0 && nextTbl < 0) break;
    const useParagraph = nextP >= 0 && (nextTbl < 0 || nextP < nextTbl);
    const start = useParagraph ? nextP : nextTbl;
    const tag = useParagraph ? "w:p" : "w:tbl";
    const element = readXmlElement(body, start, tag);
    if (!element) break;
    if (useParagraph) {
      const paragraph = parseDocxParagraphElement(element.xml, rels, entries, context);
      if (paragraph.list?.type === "number") {
        const counterKey = `${paragraph.list.numId}:${paragraph.list.level}`;
        const ordinal = listCounters.has(counterKey)
          ? listCounters.get(counterKey) + 1
          : paragraph.list.start;
        listCounters.set(counterKey, ordinal);
        paragraph.list.ordinal = ordinal;
      }
      if (paragraph.html || paragraph.text) {
        const sourceIndex = blocks.length;
        const role = classifyDocxParagraphRole(paragraph, sourceIndex);
        const block = {
          type: paragraph.type,
          html: paragraph.html || escapeHtmlText(paragraph.text),
          text: paragraph.text,
          style: paragraph.style,
          styleName: paragraph.styleName,
          headingLevel: paragraph.headingLevel,
          list: paragraph.list,
          inlineRuns: paragraph.inlineRuns,
          role,
          sourceIndex,
        };
        if (role === "step-heading") {
          const step = String(paragraph.text || "").trim().match(/^STEP\s*0*(\d+)\s*[:：\-–—]?\s*(.*)$/i);
          block.marker = step ? `STEP ${String(Number(step[1])).padStart(2, "0")}` : "STEP";
          block.title = String(step?.[2] || "").trim();
        }
        blocks.push(block);
      } else {
        paragraph.inlineRuns.forEach((run) => blocks.push({ ...run, sourceIndex: blocks.length }));
      }
    } else {
      const table = parseDocxTableElement(element.xml, rels, entries, context);
      if (table.rows.length) {
        const semantics = classifyDocxTableRole(table);
        blocks.push({ ...table, ...(semantics || {}), sourceIndex: blocks.length, images: undefined });
      }
    }
    cursor = element.nextIndex;
  }
  annotateDocxLeadingDocumentMeta(blocks, context.fileName || "");
  annotateDocxCoverCompanions(blocks);
  annotateDocxRepeatedRunningText(blocks);
  annotateDocxTocBlocks(blocks);
  annotateDocxTableSemantics(blocks);
  annotateDocxImplicitCanonicalBlocks(blocks);
  annotateDocxReviewNotes(blocks);
  return blocks;
}

function getDocxBlockEmbeddedCounts(block) {
  const counts = { images: 0, unsupported: 0 };
  const countRuns = (runs) => {
    (Array.isArray(runs) ? runs : []).forEach((run) => {
      if (run?.type === "image") counts.images += 1;
      else if (run?.type === "unsupported") counts.unsupported += 1;
    });
  };
  if (block?.type === "image") counts.images += 1;
  else if (block?.type === "unsupported") counts.unsupported += 1;
  countRuns(block?.inlineRuns);
  if (block?.type === "table") {
    (Array.isArray(block.rows) ? block.rows : []).forEach((row) => {
      (Array.isArray(row) ? row : []).forEach((cell) => {
        (Array.isArray(cell?.blocks) ? cell.blocks : []).forEach((cellBlock) => countRuns(cellBlock?.inlineRuns));
      });
    });
  }
  return counts;
}

function extractDocxDocumentMeta(blocks, fileName) {
  const metaBlock = blocks.find((block) => block.role === "document-meta");
  const metaText = metaBlock?.type === "table"
    ? getDocxTableTextRows(metaBlock).flat().join(" ").replace(/\s+/g, " ").trim()
    : String(metaBlock?.text || "").replace(/\s+/g, " ").trim();
  const compact = metaText.replace(/\s+/g, "");
  const tableMeta = (labels) => cleanDocxDocumentMetaValue(getDocxTableLabelValue(metaBlock, labels));
  const titleBlock = blocks.find((block) => block.role === "document-title")
    || blocks.find((block) => block.type === "heading" && /^(title|标题)$/i.test(String(block.styleName || block.style || "")));
  const subtitleBlock = blocks.find((block) => block.role === "document-subtitle");
  const levelBlock = blocks.find((block) => block.role === "document-level");
  const procedureTitle = compact.match(/STANDARDOPERATINGPROCEDURE(.+?)(L[1-4])/i);
  const versionStatusValue = tableMeta(["版本 / 状态", "版本/状态", "版本／状态"]);
  const versionStatus = String(versionStatusValue || "").match(/^\s*([0-9A-Za-z._-]+)(?:\s*[\/／|｜]\s*(现行有效|草稿|已失效|待审核|已批准))?/)
    || compact.match(/版本\/?状态([0-9A-Za-z._-]+)(现行有效|草稿|已失效|待审核|已批准)?/);
  const tableTitle = tableMeta(["文件名称", "文件主题", "文件标题"]);
  const tableLevel = tableMeta("文件层级");
  const paragraphMeta = metaBlock && metaBlock.type !== "table" ? compact : "";
  const procedureSubtitle = paragraphMeta.match(/STANDARDOPERATINGPROCEDURE.+?L[1-4](.+?)文件编号/i)?.[1] || "";
  const sourceTitle = normalizeDocxSourceTitle(fileName);
  const nearbyMetaText = String(subtitleBlock?.text || "").replace(/\s+/g, " ").trim();
  const nearbyMetaCompact = nearbyMetaText.replace(/\s+/g, "");
  const subtitleIsMetadata = /文件编号[:：]?/i.test(nearbyMetaCompact)
    && /(?:版本|版本号|生效日期|部门)[:：]?/i.test(nearbyMetaCompact);
  const sourceNameLooksGenerated = /^(?:docx|office)-\d+(?:-[a-f0-9]+)?$/i.test(sourceTitle)
    || /^[a-f0-9]{8,}(?:-[a-f0-9]{4,}){2,}$/i.test(sourceTitle);
  const result = {
    sourceFileName: String(fileName || "import.docx"),
    title: stripDocxReviewNotes(tableTitle
      || (paragraphMeta ? procedureTitle?.[1] : "")
      || titleBlock?.documentTitle
      || titleBlock?.text
      || procedureTitle?.[1]
      || (!sourceNameLooksGenerated ? sourceTitle : "")
      || ""),
    subtitle: stripDocxReviewNotes((subtitleIsMetadata ? "" : subtitleBlock?.text) || titleBlock?.documentSubtitle || procedureSubtitle || ""),
    documentLevel: String(parseDocxDocumentLevel(tableLevel) || titleBlock?.documentLevel || levelBlock?.documentLevel || parseDocxDocumentLevel(levelBlock?.text) || procedureTitle?.[2] || compact.match(/(?:^|[^A-Z0-9])(L[1-4])(?:[^A-Z0-9]|$)/i)?.[1] || "").replace(/\s+/g, "").toUpperCase(),
    docNo: String(tableMeta("文件编号") || compact.match(/文件编号([A-Za-z0-9._-]+)/)?.[1] || nearbyMetaCompact.match(/文件编号[:：]?([A-Za-z0-9._-]+)/)?.[1] || "").trim(),
    version: String(tableMeta("版本") || versionStatus?.[1] || nearbyMetaCompact.match(/版本(?:号)?[:：]?([0-9A-Za-z._-]+)/)?.[1] || "").trim(),
    status: String(versionStatus?.[2] || "").trim(),
    effectiveDate: String(tableMeta("生效日期") || compact.match(/生效日期(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/)?.[1] || nearbyMetaCompact.match(/生效日期[:：]?(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/)?.[1] || "").replace(/[/.]/g, "-"),
    department: String(tableMeta(["主导部门", "责任部门", "部门"])
      || paragraphMeta.match(/主导部门(.+?)(?:编制|审核|批准|$)/)?.[1]
      || nearbyMetaCompact.match(/(?:主导部门|责任部门|部门)[:：]?(.+?)(?=生效日期|编制|审核|批准|$)/)?.[1]
      || "").trim(),
  };
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== ""));
}

function buildDocxImportProfile(blocks, documentMeta) {
  const canonicalHeadings = blocks.filter((block) => (
    (block.type === "heading" && !/^layout-/.test(String(block.role || "")))
    || Boolean(block.semanticCanonical)
  )).length;
  const sipocTables = blocks.filter((block) => block.semanticType === "sipoc" && Number(block.semanticConfidence || 0) >= 0.85).length;
  const sipocSteps = blocks
    .filter((block) => block.semanticType === "sipoc" && Number(block.semanticConfidence || 0) >= 0.85)
    .reduce((total, block) => total + Math.max(1, Number(block.sipoc?.logicalStepCount || 1)), 0);
  const tables = blocks.filter((block) => block.type === "table" && block.role !== "document-meta").length;
  const hasCover = Boolean(documentMeta?.title || documentMeta?.docNo || blocks.some((block) => block.role === "document-meta"));
  let kind = "freeform";
  if (hasCover && canonicalHeadings >= 5) kind = sipocTables ? "standard-structured" : "structured-policy";
  else if (canonicalHeadings >= 2 || tables >= 2) kind = "semi-structured";
  return {
    kind,
    hasCover,
    canonicalHeadings,
    sipocTables,
    sipocSteps,
    tables,
    reviewNotes: blocks.reduce((total, block) => total + (Array.isArray(block.reviewNotes) ? block.reviewNotes.length : 0), 0),
  };
}

function buildDocxImportWarnings(blocks, documentMeta) {
  const warnings = [];
  if (!documentMeta?.title) warnings.push({ code: "TITLE_NOT_CONFIDENT", message: "未能可靠识别文件标题，正文已保留原顺序。" });
  const embeddedCounts = blocks.reduce((totals, block) => {
    const counts = getDocxBlockEmbeddedCounts(block);
    totals.images += counts.images;
    totals.unsupported += counts.unsupported;
    return totals;
  }, { images: 0, unsupported: 0 });
  if (embeddedCounts.unsupported) warnings.push({ code: "UNSUPPORTED_OBJECT", message: "文档包含暂不支持的 Word 对象。" });
  const editableText = blocks.some((block) => {
    if (!["paragraph", "heading", "list-item", "table"].includes(block.type)) return false;
    const value = block.type === "table"
      ? getDocxTableTextRows(block).flat().join(" ")
      : String(block.text || "");
    return value.replace(/[\s\u200b-\u200d\ufeff]/g, "").length >= 2;
  });
  if (!editableText && embeddedCounts.images) {
    warnings.push({ code: "IMAGE_ONLY_DOCUMENT", message: "该 Word 主要由图片构成，图片已保留，但无法还原为可编辑段落或表格。" });
  }
  const uncertainTables = blocks.filter((block) => block.type === "table" && !block.role && !block.semanticType).length;
  if (uncertainTables) warnings.push({ code: "GENERIC_TABLES_PRESERVED", message: `${uncertainTables} 个普通表格将保持原表格结构，不自动套用 SIPOC。` });
  const reviewNoteCount = blocks.reduce((total, block) => total + (Array.isArray(block.reviewNotes) ? block.reviewNotes.length : 0), 0);
  if (reviewNoteCount) warnings.push({ code: "REVIEW_NOTES_PRESERVED", message: `${reviewNoteCount} 条新增、修改或审核意见将作为可编辑导入批注保留。` });
  return warnings;
}

function parseDocxImport(buffer, fileName = "import.docx") {
  const entries = readZipEntries(buffer);
  const documentXml = entries.get("word/document.xml");
  if (!documentXml) throw new Error("未找到 Word 正文内容");
  const relsXml = entries.get("word/_rels/document.xml.rels");
  const rels = parseDocxRelationships(relsXml ? relsXml.toString("utf8") : "");
  const stylesXml = entries.get("word/styles.xml");
  const numberingXml = entries.get("word/numbering.xml");
  const context = {
    styles: parseDocxStyles(stylesXml ? stylesXml.toString("utf8") : ""),
    numberings: parseDocxNumbering(numberingXml ? numberingXml.toString("utf8") : ""),
    fileName,
  };
  const blocks = parseDocxBlocks(documentXml.toString("utf8"), rels, entries, context);
  const documentMeta = extractDocxDocumentMeta(blocks, fileName);
  const stats = blocks.reduce(
    (acc, block) => {
      if (block.type === "paragraph" || block.type === "heading" || block.type === "list-item") acc.paragraphs += 1;
      else if (block.type === "table") acc.tables += 1;
      const embedded = getDocxBlockEmbeddedCounts(block);
      acc.images += embedded.images;
      acc.unsupported += embedded.unsupported;
      return acc;
    },
    { paragraphs: 0, tables: 0, images: 0, unsupported: 0 }
  );
  const profile = buildDocxImportProfile(blocks, documentMeta);
  const warnings = buildDocxImportWarnings(blocks, documentMeta);
  return { ok: true, schemaVersion: 3, fileName: String(fileName || "import.docx"), documentMeta, profile, warnings, blocks, stats };
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return header.split(";").reduce((acc, pair) => {
    const index = pair.indexOf("=");
    if (index === -1) return acc;
    const key = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    acc[key] = decodeURIComponent(value);
    return acc;
  }, {});
}

function buildSessionCookie(token, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    `Max-Age=${maxAgeSeconds}`,
    "SameSite=Lax",
  ];

  if (SESSION_COOKIE_SECURE) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

function createSession(user, req) {
  const token = crypto.randomBytes(24).toString("hex");
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const now = Date.now();
  const ip = req ? String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim() : "";
  const userAgent = req ? String(req.headers["user-agent"] || "").slice(0, 300) : "";
  sessions.set(token, {
    token,
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    department: user.department,
    expiresAt,
    ip,
    userAgent,
    loginAt: now,
    lastSeenAt: now,
  });
  return { token, expiresAt };
}

function getSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token || !sessions.has(token)) return null;
  const session = sessions.get(token);
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function getUserFromSession(req) {
  const session = getSession(req);
  if (!session) return null;
  const user = readUsers().find((item) => item.username === session.username);
  return user ? publicUser(user) : null;
}

function getClientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return forwarded || req.socket?.remoteAddress || "unknown";
}

function loginAttemptKey(req, username) {
  return `${getClientIp(req)}|${String(username || "").trim().toLowerCase() || "-"}`;
}

function cleanupLoginAttempts(now = Date.now()) {
  for (const [key, value] of loginAttempts.entries()) {
    if (!value || typeof value !== "object") {
      loginAttempts.delete(key);
      continue;
    }

    if (value.blockedUntil && value.blockedUntil > now) continue;
    if (now - Number(value.lastAttemptAt || 0) > LOGIN_ATTEMPT_WINDOW_MS) {
      loginAttempts.delete(key);
    }
  }
}

function checkLoginThrottle(req, username) {
  cleanupLoginAttempts();
  const key = loginAttemptKey(req, username);
  const state = loginAttempts.get(key);
  const now = Date.now();
  if (!state || !state.blockedUntil || state.blockedUntil <= now) {
    return { blocked: false, retryAfterMs: 0 };
  }
  return { blocked: true, retryAfterMs: Math.max(0, state.blockedUntil - now) };
}

function recordLoginFailure(req, username) {
  const key = loginAttemptKey(req, username);
  const now = Date.now();
  const current = loginAttempts.get(key);
  let state = current;

  if (!state || now - Number(state.firstAttemptAt || 0) > LOGIN_ATTEMPT_WINDOW_MS) {
    state = {
      count: 0,
      firstAttemptAt: now,
      lastAttemptAt: now,
      blockedUntil: 0,
    };
  }

  state.count += 1;
  state.lastAttemptAt = now;
  if (state.count >= LOGIN_MAX_ATTEMPTS) {
    state.blockedUntil = now + LOGIN_BLOCK_MS;
    state.count = 0;
    state.firstAttemptAt = now;
  }

  loginAttempts.set(key, state);
  return state.blockedUntil > now ? state.blockedUntil - now : 0;
}

function clearLoginAttempts(req, username) {
  loginAttempts.delete(loginAttemptKey(req, username));
}

function normalizeCsvList(input) {
  if (Array.isArray(input)) {
    return Array.from(new Set(input.map((item) => String(item).trim()).filter(Boolean)));
  }

  return Array.from(
    new Set(
      String(input || "")
        .split(/[,，\s]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );
}

function normalizeAccess(access = {}) {
  const level = ACCESS_LEVELS.includes(access.level) ? access.level : "company";
  return {
    level,
    editors: normalizeCsvList(access.editors),
    viewers: normalizeCsvList(access.viewers),
  };
}

function normalizeWorkflow(workflow = {}, fallbackUser = null) {
  const status = WORKFLOW_STATUSES.includes(workflow.status) ? workflow.status : "draft";
  return {
    status,
    submittedAt: workflow.submittedAt || "",
    submittedBy: workflow.submittedBy || "",
    reviewedAt: workflow.reviewedAt || "",
    reviewedBy: workflow.reviewedBy || "",
    reviewNote: workflow.reviewNote || "",
    returnedFrom: workflow.returnedFrom || "",
    // Omit unset issuance fields on legacy documents to preserve their checksums.
    ...(workflow.countersignedAt ? {
      countersignedAt: workflow.countersignedAt, countersignedBy: workflow.countersignedBy || "",
      countersignReference: workflow.countersignReference || "", countersignVersion: workflow.countersignVersion,
      countersignSourceRevision: workflow.countersignSourceRevision, countersignSourceChecksum: workflow.countersignSourceChecksum,
    } : {}),
    ...(workflow.issuedAt ? {
      issuedAt: workflow.issuedAt, issuedBy: workflow.issuedBy || "", issueReference: workflow.issueReference || "",
      issuedVersion: workflow.issuedVersion, issueSourceRevision: workflow.issueSourceRevision, issueSourceChecksum: workflow.issueSourceChecksum,
    } : {}),
    lastActionAt: workflow.lastActionAt || "",
    lastActionBy: workflow.lastActionBy || fallbackUser?.username || "",
  };
}

function normalizeRevisionSource(source = null) {
  if (!source || typeof source !== "object") return null;
  const rawId = String(source.id || source.sourceId || "").trim();
  if (!rawId) return null;
  const id = sanitizeId(rawId);
  if (!id) return null;
  return {
    id,
    title: String(source.title || "").trim(),
    docNo: String(source.docNo || "").trim(),
    version: Number(source.version || 1),
    saveVersion: Number(source.saveVersion || 1),
    revision: normalizeRevision(source.revision, source.saveVersion || 0),
    approvedAt: source.approvedAt || "",
    approvedBy: String(source.approvedBy || "").trim(),
    startedAt: source.startedAt || "",
    startedBy: String(source.startedBy || "").trim(),
    reason: String(source.reason || "").trim(),
  };
}

function normalizeTemplateKey(value, fallback = "standard-sipoc") {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "default") return "standard-sipoc";
  if (raw === "docx-style-preview" || raw === "template4" || raw === "onlyoffice") return OFFICE_DOCX_TEMPLATE_KEY;
  if (TEMPLATE_KEYS.includes(raw)) return raw;
  return fallback;
}

function isOfficeDocxDocument(doc) {
  const templateKey = normalizeTemplateKey(doc?.templateKey, "");
  return templateKey === OFFICE_DOCX_TEMPLATE_KEY || String(doc?.source || "").trim().toLowerCase() === "onlyoffice";
}

function normalizeDocument(raw = {}, fallbackUser = null) {
  const owner = String(raw.owner || fallbackUser?.username || "").trim();
  const department = String(raw.department || fallbackUser?.department || "").trim();
  return {
    id: sanitizeId(raw.id || raw.docNo || raw.title || owner || Date.now()),
    title: String(raw.title || raw.docNo || raw.id || "Untitled Document").trim(),
    docNo: String(raw.docNo || "").trim(),
    version: Number(raw.version || 1),
    saveVersion: Number(raw.saveVersion || 1),
    createdAt: raw.createdAt || "",
    updatedAt: raw.updatedAt || "",
    updatedBy: String(raw.updatedBy || owner).trim(),
    owner,
    department,
    access: normalizeAccess(raw.access),
    workflow: normalizeWorkflow(raw.workflow, fallbackUser),
    templateKey: normalizeTemplateKey(raw.templateKey, "standard-sipoc"),
    html: String(raw.html || ""),
    source: String(raw.source || (normalizeTemplateKey(raw.templateKey, "") === OFFICE_DOCX_TEMPLATE_KEY ? "onlyoffice" : "editor")),
    revisionSource: normalizeRevisionSource(raw.revisionSource || raw.revisionOf),
    revision: normalizeRevision(raw.revision, raw.saveVersion || 0),
    checksum: String(raw.checksum || "").trim(),
  };
}

function buildDeptStatsFromStore(deptStore = {}) {
  const arch = Array.isArray(deptStore.arch) ? deptStore.arch : [];
  const stats = {
    modules: 0,
    flows: 0,
    sipoc: 0,
    drafting: 0,
    final: 0,
    published: 0,
    l1: 0,
    l2: 0,
    l3: 0,
    l4: 0,
    todo: 0,
    dcc: 0,
  };

  const countDcc = (node) => {
    const packages = Array.isArray(node?.dccFiles) ? node.dccFiles : [];
    return packages.reduce((sum, pkg) => {
      const main = Array.isArray(pkg?.mainFiles) ? pkg.mainFiles.length : 0;
      const attachments = Array.isArray(pkg?.attachments) ? pkg.attachments.length : 0;
      return sum + main + attachments;
    }, node?.pdf && (node.pdf.fileId || node.pdf.data) ? 1 : 0);
  };

  arch.forEach((m) => {
    stats.modules += 1;
    if (m.level === "L1") stats.l1 += 1;
    else if (m.level === "L2") stats.l2 += 1;
    else if (m.level === "L3") stats.l3 += 1;
    else if (m.level === "L4") stats.l4 += 1;
    stats.dcc += countDcc(m);

    (Array.isArray(m.subs) ? m.subs : []).forEach((s) => {
      stats.flows += 1;
      if (s.level === "L1") stats.l1 += 1;
      else if (s.level === "L2") stats.l2 += 1;
      else if (s.level === "L3") stats.l3 += 1;
      else if (s.level === "L4") stats.l4 += 1;

      const hasSipoc = s.sipoc && Array.isArray(s.sipoc.steps) && s.sipoc.steps.some((step) => step.p && String(step.p).trim());
      if (hasSipoc) stats.sipoc += 1;
      if (s.status === "梳理中" || s.status === "已定稿" || s.status === "已发布") stats.drafting += 1;
      if (s.status === "已定稿" || s.status === "已发布") stats.final += 1;
      if (s.status === "已发布") stats.published += 1;
      if (Array.isArray(s.todos)) stats.todo += s.todos.filter((t) => !t.done).length;
      stats.dcc += countDcc(s);
    });
  });

  return stats;
}

function parseSpecialBoardDateString(value) {
  if (!value) return "";
  const raw = String(value || "").trim();
  if (!raw) return "";
  const direct = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (direct) {
    return `${direct[1]}-${String(direct[2]).padStart(2, "0")}-${String(direct[3]).padStart(2, "0")}`;
  }
  const embedded = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (embedded) {
    return `${embedded[1]}-${String(embedded[2]).padStart(2, "0")}-${String(embedded[3]).padStart(2, "0")}`;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function dateStringToUtcDate(dateStr) {
  const match = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function formatUtcDateString(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function getWeekRangeFromDateString(dateStr) {
  const date = dateStringToUtcDate(dateStr);
  if (!date) return null;
  const start = new Date(date);
  const day = start.getUTCDay() || 7;
  start.setUTCDate(start.getUTCDate() - day + 1);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return {
    start: formatUtcDateString(start),
    end: formatUtcDateString(end),
    label: `${formatUtcDateString(start)}~${formatUtcDateString(end)}`,
  };
}

function getChinaTodayDateString() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function collectPublishedSpecialBoardRows(arch = [], deptName = "") {
  const rows = [];
  const walk = (node, parents = []) => {
    if (!node || typeof node !== "object") return;
    const label = String(node.l1 || node.l2 || node.name || node.title || "").trim();
    if (String(node.status || "").trim() === "已发布") {
      const date = parseSpecialBoardDateString(
        node.dateFinal || node.datePub || node.releaseActual || node.publishDoneAt || node.releaseDoneAt || node.actFinal || node.actPub
      );
      rows.push({
        id: String(node.id || ""),
        dept: String(node.dept || deptName || "").trim(),
        module: String(parents[parents.length - 1] || node.l1 || "").trim(),
        name: label || "未命名文件",
        level: String(node.level || "").trim(),
        date,
      });
    }
    const nextParents = label ? parents.concat(label) : parents;
    (Array.isArray(node.subs) ? node.subs : []).forEach((child) => walk(child, nextParents));
  };
  (Array.isArray(arch) ? arch : []).forEach((node) => walk(node, []));
  return rows;
}

function buildSpecialBoardPublishedWeeklyStats() {
  const meta = readSpecialBoardMetaFromFile();
  const metaDeptNames = meta && Array.isArray(meta.depts) ? meta.depts : [];
  const fileDeptNames = fs.existsSync(SPECIAL_BOARD_DEPTS_DIR)
    ? fs.readdirSync(SPECIAL_BOARD_DEPTS_DIR).filter((name) => name.endsWith(".json")).map((name) => name.replace(/\.json$/, ""))
    : [];
  const deptNames = sortDepartmentNames([...metaDeptNames, ...fileDeptNames]);
  const today = getChinaTodayDateString();
  const weeks = new Map();
  const noDateFiles = [];
  const futureFiles = [];
  const allFiles = [];

  deptNames.forEach((deptName) => {
    const store = readDeptStoreFromFile(deptName);
    collectPublishedSpecialBoardRows(store?.arch || [], deptName).forEach((file) => {
      allFiles.push(file);
      if (!file.date) {
        noDateFiles.push(file);
        return;
      }
      const week = getWeekRangeFromDateString(file.date);
      if (!week) {
        noDateFiles.push(file);
        return;
      }
      const isFuture = file.date > today;
      if (isFuture) futureFiles.push(file);
      if (!weeks.has(week.label)) {
        weeks.set(week.label, {
          weekStart: week.start,
          weekEnd: week.end,
          weekLabel: week.label,
          count: 0,
          isFuture: false,
          files: [],
        });
      }
      const row = weeks.get(week.label);
      row.count += 1;
      row.isFuture = row.isFuture || isFuture;
      row.files.push(file);
    });
  });

  const rows = Array.from(weeks.values()).sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  rows.forEach((row) => {
    row.files.sort((a, b) => a.date.localeCompare(b.date) || a.dept.localeCompare(b.dept, "zh-Hans-CN") || a.name.localeCompare(b.name, "zh-Hans-CN"));
  });

  return {
    generatedAt: new Date().toISOString(),
    today,
    totalPublished: allFiles.length,
    datedPublished: allFiles.length - noDateFiles.length,
    noDateCount: noDateFiles.length,
    futureCount: futureFiles.length,
    weekCount: rows.length,
    rows,
    noDateFiles: noDateFiles.sort((a, b) => a.dept.localeCompare(b.dept, "zh-Hans-CN") || a.name.localeCompare(b.name, "zh-Hans-CN")),
    futureFiles: futureFiles.sort((a, b) => a.date.localeCompare(b.date) || a.dept.localeCompare(b.dept, "zh-Hans-CN") || a.name.localeCompare(b.name, "zh-Hans-CN")),
  };
}

function sortDepartmentNames(values = []) {
  return Array.from(new Set(Array.from(values || []).map((value) => String(value || "").trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
}

function mergeSpecialDeptOrgFromStores(depts = [], metaDeptOrg = {}) {
  const deptOrg = metaDeptOrg && typeof metaDeptOrg === "object" ? { ...metaDeptOrg } : {};
  sortDepartmentNames(depts).forEach((deptName) => {
    const store = readDeptStoreFromFile(deptName);
    if (store && store.deptOrg && typeof store.deptOrg === "object") {
      Object.assign(deptOrg, store.deptOrg);
    }
  });
  Object.keys(deptOrg).forEach((name) => {
    const info = deptOrg[name] || {};
    const parent = String(info.parent || "").trim();
    const level = Number(info.level || 0);
    if (parent && !deptOrg[parent]) {
      deptOrg[parent] = { level: Math.max(1, level - 1 || 1), parent: "" };
    }
  });
  return deptOrg;
}

function deriveSpecialAccountDepartments(depts = [], deptOrg = {}) {
  const source = sortDepartmentNames(depts);
  const accountDepartments = source.filter((deptName) => {
    const info = deptOrg[deptName] || {};
    return info.businessEnabled !== false;
  });
  return accountDepartments.length ? accountDepartments : source;
}

function collectRelevantDeptOrg(depts = [], deptOrg = {}) {
  const result = {};
  const add = (name) => {
    const key = String(name || "").trim();
    if (!key || result[key]) return;
    const info = deptOrg[key];
    if (info) {
      result[key] = info;
      const parent = String(info.parent || "").trim();
      if (parent) add(parent);
    }
  };
  sortDepartmentNames(depts).forEach(add);
  return result;
}

function isExistingSpecialAccountDepartment(department) {
  const deptName = String(department || "").trim();
  if (!deptName) return false;
  const meta = readSpecialBoardMetaFromFile();
  if (!meta || !Array.isArray(meta.depts) || meta.depts.length === 0) return true;
  const deptOrg = mergeSpecialDeptOrgFromStores(meta.depts, meta.deptOrg);
  return deriveSpecialAccountDepartments(meta.depts, deptOrg).includes(deptName);
}

function buildSpecialBoardMetaPayload(meta, user) {
  const storeMeta = meta || readSpecialBoardMetaFromFile();
  if (!storeMeta) return null;
  const fullDeptOrg = mergeSpecialDeptOrgFromStores(storeMeta.depts, storeMeta.deptOrg);
  const filtered = filterSpecialBoardDataForUser(
    {
      revision: storeMeta.revision,
      updatedAt: storeMeta.updatedAt,
      updatedBy: storeMeta.updatedBy,
      data: { depts: storeMeta.depts, arch: [], plans: [], deptOrg: fullDeptOrg, notes: storeMeta.notes },
    },
    user
  );

  const allowedDepts = Array.isArray(filtered.data?.depts) ? filtered.data.depts : [];
  const allowedDeptOrg = isAdmin(user) || user?.specialBoardViewAll
    ? fullDeptOrg
    : collectRelevantDeptOrg(allowedDepts, fullDeptOrg);
  const deptStats = {};
  for (const deptName of allowedDepts) {
    deptStats[deptName] = buildDeptStatsFromStore(readDeptStoreFromFile(deptName));
  }

  return {
    ok: true,
    revision: storeMeta.revision,
    updatedAt: storeMeta.updatedAt,
    updatedBy: storeMeta.updatedBy,
    depts: allowedDepts,
    deptOrg: allowedDeptOrg,
    accountDepartments: deriveSpecialAccountDepartments(allowedDepts, allowedDeptOrg),
    notes: filtered.data?.notes || {},
    deptStats,
    perDept: true,
  };
}

function finalizeDocument(doc) {
  const normalized = normalizeDocument(doc);
  normalized.revision = normalizeRevision(normalized.revision, normalized.saveVersion || 0);
  normalized.checksum = checksumJson(normalized);
  return normalized;
}

function isAdmin(user) {
  return !!user && user.role === "admin";
}

function isReadOnlyUser(user) {
  return !!user && user.role === "viewer";
}

function isSameDepartment(user, doc) {
  return !!user && !!doc && !!user.department && user.department === doc.department;
}

function resolveDocumentDepartmentForSave(user, existing, body = {}) {
  const requestedDepartment = String(body.department || "").trim();
  const userDepartment = String(user?.department || "").trim();
  const existingDepartment = String(existing?.department || "").trim();

  if (existingDepartment) {
    return { ok: true, department: existingDepartment };
  }

  if (isAdmin(user)) {
    if (!requestedDepartment) {
      return {
        ok: false,
        status: 400,
        error: "管理员新建文件必须填写明确的业务归属部门，不能默认使用管理员账号部门",
      };
    }
    if (!isExistingSpecialAccountDepartment(requestedDepartment)) {
      return {
        ok: false,
        status: 400,
        error: `归属部门「${requestedDepartment}」不在文件专项有效业务部门中，请先在文件专项组织架构中维护后再保存`,
      };
    }
    return { ok: true, department: requestedDepartment };
  }

  if (!userDepartment) {
    return { ok: false, status: 400, error: "当前账号未绑定部门，不能新建文件" };
  }

  if (!isExistingSpecialAccountDepartment(userDepartment)) {
    return {
      ok: false,
      status: 400,
      error: `当前账号部门「${userDepartment}」不在文件专项有效业务部门中，请联系管理员修正账号部门`,
    };
  }

  return { ok: true, department: userDepartment };
}

function canViewDocument(user, doc) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (user.documentViewAll) return true;
  if (doc.owner === user.username) return true;

  const access = normalizeAccess(doc.access);
  if (access.level === "company") return true;
  if (access.editors.includes(user.username) || access.viewers.includes(user.username)) return true;
  if (access.level === "team" && isSameDepartment(user, doc)) return true;
  return false;
}

function canEditDocument(user, rawDoc) {
  const status = normalizeWorkflow(rawDoc.workflow).status;
  if (FROZEN_WORKFLOW_STATUSES.includes(status)) return false;
  if (status === "approved") return isAdmin(user);
  return canManageDocumentContent(user, rawDoc);
}

function canManageDocumentContent(user, rawDoc) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (isReadOnlyUser(user)) return false;

  const doc = normalizeDocument(rawDoc);
  if (doc.owner === user.username) return true;

  const access = normalizeAccess(doc.access);
  if (access.editors.includes(user.username)) return true;
  if (access.level === "team" && user.role === "editor" && isSameDepartment(user, doc)) return true;
  return false;
}

function canDeleteDocument(user, rawDoc) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (isReadOnlyUser(user)) return false;
  const doc = normalizeDocument(rawDoc);
  return doc.owner === user.username && ["draft", "returned"].includes(doc.workflow.status);
}

function canSubmitDocument(user, rawDoc) {
  if (!user) return false;
  const doc = normalizeDocument(rawDoc);
  return canEditDocument(user, doc) && ["draft", "returned"].includes(doc.workflow.status);
}

function canReviewDocument(user, rawDoc) {
  if (!isAdmin(user)) return false;
  const doc = normalizeDocument(rawDoc);
  return doc.workflow.status === "submitted";
}

function canReturnApprovedDocument(user, rawDoc) {
  if (!isAdmin(user)) return false;
  const doc = normalizeDocument(rawDoc);
  return ["approved", "countersigning"].includes(doc.workflow.status);
}

function canStartCountersign(user, doc) {
  return doc.workflow?.status === "approved" && (isAdmin(user) || (user && !isReadOnlyUser(user) && doc.owner === user.username));
}

function canIssueDocument(user, doc) {
  return isAdmin(user) && doc.workflow?.status === "countersigning";
}

function canStartDocumentRevision(user, rawDoc) {
  if (!user) return false;
  const doc = normalizeDocument(rawDoc);
  if (doc.workflow.status !== "issued") return false;
  if (isOfficeDocxDocument(doc)) return false;
  return canViewDocument(user, doc) && canManageDocumentContent(user, doc);
}

function toDocumentListItem(doc, currentUser, stat, ledgerStore = null) {
  const revision = normalizeRevision(doc.revision, doc.saveVersion || 0);
  const ledgerBinding = isAdmin(currentUser)
    ? buildDocumentLedgerBinding(doc, currentUser, ledgerStore)
    : {
        eligible: APPROVED_WORKFLOW_STATUSES.includes(normalizeWorkflow(doc?.workflow).status),
        canImport: false,
      };
  return {
    id: doc.id,
    title: doc.title || doc.docNo || doc.id,
    docNo: doc.docNo || "",
    createdAt: doc.createdAt || "",
    updatedAt: doc.updatedAt || stat?.mtime?.toISOString?.() || "",
    updatedBy: doc.updatedBy || doc.owner || "",
    owner: doc.owner || "",
    department: doc.department || "",
    version: doc.version || 1,
    saveVersion: doc.saveVersion || 1,
    revision,
    checksum: doc.checksum || checksumJson({ ...doc, revision }),
    templateKey: normalizeTemplateKey(doc.templateKey, "standard-sipoc"),
    source: doc.source || "editor",
    editorType: isOfficeDocxDocument(doc) ? "onlyoffice" : "html",
    revisionSource: normalizeRevisionSource(doc.revisionSource || doc.revisionOf),
    access: normalizeAccess(doc.access),
    workflow: normalizeWorkflow(doc.workflow),
    canEdit: canEditDocument(currentUser, doc),
    canDelete: canDeleteDocument(currentUser, doc),
    canSubmit: canSubmitDocument(currentUser, doc),
    canReview: canReviewDocument(currentUser, doc),
    canReturnApproved: canReturnApprovedDocument(currentUser, doc),
    canStartCountersign: canStartCountersign(currentUser, doc),
    canIssue: canIssueDocument(currentUser, doc),
    canStartRevision: canStartDocumentRevision(currentUser, doc),
    ledgerBinding,
  };
}

function buildDocumentMeta(doc) {
  const revision = normalizeRevision(doc.revision, doc.saveVersion || 0);
  return {
    id: doc.id,
    title: doc.title || doc.docNo || doc.id,
    docNo: doc.docNo || "",
    version: Number(doc.version || 1),
    saveVersion: Number(doc.saveVersion || 1),
    revision,
    checksum: doc.checksum || checksumJson({ ...doc, revision }),
    createdAt: doc.createdAt || "",
    updatedAt: doc.updatedAt || "",
    updatedBy: doc.updatedBy || doc.owner || "",
    owner: doc.owner || "",
    department: doc.department || "",
    access: normalizeAccess(doc.access),
    workflow: normalizeWorkflow(doc.workflow),
    templateKey: normalizeTemplateKey(doc.templateKey, "standard-sipoc"),
    source: doc.source || "editor",
    editorType: isOfficeDocxDocument(doc) ? "onlyoffice" : "html",
    revisionSource: normalizeRevisionSource(doc.revisionSource || doc.revisionOf),
  };
}

function writeDocumentMeta(doc) {
  const meta = buildDocumentMeta(doc);
  writeJsonAtomic(metadataPath(doc.id), meta);
  docMetaCache.set(doc.id, meta);
}

function warmDocMetaCache() {
  docMetaCacheReady = false;
  docMetaCache.clear();
  if (!fs.existsSync(METADATA_DIR) || !fs.existsSync(DOCUMENTS_DIR)) {
    docMetaCacheReady = true;
    return;
  }
  const metaFiles = fs.readdirSync(METADATA_DIR).filter((f) => f.endsWith(".json"));
  for (const f of metaFiles) {
    const id = path.basename(f, ".json");
    if (!fs.existsSync(documentPath(id))) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(METADATA_DIR, f), "utf8"));
      if (raw && raw.id && raw.checksum) {
        docMetaCache.set(id, raw);
        // Older indexes have valid permissions but may lack the original creation date.
        if (!Object.hasOwn(raw, "createdAt")) {
          const source = JSON.parse(fs.readFileSync(documentPath(id), "utf8"));
          raw.createdAt = typeof source?.createdAt === "string" ? source.createdAt : "";
        }
      } else {
        const fullDoc = normalizeDocument(JSON.parse(fs.readFileSync(documentPath(id), "utf8")));
        const meta = buildDocumentMeta(fullDoc);
        writeJsonAtomic(path.join(METADATA_DIR, f), meta);
        docMetaCache.set(id, meta);
      }
    } catch (_) {}
  }
  // Catch any documents that have no metadata file yet
  const docFiles = fs.readdirSync(DOCUMENTS_DIR).filter((f) => f.endsWith(".json"));
  for (const f of docFiles) {
    const id = path.basename(f, ".json");
    if (docMetaCache.has(id)) continue;
    try {
      const fullDoc = normalizeDocument(JSON.parse(fs.readFileSync(documentPath(id), "utf8")));
      const meta = buildDocumentMeta(fullDoc);
      writeJsonAtomic(metadataPath(id), meta);
      docMetaCache.set(id, meta);
    } catch (_) {}
  }
  docMetaCacheReady = true;
  console.log(`[Cache] Document metadata warmed: ${docMetaCache.size} entries`);
}

function listStoredDocuments(currentUser, { storedDatesOnly = false, readOnly = false } = {}) {
  let ledgerStore = null;
  if (isAdmin(currentUser)) {
    try {
      ledgerStore = readAdminLedgerOverrideStore();
    } catch (_) {}
  }
  // Fast path: serve from in-memory cache (sub-millisecond, no disk IO)
  if (docMetaCacheReady && docMetaCache.size > 0) {
    return Array.from(docMetaCache.values())
      .filter((doc) => canViewDocument(currentUser, doc))
      .map((doc) => toDocumentListItem(doc, currentUser, null, ledgerStore))
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }

  // Fallback: full disk scan (runs before cache is warm or on empty data dir)
  const docFiles = fs.readdirSync(DOCUMENTS_DIR).filter((name) => name.endsWith(".json"));
  const metadataFiles = fs.readdirSync(METADATA_DIR).filter((name) => name.endsWith(".json"));
  const idSet = new Set();

  docFiles.forEach((name) => idSet.add(path.basename(name, ".json")));
  metadataFiles.forEach((name) => idSet.add(path.basename(name, ".json")));

  return Array.from(idSet)
    .map((id) => {
      const filePath = documentPath(id);
      const metaPath = metadataPath(id);
      const hasDoc = fs.existsSync(filePath);
      const hasMeta = fs.existsSync(metaPath);

      if (!hasDoc) {
        if (hasMeta && !readOnly) {
          try { fs.unlinkSync(metaPath); } catch (_) {}
        }
        return null;
      }

      try {
        let doc = null;
        if (hasMeta) {
          try {
            doc = normalizeDocument(JSON.parse(fs.readFileSync(metaPath, "utf8")));
          } catch (_) {
            doc = null;
          }
        }

        if (!doc || !doc.revision || !doc.checksum) {
          doc = normalizeDocument(JSON.parse(fs.readFileSync(filePath, "utf8")));
          doc.checksum = doc.checksum || checksumJson(doc);
          if (!readOnly) writeDocumentMeta(doc);
        }

        if (!canViewDocument(currentUser, doc)) return null;
        return toDocumentListItem(doc, currentUser, storedDatesOnly ? null : fs.statSync(filePath), ledgerStore);
      } catch (_) {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

function readDocumentById(id) {
  const filePath = documentPath(id);
  if (!fs.existsSync(filePath)) return null;
  const doc = normalizeDocument(JSON.parse(fs.readFileSync(filePath, "utf8")));
  doc.checksum = doc.checksum || checksumJson(doc);
  return doc;
}

function resolveDocumentId(input) {
  const candidate = sanitizeId(input);
  if (fs.existsSync(documentPath(candidate))) return candidate;
  if (!fs.existsSync(DOCUMENTS_DIR)) return candidate;

  const needleRaw = String(input || "").trim().toLowerCase();
  const files = fs.readdirSync(DOCUMENTS_DIR).filter((name) => name.endsWith(".json"));
  for (const name of files) {
    const filePath = path.join(DOCUMENTS_DIR, name);
    try {
      const doc = normalizeDocument(JSON.parse(fs.readFileSync(filePath, "utf8")));
      const keys = [doc.id, doc.docNo, doc.title].filter(Boolean).map((v) => String(v).trim());
      if (keys.some((v) => sanitizeId(v) === candidate)) return sanitizeId(doc.id);
      if (needleRaw && keys.some((v) => v.toLowerCase() === needleRaw)) return sanitizeId(doc.id);
    } catch (_) {
    }
  }

  return candidate;
}

function writeDocument(doc) {
  const payload = finalizeDocument(doc);
  writeJsonAtomic(documentPath(payload.id), payload);
  return payload;
}

function syncDepartmentForUserDocuments(username, oldDepartment, newDepartment, actor = "system") {
  const userKey = String(username || "").trim();
  if (!userKey || !newDepartment) return 0;
  const oldDept = String(oldDepartment || "").trim();
  const docFiles = fs.readdirSync(DOCUMENTS_DIR).filter((name) => name.endsWith(".json"));
  let changed = 0;

  for (const name of docFiles) {
    const filePath = path.join(DOCUMENTS_DIR, name);
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const doc = normalizeDocument(raw);
      if (doc.owner !== userKey && doc.updatedBy !== userKey) continue;
      if (oldDept && String(doc.department || "").trim() !== oldDept) continue;
      if (String(doc.department || "").trim() === newDepartment) continue;

      doc.department = newDepartment;
      doc.updatedAt = new Date().toISOString();
      doc.updatedBy = actor || doc.updatedBy || userKey;
      const saved = writeDocument(doc);
      writeDocumentMeta(saved);
      writeDocumentSnapshot(saved, "dept-sync");
      changed += 1;
    } catch (_) {
    }
  }

  return changed;
}

function syncDepartmentForAllDocuments(oldDepartment, newDepartment, actor = "system") {
  const oldDept = String(oldDepartment || "").trim();
  if (!oldDept || !newDepartment || oldDept === newDepartment) return 0;
  const docFiles = fs.readdirSync(DOCUMENTS_DIR).filter((name) => name.endsWith(".json"));
  let changed = 0;

  for (const name of docFiles) {
    const filePath = path.join(DOCUMENTS_DIR, name);
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const doc = normalizeDocument(raw);
      if (String(doc.department || "").trim() !== oldDept) continue;

      doc.department = newDepartment;
      doc.updatedAt = new Date().toISOString();
      doc.updatedBy = actor || doc.updatedBy || "system";
      const saved = writeDocument(doc);
      writeDocumentMeta(saved);
      writeDocumentSnapshot(saved, "dept-sync");
      changed += 1;
    } catch (_) {
    }
  }

  return changed;
}

function writeDocumentSnapshot(doc, action = "save") {
  const dir = historyDir(doc.id);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `v${String(doc.saveVersion || 1).padStart(3, "0")}-${action}-${stamp}.json`;
  fs.writeFileSync(path.join(dir, fileName), JSON.stringify(doc, null, 2), "utf8");
}

function listDocumentVersions(id, { activityStamp = false } = {}) {
  const dir = historyDir(id);
  if (!fs.existsSync(dir)) return [];

  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const fullPath = path.join(dir, name);
      const stat = fs.statSync(fullPath);
      const match = name.match(/^v(\d+)-(.+)-(\d{4}-\d{2}-\d{2}T.+)\.json$/);
      return {
        file: name,
        version: match ? Number(match[1]) : 0,
        action: match ? match[2] : "save",
        createdAt: stat.mtime.toISOString(),
        ...(activityStamp ? {
          stamp: [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":"),
          recordedAt: match?.[3]?.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, "T$1:$2:$3.$4Z") || "",
        } : {}),
      };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function readDocumentVersionSnapshot(id, fileName, { rawEvidence = false } = {}) {
  const dir = historyDir(id);
  if (!fs.existsSync(dir)) return null;
  const safeName = path.basename(String(fileName || "").trim());
  if (!safeName || !safeName.endsWith(".json")) return null;
  const fullPath = path.join(dir, safeName);
  if (!fullPath.startsWith(path.resolve(dir)) || !fs.existsSync(fullPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    return rawEvidence ? raw : normalizeDocument(raw);
  } catch (_) {
    return null;
  }
}

function removeDocumentHistory(id) {
  const dir = historyDir(id);
  if (!fs.existsSync(dir)) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (_) {
  }
}

function ensureDocumentHasHistorySnapshot(doc) {
  const versions = listDocumentVersions(doc.id);
  if (versions.length > 0) return versions;
  writeDocumentSnapshot(doc, "save");
  return listDocumentVersions(doc.id);
}

const PORTAL_ACTIVITY_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function portalActivityDateStamp(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(
    PORTAL_ACTIVITY_DATE_FORMATTER.formatToParts(date).map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function normalizePortalActivityDate(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const date = new Date(`${text}T00:00:00+08:00`);
  return !Number.isNaN(date.getTime()) && portalActivityDateStamp(date) === text ? text : "";
}

const { timestamp: activityTimestamp, activityEvidence, documentTimeline, officeDraftEvidence, publicCycle } = require("./portal-document-activity");
const activitySnapshotCache = new Map();
const ACTIVITY_SNAPSHOT_LIMIT = 20000;

function readActivityEvidence(id, version) {
  const key = JSON.stringify([id, version.file]);
  let entry = activitySnapshotCache.get(key);
  if (!entry || entry.stamp !== version.stamp) {
    const snapshot = readDocumentVersionSnapshot(id, version.file, { rawEvidence: true });
    if (!snapshot || snapshot.id !== id) return { events: [], updatedAt: "" };
    entry = { stamp: version.stamp, events: activityEvidence(snapshot, version.action, version.recordedAt),
      updatedAt: activityTimestamp(snapshot.updatedAt) };
  }
  // Retain only compact workflow projections, never full document HTML.
  activitySnapshotCache.delete(key);
  activitySnapshotCache.set(key, entry);
  if (activitySnapshotCache.size > ACTIVITY_SNAPSHOT_LIMIT) {
    activitySnapshotCache.delete(activitySnapshotCache.keys().next().value);
  }
  return entry;
}

function normalizePortalDepartmentFilters(value) {
  const raw = Array.isArray(value) ? value : [value];
  return Array.from(new Set(raw.flatMap((item) => String(item || "").split(","))
    .map((item) => item.trim())
    .filter(Boolean)));
}

function storedDocumentTimeline(doc, versions, officeRecord) {
  const history = versions.map(version => readActivityEvidence(doc.id, version));
  const nodes = history.map(snapshot => snapshot.events);
  const updates = new Set([activityTimestamp(doc.updatedAt), ...history.map(snapshot => snapshot.updatedAt)]);
  if (officeRecord) {
    nodes.push(officeDraftEvidence(officeRecord));
    for (const version of officeRecord.versions || []) updates.add(activityTimestamp(version.savedAt));
  }
  updates.delete("");
  return { ...documentTimeline(doc, nodes, updates), updates };
}

function inDocumentInbox(user, doc) {
  if (isAdmin(user)) return doc.canReview || doc.canStartCountersign || doc.canIssue;
  if (isReadOnlyUser(user)) return doc.workflow.status === "issued";
  return doc.canSubmit || doc.canStartCountersign;
}

function portalActorNames(cycles) {
  const wanted = new Set();
  for (const cycle of cycles) {
    for (const event of cycle.events || []) {
      if (event.actor) wanted.add(String(event.actor).trim());
    }
  }
  const names = Object.create(null);
  if (wanted.size) {
    for (const record of readUsers({ readOnly: true })) {
      if (wanted.has(record.username) && record.displayName) names[record.username] = record.displayName;
    }
  }
  return names;
}

function buildPortalActivitySummary(user, startDate, endDate, departmentFilters = [], scope = "") {
  const allVisibleItems = listStoredDocuments(user, { storedDatesOnly: true });
  const availableDepartments = Array.from(new Set(allVisibleItems.map((item) => String(item.department || "未分配部门").trim() || "未分配部门")))
    .sort((a, b) => a.localeCompare(b, "zh-CN"));
  const filters = normalizePortalDepartmentFilters(departmentFilters);
  const requestedDepartments = filters.filter(department => availableDepartments.includes(department));
  const filterDepartment = scope ? filters.length > 0 : requestedDepartments.length > 0;
  const visibleItems = allVisibleItems.filter(item =>
    (!filterDepartment || requestedDepartments.includes(String(item.department || "未分配部门").trim()))
    && (scope !== "inbox" || inDocumentInbox(user, item)));
  const officeIndex = visibleItems.some(isOfficeDocxDocument) ? readDocxIndex().items : [];
  const officeRecords = new Map((Array.isArray(officeIndex) ? officeIndex : []).map(record => [record.id, record]));
  const inRange = at => {
    if (!startDate || scope === "inbox") return true;
    const stamp = portalActivityDateStamp(at);
    return stamp >= startDate && stamp <= endDate;
  };
  const actor = String(user?.username || "").trim().toLowerCase();
  const rows = new Map();
  const cycles = [];
  const events = { drafted: [], submitted: [], reviewed: [], returned: [], approved: [], countersigning: [], issued: [] };

  const ensureRow = (department) => {
    const name = String(department || "未分配部门").trim() || "未分配部门";
    if (!rows.has(name)) {
      rows.set(name, { department: name, drafted: 0, submitted: 0, reviewed: 0, returned: 0, approved: 0, countersigning: 0, issued: 0 });
    }
    return rows.get(name);
  };

  for (const doc of visibleItems) {
    const versions = listDocumentVersions(doc.id, { activityStamp: true });
    const lifecycle = storedDocumentTimeline(doc, versions, officeRecords.get(doc.id));
    const timeline = lifecycle.timeline;
    let lastMatchingAt = "";
    if (scope) {
      for (const at of [...lifecycle.updates, ...timeline.map(event => event.at)]) {
        if (at > lastMatchingAt && inRange(at)) lastMatchingAt = at;
      }
      if (lastMatchingAt || !startDate || scope === "inbox") {
        cycles.push({ lastMatchingAt, cycle: publicCycle(doc, lifecycle, true) });
      }
      continue;
    }
    const department = String(doc.department || "").trim() || "未分配部门";
    const identity = { id: doc.id, title: doc.title || doc.id, docNo: doc.docNo || "", department };
    for (const event of timeline) {
      if (!inRange(event.at)) continue;
      if (event.at > lastMatchingAt) lastMatchingAt = event.at;
      const isReview = event.type === "returned" || event.type === "approved";
      const actors = [...event.actors];
      const author = isReview ? actors.find(name => name.toLowerCase() === actor) : actors[0];
      if (isReview && !author) continue;
      const row = ensureRow(department);
      const detail = { ...identity, at: event.at, actor: author || "" };
      for (const category of isReview ? ["reviewed", event.type] : [event.type]) {
        row[category] += 1;
        events[category].push(detail);
      }
    }
    if (lastMatchingAt) cycles.push({ lastMatchingAt, cycle: publicCycle(doc, lifecycle, false) });
  }

  cycles.sort((a, b) => b.lastMatchingAt.localeCompare(a.lastMatchingAt)
    || a.cycle.title.localeCompare(b.cycle.title, "zh-CN") || a.cycle.id.localeCompare(b.cycle.id));
  const fileCycles = cycles.map(entry => entry.cycle);
  if (scope) return { scope, startDate, endDate, availableDepartments, departments: requestedDepartments, cycles: fileCycles };

  const items = Array.from(rows.values())
    .filter((row) => row.drafted || row.submitted || row.reviewed || row.returned || row.approved || row.countersigning || row.issued)
    .sort((a, b) => b.drafted + b.submitted + b.reviewed - (a.drafted + a.submitted + a.reviewed) || a.department.localeCompare(b.department, "zh-CN"));
  const totals = items.reduce((sum, row) => {
    Object.keys(sum).forEach((key) => { sum[key] += row[key]; });
    return sum;
  }, { drafted: 0, submitted: 0, reviewed: 0, returned: 0, approved: 0, countersigning: 0, issued: 0 });

  Object.values(events).forEach((entries) => entries.sort((a, b) => String(b.at).localeCompare(String(a.at)) || a.title.localeCompare(b.title, "zh-CN")));
  return {
    startDate,
    endDate,
    actor: user.username,
    department: requestedDepartments.length === 1 ? requestedDepartments[0] : "",
    departments: requestedDepartments,
    availableDepartments,
    items,
    totals,
    events,
    cycles: fileCycles,
  };
}

// Portal messages built from document workflow events (read-only).
// Relevant events: files submitted for my review (reviewers only), and results
// (returned / approved) for my own files or my department's files. My own
// actions are skipped. Last 30 days, newest first, at most 50.
const PORTAL_NOTIFICATION_DAYS = 30;
const PORTAL_NOTIFICATION_LIMIT = 50;
function buildPortalNotifications(user, now = Date.now(), personalOnly = false) {
  const me = String(user?.username || "").trim().toLowerCase();
  const cutoff = new Date(now - PORTAL_NOTIFICATION_DAYS * 86400000).toISOString();
  const until = new Date(now).toISOString();
  const reviewer = isAdmin(user);
  const documents = listStoredDocuments(user, { storedDatesOnly: true, readOnly: true });
  const officeIndex = documents.some(isOfficeDocxDocument) ? readDocxIndex().items : [];
  const officeRecords = new Map((Array.isArray(officeIndex) ? officeIndex : []).map(record => [record.id, record]));
  const names = new Map(readUsers({ readOnly: true }).map(record => [record.username, record.displayName || record.username]));
  const items = [];
  for (const doc of documents) {
    const mine = String(doc.owner || "").trim().toLowerCase() === me;
    const sameDepartment = isSameDepartment(user, doc);
    if (!reviewer && !mine && !sameDepartment) continue;
    const versions = listDocumentVersions(doc.id, { activityStamp: true });
    const { timeline } = storedDocumentTimeline(doc, versions, officeRecords.get(doc.id));
    for (const event of timeline) {
      if (!["submitted", "returned", "approved", "countersigning", "issued"].includes(event.type) || !event.at || event.at < cutoff || event.at > until) continue;
      const forReviewer = event.type === "submitted" || event.type === "countersigning";
      const delivered = forReviewer ? reviewer : mine;
      if (!delivered && (personalOnly || forReviewer || !sameDepartment)) continue;
      const actor = [...event.actors][0] || "";
      if (actor && actor.toLowerCase() === me) continue;
      const title = String(doc.title || doc.id);
      const actorName = actor ? names.get(actor) || actor : "";
      const department = String(doc.department || "").trim() || "未分配部门";
      const note = typeof event.note === "string" ? event.note.trim().slice(0, 1000) : "";
      const editorPath = isOfficeDocxDocument(doc) ? "/sop/docx-editor.html" : "/sop/editor-v34.html";
      const params = new URLSearchParams({ doc: doc.id });
      if (event.type !== "submitted" && event.type !== "returned") params.set("mode", "view");
      const by = actorName || "流程";
      const copy = {
        submitted: [`待审核：${title}`, `${by} 提交审核`, `《${title}》已由 ${by} 提交审核，请在文件中心完成审核。`],
        returned: [`文件被退回：${title}`, `${by} 退回了文件`, `《${title}》被 ${by} 退回，请根据处理意见修改后重新提交。`],
        approved: [`文件已批准：${title}`, `${by} 批准了文件`, `《${title}》已由 ${by} 批准。`],
        countersigning: [`会签中：${title}`, `${by} 登记了 OA 会签`, `《${title}》已登记会签。OA 会签完成后，由体系工程师确认发行。`],
        issued: [`文件已发行：${title}`, `${by} 确认发行`, `《${title}》已由 ${by} 确认发行。`],
      }[event.type];
      const version = Number(doc.saveVersion || doc.version || 1);
      items.push({
        id: `${event.type}:${doc.id}:${event.at}`,
        ...(delivered ? { recipientUserId: user.username } : {}),
        title: copy[0],
        body: `${copy[1]} · ${department}`,
        time: event.at,
        read: false,
        url: `${editorPath}?${params}`,
        content: copy[2],
        fields: [
          { label: "文件编号", value: doc.docNo || "未编号" },
          { label: "当前版本", value: `V${String(Number.isFinite(version) && version > 0 ? version : 1).padStart(2, "0")}` },
          { label: "部门", value: department },
          { label: "处理人", value: actorName },
          { label: ["countersigning", "issued"].includes(event.type) ? "OA 会签单号" : "处理意见", value: note },
        ].filter(field => field.value),
      });
    }
  }
  items.sort((a, b) => b.time.localeCompare(a.time) || a.id.localeCompare(b.id));
  return personalOnly ? items : items.slice(0, PORTAL_NOTIFICATION_LIMIT);
}

function trimPortalMessageText(value, maxLength = 2000) {
  return String(value || "").replace(/\r\n?/g, "\n").trim().slice(0, maxLength);
}

function normalizePortalMessageVisibility(value = {}) {
  const type = ["departments", "users"].includes(value?.type) ? value.type : "all";
  const departments = Array.from(new Set((Array.isArray(value?.departments) ? value.departments : [])
    .map((item) => String(item || "").trim()).filter(Boolean))).slice(0, 100);
  const users = Array.from(new Set((Array.isArray(value?.users) ? value.users : [])
    .map((item) => String(item || "").trim()).filter(Boolean))).slice(0, 100);
  if (type === "departments" && departments.length) return { type, departments, users: [] };
  if (type === "users" && users.length) return { type, departments: [], users };
  return { type: "all", departments: [], users: [] };
}

function normalizePortalMessages(value) {
  return (Array.isArray(value) ? value : []).map((item) => ({
    id: String(item?.id || ""),
    text: trimPortalMessageText(item?.text),
    emoji: trimPortalMessageText(item?.emoji, 12),
    author: String(item?.author || ""),
    authorName: String(item?.authorName || item?.author || ""),
    createdAt: String(item?.createdAt || ""),
    visibility: normalizePortalMessageVisibility(item?.visibility),
    likes: Array.from(new Set((Array.isArray(item?.likes) ? item.likes : []).map((name) => String(name || "").trim()).filter(Boolean))),
    replies: (Array.isArray(item?.replies) ? item.replies : []).map((reply) => ({
      id: String(reply?.id || ""),
      text: trimPortalMessageText(reply?.text, 1000),
      emoji: trimPortalMessageText(reply?.emoji, 12),
      author: String(reply?.author || ""),
      authorName: String(reply?.authorName || reply?.author || ""),
      createdAt: String(reply?.createdAt || ""),
    })).filter((reply) => reply.id && reply.text),
  })).filter((item) => item.id && item.text);
}

function readPortalMessages() {
  if (!fs.existsSync(PORTAL_MESSAGES_FILE)) return [];
  try { return normalizePortalMessages(JSON.parse(fs.readFileSync(PORTAL_MESSAGES_FILE, "utf8"))); }
  catch (_) { return []; }
}

function savePortalMessages(items) {
  writeJsonAtomic(PORTAL_MESSAGES_FILE, normalizePortalMessages(items).slice(-500));
}

function canViewPortalMessage(user, message) {
  if (!user || !message) return false;
  return isAdmin(user) || message.author === user.username;
}

function portalMessagePayload(message, user) {
  return {
    ...message,
    likeCount: message.likes.length,
    liked: message.likes.includes(user.username),
    canDelete: isAdmin(user) || message.author === user.username,
    replies: message.replies.map((reply) => ({
      ...reply,
      canDelete: isAdmin(user) || reply.author === user.username,
    })),
  };
}

function getPortalMessageUser(req, res) {
  const sessionUser = getUserFromSession(req);
  if (sessionUser) return sessionUser;
  return getPortalUser(req, res);
}

function buildDocumentPayload(doc, user) {
  return {
    ...doc,
    access: normalizeAccess(doc.access),
    workflow: normalizeWorkflow(doc.workflow),
    revisionSource: normalizeRevisionSource(doc.revisionSource || doc.revisionOf),
    canEdit: canEditDocument(user, doc),
    canDelete: canDeleteDocument(user, doc),
    canSubmit: canSubmitDocument(user, doc),
    canReview: canReviewDocument(user, doc),
    canReturnApproved: canReturnApprovedDocument(user, doc),
    canStartCountersign: canStartCountersign(user, doc),
    canIssue: canIssueDocument(user, doc),
    canStartRevision: canStartDocumentRevision(user, doc),
    currentUser: publicUser(user),
  };
}

function trimEditorDraftText(value, max = 200) {
  return String(value || "").trim().slice(0, max);
}

function createEditorDraftId(raw = {}) {
  const basis = trimEditorDraftText(raw.docNo || raw.title || raw.docId || "untitled", 80);
  const branch = trimEditorDraftText(raw.branch || "主线", 32);
  const seed = `draft-${basis}-${branch}-${Date.now().toString(36)}`;
  const base = (sanitizeId(seed).slice(0, 120).replace(/-+$/g, "") || "draft");
  let id = `${base}-${crypto.randomBytes(4).toString("hex")}`;
  while (fs.existsSync(editorDraftPath(id))) {
    id = `${base}-${crypto.randomBytes(4).toString("hex")}`;
  }
  return id;
}

function normalizeEditorDraftRecord(raw = {}, user = null, existing = null) {
  const now = new Date().toISOString();
  const html = String(raw.html ?? existing?.html ?? "");
  const title = trimEditorDraftText(raw.title || existing?.title || raw.docNo || "SOP草稿", 200);
  const docNo = trimEditorDraftText(raw.docNo || existing?.docNo || "", 120);
  const sourceDocId = trimEditorDraftText(raw.docId || raw.sourceDocId || existing?.docId || "", 160);
  const owner = trimEditorDraftText(existing?.owner || user?.username || raw.owner || "", 80);
  return {
    id: sanitizeId(existing?.id || raw.id || createEditorDraftId(raw)),
    docId: sourceDocId ? sanitizeId(sourceDocId) : "",
    docNo,
    title,
    branch: trimEditorDraftText(raw.branch || existing?.branch || "主线", 32),
    draftRevision: Number(raw.draftRevision || raw.revision || existing?.draftRevision || 0) || 0,
    templateVersion: Number(raw.templateVersion || raw.version || existing?.templateVersion || 0) || 0,
    templateKey: normalizeTemplateKey(raw.templateKey, existing?.templateKey || "standard-sipoc"),
    html,
    localKey: trimEditorDraftText(raw.localKey || existing?.localKey || "", 260),
    owner,
    ownerName: trimEditorDraftText(existing?.ownerName || user?.displayName || user?.username || raw.ownerName || owner, 120),
    department: trimEditorDraftText(existing?.department || user?.department || raw.department || "", 120),
    createdAt: existing?.createdAt || raw.createdAt || now,
    createdBy: existing?.createdBy || raw.createdBy || owner,
    updatedAt: user ? now : (existing?.updatedAt || raw.updatedAt || now),
    updatedBy: trimEditorDraftText(user?.username || existing?.updatedBy || raw.updatedBy || owner, 80),
    source: "editor-draft",
  };
}

function toEditorDraftListItem(draft) {
  return {
    id: draft.id,
    docId: draft.docId || "",
    docNo: draft.docNo || "",
    title: draft.title || draft.docNo || "SOP草稿",
    branch: draft.branch || "主线",
    draftRevision: Number(draft.draftRevision || 0),
    templateVersion: Number(draft.templateVersion || 0),
    templateKey: normalizeTemplateKey(draft.templateKey, "standard-sipoc"),
    localKey: draft.localKey || "",
    owner: draft.owner || "",
    ownerName: draft.ownerName || draft.owner || "",
    department: draft.department || "",
    createdAt: draft.createdAt || "",
    updatedAt: draft.updatedAt || "",
    updatedBy: draft.updatedBy || "",
    source: "server",
  };
}

function readEditorDraftById(id) {
  const draftId = sanitizeId(id);
  if (!draftId) return null;
  const filePath = editorDraftPath(draftId);
  if (!fs.existsSync(filePath)) return null;
  try {
    return normalizeEditorDraftRecord(JSON.parse(fs.readFileSync(filePath, "utf8")));
  } catch (_) {
    return null;
  }
}

function canViewEditorDraft(user, draft) {
  if (!user || !draft) return false;
  if (isAdmin(user)) return true;
  return draft.owner === user.username;
}

function canModifyEditorDraft(user, draft) {
  return !isReadOnlyUser(user) && canViewEditorDraft(user, draft);
}

function listEditorDrafts(user) {
  if (!fs.existsSync(EDITOR_DRAFTS_DIR)) return [];
  return fs
    .readdirSync(EDITOR_DRAFTS_DIR)
    .filter((name) => name.endsWith(".json"))
    .map((name) => readEditorDraftById(path.basename(name, ".json")))
    .filter((draft) => draft && canViewEditorDraft(user, draft))
    .map(toEditorDraftListItem)
    .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
}

function writeEditorDraft(draft) {
  writeJsonAtomic(editorDraftPath(draft.id), draft);
  return draft;
}

async function handleEditorDraftSave(req, res, user) {
  if (isReadOnlyUser(user)) {
    sendJson(res, 403, { error: "Read-only users cannot save drafts" });
    return;
  }
  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};
  const requestedId = trimEditorDraftText(body.id || "", 160);
  const existing = requestedId ? readEditorDraftById(requestedId) : null;
  if (requestedId && existing && !canModifyEditorDraft(user, existing)) {
    sendJson(res, 403, { error: "No permission to update this draft" });
    return;
  }

  const html = String(body.html || "");
  if (!html.trim()) {
    sendJson(res, 400, { error: "Draft content cannot be empty" });
    return;
  }
  if (Buffer.byteLength(html, "utf8") > MAX_EDITOR_DRAFT_HTML_SIZE) {
    sendJson(res, 413, { error: "Draft content is too large" });
    return;
  }

  const draft = normalizeEditorDraftRecord(body, user, existing);
  writeEditorDraft(draft);
  sendJson(res, existing ? 200 : 201, {
    ok: true,
    draft: toEditorDraftListItem(draft),
  });
}

function handleEditorDraftGet(req, res, user, id) {
  const draft = readEditorDraftById(id);
  if (!draft) {
    sendJson(res, 404, { error: "Draft not found" });
    return;
  }
  if (!canViewEditorDraft(user, draft)) {
    sendJson(res, 403, { error: "No permission to view this draft" });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    draft: {
      ...toEditorDraftListItem(draft),
      html: draft.html || "",
    },
  });
}

function handleEditorDraftDelete(req, res, user, id) {
  const draft = readEditorDraftById(id);
  if (!draft) {
    sendJson(res, 404, { error: "Draft not found" });
    return;
  }
  if (!canModifyEditorDraft(user, draft)) {
    sendJson(res, 403, { error: "No permission to delete this draft" });
    return;
  }
  fs.unlinkSync(editorDraftPath(draft.id));
  sendJson(res, 200, { ok: true, id: draft.id });
}

function normalizeAccessForDocumentSave(user, requestedAccess = {}, existingAccess = null) {
  const normalized = normalizeAccess({ ...existingAccess, ...requestedAccess });
  if (!isAdmin(user) && normalized.level === "company") {
    const existing = existingAccess ? normalizeAccess(existingAccess) : null;
    normalized.level = existing?.level === "company" ? "company" : "team";
  }
  return normalized;
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value) {
  const text = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = text + "=".repeat((4 - (text.length % 4)) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}

function getOnlyOfficeJwtSecret() {
  const envSecret = String(process.env.ONLYOFFICE_JWT_SECRET || "").trim();
  if (envSecret) return envSecret;
  try {
    const existing = fs.readFileSync(ONLYOFFICE_SECRET_FILE, "utf8").trim();
    if (existing) return existing;
  } catch (_) {
    // create below
  }
  const secret = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(ONLYOFFICE_SECRET_FILE), { recursive: true });
  fs.writeFileSync(ONLYOFFICE_SECRET_FILE, `${secret}\n`, { encoding: "utf8", mode: 0o640 });
  return secret;
}

function signJwt(payload, secret) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64")
    .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${header}.${body}.${signature}`;
}

function makeDocxAccessToken(id, purpose, ttlMs) {
  const payload = {
    id: sanitizeId(id),
    purpose: String(purpose || ""),
    exp: Date.now() + Number(ttlMs || 30 * 60 * 1000),
    nonce: crypto.randomBytes(8).toString("hex"),
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", getOnlyOfficeJwtSecret()).update(body).digest("base64")
    .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${body}.${signature}`;
}

function verifyDocxAccessToken(token, id, purpose) {
  const [body, signature] = String(token || "").split(".");
  if (!body || !signature) return false;
  const expected = crypto.createHmac("sha256", getOnlyOfficeJwtSecret()).update(body).digest("base64")
    .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  if (signature.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  try {
    const payload = JSON.parse(base64UrlDecode(body));
    return payload.id === sanitizeId(id) && payload.purpose === purpose && Number(payload.exp || 0) >= Date.now();
  } catch (_) {
    return false;
  }
}

function readDocxIndex() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DOCX_INDEX_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : { items: [] };
  } catch (_) {
    return { items: [] };
  }
}

function writeDocxIndex(index) {
  writeJsonAtomic(DOCX_INDEX_FILE, {
    updatedAt: new Date().toISOString(),
    items: Array.isArray(index?.items) ? index.items : [],
  });
}

function docxDraftPath(id) {
  return path.join(DOCX_DRAFTS_DIR, `${sanitizeId(id)}.docx`);
}

function docxVersionDir(id) {
  return path.join(DOCX_VERSIONS_DIR, sanitizeId(id));
}

function removeDocxStorage(id) {
  const safeId = sanitizeId(id);
  const index = readDocxIndex();
  const items = (Array.isArray(index.items) ? index.items : []).filter((item) => item.id !== safeId);
  writeDocxIndex({ ...index, items });
  try {
    if (fs.existsSync(docxDraftPath(safeId))) fs.unlinkSync(docxDraftPath(safeId));
  } catch (_) {}
  try {
    if (fs.existsSync(docxVersionDir(safeId))) fs.rmSync(docxVersionDir(safeId), { recursive: true, force: true });
  } catch (_) {}
}

function getDocxRecord(id) {
  const safeId = sanitizeId(id);
  return readDocxIndex().items.find((item) => item.id === safeId) || null;
}

function upsertDocxRecord(record) {
  const index = readDocxIndex();
  const items = Array.isArray(index.items) ? index.items : [];
  const safeId = sanitizeId(record.id);
  const existingIndex = items.findIndex((item) => item.id === safeId);
  const previous = existingIndex >= 0 ? items[existingIndex] : {};
  const next = {
    ...previous,
    ...record,
    id: safeId,
    editorType: "onlyoffice",
    onlyofficeKey: sanitizeId(record.onlyofficeKey || previous.onlyofficeKey || safeId),
    versions: Array.isArray(previous.versions) ? previous.versions : [],
  };
  if (existingIndex >= 0) items[existingIndex] = next;
  else items.push(next);
  writeDocxIndex({ ...index, items });
  return next;
}

function ensureDocxRecordForDocument(doc, user = null) {
  const normalized = normalizeDocument(doc);
  const now = new Date().toISOString();
  const existing = getDocxRecord(normalized.id);
  if (existing) return existing;
  return upsertDocxRecord({
    id: normalized.id,
    title: normalized.title || normalized.docNo || normalized.id,
    templateKey: OFFICE_DOCX_TEMPLATE_KEY,
    editorType: "onlyoffice",
    onlyofficeKey: normalized.id,
    createdAt: normalized.updatedAt || now,
    updatedAt: normalized.updatedAt || now,
    createdBy: normalized.owner || user?.displayName || user?.username || "",
    updatedBy: normalized.updatedBy || user?.displayName || user?.username || "",
    revision: Number(normalized.revision || 0),
    versions: [],
  });
}

function publicDocxItem(record) {
  return {
    id: record.id,
    title: record.title,
    templateKey: record.templateKey || "",
    editorType: record.editorType || "onlyoffice",
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    revision: Number(record.revision || 0),
    versionCount: Array.isArray(record.versions) ? record.versions.length : 0,
  };
}

function updateOfficeDocumentAfterDocxSave(item, version, user, source, buffer = null) {
  const doc = readDocumentById(item.id);
  if (!doc || !isOfficeDocxDocument(doc)) return null;
  const savedBy = user?.username || user?.displayName || version.savedBy || "ONLYOFFICE";
  const latestMeta = buffer ? extractOfficeTemplateMeta(buffer) : {};
  const nextTitle = String(latestMeta.title || item.title || doc.title || "").trim() || doc.title;
  const nextDocNo = String(latestMeta.docNo || doc.docNo || "").trim();
  const parsedDepartment = String(latestMeta.department || "").trim();
  const nextDepartment = parsedDepartment && isExistingSpecialAccountDepartment(parsedDepartment)
    ? parsedDepartment
    : doc.department;
  if (nextTitle && item.title !== nextTitle) item.title = nextTitle;
  const next = normalizeDocument({
    ...doc,
    title: nextTitle,
    docNo: nextDocNo,
    department: nextDepartment,
    updatedAt: version.savedAt,
    updatedBy: savedBy,
    saveVersion: Number(version.revision || doc.saveVersion || 1),
    revision: Number(version.revision || doc.revision || 1),
    source: "onlyoffice",
    templateKey: OFFICE_DOCX_TEMPLATE_KEY,
  });
  const saved = writeDocument(next);
  writeDocumentMeta(saved);
  writeDocumentSnapshot(saved, source || "save");
  return saved;
}

function saveDocxVersion(record, buffer, user, source) {
  const index = readDocxIndex();
  const item = index.items.find((entry) => entry.id === record.id);
  if (!item) throw new Error("DOCX record not found");
  const safeBuffer = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || "");
  fs.mkdirSync(docxVersionDir(item.id), { recursive: true });
  fs.writeFileSync(docxDraftPath(item.id), safeBuffer);

  const nextRevision = Number(item.revision || 0) + 1;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const versionFile = path.join(docxVersionDir(item.id), `v${String(nextRevision).padStart(4, "0")}-${stamp}.docx`);
  fs.writeFileSync(versionFile, safeBuffer);

  const version = {
    revision: nextRevision,
    file: path.basename(versionFile),
    size: safeBuffer.length,
    checksum: crypto.createHash("sha256").update(safeBuffer).digest("hex"),
    source: source || "save",
    savedAt: new Date().toISOString(),
    savedBy: user?.displayName || user?.username || "ONLYOFFICE",
  };
  item.revision = nextRevision;
  item.updatedAt = version.savedAt;
  item.updatedBy = version.savedBy;
  item.size = version.size;
  item.checksum = version.checksum;
  item.versions = [...(Array.isArray(item.versions) ? item.versions : []), version];
  updateOfficeDocumentAfterDocxSave(item, version, user, source, safeBuffer);
  writeDocxIndex(index);
  return item;
}

function createDocxRecord(user, body = {}) {
  const templateBuffer = readOfficeTemplateBuffer();
  const templateMeta = templateBuffer ? extractOfficeTemplateMeta(templateBuffer) : {};
  const title = String(body.title || templateMeta.title || "在线 Word 文档").trim().slice(0, 120) || "在线 Word 文档";
  const docNo = String(body.docNo || templateMeta.docNo || "").trim().slice(0, 80);
  const templateKey = OFFICE_DOCX_TEMPLATE_KEY;
  const departmentState = resolveDocumentDepartmentForSave(user, null, {
    department: body.department || templateMeta.department || user?.department || "",
  });
  if (!departmentState.ok) {
    const error = new Error(departmentState.error || "Invalid document department");
    error.statusCode = departmentState.status || 400;
    throw error;
  }
  const id = sanitizeId(`office-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`);
  const now = new Date().toISOString();
  const documentRecord = normalizeDocument(
    {
      id,
      title,
      docNo,
      version: Number(body.version || 1),
      saveVersion: 0,
      revision: 0,
      updatedAt: now,
      updatedBy: user?.username || "",
      owner: user?.username || "",
      department: departmentState.department,
      access: normalizeAccessForDocumentSave(user, body.access || { level: "team" }),
      workflow: normalizeWorkflow({ status: "draft", lastActionAt: now, lastActionBy: user?.username || "" }, user),
      templateKey,
      source: "onlyoffice",
      html: "",
    },
    user
  );
  const savedDoc = writeDocument(documentRecord);
  writeDocumentMeta(savedDoc);

  const record = upsertDocxRecord({
    id,
    title,
    templateKey,
    editorType: "onlyoffice",
    onlyofficeKey: id,
    createdAt: now,
    updatedAt: now,
    createdBy: user?.displayName || user?.username || "",
    updatedBy: user?.displayName || user?.username || "",
    revision: 0,
    versions: [],
  });
  return saveDocxVersion(record, templateBuffer || createDocxBufferByTemplate(title, user, templateKey), user, "create");
}

function getRequestBaseUrl(req) {
  const configured = String(process.env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  return `http://${req.headers.host || "127.0.0.1:8088"}`;
}

function getOnlyOfficePublicUrl(req) {
  const configured = String(process.env.ONLYOFFICE_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  return `${getRequestBaseUrl(req)}/onlyoffice`;
}

function getOnlyOfficeInternalUrl() {
  return String(process.env.ONLYOFFICE_INTERNAL_URL || "http://127.0.0.1:8180").trim().replace(/\/+$/, "");
}

function getDocxDocumentKey(record) {
  const raw = String(record?.onlyofficeKey || record?.id || "").trim();
  return sanitizeId(raw).slice(0, 120) || `docx-${Date.now()}`;
}

function buildOnlyOfficeConfig(req, record, user, doc = null) {
  const baseUrl = getRequestBaseUrl(req);
  const downloadToken = makeDocxAccessToken(record.id, "download", 6 * 60 * 60 * 1000);
  const callbackToken = makeDocxAccessToken(record.id, "callback", 24 * 60 * 60 * 1000);
  const cacheKey = getDocxDocumentKey(record);
  const canEdit = !isReadOnlyUser(user) && (doc ? canEditDocument(user, doc) : true);
  const title = doc?.title || record.title || "在线 Word 文档";
  const config = {
    document: {
      fileType: "docx",
      key: cacheKey,
      title: `${title}.docx`,
      url: `${baseUrl}/api/docx/files/${encodeURIComponent(record.id)}/download?token=${encodeURIComponent(downloadToken)}`,
      permissions: {
        download: true,
        edit: canEdit,
        print: true,
        review: true,
      },
    },
    documentType: "word",
    editorConfig: {
      lang: "zh-CN",
      mode: canEdit ? "edit" : "view",
      callbackUrl: `${baseUrl}/api/docx/files/${encodeURIComponent(record.id)}/onlyoffice-callback?token=${encodeURIComponent(callbackToken)}`,
      user: {
        id: String(user?.username || "user"),
        name: String(user?.displayName || user?.username || "用户"),
      },
      customization: {
        autosave: true,
        forcesave: true,
        compactHeader: false,
        compactToolbar: false,
      },
    },
    width: "100%",
    height: "100%",
  };
  config.token = signJwt(config, getOnlyOfficeJwtSecret());
  return config;
}

async function sendOnlyOfficeCommand(payload) {
  const token = signJwt(payload, getOnlyOfficeJwtSecret());
  const body = JSON.stringify({ ...payload, token });
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
  const endpoints = [
    `${getOnlyOfficeInternalUrl()}/command`,
    `${getOnlyOfficeInternalUrl()}/coauthoring/CommandService.ashx`,
  ];
  let lastError = null;
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, { method: "POST", headers, body });
      const text = await response.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch (_) {
        data = { raw: text };
      }
      if (response.ok) return { endpoint, response: data };
      lastError = new Error(`ONLYOFFICE command failed: ${response.status}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("ONLYOFFICE command failed");
}

async function handleDocxApi(req, url, res) {
  if (req.method === "GET" && url.pathname === "/api/docx/list") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const items = readDocxIndex().items.map(publicDocxItem).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    sendJson(res, 200, { ok: true, items });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/docx/create") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (isReadOnlyUser(user)) {
      sendJson(res, 403, { error: "Read-only users cannot create documents" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    let record;
    try {
      record = createDocxRecord(user, bodyState.body || {});
    } catch (error) {
      sendJson(res, error.statusCode || 500, { error: error.message || "Failed to create DOCX file" });
      return true;
    }
    sendJson(res, 201, { ok: true, item: publicDocxItem(record), editorUrl: `/docx-editor.html?id=${encodeURIComponent(record.id)}` });
    return true;
  }

  const match = url.pathname.match(/^\/api\/docx\/files\/([^/]+)\/([^/]+)$/);
  if (!match) return false;
  const id = resolveDocumentId(safeDecodeURIComponent(match[1]));
  const action = match[2];
  const doc = readDocumentById(id);
  const record = getDocxRecord(id) || (doc && isOfficeDocxDocument(doc) ? ensureDocxRecordForDocument(doc) : null);
  if (!record) {
    sendJson(res, 404, { error: "DOCX file not found" });
    return true;
  }

  if (req.method === "GET" && action === "config") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (doc && !canViewDocument(user, doc)) {
      sendJson(res, 403, { error: "No permission to view document" });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      documentServerUrl: getOnlyOfficePublicUrl(req),
      item: publicDocxItem(record),
      document: doc ? toDocumentListItem(doc, user, null) : null,
      config: buildOnlyOfficeConfig(req, record, user, doc),
    });
    return true;
  }

  if (req.method === "GET" && action === "versions") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (doc && !canViewDocument(user, doc)) {
      sendJson(res, 403, { error: "No permission to view document versions" });
      return true;
    }
    sendJson(res, 200, { ok: true, item: publicDocxItem(record), versions: Array.isArray(record.versions) ? record.versions : [] });
    return true;
  }

  if (req.method === "POST" && action === "force-save") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (isReadOnlyUser(user) || (doc && !canEditDocument(user, doc))) {
      sendJson(res, 403, { error: "Document is not editable in current workflow state" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    const command = {
      c: "forcesave",
      key: getDocxDocumentKey(record),
      userdata: JSON.stringify({
        id: record.id,
        by: user?.displayName || user?.username || "用户",
        at: new Date().toISOString(),
      }),
    };
    const result = await sendOnlyOfficeCommand(command);
    sendJson(res, 200, { ok: true, result });
    return true;
  }

  if (req.method === "GET" && action === "download") {
    const token = url.searchParams.get("token");
    const user = getUserFromSession(req);
    if (user && doc && !canViewDocument(user, doc)) {
      sendJson(res, 403, { error: "No permission to download document" });
      return true;
    }
    if (!user && !verifyDocxAccessToken(token, id, "download")) {
      sendJson(res, 401, { error: "Please login first" });
      return true;
    }
    const filePath = docxDraftPath(id);
    if (!fs.existsSync(filePath)) {
      sendJson(res, 404, { error: "DOCX file body not found" });
      return true;
    }
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[".docx"],
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(record.title)}.docx"`,
    });
    fs.createReadStream(filePath).pipe(res);
    return true;
  }

  if (req.method === "POST" && action === "onlyoffice-callback") {
    if (!verifyDocxAccessToken(url.searchParams.get("token"), id, "callback")) {
      sendJson(res, 403, { error: "Invalid callback token" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    const body = bodyState.body || {};
    if ([2, 6].includes(Number(body.status)) && body.url) {
      const response = await fetch(String(body.url));
      if (!response.ok) {
        sendJson(res, 502, { error: `ONLYOFFICE download failed: ${response.status}` });
        return true;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const latest = readDocumentById(id);
      if (!latest || FROZEN_WORKFLOW_STATUSES.includes(latest.workflow?.status)) {
        sendJson(res, 409, {error: "该文件当前不可修改"});
        return true;
      }
      let callbackUser = { username: "onlyoffice", displayName: "ONLYOFFICE" };
      try {
        const userdata = JSON.parse(String(body.userdata || "{}"));
        if (userdata.by) callbackUser = { username: String(userdata.by), displayName: String(userdata.by) };
      } catch (_) {}
      saveDocxVersion(record, buffer, callbackUser, Number(body.status) === 6 ? "forcesave" : "save");
    }
    sendJson(res, 200, { error: 0 });
    return true;
  }

  return false;
}

function requireAuth(req, res) {
  const user = getUserFromSession(req);
  if (!user) {
    sendJson(res, 401, { error: "Please login first" });
    return null;
  }
  return user;
}

function trimLedgerText(value, maxLength = 2000) {
  return String(value == null ? "" : value).trim().slice(0, maxLength);
}

function normalizeAdminLedgerDetails(value) {
  const labels = {
    sequence: "序号",
    approver: "批准人",
    relatedForms: "关联表单",
    remarks: "备注",
    fileType: "文件类型",
    fileLevel: "文件级别",
    originalDepartment: "原始部门",
    canonicalDepartment: "规范部门",
    fileStatus: "文件状态",
    numberCompliance: "编号合规性",
    todo: "待办事项",
    productModel: "产品型号",
    internalModel: "内部型号",
    updatedStandardFile: "更新后标准文件",
    source: "来源",
    collectedDate: "收集日期",
    applicableSystems: "适用体系",
    actionType: "措施类型",
    timeLimitWorkdays: "要求时限（工作日）",
    dueDate: "截止日期",
    completedDate: "完成日期",
    achievement: "达成情况",
    overdueWorkdays: "逾期工作日",
    timeLimitBasis: "时限依据",
    remainingWorkdays: "剩余工作日",
    originalReleaseDate: "原发布日期",
    updatedStandardFileDate: "更新标准文件日期",
    criteria: "审核依据",
    scope: "范围",
    organizationOrCustomer: "机构 / 客户",
    plannedEndDate: "计划结束日期",
    scheduledMonths: "计划月份",
    basis: "培训依据",
    audience: "培训对象",
    releaseDate: "发放日期",
    issuedQuantity: "发放数量",
    recoveredQuantity: "回收数量",
    applicableClauses: "适用条款",
    evaluationDate2024: "2024评价日期",
    evaluation2024: "2024评价",
    reviewDate2025: "2025评审日期",
    evaluation2025: "2025评价",
    reviewDate2026: "2026评审日期",
    evaluation2026: "2026评价",
  };
  const entries = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? Object.entries(value).map(([key, entryValue]) => ({ label: labels[key] || key, value: entryValue }))
      : [];
  return entries
    .slice(0, 64)
    .map((entry) => ({
      label: trimLedgerText(entry?.label, 120),
      value: trimLedgerText(entry?.value, 2000),
    }))
    .filter((entry) => entry.label);
}

const ADMIN_LEDGER_EVENT_FIELDS = Object.freeze([
  "createdAt",
  "approvedAt",
  "publishedAt",
  "effectiveAt",
  "revisedAt",
  "obsoleteAt",
]);

function normalizeAdminLedgerItem(value, index) {
  const item = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    id: trimLedgerText(item.id || `ledger-${index + 1}`, 160),
    ledgerType: trimLedgerText(item.ledgerType || "other", 80),
    ledgerLabel: trimLedgerText(item.ledgerLabel || item.sourceSheet || "其他台账", 120),
    group: trimLedgerText(item.group || "other", 80),
    title: trimLedgerText(item.title || "未命名记录", 300),
    number: trimLedgerText(item.number, 160),
    department: trimLedgerText(item.department, 160),
    departmentLevel1: trimLedgerText(item.departmentLevel1, 160),
    departmentLevel2: trimLedgerText(item.departmentLevel2, 160),
    version: trimLedgerText(item.version, 80),
    owner: trimLedgerText(item.owner, 160),
    effectiveDate: trimLedgerText(item.effectiveDate, 80),
    createdAt: trimLedgerText(item.createdAt, 80),
    approvedAt: trimLedgerText(item.approvedAt, 80),
    publishedAt: trimLedgerText(item.publishedAt, 80),
    effectiveAt: trimLedgerText(item.effectiveAt, 80),
    revisedAt: trimLedgerText(item.revisedAt, 80),
    obsoleteAt: trimLedgerText(item.obsoleteAt, 80),
    status: trimLedgerText(item.status || "登记", 120),
    risk: trimLedgerText(item.risk, 120),
    sourceSheet: trimLedgerText(item.sourceSheet || item.ledgerLabel, 120),
    sourceRow: Math.max(0, Math.trunc(Number(item.sourceRow) || 0)),
    details: normalizeAdminLedgerDetails(item.details),
  };
}

function normalizeAdminLedgerSheets(value, items = []) {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set();
  const sheets = source.slice(0, 64).map((sheet) => {
    const key = trimLedgerText(sheet?.key || sheet?.ledgerType, 80);
    if (!key || seen.has(key)) return null;
    seen.add(key);
    return {
      key,
      label: trimLedgerText(sheet?.label || sheet?.ledgerLabel || sheet?.sourceSheet || key, 120),
      group: trimLedgerText(sheet?.group, 80),
      count: items.filter((item) => item.ledgerType === key).length,
    };
  }).filter(Boolean);

  for (const item of items) {
    if (!item.ledgerType || seen.has(item.ledgerType)) continue;
    seen.add(item.ledgerType);
    sheets.push({
      key: item.ledgerType,
      label: item.ledgerLabel || item.sourceSheet || item.ledgerType,
      group: item.group || "other",
      count: items.filter((entry) => entry.ledgerType === item.ledgerType).length,
    });
  }
  return sheets;
}

const ADMIN_LEDGER_EDITABLE_FIELDS = Object.freeze([
  "title",
  "number",
  "department",
  "departmentLevel1",
  "departmentLevel2",
  "version",
  "owner",
  "effectiveDate",
  ...ADMIN_LEDGER_EVENT_FIELDS,
  "status",
  "risk",
]);

const ADMIN_LEDGER_CREATE_TYPES = Object.freeze({
  level2: { label: "二级文件", group: "files" },
  level3: { label: "三级文件", group: "files" },
  sop: { label: "SOP文件", group: "files" },
  level4: { label: "四级文件", group: "files" },
  "enterprise-standard": { label: "企业标准", group: "files" },
  "external-document": { label: "外来文件", group: "files" },
  "obsolete-document": { label: "作废文件", group: "files" },
  "compliance-evaluation": { label: "合规性评价清单", group: "support" },
});

const ADMIN_LEDGER_IMPORT_TYPE_KEYS = Object.freeze([
  "level2",
  "level3",
  "sop",
  "level4",
  "enterprise-standard",
]);

const ADMIN_LEDGER_IMPORT_SCHEMAS = Object.freeze(ADMIN_LEDGER_IMPORT_TYPE_KEYS.map((ledgerType) => Object.freeze({
  key: ledgerType,
  ledgerType,
  value: ledgerType,
  label: ADMIN_LEDGER_CREATE_TYPES[ledgerType].label,
})));

function normalizeAdminLedgerDepartmentNodes(value) {
  const source = Array.isArray(value) ? value : [];
  const nodes = [];
  const seen = new Set();
  for (const entry of source.slice(0, 500)) {
    const name = trimLedgerText(entry?.name, 160);
    const parentName = trimLedgerText(entry?.parentName || entry?.parent, 160);
    if (!name) continue;
    const key = `${parentName}\u0000${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    nodes.push({
      name,
      parentName,
      active: entry?.active !== false,
      sortOrder: Math.max(0, Math.trunc(Number(entry?.sortOrder) || nodes.length)),
    });
  }
  return nodes.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN"));
}

function readAdminLedgerDepartmentFramework() {
  const empty = { schemaVersion: 1, source: "", updatedAt: "", nodes: [] };
  try {
    if (fs.existsSync(ADMIN_LEDGER_DEPARTMENTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ADMIN_LEDGER_DEPARTMENTS_FILE, "utf8"));
      return {
        schemaVersion: 1,
        source: "admin-ledger-departments",
        updatedAt: trimLedgerText(parsed?.updatedAt, 80),
        nodes: normalizeAdminLedgerDepartmentNodes(parsed?.nodes),
      };
    }
    if (!fs.existsSync(SPECIAL_BOARD_META_FILE)) return empty;
    const parsed = JSON.parse(fs.readFileSync(SPECIAL_BOARD_META_FILE, "utf8"));
    const deptOrg = parsed?.deptOrg && typeof parsed.deptOrg === "object" && !Array.isArray(parsed.deptOrg)
      ? parsed.deptOrg
      : {};
    const names = new Set(Object.keys(deptOrg).map((name) => trimLedgerText(name, 160)).filter(Boolean));
    for (const value of Object.values(deptOrg)) {
      const parentName = trimLedgerText(value?.parent, 160);
      if (parentName) names.add(parentName);
    }
    const roots = [...names]
      .filter((name) => !trimLedgerText(deptOrg[name]?.parent, 160))
      .map((name, index) => ({ name, parentName: "", active: deptOrg[name]?.businessEnabled !== false, sortOrder: index }));
    const children = Object.entries(deptOrg)
      .map(([name, value], index) => ({
        name: trimLedgerText(name, 160),
        parentName: trimLedgerText(value?.parent, 160),
        active: value?.businessEnabled !== false,
        sortOrder: roots.length + index,
      }))
      .filter((entry) => entry.name && entry.parentName);
    return {
      schemaVersion: 1,
      source: "special-board-meta",
      updatedAt: trimLedgerText(parsed?.updatedAt, 80),
      nodes: normalizeAdminLedgerDepartmentNodes([...roots, ...children]),
    };
  } catch (error) {
    console.error("[AdminLedger] Failed to read department framework:", error.message);
    return empty;
  }
}

function adminLedgerEditableFieldMaxLength(field) {
  if (field === "title") return 300;
  if (field === "version" || field === "effectiveDate" || ADMIN_LEDGER_EVENT_FIELDS.includes(field)) return 80;
  if (field === "status" || field === "risk") return 120;
  return 160;
}

function isValidAdminLedgerEventDate(value) {
  const text = trimLedgerText(value, 80);
  if (!text) return true;
  const match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] == null ? 0 : Number(match[4]);
  const minute = match[5] == null ? 0 : Number(match[5]);
  const second = match[6] == null ? 0 : Number(match[6]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1000
    && month >= 1
    && month <= 12
    && day >= 1
    && date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
    && hour >= 0
    && hour <= 23
    && minute >= 0
    && minute <= 59
    && second >= 0
    && second <= 59;
}

const ADMIN_LEDGER_CONTROL_STATES = new Set(["pending_metadata", "pending_file", "controlled"]);

function normalizeAdminLedgerOrigin(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    kind: trimLedgerText(source.kind || "manual-ledger", 80),
    sourceDocumentId: trimLedgerText(source.sourceDocumentId, 160),
    sourceRevision: Math.max(0, Math.trunc(Number(source.sourceRevision) || 0)),
    sourceChecksum: trimLedgerText(source.sourceChecksum, 160),
    approvedAt: trimLedgerText(source.approvedAt, 80),
    approvedBy: trimLedgerText(source.approvedBy, 160),
  };
}

function normalizeAdminLedgerControlledFile(value, index = 0) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const fileId = trimLedgerText(source.fileId, 80);
  return {
    fileId,
    storageName: trimLedgerText(source.storageName || (fileId ? `${fileId}.pdf` : ""), 160),
    name: trimLedgerText(source.name || `受控文件-${index + 1}.pdf`, 240),
    size: Math.max(0, Math.trunc(Number(source.size) || 0)),
    checksum: trimLedgerText(source.checksum, 160),
    version: Math.max(1, Math.trunc(Number(source.version) || index + 1)),
    uploadedAt: trimLedgerText(source.uploadedAt, 80),
    uploadedBy: trimLedgerText(source.uploadedBy, 160),
  };
}

function normalizeAdminLedgerControl(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const files = (Array.isArray(source.files) ? source.files : [])
    .map(normalizeAdminLedgerControlledFile)
    .filter((file) => file.fileId && file.storageName);
  const currentFileId = trimLedgerText(source.currentFileId, 80);
  const inferredVersion = files.reduce((max, file) => Math.max(max, file.version), 0);
  const requestedState = trimLedgerText(source.state, 80);
  return {
    state: ADMIN_LEDGER_CONTROL_STATES.has(requestedState)
      ? requestedState
      : currentFileId
        ? "controlled"
        : "pending_metadata",
    currentFileId,
    version: Math.max(inferredVersion, Math.max(0, Math.trunc(Number(source.version) || 0))),
    files,
  };
}

function normalizeAdminLedgerBinding(value, ledgerId = "") {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const id = trimLedgerText(ledgerId || source.ledgerId, 160);
  return {
    ledgerId: id,
    origin: normalizeAdminLedgerOrigin(source.origin),
    control: normalizeAdminLedgerControl(source.control),
    createdAt: trimLedgerText(source.createdAt, 80),
    createdBy: trimLedgerText(source.createdBy, 160),
    updatedAt: trimLedgerText(source.updatedAt, 80),
    updatedBy: trimLedgerText(source.updatedBy, 160),
  };
}

function normalizeAdminLedgerBindings(value) {
  const bindings = Object.create(null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return bindings;
  for (const [ledgerId, binding] of Object.entries(value)) {
    const id = trimLedgerText(ledgerId, 160);
    if (!id || !binding || typeof binding !== "object" || Array.isArray(binding)) continue;
    bindings[id] = normalizeAdminLedgerBinding(binding, id);
  }
  return bindings;
}

function isApprovedDocumentLedgerBinding(binding) {
  return binding?.origin?.kind === "approved-document" && !!binding.origin.sourceDocumentId;
}

function adminLedgerBindingStatus(binding) {
  if (binding?.control?.state === "approval_invalid") return "待重新确认";
  return binding?.control?.state === "controlled" && !!binding.control.currentFileId
    ? "已受控"
    : "待上传受控版";
}

function adminLedgerSourceApproval(binding) {
  if (!isApprovedDocumentLedgerBinding(binding)) return { required: false, valid: true };
  let sourceDocument = null;
  try {
    sourceDocument = readDocumentById(binding.origin.sourceDocumentId);
  } catch (_) {}
  const sourceRevision = sourceDocument
    ? normalizeRevision(sourceDocument.revision, sourceDocument.saveVersion || 0)
    : -1;
  const sourceStatus = sourceDocument ? normalizeWorkflow(sourceDocument.workflow).status : "missing";
  const originMatches = (revision, checksum) => revision === binding.origin.sourceRevision && checksum === binding.origin.sourceChecksum;
  const workflow = sourceDocument?.workflow || {};
  // These two transitions change workflow metadata only. Keep an existing
  // ledger binding valid only when every revision back to its checksum is known.
  const unchangedAtIssue = sourceStatus === "issued" && workflow.issueSourceRevision + 1 === sourceRevision;
  const unchangedAtCountersign = sourceStatus === "countersigning" || unchangedAtIssue;
  const beforeIssue = unchangedAtIssue ? workflow.issueSourceRevision : sourceRevision;
  const valid = APPROVED_WORKFLOW_STATUSES.includes(sourceStatus) && (
    originMatches(sourceRevision, sourceDocument.checksum)
    || (unchangedAtIssue && originMatches(workflow.issueSourceRevision, workflow.issueSourceChecksum))
    || (unchangedAtCountersign && workflow.countersignSourceRevision + 1 === beforeIssue
      && originMatches(workflow.countersignSourceRevision, workflow.countersignSourceChecksum))
  );
  return {
    required: true,
    valid,
    sourceStatus,
    sourceRevision: sourceRevision < 0 ? null : sourceRevision,
  };
}

function deriveAdminLedgerBinding(binding) {
  if (!binding) return null;
  const approval = adminLedgerSourceApproval(binding);
  if (!approval.required) return binding;
  return {
    ...binding,
    control: approval.valid ? binding.control : { ...binding.control, state: "approval_invalid" },
    integrity: approval,
  };
}

function mergeAdminLedgerBinding(item, bindings) {
  const storedBinding = bindings?.[item.id] ? normalizeAdminLedgerBinding(bindings[item.id], item.id) : null;
  const binding = deriveAdminLedgerBinding(storedBinding);
  return {
    ...item,
    ...(isApprovedDocumentLedgerBinding(binding) ? { status: adminLedgerBindingStatus(binding) } : {}),
    origin: binding?.origin || null,
    control: binding?.control || null,
    binding,
  };
}

function ledgerMilestoneDate(value) {
  const text = trimLedgerText(value, 80);
  if (!text || !isValidAdminLedgerEventDate(text)) return "";
  const [, year, month, day, tail] = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(.*)$/);
  const date = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  if (!tail) return date;
  const time = tail.trim().replace(/^T/, "").replace(/^(\d):/, "0$1:").replace(/([+-]\d{2})$/, "$1:00");
  return activityTimestamp(date + "T" + time + (/(Z|[+-]\d{2}:?\d{2})$/.test(time) ? "" : "+08:00"));
}

function buildDocumentLedgerBinding(doc, currentUser, ledgerStore = null) {
  let store = ledgerStore;
  if (!store) {
    try { store = readAdminLedgerOverrideStore(); } catch (_) { store = null; }
  }
  const sourceDocumentId = trimLedgerText(doc?.id, 160);
  const matched = Object.entries(store?.bindings || {}).find(([, binding]) => (
    trimLedgerText(binding?.origin?.sourceDocumentId, 160) === sourceDocumentId
  ));
  const ledgerId = matched?.[0] || "";
  const binding = ledgerId ? deriveAdminLedgerBinding(normalizeAdminLedgerBinding(matched[1], ledgerId)) : null;
  const ledgerType = ledgerId
    ? trimLedgerText(store?.createdRecords?.[ledgerId]?.item?.ledgerType, 80)
    : "";
  const eligible = APPROVED_WORKFLOW_STATUSES.includes(normalizeWorkflow(doc?.workflow).status);
  const requiresReconfirmation = binding?.control?.state === "approval_invalid";
  const record = binding?.integrity?.valid && store.createdRecords?.[ledgerId]?.item;
  return {
    eligible,
    canImport: eligible && isAdmin(currentUser) && (!binding || requiresReconfirmation),
    requiresReconfirmation,
    ledgerId,
    ledgerType,
    controlState: binding?.control?.state || "",
    ...(record ? { milestones: {
      publishedAt: ledgerMilestoneDate(record.publishedAt),
      effectiveAt: ledgerMilestoneDate(record.effectiveAt),
      obsoleteAt: ledgerMilestoneDate(record.obsoleteAt),
    } } : {}),
  };
}

function normalizeAdminLedgerOverrideRecords(value) {
  const records = Object.create(null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return records;
  for (const [id, record] of Object.entries(value)) {
    if (!record || typeof record !== "object" || Array.isArray(record)) continue;
    records[id] = record;
  }
  return records;
}

function normalizeAdminLedgerCreatedRecords(value) {
  const records = Object.create(null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return records;
  for (const [id, record] of Object.entries(value)) {
    if (!record || typeof record !== "object" || Array.isArray(record) || !record.item) continue;
    const item = normalizeAdminLedgerItem({ ...record.item, id }, 0);
    records[id] = {
      item,
      recordRevision: Math.max(0, Math.trunc(Number(record.recordRevision) || 0)),
      createdAt: trimLedgerText(record.createdAt, 80),
      createdBy: trimLedgerText(record.createdBy, 160),
      updatedAt: trimLedgerText(record.updatedAt, 80),
      updatedBy: trimLedgerText(record.updatedBy, 160),
    };
  }
  return records;
}

function readAdminLedgerOverrideStore() {
  const empty = {
    schemaVersion: 4,
    revision: 0,
    updatedAt: "",
    updatedBy: "",
    records: Object.create(null),
    createdRecords: Object.create(null),
    bindings: Object.create(null),
    history: [],
  };
  if (!fs.existsSync(ADMIN_LEDGER_OVERRIDES_FILE)) return empty;
  const parsed = JSON.parse(fs.readFileSync(ADMIN_LEDGER_OVERRIDES_FILE, "utf8"));
  const source = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  return {
    schemaVersion: 4,
    revision: Math.max(0, Math.trunc(Number(source.revision) || 0)),
    updatedAt: trimLedgerText(source.updatedAt, 80),
    updatedBy: trimLedgerText(source.updatedBy, 160),
    records: normalizeAdminLedgerOverrideRecords(source.records),
    createdRecords: normalizeAdminLedgerCreatedRecords(source.createdRecords),
    bindings: normalizeAdminLedgerBindings(source.bindings),
    history: Array.isArray(source.history) ? source.history.slice(-1000) : [],
  };
}

function adminLedgerCreatedFingerprint(record) {
  return checksumJson({
    id: record?.item?.id,
    ledgerType: record?.item?.ledgerType,
    createdAt: record?.createdAt,
    createdBy: record?.createdBy,
  });
}

function normalizeCreatedAdminLedgerItem(record) {
  const item = normalizeAdminLedgerItem(record?.item, 0);
  return {
    ...item,
    sourceFingerprint: adminLedgerCreatedFingerprint(record),
    recordRevision: Math.max(0, Math.trunc(Number(record?.recordRevision) || 0)),
    updatedAt: trimLedgerText(record?.updatedAt || record?.createdAt, 80),
    updatedBy: trimLedgerText(record?.updatedBy || record?.createdBy, 160),
  };
}

function adminLedgerSourceFingerprint(item) {
  return checksumJson({
    id: item.id,
    ledgerType: item.ledgerType,
    ledgerLabel: item.ledgerLabel,
    group: item.group,
    sourceSheet: item.sourceSheet,
    sourceRow: item.sourceRow,
    fields: Object.fromEntries(ADMIN_LEDGER_EDITABLE_FIELDS.map((field) => [field, item[field]])),
    details: item.details.map((detail) => ({ label: detail.label, value: detail.value })),
  });
}

function mergeAdminLedgerOverride(sourceItem, record) {
  const safeRecord = record && typeof record === "object" && !Array.isArray(record) ? record : {};
  const fields = safeRecord.fields && typeof safeRecord.fields === "object" && !Array.isArray(safeRecord.fields)
    ? safeRecord.fields
    : {};
  const next = { ...sourceItem };
  for (const field of ADMIN_LEDGER_EDITABLE_FIELDS) {
    if (Object.hasOwn(fields, field)) next[field] = trimLedgerText(fields[field], adminLedgerEditableFieldMaxLength(field));
  }
  const detailValues = safeRecord.details && typeof safeRecord.details === "object" && !Array.isArray(safeRecord.details)
    ? safeRecord.details
    : {};
  next.details = sourceItem.details.map((detail) => ({
    label: detail.label,
    value: Object.hasOwn(detailValues, detail.label)
      ? trimLedgerText(detailValues[detail.label], 2000)
      : detail.value,
  }));
  return {
    ...normalizeAdminLedgerItem(next, 0),
    id: sourceItem.id,
    ledgerType: sourceItem.ledgerType,
    ledgerLabel: sourceItem.ledgerLabel,
    group: sourceItem.group,
    sourceSheet: sourceItem.sourceSheet,
    sourceRow: sourceItem.sourceRow,
    sourceFingerprint: adminLedgerSourceFingerprint(sourceItem),
    recordRevision: Math.max(0, Math.trunc(Number(safeRecord.recordRevision) || 0)),
    updatedAt: trimLedgerText(safeRecord.updatedAt, 80),
    updatedBy: trimLedgerText(safeRecord.updatedBy, 160),
  };
}

function readAdminLedgerCatalog() {
  const emptyCatalog = {
    schemaVersion: 2,
    sourceWorkbook: "",
    generatedAt: "",
    updatedAt: "",
    updatedBy: "",
    revision: 0,
    sourceReadOnly: true,
    readOnly: false,
    canEdit: true,
    importSchemas: ADMIN_LEDGER_IMPORT_SCHEMAS,
    departmentFramework: readAdminLedgerDepartmentFramework(),
    sheets: [],
    items: [],
  };
  try {
    const parsed = fs.existsSync(ADMIN_LEDGERS_FILE)
      ? JSON.parse(fs.readFileSync(ADMIN_LEDGERS_FILE, "utf8"))
      : {};
    const source = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    const sourceItems = (Array.isArray(source.items) ? source.items : [])
      .slice(0, 20000)
      .map(normalizeAdminLedgerItem);
    const overrides = readAdminLedgerOverrideStore();
    const importedItems = sourceItems.map((item) => mergeAdminLedgerOverride(item, overrides.records[item.id]));
    const createdItems = Object.values(overrides.createdRecords).map(normalizeCreatedAdminLedgerItem);
    const items = [...importedItems, ...createdItems]
      .map((item) => mergeAdminLedgerBinding(item, overrides.bindings));
    return {
      schemaVersion: 2,
      sourceWorkbook: trimLedgerText(source.sourceWorkbook, 200),
      generatedAt: trimLedgerText(source.generatedAt, 80),
      updatedAt: overrides.updatedAt || trimLedgerText(source.generatedAt, 80),
      updatedBy: overrides.updatedBy,
      revision: overrides.revision,
      sourceReadOnly: true,
      readOnly: false,
      canEdit: true,
      importSchemas: ADMIN_LEDGER_IMPORT_SCHEMAS,
      departmentFramework: readAdminLedgerDepartmentFramework(),
      sheets: normalizeAdminLedgerSheets(source.sheets, items),
      items,
    };
  } catch (error) {
    console.error("[AdminLedger] Failed to read catalog:", error.message);
    const readError = new Error("管理员台账数据暂时无法读取");
    readError.code = "ADMIN_LEDGER_READ_FAILED";
    throw readError;
  }
}

function saveAdminLedgerOverrideStore(store) {
  const safeStore = {
    schemaVersion: 4,
    revision: Math.max(0, Math.trunc(Number(store?.revision) || 0)),
    updatedAt: trimLedgerText(store?.updatedAt, 80),
    updatedBy: trimLedgerText(store?.updatedBy, 160),
    records: normalizeAdminLedgerOverrideRecords(store?.records),
    createdRecords: normalizeAdminLedgerCreatedRecords(store?.createdRecords),
    bindings: normalizeAdminLedgerBindings(store?.bindings),
    history: Array.isArray(store?.history) ? store.history.slice(-1000) : [],
  };
  writeJsonAtomic(ADMIN_LEDGER_OVERRIDES_FILE, safeStore);
  return safeStore;
}

const ADMIN_LEDGER_OVERRIDE_LOCK_FILE = `${ADMIN_LEDGER_OVERRIDES_FILE}.lock`;
const ADMIN_LEDGER_OVERRIDE_LOCK_TIMEOUT_MS = 5000;
const ADMIN_LEDGER_OVERRIDE_LOCK_STALE_MS = 30000;

function isRunningProcess(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function acquireAdminLedgerOverrideLock() {
  const startedAt = Date.now();
  while (Date.now() - startedAt < ADMIN_LEDGER_OVERRIDE_LOCK_TIMEOUT_MS) {
    const token = `${process.pid}-${Date.now()}-${crypto.randomBytes(8).toString("hex")}`;
    let createdLockFile = false;
    try {
      const fd = fs.openSync(ADMIN_LEDGER_OVERRIDE_LOCK_FILE, "wx", 0o600);
      createdLockFile = true;
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, createdAt: new Date().toISOString() }), "utf8");
      } finally {
        fs.closeSync(fd);
      }
      return () => {
        try {
          const owner = JSON.parse(fs.readFileSync(ADMIN_LEDGER_OVERRIDE_LOCK_FILE, "utf8"));
          if (owner?.token === token) fs.unlinkSync(ADMIN_LEDGER_OVERRIDE_LOCK_FILE);
        } catch (_) {}
      };
    } catch (error) {
      if (error?.code !== "EEXIST") {
        if (createdLockFile) {
          try { fs.unlinkSync(ADMIN_LEDGER_OVERRIDE_LOCK_FILE); } catch (_) {}
        }
        throw error;
      }
      try {
        const stat = fs.statSync(ADMIN_LEDGER_OVERRIDE_LOCK_FILE);
        let owner = {};
        try { owner = JSON.parse(fs.readFileSync(ADMIN_LEDGER_OVERRIDE_LOCK_FILE, "utf8")); } catch (_) {}
        const lockAge = Date.now() - stat.mtimeMs;
        if (lockAge > ADMIN_LEDGER_OVERRIDE_LOCK_STALE_MS || (lockAge > 250 && !isRunningProcess(Number(owner?.pid)))) {
          fs.unlinkSync(ADMIN_LEDGER_OVERRIDE_LOCK_FILE);
          continue;
        }
      } catch (staleError) {
        if (staleError?.code === "ENOENT") continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  const error = new Error("台账维护正忙，请稍后重试");
  error.code = "ADMIN_LEDGER_LOCK_TIMEOUT";
  throw error;
}

const { serveBoardPreview } = require("./board-preview-assets");

function serveStatic(req, reqPath, res) {
  const pathname = reqPath === "/" ? "/index.html" : decodeURIComponent(reqPath);
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.resolve(path.join(PUBLIC_DIR, safePath));

  if (!filePath.startsWith(path.resolve(PUBLIC_DIR))) {
    sendText(res, 403, "Forbidden");
    return;
  }

  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) {
      sendText(res, 404, "Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    // Versioned fonts are immutable too: the HarmonyOS Sans file is ~20MB.
    const isVersionedAsset = requestUrl.searchParams.has("v") && [".js", ".css", ".ttf", ".woff2"].includes(ext);
    const cacheControl = isVersionedAsset
      ? "public, max-age=31536000, immutable"
      : [".html", ".json", ".webmanifest", ".js"].includes(ext)
        ? "no-cache"
        : "public, max-age=3600";
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const canGzip = /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""))
      && [".html", ".js", ".css", ".json", ".webmanifest", ".svg", ".txt", ".ttf"].includes(ext)
      && stats.size > 1024;

    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
      ...(canGzip ? { "Content-Encoding": "gzip", "Vary": "Accept-Encoding" } : {}),
    });
    const stream = fs.createReadStream(filePath);
    if (canGzip) stream.pipe(zlib.createGzip()).pipe(res);
    else stream.pipe(res);
  });
}

async function handleLogin(req, res) {
  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body;

  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  const throttle = checkLoginThrottle(req, username);
  if (throttle.blocked) {
    sendJson(
      res,
      429,
      { error: "Too many login attempts. Please try again later." },
      { "Retry-After": String(Math.ceil(throttle.retryAfterMs / 1000)) }
    );
    return;
  }

  const users = readUsers();
  const user = users.find((item) => item.username === username);
  const passwordCheck = verifyPassword(password, user?.passwordHash || "");

  if (!user || !passwordCheck.ok) {
    const waitMs = recordLoginFailure(req, username);
    if (waitMs > 0) {
      sendJson(
        res,
        429,
        { error: "Too many login attempts. Please try again later." },
        { "Retry-After": String(Math.ceil(waitMs / 1000)) }
      );
      return;
    }
    sendJson(res, 401, { error: "Invalid username or password" });
    return;
  }

  if (passwordCheck.needsUpgrade) {
    const upgradedUsers = users.map((item) =>
      item.username === user.username ? { ...item, passwordHash: hashPassword(password) } : item
    );
    saveUsers(upgradedUsers);
  }

  clearLoginAttempts(req, username);
  const session = createSession(user, req);
  sendJson(
    res,
    200,
    { ok: true, user: publicUser(user) },
    { "Set-Cookie": buildSessionCookie(session.token, Math.floor(SESSION_TTL_MS / 1000)) }
  );
}

function handleLogout(req, res) {
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    sessions.delete(cookies[SESSION_COOKIE_NAME]);
  }
  sendJson(res, 200, { ok: true }, { "Set-Cookie": buildSessionCookie("", 0) });
}

async function handleUserAdminUpdate(req, res, adminUser, usernameInput) {
  if (!isAdmin(adminUser)) {
    sendJson(res, 403, { error: "Only admin can update users" });
    return;
  }

  const username = String(usernameInput || "").trim();
  if (!username) {
    sendJson(res, 400, { error: "Invalid username" });
    return;
  }

  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};
  const hasDisplayName = Object.prototype.hasOwnProperty.call(body, "displayName");
  const hasPassword = Object.prototype.hasOwnProperty.call(body, "password");
  const hasDepartment = Object.prototype.hasOwnProperty.call(body, "department");
  const hasDocumentViewAll = Object.prototype.hasOwnProperty.call(body, "documentViewAll");
  const hasSpecialBoardViewAll = Object.prototype.hasOwnProperty.call(body, "specialBoardViewAll");
  const syncDepartmentGlobally = body.syncDepartmentGlobally === true;

  if (!hasDisplayName && !hasPassword && !hasDepartment && !hasDocumentViewAll && !hasSpecialBoardViewAll) {
    sendJson(res, 400, { error: "No update fields provided" });
    return;
  }

  const users = readUsers();
  const index = users.findIndex((item) => item.username === username);
  if (index < 0) {
    sendJson(res, 404, { error: "User not found" });
    return;
  }

  const next = { ...users[index] };
  const oldDepartment = String(next.department || "").trim();

  if (hasDocumentViewAll || hasSpecialBoardViewAll) {
    if (hasDocumentViewAll) next.documentViewAll = !!body.documentViewAll;
    if (hasSpecialBoardViewAll) next.specialBoardViewAll = !!body.specialBoardViewAll;
    users[index] = normalizeUserRecord(next);
    saveUsers(users);
    sendJson(res, 200, { ok: true, user: publicUser(users[index]) });
    return;
  }

  if (hasDisplayName) {
    const displayName = String(body.displayName || "").trim();
    if (!displayName) {
      sendJson(res, 400, { error: "Display name cannot be empty" });
      return;
    }
    next.displayName = displayName;
  }
  if (hasPassword) {
    const password = String(body.password || "").trim();
    if (password.length < 8) {
      sendJson(res, 400, { error: "Password must be at least 8 characters" });
      return;
    }
    next.passwordHash = hashPassword(password);
    next.passwordChangeRequired = false;
  }
  if (hasDepartment) {
    const department = String(body.department || "").trim();
    if (!department) {
      sendJson(res, 400, { error: "Department cannot be empty" });
      return;
    }
    if (!isExistingSpecialAccountDepartment(department)) {
      sendJson(res, 400, { error: "请先在文件专项组织架构中新增该二级部门，再绑定账号" });
      return;
    }
    next.department = department;
  }

  users[index] = normalizeUserRecord(next);

  let usersDepartmentSynced = 0;
  let documentsDepartmentSynced = 0;
  const departmentChanged = hasDepartment && oldDepartment !== users[index].department;
  if (departmentChanged && syncDepartmentGlobally && oldDepartment) {
    const nextDepartment = users[index].department;
    for (let i = 0; i < users.length; i += 1) {
      if (i === index) continue;
      if (String(users[i].department || "").trim() !== oldDepartment) continue;
      users[i] = normalizeUserRecord({ ...users[i], department: nextDepartment });
      usersDepartmentSynced += 1;
    }
    documentsDepartmentSynced = syncDepartmentForAllDocuments(oldDepartment, nextDepartment, adminUser.username);
  } else if (departmentChanged) {
    documentsDepartmentSynced = syncDepartmentForUserDocuments(
      users[index].username,
      oldDepartment,
      users[index].department,
      adminUser.username
    );
  }

  saveUsers(users);
  sendJson(res, 200, {
    ok: true,
    user: publicUser(users[index]),
    departmentSync: departmentChanged
      ? {
          oldDepartment,
          newDepartment: users[index].department,
          global: syncDepartmentGlobally && !!oldDepartment,
          usersSynced: usersDepartmentSynced,
          documentsSynced: documentsDepartmentSynced,
        }
      : null,
  });
}

async function handleUserAdminCreate(req, res, adminUser) {
  if (!isAdmin(adminUser)) {
    sendJson(res, 403, { error: "Only admin can create users" });
    return;
  }

  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};

  const username = String(body.username || "").trim();
  const displayName = String(body.displayName || username).trim();
  const department = String(body.department || "").trim();
  const password = String(body.password || "").trim();

  if (!/^[A-Za-z0-9_-]{3,32}$/.test(username)) {
    sendJson(res, 400, { error: "Username must be 3-32 letters, numbers, _ or -" });
    return;
  }
  if (!displayName) {
    sendJson(res, 400, { error: "Display name cannot be empty" });
    return;
  }
  if (!department) {
    sendJson(res, 400, { error: "Department cannot be empty" });
    return;
  }
  if (!isExistingSpecialAccountDepartment(department)) {
    sendJson(res, 400, { error: "请先在文件专项组织架构中新增该二级部门，再创建账号" });
    return;
  }
  if (password.length < 8) {
    sendJson(res, 400, { error: "Password must be at least 8 characters" });
    return;
  }

  const users = readUsers();
  if (users.some((item) => item.username === username)) {
    sendJson(res, 409, { error: "Username already exists" });
    return;
  }

  const nextUser = normalizeUserRecord({
    username,
    displayName,
    role: body.role === "viewer" ? "viewer" : "editor",
    department,
    passwordHash: hashPassword(password),
    documentViewAll: !!body.documentViewAll,
    specialBoardViewAll: !!body.specialBoardViewAll,
    passwordChangeRequired: body.passwordChangeRequired === true,
  });

  users.push(nextUser);
  saveUsers(users);
  sendJson(res, 201, { ok: true, user: publicUser(nextUser) });
}

async function handleDocumentSave(req, res, user) {
  if (isReadOnlyUser(user)) {
    sendJson(res, 403, { error: "Read-only users cannot create or modify documents" });
    return;
  }
  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body;

  const id = sanitizeId(body.id || body.docNo || body.title);
  const now = new Date().toISOString();
  const existing = readDocumentById(id);
  const hasBaseRevision = body.baseRevision !== undefined && body.baseRevision !== null && body.baseRevision !== "";
  const existingRevision = existing ? normalizeRevision(existing.revision, existing.saveVersion || 0) : 0;

  if (existing && !canEditDocument(user, existing)) {
    sendJson(res, 403, { error: "Document is not editable in current workflow state" });
    return;
  }

  if (!existing && (body.updateOnly === true || (hasBaseRevision && Number(body.baseRevision) > 0))) {
    sendJson(res, 409, { conflict: true, error: "原文件已不存在，无法保存更改" });
    return;
  }

  if (existing && body.createOnly === true) {
    sendJson(res, 409, { conflict: true, error: "该名称已被使用，请为副本选择其他名称" });
    return;
  }

  if (existing?.workflow.status === "submitted" && !Number.isSafeInteger(body.baseRevision)) {
    return sendJson(res, 400, { error: "修改待审核文件时请提供当前版本" });
  }
  if (existing && hasBaseRevision && normalizeRevision(body.baseRevision, -1) !== existingRevision) {
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      error: "文件已被其他人更新，请刷新后再保存",
      id: existing.id,
      currentRevision: existingRevision,
      currentUpdatedAt: existing.updatedAt,
      currentUpdatedBy: existing.updatedBy,
    });
    return;
  }

  const workflow = existing
    ? normalizeWorkflow(existing.workflow, user)
    : normalizeWorkflow({ status: "draft", lastActionAt: now, lastActionBy: user.username }, user);
  const departmentState = resolveDocumentDepartmentForSave(user, existing, body);
  if (!departmentState.ok) {
    sendJson(res, departmentState.status || 400, { error: departmentState.error || "Invalid document department" });
    return;
  }

  const payload = normalizeDocument(
    {
      id,
      title: String(body.title || body.docNo || id).trim(),
      docNo: String(body.docNo || "").trim(),
      version: Number(body.version || existing?.version || 1),
      saveVersion: existing ? Number(existing.saveVersion || 1) + 1 : 1,
      revision: existing ? existingRevision + 1 : 1,
      createdAt: existing ? existing.createdAt || "" : now,
      updatedAt: now,
      updatedBy: user.username,
      owner: existing?.owner || user.username,
      department: departmentState.department,
      access: normalizeAccessForDocumentSave(user, body.access || existing?.access || { level: "team" }, existing?.access),
      workflow,
      templateKey: normalizeTemplateKey(body.templateKey, existing?.templateKey || "standard-sipoc"),
      html: String(body.html || existing?.html || ""),
      source: body.source || existing?.source || "editor",
      revisionSource: existing?.revisionSource || null,
    },
    user
  );

  if (workflow.status !== "submitted") {
    payload.workflow.lastActionAt = now;
    payload.workflow.lastActionBy = user.username;
  }
  const saved = writeDocument(payload);
  Object.assign(payload, saved);
  writeDocumentMeta(payload);
  writeDocumentSnapshot(payload, "save");

  sendJson(res, 200, {
    ok: true,
    id: payload.id,
    updatedAt: payload.updatedAt,
    saveVersion: payload.saveVersion,
    revision: payload.revision,
    checksum: payload.checksum,
    templateKey: normalizeTemplateKey(payload.templateKey, "standard-sipoc"),
    access: payload.access,
      workflow: payload.workflow,
      department: payload.department,
      canEdit: canEditDocument(user, payload),
      canDelete: canDeleteDocument(user, payload),
      canSubmit: canSubmitDocument(user, payload),
      canReview: canReviewDocument(user, payload),
      canReturnApproved: canReturnApprovedDocument(user, payload),
      canStartCountersign: canStartCountersign(user, payload),
      canIssue: canIssueDocument(user, payload),
      canStartRevision: canStartDocumentRevision(user, payload),
    });
}

async function handleDocumentDepartmentAssign(req, res, user, id) {
  if (!isAdmin(user)) {
    sendJson(res, 403, { error: "Only admin can assign document department" });
    return;
  }

  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};
  const nextDepartment = String(body.department || "").trim();

  if (!nextDepartment) {
    sendJson(res, 400, { error: "Department cannot be empty" });
    return;
  }

  if (!isExistingSpecialAccountDepartment(nextDepartment)) {
    sendJson(res, 400, { error: `归属部门「${nextDepartment}」不在文件专项有效业务部门中，请先在文件专项组织架构中维护` });
    return;
  }

  const doc = readDocumentById(id);
  if (!doc) {
    sendJson(res, 404, { error: "Document not found" });
    return;
  }

  const oldDepartment = String(doc.department || "").trim();
  const currentRevision = normalizeRevision(doc.revision, doc.saveVersion || 0);
  if (body.baseRevision !== undefined && body.baseRevision !== null && body.baseRevision !== "" && normalizeRevision(body.baseRevision, -1) !== currentRevision) {
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      error: "文件已被其他人更新，请刷新后再分配部门",
      id: doc.id,
      currentRevision,
      currentUpdatedAt: doc.updatedAt,
      currentUpdatedBy: doc.updatedBy,
    });
    return;
  }

  if (oldDepartment === nextDepartment) {
    sendJson(res, 200, {
      ok: true,
      unchanged: true,
      id: doc.id,
      department: nextDepartment,
      document: toDocumentListItem(doc, user, null),
    });
    return;
  }

  const now = new Date().toISOString();
  doc.department = nextDepartment;
  doc.revision = currentRevision + 1;
  doc.updatedAt = now;
  doc.updatedBy = user.username;
  doc.workflow = normalizeWorkflow(doc.workflow, user);
  doc.workflow.lastActionAt = now;
  doc.workflow.lastActionBy = user.username;

  const saved = writeDocument(doc);
  writeDocumentMeta(saved);
  writeDocumentSnapshot(saved, "dept-assign");

  sendJson(res, 200, {
    ok: true,
    id: saved.id,
    oldDepartment,
    department: saved.department,
    updatedAt: saved.updatedAt,
    updatedBy: saved.updatedBy,
    revision: saved.revision,
    checksum: saved.checksum,
    document: toDocumentListItem(saved, user, null),
  });
}

async function handleDocumentSubmit(req, res, user, id) {
  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};
  const doc = readDocumentById(id);
  if (!doc) {
    sendJson(res, 404, { error: "Document not found" });
    return;
  }

  if (!canSubmitDocument(user, doc)) {
    sendJson(res, 403, { error: "Document cannot be submitted" });
    return;
  }

  const currentRevision = normalizeRevision(doc.revision, doc.saveVersion || 0);
  if (body.baseRevision !== undefined && body.baseRevision !== null && body.baseRevision !== "" && normalizeRevision(body.baseRevision, -1) !== currentRevision) {
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      error: "文件已被其他人更新，请刷新后再提交",
      id: doc.id,
      currentRevision,
      currentUpdatedAt: doc.updatedAt,
      currentUpdatedBy: doc.updatedBy,
    });
    return;
  }

  const now = new Date().toISOString();
  doc.revision = currentRevision + 1;
  doc.updatedAt = now;
  doc.updatedBy = user.username;
  doc.workflow = normalizeWorkflow(doc.workflow, user);
  if (doc.workflow.countersignedAt) {
    for (const key of ["countersignedAt", "countersignedBy", "countersignVersion", "countersignReference", "countersignSourceRevision", "countersignSourceChecksum"]) delete doc.workflow[key];
  }
  doc.workflow.status = "submitted";
  doc.workflow.submittedAt = now;
  doc.workflow.submittedBy = user.username;
  doc.workflow.reviewedAt = "";
  doc.workflow.reviewedBy = "";
  doc.workflow.reviewNote = "";
  doc.workflow.lastActionAt = now;
  doc.workflow.lastActionBy = user.username;

  const saved = writeDocument(doc);
  Object.assign(doc, saved);
  writeDocumentMeta(doc);
  writeDocumentSnapshot(doc, "submit");

  sendJson(res, 200, {
    ok: true,
    id: doc.id,
    revision: doc.revision,
    checksum: doc.checksum,
    workflow: doc.workflow,
    canEdit: canEditDocument(user, doc),
    canDelete: canDeleteDocument(user, doc),
    canSubmit: canSubmitDocument(user, doc),
    canReview: canReviewDocument(user, doc),
    canReturnApproved: canReturnApprovedDocument(user, doc),
    canStartCountersign: canStartCountersign(user, doc),
    canIssue: canIssueDocument(user, doc),
    canStartRevision: canStartDocumentRevision(user, doc),
  });
}

function uniqueRevisionDocumentId(sourceDoc) {
  const base = sanitizeId(`${sourceDoc.id || sourceDoc.docNo || sourceDoc.title || "document"}-revision-${Date.now().toString(36)}`);
  let id = base;
  let index = 1;
  while (fs.existsSync(documentPath(id))) {
    id = sanitizeId(`${base}-${index}`);
    index += 1;
  }
  return id;
}

async function handleDocumentRevisionStart(req, res, user, id) {
  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};
  const sourceDoc = readDocumentById(id);
  if (!sourceDoc) {
    sendJson(res, 404, { error: "Document not found" });
    return;
  }

  if (!canStartDocumentRevision(user, sourceDoc)) {
    sendJson(res, 403, { error: "Document cannot start revision in current state" });
    return;
  }

  const currentRevision = normalizeRevision(sourceDoc.revision, sourceDoc.saveVersion || 0);
  if (body.baseRevision !== undefined && body.baseRevision !== null && body.baseRevision !== "" && normalizeRevision(body.baseRevision, -1) !== currentRevision) {
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      error: "文件已被其他人更新，请刷新后再发起修订",
      id: sourceDoc.id,
      currentRevision,
      currentUpdatedAt: sourceDoc.updatedAt,
      currentUpdatedBy: sourceDoc.updatedBy,
    });
    return;
  }

  const reason = String(body.reason || "").trim();
  if (!reason) {
    sendJson(res, 400, { error: "请填写修订原因" });
    return;
  }

  // A retry or a second simultaneous click must not fork the same release twice.
  if (!docMetaCacheReady) warmDocMetaCache();
  for (const candidate of docMetaCache.values()) {
    if (candidate.revisionSource?.id !== sourceDoc.id || candidate.workflow?.status === "issued") continue;
    if (!canViewDocument(user, candidate)) {
      return sendJson(res, 409, { error: "此文件已有进行中的修订" });
    }
    return sendJson(res, 200, {
      ok: true,
      existing: true,
      id: candidate.id,
      sourceId: sourceDoc.id,
      document: toDocumentListItem(candidate, user, null),
      source: toDocumentListItem(sourceDoc, user, null),
    });
  }

  const now = new Date().toISOString();
  const nextId = uniqueRevisionDocumentId(sourceDoc);
  const nextTitle = String(body.title || `${sourceDoc.title || sourceDoc.docNo || sourceDoc.id}（修订稿）`).trim();
  const sourceWorkflow = normalizeWorkflow(sourceDoc.workflow, user);
  const revisionDoc = normalizeDocument(
    {
      id: nextId,
      title: nextTitle,
      docNo: sourceDoc.docNo || "",
      version: Number(sourceDoc.version || 1) + 1,
      saveVersion: 1,
      revision: 1,
      updatedAt: now,
      updatedBy: user.username,
      owner: user.username,
      department: sourceDoc.department,
      access: normalizeAccess(sourceDoc.access),
      workflow: normalizeWorkflow({ status: "draft", lastActionAt: now, lastActionBy: user.username }, user),
      templateKey: normalizeTemplateKey(sourceDoc.templateKey, "standard-sipoc"),
      html: sourceDoc.html || "",
      source: sourceDoc.source || "editor",
      revisionSource: {
        id: sourceDoc.id,
        title: sourceDoc.title || "",
        docNo: sourceDoc.docNo || "",
        version: sourceDoc.version || 1,
        saveVersion: sourceDoc.saveVersion || 1,
        revision: currentRevision,
        approvedAt: sourceWorkflow.reviewedAt || "",
        approvedBy: sourceWorkflow.reviewedBy || "",
        startedAt: now,
        startedBy: user.username,
        reason,
      },
    },
    user
  );

  const saved = writeDocument(revisionDoc);
  writeDocumentMeta(saved);
  writeDocumentSnapshot(saved, "start-revision");
  writeDocumentSnapshot(sourceDoc, "start-revision-source");

  sendJson(res, 201, {
    ok: true,
    id: saved.id,
    sourceId: sourceDoc.id,
    document: toDocumentListItem(saved, user, null),
    source: toDocumentListItem(sourceDoc, user, null),
  });
}

async function handleDocumentReview(req, res, user, id) {
  if (!isAdmin(user)) {
    sendJson(res, 403, { error: "Only admin can review documents" });
    return;
  }

  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body;

  const action = body.action === "approve" ? "approve" : body.action === "return" ? "return" : "";
  if (!action) {
    sendJson(res, 400, { error: "Invalid review action" });
    return;
  }

  const doc = readDocumentById(id);
  if (!doc) {
    sendJson(res, 404, { error: "Document not found" });
    return;
  }

  const previousStatus = normalizeWorkflow(doc.workflow, user).status;
  const isApprovedReturn = action === "return" && ["approved", "countersigning"].includes(previousStatus);
  const isSubmittedReview = previousStatus === "submitted";
  if ((action === "approve" && !canReviewDocument(user, doc))
    || (action === "return" && !isSubmittedReview && !canReturnApprovedDocument(user, doc))) {
    sendJson(res, 403, { error: "Document is not in reviewable state" });
    return;
  }

  if (isSubmittedReview && !Number.isSafeInteger(body.baseRevision)) {
    return sendJson(res, 400, { error: "审核时请提供已查阅的文件版本" });
  }
  const currentRevision = normalizeRevision(doc.revision, doc.saveVersion || 0);
  if (body.baseRevision !== undefined && body.baseRevision !== null && body.baseRevision !== "" && normalizeRevision(body.baseRevision, -1) !== currentRevision) {
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      error: "文件已被其他人更新，请刷新后再审核",
      id: doc.id,
      currentRevision,
      currentUpdatedAt: doc.updatedAt,
      currentUpdatedBy: doc.updatedBy,
    });
    return;
  }

  const now = new Date().toISOString();
  doc.revision = currentRevision + 1;
  doc.updatedAt = now;
  doc.updatedBy = user.username;
  doc.workflow = normalizeWorkflow(doc.workflow, user);
  doc.workflow.status = action === "approve" ? "approved" : "returned";
  doc.workflow.reviewedAt = now;
  doc.workflow.reviewedBy = user.username;
  doc.workflow.reviewNote = String(body.note || "").trim();
  doc.workflow.returnedFrom = action === "return" ? previousStatus : "";
  doc.workflow.lastActionAt = now;
  doc.workflow.lastActionBy = user.username;

  const saved = writeDocument(doc);
  Object.assign(doc, saved);
  writeDocumentMeta(doc);
  writeDocumentSnapshot(doc, isApprovedReturn ? "return-approved" : action);

  sendJson(res, 200, {
    ok: true,
    id: doc.id,
    revision: doc.revision,
    checksum: doc.checksum,
    workflow: doc.workflow,
    canEdit: canEditDocument(user, doc),
    canDelete: canDeleteDocument(user, doc),
    canSubmit: canSubmitDocument(user, doc),
    canReview: canReviewDocument(user, doc),
    canReturnApproved: canReturnApprovedDocument(user, doc),
    canStartCountersign: canStartCountersign(user, doc),
    canIssue: canIssueDocument(user, doc),
    canStartRevision: canStartDocumentRevision(user, doc),
  });
}

async function handleDocumentRelease(req, res, user, id, action) {
  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};
  // Read the live document after the asynchronous body read. Validation,
  // transition and persistence run together before another request can act.
  const doc = readDocumentById(id);
  if (!doc || !canViewDocument(user, doc)) return sendJson(res, 404, { error: "找不到该文件" });
  const starting = action === "countersign";
  if (!isAdmin(user) && !(starting && !isReadOnlyUser(user) && doc.owner === user.username)) {
    return sendJson(res, 403, { error: starting ? "仅编制人或管理员可登记会签" : "仅体系工程师可确认发行" });
  }
  if (!Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0) {
    return sendJson(res, 400, { error: "请提供当前文件版本" });
  }
  if (doc.revision !== body.baseRevision || !(starting ? canStartCountersign(user, doc) : canIssueDocument(user, doc))) {
    return sendJson(res, 409, { conflict: true, currentRevision: doc.revision, error: "文件状态或版本已变化，请刷新后重试" });
  }
  if (!starting && doc.workflow.countersignVersion !== doc.saveVersion) {
    return sendJson(res, 409, { error: "当前正文与发起会签时的版本不同，无法确认发行" });
  }
  const reference = body.reference == null ? "" : body.reference;
  if (typeof reference !== "string" || reference.length > 200 || /[\u0000-\u001f\u007f]/.test(reference)) {
    return sendJson(res, 400, { error: "会签单号须为不超过 200 个字符的单行文本" });
  }
  const now = new Date().toISOString();
  if (starting) {
    Object.assign(doc.workflow, {
      status: "countersigning", countersignedAt: now, countersignedBy: user.username,
      countersignReference: reference.trim(), countersignVersion: doc.saveVersion,
      countersignSourceRevision: doc.revision, countersignSourceChecksum: doc.checksum,
    });
  } else {
    Object.assign(doc.workflow, {
      status: "issued", issuedAt: now, issuedBy: user.username, issuedVersion: doc.saveVersion,
      issueReference: reference.trim() || doc.workflow.countersignReference,
      issueSourceRevision: doc.revision, issueSourceChecksum: doc.checksum,
    });
  }
  doc.revision += 1;
  doc.updatedAt = doc.workflow.lastActionAt = now;
  doc.updatedBy = doc.workflow.lastActionBy = user.username;
  const saved = writeDocument(doc);
  writeDocumentMeta(saved);
  writeDocumentSnapshot(saved, action);
  sendJson(res, 200, { ok: true, id: saved.id, revision: saved.revision, workflow: saved.workflow,
    document: toDocumentListItem(saved, user, null) });
}

function adminLedgerImportDetails(input, approvedBy, existingDetails = []) {
  const details = normalizeAdminLedgerDetails(existingDetails);
  for (const incoming of normalizeAdminLedgerDetails(input?.details)) {
    if (!incoming.value && details.length) continue;
    const current = details.find((detail) => detail.label === incoming.label);
    if (current) current.value = incoming.value;
    else details.push(incoming);
  }
  const approver = trimLedgerText(approvedBy, 160);
  if (!approver) return details;
  const current = details.find((detail) => detail.label === "批准人");
  if (current) current.value = approver;
  else details.push({ label: "批准人", value: approver });
  return details.slice(0, 64);
}

async function handleDocumentLedgerImport(req, res, user, id) {
  if (!isAdmin(user)) {
    sendJson(res, 403, { error: "Only admin can import approved documents into the ledger" });
    return;
  }
  const bodyState = await readJsonBody(req, res);
  if (!bodyState.ok) return;
  const body = bodyState.body || {};
  let releaseOverrideLock = null;
  try {
    releaseOverrideLock = await acquireAdminLedgerOverrideLock();
    const doc = readDocumentById(id);
    if (!doc) {
      sendJson(res, 404, { error: "Document not found" });
      return;
    }
    const workflow = normalizeWorkflow(doc.workflow, user);
    if (!APPROVED_WORKFLOW_STATUSES.includes(workflow.status)) {
      sendJson(res, 422, { error: "仅审核通过的内部文件可以导入台账" });
      return;
    }
    const documentRevision = normalizeRevision(doc.revision, doc.saveVersion || 0);
    const requestedDocumentRevision = Number(body.baseDocumentRevision);
    if (!Number.isInteger(requestedDocumentRevision) || requestedDocumentRevision !== documentRevision) {
      sendJson(res, 409, {
        error: "文件已被其他操作更新，请刷新后重新导入",
        currentDocumentRevision: documentRevision,
        currentDocumentChecksum: doc.checksum,
      });
      return;
    }

    const catalog = readAdminLedgerCatalog();
    const overrideStore = readAdminLedgerOverrideStore();
    const requestedLedgerRevision = Number(body.baseLedgerRevision);
    if (!Number.isInteger(requestedLedgerRevision) || requestedLedgerRevision !== catalog.revision) {
      sendJson(res, 409, {
        error: "台账已被其他操作更新，请刷新后重新导入",
        revision: catalog.revision,
      });
      return;
    }
    const existingBindingEntry = Object.entries(overrideStore.bindings).find(([, binding]) => (
      binding?.origin?.sourceDocumentId === doc.id
    ));
    let reconfirmLedgerId = "";
    let reconfirmBinding = null;
    let reconfirmRecord = null;
    if (existingBindingEntry) {
      reconfirmLedgerId = existingBindingEntry[0];
      reconfirmBinding = normalizeAdminLedgerBinding(existingBindingEntry[1], reconfirmLedgerId);
      reconfirmRecord = overrideStore.createdRecords[reconfirmLedgerId] || null;
      const approval = adminLedgerSourceApproval(reconfirmBinding);
      if (!isApprovedDocumentLedgerBinding(reconfirmBinding) || approval.valid || !reconfirmRecord) {
        sendJson(res, 409, {
          error: "该文件已导入台账，不能重复导入",
          ledgerId: reconfirmLedgerId,
          binding: deriveAdminLedgerBinding(reconfirmBinding),
          revision: catalog.revision,
        });
        return;
      }
    }

    const ledgerType = trimLedgerText(body.ledgerType, 80);
    if (!ADMIN_LEDGER_IMPORT_TYPE_KEYS.includes(ledgerType)) {
      sendJson(res, 400, { error: "请选择有效的内部文件台账分类", importSchemas: ADMIN_LEDGER_IMPORT_SCHEMAS });
      return;
    }
    const typeConfig = ADMIN_LEDGER_CREATE_TYPES[ledgerType];
    if (reconfirmRecord && reconfirmRecord.item.ledgerType !== ledgerType) {
      sendJson(res, 400, { error: "重新确认时不可变更原台账分类" });
      return;
    }
    const fields = {
      title: trimLedgerText(body.title || doc.title, 300),
      number: trimLedgerText(body.number, 160),
      department: trimLedgerText(doc.department, 160),
      departmentLevel1: trimLedgerText(body.primaryDepartment, 160),
      departmentLevel2: trimLedgerText(body.secondaryDepartment, 160),
      version: trimLedgerText(body.version || doc.version, 80),
      owner: trimLedgerText(body.owner || doc.owner, 160),
      effectiveDate: trimLedgerText(body.effectiveAt, 80),
      createdAt: trimLedgerText(doc.createdAt, 80),
      approvedAt: trimLedgerText(workflow.reviewedAt, 80),
      publishedAt: "",
      effectiveAt: trimLedgerText(body.effectiveAt, 80),
      revisedAt: "",
      obsoleteAt: "",
      status: "待上传受控版",
      risk: "",
    };
    if (!fields.title) {
      sendJson(res, 400, { error: "文件名称不能为空" });
      return;
    }
    if (!fields.number) {
      sendJson(res, 400, { error: "文件编号不能为空" });
      return;
    }
    const invalidEventField = ADMIN_LEDGER_EVENT_FIELDS.find((field) => !isValidAdminLedgerEventDate(fields[field]));
    if (invalidEventField) {
      sendJson(res, 400, { error: `${invalidEventField} 必须为空值或有效日期` });
      return;
    }
    if (fields.number && catalog.items.some((item) => (
      item.id !== reconfirmLedgerId && item.ledgerType === ledgerType && item.number === fields.number
    ))) {
      sendJson(res, 409, { error: "该台账分类中已存在相同文件编号" });
      return;
    }

    const now = new Date().toISOString();
    const details = adminLedgerImportDetails(body, workflow.reviewedBy, reconfirmRecord?.item?.details);
    if (reconfirmRecord && reconfirmBinding) {
      const ledgerId = reconfirmLedgerId;
      const recordRevision = Math.max(0, Math.trunc(Number(reconfirmRecord.recordRevision) || 0)) + 1;
      const reconfirmFields = {
        ...fields,
        createdAt: reconfirmRecord.item.createdAt || fields.createdAt,
        publishedAt: reconfirmRecord.item.publishedAt,
        revisedAt: reconfirmRecord.item.revisedAt,
        obsoleteAt: reconfirmRecord.item.obsoleteAt,
        risk: reconfirmRecord.item.risk,
      };
      const item = normalizeAdminLedgerItem({
        ...reconfirmRecord.item,
        id: ledgerId,
        ledgerType,
        ledgerLabel: typeConfig.label,
        group: typeConfig.group,
        ...reconfirmFields,
        sourceSheet: "审核导入",
        sourceRow: 0,
        details,
      }, 0);
      const binding = normalizeAdminLedgerBinding({
        ...reconfirmBinding,
        origin: {
          kind: "approved-document",
          sourceDocumentId: doc.id,
          sourceRevision: documentRevision,
          sourceChecksum: doc.checksum,
          approvedAt: workflow.reviewedAt,
          approvedBy: workflow.reviewedBy,
        },
        control: {
          ...reconfirmBinding.control,
          state: "pending_file",
          currentFileId: "",
        },
        updatedAt: now,
        updatedBy: user.username,
      }, ledgerId);
      overrideStore.createdRecords[ledgerId] = {
        ...reconfirmRecord,
        item,
        recordRevision,
        updatedAt: now,
        updatedBy: user.username,
      };
      overrideStore.bindings[ledgerId] = binding;
      overrideStore.revision += 1;
      overrideStore.updatedAt = now;
      overrideStore.updatedBy = user.username;
      overrideStore.history.push({
        action: "reconfirm-approved-document",
        id: ledgerId,
        recordRevision,
        updatedAt: now,
        updatedBy: user.username,
        baseRevision: requestedLedgerRevision,
        baseDocumentRevision: requestedDocumentRevision,
        before: {
          origin: reconfirmBinding.origin,
          control: reconfirmBinding.control,
          status: reconfirmRecord.item.status,
        },
        after: {
          origin: binding.origin,
          control: binding.control,
          status: item.status,
          fields: Object.fromEntries(ADMIN_LEDGER_EDITABLE_FIELDS.map((field) => [field, item[field]])),
          details: Object.fromEntries(item.details.map((detail) => [detail.label, detail.value])),
        },
      });
      const savedStore = saveAdminLedgerOverrideStore(overrideStore);
      const savedCatalog = readAdminLedgerCatalog();
      sendJson(res, 200, {
        ok: true,
        reconfirmed: true,
        revision: savedStore.revision,
        recordRevision,
        item: savedCatalog.items.find((entry) => entry.id === ledgerId),
        binding: savedStore.bindings[ledgerId],
        importSchemas: ADMIN_LEDGER_IMPORT_SCHEMAS,
      });
      return;
    }

    const ledgerId = `ledger-manual-${crypto.randomUUID()}`;
    const item = normalizeAdminLedgerItem({
      id: ledgerId,
      ledgerType,
      ledgerLabel: typeConfig.label,
      group: typeConfig.group,
      ...fields,
      sourceSheet: "审核导入",
      sourceRow: 0,
      details,
    }, 0);
    const binding = normalizeAdminLedgerBinding({
      ledgerId,
      origin: {
        kind: "approved-document",
        sourceDocumentId: doc.id,
        sourceRevision: documentRevision,
        sourceChecksum: doc.checksum,
        approvedAt: workflow.reviewedAt,
        approvedBy: workflow.reviewedBy,
      },
      control: { state: "pending_file", currentFileId: "", version: 0, files: [] },
      createdAt: now,
      createdBy: user.username,
      updatedAt: now,
      updatedBy: user.username,
    }, ledgerId);
    overrideStore.createdRecords[ledgerId] = {
      item,
      recordRevision: 0,
      createdAt: now,
      createdBy: user.username,
      updatedAt: now,
      updatedBy: user.username,
    };
    overrideStore.bindings[ledgerId] = binding;
    overrideStore.revision += 1;
    overrideStore.updatedAt = now;
    overrideStore.updatedBy = user.username;
    overrideStore.history.push({
      action: "import-approved-document",
      id: ledgerId,
      recordRevision: 0,
      updatedAt: now,
      updatedBy: user.username,
      baseRevision: requestedLedgerRevision,
      baseDocumentRevision: requestedDocumentRevision,
      origin: binding.origin,
      control: binding.control,
      after: {
        fields: Object.fromEntries(ADMIN_LEDGER_EDITABLE_FIELDS.map((field) => [field, item[field]])),
        details: Object.fromEntries(item.details.map((detail) => [detail.label, detail.value])),
      },
    });
    const savedStore = saveAdminLedgerOverrideStore(overrideStore);
    const savedCatalog = readAdminLedgerCatalog();
    sendJson(res, 201, {
      ok: true,
      revision: savedStore.revision,
      item: savedCatalog.items.find((entry) => entry.id === ledgerId),
      binding: savedStore.bindings[ledgerId],
      importSchemas: ADMIN_LEDGER_IMPORT_SCHEMAS,
    });
  } catch (error) {
    console.error("[AdminLedger] Failed to import approved document:", error.message);
    sendJson(res, error?.code === "ADMIN_LEDGER_LOCK_TIMEOUT" ? 503 : 500, {
      error: error.message || "审核文件导入台账失败",
    });
  } finally {
    releaseOverrideLock?.();
  }
}

function requestRevisionHeader(req, names) {
  for (const name of names) {
    const raw = req.headers[name];
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") return Number(raw);
  }
  return Number.NaN;
}

async function handleAdminLedgerControlledFileUpload(req, res, user, ledgerId) {
  if (!isAdmin(user)) {
    sendJson(res, 403, { error: "Only admin can upload controlled files" });
    return;
  }
  const contentType = String(req.headers["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/pdf") {
    sendJson(res, 415, { error: "Content-Type must be application/pdf" });
    return;
  }
  const contentLength = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_CONTROLLED_FILE_SIZE) {
    sendJson(res, 413, { error: `File too large. Max size is ${MAX_CONTROLLED_FILE_SIZE} bytes` });
    return;
  }
  let rawBuffer;
  try {
    rawBuffer = await readBody(req, MAX_CONTROLLED_FILE_SIZE);
  } catch (error) {
    sendJson(res, error?.code === "BODY_TOO_LARGE" ? 413 : 400, { error: error.message || "File upload failed" });
    return;
  }
  if (!rawBuffer || rawBuffer.length < 5) {
    sendJson(res, 400, { error: "Empty file" });
    return;
  }
  if (rawBuffer.length > MAX_CONTROLLED_FILE_SIZE) {
    sendJson(res, 413, { error: `File too large. Max size is ${MAX_CONTROLLED_FILE_SIZE} bytes` });
    return;
  }
  if (!isPdfBuffer(rawBuffer)) {
    sendJson(res, 415, { error: "Only PDF controlled files are allowed" });
    return;
  }

  const requestedLedgerRevision = requestRevisionHeader(req, ["x-base-revision", "x-base-ledger-revision"]);
  const requestedRecordRevision = requestRevisionHeader(req, ["x-base-record-revision"]);
  if (!Number.isInteger(requestedLedgerRevision) || !Number.isInteger(requestedRecordRevision)) {
    sendJson(res, 400, { error: "X-Base-Revision and X-Base-Record-Revision are required" });
    return;
  }

  let releaseOverrideLock = null;
  let tempPath = "";
  let finalPath = "";
  let persisted = false;
  try {
    releaseOverrideLock = await acquireAdminLedgerOverrideLock();
    const catalog = readAdminLedgerCatalog();
    const current = catalog.items.find((item) => item.id === ledgerId);
    if (!current) {
      sendJson(res, 404, { error: "台账记录不存在" });
      return;
    }
    if (requestedLedgerRevision !== catalog.revision) {
      sendJson(res, 409, { error: "台账已被其他操作更新，请刷新后重新上传", revision: catalog.revision });
      return;
    }
    if (requestedRecordRevision !== current.recordRevision) {
      sendJson(res, 409, {
        error: "该台账记录已被其他操作更新，请重新打开后上传",
        revision: catalog.revision,
        recordRevision: current.recordRevision,
      });
      return;
    }

    const overrideStore = readAdminLedgerOverrideStore();
    const now = new Date().toISOString();
    const existingBinding = overrideStore.bindings[ledgerId];
    const binding = existingBinding
      ? normalizeAdminLedgerBinding(existingBinding, ledgerId)
      : normalizeAdminLedgerBinding({
          ledgerId,
          origin: { kind: "manual-ledger" },
          control: { state: "pending_file", currentFileId: "", version: 0, files: [] },
          createdAt: now,
          createdBy: user.username,
          updatedAt: now,
          updatedBy: user.username,
        }, ledgerId);

    if (binding.origin.sourceDocumentId) {
      const approval = adminLedgerSourceApproval(binding);
      if (!approval.valid) {
        sendJson(res, 409, {
          error: "来源文件的审批状态或版本已变化，不能继续上传受控盖章文件",
          sourceDocumentId: binding.origin.sourceDocumentId,
          sourceRevision: approval.sourceRevision,
          sourceStatus: approval.sourceStatus,
        });
        return;
      }
    }

    const fileId = crypto.randomBytes(16).toString("hex");
    const storageName = `${fileId}.pdf`;
    const requestedName = safeAttachmentFileName(req.headers["x-file-name"] || `${current.number || current.title || "受控文件"}.pdf`);
    const fileName = requestedName.toLowerCase().endsWith(".pdf") ? requestedName : `${requestedName}.pdf`;
    const nextVersion = Math.max(0, binding.control.version) + 1;
    const file = normalizeAdminLedgerControlledFile({
      fileId,
      storageName,
      name: fileName,
      size: rawBuffer.length,
      checksum: crypto.createHash("sha256").update(rawBuffer).digest("hex"),
      version: nextVersion,
      uploadedAt: now,
      uploadedBy: user.username,
    }, binding.control.files.length);
    tempPath = path.join(CONTROLLED_FILES_DIR, `.${storageName}.${process.pid}.${Date.now()}.tmp`);
    finalPath = path.join(CONTROLLED_FILES_DIR, storageName);
    fs.writeFileSync(tempPath, rawBuffer, { flag: "wx", mode: 0o600 });
    fs.renameSync(tempPath, finalPath);
    tempPath = "";

    const previousControl = binding.control;
    const nextBinding = normalizeAdminLedgerBinding({
      ...binding,
      control: {
        state: "controlled",
        currentFileId: fileId,
        version: nextVersion,
        files: [...binding.control.files, file],
      },
      updatedAt: now,
      updatedBy: user.username,
    }, ledgerId);
    overrideStore.bindings[ledgerId] = nextBinding;
    let resultingRecordRevision = current.recordRevision;
    const importedRecord = overrideStore.createdRecords[ledgerId];
    if (importedRecord && nextBinding.origin.kind === "approved-document") {
      resultingRecordRevision = current.recordRevision + 1;
      overrideStore.createdRecords[ledgerId] = {
        ...importedRecord,
        item: normalizeAdminLedgerItem({ ...importedRecord.item, status: "已受控" }, 0),
        recordRevision: resultingRecordRevision,
        updatedAt: now,
        updatedBy: user.username,
      };
    }
    overrideStore.revision += 1;
    overrideStore.updatedAt = now;
    overrideStore.updatedBy = user.username;
    overrideStore.history.push({
      action: "controlled-file-upload",
      id: ledgerId,
      recordRevision: resultingRecordRevision,
      updatedAt: now,
      updatedBy: user.username,
      baseRevision: requestedLedgerRevision,
      baseRecordRevision: requestedRecordRevision,
      before: { control: previousControl, status: current.status },
      after: {
        control: nextBinding.control,
        file,
        status: importedRecord && nextBinding.origin.kind === "approved-document" ? "已受控" : current.status,
      },
    });
    const savedStore = saveAdminLedgerOverrideStore(overrideStore);
    persisted = true;
    const savedCatalog = readAdminLedgerCatalog();
    sendJson(res, 201, {
      ok: true,
      revision: savedStore.revision,
      recordRevision: resultingRecordRevision,
      item: savedCatalog.items.find((item) => item.id === ledgerId),
      binding: savedStore.bindings[ledgerId],
      file: {
        ...file,
        url: `/api/admin/ledgers/${encodeURIComponent(ledgerId)}/controlled-files/${encodeURIComponent(file.fileId)}`,
      },
      controlledFileUrl: `/api/admin/ledgers/${encodeURIComponent(ledgerId)}/controlled-file`,
    });
  } catch (error) {
    if (!persisted) {
      for (const filePath of [tempPath, finalPath]) {
        if (!filePath) continue;
        try { fs.unlinkSync(filePath); } catch (_) {}
      }
    }
    console.error("[AdminLedger] Failed to upload controlled file:", error.message);
    sendJson(res, error?.code === "ADMIN_LEDGER_LOCK_TIMEOUT" ? 503 : 500, {
      error: error.message || "受控文件上传失败",
    });
  } finally {
    releaseOverrideLock?.();
  }
}

function handleAdminLedgerControlledFileGet(req, res, user, ledgerId, requestedFileId = "") {
  if (!isAdmin(user)) {
    sendJson(res, 403, { error: "Admin only" });
    return;
  }
  const catalog = readAdminLedgerCatalog();
  if (!catalog.items.some((item) => item.id === ledgerId)) {
    sendText(res, 404, "Not Found");
    return;
  }
  const store = readAdminLedgerOverrideStore();
  const binding = store.bindings[ledgerId] ? normalizeAdminLedgerBinding(store.bindings[ledgerId], ledgerId) : null;
  if (!requestedFileId) {
    const approval = adminLedgerSourceApproval(binding);
    if (approval.required && !approval.valid) {
      sendJson(res, 409, {
        error: "来源文件的审批状态或版本已变化，当前受控文件待重新确认",
        sourceStatus: approval.sourceStatus,
        sourceRevision: approval.sourceRevision,
      });
      return;
    }
  }
  const fileId = trimLedgerText(requestedFileId || binding?.control?.currentFileId, 80);
  const file = binding?.control?.files.find((entry) => entry.fileId === fileId);
  if (!file) {
    sendText(res, 404, "Not Found");
    return;
  }
  const root = path.resolve(CONTROLLED_FILES_DIR);
  const filePath = path.resolve(path.join(root, file.storageName));
  if (!filePath.startsWith(`${root}${path.sep}`) || !fs.existsSync(filePath)) {
    sendText(res, 404, "Not Found");
    return;
  }
  const stat = fs.statSync(filePath);
  const encodedName = encodeURIComponent(file.name || `${ledgerId}.pdf`);
  res.writeHead(200, {
    "Content-Type": "application/pdf",
    "Content-Length": stat.size,
    "Content-Disposition": `inline; filename*=UTF-8''${encodedName}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    ...(file.checksum ? { ETag: `"sha256-${file.checksum}"` } : {}),
  });
  if (req.method === "HEAD") res.end();
  else fs.createReadStream(filePath).pipe(res);
}

function handleAdminLedgerHistoryGet(req, res, user, ledgerId) {
  if (!isAdmin(user)) {
    sendJson(res, 403, { error: "Admin only" });
    return;
  }
  const catalog = readAdminLedgerCatalog();
  const item = catalog.items.find((entry) => entry.id === ledgerId);
  if (!item) {
    sendJson(res, 404, { error: "台账记录不存在" });
    return;
  }
  const store = readAdminLedgerOverrideStore();
  const storedBinding = store.bindings[ledgerId] ? normalizeAdminLedgerBinding(store.bindings[ledgerId], ledgerId) : null;
  const binding = deriveAdminLedgerBinding(storedBinding);
  const files = (binding?.control?.files || []).map((file) => ({
    ...file,
    url: `/api/admin/ledgers/${encodeURIComponent(ledgerId)}/controlled-files/${encodeURIComponent(file.fileId)}`,
  }));
  const items = store.history
    .filter((entry) => entry?.id === ledgerId)
    .slice()
    .reverse()
    .map((entry) => {
      const fileId = trimLedgerText(entry?.after?.file?.fileId, 80);
      return fileId
        ? {
            ...entry,
            fileUrl: `/api/admin/ledgers/${encodeURIComponent(ledgerId)}/controlled-files/${encodeURIComponent(fileId)}`,
          }
        : entry;
    });
  const responseBinding = binding
    ? { ...binding, control: { ...binding.control, files } }
    : null;
  sendJson(res, 200, { ok: true, revision: store.revision, item, binding: responseBinding, files, items });
}

const handleAccountAvatar = createAvatarHandler(path.join(DATA_ROOT, "account-avatars"), getUserFromSession);
const handleSopGuide = createSopGuideHandler({
  dataRoot: DATA_ROOT, readBody, readZipEntryBuffer, decodeXmlText, sendJson, isAdmin,
});

async function handleApi(req, url, res) {
  const apiPath = (url.pathname || "").replace(/\/+$/, "");
  if (apiPath === "/api/portal/self-profile") {
    await handlePortalSelfProfile(req, res);
    return true;
  }
  if (apiPath === "/api/me/avatar") {
    await handleAccountAvatar(req, res);
    return true;
  }
  const sopGuide = /^\/api\/platform\/sop-guide(?:\/(content|download))?$/.exec(apiPath);
  if (sopGuide) {
    const user = requireAuth(req, res);
    if (user) await handleSopGuide(req, res, user, sopGuide[1]);
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      service: APP_NAME,
      now: new Date().toISOString(),
      ...buildRuntimeInfo(),
    });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/build-info") {
    sendJson(res, 200, {
      ok: true,
      service: APP_NAME,
      now: new Date().toISOString(),
      ...buildRuntimeInfo(),
    });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/login") {
    await handleLogin(req, res);
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/logout") {
    handleLogout(req, res);
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/session") {
    sendJson(res, 200, { user: getUserFromSession(req) });
    return true;
  }

  const adminLedgerControlledFilesMatch = apiPath.match(/^\/api\/admin\/ledgers\/([^/]+)\/controlled-files$/);
  if (req.method === "POST" && adminLedgerControlledFilesMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const ledgerId = safeDecodeURIComponent(adminLedgerControlledFilesMatch[1]);
    await handleAdminLedgerControlledFileUpload(req, res, user, ledgerId);
    return true;
  }

  const adminLedgerControlledFileVersionMatch = apiPath.match(/^\/api\/admin\/ledgers\/([^/]+)\/controlled-files\/([^/]+)$/);
  if ((req.method === "GET" || req.method === "HEAD") && adminLedgerControlledFileVersionMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const ledgerId = safeDecodeURIComponent(adminLedgerControlledFileVersionMatch[1]);
    const fileId = safeDecodeURIComponent(adminLedgerControlledFileVersionMatch[2]);
    handleAdminLedgerControlledFileGet(req, res, user, ledgerId, fileId);
    return true;
  }

  const adminLedgerControlledFileMatch = apiPath.match(/^\/api\/admin\/ledgers\/([^/]+)\/controlled-file$/);
  if ((req.method === "GET" || req.method === "HEAD") && adminLedgerControlledFileMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const ledgerId = safeDecodeURIComponent(adminLedgerControlledFileMatch[1]);
    handleAdminLedgerControlledFileGet(req, res, user, ledgerId);
    return true;
  }

  const adminLedgerHistoryMatch = apiPath.match(/^\/api\/admin\/ledgers\/([^/]+)\/history$/);
  if (req.method === "GET" && adminLedgerHistoryMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const ledgerId = safeDecodeURIComponent(adminLedgerHistoryMatch[1]);
    handleAdminLedgerHistoryGet(req, res, user, ledgerId);
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/admin/ledgers") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Admin only" });
      return true;
    }
    try {
      sendJson(res, 200, readAdminLedgerCatalog());
    } catch (error) {
      sendJson(res, 500, { error: error.message || "管理员台账数据暂时无法读取" });
    }
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/admin/ledgers") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Admin only" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    let releaseOverrideLock = null;
    try {
      releaseOverrideLock = await acquireAdminLedgerOverrideLock();
      const catalog = readAdminLedgerCatalog();
      const overrideStore = readAdminLedgerOverrideStore();
      const requestedRevision = Number(bodyState.body?.baseRevision);
      if (!Number.isInteger(requestedRevision) || requestedRevision !== catalog.revision) {
        sendJson(res, 409, {
          error: "台账已被其他操作更新，请刷新后重新新增",
          revision: catalog.revision,
        });
        return true;
      }
      const input = bodyState.body?.item && typeof bodyState.body.item === "object" && !Array.isArray(bodyState.body.item)
        ? bodyState.body.item
        : bodyState.body;
      const ledgerType = trimLedgerText(input?.ledgerType, 80);
      const typeConfig = ADMIN_LEDGER_CREATE_TYPES[ledgerType];
      if (!typeConfig) {
        sendJson(res, 400, { error: "请选择有效的台账分类" });
        return true;
      }
      const fields = {};
      for (const field of ADMIN_LEDGER_EDITABLE_FIELDS) {
        fields[field] = trimLedgerText(input?.[field], adminLedgerEditableFieldMaxLength(field));
      }
      if (!fields.title) {
        sendJson(res, 400, { error: "文件或记录名称不能为空" });
        return true;
      }
      const invalidEventField = ADMIN_LEDGER_EVENT_FIELDS.find((field) => !isValidAdminLedgerEventDate(fields[field]));
      if (invalidEventField) {
        sendJson(res, 400, { error: `${invalidEventField} 必须为空值或有效日期` });
        return true;
      }
      if (fields.number && catalog.items.some((item) => item.ledgerType === ledgerType && item.number === fields.number)) {
        sendJson(res, 409, { error: "该台账分类中已存在相同文件编号" });
        return true;
      }
      const details = normalizeAdminLedgerDetails(input?.details);
      const now = new Date().toISOString();
      const id = `ledger-manual-${crypto.randomUUID()}`;
      const item = normalizeAdminLedgerItem({
        id,
        ledgerType,
        ledgerLabel: typeConfig.label,
        group: typeConfig.group,
        ...fields,
        status: fields.status || "登记",
        sourceSheet: "人工新增",
        sourceRow: 0,
        details,
      }, 0);
      overrideStore.createdRecords[id] = {
        item,
        recordRevision: 0,
        createdAt: now,
        createdBy: user.username,
        updatedAt: now,
        updatedBy: user.username,
      };
      overrideStore.revision += 1;
      overrideStore.updatedAt = now;
      overrideStore.updatedBy = user.username;
      overrideStore.history.push({
        action: "create",
        id,
        recordRevision: 0,
        updatedAt: now,
        updatedBy: user.username,
        baseRevision: requestedRevision,
        after: {
          fields: Object.fromEntries(ADMIN_LEDGER_EDITABLE_FIELDS.map((field) => [field, item[field]])),
          details: Object.fromEntries(item.details.map((detail) => [detail.label, detail.value])),
        },
      });
      const savedStore = saveAdminLedgerOverrideStore(overrideStore);
      const savedCatalog = readAdminLedgerCatalog();
      sendJson(res, 201, {
        ok: true,
        revision: savedStore.revision,
        updatedAt: savedStore.updatedAt,
        updatedBy: savedStore.updatedBy,
        item: savedCatalog.items.find((entry) => entry.id === id),
        sheets: savedCatalog.sheets,
      });
    } catch (error) {
      console.error("[AdminLedger] Failed to create item:", error.message);
      sendJson(res, error?.code === "ADMIN_LEDGER_LOCK_TIMEOUT" ? 503 : 500, {
        error: error.message || "新增台账记录失败",
      });
    } finally {
      releaseOverrideLock?.();
    }
    return true;
  }

  const adminLedgerItemMatch = apiPath.match(/^\/api\/admin\/ledgers\/([^/]+)$/);
  if (req.method === "PATCH" && adminLedgerItemMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Admin only" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    let releaseOverrideLock = null;
    try {
      releaseOverrideLock = await acquireAdminLedgerOverrideLock();
      const catalog = readAdminLedgerCatalog();
      const overrideStore = readAdminLedgerOverrideStore();
      const requestedRevision = Number(bodyState.body?.baseRevision);
      if (!Number.isInteger(requestedRevision) || requestedRevision < 0 || requestedRevision > catalog.revision) {
        sendJson(res, 409, {
          error: "台账已被其他操作更新，请刷新后重新维护",
          revision: catalog.revision,
        });
        return true;
      }
      const rebasedFromRevision = requestedRevision < catalog.revision ? requestedRevision : null;
      const id = safeDecodeURIComponent(adminLedgerItemMatch[1]);
      const itemIndex = catalog.items.findIndex((item) => item.id === id);
      if (itemIndex < 0) {
        sendJson(res, 404, { error: "台账记录不存在" });
        return true;
      }
      const current = catalog.items[itemIndex];
      const createdRecord = overrideStore.createdRecords[id];
      const sourceDocument = createdRecord ? null : JSON.parse(fs.readFileSync(ADMIN_LEDGERS_FILE, "utf8"));
      const sourceItem = createdRecord
        ? normalizeAdminLedgerItem(createdRecord.item, 0)
        : (Array.isArray(sourceDocument.items) ? sourceDocument.items : [])
          .map(normalizeAdminLedgerItem)
          .find((item) => item.id === id) || current;
      const currentSourceFingerprint = createdRecord
        ? adminLedgerCreatedFingerprint(createdRecord)
        : adminLedgerSourceFingerprint(sourceItem);
      const requestedSourceFingerprint = trimLedgerText(bodyState.body?.sourceFingerprint, 160);
      const requestedRecordRevision = Number(bodyState.body?.baseRecordRevision);
      if (!Number.isInteger(requestedRecordRevision) || requestedRecordRevision !== current.recordRevision) {
        sendJson(res, 409, {
          error: "该台账记录已被其他操作更新，请重新打开后维护",
          revision: catalog.revision,
          recordRevision: current.recordRevision,
        });
        return true;
      }
      if (!requestedSourceFingerprint || requestedSourceFingerprint !== currentSourceFingerprint) {
        sendJson(res, 409, {
          error: "原始台账已重新导入，请刷新并基于最新来源维护",
          revision: catalog.revision,
          recordRevision: current.recordRevision,
          sourceFingerprint: currentSourceFingerprint,
        });
        return true;
      }
      const input = bodyState.body?.item && typeof bodyState.body.item === "object" && !Array.isArray(bodyState.body.item)
        ? bodyState.body.item
        : bodyState.body;
      const currentBinding = overrideStore.bindings[id]
        ? normalizeAdminLedgerBinding(overrideStore.bindings[id], id)
        : null;
      if (isApprovedDocumentLedgerBinding(currentBinding)
        && Object.hasOwn(input || {}, "status")
        && trimLedgerText(input.status, 120) !== current.status) {
        sendJson(res, 400, { error: "审核导入文件的状态由受控文件自动生成，不可手工修改" });
        return true;
      }
      if (Object.hasOwn(input || {}, "ledgerType") && trimLedgerText(input.ledgerType, 80) !== current.ledgerType) {
        sendJson(res, 400, { error: "来源台账分类不可修改；请在对应子目录维护记录内容" });
        return true;
      }
      const nextFields = {};
      for (const field of ADMIN_LEDGER_EDITABLE_FIELDS) {
        nextFields[field] = trimLedgerText(
          Object.hasOwn(input || {}, field) ? input[field] : current[field],
          adminLedgerEditableFieldMaxLength(field),
        );
      }
      if (!nextFields.title) {
        sendJson(res, 400, { error: "文件或记录名称不能为空" });
        return true;
      }
      const invalidEventField = ADMIN_LEDGER_EVENT_FIELDS.find((field) => (
        Object.hasOwn(input || {}, field) && !isValidAdminLedgerEventDate(nextFields[field])
      ));
      if (invalidEventField) {
        sendJson(res, 400, { error: `${invalidEventField} 必须为空值或有效日期` });
        return true;
      }
      const requestedDetails = Array.isArray(input?.details) ? input.details : current.details;
      const allowedDetailLabels = new Set(current.details.map((detail) => detail.label));
      const nextDetailValues = {};
      for (const detail of requestedDetails.slice(0, 64)) {
        const label = trimLedgerText(detail?.label, 120);
        if (!label || !allowedDetailLabels.has(label)) {
          sendJson(res, 400, { error: `扩展字段不属于来源台账：${label || "未命名字段"}` });
          return true;
        }
        nextDetailValues[label] = trimLedgerText(detail?.value, 2000);
      }
      for (const detail of current.details) {
        if (!Object.hasOwn(nextDetailValues, detail.label)) nextDetailValues[detail.label] = detail.value;
      }
      const fields = Object.fromEntries(ADMIN_LEDGER_EDITABLE_FIELDS
        .filter((field) => nextFields[field] !== sourceItem[field])
        .map((field) => [field, nextFields[field]]));
      const sourceDetailValues = Object.fromEntries(sourceItem.details.map((detail) => [detail.label, detail.value]));
      const detailValues = Object.fromEntries(Object.entries(nextDetailValues)
        .filter(([label, value]) => value !== (Object.hasOwn(sourceDetailValues, label) ? sourceDetailValues[label] : "")));
      const changedFieldNames = ADMIN_LEDGER_EDITABLE_FIELDS.filter((field) => nextFields[field] !== current[field]);
      const changedDetailLabels = current.details
        .map((detail) => detail.label)
        .filter((label) => nextDetailValues[label] !== current.details.find((detail) => detail.label === label)?.value);
      if (!changedFieldNames.length && !changedDetailLabels.length) {
        sendJson(res, 200, {
          ok: true,
          noChange: true,
          revision: catalog.revision,
          updatedAt: catalog.updatedAt,
          updatedBy: catalog.updatedBy,
          item: current,
          sheets: catalog.sheets,
        });
        return true;
      }
      const previousRecord = createdRecord || (overrideStore.records[id] && typeof overrideStore.records[id] === "object"
        ? overrideStore.records[id]
        : {});
      const now = new Date().toISOString();
      const recordRevision = Math.max(0, Math.trunc(Number(previousRecord.recordRevision) || 0)) + 1;
      if (createdRecord) {
        overrideStore.createdRecords[id] = {
          ...createdRecord,
          item: normalizeAdminLedgerItem({
            ...createdRecord.item,
            ...nextFields,
            details: current.details.map((detail) => ({ label: detail.label, value: nextDetailValues[detail.label] })),
          }, 0),
          recordRevision,
          updatedAt: now,
          updatedBy: user.username,
        };
      } else {
        overrideStore.records[id] = {
          recordRevision,
          sourceFingerprint: currentSourceFingerprint,
          fields,
          details: detailValues,
          updatedAt: now,
          updatedBy: user.username,
        };
      }
      overrideStore.revision += 1;
      overrideStore.updatedAt = now;
      overrideStore.updatedBy = user.username;
      overrideStore.history.push({
        id,
        recordRevision,
        updatedAt: now,
        updatedBy: user.username,
        baseRevision: requestedRevision,
        baseRecordRevision: requestedRecordRevision,
        sourceFingerprint: currentSourceFingerprint,
        before: {
          fields: Object.fromEntries(ADMIN_LEDGER_EDITABLE_FIELDS.map((field) => [field, current[field]])),
          details: Object.fromEntries(current.details.map((detail) => [detail.label, detail.value])),
        },
        after: { fields: nextFields, details: nextDetailValues },
        changes: {
          fields: Object.fromEntries(changedFieldNames.map((field) => [field, { before: current[field], after: nextFields[field] }])),
          details: Object.fromEntries(changedDetailLabels.map((label) => [label, {
            before: current.details.find((detail) => detail.label === label)?.value || "",
            after: nextDetailValues[label],
          }])),
        },
      });
      const savedStore = saveAdminLedgerOverrideStore(overrideStore);
      const savedCatalog = readAdminLedgerCatalog();
      const savedItem = savedCatalog.items.find((item) => item.id === id);
      sendJson(res, 200, {
        ok: true,
        revision: savedStore.revision,
        updatedAt: savedStore.updatedAt,
        updatedBy: savedStore.updatedBy,
        ...(rebasedFromRevision == null ? {} : { rebasedFromRevision }),
        item: savedItem,
        sheets: savedCatalog.sheets,
      });
    } catch (error) {
      console.error("[AdminLedger] Failed to update item:", error.message);
      sendJson(res, error?.code === "ADMIN_LEDGER_LOCK_TIMEOUT" ? 503 : 500, {
        error: error.message || "台账记录保存失败",
      });
    } finally {
      releaseOverrideLock?.();
    }
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/portal/summary") {
    const user = getPortalUser(req, res);
    if (!user) return true;
    const documents = listStoredDocuments(user);
    const completed = documents.filter((item) => item.workflow?.status === "issued").length;
    const submitted = documents.filter((item) => item.workflow?.status === "submitted");
    const returned = documents.filter((item) => item.workflow?.status === "returned" && item.owner === user.username);
    sendJson(res, 200, {
      metrics: {
        total: documents.length,
        pending: Math.max(0, documents.length - completed),
        risk: null,
        completed,
      },
      attention: {
        overdue: null,
        dueToday: null,
        pendingApproval: submitted.filter((item) => item.canReview).length,
        pendingVerification: null,
      },
      updatedAt: new Date().toISOString(),
      approvedDocuments: documents.filter(item => item.workflow.status === "approved").length,
      countersigningDocuments: documents.filter(item => item.workflow.status === "countersigning").length,
      issuedDocuments: completed,
      returnedToCurrentUser: returned.length,
    });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/portal/activity") {
    const sessionUser = getUserFromSession(req);
    const user = sessionUser || getPortalUser(req, res);
    if (!user) return true;
    const scope = url.searchParams.get("scope") || "";
    if (scope && !["all", "inbox"].includes(scope)) {
      sendJson(res, 400, { error: "无效的文件范围" });
      return true;
    }
    const startDate = normalizePortalActivityDate(url.searchParams.get("start"));
    const endDate = normalizePortalActivityDate(url.searchParams.get("end"));
    const datesRequired = !scope || url.searchParams.has("start") || url.searchParams.has("end");
    if (datesRequired && (!startDate || !endDate || startDate > endDate)) {
      sendJson(res, 400, { error: "请选择有效的开始和结束日期" });
      return true;
    }
    const departments = url.searchParams.getAll("department");
    const activity = buildPortalActivitySummary(user, startDate, endDate, departments, scope);
    if (scope) activity.actorNames = portalActorNames(activity.cycles);
    sendJson(res, 200, activity);
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/portal/messages") {
    const user = getPortalMessageUser(req, res);
    if (!user) return true;
    const items = readPortalMessages()
      .filter((item) => canViewPortalMessage(user, item))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map((item) => portalMessagePayload(item, user));
    sendJson(res, 200, {
      items,
      canCreate: !isAdmin(user),
    });
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/portal/messages") {
    const user = getPortalMessageUser(req, res);
    if (!user) return true;
    if (isAdmin(user)) {
      sendJson(res, 403, { error: "管理员请通过回复处理账号意见" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    const text = trimPortalMessageText(bodyState.body?.text);
    if (!text) {
      sendJson(res, 400, { error: "请输入留言内容" });
      return true;
    }
    const now = new Date().toISOString();
    const message = {
      id: `message-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`,
      text,
      emoji: trimPortalMessageText(bodyState.body?.emoji, 12),
      author: user.username,
      authorName: user.displayName || user.username,
      createdAt: now,
      visibility: { type: "users", departments: [], users: [user.username] },
      likes: [],
      replies: [],
    };
    const items = readPortalMessages();
    items.push(message);
    savePortalMessages(items);
    sendJson(res, 201, { item: portalMessagePayload(message, user) });
    return true;
  }

  const portalMessageReplyMatch = apiPath.match(/^\/api\/portal\/messages\/([^/]+)\/replies$/);
  if (req.method === "POST" && portalMessageReplyMatch) {
    const user = getPortalMessageUser(req, res);
    if (!user) return true;
    const items = readPortalMessages();
    const message = items.find((item) => item.id === safeDecodeURIComponent(portalMessageReplyMatch[1]));
    if (!message || !canViewPortalMessage(user, message)) {
      sendJson(res, 404, { error: "留言不存在或无权访问" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    const text = trimPortalMessageText(bodyState.body?.text, 1000);
    if (!text) {
      sendJson(res, 400, { error: "请输入回复内容" });
      return true;
    }
    message.replies.push({
      id: `reply-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
      text,
      emoji: trimPortalMessageText(bodyState.body?.emoji, 12),
      author: user.username,
      authorName: user.displayName || user.username,
      createdAt: new Date().toISOString(),
    });
    savePortalMessages(items);
    sendJson(res, 201, { item: portalMessagePayload(message, user) });
    return true;
  }

  const portalMessageLikeMatch = apiPath.match(/^\/api\/portal\/messages\/([^/]+)\/like$/);
  if (req.method === "POST" && portalMessageLikeMatch) {
    const user = getPortalMessageUser(req, res);
    if (!user) return true;
    const items = readPortalMessages();
    const message = items.find((item) => item.id === safeDecodeURIComponent(portalMessageLikeMatch[1]));
    if (!message || !canViewPortalMessage(user, message)) {
      sendJson(res, 404, { error: "留言不存在或无权访问" });
      return true;
    }
    const index = message.likes.indexOf(user.username);
    if (index >= 0) message.likes.splice(index, 1);
    else message.likes.push(user.username);
    savePortalMessages(items);
    sendJson(res, 200, { item: portalMessagePayload(message, user) });
    return true;
  }

  const portalMessageReplyDeleteMatch = apiPath.match(/^\/api\/portal\/messages\/([^/]+)\/replies\/([^/]+)$/);
  if (req.method === "DELETE" && portalMessageReplyDeleteMatch) {
    const user = getPortalMessageUser(req, res);
    if (!user) return true;
    const items = readPortalMessages();
    const message = items.find((item) => item.id === safeDecodeURIComponent(portalMessageReplyDeleteMatch[1]));
    const reply = message?.replies.find((item) => item.id === safeDecodeURIComponent(portalMessageReplyDeleteMatch[2]));
    if (!message || !reply || !canViewPortalMessage(user, message)) {
      sendJson(res, 404, { error: "回复不存在或无权访问" });
      return true;
    }
    if (!isAdmin(user) && reply.author !== user.username) {
      sendJson(res, 403, { error: "无权删除该回复" });
      return true;
    }
    message.replies = message.replies.filter((item) => item.id !== reply.id);
    savePortalMessages(items);
    sendJson(res, 200, { ok: true });
    return true;
  }

  const portalMessageDeleteMatch = apiPath.match(/^\/api\/portal\/messages\/([^/]+)$/);
  if (req.method === "DELETE" && portalMessageDeleteMatch) {
    const user = getPortalMessageUser(req, res);
    if (!user) return true;
    const items = readPortalMessages();
    const message = items.find((item) => item.id === safeDecodeURIComponent(portalMessageDeleteMatch[1]));
    if (!message || !canViewPortalMessage(user, message)) {
      sendJson(res, 404, { error: "留言不存在或无权访问" });
      return true;
    }
    savePortalMessages(items.filter((item) => item.id !== message.id));
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/portal/tasks") {
    const user = getPortalUser(req, res);
    if (!user) return true;
    const items = listStoredDocuments(user)
      .filter((item) => item.canReview || item.canIssue || item.canStartCountersign || (item.workflow?.status === "returned" && item.owner === user.username))
      .map((item) => ({
        id: item.id,
        title: item.title,
        meta: item.canReview ? "待审核" : item.canIssue ? "会签中 · 待确认发行" : item.canStartCountersign ? "已批准 · 待发起会签" : "已退回",
        task_kind: item.canReview ? "review" : item.canIssue ? "issue" : item.canStartCountersign ? "countersign" : "revision",
        status: item.workflow?.status || "",
        url: item.canIssue || item.canStartCountersign ? `/sop/?doc=${encodeURIComponent(item.id)}` : `/sop/editor-v34.html?doc=${encodeURIComponent(item.id)}`,
      }));
    sendJson(res, 200, { items });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/portal/notifications") {
    const user = getPortalUser(req, res, { readOnly: true });
    if (!user) return true;
    const personalOnly = url.searchParams.get("audience") === "personal";
    sendJson(res, 200, { items: buildPortalNotifications(user, Date.now(), personalOnly), updatedAt: new Date().toISOString() });
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/export-docx") {
    const user = requireAuth(req, res);
    if (!user) return true;
    try {
      const rawBuffer = await readBody(req);
      const payload = JSON.parse(rawBuffer.toString("utf8") || "{}");
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new LayoutError("导出请求格式无效");
      }
      const html = String(payload.html || "");
      const measured = Object.hasOwn(payload, "layout");
      if (!measured && !html.trim()) {
        sendJson(res, 400, { error: "导出内容为空" });
        return true;
      }
      const baseName = sanitizeDocxExportFileName(payload.fileName || payload.title || "流程文件");
      const options = { title: payload.title || baseName, fileName: baseName, creator: user.displayName || user.username || "系统" };
      const docxBuffer = measured ? createDocxBufferFromLayout(payload.layout, options) : createDocxBufferFromExportHtml(html, options);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[".docx"],
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${baseName}.docx`)}`,
        "Cache-Control": "no-store",
      });
      res.end(docxBuffer);
    } catch (err) {
      if (err instanceof LayoutError || err instanceof SyntaxError || err.code === "BODY_TOO_LARGE") {
        sendJson(res, err.code === "BODY_TOO_LARGE" ? 413 : 400, { error: err instanceof LayoutError ? err.message : "导出请求无效或过大" });
        return true;
      }
      console.error("export docx failed:", err);
      sendJson(res, 500, { error: "DOCX 导出失败" });
    }
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/import-word-docx") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const rawName = safeDecodeURIComponent(String(req.headers["x-file-name"] || "import.docx"));
    const fileName = rawName.replace(/[/\\]/g, "_").slice(0, 180) || "import.docx";
    if (path.extname(fileName).toLowerCase() !== ".docx") {
      sendJson(res, 415, { error: "仅支持 .docx 文件导入" });
      return true;
    }
    try {
      const rawBuffer = await readBody(req);
      if (!rawBuffer || rawBuffer.length < 4) {
        sendJson(res, 400, { error: "Word 文件为空" });
        return true;
      }
      const parsed = parseDocxImport(rawBuffer, fileName);
      sendJson(res, 200, parsed);
    } catch (err) {
      if (err?.code === "BODY_TOO_LARGE") {
        sendJson(res, 413, { error: "Word 文件过大" });
      } else {
        sendJson(res, 400, { error: err.message || "Word 解析失败" });
      }
    }
    return true;
  }

  if (apiPath === "/api/docx" || apiPath.startsWith("/api/docx/")) {
    const handled = await handleDocxApi(req, url, res);
    if (handled) return true;
  }

  if (req.method === "POST" && apiPath === "/api/special-board/org-node") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) { sendJson(res, 403, { error: "仅管理员可以修改组织。" }); return true; }
    const parsed = await readJsonBody(req, res);
    if (!parsed.ok) return true;
    const { key, action, name, baseRevision } = parsed.body || {};
    const current = await readSpecialBoardStore();
    if (!Number.isSafeInteger(baseRevision) || baseRevision !== current.revision) {
      sendJson(res, 409, { error: "组织数据已更新，请刷新后重试。" }); return true;
    }
    const data = { ...current.data, deptOrg: { ...current.data.deptOrg } };
    const keys = boardNodeKeys(data);
    if (!keys.has(key)) { sendJson(res, 404, { error: "找不到该组织节点。" }); return true; }
    if (action === "rename") {
      const label = typeof name === "string" ? name.trim() : "";
      if (!isBoardDisplayName(label)) {
        sendJson(res, 400, { error: "请输入有效的组织名称，最多 120 个字符。" }); return true;
      }
      if ([...keys].some(other => other !== key && (other === label || data.deptOrg[other]?.displayName === label))
          || (label !== key && readUsers().some(account => account.department === label))) {
        sendJson(res, 409, { error: "名称已被其他组织或账号部门使用。" }); return true;
      }
      const node = { ...(data.deptOrg[key] || { level: 1, parent: "", businessEnabled: data.depts.includes(key) }) };
      if (key === label) delete node.displayName;
      else node.displayName = label;
      data.deptOrg[key] = node;
    } else if (action === "delete") {
      const reason = boardNodeDeletionBlock(key, data, data);
      if (reason) { sendJson(res, 409, { error: reason }); return true; }
      data.depts = data.depts.filter(dept => dept !== key);
      delete data.deptOrg[key];
    } else { sendJson(res, 400, { error: "未知的组织操作。" }); return true; }
    const saved = await writeSpecialBoardStore(data, user, { expectedRevision: baseRevision, allowEmptyOverwrite: action === "delete" });
    if (saved.conflict) { sendJson(res, 409, { error: "组织数据已更新，请刷新后重试。" }); return true; }
    sendJson(res, 200, { ok: true, ...saved.current });
    return true;
  }

  const deptRouteMatch = url.pathname.match(/^\/api\/special-board\/dept\/([^/]+)$/);
  if (deptRouteMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const deptName = safeDecodeURIComponent(deptRouteMatch[1]);
    if (!deptName) { sendJson(res, 400, { error: "Invalid dept name" }); return true; }

    const canViewDept = isAdmin(user) || user.specialBoardViewAll || user.department === deptName;



    if (req.method === "GET") {
      if (!canViewDept) { sendJson(res, 403, { error: "Access denied to this department" }); return true; }
      if (SPECIAL_BOARD_STORAGE !== "postgres") {
        migrateToPerDeptStorage();
        if (!readSpecialBoardMetaFromFile()?.depts.includes(deptName)) {
          sendJson(res, 404, { error: "部门已移除或不存在。" }); return true;
        }
        const deptStore = readDeptStoreFromFile(deptName);
        sendJson(res, 200, {
          ok: true,
          deptName,
          deptRevision: deptStore.revision,
          updatedAt: deptStore.updatedAt,
          updatedBy: deptStore.updatedBy,
          arch: deptStore.arch,
          plans: deptStore.plans,
          deptOrg: deptStore.deptOrg,
        });
      } else {
        const store = await readSpecialBoardStore();
        const d = store.data || {};
        if (!d.depts?.includes(deptName)) { sendJson(res, 404, { error: "部门已移除或不存在。" }); return true; }
        sendJson(res, 200, {
          ok: true,
          deptName,
          deptRevision: store.revision,
          updatedAt: store.updatedAt,
          updatedBy: store.updatedBy,
          arch: (d.arch || []).filter((m) => m.dept === deptName),
          plans: (d.plans || []).filter((p) => p.dept === deptName),
          deptOrg: d.deptOrg && d.deptOrg[deptName] != null ? { [deptName]: d.deptOrg[deptName] } : {},
        });
      }
      return true;
    }

    if (req.method === "POST") {
      if (!isAdmin(user)) {
        sendJson(res, 403, { error: "Only admin can modify special board data" });
        return true;
      }

      const bodyState = await readJsonBody(req, res);
      if (!bodyState.ok) return true;
      const body = bodyState.body || {};
      const currentBoard = await readSpecialBoardStore();
      if (!currentBoard.data.depts.includes(deptName)) { sendJson(res, 404, { error: "部门已移除或不存在。" }); return true; }
      const previousOrg = currentBoard.data.deptOrg;
      const mergedOrg = { ...previousOrg, ...body.deptOrg };
      const reason = checkBoardStructureSave(currentBoard.data, { ...currentBoard.data, deptOrg: mergedOrg });
      if (reason) { sendJson(res, 422, { error: reason }); return true; }
      body.deptOrg = Object.fromEntries(Object.keys({ ...body.deptOrg, [deptName]: true })
        .filter(key => Object.hasOwn(mergedOrg, key)).map(key => [key, mergedOrg[key]]));
      const baseDeptRevision = body.baseDeptRevision !== undefined ? body.baseDeptRevision : null;

      if (SPECIAL_BOARD_STORAGE !== "postgres") {
        const saved = writeDeptStoreToFile(deptName, body, user, {
          expectedDeptRevision: baseDeptRevision !== null ? Number(baseDeptRevision) : undefined,
        });
        if (saved.conflict) {
          sendJson(res, 409, {
            error: "Dept has a newer version. Please refresh before saving.",
            conflict: true,
            currentDeptRevision: saved.currentDeptRevision,
            currentRevision: saved.currentGlobalRevision,
          });
          return true;
        }
        sendJson(res, 200, {
          ok: true,
          revision: saved.revision,
          deptRevision: saved.deptRevision,
          updatedAt: saved.updatedAt,
          updatedBy: saved.updatedBy,
        });
      } else {
        // postgres mode: read full board, merge dept data, write back
        const fullStore = currentBoard;
        const fullData = fullStore.data || {};
        const incomingArch = Array.isArray(body.arch) ? body.arch : [];
        const incomingPlans = Array.isArray(body.plans) ? body.plans : [];
        const incomingDeptOrg = (body.deptOrg && typeof body.deptOrg === "object") ? body.deptOrg : {};

        const mergedArch = [
          ...(fullData.arch || []).filter((m) => m.dept !== deptName),
          ...incomingArch.map((m) => ({ ...m, dept: deptName })),
        ];
        const mergedPlans = [
          ...(fullData.plans || []).filter((p) => p.dept !== deptName),
          ...incomingPlans.map((p) => ({ ...p, dept: deptName })),
        ];
        const mergedDeptOrg = { ...(fullData.deptOrg || {}) };
        if (incomingDeptOrg[deptName] !== undefined) {
          mergedDeptOrg[deptName] = incomingDeptOrg[deptName];
        }

        const mergedData = {
          ...fullData,
          arch: mergedArch,
          plans: mergedPlans,
          deptOrg: mergedDeptOrg,
        };

        const expectedRev = baseDeptRevision !== null ? Number(baseDeptRevision) : fullStore.revision;
        const saved = await writeSpecialBoardStore(mergedData, user, { expectedRevision: expectedRev });
        if (saved.conflict) {
          sendJson(res, 409, {
            error: "Data has a newer version. Please refresh before saving.",
            conflict: true,
            currentRevision: saved.current?.revision,
          });
          return true;
        }
        lastSpecialBoardChangedDept = deptName;
        broadcastSpecialBoardUpdate(saved.current, deptName);
        sendJson(res, 200, {
          ok: true,
          revision: saved.current?.revision,
          deptRevision: saved.current?.revision,
          updatedAt: saved.current?.updatedAt,
          updatedBy: saved.current?.updatedBy,
        });
      }
      return true;
    }
  }

  if (req.method === "GET" && apiPath === "/api/special-board") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const store = await readSpecialBoardStore();
    sendJson(res, 200, { ok: true, ...filterSpecialBoardDataForUser(store, user) });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/special-board/published-weekly") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can view published file weekly stats" });
      return true;
    }
    sendJson(res, 200, { ok: true, ...buildSpecialBoardPublishedWeeklyStats() });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/special-board/meta") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (SPECIAL_BOARD_STORAGE !== "postgres") {
      migrateToPerDeptStorage();
      const meta = readSpecialBoardMetaFromFile();
      if (meta) {
        sendJson(res, 200, buildSpecialBoardMetaPayload(meta, user));
        return true;
      }
    }
    const store = await readSpecialBoardStore();
    sendJson(res, 200, {
      ok: true,
      revision: store.revision,
      updatedAt: store.updatedAt,
      updatedBy: store.updatedBy,
    });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/special-board/changes") {
    const user = requireAuth(req, res);
    if (!user) return true;

    const includeData = String(url.searchParams.get("full") || "").toLowerCase() === "1";
    const revision = url.searchParams.get("revision");
    const rawStore = await readSpecialBoardStore();
    const filteredStore = filterSpecialBoardDataForUser(rawStore, user);
    const changesPayload = buildSpecialBoardChangesPayloadFromStore(filteredStore, revision, includeData);

    const queryRevisionNum = Number(revision);
    const mayHintDept =
      changesPayload.changed &&
      Number.isFinite(queryRevisionNum) &&
      rawStore.revision - queryRevisionNum === 1 &&
      lastSpecialBoardChangedDept;
    const canHintDept = isAdmin(user)
      || user?.specialBoardViewAll
      || String(user?.department || "") === String(lastSpecialBoardChangedDept || "");
    const hintDept = mayHintDept && canHintDept ? lastSpecialBoardChangedDept : null;

    sendJson(res, 200, {
      ok: true,
      ...changesPayload,
      ...(hintDept ? { changedDept: hintDept } : {}),
    });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/special-board/stream") {
    const user = requireAuth(req, res);
    if (!user) return true;

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    res.write(": connected\n\n");
    const store = await readSpecialBoardStore();
    writeSseFrame(res, "ready", {
      revision: store.revision,
      updatedAt: store.updatedAt,
      updatedBy: store.updatedBy,
    });

    specialBoardStreamClients.set(res, user);
    const heartbeat = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch (_) {
        clearInterval(heartbeat);
        specialBoardStreamClients.delete(res);
      }
    }, 20000);

    req.on("close", () => {
      clearInterval(heartbeat);
      specialBoardStreamClients.delete(res);
    });
    req.on("error", () => {
      clearInterval(heartbeat);
      specialBoardStreamClients.delete(res);
    });
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/special-board") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can modify special board data" });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    const body = bodyState.body || {};

    const saveData = normalizeSpecialBoardData(body.data);
    const previous = await readSpecialBoardStore();
    const structureError = checkBoardStructureSave(previous.data, saveData);
    if (structureError) { sendJson(res, 422, { error: structureError }); return true; }
    let baseRevision;

    const baseRevisionRaw = body.baseRevision;
    baseRevision =
      baseRevisionRaw === undefined || baseRevisionRaw === null || baseRevisionRaw === ""
        ? null
        : Number(baseRevisionRaw);

    if (previous.revision && baseRevision === null &&
        (previous.data.depts.some(key => !saveData.depts.includes(key)) || saveData.depts.some(key => !previous.data.depts.includes(key)) ||
         [...boardNodeKeys(previous.data)].length !== boardNodeKeys(saveData).size)) {
      sendJson(res, 409, { error: "修改组织结构须提供当前版本。", currentRevision: previous.revision }); return true;
    }
    const saved = await writeSpecialBoardStore(saveData, user, { expectedRevision: baseRevision ?? previous.revision });
    if (saved.conflict) {
      if (saved.blockedEmptyOverwrite) {
        sendJson(res, 409, {
          error: "Blocked empty payload overwrite to protect existing board data.",
          conflict: true,
          blockedEmptyOverwrite: true,
          currentRevision: saved.current.revision,
          updatedAt: saved.current.updatedAt,
          updatedBy: saved.current.updatedBy,
        });
        return true;
      }
      sendJson(res, 409, {
        error: "Special board has a newer version. Please refresh before saving.",
        conflict: true,
        currentRevision: saved.current.revision,
        updatedAt: saved.current.updatedAt,
        updatedBy: saved.current.updatedBy,
      });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      revision: saved.current.revision,
      updatedAt: saved.current.updatedAt,
      updatedBy: saved.current.updatedBy,
    });
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/attachments/upload") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can upload special board attachments" });
      return true;
    }
    const fileName = safeDecodeURIComponent(String(req.headers["x-file-name"] || "file.pdf")).replace(/[/\\]/g, "_").slice(0, 200) || "file.pdf";
    try {
      const rawBuffer = await readBody(req);
      if (!rawBuffer || rawBuffer.length < 4) {
        sendJson(res, 400, { error: "Empty file" });
        return true;
      }
      if (rawBuffer.length > MAX_ATTACHMENT_SIZE) {
        sendJson(res, 413, { error: `File too large. Max size is ${MAX_ATTACHMENT_SIZE} bytes` });
        return true;
      }
      if (!isPdfBuffer(rawBuffer)) {
        sendJson(res, 415, { error: "Only PDF attachments are allowed" });
        return true;
      }
      const fileId = crypto.randomBytes(16).toString("hex");
      const filePath = path.join(ATTACHMENTS_DIR, fileId + ".pdf");
      fs.writeFileSync(filePath, rawBuffer);
      registerAttachmentMeta({
        fileId,
        name: fileName,
        ext: ".pdf",
        kind: "pdf",
        storageName: `${fileId}.pdf`,
        size: rawBuffer.length,
        contentType: "application/pdf",
        uploadedAt: new Date().toISOString(),
        uploadedBy: user?.username || "",
        bound: false,
        bindings: [],
      });
      sendJson(res, 200, { ok: true, fileId, name: fileName, size: rawBuffer.length });
    } catch (err) {
      if (err?.code === "BODY_TOO_LARGE") {
        sendJson(res, 413, { error: "File too large" });
      } else {
        sendJson(res, 500, { error: err.message || "Upload failed" });
      }
    }
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/dcc/upload") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can upload DCC files" });
      return true;
    }
    const fileName = safeAttachmentFileName(req.headers["x-file-name"] || "dcc-file");
    const kind = String(req.headers["x-dcc-kind"] || "pdf").trim().toLowerCase();
    try {
      const rawBuffer = await readBody(req);
      if (!rawBuffer || rawBuffer.length < 1) {
        sendJson(res, 400, { error: "Empty file" });
        return true;
      }
      if (rawBuffer.length > MAX_ATTACHMENT_SIZE) {
        sendJson(res, 413, { error: `File too large. Max size is ${MAX_ATTACHMENT_SIZE} bytes` });
        return true;
      }
      const record = saveDccAttachment(rawBuffer, fileName, kind, user);
      sendJson(res, 200, { ok: true, ...record });
    } catch (err) {
      if (err?.code === "BODY_TOO_LARGE") {
        sendJson(res, 413, { error: "File too large" });
      } else if (err?.code === "UNSUPPORTED_TYPE" || err?.code === "INVALID_FILE") {
        sendJson(res, 415, { error: err.message || "Unsupported file" });
      } else {
        sendJson(res, 500, { error: err.message || "Upload failed" });
      }
    }
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/attachments/bind") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can bind attachments" });
      return true;
    }
    const parsed = await readJsonBody(req, res);
    if (!parsed.ok) return true;
    const body = parsed.body || {};
    const updated = markAttachmentsBound(body.fileIds, body.context || {}, user);
    sendJson(res, 200, { ok: true, count: updated.length, items: updated });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/dcc/files") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const requestedDept = String(url.searchParams.get("dept") || "").trim();
    try {
      const store = await readSpecialBoardStore();
      const index = buildDccFileIndexFromStore(store, user, requestedDept);
      sendJson(res, 200, {
        ok: true,
        revision: Number(store.revision || 0),
        updatedAt: String(store.updatedAt || ""),
        updatedBy: String(store.updatedBy || ""),
        ...index,
      });
    } catch (err) {
      sendJson(res, err?.statusCode || 500, { error: err.message || "Failed to load DCC files" });
    }
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/dcc/reads") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const parsed = await readJsonBody(req, res);
    if (!parsed.ok) return true;
    const body = parsed.body || {};
    const deptName = String(body.dept || "").trim();
    if (!canViewSpecialDept(user, deptName)) {
      sendJson(res, 403, { error: "Access denied to this department" });
      return true;
    }
    const fileId = String(body.fileId || "").trim().slice(0, 120);
    if (!fileId || !deptName) {
      sendJson(res, 400, { error: "A bound DCC file and department are required" });
      return true;
    }
    const attachment = getAttachmentRecord(fileId);
    const store = await readSpecialBoardStore();
    const contexts = collectAttachmentAuthorizationContexts(fileId, attachment, store);
    const matchedContext = findMatchingAttachmentContext(contexts, body);
    if (!matchedContext) {
      sendJson(res, 400, { error: "DCC read context does not match the bound file" });
      return true;
    }
    const records = readDccReadRecords();
    const now = new Date().toISOString();
    const record = {
      id: crypto.randomBytes(12).toString("hex"),
      dept: matchedContext.dept,
      moduleId: matchedContext.moduleId.slice(0, 80),
      processId: matchedContext.processId.slice(0, 80),
      dccId: matchedContext.dccId.slice(0, 80),
      fileId: fileId.slice(0, 80),
      fileName: String(attachment?.name || matchedContext.fileName || body.fileName || "").slice(0, 240),
      fileRole: String(matchedContext.role || body.fileRole || "").slice(0, 40),
      action: String(body.action || "view").slice(0, 40),
      username: user.username,
      displayName: user.displayName || user.username,
      department: user.department || "",
      at: now,
      ip: String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim(),
      userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
    };
    records.push(record);
    writeDccReadRecords(records);
    sendJson(res, 200, { ok: true, record });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/dcc/reads") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const filter = sanitizeDccReadQuery(url.searchParams);
    if (!canViewSpecialDept(user, filter.dept || user.department || "")) {
      sendJson(res, 403, { error: "Access denied to read records" });
      return true;
    }
    const records = filterDccReadRecords(readDccReadRecords(), filter).slice(-500).reverse();
    sendJson(res, 200, { ok: true, items: records });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/dcc/reads.csv") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const filter = sanitizeDccReadQuery(url.searchParams);
    if (!canViewSpecialDept(user, filter.dept || user.department || "")) {
      sendText(res, 403, "Forbidden");
      return true;
    }
    const rows = filterDccReadRecords(readDccReadRecords(), filter);
    const header = ["时间", "账号", "姓名", "部门", "文件", "动作", "所属部门", "模块ID", "流程ID", "文件ID"];
    const lines = [
      header.map(csvCell).join(","),
      ...rows.map((item) =>
        [
          item.at,
          item.username,
          item.displayName,
          item.department,
          item.fileName,
          item.action,
          item.dept,
          item.moduleId,
          item.processId,
          item.fileId,
        ].map(csvCell).join(",")
      ),
    ];
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="dcc-read-records.csv"',
      "Cache-Control": "no-store",
    });
    res.end(`\ufeff${lines.join("\n")}`);
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/dingtalk/config") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can view DingTalk config" });
      return true;
    }
    sendJson(res, 200, { ok: true, ...sanitizeDingTalkConfigForClient(readDingTalkConfig()) });
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/dingtalk/config") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can update DingTalk config" });
      return true;
    }
    const parsed = await readJsonBody(req, res);
    if (!parsed.ok) return true;
    const config = writeDingTalkConfig(parsed.body || {}, user);
    sendJson(res, 200, { ok: true, ...sanitizeDingTalkConfigForClient(config) });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/dingtalk/reminder-logs") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can view DingTalk logs" });
      return true;
    }
    sendJson(res, 200, { ok: true, items: readDingTalkLogs().slice(-200).reverse() });
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/dingtalk/remind") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can send DingTalk reminders" });
      return true;
    }
    const parsed = await readJsonBody(req, res);
    if (!parsed.ok) return true;
    const body = parsed.body || {};
    const atMobiles = normalizeCsvList(body.atMobiles || body.atMobilesText || "");
    const atUserIds = normalizeCsvList(body.atUserIds || body.atUserIdsText || "");
    const title = String(body.title || "月度文件计划提醒").trim().slice(0, 80);
    const message = String(body.message || "").trim();
    if (!message) {
      sendJson(res, 400, { error: "Reminder message is required" });
      return true;
    }
    const logBase = {
      id: crypto.randomBytes(12).toString("hex"),
      at: new Date().toISOString(),
      username: user.username,
      displayName: user.displayName || user.username,
      dept: String(body.dept || "").slice(0, 120),
      planId: String(body.planId || "").slice(0, 100),
      title,
      atMobiles,
      atUserIds,
      isAtAll: !!body.isAtAll,
    };
    try {
      const result = await sendDingTalkMarkdown(readDingTalkConfig(), {
        title,
        text: message,
        atMobiles,
        atUserIds,
        isAtAll: !!body.isAtAll,
      });
      appendDingTalkLog({ ...logBase, ok: true, result });
      sendJson(res, 200, { ok: true, result });
    } catch (err) {
      appendDingTalkLog({ ...logBase, ok: false, error: err.message || "DingTalk send failed" });
      sendJson(res, err?.statusCode || 500, { error: err.message || "DingTalk send failed" });
    }
    return true;
  }

  const attachmentMatch = url.pathname.match(/^\/api\/attachments\/([0-9a-f]{32})$/);
  if ((req.method === "GET" || req.method === "HEAD") && attachmentMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const fileId = attachmentMatch[1];
    const attachment = getAttachmentRecord(fileId);
    if (!attachment) {
      sendText(res, 404, "Not Found");
      return true;
    }
    if (!isAdmin(user)) {
      const store = await readSpecialBoardStore();
      const contexts = collectAttachmentAuthorizationContexts(fileId, attachment, store);
      if (!contexts.some((context) => canViewSpecialDept(user, context.dept))) {
        sendText(res, 403, "Forbidden");
        return true;
      }
    }
    const stat = fs.statSync(attachment.filePath);
    const dispositionType = attachment.contentType === "application/pdf" || String(attachment.contentType).startsWith("image/") ? "inline" : "attachment";
    const encodedName = encodeURIComponent(attachment.name || `${fileId}${attachment.ext || ""}`);
    res.writeHead(200, {
      "Content-Type": attachment.contentType || "application/octet-stream",
      "Content-Length": stat.size,
      "Content-Disposition": `${dispositionType}; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, no-store",
    });
    if (req.method === "HEAD") {
      res.end();
    } else {
      fs.createReadStream(attachment.filePath).pipe(res);
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/users") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) {
      sendJson(res, 403, { error: "Only admin can list users" });
      return true;
    }

    sendJson(res, 200, { items: readUsers().map(publicUser) });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/users") {
    const user = requireAuth(req, res);
    if (!user) return true;
    await handleUserAdminCreate(req, res, user);
    return true;
  }

  const userUpdateMatch = url.pathname.match(/^\/api\/users\/([^/]+)$/);
  if (req.method === "POST" && userUpdateMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    await handleUserAdminUpdate(req, res, user, safeDecodeURIComponent(userUpdateMatch[1]));
    return true;
  }

  if (url.pathname === "/api/editor-recovery" || url.pathname.startsWith("/api/editor-recovery/")) {
    const user = requireAuth(req, res);
    if (!user) return true;
    try {
      const match = url.pathname.match(/^\/api\/editor-recovery\/([a-f0-9]{64})(\/ack)?$/);
      if (req.method === "GET" && url.pathname === "/api/editor-recovery") {
        const items = editorRecovery.list(user.username, url.searchParams.get("key") || "").filter(item => {
          const doc = item.docId && readDocumentById(item.docId);
          return !item.docId || (doc && canViewDocument(user, doc));
        });
        sendJson(res, 200, { ok:true, items });
      } else if (req.method === "GET" && match && !match[2]) {
        const record = editorRecovery.get(user.username, match[1], url.searchParams.get("point"));
        const doc = record.docId && readDocumentById(record.docId);
        if (record.docId && (!doc || !canViewDocument(user, doc))) { sendJson(res,403,{error:"无权访问此文件的恢复副本"}); return true; }
        sendJson(res,200,{ok:true,record});
      } else if (req.method === "POST") {
        if (isReadOnlyUser(user)) { sendJson(res,403,{error:"只读账号不能保存恢复副本"}); return true; }
        const bodyState = await readJsonBody(req,res);
        if (!bodyState.ok) return true;
        const body = bodyState.body || {};
        const doc = body.docId ? readDocumentById(String(body.docId)) : null;
        if (doc) body.docId = doc.id;
        if (body.docId && (!doc || !canEditDocument(user,doc))) { sendJson(res,403,{error:"文件不可编辑，未覆盖恢复副本"}); return true; }
        if (match?.[2]) {
          if (!doc) { sendJson(res,400,{error:"必须确认正式文件已保存"}); return true; }
          sendJson(res,200,{ok:true,record:editorRecovery.acknowledge(user.username,match[1],body.hash,String(doc.html||""))});
        } else if (url.pathname === "/api/editor-recovery") {
          if (doc?.workflow.status === "approved") { sendJson(res,403,{error:"已批准的文件不进行自动备份"}); return true; }
          if (doc && Number(body.baseRevision) !== Number(doc.revision || doc.saveVersion || 0)) { sendJson(res,409,{error:"正式文件已有新版本，请从恢复记录下载或另存，不会覆盖他人修改"}); return true; }
          sendJson(res,200,{ok:true,record:editorRecovery.save(user.username,body)});
        } else sendJson(res,404,{error:"Not found"});
      } else sendJson(res,405,{error:"Method not allowed"});
    } catch(error) {
      sendJson(res,error.status||503,{error:error.status?error.message:"恢复备份暂时失败，请保留本地副本或下载 JSON"});
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/editor-drafts") {
    const user = requireAuth(req, res);
    if (!user) return true;
    sendJson(res, 200, { ok: true, items: listEditorDrafts(user) });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/editor-drafts") {
    const user = requireAuth(req, res);
    if (!user) return true;
    await handleEditorDraftSave(req, res, user);
    return true;
  }

  const editorDraftMatch = url.pathname.match(/^\/api\/editor-drafts\/([^/]+)$/);
  if ((req.method === "GET" || req.method === "DELETE") && editorDraftMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const draftId = safeDecodeURIComponent(editorDraftMatch[1]);
    if (req.method === "GET") {
      handleEditorDraftGet(req, res, user, draftId);
    } else {
      handleEditorDraftDelete(req, res, user, draftId);
    }
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/documents") {
    const user = requireAuth(req, res);
    if (!user) return true;
    sendJson(res, 200, { items: listStoredDocuments(user), user });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/documents") {
    const user = requireAuth(req, res);
    if (!user) return true;
    await handleDocumentSave(req, res, user);
    return true;
  }

  const ledgerImportMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/ledger-import$/);
  if (req.method === "POST" && ledgerImportMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const id = resolveDocumentId(safeDecodeURIComponent(ledgerImportMatch[1]));
    await handleDocumentLedgerImport(req, res, user, id);
    return true;
  }

  const departmentAssignMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/department$/);
  if (req.method === "POST" && departmentAssignMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;

    const id = resolveDocumentId(safeDecodeURIComponent(departmentAssignMatch[1]));
    await handleDocumentDepartmentAssign(req, res, user, id);
    return true;
  }

  const revisionStartMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/revision$/);
  if (req.method === "POST" && revisionStartMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;

    const id = resolveDocumentId(safeDecodeURIComponent(revisionStartMatch[1]));
    await handleDocumentRevisionStart(req, res, user, id);
    return true;
  }

  const actionMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/(submit|review|countersign|issue)$/);
  if (req.method === "POST" && actionMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;

    const id = resolveDocumentId(safeDecodeURIComponent(actionMatch[1]));
    if (actionMatch[2] === "submit") {
      await handleDocumentSubmit(req, res, user, id);
    } else if (actionMatch[2] === "review") {
      await handleDocumentReview(req, res, user, id);
    } else {
      await handleDocumentRelease(req, res, user, id, actionMatch[2]);
    }
    return true;
  }

  const versionsMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/versions$/);
  if (req.method === "GET" && versionsMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;

    const id = resolveDocumentId(safeDecodeURIComponent(versionsMatch[1]));
    const doc = readDocumentById(id);
    if (!doc) {
      sendJson(res, 404, { error: "Document not found" });
      return true;
    }

    if (!canViewDocument(user, doc)) {
      sendJson(res, 403, { error: "No permission to view document versions" });
      return true;
    }

    const withCycle = url.searchParams.get("include") === "cycle";
    if (withCycle && isAdmin(user)) doc.ledgerBinding = buildDocumentLedgerBinding(doc, user);
    const history = withCycle ? listDocumentVersions(id, { activityStamp: true }) : null;
    if (isOfficeDocxDocument(doc)) {
      const record = getDocxRecord(id) || (!withCycle ? ensureDocxRecordForDocument(doc, user) : null);
      const versions = Array.isArray(record?.versions) ? record.versions : [];
      sendJson(res, 200, {
        id,
        currentVersion: Number(record?.revision || doc.saveVersion || 1),
        office: true,
        ...(withCycle ? {cycle: publicCycle(doc, storedDocumentTimeline(doc, history, record), true)} : {}),
        items: versions
          .map((item) => ({
            file: item.file,
            version: Number(item.revision || 0),
            action: item.source || "save",
            createdAt: item.savedAt || "",
            size: item.size || 0,
          }))
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
      });
      return true;
    }

    const items = withCycle
      ? history.map(({ file, version, action, createdAt }) => ({ file, version, action, createdAt }))
      : ensureDocumentHasHistorySnapshot(doc);

    sendJson(res, 200, {
      id,
      currentVersion: Number(doc.saveVersion || 1),
      items,
      ...(withCycle ? {cycle: publicCycle(doc, storedDocumentTimeline(doc, history), true)} : {}),
    });
    return true;
  }

  const versionFileMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/versions\/([^/]+)$/);
  if (req.method === "GET" && versionFileMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;

    const id = resolveDocumentId(safeDecodeURIComponent(versionFileMatch[1]));
    const currentDoc = readDocumentById(id);
    if (!currentDoc) {
      sendJson(res, 404, { error: "Document not found" });
      return true;
    }
    if (!canViewDocument(user, currentDoc)) {
      sendJson(res, 403, { error: "No permission to view document versions" });
      return true;
    }

    const fileName = decodeURIComponent(versionFileMatch[2] || "");
    const snapshot = readDocumentVersionSnapshot(id, fileName);
    if (!snapshot) {
      sendJson(res, 404, { error: "Version snapshot not found" });
      return true;
    }

    sendJson(res, 200, {
      id,
      file: path.basename(fileName),
      snapshot: buildDocumentPayload(snapshot, user),
      current: buildDocumentPayload(currentDoc, user),
    });
    return true;
  }

  if (url.pathname.startsWith("/api/documents/")) {
    const user = requireAuth(req, res);
    if (!user) return true;

    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length !== 3) return false;

    const id = resolveDocumentId(safeDecodeURIComponent(parts[2]));
    const doc = readDocumentById(id);

    if (req.method === "GET") {
      if (!doc) {
        sendJson(res, 404, { error: "Document not found" });
        return true;
      }
      if (!canViewDocument(user, doc)) {
        sendJson(res, 403, { error: "No permission to view document" });
        return true;
      }
      sendJson(res, 200, buildDocumentPayload(doc, user));
      return true;
    }

    if (req.method === "DELETE") {
      if (!doc) {
        const hasMeta = fs.existsSync(metadataPath(id));
        const hadHistory = fs.existsSync(historyDir(id));
        if (hasMeta) {
          try { fs.unlinkSync(metadataPath(id)); } catch (_) {}
        }
        if (hadHistory) {
          removeDocumentHistory(id);
        }
        docMetaCache.delete(id);
        if (hasMeta || hadHistory) {
          sendJson(res, 200, { ok: true, id, stale: true });
        } else {
          sendJson(res, 404, { error: "Document not found" });
        }
        return true;
      }
      if (!canDeleteDocument(user, doc)) {
        sendJson(res, 403, { error: "Document cannot be deleted in current state" });
        return true;
      }
      fs.unlinkSync(documentPath(id));
      if (fs.existsSync(metadataPath(id))) {
        fs.unlinkSync(metadataPath(id));
      }
      removeDocumentHistory(id);
      if (isOfficeDocxDocument(doc)) {
        removeDocxStorage(id);
      }
      docMetaCache.delete(id);
      sendJson(res, 200, { ok: true, id });
      return true;
    }
  }

  if (req.method === "POST" && apiPath === "/api/ai/chat") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const aiCfg = readAiConfig();
    if (!aiCfg.enabled) {
      sendJson(res, 503, { error: "AI 功能已被管理员关闭" });
      return true;
    }
    const key = process.env.DEEPSEEK_API_KEY || "";
    if (!key) {
      sendJson(res, 503, { error: "DeepSeek API Key 未配置，请联系管理员设置环境变量 DEEPSEEK_API_KEY" });
      return true;
    }
    if (aiCfg.limitPerUser > 0 && todayAiUsageByUser(user.username) >= aiCfg.limitPerUser) {
      sendJson(res, 429, { error: `今日 AI 调用已达个人上限（${aiCfg.limitPerUser} 次）` });
      return true;
    }
    if (aiCfg.limitPerDept > 0 && user.department && todayAiUsageByDept(user.department) >= aiCfg.limitPerDept) {
      sendJson(res, 429, { error: `今日 AI 调用已达部门上限（${aiCfg.limitPerDept} 次）` });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    const { messages, model } = bodyState.body;
    if (!Array.isArray(messages) || messages.length === 0) {
      sendJson(res, 400, { error: "消息不能为空" });
      return true;
    }
    const safeModel = aiCfg.allowedModels.includes(model) ? model : (aiCfg.defaultModel || "deepseek-chat");
    const _aiStartMs = Date.now();
    const https = require("https");
    const payload = JSON.stringify({ model: safeModel, messages, stream: true, max_tokens: 4096 });
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    });
    await new Promise((resolve) => {
      const options = {
        hostname: "api.deepseek.com",
        path: "/chat/completions",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
          "Content-Length": Buffer.byteLength(payload),
        },
        timeout: 120000,
      };
      const reqAi = https.request(options, (resAi) => {
        if (resAi.statusCode !== 200) {
          let errBody = "";
          resAi.on("data", (chunk) => { errBody += chunk; });
          resAi.on("end", () => {
            try {
              const errJson = JSON.parse(errBody);
              const errMsg = (errJson?.error?.message || errJson?.error || `HTTP ${resAi.statusCode}`).toString().replace(/"/g, '\\"');
              res.write(`data: {"error":"${errMsg}"}\n\ndata: [DONE]\n\n`);
            } catch (_) {
              res.write(`data: {"error":"DeepSeek API 错误 ${resAi.statusCode}"}\n\ndata: [DONE]\n\n`);
            }
            try { res.end(); } catch (_) {}
            resolve();
          });
          return;
        }
        resAi.on("data", (chunk) => { try { res.write(chunk); } catch (_) {} });
        resAi.on("end", () => { try { res.end(); } catch (_) {} resolve(); });
        resAi.on("error", () => { try { res.end(); } catch (_) {} resolve(); });
      });
      reqAi.on("error", (err) => {
        try { res.write(`data: {"error":"${err.message.replace(/"/g, '\\"')}"}\n\n`); res.end(); } catch (_) {}
        resolve();
      });
      reqAi.on("timeout", () => {
        reqAi.destroy();
        try { res.write(`data: {"error":"请求超时"}\n\n`); res.end(); } catch (_) {}
        resolve();
      });
      reqAi.write(payload);
      reqAi.end();
    });
    appendAiLog({ username: user.username, dept: user.department || "", model: safeModel, action: "chat", ms: Date.now() - _aiStartMs });
    return true;
  }

  if (req.method === "GET" && apiPath === "/api/ai/config") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const cfg = readAiConfig();
    const key = process.env.DEEPSEEK_API_KEY || "";
    const userUsage = todayAiUsageByUser(user.username);
    const deptUsage = user.department ? todayAiUsageByDept(user.department) : 0;
    sendJson(res, 200, {
      config: {
        enabled: cfg.enabled,
        configured: !!key,
        defaultModel: cfg.defaultModel,
        allowedModels: cfg.allowedModels,
        limits: {
          limitPerUser: cfg.limitPerUser,
          limitPerDept: cfg.limitPerDept,
          usageToday: userUsage,
          deptUsageToday: deptUsage,
        },
      },
    });
    return true;
  }

  if (req.method === "POST" && apiPath === "/api/ai/document-assist") {
    const user = requireAuth(req, res);
    if (!user) return true;
    const aiCfg2 = readAiConfig();
    if (!aiCfg2.enabled) {
      sendJson(res, 503, { error: "AI 功能已被管理员关闭" });
      return true;
    }
    const key = process.env.DEEPSEEK_API_KEY || "";
    if (!key) {
      sendJson(res, 503, { error: "DeepSeek API Key 未配置，请联系管理员在服务器环境变量中设置 DEEPSEEK_API_KEY" });
      return true;
    }
    if (aiCfg2.limitPerUser > 0 && todayAiUsageByUser(user.username) >= aiCfg2.limitPerUser) {
      sendJson(res, 429, { error: `今日 AI 调用已达个人上限（${aiCfg2.limitPerUser} 次）` });
      return true;
    }
    if (aiCfg2.limitPerDept > 0 && user.department && todayAiUsageByDept(user.department) >= aiCfg2.limitPerDept) {
      sendJson(res, 429, { error: `今日 AI 调用已达部门上限（${aiCfg2.limitPerDept} 次）` });
      return true;
    }
    const bodyState = await readJsonBody(req, res);
    if (!bodyState.ok) return true;
    const { action, model, instruction, text, title, docNo, department } = bodyState.body;
    if (!text || String(text).length < 20) {
      sendJson(res, 400, { error: "正文内容不足，请先抓取或粘贴文档正文" });
      return true;
    }
    const safeModel = aiCfg2.allowedModels.includes(model) ? model : (aiCfg2.defaultModel || "deepseek-chat");
    const _aiStart2Ms = Date.now();
    let systemPrompt, userPrompt;
    if (action === "review") {
      systemPrompt = "你是一位专业的SOP（标准作业程序）审阅专家，擅长发现流程文件中的高风险缺陷、逻辑漏洞和改进空间。请用中文回应，以结构化方式列出问题和建议。";
      userPrompt = `请对以下SOP文件进行专业审阅，指出主要问题和改进建议。\n\n文件标题：${title || "未知"}\n文号：${docNo || "无"}\n部门：${department || "未知"}\n\n${instruction ? `用户特别要求：${instruction}\n\n` : ""}正文内容：\n${text}`;
    } else {
      systemPrompt = "你是一位专业的SOP文件写作助手，擅长为企业编写清晰、规范的标准作业程序文件。请用中文回应。";
      userPrompt = `请根据以下要求和文档信息，完成写作任务。\n\n文件标题：${title || "未知"}\n文号：${docNo || "无"}\n部门：${department || "未知"}\n\n用户要求：${instruction || "请优化并扩展以下内容"}\n\n现有内容：\n${text}`;
    }
    try {
      const https = require("https");
      const payload = JSON.stringify({
        model: safeModel,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 2000,
        stream: false,
      });
      const result = await new Promise((resolve, reject) => {
        const options = {
          hostname: "api.deepseek.com",
          path: "/chat/completions",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
            "Content-Length": Buffer.byteLength(payload),
          },
          timeout: 60000,
        };
        const reqAi = https.request(options, (resAi) => {
          let data = "";
          resAi.on("data", (chunk) => { data += chunk; });
          resAi.on("end", () => {
            try {
              const parsed = JSON.parse(data);
              if (parsed.error) reject(new Error(parsed.error.message || "DeepSeek API error"));
              else resolve(parsed);
            } catch (_) {
              reject(new Error("DeepSeek 响应解析失败"));
            }
          });
        });
        reqAi.on("error", reject);
        reqAi.on("timeout", () => { reqAi.destroy(); reject(new Error("DeepSeek API 请求超时")); });
        reqAi.write(payload);
        reqAi.end();
      });
      const content = result?.choices?.[0]?.message?.content || "";
      appendAiLog({ username: user.username, dept: user.department || "", model: safeModel, action: action || "assist", ms: Date.now() - _aiStart2Ms });
      sendJson(res, 200, { content, model: safeModel });
    } catch (err) {
      sendJson(res, 502, { error: err.message || "DeepSeek API 调用失败" });
    }
    return true;
  }

  // Heartbeat — any logged-in user, updates lastSeenAt
  if (req.method === "POST" && apiPath === "/api/heartbeat") {
    const cookies = parseCookies(req);
    const token = decodeURIComponent(cookies[SESSION_COOKIE_NAME] || "");
    if (token && sessions.has(token)) {
      const sess = sessions.get(token);
      if (sess.expiresAt > Date.now()) sess.lastSeenAt = Date.now();
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  // Admin: online sessions grouped by username
  if (req.method === "GET" && apiPath === "/api/admin/online-sessions") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) { sendJson(res, 403, { error: "Admin only" }); return true; }
    const now = Date.now();
    const threshold = now - HEARTBEAT_TIMEOUT_MS;
    const byUser = {};
    for (const [token, sess] of sessions) {
      if (sess.expiresAt < now) { sessions.delete(token); continue; }
      const online = (sess.lastSeenAt || 0) >= threshold;
      const key = sess.username;
      if (!byUser[key]) {
        byUser[key] = {
          username: sess.username,
          displayName: sess.displayName || sess.username,
          department: sess.department || "",
          role: sess.role,
          onlineCount: 0,
          totalSessions: 0,
          sessions: [],
        };
      }
      byUser[key].totalSessions++;
      if (online) byUser[key].onlineCount++;
      byUser[key].sessions.push({
        ip: sess.ip || "unknown",
        userAgent: sess.userAgent || "",
        loginAt: sess.loginAt || null,
        lastSeenAt: sess.lastSeenAt || null,
        online,
      });
    }
    const list = Object.values(byUser).sort((a, b) => b.onlineCount - a.onlineCount || a.username.localeCompare(b.username));
    sendJson(res, 200, { byUser: list, total: list.reduce((s, u) => s + u.onlineCount, 0) });
    return true;
  }

  // Admin: read AI config
  if (req.method === "GET" && apiPath === "/api/admin/ai-config") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) { sendJson(res, 403, { error: "Admin only" }); return true; }
    sendJson(res, 200, { config: readAiConfig() });
    return true;
  }

  // Admin: save AI config
  if (req.method === "POST" && apiPath === "/api/admin/ai-config") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) { sendJson(res, 403, { error: "Admin only" }); return true; }
    const body = await readJsonBody(req, res);
    if (!body.ok) return true;
    const { enabled, defaultModel, allowedModels, limitPerUser, limitPerDept } = body.body;
    const cfg = normalizeAiConfig({ enabled, defaultModel, allowedModels, limitPerUser, limitPerDept });
    writeAiConfig(cfg);
    sendJson(res, 200, { ok: true, config: cfg });
    return true;
  }

  // Admin: AI call logs
  if (req.method === "GET" && apiPath === "/api/admin/ai-logs") {
    const user = requireAuth(req, res);
    if (!user) return true;
    if (!isAdmin(user)) { sendJson(res, 403, { error: "Admin only" }); return true; }
    let logs = [];
    try {
      if (fs.existsSync(AI_LOGS_FILE)) logs = JSON.parse(fs.readFileSync(AI_LOGS_FILE, "utf8"));
    } catch (_) {}
    sendJson(res, 200, { logs: logs.slice(-500).reverse() });
    return true;
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      res.end();
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      const handled = await handleApi(req, url, res);
      if (!handled) sendJson(res, 404, { error: "API endpoint not found" });
      return;
    }

    const entryPath = url.pathname === "/" ? "/index.html" : url.pathname;
    if (serveBoardPreview(req, res, PUBLIC_DIR, entryPath, MIME_TYPES)) return;
    serveStatic(req, url.pathname, res);
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Server error" });
  }
});

function startServer() {
  return server.listen(PORT, HOST, () => {
    console.log(`${APP_NAME} running at http://${HOST}:${PORT}`);
    console.log(`Data root: ${DATA_ROOT}`);
    console.log(`Special board storage: ${SPECIAL_BOARD_STORAGE}`);

    // Pre-warm in-memory caches so the first request is already fast
    setImmediate(() => {
      try {
        warmDocMetaCache();
      } catch (err) {
        console.error("[Cache] warmDocMetaCache failed:", err.message);
      }
      if (SPECIAL_BOARD_STORAGE !== "postgres") {
        try {
          readSpecialBoardStoreFromFile(); // populates specialBoardStoreCache
          console.log("[Cache] Special board store warmed");
        } catch (err) {
          console.error("[Cache] Special board warm failed:", err.message);
        }
      }
    });

    if (SPECIAL_BOARD_STORAGE === "postgres") {
      ensureSpecialBoardDbReady()
        .then(() => {
          console.log("Special board postgres storage ready.");
        })
        .catch((error) => {
          console.error("Special board postgres init failed:", error.message || error);
          process.exit(1);
        });
    }
  });
}

if (require.main === module) startServer();

module.exports = {
  createDocxBufferFromLayout,
  parseDocxBlocks,
  parseDocxImport,
  parseDocxParagraphElement,
  parseDocxTableElement,
  startServer,
};
