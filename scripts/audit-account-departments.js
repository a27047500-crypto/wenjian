#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const dataRootArg = process.argv.find((arg) => arg.startsWith("--data-root="));
const DATA_ROOT = path.resolve(
  dataRootArg ? dataRootArg.split("=").slice(1).join("=") : process.env.DATA_ROOT || path.join(__dirname, "..", "data")
);

const USERS_FILE = path.join(DATA_ROOT, "users.json");
const DOCUMENTS_DIR = path.join(DATA_ROOT, "documents");
const METADATA_DIR = path.join(DATA_ROOT, "metadata");
const SPECIAL_META_FILE = path.join(DATA_ROOT, "special-board-meta.json");
const SPECIAL_DEPTS_DIR = path.join(DATA_ROOT, "special-board-depts");

function readJson(file, fallback = null) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (_) {
    return fallback;
  }
}

function uniq(values) {
  return Array.from(new Set(values.map((value) => String(value || "").trim()).filter(Boolean)));
}

function sortDepartments(values) {
  return uniq(values).sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
}

function readDeptOrg(depts) {
  const deptOrg = {};
  for (const deptName of depts) {
    const store = readJson(path.join(SPECIAL_DEPTS_DIR, `${deptName}.json`), null);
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

function deriveAccountDepartments(depts, deptOrg) {
  const parents = new Set(
    Object.values(deptOrg || {})
      .map((info) => String(info?.parent || "").trim())
      .filter(Boolean)
  );
  const accountDepts = sortDepartments(depts).filter((deptName) => {
    const info = deptOrg[deptName] || {};
    const level = Number(info.level || 0);
    const parent = String(info.parent || "").trim();
    if (level >= 2 || parent) return true;
    return !parents.has(deptName);
  });
  return accountDepts.length ? accountDepts : sortDepartments(depts);
}

function main() {
  const users = readJson(USERS_FILE, []);
  const specialMeta = readJson(SPECIAL_META_FILE, {});
  const specialDepts = sortDepartments(Array.isArray(specialMeta.depts) ? specialMeta.depts : []);
  const deptOrg = readDeptOrg(specialDepts);
  const accountDepartments = deriveAccountDepartments(specialDepts, deptOrg);
  const accountDepartmentSet = new Set(accountDepartments);

  console.log(`DATA_ROOT=${DATA_ROOT}`);
  console.log(`specialDepartments=${specialDepts.length}`);
  console.log(`accountDepartments=${accountDepartments.length}`);
  console.log(accountDepartments.join(" | "));
  console.log("");

  console.log("=== 账号与文件专项二级部门一致性 ===");
  console.table(
    (Array.isArray(users) ? users : []).map((user) => {
      const department = String(user.department || "").trim();
      const isAdmin = user.role === "admin";
      return {
        username: user.username || "",
        displayName: user.displayName || "",
        role: user.role || "",
        department,
        documentViewAll: !!user.documentViewAll,
        specialBoardViewAll: !!user.specialBoardViewAll,
        status: isAdmin ? "ADMIN" : accountDepartmentSet.has(department) ? "OK" : "MISMATCH",
      };
    })
  );

  const mismatches = (Array.isArray(users) ? users : []).filter(
    (user) => user.role !== "admin" && !accountDepartmentSet.has(String(user.department || "").trim())
  );
  if (mismatches.length) {
    console.log("MISMATCH USERS:");
    mismatches.forEach((user) => {
      console.log(`${user.username} | ${user.displayName || ""} | department=${user.department || ""}`);
    });
  }

  if (!fs.existsSync(DOCUMENTS_DIR)) return;
  const files = fs.readdirSync(DOCUMENTS_DIR).filter((name) => name.endsWith(".json")).sort();
  console.log("");
  console.log("=== 首页文件归属部门 ===");
  console.table(
    files.map((fileName) => {
      const id = path.basename(fileName, ".json");
      const doc = readJson(path.join(DOCUMENTS_DIR, fileName), {});
      const meta = readJson(path.join(METADATA_DIR, fileName), {});
      const department = String(doc.department || meta.department || "").trim();
      return {
        id,
        title: doc.title || meta.title || "",
        docNo: doc.docNo || meta.docNo || "",
        owner: doc.owner || meta.owner || "",
        updatedBy: doc.updatedBy || meta.updatedBy || "",
        department,
        status: accountDepartmentSet.has(department) ? "OK" : "MISMATCH",
      };
    })
  );
}

main();
