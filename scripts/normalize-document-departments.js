#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const dataRootArg = process.argv.find((arg) => arg.startsWith("--data-root="));
const DATA_ROOT = path.resolve(
  dataRootArg ? dataRootArg.split("=").slice(1).join("=") : process.env.DATA_ROOT || path.join(__dirname, "..", "data")
);
const BACKUP_ROOT = path.resolve(process.env.BACKUP_ROOT || path.join(DATA_ROOT, "..", "..", "backups"));

const DOCUMENTS_DIR = path.join(DATA_ROOT, "documents");
const METADATA_DIR = path.join(DATA_ROOT, "metadata");
const USERS_FILE = path.join(DATA_ROOT, "users.json");
const SPECIAL_META_FILE = path.join(DATA_ROOT, "special-board-meta.json");
const SPECIAL_DEPTS_DIR = path.join(DATA_ROOT, "special-board-depts");

function readJson(file, fallback = null) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

function copyIfExists(src, destDir) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(src, path.join(destDir, path.basename(src)));
}

function uniq(values) {
  return Array.from(new Set(values.map((value) => String(value || "").trim()).filter(Boolean)));
}

function compactText(doc = {}, meta = {}) {
  return [
    doc.title,
    doc.docNo,
    doc.id,
    doc.department,
    meta.title,
    meta.docNo,
    meta.id,
    meta.department,
  ].map((value) => String(value || "")).join(" ");
}

function collectProviderAccounts(doc = {}, meta = {}) {
  return uniq([
    doc.owner,
    meta.owner,
    doc.workflow?.submittedBy,
    meta.workflow?.submittedBy,
    doc.workflow?.lastActionBy,
    meta.workflow?.lastActionBy,
    doc.updatedBy,
    meta.updatedBy,
  ]);
}

function firstProvider(accounts) {
  const nonAdmin = accounts.find((account) => account && account !== "admin" && account !== "system");
  return nonAdmin || accounts.find((account) => account && account !== "system") || "";
}

function readDeptOrg(depts) {
  const deptOrg = {};
  for (const deptName of depts) {
    const file = path.join(SPECIAL_DEPTS_DIR, `${deptName}.json`);
    const store = readJson(file, null);
    if (store && store.deptOrg && typeof store.deptOrg === "object") {
      Object.assign(deptOrg, store.deptOrg);
    }
  }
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

function deriveAccountDepartments() {
  const specialMeta = readJson(SPECIAL_META_FILE, {});
  const depts = uniq(Array.isArray(specialMeta.depts) ? specialMeta.depts : []);
  const deptOrg = readDeptOrg(depts);
  const parents = new Set(
    Object.values(deptOrg)
      .map((info) => String(info?.parent || "").trim())
      .filter(Boolean)
  );
  const accountDepts = depts.filter((deptName) => {
    const info = deptOrg[deptName] || {};
    const level = Number(info.level || 0);
    const parent = String(info.parent || "").trim();
    if (level >= 2 || parent) return true;
    return !parents.has(deptName);
  });
  return new Set(accountDepts.length ? accountDepts : depts);
}

function buildUserDepartmentMap() {
  const users = readJson(USERS_FILE, []);
  const map = new Map();
  if (!Array.isArray(users)) return map;
  users.forEach((user) => {
    const username = String(user?.username || "").trim();
    const dept = String(user?.department || "").trim();
    if (username && dept) map.set(username, dept);
  });
  return map;
}

function inferSupplyChainDepartment(text) {
  if (/仓储|仓库|库存|收货|发货|Whse/i.test(text)) return "仓储部";
  if (/采购|订单|寻源|Scq/i.test(text)) return "采购部";
  if (/计划|排程|物控|PMC|LT|MPS|PCBA|S&OP|SOP计划/i.test(text)) return "计划部";
  if (/委外/i.test(text)) return "委外管理部";
  if (/制造|生产|Mfg/i.test(text)) return "制造部";
  if (/工程|工艺|MMD|ED/i.test(text)) return "工程部";
  return "";
}

function inferQualityDepartment(text) {
  if (/内部审核|监视和测量|质量红线|质量综合|QMS|质量管理中心/i.test(text)) return "质量综合组";
  if (/\bCQE\b|售后|客退|客户端/i.test(text)) return "CQE";
  if (/\bPQE\b|量产|制程|PVT|EVT|DVT/i.test(text)) return "PQE";
  if (/\bSQE\b|来料|供应商质量|供应商环保|环保物质|RoHS|物料检验/i.test(text)) return "SQE";
  if (/\bDQE\b|设计质量|研发质量/i.test(text)) return "DQE";
  return "";
}

function inferDepartment(doc, meta, accountDepartments, userDepartments) {
  const current = String(doc.department || meta.department || "").trim();
  const text = compactText(doc, meta);
  const provider = firstProvider(collectProviderAccounts(doc, meta));
  const providerDept = userDepartments.get(provider) || "";

  const fixedDocuments = [
    { pattern: /生产计划排程与下达管理|HLD-QP-SCM-17/i, department: "制造部" },
  ];
  for (const rule of fixedDocuments) {
    if (rule.pattern.test(text) && accountDepartments.has(rule.department)) {
      return rule.department;
    }
  }

  if (accountDepartments.has(current)) return current;

  const fixedAliases = new Map([
    ["研发管理中心-器件综合部", "研发-器件综合部"],
    ["研发管理中心器件综合部", "研发-器件综合部"],
    ["人力资源中心", "人力资源管理中心"],
    ["供应链管理中心-仓储部", "仓储部"],
    ["供应链ISC", "供应链管理中心"],
    ["信息法务中心", "信息法务管理中心"],
  ]);

  if (fixedAliases.has(current) && accountDepartments.has(fixedAliases.get(current))) {
    return fixedAliases.get(current);
  }

  if (provider && provider !== "admin" && providerDept && accountDepartments.has(providerDept)) {
    return providerDept;
  }

  if (/供应链管理中心|供应链ISC|管理中心/.test(current)) {
    const inferred = inferSupplyChainDepartment(text);
    if (inferred && accountDepartments.has(inferred)) return inferred;
  }

  if (/质量管理中心|质量综合组|管理中心/.test(current)) {
    const inferred = inferQualityDepartment(text);
    if (inferred && accountDepartments.has(inferred)) return inferred;
  }

  const inferredQuality = inferQualityDepartment(text);
  if (inferredQuality && accountDepartments.has(inferredQuality)) return inferredQuality;

  const inferredSupply = inferSupplyChainDepartment(text);
  if (inferredSupply && accountDepartments.has(inferredSupply)) return inferredSupply;

  if (providerDept && accountDepartments.has(providerDept)) return providerDept;
  return current;
}

function main() {
  if (!fs.existsSync(DOCUMENTS_DIR)) {
    console.error(`documents dir not found: ${DOCUMENTS_DIR}`);
    process.exit(1);
  }

  const accountDepartments = deriveAccountDepartments();
  const userDepartments = buildUserDepartmentMap();
  const files = fs.readdirSync(DOCUMENTS_DIR).filter((name) => name.endsWith(".json")).sort();
  const backupDir = path.join(BACKUP_ROOT, `document-dept-normalize-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  const rows = [];

  for (const fileName of files) {
    const id = path.basename(fileName, ".json");
    const docFile = path.join(DOCUMENTS_DIR, fileName);
    const metaFile = path.join(METADATA_DIR, fileName);
    const doc = readJson(docFile, {});
    const meta = readJson(metaFile, {});
    const providers = collectProviderAccounts(doc, meta);
    const provider = firstProvider(providers);
    const currentDepartment = String(doc.department || meta.department || "").trim();
    const targetDepartment = inferDepartment(doc, meta, accountDepartments, userDepartments);
    const changed = !!targetDepartment && targetDepartment !== currentDepartment;
    const status = changed ? "CHANGE" : "KEEP";

    rows.push({
      id,
      title: doc.title || meta.title || "",
      docNo: doc.docNo || meta.docNo || "",
      provider,
      providers: providers.join("|"),
      currentDepartment,
      targetDepartment,
      status,
    });

    if (apply && changed) {
      copyIfExists(docFile, path.join(backupDir, "documents"));
      copyIfExists(metaFile, path.join(backupDir, "metadata"));
      doc.department = targetDepartment;
      if (fs.existsSync(metaFile)) meta.department = targetDepartment;
      writeJsonAtomic(docFile, doc);
      if (fs.existsSync(metaFile)) writeJsonAtomic(metaFile, meta);
    }
  }

  console.log(`DATA_ROOT=${DATA_ROOT}`);
  console.log(`documents=${files.length}`);
  console.log(`mode=${apply ? "APPLY" : "DRY_RUN"}`);
  if (apply) console.log(`backup=${backupDir}`);
  console.table(rows.map((row) => ({
    id: row.id,
    title: row.title,
    docNo: row.docNo,
    provider: row.provider,
    current: row.currentDepartment,
    target: row.targetDepartment,
    status: row.status,
  })));

  const unresolved = rows.filter((row) => !row.targetDepartment || !accountDepartments.has(row.targetDepartment));
  if (unresolved.length) {
    console.log("UNRESOLVED:");
    unresolved.forEach((row) => {
      console.log(`${row.id} | ${row.title} | current=${row.currentDepartment} | target=${row.targetDepartment} | providers=${row.providers}`);
    });
  }
}

main();
